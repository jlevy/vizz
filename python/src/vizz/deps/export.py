"""Standards-compliant CycloneDX 1.6 and SPDX 2.3 JSON SBOM exporters."""

from __future__ import annotations

import hashlib
import re
import urllib.parse
import uuid
from datetime import UTC, datetime
from typing import Any

from vizz._assets import __version__
from vizz.deps.models import (
    Advisory,
    DepNode,
    DepsGraph,
    EdgeScope,
    SeverityLevel,
    normalize_http_repo_url,
    parse_iso_timestamp,
)

_SPDX_ID_SAFE_RE = re.compile(r"[^A-Za-z0-9.-]+")
_SPDX_LICENSE_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9.+-]*$")
_SLUG_SAFE_RE = re.compile(r"[^A-Za-z0-9._-]+")

_CDX_SEVERITY_MAP: dict[SeverityLevel, str] = {
    "CRITICAL": "critical",
    "HIGH": "high",
    "MODERATE": "medium",
    "LOW": "low",
    "UNKNOWN": "unknown",
}


def _utc_iso_timestamp(raw: str | None) -> str:
    dt = parse_iso_timestamp(raw) if raw else None
    if dt is None:
        dt = datetime.now(UTC)
    return dt.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def _normalize_url(raw: str | None) -> str | None:
    return normalize_http_repo_url(raw)


def _is_outer_parenthesized(expr: str) -> bool:
    if not (expr.startswith("(") and expr.endswith(")")):
        return False
    depth = 0
    for idx, ch in enumerate(expr):
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
            if depth == 0 and idx != len(expr) - 1:
                return False
    return depth == 0


def _cdx_scope(node: DepNode, incoming_scopes: set[EdgeScope]) -> str:
    scopes = set(node.scopes) | incoming_scopes
    if node.runtime_reachable:
        if scopes and scopes == {"optional"}:
            return "optional"
        return "required"
    if scopes:
        if "runtime" in scopes or "peer" in scopes:
            return "required"
        return "optional"
    return "required"


def _cdx_licenses(licenses: list[str]) -> list[dict[str, Any]]:
    cleaned = [raw.strip() for raw in licenses if raw.strip() and raw.strip().upper() != "UNKNOWN"]
    if not cleaned:
        return []
    if any(op in lic for lic in cleaned for op in (" OR ", " AND ", " WITH ")):
        return [{"expression": _spdx_license_expr(cleaned)}]
    out: list[dict[str, Any]] = []
    for lic in cleaned:
        if _SPDX_LICENSE_ID_RE.match(lic):
            out.append({"license": {"id": lic}})
        else:
            out.append({"license": {"name": lic}})
    return out


def _cdx_component(
    node: DepNode,
    *,
    component_type: str,
    incoming_scopes: set[EdgeScope],
) -> dict[str, Any]:
    comp: dict[str, Any] = {
        "type": component_type,
        "bom-ref": node.purl,
        "name": node.name,
        "version": node.version,
        "purl": node.purl,
        "scope": _cdx_scope(node, incoming_scopes),
    }
    if node.description:
        comp["description"] = node.description
    lics = _cdx_licenses(node.licenses)
    if lics:
        comp["licenses"] = lics
    repo_url = _normalize_url(node.source_repo)
    if repo_url:
        comp["externalReferences"] = [{"type": "vcs", "url": repo_url}]
    return comp


def _cdx_vulnerability(adv: Advisory, affected_refs: list[str]) -> dict[str, Any]:
    rating: dict[str, Any] = {
        "severity": _CDX_SEVERITY_MAP.get(adv.severity, "unknown"),
    }
    if adv.cvss_score is not None:
        rating["score"] = adv.cvss_score
        rating["method"] = "CVSSv3"

    vuln: dict[str, Any] = {
        "id": adv.id,
        "source": {
            "name": "OSV",
            "url": f"https://osv.dev/vulnerability/{urllib.parse.quote(adv.id, safe='')}",
        },
        "ratings": [rating],
        "affects": [{"ref": ref} for ref in sorted(set(affected_refs))],
    }
    if adv.summary:
        vuln["description"] = adv.summary
    if adv.published:
        vuln["published"] = adv.published
    if adv.modified_us:
        vuln["updated"] = adv.modified_us
    if adv.references:
        vuln["advisories"] = [{"url": url} for url in adv.references]
    if adv.fixed_versions:
        vuln["recommendation"] = f"Upgrade to fixed version: {', '.join(adv.fixed_versions)}"
    return vuln


