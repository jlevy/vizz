"""Zero-dependency stdlib models and validators for `metabrowser.fonts:Fontset/v1`.

Supports `.fontset.json` natively (and `.fontset.yml` / `.yaml` when PyYAML is
installed, plus a strict stdlib reader for MetaBrowser's `fonts/manifests/<id>.yml`
so `vizz` can reuse MetaBrowser's local font cache read-only with zero extra runtime
dependencies).
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import stat
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Final, Literal, cast
from urllib.parse import urlparse

FONTSET_CONTRACT_ID: Final = "metabrowser.fonts:Fontset/v1"
DEFAULT_FONTSET_ID: Final = "public"
BUILTIN_FONTSET_IDS: Final[tuple[str, ...]] = (
    "kpress",
    "public",
    "hanken",
    "hyperlegible",
    "noto",
    "plex",
    "system",
)

FONTSET_MAX_BYTES: Final = 64 * 1024
MANIFEST_MAX_BYTES: Final = 256 * 1024
FONTSET_DATA_DIR: Final = Path(__file__).resolve().parents[1] / "data" / "fontsets"

ALLOWED_FONT_HOSTS: Final[frozenset[str]] = frozenset(
    {
        "fonts.googleapis.com",
        "fonts.gstatic.com",
        "cdn.jsdelivr.net",
    }
)
GOOGLE_CSS_HOSTS: Final[frozenset[str]] = frozenset({"fonts.googleapis.com"})
LOOPBACK_HOSTS: Final[frozenset[str]] = frozenset({"127.0.0.1", "localhost", "::1"})

FONTSET_ID_RE: Final = re.compile(r"^[a-z0-9][a-z0-9-]{0,31}$")
FONT_WEIGHT_RANGE_RE: Final = re.compile(
    r"^(?:[1-9][0-9]{0,2}|1000)(?: (?:[1-9][0-9]{0,2}|1000))?$"
)
OPENTYPE_FEATURE_SETTINGS_RE: Final = re.compile(
    r'^"[A-Za-z0-9 ]{4}" [0-9]+(?:, ?"[A-Za-z0-9 ]{4}" [0-9]+)*$'
)
FONT_STRETCH_RE: Final = re.compile(r"^(?:[5-9][0-9]|1[0-9]{2}|200)%$")
FONT_SIZE_ADJUST_RE: Final = re.compile(r"^(?:[5-9][0-9]|1[0-9]{2}|200)(?:\.[0-9]{1,2})?%$")
RESOLVED_STRETCH_RE: Final = re.compile(
    r"^(?:normal|ultra-condensed|extra-condensed|condensed|semi-condensed|"
    r"semi-expanded|expanded|extra-expanded|ultra-expanded|"
    r"(?:[5-9][0-9]|1[0-9]{2}|200)%(?: (?:[5-9][0-9]|1[0-9]{2}|200)%)?)$"
)
LETTER_SPACING_RE: Final = re.compile(r"^(?:normal|-?(?:0|[0-9]+(?:\.[0-9]+)?)(?:em|px))$")
SUBSET_NAME_RE: Final = re.compile(r"^[a-z0-9][a-z0-9-]{0,31}$")
UNICODE_RANGE_RE: Final = re.compile(
    r"^U\+[0-9A-Fa-f?]{1,6}(?:-[0-9A-Fa-f]{1,6})?"
    r"(?:,[ \t]*U\+[0-9A-Fa-f?]{1,6}(?:-[0-9A-Fa-f]{1,6})?)*$"
)
UNICODE_RANGE_MAX_CHARS: Final = 4096
SHA256_HEX_RE: Final = re.compile(r"^[0-9a-f]{64}$")
_SAFE_FAMILY_RE: Final = re.compile(r"^[A-Za-z0-9 _'\",.-]{1,256}$")
_RFC3339_UTC_RE: Final = re.compile(
    r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{3})?Z$"
)

FontRoleName = Literal["sans", "serif", "mono"]
FontDelivery = Literal["system", "cached"]
FontStyleName = Literal["normal", "italic"]
HeadingLevelName = Literal["h1", "h2", "h3", "h4", "h5", "h6"]
HeadingFace = Literal["prose", "sans"]
HeadingStyle = Literal["auto", "normal", "italic"]
HeadingCaps = Literal["normal", "small-caps", "all-small-caps", "uppercase"]
NumeralsMode = Literal["tabular", "proportional"]


def is_allowed_font_url(
    url: str,
    *,
    allowed_hosts: frozenset[str] = ALLOWED_FONT_HOSTS,
    allow_loopback: bool = False,
) -> bool:
    """Return True when *url* targets an allowlisted font host over HTTPS (or loopback in tests)."""
    if not url or any(ord(ch) <= 0x20 or ord(ch) == 0x7F or ch == "\\" for ch in url):
        return False
    try:
        parsed = urlparse(url)
        port = parsed.port
    except ValueError:
        return False
    host = (parsed.hostname or "").lower()
    if not host or parsed.username is not None or parsed.password is not None:
        return False
    if allow_loopback and host in LOOPBACK_HOSTS:
        return parsed.scheme in {"http", "https"} and (port is None or 1 <= port <= 65535)
    return parsed.scheme == "https" and host in allowed_hosts and port in (None, 443)


def _require_str(value: Any, field_name: str, *, min_len: int = 1, max_len: int = 2048) -> str:
    if not isinstance(value, str):
        raise ValueError(f"{field_name}: expected string")
    if len(value) < min_len or len(value) > max_len:
        raise ValueError(f"{field_name}: length must be between {min_len} and {max_len}")
    return value


def _validate_no_control_chars(value: str, field_name: str) -> str:
    if any(ord(ch) < 0x20 or ord(ch) == 0x7F for ch in value):
        raise ValueError(f"{field_name}: must not contain control characters")
    return value


def _validate_safe_css_family(value: Any, field_name: str) -> str:
    text = _require_str(value, field_name, min_len=1, max_len=256).strip()
    if not text or _SAFE_FAMILY_RE.fullmatch(text) is None:
        raise ValueError(f"{field_name}: font family stack contains unsupported CSS characters")
    if any(tok in text for tok in (";", "{", "}", "/*", "*/", "\\", "\n", "\r")):
        raise ValueError(f"{field_name}: font family stack must not contain CSS syntax tokens")
    return text


def _validate_weight_range(value: Any, field_name: str) -> str:
    if isinstance(value, bool) or not isinstance(value, (str, int)):
        raise ValueError(f"{field_name}: expected weight integer or range string")
    text = str(value).strip()
    if FONT_WEIGHT_RANGE_RE.fullmatch(text) is None:
        raise ValueError(f"{field_name}: weight must be 1..1000 or a range like '300 800'")
    parts = [int(p) for p in text.split(" ")]
    if any(p < 1 or p > 1000 for p in parts):
        raise ValueError(f"{field_name}: weight values must lie within 1..1000")
    if len(parts) == 2 and parts[0] > parts[1]:
        raise ValueError(f"{field_name}: weight range lower bound must not exceed upper bound")
    return text


def _validate_optional_pattern(
    value: Any,
    pattern: re.Pattern[str],
    field_name: str,
    *,
    max_len: int = 256,
) -> str | None:
    if value is None:
        return None
    text = _require_str(value, field_name, min_len=1, max_len=max_len)
    if pattern.fullmatch(text) is None:
        raise ValueError(f"{field_name}: invalid value {text!r}")
    return text


def _validate_number(value: Any, field_name: str, *, lo: float, hi: float) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError(f"{field_name}: expected number")
    num = float(value)
    if num < lo or num > hi:
        raise ValueError(f"{field_name}: must be between {lo} and {hi}")
    return num


def _validate_int(value: Any, field_name: str, *, lo: int, hi: int) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError(f"{field_name}: expected integer")
    if value < lo or value > hi:
        raise ValueError(f"{field_name}: must be between {lo} and {hi}")
    return value


def _validate_subsets(value: Any, field_name: str) -> tuple[str, ...]:
    if value is None:
        return ("latin",)
    if not isinstance(value, list):
        raise ValueError(f"{field_name}: expected 1..16 subset names")
    items = cast(list[Any], value)
    if not (1 <= len(items) <= 16):
        raise ValueError(f"{field_name}: expected 1..16 subset names")
    out: list[str] = []
    for item in items:
        s = _require_str(item, field_name, min_len=1, max_len=32)
        if SUBSET_NAME_RE.fullmatch(s) is None:
            raise ValueError(f"{field_name}: invalid subset name {s!r}")
        out.append(s)
    return tuple(out)


def _reject_extra_keys(raw: dict[str, Any], allowed: frozenset[str], context: str) -> None:
    extras = sorted(set(raw) - allowed)
    if extras:
        raise ValueError(f"{context}: unexpected field(s): {', '.join(extras)}")


@dataclass(frozen=True, slots=True)
class FontFaceSource:
    """One direct CDN `.woff2` face declared in a fontset role."""

    url: str
    weight: str = "400"
    style: FontStyleName = "normal"
    unicode_range: str | None = None
    license: str | None = None

    def to_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {
            "url": self.url,
            "weight": self.weight,
            "style": self.style,
        }
        if self.unicode_range is not None:
            out["unicode_range"] = self.unicode_range
        if self.license is not None:
            out["license"] = self.license
        return out


@dataclass(frozen=True, slots=True)
class FontGlyphOverrideSpec:
    """A `unicode-range` donor face prepended ahead of a role's primary family."""

    family: str
    unicode_range: str
    size_adjust: str | None = None
    stretch: str | None = None
    feature_settings: str | None = None
    google_css: str | None = None
    subsets: tuple[str, ...] = ("latin",)
    faces: tuple[FontFaceSource, ...] = ()

    def to_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {
            "family": self.family,
            "unicode_range": self.unicode_range,
        }
        if self.size_adjust is not None:
            out["size_adjust"] = self.size_adjust
        if self.stretch is not None:
            out["stretch"] = self.stretch
        if self.feature_settings is not None:
            out["feature_settings"] = self.feature_settings
        if self.google_css is not None:
            out["google_css"] = self.google_css
            out["subsets"] = list(self.subsets)
        if self.faces:
            out["faces"] = [f.to_dict() for f in self.faces]
        return out


