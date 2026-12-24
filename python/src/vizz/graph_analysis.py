"""Directed dependency graph analysis: Tarjan SCC, DAG layers, bow-tie shells, and watersheds."""

from __future__ import annotations

from collections import deque
from collections.abc import Sequence
from collections.abc import Set as AbstractSet
from typing import Any, TypedDict


class BowtieWatershedResult(TypedDict):
    """Topological layers, cycle flags, bow-tie shells, and transitive watershed mass."""

    layers: list[int]
    inCycle: list[int]
    shells: list[str]
    hops: list[int]
    wsInCnt: list[int]
    wsInLoc: list[int]
    wsOutCnt: list[int]
    cycleEdgeCount: int
    nucleusCount: int


def tarjan_scc(n_count: int, out_adj: Sequence[Sequence[int]]) -> list[list[int]]:
    """Compute strongly connected components using iterative Tarjan's algorithm.

    Nodes are indexed ``0..n_count - 1``. Returns components in reverse topological
    order (sink SCCs first) without hitting Python's recursion limit on deep graphs.
    """
    if n_count < 0:
        raise ValueError(f"n_count must be non-negative, got {n_count}")
    if len(out_adj) < n_count:
        raise ValueError(f"out_adj length {len(out_adj)} is smaller than n_count {n_count}")
    if n_count == 0:
        return []

    idx_counter = 0
    indices = [-1] * n_count
    lowlink = [0] * n_count
    on_stack = [False] * n_count
    tarjan_stack: list[int] = []
    sccs: list[list[int]] = []

    for start in range(n_count):
        if indices[start] != -1:
            continue
        call_stack: list[tuple[int, int]] = [(start, 0)]
        indices[start] = lowlink[start] = idx_counter
        idx_counter += 1
        tarjan_stack.append(start)
        on_stack[start] = True
        while call_stack:
            v, ei = call_stack[-1]
            if ei < len(out_adj[v]):
                call_stack[-1] = (v, ei + 1)
                w = out_adj[v][ei]
                if w < 0 or w >= n_count:
                    raise ValueError(f"Neighbor index {w} out of range [0, {n_count}) for node {v}")
                if indices[w] == -1:
                    indices[w] = lowlink[w] = idx_counter
                    idx_counter += 1
                    tarjan_stack.append(w)
                    on_stack[w] = True
                    call_stack.append((w, 0))
                elif on_stack[w] and indices[w] < lowlink[v]:
                    lowlink[v] = indices[w]
            else:
                call_stack.pop()
                if call_stack:
                    pv = call_stack[-1][0]
                    if lowlink[v] < lowlink[pv]:
                        lowlink[pv] = lowlink[v]
                if lowlink[v] == indices[v]:
                    comp: list[int] = []
                    while True:
                        w = tarjan_stack.pop()
                        on_stack[w] = False
                        comp.append(w)
                        if w == v:
                            break
                    sccs.append(comp)

    return sccs


def compute_condensation_layers(
    n_scc: int,
    comp_out: Sequence[AbstractSet[int]],
    comp_in: Sequence[AbstractSet[int]],
) -> tuple[list[int], list[int]]:
    """Compute longest-path DAG layer depth and bottom-up topological order on an SCC DAG.

    Sink components with zero outgoing dependencies sit at layer ``0`` (bedrock);
    callers sit at ``1 + max(dep_layer)``. Raises ``ValueError`` if inputs have
    invalid lengths, out-of-range/inconsistent component IDs, or contain a cycle.
    """
    if n_scc < 0:
        raise ValueError(f"n_scc must be non-negative, got {n_scc}")
    if len(comp_out) != n_scc:
        raise ValueError(f"comp_out length {len(comp_out)} must match n_scc {n_scc}")
    if len(comp_in) != n_scc:
        raise ValueError(f"comp_in length {len(comp_in)} must match n_scc {n_scc}")
    if n_scc == 0:
        return [], []

    for c in range(n_scc):
        for dep in comp_out[c]:
            if dep < 0 or dep >= n_scc:
                raise ValueError(
                    f"comp_out[{c}] contains out-of-range component id {dep} (n_scc={n_scc})"
                )
            if c not in comp_in[dep]:
                raise ValueError(
                    f"Inconsistent condensation graph: {dep} in comp_out[{c}] "
                    f"but {c} missing from comp_in[{dep}]"
                )
        for parent in comp_in[c]:
            if parent < 0 or parent >= n_scc:
                raise ValueError(
                    f"comp_in[{c}] contains out-of-range component id {parent} (n_scc={n_scc})"
                )
            if c not in comp_out[parent]:
                raise ValueError(
                    f"Inconsistent condensation graph: {parent} in comp_in[{c}] "
                    f"but {c} missing from comp_out[{parent}]"
                )

    comp_layer = [-1] * n_scc
    indeg_out = [len(comp_out[c]) for c in range(n_scc)]
    q: deque[int] = deque(c for c in range(n_scc) if indeg_out[c] == 0)
    topo_order: list[int] = []
    for c in q:
        comp_layer[c] = 0
    while q:
        c = q.popleft()
        topo_order.append(c)
        for parent in comp_in[c]:
            if comp_layer[parent] < comp_layer[c] + 1:
                comp_layer[parent] = comp_layer[c] + 1
            indeg_out[parent] -= 1
            if indeg_out[parent] == 0:
                q.append(parent)
    if len(topo_order) != n_scc:
        raise ValueError(
            f"Condensation graph contains a cycle: resolved {len(topo_order)} of {n_scc} components"
        )
    return comp_layer, topo_order


