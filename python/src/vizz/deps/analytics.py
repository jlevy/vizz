"""Graph analytics and lockfile discovery for ``vizz.deps/1`` dependency graphs.

Computes deduplicated degrees, minimum BFS depth, exact five-scope reachability
(``runtime``, ``dev``, ``build``, ``optional``, ``peer``), exact dominator-based
exclusive subtree weights (``exclusive_subtree_nodes``, ``exclusive_subtree_bytes``),
release age and cool-off audit violations with first-party exemptions, duplicate
versions, peer splits, Tarjan SCC cycles, license distribution, and CVE summaries.
"""

from __future__ import annotations

import fnmatch
from collections import Counter, defaultdict, deque
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from vizz.deps.models import (
    VALID_ECOSYSTEMS,
    VALID_SCOPES,
    DepEdge,
    DepNode,
    DepsGraph,
    DepsOptions,
    Ecosystem,
    EdgeScope,
    SeverityLevel,
    make_purl,
    normalize_pypi_name,
    parse_iso_timestamp,
    parse_purl,
)
from vizz.deps.parsers_node import read_pnpm_cool_off_exemptions
from vizz.deps.parsers_python import read_uv_cool_off_exemptions
from vizz.deps.parsers_rust import read_deny_cool_off_exemptions
from vizz.deps.walk import DEFAULT_SKIP_DIRS, walk_non_ignored_repo

SKIP_DISCOVERY_DIRS: frozenset[str] = DEFAULT_SKIP_DIRS

_LOCKFILE_MAP: dict[str, tuple[Ecosystem, str]] = {
    "Cargo.lock": ("cargo", "cargo"),
    "uv.lock": ("pypi", "uv"),
    "poetry.lock": ("pypi", "poetry"),
    "pdm.lock": ("pypi", "pdm"),
    "pnpm-lock.yaml": ("npm", "pnpm"),
    "package-lock.json": ("npm", "npm"),
    "bun.lock": ("npm", "bun"),
    "yarn.lock": ("npm", "yarn"),
    "lake-manifest.json": ("lean", "lake"),
}

_UNLOCKED_MANIFEST_MAP: dict[str, Ecosystem] = {
    "Cargo.toml": "cargo",
    "pyproject.toml": "pypi",
    "requirements.txt": "pypi",
    "package.json": "npm",
    "lakefile.toml": "lean",
    "lakefile.lean": "lean",
}

_SEVERITY_ORDER: tuple[SeverityLevel, ...] = (
    "CRITICAL",
    "HIGH",
    "MODERATE",
    "LOW",
    "UNKNOWN",
)

_SORTED_ECOSYSTEMS: tuple[Ecosystem, ...] = ("cargo", "lean", "npm", "pypi")


def discover_lockfiles(
    root: Path,
    ecosystems: tuple[Ecosystem, ...] = VALID_ECOSYSTEMS,
    *,
    max_depth: int = 4,
) -> list[tuple[Ecosystem, str, Path]]:
    """Discover lockfiles under ``root`` while skipping build/cache directories.

    Returns deterministically sorted ``(ecosystem, kind, path)`` tuples bounded
    to ``max_depth`` subdirectories beneath ``root``.
    """
    allowed = set(ecosystems)
    resolved_root = root.resolve()
    if resolved_root.is_file():
        hit = _LOCKFILE_MAP.get(resolved_root.name)
        if hit is not None and hit[0] in allowed:
            return [(hit[0], hit[1], resolved_root)]
        return []

    found: list[tuple[str, Ecosystem, str, Path]] = []
    for cur, filenames in walk_non_ignored_repo(
        resolved_root,
        max_depth=max_depth,
        skip_dirs=SKIP_DISCOVERY_DIRS,
    ):
        for fname in filenames:
            spec = _LOCKFILE_MAP.get(fname)
            if spec is None or spec[0] not in allowed:
                continue
            full = cur / fname
            rel_posix = full.relative_to(resolved_root).as_posix()
            found.append((rel_posix, spec[0], spec[1], full))

    found.sort(key=lambda item: (item[0], item[1], item[2]))
    return [(eco, kind, path) for _, eco, kind, path in found]


