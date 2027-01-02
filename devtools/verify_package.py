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
import json
import os
import stat
import subprocess
import sys
import tarfile
import tempfile
import zipfile
from collections.abc import Mapping, Sequence
from email.parser import Parser
from pathlib import Path, PurePosixPath
from typing import Any, cast

FORBIDDEN_SDIST_ENTRIES: tuple[str, ...] = (
    ".agents",
    ".claude",
    ".codex",
    ".tbd",
    ".github",
    ".git",
    ".gitignore",
    "__pycache__",
    ".pytest_cache",
    ".ruff_cache",
    ".DS_Store",
    "tests",
    "AGENTS.md",
    "CLAUDE.md",
    "Makefile",
    "devtools",
    "uv.lock",
    "uv.toml",
    ".venv",
)

FORBIDDEN_WHEEL_ENTRIES: tuple[str, ...] = (
    "__pycache__",
    ".pytest_cache",
    ".ruff_cache",
    ".DS_Store",
    ".git",
    ".gitignore",
)

REQUIRED_WHEEL_MODULES: tuple[str, ...] = (
    "vizz/__init__.py",
    "vizz/_assets.py",
    "vizz/atlas_data.py",
    "vizz/atomic_write.py",
    "vizz/build_deps.py",
    "vizz/build_dossier.py",
    "vizz/build_mathlib4_atlas.py",
    "vizz/cli.py",
    "vizz/deps/__init__.py",
    "vizz/deps/analytics.py",
    "vizz/deps/cache.py",
    "vizz/deps/enrich.py",
    "vizz/deps/explore.py",
    "vizz/deps/export.py",
    "vizz/deps/http_pool.py",
    "vizz/deps/models.py",
    "vizz/deps/parsers_lean.py",
    "vizz/deps/parsers_node.py",
    "vizz/deps/parsers_python.py",
    "vizz/deps/parsers_rust.py",
    "vizz/deps/tier2.py",
    "vizz/deps/versions.py",
    "vizz/deps/walk.py",
    "vizz/deps/yaml_subset.py",
    "vizz/extract_dossier.py",
    "vizz/extract_fdu_graph.py",
    "vizz/extract_mathlib4.py",
    "vizz/fdu_graph.py",
    "vizz/fonts/__init__.py",
    "vizz/fonts/cache.py",
    "vizz/fonts/css.py",
    "vizz/fonts/downloader.py",
    "vizz/fonts/schema.py",
    "vizz/data/fontsets/catalog_meta.json",
    "vizz/data/fontsets/hanken.fontset.json",
    "vizz/data/fontsets/hyperlegible.fontset.json",
    "vizz/data/fontsets/kpress.fontset.json",
    "vizz/data/fontsets/noto.fontset.json",
    "vizz/data/fontsets/plex.fontset.json",
    "vizz/data/fontsets/public.fontset.json",
    "vizz/data/fontsets/system.fontset.json",
    "vizz/git_history.py",
    "vizz/graph_analysis.py",
    "vizz/html_assets.py",
    "vizz/metabrowser_palette.py",
    "vizz/profiles.py",
    "vizz/serve.py",
    "vizz/py.typed",
)

REQUIRED_WEB_ASSETS: tuple[str, ...] = (
    "atlas.css",
    "deps.css",
    "dossier.css",
    "vizdoc.js",
    "viz_canvas.js",
    "atlas_shell.js",
    "plate_registry.js",
    "code_river.js",
    "tooltip_dock.js",
    "canvas_motion.js",
    "deps_plates.js",
    "deps_app.js",
    "dossier_app.js",
    "dossier_plate_treemap.js",
    "dossier_plates.js",
    "dossier_plates_arch.js",
    "dossier_plates_code.js",
    "dossier_plates_lenses_a1.js",
    "dossier_plates_lenses_a2.js",
    "dossier_plates_lenses_b.js",
    "dossier_plates_lenses_c.js",
    "dossier_plates_lenses_d.js",
    "mathlib4_app.js",
    "mathlib4_views_a.js",
    "mathlib4_views_b.js",
    "styles/tokens.css",
    "styles/layout.css",
    "styles/components.css",
)

