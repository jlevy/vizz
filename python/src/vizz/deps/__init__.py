"""Cross-ecosystem dependency graph extraction, caching, enrichment, and SBOM export.

Supports Rust (Cargo), Python (uv / PyPI), and Node (pnpm / npm) with zero
third-party runtime dependencies beyond Python 3.12+ standard library.
"""

from __future__ import annotations

import re
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, cast

from vizz.deps.analytics import (
    SKIP_DISCOVERY_DIRS,
    compute_graph_analytics,
    discover_lockfiles,
    discover_unlocked_manifests,
)
from vizz.deps.cache import CacheEntry, DepsCache, default_cache_dir
from vizz.deps.enrich import EnrichStats, enrich_graph_tier1
from vizz.deps.export import export_cyclonedx, export_spdx
from vizz.deps.http_pool import (
    DEFAULT_HOST_CONFIGS,
    HostRateConfig,
    HttpResponse,
    HttpTelemetry,
    KeepAliveHttpsTransport,
    RateLimitedHttpPool,
    TokenBucket,
    Transport,
)
from vizz.deps.models import (
    SCHEMA_VERSION,
    SEVERITY_RANK,
    VALID_ECOSYSTEMS,
    VALID_SCOPES,
    Advisory,
    DepEdge,
    DepNode,
    DepsGraph,
    DepsOptions,
    Ecosystem,
    EdgeScope,
    SeverityLevel,
    make_purl,
    normalize_iso_microseconds,
    normalize_pkg_name,
    normalize_pypi_name,
    normalize_severity,
    parse_purl,
)
from vizz.deps.parsers_node import parse_package_lock, parse_pnpm_lock
from vizz.deps.parsers_python import parse_uv_lock
from vizz.deps.parsers_rust import parse_cargo_workspace

_DURATION_RE = re.compile(r"^\s*(\d+(?:\.\d+)?)\s*([smhdw]?)\s*$", re.IGNORECASE)
_DURATION_MULTIPLIERS: dict[str, float] = {
    "": 1.0,
    "s": 1.0,
    "m": 60.0,
    "h": 3600.0,
    "d": 86400.0,
    "w": 604800.0,
}


def parse_duration_seconds(spec: str) -> float:
    """Parse a human duration string like ``'30d'``, ``'12h'``, ``'15m'``, or ``'3600s'``."""
    m = _DURATION_RE.match(spec)
    if not m:
        raise ValueError(
            f"Invalid duration {spec!r}; expected forms like '30d', '12h', '15m', or '3600s'."
        )
    amount = float(m.group(1))
    unit = m.group(2).lower()
    if amount < 0:
        raise ValueError(f"Duration must be non-negative: {spec!r}")
    return amount * _DURATION_MULTIPLIERS[unit]


