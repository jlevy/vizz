"""Verify built vizz Python sdist and wheel artifacts before publishing.

Pure Python standard library (zero third-party dependencies). Checks:
- Source distribution hygiene (non-empty tarball, zero leaked repo/agent/tooling files,
  and all required package files present).
- Wheel contents (required Python modules, PEP 561 ``py.typed`` marker, bundled web
  assets under ``vizz/web/``, and single ``.dist-info/METADATA`` version check).
- Isolated wheel smoke test outside the checkout using ``uv run --isolated --no-project``.
"""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
import tarfile
import tempfile
import zipfile
from collections.abc import Mapping, Sequence
from email.parser import Parser
from pathlib import Path, PurePosixPath

FORBIDDEN_SDIST_ENTRIES: tuple[str, ...] = (
    ".agents",
    ".claude",
    ".codex",
    ".tbd",
    ".github",
    "AGENTS.md",
    "CLAUDE.md",
    "Makefile",
    "devtools",
    "uv.lock",
    "uv.toml",
    ".venv",
)

REQUIRED_SDIST_FILES: tuple[str, ...] = (
    "LICENSE",
    "README.md",
    "pyproject.toml",
    "src/vizz/__init__.py",
    "src/vizz/py.typed",
)

REQUIRED_WHEEL_MODULES: tuple[str, ...] = (
    "vizz/__init__.py",
    "vizz/py.typed",
    "vizz/cli.py",
    "vizz/serve.py",
    "vizz/fdu_graph.py",
    "vizz/git_history.py",
    "vizz/graph_analysis.py",
    "vizz/profiles.py",
)

REQUIRED_WHEEL_WEB_ASSETS: tuple[str, ...] = (
    "vizz/web/atlas.css",
    "vizz/web/vizdoc.js",
    "vizz/web/viz_canvas.js",
    "vizz/web/atlas_shell.js",
    "vizz/web/plate_registry.js",
    "vizz/web/code_river.js",
    "vizz/web/tooltip_dock.js",
    "vizz/web/canvas_motion.js",
    "vizz/web/styles/tokens.css",
    "vizz/web/styles/layout.css",
    "vizz/web/styles/components.css",
)

REQUIRED_WHEEL_FILES: tuple[str, ...] = (
    REQUIRED_WHEEL_MODULES + REQUIRED_WHEEL_WEB_ASSETS
)

