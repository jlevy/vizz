"""Node.js (``pnpm-lock.yaml`` and ``package-lock.json``) dependency extractors.

- ``parse_pnpm_lock``: Supports ``pnpm-lock.yaml`` v6, v9, and v10 multi-document
  (``---``) streams via :mod:`vizz.deps.yaml_subset`, handling nested peer
  parentheses, aliased dependencies (``npm:@scope/real@ver``), workspace
  ``link:`` dereferencing, ``packages:`` metadata, ``snapshots:`` transitive
  edges, peer-variant counts, and ``os``/``cpu`` active-platform filtering.
- ``parse_package_lock``: Supports ``package-lock.json`` v2 and v3 via stdlib
  ``json``, reconstructing the exact logical DAG via upward ``node_modules/``
  hoisting walks, workspace ``link: true`` dereferencing, npm aliases,
  ``license``, ``hasInstallScript``, ``deprecated``, and ``os``/``cpu`` filtering.
"""

from __future__ import annotations

import json
import platform
import posixpath
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any, cast

from vizz.deps.models import DepEdge, DepNode, EdgeScope, make_purl
from vizz.deps.walk import MAX_LOCKFILE_BYTES, read_contained_text, safe_contained_path
from vizz.deps.yaml_subset import parse_yaml_documents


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
    raw = read_contained_text(pj, boundary=boundary)
    if raw is None:
        return {}
    try:
        loaded = json.loads(raw)
        return _as_dict(loaded)
    except json.JSONDecodeError:
        return {}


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


__all__ = [
    "parse_package_lock",
    "parse_pnpm_lock",
    "resolve_pnpm_dep_target",
    "split_pnpm_snapshot_key",
]
