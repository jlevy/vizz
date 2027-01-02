"""Node.js (``pnpm``, ``npm``, ``bun``, and ``yarn``) dependency extractors.

- ``parse_pnpm_lock``: Supports ``pnpm-lock.yaml`` v6, v9, and v10 multi-document
  (``---``) streams via :mod:`vizz.deps.yaml_subset`, handling nested peer
  parentheses, aliased dependencies (``npm:@scope/real@ver``), workspace
  ``link:`` dereferencing, ``packages:`` metadata, ``snapshots:`` transitive
  edges, peer-variant counts, and ``os``/``cpu`` active-platform filtering.
- ``parse_package_lock``: Supports ``package-lock.json`` v2 and v3 via stdlib
  ``json``, reconstructing the exact logical DAG via upward ``node_modules/``
  hoisting walks, workspace ``link: true`` dereferencing, npm aliases,
  ``license``, ``hasInstallScript``, ``deprecated``, and ``os``/``cpu`` filtering.
- ``parse_bun_lock``: Supports Bun >= 1.2 JSONC ``bun.lock`` via quote-aware
  :func:`strip_jsonc`, resolving workspace importers, 4-element package tuples,
  nested scoped hoisting keys, exact edge scopes, and ``os``/``cpu`` filtering.
- ``parse_yarn_lock``: Auto-detects Yarn v1 Classic and Yarn Berry (v2-v4 YAML),
  cross-referencing sibling and workspace ``package.json`` manifests to recover
  exact ``runtime``/``dev``/``optional``/``peer`` scopes, ``@workspace:`` roots,
  ``peerDependencies``, and ``dependenciesMeta``.
- ``read_pnpm_cool_off_exemptions``: Discovers ``minimumReleaseAgeExclude``
  cool-off exemptions from ``pnpm-workspace.yaml`` files under a repository.
"""

from __future__ import annotations

import json
import platform
import posixpath
import re
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any, cast

from vizz.deps.models import DepEdge, DepNode, EdgeScope, make_purl
from vizz.deps.walk import (
    DEFAULT_SKIP_DIRS,
    MAX_LOCKFILE_BYTES,
    read_contained_text,
    safe_contained_path,
    walk_non_ignored_repo,
)
from vizz.deps.yaml_subset import parse_yaml_documents, parse_yaml_mapping

_BERRY_METADATA_RE = re.compile(r"^__metadata\s*:", re.MULTILINE)
_BERRY_PROTO_RE = re.compile(r"^[A-Za-z][A-Za-z0-9+.-]*$")
_BERRY_COND_OS_RE = re.compile(
    r"(?P<bang>!)?\s*\(?\s*\bos\s*(?P<op>!?=)\s*(?P<val>!?[A-Za-z0-9_-]+)"
)
_BERRY_COND_CPU_RE = re.compile(
    r"(?P<bang>!)?\s*\(?\s*\bcpu\s*(?P<op>!?=)\s*(?P<val>!?[A-Za-z0-9_-]+)"
)


def _extract_berry_condition_filters(cond_str: str, pattern: re.Pattern[str]) -> list[str]:
    """Extract positive or negated (``!<val>``) platform filters from Yarn Berry ``conditions``."""
    out: list[str] = []
    for m in pattern.finditer(cond_str):
        raw_val = m.group("val")
        neg = bool(m.group("bang")) or m.group("op") == "!=" or raw_val.startswith("!")
        clean_val = raw_val.lstrip("!")
        if not clean_val:
            continue
        out.append(f"!{clean_val}" if neg else clean_val)
    return out


def _is_safe_workspace_glob(pattern: str) -> bool:
    """Reject NUL bytes, absolute paths, drive-prefixed paths, and ``..`` segments before globbing."""
    if "\x00" in pattern:
        return False
    if pattern.startswith(("/", "\\")) or Path(pattern).is_absolute():
        return False
    if len(pattern) >= 2 and pattern[1] == ":" and pattern[0].isalpha():
        return False
    return ".." not in pattern.replace("\\", "/").split("/")


def _as_dict(val: Any) -> dict[str, Any]:
    return cast(dict[str, Any], val) if isinstance(val, dict) else {}


def _as_list(val: Any) -> list[Any]:
    return cast(list[Any], val) if isinstance(val, list) else []


def _rel_lockfile(lock_path: Path, repo_root: Path) -> str:
    try:
        return lock_path.resolve().relative_to(repo_root.resolve()).as_posix()
    except ValueError:
        return lock_path.name


def _resolve_node_platform(target_platform: str | None) -> tuple[str, str]:
    """Normalize a target platform string (or host) to Node ``(os, cpu)`` values."""
    if target_platform:
        low = target_platform.strip().lower()
        if any(tok in low for tok in ("darwin", "macos", "macosx")):
            node_os = "darwin"
        elif any(tok in low for tok in ("win32", "win64", "win_", "windows", "msvc")):
            node_os = "win32"
        elif "freebsd" in low:
            node_os = "freebsd"
        elif "openbsd" in low:
            node_os = "openbsd"
        elif "aix" in low:
            node_os = "aix"
        else:
            node_os = "linux"

        if any(tok in low for tok in ("arm64", "aarch64")):
            node_cpu = "arm64"
        elif any(tok in low for tok in ("x86_64", "amd64", "x64")):
            node_cpu = "x64"
        elif any(tok in low for tok in ("ia32", "i686", "x86")):
            node_cpu = "ia32"
        elif "ppc64" in low:
            node_cpu = "ppc64"
        elif "s390x" in low:
            node_cpu = "s390x"
        elif "riscv64" in low:
            node_cpu = "riscv64"
        else:
            node_cpu = "arm64" if node_os == "darwin" else "x64"
        return node_os, node_cpu

    plat = sys.platform.lower()
    mach = platform.machine().lower()
    if plat == "darwin":
        node_os = "darwin"
    elif plat.startswith("win"):
        node_os = "win32"
    elif plat.startswith("freebsd"):
        node_os = "freebsd"
    else:
        node_os = "linux"

    if mach in ("arm64", "aarch64"):
        node_cpu = "arm64"
    elif mach in ("x86_64", "amd64", "x64"):
        node_cpu = "x64"
    elif mach in ("i386", "i686", "x86"):
        node_cpu = "ia32"
    else:
        node_cpu = mach or "x64"
    return node_os, node_cpu


def _matches_node_filter(values: list[str], actual: str) -> bool:
    """Evaluate npm/pnpm ``os`` or ``cpu`` allow/deny array against ``actual``."""
    if not values:
        return True
    positives = [v for v in values if not v.startswith("!")]
    negatives = [v[1:] for v in values if v.startswith("!")]
    if actual in negatives:
        return False
    return not (positives and actual not in positives)


def _as_str_list(val: Any) -> list[str]:
    if isinstance(val, list):
        return [str(x).strip() for x in _as_list(val) if isinstance(x, str) and x.strip()]
    if isinstance(val, str) and val.strip():
        return [val.strip()]
    return []


def _read_package_json(pkg_dir: Path, *, boundary: Path) -> dict[str, Any]:
    pj = safe_contained_path(pkg_dir, "package.json", boundary=boundary)
    if pj is None:
        return {}
    raw = read_contained_text(pj, boundary=boundary, max_bytes=MAX_LOCKFILE_BYTES)
    if raw is None:
        return {}
    try:
        loaded = json.loads(raw)
        return _as_dict(loaded)
    except (json.JSONDecodeError, RecursionError):
        return {}


def _read_contained_workspace_package_json(
    lock_dir: Path,
    raw_rel: str,
    *,
    repo_root: Path,
    rel_lock: str,
    warnings: list[str],
    label: str,
) -> dict[str, Any]:
    """Read a workspace ``package.json`` only when both dir and manifest resolve inside ``repo_root``."""
    resolved_repo = repo_root.resolve()
    if raw_rel in ("", "."):
        pj_dir = safe_contained_path(lock_dir, ".", boundary=repo_root)
    else:
        pj_dir = safe_contained_path(lock_dir, raw_rel, boundary=lock_dir)
        if pj_dir is not None and not pj_dir.is_relative_to(resolved_repo):
            pj_dir = None
    if pj_dir is None:
        warnings.append(
            f"Skipping {label} workspace path {raw_rel!r} in {rel_lock}: escapes repository root"
        )
        return {}
    raw_pj_candidate = pj_dir / "package.json"
    safe_pj = safe_contained_path(pj_dir, "package.json", boundary=repo_root)
    if safe_pj is None:
        if raw_pj_candidate.exists() or raw_pj_candidate.is_symlink():
            warnings.append(
                f"Skipping {label} workspace package.json for {raw_rel!r} in {rel_lock}: "
                "symlink escapes repository root"
            )
        return {}
    return _read_package_json(pj_dir, boundary=repo_root)


def _classify_pnpm_source(meta: dict[str, Any], version: str) -> str:
    """Classify pnpm package ``source_kind`` from ``resolution`` metadata and version string."""
    res = _as_dict(meta.get("resolution"))
    res_type = str(res.get("type") or "").strip().lower()
    if res_type == "git" or "commit" in res or "repo" in res:
        return "git"
    if res_type == "directory" or "directory" in res:
        return "path"
    tarball = res.get("tarball")
    if isinstance(tarball, str) and tarball.strip():
        return "url"
    if version.startswith(("http://", "https://", "git+", "git://", "ssh://", "github:")):
        return "url"
    if version.startswith(("file:", "link:")):
        return "path"
    return "registry"


