"""Remote single-package dependency exploration (``vizz deps explore``).

Resolves a remote ``<cargo|pypi|npm>:<pkg>[@ver]`` specification without a local
repository into a full, enriched ``vizz.deps/1`` :class:`DepsGraph`:
- **npm:** ``deps.dev`` ``:dependencies`` + ``:requirements`` (labeling ``optional`` /
  ``peer`` edges) with bounded direct ``registry.npmjs.org/<enc>/<ver>`` BFS fallback.
- **pypi:** safe native ``uv lock --directory <tmp> --no-config --no-build`` (zero
  ``setup.py`` execution!) fed into ``parse_uv_lock``, with bounded direct PyPI
  versioned JSON PEP 508 ``requires_dist`` BFS fallback.
- **cargo:** feature-aware Cargo Sparse Index BFS (merging ``features`` + ``features2``,
  expanding ``features.default``, handling ``dep:<name>``, ``<dep>/<feat>``, and
  ``<dep>?/<feat>`` weak features, and resolving ``dep.package`` renames).

Zero third-party runtime dependencies — Python 3.12+ standard library only.
"""

from __future__ import annotations

import http.client
import json
import os
import re
import shutil
import subprocess
import tempfile
import urllib.parse
from collections import defaultdict, deque
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, cast

from vizz.deps.analytics import compute_graph_analytics
from vizz.deps.cache import DepsCache
from vizz.deps.enrich import DEPS_DEV_API_BASE, EnrichStats, enrich_graph_tier1
from vizz.deps.http_pool import RateLimitedHttpPool
from vizz.deps.models import (
    DepEdge,
    DepNode,
    DepsGraph,
    DepsOptions,
    Ecosystem,
    EdgeScope,
    make_lean_purl,
    make_purl,
    normalize_pypi_name,
    parse_github_owner_repo,
)
from vizz.deps.parsers_lean import (
    RESERVOIR_TTL_SECONDS,
    build_safe_raw_github_url,
    fetch_reservoir_json,
    is_hex40_rev,
    parse_lake_workspace,
)
from vizz.deps.parsers_python import parse_uv_lock
from vizz.deps.tier2 import (
    NPM_REGISTRY_BASE,
    PACKAGE_TTL_SECONDS,
    PYPI_API_BASE,
    PYPI_SIMPLE_ACCEPT,
    Tier2Stats,
    cargo_sparse_index_url,
    enrich_graph_tier2,
    parse_cargo_sparse_ndjson,
    resolve_pypi_licenses,
    select_pypi_artifact,
    summarize_pypi_simple,
)
from vizz.deps.versions import (
    PEP440_CLAUSE_RE,
    PEP440_RE,
    SEMVER_RE,
    extract_marker_extras,
    matches_cargo_req,
    matches_npm_req,
    matches_pep440_spec,
    select_latest_pep440,
    select_latest_semver,
)
from vizz.deps.versions import (
    parse_pep508_requirement as _parse_pep508_raw,
)

DEFAULT_MAX_DEPTH = 8
DEFAULT_MAX_NODES = 300

LEAN_FLAGSHIP_ALIASES: dict[str, str] = {
    "mathlib": "leanprover-community/mathlib",
    "batteries": "leanprover-community/batteries",
    "aesop": "leanprover-community/aesop",
    "verso": "leanprover/verso",
}

_CARGO_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]*$")
_PYPI_NAME_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$")
_NPM_UNSCOPED_RE = re.compile(r"^[A-Za-z0-9._~-][A-Za-z0-9._~-]*$")
_NPM_SCOPE_RE = re.compile(r"^@[A-Za-z0-9._~-]+$")
_NPM_VERSION_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._+-]*$")
_PRE_TRIPLE_RE = re.compile(r"^\d+\.\d+\.\d+$")
_FORBIDDEN_VERSION_CHARS: tuple[str, ...] = ("/", "\\", ",", ";", "#", "?", "\x00")
_LEAN_SEGMENT_RE = re.compile(r"^[A-Za-z0-9_.-]+$")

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


# ── Remote Spec Parser ────────────────────────────────────────────────────────


def _is_valid_npm_segment(seg: str) -> bool:
    return bool(seg) and seg not in (".", "..") and bool(_NPM_UNSCOPED_RE.match(seg))


def _validate_remote_version(ecosystem: Ecosystem, ver: str, spec: str) -> str:
    if (
        not ver
        or ver in (".", "..")
        or ".." in ver
        or any(ch.isspace() for ch in ver)
        or any(ch in ver for ch in _FORBIDDEN_VERSION_CHARS)
    ):
        raise ValueError(f"Invalid {ecosystem} version {ver!r} in remote spec {spec!r}.")
    if ecosystem == "cargo":
        if not SEMVER_RE.match(ver):
            raise ValueError(
                f"Invalid Cargo version {ver!r} in remote spec {spec!r}; expected SemVer."
            )
    elif ecosystem == "pypi":
        if not PEP440_RE.match(ver):
            raise ValueError(
                f"Invalid PyPI version {ver!r} in remote spec {spec!r}; expected a PEP 440 version."
            )
    elif ecosystem == "npm" and not _NPM_VERSION_RE.match(ver):
        raise ValueError(f"Invalid npm version {ver!r} in remote spec {spec!r}.")
    return ver


def parse_remote_spec(spec: str) -> tuple[Ecosystem, str, str | None]:
    """Parse ``<cargo|pypi|npm|lean>:<pkg>[@ver|==ver]`` into ``(ecosystem, name, version)``.

    Examples:
    - ``cargo:clap`` -> ``("cargo", "clap", None)``
    - ``cargo:clap@4.6.4`` -> ``("cargo", "clap", "4.6.4")``
    - ``pypi:fastapi==0.170.9`` -> ``("pypi", "fastapi", "0.170.9")``
    - ``pypi:fastapi@0.170.9`` -> ``("pypi", "fastapi", "0.170.9")``
    - ``npm:@biomejs/biome@2.5.2`` -> ``("npm", "@biomejs/biome", "2.5.2")``
    - ``npm:@types/node`` -> ``("npm", "@types/node", None)``
    - ``lean:mathlib`` -> ``("lean", "leanprover-community/mathlib", None)``
    - ``lean:leanprover-community/mathlib@v4.38.0-rc2`` ->
      ``("lean", "leanprover-community/mathlib", "v4.38.0-rc2")``
    """
    raw = spec.strip()
    if ":" not in raw:
        raise ValueError(
            f"Malformed remote spec {spec!r}; expected '<cargo|pypi|npm|lean>:<package>[@version]'."
        )
    eco_raw, rest_raw = raw.split(":", 1)
    eco_lower = eco_raw.strip().lower()
    if eco_lower not in ("cargo", "pypi", "npm", "lean"):
        raise ValueError(
            f"Unsupported ecosystem {eco_raw!r} in remote spec {spec!r}; "
            "expected one of 'cargo', 'pypi', 'npm', or 'lean'."
        )
    ecosystem: Ecosystem = eco_lower
    rest = rest_raw.strip()
    if not rest or any(ch.isspace() for ch in rest):
        raise ValueError(f"Malformed package specifier {spec!r}: empty or contains whitespace.")

    if ecosystem == "lean":
        if "@" in rest:
            name_part, ver_part = rest.split("@", 1)
            if not name_part or not ver_part or "@" in ver_part:
                raise ValueError(f"Malformed Lean version/rev in {spec!r}.")
            lean_ver: str | None = ver_part
        else:
            name_part, lean_ver = rest, None
        if "/" not in name_part:
            alias_target = LEAN_FLAGSHIP_ALIASES.get(name_part.lower())
            if alias_target is None:
                raise ValueError(
                    f"Invalid Lean package spec {spec!r}; expected 'lean:<owner>/<pkg>[@rev|tag]' "
                    f"or flagship alias ({', '.join(sorted(LEAN_FLAGSHIP_ALIASES))})."
                )
            return ecosystem, alias_target, lean_ver
        parts = name_part.split("/")
        if len(parts) != 2 or not all(
            p and p not in (".", "..") and _LEAN_SEGMENT_RE.match(p) for p in parts
        ):
            raise ValueError(f"Invalid Lean package spec {spec!r}; expected 'lean:<owner>/<pkg>'.")
        return ecosystem, f"{parts[0]}/{parts[1]}", lean_ver

    if ecosystem == "npm":
        if rest.startswith("@"):
            slash_idx = rest.find("/")
            if slash_idx <= 1:
                raise ValueError(
                    f"Malformed scoped npm spec {spec!r}; expected 'npm:@scope/pkg[@version]'."
                )
            scope = rest[:slash_idx]
            after_slash = rest[slash_idx + 1 :]
            if (
                not _NPM_SCOPE_RE.match(scope)
                or not _is_valid_npm_segment(scope[1:])
                or not after_slash
            ):
                raise ValueError(f"Malformed scoped npm spec {spec!r}.")
            if "@" in after_slash:
                pkg_part, ver_part = after_slash.split("@", 1)
                if not pkg_part or not ver_part or "@" in ver_part or "/" in pkg_part:
                    raise ValueError(f"Malformed scoped npm version in {spec!r}.")
                if not _is_valid_npm_segment(pkg_part):
                    raise ValueError(f"Invalid npm package name in {spec!r}.")
                return (
                    ecosystem,
                    f"{scope}/{pkg_part}",
                    _validate_remote_version(ecosystem, ver_part, spec),
                )
            if "/" in after_slash or not _is_valid_npm_segment(after_slash):
                raise ValueError(f"Invalid scoped npm package name in {spec!r}.")
            return ecosystem, f"{scope}/{after_slash}", None

        if "@" in rest:
            name_part, ver_part = rest.split("@", 1)
            if not name_part or not ver_part or "@" in ver_part:
                raise ValueError(f"Malformed npm version in {spec!r}.")
            version: str | None = _validate_remote_version(ecosystem, ver_part, spec)
        else:
            name_part, version = rest, None
        if "/" in name_part or not _is_valid_npm_segment(name_part):
            raise ValueError(f"Invalid npm package name in {spec!r}.")
        return ecosystem, name_part, version

    if ecosystem == "pypi":
        if "==" in rest and "@" in rest:
            raise ValueError(f"Ambiguous PyPI version separator in {spec!r}; use '==' or '@'.")
        if "==" in rest:
            name_raw, ver_part = rest.split("==", 1)
            if not name_raw or not ver_part or "==" in ver_part:
                raise ValueError(f"Malformed PyPI version in {spec!r}.")
            version = _validate_remote_version(ecosystem, ver_part, spec)
        elif "@" in rest:
            name_raw, ver_part = rest.split("@", 1)
            if not name_raw or not ver_part or "@" in ver_part:
                raise ValueError(f"Malformed PyPI version in {spec!r}.")
            version = _validate_remote_version(ecosystem, ver_part, spec)
        else:
            name_raw, version = rest, None
        norm = normalize_pypi_name(name_raw)
        if not norm or "/" in name_raw or "\\" in name_raw or not _PYPI_NAME_RE.match(norm):
            raise ValueError(f"Invalid PyPI package name in {spec!r}.")
        return ecosystem, norm, version

    # cargo
    if "@" in rest:
        name_part, ver_part = rest.split("@", 1)
        if not name_part or not ver_part or "@" in ver_part:
            raise ValueError(f"Malformed Cargo version in {spec!r}.")
        version = _validate_remote_version(ecosystem, ver_part, spec)
    else:
        name_part, version = rest, None
    if not _CARGO_NAME_RE.match(name_part):
        raise ValueError(f"Invalid Cargo crate name in {spec!r}.")
    return ecosystem, name_part, version


