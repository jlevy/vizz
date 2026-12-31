"""Rust / Cargo dependency graph extractor.

Primary path runs ``cargo metadata --format-version 1 --locked --offline`` (with
optional ``--filter-platform``) to capture exact ``normal``/``build``/``dev`` edge
kinds, ``cfg(...)`` conditions, renamed dependencies, ``proc-macro`` and
``custom-build`` target flags, and local registry metadata.

When ``cargo`` is absent, ``use_cargo_metadata=False``, or ``cargo metadata``
fails (such as a cold ``$CARGO_HOME``), automatically falls back to stdlib
``tomllib`` parsing of ``Cargo.lock`` (v1-v4) plus workspace ``Cargo.toml``
manifests, emitting a clear non-fatal warning.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import tempfile
import tomllib
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path
from typing import Any, cast

from vizz.deps.models import DepEdge, DepNode, EdgeScope, make_purl
from vizz.deps.walk import MAX_LOCKFILE_BYTES, read_contained_text, safe_contained_path

_REQ_OP_PREFIX_RE = re.compile(r"^[\^~>=<\s]+")
_VALID_TARGET_PLATFORM_RE = re.compile(r"^[A-Za-z0-9_.-]+$")
_LIB_TARGET_KINDS: frozenset[str] = frozenset(
    {"lib", "proc-macro", "rlib", "dylib", "cdylib", "staticlib"}
)
_CARGO_SECTION_SCOPES: tuple[tuple[str, EdgeScope], ...] = (
    ("dependencies", "runtime"),
    ("dev-dependencies", "dev"),
    ("build-dependencies", "build"),
)
_SKIP_CONFIG_DIRS: frozenset[str] = frozenset(
    {
        ".git",
        "node_modules",
        "target",
        ".venv",
        "venv",
        "dist",
        "build",
        "__pycache__",
        ".pytest_cache",
        ".mypy_cache",
        ".ruff_cache",
        ".tox",
        ".eggs",
        ".next",
        ".nuxt",
    }
)
_DENY_COOL_OFF_KEYS: tuple[str, ...] = (
    "exclude-newer-package",
    "exclude-newer-exempt",
    "cool-off-exempt",
    "cool-off-allow",
    "cool_off_exempt",
    "cool_off_allow",
    "minimum-release-age-exclude",
    "release-age-exempt",
    "exempt",
)
_DENY_COOL_OFF_SUBTABLES: tuple[str, ...] = ("cool-off", "cool_off")
_DENY_COOL_OFF_SUBKEYS: tuple[str, ...] = (
    "allow",
    "exempt",
    "exclude",
    "packages",
    "crates",
    "exclude-newer-package",
)
_COOL_OFF_REASON_RE = re.compile(r"cool[-_\s]?off|release[-_\s]?age|first[-_\s]?party", re.I)
_CRATE_NAME_RE = re.compile(r"^[A-Za-z][A-Za-z0-9_-]*$")


def _default_extern_name(pkg: dict[str, Any]) -> str:
    """Derive Cargo's default extern crate name from ``targets`` (handling custom ``[lib] name``)."""
    for raw_target in _as_list(pkg.get("targets")):
        if not isinstance(raw_target, dict):
            continue
        target = cast(dict[str, Any], raw_target)
        kinds = {str(k) for k in _as_list(target.get("kind"))}
        if kinds & _LIB_TARGET_KINDS:
            tname = target.get("name")
            if isinstance(tname, str) and tname.strip():
                return tname.strip().replace("-", "_")
    return str(pkg.get("name") or "").replace("-", "_")


def _validate_cargo_target_platform(target_platform: str) -> str:
    cleaned = target_platform.strip()
    if not cleaned or cleaned.startswith("-") or not _VALID_TARGET_PLATFORM_RE.match(cleaned):
        raise ValueError(
            f"Invalid target_platform {target_platform!r}: must match ^[A-Za-z0-9_.-]+$ "
            "and must not start with '-'."
        )
    return cleaned


def _build_safe_cargo_env() -> dict[str, str]:
    """Build a minimal allowlisted environment for ``cargo metadata`` without ambient secrets."""
    allowed: tuple[str, ...] = ("PATH", "HOME", "CARGO_HOME", "RUSTUP_HOME")
    if os.name == "nt":
        allowed = (*allowed, "USERPROFILE", "SYSTEMROOT", "COMSPEC")
    env: dict[str, str] = {}
    for key in allowed:
        val = os.environ.get(key)
        if val is not None:
            env[key] = val
    env["CARGO_BUILD_RUSTC_WRAPPER"] = ""
    env["CARGO_BUILD_RUSTC_WORKSPACE_WRAPPER"] = ""
    rustc_bin = shutil.which("rustc")
    if rustc_bin is not None:
        env["RUSTC"] = rustc_bin
    return env