def _extract_repo_url(raw_repo: Any) -> str | None:
    if isinstance(raw_repo, str) and raw_repo.strip():
        return raw_repo.strip()
    repo_dict = _as_dict(raw_repo)
    url_val = repo_dict.get("url")
    if isinstance(url_val, str):
        url = url_val.strip()
        if url.startswith("git+"):
            url = url[4:]
        return url or None
    return None


def split_pnpm_snapshot_key(key: str) -> tuple[str, str, str]:
    """Split a pnpm v6/v9/v10 package or snapshot key into ``(name, version, peer_suffix)``.

    Splits strictly at the FIRST ``(`` so arbitrarily nested peer parentheses
    such as ``pkg@1.0.0(a@2.0.0(b@3.0.0))(c@4.0.0)`` stay intact.
    """
    s = key.strip()
    if s.startswith("npm:"):
        s = s[4:]
    s = s.lstrip("/")
    paren_idx = s.find("(")
    if paren_idx != -1:
        base = s[:paren_idx]
        peer_suffix = s[paren_idx:]
    else:
        base = s
        peer_suffix = ""
    search_start = 1 if base.startswith("@") else 0
    at_idx = base.find("@", search_start)
    if at_idx == -1:
        return base, "", peer_suffix
    return base[:at_idx], base[at_idx + 1 :], peer_suffix


def resolve_pnpm_dep_target(dep_name: str, dep_val: str) -> tuple[str | None, str, str | None]:
    """Resolve a pnpm dependency value into ``(target_key, target_kind, renamed_as)``.

    Handles normal versions (``5.8.3``), peer-qualified versions
    (``9.39.4(jiti@2.6.1)``), aliased dependencies (``npm:@scope/real@1.2.3`` or
    ``@scope/real@1.2.3(peer@1.0.0)``), workspace ``link:`` paths, and ``file:``.
    """
    v = dep_val.strip()
    if not v:
        return None, "empty", None
    if v.startswith("link:"):
        return v[len("link:") :], "workspace_link", None
    if v.startswith("file:"):
        return v, "file", None
    if v.startswith("npm:"):
        v = v[4:]
    v_clean = v.lstrip("/")
    paren_idx = v_clean.find("(")
    prefix = v_clean[:paren_idx] if paren_idx != -1 else v_clean
    search_start = 1 if prefix.startswith("@") else 0
    at_idx = prefix.find("@", search_start)
    if at_idx != -1:
        real_name = prefix[:at_idx]
        renamed = dep_name if real_name != dep_name else None
        return v_clean, "registry_alias", renamed
    return f"{dep_name}@{v_clean}", "registry", None


def _select_pnpm_lock_doc(docs: list[Any]) -> dict[str, Any]:
    """Select the project lockfile document from a single- or multi-doc YAML stream."""
    dict_docs: list[dict[str, Any]] = [cast(dict[str, Any], d) for d in docs if isinstance(d, dict)]
    if not dict_docs:
        return {}
    for doc in reversed(dict_docs):
        if "importers" in doc or any(
            k in doc for k in ("dependencies", "devDependencies", "optionalDependencies")
        ):
            return doc
    for doc in reversed(dict_docs):
        if "packages" in doc or "snapshots" in doc:
            return doc
    return dict_docs[-1]


def parse_pnpm_lock(
    lock_path: Path,
    *,
    repo_root: Path,
    target_platform: str | None = None,
) -> tuple[list[str], dict[str, DepNode], list[DepEdge], list[str]]:
    """Parse ``pnpm-lock.yaml`` (v6, v9, or v10 multi-document) into a normalized graph."""
    warnings: list[str] = []
    rel_lock = _rel_lockfile(lock_path, repo_root)
    target_os, target_cpu = _resolve_node_platform(target_platform)

    text = read_contained_text(lock_path, boundary=repo_root)
    if text is None:
        raise ValueError(
            f"Refusing to read pnpm-lock.yaml at {rel_lock}: outside repository boundary, "
            f"unreadable, or exceeds {MAX_LOCKFILE_BYTES} bytes"
        )
    docs = parse_yaml_documents(text)
    doc = _select_pnpm_lock_doc(docs)
    if not doc:
        warnings.append(f"Empty or unparseable pnpm-lock.yaml at {rel_lock}")
        return [], {}, [], warnings

    lock_ver = str(doc.get("lockfileVersion", "unknown"))

    importers = _as_dict(doc.get("importers"))
    if not importers and any(
        k in doc
        for k in ("dependencies", "devDependencies", "optionalDependencies", "peerDependencies")
    ):
        importers = {
            ".": {
                "dependencies": _as_dict(doc.get("dependencies")),
                "devDependencies": _as_dict(doc.get("devDependencies")),
                "optionalDependencies": _as_dict(doc.get("optionalDependencies")),
                "peerDependencies": _as_dict(doc.get("peerDependencies")),
            }
        }

    packages_raw = _as_dict(doc.get("packages"))
    snapshots = _as_dict(doc.get("snapshots"))

    is_v6 = not snapshots and lock_ver.startswith("6")
    pkg_meta_map: dict[str, dict[str, Any]] = {}
    if is_v6:
        snapshots = {
            k.lstrip("/"): cast(dict[str, Any], v)
            for k, v in packages_raw.items()
            if isinstance(v, dict)
        }
        for k, v in packages_raw.items():
            if not isinstance(v, dict):
                continue
            pname, pver, _ = split_pnpm_snapshot_key(k)
            if pname and pver:
                pkg_meta_map.setdefault(f"{pname}@{pver}", cast(dict[str, Any], v))
    else:
        for k, v in packages_raw.items():
            if not isinstance(v, dict):
                continue
            pname, pver, _ = split_pnpm_snapshot_key(k)
            if pname and pver:
                pkg_meta_map[f"{pname}@{pver}"] = cast(dict[str, Any], v)

    nv_peer_variants: dict[tuple[str, str], set[str]] = defaultdict(set)
    for snap_key in snapshots:
        sname, sver, suffix = split_pnpm_snapshot_key(snap_key)
        if sname and sver:
            nv_peer_variants[(sname, sver)].add(suffix)

    nodes: dict[str, DepNode] = {}
    roots: list[str] = []
    importer_purl_by_path: dict[str, str] = {}

    for imp_path_raw in importers:
        raw_imp_str = str(imp_path_raw)
        imp_path = posixpath.normpath(raw_imp_str)
        pj_dir = (
            safe_contained_path(lock_path.parent, ".", boundary=repo_root)
            if imp_path == "."
            else safe_contained_path(lock_path.parent, raw_imp_str, boundary=repo_root)
        )
        pj = _read_package_json(pj_dir, boundary=repo_root) if pj_dir is not None else {}
        imp_name = (
            str(pj["name"]).strip()
            if isinstance(pj.get("name"), str) and pj["name"].strip()
            else (
                lock_path.parent.name or repo_root.name or "root" if imp_path == "." else imp_path
            )
        )
        imp_ver = (
            str(pj["version"]).strip()
            if isinstance(pj.get("version"), str) and pj["version"].strip()
            else "local"
        )
        root_purl = make_purl("npm", imp_name, imp_ver)
        importer_purl_by_path[imp_path] = root_purl
        if root_purl not in roots:
            roots.append(root_purl)
        lic_val = pj.get("license")
        licenses = [str(lic_val).strip()] if isinstance(lic_val, str) and lic_val.strip() else []
        desc_val = pj.get("description")
        description = (
            str(desc_val).strip() if isinstance(desc_val, str) and desc_val.strip() else None
        )
        if root_purl not in nodes:
            nodes[root_purl] = DepNode(
                purl=root_purl,
                ecosystem="npm",
                name=imp_name,
                version=imp_ver,
                is_root=True,
                is_workspace=True,
                licenses=licenses,
                source_repo=_extract_repo_url(pj.get("repository")),
                source_kind="workspace",
                lockfiles=[rel_lock],
                description=description,
            )

    def ensure_external_node(name: str, version: str) -> str:
        purl = make_purl("npm", name, version)
        if purl in nodes:
            return purl
        meta = pkg_meta_map.get(f"{name}@{version}") or {}
        os_filter = _as_str_list(meta.get("os"))
        cpu_filter = _as_str_list(meta.get("cpu"))
        active = _matches_node_filter(os_filter, target_os) and _matches_node_filter(
            cpu_filter, target_cpu
        )
        dep_raw = meta.get("deprecated")
        deprecated = bool(dep_raw)
        deprecated_reason = (
            str(dep_raw).strip() if isinstance(dep_raw, str) and dep_raw.strip() else None
        )
        variants = max(1, len(nv_peer_variants.get((name, version), {""})))
        nodes[purl] = DepNode(
            purl=purl,
            ecosystem="npm",
            name=name,
            version=version,
            active_platform=active,
            peer_variants=variants,
            deprecated=deprecated,
            deprecated_reason=deprecated_reason,
            source_kind=_classify_pnpm_source(meta, version),
            lockfiles=[rel_lock],
            os_filter=os_filter,
            cpu_filter=cpu_filter,
        )
        return purl

    for nv_key in pkg_meta_map:
        pname, pver, _ = split_pnpm_snapshot_key(nv_key)
        if pname and pver:
            ensure_external_node(pname, pver)
    for snap_key in snapshots:
        sname, sver, _ = split_pnpm_snapshot_key(snap_key)
        if sname and sver:
            ensure_external_node(sname, sver)

    edges_by_key: dict[tuple[str, str, EdgeScope, str, str], DepEdge] = {}

    def add_edge(edge: DepEdge) -> None:
        key = edge.dedup_key()
        prev = edges_by_key.get(key)
        if prev is None:
            edges_by_key[key] = edge
        elif prev.requirement is None and edge.requirement is not None:
            prev.requirement = edge.requirement

    importer_sections: tuple[tuple[str, EdgeScope], ...] = (
        ("dependencies", "runtime"),
        ("optionalDependencies", "optional"),
        ("devDependencies", "dev"),
        ("peerDependencies", "peer"),
    )
    for imp_path_raw, imp_data_raw in importers.items():
        imp_data = _as_dict(imp_data_raw)
        if not imp_data:
            continue
        imp_path = posixpath.normpath(str(imp_path_raw))
        src_purl = importer_purl_by_path[imp_path]
        for sec_name, scope in importer_sections:
            sec_deps = _as_dict(imp_data.get(sec_name))
            for dep_name, entry in sec_deps.items():
                if isinstance(entry, dict):
                    entry_dict = cast(dict[str, Any], entry)
                    ver_raw = entry_dict.get("version")
                    spec_raw = entry_dict.get("specifier")
                else:
                    ver_raw = entry
                    spec_raw = None
                if ver_raw is None:
                    continue
                req = str(spec_raw) if spec_raw is not None and str(spec_raw) else None
                target, tkind, renamed = resolve_pnpm_dep_target(dep_name, str(ver_raw))
                if not target:
                    continue
                if tkind == "workspace_link":
                    linked_path = posixpath.normpath(posixpath.join(imp_path, target))
                    tgt_purl = importer_purl_by_path.get(linked_path)
                    if tgt_purl is not None:
                        tgt_node = nodes[tgt_purl]
                        ws_rename = dep_name if tgt_node.name != dep_name else None
                        add_edge(
                            DepEdge(
                                source=src_purl,
                                target=tgt_purl,
                                scope=scope,
                                requirement=req,
                                renamed_as=ws_rename,
                            )
                        )
                    continue
                if tkind == "file":
                    continue
                t_name, t_ver, _ = split_pnpm_snapshot_key(target)
                if not t_name or not t_ver:
                    continue
                tgt_purl = ensure_external_node(t_name, t_ver)
                add_edge(
                    DepEdge(
                        source=src_purl,
                        target=tgt_purl,
                        scope=scope,
                        requirement=req,
                        renamed_as=renamed,
                    )
                )

    for snap_key, snap_val_raw in snapshots.items():
        snap_val = _as_dict(snap_val_raw)
        if not snap_val:
            continue
        s_name, s_ver, _ = split_pnpm_snapshot_key(snap_key)
        if not s_name or not s_ver:
            continue
        src_purl = ensure_external_node(s_name, s_ver)
        pkg_meta = pkg_meta_map.get(f"{s_name}@{s_ver}") or {}
        peer_deps = _as_dict(pkg_meta.get("peerDependencies"))

        for dep_group, is_opt_group in (("dependencies", False), ("optionalDependencies", True)):
            group_map = _as_dict(snap_val.get(dep_group))
            for dep_name, dep_val in group_map.items():
                target, tkind, renamed = resolve_pnpm_dep_target(dep_name, str(dep_val))
                if not target or tkind == "file":
                    continue
                if tkind == "workspace_link":
                    linked_path = posixpath.normpath(target)
                    tgt_purl = importer_purl_by_path.get(linked_path)
                    if tgt_purl is not None:
                        add_edge(
                            DepEdge(
                                source=src_purl,
                                target=tgt_purl,
                                scope="optional" if is_opt_group else "runtime",
                            )
                        )
                    continue
                t_name, t_ver, _ = split_pnpm_snapshot_key(target)
                if not t_name or not t_ver:
                    continue
                tgt_purl = ensure_external_node(t_name, t_ver)
                if dep_name in peer_deps:
                    edge_scope: EdgeScope = "peer"
                    req_val = peer_deps.get(dep_name)
                    edge_req = str(req_val) if isinstance(req_val, str) and req_val else None
                elif is_opt_group:
                    edge_scope = "optional"
                    edge_req = None
                else:
                    edge_scope = "runtime"
                    edge_req = None
                add_edge(
                    DepEdge(
                        source=src_purl,
                        target=tgt_purl,
                        scope=edge_scope,
                        requirement=edge_req,
                        renamed_as=renamed,
                    )
                )

    return sorted(set(roots)), nodes, list(edges_by_key.values()), warnings


