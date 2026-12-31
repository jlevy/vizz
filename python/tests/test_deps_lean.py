"""100% offline deterministic tests for Lean 4 / Lake / Reservoir extraction & enrichment."""

from __future__ import annotations

import io
import json
import subprocess
from collections.abc import Callable, Mapping
from contextlib import redirect_stdout
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest

from vizz import cli
from vizz.deps import (
    DepsCache,
    DepsGraph,
    DepsOptions,
    HttpResponse,
    RateLimitedHttpPool,
    compute_graph_analytics,
    discover_lockfiles,
    enrich_graph_tier1,
    enrich_graph_tier2,
    export_cyclonedx,
    export_spdx,
    extract_deps,
    make_lean_purl,
    make_purl,
    parse_github_owner_repo,
    parse_lake_config,
    parse_lake_manifest_entries,
    parse_lake_workspace,
    parse_purl,
    parse_remote_spec,
    resolve_remote_package,
)
from vizz.deps.models import DepNode, Ecosystem

REV_BATTERIES = "22e7ff97d04609a39a33522f3057e47acc38d8c7"
REV_BATTERIES_NEW = "99999997d04609a39a33522f3057e47acc38d8c9"
REV_AESOP = "f87ccd51e281863b9c2122609584fed4e6146ead"
REV_QQ = "8fd9207ab2d145907fc9e34d772fe56a188c195f"
REV_IMPORT_GRAPH = "f056aa77bfb9d33973444dc50bde42e58afbdc39"
REV_CLI = "176e4337311004b244d9b1ff6574406153a40960"
REV_SUBVERSO = "aa11bb22cc33dd44ee55ff660011223344556677"
REV_MATHLIB = "3b556f815b813d7d43e156c4ffc2c07abb413ce0"
REV_TAUCETI = "6126d8b4e2adda5ea6204123aea00939e34c7212"

TOOLCHAIN_438 = "leanprover/lean4:v4.38.0-rc2"
TOOLCHAIN_437 = "leanprover/lean4:v4.37.1"


class FakeClock:
    def __init__(self, start: float = 1_800_000_000.0) -> None:
        self.now = start

    def __call__(self) -> float:
        return self.now

    def advance(self, seconds: float) -> None:
        self.now += seconds


class RecordingTransport:
    """Deterministic mock HTTP Transport recording every request (zero live sockets)."""

    def __init__(
        self,
        handler: Callable[[str, str, Mapping[str, str], bytes | None], HttpResponse],
    ) -> None:
        self._handler = handler
        self.calls: list[dict[str, Any]] = []

    def request(
        self,
        method: str,
        url: str,
        *,
        headers: Mapping[str, str],
        body: bytes | None,
        timeout: float,
    ) -> HttpResponse:
        self.calls.append(
            {
                "method": method,
                "url": url,
                "headers": {k.lower(): v for k, v in headers.items()},
                "body": body,
                "timeout": timeout,
            }
        )
        return self._handler(method, url, headers, body)


def _json_response(
    payload: Any,
    *,
    status: int = 200,
    headers: dict[str, str] | None = None,
) -> HttpResponse:
    raw = json.dumps(payload).encode("utf-8")
    return HttpResponse(
        status=status,
        headers=headers or {"content-type": "application/json"},
        body=raw,
        wire_bytes=len(raw),
    )


def _text_response(
    text: str,
    *,
    status: int = 200,
    headers: dict[str, str] | None = None,
) -> HttpResponse:
    raw = text.encode("utf-8")
    return HttpResponse(
        status=status,
        headers=headers or {"content-type": "text/plain"},
        body=raw,
        wire_bytes=len(raw),
    )


def _make_pool(transport: RecordingTransport) -> RateLimitedHttpPool:
    return RateLimitedHttpPool(
        transport=transport,
        sleep_fn=lambda _s: None,
        rand_fn=lambda _a, _b: 0.0,
        max_retries=0,
    )


def _sample_mathlib_manifest() -> dict[str, Any]:
    return {
        "version": "1.3.0",
        "packagesDir": ".lake/packages",
        "packages": [
            {
                "url": "https://github.com/leanprover-community/batteries",
                "type": "git",
                "subDir": None,
                "scope": "leanprover-community",
                "rev": REV_BATTERIES,
                "name": "batteries",
                "manifestFile": "lake-manifest.json",
                "inputRev": "main",
                "inherited": False,
                "configFile": "lakefile.toml",
            },
            {
                "url": "https://github.com/leanprover-community/quote4",
                "type": "git",
                "subDir": None,
                "scope": "leanprover-community",
                "rev": REV_QQ,
                "name": "Qq",
                "manifestFile": "lake-manifest.json",
                "inputRev": "master",
                "inherited": False,
                "configFile": "lakefile.toml",
            },
            {
                "url": "https://github.com/leanprover-community/aesop",
                "type": "git",
                "subDir": None,
                "scope": "leanprover-community",
                "rev": REV_AESOP,
                "name": "aesop",
                "manifestFile": "lake-manifest.json",
                "inputRev": "master",
                "inherited": False,
                "configFile": "lakefile.toml",
            },
            {
                "url": "https://github.com/leanprover-community/import-graph",
                "type": "git",
                "subDir": None,
                "scope": "leanprover-community",
                "rev": REV_IMPORT_GRAPH,
                "name": "importGraph",
                "manifestFile": "lake-manifest.json",
                "inputRev": "main",
                "inherited": False,
                "configFile": "lakefile.toml",
            },
            {
                "url": "https://github.com/leanprover/subverso.git",
                "type": "git",
                "subDir": None,
                "scope": "",
                "rev": REV_SUBVERSO,
                "name": "subverso",
                "manifestFile": "lake-manifest.json",
                "inputRev": "main",
                "inherited": False,
                "configFile": "lakefile.lean",
            },
            {
                "url": "https://github.com/leanprover/lean4-cli",
                "type": "git",
                "subDir": None,
                "scope": "leanprover",
                "rev": REV_CLI,
                "name": "Cli",
                "manifestFile": "lake-manifest.json",
                "inputRev": "v4.38.0-rc2",
                "inherited": True,
                "configFile": "lakefile.toml",
            },
        ],
        "name": "mathlib",
        "lakeDir": ".lake",
    }


# ── 1. PURL & GitHub URL Parsing ──────────────────────────────────────────────


