"""Shared SemVer 2.0, PEP 440, Poetry, and PEP 508 requirement helpers for ``vizz.deps``.

Consolidates version sorting, range matching, and PEP 508 requirement/extra parsing
used across ``parsers_python``, ``tier2``, and ``explore`` so every surface evaluates
constraints identically with zero third-party runtime dependencies.
"""

from __future__ import annotations

import re

from vizz.deps.models import normalize_pypi_name

SEMVER_RE = re.compile(
    r"^(?P<major>\d+)\.(?P<minor>\d+)\.(?P<patch>\d+)"
    r"(?:-(?P<pre>[0-9A-Za-z.-]+))?(?:\+(?P<build>[0-9A-Za-z.-]+))?$"
)

SEMVER_CORE_RE = re.compile(
    r"^(?P<major>\d+)(?:\.(?P<minor>\d+)(?:\.(?P<patch>\d+))?)?"
    r"(?:-(?P<pre>[0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$"
)

_CARGO_CLAUSE_RE = re.compile(r"^(>=|<=|>|<|=|\^|~)?\s*(.+)$")

PEP440_RE = re.compile(
    r"^\s*v?"
    r"(?:(?P<epoch>\d+)!)?"
    r"(?P<release>\d+(?:\.\d+)*)"
    r"(?:[._-]?(?P<pre_l>alpha|beta|preview|pre|rc|a|b|c)[._-]?(?P<pre_n>\d*))?"
    r"(?:(?:-(?P<post_n1>\d+))|(?:[._-]?(?P<post_l>post|rev|r)[._-]?(?P<post_n2>\d*)))?"
    r"(?:[._-]?dev(?P<dev_n>\d*))?"
    r"(?:\+(?P<local>[A-Za-z0-9._-]+))?\s*$",
    re.IGNORECASE,
)

PEP440_CLAUSE_RE = re.compile(r"^(===|==|!=|~=|>=|<=|>|<)\s*(.+)$")

_PEP440_PRE_RANK: dict[str, int] = {
    "a": 0,
    "alpha": 0,
    "b": 1,
    "beta": 1,
    "c": 2,
    "rc": 2,
    "pre": 2,
    "preview": 2,
}

PEP508_HEAD_RE = re.compile(
    r"^\s*([A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?)\s*(?:\[([^\]]*)\])?\s*(.*)$"
)

PEP508_EXTRA_EQ_RE = re.compile(
    r"""\bextra\s*==\s*['"]([A-Za-z0-9_.-]+)['"]|['"]([A-Za-z0-9_.-]+)['"]\s*==\s*extra\b"""
)


# ── SemVer 2.0 Helpers (Cargo & npm) ──────────────────────────────────────────


def semver_sort_key(
    version: str,
) -> tuple[int, int, int, int, tuple[tuple[int, int | str], ...]] | None:
    """Return a SemVer 2.0 ordering key where stable > prerelease for the same core."""
    m = SEMVER_RE.match(version.strip())
    if not m:
        return None
    major = int(m.group("major"))
    minor = int(m.group("minor"))
    patch = int(m.group("patch"))
    pre_raw = m.group("pre")
    if pre_raw is None:
        return (major, minor, patch, 1, ())
    pre_parts: list[tuple[int, int | str]] = [
        (0, int(ident)) if ident.isdigit() else (1, ident) for ident in pre_raw.split(".")
    ]
    return (major, minor, patch, 0, tuple(pre_parts))


def is_stable_semver(version: str) -> bool:
    """Return True if ``version`` is a SemVer 2.0 release without a prerelease suffix."""
    key = semver_sort_key(version)
    return key is not None and key[3] == 1


def select_latest_semver(versions: list[str]) -> str | None:
    """Pick the highest stable SemVer 2.0 version, falling back to prereleases if none."""
    stable: list[tuple[tuple[int, int, int, int, tuple[tuple[int, int | str], ...]], str]] = []
    prerelease: list[tuple[tuple[int, int, int, int, tuple[tuple[int, int | str], ...]], str]] = []
    for ver in versions:
        key = semver_sort_key(ver)
        if key is None:
            continue
        if key[3] == 1:
            stable.append((key, ver))
        else:
            prerelease.append((key, ver))
    if stable:
        stable.sort(key=lambda item: item[0])
        return stable[-1][1]
    if prerelease:
        prerelease.sort(key=lambda item: item[0])
        return prerelease[-1][1]
    return None


