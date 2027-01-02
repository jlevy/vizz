"""100% offline unit tests for Tier-2 registry enrichers and remote package exploration."""

from __future__ import annotations

import hashlib
import io
import json
import re
import struct
import subprocess
import threading
import zipfile
from collections.abc import Callable, Mapping
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest

from vizz.deps.cache import DepsCache
from vizz.deps.explore import (
    _fetch_pypi_simple_versions,
    _resolve_npm_version_for_req,
    matches_cargo_req,
    matches_npm_req,
    matches_pep440_spec,
    parse_remote_spec,
    resolve_remote_package,
)
from vizz.deps.http_pool import HttpResponse, RateLimitedHttpPool
from vizz.deps.models import (
    SCHEMA_VERSION,
    DepNode,
    DepsGraph,
    DepsOptions,
    Ecosystem,
    make_purl,
)
from vizz.deps.tier2 import (
    MAX_METADATA_BYTES,
    MAX_ZIP_CD_BYTES,
    MAX_ZIP_COMP_METADATA_BYTES,
    PYPI_SIMPLE_ACCEPT,
    Tier2Stats,
    _extract_version_from_pypi_filename,
    _find_zip_eocd,
    _is_safe_wheel_url,
    cargo_sparse_index_url,
    enrich_graph_tier2,
    fetch_wheel_metadata_via_range,
    parse_core_metadata,
)


class FakeClock:
    """Deterministic monotonic/epoch clock paired with an advancing sleep function."""

    def __init__(self, start: float = 1_750_000_000.0) -> None:
        self.now = start
        self._lock = threading.Lock()

    def clock(self) -> float:
        with self._lock:
            return self.now

    def sleep(self, seconds: float) -> None:
        with self._lock:
            self.now += seconds

    def advance(self, seconds: float) -> None:
        with self._lock:
            self.now += seconds


HandlerFn = Callable[[str, str, Mapping[str, str], bytes | None], HttpResponse]


class FakeTransport:
    """Thread-safe programmable in-memory HTTP transport (zero live network)."""

    def __init__(self, handler: HandlerFn) -> None:
        self._handler = handler
        self._lock = threading.Lock()
        self.calls: list[dict[str, Any]] = []

    def request(
        self,
        method: str,
        url: str,
        *,
        headers: Mapping[str, str],
        body: bytes | None,
        timeout: float,
    ) -> HttpResponse:
        with self._lock:
            self.calls.append(
                {
                    "method": method,
                    "url": url,
                    "headers": dict(headers),
                    "body": body,
                    "timeout": timeout,
                }
            )
        return self._handler(method, url, headers, body)

    def close(self) -> None:
        return None


def _make_pool(transport: FakeTransport, *, clock: FakeClock | None = None) -> RateLimitedHttpPool:
    c = clock if clock is not None else FakeClock(start=0.0)
    return RateLimitedHttpPool(
        transport=transport,
        max_retries=1,
        clock_fn=c.clock,
        sleep_fn=c.sleep,
        rand_fn=lambda lo, hi: (lo + hi) / 2.0,
    )


def _json_response(
    payload: Any,
    *,
    status: int = 200,
    headers: dict[str, str] | None = None,
) -> HttpResponse:
    raw = json.dumps(payload).encode("utf-8")
    merged = {"Content-Type": "application/json"}
    if headers:
        merged.update(headers)
    return HttpResponse(status=status, headers=merged, body=raw, wire_bytes=len(raw))


def _text_response(
    text: str,
    *,
    status: int = 200,
    headers: dict[str, str] | None = None,
) -> HttpResponse:
    raw = text.encode("utf-8")
    merged = {"Content-Type": "text/plain; charset=utf-8"}
    if headers:
        merged.update(headers)
    return HttpResponse(status=status, headers=merged, body=raw, wire_bytes=len(raw))


def _make_node(
    ecosystem: Ecosystem,
    name: str,
    version: str,
    *,
    wheel_url: str | None = None,
    artifact_bytes: int | None = None,
    active_platform: bool = True,
    is_workspace: bool = False,
) -> DepNode:
    return DepNode(
        purl=make_purl(ecosystem, name, version),
        ecosystem=ecosystem,
        name=name,
        version=version,
        wheel_url=wheel_url,
        artifact_bytes=artifact_bytes,
        active_platform=active_platform,
        is_workspace=is_workspace,
        source_kind="workspace" if is_workspace else "registry",
    )


def _build_in_memory_wheel(
    *,
    dist_info_dir: str,
    metadata_text: str,
    binary_size: int = 120_000,
    compression: int = zipfile.ZIP_DEFLATED,
    metadata_first: bool = True,
) -> bytes:
    """Create a real in-memory ``.whl`` ZIP archive with deterministic incompressible payload."""
    # Generate pseudo-random incompressible bytes deterministically so compressed size > 64 KiB
    chunks: list[bytes] = []
    seed = b"vizz-wheel-test-seed"
    produced = 0
    counter = 0
    while produced < binary_size:
        block = hashlib.sha256(seed + counter.to_bytes(4, "big")).digest()
        chunks.append(block)
        produced += len(block)
        counter += 1
    payload = b"".join(chunks)[:binary_size]

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=compression) as zf:
        if metadata_first:
            zf.writestr(f"{dist_info_dir}/METADATA", metadata_text.encode("utf-8"))
            zf.writestr("demo_pkg/__init__.py", b"__version__ = '1.0.0'\n")
            zf.writestr("demo_pkg/_native.bin", payload)
            zf.writestr(
                f"{dist_info_dir}/WHEEL",
                b"Wheel-Version: 1.0\nGenerator: test\nRoot-Is-Purelib: false\n",
            )
        else:
            zf.writestr("demo_pkg/_native.bin", payload)
            zf.writestr(f"{dist_info_dir}/METADATA", metadata_text.encode("utf-8"))
    return buf.getvalue()


def _serve_byte_range(
    method: str,
    headers: Mapping[str, str],
    archive: bytes,
    *,
    allow_suffix_range: bool = True,
) -> HttpResponse:
    total = len(archive)
    if method == "HEAD":
        return HttpResponse(
            status=200,
            headers={"Content-Length": str(total), "Accept-Ranges": "bytes"},
            body=b"",
            wire_bytes=0,
        )
    range_hdr = headers.get("Range") or headers.get("range")
    if not range_hdr:
        return HttpResponse(
            status=200,
            headers={"Content-Length": str(total)},
            body=archive,
            wire_bytes=total,
        )
    m_suffix = re.match(r"^bytes=-(\d+)$", range_hdr.strip())
    if m_suffix:
        if not allow_suffix_range:
            return HttpResponse(status=416, headers={}, body=b"", wire_bytes=0)
        suffix_len = int(m_suffix.group(1))
        start = max(0, total - suffix_len)
        end = total - 1
        chunk = archive[start : end + 1]
        return HttpResponse(
            status=206,
            headers={
                "Content-Range": f"bytes {start}-{end}/{total}",
                "Content-Length": str(len(chunk)),
            },
            body=chunk,
            wire_bytes=len(chunk),
        )
    m_explicit = re.match(r"^bytes=(\d+)-(\d+)$", range_hdr.strip())
    if m_explicit:
        start = int(m_explicit.group(1))
        end = min(int(m_explicit.group(2)), total - 1)
        if start > end or start >= total:
            return HttpResponse(status=416, headers={}, body=b"", wire_bytes=0)
        chunk = archive[start : end + 1]
        return HttpResponse(
            status=206,
            headers={
                "Content-Range": f"bytes {start}-{end}/{total}",
                "Content-Length": str(len(chunk)),
            },
            body=chunk,
            wire_bytes=len(chunk),
        )
    return HttpResponse(status=400, headers={}, body=b"", wire_bytes=0)


# ── 1. cargo_sparse_index_url Tests ───────────────────────────────────────────


def test_cargo_sparse_index_url_hashing_rules() -> None:
    # 1-char, 2-char, 3-char, 4+ char, lowercase + literal '-' and '_' preservation
    assert cargo_sparse_index_url("a") == "https://index.crates.io/1/a"
    assert cargo_sparse_index_url("Z") == "https://index.crates.io/1/z"
    assert cargo_sparse_index_url("cc") == "https://index.crates.io/2/cc"
    assert cargo_sparse_index_url("syn") == "https://index.crates.io/3/s/syn"
    assert cargo_sparse_index_url("a-b") == "https://index.crates.io/3/a/a-b"
    assert cargo_sparse_index_url("clap") == "https://index.crates.io/cl/ap/clap"
    assert cargo_sparse_index_url("oxc_parser") == "https://index.crates.io/ox/c_/oxc_parser"
    assert cargo_sparse_index_url("Windows-Sys") == "https://index.crates.io/wi/nd/windows-sys"
    assert cargo_sparse_index_url("a_b-c") == "https://index.crates.io/a_/b-/a_b-c"

    with pytest.raises(ValueError):
        cargo_sparse_index_url("")
    with pytest.raises(ValueError):
        cargo_sparse_index_url("bad/name")


# ── 2. Tier-2 Cargo Sparse Index ETag -> 304 Tests ────────────────────────────


def test_tier2_cargo_sparse_index_etag_304_and_yanked_latest(tmp_path: Path) -> None:
    clock = FakeClock(start=10_000.0)
    cache = DepsCache(tmp_path / "cache", clock_fn=clock.clock)

    ndjson = "\n".join(
        [
            json.dumps(
                {
                    "name": "rustix",
                    "vers": "1.1.4",
                    "deps": [],
                    "yanked": True,
                    "rust_version": "1.75",
                    "pubtime": "2026-01-19T14:22:00Z",
                }
            ),
            json.dumps(
                {
                    "name": "rustix",
                    "vers": "1.1.6",
                    "deps": [],
                    "yanked": False,
                    "rust_version": "1.75",
                    "pubtime": "2026-03-01T00:00:00Z",
                }
            ),
            json.dumps(
                {
                    "name": "rustix",
                    "vers": "2.0.0-alpha.1",
                    "deps": [],
                    "yanked": False,
                }
            ),
            json.dumps(
                {
                    "name": "rustix",
                    "vers": "1.2.0",
                    "deps": [],
                    "yanked": True,
                }
            ),
        ]
    )

    etag_val = '"rustix-etag-v1"'
    seen_if_none_match: list[str | None] = []

    def handler(
        method: str,
        url: str,
        headers: Mapping[str, str],
        _body: bytes | None,
    ) -> HttpResponse:
        assert method == "GET"
        assert url == "https://index.crates.io/ru/st/rustix"
        inm = headers.get("If-None-Match")
        seen_if_none_match.append(inm)
        if inm == etag_val:
            return HttpResponse(status=304, headers={"ETag": etag_val}, body=b"", wire_bytes=0)
        return _text_response(ndjson, headers={"ETag": etag_val})

    pool = _make_pool(FakeTransport(handler), clock=clock)

    # Cold fetch: 200 OK, ignores yanked 1.2.0 and prerelease 2.0.0-alpha.1 -> latest is 1.1.6
    n1 = _make_node("cargo", "rustix", "1.1.4")
    g1 = DepsGraph(generated_at="2026-06-01T00:00:00Z", nodes={n1.purl: n1})
    st1 = enrich_graph_tier2(
        g1,
        cache=cache,
        pool=pool,
        options=DepsOptions(check_updates=True, check_yanked=True),
    )
    assert isinstance(st1, Tier2Stats)
    assert st1.http_calls == 1
    assert st1.status_304 == 0
    assert st1.updates_checked == 1
    assert st1.yanked_checked == 1
    assert n1.yanked is True
    assert n1.latest_version == "1.1.6"
    assert n1.rust_version == "1.75"
    assert n1.published_at == "2026-01-19T14:22:00Z"

    # Advance past 1h TTL -> sends If-None-Match, gets 304 Not Modified, refreshes timestamp
    clock.advance(4000.0)
    n2 = _make_node("cargo", "rustix", "1.1.4")
    g2 = DepsGraph(generated_at="2026-06-01T02:00:00Z", nodes={n2.purl: n2})
    st2 = enrich_graph_tier2(
        g2,
        cache=cache,
        pool=pool,
        options=DepsOptions(check_updates=True, check_yanked=True),
    )
    assert st2.http_calls == 1
    assert st2.status_304 == 1
    assert n2.yanked is True
    assert n2.latest_version == "1.1.6"
    assert seen_if_none_match == [None, etag_val]

    # Immediately afterwards (without refresh), refreshed cache is fresh -> 0 HTTP calls!
    n3 = _make_node("cargo", "rustix", "1.1.4")
    g3 = DepsGraph(generated_at="2026-06-01T02:01:00Z", nodes={n3.purl: n3})
    st3 = enrich_graph_tier2(
        g3,
        cache=cache,
        pool=pool,
        options=DepsOptions(check_updates=True, check_yanked=True),
    )
    assert st3.http_calls == 0
    assert st3.cache_hits == 1
    assert n3.yanked is True
    assert n3.latest_version == "1.1.6"

    # With refresh=True while fresh, still sends If-None-Match -> 304!
    n4 = _make_node("cargo", "rustix", "1.1.4")
    g4 = DepsGraph(generated_at="2026-06-01T02:02:00Z", nodes={n4.purl: n4})
    st4 = enrich_graph_tier2(
        g4,
        cache=cache,
        pool=pool,
        options=DepsOptions(check_updates=True, check_yanked=True, refresh=True),
    )
    assert st4.http_calls == 1
    assert st4.status_304 == 1
    assert n4.latest_version == "1.1.6"


