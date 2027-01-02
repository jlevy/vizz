"""Offline pytest suite for Bun, Yarn (v1 & Berry), Poetry, PDM parsers and cool-off exemptions."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

import pytest

from vizz import deps
from vizz.deps import parsers_node, parsers_python
from vizz.deps.analytics import (
    compute_graph_analytics,
    discover_first_party_exemptions,
    discover_lockfiles,
)
from vizz.deps.models import DepEdge, DepNode, DepsGraph, DepsOptions
from vizz.deps.parsers_node import (
    parse_bun_lock,
    parse_yarn_lock,
    read_pnpm_cool_off_exemptions,
    strip_jsonc,
)
from vizz.deps.parsers_python import (
    _version_matches_spec,
    parse_pdm_lock,
    parse_poetry_lock,
    read_uv_cool_off_exemptions,
)
from vizz.deps.parsers_rust import read_deny_cool_off_exemptions

REPO_ROOT = Path(__file__).resolve().parents[2]


# ---------------------------------------------------------------------------
# 1. strip_jsonc
# ---------------------------------------------------------------------------


def test_strip_jsonc_comments_urls_globs_escapes_and_trailing_commas() -> None:
    raw = (
        "\ufeff"
        "{\n"
        "  // Top-level line comment\n"
        '  "url": "https://registry.npmjs.org/@scope/pkg/-/pkg-1.0.0.tgz",\n'
        '  "glob": "src/*/*.ts", /* inline block comment */\n'
        '  "escaped": "quote \\" // not a comment /* nope */ ,}",\n'
        '  "trailingBackslash": "path\\\\", // real comment after escaped backslash\n'
        "  /* multi-line\n"
        "     block comment */\n"
        '  "arr": [\n'
        "    1,\n"
        "    2, /* comment before closing bracket */\n"
        "  ],\n"
        '  "nested": {\n'
        '    "a": true, // trailing comma before brace\n'
        "  },\n"
        "} // EOF comment without newline"
    )
    cleaned = strip_jsonc(raw)
    parsed = json.loads(cleaned)
    assert parsed == {
        "url": "https://registry.npmjs.org/@scope/pkg/-/pkg-1.0.0.tgz",
        "glob": "src/*/*.ts",
        "escaped": 'quote " // not a comment /* nope */ ,}',
        "trailingBackslash": "path\\",
        "arr": [1, 2],
        "nested": {"a": True},
    }


# ---------------------------------------------------------------------------
# 2. parse_bun_lock (Bun >= 1.2 JSONC)
# ---------------------------------------------------------------------------


def test_parse_bun_lock_workspaces_scoped_nested_scopes_and_platform(tmp_path: Path) -> None:
    (tmp_path / "package.json").write_text(
        json.dumps({"name": "bun-root", "version": "1.0.0", "license": "MIT"}),
        encoding="utf-8",
    )
    ui_dir = tmp_path / "packages" / "ui"
    ui_dir.mkdir(parents=True)
    (ui_dir / "package.json").write_text(
        json.dumps({"name": "@acme/ui", "version": "0.2.0"}),
        encoding="utf-8",
    )

    bun_lock = tmp_path / "bun.lock"
    bun_lock.write_text(
        """\
{
  // Bun 1.2 text lockfile
  "lockfileVersion": 1,
  "workspaces": {
    "": {
      "name": "bun-root",
      "dependencies": {
        "express": "^4.21.0",
        "@acme/ui": "workspace:*",
        "my-alias": "npm:@scope/real@^1.0.0",
      },
      "devDependencies": {
        "esbuild": "^0.25.0",
      },
      "optionalDependencies": {
        "unix-helper": "^1.0.0",
      },
      "peerDependencies": {
        "react": ">=18",
      },
    },
    "packages/ui": {
      "name": "@acme/ui",
      "dependencies": {
        "@scope/a": "^1.0.0",
        "ms": "^2.1.3",
      },
    },
  },
  "packages": {
    "@acme/ui": ["@acme/ui@workspace:packages/ui"],
    "express": [
      "express@4.21.2",
      "https://registry.npmjs.org/express/-/express-4.21.2.tgz",
      { "dependencies": { "ms": "2.0.0" } },
      "sha512-express==",
    ],
    "express/ms": ["ms@2.0.0", "", {}, "sha512-ms200=="],
    "ms": ["ms@2.1.3", "", {}, "sha512-ms213=="],
    "my-alias": [
      "@scope/real@1.2.3",
      "",
      { "peerDependencies": { "react": ">=18" } },
      "sha512-real==",
    ],
    "@scope/a": [
      "@scope/a@1.0.0",
      "",
      { "dependencies": { "@scope/b": "1.0.0" } },
      "sha512-a==",
    ],
    "@scope/a/@scope/b": ["@scope/b@1.0.0", "", {}, "sha512-b1=="],
    "@scope/b": ["@scope/b@2.0.0", "", {}, "sha512-b2=="],
    "react": ["react@19.0.0", "", {}, "sha512-react=="],
    "esbuild": [
      "esbuild@0.25.0",
      "",
      {
        "optionalDependencies": {
          "@esbuild/darwin-arm64": "0.25.0",
          "@esbuild/linux-x64": "0.25.0",
        },
        "bin": { "esbuild": "bin/esbuild" },
      },
      "sha512-esbuild==",
    ],
    "@esbuild/darwin-arm64": [
      "@esbuild/darwin-arm64@0.25.0",
      "",
      { "os": "darwin", "cpu": "arm64" },
      "sha512-esbdarwin==",
    ],
    "@esbuild/linux-x64": [
      "@esbuild/linux-x64@0.25.0",
      "",
      { "os": ["linux"], "cpu": ["x64"] },
      "sha512-esblinux==",
    ],
    "unix-helper": [
      "unix-helper@1.0.0",
      "",
      { "os": "!win32" },
      "sha512-unix==",
    ],
  },
}
""",
        encoding="utf-8",
    )

    roots, nodes, edges, warnings = parse_bun_lock(
        bun_lock, repo_root=tmp_path, target_platform="darwin-arm64"
    )
    assert warnings == []
    assert roots == ["pkg:npm/%40acme/ui@0.2.0", "pkg:npm/bun-root@1.0.0"]
    assert nodes["pkg:npm/bun-root@1.0.0"].licenses == ["MIT"]

    edge_map = {(e.source, e.target, e.scope): e for e in edges}
    # Workspace, runtime, dev, optional, peer, and aliased edges
    assert ("pkg:npm/bun-root@1.0.0", "pkg:npm/%40acme/ui@0.2.0", "runtime") in edge_map
    assert ("pkg:npm/bun-root@1.0.0", "pkg:npm/express@4.21.2", "runtime") in edge_map
    assert ("pkg:npm/bun-root@1.0.0", "pkg:npm/esbuild@0.25.0", "dev") in edge_map
    assert ("pkg:npm/bun-root@1.0.0", "pkg:npm/unix-helper@1.0.0", "optional") in edge_map
    assert ("pkg:npm/bun-root@1.0.0", "pkg:npm/react@19.0.0", "peer") in edge_map

    alias_edge = edge_map[("pkg:npm/bun-root@1.0.0", "pkg:npm/%40scope/real@1.2.3", "runtime")]
    assert alias_edge.renamed_as == "my-alias"
    assert ("pkg:npm/%40scope/real@1.2.3", "pkg:npm/react@19.0.0", "peer") in edge_map

    # Nested hoisting keys: express gets nested ms@2.0.0, @acme/ui gets hoisted ms@2.1.3
    assert ("pkg:npm/express@4.21.2", "pkg:npm/ms@2.0.0", "runtime") in edge_map
    assert ("pkg:npm/%40acme/ui@0.2.0", "pkg:npm/ms@2.1.3", "runtime") in edge_map
    # Scoped nested key: @scope/a gets nested @scope/b@1.0.0 (not hoisted 2.0.0)
    assert ("pkg:npm/%40scope/a@1.0.0", "pkg:npm/%40scope/b@1.0.0", "runtime") in edge_map

    # Active-platform os/cpu filtering
    assert nodes["pkg:npm/%40esbuild/darwin-arm64@0.25.0"].active_platform is True
    assert nodes["pkg:npm/%40esbuild/linux-x64@0.25.0"].active_platform is False
    assert nodes["pkg:npm/unix-helper@1.0.0"].active_platform is True

    _, nodes_win, _, _ = parse_bun_lock(bun_lock, repo_root=tmp_path, target_platform="win32-x64")
    assert nodes_win["pkg:npm/unix-helper@1.0.0"].active_platform is False
    assert nodes_win["pkg:npm/%40esbuild/darwin-arm64@0.25.0"].active_platform is False

    # Analytics reachability sanity check
    graph = DepsGraph(
        generated_at="2026-12-31T00:00:00Z",
        roots=roots,
        nodes=nodes,
        edges=edges,
    )
    compute_graph_analytics(graph, options=DepsOptions(), now=datetime(2026, 12, 31, tzinfo=UTC))
    assert nodes["pkg:npm/express@4.21.2"].runtime_reachable is True
    assert nodes["pkg:npm/esbuild@0.25.0"].runtime_reachable is False
    assert nodes["pkg:npm/esbuild@0.25.0"].scopes == ["dev"]


# ---------------------------------------------------------------------------
# 3. parse_yarn_lock: Yarn v1 Classic
# ---------------------------------------------------------------------------


def test_parse_yarn_lock_v1_classic_with_package_json_and_multirange(tmp_path: Path) -> None:
    (tmp_path / "package.json").write_text(
        json.dumps(
            {
                "name": "yarn-v1-app",
                "version": "1.2.0",
                "license": "Apache-2.0",
                "workspaces": ["packages/*"],
                "dependencies": {
                    "@babel/core": "^7.24.0",
                    "a": "^1.0",
                    "my-real": "npm:@scope/real@^2.0.0",
                },
                "devDependencies": {
                    "jest": "^29.0.0",
                },
                "optionalDependencies": {
                    "fsevents": "^2.3.2",
                },
            }
        ),
        encoding="utf-8",
    )
    sub_dir = tmp_path / "packages" / "sub"
    sub_dir.mkdir(parents=True)
    (sub_dir / "package.json").write_text(
        json.dumps(
            {
                "name": "@acme/sub",
                "version": "0.1.0",
                "dependencies": {"a": "^1.2"},
                "peerDependencies": {"@babel/core": "^7.26.0"},
            }
        ),
        encoding="utf-8",
    )

    yarn_lock = tmp_path / "yarn.lock"
    yarn_lock.write_text(
        """\
