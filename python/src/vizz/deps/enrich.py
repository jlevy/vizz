"""Tier-1 batch enrichment for ``vizz.deps/1`` graphs via ``deps.dev`` and ``osv.dev``."""

from __future__ import annotations

import http.client
import json
import math
import urllib.parse
from dataclasses import dataclass, field, replace
from datetime import UTC, datetime
from typing import Any, cast

from vizz.deps.cache import DepsCache
from vizz.deps.http_pool import RateLimitedHttpPool
from vizz.deps.models import (
    Advisory,
    DepNode,
    DepsGraph,
    DepsOptions,
    Ecosystem,
    SeverityLevel,
    cvss_score_to_severity,
    make_purl,
    normalize_http_repo_url,
    normalize_iso_microseconds,
    normalize_severity,
    parse_github_owner_repo,
    parse_iso_timestamp,
)
from vizz.deps.parsers_lean import (
    fetch_github_commit_date,
    fetch_reservoir_json,
    is_hex40_rev,
    resolve_lean_reservoir_scope_pkg,
    select_reservoir_latest_version,
)

DEPS_DEV_API_BASE = "https://api.deps.dev"
OSV_API_BASE = "https://api.osv.dev"

VERSION_TTL_SECONDS = 30.0 * 86400.0
NEGATIVE_VERSION_TTL_SECONDS = 1.0 * 86400.0
PROJECT_TTL_SECONDS = 7.0 * 86400.0
ADVISORY_TTL_SECONDS = 6.0 * 3600.0

DEPS_DEV_BATCH_LIMIT = 500
OSV_BATCH_LIMIT = 500
MAX_PAGINATION_PAGES = 100

_DEPS_DEV_SYSTEMS: dict[Ecosystem, str] = {
    "cargo": "CARGO",
    "pypi": "PYPI",
    "npm": "NPM",
}
_SYSTEM_TO_ECOSYSTEM: dict[str, Ecosystem] = {
    "CARGO": "cargo",
    "PYPI": "pypi",
    "NPM": "npm",
}

_CVSS3_AV: dict[str, float] = {"N": 0.85, "A": 0.62, "L": 0.55, "P": 0.20}
_CVSS3_AC: dict[str, float] = {"L": 0.77, "H": 0.44}
_CVSS3_PR_U: dict[str, float] = {"N": 0.85, "L": 0.62, "H": 0.27}
_CVSS3_PR_C: dict[str, float] = {"N": 0.85, "L": 0.68, "H": 0.50}
_CVSS3_UI: dict[str, float] = {"N": 0.85, "R": 0.62}
_CVSS3_CIA: dict[str, float] = {"N": 0.0, "L": 0.22, "H": 0.56}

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
class EnrichStats:
    """Telemetry summary returned by :func:`enrich_graph_tier1`."""

    cache_hits: int = 0
    http_calls: int = 0
    status_304: int = 0
    enriched_count: int = 0
    osv_unchecked_count: int = 0
    osv_failed_count: int = 0
    version_metadata_unchecked_count: int = 0
    version_failed_count: int = 0
    warnings: list[str] = field(default_factory=list)
    used_v3_fallback: bool = False

    def to_dict(self) -> dict[str, Any]:
        return {
            "cacheHits": self.cache_hits,
            "httpCalls": self.http_calls,
            "status304": self.status_304,
            "enrichedCount": self.enriched_count,
            "osvUncheckedCount": self.osv_unchecked_count,
            "osvFailedCount": self.osv_failed_count,
            "versionMetadataUncheckedCount": self.version_metadata_unchecked_count,
            "versionFailedCount": self.version_failed_count,
            "usedV3Fallback": self.used_v3_fallback,
            "warnings": list(self.warnings),
        }


def _is_enrichable_node(node: DepNode) -> bool:
    """Return True if ``node`` represents a pinned external registry or Lean git package."""
    if node.is_workspace:
        return False
    if not node.version or node.version == "local":
        return False
    if node.ecosystem == "lean":
        return node.source_kind == "git"
    return node.source_kind == "registry"


def _deps_dev_system(ecosystem: Ecosystem) -> str:
    return _DEPS_DEV_SYSTEMS[ecosystem]


def _append_warning(graph: DepsGraph, stats: EnrichStats, message: str) -> None:
    stats.warnings.append(message)
    graph.warnings.append(message)


def _normalize_repo_url(raw: str | None) -> str | None:
    return normalize_http_repo_url(raw)


def _parse_deps_dev_version(purl: str, version_doc: dict[str, Any]) -> dict[str, Any]:
    """Normalize a ``deps.dev`` ``Version`` object into the cached schema."""
    licenses: list[str] = []
    for raw_detail in _as_list(version_doc.get("licenseDetails")):
        detail = _as_dict(raw_detail)
        if detail is not None:
            spdx = detail.get("spdx")
            if isinstance(spdx, str) and spdx.strip() and spdx.strip() not in licenses:
                licenses.append(spdx.strip())
    if not licenses:
        for lic in _as_list(version_doc.get("licenses")):
            if isinstance(lic, str) and lic.strip() and lic.strip() not in licenses:
                licenses.append(lic.strip())

    source_repo_ids: list[str] = []
    for raw_rp in _as_list(version_doc.get("relatedProjects")):
        rp = _as_dict(raw_rp)
        if rp is None or rp.get("relationType") != "SOURCE_REPO":
            continue
        pk = _as_dict(rp.get("projectKey"))
        if pk is not None:
            pid = pk.get("id")
            if isinstance(pid, str) and pid.strip() and pid.strip() not in source_repo_ids:
                source_repo_ids.append(pid.strip())

    source_repo_url: str | None = None
    for raw_link in _as_list(version_doc.get("links")):
        link = _as_dict(raw_link)
        if link is not None and link.get("label") == "SOURCE_REPO":
            url = link.get("url")
            if isinstance(url, str):
                norm_url = _normalize_repo_url(url)
                if norm_url is not None:
                    source_repo_url = norm_url
                    break
    if source_repo_url is None and source_repo_ids:
        source_repo_url = _normalize_repo_url(source_repo_ids[0])

    verified_attestations = sum(
        1
        for raw_att in _as_list(version_doc.get("attestations"))
        if (att := _as_dict(raw_att)) is not None and att.get("verified") is True
    )
    verified_slsa = sum(
        1
        for raw_sp in _as_list(version_doc.get("slsaProvenances"))
        if (sp := _as_dict(raw_sp)) is not None and sp.get("verified") is True
    )

    advisory_keys: list[str] = []
    for raw_ak in _as_list(version_doc.get("advisoryKeys")):
        ak = _as_dict(raw_ak)
        if ak is not None:
            aid = ak.get("id")
            if isinstance(aid, str) and aid.strip() and aid.strip() not in advisory_keys:
                advisory_keys.append(aid.strip())

    dep_reason_raw = version_doc.get("deprecatedReason")
    dep_reason = (
        dep_reason_raw.strip()
        if isinstance(dep_reason_raw, str) and dep_reason_raw.strip()
        else None
    )
    pub_raw = version_doc.get("publishedAt")
    published_at = pub_raw.strip() if isinstance(pub_raw, str) and pub_raw.strip() else None

    is_default_raw = version_doc.get("isDefault")
    is_default = bool(is_default_raw) if isinstance(is_default_raw, bool) else None

    return {
        "purl": purl,
        "found": True,
        "publishedAt": published_at,
        "isDefault": is_default,
        "isDeprecated": bool(version_doc.get("isDeprecated")),
        "deprecatedReason": dep_reason,
        "licenses": licenses,
        "sourceRepo": source_repo_url,
        "sourceRepoProjectIds": source_repo_ids,
        "attestationsVerified": verified_attestations + verified_slsa,
        "advisoryKeys": advisory_keys,
    }


