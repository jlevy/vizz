"""Zero-dependency stdlib YAML-subset parser for lockfiles and workspace configs.

Supports the YAML 1.2 subset emitted by ``pnpm-lock.yaml`` (v6, v9, and v10
multi-document ``---`` streams) and ``pnpm-workspace.yaml``: quoted and unquoted
keys, nested mappings and sequences (including compact sequences), inline flow
mappings ``{}`` and sequences ``[]``, scalars (bool, null, int, float, single-
and double-quoted strings), trailing comments, and literal/folded block scalars
(``|`` and ``>`` with strip/clip/keep chomping).
"""

from __future__ import annotations

import json
import re
from typing import Any, cast

_INT_RE = re.compile(r"^-?(?:0|[1-9]\d*)$")
_FLOAT_RE = re.compile(r"^-?(?:0|[1-9]\d*)(?:\.\d+(?:[eE][+-]?\d+)?|[eE][+-]?\d+)$")
_BLOCK_SCALAR_RE = re.compile(
    r"^(?P<style>[|>])"
    r"(?:(?P<chomp1>[-+])(?P<ind1>[1-9])?|(?P<ind2>[1-9])(?P<chomp2>[-+])?)?$"
)

DEFAULT_MAX_DEPTH = 64


def _is_seq_line(content: str) -> bool:
    return content == "-" or content.startswith("- ") or content.startswith("-\t")


def _strip_comment(line: str) -> str:
    """Strip an unquoted trailing YAML comment preceded by whitespace or start."""
    in_single = False
    in_double = False
    i = 0
    n = len(line)
    while i < n:
        ch = line[i]
        if in_single:
            if ch == "'":
                if i + 1 < n and line[i + 1] == "'":
                    i += 2
                    continue
                in_single = False
        elif in_double:
            if ch == "\\":
                i += 2
                continue
            if ch == '"':
                in_double = False
        else:
            if ch == "'":
                in_single = True
            elif ch == '"':
                in_double = True
            elif ch == "#" and (i == 0 or line[i - 1] in (" ", "\t")):
                return line[:i].rstrip()
        i += 1
    return line.rstrip()


def _split_key_value(content: str) -> tuple[str, str] | None:
    """Split a YAML mapping line ``key: value`` respecting quotes and URLs."""
    in_single = False
    in_double = False
    i = 0
    n = len(content)
    while i < n:
        ch = content[i]
        if in_single:
            if ch == "'":
                if i + 1 < n and content[i + 1] == "'":
                    i += 2
                    continue
                in_single = False
        elif in_double:
            if ch == "\\":
                i += 2
                continue
            if ch == '"':
                in_double = False
        else:
            if ch == "'":
                in_single = True
            elif ch == '"':
                in_double = True
            elif ch == ":" and (i + 1 == n or content[i + 1] in (" ", "\t")):
                return content[:i], content[i + 1 :].strip()
        i += 1
    return None


def _is_unclosed_quoted(text: str) -> bool:
    """Return True if ``text`` opens a single- or double-quoted scalar without closing it."""
    if not text or text[0] not in ("'", '"'):
        return False
    quote = text[0]
    i = 1
    n = len(text)
    if quote == "'":
        while i < n:
            if text[i] == "'":
                if i + 1 < n and text[i + 1] == "'":
                    i += 2
                    continue
                return i != n - 1
            i += 1
        return True
    while i < n:
        if text[i] == "\\":
            i += 2
            continue
        if text[i] == '"':
            return i != n - 1
        i += 1
    return True


def _advance_flow_state(
    text: str,
    *,
    depth: int = 0,
    in_single: bool = False,
    in_double: bool = False,
    strip_comment: bool = False,
) -> tuple[str, int, bool, bool]:
    """Incrementally advance flow bracket depth and quote state across a single line."""
    i = 0
    n = len(text)
    while i < n:
        ch = text[i]
        if in_single:
            if ch == "'":
                if i + 1 < n and text[i + 1] == "'":
                    i += 2
                    continue
                in_single = False
        elif in_double:
            if ch == "\\":
                i += 2
                continue
            if ch == '"':
                in_double = False
        else:
            if ch == "'":
                in_single = True
            elif ch == '"':
                in_double = True
            elif strip_comment and ch == "#" and (i == 0 or text[i - 1] in (" ", "\t")):
                return text[:i].rstrip(), depth, in_single, in_double
            elif ch in ("{", "["):
                depth += 1
            elif ch in ("}", "]"):
                depth -= 1
        i += 1
    return (text.rstrip() if strip_comment else text), depth, in_single, in_double