def _extract_pkg_name_from_npm_path(
    pkg_path: str, entry: dict[str, Any], fallback_root: str
) -> str:
    if pkg_path == "":
        raw = entry.get("name")
        return str(raw).strip() if isinstance(raw, str) and raw.strip() else fallback_root
    raw_name = entry.get("name")
    if isinstance(raw_name, str) and raw_name.strip():
        return raw_name.strip()
    marker = "node_modules/"
    idx = pkg_path.rfind(marker)
    if idx != -1:
        return pkg_path[idx + len(marker) :]
    return pkg_path


def _resolve_hoisted_npm_dep(
    src_path: str,
    dep_name: str,
    packages: dict[str, dict[str, Any]],
) -> str | None:
    """Reconstruct exact logical dependency target via Node's upward ``node_modules/`` walk."""
    cur = src_path
    while True:
        cand = f"{cur}/node_modules/{dep_name}" if cur else f"node_modules/{dep_name}"
        if cand in packages:
            entry = packages[cand]
            if entry.get("link") and isinstance(entry.get("resolved"), str):
                target = str(entry["resolved"])
                if target in packages:
                    return target
            return cand
        if not cur:
            return None
        nm_idx = cur.rfind("/node_modules/")
        if nm_idx != -1:
            cur = cur[:nm_idx]
        elif cur.startswith("node_modules/"):
            cur = ""
        else:
            parent = posixpath.dirname(cur)
            cur = "" if parent in (".", "/") else parent