def test_lean_purl_and_github_url_parsing() -> None:
    assert parse_github_owner_repo("https://github.com/leanprover-community/quote4") == (
        "leanprover-community",
        "quote4",
    )
    assert parse_github_owner_repo("https://github.com/PatrickMassot/checkdecls.git") == (
        "PatrickMassot",
        "checkdecls",
    )
    assert parse_github_owner_repo("git@github.com:leanprover/verso.git") == (
        "leanprover",
        "verso",
    )
    assert parse_github_owner_repo("github.com/leanprover-community/mathlib4/") == (
        "leanprover-community",
        "mathlib4",
    )
    assert parse_github_owner_repo("https://gitlab.com/org/repo.git") is None
    assert parse_github_owner_repo(None) is None

    # Standards-compliant pkg:github with optional #subDir
    p_gh = make_lean_purl(
        "Qq",
        REV_QQ,
        source_repo="https://github.com/leanprover-community/quote4.git",
    )
    assert p_gh == f"pkg:github/leanprover-community/quote4@{REV_QQ}"
    assert parse_purl(p_gh) == ("lean", "leanprover-community/quote4", REV_QQ)

    p_sub = make_lean_purl(
        "subpkg",
        REV_CLI,
        source_repo="github.com/org/mono",
        sub_dir="/packages/lean-sub/",
    )
    assert p_sub == f"pkg:github/org/mono@{REV_CLI}#packages/lean-sub"
    assert parse_purl(p_sub) == ("lean", "org/mono", REV_CLI)

    # Non-GitHub fallback emits pkg:generic with ?vcs_url and #subDir
    p_gen = make_lean_purl(
        "my-lib",
        REV_BATTERIES,
        source_repo="https://gitlab.com/acme/my-lib.git",
        sub_dir="core",
    )
    assert p_gen.startswith(f"pkg:generic/my-lib@{REV_BATTERIES}?vcs_url=")
    assert p_gen.endswith("#core")
    assert parse_purl(p_gen) == ("lean", "my-lib", REV_BATTERIES)

    # make_purl("lean", ...) delegates cleanly to make_lean_purl
    assert make_purl("lean", "localpkg", None) == "pkg:generic/localpkg@local"
    assert parse_purl("pkg:generic/localpkg@local") == ("lean", "localpkg", "local")

    # Unsupported ecosystems still raise
    with pytest.raises(ValueError, match="Unsupported PURL ecosystem"):
        parse_purl("pkg:maven/org.apache/commons@1.0.0")


# ── 2. Manifest Version Parsing (v5/v6 inductive, v7 flat, 1.0.0-1.3.0) ──────


def test_parse_lake_manifest_entries_all_schema_versions() -> None:
    # v6 inductive encoding
    v6_doc = {
        "version": 6,
        "packagesDir": "lake-packages",
        "name": "legacy_pkg",
        "packages": [
            {
                "git": {
                    "url": "https://github.com/leanprover-community/batteries.git",
                    "subDir?": None,
                    "rev": REV_BATTERIES,
                    "name": "batteries",
                    "inputRev?": "main",
                    "inherited": False,
                }
            },
            {
                "path": {
                    "name": "local_helper",
                    "dir": "./helper",
                    "inherited": False,
                }
            },
        ],
    }
    root_name, pkg_dir, entries = parse_lake_manifest_entries(v6_doc)
    assert root_name == "legacy_pkg"
    assert pkg_dir == "lake-packages"
    assert len(entries) == 2
    assert entries[0]["type"] == "git"
    assert entries[0]["name"] == "batteries"
    assert entries[0]["rev"] == REV_BATTERIES
    assert entries[0]["inputRev"] == "main"
    assert entries[0]["subDir"] is None
    assert entries[1]["type"] == "path"
    assert entries[1]["dir"] == "./helper"

    # v7 flat encoding
    v7_doc = {
        "version": 7,
        "packagesDir": ".lake/packages",
        "name": "v7_pkg",
        "packages": [
            {
                "type": "git",
                "name": "Cli",
                "url": "https://github.com/leanprover/lean4-cli",
                "rev": REV_CLI,
                "inherited": True,
                "configFile": "lakefile.toml",
            }
        ],
    }
    r7, pd7, e7 = parse_lake_manifest_entries(v7_doc)
    assert r7 == "v7_pkg"
    assert pd7 == ".lake/packages"
    assert e7[0]["type"] == "git"
    assert e7[0]["inherited"] is True
    assert e7[0]["configFile"] == "lakefile.toml"

    # Semver "1.3.0" encoding
    r13, pd13, e13 = parse_lake_manifest_entries(_sample_mathlib_manifest())
    assert r13 == "mathlib"
    assert pd13 == ".lake/packages"
    assert len(e13) == 6


# ── 3. lakefile.toml and lakefile.lean Parsing ────────────────────────────────


def test_parse_lake_config_toml_and_lean() -> None:
    toml_text = """
name = "FLT"
version = "0.2.0"
license = "Apache-2.0"
description = "Fermat's Last Theorem formalization"
testDriver = "FLTTest"
lintDriver = "batteries/runLinter"

[[require]]
name = "mathlib"
scope = "leanprover-community"
rev = "v4.38.0-rc2"

[[require]]
name = "checkdecls"
git = { url = "https://github.com/PatrickMassot/checkdecls.git", subDir = "pkg" }
"""
    cfg_toml = parse_lake_config(None, toml_text, is_toml=True)
    assert cfg_toml["format"] == "toml"
    assert cfg_toml["name"] == "FLT"
    assert cfg_toml["version"] == "0.2.0"
    assert cfg_toml["license"] == "Apache-2.0"
    assert cfg_toml["testDriver"] == "FLTTest"
    assert cfg_toml["lintDriver"] == "batteries/runLinter"
    assert len(cfg_toml["requires"]) == 2
    assert cfg_toml["requires"][0]["name"] == "mathlib"
    assert cfg_toml["requires"][1]["subDir"] == "pkg"

    lean_text = """
import Lake
open Lake DSL

/-
require commented_out from git "https://github.com/fake/ignored"
-/
-- require line_commented from git "https://github.com/fake/ignored2"

package «mathlib» where
  testRunner := "MathlibTest/run"
  lintDriver := "batteries/runLinter"

require "leanprover-community" / "batteries" @ git "main"
require Qq from git "https://github.com/leanprover-community/quote4" @ "master"
require «import-graph» from git
  "https://github.com/leanprover-community/import-graph" @ "main"

meta if get_config? env = some "dev" then
require «doc-gen4» from git
  "https://github.com/leanprover/doc-gen4" @ "main"

meta if get_config? bench = some "1" then require benchpkg from git "https://github.com/org/bench" @ "v1"
"""
    cfg_lean = parse_lake_config(None, lean_text, is_toml=False)
    assert cfg_lean["format"] == "lean"
    assert cfg_lean["name"] == "mathlib"
    assert cfg_lean["testDriver"] == "MathlibTest/run"
    assert cfg_lean["lintDriver"] == "batteries/runLinter"

    reqs = {r["name"]: r for r in cfg_lean["requires"]}
    assert set(reqs) == {"batteries", "Qq", "import-graph", "doc-gen4", "benchpkg"}
    assert reqs["batteries"]["scope"] == "leanprover-community"
    assert reqs["batteries"]["conditional"] is False
    assert reqs["import-graph"]["git"] == "https://github.com/leanprover-community/import-graph"
    assert reqs["import-graph"]["conditional"] is False
    assert reqs["doc-gen4"]["conditional"] is True
    assert 'get_config? env = some "dev"' in str(reqs["doc-gen4"]["condition"])
    assert reqs["benchpkg"]["conditional"] is True


# ── 4. Path A Local Materialized Reconstruction & Discovery ───────────────────