def parse_semver_triple(
    ver: str,
) -> tuple[int, int, int, str | None, int] | None:
    """Parse ``major[.minor[.patch]][-pre]`` returning ``(maj, min, pat, pre, parts_count)``."""
    m = SEMVER_CORE_RE.match(ver.strip())
    if not m:
        return None
    major = int(m.group("major"))
    minor_s = m.group("minor")
    patch_s = m.group("patch")
    parts_count = 1 + (1 if minor_s is not None else 0) + (1 if patch_s is not None else 0)
    minor = int(minor_s) if minor_s is not None else 0
    patch = int(patch_s) if patch_s is not None else 0
    return major, minor, patch, m.group("pre"), parts_count


def semver_cmp_key(
    ver: str,
) -> tuple[int, int, int, int, tuple[tuple[int, int | str], ...]] | None:
    """Return a SemVer ordering key accepting 1-, 2-, or 3-segment core versions."""
    parsed = parse_semver_triple(ver)
    if parsed is None:
        return None
    maj, mn, pat, pre, _cnt = parsed
    if pre is None:
        return (maj, mn, pat, 1, ())
    pre_parts: list[tuple[int, int | str]] = [
        (0, int(tok)) if tok.isdigit() else (1, tok) for tok in pre.split(".")
    ]
    return (maj, mn, pat, 0, tuple(pre_parts))


def matches_cargo_clause(ver: str, clause: str) -> bool:
    """Return True if ``ver`` satisfies a single Cargo/npm SemVer comparator clause."""
    c = clause.strip()
    if not c or c in ("*", "x", "X"):
        return True
    vk = semver_cmp_key(ver)
    if vk is None:
        return False

    m = _CARGO_CLAUSE_RE.match(c)
    if not m:
        return False
    op = m.group(1) or "^"
    rhs = m.group(2).strip()

    # Wildcard forms: 1.*, 1.2.*, 1.x, 1.2.X
    if rhs.endswith((".*", ".x", ".X")):
        prefix_parts = rhs.split(".")
        nums = [int(p) for p in prefix_parts if p.isdigit()]
        if len(nums) == 1:
            return vk[0] == nums[0] and vk[3] == 1
        if len(nums) == 2:
            return vk[0] == nums[0] and vk[1] == nums[1] and vk[3] == 1
        return True

    parsed = parse_semver_triple(rhs)
    if parsed is None:
        return ver == rhs
    maj, mn, pat, pre, cnt = parsed
    rk = semver_cmp_key(rhs)
    assert rk is not None

    if pre is None and vk[3] == 0:
        return False

    if op == "=":
        if cnt == 1:
            return vk[0] == maj
        if cnt == 2:
            return vk[0] == maj and vk[1] == mn
        return vk == rk
    if op == ">=":
        return vk >= rk
    if op == ">":
        return vk > rk
    if op == "<=":
        return vk <= rk
    if op == "<":
        return vk < rk
    if op == "~":
        upper = (maj + 1, 0, 0, 0, ()) if cnt == 1 else (maj, mn + 1, 0, 0, ())
        return rk <= vk < upper
    # Caret (^) — Cargo default
    if maj > 0:
        upper = (maj + 1, 0, 0, 0, ())
    elif cnt == 1:
        upper = (1, 0, 0, 0, ())
    elif mn > 0:
        upper = (0, mn + 1, 0, 0, ())
    elif cnt == 2:
        upper = (0, 1, 0, 0, ())
    else:
        upper = (0, 0, pat + 1, 0, ())
    return rk <= vk < upper


def matches_cargo_req(ver: str, req: str) -> bool:
    """Return True if ``ver`` satisfies a Cargo SemVer requirement string ``req``."""
    cleaned = req.strip()
    if not cleaned or cleaned == "*":
        return True
    clauses = [part.strip() for part in cleaned.split(",") if part.strip()]
    return all(matches_cargo_clause(ver, clause) for clause in clauses)