REQUIRED_WHEEL_WEB_ASSETS: tuple[str, ...] = tuple(f"vizz/web/{rel}" for rel in REQUIRED_WEB_ASSETS)

REQUIRED_SDIST_WEB_ASSETS: tuple[str, ...] = tuple(
    f"src/vizz/web/{rel}" for rel in REQUIRED_WEB_ASSETS
)

REQUIRED_SDIST_FILES: tuple[str, ...] = (
    "LICENSE",
    "README.md",
    "pyproject.toml",
    "hatch_build.py",
    *(f"src/{mod}" for mod in REQUIRED_WHEEL_MODULES),
    *REQUIRED_SDIST_WEB_ASSETS,
)

REQUIRED_WHEEL_FILES: tuple[str, ...] = REQUIRED_WHEEL_MODULES + REQUIRED_WHEEL_WEB_ASSETS

_GIT_ENV_STRIP: frozenset[str] = frozenset(
    {
        "GIT_DIR",
        "GIT_WORK_TREE",
        "GIT_INDEX_FILE",
        "GIT_COMMON_DIR",
        "GIT_OBJECT_DIRECTORY",
        "GIT_ALTERNATE_OBJECT_DIRECTORIES",
        "GIT_CONFIG",
        "GIT_CONFIG_COUNT",
        "GIT_CONFIG_PARAMETERS",
        "GIT_EXTERNAL_DIFF",
        "GIT_PAGER",
        "GIT_SSH",
        "GIT_SSH_COMMAND",
        "GIT_SEQUENCE_EDITOR",
        "GIT_EDITOR",
        "GIT_EXEC_PATH",
        "GIT_NAMESPACE",
        "GIT_PREFIX",
        "GIT_SUPER_PREFIX",
        "GIT_CEILING_DIRECTORIES",
        "GIT_DISCOVERY_ACROSS_FILESYSTEM",
    }
)

_GIT_ENV_STRIP_PREFIXES: tuple[str, ...] = (
    "GIT_CONFIG_KEY_",
    "GIT_CONFIG_VALUE_",
)


def _find_single_artifact(dist_dir: Path, suffix: str) -> Path:
    matches = sorted(dist_dir.glob(f"*{suffix}"))
    if len(matches) != 1:
        names = [p.name for p in matches]
        raise ValueError(
            f"Expected exactly 1 *{suffix} in {dist_dir}, found {len(matches)}: {names}"
        )
    return matches[0]


def _validate_archive_path(name: str, archive_name: str) -> list[str]:
    """Validate an archive member path has no absolutes, backslashes, NULs, or ``..``."""
    if not name or "\x00" in name or "\\" in name:
        raise ValueError(f"Unsafe path in {archive_name}: {name!r}")
    if name.startswith("/") or PurePosixPath(name).is_absolute():
        raise ValueError(f"Absolute path forbidden in {archive_name}: {name!r}")
    trimmed = name.rstrip("/")
    if not trimmed:
        raise ValueError(f"Unsafe path in {archive_name}: {name!r}")
    segments = trimmed.split("/")
    if any(seg in ("", ".", "..") for seg in segments):
        raise ValueError(f"Unsafe path traversal in {archive_name}: {name!r}")
    return segments