def parse_package_lock(
    lock_path: Path,
    *,
    repo_root: Path,
    target_platform: str | None = None,
) -> tuple[list[str], dict[str, DepNode], list[DepEdge], list[str]]:
    """Parse ``package-lock.json`` (v2 or v3) via upward ``node_modules/`` hoisting walk."""
    warnings: list[str] = []
    rel_lock = _rel_lockfile(lock_path, repo_root)
    target_os, target_cpu = _resolve_node_platform(target_platform)

    raw_text = read_contained_text(lock_path, boundary=repo_root)
    if raw_text is None:
        raise ValueError(
            f"Refusing to read package-lock.json at {rel_lock}: outside repository boundary, "
            f"unreadable, or exceeds {MAX_LOCKFILE_BYTES} bytes"
        )
    loaded = json.loads(raw_text)
    if not isinstance(loaded, dict):
        warnings.append(f"Invalid package-lock.json object at {rel_lock}")
        return [], {}, [], warnings
    data = cast(dict[str, Any], loaded)

    lock_ver = data.get("lockfileVersion")
    raw_packages = data.get("packages")
    if not isinstance(raw_packages, dict):
        warnings.append(
            f"package-lock.json v{lock_ver} at {rel_lock} has no 'packages' map (v2/v3 required)"
        )
        return [], {}, [], warnings

    packages: dict[str, dict[str, Any]] = {
        str(k): cast(dict[str, Any], v)
        for k, v in cast(dict[str, Any], raw_packages).items()
        if isinstance(v, dict)
    }

    root_name_raw = data.get("name")
    fallback_root = (
        root_name_raw.strip()
        if isinstance(root_name_raw, str) and root_name_raw.strip()
        else (lock_path.parent.name or repo_root.name or "root")
    )
    root_ver_raw = data.get("version")
    fallback_root_ver = (
        root_ver_raw.strip() if isinstance(root_ver_raw, str) and root_ver_raw.strip() else "local"
    )

    importer_paths: set[str] = {
        k
        for k, v in packages.items()
        if k == "" or ("node_modules" not in k.split("/") and not v.get("link"))
    }

    nodes: dict[str, DepNode] = {}
    roots: list[str] = []
    path_to_purl: dict[str, str] = {}

    for pkg_path, entry in packages.items():
        if entry.get("link"):
            continue
        is_importer = pkg_path in importer_paths
        name = _extract_pkg_name_from_npm_path(pkg_path, entry, fallback_root)
        ver_raw = entry.get("version")
        if isinstance(ver_raw, str) and ver_raw.strip():
            version = ver_raw.strip()
        elif pkg_path == "":
            version = fallback_root_ver
        else:
            version = "local"

        purl = make_purl("npm", name, version)
        path_to_purl[pkg_path] = purl
        if is_importer and purl not in roots:
            roots.append(purl)

        lic_raw = entry.get("license")
        licenses = [str(lic_raw).strip()] if isinstance(lic_raw, str) and lic_raw.strip() else []
        os_filter = _as_str_list(entry.get("os"))
        cpu_filter = _as_str_list(entry.get("cpu"))
        active = _matches_node_filter(os_filter, target_os) and _matches_node_filter(
            cpu_filter, target_cpu
        )
        has_install = bool(entry.get("hasInstallScript", False))
        dep_raw = entry.get("deprecated")
        deprecated = bool(dep_raw)
        deprecated_reason = (
            str(dep_raw).strip() if isinstance(dep_raw, str) and dep_raw.strip() else None
        )
        resolved_url = entry.get("resolved")
        if is_importer:
            source_kind = "workspace"
        elif isinstance(resolved_url, str) and resolved_url.startswith("git+"):
            source_kind = "git"
        elif isinstance(resolved_url, str) and resolved_url.startswith("file:"):
            source_kind = "path"
        else:
            source_kind = "registry"

        existing = nodes.get(purl)
        if existing is None:
            nodes[purl] = DepNode(
                purl=purl,
                ecosystem="npm",
                name=name,
                version=version,
                is_root=is_importer,
                is_workspace=is_importer,
                active_platform=True if is_importer else active,
                licenses=licenses,
                deprecated=deprecated,
                deprecated_reason=deprecated_reason,
                has_install_script=has_install,
                source_kind=source_kind,
                lockfiles=[rel_lock],
                os_filter=os_filter,
                cpu_filter=cpu_filter,
            )
        else:
            existing.is_root = existing.is_root or is_importer
            existing.is_workspace = existing.is_workspace or is_importer
            existing.has_install_script = existing.has_install_script or has_install
            existing.deprecated = existing.deprecated or deprecated
            if not existing.deprecated_reason and deprecated_reason:
                existing.deprecated_reason = deprecated_reason
            if not existing.licenses and licenses:
                existing.licenses = licenses
            existing.active_platform = existing.active_platform or active

    edges_by_key: dict[tuple[str, str, EdgeScope, str, str], DepEdge] = {}

    def add_edge(edge: DepEdge) -> None:
        key = edge.dedup_key()
        prev = edges_by_key.get(key)
        if prev is None:
            edges_by_key[key] = edge
        elif prev.requirement is None and edge.requirement is not None:
            prev.requirement = edge.requirement

    for src_path, entry in packages.items():
        if entry.get("link"):
            continue
        src_purl = path_to_purl.get(src_path)
        if not src_purl:
            continue
        is_importer = src_path in importer_paths
        sections: list[tuple[str, EdgeScope]] = [
            ("dependencies", "runtime"),
            ("optionalDependencies", "optional"),
            ("peerDependencies", "peer"),
        ]
        if is_importer:
            sections.append(("devDependencies", "dev"))

        for sec_name, scope in sections:
            deps = _as_dict(entry.get(sec_name))
            for dep_name, req_raw in deps.items():
                target_path = _resolve_hoisted_npm_dep(src_path, dep_name, packages)
                if target_path is None:
                    continue
                tgt_purl = path_to_purl.get(target_path)
                if not tgt_purl:
                    continue
                tgt_node = nodes[tgt_purl]
                renamed_as = dep_name if tgt_node.name != dep_name else None
                req = str(req_raw) if isinstance(req_raw, str) and req_raw else None
                add_edge(
                    DepEdge(
                        source=src_purl,
                        target=tgt_purl,
                        scope=scope,
                        requirement=req,
                        renamed_as=renamed_as,
                    )
                )

    return sorted(set(roots)), nodes, list(edges_by_key.values()), warnings


def strip_jsonc(text: str) -> str:
    """Strip ``//`` and ``/* ... */`` comments and trailing commas from JSONC text.

    Quote-aware so URLs (``"https://..."``), glob patterns (``"src/*/*.ts"``),
    escaped quotes (``\\"``), and commas inside JSON string literals remain
    completely intact.
    """
    if text.startswith("\ufeff"):
        text = text[1:]

    # Pass 1: strip line and block comments outside double-quoted JSON strings.
    no_comments: list[str] = []
    i = 0
    n = len(text)
    in_string = False
    while i < n:
        ch = text[i]
        if in_string:
            no_comments.append(ch)
            if ch == "\\" and i + 1 < n:
                no_comments.append(text[i + 1])
                i += 2
                continue
            if ch == '"':
                in_string = False
            i += 1
            continue

        if ch == '"':
            in_string = True
            no_comments.append(ch)
            i += 1
        elif ch == "/" and i + 1 < n and text[i + 1] == "/":
            i += 2
            while i < n and text[i] not in ("\n", "\r"):
                i += 1
        elif ch == "/" and i + 1 < n and text[i + 1] == "*":
            i += 2
            had_newline = False
            while i < n:
                if text[i] == "*" and i + 1 < n and text[i + 1] == "/":
                    i += 2
                    break
                if text[i] == "\n":
                    no_comments.append("\n")
                    had_newline = True
                i += 1
            if not had_newline:
                no_comments.append(" ")
        else:
            no_comments.append(ch)
            i += 1

    cleaned = "".join(no_comments)

    # Pass 2: strip trailing commas before '}' or ']' outside JSON strings.
    out: list[str] = []
    j = 0
    m = len(cleaned)
    in_string = False
    while j < m:
        ch = cleaned[j]
        if in_string:
            out.append(ch)
            if ch == "\\" and j + 1 < m:
                out.append(cleaned[j + 1])
                j += 2
                continue
            if ch == '"':
                in_string = False
            j += 1
            continue

        if ch == '"':
            in_string = True
            out.append(ch)
            j += 1
        elif ch == ",":
            k = j + 1
            while k < m and cleaned[k] in (" ", "\t", "\r", "\n"):
                k += 1
            if k < m and cleaned[k] in ("}", "]"):
                j += 1
                continue
            out.append(ch)
            j += 1
        else:
            out.append(ch)
            j += 1

    return "".join(out)


def _split_bun_pkg_key(key: str) -> list[str]:
    """Split a Bun ``packages`` hoisting key into scope-aware package segments."""
    parts = key.split("/")
    segments: list[str] = []
    i = 0
    while i < len(parts):
        if parts[i].startswith("@") and i + 1 < len(parts):
            segments.append(f"{parts[i]}/{parts[i + 1]}")
            i += 2
        else:
            segments.append(parts[i])
            i += 1
    return segments


def _parse_bun_identifier(ident: str) -> tuple[str, str, str]:
    """Parse a Bun tuple identifier ``name@ver`` into ``(name, version_or_ref, source_kind)``."""
    s = ident.strip()
    search_start = 1 if s.startswith("@") else 0
    at_idx = s.find("@", search_start)
    if at_idx == -1:
        return s, "local", "registry"
    name = s[:at_idx]
    ver_spec = s[at_idx + 1 :]

    if ver_spec.startswith("npm:"):
        inner = ver_spec[4:]
        inner_start = 1 if inner.startswith("@") else 0
        inner_at = inner.find("@", inner_start)
        if inner_at != -1:
            return inner[:inner_at], inner[inner_at + 1 :] or "local", "registry"
        return inner or name, "local", "registry"

    if ver_spec.startswith(("workspace:", "root:")):
        return name, ver_spec, "workspace"
    if ver_spec.startswith(("git+", "github:", "gitlab:", "bitbucket:", "git://")):
        return name, ver_spec, "git"
    if ver_spec.startswith(("file:", "link:")):
        return name, ver_spec, "path"
    if ver_spec.startswith(("http://", "https://")):
        return name, ver_spec, "url"
    return name, ver_spec or "local", "registry"


def _resolve_bun_dep_key(
    src_segments: list[str],
    dep_name: str,
    packages: dict[str, list[Any]],
) -> str | None:
    """Resolve ``dep_name`` from ``src_segments`` via upward hoisting in Bun's ``packages`` map."""
    prefix = list(src_segments)
    while True:
        cand = "/".join([*prefix, dep_name]) if prefix else dep_name
        if cand in packages:
            return cand
        if not prefix:
            return None
        prefix.pop()


