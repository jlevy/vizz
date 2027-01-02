"""Lean 4 / Lake / Reservoir lockfile parser, DAG reconstructor, and Reservoir helpers.

Extracts dependency DAGs from ``lake-manifest.json`` (integer versions 5/6/7 and
semver ``"1.0.0"``-``"1.3.0"``), ``lakefile.toml`` / ``lakefile.lean``, and
``lean-toolchain`` using Python 3.12+ standard library only.

Transitive edge reconstruction runs in strict priority order:
- **Path A (local materialized):** ``<manifest_dir>/<packagesDir>/<name>/<subDir?>``
  (reading ``manifestFile``, falling back to ``configFile``, plus optional local
  ``.git`` commit timestamp).
- **Path C (remote immutable pinned-rev):** checks permanent ``immutable/lean``
  cache keyed by ``manifest:<owner>/<repo>@<rev>:<rel_path>``, fetching
  ``raw.githubusercontent.com`` on miss with ``configFile`` fallback on HTTP 404.
- **Offline unmaterialized fallback:** emits root direct edges and links any
  remaining unparented ``inherited: true`` packages with a clear non-fatal warning.
"""

from __future__ import annotations

import http.client
import json
import os
import re
import subprocess
import tomllib
import urllib.parse
from datetime import datetime
from pathlib import Path
from typing import Any, Literal, cast

from vizz.deps.cache import DepsCache
from vizz.deps.http_pool import RateLimitedHttpPool
from vizz.deps.models import (
    DepEdge,
    DepNode,
    DepsOptions,
    EdgeScope,
    make_lean_purl,
    parse_github_owner_repo,
    parse_iso_timestamp,
)
from vizz.deps.walk import MAX_LOCKFILE_BYTES, read_contained_text

RESERVOIR_INDEX_BASE = "https://reservoir.lean-lang.org/index"
RESERVOIR_MIRROR_BASE = "https://raw.githubusercontent.com/leanprover/reservoir-index/master"
RAW_GITHUB_BASE = "https://raw.githubusercontent.com"
GITHUB_API_BASE = "https://api.github.com"

RESERVOIR_TTL_SECONDS = 24.0 * 3600.0
MAX_LAKE_CONFIG_BYTES = 4 * 1024 * 1024  # 4 MiB ceiling on lakefile.{toml,lean} reads

_HEX40_RE = re.compile(r"^[0-9a-fA-F]{40}$")
_SAFE_GIT_REV_RE = re.compile(r"^[0-9a-fA-F]{7,40}$")

# Static best-effort regexes for `lakefile.lean`
_LEAN_PACKAGE_RE = re.compile(
    r'^\s*package\s+(?:«(?P<qname>[^»]+)»|"(?P<sname>[^"]+)"|(?P<iname>[A-Za-z_][A-Za-z0-9_.\'-]*))'
)
_LEAN_META_IF_RE = re.compile(r"^\s*meta\s+if\b(?P<cond>.+?)\bthen\b(?P<after>.*)$")
_LEAN_REQUIRE_SCOPED_RE = re.compile(
    r'^\s*require\s+(?:"(?P<sscope>[^"]+)"|«(?P<qscope>[^»]+)»|(?P<iscope>[A-Za-z_][A-Za-z0-9_.-]*))'
    r'\s*/\s*(?:"(?P<sname>[^"]+)"|«(?P<qname>[^»]+)»|(?P<iname>[A-Za-z_][A-Za-z0-9_.\'-]*))'
    r"(?P<rest>.*)$"
)
_LEAN_REQUIRE_PLAIN_RE = re.compile(
    r'^\s*require\s+(?:«(?P<qname>[^»]+)»|"(?P<sname>[^"]+)"|(?P<iname>[A-Za-z_][A-Za-z0-9_.\'-]*))'
    r"(?P<rest>.*)$"
)
_LEAN_DRIVER_RE = re.compile(
    r'\b(?P<kind>testDriver|testRunner|lintDriver)\s*:=\s*"(?P<val>[^"]+)"'
)
_LEAN_FIELD_STR_RE = re.compile(r'\b(?P<kind>version|license|description)\s*:=\s*"(?P<val>[^"]+)"')
_LEAN_GIT_URL_RE = re.compile(r'\bfrom\s+git\s+"(?P<url>[^"]+)"')
_LEAN_PATH_RE = re.compile(r'\bfrom\s+"(?P<path>[^"]+)"')
_LEAN_AT_REV_RE = re.compile(r'@\s*(?:git\s+)?"(?P<rev>[^"]+)"')
_LEAN_SUBDIR_RE = re.compile(r'\bsubDir\s*:=\s*"(?P<subdir>[^"]+)"')

_TOP_LEVEL_LEAN_KW_RE = re.compile(
    r"^(?:import|open|package|require|lean_lib|lean_exe|extern_lib|target_file|"
    r"input_file|input_dir|script|meta\s+if|def|abbrev|inductive|structure|class|"
    r"instance|theorem|lemma|namespace|end|section|variable|attribute|set_option|@\[)\b"
)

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


def is_hex40_rev(rev: str | None) -> bool:
    """Return True if ``rev`` is a full 40-character hexadecimal git commit SHA."""
    return bool(rev and _HEX40_RE.match(rev.strip()))


def _join_subdir(sub_dir: str | None, filename: str) -> str:
    clean_file = filename.strip().lstrip("/")
    if not sub_dir or not sub_dir.strip():
        return clean_file
    clean_sub = sub_dir.strip().strip("/")
    return f"{clean_sub}/{clean_file}" if clean_sub else clean_file


def _strip_lean_comments(text: str) -> str:
    """Strip nested Lean ``/- ... -/`` block comments and ``--`` line comments cleanly.

    Preserves string literals ``"..."`` and line breaks so line-oriented regex
    parsing sees exact indentation and never matches commented-out ``require``s.
    """
    out: list[str] = []
    i = 0
    n = len(text)
    in_string = False
    block_depth = 0

    while i < n:
        ch = text[i]
        nxt = text[i + 1] if i + 1 < n else ""

        if block_depth > 0:
            if ch == "/" and nxt == "-":
                block_depth += 1
                i += 2
                continue
            if ch == "-" and nxt == "/":
                block_depth -= 1
                i += 2
                continue
            if ch == "\n":
                out.append("\n")
            i += 1
            continue

        if in_string:
            out.append(ch)
            if ch == "\\" and i + 1 < n:
                out.append(text[i + 1])
                i += 2
                continue
            if ch == '"':
                in_string = False
            i += 1
            continue

        if ch == '"':
            in_string = True
            out.append(ch)
            i += 1
            continue

        if ch == "/" and nxt == "-":
            block_depth = 1
            i += 2
            continue

        if ch == "-" and nxt == "-":
            while i < n and text[i] != "\n":
                i += 1
            continue

        out.append(ch)
        i += 1

    return "".join(out)


def _leading_indent(line: str) -> int:
    return len(line) - len(line.lstrip(" \t"))


def _parse_lean_require_statement(
    stmt: str,
    *,
    conditional: bool,
    condition: str | None,
) -> dict[str, Any] | None:
    m_sc = _LEAN_REQUIRE_SCOPED_RE.match(stmt)
    if m_sc:
        scope = (m_sc.group("sscope") or m_sc.group("qscope") or m_sc.group("iscope") or "").strip()
        name = (m_sc.group("sname") or m_sc.group("qname") or m_sc.group("iname") or "").strip()
        rest = m_sc.group("rest")
    else:
        m_pl = _LEAN_REQUIRE_PLAIN_RE.match(stmt)
        if not m_pl:
            return None
        scope = ""
        name = (m_pl.group("qname") or m_pl.group("sname") or m_pl.group("iname") or "").strip()
        rest = m_pl.group("rest")

    if not name:
        return None

    m_git = _LEAN_GIT_URL_RE.search(rest)
    m_path = None if m_git else _LEAN_PATH_RE.search(rest)
    m_rev = _LEAN_AT_REV_RE.search(rest)
    m_sub = _LEAN_SUBDIR_RE.search(rest)

    return {
        "name": name,
        "scope": scope,
        "version": None,
        "rev": m_rev.group("rev") if m_rev else None,
        "git": m_git.group("url") if m_git else None,
        "path": m_path.group("path") if m_path else None,
        "subDir": m_sub.group("subdir") if m_sub else None,
        "conditional": conditional,
        "condition": condition if conditional else None,
    }


