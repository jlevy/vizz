"""Tests for the repo-agnostic vizz.dossier/2 extractor."""

from __future__ import annotations

import base64
import copy
import gzip
import importlib
import json
import os
import re
import subprocess
import time
from pathlib import Path
from typing import Any, cast

import pytest

import vizz
from vizz import cli, fdu_graph

bd: Any = importlib.import_module("vizz.build_dossier")
ed: Any = importlib.import_module("vizz.extract_dossier")

TESTS_DIR = Path(__file__).resolve().parent
VIZZ_ROOT = TESTS_DIR.parents[1]
FDU_ROOT = VIZZ_ROOT.parent / "fdu"
OVERLAY_PATH = VIZZ_ROOT / "explorations" / "repo-dossier" / "vizz_overlay.json"

REQUIRED_TOP_KEYS = {
    "schema",
    "generatedAt",
    "repo",
    "kpis",
    "languages",
    "roles",
    "population",
    "locSummary",
    "dirTree",
    "recency",
    "gitHistory",
    "recentCommits",
    "shockwaves",
    "depthProfile",
    "githubPulls",
    "readme",
    "collections",
    "packages",
    "seams",
    "profile",
    "zones",
    "groups",
    "files",
    "edges",
    "docsCatalog",
    "complexityAudit",
    "annotations",
    "diagnostics",
    "overlay",
    "fileContentsGzB64",
}

CANONICAL_ROLES = {
    "authored-source",
    "test",
    "doc",
    "config-ci",
    "fixture",
    "generated-harness",
}


def _decode_embedded(b64_payload: str) -> dict[str, str]:
    raw = gzip.decompress(base64.b64decode(b64_payload))
    data: Any = json.loads(raw.decode("utf-8"))
    assert isinstance(data, dict)
    typed_data = cast("dict[Any, Any]", data)
    return {str(k): str(v) for k, v in typed_data.items()}


@pytest.fixture(scope="module")
def vizz_dossier() -> dict[str, Any]:
    return ed.extract_dossier(VIZZ_ROOT, overlay_path=OVERLAY_PATH, include_github=False)


def test_vizz_schema_and_kpis(vizz_dossier: dict[str, Any]) -> None:
    assert REQUIRED_TOP_KEYS.issubset(vizz_dossier.keys())
    assert vizz_dossier["schema"] == "vizz.dossier/2"
    # Verify full JSON round-trip
    roundtripped = json.loads(json.dumps(vizz_dossier))
    assert roundtripped["schema"] == "vizz.dossier/2"

    repo = vizz_dossier["repo"]
    assert repo["name"] == "vizz"
    assert repo["fullName"] == "jlevy/vizz"
    assert repo["license"] == "AGPL-3.0-or-later"
    assert repo["headSha"]
    assert repo["social"]["available"] is False
    assert "VizDoc" in repo["description"]

    k = vizz_dossier["kpis"]
    assert k["totalFiles"] >= 140
    assert k["totalSymbols"] >= 2000
    assert k["codeCycles"] == 0
    assert k["docLinkCycles"] >= 1
    assert k["commits"] >= 50
    assert k["authors"] >= 1
    assert k["prMerges"] >= 8
    assert k["ciJobs"] >= 4
    assert k["fixtureFiles"] >= 1
    assert k["harnessFiles"] >= 20

    role_files = sum(r["files"] for r in vizz_dossier["roles"])
    role_loc = sum(r["loc"] for r in vizz_dossier["roles"])
    assert role_files == k["totalFiles"]
    assert role_loc == k["totalLoc"]
    assert {r["id"] for r in vizz_dossier["roles"]} == CANONICAL_ROLES


def test_vizz_languages_git_history_and_packages(vizz_dossier: dict[str, Any]) -> None:
    langs = {x["family"]: x for x in vizz_dossier["languages"]}
    assert vizz_dossier["languages"][0]["family"] in {"javascript", "python"}
    assert {"javascript", "python"} <= {x["family"] for x in vizz_dossier["languages"][:2]}
    assert langs["python"]["authoredLoc"] > 10_000
    assert langs["shell"]["authoredLoc"] == 0
    assert langs["shell"]["harnessLoc"] > 2000
    assert langs["rust"]["authoredLoc"] == 0
    assert langs["rust"]["fixtureLoc"] > 100
    for lang in vizz_dossier["languages"]:
        assert lang["colorLight"].startswith("#")
        assert lang["colorDark"].startswith("#")

    gh = vizz_dossier["gitHistory"]
    assert gh["totalCommits"] >= 50
    assert gh["bucketUnit"] not in {"none", "month"}
    assert 4 <= len(gh["river"]["labels"]) <= 20
    assert gh["river"]["series"]
    assert len(gh["river"]["deltaSeries"]) == len(gh["river"]["series"])
    assert len(gh["river"]["bucketCommits"]) == len(gh["river"]["labels"])
    assert sum(gh["river"]["bucketCommits"]) == gh["totalCommits"]
    for s, ds in zip(gh["river"]["series"], gh["river"]["deltaSeries"], strict=True):
        assert len(s["values"]) == len(gh["river"]["labels"])
        assert ds["id"] == s["id"]
        assert ds["colorLight"] == s["colorLight"]
        assert ds["colorDark"] == s["colorDark"]
        assert len(ds["values"]) == len(gh["river"]["labels"])
        assert all(v >= 0 for v in ds["values"])
    assert any(m["kind"] == "init" for m in gh["milestones"])
    assert any(m["kind"] == "pr-merge" for m in gh["milestones"])
    for m in gh["milestones"]:
        assert isinstance(m["bucketIdx"], int)
        assert 0 <= m["bucketIdx"] < len(gh["river"]["labels"])
    assert next(m for m in gh["milestones"] if m["kind"] == "init")["bucketIdx"] == 0

    pkgs = {p["id"]: p for p in vizz_dossier["packages"]}
    for expected in (
        "python",
        "typescript",
        "metabrowser-atlas",
        "metabrowser-vizdoc",
        "devtools",
        "explorations",
        "docs",
    ):
        assert expected in pkgs
    assert pkgs["docs"]["docFiles"] >= 5
    assert pkgs["docs"]["docLoc"] >= 1000
    ts_pkg = pkgs["typescript"]
    assert len(ts_pkg["exportedFiles"]) >= 32
    assert len(ts_pkg["unexportedFiles"]) >= 13
    assert ts_pkg["wrapperFiles"] >= 24
    assert ts_pkg["supplyChain"]["coolOff"] == "14 days"
    assert ts_pkg["supplyChain"]["ignoreScripts"] is True
    assert pkgs["python"]["supplyChain"]["coolOff"] == "14 days"
    assert pkgs["python"]["maturity"] == "alpha-verified"
    assert pkgs["python"]["provenance"] == "curated"
    assert pkgs["metabrowser-atlas"]["maturity"] == "contract-only"


def test_vizz_edges_seams_docs_and_complexity_audit(vizz_dossier: dict[str, Any]) -> None:
    code_edges = vizz_dossier["edges"]["code"]
    doc_edges = vizz_dossier["edges"]["doc"]
    code_kinds = {e["k"] for e in code_edges}
    assert {"static-import", "cjs-facade", "browser-global", "build-seam"}.issubset(code_kinds)
    assert all(e["cyc"] == 0 for e in code_edges)
    assert any(e["privatePiercing"] for e in code_edges)
    assert any(e["cyc"] == 1 for e in doc_edges)

    seams = {(s["from"], s["to"], s["classification"]) for s in vizz_dossier["seams"]}
    assert ("python", "typescript", "clean-piercing") in seams
    assert ("metabrowser-atlas", "python", "private-piercing") in seams
    assert ("metabrowser-atlas", "typescript", "declared-seam") in seams
    assert ("python", "ext:fdu", "external") in seams

    files_by_path = {f["path"]: f for f in vizz_dossier["files"]}
    for idx, f in enumerate(vizz_dossier["files"]):
        assert f["i"] == idx
        assert f["tangleIndex"] == f["inCode"] * f["outCode"]
        assert len(f["symbols"]) <= ed.MAX_SYMBOLS_PER_FILE
        # Pure structural base layer: files must NOT be stamped with blunt per-file verdicts.
        assert f["complexityBalance"] is None
        assert isinstance(f["isWrapper"], bool)
        assert isinstance(f["schemaKeys"], list)

    assert files_by_path["typescript/src/vizdoc.mjs"]["isWrapper"] is True
    assert files_by_path["typescript/src/vizdoc.js"]["isWrapper"] is False
    assert "project" in files_by_path["python/pyproject.toml"]["schemaKeys"]

    # Uneven spatial annotations sit only where real structural contours warrant nuance
    annotations = vizz_dossier["annotations"]
    assert 8 <= len(annotations) <= 18
    ann_by_id = {a["id"]: a for a in annotations}
    assert ann_by_id["ann-vizdoc-essential"]["posture"] == "essential-core"
    assert ann_by_id["ann-atlas-data-fixtures"]["posture"] == "possible-accidental"
    assert ann_by_id["ann-hatch-clean-piercing"]["posture"] == "clean-piercing"
    assert ann_by_id["ann-sidekick-piercing"]["posture"] == "boundary-friction"
    assert len(ann_by_id["ann-quad-ceremony"]["targets"]) >= 24
    # Every path cited in curated vizz_overlay.json must exist on disk (no stale deleted targets)
    raw_overlay = json.loads(OVERLAY_PATH.read_text(encoding="utf-8"))
    for ann in raw_overlay["annotations"]:
        for rel_target in ann.get("targets", []):
            assert (VIZZ_ROOT / rel_target).exists(), f"stale overlay target: {rel_target}"
    for rp in raw_overlay.get("readingPath", []):
        assert (VIZZ_ROOT / rp["path"]).exists(), f"stale readingPath entry: {rp['path']}"
    # Replaced heuristic IDs must not duplicate curated entries
    assert "h-pierce-metabrowser-atlas-python" not in ann_by_id
    assert "h-tangle-serve.py" not in ann_by_id
    # Majority of ordinary files remain completely un-stamped
    annotated_paths = {p for a in annotations for p in a["targets"]}
    assert len(annotated_paths) < len(vizz_dossier["files"]) * 0.55

    audit = vizz_dossier["complexityAudit"]
    unwired_paths = {u["path"] for u in audit["unwiredExports"]}
    # Promoted typescript/src/dossier_app.js is now a shipping core caller of plate_registry.js.
    assert "typescript/src/plate_registry.js" not in unwired_paths
    assert "typescript/src/vizdoc.js" not in unwired_paths

    piercings = audit["privatePiercings"]
    assert not any(p["fromPath"].endswith("build_dossier.py") for p in piercings)
    assert any(
        p["fromPath"] == "plugins/metabrowser-atlas/sidekick.py" and p["module"] == "vizz._assets"
        for p in piercings
    )
    serve_piercing = next(
        p
        for p in piercings
        if p["fromPath"] == "plugins/metabrowser-atlas/sidekick.py" and p["module"] == "vizz.serve"
    )
    assert "_HttpError" in serve_piercing["symbols"]
    assert len(serve_piercing["symbols"]) >= 4

    tangle_paths = {t["path"] for t in audit["tangleHotspots"]}
    assert "python/src/vizz/atlas_data.py" in tangle_paths
    assert "python/src/vizz/serve.py" in tangle_paths

    docs_by_path = {d["path"]: d for d in vizz_dossier["docsCatalog"]}
    assert docs_by_path["docs/design-principles.md"]["inLinks"] >= 5
    assert docs_by_path["docs/design-principles.md"]["hasGuidelinesFooter"] is True
    assert docs_by_path["README.md"]["staleFindings"] == []
    assert all("`" not in d["title"] for d in vizz_dossier["docsCatalog"])

    sev_rank = {"high": 0, "warn": 1, "info": 2}
    ranks = [sev_rank[d["severity"]] for d in vizz_dossier["diagnostics"]]
    assert ranks == sorted(ranks)
    diag_ids = {d["id"] for d in vizz_dossier["diagnostics"]}
    assert "unwired-export-plate_registry.js" not in diag_ids
    assert "doc-link-cycles-isolated" in diag_ids

    embedded = _decode_embedded(vizz_dossier["fileContentsGzB64"])
    assert "README.md" in embedded
    assert not any(ed._is_secret_path(p) for p in embedded)