def discover_unlocked_manifests(
    root: Path,
    ecosystems: tuple[Ecosystem, ...] = VALID_ECOSYSTEMS,
    *,
    max_depth: int = 4,
) -> list[str]:
    """Return sorted relative POSIX paths of unlocked package manifests under ``root``."""
    allowed = set(ecosystems)
    resolved_root = root.resolve()
    if not resolved_root.exists() or not resolved_root.is_dir():
        return []
    found: list[str] = []
    for cur, filenames in walk_non_ignored_repo(
        resolved_root,
        max_depth=max_depth,
        skip_dirs=SKIP_DISCOVERY_DIRS,
    ):
        for fname in filenames:
            eco = _UNLOCKED_MANIFEST_MAP.get(fname)
            if eco is not None and eco in allowed:
                found.append((cur / fname).relative_to(resolved_root).as_posix())
    found.sort()
    return found


def discover_first_party_exemptions(repo_root: Path) -> list[str]:
    """Discover first-party cool-off exemptions across uv, pnpm, and cargo-deny configs.

    Aggregates ``uv.toml`` / ``pyproject.toml`` (``exclude-newer-package``),
    ``pnpm-workspace.yaml`` (``minimumReleaseAgeExclude``), and ``deny.toml``
    cool-off allow/exempt entries into a deduplicated, sorted list of canonical
    unversioned PURLs.
    """
    resolved = repo_root.resolve()
    if not resolved.exists() or not resolved.is_dir():
        return []
    exemptions: set[str] = set()
    exemptions.update(read_uv_cool_off_exemptions(resolved))
    exemptions.update(read_pnpm_cool_off_exemptions(resolved))
    exemptions.update(read_deny_cool_off_exemptions(resolved))
    return sorted(exemptions)


def _effective_active_bytes(node: DepNode) -> int:
    if not node.active_platform:
        return 0
    if node.active_platform_bytes is not None:
        return node.active_platform_bytes
    if node.artifact_bytes is not None:
        return node.artifact_bytes
    return 0


def _compute_exclusive_subtrees(
    roots: list[str],
    nodes: dict[str, DepNode],
    adj: dict[str, list[str]],
) -> tuple[dict[str, int], dict[str, int]]:
    """Compute exact dominator-subtree external node and active-byte counts.

    Uses the iterative Cooper-Harvey-Kennedy dominator algorithm from a virtual
    super-root connected to all workspace roots. A node ``v`` is unreachable from
    roots if ``u`` is removed if and only if ``u`` dominates ``v``.
    """
    super_root = "\x00__SUPER_ROOT__"

    # 1. Iterative DFS postorder from super_root
    visited: set[str] = {super_root}
    postorder: list[str] = []
    stack: list[tuple[str, int]] = [(super_root, 0)]
    root_neighbors = [r for r in roots if r in nodes]

    def neighbors_of(u: str) -> list[str]:
        if u == super_root:
            return root_neighbors
        return adj.get(u, [])

    while stack:
        u, idx = stack[-1]
        nbrs = neighbors_of(u)
        if idx < len(nbrs):
            stack[-1] = (u, idx + 1)
            v = nbrs[idx]
            if v not in visited:
                visited.add(v)
                stack.append((v, 0))
        else:
            stack.pop()
            postorder.append(u)

    rpo = list(reversed(postorder))
    rpo_num: dict[str, int] = {node: i for i, node in enumerate(rpo)}
    reachable = set(rpo)

    # 2. Build predecessor lists restricted to reachable nodes
    preds: dict[str, list[str]] = {u: [] for u in rpo}
    for r in root_neighbors:
        if r in reachable:
            preds[r].append(super_root)
    for u in rpo:
        if u == super_root:
            continue
        for v in adj.get(u, []):
            if v in reachable:
                preds[v].append(u)

    # 3. Cooper-Harvey-Kennedy iterative immediate dominators
    idom: dict[str, str] = {super_root: super_root}

    def intersect(b1: str, b2: str) -> str:
        f1, f2 = b1, b2
        while f1 != f2:
            while rpo_num[f1] > rpo_num[f2]:
                f1 = idom[f1]
            while rpo_num[f2] > rpo_num[f1]:
                f2 = idom[f2]
        return f1

    changed = True
    while changed:
        changed = False
        for b in rpo[1:]:
            processed = [p for p in preds[b] if p in idom]
            if not processed:
                continue
            new_idom = processed[0]
            for p in processed[1:]:
                new_idom = intersect(p, new_idom)
            if idom.get(b) != new_idom:
                idom[b] = new_idom
                changed = True

    # 4. Build dominator tree and sum bottom-up
    dom_children: dict[str, list[str]] = defaultdict(list)
    for node_id, parent_id in idom.items():
        if node_id != super_root:
            dom_children[parent_id].append(node_id)

    bfs_order: list[str] = [super_root]
    q: deque[str] = deque([super_root])
    while q:
        cur = q.popleft()
        for child in dom_children.get(cur, []):
            bfs_order.append(child)
            q.append(child)

    dom_nodes: dict[str, int] = {}
    dom_bytes: dict[str, int] = {}
    for u in reversed(bfs_order):
        if u == super_root:
            continue
        n = nodes[u]
        is_ext = not n.is_root and not n.is_workspace
        c_nodes = 1 if is_ext else 0
        c_bytes = _effective_active_bytes(n) if is_ext else 0
        for child in dom_children.get(u, []):
            c_nodes += dom_nodes.get(child, 0)
            c_bytes += dom_bytes.get(child, 0)
        dom_nodes[u] = c_nodes
        dom_bytes[u] = c_bytes

    return dom_nodes, dom_bytes