def _miss_version_record(purl: str) -> dict[str, Any]:
    return {
        "purl": purl,
        "found": False,
        "publishedAt": None,
        "isDefault": None,
        "isDeprecated": False,
        "deprecatedReason": None,
        "licenses": [],
        "sourceRepo": None,
        "sourceRepoProjectIds": [],
        "attestationsVerified": 0,
        "advisoryKeys": [],
    }


def _fetch_deps_dev_single_v3(
    nodes: list[DepNode],
    *,
    pool: RateLimitedHttpPool,
    cache: DepsCache,
    graph: DepsGraph,
    stats: EnrichStats,
) -> dict[str, dict[str, Any]]:
    """Fallback adapter fetching individual versions via stable ``/v3/`` GET."""

    def fetch_one(node: DepNode) -> tuple[DepNode, dict[str, Any] | None, str | None]:
        sys_name = _deps_dev_system(node.ecosystem)
        enc_name = urllib.parse.quote(node.name, safe="")
        enc_ver = urllib.parse.quote(node.version, safe="")
        url = f"{DEPS_DEV_API_BASE}/v3/systems/{sys_name}/packages/{enc_name}/versions/{enc_ver}"
        try:
            status, _headers, raw_doc = pool.get_json(url)
        except _NETWORK_ERRORS as exc:
            return node, None, f"deps.dev v3 GET failed for {node.purl}: {exc}"
        doc = _as_dict(raw_doc)
        if status == 200 and doc is not None:
            return node, _parse_deps_dev_version(node.purl, doc), None
        if status == 404:
            return node, _miss_version_record(node.purl), None
        return node, None, f"deps.dev v3 GET returned HTTP {status} for {node.purl}"

    results: dict[str, dict[str, Any]] = {}
    for node, record, warning in pool.map_tasks(fetch_one, nodes, max_workers=8):
        if warning:
            _append_warning(graph, stats, warning)
        if record is not None:
            results[node.purl] = record
            cache.put("versions", f"{node.name}@{node.version}", record, ecosystem=node.ecosystem)
    return results


def _fetch_deps_dev_versions(
    nodes: list[DepNode],
    *,
    pool: RateLimitedHttpPool,
    cache: DepsCache,
    graph: DepsGraph,
    stats: EnrichStats,
) -> dict[str, dict[str, Any]]:
    """Batch-fetch version metadata via ``v3alpha/versionbatch`` with ``v3`` fallback."""
    if not nodes:
        return {}

    records: dict[str, dict[str, Any]] = {}
    use_v3_fallback = False
    remaining_for_fallback: list[DepNode] = []

    for start in range(0, len(nodes), DEPS_DEV_BATCH_LIMIT):
        chunk = nodes[start : start + DEPS_DEV_BATCH_LIMIT]
        if use_v3_fallback:
            remaining_for_fallback.extend(chunk)
            continue

        requests_payload = [
            {
                "versionKey": {
                    "system": _deps_dev_system(node.ecosystem),
                    "name": node.name,
                    "version": node.version,
                }
            }
            for node in chunk
        ]
        chunk_by_purl = {node.purl: node for node in chunk}
        found_purls: set[str] = set()
        seen_tokens: set[str] = set()
        page_token = ""
        chunk_failed = False
        pages = 0

        while True:
            pages += 1
            body: dict[str, Any] = {"requests": requests_payload}
            if page_token:
                body["pageToken"] = page_token
            try:
                status, _headers, raw_doc = pool.post_json(
                    f"{DEPS_DEV_API_BASE}/v3alpha/versionbatch",
                    body,
                )
            except _NETWORK_ERRORS as exc:
                _append_warning(graph, stats, f"deps.dev versionbatch request failed: {exc}")
                chunk_failed = True
                break

            if status in (404, 410):
                use_v3_fallback = True
                stats.used_v3_fallback = True
                remaining_for_fallback.extend(chunk)
                chunk_failed = True
                break

            doc = _as_dict(raw_doc)
            if status != 200 or doc is None:
                _append_warning(
                    graph,
                    stats,
                    f"deps.dev versionbatch returned HTTP {status}; skipping chunk",
                )
                chunk_failed = True
                break

            for raw_item in _as_list(doc.get("responses")):
                item = _as_dict(raw_item)
                if item is None:
                    continue
                req = _as_dict(item.get("request"))
                vk = _as_dict(req.get("versionKey")) if req is not None else None
                if vk is None:
                    continue
                sys_raw = vk.get("system")
                eco = (
                    _SYSTEM_TO_ECOSYSTEM.get(sys_raw.upper()) if isinstance(sys_raw, str) else None
                )
                name = vk.get("name")
                ver = vk.get("version")
                if eco is None or not isinstance(name, str) or not isinstance(ver, str):
                    continue
                purl = make_purl(eco, name, ver)
                version_doc = _as_dict(item.get("version"))
                if version_doc is not None:
                    rec = _parse_deps_dev_version(purl, version_doc)
                    found_purls.add(purl)
                    records[purl] = rec
                    node_ref = chunk_by_purl.get(purl)
                    cache_key = (
                        f"{node_ref.name}@{node_ref.version}"
                        if node_ref is not None
                        else f"{name}@{ver}"
                    )
                    cache.put("versions", cache_key, rec, ecosystem=eco)

            next_token = doc.get("nextPageToken")
            if not isinstance(next_token, str) or not next_token:
                break
            if next_token in seen_tokens:
                chunk_failed = True
                _append_warning(
                    graph,
                    stats,
                    "deps.dev versionbatch repeated nextPageToken; stopping pagination",
                )
                break
            if pages >= MAX_PAGINATION_PAGES:
                chunk_failed = True
                _append_warning(
                    graph,
                    stats,
                    f"deps.dev versionbatch exceeded max pagination limit ({MAX_PAGINATION_PAGES} pages)",
                )
                break
            seen_tokens.add(next_token)
            page_token = next_token

        if not chunk_failed:
            for node in chunk:
                if node.purl not in found_purls and node.purl not in records:
                    miss = _miss_version_record(node.purl)
                    records[node.purl] = miss
                    cache.put(
                        "versions",
                        f"{node.name}@{node.version}",
                        miss,
                        ecosystem=node.ecosystem,
                    )

    if remaining_for_fallback:
        fallback_records = _fetch_deps_dev_single_v3(
            remaining_for_fallback,
            pool=pool,
            cache=cache,
            graph=graph,
            stats=stats,
        )
        records.update(fallback_records)

    return records


def _parse_deps_dev_project(project_id: str, project_doc: dict[str, Any] | None) -> dict[str, Any]:
    if project_doc is None:
        return {
            "projectId": project_id,
            "scorecardScore": None,
            "stars": None,
            "license": None,
            "description": None,
        }
    scorecard = _as_dict(project_doc.get("scorecard"))
    score_val: float | None = None
    if scorecard is not None:
        raw_score = scorecard.get("overallScore")
        if not isinstance(raw_score, bool) and isinstance(raw_score, (int, float)):
            score_val = float(raw_score)
    stars_raw = project_doc.get("starsCount")
    stars_val = (
        int(stars_raw) if not isinstance(stars_raw, bool) and isinstance(stars_raw, int) else None
    )
    lic_raw = project_doc.get("license")
    lic_val = (
        lic_raw.strip()
        if isinstance(lic_raw, str)
        and lic_raw.strip()
        and lic_raw.strip().upper() not in ("UNKNOWN", "NOASSERTION")
        else None
    )
    desc_raw = project_doc.get("description")
    desc_val = desc_raw.strip() if isinstance(desc_raw, str) and desc_raw.strip() else None
    return {
        "projectId": project_id,
        "scorecardScore": score_val,
        "stars": stars_val,
        "license": lic_val,
        "description": desc_val,
    }