def export_cyclonedx(graph: DepsGraph) -> dict[str, Any]:
    """Export a ``vizz.deps/1`` :class:`DepsGraph` as CycloneDX 1.6 JSON."""
    timestamp = _utc_iso_timestamp(graph.generated_at)
    seed = f"{graph.repo_name}|{timestamp}|{'|'.join(sorted(graph.nodes))}"
    serial_number = f"urn:uuid:{uuid.uuid5(uuid.NAMESPACE_URL, seed)}"

    incoming_scopes: dict[str, set[EdgeScope]] = {purl: set() for purl in graph.nodes}
    adjacency: dict[str, set[str]] = {purl: set() for purl in graph.nodes}
    for edge in graph.edges:
        if edge.source in graph.nodes and edge.target in graph.nodes:
            adjacency[edge.source].add(edge.target)
            incoming_scopes[edge.target].add(edge.scope)

    valid_roots = [r for r in graph.roots if r in graph.nodes]
    metadata_root_purl: str | None = None
    if len(valid_roots) == 1:
        root_node = graph.nodes[valid_roots[0]]
        metadata_root_purl = root_node.purl
        metadata_component = _cdx_component(
            root_node,
            component_type="application",
            incoming_scopes=incoming_scopes[root_node.purl],
        )
    else:
        repo_name = graph.repo_name.strip() or "workspace"
        slug = _SLUG_SAFE_RE.sub("-", repo_name).strip("-") or "workspace"
        synthetic_ref = f"pkg:generic/{urllib.parse.quote(slug, safe='')}@0.0.0"
        metadata_component = {
            "type": "application",
            "bom-ref": synthetic_ref,
            "name": repo_name,
            "version": "0.0.0",
        }
        adjacency[synthetic_ref] = set(valid_roots)

    components: list[dict[str, Any]] = []
    for purl in sorted(graph.nodes):
        if purl == metadata_root_purl:
            continue
        node = graph.nodes[purl]
        comp_type = "application" if node.is_root else "library"
        components.append(
            _cdx_component(
                node,
                component_type=comp_type,
                incoming_scopes=incoming_scopes[purl],
            )
        )

    dependencies: list[dict[str, Any]] = [
        {"ref": ref, "dependsOn": sorted(targets)} for ref, targets in sorted(adjacency.items())
    ]

    affected_by_adv: dict[str, list[str]] = {}
    for purl, node in sorted(graph.nodes.items()):
        for aid in node.advisory_ids:
            affected_by_adv.setdefault(aid, []).append(purl)

    vulnerabilities: list[dict[str, Any]] = []
    all_adv_ids = sorted(set(graph.advisories) | set(affected_by_adv))
    for aid in all_adv_ids:
        adv = graph.advisories.get(aid) or Advisory(id=aid)
        vulnerabilities.append(_cdx_vulnerability(adv, affected_by_adv.get(aid, [])))

    bom: dict[str, Any] = {
        "bomFormat": "CycloneDX",
        "specVersion": "1.6",
        "serialNumber": serial_number,
        "version": 1,
        "metadata": {
            "timestamp": timestamp,
            "tools": {
                "components": [
                    {
                        "type": "application",
                        "name": "vizz",
                        "version": __version__,
                    }
                ]
            },
            "component": metadata_component,
        },
        "components": components,
        "dependencies": dependencies,
        "vulnerabilities": vulnerabilities,
    }
    return bom


def _spdx_package_id(purl: str) -> str:
    safe = _SPDX_ID_SAFE_RE.sub("-", purl).strip("-")[:56] or "pkg"
    digest = hashlib.sha256(purl.encode("utf-8")).hexdigest()[:10]
    return f"SPDXRef-Package-{safe}-{digest}"


