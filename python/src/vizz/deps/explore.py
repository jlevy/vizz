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
    make_purl,
    normalize_pypi_name,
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
    pep440_sort_key,
    resolve_pypi_licenses,
    select_latest_pep440,
    select_latest_semver,
)

DEFAULT_MAX_DEPTH = 8
DEFAULT_MAX_NODES = 300

_CARGO_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]*$")
_PYPI_NAME_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$")
_NPM_UNSCOPED_RE = re.compile(r"^[A-Za-z0-9._~-][A-Za-z0-9._~-]*$")
_NPM_SCOPE_RE = re.compile(r"^@[A-Za-z0-9._~-]+$")

_PEP508_REQ_RE = re.compile(
    r"^\s*(?P<name>[A-Za-z0-9][A-Za-z0-9._-]*)"
    r"(?:\s*\[\s*(?P<extras>[^\]]*)\s*\])?"
    r"\s*(?P<spec>[^;@]*?)\s*$"
)
_PEP508_EXTRA_EQ_RE = re.compile(
    r"""\bextra\s*==\s*['"]([^'"]+)['"]|['"]([^'"]+)['"]\s*==\s*extra\b"""
)
_PEP440_CLAUSE_RE = re.compile(r"^(===|==|!=|~=|>=|<=|>|<)\s*(.+)$")
_SEMVER_CORE_RE = re.compile(
    r"^(?P<major>\d+)(?:\.(?P<minor>\d+)(?:\.(?P<patch>\d+))?)?"
    r"(?:-(?P<pre>[0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$"
)
_CARGO_CLAUSE_RE = re.compile(r"^(>=|<=|>|<|=|\^|~)?\s*(.+)$")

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


def parse_remote_spec(spec: str) -> tuple[Ecosystem, str, str | None]:
    """Parse ``<cargo|pypi|npm>:<pkg>[@ver|==ver]`` into ``(ecosystem, name, version)``.

    Examples:
    - ``cargo:clap`` -> ``("cargo", "clap", None)``
    - ``cargo:clap@4.6.4`` -> ``("cargo", "clap", "4.6.4")``
    - ``pypi:fastapi==0.170.9`` -> ``("pypi", "fastapi", "0.170.9")``
    - ``pypi:fastapi@0.170.9`` -> ``("pypi", "fastapi", "0.170.9")``
    - ``npm:@biomejs/biome@2.5.2`` -> ``("npm", "@biomejs/biome", "2.5.2")``
    - ``npm:@types/node`` -> ``("npm", "@types/node", None)``
    """
    raw = spec.strip()
    if ":" not in raw:
        raise ValueError(
            f"Malformed remote spec {spec!r}; expected '<cargo|pypi|npm>:<package>[@version]'."
        )
    eco_raw, rest_raw = raw.split(":", 1)
    eco_lower = eco_raw.strip().lower()
    if eco_lower not in ("cargo", "pypi", "npm"):
        raise ValueError(
            f"Unsupported ecosystem {eco_raw!r} in remote spec {spec!r}; "
            "expected one of 'cargo', 'pypi', or 'npm'."
        )
    ecosystem: Ecosystem = eco_lower
    rest = rest_raw.strip()
    if not rest or any(ch.isspace() for ch in rest):
        raise ValueError(f"Malformed package specifier {spec!r}: empty or contains whitespace.")

    if ecosystem == "npm":
        if rest.startswith("@"):
            slash_idx = rest.find("/")
            if slash_idx <= 1:
                raise ValueError(
                    f"Malformed scoped npm spec {spec!r}; expected 'npm:@scope/pkg[@version]'."
                )
            scope = rest[:slash_idx]
            after_slash = rest[slash_idx + 1 :]
            if not _NPM_SCOPE_RE.match(scope) or not after_slash:
                raise ValueError(f"Malformed scoped npm spec {spec!r}.")
            if "@" in after_slash:
                pkg_part, ver_part = after_slash.split("@", 1)
                if not pkg_part or not ver_part or "@" in ver_part or "/" in pkg_part:
                    raise ValueError(f"Malformed scoped npm version in {spec!r}.")
                if not _NPM_UNSCOPED_RE.match(pkg_part):
                    raise ValueError(f"Invalid npm package name in {spec!r}.")
                return ecosystem, f"{scope}/{pkg_part}", ver_part
            if "/" in after_slash or not _NPM_UNSCOPED_RE.match(after_slash):
                raise ValueError(f"Invalid scoped npm package name in {spec!r}.")
            return ecosystem, f"{scope}/{after_slash}", None

        if "@" in rest:
            name_part, ver_part = rest.split("@", 1)
            if not name_part or not ver_part or "@" in ver_part:
                raise ValueError(f"Malformed npm version in {spec!r}.")
            version: str | None = ver_part
        else:
            name_part, version = rest, None
        if "/" in name_part or not _NPM_UNSCOPED_RE.match(name_part):
            raise ValueError(f"Invalid npm package name in {spec!r}.")
        return ecosystem, name_part, version

    if ecosystem == "pypi":
        if "==" in rest and "@" in rest:
            raise ValueError(f"Ambiguous PyPI version separator in {spec!r}; use '==' or '@'.")
        if "==" in rest:
            name_raw, ver_part = rest.split("==", 1)
            if not name_raw or not ver_part or "==" in ver_part:
                raise ValueError(f"Malformed PyPI version in {spec!r}.")
            version = ver_part
        elif "@" in rest:
            name_raw, ver_part = rest.split("@", 1)
            if not name_raw or not ver_part or "@" in ver_part:
                raise ValueError(f"Malformed PyPI version in {spec!r}.")
            version = ver_part
        else:
            name_raw, version = rest, None
        norm = normalize_pypi_name(name_raw)
        if not norm or "/" in name_raw or not _PYPI_NAME_RE.match(norm):
            raise ValueError(f"Invalid PyPI package name in {spec!r}.")
        return ecosystem, norm, version

    # cargo
    if "@" in rest:
        name_part, ver_part = rest.split("@", 1)
        if not name_part or not ver_part or "@" in ver_part:
            raise ValueError(f"Malformed Cargo version in {spec!r}.")
        version = ver_part
    else:
        name_part, version = rest, None
    if not _CARGO_NAME_RE.match(name_part):
        raise ValueError(f"Invalid Cargo crate name in {spec!r}.")
    return ecosystem, name_part, version