def test_path_a_local_materialized_dag_git_date_and_skip_dot_lake(tmp_path: Path) -> None:
    repo = tmp_path / "mathlib_workspace"
    repo.mkdir()

    manifest = _sample_mathlib_manifest()
    # Add a local path workspace package + a conditional meta-if package
    manifest["packages"].append(
        {
            "type": "path",
            "name": "local_extras",
            "dir": "./extras",
            "inherited": False,
            "configFile": "lakefile.toml",
            "manifestFile": "lake-manifest.json",
        }
    )
    manifest["packages"].append(
        {
            "url": "https://github.com/leanprover/doc-gen4",
            "type": "git",
            "subDir": None,
            "scope": "leanprover",
            "rev": "1111111111111111111111111111111111111111",
            "name": "doc-gen4",
            "manifestFile": "lake-manifest.json",
            "inputRev": "main",
            "inherited": False,
            "configFile": "lakefile.lean",
        }
    )
    (repo / "lake-manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    (repo / "lean-toolchain").write_text(f"{TOOLCHAIN_438}\n", encoding="utf-8")
    (repo / "lakefile.lean").write_text(
        "package mathlib where\n"
        '  lintDriver := "batteries/runLinter"\n'
        'meta if get_config? env = some "dev" then\n'
        'require «doc-gen4» from git "https://github.com/leanprover/doc-gen4" @ "main"\n',
        encoding="utf-8",
    )

    # Local path workspace package
    extras_dir = repo / "extras"
    extras_dir.mkdir()
    (extras_dir / "lakefile.toml").write_text(
        'name = "local_extras"\nversion = "0.1.0"\n[[require]]\nname = "Qq"\n',
        encoding="utf-8",
    )

    # Materialize .lake/packages/*
    pkgs_dir = repo / ".lake" / "packages"
    for pkg_name in ("batteries", "Qq", "aesop", "importGraph", "subverso", "Cli", "doc-gen4"):
        (pkgs_dir / pkg_name).mkdir(parents=True)

    # batteries: leaf
    (pkgs_dir / "batteries" / "lake-manifest.json").write_text(
        json.dumps({"version": "1.3.0", "name": "batteries", "packages": []}),
        encoding="utf-8",
    )
    # Initialize a real tiny local git repo inside batteries to test local commit date extraction
    bat_dir = pkgs_dir / "batteries"
    subprocess.run(["git", "init", "-q"], cwd=bat_dir, check=True)
    subprocess.run(["git", "config", "user.email", "test@example.com"], cwd=bat_dir, check=True)
    subprocess.run(["git", "config", "user.name", "Test"], cwd=bat_dir, check=True)
    subprocess.run(["git", "add", "lake-manifest.json"], cwd=bat_dir, check=True)
    git_env = {
        "GIT_AUTHOR_DATE": "2026-12-10T08:00:00Z",
        "GIT_COMMITTER_DATE": "2026-12-10T08:00:00Z",
        "PATH": "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin",
    }
    subprocess.run(["git", "commit", "-q", "-m", "init"], cwd=bat_dir, env=git_env, check=True)
    real_rev = subprocess.run(
        ["git", "rev-parse", "HEAD"], cwd=bat_dir, capture_output=True, text=True, check=True
    ).stdout.strip()
    # Update manifest's batteries rev to match the local commit SHA
    manifest["packages"][0]["rev"] = real_rev
    (repo / "lake-manifest.json").write_text(json.dumps(manifest), encoding="utf-8")

    # aesop -> batteries (creates diamond on batteries!)
    (pkgs_dir / "aesop" / "lake-manifest.json").write_text(
        json.dumps(
            {
                "version": "1.3.0",
                "name": "aesop",
                "packages": [
                    {
                        "type": "git",
                        "name": "batteries",
                        "url": "https://github.com/leanprover-community/batteries",
                        "rev": real_rev,
                        "inherited": False,
                    }
                ],
            }
        ),
        encoding="utf-8",
    )
    # importGraph -> Cli (depth 2 inherited!)
    (pkgs_dir / "importGraph" / "lake-manifest.json").write_text(
        json.dumps(
            {
                "version": "1.3.0",
                "name": "importGraph",
                "packages": [
                    {
                        "type": "git",
                        "name": "Cli",
                        "url": "https://github.com/leanprover/lean4-cli",
                        "rev": REV_CLI,
                        "inherited": False,
                    }
                ],
            }
        ),
        encoding="utf-8",
    )
    # subverso omits lake-manifest.json, relies on lakefile.lean configFile fallback -> Cli
    (pkgs_dir / "subverso" / "lakefile.lean").write_text(
        'package subverso\nrequire Cli from git "https://github.com/leanprover/lean4-cli" @ "main"\n',
        encoding="utf-8",
    )
    (pkgs_dir / "Qq" / "lake-manifest.json").write_text(
        json.dumps({"version": "1.3.0", "name": "Qq", "packages": []}),
        encoding="utf-8",
    )
    (pkgs_dir / "Cli" / "lake-manifest.json").write_text(
        json.dumps({"version": "1.3.0", "name": "Cli", "packages": []}),
        encoding="utf-8",
    )
    (pkgs_dir / "doc-gen4" / "lake-manifest.json").write_text(
        json.dumps({"version": "1.3.0", "name": "doc-gen4", "packages": []}),
        encoding="utf-8",
    )

    # CRITICAL: discover_lockfiles must skip `.lake/` completely!
    discovered = discover_lockfiles(repo)
    assert discovered == [("lean", "lake", (repo / "lake-manifest.json").resolve())]

    cache_dir = tmp_path / "cache"
    graph = extract_deps(
        repo,
        options=DepsOptions(offline=True, cache_dir=cache_dir),
        now=datetime(2026, 12, 31, 12, 0, 0, tzinfo=UTC),
    )

    assert graph.ecosystems == ["lean"]
    assert graph.warnings == []
    assert graph.metrics["leanToolchains"] == [TOOLCHAIN_438]

    p_bat = f"pkg:github/leanprover-community/batteries@{real_rev}"
    p_aesop = f"pkg:github/leanprover-community/aesop@{REV_AESOP}"
    p_ig = f"pkg:github/leanprover-community/import-graph@{REV_IMPORT_GRAPH}"
    p_cli = f"pkg:github/leanprover/lean4-cli@{REV_CLI}"
    p_sub = f"pkg:github/leanprover/subverso@{REV_SUBVERSO}"
    p_doc = "pkg:github/leanprover/doc-gen4@1111111111111111111111111111111111111111"
    p_extras = "pkg:generic/local_extras@0.1.0"

    # Root node carries lean_toolchain & serialized leanToolchain
    root_node = graph.nodes[graph.roots[0]]
    assert root_node.lean_toolchain == TOOLCHAIN_438
    assert root_node.to_dict()["leanToolchain"] == TOOLCHAIN_438

    # Path workspace node
    assert graph.nodes[p_extras].is_workspace is True
    assert graph.nodes[p_extras].source_kind == "path"

    # Empty scope in subverso fell back to GitHub owner ("leanprover")
    assert graph.nodes[p_sub].lean_scope == "leanprover"

    # Local git commit date populated on batteries
    assert graph.nodes[p_bat].published_at == "2026-12-10T08:00:00Z"

    # Diamond: mathlib -> batteries AND aesop -> batteries
    assert graph.nodes[p_bat].in_degree >= 2
    assert any(e.source == p_aesop and e.target == p_bat for e in graph.edges)

    # Transitive depth 2: importGraph -> Cli and subverso -> Cli (NO root -> Cli edge!)
    assert graph.nodes[p_cli].depth == 2
    assert any(e.source == p_ig and e.target == p_cli for e in graph.edges)
    assert any(e.source == p_sub and e.target == p_cli for e in graph.edges)
    assert not any(e.source == graph.roots[0] and e.target == p_cli for e in graph.edges)

    # Cross-package lintDriver="batteries/runLinter" emitted a dev edge
    assert any(
        e.source == graph.roots[0]
        and e.target == p_bat
        and e.scope == "dev"
        and e.requirement == "batteries/runLinter"
        for e in graph.edges
    )
    assert "dev" in graph.nodes[p_bat].scopes
    assert "runtime" in graph.nodes[p_bat].scopes

    # Conditional `meta if` require emitted an optional edge
    assert any(
        e.source == graph.roots[0] and e.target == p_doc and e.scope == "optional"
        for e in graph.edges
    )
    assert graph.nodes[p_doc].scopes == ["optional"]


# ── 5. Path C Remote Pinned-Rev Cache, Warm 0-HTTP Replay & Offline Fallback ─


def test_path_c_remote_reconstruction_warm_offline_replay_and_cold_fallback(
    tmp_path: Path,
) -> None:
    repo = tmp_path / "unmaterialized"
    repo.mkdir()
    (repo / "lake-manifest.json").write_text(
        json.dumps(_sample_mathlib_manifest()), encoding="utf-8"
    )
    (repo / "lean-toolchain").write_text(f"{TOOLCHAIN_438}\n", encoding="utf-8")

    # 1. Cold offline unmaterialized fallback: emits clear warning and links unparented Cli
    cold_cache = DepsCache(tmp_path / "cold_cache")
    roots_off, _nodes_off, edges_off, warns_off = parse_lake_workspace(
        repo / "lake-manifest.json",
        repo_root=repo,
        offline=True,
        cache=cold_cache,
        pool=None,
    )
    p_cli = f"pkg:github/leanprover/lean4-cli@{REV_CLI}"
    assert len(warns_off) == 1
    assert ".lake/packages" in warns_off[0]
    assert "Cli" in warns_off[0]
    assert any(e.source == roots_off[0] and e.target == p_cli for e in edges_off)

    # 2. Cold online Path C fetch (including 404 -> configFile fallback for subverso!)
    raw_routes: dict[str, HttpResponse] = {
        f"https://raw.githubusercontent.com/leanprover-community/batteries/{REV_BATTERIES}/lake-manifest.json": _json_response(
            {"version": "1.3.0", "name": "batteries", "packages": []}
        ),
        f"https://raw.githubusercontent.com/leanprover-community/quote4/{REV_QQ}/lake-manifest.json": _json_response(
            {"version": "1.3.0", "name": "Qq", "packages": []}
        ),
        f"https://raw.githubusercontent.com/leanprover-community/aesop/{REV_AESOP}/lake-manifest.json": _json_response(
            {
                "version": "1.3.0",
                "name": "aesop",
                "packages": [
                    {
                        "type": "git",
                        "name": "batteries",
                        "url": "https://github.com/leanprover-community/batteries",
                        "rev": REV_BATTERIES,
                        "inherited": False,
                    }
                ],
            }
        ),
        f"https://raw.githubusercontent.com/leanprover-community/import-graph/{REV_IMPORT_GRAPH}/lake-manifest.json": _json_response(
            {
                "version": "1.3.0",
                "name": "importGraph",
                "packages": [
                    {
                        "type": "git",
                        "name": "Cli",
                        "url": "https://github.com/leanprover/lean4-cli",
                        "rev": REV_CLI,
                        "inherited": False,
                    }
                ],
            }
        ),
        f"https://raw.githubusercontent.com/leanprover/lean4-cli/{REV_CLI}/lake-manifest.json": _json_response(
            {"version": "1.3.0", "name": "Cli", "packages": []}
        ),
        # subverso has NO lake-manifest.json -> 404 triggers lakefile.lean configFile fallback!
        f"https://raw.githubusercontent.com/leanprover/subverso/{REV_SUBVERSO}/lake-manifest.json": _text_response(
            "Not Found", status=404
        ),
        f"https://raw.githubusercontent.com/leanprover/subverso/{REV_SUBVERSO}/lakefile.lean": _text_response(
            'package subverso\nrequire Cli from git "https://github.com/leanprover/lean4-cli" @ "main"\n'
        ),
    }

    def handler(
        _method: str, url: str, _headers: Mapping[str, str], _body: bytes | None
    ) -> HttpResponse:
        return raw_routes.get(url, _text_response("Not Found", status=404))

    transport = RecordingTransport(handler)
    pool = _make_pool(transport)
    warm_cache = DepsCache(tmp_path / "warm_cache")

    roots_c, _nodes_c, edges_c, warns_c = parse_lake_workspace(
        repo / "lake-manifest.json",
        repo_root=repo,
        offline=False,
        cache=warm_cache,
        pool=pool,
    )
    assert warns_c == []
    p_aesop = f"pkg:github/leanprover-community/aesop@{REV_AESOP}"
    p_bat = f"pkg:github/leanprover-community/batteries@{REV_BATTERIES}"
    p_ig = f"pkg:github/leanprover-community/import-graph@{REV_IMPORT_GRAPH}"
    p_sub = f"pkg:github/leanprover/subverso@{REV_SUBVERSO}"

    assert any(e.source == p_aesop and e.target == p_bat for e in edges_c)
    assert any(e.source == p_ig and e.target == p_cli for e in edges_c)
    assert any(e.source == p_sub and e.target == p_cli for e in edges_c)
    assert not any(e.source == roots_c[0] and e.target == p_cli for e in edges_c)

    # Verify immutable cache key exists
    cached_sub = warm_cache.get(
        "immutable",
        f"manifest:leanprover/subverso@{REV_SUBVERSO}:lake-manifest.json",
        ecosystem="lean",
        ttl_seconds=None,
    )
    assert cached_sub is not None
    assert cached_sub.data == {"directChildren": ["Cli"], "source": "config-fallback"}

    # 3. Warm offline replay -> strictly 0 HTTP calls, identical reconstructed DAG!
    calls_before = len(transport.calls)
    roots_replay, _nodes_replay, edges_replay, warns_replay = parse_lake_workspace(
        repo / "lake-manifest.json",
        repo_root=repo,
        offline=True,
        cache=warm_cache,
        pool=pool,
    )
    assert len(transport.calls) == calls_before
    assert warns_replay == []
    assert {(e.source, e.target, e.scope) for e in edges_replay} == {
        (e.source, e.target, e.scope) for e in edges_c
    }
    assert roots_replay == roots_c


# ── 6. Reservoir Static Index (ETag/304, Mirror, Multi-Toolchain) & GitHub ────


def test_reservoir_etag_304_mirror_fallback_builds_selection_and_github_commit_date(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("GITHUB_TOKEN", "ghp_test_token_12345")
    clock = FakeClock()
    cache = DepsCache(tmp_path / "cache", clock_fn=clock)

    p_root = "pkg:generic/demo@local"
    p_qq = f"pkg:github/leanprover-community/quote4@{REV_QQ}"
    p_tau = f"pkg:github/TauCetiProject/TauCeti@{REV_TAUCETI}"

    graph = DepsGraph(
        generated_at="2026-12-31T12:00:00Z",
        repo_name="demo",
        ecosystems=["lean"],
        lockfiles=["lake-manifest.json"],
        roots=[p_root],
        nodes={
            p_root: DepNode(
                purl=p_root,
                ecosystem="lean",
                name="demo",
                version="local",
                is_root=True,
                is_workspace=True,
                source_kind="workspace",
                lean_toolchain=TOOLCHAIN_438,
                lockfiles=["lake-manifest.json"],
            ),
            # Mixed-case name `Qq` -> must normalize to lowercase `/index/leanprover-community/qq/`!
            p_qq: DepNode(
                purl=p_qq,
                ecosystem="lean",
                name="Qq",
                version=REV_QQ,
                source_kind="git",
                source_repo="https://github.com/leanprover-community/quote4",
                lean_scope="leanprover-community",
                lockfiles=["lake-manifest.json"],
            ),
            # Mixed-case owner+name `TauCetiProject/TauCeti` -> mirror fallback + GitHub commit date
            p_tau: DepNode(
                purl=p_tau,
                ecosystem="lean",
                name="TauCeti",
                version=REV_TAUCETI,
                source_kind="git",
                source_repo="https://github.com/TauCetiProject/TauCeti",
                lean_scope="TauCetiProject",
                lockfiles=["lake-manifest.json"],
            ),
        },
    )

    etag_qq_meta = '"qq-meta-v1"'
    etag_qq_ver = '"qq-ver-v1"'
    etag_qq_builds = '"qq-builds-v1"'

    def handler(
        method: str, url: str, headers: Mapping[str, str], body: bytes | None
    ) -> HttpResponse:
        inm = headers.get("If-None-Match") or headers.get("if-none-match")

        # Qq on Reservoir primary (lowercase normalized!)
        if url == "https://reservoir.lean-lang.org/index/leanprover-community/qq/metadata.json":
            if inm == etag_qq_meta:
                return HttpResponse(
                    status=304, headers={"etag": etag_qq_meta}, body=b"", wire_bytes=0
                )
            return _json_response(
                {
                    "name": "Qq",
                    "owner": "leanprover-community",
                    "license": "Apache-2.0",
                    "stars": 115,
                    "description": "Type-safe expression quotations for Lean 4.",
                },
                headers={"etag": etag_qq_meta},
            )
        if url == "https://reservoir.lean-lang.org/index/leanprover-community/qq/versions.json":
            if inm == etag_qq_ver:
                return HttpResponse(
                    status=304, headers={"etag": etag_qq_ver}, body=b"", wire_bytes=0
                )
            return _json_response(
                {
                    "data": [
                        {
                            "version": "0.0.0",
                            "revision": REV_QQ,
                            "date": "2026-12-19T12:04:12Z",
                            "tag": "v4.38.0-rc2",
                            "toolchain": TOOLCHAIN_438,
                        }
                    ]
                },
                headers={"etag": etag_qq_ver},
            )
        if url == "https://reservoir.lean-lang.org/index/leanprover-community/qq/builds.json":
            if inm == etag_qq_builds:
                return HttpResponse(
                    status=304, headers={"etag": etag_qq_builds}, body=b"", wire_bytes=0
                )
            return _json_response(
                {
                    "data": [
                        # Unbuilt row for exact rev+toolchain must be skipped!
                        {
                            "revision": REV_QQ,
                            "toolchain": TOOLCHAIN_438,
                            "built": False,
                            "archiveSize": 999,
                        },
                        # Wrong toolchain built row
                        {
                            "revision": REV_QQ,
                            "toolchain": TOOLCHAIN_437,
                            "built": True,
                            "archiveSize": 4_100_000,
                        },
                        # Exact (rev, root_toolchain, built=True) row -> MUST WIN!
                        {
                            "revision": REV_QQ,
                            "toolchain": TOOLCHAIN_438,
                            "built": True,
                            "archiveSize": 4_725_833,
                        },
                    ]
                },
                headers={"etag": etag_qq_builds},
            )

        # TauCeti fails on Reservoir primary (503) -> falls back to GitHub mirror!
        if url.startswith("https://reservoir.lean-lang.org/index/taucetiproject/tauceti/"):
            return _text_response("Service Unavailable", status=503)
        if (
            url
            == "https://raw.githubusercontent.com/leanprover/reservoir-index/master/taucetiproject/tauceti/metadata.json"
        ):
            return _json_response(
                {
                    "name": "TauCeti",
                    "owner": "TauCetiProject",
                    "license": "Apache-2.0",
                    "stars": 431,
                    "description": "Downstream Lean library.",
                }
            )
        if (
            url
            == "https://raw.githubusercontent.com/leanprover/reservoir-index/master/taucetiproject/tauceti/versions.json"
        ):
            # Does NOT contain REV_TAUCETI -> triggers api.github.com commit-date fallback!
            return _json_response(
                {
                    "data": [
                        {
                            "version": "0.0.0",
                            "revision": REV_BATTERIES_NEW,
                            "date": "2026-12-29T08:54:21Z",
                            "tag": "v4.38.0-rc2",
                            "toolchain": TOOLCHAIN_438,
                        }
                    ]
                }
            )
        if (
            url
            == "https://raw.githubusercontent.com/leanprover/reservoir-index/master/taucetiproject/tauceti/builds.json"
        ):
            # Exact rev absent -> falls back to latest built==True row!
            return _json_response(
                {
                    "data": [
                        {
                            "revision": REV_BATTERIES_NEW,
                            "toolchain": TOOLCHAIN_438,
                            "built": True,
                            "archiveSize": 8_888_000,
                        }
                    ]
                }
            )

        # GitHub commit date fallback ONLY for TauCeti (Qq matched in versions.json!)
        if url == f"https://api.github.com/repos/TauCetiProject/TauCeti/commits/{REV_TAUCETI}":
            return _json_response({"commit": {"committer": {"date": "2026-12-28T15:30:00Z"}}})

        # deps.dev projectbatch & osv.dev querybatch
        if url == "https://api.deps.dev/v3alpha/projectbatch" and body is not None:
            req = json.loads(body.decode("utf-8"))
            responses: list[dict[str, Any]] = []
            for item in req["requests"]:
                pid = item["projectKey"]["id"]
                responses.append(
                    {
                        "request": item,
                        "project": {
                            "starsCount": 115 if "quote4" in pid else 431,
                            "license": "Apache-2.0",
                            "scorecard": {"overallScore": 6.8 if "quote4" in pid else 5.2},
                        },
                    }
                )
            return _json_response({"responses": responses})

        if url == "https://api.osv.dev/v1/querybatch" and body is not None:
            req = json.loads(body.decode("utf-8"))
            return _json_response({"results": [{} for _ in req["queries"]]})

        return _text_response("Not Found", status=404)

    transport = RecordingTransport(handler)
    pool = _make_pool(transport)

    # Tier-1 cold run
    opts_t1 = DepsOptions(offline=False, cache_dir=tmp_path / "cache")
    t1_stats = enrich_graph_tier1(graph, cache=cache, pool=pool, options=opts_t1)
    assert t1_stats.enriched_count == 2

    qq = graph.nodes[p_qq]
    tau = graph.nodes[p_tau]
    assert qq.published_at == "2026-12-19T12:04:12Z"
    assert qq.licenses == ["Apache-2.0"]
    assert qq.stars == 115
    assert qq.is_default is True
    assert qq.latest_version == REV_QQ
    assert qq.scorecard_score == pytest.approx(6.8)

    assert tau.published_at == "2026-12-28T15:30:00Z"
    assert tau.licenses == ["Apache-2.0"]
    assert tau.stars == 431
    assert tau.is_default is False
    assert tau.latest_version == REV_BATTERIES_NEW
    assert tau.scorecard_score == pytest.approx(5.2)

    # Verify api.github.com was called ONLY for TauCeti (NOT Qq!) and carried Bearer token
    gh_calls = [c for c in transport.calls if "api.github.com" in c["url"]]
    assert len(gh_calls) == 1
    assert REV_TAUCETI in gh_calls[0]["url"]
    assert gh_calls[0]["headers"].get("authorization") == "Bearer ghp_test_token_12345"

    # Verify commit date cached permanently in immutable/lean
    imm_hit = cache.get(
        "immutable",
        f"gh-commit:TauCetiProject/TauCeti@{REV_TAUCETI}",
        ecosystem="lean",
        ttl_seconds=None,
    )
    assert imm_hit is not None
    assert imm_hit.data == {"publishedAt": "2026-12-28T15:30:00Z"}

    # Tier-2 cold run (enrich_sizes + check_updates)
    opts_t2 = DepsOptions(
        offline=False,
        enrich_sizes=True,
        check_updates=True,
        cache_dir=tmp_path / "cache",
    )
    t2_stats = enrich_graph_tier2(graph, cache=cache, pool=pool, options=opts_t2)
    assert t2_stats.sizes_enriched == 2
    assert t2_stats.updates_checked == 2
    # Exact (rev, root_toolchain, built=True) won for Qq (4_725_833, not 999 or 4_100_000!)
    assert qq.artifact_bytes == 4_725_833
    assert qq.active_platform_bytes == 4_725_833
    # Latest built=True fallback won for TauCeti via mirror!
    assert tau.artifact_bytes == 8_888_000
    assert tau.active_platform_bytes == 8_888_000

    # Advance past 24h TTL and re-run Tier-2 -> ETag If-None-Match yields 304 Not Modified!
    clock.advance(25.0 * 3600.0)
    t2_reval = enrich_graph_tier2(graph, cache=cache, pool=pool, options=opts_t2)
    assert t2_reval.status_304 >= 2  # qq builds.json + qq versions.json both 304!
    reval_calls = [
        c
        for c in transport.calls
        if c["url"].startswith("https://reservoir.lean-lang.org/index/leanprover-community/qq/")
        and "if-none-match" in c["headers"]
    ]
    assert len(reval_calls) >= 2

    # Verify middle-tier fallback: (revision == rev, built == True) beats latest built == True
    from vizz.deps.parsers_lean import select_reservoir_build

    mid_builds = {
        "data": [
            {
                "revision": REV_BATTERIES_NEW,
                "toolchain": TOOLCHAIN_438,
                "built": True,
                "archiveSize": 9_999_000,
            },
            {
                "revision": REV_QQ,
                "toolchain": TOOLCHAIN_437,
                "built": True,
                "archiveSize": 4_111_000,
            },
        ]
    }
    mid_choice = select_reservoir_build(mid_builds, rev=REV_QQ, root_toolchain=TOOLCHAIN_438)
    assert mid_choice is not None
    assert mid_choice["archiveSize"] == 4_111_000

    # Verify --refresh-advisories queries ONLY OSV (0 Reservoir / GitHub / deps.dev calls!)
    calls_before_adv = len(transport.calls)
    enrich_graph_tier1(
        graph,
        cache=cache,
        pool=pool,
        options=DepsOptions(
            offline=False,
            refresh_advisories=True,
            cache_dir=tmp_path / "cache",
        ),
    )
    adv_only_urls = [c["url"] for c in transport.calls[calls_before_adv:]]
    assert adv_only_urls == ["https://api.osv.dev/v1/querybatch"]


# ── 7. OSV Commit Query Shape & deps.dev projectbatch Repo Key Proof ──────────


def test_osv_commit_query_shape_and_deps_dev_projectbatch_uses_github_repo(
    tmp_path: Path,
) -> None:
    cache = DepsCache(tmp_path / "cache")
    p_qq = f"pkg:github/leanprover-community/quote4@{REV_QQ}"

    graph = DepsGraph(
        generated_at="2026-12-31T12:00:00Z",
        repo_name="mathlib",
        ecosystems=["lean"],
        roots=[],
        nodes={
            p_qq: DepNode(
                purl=p_qq,
                ecosystem="lean",
                name="Qq",
                version=REV_QQ,
                source_kind="git",
                source_repo="https://github.com/leanprover-community/quote4",
                lean_scope="leanprover-community",
            )
        },
    )

    versionbatch_called = False
    projectbatch_ids: list[str] = []
    osv_queries_seen: list[dict[str, Any]] = []

    def handler(
        _method: str, url: str, _headers: Mapping[str, str], body: bytes | None
    ) -> HttpResponse:
        nonlocal versionbatch_called
        if "versionbatch" in url or "/v3/systems/" in url:
            versionbatch_called = True
            return _text_response("Should not call versionbatch for Lean!", status=500)
        if url == "https://api.deps.dev/v3alpha/projectbatch" and body is not None:
            req = json.loads(body.decode("utf-8"))
            for item in req["requests"]:
                projectbatch_ids.append(item["projectKey"]["id"])
            return _json_response(
                {
                    "responses": [
                        {
                            "request": req["requests"][0],
                            "project": {
                                "starsCount": 115,
                                "license": "Apache-2.0",
                                "scorecard": {"overallScore": 7.1},
                            },
                        }
                    ]
                }
            )
        if url == "https://api.osv.dev/v1/querybatch" and body is not None:
            req = json.loads(body.decode("utf-8"))
            osv_queries_seen.extend(req["queries"])
            return _json_response(
                {
                    "results": [
                        {
                            "vulns": [
                                {
                                    "id": "OSV-2026-9999",
                                    "modified": "2026-12-20T00:00:00.123456Z",
                                }
                            ]
                        }
                    ]
                }
            )
        if url == "https://api.osv.dev/v1/vulns/OSV-2026-9999":
            return _json_response(
                {
                    "id": "OSV-2026-9999",
                    "summary": "Synthetic Lean git commit advisory",
                    "database_specific": {"severity": "HIGH"},
                    "published": "2026-12-18T00:00:00Z",
                    "modified": "2026-12-20T00:00:00.123456789Z",
                }
            )
        return _text_response("Not Found", status=404)

    transport = RecordingTransport(handler)
    pool = _make_pool(transport)

    enrich_graph_tier1(graph, cache=cache, pool=pool, options=DepsOptions(cache_dir=tmp_path / "c"))

    # deps.dev versionbatch MUST be skipped for Lean!
    assert versionbatch_called is False
    # deps.dev projectbatch MUST be keyed by GitHub repo URL (`quote4`, NOT `Qq`!)
    assert projectbatch_ids == ["github.com/leanprover-community/quote4"]
    # osv.dev querybatch MUST query by `{"commit": "<40-char rev>"}`, NOT `{"package": {"purl": ...}}`!
    assert osv_queries_seen == [{"commit": REV_QQ}]

    qq = graph.nodes[p_qq]
    assert qq.advisory_ids == ["OSV-2026-9999"]
    assert graph.advisories["OSV-2026-9999"].severity == "HIGH"
    assert qq.scorecard_score == pytest.approx(7.1)
    assert qq.licenses == ["Apache-2.0"]


# ── 8. CycloneDX 1.6 & SPDX 2.3 Export on a Lean 4 Graph ─────────────────────


def test_lean_path_traversal_url_injection_and_use_local_git_disabled(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import subprocess as _sp

    from vizz.deps.parsers_lean import build_safe_raw_github_url

    assert build_safe_raw_github_url("leanprover", "verso", "a" * 40, "../secret") is None
    assert build_safe_raw_github_url("leanprover", "verso", "a" * 40, "foo?token=1") is None
    assert build_safe_raw_github_url("..", "verso", "a" * 40, "lake-manifest.json") is None
    assert (
        build_safe_raw_github_url("leanprover", "verso", "a" * 40, "sub/lake-manifest.json")
        == f"https://raw.githubusercontent.com/leanprover/verso/{'a' * 40}/sub/lake-manifest.json"
    )

    outside = tmp_path / "outside-secret"
    outside.mkdir()
    (outside / "lakefile.toml").write_text('name = "secret"\nversion = "9.9.9"\n', encoding="utf-8")

    repo = tmp_path / "repo"
    repo.mkdir()
    (repo / ".lake" / "packages" / "batteries" / ".git").mkdir(parents=True)
    (repo / "lake-manifest.json").write_text(
        json.dumps(
            {
                "version": "1.3.0",
                "name": "demo",
                "packagesDir": ".lake/packages",
                "packages": [
                    {
                        "type": "path",
                        "name": "escape",
                        "dir": "../outside-secret",
                        "inherited": False,
                        "configFile": "lakefile.toml",
                    },
                    {
                        "type": "git",
                        "name": "batteries",
                        "url": "https://github.com/leanprover-community/batteries",
                        "rev": "b" * 40,
                        "inherited": False,
                    },
                ],
            }
        ),
        encoding="utf-8",
    )

    def _forbid_run(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("git subprocess must not run when use_local_git=False")

    monkeypatch.setattr(_sp, "run", _forbid_run)
    _roots, nodes, _edges, _warnings = parse_lake_workspace(
        repo / "lake-manifest.json",
        repo_root=repo,
        offline=True,
        use_local_git=False,
    )
    assert nodes["pkg:generic/escape@local"].version == "local"


def test_cyclonedx_and_spdx_export_for_lean_graph(tmp_path: Path) -> None:
    repo = tmp_path / "lean_sbom"
    repo.mkdir()
    (repo / "lake-manifest.json").write_text(
        json.dumps(
            {
                "version": "1.3.0",
                "name": "demo_lean",
                "packagesDir": ".lake/packages",
                "packages": [
                    {
                        "type": "git",
                        "name": "batteries",
                        "scope": "leanprover-community",
                        "url": "https://github.com/leanprover-community/batteries",
                        "rev": REV_BATTERIES,
                        "inherited": False,
                    },
                    {
                        "type": "git",
                        "name": "aesop",
                        "scope": "leanprover-community",
                        "url": "https://github.com/leanprover-community/aesop",
                        "rev": REV_AESOP,
                        "inherited": False,
                    },
                ],
            }
        ),
        encoding="utf-8",
    )
    (repo / "lean-toolchain").write_text(f"{TOOLCHAIN_438}\n", encoding="utf-8")
    (repo / "lakefile.toml").write_text(
        'name = "demo_lean"\nversion = "0.1.0"\nlicense = "Apache-2.0"\n'
        'lintDriver = "batteries/runLinter"\n',
        encoding="utf-8",
    )
    # Materialize aesop -> batteries locally
    (repo / ".lake" / "packages" / "batteries").mkdir(parents=True)
    (repo / ".lake" / "packages" / "batteries" / "lake-manifest.json").write_text(
        json.dumps({"version": "1.3.0", "name": "batteries", "packages": []}),
        encoding="utf-8",
    )
    (repo / ".lake" / "packages" / "aesop").mkdir(parents=True)
    (repo / ".lake" / "packages" / "aesop" / "lake-manifest.json").write_text(
        json.dumps(
            {
                "version": "1.3.0",
                "name": "aesop",
                "packages": [
                    {
                        "type": "git",
                        "name": "batteries",
                        "url": "https://github.com/leanprover-community/batteries",
                        "rev": REV_BATTERIES,
                        "inherited": False,
                    }
                ],
            }
        ),
        encoding="utf-8",
    )

    graph = extract_deps(
        repo,
        options=DepsOptions(offline=True, cache_dir=tmp_path / "cache"),
        now=datetime(2026, 12, 31, 12, 0, 0, tzinfo=UTC),
    )
    p_bat = f"pkg:github/leanprover-community/batteries@{REV_BATTERIES}"
    p_aesop = f"pkg:github/leanprover-community/aesop@{REV_AESOP}"
    graph.nodes[p_bat].licenses = ["Apache-2.0"]
    graph.nodes[p_aesop].licenses = ["Apache-2.0"]
    compute_graph_analytics(graph, options=DepsOptions(offline=True))

    cdx = export_cyclonedx(graph)
    assert cdx["bomFormat"] == "CycloneDX"
    assert cdx["specVersion"] == "1.6"
    cdx_purls = {c["purl"] for c in cdx["components"]}
    assert p_bat in cdx_purls
    assert p_aesop in cdx_purls
    cdx_deps = {d["ref"]: set(d["dependsOn"]) for d in cdx["dependencies"]}
    assert p_bat in cdx_deps[p_aesop]

    spdx = export_spdx(graph)
    assert spdx["spdxVersion"] == "SPDX-2.3"
    spdx_purls = {
        ref["referenceLocator"]
        for pkg in spdx["packages"]
        for ref in pkg["externalRefs"]
        if ref["referenceType"] == "purl"
    }
    assert p_bat in spdx_purls
    assert p_aesop in spdx_purls
    rel_types = {r["relationshipType"] for r in spdx["relationships"]}
    assert "DEPENDS_ON" in rel_types
    assert "DEV_DEPENDENCY_OF" in rel_types


# ── 9. Remote Explore (`lean:mathlib` & `lean:<owner>/<pkg>@<tag>`) + CLI ────


@pytest.mark.parametrize(
    ("spec", "expected"),
    [
        ("lean:mathlib", ("lean", "leanprover-community/mathlib", None)),
        ("lean:batteries", ("lean", "leanprover-community/batteries", None)),
        ("lean:aesop@v4.38.0-rc2", ("lean", "leanprover-community/aesop", "v4.38.0-rc2")),
        ("lean:verso", ("lean", "leanprover/verso", None)),
        (
            "lean:leanprover-community/mathlib@v4.38.0-rc2",
            ("lean", "leanprover-community/mathlib", "v4.38.0-rc2"),
        ),
        (
            "lean:ImperialCollegeLondon/FLT",
            ("lean", "ImperialCollegeLondon/FLT", None),
        ),
    ],
)
def test_parse_remote_spec_lean_valid(
    spec: str, expected: tuple[Ecosystem, str, str | None]
) -> None:
    assert parse_remote_spec(spec) == expected


@pytest.mark.parametrize(
    "bad_spec",
    [
        "lean:",
        "lean:unknown_bare_pkg",
        "lean:owner/",
        "lean:/pkg",
        "lean:a/b/c",
        "lean:leanprover-community/mathlib@",
        "lean:leanprover-community/mathlib@v1@v2",
    ],
)
def test_parse_remote_spec_lean_invalid(bad_spec: str) -> None:
    with pytest.raises(ValueError):
        parse_remote_spec(bad_spec)


def test_resolve_remote_package_lean_mathlib_and_tagged_ref(tmp_path: Path) -> None:
    manifest = _sample_mathlib_manifest()

    def handler(
        _method: str, url: str, _headers: Mapping[str, str], body: bytes | None
    ) -> HttpResponse:
        # Reservoir metadata & versions for mathlib
        if (
            url
            == "https://reservoir.lean-lang.org/index/leanprover-community/mathlib/metadata.json"
        ):
            return _json_response(
                {
                    "name": "mathlib",
                    "owner": "leanprover-community",
                    "license": "Apache-2.0",
                    "stars": 2500,
                    "description": "The math library of Lean 4",
                    "sources": [
                        {
                            "type": "git",
                            "host": "github",
                            "fullName": "leanprover-community/mathlib4",
                            "defaultBranch": "master",
                        }
                    ],
                }
            )
        if (
            url
            == "https://reservoir.lean-lang.org/index/leanprover-community/mathlib/versions.json"
        ):
            return _json_response(
                {
                    "data": [
                        {
                            "version": "0.0.0",
                            "revision": REV_MATHLIB,
                            "date": "2026-12-20T00:00:00Z",
                            "tag": "v4.38.0-rc2",
                            "toolchain": TOOLCHAIN_438,
                        }
                    ]
                }
            )

        # Root raw GitHub files on both `master` and pinned `REV_MATHLIB`
        for ref in ("master", REV_MATHLIB):
            prefix = f"https://raw.githubusercontent.com/leanprover-community/mathlib4/{ref}/"
            if url == f"{prefix}lake-manifest.json":
                return _json_response(manifest)
            if url == f"{prefix}lean-toolchain":
                return _text_response(f"{TOOLCHAIN_438}\n")
            if url == f"{prefix}lakefile.lean":
                return _text_response(
                    'package mathlib where\n  lintDriver := "batteries/runLinter"\n'
                )

        # Transitive dep manifests (Path C)
        if (
            url
            == f"https://raw.githubusercontent.com/leanprover-community/aesop/{REV_AESOP}/lake-manifest.json"
        ):
            return _json_response(
                {
                    "version": "1.3.0",
                    "name": "aesop",
                    "packages": [
                        {
                            "type": "git",
                            "name": "batteries",
                            "url": "https://github.com/leanprover-community/batteries",
                            "rev": REV_BATTERIES,
                            "inherited": False,
                        }
                    ],
                }
            )
        if (
            url
            == f"https://raw.githubusercontent.com/leanprover-community/import-graph/{REV_IMPORT_GRAPH}/lake-manifest.json"
        ):
            return _json_response(
                {
                    "version": "1.3.0",
                    "name": "importGraph",
                    "packages": [
                        {
                            "type": "git",
                            "name": "Cli",
                            "url": "https://github.com/leanprover/lean4-cli",
                            "rev": REV_CLI,
                            "inherited": False,
                        }
                    ],
                }
            )
        if (
            url
            == f"https://raw.githubusercontent.com/leanprover/subverso/{REV_SUBVERSO}/lakefile.lean"
        ):
            return _text_response("package subverso\n")
        if url.endswith("/lake-manifest.json") and "subverso" not in url:
            return _json_response({"version": "1.3.0", "packages": []})

        # Reservoir builds & metadata/versions for deps
        if url.startswith("https://reservoir.lean-lang.org/index/") and url.endswith(
            "/builds.json"
        ):
            return _json_response(
                {
                    "data": [
                        {
                            "revision": REV_BATTERIES,
                            "toolchain": TOOLCHAIN_438,
                            "built": True,
                            "archiveSize": 12_345_678,
                        }
                    ]
                }
            )
        if url.startswith("https://reservoir.lean-lang.org/index/") and url.endswith(
            "/metadata.json"
        ):
            return _json_response({"license": "Apache-2.0", "stars": 100})
        if url.startswith("https://reservoir.lean-lang.org/index/") and url.endswith(
            "/versions.json"
        ):
            return _json_response(
                {
                    "data": [
                        {
                            "version": "0.0.0",
                            "revision": REV_BATTERIES,
                            "date": "2026-12-19T12:00:00Z",
                            "toolchain": TOOLCHAIN_438,
                        }
                    ]
                }
            )

        if url == "https://api.deps.dev/v3alpha/projectbatch" and body is not None:
            req = json.loads(body.decode("utf-8"))
            return _json_response(
                {
                    "responses": [
                        {
                            "request": item,
                            "project": {
                                "starsCount": 2500,
                                "license": "Apache-2.0",
                                "scorecard": {"overallScore": 7.5},
                            },
                        }
                        for item in req["requests"]
                    ]
                }
            )
        if url == "https://api.osv.dev/v1/querybatch" and body is not None:
            req = json.loads(body.decode("utf-8"))
            return _json_response({"results": [{} for _ in req["queries"]]})
        if "api.github.com/repos/" in url and "/commits/" in url:
            return _json_response({"commit": {"committer": {"date": "2026-12-15T00:00:00Z"}}})

        return _text_response("Not Found", status=404)

    transport = RecordingTransport(handler)
    pool = _make_pool(transport)
    opts = DepsOptions(
        offline=False,
        enrich_sizes=True,
        cache_dir=tmp_path / "cache",
    )

    # 1. Bare flagship alias `lean:mathlib`
    g1 = resolve_remote_package("lean:mathlib", options=opts, pool=pool)
    assert g1.ecosystems == ["lean"]
    assert g1.metrics["resolutionPath"] == "lean:reservoir+github"
    assert g1.metrics["leanToolchains"] == [TOOLCHAIN_438]
    assert g1.roots == ["pkg:github/leanprover-community/mathlib4@master"]
    p_bat = f"pkg:github/leanprover-community/batteries@{REV_BATTERIES}"
    p_cli = f"pkg:github/leanprover/lean4-cli@{REV_CLI}"
    assert g1.nodes[p_bat].in_degree >= 2
    assert g1.nodes[p_bat].artifact_bytes == 12_345_678
    assert g1.nodes[p_cli].depth == 2

    # 2. Tagged spec `lean:leanprover-community/mathlib@v4.38.0-rc2` -> resolves to exact 40-char rev
    g2 = resolve_remote_package(
        "lean:leanprover-community/mathlib@v4.38.0-rc2",
        options=opts,
        pool=pool,
    )
    assert g2.roots == [f"pkg:github/leanprover-community/mathlib4@{REV_MATHLIB}"]
    assert g2.nodes[g2.roots[0]].version == REV_MATHLIB
    assert g2.nodes[g2.roots[0]].lean_toolchain == TOOLCHAIN_438


def test_cli_default_ecosystems_includes_lean(tmp_path: Path) -> None:
    repo = tmp_path / "lean_cli_repo"
    repo.mkdir()
    (repo / "lake-manifest.json").write_text(
        json.dumps(
            {
                "version": "1.3.0",
                "name": "cli_demo",
                "packagesDir": ".lake/packages",
                "packages": [
                    {
                        "type": "git",
                        "name": "batteries",
                        "scope": "leanprover-community",
                        "url": "https://github.com/leanprover-community/batteries",
                        "rev": REV_BATTERIES,
                        "inherited": False,
                    }
                ],
            }
        ),
        encoding="utf-8",
    )
    (repo / "lean-toolchain").write_text(f"{TOOLCHAIN_438}\n", encoding="utf-8")

    buf = io.StringIO()
    with redirect_stdout(buf):
        rc = cli.main(
            [
                "deps",
                "extract",
                str(repo),
                "--offline",
                "--cache-dir",
                str(tmp_path / "cache"),
            ]
        )
    assert rc == 0
    payload = json.loads(buf.getvalue())
    assert payload["ecosystems"] == ["lean"]
    assert payload["metrics"]["leanToolchains"] == [TOOLCHAIN_438]
    assert f"pkg:github/leanprover-community/batteries@{REV_BATTERIES}" in payload["nodes"]
