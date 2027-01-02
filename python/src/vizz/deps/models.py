"""Core data models, PURL canonicalization, and vizz.deps/1 schema serialization."""

from __future__ import annotations

import re
import urllib.parse
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal

SCHEMA_VERSION = "vizz.deps/1"

Ecosystem = Literal["cargo", "pypi", "npm"]
EdgeScope = Literal["runtime", "dev", "build", "optional", "peer"]
SeverityLevel = Literal["CRITICAL", "HIGH", "MODERATE", "LOW", "UNKNOWN"]

VALID_ECOSYSTEMS: tuple[Ecosystem, ...] = ("cargo", "pypi", "npm")
VALID_SCOPES: tuple[EdgeScope, ...] = ("runtime", "dev", "build", "optional", "peer")

SEVERITY_RANK: dict[str, int] = {
    "CRITICAL": 4,
    "HIGH": 3,
    "MODERATE": 2,
    "MEDIUM": 2,
    "LOW": 1,
    "UNKNOWN": 0,
}

_PEP503_RE = re.compile(r"[-_.]+")
_ISO_FRAC_RE = re.compile(
    r"^(?P<head>\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(?P<frac>\d+))?(?P<tz>Z|[+-]\d{2}:\d{2})?$"
)
_SCP_GIT_URL_RE = re.compile(
    r"^[A-Za-z0-9._-]+@(?P<host>[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+):(?P<path>[^/\s][^\s]*)$"
)
_BARE_HOST_PATH_RE = re.compile(r"^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+(?:/[^\s]*)?$")
_SHORTHAND_HOSTS: dict[str, str] = {
    "github:": "github.com",
    "gitlab:": "gitlab.com",
    "bitbucket:": "bitbucket.org",
}


def normalize_http_repo_url(raw: str | None) -> str | None:
    """Normalize a repository/VCS string into a validated ``http://`` or ``https://`` URL.

    Translates standard VCS forms (``git+https://...``, ``git://...``, ``ssh://...``,
    SCP ``git@host:owner/repo.git``, ``github:owner/repo``, and bare ``github.com/owner/repo``)
    into ``https://`` URLs, and rejects non-HTTP(S) schemes such as ``javascript:`` or ``data:``.
    """
    if not raw:
        return None
    cleaned = raw.strip()
    if not cleaned or any(ch.isspace() or ord(ch) < 32 for ch in cleaned):
        return None

    if cleaned.startswith("git+"):
        cleaned = cleaned[4:]
        if not cleaned:
            return None

    lower = cleaned.lower()
    candidate: str | None = None

    for prefix, host in _SHORTHAND_HOSTS.items():
        if lower.startswith(prefix):
            rest = cleaned[len(prefix) :].lstrip("/")
            if rest.endswith(".git"):
                rest = rest[:-4]
            candidate = f"https://{host}/{rest}" if rest else None
            break

    if candidate is None:
        if lower.startswith(("http://", "https://")):
            candidate = cleaned
        elif lower.startswith(("git://", "ssh://")):
            parsed_vcs = urllib.parse.urlsplit(cleaned)
            host = parsed_vcs.hostname
            if not host:
                return None
            path = parsed_vcs.path
            if path.endswith(".git"):
                path = path[:-4]
            candidate = f"https://{host}{path}"
        else:
            scp = _SCP_GIT_URL_RE.match(cleaned)
            if scp is not None:
                path = scp.group("path").lstrip("/")
                if path.endswith(".git"):
                    path = path[:-4]
                candidate = f"https://{scp.group('host')}/{path}"
            elif ":" not in cleaned and _BARE_HOST_PATH_RE.match(cleaned):
                candidate = f"https://{cleaned}"
            else:
                return None

    if not candidate:
        return None
    parsed = urllib.parse.urlsplit(candidate)
    if parsed.scheme.lower() not in ("http", "https") or not parsed.hostname:
        return None
    return candidate


def normalize_pypi_name(name: str) -> str:
    """Canonicalize a Python distribution name according to PEP 503."""
    return _PEP503_RE.sub("-", name.strip()).lower()


def normalize_pkg_name(ecosystem: Ecosystem, name: str) -> str:
    """Return the canonical package name spelling for an ecosystem."""
    cleaned = name.strip()
    if ecosystem == "pypi":
        return normalize_pypi_name(cleaned)
    return cleaned