# ── SemVer & PEP 440 Requirement Matching Helpers ─────────────────────────────


def _parse_semver_triple(
    ver: str,
) -> tuple[int, int, int, str | None, int] | None:
    """Parse ``major[.minor[.patch]][-pre]`` returning ``(maj, min, pat, pre, parts_count)``."""
    m = _SEMVER_CORE_RE.match(ver.strip())
    if not m:
        return None
    major = int(m.group("major"))
    minor_s = m.group("minor")
    patch_s = m.group("patch")
    parts_count = 1 + (1 if minor_s is not None else 0) + (1 if patch_s is not None else 0)
    minor = int(minor_s) if minor_s is not None else 0
    patch = int(patch_s) if patch_s is not None else 0
    return major, minor, patch, m.group("pre"), parts_count


def _semver_cmp_key(
    ver: str,
) -> tuple[int, int, int, int, tuple[tuple[int, int | str], ...]] | None:
    parsed = _parse_semver_triple(ver)
    if parsed is None:
        return None
    maj, mn, pat, pre, _cnt = parsed
    if pre is None:
        return (maj, mn, pat, 1, ())
    pre_parts: list[tuple[int, int | str]] = [
        (0, int(tok)) if tok.isdigit() else (1, tok) for tok in pre.split(".")
    ]
    return (maj, mn, pat, 0, tuple(pre_parts))


def _matches_cargo_clause(ver: str, clause: str) -> bool:
    c = clause.strip()
    if not c or c in ("*", "x", "X"):
        return True
    vk = _semver_cmp_key(ver)
    if vk is None:
        return False

    m = _CARGO_CLAUSE_RE.match(c)
    if not m:
        return False
    op = m.group(1) or "^"
    rhs = m.group(2).strip()

    # Wildcard forms: 1.*, 1.2.*, 1.x
    if rhs.endswith((".*", ".x", ".X")):
        prefix_parts = rhs.split(".")
        nums = [int(p) for p in prefix_parts if p.isdigit()]
        if len(nums) == 1:
            return vk[0] == nums[0] and vk[3] == 1
        if len(nums) == 2:
            return vk[0] == nums[0] and vk[1] == nums[1] and vk[3] == 1
        return True

    parsed = _parse_semver_triple(rhs)
    if parsed is None:
        return ver == rhs
    maj, mn, pat, pre, cnt = parsed
    rk = _semver_cmp_key(rhs)
    assert rk is not None

    if pre is None and vk[3] == 0:
        return False

    if op == "=":
        if cnt == 1:
            return vk[0] == maj
        if cnt == 2:
            return vk[0] == maj and vk[1] == mn
        return vk == rk
    if op == ">=":
        return vk >= rk
    if op == ">":
        return vk > rk
    if op == "<=":
        return vk <= rk
    if op == "<":
        return vk < rk
    if op == "~":
        upper = (maj + 1, 0, 0, 0, ()) if cnt == 1 else (maj, mn + 1, 0, 0, ())
        return rk <= vk < upper
    # Caret (^) — Cargo default
    if maj > 0:
        upper = (maj + 1, 0, 0, 0, ())
    elif cnt == 1:
        upper = (1, 0, 0, 0, ())
    elif mn > 0:
        upper = (0, mn + 1, 0, 0, ())
    elif cnt == 2:
        upper = (0, 1, 0, 0, ())
    else:
        upper = (0, 0, pat + 1, 0, ())
    return rk <= vk < upper