def _fetch_deps_dev_projects_single_v3(
    project_ids: list[str],
    *,
    pool: RateLimitedHttpPool,
    cache: DepsCache,
    graph: DepsGraph,
    stats: EnrichStats,
) -> dict[str, dict[str, Any]]:
    def fetch_one(pid: str) -> tuple[str, dict[str, Any] | None, str | None]:
        url = f"{DEPS_DEV_API_BASE}/v3/projects/{urllib.parse.quote(pid, safe='')}"
        try:
            status, _headers, raw_doc = pool.get_json(url)
        except _NETWORK_ERRORS as exc:
            return pid, None, f"deps.dev v3 project GET failed for {pid}: {exc}"
        doc = _as_dict(raw_doc)
        if status == 200 and doc is not None:
            return pid, _parse_deps_dev_project(pid, doc), None
        if status == 404:
            return pid, _parse_deps_dev_project(pid, None), None
        return pid, None, f"deps.dev v3 project GET returned HTTP {status} for {pid}"

    results: dict[str, dict[str, Any]] = {}
    for pid, record, warning in pool.map_tasks(fetch_one, project_ids, max_workers=8):
        if warning:
            _append_warning(graph, stats, warning)
        if record is not None:
            results[pid] = record
            cache.put("projects", pid, record)
    return results


def _fetch_deps_dev_projects(
    project_ids: list[str],
    *,
    pool: RateLimitedHttpPool,
    cache: DepsCache,
    graph: DepsGraph,
    stats: EnrichStats,
) -> dict[str, dict[str, Any]]:
    """Batch-fetch project Scorecard and star metadata with pagination and v3 fallback."""
    if not project_ids:
        return {}

    records: dict[str, dict[str, Any]] = {}
    use_v3_fallback = False
    remaining_for_fallback: list[str] = []

    for start in range(0, len(project_ids), DEPS_DEV_BATCH_LIMIT):
        chunk = project_ids[start : start + DEPS_DEV_BATCH_LIMIT]
        if use_v3_fallback:
            remaining_for_fallback.extend(chunk)
            continue

        requests_payload = [{"projectKey": {"id": pid}} for pid in chunk]
        seen_pids: set[str] = set()
        seen_tokens: set[str] = set()
        page_token = ""
        chunk_failed = False
        pages = 0

        while True:
            pages += 1
            body: dict[str, Any] = {"requests": requests_payload}
            if page_token:
                body["pageToken"] = page_token
            try:
                status, _headers, raw_doc = pool.post_json(
                    f"{DEPS_DEV_API_BASE}/v3alpha/projectbatch",
                    body,
                )
            except _NETWORK_ERRORS as exc:
                _append_warning(graph, stats, f"deps.dev projectbatch request failed: {exc}")
                chunk_failed = True
                break

            if status in (404, 410):
                use_v3_fallback = True
                stats.used_v3_fallback = True
                remaining_for_fallback.extend(chunk)
                chunk_failed = True
                break

            doc = _as_dict(raw_doc)
            if status != 200 or doc is None:
                _append_warning(
                    graph,
                    stats,
                    f"deps.dev projectbatch returned HTTP {status}; skipping chunk",
                )
                chunk_failed = True
                break

            for raw_item in _as_list(doc.get("responses")):
                item = _as_dict(raw_item)
                if item is None:
                    continue
                req = _as_dict(item.get("request"))
                pk = _as_dict(req.get("projectKey")) if req is not None else None
                pid = pk.get("id") if pk is not None else None
                if not isinstance(pid, str) or not pid:
                    continue
                proj_doc = _as_dict(item.get("project"))
                rec = _parse_deps_dev_project(pid, proj_doc)
                seen_pids.add(pid)
                records[pid] = rec
                cache.put("projects", pid, rec)

            next_token = doc.get("nextPageToken")
            if not isinstance(next_token, str) or not next_token:
                break
            if next_token in seen_tokens:
                chunk_failed = True
                _append_warning(
                    graph,
                    stats,
                    "deps.dev projectbatch repeated nextPageToken; stopping pagination",
                )
                break
            if pages >= MAX_PAGINATION_PAGES:
                chunk_failed = True
                _append_warning(
                    graph,
                    stats,
                    f"deps.dev projectbatch exceeded max pagination limit ({MAX_PAGINATION_PAGES} pages)",
                )
                break
            seen_tokens.add(next_token)
            page_token = next_token

        if not chunk_failed:
            for pid in chunk:
                if pid not in seen_pids and pid not in records:
                    rec = _parse_deps_dev_project(pid, None)
                    records[pid] = rec
                    cache.put("projects", pid, rec)

    if remaining_for_fallback:
        records.update(
            _fetch_deps_dev_projects_single_v3(
                remaining_for_fallback,
                pool=pool,
                cache=cache,
                graph=graph,
                stats=stats,
            )
        )

    return records


def _cvss3_roundup(value: float) -> float:
    int_input = round(value * 100000.0)
    if int_input % 10000 == 0:
        return int_input / 100000.0
    return (math.floor(int_input / 10000.0) + 1) / 10.0


def parse_cvss_score(raw_score: str | int | float | None) -> float | None:
    """Parse a numeric CVSS score or compute the base score of a CVSS v3.0/v3.1 vector."""
    if raw_score is None or isinstance(raw_score, bool):
        return None
    if isinstance(raw_score, (int, float)):
        val = float(raw_score)
        return val if 0.0 <= val <= 10.0 else None
    text = raw_score.strip()
    if not text:
        return None
    try:
        val = float(text)
        return val if 0.0 <= val <= 10.0 else None
    except ValueError:
        pass

    if not text.startswith(("CVSS:3.0/", "CVSS:3.1/")):
        return None

    metrics: dict[str, str] = {}
    for token in text.split("/")[1:]:
        if ":" in token:
            k, v = token.split(":", 1)
            metrics[k] = v

    av = _CVSS3_AV.get(metrics.get("AV", ""))
    ac = _CVSS3_AC.get(metrics.get("AC", ""))
    scope = metrics.get("S", "")
    pr_map = _CVSS3_PR_C if scope == "C" else _CVSS3_PR_U if scope == "U" else None
    pr = pr_map.get(metrics.get("PR", "")) if pr_map is not None else None
    ui = _CVSS3_UI.get(metrics.get("UI", ""))
    c_val = _CVSS3_CIA.get(metrics.get("C", ""))
    i_val = _CVSS3_CIA.get(metrics.get("I", ""))
    a_val = _CVSS3_CIA.get(metrics.get("A", ""))
    if any(x is None for x in (av, ac, pr, ui, c_val, i_val, a_val)):
        return None
    assert av is not None and ac is not None and pr is not None and ui is not None
    assert c_val is not None and i_val is not None and a_val is not None

    iss = 1.0 - ((1.0 - c_val) * (1.0 - i_val) * (1.0 - a_val))
    impact = 6.42 * iss if scope == "U" else 7.52 * (iss - 0.029) - 3.25 * ((iss - 0.02) ** 15)
    if impact <= 0.0:
        return 0.0
    exploitability = 8.22 * av * ac * pr * ui
    if scope == "U":
        return _cvss3_roundup(min(impact + exploitability, 10.0))
    return _cvss3_roundup(min(1.08 * (impact + exploitability), 10.0))