# THIS IS AN AUTOGENERATED FILE. DO NOT EDIT THIS FILE DIRECTLY.
# yarn lockfile v1


"@babel/core@^7.24.0", "@babel/core@^7.26.0":
  version "7.26.0"
  resolved "https://registry.yarnpkg.com/@babel/core/-/core-7.26.0.tgz#111"
  integrity sha512-babel==
  dependencies:
    "@babel/types" "^7.26.0"
    chalk "^4.0.0"

"@babel/types@^7.26.0":
  version "7.26.3"
  resolved "https://registry.yarnpkg.com/@babel/types/-/types-7.26.3.tgz#222"

"a@^1.0, a@^1.2":
  version "1.2.5"
  resolved "https://registry.yarnpkg.com/a/-/a-1.2.5.tgz#333"
  dependencies:
    chalk "^4.1.0"

chalk@^4.0.0, chalk@^4.1.0:
  version "4.1.2"
  resolved "https://registry.yarnpkg.com/chalk/-/chalk-4.1.2.tgz#444"

"my-real@npm:@scope/real@^2.0.0":
  version "2.1.0"
  resolved "https://registry.yarnpkg.com/@scope/real/-/real-2.1.0.tgz#555"

jest@^29.0.0:
  version "29.7.0"
  resolved "https://registry.yarnpkg.com/jest/-/jest-29.7.0.tgz#666"
  dependencies:
    chalk "^4.0.0"

fsevents@^2.3.2:
  version "2.3.3"
  resolved "https://registry.yarnpkg.com/fsevents/-/fsevents-2.3.3.tgz#777"
""",
        encoding="utf-8",
    )

    roots, nodes, edges, warnings = parse_yarn_lock(yarn_lock, repo_root=tmp_path)
    assert warnings == []
    assert roots == ["pkg:npm/%40acme/sub@0.1.0", "pkg:npm/yarn-v1-app@1.2.0"]
    assert "pkg:npm/%40babel/core@7.26.0" in nodes
    assert "pkg:npm/%40babel/types@7.26.3" in nodes
    assert "pkg:npm/a@1.2.5" in nodes
    assert "pkg:npm/%40scope/real@2.1.0" in nodes

    edge_map = {(e.source, e.target, e.scope): e for e in edges}
    assert ("pkg:npm/yarn-v1-app@1.2.0", "pkg:npm/%40babel/core@7.26.0", "runtime") in edge_map
    assert ("pkg:npm/yarn-v1-app@1.2.0", "pkg:npm/a@1.2.5", "runtime") in edge_map
    assert ("pkg:npm/yarn-v1-app@1.2.0", "pkg:npm/jest@29.7.0", "dev") in edge_map
    assert ("pkg:npm/yarn-v1-app@1.2.0", "pkg:npm/fsevents@2.3.3", "optional") in edge_map
    assert ("pkg:npm/%40acme/sub@0.1.0", "pkg:npm/a@1.2.5", "runtime") in edge_map
    assert ("pkg:npm/%40acme/sub@0.1.0", "pkg:npm/%40babel/core@7.26.0", "peer") in edge_map

    alias_edge = edge_map[("pkg:npm/yarn-v1-app@1.2.0", "pkg:npm/%40scope/real@2.1.0", "runtime")]
    assert alias_edge.renamed_as == "my-real"

    # Transitive edges from multi-range chalk & scoped @babel/types
    assert ("pkg:npm/%40babel/core@7.26.0", "pkg:npm/%40babel/types@7.26.3", "runtime") in edge_map
    assert ("pkg:npm/a@1.2.5", "pkg:npm/chalk@4.1.2", "runtime") in edge_map
    assert ("pkg:npm/jest@29.7.0", "pkg:npm/chalk@4.1.2", "runtime") in edge_map


def test_parse_yarn_lock_v1_without_package_json_warns_cleanly(tmp_path: Path) -> None:
    yarn_lock = tmp_path / "yarn.lock"
    yarn_lock.write_text(
        """\
# yarn lockfile v1

ms@^2.1.3:
  version "2.1.3"
  resolved "https://registry.yarnpkg.com/ms/-/ms-2.1.3.tgz"
""",
        encoding="utf-8",
    )
    roots, nodes, edges, warnings = parse_yarn_lock(yarn_lock, repo_root=tmp_path)
    assert roots == []
    assert "pkg:npm/ms@2.1.3" in nodes
    assert edges == []
    assert len(warnings) == 1
    assert "package.json" in warnings[0]


# ---------------------------------------------------------------------------
# 4. parse_yarn_lock: Yarn Berry v2-v4
# ---------------------------------------------------------------------------


def test_parse_yarn_lock_berry_v4_workspaces_peers_deps_meta_and_conditions(tmp_path: Path) -> None:
    (tmp_path / "package.json").write_text(
        json.dumps(
            {
                "name": "berry-app",
                "version": "2.0.0",
                "dependencies": {
                    "@scope/pkg": "^1.2.0",
                    "@acme/lib": "workspace:^",
                },
                "devDependencies": {
                    "vitest": "^2.1.0",
                },
            }
        ),
        encoding="utf-8",
    )
    lib_dir = tmp_path / "packages" / "lib"
    lib_dir.mkdir(parents=True)
    (lib_dir / "package.json").write_text(
        json.dumps({"name": "@acme/lib", "version": "0.5.0"}),
        encoding="utf-8",
    )

    yarn_lock = tmp_path / "yarn.lock"
    yarn_lock.write_text(
        """\
