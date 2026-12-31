"""Python lockfile dependency graph extractors (``uv.lock``, ``poetry.lock``, ``pdm.lock``).

- ``parse_uv_lock``: Parses ``uv.lock`` (``version = 1``) plus sibling
  ``pyproject.toml`` using stdlib ``tomllib``. Handles dynamic-version editable
  roots omitting ``version``, PEP 503 name normalization, multi-version universal
  forks, exact three-way root scope separation (``runtime`` / ``optional[extra]`` /
  ``dev`` or ``build``), PEP 508 markers, upload timestamps, wheel URLs, and
  single target-platform wheel size selection.
- ``parse_poetry_lock``: Parses Poetry 1.x (``category``) and Poetry 2.x
  (``groups``) ``poetry.lock`` plus sibling ``pyproject.toml`` (both
  ``[tool.poetry.*]`` and PEP 621 ``[project.*]``), resolving
  ``[package.dependencies]`` and ``[package.extras]`` with PEP 503 normalization.
- ``parse_pdm_lock``: Parses PDM ``pdm.lock`` plus sibling ``pyproject.toml``,
  extracting PEP 508 dependency targets, extras, environment markers, and exact
  runtime/dev/build/optional scopes.
- ``read_uv_cool_off_exemptions``: Scans ``uv.toml`` and ``pyproject.toml`` for
  ``exclude-newer-package`` keys, returning canonical ``pkg:pypi/<norm_name>``
  exemptions.
"""

from __future__ import annotations

import os
import platform
import re
import sys
import tomllib
from collections import defaultdict
from pathlib import Path
from typing import Any, cast

from vizz.deps.models import (
    DepEdge,
    DepNode,
    EdgeScope,
    make_purl,
    normalize_iso_microseconds,
    normalize_pypi_name,
)
from vizz.deps.walk import MAX_LOCKFILE_BYTES, read_contained_text, safe_contained_path

_PEP508_HEAD_RE = re.compile(
    r"^\s*([A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?)\s*(?:\[([^\]]*)\])?\s*(.*)$"
)
_EXTRA_MARKER_RE = re.compile(r"""\bextra\s*==\s*['"]([A-Za-z0-9_.-]+)['"]""")
_SYS_PLATFORM_EQ_RE = re.compile(r"""sys_platform\s*==\s*['"]([A-Za-z0-9_.-]+)['"]""")
_SYS_PLATFORM_NE_RE = re.compile(r"""sys_platform\s*!=\s*['"]([A-Za-z0-9_.-]+)['"]""")
_OS_NAME_EQ_RE = re.compile(r"""os_name\s*==\s*['"]([A-Za-z0-9_.-]+)['"]""")
_VER_NUM_RE = re.compile(r"^\s*v?(\d+(?:\.\d+)*)")
_CLAUSE_RE = re.compile(r"^\s*(==|!=|>=|<=|~=|===|>|<|\^|~)?\s*(.+?)\s*$")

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


def _as_dict(val: Any) -> dict[str, Any]:
    return cast(dict[str, Any], val) if isinstance(val, dict) else {}


def _as_list(val: Any) -> list[Any]:
    return cast(list[Any], val) if isinstance(val, list) else []


def _rel_lockfile(lock_path: Path, repo_root: Path) -> str:
    try:
        return lock_path.resolve().relative_to(repo_root.resolve()).as_posix()
    except ValueError:
        return lock_path.name


def _resolve_target_platform(target_platform: str | None) -> tuple[str, str, bool]:
    """Normalize a target platform string (or host) to ``(os_family, arch, prefer_musl)``.

    ``os_family`` is one of ``"macosx"``, ``"linux"``, ``"win"``.
    ``arch`` is one of ``"arm64"``, ``"x86_64"``.
    """
    if target_platform:
        low = target_platform.strip().lower()
        prefer_musl = "musl" in low
        if any(tok in low for tok in ("darwin", "macos", "macosx")):
            os_fam = "macosx"
        elif any(tok in low for tok in ("win32", "win64", "win_", "windows", "msvc")):
            os_fam = "win"
        else:
            os_fam = "linux"
        if any(tok in low for tok in ("arm64", "aarch64")):
            arch = "arm64"
        elif any(tok in low for tok in ("x86_64", "amd64", "x64")):
            arch = "x86_64"
        else:
            arch = "arm64" if os_fam == "macosx" else "x86_64"
        return os_fam, arch, prefer_musl

    plat = sys.platform.lower()
    mach = platform.machine().lower()
    if plat == "darwin":
        os_fam = "macosx"
    elif plat.startswith("win"):
        os_fam = "win"
    else:
        os_fam = "linux"
    arch = "arm64" if mach in ("arm64", "aarch64") else "x86_64"
    return os_fam, arch, False


def _marker_allows_target(marker: str, os_fam: str) -> bool:
    """Conservatively check simple ``sys_platform`` / ``os_name`` markers against target OS."""
    expected_sys = {"macosx": "darwin", "linux": "linux", "win": "win32"}.get(os_fam, "linux")
    expected_os = "nt" if os_fam == "win" else "posix"

    branches = re.split(r"\bor\b", marker)
    for branch in branches:
        branch_ok = True
        for m in _SYS_PLATFORM_EQ_RE.finditer(branch):
            if m.group(1) != expected_sys:
                branch_ok = False
                break
        if branch_ok:
            for m in _SYS_PLATFORM_NE_RE.finditer(branch):
                if m.group(1) == expected_sys:
                    branch_ok = False
                    break
        if branch_ok:
            for m in _OS_NAME_EQ_RE.finditer(branch):
                if m.group(1) != expected_os:
                    branch_ok = False
                    break
        if branch_ok:
            return True
    return False


def _score_wheel(url: str, *, os_fam: str, arch: str, prefer_musl: bool) -> int:
    """Score a wheel URL for single target-platform selection (higher is better)."""
    filename = url.rsplit("/", 1)[-1]
    if not filename.endswith(".whl"):
        return -1000
    stem = filename[:-4]
    parts = stem.split("-")
    if len(parts) < 3:
        return 0
    py_tag, abi_tag, plat_tag = parts[-3], parts[-2], parts[-1]

    if plat_tag == "any":
        return 1000

    is_freethreaded = bool(re.search(r"cp3\d+t$", abi_tag))
    ft_penalty = -200 if is_freethreaded else 0

    host_cp = f"cp{sys.version_info.major}{sys.version_info.minor}"
    if abi_tag in (host_cp, "abi3", "none"):
        abi_bonus = 40
    elif abi_tag.startswith("cp3"):
        abi_bonus = 20
    else:
        abi_bonus = 0

    if os_fam == "macosx":
        if "macosx" in plat_tag:
            if arch == "arm64":
                if "arm64" in plat_tag:
                    return 900 + abi_bonus + ft_penalty
                if "universal2" in plat_tag:
                    return 850 + abi_bonus + ft_penalty
            elif arch == "x86_64":
                if "x86_64" in plat_tag:
                    return 900 + abi_bonus + ft_penalty
                if "universal2" in plat_tag:
                    return 850 + abi_bonus + ft_penalty
    elif os_fam == "linux":
        want_arch = "aarch64" if arch == "arm64" else "x86_64"
        if want_arch in plat_tag:
            is_glibc_linux = "manylinux" in plat_tag or any(
                seg.startswith("linux_") for seg in plat_tag.split(".")
            )
            if prefer_musl and "musllinux" in plat_tag:
                return 900 + abi_bonus + ft_penalty
            if not prefer_musl and is_glibc_linux and "musllinux" not in plat_tag:
                return 900 + abi_bonus + ft_penalty
            if "musllinux" in plat_tag or is_glibc_linux:
                return 820 + abi_bonus + ft_penalty
    elif os_fam == "win":
        want_win = "win_arm64" if arch == "arm64" else "win_amd64"
        if want_win in plat_tag:
            return 900 + abi_bonus + ft_penalty

    if "manylinux" in plat_tag and "x86_64" in plat_tag:
        return 300 + abi_bonus + ft_penalty
    if "macosx" in plat_tag and "arm64" in plat_tag:
        return 280 + abi_bonus + ft_penalty
    if py_tag.startswith("py"):
        return 150 + ft_penalty
    return 100 + ft_penalty