def _extract_osv_severity_and_cvss(doc: dict[str, Any]) -> tuple[SeverityLevel, float | None]:
    """Extract normalized severity and numeric CVSS score from an OSV vulnerability record."""
    cvss_score: float | None = None
    for raw_sev_item in _as_list(doc.get("severity")):
        sev_item = _as_dict(raw_sev_item)
        if sev_item is None:
            continue
        raw_score = sev_item.get("score")
        parsed = parse_cvss_score(raw_score) if isinstance(raw_score, (str, int, float)) else None
        if parsed is not None and (cvss_score is None or parsed > cvss_score):
            cvss_score = parsed

    # 1. database_specific.severity
    db_spec = _as_dict(doc.get("database_specific"))
    if db_spec is not None:
        raw_db_sev = db_spec.get("severity")
        if isinstance(raw_db_sev, str):
            norm = normalize_severity(raw_db_sev)
            if norm != "UNKNOWN":
                return norm, cvss_score

    # 2. severity[].score CVSS vector/number
    if cvss_score is not None:
        return cvss_score_to_severity(cvss_score), cvss_score

    # 3. ecosystem_specific.severity (top-level or per-affected entry)
    eco_spec = _as_dict(doc.get("ecosystem_specific"))
    if eco_spec is not None:
        raw_eco_sev = eco_spec.get("severity")
        if isinstance(raw_eco_sev, str):
            norm = normalize_severity(raw_eco_sev)
            if norm != "UNKNOWN":
                return norm, None

    for raw_affected in _as_list(doc.get("affected")):
        affected = _as_dict(raw_affected)
        if affected is None:
            continue
        for spec_key in ("ecosystem_specific", "database_specific"):
            sub = _as_dict(affected.get(spec_key))
            if sub is not None:
                raw_sev = sub.get("severity")
                if isinstance(raw_sev, str):
                    norm = normalize_severity(raw_sev)
                    if norm != "UNKNOWN":
                        return norm, None

    return "UNKNOWN", None


def _parse_osv_vuln_record(
    vuln_id: str,
    doc: dict[str, Any],
    *,
    fallback_modified_us: str | None = None,
) -> dict[str, Any]:
    """Normalize a full OSV ``/v1/vulns/<id>`` document for caching and ``Advisory`` creation."""
    severity, cvss_score = _extract_osv_severity_and_cvss(doc)

    summary_raw = doc.get("summary")
    summary = summary_raw.strip() if isinstance(summary_raw, str) else ""
    if not summary:
        details_raw = doc.get("details")
        if isinstance(details_raw, str):
            for line in details_raw.splitlines():
                cleaned = line.strip()
                if cleaned:
                    summary = cleaned[:240]
                    break

    aliases: list[str] = []
    for alias in _as_list(doc.get("aliases")):
        if isinstance(alias, str) and alias.strip() and alias.strip() not in aliases:
            aliases.append(alias.strip())

    fixed_versions: list[str] = []
    for raw_affected in _as_list(doc.get("affected")):
        affected = _as_dict(raw_affected)
        if affected is None:
            continue
        for raw_rng in _as_list(affected.get("ranges")):
            rng = _as_dict(raw_rng)
            if rng is None:
                continue
            for raw_event in _as_list(rng.get("events")):
                event = _as_dict(raw_event)
                if event is None:
                    continue
                fixed = event.get("fixed")
                if isinstance(fixed, str) and fixed.strip() and fixed.strip() not in fixed_versions:
                    fixed_versions.append(fixed.strip())

    references: list[str] = []
    for raw_ref in _as_list(doc.get("references")):
        ref = _as_dict(raw_ref)
        if ref is None:
            continue
        url = ref.get("url")
        if isinstance(url, str) and url.strip() and url.strip() not in references:
            references.append(url.strip())
            if len(references) >= 5:
                break

    published_raw = doc.get("published")
    published = (
        published_raw.strip() if isinstance(published_raw, str) and published_raw.strip() else None
    )
    modified_raw = doc.get("modified")
    modified_us = normalize_iso_microseconds(
        modified_raw if isinstance(modified_raw, str) else fallback_modified_us
    )

    rec_id = doc.get("id")
    final_id = rec_id.strip() if isinstance(rec_id, str) and rec_id.strip() else vuln_id

    return {
        "id": final_id,
        "aliases": aliases,
        "summary": summary,
        "severity": severity,
        "cvssScore": cvss_score,
        "published": published,
        "modifiedUs": modified_us,
        "fixedVersions": fixed_versions,
        "references": references,
    }


def _record_to_advisory(record: dict[str, Any]) -> Advisory:
    cvss_raw = record.get("cvssScore")
    cvss = (
        float(cvss_raw)
        if not isinstance(cvss_raw, bool) and isinstance(cvss_raw, (int, float))
        else None
    )
    mod_us_raw = record.get("modifiedUs")
    mod_alt_raw = record.get("modified")
    mod_ts = (
        mod_us_raw
        if isinstance(mod_us_raw, str)
        else mod_alt_raw
        if isinstance(mod_alt_raw, str)
        else None
    )
    return Advisory(
        id=str(record.get("id", "")),
        aliases=[a for a in _as_list(record.get("aliases")) if isinstance(a, str)],
        summary=str(record.get("summary") or ""),
        severity=normalize_severity(
            record.get("severity") if isinstance(record.get("severity"), str) else None
        ),
        cvss_score=cvss,
        published=record.get("published") if isinstance(record.get("published"), str) else None,
        modified_us=normalize_iso_microseconds(mod_ts),
        fixed_versions=[f for f in _as_list(record.get("fixedVersions")) if isinstance(f, str)],
        references=[r for r in _as_list(record.get("references")) if isinstance(r, str)],
    )


def _extract_cached_osv_stubs(data: dict[str, Any]) -> list[dict[str, str | None]]:
    stubs: list[dict[str, str | None]] = []
    for raw_vuln in _as_list(data.get("vulns")):
        vuln = _as_dict(raw_vuln)
        if vuln is None:
            continue
        vid = vuln.get("id")
        if not isinstance(vid, str) or not vid:
            continue
        mod_raw = vuln.get("modifiedUs")
        if not isinstance(mod_raw, str):
            alt_raw = vuln.get("modified")
            mod_raw = alt_raw if isinstance(alt_raw, str) else None
        stubs.append({"id": vid, "modifiedUs": normalize_iso_microseconds(mod_raw)})
    return stubs


def _is_osv_queryable_node(node: DepNode) -> bool:
    """Return True if ``node`` has a query shape supported by ``api.osv.dev/v1/querybatch``."""
    if node.ecosystem == "lean":
        return node.source_kind == "git" and is_hex40_rev(node.version)
    return not node.purl.startswith(("pkg:github/", "pkg:generic/"))