def parse_bun_lock(
    lock_path: Path,
    *,
    repo_root: Path,
    target_platform: str | None = None,
) -> tuple[list[str], dict[str, DepNode], list[DepEdge], list[str]]:
    """Parse Bun >= 1.2 JSONC ``bun.lock`` into a normalized dependency graph."""
    warnings: list[str] = []
    rel_lock = _rel_lockfile(lock_path, repo_root)
    target_os, target_cpu = _resolve_node_platform(target_platform)

    raw_text = read_contained_text(lock_path, boundary=repo_root, max_bytes=MAX_LOCKFILE_BYTES)
    if raw_text is None:
        raise ValueError(
            f"Refusing to read bun.lock at {rel_lock}: outside repository boundary, "
            f"unreadable, or exceeds {MAX_LOCKFILE_BYTES} bytes"
        )
    loaded = json.loads(strip_jsonc(raw_text))
    if not isinstance(loaded, dict):
        warnings.append(f"Invalid bun.lock root object at {rel_lock}")
        return [], {}, [], warnings
    data = cast(dict[str, Any], loaded)

    workspaces_raw = _as_dict(data.get("workspaces"))
    packages_raw = _as_dict(data.get("packages"))
    packages: dict[str, list[Any]] = {
        str(k): _as_list(v) for k, v in packages_raw.items() if isinstance(v, list) and v
    }

    nodes: dict[str, DepNode] = {}
    roots: list[str] = []
    ws_purl_by_path: dict[str, str] = {}
    ws_purl_by_name: dict[str, str] = {}
    ws_entries: list[tuple[str, str, dict[str, Any]]] = []

    if not workspaces_raw:
        root_pj = _read_contained_workspace_package_json(
            lock_path.parent,
            "",
            repo_root=repo_root,
            rel_lock=rel_lock,
            warnings=warnings,
            label="Bun",
        )
        if root_pj:
            workspaces_raw = {"": root_pj}

    for ws_path_raw, ws_val_raw in workspaces_raw.items():
        ws_val = _as_dict(ws_val_raw)
        raw_ws_str = str(ws_path_raw)
        norm_ws_path = "" if raw_ws_str in ("", ".") else posixpath.normpath(raw_ws_str)
        pj = _read_contained_workspace_package_json(
            lock_path.parent,
            raw_ws_str,
            repo_root=repo_root,
            rel_lock=rel_lock,
            warnings=warnings,
            label="Bun",
        )

        ws_name_raw = ws_val.get("name") or pj.get("name")
        ws_name = (
            str(ws_name_raw).strip()
            if isinstance(ws_name_raw, str) and ws_name_raw.strip()
            else (
                lock_path.parent.name or repo_root.name or "root"
                if norm_ws_path == ""
                else norm_ws_path
            )
        )
        ws_ver_raw = ws_val.get("version") or pj.get("version")
        ws_ver = (
            str(ws_ver_raw).strip()
            if isinstance(ws_ver_raw, str) and ws_ver_raw.strip()
            else "local"
        )
        ws_purl = make_purl("npm", ws_name, ws_ver)
        ws_purl_by_path[norm_ws_path] = ws_purl
        ws_purl_by_name[ws_name] = ws_purl
        if ws_purl not in roots:
            roots.append(ws_purl)
        ws_entries.append((norm_ws_path, ws_purl, ws_val))

        lic_raw = pj.get("license")
        licenses = [str(lic_raw).strip()] if isinstance(lic_raw, str) and lic_raw.strip() else []
        desc_raw = pj.get("description")
        description = (
            str(desc_raw).strip() if isinstance(desc_raw, str) and desc_raw.strip() else None
        )
        if ws_purl not in nodes:
            nodes[ws_purl] = DepNode(
                purl=ws_purl,
                ecosystem="npm",
                name=ws_name,
                version=ws_ver,
                is_root=True,
                is_workspace=True,
                licenses=licenses,
                source_repo=_extract_repo_url(pj.get("repository")),
                source_kind="workspace",
                lockfiles=[rel_lock],
                description=description,
            )

    key_to_purl: dict[str, str] = {}
    key_to_info: dict[str, dict[str, Any]] = {}

    for pkg_key, tup in packages.items():
        if not isinstance(tup[0], str) or not tup[0].strip():
            continue
        ident = tup[0].strip()
        pkg_name, ver_or_ref, src_kind = _parse_bun_identifier(ident)
        if not pkg_name:
            continue

        info: dict[str, Any] = {}
        for elem in tup[1:]:
            if isinstance(elem, dict):
                info = cast(dict[str, Any], elem)
                break
        key_to_info[pkg_key] = info

        if src_kind == "workspace":
            if ver_or_ref.startswith("workspace:"):
                ref_path = ver_or_ref[len("workspace:") :]
                norm_ref = "" if ref_path in ("", ".") else posixpath.normpath(ref_path)
            else:
                norm_ref = ""
            ws_purl = ws_purl_by_path.get(norm_ref) or ws_purl_by_name.get(pkg_name)
            if ws_purl is not None:
                key_to_purl[pkg_key] = ws_purl
                continue
            ver_or_ref = "local"

        purl = make_purl("npm", pkg_name, ver_or_ref)
        key_to_purl[pkg_key] = purl

        os_filter = _as_str_list(info.get("os"))
        cpu_filter = _as_str_list(info.get("cpu"))
        active = _matches_node_filter(os_filter, target_os) and _matches_node_filter(
            cpu_filter, target_cpu
        )

        existing = nodes.get(purl)
        if existing is None:
            nodes[purl] = DepNode(
                purl=purl,
                ecosystem="npm",
                name=pkg_name,
                version=ver_or_ref,
                active_platform=active,
                source_kind=src_kind,
                lockfiles=[rel_lock],
                os_filter=os_filter,
                cpu_filter=cpu_filter,
            )
        else:
            existing.active_platform = existing.active_platform or active
            if not existing.os_filter and os_filter:
                existing.os_filter = os_filter
            if not existing.cpu_filter and cpu_filter:
                existing.cpu_filter = cpu_filter

    edges_by_key: dict[tuple[str, str, EdgeScope, str, str], DepEdge] = {}

    def add_edge(edge: DepEdge) -> None:
        key = edge.dedup_key()
        prev = edges_by_key.get(key)
        if prev is None:
            edges_by_key[key] = edge
        elif prev.requirement is None and edge.requirement is not None:
            prev.requirement = edge.requirement

    # Emit workspace importer edges
    ws_sections: tuple[tuple[str, EdgeScope], ...] = (
        ("dependencies", "runtime"),
        ("optionalDependencies", "optional"),
        ("devDependencies", "dev"),
        ("peerDependencies", "peer"),
    )
    for norm_ws_path, src_purl, ws_val in ws_entries:
        ws_name = nodes[src_purl].name
        for sec_name, scope in ws_sections:
            deps = _as_dict(ws_val.get(sec_name))
            for dep_name, req_raw in deps.items():
                req = str(req_raw).strip() if isinstance(req_raw, str) and req_raw.strip() else None
                tgt_purl: str | None = None
                # Check nested under workspace name/path first, then hoisted top-level
                for exact_key in (
                    f"{ws_name}/{dep_name}",
                    f"{norm_ws_path}/{dep_name}" if norm_ws_path else "",
                    dep_name,
                ):
                    if exact_key and exact_key in key_to_purl:
                        tgt_purl = key_to_purl[exact_key]
                        break
                if tgt_purl is None and dep_name in ws_purl_by_name:
                    tgt_purl = ws_purl_by_name[dep_name]
                if tgt_purl is None and req and req.startswith("workspace:"):
                    ws_ref = req[len("workspace:") :]
                    norm_ref = (
                        "" if ws_ref in ("", ".", "*", "^", "~") else posixpath.normpath(ws_ref)
                    )
                    tgt_purl = ws_purl_by_name.get(dep_name) or ws_purl_by_path.get(norm_ref)
                if tgt_purl is None:
                    continue
                tgt_node = nodes[tgt_purl]
                renamed_as = dep_name if tgt_node.name != dep_name else None
                add_edge(
                    DepEdge(
                        source=src_purl,
                        target=tgt_purl,
                        scope=scope,
                        requirement=req,
                        renamed_as=renamed_as,
                    )
                )

    # Emit transitive package edges
    pkg_sections: tuple[tuple[str, EdgeScope], ...] = (
        ("dependencies", "runtime"),
        ("optionalDependencies", "optional"),
        ("peerDependencies", "peer"),
    )
    for pkg_key, src_purl in key_to_purl.items():
        pkg_info = key_to_info.get(pkg_key)
        if not pkg_info:
            continue
        src_segs = _split_bun_pkg_key(pkg_key)
        for sec_name, scope in pkg_sections:
            deps = _as_dict(pkg_info.get(sec_name))
            for dep_name, req_raw in deps.items():
                req = str(req_raw).strip() if isinstance(req_raw, str) and req_raw.strip() else None
                cand_key = _resolve_bun_dep_key(src_segs, dep_name, packages)
                tgt_purl = key_to_purl.get(cand_key) if cand_key is not None else None
                if tgt_purl is None and dep_name in ws_purl_by_name:
                    tgt_purl = ws_purl_by_name[dep_name]
                if tgt_purl is None:
                    continue
                tgt_node = nodes[tgt_purl]
                renamed_as = dep_name if tgt_node.name != dep_name else None
                add_edge(
                    DepEdge(
                        source=src_purl,
                        target=tgt_purl,
                        scope=scope,
                        requirement=req,
                        renamed_as=renamed_as,
                    )
                )

    return sorted(set(roots)), nodes, list(edges_by_key.values()), warnings


def _unquote_yarn_scalar(raw: str) -> str:
    s = raw.strip()
    if len(s) >= 2 and s[0] == '"' and s[-1] == '"':
        try:
            decoded = json.loads(s)
            if isinstance(decoded, str):
                return decoded
        except json.JSONDecodeError:
            pass
        return s[1:-1]
    if len(s) >= 2 and s[0] == "'" and s[-1] == "'":
        return s[1:-1]
    return s