def classify_bowtie_shells(
    n_count: int,
    out_adj: Sequence[Sequence[int]],
    in_adj: Sequence[Sequence[int]],
    nucleus: AbstractSet[int],
) -> tuple[list[str], list[int]]:
    """Classify nodes into bow-tie shells around ``nucleus`` via directed BFS hops.

    Shells correspond to the classical bow-tie decomposition:
    - ``"nucleus"``: core SCC / bottleneck spine (hop 0)
    - ``"west"``: IN shell — nodes that transitively depend on ``nucleus``
    - ``"east"``: OUT shell — nodes transitively depended on by ``nucleus``
    - ``"tendril"``: connected nodes outside IN/OUT/nucleus (hop 2)
    - ``"satellite"``: disconnected 0-edge nodes (hop 3)
    """
    if n_count < 0:
        raise ValueError(f"n_count must be non-negative, got {n_count}")
    if len(out_adj) < n_count:
        raise ValueError(f"out_adj length {len(out_adj)} is smaller than n_count {n_count}")
    if len(in_adj) < n_count:
        raise ValueError(f"in_adj length {len(in_adj)} is smaller than n_count {n_count}")
    for u in nucleus:
        if u < 0 or u >= n_count:
            raise ValueError(f"Nucleus node id {u} out of range [0, {n_count})")
    for u in range(n_count):
        for nb in out_adj[u]:
            if nb < 0 or nb >= n_count:
                raise ValueError(
                    f"out_adj[{u}] contains out-of-range node id {nb} (n_count={n_count})"
                )
        for nb in in_adj[u]:
            if nb < 0 or nb >= n_count:
                raise ValueError(
                    f"in_adj[{u}] contains out-of-range node id {nb} (n_count={n_count})"
                )
    if n_count == 0:
        return [], []

    def _bfs_hops(adj_list: Sequence[Sequence[int]]) -> dict[int, int]:
        dist: dict[int, int] = {}
        bq: deque[int] = deque()
        for u in nucleus:
            for nb in adj_list[u]:
                if nb not in nucleus and nb not in dist:
                    dist[nb] = 1
                    bq.append(nb)
        while bq:
            u = bq.popleft()
            for nb in adj_list[u]:
                if nb not in nucleus and nb not in dist:
                    dist[nb] = dist[u] + 1
                    bq.append(nb)
        return dist

    west_hop = _bfs_hops(in_adj)
    east_hop = _bfs_hops(out_adj)

    shells: list[str] = []
    hops: list[int] = []
    for u in range(n_count):
        if u in nucleus:
            shells.append("nucleus")
            hops.append(0)
        elif u in west_hop and u not in east_hop:
            shells.append("west")
            hops.append(west_hop[u])
        elif u in east_hop and u not in west_hop:
            shells.append("east")
            hops.append(east_hop[u])
        elif u in west_hop and u in east_hop:
            shells.append("west" if west_hop[u] <= east_hop[u] else "east")
            hops.append(min(west_hop[u], east_hop[u]))
        elif len(in_adj[u]) > 0 or len(out_adj[u]) > 0:
            shells.append("tendril")
            hops.append(2)
        else:
            shells.append("satellite")
            hops.append(3)
    return shells, hops