def _spdx_license_expr(licenses: list[str]) -> str:
    cleaned = [lic.strip() for lic in licenses if lic.strip() and lic.strip().upper() != "UNKNOWN"]
    if not cleaned:
        return "NOASSERTION"
    if len(cleaned) == 1:
        return cleaned[0]
    parts: list[str] = []
    for lic in cleaned:
        if " OR " in lic and not _is_outer_parenthesized(lic):
            parts.append(f"({lic})")
        else:
            parts.append(lic)
    return " AND ".join(parts)


def export_spdx(graph: DepsGraph) -> dict[str, Any]:
    """Export a ``vizz.deps/1`` :class:`DepsGraph` as SPDX 2.3 JSON."""
    created = _utc_iso_timestamp(graph.generated_at)
    doc_name = graph.repo_name.strip() or "vizz-dependency-graph"
    slug = _SLUG_SAFE_RE.sub("-", doc_name).strip("-") or "vizz-dependency-graph"
    ns_hash = hashlib.sha256(
        f"{doc_name}|{created}|{'|'.join(sorted(graph.nodes))}".encode()
    ).hexdigest()[:16]
    document_namespace = f"https://spdx.org/spdxdocs/{slug}-{ns_hash}"

    spdx_ids: dict[str, str] = {purl: _spdx_package_id(purl) for purl in sorted(graph.nodes)}

    packages: list[dict[str, Any]] = []
    for purl in sorted(graph.nodes):
        node = graph.nodes[purl]
        license_expr = _spdx_license_expr(node.licenses)
        download_location = _normalize_url(node.source_repo) or "NOASSERTION"
        pkg: dict[str, Any] = {
            "SPDXID": spdx_ids[purl],
            "name": node.name,
            "versionInfo": node.version,
            "downloadLocation": download_location,
            "filesAnalyzed": False,
            "licenseConcluded": license_expr,
            "licenseDeclared": license_expr,
            "copyrightText": "NOASSERTION",
            "externalRefs": [
                {
                    "referenceCategory": "PACKAGE-MANAGER",
                    "referenceType": "purl",
                    "referenceLocator": node.purl,
                }
            ],
        }
        if node.description:
            pkg["description"] = node.description
        packages.append(pkg)

    rel_tuples: set[tuple[str, str, str]] = set()
    described_roots = [r for r in sorted(set(graph.roots)) if r in spdx_ids]
    if not described_roots:
        targets_with_in = {
            edge.target
            for edge in graph.edges
            if edge.source in spdx_ids and edge.target in spdx_ids
        }
        described_roots = [p for p in sorted(spdx_ids) if p not in targets_with_in]

    document_describes: list[str] = []
    for root_purl in described_roots:
        root_spdx_id = spdx_ids[root_purl]
        document_describes.append(root_spdx_id)
        rel_tuples.add(("SPDXRef-DOCUMENT", "DESCRIBES", root_spdx_id))

    for edge in graph.edges:
        src_id = spdx_ids.get(edge.source)
        tgt_id = spdx_ids.get(edge.target)
        if src_id is None or tgt_id is None:
            continue
        if edge.scope == "dev":
            rel_tuples.add((tgt_id, "DEV_DEPENDENCY_OF", src_id))
        elif edge.scope == "build":
            rel_tuples.add((tgt_id, "BUILD_DEPENDENCY_OF", src_id))
        elif edge.scope == "optional":
            rel_tuples.add((tgt_id, "OPTIONAL_DEPENDENCY_OF", src_id))
        else:
            rel_tuples.add((src_id, "DEPENDS_ON", tgt_id))

    relationships = [
        {
            "spdxElementId": elem_id,
            "relationshipType": rel_type,
            "relatedSpdxElement": related_id,
        }
        for elem_id, rel_type, related_id in sorted(rel_tuples)
    ]

    return {
        "spdxVersion": "SPDX-2.3",
        "dataLicense": "CC0-1.0",
        "SPDXID": "SPDXRef-DOCUMENT",
        "name": doc_name,
        "documentNamespace": document_namespace,
        "creationInfo": {
            "created": created,
            "creators": [f"Tool: vizz-{__version__}"],
        },
        "documentDescribes": document_describes,
        "packages": packages,
        "relationships": relationships,
    }


__all__ = [
    "export_cyclonedx",
    "export_spdx",
]