def _fetch_osv_querybatch(
    nodes: list[DepNode],
    *,
    pool: RateLimitedHttpPool,
    cache: DepsCache,
    graph: DepsGraph,
    stats: EnrichStats,
) -> tuple[dict[str, list[dict[str, str | None]]], set[str]]:
    """Query ``api.osv.dev/v1/querybatch`` in chunks, following per-result ``next_page_token``.

    Returns ``(advisories_by_purl, incomplete_purls)``.
    """
    queryable_nodes = [node for node in nodes if _is_osv_queryable_node(node)]
    if not queryable_nodes:
        return {}, set()

    advisories_by_purl: dict[str, list[dict[str, str | None]]] = {}
    all_incomplete_purls: set[str] = set()

    for start in range(0, len(queryable_nodes), OSV_BATCH_LIMIT):
        chunk = queryable_nodes[start : start + OSV_BATCH_LIMIT]
        collected: dict[str, dict[str, str | None]] = {node.purl: {} for node in chunk}
        seen_tokens: dict[str, set[str]] = {node.purl: set() for node in chunk}
        pending: list[tuple[DepNode, str | None]] = [(node, None) for node in chunk]
        succeeded_purls: set[str] = set()
        incomplete_purls: set[str] = set()
        pages = 0

        while pending:
            pages += 1
            queries: list[dict[str, Any]] = []
            for node, token in pending:
                if (
                    node.ecosystem == "lean"
                    and node.source_kind == "git"
                    and is_hex40_rev(node.version)
                ):
                    query: dict[str, Any] = {"commit": node.version.strip().lower()}
                else:
                    query = {"package": {"purl": node.purl}}
                if token:
                    query["page_token"] = token
                queries.append(query)

            try:
                status, _headers, raw_doc = pool.post_json(
                    f"{OSV_API_BASE}/v1/querybatch",
                    {"queries": queries},
                )
            except _NETWORK_ERRORS as exc:
                _append_warning(graph, stats, f"osv.dev querybatch request failed: {exc}")
                incomplete_purls.update(node.purl for node, _ in pending)
                break

            doc = _as_dict(raw_doc)
            if status != 200 or doc is None:
                _append_warning(
                    graph,
                    stats,
                    f"osv.dev querybatch returned HTTP {status}; skipping chunk",
                )
                incomplete_purls.update(node.purl for node, _ in pending)
                break

            raw_results = doc.get("results")
            if not isinstance(raw_results, list):
                _append_warning(graph, stats, "osv.dev querybatch returned malformed results list")
                incomplete_purls.update(node.purl for node, _ in pending)
                break
            results = cast(list[Any], raw_results)

            if len(results) != len(pending):
                _append_warning(
                    graph,
                    stats,
                    f"osv.dev querybatch returned {len(results)} result(s) for {len(pending)} query(ies)",
                )
                for omitted_node, _omitted_tok in pending[len(results) :]:
                    incomplete_purls.add(omitted_node.purl)

            next_pending: list[tuple[DepNode, str | None]] = []
            for (node, _tok), raw_entry in zip(pending, results, strict=False):
                succeeded_purls.add(node.purl)
                entry = _as_dict(raw_entry)
                if entry is None:
                    continue
                for raw_vuln in _as_list(entry.get("vulns")):
                    vuln = _as_dict(raw_vuln)
                    if vuln is None:
                        continue
                    vid = vuln.get("id")
                    if not isinstance(vid, str) or not vid.strip():
                        continue
                    vid_clean = vid.strip()
                    mod_raw = vuln.get("modified")
                    mod_us = normalize_iso_microseconds(
                        mod_raw if isinstance(mod_raw, str) else None
                    )
                    prev_mod = collected[node.purl].get(vid_clean)
                    if vid_clean not in collected[node.purl] or (
                        mod_us is not None and (prev_mod is None or mod_us > prev_mod)
                    ):
                        collected[node.purl][vid_clean] = mod_us

                next_tok = entry.get("next_page_token")
                if isinstance(next_tok, str) and next_tok:
                    if next_tok not in seen_tokens[node.purl]:
                        seen_tokens[node.purl].add(next_tok)
                        next_pending.append((node, next_tok))
                    else:
                        incomplete_purls.add(node.purl)
                        _append_warning(
                            graph,
                            stats,
                            f"osv.dev querybatch repeated next_page_token for {node.purl}",
                        )

            if next_pending and pages >= MAX_PAGINATION_PAGES:
                _append_warning(
                    graph,
                    stats,
                    f"osv.dev querybatch exceeded max pagination limit ({MAX_PAGINATION_PAGES} pages)",
                )
                incomplete_purls.update(node.purl for node, _ in next_pending)
                break

            pending = next_pending

        for node in chunk:
            if node.purl not in succeeded_purls:
                all_incomplete_purls.add(node.purl)
                continue
            stubs: list[dict[str, str | None]] = [
                {"id": vid, "modifiedUs": mod_us}
                for vid, mod_us in sorted(collected[node.purl].items())
            ]
            advisories_by_purl[node.purl] = stubs
            if node.purl in incomplete_purls:
                all_incomplete_purls.add(node.purl)
            else:
                cache.put(
                    "advisories",
                    f"{node.name}@{node.version}",
                    {"purl": node.purl, "vulns": stubs},
                    ecosystem=node.ecosystem,
                )

    return advisories_by_purl, all_incomplete_purls


def _hydrate_osv_details(
    vuln_stubs: dict[str, str | None],
    *,
    cache: DepsCache,
    pool: RateLimitedHttpPool | None,
    offline: bool,
    graph: DepsGraph,
    stats: EnrichStats,
) -> tuple[dict[str, Advisory], set[str], set[str]]:
    """Resolve full OSV details, fetching only missing or newer-``modified_us`` records.

    Returns ``(hydrated, failed_vids, offline_missing_vids)``.
    """
    hydrated: dict[str, Advisory] = {}
    failed_vids: set[str] = set()
    offline_missing_vids: set[str] = set()
    to_fetch: list[tuple[str, str | None]] = []

    for vid in sorted(vuln_stubs):
        stub_mod_us = normalize_iso_microseconds(vuln_stubs[vid])
        cached = cache.get("advisories/osv", vid, ttl_seconds=None, allow_stale=True)
        cached_data = _as_dict(cached.data) if cached is not None else None
        if cached_data is not None:
            cached_mod_raw = cached_data.get("modifiedUs")
            if not isinstance(cached_mod_raw, str):
                alt_mod = cached_data.get("modified")
                cached_mod_raw = alt_mod if isinstance(alt_mod, str) else None
            cached_mod_us = normalize_iso_microseconds(cached_mod_raw)
            up_to_date = (
                offline
                or stub_mod_us is None
                or (cached_mod_us is not None and stub_mod_us <= cached_mod_us)
            )
            if up_to_date:
                stats.cache_hits += 1
                hydrated[vid] = _record_to_advisory(cached_data)
                continue

        if offline or pool is None:
            offline_missing_vids.add(vid)
            continue
        to_fetch.append((vid, stub_mod_us))

    if to_fetch and pool is not None:

        def fetch_one(
            item: tuple[str, str | None],
        ) -> tuple[str, dict[str, Any] | None, str | None, bool]:
            vid, stub_mod = item
            url = f"{OSV_API_BASE}/v1/vulns/{urllib.parse.quote(vid, safe='')}"
            try:
                status, _headers, raw_doc = pool.get_json(url)
            except _NETWORK_ERRORS as exc:
                return vid, None, f"osv.dev detail fetch failed for {vid}: {exc}", True
            doc = _as_dict(raw_doc)
            if status == 200 and doc is not None:
                return (
                    vid,
                    _parse_osv_vuln_record(vid, doc, fallback_modified_us=stub_mod),
                    None,
                    False,
                )
            if status == 404:
                return vid, None, None, False
            return vid, None, f"osv.dev detail fetch returned HTTP {status} for {vid}", True

        for vid, record, warning, failed in pool.map_tasks(fetch_one, to_fetch, max_workers=6):
            if warning:
                _append_warning(graph, stats, warning)
            if failed:
                failed_vids.add(vid)
            if record is not None:
                cache.put("advisories/osv", vid, record)
                hydrated[vid] = _record_to_advisory(record)

    return hydrated, failed_vids, offline_missing_vids