@dataclass(frozen=True, slots=True)
class FontRoleSpec:
    """One typography role (`sans`, `serif`, or `mono`) inside a fontset."""

    family: str
    fallback: str
    variable_weight: bool = False
    size_adjust: str | None = None
    stretch: str | None = None
    feature_settings: str | None = None
    google_css: str | None = None
    subsets: tuple[str, ...] = ("latin",)
    faces: tuple[FontFaceSource, ...] = ()
    overrides: tuple[FontGlyphOverrideSpec, ...] = ()

    @property
    def has_remote_sources(self) -> bool:
        return self.google_css is not None or bool(self.faces) or bool(self.overrides)

    def to_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {
            "family": self.family,
            "fallback": self.fallback,
            "variable_weight": self.variable_weight,
        }
        if self.size_adjust is not None:
            out["size_adjust"] = self.size_adjust
        if self.stretch is not None:
            out["stretch"] = self.stretch
        if self.feature_settings is not None:
            out["feature_settings"] = self.feature_settings
        if self.google_css is not None:
            out["google_css"] = self.google_css
            out["subsets"] = list(self.subsets)
        if self.faces:
            out["faces"] = [f.to_dict() for f in self.faces]
        if self.overrides:
            out["overrides"] = [ov.to_dict() for ov in self.overrides]
        return out


@dataclass(frozen=True, slots=True)
class FontRolesSpec:
    """The three typeface roles every fontset defines."""

    sans: FontRoleSpec
    serif: FontRoleSpec
    mono: FontRoleSpec

    def by_name(self, role: FontRoleName) -> FontRoleSpec:
        if role == "sans":
            return self.sans
        if role == "serif":
            return self.serif
        return self.mono

    def to_dict(self) -> dict[str, Any]:
        return {
            "sans": self.sans.to_dict(),
            "serif": self.serif.to_dict(),
            "mono": self.mono.to_dict(),
        }


@dataclass(frozen=True, slots=True)
class FontMetricsSpec:
    """Measured em-relative optical metrics (at opsz 16, weight 400)."""

    sans_ex_height: float
    sans_char_advance: float
    serif_char_advance: float

    def to_dict(self) -> dict[str, float]:
        return {
            "sans_ex_height": self.sans_ex_height,
            "sans_char_advance": self.sans_char_advance,
            "serif_char_advance": self.serif_char_advance,
        }