# This file is generated by running "yarn install" inside your project.

__metadata:
  version: 8
  cacheKey: 10c0

"berry-app@workspace:.":
  version: 0.0.0-use.local
  resolution: "berry-app@workspace:."
  dependencies:
    "@scope/pkg": "npm:^1.2.0"
    "@acme/lib": "workspace:^"
    vitest: "npm:^2.1.0"
  languageName: unknown
  linkType: soft

"@acme/lib@workspace:packages/lib":
  version: 0.0.0-use.local
  resolution: "@acme/lib@workspace:packages/lib"
  dependencies:
    clsx: "npm:^2.1.0"
  languageName: unknown
  linkType: soft

"@scope/pkg@npm:^1.2.0":
  version: 1.2.3
  resolution: "@scope/pkg@npm:1.2.3"
  dependencies:
    clsx: "npm:^2.0.0"
    "@esbuild/linux-x64": "npm:0.25.0"
  peerDependencies:
    react: ">=18"
  dependenciesMeta:
    "@esbuild/linux-x64":
      optional: true
  checksum: 10c0/aaa
  languageName: node
  linkType: hard

"clsx@npm:^2.0.0, clsx@npm:^2.1.0":
  version: 2.1.1
  resolution: "clsx@npm:2.1.1"
  languageName: node
  linkType: hard

"react@npm:^19.0.0":
  version: 19.0.0
  resolution: "react@npm:19.0.0"
  languageName: node
  linkType: hard

"vitest@npm:^2.1.0":
  version: 2.1.8
  resolution: "vitest@npm:2.1.8"
  languageName: node
  linkType: hard

"@esbuild/linux-x64@npm:0.25.0":
  version: 0.25.0
  resolution: "@esbuild/linux-x64@npm:0.25.0"
  conditions: os=linux & cpu=x64
  languageName: node
  linkType: hard
""",
        encoding="utf-8",
    )

    roots, nodes, edges, warnings = parse_yarn_lock(
        yarn_lock, repo_root=tmp_path, target_platform="darwin-arm64"
    )
    assert warnings == []
    assert roots == ["pkg:npm/%40acme/lib@0.5.0", "pkg:npm/berry-app@2.0.0"]

    edge_map = {(e.source, e.target, e.scope): e for e in edges}
    assert ("pkg:npm/berry-app@2.0.0", "pkg:npm/%40scope/pkg@1.2.3", "runtime") in edge_map
    assert ("pkg:npm/berry-app@2.0.0", "pkg:npm/%40acme/lib@0.5.0", "runtime") in edge_map
    assert ("pkg:npm/berry-app@2.0.0", "pkg:npm/vitest@2.1.8", "dev") in edge_map
    assert ("pkg:npm/%40acme/lib@0.5.0", "pkg:npm/clsx@2.1.1", "runtime") in edge_map
    assert ("pkg:npm/%40scope/pkg@1.2.3", "pkg:npm/clsx@2.1.1", "runtime") in edge_map
    assert ("pkg:npm/%40scope/pkg@1.2.3", "pkg:npm/react@19.0.0", "peer") in edge_map
    assert (
        "pkg:npm/%40scope/pkg@1.2.3",
        "pkg:npm/%40esbuild/linux-x64@0.25.0",
        "optional",
    ) in edge_map

    esb = nodes["pkg:npm/%40esbuild/linux-x64@0.25.0"]
    assert esb.active_platform is False
    assert esb.os_filter == ["linux"]
    assert esb.cpu_filter == ["x64"]


# ---------------------------------------------------------------------------
# 5. parse_poetry_lock (Poetry v1 & v2)
# ---------------------------------------------------------------------------


def test_parse_poetry_lock_v1_category_extras_and_dict_specs(tmp_path: Path) -> None:
    (tmp_path / "pyproject.toml").write_text(
        """\
[tool.poetry]
name = "Poetry_V1_App"
version = "0.3.0"
description = "Legacy Poetry 1.x project"
license = "MIT"
repository = "https://github.com/example/poetry-v1"

[tool.poetry.dependencies]
python = "^3.12"
Requests = { version = "^2.32", extras = ["socks"] }
"Ruamel.YAML" = { version = "^0.18", optional = true }

[tool.poetry.extras]
yaml = ["Ruamel.YAML"]

[tool.poetry.dev-dependencies]
pytest = "^8.3"
""",
        encoding="utf-8",
    )

    poetry_lock = tmp_path / "poetry.lock"
    poetry_lock.write_text(
        """\
[[package]]
name = "requests"
version = "2.32.3"
description = "Python HTTP for Humans."
category = "main"
optional = false
python-versions = ">=3.8"

[package.dependencies]
certifi = ">=2017.4.17"
urllib3 = { version = ">=1.21.1,<3", markers = "python_version >= '3.8'" }
PySocks = { version = ">=1.5.6", optional = true, markers = "extra == 'socks'" }

[package.extras]
socks = ["PySocks (>=1.5.6)"]
security = ["cryptography (>=42.0)"]

[[package]]
name = "certifi"
version = "2024.12.14"
category = "main"
optional = false
python-versions = ">=3.6"

[[package]]
name = "urllib3"
version = "2.2.3"
category = "main"
optional = false
python-versions = ">=3.8"

[[package]]
name = "PySocks"
version = "1.7.1"
category = "main"
optional = true
python-versions = ">=3.6"

[[package]]
name = "cryptography"
version = "44.0.0"
category = "main"
optional = true
python-versions = ">=3.7"

[[package]]
name = "ruamel.yaml"
version = "0.18.10"
category = "main"
optional = true
python-versions = ">=3.8"

[[package]]
name = "pytest"
version = "8.3.4"
category = "dev"
optional = false
python-versions = ">=3.8"

[package.dependencies]
colorama = [
    { version = ">=0.4", markers = "sys_platform == 'win32'" },
]

[[package]]
name = "colorama"
version = "0.4.6"
category = "dev"
optional = false
python-versions = ">=2.7"

[metadata]
lock-version = "1.1"
python-versions = "^3.12"
""",
        encoding="utf-8",
    )

    roots, nodes, edges, warnings = parse_poetry_lock(poetry_lock, repo_root=tmp_path)
    assert warnings == []
    assert roots == ["pkg:pypi/poetry-v1-app@0.3.0"]

    root_node = nodes["pkg:pypi/poetry-v1-app@0.3.0"]
    assert root_node.licenses == ["MIT"]
    assert root_node.source_repo == "https://github.com/example/poetry-v1"
    assert root_node.requires_python == "^3.12"

    # PEP 503 normalized node names
    assert "pkg:pypi/pysocks@1.7.1" in nodes
    assert "pkg:pypi/ruamel-yaml@0.18.10" in nodes

    edge_map = {(e.source, e.target, e.scope): e for e in edges}
    req_edge = edge_map[("pkg:pypi/poetry-v1-app@0.3.0", "pkg:pypi/requests@2.32.3", "runtime")]
    assert req_edge.extra == "socks"
    yaml_edge = edge_map[
        ("pkg:pypi/poetry-v1-app@0.3.0", "pkg:pypi/ruamel-yaml@0.18.10", "optional")
    ]
    assert yaml_edge.extra == "yaml"
    assert ("pkg:pypi/poetry-v1-app@0.3.0", "pkg:pypi/pytest@8.3.4", "dev") in edge_map

    # Transitive string, dict, list-of-dicts, and [package.extras] edges
    assert ("pkg:pypi/requests@2.32.3", "pkg:pypi/certifi@2024.12.14", "runtime") in edge_map
    urllib_edge = edge_map[("pkg:pypi/requests@2.32.3", "pkg:pypi/urllib3@2.2.3", "runtime")]
    assert urllib_edge.condition == "python_version >= '3.8'"

    # PySocks appears in both optional [package.dependencies] and [package.extras] -> single deduped edge!
    pysocks_edges = [
        e
        for e in edges
        if e.source == "pkg:pypi/requests@2.32.3" and e.target == "pkg:pypi/pysocks@1.7.1"
    ]
    assert len(pysocks_edges) == 1
    assert pysocks_edges[0].scope == "optional"
    assert pysocks_edges[0].extra == "socks"
    assert pysocks_edges[0].condition == "extra == 'socks'"

    # Extra-only package from [package.extras]
    sec_edge = edge_map[("pkg:pypi/requests@2.32.3", "pkg:pypi/cryptography@44.0.0", "optional")]
    assert sec_edge.extra == "security"

    colorama_edge = edge_map[("pkg:pypi/pytest@8.3.4", "pkg:pypi/colorama@0.4.6", "runtime")]
    assert colorama_edge.condition == "sys_platform == 'win32'"


def test_parse_poetry_lock_v2_groups_pep621_and_standalone_fallback(tmp_path: Path) -> None:
    v2_dir = tmp_path / "v2"
    v2_dir.mkdir()
    (v2_dir / "pyproject.toml").write_text(
        """\
