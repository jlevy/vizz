"""Offline unit and integration tests for vizz.deps models, YAML parser, lockfile parsers, and analytics."""

from __future__ import annotations

import json
import subprocess
import time
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest

from vizz.deps import extract_deps
from vizz.deps.analytics import (
    SKIP_DISCOVERY_DIRS,
    compute_graph_analytics,
    discover_lockfiles,
    discover_unlocked_manifests,
)
from vizz.deps.models import (
    SCHEMA_VERSION,
    Advisory,
    DepEdge,
    DepNode,
    DepsGraph,
    DepsOptions,
    make_purl,
    normalize_iso_microseconds,
    parse_purl,
)
from vizz.deps.parsers_node import (
    parse_package_lock,
    parse_pnpm_lock,
    resolve_pnpm_dep_target,
    split_pnpm_snapshot_key,
)
from vizz.deps.parsers_python import _score_wheel, parse_uv_lock
from vizz.deps.parsers_rust import _load_workspace_manifests, parse_cargo_workspace
from vizz.deps.walk import (
    DEFAULT_SKIP_DIRS,
    MAX_GITIGNORE_RULES,
    read_contained_text,
    safe_contained_path,
    walk_non_ignored_repo,
)
from vizz.deps.yaml_subset import parse_yaml_documents, parse_yaml_mapping

REPO_ROOT = Path(__file__).resolve().parents[2]


# ---------------------------------------------------------------------------
# 1. models.py: PURL canonicalization, timestamp normalization, determinism
# ---------------------------------------------------------------------------


def test_models_purl_canonicalization_and_parse() -> None:
    # Scoped npm encodes leading '@' as %40 while keeping '/'
    scoped = make_purl("npm", "@babel/core", "7.26.0")
    assert scoped == "pkg:npm/%40babel/core@7.26.0"
    assert parse_purl(scoped) == ("npm", "@babel/core", "7.26.0")

    # Unscoped npm
    unscoped = make_purl("npm", "typescript", "5.8.3")
    assert unscoped == "pkg:npm/typescript@5.8.3"
    assert parse_purl(unscoped) == ("npm", "typescript", "5.8.3")

    # PEP 503 PyPI normalization
    pypi = make_purl("pypi", "Ruamel.YAML_Extra", "0.18.10")
    assert pypi == "pkg:pypi/ruamel-yaml-extra@0.18.10"
    assert parse_purl(pypi) == ("pypi", "ruamel-yaml-extra", "0.18.10")

    # Cargo preserves literal hyphens and underscores
    cargo_u = make_purl("cargo", "oxc_parser", "0.70.0")
    cargo_h = make_purl("cargo", "aho-corasick", "1.1.5")
    assert cargo_u == "pkg:cargo/oxc_parser@0.70.0"
    assert cargo_h == "pkg:cargo/aho-corasick@1.1.5"
    assert parse_purl(cargo_u) == ("cargo", "oxc_parser", "0.70.0")
    assert parse_purl(cargo_h) == ("cargo", "aho-corasick", "1.1.5")

    # Missing version defaults to 'local'
    assert make_purl("pypi", "my_app", None) == "pkg:pypi/my-app@local"
    assert make_purl("npm", "pkg", "") == "pkg:npm/pkg@local"

    with pytest.raises(ValueError, match="missing 'pkg:'"):
        parse_purl("npm/foo@1.0.0")
    with pytest.raises(ValueError, match="Unsupported PURL ecosystem"):
        parse_purl("pkg:maven/foo@1.0.0")


def test_models_normalize_iso_microseconds() -> None:
    # Nanoseconds truncated to exact 6-digit microseconds
    assert (
        normalize_iso_microseconds("2026-11-11T08:45:02.466292789Z")
        == "2026-11-11T08:45:02.466292Z"
    )
    # Milliseconds padded to 6 digits
    assert normalize_iso_microseconds("2026-06-27T02:19:49.83Z") == "2026-06-27T02:19:49.830000Z"
    # Whole seconds padded to 6 digits
    assert normalize_iso_microseconds("2026-01-19T14:22:00Z") == "2026-01-19T14:22:00.000000Z"
    # Non-UTC offset converted to UTC
    assert normalize_iso_microseconds("2026-01-19T16:22:00+02:00") == "2026-01-19T14:22:00.000000Z"
    assert normalize_iso_microseconds(None) is None
    assert normalize_iso_microseconds("   ") is None


def test_models_deps_graph_to_dict_deterministic() -> None:
    n_b = DepNode(purl="pkg:npm/b@1.0.0", ecosystem="npm", name="b", version="1.0.0")
    n_a = DepNode(purl="pkg:npm/a@1.0.0", ecosystem="npm", name="a", version="1.0.0", is_root=True)
    e1 = DepEdge(source="pkg:npm/a@1.0.0", target="pkg:npm/b@1.0.0", scope="runtime")
    e2 = DepEdge(source="pkg:npm/a@1.0.0", target="pkg:npm/b@1.0.0", scope="dev")
    adv1 = Advisory(id="GHSA-0001", severity="HIGH")
    adv2 = Advisory(id="GHSA-0002", severity="LOW")

    g1 = DepsGraph(
        generated_at="2026-12-31T00:00:00Z",
        ecosystems=["pypi", "npm"],
        lockfiles=["b.lock", "a.lock"],
        roots=["pkg:npm/b@1.0.0", "pkg:npm/a@1.0.0"],
        nodes={n_b.purl: n_b, n_a.purl: n_a},
        edges=[e1, e2],
        advisories={"GHSA-0002": adv2, "GHSA-0001": adv1},
    )
    g2 = DepsGraph(
        generated_at="2026-12-31T00:00:00Z",
        ecosystems=["npm", "pypi"],
        lockfiles=["a.lock", "b.lock"],
        roots=["pkg:npm/a@1.0.0", "pkg:npm/b@1.0.0"],
        nodes={n_a.purl: n_a, n_b.purl: n_b},
        edges=[e2, e1],
        advisories={"GHSA-0001": adv1, "GHSA-0002": adv2},
    )
    d1 = g1.to_dict()
    d2 = g2.to_dict()
    assert d1["schema"] == SCHEMA_VERSION
    assert json.dumps(d1) == json.dumps(d2)
    assert list(d1["nodes"].keys()) == ["pkg:npm/a@1.0.0", "pkg:npm/b@1.0.0"]
    assert list(d1["advisories"].keys()) == ["GHSA-0001", "GHSA-0002"]


# ---------------------------------------------------------------------------
# 2. yaml_subset.py
# ---------------------------------------------------------------------------


def test_yaml_subset_multi_doc_and_nested_peer_parens() -> None:
    text = """\
# pnpm v10 multi-document lockfile
lockfileVersion: '10.0'
configDependencies:
  my-config: 1.0.0
---
lockfileVersion: '10.0'
settings:
  autoInstallPeers: true
  count: 42
  ratio: 3.14
  emptyVal: null
  tildeVal: ~
  semverStayStr: 1.2.3
  leadingZero: 007

importers:
  .:
    dependencies:
      '@scope/ui':
        specifier: ^1.0.0
        version: 1.0.0(react@19.0.0(scheduler@0.25.0))(react-dom@19.0.0)

packages:
  '@scope/ui@1.0.0':
    resolution: {integrity: sha512-abc==, tarball: 'https://registry.example.com:8443/ui.tgz'}
    os: [darwin, linux]
    deprecated: |-
      Please upgrade to v2 # not a comment
      See docs for migration.
    notes: >-
      First line
      second line

      new paragraph
"""
    docs = parse_yaml_documents(text)
    assert len(docs) == 2
    assert docs[0]["configDependencies"] == {"my-config": "1.0.0"}
    main = docs[1]
    assert main["lockfileVersion"] == "10.0"
    assert main["settings"] == {
        "autoInstallPeers": True,
        "count": 42,
        "ratio": 3.14,
        "emptyVal": None,
        "tildeVal": None,
        "semverStayStr": "1.2.3",
        "leadingZero": "007",
    }
    assert (
        main["importers"]["."]["dependencies"]["@scope/ui"]["version"]
        == "1.0.0(react@19.0.0(scheduler@0.25.0))(react-dom@19.0.0)"
    )
    pkg = main["packages"]["@scope/ui@1.0.0"]
    assert pkg["resolution"] == {
        "integrity": "sha512-abc==",
        "tarball": "https://registry.example.com:8443/ui.tgz",
    }
    assert pkg["os"] == ["darwin", "linux"]
    assert pkg["deprecated"] == "Please upgrade to v2 # not a comment\nSee docs for migration."
    assert pkg["notes"] == "First line second line\nnew paragraph"


def test_yaml_subset_compact_seq_multiline_flow_and_quoted_keys() -> None:
    text = """\
'quoted:key': "hello\\nworld"
'it''s': [
  'a,b',
  {nested: true, arr: [1, 2]}
]
items:
- name: alpha
  enabled: false
- name: beta
  enabled: true
"""
    doc = parse_yaml_mapping(text)
    assert doc["quoted:key"] == "hello\nworld"
    assert doc["it's"] == ["a,b", {"nested": True, "arr": [1, 2]}]
    assert doc["items"] == [
        {"name": "alpha", "enabled": False},
        {"name": "beta", "enabled": True},
    ]

    with pytest.raises(ValueError, match="Expected top-level YAML mapping"):
        parse_yaml_mapping("- one\n- two\n")


def test_yaml_subset_block_chomping_and_wrapped_quotes() -> None:
    text = """\
clip_lit: |
  line one
  line two
keep_lit: |+
  alpha

clip_fold: >
  hello
  world
wrapped_dq: "part one
  part two"
wrapped_sq: 'single one
  single two'
"""
    doc = parse_yaml_mapping(text)
    assert doc["clip_lit"] == "line one\nline two\n"
    assert doc["keep_lit"] == "alpha\n\n"
    assert doc["clip_fold"] == "hello world\n"
    assert doc["wrapped_dq"] == "part one part two"
    assert doc["wrapped_sq"] == "single one single two"


# ---------------------------------------------------------------------------
# 3. parsers_rust.py (mocked cargo metadata + Cargo.lock fallback)
# ---------------------------------------------------------------------------