def _parse_lakefile_toml_text(text: str) -> dict[str, Any]:
    doc = tomllib.loads(text)
    requires: list[dict[str, Any]] = []
    for raw_req in _as_list(doc.get("require")):
        req = _as_dict(raw_req)
        if req is None:
            continue
        name_raw = req.get("name")
        if not isinstance(name_raw, str) or not name_raw.strip():
            continue
        git_field = req.get("git")
        git_dict = _as_dict(git_field)
        if git_dict is not None:
            git_url = git_dict.get("url") if isinstance(git_dict.get("url"), str) else None
            git_sub = git_dict.get("subDir") if isinstance(git_dict.get("subDir"), str) else None
            git_rev = git_dict.get("rev") if isinstance(git_dict.get("rev"), str) else None
        else:
            git_url = git_field if isinstance(git_field, str) else None
            git_sub = None
            git_rev = None
        sub_dir = req.get("subDir") if isinstance(req.get("subDir"), str) else git_sub
        rev_val = req.get("rev") if isinstance(req.get("rev"), str) else git_rev
        requires.append(
            {
                "name": name_raw.strip(),
                "scope": str(req.get("scope") or "").strip(),
                "version": req.get("version") if isinstance(req.get("version"), str) else None,
                "rev": rev_val,
                "git": git_url,
                "path": req.get("path") if isinstance(req.get("path"), str) else None,
                "subDir": sub_dir,
                "conditional": False,
                "condition": None,
            }
        )

    name_val = doc.get("name")
    ver_val = doc.get("version")
    lic_val = doc.get("license")
    desc_val = doc.get("description")
    test_driver = doc.get("testDriver") or doc.get("testRunner")
    lint_driver = doc.get("lintDriver")
    return {
        "format": "toml",
        "name": name_val.strip() if isinstance(name_val, str) else None,
        "version": ver_val.strip() if isinstance(ver_val, str) else None,
        "license": lic_val.strip() if isinstance(lic_val, str) else None,
        "description": desc_val.strip() if isinstance(desc_val, str) else None,
        "testDriver": test_driver.strip() if isinstance(test_driver, str) else None,
        "lintDriver": lint_driver.strip() if isinstance(lint_driver, str) else None,
        "requires": requires,
    }


def _parse_lakefile_lean_text(text: str) -> dict[str, Any]:
    cleaned = _strip_lean_comments(text)
    raw_lines = cleaned.splitlines()

    requires: list[dict[str, Any]] = []
    drivers: dict[str, str] = {}
    fields: dict[str, str] = {}
    pkg_name: str | None = None

    in_meta_if = False
    meta_if_indent = 0
    meta_cond: str | None = None
    meta_used_same_indent = False
    meta_saw_indented = False

    idx = 0
    n_lines = len(raw_lines)
    while idx < n_lines:
        line = raw_lines[idx]
        stripped = line.strip()
        if not stripped:
            idx += 1
            continue

        indent = _leading_indent(line)

        if pkg_name is None:
            m_pkg = _LEAN_PACKAGE_RE.match(line)
            if m_pkg:
                pkg_name = (
                    m_pkg.group("qname") or m_pkg.group("sname") or m_pkg.group("iname") or ""
                ).strip() or None

        for m_drv in _LEAN_DRIVER_RE.finditer(line):
            drivers[m_drv.group("kind")] = m_drv.group("val").strip()

        for m_fld in _LEAN_FIELD_STR_RE.finditer(line):
            fields.setdefault(m_fld.group("kind"), m_fld.group("val").strip())

        m_meta = _LEAN_META_IF_RE.match(line)
        if m_meta:
            cond = m_meta.group("cond").strip()
            after = m_meta.group("after").strip()
            if after.startswith("require "):
                # Inline `meta if <cond> then require ...` (possibly wrapped onto indented lines)
                stmt_parts = [after]
                j = idx + 1
                while j < n_lines:
                    nxt_line = raw_lines[j]
                    nxt_stripped = nxt_line.strip()
                    if not nxt_stripped:
                        break
                    if _leading_indent(nxt_line) > indent and not _TOP_LEVEL_LEAN_KW_RE.match(
                        nxt_stripped
                    ):
                        stmt_parts.append(nxt_stripped)
                        j += 1
                    else:
                        break
                parsed_req = _parse_lean_require_statement(
                    " ".join(stmt_parts), conditional=True, condition=cond
                )
                if parsed_req is not None:
                    requires.append(parsed_req)
                in_meta_if = False
                meta_cond = None
                meta_used_same_indent = False
                meta_saw_indented = False
                idx = j
                continue

            in_meta_if = True
            meta_if_indent = indent
            meta_cond = cond
            meta_used_same_indent = False
            meta_saw_indented = False
            idx += 1
            continue

        # Determine if an active `meta if` block still governs this line
        if in_meta_if:
            if indent > meta_if_indent:
                meta_saw_indented = True
            elif (
                stripped.startswith("require ")
                and not meta_saw_indented
                and not meta_used_same_indent
            ):
                # Single-statement unindented `meta if ... then\nrequire ...`
                meta_used_same_indent = True
            else:
                in_meta_if = False
                meta_cond = None
                meta_used_same_indent = False
                meta_saw_indented = False

        if stripped.startswith("require "):
            stmt_parts = [stripped]
            j = idx + 1
            while j < n_lines:
                nxt_line = raw_lines[j]
                nxt_stripped = nxt_line.strip()
                if not nxt_stripped:
                    break
                if _leading_indent(nxt_line) > indent and not _TOP_LEVEL_LEAN_KW_RE.match(
                    nxt_stripped
                ):
                    stmt_parts.append(nxt_stripped)
                    j += 1
                else:
                    break

            parsed_req = _parse_lean_require_statement(
                " ".join(stmt_parts),
                conditional=in_meta_if,
                condition=meta_cond if in_meta_if else None,
            )
            if parsed_req is not None:
                requires.append(parsed_req)
            if in_meta_if and meta_used_same_indent:
                in_meta_if = False
                meta_cond = None
                meta_used_same_indent = False
                meta_saw_indented = False
            idx = j
            continue

        idx += 1

    return {
        "format": "lean",
        "name": pkg_name,
        "version": fields.get("version"),
        "license": fields.get("license"),
        "description": fields.get("description"),
        "testDriver": drivers.get("testDriver") or drivers.get("testRunner"),
        "lintDriver": drivers.get("lintDriver"),
        "requires": requires,
    }