def _is_safe_workspace_glob(pattern: str) -> bool:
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


def _classify_cargo_source(source: str | None, *, is_workspace: bool) -> str:
    if is_workspace:
        return "workspace"
    if not source:
        return "path"
    if source.startswith("registry+"):
        return "registry"
    if source.startswith("git+"):
        return "git"
    return "other"


def _parse_metadata_json(
    meta: dict[str, Any],
    *,
    rel_lock: str,
) -> tuple[list[str], dict[str, DepNode], list[DepEdge], list[str]]:
    warnings: list[str] = []
    packages: list[dict[str, Any]] = [
        cast(dict[str, Any], p)
        for p in _as_list(meta.get("packages"))
        if isinstance(p, dict) and "id" in p
    ]
    pkg_by_id: dict[str, dict[str, Any]] = {str(p["id"]): p for p in packages}

    ws_ids: set[str] = {str(x) for x in _as_list(meta.get("workspace_members"))}
    resolve = _as_dict(meta.get("resolve"))
    resolve_nodes: list[dict[str, Any]] = []
    if resolve:
        resolve_nodes = [
            cast(dict[str, Any], n)
            for n in _as_list(resolve.get("nodes"))
            if isinstance(n, dict) and "id" in n
        ]
        if not ws_ids and resolve.get("root"):
            ws_ids.add(str(resolve["root"]))

    if not ws_ids:
        ws_ids = {str(p["id"]) for p in packages if p.get("source") is None}

    active_ids: set[str] = (
        {str(n["id"]) for n in resolve_nodes} | ws_ids if resolve_nodes else set(pkg_by_id)
    )

    id_to_purl: dict[str, str] = {}
    nodes: dict[str, DepNode] = {}
    roots: list[str] = []

    for pkg_id in active_ids:
        p = pkg_by_id.get(pkg_id)
        if p is None:
            continue
        name = str(p.get("name") or "")
        version = str(p.get("version") or "local")
        if not name:
            continue
        purl = make_purl("cargo", name, version)
        id_to_purl[pkg_id] = purl
        is_ws = pkg_id in ws_ids
        if is_ws and purl not in roots:
            roots.append(purl)

        targets: list[dict[str, Any]] = [
            cast(dict[str, Any], t) for t in _as_list(p.get("targets")) if isinstance(t, dict)
        ]
        proc_macro = any("proc-macro" in _as_list(t.get("kind")) for t in targets)
        custom_build = any("custom-build" in _as_list(t.get("kind")) for t in targets)

        lic_raw = p.get("license")
        licenses = [str(lic_raw).strip()] if isinstance(lic_raw, str) and lic_raw.strip() else []
        repo_raw = p.get("repository") or p.get("homepage")
        source_repo = (
            str(repo_raw).strip() if isinstance(repo_raw, str) and repo_raw.strip() else None
        )
        desc_raw = p.get("description")
        description = (
            str(desc_raw).strip() if isinstance(desc_raw, str) and desc_raw.strip() else None
        )
        msrv_raw = p.get("rust_version")
        rust_version = (
            str(msrv_raw).strip() if isinstance(msrv_raw, str) and msrv_raw.strip() else None
        )
        source_raw = p.get("source")
        source_str = str(source_raw) if isinstance(source_raw, str) else None

        existing = nodes.get(purl)
        if existing is None:
            nodes[purl] = DepNode(
                purl=purl,
                ecosystem="cargo",
                name=name,
                version=version,
                is_root=is_ws,
                is_workspace=is_ws,
                licenses=licenses,
                proc_macro=proc_macro,
                custom_build=custom_build,
                source_repo=source_repo,
                source_kind=_classify_cargo_source(source_str, is_workspace=is_ws),
                lockfiles=[rel_lock],
                description=description,
                rust_version=rust_version,
            )
        else:
            existing.is_root = existing.is_root or is_ws
            existing.is_workspace = existing.is_workspace or is_ws
            existing.proc_macro = existing.proc_macro or proc_macro
            existing.custom_build = existing.custom_build or custom_build
            if not existing.licenses and licenses:
                existing.licenses = licenses
            if not existing.source_repo and source_repo:
                existing.source_repo = source_repo
            if not existing.description and description:
                existing.description = description
            if not existing.rust_version and rust_version:
                existing.rust_version = rust_version

    # Index declared package dependencies for requirement strings and optional flags
    decl_by_pkg: dict[str, list[dict[str, Any]]] = {
        pkg_id: [
            cast(dict[str, Any], d) for d in _as_list(p.get("dependencies")) if isinstance(d, dict)
        ]
        for pkg_id, p in pkg_by_id.items()
    }
    default_extern_by_id: dict[str, str] = {
        pkg_id: _default_extern_name(p) for pkg_id, p in pkg_by_id.items()
    }

    def lookup_decl(
        src_id: str,
        dst_name: str,
        default_extern: str,
        extern_name: str,
        raw_kind: str | None,
        condition: str | None,
    ) -> tuple[str | None, bool]:
        decls = decl_by_pkg.get(src_id, [])
        kind_norm = raw_kind if raw_kind in ("dev", "build") else None

        def matches(d: dict[str, Any], *, exact_target: bool) -> bool:
            if str(d.get("name") or "") != dst_name:
                return False
            d_kind = d.get("kind")
            d_kind_norm = d_kind if d_kind in ("dev", "build") else None
            if d_kind_norm != kind_norm:
                return False
            rename = d.get("rename")
            expected_extern = (
                str(rename).replace("-", "_")
                if isinstance(rename, str) and rename
                else default_extern
            )
            if extern_name and expected_extern != extern_name:
                return False
            return not (exact_target and d.get("target") != condition)

        matched = [d for d in decls if matches(d, exact_target=True)]
        if not matched:
            matched = [d for d in decls if matches(d, exact_target=False)]
        if not matched:
            return None, False
        req = next(
            (str(d["req"]) for d in matched if isinstance(d.get("req"), str) and d["req"]),
            None,
        )
        all_optional = all(bool(d.get("optional", False)) for d in matched)
        return req, all_optional

    edges_by_key: dict[tuple[str, str, EdgeScope, str, str], DepEdge] = {}

    def add_edge(edge: DepEdge) -> None:
        key = edge.dedup_key()
        prev = edges_by_key.get(key)
        if prev is None:
            edges_by_key[key] = edge
        elif prev.requirement is None and edge.requirement is not None:
            prev.requirement = edge.requirement

    for rnode in resolve_nodes:
        src_id = str(rnode["id"])
        src_purl = id_to_purl.get(src_id)
        if not src_purl:
            continue

        raw_rdeps = rnode.get("deps")
        if isinstance(raw_rdeps, list):
            for rdep_raw in cast(list[Any], raw_rdeps):
                if not isinstance(rdep_raw, dict):
                    continue
                rdep = cast(dict[str, Any], rdep_raw)
                dst_id = str(rdep.get("pkg") or "")
                dst_purl = id_to_purl.get(dst_id)
                dst_pkg = pkg_by_id.get(dst_id)
                if not dst_purl or dst_pkg is None:
                    continue
                dst_name = str(dst_pkg.get("name") or "")
                extern_name = str(rdep.get("name") or "")
                default_extern = default_extern_by_id.get(dst_id, dst_name.replace("-", "_"))
                renamed_as = (
                    extern_name if (extern_name and extern_name != default_extern) else None
                )

                raw_kinds = _as_list(rdep.get("dep_kinds"))
                dep_kinds: list[dict[str, Any]] = (
                    [cast(dict[str, Any], dk) for dk in raw_kinds if isinstance(dk, dict)]
                    if raw_kinds
                    else [{"kind": None, "target": None}]
                )
                for dk in dep_kinds:
                    raw_kind_val = dk.get("kind")
                    raw_kind = str(raw_kind_val) if isinstance(raw_kind_val, str) else None
                    cond_val = dk.get("target")
                    condition = str(cond_val) if isinstance(cond_val, str) and cond_val else None
                    req, is_opt = lookup_decl(
                        src_id, dst_name, default_extern, extern_name, raw_kind, condition
                    )
                    if raw_kind == "build":
                        scope: EdgeScope = "build"
                    elif raw_kind == "dev":
                        scope = "dev"
                    elif is_opt:
                        scope = "optional"
                    else:
                        scope = "runtime"
                    add_edge(
                        DepEdge(
                            source=src_purl,
                            target=dst_purl,
                            scope=scope,
                            requirement=req,
                            condition=condition,
                            renamed_as=renamed_as,
                        )
                    )
        else:
            # Legacy resolve.nodes[].dependencies fallback (list of package ID strings)
            for dep_id_raw in _as_list(rnode.get("dependencies")):
                dst_purl = id_to_purl.get(str(dep_id_raw))
                if dst_purl:
                    add_edge(DepEdge(source=src_purl, target=dst_purl, scope="runtime"))

    return sorted(set(roots)), nodes, list(edges_by_key.values()), warnings