[project]
name = "Poetry.V2"
version = "2.0.0"
requires-python = ">=3.12"
dependencies = ["fastapi>=0.115"]

[tool.poetry.group.dev.dependencies]
ruff = "^0.10"

[tool.poetry.group.docs.dependencies]
mkdocs = "^1.6"
""",
        encoding="utf-8",
    )
    lock_v2 = v2_dir / "poetry.lock"
    lock_v2.write_text(
        """\
[[package]]
name = "fastapi"
version = "0.115.6"
optional = false
python-versions = ">=3.8"
groups = ["main"]

[package.dependencies]
starlette = ">=0.40.0,<0.42.0"

[[package]]
name = "starlette"
version = "0.41.3"
optional = false
python-versions = ">=3.8"
groups = ["main"]

[[package]]
name = "ruff"
version = "0.10.0"
optional = false
python-versions = ">=3.7"
groups = ["dev"]

[[package]]
name = "mkdocs"
version = "1.6.1"
optional = false
python-versions = ">=3.8"
groups = ["docs"]

[[package]]
name = "win-only-pkg"
version = "1.0.0"
optional = false
python-versions = ">=3.8"
groups = ["main"]
markers = "sys_platform == 'win32'"

[metadata]
lock-version = "2.1"
python-versions = ">=3.12"
""",
        encoding="utf-8",
    )

    roots, nodes, edges, warnings = parse_poetry_lock(
        lock_v2, repo_root=tmp_path, target_platform="macosx_arm64"
    )
    assert warnings == []
    assert roots == ["pkg:pypi/poetry-v2@2.0.0"]
    assert nodes["pkg:pypi/win-only-pkg@1.0.0"].active_platform is False

    edge_map = {(e.source, e.target, e.scope): e for e in edges}
    assert ("pkg:pypi/poetry-v2@2.0.0", "pkg:pypi/fastapi@0.115.6", "runtime") in edge_map
    assert ("pkg:pypi/fastapi@0.115.6", "pkg:pypi/starlette@0.41.3", "runtime") in edge_map
    assert ("pkg:pypi/poetry-v2@2.0.0", "pkg:pypi/ruff@0.10.0", "dev") in edge_map
    docs_edge = edge_map[("pkg:pypi/poetry-v2@2.0.0", "pkg:pypi/mkdocs@1.6.1", "dev")]
    assert docs_edge.extra == "docs"

    # Standalone poetry.lock without sibling pyproject.toml falls back to `groups`
    solo_dir = tmp_path / "solo"
    solo_dir.mkdir()
    solo_lock = solo_dir / "poetry.lock"
    solo_lock.write_text(lock_v2.read_text(encoding="utf-8"), encoding="utf-8")
    s_roots, _, s_edges, s_warn = parse_poetry_lock(solo_lock, repo_root=tmp_path)
    assert s_warn == []
    assert s_roots == ["pkg:pypi/solo@local"]
    s_map = {(e.source, e.target, e.scope): e for e in s_edges}
    assert ("pkg:pypi/solo@local", "pkg:pypi/fastapi@0.115.6", "runtime") in s_map
    assert ("pkg:pypi/solo@local", "pkg:pypi/ruff@0.10.0", "dev") in s_map
    assert ("pkg:pypi/solo@local", "pkg:pypi/mkdocs@1.6.1", "dev") in s_map


# ---------------------------------------------------------------------------
# 6. parse_pdm_lock
# ---------------------------------------------------------------------------


def test_parse_pdm_lock_groups_pep508_markers_extras_and_scopes(tmp_path: Path) -> None:
    (tmp_path / "pyproject.toml").write_text(
        """\
[project]
name = "PDM_Demo"
version = "0.5.0"
description = "PDM project fixture"
requires-python = ">=3.12"
dependencies = [
    "httpx[http2]>=0.28",
]

[project.optional-dependencies]
socks = ["PySocks>=1.7"]

[dependency-groups]
dev = ["pytest>=8.3"]
build = ["pdm-backend>=2.4"]
""",
        encoding="utf-8",
    )

    pdm_lock = tmp_path / "pdm.lock"
    pdm_lock.write_text(
        """\
[[package]]
name = "httpx"
version = "0.28.1"
requires_python = ">=3.8"
summary = "The next generation HTTP client."
groups = ["default"]
dependencies = [
    "httpcore==1.*",
    "h2<5,>=3; python_version < '3.14'",
    "PySocks>=1.7; extra == 'socks'",
]

[[package]]
name = "httpcore"
version = "1.0.7"
requires_python = ">=3.8"
groups = ["default"]

[[package]]
name = "h2"
version = "4.1.0"
requires_python = ">=3.8"
groups = ["default"]

[[package]]
name = "PySocks"
version = "1.7.1"
requires_python = ">=3.6"
groups = ["socks"]

[[package]]
name = "pytest"
version = "8.3.4"
requires_python = ">=3.8"
groups = ["dev"]
dependencies = [
    "colorama>=0.4; sys_platform == 'win32'",
]

[[package]]
name = "colorama"
version = "0.4.6"
requires_python = ">=2.7"
groups = ["dev"]
marker = "sys_platform == 'win32'"

[[package]]
name = "pdm-backend"
version = "2.4.1"
requires_python = ">=3.8"
groups = ["build"]