def make_purl(ecosystem: Ecosystem, name: str, version: str | None = None) -> str:
    """Build a canonical Package URL (PURL) for Rust, Python, or Node packages.

    Scoped npm packages (``@scope/name``) percent-encode the leading ``@`` as
    ``%40`` while keeping the slash separator, matching ``deps.dev`` and PURL specs.
    """
    ver = (version or "").strip() or "local"
    if ecosystem == "pypi":
        norm = normalize_pypi_name(name)
        return f"pkg:pypi/{urllib.parse.quote(norm, safe='')}@{urllib.parse.quote(ver, safe='')}"
    if ecosystem == "npm":
        cleaned = name.strip()
        if cleaned.startswith("@") and "/" in cleaned:
            scope, pkg = cleaned.split("/", 1)
            enc_scope = urllib.parse.quote(scope, safe="")
            enc_pkg = urllib.parse.quote(pkg, safe="")
            return f"pkg:npm/{enc_scope}/{enc_pkg}@{urllib.parse.quote(ver, safe='')}"
        return f"pkg:npm/{urllib.parse.quote(cleaned, safe='')}@{urllib.parse.quote(ver, safe='')}"
    # cargo preserves literal hyphens and underscores
    cleaned = name.strip()
    return f"pkg:cargo/{urllib.parse.quote(cleaned, safe='')}@{urllib.parse.quote(ver, safe='')}"


def parse_purl(purl: str) -> tuple[Ecosystem, str, str]:
    """Parse a canonical ``pkg:<eco>/<name>@<ver>`` PURL into ``(ecosystem, name, version)``."""
    if not purl.startswith("pkg:"):
        raise ValueError(f"Invalid PURL (missing 'pkg:' prefix): {purl!r}")
    body = purl[4:]
    if "/" not in body:
        raise ValueError(f"Invalid PURL (missing ecosystem separator): {purl!r}")
    eco_raw, rest = body.split("/", 1)
    if eco_raw not in ("cargo", "pypi", "npm"):
        raise ValueError(f"Unsupported PURL ecosystem {eco_raw!r}: {purl!r}")
    eco: Ecosystem = eco_raw
    # Split off version on the last '@' after index 0 so scoped npm names stay intact
    # even when unencoded and unversioned (e.g., 'pkg:npm/@scope/name').
    at_idx = rest.rfind("@")
    if at_idx > 0:
        name_part, ver_part = rest[:at_idx], rest[at_idx + 1 :]
        version = urllib.parse.unquote(ver_part)
    else:
        name_part, version = rest, ""
    if eco == "npm" and "/" in name_part:
        scope_enc, pkg_enc = name_part.split("/", 1)
        name = f"{urllib.parse.unquote(scope_enc)}/{urllib.parse.unquote(pkg_enc)}"
    else:
        name = urllib.parse.unquote(name_part)
    if eco == "pypi":
        name = normalize_pypi_name(name)
    return eco, name, version


def normalize_iso_microseconds(ts: str | None) -> str | None:
    """Normalize an ISO-8601 UTC timestamp to exact 6-digit microsecond precision.

    OSV's ``/v1/querybatch`` truncates ``modified`` timestamps to microseconds while
    ``/v1/vulns/<id>`` returns nanoseconds. Normalizing both to ``YYYY-MM-DDTHH:MM:SS.ffffffZ``
    prevents spurious cache invalidations.
    """
    if not ts:
        return None
    raw = ts.strip()
    if not raw:
        return None
    m = _ISO_FRAC_RE.match(raw)
    if m:
        tz = m.group("tz") or "Z"
        if tz in ("Z", "+00:00", "-00:00"):
            frac = (m.group("frac") or "")[:6].ljust(6, "0")
            return f"{m.group('head')}.{frac}Z"
    dt = parse_iso_timestamp(raw)
    if dt is None:
        return raw
    dt_utc = dt.astimezone(UTC)
    return dt_utc.strftime("%Y-%m-%dT%H:%M:%S.%fZ")


def parse_iso_timestamp(ts: str | None) -> datetime | None:
    """Parse an ISO-8601 timestamp (including nanosecond precision and ``Z``) into UTC datetime."""
    if not ts:
        return None
    raw = ts.strip()
    if not raw:
        return None
    # Python 3.12 fromisoformat accepts up to 6 fractional digits reliably; truncate >6 digits.
    m = _ISO_FRAC_RE.match(raw)
    if m:
        frac = (m.group("frac") or "")[:6]
        tz = m.group("tz") or "Z"
        if tz == "Z":
            tz = "+00:00"
        candidate = (
            f"{m.group('head')}.{frac.ljust(6, '0')}{tz}" if frac else f"{m.group('head')}{tz}"
        )
        try:
            return datetime.fromisoformat(candidate).astimezone(UTC)
        except ValueError:
            return None
    try:
        fixed = raw[:-1] + "+00:00" if raw.endswith("Z") else raw
        dt = datetime.fromisoformat(fixed)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=UTC)
        return dt.astimezone(UTC)
    except ValueError:
        return None


