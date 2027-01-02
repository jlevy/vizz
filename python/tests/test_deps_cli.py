"""Offline end-to-end tests for vizz.deps facade and `vizz deps` CLI subcommands."""

from __future__ import annotations

import io
import json
from contextlib import redirect_stderr, redirect_stdout
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest

from vizz import cli, deps
from vizz.deps.cache import DepsCache
from vizz.deps.models import Advisory, DepNode, DepsGraph, DepsOptions, make_purl


def _write_polyglot_fixture(root: Path) -> None:
    """Create a realistic 3-ecosystem fixture (Cargo + uv + npm) in ``root``."""
    (root / "Cargo.toml").write_text(
        '[package]\nname = "demo-rs"\nversion = "0.1.0"\nedition = "2024"\n\n'
        '[dependencies]\nserde = "1.0"\n\n'
        '[dev-dependencies]\ntempfile = "3.10"\n',
        encoding="utf-8",
    )
    (root / "Cargo.lock").write_text(
        "version = 4\n\n"
        '[[package]]\nname = "demo-rs"\nversion = "0.1.0"\n'
        'dependencies = ["serde", "tempfile"]\n\n'
        '[[package]]\nname = "serde"\nversion = "1.0.210"\n'
        'source = "registry+https://github.com/rust-lang/crates.io-index"\n\n'
        '[[package]]\nname = "tempfile"\nversion = "3.10.1"\n'
        'source = "registry+https://github.com/rust-lang/crates.io-index"\n',
        encoding="utf-8",
    )

    py_dir = root / "python"
    py_dir.mkdir()
    (py_dir / "pyproject.toml").write_text(
        '[project]\nname = "demo-py"\nversion = "0.2.0"\ndependencies = ["httpx>=0.27"]\n',
        encoding="utf-8",
    )
    (py_dir / "uv.lock").write_text(
        'version = 1\nrevision = 5\nrequires-python = ">=3.12"\n\n'
        '[[package]]\nname = "demo-py"\nversion = "0.2.0"\nsource = { editable = "." }\n'
        'dependencies = [{ name = "httpx" }]\n\n'
        '[[package]]\nname = "httpx"\nversion = "0.27.2"\n'
        'source = { registry = "https://pypi.org/simple" }\n'
        'wheels = [{ url = "https://files.pythonhosted.org/httpx-0.27.2-py3-none-any.whl", '
        'hash = "sha256:abc", size = 76000, upload-time = "2026-12-30T10:00:00Z" }]\n',
        encoding="utf-8",
    )

    ts_dir = root / "web"
    ts_dir.mkdir()
    (ts_dir / "package.json").write_text(
        json.dumps(
            {
                "name": "demo-web",
                "version": "1.0.0",
                "dependencies": {"commander": "^14.0.0"},
            }
        ),
        encoding="utf-8",
    )
    (ts_dir / "package-lock.json").write_text(
        json.dumps(
            {
                "name": "demo-web",
                "version": "1.0.0",
                "lockfileVersion": 3,
                "packages": {
                    "": {
                        "name": "demo-web",
                        "version": "1.0.0",
                        "dependencies": {"commander": "^14.0.0"},
                    },
                    "node_modules/commander": {
                        "version": "14.0.2",
                        "license": "MIT",
                    },
                },
            }
        ),
        encoding="utf-8",
    )


def test_parse_duration_seconds() -> None:
    assert deps.parse_duration_seconds("30d") == 30 * 86400.0
    assert deps.parse_duration_seconds("12h") == 12 * 3600.0
    assert deps.parse_duration_seconds("15m") == 900.0
    assert deps.parse_duration_seconds("45s") == 45.0
    assert deps.parse_duration_seconds("60") == 60.0
    with pytest.raises(ValueError):
        deps.parse_duration_seconds("bogus")


def test_extract_deps_polyglot_offline(tmp_path: Path) -> None:
    repo = tmp_path / "poly"
    repo.mkdir()
    _write_polyglot_fixture(repo)
    cache_dir = tmp_path / "cache"

    now = datetime(2026, 12, 31, 12, 0, 0, tzinfo=UTC)
    graph = deps.extract_deps(
        repo,
        options=DepsOptions(
            offline=True,
            use_cargo_metadata=False,
            cache_dir=cache_dir,
            cool_off_days=14,
        ),
        now=now,
    )
    data = graph.to_dict()
    assert data["schema"] == "vizz.deps/1"
    assert set(data["ecosystems"]) == {"cargo", "npm", "pypi"}
    assert len(data["lockfiles"]) == 3
    assert "pkg:cargo/serde@1.0.210" in data["nodes"]
    assert "pkg:pypi/httpx@0.27.2" in data["nodes"]
    assert "pkg:npm/commander@14.0.2" in data["nodes"]
    # httpx uploaded 2026-12-30 -> 1.08 days old -> cool-off violation!
    assert data["metrics"]["coolOffViolationsCount"] == 1
    assert data["metrics"]["enrichmentStats"]["httpRequests"] == 0
    assert (cache_dir / "CACHEDIR.TAG").is_file()