def parse_lake_config(
    config_path: Path | None,
    config_text: str | None = None,
    *,
    is_toml: bool = True,
) -> dict[str, Any]:
    """Parse a Lake configuration file (``lakefile.toml`` or ``lakefile.lean``).

    When ``config_path`` has suffix ``.toml`` or ``.lean``, the format is inferred
    from the suffix; otherwise ``is_toml`` selects the parser.
    """
    empty: dict[str, Any] = {
        "format": "none",
        "name": None,
        "version": None,
        "license": None,
        "description": None,
        "testDriver": None,
        "lintDriver": None,
        "requires": [],
    }

    effective_toml = is_toml
    if config_path is not None:
        suffix = config_path.suffix.lower()
        if suffix == ".toml":
            effective_toml = True
        elif suffix == ".lean":
            effective_toml = False

    if config_text is None:
        if config_path is None or not config_path.is_file():
            return empty
        st = config_path.stat()
        if st.st_size > MAX_LAKE_CONFIG_BYTES:
            raise ValueError(
                f"Lake config {config_path.name} exceeds {MAX_LAKE_CONFIG_BYTES} bytes limit "
                f"({st.st_size} bytes)"
            )
        with config_path.open("rb") as handle:
            raw_bytes = handle.read(MAX_LAKE_CONFIG_BYTES + 1)
        if len(raw_bytes) > MAX_LAKE_CONFIG_BYTES:
            raise ValueError(
                f"Lake config {config_path.name} exceeds {MAX_LAKE_CONFIG_BYTES} bytes limit"
            )
        text = raw_bytes.decode("utf-8", errors="replace")
    else:
        if (
            len(config_text) > MAX_LAKE_CONFIG_BYTES
            or len(config_text.encode("utf-8")) > MAX_LAKE_CONFIG_BYTES
        ):
            raise ValueError(f"Lake config text exceeds {MAX_LAKE_CONFIG_BYTES} bytes limit")
        text = config_text

    if not text.strip():
        return empty

    if effective_toml:
        return _parse_lakefile_toml_text(text)
    return _parse_lakefile_lean_text(text)


def parse_lake_manifest_entries(
    data: dict[str, Any],
) -> tuple[str | None, str, list[dict[str, Any]]]:
    """Normalize ``lake-manifest.json`` across integer v5-v7 and semver ``1.0.0``-``1.3.0``.

    Returns ``(root_name, packages_dir, normalized_entries)``.
    """
    root_name_raw = data.get("name")
    root_name = (
        root_name_raw.strip() if isinstance(root_name_raw, str) and root_name_raw.strip() else None
    )

    pkg_dir_raw = data.get("packagesDir")
    packages_dir = (
        pkg_dir_raw.strip()
        if isinstance(pkg_dir_raw, str) and pkg_dir_raw.strip()
        else ".lake/packages"
    )

    entries: list[dict[str, Any]] = []
    for raw_pkg in _as_list(data.get("packages")):
        pkg = _as_dict(raw_pkg)
        if pkg is None:
            continue

        # Lake manifest v5/v6 inductive encoding: {"git": {...}} or {"path": {...}}
        git_inner = _as_dict(pkg.get("git"))
        path_inner = _as_dict(pkg.get("path"))
        if "type" not in pkg and git_inner is not None:
            name = str(git_inner.get("name") or "").strip()
            if not name:
                continue
            git_sub_raw = git_inner.get("subDir")
            if git_sub_raw is None:
                git_sub_raw = git_inner.get("subDir?")
            git_input_rev = git_inner.get("inputRev")
            if git_input_rev is None:
                git_input_rev = git_inner.get("inputRev?")
            entries.append(
                {
                    "type": "git",
                    "name": name,
                    "scope": str(git_inner.get("scope") or "").strip(),
                    "url": git_inner.get("url") if isinstance(git_inner.get("url"), str) else None,
                    "rev": git_inner.get("rev") if isinstance(git_inner.get("rev"), str) else None,
                    "inputRev": git_input_rev if isinstance(git_input_rev, str) else None,
                    "subDir": (
                        git_sub_raw.strip()
                        if isinstance(git_sub_raw, str) and git_sub_raw.strip()
                        else None
                    ),
                    "inherited": bool(git_inner.get("inherited", False)),
                    "configFile": (
                        str(git_inner.get("configFile") or "").strip() or "lakefile.lean"
                    ),
                    "manifestFile": (
                        str(git_inner.get("manifestFile") or "").strip() or "lake-manifest.json"
                    ),
                }
            )
            continue

        if "type" not in pkg and path_inner is not None:
            name = str(path_inner.get("name") or "").strip()
            if not name:
                continue
            entries.append(
                {
                    "type": "path",
                    "name": name,
                    "scope": str(path_inner.get("scope") or "").strip(),
                    "dir": path_inner.get("dir")
                    if isinstance(path_inner.get("dir"), str)
                    else None,
                    "copy": bool(path_inner.get("copy", False)),
                    "inherited": bool(path_inner.get("inherited", False)),
                    "configFile": (
                        str(path_inner.get("configFile") or "").strip() or "lakefile.lean"
                    ),
                    "manifestFile": (
                        str(path_inner.get("manifestFile") or "").strip() or "lake-manifest.json"
                    ),
                }
            )
            continue

        # Flat v7 and semver 1.0.0-1.3.0 encoding
        name = str(pkg.get("name") or "").strip()
        if not name:
            continue
        raw_type = pkg.get("type")
        if isinstance(raw_type, str) and raw_type.strip():
            entry_type = raw_type.strip().lower()
        elif pkg.get("dir") is not None and pkg.get("url") is None:
            entry_type = "path"
        else:
            entry_type = "git"

        base: dict[str, Any] = {
            "type": entry_type,
            "name": name,
            "scope": str(pkg.get("scope") or "").strip(),
            "inherited": bool(pkg.get("inherited", False)),
            "configFile": str(pkg.get("configFile") or "").strip() or "lakefile.lean",
            "manifestFile": str(pkg.get("manifestFile") or "").strip() or "lake-manifest.json",
        }
        if entry_type == "path":
            base["dir"] = pkg.get("dir") if isinstance(pkg.get("dir"), str) else None
            base["copy"] = bool(pkg.get("copy", False))
        else:
            sub_raw = pkg.get("subDir")
            base["url"] = pkg.get("url") if isinstance(pkg.get("url"), str) else None
            base["rev"] = pkg.get("rev") if isinstance(pkg.get("rev"), str) else None
            base["inputRev"] = pkg.get("inputRev") if isinstance(pkg.get("inputRev"), str) else None
            base["subDir"] = (
                sub_raw.strip() if isinstance(sub_raw, str) and sub_raw.strip() else None
            )
        entries.append(base)

    return root_name, packages_dir, entries


def _read_lean_toolchain(directory: Path, *, boundary: Path) -> str | None:
    tc_path = _safe_contained_path(directory, "lean-toolchain", boundary=boundary)
    if tc_path is None or not tc_path.is_file():
        return None
    try:
        with tc_path.open("rb") as handle:
            raw = handle.read(4096).decode("utf-8", errors="replace").strip()
    except OSError:
        return None
    if not raw:
        return None
    return raw.splitlines()[0].strip() or None


_SAFE_GH_IDENT_RE = re.compile(r"^[A-Za-z0-9._-]+$")
_SAFE_GH_REF_RE = re.compile(r"^[A-Za-z0-9._/+~^-]+$")


def _is_safe_gh_ident(value: str) -> bool:
    return bool(value and value not in (".", "..") and _SAFE_GH_IDENT_RE.fullmatch(value))


def _safe_contained_path(base: Path, *parts: str, boundary: Path) -> Path | None:
    """Join ``parts`` beneath ``base`` and verify the resolved path stays inside ``boundary``."""
    cur = base
    for raw_part in parts:
        part = raw_part.strip()
        if not part or "\x00" in part:
            return None
        p = Path(part)
        if p.is_absolute():
            return None
        cur = cur / p
    try:
        resolved = cur.resolve()
        bound_resolved = boundary.resolve()
    except OSError:
        return None
    if not resolved.is_relative_to(bound_resolved):
        return None
    return resolved