def test_parse_cargo_metadata_json_full_features(tmp_path: Path) -> None:
    lock_path = tmp_path / "Cargo.lock"
    lock_path.write_text("version = 4\n", encoding="utf-8")

    ws_id = "path+file:///repo/crates/app#app@0.2.0"
    syn2_id = "registry+https://github.com/rust-lang/crates.io-index#syn@2.0.119"
    syn3_id = "registry+https://github.com/rust-lang/crates.io-index#syn@3.0.3"
    macro_id = "registry+https://github.com/rust-lang/crates.io-index#my-derive@1.0.0"
    cc_id = "registry+https://github.com/rust-lang/crates.io-index#cc@1.2.0"
    errno_id = "registry+https://github.com/rust-lang/crates.io-index#errno@0.3.14"
    tmp_id = "registry+https://github.com/rust-lang/crates.io-index#tempfile@3.20.0"

    meta: dict[str, Any] = {
        "workspace_members": [ws_id],
        "packages": [
            {
                "id": ws_id,
                "name": "app",
                "version": "0.2.0",
                "source": None,
                "license": "MIT",
                "repository": "https://github.com/example/app",
                "description": "Demo workspace app",
                "rust_version": "1.85",
                "targets": [{"kind": ["bin"], "name": "app"}],
                "dependencies": [
                    {"name": "my-derive", "req": "^1.0", "kind": None, "optional": False},
                    {"name": "syn", "req": "^2.0", "kind": None, "optional": False},
                    {
                        "name": "errno",
                        "rename": "libc_errno",
                        "req": "^0.3",
                        "kind": None,
                        "optional": False,
                        "target": "cfg(unix)",
                    },
                    {"name": "cc", "req": "^1.0", "kind": "build", "optional": False},
                    {"name": "tempfile", "req": "^3.0", "kind": "dev", "optional": False},
                ],
            },
            {
                "id": macro_id,
                "name": "my-derive",
                "version": "1.0.0",
                "source": "registry+https://github.com/rust-lang/crates.io-index",
                "license": "Apache-2.0 OR MIT",
                "targets": [{"kind": ["proc-macro"], "name": "my_derive"}],
                "dependencies": [
                    {"name": "syn", "req": "^3.0", "kind": None, "optional": False},
                ],
            },
            {
                "id": syn2_id,
                "name": "syn",
                "version": "2.0.119",
                "source": "registry+https://github.com/rust-lang/crates.io-index",
                "license": "MIT OR Apache-2.0",
                "targets": [{"kind": ["lib"], "name": "syn"}],
                "dependencies": [],
            },
            {
                "id": syn3_id,
                "name": "syn",
                "version": "3.0.3",
                "source": "registry+https://github.com/rust-lang/crates.io-index",
                "license": "MIT OR Apache-2.0",
                "targets": [{"kind": ["lib"], "name": "syn"}],
                "dependencies": [],
            },
            {
                "id": cc_id,
                "name": "cc",
                "version": "1.2.0",
                "source": "registry+https://github.com/rust-lang/crates.io-index",
                "license": "MIT OR Apache-2.0",
                "targets": [
                    {"kind": ["lib"], "name": "cc"},
                    {"kind": ["custom-build"], "name": "build-script-build"},
                ],
                "dependencies": [],
            },
            {
                "id": errno_id,
                "name": "errno",
                "version": "0.3.14",
                "source": "registry+https://github.com/rust-lang/crates.io-index",
                "license": "MIT OR Apache-2.0",
                "targets": [{"kind": ["lib"], "name": "errno"}],
                "dependencies": [],
            },
            {
                "id": tmp_id,
                "name": "tempfile",
                "version": "3.20.0",
                "source": "registry+https://github.com/rust-lang/crates.io-index",
                "license": "MIT OR Apache-2.0",
                "targets": [{"kind": ["lib"], "name": "tempfile"}],
                "dependencies": [],
            },
        ],
        "resolve": {
            "nodes": [
                {
                    "id": ws_id,
                    "deps": [
                        {
                            "name": "my_derive",
                            "pkg": macro_id,
                            "dep_kinds": [{"kind": None, "target": None}],
                        },
                        {
                            "name": "syn",
                            "pkg": syn2_id,
                            "dep_kinds": [{"kind": None, "target": None}],
                        },
                        {
                            "name": "libc_errno",
                            "pkg": errno_id,
                            "dep_kinds": [
                                {"kind": None, "target": "cfg(unix)"},
                                # Duplicate dep_kind entry should be deduplicated
                                {"kind": None, "target": "cfg(unix)"},
                            ],
                        },
                        {
                            "name": "cc",
                            "pkg": cc_id,
                            "dep_kinds": [{"kind": "build", "target": None}],
                        },
                        {
                            "name": "tempfile",
                            "pkg": tmp_id,
                            "dep_kinds": [{"kind": "dev", "target": None}],
                        },
                    ],
                },
                {
                    "id": macro_id,
                    "deps": [
                        {
                            "name": "syn",
                            "pkg": syn3_id,
                            "dep_kinds": [{"kind": None, "target": None}],
                        }
                    ],
                },
                {"id": syn2_id, "deps": []},
                {"id": syn3_id, "deps": []},
                {"id": cc_id, "deps": []},
                {"id": errno_id, "deps": []},
                {"id": tmp_id, "deps": []},
            ]
        },
    }

    roots, nodes, edges, warnings = parse_cargo_workspace(
        lock_path, repo_root=tmp_path, metadata_json=meta
    )
    assert warnings == []
    assert roots == ["pkg:cargo/app@0.2.0"]
    assert len(nodes) == 7
    assert "pkg:cargo/syn@2.0.119" in nodes
    assert "pkg:cargo/syn@3.0.3" in nodes

    app_node = nodes["pkg:cargo/app@0.2.0"]
    assert app_node.is_root is True
    assert app_node.is_workspace is True
    assert app_node.rust_version == "1.85"
    assert app_node.description == "Demo workspace app"
    assert app_node.source_repo == "https://github.com/example/app"
    assert app_node.licenses == ["MIT"]

    assert nodes["pkg:cargo/my-derive@1.0.0"].proc_macro is True
    assert nodes["pkg:cargo/cc@1.2.0"].custom_build is True

    # Deduplicated edge count: 5 from app + 1 from my-derive = 6
    assert len(edges) == 6
    by_tgt = {(e.source, e.target): e for e in edges}
    errno_edge = by_tgt[("pkg:cargo/app@0.2.0", "pkg:cargo/errno@0.3.14")]
    assert errno_edge.scope == "runtime"
    assert errno_edge.condition == "cfg(unix)"
    assert errno_edge.renamed_as == "libc_errno"
    assert errno_edge.requirement == "^0.3"

    assert by_tgt[("pkg:cargo/app@0.2.0", "pkg:cargo/cc@1.2.0")].scope == "build"
    assert by_tgt[("pkg:cargo/app@0.2.0", "pkg:cargo/tempfile@3.20.0")].scope == "dev"