def _select_wheel(
    wheels: list[dict[str, Any]],
    *,
    os_fam: str,
    arch: str,
    prefer_musl: bool,
) -> dict[str, Any] | None:
    if not wheels:
        return None
    best_wheel: dict[str, Any] | None = None
    best_score = -10_000
    for w in wheels:
        url = str(w.get("url") or "")
        score = _score_wheel(url, os_fam=os_fam, arch=arch, prefer_musl=prefer_musl)
        if score > best_score:
            best_score = score
            best_wheel = w
    return best_wheel


def _extract_pyproject_info(
    pyproject_path: Path,
    *,
    boundary: Path,
) -> tuple[dict[str, Any], dict[str, str]]:
    """Read sibling ``pyproject.toml`` metadata and direct requirement specifiers."""
    text = read_contained_text(pyproject_path, boundary=boundary)
    if text is None:
        return {}, {}
    try:
        data = tomllib.loads(text)
    except tomllib.TOMLDecodeError:
        return {}, {}

    project = _as_dict(data.get("project"))
    reqs: dict[str, str] = {}

    def record_spec_list(items: Any) -> None:
        for item in _as_list(items):
            if not isinstance(item, str):
                continue
            head = item.split(";", 1)[0].strip()
            m = _PEP508_HEAD_RE.match(head)
            if not m:
                continue
            norm = normalize_pypi_name(m.group(1))
            spec = m.group(3).strip()
            if spec and norm not in reqs:
                reqs[norm] = spec

    record_spec_list(project.get("dependencies"))
    for deps in _as_dict(project.get("optional-dependencies")).values():
        record_spec_list(deps)
    for deps in _as_dict(data.get("dependency-groups")).values():
        record_spec_list(deps)
    return project, reqs


def _classify_uv_source(source: dict[str, Any], *, is_workspace: bool) -> str:
    if is_workspace:
        return "workspace"
    if "registry" in source:
        return "registry"
    if "git" in source:
        return "git"
    if "path" in source or "directory" in source or "editable" in source:
        return "path"
    if "url" in source:
        return "url"
    return "registry"


def _extract_pkg_req_map(pkg: dict[str, Any]) -> dict[str, str]:
    """Read requirement specifiers recorded under ``[package.metadata]`` in ``uv.lock``."""
    out: dict[str, str] = {}
    meta = _as_dict(pkg.get("metadata"))
    if not meta:
        return out
    for raw_entry in _as_list(meta.get("requires-dist")):
        entry = _as_dict(raw_entry)
        name_val = entry.get("name")
        spec_val = entry.get("specifier")
        if isinstance(name_val, str) and isinstance(spec_val, str) and spec_val:
            out[normalize_pypi_name(name_val)] = spec_val
    for entries in _as_dict(meta.get("requires-dev")).values():
        for raw_entry in _as_list(entries):
            entry = _as_dict(raw_entry)
            name_val = entry.get("name")
            spec_val = entry.get("specifier")
            if isinstance(name_val, str) and isinstance(spec_val, str) and spec_val:
                out.setdefault(normalize_pypi_name(name_val), spec_val)
    return out