def verify_sdist(sdist_path: Path) -> None:
    """Validate that a built sdist tarball is non-empty, clean, and ships required files."""
    if not sdist_path.name.endswith(".tar.gz"):
        raise ValueError(f"Expected .tar.gz source distribution, got {sdist_path.name!r}")
    expected_root = sdist_path.name.removesuffix(".tar.gz")
    if not expected_root or "/" in expected_root or expected_root in (".", ".."):
        raise ValueError(f"Invalid sdist filename: {sdist_path.name!r}")

    with tarfile.open(sdist_path, "r:gz") as tf:
        tar_members = tf.getmembers()
    if not tar_members:
        raise ValueError(f"Source distribution is empty: {sdist_path}")

    forbidden_set = set(FORBIDDEN_SDIST_ENTRIES)
    leaked: list[str] = []
    rel_files: set[str] = set()
    for member in tar_members:
        if member.issym():
            raise ValueError(f"Symlink entry forbidden in {sdist_path.name}: {member.name!r}")
        if member.islnk():
            raise ValueError(f"Hardlink entry forbidden in {sdist_path.name}: {member.name!r}")
        if not (member.isfile() or member.isdir()):
            raise ValueError(f"Unsupported tar member type in {sdist_path.name}: {member.name!r}")

        parts = _validate_archive_path(member.name, sdist_path.name)
        if parts[0] != expected_root:
            raise ValueError(
                f"Malformed sdist root prefix in {sdist_path.name}: "
                f"{member.name!r} (expected {expected_root!r})"
            )

        rel_parts = parts[1:]
        if not rel_parts:
            if not member.isdir():
                raise ValueError(
                    f"Malformed sdist root entry in {sdist_path.name}: {member.name!r}"
                )
            continue

        if any(part in forbidden_set or part.endswith((".pyc", ".pyo")) for part in rel_parts):
            leaked.append(member.name)
        if member.isfile():
            rel_files.add("/".join(rel_parts))

    if leaked:
        raise ValueError(f"Forbidden tooling files found in {sdist_path.name}: {leaked[:10]}")

    missing = [req for req in REQUIRED_SDIST_FILES if req not in rel_files]
    if missing:
        raise ValueError(
            f"Source distribution {sdist_path.name} is missing required files: {missing}"
        )


def verify_wheel(wheel_path: Path, expect_version: str | None = None) -> str:
    """Validate required modules, web assets, license, and METADATA version inside a wheel."""
    forbidden_set = set(FORBIDDEN_WHEEL_ENTRIES)
    leaked: list[str] = []
    names: set[str] = set()

    with zipfile.ZipFile(wheel_path, "r") as zf:
        for info in zf.infolist():
            mode = info.external_attr >> 16
            if stat.S_ISLNK(mode):
                raise ValueError(
                    f"Symlink entry forbidden in wheel {wheel_path.name}: {info.filename!r}"
                )
            parts = _validate_archive_path(info.filename, wheel_path.name)
            if any(part in forbidden_set or part.endswith((".pyc", ".pyo")) for part in parts):
                leaked.append(info.filename)
            if not info.is_dir():
                names.add(info.filename)

        if leaked:
            raise ValueError(f"Forbidden files found in wheel {wheel_path.name}: {leaked[:10]}")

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
        dist_info_dir = metadata_names[0].rsplit("/", 1)[0]
        license_entry = f"{dist_info_dir}/licenses/LICENSE"
        if license_entry not in names:
            raise ValueError(f"Wheel {wheel_path.name} is missing {license_entry}")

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
    env = {
        k: v
        for k, v in os.environ.items()
        if k not in _GIT_ENV_STRIP and not k.startswith(_GIT_ENV_STRIP_PREFIXES)
    }
    env["GIT_CONFIG_NOSYSTEM"] = "1"
    env["GIT_CONFIG_GLOBAL"] = os.devnull
    return env


def _init_git_repo(repo_dir: Path, commit_message: str) -> None:
    """Initialize a local git repo and commit all files under ``repo_dir``."""
    git_env = _sanitized_git_env()
    git_base = ["git", "--no-pager", "-C", str(repo_dir)]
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
            commit_message,
        ],
        env=git_env,
        check=True,
        timeout=30,
    )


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
    (mini_repo / "pyproject.toml").write_text(
        '[project]\nname = "mini-repo"\nversion = "0.1.0"\ndependencies = ["click>=8.1"]\n',
        encoding="utf-8",
    )
    (mini_repo / "uv.lock").write_text(
        'version = 1\nrevision = 5\nrequires-python = ">=3.12"\n\n'
        '[[package]]\nname = "mini-repo"\nversion = "0.1.0"\nsource = { editable = "." }\n'
        'dependencies = [{ name = "click" }]\n\n'
        '[[package]]\nname = "click"\nversion = "8.1.8"\n'
        'source = { registry = "https://pypi.org/simple" }\n'
        'wheels = [{ url = "https://files.pythonhosted.org/click-8.1.8-py3-none-any.whl", '
        'hash = "sha256:abc", size = 98000, upload-time = "2026-11-01T10:00:00Z" }]\n',
        encoding="utf-8",
    )
    _init_git_repo(mini_repo, "init mini repo")