# ── npm Remote Resolver ───────────────────────────────────────────────────────


def _resolve_npm_latest_version(
    pkg_name: str,
    *,
    cache: DepsCache,
    pool: RateLimitedHttpPool | None,
    options: DepsOptions,
) -> str | None:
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
        ver = entry_data.get("latestVersion") if entry_data is not None else None
        return ver if isinstance(ver, str) and ver else None
    if not options.refresh and entry is not None and entry.is_fresh and entry_data is not None:
        ver = entry_data.get("latestVersion")
        if isinstance(ver, str) and ver:
            return ver

    if pool is None:
        return None

    enc_pkg = urllib.parse.quote(pkg_name, safe="")
    req_headers: dict[str, str] = {}
    if entry is not None and entry.etag:
        req_headers["If-None-Match"] = entry.etag
    try:
        resp = pool.request("GET", f"{NPM_REGISTRY_BASE}/{enc_pkg}/latest", headers=req_headers)
    except _NETWORK_ERRORS:
        resp = None

    if resp is not None:
        if resp.status == 304 and entry_data is not None:
            ver = entry_data.get("latestVersion")
            if isinstance(ver, str) and ver:
                cache.put(
                    "packages",
                    cache_key,
                    entry_data,
                    ecosystem="npm",
                    etag=resp.headers.get("etag") or entry.etag if entry else None,
                )
                return ver
        if resp.status == 200 and resp.body:
            try:
                doc = _as_dict(json.loads(resp.body.decode("utf-8")))
            except (UnicodeDecodeError, json.JSONDecodeError):
                doc = None
            ver = doc.get("version") if doc is not None else None
            if isinstance(ver, str) and ver.strip():
                clean_ver = ver.strip()
                cache.put(
                    "packages",
                    cache_key,
                    {"latestVersion": clean_ver},
                    ecosystem="npm",
                    etag=resp.headers.get("etag"),
                    last_modified=resp.headers.get("last-modified"),
                )
                return clean_ver

    # Fallback: ask deps.dev for default version
    try:
        status, _hdrs, raw_doc = pool.get_json(
            f"{DEPS_DEV_API_BASE}/v3/systems/npm/packages/{enc_pkg}"
        )
    except _NETWORK_ERRORS:
        return None
    doc = _as_dict(raw_doc)
    if status == 200 and doc is not None:
        versions = [v for raw in _as_list(doc.get("versions")) if (v := _as_dict(raw)) is not None]
        for v in versions:
            if v.get("isDefault") is True:
                vk = _as_dict(v.get("versionKey"))
                if vk is not None and isinstance(vk.get("version"), str):
                    return str(vk["version"])
        if versions:
            vk = _as_dict(versions[-1].get("versionKey"))
            if vk is not None and isinstance(vk.get("version"), str):
                return str(vk["version"])
    return None


def _extract_npm_requirements_scopes(req_doc: dict[str, Any]) -> dict[str, EdgeScope]:
    """Extract target-name -> scope map from ``deps.dev`` npm ``:requirements``."""
    scopes: dict[str, EdgeScope] = {}
    npm_section = _as_dict(req_doc.get("npm")) or {}
    deps_section = _as_dict(npm_section.get("dependencies")) or npm_section

    def _record(section_key: str, scope: EdgeScope) -> None:
        mapping = _as_dict(deps_section.get(section_key))
        if mapping is None:
            mapping = _as_dict(npm_section.get(section_key))
        if mapping is None:
            return
        for dep_name in mapping:
            scopes.setdefault(str(dep_name), scope)

    _record("peerDependencies", "peer")
    _record("optionalDependencies", "optional")
    _record("dependencies", "runtime")
    _record("devDependencies", "dev")
    return scopes


def _fetch_npm_version_manifest(
    pkg_name: str,
    version: str,
    *,
    cache: DepsCache,
    pool: RateLimitedHttpPool | None,
    offline: bool,
) -> dict[str, Any] | None:
    cache_key = f"explore-ver:{pkg_name}@{version}"
    cached = cache.get("immutable", cache_key, ecosystem="npm", ttl_seconds=None)
    cached_data = _as_dict(cached.data) if cached is not None else None
    if cached_data is not None:
        return cached_data
    if offline or pool is None:
        return None
    enc_pkg = urllib.parse.quote(pkg_name, safe="")
    enc_ver = urllib.parse.quote(version, safe="")
    try:
        status, _hdrs, raw_doc = pool.get_json(f"{NPM_REGISTRY_BASE}/{enc_pkg}/{enc_ver}")
    except _NETWORK_ERRORS:
        return None
    doc = _as_dict(raw_doc)
    if status == 200 and doc is not None:
        cache.put("immutable", cache_key, doc, ecosystem="npm")
        return doc
    return None


def _resolve_npm_version_for_req(
    pkg_name: str,
    req: str,
    *,
    cache: DepsCache,
    pool: RateLimitedHttpPool | None,
    options: DepsOptions,
) -> str | None:
    cleaned = req.strip()
    exact_cand = cleaned[1:] if (cleaned.startswith("v") and len(cleaned) > 1) else cleaned
    exact_match = SEMVER_RE.match(exact_cand)
    if exact_match is not None:
        pre = exact_match.group("pre")
        if pre is None or not _PRE_TRIPLE_RE.match(pre):
            return exact_cand
    latest = _resolve_npm_latest_version(pkg_name, cache=cache, pool=pool, options=options)
    if latest is not None and matches_npm_req(latest, cleaned):
        return latest
    if options.offline or pool is None:
        return latest
    enc_pkg = urllib.parse.quote(pkg_name, safe="")
    try:
        status, _hdrs, raw_doc = pool.get_json(
            f"{NPM_REGISTRY_BASE}/{enc_pkg}",
            headers={"Accept": "application/vnd.npm.install-v1+json"},
        )
    except _NETWORK_ERRORS:
        return latest
    doc = _as_dict(raw_doc)
    if status == 200 and doc is not None:
        vers_map = _as_dict(doc.get("versions")) or {}
        matching = [v for v in vers_map if matches_npm_req(v, cleaned)]
        best = select_latest_semver(matching)
        if best is not None:
            return best
    return latest


