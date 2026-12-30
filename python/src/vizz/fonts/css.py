"""Deterministic CSS compiler turning a validated :class:`Fontset` + manifest into CSS.

Supports both delivery modes with one unified token vocabulary matching MetaBrowser:
- **Standalone HTML (`embed_data_uris=True`):** inlines local `.woff2` blobs as
  `data:font/woff2;base64,...` data URIs (`format("woff2")`) on `:root`.
- **Live server (`embed_data_uris=False`):** emits same-origin
  `/api/fonts/blobs/<sha256>.woff2` URLs on `html[data-app-font="<id>"]`.
"""

from __future__ import annotations

import base64
import re
from collections.abc import Callable
from pathlib import Path
from typing import Final, Literal

from vizz.fonts.cache import FontsetEntry, read_blob_bytes
from vizz.fonts.schema import (
    FONTSET_ID_RE,
    FontMetricsSpec,
    FontRoleName,
    Fontset,
    FontsetManifest,
    FontSizesSpec,
    FontWeightsSpec,
    HeadingCaps,
    HeadingLayerSpec,
    HeadingLevelName,
    ResolvedFontFace,
)

FontDisplay = Literal["auto", "block", "swap", "fallback", "optional"]

_ALLOWED_FONT_DISPLAY: Final[frozenset[str]] = frozenset(
    {"auto", "block", "swap", "fallback", "optional"}
)
_UNSAFE_CSS_URL_CHARS: Final[tuple[str, ...]] = ('"', "'", "(", ")", "{", "}", ";", "\\", "<", ">")
_UNSAFE_SELECTOR_TOKENS: Final[tuple[str, ...]] = ("{", "}", ";", "/*", "*/", "\\", "@", "<", ">")
_DATA_WOFF2_URL_RE: Final[re.Pattern[str]] = re.compile(
    r"^data:font/woff2;base64,[A-Za-z0-9+/]+={0,2}$"
)
_URL_SCHEME_RE: Final[re.Pattern[str]] = re.compile(r"^([A-Za-z][A-Za-z0-9+.-]*):")
_FAMILY_TAG_RE: Final[re.Pattern[str]] = re.compile(r"^[A-Za-z0-9 _.,/+-]*$")

_CAPS_STYLES: Final[dict[HeadingCaps, tuple[str, str, str, str | None]]] = {
    "normal": ("none", "normal", "normal", None),
    "small-caps": ("none", "small-caps", '"smcp" 1', "0.025em"),
    "all-small-caps": ("none", "all-small-caps", '"c2sc" 1, "smcp" 1', "0.03em"),
    "uppercase": ("uppercase", "normal", "normal", "0.021em"),
}

_HEADING_DEFAULT_WEIGHT_VAR: Final[dict[HeadingLevelName, str]] = {
    "h1": "var(--mb-prose-heading-weight)",
    "h2": "var(--mb-prose-heading-weight)",
    "h3": "var(--weight-medium)",
    "h4": "var(--weight-medium)",
    "h5": "var(--mb-prose-bold-weight)",
    "h6": "var(--mb-prose-heading-weight)",
}


def _emit_heading_rule(
    scope_prefix: str,
    level: HeadingLevelName,
    spec: HeadingLayerSpec,
) -> str:
    family = "var(--font-sans)" if spec.face == "sans" else "var(--font-serif)"
    weight = str(spec.weight) if spec.weight is not None else _HEADING_DEFAULT_WEIGHT_VAR[level]
    transform, caps, features, default_spacing = _CAPS_STYLES[spec.caps]
    spacing = spec.letter_spacing if spec.letter_spacing is not None else default_spacing
    style = ("normal" if spec.face == "sans" else "italic") if spec.style == "auto" else spec.style
    decls = [
        f"  font-family: {family};",
        f"  font-weight: {weight};",
        f"  font-style: {style};",
        f"  text-transform: {transform};",
        f"  font-variant-caps: {caps};",
        f"  font-feature-settings: {features};",
    ]
    if spacing is not None:
        decls.append(f"  letter-spacing: {spacing};")
    if spec.line_height is not None:
        decls.append(f"  line-height: {_fmt_num(spec.line_height)};")
    if spec.size is not None:
        decls.append(f"  font-size: calc(var(--document-body-font-size) * {_fmt_num(spec.size)});")
    return f"{scope_prefix}:where(.md-reader, .readme-body) {level} {{\n" + "\n".join(decls) + "\n}"