def _enrich_lean_tier1_reservoir(
    lean_nodes: list[DepNode],
    *,
    cache: DepsCache,
    pool: RateLimitedHttpPool | None,
    options: DepsOptions,
    skip_network: bool,
    graph: DepsGraph,
    stats: EnrichStats,
    refreshed_reservoir: set[tuple[str, str, str]] | None = None,
) -> tuple[set[str], int, int]:
    """Enrich Lean 4 git nodes via Reservoir static index + GitHub commit-date fallback.

    Returns ``(enriched_purls, version_unchecked_count, version_failed_count)``.
    """
    enriched_purls: set[str] = set()
    if not lean_nodes:
        return enriched_purls, 0, 0

    effective_opts = replace(options, offline=True) if skip_network else options
    no_refresh_opts = replace(effective_opts, refresh=False)
    already_refreshed: frozenset[tuple[str, str, str]] = (
        frozenset(refreshed_reservoir) if refreshed_reservoir is not None else frozenset()
    )
    active_pool = None if skip_network else pool

    # 1. Deduplicate unique Reservoir (owner_lo, pkg_lo) targets
    pkg_targets: dict[tuple[str, str], tuple[str, str]] = {}
    node_pkg_key: dict[str, tuple[str, str]] = {}
    for node in lean_nodes:
        pair = resolve_lean_reservoir_scope_pkg(node)
        if pair is None:
            continue
        owner, pkg = pair
        norm_key = (owner.lower(), pkg.lower())
        pkg_targets.setdefault(norm_key, (owner, pkg))
        node_pkg_key[node.purl] = norm_key

    meta_by_key: dict[tuple[str, str], dict[str, Any]] = {}
    vers_by_key: dict[tuple[str, str], dict[str, Any]] = {}
    versions_checked_keys: set[tuple[str, str]] = set()
    versions_failed_keys: set[tuple[str, str]] = set()

    if pkg_targets:
        fetch_items = [(k, pkg_targets[k][0], pkg_targets[k][1]) for k in sorted(pkg_targets)]

        def _fetch_pkg_pair(
            item: tuple[tuple[str, str], str, str],
        ) -> tuple[
            tuple[str, str],
            dict[str, Any] | None,
            bool,
            str | None,
            dict[str, Any] | None,
            bool,
            str | None,
        ]:
            key, owner, pkg = item
            m_opts = (
                no_refresh_opts
                if (key[0], key[1], "metadata") in already_refreshed
                else effective_opts
            )
            v_opts = (
                no_refresh_opts
                if (key[0], key[1], "versions") in already_refreshed
                else effective_opts
            )
            m_doc, m_hit, m_warn = fetch_reservoir_json(
                owner, pkg, "metadata", cache=cache, pool=active_pool, options=m_opts
            )
            v_doc, v_hit, v_warn = fetch_reservoir_json(
                owner, pkg, "versions", cache=cache, pool=active_pool, options=v_opts
            )
            return key, m_doc, m_hit, m_warn, v_doc, v_hit, v_warn

        results = (
            active_pool.map_tasks(_fetch_pkg_pair, fetch_items, max_workers=8)
            if active_pool is not None
            else [_fetch_pkg_pair(it) for it in fetch_items]
        )
        for key, m_doc, m_hit, m_warn, v_doc, v_hit, v_warn in results:
            if m_hit:
                stats.cache_hits += 1
            if v_hit:
                stats.cache_hits += 1
            if m_warn:
                _append_warning(graph, stats, m_warn)
            elif refreshed_reservoir is not None and not skip_network:
                refreshed_reservoir.add((key[0], key[1], "metadata"))
            if v_warn:
                _append_warning(graph, stats, v_warn)
                versions_failed_keys.add(key)
            else:
                if not skip_network or v_hit:
                    versions_checked_keys.add(key)
                if refreshed_reservoir is not None and not skip_network:
                    refreshed_reservoir.add((key[0], key[1], "versions"))
            if m_doc is not None:
                meta_by_key[key] = m_doc
            if v_doc is not None:
                vers_by_key[key] = v_doc

    # Apply Reservoir metadata & versions onto Lean nodes
    commit_targets: dict[tuple[str, str, str], tuple[str, str, str, list[DepNode]]] = {}
    node_commit_key: dict[str, tuple[str, str, str]] = {}
    for node in lean_nodes:
        key = node_pkg_key.get(node.purl)
        if key is not None:
            meta = meta_by_key.get(key)
            if meta is not None:
                enriched_purls.add(node.purl)
                lic_raw = meta.get("license")
                if (
                    isinstance(lic_raw, str)
                    and lic_raw.strip()
                    and lic_raw.strip().upper() not in ("UNKNOWN", "NOASSERTION")
                    and (not node.licenses or node.licenses == ["UNKNOWN"])
                ):
                    node.licenses = [lic_raw.strip()]
                desc_raw = meta.get("description")
                if isinstance(desc_raw, str) and desc_raw.strip() and not node.description:
                    node.description = desc_raw.strip()
                stars_raw = meta.get("stars")
                if (
                    node.stars is None
                    and not isinstance(stars_raw, bool)
                    and isinstance(stars_raw, int)
                ):
                    node.stars = stars_raw

            vdoc = vers_by_key.get(key)
            if vdoc is not None:
                latest_rev, by_rev = select_reservoir_latest_version(vdoc)
                if latest_rev is not None:
                    enriched_purls.add(node.purl)
                    node.latest_version = latest_rev
                    node.is_default = node.version == latest_rev
                ver_lookup = node.version.lower() if is_hex40_rev(node.version) else node.version
                hit = by_rev.get(ver_lookup)
                if hit is not None:
                    enriched_purls.add(node.purl)
                    raw_date = hit.get("date")
                    if isinstance(raw_date, str) and raw_date.strip() and not node.published_at:
                        node.published_at = raw_date.strip()
                    raw_tc = hit.get("toolchain")
                    if isinstance(raw_tc, str) and raw_tc.strip() and not node.lean_toolchain:
                        node.lean_toolchain = raw_tc.strip()

        # 2. Fallback to api.github.com/repos/<o>/<r>/commits/<rev> ONLY on versions.json miss
        # Deduplicated by (owner_lo, repo_lo, rev_lo) so monorepo subpackages share 1 request.
        if not node.published_at and is_hex40_rev(node.version):
            gh = parse_github_owner_repo(node.source_repo)
            if gh is not None:
                rev_clean = node.version.strip().lower()
                ckey = (gh[0].lower(), gh[1].lower(), rev_clean)
                node_commit_key[node.purl] = ckey
                if ckey not in commit_targets:
                    commit_targets[ckey] = (gh[0], gh[1], rev_clean, [node])
                else:
                    commit_targets[ckey][3].append(node)

    commit_checked_keys: set[tuple[str, str, str]] = set()
    commit_failed_keys: set[tuple[str, str, str]] = set()
    if commit_targets:
        commit_items = [
            (ckey, commit_targets[ckey][0], commit_targets[ckey][1], commit_targets[ckey][2])
            for ckey in sorted(commit_targets)
        ]

        def _fetch_commit(
            item: tuple[tuple[str, str, str], str, str, str],
        ) -> tuple[tuple[str, str, str], str | None, bool, str | None]:
            ckey, gh_owner, gh_repo, rev_clean = item
            iso_date, was_hit, warn = fetch_github_commit_date(
                gh_owner,
                gh_repo,
                rev_clean,
                cache=cache,
                pool=active_pool,
                offline=skip_network,
            )
            return ckey, iso_date, was_hit, warn

        commit_results = (
            active_pool.map_tasks(_fetch_commit, commit_items, max_workers=2)
            if active_pool is not None
            else [_fetch_commit(it) for it in commit_items]
        )
        for ckey, iso_date, was_hit, warn in commit_results:
            if was_hit:
                stats.cache_hits += 1
            if warn:
                _append_warning(graph, stats, warn)
                commit_failed_keys.add(ckey)
            elif not skip_network or was_hit:
                commit_checked_keys.add(ckey)
            if iso_date:
                for nd in commit_targets[ckey][3]:
                    if not nd.published_at:
                        nd.published_at = iso_date
                        enriched_purls.add(nd.purl)

    lean_unchecked_count = 0
    lean_failed_count = 0
    for node in lean_nodes:
        if node.published_at:
            continue
        key = node_pkg_key.get(node.purl)
        ckey = node_commit_key.get(node.purl)
        if (key is not None and key in versions_failed_keys) or (
            ckey is not None and ckey in commit_failed_keys
        ):
            lean_failed_count += 1
            lean_unchecked_count += 1
        elif skip_network and not (
            (key is not None and key in versions_checked_keys)
            or (ckey is not None and ckey in commit_checked_keys)
        ):
            lean_unchecked_count += 1

    return enriched_purls, lean_unchecked_count, lean_failed_count