[metadata]
groups = ["default", "socks", "dev", "build"]
lock_version = "4.5"
""",
        encoding="utf-8",
    )

    roots, nodes, edges, warnings = parse_pdm_lock(
        pdm_lock, repo_root=tmp_path, target_platform="macosx_arm64"
    )
    assert warnings == []
    assert roots == ["pkg:pypi/pdm-demo@0.5.0"]
    assert nodes["pkg:pypi/httpx@0.28.1"].description == "The next generation HTTP client."
    assert nodes["pkg:pypi/colorama@0.4.6"].active_platform is False

    _, nodes_win, _, _ = parse_pdm_lock(pdm_lock, repo_root=tmp_path, target_platform="win32-x64")
    assert nodes_win["pkg:pypi/colorama@0.4.6"].active_platform is True

    edge_map = {(e.source, e.target, e.scope): e for e in edges}
    httpx_edge = edge_map[("pkg:pypi/pdm-demo@0.5.0", "pkg:pypi/httpx@0.28.1", "runtime")]
    assert httpx_edge.requirement == ">=0.28"
    assert httpx_edge.extra == "http2"

    socks_root = edge_map[("pkg:pypi/pdm-demo@0.5.0", "pkg:pypi/pysocks@1.7.1", "optional")]
    assert socks_root.extra == "socks"
    assert ("pkg:pypi/pdm-demo@0.5.0", "pkg:pypi/pytest@8.3.4", "dev") in edge_map
    assert ("pkg:pypi/pdm-demo@0.5.0", "pkg:pypi/pdm-backend@2.4.1", "build") in edge_map

    # Transitive PEP 508 markers & extra markers
    h2_edge = edge_map[("pkg:pypi/httpx@0.28.1", "pkg:pypi/h2@4.1.0", "runtime")]
    assert h2_edge.requirement == "<5,>=3"
    assert h2_edge.condition == "python_version < '3.14'"

    socks_trans = edge_map[("pkg:pypi/httpx@0.28.1", "pkg:pypi/pysocks@1.7.1", "optional")]
    assert socks_trans.extra == "socks"
    assert socks_trans.condition == "extra == 'socks'"

    colorama_edge = edge_map[("pkg:pypi/pytest@8.3.4", "pkg:pypi/colorama@0.4.6", "runtime")]
    assert colorama_edge.condition == "sys_platform == 'win32'"


# ---------------------------------------------------------------------------
# 7. discover_lockfiles across all 8 lockfile kinds
# ---------------------------------------------------------------------------


def test_discover_lockfiles_all_8_kinds_and_skips_ignored_dirs(tmp_path: Path) -> None:
    expected_files: list[tuple[str, str, str]] = [
        ("cargo", "cargo", "Cargo.lock"),
        ("npm", "bun", "apps/bun/bun.lock"),
        ("npm", "npm", "apps/npm/package-lock.json"),
        ("npm", "pnpm", "apps/pnpm/pnpm-lock.yaml"),
        ("npm", "yarn", "apps/yarn/yarn.lock"),
        ("pypi", "pdm", "py/pdm/pdm.lock"),
        ("pypi", "poetry", "py/poetry/poetry.lock"),
        ("pypi", "uv", "py/uv/uv.lock"),
    ]
    for _, _, rel in expected_files:
        p = tmp_path / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text("", encoding="utf-8")

    # Ignored directories must never be traversed for any of the 8 lockfiles
    for ignored in ("node_modules", "target", ".venv", ".git", "dist", "build"):
        d = tmp_path / ignored / "pkg"
        d.mkdir(parents=True)
        for name in ("bun.lock", "yarn.lock", "poetry.lock", "pdm.lock", "Cargo.lock"):
            (d / name).write_text("", encoding="utf-8")

    discovered = discover_lockfiles(tmp_path)
    got = [(eco, kind, p.relative_to(tmp_path).as_posix()) for eco, kind, p in discovered]
    assert got == sorted(expected_files, key=lambda x: (x[2], x[0], x[1]))

    # Ecosystem filtering works cleanly across all new kinds
    npm_kinds = {kind for _, kind, _ in discover_lockfiles(tmp_path, ecosystems=("npm",))}
    assert npm_kinds == {"bun", "npm", "pnpm", "yarn"}
    pypi_kinds = {kind for _, kind, _ in discover_lockfiles(tmp_path, ecosystems=("pypi",))}
    assert pypi_kinds == {"pdm", "poetry", "uv"}

    # Single-file discovery works for the new lockfiles
    single = discover_lockfiles(tmp_path / "apps" / "bun" / "bun.lock")
    assert len(single) == 1
    assert single[0][:2] == ("npm", "bun")


# ---------------------------------------------------------------------------
# 8. Cool-off exemption auto-discovery (synthetic + real vizz self-test)
# ---------------------------------------------------------------------------


def test_discover_first_party_exemptions_synthetic_and_analytics_integration(
    tmp_path: Path,
) -> None:
    # uv.toml at root and pyproject.toml in python/ subdir
    (tmp_path / "uv.toml").write_text(
        """\
exclude-newer = "14 days"

[exclude-newer-package]
My_First_Party = "2099-12-31"
""",
        encoding="utf-8",
    )
    py_dir = tmp_path / "python"
    py_dir.mkdir()
    (py_dir / "pyproject.toml").write_text(
        """\
[project]
name = "demo"
version = "0.1.0"

[tool.uv.exclude-newer-package]
"Another.Pkg" = false
""",
        encoding="utf-8",
    )

    # pnpm-workspace.yaml in typescript/ subdir (with @version suffixes & scope wildcard)
    ts_dir = tmp_path / "typescript"
    ts_dir.mkdir()
    (ts_dir / "pnpm-workspace.yaml").write_text(
        """\
packages:
  - "."

minimumReleaseAge: 20160
minimumReleaseAgeExclude:
  - "internal-cli@1.2.3"
  - "@myorg/web-kit@2.0.0 || 2.1.0"
  - "@myorg/*"
""",
        encoding="utf-8",
    )

    # deny.toml with custom cool-off entries
    (tmp_path / "deny.toml").write_text(
        """\
[advisories]
version = 2
exclude-newer-package = ["my-core-crate@0.8.0"]

[licenses]
allow = ["MIT", "Apache-2.0"]

[bans]
multiple-versions = "warn"
allow = [
    { crate = "my-first-party-crate", reason = "first-party cool-off exemption" },
    { crate = "ordinary-allowed-crate", reason = "general policy" },
]

[cool-off]
allow = ["my-cool-crate"]

[sources]
unknown-registry = "deny"
unknown-git = "deny"
""",
        encoding="utf-8",
    )

    # Ignored directory configs must never be read
    nm_dir = tmp_path / "node_modules" / "dep"
    nm_dir.mkdir(parents=True)
    (nm_dir / "pnpm-workspace.yaml").write_text(
        "minimumReleaseAgeExclude:\n  - 'should-be-ignored'\n",
        encoding="utf-8",
    )

    assert read_uv_cool_off_exemptions(tmp_path) == [
        "pkg:pypi/another-pkg",
        "pkg:pypi/my-first-party",
    ]
    assert read_pnpm_cool_off_exemptions(tmp_path) == [
        "pkg:npm/@myorg/*",
        "pkg:npm/@myorg/web-kit",
        "pkg:npm/internal-cli",
    ]
    assert read_deny_cool_off_exemptions(tmp_path) == [
        "pkg:cargo/my-cool-crate",
        "pkg:cargo/my-core-crate",
        "pkg:cargo/my-first-party-crate",
    ]

    all_exempt = discover_first_party_exemptions(tmp_path)
    assert all_exempt == [
        "pkg:cargo/my-cool-crate",
        "pkg:cargo/my-core-crate",
        "pkg:cargo/my-first-party-crate",
        "pkg:npm/@myorg/*",
        "pkg:npm/@myorg/web-kit",
        "pkg:npm/internal-cli",
        "pkg:pypi/another-pkg",
        "pkg:pypi/my-first-party",
    ]

    # Verify discovered exemptions suppress cool-off violations in compute_graph_analytics
    now = datetime(2026, 12, 31, 12, 0, 0, tzinfo=UTC)
    nodes = {
        "pkg:pypi/demo@0.1.0": DepNode(
            purl="pkg:pypi/demo@0.1.0",
            ecosystem="pypi",
            name="demo",
            version="0.1.0",
            is_root=True,
            is_workspace=True,
        ),
        "pkg:pypi/my-first-party@1.0.0": DepNode(
            purl="pkg:pypi/my-first-party@1.0.0",
            ecosystem="pypi",
            name="my-first-party",
            version="1.0.0",
            published_at="2026-12-30T12:00:00Z",
        ),
        "pkg:npm/%40myorg/extra-tool@0.1.0": DepNode(
            purl="pkg:npm/%40myorg/extra-tool@0.1.0",
            ecosystem="npm",
            name="@myorg/extra-tool",
            version="0.1.0",
            published_at="2026-12-30T12:00:00Z",
        ),
        "pkg:cargo/my-core-crate@0.8.0": DepNode(
            purl="pkg:cargo/my-core-crate@0.8.0",
            ecosystem="cargo",
            name="my-core-crate",
            version="0.8.0",
            published_at="2026-12-30T12:00:00Z",
        ),
        "pkg:pypi/unexempt-fresh@0.1.0": DepNode(
            purl="pkg:pypi/unexempt-fresh@0.1.0",
            ecosystem="pypi",
            name="unexempt-fresh",
            version="0.1.0",
            published_at="2026-12-30T12:00:00Z",
        ),
    }
    edges = [
        DepEdge("pkg:pypi/demo@0.1.0", "pkg:pypi/my-first-party@1.0.0", "runtime"),
        DepEdge("pkg:pypi/demo@0.1.0", "pkg:npm/%40myorg/extra-tool@0.1.0", "runtime"),
        DepEdge("pkg:pypi/demo@0.1.0", "pkg:cargo/my-core-crate@0.8.0", "runtime"),
        DepEdge("pkg:pypi/demo@0.1.0", "pkg:pypi/unexempt-fresh@0.1.0", "runtime"),
    ]
    graph = DepsGraph(
        generated_at="2026-12-31T12:00:00Z",
        roots=["pkg:pypi/demo@0.1.0"],
        nodes=nodes,
        edges=edges,
    )
    compute_graph_analytics(
        graph,
        options=DepsOptions(cool_off_days=14, first_party_exceptions=tuple(all_exempt)),
        now=now,
    )
    assert graph.metrics["coolOffViolationsCount"] == 1
    assert graph.metrics["coolOffViolations"][0]["purl"] == "pkg:pypi/unexempt-fresh@0.1.0"


def test_read_deny_cool_off_exemptions_ignores_standard_deny_toml(tmp_path: Path) -> None:
    (tmp_path / "deny.toml").write_text(
        """\
