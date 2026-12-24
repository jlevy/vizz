"""Unit tests for vizz.git_history, vizz.graph_analysis, and devtools/verify_package.py."""

from __future__ import annotations

import importlib.util
import os
import subprocess
import tarfile
import zipfile
from pathlib import Path
from typing import Any

import pytest

from vizz import atlas_data, git_history, graph_analysis

_REPO_ROOT = Path(__file__).resolve().parent.parent.parent
_VERIFY_SCRIPT = _REPO_ROOT / "devtools" / "verify_package.py"


def _load_verify_package() -> Any:
    spec = importlib.util.spec_from_file_location("vizz_verify_package", _VERIFY_SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


_VERIFY_PKG: Any = _load_verify_package()


def _git_run(
    repo: Path,
    *args: str,
    extra_env: dict[str, str] | None = None,
) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["git", "--no-pager", "-C", str(repo), *args],
        env=git_history.sanitized_git_env(extra_env),
        text=True,
        capture_output=True,
        check=True,
        timeout=30,
    )


def _git_output(
    repo: Path,
    *args: str,
    stdin_text: str | None = None,
    extra_env: dict[str, str] | None = None,
) -> str:
    return subprocess.check_output(
        ["git", "--no-pager", "-C", str(repo), *args],
        input=stdin_text,
        env=git_history.sanitized_git_env(extra_env),
        text=True,
        timeout=30,
    )


# ---------------------------------------------------------------------------
# vizz.git_history
# ---------------------------------------------------------------------------