def parse_uv_lock(
    lock_path: Path,
    *,
    repo_root: Path,
    target_platform: str | None = None,
) -> tuple[list[str], dict[str, DepNode], list[DepEdge], list[str]]:
    """Parse ``uv.lock`` (v1) and sibling ``pyproject.toml`` into a normalized graph."""
    warnings: list[str] = []
    rel_lock = _rel_lockfile(lock_path, repo_root)
    os_fam, arch, prefer_musl = _resolve_target_platform(target_platform)

    lock_text = read_contained_text(lock_path, boundary=repo_root)
    if lock_text is None:
        raise ValueError(
            f"Refusing to read uv.lock at {rel_lock}: outside repository boundary, "
            f"unreadable, or exceeds {MAX_LOCKFILE_BYTES} bytes"
        )
    lock_data = tomllib.loads(lock_text)

    lock_version = lock_data.get("version")
    if lock_version != 1:
        warnings.append(
            f"Unexpected uv.lock version {lock_version!r} in {rel_lock}; parsing best-effort"
        )

    requires_python_global = (
        str(lock_data["requires-python"])
        if isinstance(lock_data.get("requires-python"), str)
        else None
    )

    safe_pyproject = safe_contained_path(lock_path.parent, "pyproject.toml", boundary=repo_root)
    project_tbl, pyproject_reqs = (
        _extract_pyproject_info(safe_pyproject, boundary=repo_root)
        if safe_pyproject is not None
        else ({}, {})
    )
    pyproject_name = (
        normalize_pypi_name(str(project_tbl["name"]))
        if isinstance(project_tbl.get("name"), str)
        else None
    )

    manifest_tbl = _as_dict(lock_data.get("manifest"))
    manifest_members = {
        normalize_pypi_name(str(m))
        for m in _as_list(manifest_tbl.get("members"))
        if isinstance(m, str)
    }

    raw_packages: list[dict[str, Any]] = [
        cast(dict[str, Any], p)
        for p in _as_list(lock_data.get("package"))
        if isinstance(p, dict) and cast(dict[str, Any], p).get("name")
    ]

    nodes: dict[str, DepNode] = {}
    roots: list[str] = []
    by_name: dict[str, list[tuple[str, dict[str, Any]]]] = defaultdict(list)

    for pkg in raw_packages:
        norm_name = normalize_pypi_name(str(pkg["name"]))
        raw_ver = pkg.get("version")
        version = str(raw_ver).strip() if isinstance(raw_ver, str) and raw_ver.strip() else "local"
        purl = make_purl("pypi", norm_name, version)

        source = _as_dict(pkg.get("source"))
        is_ws = "editable" in source or "virtual" in source or norm_name in manifest_members
        if is_ws and purl not in roots:
            roots.append(purl)

        wheels: list[dict[str, Any]] = [
            cast(dict[str, Any], w) for w in _as_list(pkg.get("wheels")) if isinstance(w, dict)
        ]
        sdist_raw = pkg.get("sdist")
        sdist: dict[str, Any] | None = (
            cast(dict[str, Any], sdist_raw) if isinstance(sdist_raw, dict) else None
        )
        selected_wheel = _select_wheel(wheels, os_fam=os_fam, arch=arch, prefer_musl=prefer_musl)

        wheel_url: str | None = None
        artifact_bytes: int | None = None
        published_at: str | None = None

        if selected_wheel is not None:
            w_url = selected_wheel.get("url")
            if isinstance(w_url, str):
                wheel_url = w_url
            w_size = selected_wheel.get("size")
            if isinstance(w_size, int):
                artifact_bytes = w_size
            w_ut = selected_wheel.get("upload-time")
            if isinstance(w_ut, str):
                published_at = normalize_iso_microseconds(w_ut)
        elif sdist is not None:
            s_size = sdist.get("size")
            if isinstance(s_size, int):
                artifact_bytes = s_size

        if published_at is None:
            artifacts: list[dict[str, Any]] = [*wheels, *([sdist] if sdist is not None else [])]
            for art in artifacts:
                ut = art.get("upload-time")
                if isinstance(ut, str) and ut:
                    published_at = normalize_iso_microseconds(ut)
                    break

        res_markers = [
            str(m)
            for m in _as_list(pkg.get("resolution-markers"))
            if isinstance(m, str) and m.strip()
        ]
        active_platform = (
            any(_marker_allows_target(m, os_fam) for m in res_markers) if res_markers else True
        )
        active_platform_bytes: int | None = (
            artifact_bytes
            if (active_platform and artifact_bytes is not None)
            else (0 if not active_platform else None)
        )

        description: str | None = None
        source_repo: str | None = None
        licenses: list[str] = []
        requires_python: str | None = requires_python_global if is_ws else None

        if is_ws and pyproject_name == norm_name:
            if isinstance(project_tbl.get("description"), str):
                description = str(project_tbl["description"]).strip() or None
            if isinstance(project_tbl.get("requires-python"), str):
                requires_python = str(project_tbl["requires-python"]).strip() or requires_python
            lic = project_tbl.get("license")
            if isinstance(lic, str) and lic.strip():
                licenses = [lic.strip()]
            elif isinstance(lic, dict):
                lic_text = cast(dict[str, Any], lic).get("text")
                if isinstance(lic_text, str) and lic_text.strip():
                    licenses = [lic_text.strip()]
            urls = _as_dict(project_tbl.get("urls"))
            for key in ("Repository", "Source", "Homepage", "repository", "source", "homepage"):
                uval = urls.get(key)
                if isinstance(uval, str) and uval.strip():
                    source_repo = uval.strip()
                    break

        if purl not in nodes:
            nodes[purl] = DepNode(
                purl=purl,
                ecosystem="pypi",
                name=norm_name,
                version=version,
                is_root=is_ws,
                is_workspace=is_ws,
                artifact_bytes=artifact_bytes,
                active_platform_bytes=active_platform_bytes,
                active_platform=active_platform,
                published_at=published_at,
                licenses=licenses,
                source_repo=source_repo,
                source_kind=_classify_uv_source(source, is_workspace=is_ws),
                lockfiles=[rel_lock],
                wheel_url=wheel_url,
                description=description,
                requires_python=requires_python,
            )
        else:
            existing = nodes[purl]
            prev_active = existing.active_platform
            existing.is_root = existing.is_root or is_ws
            existing.is_workspace = existing.is_workspace or is_ws
            existing.active_platform = prev_active or active_platform
            if active_platform and not prev_active:
                if artifact_bytes is not None:
                    existing.artifact_bytes = artifact_bytes
                    existing.active_platform_bytes = artifact_bytes
                if wheel_url is not None:
                    existing.wheel_url = wheel_url
                if published_at is not None:
                    existing.published_at = published_at
            elif existing.active_platform:
                if existing.artifact_bytes is None and artifact_bytes is not None:
                    existing.artifact_bytes = artifact_bytes
                if existing.active_platform_bytes in (None, 0):
                    if active_platform_bytes is not None and active_platform_bytes > 0:
                        existing.active_platform_bytes = active_platform_bytes
                    elif existing.artifact_bytes is not None:
                        existing.active_platform_bytes = existing.artifact_bytes
                if existing.wheel_url is None and wheel_url is not None:
                    existing.wheel_url = wheel_url
                if existing.published_at is None and published_at is not None:
                    existing.published_at = published_at

        by_name[norm_name].append((purl, pkg))

    if not roots and pyproject_name and pyproject_name in by_name:
        for purl, _ in by_name[pyproject_name]:
            nodes[purl].is_root = True
            nodes[purl].is_workspace = True
            if purl not in roots:
                roots.append(purl)

    def resolve_dep_targets(dep_entry: dict[str, Any]) -> list[str]:
        norm = normalize_pypi_name(str(dep_entry["name"]))
        cands = by_name.get(norm, [])
        if not cands:
            return []
        dep_ver = dep_entry.get("version")
        if isinstance(dep_ver, str) and dep_ver.strip():
            ver_clean = dep_ver.strip()
            narrowed = [
                (p, pk)
                for p, pk in cands
                if (str(pk.get("version") or "").strip() or "local") == ver_clean
            ]
            if narrowed:
                cands = narrowed
        dep_src = dep_entry.get("source")
        if len(cands) > 1 and isinstance(dep_src, dict):
            narrowed = [(p, pk) for p, pk in cands if pk.get("source") == dep_src]
            if narrowed:
                cands = narrowed
        dep_marker = dep_entry.get("marker")
        if len(cands) > 1 and isinstance(dep_marker, str) and dep_marker.strip():
            m_str = dep_marker.strip()
            narrowed = [
                (p, pk) for p, pk in cands if m_str in _as_list(pk.get("resolution-markers"))
            ]
            if narrowed:
                cands = narrowed
        return [p for p, _ in cands]

    edges_by_key: dict[tuple[str, str, EdgeScope, str, str], DepEdge] = {}

    def add_edge(edge: DepEdge) -> None:
        key = edge.dedup_key()
        prev = edges_by_key.get(key)
        if prev is None:
            edges_by_key[key] = edge
        else:
            if prev.requirement is None and edge.requirement is not None:
                prev.requirement = edge.requirement
            if prev.extra is None and edge.extra is not None:
                prev.extra = edge.extra

    for pkg in raw_packages:
        src_name = normalize_pypi_name(str(pkg["name"]))
        raw_ver = pkg.get("version")
        src_ver = str(raw_ver).strip() if isinstance(raw_ver, str) and raw_ver.strip() else "local"
        src_purl = make_purl("pypi", src_name, src_ver)

        req_map = _extract_pkg_req_map(pkg)
        if nodes[src_purl].is_root and pyproject_name == src_name:
            for k, v in pyproject_reqs.items():
                req_map.setdefault(k, v)

        def emit_dep_list(
            dep_list: Any,
            *,
            scope: EdgeScope,
            extra_name: str | None = None,
            _src_purl: str = src_purl,
            _req_map: dict[str, str] = req_map,
        ) -> None:
            for raw_entry in _as_list(dep_list):
                if not isinstance(raw_entry, dict):
                    continue
                dep_entry = cast(dict[str, Any], raw_entry)
                if not dep_entry.get("name"):
                    continue
                dep_norm = normalize_pypi_name(str(dep_entry["name"]))
                marker_raw = dep_entry.get("marker")
                condition = (
                    str(marker_raw).strip()
                    if isinstance(marker_raw, str) and marker_raw.strip()
                    else None
                )
                req = _req_map.get(dep_norm)
                entry_extra = extra_name
                if entry_extra is None and dep_entry.get("extra"):
                    raw_ex = dep_entry["extra"]
                    if isinstance(raw_ex, list):
                        ex_items = _as_list(raw_ex)
                        if ex_items:
                            entry_extra = ",".join(str(x) for x in ex_items)
                    elif isinstance(raw_ex, str):
                        entry_extra = raw_ex
                for tgt_purl in resolve_dep_targets(dep_entry):
                    add_edge(
                        DepEdge(
                            source=_src_purl,
                            target=tgt_purl,
                            scope=scope,
                            requirement=req,
                            condition=condition,
                            extra=entry_extra,
                        )
                    )

        emit_dep_list(pkg.get("dependencies"), scope="runtime")

        for extra_key, dep_list in _as_dict(pkg.get("optional-dependencies")).items():
            emit_dep_list(dep_list, scope="optional", extra_name=str(extra_key))

        for group_key, dep_list in _as_dict(pkg.get("dev-dependencies")).items():
            grp = str(group_key)
            grp_scope: EdgeScope = "build" if grp.lower() == "build" else "dev"
            grp_extra = grp if grp.lower() not in ("dev", "build") else None
            emit_dep_list(dep_list, scope=grp_scope, extra_name=grp_extra)

    return sorted(set(roots)), nodes, list(edges_by_key.values()), warnings