def _parse_lock_dep_spec(spec: str) -> tuple[str, str | None, str | None]:
    """Parse a Cargo.lock dependency string (v1-v4) into ``(name, version, source)``."""
    s = spec.strip()
    source: str | None = None
    if " (" in s and s.endswith(")"):
        head, tail = s.split(" (", 1)
        source = tail[:-1].strip()
        s = head.strip()
    parts = s.split()
    if not parts:
        return "", None, source
    if len(parts) >= 2:
        return parts[0], parts[1], source
    return parts[0], None, source


@dataclass(slots=True)
class _CargoDecl:
    actual_pkg: str
    scope: EdgeScope
    requirement: str | None
    condition: str | None
    renamed_as: str | None


def _extract_toml_dep_table(
    table: dict[str, Any],
    *,
    base_scope: EdgeScope,
    condition: str | None,
    workspace_deps: dict[str, Any],
) -> list[_CargoDecl]:
    out: list[_CargoDecl] = []
    for alias, raw_val in table.items():
        if isinstance(raw_val, str):
            out.append(
                _CargoDecl(
                    actual_pkg=alias,
                    scope=base_scope,
                    requirement=raw_val,
                    condition=condition,
                    renamed_as=None,
                )
            )
            continue
        if not isinstance(raw_val, dict):
            continue

        val = cast(dict[str, Any], raw_val)
        ws_pkg: str | None = None
        ws_ver: str | None = None
        if val.get("workspace"):
            ws_entry = workspace_deps.get(alias)
            if isinstance(ws_entry, str):
                ws_ver = ws_entry
            elif isinstance(ws_entry, dict):
                ws_dict = cast(dict[str, Any], ws_entry)
                if isinstance(ws_dict.get("package"), str):
                    ws_pkg = str(ws_dict["package"])
                if isinstance(ws_dict.get("version"), str):
                    ws_ver = str(ws_dict["version"])

        pkg_val = val.get("package")
        actual_pkg = str(pkg_val) if isinstance(pkg_val, str) and pkg_val else (ws_pkg or alias)
        ver_val = val.get("version")
        req = str(ver_val) if isinstance(ver_val, str) and ver_val else ws_ver
        is_opt = bool(val.get("optional", False))
        scope: EdgeScope = "optional" if (base_scope == "runtime" and is_opt) else base_scope
        renamed_as = alias.replace("-", "_") if actual_pkg != alias else None
        out.append(
            _CargoDecl(
                actual_pkg=actual_pkg,
                scope=scope,
                requirement=req,
                condition=condition,
                renamed_as=renamed_as,
            )
        )
    return out