# Optical fallback tokens used when a `delivery: cached` fontset has not yet been pulled,
# matching platform system metrics so layout and monospace scaling stay calibrated.
_OFFLINE_SYSTEM_METRICS: Final = FontMetricsSpec(
    sans_ex_height=0.526,
    sans_char_advance=0.440,
    serif_char_advance=0.459,
)
_OFFLINE_SYSTEM_SIZES: Final = FontSizesSpec()
_OFFLINE_SYSTEM_WEIGHTS: Final = FontWeightsSpec(
    sans_light=400,
    sans_regular=400,
    sans_medium=500,
    sans_bold=700,
    prose_regular=400,
    prose_headings=400,
    prose_bold=650,
    mono_regular=400,
    mono_bold=600,
)

FaceSrcFn = Callable[[ResolvedFontFace], str]


def _has_control_or_html_chars(value: str) -> bool:
    return any(ord(ch) < 0x20 or ord(ch) == 0x7F or ch in "<>" for ch in value)


def _validate_css_url(url: str) -> str:
    if not url or _has_control_or_html_chars(url):
        raise ValueError("font face URL contains unsafe CSS URL characters")
    if url.startswith("//"):
        raise ValueError("font face URL contains unsafe CSS URL scheme-relative prefix")
    scheme_match = _URL_SCHEME_RE.match(url)
    if scheme_match is not None:
        scheme = scheme_match.group(1).lower()
        if scheme == "data":
            if _DATA_WOFF2_URL_RE.fullmatch(url) is None:
                raise ValueError(
                    "font face URL contains unsafe CSS URL data URI "
                    "(expected data:font/woff2;base64,...)"
                )
            return url
        if scheme not in {"http", "https"}:
            raise ValueError(f"font face URL contains unsafe CSS URL scheme: {scheme!r}")
    if any(ch.isspace() or ch in _UNSAFE_CSS_URL_CHARS for ch in url):
        raise ValueError("font face URL contains unsafe CSS URL characters")
    return url


def _validate_selector(selector: str) -> str:
    if _has_control_or_html_chars(selector):
        raise ValueError("root_selector contains unsafe CSS selector syntax")
    stripped = selector.strip()
    if not stripped or any(tok in stripped for tok in _UNSAFE_SELECTOR_TOKENS):
        raise ValueError("root_selector contains unsafe CSS selector syntax")
    quote: str | None = None
    bracket_depth = 0
    for ch in stripped:
        if quote is not None:
            if ch == quote:
                quote = None
            continue
        if ch in {'"', "'"}:
            quote = ch
        elif ch == "[":
            bracket_depth += 1
        elif ch == "]":
            bracket_depth -= 1
            if bracket_depth < 0:
                raise ValueError("root_selector contains unbalanced brackets")
    if quote is not None or bracket_depth != 0:
        raise ValueError("root_selector contains unbalanced quotes or brackets")
    return stripped


def _validate_family_tag(family_tag: str) -> str:
    if _has_control_or_html_chars(family_tag):
        raise ValueError("family_tag contains unsafe CSS characters")
    stripped = family_tag.strip()
    if _FAMILY_TAG_RE.fullmatch(stripped) is None:
        raise ValueError("family_tag contains unsafe CSS characters")
    return stripped


def _validate_font_display(font_display: str) -> str:
    if font_display not in _ALLOWED_FONT_DISPLAY:
        allowed = ", ".join(sorted(_ALLOWED_FONT_DISPLAY))
        raise ValueError(f"font_display must be one of {allowed}")
    return font_display


