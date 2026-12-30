"""Tests for devtools/sync_fontsets_from_metabrowser.py (Fontset/v1 sync & export contract)."""

from __future__ import annotations

import copy
import hashlib
import importlib.util
import io
import json
import sys
from pathlib import Path
from typing import Any, cast

import pytest

from vizz.fonts import schema as font_schema

_REPO_ROOT = Path(__file__).resolve().parent.parent.parent
_SYNC_SCRIPT = _REPO_ROOT / "devtools" / "sync_fontsets_from_metabrowser.py"


def _load_sync_module() -> Any:
    spec = importlib.util.spec_from_file_location("vizz_sync_fontsets", _SYNC_SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


_SYNC: Any = _load_sync_module()


def _build_export_payload(*, pydantic_shape: bool = False) -> dict[str, Any]:
    """Build a realistic `metab font export --format json` payload from packaged fontsets."""
    meta = cast(
        dict[str, Any],
        json.loads((_SYNC.VIZZ_FONTSETS_DIR / "catalog_meta.json").read_text(encoding="utf-8")),
    )
    items: list[dict[str, Any]] = []
    for fid in _SYNC.BUILTIN_ORDER:
        raw_text = (_SYNC.VIZZ_FONTSETS_DIR / f"{fid}.fontset.json").read_text(encoding="utf-8")
        doc = cast(dict[str, Any], json.loads(raw_text))
        if pydantic_shape:
            doc = _simulate_pydantic_model_dump(doc)
        items.append(
            {
                "id": fid,
                "sources_digest": _SYNC.compute_sources_digest(doc),
                "packaged_sha256": hashlib.sha256(
                    raw_text.replace("\r\n", "\n").strip().encode("utf-8")
                ).hexdigest(),
                "fontset": doc,
            }
        )
    return {
        "contract": _SYNC.CONTRACT_ID,
        "default": _SYNC.DEFAULT_FONTSET_ID,
        "schema_sha256": meta["upstream_schema_sha256"],
        "builtin_order": list(_SYNC.BUILTIN_ORDER),
        "fontsets": items,
    }


def _simulate_pydantic_model_dump(raw_doc: dict[str, Any]) -> dict[str, Any]:
    """Mirror MetaBrowser's `Fontset.model_dump(mode='json', exclude_none=True)` wire shape.

    Base `FontsetSpec` fields precede `Fontset` subclass fields; defaults such as
    `faces: []`, `overrides: []`, `subsets: ['latin']`, `headings: {}`, and float
    `sizes.*` are materialized; explicit `None` fields (e.g. `headings.*.weight`) are omitted.
    """
    doc = copy.deepcopy(raw_doc)
    roles: dict[str, Any] = {}
    for role_name in ("sans", "serif", "mono"):
        role = copy.deepcopy(cast(dict[str, Any], doc["roles"][role_name]))
        role.setdefault("variable_weight", False)
        role.setdefault("subsets", ["latin"])
        role.setdefault("faces", [])
        overrides: list[dict[str, Any]] = []
        for ov in cast(list[dict[str, Any]], role.get("overrides", [])):
            ov_copy = copy.deepcopy(ov)
            ov_copy.setdefault("subsets", ["latin"])
            ov_copy.setdefault("faces", [])
            overrides.append({k: v for k, v in ov_copy.items() if v is not None})
        role["overrides"] = overrides
        roles[role_name] = {k: v for k, v in role.items() if v is not None}

    raw_sizes = cast(dict[str, Any], doc.get("sizes", {}))
    sizes: dict[str, Any] = {
        "body_px": float(raw_sizes.get("body_px", 14.0)),
        "nav_px": float(raw_sizes.get("nav_px", 13.0)),
        "ui_small_px": float(raw_sizes.get("ui_small_px", 12.0)),
        "label_caps_scale": float(raw_sizes.get("label_caps_scale", 1.0)),
        "doc_body_px": float(raw_sizes.get("doc_body_px", 15.0)),
        "prose_line_height": float(raw_sizes.get("prose_line_height", 1.5)),
        "mono_block_px": float(raw_sizes.get("mono_block_px", 12.0)),
        "inline_code_scale": float(raw_sizes.get("inline_code_scale", 0.92)),
        "code_block_scale": float(raw_sizes.get("code_block_scale", 0.86)),
    }
    if raw_sizes.get("page_title_px") is not None:
        sizes["page_title_px"] = float(raw_sizes["page_title_px"])

    headings: dict[str, Any] = {}
    for lvl, spec in cast(dict[str, Any], doc.get("headings", {})).items():
        if spec is not None:
            headings[lvl] = {k: v for k, v in cast(dict[str, Any], spec).items() if v is not None}

    # Base FontsetSpec fields first, then Fontset subclass fields (Pydantic v2 ordering).
    return {
        "delivery": doc["delivery"],
        "roles": roles,
        "metrics": doc["metrics"],
        "sizes": sizes,
        "weights": doc["weights"],
        "headings": headings,
        "features": doc["features"],
        "softschema": doc["softschema"],
        "id": doc["id"],
        "label": doc["label"],
        "description": doc.get("description", ""),
    }


def test_self_check_packaged_catalog_passes() -> None:
    assert _SYNC.self_check_catalog(_SYNC.VIZZ_FONTSETS_DIR) == []
    assert _SYNC.main(["--self-check", "--dest", str(_SYNC.VIZZ_FONTSETS_DIR)]) == 0


@pytest.mark.parametrize("pydantic_shape", [False, True])
def test_sync_from_export_round_trip_and_schema_parity(
    tmp_path: Path, pydantic_shape: bool
) -> None:
    payload = _build_export_payload(pydantic_shape=pydantic_shape)
    export_file = tmp_path / "export.json"
    export_file.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    dest_dir = tmp_path / "fontsets"

    assert _SYNC.main(["--from-export", str(export_file), "--dest", str(dest_dir)]) == 0

    for fid in _SYNC.BUILTIN_ORDER:
        target = dest_dir / f"{fid}.fontset.json"
        assert target.is_file()
        parsed_synced = font_schema.parse_fontset_file(target)
        parsed_packaged = font_schema.parse_fontset_file(
            _SYNC.VIZZ_FONTSETS_DIR / f"{fid}.fontset.json"
        )
        assert parsed_synced == parsed_packaged
        assert parsed_synced.sources_digest() == parsed_packaged.sources_digest()

    assert (dest_dir / "catalog_meta.json").is_file()
    assert _SYNC.main(["--from-export", str(export_file), "--check", "--dest", str(dest_dir)]) == 0
    assert _SYNC.main(["--self-check", "--dest", str(dest_dir)]) == 0
    assert _SYNC.self_check_catalog(dest_dir) == []


def test_sync_from_export_reads_stdin(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    payload = _build_export_payload(pydantic_shape=True)
    raw_json = json.dumps(payload)
    dest_dir = tmp_path / "stdin-fontsets"

    monkeypatch.setattr(sys, "stdin", io.StringIO(raw_json))
    assert _SYNC.main(["--from-export", "-", "--dest", str(dest_dir)]) == 0

    monkeypatch.setattr(sys, "stdin", io.StringIO(raw_json))
    assert _SYNC.main(["--from-export", "-", "--check", "--dest", str(dest_dir)]) == 0
    assert _SYNC.self_check_catalog(dest_dir) == []


def test_sync_from_export_detects_drift_and_missing_files(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    payload = _build_export_payload()
    export_file = tmp_path / "export.json"
    export_file.write_text(json.dumps(payload), encoding="utf-8")
    dest_dir = tmp_path / "fontsets"

    assert _SYNC.main(["--from-export", str(export_file), "--dest", str(dest_dir)]) == 0
    capsys.readouterr()

    # Mutate one packaged JSON file -> `--check` exits 1 and reports drifted file.
    public_path = dest_dir / "public.fontset.json"
    mutated = cast(dict[str, Any], json.loads(public_path.read_text(encoding="utf-8")))
    mutated["description"] = "Tampered locally"
    public_path.write_text(json.dumps(mutated, indent=2) + "\n", encoding="utf-8")

    assert _SYNC.main(["--from-export", str(export_file), "--check", "--dest", str(dest_dir)]) == 1
    assert "drifted public.fontset.json" in capsys.readouterr().err

    # Delete one packaged JSON file -> `--check` exits 1 and reports missing file.
    public_path.unlink()
    assert _SYNC.main(["--from-export", str(export_file), "--check", "--dest", str(dest_dir)]) == 1
    assert "missing public.fontset.json" in capsys.readouterr().err


@pytest.mark.parametrize(
    ("mutator_name", "expected_err"),
    [
        ("wrong_contract", "contract mismatch"),
        ("wrong_default", "default mismatch"),
        ("bad_schema_sha", "schema_sha256"),
        ("bad_builtin_order", "builtin_order mismatch"),
        ("mismatched_sources_digest", "sources_digest mismatch"),
        ("bad_sources_digest_hex", "invalid sources_digest"),
        ("bad_packaged_sha256", "invalid packaged_sha256"),
        ("missing_builtin", "missing built-in"),
        ("duplicate_id", "duplicate fontset id"),
        ("unknown_id", "unknown fontset id"),
        ("mismatched_fontset_id", "body declares id"),
        ("bad_softschema", "incompatible softschema"),
        ("bad_roles_shape", "invalid roles structure"),
        ("non_dict_payload", "must be a JSON object"),
        ("non_list_fontsets", "'fontsets' must be a list"),
    ],
)
def test_sync_from_export_rejects_invalid_payloads(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
    mutator_name: str,
    expected_err: str,
) -> None:
    payload: Any = _build_export_payload()
    if mutator_name == "wrong_contract":
        payload["contract"] = "metabrowser.fonts:Fontset/v999"
    elif mutator_name == "wrong_default":
        payload["default"] = "system"
    elif mutator_name == "bad_schema_sha":
        payload["schema_sha256"] = "NOT-A-VALID-SHA256"
    elif mutator_name == "bad_builtin_order":
        payload["builtin_order"] = list(reversed(_SYNC.BUILTIN_ORDER))
    elif mutator_name == "mismatched_sources_digest":
        payload["fontsets"][1]["sources_digest"] = "0" * 64
    elif mutator_name == "bad_sources_digest_hex":
        payload["fontsets"][1]["sources_digest"] = "abc123"
    elif mutator_name == "bad_packaged_sha256":
        payload["fontsets"][0]["packaged_sha256"] = "A" * 64
    elif mutator_name == "missing_builtin":
        payload["fontsets"] = [item for item in payload["fontsets"] if item["id"] != "plex"]
    elif mutator_name == "duplicate_id":
        payload["fontsets"].append(copy.deepcopy(payload["fontsets"][0]))
    elif mutator_name == "unknown_id":
        extra = copy.deepcopy(payload["fontsets"][0])
        extra["id"] = "custom-extra"
        extra["fontset"]["id"] = "custom-extra"
        payload["fontsets"].append(extra)
    elif mutator_name == "mismatched_fontset_id":
        payload["fontsets"][0]["fontset"]["id"] = "wrong-id"
    elif mutator_name == "bad_softschema":
        payload["fontsets"][0]["fontset"]["softschema"] = {"contract": "wrong:v0"}
    elif mutator_name == "bad_roles_shape":
        payload["fontsets"][0]["fontset"]["roles"] = "not-a-dict"
    elif mutator_name == "non_dict_payload":
        payload = ["not", "an", "object"]
    elif mutator_name == "non_list_fontsets":
        payload["fontsets"] = {"public": {}}

    rc = _SYNC.sync_from_export(payload, tmp_path / "dest")
    assert rc == 2
    assert expected_err in capsys.readouterr().err


def test_cli_export_error_handling_and_mutually_exclusive_flags(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    missing = tmp_path / "missing.json"
    assert _SYNC.main(["--from-export", str(missing), "--dest", str(tmp_path)]) == 2
    assert "failed to read export JSON" in capsys.readouterr().err

    broken = tmp_path / "broken.json"
    broken.write_text("{not valid json", encoding="utf-8")
    assert _SYNC.main(["--from-export", str(broken), "--dest", str(tmp_path)]) == 2
    assert "invalid export JSON" in capsys.readouterr().err

    assert _SYNC.main(["--from-export", str(broken), "--metabrowser", str(tmp_path)]) == 2
    assert "not both" in capsys.readouterr().err

    assert _SYNC.main(["--from-export", str(broken), "--self-check"]) == 2
    assert "cannot be combined" in capsys.readouterr().err


def test_crlf_and_cr_normalization_parity(tmp_path: Path) -> None:
    lf_text = (
        "softschema:\n"
        "  contract: metabrowser.fonts:Fontset/v1\n"
        "id: demo\n"
        "label: Demo\n"
        "delivery: system\n"
        "roles:\n"
        "  sans:\n"
        "    family: system-ui\n"
        '    fallback: "system-ui, sans-serif"\n'
        "    variable_weight: true\n"
        "    subsets: [latin]\n"
        "    overrides:\n"
        "      - family: Arimo\n"
        '        unicode_range: "U+0030-0039"\n'
    )
    crlf_text = lf_text.replace("\n", "\r\n")
    cr_text = lf_text.replace("\n", "\r")

    assert _SYNC._sha256_text(lf_text) == _SYNC._sha256_text(crlf_text)
    assert _SYNC._sha256_text(lf_text) == _SYNC._sha256_text(cr_text)

    parsed_lf = _SYNC.parse_fontset_yaml_subset(lf_text)
    parsed_crlf = _SYNC.parse_fontset_yaml_subset(crlf_text)
    parsed_cr = _SYNC.parse_fontset_yaml_subset(cr_text)
    assert parsed_lf == parsed_crlf == parsed_cr
    assert parsed_crlf["roles"]["sans"]["overrides"] == [
        {"family": "Arimo", "unicode_range": "U+0030-0039"}
    ]

    # Synced catalog files with CRLF endings on disk still pass `--self-check` and `--check`.
    payload = _build_export_payload()
    dest_dir = tmp_path / "crlf-dest"
    assert _SYNC.sync_from_export(payload, dest_dir) == 0
    public_path = dest_dir / "public.fontset.json"
    public_lf = public_path.read_text(encoding="utf-8")
    public_path.write_bytes(public_lf.replace("\n", "\r\n").encode("utf-8"))

    assert _SYNC.self_check_catalog(dest_dir) == []
    assert _SYNC.sync_from_export(payload, dest_dir, check_only=True) == 0