def _tarjan_cycles(node_ids: list[str], adj: dict[str, list[str]]) -> list[list[str]]:
    """Find all strongly connected components forming cycles (len >= 2 or self-loop).

    Iterative Tarjan's algorithm avoids Python recursion limits on large graphs.
    """
    index_counter = 0
    indices: dict[str, int] = {}
    lowlink: dict[str, int] = {}
    on_stack: set[str] = set()
    scc_stack: list[str] = []
    cycles: list[list[str]] = []

    for start in node_ids:
        if start in indices:
            continue
        call_stack: list[tuple[str, int]] = [(start, 0)]
        indices[start] = lowlink[start] = index_counter
        index_counter += 1
        scc_stack.append(start)
        on_stack.add(start)

        while call_stack:
            v, nbr_idx = call_stack[-1]
            nbrs = adj.get(v, [])
            if nbr_idx < len(nbrs):
                call_stack[-1] = (v, nbr_idx + 1)
                w = nbrs[nbr_idx]
                if w not in indices:
                    indices[w] = lowlink[w] = index_counter
                    index_counter += 1
                    scc_stack.append(w)
                    on_stack.add(w)
                    call_stack.append((w, 0))
                elif w in on_stack:
                    lowlink[v] = min(lowlink[v], indices[w])
            else:
                call_stack.pop()
                if call_stack:
                    parent = call_stack[-1][0]
                    lowlink[parent] = min(lowlink[parent], lowlink[v])
                if lowlink[v] == indices[v]:
                    comp: list[str] = []
                    while True:
                        w = scc_stack.pop()
                        on_stack.remove(w)
                        comp.append(w)
                        if w == v:
                            break
                    if len(comp) >= 2 or (len(comp) == 1 and comp[0] in adj.get(comp[0], [])):
                        cycles.append(sorted(comp))

    cycles.sort(key=lambda c: (-len(c), c[0]))
    return cycles


