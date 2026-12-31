"""Sync curated MetaBrowser Fontset/v1 YAML definitions into packaged vizz JSON files.

Pure Python standard library (zero third-party dependencies). Reads
``<metabrowser>/src/metabrowser/data/fontsets/builtin/*.fontset.yml`` and
``schemas/fontset-v1.schema.yaml`` and writes canonical JSON files plus
``catalog_meta.json`` under ``python/src/vizz/data/fontsets/``.

Usage:
  python devtools/sync_fontsets_from_metabrowser.py [--metabrowser ../metabrowser]
  python devtools/sync_fontsets_from_metabrowser.py --check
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
_INT_RE = re.compile(r"^-?[0-9]+$")
_FLOAT_RE = re.compile(r"^-?[0-9]+\.[0-9]+$")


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
    try:
        import yaml  # type: ignore[import-not-found]
    except ImportError:
        yaml = None
    if yaml is not None:
        loaded = yaml.safe_load(text)
        if not isinstance(loaded, dict):
            raise ValueError("Expected top-level YAML mapping")
        return cast(dict[str, Any], loaded)

    lines: list[tuple[int, str]] = []
    for raw_line in text.splitlines():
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
    roles = cast(dict[str, Any], doc["roles"])
    payload: dict[str, Any] = {}
    for role_name in ("sans", "serif", "mono"):
        role = cast(dict[str, Any], roles[role_name])
        google_css = role.get("google_css")
        subsets = list(cast(list[Any], role.get("subsets", ["latin"])))
        faces = cast(list[dict[str, Any]], role.get("faces", []))
        role_payload: dict[str, Any] = {
            "google_css": google_css,
            "subsets": subsets if google_css is not None else [],
            "faces": [
                {
                    "url": face["url"],
                    "weight": str(face.get("weight", "400")),
                    "style": face.get("style", "normal"),
                    "unicode_range": face.get("unicode_range"),
                }
                for face in faces
            ],
        }
        overrides = cast(list[dict[str, Any]], role.get("overrides", []))
        if overrides:
            role_payload["overrides"] = [
                {
                    "unicode_range": ov["unicode_range"],
                    "google_css": ov.get("google_css"),
                    "subsets": (
                        list(cast(list[Any], ov.get("subsets", ["latin"])))
                        if ov.get("google_css") is not None
                        else []
                    ),
                    "faces": [
                        {
                            "url": face["url"],
                            "weight": str(face.get("weight", "400")),
                            "style": face.get("style", "normal"),
                            "unicode_range": face.get("unicode_range"),
                        }
                        for face in cast(list[dict[str, Any]], ov.get("faces", []))
                    ],
                }
                for ov in overrides
            ]
        payload[role_name] = role_payload
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(canonical).hexdigest()


def _format_json(obj: Any) -> str:
    return json.dumps(obj, indent=2, ensure_ascii=False) + "\n"


def _sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _extract_schema_sha256(schema_path: Path) -> str:
    match = _SCHEMA_SHA_RE.search(schema_path.read_text(encoding="utf-8"))
    if match is None:
        raise ValueError(f"Could not find x-softschema.schema_sha256 in {schema_path}")
    return match.group(1)


def self_check_catalog(dest_dir: Path = VIZZ_FONTSETS_DIR) -> list[str]:
    """Verify packaged JSON files match `catalog_meta.json` digests (offline CI-safe check)."""
    errors: list[str] = []
    meta_path = dest_dir / "catalog_meta.json"
    if not meta_path.is_file():
        return [f"Missing {meta_path}"]
    meta = cast(dict[str, Any], json.loads(meta_path.read_text(encoding="utf-8")))
    files_meta = cast(dict[str, dict[str, str]], meta.get("files", {}))
    for fid in BUILTIN_ORDER:
        fname = f"{fid}.fontset.json"
        fpath = dest_dir / fname
        if not fpath.is_file():
            errors.append(f"Missing packaged fontset: {fname}")
            continue
        raw = fpath.read_text(encoding="utf-8")
        doc = cast(dict[str, Any], json.loads(raw))
        expected = files_meta.get(fname)
        if not expected:
            errors.append(f"Missing catalog_meta.json entry for {fname}")
            continue
        actual_sha = _sha256_text(raw)
        if actual_sha != expected.get("sha256"):
            errors.append(f"{fname}: sha256 mismatch ({actual_sha} != {expected.get('sha256')})")
        actual_digest = compute_sources_digest(doc)
        if actual_digest != expected.get("sources_digest"):
            errors.append(
                f"{fname}: sources_digest mismatch "
                f"({actual_digest} != {expected.get('sources_digest')})"
            )
    return errors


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

    if check_only:
        drifts: list[str] = []
        for fname, expected in expected_outputs.items():
            target = dest_dir / fname
            if not target.is_file():
                drifts.append(f"missing {fname}")
            elif target.read_text(encoding="utf-8") != expected:
                drifts.append(f"drifted {fname}")
        if drifts:
            print(
                "Fontset catalog drift detected against MetaBrowser:\n  - " + "\n  - ".join(drifts),
                file=sys.stderr,
            )
            return 1
        print(
            f"Fontset catalog in sync with MetaBrowser ({len(BUILTIN_ORDER)} fontsets, "
            f"schema {schema_sha256[:12]})."
        )
        return 0

    dest_dir.mkdir(parents=True, exist_ok=True)
    for fname, content in expected_outputs.items():
        (dest_dir / fname).write_text(content, encoding="utf-8")
    print(
        f"Synced {len(BUILTIN_ORDER)} MetaBrowser fontsets to {dest_dir} "
        f"(schema {schema_sha256[:12]})."
    )
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Sync or check packaged vizz Fontset/v1 JSON definitions against MetaBrowser."
    )
    parser.add_argument(
        "--metabrowser",
        type=Path,
        default=DEFAULT_METABROWSER_DIR,
        help="Path to sibling metabrowser checkout (defaults to ../metabrowser).",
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
        help="Verify packaged files match sibling MetaBrowser without writing.",
    )
    parser.add_argument(
        "--self-check",
        action="store_true",
        help="Verify packaged files match catalog_meta.json offline (no MetaBrowser checkout needed).",
    )
    args = parser.parse_args(argv)

    if args.self_check:
        errors = self_check_catalog(args.dest)
        if errors:
            for err in errors:
                print(f"error: {err}", file=sys.stderr)
            return 1
        print(f"Packaged fontset catalog OK ({len(BUILTIN_ORDER)} fontsets).")
        return 0

    return sync_from_metabrowser(args.metabrowser, args.dest, check_only=args.check)


if __name__ == "__main__":
    raise SystemExit(main())