@dataclass(frozen=True, slots=True)
class FontSizesSpec:
    """UI and document type-scale knobs (matching MetaBrowser's standard ramp)."""

    body_px: float = 14.0
    nav_px: float = 13.0
    ui_small_px: float = 12.0
    label_caps_scale: float = 1.0
    page_title_px: float | None = None
    doc_body_px: float = 15.0
    prose_line_height: float = 1.5
    mono_block_px: float = 12.0
    inline_code_scale: float = 0.92
    code_block_scale: float = 0.86

    def to_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {
            "body_px": self.body_px,
            "nav_px": self.nav_px,
            "ui_small_px": self.ui_small_px,
            "label_caps_scale": self.label_caps_scale,
            "doc_body_px": self.doc_body_px,
            "prose_line_height": self.prose_line_height,
            "mono_block_px": self.mono_block_px,
            "inline_code_scale": self.inline_code_scale,
            "code_block_scale": self.code_block_scale,
        }
        if self.page_title_px is not None:
            out["page_title_px"] = self.page_title_px
        return out


@dataclass(frozen=True, slots=True)
class FontWeightsSpec:
    """Unified 9-rung MetaBrowser + KPress numeric weight vocabulary (100..900)."""

    sans_light: int = 410
    sans_regular: int = 400
    sans_medium: int = 500
    sans_bold: int = 700
    prose_regular: int = 400
    prose_headings: int = 400
    prose_bold: int = 650
    mono_regular: int = 400
    mono_bold: int = 700

    def to_dict(self) -> dict[str, int]:
        return {
            "sans_light": self.sans_light,
            "sans_regular": self.sans_regular,
            "sans_medium": self.sans_medium,
            "sans_bold": self.sans_bold,
            "prose_regular": self.prose_regular,
            "prose_headings": self.prose_headings,
            "prose_bold": self.prose_bold,
            "mono_regular": self.mono_regular,
            "mono_bold": self.mono_bold,
        }


@dataclass(frozen=True, slots=True)
class HeadingLayerSpec:
    """Per-level document heading formatting (`h1`..`h6`)."""

    face: HeadingFace = "prose"
    size: float | None = None
    weight: int | None = None
    style: HeadingStyle = "normal"
    caps: HeadingCaps = "normal"
    letter_spacing: str | None = None
    line_height: float | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "face": self.face,
            "size": self.size,
            "weight": self.weight,
            "style": self.style,
            "caps": self.caps,
            "letter_spacing": self.letter_spacing,
            "line_height": self.line_height,
        }


@dataclass(frozen=True, slots=True)
class FontHeadingsSpec:
    """Optional document heading layer overrides (`h1`..`h6`)."""

    h1: HeadingLayerSpec | None = None
    h2: HeadingLayerSpec | None = None
    h3: HeadingLayerSpec | None = None
    h4: HeadingLayerSpec | None = None
    h5: HeadingLayerSpec | None = None
    h6: HeadingLayerSpec | None = None

    def items(self) -> tuple[tuple[HeadingLevelName, HeadingLayerSpec], ...]:
        pairs: list[tuple[HeadingLevelName, HeadingLayerSpec]] = []
        for level in ("h1", "h2", "h3", "h4", "h5", "h6"):
            spec = cast(HeadingLayerSpec | None, getattr(self, level))
            if spec is not None:
                pairs.append((level, spec))
        return tuple(pairs)

    def to_dict(self) -> dict[str, Any]:
        return {level: spec.to_dict() for level, spec in self.items()}


@dataclass(frozen=True, slots=True)
class FontFeaturesSpec:
    """Global typography feature toggles for a fontset."""

    numerals: NumeralsMode = "tabular"
    mono_ligatures: bool = False

    def to_dict(self) -> dict[str, Any]:
        return {
            "numerals": self.numerals,
            "mono_ligatures": self.mono_ligatures,
        }


@dataclass(frozen=True, slots=True)
class Fontset:
    """Validated `metabrowser.fonts:Fontset/v1` document."""

    id: str
    label: str
    delivery: FontDelivery
    roles: FontRolesSpec
    metrics: FontMetricsSpec
    description: str = ""
    sizes: FontSizesSpec = field(default_factory=FontSizesSpec)
    weights: FontWeightsSpec = field(default_factory=FontWeightsSpec)
    headings: FontHeadingsSpec = field(default_factory=FontHeadingsSpec)
    features: FontFeaturesSpec = field(default_factory=FontFeaturesSpec)

    def sources_digest(self) -> str:
        """Return the canonical SHA-256 digest matching MetaBrowser's FontsetSpec."""
        payload: dict[str, Any] = {}
        for role_name in ("sans", "serif", "mono"):
            role = self.roles.by_name(role_name)
            role_payload: dict[str, Any] = {
                "google_css": role.google_css,
                "subsets": list(role.subsets) if role.google_css is not None else [],
                "faces": [
                    {
                        "url": face.url,
                        "weight": str(face.weight),
                        "style": face.style,
                        "unicode_range": face.unicode_range,
                    }
                    for face in role.faces
                ],
            }
            if role.overrides:
                role_payload["overrides"] = [
                    {
                        "unicode_range": ov.unicode_range,
                        "google_css": ov.google_css,
                        "subsets": list(ov.subsets) if ov.google_css is not None else [],
                        "faces": [
                            {
                                "url": face.url,
                                "weight": str(face.weight),
                                "style": face.style,
                                "unicode_range": face.unicode_range,
                            }
                            for face in ov.faces
                        ],
                    }
                    for ov in role.overrides
                ]
            payload[role_name] = role_payload
        canonical = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
        return hashlib.sha256(canonical).hexdigest()

    def to_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {
            "softschema": {"contract": FONTSET_CONTRACT_ID},
            "id": self.id,
            "label": self.label,
            "description": self.description,
            "delivery": self.delivery,
            "roles": self.roles.to_dict(),
            "metrics": self.metrics.to_dict(),
            "sizes": self.sizes.to_dict(),
            "weights": self.weights.to_dict(),
            "features": self.features.to_dict(),
        }
        headings = self.headings.to_dict()
        if headings:
            out["headings"] = headings
        return out