def normalize_severity(raw: str | None) -> SeverityLevel:
    """Normalize OSV / CVSS severity labels into the closed five-level vocabulary."""
    if not raw:
        return "UNKNOWN"
    upper = raw.strip().upper()
    if upper in ("CRITICAL", "CRIT"):
        return "CRITICAL"
    if upper == "HIGH":
        return "HIGH"
    if upper in ("MODERATE", "MEDIUM", "MOD"):
        return "MODERATE"
    if upper == "LOW":
        return "LOW"
    return "UNKNOWN"


def cvss_score_to_severity(score: float | None) -> SeverityLevel:
    """Map a CVSS v3/v4 numeric base score (0.0-10.0) to a severity level."""
    if score is None:
        return "UNKNOWN"
    if score >= 9.0:
        return "CRITICAL"
    if score >= 7.0:
        return "HIGH"
    if score >= 4.0:
        return "MODERATE"
    if score > 0.0:
        return "LOW"
    return "UNKNOWN"


@dataclass(slots=True)
class DepEdge:
    """Directed dependency edge between two canonical PURLs."""

    source: str
    target: str
    scope: EdgeScope = "runtime"
    requirement: str | None = None
    condition: str | None = None
    renamed_as: str | None = None
    extra: str | None = None

    def dedup_key(self) -> tuple[str, str, EdgeScope, str, str]:
        return (
            self.source,
            self.target,
            self.scope,
            self.condition or "",
            self.renamed_as or "",
        )

    def to_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {
            "source": self.source,
            "target": self.target,
            "scope": self.scope,
            "requirement": self.requirement,
            "condition": self.condition,
            "renamedAs": self.renamed_as,
        }
        if self.extra is not None:
            out["extra"] = self.extra
        return out


@dataclass(slots=True)
class DepNode:
    """Normalized package node in a ``vizz.deps/1`` dependency graph."""

    purl: str
    ecosystem: Ecosystem
    name: str
    version: str
    latest_version: str | None = None
    is_default: bool | None = None
    is_root: bool = False
    is_workspace: bool = False
    depth: int = -1
    runtime_reachable: bool = False
    scopes: list[EdgeScope] = field(default_factory=list)
    in_degree: int = 0
    out_degree: int = 0
    exclusive_subtree_nodes: int = 0
    exclusive_subtree_bytes: int = 0
    artifact_bytes: int | None = None
    active_platform_bytes: int | None = None
    active_platform: bool = True
    peer_variants: int = 1
    published_at: str | None = None
    release_age_days: float | None = None
    licenses: list[str] = field(default_factory=list)
    yanked: bool = False
    deprecated: bool = False
    deprecated_reason: str | None = None
    proc_macro: bool = False
    custom_build: bool = False
    has_install_script: bool = False
    advisory_ids: list[str] = field(default_factory=list)
    scorecard_score: float | None = None
    stars: int | None = None
    attestations_verified: int = 0
    source_repo: str | None = None
    source_kind: str = "registry"
    lockfiles: list[str] = field(default_factory=list)
    wheel_url: str | None = None
    os_filter: list[str] = field(default_factory=list)
    cpu_filter: list[str] = field(default_factory=list)
    description: str | None = None
    rust_version: str | None = None
    requires_python: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "purl": self.purl,
            "ecosystem": self.ecosystem,
            "name": self.name,
            "version": self.version,
            "latestVersion": self.latest_version,
            "isDefault": self.is_default,
            "isRoot": self.is_root,
            "isWorkspace": self.is_workspace,
            "depth": self.depth,
            "runtimeReachable": self.runtime_reachable,
            "scopes": list(self.scopes),
            "inDegree": self.in_degree,
            "outDegree": self.out_degree,
            "exclusiveSubtreeNodes": self.exclusive_subtree_nodes,
            "exclusiveSubtreeBytes": self.exclusive_subtree_bytes,
            "artifactBytes": self.artifact_bytes,
            "activePlatformBytes": self.active_platform_bytes,
            "activePlatform": self.active_platform,
            "peerVariants": self.peer_variants,
            "publishedAt": self.published_at,
            "releaseAgeDays": self.release_age_days,
            "licenses": list(self.licenses),
            "yanked": self.yanked,
            "deprecated": self.deprecated,
            "deprecatedReason": self.deprecated_reason,
            "procMacro": self.proc_macro,
            "customBuild": self.custom_build,
            "hasInstallScript": self.has_install_script,
            "advisoryIds": list(self.advisory_ids),
            "scorecardScore": self.scorecard_score,
            "stars": self.stars,
            "attestationsVerified": self.attestations_verified,
            "sourceRepo": self.source_repo,
            "sourceKind": self.source_kind,
            "lockfiles": list(self.lockfiles),
            "description": self.description,
            "rustVersion": self.rust_version,
            "requiresPython": self.requires_python,
        }


