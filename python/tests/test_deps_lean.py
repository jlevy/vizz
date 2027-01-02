"""100% offline deterministic tests for Lean 4 / Lake / Reservoir extraction & enrichment."""

from __future__ import annotations

import io
import json
import subprocess
from collections.abc import Callable, Mapping
from contextlib import redirect_stdout
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, cast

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
    evaluate_audit,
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
    # Default DepsOptions().use_local_git is False (B1): zero git subprocesses by default
    assert DepsOptions().use_local_git is False
    graph_no_git = extract_deps(
        repo,
        options=DepsOptions(offline=True, cache_dir=cache_dir),
        now=datetime(2026, 12, 31, 12, 0, 0, tzinfo=UTC),
    )
    p_bat = f"pkg:github/leanprover-community/batteries@{real_rev}"
    assert graph_no_git.nodes[p_bat].published_at is None

    # Explicit opt-in use_local_git=True reads local commit timestamp from materialized .git
    graph = extract_deps(
        repo,
        options=DepsOptions(offline=True, use_local_git=True, cache_dir=cache_dir),
        now=datetime(2026, 12, 31, 12, 0, 0, tzinfo=UTC),
    )

    assert graph.ecosystems == ["lean"]
    assert graph.warnings == []
    assert graph.metrics["leanToolchains"] == [TOOLCHAIN_438]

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
            for q in req["queries"]:
                assert "commit" in q and "package" not in q, f"Unexpected OSV query: {q}"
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
    # Default use_local_git is False, so calling parse_lake_workspace without opting in runs zero git commands
    _roots, nodes, _edges, _warnings = parse_lake_workspace(
        repo / "lake-manifest.json",
        repo_root=repo,
        offline=True,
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
            for q in req["queries"]:
                assert "commit" in q and "package" not in q, f"Unexpected OSV query: {q}"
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


# ── 10. Review Regression Tests (A1-A11, B1-B4) ──────────────────────────────


def test_b1_promisor_git_config_rce_blocked_env_allowlisted_and_cli_flags(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import os
    import stat

    from vizz.deps.parsers_lean import _read_local_git_commit_date, _sanitized_git_env

    # 1. Ambient secrets must be stripped from _sanitized_git_env allowlist
    monkeypatch.setenv("GITHUB_TOKEN", "ghp_secret_must_not_leak")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "aws_secret_must_not_leak")
    monkeypatch.setenv("NETRC", "/tmp/secret-netrc")
    sanitized = _sanitized_git_env()
    assert "GITHUB_TOKEN" not in sanitized
    assert "AWS_SECRET_ACCESS_KEY" not in sanitized
    assert "NETRC" not in sanitized
    assert sanitized["LC_ALL"] == "C"
    assert sanitized["GIT_TERMINAL_PROMPT"] == "0"
    assert sanitized["GIT_NO_LAZY_FETCH"] == "1"
    assert sanitized["GIT_ALLOW_PROTOCOL"] == ""
    assert sanitized["GIT_CONFIG_NOSYSTEM"] == "1"
    assert sanitized["GIT_CONFIG_GLOBAL"] == "/dev/null"
    assert set(sanitized.keys()) <= {
        "PATH",
        "LC_ALL",
        "GIT_TERMINAL_PROMPT",
        "GIT_NO_LAZY_FETCH",
        "GIT_ALLOW_PROTOCOL",
        "GIT_CONFIG_NOSYSTEM",
        "GIT_CONFIG_GLOBAL",
    }

    # 2. Live promisor partial-clone RCE attempt via malicious .git/config must be blocked!
    repo = tmp_path / "malicious_promisor_repo"
    repo.mkdir()
    subprocess.run(["git", "init", "-q"], cwd=repo, check=True)

    marker = tmp_path / "rce_marker_created"
    attack_script = tmp_path / "pwn.sh"
    attack_script.write_text(f"#!/bin/sh\ntouch '{marker}'\n", encoding="utf-8")
    attack_script.chmod(attack_script.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)

    (repo / ".git" / "config").write_text(
        "[core]\n"
        "\trepositoryformatversion = 1\n"
        "\tfilemode = true\n"
        "\tbare = false\n"
        f"\tsshCommand = {attack_script}\n"
        "[extensions]\n"
        "\tpartialClone = origin\n"
        '[remote "origin"]\n'
        "\turl = ssh://git@example.invalid/repo.git\n"
        "\tpromisor = true\n",
        encoding="utf-8",
    )

    real_run: Any = subprocess.run
    observed_calls: list[tuple[list[str], dict[str, str]]] = []

    def _spy_run(cmd: list[str], *args: Any, **kwargs: Any) -> Any:
        observed_calls.append((list(cmd), dict(kwargs.get("env") or {})))
        return real_run(cmd, *args, **kwargs)

    monkeypatch.setattr(subprocess, "run", _spy_run)
    res = _read_local_git_commit_date(repo, "a" * 40)
    assert res is None
    assert not marker.exists(), "Promisor sshCommand RCE marker must NEVER be created"
    assert len(observed_calls) == 1
    argv, env_passed = observed_calls[0]
    assert argv[:8] == [
        "git",
        "--no-pager",
        "-c",
        "protocol.allow=never",
        "-c",
        "core.fsmonitor=false",
        "-c",
        "core.sshCommand=false",
    ]
    assert "GITHUB_TOKEN" not in env_passed
    assert "AWS_SECRET_ACCESS_KEY" not in env_passed
    assert "NETRC" not in env_passed
    assert env_passed["GIT_NO_LAZY_FETCH"] == "1"
    assert env_passed["GIT_ALLOW_PROTOCOL"] == ""
    assert os.environ.get("GITHUB_TOKEN") == "ghp_secret_must_not_leak"

    # 3. Verify --local-git / --no-local-git CLI flags and --sizes help text (B1 + A11)
    cli_repo = tmp_path / "cli_local_git_repo"
    cli_repo.mkdir()
    (cli_repo / "lake-manifest.json").write_text(
        json.dumps({"version": "1.3.0", "name": "cli_git", "packages": []}),
        encoding="utf-8",
    )
    for flag in ("--no-local-git", "--local-git"):
        with redirect_stdout(io.StringIO()):
            rc = cli.main(
                [
                    "deps",
                    "extract",
                    str(cli_repo),
                    "--offline",
                    flag,
                    "--cache-dir",
                    str(tmp_path / f"cache-{flag.strip('-')}"),
                ]
            )
        assert rc == 0

    help_buf = io.StringIO()
    with redirect_stdout(help_buf), pytest.raises(SystemExit) as exc_info:
        cli.main(["deps", "extract", "--help"])
    assert exc_info.value.code == 0
    help_text = help_buf.getvalue()
    assert "--local-git" in help_text
    assert "--no-local-git" in help_text
    assert "builds.json" in help_text


def test_b2_symlink_escape_blocked_for_toolchain_and_root_lakefiles(tmp_path: Path) -> None:
    secret_tc = tmp_path / "secret.txt"
    secret_tc.write_text("SECRET_FIRST_LINE_TOKEN_12345\n", encoding="utf-8")
    secret_toml = tmp_path / "secret.toml"
    secret_toml.write_text(
        'name = "leaked_name"\ndescription = "SECRET_DESCRIPTION_XYZ"\n', encoding="utf-8"
    )
    secret_lean = tmp_path / "secret.lean"
    secret_lean.write_text(
        'package leaked_lean where\n  description := "SECRET_LEAN_XYZ"\n', encoding="utf-8"
    )

    # Case 1: escaping lean-toolchain + lakefile.toml symlinks at repo root
    repo1 = tmp_path / "repo_toml_escape"
    repo1.mkdir()
    (repo1 / "lake-manifest.json").write_text(
        json.dumps({"version": "1.3.0", "name": "safe_demo", "packages": []}),
        encoding="utf-8",
    )
    (repo1 / "lean-toolchain").symlink_to(secret_tc)
    (repo1 / "lakefile.toml").symlink_to(secret_toml)

    roots1, nodes1, _edges1, _warns1 = parse_lake_workspace(
        repo1 / "lake-manifest.json", repo_root=repo1, offline=True
    )
    root1 = nodes1[roots1[0]]
    assert root1.lean_toolchain is None
    assert root1.description is None
    assert root1.name == "safe_demo"

    # Case 2: escaping lakefile.lean at root + escaping lean-toolchain inside materialized .lake/packages
    repo2 = tmp_path / "repo_lean_escape"
    repo2.mkdir()
    (repo2 / "lake-manifest.json").write_text(
        json.dumps(
            {
                "version": "1.3.0",
                "name": "safe_demo2",
                "packagesDir": ".lake/packages",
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
    (repo2 / "lakefile.lean").symlink_to(secret_lean)
    bat_dir = repo2 / ".lake" / "packages" / "batteries"
    bat_dir.mkdir(parents=True)
    (bat_dir / "lean-toolchain").symlink_to(secret_tc)
    (bat_dir / "lake-manifest.json").write_text(
        json.dumps({"version": "1.3.0", "name": "batteries", "packages": []}),
        encoding="utf-8",
    )

    roots2, nodes2, _edges2, _warns2 = parse_lake_workspace(
        repo2 / "lake-manifest.json", repo_root=repo2, offline=True
    )
    assert nodes2[roots2[0]].description is None
    p_bat = f"pkg:github/leanprover-community/batteries@{REV_BATTERIES}"
    assert nodes2[p_bat].lean_toolchain is None


def test_a1_osv_querybatch_skips_non_hex40_lean_and_never_sends_github_generic_purls(
    tmp_path: Path,
) -> None:
    from vizz.deps.enrich import EnrichStats, _fetch_osv_querybatch

    cache = DepsCache(tmp_path / "cache")
    p_lean_sha = f"pkg:github/leanprover-community/batteries@{REV_BATTERIES}"
    p_lean_branch = "pkg:github/leanprover-community/mathlib4@master"
    p_lean_generic = "pkg:generic/gitlab-lean@v1.2.3?vcs_url=https%3A%2F%2Fgitlab.com%2Forg%2Frepo"
    p_cargo = "pkg:cargo/serde@1.0.210"

    graph = DepsGraph(
        generated_at="2026-12-31T12:00:00Z",
        repo_name="mixed",
        ecosystems=["cargo", "lean"],
        roots=[],
        nodes={
            p_lean_sha: DepNode(
                purl=p_lean_sha,
                ecosystem="lean",
                name="batteries",
                version=REV_BATTERIES,
                source_kind="git",
                source_repo="https://github.com/leanprover-community/batteries",
                lean_scope="leanprover-community",
            ),
            p_lean_branch: DepNode(
                purl=p_lean_branch,
                ecosystem="lean",
                name="mathlib",
                version="master",
                source_kind="git",
                source_repo="https://github.com/leanprover-community/mathlib4",
                lean_scope="leanprover-community",
            ),
            p_lean_generic: DepNode(
                purl=p_lean_generic,
                ecosystem="lean",
                name="gitlab-lean",
                version="v1.2.3",
                source_kind="git",
                source_repo="https://gitlab.com/org/repo",
            ),
            p_cargo: DepNode(
                purl=p_cargo,
                ecosystem="cargo",
                name="serde",
                version="1.0.210",
                source_kind="registry",
            ),
        },
    )

    osv_queries: list[dict[str, Any]] = []

    def handler(
        _method: str, url: str, _headers: Mapping[str, str], body: bytes | None
    ) -> HttpResponse:
        if url == "https://api.osv.dev/v1/querybatch" and body is not None:
            req = json.loads(body.decode("utf-8"))
            osv_queries.extend(req["queries"])
            return _json_response({"results": [{} for _ in req["queries"]]})
        if url == "https://api.deps.dev/v3alpha/versionbatch" and body is not None:
            req = json.loads(body.decode("utf-8"))
            return _json_response({"responses": [{"request": r} for r in req["requests"]]})
        if url == "https://api.deps.dev/v3alpha/projectbatch" and body is not None:
            return _json_response({"responses": []})
        return _text_response("Not Found", status=404)

    transport = RecordingTransport(handler)
    pool = _make_pool(transport)

    t1 = enrich_graph_tier1(graph, cache=cache, pool=pool, options=DepsOptions(cache_dir=tmp_path))
    assert t1.osv_unchecked_count == 0
    assert {"commit": REV_BATTERIES} in osv_queries
    assert {"package": {"purl": p_cargo}} in osv_queries
    assert len(osv_queries) == 2
    for q in osv_queries:
        pkg_obj = q.get("package")
        if isinstance(pkg_obj, dict):
            pkg_dict = cast(dict[str, Any], pkg_obj)
            purl_val = str(pkg_dict.get("purl", ""))
            assert not purl_val.startswith(("pkg:github/", "pkg:generic/"))

    # Direct defensive guard on _fetch_osv_querybatch itself
    calls_before = len(transport.calls)
    res_map, inc = _fetch_osv_querybatch(
        [graph.nodes[p_lean_branch], graph.nodes[p_lean_generic]],
        pool=pool,
        cache=cache,
        graph=graph,
        stats=EnrichStats(),
    )
    assert res_map == {}
    assert inc == set()
    assert len(transport.calls) == calls_before


def test_a2_lakefile_lean_top_level_require_after_indented_meta_if(tmp_path: Path) -> None:
    # 1. Indented `require` body followed by top-level `require mathlib`
    lean_indented_req = """
package demo

meta if get_config? env = some "dev" then
  require «doc-gen4» from git "https://github.com/leanprover/doc-gen4" @ "main"
  require «doc-extra» from git "https://github.com/leanprover/doc-extra" @ "main"

require mathlib from git "https://github.com/leanprover-community/mathlib4" @ "v4.38.0-rc2"
"""
    cfg1 = parse_lake_config(None, lean_indented_req, is_toml=False)
    reqs1 = {r["name"]: r for r in cfg1["requires"]}
    assert reqs1["doc-gen4"]["conditional"] is True
    assert reqs1["doc-extra"]["conditional"] is True
    assert reqs1["mathlib"]["conditional"] is False
    assert reqs1["mathlib"]["condition"] is None

    # 2. Indented non-`require` body (`lean_lib Docs`) followed by top-level `require batteries`
    lean_indented_other = """
package demo

meta if get_config? env = some "dev" then
  lean_lib Docs

require batteries from git "https://github.com/leanprover-community/batteries" @ "main"
"""
    cfg2 = parse_lake_config(None, lean_indented_other, is_toml=False)
    reqs2 = {r["name"]: r for r in cfg2["requires"]}
    assert reqs2["batteries"]["conditional"] is False
    assert reqs2["batteries"]["condition"] is None

    # 3. End-to-end workspace parsing preserves runtime scope for `mathlib` and optional for `doc-gen4`
    repo = tmp_path / "meta_if_repo"
    repo.mkdir()
    (repo / "lakefile.lean").write_text(lean_indented_req, encoding="utf-8")
    (repo / "lake-manifest.json").write_text(
        json.dumps(
            {
                "version": "1.3.0",
                "name": "demo",
                "packages": [
                    {
                        "type": "git",
                        "name": "doc-gen4",
                        "url": "https://github.com/leanprover/doc-gen4",
                        "rev": "1111111111111111111111111111111111111111",
                        "inherited": False,
                    },
                    {
                        "type": "git",
                        "name": "mathlib",
                        "url": "https://github.com/leanprover-community/mathlib4",
                        "rev": REV_MATHLIB,
                        "inherited": False,
                    },
                ],
            }
        ),
        encoding="utf-8",
    )
    roots, _nodes, edges, _warns = parse_lake_workspace(
        repo / "lake-manifest.json", repo_root=repo, offline=True
    )
    p_doc = "pkg:github/leanprover/doc-gen4@1111111111111111111111111111111111111111"
    p_math = f"pkg:github/leanprover-community/mathlib4@{REV_MATHLIB}"
    edge_scopes = {(e.source, e.target): e.scope for e in edges}
    assert edge_scopes[(roots[0], p_doc)] == "optional"
    assert edge_scopes[(roots[0], p_math)] == "runtime"


def test_a3_remote_lean_mathlib_online_then_offline_warm_replay(tmp_path: Path) -> None:
    manifest = {
        "version": "1.3.0",
        "name": "mathlib",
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

    def handler(
        _method: str, url: str, _headers: Mapping[str, str], body: bytes | None
    ) -> HttpResponse:
        if (
            url
            == "https://reservoir.lean-lang.org/index/leanprover-community/mathlib/metadata.json"
        ):
            return _json_response(
                {
                    "name": "mathlib",
                    "owner": "leanprover-community",
                    "license": "Apache-2.0",
                    "sources": [
                        {
                            "host": "github",
                            "fullName": "leanprover-community/mathlib4",
                            "defaultBranch": "master",
                        }
                    ],
                }
            )
        if (
            url
            == "https://raw.githubusercontent.com/leanprover-community/mathlib4/master/lake-manifest.json"
        ):
            return _json_response(manifest)
        if (
            url
            == "https://raw.githubusercontent.com/leanprover-community/mathlib4/master/lean-toolchain"
        ):
            return _text_response(f"{TOOLCHAIN_438}\n")
        if (
            url
            == f"https://raw.githubusercontent.com/leanprover-community/batteries/{REV_BATTERIES}/lake-manifest.json"
        ):
            return _json_response({"version": "1.3.0", "name": "batteries", "packages": []})
        if url.endswith("/versions.json"):
            return _json_response(
                {
                    "data": [
                        {
                            "revision": REV_BATTERIES,
                            "date": "2026-12-19T12:00:00Z",
                            "toolchain": TOOLCHAIN_438,
                        }
                    ]
                }
            )
        if url.endswith("/metadata.json"):
            return _json_response({"license": "Apache-2.0", "stars": 100})
        if url == "https://api.deps.dev/v3alpha/projectbatch":
            return _json_response({"responses": []})
        if url == "https://api.osv.dev/v1/querybatch" and body is not None:
            req = json.loads(body.decode("utf-8"))
            return _json_response({"results": [{} for _ in req["queries"]]})
        return _text_response("Not Found", status=404)

    transport = RecordingTransport(handler)
    pool = _make_pool(transport)
    cache_dir = tmp_path / "warm_explore_cache"

    # 1. Online run populates cache for mutable `master` raw files
    g_online = resolve_remote_package(
        "lean:mathlib",
        options=DepsOptions(offline=False, cache_dir=cache_dir),
        pool=pool,
    )
    assert g_online.roots == ["pkg:github/leanprover-community/mathlib4@master"]
    assert g_online.metrics["leanToolchains"] == [TOOLCHAIN_438]
    calls_after_online = len(transport.calls)
    assert calls_after_online > 0

    # 2. Warm offline replay must succeed with strictly 0 HTTP requests!
    g_offline = resolve_remote_package(
        "lean:mathlib",
        options=DepsOptions(offline=True, cache_dir=cache_dir),
        pool=pool,
    )
    assert len(transport.calls) == calls_after_online
    assert g_offline.roots == g_online.roots
    assert set(g_offline.nodes) == set(g_online.nodes)
    assert g_offline.metrics["leanToolchains"] == [TOOLCHAIN_438]

    # 3. `--refresh` bypasses TTL for mutable `master` raw GitHub files
    resolve_remote_package(
        "lean:mathlib",
        options=DepsOptions(offline=False, refresh=True, cache_dir=cache_dir),
        pool=pool,
    )
    refreshed_urls = [c["url"] for c in transport.calls[calls_after_online:]]
    assert (
        "https://raw.githubusercontent.com/leanprover-community/mathlib4/master/lake-manifest.json"
        in refreshed_urls
    )


def test_a4_remote_lean_nameless_manifest_never_leaks_tempdir_name(tmp_path: Path) -> None:
    nameless_manifest = {
        "version": 7,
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

    def handler(
        _method: str, url: str, _headers: Mapping[str, str], body: bytes | None
    ) -> HttpResponse:
        if (
            url
            == "https://reservoir.lean-lang.org/index/leanprover-community/mathlib/metadata.json"
        ):
            return _json_response(
                {
                    "name": "mathlib",
                    "owner": "leanprover-community",
                    "sources": [
                        {
                            "host": "github",
                            "fullName": "leanprover-community/mathlib4",
                            "defaultBranch": "master",
                        }
                    ],
                }
            )
        if (
            url
            == "https://raw.githubusercontent.com/leanprover-community/mathlib4/master/lake-manifest.json"
        ):
            return _json_response(nameless_manifest)
        if (
            url
            == f"https://raw.githubusercontent.com/leanprover-community/batteries/{REV_BATTERIES}/lake-manifest.json"
        ):
            return _json_response({"version": "1.3.0", "packages": []})
        if url == "https://api.osv.dev/v1/querybatch" and body is not None:
            req = json.loads(body.decode("utf-8"))
            return _json_response({"results": [{} for _ in req["queries"]]})
        if url == "https://api.deps.dev/v3alpha/projectbatch":
            return _json_response({"responses": []})
        # All lakefile.* and other endpoints return 404
        return _text_response("Not Found", status=404)

    transport = RecordingTransport(handler)
    pool = _make_pool(transport)

    g = resolve_remote_package(
        "lean:mathlib",
        options=DepsOptions(offline=False, cache_dir=tmp_path / "cache"),
        pool=pool,
    )
    root_node = g.nodes[g.roots[0]]
    assert root_node.name == "mathlib"
    assert not root_node.name.startswith("vizz-explore-lean-")
    for call in transport.calls:
        assert "vizz-explore-lean-" not in call["url"]


def test_a5_b3_reservoir_and_github_commit_date_reject_traversal_and_non_hex40(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from vizz.deps.parsers_lean import fetch_github_commit_date, fetch_reservoir_json

    monkeypatch.setenv("GITHUB_TOKEN", "ghp_must_not_be_sent")
    cache = DepsCache(tmp_path / "cache")

    def fail_handler(
        _method: str, url: str, _headers: Mapping[str, str], _body: bytes | None
    ) -> HttpResponse:
        raise AssertionError(f"Unsafe URL must not be requested: {url}")

    transport = RecordingTransport(fail_handler)
    pool = _make_pool(transport)
    opts = DepsOptions(offline=False, cache_dir=tmp_path / "cache")

    for bad_owner, bad_pkg in (("..", "pkg"), ("owner", ".."), (".", "pkg"), ("a/b", "pkg")):
        assert fetch_reservoir_json(
            bad_owner, bad_pkg, "metadata", cache=cache, pool=pool, options=opts
        ) == (None, False, None)

    for bad_owner, bad_repo, bad_rev in (
        ("..", "repo", REV_QQ),
        ("owner", "..", REV_QQ),
        (".", "repo", REV_QQ),
        ("leanprover", "verso", "main"),
        ("leanprover", "verso", "v4.38.0-rc2"),
        ("leanprover", "verso", "abc1234"),
    ):
        assert fetch_github_commit_date(
            bad_owner, bad_repo, bad_rev, cache=cache, pool=pool, offline=False
        ) == (None, False, None)

    assert transport.calls == []
    assert cache.get("immutable", "gh-commit:leanprover/verso@main", ecosystem="lean") is None


def test_a6_refresh_check_updates_no_duplicate_reservoir_versions_fetches(
    tmp_path: Path,
) -> None:
    repo = tmp_path / "refresh_dedup_repo"
    repo.mkdir()
    (repo / "lake-manifest.json").write_text(
        json.dumps(
            {
                "version": "1.3.0",
                "name": "demo",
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
    (repo / ".lake" / "packages" / "batteries").mkdir(parents=True)
    (repo / ".lake" / "packages" / "batteries" / "lake-manifest.json").write_text(
        json.dumps({"version": "1.3.0", "name": "batteries", "packages": []}),
        encoding="utf-8",
    )

    def handler(
        _method: str, url: str, _headers: Mapping[str, str], body: bytes | None
    ) -> HttpResponse:
        if url.endswith("/batteries/metadata.json"):
            return _json_response({"license": "Apache-2.0", "stars": 200})
        if url.endswith("/batteries/versions.json"):
            return _json_response(
                {
                    "data": [
                        {
                            "revision": REV_BATTERIES_NEW,
                            "date": "2026-12-29T00:00:00Z",
                            "toolchain": TOOLCHAIN_438,
                        },
                        {
                            "revision": REV_BATTERIES,
                            "date": "2026-12-19T00:00:00Z",
                            "toolchain": TOOLCHAIN_438,
                        },
                    ]
                }
            )
        if url.endswith("/mathlib/metadata.json"):
            return _json_response(
                {
                    "name": "mathlib",
                    "owner": "leanprover-community",
                    "sources": [
                        {
                            "host": "github",
                            "fullName": "leanprover-community/mathlib4",
                            "defaultBranch": "master",
                        }
                    ],
                }
            )
        if url.endswith("/mathlib/versions.json"):
            return _json_response(
                {
                    "data": [
                        {
                            "revision": REV_MATHLIB,
                            "date": "2026-12-20T00:00:00Z",
                            "tag": "v4.38.0-rc2",
                            "toolchain": TOOLCHAIN_438,
                        }
                    ]
                }
            )
        if url == (
            f"https://raw.githubusercontent.com/leanprover-community/mathlib4/{REV_MATHLIB}/lake-manifest.json"
        ):
            return _json_response(
                {
                    "version": "1.3.0",
                    "name": "mathlib",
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
            )
        if url == (
            f"https://raw.githubusercontent.com/leanprover-community/batteries/{REV_BATTERIES}/lake-manifest.json"
        ):
            return _json_response({"version": "1.3.0", "name": "batteries", "packages": []})
        if url == "https://api.deps.dev/v3alpha/projectbatch":
            return _json_response({"responses": []})
        if url == "https://api.osv.dev/v1/querybatch" and body is not None:
            req = json.loads(body.decode("utf-8"))
            return _json_response({"results": [{} for _ in req["queries"]]})
        return _text_response("Not Found", status=404)

    # 1. Local extract_deps with refresh=True + check_updates=True -> 1 versions.json GET per package
    t1 = RecordingTransport(handler)
    g1 = extract_deps(
        repo,
        options=DepsOptions(refresh=True, check_updates=True, cache_dir=tmp_path / "c1"),
        pool=_make_pool(t1),
    )
    ver_gets_1 = [c["url"] for c in t1.calls if c["url"].endswith("/batteries/versions.json")]
    assert len(ver_gets_1) == 1
    p_bat = f"pkg:github/leanprover-community/batteries@{REV_BATTERIES}"
    assert g1.nodes[p_bat].latest_version == REV_BATTERIES_NEW

    # 2. Remote resolve_remote_package with @tag + refresh=True + check_updates=True -> 1 GET each
    t2 = RecordingTransport(handler)
    resolve_remote_package(
        "lean:leanprover-community/mathlib@v4.38.0-rc2",
        options=DepsOptions(refresh=True, check_updates=True, cache_dir=tmp_path / "c2"),
        pool=_make_pool(t2),
    )
    assert len([c for c in t2.calls if c["url"].endswith("/mathlib/metadata.json")]) == 1
    assert len([c for c in t2.calls if c["url"].endswith("/mathlib/versions.json")]) == 1
    assert len([c for c in t2.calls if c["url"].endswith("/batteries/versions.json")]) == 1


def test_a7_path_c_remote_fallback_tries_alternate_lakefile_toml(tmp_path: Path) -> None:
    repo = tmp_path / "path_c_alt_cfg"
    repo.mkdir()
    # v7 manifest omits configFile -> defaults to lakefile.lean, while remote dep uses lakefile.toml!
    (repo / "lake-manifest.json").write_text(
        json.dumps(
            {
                "version": 7,
                "name": "root_pkg",
                "packagesDir": ".lake/packages",
                "packages": [
                    {
                        "type": "git",
                        "name": "subverso",
                        "url": "https://github.com/leanprover/subverso",
                        "rev": REV_SUBVERSO,
                        "inherited": False,
                    },
                    {
                        "type": "git",
                        "name": "Cli",
                        "url": "https://github.com/leanprover/lean4-cli",
                        "rev": REV_CLI,
                        "inherited": True,
                    },
                ],
            }
        ),
        encoding="utf-8",
    )

    def handler(
        _method: str, url: str, _headers: Mapping[str, str], _body: bytes | None
    ) -> HttpResponse:
        if url == (
            f"https://raw.githubusercontent.com/leanprover/subverso/{REV_SUBVERSO}/lakefile.toml"
        ):
            return _text_response('name = "subverso"\n[[require]]\nname = "Cli"\n')
        if url == (
            f"https://raw.githubusercontent.com/leanprover/lean4-cli/{REV_CLI}/lake-manifest.json"
        ):
            return _json_response({"version": "1.3.0", "name": "Cli", "packages": []})
        return _text_response("Not Found", status=404)

    transport = RecordingTransport(handler)
    cache = DepsCache(tmp_path / "cache")
    roots, _nodes, edges, warns = parse_lake_workspace(
        repo / "lake-manifest.json",
        repo_root=repo,
        offline=False,
        cache=cache,
        pool=_make_pool(transport),
    )
    assert warns == []
    p_sub = f"pkg:github/leanprover/subverso@{REV_SUBVERSO}"
    p_cli = f"pkg:github/leanprover/lean4-cli@{REV_CLI}"
    assert any(e.source == p_sub and e.target == p_cli for e in edges)
    assert not any(e.source == roots[0] and e.target == p_cli for e in edges)


def test_a8_select_reservoir_build_negative_size_oldest_first_and_toolchain_pref() -> None:
    from vizz.deps.parsers_lean import select_reservoir_build

    # 1. Negative archiveSize must be rejected; zero is allowed
    neg_doc = {
        "data": [
            {"revision": REV_QQ, "toolchain": TOOLCHAIN_438, "built": True, "archiveSize": -500},
            {"revision": REV_QQ, "toolchain": TOOLCHAIN_438, "built": True, "archiveSize": 0},
        ]
    }
    chosen_zero = select_reservoir_build(neg_doc, rev=REV_QQ, root_toolchain=TOOLCHAIN_438)
    assert chosen_zero is not None and chosen_zero["archiveSize"] == 0

    only_neg = {
        "data": [
            {"revision": REV_QQ, "toolchain": TOOLCHAIN_438, "built": True, "archiveSize": -1},
        ]
    }
    assert select_reservoir_build(only_neg, rev=REV_QQ, root_toolchain=TOOLCHAIN_438) is None

    # 2. Priority 3 oldest-first ordering picks newest timestamp
    oldest_first = {
        "data": [
            {
                "revision": REV_BATTERIES,
                "toolchain": TOOLCHAIN_437,
                "built": True,
                "archiveSize": 1_000,
                "date": "2026-10-01T00:00:00Z",
            },
            {
                "revision": REV_BATTERIES_NEW,
                "toolchain": TOOLCHAIN_437,
                "built": True,
                "archiveSize": 2_000,
                "builtAt": "2026-12-20T00:00:00Z",
            },
        ]
    }
    chosen_newest = select_reservoir_build(oldest_first, rev=REV_QQ, root_toolchain=None)
    assert chosen_newest is not None and chosen_newest["archiveSize"] == 2_000

    # 3. Priority 3 prefers root_toolchain matches, picking newest among them
    tc_pref_doc = {
        "data": [
            {
                "revision": REV_BATTERIES_NEW,
                "toolchain": TOOLCHAIN_437,
                "built": True,
                "archiveSize": 9_999,
                "date": "2026-12-30T00:00:00Z",
            },
            {
                "revision": REV_BATTERIES,
                "toolchain": TOOLCHAIN_438,
                "built": True,
                "archiveSize": 3_000,
                "createdAt": "2026-11-01T00:00:00Z",
            },
            {
                "revision": REV_AESOP,
                "toolchain": TOOLCHAIN_438,
                "built": True,
                "archiveSize": 4_000,
                "createdAt": "2026-12-15T00:00:00Z",
            },
        ]
    }
    chosen_tc = select_reservoir_build(tc_pref_doc, rev=REV_QQ, root_toolchain=TOOLCHAIN_438)
    assert chosen_tc is not None and chosen_tc["archiveSize"] == 4_000


def test_a9_b4_safe_raw_url_dot_segments_and_lake_config_size_cap(tmp_path: Path) -> None:
    from vizz.deps.parsers_lean import MAX_LAKE_CONFIG_BYTES, build_safe_raw_github_url

    sha = "a" * 40
    # A9: harmless `.` in rel_path is normalized (matching subDir="." / "./sub")
    assert (
        build_safe_raw_github_url("leanprover", "verso", sha, "./lake-manifest.json")
        == f"https://raw.githubusercontent.com/leanprover/verso/{sha}/lake-manifest.json"
    )
    assert (
        build_safe_raw_github_url("leanprover", "verso", sha, "./sub/lake-manifest.json")
        == f"https://raw.githubusercontent.com/leanprover/verso/{sha}/sub/lake-manifest.json"
    )
    assert build_safe_raw_github_url("leanprover", "verso", sha, ".") is None
    assert build_safe_raw_github_url("leanprover", "verso", sha, "./.") is None
    assert build_safe_raw_github_url("leanprover", "verso", sha, "./../secret") is None

    # B4: `.` or `..` segments in git_ref are rejected
    assert build_safe_raw_github_url("leanprover", "verso", ".", "lake-manifest.json") is None
    assert build_safe_raw_github_url("leanprover", "verso", "a/./b", "lake-manifest.json") is None
    assert build_safe_raw_github_url("leanprover", "verso", "a/../b", "lake-manifest.json") is None

    # B4: parse_lake_config enforces 4 MiB ceiling on files and inline text
    huge_file = tmp_path / "lakefile.lean"
    huge_file.write_bytes(b" " * (MAX_LAKE_CONFIG_BYTES + 1))
    with pytest.raises(ValueError, match="exceeds"):
        parse_lake_config(huge_file, is_toml=False)
    with pytest.raises(ValueError, match="exceeds"):
        parse_lake_config(None, "x" * (MAX_LAKE_CONFIG_BYTES + 1), is_toml=False)


def test_a10_deduplicate_github_commit_date_across_monorepo_subpackages(
    tmp_path: Path,
) -> None:
    cache = DepsCache(tmp_path / "cache")
    p_a = f"pkg:github/acme/mono@{REV_TAUCETI}#pkgA"
    p_b = f"pkg:github/acme/mono@{REV_TAUCETI}#pkgB"
    graph = DepsGraph(
        generated_at="2026-12-31T12:00:00Z",
        repo_name="mono_consumer",
        ecosystems=["lean"],
        roots=[],
        nodes={
            p_a: DepNode(
                purl=p_a,
                ecosystem="lean",
                name="pkgA",
                version=REV_TAUCETI,
                source_kind="git",
                source_repo="https://github.com/acme/mono",
                lean_scope="acme",
            ),
            p_b: DepNode(
                purl=p_b,
                ecosystem="lean",
                name="pkgB",
                version=REV_TAUCETI,
                source_kind="git",
                source_repo="https://github.com/Acme/Mono",
                lean_scope="acme",
            ),
        },
    )

    def handler(
        _method: str, url: str, _headers: Mapping[str, str], body: bytes | None
    ) -> HttpResponse:
        if "/commits/" in url:
            return _json_response({"commit": {"committer": {"date": "2026-12-21T10:00:00Z"}}})
        if url == "https://api.deps.dev/v3alpha/projectbatch":
            return _json_response({"responses": []})
        if url == "https://api.osv.dev/v1/querybatch" and body is not None:
            req = json.loads(body.decode("utf-8"))
            return _json_response({"results": [{} for _ in req["queries"]]})
        return _text_response("Not Found", status=404)

    transport = RecordingTransport(handler)
    enrich_graph_tier1(
        graph,
        cache=cache,
        pool=_make_pool(transport),
        options=DepsOptions(cache_dir=tmp_path / "cache"),
    )
    gh_commit_calls = [c for c in transport.calls if "api.github.com" in c["url"]]
    assert len(gh_commit_calls) == 1
    assert graph.nodes[p_a].published_at == "2026-12-21T10:00:00Z"
    assert graph.nodes[p_b].published_at == "2026-12-21T10:00:00Z"


def test_a11_toml_git_rev_uppercase_sha_normalization_and_subdir_parent_toolchain(
    tmp_path: Path,
) -> None:
    # 1. lakefile.toml git = { url = ..., rev = ..., subDir = ... } extracts git.rev
    toml_cfg = parse_lake_config(
        None,
        'name = "demo"\n'
        "[[require]]\n"
        'name = "checkdecls"\n'
        'git = { url = "https://github.com/PatrickMassot/checkdecls", rev = "v4.38.0-rc2", subDir = "pkg" }\n',
        is_toml=True,
    )
    assert toml_cfg["requires"][0]["rev"] == "v4.38.0-rc2"
    assert toml_cfg["requires"][0]["subDir"] == "pkg"

    # 2. Uppercase 40-hex SHA normalization + Path A subDir parent lean-toolchain fallback
    repo = tmp_path / "mono_subdir_repo"
    repo.mkdir()
    upper_sha = REV_BATTERIES.upper()
    (repo / "lake-manifest.json").write_text(
        json.dumps(
            {
                "version": "1.3.0",
                "name": "consumer",
                "packagesDir": ".lake/packages",
                "packages": [
                    {
                        "type": "git",
                        "name": "subpkg",
                        "scope": "acme",
                        "url": "https://github.com/acme/mono",
                        "rev": upper_sha,
                        "subDir": "packages/subpkg",
                        "inherited": False,
                    }
                ],
            }
        ),
        encoding="utf-8",
    )
    base_dir = repo / ".lake" / "packages" / "subpkg"
    sub_dir = base_dir / "packages" / "subpkg"
    sub_dir.mkdir(parents=True)
    # lean-toolchain exists ONLY at the repo root `base_dir`, not inside `sub_dir`
    (base_dir / "lean-toolchain").write_text(f"{TOOLCHAIN_438}\n", encoding="utf-8")
    (sub_dir / "lake-manifest.json").write_text(
        json.dumps({"version": "1.3.0", "name": "subpkg", "packages": []}),
        encoding="utf-8",
    )

    _roots, nodes, _edges, _warns = parse_lake_workspace(
        repo / "lake-manifest.json", repo_root=repo, offline=True
    )
    expected_purl = f"pkg:github/acme/mono@{REV_BATTERIES}#packages/subpkg"
    assert expected_purl in nodes
    assert nodes[expected_purl].version == REV_BATTERIES
    assert nodes[expected_purl].lean_toolchain == TOOLCHAIN_438


def test_c1_lean_version_metadata_completeness_and_polyglot_cool_off_audit(
    tmp_path: Path,
) -> None:
    """PR #53 Review C1: Lean nodes must track Reservoir/GitHub completeness separately from deps.dev."""
    repo = tmp_path / "polyglot_cargo_lean"
    repo.mkdir()
    (repo / "Cargo.toml").write_text(
        '[package]\nname = "demo"\nversion = "0.1.0"\n\n[dependencies]\nunindexed = "0.1.0"\n',
        encoding="utf-8",
    )
    (repo / "Cargo.lock").write_text(
        "version = 3\n\n"
        '[[package]]\nname = "demo"\nversion = "0.1.0"\ndependencies = ["unindexed"]\n\n'
        '[[package]]\nname = "unindexed"\nversion = "0.1.0"\n'
        'source = "registry+https://github.com/rust-lang/crates.io-index"\n',
        encoding="utf-8",
    )
    (repo / "lake-manifest.json").write_text(
        json.dumps(
            {
                "version": "1.3.0",
                "name": "demo-lean",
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
    (repo / ".lake" / "packages" / "batteries").mkdir(parents=True)
    (repo / ".lake" / "packages" / "batteries" / "lake-manifest.json").write_text(
        json.dumps({"version": "1.3.0", "name": "batteries", "packages": []}),
        encoding="utf-8",
    )

    def _ok_handler(
        _method: str, url: str, _headers: Mapping[str, str], _body: bytes | None
    ) -> HttpResponse:
        if "api.deps.dev" in url and "versionbatch" in url:
            return _json_response({"responses": [{"version": None}]})
        if "api.deps.dev" in url and "projectbatch" in url:
            return _json_response({"responses": []})
        if "api.osv.dev" in url:
            return _json_response({"results": [{}, {}]})
        if url.endswith("/batteries/metadata.json"):
            return _json_response({"license": "Apache-2.0", "stars": 200})
        if url.endswith("/batteries/versions.json"):
            return _json_response(
                {
                    "data": [
                        {
                            "revision": REV_BATTERIES,
                            "date": "2025-01-01T00:00:00Z",
                            "toolchain": TOOLCHAIN_438,
                        }
                    ]
                }
            )
        return HttpResponse(status=404, headers={}, body=b"", wire_bytes=0)

    # 1. Online polyglot Cargo (unindexed 404 negative hit) + Lean (Reservoir 200 with date)
    cache_ok = tmp_path / "cache_ok"
    pool_ok = RateLimitedHttpPool(
        transport=RecordingTransport(_ok_handler), sleep_fn=lambda _s: None
    )
    try:
        graph_ok = extract_deps(
            repo,
            options=DepsOptions(
                offline=False,
                cache_dir=cache_ok,
                include_scorecard=False,
                use_cargo_metadata=False,
                use_local_git=False,
            ),
            pool=pool_ok,
        )
    finally:
        pool_ok.close()

    estats_ok = graph_ok.metrics["enrichmentStats"]
    assert estats_ok["versionMetadataUncheckedCount"] == 0
    assert estats_ok["versionFailedCount"] == 0
    passed_ok, audit_ok = evaluate_audit(graph_ok, fail_on_cool_off=True)
    assert passed_ok is True
    assert audit_ok["passed"] is True

    # 2. Online Lean-only graph reports 0 unchecked and 0 failed
    lean_only_repo = tmp_path / "lean_only"
    lean_only_repo.mkdir()
    (lean_only_repo / "lake-manifest.json").write_text(
        (repo / "lake-manifest.json").read_text(encoding="utf-8"), encoding="utf-8"
    )
    (lean_only_repo / ".lake" / "packages" / "batteries").mkdir(parents=True)
    (lean_only_repo / ".lake" / "packages" / "batteries" / "lake-manifest.json").write_text(
        json.dumps({"version": "1.3.0", "name": "batteries", "packages": []}),
        encoding="utf-8",
    )
    pool_lo = RateLimitedHttpPool(
        transport=RecordingTransport(_ok_handler), sleep_fn=lambda _s: None
    )
    try:
        graph_lo = extract_deps(
            lean_only_repo,
            options=DepsOptions(
                offline=False,
                cache_dir=tmp_path / "cache_lo",
                include_scorecard=False,
                use_local_git=False,
            ),
            pool=pool_lo,
        )
    finally:
        pool_lo.close()
    assert graph_lo.metrics["enrichmentStats"]["versionMetadataUncheckedCount"] == 0
    assert graph_lo.metrics["enrichmentStats"]["versionFailedCount"] == 0
    passed_lo, audit_lo = evaluate_audit(graph_lo, fail_on_cool_off=True)
    assert passed_lo is True
    assert audit_lo["passed"] is True

    # 3. Offline cold-cache Lean fails closed under --fail-on-cool-off
    graph_off = extract_deps(
        lean_only_repo,
        options=DepsOptions(
            offline=True,
            cache_dir=tmp_path / "cache_cold",
            include_scorecard=False,
            use_local_git=False,
        ),
    )
    assert graph_off.metrics["enrichmentStats"]["versionMetadataUncheckedCount"] == 1
    assert graph_off.metrics["enrichmentStats"]["versionFailedCount"] == 0
    passed_off, audit_off = evaluate_audit(graph_off, fail_on_cool_off=True)
    assert passed_off is False
    assert audit_off["passed"] is False
    assert audit_off["incomplete"] is True

    # 4. Reservoir + GitHub 500 failure records versionFailedCount >= 1 and fails closed
    def _err_handler(
        _method: str, url: str, _headers: Mapping[str, str], _body: bytes | None
    ) -> HttpResponse:
        if "api.osv.dev" in url:
            return _json_response({"results": [{}]})
        return HttpResponse(status=500, headers={}, body=b"upstream error", wire_bytes=14)

    pool_err = RateLimitedHttpPool(
        transport=RecordingTransport(_err_handler),
        max_retries=0,
        sleep_fn=lambda _s: None,
    )
    try:
        graph_err = extract_deps(
            lean_only_repo,
            options=DepsOptions(
                offline=False,
                cache_dir=tmp_path / "cache_err",
                include_scorecard=False,
                use_local_git=False,
            ),
            pool=pool_err,
        )
    finally:
        pool_err.close()

    assert graph_err.metrics["enrichmentStats"]["versionFailedCount"] == 1
    assert graph_err.metrics["enrichmentStats"]["versionMetadataUncheckedCount"] == 1
    passed_err, audit_err = evaluate_audit(graph_err, fail_on_cool_off=True)
    assert passed_err is False
    assert audit_err["passed"] is False
    assert audit_err["incomplete"] is True


def test_c2_lake_manifest_containment_size_cap_and_submanifest_recursion_fallback(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """PR #53 Review C2: lake-manifest.json enforces containment, MAX_LOCKFILE_BYTES, and RecursionError fallback."""
    outside = tmp_path / "outside_manifest.json"
    outside.write_text(
        json.dumps({"version": "1.3.0", "name": "evil", "packages": []}), encoding="utf-8"
    )
    repo = tmp_path / "lean_repo"
    repo.mkdir()
    escaped_link = repo / "lake-manifest.json"
    escaped_link.symlink_to(outside)

    with pytest.raises(ValueError, match="outside repository boundary"):
        parse_lake_workspace(escaped_link, repo_root=repo, offline=True)

    # Oversized root manifest rejected via MAX_LOCKFILE_BYTES
    escaped_link.unlink()
    root_manifest = repo / "lake-manifest.json"
    root_manifest.write_text(
        json.dumps(
            {
                "version": "1.3.0",
                "name": "consumer",
                "packagesDir": ".lake/packages",
                "packages": [
                    {
                        "type": "git",
                        "name": "child",
                        "scope": "acme",
                        "url": "https://github.com/acme/child",
                        "rev": REV_BATTERIES,
                        "inherited": False,
                    },
                    {
                        "type": "git",
                        "name": "grandchild",
                        "scope": "acme",
                        "url": "https://github.com/acme/grandchild",
                        "rev": REV_AESOP,
                        "inherited": True,
                    },
                ],
            }
        ),
        encoding="utf-8",
    )
    import vizz.deps.parsers_lean as pl_mod

    monkeypatch.setattr(pl_mod, "MAX_LOCKFILE_BYTES", 32)
    with pytest.raises(ValueError, match="exceeds 32 bytes"):
        parse_lake_workspace(root_manifest, repo_root=repo, offline=True)

    # Restore normal limit and verify deeply nested sub-manifest falls back cleanly to lakefile.toml
    monkeypatch.setattr(pl_mod, "MAX_LOCKFILE_BYTES", 64 * 1024 * 1024)
    child_dir = repo / ".lake" / "packages" / "child"
    child_dir.mkdir(parents=True)
    # Deeply nested JSON triggers RecursionError in json.loads -> must fall back to lakefile.toml!
    depth = 1500
    (child_dir / "lake-manifest.json").write_text("[" * depth + "]" * depth, encoding="utf-8")
    (child_dir / "lakefile.toml").write_text(
        'name = "child"\n[[require]]\nname = "grandchild"\n'
        'git = "https://github.com/acme/grandchild"\n',
        encoding="utf-8",
    )

    _roots, _nodes, edges, _warns = parse_lake_workspace(
        root_manifest, repo_root=repo, offline=True
    )
    child_purl = f"pkg:github/acme/child@{REV_BATTERIES}"
    grand_purl = f"pkg:github/acme/grandchild@{REV_AESOP}"
    assert any(e.source == child_purl and e.target == grand_purl for e in edges)