def _scan_quoted_continuation(chunk: str, quote: str) -> tuple[str, bool]:
    """Scan one continuation line inside an open quoted scalar without stripping in-quote ``#``."""
    i = 0
    n = len(chunk)
    if quote == "'":
        while i < n:
            if chunk[i] == "'":
                if i + 1 < n and chunk[i + 1] == "'":
                    i += 2
                    continue
                after = _strip_comment(chunk[i + 1 :]).strip()
                return (chunk[: i + 1] + after if after else chunk[: i + 1]), True
            i += 1
        return chunk.rstrip(), False

    while i < n:
        ch = chunk[i]
        if ch == "\\":
            i += 2
            continue
        if ch == '"':
            after = _strip_comment(chunk[i + 1 :]).strip()
            return (chunk[: i + 1] + after if after else chunk[: i + 1]), True
        i += 1
    return chunk.rstrip(), False


def _decode_double_quoted(raw: str) -> str:
    """Decode a YAML double-quoted string scalar."""
    try:
        decoded = json.loads(raw)
        if isinstance(decoded, str):
            return decoded
    except json.JSONDecodeError:
        pass
    # Fallback decoder for YAML escapes not in JSON (e.g. \xNN, \ , \/, \0, \a, \e, \v)
    inner = raw[1:-1]
    out: list[str] = []
    i = 0
    n = len(inner)
    simple_escapes = {
        "0": "\0",
        "a": "\a",
        "b": "\b",
        "t": "\t",
        "\t": "\t",
        "n": "\n",
        "v": "\v",
        "f": "\f",
        "r": "\r",
        "e": "\x1b",
        " ": " ",
        '"': '"',
        "/": "/",
        "\\": "\\",
        "N": "\x85",
        "_": "\xa0",
        "L": "\u2028",
        "P": "\u2029",
    }
    while i < n:
        ch = inner[i]
        if ch == "\\" and i + 1 < n:
            nxt = inner[i + 1]
            if nxt in simple_escapes:
                out.append(simple_escapes[nxt])
                i += 2
                continue
            if nxt == "x" and i + 3 < n:
                try:
                    out.append(chr(int(inner[i + 2 : i + 4], 16)))
                    i += 4
                    continue
                except ValueError:
                    pass
            if nxt == "u" and i + 5 < n:
                try:
                    out.append(chr(int(inner[i + 2 : i + 6], 16)))
                    i += 6
                    continue
                except ValueError:
                    pass
            if nxt == "U" and i + 9 < n:
                try:
                    out.append(chr(int(inner[i + 2 : i + 10], 16)))
                    i += 10
                    continue
                except ValueError:
                    pass
        out.append(ch)
        i += 1
    return "".join(out)


def _parse_key(raw: str) -> str:
    """Decode a YAML mapping key, unquoting quoted strings while preserving plain keys verbatim."""
    s = raw.strip()
    if not s:
        return ""
    if s[0] == "'":
        if len(s) >= 2 and s[-1] == "'":
            return s[1:-1].replace("''", "'")
        return s
    if s[0] == '"':
        if len(s) >= 2 and s[-1] == '"':
            return _decode_double_quoted(s)
        return s
    return s


def _parse_scalar(raw: str) -> Any:
    """Parse a YAML 1.2 Core schema scalar (quoted, bool, null, int, float, or plain)."""
    s = raw.strip()
    if not s:
        return None
    if s[0] == "'":
        if len(s) >= 2 and s[-1] == "'":
            return s[1:-1].replace("''", "'")
        return s
    if s[0] == '"':
        if len(s) >= 2 and s[-1] == '"':
            return _decode_double_quoted(s)
        return s
    if s in ("true", "True", "TRUE"):
        return True
    if s in ("false", "False", "FALSE"):
        return False
    if s in ("null", "Null", "NULL", "~"):
        return None
    if s == "{}":
        return {}
    if s == "[]":
        return []
    if _INT_RE.match(s):
        return int(s)
    if _FLOAT_RE.match(s):
        return float(s)
    return s