def _parse_pep508_requirement(
    raw: str,
) -> tuple[str, list[str], str | None, str | None] | None:
    """Parse a PEP 508 / Poetry requirement string into ``(norm_name, extras, spec, marker)``."""
    s = raw.strip()
    if not s:
        return None
    head, sep, tail = s.partition(";")
    marker = tail.strip() or None if sep else None
    m = _PEP508_HEAD_RE.match(head.strip())
    if not m:
        return None
    norm_name = normalize_pypi_name(m.group(1))
    extras_raw = m.group(2)
    extras = (
        [normalize_pypi_name(e) for e in extras_raw.split(",") if e.strip()] if extras_raw else []
    )
    spec_raw = m.group(3).strip()
    if len(spec_raw) >= 2 and spec_raw[0] == "(" and spec_raw[-1] == ")":
        spec_raw = spec_raw[1:-1].strip()
    spec = spec_raw or None
    return norm_name, extras, spec, marker


def _parse_version_tuple(version: str) -> tuple[int, ...] | None:
    m = _VER_NUM_RE.match(version)
    if not m:
        return None
    return tuple(int(part) for part in m.group(1).split("."))


def _cmp_ver_tuples(a: tuple[int, ...], b: tuple[int, ...]) -> int:
    max_len = max(len(a), len(b))
    pa = a + (0,) * (max_len - len(a))
    pb = b + (0,) * (max_len - len(b))
    if pa < pb:
        return -1
    if pa > pb:
        return 1
    return 0


def _version_matches_spec(version: str, spec: str) -> bool:
    """Conservatively check whether ``version`` satisfies a PEP 440 / Poetry constraint."""
    s = spec.strip()
    if not s or s == "*" or s.startswith("@"):
        return True
    v_tup = _parse_version_tuple(version)
    if v_tup is None:
        return True

    for raw_clause in s.split(","):
        clause = raw_clause.strip()
        if not clause or clause == "*":
            continue
        m = _CLAUSE_RE.match(clause)
        if not m:
            continue
        op = m.group(1) or "=="
        target_str = m.group(2).strip()
        if target_str.endswith(".*"):
            prefix_tup = _parse_version_tuple(target_str[:-2])
            if prefix_tup is None:
                continue
            matches_prefix = v_tup[: len(prefix_tup)] == prefix_tup
            if op in ("==", "===") and not matches_prefix:
                return False
            if op == "!=" and matches_prefix:
                return False
            continue
        t_tup = _parse_version_tuple(target_str)
        if not t_tup:
            continue
        cmp = _cmp_ver_tuples(v_tup, t_tup)
        if op in ("==", "==="):
            if cmp != 0:
                return False
        elif op == "!=":
            if cmp == 0:
                return False
        elif op == ">=":
            if cmp < 0:
                return False
        elif op == "<=":
            if cmp > 0:
                return False
        elif op == ">":
            if cmp <= 0:
                return False
        elif op == "<":
            if cmp >= 0:
                return False
        elif op == "^":
            # Poetry caret: >= target, < next non-zero major/minor/patch bump
            if cmp < 0:
                return False
            upper: list[int] = list(t_tup)
            bumped = False
            for idx, val in enumerate(upper):
                if val > 0:
                    upper[idx] = val + 1
                    for rest_idx in range(idx + 1, len(upper)):
                        upper[rest_idx] = 0
                    bumped = True
                    break
            if not bumped:
                upper[-1] += 1
            if _cmp_ver_tuples(v_tup, tuple(upper)) >= 0:
                return False
        elif op in ("~", "~="):
            if cmp < 0:
                return False
            t_nums = list(t_tup)
            upper_t = (*t_nums[:-2], t_nums[-2] + 1, 0) if len(t_nums) >= 2 else (t_nums[0] + 1,)
            if _cmp_ver_tuples(v_tup, upper_t) >= 0:
                return False
    return True


def _resolve_python_candidates(
    by_name: dict[str, list[tuple[str, dict[str, Any]]]],
    norm_name: str,
    *,
    spec: str | None = None,
    marker: str | None = None,
) -> list[str]:
    """Resolve a normalized Python dependency name against locked package candidates."""
    cands = by_name.get(norm_name, [])
    if len(cands) <= 1:
        return [p for p, _ in cands]

    narrowed = cands
    if spec:
        ver_matched = [
            (p, pk)
            for p, pk in narrowed
            if _version_matches_spec(str(pk.get("version") or ""), spec)
        ]
        if ver_matched:
            narrowed = ver_matched

    if len(narrowed) > 1 and marker:
        m_clean = marker.strip()
        marker_matched = [
            (p, pk)
            for p, pk in narrowed
            if str(pk.get("markers") or pk.get("marker") or "").strip() == m_clean
        ]
        if marker_matched:
            narrowed = marker_matched

    return [p for p, _ in narrowed]