_GIT_ENV_STRIP: frozenset[str] = frozenset(
    {
        "GIT_DIR",
        "GIT_WORK_TREE",
        "GIT_INDEX_FILE",
        "GIT_COMMON_DIR",
        "GIT_OBJECT_DIRECTORY",
        "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    }
)


def _find_single_artifact(dist_dir: Path, suffix: str) -> Path:
    matches = sorted(dist_dir.glob(f"*{suffix}"))
    if len(matches) != 1:
        names = [p.name for p in matches]
        raise ValueError(
            f"Expected exactly 1 *{suffix} in {dist_dir}, found {len(matches)}: {names}"
        )
    return matches[0]


def verify_sdist(sdist_path: Path) -> None:
    """Validate that a built sdist tarball is non-empty, clean, and ships required files."""
    with tarfile.open(sdist_path, "r:gz") as tf:
        tar_members = tf.getmembers()
    if not tar_members:
        raise ValueError(f"Source distribution is empty: {sdist_path}")

    forbidden_set = set(FORBIDDEN_SDIST_ENTRIES)
    leaked: list[str] = []
    rel_files: set[str] = set()
    for member in tar_members:
        parts = [p for p in PurePosixPath(member.name).parts if p not in ("", ".")]
        if not parts:
            continue
        # Tar entries are rooted under `<name>-<version>/...`.
        rel_parts = parts[1:] if len(parts) > 1 else parts
        if not rel_parts:
            continue
        if any(part in forbidden_set for part in rel_parts):
            leaked.append(member.name)
        if member.isfile():
            rel_files.add("/".join(rel_parts))

    if leaked:
        raise ValueError(
            f"Forbidden tooling files found in {sdist_path.name}: {leaked[:10]}"
        )

    missing = [req for req in REQUIRED_SDIST_FILES if req not in rel_files]
    if missing:
        raise ValueError(
            f"Source distribution {sdist_path.name} is missing required files: {missing}"
        )


def verify_wheel(wheel_path: Path, expect_version: str | None = None) -> str:
    """Validate required modules, web assets, and METADATA version inside a wheel."""
    with zipfile.ZipFile(wheel_path, "r") as zf:
        names = set(zf.namelist())
        for required in REQUIRED_WHEEL_FILES:
            if required not in names:
                raise ValueError(f"Wheel {wheel_path.name} is missing {required}")

        metadata_names = [
            n for n in names if n.endswith(".dist-info/METADATA") and n.count("/") == 1
        ]
        if len(metadata_names) != 1:
            raise ValueError(
                f"Expected 1 METADATA file in {wheel_path.name}, found {metadata_names}"
            )
        metadata_text = zf.read(metadata_names[0]).decode("utf-8")

    parsed = Parser().parsestr(metadata_text)
    raw_version = parsed.get("Version")
    wheel_version = raw_version.strip() if raw_version else ""
    if not wheel_version:
        raise ValueError(f"Wheel {wheel_path.name} METADATA is missing Version")

    if expect_version is not None:
        expected = expect_version.strip().removeprefix("v")
        if wheel_version != expected:
            raise ValueError(
                f"Expected version {expected!r}, but wheel metadata has {wheel_version!r}"
            )

    return wheel_version


def _resolved_uv_env(
    repo_root: Path | None = None,
    base_env: Mapping[str, str] | None = None,
) -> dict[str, str]:
    """Return an isolated subprocess env for ``uv run`` with an absolute ``UV_CONFIG_FILE``."""
    src = os.environ if base_env is None else base_env
    env = {k: v for k, v in src.items() if k not in ("PYTHONPATH", "VIRTUAL_ENV")}
    cfg = env.get("UV_CONFIG_FILE")
    if cfg:
        env["UV_CONFIG_FILE"] = str(Path(cfg).resolve())
    elif repo_root is not None:
        candidate = (repo_root / "python" / "uv.toml").resolve()
        if candidate.is_file():
            env["UV_CONFIG_FILE"] = str(candidate)
    return env


def _sanitized_git_env() -> dict[str, str]:
    env = {k: v for k, v in os.environ.items() if k not in _GIT_ENV_STRIP}
    env["GIT_CONFIG_NOSYSTEM"] = "1"
    env["GIT_CONFIG_GLOBAL"] = "/dev/null"
    return env


def _init_mini_repo(mini_repo: Path) -> None:
    """Create a tiny multi-file repository with one Git commit for CLI smoke testing."""
    src_dir = mini_repo / "src"
    src_dir.mkdir(parents=True, exist_ok=True)
    (mini_repo / "README.md").write_text(
        "# Mini Repo\n\nSmoke-test repository.\n", encoding="utf-8"
    )
    (src_dir / "core.py").write_text(
        '"""Core helper."""\n\n\ndef greet(name: str) -> str:\n    return f"hello {name}"\n',
        encoding="utf-8",
    )
    (src_dir / "app.py").write_text(
        '"""App entry."""\n\nfrom core import greet\n\n\ndef run() -> str:\n    return greet("vizz")\n',
        encoding="utf-8",
    )
    git_env = _sanitized_git_env()
    git_base = ["git", "--no-pager", "-C", str(mini_repo)]
    subprocess.run([*git_base, "init", "-q"], env=git_env, check=True, timeout=30)
    subprocess.run(
        [*git_base, "config", "user.name", "Smoke Test"],
        env=git_env,
        check=True,
        timeout=30,
    )
    subprocess.run(
        [*git_base, "config", "user.email", "smoke@example.com"],
        env=git_env,
        check=True,
        timeout=30,
    )
    subprocess.run([*git_base, "add", "."], env=git_env, check=True, timeout=30)
    subprocess.run(
        [
            *git_base,
            "-c",
            "commit.gpgsign=false",
            "commit",
            "-q",
            "-m",
            "init mini repo",
        ],
        env=git_env,
        check=True,
        timeout=30,
    )


def smoke_test_wheel(wheel_path: Path, repo_root: Path) -> None:
    """Run isolated CLI and module-import smoke tests against a built wheel."""
    wheel_abs = wheel_path.resolve()
    repo_abs = repo_root.resolve()
    uv_env = _resolved_uv_env(repo_root=repo_abs)

    with tempfile.TemporaryDirectory(prefix="vizz-pkg-smoke-") as tmp_str:
        tmp_dir = Path(tmp_str)
        mini_repo = tmp_dir / "mini-repo"
        out_html = tmp_dir / "out" / "mini-atlas.html"
        _init_mini_repo(mini_repo)

        base_cmd = [
            "uv",
            "run",
            "--isolated",
            "--no-project",
            "--with",
            str(wheel_abs),
        ]

        # 1. Verify CLI --version works in isolation.
        ver_proc = subprocess.run(
            [*base_cmd, "vizz", "--version"],
            cwd=tmp_dir,
            env=uv_env,
            capture_output=True,
            text=True,
            check=True,
            timeout=120,
        )
        if "vizz " not in ver_proc.stdout:
            raise ValueError(f"Unexpected `vizz --version` output: {ver_proc.stdout!r}")

        # 2. Verify Python module imports resolve from the installed wheel (not the checkout).
        import_code = (
            "from pathlib import Path\n"
            "import vizz\n"
            "from vizz import serve, fdu_graph, git_history, graph_analysis\n"
            "from vizz._assets import web_dir\n"
            f"repo_root = Path({str(repo_abs)!r})\n"
            "pkg_root = Path(vizz.__file__).resolve().parent\n"
            "assert not pkg_root.is_relative_to(repo_root), "
            "f'Imported vizz from checkout instead of wheel: {pkg_root}'\n"
            "assert (pkg_root / 'py.typed').is_file(), 'Missing py.typed in installed wheel'\n"
            "assert web_dir().resolve() == (pkg_root / 'web').resolve(), "
            "f'Unexpected web_dir(): {web_dir()}'\n"
            "assert callable(serve.serve_forever)\n"
            "assert callable(fdu_graph.extract_native_snapshot)\n"
            "assert callable(git_history.sanitized_git_env)\n"
            "assert callable(git_history.collect_git_history)\n"
            "assert callable(graph_analysis.tarjan_scc)\n"
            "assert callable(graph_analysis.compute_bowtie_watershed)\n"
        )
        subprocess.run(
            [*base_cmd, "python", "-I", "-c", import_code],
            cwd=tmp_dir,
            env=uv_env,
            check=True,
            timeout=120,
        )

        # 3. Verify `vizz atlas` builds a valid standalone HTML atlas from the installed wheel.
        subprocess.run(
            [*base_cmd, "vizz", "atlas", str(mini_repo), "--out", str(out_html)],
            cwd=tmp_dir,
            env=uv_env,
            check=True,
            timeout=120,
        )
        if not out_html.is_file() or out_html.stat().st_size < 1024:
            raise ValueError(
                f"Smoke-test atlas HTML missing or unexpectedly small: {out_html}"
            )
        html_head = out_html.read_text(encoding="utf-8", errors="replace")[:512].lower()
        if "<!doctype html>" not in html_head:
            raise ValueError(
                f"Smoke-test atlas output does not look like HTML: {out_html}"
            )


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Validate built vizz sdist and wheel artifacts."
    )
    parser.add_argument("--dist-dir", type=Path, default=Path("dist"))
    parser.add_argument(
        "--expect-version",
        default=None,
        help="Optional expected version (e.g. 0.1.0 or v0.1.0) matching wheel METADATA.",
    )
    parser.add_argument(
        "--repo-root",
        type=Path,
        default=Path(__file__).resolve().parent.parent,
        help="Repository root directory (used to locate python/uv.toml and verify isolation).",
    )
    args = parser.parse_args(argv)

    sdist = _find_single_artifact(args.dist_dir, ".tar.gz")
    wheel = _find_single_artifact(args.dist_dir, ".whl")

    verify_sdist(sdist)
    wheel_version = verify_wheel(wheel, expect_version=args.expect_version)
    smoke_test_wheel(wheel, args.repo_root)

    print(f"Verified {sdist.name} and {wheel.name} (vizz=={wheel_version})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