def build_safe_raw_github_url(owner: str, repo: str, git_ref: str, rel_path: str) -> str | None:
    """Validate and percent-encode a ``raw.githubusercontent.com`` URL safely."""
    o = owner.strip()
    r = repo.strip()
    ref = git_ref.strip()
    if (
        not _is_safe_gh_ident(o)
        or not _is_safe_gh_ident(r)
        or not ref
        or not _SAFE_GH_REF_RE.fullmatch(ref)
        or ".." in ref
    ):
        return None
    ref_segments = [s for s in ref.split("/") if s]
    if not ref_segments or any(s in (".", "..") for s in ref_segments):
        return None
    raw_segments = [seg for seg in rel_path.replace("\\", "/").lstrip("/").split("/") if seg]
    encoded_segments: list[str] = []
    for seg in raw_segments:
        if seg == ".":
            continue
        if seg == ".." or "?" in seg or "#" in seg or "\x00" in seg:
            return None
        encoded_segments.append(urllib.parse.quote(seg, safe=""))
    if not encoded_segments:
        return None
    enc_ref = "/".join(urllib.parse.quote(s, safe="") for s in ref_segments)
    return (
        f"{RAW_GITHUB_BASE}/{urllib.parse.quote(o, safe='')}/"
        f"{urllib.parse.quote(r, safe='')}/{enc_ref}/{'/'.join(encoded_segments)}"
    )


def _sanitized_git_env() -> dict[str, str]:
    """Build a minimal allowlisted environment for ``git show`` without ambient secrets."""
    env: dict[str, str] = {
        "LC_ALL": "C",
        "GIT_TERMINAL_PROMPT": "0",
        "GIT_NO_LAZY_FETCH": "1",
        "GIT_ALLOW_PROTOCOL": "",
        "GIT_CONFIG_NOSYSTEM": "1",
        "GIT_CONFIG_GLOBAL": "/dev/null",
    }
    path_val = os.environ.get("PATH")
    if path_val is not None:
        env["PATH"] = path_val
    return env


