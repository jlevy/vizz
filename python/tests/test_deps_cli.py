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
from vizz.deps.http_pool import HttpResponse, RateLimitedHttpPool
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
    # Offline mode must not lazily create cache directory or CACHEDIR.TAG (A14 & PR #54 A5)
    assert not cache_dir.exists()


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

    # Pre-seed complete offline cache so --offline audit verifies all 4 external packages.
    cache = DepsCache(cache_dir)
    cache.put(
        "advisories",
        "serde@1.0.210",
        {"vulns": [{"id": "RUSTSEC-2026-9999", "modifiedUs": "2026-12-01T00:00:00.000000Z"}]},
        ecosystem="cargo",
    )
    cache.put("advisories", "tempfile@3.10.1", {"vulns": []}, ecosystem="cargo")
    cache.put("advisories", "httpx@0.27.2", {"vulns": []}, ecosystem="pypi")
    cache.put("advisories", "commander@14.0.2", {"vulns": []}, ecosystem="npm")
    for eco, key in (
        ("cargo", "serde@1.0.210"),
        ("cargo", "tempfile@3.10.1"),
        ("npm", "commander@14.0.2"),
    ):
        cache.put(
            "versions",
            key,
            {"found": True, "publishedAt": "2025-01-01T00:00:00Z"},
            ecosystem=eco,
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
    err_aud = io.StringIO()
    with redirect_stdout(buf_aud), redirect_stderr(err_aud):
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
    aud_rep = json.loads(buf_aud.getvalue())
    assert aud_rep["passed"] is True
    assert aud_rep["incomplete"] is False
    assert aud_rep["warnings"]
    assert "unlocked manifest(s)" in err_aud.getvalue()


def test_cli_deps_audit_fails_closed_on_corrupt_lockfile_and_incomplete_enrichment(
    tmp_path: Path,
) -> None:
    """A2 & B4: audit fails closed on corrupt lockfiles, cold offline cache, and network errors."""
    # 1. Corrupt package-lock.json must fail closed and emit warnings to JSON + stderr
    corrupt_repo = tmp_path / "corrupt"
    corrupt_repo.mkdir()
    (corrupt_repo / "package-lock.json").write_text("{CORRUPT JSON", encoding="utf-8")
    out_c = io.StringIO()
    err_c = io.StringIO()
    with redirect_stdout(out_c), redirect_stderr(err_c):
        rc = cli.main(
            [
                "deps",
                "audit",
                str(corrupt_repo),
                "--offline",
                "--fail-on",
                "low",
                "--cache-dir",
                str(tmp_path / "cache-corrupt"),
                "--json",
            ]
        )
    assert rc == 1
    rep_c = json.loads(out_c.getvalue())
    assert rep_c["passed"] is False
    assert rep_c["incomplete"] is True
    assert rep_c["incompleteReasons"]
    assert any("Failed to parse package-lock.json" in w for w in rep_c["warnings"])
    assert "Failed to parse package-lock.json" in err_c.getvalue()

    # 2. Cold offline cache fails closed on --fail-on and --fail-on-cool-off; --allow-incomplete overrides
    repo = tmp_path / "poly"
    repo.mkdir()
    _write_polyglot_fixture(repo)
    cold_cache = tmp_path / "cold-cache"

    out_cold = io.StringIO()
    err_cold = io.StringIO()
    with redirect_stdout(out_cold), redirect_stderr(err_cold):
        rc_cold = cli.main(
            [
                "deps",
                "audit",
                str(repo),
                "--offline",
                "--fail-on",
                "high",
                "--cache-dir",
                str(cold_cache),
                "--json",
            ]
        )
    assert rc_cold == 1
    rep_cold = json.loads(out_cold.getvalue())
    assert rep_cold["passed"] is False
    assert rep_cold["incomplete"] is True
    assert not cold_cache.exists()

    out_allow = io.StringIO()
    with redirect_stdout(out_allow), redirect_stderr(io.StringIO()):
        rc_allow = cli.main(
            [
                "deps",
                "audit",
                str(repo),
                "--offline",
                "--fail-on",
                "high",
                "--allow-incomplete",
                "--cache-dir",
                str(cold_cache),
                "--json",
            ]
        )
    assert rc_allow == 0
    rep_allow = json.loads(out_allow.getvalue())
    assert rep_allow["passed"] is True
    assert rep_allow["incomplete"] is True

    # 3. Simulated upstream OSV + deps.dev HTTP 500 fails closed
    class _FailingTransport:
        def request(
            self,
            method: str,
            url: str,
            *,
            headers: Any,
            body: bytes | None,
            timeout: float,
        ) -> HttpResponse:
            del method, url, headers, body, timeout
            return HttpResponse(status=500, headers={}, body=b"down", wire_bytes=4)

    pool = RateLimitedHttpPool(
        transport=_FailingTransport(), max_retries=0, sleep_fn=lambda _s: None
    )
    g_fail = deps.extract_deps(
        repo,
        options=DepsOptions(offline=False, cache_dir=tmp_path / "fail-cache"),
        pool=pool,
    )
    passed_osv, rep_osv = deps.evaluate_audit(g_fail, fail_on="high")
    assert passed_osv is False
    assert rep_osv["incomplete"] is True
    passed_cool, rep_cool = deps.evaluate_audit(g_fail, fail_on_cool_off=True)
    assert passed_cool is False
    assert rep_cool["incomplete"] is True

    # 4. `vizz deps extract --out <path>` prints warnings to stderr
    out_file = tmp_path / "extracted.json"
    err_ext = io.StringIO()
    with redirect_stdout(io.StringIO()), redirect_stderr(err_ext):
        rc_ext = cli.main(
            [
                "deps",
                "extract",
                str(corrupt_repo),
                "--out",
                str(out_file),
                "--offline",
                "--cache-dir",
                str(tmp_path / "ext-cache"),
            ]
        )
    assert rc_ext == 0
    assert "warning:" in err_ext.getvalue()

    # 5. Verify --cargo-metadata and --no-cargo-metadata BooleanOptionalAction flags (B1)
    with redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
        rc_opt_out = cli.main(
            [
                "deps",
                "extract",
                str(repo),
                "--offline",
                "--no-cargo-metadata",
                "--cache-dir",
                str(tmp_path / "flag-cache-1"),
            ]
        )
        rc_opt_in = cli.main(
            [
                "deps",
                "extract",
                str(repo),
                "--offline",
                "--cargo-metadata",
                "--cache-dir",
                str(tmp_path / "flag-cache-2"),
            ]
        )
    assert rc_opt_out == 0
    assert rc_opt_in == 0

    # 6. Deeply nested YAML lockfile triggers ValueError caught cleanly as parse failure (B5)
    nested_repo = tmp_path / "nested-yaml"
    nested_repo.mkdir()
    (nested_repo / "pnpm-lock.yaml").write_text("a: " + "[" * 200 + "]" * 200, encoding="utf-8")
    g_nested = deps.extract_deps(
        nested_repo, options=DepsOptions(offline=True, cache_dir=tmp_path / "nested-cache")
    )
    assert g_nested.metrics["parseFailures"] == 1
    assert any("Failed to parse pnpm-lock.yaml" in w for w in g_nested.warnings)


def test_cli_deps_cache_readonly_status_and_oserror_exit_2(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A14: cache status does not create missing dir; OSError returns exit 2."""
    absent = tmp_path / "does-not-exist"
    out = io.StringIO()
    with redirect_stdout(out):
        rc = cli.main(["deps", "cache", "status", "--cache-dir", str(absent), "--json"])
    assert rc == 0
    assert json.loads(out.getvalue())["totalFiles"] == 0
    assert not absent.exists()

    def boom(_self: DepsCache) -> dict[str, Any]:
        raise PermissionError("read-only cache filesystem")

    monkeypatch.setattr(DepsCache, "clear", boom)
    err = io.StringIO()
    with redirect_stderr(err):
        rc_err = cli.main(["deps", "cache", "clear", "--cache-dir", str(absent)])
    assert rc_err == 2
    assert "read-only cache filesystem" in err.getvalue()


def test_extract_deps_dispatches_extra_lockfiles_and_auto_exempt(tmp_path: Path) -> None:
    repo = tmp_path / "extra"
    repo.mkdir()
    (repo / "uv.toml").write_text(
        '[exclude-newer-package]\nhttpx = "2026-12-30T00:00:00Z"\n',
        encoding="utf-8",
    )
    (repo / "pyproject.toml").write_text(
        '[project]\nname = "demo"\nversion = "0.1.0"\ndependencies = ["httpx>=0.27"]\n',
        encoding="utf-8",
    )
    (repo / "uv.lock").write_text(
        "version = 1\nrevision = 5\n\n"
        '[[package]]\nname = "demo"\nversion = "0.1.0"\nsource = { editable = "." }\n'
        'dependencies = [{ name = "httpx" }]\n\n'
        '[[package]]\nname = "httpx"\nversion = "0.27.2"\n'
        'source = { registry = "https://pypi.org/simple" }\n'
        'wheels = [{ url = "https://files.pythonhosted.org/httpx-0.27.2-py3-none-any.whl", '
        'hash = "sha256:abc", size = 76000, upload-time = "2026-12-30T10:00:00Z" }]\n',
        encoding="utf-8",
    )
    (repo / "bun.lock").write_text(
        '{\n  "lockfileVersion": 1,\n  "workspaces": { "": { "name": "web", "dependencies": { "ms": "^2.1.3" } } },\n'
        '  "packages": { "ms": ["ms@2.1.3", "", {}, "sha512-abc"] }\n}\n',
        encoding="utf-8",
    )

    now = datetime(2026, 12, 31, 12, 0, 0, tzinfo=UTC)
    cache_dir = tmp_path / "cache"
    g_auto = deps.extract_deps(
        repo,
        options=DepsOptions(offline=True, cache_dir=cache_dir, auto_exempt=True),
        now=now,
    )
    assert "pkg:npm/ms@2.1.3" in g_auto.nodes
    assert g_auto.metrics["coolOffViolationsCount"] == 0

    g_no_auto = deps.extract_deps(
        repo,
        options=DepsOptions(offline=True, cache_dir=cache_dir, auto_exempt=False),
        now=now,
    )
    assert g_no_auto.metrics["coolOffViolationsCount"] == 1


def test_cli_deps_explore_json_and_html(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    purl = make_purl("npm", "express", "5.3.0")
    fake_graph = DepsGraph(
        generated_at="2026-12-31T00:00:00Z",
        repo_name="npm:express@5.3.0",
        ecosystems=["npm"],
        roots=[purl],
        nodes={
            purl: DepNode(
                purl=purl,
                ecosystem="npm",
                name="express",
                version="5.3.0",
                is_root=True,
                depth=0,
                runtime_reachable=True,
                scopes=["runtime"],
                licenses=["MIT"],
            )
        },
        metrics={"totalNodes": 1, "externalNodes": 1, "totalEdges": 0},
    )

    def _fake_resolve(spec: str, **_kwargs: Any) -> DepsGraph:
        assert spec == "npm:express@5.3.0"
        return fake_graph

    monkeypatch.setattr(deps, "resolve_remote_package", _fake_resolve)

    buf = io.StringIO()
    with redirect_stdout(buf):
        rc = cli.main(["deps", "explore", "npm:express@5.3.0", "--json", "--offline"])
    assert rc == 0
    parsed = json.loads(buf.getvalue())
    assert parsed["schema"] == "vizz.deps/1"
    assert purl in parsed["nodes"]

    out_html = tmp_path / "express-deps.html"
    buf_html = io.StringIO()
    with redirect_stdout(buf_html):
        rc = cli.main(
            [
                "deps",
                "explore",
                "npm:express@5.3.0",
                "--out",
                str(out_html),
                "--offline",
                "--sizes",
                "--check-updates",
            ]
        )
    assert rc == 0
    assert out_html.is_file()
    assert "vizz-deps-data" in out_html.read_text(encoding="utf-8")


def test_cli_deps_explore_rejects_json_and_serve_together() -> None:
    """A17: --json and --serve are mutually exclusive on `vizz deps explore`."""
    err = io.StringIO()
    with redirect_stderr(err), pytest.raises(SystemExit) as exc_info:
        cli.main(["deps", "explore", "npm:express@5.3.0", "--json", "--serve"])
    assert exc_info.value.code == 2
    assert "--serve" in err.getvalue()
    assert "--json" in err.getvalue()