def _strip_npm_bound_wildcards(tok: str) -> str:
    s = tok.strip()
    if s.startswith("v") and len(s) > 1 and s[1].isdigit():
        s = s[1:]
    parts = s.split(".")
    while parts and parts[-1] in ("*", "x", "X"):
        parts.pop()
    return ".".join(parts)


def matches_npm_req(ver: str, req: str) -> bool:
    """Return True if ``ver`` satisfies an npm SemVer range (supports ``||``, spaces, ``A - B``)."""
    cleaned = req.strip()
    if not cleaned or cleaned in ("*", "latest", "x", "X"):
        return True
    for branch in cleaned.split("||"):
        tokens = [t for t in branch.strip().split() if t]
        if not tokens:
            continue
        ok = True
        idx = 0
        while idx < len(tokens):
            # npm hyphen range: `A - B` -> `>=A <=B` (partial upper `2.3` -> `<2.4.0`, `2` -> `<3.0.0`)
            if idx + 2 < len(tokens) and tokens[idx + 1] == "-":
                lo_clean = _strip_npm_bound_wildcards(tokens[idx])
                hi_clean = _strip_npm_bound_wildcards(tokens[idx + 2])
                idx += 3
                if lo_clean and not matches_cargo_clause(ver, f">={lo_clean}"):
                    ok = False
                    break
                if hi_clean:
                    parsed_hi = parse_semver_triple(hi_clean)
                    if parsed_hi is None:
                        ok = False
                        break
                    hi_maj, hi_min, _hi_pat, _hi_pre, hi_cnt = parsed_hi
                    if hi_cnt == 1:
                        upper_clause = f"<{hi_maj + 1}.0.0"
                    elif hi_cnt == 2:
                        upper_clause = f"<{hi_maj}.{hi_min + 1}.0"
                    else:
                        upper_clause = f"<={hi_clean}"
                    if not matches_cargo_clause(ver, upper_clause):
                        ok = False
                        break
                continue

            tok = tokens[idx]
            if tok in (">=", "<=", ">", "<", "=", "^", "~") and idx + 1 < len(tokens):
                tok = tok + tokens[idx + 1]
                idx += 2
            else:
                idx += 1
            if tok.startswith("v") and len(tok) > 1 and tok[1].isdigit():
                tok = tok[1:]
            # In npm, bare "1.2.3" means exact "=1.2.3", whereas "1.2" or "1" is wildcard.
            if tok and tok[0].isdigit():
                if tok.count(".") >= 2 and not tok.endswith((".*", ".x", ".X")):
                    tok = "=" + tok
                elif not tok.endswith((".*", ".x", ".X")):
                    tok = tok + ".*"
            if not matches_cargo_clause(ver, tok):
                ok = False
                break
        if ok:
            return True
    return False


# ── PEP 440, Poetry, and PEP 508 Helpers ──────────────────────────────────────


def pep440_sort_key(
    version: str,
) -> tuple[int, tuple[int, ...], int, int, int, int, int] | None:
    """Return a PEP 440 ordering key: ``(epoch, release, stage, pre_kind, pre_n, post_n, dev_n)``.

    ``stage`` orders ``dev (-2) < pre (-1) < final (0) < post (1)``.
    """
    m = PEP440_RE.match(version)
    if not m:
        return None
    epoch = int(m.group("epoch") or 0)
    rel_list = [int(part) for part in m.group("release").split(".")]
    while len(rel_list) > 1 and rel_list[-1] == 0:
        rel_list.pop()
    release = tuple(rel_list)

    pre_l = m.group("pre_l")
    pre_n_raw = m.group("pre_n")
    post_n1 = m.group("post_n1")
    post_l = m.group("post_l")
    post_n2 = m.group("post_n2")
    dev_n_raw = m.group("dev_n")

    has_pre = pre_l is not None
    has_post = post_n1 is not None or post_l is not None
    has_dev = dev_n_raw is not None

    pre_kind = _PEP440_PRE_RANK.get(pre_l.lower(), 0) if pre_l is not None else 0
    pre_n = int(pre_n_raw) if pre_n_raw else 0
    if post_n1 is not None:
        post_n = int(post_n1)
    elif post_l is not None:
        post_n = int(post_n2) if post_n2 else 0
    else:
        post_n = -1
    dev_n = int(dev_n_raw) if dev_n_raw else 0

    if has_pre:
        stage = -1
        # e.g. 1.0a1.dev0 sorts before 1.0a1
        dev_ord = dev_n if has_dev else 1_000_000_000
    elif has_post:
        stage = 1
        dev_ord = dev_n if has_dev else 1_000_000_000
    elif has_dev:
        stage = -2
        dev_ord = dev_n
    else:
        stage = 0
        dev_ord = 1_000_000_000

    return (epoch, release, stage, pre_kind, pre_n, post_n, dev_ord)