def _parse_flow(text: str, *, max_depth: int = DEFAULT_MAX_DEPTH) -> Any:
    """Parse an inline YAML flow mapping ``{...}`` or flow sequence ``[...]``."""
    s = text.strip()
    n = len(s)
    pos = 0

    def skip_ws() -> None:
        nonlocal pos
        while pos < n and s[pos] in (" ", "\t", "\r", "\n"):
            pos += 1

    def parse_val(stop_chars: str, depth: int, *, as_key: bool = False) -> Any:
        nonlocal pos
        skip_ws()
        if pos >= n:
            return "" if as_key else None
        ch = s[pos]
        if ch == "{":
            if depth >= max_depth:
                raise ValueError(f"YAML nesting depth exceeds limit ({max_depth})")
            return parse_map(depth + 1)
        if ch == "[":
            if depth >= max_depth:
                raise ValueError(f"YAML nesting depth exceeds limit ({max_depth})")
            return parse_seq(depth + 1)
        if ch == "'":
            start = pos
            pos += 1
            while pos < n:
                if s[pos] == "'":
                    if pos + 1 < n and s[pos + 1] == "'":
                        pos += 2
                        continue
                    pos += 1
                    break
                pos += 1
            token = s[start:pos]
            return _parse_key(token) if as_key else _parse_scalar(token)
        if ch == '"':
            start = pos
            pos += 1
            while pos < n:
                if s[pos] == "\\":
                    pos += 2
                    continue
                if s[pos] == '"':
                    pos += 1
                    break
                pos += 1
            token = s[start:pos]
            return _parse_key(token) if as_key else _parse_scalar(token)
        start = pos
        while pos < n:
            c = s[pos]
            if c in stop_chars:
                if c == ":" and pos + 1 < n and s[pos + 1] not in (" ", "\t", ",", "}", "]"):
                    pos += 1
                    continue
                break
            pos += 1
        token = s[start:pos]
        return _parse_key(token) if as_key else _parse_scalar(token)

    def parse_map(depth: int) -> dict[str, Any]:
        nonlocal pos
        pos += 1  # skip '{'
        out: dict[str, Any] = {}
        while True:
            skip_ws()
            if pos >= n:
                break
            if s[pos] == "}":
                pos += 1
                break
            key = parse_val(":,}", depth, as_key=True)
            skip_ws()
            if pos < n and s[pos] == ":":
                pos += 1
                val = parse_val(",}", depth)
            else:
                val = None
            out[key if isinstance(key, str) else ("" if key is None else str(key))] = val
            skip_ws()
            if pos < n and s[pos] == ",":
                pos += 1
        return out

    def parse_seq(depth: int) -> list[Any]:
        nonlocal pos
        pos += 1  # skip '['
        out: list[Any] = []
        while True:
            skip_ws()
            if pos >= n:
                break
            if s[pos] == "]":
                pos += 1
                break
            out.append(parse_val(",]", depth))
            skip_ws()
            if pos < n and s[pos] == ",":
                pos += 1
        return out

    return parse_val("", 0)


def _fold_block_lines(lines: list[str]) -> str:
    """Apply YAML 1.2 folded scalar (``>``) line folding rules."""
    if not lines:
        return ""
    out: list[str] = []
    i = 0
    n = len(lines)
    while i < n:
        line = lines[i]
        if line == "":
            # Count consecutive empty lines
            j = i
            while j < n and lines[j] == "":
                j += 1
            blank_count = j - i
            if not out:
                out.append("\n" * blank_count)
            else:
                prev_more = out[-1].startswith((" ", "\t")) if out else False
                next_more = j < n and lines[j].startswith((" ", "\t"))
                if prev_more or next_more:
                    out.append("\n" * (blank_count + 1))
                else:
                    out.append("\n" * blank_count)
            i = j
            continue
        is_more_indented = line.startswith((" ", "\t"))
        if out and not out[-1].endswith("\n"):
            prev_more = out[-1].startswith((" ", "\t"))
            out.append("\n" if (is_more_indented or prev_more) else " ")
        out.append(line)
        i += 1
    return "".join(out)