def _resolve_npm_direct_bfs(
    pkg_name: str,
    version: str,
    *,
    cache: DepsCache,
    pool: RateLimitedHttpPool | None,
    options: DepsOptions,
    max_depth: int,
    max_nodes: int,
) -> tuple[str, dict[str, DepNode], list[DepEdge], list[str]]:
    warnings: list[str] = []
    root_purl = make_purl("npm", pkg_name, version)
    nodes: dict[str, DepNode] = {
        root_purl: DepNode(
            purl=root_purl,
            ecosystem="npm",
            name=pkg_name,
            version=version,
            is_root=True,
            is_workspace=False,
            source_kind="registry",
        )
    }
    edges: list[DepEdge] = []
    visited: set[str] = set()
    truncated = False
    queue: deque[tuple[str, str, str, int]] = deque([(root_purl, pkg_name, version, 0)])

    while queue:
        src_purl, cur_name, cur_ver, depth = queue.popleft()
        if src_purl in visited:
            continue
        visited.add(src_purl)

        doc = _fetch_npm_version_manifest(
            cur_name, cur_ver, cache=cache, pool=pool, offline=options.offline
        )
        if doc is None:
            warnings.append(f"npm fallback manifest fetch failed for {cur_name}@{cur_ver}")
            continue

        node = nodes[src_purl]
        dist = _as_dict(doc.get("dist")) or {}
        raw_sz = dist.get("unpackedSize")
        if not isinstance(raw_sz, bool) and isinstance(raw_sz, int):
            node.artifact_bytes = raw_sz
            node.active_platform_bytes = raw_sz if node.active_platform else 0
        scripts = _as_dict(doc.get("scripts")) or {}
        if any(
            isinstance(scripts.get(k), str) and scripts[k].strip()
            for k in ("preinstall", "install", "postinstall")
        ):
            node.has_install_script = True
        desc = doc.get("description")
        if isinstance(desc, str) and desc.strip() and not node.description:
            node.description = desc.strip()

        if depth >= max_depth:
            continue

        dep_groups: list[tuple[str, EdgeScope]] = [
            ("dependencies", "runtime"),
            ("optionalDependencies", "optional"),
            ("peerDependencies", "peer"),
        ]
        for field_name, scope in dep_groups:
            dep_map = _as_dict(doc.get(field_name)) or {}
            for dep_name, raw_req in sorted(dep_map.items()):
                if not isinstance(raw_req, str):
                    continue
                dep_ver = _resolve_npm_version_for_req(
                    dep_name, raw_req, cache=cache, pool=pool, options=options
                )
                if not dep_ver:
                    warnings.append(f"Could not resolve npm dependency {dep_name}@{raw_req}")
                    continue
                tgt_purl = make_purl("npm", dep_name, dep_ver)
                if tgt_purl not in nodes:
                    if len(nodes) >= max_nodes:
                        if not truncated:
                            truncated = True
                            warnings.append(
                                f"Reached remote explore max_nodes limit ({max_nodes}); "
                                "truncating BFS"
                            )
                        continue
                    nodes[tgt_purl] = DepNode(
                        purl=tgt_purl,
                        ecosystem="npm",
                        name=dep_name,
                        version=dep_ver,
                        source_kind="registry",
                    )
                edges.append(
                    DepEdge(
                        source=src_purl,
                        target=tgt_purl,
                        scope=scope,
                        requirement=raw_req,
                    )
                )
                if tgt_purl not in visited and depth + 1 <= max_depth:
                    queue.append((tgt_purl, dep_name, dep_ver, depth + 1))

    return root_purl, nodes, edges, warnings


def _resolve_remote_npm(
    pkg_name: str,
    req_version: str | None,
    *,
    cache: DepsCache,
    pool: RateLimitedHttpPool | None,
    options: DepsOptions,
    max_depth: int,
    max_nodes: int,
) -> tuple[str, str, dict[str, DepNode], list[DepEdge], list[str], str]:
    warnings: list[str] = []
    version = req_version or _resolve_npm_latest_version(
        pkg_name, cache=cache, pool=pool, options=options
    )
    if not version:
        raise RuntimeError(f"Unable to resolve latest version for npm:{pkg_name}")

    enc_pkg = urllib.parse.quote(pkg_name, safe="")
    enc_ver = urllib.parse.quote(version, safe="")
    root_purl = make_purl("npm", pkg_name, version)

    # Primary path: deps.dev :dependencies + :requirements
    if not options.offline and pool is not None:
        deps_url = (
            f"{DEPS_DEV_API_BASE}/v3/systems/npm/packages/{enc_pkg}/versions/{enc_ver}:dependencies"
        )
        reqs_url = (
            f"{DEPS_DEV_API_BASE}/v3/systems/npm/packages/{enc_pkg}/versions/{enc_ver}:requirements"
        )
        deps_doc: dict[str, Any] | None = None
        try:
            status, _hdrs, raw_deps = pool.get_json(deps_url)
            if status == 200:
                deps_doc = _as_dict(raw_deps)
        except _NETWORK_ERRORS as exc:
            warnings.append(
                f"deps.dev npm :dependencies failed ({exc}); falling back to direct BFS"
            )

        if (
            deps_doc is not None
            and not deps_doc.get("error")
            and len(_as_list(deps_doc.get("nodes"))) > 0
        ):
            root_scope_map: dict[str, EdgeScope] = {}
            try:
                r_status, _r_hdrs, raw_reqs = pool.get_json(reqs_url)
                if r_status == 200:
                    req_doc = _as_dict(raw_reqs)
                    if req_doc is not None:
                        root_scope_map = _extract_npm_requirements_scopes(req_doc)
            except _NETWORK_ERRORS as exc:
                warnings.append(
                    f"deps.dev npm :requirements failed for {pkg_name}@{version}: {exc}"
                )

            nodes: dict[str, DepNode] = {}
            idx_to_purl: dict[int, str] = {}
            self_idx: int | None = None

            for idx, raw_n in enumerate(_as_list(deps_doc.get("nodes"))):
                ndoc = _as_dict(raw_n)
                if ndoc is None:
                    continue
                vk = _as_dict(ndoc.get("versionKey"))
                if vk is None:
                    continue
                n_name = vk.get("name")
                n_ver = vk.get("version")
                if not isinstance(n_name, str) or not isinstance(n_ver, str):
                    continue
                purl = make_purl("npm", n_name, n_ver)
                idx_to_purl[idx] = purl
                is_self = ndoc.get("relation") == "SELF" or purl == root_purl
                if is_self and self_idx is None:
                    self_idx = idx
                    root_purl = purl
                if purl not in nodes:
                    nodes[purl] = DepNode(
                        purl=purl,
                        ecosystem="npm",
                        name=n_name,
                        version=n_ver,
                        is_root=is_self,
                        is_workspace=False,
                        source_kind="registry",
                    )
                elif is_self:
                    nodes[purl].is_root = True

            if self_idx is None and 0 in idx_to_purl:
                self_idx = 0
                root_purl = idx_to_purl[0]
                nodes[root_purl].is_root = True

            edges: list[DepEdge] = []
            for raw_e in _as_list(deps_doc.get("edges")):
                edoc = _as_dict(raw_e)
                if edoc is None:
                    continue
                from_i = edoc.get("fromNode")
                to_i = edoc.get("toNode")
                if not isinstance(from_i, int) or not isinstance(to_i, int):
                    continue
                src_purl = idx_to_purl.get(from_i)
                tgt_purl = idx_to_purl.get(to_i)
                if src_purl is None or tgt_purl is None:
                    continue
                req_raw = edoc.get("requirement")
                req_str = req_raw if isinstance(req_raw, str) and req_raw else None
                scope: EdgeScope = "runtime"
                if from_i == self_idx:
                    tgt_name = nodes[tgt_purl].name
                    scope = root_scope_map.get(tgt_name, "runtime")
                edges.append(
                    DepEdge(
                        source=src_purl,
                        target=tgt_purl,
                        scope=scope,
                        requirement=req_str,
                    )
                )

            return version, root_purl, nodes, edges, warnings, "deps.dev:dependencies"

        warnings.append(
            f"deps.dev npm :dependencies unavailable for {pkg_name}@{version}; "
            "falling back to direct npm BFS"
        )

    fb_root, fb_nodes, fb_edges, fb_warnings = _resolve_npm_direct_bfs(
        pkg_name,
        version,
        cache=cache,
        pool=pool,
        options=options,
        max_depth=max_depth,
        max_nodes=max_nodes,
    )
    warnings.extend(fb_warnings)
    return version, fb_root, fb_nodes, fb_edges, warnings, "npm:direct-bfs"