def _load_pyproject_toml(pyproject_path: Path) -> dict[str, Any]:
    if not pyproject_path.is_file():
        return {}
    try:
        with pyproject_path.open("rb") as f:
            loaded = tomllib.load(f)
        return _as_dict(loaded)
    except (OSError, tomllib.TOMLDecodeError):
        return {}


def _extract_pyproject_root_metadata(
    pyproject: dict[str, Any],
    *,
    lock_path: Path,
    repo_root: Path,
    fallback_requires_python: str | None = None,
) -> tuple[str, str, list[str], str | None, str | None, str | None]:
    """Extract ``(norm_name, version, licenses, description, source_repo, requires_python)``."""
    project = _as_dict(pyproject.get("project"))
    poetry_tbl = _as_dict(_as_dict(pyproject.get("tool")).get("poetry"))

    name_raw = project.get("name") or poetry_tbl.get("name")
    norm_name = normalize_pypi_name(
        str(name_raw).strip()
        if isinstance(name_raw, str) and name_raw.strip()
        else (lock_path.parent.name or repo_root.name or "root")
    )

    ver_raw = project.get("version") or poetry_tbl.get("version")
    version = str(ver_raw).strip() if isinstance(ver_raw, str) and ver_raw.strip() else "local"

    licenses: list[str] = []
    lic_raw = project.get("license") or poetry_tbl.get("license")
    if isinstance(lic_raw, str) and lic_raw.strip():
        licenses = [lic_raw.strip()]
    elif isinstance(lic_raw, dict):
        lic_text = cast(dict[str, Any], lic_raw).get("text")
        if isinstance(lic_text, str) and lic_text.strip():
            licenses = [lic_text.strip()]

    desc_raw = project.get("description") or poetry_tbl.get("description")
    description = str(desc_raw).strip() if isinstance(desc_raw, str) and desc_raw.strip() else None

    source_repo: str | None = None
    urls = _as_dict(project.get("urls"))
    for key in ("Repository", "Source", "Homepage", "repository", "source", "homepage"):
        uval = urls.get(key)
        if isinstance(uval, str) and uval.strip():
            source_repo = uval.strip()
            break
    if source_repo is None:
        for key in ("repository", "homepage"):
            uval = poetry_tbl.get(key)
            if isinstance(uval, str) and uval.strip():
                source_repo = uval.strip()
                break

    req_py_raw = project.get("requires-python")
    if not isinstance(req_py_raw, str):
        poetry_deps = _as_dict(poetry_tbl.get("dependencies"))
        py_dep = poetry_deps.get("python")
        if isinstance(py_dep, str):
            req_py_raw = py_dep
        elif isinstance(py_dep, dict):
            req_py_raw = cast(dict[str, Any], py_dep).get("version")
    requires_python = (
        str(req_py_raw).strip()
        if isinstance(req_py_raw, str) and req_py_raw.strip()
        else fallback_requires_python
    )

    return norm_name, version, licenses, description, source_repo, requires_python


def _iter_poetry_dep_specs(
    raw_val: Any,
) -> list[tuple[str | None, bool, str | None, list[str]]]:
    """Normalize a Poetry dependency entry into ``[(spec, optional, markers, extras), ...]``."""
    if isinstance(raw_val, str):
        s = raw_val.strip()
        return [(s or None, False, None, [])]
    if isinstance(raw_val, dict):
        d = cast(dict[str, Any], raw_val)
        ver_raw = d.get("version")
        spec = str(ver_raw).strip() if isinstance(ver_raw, str) and ver_raw.strip() else None
        is_opt = bool(d.get("optional", False))
        markers_raw = d.get("markers")
        markers = (
            str(markers_raw).strip()
            if isinstance(markers_raw, str) and markers_raw.strip()
            else None
        )
        extras = [
            normalize_pypi_name(str(e))
            for e in _as_list(d.get("extras"))
            if isinstance(e, str) and e.strip()
        ]
        return [(spec, is_opt, markers, extras)]
    if isinstance(raw_val, list):
        out: list[tuple[str | None, bool, str | None, list[str]]] = []
        for item in _as_list(raw_val):
            out.extend(_iter_poetry_dep_specs(item))
        return out
    return []


def _classify_poetry_source(source: dict[str, Any]) -> str:
    stype = str(source.get("type") or "").strip().lower()
    if stype == "git":
        return "git"
    if stype in ("directory", "file"):
        return "path"
    if stype == "url":
        return "url"
    return "registry"