def _resolve_ws_field(pkg_tbl: dict[str, Any], ws_pkg: dict[str, Any], key: str) -> str | None:
    val = pkg_tbl.get(key)
    if isinstance(val, str) and val.strip():
        return val.strip()
    if isinstance(val, dict) and cast(dict[str, Any], val).get("workspace"):
        inherited = ws_pkg.get(key)
        if isinstance(inherited, str) and inherited.strip():
            return inherited.strip()
    return None


def _load_workspace_manifests(
    workspace_dir: Path,
    *,
    repo_root: Path | None = None,
) -> tuple[dict[str, dict[str, str | None]], dict[str, dict[str, list[_CargoDecl]]]]:
    """Read workspace root and member ``Cargo.toml`` files strictly inside ``repo_root``.

    Returns ``(member_meta_by_name, decls_by_member_and_dep_pkg)``.
    """
    member_meta: dict[str, dict[str, str | None]] = {}
    decls: dict[str, dict[str, list[_CargoDecl]]] = defaultdict(lambda: defaultdict(list))

    boundary = (repo_root if repo_root is not None else workspace_dir).resolve()
    root_toml_path = safe_contained_path(workspace_dir, "Cargo.toml", boundary=boundary)
    if root_toml_path is None:
        return member_meta, decls

    root_text = read_contained_text(root_toml_path, boundary=boundary)
    if root_text is None:
        return member_meta, decls
    try:
        root_toml = tomllib.loads(root_text)
    except tomllib.TOMLDecodeError:
        return member_meta, decls

    ws = _as_dict(root_toml.get("workspace"))
    ws_deps = _as_dict(ws.get("dependencies"))
    ws_pkg = _as_dict(ws.get("package"))

    exclude_patterns = [str(e) for e in _as_list(ws.get("exclude")) if isinstance(e, str)]
    excluded_dirs: set[Path] = set()
    for pat in exclude_patterns:
        if any(ch in pat for ch in "*?["):
            if not _is_safe_workspace_glob(pat):
                continue
            for p in workspace_dir.glob(pat):
                try:
                    rp = p.resolve()
                except (OSError, RuntimeError):
                    continue
                if rp.is_relative_to(boundary):
                    excluded_dirs.add(rp)
        else:
            safe_exc = safe_contained_path(workspace_dir, pat, boundary=boundary)
            if safe_exc is not None:
                excluded_dirs.add(safe_exc)

    manifest_paths: list[Path] = []
    if isinstance(root_toml.get("package"), dict):
        manifest_paths.append(root_toml_path)

    for raw_member in _as_list(ws.get("members")):
        if not isinstance(raw_member, str):
            continue
        candidates: list[Path] = []
        if any(ch in raw_member for ch in "*?["):
            if not _is_safe_workspace_glob(raw_member):
                continue
            for p in sorted(workspace_dir.glob(raw_member)):
                try:
                    rp = p.resolve()
                except (OSError, RuntimeError):
                    continue
                if rp.is_relative_to(boundary):
                    candidates.append(rp)
        else:
            safe_cand = safe_contained_path(workspace_dir, raw_member, boundary=boundary)
            if safe_cand is not None:
                candidates.append(safe_cand)

        for cand_dir in candidates:
            if cand_dir in excluded_dirs:
                continue
            cand_toml = safe_contained_path(cand_dir, "Cargo.toml", boundary=boundary)
            if cand_toml is not None and cand_toml.is_file() and cand_toml != root_toml_path:
                manifest_paths.append(cand_toml)

    seen_paths: set[Path] = set()
    for mp in manifest_paths:
        rp = mp.resolve()
        if rp in seen_paths or not rp.is_relative_to(boundary):
            continue
        seen_paths.add(rp)
        mtext = read_contained_text(rp, boundary=boundary)
        if mtext is None:
            continue
        try:
            mt = tomllib.loads(mtext)
        except tomllib.TOMLDecodeError:
            continue
        pkg_tbl = _as_dict(mt.get("package"))
        if not isinstance(pkg_tbl.get("name"), str):
            continue
        pkg_name = str(pkg_tbl["name"])
        member_meta[pkg_name] = {
            "license": _resolve_ws_field(pkg_tbl, ws_pkg, "license"),
            "repository": _resolve_ws_field(pkg_tbl, ws_pkg, "repository")
            or _resolve_ws_field(pkg_tbl, ws_pkg, "homepage"),
            "description": _resolve_ws_field(pkg_tbl, ws_pkg, "description"),
            "rust_version": _resolve_ws_field(pkg_tbl, ws_pkg, "rust-version"),
        }

        sections: list[tuple[dict[str, Any], EdgeScope, str | None]] = []
        for sec_key, scope in _CARGO_SECTION_SCOPES:
            sec_tbl = _as_dict(mt.get(sec_key))
            if sec_tbl:
                sections.append((sec_tbl, scope, None))

        target_tbl = _as_dict(mt.get("target"))
        for cfg_key, cfg_val in target_tbl.items():
            cfg_dict = _as_dict(cfg_val)
            if not cfg_dict:
                continue
            for sec_key, scope in _CARGO_SECTION_SCOPES:
                sub = _as_dict(cfg_dict.get(sec_key))
                if sub:
                    sections.append((sub, scope, str(cfg_key)))

        for sec_tbl, scope, cond in sections:
            for d in _extract_toml_dep_table(
                sec_tbl,
                base_scope=scope,
                condition=cond,
                workspace_deps=ws_deps,
            ):
                decls[pkg_name][d.actual_pkg].append(d)

    return member_meta, decls


