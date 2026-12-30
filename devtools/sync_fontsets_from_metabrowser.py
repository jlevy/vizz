"""Sync curated MetaBrowser Fontset/v1 definitions into packaged vizz JSON files.

Pure Python standard library (zero third-party dependencies). Supports two
upstream sources:

1. ``--from-export <path-or-dash>``: reads the deterministic JSON contract
   emitted by ``metab font export --format json`` (file path or ``-`` for stdin).
   In MetaBrowser, ``schema_sha256`` is derived directly from the runtime
   ``Fontset`` SoftSchema compilation (matching ``x-softschema.schema_sha256``
   in ``schemas/fontset-v1.schema.yaml``), and each ``fontset`` object comes
   from Pydantic's ``fontset.model_dump(mode="json", exclude_none=True)``.
   Compared to the raw YAML files, Pydantic's export canonically materializes
   model defaults (e.g. ``faces: []``, ``overrides: []``, ``subsets: ["latin"]``,
   ``headings: {}``, float ``sizes.*``), omits explicit ``null`` keys (such as
   ``headings.*.weight: null``), and orders base ``FontsetSpec`` fields ahead
   of ``Fontset`` subclass fields; both representations parse into the exact
   same ``vizz.fonts.schema.Fontset`` model and ``sources_digest()``.
2. ``--metabrowser <dir>`` (default ``../metabrowser``): reads a sibling
   checkout's ``src/metabrowser/data/fontsets/builtin/*.fontset.yml`` and
   ``schemas/fontset-v1.schema.yaml`` directly.

Both modes write canonical ``*.fontset.json`` files plus ``catalog_meta.json``
under ``python/src/vizz/data/fontsets/`` (or ``--dest``) that pass
``--self-check`` and ``vizz.fonts.schema.parse_fontset_file()``.

Usage:
  python devtools/sync_fontsets_from_metabrowser.py [--metabrowser ../metabrowser]
  python devtools/sync_fontsets_from_metabrowser.py --from-export export.json
  metab font export --format json | python devtools/sync_fontsets_from_metabrowser.py --from-export -
  python devtools/sync_fontsets_from_metabrowser.py --check
  python devtools/sync_fontsets_from_metabrowser.py --from-export export.json --check
  python devtools/sync_fontsets_from_metabrowser.py --self-check
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path
from typing import Any, cast

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_METABROWSER_DIR = REPO_ROOT.parent / "metabrowser"
VIZZ_FONTSETS_DIR = REPO_ROOT / "python" / "src" / "vizz" / "data" / "fontsets"

BUILTIN_ORDER: tuple[str, ...] = (
    "kpress",
    "public",
    "hanken",
    "hyperlegible",
    "noto",
    "plex",
    "system",
)
DEFAULT_FONTSET_ID = "public"
CONTRACT_ID = "metabrowser.fonts:Fontset/v1"

_SCHEMA_SHA_RE = re.compile(r"^\s*schema_sha256:\s*([0-9a-f]{64})\s*$", re.MULTILINE)
_SHA256_HEX_RE = re.compile(r"^[0-9a-f]{64}$")
_INT_RE = re.compile(r"^-?[0-9]+$")
_FLOAT_RE = re.compile(r"^-?[0-9]+\.[0-9]+$")


def _normalize_newlines(text: str) -> str:
    """Normalize CRLF and CR line endings to LF (matching MetaBrowser's digest helper)."""
    return text.replace("\r\n", "\n").replace("\r", "\n")


def _strip_inline_comment(text: str) -> str:
    """Strip an unquoted trailing `# comment` from a single YAML line."""
    in_single = False
    in_double = False
    escaped = False
    for idx, ch in enumerate(text):
        if escaped:
            escaped = False
            continue
        if in_double and ch == "\\":
            escaped = True
            continue
        if ch == '"' and not in_single:
            in_double = not in_double
            continue
        if ch == "'" and not in_double:
            in_single = not in_single
            continue
        if ch == "#" and not in_single and not in_double and (idx == 0 or text[idx - 1].isspace()):
            return text[:idx].rstrip()
    return text.rstrip()


def _split_flow_items(body: str) -> list[str]:
    """Split a YAML flow sequence/mapping interior by top-level commas."""
    items: list[str] = []
    buf: list[str] = []
    in_single = False
    in_double = False
    escaped = False
    depth = 0
    for ch in body:
        if escaped:
            buf.append(ch)
            escaped = False
            continue
        if in_double and ch == "\\":
            buf.append(ch)
            escaped = True
            continue
        if ch == '"' and not in_single:
            in_double = not in_double
            buf.append(ch)
            continue
        if ch == "'" and not in_double:
            in_single = not in_single
            buf.append(ch)
            continue
        if not in_single and not in_double:
            if ch in "[{":
                depth += 1
            elif ch in "]}":
                depth -= 1
            elif ch == "," and depth == 0:
                items.append("".join(buf).strip())
                buf = []
                continue
        buf.append(ch)
    tail = "".join(buf).strip()
    if tail:
        items.append(tail)
    return items


def _find_mapping_colon(text: str) -> int:
    """Find the first unquoted YAML key:value separator colon in *text*, or -1."""
    in_single = False
    in_double = False
    escaped = False
    for idx, ch in enumerate(text):
        if escaped:
            escaped = False
            continue
        if in_double and ch == "\\":
            escaped = True
            continue
        if ch == '"' and not in_single:
            in_double = not in_double
            continue
        if ch == "'" and not in_double:
            in_single = not in_single
            continue
        if (
            ch == ":"
            and not in_single
            and not in_double
            and (idx + 1 == len(text) or text[idx + 1].isspace())
        ):
            return idx
    return -1


def _parse_scalar(raw: str) -> Any:
    """Parse a YAML scalar or simple inline flow sequence/mapping."""
    s = raw.strip()
    if not s or s in ("null", "~"):
        return None
    if s == "true":
        return True
    if s == "false":
        return False
    if s.startswith('"') and s.endswith('"') and len(s) >= 2:
        return json.loads(s)
    if s.startswith("'") and s.endswith("'") and len(s) >= 2:
        return s[1:-1].replace("''", "'")
    if s.startswith("[") and s.endswith("]"):
        inner = s[1:-1].strip()
        return [] if not inner else [_parse_scalar(part) for part in _split_flow_items(inner)]
    if s.startswith("{") and s.endswith("}"):
        inner = s[1:-1].strip()
        out: dict[str, Any] = {}
        if not inner:
            return out
        for entry in _split_flow_items(inner):
            cidx = _find_mapping_colon(entry)
            if cidx < 0:
                raise ValueError(f"Invalid flow mapping entry: {entry!r}")
            k = str(_parse_scalar(entry[:cidx]))
            v = _parse_scalar(entry[cidx + 1 :])
            out[k] = v
        return out
    if _INT_RE.fullmatch(s):
        return int(s)
    if _FLOAT_RE.fullmatch(s):
        return float(s)
    return s


def parse_fontset_yaml_subset(text: str) -> dict[str, Any]:
    """Parse MetaBrowser's curated `.fontset.yml` documents without third-party YAML deps."""
    normalized = _normalize_newlines(text)
    try:
        import yaml  # type: ignore[import-not-found]
    except ImportError:
        yaml = None
    if yaml is not None:
        loaded = yaml.safe_load(normalized)
        if not isinstance(loaded, dict):
            raise ValueError("Expected top-level YAML mapping")
        return cast(dict[str, Any], loaded)

    lines: list[tuple[int, str]] = []
    for raw_line in normalized.split("\n"):
        cleaned = _strip_inline_comment(raw_line)
        if not cleaned.strip():
            continue
        indent = len(cleaned) - len(cleaned.lstrip(" "))
        lines.append((indent, cleaned.lstrip(" ")))

    def parse_block(idx: int, min_indent: int) -> tuple[Any, int]:
        if idx >= len(lines):
            return {}, idx
        first_indent, first_content = lines[idx]
        if first_indent < min_indent:
            return {}, idx

        if first_content.startswith("- ") or first_content == "-":
            seq: list[Any] = []
            while idx < len(lines):
                cur_indent, cur_content = lines[idx]
                if cur_indent < first_indent:
                    break
                if cur_indent != first_indent or not (
                    cur_content.startswith("- ") or cur_content == "-"
                ):
                    break
                rest = cur_content[2:].strip() if cur_content.startswith("- ") else ""
                idx += 1
                if not rest:
                    child, idx = parse_block(idx, first_indent + 1)
                    seq.append(child)
                    continue
                cidx = _find_mapping_colon(rest)
                if cidx > 0:
                    item_map: dict[str, Any] = {}
                    key = str(_parse_scalar(rest[:cidx]))
                    val_str = rest[cidx + 1 :].strip()
                    if val_str:
                        item_map[key] = _parse_scalar(val_str)
                    else:
                        child, idx = parse_block(idx, first_indent + 2)
                        item_map[key] = child
                    while idx < len(lines) and lines[idx][0] > first_indent:
                        sub_indent, sub_content = lines[idx]
                        scidx = _find_mapping_colon(sub_content)
                        if scidx <= 0:
                            raise ValueError(f"Expected mapping key in list item: {sub_content!r}")
                        skey = str(_parse_scalar(sub_content[:scidx]))
                        sval_str = sub_content[scidx + 1 :].strip()
                        idx += 1
                        if sval_str:
                            item_map[skey] = _parse_scalar(sval_str)
                        else:
                            schild, idx = parse_block(idx, sub_indent + 1)
                            item_map[skey] = schild
                    seq.append(item_map)
                else:
                    seq.append(_parse_scalar(rest))
            return seq, idx

        mapping: dict[str, Any] = {}
        while idx < len(lines):
            cur_indent, cur_content = lines[idx]
            if cur_indent < first_indent:
                break
            if cur_indent != first_indent:
                raise ValueError(f"Unexpected indentation at {cur_content!r}")
            cidx = _find_mapping_colon(cur_content)
            if cidx <= 0:
                raise ValueError(f"Expected key:value mapping line, got {cur_content!r}")
            key = str(_parse_scalar(cur_content[:cidx]))
            val_str = cur_content[cidx + 1 :].strip()
            idx += 1
            if val_str:
                mapping[key] = _parse_scalar(val_str)
            else:
                child, idx = parse_block(idx, cur_indent + 1)
                mapping[key] = child
        return mapping, idx

    parsed, _ = parse_block(0, 0)
    if not isinstance(parsed, dict):
        raise ValueError("Expected top-level YAML mapping")
    return cast(dict[str, Any], parsed)


def compute_sources_digest(doc: dict[str, Any]) -> str:
    """Compute the canonical SHA-256 `sources_digest` matching MetaBrowser's FontsetSpec."""
    roles_raw = doc.get("roles")
    if not isinstance(roles_raw, dict):
        raise ValueError("fontset.roles must be a mapping")
    roles = cast(dict[str, Any], roles_raw)
    payload: dict[str, Any] = {}
    for role_name in ("sans", "serif", "mono"):
        role_raw = roles.get(role_name)
        if not isinstance(role_raw, dict):
            raise ValueError(f"fontset.roles.{role_name} must be a mapping")
        role = cast(dict[str, Any], role_raw)
        google_css = role.get("google_css")
        subsets_raw = role.get("subsets", ["latin"])
        if not isinstance(subsets_raw, list):
            raise ValueError(f"fontset.roles.{role_name}.subsets must be a list")
        subsets = list(cast(list[Any], subsets_raw))
        faces_raw = role.get("faces", [])
        if not isinstance(faces_raw, list):
            raise ValueError(f"fontset.roles.{role_name}.faces must be a list")
        faces_payload: list[dict[str, Any]] = []
        for face_raw in cast(list[Any], faces_raw):
            if not isinstance(face_raw, dict) or "url" not in face_raw:
                raise ValueError(
                    f"fontset.roles.{role_name}.faces entries must be mappings with 'url'"
                )
            face = cast(dict[str, Any], face_raw)
            faces_payload.append(
                {
                    "url": face["url"],
                    "weight": str(face.get("weight", "400")),
                    "style": face.get("style", "normal"),
                    "unicode_range": face.get("unicode_range"),
                }
            )
        role_payload: dict[str, Any] = {
            "google_css": google_css,
            "subsets": subsets if google_css is not None else [],
            "faces": faces_payload,
        }
        overrides_raw = role.get("overrides", [])
        if not isinstance(overrides_raw, list):
            raise ValueError(f"fontset.roles.{role_name}.overrides must be a list")
        if overrides_raw:
            ov_payload: list[dict[str, Any]] = []
            for ov_raw in cast(list[Any], overrides_raw):
                if not isinstance(ov_raw, dict) or "unicode_range" not in ov_raw:
                    raise ValueError(
                        f"fontset.roles.{role_name}.overrides entries must be mappings "
                        "with 'unicode_range'"
                    )
                ov = cast(dict[str, Any], ov_raw)
                ov_google_css = ov.get("google_css")
                ov_subsets_raw = ov.get("subsets", ["latin"])
                if not isinstance(ov_subsets_raw, list):
                    raise ValueError(
                        f"fontset.roles.{role_name}.overrides[].subsets must be a list"
                    )
                ov_faces_raw = ov.get("faces", [])
                if not isinstance(ov_faces_raw, list):
                    raise ValueError(f"fontset.roles.{role_name}.overrides[].faces must be a list")
                ov_faces_payload: list[dict[str, Any]] = []
                for face_raw in cast(list[Any], ov_faces_raw):
                    if not isinstance(face_raw, dict) or "url" not in face_raw:
                        raise ValueError(
                            f"fontset.roles.{role_name}.overrides[].faces entries must be "
                            "mappings with 'url'"
                        )
                    face = cast(dict[str, Any], face_raw)
                    ov_faces_payload.append(
                        {
                            "url": face["url"],
                            "weight": str(face.get("weight", "400")),
                            "style": face.get("style", "normal"),
                            "unicode_range": face.get("unicode_range"),
                        }
                    )
                ov_payload.append(
                    {
                        "unicode_range": ov["unicode_range"],
                        "google_css": ov_google_css,
                        "subsets": (
                            list(cast(list[Any], ov_subsets_raw))
                            if ov_google_css is not None
                            else []
                        ),
                        "faces": ov_faces_payload,
                    }
                )
            role_payload["overrides"] = ov_payload
        payload[role_name] = role_payload
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(canonical).hexdigest()


def _format_json(obj: Any) -> str:
    return json.dumps(obj, indent=2, ensure_ascii=False) + "\n"


def _sha256_text(text: str) -> str:
    return hashlib.sha256(_normalize_newlines(text).encode("utf-8")).hexdigest()


def _extract_schema_sha256(schema_path: Path) -> str:
    content = _normalize_newlines(schema_path.read_text(encoding="utf-8"))
    match = _SCHEMA_SHA_RE.search(content)
    if match is None:
        raise ValueError(f"Could not find x-softschema.schema_sha256 in {schema_path}")
    return match.group(1)


def self_check_catalog(dest_dir: Path = VIZZ_FONTSETS_DIR) -> list[str]:
    """Verify packaged JSON files match `catalog_meta.json` digests (offline CI-safe check)."""
    errors: list[str] = []
    meta_path = dest_dir / "catalog_meta.json"
    if not meta_path.is_file():
        return [f"Missing {meta_path}"]
    try:
        meta_raw: Any = json.loads(meta_path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        return [f"Invalid {meta_path}: {exc}"]
    if not isinstance(meta_raw, dict):
        return [f"Invalid {meta_path}: expected JSON object"]
    meta = cast(dict[str, Any], meta_raw)
    if meta.get("contract") != CONTRACT_ID:
        errors.append(
            f"catalog_meta.json: contract mismatch ({meta.get('contract')!r} != {CONTRACT_ID!r})"
        )
    if meta.get("default_fontset_id") != DEFAULT_FONTSET_ID:
        errors.append(
            f"catalog_meta.json: default_fontset_id mismatch "
            f"({meta.get('default_fontset_id')!r} != {DEFAULT_FONTSET_ID!r})"
        )
    if meta.get("builtin_order") != list(BUILTIN_ORDER):
        errors.append(
            f"catalog_meta.json: builtin_order mismatch "
            f"({meta.get('builtin_order')!r} != {list(BUILTIN_ORDER)!r})"
        )
    upstream_sha = meta.get("upstream_schema_sha256")
    if not isinstance(upstream_sha, str) or _SHA256_HEX_RE.fullmatch(upstream_sha) is None:
        errors.append(f"catalog_meta.json: invalid upstream_schema_sha256 ({upstream_sha!r})")
    files_raw = meta.get("files")
    if not isinstance(files_raw, dict):
        errors.append("catalog_meta.json: 'files' must be a mapping")
        return errors
    files_meta = cast(dict[str, Any], files_raw)
    for fid in BUILTIN_ORDER:
        fname = f"{fid}.fontset.json"
        fpath = dest_dir / fname
        if not fpath.is_file():
            errors.append(f"Missing packaged fontset: {fname}")
            continue
        raw = fpath.read_text(encoding="utf-8")
        try:
            doc_raw: Any = json.loads(raw)
        except json.JSONDecodeError as exc:
            errors.append(f"{fname}: invalid JSON ({exc})")
            continue
        if not isinstance(doc_raw, dict):
            errors.append(f"{fname}: expected JSON object")
            continue
        doc = cast(dict[str, Any], doc_raw)
        if doc.get("id") != fid:
            errors.append(f"{fname}: declares id={doc.get('id')!r}, expected {fid!r}")
        expected_raw = files_meta.get(fname)
        if not isinstance(expected_raw, dict):
            errors.append(f"Missing catalog_meta.json entry for {fname}")
            continue
        expected = cast(dict[str, Any], expected_raw)
        actual_sha = _sha256_text(raw)
        if actual_sha != expected.get("sha256"):
            errors.append(f"{fname}: sha256 mismatch ({actual_sha} != {expected.get('sha256')})")
        try:
            actual_digest = compute_sources_digest(doc)
        except ValueError as exc:
            errors.append(f"{fname}: invalid fontset structure ({exc})")
            continue
        if actual_digest != expected.get("sources_digest"):
            errors.append(
                f"{fname}: sources_digest mismatch "
                f"({actual_digest} != {expected.get('sources_digest')})"
            )
    return errors


def _apply_or_check_outputs(
    expected_outputs: dict[str, str],
    dest_dir: Path,
    schema_sha256: str,
    *,
    check_only: bool,
    source_label: str,
) -> int:
    if check_only:
        drifts: list[str] = []
        for fname, expected in expected_outputs.items():
            target = dest_dir / fname
            if not target.is_file():
                drifts.append(f"missing {fname}")
            elif _normalize_newlines(target.read_text(encoding="utf-8")) != expected:
                drifts.append(f"drifted {fname}")
        if drifts:
            print(
                f"Fontset catalog drift detected against {source_label}:\n  - "
                + "\n  - ".join(drifts),
                file=sys.stderr,
            )
            return 1
        print(
            f"Fontset catalog in sync with {source_label} ({len(BUILTIN_ORDER)} fontsets, "
            f"schema {schema_sha256[:12]})."
        )
        return 0

    dest_dir.mkdir(parents=True, exist_ok=True)
    for fname, content in expected_outputs.items():
        (dest_dir / fname).write_text(content, encoding="utf-8", newline="\n")
    print(
        f"Synced {len(BUILTIN_ORDER)} fontsets from {source_label} to {dest_dir} "
        f"(schema {schema_sha256[:12]})."
    )
    return 0


def sync_from_export(
    export_payload: Any,
    dest_dir: Path = VIZZ_FONTSETS_DIR,
    *,
    check_only: bool = False,
) -> int:
    """Sync or check packaged vizz fontset JSONs against `metab font export --format json`."""
    if not isinstance(export_payload, dict):
        print("error: export payload must be a JSON object", file=sys.stderr)
        return 2
    payload = cast(dict[str, Any], export_payload)

    contract = payload.get("contract")
    if not isinstance(contract, str) or contract != CONTRACT_ID:
        print(
            f"error: export contract mismatch: got {contract!r}, expected {CONTRACT_ID!r}",
            file=sys.stderr,
        )
        return 2

    default_id = payload.get("default")
    if not isinstance(default_id, str) or default_id != DEFAULT_FONTSET_ID:
        print(
            f"error: export default mismatch: got {default_id!r}, expected {DEFAULT_FONTSET_ID!r}",
            file=sys.stderr,
        )
        return 2

    schema_sha256 = payload.get("schema_sha256")
    if not isinstance(schema_sha256, str) or _SHA256_HEX_RE.fullmatch(schema_sha256) is None:
        print(
            f"error: export schema_sha256 must be a 64-char lowercase hex SHA-256, "
            f"got {schema_sha256!r}",
            file=sys.stderr,
        )
        return 2

    builtin_order_raw = payload.get("builtin_order")
    if (
        not isinstance(builtin_order_raw, list)
        or not all(isinstance(item, str) for item in cast(list[Any], builtin_order_raw))
        or cast(list[str], builtin_order_raw) != list(BUILTIN_ORDER)
    ):
        print(
            f"error: export builtin_order mismatch: got {builtin_order_raw!r}, "
            f"expected {list(BUILTIN_ORDER)!r}",
            file=sys.stderr,
        )
        return 2

    fontsets_raw = payload.get("fontsets")
    if not isinstance(fontsets_raw, list):
        print("error: export 'fontsets' must be a list", file=sys.stderr)
        return 2

    expected_ids = frozenset(BUILTIN_ORDER)
    items_by_id: dict[str, tuple[dict[str, Any], str]] = {}
    for idx, item_raw in enumerate(cast(list[Any], fontsets_raw)):
        if not isinstance(item_raw, dict):
            print(f"error: export fontsets[{idx}] must be an object", file=sys.stderr)
            return 2
        item = cast(dict[str, Any], item_raw)
        fid = item.get("id")
        if not isinstance(fid, str) or not fid:
            print(f"error: export fontsets[{idx}].id must be a non-empty string", file=sys.stderr)
            return 2
        if fid in items_by_id:
            print(f"error: export contains duplicate fontset id {fid!r}", file=sys.stderr)
            return 2
        if fid not in expected_ids:
            print(f"error: export contains unknown fontset id {fid!r}", file=sys.stderr)
            return 2

        declared_digest = item.get("sources_digest")
        if (
            not isinstance(declared_digest, str)
            or _SHA256_HEX_RE.fullmatch(declared_digest) is None
        ):
            print(
                f"error: export fontset {fid!r} has invalid sources_digest {declared_digest!r}",
                file=sys.stderr,
            )
            return 2

        packaged_sha = item.get("packaged_sha256")
        if not isinstance(packaged_sha, str) or _SHA256_HEX_RE.fullmatch(packaged_sha) is None:
            print(
                f"error: export fontset {fid!r} has invalid packaged_sha256 {packaged_sha!r}",
                file=sys.stderr,
            )
            return 2

        fontset_raw = item.get("fontset")
        if not isinstance(fontset_raw, dict):
            print(
                f"error: export fontset {fid!r} must include a 'fontset' object",
                file=sys.stderr,
            )
            return 2
        fontset_doc = cast(dict[str, Any], fontset_raw)
        if fontset_doc.get("id") != fid:
            print(
                f"error: export fontset {fid!r} body declares id={fontset_doc.get('id')!r}",
                file=sys.stderr,
            )
            return 2
        softschema_raw = fontset_doc.get("softschema")
        if softschema_raw is not None and (
            not isinstance(softschema_raw, dict)
            or cast(dict[str, Any], softschema_raw).get("contract") != CONTRACT_ID
        ):
            print(
                f"error: export fontset {fid!r} declares incompatible softschema header "
                f"{softschema_raw!r}",
                file=sys.stderr,
            )
            return 2

        try:
            computed_digest = compute_sources_digest(fontset_doc)
        except ValueError as exc:
            print(
                f"error: export fontset {fid!r} has invalid roles structure: {exc}",
                file=sys.stderr,
            )
            return 2
        if computed_digest != declared_digest:
            print(
                f"error: export fontset {fid!r} sources_digest mismatch "
                f"(computed {computed_digest} != declared {declared_digest})",
                file=sys.stderr,
            )
            return 2
        items_by_id[fid] = (fontset_doc, computed_digest)

    missing = [fid for fid in BUILTIN_ORDER if fid not in items_by_id]
    if missing:
        print(
            f"error: export is missing built-in fontset(s): {', '.join(missing)}",
            file=sys.stderr,
        )
        return 2

    expected_outputs: dict[str, str] = {}
    files_meta: dict[str, dict[str, str]] = {}
    for fid in BUILTIN_ORDER:
        fontset_doc, computed_digest = items_by_id[fid]
        fname = f"{fid}.fontset.json"
        rendered = _format_json(fontset_doc)
        expected_outputs[fname] = rendered
        files_meta[fname] = {
            "sha256": _sha256_text(rendered),
            "sources_digest": computed_digest,
        }

    meta_doc = {
        "contract": CONTRACT_ID,
        "default_fontset_id": DEFAULT_FONTSET_ID,
        "builtin_order": list(BUILTIN_ORDER),
        "upstream_schema_sha256": schema_sha256,
        "files": files_meta,
    }
    expected_outputs["catalog_meta.json"] = _format_json(meta_doc)

    return _apply_or_check_outputs(
        expected_outputs,
        dest_dir,
        schema_sha256,
        check_only=check_only,
        source_label="MetaBrowser export",
    )


def sync_from_metabrowser(
    metabrowser_dir: Path,
    dest_dir: Path = VIZZ_FONTSETS_DIR,
    *,
    check_only: bool = False,
) -> int:
    """Sync or check packaged vizz fontset JSONs against sibling MetaBrowser YAML sources."""
    builtin_dir = metabrowser_dir / "src" / "metabrowser" / "data" / "fontsets" / "builtin"
    schema_path = (
        metabrowser_dir
        / "src"
        / "metabrowser"
        / "data"
        / "fontsets"
        / "schemas"
        / "fontset-v1.schema.yaml"
    )
    if not builtin_dir.is_dir() or not schema_path.is_file():
        print(
            f"error: MetaBrowser fontset sources not found under {metabrowser_dir}",
            file=sys.stderr,
        )
        return 2

    schema_sha256 = _extract_schema_sha256(schema_path)
    expected_outputs: dict[str, str] = {}
    files_meta: dict[str, dict[str, str]] = {}

    for fid in BUILTIN_ORDER:
        yml_path = builtin_dir / f"{fid}.fontset.yml"
        if not yml_path.is_file():
            print(f"error: missing upstream built-in {yml_path}", file=sys.stderr)
            return 2
        doc = parse_fontset_yaml_subset(yml_path.read_text(encoding="utf-8"))
        if doc.get("id") != fid:
            print(
                f"error: {yml_path} declares id={doc.get('id')!r}, expected {fid!r}",
                file=sys.stderr,
            )
            return 2
        fname = f"{fid}.fontset.json"
        rendered = _format_json(doc)
        expected_outputs[fname] = rendered
        files_meta[fname] = {
            "sha256": _sha256_text(rendered),
            "sources_digest": compute_sources_digest(doc),
        }

    meta_doc = {
        "contract": CONTRACT_ID,
        "default_fontset_id": DEFAULT_FONTSET_ID,
        "builtin_order": list(BUILTIN_ORDER),
        "upstream_schema_sha256": schema_sha256,
        "files": files_meta,
    }
    expected_outputs["catalog_meta.json"] = _format_json(meta_doc)

    return _apply_or_check_outputs(
        expected_outputs,
        dest_dir,
        schema_sha256,
        check_only=check_only,
        source_label="MetaBrowser",
    )


def _load_export_payload(source: str) -> tuple[Any, str | None]:
    label = "stdin" if source == "-" else source
    try:
        raw_text = sys.stdin.read() if source == "-" else Path(source).read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError) as exc:
        return None, f"failed to read export JSON from {label}: {exc}"
    try:
        return json.loads(raw_text), None
    except json.JSONDecodeError as exc:
        return None, f"invalid export JSON from {label}: {exc}"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Sync or check packaged vizz Fontset/v1 JSON definitions against MetaBrowser."
    )
    parser.add_argument(
        "--metabrowser",
        type=Path,
        default=None,
        help="Path to sibling metabrowser checkout (defaults to ../metabrowser).",
    )
    parser.add_argument(
        "--from-export",
        type=str,
        default=None,
        metavar="PATH_OR_DASH",
        help="Path to JSON emitted by 'metab font export --format json', or '-' to read stdin.",
    )
    parser.add_argument(
        "--dest",
        type=Path,
        default=VIZZ_FONTSETS_DIR,
        help="Destination directory for packaged *.fontset.json files.",
    )
    parser.add_argument(
        "--check",
        action="store_true",
        help="Verify packaged files match upstream source without writing.",
    )
    parser.add_argument(
        "--self-check",
        action="store_true",
        help="Verify packaged files match catalog_meta.json offline (no MetaBrowser checkout needed).",
    )
    args = parser.parse_args(argv)

    if args.self_check:
        if args.from_export is not None:
            print(
                "error: --self-check cannot be combined with --from-export",
                file=sys.stderr,
            )
            return 2
        errors = self_check_catalog(args.dest)
        if errors:
            for err in errors:
                print(f"error: {err}", file=sys.stderr)
            return 1
        print(f"Packaged fontset catalog OK ({len(BUILTIN_ORDER)} fontsets).")
        return 0

    if args.from_export is not None:
        if args.metabrowser is not None:
            print(
                "error: specify either --from-export or --metabrowser, not both",
                file=sys.stderr,
            )
            return 2
        payload, load_error = _load_export_payload(args.from_export)
        if load_error is not None:
            print(f"error: {load_error}", file=sys.stderr)
            return 2
        return sync_from_export(payload, args.dest, check_only=args.check)

    metabrowser_dir = args.metabrowser if args.metabrowser is not None else DEFAULT_METABROWSER_DIR
    return sync_from_metabrowser(metabrowser_dir, args.dest, check_only=args.check)


if __name__ == "__main__":
    raise SystemExit(main())