def parse_poetry_lock(
    lock_path: Path,
    *,
    repo_root: Path,
    target_platform: str | None = None,
) -> tuple[list[str], dict[str, DepNode], list[DepEdge], list[str]]:
    """Parse Poetry 1.x/2.x ``poetry.lock`` and sibling ``pyproject.toml`` into a graph."""
    warnings: list[str] = []
    rel_lock = _rel_lockfile(lock_path, repo_root)
    os_fam, _, _ = _resolve_target_platform(target_platform)

    with lock_path.open("rb") as f:
        lock_data = tomllib.load(f)

    meta_tbl = _as_dict(lock_data.get("metadata"))
    fallback_py = (
        str(meta_tbl["python-versions"]).strip()
        if isinstance(meta_tbl.get("python-versions"), str)
        and str(meta_tbl["python-versions"]).strip()
        else None
    )

    pyproject = _load_pyproject_toml(lock_path.parent / "pyproject.toml")
    root_name, root_ver, root_lic, root_desc, root_repo, root_req_py = (
        _extract_pyproject_root_metadata(
            pyproject,
            lock_path=lock_path,
            repo_root=repo_root,
            fallback_requires_python=fallback_py,
        )
    )
    root_purl = make_purl("pypi", root_name, root_ver)

    nodes: dict[str, DepNode] = {
        root_purl: DepNode(
            purl=root_purl,
            ecosystem="pypi",
            name=root_name,
            version=root_ver,
            is_root=True,
            is_workspace=True,
            licenses=root_lic,
            source_repo=root_repo,
            source_kind="workspace",
            lockfiles=[rel_lock],
            description=root_desc,
            requires_python=root_req_py,
        )
    }
    roots: list[str] = [root_purl]

    raw_packages: list[dict[str, Any]] = [
        cast(dict[str, Any], p)
        for p in _as_list(lock_data.get("package"))
        if isinstance(p, dict) and cast(dict[str, Any], p).get("name")
    ]
    by_name: dict[str, list[tuple[str, dict[str, Any]]]] = defaultdict(list)

    for pkg in raw_packages:
        norm_name = normalize_pypi_name(str(pkg["name"]))
        raw_ver = pkg.get("version")
        version = str(raw_ver).strip() if isinstance(raw_ver, str) and raw_ver.strip() else "local"
        purl = make_purl("pypi", norm_name, version)

        pkg_markers_raw = pkg.get("markers")
        active = True
        if isinstance(pkg_markers_raw, str) and pkg_markers_raw.strip():
            active = _marker_allows_target(pkg_markers_raw.strip(), os_fam)

        desc_raw = pkg.get("description")
        description = (
            str(desc_raw).strip() if isinstance(desc_raw, str) and desc_raw.strip() else None
        )
        req_py_raw = pkg.get("python-versions")
        req_py = (
            str(req_py_raw).strip() if isinstance(req_py_raw, str) and req_py_raw.strip() else None
        )
        src_kind = _classify_poetry_source(_as_dict(pkg.get("source")))

        existing = nodes.get(purl)
        if existing is None:
            nodes[purl] = DepNode(
                purl=purl,
                ecosystem="pypi",
                name=norm_name,
                version=version,
                active_platform=active,
                source_kind=src_kind,
                lockfiles=[rel_lock],
                description=description,
                requires_python=req_py,
            )
        else:
            existing.active_platform = existing.active_platform or active
        by_name[norm_name].append((purl, pkg))

    edges_by_key: dict[tuple[str, str, EdgeScope, str, str], DepEdge] = {}

    def add_edge(edge: DepEdge) -> None:
        key = edge.dedup_key()
        prev = edges_by_key.get(key)
        if prev is None:
            edges_by_key[key] = edge
        else:
            if prev.requirement is None and edge.requirement is not None:
                prev.requirement = edge.requirement
            if prev.extra is None and edge.extra is not None:
                prev.extra = edge.extra

    # 1. Emit transitive [package.dependencies] and [package.extras] edges
    referenced_by_pkg: set[str] = set()
    for pkg in raw_packages:
        src_name = normalize_pypi_name(str(pkg["name"]))
        raw_ver = pkg.get("version")
        src_ver = str(raw_ver).strip() if isinstance(raw_ver, str) and raw_ver.strip() else "local"
        src_purl = make_purl("pypi", src_name, src_ver)

        # Map dep_norm -> extra_name(s) from [package.extras]
        extras_tbl = _as_dict(pkg.get("extras"))
        dep_extra_lookup: dict[str, str] = {}
        parsed_extras: list[tuple[str, str, str | None, str | None]] = []
        for extra_name_raw, req_items in extras_tbl.items():
            extra_name = str(extra_name_raw).strip()
            for req_item in _as_list(req_items):
                if not isinstance(req_item, str):
                    continue
                parsed = _parse_pep508_requirement(req_item)
                if parsed is None:
                    continue
                dep_norm, _, spec, marker = parsed
                dep_extra_lookup.setdefault(dep_norm, extra_name)
                parsed_extras.append((extra_name, dep_norm, spec, marker))

        emitted_opt_targets: set[tuple[str, str | None]] = set()
        pkg_deps = _as_dict(pkg.get("dependencies"))
        for dep_key, dep_val in pkg_deps.items():
            dep_norm = normalize_pypi_name(str(dep_key))
            if dep_norm == "python":
                continue
            for spec, is_opt, markers, dep_extras in _iter_poetry_dep_specs(dep_val):
                scope: EdgeScope = "optional" if is_opt else "runtime"
                edge_extra: str | None = None
                if is_opt and dep_norm in dep_extra_lookup:
                    edge_extra = dep_extra_lookup[dep_norm]
                elif dep_extras:
                    edge_extra = ",".join(dep_extras)
                for tgt_purl in _resolve_python_candidates(
                    by_name, dep_norm, spec=spec, marker=markers
                ):
                    referenced_by_pkg.add(tgt_purl)
                    if scope == "optional":
                        emitted_opt_targets.add((tgt_purl, edge_extra))
                    add_edge(
                        DepEdge(
                            source=src_purl,
                            target=tgt_purl,
                            scope=scope,
                            requirement=spec,
                            condition=markers,
                            extra=edge_extra,
                        )
                    )

        # Emit any [package.extras] edges not already covered by optional [package.dependencies]
        for extra_name, dep_norm, spec, marker in parsed_extras:
            ex_val = extra_name or None
            for tgt_purl in _resolve_python_candidates(by_name, dep_norm, spec=spec, marker=marker):
                referenced_by_pkg.add(tgt_purl)
                if (tgt_purl, ex_val) in emitted_opt_targets:
                    continue
                add_edge(
                    DepEdge(
                        source=src_purl,
                        target=tgt_purl,
                        scope="optional",
                        requirement=spec,
                        condition=marker,
                        extra=ex_val,
                    )
                )

    # 2. Emit root edges from sibling pyproject.toml ([tool.poetry.*] and PEP 621 [project])
    declared_root_edges = 0
    project_tbl = _as_dict(pyproject.get("project"))
    poetry_tbl = _as_dict(_as_dict(pyproject.get("tool")).get("poetry"))

    def emit_pep508_list(
        items: Any,
        *,
        scope: EdgeScope,
        extra_name: str | None = None,
    ) -> None:
        nonlocal declared_root_edges
        for item in _as_list(items):
            if not isinstance(item, str):
                continue
            parsed = _parse_pep508_requirement(item)
            if parsed is None:
                continue
            dep_norm, req_extras, spec, marker = parsed
            edge_extra = extra_name or (",".join(req_extras) if req_extras else None)
            for tgt_purl in _resolve_python_candidates(by_name, dep_norm, spec=spec, marker=marker):
                declared_root_edges += 1
                add_edge(
                    DepEdge(
                        source=root_purl,
                        target=tgt_purl,
                        scope=scope,
                        requirement=spec,
                        condition=marker,
                        extra=edge_extra,
                    )
                )

    # PEP 621 [project] + [dependency-groups]
    emit_pep508_list(project_tbl.get("dependencies"), scope="runtime")
    for extra_key, dep_list in _as_dict(project_tbl.get("optional-dependencies")).items():
        emit_pep508_list(dep_list, scope="optional", extra_name=str(extra_key))
    for grp_key, dep_list in _as_dict(pyproject.get("dependency-groups")).items():
        grp = str(grp_key)
        grp_scope: EdgeScope = "build" if grp.lower() == "build" else "dev"
        grp_extra = grp if grp.lower() not in ("dev", "build") else None
        emit_pep508_list(dep_list, scope=grp_scope, extra_name=grp_extra)

    # [tool.poetry.extras] map dep_norm -> extra_name
    poetry_extra_lookup: dict[str, str] = {}
    for extra_key, extra_deps in _as_dict(poetry_tbl.get("extras")).items():
        for dep_name in _as_list(extra_deps):
            if isinstance(dep_name, str) and dep_name.strip():
                poetry_extra_lookup.setdefault(normalize_pypi_name(dep_name), str(extra_key))

    def emit_poetry_dep_table(
        dep_table: dict[str, Any],
        *,
        default_scope: EdgeScope,
        group_extra: str | None = None,
    ) -> None:
        nonlocal declared_root_edges
        for dep_key, dep_val in dep_table.items():
            dep_norm = normalize_pypi_name(str(dep_key))
            if dep_norm == "python":
                continue
            for spec, is_opt, markers, dep_extras in _iter_poetry_dep_specs(dep_val):
                if default_scope == "runtime" and is_opt:
                    scope: EdgeScope = "optional"
                    edge_extra = poetry_extra_lookup.get(dep_norm) or (
                        ",".join(dep_extras) if dep_extras else None
                    )
                else:
                    scope = default_scope
                    edge_extra = group_extra or (",".join(dep_extras) if dep_extras else None)
                for tgt_purl in _resolve_python_candidates(
                    by_name, dep_norm, spec=spec, marker=markers
                ):
                    declared_root_edges += 1
                    add_edge(
                        DepEdge(
                            source=root_purl,
                            target=tgt_purl,
                            scope=scope,
                            requirement=spec,
                            condition=markers,
                            extra=edge_extra,
                        )
                    )

    emit_poetry_dep_table(_as_dict(poetry_tbl.get("dependencies")), default_scope="runtime")
    emit_poetry_dep_table(_as_dict(poetry_tbl.get("dev-dependencies")), default_scope="dev")
    for grp_key, grp_val in _as_dict(poetry_tbl.get("group")).items():
        grp = str(grp_key)
        grp_deps = _as_dict(_as_dict(grp_val).get("dependencies"))
        if grp.lower() == "main":
            emit_poetry_dep_table(grp_deps, default_scope="runtime")
        elif grp.lower() == "build":
            emit_poetry_dep_table(grp_deps, default_scope="build")
        else:
            grp_extra = grp if grp.lower() != "dev" else None
            emit_poetry_dep_table(grp_deps, default_scope="dev", group_extra=grp_extra)

    # 3. Fallback root edges from Poetry v1 `category` / v2 `groups` when pyproject.toml is absent
    if declared_root_edges == 0 and raw_packages:
        for pkg in raw_packages:
            norm_name = normalize_pypi_name(str(pkg["name"]))
            raw_ver = pkg.get("version")
            ver = str(raw_ver).strip() if isinstance(raw_ver, str) and raw_ver.strip() else "local"
            tgt_purl = make_purl("pypi", norm_name, ver)
            if tgt_purl in referenced_by_pkg:
                continue
            groups_raw = pkg.get("groups")
            if isinstance(groups_raw, list) and groups_raw:
                groups = [str(g).strip() for g in _as_list(groups_raw) if isinstance(g, str)]
            else:
                cat_raw = pkg.get("category")
                groups = (
                    [str(cat_raw).strip()] if isinstance(cat_raw, str) and cat_raw else ["main"]
                )
            is_opt = bool(pkg.get("optional", False))
            for grp in groups:
                grp_low = grp.lower()
                if grp_low == "main":
                    fb_scope: EdgeScope = "optional" if is_opt else "runtime"
                    fb_extra: str | None = None
                elif grp_low == "build":
                    fb_scope = "build"
                    fb_extra = None
                else:
                    fb_scope = "dev"
                    fb_extra = grp if grp_low != "dev" else None
                add_edge(
                    DepEdge(
                        source=root_purl,
                        target=tgt_purl,
                        scope=fb_scope,
                        extra=fb_extra,
                    )
                )

    return sorted(set(roots)), nodes, list(edges_by_key.values()), warnings