# ── PyPI Remote Resolver ──────────────────────────────────────────────────────


def _build_safe_uv_env(tmp_dir: Path, *, options: DepsOptions) -> dict[str, str]:
    """Build a minimal sanitized environment for ``uv lock`` stripping secrets and index overrides."""
    env: dict[str, str] = {}
    passthrough: tuple[str, ...] = ("PATH", "SSL_CERT_FILE", "SSL_CERT_DIR")
    if os.name == "nt":
        passthrough = (*passthrough, "SYSTEMROOT", "COMSPEC")
    for key in passthrough:
        val = os.environ.get(key)
        if val is not None:
            env[key] = val
    env["HOME"] = str(tmp_dir)
    env["TMPDIR"] = str(tmp_dir)
    if os.name == "nt":
        env["USERPROFILE"] = str(tmp_dir)
        env["TEMP"] = str(tmp_dir)
        env["TMP"] = str(tmp_dir)
    uv_cache_dir = (
        (options.cache_dir / "uv-cache")
        if options.cache_dir is not None
        else (tmp_dir / "uv-cache")
    )
    env["UV_CACHE_DIR"] = str(uv_cache_dir)
    return env


def _resolve_pypi_via_uv_lock(
    pkg_name: str,
    req_version: str | None,
    *,
    options: DepsOptions,
) -> tuple[str, str, dict[str, DepNode], list[DepEdge], list[str]] | None:
    uv_bin = shutil.which("uv")
    if uv_bin is None:
        return None

    req_spec = f"{pkg_name}=={req_version}" if req_version else pkg_name
    pyproject_toml = (
        "[project]\n"
        'name = "vizz-explore-root"\n'
        'version = "0.0.0"\n'
        'requires-python = ">=3.12"\n'
        f"dependencies = [{json.dumps(req_spec)}]\n"
    )

    with tempfile.TemporaryDirectory(prefix="vizz-explore-pypi-") as tmp_str:
        tmp_dir = Path(tmp_str)
        (tmp_dir / "pyproject.toml").write_text(pyproject_toml, encoding="utf-8")
        try:
            proc = subprocess.run(
                [
                    uv_bin,
                    "lock",
                    "--directory",
                    str(tmp_dir),
                    "--no-config",
                    "--no-env-file",
                    "--no-build",
                ],
                env=_build_safe_uv_env(tmp_dir, options=options),
                capture_output=True,
                text=True,
                check=False,
                timeout=60,
            )
        except (OSError, subprocess.SubprocessError):
            return None

        lock_path = tmp_dir / "uv.lock"
        if proc.returncode != 0 or not lock_path.is_file():
            return None

        _roots, nodes, edges, warnings = parse_uv_lock(
            lock_path,
            repo_root=tmp_dir,
            target_platform=options.target_platform,
        )

    # Strip synthetic root and promote resolved target package to root
    synthetic_purls = {p for p, n in nodes.items() if n.name == "vizz-explore-root"}
    target_purl: str | None = None
    for edge in edges:
        if (
            edge.source in synthetic_purls
            and edge.target in nodes
            and nodes[edge.target].name == pkg_name
        ):
            target_purl = edge.target
            break
    if target_purl is None:
        for purl, node in nodes.items():
            if node.name == pkg_name and purl not in synthetic_purls:
                target_purl = purl
                break
    if target_purl is None:
        return None

    for sp in synthetic_purls:
        nodes.pop(sp, None)
    clean_edges = [
        e for e in edges if e.source not in synthetic_purls and e.target not in synthetic_purls
    ]
    target_node = nodes[target_purl]
    target_node.is_root = True
    target_node.is_workspace = False
    for node in nodes.values():
        node.lockfiles = []

    return target_node.version, target_purl, nodes, clean_edges, warnings


def _filter_non_yanked_pypi_versions(summary: dict[str, Any]) -> list[str]:
    all_vers = [v for v in _as_list(summary.get("versions")) if isinstance(v, str) and v.strip()]
    yanked_map = _as_dict(summary.get("yankedByVersion")) or {}
    return [v for v in all_vers if not bool(yanked_map.get(v, False))]


def _fetch_pypi_simple_versions(
    norm_name: str,
    *,
    cache: DepsCache,
    pool: RateLimitedHttpPool | None,
    options: DepsOptions,
) -> list[str]:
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
        return _filter_non_yanked_pypi_versions(entry_data) if entry_data is not None else []
    if (
        not options.refresh
        and entry is not None
        and entry.is_fresh
        and entry_data is not None
        and _as_list(entry_data.get("versions"))
    ):
        return _filter_non_yanked_pypi_versions(entry_data)
    if pool is None:
        return _filter_non_yanked_pypi_versions(entry_data) if entry_data is not None else []

    enc_name = urllib.parse.quote(norm_name, safe="")
    req_headers: dict[str, str] = {"Accept": PYPI_SIMPLE_ACCEPT}
    if entry is not None and entry.etag:
        req_headers["If-None-Match"] = entry.etag
    elif entry is not None and entry.last_modified:
        req_headers["If-Modified-Since"] = entry.last_modified
    try:
        resp = pool.request("GET", f"{PYPI_API_BASE}/simple/{enc_name}/", headers=req_headers)
    except _NETWORK_ERRORS:
        return _filter_non_yanked_pypi_versions(entry_data) if entry_data is not None else []

    if resp.status == 304 and entry_data is not None:
        cache.put(
            "packages",
            cache_key,
            entry_data,
            ecosystem="pypi",
            etag=resp.headers.get("etag") or (entry.etag if entry is not None else None),
            last_modified=resp.headers.get("last-modified")
            or (entry.last_modified if entry is not None else None),
        )
        return _filter_non_yanked_pypi_versions(entry_data)

    if resp.status == 200 and resp.body:
        try:
            doc = _as_dict(json.loads(resp.body.decode("utf-8")))
        except (UnicodeDecodeError, json.JSONDecodeError):
            doc = None
        if doc is not None:
            summary = summarize_pypi_simple(norm_name, doc)
            cache.put(
                "packages",
                cache_key,
                summary,
                ecosystem="pypi",
                etag=resp.headers.get("etag"),
                last_modified=resp.headers.get("last-modified"),
            )
            return _filter_non_yanked_pypi_versions(summary)
    return _filter_non_yanked_pypi_versions(entry_data) if entry_data is not None else []


def _fetch_pypi_ver_doc(
    norm_name: str,
    version: str,
    *,
    cache: DepsCache,
    pool: RateLimitedHttpPool | None,
    options: DepsOptions,
) -> dict[str, Any] | None:
    cache_key = f"explore-ver:{norm_name}@{version}"
    entry = cache.get(
        "packages",
        cache_key,
        ecosystem="pypi",
        ttl_seconds=PACKAGE_TTL_SECONDS,
        allow_stale=True,
    )
    entry_data = _as_dict(entry.data) if entry is not None else None
    if options.offline:
        return entry_data
    if not options.refresh and entry is not None and entry.is_fresh and entry_data is not None:
        return entry_data
    if pool is None:
        return entry_data

    enc_name = urllib.parse.quote(norm_name, safe="")
    enc_ver = urllib.parse.quote(version, safe="")
    req_headers: dict[str, str] = {}
    if entry is not None and entry.etag:
        req_headers["If-None-Match"] = entry.etag
    try:
        resp = pool.request(
            "GET",
            f"{PYPI_API_BASE}/pypi/{enc_name}/{enc_ver}/json",
            headers=req_headers,
        )
    except _NETWORK_ERRORS:
        return entry_data

    if resp.status == 304 and entry_data is not None:
        cache.put(
            "packages",
            cache_key,
            entry_data,
            ecosystem="pypi",
            etag=resp.headers.get("etag") or (entry.etag if entry else None),
        )
        return entry_data
    if resp.status == 200 and resp.body:
        try:
            doc = _as_dict(json.loads(resp.body.decode("utf-8")))
        except (UnicodeDecodeError, json.JSONDecodeError):
            doc = None
        if doc is not None:
            cache.put(
                "packages",
                cache_key,
                doc,
                ecosystem="pypi",
                etag=resp.headers.get("etag"),
                last_modified=resp.headers.get("last-modified"),
            )
            return doc
    return entry_data