[advisories]
version = 2
ignore = ["RUSTSEC-2026-0001"]

[licenses]
version = 2
allow = ["MIT", "Apache-2.0", "BSD-3-Clause"]

[bans]
multiple-versions = "warn"

[sources]
unknown-registry = "deny"
unknown-git = "deny"
allow-registry = ["https://github.com/rust-lang/crates.io-index"]
""",
        encoding="utf-8",
    )
    assert read_deny_cool_off_exemptions(tmp_path) == []


def test_self_discover_first_party_exemptions_on_vizz_repo() -> None:
    # Real read-only self-test against vizz's own python/uv.toml (exempts fdu)
    exemptions = discover_first_party_exemptions(REPO_ROOT)
    assert "pkg:pypi/fdu" in exemptions
    assert read_uv_cool_off_exemptions(REPO_ROOT) == ["pkg:pypi/fdu"]


def test_parse_poetry_lock_multi_version_fork_disambiguation(tmp_path: Path) -> None:
    (tmp_path / "pyproject.toml").write_text(
        """\
[project]
name = "fork-app"
version = "0.1.0"
dependencies = ["pkg-old>=1.0", "pkg-new>=1.0"]
""",
        encoding="utf-8",
    )
    lock_path = tmp_path / "poetry.lock"
    lock_path.write_text(
        """\
[[package]]
name = "pkg-old"
version = "1.0.0"
groups = ["main"]

[package.dependencies]
numpy = "^1.26"

[[package]]
name = "pkg-new"
version = "1.0.0"
groups = ["main"]

[package.dependencies]
numpy = ">=2.0"

[[package]]
name = "numpy"
version = "1.26.4"
groups = ["main"]

[[package]]
name = "numpy"
version = "2.1.0"
groups = ["main"]
""",
        encoding="utf-8",
    )
    _, _, edges, warnings = parse_poetry_lock(lock_path, repo_root=tmp_path)
    assert warnings == []
    pairs = {(e.source, e.target) for e in edges}
    assert ("pkg:pypi/pkg-old@1.0.0", "pkg:pypi/numpy@1.26.4") in pairs
    assert ("pkg:pypi/pkg-old@1.0.0", "pkg:pypi/numpy@2.1.0") not in pairs
    assert ("pkg:pypi/pkg-new@1.0.0", "pkg:pypi/numpy@2.1.0") in pairs
    assert ("pkg:pypi/pkg-new@1.0.0", "pkg:pypi/numpy@1.26.4") not in pairs


def test_parse_pdm_lock_standalone_and_tool_pdm_dev_deps(tmp_path: Path) -> None:
    solo = tmp_path / "solo"
    solo.mkdir()
    pdm_solo = solo / "pdm.lock"
    pdm_solo.write_text(
        """\
[[package]]
name = "click"
version = "8.1.8"
groups = ["default"]

[[package]]
name = "ruff"
version = "0.11.0"
groups = ["lint"]
""",
        encoding="utf-8",
    )
    roots, _, edges, warnings = parse_pdm_lock(pdm_solo, repo_root=tmp_path)
    assert warnings == []
    assert roots == ["pkg:pypi/solo@local"]
    edge_map = {(e.source, e.target, e.scope): e for e in edges}
    assert ("pkg:pypi/solo@local", "pkg:pypi/click@8.1.8", "runtime") in edge_map
    lint_edge = edge_map[("pkg:pypi/solo@local", "pkg:pypi/ruff@0.11.0", "dev")]
    assert lint_edge.extra == "lint"

    legacy = tmp_path / "legacy"
    legacy.mkdir()
    (legacy / "pyproject.toml").write_text(
        """\
[project]
name = "legacy-pdm"
version = "0.2.0"
dependencies = ["click>=8.0"]

[tool.pdm.dev-dependencies]
dev = ["ruff>=0.11"]
""",
        encoding="utf-8",
    )
    pdm_legacy = legacy / "pdm.lock"
    pdm_legacy.write_text(pdm_solo.read_text(encoding="utf-8"), encoding="utf-8")
    l_roots, _, l_edges, _ = parse_pdm_lock(pdm_legacy, repo_root=tmp_path)
    assert l_roots == ["pkg:pypi/legacy-pdm@0.2.0"]
    l_map = {(e.source, e.target, e.scope): e for e in l_edges}
    assert ("pkg:pypi/legacy-pdm@0.2.0", "pkg:pypi/click@8.1.8", "runtime") in l_map
    assert ("pkg:pypi/legacy-pdm@0.2.0", "pkg:pypi/ruff@0.11.0", "dev") in l_map


def test_parse_yarn_berry_standalone_patch_and_alias(tmp_path: Path) -> None:
    yarn_lock = tmp_path / "yarn.lock"
    yarn_lock.write_text(
        """\
__metadata:
  version: 8
  cacheKey: 10c0

"solo-berry@workspace:.":
  version: 0.0.0-use.local
  resolution: "solo-berry@workspace:."
  dependencies:
    my-alias: "npm:real-pkg@^1.0.0"
    patched-lib: "npm:^2.0.0"
  dependenciesMeta:
    patched-lib:
      optional: true

"my-alias@npm:real-pkg@^1.0.0":
  version: 1.4.2
  resolution: "real-pkg@npm:1.4.2"

"patched-lib@npm:^2.0.0":
  version: 2.0.1
  resolution: "patched-lib@patch:patched-lib@npm%3A2.0.1#builtin<compat/lib>"