def _parse_yaml_chunk(raw_lines: list[str], *, max_depth: int = DEFAULT_MAX_DEPTH) -> Any:
    """Parse a single YAML document chunk into Python values."""
    n = len(raw_lines)
    idx = 0

    def check_depth(depth: int) -> None:
        if depth > max_depth:
            raise ValueError(f"YAML nesting depth exceeds limit ({max_depth})")

    def skip_ignored() -> None:
        nonlocal idx
        while idx < n:
            cleaned = _strip_comment(raw_lines[idx])
            if cleaned.strip():
                break
            idx += 1

    def peek() -> tuple[int, str] | None:
        skip_ignored()
        if idx >= n:
            return None
        cleaned = _strip_comment(raw_lines[idx])
        ind = len(cleaned) - len(cleaned.lstrip(" "))
        return ind, cleaned[ind:]

    def parse_block_scalar(header: str, parent_indent: int) -> str:
        nonlocal idx
        m = _BLOCK_SCALAR_RE.match(header)
        assert m is not None
        style = m.group("style")
        chomp = m.group("chomp1") or m.group("chomp2") or ""
        explicit_ind_s = m.group("ind1") or m.group("ind2")
        block_ind: int | None = (
            parent_indent + int(explicit_ind_s) if explicit_ind_s is not None else None
        )

        # Collect raw lines belonging to the block scalar (preserving '#' comments and blanks)
        collected: list[tuple[bool, str]] = []  # (is_blank, raw_line)
        while idx < n:
            raw = raw_lines[idx]
            stripped_ws = raw.lstrip(" ")
            ind = len(raw) - len(stripped_ws)
            if stripped_ws == "":
                collected.append((True, raw))
                idx += 1
                continue
            if block_ind is None:
                if ind <= parent_indent:
                    break
                block_ind = ind
            elif ind < block_ind:
                break
            collected.append((False, raw))
            idx += 1

        if block_ind is None:
            # Only blank lines (or empty block)
            if chomp == "+":
                return "\n" * len(collected)
            return ""

        # Count trailing blank lines for chomping
        trailing_blanks = 0
        while collected and collected[-1][0]:
            # Blank lines with fewer spaces than block_ind are empty lines in the block
            collected.pop()
            trailing_blanks += 1

        content_lines: list[str] = []
        for is_blank, raw in collected:
            if is_blank:
                content_lines.append(raw[block_ind:] if len(raw) > block_ind else "")
            else:
                content_lines.append(raw[block_ind:])

        body = "\n".join(content_lines) if style == "|" else _fold_block_lines(content_lines)
        if chomp == "-":
            return body
        if chomp == "+":
            return body + "\n" + ("\n" * trailing_blanks)
        return body + "\n" if content_lines else ""

    def resolve_value(v_raw: str, parent_indent: int, depth: int) -> Any:
        nonlocal idx
        check_depth(depth)
        if not v_raw:
            nxt = peek()
            if nxt is None:
                return None
            next_ind, next_content = nxt
            if next_ind > parent_indent or (
                next_ind == parent_indent and _is_seq_line(next_content)
            ):
                return parse_block(next_ind, depth + 1)
            return None

        if _BLOCK_SCALAR_RE.match(v_raw):
            return parse_block_scalar(v_raw, parent_indent)

        if v_raw[0] in ("{", "["):
            parts: list[str] = [v_raw]
            _, fdepth, in_s, in_d = _advance_flow_state(v_raw)
            while fdepth > 0:
                if in_s or in_d:
                    if idx >= n:
                        break
                    raw_line = raw_lines[idx]
                    idx += 1
                    cont, fdepth, in_s, in_d = _advance_flow_state(
                        raw_line.lstrip(" "),
                        depth=fdepth,
                        in_single=in_s,
                        in_double=in_d,
                        strip_comment=True,
                    )
                    if cont:
                        parts.append(cont)
                else:
                    nxt = peek()
                    if nxt is None:
                        break
                    cont = nxt[1]
                    idx += 1
                    _, fdepth, in_s, in_d = _advance_flow_state(
                        cont, depth=fdepth, in_single=in_s, in_double=in_d
                    )
                    parts.append(cont)
            rem_depth = max_depth - depth
            if rem_depth <= 0:
                raise ValueError(f"YAML nesting depth exceeds limit ({max_depth})")
            return _parse_flow(" ".join(parts), max_depth=rem_depth)

        if _is_unclosed_quoted(v_raw):
            quote = v_raw[0]
            q_parts: list[str] = [v_raw]
            still_open = True
            while still_open and idx < n:
                raw_line = raw_lines[idx]
                stripped_left = raw_line.lstrip(" ")
                ind = len(raw_line) - len(stripped_left)
                if not stripped_left.strip():
                    idx += 1
                    continue
                if ind <= parent_indent:
                    break
                idx += 1
                cont_text, closed = _scan_quoted_continuation(stripped_left.rstrip("\r\n"), quote)
                if quote == '"' and q_parts[-1].endswith("\\"):
                    prev = q_parts[-1]
                    bs = 0
                    k = len(prev) - 1
                    while k >= 0 and prev[k] == "\\":
                        bs += 1
                        k -= 1
                    if bs % 2 == 1:
                        q_parts[-1] = prev[:-1]
                        q_parts.append(cont_text)
                    else:
                        q_parts.append(" " + cont_text)
                else:
                    q_parts.append(" " + cont_text)
                still_open = not closed
            return _parse_scalar("".join(q_parts))

        return _parse_scalar(v_raw)

    def parse_seq(base_indent: int, depth: int) -> list[Any]:
        nonlocal idx
        check_depth(depth)
        out: list[Any] = []
        while True:
            nxt = peek()
            if nxt is None:
                break
            ind, content = nxt
            if ind != base_indent or not _is_seq_line(content):
                break
            rest = content[2:].strip() if len(content) > 1 else ""
            idx += 1
            if not rest:
                child = peek()
                if child is not None and child[0] > base_indent:
                    out.append(parse_block(child[0], depth + 1))
                else:
                    out.append(None)
                continue
            if _BLOCK_SCALAR_RE.match(rest):
                out.append(parse_block_scalar(rest, base_indent))
                continue
            if rest[0] in ("{", "["):
                out.append(resolve_value(rest, base_indent, depth))
                continue
            if _is_seq_line(rest):
                # Nested inline sequence item: "- - a"
                inner_rest = rest[2:].strip() if len(rest) > 1 else ""
                inner_list: list[Any] = [resolve_value(inner_rest, base_indent + 2, depth + 1)]
                child = peek()
                if child is not None and child[0] > base_indent and _is_seq_line(child[1]):
                    inner_list.extend(parse_seq(child[0], depth + 1))
                out.append(inner_list)
                continue
            kv = _split_key_value(rest)
            if kv is not None:
                k_raw, v_raw = kv
                item_map: dict[str, Any] = {}
                key_str = _parse_key(k_raw)
                item_map[key_str] = resolve_value(v_raw, base_indent + 2, depth + 1)
                child = peek()
                if child is not None and child[0] > base_indent:
                    more = parse_map(child[0], depth + 1)
                    item_map.update(more)
                out.append(item_map)
            else:
                out.append(resolve_value(rest, base_indent, depth))
        return out

    def parse_map(base_indent: int, depth: int) -> dict[str, Any]:
        nonlocal idx
        check_depth(depth)
        out: dict[str, Any] = {}
        while True:
            nxt = peek()
            if nxt is None:
                break
            ind, content = nxt
            if ind < base_indent:
                break
            if ind > base_indent:
                # Skip unexpected over-indented line to guarantee forward progress
                idx += 1
                continue
            if _is_seq_line(content):
                break
            kv = _split_key_value(content)
            if kv is None:
                idx += 1
                continue
            k_raw, v_raw = kv
            key_str = _parse_key(k_raw)
            idx += 1
            out[key_str] = resolve_value(v_raw, base_indent, depth)
        return out

    def parse_block(min_indent: int, depth: int) -> Any:
        check_depth(depth)
        nxt = peek()
        if nxt is None or nxt[0] < min_indent:
            return None
        base_indent, content = nxt
        if _is_seq_line(content):
            return parse_seq(base_indent, depth)
        if content[0] in ("{", "["):
            nonlocal idx
            idx += 1
            return resolve_value(content, base_indent, depth)
        if _split_key_value(content) is not None:
            return parse_map(base_indent, depth)
        idx += 1
        return resolve_value(content, base_indent, depth)

    return parse_block(0, 0)