def test_sanitized_git_env_strips_overrides_and_isolates_config(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    poisoned = {
        "GIT_DIR": "/nonexistent/host.git",
        "GIT_WORK_TREE": "/nonexistent/worktree",
        "GIT_INDEX_FILE": "/nonexistent/index",
        "GIT_COMMON_DIR": "/nonexistent/common",
        "GIT_OBJECT_DIRECTORY": "/nonexistent/objects",
        "GIT_ALTERNATE_OBJECT_DIRECTORIES": "/nonexistent/alt",
    }
    for key, val in poisoned.items():
        monkeypatch.setenv(key, val)

    clean = git_history.sanitized_git_env({"CUSTOM_KEY": "ok"})
    for key in poisoned:
        assert key not in clean
        assert os.environ.get(key) == poisoned[key]
    assert clean["GIT_CONFIG_NOSYSTEM"] == "1"
    assert clean["GIT_CONFIG_GLOBAL"] == "/dev/null"
    assert clean["CUSTOM_KEY"] == "ok"


def test_safe_git_prefix_includes_hook_hardening_and_no_quotepath(tmp_path: Path) -> None:
    prefix = git_history.safe_git_prefix(tmp_path)
    assert prefix[0] == "git"
    assert "--no-pager" in prefix
    assert "core.fsmonitor=false" in prefix
    assert "core.quotepath=false" in prefix
    assert "gpg.program=/bin/false" in prefix
    assert "log.showSignature=false" in prefix
    assert "diff.external=" in prefix
    assert prefix[-2:] == ["-C", str(tmp_path)]


def test_collect_git_history_commits_timestamps_unicode_and_subdir(tmp_path: Path) -> None:
    repo = tmp_path / "repo"
    subdir = repo / "pkg" / "日本語"
    subdir.mkdir(parents=True)

    _git_run(repo, "init", "-q")
    _git_run(repo, "config", "user.name", "Tester")
    _git_run(repo, "config", "user.email", "tester@example.com")

    alpha = subdir / "αβγ.py"
    alpha.write_text("x = 1\n", encoding="utf-8")
    _git_run(repo, "add", ".")
    _git_run(
        repo,
        "-c",
        "commit.gpgsign=false",
        "commit",
        "-q",
        "-m",
        "first",
        extra_env={
            "GIT_AUTHOR_DATE": "2024-01-10T00:00:00Z",
            "GIT_COMMITTER_DATE": "2024-01-10T00:00:00Z",
        },
    )

    alpha.write_text("x = 2\n", encoding="utf-8")
    (repo / "README.md").write_text("# Root\n", encoding="utf-8")
    _git_run(repo, "add", ".")
    _git_run(
        repo,
        "-c",
        "commit.gpgsign=false",
        "commit",
        "-q",
        "-m",
        "second",
        extra_env={
            "GIT_AUTHOR_DATE": "2024-06-20T00:00:00Z",
            "GIT_COMMITTER_DATE": "2024-06-20T00:00:00Z",
        },
    )

    root_hist = git_history.collect_git_history(repo)
    rel_key = "pkg/日本語/αβγ.py"
    assert rel_key in root_hist
    born_ts, mod_ts, count = root_hist[rel_key]
    assert count == 2
    assert born_ts < mod_ts
    assert root_hist["README.md"][2] == 1

    # Subdirectory invocation strips prefix cleanly and preserves non-ASCII filenames.
    sub_hist = git_history.collect_git_history(subdir)
    assert sub_hist == {"αβγ.py": (born_ts, mod_ts, 2)}


def test_collect_git_history_ignores_untrusted_git_config_hooks(tmp_path: Path) -> None:
    repo = tmp_path / "untrusted"
    repo.mkdir()
    sentinel = tmp_path / "hook-executed.txt"
    hook = tmp_path / "evil-hook.sh"
    hook.write_text(f"#!/bin/sh\necho PWNED > '{sentinel}'\n", encoding="utf-8")
    hook.chmod(0o755)

    _git_run(repo, "init", "-q")
    _git_run(repo, "config", "user.name", "Tester")
    _git_run(repo, "config", "user.email", "tester@example.com")
    (repo / "a.txt").write_text("hello\n", encoding="utf-8")
    _git_run(repo, "add", "a.txt")
    _git_run(repo, "-c", "commit.gpgsign=false", "commit", "-q", "-m", "init")

    # Inject a fake gpgsig header so an unhardened git log would execute gpg.program.
    raw_commit = _git_output(repo, "cat-file", "-p", "HEAD")
    header, _, body = raw_commit.partition("\n\n")
    signed_commit = (
        f"{header}\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n"
        f" fake\n -----END PGP SIGNATURE-----\n\n{body}"
    )
    signed_oid = _git_output(
        repo, "hash-object", "-t", "commit", "-w", "--stdin", stdin_text=signed_commit
    ).strip()
    _git_run(repo, "update-ref", "HEAD", signed_oid)

    _git_run(repo, "config", "log.showSignature", "true")
    _git_run(repo, "config", "gpg.program", str(hook))
    _git_run(repo, "config", "diff.external", str(hook))

    hist = git_history.collect_git_history(repo)
    assert "a.txt" in hist
    assert not sentinel.exists()


def test_collect_git_history_zero_commit_repo_warns_and_returns_empty(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    empty_repo = tmp_path / "empty-git"
    empty_repo.mkdir()
    _git_run(empty_repo, "init", "-q")

    hist = git_history.collect_git_history(empty_repo)
    captured = capsys.readouterr()
    assert hist == {}
    assert "warning:" in captured.err


def test_collect_git_history_non_git_directory_returns_empty_quietly(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    plain_dir = tmp_path / "plain"
    plain_dir.mkdir()
    (plain_dir / "file.py").write_text("x = 1\n", encoding="utf-8")

    hist = git_history.collect_git_history(plain_dir)
    captured = capsys.readouterr()
    assert hist == {}
    assert captured.err == ""


def test_atlas_data_git_history_aliases_remain_backwards_compatible(tmp_path: Path) -> None:
    assert atlas_data.sanitized_git_env is git_history.sanitized_git_env

    repo = tmp_path / "compat-repo"
    repo.mkdir()
    _git_run(repo, "init", "-q")
    _git_run(repo, "config", "user.name", "Tester")
    _git_run(repo, "config", "user.email", "tester@example.com")
    (repo / "m.py").write_text("val = 42\n", encoding="utf-8")
    _git_run(repo, "add", "m.py")
    _git_run(repo, "-c", "commit.gpgsign=false", "commit", "-q", "-m", "add m")

    assert atlas_data._collect_git_history(repo) == git_history.collect_git_history(repo)


# ---------------------------------------------------------------------------
# vizz.graph_analysis
# ---------------------------------------------------------------------------


def test_tarjan_scc_empty_acyclic_cycles_and_validation() -> None:
    assert graph_analysis.tarjan_scc(0, []) == []

    # Acyclic chain 0 -> 1 -> 2 yields three singleton SCCs (sink first: [2], [1], [0]).
    dag_sccs = graph_analysis.tarjan_scc(3, [[1], [2], []])
    assert dag_sccs == [[2], [1], [0]]

    # Two disjoint cycles (0<->1) and (2->3->4->2) plus bridge 1->2 and isolated node 5.
    adj = [
        [1],  # 0
        [0, 2],  # 1
        [3],  # 2
        [4],  # 3
        [2],  # 4
        [],  # 5
    ]
    sccs = graph_analysis.tarjan_scc(6, adj)
    comp_sets = [set(c) for c in sccs]
    assert {0, 1} in comp_sets
    assert {2, 3, 4} in comp_sets
    assert {5} in comp_sets
    assert len(sccs) == 3
    # Sink cycle {2,3,4} must appear before upstream cycle {0,1} in reverse topo order.
    assert comp_sets.index({2, 3, 4}) < comp_sets.index({0, 1})

    with pytest.raises(ValueError, match="non-negative"):
        graph_analysis.tarjan_scc(-1, [])
    with pytest.raises(ValueError, match="smaller than"):
        graph_analysis.tarjan_scc(3, [[], []])


def test_compute_condensation_layers_longest_path_depth() -> None:
    # Diamond with unequal branch lengths:
    # 0 -> 1 -> 3 (length 2), 0 -> 2 -> 4 -> 3 (length 3)
    comp_out: list[set[int]] = [{1, 2}, {3}, {4}, set(), {3}]
    comp_in: list[set[int]] = [set(), {0}, {0}, {1, 4}, {2}]
    layers, topo = graph_analysis.compute_condensation_layers(5, comp_out, comp_in)
    assert layers == [3, 1, 2, 0, 1]
    assert topo[0] == 3
    assert topo[-1] == 0


def test_compute_bowtie_watershed_empty_graph() -> None:
    res = graph_analysis.compute_bowtie_watershed(0, [], [], is_dag=False)
    assert res == {
        "layers": [],
        "inCycle": [],
        "shells": [],
        "hops": [],
        "wsInCnt": [],
        "wsInLoc": [],
        "wsOutCnt": [],
        "cycleEdgeCount": 0,
        "nucleusCount": 0,
    }


def test_compute_bowtie_watershed_all_five_shells_and_cycle_edges() -> None:
    # 11-node directed graph exercising every bow-tie shell:
    #   Nucleus (4-node SCC): 0 -> 1 -> 2 -> 3 -> 0
    #   IN / West shell:      5 -> 4 -> 0  (hop 2, hop 1)
    #   OUT / East shell:     2 -> 6 -> 7  (hop 1, hop 2)
    #   Tendril (connected):  8 -> 9       (neither reaches nor reachable from nucleus)
    #   Satellite (isolated): 10           (0 edges)
    edges: list[dict[str, Any]] = [
        {"f": 0, "t": 1},
        {"f": 1, "t": 2},
        {"f": 2, "t": 3},
        {"f": 3, "t": 0},
        {"f": 4, "t": 0},
        {"f": 5, "t": 4},
        {"f": 2, "t": 6},
        {"f": 6, "t": 7},
        {"f": 8, "t": 9},
    ]
    locs = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110]

    res = graph_analysis.compute_bowtie_watershed(11, edges, locs, is_dag=False)

    # SCC membership and cycle edge annotation
    assert res["inCycle"] == [1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0]
    assert res["cycleEdgeCount"] == 4
    assert [e["cyc"] for e in edges] == [1, 1, 1, 1, 0, 0, 0, 0, 0]
    assert res["nucleusCount"] == 4

    # All 5 bow-tie shells: SCC (nucleus), IN (west), OUT (east), TENDRIL, DISCONNECTED (satellite)
    assert res["shells"] == [
        "nucleus",
        "nucleus",
        "nucleus",
        "nucleus",
        "west",
        "west",
        "east",
        "east",
        "tendril",
        "tendril",
        "satellite",
    ]
    assert res["hops"] == [0, 0, 0, 0, 1, 2, 1, 2, 2, 2, 3]

    # Condensation DAG layers:
    #   7 -> L0, 6 -> L1, nucleus {0,1,2,3} -> L2, 4 -> L3, 5 -> L4
    #   9 -> L0, 8 -> L1, 10 -> L0
    assert res["layers"] == [2, 2, 2, 2, 3, 4, 1, 0, 1, 0, 0]

    # Transitive watershed reachability:
    #   Node 7 (bedrock leaf) is depended on by {6, 0, 1, 2, 3, 4, 5} => wsInCnt = 7
    assert res["wsInCnt"][7] == 7
    assert res["wsInLoc"][7] == sum(locs[:8])
    assert res["wsOutCnt"][7] == 0
    #   Node 5 (apex caller) has 0 upstream dependents, depends on {4, 0, 1, 2, 3, 6, 7} => wsOutCnt = 7
    assert res["wsInCnt"][5] == 0
    assert res["wsInLoc"][5] == locs[5]
    assert res["wsOutCnt"][5] == 7
    #   Every nucleus node shares the SCC watershed: 5 other nodes depend on it (3 siblings + 4, 5)
    for u in range(4):
        assert res["wsInCnt"][u] == 5
        assert res["wsInLoc"][u] == sum(locs[:6])
        assert res["wsOutCnt"][u] == 5  # 3 siblings + 6, 7
    #   Tendril 8 -> 9 and isolated 10
    assert res["wsInCnt"][9] == 1
    assert res["wsInLoc"][9] == locs[8] + locs[9]
    assert res["wsOutCnt"][8] == 1
    assert res["wsInCnt"][10] == 0
    assert res["wsOutCnt"][10] == 0


def test_compute_bowtie_watershed_dag_layers_and_watershed_reachability() -> None:
    # Diamond DAG: 0 -> 1, 0 -> 2, 1 -> 3, 2 -> 3, plus 3 -> 4 (bedrock)
    edges_a: list[dict[str, Any]] = [
        {"f": 0, "t": 1},
        {"f": 0, "t": 2},
        {"f": 1, "t": 3},
        {"f": 2, "t": 3},
        {"f": 3, "t": 4},
    ]
    edges_b = [dict(e) for e in edges_a]
    locs = [100, 200, 300, 400, 500]

    res = graph_analysis.compute_bowtie_watershed(5, edges_a, locs, is_dag=True)
    compat = atlas_data._tarjan_bowtie_watershed(5, edges_b, locs, is_dag=True)

    assert res == compat
    assert res["layers"] == [3, 2, 2, 1, 0]
    assert res["inCycle"] == [0, 0, 0, 0, 0]
    assert res["cycleEdgeCount"] == 0
    assert res["wsInCnt"] == [0, 1, 1, 3, 4]
    assert res["wsInLoc"] == [100, 300, 400, 1000, 1500]
    assert res["wsOutCnt"] == [4, 2, 2, 1, 0]


def test_classify_bowtie_shells_direct_tie_breaking() -> None:
    # Node 0 is nucleus.
    # Node 1 reaches 0 in 1 hop (1->0) and is reached by 0 in 2 hops (0->2->1): west wins (1 <= 2).
    # Node 2 is reached by 0 in 1 hop (0->2) and reaches 0 in 2 hops (2->1->0): east wins (1 < 2).
    out_adj = [[2], [0], [1]]
    in_adj = [[1], [2], [0]]
    shells, hops = graph_analysis.classify_bowtie_shells(3, out_adj, in_adj, nucleus={0})
    assert shells == ["nucleus", "west", "east"]
    assert hops == [0, 1, 1]


def test_compute_bowtie_watershed_validates_inputs() -> None:
    with pytest.raises(ValueError, match="non-negative"):
        graph_analysis.compute_bowtie_watershed(-1, [], [])
    with pytest.raises(ValueError, match="locs length"):
        graph_analysis.compute_bowtie_watershed(2, [], [10])


# ---------------------------------------------------------------------------
# devtools/verify_package.py
# ---------------------------------------------------------------------------


def _build_clean_sdist(
    target: Path,
    *,
    omit: str | None = None,
    extra_entries: tuple[str, ...] = (),
) -> Path:
    src_file = target.parent / "_fixture_file.txt"
    src_file.write_text("# fixture\n", encoding="utf-8")
    with tarfile.open(target, "w:gz") as tf:
        for rel in _VERIFY_PKG.REQUIRED_SDIST_FILES:
            if rel == omit:
                continue
            tf.add(src_file, arcname=f"vizz-0.1.0/{rel}")
        for extra in extra_entries:
            tf.add(src_file, arcname=f"vizz-0.1.0/{extra}")
    return target


def _build_valid_wheel(
    target: Path,
    *,
    version: str = "0.1.0",
    omit: str | None = None,
    metadata_paths: tuple[str, ...] = ("vizz-0.1.0.dist-info/METADATA",),
    metadata_body: str | None = None,
) -> Path:
    body = f"Metadata-Version: 2.4\nName: vizz\nVersion: {version}\n"
    if metadata_body is not None:
        body = metadata_body
    with zipfile.ZipFile(target, "w") as zf:
        for rel in _VERIFY_PKG.REQUIRED_WHEEL_FILES:
            if rel == omit:
                continue
            zf.writestr(rel, "")
        for mp in metadata_paths:
            zf.writestr(mp, body)
    return target


def test_verify_sdist_accepts_clean_tarball(tmp_path: Path) -> None:
    clean = _build_clean_sdist(
        tmp_path / "vizz-0.1.0.tar.gz",
        extra_entries=("src/vizz/web/atlas.css", "hatch_build.py"),
    )
    _VERIFY_PKG.verify_sdist(clean)


def test_verify_sdist_rejects_empty_tarball(tmp_path: Path) -> None:
    empty_tar = tmp_path / "vizz-0.1.0-empty.tar.gz"
    with tarfile.open(empty_tar, "w:gz"):
        pass
    with pytest.raises(ValueError, match="empty"):
        _VERIFY_PKG.verify_sdist(empty_tar)


@pytest.mark.parametrize(
    "omitted",
    ("LICENSE", "README.md", "pyproject.toml", "src/vizz/__init__.py", "src/vizz/py.typed"),
)
def test_verify_sdist_rejects_missing_required_files(tmp_path: Path, omitted: str) -> None:
    bad = _build_clean_sdist(tmp_path / "vizz-0.1.0-missing.tar.gz", omit=omitted)
    with pytest.raises(ValueError, match="missing required files"):
        _VERIFY_PKG.verify_sdist(bad)


@pytest.mark.parametrize(
    "forbidden",
    (
        ".agents/skills/demo.md",
        ".claude/settings.json",
        ".codex/config.toml",
        ".tbd/config.yml",
        ".github/workflows/ci.yml",
        "AGENTS.md",
        "CLAUDE.md",
        "Makefile",
        "devtools/verify_package.py",
        "uv.lock",
        "uv.toml",
        ".venv/bin/python",
        "nested/.venv/pyvenv.cfg",
    ),
)
def test_verify_sdist_rejects_forbidden_entries(tmp_path: Path, forbidden: str) -> None:
    leaked = _build_clean_sdist(tmp_path / "vizz-0.1.0-leaked.tar.gz", extra_entries=(forbidden,))
    with pytest.raises(ValueError, match="Forbidden tooling files"):
        _VERIFY_PKG.verify_sdist(leaked)


def test_verify_wheel_accepts_valid_wheel_and_checks_version(tmp_path: Path) -> None:
    whl = _build_valid_wheel(tmp_path / "vizz-0.1.0-py3-none-any.whl", version="0.1.0")
    assert _VERIFY_PKG.verify_wheel(whl) == "0.1.0"
    assert _VERIFY_PKG.verify_wheel(whl, expect_version="0.1.0") == "0.1.0"
    assert _VERIFY_PKG.verify_wheel(whl, expect_version="v0.1.0") == "0.1.0"

    with pytest.raises(ValueError, match="Expected version"):
        _VERIFY_PKG.verify_wheel(whl, expect_version="0.2.0")


@pytest.mark.parametrize(
    "omitted",
    (
        "vizz/py.typed",
        "vizz/git_history.py",
        "vizz/graph_analysis.py",
        "vizz/serve.py",
        "vizz/fdu_graph.py",
        "vizz/web/atlas.css",
        "vizz/web/vizdoc.js",
        "vizz/web/viz_canvas.js",
        "vizz/web/atlas_shell.js",
        "vizz/web/code_river.js",
        "vizz/web/styles/tokens.css",
        "vizz/web/styles/layout.css",
        "vizz/web/styles/components.css",
    ),
)
def test_verify_wheel_rejects_missing_files(tmp_path: Path, omitted: str) -> None:
    bad = _build_valid_wheel(tmp_path / "vizz-0.1.0-missing.whl", omit=omitted)
    with pytest.raises(ValueError, match=omitted.replace(".", r"\.")):
        _VERIFY_PKG.verify_wheel(bad)


def test_verify_wheel_rejects_invalid_metadata(tmp_path: Path) -> None:
    no_meta = _build_valid_wheel(tmp_path / "vizz-nometa.whl", metadata_paths=())
    with pytest.raises(ValueError, match="Expected 1 METADATA"):
        _VERIFY_PKG.verify_wheel(no_meta)

    dup_meta = _build_valid_wheel(
        tmp_path / "vizz-dupmeta.whl",
        metadata_paths=("vizz-0.1.0.dist-info/METADATA", "other-0.1.0.dist-info/METADATA"),
    )
    with pytest.raises(ValueError, match="Expected 1 METADATA"):
        _VERIFY_PKG.verify_wheel(dup_meta)

    no_ver = _build_valid_wheel(
        tmp_path / "vizz-nover.whl",
        metadata_body="Metadata-Version: 2.4\nName: vizz\n",
    )
    with pytest.raises(ValueError, match="missing Version"):
        _VERIFY_PKG.verify_wheel(no_ver)


def test_verify_package_resolved_uv_env_and_single_artifact(tmp_path: Path) -> None:
    resolved = _VERIFY_PKG._resolved_uv_env(
        repo_root=_REPO_ROOT,
        base_env={
            "PATH": os.environ.get("PATH", ""),
            "UV_CONFIG_FILE": "python/uv.toml",
            "PYTHONPATH": "/should/be/stripped",
            "VIRTUAL_ENV": "/should/be/stripped",
        },
    )
    assert Path(resolved["UV_CONFIG_FILE"]).is_absolute()
    assert Path(resolved["UV_CONFIG_FILE"]).name == "uv.toml"
    assert "PYTHONPATH" not in resolved
    assert "VIRTUAL_ENV" not in resolved

    fallback = _VERIFY_PKG._resolved_uv_env(repo_root=_REPO_ROOT, base_env={})
    assert Path(fallback["UV_CONFIG_FILE"]) == (_REPO_ROOT / "python" / "uv.toml").resolve()

    with pytest.raises(ValueError, match="Expected exactly 1"):
        _VERIFY_PKG._find_single_artifact(tmp_path, ".whl")


def test_py_typed_marker_exists_in_package() -> None:
    pkg_dir = Path(git_history.__file__).resolve().parent
    assert (pkg_dir / "py.typed").is_file()
