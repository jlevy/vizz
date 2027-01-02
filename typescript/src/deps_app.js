// Cross-Ecosystem Dependency Workbench Runtime — Hero Transitive Flow Graph,
// Unified Filter Bar, Integrated Reverse Root-Path Inspector, Single Active
// Secondary Lens Switcher (Treemap, Matrix, Terrain, Radial, Tree & Paths),
// TooltipDock Cards, Cycle Inspector, ⌘K Search, and Standalone + Embeddable
// (Dossier Band 08) Mount API.
// Zero-dependency ES2020 UMD/CJS module (`window.VizzDepsApp` / `module.exports`).
(function () {
  "use strict";

  const hasReq =
    typeof require === "function" && typeof module !== "undefined" && !!module.exports;

  function loadOptional(relPath, globalName) {
    let mod = (typeof window !== "undefined" && window[globalName]) || null;
    if (!mod && hasReq) {
      try {
        mod = require(relPath);
      } catch (_err) {
        mod = null;
      }
    }
    return mod;
  }

  const DEFAULT_VC = loadOptional("./viz_canvas.js", "VizCanvas");
  const DEFAULT_PR = loadOptional("./plate_registry.js", "PlateRegistry");
  const DEFAULT_TD = loadOptional("./tooltip_dock.js", "TooltipDock");
  const DEFAULT_AS = loadOptional("./atlas_shell.js", "AtlasShell");
  const DEFAULT_DP = loadOptional("./deps_plates.js", "VizzDepsPlates");

  const SCOPE_PRIORITY = Object.freeze({
    runtime: 0,
    optional: 1,
    peer: 2,
    build: 3,
    dev: 4,
  });

  const BAND_DEFS = Object.freeze([
    { id: "runtime", label: "Runtime" },
    { id: "optional_peer", label: "Optional / Peer" },
    { id: "build", label: "Build / Proc-Macro" },
    { id: "dev", label: "Dev-Only" },
  ]);

  const SEVERITY_RANK = Object.freeze({
    CRITICAL: 4,
    HIGH: 3,
    MODERATE: 2,
    MEDIUM: 2,
    LOW: 1,
    UNKNOWN: 0,
    NONE: -1,
  });

  // ── Pure Safety & Formatting Helpers ─────────────────────────────────────

  function hasOwn(obj, key) {
    return obj !== null && typeof obj === "object" && Object.prototype.hasOwnProperty.call(obj, key);
  }

  function fallbackEscHtml(raw) {
    return String(raw == null ? "" : raw)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getEsc(VC) {
    return VC && typeof VC.escHtml === "function" ? VC.escHtml : fallbackEscHtml;
  }

  function getSafeColor(VC) {
    if (VC && typeof VC.safeCssColor === "function") return VC.safeCssColor;
    return (raw, fb) => {
      const s = typeof raw === "string" ? raw.trim() : "";
      if (/^#[0-9a-fA-F]{3,8}$/.test(s) || /^var\(--[a-zA-Z0-9_-]+\)$/.test(s)) return s;
      return fb || "var(--text-muted)";
    };
  }

  /**
   * Strict external URL sanitizer: permits ONLY `https://` and `http://` URLs.
   * Rejects `javascript:`, `data:`, `vbscript:`, control characters, quotes, and HTML delimiters.
   */
  function safeExternalUrl(raw) {
    if (typeof raw !== "string") return null;
    const s = raw.trim();
    if (!s || s.length > 2048 || /[\x00-\x1f\x7f\s"'<>`\\]/.test(s)) return null;
    if (!/^https?:\/\/[^\s"'<>]+$/i.test(s)) return null;
    try {
      const parsed = new URL(s);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
      return parsed.href;
    } catch (_err) {
      return null;
    }
  }

  function cmpText(a, b) {
    const x = String(a == null ? "" : a);
    const y = String(b == null ? "" : b);
    return x < y ? -1 : x > y ? 1 : 0;
  }

  function fmtBytes(n) {
    const v = Math.max(0, Number(n) || 0);
    if (v <= 0) return "0 B";
    if (v < 1024) return `${Math.round(v)} B`;
    if (v < 1024 * 1024) {
      const kb = v / 1024;
      return `${kb >= 100 ? Math.round(kb) : kb.toFixed(1)} KB`;
    }
    if (v < 1024 * 1024 * 1024) {
      const mb = v / (1024 * 1024);
      return `${mb >= 100 ? Math.round(mb) : mb.toFixed(1)} MB`;
    }
    return `${(v / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  }

  function fmtNum(n) {
    const v = Math.round(Number(n) || 0);
    return v.toLocaleString("en-US");
  }

  const GIT_SHA40_RE = /^[0-9a-f]{40}$/i;

  function isGitCommitSha(ver) {
    return typeof ver === "string" && GIT_SHA40_RE.test(ver.trim());
  }

  /**
   * Compact display formatter for dependency versions: shortens 40-char hex git
   * commit SHAs (e.g. Lean 4 / Lake pinned revs) to 12 chars while leaving
   * regular semver/tag version strings unchanged.
   */
  function formatDepVersion(ver) {
    if (ver == null) return "";
    const s = String(ver);
    const trimmed = s.trim();
    return GIT_SHA40_RE.test(trimmed) ? trimmed.slice(0, 12) : s;
  }

  function collectPayloadEcosystems(payload) {
    const seen = new Set();
    const ordered = [];
    const add = (eco) => {
      if (typeof eco !== "string") return;
      const trimmed = eco.trim();
      if (!trimmed || seen.has(trimmed)) return;
      seen.add(trimmed);
      ordered.push(trimmed);
    };
    if (Array.isArray(payload && payload.ecosystems)) {
      for (let i = 0; i < payload.ecosystems.length; i++) add(payload.ecosystems[i]);
    }
    const rawNodes =
      payload && payload.nodes && typeof payload.nodes === "object" ? payload.nodes : null;
    if (rawNodes) {
      const keys = Object.keys(rawNodes).sort();
      for (let i = 0; i < keys.length; i++) {
        const n = rawNodes[keys[i]];
        if (n && typeof n === "object" && n.ecosystem) add(n.ecosystem);
      }
    }
    return ordered;
  }

  function fmtAge(days) {
    if (typeof days !== "number" || !Number.isFinite(days)) return "—";
    if (days < 1) return "<1d";
    if (days < 60) return `${Math.round(days)}d`;
    if (days < 730) return `${Math.round(days / 30)}mo`;
    return `${(days / 365).toFixed(1)}y`;
  }

  function effectiveBytes(node) {
    if (!node || node.activePlatform === false) return 0;
    if (typeof node.activePlatformBytes === "number" && node.activePlatformBytes > 0) {
      return node.activePlatformBytes;
    }
    if (typeof node.artifactBytes === "number" && node.artifactBytes > 0) {
      return node.artifactBytes;
    }
    return 0;
  }

  function getCoolOffWindow(payload) {
    const raw = payload && payload.metrics && payload.metrics.coolOffWindowDays;
    return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? raw : 14;
  }

  const _coolOffSetCache = new WeakMap();

  function getCoolOffViolationSet(payload) {
    if (!payload || typeof payload !== "object") return null;
    if (_coolOffSetCache.has(payload)) return _coolOffSetCache.get(payload);
    const list = payload.metrics && payload.metrics.coolOffViolations;
    if (!Array.isArray(list)) {
      _coolOffSetCache.set(payload, null);
      return null;
    }
    const s = new Set();
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (item && typeof item.purl === "string" && item.purl) s.add(item.purl);
    }
    _coolOffSetCache.set(payload, s);
    return s;
  }

  function isNodeCoolOff(node, payload) {
    if (!node || node.isRoot || node.isWorkspace) return false;
    const violSet = getCoolOffViolationSet(payload);
    if (violSet !== null) {
      return !!(node.purl && violSet.has(node.purl));
    }
    if (typeof node.releaseAgeDays !== "number" || !Number.isFinite(node.releaseAgeDays)) {
      return false;
    }
    return node.releaseAgeDays < getCoolOffWindow(payload);
  }

  function resolveAdvisories(node, payload) {
    if (!node || !Array.isArray(node.advisoryIds) || node.advisoryIds.length === 0) return [];
    const map = payload && payload.advisories && typeof payload.advisories === "object"
      ? payload.advisories
      : {};
    const out = [];
    for (let i = 0; i < node.advisoryIds.length; i++) {
      const id = node.advisoryIds[i];
      if (hasOwn(map, id) && map[id]) {
        out.push(map[id]);
      } else {
        out.push({ id, severity: "UNKNOWN", summary: "", fixedVersions: [] });
      }
    }
    out.sort((a, b) => {
      const ra = SEVERITY_RANK[String(a.severity || "UNKNOWN").toUpperCase()] || 0;
      const rb = SEVERITY_RANK[String(b.severity || "UNKNOWN").toUpperCase()] || 0;
      return rb !== ra ? rb - ra : cmpText(a.id, b.id);
    });
    return out;
  }

  function highestSeverity(advisories) {
    if (!Array.isArray(advisories) || advisories.length === 0) return "NONE";
    let best = "UNKNOWN";
    let bestRank = 0;
    for (let i = 0; i < advisories.length; i++) {
      const raw = String(advisories[i].severity || "UNKNOWN").toUpperCase();
      const sev = raw === "MEDIUM" ? "MODERATE" : raw;
      const r = SEVERITY_RANK[sev] != null ? SEVERITY_RANK[sev] : 0;
      if (r > bestRank) {
        bestRank = r;
        best = sev;
      }
    }
    return best;
  }

  function scopeToBandId(scope, node) {
    if (scope === "runtime") return "runtime";
    if (scope === "optional" || scope === "peer") return "optional_peer";
    if (scope === "build") return "build";
    if (scope === "dev") return "dev";
    if (node && node.runtimeReachable) return "runtime";
    const sc = node && Array.isArray(node.scopes) ? node.scopes : [];
    if (sc.includes("runtime")) return "runtime";
    if (sc.includes("optional") || sc.includes("peer")) return "optional_peer";
    if (sc.includes("build") || (node && (node.procMacro || node.customBuild))) return "build";
    if (sc.includes("dev")) return "dev";
    return "runtime";
  }

  function normalizePayload(payload) {
    if (!payload || typeof payload !== "object") {
      return {
        schema: "vizz.deps/1",
        repoName: "Repository",
        ecosystems: [],
        lockfiles: [],
        roots: [],
        nodes: {},
        edges: [],
        advisories: {},
        metrics: {},
      };
    }
    return payload;
  }

  // ── Pure Helper 1: buildTreeModel(payload, filterOpts) ───────────────────

  function buildTreeModel(rawPayload, filterOpts) {
    const payload = normalizePayload(rawPayload);
    const opts = filterOpts && typeof filterOpts === "object" ? filterOpts : {};
    const nodesMap = new Map();
    const rawNodes = payload.nodes && typeof payload.nodes === "object" ? payload.nodes : {};
    const nodeKeys = Object.keys(rawNodes).sort();

    for (let i = 0; i < nodeKeys.length; i++) {
      const k = nodeKeys[i];
      const n = rawNodes[k];
      if (!n || typeof n !== "object") continue;
      const p = typeof n.purl === "string" && n.purl ? n.purl : k;
      nodesMap.set(p, n);
    }

    const rootSet = new Set();
    if (Array.isArray(payload.roots)) {
      for (let i = 0; i < payload.roots.length; i++) {
        if (nodesMap.has(payload.roots[i])) rootSet.add(payload.roots[i]);
      }
    }
    for (const [p, n] of nodesMap.entries()) {
      if (n.isRoot) rootSet.add(p);
    }
    const roots = Array.from(rootSet).sort();

    // Adjacency and distinct-parent counts across the DAG
    const adjOut = new Map();
    const parentsByTarget = new Map();
    const rawEdges = Array.isArray(payload.edges) ? payload.edges : [];
    for (let i = 0; i < rawEdges.length; i++) {
      const e = rawEdges[i];
      if (!e || !nodesMap.has(e.source) || !nodesMap.has(e.target)) continue;
      if (!adjOut.has(e.source)) adjOut.set(e.source, []);
      adjOut.get(e.source).push(e);
      if (!parentsByTarget.has(e.target)) parentsByTarget.set(e.target, new Set());
      parentsByTarget.get(e.target).add(e.source);
    }
    for (const list of adjOut.values()) {
      list.sort((a, b) => {
        const na = nodesMap.get(a.target);
        const nb = nodesMap.get(b.target);
        const wa = (nb && nb.exclusiveSubtreeNodes) || 0;
        const wb = (na && na.exclusiveSubtreeNodes) || 0;
        if (wa !== wb) return wa - wb;
        return cmpText(na && na.name, nb && nb.name) || cmpText(a.target, b.target);
      });
    }

    // Duplicate versions map: `${eco}:${name}` -> sorted distinct versions[]
    const ecoNameVers = new Map();
    let totalExternalNodes = 0;
    for (const n of nodesMap.values()) {
      if (n.isRoot || n.isWorkspace) continue;
      totalExternalNodes += 1;
      const k = `${n.ecosystem}:${n.name}`;
      if (!ecoNameVers.has(k)) ecoNameVers.set(k, new Set());
      ecoNameVers.get(k).add(n.version);
    }
    const duplicateMap = Object.create(null);
    for (const [k, vSet] of ecoNameVers.entries()) {
      if (vSet.size >= 2) {
        duplicateMap[k] = Array.from(vSet).sort();
      }
    }

    const parentCountMap = Object.create(null);
    for (const [p, pSet] of parentsByTarget.entries()) {
      parentCountMap[p] = pSet.size;
    }

    // Filter predicate
    const ecoFilter =
      opts.ecosystem && opts.ecosystem !== "all"
        ? Array.isArray(opts.ecosystem)
          ? new Set(opts.ecosystem)
          : opts.ecosystem instanceof Set
            ? opts.ecosystem
            : new Set([String(opts.ecosystem)])
        : null;

    const scopeFilter =
      opts.scopes && opts.scopes !== "all"
        ? Array.isArray(opts.scopes)
          ? new Set(opts.scopes)
          : opts.scopes instanceof Set
            ? opts.scopes
            : new Set([String(opts.scopes)])
        : null;

    const riskFilter = opts.risk && opts.risk !== "all" ? String(opts.risk) : null;
    const query = typeof opts.query === "string" ? opts.query.trim().toLowerCase() : "";
    const includeInactive = opts.includeInactivePlatform !== false;
    const maxDepth = typeof opts.maxDepth === "number" && opts.maxDepth > 0 ? opts.maxDepth : 16;
    const hasFilter = !!(ecoFilter || scopeFilter || riskFilter || query || !includeInactive);

    function nodeMatchesSelf(node, edgeScope) {
      if (!includeInactive && node.activePlatform === false) return false;
      if (ecoFilter && !ecoFilter.has(node.ecosystem)) return false;
      if (scopeFilter) {
        const scs = Array.isArray(node.scopes) && node.scopes.length > 0 ? node.scopes : [edgeScope];
        let ok = false;
        for (let i = 0; i < scs.length; i++) {
          if (scopeFilter.has(scs[i])) {
            ok = true;
            break;
          }
        }
        if (!ok && !scopeFilter.has(edgeScope)) return false;
      }
      if (riskFilter) {
        const dupVers = duplicateMap[`${node.ecosystem}:${node.name}`];
        if (riskFilter === "cve" && !(Array.isArray(node.advisoryIds) && node.advisoryIds.length > 0)) {
          return false;
        }
        if (riskFilter === "cooloff" && !isNodeCoolOff(node, payload)) return false;
        if (riskFilter === "duplicates" && !(dupVers && dupVers.length >= 2)) return false;
        if (riskFilter === "compile" && !(node.procMacro || node.customBuild || node.hasInstallScript)) {
          return false;
        }
        if (riskFilter === "yanked" && !(node.yanked || node.deprecated)) return false;
        if (
          riskFilter === "outdated" &&
          !(node.latestVersion && node.latestVersion !== node.version)
        ) {
          return false;
        }
      }
      if (query) {
        const advs = resolveAdvisories(node, payload);
        const hay = [
          node.name,
          node.version,
          node.purl,
          node.ecosystem,
          node.leanToolchain || "",
          ...(Array.isArray(node.licenses) ? node.licenses : []),
          ...advs.map((a) => `${a.id} ${a.summary || ""}`),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    }

    // Collect direct root->external edges (traversing workspace->workspace edges safely)
    const directByBand = {
      runtime: [],
      optional_peer: [],
      build: [],
      dev: [],
    };
    const seenBandDirect = {
      runtime: new Set(),
      optional_peer: new Set(),
      build: new Set(),
      dev: new Set(),
    };

    const wsVisited = new Set();
    const wsQueue = roots.slice();
    for (let i = 0; i < roots.length; i++) wsVisited.add(roots[i]);

    while (wsQueue.length > 0) {
      const wsPurl = wsQueue.shift();
      const out = adjOut.get(wsPurl) || [];
      for (let i = 0; i < out.length; i++) {
        const e = out[i];
        const dst = nodesMap.get(e.target);
        if (!dst) continue;
        if (dst.isRoot || dst.isWorkspace) {
          if (!wsVisited.has(dst.purl)) {
            wsVisited.add(dst.purl);
            wsQueue.push(dst.purl);
          }
          continue;
        }
        const bandId = scopeToBandId(e.scope, dst);
        if (!seenBandDirect[bandId].has(dst.purl)) {
          seenBandDirect[bandId].add(dst.purl);
          directByBand[bandId].push({ edge: e, parentPurl: wsPurl, targetPurl: dst.purl });
        }
      }
    }

    // Fallback: include any external nodes that were not attached to any root (e.g. rootless fixture)
    const anyDirect =
      directByBand.runtime.length +
      directByBand.optional_peer.length +
      directByBand.build.length +
      directByBand.dev.length;
    if (anyDirect === 0 && totalExternalNodes > 0) {
      for (const n of nodesMap.values()) {
        if (n.isRoot || n.isWorkspace) continue;
        const bandId = scopeToBandId(null, n);
        if (!seenBandDirect[bandId].has(n.purl)) {
          seenBandDirect[bandId].add(n.purl);
          directByBand[bandId].push({
            edge: { source: null, target: n.purl, scope: bandId === "optional_peer" ? "optional" : bandId },
            parentPurl: null,
            targetPurl: n.purl,
          });
        }
      }
    }

    const matchedUniquePurls = new Set();

    const bands = BAND_DEFS.map((bDef) => {
      const expandedInBand = new Set();
      const bandUniquePurls = new Set();

      function buildRow(purl, parentPurl, edge, depth, ancestors, pathPrefix) {
        const node = nodesMap.get(purl);
        if (!node) return null;

        const pathKey = pathPrefix ? `${pathPrefix}>${purl}` : purl;
        const isCycleRef = ancestors.has(purl);
        const isDiamondRepeat = !isCycleRef && expandedInBand.has(purl);
        const advs = resolveAdvisories(node, payload);
        const dupVers = duplicateMap[`${node.ecosystem}:${node.name}`] || [];
        const matchedSelf = nodeMatchesSelf(node, edge.scope);
        const children = [];

        if (!isCycleRef && !isDiamondRepeat && depth < maxDepth) {
          expandedInBand.add(purl);
          const nextAnc = new Set(ancestors);
          nextAnc.add(purl);
          const outEdges = adjOut.get(purl) || [];
          const seenTargets = new Set();
          for (let i = 0; i < outEdges.length; i++) {
            const ce = outEdges[i];
            if (seenTargets.has(ce.target)) continue;
            seenTargets.add(ce.target);
            const childNode = nodesMap.get(ce.target);
            if (!childNode || childNode.isRoot || childNode.isWorkspace) continue;
            const childRow = buildRow(ce.target, purl, ce, depth + 1, nextAnc, pathKey);
            if (childRow) children.push(childRow);
          }
        }

        const matchedSubtree = matchedSelf || children.length > 0;
        if (hasFilter && !matchedSubtree) return null;

        bandUniquePurls.add(purl);
        if (matchedSelf) matchedUniquePurls.add(purl);
        let descCount = 0;
        for (let i = 0; i < children.length; i++) {
          descCount += 1 + children[i].descendantCount;
        }

        return {
          id: `${bDef.id}:${pathKey}`,
          bandId: bDef.id,
          purl,
          node,
          parentPurl,
          edgeScope: edge.scope || "runtime",
          requirement: edge.requirement || null,
          condition: edge.condition || null,
          depth,
          isCycleRef,
          isDiamondRepeat,
          sharedCount: Math.max(parentCountMap[purl] || 0, Number(node.inDegree) || 0),
          duplicateVersions: dupVers,
          hasDuplicate: dupVers.length >= 2,
          isCoolOff: isNodeCoolOff(node, payload),
          advisories: advs,
          maxSeverity: highestSeverity(advs),
          matchedSelf,
          children,
          descendantCount: descCount,
        };
      }

      const entries = directByBand[bDef.id] || [];
      const rows = [];
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        const anc = new Set(entry.parentPurl ? [entry.parentPurl] : []);
        const row = buildRow(entry.targetPurl, entry.parentPurl, entry.edge, 1, anc, "");
        if (row) rows.push(row);
      }

      return {
        id: bDef.id,
        label: bDef.label,
        count: bandUniquePurls.size,
        directCount: rows.length,
        rows,
      };
    });

    return {
      totalMatchedNodes: matchedUniquePurls.size,
      totalExternalNodes,
      duplicateMap,
      parentCountMap,
      bands,
    };
  }

  // ── Pure Helper 2: findReversePathsToRoots(payload, targetPurl, maxPaths) ─

  function findReversePathsToRoots(rawPayload, targetPurl, maxPaths) {
    const payload = normalizePayload(rawPayload);
    const limit = typeof maxPaths === "number" && maxPaths > 0 ? Math.floor(maxPaths) : 6;
    if (!targetPurl || typeof targetPurl !== "string") return [];

    const rawNodes = payload.nodes && typeof payload.nodes === "object" ? payload.nodes : {};
    const nodesMap = new Map();
    for (const k of Object.keys(rawNodes)) {
      const n = rawNodes[k];
      if (!n || typeof n !== "object") continue;
      nodesMap.set(n.purl || k, n);
    }
    if (!nodesMap.has(targetPurl)) return [];

    const rootSet = new Set();
    if (Array.isArray(payload.roots)) {
      for (let i = 0; i < payload.roots.length; i++) {
        if (nodesMap.has(payload.roots[i])) rootSet.add(payload.roots[i]);
      }
    }
    for (const [p, n] of nodesMap.entries()) {
      if (n.isRoot) rootSet.add(p);
    }

    if (rootSet.has(targetPurl)) {
      return [
        {
          purls: [targetPurl],
          nodes: [nodesMap.get(targetPurl)],
          edges: [],
          scopes: [],
          hops: 0,
        },
      ];
    }

    // Build incoming adjacency keeping best-priority edge per (source, target) pair
    const incoming = new Map();
    const rawEdges = Array.isArray(payload.edges) ? payload.edges : [];
    for (let i = 0; i < rawEdges.length; i++) {
      const e = rawEdges[i];
      if (!e || !nodesMap.has(e.source) || !nodesMap.has(e.target) || e.source === e.target) {
        continue;
      }
      let bySrc = incoming.get(e.target);
      if (!bySrc) {
        bySrc = new Map();
        incoming.set(e.target, bySrc);
      }
      const prev = bySrc.get(e.source);
      const rankNew = SCOPE_PRIORITY[e.scope] != null ? SCOPE_PRIORITY[e.scope] : 9;
      const rankOld = prev && SCOPE_PRIORITY[prev.scope] != null ? SCOPE_PRIORITY[prev.scope] : 9;
      if (!prev || rankNew < rankOld) {
        bySrc.set(e.source, e);
      }
    }

    // Reverse BFS from targetPurl back to any root in rootSet (guaranteed shortest paths first)
    const results = [];
    const seenPathKeys = new Set();
    const queue = [{ revPurls: [targetPurl], revEdges: [], visited: new Set([targetPurl]) }];
    const MAX_EXPANSIONS = 4000;
    let expansions = 0;

    while (queue.length > 0 && results.length < limit && expansions < MAX_EXPANSIONS) {
      const cur = queue.shift();
      expansions += 1;
      const head = cur.revPurls[cur.revPurls.length - 1];
      const bySrc = incoming.get(head);
      if (!bySrc) continue;

      const sortedParents = Array.from(bySrc.keys()).sort();
      for (let i = 0; i < sortedParents.length; i++) {
        const parentPurl = sortedParents[i];
        if (cur.visited.has(parentPurl)) continue; // strict cycle protection
        const edge = bySrc.get(parentPurl);
        const nextRevPurls = cur.revPurls.concat(parentPurl);
        const nextRevEdges = cur.revEdges.concat(edge);

        if (rootSet.has(parentPurl)) {
          const purls = nextRevPurls.slice().reverse();
          const key = purls.join("->");
          if (!seenPathKeys.has(key)) {
            seenPathKeys.add(key);
            const edges = nextRevEdges.slice().reverse();
            results.push({
              purls,
              nodes: purls.map((p) => nodesMap.get(p)),
              edges,
              scopes: edges.map((e) => e.scope || "runtime"),
              hops: edges.length,
            });
            if (results.length >= limit) break;
          }
        } else {
          const nextVis = new Set(cur.visited);
          nextVis.add(parentPurl);
          queue.push({ revPurls: nextRevPurls, revEdges: nextRevEdges, visited: nextVis });
        }
      }
    }

    results.sort((a, b) => a.hops - b.hops || cmpText(a.purls.join("->"), b.purls.join("->")));
    return results.slice(0, limit);
  }

  // ── Pure Helper 3: buildPackageTooltipSpec(node, payload) ────────────────

  function buildPackageTooltipSpec(node, rawPayload, deps) {
    const payload = normalizePayload(rawPayload);
    const VC = (deps && deps.VizCanvas) || DEFAULT_VC;
    const DP = (deps && deps.DepsPlates) || DEFAULT_DP;
    const esc = getEsc(VC);
    const safeColor = getSafeColor(VC);

    if (!node || typeof node !== "object") {
      return { title: "", path: "", subtitle: "", badges: [], kpis: [], rows: [], safeRepoUrl: null, html: "" };
    }

    const advs = resolveAdvisories(node, payload);
    const coolOff = isNodeCoolOff(node, payload);
    const coolDays = getCoolOffWindow(payload);
    const ecoCol = DP && DP.ECOSYSTEM_COLORS
      ? safeColor(DP.ECOSYSTEM_COLORS.light[node.ecosystem], "var(--accent)")
      : "var(--accent)";

    const rawVer = node.version || "local";
    const verIsSha = isGitCommitSha(rawVer);
    const latestIsSha = isGitCommitSha(node.latestVersion);
    const fmtNonShaVer = (v) => (/^\d/.test(String(v)) ? `v${v}` : String(v));
    const verLabel = verIsSha ? `commit ${formatDepVersion(rawVer)}` : fmtNonShaVer(rawVer);
    const latestLabel = latestIsSha
      ? formatDepVersion(node.latestVersion)
      : fmtNonShaVer(node.latestVersion);
    const verSummary =
      node.latestVersion && node.latestVersion !== node.version
        ? `${verLabel} -> latest ${latestLabel}`
        : verLabel;

    const badges = [
      { label: String(node.ecosystem || "unknown"), tone: "accent", color: ecoCol },
    ];
    const scopes = Array.isArray(node.scopes) ? node.scopes : [];
    for (let i = 0; i < scopes.length; i++) {
      badges.push({
        label: scopes[i],
        tone: scopes[i] === "runtime" ? "accent" : "neutral",
      });
    }
    if (typeof node.releaseAgeDays === "number" && Number.isFinite(node.releaseAgeDays)) {
      badges.push({
        label: coolOff
          ? `${fmtAge(node.releaseAgeDays)} (<${coolDays}d cool-off)`
          : `Age ${fmtAge(node.releaseAgeDays)}`,
        tone: coolOff ? "warn" : "neutral",
      });
    }
    if (typeof node.attestationsVerified === "number" && node.attestationsVerified > 0) {
      badges.push({
        label: `SLSA/PEP 740 Verified (${node.attestationsVerified})`,
        tone: "ok",
      });
    }
    if (node.yanked) badges.push({ label: "Yanked", tone: "danger" });
    if (node.deprecated) badges.push({ label: "Deprecated", tone: "danger" });
    if (node.procMacro) badges.push({ label: "proc-macro", tone: "warn" });
    if (node.customBuild) badges.push({ label: "build.rs", tone: "warn" });
    if (node.hasInstallScript) badges.push({ label: "install-script", tone: "warn" });

    const MAX_HOVER_ADVISORIES = 2;
    for (let i = 0; i < Math.min(advs.length, MAX_HOVER_ADVISORIES); i++) {
      const a = advs[i];
      const sev = String(a.severity || "UNKNOWN").toUpperCase();
      badges.push({
        label: `${a.id} (${sev})`,
        tone: sev === "CRITICAL" || sev === "HIGH" ? "danger" : "warn",
      });
    }
    if (advs.length > MAX_HOVER_ADVISORIES) {
      badges.push({
        label: `+${advs.length - MAX_HOVER_ADVISORIES} more CVEs`,
        tone: "danger",
      });
    }

    const activeB = effectiveBytes(node);
    const dropNodes = Math.max(0, Number(node.exclusiveSubtreeNodes) || 0);
    const dropBytes = Math.max(0, Number(node.exclusiveSubtreeBytes) || 0);
    const hasScore = typeof node.scorecardScore === "number" && Number.isFinite(node.scorecardScore);

    const kpis = [
      {
        label: "Drop Savings",
        value: dropNodes > 0 ? `-${dropNodes} pkg${dropNodes === 1 ? "" : "s"}` : "0 pkgs",
        tone: dropNodes >= 10 ? "warn" : "neutral",
      },
      {
        label: "Active Size",
        value: activeB > 0 ? fmtBytes(activeB) : "—",
        tone: "neutral",
      },
      {
        label: "Fan-In",
        value: `×${Math.max(0, Number(node.inDegree) || 0)}`,
        tone: (node.inDegree || 0) >= 4 ? "accent" : "neutral",
      },
      {
        label: "Scorecard",
        value: hasScore ? `${node.scorecardScore.toFixed(1)}/10` : "—",
        tone: hasScore
          ? node.scorecardScore >= 7
            ? "ok"
            : node.scorecardScore >= 4.5
              ? "warn"
              : "danger"
          : "neutral",
      },
    ];

    const rows = [];
    if (verIsSha) {
      rows.push({ label: "Git Commit", value: rawVer.trim() });
    }
    const leanToolchain =
      typeof node.leanToolchain === "string" && node.leanToolchain.trim() !== ""
        ? node.leanToolchain.trim()
        : "";
    if (leanToolchain) {
      rows.push({ label: "Lean Toolchain", value: leanToolchain });
    }
    const licenses = Array.isArray(node.licenses) && node.licenses.length > 0
      ? node.licenses.join(", ")
      : "UNKNOWN";
    rows.push({ label: "SPDX License", value: licenses });
    rows.push({
      label: "Exclusive Drop-Savings",
      value: `${dropNodes} pkg${dropNodes === 1 ? "" : "s"}${dropBytes > 0 ? ` · ${fmtBytes(dropBytes)}` : ""}`,
    });
    if (hasScore) {
      const filled = Math.max(0, Math.min(10, Math.round(node.scorecardScore)));
      rows.push({
        label: "OpenSSF Scorecard",
        value: `${"█".repeat(filled)}${"░".repeat(10 - filled)} ${node.scorecardScore.toFixed(1)}`,
      });
    }
    for (let i = 0; i < Math.min(advs.length, MAX_HOVER_ADVISORIES); i++) {
      const a = advs[i];
      const fixStr =
        Array.isArray(a.fixedVersions) && a.fixedVersions.length > 0
          ? `Fix: ${a.fixedVersions.join(", ")}`
          : "No fixed version";
      const rawSummary = typeof a.summary === "string" ? a.summary.trim() : "";
      const shortSummary =
        rawSummary.length > 96 ? `${rawSummary.slice(0, 95)}…` : rawSummary;
      rows.push({
        label: `${a.id} [${String(a.severity || "UNKNOWN").toUpperCase()}]`,
        value: fixStr,
        detail: shortSummary,
      });
    }
    if (advs.length > MAX_HOVER_ADVISORIES) {
      rows.push({
        label: "Additional Advisories",
        value: `+${advs.length - MAX_HOVER_ADVISORIES} more (click node to inspect all ${advs.length})`,
      });
    }
    const safeRepoUrl = safeExternalUrl(node.sourceRepo);
    if (safeRepoUrl) {
      rows.push({ label: "Source Repo", value: safeRepoUrl });
    }

    const spec = {
      title: `${node.name || "package"}@${node.version || "local"}`,
      path: node.purl || "",
      subtitle: `${verSummary} · depth ${node.depth != null && node.depth >= 0 ? node.depth : "—"}`,
      badges,
      kpis,
      rows,
      note: node.deprecatedReason || node.description || undefined,
      safeRepoUrl,
    };

    const rendered =
      VC && typeof VC.renderTooltipSpec === "function"
        ? VC.renderTooltipSpec(spec)
        : {
            title: spec.title,
            path: spec.path,
            html: `<div class="ht-secondary">${esc(spec.subtitle)}</div>`,
            titleHtml: esc(spec.title),
            pathHtml: esc(spec.path),
            cardHtml: `<div class="ht-title">${esc(spec.title)}</div><div class="ht-path">${esc(spec.path)}</div>`,
          };

    let extraHtml = "";
    if (hasScore) {
      const pct = Math.max(0, Math.min(100, Math.round(node.scorecardScore * 10)));
      extraHtml += `<div class="deps-weight-bar" style="margin-top:6px" aria-label="Scorecard ${esc(node.scorecardScore.toFixed(1))} out of 10"><div class="deps-weight-fill" style="width:${pct}%"></div></div>`;
    }
    if (safeRepoUrl) {
      extraHtml += `<div style="margin-top:6px"><a class="deps-repo-link" href="${esc(safeRepoUrl)}" target="_blank" rel="noopener noreferrer">Open source repository &rarr;</a></div>`;
    }

    spec.html = rendered.html + extraHtml;
    spec.cardHtml = rendered.cardHtml;
    return spec;
  }

  // ── Pure Helper 4: buildDepsSearchIndex(payload) ─────────────────────────

  function buildDepsSearchIndex(rawPayload) {
    const payload = normalizePayload(rawPayload);
    const items = [];
    const rawNodes = payload.nodes && typeof payload.nodes === "object" ? payload.nodes : {};
    const nodeKeys = Object.keys(rawNodes).sort();
    const coolDays = getCoolOffWindow(payload);

    const purlsByAdv = new Map();
    const purlsByLic = new Map();

    for (let i = 0; i < nodeKeys.length; i++) {
      const k = nodeKeys[i];
      const n = rawNodes[k];
      if (!n || typeof n !== "object") continue;
      const purl = n.purl || k;
      const advIds = Array.isArray(n.advisoryIds) ? n.advisoryIds : [];
      const lics = Array.isArray(n.licenses) && n.licenses.length > 0 ? n.licenses : ["UNKNOWN"];
      const scopes = Array.isArray(n.scopes) ? n.scopes : [];
      const cool = isNodeCoolOff(n, payload);

      const fullVer = n.version || "";
      const shortVer = formatDepVersion(fullVer);
      const leanTc =
        typeof n.leanToolchain === "string" && n.leanToolchain.trim() !== ""
          ? n.leanToolchain.trim()
          : "";

      items.push({
        type: "package",
        id: purl,
        purl,
        ecosystem: n.ecosystem || "unknown",
        name: n.name || "",
        version: fullVer,
        title: `${n.name || ""}@${fullVer}`,
        subtitle: `${n.ecosystem || ""} · ${scopes.join(", ") || (n.isRoot ? "root" : "external")} · ${lics.join(", ")}${leanTc ? ` · ${leanTc}` : ""}`,
        badge: advIds.length > 0 ? `${advIds.length} CVE` : cool ? `<${coolDays}d` : n.ecosystem || "pkg",
        tone: advIds.length > 0 ? "danger" : cool ? "warn" : "neutral",
        keywords: [n.name, fullVer, shortVer, purl, n.ecosystem, leanTc, ...scopes, ...lics, ...advIds]
          .filter(Boolean)
          .join(" ")
          .toLowerCase(),
      });

      for (let j = 0; j < advIds.length; j++) {
        if (!purlsByAdv.has(advIds[j])) purlsByAdv.set(advIds[j], []);
        purlsByAdv.get(advIds[j]).push(purl);
      }
      if (!n.isRoot && !n.isWorkspace) {
        for (let j = 0; j < lics.length; j++) {
          if (!purlsByLic.has(lics[j])) purlsByLic.set(lics[j], []);
          purlsByLic.get(lics[j]).push(purl);
        }
      }
    }

    const rawAdvs = payload.advisories && typeof payload.advisories === "object" ? payload.advisories : {};
    const advKeys = Object.keys(rawAdvs).sort();
    for (let i = 0; i < advKeys.length; i++) {
      const id = advKeys[i];
      const adv = rawAdvs[id];
      if (!adv || typeof adv !== "object") continue;
      const sev = String(adv.severity || "UNKNOWN").toUpperCase();
      const affectedPurls = purlsByAdv.get(id) || [];
      const aliases = Array.isArray(adv.aliases) ? adv.aliases : [];
      const fixedVersions = Array.isArray(adv.fixedVersions) ? adv.fixedVersions : [];
      items.push({
        type: "advisory",
        id,
        advisoryId: id,
        severity: sev,
        affectedPurls,
        fixedVersions,
        title: `${id} (${sev})`,
        subtitle: adv.summary || `${affectedPurls.length} affected package${affectedPurls.length === 1 ? "" : "s"}`,
        badge: sev,
        tone: sev === "CRITICAL" || sev === "HIGH" ? "danger" : "warn",
        keywords: [id, sev, adv.summary || "", ...aliases, ...fixedVersions, ...affectedPurls]
          .filter(Boolean)
          .join(" ")
          .toLowerCase(),
      });
    }

    const licDist =
      payload.metrics && payload.metrics.licenseDistribution && typeof payload.metrics.licenseDistribution === "object"
        ? payload.metrics.licenseDistribution
        : null;
    const licEntries = licDist
      ? Object.entries(licDist)
      : Array.from(purlsByLic.entries()).map(([l, ps]) => [l, ps.length]);

    licEntries.sort((a, b) => Number(b[1]) - Number(a[1]) || cmpText(a[0], b[0]));
    for (let i = 0; i < licEntries.length; i++) {
      const [lic, cnt] = licEntries[i];
      const purls = purlsByLic.get(lic) || [];
      items.push({
        type: "license",
        id: `license:${lic}`,
        license: lic,
        count: Number(cnt) || purls.length,
        purls,
        title: lic,
        subtitle: `SPDX license · ${Number(cnt) || purls.length} package${(Number(cnt) || purls.length) === 1 ? "" : "s"}`,
        badge: `${Number(cnt) || purls.length} pkgs`,
        tone: "neutral",
        keywords: `license spdx ${lic}`.toLowerCase(),
      });
    }

    return items;
  }

  function searchDepsIndex(items, query, limit) {
    const cap = typeof limit === "number" && limit > 0 ? limit : 40;
    const list = Array.isArray(items) ? items : [];
    const q = typeof query === "string" ? query.trim().toLowerCase() : "";
    if (!q) return list.slice(0, cap);
    const terms = q.split(/\s+/).filter(Boolean);
    const matched = [];
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      const hay = it.keywords || `${it.title || ""} ${it.subtitle || ""}`.toLowerCase();
      let ok = true;
      for (let t = 0; t < terms.length; t++) {
        if (!hay.includes(terms[t])) {
          ok = false;
          break;
        }
      }
      if (ok) {
        matched.push(it);
        if (matched.length >= cap) break;
      }
    }
    return matched;
  }

  function renderSearchItemHtml(item, VC) {
    const esc = getEsc(VC || DEFAULT_VC);
    const toneCls =
      item.tone === "danger"
        ? " is-cve"
        : item.tone === "warn"
          ? " is-compile"
          : "";
    return (
      `<button type="button" class="deps-cmdk-item" data-cmdk-type="${esc(item.type)}" data-cmdk-id="${esc(item.id)}">` +
      `<span class="deps-cmdk-item-main">` +
      `<span class="deps-cmdk-item-title">${esc(item.title)}</span>` +
      `<span class="deps-cmdk-item-sub">${esc(item.subtitle)}</span>` +
      `</span>` +
      `<span class="deps-risk-badge${toneCls}">${esc(item.badge || item.type)}</span>` +
      `</button>`
    );
  }

  // ── Plate Metadata & Secondary Lens Definitions ──────────────────────────

  const ALL_SCOPE_IDS = Object.freeze(["runtime", "optional", "peer", "build", "dev"]);

  const PLATE_CARDS = Object.freeze([
    {
      id: "deps_flow",
      num: "00",
      kicker: "Transitive Dependency Graph",
      title: "Left-to-Right Flow (Root → Leaves)",
      hero: true,
      controls: "flow",
      legend: "Hover for root→leaf cone · Click to pin",
    },
    {
      id: "deps_treemap",
      num: "01",
      kicker: "Analytical Lens · Mass",
      title: "Mass Treemap",
      controls: "treemap",
      legend: "Click ecosystem or owner headers to drill · Hatched tiles = dev-only · Red dot = CVE",
    },
    {
      id: "deps_matrix",
      num: "02",
      kicker: "Analytical Lens · Coupling",
      title: "Direct × Shared-Hub Coupling Matrix",
      controls: "matrix",
      legend: "Log-intensity OKLCH cells · Brackets highlight multi-version splits · Crimson = vulnerable hub",
    },
    {
      id: "deps_terrain",
      num: "03",
      kicker: "Analytical Lens · Age & Risk",
      title: "Supply-Chain Age & Risk Terrain",
      controls: "terrain",
      legend: (coolDays) =>
        `KDE density contours · Diamond = CVE · Triangle = <${coolDays}d cool-off · Circle = healthy`,
    },
    {
      id: "deps_radial",
      num: "04",
      kicker: "Analytical Lens · Radial",
      title: "5-Ring Radial Dependency Tree",
      controls: "radial",
      legend: (coolDays) =>
        `Rings: Ecosystem · Scope · License · Age/<${coolDays}d · CVE/Scorecard · Chords = duplicate versions`,
    },
    {
      id: "deps_bowtie",
      num: "05",
      kicker: "Analytical Lens · Gravity",
      title: "Bow-Tie Gravity Well & Blast Radius",
      controls: "bowtie",
      legend: "Hover any package to preview exclusive drop-savings & shortest CVE path",
    },
    {
      id: "deps_watershed",
      num: "06",
      kicker: "Analytical Lens · Watershed",
      title: "Watershed Basins & 4-Axis Hive Plot",
      controls: "watershed",
      legend: "Toggle Watershed chokepoint channels vs 4-Axis Hive topology",
    },
  ]);

  const PLATE_META_BY_ID = Object.freeze(
    Object.fromEntries(PLATE_CARDS.map((card) => [card.id, card]))
  );

  const SECONDARY_LENSES = Object.freeze([
    { id: "deps_treemap", label: "Mass Treemap", kind: "plate" },
    { id: "deps_matrix", label: "Coupling Matrix", kind: "plate" },
    { id: "deps_terrain", label: "Age & Risk Terrain", kind: "plate" },
    { id: "deps_radial", label: "Radial Rings", kind: "plate" },
    { id: "deps_tree", label: "Tree & Paths", kind: "tree" },
  ]);

  function getNoLockfileWarning(payload) {
    const m = (payload && payload.metrics) || {};
    const extNodes = Number(m.externalNodes) || 0;
    const rawNodes = payload && payload.nodes && typeof payload.nodes === "object" ? payload.nodes : null;
    const nodeCount = rawNodes ? Object.keys(rawNodes).length : 0;
    const lockCount = Array.isArray(payload && payload.lockfiles) ? payload.lockfiles.length : 0;
    if (extNodes === 0 && nodeCount === 0 && lockCount === 0) {
      if (Array.isArray(payload && payload.warnings) && payload.warnings.length > 0 && payload.warnings[0]) {
        return String(payload.warnings[0]);
      }
      return "No supported lockfiles (Cargo.lock, uv.lock, poetry.lock, pdm.lock, pnpm-lock.yaml, package-lock.json, bun.lock, yarn.lock, lake-manifest.json) were found in this repository.";
    }
    return null;
  }

  function computeKpiStats(payload) {
    const m = (payload && payload.metrics) || {};
    const rawNodes = payload && payload.nodes && typeof payload.nodes === "object" ? payload.nodes : {};
    const rawEdges = Array.isArray(payload && payload.edges) ? payload.edges : [];
    const directPurls = new Set();
    const ages = [];
    let countedCoolOff = 0;

    for (let i = 0; i < rawEdges.length; i++) {
      const e = rawEdges[i];
      if (!e || !hasOwn(rawNodes, e.source) || !hasOwn(rawNodes, e.target)) continue;
      const src = rawNodes[e.source];
      const dst = rawNodes[e.target];
      if (src && (src.isRoot || src.isWorkspace) && dst && !dst.isRoot && !dst.isWorkspace) {
        directPurls.add(dst.purl || e.target);
      }
    }

    const keys = Object.keys(rawNodes);
    for (let i = 0; i < keys.length; i++) {
      const n = rawNodes[keys[i]];
      if (!n || typeof n !== "object" || n.isRoot || n.isWorkspace) continue;
      const purl = n.purl || keys[i];
      if (n.depth === 1) directPurls.add(purl);
      if (typeof n.releaseAgeDays === "number" && Number.isFinite(n.releaseAgeDays)) {
        ages.push(n.releaseAgeDays < 0 ? 0 : n.releaseAgeDays);
      }
      if (isNodeCoolOff(n, payload)) countedCoolOff += 1;
    }

    ages.sort((a, b) => a - b);
    let medianAgeDays = null;
    if (ages.length > 0) {
      const mid = ages.length >> 1;
      medianAgeDays = ages.length % 2 === 1 ? ages[mid] : (ages[mid - 1] + ages[mid]) * 0.5;
    }

    const directCount =
      typeof m.directNodes === "number" && Number.isFinite(m.directNodes)
        ? m.directNodes
        : directPurls.size;
    const coolOffCount =
      typeof m.coolOffViolationsCount === "number" && Number.isFinite(m.coolOffViolationsCount)
        ? m.coolOffViolationsCount
        : countedCoolOff;
    const cyclesCount =
      typeof m.cyclesCount === "number" && Number.isFinite(m.cyclesCount)
        ? m.cyclesCount
        : Array.isArray(m.cycles)
          ? m.cycles.length
          : 0;

    return {
      directCount,
      medianAgeDays,
      agedCount: ages.length,
      coolOffCount,
      cyclesCount,
    };
  }

  // ── Interactive Workbench Mount API (Standalone + Dossier Band 08) ───────

  function mountDepsWorkbench(container, initialPayload, opts) {
    if (!container) throw new TypeError("mountDepsWorkbench requires a container element");
    const o = opts && typeof opts === "object" ? opts : {};
    const doc = o.doc || container.ownerDocument || (typeof document !== "undefined" ? document : null);
    const win = o.win || (doc && doc.defaultView) || (typeof window !== "undefined" ? window : null);
    const VC = o.VizCanvas || DEFAULT_VC;
    const PR = o.PlateRegistry || DEFAULT_PR;
    const TD = o.TooltipDock || DEFAULT_TD;
    const AS = o.AtlasShell || DEFAULT_AS;
    const DP = o.DepsPlates || DEFAULT_DP;
    const esc = getEsc(VC);

    let payload = normalizePayload(initialPayload);
    let disposed = false;
    const cleanups = [];

    function on(el, type, fn) {
      if (!el || typeof el.addEventListener !== "function") return;
      el.addEventListener(type, fn);
      cleanups.push(() => {
        if (typeof el.removeEventListener === "function") el.removeEventListener(type, fn);
      });
    }

    // Theme controller (use caller-supplied or create lightweight controller)
    let ownedThemeCtrl = false;
    let themeCtrl = o.themeCtrl || null;
    if (!themeCtrl && AS && typeof AS.createThemeController === "function" && doc) {
      themeCtrl = AS.createThemeController({
        doc,
        storageKey: o.standalone !== false ? "vizz-theme" : null,
      });
      ownedThemeCtrl = true;
    }

    function readPalette() {
      if (themeCtrl && typeof themeCtrl.readPalette === "function") {
        return themeCtrl.readPalette();
      }
      if (AS && AS.DEFAULT_PALETTES) return AS.DEFAULT_PALETTES.light;
      return {
        isDark: false,
        bg: "#fafafa",
        surface: "#ffffff",
        surfaceRaised: "#f9fafb",
        border: "#e3e3e3",
        borderStrong: "#d1d5db",
        borderSubtle: "#e5e7eb",
        text: "#121212",
        textMeta: "#384252",
        textMuted: "#6b7280",
        accent: "#1474b8",
        statusError: "#c93b2b",
        statusWarn: "#c46d12",
        statusOk: "#157a4c",
        fontSans: "'Public Sans', system-ui, sans-serif",
        fontMono: "ui-monospace, monospace",
        weightNormal: 400,
        weightMedium: 550,
        weightBold: 700,
      };
    }

    // Workbench reactive state
    const state = {
      ecosystem: "all",
      scopes: new Set(ALL_SCOPE_IDS),
      risk: "all",
      query: "",
      flowDensity: "fit",
      flowColorAxis: "age",
      flowEdgeMode: "reduced",
      secondaryLens: "deps_treemap",
      collapsedBands: new Set(),
      expandedRows: new Set(),
      collapsedRows: new Set(),
      selectedPurl: null,
      hoveredPurl: null,
      hoveredPlate: null,
      hoveredIsModal: false,
      hoveredHit: null,
      activeModalPlate: null,
      treemapMeasure: "exclusiveNodes",
      treemapColorAxis: "ecosystem",
      treemapDrillEco: null,
      treemapDrillOwner: null,
      watershedMode: "watershed",
      watershedMeasure: "exclusiveNodes",
      matrixMetric: "reach",
      terrainXAxis: "fanIn",
      terrainYAxis: "riskScore",
      zoom: Object.create(null),
      statusMsg: "",
      statusTone: "",
      refreshingAdvisories: false,
    };

    for (let i = 0; i < PLATE_CARDS.length; i++) {
      state.zoom[PLATE_CARDS[i].id] = 1;
    }

    const liveApiBase =
      typeof o.liveApi === "string" && o.liveApi
        ? o.liveApi.replace(/\/+$/, "")
        : o.liveApi === true
          ? "/api"
          : null;

    const uid = `deps_${Math.random().toString(36).slice(2, 8)}`;
    const standalone = o.standalone !== false;

    // Register all 7 Canvas2D plates into a private PlateRegistry, lazily instantiating
    // PlateRenderers strictly for the Hero Flow Graph, active secondary lens, and active modal.
    const registry = PR && typeof PR.createPlateRegistry === "function" ? PR.createPlateRegistry() : null;
    const renderers = new Map();
    const modalRenderers = new Map();
    let lastFlowLayout = null;
    if (registry && DP && typeof DP.registerDepsPlates === "function" && VC) {
      DP.registerDepsPlates(registry, { VizCanvas: VC });
    }

    function getRenderer(plateId, isModal) {
      const pool = isModal ? modalRenderers : renderers;
      let rend = pool.get(plateId) || null;
      if (!rend && registry && PR && typeof PR.createPlateRenderer === "function") {
        const def = registry.get(plateId);
        if (def) {
          rend = PR.createPlateRenderer(def);
          pool.set(plateId, rend);
        }
      }
      return rend;
    }

    function plateHitKey(hit) {
      if (!hit) return "";
      if (hit.type === "group") return `group:${hit.drillEcosystem || ""}:${hit.drillOwner || ""}`;
      if (hit.type === "cell") return `cell:${hit.directPurl || ""}:${hit.hubPurl || ""}`;
      if (hit.role) return `${hit.role}:${hit.purl || ""}`;
      return `pkg:${hit.purl || ""}`;
    }

    function plateIdForControlKey(key) {
      if (key === "flowDensity" || key === "flowColorAxis" || key === "flowEdgeMode") {
        return "deps_flow";
      }
      if (key === "treemapMeasure" || key === "treemapColorAxis") return "deps_treemap";
      if (key === "watershedMode" || key === "watershedMeasure") return "deps_watershed";
      if (key === "matrixMetric") return "deps_matrix";
      if (key === "terrainXAxis" || key === "terrainYAxis") return "deps_terrain";
      return null;
    }

    function cardLegendText(card, coolDays) {
      return typeof card.legend === "function" ? card.legend(coolDays) : card.legend;
    }

    function hasActiveFilters() {
      return (
        state.ecosystem !== "all" ||
        state.scopes.size < ALL_SCOPE_IDS.length ||
        state.risk !== "all" ||
        state.query.trim() !== ""
      );
    }

    // Build initial DOM shell (reusing standalone build_deps.py shell elements when present)
    const externalDeck = standalone && doc && typeof doc.getElementById === "function"
      ? doc.getElementById("deps-deck")
      : null;
    const externalModal = standalone && doc && typeof doc.getElementById === "function"
      ? doc.getElementById("deps-plate-modal")
      : null;
    const externalCmdk = standalone && doc && typeof doc.getElementById === "function"
      ? doc.getElementById("deps-cmdk-bg")
      : null;

    const deckMarkup = standalone
      ? `<header class="deps-deck" id="${uid}-deck" role="banner"></header>`
      : "";
    const modalMarkup = externalModal
      ? ""
      : `<div class="deps-plate-modal" id="${uid}-modal" role="dialog" aria-modal="true" aria-label="Expanded visualization plate" aria-hidden="true"></div>`;
    const cmdkMarkup = externalCmdk
      ? ""
      : `<div class="deps-cmdk-bg" id="${uid}-cmdk" role="dialog" aria-modal="true" aria-label="Search packages, advisories, and licenses" aria-hidden="true">` +
        `  <div class="deps-cmdk-card">` +
        `    <div class="deps-cmdk-input-row">` +
        `      <input type="search" class="deps-cmdk-input" id="${uid}-cmdk-input" placeholder="Search packages, CVE advisories, or SPDX licenses..." autocomplete="off" spellcheck="false">` +
        `      <span class="deps-kbd">ESC</span>` +
        `    </div>` +
        `    <div class="deps-cmdk-stats" id="${uid}-cmdk-stats"></div>` +
        `    <div class="deps-cmdk-results" id="${uid}-cmdk-results" role="listbox"></div>` +
        `  </div>` +
        `</div>`;

    container.innerHTML =
      `${externalDeck ? "" : deckMarkup}` +
      `<div class="deps-status-banner" id="${uid}-banner" hidden role="status"></div>` +
      `<div class="deps-workbench${standalone ? "" : " is-embedded"}" id="${uid}-wb">` +
      `  <section class="deps-kpi-strip" id="${uid}-kpis" aria-label="Dependency executive metrics"></section>` +
      `  <div class="deps-filter-bar is-unified" id="${uid}-filter-bar" role="region" aria-label="Dependency graph filters"></div>` +
      `  <section class="deps-hero-section" id="${uid}-hero-host" aria-label="Transitive Dependency Flow Graph"></section>` +
      `  <aside class="deps-reverse-drawer is-integrated" id="${uid}-drawer" hidden aria-label="Pinned package and reverse root paths"></aside>` +
      `  <section class="deps-lenses-section" aria-label="Analytical Lenses">` +
      `    <div class="deps-lenses-head">` +
      `      <div>` +
      `        <p class="deps-section-kicker">Secondary Views</p>` +
      `        <h2 class="deps-section-title">Analytical Lenses</h2>` +
      `      </div>` +
      `      <div class="seg-group" id="${uid}-lens-switcher" role="radiogroup" aria-label="Analytical lenses"></div>` +
      `    </div>` +
      `    <div class="deps-secondary-host" id="${uid}-secondary-host"></div>` +
      `  </section>` +
      `</div>` +
      `${modalMarkup}` +
      `<div class="deps-cycle-popover" id="${uid}-cycles" role="dialog" aria-modal="true" aria-label="Dependency cycles inspector" aria-hidden="true"></div>` +
      `${cmdkMarkup}`;

    const byId = (id) => {
      if (doc && typeof doc.getElementById === "function") {
        const hit = doc.getElementById(id);
        if (hit) return hit;
      }
      if (typeof container.querySelector === "function") {
        return container.querySelector(`#${id}`);
      }
      return null;
    };

    const deckEl = externalDeck || byId(`${uid}-deck`);
    const bannerEl = byId(`${uid}-banner`);
    const kpiEl = byId(`${uid}-kpis`);
    const filterBarEl = byId(`${uid}-filter-bar`);
    const heroHostEl = byId(`${uid}-hero-host`);
    const drawerEl = byId(`${uid}-drawer`);
    const lensSwitcherEl = byId(`${uid}-lens-switcher`);
    const secondaryHostEl = byId(`${uid}-secondary-host`);
    const modalEl = externalModal || byId(`${uid}-modal`);
    const cyclesEl = byId(`${uid}-cycles`);
    const cmdkEl = externalCmdk || byId(`${uid}-cmdk`);
    const cmdkInputEl = (externalCmdk && byId("deps-cmdk-input")) || byId(`${uid}-cmdk-input`);
    const cmdkStatsEl = (externalCmdk && byId("deps-cmdk-stats")) || byId(`${uid}-cmdk-stats`);
    const cmdkResultsEl = (externalCmdk && byId("deps-cmdk-results")) || byId(`${uid}-cmdk-results`);

    // TooltipDock controller: only reuse #deps-hover-panel in standalone mode; when embedded
    // (e.g., Dossier Band 08), create an isolated panel so we never hijack Dossier's #hover-panel.
    const externalHoverPanel =
      standalone && doc && typeof doc.getElementById === "function"
        ? doc.getElementById("deps-hover-panel")
        : null;
    let hoverPanelEl = externalHoverPanel;
    if (!hoverPanelEl && doc && typeof doc.createElement === "function") {
      hoverPanelEl = doc.createElement("div");
      hoverPanelEl.className = "hover-panel";
      hoverPanelEl.id = `${uid}-hover-panel`;
      hoverPanelEl.setAttribute("role", "dialog");
      hoverPanelEl.setAttribute("aria-label", "Package preview");
      hoverPanelEl.innerHTML =
        `<div class="hover-text-col">` +
        `  <div class="ht-top-row">` +
        `    <div><div class="ht-title" id="${uid}-ht-title"></div><div class="ht-path" id="${uid}-ht-path"></div></div>` +
        `    <div class="ht-pin-row"><span class="ht-pin-badge">Pinned</span><button type="button" class="ht-unpin-btn" id="${uid}-ht-unpin" aria-label="Close pinned preview">&times;</button></div>` +
        `  </div>` +
        `  <div class="ht-meta" id="${uid}-ht-meta"></div>` +
        `</div>`;
      container.appendChild(hoverPanelEl);
    }

    const dockCtrl =
      hoverPanelEl && AS && typeof AS.createDockController === "function" && TD
        ? AS.createDockController({
            tooltipDock: TD,
            panelEl: hoverPanelEl,
            keyTarget: doc,
            handleEscape: true,
          })
        : null;

    if (dockCtrl) {
      cleanups.push(() => dockCtrl.dispose());
      if (externalHoverPanel) {
        const pinBtn = byId("deps-ht-pin-btn");
        if (pinBtn) on(pinBtn, "click", () => dockCtrl.togglePin());
        const unpinBtn = byId("deps-ht-unpin-btn");
        if (unpinBtn) on(unpinBtn, "click", () => dockCtrl.hide());
      } else {
        const unpinBtn = byId(`${uid}-ht-unpin`);
        if (unpinBtn) on(unpinBtn, "click", () => dockCtrl.hide());
      }
    }

    function showPackagePreview(node, pointer, stageEl, plateId, pin) {
      if (!node || !hoverPanelEl || !dockCtrl) return;
      if ((dockCtrl.isPinned() || dockCtrl.isPanelHovered()) && !pin) return;
      const titleEl = externalHoverPanel ? byId("deps-ht-title") : byId(`${uid}-ht-title`);
      const pathEl = externalHoverPanel ? byId("deps-ht-path") : byId(`${uid}-ht-path`);
      const metaEl = externalHoverPanel ? byId("deps-ht-meta") : byId(`${uid}-ht-meta`);
      dockCtrl.show({
        hitId: node.purl,
        pointer: pointer || { x: 120, y: 120 },
        stageEl,
        plateId: plateId || "deps",
        force: !!pin,
        onRender() {
          const spec = buildPackageTooltipSpec(node, payload, { VizCanvas: VC, DepsPlates: DP });
          if (titleEl) titleEl.textContent = spec.title;
          if (pathEl) pathEl.textContent = spec.path;
          if (metaEl) metaEl.innerHTML = spec.html;
        },
      });
      if (pin) dockCtrl.pin();
    }

    // ── Render Functions ───────────────────────────────────────────────────

    function renderBanner() {
      if (!bannerEl) return;
      if (!state.statusMsg) {
        bannerEl.hidden = true;
        bannerEl.textContent = "";
        return;
      }
      bannerEl.hidden = false;
      bannerEl.className = `deps-status-banner${state.statusTone ? ` is-${state.statusTone}` : ""}`;
      bannerEl.textContent = state.statusMsg;
    }

    let unbindThemeBtn = null;
    const sectionCleanups = {
      deck: [],
      filter: [],
      hero: [],
      drawer: [],
      secondary: [],
      modal: [],
      cycles: [],
    };

    function clearSectionCleanups(key) {
      const list = sectionCleanups[key];
      if (!list) return;
      for (let i = 0; i < list.length; i++) {
        try {
          list[i]();
        } catch (_err) {
          // Ignore teardown errors
        }
      }
      list.length = 0;
    }

    function onScoped(key, el, type, fn) {
      if (!el || typeof el.addEventListener !== "function") return;
      el.addEventListener(type, fn);
      sectionCleanups[key].push(() => {
        if (typeof el.removeEventListener === "function") el.removeEventListener(type, fn);
      });
    }

    function clearDeckCleanups() {
      clearSectionCleanups("deck");
    }

    function onDeck(el, type, fn) {
      onScoped("deck", el, type, fn);
    }

    function renderDeck() {
      if (!deckEl || !standalone) return;
      clearDeckCleanups();
      if (unbindThemeBtn) {
        unbindThemeBtn();
        unbindThemeBtn = null;
      }
      // Preserve live fontset switcher node if already mounted in #deps-fontset-slot
      const prevSlot = byId("deps-fontset-slot");
      const prevFontChildren =
        prevSlot && prevSlot.children ? Array.from(prevSlot.children) : [];
      const prevSlotHidden = prevSlot ? prevSlot.hidden : true;

      const repoTitle = payload.repoName || "Dependency Workbench";
      const ecos = collectPayloadEcosystems(payload);
      const locks = Array.isArray(payload.lockfiles) ? payload.lockfiles : [];
      const cycles = (payload.metrics && payload.metrics.cycles) || [];
      const rawToolchains =
        payload.metrics && Array.isArray(payload.metrics.leanToolchains)
          ? payload.metrics.leanToolchains
          : [];
      const leanToolchains = Array.from(
        new Set(
          rawToolchains
            .filter((t) => typeof t === "string" && t.trim() !== "")
            .map((t) => t.trim())
        )
      );

      const ecoChips = ecos
        .map(
          (e) =>
            `<span class="deps-meta-chip"><span class="deps-eco-swatch is-${esc(e)}"></span>${esc(e)}</span>`
        )
        .join("");
      const toolchainChips =
        leanToolchains
          .slice(0, 4)
          .map(
            (tc) =>
              `<span class="deps-meta-chip deps-toolchain-chip"><span class="deps-eco-swatch is-lean"></span>Lean ${esc(tc)}</span>`
          )
          .join("") +
        (leanToolchains.length > 4
          ? `<span class="deps-meta-chip deps-toolchain-chip">+${leanToolchains.length - 4} toolchains</span>`
          : "");
      const lockChips =
        locks
          .slice(0, 2)
          .map((lf) => {
            const label = lf.length > 24 && lf.includes("/") ? `…/${lf.split("/").pop()}` : lf;
            return `<span class="deps-meta-chip is-lockfile">${esc(label)}</span>`;
          })
          .join("") +
        (locks.length > 2
          ? `<span class="deps-meta-chip is-lockfile">+${locks.length - 2} lockfiles</span>`
          : "");
      const refreshBtnHtml = liveApiBase
        ? `<button type="button" class="deps-btn is-accent" id="${uid}-refresh-btn"${state.refreshingAdvisories ? " disabled" : ""}>${state.refreshingAdvisories ? "Refreshing CVEs..." : "Refresh Advisories"}</button>`
        : "";
      const cycleBtnHtml = `<button type="button" class="deps-btn${cycles.length > 0 ? " is-danger" : ""}" id="${uid}-cycles-btn">Cycles (${fmtNum(cycles.length)})</button>`;

      deckEl.innerHTML =
        `<div class="deps-deck-inner">` +
        `  <div class="deps-identity">` +
        `    <span class="deps-mark" aria-hidden="true">V</span>` +
        `    <h1 class="deps-repo-title">${esc(repoTitle)}</h1>` +
        `    <div class="deps-chip-row">${ecoChips}${toolchainChips}${lockChips}</div>` +
        `  </div>` +
        `  <div class="deps-deck-actions">` +
        `    ${cycleBtnHtml}` +
        `    ${refreshBtnHtml}` +
        `    <button type="button" class="deps-btn" id="${uid}-cmdk-btn">Search <span class="deps-kbd">⌘K</span></button>` +
        `    <span id="deps-fontset-slot" hidden></span>` +
        `    <button type="button" class="deps-btn" id="deps-theme-btn" aria-label="Toggle color theme">☾ Dark</button>` +
        `  </div>` +
        `</div>`;

      const nextSlot = byId("deps-fontset-slot");
      if (nextSlot && prevFontChildren.length > 0 && typeof nextSlot.appendChild === "function") {
        for (let i = 0; i < prevFontChildren.length; i++) {
          nextSlot.appendChild(prevFontChildren[i]);
        }
        nextSlot.hidden = prevSlotHidden;
      }

      const themeBtn = byId("deps-theme-btn");
      if (themeBtn && themeCtrl && typeof themeCtrl.bindToggleButton === "function") {
        unbindThemeBtn = themeCtrl.bindToggleButton(themeBtn);
      }
      const cmdkBtn = byId(`${uid}-cmdk-btn`);
      if (cmdkBtn) onDeck(cmdkBtn, "click", openSearch);
      const cyclesBtn = byId(`${uid}-cycles-btn`);
      if (cyclesBtn) onDeck(cyclesBtn, "click", openCycles);
      const refreshBtn = byId(`${uid}-refresh-btn`);
      if (refreshBtn) onDeck(refreshBtn, "click", triggerLiveAdvisoryRefresh);
    }

    function renderKpis() {
      if (!kpiEl) return;
      const m = payload.metrics || {};
      const cve = m.cveSummary || {};
      const coolDays = getCoolOffWindow(payload);
      const stats = computeKpiStats(payload);
      const extCount = Number(m.externalNodes) || 0;
      const rtCount = Number(m.runtimeNodes) || 0;
      const devCount = Number(m.devOnlyNodes) || 0;
      const buildCount = Number(m.buildOnlyNodes) || 0;
      const activeBytes = Number(m.totalActivePlatformBytes) || 0;
      const lockBytes = Number(m.totalLockfileBytes) || 0;
      const dupCnt = Number(m.duplicateVersionsCount) || 0;
      const uniqueCves = Number(cve.uniqueAdvisories) || 0;
      const rtCves = Number(cve.affectedPackagesRuntime) || 0;
      const rtPct = extCount > 0 ? Math.round((rtCount / extCount) * 100) : 0;

      const cards = [
        {
          label: "External Pkgs",
          val: fmtNum(extCount),
          sub: `${fmtNum(stats.directCount)} direct`,
          tone: "",
        },
        {
          label: "Runtime",
          val: fmtNum(rtCount),
          sub: extCount > 0 ? `${rtPct}% of external` : "reachable",
          tone: "is-accent",
        },
        {
          label: "Dev / Build",
          val: fmtNum(devCount + buildCount),
          sub: `${fmtNum(devCount)} dev · ${fmtNum(buildCount)} build`,
          tone: "",
        },
        {
          label: "Active Size",
          val: activeBytes > 0 ? fmtBytes(activeBytes) : "—",
          sub: lockBytes > activeBytes ? `${fmtBytes(lockBytes)} lockfile` : activeBytes > 0 ? "host platform" : "size unenriched",
          tone: "is-size",
        },
        {
          label: "Release Age",
          val: stats.medianAgeDays != null ? fmtAge(stats.medianAgeDays) : "—",
          sub:
            stats.agedCount > 0 || stats.coolOffCount > 0
              ? `${fmtNum(stats.coolOffCount)} <${fmtNum(coolDays)}d cool-off`
              : "age unenriched",
          subTone: stats.coolOffCount > 0 ? "is-warn" : "",
          tone: stats.coolOffCount > 0 ? "is-warn" : stats.medianAgeDays != null ? "is-ok" : "",
          action: "risk-cooloff",
          actionLabel: state.risk === "cooloff" ? "Filtered" : "Filter",
          active: state.risk === "cooloff",
          activeCls: "is-warn-filter",
        },
        {
          label: "Duplicates",
          val: fmtNum(dupCnt),
          sub: `${fmtNum(m.peerSplitsCount || 0)} peer splits`,
          tone: dupCnt > 0 ? "is-warn" : "is-ok",
          action: "risk-duplicates",
          actionLabel: state.risk === "duplicates" ? "Filtered" : "Filter",
          active: state.risk === "duplicates",
          activeCls: "is-warn-filter",
        },
        {
          label: "CVEs",
          val: fmtNum(uniqueCves),
          sub: `${fmtNum(rtCves)} runtime affected`,
          subTone: rtCves > 0 ? "is-danger" : "",
          tone: uniqueCves > 0 ? "is-danger" : "is-ok",
          action: "risk-cve",
          actionLabel: state.risk === "cve" ? "Filtered" : "Filter",
          active: state.risk === "cve",
          activeCls: "is-danger-filter",
        },
        {
          label: "Cycles",
          val: fmtNum(stats.cyclesCount),
          sub: stats.cyclesCount > 0 ? "SCC cycles" : "acyclic DAG",
          tone: stats.cyclesCount > 0 ? "is-danger" : "is-ok",
          action: "open-cycles",
          actionLabel: "Inspect",
          active: false,
          activeCls: "",
        },
      ];

      kpiEl.innerHTML = cards
        .map((c) => {
          const cellCls = [
            "deps-kpi-cell",
            c.action ? "is-interactive" : "",
            c.active ? `is-filter-active ${c.activeCls || ""}` : "",
          ]
            .filter(Boolean)
            .join(" ");
          const actionAttr = c.action ? ` data-kpi-action="${esc(c.action)}"` : "";
          const headHtml = c.action
            ? `<div class="deps-kpi-head">` +
              `  <span class="deps-kpi-label">${esc(c.label)}</span>` +
              `  <button type="button" class="deps-kpi-trigger" data-kpi-action="${esc(c.action)}"${c.action === "open-cycles" ? ` aria-label="Inspect dependency cycles"` : ` aria-pressed="${c.active}"`}>${esc(c.actionLabel)}</button>` +
              `</div>`
            : `<span class="deps-kpi-label">${esc(c.label)}</span>`;
          return (
            `<div class="${cellCls}"${actionAttr}>` +
            `${headHtml}` +
            `<span class="deps-kpi-val${c.tone ? ` ${c.tone}` : ""}">${esc(c.val)}</span>` +
            `<span class="deps-kpi-sub${c.subTone ? ` ${c.subTone}` : ""}">${esc(c.sub)}</span>` +
            `</div>`
          );
        })
        .join("");
    }

    function renderFilterBar() {
      if (!filterBarEl) return;
      const detectedEcos = collectPayloadEcosystems(payload);
      const ecos = [
        "all",
        ...(detectedEcos.length > 0 ? detectedEcos : ["cargo", "pypi", "npm", "lean"]),
      ];
      const ecoPills = ecos
        .map((eco) => {
          const active = state.ecosystem === eco;
          const swatch = eco !== "all" ? `<span class="deps-eco-swatch is-${esc(eco)}"></span>` : "";
          return `<button type="button" class="deps-pill${active ? " is-active" : ""}" data-filter-eco="${esc(eco)}" aria-pressed="${active}">${swatch}${esc(eco === "all" ? "All" : eco)}</button>`;
        })
        .join("");

      const isAllScopes = state.scopes.size === ALL_SCOPE_IDS.length;
      const isRuntimeOnly = state.scopes.size === 1 && state.scopes.has("runtime");
      const scopePresetHtml =
        `<div class="seg-group" role="radiogroup" aria-label="Scope preset">` +
        `  <button type="button" class="seg-btn${isAllScopes ? " is-active" : ""}" role="radio" data-scope-preset="all" aria-checked="${isAllScopes}">All Scopes</button>` +
        `  <button type="button" class="seg-btn${isRuntimeOnly ? " is-active" : ""}" role="radio" data-scope-preset="runtime" aria-checked="${isRuntimeOnly}">Runtime Only</button>` +
        `</div>`;

      const scopeDefs = [
        { id: "runtime", label: "Runtime" },
        { id: "optional", label: "Optional" },
        { id: "peer", label: "Peer" },
        { id: "build", label: "Build" },
        { id: "dev", label: "Dev" },
      ];
      const scopePills = scopeDefs
        .map((sc) => {
          const active = state.scopes.has(sc.id);
          return `<button type="button" class="deps-pill${active ? " is-active" : ""}" data-filter-scope="${sc.id}" aria-pressed="${active}">${sc.label}</button>`;
        })
        .join("");

      const coolDays = getCoolOffWindow(payload);
      const riskDefs = [
        { id: "all", label: "All", cls: "is-active" },
        { id: "cve", label: "CVEs", cls: "is-danger-active" },
        { id: "cooloff", label: `<${coolDays}d Cool-Off`, cls: "is-warn-active" },
        { id: "duplicates", label: "Duplicates", cls: "is-warn-active" },
        { id: "compile", label: "Compile-Time", cls: "is-warn-active" },
        { id: "yanked", label: "Yanked/Depr", cls: "is-danger-active" },
        { id: "outdated", label: "Outdated", cls: "is-warn-active" },
      ];
      const riskPills = riskDefs
        .map((rk) => {
          const active = state.risk === rk.id;
          return `<button type="button" class="deps-pill${active ? ` ${rk.cls}` : ""}" data-filter-risk="${rk.id}" aria-pressed="${active}">${esc(rk.label)}</button>`;
        })
        .join("");

      const showReset = hasActiveFilters();

      filterBarEl.innerHTML =
        `<div class="deps-filter-group"><span class="deps-filter-label">Ecosystem</span>${ecoPills}</div>` +
        `<div class="deps-filter-group"><span class="deps-filter-label">Scope</span>${scopePresetHtml}${scopePills}</div>` +
        `<div class="deps-filter-group"><span class="deps-filter-label">Risk</span>${riskPills}</div>` +
        `<div class="deps-filter-search-group">` +
        `  <input type="search" class="deps-search-input" id="${uid}-search-input" value="${esc(state.query)}" placeholder="Filter packages, CVEs, licenses..." aria-label="Filter packages, CVEs, and licenses">` +
        `  <button type="button" class="deps-btn" id="${uid}-filter-reset" data-reset-filters="1"${showReset ? "" : " hidden"}>Reset</button>` +
        `</div>`;

      clearSectionCleanups("filter");
      const searchEl = byId(`${uid}-search-input`);
      if (searchEl) {
        onScoped("filter", searchEl, "input", () => {
          state.query = searchEl.value || "";
          state.collapsedRows.clear();
          const resetBtn = byId(`${uid}-filter-reset`);
          if (resetBtn) resetBtn.hidden = !hasActiveFilters();
          repaintPlate("deps_flow", "layout");
          if (state.secondaryLens === "deps_tree") renderTree();
        });
      }
    }

    function renderTree() {
      const treeScrollEl = byId(`${uid}-tree-scroll`);
      if (!treeScrollEl) return;
      const model = buildTreeModel(payload, {
        ecosystem: state.ecosystem,
        scopes: state.scopes,
        risk: state.risk,
        query: state.query,
      });

      const summaryEl = byId(`${uid}-tree-summary`);
      if (summaryEl) {
        const noLockWarn = getNoLockfileWarning(payload);
        summaryEl.textContent = noLockWarn
          ? "0 external packages · no lockfiles detected"
          : `${fmtNum(model.totalMatchedNodes)} of ${fmtNum(model.totalExternalNodes)} external packages · click any row to pin on Flow Graph`;
      }

      let maxExcl = 1;
      for (const n of Object.values(payload.nodes || {})) {
        if (n && !n.isRoot && !n.isWorkspace) {
          maxExcl = Math.max(maxExcl, Number(n.exclusiveSubtreeNodes) || 1);
        }
      }

      const licFamily =
        DP && typeof DP.classifyLicenseFamily === "function"
          ? DP.classifyLicenseFamily
          : () => "unknown";

      function renderRowHtml(row) {
        const n = row.node;
        const hasKids = row.children.length > 0;
        const autoExpand = !!state.query || state.risk !== "all";
        const isExpanded =
          hasKids &&
          !state.collapsedRows.has(row.id) &&
          (state.expandedRows.has(row.id) || autoExpand);
        const isSelected = state.selectedPurl === row.purl;
        const isVuln = row.advisories.length > 0;
        const rails = [];
        for (let d = 1; d < row.depth; d++) {
          rails.push(`<span class="deps-guide-rail" aria-hidden="true"></span>`);
        }

        const verDisp = formatDepVersion(n.version);
        const verIsSha = isGitCommitSha(n.version);
        const verAttrs = verIsSha
          ? ` data-full-version="${esc(n.version)}" aria-label="Commit ${esc(n.version)}"`
          : "";
        const latestDisp = n.latestVersion ? formatDepVersion(n.latestVersion) : "";
        const latestIsSha = isGitCommitSha(n.latestVersion);
        const latestAttrs = latestIsSha
          ? ` data-full-version="${esc(n.latestVersion)}" aria-label="Latest commit ${esc(n.latestVersion)}"`
          : "";
        const latestChip =
          n.latestVersion && n.latestVersion !== n.version
            ? `<span class="deps-ver-latest${latestIsSha ? " is-sha" : ""}"${latestAttrs}>-&gt; ${esc(latestDisp)}</span>`
            : "";

        const exclNodes = Math.max(0, Number(n.exclusiveSubtreeNodes) || 0);
        const pct = Math.max(4, Math.min(100, Math.round((Math.max(1, exclNodes) / maxExcl) * 100)));
        const exclBytes = Math.max(0, Number(n.exclusiveSubtreeBytes) || effectiveBytes(n));
        const weightLabel =
          exclNodes > 1
            ? `${exclNodes} excl${exclBytes > 0 ? ` · ${fmtBytes(exclBytes)}` : ""}`
            : exclBytes > 0
              ? fmtBytes(exclBytes)
              : "1 pkg";

        const licStr = Array.isArray(n.licenses) && n.licenses.length > 0 ? n.licenses[0] : "UNKNOWN";
        const lFam = licFamily(n.licenses);
        const licCls =
          lFam === "strong-copyleft"
            ? " is-copyleft"
            : lFam === "weak-copyleft"
              ? " is-weak-copyleft"
              : "";

        const ageStr = fmtAge(n.releaseAgeDays);
        const ageCls = row.isCoolOff ? " is-cooloff" : "";

        const badges = [];
        if (row.isCycleRef) {
          badges.push(`<span class="deps-risk-badge is-cycle">cycle</span>`);
        }
        if (isVuln) {
          badges.push(`<span class="deps-risk-badge is-cve">${esc(row.advisories.length)} CVE</span>`);
        }
        if (n.yanked) badges.push(`<span class="deps-risk-badge is-yanked">yanked</span>`);
        if (n.deprecated) badges.push(`<span class="deps-risk-badge is-deprecated">deprecated</span>`);
        if (n.procMacro) badges.push(`<span class="deps-risk-badge is-compile">proc-macro</span>`);
        if (n.customBuild) badges.push(`<span class="deps-risk-badge is-compile">build.rs</span>`);
        if (n.hasInstallScript) badges.push(`<span class="deps-risk-badge is-compile">install-script</span>`);
        if (row.hasDuplicate) {
          badges.push(`<span class="deps-dup-chip">×${row.duplicateVersions.length} vers</span>`);
        }
        if (row.sharedCount >= 2) {
          badges.push(
            `<button type="button" class="deps-shared-btn" data-shared-purl="${esc(row.purl)}">×${row.sharedCount} shared</button>`
          );
        }
        badges.push(
          `<button type="button" class="deps-why-btn" data-why-purl="${esc(row.purl)}">Why?</button>`
        );

        const rowCls = [
          "deps-tree-row",
          isSelected ? "is-selected" : "",
          isVuln ? "is-vulnerable" : "",
          n.activePlatform === false ? "is-inactive-platform" : "",
        ]
          .filter(Boolean)
          .join(" ");

        let out =
          `<div class="${rowCls}" data-row-id="${esc(row.id)}" data-purl="${esc(row.purl)}">` +
          `  <div class="deps-tree-primary">` +
          `    ${rails.length > 0 ? `<span class="deps-tree-indent">${rails.join("")}</span>` : ""}` +
          `    <button type="button" class="deps-chevron${hasKids ? "" : " is-leaf"}" data-toggle-row="${esc(row.id)}" aria-label="${isExpanded ? "Collapse" : "Expand"} ${esc(n.name)}" aria-expanded="${isExpanded}">${isExpanded ? "▾" : "▸"}</button>` +
          `    <button type="button" class="deps-row-select" data-select-purl="${esc(row.purl)}">` +
          `      <span class="deps-eco-swatch is-${esc(n.ecosystem)}"></span>` +
          `      <span class="deps-pkg-name">${esc(n.name)}</span>` +
          `    </button>` +
          `  </div>` +
          `  <div class="deps-ver-cell"><span class="deps-ver${verIsSha ? " is-sha" : ""}"${verAttrs}>${esc(verDisp)}</span>${latestChip}</div>` +
          `  <div class="deps-weight-cell"><div class="deps-weight-bar"><div class="deps-weight-fill${exclNodes >= 8 ? " is-heavy" : ""}" style="width:${pct}%"></div></div><span class="deps-weight-label">${esc(weightLabel)}</span></div>` +
          `  <span class="deps-license-tag${licCls}">${esc(licStr)}</span>` +
          `  <span class="deps-age-pill${ageCls}">${esc(ageStr)}</span>` +
          `  <div class="deps-badges-cell">${badges.join("")}</div>` +
          `</div>`;

        if (isExpanded) {
          for (let i = 0; i < row.children.length; i++) {
            out += renderRowHtml(row.children[i]);
          }
        }
        return out;
      }

      const sectionsHtml = model.bands
        .filter((b) => b.rows.length > 0)
        .map((band) => {
          const collapsed = state.collapsedBands.has(band.id);
          const rowsHtml = collapsed ? "" : band.rows.map(renderRowHtml).join("");
          return (
            `<div class="deps-scope-section" data-band="${esc(band.id)}">` +
            `  <div class="deps-scope-head">` +
            `    <button type="button" class="deps-scope-toggle" data-toggle-band="${esc(band.id)}" aria-expanded="${!collapsed}">` +
            `      <span class="deps-scope-bar is-${esc(band.id)}"></span>` +
            `      <span>${collapsed ? "▸" : "▾"} ${esc(band.label)}</span>` +
            `    </button>` +
            `    <span class="deps-scope-count">${fmtNum(band.directCount)} direct · ${fmtNum(band.count)} unique</span>` +
            `  </div>` +
            `  ${collapsed ? "" : `<div class="deps-tree-list">${rowsHtml}</div>`}` +
            `</div>`
          );
        })
        .join("");

      if (sectionsHtml) {
        treeScrollEl.innerHTML = sectionsHtml;
      } else {
        const noLockWarn = getNoLockfileWarning(payload);
        if (noLockWarn) {
          treeScrollEl.innerHTML = `<div class="deps-empty-state">${esc(noLockWarn)}</div>`;
        } else {
          treeScrollEl.innerHTML = `<div class="deps-empty-state">No dependencies match the active filters.</div>`;
        }
      }
    }

    function renderReverseDrawer() {
      if (!drawerEl) return;
      const purl = state.selectedPurl;
      const node = purl && hasOwn(payload.nodes, purl) ? payload.nodes[purl] : null;
      if (!node) {
        drawerEl.hidden = true;
        drawerEl.innerHTML = "";
        clearSectionCleanups("drawer");
        return;
      }

      drawerEl.hidden = false;
      const paths = findReversePathsToRoots(payload, purl, 6);
      const advs = resolveAdvisories(node, payload);
      const repoUrl = safeExternalUrl(node.sourceRepo);
      const dropNodes = Math.max(0, Number(node.exclusiveSubtreeNodes) || 0);
      const dropBytes = Math.max(0, Number(node.exclusiveSubtreeBytes) || effectiveBytes(node));
      const activeBytes = effectiveBytes(node);
      const coolDays = getCoolOffWindow(payload);
      const coolOff = isNodeCoolOff(node, payload);
      const scopes = Array.isArray(node.scopes) ? node.scopes : [];

      const pathsHtml =
        paths.length > 0
          ? paths
              .map((p) => {
                const steps = p.purls
                  .map((stepPurl, idx) => {
                    const sn = hasOwn(payload.nodes, stepPurl) ? payload.nodes[stepPurl] : null;
                    const lbl = sn ? `${sn.name}@${formatDepVersion(sn.version)}` : stepPurl;
                    const stepAttrs =
                      sn && isGitCommitSha(sn.version)
                        ? ` data-full-version="${esc(sn.version)}" aria-label="${esc(sn.name)} at commit ${esc(sn.version)}"`
                        : "";
                    const isTarget = stepPurl === purl;
                    const scopeTag =
                      idx > 0 && p.scopes[idx - 1]
                        ? `<span class="deps-path-arrow">&rarr;</span><span class="deps-path-scope">${esc(p.scopes[idx - 1])}</span>`
                        : idx > 0
                          ? `<span class="deps-path-arrow">&rarr;</span>`
                          : "";
                    return `${scopeTag}<button type="button" class="deps-path-step-btn${isTarget ? " is-target" : ""}" data-select-purl="${esc(stepPurl)}"${stepAttrs}>${esc(lbl)}</button>`;
                  })
                  .join("");
                return `<div class="deps-reverse-path">${steps}</div>`;
              })
              .join("")
          : `<div class="deps-empty-state">No path from a workspace root to this package.</div>`;

      const advHtml = advs
        .map((a) => {
          const fix =
            Array.isArray(a.fixedVersions) && a.fixedVersions.length > 0
              ? `Fixed in: ${a.fixedVersions.join(", ")}`
              : "No fixed version recorded";
          return (
            `<div class="deps-advisory-card">` +
            `<span class="deps-advisory-id">${esc(a.id)} · ${esc(a.severity || "UNKNOWN")}</span>` +
            `<span>${esc(a.summary || "Vulnerability advisory")}</span>` +
            `<span class="deps-kpi-sub">${esc(fix)}</span>` +
            `</div>`
          );
        })
        .join("");

      const badgeParts = [
        `<span class="deps-meta-chip"><span class="deps-eco-swatch is-${esc(node.ecosystem)}"></span>${esc(node.ecosystem || "unknown")}</span>`,
      ];
      for (let i = 0; i < scopes.length; i++) {
        badgeParts.push(`<span class="deps-meta-chip">${esc(scopes[i])}</span>`);
      }
      if (coolOff) {
        badgeParts.push(`<span class="deps-risk-badge is-compile">&lt;${fmtNum(coolDays)}d cool-off</span>`);
      }
      if (node.yanked) badgeParts.push(`<span class="deps-risk-badge is-yanked">yanked</span>`);
      if (node.deprecated) badgeParts.push(`<span class="deps-risk-badge is-deprecated">deprecated</span>`);
      if (node.procMacro) badgeParts.push(`<span class="deps-risk-badge is-compile">proc-macro</span>`);
      if (node.customBuild) badgeParts.push(`<span class="deps-risk-badge is-compile">build.rs</span>`);
      if (node.hasInstallScript) badgeParts.push(`<span class="deps-risk-badge is-compile">install-script</span>`);

      const drawerToolchain =
        typeof node.leanToolchain === "string" && node.leanToolchain.trim() !== ""
          ? node.leanToolchain.trim()
          : "";
      if (drawerToolchain) {
        badgeParts.push(
          `<span class="deps-meta-chip deps-toolchain-chip"><span class="deps-eco-swatch is-lean"></span>${esc(drawerToolchain)}</span>`
        );
      }

      const repoLinkHtml = repoUrl
        ? `<div><a class="deps-repo-link" href="${esc(repoUrl)}" target="_blank" rel="noopener noreferrer">Open source repository &rarr;</a></div>`
        : "";
      const drawerVerDisp = formatDepVersion(node.version);
      const drawerVerIsSha = isGitCommitSha(node.version);
      const drawerCommitStatHtml = drawerVerIsSha
        ? `<div class="deps-reverse-stat"><strong class="deps-purl-code">${esc(node.version)}</strong><span>Git Commit SHA</span></div>`
        : "";
      const drawerToolchainStatHtml = drawerToolchain
        ? `<div class="deps-reverse-stat"><strong>${esc(drawerToolchain)}</strong><span>Lean Toolchain</span></div>`
        : "";
      const ageDisp = fmtAge(node.releaseAgeDays);

      drawerEl.innerHTML =
        `<div class="deps-reverse-head">` +
        `  <div>` +
        `    <div class="deps-reverse-kicker">Pinned Package Inspector · Why Is This Here?</div>` +
        `    <div class="deps-inspector-title-row">` +
        `      <span class="deps-eco-swatch is-${esc(node.ecosystem)}"></span>` +
        `      <div class="deps-reverse-title">${esc(node.name)}@${esc(drawerVerDisp)}</div>` +
        `    </div>` +
        `    <div class="deps-purl-code">${esc(node.purl)}</div>` +
        `    <div class="deps-inspector-badges">${badgeParts.join("")}</div>` +
        `  </div>` +
        `  <button type="button" class="deps-btn" id="${uid}-drawer-close" data-clear-pin="1" aria-label="Clear pin and close package inspector">Clear Pin &times;</button>` +
        `</div>` +
        `<div class="deps-inspector-grid">` +
        `  <div class="deps-inspector-col">` +
        `    <div class="deps-reverse-summary">` +
        `      <div class="deps-reverse-stat"><strong>-${fmtNum(dropNodes)} pkgs</strong><span>Drop savings${dropBytes > 0 ? ` (${fmtBytes(dropBytes)})` : ""}</span></div>` +
        `      <div class="deps-reverse-stat"><strong>${activeBytes > 0 ? fmtBytes(activeBytes) : "—"}</strong><span>Active size · depth ${node.depth >= 0 ? node.depth : "—"}</span></div>` +
        `      <div class="deps-reverse-stat"><strong>×${fmtNum(node.inDegree || 0)}</strong><span>Fan-in dependents</span></div>` +
        `      <div class="deps-reverse-stat"><strong>${esc(ageDisp)}</strong><span>${coolOff ? `Release age (<${fmtNum(coolDays)}d cool-off)` : "Release age"}</span></div>` +
        `      <div class="deps-reverse-stat"><strong>${esc((node.licenses || ["UNKNOWN"]).join(", "))}</strong><span>SPDX License</span></div>` +
        `      <div class="deps-reverse-stat"><strong>${typeof node.scorecardScore === "number" ? `${node.scorecardScore.toFixed(1)}/10` : "—"}</strong><span>OpenSSF Scorecard</span></div>` +
        `      ${drawerCommitStatHtml}` +
        `      ${drawerToolchainStatHtml}` +
        `    </div>` +
        `    ${advHtml}` +
        `    ${repoLinkHtml}` +
        `  </div>` +
        `  <div class="deps-inspector-col">` +
        `    <div class="deps-reverse-kicker">Shortest Paths From Workspace Roots (${paths.length})</div>` +
        `    <div class="deps-inspector-paths-scroll">${pathsHtml}</div>` +
        `  </div>` +
        `</div>`;

      clearSectionCleanups("drawer");
      const closeBtn = byId(`${uid}-drawer-close`);
      if (closeBtn) {
        onScoped("drawer", closeBtn, "click", (ev) => {
          if (ev && typeof ev.stopPropagation === "function") ev.stopPropagation();
          clearSelection();
        });
      }
    }

    function plateControlsHtml(card) {
      if (!card) return "";
      if (card.controls === "flow") {
        const dBtns = [
          ["fit", "Fit"],
          ["expanded", "Expanded"],
        ]
          .map(
            ([id, lbl]) =>
              `<button type="button" class="seg-btn${state.flowDensity === id ? " is-active" : ""}" role="radio" data-plate-ctl="flowDensity" data-val="${id}" aria-checked="${state.flowDensity === id}">${lbl}</button>`
          )
          .join("");
        const cBtns = [
          ["age", "Age"],
          ["scope", "Scope"],
          ["risk", "Risk"],
          ["license", "License"],
          ["ecosystem", "Eco"],
        ]
          .map(
            ([id, lbl]) =>
              `<button type="button" class="seg-btn${state.flowColorAxis === id ? " is-active" : ""}" role="radio" data-plate-ctl="flowColorAxis" data-val="${id}" aria-checked="${state.flowColorAxis === id}">${lbl}</button>`
          )
          .join("");
        const eBtns = [
          ["reduced", "Reduced"],
          ["all", "All Edges"],
        ]
          .map(
            ([id, lbl]) =>
              `<button type="button" class="seg-btn${state.flowEdgeMode === id ? " is-active" : ""}" role="radio" data-plate-ctl="flowEdgeMode" data-val="${id}" aria-checked="${state.flowEdgeMode === id}">${lbl}</button>`
          )
          .join("");
        return (
          `<div class="seg-group" role="radiogroup" aria-label="Flow graph density">${dBtns}</div>` +
          `<div class="seg-group" role="radiogroup" aria-label="Flow graph color axis">${cBtns}</div>` +
          `<div class="seg-group" role="radiogroup" aria-label="Flow graph edge mode">${eBtns}</div>`
        );
      }
      if (card.controls === "treemap") {
        const mBtns = [
          ["exclusiveNodes", "Nodes"],
          ["activeBytes", "Active Bytes"],
          ["lockfileBytes", "Lock Bytes"],
        ]
          .map(
            ([id, lbl]) =>
              `<button type="button" class="seg-btn${state.treemapMeasure === id ? " is-active" : ""}" role="radio" data-plate-ctl="treemapMeasure" data-val="${id}" aria-checked="${state.treemapMeasure === id}">${lbl}</button>`
          )
          .join("");
        const cBtns = [
          ["ecosystem", "Eco"],
          ["risk", "Risk"],
          ["license", "License"],
          ["age", "Age"],
          ["scorecard", "Score"],
        ]
          .map(
            ([id, lbl]) =>
              `<button type="button" class="seg-btn${state.treemapColorAxis === id ? " is-active" : ""}" role="radio" data-plate-ctl="treemapColorAxis" data-val="${id}" aria-checked="${state.treemapColorAxis === id}">${lbl}</button>`
          )
          .join("");
        return (
          `<div class="seg-group" role="radiogroup" aria-label="Treemap measure">${mBtns}</div>` +
          `<div class="seg-group" role="radiogroup" aria-label="Treemap color axis">${cBtns}</div>`
        );
      }
      if (card.controls === "watershed") {
        const modeBtns = [
          ["watershed", "Watershed"],
          ["hive", "4-Axis Hive"],
        ]
          .map(
            ([id, lbl]) =>
              `<button type="button" class="seg-btn${state.watershedMode === id ? " is-active" : ""}" role="radio" data-plate-ctl="watershedMode" data-val="${id}" aria-checked="${state.watershedMode === id}">${lbl}</button>`
          )
          .join("");
        const mBtns = [
          ["exclusiveNodes", "Nodes"],
          ["activeBytes", "Bytes"],
        ]
          .map(
            ([id, lbl]) =>
              `<button type="button" class="seg-btn${state.watershedMeasure === id ? " is-active" : ""}" role="radio" data-plate-ctl="watershedMeasure" data-val="${id}" aria-checked="${state.watershedMeasure === id}">${lbl}</button>`
          )
          .join("");
        return (
          `<div class="seg-group" role="radiogroup" aria-label="Watershed layout mode">${modeBtns}</div>` +
          `<div class="seg-group" role="radiogroup" aria-label="Watershed measure">${mBtns}</div>`
        );
      }
      if (card.controls === "matrix") {
        const btns = [
          ["reach", "Reach"],
          ["hops", "Hops"],
        ]
          .map(
            ([id, lbl]) =>
              `<button type="button" class="seg-btn${state.matrixMetric === id ? " is-active" : ""}" role="radio" data-plate-ctl="matrixMetric" data-val="${id}" aria-checked="${state.matrixMetric === id}">${lbl}</button>`
          )
          .join("");
        return `<div class="seg-group" role="radiogroup" aria-label="Matrix metric">${btns}</div>`;
      }
      if (card.controls === "terrain") {
        const xBtns = [
          ["fanIn", "Fan-In"],
          ["depth", "Depth"],
        ]
          .map(
            ([id, lbl]) =>
              `<button type="button" class="seg-btn${state.terrainXAxis === id ? " is-active" : ""}" role="radio" data-plate-ctl="terrainXAxis" data-val="${id}" aria-checked="${state.terrainXAxis === id}">${lbl}</button>`
          )
          .join("");
        const yBtns = [
          ["riskScore", "Risk"],
          ["exclusiveBytes", "Bytes"],
          ["releaseAge", "Age"],
        ]
          .map(
            ([id, lbl]) =>
              `<button type="button" class="seg-btn${state.terrainYAxis === id ? " is-active" : ""}" role="radio" data-plate-ctl="terrainYAxis" data-val="${id}" aria-checked="${state.terrainYAxis === id}">${lbl}</button>`
          )
          .join("");
        return (
          `<div class="seg-group" role="radiogroup" aria-label="Terrain X axis">${xBtns}</div>` +
          `<div class="seg-group" role="radiogroup" aria-label="Terrain Y axis">${yBtns}</div>`
        );
      }
      return "";
    }

    function buildPlateState(plateId) {
      const common = { ecosystem: state.ecosystem, scopes: state.scopes };
      if (plateId === "deps_flow") {
        return {
          ...common,
          risk: state.risk,
          query: state.query,
          density: state.flowDensity,
          colorAxis: state.flowColorAxis,
          edgeMode: state.flowEdgeMode,
        };
      }
      if (plateId === "deps_treemap") {
        return {
          ...common,
          measure: state.treemapMeasure,
          colorAxis: state.treemapColorAxis,
          drillEcosystem: state.treemapDrillEco,
          drillOwner: state.treemapDrillOwner,
        };
      }
      if (plateId === "deps_watershed") {
        return { ...common, mode: state.watershedMode, measure: state.watershedMeasure };
      }
      if (plateId === "deps_matrix") {
        return { ...common, metric: state.matrixMetric };
      }
      if (plateId === "deps_terrain") {
        return { ...common, xAxis: state.terrainXAxis, yAxis: state.terrainYAxis };
      }
      return common;
    }

    function renderFlowLegend() {
      const el = byId(`${uid}-flow-legend`);
      if (!el) return;
      const coolDays = getCoolOffWindow(payload);
      const axis = state.flowColorAxis || "age";

      let swatchesHtml = "";
      if (axis === "age") {
        const stops = [
          ["is-cooloff", `<${coolDays}d`],
          ["is-recent", `${coolDays}–90d`],
          ["is-mature", "3mo–2y"],
          ["is-aging", "2–5y"],
          ["is-legacy", ">5y"],
          ["is-unknown", "Unknown"],
        ];
        swatchesHtml = stops
          .map(
            ([cls, lbl]) =>
              `<span class="deps-legend-item"><span class="deps-age-swatch ${cls}"></span>${esc(lbl)}</span>`
          )
          .join("");
      } else if (axis === "scope") {
        const stops = [
          ["is-runtime", "Runtime"],
          ["is-optional", "Optional"],
          ["is-peer", "Peer"],
          ["is-build", "Build"],
          ["is-dev", "Dev"],
        ];
        swatchesHtml = stops
          .map(
            ([cls, lbl]) =>
              `<span class="deps-legend-item"><span class="deps-scope-swatch ${cls}"></span>${esc(lbl)}</span>`
          )
          .join("");
      } else if (axis === "risk") {
        const stops = [
          ["is-danger", "Critical / High"],
          ["is-warn", "Moderate / Cool-Off"],
          ["is-low", "Compile-Time"],
          ["is-ok", "Clean"],
        ];
        swatchesHtml = stops
          .map(
            ([cls, lbl]) =>
              `<span class="deps-legend-item"><span class="deps-risk-swatch ${cls}"></span>${esc(lbl)}</span>`
          )
          .join("");
      } else if (axis === "license") {
        const stops = [
          ["is-permissive", "Permissive"],
          ["is-weak", "Weak Copyleft"],
          ["is-strong", "Strong Copyleft"],
          ["is-unknown", "Unknown"],
        ];
        swatchesHtml = stops
          .map(
            ([cls, lbl]) =>
              `<span class="deps-legend-item"><span class="deps-lic-swatch ${cls}"></span>${esc(lbl)}</span>`
          )
          .join("");
      } else {
        const ecos = collectPayloadEcosystems(payload);
        const list = ecos.length > 0 ? ecos : ["cargo", "pypi", "npm", "lean"];
        swatchesHtml = list
          .map(
            (eco) =>
              `<span class="deps-legend-item"><span class="deps-eco-swatch is-${esc(eco)}"></span>${esc(eco)}</span>`
          )
          .join("");
      }

      let metaParts = [];
      const noLockWarn = getNoLockfileWarning(payload);
      if (noLockWarn) {
        metaParts.push("0 nodes · 0 edges");
      } else if (lastFlowLayout && Array.isArray(lastFlowLayout.items) && lastFlowLayout.items.length > 0) {
        const nodeCount = lastFlowLayout.items.length;
        const edgeCount = Array.isArray(lastFlowLayout.baseEdges) ? lastFlowLayout.baseEdges.length : 0;
        const hiddenCount = Math.max(0, Number(lastFlowLayout.hiddenShortcutCount) || 0);
        metaParts.push(`${fmtNum(nodeCount)} node${nodeCount === 1 ? "" : "s"}`);
        metaParts.push(`${fmtNum(edgeCount)} edge${edgeCount === 1 ? "" : "s"}`);
        if (hiddenCount > 0) {
          metaParts.push(`${fmtNum(hiddenCount)} shortcut${hiddenCount === 1 ? "" : "s"} hidden`);
        }
        if (lastFlowLayout.hasNarrowFilter && typeof lastFlowLayout.matchedCount === "number") {
          metaParts.push(`${fmtNum(lastFlowLayout.matchedCount)} matched`);
        }
        metaParts.push("Hover for root→leaf cone · Click to pin");
      } else {
        metaParts.push("0 matching nodes");
      }

      const selNode =
        state.selectedPurl && hasOwn(payload.nodes, state.selectedPurl)
          ? payload.nodes[state.selectedPurl]
          : null;
      const pinChipHtml = selNode
        ? `<span class="deps-pin-chip">` +
          `  <span class="deps-pin-dot" aria-hidden="true"></span>` +
          `  <span class="deps-pin-label">Pinned: <strong>${esc(selNode.name)}@${esc(formatDepVersion(selNode.version))}</strong></span>` +
          `  <button type="button" class="deps-pin-clear-btn" data-clear-pin="1">Clear Pin</button>` +
          `</span>`
        : "";

      el.innerHTML =
        `<div class="deps-legend-items">${swatchesHtml}</div>` +
        `<div class="deps-flow-meta"><span>${esc(metaParts.join(" · "))}</span>${pinChipHtml}</div>`;
    }

    function renderHeroShell() {
      if (!heroHostEl) return;
      const card = PLATE_META_BY_ID.deps_flow;
      const zoomPct = Math.round((state.zoom.deps_flow || 1) * 100);
      heroHostEl.innerHTML =
        `<article class="deps-plate-card is-hero" data-plate-card="deps_flow">` +
        `  <div class="deps-plate-head">` +
        `    <div class="deps-plate-title-wrap">` +
        `      <div class="deps-plate-kicker">${esc(card.kicker)}</div>` +
        `      <h2 class="deps-plate-title">${esc(card.title)}</h2>` +
        `    </div>` +
        `    <div class="deps-plate-controls">` +
        `      ${plateControlsHtml(card)}` +
        `      <div class="deps-zoom-group" role="group" aria-label="Zoom Transitive Dependency Flow Graph">` +
        `        <button type="button" data-zoom-plate="deps_flow" data-zoom-dir="-1" aria-label="Zoom out">&minus;</button>` +
        `        <button type="button" class="deps-zoom-reset-btn" id="${uid}-zpct-deps_flow" data-zoom-plate="deps_flow" data-zoom-dir="0" aria-label="Reset zoom to 100%">${zoomPct}%</button>` +
        `        <button type="button" data-zoom-plate="deps_flow" data-zoom-dir="1" aria-label="Zoom in">+</button>` +
        `      </div>` +
        `      <button type="button" class="deps-icon-btn" data-expand-plate="deps_flow" aria-label="Expand Transitive Dependency Flow Graph fullscreen">&#x26F6;</button>` +
        `    </div>` +
        `  </div>` +
        `  <div class="deps-stage is-hero" id="${uid}-stage-deps_flow">` +
        `    <div class="deps-empty-state deps-hero-empty" id="${uid}-hero-empty" hidden></div>` +
        `    <canvas id="${uid}-canvas-deps_flow" width="960" height="540"></canvas>` +
        `  </div>` +
        `  <div class="deps-plate-legend deps-flow-legend-bar" id="${uid}-flow-legend"></div>` +
        `</article>`;

      clearSectionCleanups("hero");
      bindCanvasInteraction(
        "deps_flow",
        byId(`${uid}-canvas-deps_flow`),
        byId(`${uid}-stage-deps_flow`),
        "hero",
        false
      );
      renderFlowLegend();
    }

    function renderLensSwitcher() {
      if (!lensSwitcherEl) return;
      lensSwitcherEl.innerHTML = SECONDARY_LENSES.map((lens) => {
        const active = state.secondaryLens === lens.id;
        return `<button type="button" class="seg-btn${active ? " is-active" : ""}" role="radio" data-secondary-lens="${esc(lens.id)}" aria-checked="${active}">${esc(lens.label)}</button>`;
      }).join("");
    }

    function renderSecondaryLens() {
      if (!secondaryHostEl) return;
      clearSectionCleanups("secondary");

      const lensId = state.secondaryLens;
      if (lensId === "deps_tree") {
        secondaryHostEl.innerHTML =
          `<article class="deps-plate-card is-secondary deps-tree-panel" id="${uid}-tree-panel" data-plate-card="deps_tree">` +
          `  <div class="deps-plate-head">` +
          `    <div class="deps-plate-title-wrap">` +
          `      <div class="deps-plate-kicker">Analytical Lens · Tabular</div>` +
          `      <h3 class="deps-plate-title">Interactive Dependency Tree &amp; Scope Bands</h3>` +
          `    </div>` +
          `    <div class="deps-plate-controls">` +
          `      <span class="deps-tree-summary" id="${uid}-tree-summary"></span>` +
          `      <button type="button" class="deps-btn" data-tree-action="expand-all">Expand All</button>` +
          `      <button type="button" class="deps-btn" data-tree-action="collapse-all">Collapse All</button>` +
          `    </div>` +
          `  </div>` +
          `  <div class="deps-tree-scroll" id="${uid}-tree-scroll"></div>` +
          `</article>`;
        renderTree();
        return;
      }

      const card = PLATE_META_BY_ID[lensId];
      if (!card) return;
      const coolDays = getCoolOffWindow(payload);
      const zoomPct = Math.round((state.zoom[card.id] || 1) * 100);
      const crumbBar =
        card.id === "deps_treemap"
          ? `<div class="deps-plate-subbar"><div class="deps-breadcrumb" id="${uid}-treemap-crumb">All Ecosystems</div></div>`
          : "";

      secondaryHostEl.innerHTML =
        `<article class="deps-plate-card is-secondary" data-plate-card="${card.id}">` +
        `  <div class="deps-plate-head">` +
        `    <div class="deps-plate-title-wrap">` +
        `      <div class="deps-plate-kicker">${esc(card.kicker)}</div>` +
        `      <h3 class="deps-plate-title">${esc(card.title)}</h3>` +
        `    </div>` +
        `    <div class="deps-plate-controls">` +
        `      ${plateControlsHtml(card)}` +
        `      <div class="deps-zoom-group" role="group" aria-label="Zoom ${esc(card.title)}">` +
        `        <button type="button" data-zoom-plate="${card.id}" data-zoom-dir="-1" aria-label="Zoom out">&minus;</button>` +
        `        <button type="button" class="deps-zoom-reset-btn" id="${uid}-zpct-${card.id}" data-zoom-plate="${card.id}" data-zoom-dir="0" aria-label="Reset zoom to 100%">${zoomPct}%</button>` +
        `        <button type="button" data-zoom-plate="${card.id}" data-zoom-dir="1" aria-label="Zoom in">+</button>` +
        `      </div>` +
        `      <button type="button" class="deps-icon-btn" data-expand-plate="${card.id}" aria-label="Expand ${esc(card.title)} fullscreen">&#x26F6;</button>` +
        `    </div>` +
        `  </div>` +
        `  ${crumbBar}` +
        `  <div class="deps-stage is-tall" id="${uid}-stage-${card.id}">` +
        `    <canvas id="${uid}-canvas-${card.id}" width="720" height="440"></canvas>` +
        `  </div>` +
        `  <div class="deps-plate-legend"><span id="${uid}-legend-${card.id}">${esc(cardLegendText(card, coolDays))}</span></div>` +
        `</article>`;

      bindCanvasInteraction(
        card.id,
        byId(`${uid}-canvas-${card.id}`),
        byId(`${uid}-stage-${card.id}`),
        "secondary",
        false
      );
      paintPlate(card.id);
    }

    function setSecondaryLens(lensId) {
      if (disposed || !SECONDARY_LENSES.some((l) => l.id === lensId)) return;
      const prevLens = state.secondaryLens;
      if (prevLens === lensId && secondaryHostEl && secondaryHostEl.innerHTML) return;

      if (prevLens && prevLens !== "deps_tree" && prevLens !== "deps_flow") {
        if (state.hoveredPlate === prevLens && !state.hoveredIsModal) {
          state.hoveredPlate = null;
          state.hoveredHit = null;
          state.hoveredPurl = null;
        }
        const prevRend = renderers.get(prevLens);
        if (prevRend && typeof prevRend.dispose === "function") prevRend.dispose();
        renderers.delete(prevLens);
      }

      state.secondaryLens = lensId;
      renderLensSwitcher();
      renderSecondaryLens();
    }

    function syncPlateLegends() {
      renderFlowLegend();
      if (state.secondaryLens === "deps_tree") return;
      const card = PLATE_META_BY_ID[state.secondaryLens];
      if (!card) return;
      const legEl = byId(`${uid}-legend-${card.id}`);
      if (legEl) legEl.textContent = cardLegendText(card, getCoolOffWindow(payload));
    }

    function syncPlateControlButtons(key, val) {
      const roots = [container, modalEl].filter(Boolean);
      for (let r = 0; r < roots.length; r++) {
        const root = roots[r];
        if (typeof root.querySelectorAll !== "function") continue;
        const btns = root.querySelectorAll(`[data-plate-ctl="${key}"]`);
        for (let i = 0; i < btns.length; i++) {
          const b = btns[i];
          const active = b.getAttribute("data-val") === val;
          if (b.classList && typeof b.classList.toggle === "function") {
            b.classList.toggle("is-active", active);
          }
          if (typeof b.setAttribute === "function") {
            if (b.getAttribute("role") === "radio") {
              b.setAttribute("aria-checked", String(active));
            } else {
              b.setAttribute("aria-pressed", String(active));
            }
          }
        }
      }
    }

    function bindCanvasInteraction(plateId, canvasEl, stageEl, scopeKey, isModal) {
      if (!canvasEl) return;
      const modalFlag = !!isModal;
      const bind = (el, type, fn) => onScoped(scopeKey || "secondary", el, type, fn);
      const toCoords = (clientX, clientY) => {
        const rect = typeof canvasEl.getBoundingClientRect === "function"
          ? canvasEl.getBoundingClientRect()
          : { left: 0, top: 0, width: canvasEl.clientWidth || 720, height: canvasEl.clientHeight || 400 };
        // Canvas CSS dimensions match layout logical dimensions 1:1 at native DPR (no ctx.scale zoom).
        const x = (clientX || 0) - rect.left;
        const y = (clientY || 0) - rect.top;
        return { x, y, pointer: { x: clientX || 0, y: clientY || 0 } };
      };

      let lastPtr = { x: 0, y: 0 };
      const applyPointer = (clientX, clientY) => {
        const rend = getRenderer(plateId, modalFlag);
        if (!rend) return;
        const { x, y, pointer } = toCoords(clientX, clientY);
        const hit = rend.hitTest(x, y, buildPlateState(plateId));
        const prevKey =
          state.hoveredPlate === plateId && state.hoveredIsModal === modalFlag
            ? plateHitKey(state.hoveredHit)
            : null;
        const nextKey = plateHitKey(hit);
        const changed = prevKey !== nextKey;
        if (changed) {
          state.hoveredPlate = plateId;
          state.hoveredIsModal = modalFlag;
          state.hoveredHit = hit;
          state.hoveredPurl = hit && hit.purl ? hit.purl : null;
          paintPlate(plateId, canvasEl, stageEl, modalFlag);
        }
        if (hit && hit.node) {
          showPackagePreview(hit.node, pointer, stageEl, plateId, false);
        } else if (dockCtrl) {
          dockCtrl.scheduleHide();
        }
      };

      bind(canvasEl, "mousemove", (ev) => {
        const cx = (ev && ev.clientX) || 0;
        const cy = (ev && ev.clientY) || 0;
        lastPtr = { x: cx, y: cy };
        if (dockCtrl && dockCtrl.shouldFreeze(lastPtr, () => applyPointer(lastPtr.x, lastPtr.y))) {
          return;
        }
        applyPointer(cx, cy);
      });

      bind(canvasEl, "mouseleave", () => {
        if (state.hoveredPlate === plateId && state.hoveredIsModal === modalFlag) {
          state.hoveredPlate = null;
          state.hoveredIsModal = false;
          state.hoveredHit = null;
          state.hoveredPurl = null;
          paintPlate(plateId, canvasEl, stageEl, modalFlag);
        }
        if (dockCtrl) dockCtrl.scheduleHide();
      });

      bind(canvasEl, "click", (ev) => {
        const rend = getRenderer(plateId, modalFlag);
        if (!rend) return;
        const { x, y, pointer } = toCoords((ev && ev.clientX) || 0, (ev && ev.clientY) || 0);
        const pState = buildPlateState(plateId);
        const hit = rend.hitTest(x, y, pState);
        if (!hit) {
          if (plateId === "deps_flow" && state.selectedPurl !== null) {
            clearSelection();
          }
          return;
        }
        const res = rend.onClick(hit, pState);
        if (res && res.action === "drill") {
          state.treemapDrillEco = res.drillEcosystem || null;
          state.treemapDrillOwner = res.drillOwner || null;
          if (state.secondaryLens === "deps_treemap") paintPlate("deps_treemap");
          if (state.activeModalPlate === "deps_treemap") {
            paintPlate("deps_treemap", byId(`${uid}-modal-canvas`), byId(`${uid}-modal-body`), true);
          }
          return;
        }
        if (res && res.purl) {
          if (plateId === "deps_flow" && res.purl === state.selectedPurl) {
            clearSelection();
            return;
          }
          selectPackage(res.purl);
          if (ev && ev.shiftKey && res.node) {
            showPackagePreview(res.node, pointer, stageEl, plateId, true);
          }
        }
      });
    }

    function updateTreemapBreadcrumb(layout) {
      const el = byId(`${uid}-treemap-crumb`);
      if (!el || !layout || !Array.isArray(layout.breadcrumb)) return;
      el.innerHTML = layout.breadcrumb
        .map((bc, idx) => {
          const sep = idx > 0 ? `<span class="deps-path-arrow">/</span>` : "";
          return `${sep}<button type="button" class="deps-breadcrumb-btn" data-drill-eco="${esc(bc.drillEcosystem || "")}" data-drill-owner="${esc(bc.drillOwner || "")}">${esc(bc.label)}</button>`;
        })
        .join("");
    }

    function paintPlate(plateId, customCanvas, customStage, isModal) {
      const modalFlag = !!isModal;
      const rend = getRenderer(plateId, modalFlag);
      const canvasEl = customCanvas || byId(`${uid}-canvas-${plateId}`);
      const stageEl = customStage || byId(`${uid}-stage-${plateId}`);
      if (!rend || !canvasEl) return;

      const pState = buildPlateState(plateId);
      const isFlow = plateId === "deps_flow";

      if (isFlow && !modalFlag) {
        const noLockWarn = getNoLockfileWarning(payload);
        const heroEmptyEl = byId(`${uid}-hero-empty`);
        if (noLockWarn) {
          if (heroEmptyEl) {
            heroEmptyEl.innerHTML = esc(noLockWarn);
            heroEmptyEl.hidden = false;
          }
          canvasEl.hidden = true;
          if (stageEl && stageEl.classList) stageEl.classList.remove("is-hero-expanded");
          if (stageEl && stageEl.style) stageEl.style.height = "auto";
          lastFlowLayout = null;
          renderFlowLegend();
          return;
        }
        if (heroEmptyEl) {
          heroEmptyEl.hidden = true;
          heroEmptyEl.innerHTML = "";
        }
        canvasEl.hidden = false;
      }

      const fallbackW = modalFlag ? 1280 : isFlow ? 960 : 720;
      const fallbackH = modalFlag ? 720 : isFlow ? 540 : 440;
      const cssW = Math.max(240, (stageEl && stageEl.clientWidth) || fallbackW);
      const z = modalFlag ? 1 : state.zoom[plateId] || 1;
      const dpr = (win && Number.isFinite(win.devicePixelRatio) && win.devicePixelRatio) || 1;

      let targetW;
      let targetH;
      if (isFlow) {
        const isExpanded = state.flowDensity === "expanded";
        if (!modalFlag) {
          const desiredH =
            DP && typeof DP.computeFlowDesiredHeight === "function"
              ? DP.computeFlowDesiredHeight(
                  payload,
                  pState,
                  isExpanded ? { w: cssW } : { w: cssW, maxFitHeight: standalone ? 660 : 580 }
                )
              : isExpanded
                ? 960
                : standalone
                  ? 560
                  : 500;
          if (stageEl && stageEl.classList) {
            stageEl.classList.toggle("is-hero-expanded", isExpanded);
          }
          if (stageEl && stageEl.style) {
            stageEl.style.height = isExpanded ? "" : `${desiredH}px`;
          }
          targetW = Math.max(240, Math.round(cssW * z));
          targetH = Math.max(200, Math.round(desiredH * z));
          if (canvasEl.style) {
            canvasEl.style.width = z === 1 ? "100%" : `${targetW}px`;
            canvasEl.style.height = isExpanded || z !== 1 ? `${targetH}px` : "100%";
          }
        } else {
          const modalCssH = Math.max(240, (stageEl && stageEl.clientHeight) || fallbackH);
          const expandedH =
            isExpanded && DP && typeof DP.computeFlowDesiredHeight === "function"
              ? DP.computeFlowDesiredHeight(payload, pState, { w: cssW })
              : modalCssH;
          targetW = Math.max(240, Math.round(cssW));
          targetH = Math.max(240, Math.round(isExpanded ? Math.max(modalCssH, expandedH) : modalCssH));
          if (canvasEl.style) {
            canvasEl.style.width = "100%";
            canvasEl.style.height = isExpanded ? `${targetH}px` : "100%";
          }
        }
      } else {
        const cssH = Math.max(200, (stageEl && stageEl.clientHeight) || fallbackH);
        targetW = Math.max(240, Math.round(cssW * z));
        targetH = Math.max(200, Math.round(cssH * z));
        if (canvasEl.style) {
          canvasEl.style.width = z === 1 ? "100%" : `${targetW}px`;
          canvasEl.style.height = z === 1 ? "100%" : `${targetH}px`;
        }
      }

      let ctx = null;
      if (VC && typeof VC.setupHiDpiCanvas === "function") {
        const res = VC.setupHiDpiCanvas(canvasEl, targetW, targetH, dpr);
        ctx = res ? res.ctx : null;
      }
      if (!ctx && typeof canvasEl.getContext === "function") {
        ctx = canvasEl.getContext("2d");
      }
      if (!ctx) return;

      const pal = readPalette();
      const isHoveredHere = state.hoveredPlate === plateId && state.hoveredIsModal === modalFlag;
      const hoverState = isHoveredHere
        ? { purl: state.hoveredPurl, hit: state.hoveredHit, selectedPurl: state.selectedPurl }
        : state.selectedPurl
          ? { selectedPurl: state.selectedPurl }
          : null;

      const rendered = rend.render(ctx, payload, pState, { w: targetW, h: targetH, dpr }, pal, hoverState);
      if (isFlow && !modalFlag) {
        lastFlowLayout = rendered && rendered.layout ? rendered.layout : null;
        renderFlowLegend();
      }
      if (plateId === "deps_treemap" && rendered && rendered.layout) {
        updateTreemapBreadcrumb(rendered.layout);
      }
    }

    function repaintPlate(plateId, invalidateScope) {
      if (disposed) return;
      const rend = renderers.get(plateId);
      if (rend && invalidateScope) rend.invalidate(invalidateScope);
      if (plateId === "deps_flow" || state.secondaryLens === plateId) {
        paintPlate(plateId);
      }
      if (state.activeModalPlate === plateId) {
        const mRend = modalRenderers.get(plateId);
        if (mRend && invalidateScope) mRend.invalidate(invalidateScope);
        paintPlate(plateId, byId(`${uid}-modal-canvas`), byId(`${uid}-modal-body`), true);
      }
    }

    function repaintAllPlates(invalidateScope) {
      if (disposed) return;
      const flowRend = renderers.get("deps_flow");
      if (flowRend && invalidateScope) flowRend.invalidate(invalidateScope);
      paintPlate("deps_flow");

      if (state.secondaryLens && state.secondaryLens !== "deps_tree") {
        const secRend = renderers.get(state.secondaryLens);
        if (secRend && invalidateScope) secRend.invalidate(invalidateScope);
        paintPlate(state.secondaryLens);
      }
      if (invalidateScope) {
        for (const mRend of modalRenderers.values()) {
          mRend.invalidate(invalidateScope);
        }
      }
      if (state.activeModalPlate) {
        paintPlate(state.activeModalPlate, byId(`${uid}-modal-canvas`), byId(`${uid}-modal-body`), true);
      }
    }

    // ── Modals: Fullscreen Plate, Cycle Inspector, ⌘K Search ───────────────

    function openPlateModal(plateId) {
      if (!modalEl) return;
      const card = PLATE_META_BY_ID[plateId];
      if (!card) return;
      state.activeModalPlate = plateId;
      modalEl.innerHTML =
        `<div class="deps-plate-modal-card">` +
        `  <div class="deps-plate-head">` +
        `    <div class="deps-plate-title-wrap"><div class="deps-plate-kicker">${esc(card.kicker)} · Expanded</div><h3 class="deps-plate-title">${esc(card.title)}</h3></div>` +
        `    <div class="deps-plate-controls">${plateControlsHtml(card)}<button type="button" class="deps-btn" id="${uid}-modal-close">Close (ESC)</button></div>` +
        `  </div>` +
        `  <div class="deps-plate-modal-body" id="${uid}-modal-body"><canvas id="${uid}-modal-canvas" width="1280" height="720"></canvas></div>` +
        `</div>`;
      modalEl.classList.add("is-open");
      modalEl.setAttribute("aria-hidden", "false");
      clearSectionCleanups("modal");
      const mCanvas = byId(`${uid}-modal-canvas`);
      const mBody = byId(`${uid}-modal-body`);
      bindCanvasInteraction(plateId, mCanvas, mBody, "modal", true);
      paintPlate(plateId, mCanvas, mBody, true);
      const closeBtn = byId(`${uid}-modal-close`);
      if (closeBtn) onScoped("modal", closeBtn, "click", closeModals);
    }

    function openCycles() {
      if (!cyclesEl) return;
      const cycles = (payload.metrics && Array.isArray(payload.metrics.cycles) ? payload.metrics.cycles : []);
      const listHtml =
        cycles.length > 0
          ? cycles
              .map((cyc, idx) => {
                const labels = cyc.map((p) => {
                  const n = hasOwn(payload.nodes, p) ? payload.nodes[p] : null;
                  return n ? `${n.name}@${formatDepVersion(n.version)}` : p;
                });
                return (
                  `<button type="button" class="deps-cycle-item" data-select-purl="${esc(cyc[0])}">` +
                  `  <strong>SCC Cycle #${idx + 1} (${cyc.length} packages)</strong>` +
                  `  <span>${esc(labels.join(" -> "))}</span>` +
                  `</button>`
                );
              })
              .join("")
          : `<div class="deps-empty-state">No strongly connected dependency cycles detected.</div>`;

      cyclesEl.innerHTML =
        `<div class="deps-cycle-card">` +
        `  <div class="deps-plate-head">` +
        `    <div class="deps-plate-title-wrap"><div class="deps-plate-kicker">Tarjan SCC Analysis</div><h3 class="deps-plate-title">Dependency Cycles (${cycles.length})</h3></div>` +
        `    <button type="button" class="deps-btn" id="${uid}-cycles-close">Close</button>` +
        `  </div>` +
        `  <div class="deps-cycle-body">${listHtml}</div>` +
        `</div>`;
      cyclesEl.classList.add("is-open");
      cyclesEl.setAttribute("aria-hidden", "false");
      clearSectionCleanups("cycles");
      const closeBtn = byId(`${uid}-cycles-close`);
      if (closeBtn) onScoped("cycles", closeBtn, "click", closeModals);
    }

    let searchIndex = buildDepsSearchIndex(payload);

    function renderCmdkResults(q) {
      if (!cmdkResultsEl || !cmdkStatsEl) return;
      const hits = searchDepsIndex(searchIndex, q, 40);
      cmdkStatsEl.textContent = `${fmtNum(hits.length)} result${hits.length === 1 ? "" : "s"} across ${fmtNum(searchIndex.length)} indexed packages, advisories, and licenses`;
      cmdkResultsEl.innerHTML =
        hits.length > 0
          ? hits.map((it) => renderSearchItemHtml(it, VC)).join("")
          : `<div class="deps-empty-state">No matching packages, advisories, or licenses.</div>`;
    }

    function openSearch() {
      if (!cmdkEl) return;
      cmdkEl.classList.add("is-open");
      cmdkEl.setAttribute("aria-hidden", "false");
      if (cmdkInputEl) {
        cmdkInputEl.value = "";
        if (typeof cmdkInputEl.focus === "function") cmdkInputEl.focus();
      }
      renderCmdkResults("");
    }

    function closeModals() {
      state.activeModalPlate = null;
      clearSectionCleanups("modal");
      clearSectionCleanups("cycles");
      if (state.hoveredIsModal) {
        state.hoveredPlate = null;
        state.hoveredIsModal = false;
        state.hoveredHit = null;
        state.hoveredPurl = null;
      }
      if (modalEl) {
        modalEl.classList.remove("is-open");
        modalEl.setAttribute("aria-hidden", "true");
      }
      if (cyclesEl) {
        cyclesEl.classList.remove("is-open");
        cyclesEl.setAttribute("aria-hidden", "true");
      }
      if (cmdkEl) {
        cmdkEl.classList.remove("is-open");
        cmdkEl.setAttribute("aria-hidden", "true");
      }
    }

    function selectPackage(purl) {
      if (!purl || !hasOwn(payload.nodes, purl)) return;
      state.selectedPurl = purl;
      renderReverseDrawer();
      renderFlowLegend();
      if (state.secondaryLens === "deps_tree") renderTree();
      repaintAllPlates();
    }

    function clearSelection() {
      if (state.selectedPurl === null) return;
      state.selectedPurl = null;
      renderReverseDrawer();
      renderFlowLegend();
      if (state.secondaryLens === "deps_tree") renderTree();
      repaintAllPlates();
    }

    // ── Live Advisory Refresh (POST /api/deps/refresh-advisories) ──────────

    async function triggerLiveAdvisoryRefresh() {
      if (disposed || !liveApiBase || state.refreshingAdvisories) return;
      const fetchImpl = o.fetchFn || (win && typeof win.fetch === "function" ? win.fetch.bind(win) : null);
      if (!fetchImpl) return;
      state.refreshingAdvisories = true;
      state.statusMsg = "Refreshing OSV security advisories...";
      state.statusTone = "";
      renderDeck();
      renderBanner();
      try {
        const resp = await fetchImpl(`${liveApiBase}/deps/refresh-advisories`, {
          method: "POST",
          credentials: "same-origin",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
          },
          body: "{}",
        });
        if (disposed) return;
        if (!resp || !resp.ok) {
          let serverErr = null;
          if (resp && resp.status === 409 && typeof resp.json === "function") {
            try {
              const errBody = await resp.json();
              if (disposed) return;
              if (errBody && typeof errBody.error === "string" && errBody.error.trim()) {
                serverErr = errBody.error.trim();
              }
            } catch (_parseErr) {
              serverErr = null;
            }
          }
          const err = new Error(serverErr || `HTTP ${resp ? resp.status : "error"}`);
          err.userMessage = serverErr;
          throw err;
        }
        const nextPayload = await resp.json();
        if (disposed) return;
        state.refreshingAdvisories = false;
        state.statusMsg = "Advisories refreshed from OSV.";
        state.statusTone = "ok";
        updatePayload(nextPayload);
      } catch (err) {
        if (disposed) return;
        state.refreshingAdvisories = false;
        const detail = err && typeof err.userMessage === "string" && err.userMessage ? err.userMessage : null;
        state.statusMsg = detail
          ? `Could not refresh advisories: ${detail}`
          : "Could not refresh security advisories from the local server.";
        state.statusTone = "error";
        renderDeck();
        renderBanner();
      }
    }

    // ── Delegated Event Handling ───────────────────────────────────────────

    function handleWorkbenchClick(ev) {
      const t = ev && ev.target;
      if (!t) return;
      if (t === modalEl || t === cyclesEl || t === cmdkEl) {
        closeModals();
        return;
      }
      if (typeof t.closest !== "function") return;

      const kpiAct = t.closest("[data-kpi-action]");
      if (kpiAct) {
        const act = kpiAct.getAttribute("data-kpi-action");
        const isTriggerBtn = !!t.closest(".deps-kpi-trigger");
        if (!isTriggerBtn && win && typeof win.getSelection === "function") {
          const selText = String(win.getSelection() || "").trim();
          if (selText) return;
        }
        if (act === "open-cycles") {
          openCycles();
          return;
        }
        if (act === "risk-cooloff" || act === "risk-duplicates" || act === "risk-cve") {
          const targetRisk = act.slice(5);
          state.risk = state.risk === targetRisk ? "all" : targetRisk;
          state.collapsedRows.clear();
          renderKpis();
          renderFilterBar();
          repaintPlate("deps_flow", "layout");
          if (state.secondaryLens === "deps_tree") renderTree();
          return;
        }
      }

      const clearPinBtn = t.closest("[data-clear-pin]");
      if (clearPinBtn) {
        clearSelection();
        return;
      }

      const resetBtn = t.closest("[data-reset-filters]");
      if (resetBtn) {
        state.ecosystem = "all";
        state.scopes = new Set(ALL_SCOPE_IDS);
        state.risk = "all";
        state.query = "";
        state.collapsedRows.clear();
        renderKpis();
        renderFilterBar();
        if (state.secondaryLens === "deps_tree") renderTree();
        repaintAllPlates("layout");
        return;
      }

      const lensBtn = t.closest("[data-secondary-lens]");
      if (lensBtn) {
        const nextLens = lensBtn.getAttribute("data-secondary-lens");
        if (nextLens) setSecondaryLens(nextLens);
        return;
      }

      const ecoBtn = t.closest("[data-filter-eco]");
      if (ecoBtn) {
        const nextEco = ecoBtn.getAttribute("data-filter-eco") || "all";
        state.ecosystem = nextEco;
        if (state.treemapDrillEco && nextEco !== "all" && state.treemapDrillEco !== nextEco) {
          state.treemapDrillEco = null;
          state.treemapDrillOwner = null;
        }
        renderFilterBar();
        if (state.secondaryLens === "deps_tree") renderTree();
        repaintAllPlates("layout");
        return;
      }

      const presetBtn = t.closest("[data-scope-preset]");
      if (presetBtn) {
        const preset = presetBtn.getAttribute("data-scope-preset");
        if (preset === "runtime") {
          state.scopes = new Set(["runtime"]);
        } else {
          state.scopes = new Set(ALL_SCOPE_IDS);
        }
        renderFilterBar();
        if (state.secondaryLens === "deps_tree") renderTree();
        repaintAllPlates("layout");
        return;
      }

      const scBtn = t.closest("[data-filter-scope]");
      if (scBtn) {
        const sc = scBtn.getAttribute("data-filter-scope");
        if (state.scopes.has(sc)) {
          if (state.scopes.size > 1) state.scopes.delete(sc);
        } else if (sc) {
          state.scopes.add(sc);
        }
        renderFilterBar();
        if (state.secondaryLens === "deps_tree") renderTree();
        repaintAllPlates("layout");
        return;
      }

      const rkBtn = t.closest("[data-filter-risk]");
      if (rkBtn) {
        state.risk = rkBtn.getAttribute("data-filter-risk") || "all";
        state.collapsedRows.clear();
        renderKpis();
        renderFilterBar();
        repaintPlate("deps_flow", "layout");
        if (state.secondaryLens === "deps_tree") renderTree();
        return;
      }

      const treeAct = t.closest("[data-tree-action]");
      if (treeAct) {
        const act = treeAct.getAttribute("data-tree-action");
        const model = buildTreeModel(payload, {
          ecosystem: state.ecosystem,
          scopes: state.scopes,
          risk: state.risk,
          query: state.query,
        });
        if (act === "collapse-all") {
          state.expandedRows.clear();
          state.collapsedRows.clear();
          if (state.query || state.risk !== "all") {
            const walkCollapse = (rows) => {
              for (let i = 0; i < rows.length; i++) {
                if (rows[i].children.length > 0) {
                  state.collapsedRows.add(rows[i].id);
                  walkCollapse(rows[i].children);
                }
              }
            };
            model.bands.forEach((b) => walkCollapse(b.rows));
          }
        } else if (act === "expand-all") {
          state.collapsedRows.clear();
          const walkExpand = (rows) => {
            for (let i = 0; i < rows.length; i++) {
              if (rows[i].children.length > 0) {
                state.expandedRows.add(rows[i].id);
                walkExpand(rows[i].children);
              }
            }
          };
          model.bands.forEach((b) => walkExpand(b.rows));
        }
        renderTree();
        return;
      }

      const bandTog = t.closest("[data-toggle-band]");
      if (bandTog) {
        const bid = bandTog.getAttribute("data-toggle-band");
        if (state.collapsedBands.has(bid)) state.collapsedBands.delete(bid);
        else state.collapsedBands.add(bid);
        renderTree();
        return;
      }

      const rowTog = t.closest("[data-toggle-row]");
      if (rowTog) {
        const rid = rowTog.getAttribute("data-toggle-row");
        const autoExpand = !!state.query || state.risk !== "all";
        const currentlyExpanded =
          !state.collapsedRows.has(rid) &&
          (state.expandedRows.has(rid) || autoExpand);
        if (currentlyExpanded) {
          state.expandedRows.delete(rid);
          state.collapsedRows.add(rid);
        } else {
          state.collapsedRows.delete(rid);
          state.expandedRows.add(rid);
        }
        renderTree();
        return;
      }

      const whyBtn = t.closest("[data-why-purl],[data-shared-purl],[data-select-purl]");
      if (whyBtn) {
        const p =
          whyBtn.getAttribute("data-why-purl") ||
          whyBtn.getAttribute("data-shared-purl") ||
          whyBtn.getAttribute("data-select-purl");
        if (p) {
          closeModals();
          selectPackage(p);
        }
        return;
      }

      const ctlBtn = t.closest("[data-plate-ctl]");
      if (ctlBtn) {
        const key = ctlBtn.getAttribute("data-plate-ctl");
        const val = ctlBtn.getAttribute("data-val");
        if (key && val && Object.prototype.hasOwnProperty.call(state, key)) {
          state[key] = val;
          syncPlateControlButtons(key, val);
          const targetPlateId = plateIdForControlKey(key);
          if (targetPlateId) {
            repaintPlate(targetPlateId, "layout");
          } else {
            repaintAllPlates("layout");
          }
        }
        return;
      }

      const crumbBtn = t.closest("[data-drill-eco]");
      if (crumbBtn) {
        const de = crumbBtn.getAttribute("data-drill-eco") || null;
        const dw = crumbBtn.getAttribute("data-drill-owner") || null;
        state.treemapDrillEco = de;
        state.treemapDrillOwner = dw;
        if (state.secondaryLens === "deps_treemap") paintPlate("deps_treemap");
        if (state.activeModalPlate === "deps_treemap") {
          paintPlate("deps_treemap", byId(`${uid}-modal-canvas`), byId(`${uid}-modal-body`), true);
        }
        return;
      }

      const zBtn = t.closest("[data-zoom-plate]");
      if (zBtn) {
        const pid = zBtn.getAttribute("data-zoom-plate");
        const rawDir = zBtn.getAttribute("data-zoom-dir");
        const dir = rawDir === "0" ? 0 : Number(rawDir) || 0;
        const cur = state.zoom[pid] || 1;
        const next =
          dir === 0
            ? 1
            : Math.max(0.5, Math.min(2.5, Math.round((cur + dir * 0.25) * 100) / 100));
        state.zoom[pid] = next;
        const pctEl = byId(`${uid}-zpct-${pid}`);
        if (pctEl) pctEl.textContent = `${Math.round(next * 100)}%`;
        paintPlate(pid);
        return;
      }

      const expBtn = t.closest("[data-expand-plate]");
      if (expBtn) {
        openPlateModal(expBtn.getAttribute("data-expand-plate"));
        return;
      }

      const cmdkItem = t.closest("[data-cmdk-type]");
      if (cmdkItem) {
        const cType = cmdkItem.getAttribute("data-cmdk-type");
        const cId = cmdkItem.getAttribute("data-cmdk-id");
        closeModals();
        if (cType === "package") {
          selectPackage(cId);
        } else if (cType === "advisory") {
          state.risk = "cve";
          state.query = cId;
          state.collapsedRows.clear();
          renderKpis();
          renderFilterBar();
          repaintPlate("deps_flow", "layout");
          if (state.secondaryLens === "deps_tree") renderTree();
          const hit = searchIndex.find((x) => x.type === "advisory" && x.id === cId);
          if (hit && hit.affectedPurls && hit.affectedPurls[0]) selectPackage(hit.affectedPurls[0]);
        } else if (cType === "license") {
          state.query = String(cId || "").replace(/^license:/, "");
          state.collapsedRows.clear();
          renderKpis();
          renderFilterBar();
          repaintPlate("deps_flow", "layout");
          if (state.secondaryLens === "deps_tree") renderTree();
        }
      }
    }

    on(container, "click", handleWorkbenchClick);
    if (externalCmdk) {
      on(externalCmdk, "click", (ev) => {
        if (ev && ev.target === externalCmdk) {
          closeModals();
          return;
        }
        handleWorkbenchClick(ev);
      });
    }
    if (externalModal) {
      on(externalModal, "click", (ev) => {
        if (ev && ev.target === externalModal) {
          closeModals();
          return;
        }
        handleWorkbenchClick(ev);
      });
    }

    if (cmdkInputEl) {
      on(cmdkInputEl, "input", () => renderCmdkResults(cmdkInputEl.value || ""));
    }

    if (doc) {
      on(doc, "keydown", (ev) => {
        if (!ev) return;
        if (standalone && (ev.metaKey || ev.ctrlKey) && String(ev.key || "").toLowerCase() === "k") {
          if (typeof ev.preventDefault === "function") ev.preventDefault();
          openSearch();
          return;
        }
        if (ev.key === "Escape") {
          closeModals();
        }
      });
    }

    if (themeCtrl && typeof themeCtrl.subscribe === "function") {
      const unsub = themeCtrl.subscribe(() => repaintAllPlates("base"));
      cleanups.push(unsub);
    }
    if (themeCtrl && typeof themeCtrl.onFontsReady === "function") {
      const offFonts = themeCtrl.onFontsReady(() => repaintAllPlates("base"));
      if (typeof offFonts === "function") cleanups.push(offFonts);
    }

    if (win) {
      on(win, "resize", () => repaintAllPlates("layout"));
    }

    function updatePayload(nextPayload) {
      if (disposed) return;
      payload = normalizePayload(nextPayload);
      searchIndex = buildDepsSearchIndex(payload);
      if (state.selectedPurl && !hasOwn(payload.nodes, state.selectedPurl)) {
        state.selectedPurl = null;
      }
      if (state.treemapDrillEco) {
        const rawNodes = payload.nodes && typeof payload.nodes === "object" ? payload.nodes : {};
        let ecoExists = false;
        let ownerExists = false;
        let hasShared = false;
        for (const k of Object.keys(rawNodes)) {
          const n = rawNodes[k];
          if (!n || typeof n !== "object" || n.isRoot || n.isWorkspace) continue;
          if (n.ecosystem === state.treemapDrillEco) {
            ecoExists = true;
            if ((n.inDegree || 0) >= 2) hasShared = true;
            if (state.treemapDrillOwner && (n.purl === state.treemapDrillOwner || k === state.treemapDrillOwner)) {
              ownerExists = true;
            }
          }
        }
        if (!ecoExists) {
          state.treemapDrillEco = null;
          state.treemapDrillOwner = null;
        } else if (state.treemapDrillOwner) {
          if (state.treemapDrillOwner === "__shared__") {
            if (!hasShared) state.treemapDrillOwner = null;
          } else if (state.treemapDrillOwner !== "__other__" && !ownerExists) {
            state.treemapDrillOwner = null;
          }
        }
      }
      renderDeck();
      renderBanner();
      renderKpis();
      renderFilterBar();
      renderReverseDrawer();
      if (state.secondaryLens === "deps_tree") renderTree();
      syncPlateLegends();
      repaintAllPlates("all");
    }

    // Initial render (Hero Flow Graph + Single Active Secondary Lens = 2 canvases total!)
    renderDeck();
    renderBanner();
    renderKpis();
    renderFilterBar();
    renderHeroShell();
    renderReverseDrawer();
    renderLensSwitcher();
    renderSecondaryLens();
    paintPlate("deps_flow");

    function dispose() {
      if (disposed) return;
      disposed = true;
      for (const key of Object.keys(sectionCleanups)) {
        clearSectionCleanups(key);
      }
      if (unbindThemeBtn) {
        unbindThemeBtn();
        unbindThemeBtn = null;
      }
      for (const rend of renderers.values()) {
        if (rend && typeof rend.dispose === "function") rend.dispose();
      }
      renderers.clear();
      for (const rend of modalRenderers.values()) {
        if (rend && typeof rend.dispose === "function") rend.dispose();
      }
      modalRenderers.clear();
      for (let i = 0; i < cleanups.length; i++) {
        try {
          cleanups[i]();
        } catch (_err) {
          // Ignore teardown errors
        }
      }
      cleanups.length = 0;
      if (ownedThemeCtrl && themeCtrl && typeof themeCtrl.dispose === "function") {
        themeCtrl.dispose();
      }
    }

    return {
      updatePayload,
      repaint: () => repaintAllPlates("all"),
      selectPackage,
      clearSelection,
      setSecondaryLens,
      openSearch,
      openCycles,
      closeModals,
      refreshAdvisories: triggerLiveAdvisoryRefresh,
      getState: () => ({
        ecosystem: state.ecosystem,
        scopes: Array.from(state.scopes),
        risk: state.risk,
        query: state.query,
        selectedPurl: state.selectedPurl,
        flowDensity: state.flowDensity,
        flowColorAxis: state.flowColorAxis,
        flowEdgeMode: state.flowEdgeMode,
        secondaryLens: state.secondaryLens,
        watershedMode: state.watershedMode,
        treemapMeasure: state.treemapMeasure,
        treemapDrillEco: state.treemapDrillEco,
        treemapDrillOwner: state.treemapDrillOwner,
        disposed,
      }),
      dispose,
    };
  }

  // ── Standalone Browser Boot ──────────────────────────────────────────────

  function wireLiveFontsetSwitcher(doc, win, themeCtrl, fetchFn) {
    let switcherDisposed = false;
    let detachListener = null;
    const teardown = () => {
      switcherDisposed = true;
      if (typeof detachListener === "function") {
        detachListener();
        detachListener = null;
      }
    };
    if (!doc || typeof doc.getElementById !== "function") return teardown;
    if (!doc.getElementById("deps-fontset-slot")) return teardown;

    const liveFonts = win && win.VizzLiveFonts && typeof win.VizzLiveFonts === "object" ? win.VizzLiveFonts : null;
    const loadCatalog =
      liveFonts && typeof liveFonts.load === "function"
        ? () => Promise.resolve(liveFonts.load())
        : () => {
            const f = fetchFn || (win && typeof win.fetch === "function" ? win.fetch.bind(win) : null);
            if (!f) return Promise.resolve(null);
            const apiBase = (win && win.__VIZZ_LIVE_API__) || "/api";
            return f(`${apiBase}/fonts/fontsets`, { credentials: "same-origin" })
              .then((r) => (r && r.ok ? r.json() : null))
              .catch(() => null);
          };

    loadCatalog()
      .then((cat) => {
        if (switcherDisposed || !cat || !Array.isArray(cat.fontsets)) return;
        const slotEl = doc.getElementById("deps-fontset-slot");
        if (!slotEl) return;
        const usable = cat.fontsets.filter(
          (f) => f && (f.status === "cached" || f.status === "stale" || f.status === "system")
        );
        if (usable.length < 2 || doc.getElementById("deps-sel-fontset")) return;

        const cur =
          (liveFonts && typeof liveFonts.getCurrent === "function" && liveFonts.getCurrent()) ||
          (doc.documentElement && doc.documentElement.getAttribute && doc.documentElement.getAttribute("data-app-font")) ||
          cat.active ||
          cat.default ||
          "public";

        const wrap = doc.createElement("label");
        wrap.className = "deps-fontset-ctl";
        wrap.setAttribute("for", "deps-sel-fontset");
        const lbl = doc.createElement("span");
        lbl.textContent = "Font";
        const sel = doc.createElement("select");
        sel.className = "deps-select";
        sel.id = "deps-sel-fontset";
        sel.setAttribute("aria-label", "Select interface fontset");

        const byIdMap = Object.create(null);
        for (let i = 0; i < cat.fontsets.length; i++) {
          const f = cat.fontsets[i];
          if (!f || !f.id) continue;
          byIdMap[f.id] = f;
          const opt = doc.createElement("option");
          opt.value = f.id;
          const ready = f.status === "cached" || f.status === "stale" || f.status === "system";
          opt.textContent = ready ? f.label || f.id : `${f.label || f.id} (not cached)`;
          opt.disabled = !ready;
          if (f.id === cur) opt.selected = true;
          sel.appendChild(opt);
        }

        const storageKey =
          liveFonts && typeof liveFonts.storageKey === "string" && liveFonts.storageKey
            ? liveFonts.storageKey
            : "vizz-fontset";

        const applySelectedFontset = (id, persist) => {
          if (switcherDisposed) return;
          const meta = byIdMap[id];
          if (!meta || (meta.status !== "cached" && meta.status !== "stale" && meta.status !== "system")) {
            return;
          }
          if (liveFonts && typeof liveFonts.apply === "function") {
            liveFonts.apply(id, persist);
            return;
          }
          if (doc.documentElement && doc.documentElement.setAttribute) {
            doc.documentElement.setAttribute("data-app-font", id);
          }
          if (persist) {
            try {
              const st = win && win.localStorage;
              if (st && typeof st.setItem === "function") st.setItem(storageKey, id);
            } catch (_err) {
              // Ignore storage access errors in sandboxed contexts
            }
          }
          const linkEl = doc.getElementById("vizz-fontset-css");
          if (linkEl && String(linkEl.tagName || "").toUpperCase() === "LINK" && meta.cssUrl) {
            linkEl.setAttribute("href", meta.cssUrl);
          }
          if (themeCtrl && typeof themeCtrl.bumpFontEpoch === "function") {
            themeCtrl.bumpFontEpoch();
          }
        };

        const onChange = () => applySelectedFontset(sel.value, true);
        sel.addEventListener("change", onChange);
        detachListener = () => {
          if (typeof sel.removeEventListener === "function") {
            sel.removeEventListener("change", onChange);
          }
        };

        wrap.appendChild(lbl);
        wrap.appendChild(sel);
        slotEl.appendChild(wrap);
        slotEl.hidden = false;

        try {
          const st = win && win.localStorage;
          const saved = st && typeof st.getItem === "function" ? st.getItem(storageKey) : null;
          if (saved && byIdMap[saved] && saved !== cur) {
            const meta = byIdMap[saved];
            const ready =
              meta && (meta.status === "cached" || meta.status === "stale" || meta.status === "system");
            if (ready) {
              sel.value = saved;
              applySelectedFontset(saved, false);
            }
          }
        } catch (_err) {
          // Ignore storage access errors in sandboxed contexts
        }
      })
      .catch(() => {});

    return teardown;
  }

  function bootStandaloneDepsApp(opts) {
    const o = opts && typeof opts === "object" ? opts : {};
    const doc = o.doc || (typeof document !== "undefined" ? document : null);
    const win = o.win || (typeof window !== "undefined" ? window : null);
    if (!doc || typeof doc.getElementById !== "function") return null;

    const pageEl = doc.getElementById("deps-page");
    const dataEl = doc.getElementById("vizz-deps-data");
    if (!pageEl) return null;

    let payload = null;
    if (dataEl && dataEl.textContent) {
      try {
        payload = JSON.parse(dataEl.textContent);
      } catch (_err) {
        payload = null;
      }
    }
    if (!payload && win && win.__VIZZ_DEPS__) {
      payload = win.__VIZZ_DEPS__;
    }
    if (!payload) return null;

    const isLive =
      (pageEl.getAttribute && pageEl.getAttribute("data-live") === "1") ||
      (doc.documentElement &&
        doc.documentElement.getAttribute &&
        doc.documentElement.getAttribute("data-live") === "1") ||
      !!(win && win.__VIZZ_LIVE_API__);

    const AS = o.AtlasShell || DEFAULT_AS;
    const createdThemeCtrl = !o.themeCtrl && AS && typeof AS.createThemeController === "function";
    const themeCtrl =
      o.themeCtrl ||
      (createdThemeCtrl ? AS.createThemeController({ doc, storageKey: "vizz-theme" }) : null);

    const handle = mountDepsWorkbench(pageEl, payload, {
      ...o,
      doc,
      win,
      themeCtrl,
      standalone: true,
      liveApi: isLive ? (win && win.__VIZZ_LIVE_API__) || "/api" : null,
    });

    let fontSwitcherCleanup = null;
    if (isLive) {
      fontSwitcherCleanup = wireLiveFontsetSwitcher(doc, win, themeCtrl, o.fetchFn);
    }

    const baseDispose = handle.dispose;
    let outerDisposed = false;
    return {
      ...handle,
      dispose() {
        if (outerDisposed) return;
        outerDisposed = true;
        if (typeof fontSwitcherCleanup === "function") {
          fontSwitcherCleanup();
          fontSwitcherCleanup = null;
        }
        baseDispose();
        if (createdThemeCtrl && themeCtrl && typeof themeCtrl.dispose === "function") {
          themeCtrl.dispose();
        }
      },
    };
  }

  // Auto-boot in browser when #vizz-deps-data and #deps-page are already present
  if (typeof window !== "undefined" && typeof document !== "undefined") {
    const tryAutoBoot = () => {
      if (document.getElementById("deps-page") && (document.getElementById("vizz-deps-data") || window.__VIZZ_DEPS__)) {
        bootStandaloneDepsApp();
      }
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", tryAutoBoot, { once: true });
    } else {
      tryAutoBoot();
    }
  }

  const VizzDepsApp = Object.freeze({
    safeExternalUrl,
    formatDepVersion,
    isGitCommitSha,
    buildTreeModel,
    findReversePathsToRoots,
    buildPackageTooltipSpec,
    buildDepsSearchIndex,
    searchDepsIndex,
    renderSearchItemHtml,
    mountDepsWorkbench,
    bootStandaloneDepsApp,
  });

  if (typeof module !== "undefined" && module.exports) module.exports = VizzDepsApp;
  if (typeof window !== "undefined") window.VizzDepsApp = VizzDepsApp;
})();
