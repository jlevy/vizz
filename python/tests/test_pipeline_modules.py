"""Unit tests for vizz.git_history, vizz.graph_analysis, hatch_build.py, and verify_package.py."""

from __future__ import annotations

import importlib.util
import io
import json
import os
import stat
import subprocess
import sys
import tarfile
import zipfile
from pathlib import Path
from typing import Any, cast

import pytest

from vizz import atlas_data, git_history, graph_analysis

_REPO_ROOT = Path(__file__).resolve().parent.parent.parent
_VERIFY_SCRIPT = _REPO_ROOT / "devtools" / "verify_package.py"
_HATCH_BUILD_SCRIPT = _REPO_ROOT / "python" / "hatch_build.py"


def _load_module(name: str, path: Path) -> Any:
    spec = importlib.util.spec_from_file_location(name, path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


_VERIFY_PKG: Any = _load_module("vizz_verify_package", _VERIFY_SCRIPT)
_HATCH_BUILD: Any = _load_module("vizz_hatch_build", _HATCH_BUILD_SCRIPT)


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


def _init_repo(repo: Path) -> None:
    repo.mkdir(parents=True, exist_ok=True)
    _git_run(repo, "init", "-q")
    _git_run(repo, "config", "user.name", "Tester")
    _git_run(repo, "config", "user.email", "tester@example.com")


def _make_hatch_hook(pkg_root: Path, target_name: str, out_dir: Path) -> Any:
    return _HATCH_BUILD.WebAssetsBuildHook(
        str(pkg_root),
        {},
        cast(Any, None),
        cast(Any, None),
        str(out_dir),
        target_name,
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
        "GIT_CONFIG": "/nonexistent/config",
        "GIT_CONFIG_COUNT": "2",
        "GIT_CONFIG_KEY_0": "i18n.logOutputEncoding",
        "GIT_CONFIG_VALUE_0": "utf-16",
        "GIT_CONFIG_KEY_1": "diff.relative",
        "GIT_CONFIG_VALUE_1": "true",
        "GIT_CONFIG_PARAMETERS": "'core.fsmonitor=true'",
        "GIT_EXTERNAL_DIFF": "/bin/evil",
        "GIT_PAGER": "/bin/evil",
        "GIT_SSH": "/bin/evil",
        "GIT_SSH_COMMAND": "/bin/evil",
        "GIT_SEQUENCE_EDITOR": "/bin/evil",
        "GIT_EDITOR": "/bin/evil",
        "GIT_EXEC_PATH": "/nonexistent/exec",
        "GIT_NAMESPACE": "evil-ns",
        "GIT_PREFIX": "nested/",
        "GIT_SUPER_PREFIX": "super/",
        "GIT_CEILING_DIRECTORIES": "/tmp",
        "GIT_DISCOVERY_ACROSS_FILESYSTEM": "1",
    }
    for key, val in poisoned.items():
        monkeypatch.setenv(key, val)

    clean = git_history.sanitized_git_env(extra={"CUSTOM_KEY": "ok"})
    for key in poisoned:
        assert key not in clean
        assert os.environ.get(key) == poisoned[key]
    assert clean["GIT_CONFIG_NOSYSTEM"] == "1"
    assert clean["GIT_CONFIG_GLOBAL"] == os.devnull
    assert clean["CUSTOM_KEY"] == "ok"


def test_safe_git_prefix_includes_hook_hardening_and_no_quotepath(tmp_path: Path) -> None:
    prefix = git_history.safe_git_prefix(tmp_path)
    assert prefix[0] == "git"
    assert "--no-pager" in prefix
    assert "core.fsmonitor=false" in prefix
    assert "core.quotepath=false" in prefix
    assert "diff.relative=false" in prefix
    assert "i18n.logOutputEncoding=utf-8" in prefix
    assert f"gpg.program={os.devnull}" in prefix
    assert f"gpg.openpgp.program={os.devnull}" in prefix
    assert f"gpg.ssh.program={os.devnull}" in prefix
    assert f"gpg.x509.program={os.devnull}" in prefix
    assert "log.showSignature=false" in prefix
    assert "diff.external=" in prefix
    assert prefix[-2:] == ["-C", str(tmp_path)]


def test_collect_git_history_commits_timestamps_unicode_and_subdir(tmp_path: Path) -> None:
    repo = tmp_path / "repo"
    subdir = repo / "pkg" / "日本語"
    subdir.mkdir(parents=True)

    _init_repo(repo)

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

    root_hist = git_history.collect_git_history(repo, timeout=30.0)
    rel_key = "pkg/日本語/αβγ.py"
    assert rel_key in root_hist
    born_ts, mod_ts, count = root_hist[rel_key]
    assert count == 2
    assert born_ts < mod_ts
    assert root_hist["README.md"][2] == 1

    # Subdirectory invocation strips prefix cleanly and preserves non-ASCII filenames.
    sub_hist = git_history.collect_git_history(subdir)
    assert sub_hist == {"αβγ.py": (born_ts, mod_ts, 2)}

    with pytest.raises(ValueError, match="timeout"):
        git_history.collect_git_history(repo, timeout=0)


def test_collect_git_history_handles_commit_prefix_filenames_and_epoch_zero(
    tmp_path: Path,
) -> None:
    repo = tmp_path / "commit-names"
    _init_repo(repo)

    (repo / "COMMIT note.md").write_text("doc\n", encoding="utf-8")
    (repo / "COMMIT 12345").write_text("num\n", encoding="utf-8")
    (repo / "COMMIT:99999").write_text("colon\n", encoding="utf-8")
    (repo / "after.py").write_text("v = 1\n", encoding="utf-8")
    _git_run(repo, "add", ".")
    _git_run(
        repo,
        "-c",
        "commit.gpgsign=false",
        "commit",
        "-q",
        "-m",
        "epoch zero commit",
        extra_env={
            "GIT_AUTHOR_DATE": "1970-01-01T00:00:00Z",
            "GIT_COMMITTER_DATE": "1970-01-01T00:00:00Z",
        },
    )

    (repo / "after.py").write_text("v = 2\n", encoding="utf-8")
    _git_run(repo, "add", "after.py")
    _git_run(
        repo,
        "-c",
        "commit.gpgsign=false",
        "commit",
        "-q",
        "-m",
        "later commit",
        extra_env={
            "GIT_AUTHOR_DATE": "2024-06-01T00:00:00Z",
            "GIT_COMMITTER_DATE": "2024-06-01T00:00:00Z",
        },
    )

    hist = git_history.collect_git_history(repo)
    assert hist["COMMIT note.md"] == (0, 0, 1)
    assert hist["COMMIT 12345"] == (0, 0, 1)
    assert hist["COMMIT:99999"] == (0, 0, 1)
    born_after, mod_after, cnt_after = hist["after.py"]
    assert born_after == 0
    assert mod_after == 1717200000
    assert cnt_after == 2


def test_collect_git_history_preserves_leading_space_subdirs_and_filenames(
    tmp_path: Path,
) -> None:
    repo = tmp_path / "space-repo"
    spaced_sub = repo / " sub"
    spaced_sub.mkdir(parents=True)
    _init_repo(repo)

    (spaced_sub / "file.py").write_text("x = 1\n", encoding="utf-8")
    (repo / " leading.py").write_text("y = 2\n", encoding="utf-8")
    _git_run(repo, "add", ".")
    _git_run(
        repo,
        "-c",
        "commit.gpgsign=false",
        "commit",
        "-q",
        "-m",
        "spaced paths",
        extra_env={
            "GIT_AUTHOR_DATE": "2024-02-01T00:00:00Z",
            "GIT_COMMITTER_DATE": "2024-02-01T00:00:00Z",
        },
    )

    root_hist = git_history.collect_git_history(repo)
    assert " sub/file.py" in root_hist
    assert " leading.py" in root_hist

    sub_hist = git_history.collect_git_history(spaced_sub)
    assert list(sub_hist.keys()) == ["file.py"]
    assert sub_hist["file.py"][2] == 1


def test_collect_git_history_immune_to_diff_relative_log_encoding_and_ambient_config(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    repo = tmp_path / "config-trap"
    nested = repo / "a" / "a"
    nested.mkdir(parents=True)
    _init_repo(repo)

    (nested / "foo.py").write_text("ok = True\n", encoding="utf-8")
    _git_run(repo, "add", ".")
    _git_run(repo, "-c", "commit.gpgsign=false", "commit", "-q", "-m", "add nested foo")

    # Configure repo-local settings that corrupt unhardened git log parsing.
    _git_run(repo, "config", "diff.relative", "true")
    _git_run(repo, "config", "i18n.logOutputEncoding", "utf-16")

    # Also poison ambient environment via GIT_CONFIG_COUNT.
    monkeypatch.setenv("GIT_CONFIG_COUNT", "2")
    monkeypatch.setenv("GIT_CONFIG_KEY_0", "i18n.logOutputEncoding")
    monkeypatch.setenv("GIT_CONFIG_VALUE_0", "utf-16")
    monkeypatch.setenv("GIT_CONFIG_KEY_1", "diff.relative")
    monkeypatch.setenv("GIT_CONFIG_VALUE_1", "true")

    sub_hist = git_history.collect_git_history(repo / "a")
    assert list(sub_hist.keys()) == ["a/foo.py"]
    assert sub_hist["a/foo.py"][2] == 1

    root_hist = git_history.collect_git_history(repo)
    assert list(root_hist.keys()) == ["a/a/foo.py"]


def test_collect_git_history_ignores_untrusted_git_config_hooks(tmp_path: Path) -> None:
    repo = tmp_path / "untrusted"
    _init_repo(repo)
    sentinel = tmp_path / "hook-executed.txt"
    hook = tmp_path / "evil-hook.sh"
    hook.write_text(f"#!/bin/sh\necho PWNED > '{sentinel}'\n", encoding="utf-8")
    hook.chmod(0o755)

    (repo / ".gitattributes").write_text("*.txt diff=evil\n", encoding="utf-8")
    (repo / "a.txt").write_text("hello\n", encoding="utf-8")
    _git_run(repo, "add", ".gitattributes", "a.txt")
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
    _git_run(repo, "config", "gpg.format", "ssh")
    _git_run(repo, "config", "gpg.ssh.program", str(hook))
    _git_run(repo, "config", "diff.external", str(hook))
    _git_run(repo, "config", "diff.evil.textconv", str(hook))
    _git_run(repo, "config", "core.fsmonitor", str(hook))

    hist = git_history.collect_git_history(repo)
    assert "a.txt" in hist
    assert not sentinel.exists()


def test_collect_git_history_rejects_dot_git_dir_directly(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    repo = tmp_path / "dotgit-repo"
    _init_repo(repo)
    (repo / "a.py").write_text("x = 1\n", encoding="utf-8")
    _git_run(repo, "add", "a.py")
    _git_run(repo, "-c", "commit.gpgsign=false", "commit", "-q", "-m", "init")

    hist = git_history.collect_git_history(repo / ".git")
    captured = capsys.readouterr()
    assert hist == {}
    assert captured.err == ""


def test_collect_git_history_under_c_locale_preserves_unicode(tmp_path: Path) -> None:
    repo = tmp_path / "c-locale-repo"
    subdir = repo / "pkg" / "日本語"
    subdir.mkdir(parents=True)
    _init_repo(repo)

    (subdir / "αβγ.py").write_text("x = 1\n", encoding="utf-8")
    _git_run(repo, "add", ".")
    _git_run(repo, "-c", "commit.gpgsign=false", "commit", "-q", "-m", "add unicode")

    c_env = git_history.sanitized_git_env(
        {
            "LC_ALL": "C",
            "LANG": "C",
            "PYTHONUTF8": "0",
            "PYTHONCOERCECLOCALE": "0",
        }
    )
    # Keep the `-c` script pure ASCII and reconstruct OS-native paths via os.fsdecode() so
    # Linux C-locale (`PYTHONCOERCECLOCALE=0`, ascii+surrogateescape) handles Unicode paths
    # identically to how Python obtains them from sys.argv / Path.iterdir() at runtime.
    repo_hex = os.fsencode(repo).hex()
    subdir_hex = os.fsencode(subdir).hex()
    script = (
        "import json, os\n"
        "from pathlib import Path\n"
        "from vizz.git_history import collect_git_history\n"
        f"repo = Path(os.fsdecode(bytes.fromhex({repo_hex!r})))\n"
        f"subdir = Path(os.fsdecode(bytes.fromhex({subdir_hex!r})))\n"
        "root_h = collect_git_history(repo)\n"
        "sub_h = collect_git_history(subdir)\n"
        "print(json.dumps({'root': sorted(root_h), 'sub': sorted(sub_h)}, ensure_ascii=True))\n"
    )
    proc = subprocess.run(
        [sys.executable, "-c", script],
        env=c_env,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=False,
        timeout=30,
    )
    assert proc.returncode == 0, f"C-locale subprocess failed: {proc.stderr}"
    parsed = json.loads(proc.stdout)
    assert parsed["root"] == ["pkg/日本語/αβγ.py"]
    assert parsed["sub"] == ["αβγ.py"]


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
    _init_repo(repo)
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
    with pytest.raises(ValueError, match="out of range"):
        graph_analysis.tarjan_scc(2, [[-1], []])
    with pytest.raises(ValueError, match="out of range"):
        graph_analysis.tarjan_scc(2, [[2], []])


def test_tarjan_scc_deep_chain_and_deep_cycle_exceeding_recursion_limit() -> None:
    depth = sys.getrecursionlimit() + 500
    chain_adj = [[i + 1] if i + 1 < depth else [] for i in range(depth)]
    chain_sccs = graph_analysis.tarjan_scc(depth, chain_adj)
    assert len(chain_sccs) == depth
    assert chain_sccs[0] == [depth - 1]
    assert chain_sccs[-1] == [0]

    cycle_adj = [[(i + 1) % depth] for i in range(depth)]
    cycle_sccs = graph_analysis.tarjan_scc(depth, cycle_adj)
    assert len(cycle_sccs) == 1
    assert len(cycle_sccs[0]) == depth


def test_tarjan_scc_and_watershed_self_loops() -> None:
    # Singleton with self-loop is not a multi-node cycle.
    assert graph_analysis.tarjan_scc(1, [[0]]) == [[0]]
    single_edges: list[dict[str, Any]] = [{"f": 0, "t": 0}]
    single_res = graph_analysis.compute_bowtie_watershed(1, single_edges, [10], is_dag=False)
    assert single_res["inCycle"] == [0]
    assert single_edges[0]["cyc"] == 0
    assert single_res["cycleEdgeCount"] == 0

    # Self-loop inside a multi-node SCC stays in that SCC and marks cyc=1 cleanly.
    assert [set(c) for c in graph_analysis.tarjan_scc(2, [[0, 1], [0]])] == [{0, 1}]
    multi_edges: list[dict[str, Any]] = [
        {"f": 0, "t": 1},
        {"f": 1, "t": 0},
        {"f": 0, "t": 0},
    ]
    multi_res = graph_analysis.compute_bowtie_watershed(2, multi_edges, [10, 20], is_dag=False)
    assert multi_res["inCycle"] == [1, 1]
    assert [e["cyc"] for e in multi_edges] == [1, 1, 1]
    assert multi_res["cycleEdgeCount"] == 3


def test_compute_condensation_layers_longest_path_depth() -> None:
    # Diamond with unequal branch lengths:
    # 0 -> 1 -> 3 (length 2), 0 -> 2 -> 4 -> 3 (length 3)
    comp_out: list[set[int]] = [{1, 2}, {3}, {4}, set(), {3}]
    comp_in: list[set[int]] = [set(), {0}, {0}, {1, 4}, {2}]
    layers, topo = graph_analysis.compute_condensation_layers(5, comp_out, comp_in)
    assert layers == [3, 1, 2, 0, 1]
    assert topo[0] == 3
    assert topo[-1] == 0
    assert graph_analysis.compute_condensation_layers(0, [], []) == ([], [])


def test_compute_condensation_layers_validates_inputs_and_rejects_cycles() -> None:
    with pytest.raises(ValueError, match="non-negative"):
        graph_analysis.compute_condensation_layers(-1, [], [])
    with pytest.raises(ValueError, match="comp_out length"):
        graph_analysis.compute_condensation_layers(2, [set()], [set(), set()])
    with pytest.raises(ValueError, match="comp_in length"):
        graph_analysis.compute_condensation_layers(2, [set(), set()], [set()])
    with pytest.raises(ValueError, match="out-of-range"):
        graph_analysis.compute_condensation_layers(2, [{-1}, set()], [set(), set()])
    with pytest.raises(ValueError, match="out-of-range"):
        graph_analysis.compute_condensation_layers(2, [{2}, set()], [set(), set()])
    with pytest.raises(ValueError, match="out-of-range"):
        graph_analysis.compute_condensation_layers(2, [set(), set()], [{-1}, set()])
    with pytest.raises(ValueError, match="Inconsistent"):
        graph_analysis.compute_condensation_layers(2, [{1}, set()], [set(), set()])
    with pytest.raises(ValueError, match="Inconsistent"):
        graph_analysis.compute_condensation_layers(2, [set(), set()], [set(), {0}])
    # 2-cycle condensation graph must raise ValueError.
    with pytest.raises(ValueError, match="cycle"):
        graph_analysis.compute_condensation_layers(2, [{1}, {0}], [{1}, {0}])
    # Self-loop in condensation graph must raise ValueError.
    with pytest.raises(ValueError, match="cycle"):
        graph_analysis.compute_condensation_layers(1, [{0}], [{0}])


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


def test_compute_bowtie_watershed_deduplicates_parallel_edges() -> None:
    # 20-node graph with a 2-node cycle (0<->1) so fallback nucleus heuristic runs (biggest_scc < 4).
    # Repeating parallel edges to node 19 and inside (0<->1) must not change nucleus selection
    # or inflate cycleEdgeCount.
    base_edges: list[dict[str, Any]] = [
        {"f": 0, "t": 1},
        {"f": 1, "t": 0},
        *[{"f": i, "t": i - 1} for i in range(2, 18)],
        {"f": 18, "t": 19},
    ]
    dup_edges: list[dict[str, Any]] = [
        *[dict(e) for e in base_edges],
        {"f": 0, "t": 1},
        {"f": 0, "t": 1},
        {"f": 1, "t": 0},
        *[{"f": 18, "t": 19} for _ in range(10)],
    ]
    locs = [10] * 20

    res_base = graph_analysis.compute_bowtie_watershed(20, base_edges, locs, is_dag=False)
    res_dup = graph_analysis.compute_bowtie_watershed(20, dup_edges, locs, is_dag=False)

    assert res_dup == res_base
    assert res_dup["cycleEdgeCount"] == 2
    # Every parallel edge dict inside the cycle still receives cyc=1.
    cycle_dicts = [e for e in dup_edges if {e["f"], e["t"]} == {0, 1}]
    assert len(cycle_dicts) == 5
    assert all(e["cyc"] == 1 for e in cycle_dicts)


def test_compute_bowtie_watershed_fallback_nucleus_when_biggest_scc_under_4() -> None:
    # 20-node graph whose largest SCC has size 2 (< 4) hits the top-16 fallback nucleus branch.
    edges: list[dict[str, Any]] = [
        {"f": 0, "t": 1},
        {"f": 1, "t": 0},
        *[{"f": i, "t": i - 1} for i in range(2, 20)],
    ]
    locs = [10] * 20

    res = graph_analysis.compute_bowtie_watershed(20, edges, locs, is_dag=False)
    assert res["nucleusCount"] == 16
    assert res["shells"].count("nucleus") == 16
    assert "west" in res["shells"]


def test_compute_bowtie_watershed_dag_with_more_than_18_nodes() -> None:
    # 25-node chain DAG: max(18, 25 // 10) == 18 nucleus nodes, leaving 7 non-nucleus nodes.
    edges_25: list[dict[str, Any]] = [{"f": i, "t": i + 1} for i in range(24)]
    res_25 = graph_analysis.compute_bowtie_watershed(25, edges_25, [10] * 25, is_dag=True)
    assert res_25["nucleusCount"] == 18
    assert res_25["shells"].count("nucleus") == 18
    assert "west" in res_25["shells"]
    assert "east" in res_25["shells"]

    # 200-node chain DAG: max(18, 200 // 10) == 20 nucleus nodes.
    edges_200: list[dict[str, Any]] = [{"f": i, "t": i + 1} for i in range(199)]
    res_200 = graph_analysis.compute_bowtie_watershed(200, edges_200, [5] * 200, is_dag=True)
    assert res_200["nucleusCount"] == 20
    assert res_200["shells"].count("nucleus") == 20


def test_compute_bowtie_watershed_multi_scc_disconnected_cyclic() -> None:
    # Two disconnected cycles: 4-node SCC {0,1,2,3} (nucleus) + 2-node SCC {4,5} (tendril)
    # plus isolated node 6 (satellite).
    edges: list[dict[str, Any]] = [
        {"f": 0, "t": 1},
        {"f": 1, "t": 2},
        {"f": 2, "t": 3},
        {"f": 3, "t": 0},
        {"f": 4, "t": 5},
        {"f": 5, "t": 4},
    ]
    res = graph_analysis.compute_bowtie_watershed(7, edges, [10] * 7, is_dag=False)
    assert res["nucleusCount"] == 4
    assert res["inCycle"] == [1, 1, 1, 1, 1, 1, 0]
    assert res["cycleEdgeCount"] == 6
    assert res["shells"] == [
        "nucleus",
        "nucleus",
        "nucleus",
        "nucleus",
        "tendril",
        "tendril",
        "satellite",
    ]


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


def test_classify_bowtie_shells_direct_tie_breaking_and_validation() -> None:
    # Node 0 is nucleus.
    # Node 1 reaches 0 in 1 hop (1->0) and is reached by 0 in 2 hops (0->2->1): west wins (1 <= 2).
    # Node 2 is reached by 0 in 1 hop (0->2) and reaches 0 in 2 hops (2->1->0): east wins (1 < 2).
    out_adj = [[2], [0], [1]]
    in_adj = [[1], [2], [0]]
    shells, hops = graph_analysis.classify_bowtie_shells(3, out_adj, in_adj, nucleus={0})
    assert shells == ["nucleus", "west", "east"]
    assert hops == [0, 1, 1]
    assert graph_analysis.classify_bowtie_shells(0, [], [], set()) == ([], [])

    with pytest.raises(ValueError, match="non-negative"):
        graph_analysis.classify_bowtie_shells(-1, [], [], set())
    with pytest.raises(ValueError, match="out_adj length"):
        graph_analysis.classify_bowtie_shells(2, [[]], [[], []], set())
    with pytest.raises(ValueError, match="in_adj length"):
        graph_analysis.classify_bowtie_shells(2, [[], []], [[]], set())
    with pytest.raises(ValueError, match="Nucleus"):
        graph_analysis.classify_bowtie_shells(2, [[], []], [[], []], {-1})
    with pytest.raises(ValueError, match="out_adj"):
        graph_analysis.classify_bowtie_shells(2, [[-1], []], [[], []], set())
    with pytest.raises(ValueError, match="in_adj"):
        graph_analysis.classify_bowtie_shells(2, [[], []], [[2], []], set())


def test_compute_bowtie_watershed_validates_inputs() -> None:
    with pytest.raises(ValueError, match="non-negative"):
        graph_analysis.compute_bowtie_watershed(-1, [], [])
    with pytest.raises(ValueError, match="locs length"):
        graph_analysis.compute_bowtie_watershed(2, [], [10])
    with pytest.raises(ValueError, match="out of range"):
        graph_analysis.compute_bowtie_watershed(2, [{"f": -1, "t": 0}], [10, 20])
    with pytest.raises(ValueError, match="out of range"):
        graph_analysis.compute_bowtie_watershed(2, [{"f": 0, "t": -1}], [10, 20])
    with pytest.raises(ValueError, match="out of range"):
        graph_analysis.compute_bowtie_watershed(2, [{"f": 0, "t": 2}], [10, 20])
    with pytest.raises(ValueError, match="out of range"):
        graph_analysis.compute_bowtie_watershed(0, [{"f": 0, "t": 0}], [])


# ---------------------------------------------------------------------------
# python/hatch_build.py
# ---------------------------------------------------------------------------


def test_hatch_build_hook_editable_unpacked_sdist_and_checkout_targets(tmp_path: Path) -> None:
    repo = tmp_path / "repo"
    pkg_root = repo / "python"
    repo_web = repo / "typescript" / "src"
    (repo_web / "styles").mkdir(parents=True)
    (repo_web / "vizdoc.js").write_text("// ok\n", encoding="utf-8")
    (repo_web / "styles" / "tokens.css").write_text(":root {}\n", encoding="utf-8")
    (pkg_root / "src" / "vizz").mkdir(parents=True)

    # 1. Editable build is always a no-op.
    editable_data: dict[str, Any] = {"force_include": {}}
    _make_hatch_hook(pkg_root, "wheel", tmp_path).initialize("editable", editable_data)
    assert editable_data["force_include"] == {}

    # 2. Checkout sdist build maps repo_web -> src/vizz/web and strips auto-seeded .gitignore.
    sdist_data: dict[str, Any] = {"force_include": {str(repo / ".gitignore"): ".gitignore"}}
    _make_hatch_hook(pkg_root, "sdist", tmp_path).initialize("standard", sdist_data)
    assert sdist_data["force_include"] == {str(repo_web.resolve()): "src/vizz/web"}

    # 3. Checkout wheel build maps repo_web -> vizz/web.
    wheel_data: dict[str, Any] = {"force_include": {}}
    _make_hatch_hook(pkg_root, "wheel", tmp_path).initialize("standard", wheel_data)
    assert wheel_data["force_include"] == {str(repo_web.resolve()): "vizz/web"}

    # 4. Unsupported target raises ValueError.
    with pytest.raises(ValueError, match="Unsupported hatch build target"):
        _make_hatch_hook(pkg_root, "custom", tmp_path).initialize("standard", {"force_include": {}})

    # 5. Unpacked sdist with src/vizz/web already present is a no-op.
    packaged_web = pkg_root / "src" / "vizz" / "web"
    packaged_web.mkdir()
    (packaged_web / "vizdoc.js").write_text("// packed\n", encoding="utf-8")
    unpacked_data: dict[str, Any] = {"force_include": {}}
    _make_hatch_hook(pkg_root, "wheel", tmp_path).initialize("standard", unpacked_data)
    assert unpacked_data["force_include"] == {}


def test_hatch_build_hook_missing_assets_raises_file_not_found(tmp_path: Path) -> None:
    pkg_root = tmp_path / "isolated" / "python"
    (pkg_root / "src" / "vizz").mkdir(parents=True)
    with pytest.raises(FileNotFoundError, match="Cannot bundle vizz web assets"):
        _make_hatch_hook(pkg_root, "sdist", tmp_path).initialize("standard", {"force_include": {}})


def test_hatch_build_hook_rejects_symlinks_in_packaged_or_repo_web(tmp_path: Path) -> None:
    secret = tmp_path / "outside-secret.txt"
    secret.write_text("TOP SECRET\n", encoding="utf-8")

    # 1. Symlinked packaged_web directory.
    r1 = tmp_path / "case1" / "python"
    (r1 / "src" / "vizz").mkdir(parents=True)
    real_dir = tmp_path / "case1" / "real_web"
    real_dir.mkdir()
    (r1 / "src" / "vizz" / "web").symlink_to(real_dir)
    with pytest.raises(RuntimeError, match="symlinked"):
        _make_hatch_hook(r1, "wheel", tmp_path).initialize("standard", {"force_include": {}})

    # 2. Symlink nested inside packaged_web.
    r2 = tmp_path / "case2" / "python"
    (r2 / "src" / "vizz" / "web").mkdir(parents=True)
    (r2 / "src" / "vizz" / "web" / "leak.js").symlink_to(secret)
    with pytest.raises(RuntimeError, match="symlinked"):
        _make_hatch_hook(r2, "wheel", tmp_path).initialize("standard", {"force_include": {}})

    # 3. Symlinked typescript/src directory itself.
    r3 = tmp_path / "case3"
    (r3 / "python" / "src" / "vizz").mkdir(parents=True)
    (r3 / "typescript").mkdir(parents=True)
    (r3 / "typescript" / "src").symlink_to(real_dir)
    with pytest.raises(RuntimeError, match="symlinked"):
        _make_hatch_hook(r3 / "python", "sdist", tmp_path).initialize(
            "standard", {"force_include": {}}
        )

    # 4. Relative file symlink, absolute file symlink, dir symlink, and broken symlink inside repo_web.
    for idx, setup in enumerate(("rel_file", "abs_file", "dir_link", "broken_link")):
        case_root = tmp_path / f"entry_{idx}"
        pkg_root = case_root / "python"
        repo_web = case_root / "typescript" / "src"
        (pkg_root / "src" / "vizz").mkdir(parents=True)
        repo_web.mkdir(parents=True)
        (repo_web / "vizdoc.js").write_text("// ok\n", encoding="utf-8")
        if setup == "rel_file":
            (repo_web / "rel_link.js").symlink_to("vizdoc.js")
        elif setup == "abs_file":
            (repo_web / "abs_link.js").symlink_to(secret)
        elif setup == "dir_link":
            (repo_web / "styles_link").symlink_to(real_dir)
        else:
            (repo_web / "broken.js").symlink_to(case_root / "does-not-exist.js")

        with pytest.raises(RuntimeError, match="symlinked"):
            _make_hatch_hook(pkg_root, "sdist", tmp_path).initialize(
                "standard", {"force_include": {}}
            )


# ---------------------------------------------------------------------------
# devtools/verify_package.py
# ---------------------------------------------------------------------------


def _build_clean_sdist(
    target: Path,
    *,
    root_prefix: str = "vizz-0.1.0",
    omit: str | None = None,
    extra_entries: tuple[str, ...] = (),
    raw_entries: tuple[str, ...] = (),
) -> Path:
    target.parent.mkdir(parents=True, exist_ok=True)
    src_file = target.parent / "_fixture_file.txt"
    src_file.write_text("# fixture\n", encoding="utf-8")
    with tarfile.open(target, "w:gz") as tf:
        for rel in _VERIFY_PKG.REQUIRED_SDIST_FILES:
            if rel == omit:
                continue
            tf.add(src_file, arcname=f"{root_prefix}/{rel}")
        for extra in extra_entries:
            tf.add(src_file, arcname=f"{root_prefix}/{extra}")
        for raw in raw_entries:
            tf.add(src_file, arcname=raw)
    return target


def _build_valid_wheel(
    target: Path,
    *,
    version: str = "0.1.0",
    omit: str | None = None,
    include_license: bool = True,
    metadata_paths: tuple[str, ...] = ("vizz-0.1.0.dist-info/METADATA",),
    metadata_body: str | None = None,
    extra_files: tuple[str, ...] = (),
) -> Path:
    target.parent.mkdir(parents=True, exist_ok=True)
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
        if include_license and metadata_paths:
            dist_info = metadata_paths[0].rsplit("/", 1)[0]
            zf.writestr(f"{dist_info}/licenses/LICENSE", "AGPL-3.0-or-later\n")
        for extra in extra_files:
            zf.writestr(extra, "")
    return target


def test_verify_sdist_accepts_clean_tarball(tmp_path: Path) -> None:
    clean = _build_clean_sdist(tmp_path / "vizz-0.1.0.tar.gz")
    _VERIFY_PKG.verify_sdist(clean)


def test_verify_sdist_rejects_empty_tarball(tmp_path: Path) -> None:
    empty_tar = tmp_path / "vizz-0.1.0.tar.gz"
    with tarfile.open(empty_tar, "w:gz"):
        pass
    with pytest.raises(ValueError, match="empty"):
        _VERIFY_PKG.verify_sdist(empty_tar)


@pytest.mark.parametrize(
    "omitted",
    (
        "LICENSE",
        "README.md",
        "pyproject.toml",
        "hatch_build.py",
        "src/vizz/__init__.py",
        "src/vizz/_assets.py",
        "src/vizz/deps/versions.py",
        "src/vizz/deps/walk.py",
        "src/vizz/html_assets.py",
        "src/vizz/py.typed",
        "src/vizz/web/atlas.css",
        "src/vizz/web/deps.css",
        "src/vizz/web/dossier.css",
        "src/vizz/web/dossier_app.js",
        "src/vizz/web/mathlib4_app.js",
        "src/vizz/web/mathlib4_views_a.js",
        "src/vizz/web/styles/tokens.css",
    ),
)
def test_verify_sdist_rejects_missing_required_files(tmp_path: Path, omitted: str) -> None:
    bad = _build_clean_sdist(tmp_path / "vizz-0.1.0.tar.gz", omit=omitted)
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
        ".git/config",
        ".gitignore",
        "src/vizz/__pycache__/cli.cpython-312.pyc",
        "src/vizz/stale.pyc",
        ".pytest_cache/README.md",
        ".ruff_cache/CACHEDIR.TAG",
        ".DS_Store",
        "src/vizz/.DS_Store",
        "tests/test_cli.py",
        "src/vizz/tests/helper.py",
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
    leaked = _build_clean_sdist(tmp_path / "vizz-0.1.0.tar.gz", extra_entries=(forbidden,))
    with pytest.raises(ValueError, match="Forbidden tooling files"):
        _VERIFY_PKG.verify_sdist(leaked)


def test_verify_sdist_rejects_symlinks_hardlinks_and_special_members(tmp_path: Path) -> None:
    # Symlink member
    sym_tar = _build_clean_sdist(tmp_path / "sym" / "vizz-0.1.0.tar.gz")
    with tarfile.open(sym_tar, "w:gz") as tf:
        info = tarfile.TarInfo("vizz-0.1.0/src/vizz/web/rel_link.js")
        info.type = tarfile.SYMTYPE
        info.linkname = "vizdoc.js"
        tf.addfile(info)
    with pytest.raises(ValueError, match="Symlink"):
        _VERIFY_PKG.verify_sdist(sym_tar)

    # Hardlink member
    lnk_tar = tmp_path / "lnk" / "vizz-0.1.0.tar.gz"
    lnk_tar.parent.mkdir(parents=True)
    with tarfile.open(lnk_tar, "w:gz") as tf:
        info = tarfile.TarInfo("vizz-0.1.0/src/vizz/web/hard.js")
        info.type = tarfile.LNKTYPE
        info.linkname = "vizz-0.1.0/src/vizz/web/vizdoc.js"
        tf.addfile(info)
    with pytest.raises(ValueError, match="Hardlink"):
        _VERIFY_PKG.verify_sdist(lnk_tar)

    # Special member (FIFO)
    fifo_tar = tmp_path / "fifo" / "vizz-0.1.0.tar.gz"
    fifo_tar.parent.mkdir(parents=True)
    with tarfile.open(fifo_tar, "w:gz") as tf:
        info = tarfile.TarInfo("vizz-0.1.0/pipe")
        info.type = tarfile.FIFOTYPE
        tf.addfile(info)
    with pytest.raises(ValueError, match="Unsupported tar member"):
        _VERIFY_PKG.verify_sdist(fifo_tar)


@pytest.mark.parametrize(
    ("raw_name", "err_match"),
    (
        (".github/workflows/ci.yml", "Malformed sdist root prefix"),
        ("devtools/verify_package.py", "Malformed sdist root prefix"),
        ("other-0.1.0/LICENSE", "Malformed sdist root prefix"),
        ("vizz-0.1.0", "Malformed sdist root entry"),
        ("vizz-0.1.0/../escape.txt", "Unsafe path traversal"),
        ("vizz-0.1.0/src/../../escape.txt", "Unsafe path traversal"),
        ("/etc/passwd", "Absolute path forbidden"),
    ),
)
def test_verify_sdist_rejects_malformed_root_and_path_traversal(
    tmp_path: Path,
    raw_name: str,
    err_match: str,
) -> None:
    bad = tmp_path / "vizz-0.1.0.tar.gz"
    with tarfile.open(bad, "w:gz") as tf:
        payload = b"hello\n"
        info = tarfile.TarInfo(raw_name)
        info.size = len(payload)
        tf.addfile(info, io.BytesIO(payload))
    with pytest.raises(ValueError, match=err_match):
        _VERIFY_PKG.verify_sdist(bad)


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
        "vizz/_assets.py",
        "vizz/atlas_data.py",
        "vizz/atomic_write.py",
        "vizz/build_deps.py",
        "vizz/build_dossier.py",
        "vizz/build_mathlib4_atlas.py",
        "vizz/deps/versions.py",
        "vizz/deps/walk.py",
        "vizz/extract_dossier.py",
        "vizz/extract_fdu_graph.py",
        "vizz/extract_mathlib4.py",
        "vizz/html_assets.py",
        "vizz/metabrowser_palette.py",
        "vizz/py.typed",
        "vizz/git_history.py",
        "vizz/graph_analysis.py",
        "vizz/serve.py",
        "vizz/fdu_graph.py",
        "vizz/web/atlas.css",
        "vizz/web/deps.css",
        "vizz/web/deps_plates.js",
        "vizz/web/deps_app.js",
        "vizz/web/dossier.css",
        "vizz/web/dossier_app.js",
        "vizz/web/dossier_plate_treemap.js",
        "vizz/web/dossier_plates.js",
        "vizz/web/dossier_plates_arch.js",
        "vizz/web/dossier_plates_code.js",
        "vizz/web/dossier_plates_lenses_a1.js",
        "vizz/web/dossier_plates_lenses_a2.js",
        "vizz/web/dossier_plates_lenses_b.js",
        "vizz/web/dossier_plates_lenses_c.js",
        "vizz/web/dossier_plates_lenses_d.js",
        "vizz/web/plate_registry.js",
        "vizz/web/vizdoc.js",
        "vizz/web/viz_canvas.js",
        "vizz/web/atlas_shell.js",
        "vizz/web/mathlib4_app.js",
        "vizz/web/mathlib4_views_a.js",
        "vizz/web/mathlib4_views_b.js",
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


def test_verify_wheel_rejects_missing_license_symlinks_junk_and_traversal(tmp_path: Path) -> None:
    no_lic = _build_valid_wheel(tmp_path / "vizz-0.1.0-nolic.whl", include_license=False)
    with pytest.raises(ValueError, match="licenses/LICENSE"):
        _VERIFY_PKG.verify_wheel(no_lic)

    # Zip symlink entry (S_IFLNK)
    sym_whl = _build_valid_wheel(tmp_path / "vizz-0.1.0-sym.whl")
    with zipfile.ZipFile(sym_whl, "a") as zf:
        zi = zipfile.ZipInfo("vizz/web/evil_link.js")
        zi.external_attr = (stat.S_IFLNK | 0o777) << 16
        zf.writestr(zi, "vizdoc.js")
    with pytest.raises(ValueError, match="Symlink"):
        _VERIFY_PKG.verify_wheel(sym_whl)

    # Leaked cache/junk files
    for junk in (
        "vizz/__pycache__/cli.cpython-312.pyc",
        "vizz/cli.pyc",
        "vizz/.DS_Store",
    ):
        junk_whl = _build_valid_wheel(tmp_path / "junk.whl", extra_files=(junk,))
        with pytest.raises(ValueError, match="Forbidden files"):
            _VERIFY_PKG.verify_wheel(junk_whl)

    # Path traversal and absolute path in zip
    trav_whl = _build_valid_wheel(tmp_path / "trav.whl", extra_files=("vizz/../escape.py",))
    with pytest.raises(ValueError, match="Unsafe path traversal"):
        _VERIFY_PKG.verify_wheel(trav_whl)

    abs_whl = _build_valid_wheel(tmp_path / "abs.whl", extra_files=("/etc/passwd",))
    with pytest.raises(ValueError, match="Absolute path forbidden"):
        _VERIFY_PKG.verify_wheel(abs_whl)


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


def test_verify_package_resolved_uv_env_sanitized_git_and_single_artifact(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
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

    monkeypatch.setenv("GIT_CONFIG_COUNT", "1")
    monkeypatch.setenv("GIT_CONFIG_KEY_0", "diff.relative")
    monkeypatch.setenv("GIT_CONFIG_VALUE_0", "true")
    monkeypatch.setenv("GIT_EXTERNAL_DIFF", "/bin/evil")
    git_env = _VERIFY_PKG._sanitized_git_env()
    assert "GIT_CONFIG_COUNT" not in git_env
    assert "GIT_CONFIG_KEY_0" not in git_env
    assert "GIT_CONFIG_VALUE_0" not in git_env
    assert "GIT_EXTERNAL_DIFF" not in git_env
    assert git_env["GIT_CONFIG_GLOBAL"] == os.devnull

    # 0 artifacts -> error
    with pytest.raises(ValueError, match="Expected exactly 1"):
        _VERIFY_PKG._find_single_artifact(tmp_path, ".whl")

    # 2 artifacts (len > 1) -> error
    (tmp_path / "vizz-0.1.0-py3-none-any.whl").write_bytes(b"")
    (tmp_path / "vizz-0.2.0-py3-none-any.whl").write_bytes(b"")
    with pytest.raises(ValueError, match="found 2"):
        _VERIFY_PKG._find_single_artifact(tmp_path, ".whl")


def test_verify_package_main_cli_arg_handling(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    dist_dir = tmp_path / "dist"
    sdist = _build_clean_sdist(dist_dir / "vizz-0.1.0.tar.gz")
    wheel = _build_valid_wheel(dist_dir / "vizz-0.1.0-py3-none-any.whl", version="0.1.0")

    calls: list[tuple[Path, Path, str | None]] = []

    def _fake_smoke(wheel_path: Path, repo_root: Path, wheel_version: str | None = None) -> None:
        calls.append((wheel_path, repo_root, wheel_version))

    monkeypatch.setattr(_VERIFY_PKG, "smoke_test_wheel", _fake_smoke)

    rc = _VERIFY_PKG.main(
        [
            "--dist-dir",
            str(dist_dir),
            "--expect-version",
            "v0.1.0",
            "--repo-root",
            str(_REPO_ROOT),
        ]
    )
    assert rc == 0
    assert calls == [(wheel, _REPO_ROOT, "0.1.0")]
    out = capsys.readouterr().out
    assert sdist.name in out
    assert wheel.name in out
    assert "vizz==0.1.0" in out

    with pytest.raises(ValueError, match="Expected version"):
        _VERIFY_PKG.main(["--dist-dir", str(dist_dir), "--expect-version", "9.9.9"])


def test_py_typed_marker_exists_in_package() -> None:
    pkg_dir = Path(git_history.__file__).resolve().parent
    assert (pkg_dir / "py.typed").is_file()