@dataclass(frozen=True, slots=True)
class ResolvedFontFace:
    """One downloaded `.woff2` face recorded in a font cache manifest."""

    role: FontRoleName
    weight: str
    style: FontStyleName
    sha256: str
    size_bytes: int
    source_url: str
    unicode_range: str | None = None
    stretch: str | None = None
    override_index: int | None = None

    def to_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {
            "role": self.role,
            "weight": self.weight,
            "style": self.style,
            "sha256": self.sha256,
            "size_bytes": self.size_bytes,
            "source_url": self.source_url,
        }
        if self.override_index is not None:
            out["override_index"] = self.override_index
        if self.unicode_range is not None:
            out["unicode_range"] = self.unicode_range
        if self.stretch is not None:
            out["stretch"] = self.stretch
        return out


@dataclass(frozen=True, slots=True)
class FontsetManifest:
    """Local cache manifest binding fontset roles to content-addressed `.woff2` blobs."""

    fontset_id: str
    sources_digest: str
    pulled_at: str
    faces: tuple[ResolvedFontFace, ...] = ()
    schema_version: Literal[1] = 1
    packaged_sha256: str | None = None

    def to_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {
            "schema_version": self.schema_version,
            "fontset_id": self.fontset_id,
            "sources_digest": self.sources_digest,
            "pulled_at": self.pulled_at,
            "faces": [f.to_dict() for f in self.faces],
        }
        if self.packaged_sha256 is not None:
            out["packaged_sha256"] = self.packaged_sha256
        return out


def _parse_face_source(raw: Any, ctx: str, *, allow_loopback: bool) -> FontFaceSource:
    if not isinstance(raw, dict):
        raise ValueError(f"{ctx}: expected mapping")
    d = cast(dict[str, Any], raw)
    _reject_extra_keys(d, frozenset({"url", "weight", "style", "unicode_range", "license"}), ctx)
    url = _require_str(d.get("url"), f"{ctx}.url", min_len=8, max_len=2048)
    if not is_allowed_font_url(url, allow_loopback=allow_loopback):
        allowed = ", ".join(sorted(ALLOWED_FONT_HOSTS))
        raise ValueError(f"{ctx}.url: must use HTTPS on an allowlisted host ({allowed})")
    weight = _validate_weight_range(d.get("weight", "400"), f"{ctx}.weight")
    raw_style = d.get("style", "normal")
    if raw_style not in ("normal", "italic"):
        raise ValueError(f"{ctx}.style: must be 'normal' or 'italic'")
    unicode_range = _validate_optional_pattern(
        d.get("unicode_range"),
        UNICODE_RANGE_RE,
        f"{ctx}.unicode_range",
        max_len=UNICODE_RANGE_MAX_CHARS,
    )
    raw_license = d.get("license")
    license_val = (
        _require_str(raw_license, f"{ctx}.license", min_len=1, max_len=64)
        if raw_license is not None
        else None
    )
    return FontFaceSource(
        url=url,
        weight=weight,
        style=raw_style,
        unicode_range=unicode_range,
        license=license_val,
    )


def _parse_override(raw: Any, ctx: str, *, allow_loopback: bool) -> FontGlyphOverrideSpec:
    if not isinstance(raw, dict):
        raise ValueError(f"{ctx}: expected mapping")
    d = cast(dict[str, Any], raw)
    _reject_extra_keys(
        d,
        frozenset(
            {
                "family",
                "unicode_range",
                "size_adjust",
                "stretch",
                "feature_settings",
                "google_css",
                "subsets",
                "faces",
            }
        ),
        ctx,
    )
    family = _validate_safe_css_family(d.get("family"), f"{ctx}.family")
    unicode_range = _validate_optional_pattern(
        d.get("unicode_range"),
        UNICODE_RANGE_RE,
        f"{ctx}.unicode_range",
        max_len=UNICODE_RANGE_MAX_CHARS,
    )
    if unicode_range is None:
        raise ValueError(f"{ctx}.unicode_range: required")
    size_adjust = _validate_optional_pattern(
        d.get("size_adjust"), FONT_SIZE_ADJUST_RE, f"{ctx}.size_adjust"
    )
    stretch = _validate_optional_pattern(d.get("stretch"), FONT_STRETCH_RE, f"{ctx}.stretch")
    feature_settings = _validate_optional_pattern(
        d.get("feature_settings"), OPENTYPE_FEATURE_SETTINGS_RE, f"{ctx}.feature_settings"
    )
    google_css_raw = d.get("google_css")
    google_css: str | None = None
    if google_css_raw is not None:
        google_css = _require_str(google_css_raw, f"{ctx}.google_css", min_len=8, max_len=2048)
        if not is_allowed_font_url(
            google_css, allowed_hosts=GOOGLE_CSS_HOSTS, allow_loopback=allow_loopback
        ):
            raise ValueError(f"{ctx}.google_css: must use HTTPS on fonts.googleapis.com")
    subsets = _validate_subsets(d.get("subsets"), f"{ctx}.subsets")
    faces_raw = d.get("faces", [])
    if not isinstance(faces_raw, list):
        raise ValueError(f"{ctx}.faces: expected list of at most 32 faces")
    faces_list = cast(list[Any], faces_raw)
    if len(faces_list) > 32:
        raise ValueError(f"{ctx}.faces: expected list of at most 32 faces")
    faces = tuple(
        _parse_face_source(f, f"{ctx}.faces[{i}]", allow_loopback=allow_loopback)
        for i, f in enumerate(faces_list)
    )
    if google_css is not None and faces:
        raise ValueError(f"{ctx}: declare either google_css or faces, not both")
    if google_css is None and not faces:
        raise ValueError(f"{ctx}: must declare either google_css or faces")
    return FontGlyphOverrideSpec(
        family=family,
        unicode_range=unicode_range,
        size_adjust=size_adjust,
        stretch=stretch,
        feature_settings=feature_settings,
        google_css=google_css,
        subsets=subsets,
        faces=faces,
    )