def parse_pdm_lock(
    lock_path: Path,
    *,
    repo_root: Path,
    target_platform: str | None = None,
) -> tuple[list[str], dict[str, DepNode], list[DepEdge], list[str]]:
    """Parse PDM ``pdm.lock`` and sibling ``pyproject.toml`` into a normalized graph."""
    warnings: list[str] = []
    rel_lock = _rel_lockfile(lock_path, repo_root)
    os_fam, _, _ = _resolve_target_platform(target_platform)

    with lock_path.open("rb") as f:
        lock_data = tomllib.load(f)

    pyproject = _load_pyproject_toml(lock_path.parent / "pyproject.toml")
    root_name, root_ver, root_lic, root_desc, root_repo, root_req_py = (
        _extract_pyproject_root_metadata(
            pyproject,
            lock_path=lock_path,
            repo_root=repo_root,
        )
    )
    root_purl = make_purl("pypi", root_name, root_ver)

    nodes: dict[str, DepNode] = {
        root_purl: DepNode(
            purl=root_purl,
            ecosystem="pypi",
            name=root_name,
            version=root_ver,
            is_root=True,
            is_workspace=True,
            licenses=root_lic,
            source_repo=root_repo,
            source_kind="workspace",
            lockfiles=[rel_lock],
            description=root_desc,
            requires_python=root_req_py,
        )
    }
    roots: list[str] = [root_purl]

    raw_packages: list[dict[str, Any]] = [
        cast(dict[str, Any], p)
        for p in _as_list(lock_data.get("package"))
        if isinstance(p, dict) and cast(dict[str, Any], p).get("name")
    ]
    by_name: dict[str, list[tuple[str, dict[str, Any]]]] = defaultdict(list)

    for pkg in raw_packages:
        norm_name = normalize_pypi_name(str(pkg["name"]))
        raw_ver = pkg.get("version")
        version = str(raw_ver).strip() if isinstance(raw_ver, str) and raw_ver.strip() else "local"
        purl = make_purl("pypi", norm_name, version)

        marker_raw = pkg.get("marker")
        active = True
        if isinstance(marker_raw, str) and marker_raw.strip():
            active = _marker_allows_target(marker_raw.strip(), os_fam)

        summary_raw = pkg.get("summary")
        description = (
            str(summary_raw).strip()
            if isinstance(summary_raw, str) and summary_raw.strip()
            else None
        )
        req_py_raw = pkg.get("requires_python")
        req_py = (
            str(req_py_raw).strip() if isinstance(req_py_raw, str) and req_py_raw.strip() else None
        )

        if "git" in pkg:
            src_kind = "git"
        elif "path" in pkg:
            src_kind = "path"
        elif "url" in pkg:
            src_kind = "url"
        else:
            src_kind = "registry"

        existing = nodes.get(purl)
        if existing is None:
            nodes[purl] = DepNode(
                purl=purl,
                ecosystem="pypi",
                name=norm_name,
                version=version,
                active_platform=active,
                source_kind=src_kind,
                lockfiles=[rel_lock],
                description=description,
                requires_python=req_py,
            )
        else:
            existing.active_platform = existing.active_platform or active
        by_name[norm_name].append((purl, pkg))

    edges_by_key: dict[tuple[str, str, EdgeScope, str, str], DepEdge] = {}

    def add_edge(edge: DepEdge) -> None:
        key = edge.dedup_key()
        prev = edges_by_key.get(key)
        if prev is None:
            edges_by_key[key] = edge
        else:
            if prev.requirement is None and edge.requirement is not None:
                prev.requirement = edge.requirement
            if prev.extra is None and edge.extra is not None:
                prev.extra = edge.extra

    # 1. Emit transitive PEP 508 dependency edges from locked [[package]] entries
    referenced_by_pkg: set[str] = set()
    for pkg in raw_packages:
        src_name = normalize_pypi_name(str(pkg["name"]))
        raw_ver = pkg.get("version")
        src_ver = str(raw_ver).strip() if isinstance(raw_ver, str) and raw_ver.strip() else "local"
        src_purl = make_purl("pypi", src_name, src_ver)

        for dep_raw in _as_list(pkg.get("dependencies")):
            if not isinstance(dep_raw, str):
                continue
            parsed = _parse_pep508_requirement(dep_raw)
            if parsed is None:
                continue
            dep_norm, req_extras, spec, marker = parsed
            extra_match = _EXTRA_MARKER_RE.search(marker) if marker else None
            if extra_match is not None:
                scope: EdgeScope = "optional"
                edge_extra: str | None = extra_match.group(1)
            else:
                scope = "runtime"
                edge_extra = ",".join(req_extras) if req_extras else None

            for tgt_purl in _resolve_python_candidates(by_name, dep_norm, spec=spec, marker=marker):
                referenced_by_pkg.add(tgt_purl)
                add_edge(
                    DepEdge(
                        source=src_purl,
                        target=tgt_purl,
                        scope=scope,
                        requirement=spec,
                        condition=marker,
                        extra=edge_extra,
                    )
                )

    # 2. Emit root edges from sibling pyproject.toml ([project], [dependency-groups], [tool.pdm])
    declared_root_edges = 0
    project_tbl = _as_dict(pyproject.get("project"))
    optional_dep_names: set[str] = set()
    declared_groups: set[str] = set()

    def emit_root_pep508(
        items: Any,
        *,
        scope: EdgeScope,
        extra_name: str | None = None,
    ) -> None:
        nonlocal declared_root_edges
        for item in _as_list(items):
            if not isinstance(item, str):
                continue
            parsed = _parse_pep508_requirement(item)
            if parsed is None:
                continue
            dep_norm, req_extras, spec, marker = parsed
            edge_extra = extra_name or (",".join(req_extras) if req_extras else None)
            for tgt_purl in _resolve_python_candidates(by_name, dep_norm, spec=spec, marker=marker):
                declared_root_edges += 1
                add_edge(
                    DepEdge(
                        source=root_purl,
                        target=tgt_purl,
                        scope=scope,
                        requirement=spec,
                        condition=marker,
                        extra=edge_extra,
                    )
                )

    if project_tbl.get("dependencies"):
        declared_groups.add("default")
    emit_root_pep508(project_tbl.get("dependencies"), scope="runtime")

    for extra_key, dep_list in _as_dict(project_tbl.get("optional-dependencies")).items():
        ek = str(extra_key)
        optional_dep_names.add(ek)
        declared_groups.add(ek)
        emit_root_pep508(dep_list, scope="optional", extra_name=ek)

    for grp_key, dep_list in _as_dict(pyproject.get("dependency-groups")).items():
        grp = str(grp_key)
        declared_groups.add(grp)
        grp_scope: EdgeScope = "build" if grp.lower() == "build" else "dev"
        grp_extra = grp if grp.lower() not in ("dev", "build") else None
        emit_root_pep508(dep_list, scope=grp_scope, extra_name=grp_extra)

    pdm_dev = _as_dict(_as_dict(_as_dict(pyproject.get("tool")).get("pdm")).get("dev-dependencies"))
    for grp_key, dep_list in pdm_dev.items():
        grp = str(grp_key)
        declared_groups.add(grp)
        grp_scope = "build" if grp.lower() == "build" else "dev"
        grp_extra = grp if grp.lower() not in ("dev", "build") else None
        emit_root_pep508(dep_list, scope=grp_scope, extra_name=grp_extra)

    # 3. Fallback root edges from PDM package `groups` when pyproject.toml is absent or omits groups
    if raw_packages and (declared_root_edges == 0 or not declared_groups):
        for pkg in raw_packages:
            norm_name = normalize_pypi_name(str(pkg["name"]))
            raw_ver = pkg.get("version")
            ver = str(raw_ver).strip() if isinstance(raw_ver, str) and raw_ver.strip() else "local"
            tgt_purl = make_purl("pypi", norm_name, ver)
            if tgt_purl in referenced_by_pkg:
                continue
            groups_raw = pkg.get("groups")
            groups = (
                [str(g).strip() for g in _as_list(groups_raw) if isinstance(g, str) and g.strip()]
                if isinstance(groups_raw, list) and groups_raw
                else ["default"]
            )
            for grp in groups:
                if grp in declared_groups:
                    continue
                grp_low = grp.lower()
                if grp_low == "default":
                    scope = "runtime"
                    edge_extra = None
                elif grp in optional_dep_names:
                    scope = "optional"
                    edge_extra = grp
                elif grp_low == "build":
                    scope = "build"
                    edge_extra = None
                else:
                    scope = "dev"
                    edge_extra = grp if grp_low != "dev" else None
                add_edge(
                    DepEdge(
                        source=root_purl,
                        target=tgt_purl,
                        scope=scope,
                        extra=edge_extra,
                    )
                )

    return sorted(set(roots)), nodes, list(edges_by_key.values()), warnings