def test_cli_deps_extract_formats_and_stdout(tmp_path: Path) -> None:
    repo = tmp_path / "poly"
    repo.mkdir()
    _write_polyglot_fixture(repo)
    cache_dir = tmp_path / "cache"

    # 1. vizz.deps/1 to file
    out_vizz = tmp_path / "out" / "deps.json"
    buf = io.StringIO()
    with redirect_stdout(buf):
        rc = cli.main(
            [
                "deps",
                "extract",
                str(repo),
                "--out",
                str(out_vizz),
                "--offline",
                "--no-cargo-metadata",
                "--cache-dir",
                str(cache_dir),
            ]
        )
    assert rc == 0
    assert out_vizz.is_file()
    parsed: dict[str, Any] = json.loads(out_vizz.read_text(encoding="utf-8"))
    assert parsed["schema"] == "vizz.deps/1"

    # 2. CycloneDX to stdout
    buf_cdx = io.StringIO()
    with redirect_stdout(buf_cdx):
        rc = cli.main(
            [
                "deps",
                "extract",
                str(repo),
                "--export",
                "cyclonedx",
                "--offline",
                "--no-cargo-metadata",
                "--cache-dir",
                str(cache_dir),
            ]
        )
    assert rc == 0
    cdx = json.loads(buf_cdx.getvalue())
    assert cdx["bomFormat"] == "CycloneDX"
    assert cdx["specVersion"] == "1.6"

    # 3. SPDX to stdout
    buf_spdx = io.StringIO()
    with redirect_stdout(buf_spdx):
        rc = cli.main(
            [
                "deps",
                "extract",
                str(repo),
                "--export",
                "spdx",
                "--ecosystems",
                "pypi,npm",
                "--offline",
                "--cache-dir",
                str(cache_dir),
            ]
        )
    assert rc == 0
    spdx = json.loads(buf_spdx.getvalue())
    assert spdx["spdxVersion"] == "SPDX-2.3"


def test_cli_deps_cache_status_prune_clear(tmp_path: Path) -> None:
    cache_dir = tmp_path / "cache"
    cache = DepsCache(cache_dir)
    cache.put("versions", "pkg:pypi/httpx@0.27.2", {"ok": True}, ecosystem="pypi")

    buf = io.StringIO()
    with redirect_stdout(buf):
        rc = cli.main(["deps", "cache", "status", "--cache-dir", str(cache_dir), "--json"])
    assert rc == 0
    st = json.loads(buf.getvalue())
    assert st["totalFiles"] == 1

    buf_prune = io.StringIO()
    with redirect_stdout(buf_prune):
        rc = cli.main(
            [
                "deps",
                "cache",
                "prune",
                "--older-than",
                "30d",
                "--cache-dir",
                str(cache_dir),
                "--json",
            ]
        )
    assert rc == 0
    assert json.loads(buf_prune.getvalue())["removedFiles"] == 0

    buf_clear = io.StringIO()
    with redirect_stdout(buf_clear):
        rc = cli.main(["deps", "cache", "clear", "--cache-dir", str(cache_dir), "--json"])
    assert rc == 0
    assert json.loads(buf_clear.getvalue())["removedFiles"] == 1


def test_cli_deps_audit_thresholds_and_cool_off(tmp_path: Path) -> None:
    repo = tmp_path / "poly"
    repo.mkdir()
    _write_polyglot_fixture(repo)
    cache_dir = tmp_path / "cache"

    # Pre-seed a cached HIGH advisory for serde@1.0.210 so --offline picks it up.
    cache = DepsCache(cache_dir)
    cache.put(
        "advisories",
        "serde@1.0.210",
        {"vulns": [{"id": "RUSTSEC-2026-9999", "modifiedUs": "2026-12-01T00:00:00.000000Z"}]},
        ecosystem="cargo",
    )
    cache.put(
        "advisories/osv",
        "RUSTSEC-2026-9999",
        {
            "id": "RUSTSEC-2026-9999",
            "aliases": ["GHSA-test-0001"],
            "summary": "Synthetic test advisory",
            "severity": "HIGH",
            "cvssScore": 7.5,
            "published": "2026-12-01T00:00:00Z",
            "modifiedUs": "2026-12-01T00:00:00.000000Z",
            "fixedVersions": ["1.0.211"],
            "references": ["https://rustsec.org/advisories/RUSTSEC-2026-9999.html"],
        },
    )

    # --fail-on high -> FAIL (exit 1)
    buf = io.StringIO()
    with redirect_stdout(buf):
        rc = cli.main(
            [
                "deps",
                "audit",
                str(repo),
                "--offline",
                "--no-cargo-metadata",
                "--fail-on",
                "high",
                "--cache-dir",
                str(cache_dir),
                "--json",
            ]
        )
    assert rc == 1
    rep = json.loads(buf.getvalue())
    assert rep["passed"] is False
    assert rep["matchingVulnerabilitiesCount"] == 1

    # --fail-on critical -> PASS (exit 0) because advisory is HIGH
    buf_crit = io.StringIO()
    with redirect_stdout(buf_crit):
        rc = cli.main(
            [
                "deps",
                "audit",
                str(repo),
                "--offline",
                "--no-cargo-metadata",
                "--fail-on",
                "critical",
                "--cache-dir",
                str(cache_dir),
                "--json",
            ]
        )
    assert rc == 0
    assert json.loads(buf_crit.getvalue())["passed"] is True

    # --fail-on-cool-off with --exempt-pkg httpx -> PASS (exit 0)
    buf_exempt = io.StringIO()
    with redirect_stdout(buf_exempt):
        rc = cli.main(
            [
                "deps",
                "audit",
                str(repo),
                "--offline",
                "--no-cargo-metadata",
                "--fail-on-cool-off",
                "--exempt-pkg",
                "httpx",
                "--cache-dir",
                str(cache_dir),
                "--json",
            ]
        )
    assert rc == 0
    assert json.loads(buf_exempt.getvalue())["coolOffViolationsCount"] == 0

    # Invalid ecosystem returns exit 2
    err = io.StringIO()
    with redirect_stderr(err):
        rc = cli.main(["deps", "extract", str(repo), "--ecosystems", "bogus", "--offline"])
    assert rc == 2