def _parse_role(raw: Any, role_name: FontRoleName, *, allow_loopback: bool) -> FontRoleSpec:
    ctx = f"roles.{role_name}"
    if not isinstance(raw, dict):
        raise ValueError(f"{ctx}: expected mapping")
    d = cast(dict[str, Any], raw)
    _reject_extra_keys(
        d,
        frozenset(
            {
                "family",
                "fallback",
                "variable_weight",
                "size_adjust",
                "stretch",
                "feature_settings",
                "google_css",
                "subsets",
                "faces",
                "overrides",
            }
        ),
        ctx,
    )
    family = _validate_safe_css_family(d.get("family"), f"{ctx}.family")
    fallback = _validate_safe_css_family(d.get("fallback"), f"{ctx}.fallback")
    raw_var = d.get("variable_weight", False)
    if not isinstance(raw_var, bool):
        raise ValueError(f"{ctx}.variable_weight: expected boolean")
    size_adjust = _validate_optional_pattern(
        d.get("size_adjust"), FONT_SIZE_ADJUST_RE, f"{ctx}.size_adjust"
    )
    stretch = _validate_optional_pattern(d.get("stretch"), FONT_STRETCH_RE, f"{ctx}.stretch")
    feature_settings = _validate_optional_pattern(
        d.get("feature_settings"), OPENTYPE_FEATURE_SETTINGS_RE, f"{ctx}.feature_settings"
    )
    google_css_raw = d.get("google_css")
    google_css: str | None = None
    if google_css_raw is not None:
        google_css = _require_str(google_css_raw, f"{ctx}.google_css", min_len=8, max_len=2048)
        if not is_allowed_font_url(
            google_css, allowed_hosts=GOOGLE_CSS_HOSTS, allow_loopback=allow_loopback
        ):
            raise ValueError(f"{ctx}.google_css: must use HTTPS on fonts.googleapis.com")
    subsets = _validate_subsets(d.get("subsets"), f"{ctx}.subsets")
    faces_raw = d.get("faces", [])
    if not isinstance(faces_raw, list):
        raise ValueError(f"{ctx}.faces: expected list of at most 32 faces")
    faces_list = cast(list[Any], faces_raw)
    if len(faces_list) > 32:
        raise ValueError(f"{ctx}.faces: expected list of at most 32 faces")
    faces = tuple(
        _parse_face_source(f, f"{ctx}.faces[{i}]", allow_loopback=allow_loopback)
        for i, f in enumerate(faces_list)
    )
    if google_css is not None and faces:
        raise ValueError(f"{ctx}: declare either google_css or faces, not both")
    ov_raw = d.get("overrides", [])
    if not isinstance(ov_raw, list):
        raise ValueError(f"{ctx}.overrides: expected list of at most 4 overrides")
    ov_list = cast(list[Any], ov_raw)
    if len(ov_list) > 4:
        raise ValueError(f"{ctx}.overrides: expected list of at most 4 overrides")
    overrides = tuple(
        _parse_override(ov, f"{ctx}.overrides[{i}]", allow_loopback=allow_loopback)
        for i, ov in enumerate(ov_list)
    )
    return FontRoleSpec(
        family=family,
        fallback=fallback,
        variable_weight=raw_var,
        size_adjust=size_adjust,
        stretch=stretch,
        feature_settings=feature_settings,
        google_css=google_css,
        subsets=subsets,
        faces=faces,
        overrides=overrides,
    )


def _parse_headings(raw: Any) -> FontHeadingsSpec:
    if raw is None:
        return FontHeadingsSpec()
    if not isinstance(raw, dict):
        raise ValueError("headings: expected mapping")
    d = cast(dict[str, Any], raw)
    _reject_extra_keys(d, frozenset({"h1", "h2", "h3", "h4", "h5", "h6"}), "headings")
    parsed: dict[str, HeadingLayerSpec | None] = {}
    for lvl in ("h1", "h2", "h3", "h4", "h5", "h6"):
        entry = d.get(lvl)
        if entry is None:
            parsed[lvl] = None
            continue
        if not isinstance(entry, dict):
            raise ValueError(f"headings.{lvl}: expected mapping")
        ed = cast(dict[str, Any], entry)
        _reject_extra_keys(
            ed,
            frozenset({"face", "size", "weight", "style", "caps", "letter_spacing", "line_height"}),
            f"headings.{lvl}",
        )
        face = ed.get("face", "prose")
        if face not in ("prose", "sans"):
            raise ValueError(f"headings.{lvl}.face: must be 'prose' or 'sans'")
        size = (
            _validate_number(ed["size"], f"headings.{lvl}.size", lo=0.75, hi=3.0)
            if ed.get("size") is not None
            else None
        )
        weight = (
            _validate_int(ed["weight"], f"headings.{lvl}.weight", lo=100, hi=900)
            if ed.get("weight") is not None
            else None
        )
        style = ed.get("style", "normal")
        if style not in ("auto", "normal", "italic"):
            raise ValueError(f"headings.{lvl}.style: invalid style {style!r}")
        caps = ed.get("caps", "normal")
        if caps not in ("normal", "small-caps", "all-small-caps", "uppercase"):
            raise ValueError(f"headings.{lvl}.caps: invalid caps {caps!r}")
        ls = _validate_optional_pattern(
            ed.get("letter_spacing"), LETTER_SPACING_RE, f"headings.{lvl}.letter_spacing"
        )
        lh = (
            _validate_number(ed["line_height"], f"headings.{lvl}.line_height", lo=0.9, hi=2.2)
            if ed.get("line_height") is not None
            else None
        )
        parsed[lvl] = HeadingLayerSpec(
            face=face,
            size=size,
            weight=weight,
            style=style,
            caps=caps,
            letter_spacing=ls,
            line_height=lh,
        )
    return FontHeadingsSpec(**parsed)