def read_uv_cool_off_exemptions(repo_root: Path) -> list[str]:
    """Scan ``uv.toml`` and ``pyproject.toml`` for ``exclude-newer-package`` exemptions.

    Walks ``repo_root`` and subdirectories (skipping build/cache directories) up to
    depth 4, returning deduplicated, sorted canonical ``pkg:pypi/<norm_name>`` strings.
    """
    resolved_root = repo_root.resolve()
    if not resolved_root.exists() or not resolved_root.is_dir():
        return []

    found: set[str] = set()
    max_depth = 4

    def record_table(table: dict[str, Any]) -> None:
        for pkg_key, val in table.items():
            if val is None:
                continue
            norm = normalize_pypi_name(str(pkg_key))
            if norm:
                found.add(f"pkg:pypi/{norm}")

    for dirpath, dirnames, filenames in os.walk(resolved_root, followlinks=False):
        cur = Path(dirpath)
        depth = len(cur.relative_to(resolved_root).parts)
        if depth >= max_depth:
            dirnames[:] = []
        else:
            dirnames[:] = sorted(d for d in dirnames if d not in _SKIP_CONFIG_DIRS)

        if "uv.toml" in filenames:
            uv_path = cur / "uv.toml"
            try:
                with uv_path.open("rb") as f:
                    uv_data = tomllib.load(f)
            except (OSError, tomllib.TOMLDecodeError):
                uv_data = {}
            record_table(_as_dict(uv_data.get("exclude-newer-package")))
            record_table(_as_dict(_as_dict(uv_data.get("options")).get("exclude-newer-package")))

        if "pyproject.toml" in filenames:
            pj_path = cur / "pyproject.toml"
            try:
                with pj_path.open("rb") as f:
                    pj_data = tomllib.load(f)
            except (OSError, tomllib.TOMLDecodeError):
                pj_data = {}
            uv_tool = _as_dict(_as_dict(pj_data.get("tool")).get("uv"))
            record_table(_as_dict(uv_tool.get("exclude-newer-package")))

    return sorted(found)


__all__ = [
    "parse_pdm_lock",
    "parse_poetry_lock",
    "parse_uv_lock",
    "read_uv_cool_off_exemptions",
]