def _merge_node(existing: DepNode, incoming: DepNode) -> None:
    """Merge duplicate PURL node discovered across multiple lockfiles in a monorepo."""
    existing.is_root = existing.is_root or incoming.is_root
    existing.is_workspace = existing.is_workspace or incoming.is_workspace
    existing.proc_macro = existing.proc_macro or incoming.proc_macro
    existing.custom_build = existing.custom_build or incoming.custom_build
    existing.has_install_script = existing.has_install_script or incoming.has_install_script
    existing.yanked = existing.yanked or incoming.yanked
    existing.deprecated = existing.deprecated or incoming.deprecated
    existing.active_platform = existing.active_platform or incoming.active_platform
    existing.peer_variants = max(existing.peer_variants, incoming.peer_variants)
    if existing.deprecated_reason is None and incoming.deprecated_reason is not None:
        existing.deprecated_reason = incoming.deprecated_reason
    if existing.artifact_bytes is None and incoming.artifact_bytes is not None:
        existing.artifact_bytes = incoming.artifact_bytes
    if existing.active_platform:
        if existing.active_platform_bytes in (None, 0):
            if incoming.active_platform_bytes is not None and incoming.active_platform_bytes > 0:
                existing.active_platform_bytes = incoming.active_platform_bytes
            elif existing.artifact_bytes is not None:
                existing.active_platform_bytes = existing.artifact_bytes
    elif existing.active_platform_bytes is None and incoming.active_platform_bytes is not None:
        existing.active_platform_bytes = incoming.active_platform_bytes
    if incoming.os_filter:
        existing.os_filter = list(dict.fromkeys([*existing.os_filter, *incoming.os_filter]))
    if incoming.cpu_filter:
        existing.cpu_filter = list(dict.fromkeys([*existing.cpu_filter, *incoming.cpu_filter]))
    if existing.published_at is None and incoming.published_at is not None:
        existing.published_at = incoming.published_at
    if existing.wheel_url is None and incoming.wheel_url is not None:
        existing.wheel_url = incoming.wheel_url
    if existing.source_repo is None and incoming.source_repo is not None:
        existing.source_repo = incoming.source_repo
    if existing.description is None and incoming.description is not None:
        existing.description = incoming.description
    if existing.rust_version is None and incoming.rust_version is not None:
        existing.rust_version = incoming.rust_version
    if existing.requires_python is None and incoming.requires_python is not None:
        existing.requires_python = incoming.requires_python
    if incoming.licenses:
        merged_lic = list(dict.fromkeys([*existing.licenses, *incoming.licenses]))
        existing.licenses = merged_lic
    if incoming.lockfiles:
        existing.lockfiles = list(dict.fromkeys([*existing.lockfiles, *incoming.lockfiles]))


def extract_deps(
    repo_root: Path,
    *,
    options: DepsOptions | None = None,
    pool: RateLimitedHttpPool | None = None,
    now: datetime | None = None,
) -> DepsGraph:
    """Discover lockfiles under ``repo_root``, build a unified ``vizz.deps/1`` DAG,
    enrich via the idempotent cache and Tier-1 batch APIs, and compute graph analytics.
    """
    opts = options if options is not None else DepsOptions()
    root = repo_root.resolve()
    if not root.exists():
        raise FileNotFoundError(f"Path does not exist: {root}")
    if not root.is_dir():
        raise ValueError(f"Expected a directory path: {root}")

    ts_now = now.astimezone(UTC) if now is not None else datetime.now(UTC)
    generated_at = ts_now.strftime("%Y-%m-%dT%H:%M:%SZ")

    discovered = discover_lockfiles(root, ecosystems=opts.ecosystems)
    graph = DepsGraph(
        generated_at=generated_at,
        repo_name=root.name,
    )

    seen_roots: set[str] = set()
    seen_ecosystems: set[Ecosystem] = set()
    parse_failures = 0
    for eco, kind, lock_path in discovered:
        rel_lock = lock_path.relative_to(root).as_posix()
        try:
            if kind == "cargo":
                roots, nodes, edges, warnings = parse_cargo_workspace(
                    lock_path,
                    repo_root=root,
                    use_cargo_metadata=opts.use_cargo_metadata,
                    target_platform=opts.target_platform,
                )
            elif kind == "uv":
                roots, nodes, edges, warnings = parse_uv_lock(
                    lock_path,
                    repo_root=root,
                    target_platform=opts.target_platform,
                )
            elif kind == "pnpm":
                roots, nodes, edges, warnings = parse_pnpm_lock(
                    lock_path,
                    repo_root=root,
                    target_platform=opts.target_platform,
                )
            elif kind == "npm":
                roots, nodes, edges, warnings = parse_package_lock(
                    lock_path,
                    repo_root=root,
                    target_platform=opts.target_platform,
                )
            else:
                graph.warnings.append(f"Skipping unsupported lockfile kind {kind!r}: {rel_lock}")
                continue
        except (OSError, ValueError, KeyError, RecursionError) as exc:
            parse_failures += 1
            graph.warnings.append(f"Failed to parse {rel_lock}: {exc}")
            continue

        seen_ecosystems.add(eco)
        graph.lockfiles.append(rel_lock)
        graph.warnings.extend(warnings)
        for r in roots:
            if r not in seen_roots:
                seen_roots.add(r)
                graph.roots.append(r)
        for purl, node in nodes.items():
            if rel_lock not in node.lockfiles:
                node.lockfiles.append(rel_lock)
            existing = graph.nodes.get(purl)
            if existing is None:
                graph.nodes[purl] = node
            else:
                _merge_node(existing, node)
        graph.edges.extend(edges)

    graph.ecosystems = sorted(seen_ecosystems)

    if not discovered:
        unlocked = discover_unlocked_manifests(root, ecosystems=opts.ecosystems)
        if unlocked:
            shown = ", ".join(unlocked[:8])
            if len(unlocked) > 8:
                shown += f" (+{len(unlocked) - 8} more)"
            graph.warnings.append(
                f"No supported lockfiles found (found unlocked manifest(s): {shown}); "
                "generate a lockfile to inspect external dependencies."
            )
        else:
            graph.warnings.append(
                "No supported lockfiles found; returning an empty dependency graph."
            )

    cache = DepsCache(opts.cache_dir)
    owns_pool = pool is None and not opts.offline and bool(graph.nodes)
    active_pool = pool if pool is not None else (RateLimitedHttpPool() if owns_pool else None)
    try:
        stats: EnrichStats = enrich_graph_tier1(
            graph,
            cache=cache,
            pool=active_pool,
            options=opts,
        )
    finally:
        if owns_pool and active_pool is not None:
            active_pool.close()

    compute_graph_analytics(graph, options=opts, now=ts_now)
    graph.metrics["parseFailures"] = parse_failures
    graph.metrics["enrichmentStats"] = {
        **stats.to_dict(),
        "httpRequests": stats.http_calls,
        "offline": opts.offline,
    }
    return graph