def _split_yarn_descriptors(header: str) -> list[str]:
    """Split a Yarn lockfile entry header into individual ``name@range`` descriptors."""
    s = header.strip()
    if s.endswith(":"):
        s = s[:-1].strip()

    # Split on top-level commas outside quotes
    parts: list[str] = []
    cur: list[str] = []
    in_quote: str | None = None
    i = 0
    n = len(s)
    while i < n:
        ch = s[i]
        if in_quote is not None:
            cur.append(ch)
            if ch == "\\" and in_quote == '"' and i + 1 < n:
                cur.append(s[i + 1])
                i += 2
                continue
            if ch == in_quote:
                in_quote = None
            i += 1
            continue
        if ch in ('"', "'"):
            in_quote = ch
            cur.append(ch)
        elif ch == ",":
            tok = "".join(cur).strip()
            if tok:
                parts.append(tok)
            cur = []
        else:
            cur.append(ch)
        i += 1
    last = "".join(cur).strip()
    if last:
        parts.append(last)

    # Unquote each part; also split inner comma-separated descriptors like "a@^1.0, a@^1.2"
    descriptors: list[str] = []
    for part in parts:
        unquoted = _unquote_yarn_scalar(part)
        if "," in unquoted:
            subparts = [p.strip() for p in unquoted.split(",") if p.strip()]
            if len(subparts) > 1 and all(
                p.find("@", 1 if p.startswith("@") else 0) != -1 for p in subparts
            ):
                descriptors.extend(subparts)
                continue
        if unquoted:
            descriptors.append(unquoted)
    return descriptors


def _split_yarn_name_range(descriptor: str) -> tuple[str, str]:
    s = descriptor.strip()
    search_start = 1 if s.startswith("@") else 0
    at_idx = s.find("@", search_start)
    if at_idx == -1:
        return s, ""
    return s[:at_idx], s[at_idx + 1 :]


def _parse_yarn_v1_kv(line: str) -> tuple[str, str] | None:
    """Parse a space-separated ``key value`` line inside a Yarn v1 lockfile entry."""
    s = line.strip()
    if not s:
        return None
    if s[0] in ('"', "'"):
        quote = s[0]
        i = 1
        n = len(s)
        while i < n:
            if s[i] == "\\" and quote == '"' and i + 1 < n:
                i += 2
                continue
            if s[i] == quote:
                key = _unquote_yarn_scalar(s[: i + 1])
                rest = s[i + 1 :].strip()
                if rest.startswith(":"):
                    rest = rest[1:].strip()
                return key, _unquote_yarn_scalar(rest)
            i += 1
        return None
    parts = s.split(None, 1)
    if len(parts) == 2:
        key = parts[0].rstrip(":")
        return key, _unquote_yarn_scalar(parts[1])
    return None


def _discover_yarn_workspace_manifests(
    root_dir: Path,
    *,
    repo_root: Path,
    rel_lock: str,
    warnings: list[str],
) -> list[tuple[str, Path, dict[str, Any]]]:
    """Read root ``package.json`` and any contained Yarn workspace member ``package.json`` files."""
    root_pj = _read_contained_workspace_package_json(
        root_dir,
        ".",
        repo_root=repo_root,
        rel_lock=rel_lock,
        warnings=warnings,
        label="Yarn",
    )
    if not root_pj:
        return []
    manifests: list[tuple[str, Path, dict[str, Any]]] = [(".", root_dir, root_pj)]

    ws_raw = root_pj.get("workspaces")
    patterns: list[str] = []
    if isinstance(ws_raw, list):
        patterns = [str(p) for p in _as_list(ws_raw) if isinstance(p, str) and p.strip()]
    elif isinstance(ws_raw, dict):
        pkgs = _as_dict(ws_raw).get("packages")
        if isinstance(pkgs, list):
            patterns = [str(p) for p in _as_list(pkgs) if isinstance(p, str) and p.strip()]

    resolved_root = root_dir.resolve()
    resolved_repo = repo_root.resolve()
    seen_dirs: set[Path] = {resolved_root}
    for pat in patterns:
        if pat.startswith("!"):
            continue
        clean_pat = pat.rstrip("/")
        if not clean_pat or not _is_safe_workspace_glob(clean_pat):
            warnings.append(
                f"Skipping unsafe Yarn workspace pattern {pat!r} in {rel_lock}: "
                "escapes repository root"
            )
            continue
        if any(ch in clean_pat for ch in "*?["):
            candidates = sorted(root_dir.glob(clean_pat))
        else:
            safe_cand = safe_contained_path(root_dir, clean_pat, boundary=root_dir)
            if safe_cand is None or not safe_cand.is_relative_to(resolved_repo):
                warnings.append(
                    f"Skipping Yarn workspace path {pat!r} in {rel_lock}: escapes repository root"
                )
                continue
            candidates = [safe_cand]
        for cand in candidates:
            try:
                resolved = cand.resolve()
            except (OSError, RuntimeError, ValueError):
                continue
            if not resolved.is_relative_to(resolved_root) or not resolved.is_relative_to(
                resolved_repo
            ):
                warnings.append(
                    f"Skipping Yarn workspace directory {cand.name!r} in {rel_lock}: "
                    "escapes repository root"
                )
                continue
            if not resolved.is_dir():
                continue
            if resolved in seen_dirs:
                continue
            rel_path = resolved.relative_to(resolved_root)
            if any(part in DEFAULT_SKIP_DIRS for part in rel_path.parts):
                continue
            raw_pj_candidate = resolved / "package.json"
            safe_pj = safe_contained_path(resolved, "package.json", boundary=repo_root)
            if safe_pj is None:
                if raw_pj_candidate.exists() or raw_pj_candidate.is_symlink():
                    warnings.append(
                        f"Skipping Yarn workspace package.json for {rel_path.as_posix()!r} "
                        f"in {rel_lock}: symlink escapes repository root"
                    )
                continue
            member_pj = _read_package_json(resolved, boundary=repo_root)
            if not member_pj:
                continue
            seen_dirs.add(resolved)
            rel_posix = rel_path.as_posix()
            manifests.append((rel_posix, resolved, member_pj))
    return manifests