# ── 3. Tier-2 PyPI Direct .metadata + Real Wheel 2-Request HTTP Range Fallback


def test_parse_core_metadata_pep639_and_classifier_fallback() -> None:
    pep639_meta = (
        "Metadata-Version: 2.4\n"
        "Name: demo-pkg\n"
        "Version: 1.2.0\n"
        "Summary: Fast demo library\n"
        "License-Expression: MIT OR Apache-2.0\n"
        "Requires-Python: >=3.12\n"
        "Requires-Dist: anyio>=4.0\n"
        "Requires-Dist: pytest>=8.0; extra == 'dev'\n"
        "Project-URL: Repository, https://github.com/example/demo-pkg\n"
        "Classifier: License :: OSI Approved :: MIT License\n"
    )
    parsed = parse_core_metadata(pep639_meta)
    assert parsed["license_expression"] == "MIT OR Apache-2.0"
    assert parsed["licenses"] == ["MIT OR Apache-2.0"]
    assert parsed["requires_python"] == ">=3.12"
    assert parsed["requires_dist"] == ["anyio>=4.0", "pytest>=8.0; extra == 'dev'"]
    assert parsed["summary"] == "Fast demo library"
    assert parsed["project_urls"]["Repository"] == "https://github.com/example/demo-pkg"

    clf_only = (
        "Metadata-Version: 2.1\n"
        "Name: legacy-pkg\n"
        "Version: 0.4.6\n"
        "License: UNKNOWN\n"
        "Classifier: License :: OSI Approved :: BSD License\n"
    )
    parsed_clf = parse_core_metadata(clf_only)
    assert parsed_clf["license_expression"] is None
    assert parsed_clf["license"] is None
    assert parsed_clf["licenses"] == ["BSD"]


def test_tier2_pypi_direct_metadata_and_real_wheel_2request_range_zip_fallback(
    tmp_path: Path,
) -> None:
    direct_wheel_url = (
        "https://files.pythonhosted.org/packages/aa/bb/fast_pkg-2.0.0-py3-none-any.whl"
    )
    range_wheel_url = (
        "https://files.pythonhosted.org/packages/cc/dd/native_pkg-1.0.0-cp312-manylinux.whl"
    )

    direct_metadata_text = (
        "Metadata-Version: 2.4\n"
        "Name: fast-pkg\n"
        "Version: 2.0.0\n"
        "Summary: Direct PEP 658 metadata package\n"
        "License-Expression: Apache-2.0\n"
        "Requires-Python: >=3.11\n"
    )
    range_metadata_text = (
        "Metadata-Version: 2.4\n"
        "Name: native-pkg\n"
        "Version: 1.0.0\n"
        "Summary: Native binary wheel without .metadata sidecar\n"
        "License-Expression: MIT AND BSD-3-Clause\n"
        "Requires-Python: >=3.12\n"
        "Project-URL: Source, https://github.com/example/native-pkg\n"
    )

    # Real >120 KiB ZIP wheel with METADATA at offset 0 -> forces exact 2-request HTTP Range!
    wheel_bytes = _build_in_memory_wheel(
        dist_info_dir="native_pkg-1.0.0.dist-info",
        metadata_text=range_metadata_text,
        binary_size=120_000,
        compression=zipfile.ZIP_DEFLATED,
        metadata_first=True,
    )
    assert len(wheel_bytes) > 100_000

    range_headers_seen: list[str] = []

    def handler(
        method: str,
        url: str,
        headers: Mapping[str, str],
        _body: bytes | None,
    ) -> HttpResponse:
        if url == f"{direct_wheel_url}.metadata":
            return _text_response(direct_metadata_text)
        if url == f"{range_wheel_url}.metadata":
            return HttpResponse(status=404, headers={}, body=b"not found", wire_bytes=9)
        if url == range_wheel_url:
            if "Range" in headers:
                range_headers_seen.append(headers["Range"])
            return _serve_byte_range(method, headers, wheel_bytes, allow_suffix_range=True)
        return HttpResponse(status=404, headers={}, body=b"", wire_bytes=0)

    cache = DepsCache(tmp_path / "cache")
    transport = FakeTransport(handler)
    pool = _make_pool(transport)

    n_direct = _make_node(
        "pypi", "fast-pkg", "2.0.0", wheel_url=direct_wheel_url, artifact_bytes=12345
    )
    n_range = _make_node(
        "pypi", "native-pkg", "1.0.0", wheel_url=range_wheel_url, artifact_bytes=len(wheel_bytes)
    )
    graph = DepsGraph(
        generated_at="2026-06-01T00:00:00Z",
        nodes={n_direct.purl: n_direct, n_range.purl: n_range},
    )

    stats = enrich_graph_tier2(
        graph,
        cache=cache,
        pool=pool,
        options=DepsOptions(enrich_sizes=True),
    )

    assert stats.warnings == []
    assert stats.range_zip_fallbacks == 1
    assert stats.sizes_enriched == 2
    # Exact 2 Range requests: tail (-65536) + local header slice (0-...)
    assert len(range_headers_seen) == 2
    assert range_headers_seen[0] == "bytes=-65536"
    assert range_headers_seen[1].startswith("bytes=0-")

    # Verify extracted PEP 639 License-Expression and metadata from both paths!
    assert n_direct.licenses == ["Apache-2.0"]
    assert n_direct.requires_python == ">=3.11"
    assert n_direct.description == "Direct PEP 658 metadata package"

    assert n_range.licenses == ["MIT AND BSD-3-Clause"]
    assert n_range.requires_python == ">=3.12"
    assert n_range.description == "Native binary wheel without .metadata sidecar"
    assert n_range.source_repo == "https://github.com/example/native-pkg"

    # Second run hits permanent immutable cache -> 0 HTTP calls!
    n_direct2 = _make_node(
        "pypi", "fast-pkg", "2.0.0", wheel_url=direct_wheel_url, artifact_bytes=12345
    )
    n_range2 = _make_node(
        "pypi", "native-pkg", "1.0.0", wheel_url=range_wheel_url, artifact_bytes=len(wheel_bytes)
    )
    graph2 = DepsGraph(
        generated_at="2026-06-01T00:01:00Z",
        nodes={n_direct2.purl: n_direct2, n_range2.purl: n_range2},
    )
    stats2 = enrich_graph_tier2(
        graph2,
        cache=cache,
        pool=pool,
        options=DepsOptions(enrich_sizes=True),
    )
    assert stats2.http_calls == 0
    assert stats2.cache_hits == 2
    assert n_range2.licenses == ["MIT AND BSD-3-Clause"]


def test_range_zip_head_fallback_and_stored_compression() -> None:
    """Verify HEAD + explicit Range fallback when suffix-range returns 416, plus ZIP_STORED (0)."""
    wheel_url = "https://files.pythonhosted.org/packages/stored-1.0.0-py3-none-any.whl"
    meta_text = "Metadata-Version: 2.4\nName: stored\nVersion: 1.0.0\nLicense-Expression: ISC\n"
    wheel_bytes = _build_in_memory_wheel(
        dist_info_dir="stored-1.0.0.dist-info",
        metadata_text=meta_text,
        binary_size=90_000,
        compression=zipfile.ZIP_STORED,
        metadata_first=True,
    )

    transport = FakeTransport(
        lambda m, _u, h, _b: _serve_byte_range(m, h, wheel_bytes, allow_suffix_range=False)
    )
    pool = _make_pool(transport)

    extracted, transferred = fetch_wheel_metadata_via_range(wheel_url, pool=pool)
    assert extracted is not None
    assert "License-Expression: ISC" in extracted
    assert transferred < len(wheel_bytes)
    methods = [c["method"] for c in transport.calls]
    assert methods == ["GET", "HEAD", "GET", "GET"]


def test_tier2_pypi_versioned_json_and_simple_api_etag_304(tmp_path: Path) -> None:
    clock = FakeClock(start=20_000.0)
    cache = DepsCache(tmp_path / "cache", clock_fn=clock.clock)

    def handler(
        method: str,
        url: str,
        headers: Mapping[str, str],
        _body: bytes | None,
    ) -> HttpResponse:
        assert method == "GET"
        if url == "https://pypi.org/pypi/pydantic/2.10.0/json":
            if headers.get("If-None-Match") == '"ver-etag"':
                return HttpResponse(
                    status=304, headers={"ETag": '"ver-etag"'}, body=b"", wire_bytes=0
                )
            return _json_response(
                {
                    "info": {
                        "yanked": True,
                        "requires_python": ">=3.9",
                        "license_expression": "MIT",
                        "summary": "Data validation",
                    },
                    "urls": [
                        {
                            "packagetype": "bdist_wheel",
                            "url": "https://files.pythonhosted.org/pydantic-2.10.0-py3-none-any.whl",
                            "size": 430_000,
                            "yanked": True,
                            "upload_time_iso_8601": "2026-02-01T00:00:00Z",
                        }
                    ],
                },
                headers={"ETag": '"ver-etag"'},
            )
        if url == "https://pypi.org/simple/pydantic/":
            assert headers.get("Accept") == PYPI_SIMPLE_ACCEPT
            if headers.get("If-None-Match") == '"simple-etag"':
                return HttpResponse(
                    status=304, headers={"ETag": '"simple-etag"'}, body=b"", wire_bytes=0
                )
            return _json_response(
                {
                    "name": "pydantic",
                    "versions": ["2.10.0", "2.13.4", "3.0.0a1", "2.14.0"],
                    "files": [
                        {"filename": "pydantic-2.10.0-py3-none-any.whl", "yanked": True},
                        {"filename": "pydantic-2.13.4-py3-none-any.whl", "yanked": False},
                        {"filename": "pydantic-2.14.0-py3-none-any.whl", "yanked": "regression"},
                        {"filename": "pydantic-3.0.0a1-py3-none-any.whl", "yanked": False},
                    ],
                },
                headers={"ETag": '"simple-etag"'},
            )
        return HttpResponse(status=404, headers={}, body=b"", wire_bytes=0)

    pool = _make_pool(FakeTransport(handler), clock=clock)
    node = _make_node("pypi", "pydantic", "2.10.0")
    graph = DepsGraph(generated_at="2026-06-01T00:00:00Z", nodes={node.purl: node})

    st1 = enrich_graph_tier2(
        graph,
        cache=cache,
        pool=pool,
        options=DepsOptions(enrich_sizes=True, check_updates=True, check_yanked=True),
    )
    assert st1.http_calls == 2
    assert st1.updates_checked == 1
    assert st1.yanked_checked == 1
    assert st1.sizes_enriched == 1
    assert node.yanked is True
    assert node.latest_version == "2.13.4"
    assert node.artifact_bytes == 430_000
    assert node.requires_python == ">=3.9"

    # Refresh revalidates both endpoints via ETag -> 304
    node2 = _make_node("pypi", "pydantic", "2.10.0")
    graph2 = DepsGraph(generated_at="2026-06-01T00:05:00Z", nodes={node2.purl: node2})
    st2 = enrich_graph_tier2(
        graph2,
        cache=cache,
        pool=pool,
        options=DepsOptions(check_updates=True, check_yanked=True, refresh=True),
    )
    assert st2.http_calls == 2
    assert st2.status_304 == 2
    assert node2.yanked is True
    assert node2.latest_version == "2.13.4"