def _parse_pep508_requirement(
    raw: str,
    *,
    active_extras: set[str],
) -> tuple[str, set[str], str, str | None] | None:
    """Parse one PEP 508 ``requires_dist`` string with PEP 685 extra normalization.

    Returns ``(norm_name, dep_extras, specifier, condition)`` or ``None`` if gated by
    an inactive ``extra == ...`` / ``... == extra`` marker or direct URL reference.
    """
    parsed = _parse_pep508_raw(raw)
    if parsed is None:
        return None
    dep_name, dep_extras_list, spec_opt, marker = parsed
    if spec_opt is not None and spec_opt.startswith("@"):
        return None

    if marker is not None:
        marker_extras = extract_marker_extras(marker)
        if marker_extras:
            norm_active = {normalize_pypi_name(ex) for ex in active_extras}
            if not any(ex in norm_active for ex in marker_extras):
                return None

    return dep_name, set(dep_extras_list), spec_opt or "", marker


def _resolve_pypi_version_for_spec(
    norm_name: str,
    spec: str,
    *,
    cache: DepsCache,
    pool: RateLimitedHttpPool | None,
    options: DepsOptions,
) -> str | None:
    # Fast-path exact pin: ==1.2.3 (without wildcard)
    clauses = [c.strip() for c in spec.split(",") if c.strip()]
    for clause in clauses:
        m = PEP440_CLAUSE_RE.match(clause)
        if m and m.group(1) in ("==", "===") and not m.group(2).strip().endswith(".*"):
            return m.group(2).strip()

    versions = _fetch_pypi_simple_versions(norm_name, cache=cache, pool=pool, options=options)
    if versions:
        matching = [v for v in versions if matches_pep440_spec(v, spec)]
        best = select_latest_pep440(matching)
        if best is not None:
            return best

    # Fallback: unversioned /pypi/<name>/json for latest release version
    if not options.offline and pool is not None:
        enc_name = urllib.parse.quote(norm_name, safe="")
        try:
            status, _hdrs, raw_doc = pool.get_json(f"{PYPI_API_BASE}/pypi/{enc_name}/json")
        except _NETWORK_ERRORS:
            return None
        doc = _as_dict(raw_doc)
        if status == 200 and doc is not None:
            info = _as_dict(doc.get("info")) or {}
            ver = info.get("version")
            if isinstance(ver, str) and ver.strip():
                return ver.strip()
    return None


def _resolve_remote_pypi(
    pkg_name: str,
    req_version: str | None,
    *,
    cache: DepsCache,
    pool: RateLimitedHttpPool | None,
    options: DepsOptions,
    use_uv_cli: bool,
    max_depth: int,
    max_nodes: int,
) -> tuple[str, str, dict[str, DepNode], list[DepEdge], list[str], str]:
    warnings: list[str] = []

    # Primary safe native solver: uv lock --no-config --no-build
    if use_uv_cli and not options.offline:
        uv_res = _resolve_pypi_via_uv_lock(pkg_name, req_version, options=options)
        if uv_res is not None:
            ver, root_purl, nodes, edges, uv_warnings = uv_res
            warnings.extend(uv_warnings)
            return ver, root_purl, nodes, edges, warnings, "uv-lock"
        if shutil.which("uv") is not None:
            warnings.append(
                f"uv lock --no-build failed for pypi:{pkg_name}; falling back to PyPI PEP 508 BFS"
            )

    # Fallback: bounded direct PyPI versioned JSON PEP 508 BFS
    version = req_version or _resolve_pypi_version_for_spec(
        pkg_name, "", cache=cache, pool=pool, options=options
    )
    if not version:
        raise RuntimeError(f"Unable to resolve version for pypi:{pkg_name}")

    root_purl = make_purl("pypi", pkg_name, version)
    nodes: dict[str, DepNode] = {
        root_purl: DepNode(
            purl=root_purl,
            ecosystem="pypi",
            name=pkg_name,
            version=version,
            is_root=True,
            is_workspace=False,
            source_kind="registry",
        )
    }
    edges: list[DepEdge] = []
    expanded_extras: dict[str, set[str]] = {}
    truncated = False
    queue: deque[tuple[str, str, str, set[str], int]] = deque(
        [(root_purl, pkg_name, version, set(), 0)]
    )

    while queue:
        src_purl, cur_name, cur_ver, req_extras, depth = queue.popleft()
        prev_extras = expanded_extras.get(src_purl)
        if prev_extras is not None and req_extras.issubset(prev_extras):
            continue
        merged_extras = set(req_extras) | (prev_extras or set())
        expanded_extras[src_purl] = merged_extras

        doc = _fetch_pypi_ver_doc(cur_name, cur_ver, cache=cache, pool=pool, options=options)
        if doc is None:
            warnings.append(f"PyPI versioned JSON unavailable for {cur_name}=={cur_ver}")
            continue

        info = _as_dict(doc.get("info")) or {}
        node = nodes[src_purl]
        if not node.requires_python and isinstance(info.get("requires_python"), str):
            node.requires_python = str(info["requires_python"]).strip() or None
        if not node.description and isinstance(info.get("summary"), str):
            node.description = str(info["summary"]).strip() or None
        if info.get("yanked") is True:
            node.yanked = True
        if not node.licenses:
            clfs = [c for c in _as_list(info.get("classifiers")) if isinstance(c, str)]
            lic_expr = info.get("license_expression")
            lic_val = info.get("license")
            node.licenses = resolve_pypi_licenses(
                lic_expr if isinstance(lic_expr, str) else None,
                lic_val if isinstance(lic_val, str) else None,
                clfs,
            )
        urls = [u for raw in _as_list(doc.get("urls")) if (u := _as_dict(raw)) is not None]
        raw_sz, w_url, raw_ut = select_pypi_artifact(urls, target_platform=options.target_platform)
        if w_url and not node.wheel_url:
            node.wheel_url = w_url
        if node.artifact_bytes is None and raw_sz is not None:
            node.artifact_bytes = raw_sz
            node.active_platform_bytes = raw_sz if node.active_platform else 0
        if raw_ut and not node.published_at:
            node.published_at = raw_ut

        if depth >= max_depth:
            continue

        for raw_req in _as_list(info.get("requires_dist")):
            if not isinstance(raw_req, str) or not raw_req.strip():
                continue
            parsed_req = _parse_pep508_requirement(raw_req, active_extras=merged_extras)
            if parsed_req is None:
                continue
            dep_name, dep_extras, dep_spec, dep_marker = parsed_req
            dep_ver = _resolve_pypi_version_for_spec(
                dep_name, dep_spec, cache=cache, pool=pool, options=options
            )
            if not dep_ver:
                warnings.append(f"Could not resolve PyPI dependency {dep_name} ({dep_spec})")
                continue
            tgt_purl = make_purl("pypi", dep_name, dep_ver)
            if tgt_purl not in nodes:
                if len(nodes) >= max_nodes:
                    if not truncated:
                        truncated = True
                        warnings.append(
                            f"Reached remote explore max_nodes limit ({max_nodes}); truncating BFS"
                        )
                    continue
                nodes[tgt_purl] = DepNode(
                    purl=tgt_purl,
                    ecosystem="pypi",
                    name=dep_name,
                    version=dep_ver,
                    source_kind="registry",
                )
            edges.append(
                DepEdge(
                    source=src_purl,
                    target=tgt_purl,
                    scope="runtime",
                    requirement=dep_spec or None,
                    condition=dep_marker,
                )
            )
            if depth + 1 <= max_depth:
                queue.append((tgt_purl, dep_name, dep_ver, dep_extras, depth + 1))

    return version, root_purl, nodes, edges, warnings, "pypi:pep508-bfs"


# ── Cargo Sparse Index Feature-Aware Remote Resolver ──────────────────────────