def _is_exempt_from_cool_off(node: DepNode, exceptions: tuple[str, ...]) -> bool:
    """Match a node against exact/unversioned PURL, ``<eco>:<name>``, or bare name."""
    if not exceptions:
        return False
    encoded_unversioned = make_purl(node.ecosystem, node.name, "0").rsplit("@", 1)[0]
    purl_unversioned = node.purl.split("#", 1)[0].split("?", 1)[0].rsplit("@", 1)[0]
    raw_unversioned = f"pkg:{node.ecosystem}/{node.name}"
    eco_colon = f"{node.ecosystem}:{node.name}"
    for raw_exc in exceptions:
        exc = raw_exc.strip()
        if not exc:
            continue
        if exc in (
            node.purl,
            purl_unversioned,
            encoded_unversioned,
            raw_unversioned,
            eco_colon,
            node.name,
        ):
            return True
        if "*" in exc and (
            fnmatch.fnmatchcase(purl_unversioned, exc)
            or fnmatch.fnmatchcase(raw_unversioned, exc)
            or fnmatch.fnmatchcase(encoded_unversioned, exc)
            or fnmatch.fnmatchcase(eco_colon, exc)
            or fnmatch.fnmatchcase(node.name, exc)
        ):
            return True
        if exc.startswith("pkg:"):
            try:
                exc_eco, exc_name, exc_ver = parse_purl(exc)
            except ValueError:
                continue
            if (
                exc_eco == node.ecosystem
                and exc_name == node.name
                and (not exc_ver or exc_ver == node.version)
            ):
                return True
            continue
        if node.ecosystem == "pypi":
            if normalize_pypi_name(exc) == node.name:
                return True
            if exc.lower().startswith("pypi:") and normalize_pypi_name(exc[5:]) == node.name:
                return True
    return False