def is_stable_pep440(version: str) -> bool:
    """Return True if ``version`` is a non-pre, non-dev PEP 440 release."""
    key = pep440_sort_key(version)
    return key is not None and key[2] >= 0 and key[6] == 1_000_000_000


def select_latest_pep440(versions: list[str]) -> str | None:
    """Pick the highest stable PEP 440 version, falling back to pre/dev if none."""
    stable: list[tuple[tuple[int, tuple[int, ...], int, int, int, int, int], str]] = []
    other: list[tuple[tuple[int, tuple[int, ...], int, int, int, int, int], str]] = []
    for ver in versions:
        key = pep440_sort_key(ver)
        if key is None:
            continue
        if key[2] >= 0 and key[6] == 1_000_000_000:
            stable.append((key, ver))
        else:
            other.append((key, ver))
    if stable:
        stable.sort(key=lambda item: item[0])
        return stable[-1][1]
    if other:
        other.sort(key=lambda item: item[0])
        return other[-1][1]
    return None


def _raw_pep440_release_parts(version: str) -> list[int] | None:
    m = PEP440_RE.match(version)
    if not m:
        return None
    return [int(p) for p in m.group("release").split(".")]


def matches_pep440_clause(ver: str, clause: str) -> bool:
    """Return True if ``ver`` satisfies a single PEP 440 comparator clause."""
    m = PEP440_CLAUSE_RE.match(clause.strip())
    if not m:
        return True
    op = m.group(1)
    rhs = m.group(2).strip()
    if op == "===":
        return ver.strip() == rhs

    vk = pep440_sort_key(ver)
    if vk is None:
        return False

    if rhs.endswith(".*") and op in ("==", "!="):
        prefix = tuple(int(p) for p in rhs[:-2].split(".") if p.isdigit())
        rel = vk[1]
        padded = rel + (0,) * max(0, len(prefix) - len(rel))
        eq = padded[: len(prefix)] == prefix
        return eq if op == "==" else not eq

    rk = pep440_sort_key(rhs)
    if rk is None:
        return True

    if op == "==":
        return vk == rk
    if op == "!=":
        return vk != rk
    if op == ">=":
        return vk >= rk
    if op == ">":
        return vk > rk
    if op == "<=":
        return vk <= rk
    if op == "<":
        return vk < rk
    if op == "~=":
        raw_parts = _raw_pep440_release_parts(rhs)
        if raw_parts is None or len(raw_parts) < 2:
            return vk >= rk
        prefix = tuple(raw_parts[:-1])
        upper_rel = (*prefix[:-1], prefix[-1] + 1)
        upper_key = (rk[0], upper_rel, -2, 0, 0, -1, 0)
        return rk <= vk < upper_key
    return True


def matches_pep440_spec(ver: str, spec: str) -> bool:
    """Return True if ``ver`` satisfies a comma-separated PEP 440 specifier."""
    cleaned = spec.strip()
    if not cleaned:
        return True
    if cleaned.startswith("(") and cleaned.endswith(")"):
        cleaned = cleaned[1:-1].strip()
    clauses = [c.strip() for c in cleaned.split(",") if c.strip()]
    return all(matches_pep440_clause(ver, clause) for clause in clauses)