def _parse_cargo_lock_fallback(
    lock_path: Path,
    *,
    rel_lock: str,
    repo_root: Path,
) -> tuple[list[str], dict[str, DepNode], list[DepEdge], list[str]]:
    warnings: list[str] = []
    lock_text = read_contained_text(lock_path, boundary=repo_root)
    if lock_text is None:
        raise ValueError(
            f"Refusing to read Cargo.lock at {rel_lock}: outside repository boundary, "
            f"unreadable, or exceeds {MAX_LOCKFILE_BYTES} bytes"
        )
    lock_data = tomllib.loads(lock_text)

    raw_packages: list[dict[str, Any]] = []
    # Support legacy Cargo.lock v1 [root] table alongside [[package]]
    root_tbl = _as_dict(lock_data.get("root"))
    if isinstance(root_tbl.get("name"), str):
        raw_packages.append(root_tbl)
    for item in _as_list(lock_data.get("package")):
        if isinstance(item, dict):
            item_dict = cast(dict[str, Any], item)
            if isinstance(item_dict.get("name"), str):
                raw_packages.append(item_dict)

    member_meta, member_decls = _load_workspace_manifests(lock_path.parent, repo_root=repo_root)
    ws_names = set(member_meta)

    nodes: dict[str, DepNode] = {}
    roots: list[str] = []
    by_name: dict[str, list[tuple[str, dict[str, Any]]]] = defaultdict(list)

    for pkg in raw_packages:
        name = str(pkg["name"])
        version = str(pkg.get("version") or "local")
        purl = make_purl("cargo", name, version)
        source_raw = pkg.get("source")
        source_str = str(source_raw) if isinstance(source_raw, str) else None
        is_ws = (name in ws_names) if ws_names else (source_str is None)
        if is_ws and purl not in roots:
            roots.append(purl)

        meta = member_meta.get(name) or {}
        lic = meta.get("license")
        licenses = [lic] if lic else []
        if purl not in nodes:
            nodes[purl] = DepNode(
                purl=purl,
                ecosystem="cargo",
                name=name,
                version=version,
                is_root=is_ws,
                is_workspace=is_ws,
                licenses=licenses,
                source_repo=meta.get("repository"),
                source_kind=_classify_cargo_source(source_str, is_workspace=is_ws),
                lockfiles=[rel_lock],
                description=meta.get("description"),
                rust_version=meta.get("rust_version"),
            )
        by_name[name].append((purl, pkg))

    def resolve_targets(dep_spec: str) -> list[tuple[str, str, str]]:
        d_name, d_ver, d_src = _parse_lock_dep_spec(dep_spec)
        if not d_name:
            return []
        cands = by_name.get(d_name, [])
        if d_ver:
            narrowed = [(p, pk) for p, pk in cands if str(pk.get("version") or "") == d_ver]
            if narrowed:
                cands = narrowed
        if d_src:
            narrowed = [(p, pk) for p, pk in cands if str(pk.get("source") or "") == d_src]
            if narrowed:
                cands = narrowed
        return [(p, str(pk["name"]), str(pk.get("version") or "")) for p, pk in cands]

    edges_by_key: dict[tuple[str, str, EdgeScope, str, str], DepEdge] = {}

    def add_edge(edge: DepEdge) -> None:
        key = edge.dedup_key()
        prev = edges_by_key.get(key)
        if prev is None:
            edges_by_key[key] = edge
        elif prev.requirement is None and edge.requirement is not None:
            prev.requirement = edge.requirement

    for pkg in raw_packages:
        src_name = str(pkg["name"])
        src_ver = str(pkg.get("version") or "local")
        src_purl = make_purl("cargo", src_name, src_ver)
        src_decls = member_decls.get(src_name)

        raw_deps = _as_list(pkg.get("dependencies"))
        resolved_all: list[tuple[str, str, str]] = []
        dep_ver_counts: dict[str, set[str]] = defaultdict(set)
        for dep_spec in raw_deps:
            if not isinstance(dep_spec, str):
                continue
            for tgt_purl, tgt_name, tgt_ver in resolve_targets(dep_spec):
                resolved_all.append((tgt_purl, tgt_name, tgt_ver))
                dep_ver_counts[tgt_name].add(tgt_ver)

        for tgt_purl, tgt_name, tgt_ver in resolved_all:
            matched_decls = src_decls.get(tgt_name, []) if src_decls else []
            if matched_decls and len(dep_ver_counts[tgt_name]) > 1 and tgt_ver:
                ver_parts = tgt_ver.split(".")
                tgt_major = ver_parts[0]
                prefix_key = (
                    ".".join(ver_parts[:2])
                    if tgt_major == "0" and len(ver_parts) >= 2
                    else tgt_major
                )
                narrowed = [
                    d
                    for d in matched_decls
                    if d.requirement
                    and (
                        _REQ_OP_PREFIX_RE.sub("", d.requirement).startswith(f"{prefix_key}.")
                        or _REQ_OP_PREFIX_RE.sub("", d.requirement) == prefix_key
                    )
                ]
                if narrowed:
                    matched_decls = narrowed
            if matched_decls:
                for d in matched_decls:
                    add_edge(
                        DepEdge(
                            source=src_purl,
                            target=tgt_purl,
                            scope=d.scope,
                            requirement=d.requirement,
                            condition=d.condition,
                            renamed_as=d.renamed_as,
                        )
                    )
            else:
                add_edge(DepEdge(source=src_purl, target=tgt_purl, scope="runtime"))

    return sorted(set(roots)), nodes, list(edges_by_key.values()), warnings