def test_synthetic_mini_repo_all_detectors(tmp_path: Path) -> None:
    repo = tmp_path / "mini"
    repo.mkdir()

    # Config, CI, secrets, harness, fixtures
    (repo / "LICENSE").write_text("MIT License\nPermission is hereby granted, free of charge.\n")
    (repo / ".env").write_text("API_KEY=supersecret\n")
    (repo / ".github" / "workflows").mkdir(parents=True)
    (repo / ".github" / "workflows" / "ci.yml").write_text(
        "name: CI\non: [push]\njobs:\n  # comment\n  lint:\n    runs-on: ubuntu-latest\n"
        "  test:\n    runs-on: ubuntu-latest\n"
    )
    (repo / ".claude" / "hooks").mkdir(parents=True)
    (repo / ".claude" / "hooks" / "agent.sh").write_text("#!/bin/sh\necho hi\n")
    (repo / "generated_note.md").write_text("<!-- DO NOT EDIT: generated -->\n# Auto\n")

    # Docs with mutual cycle + stale "planned" claim
    (repo / "README.md").write_text(
        "# Mini\n\nSee [Guide](docs/guide.md). Also planned `minicli deploy` and planned `rust/`.\n\n"
        "<!-- common-doc-guidelines.md -->\n"
    )
    (repo / "docs").mkdir()
    (repo / "docs" / "guide.md").write_text(
        "# `Guide` for `minilib`\n\nBack to [README](../README.md).\n"
    )

    # Python package + sibling plugin piercing private internals
    (repo / "pypkg" / "src" / "minilib").mkdir(parents=True)
    (repo / "pypkg" / "pyproject.toml").write_text(
        '[project]\nname = "minilib"\nversion = "0.2.0"\ndescription = "Mini demo"\n'
        'dependencies = ["rich>=13"]\n\n[project.scripts]\nminicli = "minilib.cli:main"\n'
    )
    (repo / "pypkg" / "src" / "minilib" / "__init__.py").write_text('"""Mini lib."""\n')
    (repo / "pypkg" / "src" / "minilib" / "_internal.py").write_text(
        "def secret_fn():\n    return 1\n"
    )
    (repo / "pypkg" / "src" / "minilib" / "cli.py").write_text(
        '"""CLI."""\nimport argparse\nfrom minilib._internal import secret_fn\n\n'
        "def _private_helper():\n    return secret_fn()\n\n"
        "def main():\n    p = argparse.ArgumentParser()\n    sub = p.add_subparsers()\n"
        '    sub.add_parser("deploy")\n'
    )
    (repo / "pypkg" / "tests").mkdir()
    (repo / "pypkg" / "tests" / "test_cli.py").write_text(
        "from minilib import cli\ndef test_ok():\n    assert cli._private_helper() == 1\n"
    )
    (repo / "pypkg" / "tests" / "fixtures").mkdir()
    (repo / "pypkg" / "tests" / "fixtures" / "sample.rs").write_text("pub fn demo() -> i32 { 1 }\n")

    (repo / "plugins" / "ext").mkdir(parents=True)
    (repo / "plugins" / "ext" / "plugin.toml").write_text(
        '[plugin]\nid = "ext"\nname = "Ext Plugin"\nversion = "0.1.0"\n'
        'entry = "index.js"\nextra_scripts = ["used.js"]\n'
    )
    (repo / "plugins" / "ext" / "index.js").write_text("const u = globalThis.UsedLib;\n")
    (repo / "plugins" / "ext" / "adapter.py").write_text(
        "from minilib import cli\nfrom minilib._internal import secret_fn\n"
        "def run():\n    return cli._private_helper() + secret_fn()\n"
    )

    # JS package with exports, unwired module, ESM facade, and co-producer globals (must NOT cycle!)
    (repo / "web" / "src").mkdir(parents=True)
    (repo / "web" / "package.json").write_text(
        json.dumps(
            {
                "name": "@mini/web",
                "version": "0.1.0",
                "private": True,
                "exports": {
                    "./used": {"require": "./src/used.js", "import": "./src/used.mjs"},
                    "./unused": {"require": "./src/unused.js", "import": "./src/unused.mjs"},
                },
            }
        )
    )
    (repo / "web" / "src" / "used.js").write_text(
        "const UsedLib = { run() {} };\nwindow.UsedLib = UsedLib;\nmodule.exports = UsedLib;\n"
    )
    (repo / "web" / "src" / "used.mjs").write_text(
        'import { createRequire } from "node:module";\n'
        'const require = createRequire(import.meta.url);\nexport default require("./used.js");\n'
    )
    (repo / "web" / "src" / "unused.js").write_text(
        "const UnusedLib = { noop() {} };\nwindow.UnusedLib = UnusedLib;\nmodule.exports = UnusedLib;\n"
    )
    (repo / "web" / "src" / "unused.mjs").write_text(
        'import { createRequire } from "node:module";\n'
        'const require = createRequire(import.meta.url);\nexport default require("./unused.js");\n'
    )
    (repo / "web" / "src" / "view_a.js").write_text(
        "window.SharedViews = window.SharedViews || {};\nSharedViews.a = () => UsedLib.run();\n"
    )
    (repo / "web" / "src" / "view_b.js").write_text(
        "window.SharedViews = window.SharedViews || {};\nSharedViews.b = () => SharedViews.a();\n"
    )
    (repo / "web" / "src" / "app.js").write_text("SharedViews.a(); SharedViews.b();\n")

    # Non-git extraction first: verifies graceful non-git fallback
    d = ed.extract_dossier(repo, overlay_path=None, include_github=False)
    assert d["schema"] == "vizz.dossier/2"
    assert d["overlay"] is None
    assert d["repo"]["license"] == "MIT"
    assert d["kpis"]["ciJobs"] == 2
    assert d["kpis"]["commits"] == 0
    assert d["gitHistory"]["bucketUnit"] == "none"
    assert d["kpis"]["codeCycles"] == 0
    assert d["kpis"]["docLinkCycles"] == 1
    assert d["kpis"]["harnessFiles"] == 2
    assert d["kpis"]["fixtureFiles"] == 1

    # Unwired export surfaces ONLY unused.js (not used.js), plus heuristic annotations without overlay
    unwired_paths = [u["path"] for u in d["complexityAudit"]["unwiredExports"]]
    assert unwired_paths == ["web/src/unused.js"]
    assert any(
        a["id"] == "h-unwired-unused.js" and a["posture"] == "possible-accidental"
        for a in d["annotations"]
    )
    assert any(
        a["scope"] == "seam" and a["posture"] == "boundary-friction" for a in d["annotations"]
    )
    assert all(f["complexityBalance"] is None for f in d["files"])

    # Verify Fontset/v1 default (Public offline fallback) and legacy KPress fonts_dir fallback
    empty_font_cache = tmp_path / "empty-font-cache"
    html_public_fallback = bd.render_dossier_html(d, font_cache=empty_font_cache)
    assert "--font-sans-ex-height: 0.526;" in html_public_fallback

    fonts_dir = tmp_path / "fonts"
    fonts_dir.mkdir()
    (fonts_dir / "source-sans-3-latin-wght-normal.woff2").write_bytes(b"wOF2-sans-stub")
    (fonts_dir / "pt-serif-latin-400-normal.woff2").write_bytes(b"wOF2-serif-stub")
    html_with_fonts = bd.render_dossier_html(
        d, fontset="kpress", font_cache=empty_font_cache, fonts_dir=fonts_dir
    )
    assert 'font-family: "Source Sans 3 Variable"' in html_with_fonts
    assert 'font-family: "PT Serif"' in html_with_fonts
    assert "data:font/woff2;base64," in html_with_fonts

    # Private piercings surface ONLY cross-package adapter.py (not same-package cli.py or test_cli.py)
    piercings = d["complexityAudit"]["privatePiercings"]
    assert all(p["fromPath"] == "plugins/ext/adapter.py" for p in piercings)
    assert any(p["module"] == "minilib._internal" for p in piercings)
    assert any(
        p["module"] == "minilib.cli" and "_private_helper" in p["symbols"] for p in piercings
    )

    # Stale doc catches shipped `minicli deploy`, ignores unshipped `rust/`
    readme = next(doc for doc in d["docsCatalog"] if doc["path"] == "README.md")
    assert readme["hasGuidelinesFooter"] is True
    assert len(readme["staleFindings"]) == 1
    assert "minicli deploy" in readme["staleFindings"][0]["phrase"]
    guide_doc = next(doc for doc in d["docsCatalog"] if doc["path"] == "docs/guide.md")
    assert guide_doc["title"] == "Guide for minilib"
    docs_pkg = next(p for p in d["packages"] if p["id"] == "docs")
    assert docs_pkg["docFiles"] == 1
    assert docs_pkg["docLoc"] > 0

    # Secrets excluded from embedded file archive
    embedded = _decode_embedded(d["fileContentsGzB64"])
    assert ".env" not in embedded
    assert "README.md" in embedded

    # CLI write test
    out_json = tmp_path / "out" / "mini.dossier.json"
    rc = ed.main([str(repo), "--out", str(out_json), "--no-github"])
    assert rc == 0
    assert json.loads(out_json.read_text(encoding="utf-8"))["schema"] == "vizz.dossier/2"

    # Quick real git commit test on the synthetic repo
    subprocess.run(["git", "init", "-q"], cwd=repo, check=True)
    subprocess.run(["git", "config", "user.email", "test@example.com"], cwd=repo, check=True)
    subprocess.run(["git", "config", "user.name", "Test User"], cwd=repo, check=True)
    subprocess.run(["git", "add", "."], cwd=repo, check=True)
    subprocess.run(["git", "commit", "-q", "-m", "Initial commit"], cwd=repo, check=True)
    d_git = ed.extract_dossier(repo, include_github=False)
    assert d_git["kpis"]["commits"] == 1
    assert d_git["kpis"]["authors"] == 1
    assert d_git["repo"]["headSha"]
    assert d_git["gitHistory"]["river"]["bucketCommits"] == [1]
    assert len(d_git["gitHistory"]["river"]["deltaSeries"]) == len(
        d_git["gitHistory"]["river"]["series"]
    )
    assert d_git["gitHistory"]["milestones"][0]["bucketIdx"] == 0


def test_render_dossier_html_escapes_html5_script_breakouts(vizz_dossier: dict[str, Any]) -> None:
    hostile = "<!-- <script>alert(1)</script> --> </ScRiPt> </StYlE>"
    mutated = copy.deepcopy(vizz_dossier)
    mutated["repo"]["name"] = hostile
    mutated["repo"]["fullName"] = f"org/{hostile}"
    mutated["repo"]["description"] = hostile
    if isinstance(mutated.get("overlay"), dict):
        mutated["overlay"]["purpose"]["summary"] = hostile
    if mutated.get("docsCatalog"):
        mutated["docsCatalog"][0]["title"] = hostile

    rendered = bd.render_dossier_html(mutated)
    # Exactly the 3 template <script>...</script> blocks must appear; zero injected tags.
    assert len(re.findall(r"<script\b", rendered, flags=re.IGNORECASE)) == 3
    assert len(re.findall(r"</script", rendered, flags=re.IGNORECASE)) == 3
    assert "<!-- <script>" not in rendered
    assert "</ScRiPt>" not in rendered
    assert bd._safe_inline_script("x</ScRiPt>y</script>z") == r"x<\/ScRiPt>y<\/script>z"
    assert bd._safe_inline_style("x</StYlE>y</style>z") == r"x<\/StYlE>y<\/style>z"


def test_malformed_manifests_do_not_crash(tmp_path: Path) -> None:
    repo = tmp_path / "malformed"
    repo.mkdir()
    (repo / "README.md").write_text("# Malformed Manifests\n")

    (repo / "web").mkdir()
    (repo / "web" / "package.json").write_text(
        json.dumps(
            {
                "name": "bad-web",
                "dependencies": ["bad"],
                "devDependencies": "oops",
                "exports": 123,
                "description": ["not-a-string"],
            }
        )
    )
    (repo / "web" / "index.js").write_text("export const x = 1;\n")

    (repo / "py").mkdir()
    (repo / "py" / "pyproject.toml").write_text(
        '[project]\nname = "bad-py"\ndependencies = "string"\nscripts = "oops"\n'
        'dependency-groups = "invalid"\n'
    )
    (repo / "py" / "mod.py").write_text("def ok():\n    return 1\n")

    (repo / "rs" / "src").mkdir(parents=True)
    (repo / "rs" / "Cargo.toml").write_text(
        '[package]\nname = "bad-rs"\nversion = "0.1.0"\n'
        'dependencies = ["bad"]\ndev-dependencies = "oops"\n'
    )
    (repo / "rs" / "src" / "lib.rs").write_text("pub fn f() -> i32 { 1 }\n")

    (repo / "plugins" / "bad").mkdir(parents=True)
    (repo / "plugins" / "bad" / "plugin.toml").write_text(
        '[plugin]\nid = "bad"\nextra_scripts = "not-a-list"\ndata_hook = "bad"\n'
    )
    (repo / "plugins" / "bad" / "index.js").write_text("console.log(1);\n")

    d = ed.extract_dossier(repo, include_github=False)
    pkgs = {p["name"]: p for p in d["packages"]}
    assert pkgs["bad-web"]["dependencies"] == []
    assert pkgs["bad-web"]["devDependencies"] == []
    assert pkgs["bad-py"]["dependencies"] == []
    assert pkgs["bad-rs"]["dependencies"] == []
    assert pkgs["bad"]["dependencies"] == []


def test_secret_path_filtering_and_archive_exclusion(tmp_path: Path) -> None:
    for secret_rel in (
        ".env",
        ".env.local",
        "config/prod.env",
        ".envrc",
        ".htpasswd",
        ".ssh/id_test",
        ".aws/config",
        "secrets/api.txt",
        "vault.kdbx",
        "certs/app.keystore",
        "keys/deploy.ppk",
        "config/credentials.json",
        "gcp-credentials-prod.json",
    ):
        assert ed._is_secret_path(secret_rel) is True, f"expected secret: {secret_rel}"

    for safe_rel in (
        ".env.example",
        ".env.sample",
        ".env.template",
        "config/.env.example",
        "config/settings.json",
        "README.md",
    ):
        assert ed._is_secret_path(safe_rel) is False, f"expected safe: {safe_rel}"

    repo = tmp_path / "sec"
    (repo / "config").mkdir(parents=True)
    (repo / "README.md").write_text("# Sec Test\n")
    (repo / ".env.example").write_text("PORT=8080\n")
    (repo / ".envrc").write_text("export TOKEN=secret\n")
    (repo / "config" / "prod.env").write_text("DB_PASS=secret\n")
    (repo / "config" / "credentials.json").write_text('{"secret":"nope"}\n')

    d = ed.extract_dossier(repo, include_github=False)
    embedded = _decode_embedded(d["fileContentsGzB64"])
    assert "README.md" in embedded
    assert ".env.example" in embedded
    assert ".envrc" not in embedded
    assert "config/prod.env" not in embedded
    assert "config/credentials.json" not in embedded


def test_rust_mod_no_synthetic_cycles_and_heuristic_ids(tmp_path: Path) -> None:
    # 1. Rust crate where lib.rs declares `mod a; mod b;` and submodules reference `crate::Item`
    #    and `super::Item` must NOT produce synthetic 2-cycles back to lib.rs or parent modules.
    rust_repo = tmp_path / "rust_dag"
    (rust_repo / "src" / "a").mkdir(parents=True)
    (rust_repo / "Cargo.toml").write_text(
        '[package]\nname = "demo_crate"\nversion = "0.1.0"\nedition = "2021"\n'
    )
    (rust_repo / "src" / "lib.rs").write_text("pub struct RootError;\npub mod a;\npub mod b;\n")
    (rust_repo / "src" / "a.rs").write_text(
        "use crate::RootError;\npub mod sub;\npub struct AItem;\npub fn make() -> RootError { RootError }\n"
    )
    (rust_repo / "src" / "a" / "sub.rs").write_text(
        "use crate::RootError;\nuse super::AItem;\npub fn helper(_: AItem) -> RootError { RootError }\n"
    )
    (rust_repo / "src" / "b.rs").write_text(
        "use crate::a::AItem;\nuse crate::RootError;\npub fn run(_: AItem) -> RootError { RootError }\n"
    )

    d_rust = ed.extract_dossier(rust_repo, include_github=False)
    assert d_rust["kpis"]["codeCycles"] == 0
    lib_entry = next(f for f in d_rust["files"] if f["path"] == "src/lib.rs")
    assert lib_entry["cycCode"] == 0

    # 2. Genuine code cycle emits Tier 2 `h-code-cycles` + collision-free piercing/unwired IDs.
    cyc_repo = tmp_path / "cyc_and_ids"
    (cyc_repo / "pypkg" / "src" / "corelib").mkdir(parents=True)
    (cyc_repo / "pypkg" / "pyproject.toml").write_text(
        '[project]\nname = "corelib"\nversion = "0.1.0"\n'
    )
    (cyc_repo / "pypkg" / "src" / "corelib" / "__init__.py").write_text("")
    (cyc_repo / "pypkg" / "src" / "corelib" / "_secret.py").write_text("X = 1\n")
    (cyc_repo / "pypkg" / "src" / "corelib" / "alpha.py").write_text(
        "from corelib import beta\ndef a(): return beta.b()\n"
    )
    (cyc_repo / "pypkg" / "src" / "corelib" / "beta.py").write_text(
        "from corelib import alpha\ndef b(): return alpha.a()\n"
    )
    # Two files in the same plugin piercing corelib._secret must merge into one annotation without overwrite
    (cyc_repo / "plugins" / "p1").mkdir(parents=True)
    (cyc_repo / "plugins" / "p1" / "plugin.toml").write_text('[plugin]\nid = "p1"\n')
    (cyc_repo / "plugins" / "p1" / "caller_one.py").write_text(
        "from corelib._secret import X\nA = X\n"
    )
    (cyc_repo / "plugins" / "p1" / "caller_two.py").write_text(
        "from corelib._secret import X\nB = X\n"
    )
    # Two unwired exports sharing basename `helper.js` must receive distinct annotation IDs
    (cyc_repo / "web" / "src" / "alpha").mkdir(parents=True)
    (cyc_repo / "web" / "src" / "beta").mkdir(parents=True)
    (cyc_repo / "web" / "package.json").write_text(
        json.dumps(
            {
                "name": "colliding-web",
                "exports": {
                    "./a": "./src/alpha/helper.js",
                    "./b": "./src/beta/helper.js",
                },
            }
        )
    )
    (cyc_repo / "web" / "src" / "alpha" / "helper.js").write_text("export const a = 1;\n")
    (cyc_repo / "web" / "src" / "beta" / "helper.js").write_text("export const b = 2;\n")

    d_cyc = ed.extract_dossier(cyc_repo, include_github=False)
    assert d_cyc["kpis"]["codeCycles"] == 1
    anns = {a["id"]: a for a in d_cyc["annotations"]}
    assert "h-code-cycles" in anns
    assert anns["h-code-cycles"]["scope"] == "cluster"
    assert anns["h-code-cycles"]["posture"] == "boundary-friction"
    assert "pypkg/src/corelib/alpha.py" in anns["h-code-cycles"]["targets"]
    assert "pypkg/src/corelib/beta.py" in anns["h-code-cycles"]["targets"]

    pierce_ann = anns["h-pierce-p1-pypkg"]
    assert "plugins/p1/caller_one.py" in pierce_ann["targets"]
    assert "plugins/p1/caller_two.py" in pierce_ann["targets"]

    unwired_anns = [a for a in d_cyc["annotations"] if a["id"].startswith("h-unwired-")]
    assert len(unwired_anns) == 2
    assert len({a["id"] for a in unwired_anns}) == 2