def compute_graph_analytics(
    graph: DepsGraph,
    *,
    options: DepsOptions,
    now: datetime | None = None,
) -> DepsGraph:
    """Deduplicate edges, compute all node-level and summary metrics on ``graph``."""
    nodes = graph.nodes

    # 1. Deduplicate and sort edges restricted to known nodes
    edges_by_key: dict[tuple[str, str, EdgeScope, str, str], DepEdge] = {}
    for edge in graph.edges:
        if edge.source not in nodes or edge.target not in nodes:
            continue
        key = edge.dedup_key()
        prev = edges_by_key.get(key)
        if prev is None:
            edges_by_key[key] = edge
        else:
            if prev.requirement is None and edge.requirement is not None:
                prev.requirement = edge.requirement
            if prev.extra is None and edge.extra is not None:
                prev.extra = edge.extra

    dedup_edges = sorted(edges_by_key.values(), key=lambda e: e.dedup_key())
    graph.edges = dedup_edges

    # 2. Normalize roots
    root_set: set[str] = {r for r in graph.roots if r in nodes}
    for purl, node in nodes.items():
        if node.is_root:
            root_set.add(purl)
    for r in root_set:
        nodes[r].is_root = True
    sorted_roots = sorted(root_set)
    graph.roots = sorted_roots

    # 3. Build adjacency lists and compute distinct-neighbor in_degree / out_degree
    adj_all: dict[str, list[str]] = defaultdict(list)
    adj_edges: dict[str, list[DepEdge]] = defaultdict(list)
    out_neighbors: dict[str, set[str]] = defaultdict(set)
    in_neighbors: dict[str, set[str]] = defaultdict(set)

    for edge in dedup_edges:
        adj_edges[edge.source].append(edge)
        if edge.target not in out_neighbors[edge.source]:
            out_neighbors[edge.source].add(edge.target)
            adj_all[edge.source].append(edge.target)
        in_neighbors[edge.target].add(edge.source)

    for purl, node in nodes.items():
        node.out_degree = len(out_neighbors.get(purl, ()))
        node.in_degree = len(in_neighbors.get(purl, ()))
        node.depth = -1
        node.runtime_reachable = False
        node.scopes = []
        node.exclusive_subtree_nodes = 0
        node.exclusive_subtree_bytes = 0

    # 4. Minimum BFS depth from roots
    depth_q: deque[str] = deque()
    for r in sorted_roots:
        nodes[r].depth = 0
        depth_q.append(r)
    while depth_q:
        u = depth_q.popleft()
        next_depth = nodes[u].depth + 1
        for v in adj_all.get(u, []):
            if nodes[v].depth == -1:
                nodes[v].depth = next_depth
                depth_q.append(v)

    # 5. Exact five-scope reachability and active-platform runtime_reachable
    rt_active: set[str] = set(sorted_roots)
    rt_q: deque[str] = deque(sorted_roots)
    while rt_q:
        u = rt_q.popleft()
        for edge in adj_edges.get(u, []):
            if (
                edge.scope in ("runtime", "optional", "peer")
                and nodes[edge.target].active_platform
                and edge.target not in rt_active
            ):
                rt_active.add(edge.target)
                rt_q.append(edge.target)

    for purl, node in nodes.items():
        node.runtime_reachable = purl in rt_active

    scope_sets: dict[str, set[EdgeScope]] = {p: set() for p in nodes}

    # 5a. Strict runtime pass
    seen_rt: set[str] = set(sorted_roots)
    q_rt: deque[str] = deque(sorted_roots)
    while q_rt:
        u = q_rt.popleft()
        for edge in adj_edges.get(u, []):
            if edge.scope == "runtime" and edge.target not in seen_rt:
                seen_rt.add(edge.target)
                scope_sets[edge.target].add("runtime")
                q_rt.append(edge.target)

    def run_crossed_pass(
        target_scope: EdgeScope,
        pre_allowed: tuple[EdgeScope, ...],
        post_allowed: tuple[EdgeScope, ...],
    ) -> None:
        seen_state: set[tuple[str, bool]] = {(r, False) for r in sorted_roots}
        q_state: deque[tuple[str, bool]] = deque((r, False) for r in sorted_roots)
        while q_state:
            u, crossed = q_state.popleft()
            for edge in adj_edges.get(u, []):
                if not crossed:
                    if edge.scope == target_scope:
                        nxt = (edge.target, True)
                    elif edge.scope in pre_allowed:
                        nxt = (edge.target, False)
                    else:
                        continue
                else:
                    if edge.scope in post_allowed:
                        nxt = (edge.target, True)
                    else:
                        continue
                if nxt not in seen_state:
                    seen_state.add(nxt)
                    if nxt[1] and edge.target not in root_set:
                        scope_sets[edge.target].add(target_scope)
                    q_state.append(nxt)

    # 5b. Optional pass
    run_crossed_pass("optional", ("runtime",), ("runtime", "optional"))
    # 5c. Build pass (build deps reachable from runtime/optional)
    run_crossed_pass("build", ("runtime", "optional"), ("runtime", "optional", "build"))
    # 5d. Dev pass (dev deps and everything pulled in exclusively by dev deps)
    run_crossed_pass("dev", (), ("runtime", "optional", "build", "peer", "dev"))
    # 5e. Peer pass
    run_crossed_pass(
        "peer", ("runtime", "optional", "dev", "build"), ("runtime", "optional", "peer")
    )

    # Fallback for disconnected nodes that still have incoming edges
    for edge in dedup_edges:
        if edge.target not in root_set and not scope_sets[edge.target]:
            scope_sets[edge.target].add(edge.scope)

    for purl, node in nodes.items():
        s = scope_sets[purl]
        node.scopes = [sc for sc in VALID_SCOPES if sc in s]

    # 6. Exclusive subtree weights (exact dominator tree)
    dom_nodes, dom_bytes = _compute_exclusive_subtrees(sorted_roots, nodes, adj_all)
    for purl, node in nodes.items():
        if node.is_root or node.is_workspace:
            node.exclusive_subtree_nodes = 0
            node.exclusive_subtree_bytes = 0
        else:
            node.exclusive_subtree_nodes = dom_nodes.get(purl, 0)
            node.exclusive_subtree_bytes = dom_bytes.get(purl, 0)

    # 7. Release age and supply-chain cool-off audit
    if now is None:
        ref_now = datetime.now(UTC)
    elif now.tzinfo is None:
        ref_now = now.replace(tzinfo=UTC)
    else:
        ref_now = now.astimezone(UTC)

    cool_off_violations: list[dict[str, Any]] = []
    for node in nodes.values():
        dt = parse_iso_timestamp(node.published_at)
        age_days: float | None = None
        if dt is not None:
            age_days = max(0.0, (ref_now - dt).total_seconds() / 86400.0)
            node.release_age_days = round(age_days, 2)
        else:
            node.release_age_days = None

        if (
            not node.is_root
            and not node.is_workspace
            and age_days is not None
            and age_days < float(options.cool_off_days)
            and not _is_exempt_from_cool_off(node, options.first_party_exceptions)
        ):
            cool_off_violations.append(
                {
                    "purl": node.purl,
                    "ecosystem": node.ecosystem,
                    "name": node.name,
                    "version": node.version,
                    "publishedAt": node.published_at,
                    "releaseAgeDays": node.release_age_days,
                    "runtimeReachable": node.runtime_reachable,
                }
            )
    cool_off_violations.sort(key=lambda item: (float(item["releaseAgeDays"]), str(item["purl"])))

    # 8. Partition external vs workspace nodes and compute rollups
    external_nodes = [n for n in nodes.values() if not n.is_root and not n.is_workspace]
    workspace_nodes = [n for n in nodes.values() if n.is_root or n.is_workspace]

    # Duplicate versions and peer splits
    eco_name_groups: dict[tuple[Ecosystem, str], list[DepNode]] = defaultdict(list)
    peer_splits: list[dict[str, Any]] = []
    for n in external_nodes:
        eco_name_groups[(n.ecosystem, n.name)].append(n)
        if n.peer_variants > 1:
            peer_splits.append(
                {
                    "purl": n.purl,
                    "ecosystem": n.ecosystem,
                    "name": n.name,
                    "version": n.version,
                    "peerVariants": n.peer_variants,
                }
            )
    peer_splits.sort(key=lambda item: (-int(item["peerVariants"]), str(item["purl"])))

    duplicate_versions: list[dict[str, Any]] = []
    for (eco, name), group in eco_name_groups.items():
        distinct_vers = sorted({g.version for g in group})
        if len(distinct_vers) >= 2:
            duplicate_versions.append(
                {
                    "ecosystem": eco,
                    "name": name,
                    "versions": distinct_vers,
                    "purls": sorted(g.purl for g in group),
                    "count": len(distinct_vers),
                }
            )
    duplicate_versions.sort(
        key=lambda item: (-int(item["count"]), str(item["ecosystem"]), str(item["name"]))
    )

    # 9. Tarjan SCC cycles
    cycles = _tarjan_cycles(sorted(nodes), adj_all)

    # 10. License distribution
    lic_counter: Counter[str] = Counter()
    for n in external_nodes:
        if n.licenses:
            for lic in n.licenses:
                lic_counter[lic] += 1
        else:
            lic_counter["UNKNOWN"] += 1
    license_distribution = dict(sorted(lic_counter.items(), key=lambda kv: (-kv[1], kv[0])))

    # 11. CVE summary
    unique_adv_ids: set[str] = set(graph.advisories)
    affected_total = 0
    affected_runtime = 0
    affected_dev_only = 0
    for n in nodes.values():
        if n.advisory_ids:
            unique_adv_ids.update(n.advisory_ids)
            affected_total += 1
            if n.runtime_reachable:
                affected_runtime += 1
            else:
                affected_dev_only += 1

    sev_counts: dict[str, int] = {lvl: 0 for lvl in _SEVERITY_ORDER}
    for adv_id in unique_adv_ids:
        adv = graph.advisories.get(adv_id)
        sev = adv.severity if adv is not None else "UNKNOWN"
        sev_counts[sev] = sev_counts.get(sev, 0) + 1

    # 12. Scope counts, byte totals, enrichment percentage, top exclusive subtrees
    runtime_count = sum(1 for n in external_nodes if n.runtime_reachable)
    build_only_count = sum(
        1 for n in external_nodes if not n.runtime_reachable and "build" in n.scopes
    )
    dev_only_count = sum(
        1
        for n in external_nodes
        if not n.runtime_reachable and "dev" in n.scopes and "build" not in n.scopes
    )
    optional_only_count = sum(1 for n in external_nodes if n.scopes == ["optional"])
    inactive_platform_count = sum(1 for n in external_nodes if not n.active_platform)

    total_active_platform_bytes = sum(_effective_active_bytes(n) for n in external_nodes)
    total_lockfile_bytes = sum(n.artifact_bytes or 0 for n in external_nodes)

    enriched_count = sum(
        1
        for n in external_nodes
        if n.published_at is not None
        or bool(n.licenses)
        or n.scorecard_score is not None
        or n.is_default is not None
    )
    enriched_pct = (
        round((enriched_count / len(external_nodes)) * 100.0, 1) if external_nodes else 100.0
    )

    direct_external = [n for n in external_nodes if n.depth == 1]
    subtree_candidates = direct_external if direct_external else external_nodes
    subtree_candidates.sort(
        key=lambda n: (-n.exclusive_subtree_nodes, -n.exclusive_subtree_bytes, n.purl)
    )
    top_exclusive_subtrees = [
        {
            "purl": n.purl,
            "ecosystem": n.ecosystem,
            "name": n.name,
            "version": n.version,
            "depth": n.depth,
            "exclusiveSubtreeNodes": n.exclusive_subtree_nodes,
            "exclusiveSubtreeBytes": n.exclusive_subtree_bytes,
            "runtimeReachable": n.runtime_reachable,
        }
        for n in subtree_candidates[:15]
    ]

    by_ecosystem: dict[str, dict[str, int]] = {}
    for eco in sorted({n.ecosystem for n in nodes.values()}):
        eco_all = [n for n in nodes.values() if n.ecosystem == eco]
        eco_ext = [n for n in external_nodes if n.ecosystem == eco]
        by_ecosystem[eco] = {
            "totalNodes": len(eco_all),
            "externalNodes": len(eco_ext),
            "runtimeNodes": sum(1 for n in eco_ext if n.runtime_reachable),
            "devOnlyNodes": sum(
                1
                for n in eco_ext
                if not n.runtime_reachable and "dev" in n.scopes and "build" not in n.scopes
            ),
            "buildOnlyNodes": sum(
                1 for n in eco_ext if not n.runtime_reachable and "build" in n.scopes
            ),
            "activePlatformBytes": sum(_effective_active_bytes(n) for n in eco_ext),
        }

    # Keep graph-level ecosystems and lockfiles consistent with nodes
    eco_present: set[str] = set(graph.ecosystems) | {n.ecosystem for n in nodes.values()}
    graph.ecosystems = [eco for eco in _SORTED_ECOSYSTEMS if eco in eco_present]
    graph.lockfiles = sorted(
        set(graph.lockfiles) | {lf for n in nodes.values() for lf in n.lockfiles}
    )

    graph.metrics = {
        "totalNodes": len(nodes),
        "externalNodes": len(external_nodes),
        "workspaceNodes": len(workspace_nodes),
        "totalEdges": len(dedup_edges),
        "enrichedPct": enriched_pct,
        "runtimeNodes": runtime_count,
        "devOnlyNodes": dev_only_count,
        "buildOnlyNodes": build_only_count,
        "optionalOnlyNodes": optional_only_count,
        "inactivePlatformNodes": inactive_platform_count,
        "duplicateVersionsCount": len(duplicate_versions),
        "duplicateVersions": duplicate_versions,
        "peerSplitsCount": len(peer_splits),
        "peerSplits": peer_splits,
        "coolOffWindowDays": options.cool_off_days,
        "firstPartyExceptions": list(options.first_party_exceptions),
        "coolOffViolationsCount": len(cool_off_violations),
        "coolOffViolations": cool_off_violations,
        "cyclesCount": len(cycles),
        "cycles": cycles,
        "licenseDistribution": license_distribution,
        "cveSummary": {
            "uniqueAdvisories": len(unique_adv_ids),
            "affectedPackagesTotal": affected_total,
            "affectedPackagesRuntime": affected_runtime,
            "affectedPackagesDevOnly": affected_dev_only,
            "bySeverity": sev_counts,
        },
        "topExclusiveSubtrees": top_exclusive_subtrees,
        "totalActivePlatformBytes": total_active_platform_bytes,
        "totalLockfileBytes": total_lockfile_bytes,
        "byEcosystem": by_ecosystem,
        "compileTimeRiskCounts": {
            "procMacro": sum(1 for n in external_nodes if n.proc_macro),
            "customBuild": sum(1 for n in external_nodes if n.custom_build),
            "hasInstallScript": sum(1 for n in external_nodes if n.has_install_script),
        },
    }
    lean_toolchains = sorted({n.lean_toolchain for n in nodes.values() if n.lean_toolchain})
    if lean_toolchains:
        graph.metrics["leanToolchains"] = lean_toolchains
    return graph


__all__ = [
    "SKIP_DISCOVERY_DIRS",
    "compute_graph_analytics",
    "discover_first_party_exemptions",
    "discover_lockfiles",
    "discover_unlocked_manifests",
]