def evaluate_audit(
    graph: DepsGraph,
    *,
    fail_on: str | None = None,
    fail_on_cool_off: bool = False,
    allow_incomplete: bool = False,
) -> tuple[bool, dict[str, Any]]:
    """Evaluate vulnerability severity and cool-off policy gates against ``graph``.

    Fails closed when lockfiles fail to parse or required OSV / release-age checks
    were incomplete, unless ``allow_incomplete=True`` is explicitly requested.
    Returns ``(passed, report_dict)``.
    """
    threshold_rank: int | None = None
    if fail_on is not None:
        key = fail_on.strip().upper()
        if key == "ANY":
            threshold_rank = 0
        elif key in SEVERITY_RANK:
            threshold_rank = SEVERITY_RANK[key]
        else:
            raise ValueError(
                f"Invalid --fail-on threshold {fail_on!r}; "
                "expected one of critical, high, moderate, low, any."
            )

    matching_vulns: list[dict[str, Any]] = []
    for purl, node in sorted(graph.nodes.items()):
        for adv_id in node.advisory_ids:
            adv = graph.advisories.get(adv_id)
            sev = adv.severity if adv is not None else "UNKNOWN"
            rank = SEVERITY_RANK.get(sev, 0)
            if threshold_rank is None or rank >= threshold_rank:
                matching_vulns.append(
                    {
                        "purl": purl,
                        "ecosystem": node.ecosystem,
                        "runtimeReachable": node.runtime_reachable,
                        "advisoryId": adv_id,
                        "severity": sev,
                        "cvssScore": adv.cvss_score if adv is not None else None,
                        "summary": adv.summary if adv is not None else "",
                        "fixedVersions": list(adv.fixed_versions) if adv is not None else [],
                    }
                )

    cool_off_raw = graph.metrics.get("coolOffViolations")
    cool_off_violations: list[dict[str, Any]] = []
    if isinstance(cool_off_raw, list):
        for entry in cast("list[Any]", cool_off_raw):
            if isinstance(entry, dict):
                cool_off_violations.append(cast("dict[str, Any]", entry))

    incomplete_reasons: list[str] = []
    parse_failures = int(graph.metrics.get("parseFailures", 0) or 0)
    if parse_failures > 0:
        incomplete_reasons.append(f"{parse_failures} lockfile(s) failed to parse")

    enrich_raw = graph.metrics.get("enrichmentStats")
    enrich_stats: dict[str, Any] = (
        cast("dict[str, Any]", enrich_raw) if isinstance(enrich_raw, dict) else {}
    )
    osv_unchecked = int(enrich_stats.get("osvUncheckedCount", 0) or 0)
    osv_failed = int(enrich_stats.get("osvFailedCount", 0) or 0)
    ver_unchecked = int(enrich_stats.get("versionMetadataUncheckedCount", 0) or 0)
    ver_failed = int(enrich_stats.get("versionFailedCount", 0) or 0)

    if threshold_rank is not None and (osv_unchecked > 0 or osv_failed > 0):
        incomplete_reasons.append(
            f"OSV advisory verification incomplete ({osv_unchecked} unchecked, {osv_failed} failed)"
        )

    missing_published = sum(
        1
        for node in graph.nodes.values()
        if not node.is_root and not node.is_workspace and node.published_at is None
    )
    if fail_on_cool_off and missing_published > 0 and (ver_unchecked > 0 or ver_failed > 0):
        incomplete_reasons.append(
            f"release-age cool-off verification incomplete ({missing_published} external "
            f"package(s) missing publishedAt; {ver_unchecked} unchecked, {ver_failed} failed)"
        )

    incomplete = bool(incomplete_reasons)
    vuln_failed = threshold_rank is not None and len(matching_vulns) > 0
    cool_off_failed = fail_on_cool_off and len(cool_off_violations) > 0
    incomplete_failed = incomplete and not allow_incomplete
    passed = not (vuln_failed or cool_off_failed or incomplete_failed)

    report: dict[str, Any] = {
        "schema": SCHEMA_VERSION,
        "passed": passed,
        "failOn": fail_on,
        "failOnCoolOff": fail_on_cool_off,
        "allowIncomplete": allow_incomplete,
        "incomplete": incomplete,
        "incompleteReasons": incomplete_reasons,
        "matchingVulnerabilitiesCount": len(matching_vulns),
        "matchingVulnerabilities": matching_vulns,
        "coolOffViolationsCount": len(cool_off_violations),
        "coolOffViolations": cool_off_violations,
        "totalExternalNodes": int(graph.metrics.get("externalNodes", 0)),
        "lockfiles": list(graph.lockfiles),
        "warnings": list(graph.warnings),
    }
    return passed, report


__all__ = [
    "DEFAULT_HOST_CONFIGS",
    "SCHEMA_VERSION",
    "SEVERITY_RANK",
    "SKIP_DISCOVERY_DIRS",
    "VALID_ECOSYSTEMS",
    "VALID_SCOPES",
    "Advisory",
    "CacheEntry",
    "DepEdge",
    "DepNode",
    "DepsCache",
    "DepsGraph",
    "DepsOptions",
    "Ecosystem",
    "EdgeScope",
    "EnrichStats",
    "HostRateConfig",
    "HttpResponse",
    "HttpTelemetry",
    "KeepAliveHttpsTransport",
    "RateLimitedHttpPool",
    "SeverityLevel",
    "TokenBucket",
    "Transport",
    "compute_graph_analytics",
    "default_cache_dir",
    "discover_lockfiles",
    "discover_unlocked_manifests",
    "enrich_graph_tier1",
    "evaluate_audit",
    "export_cyclonedx",
    "export_spdx",
    "extract_deps",
    "make_purl",
    "normalize_iso_microseconds",
    "normalize_pkg_name",
    "normalize_pypi_name",
    "normalize_severity",
    "parse_duration_seconds",
    "parse_purl",
]
