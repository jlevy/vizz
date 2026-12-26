"""Tests for the repo-agnostic vizz.dossier/1 extractor."""

from __future__ import annotations

import base64
import gzip
import json
import subprocess
import sys
from pathlib import Path
from typing import Any

import pytest

DOSSIER_DIR = Path(__file__).resolve().parent
VIZZ_ROOT = DOSSIER_DIR.parents[1]
FDU_ROOT = VIZZ_ROOT.parent / "fdu"
OVERLAY_PATH = DOSSIER_DIR / "vizz_overlay.json"

if str(DOSSIER_DIR) not in sys.path:
    sys.path.insert(0, str(DOSSIER_DIR))

import build_dossier as bd  # noqa: E402
import extract_dossier as ed  # noqa: E402

REQUIRED_TOP_KEYS = {
    "schema",
    "generatedAt",
    "repo",
    "kpis",
    "languages",
    "roles",
    "gitHistory",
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
    data = json.loads(raw.decode("utf-8"))
    assert isinstance(data, dict)
    return data


@pytest.fixture(scope="module")
def vizz_dossier() -> dict[str, Any]:
    return ed.extract_dossier(VIZZ_ROOT, overlay_path=OVERLAY_PATH, include_github=False)


def test_vizz_schema_and_kpis(vizz_dossier: dict[str, Any]) -> None:
    assert REQUIRED_TOP_KEYS.issubset(vizz_dossier.keys())
    assert vizz_dossier["schema"] == "vizz.dossier/1"
    # Verify full JSON round-trip
    roundtripped = json.loads(json.dumps(vizz_dossier))
    assert roundtripped["schema"] == "vizz.dossier/1"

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
    assert vizz_dossier["languages"][0]["family"] == "javascript"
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
    assert 8 <= len(gh["river"]["labels"]) <= 20
    assert gh["river"]["series"]
    for s in gh["river"]["series"]:
        assert len(s["values"]) == len(gh["river"]["labels"])
    assert any(m["kind"] == "init" for m in gh["milestones"])
    assert any(m["kind"] == "pr-merge" for m in gh["milestones"])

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
    ts_pkg = pkgs["typescript"]
    assert len(ts_pkg["exportedFiles"]) >= 32
    assert len(ts_pkg["unexportedFiles"]) == 8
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
    assert ann_by_id["ann-plate-registry-unwired"]["posture"] == "possible-accidental"
    assert ann_by_id["ann-hatch-clean-piercing"]["posture"] == "clean-piercing"
    assert ann_by_id["ann-sidekick-piercing"]["posture"] == "boundary-friction"
    assert len(ann_by_id["ann-quad-ceremony"]["targets"]) >= 24
    # Replaced heuristic IDs must not duplicate curated entries
    assert "h-pierce-metabrowser-atlas-python" not in ann_by_id
    assert "h-tangle-serve.py" not in ann_by_id
    # Majority of ordinary files remain completely un-stamped
    annotated_paths = {p for a in annotations for p in a["targets"]}
    assert len(annotated_paths) < len(vizz_dossier["files"]) * 0.55

    audit = vizz_dossier["complexityAudit"]
    unwired_paths = {u["path"] for u in audit["unwiredExports"]}
    assert "typescript/src/plate_registry.js" in unwired_paths
    assert "typescript/src/vizdoc.js" not in unwired_paths

    piercings = audit["privatePiercings"]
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
    assert len(serve_piercing["symbols"]) >= 5

    tangle_paths = {t["path"] for t in audit["tangleHotspots"]}
    assert "python/src/vizz/atlas_data.py" in tangle_paths
    assert "python/src/vizz/serve.py" in tangle_paths

    docs_by_path = {d["path"]: d for d in vizz_dossier["docsCatalog"]}
    assert docs_by_path["docs/design-principles.md"]["inLinks"] >= 5
    assert docs_by_path["docs/design-principles.md"]["hasGuidelinesFooter"] is True
    assert docs_by_path["README.md"]["staleFindings"]

    sev_rank = {"high": 0, "warn": 1, "info": 2}
    ranks = [sev_rank[d["severity"]] for d in vizz_dossier["diagnostics"]]
    assert ranks == sorted(ranks)
    diag_ids = {d["id"] for d in vizz_dossier["diagnostics"]}
    assert "unwired-export-plate_registry.js" in diag_ids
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
        "---\ntitle: Guide\n---\n# Guide\n\nBack to [README](../README.md).\n"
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
    assert d["schema"] == "vizz.dossier/1"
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

    # Verify embedded Metabrowser/KPress font CSS injection in build_dossier.render_dossier_html
    fonts_dir = tmp_path / "fonts"
    fonts_dir.mkdir()
    (fonts_dir / "source-sans-3-latin-wght-normal.woff2").write_bytes(b"wOF2-sans-stub")
    (fonts_dir / "pt-serif-latin-400-normal.woff2").write_bytes(b"wOF2-serif-stub")
    html_with_fonts = bd.render_dossier_html(d, fonts_dir=fonts_dir)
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

    # Secrets excluded from embedded file archive
    embedded = _decode_embedded(d["fileContentsGzB64"])
    assert ".env" not in embedded
    assert "README.md" in embedded

    # CLI write test
    out_json = tmp_path / "out" / "mini.dossier.json"
    rc = ed.main([str(repo), "--out", str(out_json), "--no-github"])
    assert rc == 0
    assert json.loads(out_json.read_text(encoding="utf-8"))["schema"] == "vizz.dossier/1"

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


@pytest.mark.skipif(not FDU_ROOT.is_dir(), reason="Sibling fdu repository checkout not present")
def test_fdu_repo_agnostic_portability_smoke() -> None:
    d = ed.extract_dossier(FDU_ROOT, overlay_path=None, include_github=False)
    assert REQUIRED_TOP_KEYS.issubset(d.keys())
    assert d["schema"] == "vizz.dossier/1"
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
    pkg_ids = {p["id"] for p in d["packages"]}
    assert {"fdu-core", "fdu", "fdu-py"}.issubset(pkg_ids)
    embedded = _decode_embedded(d["fileContentsGzB64"])
    assert "Cargo.toml" in embedded