def compute_bowtie_watershed(
    n_count: int,
    edges: Sequence[dict[str, Any]],
    locs: Sequence[int],
    is_dag: bool = False,
) -> BowtieWatershedResult:
    """Compute Tarjan SCC condensation, DAG layers, bow-tie shells, and transitive watersheds.

    Each edge dict in ``edges`` must carry integer endpoints ``"f"`` (caller/importer)
    and ``"t"`` (dependency/target). As a side effect matching the atlas dataset format,
    each edge dict is annotated in place with ``"cyc"`` (``1`` when both endpoints belong
    to the same multi-node SCC, else ``0``). Parallel duplicate edges are deduplicated
    for adjacency scoring and ``cycleEdgeCount``.
    """
    if n_count < 0:
        raise ValueError(f"n_count must be non-negative, got {n_count}")
    if len(locs) != n_count:
        raise ValueError(f"locs length {len(locs)} must match n_count {n_count}")

    endpoints: list[tuple[int, int]] = []
    for e in edges:
        u = int(e["f"])
        v = int(e["t"])
        if u < 0 or u >= n_count or v < 0 or v >= n_count:
            raise ValueError(f"Edge endpoint out of range [0, {n_count}): ({u}, {v})")
        endpoints.append((u, v))

    if n_count == 0:
        return {
            "layers": [],
            "inCycle": [],
            "shells": [],
            "hops": [],
            "wsInCnt": [],
            "wsInLoc": [],
            "wsOutCnt": [],
            "cycleEdgeCount": 0,
            "nucleusCount": 0,
        }

    out_adj: list[list[int]] = [[] for _ in range(n_count)]
    in_adj: list[list[int]] = [[] for _ in range(n_count)]
    seen_pairs: set[tuple[int, int]] = set()
    for u, v in endpoints:
        if u != v and (u, v) not in seen_pairs:
            seen_pairs.add((u, v))
            out_adj[u].append(v)
            in_adj[v].append(u)

    sccs = tarjan_scc(n_count, out_adj)
    scc_of = [0] * n_count
    scc_size = [len(c) for c in sccs]
    for cid, comp in enumerate(sccs):
        for u in comp:
            scc_of[u] = cid

    n_scc = len(sccs)
    comp_out: list[set[int]] = [set() for _ in range(n_scc)]
    comp_in: list[set[int]] = [set() for _ in range(n_scc)]
    seen_cycle_pairs: set[tuple[int, int]] = set()
    cycle_edge_count = 0
    for e, (u, v) in zip(edges, endpoints, strict=True):
        cu = scc_of[u]
        cv = scc_of[v]
        if cu == cv:
            e["cyc"] = 1 if scc_size[cu] > 1 else 0
            if e["cyc"] and (u, v) not in seen_cycle_pairs:
                seen_cycle_pairs.add((u, v))
                cycle_edge_count += 1
        else:
            e["cyc"] = 0
            comp_out[cu].add(cv)
            comp_in[cv].add(cu)

    comp_layer, topo_order = compute_condensation_layers(n_scc, comp_out, comp_in)

    comp_loc = [sum(locs[u] for u in comp) for comp in sccs]
    comp_cnt = [len(comp) for comp in sccs]

    drain_sets: list[set[int]] = [{c} for c in range(n_scc)]
    for c in reversed(topo_order):
        for dep in comp_out[c]:
            drain_sets[dep].update(drain_sets[c])

    prereq_sets: list[set[int]] = [{c} for c in range(n_scc)]
    for c in topo_order:
        for parent in comp_in[c]:
            prereq_sets[parent].update(prereq_sets[c])

    ws_in_cnt = [sum(comp_cnt[x] for x in drain_sets[scc_of[u]]) - 1 for u in range(n_count)]
    ws_in_loc = [sum(comp_loc[x] for x in drain_sets[scc_of[u]]) for u in range(n_count)]
    ws_out_cnt = [sum(comp_cnt[x] for x in prereq_sets[scc_of[u]]) - 1 for u in range(n_count)]

    nucleus: set[int] = set()
    if not is_dag:
        biggest_cid = max(range(n_scc), key=lambda c: scc_size[c])
        if scc_size[biggest_cid] >= 4:
            nucleus.update(sccs[biggest_cid])
        else:
            nucleus.update(
                sorted(
                    range(n_count),
                    key=lambda u: ws_in_cnt[u] + len(in_adj[u]) * 3,
                    reverse=True,
                )[:16]
            )
    else:
        scored = sorted(
            range(n_count),
            key=lambda u: (ws_in_cnt[u] + 1) * (ws_out_cnt[u] + 1),
            reverse=True,
        )
        nucleus.update(scored[: max(18, n_count // 10)])

    shells, hops = classify_bowtie_shells(n_count, out_adj, in_adj, nucleus)

    return {
        "layers": [comp_layer[scc_of[u]] for u in range(n_count)],
        "inCycle": [1 if scc_size[scc_of[u]] > 1 else 0 for u in range(n_count)],
        "shells": shells,
        "hops": hops,
        "wsInCnt": ws_in_cnt,
        "wsInLoc": ws_in_loc,
        "wsOutCnt": ws_out_cnt,
        "cycleEdgeCount": cycle_edge_count,
        "nucleusCount": len(nucleus),
    }