def parse_fontset_dict(raw: Any, *, allow_loopback: bool = False) -> Fontset:
    """Strictly validate a parsed JSON/YAML mapping into a :class:`Fontset`."""
    if not isinstance(raw, dict):
        raise ValueError("fontset document must be a mapping")
    d = cast(dict[str, Any], raw)
    _reject_extra_keys(
        d,
        frozenset(
            {
                "softschema",
                "id",
                "label",
                "description",
                "delivery",
                "roles",
                "metrics",
                "sizes",
                "weights",
                "headings",
                "features",
            }
        ),
        "fontset",
    )

    if "softschema" in d and d["softschema"] is not None:
        ss = d["softschema"]
        if not isinstance(ss, dict):
            raise ValueError("softschema: expected mapping")
        ssd = cast(dict[str, Any], ss)
        _reject_extra_keys(ssd, frozenset({"contract"}), "softschema")
        if ssd.get("contract", FONTSET_CONTRACT_ID) != FONTSET_CONTRACT_ID:
            raise ValueError(f"softschema.contract: expected {FONTSET_CONTRACT_ID!r}")

    fid = _require_str(d.get("id"), "id", min_len=1, max_len=32)
    if FONTSET_ID_RE.fullmatch(fid) is None:
        raise ValueError(f"id: must match {FONTSET_ID_RE.pattern}")
    label = _validate_no_control_chars(
        _require_str(d.get("label"), "label", min_len=1, max_len=64), "label"
    )
    description = _validate_no_control_chars(
        _require_str(d.get("description", ""), "description", min_len=0, max_len=240),
        "description",
    )
    delivery = d.get("delivery")
    if delivery not in ("system", "cached"):
        raise ValueError("delivery: must be 'system' or 'cached'")

    roles_raw = d.get("roles")
    if not isinstance(roles_raw, dict):
        raise ValueError("roles: expected mapping with sans, serif, mono")
    rd = cast(dict[str, Any], roles_raw)
    _reject_extra_keys(rd, frozenset({"sans", "serif", "mono"}), "roles")
    roles = FontRolesSpec(
        sans=_parse_role(rd.get("sans"), "sans", allow_loopback=allow_loopback),
        serif=_parse_role(rd.get("serif"), "serif", allow_loopback=allow_loopback),
        mono=_parse_role(rd.get("mono"), "mono", allow_loopback=allow_loopback),
    )

    remote_roles = [
        name for name in ("sans", "serif", "mono") if roles.by_name(name).has_remote_sources
    ]
    if delivery == "system" and remote_roles:
        raise ValueError(
            f"delivery='system' fontsets must not declare remote sources ({', '.join(remote_roles)})"
        )
    if delivery == "cached" and not remote_roles:
        raise ValueError("delivery='cached' fontsets must declare at least one remote role")

    metrics_raw = d.get("metrics")
    if not isinstance(metrics_raw, dict):
        raise ValueError("metrics: expected mapping")
    md = cast(dict[str, Any], metrics_raw)
    _reject_extra_keys(
        md, frozenset({"sans_ex_height", "sans_char_advance", "serif_char_advance"}), "metrics"
    )
    metrics = FontMetricsSpec(
        sans_ex_height=_validate_number(
            md.get("sans_ex_height"), "metrics.sans_ex_height", lo=0.30, hi=0.75
        ),
        sans_char_advance=_validate_number(
            md.get("sans_char_advance"), "metrics.sans_char_advance", lo=0.30, hi=0.70
        ),
        serif_char_advance=_validate_number(
            md.get("serif_char_advance"), "metrics.serif_char_advance", lo=0.30, hi=0.75
        ),
    )

    sizes_raw = d.get("sizes")
    if sizes_raw is None:
        sizes = FontSizesSpec()
    else:
        if not isinstance(sizes_raw, dict):
            raise ValueError("sizes: expected mapping")
        sd = cast(dict[str, Any], sizes_raw)
        _reject_extra_keys(
            sd,
            frozenset(
                {
                    "body_px",
                    "nav_px",
                    "ui_small_px",
                    "label_caps_scale",
                    "page_title_px",
                    "doc_body_px",
                    "prose_line_height",
                    "mono_block_px",
                    "inline_code_scale",
                    "code_block_scale",
                }
            ),
            "sizes",
        )
        sizes = FontSizesSpec(
            body_px=_validate_number(sd.get("body_px", 14.0), "sizes.body_px", lo=11.0, hi=20.0),
            nav_px=_validate_number(sd.get("nav_px", 13.0), "sizes.nav_px", lo=10.0, hi=18.0),
            ui_small_px=_validate_number(
                sd.get("ui_small_px", 12.0), "sizes.ui_small_px", lo=9.0, hi=16.0
            ),
            label_caps_scale=_validate_number(
                sd.get("label_caps_scale", 1.0), "sizes.label_caps_scale", lo=0.80, hi=1.15
            ),
            page_title_px=(
                _validate_number(sd["page_title_px"], "sizes.page_title_px", lo=14.0, hi=36.0)
                if sd.get("page_title_px") is not None
                else None
            ),
            doc_body_px=_validate_number(
                sd.get("doc_body_px", 15.0), "sizes.doc_body_px", lo=12.0, hi=22.0
            ),
            prose_line_height=_validate_number(
                sd.get("prose_line_height", 1.5), "sizes.prose_line_height", lo=1.2, hi=2.0
            ),
            mono_block_px=_validate_number(
                sd.get("mono_block_px", 12.0), "sizes.mono_block_px", lo=9.5, hi=18.0
            ),
            inline_code_scale=_validate_number(
                sd.get("inline_code_scale", 0.92), "sizes.inline_code_scale", lo=0.70, hi=1.20
            ),
            code_block_scale=_validate_number(
                sd.get("code_block_scale", 0.86), "sizes.code_block_scale", lo=0.70, hi=1.20
            ),
        )

    weights_raw = d.get("weights")
    if weights_raw is None:
        weights = FontWeightsSpec()
    else:
        if not isinstance(weights_raw, dict):
            raise ValueError("weights: expected mapping")
        wd = cast(dict[str, Any], weights_raw)
        _reject_extra_keys(
            wd,
            frozenset(
                {
                    "sans_light",
                    "sans_regular",
                    "sans_medium",
                    "sans_bold",
                    "prose_regular",
                    "prose_headings",
                    "prose_bold",
                    "mono_regular",
                    "mono_bold",
                }
            ),
            "weights",
        )
        weights = FontWeightsSpec(
            sans_light=_validate_int(
                wd.get("sans_light", 410), "weights.sans_light", lo=100, hi=900
            ),
            sans_regular=_validate_int(
                wd.get("sans_regular", 400), "weights.sans_regular", lo=100, hi=900
            ),
            sans_medium=_validate_int(
                wd.get("sans_medium", 500), "weights.sans_medium", lo=100, hi=900
            ),
            sans_bold=_validate_int(wd.get("sans_bold", 700), "weights.sans_bold", lo=100, hi=900),
            prose_regular=_validate_int(
                wd.get("prose_regular", 400), "weights.prose_regular", lo=100, hi=900
            ),
            prose_headings=_validate_int(
                wd.get("prose_headings", 400), "weights.prose_headings", lo=100, hi=900
            ),
            prose_bold=_validate_int(
                wd.get("prose_bold", 650), "weights.prose_bold", lo=100, hi=900
            ),
            mono_regular=_validate_int(
                wd.get("mono_regular", 400), "weights.mono_regular", lo=100, hi=900
            ),
            mono_bold=_validate_int(wd.get("mono_bold", 700), "weights.mono_bold", lo=100, hi=900),
        )

    headings = _parse_headings(d.get("headings"))

    features_raw = d.get("features")
    if features_raw is None:
        features = FontFeaturesSpec()
    else:
        if not isinstance(features_raw, dict):
            raise ValueError("features: expected mapping")
        fd = cast(dict[str, Any], features_raw)
        _reject_extra_keys(fd, frozenset({"numerals", "mono_ligatures"}), "features")
        numerals = fd.get("numerals", "tabular")
        if numerals not in ("tabular", "proportional"):
            raise ValueError("features.numerals: must be 'tabular' or 'proportional'")
        mono_lig = fd.get("mono_ligatures", False)
        if not isinstance(mono_lig, bool):
            raise ValueError("features.mono_ligatures: expected boolean")
        features = FontFeaturesSpec(
            numerals=numerals,
            mono_ligatures=mono_lig,
        )

    return Fontset(
        id=fid,
        label=label,
        description=description,
        delivery=delivery,
        roles=roles,
        metrics=metrics,
        sizes=sizes,
        weights=weights,
        headings=headings,
        features=features,
    )