def parse_yaml_documents(text: str, *, max_depth: int = DEFAULT_MAX_DEPTH) -> list[Any]:
    """Parse a single- or multi-document (``---``) YAML stream into Python values."""
    chunks: list[list[str]] = [[]]
    for line in text.splitlines():
        if not line.startswith((" ", "\t")):
            stripped = line.rstrip()
            if stripped == "---":
                if chunks[-1]:
                    chunks.append([])
                continue
            if stripped.startswith(("--- ", "---\t")):
                if chunks[-1]:
                    chunks.append([])
                remainder = stripped[3:].strip()
                if remainder and not remainder.startswith("#"):
                    chunks[-1].append(remainder)
                continue
            if stripped == "..." or stripped.startswith(("... ", "...\t")):
                if chunks[-1]:
                    chunks.append([])
                continue
        chunks[-1].append(line)

    docs: list[Any] = []
    for chunk in chunks:
        doc = _parse_yaml_chunk(chunk, max_depth=max_depth)
        if doc is not None:
            docs.append(doc)
    return docs


def parse_yaml_mapping(text: str, *, max_depth: int = DEFAULT_MAX_DEPTH) -> dict[str, Any]:
    """Parse a YAML document expected to contain a top-level mapping."""
    docs = parse_yaml_documents(text, max_depth=max_depth)
    if not docs:
        return {}
    first = docs[0]
    if not isinstance(first, dict):
        raise ValueError(f"Expected top-level YAML mapping, got {type(first).__name__}")
    return cast(dict[str, Any], first)


__all__ = ["DEFAULT_MAX_DEPTH", "parse_yaml_documents", "parse_yaml_mapping"]