# ── 4. Tier-2 npm Immutable /<enc_pkg>/<ver> and /latest Tests ────────────────


def test_tier2_npm_immutable_sizes_install_script_platform_bytes_and_latest(
    tmp_path: Path,
) -> None:
    def handler(
        method: str,
        url: str,
        headers: Mapping[str, str],
        _body: bytes | None,
    ) -> HttpResponse:
        assert method == "GET"
        if url == "https://registry.npmjs.org/esbuild/0.25.0":
            return _json_response(
                {
                    "name": "esbuild",
                    "version": "0.25.0",
                    "license": "MIT",
                    "scripts": {"postinstall": "node install.js"},
                    "dist": {"unpackedSize": 125_000, "fileCount": 14},
                }
            )
        if url == "https://registry.npmjs.org/%40esbuild%2Fandroid-arm64/0.25.0":
            return _json_response(
                {
                    "name": "@esbuild/android-arm64",
                    "version": "0.25.0",
                    "license": "MIT",
                    "deprecated": "Use newer binary",
                    "os": ["android"],
                    "cpu": ["arm64"],
                    "dist": {"unpackedSize": 11_500_000, "fileCount": 4},
                }
            )
        if url == "https://registry.npmjs.org/esbuild/latest":
            if headers.get("If-None-Match") == '"esbuild-latest"':
                return HttpResponse(
                    status=304, headers={"ETag": '"esbuild-latest"'}, body=b"", wire_bytes=0
                )
            return _json_response({"version": "0.25.4"}, headers={"ETag": '"esbuild-latest"'})
        if url == "https://registry.npmjs.org/%40esbuild%2Fandroid-arm64/latest":
            return _json_response({"version": "0.25.4"})
        return HttpResponse(status=404, headers={}, body=b"", wire_bytes=0)

    cache = DepsCache(tmp_path / "cache")
    transport = FakeTransport(handler)
    pool = _make_pool(transport)

    n_main = _make_node("npm", "esbuild", "0.25.0", active_platform=True)
    n_non_host = _make_node("npm", "@esbuild/android-arm64", "0.25.0", active_platform=False)
    graph = DepsGraph(
        generated_at="2026-06-01T00:00:00Z",
        nodes={n_main.purl: n_main, n_non_host.purl: n_non_host},
    )

    stats = enrich_graph_tier2(
        graph,
        cache=cache,
        pool=pool,
        options=DepsOptions(enrich_sizes=True, check_updates=True),
    )

    assert stats.warnings == []
    assert stats.sizes_enriched == 2
    assert stats.updates_checked == 2
    assert stats.http_calls == 4

    assert n_main.artifact_bytes == 125_000
    assert n_main.active_platform_bytes == 125_000
    assert n_main.has_install_script is True
    assert n_main.latest_version == "0.25.4"
    assert n_main.licenses == ["MIT"]

    # Non-host optional binary keeps full lockfile artifact_bytes, but active_platform_bytes == 0!
    assert n_non_host.artifact_bytes == 11_500_000
    assert n_non_host.active_platform_bytes == 0
    assert n_non_host.has_install_script is False
    assert n_non_host.deprecated is True
    assert n_non_host.deprecated_reason == "Use newer binary"
    assert n_non_host.latest_version == "0.25.4"

    # Non-refresh run hits cache for both /<enc_pkg>/<ver> and /latest (0 HTTP calls)
    n_main_cached = _make_node("npm", "esbuild", "0.25.0", active_platform=True)
    g_cached = DepsGraph(
        generated_at="2026-06-01T00:05:00Z", nodes={n_main_cached.purl: n_main_cached}
    )
    st_cached = enrich_graph_tier2(
        g_cached,
        cache=cache,
        pool=pool,
        options=DepsOptions(enrich_sizes=True, check_updates=True),
    )
    assert st_cached.cache_hits == 2
    assert st_cached.http_calls == 0

    # Refresh revalidates BOTH /<enc_pkg>/<ver> (A17: catches post-publish deprecation) and /latest (304)
    n_main2 = _make_node("npm", "esbuild", "0.25.0", active_platform=True)
    g2 = DepsGraph(generated_at="2026-06-01T00:10:00Z", nodes={n_main2.purl: n_main2})
    st2 = enrich_graph_tier2(
        g2,
        cache=cache,
        pool=pool,
        options=DepsOptions(enrich_sizes=True, check_updates=True, refresh=True),
    )
    assert st2.cache_hits == 0
    assert st2.http_calls == 2
    assert st2.status_304 == 1
    assert n_main2.artifact_bytes == 125_000
    assert n_main2.latest_version == "0.25.4"


# ── 5. Tier-2 Strict Offline Guarantee ────────────────────────────────────────


def test_tier2_blocks_unsafe_wheel_url_and_zip_bomb(tmp_path: Path) -> None:
    import zlib

    from vizz.deps.tier2 import MAX_METADATA_BYTES, _decompress_zip_entry

    # 1. Deflate bomb (> MAX_METADATA_BYTES) is rejected cleanly without full allocation
    comp = zlib.compressobj(level=9, wbits=-15)
    bomb = comp.compress(b"A" * (MAX_METADATA_BYTES + 8192)) + comp.flush()
    assert _decompress_zip_entry(bomb, 8) is None

    # 2. Untrusted wheel_url pointing at cloud metadata / HTTP / localhost triggers warning and 0 calls
    calls: list[str] = []

    class _NoCallTransport:
        def request(
            self,
            method: str,
            url: str,
            *,
            headers: Mapping[str, str],
            body: bytes | None,
            timeout: float,
        ) -> HttpResponse:
            del method, headers, body, timeout
            calls.append(url)
            return HttpResponse(status=200, headers={}, body=b"oops", wire_bytes=4)

    purl = make_purl("pypi", "evilpkg", "1.0.0")
    g = DepsGraph(
        generated_at="2026-12-31T00:00:00Z",
        nodes={
            purl: DepNode(
                purl=purl,
                ecosystem="pypi",
                name="evilpkg",
                version="1.0.0",
                wheel_url="http://169.254.169.254/latest/meta-data/evil.whl",
            )
        },
    )
    pool = RateLimitedHttpPool(transport=_NoCallTransport(), sleep_fn=lambda _s: None)
    stats = enrich_graph_tier2(
        g,
        cache=DepsCache(tmp_path / "cache"),
        pool=pool,
        options=DepsOptions(enrich_sizes=True),
    )
    pool.close()
    assert all("169.254.169.254" not in u for u in calls)
    assert any("unsafe wheel URL" in w for w in stats.warnings)


def test_tier2_offline_strict_zero_http_calls(tmp_path: Path) -> None:
    def fail_transport(_m: str, _u: str, _h: Mapping[str, str], _b: bytes | None) -> HttpResponse:
        raise AssertionError("Transport must NEVER be called when options.offline=True")

    cache = DepsCache(tmp_path / "cache")
    # Pre-seed one cached npm immutable record to confirm offline reads cache without network
    cache.put(
        "immutable",
        "ver:chalk@5.4.1",
        {
            "found": True,
            "unpackedSize": 42_000,
            "hasInstallScript": False,
            "deprecated": False,
            "deprecatedReason": None,
            "licenses": ["MIT"],
            "description": "Terminal styling",
        },
        ecosystem="npm",
    )

    transport = FakeTransport(fail_transport)
    pool = _make_pool(transport)

    n_npm = _make_node("npm", "chalk", "5.4.1")
    n_cargo = _make_node("cargo", "serde", "1.0.219")
    n_pypi = _make_node(
        "pypi",
        "anyio",
        "4.9.0",
        wheel_url="https://files.pythonhosted.org/anyio-4.9.0-py3-none-any.whl",
    )
    graph = DepsGraph(
        generated_at="2026-06-01T00:00:00Z",
        nodes={n_npm.purl: n_npm, n_cargo.purl: n_cargo, n_pypi.purl: n_pypi},
    )

    stats = enrich_graph_tier2(
        graph,
        cache=cache,
        pool=pool,
        options=DepsOptions(
            offline=True,
            enrich_sizes=True,
            check_updates=True,
            check_yanked=True,
        ),
    )

    assert stats.http_calls == 0
    assert transport.calls == []
    assert stats.cache_hits == 1
    assert n_npm.artifact_bytes == 42_000
    assert n_npm.active_platform_bytes == 42_000
    assert n_cargo.latest_version is None
    assert n_pypi.latest_version is None


# ── 6. parse_remote_spec & Version Matcher Tests ──────────────────────────────


@pytest.mark.parametrize(
    ("spec", "expected"),
    [
        ("cargo:clap", ("cargo", "clap", None)),
        ("cargo:clap@4.6.4", ("cargo", "clap", "4.6.4")),
        ("cargo:oxc_parser@0.70.0", ("cargo", "oxc_parser", "0.70.0")),
        ("pypi:fastapi", ("pypi", "fastapi", None)),
        ("pypi:FastAPI==0.170.9", ("pypi", "fastapi", "0.170.9")),
        ("pypi:ruamel.yaml@0.18.10", ("pypi", "ruamel-yaml", "0.18.10")),
        ("npm:express", ("npm", "express", None)),
        ("npm:express@5.3.0", ("npm", "express", "5.3.0")),
        ("npm:@biomejs/biome@2.5.2", ("npm", "@biomejs/biome", "2.5.2")),
        ("npm:@types/node", ("npm", "@types/node", None)),
    ],
)
def test_parse_remote_spec_valid(spec: str, expected: tuple[Ecosystem, str, str | None]) -> None:
    assert parse_remote_spec(spec) == expected


@pytest.mark.parametrize(
    "bad_spec",
    [
        "",
        "clap",
        "go:cobra@1.0.0",
        "cargo:",
        "cargo:@1.0.0",
        "cargo:clap@",
        "cargo:clap@1@2",
        "pypi:",
        "pypi:fastapi==",
        "pypi:fastapi==1.0@2.0",
        "npm:@scope",
        "npm:@scope/",
        "npm:@scope/pkg@",
        "npm:unscoped/bad",
        "pypi:has space",
    ],
)
def test_parse_remote_spec_invalid(bad_spec: str) -> None:
    with pytest.raises(ValueError):
        parse_remote_spec(bad_spec)


def test_version_matchers_cargo_npm_pep440() -> None:
    assert matches_cargo_req("4.6.10", "^4.6.4")
    assert not matches_cargo_req("5.0.0", "^4.6.4")
    assert matches_cargo_req("0.2.9", "0.2.3")
    assert not matches_cargo_req("0.3.0", "0.2.3")
    assert matches_cargo_req("1.2.9", "~1.2.3")
    assert not matches_cargo_req("1.3.0", "~1.2.3")

    assert matches_npm_req("2.1.0", "^2.0.0")
    assert matches_npm_req("1.5.0", ">=1.0.0 <2.0.0 || ^3.0.0")
    assert not matches_npm_req("2.5.0", ">=1.0.0 <2.0.0 || ^3.0.0")

    assert matches_pep440_spec("0.46.2", ">=0.40.0,<0.47.0,!=0.42.0")
    assert not matches_pep440_spec("0.42.0", ">=0.40.0,<0.47.0,!=0.42.0")
    assert matches_pep440_spec("2.9.1", "~=2.7")
    assert not matches_pep440_spec("3.0.0", "~=2.7")


# ── 7. resolve_remote_package Tests (npm, PyPI, Cargo) ────────────────────────


def _mock_tier1_empty(url: str, body: bytes | None) -> HttpResponse | None:
    payload: dict[str, Any] = json.loads(body.decode("utf-8")) if body else {}
    if url == "https://api.deps.dev/v3alpha/versionbatch":
        reqs: list[dict[str, Any]] = payload.get("requests", [])
        responses = [
            {
                "request": req,
                "version": {
                    "versionKey": req["versionKey"],
                    "publishedAt": "2026-04-01T00:00:00Z",
                    "isDefault": True,
                    "licenses": ["MIT"],
                    "relatedProjects": [],
                    "advisoryKeys": [],
                },
            }
            for req in reqs
        ]
        return _json_response({"responses": responses, "nextPageToken": ""})
    if url == "https://api.deps.dev/v3alpha/projectbatch":
        return _json_response({"responses": [], "nextPageToken": ""})
    if url == "https://api.osv.dev/v1/querybatch":
        queries: list[dict[str, Any]] = payload.get("queries", [])
        return _json_response({"results": [{} for _ in queries]})
    return None