def _blob_url_src_fn(base_url: str) -> FaceSrcFn:
    if base_url:
        if (
            _has_control_or_html_chars(base_url)
            or any(ch.isspace() or ch in _UNSAFE_CSS_URL_CHARS for ch in base_url)
            or (base_url != "/" and base_url.startswith("//"))
        ):
            raise ValueError("base_url contains unsafe CSS URL characters")
        prefix = base_url.rstrip("/")
        if prefix:
            _validate_css_url(prefix)
    else:
        prefix = ""

    def _src(face: ResolvedFontFace) -> str:
        return f"{prefix}/api/fonts/blobs/{face.sha256}.woff2"

    return _src


def _fmt_num(value: float) -> str:
    if value == int(value):
        return str(int(value))
    return f"{value:.4f}".rstrip("0").rstrip(".")


def _clean_family_label(family: str) -> str:
    cleaned = family.strip().strip("\"'").replace('"', "").replace("\\", "").strip()
    return cleaned or "Font"


def _scoped_family(
    family: str,
    *,
    role: FontRoleName,
    duplicate_families: frozenset[str],
    family_tag: str,
    override_index: int | None = None,
    override_count: int = 0,
) -> str:
    base = _clean_family_label(family)
    tags: list[str] = [family_tag] if family_tag else []
    if override_index is not None:
        if override_count > 1:
            tags.append(f"{role} override {override_index + 1}")
        else:
            tags.append(f"{role} override")
    elif base.lower() in duplicate_families:
        tags.append(role)
    if not tags:
        return base
    return f"{base} ({', '.join(tags)})"


def _quote_family(name: str) -> str:
    return '"' + name + '"'


def _emit_font_face(
    family: str,
    face: ResolvedFontFace,
    *,
    display: str,
    src_url: str,
    feature_settings: str | None = None,
    size_adjust: str | None = None,
    unicode_range_override: str | None = None,
    stretch_override: str | None = None,
) -> str:
    safe_url = _validate_css_url(src_url)
    lines = [
        "@font-face {",
        f'  font-family: "{family}";',
        f"  font-style: {face.style};",
        f"  font-weight: {face.weight};",
    ]
    stretch = stretch_override or face.stretch
    if stretch:
        lines.append(f"  font-stretch: {stretch};")
    if size_adjust:
        lines.append(f"  size-adjust: {size_adjust};")
    if feature_settings:
        lines.append(f"  font-feature-settings: {feature_settings};")
    lines.append(f"  font-display: {display};")
    lines.append(f'  src: url("{safe_url}") format("woff2");')
    unicode_range = (
        unicode_range_override if unicode_range_override is not None else face.unicode_range
    )
    if unicode_range:
        lines.append(f"  unicode-range: {unicode_range};")
    lines.append("}")
    return "\n".join(lines)


def _compose_mono_features(fontset: Fontset, *, include_role_features: bool = True) -> str:
    parts = [
        '"liga" 1, "clig" 1, "calt" 1, "dlig" 1'
        if fontset.features.mono_ligatures
        else '"liga" 0, "calt" 0'
    ]
    if include_role_features and fontset.roles.mono.feature_settings:
        parts.append(fontset.roles.mono.feature_settings)
    return ", ".join(parts)