def _fetch_cargo_sparse_entries(
    crate_name: str,
    *,
    cache: DepsCache,
    pool: RateLimitedHttpPool | None,
    options: DepsOptions,
) -> list[dict[str, Any]] | None:
    crate_lower = crate_name.strip().lower()
    cache_key = f"explore-sparse:{crate_lower}"
    entry = cache.get(
        "packages",
        cache_key,
        ecosystem="cargo",
        ttl_seconds=PACKAGE_TTL_SECONDS,
        allow_stale=True,
    )
    entry_data = _as_dict(entry.data) if entry is not None else None
    cached_entries = (
        [e for raw in _as_list(entry_data.get("entries")) if (e := _as_dict(raw)) is not None]
        if entry_data is not None
        else None
    )

    if options.offline:
        return cached_entries
    if not options.refresh and entry is not None and entry.is_fresh and cached_entries is not None:
        return cached_entries
    if pool is None:
        return cached_entries

    try:
        url = cargo_sparse_index_url(crate_lower)
    except ValueError:
        return None
    req_headers: dict[str, str] = {}
    if entry is not None and entry.etag:
        req_headers["If-None-Match"] = entry.etag
    elif entry is not None and entry.last_modified:
        req_headers["If-Modified-Since"] = entry.last_modified

    try:
        resp = pool.request("GET", url, headers=req_headers)
    except _NETWORK_ERRORS:
        return cached_entries

    if resp.status == 304 and cached_entries is not None:
        cache.put(
            "packages",
            cache_key,
            {"entries": cached_entries},
            ecosystem="cargo",
            etag=resp.headers.get("etag") or (entry.etag if entry else None),
            last_modified=resp.headers.get("last-modified")
            or (entry.last_modified if entry else None),
        )
        return cached_entries

    if resp.status == 200:
        parsed = parse_cargo_sparse_ndjson(resp.body.decode("utf-8", errors="replace"))
        cache.put(
            "packages",
            cache_key,
            {"entries": parsed},
            ecosystem="cargo",
            etag=resp.headers.get("etag"),
            last_modified=resp.headers.get("last-modified"),
        )
        return parsed
    return cached_entries


def _select_cargo_entry(
    entries: list[dict[str, Any]],
    req: str | None,
    *,
    exact: bool = False,
) -> dict[str, Any] | None:
    if not entries:
        return None
    if req is None:
        non_yanked = [e for e in entries if not bool(e.get("yanked"))]
        pool_entries = non_yanked if non_yanked else entries
        best_ver = select_latest_semver([str(e["vers"]) for e in pool_entries])
        if best_ver is None:
            return pool_entries[-1]
        for e in pool_entries:
            if str(e["vers"]) == best_ver:
                return e
        return pool_entries[-1]

    if exact:
        for e in entries:
            if str(e.get("vers")) == req:
                return e
        return None

    non_yanked_matches = [
        e for e in entries if not bool(e.get("yanked")) and matches_cargo_req(str(e["vers"]), req)
    ]
    if non_yanked_matches:
        best_ver = select_latest_semver([str(e["vers"]) for e in non_yanked_matches])
        if best_ver is not None:
            for e in non_yanked_matches:
                if str(e["vers"]) == best_ver:
                    return e
        return non_yanked_matches[-1]

    all_matches = [e for e in entries if matches_cargo_req(str(e["vers"]), req)]
    if all_matches:
        best_ver = select_latest_semver([str(e["vers"]) for e in all_matches])
        if best_ver is not None:
            for e in all_matches:
                if str(e["vers"]) == best_ver:
                    return e
        return all_matches[-1]
    return None


def _expand_cargo_features(
    entry: dict[str, Any],
    *,
    use_default_features: bool,
    requested_features: set[str],
) -> tuple[set[str], dict[str, set[str]]]:
    """Merge ``features`` + ``features2`` and expand active Cargo dependency activations.

    Handles:
    - ``default`` feature expansion when ``use_default_features`` is True
    - ``dep:<name>`` explicit optional dependency activation
    - ``<dep>/<feat>`` strong dependency feature activation (enables optional ``<dep>``)
    - ``<dep>?/<feat>`` weak dependency feature activation (propagates only if ``<dep>`` active)
    - Implicit optional-dependency features (when ``dep:<name>`` is not used)

    Returns ``(enabled_optional_dep_aliases, extra_features_by_dep_alias)``.
    """
    merged_features: dict[str, list[str]] = {}
    for key_name in ("features", "features2"):
        raw_table = _as_dict(entry.get(key_name))
        if raw_table is None:
            continue
        for feat_name, raw_vals in raw_table.items():
            bucket = merged_features.setdefault(str(feat_name), [])
            for val in _as_list(raw_vals):
                if isinstance(val, str) and val not in bucket:
                    bucket.append(val)

    non_dev_deps = [
        d
        for raw in _as_list(entry.get("deps"))
        if (d := _as_dict(raw)) is not None and str(d.get("kind") or "normal").lower() != "dev"
    ]
    non_optional_aliases = {
        str(d["name"]) for d in non_dev_deps if d.get("name") and not bool(d.get("optional"))
    }
    optional_aliases = {
        str(d["name"]) for d in non_dev_deps if d.get("name") and bool(d.get("optional"))
    }

    explicit_dep_syntax: set[str] = set()
    for vals in merged_features.values():
        for val in vals:
            if val.startswith("dep:"):
                explicit_dep_syntax.add(val[4:])

    active_features: set[str] = set()
    enabled_optional: set[str] = set()
    dep_features: dict[str, set[str]] = defaultdict(set)
    weak_dep_features: dict[str, set[str]] = defaultdict(set)

    q: deque[str] = deque()
    if use_default_features and "default" in merged_features:
        q.append("default")
    for feat in sorted(requested_features):
        q.append(feat)

    while q:
        item = q.popleft()
        if item.startswith("dep:"):
            dep_alias = item[4:]
            if dep_alias:
                enabled_optional.add(dep_alias)
            continue

        if "/" in item:
            lhs, rhs = item.split("/", 1)
            if not lhs or not rhs:
                continue
            if lhs.endswith("?"):
                dep_alias = lhs[:-1]
                if dep_alias:
                    weak_dep_features[dep_alias].add(rhs)
            else:
                enabled_optional.add(lhs)
                dep_features[lhs].add(rhs)
            continue

        if item in active_features:
            continue
        active_features.add(item)
        if item in merged_features:
            for sub in merged_features[item]:
                q.append(sub)
        if item in optional_aliases and item not in explicit_dep_syntax:
            enabled_optional.add(item)

    # Apply weak dependency features only for dependencies that are actually active
    active_aliases = non_optional_aliases | enabled_optional
    for dep_alias, weak_feats in weak_dep_features.items():
        if dep_alias in active_aliases:
            dep_features[dep_alias].update(weak_feats)

    return enabled_optional, dep_features