def matches_cargo_req(ver: str, req: str) -> bool:
    """Return True if ``ver`` satisfies a Cargo SemVer requirement string ``req``."""
    cleaned = req.strip()
    if not cleaned or cleaned == "*":
        return True
    clauses = [part.strip() for part in cleaned.split(",") if part.strip()]
    return all(_matches_cargo_clause(ver, clause) for clause in clauses)


def matches_npm_req(ver: str, req: str) -> bool:
    """Return True if ``ver`` satisfies an npm SemVer range (supports ``||`` and spaces)."""
    cleaned = req.strip()
    if not cleaned or cleaned in ("*", "latest", "x", "X"):
        return True
    for branch in cleaned.split("||"):
        tokens = [t for t in branch.strip().split() if t]
        if not tokens:
            continue
        ok = True
        idx = 0
        while idx < len(tokens):
            tok = tokens[idx]
            if tok in (">=", "<=", ">", "<", "=", "^", "~") and idx + 1 < len(tokens):
                tok = tok + tokens[idx + 1]
                idx += 2
            else:
                idx += 1
            if tok.startswith("v") and len(tok) > 1 and tok[1].isdigit():
                tok = tok[1:]
            # In npm, bare "1.2.3" means exact "=1.2.3", whereas "1.2" or "1" is wildcard.
            if tok and tok[0].isdigit():
                if tok.count(".") >= 2 and not tok.endswith((".*", ".x", ".X")):
                    tok = "=" + tok
                elif not tok.endswith((".*", ".x", ".X")):
                    tok = tok + ".*"
            if not _matches_cargo_clause(ver, tok):
                ok = False
                break
        if ok:
            return True
    return False


def _matches_pep440_clause(ver: str, clause: str) -> bool:
    m = _PEP440_CLAUSE_RE.match(clause.strip())
    if not m:
        return True
    op = m.group(1)
    rhs = m.group(2).strip()
    if op == "===":
        return ver.strip() == rhs

    vk = pep440_sort_key(ver)
    if vk is None:
        return False

    if rhs.endswith(".*") and op in ("==", "!="):
        prefix = tuple(int(p) for p in rhs[:-2].split(".") if p.isdigit())
        rel = vk[1]
        padded = rel + (0,) * max(0, len(prefix) - len(rel))
        eq = padded[: len(prefix)] == prefix
        return eq if op == "==" else not eq

    rk = pep440_sort_key(rhs)
    if rk is None:
        return True

    if op == "==":
        return vk == rk
    if op == "!=":
        return vk != rk
    if op == ">=":
        return vk >= rk
    if op == ">":
        return vk > rk
    if op == "<=":
        return vk <= rk
    if op == "<":
        return vk < rk
    if op == "~=":
        raw_parts = [int(p) for p in rhs.split("!")[-1].split(".") if p.isdigit()]
        if len(raw_parts) < 2:
            return vk >= rk
        prefix = tuple(raw_parts[:-1])
        upper_rel = (*prefix[:-1], prefix[-1] + 1)
        upper_key = (rk[0], upper_rel, -2, 0, 0, -1, 0)
        return rk <= vk < upper_key
    return True