@pytest.mark.skipif(not FDU_ROOT.is_dir(), reason="Sibling fdu repository checkout not present")
def test_fdu_repo_agnostic_portability_smoke() -> None:
    d = ed.extract_dossier(FDU_ROOT, overlay_path=None, include_github=False)
    assert REQUIRED_TOP_KEYS.issubset(d.keys())
    assert d["schema"] == "vizz.dossier/2"
    assert d["overlay"] is None
    assert d["repo"]["name"] == "fdu"
    assert d["repo"]["license"] == "MIT"
    assert "du" in d["repo"]["description"].lower()
    assert d["profile"]["id"] == "rust_workspace"
    assert d["languages"][0]["family"] == "rust"
    assert d["kpis"]["totalFiles"] >= 500
    assert d["kpis"]["totalSymbols"] >= 5000
    assert d["kpis"]["ciJobs"] >= 5
    assert d["kpis"]["commits"] >= 100
    assert d["gitHistory"]["bucketUnit"] in {"week", "month"}
    # H7: Rust `mod` + `crate::` resolution must not drag crate lib.rs roots into synthetic cycles
    code_cycles = d["kpis"]["codeCycles"]
    assert isinstance(code_cycles, int) and code_cycles >= 0
    cyclic_files = [f for f in d["files"] if f["cycCode"] > 0]
    assert all(f["inCode"] >= 1 and f["outCode"] >= 1 for f in cyclic_files)
    for lib_rel in (
        "crates/fdu-core/src/lib.rs",
        "crates/fdu/src/lib.rs",
        "crates/fdu-py/src/lib.rs",
    ):
        lib_rec = next((f for f in d["files"] if f["path"] == lib_rel), None)
        assert lib_rec is not None and lib_rec["cycCode"] == 0
    if code_cycles > 0:
        assert len(cyclic_files) >= 2 * code_cycles
        assert any(
            a["id"] == "h-code-cycles" and a["posture"] == "boundary-friction"
            for a in d["annotations"]
        )
    pkg_ids = {p["id"] for p in d["packages"]}
    assert {"fdu-core", "fdu", "fdu-py"}.issubset(pkg_ids)
    # Multi-repo docs hygiene: data dumps like subject-package-lock.json.txt must never enter docsCatalog
    doc_paths = {doc["path"] for doc in d["docsCatalog"]}
    assert not any(p.endswith("subject-package-lock.json.txt") for p in doc_paths)
    assert all(not p.endswith(".json.txt") for p in doc_paths)
    # M3: Uncompressed embedded archive stays bounded <= 10.5 MiB (10 MiB budget)
    raw_archive = gzip.decompress(base64.b64decode(d["fileContentsGzB64"]))
    assert len(raw_archive) <= int(10.5 * 1024 * 1024)
    embedded = json.loads(raw_archive.decode("utf-8"))
    assert "Cargo.toml" in embedded


def test_extract_lead_skips_html_badges_and_frontmatter() -> None:
    metabrowser_readme = (
        '<p align="center"><img src="images/metabrowser-icon.png" '
        'alt="Metabrowser app icon" width="192"></p>\n\n'
        '<h1 align="center">Metabrowser</h1>\n\n'
        "Metabrowser is a lightweight browser for reading [files](docs/files.md), "
        "data, and `git` changes.\n"
        "Second sentence should not crowd the subtitle.\n"
    )
    assert ed._extract_lead(metabrowser_readme, "README.md") == (
        "Metabrowser is a lightweight browser for reading files, data, and git changes."
    )

    badge_readme = (
        "---\n"
        "title: Widget\n"
        "---\n\n"
        "# Widget\n\n"
        "[![CI](https://img.shields.io/ci.svg)](https://example.com/ci) "
        "[![PyPI](https://img.shields.io/pypi.svg)](https://example.com/pypi)\n"
        "![Screenshot](images/demo.png)\n\n"
        "---\n\n"
        "```shell\n"
        "widget run\n"
        "```\n\n"
        "Fast [`widget`](https://example.com) runner for local trees.\n"
    )
    assert ed._extract_lead(badge_readme, "README.md") == ("Fast widget runner for local trees.")

    heading_only = (
        "<!-- comment -->\n"
        '<div align="center">\n'
        '  <img src="logo.png" width="64">\n'
        "</div>\n\n"
        "# Fallback `Heading` Title\n\n"
        "```sh\n"
        "echo only code\n"
        "```\n"
    )
    assert ed._extract_lead(heading_only, "README.md") == "Fallback Heading Title"