def _apply_node_enrichment(
    node: DepNode,
    *,
    version_rec: dict[str, Any] | None,
    project_records: dict[str, dict[str, Any]],
    advisory_ids: list[str],
    now_dt: datetime,
    extra_project_ids: list[str] | None = None,
    pre_enriched: bool = False,
) -> bool:
    """Apply cached/fetched Tier-1 metadata onto ``node``. Returns True if enriched."""
    enriched = pre_enriched
    project_ids_to_apply: list[str] = []

    if version_rec is not None:
        if version_rec.get("found") is True:
            enriched = True
        pub = version_rec.get("publishedAt")
        if isinstance(pub, str) and pub and not node.published_at:
            node.published_at = pub
        is_def = version_rec.get("isDefault")
        if isinstance(is_def, bool):
            node.is_default = is_def
        if version_rec.get("isDeprecated") is True:
            node.deprecated = True
        dep_reason = version_rec.get("deprecatedReason")
        if isinstance(dep_reason, str) and dep_reason and not node.deprecated_reason:
            node.deprecated_reason = dep_reason
        rec_licenses = [
            lic
            for lic in _as_list(version_rec.get("licenses"))
            if isinstance(lic, str) and lic.strip()
        ]
        if rec_licenses and (not node.licenses or node.licenses == ["UNKNOWN"]):
            node.licenses = rec_licenses
        source_repo = version_rec.get("sourceRepo")
        if isinstance(source_repo, str) and source_repo and not node.source_repo:
            node.source_repo = source_repo
        att_raw = version_rec.get("attestationsVerified")
        if not isinstance(att_raw, bool) and isinstance(att_raw, int) and att_raw > 0:
            node.attestations_verified = max(node.attestations_verified, att_raw)

        for pid in _as_list(version_rec.get("sourceRepoProjectIds")):
            if isinstance(pid, str) and pid not in project_ids_to_apply:
                project_ids_to_apply.append(pid)

    if extra_project_ids:
        for pid in extra_project_ids:
            if pid not in project_ids_to_apply:
                project_ids_to_apply.append(pid)

    for pid in project_ids_to_apply:
        proj = project_records.get(pid)
        if proj is None:
            continue
        sc = proj.get("scorecardScore")
        if (
            node.scorecard_score is None
            and not isinstance(sc, bool)
            and isinstance(sc, (int, float))
        ):
            node.scorecard_score = float(sc)
            enriched = True
        stars = proj.get("stars")
        if node.stars is None and not isinstance(stars, bool) and isinstance(stars, int):
            node.stars = stars
            enriched = True
        lic = proj.get("license")
        if (
            isinstance(lic, str)
            and lic.strip()
            and (not node.licenses or node.licenses == ["UNKNOWN"])
        ):
            node.licenses = [lic.strip()]
            enriched = True
        desc = proj.get("description")
        if isinstance(desc, str) and desc.strip() and not node.description:
            node.description = desc.strip()
            enriched = True

    if node.published_at:
        pub_dt = parse_iso_timestamp(node.published_at)
        if pub_dt is not None:
            age_days = max(0.0, (now_dt - pub_dt).total_seconds() / 86400.0)
            node.release_age_days = round(age_days, 2)

    if advisory_ids:
        merged_ids = sorted(set(node.advisory_ids) | set(advisory_ids))
        node.advisory_ids = merged_ids

    return enriched