def _parse_yarn_v1_lock(
    text: str,
    *,
    lock_path: Path,
    repo_root: Path,
    rel_lock: str,
) -> tuple[list[str], dict[str, DepNode], list[DepEdge], list[str]]:
    warnings: list[str] = []
    entries: list[tuple[list[str], dict[str, Any]]] = []

    current_descriptors: list[str] | None = None
    current_body: dict[str, Any] = {}
    current_section: str | None = None
    section_indent = 0

    for raw_line in text.splitlines():
        stripped = raw_line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        indent = len(raw_line) - len(raw_line.lstrip(" "))
        if indent == 0:
            if current_descriptors is not None:
                entries.append((current_descriptors, current_body))
            current_descriptors = _split_yarn_descriptors(stripped)
            current_body = {}
            current_section = None
            section_indent = 0
            continue

        if current_descriptors is None:
            continue

        if current_section is not None and indent > section_indent:
            kv = _parse_yarn_v1_kv(stripped)
            if kv is not None:
                sec_map = cast(dict[str, str], current_body[current_section])
                sec_map[kv[0]] = kv[1]
            continue

        current_section = None
        if stripped.endswith(":"):
            sec_name = _unquote_yarn_scalar(stripped[:-1])
            current_section = sec_name
            section_indent = indent
            current_body.setdefault(sec_name, {})
        else:
            kv = _parse_yarn_v1_kv(stripped)
            if kv is not None:
                current_body[kv[0]] = kv[1]

    if current_descriptors is not None:
        entries.append((current_descriptors, current_body))

    nodes: dict[str, DepNode] = {}
    descriptor_to_purl: dict[str, str] = {}
    name_to_purls: dict[str, list[str]] = defaultdict(list)
    entry_purls: list[tuple[str, dict[str, Any]]] = []

    for descriptors, body in entries:
        if not descriptors:
            continue
        ver_raw = body.get("version")
        version = str(ver_raw).strip() if isinstance(ver_raw, str) and ver_raw.strip() else "local"
        resolved_raw = body.get("resolved")
        resolved = str(resolved_raw).strip() if isinstance(resolved_raw, str) else ""

        # Derive canonical package name from the first descriptor (unwrapping npm: alias)
        first_name, first_range = _split_yarn_name_range(descriptors[0])
        if first_range.startswith("npm:"):
            real_name, _ = _split_yarn_name_range(first_range[4:])
            pkg_name = real_name or first_name
        else:
            pkg_name = first_name
        if not pkg_name:
            continue

        if resolved.startswith(("git+", "git://")) or first_range.startswith(
            ("git+", "github:", "gitlab:")
        ):
            src_kind = "git"
        elif first_range.startswith(("file:", "link:")):
            src_kind = "path"
        else:
            src_kind = "registry"

        purl = make_purl("npm", pkg_name, version)
        if purl not in nodes:
            nodes[purl] = DepNode(
                purl=purl,
                ecosystem="npm",
                name=pkg_name,
                version=version,
                source_kind=src_kind,
                lockfiles=[rel_lock],
            )
            name_to_purls[pkg_name].append(purl)

        for desc in descriptors:
            descriptor_to_purl[desc] = purl
            d_name, d_range = _split_yarn_name_range(desc)
            if d_name and d_range:
                descriptor_to_purl[f"{d_name}@{d_range}"] = purl
        entry_purls.append((purl, body))

    # Build workspace root nodes from sibling package.json (and workspace members)
    roots: list[str] = []
    ws_manifests = _discover_yarn_workspace_manifests(
        lock_path.parent,
        repo_root=repo_root,
        rel_lock=rel_lock,
        warnings=warnings,
    )
    ws_purl_by_name: dict[str, str] = {}
    ws_nodes_info: list[tuple[str, dict[str, Any]]] = []

    if not ws_manifests:
        warnings.append(
            f"sibling package.json missing for {rel_lock}; "
            "Yarn v1 root runtime/dev scopes could not be recovered"
        )

    for rel_ws, _, pj in ws_manifests:
        ws_name_raw = pj.get("name")
        ws_name = (
            str(ws_name_raw).strip()
            if isinstance(ws_name_raw, str) and ws_name_raw.strip()
            else (lock_path.parent.name or repo_root.name or "root" if rel_ws == "." else rel_ws)
        )
        ws_ver_raw = pj.get("version")
        ws_ver = (
            str(ws_ver_raw).strip()
            if isinstance(ws_ver_raw, str) and ws_ver_raw.strip()
            else "local"
        )
        ws_purl = make_purl("npm", ws_name, ws_ver)
        ws_purl_by_name[ws_name] = ws_purl
        if ws_purl not in roots:
            roots.append(ws_purl)
        ws_nodes_info.append((ws_purl, pj))

        lic_raw = pj.get("license")
        licenses = [str(lic_raw).strip()] if isinstance(lic_raw, str) and lic_raw.strip() else []
        desc_raw = pj.get("description")
        description = (
            str(desc_raw).strip() if isinstance(desc_raw, str) and desc_raw.strip() else None
        )
        if ws_purl not in nodes:
            nodes[ws_purl] = DepNode(
                purl=ws_purl,
                ecosystem="npm",
                name=ws_name,
                version=ws_ver,
                is_root=True,
                is_workspace=True,
                licenses=licenses,
                source_repo=_extract_repo_url(pj.get("repository")),
                source_kind="workspace",
                lockfiles=[rel_lock],
                description=description,
            )

    def resolve_v1_target(dep_name: str, dep_range: str) -> str | None:
        hit = descriptor_to_purl.get(f"{dep_name}@{dep_range}")
        if hit is not None:
            return hit
        if dep_name in ws_purl_by_name:
            return ws_purl_by_name[dep_name]
        cands = name_to_purls.get(dep_name, [])
        if len(cands) == 1:
            return cands[0]
        return None

    edges_by_key: dict[tuple[str, str, EdgeScope, str, str], DepEdge] = {}

    def add_edge(edge: DepEdge) -> None:
        key = edge.dedup_key()
        prev = edges_by_key.get(key)
        if prev is None:
            edges_by_key[key] = edge
        elif prev.requirement is None and edge.requirement is not None:
            prev.requirement = edge.requirement

    root_sections: tuple[tuple[str, EdgeScope], ...] = (
        ("dependencies", "runtime"),
        ("optionalDependencies", "optional"),
        ("devDependencies", "dev"),
        ("peerDependencies", "peer"),
    )
    for ws_purl, pj in ws_nodes_info:
        for sec_name, scope in root_sections:
            deps = _as_dict(pj.get(sec_name))
            for dep_name, range_raw in deps.items():
                if not isinstance(range_raw, str):
                    continue
                dep_range = range_raw.strip()
                tgt_purl = resolve_v1_target(dep_name, dep_range)
                if tgt_purl is None:
                    continue
                tgt_node = nodes[tgt_purl]
                renamed_as = dep_name if tgt_node.name != dep_name else None
                add_edge(
                    DepEdge(
                        source=ws_purl,
                        target=tgt_purl,
                        scope=scope,
                        requirement=dep_range or None,
                        renamed_as=renamed_as,
                    )
                )

    pkg_sections: tuple[tuple[str, EdgeScope], ...] = (
        ("dependencies", "runtime"),
        ("optionalDependencies", "optional"),
        ("peerDependencies", "peer"),
    )
    for src_purl, body in entry_purls:
        for sec_name, scope in pkg_sections:
            deps = _as_dict(body.get(sec_name))
            for dep_name, range_raw in deps.items():
                if not isinstance(range_raw, str):
                    continue
                dep_range = range_raw.strip()
                tgt_purl = resolve_v1_target(dep_name, dep_range)
                if tgt_purl is None:
                    continue
                tgt_node = nodes[tgt_purl]
                renamed_as = dep_name if tgt_node.name != dep_name else None
                add_edge(
                    DepEdge(
                        source=src_purl,
                        target=tgt_purl,
                        scope=scope,
                        requirement=dep_range or None,
                        renamed_as=renamed_as,
                    )
                )

    return sorted(set(roots)), nodes, list(edges_by_key.values()), warnings


def _parse_yarn_berry_locator(locator: str) -> tuple[str, str, str]:
    """Parse a Yarn Berry locator like ``@scope/pkg@npm:1.2.3`` -> ``(name, proto, ref)``."""
    name, rest = _split_yarn_name_range(locator)
    if ":" in rest:
        proto, ref = rest.split(":", 1)
        if _BERRY_PROTO_RE.match(proto):
            return name, proto.lower(), ref
    return name, "", rest


def _is_berry_meta_optional(deps_meta: dict[str, Any], dep_name: str) -> bool:
    direct = _as_dict(deps_meta.get(dep_name))
    if direct.get("optional") is True:
        return True
    prefix = f"{dep_name}@"
    for k, v in deps_meta.items():
        if k.startswith(prefix) and _as_dict(v).get("optional") is True:
            return True
    return False