@dataclass(slots=True)
class Advisory:
    """Normalized OSV / GHSA / RUSTSEC / PYSEC vulnerability record."""

    id: str
    aliases: list[str] = field(default_factory=list)
    summary: str = ""
    severity: SeverityLevel = "UNKNOWN"
    cvss_score: float | None = None
    published: str | None = None
    modified_us: str | None = None
    fixed_versions: list[str] = field(default_factory=list)
    references: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "aliases": list(self.aliases),
            "summary": self.summary,
            "severity": self.severity,
            "cvssScore": self.cvss_score,
            "published": self.published,
            "modifiedUs": self.modified_us,
            "fixedVersions": list(self.fixed_versions),
            "references": list(self.references),
        }


@dataclass(slots=True)
class DepsOptions:
    """Configuration for cross-ecosystem dependency extraction and enrichment."""

    ecosystems: tuple[Ecosystem, ...] = VALID_ECOSYSTEMS
    target_platform: str | None = None
    offline: bool = False
    refresh: bool = False
    refresh_advisories: bool = False
    check_updates: bool = False
    check_yanked: bool = False
    enrich_sizes: bool = False
    include_scorecard: bool = True
    cool_off_days: int = 14
    first_party_exceptions: tuple[str, ...] = ()
    auto_exempt: bool = True
    cache_dir: Path | None = None
    use_cargo_metadata: bool = False


@dataclass(slots=True)
class DepsGraph:
    """Complete normalized cross-ecosystem dependency graph (``vizz.deps/1``)."""

    generated_at: str
    ecosystems: list[Ecosystem] = field(default_factory=list)
    lockfiles: list[str] = field(default_factory=list)
    roots: list[str] = field(default_factory=list)
    nodes: dict[str, DepNode] = field(default_factory=dict)
    edges: list[DepEdge] = field(default_factory=list)
    advisories: dict[str, Advisory] = field(default_factory=dict)
    metrics: dict[str, Any] = field(default_factory=dict)
    repo_name: str = ""
    warnings: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        sorted_nodes = {k: self.nodes[k].to_dict() for k in sorted(self.nodes)}
        sorted_advisories = {k: self.advisories[k].to_dict() for k in sorted(self.advisories)}
        sorted_edges = [
            e.to_dict()
            for e in sorted(
                self.edges,
                key=lambda x: (
                    x.source,
                    x.target,
                    x.scope,
                    x.condition or "",
                    x.renamed_as or "",
                ),
            )
        ]
        out: dict[str, Any] = {
            "schema": SCHEMA_VERSION,
            "generatedAt": self.generated_at,
            "repoName": self.repo_name,
            "ecosystems": sorted(set(self.ecosystems)),
            "lockfiles": sorted(set(self.lockfiles)),
            "roots": sorted(set(self.roots)),
            "nodes": sorted_nodes,
            "edges": sorted_edges,
            "advisories": sorted_advisories,
            "metrics": self.metrics,
        }
        if self.warnings:
            out["warnings"] = list(self.warnings)
        return out


__all__ = [
    "SCHEMA_VERSION",
    "SEVERITY_RANK",
    "VALID_ECOSYSTEMS",
    "VALID_SCOPES",
    "Advisory",
    "DepEdge",
    "DepNode",
    "DepsGraph",
    "DepsOptions",
    "Ecosystem",
    "EdgeScope",
    "SeverityLevel",
    "cvss_score_to_severity",
    "make_purl",
    "normalize_http_repo_url",
    "normalize_iso_microseconds",
    "normalize_pkg_name",
    "normalize_pypi_name",
    "normalize_severity",
    "parse_iso_timestamp",
    "parse_purl",
]