def test_resolve_remote_npm_express_deps_dev_and_requirements(tmp_path: Path) -> None:
    def handler(
        method: str,
        url: str,
        _headers: Mapping[str, str],
        body: bytes | None,
    ) -> HttpResponse:
        t1 = _mock_tier1_empty(url, body)
        if t1 is not None:
            return t1
        if (
            method == "GET"
            and url
            == "https://api.deps.dev/v3/systems/npm/packages/express/versions/5.3.0:dependencies"
        ):
            return _json_response(
                {
                    "nodes": [
                        {
                            "versionKey": {"system": "NPM", "name": "express", "version": "5.3.0"},
                            "relation": "SELF",
                        },
                        {
                            "versionKey": {"system": "NPM", "name": "accepts", "version": "2.0.0"},
                            "relation": "DIRECT",
                        },
                        {
                            "versionKey": {"system": "NPM", "name": "fsevents", "version": "2.3.3"},
                            "relation": "DIRECT",
                        },
                        {
                            "versionKey": {"system": "NPM", "name": "react", "version": "19.1.0"},
                            "relation": "DIRECT",
                        },
                        {
                            "versionKey": {
                                "system": "NPM",
                                "name": "mime-types",
                                "version": "3.0.1",
                            },
                            "relation": "INDIRECT",
                        },
                    ],
                    "edges": [
                        {"fromNode": 0, "toNode": 1, "requirement": "^2.0.0"},
                        {"fromNode": 0, "toNode": 2, "requirement": "^2.3.0"},
                        {"fromNode": 0, "toNode": 3, "requirement": ">=18"},
                        {"fromNode": 1, "toNode": 4, "requirement": "^3.0.0"},
                    ],
                }
            )
        if (
            method == "GET"
            and url
            == "https://api.deps.dev/v3/systems/npm/packages/express/versions/5.3.0:requirements"
        ):
            return _json_response(
                {
                    "npm": {
                        "dependencies": {
                            "dependencies": {"accepts": "^2.0.0"},
                            "optionalDependencies": {"fsevents": "^2.3.0"},
                            "peerDependencies": {"react": ">=18"},
                        }
                    }
                }
            )
        return HttpResponse(status=404, headers={}, body=b"", wire_bytes=0)

    pool = _make_pool(FakeTransport(handler))
    graph = resolve_remote_package(
        "npm:express@5.3.0",
        options=DepsOptions(cache_dir=tmp_path / "cache"),
        pool=pool,
        now=datetime(2026, 6, 1, tzinfo=UTC),
    )

    assert graph.to_dict()["schema"] == SCHEMA_VERSION
    assert graph.ecosystems == ["npm"]
    root_purl = make_purl("npm", "express", "5.3.0")
    assert graph.roots == [root_purl]
    assert graph.nodes[root_purl].is_root is True
    assert graph.metrics["resolutionPath"] == "deps.dev:dependencies"
    assert len(graph.nodes) == 5

    scopes_by_target = {e.target: e.scope for e in graph.edges if e.source == root_purl}
    assert scopes_by_target[make_purl("npm", "accepts", "2.0.0")] == "runtime"
    assert scopes_by_target[make_purl("npm", "fsevents", "2.3.3")] == "optional"
    assert scopes_by_target[make_purl("npm", "react", "19.1.0")] == "peer"
    assert graph.nodes[make_purl("npm", "mime-types", "3.0.1")].depth == 2
    assert graph.nodes[root_purl].licenses == ["MIT"]


def test_resolve_remote_npm_fallback_direct_bfs_on_deps_dev_404(tmp_path: Path) -> None:
    def handler(
        _method: str,
        url: str,
        _headers: Mapping[str, str],
        body: bytes | None,
    ) -> HttpResponse:
        t1 = _mock_tier1_empty(url, body)
        if t1 is not None:
            return t1
        if url == "https://registry.npmjs.org/%40acme%2Ftool/latest":
            return _json_response({"version": "1.2.0"})
        if url == "https://registry.npmjs.org/%40acme%2Ftool/1.2.0":
            return _json_response(
                {
                    "name": "@acme/tool",
                    "version": "1.2.0",
                    "dependencies": {"tiny-dep": "^1.0.0"},
                    "dist": {"unpackedSize": 8000},
                }
            )
        if url == "https://registry.npmjs.org/tiny-dep/latest":
            return _json_response({"version": "1.4.2"})
        if url == "https://registry.npmjs.org/tiny-dep/1.4.2":
            return _json_response(
                {
                    "name": "tiny-dep",
                    "version": "1.4.2",
                    "dependencies": {},
                    "dist": {"unpackedSize": 2000},
                }
            )
        return HttpResponse(status=404, headers={}, body=b"", wire_bytes=0)

    pool = _make_pool(FakeTransport(handler))
    graph = resolve_remote_package(
        "npm:@acme/tool",
        options=DepsOptions(cache_dir=tmp_path / "cache"),
        pool=pool,
        now=datetime(2026, 6, 1, tzinfo=UTC),
    )

    assert graph.metrics["resolutionPath"] == "npm:direct-bfs"
    root_purl = make_purl("npm", "@acme/tool", "1.2.0")
    dep_purl = make_purl("npm", "tiny-dep", "1.4.2")
    assert graph.roots == [root_purl]
    assert dep_purl in graph.nodes
    assert graph.nodes[dep_purl].artifact_bytes == 2000


def test_resolve_remote_pypi_fastapi_pep508_bfs_fallback(tmp_path: Path) -> None:
    def handler(
        _method: str,
        url: str,
        _headers: Mapping[str, str],
        body: bytes | None,
    ) -> HttpResponse:
        t1 = _mock_tier1_empty(url, body)
        if t1 is not None:
            return t1
        if url == "https://pypi.org/pypi/fastapi/0.170.9/json":
            return _json_response(
                {
                    "info": {
                        "name": "fastapi",
                        "version": "0.170.9",
                        "summary": "FastAPI framework",
                        "license_expression": "MIT",
                        "requires_python": ">=3.10",
                        "requires_dist": [
                            "starlette>=0.40.0,<0.47.0",
                            "pydantic[email]>=2.7.0",
                            'uvicorn>=0.30.0; extra == "standard"',
                        ],
                    },
                    "urls": [
                        {
                            "packagetype": "bdist_wheel",
                            "url": "https://files.pythonhosted.org/fastapi-0.170.9-py3-none-any.whl",
                            "size": 95_000,
                            "upload_time_iso_8601": "2026-05-20T00:00:00Z",
                        }
                    ],
                }
            )
        if url == "https://pypi.org/simple/starlette/":
            return _json_response({"versions": ["0.40.0", "0.46.2", "0.47.0"]})
        if url == "https://pypi.org/pypi/starlette/0.46.2/json":
            return _json_response(
                {
                    "info": {
                        "name": "starlette",
                        "version": "0.46.2",
                        "requires_dist": ["anyio>=3.6.2,<5"],
                    },
                    "urls": [],
                }
            )
        if url == "https://pypi.org/simple/anyio/":
            return _json_response({"versions": ["4.8.0", "4.9.0", "5.0.0"]})
        if url == "https://pypi.org/pypi/anyio/4.9.0/json":
            return _json_response({"info": {"requires_dist": []}, "urls": []})
        if url == "https://pypi.org/simple/pydantic/":
            return _json_response({"versions": ["2.6.0", "2.11.3"]})
        if url == "https://pypi.org/pypi/pydantic/2.11.3/json":
            return _json_response(
                {
                    "info": {
                        "requires_dist": [
                            'email-validator>=2.0.0; extra == "email"',
                            'pytest>=8.0; extra == "dev"',
                        ]
                    },
                    "urls": [],
                }
            )
        if url == "https://pypi.org/simple/email-validator/":
            return _json_response({"versions": ["2.2.0"]})
        if url == "https://pypi.org/pypi/email-validator/2.2.0/json":
            return _json_response({"info": {"requires_dist": []}, "urls": []})
        return HttpResponse(status=404, headers={}, body=b"", wire_bytes=0)

    pool = _make_pool(FakeTransport(handler))
    graph = resolve_remote_package(
        "pypi:fastapi@0.170.9",
        options=DepsOptions(cache_dir=tmp_path / "cache"),
        pool=pool,
        use_uv_cli=False,
        now=datetime(2026, 6, 1, tzinfo=UTC),
    )

    assert graph.metrics["resolutionPath"] == "pypi:pep508-bfs"
    root_purl = make_purl("pypi", "fastapi", "0.170.9")
    assert graph.roots == [root_purl]
    # starlette 0.46.2 (not 0.47.0 because <0.47.0), anyio 4.9.0 (not 5.0.0),
    # pydantic 2.11.3, and email-validator 2.2.0 (activated via pydantic[email]!).
    assert make_purl("pypi", "starlette", "0.46.2") in graph.nodes
    assert make_purl("pypi", "anyio", "4.9.0") in graph.nodes
    assert make_purl("pypi", "pydantic", "2.11.3") in graph.nodes
    assert make_purl("pypi", "email-validator", "2.2.0") in graph.nodes
    # Inactive extras (fastapi[standard] -> uvicorn, pydantic[dev] -> pytest) excluded!
    assert all(n.name not in ("uvicorn", "pytest") for n in graph.nodes.values())
    assert graph.nodes[make_purl("pypi", "anyio", "4.9.0")].depth == 2