def parse_cargo_workspace(
    lock_path: Path,
    *,
    repo_root: Path,
    use_cargo_metadata: bool = False,
    target_platform: str | None = None,
    metadata_json: dict[str, Any] | None = None,
) -> tuple[list[str], dict[str, DepNode], list[DepEdge], list[str]]:
    """Extract a Cargo workspace dependency graph.

    Defaults to safe, zero-subprocess ``Cargo.lock`` + ``Cargo.toml`` parsing.
    Uses ``metadata_json`` (if provided) or runs ``cargo metadata --locked --offline``
    inside an isolated empty temporary directory with a minimal allowlisted environment
    only when ``use_cargo_metadata=True`` is explicitly enabled.
    """
    rel_lock = _rel_lockfile(lock_path, repo_root)

    if metadata_json is not None:
        return _parse_metadata_json(metadata_json, rel_lock=rel_lock)

    fallback_reason: str | None = None
    manifest_path = safe_contained_path(lock_path.parent, "Cargo.toml", boundary=repo_root)

    if not use_cargo_metadata:
        fallback_reason = "cargo metadata disabled; parsed Cargo.lock + Cargo.toml in fallback mode"
    elif manifest_path is None or not manifest_path.is_file():
        fallback_reason = (
            f"sibling Cargo.toml missing for {rel_lock}; parsed Cargo.lock in fallback mode"
        )
    else:
        safe_target = _validate_cargo_target_platform(target_platform) if target_platform else None
        cargo_bin = shutil.which("cargo")
        if cargo_bin is None:
            fallback_reason = (
                "cargo binary not found on PATH; parsed Cargo.lock + Cargo.toml in fallback mode"
            )
        else:
            cmd = [
                cargo_bin,
                "metadata",
                "--manifest-path",
                str(manifest_path),
                "--format-version",
                "1",
                "--locked",
                "--offline",
            ]
            if safe_target:
                cmd.extend(["--filter-platform", safe_target])
            try:
                with tempfile.TemporaryDirectory(prefix="vizz-cargo-meta-") as safe_cwd:
                    proc = subprocess.run(
                        cmd,
                        cwd=safe_cwd,
                        env=_build_safe_cargo_env(),
                        capture_output=True,
                        text=True,
                        check=False,
                        timeout=60,
                    )
                if proc.returncode == 0 and proc.stdout.strip():
                    loaded = json.loads(proc.stdout)
                    if isinstance(loaded, dict):
                        return _parse_metadata_json(cast(dict[str, Any], loaded), rel_lock=rel_lock)
                    fallback_reason = (
                        "cargo metadata returned non-object JSON; "
                        "parsed Cargo.lock + Cargo.toml in fallback mode"
                    )
                else:
                    err_line = (proc.stderr or "").strip().splitlines()
                    detail = f": {err_line[0][:120]}" if err_line else ""
                    fallback_reason = (
                        f"cargo metadata --locked --offline exited {proc.returncode}{detail}; "
                        "parsed Cargo.lock + Cargo.toml in fallback mode"
                    )
            except (OSError, subprocess.TimeoutExpired, json.JSONDecodeError) as exc:
                fallback_reason = (
                    f"cargo metadata unavailable ({exc}); "
                    "parsed Cargo.lock + Cargo.toml in fallback mode"
                )

    roots, nodes, edges, warnings = _parse_cargo_lock_fallback(
        lock_path, rel_lock=rel_lock, repo_root=repo_root
    )
    if fallback_reason:
        warnings.insert(0, fallback_reason)
    return roots, nodes, edges, warnings