def matches_pep440_spec(ver: str, spec: str) -> bool:
    """Return True if ``ver`` satisfies a comma-separated PEP 440 specifier."""
    cleaned = spec.strip()
    if not cleaned:
        return True
    # Strip optional wrapping parentheses used by legacy metadata
    if cleaned.startswith("(") and cleaned.endswith(")"):
        cleaned = cleaned[1:-1].strip()
    clauses = [c.strip() for c in cleaned.split(",") if c.strip()]
    return all(_matches_pep440_clause(ver, clause) for clause in clauses)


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
    if cleaned and cleaned[0].isdigit() and cleaned.count(".") >= 2 and " " not in cleaned:
        return cleaned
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
                        warnings.append(
                            f"Reached remote explore max_nodes limit ({max_nodes}); truncating BFS"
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
                [uv_bin, "lock", "--directory", str(tmp_dir), "--no-config", "--no-build"],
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
        return (
            [v for v in _as_list(entry_data.get("versions")) if isinstance(v, str)]
            if entry_data
            else []
        )
    if not options.refresh and entry is not None and entry.is_fresh and entry_data is not None:
        vers = [v for v in _as_list(entry_data.get("versions")) if isinstance(v, str)]
        if vers:
            return vers
    if pool is None:
        return []

    enc_name = urllib.parse.quote(norm_name, safe="")
    req_headers: dict[str, str] = {"Accept": PYPI_SIMPLE_ACCEPT}
    if entry is not None and entry.etag:
        req_headers["If-None-Match"] = entry.etag
    try:
        resp = pool.request("GET", f"{PYPI_API_BASE}/simple/{enc_name}/", headers=req_headers)
    except _NETWORK_ERRORS:
        return []

    if resp.status == 304 and entry_data is not None:
        return [v for v in _as_list(entry_data.get("versions")) if isinstance(v, str)]

    if resp.status == 200 and resp.body:
        try:
            doc = _as_dict(json.loads(resp.body.decode("utf-8")))
        except (UnicodeDecodeError, json.JSONDecodeError):
            doc = None
        if doc is not None:
            raw_vers = [
                v.strip() for v in _as_list(doc.get("versions")) if isinstance(v, str) and v.strip()
            ]
            yanked_map: dict[str, bool] = {}
            non_yanked: set[str] = set()
            seen_files: set[str] = set()
            for raw_f in _as_list(doc.get("files")):
                fdoc = _as_dict(raw_f)
                if fdoc is None:
                    continue
                fname = fdoc.get("filename")
                if not isinstance(fname, str):
                    continue
                if fname.endswith(".whl"):
                    parts = fname[:-4].split("-")
                    fver = parts[1] if len(parts) >= 5 else None
                else:
                    fver = None
                if fver:
                    seen_files.add(fver)
                    if not bool(fdoc.get("yanked")):
                        non_yanked.add(fver)
                    else:
                        yanked_map[fver] = True
            filtered = [v for v in raw_vers if v not in seen_files or v in non_yanked]
            latest = select_latest_pep440(filtered)
            cache.put(
                "packages",
                cache_key,
                {
                    "name": norm_name,
                    "latestVersion": latest,
                    "versions": filtered,
                    "yankedByVersion": yanked_map,
                },
                ecosystem="pypi",
                etag=resp.headers.get("etag"),
                last_modified=resp.headers.get("last-modified"),
            )
            return filtered
    return []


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
    """Parse one PEP 508 ``requires_dist`` string.

    Returns ``(norm_name, dep_extras, specifier, condition)`` or ``None`` if gated by
    an inactive ``extra == ...`` marker.
    """
    if ";" in raw:
        head, marker_raw = raw.split(";", 1)
        marker: str | None = marker_raw.strip() or None
    else:
        head = raw
        marker = None

    if marker is not None:
        extra_matches = [
            (m.group(1) or m.group(2)).strip().lower()
            for m in _PEP508_EXTRA_EQ_RE.finditer(marker)
            if (m.group(1) or m.group(2))
        ]
        if extra_matches and not any(ex in active_extras for ex in extra_matches):
            return None

    m = _PEP508_REQ_RE.match(head.strip())
    if not m:
        return None
    dep_name = normalize_pypi_name(m.group("name"))
    extras_raw = m.group("extras") or ""
    dep_extras = {e.strip().lower() for e in extras_raw.split(",") if e.strip()}
    spec = (m.group("spec") or "").strip()
    if spec.startswith("(") and spec.endswith(")"):
        spec = spec[1:-1].strip()
    return dep_name, dep_extras, spec, marker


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
        m = _PEP440_CLAUSE_RE.match(clause)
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
        for u in urls:
            if str(u.get("packagetype") or "") == "bdist_wheel":
                raw_url = u.get("url")
                if isinstance(raw_url, str) and not node.wheel_url:
                    node.wheel_url = raw_url
                raw_sz = u.get("size")
                if (
                    node.artifact_bytes is None
                    and not isinstance(raw_sz, bool)
                    and isinstance(raw_sz, int)
                ):
                    node.artifact_bytes = raw_sz
                    node.active_platform_bytes = raw_sz if node.active_platform else 0
                raw_ut = u.get("upload_time_iso_8601")
                if isinstance(raw_ut, str) and not node.published_at:
                    node.published_at = raw_ut
                break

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
    """Resolve a remote ``<cargo|pypi|npm>:<pkg>[@ver]`` spec into an enriched ``DepsGraph``.

    Runs ecosystem-specific resolution followed by Tier-1 enrichment (``deps.dev`` +
    ``osv.dev``), optional Tier-2 enrichment (when requested in ``options``), and
    full graph analytics (``compute_graph_analytics``).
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
        )

        t2_stats: Tier2Stats | None = None
        if opts.enrich_sizes or opts.check_updates or opts.check_yanked:
            t2_stats = enrich_graph_tier2(
                graph,
                cache=cache,
                pool=active_pool,
                options=opts,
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
    "matches_cargo_req",
    "matches_npm_req",
    "matches_pep440_spec",
    "parse_remote_spec",
    "resolve_remote_package",
]