def compile_fontset_css(
    fontset: Fontset,
    manifest: FontsetManifest | None,
    *,
    cache_dir: Path | None = None,
    embed_data_uris: bool = False,
    base_url: str = "",
    root_selector: str | None = None,
    family_tag: str | None = None,
    font_display: str | None = None,
    face_src_fn: FaceSrcFn | None = None,
) -> str:
    """Compile *fontset* (and optional *manifest*) into deterministic CSS."""
    if FONTSET_ID_RE.fullmatch(fontset.id) is None:
        raise ValueError(f"fontset.id contains invalid characters: {fontset.id!r}")

    http_src_fn = _blob_url_src_fn(base_url)

    raw_sel = (
        root_selector
        if root_selector is not None
        else (":root" if embed_data_uris else f'html[data-app-font="{fontset.id}"]')
    )
    sel = _validate_selector(raw_sel)

    raw_tag = (
        family_tag
        if family_tag is not None
        else ("vizz embedded" if embed_data_uris else "vizz cache")
    )
    tag = _validate_family_tag(raw_tag)

    raw_display = (
        font_display if font_display is not None else ("block" if embed_data_uris else "swap")
    )
    display = _validate_font_display(raw_display)

    if face_src_fn is not None:
        resolve_src = face_src_fn
    elif embed_data_uris:
        if manifest is not None and cache_dir is None:
            raise ValueError("cache_dir is required when embed_data_uris=True with a manifest")
        b64_cache: dict[str, str] = {}

        def _data_uri_src(face: ResolvedFontFace) -> str:
            assert cache_dir is not None
            cached = b64_cache.get(face.sha256)
            if cached is None:
                raw = read_blob_bytes(cache_dir, face.sha256)
                cached = "data:font/woff2;base64," + base64.b64encode(raw).decode("ascii")
                b64_cache[face.sha256] = cached
            return cached

        resolve_src = _data_uri_src
    else:
        resolve_src = http_src_fn

    blocks: list[str] = [f"/* Compiled fontset: {fontset.id} */"]
    primary_faces_by_role: dict[FontRoleName, list[ResolvedFontFace]] = {
        "sans": [],
        "serif": [],
        "mono": [],
    }
    override_faces_by_key: dict[tuple[FontRoleName, int], list[ResolvedFontFace]] = {}
    role_names: tuple[FontRoleName, ...] = ("sans", "serif", "mono")

    seen_labels: set[str] = set()
    dup_labels: set[str] = set()
    for role_name in role_names:
        lbl = _clean_family_label(fontset.roles.by_name(role_name).family).lower()
        if lbl in seen_labels:
            dup_labels.add(lbl)
        seen_labels.add(lbl)
    duplicate_families = frozenset(dup_labels)

    emitted_override_families: dict[FontRoleName, list[str]] = {
        "sans": [],
        "serif": [],
        "mono": [],
    }

    if fontset.delivery == "cached" and manifest is not None:
        for face in manifest.faces:
            if face.override_index is None:
                primary_faces_by_role[face.role].append(face)
            else:
                override_faces_by_key.setdefault((face.role, face.override_index), []).append(face)

        for role_name in role_names:
            role = fontset.roles.by_name(role_name)
            for idx, override in enumerate(role.overrides):
                ov_faces = override_faces_by_key.get((role_name, idx), [])
                if not ov_faces:
                    continue
                ov_family = _scoped_family(
                    override.family,
                    role=role_name,
                    duplicate_families=duplicate_families,
                    family_tag=tag,
                    override_index=idx,
                    override_count=len(role.overrides),
                )
                emitted_override_families[role_name].append(ov_family)
                for face in ov_faces:
                    blocks.append(
                        _emit_font_face(
                            ov_family,
                            face,
                            display=display,
                            src_url=resolve_src(face),
                            feature_settings=override.feature_settings,
                            size_adjust=override.size_adjust,
                            unicode_range_override=override.unicode_range,
                            stretch_override=override.stretch,
                        )
                    )
            family = _scoped_family(
                role.family,
                role=role_name,
                duplicate_families=duplicate_families,
                family_tag=tag,
            )
            for face in primary_faces_by_role[role_name]:
                blocks.append(
                    _emit_font_face(
                        family,
                        face,
                        display=display,
                        src_url=resolve_src(face),
                        feature_settings=role.feature_settings,
                        size_adjust=role.size_adjust,
                        stretch_override=role.stretch,
                    )
                )

    offline_fallback = fontset.delivery == "cached" and manifest is None

    def role_stack(role_name: FontRoleName) -> str:
        role = fontset.roles.by_name(role_name)
        parts: list[str] = [_quote_family(fam) for fam in emitted_override_families[role_name]]
        if primary_faces_by_role[role_name]:
            primary_family = _scoped_family(
                role.family,
                role=role_name,
                duplicate_families=duplicate_families,
                family_tag=tag,
            )
            parts.append(_quote_family(primary_family))
        parts.append(role.fallback)
        return ", ".join(parts)

    sans_stack = role_stack("sans")
    serif_stack = role_stack("serif")
    mono_stack = role_stack("mono")

    numerals = (
        "proportional-nums" if fontset.features.numerals == "proportional" else "tabular-nums"
    )
    mono_features = _compose_mono_features(fontset, include_role_features=not offline_fallback)
    mono_stretch = "100%" if offline_fallback else (fontset.roles.mono.stretch or "100%")

    s = _OFFLINE_SYSTEM_SIZES if offline_fallback else fontset.sizes
    w = _OFFLINE_SYSTEM_WEIGHTS if offline_fallback else fontset.weights
    m = _OFFLINE_SYSTEM_METRICS if offline_fallback else fontset.metrics

    root_decls = [
        f"  --app-sans: {sans_stack};",
        f"  --font-sans: {sans_stack};",
        f"  --prose-sans-font: {sans_stack};",
        f"  --font-serif: {serif_stack};",
        f"  --app-mono: {mono_stack};",
        f"  --font-mono: {mono_stack};",
        f"  --kpress-host-font-sans: {sans_stack};",
        f"  --kpress-host-font-body: {sans_stack};",
        f"  --kpress-host-font-serif: {serif_stack};",
        f"  --kpress-host-font-prose: {serif_stack};",
        f"  --kpress-host-font-mono: {mono_stack};",
        f"  --font-sans-ex-height: {_fmt_num(m.sans_ex_height)};",
        f"  --sans-char-advance: {_fmt_num(m.sans_char_advance)};",
        f"  --doc-char-advance: {_fmt_num(m.serif_char_advance)};",
        f"  --body-font-size: {_fmt_num(s.body_px)}px;",
        f"  --nav-font-size: {_fmt_num(s.nav_px)}px;",
        f"  --ui-small-font-size: {_fmt_num(s.ui_small_px)}px;",
        f"  --label-caps-scale: {_fmt_num(s.label_caps_scale)};",
        "  --label-font-size: calc(var(--ui-small-font-size) * var(--label-caps-scale));",
        f"  --document-body-font-size: {_fmt_num(s.doc_body_px)}px;",
        f"  --kpress-host-font-size-base: {_fmt_num(s.doc_body_px)}px;",
        f"  --prose-line-height: {_fmt_num(s.prose_line_height)};",
        f"  --kpress-line-height-normal: {_fmt_num(s.prose_line_height)};",
        f"  --mono-block-font-size: {_fmt_num(s.mono_block_px)}px;",
        "  --mono-block-font-size-adjust: calc(var(--font-sans-ex-height) * 0.92 * (14 / 12));",
        f"  --inline-code-scale: {_fmt_num(s.inline_code_scale)};",
        f"  --code-block-scale: {_fmt_num(s.code_block_scale)};",
        f"  --weight-normal: {w.sans_regular};",
        f"  --weight-medium: {w.sans_medium};",
        f"  --weight-bold: {w.sans_bold};",
        "  --label-font-weight: var(--weight-bold);",
        f"  --mb-sans-light-weight: {w.sans_light};",
        f"  --mb-prose-body-weight: {w.prose_regular};",
        f"  --mb-prose-heading-weight: {w.prose_headings};",
        f"  --mb-prose-bold-weight: {w.prose_bold};",
        f"  --mb-mono-body-weight: {w.mono_regular};",
        f"  --mb-mono-bold-weight: {w.mono_bold};",
        f"  --tabular-numerals: {numerals};",
        f"  --font-mono-stretch: {mono_stretch};",
        f"  --font-mono-features: {mono_features};",
    ]
    if s.page_title_px is not None:
        root_decls.append(f"  --page-title-font-size: {_fmt_num(s.page_title_px)}px;")
    blocks.append(f"{sel} {{\n" + "\n".join(root_decls) + "\n}")

    # Monospace weights, stretch, ligatures, and OpenType features.
    ligature_mode = (
        "contextual common-ligatures discretionary-ligatures"
        if fontset.features.mono_ligatures
        else "none"
    )
    scope_prefix = "" if sel == ":root" else f"{sel} "
    blocks.append(
        f"{scope_prefix}:where(code, pre, pre code, .src-code, .code-line, .code-text) {{\n"
        f"  font-weight: var(--mb-mono-body-weight);\n"
        f"  font-stretch: var(--font-mono-stretch);\n"
        f"  font-variant-ligatures: {ligature_mode};\n"
        f"  font-feature-settings: var(--font-mono-features);\n"
        f"}}"
    )
    blocks.append(
        f"{scope_prefix}:where(.tok-keyword, .tok-title, .tok-key, strong code, b code) {{\n"
        f"  font-weight: var(--mb-mono-bold-weight);\n"
        f"}}"
    )

    # Document prose emphasis and MetaBrowser + KPress H1-H6 heading calibration.
    blocks.append(
        f"{scope_prefix}:where(.md-reader, .readme-body) :is(strong, b) {{\n"
        f"  font-weight: var(--mb-prose-bold-weight);\n"
        f"}}"
    )
    blocks.append(
        f"{scope_prefix}:where(.md-reader, .readme-body) table :is(strong, b) {{\n"
        f"  font-weight: var(--weight-bold);\n"
        f"}}"
    )
    blocks.append(
        f"{scope_prefix}:where(.md-reader, .readme-body) :is(h1, h2, h3, h4, h5, h6) code:not(pre *) {{\n"
        f"  font-weight: inherit;\n"
        f"  font-style: normal;\n"
        f"  text-transform: none;\n"
        f"  font-variant-caps: normal;\n"
        f"  font-feature-settings: var(--font-mono-features);\n"
        f"  letter-spacing: normal;\n"
        f"}}"
    )

    # Omit cached-face serif extras when an uncached fontset falls back to system fonts.
    if not offline_fallback:
        serif_extras: list[str] = []
        if fontset.roles.serif.stretch:
            serif_extras.append(f"  font-stretch: {fontset.roles.serif.stretch};")
        if fontset.roles.serif.feature_settings:
            serif_extras.append(f"  font-feature-settings: {fontset.roles.serif.feature_settings};")
        if serif_extras:
            blocks.append(
                f"{scope_prefix}:where(.md-reader, .readme-body) {{\n"
                + "\n".join(serif_extras)
                + "\n}"
            )

    heading_items = fontset.headings.items()
    if heading_items:
        for level, spec in heading_items:
            blocks.append(_emit_heading_rule(scope_prefix, level, spec))
    else:
        blocks.append(
            f"{scope_prefix}:where(.md-reader, .readme-body) :is(h1, h2, h6) {{\n"
            f"  font-weight: var(--mb-prose-heading-weight);\n"
            f"}}"
        )

    return "\n\n".join(blocks) + "\n"


def compile_entry_css(
    entry: FontsetEntry,
    *,
    embed_data_uris: bool = False,
    base_url: str = "",
    root_selector: str | None = None,
) -> str:
    """Convenience wrapper compiling a resolved :class:`FontsetEntry`."""
    manifest = entry.manifest if entry.status in ("cached", "stale") else None
    return compile_fontset_css(
        entry.fontset,
        manifest,
        cache_dir=entry.cache_dir,
        embed_data_uris=embed_data_uris,
        base_url=base_url,
        root_selector=root_selector,
    )
