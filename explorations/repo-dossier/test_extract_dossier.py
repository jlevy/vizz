"""Tests for the repo-agnostic vizz.dossier/1 extractor."""

from __future__ import annotations

import base64
import copy
import gzip
import json
import re
import subprocess
import sys
from pathlib import Path
from typing import Any

import pytest

DOSSIER_DIR = Path(__file__).resolve().parent
VIZZ_ROOT = DOSSIER_DIR.parents[1]
FDU_ROOT = VIZZ_ROOT.parent / "fdu"
OVERLAY_PATH = DOSSIER_DIR / "vizz_overlay.json"

try:
    import build_dossier as bd
    import extract_dossier as ed
except ImportError:
    if str(DOSSIER_DIR) not in sys.path:
        sys.path.insert(0, str(DOSSIER_DIR))
    import build_dossier as bd
    import extract_dossier as ed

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
    data: Any = json.loads(raw.decode("utf-8"))
    assert isinstance(data, dict)
    return {str(k): str(v) for k, v in data.items()}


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
    assert len(serve_piercing["symbols"]) >= 5

    tangle_paths = {t["path"] for t in audit["tangleHotspots"]}
    assert "python/src/vizz/atlas_data.py" in tangle_paths
    assert "python/src/vizz/serve.py" in tangle_paths

    docs_by_path = {d["path"]: d for d in vizz_dossier["docsCatalog"]}
    assert docs_by_path["docs/design-principles.md"]["inLinks"] >= 5
    assert docs_by_path["docs/design-principles.md"]["hasGuidelinesFooter"] is True
    assert docs_by_path["README.md"]["staleFindings"]
    assert all("`" not in d["title"] for d in vizz_dossier["docsCatalog"])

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
    # H7: Rust `mod` + `crate::` resolution must not drag crate lib.rs roots into synthetic cycles
    assert d["kpis"]["codeCycles"] <= 5
    cyclic_files = [f for f in d["files"] if f["cycCode"] > 0]
    assert len(cyclic_files) <= 35
    for lib_rel in (
        "crates/fdu-core/src/lib.rs",
        "crates/fdu/src/lib.rs",
        "crates/fdu-py/src/lib.rs",
    ):
        lib_rec = next((f for f in d["files"] if f["path"] == lib_rel), None)
        assert lib_rec is not None and lib_rec["cycCode"] == 0
    if d["kpis"]["codeCycles"] > 0:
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