def test_parse_cargo_lock_v4_fallback_and_subprocess_failure(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    (tmp_path / "Cargo.toml").write_text(
        """\
[workspace]
members = ["crates/*"]

[workspace.package]
license = "Apache-2.0"
repository = "https://github.com/example/ws"
rust-version = "1.84"

[workspace.dependencies]
serde = "1.0"
""",
        encoding="utf-8",
    )
    crate_dir = tmp_path / "crates" / "core"
    crate_dir.mkdir(parents=True)
    (crate_dir / "Cargo.toml").write_text(
        """\
[package]
name = "demo-core"
version = "0.1.0"
license.workspace = true
repository.workspace = true
rust-version.workspace = true

[dependencies]
serde = { workspace = true }
watch_dep = { package = "notify", version = "^8.0", optional = true }
syn = "2"

[dev-dependencies]
tempfile = "3.20"

[build-dependencies]
cc = "1.2"

[target.'cfg(unix)'.dependencies]
libc = "0.2"
""",
        encoding="utf-8",
    )
    lock_path = tmp_path / "Cargo.lock"
    lock_path.write_text(
        """\
version = 4

[[package]]
name = "demo-core"
version = "0.1.0"
dependencies = [
 "cc",
 "libc",
 "notify",
 "serde",
 "syn 2.0.119",
 "tempfile",
]

[[package]]
name = "serde"
version = "1.0.219"
source = "registry+https://github.com/rust-lang/crates.io-index"
dependencies = [
 "syn 3.0.3",
]

[[package]]
name = "notify"
version = "8.2.0"
source = "registry+https://github.com/rust-lang/crates.io-index"

[[package]]
name = "syn"
version = "2.0.119"
source = "registry+https://github.com/rust-lang/crates.io-index"

[[package]]
name = "syn"
version = "3.0.3"
source = "registry+https://github.com/rust-lang/crates.io-index"

[[package]]
name = "cc"
version = "1.2.0"
source = "registry+https://github.com/rust-lang/crates.io-index"

[[package]]
name = "tempfile"
version = "3.20.0"
source = "registry+https://github.com/rust-lang/crates.io-index"

[[package]]
name = "libc"
version = "0.2.170"
source = "registry+https://github.com/rust-lang/crates.io-index"
""",
        encoding="utf-8",
    )

    # Simulate cold $CARGO_HOME causing `cargo metadata --locked --offline` to exit 101
    def fake_run(*_args: Any, **_kwargs: Any) -> subprocess.CompletedProcess[str]:
        return subprocess.CompletedProcess(
            args=["cargo"], returncode=101, stdout="", stderr="error: no matching package in cache"
        )

    def fake_which(_cmd: str) -> str:
        return "/usr/bin/cargo"

    monkeypatch.setattr("vizz.deps.parsers_rust.shutil.which", fake_which)
    monkeypatch.setattr("vizz.deps.parsers_rust.subprocess.run", fake_run)

    roots, nodes, edges, warnings = parse_cargo_workspace(
        lock_path, repo_root=tmp_path, use_cargo_metadata=True
    )
    assert len(warnings) == 1
    assert "exited 101" in warnings[0]
    assert "fallback mode" in warnings[0]

    assert roots == ["pkg:cargo/demo-core@0.1.0"]
    core = nodes["pkg:cargo/demo-core@0.1.0"]
    assert core.licenses == ["Apache-2.0"]
    assert core.rust_version == "1.84"
    assert core.source_repo == "https://github.com/example/ws"

    edge_map = {(e.source, e.target): e for e in edges}
    assert edge_map[("pkg:cargo/demo-core@0.1.0", "pkg:cargo/serde@1.0.219")].scope == "runtime"
    assert edge_map[("pkg:cargo/demo-core@0.1.0", "pkg:cargo/serde@1.0.219")].requirement == "1.0"
    opt_e = edge_map[("pkg:cargo/demo-core@0.1.0", "pkg:cargo/notify@8.2.0")]
    assert opt_e.scope == "optional"
    assert opt_e.renamed_as == "watch_dep"
    assert edge_map[("pkg:cargo/demo-core@0.1.0", "pkg:cargo/cc@1.2.0")].scope == "build"
    assert edge_map[("pkg:cargo/demo-core@0.1.0", "pkg:cargo/tempfile@3.20.0")].scope == "dev"
    unix_e = edge_map[("pkg:cargo/demo-core@0.1.0", "pkg:cargo/libc@0.2.170")]
    assert unix_e.scope == "runtime"
    assert unix_e.condition == "cfg(unix)"
    # Multi-version syn resolved accurately per caller
    assert ("pkg:cargo/demo-core@0.1.0", "pkg:cargo/syn@2.0.119") in edge_map
    assert ("pkg:cargo/serde@1.0.219", "pkg:cargo/syn@3.0.3") in edge_map


def test_parse_cargo_lock_v1_root_and_disabled_metadata(tmp_path: Path) -> None:
    lock_path = tmp_path / "Cargo.lock"
    lock_path.write_text(
        """\
[root]
name = "legacy-bin"
version = "0.1.0"
dependencies = [
 "memchr 2.7.4 (registry+https://github.com/rust-lang/crates.io-index)",
]

[[package]]
name = "memchr"
version = "2.7.4"
source = "registry+https://github.com/rust-lang/crates.io-index"
""",
        encoding="utf-8",
    )
    roots, nodes, edges, warnings = parse_cargo_workspace(
        lock_path, repo_root=tmp_path, use_cargo_metadata=False
    )
    assert len(warnings) == 1
    assert "disabled" in warnings[0]
    assert roots == ["pkg:cargo/legacy-bin@0.1.0"]
    assert "pkg:cargo/memchr@2.7.4" in nodes
    assert len(edges) == 1
    assert edges[0].source == "pkg:cargo/legacy-bin@0.1.0"
    assert edges[0].target == "pkg:cargo/memchr@2.7.4"


# ---------------------------------------------------------------------------
# 4. parsers_python.py (uv.lock v1 rev 5)
# ---------------------------------------------------------------------------


def test_parse_uv_lock_dynamic_root_scopes_markers_wheels_and_fork(tmp_path: Path) -> None:
    (tmp_path / "pyproject.toml").write_text(
        """\
[project]
name = "My_App"
dynamic = ["version"]
description = "Dynamic version editable app"
requires-python = ">=3.12"
license = "MIT"
dependencies = ["Ruamel.YAML>=0.18", "native-lib>=1.0"]

[project.optional-dependencies]
pdf = ["pdf-tool>=2.0"]

[dependency-groups]
dev = ["pytest>=9.0"]
build = ["hatchling>=1.25"]
""",
        encoding="utf-8",
    )
    lock_path = tmp_path / "uv.lock"
    lock_path.write_text(
        """\
version = 1
revision = 5
requires-python = ">=3.12"

[[package]]
name = "my-app"
source = { editable = "." }
dependencies = [
    { name = "native-lib" },
    { name = "numpy", version = "1.26.4", marker = "python_full_version < '3.12'" },
    { name = "numpy", version = "2.1.0", marker = "python_full_version >= '3.12'" },
    { name = "ruamel-yaml" },
]

[package.optional-dependencies]
pdf = [
    { name = "pdf-tool" },
]

[package.dev-dependencies]
dev = [
    { name = "pytest" },
]
build = [
    { name = "hatchling" },
]

[[package]]
name = "ruamel-yaml"
version = "0.18.10"
source = { registry = "https://pypi.org/simple" }
wheels = [
    { url = "https://files.pythonhosted.org/ruamel_yaml-0.18.10-py3-none-any.whl", size = 123456, upload-time = "2026-05-01T10:00:00.123456789Z" },
]

[[package]]
name = "native-lib"
version = "1.5.0"
source = { registry = "https://pypi.org/simple" }
sdist = { url = "https://files.pythonhosted.org/native_lib-1.5.0.tar.gz", size = 900000, upload-time = "2026-05-02T00:00:00Z" }
wheels = [
    { url = "https://files.pythonhosted.org/native_lib-1.5.0-cp312-abi3-macosx_11_0_arm64.whl", size = 2000000, upload-time = "2026-05-02T00:00:00Z" },
    { url = "https://files.pythonhosted.org/native_lib-1.5.0-cp312-abi3-manylinux_2_17_x86_64.whl", size = 3000000, upload-time = "2026-05-02T00:00:00Z" },
    { url = "https://files.pythonhosted.org/native_lib-1.5.0-cp313-cp313t-macosx_11_0_arm64.whl", size = 2500000, upload-time = "2026-05-02T00:00:00Z" },
    { url = "https://files.pythonhosted.org/native_lib-1.5.0-cp312-abi3-win_amd64.whl", size = 4000000, upload-time = "2026-05-02T00:00:00Z" },
]

[[package]]
name = "numpy"
version = "1.26.4"
source = { registry = "https://pypi.org/simple" }
resolution-markers = ["sys_platform == 'win32'"]
sdist = { url = "https://files.pythonhosted.org/numpy-1.26.4.tar.gz", size = 5000000, upload-time = "2025-01-01T00:00:00Z" }

[[package]]
name = "numpy"
version = "2.1.0"
source = { registry = "https://pypi.org/simple" }
resolution-markers = ["sys_platform != 'win32'"]
wheels = [
    { url = "https://files.pythonhosted.org/numpy-2.1.0-cp312-cp312-macosx_11_0_arm64.whl", size = 6000000, upload-time = "2026-04-01T00:00:00Z" },
]

[[package]]
name = "pdf-tool"
version = "2.0.1"
source = { registry = "https://pypi.org/simple" }
sdist = { url = "https://files.pythonhosted.org/pdf_tool-2.0.1.tar.gz", size = 45000, upload-time = "2026-03-01T00:00:00Z" }

[[package]]
name = "pytest"
version = "9.1.1"
source = { registry = "https://pypi.org/simple" }
dependencies = [
    { name = "colorama", marker = "sys_platform == 'win32'" },
]
wheels = [
    { url = "https://files.pythonhosted.org/pytest-9.1.1-py3-none-any.whl", size = 380000, upload-time = "2026-06-19T10:58:31Z" },
]

[[package]]
name = "colorama"
version = "0.4.6"
source = { registry = "https://pypi.org/simple" }
wheels = [
    { url = "https://files.pythonhosted.org/colorama-0.4.6-py2.py3-none-any.whl", size = 25000, upload-time = "2022-10-25T02:36:20Z" },
]

[[package]]
name = "hatchling"
version = "1.33.0"
source = { registry = "https://pypi.org/simple" }
wheels = [
    { url = "https://files.pythonhosted.org/hatchling-1.33.0-py3-none-any.whl", size = 78000, upload-time = "2026-10-28T02:27:29Z" },
]
""",
        encoding="utf-8",
    )

    roots, nodes, edges, warnings = parse_uv_lock(
        lock_path, repo_root=tmp_path, target_platform="macosx_arm64"
    )
    assert warnings == []
    # Dynamic root without `version` defaults to 'local'
    assert roots == ["pkg:pypi/my-app@local"]
    root_node = nodes["pkg:pypi/my-app@local"]
    assert root_node.is_root is True
    assert root_node.description == "Dynamic version editable app"
    assert root_node.licenses == ["MIT"]

    # Single target-platform wheel selected (never summed across all 4 wheels!)
    native = nodes["pkg:pypi/native-lib@1.5.0"]
    assert native.artifact_bytes == 2_000_000
    assert native.active_platform_bytes == 2_000_000
    assert native.wheel_url is not None and "macosx_11_0_arm64.whl" in native.wheel_url

    # Re-parse targeting Linux x86_64 picks the manylinux wheel instead
    _, nodes_linux, _, _ = parse_uv_lock(
        lock_path, repo_root=tmp_path, target_platform="manylinux_x86_64"
    )
    assert nodes_linux["pkg:pypi/native-lib@1.5.0"].artifact_bytes == 3_000_000

    # Pure wheel & sdist fallback & microsecond upload-time normalization
    ruamel = nodes["pkg:pypi/ruamel-yaml@0.18.10"]
    assert ruamel.published_at == "2026-05-01T10:00:00.123456Z"
    assert ruamel.artifact_bytes == 123_456
    assert nodes["pkg:pypi/pdf-tool@2.0.1"].artifact_bytes == 45_000

    # Multi-version universal fork resolution-markers
    assert nodes["pkg:pypi/numpy@1.26.4"].active_platform is False
    assert nodes["pkg:pypi/numpy@1.26.4"].active_platform_bytes == 0
    assert nodes["pkg:pypi/numpy@2.1.0"].active_platform is True
    assert nodes["pkg:pypi/numpy@2.1.0"].active_platform_bytes == 6_000_000

    # Exact 3-way scope separation + PEP 508 markers
    edge_by_pair = {(e.source, e.target): e for e in edges}
    assert (
        edge_by_pair[("pkg:pypi/my-app@local", "pkg:pypi/ruamel-yaml@0.18.10")].scope == "runtime"
    )
    pdf_edge = edge_by_pair[("pkg:pypi/my-app@local", "pkg:pypi/pdf-tool@2.0.1")]
    assert pdf_edge.scope == "optional"
    assert pdf_edge.extra == "pdf"
    assert edge_by_pair[("pkg:pypi/my-app@local", "pkg:pypi/pytest@9.1.1")].scope == "dev"
    assert edge_by_pair[("pkg:pypi/my-app@local", "pkg:pypi/hatchling@1.33.0")].scope == "build"
    assert (
        edge_by_pair[("pkg:pypi/pytest@9.1.1", "pkg:pypi/colorama@0.4.6")].condition
        == "sys_platform == 'win32'"
    )
    assert (
        edge_by_pair[("pkg:pypi/my-app@local", "pkg:pypi/numpy@2.1.0")].condition
        == "python_full_version >= '3.12'"
    )


# ---------------------------------------------------------------------------
# 5. parsers_node.py (pnpm v6/v9/v10 multi-doc + package-lock v3)
# ---------------------------------------------------------------------------


def test_pnpm_key_and_alias_helpers() -> None:
    assert split_pnpm_snapshot_key("/@eslint/js@9.39.4") == ("@eslint/js", "9.39.4", "")
    assert split_pnpm_snapshot_key(
        "typescript-eslint@8.58.0(eslint@9.39.4(jiti@2.6.1))(typescript@5.9.3)"
    ) == (
        "typescript-eslint",
        "8.58.0",
        "(eslint@9.39.4(jiti@2.6.1))(typescript@5.9.3)",
    )
    assert resolve_pnpm_dep_target("my-alias", "npm:@scope/real@1.2.3(react@19.0.0)") == (
        "@scope/real@1.2.3(react@19.0.0)",
        "registry_alias",
        "my-alias",
    )
    assert resolve_pnpm_dep_target("ws-pkg", "link:packages/shared") == (
        "packages/shared",
        "workspace_link",
        None,
    )


def test_parse_pnpm_lock_v6(tmp_path: Path) -> None:
    (tmp_path / "package.json").write_text(
        json.dumps({"name": "legacy-app", "version": "1.0.0"}), encoding="utf-8"
    )
    lock_path = tmp_path / "pnpm-lock.yaml"
    lock_path.write_text(
        """\
lockfileVersion: '6.0'

dependencies:
  express:
    specifier: ^4.18.0
    version: 4.18.2

devDependencies:
  vitest:
    specifier: ^1.0.0
    version: 1.2.0

packages:
  /express@4.18.2:
    resolution: {integrity: sha512-aaa==}
    dependencies:
      debug: 2.6.9
    dev: false
  /debug@2.6.9:
    resolution: {integrity: sha512-bbb==}
    deprecated: 'Use debug 4.x'
    dev: false
  /vitest@1.2.0:
    resolution: {integrity: sha512-ccc==}
    dev: true
""",
        encoding="utf-8",
    )

    roots, nodes, edges, warnings = parse_pnpm_lock(lock_path, repo_root=tmp_path)
    assert warnings == []
    assert roots == ["pkg:npm/legacy-app@1.0.0"]
    assert "pkg:npm/express@4.18.2" in nodes
    assert nodes["pkg:npm/debug@2.6.9"].deprecated is True
    assert nodes["pkg:npm/debug@2.6.9"].deprecated_reason == "Use debug 4.x"

    edge_map = {(e.source, e.target): e for e in edges}
    assert edge_map[("pkg:npm/legacy-app@1.0.0", "pkg:npm/express@4.18.2")].scope == "runtime"
    assert edge_map[("pkg:npm/legacy-app@1.0.0", "pkg:npm/vitest@1.2.0")].scope == "dev"
    assert edge_map[("pkg:npm/express@4.18.2", "pkg:npm/debug@2.6.9")].scope == "runtime"


def test_parse_pnpm_lock_v10_multidoc_peers_aliases_links_and_platform(tmp_path: Path) -> None:
    (tmp_path / "package.json").write_text(
        json.dumps({"name": "@acme/root", "version": "0.1.0"}), encoding="utf-8"
    )
    shared_dir = tmp_path / "packages" / "shared"
    shared_dir.mkdir(parents=True)
    (shared_dir / "package.json").write_text(
        json.dumps({"name": "@acme/shared", "version": "0.1.0"}), encoding="utf-8"
    )

    lock_path = tmp_path / "pnpm-lock.yaml"
    lock_path.write_text(
        """\
lockfileVersion: '10.0'
configDependencies:
  pnpm-plugin-foo: 1.0.0
---
lockfileVersion: '10.0'

importers:
  .:
    dependencies:
      '@acme/shared':
        specifier: workspace:*
        version: link:packages/shared
      my-helm:
        specifier: npm:@scope/helm@^1.3.0
        version: npm:@scope/helm@1.3.0(react@19.0.0(scheduler@0.25.0))
      react:
        specifier: ^19.0.0
        version: 19.0.0(scheduler@0.25.0)
    optionalDependencies:
      '@esbuild/linux-x64':
        specifier: 0.25.0
        version: 0.25.0
  packages/shared:
    dependencies:
      '@scope/helm':
        specifier: ^1.3.0
        version: 1.3.0(react@18.3.1)

packages:
  '@scope/helm@1.3.0':
    resolution: {integrity: sha512-h==}
    peerDependencies:
      react: '>=18'
  react@19.0.0:
    resolution: {integrity: sha512-r19==}
  react@18.3.1:
    resolution: {integrity: sha512-r18==}
  scheduler@0.25.0:
    resolution: {integrity: sha512-s==}
  '@esbuild/linux-x64@0.25.0':
    resolution: {integrity: sha512-es==}
    os: [linux]
    cpu: [x64]

snapshots:
  '@scope/helm@1.3.0(react@19.0.0(scheduler@0.25.0))':
    dependencies:
      react: 19.0.0(scheduler@0.25.0)
  '@scope/helm@1.3.0(react@18.3.1)':
    dependencies:
      react: 18.3.1
  react@19.0.0(scheduler@0.25.0):
    dependencies:
      scheduler: 0.25.0
  react@18.3.1: {}
  scheduler@0.25.0: {}
  '@esbuild/linux-x64@0.25.0':
    optional: true
""",
        encoding="utf-8",
    )

    roots, nodes, edges, warnings = parse_pnpm_lock(
        lock_path, repo_root=tmp_path, target_platform="darwin-arm64"
    )
    assert warnings == []
    assert roots == ["pkg:npm/%40acme/root@0.1.0", "pkg:npm/%40acme/shared@0.1.0"]

    # Peer split counted on @scope/helm@1.3.0 (two distinct peer suffixes)
    helm = nodes["pkg:npm/%40scope/helm@1.3.0"]
    assert helm.peer_variants == 2

    # Non-host optional binary marked inactive on darwin-arm64
    esb = nodes["pkg:npm/%40esbuild/linux-x64@0.25.0"]
    assert esb.active_platform is False
    assert esb.os_filter == ["linux"]
    assert esb.cpu_filter == ["x64"]

    # Workspace link dereferenced, alias renamed_as preserved, peer edge classified
    edge_map = {(e.source, e.target): e for e in edges}
    assert (
        edge_map[("pkg:npm/%40acme/root@0.1.0", "pkg:npm/%40acme/shared@0.1.0")].scope == "runtime"
    )
    alias_edge = edge_map[("pkg:npm/%40acme/root@0.1.0", "pkg:npm/%40scope/helm@1.3.0")]
    assert alias_edge.renamed_as == "my-helm"
    assert edge_map[("pkg:npm/%40scope/helm@1.3.0", "pkg:npm/react@19.0.0")].scope == "peer"
    assert edge_map[("pkg:npm/%40scope/helm@1.3.0", "pkg:npm/react@18.3.1")].scope == "peer"


def test_parse_package_lock_v3_hoisting_aliases_links_and_platform(tmp_path: Path) -> None:
    lock_path = tmp_path / "package-lock.json"
    payload = {
        "name": "demo-npm",
        "version": "1.0.0",
        "lockfileVersion": 3,
        "packages": {
            "": {
                "name": "demo-npm",
                "version": "1.0.0",
                "dependencies": {
                    "app-a": "^1.0.0",
                    "react": "^19.0.0",
                    "my-util": "npm:real-util@^2.0.0",
                    "@ws/sub": "1.0.0",
                },
                "devDependencies": {"esbuild": "^0.25.0"},
            },
            "packages/sub": {
                "name": "@ws/sub",
                "version": "1.0.0",
                "dependencies": {"commander": "^14.0.0"},
            },
            "node_modules/@ws/sub": {
                "resolved": "packages/sub",
                "link": True,
            },
            "node_modules/react": {
                "version": "19.0.0",
                "license": "MIT",
            },
            "node_modules/app-a": {
                "version": "1.0.0",
                "license": "MIT",
                "dependencies": {"commander": "^7.0.0"},
                "peerDependencies": {"react": "^19.0.0"},
            },
            "node_modules/app-a/node_modules/commander": {
                "version": "7.2.0",
                "license": "MIT",
            },
            "node_modules/commander": {
                "version": "14.0.3",
                "license": "MIT",
            },
            "node_modules/my-util": {
                "name": "real-util",
                "version": "2.1.0",
                "license": "ISC",
                "hasInstallScript": True,
                "deprecated": "Use real-util v3",
            },
            "node_modules/esbuild": {
                "version": "0.25.0",
                "license": "MIT",
                "dev": True,
                "optionalDependencies": {
                    "@esbuild/darwin-arm64": "0.25.0",
                    "@esbuild/win32-x64": "0.25.0",
                },
            },
            "node_modules/@esbuild/darwin-arm64": {
                "version": "0.25.0",
                "license": "MIT",
                "os": ["darwin"],
                "cpu": ["arm64"],
                "optional": True,
                "dev": True,
            },
            "node_modules/@esbuild/win32-x64": {
                "version": "0.25.0",
                "license": "MIT",
                "os": ["win32"],
                "cpu": ["x64"],
                "optional": True,
                "dev": True,
            },
            "node_modules/unix-only": {
                "version": "1.0.0",
                "license": "MIT",
                "os": ["!win32"],
                "optional": True,
            },
        },
    }
    lock_path.write_text(json.dumps(payload), encoding="utf-8")

    roots, nodes, edges, warnings = parse_package_lock(
        lock_path, repo_root=tmp_path, target_platform="darwin-arm64"
    )
    assert warnings == []
    assert roots == ["pkg:npm/%40ws/sub@1.0.0", "pkg:npm/demo-npm@1.0.0"]

    # Hoisting resolves nested commander@7.2.0 for app-a and hoisted commander@14.0.3 for @ws/sub
    edge_map = {(e.source, e.target): e for e in edges}
    assert ("pkg:npm/app-a@1.0.0", "pkg:npm/commander@7.2.0") in edge_map
    assert ("pkg:npm/%40ws/sub@1.0.0", "pkg:npm/commander@14.0.3") in edge_map
    assert ("pkg:npm/demo-npm@1.0.0", "pkg:npm/%40ws/sub@1.0.0") in edge_map

    # Alias and metadata flags
    util_edge = edge_map[("pkg:npm/demo-npm@1.0.0", "pkg:npm/real-util@2.1.0")]
    assert util_edge.renamed_as == "my-util"
    assert edge_map[("pkg:npm/app-a@1.0.0", "pkg:npm/react@19.0.0")].scope == "peer"
    util_node = nodes["pkg:npm/real-util@2.1.0"]
    assert util_node.has_install_script is True
    assert util_node.deprecated is True
    assert util_node.licenses == ["ISC"]

    # Active platform filtering on optional binaries (including negated '!win32')
    assert nodes["pkg:npm/%40esbuild/darwin-arm64@0.25.0"].active_platform is True
    assert nodes["pkg:npm/%40esbuild/win32-x64@0.25.0"].active_platform is False
    assert nodes["pkg:npm/unix-only@1.0.0"].active_platform is True

    _, nodes_win, _, _ = parse_package_lock(
        lock_path, repo_root=tmp_path, target_platform="win32-x64"
    )
    assert nodes_win["pkg:npm/unix-only@1.0.0"].active_platform is False
    assert nodes_win["pkg:npm/%40esbuild/win32-x64@0.25.0"].active_platform is True


def test_parse_pnpm_lock_v9_and_package_lock_v2(tmp_path: Path) -> None:
    pnpm_dir = tmp_path / "pnpm_v9"
    pnpm_dir.mkdir()
    (pnpm_dir / "package.json").write_text(
        json.dumps({"name": "v9-app", "version": "2.0.0"}), encoding="utf-8"
    )
    pnpm_lock = pnpm_dir / "pnpm-lock.yaml"
    pnpm_lock.write_text(
        """\
lockfileVersion: '9.0'

importers:
  .:
    dependencies:
      zod:
        specifier: ^3.24.0
        version: 3.24.2

packages:
  zod@3.24.2:
    resolution: {integrity: sha512-z==}

snapshots:
  zod@3.24.2: {}
""",
        encoding="utf-8",
    )
    p_roots, p_nodes, p_edges, p_warn = parse_pnpm_lock(pnpm_lock, repo_root=tmp_path)
    assert p_warn == []
    assert p_roots == ["pkg:npm/v9-app@2.0.0"]
    assert "pkg:npm/zod@3.24.2" in p_nodes
    assert len(p_edges) == 1

    npm_dir = tmp_path / "npm_v2"
    npm_dir.mkdir()
    npm_lock = npm_dir / "package-lock.json"
    npm_lock.write_text(
        json.dumps(
            {
                "name": "v2-app",
                "version": "1.0.0",
                "lockfileVersion": 2,
                "packages": {
                    "": {"name": "v2-app", "version": "1.0.0", "dependencies": {"ms": "^2.1.3"}},
                    "node_modules/ms": {"version": "2.1.3", "license": "MIT"},
                },
                "dependencies": {"ms": {"version": "2.1.3"}},
            }
        ),
        encoding="utf-8",
    )
    n_roots, n_nodes, n_edges, n_warn = parse_package_lock(npm_lock, repo_root=tmp_path)
    assert n_warn == []
    assert n_roots == ["pkg:npm/v2-app@1.0.0"]
    assert n_nodes["pkg:npm/ms@2.1.3"].licenses == ["MIT"]
    assert len(n_edges) == 1


# ---------------------------------------------------------------------------
# 6. analytics.py (dominators, 5 scopes, dups, Tarjan SCC, cool-off, CVEs, discovery)
# ---------------------------------------------------------------------------


def test_analytics_exclusive_subtree_diamond_and_scopes() -> None:
    """Verify exact dominator-based exclusive subtree counts and 5-scope classification.

    Diamond DAG:
      Root --runtime--> A (100 B) --runtime--> X (500 B) --runtime--> Z (200 B)
      Root --runtime--> A         --runtime--> Y (300 B)
      Root --runtime--> A         --optional-> Inactive (9999 B, active_platform=False)
      Root --runtime--> B (400 B) --runtime--> X
      Root --runtime--> A         --build----> BuildTool (150 B) --runtime--> BuildLeaf (50 B)
      Root --dev------> DevTool (600 B) --runtime--> DevLeaf (100 B)
      Root --dev------> DevTool         --runtime--> X  (shared with runtime!)
    """
    nodes = {
        "pkg:cargo/root@0.1.0": DepNode(
            purl="pkg:cargo/root@0.1.0",
            ecosystem="cargo",
            name="root",
            version="0.1.0",
            is_root=True,
            is_workspace=True,
        ),
        "pkg:cargo/a@1.0.0": DepNode(
            purl="pkg:cargo/a@1.0.0",
            ecosystem="cargo",
            name="a",
            version="1.0.0",
            artifact_bytes=100,
            active_platform_bytes=100,
            licenses=["MIT"],
        ),
        "pkg:cargo/b@1.0.0": DepNode(
            purl="pkg:cargo/b@1.0.0",
            ecosystem="cargo",
            name="b",
            version="1.0.0",
            artifact_bytes=400,
            active_platform_bytes=400,
            licenses=["MIT"],
        ),
        "pkg:cargo/x@1.0.0": DepNode(
            purl="pkg:cargo/x@1.0.0",
            ecosystem="cargo",
            name="x",
            version="1.0.0",
            artifact_bytes=500,
            active_platform_bytes=500,
            licenses=["Apache-2.0"],
        ),
        "pkg:cargo/y@1.0.0": DepNode(
            purl="pkg:cargo/y@1.0.0",
            ecosystem="cargo",
            name="y",
            version="1.0.0",
            artifact_bytes=300,
            active_platform_bytes=300,
            licenses=["MIT"],
        ),
        "pkg:cargo/z@1.0.0": DepNode(
            purl="pkg:cargo/z@1.0.0",
            ecosystem="cargo",
            name="z",
            version="1.0.0",
            artifact_bytes=200,
            active_platform_bytes=200,
            licenses=["MIT"],
        ),
        "pkg:cargo/inactive@1.0.0": DepNode(
            purl="pkg:cargo/inactive@1.0.0",
            ecosystem="cargo",
            name="inactive",
            version="1.0.0",
            artifact_bytes=9999,
            active_platform_bytes=0,
            active_platform=False,
        ),
        "pkg:cargo/build-tool@1.0.0": DepNode(
            purl="pkg:cargo/build-tool@1.0.0",
            ecosystem="cargo",
            name="build-tool",
            version="1.0.0",
            artifact_bytes=150,
            active_platform_bytes=150,
            custom_build=True,
        ),
        "pkg:cargo/build-leaf@1.0.0": DepNode(
            purl="pkg:cargo/build-leaf@1.0.0",
            ecosystem="cargo",
            name="build-leaf",
            version="1.0.0",
            artifact_bytes=50,
            active_platform_bytes=50,
        ),
        "pkg:cargo/dev-tool@1.0.0": DepNode(
            purl="pkg:cargo/dev-tool@1.0.0",
            ecosystem="cargo",
            name="dev-tool",
            version="1.0.0",
            artifact_bytes=600,
            active_platform_bytes=600,
        ),
        "pkg:cargo/dev-leaf@1.0.0": DepNode(
            purl="pkg:cargo/dev-leaf@1.0.0",
            ecosystem="cargo",
            name="dev-leaf",
            version="1.0.0",
            artifact_bytes=100,
            active_platform_bytes=100,
        ),
    }
    edges = [
        DepEdge("pkg:cargo/root@0.1.0", "pkg:cargo/a@1.0.0", "runtime"),
        DepEdge("pkg:cargo/root@0.1.0", "pkg:cargo/b@1.0.0", "runtime"),
        DepEdge("pkg:cargo/root@0.1.0", "pkg:cargo/dev-tool@1.0.0", "dev"),
        DepEdge("pkg:cargo/a@1.0.0", "pkg:cargo/x@1.0.0", "runtime"),
        DepEdge("pkg:cargo/a@1.0.0", "pkg:cargo/y@1.0.0", "runtime"),
        DepEdge("pkg:cargo/a@1.0.0", "pkg:cargo/inactive@1.0.0", "optional"),
        DepEdge("pkg:cargo/a@1.0.0", "pkg:cargo/build-tool@1.0.0", "build"),
        DepEdge("pkg:cargo/build-tool@1.0.0", "pkg:cargo/build-leaf@1.0.0", "runtime"),
        DepEdge("pkg:cargo/b@1.0.0", "pkg:cargo/x@1.0.0", "runtime"),
        DepEdge("pkg:cargo/x@1.0.0", "pkg:cargo/z@1.0.0", "runtime"),
        DepEdge("pkg:cargo/dev-tool@1.0.0", "pkg:cargo/dev-leaf@1.0.0", "runtime"),
        DepEdge("pkg:cargo/dev-tool@1.0.0", "pkg:cargo/x@1.0.0", "runtime"),
    ]
    graph = DepsGraph(
        generated_at="2026-12-31T00:00:00Z",
        roots=["pkg:cargo/root@0.1.0"],
        nodes=nodes,
        edges=edges,
    )
    compute_graph_analytics(graph, options=DepsOptions(), now=datetime(2026, 12, 31, tzinfo=UTC))

    # Dominator check: dropping A removes {a, y, inactive, build-tool, build-leaf} = 5 nodes
    # Active bytes removed: 100 + 300 + 0 + 150 + 50 = 600 B (NOT x/z since B reaches x!)
    assert nodes["pkg:cargo/a@1.0.0"].exclusive_subtree_nodes == 5
    assert nodes["pkg:cargo/a@1.0.0"].exclusive_subtree_bytes == 600
    # Dropping B removes only {b} = 1 node, 400 B
    assert nodes["pkg:cargo/b@1.0.0"].exclusive_subtree_nodes == 1
    assert nodes["pkg:cargo/b@1.0.0"].exclusive_subtree_bytes == 400
    # Dropping X removes {x, z} = 2 nodes, 700 B
    assert nodes["pkg:cargo/x@1.0.0"].exclusive_subtree_nodes == 2
    assert nodes["pkg:cargo/x@1.0.0"].exclusive_subtree_bytes == 700
    # Dropping dev-tool removes {dev-tool, dev-leaf} = 2 nodes, 700 B
    assert nodes["pkg:cargo/dev-tool@1.0.0"].exclusive_subtree_nodes == 2
    assert nodes["pkg:cargo/dev-tool@1.0.0"].exclusive_subtree_bytes == 700
    assert nodes["pkg:cargo/root@0.1.0"].exclusive_subtree_nodes == 0

    # Exact depth & degrees
    assert nodes["pkg:cargo/root@0.1.0"].depth == 0
    assert nodes["pkg:cargo/a@1.0.0"].depth == 1
    assert nodes["pkg:cargo/x@1.0.0"].depth == 2
    assert nodes["pkg:cargo/x@1.0.0"].in_degree == 3
    assert nodes["pkg:cargo/z@1.0.0"].depth == 3

    # Exact 5-scope classification
    assert nodes["pkg:cargo/x@1.0.0"].runtime_reachable is True
    assert nodes["pkg:cargo/x@1.0.0"].scopes == ["runtime", "dev"]
    assert nodes["pkg:cargo/build-tool@1.0.0"].runtime_reachable is False
    assert nodes["pkg:cargo/build-tool@1.0.0"].scopes == ["build"]
    assert nodes["pkg:cargo/build-leaf@1.0.0"].runtime_reachable is False
    assert nodes["pkg:cargo/build-leaf@1.0.0"].scopes == ["build"]
    assert nodes["pkg:cargo/dev-leaf@1.0.0"].runtime_reachable is False
    assert nodes["pkg:cargo/dev-leaf@1.0.0"].scopes == ["dev"]
    assert nodes["pkg:cargo/inactive@1.0.0"].runtime_reachable is False
    assert nodes["pkg:cargo/inactive@1.0.0"].scopes == ["optional"]

    # Metric rollups
    m = graph.metrics
    assert m["totalNodes"] == 11
    assert m["externalNodes"] == 10
    assert m["workspaceNodes"] == 1
    assert m["runtimeNodes"] == 5  # a, b, x, y, z
    assert m["buildOnlyNodes"] == 2  # build-tool, build-leaf
    assert m["devOnlyNodes"] == 2  # dev-tool, dev-leaf
    assert m["inactivePlatformNodes"] == 1
    assert m["totalActivePlatformBytes"] == 2400
    assert m["totalLockfileBytes"] == 12399


def test_analytics_cycles_duplicates_cool_off_and_cves() -> None:
    now = datetime(2026, 12, 31, 12, 0, 0, tzinfo=UTC)
    nodes = {
        "pkg:pypi/root@local": DepNode(
            purl="pkg:pypi/root@local",
            ecosystem="pypi",
            name="root",
            version="local",
            is_root=True,
            is_workspace=True,
        ),
        # Fresh release (2 days old) — violates 14-day cool-off
        "pkg:pypi/fresh-pkg@1.0.0": DepNode(
            purl="pkg:pypi/fresh-pkg@1.0.0",
            ecosystem="pypi",
            name="fresh-pkg",
            version="1.0.0",
            published_at="2026-12-29T12:00:00Z",
            licenses=["MIT"],
            advisory_ids=["PYSEC-2026-001"],
        ),
        # Fresh first-party release (1 day old) — exempted by pkg:pypi/kpress
        "pkg:pypi/kpress@0.4.0": DepNode(
            purl="pkg:pypi/kpress@0.4.0",
            ecosystem="pypi",
            name="kpress",
            version="0.4.0",
            published_at="2026-12-30T12:00:00Z",
            licenses=["MIT"],
        ),
        # Fresh scoped npm release — exempted by bare name or unencoded PURL
        "pkg:npm/%40myorg/tool@0.1.0": DepNode(
            purl="pkg:npm/%40myorg/tool@0.1.0",
            ecosystem="npm",
            name="@myorg/tool",
            version="0.1.0",
            published_at="2026-12-30T12:00:00Z",
            peer_variants=3,
        ),
        # Duplicate versions + 2-node cycle + dev-only CVE
        "pkg:cargo/syn@2.0.119": DepNode(
            purl="pkg:cargo/syn@2.0.119",
            ecosystem="cargo",
            name="syn",
            version="2.0.119",
            published_at="2026-01-01T00:00:00Z",
            advisory_ids=["RUSTSEC-2026-999"],
        ),
        "pkg:cargo/syn@3.0.3": DepNode(
            purl="pkg:cargo/syn@3.0.3",
            ecosystem="cargo",
            name="syn",
            version="3.0.3",
            published_at="2026-06-01T00:00:00Z",
        ),
        # Self-loop cycle node
        "pkg:npm/selfloop@1.0.0": DepNode(
            purl="pkg:npm/selfloop@1.0.0",
            ecosystem="npm",
            name="selfloop",
            version="1.0.0",
            published_at="2025-01-01T00:00:00Z",
        ),
    }
    edges = [
        DepEdge("pkg:pypi/root@local", "pkg:pypi/fresh-pkg@1.0.0", "runtime"),
        DepEdge("pkg:pypi/root@local", "pkg:pypi/kpress@0.4.0", "runtime"),
        DepEdge("pkg:pypi/root@local", "pkg:npm/%40myorg/tool@0.1.0", "runtime"),
        DepEdge("pkg:pypi/root@local", "pkg:cargo/syn@2.0.119", "dev"),
        DepEdge("pkg:cargo/syn@2.0.119", "pkg:cargo/syn@3.0.3", "runtime"),
        DepEdge("pkg:cargo/syn@3.0.3", "pkg:cargo/syn@2.0.119", "runtime"),
        DepEdge("pkg:pypi/root@local", "pkg:npm/selfloop@1.0.0", "dev"),
        DepEdge("pkg:npm/selfloop@1.0.0", "pkg:npm/selfloop@1.0.0", "runtime"),
    ]
    advisories = {
        "PYSEC-2026-001": Advisory(id="PYSEC-2026-001", severity="CRITICAL"),
        "RUSTSEC-2026-999": Advisory(id="RUSTSEC-2026-999", severity="MODERATE"),
    }
    graph = DepsGraph(
        generated_at="2026-12-31T12:00:00Z",
        roots=["pkg:pypi/root@local"],
        nodes=nodes,
        edges=edges,
        advisories=advisories,
    )
    opts = DepsOptions(
        cool_off_days=14,
        first_party_exceptions=("pkg:pypi/kpress", "pkg:npm/@myorg/tool"),
    )
    compute_graph_analytics(graph, options=opts, now=now)

    m = graph.metrics
    # Cool-off violations: only fresh-pkg (kpress and @myorg/tool are exempted)
    assert m["coolOffViolationsCount"] == 1
    assert m["coolOffViolations"][0]["purl"] == "pkg:pypi/fresh-pkg@1.0.0"
    assert nodes["pkg:pypi/fresh-pkg@1.0.0"].release_age_days == 2.0

    # Duplicate versions & peer splits
    assert m["duplicateVersionsCount"] == 1
    assert m["duplicateVersions"][0]["name"] == "syn"
    assert m["duplicateVersions"][0]["versions"] == ["2.0.119", "3.0.3"]
    assert m["peerSplitsCount"] == 1
    assert m["peerSplits"][0]["peerVariants"] == 3

    # Tarjan SCC cycles: 2-node syn cycle + 1-node selfloop
    assert m["cyclesCount"] == 2
    assert m["cycles"][0] == ["pkg:cargo/syn@2.0.119", "pkg:cargo/syn@3.0.3"]
    assert m["cycles"][1] == ["pkg:npm/selfloop@1.0.0"]

    # CVE summary: 1 runtime affected, 1 dev-only affected
    cve = m["cveSummary"]
    assert cve["uniqueAdvisories"] == 2
    assert cve["affectedPackagesTotal"] == 2
    assert cve["affectedPackagesRuntime"] == 1
    assert cve["affectedPackagesDevOnly"] == 1
    assert cve["bySeverity"] == {
        "CRITICAL": 1,
        "HIGH": 0,
        "MODERATE": 1,
        "LOW": 0,
        "UNKNOWN": 0,
    }


def test_discover_lockfiles_skips_ignored_dirs_and_filters_ecosystems(tmp_path: Path) -> None:
    (tmp_path / "Cargo.lock").write_text("", encoding="utf-8")
    (tmp_path / "python").mkdir()
    (tmp_path / "python" / "uv.lock").write_text("", encoding="utf-8")
    (tmp_path / "web").mkdir()
    (tmp_path / "web" / "pnpm-lock.yaml").write_text("", encoding="utf-8")

    # Ignored directories must never be traversed
    for ignored in ("node_modules", "target", ".venv", ".git", "dist", "build", "__pycache__"):
        d = tmp_path / ignored / "nested"
        d.mkdir(parents=True)
        (d / "package-lock.json").write_text("{}", encoding="utf-8")
        (d / "Cargo.lock").write_text("", encoding="utf-8")
        (d / "uv.lock").write_text("", encoding="utf-8")

    all_found = discover_lockfiles(tmp_path)
    assert [(eco, kind, p.relative_to(tmp_path).as_posix()) for eco, kind, p in all_found] == [
        ("cargo", "cargo", "Cargo.lock"),
        ("pypi", "uv", "python/uv.lock"),
        ("npm", "pnpm", "web/pnpm-lock.yaml"),
    ]

    only_py = discover_lockfiles(tmp_path, ecosystems=("pypi",))
    assert len(only_py) == 1
    assert only_py[0][:2] == ("pypi", "uv")


def test_discover_lockfiles_respects_gitignore_and_exclude(tmp_path: Path) -> None:
    (tmp_path / ".gitignore").write_text(
        "# Ignore scratch and archived checkouts\n"
        "attic/\n"
        "scratch/**/package-lock.json\n"
        "*.ignored.lock\n"
        "ignored-dir/\n"
        "keep-me/\n"
        "!keep-me/\n",
        encoding="utf-8",
    )
    (tmp_path / ".git" / "info").mkdir(parents=True)
    (tmp_path / ".git" / "info" / "exclude").write_text("local-only/\n", encoding="utf-8")

    # Root and nested tracked lockfiles
    (tmp_path / "Cargo.lock").write_text("version = 4\n", encoding="utf-8")
    (tmp_path / "keep-me").mkdir()
    (tmp_path / "keep-me" / "uv.lock").write_text("version = 1\n", encoding="utf-8")

    # Gitignored directories and files that must be pruned
    (tmp_path / "attic" / "old-repo").mkdir(parents=True)
    (tmp_path / "attic" / "old-repo" / "Cargo.lock").write_text("version = 4\n", encoding="utf-8")
    (tmp_path / "attic" / "old-repo" / "pnpm-lock.yaml").write_text(
        "lockfileVersion: '9.0'\n", encoding="utf-8"
    )
    (tmp_path / "scratch" / "nested").mkdir(parents=True)
    (tmp_path / "scratch" / "nested" / "package-lock.json").write_text("{}", encoding="utf-8")
    (tmp_path / "local-only").mkdir()
    (tmp_path / "local-only" / "uv.lock").write_text("version = 1\n", encoding="utf-8")

    # Nested .gitignore
    (tmp_path / "sub" / "tmp_work").mkdir(parents=True)
    (tmp_path / "sub" / ".gitignore").write_text("tmp_work/\n", encoding="utf-8")
    (tmp_path / "sub" / "tmp_work" / "Cargo.lock").write_text("version = 4\n", encoding="utf-8")
    (tmp_path / "sub" / "package-lock.json").write_text("{}", encoding="utf-8")

    discovered = discover_lockfiles(tmp_path)
    rels = [p.relative_to(tmp_path).as_posix() for _, _, p in discovered]
    assert rels == ["Cargo.lock", "keep-me/uv.lock", "sub/package-lock.json"]


# ---------------------------------------------------------------------------
# 7. Real read-only self-test on vizz's own lockfiles
# ---------------------------------------------------------------------------


def test_self_parse_vizz_lockfiles() -> None:
    discovered = discover_lockfiles(REPO_ROOT)
    rel_set = {(eco, kind, p.relative_to(REPO_ROOT).as_posix()) for eco, kind, p in discovered}
    assert ("pypi", "uv", "python/uv.lock") in rel_set
    assert ("npm", "pnpm", "typescript/pnpm-lock.yaml") in rel_set

    py_roots, py_nodes, py_edges, py_warn = parse_uv_lock(
        REPO_ROOT / "python" / "uv.lock", repo_root=REPO_ROOT
    )
    assert py_warn == []
    assert "pkg:pypi/vizz@0.1.0" in py_roots
    assert any(n.name == "fdu" for n in py_nodes.values())
    assert any(n.name == "pytest" for n in py_nodes.values())

    ts_roots, ts_nodes, ts_edges, ts_warn = parse_pnpm_lock(
        REPO_ROOT / "typescript" / "pnpm-lock.yaml", repo_root=REPO_ROOT
    )
    assert ts_warn == []
    assert len(ts_roots) == 1
    assert any(n.name == "typescript" for n in ts_nodes.values())

    merged_nodes = {**py_nodes, **ts_nodes}
    merged_edges = [*py_edges, *ts_edges]
    graph = DepsGraph(
        generated_at="2026-12-31T00:00:00Z",
        roots=[*py_roots, *ts_roots],
        nodes=merged_nodes,
        edges=merged_edges,
    )
    compute_graph_analytics(
        graph,
        options=DepsOptions(first_party_exceptions=("fdu",)),
        now=datetime(2026, 12, 31, tzinfo=UTC),
    )

    fdu_node = next(n for n in graph.nodes.values() if n.name == "fdu")
    assert fdu_node.runtime_reachable is True
    assert fdu_node.scopes == ["runtime"]
    assert fdu_node.artifact_bytes is not None and fdu_node.artifact_bytes > 1_000_000
    assert fdu_node.wheel_url is not None and fdu_node.wheel_url.endswith(".whl")

    pytest_node = next(n for n in graph.nodes.values() if n.name == "pytest")
    assert pytest_node.runtime_reachable is False
    assert "dev" in pytest_node.scopes

    hatch_node = next(n for n in graph.nodes.values() if n.name == "hatchling")
    assert hatch_node.runtime_reachable is False
    assert hatch_node.scopes == ["build"]

    ts_node = next(n for n in graph.nodes.values() if n.name == "typescript")
    assert ts_node.runtime_reachable is False
    assert ts_node.scopes == ["dev"]

    assert graph.metrics["runtimeNodes"] >= 1
    assert graph.metrics["buildOnlyNodes"] >= 1
    assert graph.metrics["devOnlyNodes"] >= 1
    assert graph.metrics["cyclesCount"] == 0


# ---------------------------------------------------------------------------
# 8. Regression tests for PR #50 review findings (A1, A3, A5, A6, A8-A10, A12-A13, A15, B1-B2, B5)
# ---------------------------------------------------------------------------


def test_parse_cargo_metadata_custom_lib_name_and_cwd_env_isolation(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """B1 & A5: safe default, isolated cwd/env, target_platform validation, custom [lib] name."""
    assert DepsOptions().use_cargo_metadata is False

    repo = tmp_path / "untrusted-repo"
    repo.mkdir()
    (repo / "Cargo.toml").write_text(
        '[package]\nname = "app"\nversion = "0.1.0"\n', encoding="utf-8"
    )
    lock_path = repo / "Cargo.lock"
    lock_path.write_text(
        'version = 4\n\n[[package]]\nname = "app"\nversion = "0.1.0"\n', encoding="utf-8"
    )

    # Custom [lib] name = "crypto" on package "rust-crypto" (A5)
    app_id = "path+file:///repo#app@0.1.0"
    rc_id = "registry+https://github.com/rust-lang/crates.io-index#rust-crypto@0.2.36"
    rc2_id = "registry+https://github.com/rust-lang/crates.io-index#rust-crypto@0.3.0"
    meta: dict[str, Any] = {
        "workspace_members": [app_id],
        "packages": [
            {
                "id": app_id,
                "name": "app",
                "version": "0.1.0",
                "source": None,
                "targets": [{"kind": ["bin"], "name": "app"}],
                "dependencies": [
                    {"name": "rust-crypto", "req": "^0.2", "kind": None, "optional": True},
                    {
                        "name": "rust-crypto",
                        "rename": "my_crypto",
                        "req": "^0.3",
                        "kind": None,
                        "optional": False,
                    },
                ],
            },
            {
                "id": rc_id,
                "name": "rust-crypto",
                "version": "0.2.36",
                "source": "registry+https://github.com/rust-lang/crates.io-index",
                "targets": [{"kind": ["lib"], "name": "crypto"}],
                "dependencies": [],
            },
            {
                "id": rc2_id,
                "name": "rust-crypto",
                "version": "0.3.0",
                "source": "registry+https://github.com/rust-lang/crates.io-index",
                "targets": [{"kind": ["rlib"], "name": "crypto"}],
                "dependencies": [],
            },
        ],
        "resolve": {
            "nodes": [
                {
                    "id": app_id,
                    "deps": [
                        {
                            "name": "crypto",
                            "pkg": rc_id,
                            "dep_kinds": [{"kind": None, "target": None}],
                        },
                        {
                            "name": "my_crypto",
                            "pkg": rc2_id,
                            "dep_kinds": [{"kind": None, "target": None}],
                        },
                    ],
                },
                {"id": rc_id, "deps": []},
                {"id": rc2_id, "deps": []},
            ]
        },
    }
    _roots, _nodes, edges, warnings = parse_cargo_workspace(
        lock_path, repo_root=repo, metadata_json=meta
    )
    assert warnings == []
    by_tgt = {e.target: e for e in edges}
    e_default = by_tgt["pkg:cargo/rust-crypto@0.2.36"]
    assert e_default.renamed_as is None
    assert e_default.scope == "optional"
    assert e_default.requirement == "^0.2"
    e_renamed = by_tgt["pkg:cargo/rust-crypto@0.3.0"]
    assert e_renamed.renamed_as == "my_crypto"
    assert e_renamed.scope == "runtime"
    assert e_renamed.requirement == "^0.3"

    # Subprocess cwd & env isolation (B1)
    monkeypatch.setenv("GITHUB_TOKEN", "ghp_super_secret")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "aws_super_secret")
    captured: dict[str, Any] = {}

    def fake_which(cmd: str) -> str | None:
        if cmd == "cargo":
            return "/usr/bin/cargo"
        if cmd == "rustc":
            return "/usr/bin/rustc"
        return None

    def fake_run(cmd: list[str], **kwargs: Any) -> subprocess.CompletedProcess[str]:
        captured["cmd"] = cmd
        captured["cwd"] = kwargs.get("cwd")
        captured["env"] = kwargs.get("env")
        cwd_path = Path(str(kwargs["cwd"]))
        captured["cwd_is_dir"] = cwd_path.is_dir()
        captured["cwd_entries"] = list(cwd_path.iterdir())
        return subprocess.CompletedProcess(
            args=cmd, returncode=0, stdout=json.dumps(meta), stderr=""
        )

    monkeypatch.setattr("vizz.deps.parsers_rust.shutil.which", fake_which)
    monkeypatch.setattr("vizz.deps.parsers_rust.subprocess.run", fake_run)

    parse_cargo_workspace(
        lock_path,
        repo_root=repo,
        use_cargo_metadata=True,
        target_platform="aarch64-apple-darwin",
    )
    assert captured["cwd_is_dir"] is True
    assert captured["cwd_entries"] == []
    assert not Path(captured["cwd"]).resolve().is_relative_to(repo.resolve())
    assert "--filter-platform" in captured["cmd"]
    assert "aarch64-apple-darwin" in captured["cmd"]
    env = captured["env"]
    assert isinstance(env, dict)
    assert "GITHUB_TOKEN" not in env
    assert "AWS_SECRET_ACCESS_KEY" not in env
    assert env["CARGO_BUILD_RUSTC_WRAPPER"] == ""
    assert env["CARGO_BUILD_RUSTC_WORKSPACE_WRAPPER"] == ""
    assert env["RUSTC"] == "/usr/bin/rustc"

    # Invalid target_platform rejected before invoking subprocess (B1)
    invoked = False

    def forbidden_run(*_args: Any, **_kwargs: Any) -> subprocess.CompletedProcess[str]:
        nonlocal invoked
        invoked = True
        raise AssertionError("subprocess.run must not be invoked for invalid target_platform")

    monkeypatch.setattr("vizz.deps.parsers_rust.subprocess.run", forbidden_run)
    for bad_target in ("--manifest-path=/etc/passwd", "-bad", "foo bar", "a;id"):
        with pytest.raises(ValueError, match="Invalid target_platform"):
            parse_cargo_workspace(
                lock_path,
                repo_root=repo,
                use_cargo_metadata=True,
                target_platform=bad_target,
            )
    assert invoked is False


def test_path_containment_blocks_traversal_and_symlinks(tmp_path: Path) -> None:
    """B2: block out-of-repo reads via pnpm importers, Cargo workspace members, and symlinks."""
    secret_dir = tmp_path / "secret_outside"
    secret_dir.mkdir()
    (secret_dir / "package.json").write_text(
        json.dumps(
            {
                "name": "LEAKED-PKG",
                "version": "9.9.9",
                "description": "TOP SECRET DESC",
                "repository": "https://private.corp/secret",
            }
        ),
        encoding="utf-8",
    )
    (secret_dir / "Cargo.toml").write_text(
        '[package]\nname = "leaked-crate"\nversion = "9.9.9"\ndescription = "TOP SECRET CARGO"\n',
        encoding="utf-8",
    )
    secret_gi = secret_dir / "secret.gitignore"
    secret_gi.write_text("Cargo.lock\n", encoding="utf-8")

    repo = tmp_path / "untrusted_repo"
    repo.mkdir()

    # 1. pnpm importers path traversal
    pnpm_lock = repo / "pnpm-lock.yaml"
    pnpm_lock.write_text(
        "lockfileVersion: '9.0'\n"
        "importers:\n"
        "  ../secret_outside:\n"
        "    dependencies: {}\n"
        f"  '{secret_dir.as_posix()}':\n"
        "    dependencies: {}\n",
        encoding="utf-8",
    )
    _roots, pnpm_nodes, _edges, _warnings = parse_pnpm_lock(pnpm_lock, repo_root=repo)
    for node in pnpm_nodes.values():
        assert node.name != "LEAKED-PKG"
        assert node.description != "TOP SECRET DESC"
        assert node.source_repo != "https://private.corp/secret"

    # 2. Cargo workspace members path traversal & absolute glob (no NotImplementedError)
    (repo / "Cargo.toml").write_text(
        '[workspace]\nmembers = ["../secret_outside", "/etc/*", "../secret_*"]\n',
        encoding="utf-8",
    )
    member_meta, _decls = _load_workspace_manifests(repo, repo_root=repo)
    assert "leaked-crate" not in member_meta

    # 3. Symlinked lockfile and symlinked .gitignore skipped by walk_non_ignored_repo
    (repo / "Cargo.lock").symlink_to(secret_dir / "Cargo.toml")
    (repo / ".gitignore").symlink_to(secret_gi)
    (repo / "real.txt").write_text("ok\n", encoding="utf-8")
    yielded_files = [
        (d.relative_to(repo).as_posix(), f)
        for d, fnames in walk_non_ignored_repo(repo)
        for f in fnames
    ]
    assert (".", "Cargo.lock") not in yielded_files
    assert (".", "real.txt") in yielded_files

    # 4. Containment helper unit checks (NUL, absolute, escape, oversized)
    assert safe_contained_path(repo, "ok\x00bad", boundary=repo) is None
    assert safe_contained_path(repo, "/etc/passwd", boundary=repo) is None
    assert safe_contained_path(repo, "../secret_outside", boundary=repo) is None
    big_file = repo / "big.txt"
    big_file.write_text("x" * 100, encoding="utf-8")
    assert read_contained_text(big_file, boundary=repo, max_bytes=16) is None
    assert read_contained_text(big_file, boundary=repo, max_bytes=200) == "x" * 100
    assert read_contained_text(repo / "Cargo.lock", boundary=repo) is None


def test_walk_gitignore_git_parity_worktree_and_redos_immunity(tmp_path: Path) -> None:
    """A10 & B5: linear-time gitignore matcher parity, linked worktree exclude, and ReDoS bound."""
    repo = tmp_path / "repo"
    repo.mkdir()
    (repo / ".gitignore").write_text(
        "a/foo[!x]bar\n"
        "dir/pre**suf\n"
        "abc/**\n"
        "!abc/keep.txt\n"
        "*a*a*a*a*a*a*a*a*a*a*a*a*b\n"
        "**/**/a/**/**/a/**/**/a/**/**/b\n",
        encoding="utf-8",
    )

    # Create files testing negated char class vs '/', intra-segment '**', trailing '/**'
    for rel in (
        "a/fooybar",
        "a/fooxbar",
        "a/foo/bar",
        "dir/preMIDsuf",
        "dir/pre/mid/suf",
        "abc/drop.txt",
        "abc/keep.txt",
        "a" * 40,
    ):
        p = repo / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text("x", encoding="utf-8")

    t0 = time.monotonic()
    found = {
        (d / f).relative_to(repo).as_posix()
        for d, fnames in walk_non_ignored_repo(repo, max_depth=6)
        for f in fnames
    }
    elapsed = time.monotonic() - t0
    assert elapsed < 0.5  # ReDoS would hang >30s

    assert "a/fooybar" not in found
    assert "a/fooxbar" in found
    assert "a/foo/bar" in found  # [!x] must NOT match '/'
    assert "dir/preMIDsuf" not in found
    assert "dir/pre/mid/suf" in found  # intra-segment '**' must NOT cross '/'
    assert "abc/drop.txt" not in found
    assert "abc/keep.txt" in found  # trailing '/**' must NOT prune 'abc/' itself
    assert ("a" * 40) in found

    # Linked Git worktree `.git` file with `gitdir:` + `commondir` (A10)
    main_git = tmp_path / "main_repo" / ".git"
    wt_gitdir = main_git / "worktrees" / "wt1"
    (main_git / "info").mkdir(parents=True)
    wt_gitdir.mkdir(parents=True)
    (main_git / "info" / "exclude").write_text("excluded-by-common/\n", encoding="utf-8")
    (wt_gitdir / "commondir").write_text("../..\n", encoding="utf-8")

    wt_root = tmp_path / "wt1"
    wt_root.mkdir()
    (wt_root / ".git").write_text(f"gitdir: {wt_gitdir.as_posix()}\n", encoding="utf-8")
    (wt_root / "excluded-by-common").mkdir()
    (wt_root / "excluded-by-common" / "Cargo.lock").write_text("version = 4\n", encoding="utf-8")
    (wt_root / "Cargo.lock").write_text("version = 4\n", encoding="utf-8")

    wt_locks = [p.relative_to(wt_root).as_posix() for _, _, p in discover_lockfiles(wt_root)]
    assert wt_locks == ["Cargo.lock"]

    # Rule count cap (B5)
    capped_repo = tmp_path / "capped"
    capped_repo.mkdir()
    lines = [f"rule_{i}.txt" for i in range(MAX_GITIGNORE_RULES + 50)]
    (capped_repo / ".gitignore").write_text("\n".join(lines) + "\n", encoding="utf-8")
    (capped_repo / "rule_0.txt").write_text("x", encoding="utf-8")
    (capped_repo / f"rule_{MAX_GITIGNORE_RULES + 10}.txt").write_text("x", encoding="utf-8")
    capped_found = {f for _, fnames in walk_non_ignored_repo(capped_repo) for f in fnames}
    assert "rule_0.txt" not in capped_found
    assert f"rule_{MAX_GITIGNORE_RULES + 10}.txt" in capped_found


def test_skip_discovery_dirs_deduplicated() -> None:
    """A15: SKIP_DISCOVERY_DIRS aliases DEFAULT_SKIP_DIRS."""
    assert SKIP_DISCOVERY_DIRS == DEFAULT_SKIP_DIRS
    assert ".lake" in SKIP_DISCOVERY_DIRS


def test_yaml_subset_multiline_quoted_hash_keyword_keys_and_dos_bounds() -> None:
    """A9 & B5: multi-line quoted '#', keyword keys, max_depth bound, and linear continuation."""
    text = (
        'deprecated: "Please upgrade\n'
        '  see #123 for details" # trailing comment\n'
        "single_hash: 'Line one\n"
        "  keep #456 here' # trailing\n"
        "null: kept_null\n"
        "true: kept_true\n"
        "false: kept_false\n"
        "flow_kw: {null: 1, true: 2, false: 3}\n"
        "seq_kw:\n"
        "- null: seq_val\n"
    )
    doc = parse_yaml_mapping(text)
    assert doc["deprecated"] == "Please upgrade see #123 for details"
    assert doc["single_hash"] == "Line one keep #456 here"
    assert doc["null"] == "kept_null"
    assert doc["true"] == "kept_true"
    assert doc["false"] == "kept_false"
    assert doc["flow_kw"] == {"null": 1, "true": 2, "false": 3}
    assert doc["seq_kw"] == [{"null": "seq_val"}]

    # Depth limits raise ValueError rather than RecursionError (B5)
    with pytest.raises(ValueError, match="nesting depth"):
        parse_yaml_documents("a: " + "[" * 200 + "]" * 200)

    deep_block = "\n".join(f"{'  ' * i}k{i}:" for i in range(90)) + "\n" + ("  " * 90) + "leaf: 1\n"
    with pytest.raises(ValueError, match="nesting depth"):
        parse_yaml_documents(deep_block)

    # O(N) performance on large unclosed flow collection & unclosed quote (B5)
    unclosed_flow = "a: [\n" + "\n".join(f"  item{i}," for i in range(3000)) + "\n"
    t0 = time.monotonic()
    flow_docs = parse_yaml_documents(unclosed_flow)
    assert time.monotonic() - t0 < 0.5
    assert isinstance(flow_docs[0]["a"], list) and len(flow_docs[0]["a"]) == 3000

    unclosed_quote = 'a: "start\n' + "\n".join(f"  line{i}" for i in range(3000)) + "\n"
    t1 = time.monotonic()
    quote_docs = parse_yaml_documents(unclosed_quote)
    assert time.monotonic() - t1 < 0.5
    assert isinstance(quote_docs[0]["a"], str)


def test_parse_package_lock_workspace_nested_node_modules_not_root(tmp_path: Path) -> None:
    """A1: packages/<ws>/node_modules/<dep> is external, not a workspace importer root."""
    lock_path = tmp_path / "package-lock.json"
    payload = {
        "name": "mono",
        "version": "1.0.0",
        "lockfileVersion": 3,
        "packages": {
            "": {
                "name": "mono",
                "version": "1.0.0",
                "dependencies": {"commander": "^14.0.0", "@ws/app": "1.0.0"},
            },
            "packages/app": {
                "name": "@ws/app",
                "version": "1.0.0",
                "dependencies": {"commander": "^7.2.0"},
            },
            "node_modules/@ws/app": {"resolved": "packages/app", "link": True},
            "node_modules/commander": {"version": "14.0.3", "license": "MIT"},
            "packages/app/node_modules/commander": {
                "version": "7.2.0",
                "license": "MIT",
                "devDependencies": {"should-not-walk": "^1.0.0"},
            },
            "node_modules/should-not-walk": {"version": "1.0.0", "license": "MIT"},
        },
    }
    lock_path.write_text(json.dumps(payload), encoding="utf-8")

    roots, nodes, edges, warnings = parse_package_lock(lock_path, repo_root=tmp_path)
    assert warnings == []
    assert roots == ["pkg:npm/%40ws/app@1.0.0", "pkg:npm/mono@1.0.0"]
    cmd7 = nodes["pkg:npm/commander@7.2.0"]
    assert cmd7.is_root is False
    assert cmd7.is_workspace is False
    assert cmd7.source_kind == "registry"

    # Dev deps of nested external package must not be walked
    assert not any(
        e.source == "pkg:npm/commander@7.2.0" and e.target == "pkg:npm/should-not-walk@1.0.0"
        for e in edges
    )

    graph = DepsGraph(generated_at="2026-12-31T00:00:00Z", roots=roots, nodes=nodes, edges=edges)
    compute_graph_analytics(graph, options=DepsOptions(), now=datetime(2026, 12, 31, tzinfo=UTC))
    assert graph.metrics["duplicateVersionsCount"] == 1
    assert graph.metrics["duplicateVersions"][0]["versions"] == ["14.0.3", "7.2.0"]


def test_parse_pnpm_lock_non_registry_source_kinds(tmp_path: Path) -> None:
    """A13: pnpm git/directory/tarball packages get accurate non-registry source_kind."""
    (tmp_path / "package.json").write_text(
        json.dumps({"name": "app", "version": "1.0.0"}), encoding="utf-8"
    )
    lock_path = tmp_path / "pnpm-lock.yaml"
    lock_path.write_text(
        """\
lockfileVersion: '9.0'
importers:
  .:
    dependencies:
      reg-pkg: {specifier: ^1.0.0, version: 1.0.0}
      git-pkg: {specifier: git+https://github.com/org/git-pkg, version: 1.0.0}
      dir-pkg: {specifier: file:../local, version: 1.0.0}
      url-pkg: {specifier: https://codeload.github.com/org/repo/tar.gz/deadbeef, version: 1.0.0}
packages:
  reg-pkg@1.0.0:
    resolution: {integrity: sha512-aaa==}
  git-pkg@1.0.0:
    resolution: {type: git, repo: https://github.com/org/git-pkg, commit: deadbeef}
  dir-pkg@1.0.0:
    resolution: {type: directory, directory: packages/local}
  url-pkg@1.0.0:
    resolution: {tarball: https://codeload.github.com/org/repo/tar.gz/deadbeef}
snapshots:
  reg-pkg@1.0.0: {}
  git-pkg@1.0.0: {}
  dir-pkg@1.0.0: {}
  url-pkg@1.0.0: {}
""",
        encoding="utf-8",
    )
    _roots, nodes, _edges, warnings = parse_pnpm_lock(lock_path, repo_root=tmp_path)
    assert warnings == []
    assert nodes["pkg:npm/reg-pkg@1.0.0"].source_kind == "registry"
    assert nodes["pkg:npm/git-pkg@1.0.0"].source_kind == "git"
    assert nodes["pkg:npm/dir-pkg@1.0.0"].source_kind == "path"
    assert nodes["pkg:npm/url-pkg@1.0.0"].source_kind == "url"


def test_analytics_runtime_peer_reachability_vs_dev_peer() -> None:
    """A3: runtime -> peer is runtime_reachable=True while dev -> peer stays False."""
    nodes = {
        "pkg:npm/root@1.0.0": DepNode(
            purl="pkg:npm/root@1.0.0",
            ecosystem="npm",
            name="root",
            version="1.0.0",
            is_root=True,
            is_workspace=True,
        ),
        "pkg:npm/helm@1.0.0": DepNode(
            purl="pkg:npm/helm@1.0.0", ecosystem="npm", name="helm", version="1.0.0"
        ),
        "pkg:npm/react@18.3.1": DepNode(
            purl="pkg:npm/react@18.3.1",
            ecosystem="npm",
            name="react",
            version="18.3.1",
            advisory_ids=["GHSA-rt-peer"],
        ),
        "pkg:npm/eslint-plugin@1.0.0": DepNode(
            purl="pkg:npm/eslint-plugin@1.0.0",
            ecosystem="npm",
            name="eslint-plugin",
            version="1.0.0",
        ),
        "pkg:npm/eslint@9.0.0": DepNode(
            purl="pkg:npm/eslint@9.0.0",
            ecosystem="npm",
            name="eslint",
            version="9.0.0",
            advisory_ids=["GHSA-dev-peer"],
        ),
    }
    edges = [
        DepEdge("pkg:npm/root@1.0.0", "pkg:npm/helm@1.0.0", "runtime"),
        DepEdge("pkg:npm/helm@1.0.0", "pkg:npm/react@18.3.1", "peer"),
        DepEdge("pkg:npm/root@1.0.0", "pkg:npm/eslint-plugin@1.0.0", "dev"),
        DepEdge("pkg:npm/eslint-plugin@1.0.0", "pkg:npm/eslint@9.0.0", "peer"),
    ]
    graph = DepsGraph(
        generated_at="2026-12-31T00:00:00Z",
        roots=["pkg:npm/root@1.0.0"],
        nodes=nodes,
        edges=edges,
        advisories={
            "GHSA-rt-peer": Advisory(id="GHSA-rt-peer", severity="HIGH"),
            "GHSA-dev-peer": Advisory(id="GHSA-dev-peer", severity="MODERATE"),
        },
    )
    compute_graph_analytics(graph, options=DepsOptions(), now=datetime(2026, 12, 31, tzinfo=UTC))
    assert nodes["pkg:npm/react@18.3.1"].runtime_reachable is True
    assert nodes["pkg:npm/eslint@9.0.0"].runtime_reachable is False
    assert graph.metrics["runtimeNodes"] == 2  # helm + react
    assert graph.metrics["cveSummary"]["affectedPackagesRuntime"] == 1
    assert graph.metrics["cveSummary"]["affectedPackagesDevOnly"] == 1


def test_discover_unlocked_manifests_filters_by_ecosystem(tmp_path: Path) -> None:
    """Unlocked manifest discovery respects ecosystems (including Lean 4 lakefiles)."""
    (tmp_path / "Cargo.toml").write_text('[package]\nname = "a"\n', encoding="utf-8")
    (tmp_path / "pyproject.toml").write_text('[project]\nname = "b"\n', encoding="utf-8")
    (tmp_path / "package.json").write_text('{"name": "c"}\n', encoding="utf-8")
    (tmp_path / "lakefile.toml").write_text('name = "leanpkg"\n', encoding="utf-8")
    (tmp_path / "lakefile.lean").write_text("-- lean\n", encoding="utf-8")

    assert discover_unlocked_manifests(tmp_path) == [
        "Cargo.toml",
        "lakefile.lean",
        "lakefile.toml",
        "package.json",
        "pyproject.toml",
    ]
    assert discover_unlocked_manifests(tmp_path, ecosystems=("cargo", "pypi", "npm")) == [
        "Cargo.toml",
        "package.json",
        "pyproject.toml",
    ]
    assert discover_unlocked_manifests(tmp_path, ecosystems=("lean",)) == [
        "lakefile.lean",
        "lakefile.toml",
    ]
    assert discover_unlocked_manifests(tmp_path, ecosystems=("cargo",)) == ["Cargo.toml"]
    assert discover_unlocked_manifests(tmp_path, ecosystems=("pypi",)) == ["pyproject.toml"]

    # Filtering to cargo on a locked Python repo must NOT falsely warn on pyproject.toml
    py_only = tmp_path / "py_only"
    py_only.mkdir()
    (py_only / "pyproject.toml").write_text('[project]\nname = "p"\n', encoding="utf-8")
    (py_only / "uv.lock").write_text("version = 1\n", encoding="utf-8")
    g = extract_deps(
        py_only,
        options=DepsOptions(ecosystems=("cargo",), offline=True, cache_dir=tmp_path / "c"),
    )
    assert not any("pyproject.toml" in w for w in g.warnings)


def test_analytics_cool_off_unrounded_boundary_and_versioned_purl_exemptions() -> None:
    """A12: unrounded cool-off comparison and versioned unnormalized PURL exemptions."""
    now = datetime(2026, 12, 31, 12, 0, 0, tzinfo=UTC)
    nodes = {
        "pkg:pypi/root@1.0.0": DepNode(
            purl="pkg:pypi/root@1.0.0",
            ecosystem="pypi",
            name="root",
            version="1.0.0",
            is_root=True,
            is_workspace=True,
        ),
        # 13 days, 23 hours, 55 minutes old -> 13.9965 days (rounds to 14.00) -> MUST violate!
        "pkg:pypi/boundary@1.0.0": DepNode(
            purl="pkg:pypi/boundary@1.0.0",
            ecosystem="pypi",
            name="boundary",
            version="1.0.0",
            published_at="2026-12-17T12:05:00Z",
        ),
        # 14 days, 0 hours, 5 minutes old -> safe
        "pkg:pypi/mature@1.0.0": DepNode(
            purl="pkg:pypi/mature@1.0.0",
            ecosystem="pypi",
            name="mature",
            version="1.0.0",
            published_at="2026-12-17T11:55:00Z",
        ),
        # Versioned unnormalized PyPI exemption matches 1.0.0, NOT 2.0.0
        "pkg:pypi/my-pkg@1.0.0": DepNode(
            purl="pkg:pypi/my-pkg@1.0.0",
            ecosystem="pypi",
            name="my-pkg",
            version="1.0.0",
            published_at="2026-12-30T12:00:00Z",
        ),
        "pkg:pypi/my-pkg@2.0.0": DepNode(
            purl="pkg:pypi/my-pkg@2.0.0",
            ecosystem="pypi",
            name="my-pkg",
            version="2.0.0",
            published_at="2026-12-30T12:00:00Z",
        ),
        # Versioned unencoded scoped npm exemption matches 1.0.0
        "pkg:npm/%40myorg/tool@1.0.0": DepNode(
            purl="pkg:npm/%40myorg/tool@1.0.0",
            ecosystem="npm",
            name="@myorg/tool",
            version="1.0.0",
            published_at="2026-12-30T12:00:00Z",
        ),
    }
    graph = DepsGraph(
        generated_at="2026-12-31T12:00:00Z",
        roots=["pkg:pypi/root@1.0.0"],
        nodes=nodes,
        edges=[
            DepEdge("pkg:pypi/root@1.0.0", p, "runtime")
            for p in nodes
            if p != "pkg:pypi/root@1.0.0"
        ],
    )
    opts = DepsOptions(
        cool_off_days=14,
        first_party_exceptions=("pkg:pypi/My_Pkg@1.0.0", "pkg:npm/@myorg/tool@1.0.0"),
    )
    compute_graph_analytics(graph, options=opts, now=now)
    viol_purls = {v["purl"] for v in graph.metrics["coolOffViolations"]}
    assert viol_purls == {"pkg:pypi/boundary@1.0.0", "pkg:pypi/my-pkg@2.0.0"}
    assert parse_purl("pkg:npm/@myorg/tool") == ("npm", "@myorg/tool", "")


def test_parse_uv_lock_musllinux_scoring_and_multifork_active_wheel(tmp_path: Path) -> None:
    """A8: musllinux is not scored as glibc linux_, and multi-fork merge keeps active wheel."""
    musl_url = "https://files.pythonhosted.org/demo-1.0.0-cp312-abi3-musllinux_1_2_x86_64.whl"
    many_url = "https://files.pythonhosted.org/demo-1.0.0-cp312-abi3-manylinux_2_17_x86_64.whl"
    assert _score_wheel(many_url, os_fam="linux", arch="x86_64", prefer_musl=False) > _score_wheel(
        musl_url, os_fam="linux", arch="x86_64", prefer_musl=False
    )
    assert _score_wheel(musl_url, os_fam="linux", arch="x86_64", prefer_musl=True) > _score_wheel(
        many_url, os_fam="linux", arch="x86_64", prefer_musl=True
    )

    lock_path = tmp_path / "uv.lock"
    lock_path.write_text(
        """\
version = 1
revision = 5
requires-python = ">=3.12"

[[package]]
name = "app"
version = "0.1.0"
source = { editable = "." }
dependencies = [{ name = "torch" }, { name = "native" }]

[[package]]
name = "native"
version = "1.0.0"
source = { registry = "https://pypi.org/simple" }
wheels = [
    { url = "https://files.pythonhosted.org/native-1.0.0-cp312-abi3-musllinux_1_2_x86_64.whl", size = 111111, upload-time = "2026-01-01T00:00:00Z" },
    { url = "https://files.pythonhosted.org/native-1.0.0-cp312-abi3-manylinux_2_17_x86_64.whl", size = 222222, upload-time = "2026-01-01T00:00:00Z" },
]

# Inactive Windows fork listed FIRST (900 MB)
[[package]]
name = "torch"
version = "2.5.0"
source = { registry = "https://download.pytorch.org/whl/cu124" }
resolution-markers = ["sys_platform == 'win32'"]
wheels = [
    { url = "https://download.pytorch.org/whl/torch-2.5.0-cp312-cp312-win_amd64.whl", size = 900000000, upload-time = "2026-01-01T00:00:00Z" },
]

# Active macOS fork listed SECOND (150 MB)
[[package]]
name = "torch"
version = "2.5.0"
source = { registry = "https://pypi.org/simple" }
resolution-markers = ["sys_platform == 'darwin'"]
wheels = [
    { url = "https://files.pythonhosted.org/torch-2.5.0-cp312-cp312-macosx_11_0_arm64.whl", size = 150000000, upload-time = "2026-02-01T00:00:00Z" },
]
""",
        encoding="utf-8",
    )

    _, nodes_linux, _, _ = parse_uv_lock(
        lock_path, repo_root=tmp_path, target_platform="manylinux_x86_64"
    )
    assert nodes_linux["pkg:pypi/native@1.0.0"].artifact_bytes == 222222

    _, nodes_mac, _, _ = parse_uv_lock(
        lock_path, repo_root=tmp_path, target_platform="macosx_arm64"
    )
    torch = nodes_mac["pkg:pypi/torch@2.5.0"]
    assert torch.active_platform is True
    assert torch.artifact_bytes == 150_000_000
    assert torch.active_platform_bytes == 150_000_000
    assert torch.wheel_url is not None and "macosx_11_0_arm64.whl" in torch.wheel_url
    assert torch.published_at == "2026-02-01T00:00:00.000000Z"