def _resolve_remote_cargo(
    crate_name: str,
    req_version: str | None,
    *,
    cache: DepsCache,
    pool: RateLimitedHttpPool | None,
    options: DepsOptions,
    max_depth: int,
    max_nodes: int,
) -> tuple[str, str, dict[str, DepNode], list[DepEdge], list[str], str]:
    warnings: list[str] = []
    root_entries = _fetch_cargo_sparse_entries(crate_name, cache=cache, pool=pool, options=options)
    if not root_entries:
        raise RuntimeError(f"Unable to fetch Cargo sparse index for cargo:{crate_name}")

    root_entry = _select_cargo_entry(root_entries, req_version, exact=req_version is not None)
    if root_entry is None:
        raise RuntimeError(
            f"Version {req_version!r} not found in Cargo sparse index for cargo:{crate_name}"
        )

    canonical_root_name = str(root_entry.get("name") or crate_name)
    resolved_version = str(root_entry["vers"])
    root_purl = make_purl("cargo", canonical_root_name, resolved_version)

    nodes: dict[str, DepNode] = {
        root_purl: DepNode(
            purl=root_purl,
            ecosystem="cargo",
            name=canonical_root_name,
            version=resolved_version,
            is_root=True,
            is_workspace=False,
            yanked=bool(root_entry.get("yanked")),
            rust_version=(
                str(root_entry["rust_version"]).strip()
                if isinstance(root_entry.get("rust_version"), str)
                and str(root_entry["rust_version"]).strip()
                else None
            ),
            published_at=(
                str(root_entry["pubtime"]).strip()
                if isinstance(root_entry.get("pubtime"), str) and str(root_entry["pubtime"]).strip()
                else None
            ),
            source_kind="registry",
        )
    }
    edges: list[DepEdge] = []
    entry_by_purl: dict[str, dict[str, Any]] = {root_purl: root_entry}
    # Track unified feature state per resolved crate PURL: (default_enabled, features_set)
    seen_state: dict[str, tuple[bool, set[str]]] = {}
    truncated = False

    queue: deque[tuple[str, bool, set[str], int]] = deque([(root_purl, True, set(), 0)])

    while queue:
        src_purl, use_default, req_feats, depth = queue.popleft()
        prev = seen_state.get(src_purl)
        if prev is not None:
            prev_def, prev_feats = prev
            if (prev_def or not use_default) and req_feats.issubset(prev_feats):
                continue
            merged_def = prev_def or use_default
            merged_feats = prev_feats | req_feats
        else:
            merged_def = use_default
            merged_feats = set(req_feats)
        seen_state[src_purl] = (merged_def, merged_feats)

        if depth >= max_depth:
            continue

        cur_entry = entry_by_purl.get(src_purl)
        if cur_entry is None:
            continue

        enabled_optional, dep_extra_feats = _expand_cargo_features(
            cur_entry,
            use_default_features=merged_def,
            requested_features=merged_feats,
        )

        for raw_dep in _as_list(cur_entry.get("deps")):
            dep = _as_dict(raw_dep)
            if dep is None:
                continue
            kind = str(dep.get("kind") or "normal").lower()
            if kind == "dev":
                continue

            dep_alias = dep.get("name")
            if not isinstance(dep_alias, str) or not dep_alias:
                continue
            is_optional = bool(dep.get("optional"))
            if is_optional and dep_alias not in enabled_optional:
                continue

            pkg_override = dep.get("package")
            real_crate = (
                pkg_override.strip()
                if isinstance(pkg_override, str) and pkg_override.strip()
                else dep_alias
            )
            renamed_as = dep_alias if real_crate != dep_alias else None

            dep_req = str(dep.get("req") or "*")
            dep_entries = _fetch_cargo_sparse_entries(
                real_crate, cache=cache, pool=pool, options=options
            )
            if not dep_entries:
                warnings.append(f"Cargo sparse index unavailable for dependency {real_crate}")
                continue

            chosen = _select_cargo_entry(dep_entries, dep_req)
            if chosen is None:
                warnings.append(f"No matching Cargo version for {real_crate} ({dep_req})")
                continue

            tgt_name = str(chosen.get("name") or real_crate)
            tgt_ver = str(chosen["vers"])
            tgt_purl = make_purl("cargo", tgt_name, tgt_ver)

            if tgt_purl not in nodes:
                if len(nodes) >= max_nodes:
                    if not truncated:
                        truncated = True
                        warnings.append(
                            f"Reached remote explore max_nodes limit ({max_nodes}); truncating BFS"
                        )
                    continue
                nodes[tgt_purl] = DepNode(
                    purl=tgt_purl,
                    ecosystem="cargo",
                    name=tgt_name,
                    version=tgt_ver,
                    yanked=bool(chosen.get("yanked")),
                    rust_version=(
                        str(chosen["rust_version"]).strip()
                        if isinstance(chosen.get("rust_version"), str)
                        and str(chosen["rust_version"]).strip()
                        else None
                    ),
                    published_at=(
                        str(chosen["pubtime"]).strip()
                        if isinstance(chosen.get("pubtime"), str) and str(chosen["pubtime"]).strip()
                        else None
                    ),
                    source_kind="registry",
                )
                entry_by_purl[tgt_purl] = chosen

            if kind == "build":
                scope: EdgeScope = "build"
            elif is_optional:
                scope = "optional"
            else:
                scope = "runtime"

            target_cond_raw = dep.get("target")
            condition = (
                target_cond_raw.strip()
                if isinstance(target_cond_raw, str) and target_cond_raw.strip()
                else None
            )

            edges.append(
                DepEdge(
                    source=src_purl,
                    target=tgt_purl,
                    scope=scope,
                    requirement=dep_req,
                    condition=condition,
                    renamed_as=renamed_as,
                )
            )

            child_default = bool(dep.get("default_features", True))
            child_feats = {
                f for f in _as_list(dep.get("features")) if isinstance(f, str) and f
            } | dep_extra_feats.get(dep_alias, set())
            if depth + 1 <= max_depth:
                queue.append((tgt_purl, child_default, child_feats, depth + 1))

    return resolved_version, root_purl, nodes, edges, warnings, "cargo:sparse-bfs"


# ── Lean 4 / Reservoir Remote Resolver ────────────────────────────────────────


def _fetch_raw_github_text(
    gh_owner: str,
    gh_repo: str,
    git_ref: str,
    rel_path: str,
    *,
    cache: DepsCache,
    pool: RateLimitedHttpPool | None,
    offline: bool,
    refresh: bool = False,
) -> tuple[int, str | None]:
    immutable_ref = is_hex40_rev(git_ref)
    cache_key = f"raw:{gh_owner}/{gh_repo}@{git_ref}:{rel_path}"
    cached = (
        cache.get("immutable", cache_key, ecosystem="lean", ttl_seconds=None)
        if immutable_ref
        else (
            None
            if (refresh and not offline)
            else cache.get(
                "packages",
                cache_key,
                ecosystem="lean",
                ttl_seconds=RESERVOIR_TTL_SECONDS,
                allow_stale=offline,
            )
        )
    )
    cached_data = _as_dict(cached.data) if cached is not None else None
    if cached_data is not None:
        if cached_data.get("status") == 404:
            return 404, None
        text_val = cached_data.get("text")
        if isinstance(text_val, str):
            return 200, text_val

    if offline or pool is None:
        return 0, None

    url = build_safe_raw_github_url(gh_owner, gh_repo, git_ref, rel_path)
    if url is None:
        return 0, None
    try:
        resp = pool.request("GET", url)
    except _NETWORK_ERRORS:
        return 0, None

    cache_ns = "immutable" if immutable_ref else "packages"
    if resp.status == 200:
        decoded = resp.body.decode("utf-8", errors="replace")
        cache.put(
            cache_ns,
            cache_key,
            {"status": 200, "text": decoded},
            ecosystem="lean",
        )
        return 200, decoded

    if resp.status == 404:
        cache.put(cache_ns, cache_key, {"status": 404}, ecosystem="lean")
    return resp.status, None