def parse_fontset_text(
    text: str,
    *,
    allow_loopback: bool = False,
    filename: str = "<string>",
) -> Fontset:
    """Parse `.fontset.json` (or `.fontset.yml` when PyYAML is available) into :class:`Fontset`."""
    if len(text.encode("utf-8")) > FONTSET_MAX_BYTES:
        raise ValueError(f"fontset file exceeds maximum size ({FONTSET_MAX_BYTES} bytes)")
    stripped = text.lstrip()
    if stripped.startswith("{"):
        raw = json.loads(text)
    else:
        try:
            import yaml  # type: ignore[import-not-found]
        except ImportError as exc:
            raise ValueError(
                f"cannot parse YAML fontset {filename!r} without PyYAML; "
                "use .fontset.json or install PyYAML"
            ) from exc
        raw = yaml.safe_load(text)
    return parse_fontset_dict(raw, allow_loopback=allow_loopback)


def read_bounded_file_bytes(path: Path, max_bytes: int, *, nofollow: bool = False) -> bytes:
    """Read at most *max_bytes* from regular file *path* via a single bounded descriptor."""
    flags = os.O_RDONLY | getattr(os, "O_BINARY", 0)
    if hasattr(os, "O_NONBLOCK"):
        flags |= os.O_NONBLOCK
    pre_lstat: os.stat_result | None = None
    if nofollow:
        if hasattr(os, "O_NOFOLLOW"):
            flags |= os.O_NOFOLLOW
        else:
            pre_lstat = os.lstat(path)
            if stat.S_ISLNK(pre_lstat.st_mode):
                raise OSError(f"{path.name!r} must not be a symbolic link")
            if not stat.S_ISREG(pre_lstat.st_mode):
                raise OSError(f"{path.name!r} is not a regular file")
    fd = os.open(path, flags)
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode):
            raise OSError(f"{path.name!r} is not a regular file")
        if pre_lstat is not None and (st.st_dev, st.st_ino) != (
            pre_lstat.st_dev,
            pre_lstat.st_ino,
        ):
            raise OSError(f"{path.name!r} changed while opening")
        if st.st_size > max_bytes:
            raise ValueError(f"file {path.name!r} exceeds maximum size ({max_bytes} bytes)")
        chunks: list[bytes] = []
        remaining = max_bytes + 1
        while remaining > 0:
            chunk = os.read(fd, remaining)
            if not chunk:
                break
            chunks.append(chunk)
            remaining -= len(chunk)
    finally:
        os.close(fd)
    data = b"".join(chunks)
    if len(data) > max_bytes:
        raise ValueError(f"file {path.name!r} exceeds maximum size ({max_bytes} bytes)")
    return data


def parse_fontset_file(
    path: Path, *, allow_loopback: bool = False, nofollow: bool = False
) -> Fontset:
    """Read, bound-check, and validate a local `.fontset.json` or `.fontset.yml` file."""
    raw = read_bounded_file_bytes(path, FONTSET_MAX_BYTES, nofollow=nofollow)
    return parse_fontset_text(
        raw.decode("utf-8-sig"), allow_loopback=allow_loopback, filename=path.name
    )