def enrich_graph_tier1(
    graph: DepsGraph,
    *,
    cache: DepsCache,
    pool: RateLimitedHttpPool | None,
    options: DepsOptions,
    refreshed_reservoir: set[tuple[str, str, str]] | None = None,
) -> EnrichStats:
    """Enrich ``graph`` in place using Tier-1 batch endpoints (``deps.dev`` + ``osv.dev``).

    - Skips workspace/local nodes (``is_workspace``, ``version == "local"``, or non-registry).
    - ``options.offline=True`` reads warm/stale cache entries with strictly 0 HTTP calls.
    - ``options.refresh_advisories=True`` (without ``refresh``) reuses cached version/project
      metadata and queries ONLY ``api.osv.dev``.
    - ``options.refresh=True`` bypasses TTLs for versions, projects, and OSV query batches.
    """
    stats = EnrichStats()
    enrichable = [node for node in graph.nodes.values() if _is_enrichable_node(node)]
    if not enrichable:
        return stats

    owned_pool = False
    active_pool = pool
    if not options.offline and active_pool is None:
        active_pool = RateLimitedHttpPool()
        owned_pool = True

    before_requests = active_pool.telemetry.requests if active_pool is not None else 0
    before_304 = active_pool.telemetry.status_304 if active_pool is not None else 0

    advisories_only = options.refresh_advisories and not options.refresh
    skip_deps_dev_network = options.offline or advisories_only

    try:
        deps_dev_version_nodes = [n for n in enrichable if n.ecosystem in _DEPS_DEV_SYSTEMS]
        lean_nodes = [n for n in enrichable if n.ecosystem == "lean"]

        # ── 1. Version metadata (cache + deps.dev versionbatch / v3 fallback) ──
        # Note: deps.dev has no LEAN system, so skip versionbatch for Lean nodes.
        version_records: dict[str, dict[str, Any]] = {}
        uncached_versions: list[DepNode] = []

        for node in deps_dev_version_nodes:
            key = f"{node.name}@{node.version}"
            if skip_deps_dev_network:
                entry = cache.get(
                    "versions",
                    key,
                    ecosystem=node.ecosystem,
                    ttl_seconds=None,
                    allow_stale=True,
                )
                entry_data = _as_dict(entry.data) if entry is not None else None
                if entry_data is not None:
                    stats.cache_hits += 1
                    version_records[node.purl] = entry_data
                continue

            if not options.refresh:
                entry = cache.get(
                    "versions",
                    key,
                    ecosystem=node.ecosystem,
                    ttl_seconds=VERSION_TTL_SECONDS,
                    allow_stale=False,
                )
                entry_data = _as_dict(entry.data) if entry is not None else None
                if entry_data is not None:
                    if entry_data.get("found") is False:
                        fresh_miss = cache.get(
                            "versions",
                            key,
                            ecosystem=node.ecosystem,
                            ttl_seconds=NEGATIVE_VERSION_TTL_SECONDS,
                            allow_stale=False,
                        )
                        if fresh_miss is None:
                            uncached_versions.append(node)
                            continue
                    stats.cache_hits += 1
                    version_records[node.purl] = entry_data
                    continue
            uncached_versions.append(node)

        if uncached_versions and not skip_deps_dev_network and active_pool is not None:
            fetched_versions = _fetch_deps_dev_versions(
                uncached_versions,
                pool=active_pool,
                cache=cache,
                graph=graph,
                stats=stats,
            )
            version_records.update(fetched_versions)
            stats.version_failed_count = sum(
                1 for n in uncached_versions if n.purl not in fetched_versions
            )

        stats.version_metadata_unchecked_count = sum(
            1 for n in deps_dev_version_nodes if n.purl not in version_records
        )

        # ── 1b. Lean 4 Reservoir static index + GitHub commit-date fallback ────
        lean_enriched_purls, lean_unchecked_count, lean_failed_count = _enrich_lean_tier1_reservoir(
            lean_nodes,
            cache=cache,
            pool=active_pool,
            options=options,
            skip_network=skip_deps_dev_network,
            graph=graph,
            stats=stats,
            refreshed_reservoir=refreshed_reservoir,
        )
        stats.version_metadata_unchecked_count += lean_unchecked_count
        stats.version_failed_count += lean_failed_count

        # ── 2. Project Scorecard & stars (cache + deps.dev projectbatch) ───────
        lean_project_id_by_purl: dict[str, str] = {}
        for node in lean_nodes:
            gh = parse_github_owner_repo(node.source_repo)
            if gh is not None:
                lean_project_id_by_purl[node.purl] = f"github.com/{gh[0]}/{gh[1]}"

        project_records: dict[str, dict[str, Any]] = {}
        if options.include_scorecard:
            unique_project_ids = sorted(
                {
                    pid
                    for rec in version_records.values()
                    for pid in _as_list(rec.get("sourceRepoProjectIds"))
                    if isinstance(pid, str) and pid
                }
                | set(lean_project_id_by_purl.values())
            )
            uncached_projects: list[str] = []
            for pid in unique_project_ids:
                if skip_deps_dev_network:
                    entry = cache.get("projects", pid, ttl_seconds=None, allow_stale=True)
                    entry_data = _as_dict(entry.data) if entry is not None else None
                    if entry_data is not None:
                        stats.cache_hits += 1
                        project_records[pid] = entry_data
                    continue
                if not options.refresh:
                    entry = cache.get(
                        "projects",
                        pid,
                        ttl_seconds=PROJECT_TTL_SECONDS,
                        allow_stale=False,
                    )
                    entry_data = _as_dict(entry.data) if entry is not None else None
                    if entry_data is not None:
                        stats.cache_hits += 1
                        project_records[pid] = entry_data
                        continue
                uncached_projects.append(pid)

            if uncached_projects and not skip_deps_dev_network and active_pool is not None:
                fetched_projects = _fetch_deps_dev_projects(
                    uncached_projects,
                    pool=active_pool,
                    cache=cache,
                    graph=graph,
                    stats=stats,
                )
                project_records.update(fetched_projects)

        # ── 3. OSV batch query + microsecond-normalized detail hydration ───────
        osv_queryable_nodes = [n for n in enrichable if _is_osv_queryable_node(n)]
        osv_stubs_by_purl: dict[str, list[dict[str, str | None]]] = {}
        osv_checked_purls: set[str] = set()
        osv_failed_purls: set[str] = set()
        uncached_osv: list[DepNode] = []
        force_osv = (options.refresh or options.refresh_advisories) and not options.offline

        for node in osv_queryable_nodes:
            key = f"{node.name}@{node.version}"
            if options.offline:
                entry = cache.get(
                    "advisories",
                    key,
                    ecosystem=node.ecosystem,
                    ttl_seconds=None,
                    allow_stale=True,
                )
                entry_data = _as_dict(entry.data) if entry is not None else None
                if entry_data is not None:
                    stats.cache_hits += 1
                    osv_stubs_by_purl[node.purl] = _extract_cached_osv_stubs(entry_data)
                    osv_checked_purls.add(node.purl)
                continue

            if not force_osv:
                entry = cache.get(
                    "advisories",
                    key,
                    ecosystem=node.ecosystem,
                    ttl_seconds=ADVISORY_TTL_SECONDS,
                    allow_stale=False,
                )
                entry_data = _as_dict(entry.data) if entry is not None else None
                if entry_data is not None:
                    stats.cache_hits += 1
                    osv_stubs_by_purl[node.purl] = _extract_cached_osv_stubs(entry_data)
                    osv_checked_purls.add(node.purl)
                    continue
            uncached_osv.append(node)

        if uncached_osv and not options.offline and active_pool is not None:
            fetched_osv, incomplete_osv_purls = _fetch_osv_querybatch(
                uncached_osv,
                pool=active_pool,
                cache=cache,
                graph=graph,
                stats=stats,
            )
            osv_stubs_by_purl.update(fetched_osv)
            osv_failed_purls.update(incomplete_osv_purls)
            for node in uncached_osv:
                if node.purl not in incomplete_osv_purls and node.purl in fetched_osv:
                    osv_checked_purls.add(node.purl)

        # Merge OSV stubs with any advisoryKeys reported by deps.dev
        vuln_stubs: dict[str, str | None] = {}
        node_advisory_ids: dict[str, list[str]] = {}
        for node in enrichable:
            ids_for_node: set[str] = set()
            for stub in osv_stubs_by_purl.get(node.purl, ()):
                vid = stub.get("id")
                if not vid:
                    continue
                ids_for_node.add(vid)
                mod_us = stub.get("modifiedUs")
                prev = vuln_stubs.get(vid)
                if vid not in vuln_stubs or (
                    mod_us is not None and (prev is None or mod_us > prev)
                ):
                    vuln_stubs[vid] = mod_us

            vrec = version_records.get(node.purl)
            if vrec is not None:
                for ak in _as_list(vrec.get("advisoryKeys")):
                    if isinstance(ak, str) and ak:
                        ids_for_node.add(ak)
                        vuln_stubs.setdefault(ak, None)

            if ids_for_node:
                node_advisory_ids[node.purl] = sorted(ids_for_node)

        hydrated_advisories, failed_detail_vids, offline_missing_vids = _hydrate_osv_details(
            vuln_stubs,
            cache=cache,
            pool=active_pool,
            offline=options.offline,
            graph=graph,
            stats=stats,
        )
        for vid in sorted(vuln_stubs):
            if vid in hydrated_advisories:
                graph.advisories[vid] = hydrated_advisories[vid]
            elif vid not in graph.advisories:
                graph.advisories[vid] = Advisory(id=vid, modified_us=vuln_stubs[vid])

        for purl, adv_ids in node_advisory_ids.items():
            if any(vid in failed_detail_vids for vid in adv_ids):
                osv_failed_purls.add(purl)
                osv_checked_purls.discard(purl)
            elif any(vid in offline_missing_vids for vid in adv_ids):
                osv_checked_purls.discard(purl)

        stats.osv_failed_count = len(osv_failed_purls)
        stats.osv_unchecked_count = sum(
            1 for n in osv_queryable_nodes if n.purl not in osv_checked_purls
        )

        # ── 4. Apply enriched metadata onto DepNode instances ──────────────────
        now_dt = parse_iso_timestamp(graph.generated_at) or datetime.now(UTC)
        for node in enrichable:
            extra_pids = (
                [lean_project_id_by_purl[node.purl]]
                if node.purl in lean_project_id_by_purl
                else None
            )
            was_enriched = _apply_node_enrichment(
                node,
                version_rec=version_records.get(node.purl),
                project_records=project_records,
                advisory_ids=node_advisory_ids.get(node.purl, []),
                now_dt=now_dt,
                extra_project_ids=extra_pids,
                pre_enriched=node.purl in lean_enriched_purls,
            )
            if was_enriched:
                stats.enriched_count += 1
    finally:
        if active_pool is not None:
            stats.http_calls = active_pool.telemetry.requests - before_requests
            stats.status_304 = active_pool.telemetry.status_304 - before_304
        if owned_pool and active_pool is not None:
            active_pool.close()

    return stats


__all__ = [
    "ADVISORY_TTL_SECONDS",
    "DEPS_DEV_API_BASE",
    "DEPS_DEV_BATCH_LIMIT",
    "MAX_PAGINATION_PAGES",
    "NEGATIVE_VERSION_TTL_SECONDS",
    "OSV_API_BASE",
    "OSV_BATCH_LIMIT",
    "PROJECT_TTL_SECONDS",
    "VERSION_TTL_SECONDS",
    "EnrichStats",
    "enrich_graph_tier1",
    "parse_cvss_score",
]