""",
        encoding="utf-8",
    )
    roots, nodes, edges, warnings = parse_yarn_lock(yarn_lock, repo_root=tmp_path)
    assert warnings == []
    assert roots == ["pkg:npm/solo-berry@local"]
    assert "pkg:npm/real-pkg@1.4.2" in nodes
    assert "pkg:npm/patched-lib@2.0.1" in nodes
    edge_map = {(e.source, e.target, e.scope): e for e in edges}
    alias_edge = edge_map[("pkg:npm/solo-berry@local", "pkg:npm/real-pkg@1.4.2", "runtime")]
    assert alias_edge.renamed_as == "my-alias"
    assert ("pkg:npm/solo-berry@local", "pkg:npm/patched-lib@2.0.1", "optional") in edge_map


# ---------------------------------------------------------------------------
# 9. PR #52 Regression Tests (A1/B1, A8, A10, A11, A12, A15, B5)
# ---------------------------------------------------------------------------


def test_node_parsers_block_workspace_path_traversal_symlinks_and_abs_globs(
    tmp_path: Path,
) -> None:
    """A1 + B1: reject ../, absolute paths, symlinked package.json, and /etc/* globs."""
    outside = tmp_path / "secret_outside"
    outside.mkdir()
    secret_pj = outside / "package.json"
    secret_pj.write_text(
        json.dumps(
            {
                "name": "secret-outside",
                "version": "9.9.9",
                "license": "LEAKED",
                "description": "TOP SECRET OUTSIDE",
                "repository": "https://private.invalid/secret",
            }
        ),
        encoding="utf-8",
    )

    def _assert_no_secret(nodes: dict[str, DepNode]) -> None:
        for n in nodes.values():
            assert n.name != "secret-outside"
            assert n.version != "9.9.9"
            assert "LEAKED" not in n.licenses
            assert n.description != "TOP SECRET OUTSIDE"
            assert n.source_repo != "https://private.invalid/secret"

    # 1. Bun lockfile: ../, absolute path, and symlinked package.json inside repo
    bun_repo = tmp_path / "bun_repo"
    (bun_repo / "packages" / "sym").mkdir(parents=True)
    (bun_repo / "packages" / "sym" / "package.json").symlink_to(secret_pj)
    bun_lock = bun_repo / "bun.lock"
    bun_lock.write_text(
        json.dumps(
            {
                "lockfileVersion": 1,
                "workspaces": {
                    "../secret_outside": {},
                    str(outside): {},
                    "packages/sym": {},
                },
                "packages": {},
            }
        ),
        encoding="utf-8",
    )
    _, bun_nodes, _, bun_warnings = parse_bun_lock(bun_lock, repo_root=bun_repo)
    _assert_no_secret(bun_nodes)
    assert len(bun_warnings) == 3
    assert any("escapes repository root" in w for w in bun_warnings)
    assert any("symlink escapes repository root" in w for w in bun_warnings)

    # 2. Yarn v1: absolute glob /etc/*, ../ glob, symlinked dir, and symlinked package.json
    yarn_v1_repo = tmp_path / "yarn_v1_repo"
    (yarn_v1_repo / "packages" / "good").mkdir(parents=True)
    (yarn_v1_repo / "packages" / "good" / "package.json").write_text(
        json.dumps({"name": "@ok/good", "version": "1.0.0"}),
        encoding="utf-8",
    )
    (yarn_v1_repo / "packages" / "sym").mkdir(parents=True)
    (yarn_v1_repo / "packages" / "sym" / "package.json").symlink_to(secret_pj)
    (yarn_v1_repo / "packages" / "dir_sym").symlink_to(outside, target_is_directory=True)
    (yarn_v1_repo / "package.json").write_text(
        json.dumps(
            {
                "name": "yarn-v1-safe",
                "version": "1.0.0",
                "workspaces": ["/etc/*", "../secret_outside", "packages/*"],
            }
        ),
        encoding="utf-8",
    )
    yarn_v1_lock = yarn_v1_repo / "yarn.lock"
    yarn_v1_lock.write_text("# yarn lockfile v1\n", encoding="utf-8")
    v1_roots, v1_nodes, _, v1_warnings = parse_yarn_lock(yarn_v1_lock, repo_root=yarn_v1_repo)
    _assert_no_secret(v1_nodes)
    assert "pkg:npm/%40ok/good@1.0.0" in v1_roots
    assert any("/etc/*" in w for w in v1_warnings)
    assert any("../secret_outside" in w for w in v1_warnings)
    assert any("symlink escapes repository root" in w for w in v1_warnings)

    # 3. Yarn Berry: ../, absolute path, and symlinked package.json
    berry_repo = tmp_path / "berry_repo"
    (berry_repo / "packages" / "sym").mkdir(parents=True)
    (berry_repo / "packages" / "sym" / "package.json").symlink_to(secret_pj)
    berry_lock = berry_repo / "yarn.lock"
    berry_lock.write_text(
        f"""\
__metadata:
  version: 8

"x@workspace:../secret_outside":
  version: 0.0.0-use.local
  resolution: "x@workspace:../secret_outside"

"y@workspace:{outside.as_posix()}":
  version: 0.0.0-use.local
  resolution: "y@workspace:{outside.as_posix()}"

"z@workspace:packages/sym":
  version: 0.0.0-use.local
  resolution: "z@workspace:packages/sym"
""",
        encoding="utf-8",
    )
    _, berry_nodes, _, berry_warnings = parse_yarn_lock(berry_lock, repo_root=berry_repo)
    _assert_no_secret(berry_nodes)
    assert len(berry_warnings) == 3
    assert any("symlink escapes repository root" in w for w in berry_warnings)


def test_parse_yarn_berry_negated_platform_conditions(tmp_path: Path) -> None:
    """A8: Yarn Berry negated os/cpu conditions (!os=win32, !(os=win32), os!=win32)."""
    yarn_lock = tmp_path / "yarn.lock"
    yarn_lock.write_text(
        """\
__metadata:
  version: 8

"app@workspace:.":
  version: 0.0.0-use.local
  resolution: "app@workspace:."
  dependencies:
    unix-bang: "npm:1.0.0"
    unix-paren: "npm:1.0.0"
    unix-neq: "npm:1.0.0"

"unix-bang@npm:1.0.0":
  version: 1.0.0
  resolution: "unix-bang@npm:1.0.0"
  conditions: !os=win32

"unix-paren@npm:1.0.0":
  version: 1.0.0
  resolution: "unix-paren@npm:1.0.0"
  conditions: !(os=win32) & !cpu=ia32

"unix-neq@npm:1.0.0":
  version: 1.0.0
  resolution: "unix-neq@npm:1.0.0"
  conditions: os!=win32 & cpu!=arm64
""",
        encoding="utf-8",
    )

    _, nodes_mac, _, _ = parse_yarn_lock(
        yarn_lock, repo_root=tmp_path, target_platform="darwin-arm64"
    )
    assert nodes_mac["pkg:npm/unix-bang@1.0.0"].os_filter == ["!win32"]
    assert nodes_mac["pkg:npm/unix-bang@1.0.0"].active_platform is True
    assert nodes_mac["pkg:npm/unix-paren@1.0.0"].os_filter == ["!win32"]
    assert nodes_mac["pkg:npm/unix-paren@1.0.0"].cpu_filter == ["!ia32"]
    assert nodes_mac["pkg:npm/unix-paren@1.0.0"].active_platform is True
    assert nodes_mac["pkg:npm/unix-neq@1.0.0"].os_filter == ["!win32"]
    assert nodes_mac["pkg:npm/unix-neq@1.0.0"].cpu_filter == ["!arm64"]
    assert nodes_mac["pkg:npm/unix-neq@1.0.0"].active_platform is False

    _, nodes_win, _, _ = parse_yarn_lock(yarn_lock, repo_root=tmp_path, target_platform="win32-x64")
    assert nodes_win["pkg:npm/unix-bang@1.0.0"].active_platform is False
    assert nodes_win["pkg:npm/unix-paren@1.0.0"].active_platform is False
    assert nodes_win["pkg:npm/unix-neq@1.0.0"].active_platform is False

    _, nodes_linux_x64, _, _ = parse_yarn_lock(
        yarn_lock, repo_root=tmp_path, target_platform="linux-x64"
    )
    assert nodes_linux_x64["pkg:npm/unix-neq@1.0.0"].active_platform is True


def test_read_pnpm_cool_off_exemptions_preserves_scoped_purls(tmp_path: Path) -> None:
    """A10: scoped pkg:npm/@scope/... entries must not be truncated to 'pkg:npm/'."""
    (tmp_path / "pnpm-workspace.yaml").write_text(
        """\
minimumReleaseAgeExclude:
  - "pkg:npm/@myorg/pkg@1.0.0"
  - "pkg:npm/@myorg/*"
  - "pkg:npm/%40other/lib@2.3.4"
  - "pkg:npm/lodash@4.17.21"
""",
        encoding="utf-8",
    )
    assert read_pnpm_cool_off_exemptions(tmp_path) == [
        "pkg:npm/%40other/lib",
        "pkg:npm/@myorg/*",
        "pkg:npm/@myorg/pkg",
        "pkg:npm/lodash",
    ]


def test_parse_pdm_lock_fallback_for_omitted_groups_and_reversed_extra_marker(
    tmp_path: Path,
) -> None:
    """A11 + A15: omitted PDM groups stay connected and reversed extra markers normalize."""
    (tmp_path / "pyproject.toml").write_text(
        """\
[project]
name = "pdm-partial"
version = "1.0.0"
dependencies = ["click>=8"]
""",
        encoding="utf-8",
    )
    pdm_lock = tmp_path / "pdm.lock"
    pdm_lock.write_text(
        """\
[[package]]
name = "click"
version = "8.1.8"
groups = ["default"]
dependencies = [
    "PySocks>=1.7; 'My_Extra' == extra",
]

[[package]]
name = "PySocks"
version = "1.7.1"
groups = ["default"]

[[package]]
name = "ruff"
version = "0.11.0"
groups = ["lint"]
""",
        encoding="utf-8",
    )

    roots, nodes, edges, warnings = parse_pdm_lock(pdm_lock, repo_root=tmp_path)
    assert warnings == []
    edge_map = {(e.source, e.target, e.scope): e for e in edges}
    assert ("pkg:pypi/pdm-partial@1.0.0", "pkg:pypi/click@8.1.8", "runtime") in edge_map
    lint_edge = edge_map[("pkg:pypi/pdm-partial@1.0.0", "pkg:pypi/ruff@0.11.0", "dev")]
    assert lint_edge.extra == "lint"

    # Reversed `'My_Extra' == extra` normalized per PEP 685 -> "my-extra"
    socks_edge = edge_map[("pkg:pypi/click@8.1.8", "pkg:pypi/pysocks@1.7.1", "optional")]
    assert socks_edge.extra == "my-extra"

    graph = DepsGraph(
        generated_at="2026-12-31T00:00:00Z",
        roots=roots,
        nodes=nodes,
        edges=edges,
    )
    compute_graph_analytics(graph, options=DepsOptions(), now=datetime(2026, 12, 31, tzinfo=UTC))
    assert nodes["pkg:pypi/ruff@0.11.0"].depth == 1


def test_python_version_spec_prereleases_and_poetry_tilde(tmp_path: Path) -> None:
    """A12: accurate PEP 440 prerelease comparisons and Poetry ~1.2 vs PEP 440 ~=1.2."""
    # Prerelease comparisons
    assert not _version_matches_spec("2.0.0a1", ">=2.0.0")
    assert not _version_matches_spec("2.0.0a1", "==2.0.0")
    assert _version_matches_spec("2.0.0a1", "<2.0.0")
    assert _version_matches_spec("2.0.0a1", ">=2.0.0a1")

    # Poetry tilde (~): ~1 -> <2.0.0, ~1.2 -> <1.3.0, ~1.2.3 -> <1.3.0
    assert _version_matches_spec("1.2.0", "~1.2")
    assert _version_matches_spec("1.2.9", "~1.2")
    assert not _version_matches_spec("1.3.0", "~1.2")
    assert not _version_matches_spec("1.3.0a1", "~1.2")
    assert _version_matches_spec("1.0.5", "~1.0")
    assert not _version_matches_spec("1.1.0", "~1.0")
    assert _version_matches_spec("1.9.0", "~1")
    assert not _version_matches_spec("2.0.0", "~1")
    assert _version_matches_spec("1.2.9", "~1.2.3")
    assert not _version_matches_spec("1.3.0", "~1.2.3")

    # PEP 440 compatible release (~=): ~=1.2 -> <2.0.0
    assert _version_matches_spec("1.3.0", "~=1.2")
    assert not _version_matches_spec("2.0.0", "~=1.2")

    # End-to-end Poetry lock disambiguation
    (tmp_path / "pyproject.toml").write_text(
        '[project]\nname = "tilde-app"\nversion = "0.1.0"\ndependencies = ["a>=1", "b>=1"]\n',
        encoding="utf-8",
    )
    lock_path = tmp_path / "poetry.lock"
    lock_path.write_text(
        """\
[[package]]
name = "a"
version = "1.0.0"
groups = ["main"]

[package.dependencies]
lib = "~1.2"

[[package]]
name = "b"
version = "1.0.0"
groups = ["main"]

[package.dependencies]
prelib = ">=2.0.0"

[[package]]
name = "lib"
version = "1.2.9"
groups = ["main"]

[[package]]
name = "lib"
version = "1.3.0"
groups = ["main"]

[[package]]
name = "prelib"
version = "2.0.0a1"
groups = ["main"]

[[package]]
name = "prelib"
version = "2.0.0"
groups = ["main"]
""",
        encoding="utf-8",
    )
    _, _, edges, _ = parse_poetry_lock(lock_path, repo_root=tmp_path)
    pairs = {(e.source, e.target) for e in edges}
    assert ("pkg:pypi/a@1.0.0", "pkg:pypi/lib@1.2.9") in pairs
    assert ("pkg:pypi/a@1.0.0", "pkg:pypi/lib@1.3.0") not in pairs
    assert ("pkg:pypi/b@1.0.0", "pkg:pypi/prelib@2.0.0") in pairs
    assert ("pkg:pypi/b@1.0.0", "pkg:pypi/prelib@2.0.0a1") not in pairs


def test_extract_deps_oversized_and_deeply_nested_extra_lockfiles_warn_cleanly(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """B5: deeply nested or oversized lockfiles warn without aborting extract_deps()."""
    # 1. Deeply nested poetry.lock triggers RecursionError in tomllib.loads -> caught as warning
    nested_repo = tmp_path / "nested"
    nested_repo.mkdir()
    (nested_repo / "poetry.lock").write_text("a = " + "[" * 1500 + "]" * 1500, encoding="utf-8")
    (nested_repo / "pdm.lock").write_text(
        '[[package]]\nname = "click"\nversion = "8.1.8"\ngroups = ["default"]\n',
        encoding="utf-8",
    )
    g_nested = deps.extract_deps(
        nested_repo,
        options=DepsOptions(offline=True, cache_dir=tmp_path / "c1"),
    )
    assert g_nested.metrics["parseFailures"] == 1
    assert any("Failed to parse poetry.lock" in w for w in g_nested.warnings)
    assert "pkg:pypi/click@8.1.8" in g_nested.nodes

    # 2. Oversized bun.lock / yarn.lock / poetry.lock / pdm.lock refused by MAX_LOCKFILE_BYTES
    big_repo = tmp_path / "oversized"
    big_repo.mkdir()
    big_payload = "# " + ("x" * 200) + "\n"
    (big_repo / "bun.lock").write_text('{"a": "' + ("x" * 200) + '"}', encoding="utf-8")
    (big_repo / "yarn.lock").write_text(big_payload, encoding="utf-8")
    (big_repo / "poetry.lock").write_text(big_payload, encoding="utf-8")
    (big_repo / "pdm.lock").write_text(big_payload, encoding="utf-8")

    monkeypatch.setattr(parsers_node, "MAX_LOCKFILE_BYTES", 64)
    monkeypatch.setattr(parsers_python, "MAX_LOCKFILE_BYTES", 64)

    g_big = deps.extract_deps(
        big_repo,
        options=DepsOptions(offline=True, cache_dir=tmp_path / "c2"),
    )
    assert g_big.metrics["parseFailures"] == 4
    for fname in ("bun.lock", "yarn.lock", "poetry.lock", "pdm.lock"):
        assert any(fname in w and "exceeds 64 bytes" in w for w in g_big.warnings)