def parse_manifest_dict(raw: Any) -> FontsetManifest:
    """Strictly validate a manifest dict (from `.json` or MetaBrowser `.yml`)."""
    if not isinstance(raw, dict):
        raise ValueError("manifest must be a mapping")
    d = cast(dict[str, Any], raw)
    _reject_extra_keys(
        d,
        frozenset(
            {
                "schema_version",
                "fontset_id",
                "sources_digest",
                "packaged_sha256",
                "pulled_at",
                "faces",
            }
        ),
        "manifest",
    )
    sv = d.get("schema_version", 1)
    if isinstance(sv, bool) or sv != 1:
        raise ValueError(f"manifest.schema_version: expected 1, got {sv!r}")
    fid = _require_str(d.get("fontset_id"), "manifest.fontset_id", min_len=1, max_len=32)
    if FONTSET_ID_RE.fullmatch(fid) is None:
        raise ValueError(f"manifest.fontset_id: invalid id {fid!r}")
    sdigest = _require_str(
        d.get("sources_digest"), "manifest.sources_digest", min_len=64, max_len=64
    )
    if SHA256_HEX_RE.fullmatch(sdigest) is None:
        raise ValueError("manifest.sources_digest: invalid sha256")
    pkg_sha = d.get("packaged_sha256")
    if pkg_sha is not None:
        pkg_sha = _require_str(pkg_sha, "manifest.packaged_sha256", min_len=64, max_len=64)
        if SHA256_HEX_RE.fullmatch(pkg_sha) is None:
            raise ValueError("manifest.packaged_sha256: invalid sha256")
    pulled_at = _require_str(d.get("pulled_at"), "manifest.pulled_at", min_len=20, max_len=32)
    if _RFC3339_UTC_RE.fullmatch(pulled_at) is None:
        raise ValueError("manifest.pulled_at: invalid RFC3339 UTC timestamp")

    faces_raw = d.get("faces", [])
    if not isinstance(faces_raw, list):
        raise ValueError("manifest.faces: expected list")
    faces: list[ResolvedFontFace] = []
    for i, item in enumerate(cast(list[Any], faces_raw)):
        ctx = f"manifest.faces[{i}]"
        if not isinstance(item, dict):
            raise ValueError(f"{ctx}: expected mapping")
        fd = cast(dict[str, Any], item)
        _reject_extra_keys(
            fd,
            frozenset(
                {
                    "role",
                    "override_index",
                    "weight",
                    "style",
                    "unicode_range",
                    "stretch",
                    "sha256",
                    "size_bytes",
                    "source_url",
                }
            ),
            ctx,
        )
        role = fd.get("role")
        if role not in ("sans", "serif", "mono"):
            raise ValueError(f"{ctx}.role: invalid role {role!r}")
        ov_idx = fd.get("override_index")
        if ov_idx is not None:
            ov_idx = _validate_int(ov_idx, f"{ctx}.override_index", lo=0, hi=15)
        weight = _validate_weight_range(fd.get("weight"), f"{ctx}.weight")
        style = fd.get("style", "normal")
        if style not in ("normal", "italic"):
            raise ValueError(f"{ctx}.style: invalid style {style!r}")
        ur = _validate_optional_pattern(
            fd.get("unicode_range"),
            UNICODE_RANGE_RE,
            f"{ctx}.unicode_range",
            max_len=UNICODE_RANGE_MAX_CHARS,
        )
        stretch = _validate_optional_pattern(
            fd.get("stretch"), RESOLVED_STRETCH_RE, f"{ctx}.stretch"
        )
        sha = _require_str(fd.get("sha256"), f"{ctx}.sha256", min_len=64, max_len=64)
        if SHA256_HEX_RE.fullmatch(sha) is None:
            raise ValueError(f"{ctx}.sha256: invalid sha256")
        size_bytes = _validate_int(
            fd.get("size_bytes"), f"{ctx}.size_bytes", lo=1, hi=50 * 1024 * 1024
        )
        source_url = _require_str(
            fd.get("source_url"), f"{ctx}.source_url", min_len=8, max_len=2048
        )
        faces.append(
            ResolvedFontFace(
                role=role,
                override_index=ov_idx,
                weight=weight,
                style=style,
                unicode_range=ur,
                stretch=stretch,
                sha256=sha,
                size_bytes=size_bytes,
                source_url=source_url,
            )
        )

    return FontsetManifest(
        schema_version=1,
        fontset_id=fid,
        sources_digest=sdigest,
        packaged_sha256=pkg_sha,
        pulled_at=pulled_at,
        faces=tuple(faces),
    )


def _unquote_yaml_scalar(raw: str) -> Any:
    s = raw.strip()
    if not s or s in ("null", "~"):
        return None
    if s.startswith("'") and s.endswith("'") and len(s) >= 2:
        return s[1:-1].replace("''", "'")
    if s.startswith('"') and s.endswith('"') and len(s) >= 2:
        return json.loads(s)
    if s.isdigit():
        return int(s)
    return s


def parse_metabrowser_manifest_yaml(text: str) -> FontsetManifest:
    """Parse MetaBrowser's PyYAML `fonts/manifests/<id>.yml` format using pure stdlib.

    Handles both single-line scalars and PyYAML-folded multiline scalar values such as
    wrapped `unicode_range:` lines inside `faces:` list entries.
    """
    if len(text.encode("utf-8")) > MANIFEST_MAX_BYTES:
        raise ValueError(f"manifest exceeds maximum size ({MANIFEST_MAX_BYTES} bytes)")
    top: dict[str, Any] = {}
    faces: list[dict[str, Any]] = []
    in_faces = False
    cur_face: dict[str, Any] | None = None
    last_key: str | None = None
    last_target: dict[str, Any] | None = None
    last_key_indent = 0

    for raw_line in text.splitlines():
        if not raw_line.strip() or raw_line.lstrip().startswith("#"):
            continue
        indent = len(raw_line) - len(raw_line.lstrip(" "))
        content = raw_line.lstrip(" ")

        # Continuation line for a folded multiline scalar (e.g. wrapped unicode_range).
        if (
            last_target is not None
            and last_key is not None
            and indent > last_key_indent
            and not content.startswith("- ")
        ):
            sep_idx = content.find(":")
            looks_like_kv = sep_idx > 0 and (
                sep_idx + 1 == len(content) or content[sep_idx + 1] == " "
            )
            if not looks_like_kv:
                prev = last_target.get(last_key)
                if isinstance(prev, str):
                    last_target[last_key] = f"{prev} {content.strip()}"
                    continue

        if indent == 0:
            if content.startswith("- "):
                if not in_faces:
                    raise ValueError("unexpected list item outside faces:")
                cur_face = {}
                faces.append(cur_face)
                rest = content[2:].strip()
                k, sep, v = rest.partition(":")
                if not sep:
                    raise ValueError(f"invalid face entry: {content!r}")
                key = k.strip()
                cur_face[key] = _unquote_yaml_scalar(v)
                last_target, last_key, last_key_indent = cur_face, key, 2
                continue
            k, sep, v = content.partition(":")
            if not sep:
                raise ValueError(f"invalid manifest line: {content!r}")
            key = k.strip()
            val = v.strip()
            if key == "faces":
                in_faces = True
                cur_face = None
                if val == "[]":
                    top["faces"] = []
                last_target, last_key, last_key_indent = None, None, 0
            else:
                in_faces = False
                cur_face = None
                top[key] = _unquote_yaml_scalar(val)
                last_target, last_key, last_key_indent = top, key, 0
            continue

        if in_faces and cur_face is not None and indent == 2 and not content.startswith("- "):
            k, sep, v = content.partition(":")
            if not sep:
                raise ValueError(f"invalid face property: {content!r}")
            key = k.strip()
            cur_face[key] = _unquote_yaml_scalar(v)
            last_target, last_key, last_key_indent = cur_face, key, indent
            continue

        raise ValueError(f"unsupported manifest YAML structure at line: {raw_line!r}")

    if "faces" not in top:
        top["faces"] = faces
    return parse_manifest_dict(top)