def test_evaluate_audit_unit() -> None:
    purl = make_purl("npm", "lodash", "4.17.20")
    g = DepsGraph(
        generated_at="2026-12-31T00:00:00Z",
        nodes={
            purl: DepNode(
                purl=purl,
                ecosystem="npm",
                name="lodash",
                version="4.17.20",
                runtime_reachable=True,
                advisory_ids=["GHSA-1"],
            )
        },
        advisories={"GHSA-1": Advisory(id="GHSA-1", severity="MODERATE", summary="Prototype")},
        metrics={"externalNodes": 1, "coolOffViolations": []},
    )
    ok_high, _ = deps.evaluate_audit(g, fail_on="high")
    assert ok_high is True
    ok_mod, rep_mod = deps.evaluate_audit(g, fail_on="moderate")
    assert ok_mod is False
    assert rep_mod["matchingVulnerabilitiesCount"] == 1


def test_graceful_fallback_without_lockfiles(tmp_path: Path) -> None:
    empty_repo = tmp_path / "empty-repo"
    empty_repo.mkdir()
    unlocked_repo = tmp_path / "unlocked-repo"
    unlocked_repo.mkdir()
    (unlocked_repo / "pyproject.toml").write_text(
        '[project]\nname = "demo"\nversion = "0.1.0"\ndependencies = ["requests"]\n',
        encoding="utf-8",
    )
    (unlocked_repo / "package.json").write_text(
        '{"name": "demo", "dependencies": {"lodash": "^4.17.21"}}\n',
        encoding="utf-8",
    )
    cache_dir = tmp_path / "cache"

    # Empty repository returns a valid empty graph with zero HTTP calls
    g_empty = deps.extract_deps(empty_repo, options=DepsOptions(cache_dir=cache_dir))
    assert g_empty.lockfiles == []
    assert g_empty.nodes == {}
    assert g_empty.metrics["enrichmentStats"]["httpRequests"] == 0
    assert any("No supported lockfiles found" in w for w in g_empty.warnings)

    # Unlocked-manifest repository emits a clear non-fatal warning naming the manifests
    g_unlocked = deps.extract_deps(unlocked_repo, options=DepsOptions(cache_dir=cache_dir))
    assert g_unlocked.lockfiles == []
    assert g_unlocked.nodes == {}
    assert g_unlocked.metrics["enrichmentStats"]["httpRequests"] == 0
    assert any(
        "unlocked manifest(s)" in w and "package.json" in w and "pyproject.toml" in w
        for w in g_unlocked.warnings
    )

    # CLI extract and audit both succeed cleanly on an unlocked repo
    buf_ext = io.StringIO()
    with redirect_stdout(buf_ext):
        rc = cli.main(["deps", "extract", str(unlocked_repo), "--cache-dir", str(cache_dir)])
    assert rc == 0
    payload = json.loads(buf_ext.getvalue())
    assert payload["schema"] == "vizz.deps/1"
    assert payload["lockfiles"] == []
    assert payload["nodes"] == {}
    assert payload["warnings"]

    buf_aud = io.StringIO()
    with redirect_stdout(buf_aud):
        rc = cli.main(
            [
                "deps",
                "audit",
                str(unlocked_repo),
                "--fail-on",
                "low",
                "--fail-on-cool-off",
                "--cache-dir",
                str(cache_dir),
                "--json",
            ]
        )
    assert rc == 0
    assert json.loads(buf_aud.getvalue())["passed"] is True