def _normalize_deny_crate_spec(raw: str) -> str | None:
    """Extract a canonical ``pkg:cargo/<name>`` exemption from a cargo-deny crate spec."""
    s = raw.strip()
    if not s:
        return None
    if s.startswith(("http://", "https://", "git+", "registry+", "sparse+")):
        return None
    if s.startswith("pkg:"):
        return s.rsplit("@", 1)[0] if "@" in s else s
    # Strip optional version suffix: "crate@1.0.0", "crate:1.0.0", "crate=1.0.0", "crate 1.0.0"
    for sep in ("@", ":", "=", " "):
        if sep in s:
            s = s.split(sep, 1)[0].strip()
    if not s or not _CRATE_NAME_RE.match(s):
        return None
    return f"pkg:cargo/{s}"


def _collect_deny_exempt_entries(val: Any, out: set[str]) -> None:
    """Collect crate exemptions from a TOML string, list of strings/dicts, or dict."""
    if isinstance(val, str):
        hit = _normalize_deny_crate_spec(val)
        if hit is not None:
            out.add(hit)
        return
    if isinstance(val, dict):
        d = cast(dict[str, Any], val)
        # Single crate entry dict: { name = "foo" } or { crate = "foo@1.0" }
        if "name" in d or "crate" in d:
            raw_spec = d.get("crate") or d.get("name")
            if isinstance(raw_spec, str):
                hit = _normalize_deny_crate_spec(raw_spec)
                if hit is not None:
                    out.add(hit)
            return
        # Table mapping crate name -> policy value (e.g. [exclude-newer-package])
        for k, v in d.items():
            if v is None:
                continue
            hit = _normalize_deny_crate_spec(str(k))
            if hit is not None:
                out.add(hit)
        return
    if isinstance(val, list):
        for item in _as_list(val):
            _collect_deny_exempt_entries(item, out)