def test_resolve_remote_pypi_uv_lock_primary_path_mocked(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Verify native ``uv lock --no-config --no-build`` invocation and synthetic root stripping."""
    captured_cmd: list[str] = []

    def fake_run(
        cmd: list[str],
        *,
        env: Mapping[str, str] | None = None,
        capture_output: bool = True,
        text: bool = True,
        check: bool = False,
        timeout: int = 60,
    ) -> subprocess.CompletedProcess[str]:
        _ = (env, capture_output, text, check, timeout)
        captured_cmd.extend(cmd)
        dir_idx = cmd.index("--directory")
        tmp_dir = Path(cmd[dir_idx + 1])
        uv_lock_content = (
            "version = 1\n"
            "revision = 1\n"
            'requires-python = ">=3.12"\n\n'
            "[[package]]\n"
            'name = "vizz-explore-root"\n'
            'version = "0.0.0"\n'
            'source = { virtual = "." }\n'
            'dependencies = [{ name = "fastapi" }]\n\n'
            "[[package]]\n"
            'name = "fastapi"\n'
            'version = "0.170.9"\n'
            'source = { registry = "https://pypi.org/simple" }\n'
            'dependencies = [{ name = "starlette" }]\n'
            'wheels = [{ url = "https://files.pythonhosted.org/fastapi-0.170.9-py3-none-any.whl", size = 90000 }]\n\n'
            "[[package]]\n"
            'name = "starlette"\n'
            'version = "0.46.2"\n'
            'source = { registry = "https://pypi.org/simple" }\n'
            'wheels = [{ url = "https://files.pythonhosted.org/starlette-0.46.2-py3-none-any.whl", size = 70000 }]\n'
        )
        (tmp_dir / "uv.lock").write_text(uv_lock_content, encoding="utf-8")
        return subprocess.CompletedProcess(cmd, 0, stdout="", stderr="")

    def _fake_which(_name: str) -> str:
        return "/usr/bin/uv"

    monkeypatch.setattr("vizz.deps.explore.shutil.which", _fake_which)
    monkeypatch.setattr("vizz.deps.explore.subprocess.run", fake_run)

    pool = _make_pool(
        FakeTransport(
            lambda _m, u, _h, b: (
                _mock_tier1_empty(u, b)
                or HttpResponse(status=404, headers={}, body=b"", wire_bytes=0)
            )
        )
    )
    graph = resolve_remote_package(
        "pypi:fastapi==0.170.9",
        options=DepsOptions(cache_dir=tmp_path / "cache"),
        pool=pool,
        use_uv_cli=True,
        now=datetime(2026, 6, 1, tzinfo=UTC),
    )

    assert "--no-config" in captured_cmd
    assert "--no-env-file" in captured_cmd
    assert "--no-build" in captured_cmd
    assert graph.metrics["resolutionPath"] == "uv-lock"
    root_purl = make_purl("pypi", "fastapi", "0.170.9")
    assert graph.roots == [root_purl]
    assert all(n.name != "vizz-explore-root" for n in graph.nodes.values())
    assert make_purl("pypi", "starlette", "0.46.2") in graph.nodes
    assert graph.nodes[make_purl("pypi", "starlette", "0.46.2")].depth == 1


def test_resolve_remote_cargo_clap_feature_aware_bfs(tmp_path: Path) -> None:
    """Verify Cargo Sparse Index BFS: features + features2, default expansion, dep:,
    weak dep?/feat, renamed dep.package, build edge, and dev-dep exclusion.
    """
    sparse_db: dict[str, list[dict[str, Any]]] = {
        "https://index.crates.io/cl/ap/clap": [
            {
                "name": "clap",
                "vers": "4.6.4",
                "yanked": False,
                "rust_version": "1.74",
                "pubtime": "2026-04-01T00:00:00Z",
                "v": 2,
                "deps": [
                    {
                        "name": "clap_builder",
                        "req": "^4.6.4",
                        "features": [],
                        "optional": False,
                        "default_features": True,
                        "target": None,
                        "kind": "normal",
                        "package": None,
                    },
                    {
                        "name": "clap_derive",
                        "req": "^4.6.0",
                        "features": [],
                        "optional": True,
                        "default_features": True,
                        "target": None,
                        "kind": "normal",
                        "package": None,
                    },
                    {
                        "name": "jiff-02",
                        "req": "^0.2.0",
                        "features": [],
                        "optional": True,
                        "default_features": True,
                        "target": None,
                        "kind": "normal",
                        "package": "jiff",
                    },
                    {
                        "name": "unused_opt",
                        "req": "^1.0",
                        "features": [],
                        "optional": True,
                        "default_features": True,
                        "target": None,
                        "kind": "normal",
                        "package": None,
                    },
                    {
                        "name": "trycmd",
                        "req": "^1.0",
                        "features": [],
                        "optional": False,
                        "default_features": True,
                        "target": None,
                        "kind": "dev",
                        "package": None,
                    },
                ],
                "features": {
                    "default": ["std", "derive", "time-ext"],
                    "std": ["clap_builder/std"],
                    "derive": ["dep:clap_derive"],
                },
                "features2": {
                    "default": ["color"],
                    "color": ["clap_builder?/color", "unused_opt?/fancy"],
                    "time-ext": ["dep:jiff-02"],
                },
            }
        ],
        "https://index.crates.io/cl/ap/clap_builder": [
            {
                "name": "clap_builder",
                "vers": "4.6.4",
                "yanked": False,
                "v": 2,
                "deps": [
                    {
                        "name": "anstyle",
                        "req": "^1.0.0",
                        "features": [],
                        "optional": True,
                        "default_features": True,
                        "target": None,
                        "kind": "normal",
                        "package": None,
                    },
                    {
                        "name": "cc",
                        "req": "^1.0",
                        "features": [],
                        "optional": False,
                        "default_features": True,
                        "target": None,
                        "kind": "build",
                        "package": None,
                    },
                ],
                "features": {
                    "std": [],
                    "color": ["dep:anstyle"],
                },
                "features2": {},
            }
        ],
        "https://index.crates.io/cl/ap/clap_derive": [
            {"name": "clap_derive", "vers": "4.6.1", "yanked": False, "deps": [], "features": {}}
        ],
        "https://index.crates.io/ji/ff/jiff": [
            {"name": "jiff", "vers": "0.2.5", "yanked": False, "deps": [], "features": {}}
        ],
        "https://index.crates.io/an/st/anstyle": [
            {"name": "anstyle", "vers": "1.0.10", "yanked": False, "deps": [], "features": {}}
        ],
        "https://index.crates.io/2/cc": [
            {"name": "cc", "vers": "1.2.1", "yanked": False, "deps": [], "features": {}}
        ],
    }

    def handler(
        _method: str,
        url: str,
        _headers: Mapping[str, str],
        body: bytes | None,
    ) -> HttpResponse:
        t1 = _mock_tier1_empty(url, body)
        if t1 is not None:
            return t1
        if url in sparse_db:
            return _text_response("\n".join(json.dumps(e) for e in sparse_db[url]))
        return HttpResponse(status=404, headers={}, body=b"", wire_bytes=0)

    pool = _make_pool(FakeTransport(handler))
    graph = resolve_remote_package(
        "cargo:clap@4.6.4",
        options=DepsOptions(cache_dir=tmp_path / "cache"),
        pool=pool,
        now=datetime(2026, 6, 1, tzinfo=UTC),
    )

    assert graph.metrics["resolutionPath"] == "cargo:sparse-bfs"
    root_purl = make_purl("cargo", "clap", "4.6.4")
    builder_purl = make_purl("cargo", "clap_builder", "4.6.4")
    derive_purl = make_purl("cargo", "clap_derive", "4.6.1")
    jiff_purl = make_purl("cargo", "jiff", "0.2.5")
    anstyle_purl = make_purl("cargo", "anstyle", "1.0.10")
    cc_purl = make_purl("cargo", "cc", "1.2.1")

    assert graph.roots == [root_purl]
    # All active crates resolved:
    # - clap_builder (normal)
    # - clap_derive (optional enabled via features.derive -> dep:clap_derive)
    # - jiff (renamed from jiff-02, optional enabled via features2.time-ext -> dep:jiff-02)
    # - anstyle (activated inside clap_builder because features2.color -> clap_builder?/color!)
    # - cc (build dependency of clap_builder)
    assert set(graph.nodes) == {
        root_purl,
        builder_purl,
        derive_purl,
        jiff_purl,
        anstyle_purl,
        cc_purl,
    }
    # Weak feature unused_opt?/fancy did NOT enable unused_opt, and dev-dep trycmd was excluded!
    assert all(n.name not in ("unused_opt", "trycmd") for n in graph.nodes.values())

    edge_map = {(e.source, e.target): e for e in graph.edges}
    assert edge_map[(root_purl, builder_purl)].scope == "runtime"
    assert edge_map[(root_purl, derive_purl)].scope == "optional"
    assert edge_map[(root_purl, jiff_purl)].scope == "optional"
    assert edge_map[(root_purl, jiff_purl)].renamed_as == "jiff-02"
    assert edge_map[(builder_purl, anstyle_purl)].scope == "optional"
    assert edge_map[(builder_purl, cc_purl)].scope == "build"
    assert graph.nodes[cc_purl].scopes == ["build"]
    assert graph.nodes[root_purl].rust_version == "1.74"


def test_tier2_partial_network_failure_warns_without_aborting(tmp_path: Path) -> None:
    """Partial HTTP/network errors record non-fatal warnings while other nodes still enrich."""

    def handler(
        _method: str,
        url: str,
        _headers: Mapping[str, str],
        _body: bytes | None,
    ) -> HttpResponse:
        if url == "https://registry.npmjs.org/good-pkg/1.0.0":
            return _json_response(
                {
                    "name": "good-pkg",
                    "version": "1.0.0",
                    "dist": {"unpackedSize": 12_345},
                }
            )
        if url == "https://registry.npmjs.org/bad-pkg/1.0.0":
            raise TimeoutError("simulated timeout")
        return HttpResponse(status=500, headers={}, body=b"err", wire_bytes=3)

    cache = DepsCache(tmp_path / "cache")
    pool = _make_pool(FakeTransport(handler))
    n_good = _make_node("npm", "good-pkg", "1.0.0")
    n_bad = _make_node("npm", "bad-pkg", "1.0.0")
    graph = DepsGraph(
        generated_at="2026-06-01T00:00:00Z",
        nodes={n_good.purl: n_good, n_bad.purl: n_bad},
    )

    stats = enrich_graph_tier2(
        graph,
        cache=cache,
        pool=pool,
        options=DepsOptions(enrich_sizes=True),
    )

    assert n_good.artifact_bytes == 12_345
    assert n_bad.artifact_bytes is None
    assert stats.sizes_enriched == 1
    assert len(stats.warnings) == 1
    assert len(graph.warnings) == 1
    assert "bad-pkg" in graph.warnings[0]


def test_range_zip_tail_fastpath_and_200_fallback() -> None:
    """Verify 1-request extraction when METADATA sits inside the last 64 KiB or server returns 200."""
    wheel_url = "https://files.pythonhosted.org/packages/tail-1.0.0-py3-none-any.whl"
    meta_text = "Metadata-Version: 2.4\nName: tail\nVersion: 1.0.0\nLicense-Expression: MIT\n"
    wheel_bytes = _build_in_memory_wheel(
        dist_info_dir="tail-1.0.0.dist-info",
        metadata_text=meta_text,
        binary_size=90_000,
        compression=zipfile.ZIP_DEFLATED,
        metadata_first=False,
    )

    # 1. METADATA at end of archive -> extracted directly from Request 1 (1 HTTP call!)
    t_tail = FakeTransport(
        lambda m, _u, h, _b: _serve_byte_range(m, h, wheel_bytes, allow_suffix_range=True)
    )
    text1, bytes1 = fetch_wheel_metadata_via_range(wheel_url, pool=_make_pool(t_tail))
    assert text1 is not None and "License-Expression: MIT" in text1
    assert len(t_tail.calls) == 1
    assert bytes1 == 65536

    # 2. Server ignores Range and replies 200 OK with full archive -> extracted cleanly in 1 call
    t_full = FakeTransport(
        lambda _m, _u, _h, _b: HttpResponse(
            status=200,
            headers={"Content-Length": str(len(wheel_bytes))},
            body=wheel_bytes,
            wire_bytes=len(wheel_bytes),
        )
    )
    text2, bytes2 = fetch_wheel_metadata_via_range(wheel_url, pool=_make_pool(t_full))
    assert text2 is not None and "License-Expression: MIT" in text2
    assert len(t_full.calls) == 1
    assert bytes2 == len(wheel_bytes)


def test_resolve_remote_with_tier2_flags_and_bounds(tmp_path: Path) -> None:
    """Verify resolve_remote_package wires Tier-2 flags into metrics and honors max_nodes."""

    def handler(
        _method: str,
        url: str,
        _headers: Mapping[str, str],
        body: bytes | None,
    ) -> HttpResponse:
        t1 = _mock_tier1_empty(url, body)
        if t1 is not None:
            return t1
        if url == "https://api.deps.dev/v3/systems/npm/packages/mini/versions/1.0.0:dependencies":
            return _json_response(
                {
                    "nodes": [
                        {
                            "versionKey": {"system": "NPM", "name": "mini", "version": "1.0.0"},
                            "relation": "SELF",
                        },
                        {
                            "versionKey": {"system": "NPM", "name": "leaf", "version": "2.0.0"},
                            "relation": "DIRECT",
                        },
                    ],
                    "edges": [{"fromNode": 0, "toNode": 1, "requirement": "^2.0.0"}],
                }
            )
        if url == "https://api.deps.dev/v3/systems/npm/packages/mini/versions/1.0.0:requirements":
            return _json_response({"npm": {"dependencies": {"dependencies": {"leaf": "^2.0.0"}}}})
        if url == "https://registry.npmjs.org/mini/1.0.0":
            return _json_response({"dist": {"unpackedSize": 5000}})
        if url == "https://registry.npmjs.org/leaf/2.0.0":
            return _json_response({"dist": {"unpackedSize": 3000}})
        if url == "https://registry.npmjs.org/mini/latest":
            return _json_response({"version": "1.1.0"})
        if url == "https://registry.npmjs.org/leaf/latest":
            return _json_response({"version": "2.0.0"})
        return HttpResponse(status=404, headers={}, body=b"", wire_bytes=0)

    pool = _make_pool(FakeTransport(handler))
    graph = resolve_remote_package(
        "npm:mini@1.0.0",
        options=DepsOptions(
            cache_dir=tmp_path / "cache",
            enrich_sizes=True,
            check_updates=True,
        ),
        pool=pool,
        now=datetime(2026, 6, 1, tzinfo=UTC),
    )

    assert graph.nodes[make_purl("npm", "mini", "1.0.0")].artifact_bytes == 5000
    assert graph.nodes[make_purl("npm", "mini", "1.0.0")].latest_version == "1.1.0"
    assert graph.nodes[make_purl("npm", "leaf", "2.0.0")].artifact_bytes == 3000
    assert graph.metrics["totalActivePlatformBytes"] == 3000
    assert graph.metrics["tier2Stats"]["sizesEnriched"] == 2
    assert graph.metrics["tier2Stats"]["updatesChecked"] == 2


# ── 8. PR #52 Regression Tests (A2-A7, A9, A13-A17, B2-B4) ───────────────────


def test_wheel_url_ssrf_allowlist_and_direct_range_rejection() -> None:
    """A2 + B2: trusted host allowlist + SSRF enforcement inside fetch_wheel_metadata_via_range."""
    assert _is_safe_wheel_url("https://files.pythonhosted.org/packages/a.whl")
    assert _is_safe_wheel_url(
        "https://wheels.example.com/a.whl",
        trusted_hosts=frozenset({"wheels.example.com"}),
    )

    for bad_url in (
        "http://files.pythonhosted.org/packages/a.whl",
        "https://files.pythonhosted.org./packages/a.whl",
        "https://evil.example/a.whl",
        "https://127.0.0.1/a.whl",
        "https://127.1/a.whl",
        "https://localhost/a.whl",
        "https://localhost./a.whl",
        "https://2130706433/a.whl",
        "https://169.254.169.254/latest/meta-data/a.whl",
        "https://[::1]/a.whl",
    ):
        assert not _is_safe_wheel_url(bad_url), f"Expected rejection for {bad_url}"

    # Even with a custom trusted_hosts set, loopback/non-canonical/trailing-dot hosts are rejected
    for bad_custom in (
        "https://127.1/a.whl",
        "https://localhost./a.whl",
        "https://2130706433/a.whl",
    ):
        assert not _is_safe_wheel_url(
            bad_custom, trusted_hosts=frozenset({"127.1", "localhost.", "2130706433"})
        )

    transport = FakeTransport(
        lambda _m, _u, _h, _b: (_ for _ in ()).throw(AssertionError("Transport must not be called"))
    )
    pool = _make_pool(transport)

    for direct_bad in (
        "http://127.0.0.1:9999/evil.whl",
        "https://evil.example/evil.whl",
        "https://127.1/evil.whl",
    ):
        text, transferred = fetch_wheel_metadata_via_range(direct_bad, pool=pool)
        assert text is None
        assert transferred == 0
    assert transport.calls == []


def test_range_zip_rejects_zip64_sentinel_and_oversized_cd_or_comp_size() -> None:
    """A2 + B2: reject unresolved ZIP64 0xFFFFFFFF sentinels and oversized cd_size / comp_size."""
    wheel_url = "https://files.pythonhosted.org/packages/crafted-1.0.0-py3-none-any.whl"

    # 1. ZIP64 sentinel (0xFFFFFFFF) without a valid ZIP64 EOCD returns None
    eocd_z64_sentinel = struct.pack(
        "<4sHHHHIIH", b"PK\x05\x06", 0, 0, 1, 1, 0xFFFFFFFF, 0xFFFFFFFF, 0
    )
    assert _find_zip_eocd(eocd_z64_sentinel) is None

    t1 = FakeTransport(
        lambda _m, _u, _h, _b: HttpResponse(
            status=206,
            headers={"Content-Range": f"bytes 0-{len(eocd_z64_sentinel) - 1}/10000000000"},
            body=eocd_z64_sentinel,
            wire_bytes=len(eocd_z64_sentinel),
        )
    )
    res1, _ = fetch_wheel_metadata_via_range(wheel_url, pool=_make_pool(t1))
    assert res1 is None
    assert len(t1.calls) == 1

    # 2. Oversized cd_size (> MAX_ZIP_CD_BYTES) stops before issuing CD Range GET
    huge_cd_size = MAX_ZIP_CD_BYTES + 1024
    eocd_huge_cd = struct.pack("<4sHHHHIIH", b"PK\x05\x06", 0, 0, 1, 1, huge_cd_size, 0, 0)
    t2 = FakeTransport(
        lambda _m, _u, _h, _b: HttpResponse(
            status=206,
            headers={"Content-Range": f"bytes 1000000-{1000000 + len(eocd_huge_cd) - 1}/2000000"},
            body=eocd_huge_cd,
            wire_bytes=len(eocd_huge_cd),
        )
    )
    res2, _ = fetch_wheel_metadata_via_range(wheel_url, pool=_make_pool(t2))
    assert res2 is None
    assert len(t2.calls) == 1

    # 3. Oversized comp_size in Central Directory stops before issuing LFH Range GET
    fname = b"demo-1.0.0.dist-info/METADATA"
    cd_huge_deflate = (
        struct.pack(
            "<4sHHHHHHIIIHHHHHII",
            b"PK\x01\x02",
            20,
            20,
            0,
            8,  # deflate
            0,
            0,
            0,
            MAX_ZIP_COMP_METADATA_BYTES + 1,
            MAX_ZIP_COMP_METADATA_BYTES + 1,
            len(fname),
            0,
            0,
            0,
            0,
            0,
            0,
        )
        + fname
    )
    eocd_for_cd = struct.pack(
        "<4sHHHHIIH", b"PK\x05\x06", 0, 0, 1, 1, len(cd_huge_deflate), 100_000, 0
    )
    tail3 = cd_huge_deflate + eocd_for_cd
    t3 = FakeTransport(
        lambda _m, _u, _h, _b: HttpResponse(
            status=206,
            headers={
                "Content-Range": f"bytes 100000-{100000 + len(tail3) - 1}/{100000 + len(tail3)}"
            },
            body=tail3,
            wire_bytes=len(tail3),
        )
    )
    res3, _ = fetch_wheel_metadata_via_range(wheel_url, pool=_make_pool(t3))
    assert res3 is None
    assert len(t3.calls) == 1

    # 4. Stored (method 0) comp_size > MAX_METADATA_BYTES rejected before LFH Range GET
    cd_huge_stored = (
        struct.pack(
            "<4sHHHHHHIIIHHHHHII",
            b"PK\x01\x02",
            20,
            20,
            0,
            0,  # stored
            0,
            0,
            0,
            MAX_METADATA_BYTES + 1,
            MAX_METADATA_BYTES + 1,
            len(fname),
            0,
            0,
            0,
            0,
            0,
            0,
        )
        + fname
    )
    eocd_stored = struct.pack(
        "<4sHHHHIIH", b"PK\x05\x06", 0, 0, 1, 1, len(cd_huge_stored), 100_000, 0
    )
    tail4 = cd_huge_stored + eocd_stored
    t4 = FakeTransport(
        lambda _m, _u, _h, _b: HttpResponse(
            status=206,
            headers={
                "Content-Range": f"bytes 100000-{100000 + len(tail4) - 1}/{100000 + len(tail4)}"
            },
            body=tail4,
            wire_bytes=len(tail4),
        )
    )
    res4, _ = fetch_wheel_metadata_via_range(wheel_url, pool=_make_pool(t4))
    assert res4 is None
    assert len(t4.calls) == 1


def test_tier2_pypi_check_updates_alone_only_queries_simple_api(tmp_path: Path) -> None:
    """A3: DepsOptions(check_updates=True) alone must ONLY query /simple/<pkg>/."""
    requested_urls: list[str] = []

    def handler(
        _method: str,
        url: str,
        _headers: Mapping[str, str],
        _body: bytes | None,
    ) -> HttpResponse:
        requested_urls.append(url)
        if url.startswith("https://pypi.org/simple/"):
            return _json_response({"versions": ["1.0.0", "1.2.0"], "files": []})
        raise AssertionError(f"Unexpected non-Simple URL requested under --check-updates: {url}")

    n_with_whl = _make_node(
        "pypi",
        "with-whl",
        "1.0.0",
        wheel_url="https://files.pythonhosted.org/packages/with_whl-1.0.0-py3-none-any.whl",
    )
    n_no_whl = _make_node("pypi", "no-whl", "1.0.0", wheel_url=None)
    graph = DepsGraph(
        generated_at="2026-06-01T00:00:00Z",
        nodes={n_with_whl.purl: n_with_whl, n_no_whl.purl: n_no_whl},
    )

    stats = enrich_graph_tier2(
        graph,
        cache=DepsCache(tmp_path / "cache"),
        pool=_make_pool(FakeTransport(handler)),
        options=DepsOptions(check_updates=True),
    )
    assert sorted(requested_urls) == [
        "https://pypi.org/simple/no-whl/",
        "https://pypi.org/simple/with-whl/",
    ]
    assert stats.http_calls == 2
    assert n_with_whl.latest_version == "1.2.0"
    assert n_no_whl.latest_version == "1.2.0"


def test_explore_pypi_simple_cache_parity_yanked_sdists_and_304_ttl_refresh(
    tmp_path: Path,
) -> None:
    """A4: shared simple:<name> cache handles sdist yanks, partial yanks, and 304 TTL refresh."""
    clock = FakeClock(start=50_000.0)
    cache = DepsCache(tmp_path / "cache", clock_fn=clock.clock)
    etag = '"my-pkg-simple-v1"'
    calls = 0

    def handler(
        _method: str,
        url: str,
        headers: Mapping[str, str],
        _body: bytes | None,
    ) -> HttpResponse:
        nonlocal calls
        assert url == "https://pypi.org/simple/my-pkg/"
        calls += 1
        if headers.get("If-None-Match") == etag:
            return HttpResponse(status=304, headers={"ETag": etag}, body=b"", wire_bytes=0)
        return _json_response(
            {
                "name": "my-pkg",
                "versions": ["1.0.0", "1.1.0", "1.2.0"],
                "files": [
                    {"filename": "my_pkg-1.0.0-py3-none-any.whl", "yanked": False},
                    {"filename": "my_pkg-1.1.0-cp312-cp312-manylinux_x86_64.whl", "yanked": False},
                    {"filename": "my_pkg-1.1.0-cp312-cp312-win_amd64.whl", "yanked": True},
                    {"filename": "my_pkg-1.2.0.tar.gz", "yanked": True},
                ],
            },
            headers={"ETag": etag},
        )

    pool = _make_pool(FakeTransport(handler), clock=clock)
    opts = DepsOptions()

    # 1. Cold fetch via explore: excludes sdist-only yanked 1.2.0, keeps partially yanked 1.1.0
    vers1 = _fetch_pypi_simple_versions("my-pkg", cache=cache, pool=pool, options=opts)
    assert vers1 == ["1.0.0", "1.1.0"]
    assert calls == 1

    # Verify shared cache schema matches tier2.summarize_pypi_simple exactly
    cached = cache.get("packages", "simple:my-pkg", ecosystem="pypi", ttl_seconds=3600.0)
    assert cached is not None
    assert cached.data["latestVersion"] == "1.1.0"
    assert cached.data["versions"] == ["1.0.0", "1.1.0", "1.2.0"]
    assert cached.data["yankedByVersion"] == {"1.0.0": False, "1.1.0": False, "1.2.0": True}

    # tier2 --check-updates reads the same cache cleanly with 0 HTTP calls
    n = _make_node("pypi", "my-pkg", "1.0.0")
    g = DepsGraph(generated_at="2026-06-01T00:00:00Z", nodes={n.purl: n})
    t2_stats = enrich_graph_tier2(
        g, cache=cache, pool=pool, options=DepsOptions(check_updates=True)
    )
    assert t2_stats.http_calls == 0
    assert n.latest_version == "1.1.0"

    # 2. Advance past 1h TTL -> 304 Not Modified refreshes fetchedAt
    clock.advance(4000.0)
    vers2 = _fetch_pypi_simple_versions("my-pkg", cache=cache, pool=pool, options=opts)
    assert vers2 == ["1.0.0", "1.1.0"]
    assert calls == 2

    # 3. Immediate follow-up hits refreshed cache -> still only 2 HTTP calls total!
    vers3 = _fetch_pypi_simple_versions("my-pkg", cache=cache, pool=pool, options=opts)
    assert vers3 == ["1.0.0", "1.1.0"]
    assert calls == 2


def test_extract_version_from_pypi_hyphenated_sdist_filenames() -> None:
    """A5: hyphenated PyPI package names with hyphenated sdist versions extract intact."""
    assert _extract_version_from_pypi_filename("my_pkg-1.2.3-rc1.tar.gz", "my-pkg") == "1.2.3-rc1"
    assert (
        _extract_version_from_pypi_filename("my-pkg-1.0.0-post1.tar.gz", "my-pkg") == "1.0.0-post1"
    )
    assert (
        _extract_version_from_pypi_filename("foo_bar-2.0.0-alpha.1.zip", "foo-bar")
        == "2.0.0-alpha.1"
    )
    assert (
        _extract_version_from_pypi_filename("ruamel.yaml-0.18.10-rc2.tar.gz", "ruamel-yaml")
        == "0.18.10-rc2"
    )


def test_tier2_pypi_versioned_json_cache_respects_different_target_platforms(
    tmp_path: Path,
) -> None:
    """A6: ver:<name>@<ver> caches platform-independent files and selects wheel per target."""
    cache = DepsCache(tmp_path / "cache")
    http_count = 0

    def handler(
        _method: str,
        url: str,
        _headers: Mapping[str, str],
        _body: bytes | None,
    ) -> HttpResponse:
        nonlocal http_count
        assert url == "https://pypi.org/pypi/demo/1.0.0/json"
        http_count += 1
        return _json_response(
            {
                "info": {"yanked": False, "license_expression": "MIT"},
                "urls": [
                    {
                        "packagetype": "bdist_wheel",
                        "filename": "demo-1.0.0-cp312-cp312-macosx_14_0_arm64.whl",
                        "url": "https://files.pythonhosted.org/demo-1.0.0-cp312-cp312-macosx_14_0_arm64.whl",
                        "size": 111,
                        "upload_time_iso_8601": "2026-04-01T00:00:00Z",
                    },
                    {
                        "packagetype": "bdist_wheel",
                        "filename": "demo-1.0.0-cp312-cp312-manylinux_2_17_x86_64.whl",
                        "url": "https://files.pythonhosted.org/demo-1.0.0-cp312-cp312-manylinux_2_17_x86_64.whl",
                        "size": 999,
                        "upload_time_iso_8601": "2026-04-01T00:00:00Z",
                    },
                ],
            }
        )

    pool = _make_pool(FakeTransport(handler))

    n_mac = _make_node("pypi", "demo", "1.0.0")
    g_mac = DepsGraph(generated_at="2026-06-01T00:00:00Z", nodes={n_mac.purl: n_mac})
    enrich_graph_tier2(
        g_mac,
        cache=cache,
        pool=pool,
        options=DepsOptions(enrich_sizes=True, target_platform="aarch64-apple-darwin"),
    )
    assert n_mac.artifact_bytes == 111
    assert n_mac.wheel_url is not None and "macosx_14_0_arm64" in n_mac.wheel_url
    assert http_count == 1

    # Second run for Linux hits the same cached entry (0 extra HTTP calls) and picks Linux wheel!
    n_lin = _make_node("pypi", "demo", "1.0.0")
    g_lin = DepsGraph(generated_at="2026-06-01T00:01:00Z", nodes={n_lin.purl: n_lin})
    st_lin = enrich_graph_tier2(
        g_lin,
        cache=cache,
        pool=pool,
        options=DepsOptions(enrich_sizes=True, target_platform="x86_64-unknown-linux-gnu"),
    )
    assert http_count == 1
    assert st_lin.cache_hits == 1
    assert n_lin.artifact_bytes == 999
    assert n_lin.wheel_url is not None and "manylinux_2_17_x86_64" in n_lin.wheel_url

    # Backward tolerance: legacy cache entry lacking `files` still applies cleanly
    cache.put(
        "packages",
        "ver:legacy-pkg@1.0.0",
        {
            "yanked": False,
            "size": 777,
            "wheel_url": "https://files.pythonhosted.org/legacy_pkg-1.0.0-py3-none-any.whl",
            "published_at": "2025-01-01T00:00:00Z",
        },
        ecosystem="pypi",
    )
    n_leg = _make_node("pypi", "legacy-pkg", "1.0.0")
    g_leg = DepsGraph(generated_at="2026-06-01T00:02:00Z", nodes={n_leg.purl: n_leg})
    enrich_graph_tier2(
        g_leg,
        cache=cache,
        pool=pool,
        options=DepsOptions(enrich_sizes=True, offline=True),
    )
    assert n_leg.artifact_bytes == 777


def test_tier2_npm_updates_active_platform_from_registry_os_cpu_and_refresh_deprecated(
    tmp_path: Path,
) -> None:
    """A7 + A17: Yarn v1 node gets active_platform=False/bytes=0 from npm os/cpu, and --refresh updates deprecated."""
    deprecated_flag = False

    def handler(
        _method: str,
        url: str,
        _headers: Mapping[str, str],
        _body: bytes | None,
    ) -> HttpResponse:
        if url == "https://registry.npmjs.org/winbin/1.0.0":
            doc: dict[str, Any] = {
                "name": "winbin",
                "version": "1.0.0",
                "os": ["win32"],
                "cpu": ["x64"],
                "dist": {"unpackedSize": 5_000_000},
            }
            if deprecated_flag:
                doc["deprecated"] = "Post-publish deprecation notice"
            return _json_response(doc)
        return HttpResponse(status=404, headers={}, body=b"", wire_bytes=0)

    cache = DepsCache(tmp_path / "cache")
    pool = _make_pool(FakeTransport(handler))

    n_mac = _make_node("npm", "winbin", "1.0.0", active_platform=True)
    g_mac = DepsGraph(generated_at="2026-06-01T00:00:00Z", nodes={n_mac.purl: n_mac})
    enrich_graph_tier2(
        g_mac,
        cache=cache,
        pool=pool,
        options=DepsOptions(enrich_sizes=True, target_platform="aarch64-apple-darwin"),
    )
    assert n_mac.os_filter == ["win32"]
    assert n_mac.cpu_filter == ["x64"]
    assert n_mac.active_platform is False
    assert n_mac.artifact_bytes == 5_000_000
    assert n_mac.active_platform_bytes == 0
    assert n_mac.deprecated is False

    # Post-publish deprecation picked up when options.refresh=True (A17)
    deprecated_flag = True
    n_win = _make_node("npm", "winbin", "1.0.0", active_platform=True)
    g_win = DepsGraph(generated_at="2026-06-01T00:05:00Z", nodes={n_win.purl: n_win})
    enrich_graph_tier2(
        g_win,
        cache=cache,
        pool=pool,
        options=DepsOptions(enrich_sizes=True, refresh=True, target_platform="win32-x64"),
    )
    assert n_win.active_platform is True
    assert n_win.active_platform_bytes == 5_000_000
    assert n_win.deprecated is True
    assert n_win.deprecated_reason == "Post-publish deprecation notice"


def test_npm_req_hyphen_ranges_and_non_exact_version_resolution(tmp_path: Path) -> None:
    """A9: npm hyphen ranges A - B and exact SemVer gating in _resolve_npm_version_for_req."""
    assert matches_npm_req("1.2.3", "1.2.3 - 2.3.4")
    assert matches_npm_req("1.5.0", "1.2.3 - 2.3.4")
    assert matches_npm_req("2.3.4", "1.2.3 - 2.3.4")
    assert not matches_npm_req("1.2.2", "1.2.3 - 2.3.4")
    assert not matches_npm_req("2.3.5", "1.2.3 - 2.3.4")

    # Partial upper bounds in npm hyphen ranges
    assert matches_npm_req("2.3.9", "1.2.3 - 2.3")
    assert not matches_npm_req("2.4.0", "1.2.3 - 2.3")
    assert matches_npm_req("2.9.9", "1.2 - 2")
    assert not matches_npm_req("3.0.0", "1.2 - 2")
    assert matches_npm_req("1.2.5", "1.2.x")
    assert matches_npm_req("2.0.0", "1.0.0||2.0.0")

    def handler(
        _method: str,
        url: str,
        _headers: Mapping[str, str],
        _body: bytes | None,
    ) -> HttpResponse:
        if url == "https://registry.npmjs.org/foo/latest":
            return _json_response({"version": "3.0.0"})
        if url == "https://registry.npmjs.org/foo":
            return _json_response(
                {"versions": {"1.0.0": {}, "1.2.4": {}, "1.2.9": {}, "2.0.0": {}, "3.0.0": {}}}
            )
        return HttpResponse(status=404, headers={}, body=b"", wire_bytes=0)

    cache = DepsCache(tmp_path / "cache")
    pool = _make_pool(FakeTransport(handler))
    opts = DepsOptions()

    assert (
        _resolve_npm_version_for_req("foo", "1.2.x", cache=cache, pool=pool, options=opts)
        == "1.2.9"
    )
    assert (
        _resolve_npm_version_for_req("foo", "1.0.0||2.0.0", cache=cache, pool=pool, options=opts)
        == "2.0.0"
    )
    assert (
        _resolve_npm_version_for_req("foo", "1.2.3-2.0.0", cache=cache, pool=pool, options=opts)
        != "1.2.3-2.0.0"
    )
    assert (
        _resolve_npm_version_for_req("foo", "1.2.3 - 2.3.4", cache=cache, pool=pool, options=opts)
        == "2.0.0"
    )
    assert (
        _resolve_npm_version_for_req("foo", "1.2.3", cache=cache, pool=pool, options=opts)
        == "1.2.3"
    )


def test_resolve_remote_pypi_pep508_bfs_selects_target_platform_wheel_and_sdist_fallback(
    tmp_path: Path,
) -> None:
    """A13 + A15: PyPI BFS selects target_platform wheel, falls back to sdist, and normalizes reversed extras."""

    def handler(
        _method: str,
        url: str,
        _headers: Mapping[str, str],
        body: bytes | None,
    ) -> HttpResponse:
        t1 = _mock_tier1_empty(url, body)
        if t1 is not None:
            return t1
        if url == "https://pypi.org/pypi/native-a/1.0.0/json":
            return _json_response(
                {
                    "info": {
                        "name": "native-a",
                        "version": "1.0.0",
                        "requires_dist": ["helper[My_Extra]==1.0.0"],
                    },
                    "urls": [
                        {
                            "packagetype": "bdist_wheel",
                            "filename": "native_a-1.0.0-cp312-cp312-macosx_14_0_arm64.whl",
                            "url": "https://files.pythonhosted.org/native_a-1.0.0-cp312-cp312-macosx_14_0_arm64.whl",
                            "size": 111,
                            "upload_time_iso_8601": "2026-03-01T00:00:00Z",
                        },
                        {
                            "packagetype": "bdist_wheel",
                            "filename": "native_a-1.0.0-cp312-cp312-manylinux_2_17_x86_64.whl",
                            "url": "https://files.pythonhosted.org/native_a-1.0.0-cp312-cp312-manylinux_2_17_x86_64.whl",
                            "size": 999,
                            "upload_time_iso_8601": "2026-03-01T00:00:00Z",
                        },
                    ],
                }
            )
        if url == "https://pypi.org/pypi/helper/1.0.0/json":
            return _json_response(
                {
                    "info": {
                        "name": "helper",
                        "version": "1.0.0",
                        "requires_dist": ['sdist-only==2.0.0; "my-extra" == extra'],
                    },
                    "urls": [],
                }
            )
        if url == "https://pypi.org/pypi/sdist-only/2.0.0/json":
            return _json_response(
                {
                    "info": {"name": "sdist-only", "version": "2.0.0", "requires_dist": []},
                    "urls": [
                        {
                            "packagetype": "sdist",
                            "filename": "sdist_only-2.0.0.tar.gz",
                            "url": "https://files.pythonhosted.org/sdist_only-2.0.0.tar.gz",
                            "size": 55_555,
                            "upload_time_iso_8601": "2026-02-15T00:00:00Z",
                        }
                    ],
                }
            )
        return HttpResponse(status=404, headers={}, body=b"", wire_bytes=0)

    pool = _make_pool(FakeTransport(handler))
    g_linux = resolve_remote_package(
        "pypi:native-a@1.0.0",
        options=DepsOptions(
            cache_dir=tmp_path / "cache-linux",
            target_platform="x86_64-unknown-linux-gnu",
        ),
        pool=pool,
        use_uv_cli=False,
        now=datetime(2026, 6, 1, tzinfo=UTC),
    )
    root_linux = g_linux.nodes[make_purl("pypi", "native-a", "1.0.0")]
    assert root_linux.artifact_bytes == 999
    assert root_linux.wheel_url is not None and "manylinux_2_17_x86_64" in root_linux.wheel_url

    sdist_node = g_linux.nodes[make_purl("pypi", "sdist-only", "2.0.0")]
    assert sdist_node.artifact_bytes == 55_555
    assert sdist_node.wheel_url is None
    assert sdist_node.published_at == "2026-02-15T00:00:00Z"

    g_mac = resolve_remote_package(
        "pypi:native-a@1.0.0",
        options=DepsOptions(
            cache_dir=tmp_path / "cache-mac",
            target_platform="aarch64-apple-darwin",
        ),
        pool=pool,
        use_uv_cli=False,
        now=datetime(2026, 6, 1, tzinfo=UTC),
    )
    root_mac = g_mac.nodes[make_purl("pypi", "native-a", "1.0.0")]
    assert root_mac.artifact_bytes == 111
    assert root_mac.wheel_url is not None and "macosx_14_0_arm64" in root_mac.wheel_url


def test_resolve_remote_uv_lock_sanitizes_subprocess_env(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """B3: uv lock passes --no-env-file and strips ambient secrets and UV_INDEX_* overrides."""
    monkeypatch.setenv("UV_INDEX_URL", "https://private.invalid/simple")
    monkeypatch.setenv("UV_EXTRA_INDEX_URL", "https://extra.invalid/simple")
    monkeypatch.setenv("GITHUB_TOKEN", "ghp_secret_should_not_leak")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "aws_secret_should_not_leak")
    monkeypatch.setenv("NETRC", "/tmp/secret-netrc")
    monkeypatch.setenv("SSL_CERT_FILE", "/etc/ssl/custom-ca.pem")

    captured_cmd: list[str] = []
    captured_env: dict[str, str] = {}
    captured_tmp_dir: list[Path] = []

    def fake_run(
        cmd: list[str],
        *,
        env: Mapping[str, str] | None = None,
        capture_output: bool = True,
        text: bool = True,
        check: bool = False,
        timeout: int = 60,
    ) -> subprocess.CompletedProcess[str]:
        _ = (capture_output, text, check, timeout)
        captured_cmd.extend(cmd)
        if env is not None:
            captured_env.update(env)
        tmp_dir = Path(cmd[cmd.index("--directory") + 1])
        captured_tmp_dir.append(tmp_dir)
        (tmp_dir / "uv.lock").write_text(
            "version = 1\nrevision = 1\n\n"
            '[[package]]\nname = "vizz-explore-root"\nversion = "0.0.0"\nsource = { virtual = "." }\n'
            'dependencies = [{ name = "demo" }]\n\n'
            '[[package]]\nname = "demo"\nversion = "1.0.0"\nsource = { registry = "https://pypi.org/simple" }\n',
            encoding="utf-8",
        )
        return subprocess.CompletedProcess(cmd, 0, stdout="", stderr="")

    def _fake_which(_name: str) -> str:
        return "/usr/bin/uv"

    monkeypatch.setattr("vizz.deps.explore.shutil.which", _fake_which)
    monkeypatch.setattr("vizz.deps.explore.subprocess.run", fake_run)

    cache_dir = tmp_path / "cache"
    pool = _make_pool(
        FakeTransport(
            lambda _m, u, _h, b: (
                _mock_tier1_empty(u, b)
                or HttpResponse(status=404, headers={}, body=b"", wire_bytes=0)
            )
        )
    )
    resolve_remote_package(
        "pypi:demo@1.0.0",
        options=DepsOptions(cache_dir=cache_dir),
        pool=pool,
        use_uv_cli=True,
        now=datetime(2026, 6, 1, tzinfo=UTC),
    )

    assert "--no-config" in captured_cmd
    assert "--no-env-file" in captured_cmd
    assert "--no-build" in captured_cmd
    for forbidden in (
        "UV_INDEX_URL",
        "UV_EXTRA_INDEX_URL",
        "GITHUB_TOKEN",
        "AWS_SECRET_ACCESS_KEY",
        "NETRC",
    ):
        assert forbidden not in captured_env
    assert captured_env["SSL_CERT_FILE"] == "/etc/ssl/custom-ca.pem"
    assert captured_env["HOME"] == str(captured_tmp_dir[0])
    assert captured_env["TMPDIR"] == str(captured_tmp_dir[0])
    assert captured_env["UV_CACHE_DIR"] == str(cache_dir / "uv-cache")


@pytest.mark.parametrize(
    "bad_spec",
    [
        "pypi:requests@2.0,!=1.0",
        "pypi:requests==2.0;extra=='dev'",
        "npm:foo@../../bar",
        "cargo:foo@1.0#frag",
        "cargo:foo@1.0?q=1",
        "npm:..",
        "npm:.",
        "npm:@../pkg",
        "npm:@scope/..",
        "npm:foo@1..2",
        "pypi:requests@1.0/2",
    ],
)
def test_parse_remote_spec_rejects_traversal_and_malformed_versions(bad_spec: str) -> None:
    """B4: reject path-traversal names and unvalidated version/specifier injections."""
    with pytest.raises(ValueError):
        parse_remote_spec(bad_spec)


@pytest.mark.parametrize("bad_crate", ["..", ".", "../clap", "a.b", "-bad", "foo/bar"])
def test_cargo_sparse_index_url_rejects_traversal_and_invalid_names(bad_crate: str) -> None:
    """B4: cargo_sparse_index_url strictly validates crate names against ^[A-Za-z0-9][A-Za-z0-9_-]*$."""
    with pytest.raises(ValueError):
        cargo_sparse_index_url(bad_crate)


def test_resolve_remote_direct_bfs_max_nodes_max_depth_and_single_warning(
    tmp_path: Path,
) -> None:
    """A14 + A16: verify max_nodes, max_depth, and single-emission truncation warnings on BFS."""
    sparse_db: dict[str, list[dict[str, Any]]] = {
        "https://index.crates.io/ro/ot/rootpkg": [
            {
                "name": "rootpkg",
                "vers": "1.0.0",
                "yanked": False,
                "deps": [
                    {"name": "dep_a", "req": "^1.0", "optional": False, "kind": "normal"},
                    {"name": "dep_b", "req": "^1.0", "optional": False, "kind": "normal"},
                    {"name": "dep_c", "req": "^1.0", "optional": False, "kind": "normal"},
                ],
                "features": {},
            }
        ],
        "https://index.crates.io/de/p_/dep_a": [
            {
                "name": "dep_a",
                "vers": "1.0.0",
                "yanked": False,
                "deps": [
                    {"name": "leaf_z", "req": "^1.0", "optional": False, "kind": "normal"},
                ],
                "features": {},
            }
        ],
        "https://index.crates.io/de/p_/dep_b": [
            {"name": "dep_b", "vers": "1.0.0", "yanked": False, "deps": [], "features": {}}
        ],
        "https://index.crates.io/de/p_/dep_c": [
            {"name": "dep_c", "vers": "1.0.0", "yanked": False, "deps": [], "features": {}}
        ],
        "https://index.crates.io/le/af/leaf_z": [
            {"name": "leaf_z", "vers": "1.0.0", "yanked": False, "deps": [], "features": {}}
        ],
    }

    def handler(
        _method: str,
        url: str,
        _headers: Mapping[str, str],
        body: bytes | None,
    ) -> HttpResponse:
        t1 = _mock_tier1_empty(url, body)
        if t1 is not None:
            return t1
        if url in sparse_db:
            return _text_response("\n".join(json.dumps(e) for e in sparse_db[url]))
        return HttpResponse(status=404, headers={}, body=b"", wire_bytes=0)

    pool = _make_pool(FakeTransport(handler))

    # 1. max_nodes=2 truncates 5-node Cargo graph to 2 nodes and emits warning EXACTLY ONCE
    g_nodes = resolve_remote_package(
        "cargo:rootpkg@1.0.0",
        options=DepsOptions(cache_dir=tmp_path / "c-nodes"),
        pool=pool,
        max_nodes=2,
        max_depth=4,
        now=datetime(2026, 6, 1, tzinfo=UTC),
    )
    assert len(g_nodes.nodes) == 2
    trunc_warnings = [w for w in g_nodes.warnings if "max_nodes limit (2)" in w]
    assert len(trunc_warnings) == 1

    # 2. max_depth=1 includes depth-1 deps (dep_a, dep_b, dep_c) but cuts off depth-2 (leaf_z)
    g_depth = resolve_remote_package(
        "cargo:rootpkg@1.0.0",
        options=DepsOptions(cache_dir=tmp_path / "c-depth"),
        pool=pool,
        max_nodes=50,
        max_depth=1,
        now=datetime(2026, 6, 1, tzinfo=UTC),
    )
    assert set(g_depth.nodes) == {
        make_purl("cargo", "rootpkg", "1.0.0"),
        make_purl("cargo", "dep_a", "1.0.0"),
        make_purl("cargo", "dep_b", "1.0.0"),
        make_purl("cargo", "dep_c", "1.0.0"),
    }
    assert make_purl("cargo", "leaf_z", "1.0.0") not in g_depth.nodes

    # 3. npm direct BFS also respects max_nodes=2 and emits truncation warning once
    def npm_handler(
        _method: str,
        url: str,
        _headers: Mapping[str, str],
        body: bytes | None,
    ) -> HttpResponse:
        t1 = _mock_tier1_empty(url, body)
        if t1 is not None:
            return t1
        if url == "https://registry.npmjs.org/top/1.0.0":
            return _json_response({"dependencies": {"a": "1.0.0", "b": "1.0.0", "c": "1.0.0"}})
        if url in (
            "https://registry.npmjs.org/a/1.0.0",
            "https://registry.npmjs.org/b/1.0.0",
            "https://registry.npmjs.org/c/1.0.0",
        ):
            return _json_response({"dependencies": {}})
        return HttpResponse(status=404, headers={}, body=b"", wire_bytes=0)

    g_npm = resolve_remote_package(
        "npm:top@1.0.0",
        options=DepsOptions(cache_dir=tmp_path / "c-npm"),
        pool=_make_pool(FakeTransport(npm_handler)),
        max_nodes=2,
        max_depth=2,
        now=datetime(2026, 6, 1, tzinfo=UTC),
    )
    assert len(g_npm.nodes) == 2
    assert sum("max_nodes limit (2)" in w for w in g_npm.warnings) == 1

    # 4. PyPI PEP 508 BFS also respects max_nodes=2 and emits truncation warning once
    def pypi_handler(
        _method: str,
        url: str,
        _headers: Mapping[str, str],
        body: bytes | None,
    ) -> HttpResponse:
        t1 = _mock_tier1_empty(url, body)
        if t1 is not None:
            return t1
        if url == "https://pypi.org/pypi/pytop/1.0.0/json":
            return _json_response(
                {
                    "info": {"requires_dist": ["pa==1.0.0", "pb==1.0.0", "pc==1.0.0"]},
                    "urls": [],
                }
            )
        if url in (
            "https://pypi.org/pypi/pa/1.0.0/json",
            "https://pypi.org/pypi/pb/1.0.0/json",
            "https://pypi.org/pypi/pc/1.0.0/json",
        ):
            return _json_response({"info": {"requires_dist": []}, "urls": []})
        return HttpResponse(status=404, headers={}, body=b"", wire_bytes=0)

    g_pypi = resolve_remote_package(
        "pypi:pytop@1.0.0",
        options=DepsOptions(cache_dir=tmp_path / "c-pypi"),
        pool=_make_pool(FakeTransport(pypi_handler)),
        use_uv_cli=False,
        max_nodes=2,
        max_depth=2,
        now=datetime(2026, 6, 1, tzinfo=UTC),
    )
    assert len(g_pypi.nodes) == 2
    assert sum("max_nodes limit (2)" in w for w in g_pypi.warnings) == 1