def test_docs_hygiene_chunk_classification_and_embed_priority(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Direct role classification checks
    assert ed._classify_role("static/vendor/chunks/chunk-V3YWWTDH.mjs", "") == "generated-harness"
    assert ed._classify_role("chunk-V3YWWTDH.mjs", "") == "generated-harness"
    assert ed._classify_role("static/vendor/chart.umd.min.js", "") == "generated-harness"
    assert ed._classify_role("static/vendor/app.bundle.js", "") == "generated-harness"
    assert ed._classify_role("exp/exp-151-browser-timing.json.txt", "") == "fixture"
    assert ed._classify_role("logs/ci.log.txt", "") == "fixture"
    assert ed._classify_role("data/results.csv.txt", "") == "fixture"
    assert ed._classify_role("data/manifest.tsv.txt", "") == "fixture"
    assert ed._classify_role("docs/subject-package-lock.json.txt", "") == "fixture"
    assert ed._classify_role("skills-lock.json", "") == "config-ci"
    assert ed._classify_role("src/license_check.py", "") == "authored-source"

    repo = tmp_path / "hygiene"
    (repo / "docs").mkdir(parents=True)
    (repo / "src").mkdir(parents=True)
    (repo / "static" / "vendor" / "chunks").mkdir(parents=True)
    (repo / "static" / "vendor" / "licenses").mkdir(parents=True)

    (repo / "README.md").write_text(
        '<p align="center"><img src="icon.png" width="128"></p>\n\n'
        "[![Build](https://img.shields.io/build.svg)](https://example.com)\n\n"
        "# Hygiene Demo\n\n"
        "A clean multi-repo tool documented in [Architecture](docs/architecture.md).\n",
        encoding="utf-8",
    )
    (repo / "docs" / "architecture.md").write_text(
        "# Architecture\n\n" + ("Detailed architecture prose.\n" * 60),
        encoding="utf-8",
    )
    (repo / "docs" / "guide.rst").write_text(
        "User Guide\n==========\n\nClear prose documentation.\n",
        encoding="utf-8",
    )
    (repo / "docs" / "exp-151-browser-timing.json.txt").write_text(
        '{"timing": [1, 2, 3]}\n' * 100,
        encoding="utf-8",
    )
    (repo / "docs" / "subject-package-lock.json.txt").write_text(
        '{"lockfileVersion": 3}\n' * 100,
        encoding="utf-8",
    )
    (repo / "LICENSE").write_text("MIT License\nPermission is hereby granted.\n", encoding="utf-8")
    (repo / "LICENSE.md").write_text("# MIT License\n", encoding="utf-8")
    (repo / "COPYING.md").write_text("# GNU GPL\n", encoding="utf-8")
    (repo / "NOTICE.md").write_text("# Third-Party Notices\n", encoding="utf-8")
    (repo / "THIRD-PARTY.md").write_text("# Third-Party Licenses\n", encoding="utf-8")
    (repo / "EPL-2.0.md").write_text("# Eclipse Public License - v 2.0\n", encoding="utf-8")
    (repo / "GPL-3.0.md").write_text("# GPL 3.0\n", encoding="utf-8")
    (repo / "static" / "vendor" / "licenses" / "mermaid.bundled.txt").write_text(
        "# Eclipse Public License - v 2.0\n" * 80,
        encoding="utf-8",
    )
    (repo / "static" / "vendor" / "chunks" / "chunk-V3YWWTDH.mjs").write_text(
        "export const x = 1;\n",
        encoding="utf-8",
    )
    for idx in range(6):
        (repo / "src" / f"module_{idx}.py").write_text(
            f'"""Module {idx}."""\n' + (f"VAL_{idx} = 'x' * 60\n" * 40),
            encoding="utf-8",
        )

    # Constrain total embed budget and per-file cap so prominent docs outrank bulky code modules
    # and oversized top docs embed a clean line-bounded prefix instead of falling back to stubs
    monkeypatch.setattr(ed, "MAX_EMBED_BYTES", 1500)
    monkeypatch.setattr(ed, "MAX_EMBED_TOTAL_BYTES", 4500)
    d = ed.extract_dossier(repo, overlay_path=None, include_github=False)

    assert d["repo"]["description"] == "A clean multi-repo tool documented in Architecture."
    doc_paths = {doc["path"] for doc in d["docsCatalog"]}
    assert doc_paths == {"README.md", "docs/architecture.md", "docs/guide.rst"}

    files_by_path = {f["path"]: f for f in d["files"]}
    assert files_by_path["static/vendor/chunks/chunk-V3YWWTDH.mjs"]["role"] == "generated-harness"
    assert files_by_path["docs/exp-151-browser-timing.json.txt"]["role"] == "fixture"
    assert files_by_path["docs/subject-package-lock.json.txt"]["role"] == "fixture"

    embedded = _decode_embedded(d["fileContentsGzB64"])
    assert "README.md" in embedded
    assert "docs/architecture.md" in embedded
    assert "Truncated for offline dossier archive" in embedded["docs/architecture.md"]
    assert "docs/guide.rst" in embedded
    # Budget is tight enough that not all bulky code modules fit, proving doc priority won
    embedded_mods = [p for p in embedded if p.startswith("src/module_")]
    assert len(embedded_mods) < 6


def _count_dir_tree_nodes(node: dict[str, Any]) -> int:
    return 1 + len(node["topFiles"]) + sum(_count_dir_tree_nodes(c) for c in node["children"])


def _assert_dir_tree_conserved(node: dict[str, Any]) -> None:
    rest = node["rest"]
    rf = rest["files"] if rest else 0
    rb = rest["bytes"] if rest else 0
    rl = rest["loc"] if rest else 0
    rtf = rest["trackedFiles"] if rest else 0
    rtb = rest["trackedBytes"] if rest else 0
    rtl = rest["trackedLoc"] if rest else 0
    assert sum(c["files"] for c in node["children"]) + len(node["topFiles"]) + rf == node["files"]
    assert (
        sum(c["bytes"] for c in node["children"]) + sum(f["bytes"] for f in node["topFiles"]) + rb
        == node["bytes"]
    )
    assert (
        sum(c["loc"] for c in node["children"]) + sum(f["loc"] for f in node["topFiles"]) + rl
        == node["loc"]
    )
    assert (
        sum(c["trackedFiles"] for c in node["children"])
        + sum(1 for f in node["topFiles"] if not f["gitignored"])
        + rtf
        == node["trackedFiles"]
    )
    assert (
        sum(c["trackedBytes"] for c in node["children"])
        + sum(f["bytes"] for f in node["topFiles"] if not f["gitignored"])
        + rtb
        == node["trackedBytes"]
    )
    assert (
        sum(c["trackedLoc"] for c in node["children"])
        + sum(f["loc"] for f in node["topFiles"] if not f["gitignored"])
        + rtl
        == node["trackedLoc"]
    )
    for child in node["children"]:
        _assert_dir_tree_conserved(child)


def _assert_population_conserved(pop: dict[str, Any]) -> None:
    pm = pop["metrics"]
    bd = pop["breakdown"]
    for scope in ("tracked", "ignored", "total"):
        for measure in ("files", "bytes", "loc"):
            assert pm["tracked"][measure] + pm["ignored"][measure] == pm["total"][measure]
            grp_sum = sum(g["metrics"][scope][measure] for g in bd["groups"])
            no_ext = bd["noExtension"]["metrics"][scope][measure]
            rem = bd["remainingTypes"]["metrics"][scope][measure]
            assert grp_sum + no_ext + rem == pm[scope][measure], f"mismatch on {scope}.{measure}"

    # Verify group -> family -> extension conservation
    for g in bd["groups"]:
        for scope in ("tracked", "ignored", "total"):
            for measure in ("files", "bytes", "loc"):
                assert (
                    sum(fam["metrics"][scope][measure] for fam in g["families"])
                    == g["metrics"][scope][measure]
                )
        for fam in g["families"]:
            for scope in ("tracked", "ignored", "total"):
                for measure in ("files", "bytes", "loc"):
                    assert (
                        sum(ext["metrics"][scope][measure] for ext in fam["extensions"])
                        == fam["metrics"][scope][measure]
                    )

    # Also verify semantic fdu LOC fields are conserved on tracked and total scopes
    for scope in ("tracked", "total"):
        for measure in (
            "analyzedFiles",
            "codeLines",
            "commentLines",
            "blankLines",
            "physicalLines",
        ):
            if measure not in pm[scope]:
                continue
            grp_sum = sum(g["metrics"][scope][measure] for g in bd["groups"])
            no_ext = bd["noExtension"]["metrics"][scope][measure]
            rem = bd["remainingTypes"]["metrics"][scope][measure]
            assert grp_sum + no_ext + rem == pm[scope][measure], (
                f"semantic mismatch on {scope}.{measure}"
            )
            for g in bd["groups"]:
                assert (
                    sum(fam["metrics"][scope][measure] for fam in g["families"])
                    == g["metrics"][scope][measure]
                )
                for fam in g["families"]:
                    assert (
                        sum(ext["metrics"][scope][measure] for ext in fam["extensions"])
                        == fam["metrics"][scope][measure]
                    )

    # Verify noExtension and remainingTypes head + others conservation
    for bucket_key, items_key in (("noExtension", "filenames"), ("remainingTypes", "extensions")):
        bucket = bd[bucket_key]
        others = bucket["others"]
        for scope in ("tracked", "ignored", "total"):
            for measure in ("files", "bytes", "loc"):
                head_sum = sum(item["metrics"][scope][measure] for item in bucket[items_key])
                tail_val = others["metrics"][scope][measure] if others else 0
                assert head_sum + tail_val == bucket["metrics"][scope][measure]


def test_v2_population_conservation_all_groups_and_legend(tmp_path: Path) -> None:
    repo = tmp_path / "pop_repo"
    (repo / "src").mkdir(parents=True)
    (repo / "docs").mkdir()
    (repo / "data").mkdir()
    (repo / "media").mkdir()
    (repo / "archives").mkdir()
    (repo / "logs").mkdir()
    (repo / "build").mkdir()
    (repo / "tail_noext").mkdir()
    (repo / "tail_ext").mkdir()

    (repo / ".gitignore").write_text("build/\n*.log\n*.tar.gz\n", encoding="utf-8")
    (repo / "README.md").write_text("# Population Repo\n\nOverview.\n", encoding="utf-8")
    (repo / "docs" / "notes.md").write_text("# Notes\n\nMore prose.\n", encoding="utf-8")
    (repo / "src" / "main.py").write_text("def run():\n    return 42\n", encoding="utf-8")
    (repo / "data" / "config.json").write_text('{"a": 1, "b": 2}\n', encoding="utf-8")
    (repo / "media" / "icon.png").write_bytes(b"\x89PNG\r\n\x1a\n" + b"\x00" * 64)
    (repo / "archives" / "pkg.zip").write_bytes(b"PK\x03\x04" + b"\x00" * 48)
    (repo / "Makefile").write_text("all:\n\techo hi\n", encoding="utf-8")

    # Ignored files across groups (including archives & log-files under "other" group)
    (repo / "logs" / "app.log").write_text("INFO started\n" * 20, encoding="utf-8")
    (repo / "build" / "bundle.tar.gz").write_bytes(b"\x1f\x8b" + b"\x00" * 120)
    (repo / "build" / "out.bin").write_bytes(b"\x01\x02" * 80)

    # Create >20 distinct no-extension filenames and >20 unfamilied extensions to test `others` folding
    for idx in range(23):
        (repo / "tail_noext" / f"NOEXT_{idx:02d}").write_text(f"v={idx}\n", encoding="utf-8")
        (repo / "tail_ext" / f"item_{idx:02d}.x{idx:02d}").write_text(
            f"d={idx}\n", encoding="utf-8"
        )

    # Symlink must be safely skipped by secondary inventory walk
    (repo / "link_outside").symlink_to(tmp_path)

    d = ed.extract_dossier(repo, include_github=False)
    pop = d["population"]
    _assert_population_conserved(pop)

    pm = pop["metrics"]
    assert pm["tracked"]["files"] == d["kpis"]["totalFiles"]
    assert pm["tracked"]["loc"] == d["kpis"]["totalLoc"]
    assert pm["ignored"]["files"] == 3
    assert pm["ignored"]["loc"] == 0
    assert pm["truncated"] is False
    assert pm["scannedEntries"] >= pm["total"]["files"]

    # Exact 6 display groups in MetaBrowser order
    group_ids = [g["id"] for g in pop["breakdown"]["groups"]]
    assert group_ids == ["docs", "code", "data", "archives", "media", "other"]

    # Tail folding for noExtension & remainingTypes
    assert len(pop["breakdown"]["noExtension"]["filenames"]) == 20
    assert pop["breakdown"]["noExtension"]["others"] is not None
    assert pop["breakdown"]["noExtension"]["others"]["omittedCount"] >= 3
    assert len(pop["breakdown"]["remainingTypes"]["extensions"]) == 20
    assert pop["breakdown"]["remainingTypes"]["others"] is not None
    assert pop["breakdown"]["remainingTypes"]["others"]["omittedCount"] >= 3

    # Legend conservation and constraints across all 6 precomputed views
    leg = pop["legend"]
    assert leg["limit"] == 9
    assert leg["minSharePct"] == 1.0
    for measure in ("files", "bytes", "loc"):
        for scope in ("total", "tracked"):
            view = leg[measure][scope]
            assert view["total"] == pm[scope][measure]
            assert len(view["named"]) <= 9
            assert (
                sum(item["value"] for item in view["named"]) + view["other"]["value"]
                == view["total"]
            )
            for item in view["named"]:
                assert item["value"] * 100 >= view["total"]
                assert item["colorLight"].startswith("#")
                assert item["colorDark"].startswith("#")

    # Bounded entry cap triggers `truncated=True` deterministically
    _, trunc, scanned = ed._scan_ignored_files(repo, frozenset(), max_entries=10, budget_sec=5.0)
    assert trunc is True
    assert scanned == 10


def test_v2_dir_tree_conservation_and_node_cap(vizz_dossier: dict[str, Any]) -> None:
    tree = vizz_dossier["dirTree"]
    assert tree["path"] == ""
    assert tree["name"] == "vizz"
    assert tree["files"] == vizz_dossier["population"]["metrics"]["total"]["files"]
    assert tree["bytes"] == vizz_dossier["population"]["metrics"]["total"]["bytes"]
    assert tree["trackedFiles"] == vizz_dossier["population"]["metrics"]["tracked"]["files"]
    assert tree["ignoredFiles"] == vizz_dossier["population"]["metrics"]["ignored"]["files"]
    assert _count_dir_tree_nodes(tree) <= 3_000
    assert len(json.dumps(tree, separators=(",", ":")).encode("utf-8")) < 350 * 1024
    _assert_dir_tree_conserved(tree)

    # Stress test hard node cap + `rest` conservation on a large synthetic tree (4,000 tracked + 2,000 ignored)
    synth_files = [
        {
            "i": idx,
            "path": f"pkg_{idx // 10:03d}/mod_{idx % 10}.py",
            "name": f"mod_{idx % 10}.py",
            "dir": f"pkg_{idx // 10:03d}",
            "bytes": 100 + idx,
            "loc": 10 + (idx % 20),
            "family": "python",
            "colorLight": "#0285d5",
            "colorDark": "#5caef3",
        }
        for idx in range(4000)
    ]
    synth_mtimes = {str(f["path"]): 1_700_000_000 + int(f["i"]) for f in synth_files}
    synth_ignored = [
        (f"node_modules/dep_{idx // 10:03d}/file_{idx % 10}.js", 500 + idx, 1_700_000_000)
        for idx in range(2000)
    ]
    capped = ed._build_dir_tree("bigrepo", synth_files, synth_mtimes, synth_ignored, max_nodes=400)
    assert _count_dir_tree_nodes(capped) <= 400
    assert capped["files"] == 6000
    assert capped["trackedFiles"] == 4000
    assert capped["ignoredFiles"] == 2000
    assert capped["rest"] is not None
    assert capped["rest"]["dirs"] > 0
    _assert_dir_tree_conserved(capped)


def test_v2_recency_six_tiers_and_recent_files(tmp_path: Path) -> None:
    repo = tmp_path / "recency_repo"
    repo.mkdir()
    (repo / ".gitignore").write_text("ignored.tmp\n", encoding="utf-8")

    now = int(time.time())
    spec = [
        ("live.py", now - 20, "live"),
        ("hour.py", now - 1200, "hour"),
        ("day.py", now - 7200, "day"),
        ("week.py", now - 200_000, "week"),
        ("month.py", now - 1_500_000, "month"),
        ("older.py", now - 5_000_000, "older"),
    ]
    for fname, mtime, _tier in spec:
        p = repo / fname
        p.write_text(f"X = {mtime}\n", encoding="utf-8")
        os.utime(p, (mtime, mtime))

    ign = repo / "ignored.tmp"
    ign.write_text("ignored\n", encoding="utf-8")
    os.utime(ign, (now - 5_000_000, now - 5_000_000))
    os.utime(repo / ".gitignore", (now - 5_000_000, now - 5_000_000))

    d = ed.extract_dossier(repo, include_github=False)
    rec = d["recency"]
    assert rec["nowTs"] >= now
    tiers = rec["tiers"]
    assert [t["id"] for t in tiers] == ["live", "hour", "day", "week", "month", "older", "undated"]
    by_id = {t["id"]: t for t in tiers}
    assert by_id["live"]["trackedFiles"] == 1
    assert by_id["hour"]["trackedFiles"] == 1
    assert by_id["day"]["trackedFiles"] == 1
    assert by_id["week"]["trackedFiles"] == 1
    assert by_id["month"]["trackedFiles"] == 1
    assert by_id["older"]["trackedFiles"] == 2  # older.py + .gitignore
    assert by_id["older"]["totalFiles"] == 3  # + ignored.tmp

    pm = d["population"]["metrics"]
    assert sum(t["trackedFiles"] for t in tiers) == pm["tracked"]["files"]
    assert sum(t["totalFiles"] for t in tiers) == pm["total"]["files"]
    assert sum(t["trackedBytes"] for t in tiers) == pm["tracked"]["bytes"]
    assert sum(t["totalBytes"] for t in tiers) == pm["total"]["bytes"]

    recent = rec["recentFiles"]
    assert len(recent) <= 30
    assert recent[0]["path"] == "live.py"
    assert recent[0]["tier"] == "live"
    assert recent[1]["path"] == "hour.py"
    assert [r["mtime"] for r in recent] == sorted((r["mtime"] for r in recent), reverse=True)


def test_v2_git_telemetry_commits_shockwaves_pr_kinds_and_depth_profile(tmp_path: Path) -> None:
    repo = tmp_path / "git_v2"
    (repo / "src").mkdir(parents=True)
    subprocess.run(["git", "init", "-q", "-b", "main"], cwd=repo, check=True)
    subprocess.run(["git", "config", "user.email", "dev@example.com"], cwd=repo, check=True)
    subprocess.run(["git", "config", "user.name", "Dev User"], cwd=repo, check=True)

    # Commit 1: 28 files -> shockwave (>= 25 files), feat kind, plus 3-layer import chain
    (repo / "src" / "leaf.py").write_text("VAL = 1\n", encoding="utf-8")
    (repo / "src" / "mid.py").write_text(
        "from src import leaf\nY = leaf.VAL + 1\n", encoding="utf-8"
    )
    (repo / "src" / "top.py").write_text("from src import mid\nZ = mid.Y + 1\n", encoding="utf-8")
    for idx in range(25):
        (repo / "src" / f"extra_{idx:02d}.py").write_text(f"N = {idx}\n", encoding="utf-8")
    subprocess.run(["git", "add", "."], cwd=repo, check=True)
    subprocess.run(
        ["git", "commit", "-q", "-m", "feat(core): initial 28-file scaffold"], cwd=repo, check=True
    )

    # Commit 2: fix kind with add, modify, and delete
    (repo / "src" / "leaf.py").write_text("VAL = 2\n", encoding="utf-8")
    (repo / "src" / "extra_00.py").unlink()
    (repo / "src" / "added.py").write_text("A = 9\n", encoding="utf-8")
    subprocess.run(["git", "add", "-A"], cwd=repo, check=True)
    subprocess.run(
        ["git", "commit", "-q", "-m", "fix: adjust leaf and rotate file"], cwd=repo, check=True
    )

    # Commit 3: docs kind + tag
    (repo / "README.md").write_text("# Git V2\n\nDocs.\n", encoding="utf-8")
    subprocess.run(["git", "add", "README.md"], cwd=repo, check=True)
    subprocess.run(["git", "commit", "-q", "-m", "docs: add readme"], cwd=repo, check=True)
    subprocess.run(["git", "tag", "v0.1.0"], cwd=repo, check=True)
    subprocess.run(["git", "branch", "side-branch"], cwd=repo, check=True)

    d = ed.extract_dossier(repo, include_github=False)

    # recentCommits
    rc = d["recentCommits"]
    assert len(rc) == 3
    assert [c["kind"] for c in rc] == ["docs", "fix", "feat"]
    assert [c["prefix"] for c in rc] == ["docs", "fix", "feat"]
    head_refs = {(r["name"], r["kind"]) for r in rc[0]["refs"]}
    assert ("main", "head") in head_refs
    assert ("v0.1.0", "tag") in head_refs
    assert ("side-branch", "branch") in head_refs

    fix_commit = rc[1]
    assert fix_commit["filesChanged"] == 3
    assert fix_commit["added"] == 1
    assert fix_commit["modified"] == 1
    assert fix_commit["deleted"] == 1
    status_by_path = {f["path"]: f["status"] for f in fix_commit["topFiles"]}
    assert status_by_path["src/added.py"] == "A"
    assert status_by_path["src/leaf.py"] == "M"
    assert status_by_path["src/extra_00.py"] == "D"
    assert len(rc[2]["topFiles"]) == 25  # capped at 25 topFiles even when 28 files changed

    # shockwaves
    sw = d["shockwaves"]
    assert len(sw) == 1
    assert sw[0]["files"] == 28
    assert 0 <= sw[0]["idx"] < len(d["gitHistory"]["river"]["labels"])
    assert "initial 28-file scaffold" in sw[0]["subject"]

    # prKindSeries aligned 1-to-1 with river.labels and conserved against bucketCommits
    river = d["gitHistory"]["river"]
    pr_kinds = river["prKindSeries"]
    assert {s["id"] for s in pr_kinds} == {"feat", "fix", "docs"}
    for bi, b_commits in enumerate(river["bucketCommits"]):
        assert sum(s["values"][bi] for s in pr_kinds) == b_commits

    # depthProfile
    dp = d["depthProfile"]
    assert dp["labels"][0] == "L0"
    assert len(dp["labels"]) >= 3
    assert len(dp["labels"]) <= 24
    assert sum(dp["totalFiles"]) == d["kpis"]["totalFiles"]
    assert sum(dp["totalLoc"]) == d["kpis"]["totalLoc"]
    for bi, bin_loc in enumerate(dp["totalLoc"]):
        assert sum(s["values"][bi] for s in dp["series"]) == bin_loc


def test_v2_readme_precedence_and_tier0_archive_guarantee(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Verify deterministic precedence: README.md > readme.md > Readme.md > lexicographic fallback
    def _fake_rec(rel: str) -> fdu_graph.NativeFileRecord:
        return fdu_graph.NativeFileRecord(rel_path=rel, path=tmp_path / rel, bytes=10)

    def _fake_met() -> fdu_graph.NativeFileMetrics:
        return fdu_graph.NativeFileMetrics(
            bytes=10, physical_lines=2, blank_lines=0, nonblank_lines=2
        )

    for cands, expected in (
        (["Readme.md", "readme.md", "README.md"], "README.md"),
        (["Readme.md", "readme.md", "rEaDmE.md"], "readme.md"),
        (["rEaDmE.md", "Readme.md"], "Readme.md"),
        (["rEaDmE.md", "ReAdMe.md"], "ReAdMe.md"),
    ):
        recs = [_fake_rec(c) for c in cands]
        res = ed._resolve_readme(
            recs,
            dict.fromkeys(cands, "# Hi\n"),
            {c: _fake_met() for c in cands},
            {c: i for i, c in enumerate(cands)},
        )
        assert res is not None and res["path"] == expected

    # Real repo with lowercase readme.md larger than MAX_EMBED_BYTES stays Tier-0 #1 & untruncated
    repo = tmp_path / "readme_prio"
    (repo / "src").mkdir(parents=True)
    readme_body = "# Priority Readme\n\n## Section One\n\n" + (
        "Important overview sentence.\n" * 80
    )
    (repo / "readme.md").write_text(readme_body, encoding="utf-8")
    for idx in range(5):
        (repo / "src" / f"big_{idx}.py").write_text(f"S = {'x' * 50!r}\n" * 40, encoding="utf-8")

    monkeypatch.setattr(ed, "MAX_EMBED_BYTES", 800)
    monkeypatch.setattr(ed, "MAX_EMBED_TOTAL_BYTES", 6000)
    d = ed.extract_dossier(repo, include_github=False)

    assert d["readme"] is not None
    assert d["readme"]["path"] == "readme.md"
    assert d["readme"]["name"] == "readme.md"
    assert d["readme"]["wordCount"] > 100
    assert d["readme"]["physicalLoc"] > 80
    assert [h["text"] for h in d["readme"]["headings"]] == ["Priority Readme", "Section One"]
    assert d["files"][d["readme"]["fileIndex"]]["path"] == "readme.md"

    embedded = _decode_embedded(d["fileContentsGzB64"])
    assert "readme.md" in embedded
    assert embedded["readme.md"] == readme_body
    assert "Truncated for offline dossier archive" not in embedded["readme.md"]


def test_v2_collections_softschema_lean_and_agents(tmp_path: Path) -> None:
    # 1. Plain minimal repo has empty collections
    plain = tmp_path / "plain"
    plain.mkdir()
    (plain / "app.py").write_text("X = 1\n", encoding="utf-8")
    d_plain = ed.extract_dossier(plain, include_github=False)
    assert d_plain["collections"] == {}
    assert d_plain["readme"] is None

    # 2. Repo with softschema frontmatter, Lean 4 proofs, and agent/tooling dirs
    rich = tmp_path / "rich"
    (rich / "docs").mkdir(parents=True)
    (rich / "proofs").mkdir()
    (rich / ".agents" / "skills").mkdir(parents=True)
    (rich / ".claude").mkdir()
    (rich / ".tbd").mkdir()
    (rich / "skills").mkdir()

    (rich / "docs" / "spec_a.md").write_text(
        "---\nschema: softschema.spec/1\ntitle: Spec A\n---\n# Spec A\n", encoding="utf-8"
    )
    (rich / "docs" / "spec_b.md").write_text(
        "---\n$schema: softschema.spec/1\ntitle: Spec B\n---\n# Spec B\n", encoding="utf-8"
    )
    (rich / "docs" / "adr.md").write_text(
        "---\ntype: architecture-decision\n---\n# ADR 1\n", encoding="utf-8"
    )
    (rich / "proofs" / "Basic.lean").write_text(
        "axiom base_ax : True\n"
        "-- sorry in a line comment must not count\n"
        "/- sorry in a block comment must not count -/\n"
        "theorem t1 : True := by\n"
        "  sorry\n",
        encoding="utf-8",
    )
    (rich / "proofs" / "Helper.lean").write_text(
        "def helper (n : Nat) : Nat := n + 1\n", encoding="utf-8"
    )
    (rich / ".agents" / "skills" / "demo.md").write_text("# Skill\n", encoding="utf-8")
    (rich / ".claude" / "settings.json").write_text("{}\n", encoding="utf-8")
    (rich / ".tbd" / "config.yml").write_text("version: 1\n", encoding="utf-8")
    (rich / "skills" / "guide.md").write_text("# Guide\n", encoding="utf-8")

    d = ed.extract_dossier(rich, include_github=False)
    col = d["collections"]

    assert "softschema" in col
    assert col["softschema"]["count"] == 3
    contracts_by_id = {c["id"]: c for c in col["softschema"]["contracts"]}
    assert contracts_by_id["softschema.spec/1"]["count"] == 2
    assert contracts_by_id["architecture-decision"]["count"] == 1

    assert "lean" in col
    assert col["lean"]["files"] == 2
    assert col["lean"]["loc"] > 0
    assert col["lean"]["declarations"] >= 3
    assert col["lean"]["sorries"] == 1
    assert col["lean"]["axioms"] >= 1

    assert "agents" in col
    assert col["agents"]["files"] >= 4
    agent_dir_names = {entry["name"] for entry in col["agents"]["dirs"]}
    assert {".agents", ".claude", ".tbd", "skills"}.issubset(agent_dir_names)


def test_v2_symbol_dna_barcode(tmp_path: Path) -> None:
    repo = tmp_path / "dna"
    (repo / "src").mkdir(parents=True)
    (repo / "tests").mkdir()
    (repo / "README.md").write_text("# DNA\n\nNo code symbols.\n", encoding="utf-8")
    (repo / "src" / "model.py").write_text(
        "class Widget:\n"
        "    x: int = 1\n" + ("\n" * 18) + "def build_widget() -> Widget:\n"
        "    return Widget()\n" + ("\n" * 18) + "def render_widget(w: Widget) -> str:\n"
        "    return str(w)\n",
        encoding="utf-8",
    )
    (repo / "tests" / "test_model.py").write_text(
        "def test_build():\n    assert True\n\ndef test_render():\n    assert True\n",
        encoding="utf-8",
    )

    d = ed.extract_dossier(repo, include_github=False)
    by_path = {f["path"]: f for f in d["files"]}
    for f in d["files"]:
        assert isinstance(f["bar"], list)
        assert len(f["bar"]) == 20
        assert all(isinstance(v, int) and 0 <= v <= 5 for v in f["bar"])

    assert by_path["README.md"]["bar"] == [0] * 20
    model_bar = by_path["src/model.py"]["bar"]
    assert 1 in model_bar  # class Widget
    assert 2 in model_bar  # build_widget / render_widget
    assert 5 in by_path["tests/test_model.py"]["bar"]  # test_* functions


def test_v2_github_pulls_readiness_and_native_stacks(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    repo = tmp_path / "gh_repo"
    repo.mkdir()
    (repo / "README.md").write_text("# GH Test\n", encoding="utf-8")
    subprocess.run(["git", "init", "-q", "-b", "main"], cwd=repo, check=True)
    subprocess.run(["git", "config", "user.email", "dev@example.com"], cwd=repo, check=True)
    subprocess.run(["git", "config", "user.name", "Dev"], cwd=repo, check=True)
    subprocess.run(
        ["git", "remote", "add", "origin", "https://github.com/org/demo.git"], cwd=repo, check=True
    )
    subprocess.run(["git", "add", "."], cwd=repo, check=True)
    subprocess.run(["git", "commit", "-q", "-m", "feat: init"], cwd=repo, check=True)

    # Offline mode emits unavailable githubPulls cleanly
    d_off = ed.extract_dossier(repo, include_github=False)
    assert d_off["githubPulls"] == {"available": False, "pulls": [], "stacks": []}

    mock_prs: list[dict[str, Any]] = [
        {
            "number": 10,
            "title": "feat: layer 1",
            "author": {"login": "alice"},
            "state": "OPEN",
            "isDraft": False,
            "createdAt": "2026-12-20T00:00:00Z",
            "updatedAt": "2026-12-25T00:00:00Z",
            "additions": 100,
            "deletions": 10,
            "changedFiles": 3,
            "headRefName": "feat/l1",
            "baseRefName": "main",
            "labels": [{"name": "stack"}],
            "reviewDecision": "APPROVED",
            "statusCheckRollup": [{"status": "COMPLETED", "conclusion": "SUCCESS"}],
            "url": "https://github.com/org/demo/pull/10",
        },
        {
            "number": 11,
            "title": "feat: layer 2",
            "author": {"login": "alice"},
            "state": "OPEN",
            "isDraft": False,
            "createdAt": "2026-12-21T00:00:00Z",
            "updatedAt": "2026-12-25T01:00:00Z",
            "additions": 80,
            "deletions": 5,
            "changedFiles": 2,
            "headRefName": "feat/l2",
            "baseRefName": "feat/l1",
            "labels": [],
            "reviewDecision": "REVIEW_REQUIRED",
            "statusCheckRollup": [{"status": "COMPLETED", "conclusion": "SUCCESS"}],
            "url": "https://github.com/org/demo/pull/11",
        },
        {
            "number": 12,
            "title": "feat: layer 3",
            "author": {"login": "alice"},
            "state": "OPEN",
            "isDraft": True,
            "createdAt": "2026-12-22T00:00:00Z",
            "updatedAt": "2026-12-25T02:00:00Z",
            "additions": 40,
            "deletions": 2,
            "changedFiles": 1,
            "headRefName": "feat/l3",
            "baseRefName": "feat/l2",
            "labels": [],
            "reviewDecision": "",
            "statusCheckRollup": [],
            "url": "https://github.com/org/demo/pull/12",
        },
        {
            "number": 13,
            "title": "fix: failing ci",
            "author": {"login": "bob"},
            "state": "OPEN",
            "isDraft": False,
            "createdAt": "2026-12-23T00:00:00Z",
            "updatedAt": "2026-12-25T03:00:00Z",
            "additions": 12,
            "deletions": 4,
            "changedFiles": 1,
            "headRefName": "fix/ci",
            "baseRefName": "main",
            "labels": [],
            "reviewDecision": "APPROVED",
            "statusCheckRollup": [{"status": "COMPLETED", "conclusion": "FAILURE"}],
            "url": "https://github.com/org/demo/pull/13",
        },
        {
            "number": 14,
            "title": "fix: pending checks",
            "author": {"login": "bob"},
            "state": "OPEN",
            "isDraft": False,
            "createdAt": "2026-12-23T00:00:00Z",
            "updatedAt": "2026-12-25T04:00:00Z",
            "additions": 8,
            "deletions": 1,
            "changedFiles": 1,
            "headRefName": "fix/pending",
            "baseRefName": "main",
            "labels": [],
            "reviewDecision": "",
            "statusCheckRollup": [{"status": "IN_PROGRESS", "conclusion": ""}],
            "url": "https://github.com/org/demo/pull/14",
        },
        {
            "number": 15,
            "title": "refactor: changes requested",
            "author": {"login": "carol"},
            "state": "OPEN",
            "isDraft": False,
            "createdAt": "2026-12-23T00:00:00Z",
            "updatedAt": "2026-12-25T05:00:00Z",
            "additions": 30,
            "deletions": 20,
            "changedFiles": 2,
            "headRefName": "refactor/x",
            "baseRefName": "main",
            "labels": [],
            "reviewDecision": "CHANGES_REQUESTED",
            "statusCheckRollup": [{"status": "COMPLETED", "conclusion": "SUCCESS"}],
            "url": "https://github.com/org/demo/pull/15",
        },
        {
            "number": 16,
            "title": "chore: fresh pr checking",
            "author": {"login": "carol"},
            "state": "OPEN",
            "isDraft": False,
            "createdAt": "2026-12-23T00:00:00Z",
            "updatedAt": "2026-12-25T06:00:00Z",
            "additions": 4,
            "deletions": 0,
            "changedFiles": 1,
            "headRefName": "chore/fresh",
            "baseRefName": "main",
            "labels": [],
            "reviewDecision": "",
            "statusCheckRollup": [],
            "url": "https://github.com/org/demo/pull/16",
        },
    ]

    real_run = subprocess.run

    def _fake_run(cmd: Any, *args: Any, **kwargs: Any) -> subprocess.CompletedProcess[str]:
        if isinstance(cmd, list) and cmd and cmd[0] == "gh":
            cmd_list = cast("list[Any]", cmd)
            if len(cmd_list) >= 2 and cmd_list[1] == "pr":
                return subprocess.CompletedProcess(
                    cmd_list, 0, stdout=json.dumps(mock_prs), stderr=""
                )
            return subprocess.CompletedProcess(cmd_list, 1, stdout="", stderr="skip repo view")
        return cast("subprocess.CompletedProcess[str]", real_run(cast("Any", cmd), *args, **kwargs))

    def _fake_which(name: str) -> str | None:
        return "/usr/bin/gh" if name == "gh" else None

    monkeypatch.setattr(ed.shutil, "which", _fake_which)
    monkeypatch.setattr(ed.subprocess, "run", _fake_run)

    d_on = ed.extract_dossier(repo, include_github=True)
    gp = d_on["githubPulls"]
    assert gp["available"] is True
    by_num = {p["number"]: p for p in gp["pulls"]}

    assert (by_num[10]["verdict"], by_num[10]["tone"]) == ("ready", "success")
    assert (by_num[11]["verdict"], by_num[11]["tone"]) == ("review_required", "attention")
    assert (by_num[12]["verdict"], by_num[12]["tone"]) == ("draft", "muted")
    assert (by_num[13]["verdict"], by_num[13]["tone"]) == ("checks_failing", "danger")
    assert (by_num[14]["verdict"], by_num[14]["tone"]) == ("checks_pending", "attention")
    assert (by_num[15]["verdict"], by_num[15]["tone"]) == ("changes_requested", "danger")
    assert (by_num[16]["verdict"], by_num[16]["tone"]) == ("checking", "attention")

    # 3-PR chained stack detected cleanly
    assert len(gp["stacks"]) == 1
    assert gp["stacks"][0] == {
        "id": "stack-10",
        "baseRef": "main",
        "pulls": [10, 11, 12],
        "count": 3,
    }
    assert (by_num[10]["stackGroup"], by_num[10]["stackIndex"]) == ("stack-10", 1)
    assert (by_num[11]["stackGroup"], by_num[11]["stackIndex"]) == ("stack-10", 2)
    assert (by_num[12]["stackGroup"], by_num[12]["stackIndex"]) == ("stack-10", 3)
    assert by_num[13]["stackGroup"] is None
    assert by_num[13]["stackIndex"] is None


def test_parse_remote_url_sanitizes_credentials_paths_and_gates_gh(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # HTTP(S) remotes strip userinfo, password, query, fragment, and trailing .git
    assert ed._parse_remote_url("https://ghp_secret123@github.com/org/repo.git") == (
        "org/repo",
        "https://github.com/org/repo",
    )
    assert ed._parse_remote_url(
        "https://x-access-token:ghs_topsecret@github.com/org/repo.git?token=1#frag"
    ) == ("org/repo", "https://github.com/org/repo")
    assert ed._parse_remote_url("http://user:pass@gitlab.example.com:8443/team/app.git") == (
        "team/app",
        "https://gitlab.example.com/team/app",
    )

    # SSH remotes (both SCP-style and ssh:// URLs) normalize cleanly without credentials
    assert ed._parse_remote_url("git@github.com:org/repo.git") == (
        "org/repo",
        "https://github.com/org/repo",
    )
    assert ed._parse_remote_url("ssh://git@github.com:22/org/repo.git") == (
        "org/repo",
        "https://github.com/org/repo",
    )
    assert ed._parse_remote_url("git@gitlab.com:team/proj") == (
        "team/proj",
        "https://gitlab.com/team/proj",
    )

    # Local filesystem paths, file:// URLs, and malformed/invalid slugs return ("", "")
    fake_home = "/".join(["", "Users", "alice"])
    for bad in (
        "",
        f"{fake_home}/private/repo",
        f"{fake_home}/foo@bar:baz/qux",
        "./local/repo",
        "../sibling/repo",
        f"file://{fake_home}/private/repo",
        "file://github.com/org/repo",
        "https://github.com/only-owner",
        "https://github.com/a/b/c",
        "https://github.com/../evil",
        "https://github.com/org/..",
        "https://github.com/org/.git",
        "https://github.com:badport/org/repo",
        "git@github.com@evil.com:org/repo.git",
        "not a remote",
    ):
        assert ed._parse_remote_url(bad) == ("", ""), f"expected rejection for {bad!r}"

    # Host spoofing via userinfo (`github.com@evil.com`) resolves to evil.com, NOT github.com
    assert ed._parse_remote_url("https://github.com@evil.com/org/repo.git") == (
        "org/repo",
        "https://evil.com/org/repo",
    )

    # Verify gh invocation is strictly gated on github.com + valid slug
    called_cmds: list[list[str]] = []
    real_run = subprocess.run

    def _spy_run(cmd: Any, *args: Any, **kwargs: Any) -> subprocess.CompletedProcess[str]:
        if isinstance(cmd, list) and cmd and cmd[0] == "gh":
            cmd_list = cast("list[Any]", cmd)
            called_cmds.append([str(x) for x in cmd_list])
            if len(cmd_list) >= 2 and cmd_list[1] == "pr":
                return subprocess.CompletedProcess(cmd_list, 0, stdout="[]", stderr="")
            return subprocess.CompletedProcess(
                cmd_list, 0, stdout='{"visibility":"PUBLIC"}', stderr=""
            )
        return cast("subprocess.CompletedProcess[str]", real_run(cast("Any", cmd), *args, **kwargs))

    def _spy_which(name: str) -> str | None:
        return "/usr/bin/gh" if name == "gh" else None

    monkeypatch.setattr(ed.shutil, "which", _spy_which)
    monkeypatch.setattr(ed.subprocess, "run", _spy_run)

    # Non-github.com hosts and invalid targets must NEVER execute `gh`
    for slug, remote in (
        ("org/repo", "https://gitlab.com/org/repo"),
        ("org/repo", "https://github.com.evil.com/org/repo"),
        ("org/repo", "https://github.com@evil.com/org/repo"),
        ("org/repo", "file://github.com/org/repo"),
        ("org/repo", ""),
        ("bad/slug/extra", "https://github.com/bad/slug/extra"),
        ("../evil", "https://github.com/../evil"),
    ):
        assert ed._fetch_github_meta(tmp_path, slug, remote) is None
        assert ed._fetch_github_pulls(tmp_path, slug, remote) == {
            "available": False,
            "pulls": [],
            "stacks": [],
        }
    assert called_cmds == []

    # Valid github.com target invokes `gh repo view --json ... -- <slug>` and `gh pr list -R <slug>`
    meta = ed._fetch_github_meta(tmp_path, "org/repo", "https://github.com/org/repo")
    assert meta == {"visibility": "PUBLIC"}
    pulls = ed._fetch_github_pulls(tmp_path, "org/repo", "https://github.com/org/repo")
    assert pulls["available"] is True
    assert len(called_cmds) == 2

    repo_view_cmd, pr_list_cmd = called_cmds
    assert repo_view_cmd[:3] == ["gh", "repo", "view"]
    assert repo_view_cmd[-2:] == ["--", "org/repo"]
    assert "--json" in repo_view_cmd
    assert repo_view_cmd.index("--json") < repo_view_cmd.index("--")

    assert pr_list_cmd[:5] == ["gh", "pr", "list", "-R", "org/repo"]
    json_fields = pr_list_cmd[pr_list_cmd.index("--json") + 1]
    assert "isCrossRepository" in json_fields.split(",")
    assert "headRepositoryOwner" in json_fields.split(",")

    # Local git remote path must NEVER leak into dossier["repo"]["url"]
    local_repo = tmp_path / "local_origin_repo"
    local_repo.mkdir()
    (local_repo / "README.md").write_text("# Local\n", encoding="utf-8")
    subprocess.run(["git", "init", "-q", "-b", "main"], cwd=local_repo, check=True)
    subprocess.run(["git", "config", "user.email", "dev@example.com"], cwd=local_repo, check=True)
    subprocess.run(["git", "config", "user.name", "Dev"], cwd=local_repo, check=True)
    subprocess.run(
        ["git", "remote", "add", "origin", f"{fake_home}/secret-workspace/upstream"],
        cwd=local_repo,
        check=True,
    )
    subprocess.run(["git", "add", "."], cwd=local_repo, check=True)
    subprocess.run(["git", "commit", "-q", "-m", "feat: init"], cwd=local_repo, check=True)

    d_local = ed.extract_dossier(local_repo, include_github=False)
    assert d_local["repo"]["url"] == ""
    assert fake_home not in json.dumps(d_local)


def test_attach_pr_stacks_excludes_forks_and_default_branch_heads() -> None:
    raw_items = [
        # Fork PR whose headRefName is `main` targeting `main` — must NEVER capture unrelated PRs!
        {
            "number": 100,
            "title": "docs: fork main to main",
            "author": {"login": "contributor"},
            "headRefName": "main",
            "baseRefName": "main",
            "isCrossRepository": True,
            "headRepositoryOwner": {"login": "contributor"},
        },
        # Fork PR with non-default head branch — still excluded as cross-repository parent
        {
            "number": 101,
            "title": "feat: fork feature branch",
            "author": {"login": "contributor"},
            "headRefName": "feat/fork-only",
            "baseRefName": "main",
            "isCrossRepository": True,
            "headRepositoryOwner": {"login": "contributor"},
        },
        # Fork PR inferred via differing headRepositoryOwner even if isCrossRepository omitted
        {
            "number": 102,
            "title": "fix: fork inferred by owner",
            "author": {"login": "otheruser"},
            "headRefName": "fix/inferred-fork",
            "baseRefName": "main",
            "headRepositoryOwner": {"login": "otheruser"},
        },
        # Unrelated same-repo PR targeting main
        {
            "number": 103,
            "title": "fix: unrelated bug",
            "author": {"login": "alice"},
            "headRefName": "fix/unrelated",
            "baseRefName": "main",
            "isCrossRepository": False,
            "headRepositoryOwner": {"login": "upstream"},
        },
        # Same-repo PR whose base matches a fork's headRefName (must not attach to fork PR #101)
        {
            "number": 104,
            "title": "chore: coincidental branch name",
            "author": {"login": "bob"},
            "headRefName": "chore/follow",
            "baseRefName": "feat/fork-only",
            "isCrossRepository": False,
            "headRepositoryOwner": {"login": "upstream"},
        },
        # Legitimate same-repo 2-PR stack
        {
            "number": 200,
            "title": "feat: stack base",
            "author": {"login": "alice"},
            "headRefName": "feat/stack-1",
            "baseRefName": "main",
            "isCrossRepository": False,
            "headRepositoryOwner": {"login": "upstream"},
        },
        {
            "number": 201,
            "title": "feat: stack top",
            "author": {"login": "alice"},
            "headRefName": "feat/stack-2",
            "baseRefName": "feat/stack-1",
            "isCrossRepository": False,
            "headRepositoryOwner": {"login": "upstream"},
        },
    ]

    parsed = ed._parse_github_pulls_payload(raw_items, default_branch="main", repo_owner="upstream")
    by_num = {p["number"]: p for p in parsed["pulls"]}

    assert parsed["stacks"] == [
        {"id": "stack-200", "baseRef": "main", "pulls": [200, 201], "count": 2}
    ]
    for non_stack_num in (100, 101, 102, 103, 104):
        assert by_num[non_stack_num]["stackGroup"] is None
        assert by_num[non_stack_num]["stackIndex"] is None
    assert by_num[102]["isCrossRepository"] is True
    assert (by_num[200]["stackGroup"], by_num[200]["stackIndex"]) == ("stack-200", 1)
    assert (by_num[201]["stackGroup"], by_num[201]["stackIndex"]) == ("stack-200", 2)

    # Custom default_branch (`develop`) and same-branch `head == base` also excluded from parent map
    custom_pulls: list[dict[str, Any]] = [
        {
            "number": 1,
            "headRefName": "develop",
            "baseRefName": "release",
            "isCrossRepository": False,
            "stackGroup": None,
            "stackIndex": None,
        },
        {
            "number": 2,
            "headRefName": "feat/a",
            "baseRefName": "develop",
            "isCrossRepository": False,
            "stackGroup": None,
            "stackIndex": None,
        },
        {
            "number": 3,
            "headRefName": "same",
            "baseRefName": "same",
            "isCrossRepository": False,
            "stackGroup": None,
            "stackIndex": None,
        },
        {
            "number": 4,
            "headRefName": "feat/b",
            "baseRefName": "same",
            "isCrossRepository": False,
            "stackGroup": None,
            "stackIndex": None,
        },
    ]
    assert ed._attach_pr_stacks(custom_pulls, default_branch="develop") == []
    assert all(p["stackGroup"] is None for p in custom_pulls)


def test_scan_ignored_files_incremental_budget_and_non_utf8_dirs(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    class _FakeStat:
        def __init__(self, size: int, mtime: float) -> None:
            self.st_size = size
            self.st_mtime = mtime

    class _FakeEntry:
        def __init__(
            self,
            name: str,
            path: str,
            *,
            is_dir: bool = False,
            size: int = 16,
            mtime: float = 1_700_000_000.0,
        ) -> None:
            self.name = name
            self.path = path
            self._is_dir = is_dir
            self._stat = _FakeStat(size, mtime)

        def is_symlink(self) -> bool:
            return False

        def is_dir(self, *, follow_symlinks: bool = True) -> bool:
            return self._is_dir

        def is_file(self, *, follow_symlinks: bool = True) -> bool:
            return not self._is_dir

        def stat(self, *, follow_symlinks: bool = True) -> _FakeStat:
            return self._stat

    # 1. Incremental cap: a 1,000-entry directory must stop iterating immediately at max_entries
    yielded = 0

    class _CountingScandir:
        def __enter__(self) -> _CountingScandir:
            return self

        def __exit__(self, *exc: object) -> None:
            return None

        def __iter__(self) -> Any:
            nonlocal yielded
            for idx in range(1000):
                yielded += 1
                yield _FakeEntry(f"item_{idx:04d}.bin", str(tmp_path / f"item_{idx:04d}.bin"))

    def _counting_scandir(_p: Any) -> _CountingScandir:
        return _CountingScandir()

    monkeypatch.setattr(ed.os, "scandir", _counting_scandir)
    ignored, trunc, scanned = ed._scan_ignored_files(
        tmp_path, frozenset(), max_entries=5, budget_sec=5.0
    )
    assert trunc is True
    assert scanned == 5
    assert len(ignored) == 5
    assert yielded == 6  # 5 kept + 1 triggering cap; never materialized all 1,000 entries

    # 2. Non-UTF-8 (PEP 383 surrogateescape) directory path must be reopened via raw OS path
    raw_dir_name = "bad\udcffdir"
    raw_dir_path = os.path.join(os.fspath(tmp_path), raw_dir_name)
    opened_paths: list[str] = []

    class _ListScandir:
        def __init__(self, items: list[_FakeEntry]) -> None:
            self._items = items

        def __enter__(self) -> _ListScandir:
            return self

        def __exit__(self, *exc: object) -> None:
            return None

        def __iter__(self) -> Any:
            return iter(self._items)

    def _fake_scandir(path: str | os.PathLike[str]) -> _ListScandir:
        p = os.fspath(path)
        opened_paths.append(p)
        if p == os.fspath(tmp_path):
            return _ListScandir([_FakeEntry(raw_dir_name, raw_dir_path, is_dir=True)])
        if p == raw_dir_path:
            return _ListScandir(
                [_FakeEntry("artifact.bin", os.path.join(raw_dir_path, "artifact.bin"), size=42)]
            )
        raise FileNotFoundError(p)

    monkeypatch.setattr(ed.os, "scandir", _fake_scandir)
    ignored_u, trunc_u, scanned_u = ed._scan_ignored_files(tmp_path, frozenset())
    assert trunc_u is False
    assert scanned_u == 2
    assert raw_dir_path in opened_paths
    assert ignored_u == [("bad\ufffddir/artifact.bin", 42, 1_700_000_000)]
    # Decoded metadata must serialize cleanly as valid UTF-8 JSON
    json.dumps(ignored_u, ensure_ascii=False).encode("utf-8")


def test_build_recency_ignores_future_mtime_on_ignored_artifact() -> None:
    now_ts = 1_770_000_000
    future_2099 = 4_102_444_800  # 2099-12-31T00:00:00Z
    files = [
        {
            "i": 0,
            "path": "src/live.py",
            "name": "live.py",
            "dir": "src",
            "bytes": 100,
            "loc": 5,
            "family": "python",
            "colorLight": "#0285d5",
            "colorDark": "#5caef3",
        },
        {
            "i": 1,
            "path": "src/hour.py",
            "name": "hour.py",
            "dir": "src",
            "bytes": 200,
            "loc": 10,
            "family": "python",
            "colorLight": "#0285d5",
            "colorDark": "#5caef3",
        },
        {
            "i": 2,
            "path": "src/day.py",
            "name": "day.py",
            "dir": "src",
            "bytes": 300,
            "loc": 15,
            "family": "python",
            "colorLight": "#0285d5",
            "colorDark": "#5caef3",
        },
    ]
    tracked_mtimes = {
        "src/live.py": now_ts - 20,
        "src/hour.py": now_ts - 1_200,
        "src/day.py": now_ts - 7_200,
    }
    ignored_files = [("build/bogus_future.bin", 999, future_2099)]

    rec = ed._build_recency(files, tracked_mtimes, ignored_files, now_ts)
    assert rec["nowTs"] == now_ts
    by_id = {t["id"]: t for t in rec["tiers"]}
    assert by_id["live"]["trackedFiles"] == 1
    assert by_id["live"]["totalFiles"] == 2  # tracked live.py + clamped ignored artifact (age 0)
    assert by_id["hour"]["trackedFiles"] == 1
    assert by_id["day"]["trackedFiles"] == 1
    assert by_id["older"]["trackedFiles"] == 0
    assert rec["recentFiles"][0]["path"] == "src/live.py"
    assert rec["recentFiles"][0]["ageSec"] == 20


def test_safe_inline_script_neutralizes_html_comments_and_modal_aria(
    vizz_dossier: dict[str, Any],
) -> None:
    sample = 'function f(t) { if (t.startsWith("<!--")) { return "<script>x</ScRiPt></script>"; } return ""; }'
    guarded = bd._safe_inline_script(sample)
    assert "<!--" not in guarded
    assert "</script" not in guarded.lower()
    assert r"<\!--" in guarded
    assert r"<\/ScRiPt>" in guarded
    assert r"<\/script>" in guarded

    # Verify rendered dossier HTML has zero raw `<!--` inside inline <script> blocks
    # and wires `aria-labelledby="plate-modal-title"` on `#plate-modal`.
    rendered = bd.render_dossier_html(vizz_dossier)
    assert (
        '<div class="plate-modal" id="plate-modal" role="dialog" aria-modal="true" '
        'aria-labelledby="plate-modal-title" aria-hidden="true"></div>'
    ) in rendered

    script_bodies = re.findall(r"<script>([\s\S]*?)</script>", rendered)
    assert len(script_bodies) == 3
    for body in script_bodies:
        assert "<!--" not in body
        assert "</script" not in body.lower()

    # If Node.js is available, confirm the neutralized JS still parses and evaluates identically
    if ed.shutil.which("node"):
        check_js = (
            guarded
            + "\n"
            + 'if (f("<" + "!-- ok") !== "<script>x<" + "/ScRiPt><" + "/script>") { process.exit(2); }\n'
        )
        proc = subprocess.run(
            ["node", "-e", check_js],
            capture_output=True,
            text=True,
            check=False,
        )
        assert proc.returncode == 0, proc.stderr
        # Also syntax-check the full combined inline JS bundle
        bundle_proc = subprocess.run(
            ["node", "--check"],
            input=script_bodies[1],
            capture_output=True,
            text=True,
            check=False,
        )
        assert bundle_proc.returncode == 0, bundle_proc.stderr


def test_extension_family_alignment_across_population_files_and_dir_tree(tmp_path: Path) -> None:
    repo = tmp_path / "ext_align"
    (repo / "docs").mkdir(parents=True)
    (repo / "include").mkdir()
    (repo / "scripts").mkdir()
    (repo / "archives").mkdir()
    (repo / ".gitignore").write_text("ignored.whl\n", encoding="utf-8")

    (repo / "docs" / "intro.mdx").write_text("# MDX Intro\n\nHello.\n", encoding="utf-8")
    (repo / "docs" / "notes.markdown").write_text("# Notes\n\nBody.\n", encoding="utf-8")
    (repo / "include" / "api.hxx").write_text("inline int f() { return 1; }\n", encoding="utf-8")
    (repo / "scripts" / "gui.pyw").write_text("def run():\n    return 1\n", encoding="utf-8")
    (repo / "archives" / "demo.whl").write_bytes(b"PK\x03\x04" + b"\x00" * 32)
    (repo / "ignored.whl").write_bytes(b"PK\x03\x04" + b"\x00" * 32)

    d = ed.extract_dossier(repo, include_github=False)
    expected = {
        "docs/intro.mdx": "markdown",
        "docs/notes.markdown": "markdown",
        "include/api.hxx": "c-cpp",
        "scripts/gui.pyw": "python",
        "archives/demo.whl": "archives",
    }

    # 1. `files` classifies every extended suffix identically to `_POPULATION_EXT_TO_FAM`
    files_by_path = {f["path"]: f for f in d["files"]}
    for rel, exp_fam in expected.items():
        assert files_by_path[rel]["family"] == exp_fam, f"files mismatch for {rel}"

    # 2. `population` breakdown records those exact extensions under the same families
    pop_ext_to_fam: dict[str, str] = {}
    for grp in d["population"]["breakdown"]["groups"]:
        for fam in grp["families"]:
            for ext_entry in fam["extensions"]:
                pop_ext_to_fam[ext_entry["ext"]] = fam["id"]
    for rel, exp_fam in expected.items():
        ext = "." + rel.rsplit(".", 1)[1]
        assert pop_ext_to_fam[ext] == exp_fam, f"population mismatch for {rel}"

    # 3. `dirTree` classifies both tracked and ignored files identically
    tree_fams: dict[str, str] = {}

    def _collect_tree(node: dict[str, Any]) -> None:
        for tf in node["topFiles"]:
            tree_fams[str(tf["path"])] = str(tf["family"])
        for child in node["children"]:
            _collect_tree(child)

    _collect_tree(d["dirTree"])
    for rel, exp_fam in expected.items():
        assert tree_fams[rel] == exp_fam, f"dirTree mismatch for {rel}"
    assert tree_fams["ignored.whl"] == "archives"


def _assert_loc_summary_conserved(d: dict[str, Any]) -> None:
    ls = d["locSummary"]
    assert ls["analyzer"] == "fdu/code-sloc-v1"
    tot = ls["totals"]
    assert tot["files"] == len(d["files"])

    # Group conservation across all semantic measures
    for field in (
        "files",
        "analyzedFiles",
        "bytes",
        "codeLines",
        "commentLines",
        "codeBlankLines",
        "blankLines",
        "nonblankLines",
        "physicalLines",
    ):
        assert sum(g["totals"][field] for g in ls["groups"]) == tot[field], f"group {field}"
        assert sum(r[field] for r in ls["byRole"].values()) == tot[field], f"byRole {field}"
        for g in ls["groups"]:
            assert sum(row[field] for row in g["rows"]) == g["totals"][field], f"{g['id']}.{field}"

    # Every row conserves across roles and extensions
    for g in ls["groups"]:
        for row in g["rows"]:
            for field in (
                "files",
                "analyzedFiles",
                "bytes",
                "codeLines",
                "commentLines",
                "blankLines",
                "nonblankLines",
                "physicalLines",
            ):
                assert sum(r[field] for r in row["roles"]) == row[field]
                assert sum(e[field] for e in row["extensions"]) == row[field]

    # codeRows match the exact fdu CODE table conservation
    assert sum(r["codeLines"] for r in ls["codeRows"]) == tot["codeLines"]
    assert sum(r["commentLines"] for r in ls["codeRows"]) == tot["commentLines"]
    assert sum(r["analyzedFiles"] for r in ls["codeRows"]) == tot["analyzedFiles"]
    assert sum(r["files"] for r in ls["codeRows"]) == tot["sourceFiles"]


def test_loc_summary_semantic_fdu_conservation(
    vizz_dossier: dict[str, Any], tmp_path: Path
) -> None:
    # 1. Verify on the full vizz repository dossier
    _assert_loc_summary_conserved(vizz_dossier)
    v_tot = vizz_dossier["locSummary"]["totals"]
    assert v_tot["codeLines"] > 40_000
    assert v_tot["commentLines"] > 1_000
    assert v_tot["analyzedFiles"] >= 90
    code_ids = [r["id"] for r in vizz_dossier["locSummary"]["codeRows"]]
    assert "javascript" in code_ids and "python" in code_ids and "typescript" in code_ids

    # 2. Verify exact semantic SLOC vs non-SLOC line accounting on a synthetic repo
    repo = tmp_path / "sloc_repo"
    (repo / "src").mkdir(parents=True)
    (repo / "tests").mkdir()
    (repo / "docs").mkdir()
    (repo / "src" / "app.py").write_text(
        "# Module header comment\n"
        "\n"
        "def add(a: int, b: int) -> int:\n"
        "    # Compute sum\n"
        "    return a + b\n",
        encoding="utf-8",
    )
    (repo / "tests" / "test_app.py").write_text(
        "# Test comment\n"
        "from src.app import add\n"
        "\n"
        "def test_add() -> None:\n"
        "    assert add(1, 2) == 3\n",
        encoding="utf-8",
    )
    (repo / "src" / "ui.ts").write_text(
        "/* block comment\n   second line */\n\nexport const answer = 42;\n",
        encoding="utf-8",
    )
    (repo / "src" / "theme.css").write_text(
        "/* css comment */\n\n.card { color: inherit; }\n",
        encoding="utf-8",
    )
    (repo / "docs" / "guide.md").write_text(
        "# Guide\n\nSome prose line.\n",
        encoding="utf-8",
    )
    (repo / "data.json").write_text('{\n  "ok": true\n}\n', encoding="utf-8")

    d = ed.extract_dossier(repo, include_github=False)
    _assert_population_conserved(d["population"])
    _assert_loc_summary_conserved(d)

    ls = d["locSummary"]
    rows_by_id = {r["id"]: r for g in ls["groups"] for r in g["rows"]}

    py = rows_by_id["python"]
    assert py["slocSupported"] is True
    assert py["files"] == 2 and py["analyzedFiles"] == 2
    assert py["codeLines"] == 5
    assert py["commentLines"] == 3
    assert py["blankLines"] == 2
    assert py["physicalLines"] == 10
    assert {r["id"] for r in py["roles"]} == {"authored-source", "test"}

    ts = rows_by_id["typescript"]
    assert ts["slocSupported"] is True
    assert ts["codeLines"] == 1
    assert ts["commentLines"] == 2
    assert ts["blankLines"] == 1
    assert ts["physicalLines"] == 4

    # CSS is in the code group, unsupported for semantic SLOC, with real nonblank/blank lines
    css = rows_by_id["css"]
    assert css["group"] == "code"
    assert css["slocSupported"] is False
    assert css["codeLines"] == 0 and css["commentLines"] == 0
    assert css["nonblankLines"] == 2 and css["blankLines"] == 1 and css["physicalLines"] == 3

    md = rows_by_id["markdown"]
    assert md["group"] == "docs"
    assert md["slocSupported"] is False
    assert md["nonblankLines"] == 2 and md["blankLines"] == 1 and md["physicalLines"] == 3

    jsn = rows_by_id["json"]
    assert jsn["group"] == "data"
    assert jsn["physicalLines"] == 3


def test_large_repo_embed_prioritizes_chart_heroes_over_giant_docs(tmp_path: Path) -> None:
    """Giant priority Markdown reports must never starve deep coupled source files."""
    from vizz import fdu_graph

    docs_dir = tmp_path / "reports"
    src_dir = tmp_path / "packages" / "core" / "src" / "core"
    docs_dir.mkdir(parents=True)
    src_dir.mkdir(parents=True)

    records: list[fdu_graph.NativeFileRecord] = []
    texts: dict[str, str] = {}
    roles: dict[str, str] = {}
    docs_catalog: list[dict[str, Any]] = []
    files: list[dict[str, Any]] = []

    # 36 giant 520 KiB Markdown reports (~18.7 MiB total > MAX_EMBED_TOTAL_BYTES)
    big_doc_body = "# Huge Generated Report\n\n" + ("word " * 100 + "\n") * 1050
    for idx in range(36):
        rel = f"reports/report_{idx:02d}.md"
        p = tmp_path / rel
        p.write_text(big_doc_body, encoding="utf-8")
        sz = p.stat().st_size
        records.append(fdu_graph.NativeFileRecord(rel_path=rel, path=p, bytes=sz))
        texts[rel] = big_doc_body
        roles[rel] = "doc"
        docs_catalog.append({"path": rel, "inLinks": 5, "loc": 1050})
        files.append(
            {
                "path": rel,
                "role": "doc",
                "group": "reports",
                "loc": 1050,
                "inCode": 0,
                "outCode": 0,
                "tangleIndex": 0,
                "symbolCount": 0,
                "commits": 1,
            }
        )

    # Deeply nested prominent hub source file (>64 KiB)
    hero_rel = "packages/core/src/core/engine_hub.py"
    hero_body = "# Engine Hub\n\n" + "".join(
        f"def compute_{i}(x: int) -> int:\n    return x + {i}\n\n" for i in range(1800)
    )
    hero_path = tmp_path / hero_rel
    hero_path.write_text(hero_body, encoding="utf-8")
    hero_sz = hero_path.stat().st_size
    assert hero_sz > ed.MAX_LARGE_REPO_FILE_BYTES
    records.append(fdu_graph.NativeFileRecord(rel_path=hero_rel, path=hero_path, bytes=hero_sz))
    texts[hero_rel] = hero_body
    roles[hero_rel] = "authored-source"
    files.append(
        {
            "path": hero_rel,
            "role": "authored-source",
            "group": "packages",
            "loc": 3600,
            "inCode": 45,
            "outCode": 5,
            "tangleIndex": 225,
            "symbolCount": 180,
            "commits": 12,
        }
    )

    gz_b64 = ed._build_contents_gz_b64(
        records,
        texts,
        roles,
        docs_catalog,
        files=files,
        annotations=[{"targets": [hero_rel]}],
    )
    embedded = _decode_embedded(gz_b64)
    assert hero_rel in embedded, "prominent hub source file must be embedded even with 18+ MiB docs"
    assert "def compute_0" in embedded[hero_rel]
    assert "truncated for offline dossier archive" in embedded[hero_rel]
    # Priority docs also stay embedded (capped cleanly) without consuming all 16 MiB
    embedded_docs = [k for k in embedded if k.startswith("reports/")]
    assert len(embedded_docs) >= 20


def _git_commit_at(repo: Path, message: str, iso_date: str) -> None:
    env = {
        **os.environ,
        "GIT_AUTHOR_NAME": "Test Dev",
        "GIT_AUTHOR_EMAIL": "dev@example.test",
        "GIT_COMMITTER_NAME": "Test Dev",
        "GIT_COMMITTER_EMAIL": "dev@example.test",
        "GIT_AUTHOR_DATE": iso_date,
        "GIT_COMMITTER_DATE": iso_date,
    }
    subprocess.run(["git", "add", "-A"], cwd=repo, check=True, env=env, capture_output=True)
    subprocess.run(
        ["git", "commit", "-q", "-m", message],
        cwd=repo,
        check=True,
        env=env,
        capture_output=True,
    )


def test_river_module_classifier_and_src_pkg_grouping(tmp_path: Path) -> None:
    """Standard container prefixes map to real compilation units instead of collapsing into other/."""
    cases = {
        "src/app_core/server.py": "src/app_core",
        "src/app_core/sub/handler.py": "src/app_core",
        "src/main.rs": "src",
        "packages/web/src/index.ts": "packages/web",
        "crates/engine-core/src/scan/walk.rs": "crates/engine-core",
        "apps/desktop/src/main.ts": "apps/desktop",
        "plugins/viewer/index.js": "plugins/viewer",
        "lib/parser/lex.py": "lib/parser",
        "services/auth/handler.go": "services/auth",
        "python/src/demo_pkg/cli.py": "python/src/demo_pkg",
        "python/tests/test_cli.py": "python/tests",
        "typescript/src/chart.js": "typescript/src",
        "typescript/tests/test_chart.mjs": "typescript/tests",
        "explorations/demo-exp/app.js": "explorations/demo-exp",
        "cmd/server/main.go": "cmd/server",
        "internal/cache/store.go": "internal/cache",
        "docs/guide.md": "docs",
        "tests/test_smoke.py": "tests",
        "devtools/check.py": "devtools",
        "README.md": "root",
        ".github/workflows/ci.yml": "other",
    }
    for rel, expected in cases.items():
        assert ed._classify_river_module(rel) == expected, f"{rel} -> expected {expected}"

    # End-to-end git repo with src/<pkg>/ alongside plugins/, apps/, docs/, tests/
    repo = tmp_path / "src_pkg_repo"
    repo.mkdir()
    subprocess.run(["git", "init", "-q", "-b", "main"], cwd=repo, check=True)
    (repo / "src" / "app_core").mkdir(parents=True)
    (repo / "plugins" / "viewer").mkdir(parents=True)
    (repo / "apps" / "desktop").mkdir(parents=True)
    (repo / "docs").mkdir()
    (repo / "tests").mkdir()

    (repo / "src" / "app_core" / "server.py").write_text(
        "def start() -> int:\n    return 200\n" * 15, encoding="utf-8"
    )
    (repo / "plugins" / "viewer" / "index.js").write_text(
        "export const render = () => 1;\n" * 8, encoding="utf-8"
    )
    (repo / "apps" / "desktop" / "main.ts").write_text(
        "export function boot(): void {}\n" * 6, encoding="utf-8"
    )
    (repo / "docs" / "guide.md").write_text("# Guide\n\nIntro line.\n", encoding="utf-8")
    (repo / "tests" / "test_server.py").write_text(
        "def test_ok():\n    assert True\n", encoding="utf-8"
    )
    _git_commit_at(repo, "feat: initial layout (#1)", "2026-01-01T10:00:00Z")

    (repo / "src" / "app_core" / "router.py").write_text(
        "def route(path: str) -> str:\n    return path\n" * 10, encoding="utf-8"
    )
    _git_commit_at(repo, "feat: add router (#2)", "2026-01-03T10:00:00Z")

    d = ed.extract_dossier(repo, include_github=False)
    river = d["gitHistory"]["river"]
    series_ids = [s["id"] for s in river["series"]]
    mod_series_ids = [s["id"] for s in river["moduleSeries"]]
    assert series_ids == mod_series_ids
    assert "src/app_core" in series_ids
    assert "plugins/viewer" in series_ids
    assert "apps/desktop" in series_ids
    assert "other" not in series_ids
    assert len(river["deltaSeries"]) == len(river["series"])

    # PR lineage subsystems align with the real module unit
    pr_lin = d["gitHistory"]["prLineage"]
    assert "src/app_core/router.py" in pr_lin["paths"]
    idx = pr_lin["paths"].index("src/app_core/router.py")
    assert pr_lin["subsystems"][idx] == "src/app_core"
    assert pr_lin["languages"][idx] == "python"

    # Long-tail capping: 11 distinct top-level modules -> top 8 + genuine "other" tail
    tail_repo = tmp_path / "tail_repo"
    tail_repo.mkdir()
    subprocess.run(["git", "init", "-q", "-b", "main"], cwd=tail_repo, check=True)
    for idx in range(1, 12):
        mod_dir = tail_repo / f"mod_{idx:02d}"
        mod_dir.mkdir()
        (mod_dir / "work.py").write_text("X = 1\n" * (20 - idx), encoding="utf-8")
    _git_commit_at(tail_repo, "feat: add 11 modules", "2026-02-01T10:00:00Z")
    d_tail = ed.extract_dossier(tail_repo, include_github=False)
    t_river = d_tail["gitHistory"]["river"]
    t_ids = [s["id"] for s in t_river["series"]]
    assert len(t_ids) == ed.MAX_RIVER_MODULES + 1
    assert t_ids[-1] == "other"
    assert "mod_01" in t_ids and "mod_08" in t_ids
    assert "mod_09" not in t_ids and "mod_11" not in t_ids
    # Tail sum matches mod_09 (11L) + mod_10 (10L) + mod_11 (9L) = 30L
    other_ser = next(s for s in t_river["series"] if s["id"] == "other")
    assert other_ser["values"][-1] == 30


def test_river_language_series_emission_and_tail_cap(tmp_path: Path) -> None:
    """gitHistory.river.languageSeries tracks cumulative LOC per language on the shared bucket grid."""
    repo = tmp_path / "multi_lang_repo"
    repo.mkdir()
    subprocess.run(["git", "init", "-q", "-b", "main"], cwd=repo, check=True)
    (repo / "src").mkdir()

    (repo / "src" / "engine.rs").write_text("pub fn run() -> i32 { 1 }\n" * 20, encoding="utf-8")
    (repo / "src" / "app.ts").write_text("export const x: number = 1;\n" * 12, encoding="utf-8")
    (repo / "src" / "tool.py").write_text("def main():\n    return 0\n" * 8, encoding="utf-8")
    _git_commit_at(repo, "feat: rust ts py core", "2026-01-01T10:00:00Z")

    (repo / "src" / "widget.js").write_text("export const w = 2;\n" * 10, encoding="utf-8")
    (repo / "src" / "theme.css").write_text(".box { margin: 0; }\n" * 6, encoding="utf-8")
    (repo / "README.md").write_text("# Demo\n\nOverview.\n" * 4, encoding="utf-8")
    _git_commit_at(repo, "docs: add js css markdown", "2026-01-10T10:00:00Z")

    d = ed.extract_dossier(repo, include_github=False)
    river = d["gitHistory"]["river"]
    lang_series = river["languageSeries"]
    assert lang_series, "expected non-empty gitHistory.river.languageSeries"
    by_id = {s["id"]: s for s in lang_series}
    for lid, expected_label in (
        ("rust", "Rust"),
        ("typescript", "TypeScript"),
        ("python", "Python"),
        ("javascript", "JavaScript"),
        ("css", "CSS"),
        ("markdown", "Markdown"),
    ):
        assert lid in by_id, f"missing languageSeries entry {lid}"
        entry = by_id[lid]
        assert entry["name"] == expected_label
        assert entry["colorLight"].startswith("#")
        assert entry["colorDark"].startswith("#")
        assert len(entry["values"]) == len(river["labels"])
        assert entry["values"][-1] > 0

    # Verify >8 distinct languages cap cleanly into top 8 + Other tail
    many_repo = tmp_path / "many_lang_repo"
    many_repo.mkdir()
    subprocess.run(["git", "init", "-q", "-b", "main"], cwd=many_repo, check=True)
    ext_specs = [
        ("a.rs", 20),
        ("b.py", 18),
        ("c.ts", 16),
        ("d.js", 14),
        ("e.go", 12),
        ("f.css", 10),
        ("g.html", 9),
        ("h.md", 8),
        ("i.sql", 6),
        ("j.rb", 4),
    ]
    for fname, n_lines in ext_specs:
        (many_repo / fname).write_text("line\n" * n_lines, encoding="utf-8")
    _git_commit_at(many_repo, "feat: ten languages", "2026-03-01T10:00:00Z")
    d_many = ed.extract_dossier(many_repo, include_github=False)
    many_langs = d_many["gitHistory"]["river"]["languageSeries"]
    assert len(many_langs) == ed.MAX_RIVER_LANGUAGES + 1
    assert many_langs[-1]["id"] == "other"
    assert many_langs[-1]["name"] == "Other"
    assert many_langs[-1]["values"][-1] == 10


def test_dynamic_build_seam_without_hardcoded_vizdoc_path(tmp_path: Path) -> None:
    """extract_dossier.py must not hardcode typescript/src/vizdoc.js and must resolve build seams dynamically."""
    src_text = Path(ed.__file__).read_text(encoding="utf-8")
    assert "typescript/src/vizdoc.js" not in src_text

    repo = tmp_path / "dynamic_seam_repo"
    (repo / "pypkg" / "src" / "demoapp").mkdir(parents=True)
    (repo / "frontend" / "src").mkdir(parents=True)
    (repo / "pypkg" / "pyproject.toml").write_text(
        '[project]\nname = "demoapp"\nversion = "0.1.0"\n', encoding="utf-8"
    )
    (repo / "pypkg" / "hatch_build.py").write_text(
        "from pathlib import Path\n"
        "def bundle(root: Path) -> Path:\n"
        '    return root.parent / "frontend" / "src"\n',
        encoding="utf-8",
    )
    (repo / "pypkg" / "src" / "demoapp" / "web_assets.py").write_text(
        "from pathlib import Path\n"
        "def locate(root: Path) -> Path:\n"
        '    return root / "frontend/src"\n',
        encoding="utf-8",
    )
    (repo / "frontend" / "package.json").write_text(
        json.dumps({"name": "@demo/frontend", "version": "0.1.0", "private": True}),
        encoding="utf-8",
    )
    (repo / "frontend" / "src" / "main.ts").write_text(
        "export function startApp(): number { return 1; }\n", encoding="utf-8"
    )
    (repo / "frontend" / "src" / "util.ts").write_text(
        "export const helper = (): number => 2;\n", encoding="utf-8"
    )

    d = ed.extract_dossier(repo, include_github=False)
    idx_to_path = {f["i"]: f["path"] for f in d["files"]}
    build_seams = {
        (idx_to_path[e["f"]], idx_to_path[e["t"]])
        for e in d["edges"]["code"]
        if e["k"] == "build-seam"
    }
    assert ("pypkg/hatch_build.py", "frontend/src/main.ts") in build_seams
    assert ("pypkg/src/demoapp/web_assets.py", "frontend/src/main.ts") in build_seams


def test_extract_and_build_dossier_content_mode_none(tmp_path: Path) -> None:
    """content_mode='none' skips gzipped file embedding while preserving full metadata."""
    repo = tmp_path / "live_repo"
    (repo / "src").mkdir(parents=True)
    subprocess.run(["git", "init", "-q", "-b", "main"], cwd=repo, check=True)
    (repo / "README.md").write_text("# Live Repo\n\nFast on-demand serving.\n", encoding="utf-8")
    (repo / "src" / "core.py").write_text(
        "def compute(x: int) -> int:\n    return x * 2\n", encoding="utf-8"
    )
    (repo / "src" / "app.py").write_text(
        "from core import compute\n\ndef main() -> int:\n    return compute(21)\n",
        encoding="utf-8",
    )
    _git_commit_at(repo, "feat: initial commit (#1)", "2026-04-01T10:00:00Z")

    d_full = ed.extract_dossier(repo, include_github=False, content_mode="full")
    d_none = ed.extract_dossier(repo, include_github=False, content_mode="none")

    assert REQUIRED_TOP_KEYS.issubset(d_none.keys())
    assert d_full["fileContentsGzB64"] != ""
    assert d_none["fileContentsGzB64"] == ""
    assert d_none["kpis"] == d_full["kpis"]
    assert d_none["files"] == d_full["files"]
    assert d_none["gitHistory"] == d_full["gitHistory"]
    assert d_none["population"] == d_full["population"]
    assert d_none["edges"] == d_full["edges"]
    assert d_none["kpis"]["totalFiles"] == 3
    assert d_none["kpis"]["totalSymbols"] >= 2
    assert d_none["gitHistory"]["river"]["series"]

    out_html = tmp_path / "out" / "dossier-none.html"
    built = bd.build_dossier_html(
        repo,
        out_html,
        include_github=False,
        content_mode="none",
        font_cache=tmp_path / "empty-fonts",
    )
    assert built["fileContentsGzB64"] == ""
    rendered = out_html.read_text(encoding="utf-8")
    assert '"fileContentsGzB64":""' in rendered

    with pytest.raises(ValueError, match="Invalid content_mode"):
        vizz.extract_dossier(repo, content_mode="invalid")  # type: ignore[arg-type]

    with pytest.raises(ValueError, match="Invalid content_mode"):
        vizz.build_dossier(repo, out_html, content_mode="invalid")  # type: ignore[arg-type]


def test_render_live_dossier_html_csp_and_assets(tmp_path: Path) -> None:
    """render_live_dossier_html emits CSP-safe external script tags and JSON data block."""
    repo = tmp_path / "csp_repo"
    repo.mkdir()
    (repo / "README.md").write_text("# CSP Repo\n\nLive test.\n", encoding="utf-8")
    (repo / "main.py").write_text("def run() -> int:\n    return 1\n", encoding="utf-8")
    d = ed.extract_dossier(repo, include_github=False, content_mode="none")
    d["repo"]["name"] = "</script><script>alert(1)</script>"

    empty_cache = tmp_path / "empty-font-cache"
    live_html = bd.render_live_dossier_html(
        d,
        fontset="public",
        font_cache=empty_cache,
        script_urls=[
            "/assets/_vizz_live_bridge.js",
            *(f"/assets/{fn}" for fn in (*bd.WEB_KIT_SCRIPTS, *bd.DOSSIER_SCRIPTS)),
        ],
    )
    assert 'data-app-font="public"' in live_html
    assert '<link rel="stylesheet" href="/assets/atlas.css">' in live_html
    assert 'id="vizz-fontset-css" href="/api/fonts/fontsets/public.css?v=' in live_html
    assert '<link rel="stylesheet" href="/assets/dossier.css">' in live_html
    assert '<script id="dossier-data" type="application/json">' in live_html
    assert '<script src="/assets/_vizz_live_bridge.js"></script>' in live_html
    for script_name in (*bd.WEB_KIT_SCRIPTS, *bd.DOSSIER_SCRIPTS):
        assert f'<script src="/assets/{script_name}"></script>' in live_html
    # Zero inline executable <script> elements (every <script> either has type="application/json" or src="...")
    script_open_tags = re.findall(r"<script\b[^>]*>", live_html, flags=re.IGNORECASE)
    assert len(script_open_tags) == 1 + 1 + len(bd.WEB_KIT_SCRIPTS) + len(bd.DOSSIER_SCRIPTS)
    for tag in script_open_tags:
        assert 'type="application/json"' in tag or 'src="' in tag
    assert "</script><script>alert(1)" not in live_html


def test_top_level_vizz_exports_and_cli_build_dossier_extract(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """Top-level vizz exports and unified CLI build/dossier/extract commands work end to end."""
    # 1. Clean public Python API exports on `vizz`
    assert isinstance(vizz.__version__, str) and vizz.__version__
    assert callable(vizz.extract_dossier)
    assert callable(vizz.build_dossier)
    assert callable(vizz.render_dossier_html)
    assert callable(vizz.serve_repository)
    for export_name in (
        "__version__",
        "extract_dossier",
        "build_dossier",
        "render_dossier_html",
        "serve_repository",
    ):
        assert export_name in vizz.__all__

    repo = tmp_path / "cli_demo"
    (repo / "src").mkdir(parents=True)
    subprocess.run(["git", "init", "-q", "-b", "main"], cwd=repo, check=True)
    (repo / "README.md").write_text("# CLI Demo\n\nUnified dossier CLI test.\n", encoding="utf-8")
    (repo / "src" / "math_ops.py").write_text(
        "def double(n: int) -> int:\n    return n * 2\n", encoding="utf-8"
    )
    _git_commit_at(repo, "feat: initial cli demo", "2026-04-02T12:00:00Z")
    empty_fonts = tmp_path / "empty-fonts"

    # Direct top-level API smoke check
    extracted = vizz.extract_dossier(repo, include_github=False, content_mode="none")
    assert extracted["schema"] == "vizz.dossier/2"
    rendered = vizz.render_dossier_html(extracted, font_cache=empty_fonts)
    assert "VizzDossierApp.mount" in rendered
    api_out = tmp_path / "api-dossier.html"
    built = vizz.build_dossier(repo, api_out, font_cache=empty_fonts)
    assert built["schema"] == "vizz.dossier/2"
    assert api_out.is_file()

    # 2. `vizz build <repo> --out ...`
    build_out = tmp_path / "out" / "custom-build.html"
    rc_build = cli.main(
        ["build", str(repo), "--out", str(build_out), "--font-cache", str(empty_fonts)]
    )
    assert rc_build == 0
    assert build_out.is_file()
    build_stdout = capsys.readouterr().out
    assert str(build_out) in build_stdout
    assert "files" in build_stdout
    assert "VizzDossierApp.mount" in build_out.read_text(encoding="utf-8")

    # 3. `vizz build <repo>` with default --out writes dist/<repo>-dossier.html in cwd
    work_cwd = tmp_path / "work"
    work_cwd.mkdir()
    monkeypatch.chdir(work_cwd)
    rc_default_out = cli.main(["build", str(repo), "--font-cache", str(empty_fonts)])
    assert rc_default_out == 0
    default_html = work_cwd / "dist" / "cli_demo-dossier.html"
    assert default_html.is_file()
    capsys.readouterr()

    # 4. `vizz dossier <repo> --out ...` alias works identically to `vizz build`
    dossier_out = tmp_path / "out" / "alias-dossier.html"
    rc_alias = cli.main(
        [
            "dossier",
            str(repo),
            "--out",
            str(dossier_out),
            "--content-mode",
            "none",
            "--font-cache",
            str(empty_fonts),
        ]
    )
    assert rc_alias == 0
    assert dossier_out.is_file()
    assert '"fileContentsGzB64":""' in dossier_out.read_text(encoding="utf-8")
    capsys.readouterr()

    # 5. `vizz extract <repo> --format dossier --out ...` writes vizz.dossier/2 JSON
    json_out = tmp_path / "out" / "demo-dossier.json"
    rc_ext = cli.main(
        [
            "extract",
            str(repo),
            "--format",
            "dossier",
            "--out",
            str(json_out),
            "--content-mode",
            "none",
        ]
    )
    assert rc_ext == 0
    assert json_out.is_file()
    parsed = json.loads(json_out.read_text(encoding="utf-8"))
    assert parsed["schema"] == "vizz.dossier/2"
    assert parsed["kpis"]["totalFiles"] == 2
    assert parsed["fileContentsGzB64"] == ""
    capsys.readouterr()

    # 6. `vizz extract <repo> --format graph --out <dir>` writes legacy fdu.graph/1 fixtures
    graph_dir = tmp_path / "out" / "graph-fixtures"
    rc_graph = cli.main(["extract", str(repo), "--format", "graph", "--out", str(graph_dir)])
    assert rc_graph == 0
    assert (graph_dir / "fdu-repo.graph.json").is_file()
    assert (graph_dir / "fdu-crates.graph.json").is_file()