def read_deny_cool_off_exemptions(repo_root: Path) -> list[str]:
    """Read cool-off crate exemptions from ``deny.toml`` files under ``repo_root``.

    Inspects ``deny.toml`` at ``repo_root`` and subdirectories (up to depth 4,
    skipping build/cache directories) for ``exclude-newer-package``,
    ``[cool-off]``, and ``[advisories]`` / ``[bans]`` / ``[sources]`` cool-off
    allow/exempt entries without failing on or misinterpreting standard
    ``cargo-deny`` configurations.
    """
    resolved_root = repo_root.resolve()
    if not resolved_root.exists() or not resolved_root.is_dir():
        return []

    found: set[str] = set()
    max_depth = 4

    for dirpath, dirnames, filenames in os.walk(resolved_root, followlinks=False):
        cur = Path(dirpath)
        depth = len(cur.relative_to(resolved_root).parts)
        if depth >= max_depth:
            dirnames[:] = []
        else:
            dirnames[:] = sorted(d for d in dirnames if d not in _SKIP_CONFIG_DIRS)
        if "deny.toml" not in filenames:
            continue

        deny_path = cur / "deny.toml"
        try:
            with deny_path.open("rb") as f:
                data = tomllib.load(f)
        except (OSError, tomllib.TOMLDecodeError):
            continue

        # Top-level cool-off keys and [cool-off] / [cool_off] tables
        for key in _DENY_COOL_OFF_KEYS:
            if key in data:
                _collect_deny_exempt_entries(data[key], found)
        for sub_name in _DENY_COOL_OFF_SUBTABLES:
            sub_tbl = _as_dict(data.get(sub_name))
            for sub_key in _DENY_COOL_OFF_SUBKEYS:
                if sub_key in sub_tbl:
                    _collect_deny_exempt_entries(sub_tbl[sub_key], found)

        # Section-scoped cool-off entries in [advisories], [bans], [sources]
        for sec_name in ("advisories", "bans", "sources"):
            sec_tbl = _as_dict(data.get(sec_name))
            if not sec_tbl:
                continue
            for key in _DENY_COOL_OFF_KEYS:
                if key in sec_tbl:
                    _collect_deny_exempt_entries(sec_tbl[key], found)
            for sub_name in _DENY_COOL_OFF_SUBTABLES:
                sub_tbl = _as_dict(sec_tbl.get(sub_name))
                for sub_key in _DENY_COOL_OFF_SUBKEYS:
                    if sub_key in sub_tbl:
                        _collect_deny_exempt_entries(sub_tbl[sub_key], found)

            # Standard cargo-deny [sources] uses allow-registry / allow-git / allow-org;
            # a bare [sources].allow list with crate names is a custom cool-off allowlist.
            if sec_name == "sources" and "allow" in sec_tbl:
                _collect_deny_exempt_entries(sec_tbl["allow"], found)

            # In [bans].allow, only include entries explicitly annotated for cool-off/first-party
            if sec_name == "bans" and isinstance(sec_tbl.get("allow"), list):
                for item in _as_list(sec_tbl["allow"]):
                    if isinstance(item, dict):
                        item_d = cast(dict[str, Any], item)
                        reason = str(item_d.get("reason") or "")
                        if _COOL_OFF_REASON_RE.search(reason):
                            _collect_deny_exempt_entries(item_d, found)

    return sorted(found)


__all__ = ["parse_cargo_workspace", "read_deny_cool_off_exemptions"]