def matches_python_spec(version: str, spec: str) -> bool:
    """Check whether ``version`` satisfies a PEP 440 or Poetry (``^``, ``~``) constraint.

    Preserves exact PEP 440 prerelease ordering (e.g., ``2.0.0a1 < 2.0.0``) and keeps
    Poetry tilde (``~1`` -> ``<2.0.0``, ``~1.2`` -> ``<1.3.0``, ``~1.2.3`` -> ``<1.3.0``)
    distinct from PEP 440 compatible release (``~=1.2`` -> ``<2.0.0``).
    """
    s = spec.strip()
    if not s or s == "*" or s.startswith("@"):
        return True
    if s.startswith("(") and s.endswith(")"):
        s = s[1:-1].strip()
        if not s or s == "*":
            return True

    vk = pep440_sort_key(version)
    if vk is None:
        return True

    for raw_clause in s.split(","):
        clause = raw_clause.strip()
        if not clause or clause == "*":
            continue

        # Poetry caret (^)
        if clause.startswith("^"):
            rhs = clause[1:].strip()
            rk = pep440_sort_key(rhs)
            raw_parts = _raw_pep440_release_parts(rhs)
            if rk is None or not raw_parts:
                continue
            bumped_idx = next((idx for idx, val in enumerate(raw_parts) if val > 0), None)
            if bumped_idx is None:
                bumped_idx = len(raw_parts) - 1
            upper_rel = (*raw_parts[:bumped_idx], raw_parts[bumped_idx] + 1)
            upper_key = (rk[0], upper_rel, -2, 0, 0, -1, 0)
            if not (rk <= vk < upper_key):
                return False
            continue

        # Poetry tilde (~, distinct from PEP 440 ~=)
        if clause.startswith("~") and not clause.startswith("~="):
            rhs = clause[1:].strip()
            rk = pep440_sort_key(rhs)
            raw_parts = _raw_pep440_release_parts(rhs)
            if rk is None or not raw_parts:
                continue
            if len(raw_parts) == 1:
                upper_rel = (raw_parts[0] + 1,)
            else:
                upper_rel = (raw_parts[0], raw_parts[1] + 1)
            upper_key = (rk[0], upper_rel, -2, 0, 0, -1, 0)
            if not (rk <= vk < upper_key):
                return False
            continue

        # Standard PEP 440 clause, or bare version treated as `==<ver>`
        effective_clause = clause if PEP440_CLAUSE_RE.match(clause) else f"=={clause}"
        if not matches_pep440_clause(version, effective_clause):
            return False

    return True


def extract_marker_extras(marker: str) -> list[str]:
    """Return PEP 685 normalized extra names from ``extra == '...'`` or ``'...' == extra``."""
    found: list[str] = []
    for m in PEP508_EXTRA_EQ_RE.finditer(marker):
        raw = m.group(1) or m.group(2)
        if raw:
            norm = normalize_pypi_name(raw)
            if norm and norm not in found:
                found.append(norm)
    return found


def parse_pep508_requirement(
    raw: str,
) -> tuple[str, list[str], str | None, str | None] | None:
    """Parse a PEP 508 requirement string into ``(norm_name, norm_extras, spec, marker)``."""
    s = raw.strip()
    if not s:
        return None
    head, sep, tail = s.partition(";")
    marker = tail.strip() or None if sep else None
    m = PEP508_HEAD_RE.match(head.strip())
    if not m:
        return None
    norm_name = normalize_pypi_name(m.group(1))
    extras_raw = m.group(2)
    extras = (
        [normalize_pypi_name(e) for e in extras_raw.split(",") if e.strip()] if extras_raw else []
    )
    spec_raw = m.group(3).strip()
    if len(spec_raw) >= 2 and spec_raw[0] == "(" and spec_raw[-1] == ")":
        spec_raw = spec_raw[1:-1].strip()
    spec = spec_raw or None
    return norm_name, extras, spec, marker


__all__ = [
    "PEP440_CLAUSE_RE",
    "PEP440_RE",
    "PEP508_EXTRA_EQ_RE",
    "PEP508_HEAD_RE",
    "SEMVER_CORE_RE",
    "SEMVER_RE",
    "extract_marker_extras",
    "is_stable_pep440",
    "is_stable_semver",
    "matches_cargo_clause",
    "matches_cargo_req",
    "matches_npm_req",
    "matches_pep440_clause",
    "matches_pep440_spec",
    "matches_python_spec",
    "parse_pep508_requirement",
    "parse_semver_triple",
    "pep440_sort_key",
    "select_latest_pep440",
    "select_latest_semver",
    "semver_cmp_key",
    "semver_sort_key",
]