def _read_local_git_commit_date(repo_dir: Path, rev: str) -> str | None:
    """Read commit ISO-8601 date from a materialized local ``.git`` checkout."""
    if not rev or not _SAFE_GIT_REV_RE.match(rev) or rev.startswith("-"):
        return None
    if not (repo_dir / ".git").exists():
        return None
    try:
        proc = subprocess.run(
            [
                "git",
                "--no-pager",
                "-c",
                "protocol.allow=never",
                "-c",
                "core.fsmonitor=false",
                "-c",
                "core.sshCommand=false",
                "-C",
                str(repo_dir),
                "show",
                "-s",
                "--format=%cI",
                rev,
                "--",
            ],
            capture_output=True,
            text=True,
            check=False,
            timeout=5,
            env=_sanitized_git_env(),
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if proc.returncode != 0:
        return None
    candidate = proc.stdout.strip()
    if not candidate:
        return None
    dt = parse_iso_timestamp(candidate)
    if dt is None:
        return None
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def _extract_direct_children_from_dir(
    pkg_root: Path,
    *,
    manifest_file: str,
    config_file: str,
    boundary: Path,
) -> list[str] | None:
    """Extract direct dependency names from a local materialized Lake package directory."""
    m_path = _safe_contained_path(pkg_root, manifest_file, boundary=boundary)
    if m_path is not None and m_path.is_file():
        m_text = read_contained_text(m_path, boundary=boundary, max_bytes=MAX_LOCKFILE_BYTES)
        raw_doc: Any = None
        if m_text is not None:
            try:
                raw_doc = json.loads(m_text)
            except (json.JSONDecodeError, RecursionError):
                raw_doc = None
        doc = _as_dict(raw_doc)
        if doc is not None:
            _rn, _pd, sub_entries = parse_lake_manifest_entries(doc)
            return [str(c["name"]) for c in sub_entries if not c["inherited"]]

    c_path = _safe_contained_path(pkg_root, config_file, boundary=boundary)
    if c_path is not None and c_path.is_file():
        try:
            cfg = parse_lake_config(c_path)
        except (OSError, ValueError):
            return None
        return [
            str(req_d["name"])
            for raw_req in _as_list(cfg.get("requires"))
            if (req_d := _as_dict(raw_req)) is not None
            and not req_d.get("conditional")
            and req_d.get("name")
        ]

    # Secondary local fallback if declared configFile wasn't present
    for alt in ("lakefile.toml", "lakefile.lean"):
        alt_path = _safe_contained_path(pkg_root, alt, boundary=boundary)
        if alt_path is not None and alt_path != c_path and alt_path.is_file():
            try:
                cfg = parse_lake_config(alt_path)
            except (OSError, ValueError):
                continue
            return [
                str(req_d["name"])
                for raw_req in _as_list(cfg.get("requires"))
                if (req_d := _as_dict(raw_req)) is not None
                and not req_d.get("conditional")
                and req_d.get("name")
            ]

    return None


def _fetch_remote_dep_children(
    entry: dict[str, Any],
    *,
    owner: str,
    repo: str,
    rev: str,
    rel_manifest: str,
    pool: RateLimitedHttpPool,
) -> tuple[str, str, list[str] | None, str | None, str | None]:
    """Fetch pinned-rev manifest (with ``configFile`` 404 fallback) from raw GitHub."""
    name = str(entry["name"])
    cache_key = f"manifest:{owner}/{repo}@{rev}:{rel_manifest}"
    m_url = build_safe_raw_github_url(owner, repo, rev, rel_manifest)
    if m_url is None:
        return (
            name,
            cache_key,
            None,
            None,
            f"Skipping unsafe Lean manifest URL components for {name}",
        )
    try:
        resp = pool.request("GET", m_url)
    except _NETWORK_ERRORS as exc:
        return (
            name,
            cache_key,
            None,
            None,
            f"Lean manifest fetch failed for {name}@{rev[:12]}: {exc}",
        )

    if resp.status == 200 and resp.body:
        try:
            raw_doc: Any = json.loads(resp.body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            return (
                name,
                cache_key,
                None,
                None,
                f"Lean manifest JSON decode failed for {name}@{rev[:12]}: {exc}",
            )
        doc = _as_dict(raw_doc)
        if doc is not None:
            _rn, _pd, sub_entries = parse_lake_manifest_entries(doc)
            children = [str(c["name"]) for c in sub_entries if not c["inherited"]]
            return name, cache_key, children, "manifest", None

    if resp.status == 404:
        primary_cfg = str(entry.get("configFile") or "lakefile.lean").strip() or "lakefile.lean"
        cfg_candidates: list[str] = [primary_cfg]
        if primary_cfg.lower() == "lakefile.lean":
            cfg_candidates.append("lakefile.toml")
        elif primary_cfg.lower() == "lakefile.toml":
            cfg_candidates.append("lakefile.lean")
        else:
            for alt_cfg in ("lakefile.toml", "lakefile.lean"):
                if alt_cfg not in cfg_candidates:
                    cfg_candidates.append(alt_cfg)

        for cfg_name in cfg_candidates:
            c_rel = _join_subdir(entry.get("subDir"), cfg_name)
            c_url = build_safe_raw_github_url(owner, repo, rev, c_rel)
            if c_url is None:
                return (
                    name,
                    cache_key,
                    None,
                    None,
                    f"Skipping unsafe Lean config URL components for {name}",
                )
            try:
                resp2 = pool.request("GET", c_url)
            except _NETWORK_ERRORS as exc:
                return (
                    name,
                    cache_key,
                    None,
                    None,
                    f"Lean config fallback fetch failed for {name}@{rev[:12]}: {exc}",
                )
            if resp2.status == 200 and resp2.body:
                try:
                    cfg = parse_lake_config(
                        None,
                        resp2.body.decode("utf-8", errors="replace"),
                        is_toml=c_rel.lower().endswith(".toml"),
                    )
                except ValueError as exc:
                    return (
                        name,
                        cache_key,
                        None,
                        None,
                        f"Lean config fallback parse failed for {name}@{rev[:12]}: {exc}",
                    )
                children = [
                    str(req_d["name"])
                    for raw_req in _as_list(cfg.get("requires"))
                    if (req_d := _as_dict(raw_req)) is not None
                    and not req_d.get("conditional")
                    and req_d.get("name")
                ]
                return name, cache_key, children, "config-fallback", None
            if resp2.status == 404:
                continue
            return (
                name,
                cache_key,
                None,
                None,
                f"Lean config fallback returned HTTP {resp2.status} for {name}@{rev[:12]}",
            )
        return name, cache_key, [], "missing", None

    return (
        name,
        cache_key,
        None,
        None,
        f"Lean manifest fetch returned HTTP {resp.status} for {name}@{rev[:12]}",
    )


def parse_lake_workspace(
    manifest_path: Path,
    *,
    repo_root: Path,
    offline: bool = False,
    cache: DepsCache | None = None,
    pool: RateLimitedHttpPool | None = None,
    use_local_git: bool = False,
    root_name_fallback: str | None = None,
) -> tuple[list[str], dict[str, DepNode], list[DepEdge], list[str]]:
    """Parse a Lean 4 ``lake-manifest.json`` workspace and reconstruct its transitive DAG."""
    manifest_text = read_contained_text(
        manifest_path, boundary=repo_root, max_bytes=MAX_LOCKFILE_BYTES
    )
    if manifest_text is None:
        raise ValueError(
            f"Lake manifest is missing, outside repository boundary, or exceeds "
            f"{MAX_LOCKFILE_BYTES} bytes: {manifest_path.name}"
        )
    raw_doc: Any = json.loads(manifest_text)
    doc = _as_dict(raw_doc)
    if doc is None:
        raise ValueError(f"Expected JSON object in {manifest_path}")

    manifest_dir = manifest_path.parent
    boundary_root = repo_root.resolve()
    warnings: list[str] = []

    manifest_root_name, packages_dir, entries = parse_lake_manifest_entries(doc)
    toolchain = _read_lean_toolchain(manifest_dir, boundary=boundary_root)

    root_toml = _safe_contained_path(manifest_dir, "lakefile.toml", boundary=boundary_root)
    root_lean = _safe_contained_path(manifest_dir, "lakefile.lean", boundary=boundary_root)
    lakefile_info: dict[str, Any]
    if root_toml is not None and root_toml.is_file():
        try:
            lakefile_info = parse_lake_config(root_toml, is_toml=True)
        except (OSError, ValueError) as exc:
            warnings.append(f"Failed to parse lakefile.toml: {exc}")
            lakefile_info = parse_lake_config(None)
    elif root_lean is not None and root_lean.is_file():
        try:
            lakefile_info = parse_lake_config(root_lean, is_toml=False)
        except (OSError, ValueError) as exc:
            warnings.append(f"Failed to parse lakefile.lean: {exc}")
            lakefile_info = parse_lake_config(None)
    else:
        lakefile_info = parse_lake_config(None)

    lakefile_name = (
        lakefile_info["name"].strip()
        if isinstance(lakefile_info.get("name"), str) and lakefile_info["name"].strip()
        else None
    )
    fallback_name = (
        root_name_fallback.strip()
        if isinstance(root_name_fallback, str) and root_name_fallback.strip()
        else None
    )
    root_name = (
        manifest_root_name or lakefile_name or fallback_name or manifest_dir.name or repo_root.name
    )
    root_version = (
        str(lakefile_info["version"]).strip()
        if isinstance(lakefile_info.get("version"), str) and str(lakefile_info["version"]).strip()
        else "local"
    )
    root_licenses = (
        [str(lakefile_info["license"]).strip()]
        if isinstance(lakefile_info.get("license"), str) and str(lakefile_info["license"]).strip()
        else []
    )
    root_desc = (
        str(lakefile_info["description"]).strip()
        if isinstance(lakefile_info.get("description"), str)
        and str(lakefile_info["description"]).strip()
        else None
    )

    root_purl = make_lean_purl(root_name, root_version)
    nodes: dict[str, DepNode] = {
        root_purl: DepNode(
            purl=root_purl,
            ecosystem="lean",
            name=root_name,
            version=root_version,
            is_root=True,
            is_workspace=True,
            licenses=root_licenses,
            description=root_desc,
            source_kind="workspace",
            lean_toolchain=toolchain,
        )
    }

    pkg_by_name: dict[str, str] = {}
    entry_by_name: dict[str, dict[str, Any]] = {}

    # 1. Build nodes for all manifest entries (path workspace nodes and git external nodes)
    for entry in entries:
        name = str(entry["name"])
        entry_by_name[name] = entry
        if entry["type"] == "path":
            rel_dir = entry.get("dir")
            pkg_dir = (
                _safe_contained_path(manifest_dir, rel_dir, boundary=boundary_root)
                if isinstance(rel_dir, str)
                else None
            )
            sub_tc = (
                _read_lean_toolchain(pkg_dir, boundary=boundary_root)
                if pkg_dir and pkg_dir.is_dir()
                else None
            )
            sub_ver = "local"
            sub_lics: list[str] = []
            sub_desc: str | None = None
            if pkg_dir and pkg_dir.is_dir():
                sub_cfg_path = _safe_contained_path(
                    pkg_dir,
                    str(entry.get("configFile") or "lakefile.lean"),
                    boundary=boundary_root,
                )
                if sub_cfg_path is not None and sub_cfg_path.is_file():
                    try:
                        sub_cfg = parse_lake_config(sub_cfg_path)
                    except (OSError, ValueError):
                        sub_cfg = None
                    if sub_cfg is not None:
                        if isinstance(sub_cfg.get("version"), str) and sub_cfg["version"].strip():
                            sub_ver = sub_cfg["version"].strip()
                        if isinstance(sub_cfg.get("license"), str) and sub_cfg["license"].strip():
                            sub_lics = [sub_cfg["license"].strip()]
                        if (
                            isinstance(sub_cfg.get("description"), str)
                            and sub_cfg["description"].strip()
                        ):
                            sub_desc = sub_cfg["description"].strip()

            purl = make_lean_purl(name, sub_ver)
            pkg_by_name[name] = purl
            if purl not in nodes:
                nodes[purl] = DepNode(
                    purl=purl,
                    ecosystem="lean",
                    name=name,
                    version=sub_ver,
                    is_root=False,
                    is_workspace=True,
                    licenses=sub_lics,
                    description=sub_desc,
                    source_kind="path",
                    lean_toolchain=sub_tc,
                )
        else:
            raw_url = entry.get("url")
            url_str = raw_url.strip() if isinstance(raw_url, str) and raw_url.strip() else None
            rev_raw = entry.get("rev")
            rev = rev_raw.strip() if isinstance(rev_raw, str) and rev_raw.strip() else "local"
            if is_hex40_rev(rev):
                rev = rev.lower()
            sub_dir = entry.get("subDir") if isinstance(entry.get("subDir"), str) else None

            gh = parse_github_owner_repo(url_str)
            canonical_repo = f"https://github.com/{gh[0]}/{gh[1]}" if gh is not None else url_str
            scope = str(entry.get("scope") or "").strip()
            if not scope and gh is not None:
                scope = gh[0]

            purl = make_lean_purl(name, rev, source_repo=canonical_repo, sub_dir=sub_dir)
            pkg_by_name[name] = purl
            if purl not in nodes:
                nodes[purl] = DepNode(
                    purl=purl,
                    ecosystem="lean",
                    name=name,
                    version=rev,
                    is_root=False,
                    is_workspace=False,
                    source_repo=canonical_repo,
                    source_kind="git",
                    lean_scope=scope or None,
                )

    # 2. Index root lakefile conditional requires & requirement strings
    cond_req_by_name: dict[str, str | None] = {}
    req_spec_by_name: dict[str, str] = {}
    for raw_req in _as_list(lakefile_info.get("requires")):
        req = _as_dict(raw_req)
        if req is None:
            continue
        rname = str(req.get("name") or "").strip()
        if not rname:
            continue
        if req.get("conditional") is True:
            cond_val = req.get("condition")
            cond_str = cond_val.strip() if isinstance(cond_val, str) and cond_val.strip() else None
            cond_req_by_name[rname] = cond_str
        spec_val = req.get("rev") or req.get("version")
        if isinstance(spec_val, str) and spec_val.strip():
            req_spec_by_name.setdefault(rname, spec_val.strip())

    # 3. Emit root direct edges (`inherited == False`)
    edges: list[DepEdge] = []
    targets_with_parent: set[str] = set()

    for entry in entries:
        if entry["inherited"]:
            continue
        name = str(entry["name"])
        target_purl = pkg_by_name.get(name)
        if target_purl is None or target_purl == root_purl:
            continue
        is_cond = name in cond_req_by_name
        edge_scope: EdgeScope = "optional" if is_cond else "runtime"
        cond = cond_req_by_name.get(name) if is_cond else None
        req_str = (
            str(entry["inputRev"]).strip()
            if isinstance(entry.get("inputRev"), str) and str(entry["inputRev"]).strip()
            else req_spec_by_name.get(name)
        )
        edges.append(
            DepEdge(
                source=root_purl,
                target=target_purl,
                scope=edge_scope,
                requirement=req_str,
                condition=cond,
            )
        )
        targets_with_parent.add(target_purl)

    # 4. Cross-package `testDriver`/`testRunner`/`lintDriver` -> `scope="dev"` edges
    for drv_key in ("testDriver", "lintDriver"):
        drv_val = lakefile_info.get(drv_key)
        if isinstance(drv_val, str) and "/" in drv_val:
            drv_pkg = drv_val.split("/", 1)[0].strip()
            drv_purl = pkg_by_name.get(drv_pkg)
            if drv_purl is not None and drv_purl != root_purl:
                edges.append(
                    DepEdge(
                        source=root_purl,
                        target=drv_purl,
                        scope="dev",
                        requirement=drv_val.strip(),
                    )
                )
                targets_with_parent.add(drv_purl)

    # 5. Reconstruct exact transitive edges: Path A (local) -> Path C (cache/remote)
    dep_children_map: dict[str, list[str]] = {}
    remote_to_fetch: list[tuple[dict[str, Any], str, str, str, str]] = []

    for entry in entries:
        name = str(entry["name"])
        purl = pkg_by_name[name]
        node = nodes[purl]

        if entry["type"] == "path":
            rel_dir = entry.get("dir")
            pkg_dir = (
                _safe_contained_path(manifest_dir, rel_dir, boundary=boundary_root)
                if isinstance(rel_dir, str)
                else None
            )
            if pkg_dir is not None and pkg_dir.is_dir():
                children = _extract_direct_children_from_dir(
                    pkg_dir,
                    manifest_file=str(entry.get("manifestFile") or "lake-manifest.json"),
                    config_file=str(entry.get("configFile") or "lakefile.lean"),
                    boundary=boundary_root,
                )
                if children is not None:
                    dep_children_map[name] = children
            continue

        # Path A: materialized local `.lake/packages/<name>/<subDir?>` (strictly contained!)
        base_pkg_dir = _safe_contained_path(
            manifest_dir, packages_dir, name, boundary=boundary_root
        )
        sub_dir = entry.get("subDir") if isinstance(entry.get("subDir"), str) else None
        pkg_root = (
            _safe_contained_path(base_pkg_dir, sub_dir, boundary=boundary_root)
            if (base_pkg_dir is not None and sub_dir)
            else base_pkg_dir
        )
        if base_pkg_dir is not None and pkg_root is not None and pkg_root.is_dir():
            rev_str = str(entry.get("rev") or "").strip()
            if is_hex40_rev(rev_str):
                rev_str = rev_str.lower()
            if use_local_git and rev_str and not node.published_at:
                git_date = _read_local_git_commit_date(base_pkg_dir, rev_str)
                if git_date is None and pkg_root != base_pkg_dir:
                    git_date = _read_local_git_commit_date(pkg_root, rev_str)
                if git_date is not None:
                    node.published_at = git_date
            if not node.lean_toolchain:
                sub_tc = _read_lean_toolchain(pkg_root, boundary=boundary_root)
                if sub_tc is None and pkg_root != base_pkg_dir:
                    sub_tc = _read_lean_toolchain(base_pkg_dir, boundary=boundary_root)
                if sub_tc is not None:
                    node.lean_toolchain = sub_tc
            local_children = _extract_direct_children_from_dir(
                pkg_root,
                manifest_file=str(entry.get("manifestFile") or "lake-manifest.json"),
                config_file=str(entry.get("configFile") or "lakefile.lean"),
                boundary=boundary_root,
            )
            if local_children is not None:
                dep_children_map[name] = local_children
                continue

        # Path C: cache lookup (permanent `immutable` only for 40-hex SHAs!) + remote fetch on miss
        gh = parse_github_owner_repo(entry.get("url"))
        rev_str = str(entry.get("rev") or "").strip()
        if is_hex40_rev(rev_str):
            rev_str = rev_str.lower()
        if gh is None or not rev_str or rev_str == "local":
            continue
        owner, repo = gh
        m_rel = _join_subdir(sub_dir, str(entry.get("manifestFile") or "lake-manifest.json"))
        cache_key = f"manifest:{owner}/{repo}@{rev_str}:{m_rel}"
        is_pinned_sha = is_hex40_rev(rev_str)

        if cache is not None:
            cached = (
                cache.get("immutable", cache_key, ecosystem="lean", ttl_seconds=None)
                if is_pinned_sha
                else cache.get(
                    "packages",
                    cache_key,
                    ecosystem="lean",
                    ttl_seconds=RESERVOIR_TTL_SECONDS,
                    allow_stale=offline,
                )
            )
            cached_data = _as_dict(cached.data) if cached is not None else None
            if cached_data is not None and isinstance(cached_data.get("directChildren"), list):
                dep_children_map[name] = [
                    str(c) for c in _as_list(cached_data["directChildren"]) if isinstance(c, str)
                ]
                continue

        if not offline and pool is not None:
            remote_to_fetch.append((entry, owner, repo, rev_str, m_rel))

    if remote_to_fetch and pool is not None:

        def _fetch_one(
            item: tuple[dict[str, Any], str, str, str, str],
        ) -> tuple[str, str, str, list[str] | None, str | None, str | None]:
            e, own, rep, rv, rel = item
            nm, ck, kids, sk, warn = _fetch_remote_dep_children(
                e, owner=own, repo=rep, rev=rv, rel_manifest=rel, pool=pool
            )
            return nm, ck, rv, kids, sk, warn

        for name, cache_key, rv, children, src_kind, warning in pool.map_tasks(
            _fetch_one, remote_to_fetch, max_workers=8
        ):
            if warning:
                warnings.append(warning)
            if children is not None:
                dep_children_map[name] = children
                if cache is not None and src_kind is not None:
                    ns = "immutable" if is_hex40_rev(rv) else "packages"
                    cache.put(
                        ns,
                        cache_key,
                        {"directChildren": children, "source": src_kind},
                        ecosystem="lean",
                    )

    # Emit reconstructed internal transitive edges
    for pname in sorted(dep_children_map):
        src_purl = pkg_by_name.get(pname)
        if src_purl is None:
            continue
        for child_name in dep_children_map[pname]:
            tgt_purl = pkg_by_name.get(child_name)
            if tgt_purl is None or tgt_purl == src_purl:
                continue
            edges.append(DepEdge(source=src_purl, target=tgt_purl, scope="runtime"))
            targets_with_parent.add(tgt_purl)

    # 6. Offline unmaterialized fallback: link unparented `inherited: true` packages with warning
    unparented_names: list[str] = []
    for entry in entries:
        if not entry["inherited"]:
            continue
        name = str(entry["name"])
        tgt_purl = pkg_by_name.get(name)
        if tgt_purl is None or tgt_purl in targets_with_parent or tgt_purl == root_purl:
            continue
        unparented_names.append(name)
        req_str = (
            str(entry["inputRev"]).strip()
            if isinstance(entry.get("inputRev"), str) and str(entry["inputRev"]).strip()
            else None
        )
        edges.append(
            DepEdge(
                source=root_purl,
                target=tgt_purl,
                scope="runtime",
                requirement=req_str,
            )
        )
        targets_with_parent.add(tgt_purl)

    if unparented_names:
        warnings.append(
            f"Transitive Lean edges for {len(unparented_names)} inherited package(s) "
            f"({', '.join(sorted(unparented_names))}) could not be reconstructed; "
            "materialize .lake/packages or run in online mode for exact transitive edges."
        )

    return [root_purl], nodes, edges, warnings


# ── Reservoir Static-Index & GitHub Commit-Date Helpers ───────────────────────


def resolve_lean_reservoir_scope_pkg(node: DepNode) -> tuple[str, str] | None:
    """Resolve Reservoir ``(owner, package_name)`` for a Lean ``DepNode``."""
    pkg_name = node.name.strip()
    if not pkg_name:
        return None
    if node.lean_scope and node.lean_scope.strip():
        return node.lean_scope.strip(), pkg_name
    gh = parse_github_owner_repo(node.source_repo)
    if gh is not None:
        return gh[0], pkg_name
    if node.purl.startswith("pkg:github/"):
        body = node.purl[len("pkg:github/") :].split("#", 1)[0].split("?", 1)[0]
        name_part = body.rsplit("@", 1)[0]
        if "/" in name_part:
            owner = urllib.parse.unquote(name_part.split("/", 1)[0])
            if owner:
                return owner, pkg_name
    return None


def fetch_reservoir_json(
    owner: str,
    pkg: str,
    kind: Literal["metadata", "versions", "builds"],
    *,
    cache: DepsCache,
    pool: RateLimitedHttpPool | None,
    options: DepsOptions,
) -> tuple[dict[str, Any] | None, bool, str | None]:
    """Fetch Reservoir static-index JSON with 24h TTL, ``ETag``/``304``, and GitHub mirror fallback.

    Always normalizes ``owner`` and ``pkg`` to lowercase for Reservoir's static
    ``/index/<owner_lo>/<pkg_lo>/{metadata,versions,builds}.json`` paths.

    Returns ``(json_dict_or_none, was_cache_hit, warning_or_none)``.
    """
    owner_lo = owner.strip().lower()
    pkg_lo = pkg.strip().lower()
    if not _is_safe_gh_ident(owner_lo) or not _is_safe_gh_ident(pkg_lo):
        return None, False, None

    cache_key = f"reservoir:{owner_lo}/{pkg_lo}/{kind}"
    entry = cache.get(
        "packages",
        cache_key,
        ecosystem="lean",
        ttl_seconds=RESERVOIR_TTL_SECONDS,
        allow_stale=True,
    )
    entry_data = _as_dict(entry.data) if entry is not None else None

    if options.offline:
        if entry_data is not None:
            if entry_data.get("_reservoirMiss") is True:
                return None, True, None
            return entry_data, True, None
        return None, False, None

    if not options.refresh and entry is not None and entry.is_fresh and entry_data is not None:
        if entry_data.get("_reservoirMiss") is True:
            return None, True, None
        return entry_data, True, None

    if pool is None:
        if entry_data is not None and entry_data.get("_reservoirMiss") is not True:
            return entry_data, False, None
        return None, False, None

    enc_o = urllib.parse.quote(owner_lo, safe="")
    enc_p = urllib.parse.quote(pkg_lo, safe="")
    primary_url = f"{RESERVOIR_INDEX_BASE}/{enc_o}/{enc_p}/{kind}.json"
    mirror_url = f"{RESERVOIR_MIRROR_BASE}/{enc_o}/{enc_p}/{kind}.json"

    req_headers: dict[str, str] = {}
    if entry is not None and entry.etag:
        req_headers["If-None-Match"] = entry.etag
    elif entry is not None and entry.last_modified:
        req_headers["If-Modified-Since"] = entry.last_modified

    primary_err: str | None = None
    primary_status: int | None = None
    try:
        resp = pool.request("GET", primary_url, headers=req_headers)
        primary_status = resp.status
        if resp.status == 304 and entry_data is not None:
            cache.put(
                "packages",
                cache_key,
                entry_data,
                ecosystem="lean",
                etag=resp.headers.get("etag") or (entry.etag if entry else None),
                last_modified=resp.headers.get("last-modified")
                or (entry.last_modified if entry else None),
            )
            if entry_data.get("_reservoirMiss") is True:
                return None, False, None
            return entry_data, False, None

        if resp.status == 200 and resp.body:
            raw_doc: Any = json.loads(resp.body.decode("utf-8"))
            doc = _as_dict(raw_doc)
            if doc is not None:
                cache.put(
                    "packages",
                    cache_key,
                    doc,
                    ecosystem="lean",
                    etag=resp.headers.get("etag"),
                    last_modified=resp.headers.get("last-modified"),
                )
                return doc, False, None
            primary_err = f"Reservoir {kind}.json returned non-object JSON for {owner_lo}/{pkg_lo}"
        else:
            primary_err = (
                f"Reservoir {kind}.json returned HTTP {resp.status} for {owner_lo}/{pkg_lo}"
            )
    except _NETWORK_ERRORS as exc:
        primary_err = f"Reservoir {kind}.json fetch failed for {owner_lo}/{pkg_lo}: {exc}"

    # Mirror fallback on raw.githubusercontent.com/leanprover/reservoir-index/master/...
    try:
        m_resp = pool.request("GET", mirror_url)
    except _NETWORK_ERRORS as exc:
        stale = (
            entry_data
            if entry_data is not None and entry_data.get("_reservoirMiss") is not True
            else None
        )
        return stale, False, f"{primary_err}; mirror fallback failed: {exc}"

    if m_resp.status == 200 and m_resp.body:
        try:
            raw_m: Any = json.loads(m_resp.body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            stale = (
                entry_data
                if entry_data is not None and entry_data.get("_reservoirMiss") is not True
                else None
            )
            return stale, False, f"Reservoir mirror decode failed for {owner_lo}/{pkg_lo}: {exc}"
        m_doc = _as_dict(raw_m)
        if m_doc is not None:
            cache.put(
                "packages",
                cache_key,
                m_doc,
                ecosystem="lean",
                etag=m_resp.headers.get("etag"),
                last_modified=m_resp.headers.get("last-modified"),
            )
            return m_doc, False, None

    if primary_status == 404 and m_resp.status == 404:
        # Legitimately absent from Reservoir; cache miss cleanly with no error warning.
        cache.put("packages", cache_key, {"_reservoirMiss": True}, ecosystem="lean")
        return None, False, None

    stale = (
        entry_data
        if entry_data is not None and entry_data.get("_reservoirMiss") is not True
        else None
    )
    return stale, False, f"{primary_err}; mirror returned HTTP {m_resp.status}"


def select_reservoir_latest_version(
    versions_doc: dict[str, Any],
) -> tuple[str | None, dict[str, dict[str, Any]]]:
    """Extract ``(latest_revision_or_ver, by_revision_map)`` from Reservoir ``versions.json``."""
    vlist = [v for raw in _as_list(versions_doc.get("data")) if (v := _as_dict(raw)) is not None]
    by_rev: dict[str, dict[str, Any]] = {}
    for row in vlist:
        rev = row.get("revision")
        if isinstance(rev, str) and rev.strip():
            rev_norm = rev.strip().lower() if is_hex40_rev(rev) else rev.strip()
            if rev_norm not in by_rev:
                by_rev[rev_norm] = row

    if not vlist:
        return None, by_rev

    # Pick newest by ISO date when dates exist, preserving Reservoir's newest-first tie order
    best_row = vlist[0]
    best_dt = parse_iso_timestamp(
        best_row.get("date") if isinstance(best_row.get("date"), str) else None
    )
    for row in vlist[1:]:
        dt = parse_iso_timestamp(row.get("date") if isinstance(row.get("date"), str) else None)
        if dt is not None and (best_dt is None or dt > best_dt):
            best_dt = dt
            best_row = row

    latest_rev = best_row.get("revision")
    if isinstance(latest_rev, str) and latest_rev.strip():
        latest_clean = latest_rev.strip()
        return (latest_clean.lower() if is_hex40_rev(latest_clean) else latest_clean), by_rev
    latest_tag = best_row.get("tag")
    if isinstance(latest_tag, str) and latest_tag.strip():
        return latest_tag.strip(), by_rev
    latest_ver = best_row.get("version")
    if isinstance(latest_ver, str) and latest_ver.strip():
        return latest_ver.strip(), by_rev
    return None, by_rev


def _reservoir_build_timestamp(row: dict[str, Any]) -> datetime | None:
    for field_name in ("date", "builtAt", "createdAt"):
        raw = row.get(field_name)
        if isinstance(raw, str) and raw.strip():
            dt = parse_iso_timestamp(raw)
            if dt is not None:
                return dt
    return None


def select_reservoir_build(
    builds_doc: dict[str, Any],
    *,
    rev: str,
    root_toolchain: str | None,
) -> dict[str, Any] | None:
    """Select the best Reservoir ``builds.json`` row for ``(rev, root_toolchain)``.

    Priority:
    1. ``(revision == rev, toolchain == root_toolchain, built == True)``
    2. ``(revision == rev, built == True)``
    3. Latest ``built == True`` row with a non-negative integer ``archiveSize``
       (preferring rows matching ``root_toolchain`` when available, ordered by
       newest build timestamp with original order as tie-breaker).
    """
    valid = [
        b
        for raw in _as_list(builds_doc.get("data"))
        if (b := _as_dict(raw)) is not None
        and b.get("built") is True
        and not isinstance(b.get("archiveSize"), bool)
        and isinstance(b.get("archiveSize"), int)
        and b["archiveSize"] >= 0
    ]
    if not valid:
        return None
    rev_norm = rev.strip().lower() if is_hex40_rev(rev) else rev.strip()

    def _matches_rev(row: dict[str, Any]) -> bool:
        raw_r = row.get("revision")
        if not isinstance(raw_r, str):
            return False
        r_clean = raw_r.strip()
        return (r_clean.lower() if is_hex40_rev(r_clean) else r_clean) == rev_norm

    if root_toolchain:
        for row in valid:
            if _matches_rev(row) and row.get("toolchain") == root_toolchain:
                return row
    for row in valid:
        if _matches_rev(row):
            return row

    candidates = valid
    if root_toolchain:
        tc_matches = [row for row in valid if row.get("toolchain") == root_toolchain]
        if tc_matches:
            candidates = tc_matches

    best_row = candidates[0]
    best_dt = _reservoir_build_timestamp(best_row)
    for row in candidates[1:]:
        dt = _reservoir_build_timestamp(row)
        if dt is not None and (best_dt is None or dt > best_dt):
            best_dt = dt
            best_row = row
    return best_row


def fetch_github_commit_date(
    owner: str,
    repo: str,
    rev: str,
    *,
    cache: DepsCache,
    pool: RateLimitedHttpPool | None,
    offline: bool,
) -> tuple[str | None, bool, str | None]:
    """Fetch a pinned GitHub commit's ISO-8601 date, cached permanently in ``immutable/lean``.

    Honors ``GITHUB_TOKEN`` in the environment when present.
    Returns ``(iso_date_or_none, was_cache_hit, warning_or_none)``.
    """
    owner_clean = owner.strip()
    repo_clean = repo.strip()
    rev_clean = rev.strip().lower()
    if (
        not _is_safe_gh_ident(owner_clean)
        or not _is_safe_gh_ident(repo_clean)
        or not is_hex40_rev(rev_clean)
    ):
        return None, False, None

    cache_key = f"gh-commit:{owner_clean}/{repo_clean}@{rev_clean}"
    cached = cache.get("immutable", cache_key, ecosystem="lean", ttl_seconds=None)
    cached_data = _as_dict(cached.data) if cached is not None else None
    if cached_data is not None:
        pub = cached_data.get("publishedAt")
        return (pub if isinstance(pub, str) and pub else None), True, None

    if offline or pool is None:
        return None, False, None

    url = (
        f"{GITHUB_API_BASE}/repos/{urllib.parse.quote(owner_clean, safe='')}/"
        f"{urllib.parse.quote(repo_clean, safe='')}/commits/{urllib.parse.quote(rev_clean, safe='')}"
    )
    headers: dict[str, str] = {"Accept": "application/vnd.github+json"}
    gh_token = os.environ.get("GITHUB_TOKEN", "").strip()
    if gh_token:
        headers["Authorization"] = f"Bearer {gh_token}"

    try:
        status, _hdrs, raw_doc = pool.get_json(url, headers=headers)
    except _NETWORK_ERRORS as exc:
        return (
            None,
            False,
            f"GitHub commit date fetch failed for {owner_clean}/{repo_clean}@{rev_clean[:12]}: {exc}",
        )

    doc = _as_dict(raw_doc)
    if status == 200 and doc is not None:
        commit_obj = _as_dict(doc.get("commit")) or {}
        committer = _as_dict(commit_obj.get("committer")) or {}
        author = _as_dict(commit_obj.get("author")) or {}
        raw_date = committer.get("date") or author.get("date")
        if isinstance(raw_date, str) and raw_date.strip():
            dt = parse_iso_timestamp(raw_date.strip())
            iso_date = dt.strftime("%Y-%m-%dT%H:%M:%SZ") if dt is not None else raw_date.strip()
            cache.put("immutable", cache_key, {"publishedAt": iso_date}, ecosystem="lean")
            return iso_date, False, None

    if status == 404:
        return None, False, None

    return (
        None,
        False,
        f"GitHub commit date returned HTTP {status} for {owner_clean}/{repo_clean}@{rev_clean[:12]}",
    )


__all__ = [
    "GITHUB_API_BASE",
    "MAX_LAKE_CONFIG_BYTES",
    "RAW_GITHUB_BASE",
    "RESERVOIR_INDEX_BASE",
    "RESERVOIR_MIRROR_BASE",
    "RESERVOIR_TTL_SECONDS",
    "build_safe_raw_github_url",
    "fetch_github_commit_date",
    "fetch_reservoir_json",
    "is_hex40_rev",
    "parse_github_owner_repo",
    "parse_lake_config",
    "parse_lake_manifest_entries",
    "parse_lake_workspace",
    "resolve_lean_reservoir_scope_pkg",
    "select_reservoir_build",
    "select_reservoir_latest_version",
]