def _init_mini_mathlib_repo(mini_mathlib: Path) -> None:
    """Create a tiny Lean 4 repository with one Git commit for ``vizz mathlib`` smoke testing."""
    alg_dir = mini_mathlib / "Mathlib" / "Algebra"
    alg_dir.mkdir(parents=True, exist_ok=True)
    (alg_dir / "Basic.lean").write_text(
        "/-! # Basic algebra -/\ntheorem id_thm (x : Nat) : x = x := rfl\n",
        encoding="utf-8",
    )
    (alg_dir / "Extra.lean").write_text(
        "import Mathlib.Algebra.Basic\ndef extraVal : Nat := 1\n",
        encoding="utf-8",
    )
    _init_git_repo(mini_mathlib, "feat(Algebra): init mini mathlib (#1)")


def smoke_test_wheel(
    wheel_path: Path,
    repo_root: Path,
    wheel_version: str | None = None,
) -> None:
    """Run isolated CLI and module-import smoke tests against a built wheel."""
    wheel_abs = wheel_path.resolve()
    repo_abs = repo_root.resolve()
    resolved_version = wheel_version if wheel_version is not None else verify_wheel(wheel_abs)
    uv_env = _resolved_uv_env(repo_root=repo_abs)

    with tempfile.TemporaryDirectory(prefix="vizz-pkg-smoke-") as tmp_str:
        tmp_dir = Path(tmp_str)
        mini_repo = tmp_dir / "mini-repo"
        mini_mathlib = tmp_dir / "mini-mathlib"
        deps_cache = tmp_dir / "deps-cache"
        out_dossier_html = tmp_dir / "out" / "mini-dossier.html"
        out_dossier_deps_html = tmp_dir / "out" / "mini-dossier-deps.html"
        out_mathlib_html = tmp_dir / "out" / "mini-mathlib.html"
        _init_mini_repo(mini_repo)
        _init_mini_mathlib_repo(mini_mathlib)

        base_cmd = [
            "uv",
            "run",
            "--isolated",
            "--no-project",
            "--python",
            sys.executable,
            "--with",
            str(wheel_abs),
        ]

        # 1. Verify CLI --version matches wheel METADATA version exactly.
        ver_proc = subprocess.run(
            [*base_cmd, "vizz", "--version"],
            cwd=tmp_dir,
            env=uv_env,
            capture_output=True,
            text=True,
            check=True,
            timeout=120,
        )
        ver_out = ver_proc.stdout.strip()
        expected_prefix = f"vizz {resolved_version}"
        if ver_out != expected_prefix and not ver_out.startswith(f"{expected_prefix} "):
            raise ValueError(
                f"Expected `vizz --version` to start with {expected_prefix!r}, got {ver_proc.stdout!r}"
            )

        # 2. Verify Python module imports resolve from the installed wheel (not the checkout).
        import_code = (
            "from pathlib import Path\n"
            "import vizz\n"
            "from vizz import build_deps, deps, fdu_graph, fonts, git_history, graph_analysis, html_assets, profiles, serve\n"
            "from vizz._assets import web_dir\n"
            "from vizz.build_dossier import render_dossier_html, render_live_dossier_html\n"
            "from vizz.deps import versions as deps_versions, walk as deps_walk\n"
            "from vizz.extract_dossier import extract_dossier\n"
            f"repo_root = Path({str(repo_abs)!r})\n"
            "pkg_root = Path(vizz.__file__).resolve().parent\n"
            "assert not pkg_root.is_relative_to(repo_root), "
            "f'Imported vizz from checkout instead of wheel: {pkg_root}'\n"
            "assert (pkg_root / 'py.typed').is_file(), 'Missing py.typed in installed wheel'\n"
            "assert web_dir().resolve() == (pkg_root / 'web').resolve(), "
            "f'Unexpected web_dir(): {web_dir()}'\n"
            "assert fonts.DEFAULT_FONTSET_ID == 'public'\n"
            "assert len(fonts.BUILTIN_FONTSET_IDS) == 7\n"
            "assert fonts.load_builtin_fontset('public').roles.sans.family == 'Public Sans'\n"
            "assert callable(vizz.extract_dossier)\n"
            "assert callable(vizz.build_dossier)\n"
            "assert callable(vizz.render_dossier_html)\n"
            "assert callable(vizz.serve_repository)\n"
            "assert callable(serve.serve_forever)\n"
            "assert callable(serve.serve_repository)\n"
            "assert callable(fdu_graph.extract_native_snapshot)\n"
            "assert callable(git_history.sanitized_git_env)\n"
            "assert callable(git_history.collect_git_history)\n"
            "assert callable(graph_analysis.tarjan_scc)\n"
            "assert callable(graph_analysis.compute_bowtie_watershed)\n"
            "assert callable(profiles.detect_profile)\n"
            "assert callable(profiles.resolve_taxonomy)\n"
            "assert callable(extract_dossier)\n"
            "assert callable(render_dossier_html)\n"
            "assert callable(render_live_dossier_html)\n"
            "assert callable(html_assets.resolve_embedded_font_css)\n"
            "assert callable(deps.extract_deps)\n"
            "assert callable(deps.evaluate_audit)\n"
            "assert callable(build_deps.render_deps_html)\n"
            "assert callable(build_deps.build_deps_html)\n"
            "assert callable(deps_walk.walk_non_ignored_repo)\n"
            "assert callable(deps_walk.safe_contained_path)\n"
            "assert callable(deps_versions.semver_sort_key)\n"
            "assert callable(deps_versions.pep440_sort_key)\n"
            "assert deps.DepsOptions().use_cargo_metadata is False\n"
            "assert deps.DepsOptions().use_local_git is False\n"
        )
        subprocess.run(
            [*base_cmd, "python", "-I", "-c", import_code],
            cwd=tmp_dir,
            env=uv_env,
            check=True,
            timeout=120,
        )

        # 3. Verify `vizz build` builds a valid standalone God-View Dossier HTML from the wheel.
        subprocess.run(
            [*base_cmd, "vizz", "build", str(mini_repo), "--out", str(out_dossier_html)],
            cwd=tmp_dir,
            env=uv_env,
            check=True,
            timeout=120,
        )
        if not out_dossier_html.is_file() or out_dossier_html.stat().st_size < 1024:
            raise ValueError(
                f"Smoke-test dossier HTML missing or unexpectedly small: {out_dossier_html}"
            )
        dossier_text = out_dossier_html.read_text(encoding="utf-8", errors="replace")
        if "<!doctype html>" not in dossier_text[:512].lower():
            raise ValueError(
                f"Smoke-test dossier output does not look like HTML: {out_dossier_html}"
            )
        for marker in ("vizz.dossier/2", "VizzDossierApp", "PlateRegistry"):
            if marker not in dossier_text:
                raise ValueError(
                    f"Smoke-test dossier HTML is missing required marker {marker!r}: {out_dossier_html}"
                )

        # 4. Verify `vizz mathlib` builds a valid standalone Mathlib4 HTML atlas from the wheel.
        subprocess.run(
            [
                *base_cmd,
                "vizz",
                "mathlib",
                str(mini_mathlib),
                "--out",
                str(out_mathlib_html),
            ],
            cwd=tmp_dir,
            env=uv_env,
            check=True,
            timeout=120,
        )
        if not out_mathlib_html.is_file() or out_mathlib_html.stat().st_size < 1024:
            raise ValueError(
                f"Smoke-test mathlib HTML missing or unexpectedly small: {out_mathlib_html}"
            )
        mathlib_text = out_mathlib_html.read_text(encoding="utf-8", errors="replace")
        if "<!doctype html>" not in mathlib_text[:512].lower():
            raise ValueError(
                f"Smoke-test mathlib output does not look like HTML: {out_mathlib_html}"
            )
        if "CodeRiver" not in mathlib_text:
            raise ValueError(
                f"Smoke-test mathlib HTML is missing bundled CodeRiver assets: {out_mathlib_html}"
            )

        # 5. Verify `vizz deps extract --offline` emits a valid vizz.deps/1 JSON graph from the wheel.
        deps_proc = subprocess.run(
            [
                *base_cmd,
                "vizz",
                "deps",
                "extract",
                str(mini_repo),
                "--offline",
                "--cache-dir",
                str(deps_cache),
            ],
            cwd=tmp_dir,
            env=uv_env,
            capture_output=True,
            text=True,
            check=True,
            timeout=120,
        )
        raw_deps_payload: Any = json.loads(deps_proc.stdout)
        if not isinstance(raw_deps_payload, dict):
            raise ValueError(
                f"Smoke-test `vizz deps extract --offline` returned unexpected payload: "
                f"{deps_proc.stdout[:200]!r}"
            )
        deps_payload = cast("dict[str, Any]", raw_deps_payload)
        if deps_payload.get("schema") != "vizz.deps/1":
            raise ValueError(
                f"Smoke-test `vizz deps extract --offline` returned unexpected schema: "
                f"{deps_payload.get('schema')!r}"
            )
        raw_nodes: Any = deps_payload.get("nodes")
        if not isinstance(raw_nodes, dict) or "pkg:pypi/click@8.1.8" not in raw_nodes:
            raise ValueError(
                f"Smoke-test `vizz deps extract --offline` missing expected click node: {raw_nodes!r}"
            )
        raw_metrics: Any = deps_payload.get("metrics")
        metrics_dict: dict[str, Any] = (
            cast("dict[str, Any]", raw_metrics) if isinstance(raw_metrics, dict) else {}
        )
        raw_enrich: Any = metrics_dict.get("enrichmentStats")
        if not isinstance(raw_enrich, dict):
            raise ValueError(
                f"Smoke-test `vizz deps extract --offline` missing enrichmentStats: {raw_metrics!r}"
            )
        enrich_dict = cast("dict[str, Any]", raw_enrich)
        if enrich_dict.get("offline") is not True:
            raise ValueError(
                f"Smoke-test `vizz deps extract --offline` did not run offline: {enrich_dict!r}"
            )
        if enrich_dict.get("httpRequests") != 0:
            raise ValueError(
                f"Smoke-test `vizz deps extract --offline` made network calls: {enrich_dict!r}"
            )

        # 6. Verify `vizz build --deps --deps-offline` embeds packaged deps.{css,js} and externalDeps.
        subprocess.run(
            [
                *base_cmd,
                "vizz",
                "build",
                str(mini_repo),
                "--deps",
                "--deps-offline",
                "--deps-cache-dir",
                str(deps_cache),
                "--out",
                str(out_dossier_deps_html),
            ],
            cwd=tmp_dir,
            env=uv_env,
            check=True,
            timeout=120,
        )
        if not out_dossier_deps_html.is_file() or out_dossier_deps_html.stat().st_size < 1024:
            raise ValueError(
                f"Smoke-test dossier --deps HTML missing or unexpectedly small: {out_dossier_deps_html}"
            )
        dossier_deps_text = out_dossier_deps_html.read_text(encoding="utf-8", errors="replace")
        if "<!doctype html>" not in dossier_deps_text[:512].lower():
            raise ValueError(
                f"Smoke-test dossier --deps output does not look like HTML: {out_dossier_deps_html}"
            )
        for marker in (
            "vizz.dossier/2",
            "vizz.deps/1",
            "band-supply-chain",
            "/* === deps.css === */",
            "/* === deps_plates.js === */",
            "/* === deps_app.js === */",
            "VizzDepsApp",
            "externalDeps",
            "pkg:pypi/click@8.1.8",
        ):
            if marker not in dossier_deps_text:
                raise ValueError(
                    f"Smoke-test dossier --deps HTML is missing required marker {marker!r}: "
                    f"{out_dossier_deps_html}"
                )


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Validate built vizz sdist and wheel artifacts.")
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
    smoke_test_wheel(wheel, args.repo_root, wheel_version=wheel_version)

    print(f"Verified {sdist.name} and {wheel.name} (vizz=={wheel_version})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