def _parse_yarn_berry_lock(
    text: str,
    *,
    lock_path: Path,
    repo_root: Path,
    rel_lock: str,
    target_platform: str | None,
) -> tuple[list[str], dict[str, DepNode], list[DepEdge], list[str]]:
    warnings: list[str] = []
    target_os, target_cpu = _resolve_node_platform(target_platform)

    doc = parse_yaml_mapping(text)
    if not doc:
        warnings.append(f"Empty or unparseable Yarn Berry lockfile at {rel_lock}")
        return [], {}, [], warnings

    nodes: dict[str, DepNode] = {}
    roots: list[str] = []
    descriptor_to_purl: dict[str, str] = {}
    name_to_purls: dict[str, list[str]] = defaultdict(list)
    ws_purl_by_path: dict[str, str] = {}
    ws_purl_by_name: dict[str, str] = {}
    ws_pj_by_purl: dict[str, dict[str, Any]] = {}
    entry_records: list[tuple[str, bool, dict[str, Any]]] = []

    for raw_key, raw_val in doc.items():
        if raw_key == "__metadata":
            continue
        entry = _as_dict(raw_val)
        if not entry:
            continue

        descriptors = _split_yarn_descriptors(str(raw_key))
        resolution_raw = entry.get("resolution")
        resolution = str(resolution_raw).strip() if isinstance(resolution_raw, str) else ""
        if not resolution and descriptors:
            resolution = descriptors[0]
        if not resolution:
            continue

        pkg_name, proto, ref = _parse_yarn_berry_locator(resolution)
        if not pkg_name:
            continue

        is_ws = proto == "workspace"
        ver_raw = entry.get("version")
        raw_ver_str = str(ver_raw).strip() if ver_raw is not None else ""

        licenses: list[str] = []
        description: str | None = None
        source_repo: str | None = None
        pj: dict[str, Any] = {}

        if is_ws:
            pj = _read_contained_workspace_package_json(
                lock_path.parent,
                ref,
                repo_root=repo_root,
                rel_lock=rel_lock,
                warnings=warnings,
                label="Yarn Berry",
            )
            pj_ver = pj.get("version")
            if isinstance(pj_ver, str) and pj_ver.strip():
                version = pj_ver.strip()
            elif raw_ver_str and raw_ver_str != "0.0.0-use.local":
                version = raw_ver_str
            else:
                version = "local"
            lic_raw = pj.get("license")
            if isinstance(lic_raw, str) and lic_raw.strip():
                licenses = [lic_raw.strip()]
            desc_raw = pj.get("description")
            if isinstance(desc_raw, str) and desc_raw.strip():
                description = desc_raw.strip()
            source_repo = _extract_repo_url(pj.get("repository"))
            src_kind = "workspace"
        else:
            if raw_ver_str:
                version = raw_ver_str
            elif proto == "npm" and ref:
                version = ref
            else:
                version = "local"
            if proto in ("git", "github", "gitlab", "bitbucket"):
                src_kind = "git"
            elif proto in ("file", "link", "portal"):
                src_kind = "path"
            elif proto in ("http", "https"):
                src_kind = "url"
            else:
                src_kind = "registry"

        cond_raw = entry.get("conditions")
        cond_str = str(cond_raw) if isinstance(cond_raw, str) else ""
        os_filter = (
            _extract_berry_condition_filters(cond_str, _BERRY_COND_OS_RE) if cond_str else []
        )
        cpu_filter = (
            _extract_berry_condition_filters(cond_str, _BERRY_COND_CPU_RE) if cond_str else []
        )
        active = _matches_node_filter(os_filter, target_os) and _matches_node_filter(
            cpu_filter, target_cpu
        )

        purl = make_purl("npm", pkg_name, version)
        if is_ws:
            norm_ws_path = "." if ref in ("", ".") else posixpath.normpath(ref)
            ws_purl_by_path[norm_ws_path] = purl
            ws_purl_by_name[pkg_name] = purl
            ws_pj_by_purl[purl] = pj
            if purl not in roots:
                roots.append(purl)

        existing = nodes.get(purl)
        if existing is None:
            nodes[purl] = DepNode(
                purl=purl,
                ecosystem="npm",
                name=pkg_name,
                version=version,
                is_root=is_ws,
                is_workspace=is_ws,
                active_platform=True if is_ws else active,
                licenses=licenses,
                source_repo=source_repo,
                source_kind=src_kind,
                lockfiles=[rel_lock],
                os_filter=os_filter,
                cpu_filter=cpu_filter,
                description=description,
            )
            name_to_purls[pkg_name].append(purl)
        else:
            existing.is_root = existing.is_root or is_ws
            existing.is_workspace = existing.is_workspace or is_ws
            existing.active_platform = existing.active_platform or active

        descriptor_to_purl[resolution] = purl
        for desc in descriptors:
            descriptor_to_purl[desc] = purl
            d_name, d_proto, d_ref = _parse_yarn_berry_locator(desc)
            if d_name and d_proto == "npm" and d_ref:
                descriptor_to_purl.setdefault(f"{d_name}@{d_ref}", purl)
        entry_records.append((purl, is_ws, entry))

    def resolve_berry_target(dep_name: str, dep_range: str) -> str | None:
        r = dep_range.strip()
        for key in (
            f"{dep_name}@{r}",
            f"{dep_name}@npm:{r}" if not r.startswith("npm:") else "",
            f"{dep_name}@{r[4:]}" if r.startswith("npm:") else "",
        ):
            if key and key in descriptor_to_purl:
                return descriptor_to_purl[key]
        if r.startswith("workspace:"):
            ws_ref = r[len("workspace:") :]
            if ws_ref in ("*", "^", "~", ""):
                if dep_name in ws_purl_by_name:
                    return ws_purl_by_name[dep_name]
            else:
                norm_ref = "." if ws_ref == "." else posixpath.normpath(ws_ref)
                if norm_ref in ws_purl_by_path:
                    return ws_purl_by_path[norm_ref]
        if dep_name in ws_purl_by_name:
            return ws_purl_by_name[dep_name]
        cands = name_to_purls.get(dep_name, [])
        if len(cands) == 1:
            return cands[0]
        return None

    edges_by_key: dict[tuple[str, str, EdgeScope, str, str], DepEdge] = {}

    def add_edge(edge: DepEdge) -> None:
        key = edge.dedup_key()
        prev = edges_by_key.get(key)
        if prev is None:
            edges_by_key[key] = edge
        elif prev.requirement is None and edge.requirement is not None:
            prev.requirement = edge.requirement

    for src_purl, is_ws, entry in entry_records:
        deps_meta = _as_dict(entry.get("dependenciesMeta"))
        pj = ws_pj_by_purl.get(src_purl, {}) if is_ws else {}
        pj_deps = _as_dict(pj.get("dependencies"))
        pj_dev = _as_dict(pj.get("devDependencies"))
        pj_opt = _as_dict(pj.get("optionalDependencies"))
        pj_peer = _as_dict(pj.get("peerDependencies"))

        # Dependencies map (in Berry, workspace dev/optional deps also live here)
        for dep_name, range_raw in _as_dict(entry.get("dependencies")).items():
            dep_range = str(range_raw).strip()
            tgt_purl = resolve_berry_target(dep_name, dep_range)
            if tgt_purl is None:
                continue
            tgt_node = nodes[tgt_purl]
            renamed_as = dep_name if tgt_node.name != dep_name else None
            is_opt_meta = _is_berry_meta_optional(deps_meta, dep_name)

            emitted_scopes: list[EdgeScope] = []
            if is_ws and pj:
                if dep_name in pj_deps:
                    emitted_scopes.append("runtime")
                if (dep_name in pj_opt or is_opt_meta) and "optional" not in emitted_scopes:
                    emitted_scopes.append("optional")
                if dep_name in pj_dev and dep_name not in pj_deps:
                    emitted_scopes.append("dev")
                if dep_name in pj_peer and not emitted_scopes:
                    emitted_scopes.append("peer")
            if not emitted_scopes:
                emitted_scopes.append("optional" if is_opt_meta else "runtime")

            for sc in emitted_scopes:
                add_edge(
                    DepEdge(
                        source=src_purl,
                        target=tgt_purl,
                        scope=sc,
                        requirement=dep_range or None,
                        renamed_as=renamed_as,
                    )
                )

        # Explicit optionalDependencies / devDependencies / peerDependencies on entry
        explicit_sections: list[tuple[str, EdgeScope]] = [
            ("optionalDependencies", "optional"),
            ("peerDependencies", "peer"),
        ]
        if is_ws:
            explicit_sections.append(("devDependencies", "dev"))
        for sec_name, scope in explicit_sections:
            for dep_name, range_raw in _as_dict(entry.get(sec_name)).items():
                dep_range = str(range_raw).strip()
                tgt_purl = resolve_berry_target(dep_name, dep_range)
                if tgt_purl is None:
                    continue
                tgt_node = nodes[tgt_purl]
                renamed_as = dep_name if tgt_node.name != dep_name else None
                add_edge(
                    DepEdge(
                        source=src_purl,
                        target=tgt_purl,
                        scope=scope,
                        requirement=dep_range or None,
                        renamed_as=renamed_as,
                    )
                )

    return sorted(set(roots)), nodes, list(edges_by_key.values()), warnings


def parse_yarn_lock(
    lock_path: Path,
    *,
    repo_root: Path,
    target_platform: str | None = None,
) -> tuple[list[str], dict[str, DepNode], list[DepEdge], list[str]]:
    """Parse ``yarn.lock`` (auto-detecting Yarn v1 Classic vs Yarn Berry v2-v4)."""
    rel_lock = _rel_lockfile(lock_path, repo_root)
    text = read_contained_text(lock_path, boundary=repo_root, max_bytes=MAX_LOCKFILE_BYTES)
    if text is None:
        raise ValueError(
            f"Refusing to read yarn.lock at {rel_lock}: outside repository boundary, "
            f"unreadable, or exceeds {MAX_LOCKFILE_BYTES} bytes"
        )

    is_berry = bool(_BERRY_METADATA_RE.search(text))
    if (
        not is_berry
        and "# yarn lockfile v1" not in text
        and re.search(r"^\s+resolution\s*:", text, re.MULTILINE)
    ):
        # Fallback heuristic: Berry entries contain YAML `resolution:` fields
        is_berry = True

    if is_berry:
        return _parse_yarn_berry_lock(
            text,
            lock_path=lock_path,
            repo_root=repo_root,
            rel_lock=rel_lock,
            target_platform=target_platform,
        )
    return _parse_yarn_v1_lock(
        text,
        lock_path=lock_path,
        repo_root=repo_root,
        rel_lock=rel_lock,
    )


def _strip_npm_version_suffix(entry: str) -> str:
    """Strip an optional ``@<version>`` suffix while preserving scoped ``@scope/pkg`` and PURLs."""
    s = entry.strip()
    if not s:
        return ""
    if s.startswith("pkg:"):
        slash_idx = s.rfind("/")
        if slash_idx == -1:
            return s
        search_start = slash_idx + 2 if s[slash_idx + 1 : slash_idx + 2] == "@" else slash_idx + 1
        at_idx = s.find("@", search_start)
        return s[:at_idx].strip() if at_idx != -1 else s
    search_start = 1 if s.startswith("@") else 0
    at_idx = s.find("@", search_start)
    return s[:at_idx].strip() if at_idx != -1 else s


def read_pnpm_cool_off_exemptions(repo_root: Path) -> list[str]:
    """Read ``minimumReleaseAgeExclude`` cool-off exemptions from ``pnpm-workspace.yaml``.

    Searches ``repo_root`` and subdirectories (skipping build/cache directories)
    up to depth 4, returning deduplicated, sorted canonical ``pkg:npm/<name>``
    strings.
    """
    resolved_root = repo_root.resolve()
    if not resolved_root.exists() or not resolved_root.is_dir():
        return []

    found: set[str] = set()
    for cur, filenames in walk_non_ignored_repo(
        resolved_root,
        max_depth=4,
        skip_dirs=DEFAULT_SKIP_DIRS,
    ):
        if "pnpm-workspace.yaml" not in filenames:
            continue
        ws_file = cur / "pnpm-workspace.yaml"
        raw_ws = read_contained_text(ws_file, boundary=resolved_root, max_bytes=MAX_LOCKFILE_BYTES)
        if raw_ws is None:
            continue
        try:
            docs = parse_yaml_documents(raw_ws)
        except (OSError, ValueError, RecursionError):
            continue
        for doc in docs:
            if not isinstance(doc, dict):
                continue
            doc_map = cast(dict[str, Any], doc)
            excludes = _as_list(doc_map.get("minimumReleaseAgeExclude"))
            for item in excludes:
                if not isinstance(item, str):
                    continue
                cleaned = _strip_npm_version_suffix(item)
                if not cleaned:
                    continue
                if cleaned.startswith("pkg:"):
                    found.add(cleaned)
                else:
                    found.add(f"pkg:npm/{cleaned}")
    return sorted(found)


__all__ = [
    "parse_bun_lock",
    "parse_package_lock",
    "parse_pnpm_lock",
    "parse_yarn_lock",
    "read_pnpm_cool_off_exemptions",
    "resolve_pnpm_dep_target",
    "split_pnpm_snapshot_key",
    "strip_jsonc",
]