def _resolve_remote_lean(
    pkg_spec: str,
    req_ref: str | None,
    *,
    cache: DepsCache,
    pool: RateLimitedHttpPool | None,
    options: DepsOptions,
    refreshed_reservoir: set[tuple[str, str, str]] | None = None,
) -> tuple[str, str, dict[str, DepNode], list[DepEdge], list[str], str]:
    warnings: list[str] = []
    owner, pkg = pkg_spec.split("/", 1)

    # 1. Resolve GitHub repo + defaultBranch via Reservoir static metadata.json
    meta_doc, _meta_hit, meta_warn = fetch_reservoir_json(
        owner, pkg, "metadata", cache=cache, pool=pool, options=options
    )
    if meta_warn:
        warnings.append(meta_warn)
    elif refreshed_reservoir is not None and not options.offline:
        refreshed_reservoir.add((owner.strip().lower(), pkg.strip().lower(), "metadata"))

    gh_owner = owner
    gh_repo = pkg
    default_branch: str | None = None
    if meta_doc is not None:
        for raw_src in _as_list(meta_doc.get("sources")):
            src = _as_dict(raw_src)
            if src is None:
                continue
            host_str = str(src.get("host") or "").lower()
            full_name = src.get("fullName")
            if host_str == "github" and isinstance(full_name, str) and "/" in full_name:
                gh_owner, gh_repo = full_name.split("/", 1)
                branch_raw = src.get("defaultBranch")
                if isinstance(branch_raw, str) and branch_raw.strip():
                    default_branch = branch_raw.strip()
                break
            gh_parsed = parse_github_owner_repo(
                src.get("repoUrl")
                if isinstance(src.get("repoUrl"), str)
                else src.get("gitUrl")
                if isinstance(src.get("gitUrl"), str)
                else None
            )
            if gh_parsed is not None:
                gh_owner, gh_repo = gh_parsed
                branch_raw = src.get("defaultBranch")
                if isinstance(branch_raw, str) and branch_raw.strip():
                    default_branch = branch_raw.strip()
                break

    # 2. Resolve @tag / @version / @rev via Reservoir versions.json when requested
    git_ref: str
    if req_ref:
        if is_hex40_rev(req_ref):
            git_ref = req_ref.strip().lower()
        else:
            git_ref = req_ref.strip()
            vdoc, _vhit, vwarn = fetch_reservoir_json(
                owner, pkg, "versions", cache=cache, pool=pool, options=options
            )
            if vwarn:
                warnings.append(vwarn)
            elif refreshed_reservoir is not None and not options.offline:
                refreshed_reservoir.add((owner.strip().lower(), pkg.strip().lower(), "versions"))
            if vdoc is not None:
                for raw_row in _as_list(vdoc.get("data")):
                    row = _as_dict(raw_row)
                    if row is None:
                        continue
                    rev_val = row.get("revision")
                    if not isinstance(rev_val, str) or not rev_val.strip():
                        continue
                    if req_ref in (
                        row.get("tag"),
                        row.get("version"),
                        row.get("toolchain"),
                        rev_val,
                    ):
                        git_ref = rev_val.strip()
                        break
    else:
        git_ref = default_branch or "main"

    # 3. Fetch lake-manifest.json (with master fallback when default_branch was unindexed)
    m_status, manifest_text = _fetch_raw_github_text(
        gh_owner,
        gh_repo,
        git_ref,
        "lake-manifest.json",
        cache=cache,
        pool=pool,
        offline=options.offline,
        refresh=options.refresh,
    )
    if manifest_text is None and req_ref is None and default_branch is None and git_ref == "main":
        m_status, manifest_text = _fetch_raw_github_text(
            gh_owner,
            gh_repo,
            "master",
            "lake-manifest.json",
            cache=cache,
            pool=pool,
            offline=options.offline,
            refresh=options.refresh,
        )
        if manifest_text is not None:
            git_ref = "master"

    if manifest_text is None:
        raise RuntimeError(
            f"Unable to fetch lake-manifest.json for lean:{pkg_spec}@{git_ref} "
            f"(repo {gh_owner}/{gh_repo}, HTTP {m_status})"
        )

    # Fetch lean-toolchain, lakefile.toml, lakefile.lean concurrently
    optional_files = ("lean-toolchain", "lakefile.toml", "lakefile.lean")

    def _fetch_opt(fname: str) -> tuple[str, str | None]:
        _st, txt = _fetch_raw_github_text(
            gh_owner,
            gh_repo,
            git_ref,
            fname,
            cache=cache,
            pool=pool,
            offline=options.offline,
            refresh=options.refresh,
        )
        return fname, txt

    opt_results = (
        pool.map_tasks(_fetch_opt, optional_files, max_workers=3)
        if pool is not None
        else [_fetch_opt(fn) for fn in optional_files]
    )

    meta_name = (
        meta_doc["name"].strip()
        if meta_doc is not None
        and isinstance(meta_doc.get("name"), str)
        and meta_doc["name"].strip()
        else None
    )
    fallback_root_name = meta_name or pkg

    with tempfile.TemporaryDirectory(prefix="vizz-explore-lean-") as tmp_str:
        tmp_dir = Path(tmp_str)
        manifest_path = tmp_dir / "lake-manifest.json"
        manifest_path.write_text(manifest_text, encoding="utf-8")
        for fname, txt in opt_results:
            if txt is not None:
                (tmp_dir / fname).write_text(txt, encoding="utf-8")

        roots, nodes, edges, parse_warnings = parse_lake_workspace(
            manifest_path,
            repo_root=tmp_dir,
            offline=options.offline,
            cache=cache,
            pool=pool,
            use_local_git=False,
            root_name_fallback=fallback_root_name,
        )
    warnings.extend(parse_warnings)

    # Promote root node to canonical remote GitHub PURL & metadata
    old_root_purl = roots[0]
    root_node = nodes.pop(old_root_purl)
    canonical_repo = f"https://github.com/{gh_owner}/{gh_repo}"
    resolved_ver = git_ref
    new_root_purl = make_lean_purl(root_node.name, resolved_ver, source_repo=canonical_repo)

    root_node.purl = new_root_purl
    root_node.version = resolved_ver
    root_node.is_root = True
    root_node.is_workspace = False
    root_node.source_kind = "git"
    root_node.source_repo = canonical_repo
    root_node.lean_scope = owner

    if meta_doc is not None:
        lic_raw = meta_doc.get("license")
        if (
            isinstance(lic_raw, str)
            and lic_raw.strip()
            and lic_raw.strip().upper() not in ("UNKNOWN", "NOASSERTION")
            and not root_node.licenses
        ):
            root_node.licenses = [lic_raw.strip()]
        desc_raw = meta_doc.get("description")
        if isinstance(desc_raw, str) and desc_raw.strip() and not root_node.description:
            root_node.description = desc_raw.strip()
        stars_raw = meta_doc.get("stars")
        if (
            root_node.stars is None
            and not isinstance(stars_raw, bool)
            and isinstance(stars_raw, int)
        ):
            root_node.stars = stars_raw

    nodes[new_root_purl] = root_node
    for edge in edges:
        if edge.source == old_root_purl:
            edge.source = new_root_purl
        if edge.target == old_root_purl:
            edge.target = new_root_purl

    for node in nodes.values():
        node.lockfiles = []

    return resolved_ver, new_root_purl, nodes, edges, warnings, "lean:reservoir+github"


# ── Public Entry Point ────────────────────────────────────────────────────────


def resolve_remote_package(
    spec: str,
    *,
    options: DepsOptions | None = None,
    pool: RateLimitedHttpPool | None = None,
    use_uv_cli: bool = True,
    now: datetime | None = None,
    max_depth: int = DEFAULT_MAX_DEPTH,
    max_nodes: int = DEFAULT_MAX_NODES,
) -> DepsGraph:
    """Resolve a remote ``<cargo|pypi|npm|lean>:<pkg>[@ver]`` spec into an enriched ``DepsGraph``.

    Runs ecosystem-specific resolution followed by Tier-1 enrichment (``deps.dev`` +
    ``osv.dev`` + Reservoir for Lean), optional Tier-2 enrichment (when requested in
    ``options``), and full graph analytics (``compute_graph_analytics``).
    """
    ecosystem, pkg_name, req_version = parse_remote_spec(spec)
    opts = options if options is not None else DepsOptions()
    ts_now = now.astimezone(UTC) if now is not None else datetime.now(UTC)
    generated_at = ts_now.strftime("%Y-%m-%dT%H:%M:%SZ")

    cache = DepsCache(opts.cache_dir)
    owns_pool = pool is None and not opts.offline
    active_pool: RateLimitedHttpPool | None = (
        None if opts.offline else (pool if pool is not None else RateLimitedHttpPool())
    )

    refreshed_reservoir: set[tuple[str, str, str]] = set()
    try:
        if ecosystem == "npm":
            resolved_ver, root_purl, nodes, edges, res_warnings, res_path = _resolve_remote_npm(
                pkg_name,
                req_version,
                cache=cache,
                pool=active_pool,
                options=opts,
                max_depth=max_depth,
                max_nodes=max_nodes,
            )
        elif ecosystem == "pypi":
            resolved_ver, root_purl, nodes, edges, res_warnings, res_path = _resolve_remote_pypi(
                pkg_name,
                req_version,
                cache=cache,
                pool=active_pool,
                options=opts,
                use_uv_cli=use_uv_cli,
                max_depth=max_depth,
                max_nodes=max_nodes,
            )
        elif ecosystem == "lean":
            resolved_ver, root_purl, nodes, edges, res_warnings, res_path = _resolve_remote_lean(
                pkg_name,
                req_version,
                cache=cache,
                pool=active_pool,
                options=opts,
                refreshed_reservoir=refreshed_reservoir,
            )
        else:
            resolved_ver, root_purl, nodes, edges, res_warnings, res_path = _resolve_remote_cargo(
                pkg_name,
                req_version,
                cache=cache,
                pool=active_pool,
                options=opts,
                max_depth=max_depth,
                max_nodes=max_nodes,
            )

        remote_label = f"remote:{ecosystem}:{pkg_name}@{resolved_ver}"
        for node in nodes.values():
            if remote_label not in node.lockfiles:
                node.lockfiles.append(remote_label)

        graph = DepsGraph(
            generated_at=generated_at,
            repo_name=f"{ecosystem}:{pkg_name}@{resolved_ver}",
            ecosystems=[ecosystem],
            lockfiles=[remote_label],
            roots=[root_purl],
            nodes=nodes,
            edges=edges,
            warnings=list(res_warnings),
        )

        t1_stats: EnrichStats = enrich_graph_tier1(
            graph,
            cache=cache,
            pool=active_pool,
            options=opts,
            refreshed_reservoir=refreshed_reservoir,
        )

        t2_stats: Tier2Stats | None = None
        if opts.enrich_sizes or opts.check_updates or opts.check_yanked:
            t2_stats = enrich_graph_tier2(
                graph,
                cache=cache,
                pool=active_pool,
                options=opts,
                refreshed_reservoir=refreshed_reservoir,
            )
    finally:
        if owns_pool and active_pool is not None:
            active_pool.close()

    compute_graph_analytics(graph, options=opts, now=ts_now)
    graph.metrics["resolutionPath"] = res_path
    graph.metrics["enrichmentStats"] = {
        **t1_stats.to_dict(),
        "httpRequests": t1_stats.http_calls + (t2_stats.http_calls if t2_stats else 0),
        "offline": opts.offline,
    }
    if t2_stats is not None:
        graph.metrics["tier2Stats"] = t2_stats.to_dict()

    return graph


__all__ = [
    "DEFAULT_MAX_DEPTH",
    "DEFAULT_MAX_NODES",
    "LEAN_FLAGSHIP_ALIASES",
    "matches_cargo_req",
    "matches_npm_req",
    "matches_pep440_spec",
    "parse_remote_spec",
    "resolve_remote_package",
]
