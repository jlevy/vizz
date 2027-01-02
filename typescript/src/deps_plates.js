// Cross-Ecosystem Dependency Visualization — Seven Canvas2D PlateRegistry Plates.
// Zero-dependency ES2020 UMD/CJS module (`window.VizzDepsPlates` / `module.exports`).
// Plates: deps_flow, deps_treemap, deps_bowtie, deps_radial, deps_watershed
// (watershed|hive), deps_matrix, deps_terrain.
(function () {
  "use strict";

  const ECOSYSTEM_COLORS = Object.freeze({
    light: Object.freeze({
      cargo: "#c86222",
      pypi: "#1f78c1",
      npm: "#1b8a6b",
      lean: "#6d4aff",
      unknown: "#6b7280",
    }),
    dark: Object.freeze({
      cargo: "#eb9a5c",
      pypi: "#68b5f8",
      npm: "#4fd1a5",
      lean: "#a992ff",
      unknown: "#9ca3af",
    }),
  });

  const GIT_SHA40_RE = /^[0-9a-f]{40}$/i;

  function formatDepVersion(ver) {
    if (ver == null) return "";
    const s = String(ver);
    const trimmed = s.trim();
    return GIT_SHA40_RE.test(trimmed) ? trimmed.slice(0, 12) : s;
  }

  const SCOPE_COLORS = Object.freeze({
    light: Object.freeze({
      runtime: "#1474b8",
      optional: "#6b57c7",
      peer: "#008491",
      build: "#c46d12",
      dev: "#6b7280",
      unknown: "#77808a",
    }),
    dark: Object.freeze({
      runtime: "#68b5f8",
      optional: "#b493f5",
      peer: "#2ec9d6",
      build: "#f3a74d",
      dev: "#9aa3ae",
      unknown: "#8f99a4",
    }),
  });

  const SEVERITY_COLORS = Object.freeze({
    light: Object.freeze({
      CRITICAL: "#b82218",
      HIGH: "#c93b2b",
      MODERATE: "#c46d12",
      LOW: "#9a7408",
      UNKNOWN: "#6b7280",
      NONE: "#157a4c",
    }),
    dark: Object.freeze({
      CRITICAL: "#ff6b61",
      HIGH: "#f27468",
      MODERATE: "#f3a74d",
      LOW: "#e6c34c",
      UNKNOWN: "#9aa3ae",
      NONE: "#4cd48d",
    }),
  });

  const LICENSE_COLORS = Object.freeze({
    light: Object.freeze({
      permissive: "#157a4c",
      "weak-copyleft": "#c46d12",
      "strong-copyleft": "#c93b2b",
      unknown: "#77808a",
    }),
    dark: Object.freeze({
      permissive: "#4cd48d",
      "weak-copyleft": "#f3a74d",
      "strong-copyleft": "#f27468",
      unknown: "#9aa3ae",
    }),
  });

  // Perceptual 6-stop OKLCH release-age temperature scale:
  //   0 cooloff (< coolOffDays) | 1 recent (coolOff..90d) | 2 mature (3mo..2y)
  //   3 aging (2y..5y)          | 4 legacy (>= 5y)        | 5 unknown
  const AGE_RAMPS = Object.freeze({
    light: Object.freeze([
      "#d4462a",
      "#d48218",
      "#2d8a72",
      "#4b6fa5",
      "#7a538f",
      "#8b919c",
    ]),
    dark: Object.freeze([
      "#ff7a5c",
      "#f4b152",
      "#4ec9a8",
      "#7aa4e0",
      "#b88fd4",
      "#7c8492",
    ]),
  });

  const AGE_BUCKETS = Object.freeze([
    Object.freeze({ id: "cooloff", label: "< 14d (Cool-off)", shortLabel: "<14d", index: 0 }),
    Object.freeze({ id: "recent", label: "14d–3mo (Recent)", shortLabel: "14d–3m", index: 1 }),
    Object.freeze({ id: "mature", label: "3mo–2y (Mature)", shortLabel: "3m–2y", index: 2 }),
    Object.freeze({ id: "aging", label: "2y–5y (Aging)", shortLabel: "2y–5y", index: 3 }),
    Object.freeze({ id: "legacy", label: "> 5y (Legacy)", shortLabel: ">5y", index: 4 }),
    Object.freeze({ id: "unknown", label: "Unknown", shortLabel: "Unknown", index: 5 }),
  ]);

  function classifyReleaseAge(ageDays, coolOffDays) {
    if (typeof ageDays !== "number" || !Number.isFinite(ageDays)) {
      return AGE_BUCKETS[5];
    }
    const cool =
      typeof coolOffDays === "number" && Number.isFinite(coolOffDays) && coolOffDays > 0
        ? coolOffDays
        : 14;
    // Clamp clock-skewed negative release ages to 0 so fresh releases classify as cool-off.
    const d = ageDays < 0 ? 0 : ageDays;
    if (d < cool) return AGE_BUCKETS[0];
    if (d < 90) return AGE_BUCKETS[1];
    if (d < 730) return AGE_BUCKETS[2];
    if (d < 1825) return AGE_BUCKETS[3];
    return AGE_BUCKETS[4];
  }

  const SCORECARD_RAMPS = Object.freeze({
    light: Object.freeze(["#c93b2b", "#c46d12", "#008491", "#157a4c", "#77808a"]),
    dark: Object.freeze(["#f27468", "#f3a74d", "#2ec9d6", "#4cd48d", "#9aa3ae"]),
  });

  const SEVERITY_RANK = Object.freeze({
    CRITICAL: 4,
    HIGH: 3,
    MODERATE: 2,
    MEDIUM: 2,
    LOW: 1,
    UNKNOWN: 0,
    NONE: -1,
  });

  const SCOPE_ORDER = Object.freeze(["runtime", "optional", "peer", "build", "dev"]);
  const ALL_SCOPES_SET = new Set(SCOPE_ORDER);

  const _idxCache = new WeakMap();
  const _objIds = new WeakMap();
  let _nextObjId = 1;

  function objId(obj) {
    if (!obj || typeof obj !== "object") return 0;
    let id = _objIds.get(obj);
    if (!id) {
      id = _nextObjId++;
      _objIds.set(obj, id);
    }
    return id;
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function fin(v, fb) {
    return typeof v === "number" && Number.isFinite(v) ? v : fb;
  }

  function cmpText(a, b) {
    const x = String(a == null ? "" : a);
    const y = String(b == null ? "" : b);
    return x < y ? -1 : x > y ? 1 : 0;
  }

  function normPal(pal) {
    const p = pal && typeof pal === "object" ? pal : {};
    const d = !!p.isDark;
    const wReg = fin(p.weightRegular, fin(p.weightNormal, 400));
    const wMed = fin(p.weightMedium, 550);
    const wBold = fin(p.weightBold, 700);
    return {
      isDark: d,
      bg: p.bg || (d ? "#15171e" : "#fafafa"),
      surface: p.surface || (d ? "#1f232d" : "#ffffff"),
      surfaceRaised: p.surfaceRaised || (d ? "#1b1e27" : "#f9fafb"),
      border: p.border || (d ? "#373d48" : "#e3e3e3"),
      borderStrong: p.borderStrong || (d ? "#49515f" : "#d1d5db"),
      borderSubtle: p.borderSubtle || (d ? "#353b45" : "#e5e7eb"),
      text: p.text || (d ? "#e7ebef" : "#121212"),
      textMeta: p.textMeta || (d ? "#b9c0cb" : "#384252"),
      textMuted: p.textMuted || (d ? "#a4acb7" : "#6b7280"),
      accent: p.accent || (d ? "#68b5f8" : "#1474b8"),
      accentSoft: p.accentSoft || (d ? "#1f344d" : "#e5effa"),
      statusError: p.statusError || (d ? "#f27468" : "#c93b2b"),
      statusWarn: p.statusWarn || (d ? "#f3a74d" : "#c46d12"),
      statusOk: p.statusOk || p.statusSuccess || (d ? "#4cd48d" : "#157a4c"),
      fontSans:
        p.fontSans ||
        "'Public Sans', system-ui, -apple-system, BlinkMacSystemFont, sans-serif",
      fontSerif: p.fontSerif || "'Gelasio', Georgia, serif",
      fontMono:
        p.fontMono || "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
      weightRegular: wReg,
      weightNormal: wReg,
      weightMedium: wMed,
      weightBold: wBold,
    };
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

  function fmtAgeDays(days) {
    if (typeof days !== "number" || !Number.isFinite(days)) return "—";
    if (days < 1) return "<1d";
    if (days < 60) return `${Math.round(days)}d`;
    if (days < 730) return `${Math.round(days / 30)}mo`;
    return `${(days / 365).toFixed(1)}y`;
  }

  function effectiveActiveBytes(node) {
    if (!node || node.activePlatform === false) return 0;
    if (typeof node.activePlatformBytes === "number" && node.activePlatformBytes > 0) {
      return node.activePlatformBytes;
    }
    if (typeof node.artifactBytes === "number" && node.artifactBytes > 0) {
      return node.artifactBytes;
    }
    return 0;
  }

  function isDevOnlyNode(node) {
    if (!node || node.isRoot || node.isWorkspace) return false;
    if (node.runtimeReachable) return false;
    const scopes = Array.isArray(node.scopes) ? node.scopes : [];
    return scopes.includes("dev") && !scopes.includes("build");
  }

  function primaryScope(node) {
    if (!node) return "unknown";
    if (node.runtimeReachable) return "runtime";
    const scopes = Array.isArray(node.scopes) ? node.scopes : [];
    for (let i = 0; i < SCOPE_ORDER.length; i++) {
      if (scopes.includes(SCOPE_ORDER[i])) return SCOPE_ORDER[i];
    }
    return "unknown";
  }

  function classifyLicenseFamily(licenses) {
    const list = Array.isArray(licenses)
      ? licenses.filter((x) => typeof x === "string" && x.trim() !== "")
      : typeof licenses === "string" && licenses.trim() !== ""
        ? [licenses.trim()]
        : [];
    if (list.length === 0) return "unknown";
    const joined = list.join(" ").toUpperCase();
    if (joined === "UNKNOWN" || joined === "NON-STANDARD") return "unknown";
    // Dual-licensed with a permissive option (e.g. "MIT OR Apache-2.0", "MIT OR GPL-3.0")
    const orParts = joined.split(/\bOR\b/).map((s) => s.trim());
    const strongRe = /\b(AGPL|GPL-?[23]|SSPL|EUPL|OSL)\b/;
    const weakRe = /\b(LGPL|MPL|EPL|CDDL|CPL|CC-BY-SA)\b/;
    const permRe = /\b(MIT|APACHE|BSD|ISC|ZLIB|UNLICENSE|CC0|0BSD|BSL|UNICODE|WTFPL|PYTHON|PSF|ARTISTIC)\b/;
    if (orParts.length > 1 && orParts.some((p) => permRe.test(p) && !strongRe.test(p))) {
      return "permissive";
    }
    if (strongRe.test(joined)) return "strong-copyleft";
    if (weakRe.test(joined)) return "weak-copyleft";
    if (permRe.test(joined)) return "permissive";
    return "unknown";
  }

  function maxNodeSeverity(node, payload) {
    if (!node || !Array.isArray(node.advisoryIds) || node.advisoryIds.length === 0) {
      return "NONE";
    }
    const advMap = payload && payload.advisories && typeof payload.advisories === "object"
      ? payload.advisories
      : {};
    let best = "UNKNOWN";
    let bestRank = 0;
    for (let i = 0; i < node.advisoryIds.length; i++) {
      const advId = node.advisoryIds[i];
      const adv = Object.prototype.hasOwnProperty.call(advMap, advId) ? advMap[advId] : null;
      const rawSev = adv && adv.severity ? String(adv.severity).toUpperCase() : "UNKNOWN";
      const sev = rawSev === "MEDIUM" ? "MODERATE" : rawSev;
      const rank = SEVERITY_RANK[sev] != null ? SEVERITY_RANK[sev] : 0;
      if (rank > bestRank) {
        bestRank = rank;
        best = sev;
      }
    }
    return best;
  }

  function getCoolOffDays(payload) {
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

  function isCoolOffHit(node, payload) {
    if (!node || node.isRoot || node.isWorkspace) return false;
    const violSet = getCoolOffViolationSet(payload);
    if (violSet !== null) {
      return !!(node.purl && violSet.has(node.purl));
    }
    if (typeof node.releaseAgeDays !== "number" || !Number.isFinite(node.releaseAgeDays)) {
      return false;
    }
    return node.releaseAgeDays < getCoolOffDays(payload);
  }

  function computeRiskScore(node, payload) {
    if (!node || node.isRoot || node.isWorkspace) return 0;
    let score = 0;
    const sev = maxNodeSeverity(node, payload);
    if (sev === "CRITICAL") score += 58;
    else if (sev === "HIGH") score += 44;
    else if (sev === "MODERATE") score += 28;
    else if (sev === "LOW") score += 14;
    else if (sev === "UNKNOWN" && Array.isArray(node.advisoryIds) && node.advisoryIds.length > 0) {
      score += 22;
    }
    if (node.yanked) score += 26;
    if (node.deprecated) score += 18;
    if (isCoolOffHit(node, payload)) score += 22;
    if (typeof node.scorecardScore === "number" && Number.isFinite(node.scorecardScore)) {
      score += clamp((10 - node.scorecardScore) * 2.4, 0, 22);
    }
    if (node.procMacro || node.customBuild || node.hasInstallScript) score += 9;
    const fanIn = Math.max(0, Number(node.inDegree) || 0);
    if (fanIn >= 2) score += Math.min(10, Math.log2(fanIn) * 3.2);
    return clamp(Math.round(score), 0, 100);
  }

  function resolveDepNodeColor(node, axis, isDark, payload) {
    const mode = isDark ? "dark" : "light";
    const key = String(axis || "ecosystem").toLowerCase();
    if (!node || typeof node !== "object") return ECOSYSTEM_COLORS[mode].unknown;

    if (key === "ecosystem") {
      return ECOSYSTEM_COLORS[mode][node.ecosystem] || ECOSYSTEM_COLORS[mode].unknown;
    }
    if (key === "scope") {
      const sc = primaryScope(node);
      return SCOPE_COLORS[mode][sc] || SCOPE_COLORS[mode].unknown;
    }
    if (key === "risk") {
      const sev = maxNodeSeverity(node, payload);
      if (sev !== "NONE") return SEVERITY_COLORS[mode][sev] || SEVERITY_COLORS[mode].UNKNOWN;
      if (node.yanked || node.deprecated) return SEVERITY_COLORS[mode].HIGH;
      if (isCoolOffHit(node, payload)) return SEVERITY_COLORS[mode].MODERATE;
      if (node.procMacro || node.customBuild || node.hasInstallScript) {
        return SEVERITY_COLORS[mode].LOW;
      }
      return SEVERITY_COLORS[mode].NONE;
    }
    if (key === "license") {
      const fam = classifyLicenseFamily(node.licenses);
      return LICENSE_COLORS[mode][fam] || LICENSE_COLORS[mode].unknown;
    }
    if (key === "age") {
      const ramp = AGE_RAMPS[mode];
      const bucket = classifyReleaseAge(node.releaseAgeDays, getCoolOffDays(payload));
      return ramp[bucket.index];
    }
    if (key === "scorecard") {
      const ramp = SCORECARD_RAMPS[mode];
      const sc = node.scorecardScore;
      if (typeof sc !== "number" || !Number.isFinite(sc)) return ramp[4];
      if (sc < 3.5) return ramp[0];
      if (sc < 5.5) return ramp[1];
      if (sc < 7.5) return ramp[2];
      return ramp[3];
    }
    return ECOSYSTEM_COLORS[mode][node.ecosystem] || ECOSYSTEM_COLORS[mode].unknown;
  }

  // ── Cached Graph Indexing ────────────────────────────────────────────────

  function buildGraphIndex(payload) {
    if (!payload || typeof payload !== "object") {
      return {
        payload: {},
        nodesMap: new Map(),
        allNodes: [],
        externalNodes: [],
        roots: [],
        rootSet: new Set(),
        edges: [],
        adjOut: new Map(),
        adjIn: new Map(),
        directPurls: new Set(),
        ownerMap: new Map(),
        dupByKey: new Map(),
        dupPurls: new Set(),
        advisories: {},
      };
    }
    const cached = _idxCache.get(payload);
    if (cached) return cached;

    const rawNodes = payload.nodes && typeof payload.nodes === "object" ? payload.nodes : {};
    const nodesMap = new Map();
    const allNodes = [];
    const externalNodes = [];
    const rootSet = new Set();

    const keys = Object.keys(rawNodes).sort();
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const n = rawNodes[k];
      if (!n || typeof n !== "object") continue;
      const purl = typeof n.purl === "string" && n.purl ? n.purl : k;
      nodesMap.set(purl, n);
      allNodes.push(n);
      if (n.isRoot) rootSet.add(purl);
      if (!n.isRoot && !n.isWorkspace) externalNodes.push(n);
    }

    if (Array.isArray(payload.roots)) {
      for (let i = 0; i < payload.roots.length; i++) {
        const r = payload.roots[i];
        if (typeof r === "string" && nodesMap.has(r)) rootSet.add(r);
      }
    }
    const roots = Array.from(rootSet).sort();

    const rawEdges = Array.isArray(payload.edges) ? payload.edges : [];
    const edges = [];
    const adjOut = new Map();
    const adjIn = new Map();
    for (let i = 0; i < rawEdges.length; i++) {
      const e = rawEdges[i];
      if (!e || !nodesMap.has(e.source) || !nodesMap.has(e.target)) continue;
      edges.push(e);
      if (!adjOut.has(e.source)) adjOut.set(e.source, []);
      adjOut.get(e.source).push(e);
      if (!adjIn.has(e.target)) adjIn.set(e.target, []);
      adjIn.get(e.target).push(e);
    }

    const directPurls = new Set();
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      const src = nodesMap.get(e.source);
      const dst = nodesMap.get(e.target);
      if (src && (src.isRoot || src.isWorkspace) && dst && !dst.isRoot && !dst.isWorkspace) {
        directPurls.add(dst.purl);
      }
    }
    for (let i = 0; i < externalNodes.length; i++) {
      if (externalNodes[i].depth === 1) directPurls.add(externalNodes[i].purl);
    }

    // Compute direct-dep owner vs shared-hub classification per external package
    const reachOwners = new Map();
    const sortedDirects = Array.from(directPurls).sort();
    for (let i = 0; i < sortedDirects.length; i++) {
      const dp = sortedDirects[i];
      const q = [dp];
      const seen = new Set([dp]);
      while (q.length > 0) {
        const cur = q.shift();
        let owners = reachOwners.get(cur);
        if (!owners) {
          owners = [];
          reachOwners.set(cur, owners);
        }
        if (owners.length < 3) owners.push(dp);
        const out = adjOut.get(cur) || [];
        for (let j = 0; j < out.length; j++) {
          const nxt = out[j].target;
          const nxtNode = nodesMap.get(nxt);
          if (nxtNode && !nxtNode.isRoot && !nxtNode.isWorkspace && !seen.has(nxt)) {
            seen.add(nxt);
            q.push(nxt);
          }
        }
      }
    }

    const ownerMap = new Map();
    for (let i = 0; i < externalNodes.length; i++) {
      const p = externalNodes[i].purl;
      const owners = reachOwners.get(p) || [];
      if (owners.length === 1) {
        ownerMap.set(p, { ownerPurl: owners[0], shared: false });
      } else if (owners.length > 1) {
        ownerMap.set(p, { ownerPurl: null, shared: true });
      } else {
        ownerMap.set(p, { ownerPurl: null, shared: false });
      }
    }

    // Duplicate versions by (ecosystem, name)
    const ecoNameMap = new Map();
    for (let i = 0; i < externalNodes.length; i++) {
      const n = externalNodes[i];
      const k = `${n.ecosystem}:${n.name}`;
      if (!ecoNameMap.has(k)) ecoNameMap.set(k, []);
      ecoNameMap.get(k).push(n);
    }
    const dupByKey = new Map();
    const dupPurls = new Set();
    for (const [k, group] of ecoNameMap.entries()) {
      const vers = Array.from(new Set(group.map((g) => g.version))).sort();
      if (vers.length >= 2) {
        dupByKey.set(k, {
          key: k,
          ecosystem: group[0].ecosystem,
          name: group[0].name,
          versions: vers,
          nodes: group.slice().sort((a, b) => cmpText(a.version, b.version)),
        });
        for (let i = 0; i < group.length; i++) dupPurls.add(group[i].purl);
      }
    }

    const idx = {
      payload,
      nodesMap,
      allNodes,
      externalNodes,
      roots,
      rootSet,
      edges,
      adjOut,
      adjIn,
      directPurls,
      ownerMap,
      dupByKey,
      dupPurls,
      advisories: payload.advisories && typeof payload.advisories === "object" ? payload.advisories : {},
    };
    _idxCache.set(payload, idx);
    return idx;
  }

  function normalizeScopesFilter(raw) {
    if (!raw || raw === "all") return ALL_SCOPES_SET;
    if (raw instanceof Set) return raw.size > 0 ? raw : ALL_SCOPES_SET;
    if (Array.isArray(raw)) {
      const s = new Set(raw.filter((x) => ALL_SCOPES_SET.has(x)));
      return s.size > 0 ? s : ALL_SCOPES_SET;
    }
    return ALL_SCOPES_SET;
  }

  function nodeMatchesFilters(node, state) {
    if (!node) return false;
    const st = state && typeof state === "object" ? state : {};
    if (st.ecosystem && st.ecosystem !== "all" && node.ecosystem !== st.ecosystem) {
      return false;
    }
    if (st.scopes && st.scopes !== "all") {
      const allowed = normalizeScopesFilter(st.scopes);
      if (allowed.size < ALL_SCOPES_SET.size) {
        const nodeScopes = Array.isArray(node.scopes) && node.scopes.length > 0
          ? node.scopes
          : [primaryScope(node)];
        let hit = false;
        for (let i = 0; i < nodeScopes.length; i++) {
          if (allowed.has(nodeScopes[i])) {
            hit = true;
            break;
          }
        }
        if (!hit && !node.isRoot && !node.isWorkspace) return false;
      }
    }
    return true;
  }

  // ── Shared Canvas2D Drawing Helpers ──────────────────────────────────────

  function paintEmptyNotice(ctx, w, h, pal, msg) {
    ctx.save();
    ctx.fillStyle = pal.surface;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = pal.textMuted;
    ctx.font = `${pal.weightMedium} 12px ${pal.fontSans}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(msg || "No external dependencies match the active filter.", w * 0.5, h * 0.5);
    ctx.restore();
  }

  function paintDevHatch(ctx, x, y, w, h, pal) {
    if (w < 10 || h < 10) return;
    const rx = Math.round(x) + 1;
    const ry = Math.round(y) + 1;
    const rw = Math.round(x + w) - rx - 1;
    const rh = Math.round(y + h) - ry - 1;
    if (rw <= 2 || rh <= 2) return;
    const step = 9;
    ctx.save();
    ctx.beginPath();
    ctx.rect(rx, ry, rw, rh);
    ctx.clip();
    ctx.strokeStyle = pal.isDark ? "rgba(255,255,255,0.11)" : "rgba(18,18,18,0.09)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    const limit = rw + rh;
    for (let d = step; d < limit; d += step) {
      ctx.moveTo(rx + d, ry);
      ctx.lineTo(rx + d - rh, ry + rh);
    }
    ctx.stroke();
    ctx.restore();
  }

  function traceRoundedRect(ctx, x, y, w, h, r) {
    const rr = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
    ctx.beginPath();
    if (rr <= 0) {
      ctx.rect(x, y, w, h);
      return;
    }
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  function drawClippedText(VC, ctx, text, x, y, maxW, font, fill, align, baseline) {
    if (!(maxW > 4) || text == null || text === "") return;
    ctx.save();
    ctx.font = font;
    ctx.fillStyle = fill;
    ctx.textAlign = align || "left";
    ctx.textBaseline = baseline || "top";
    const fitted = VC.truncateLabel(ctx, String(text), maxW);
    if (fitted) ctx.fillText(fitted, x, y);
    ctx.restore();
  }

  // ── Classic Squarified Treemap Tiling (Bruls / Huizing / van Wijk) ───────

  function rowAspect(sum, minA, maxA, side) {
    if (!(sum > 0 && minA > 0 && maxA > 0 && side > 0)) return Infinity;
    const s2 = side * side;
    const sum2 = sum * sum;
    return Math.max((s2 * maxA) / sum2, sum2 / (s2 * minA));
  }

  function squarify(items, rect) {
    if (!Array.isArray(items) || items.length === 0 || !rect) return [];
    const rx = fin(rect.x, 0);
    const ry = fin(rect.y, 0);
    const rw = fin(rect.w, 0);
    const rh = fin(rect.h, 0);
    if (!(rw > 0 && rh > 0)) return [];

    const usable = [];
    let total = 0;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const val = fin(it && (it.value !== undefined ? it.value : it.weight), 0);
      if (val > 0) {
        usable.push({ item: it, value: val });
        total += val;
      }
    }
    if (usable.length === 0 || !(total > 0)) return [];

    usable.sort((a, b) => {
      if (b.value !== a.value) return b.value - a.value;
      return cmpText(a.item.key || a.item.label || a.item.purl, b.item.key || b.item.label || b.item.purl);
    });

    const scale = (rw * rh) / total;
    const scaled = usable.map((u) => ({ item: u.item, value: u.value, area: u.value * scale }));
    const out = [];
    let cx = rx;
    let cy = ry;
    let cw = rw;
    let ch = rh;
    let idx = 0;

    while (idx < scaled.length && cw > 0.25 && ch > 0.25) {
      const vertical = cw >= ch;
      const side = vertical ? ch : cw;
      const row = [scaled[idx]];
      let rowSum = scaled[idx].area;
      let rowMin = scaled[idx].area;
      let rowMax = scaled[idx].area;
      let curWorst = rowAspect(rowSum, rowMin, rowMax, side);
      idx += 1;

      while (idx < scaled.length) {
        const cand = scaled[idx];
        const nextSum = rowSum + cand.area;
        const nextMin = Math.min(rowMin, cand.area);
        const nextMax = Math.max(rowMax, cand.area);
        const nextWorst = rowAspect(nextSum, nextMin, nextMax, side);
        if (nextWorst <= curWorst) {
          row.push(cand);
          rowSum = nextSum;
          rowMin = nextMin;
          rowMax = nextMax;
          curWorst = nextWorst;
          idx += 1;
        } else {
          break;
        }
      }

      const thickness = side > 0 ? rowSum / side : 0;
      if (vertical) {
        const tw = Math.min(cw, thickness);
        let yCursor = cy;
        for (let i = 0; i < row.length; i++) {
          const isLast = i === row.length - 1;
          const h = isLast ? Math.max(0, cy + ch - yCursor) : tw > 0 ? row[i].area / tw : 0;
          out.push({ item: row[i].item, value: row[i].value, x: cx, y: yCursor, w: tw, h });
          yCursor += h;
        }
        cx += tw;
        cw = Math.max(0, cw - tw);
      } else {
        const th = Math.min(ch, thickness);
        let xCursor = cx;
        for (let i = 0; i < row.length; i++) {
          const isLast = i === row.length - 1;
          const w = isLast ? Math.max(0, cx + cw - xCursor) : th > 0 ? row[i].area / th : 0;
          out.push({ item: row[i].item, value: row[i].value, x: xCursor, y: cy, w, h: th });
          xCursor += w;
        }
        cy += th;
        ch = Math.max(0, ch - th);
      }
    }
    return out;
  }

  // ── Plate 0 (Flagship): Transitive Dependency Flow Graph (`deps_flow`) ───

  const FLOW_RULER_H = 26;
  const FLOW_PAD_L = 16;
  const FLOW_PAD_R = 16;
  const FLOW_PAD_TOP = 6;
  const FLOW_PAD_BOT = 10;
  const FLOW_LANE_HDR_H = 22;
  const FLOW_LANE_GAP = 10;
  const FLOW_LANE_BODY_PAD_Y = 6;
  const FLOW_MIN_LANE_BODY_H = 68;
  const FLOW_EXPANDED_STEP_Y = 21;
  const FLOW_MAX_EXPANDED_H = 7600;
  const FLOW_EXACT_TR_LIMIT = 1200;

  const FLOW_SCOPE_RANK = Object.freeze({
    runtime: 0,
    optional: 1,
    peer: 2,
    build: 3,
    dev: 4,
  });

  function flowNodeMatchesRisk(node, risk, idx, payload) {
    if (!risk || risk === "all") return true;
    if (!node || node.isRoot || node.isWorkspace) return false;
    if (risk === "cve") return Array.isArray(node.advisoryIds) && node.advisoryIds.length > 0;
    if (risk === "cooloff") return isCoolOffHit(node, payload);
    if (risk === "duplicates") return idx.dupPurls.has(node.purl);
    if (risk === "compile") return !!(node.procMacro || node.customBuild || node.hasInstallScript);
    if (risk === "yanked") return !!(node.yanked || node.deprecated);
    if (risk === "outdated") return !!(node.latestVersion && node.latestVersion !== node.version);
    return true;
  }

  function flowNodeMatchesQuery(node, queryLower, payload) {
    if (!queryLower) return true;
    if (!node) return false;
    const advMap = payload && payload.advisories && typeof payload.advisories === "object"
      ? payload.advisories
      : {};
    const advParts = [];
    if (Array.isArray(node.advisoryIds)) {
      for (let i = 0; i < node.advisoryIds.length; i++) {
        const aid = node.advisoryIds[i];
        const adv = Object.prototype.hasOwnProperty.call(advMap, aid) ? advMap[aid] : null;
        advParts.push(aid);
        if (adv && adv.summary) advParts.push(adv.summary);
      }
    }
    const hay = [
      node.name || "",
      node.version || "",
      formatDepVersion(node.version),
      node.purl || "",
      node.ecosystem || "",
      node.leanToolchain || "",
      ...(Array.isArray(node.licenses) ? node.licenses : []),
      ...advParts,
    ]
      .join(" ")
      .toLowerCase();
    return hay.includes(queryLower);
  }

  function buildFlowTopology(data, state) {
    const idx = buildGraphIndex(data);
    const st = state && typeof state === "object" ? state : {};
    const ecoFilter = st.ecosystem && st.ecosystem !== "all" ? String(st.ecosystem) : null;
    const allowedScopes = normalizeScopesFilter(st.scopes);
    const scopesRestricted = allowedScopes.size < ALL_SCOPES_SET.size;
    const risk = st.risk && st.risk !== "all" ? String(st.risk) : "all";
    const queryLower = typeof st.query === "string" ? st.query.trim().toLowerCase() : "";
    const hasNarrowFilter = risk !== "all" || queryLower !== "";

    if (idx.allNodes.length === 0) {
      return {
        idx,
        lanes: [],
        globalMaxCol: 0,
        numCols: 0,
        hasNarrowFilter,
        matchedCount: 0,
      };
    }

    // 1. Ecosystem + scope filter across external nodes & workspace roots
    const eligibleExtSet = new Set();
    const eligibleRootSet = new Set();
    for (let i = 0; i < idx.allNodes.length; i++) {
      const n = idx.allNodes[i];
      if (ecoFilter && n.ecosystem !== ecoFilter) continue;
      if (n.isRoot || n.isWorkspace) {
        eligibleRootSet.add(n.purl);
      } else if (nodeMatchesFilters(n, st)) {
        eligibleExtSet.add(n.purl);
      }
    }

    if (eligibleExtSet.size === 0) {
      return {
        idx,
        lanes: [],
        globalMaxCol: 0,
        numCols: 0,
        hasNarrowFilter,
        matchedCount: 0,
      };
    }

    const baseNodeSet = new Set([...eligibleRootSet, ...eligibleExtSet]);

    // Deduplicated active edges within ecosystem + scope filters
    const candEdgeMap = new Map();
    for (let i = 0; i < idx.edges.length; i++) {
      const e = idx.edges[i];
      if (e.source === e.target) continue;
      if (!baseNodeSet.has(e.source) || !baseNodeSet.has(e.target)) continue;
      const dst = idx.nodesMap.get(e.target);
      const isWsTarget = !!(dst && (dst.isRoot || dst.isWorkspace));
      if (scopesRestricted && !isWsTarget && !allowedScopes.has(e.scope)) continue;
      const key = `${e.source}\0${e.target}`;
      const prev = candEdgeMap.get(key);
      const rNew = FLOW_SCOPE_RANK[e.scope] != null ? FLOW_SCOPE_RANK[e.scope] : 9;
      const rOld = prev && FLOW_SCOPE_RANK[prev.scope] != null ? FLOW_SCOPE_RANK[prev.scope] : 9;
      if (!prev || rNew < rOld) {
        candEdgeMap.set(key, {
          source: e.source,
          target: e.target,
          scope: e.scope || "runtime",
        });
      }
    }

    const candAdjOut = new Map();
    const candAdjIn = new Map();
    for (const e of candEdgeMap.values()) {
      if (!candAdjOut.has(e.source)) candAdjOut.set(e.source, []);
      candAdjOut.get(e.source).push(e);
      if (!candAdjIn.has(e.target)) candAdjIn.set(e.target, []);
      candAdjIn.get(e.target).push(e);
    }

    // Keep workspace roots that reach at least one active external dep (or all roots
    // in an ecosystem whose externals have no edges from any root).
    const rootsReachingExt = new Set();
    const revSeen = new Set();
    const revQ = [];
    for (const ep of eligibleExtSet) {
      revSeen.add(ep);
      revQ.push(ep);
    }
    let rqHead = 0;
    while (rqHead < revQ.length) {
      const cur = revQ[rqHead++];
      const inc = candAdjIn.get(cur);
      if (!inc) continue;
      for (let i = 0; i < inc.length; i++) {
        const src = inc[i].source;
        if (!revSeen.has(src)) {
          revSeen.add(src);
          if (eligibleRootSet.has(src)) rootsReachingExt.add(src);
          revQ.push(src);
        }
      }
    }
    const ecosWithReachingRoot = new Set();
    for (const rp of rootsReachingExt) {
      const rn = idx.nodesMap.get(rp);
      if (rn) ecosWithReachingRoot.add(rn.ecosystem || "unknown");
    }
    const ecosWithExt = new Set();
    for (const ep of eligibleExtSet) {
      const en = idx.nodesMap.get(ep);
      if (en) ecosWithExt.add(en.ecosystem || "unknown");
    }
    const activeRootSet = new Set();
    for (const rp of eligibleRootSet) {
      const rn = idx.nodesMap.get(rp);
      const eco = (rn && rn.ecosystem) || "unknown";
      if (!ecosWithExt.has(eco)) continue;
      if (rootsReachingExt.has(rp) || !ecosWithReachingRoot.has(eco)) {
        activeRootSet.add(rp);
      }
    }

    // 2. Risk & Query narrow filter + backward ancestor context chains back to roots
    const matchedPurls = new Set();
    let finalPurls;
    if (hasNarrowFilter) {
      for (const ep of eligibleExtSet) {
        const n = idx.nodesMap.get(ep);
        if (
          flowNodeMatchesRisk(n, risk, idx, data) &&
          flowNodeMatchesQuery(n, queryLower, data)
        ) {
          matchedPurls.add(ep);
        }
      }
      if (risk === "all" && queryLower) {
        for (const rp of activeRootSet) {
          const n = idx.nodesMap.get(rp);
          if (flowNodeMatchesQuery(n, queryLower, data)) {
            matchedPurls.add(rp);
          }
        }
      }
      if (matchedPurls.size === 0) {
        return {
          idx,
          lanes: [],
          globalMaxCol: 0,
          numCols: 0,
          hasNarrowFilter,
          matchedCount: 0,
        };
      }
      finalPurls = new Set(matchedPurls);
      const ancQ = Array.from(matchedPurls);
      let aqHead = 0;
      while (aqHead < ancQ.length) {
        const cur = ancQ[aqHead++];
        const inc = candAdjIn.get(cur);
        if (!inc) continue;
        for (let i = 0; i < inc.length; i++) {
          const src = inc[i].source;
          if (!finalPurls.has(src)) {
            finalPurls.add(src);
            ancQ.push(src);
          }
        }
      }
    } else {
      finalPurls = new Set([...activeRootSet, ...eligibleExtSet]);
      for (const ep of eligibleExtSet) matchedPurls.add(ep);
    }

    // 3. Group into parallel ecosystem swimlanes
    const byEco = new Map();
    for (const purl of finalPurls) {
      const n = idx.nodesMap.get(purl);
      if (!n) continue;
      const eco = n.ecosystem || "unknown";
      let g = byEco.get(eco);
      if (!g) {
        g = { id: eco, nodes: [], externalCount: 0 };
        byEco.set(eco, g);
      }
      g.nodes.push(n);
      if (!n.isRoot && !n.isWorkspace) g.externalCount += 1;
    }

    const rawLanes = Array.from(byEco.values())
      .filter((g) => g.nodes.length > 0 && (g.externalCount > 0 || (hasNarrowFilter && g.nodes.some((n) => matchedPurls.has(n.purl)))))
      .sort((a, b) => b.externalCount - a.externalCount || cmpText(a.id, b.id));

    if (rawLanes.length === 0) {
      return {
        idx,
        lanes: [],
        globalMaxCol: 0,
        numCols: 0,
        hasNarrowFilter,
        matchedCount: matchedPurls.size,
      };
    }

    // 4. Shortest-path BFS depth layering per swimlane (col 0 = Workspace Roots, col 1 = Direct)
    let globalMaxCol = 0;
    const lanes = [];
    for (let li = 0; li < rawLanes.length; li++) {
      const rl = rawLanes[li];
      const laneSet = new Set(rl.nodes.map((n) => n.purl));
      const laneEdges = [];
      const laneOut = new Map();
      for (const e of candEdgeMap.values()) {
        if (!laneSet.has(e.source) || !laneSet.has(e.target)) continue;
        laneEdges.push(e);
        if (!laneOut.has(e.source)) laneOut.set(e.source, []);
        laneOut.get(e.source).push(e.target);
      }

      const colMap = new Map();
      const bfsQ = [];
      const laneRoots = rl.nodes
        .filter((n) => n.isRoot || n.isWorkspace)
        .sort((a, b) => cmpText(a.purl, b.purl));
      for (let i = 0; i < laneRoots.length; i++) {
        colMap.set(laneRoots[i].purl, 0);
        bfsQ.push(laneRoots[i].purl);
      }
      let bHead = 0;
      while (bHead < bfsQ.length) {
        const u = bfsQ[bHead++];
        const d = colMap.get(u);
        const outs = laneOut.get(u);
        if (!outs) continue;
        for (let i = 0; i < outs.length; i++) {
          const v = outs[i];
          if (!colMap.has(v)) {
            colMap.set(v, d + 1);
            bfsQ.push(v);
          }
        }
      }

      // Orphan fallback for external nodes unreachable from a workspace root
      let laneMaxCol = 0;
      for (let i = 0; i < rl.nodes.length; i++) {
        const n = rl.nodes[i];
        let c = colMap.get(n.purl);
        if (c === undefined) {
          c = (n.isRoot || n.isWorkspace)
            ? 0
            : Math.max(
                1,
                typeof n.depth === "number" && Number.isFinite(n.depth) && n.depth > 0
                  ? Math.round(n.depth)
                  : 1
              );
          colMap.set(n.purl, c);
        }
        if (c > laneMaxCol) laneMaxCol = c;
      }
      if (laneMaxCol > globalMaxCol) globalMaxCol = laneMaxCol;

      const colCounts = new Array(laneMaxCol + 1).fill(0);
      for (let i = 0; i < rl.nodes.length; i++) {
        colCounts[colMap.get(rl.nodes[i].purl)] += 1;
      }
      let peakColCount = 1;
      for (let c = 0; c < colCounts.length; c++) {
        if (colCounts[c] > peakColCount) peakColCount = colCounts[c];
      }

      lanes.push({
        id: rl.id,
        nodes: rl.nodes,
        edges: laneEdges,
        colMap,
        maxCol: laneMaxCol,
        peakColCount,
        externalCount: rl.externalCount,
        totalCount: rl.nodes.length,
        matchedPurls,
      });
    }

    if (globalMaxCol === 0 && lanes.some((l) => l.externalCount > 0)) {
      globalMaxCol = 1;
    }

    return {
      idx,
      lanes,
      globalMaxCol,
      numCols: globalMaxCol + 1,
      hasNarrowFilter,
      matchedCount: matchedPurls.size,
    };
  }

  function computeFlowDesiredHeight(payload, state, dims) {
    const topo = buildFlowTopology(payload, state);
    if (!topo.lanes || topo.lanes.length === 0) return 320;
    const st = state && typeof state === "object" ? state : {};
    const density = st.density === "expanded" ? "expanded" : "fit";
    const nLanes = topo.lanes.length;
    const laneChrome =
      FLOW_RULER_H +
      FLOW_PAD_TOP +
      FLOW_PAD_BOT +
      nLanes * (FLOW_LANE_HDR_H + FLOW_LANE_BODY_PAD_Y * 2) +
      Math.max(0, nLanes - 1) * FLOW_LANE_GAP;

    // Fit mode: compact 340-440px for small repos, 540-660px for 250-450 node repos
    let sumPeak = 0;
    for (let i = 0; i < nLanes; i++) sumPeak += topo.lanes[i].peakColCount;

    let targetFitH;
    if (sumPeak <= 16) {
      targetFitH = clamp(laneChrome + sumPeak * 24, 340, 440);
    } else if (sumPeak <= 55) {
      targetFitH = 440 + ((sumPeak - 16) / 39) * 120;
    } else {
      const t = clamp((sumPeak - 55) / 100, 0, 1);
      targetFitH = clamp(560 + t * 100 + Math.max(0, nLanes - 2) * 20, 560, 680);
    }
    const maxFitH =
      dims && typeof dims.maxFitHeight === "number" && Number.isFinite(dims.maxFitHeight) && dims.maxFitHeight > 0
        ? dims.maxFitHeight
        : 720;
    const fitH = Math.round(clamp(targetFitH, 340, Math.max(340, maxFitH)));

    if (density === "expanded") {
      let bodySum = 0;
      for (let i = 0; i < nLanes; i++) {
        bodySum += Math.max(
          FLOW_MIN_LANE_BODY_H,
          topo.lanes[i].peakColCount * FLOW_EXPANDED_STEP_Y
        );
      }
      return Math.round(clamp(Math.max(fitH, laneChrome + bodySum), 340, FLOW_MAX_EXPANDED_H));
    }

    return fitH;
  }

  function makeDepsFlowPlate(VC) {
    if (!VC) throw new Error("makeDepsFlowPlate requires VizCanvas");

    function computeLaneTransitiveReduction(lane, cycleGroupByPurl) {
      const nodes = lane.nodes;
      const N = nodes.length;
      const colMap = lane.colMap;
      const nodeIdxMap = new Map();
      for (let i = 0; i < N; i++) nodeIdxMap.set(nodes[i].purl, i);

      // Classify edges: forward, same_col, back_hub (acyclic shared-hub reuse), cycle (true SCC)
      const classified = [];
      const sameColOut = new Array(N);
      const sameColInDeg = new Int32Array(N);
      for (let i = 0; i < N; i++) sameColOut[i] = [];

      for (let i = 0; i < lane.edges.length; i++) {
        const e = lane.edges[i];
        const cu = colMap.get(e.source);
        const cv = colMap.get(e.target);
        const ui = nodeIdxMap.get(e.source);
        const vi = nodeIdxMap.get(e.target);
        if (ui === undefined || vi === undefined) continue;
        const srcCyc = cycleGroupByPurl ? cycleGroupByPurl.get(e.source) : undefined;
        const isTrueCycle = srcCyc !== undefined && srcCyc === cycleGroupByPurl.get(e.target);
        let kind;
        if (cv > cu) kind = "forward";
        else if (cv === cu) {
          kind = isTrueCycle ? "cycle" : "same_col";
          if (!isTrueCycle) {
            sameColOut[ui].push(vi);
            sameColInDeg[vi] += 1;
          }
        } else {
          kind = isTrueCycle ? "cycle" : "back_hub";
        }
        classified.push({
          source: e.source,
          target: e.target,
          scope: e.scope,
          kind,
          ui,
          vi,
          cu,
          cv,
          redundant: false,
        });
      }

      // Acyclic topological rank within each column so same_col edges never form cycles
      const topoRankInCol = new Int32Array(N);
      const colBuckets = new Array(lane.maxCol + 1);
      for (let c = 0; c <= lane.maxCol; c++) colBuckets[c] = [];
      for (let i = 0; i < N; i++) colBuckets[colMap.get(nodes[i].purl)].push(i);

      for (let c = 0; c <= lane.maxCol; c++) {
        const members = colBuckets[c];
        if (members.length <= 1) {
          if (members.length === 1) topoRankInCol[members[0]] = 0;
          continue;
        }
        members.sort(
          (a, b) =>
            (nodes[b].exclusiveSubtreeNodes || 0) - (nodes[a].exclusiveSubtreeNodes || 0) ||
            cmpText(nodes[a].name, nodes[b].name) ||
            cmpText(nodes[a].purl, nodes[b].purl)
        );
        const placed = new Uint8Array(N);
        const remDeg = new Int32Array(N);
        const q = [];
        for (let k = 0; k < members.length; k++) {
          const u = members[k];
          remDeg[u] = sameColInDeg[u];
          if (remDeg[u] === 0) q.push(u);
        }
        let rank = 0;
        let qHead = 0;
        while (rank < members.length) {
          if (qHead >= q.length) {
            // Break same-column cycle deterministically by picking min remaining in-degree
            let bestU = -1;
            let bestDeg = Infinity;
            for (let k = 0; k < members.length; k++) {
              const cand = members[k];
              if (placed[cand]) continue;
              if (remDeg[cand] < bestDeg) {
                bestDeg = remDeg[cand];
                bestU = cand;
              }
            }
            if (bestU < 0) break;
            q.push(bestU);
          }
          const u = q[qHead++];
          if (placed[u]) continue;
          placed[u] = 1;
          topoRankInCol[u] = rank++;
          const outs = sameColOut[u];
          for (let k = 0; k < outs.length; k++) {
            const v = outs[k];
            if (!placed[v]) {
              remDeg[v] -= 1;
              if (remDeg[v] === 0) q.push(v);
            }
          }
        }
      }

      // Build acyclic DAG adjacency strictly increasing in (col, topoRankInCol)
      const dagOut = new Array(N);
      for (let i = 0; i < N; i++) dagOut[i] = [];
      for (let i = 0; i < classified.length; i++) {
        const ce = classified[i];
        if (ce.kind === "forward") {
          dagOut[ce.ui].push(ce.vi);
        } else if (ce.kind === "same_col" && topoRankInCol[ce.ui] < topoRankInCol[ce.vi]) {
          dagOut[ce.ui].push(ce.vi);
        }
      }

      // Global topological order: col ascending, then topoRankInCol ascending
      const topoOrder = new Int32Array(N);
      let cursor = 0;
      for (let c = 0; c <= lane.maxCol; c++) {
        const members = colBuckets[c].slice().sort((a, b) => topoRankInCol[a] - topoRankInCol[b]);
        for (let k = 0; k < members.length; k++) topoOrder[cursor++] = members[k];
      }

      if (N <= FLOW_EXACT_TR_LIMIT) {
        // Exact bitset forward reachability in reverse topological order: O(E * N / 32)
        const words = (N + 31) >>> 5;
        const strictReach = new Uint32Array(N * words);
        const indirectReach = new Uint32Array(N * words);

        for (let ti = N - 1; ti >= 0; ti--) {
          const u = topoOrder[ti];
          const outs = dagOut[u];
          if (outs.length === 0) continue;
          const uOff = u * words;
          for (let k = 0; k < outs.length; k++) {
            const w = outs[k];
            const wOff = w * words;
            // strictReach[u] |= {w} | strictReach[w]
            strictReach[uOff + (w >>> 5)] |= 1 << (w & 31);
            for (let b = 0; b < words; b++) {
              const bits = strictReach[wOff + b];
              if (bits !== 0) {
                strictReach[uOff + b] |= bits;
                indirectReach[uOff + b] |= bits;
              }
            }
          }
        }

        for (let i = 0; i < classified.length; i++) {
          const ce = classified[i];
          if (ce.kind === "cycle") continue;
          if (ce.kind === "same_col" && topoRankInCol[ce.ui] >= topoRankInCol[ce.vi]) continue;
          // Preserve all explicit Workspace -> Direct edges (col 0 -> col 1)
          if (ce.cu === 0 && ce.cv === 1) continue;
          const uOff = ce.ui * words;
          if ((indirectReach[uOff + (ce.vi >>> 5)] & (1 << (ce.vi & 31))) !== 0) {
            ce.redundant = true;
          }
        }
      } else {
        // Fast 2-hop reduction fallback for N > 1200
        const dagSets = new Array(N);
        for (let i = 0; i < N; i++) dagSets[i] = new Set(dagOut[i]);
        for (let i = 0; i < classified.length; i++) {
          const ce = classified[i];
          if (ce.kind === "cycle") continue;
          if (ce.kind === "same_col" && topoRankInCol[ce.ui] >= topoRankInCol[ce.vi]) continue;
          if (ce.cu === 0 && ce.cv === 1) continue;
          const outs = dagOut[ce.ui];
          for (let k = 0; k < outs.length; k++) {
            const w = outs[k];
            if (w !== ce.vi && dagSets[w].has(ce.vi)) {
              ce.redundant = true;
              break;
            }
          }
        }
      }

      return classified;
    }

    function orderLaneColumnsBarycenter(lane, classifiedEdges) {
      const colNodes = new Array(lane.maxCol + 1);
      for (let c = 0; c <= lane.maxCol; c++) colNodes[c] = [];
      for (let i = 0; i < lane.nodes.length; i++) {
        const n = lane.nodes[i];
        colNodes[lane.colMap.get(n.purl)].push(n);
      }

      // Build forward neighbor maps (prefer non-redundant forward edges; fall back to all forward)
      const fwdInReduced = new Map();
      const fwdOutReduced = new Map();
      const fwdInAll = new Map();
      const fwdOutAll = new Map();
      const outDegMap = new Map();
      for (let i = 0; i < classifiedEdges.length; i++) {
        const ce = classifiedEdges[i];
        outDegMap.set(ce.source, (outDegMap.get(ce.source) || 0) + 1);
        if (ce.kind !== "forward") continue;
        if (!fwdInAll.has(ce.target)) fwdInAll.set(ce.target, []);
        fwdInAll.get(ce.target).push(ce.source);
        if (!fwdOutAll.has(ce.source)) fwdOutAll.set(ce.source, []);
        fwdOutAll.get(ce.source).push(ce.target);
        if (!ce.redundant) {
          if (!fwdInReduced.has(ce.target)) fwdInReduced.set(ce.target, []);
          fwdInReduced.get(ce.target).push(ce.source);
          if (!fwdOutReduced.has(ce.source)) fwdOutReduced.set(ce.source, []);
          fwdOutReduced.get(ce.source).push(ce.target);
        }
      }

      const nodeByPurl = new Map();
      for (let i = 0; i < lane.nodes.length; i++) nodeByPurl.set(lane.nodes[i].purl, lane.nodes[i]);

      const pos = new Map();
      function writeColPositions(c) {
        const arr = colNodes[c];
        const len = arr.length;
        for (let i = 0; i < len; i++) {
          pos.set(arr[i].purl, (i + 0.5) / len);
        }
      }

      // Deterministic initialization
      if (colNodes[0]) {
        colNodes[0].sort(
          (a, b) =>
            (outDegMap.get(b.purl) || b.outDegree || 0) -
              (outDegMap.get(a.purl) || a.outDegree || 0) ||
            cmpText(a.name, b.name) ||
            cmpText(a.purl, b.purl)
        );
        writeColPositions(0);
      }
      for (let c = 1; c <= lane.maxCol; c++) {
        const arr = colNodes[c];
        const parentScore = new Map();
        for (let i = 0; i < arr.length; i++) {
          const p = arr[i].purl;
          const pars = fwdInReduced.get(p) || fwdInAll.get(p) || [];
          let best = 0.5;
          if (pars.length > 0) {
            best = Infinity;
            for (let k = 0; k < pars.length; k++) {
              const v = pos.has(pars[k]) ? pos.get(pars[k]) : 0.5;
              if (v < best) best = v;
            }
          }
          parentScore.set(p, best);
        }
        arr.sort(
          (a, b) =>
            parentScore.get(a.purl) - parentScore.get(b.purl) ||
            (b.exclusiveSubtreeNodes || 0) - (a.exclusiveSubtreeNodes || 0) ||
            (b.inDegree || 0) - (a.inDegree || 0) ||
            cmpText(a.name, b.name) ||
            cmpText(a.purl, b.purl)
        );
        writeColPositions(c);
      }

      function neighborWeight(purl) {
        const n = nodeByPurl.get(purl);
        const sub = n && typeof n.exclusiveSubtreeNodes === "number" ? n.exclusiveSubtreeNodes : 0;
        return 1 + Math.min(2.4, Math.log1p(Math.max(0, sub)) * 0.35);
      }

      function sortColByBarycenter(c, useIncoming) {
        const arr = colNodes[c];
        if (!arr || arr.length <= 1) return;
        const scores = new Map();
        for (let i = 0; i < arr.length; i++) {
          const p = arr[i].purl;
          const nbs = useIncoming
            ? fwdInReduced.get(p) || fwdInAll.get(p)
            : fwdOutReduced.get(p) || fwdOutAll.get(p);
          if (!nbs || nbs.length === 0) {
            scores.set(p, pos.has(p) ? pos.get(p) : 0.5);
            continue;
          }
          let sumW = 0;
          let sumWP = 0;
          for (let k = 0; k < nbs.length; k++) {
            const nb = nbs[k];
            const nbPos = pos.has(nb) ? pos.get(nb) : 0.5;
            const w = neighborWeight(nb);
            sumWP += w * nbPos;
            sumW += w;
          }
          scores.set(p, sumW > 0 ? sumWP / sumW : 0.5);
        }
        arr.sort(
          (a, b) =>
            scores.get(a.purl) - scores.get(b.purl) ||
            (b.exclusiveSubtreeNodes || 0) - (a.exclusiveSubtreeNodes || 0) ||
            (b.inDegree || 0) - (a.inDegree || 0) ||
            cmpText(a.name, b.name) ||
            cmpText(a.purl, b.purl)
        );
        writeColPositions(c);
      }

      // 5 alternating forward & backward barycenter sweeps
      const minBackCol = colNodes[0] && colNodes[0].length > 1 ? 0 : 1;
      for (let sweep = 0; sweep < 5; sweep++) {
        for (let c = 1; c <= lane.maxCol; c++) sortColByBarycenter(c, true);
        for (let c = lane.maxCol - 1; c >= minBackCol; c--) sortColByBarycenter(c, false);
      }

      return colNodes;
    }

    function drawFlowEdgeCurve(ctx, ed, colGap, strokeStyle, lineWidth, alpha, arrowSize, cyOverrideMap) {
      const src = ed.srcItem;
      const dst = ed.dstItem;
      if (!src || !dst) return;
      const srcCy = cyOverrideMap && cyOverrideMap.has(src.purl) ? cyOverrideMap.get(src.purl) : src.cy;
      const dstCy = cyOverrideMap && cyOverrideMap.has(dst.purl) ? cyOverrideMap.get(dst.purl) : dst.cy;

      ctx.save();
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = lineWidth;
      ctx.globalAlpha = alpha;
      if (ed.kind === "cycle") {
        ctx.setLineDash([3.5, 3]);
      }

      ctx.beginPath();
      let tipX;
      let tipY;
      let tanX;
      let tanY;

      if (ed.kind === "forward") {
        const x0 = src.x + src.w;
        const y0 = srcCy;
        const x1 = dst.x;
        const y1 = dstCy;
        const gap = Math.max(8, x1 - x0);
        const cx1 = x0 + gap * 0.45;
        const cx2 = x1 - gap * 0.45;
        ctx.moveTo(x0, y0);
        ctx.bezierCurveTo(cx1, y0, cx2, y1, x1, y1);
        tipX = x1;
        tipY = y1;
        tanX = x1 - cx2;
        tanY = 0;
      } else if (ed.kind === "same_col") {
        const x0 = src.x + src.w;
        const y0 = srcCy;
        const x1 = dst.x + dst.w;
        const y1 = dstCy;
        const bow = clamp(9 + Math.abs(y1 - y0) * 0.06, 9, Math.max(9, Math.min(22, colGap * 0.45)));
        const cpx = x0 + bow;
        const cpy = (y0 + y1) * 0.5;
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo(cpx, cpy, x1, y1);
        tipX = x1;
        tipY = y1;
        tanX = x1 - cpx;
        tanY = y1 - cpy;
      } else {
        // Cycle back-edge: dst.col < src.col
        const x0 = src.x;
        const y0 = srcCy;
        const x1 = dst.x + dst.w;
        const y1 = dstCy;
        const span = Math.max(24, Math.abs(x0 - x1));
        const arcDrop = clamp(16 + span * 0.08, 16, 42);
        const midX = (x0 + x1) * 0.5;
        const midY = Math.max(y0, y1) + arcDrop;
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo(midX, midY, x1, y1);
        tipX = x1;
        tipY = y1;
        tanX = x1 - midX;
        tanY = y1 - midY;
      }
      ctx.stroke();

      if (arrowSize > 0) {
        const tLen = Math.hypot(tanX, tanY);
        if (tLen > 1e-4) {
          const ux = tanX / tLen;
          const uy = tanY / tLen;
          const cosA = 0.898794;
          const sinA = 0.438371;
          const ax = tipX - arrowSize * (ux * cosA - uy * sinA);
          const ay = tipY - arrowSize * (uy * cosA + ux * sinA);
          const bx = tipX - arrowSize * (ux * cosA + uy * sinA);
          const by = tipY - arrowSize * (uy * cosA - ux * sinA);
          ctx.setLineDash([]);
          ctx.fillStyle = strokeStyle;
          ctx.beginPath();
          ctx.moveTo(tipX, tipY);
          ctx.lineTo(ax, ay);
          ctx.lineTo(bx, by);
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.restore();
    }

    function paintFlowNodePill(ctx, item, drawY, drawH, layout, pal, opts) {
      const o = opts || {};
      const n = item.node;
      const mode = pal.isDark ? "dark" : "light";
      const nodeCol = item.isRoot
        ? pal.isDark
          ? "#8f9db2"
          : "#475569"
        : resolveDepNodeColor(n, layout.colorAxis, pal.isDark, layout.payload);
      const isCompact = drawH < 14;
      const rad = isCompact ? 2 : 3;
      const x = item.x;
      const w = item.w;
      const cy = drawY + drawH * 0.5;

      ctx.save();
      if (o.alpha != null && o.alpha < 1) ctx.globalAlpha = o.alpha;

      // Opaque base surface + soft semantic tint
      traceRoundedRect(ctx, x, drawY, w, drawH, rad);
      ctx.fillStyle = item.isRoot ? pal.surfaceRaised : pal.surface;
      ctx.fill();
      if (!item.isRoot) {
        ctx.fillStyle = VC.hexWithAlpha(
          nodeCol,
          o.prominent ? (pal.isDark ? 0.24 : 0.16) : pal.isDark ? 0.16 : 0.11
        );
        ctx.fill();
      }

      // Crisp border (dashed for dev-only unless promoted focus)
      const strokeCol = o.focusRing
        ? pal.accent
        : item.isCve || n.yanked
          ? pal.statusError
          : item.isRoot
            ? pal.borderStrong
            : VC.hexWithAlpha(nodeCol, o.prominent ? (pal.isDark ? 0.85 : 0.78) : pal.isDark ? 0.56 : 0.46);
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = o.focusRing ? 2 : item.isCve || n.yanked ? 1.25 : 0.9;
      if (item.isDevOnly && !o.focusRing && !item.isCve) {
        ctx.setLineDash([3, 2]);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // Left color stripe clipped cleanly inside rounded card
      const stripeW = isCompact ? 3 : 3.5;
      ctx.save();
      traceRoundedRect(ctx, x + 0.5, drawY + 0.5, Math.max(1, w - 1), Math.max(1, drawH - 1), Math.max(0, rad - 0.5));
      ctx.clip();
      ctx.fillStyle = nodeCol;
      ctx.fillRect(x, drawY, stripeW, drawH);
      ctx.restore();

      // Right micro-markers & compact age/version chip
      let rightReserve = 5;
      if (item.isCve || n.yanked) {
        ctx.fillStyle = pal.statusError;
        ctx.beginPath();
        ctx.arc(x + w - 5.5, cy, 2.5, 0, Math.PI * 2);
        ctx.fill();
        rightReserve = 12;
      } else if (item.isDup) {
        if (!isCompact && w >= 112 && item.dupCount > 1) {
          const dupTxt = `×${item.dupCount}`;
          drawClippedText(
            VC,
            ctx,
            dupTxt,
            x + w - 4,
            cy,
            24,
            `${pal.weightBold} 8.5px ${pal.fontSans}`,
            pal.statusWarn,
            "right",
            "middle"
          );
          rightReserve = 22;
        } else {
          // Subtle double-tick marker on narrow pills
          ctx.strokeStyle = pal.statusWarn;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(x + w - 5.5, drawY + 3);
          ctx.lineTo(x + w - 5.5, drawY + drawH - 3);
          ctx.moveTo(x + w - 3, drawY + 3);
          ctx.lineTo(x + w - 3, drawY + drawH - 3);
          ctx.stroke();
          rightReserve = 9;
        }
      }

      if (!isCompact && !item.isRoot && w >= 98) {
        const ageStr = fmtAgeDays(n.releaseAgeDays);
        const chipStr =
          layout.colorAxis === "age" && ageStr !== "—"
            ? ageStr
            : formatDepVersion(n.version);
        if (chipStr) {
          const chipW = Math.min(34, Math.max(20, chipStr.length * 5.2 + 4));
          drawClippedText(
            VC,
            ctx,
            chipStr,
            x + w - rightReserve,
            cy,
            chipW,
            `${pal.weightRegular} 8.5px ${pal.fontSans}`,
            item.isCoolOff && layout.colorAxis === "age" ? AGE_RAMPS[mode][0] : pal.textMuted,
            "right",
            "middle"
          );
          rightReserve += chipW + 4;
        }
      }

      // Package name label
      const fontPx = isCompact ? 9 : drawH >= 19 ? 10.5 : 9.8;
      const fontWeight = item.isRoot || o.focusRing ? pal.weightBold : pal.weightMedium;
      drawClippedText(
        VC,
        ctx,
        n.name,
        x + stripeW + 3.5,
        cy,
        Math.max(8, w - stripeW - 4 - rightReserve),
        `${fontWeight} ${fontPx}px ${pal.fontSans}`,
        item.isCve || n.yanked ? pal.statusError : pal.text,
        "left",
        "middle"
      );

      ctx.restore();
    }

    return {
      id: "deps_flow",
      title: "Transitive Dependency Flow Graph",
      category: "supply-chain",
      maturity: "core",
      badge: "Flow Graph",
      description:
        "Left-to-right layered transitive dependency graph with ecosystem swimlanes, perceptual 6-stop release-age temperature, transitive shortcut reduction, and zero-click hover hourglass cones.",

      layoutKey(data, state, dims) {
        const st = state && typeof state === "object" ? state : {};
        const scopesKey = Array.from(normalizeScopesFilter(st.scopes)).sort().join(",");
        return JSON.stringify([
          objId(data),
          Math.round(fin(dims && dims.w, 860)),
          Math.round(fin(dims && dims.h, 540)),
          st.ecosystem || "all",
          scopesKey,
          st.risk || "all",
          typeof st.query === "string" ? st.query.trim().toLowerCase() : "",
          st.colorAxis || "age",
          st.density === "expanded" ? "expanded" : "fit",
          st.edgeMode === "all" ? "all" : "reduced",
        ]);
      },

      computeLayout(data, state, dims) {
        const w = Math.max(1, fin(dims && dims.w, 860));
        const h = Math.max(1, fin(dims && dims.h, 540));
        const st = state && typeof state === "object" ? state : {};
        const colorAxis = st.colorAxis || "age";
        const density = st.density === "expanded" ? "expanded" : "fit";
        const edgeMode = st.edgeMode === "all" ? "all" : "reduced";

        const topo = buildFlowTopology(data, st);
        if (!topo.lanes || topo.lanes.length === 0) {
          return {
            w,
            h,
            payload: data,
            rulerH: FLOW_RULER_H,
            colGap: 16,
            items: [],
            itemByPurl: new Map(),
            lanes: [],
            columns: [],
            allEdges: [],
            baseEdges: [],
            adjOutMap: new Map(),
            adjInMap: new Map(),
            totalEdgeCount: 0,
            hiddenShortcutCount: 0,
            redundantEdgeCount: 0,
            matchedCount: 0,
            hasNarrowFilter: topo.hasNarrowFilter,
            density,
            colorAxis,
            edgeMode,
          };
        }

        const idx = topo.idx;
        const numCols = Math.max(1, topo.numCols);

        // Horizontal column geometry (shared across all swimlanes)
        const availW = Math.max(80, w - FLOW_PAD_L - FLOW_PAD_R);
        const colSlotW = availW / numCols;
        const maxSafeNodeW =
          numCols > 1
            ? Math.max(24, Math.floor(colSlotW * 0.78))
            : Math.min(156, Math.floor(availW));
        const rawNodeW = clamp(Math.floor(colSlotW * 0.66), 54, 156);
        const nodeW = numCols > 1 ? Math.min(maxSafeNodeW, rawNodeW) : rawNodeW;
        const colStepX = numCols > 1 ? (availW - nodeW) / (numCols - 1) : 0;
        const colGap = numCols > 1 ? Math.max(6, colStepX - nodeW) : 16;

        const columns = [];
        for (let c = 0; c < numCols; c++) {
          columns.push({
            col: c,
            label: c === 0 ? "Workspace" : c === 1 ? "Direct" : `Depth ${c}`,
            x: Math.round(FLOW_PAD_L + c * colStepX),
            w: nodeW,
            count: 0,
          });
        }

        // Vertical swimlane allocation strictly inside [FLOW_RULER_H + FLOW_PAD_TOP .. h - FLOW_PAD_BOT]
        const nLanes = topo.lanes.length;
        const totalChrome =
          FLOW_RULER_H +
          FLOW_PAD_TOP +
          FLOW_PAD_BOT +
          nLanes * (FLOW_LANE_HDR_H + FLOW_LANE_BODY_PAD_Y * 2) +
          Math.max(0, nLanes - 1) * FLOW_LANE_GAP;
        const availBodyH = Math.max(24 * nLanes, h - totalChrome);

        const weights = topo.lanes.map((l) => Math.max(3, l.peakColCount));
        let weightSum = 0;
        for (let i = 0; i < weights.length; i++) weightSum += weights[i];
        const minPerLane = Math.min(FLOW_MIN_LANE_BODY_H, availBodyH / nLanes);

        const laneBodyHeights = new Array(nLanes);
        let allocated = 0;
        for (let i = 0; i < nLanes; i++) {
          const share = Math.max(minPerLane, (weights[i] / weightSum) * availBodyH);
          laneBodyHeights[i] = share;
          allocated += share;
        }
        if (allocated > availBodyH + 0.5) {
          const scale = availBodyH / allocated;
          for (let i = 0; i < nLanes; i++) laneBodyHeights[i] *= scale;
        }

        const items = [];
        const itemByPurl = new Map();
        const lanes = [];
        const allEdges = [];
        const baseEdges = [];
        const adjOutMap = new Map();
        const adjInMap = new Map();
        let redundantEdgeCount = 0;

        const cycleGroupByPurl = new Map();
        const rawCycles =
          data && data.metrics && Array.isArray(data.metrics.cycles) ? data.metrics.cycles : [];
        for (let ci = 0; ci < rawCycles.length; ci++) {
          const cyc = rawCycles[ci];
          if (!Array.isArray(cyc) || cyc.length < 2) continue;
          for (let k = 0; k < cyc.length; k++) {
            if (typeof cyc[k] === "string") cycleGroupByPurl.set(cyc[k], ci);
          }
        }

        let yCursor = FLOW_RULER_H + FLOW_PAD_TOP;

        for (let li = 0; li < nLanes; li++) {
          const lane = topo.lanes[li];
          const headerY = yCursor;
          const bodyY = headerY + FLOW_LANE_HDR_H + FLOW_LANE_BODY_PAD_Y;
          const bodyH = Math.max(20, laneBodyHeights[li]);

          const classifiedEdges = computeLaneTransitiveReduction(lane, cycleGroupByPurl);
          const colNodes = orderLaneColumnsBarycenter(lane, classifiedEdges);

          let laneRedundant = 0;
          let laneBaseEdges = 0;

          // Position nodes column by column
          for (let c = 0; c <= lane.maxCol; c++) {
            const list = colNodes[c];
            const k = list.length;
            if (k === 0) continue;
            columns[c].count += k;

            const stepY = bodyH / k;
            let nodeH;
            let renderStyle;
            if (density === "expanded" && stepY >= 19) {
              nodeH = 17;
              renderStyle = "pill";
            } else if (stepY >= 19) {
              nodeH = Math.min(22, stepY - 3);
              renderStyle = "pill";
            } else if (stepY >= 12) {
              nodeH = Math.max(10, stepY - 2);
              renderStyle = "compact";
            } else {
              nodeH = Math.max(2.2, stepY - 0.8);
              renderStyle = "strata";
            }

            const colX = columns[c].x;
            const colItems = [];
            for (let i = 0; i < k; i++) {
              const n = list[i];
              const y = bodyY + i * stepY + (stepY - nodeH) * 0.5;
              const dupGroup = idx.dupByKey.get(`${n.ecosystem}:${n.name}`);
              const item = {
                type: "package",
                purl: n.purl,
                node: n,
                laneId: lane.id,
                laneBodyY: bodyY,
                laneBodyH: bodyH,
                col: c,
                x: colX,
                y,
                w: nodeW,
                h: nodeH,
                cx: colX + nodeW * 0.5,
                cy: y + nodeH * 0.5,
                renderStyle,
                showRestLabel: renderStyle !== "strata",
                isFilterMatch: topo.hasNarrowFilter ? lane.matchedPurls.has(n.purl) : true,
                isRoot: !!(n.isRoot || n.isWorkspace),
                isCve: Array.isArray(n.advisoryIds) && n.advisoryIds.length > 0,
                isCoolOff: isCoolOffHit(n, data),
                isDup: idx.dupPurls.has(n.purl),
                dupCount: dupGroup ? dupGroup.versions.length : 0,
                isDevOnly: isDevOnlyNode(n),
              };
              items.push(item);
              itemByPurl.set(n.purl, item);
              colItems.push(item);
            }

            // Select non-overlapping priority callout labels for strata columns (min spacing 14px)
            if (renderStyle === "strata" && colItems.length > 0) {
              const ranked = colItems.slice().sort((a, b) => {
                const prio = (it) => {
                  let s = 0;
                  if (it.isCve || it.node.yanked || it.node.deprecated) s += 10000;
                  if (it.isCoolOff) s += 5000;
                  if (topo.hasNarrowFilter && it.isFilterMatch) s += 4000;
                  if (it.col <= 1) s += 2000;
                  s += (Number(it.node.inDegree) || 0) * 12;
                  s += (Number(it.node.exclusiveSubtreeNodes) || 0) * 4;
                  return s;
                };
                const d = prio(b) - prio(a);
                return d !== 0 ? d : cmpText(a.node.name, b.node.name);
              });
              const chosenYs = [];
              for (let i = 0; i < ranked.length; i++) {
                const cand = ranked[i];
                if (cand.cy < bodyY + 5 || cand.cy > bodyY + bodyH - 5) continue;
                let ok = true;
                for (let j = 0; j < chosenYs.length; j++) {
                  if (Math.abs(cand.cy - chosenYs[j]) < 14) {
                    ok = false;
                    break;
                  }
                }
                if (ok) {
                  cand.showRestLabel = true;
                  chosenYs.push(cand.cy);
                }
              }
            }
          }

          // Wire edge records to positioned items
          for (let i = 0; i < classifiedEdges.length; i++) {
            const ce = classifiedEdges[i];
            const srcItem = itemByPurl.get(ce.source);
            const dstItem = itemByPurl.get(ce.target);
            if (!srcItem || !dstItem) continue;
            const ed = {
              source: ce.source,
              target: ce.target,
              scope: ce.scope,
              kind: ce.kind,
              redundant: ce.redundant,
              srcItem,
              dstItem,
            };
            allEdges.push(ed);
            if (!adjOutMap.has(ed.source)) adjOutMap.set(ed.source, []);
            adjOutMap.get(ed.source).push(ed);
            if (!adjInMap.has(ed.target)) adjInMap.set(ed.target, []);
            adjInMap.get(ed.target).push(ed);

            if (ce.redundant) {
              laneRedundant += 1;
              redundantEdgeCount += 1;
            }
            if (edgeMode === "all" || !ce.redundant) {
              baseEdges.push(ed);
              laneBaseEdges += 1;
            }
          }

          lanes.push({
            id: lane.id,
            externalCount: lane.externalCount,
            totalCount: lane.totalCount,
            maxCol: lane.maxCol,
            peakColCount: lane.peakColCount,
            headerY,
            bodyY,
            bodyH,
            totalEdgeCount: classifiedEdges.length,
            baseEdgeCount: laneBaseEdges,
            hiddenShortcutCount: edgeMode === "reduced" ? laneRedundant : 0,
          });

          yCursor = bodyY + bodyH + FLOW_LANE_BODY_PAD_Y + FLOW_LANE_GAP;
        }

        return {
          w,
          h,
          payload: data,
          rulerH: FLOW_RULER_H,
          colGap,
          items,
          itemByPurl,
          lanes,
          columns,
          allEdges,
          baseEdges,
          adjOutMap,
          adjInMap,
          totalEdgeCount: allEdges.length,
          hiddenShortcutCount: allEdges.length - baseEdges.length,
          redundantEdgeCount,
          matchedCount: topo.matchedCount,
          hasNarrowFilter: topo.hasNarrowFilter,
          density,
          colorAxis,
          edgeMode,
        };
      },

      paintBase(ctx, layout, rawPal) {
        const pal = normPal(rawPal);
        if (!layout || !layout.items || layout.items.length === 0) {
          paintEmptyNotice(
            ctx,
            layout ? layout.w : 860,
            layout ? layout.h : 540,
            pal,
            "No external dependencies match the active filter."
          );
          return;
        }

        const mode = pal.isDark ? "dark" : "light";
        ctx.save();
        ctx.fillStyle = pal.surface;
        ctx.fillRect(0, 0, layout.w, layout.h);

        // 1. Top column ruler & whisper-quiet vertical column guides
        ctx.fillStyle = pal.surfaceRaised;
        ctx.fillRect(0, 0, layout.w, layout.rulerH);
        ctx.strokeStyle = pal.border;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, layout.rulerH - 0.5);
        ctx.lineTo(layout.w, layout.rulerH - 0.5);
        ctx.stroke();

        for (let c = 0; c < layout.columns.length; c++) {
          const col = layout.columns[c];
          if (c > 0) {
            const guideX = Math.round(col.x - layout.colGap * 0.5) + 0.5;
            ctx.save();
            ctx.strokeStyle = pal.borderSubtle;
            ctx.globalAlpha = 0.38;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(guideX, layout.rulerH);
            ctx.lineTo(guideX, layout.h);
            ctx.stroke();
            ctx.restore();
          }
          const showCount = col.w >= 68;
          drawClippedText(
            VC,
            ctx,
            col.label,
            col.x + 2,
            layout.rulerH * 0.5,
            showCount ? col.w - 26 : col.w - 4,
            `${pal.weightBold} 10px ${pal.fontSans}`,
            c === 0 ? pal.text : pal.textMeta,
            "left",
            "middle"
          );
          if (showCount) {
            drawClippedText(
              VC,
              ctx,
              String(col.count),
              col.x + col.w - 2,
              layout.rulerH * 0.5,
              24,
              `${pal.weightMedium} 9.5px ${pal.fontSans}`,
              pal.textMuted,
              "right",
              "middle"
            );
          }
        }

        // 2. Ecosystem horizontal swimlane header bars
        for (let li = 0; li < layout.lanes.length; li++) {
          const lane = layout.lanes[li];
          const ecoCol = ECOSYSTEM_COLORS[mode][lane.id] || ECOSYSTEM_COLORS[mode].unknown;

          ctx.save();
          ctx.fillStyle = pal.surfaceRaised;
          ctx.globalAlpha = 0.72;
          ctx.fillRect(0, lane.headerY, layout.w, FLOW_LANE_HDR_H);
          ctx.restore();

          if (li > 0) {
            ctx.strokeStyle = pal.borderSubtle;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(0, Math.round(lane.headerY) + 0.5);
            ctx.lineTo(layout.w, Math.round(lane.headerY) + 0.5);
            ctx.stroke();
          }

          // Square --swatch-radius color swatch
          ctx.fillStyle = ecoCol;
          ctx.fillRect(FLOW_PAD_L, Math.round(lane.headerY + 7), 8, 8);

          const laneTitle = `${lane.id.toUpperCase()} · ${lane.externalCount} pkg${lane.externalCount === 1 ? "" : "s"} · ${lane.maxCol} hop${lane.maxCol === 1 ? "" : "s"}`;
          const rightMeta =
            lane.hiddenShortcutCount > 0
              ? `${lane.baseEdgeCount} edges · ${lane.hiddenShortcutCount} shortcuts hidden`
              : `${lane.baseEdgeCount} edge${lane.baseEdgeCount === 1 ? "" : "s"}`;
          const reserveRight = layout.w >= 460 ? 190 : 0;

          drawClippedText(
            VC,
            ctx,
            laneTitle,
            FLOW_PAD_L + 13,
            lane.headerY + FLOW_LANE_HDR_H * 0.5,
            Math.max(80, layout.w - FLOW_PAD_L - FLOW_PAD_R - 18 - reserveRight),
            `${pal.weightBold} 9.5px ${pal.fontSans}`,
            pal.textMeta,
            "left",
            "middle"
          );
          if (reserveRight > 0) {
            drawClippedText(
              VC,
              ctx,
              rightMeta,
              layout.w - FLOW_PAD_R,
              lane.headerY + FLOW_LANE_HDR_H * 0.5,
              reserveRight - 6,
              `${pal.weightRegular} 9px ${pal.fontSans}`,
              pal.textMuted,
              "right",
              "middle"
            );
          }
        }

        // 3. At-rest edges (baseEdges: neutral hairlines first, soft risk/cycle tint on top)
        const baseEdgeCount = layout.baseEdges.length;
        const baseAlpha =
          baseEdgeCount > 350 ? 0.09 : baseEdgeCount > 160 ? 0.12 : 0.14;
        const cycleCol = pal.isDark ? "#e07aa8" : "#a83268";
        const coolCol = AGE_RAMPS[mode][0];

        const riskEdges = [];
        for (let i = 0; i < baseEdgeCount; i++) {
          const ed = layout.baseEdges[i];
          if (ed.kind === "cycle" || ed.dstItem.isCve || ed.dstItem.node.yanked || ed.dstItem.isCoolOff) {
            riskEdges.push(ed);
            continue;
          }
          const matchedPair =
            !layout.hasNarrowFilter || (ed.srcItem.isFilterMatch && ed.dstItem.isFilterMatch);
          const edgeBaseAlpha = ed.kind === "back_hub" ? baseAlpha * 0.55 : baseAlpha;
          const a = matchedPair ? edgeBaseAlpha : edgeBaseAlpha * 0.65;
          drawFlowEdgeCurve(
            ctx,
            ed,
            layout.colGap,
            pal.textMuted,
            ed.kind === "same_col" || ed.kind === "back_hub" ? 0.65 : 0.75,
            a,
            0
          );
        }

        for (let i = 0; i < riskEdges.length; i++) {
          const ed = riskEdges[i];
          if (ed.kind === "cycle") {
            drawFlowEdgeCurve(ctx, ed, layout.colGap, cycleCol, 1.05, 0.42, 0);
          } else if (ed.dstItem.isCve || ed.dstItem.node.yanked) {
            drawFlowEdgeCurve(ctx, ed, layout.colGap, pal.statusError, 0.95, 0.24, 0);
          } else {
            drawFlowEdgeCurve(ctx, ed, layout.colGap, coolCol, 0.9, 0.24, 0);
          }
        }

        // 4. Nodes (Pass 1: all pills, compact bars, and strata micro-bars)
        const strataCallouts = [];
        for (let i = 0; i < layout.items.length; i++) {
          const item = layout.items[i];
          const dimmed = layout.hasNarrowFilter && !item.isFilterMatch;

          if (item.renderStyle === "strata") {
            const nodeCol = item.isRoot
              ? pal.textMuted
              : resolveDepNodeColor(item.node, layout.colorAxis, pal.isDark, layout.payload);
            ctx.save();
            ctx.globalAlpha = dimmed ? 0.25 : 0.88;
            ctx.fillStyle = nodeCol;
            ctx.fillRect(item.x, item.y, item.w, item.h);
            if (item.isCve || item.node.yanked) {
              ctx.globalAlpha = dimmed ? 0.5 : 1;
              ctx.strokeStyle = pal.statusError;
              ctx.lineWidth = 1;
              ctx.strokeRect(item.x + 0.5, item.y + 0.5, Math.max(1, item.w - 1), Math.max(1, item.h - 1));
              ctx.fillStyle = pal.statusError;
              ctx.beginPath();
              ctx.arc(item.x + item.w - 2.5, item.cy, 2.2, 0, Math.PI * 2);
              ctx.fill();
            } else if (item.isDup) {
              ctx.globalAlpha = dimmed ? 0.4 : 0.9;
              ctx.fillStyle = pal.statusWarn;
              ctx.fillRect(item.x + item.w - 3, item.y, 2, item.h);
            }
            ctx.restore();
            if (item.showRestLabel) strataCallouts.push(item);
          } else {
            paintFlowNodePill(ctx, item, item.y, item.h, layout, pal, {
              alpha: dimmed ? 0.36 : 1,
            });
          }
        }

        // 5. Pass 2: non-overlapping opaque priority callout chips over strata columns
        for (let i = 0; i < strataCallouts.length; i++) {
          const item = strataCallouts[i];
          const chipH = 13;
          const minY = item.laneBodyY + 1;
          const maxY = Math.max(minY, item.laneBodyY + item.laneBodyH - chipH - 1);
          const chipY = clamp(item.cy - chipH * 0.5, minY, maxY);
          const dimmed = layout.hasNarrowFilter && !item.isFilterMatch;
          paintFlowNodePill(ctx, item, chipY, chipH, layout, pal, {
            alpha: dimmed ? 0.45 : 0.96,
          });
        }

        ctx.restore();
      },

      paintOverlay(ctx, layout, hoverState, rawPal) {
        if (!layout || !hoverState || !layout.itemByPurl) return;
        const pal = normPal(rawPal);
        const hoveredPurl =
          hoverState.purl || (hoverState.hit && hoverState.hit.purl) || null;
        const selectedPurl = hoverState.selectedPurl || null;
        const activePurl = hoveredPurl || selectedPurl;
        if (!activePurl) return;

        const focusItem = layout.itemByPurl.get(activePurl);
        if (!focusItem) return;

        // 1. Exact upstream (ancestors) & downstream (descendants) BFS over ALL edges
        const ancestors = new Set();
        const upQueue = [activePurl];
        let uHead = 0;
        while (uHead < upQueue.length) {
          const cur = upQueue[uHead++];
          const inc = layout.adjInMap.get(cur);
          if (!inc) continue;
          for (let i = 0; i < inc.length; i++) {
            const src = inc[i].source;
            if (src !== activePurl && !ancestors.has(src)) {
              ancestors.add(src);
              upQueue.push(src);
            }
          }
        }

        const descendants = new Set();
        const downQueue = [activePurl];
        let dHead = 0;
        while (dHead < downQueue.length) {
          const cur = downQueue[dHead++];
          const out = layout.adjOutMap.get(cur);
          if (!out) continue;
          for (let i = 0; i < out.length; i++) {
            const dst = out[i].target;
            if (dst !== activePurl && !descendants.has(dst)) {
              descendants.add(dst);
              downQueue.push(dst);
            }
          }
        }

        const upEdges = [];
        const downEdges = [];
        for (let i = 0; i < layout.allEdges.length; i++) {
          const ed = layout.allEdges[i];
          const srcIsAnc = ancestors.has(ed.source);
          const dstIsAncOrFocus = ed.target === activePurl || ancestors.has(ed.target);
          if (srcIsAnc && dstIsAncOrFocus) {
            upEdges.push(ed);
          }
          const srcIsDescOrFocus = ed.source === activePurl || descendants.has(ed.source);
          const dstIsDesc = descendants.has(ed.target);
          if (srcIsDescOrFocus && dstIsDesc) {
            downEdges.push(ed);
          }
        }

        let rootCount = 0;
        for (const ap of ancestors) {
          const it = layout.itemByPurl.get(ap);
          if (it && it.isRoot) rootCount += 1;
        }
        if (focusItem.isRoot) rootCount += 1;

        ctx.save();

        // 2. Crisp translucent veil dimming unrelated nodes & edges (ruler stays crisp!)
        ctx.fillStyle = VC.hexWithAlpha(pal.surface, 0.78);
        ctx.fillRect(0, layout.rulerH, layout.w, Math.max(0, layout.h - layout.rulerH));

        // 3. Pre-compute promoted cone slots & vertical de-overlapping so edges anchor dead-center on pills
        const coneSet = new Set([activePurl]);
        for (const p of ancestors) coneSet.add(p);
        for (const p of descendants) coneSet.add(p);

        const colGroups = new Map();
        for (const p of coneSet) {
          const it = layout.itemByPurl.get(p);
          if (!it) continue;
          const gKey = `${it.laneId}:${it.col}`;
          if (!colGroups.has(gKey)) colGroups.set(gKey, []);
          colGroups.get(gKey).push(it);
        }

        const promotedToPaint = [];
        const overflowBars = [];
        const slotCyMap = new Map();

        for (const group of colGroups.values()) {
          const laneTop = group[0].laneBodyY + 1;
          const laneBot = group[0].laneBodyY + group[0].laneBodyH - 1;
          const availH = Math.max(16, laneBot - laneTop);
          const maxPills = Math.max(1, Math.floor(availH / 18));

          let pillItems = group;
          if (group.length > maxPills) {
            const ranked = group.slice().sort((a, b) => {
              const prio = (it) => {
                if (it.purl === activePurl) return 1e9;
                let s = 0;
                if (it.isCve || it.node.yanked) s += 10000;
                if (it.isCoolOff) s += 5000;
                if (it.isRoot) s += 3000;
                s += (Number(it.node.inDegree) || 0) * 10;
                s -= Math.abs(it.cy - focusItem.cy) * 0.05;
                return s;
              };
              return prio(b) - prio(a);
            });
            pillItems = ranked.slice(0, maxPills);
            for (let i = maxPills; i < ranked.length; i++) overflowBars.push(ranked[i]);
          }

          // Promote each selected cone item to >= 16px and nudge vertically so zero pills overlap
          const slots = pillItems
            .map((it) => {
              const promoH = Math.max(it.h, 16);
              return {
                item: it,
                h: promoH,
                y: clamp(it.cy - promoH * 0.5, laneTop, Math.max(laneTop, laneBot - promoH)),
              };
            })
            .sort((a, b) => a.item.cy - b.item.cy);

          for (let i = 1; i < slots.length; i++) {
            const prev = slots[i - 1];
            const cur = slots[i];
            const minNext = prev.y + prev.h + 2;
            if (cur.y < minNext) cur.y = minNext;
          }
          if (slots.length > 0) {
            const last = slots[slots.length - 1];
            if (last.y + last.h > laneBot) {
              last.y = Math.max(laneTop, laneBot - last.h);
            }
            for (let i = slots.length - 2; i >= 0; i--) {
              const cur = slots[i];
              const next = slots[i + 1];
              if (cur.y + cur.h + 2 > next.y) {
                cur.y = Math.max(laneTop, next.y - cur.h - 2);
              }
            }
          }

          for (let i = 0; i < slots.length; i++) {
            promotedToPaint.push(slots[i]);
            slotCyMap.set(slots[i].item.purl, slots[i].y + slots[i].h * 0.5);
          }
        }

        // 4. Downstream cone edges first ("what does this pull in?")
        for (let i = 0; i < downEdges.length; i++) {
          const ed = downEdges[i];
          const dstCol =
            layout.colorAxis === "age"
              ? resolveDepNodeColor(ed.dstItem.node, "age", pal.isDark, layout.payload)
              : pal.textMeta;
          drawFlowEdgeCurve(ctx, ed, layout.colGap, dstCol, 1.4, 0.72, 4.5, slotCyMap);
        }

        // 5. Upstream cone edges on top ("why is this in my repo?")
        for (let i = 0; i < upEdges.length; i++) {
          drawFlowEdgeCurve(ctx, upEdges[i], layout.colGap, pal.accent, 1.6, 0.82, 5, slotCyMap);
        }

        // 6. Paint overflow cone bars, then promoted cone pills, then focusItem on top
        for (let i = 0; i < overflowBars.length; i++) {
          const it = overflowBars[i];
          const col = it.isRoot
            ? pal.textMeta
            : resolveDepNodeColor(it.node, layout.colorAxis, pal.isDark, layout.payload);
          ctx.fillStyle = col;
          ctx.fillRect(it.x, it.y, it.w, Math.max(2.5, it.h));
        }

        let focusSlot = null;
        for (let i = 0; i < promotedToPaint.length; i++) {
          const sl = promotedToPaint[i];
          if (sl.item.purl === activePurl) {
            focusSlot = sl;
            continue;
          }
          paintFlowNodePill(ctx, sl.item, sl.y, sl.h, layout, pal, { prominent: true });
        }

        // Mark pinned node subtly if hovering a different node
        if (selectedPurl && selectedPurl !== activePurl) {
          const selItem = layout.itemByPurl.get(selectedPurl);
          if (selItem) {
            ctx.save();
            ctx.strokeStyle = pal.accent;
            ctx.lineWidth = 1.5;
            ctx.setLineDash([3, 2]);
            traceRoundedRect(ctx, selItem.x - 1.5, selItem.y - 1.5, selItem.w + 3, Math.max(selItem.h, 8) + 3, 3.5);
            ctx.stroke();
            ctx.restore();
          }
        }

        if (focusSlot) {
          paintFlowNodePill(ctx, focusSlot.item, focusSlot.y, focusSlot.h, layout, pal, {
            prominent: true,
            focusRing: true,
          });
          // Subtle pinned indicator dot when active focus is pinned
          if (selectedPurl === activePurl) {
            ctx.fillStyle = pal.accent;
            ctx.beginPath();
            ctx.arc(focusSlot.item.x - 3, focusSlot.y + focusSlot.h * 0.5, 2.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // 7. Compact bottom-left HUD summary badge (stays clear of top-right/top-left TooltipDock)
        const upText = focusItem.isRoot
          ? "Workspace root"
          : `↑ ${rootCount} root${rootCount === 1 ? "" : "s"} · ${ancestors.size} ancestor${ancestors.size === 1 ? "" : "s"}`;
        const downText = `↓ ${descendants.size} transitive dep${descendants.size === 1 ? "" : "s"}`;
        const ageDisp = fmtAgeDays(focusItem.node.releaseAgeDays);
        const hudLabel =
          focusItem.isRoot && ageDisp === "—"
            ? `${upText}  |  ${downText}`
            : `${upText}  |  ${downText}  |  Age ${ageDisp}`;

        const hudFont = `${pal.weightMedium} 10px ${pal.fontSans}`;
        ctx.font = hudFont;
        const measured = ctx.measureText(hudLabel).width;
        const pillW = Math.min(layout.w - 20, Math.max(160, Math.ceil(measured) + 18));
        const pillH = Math.max(18, layout.rulerH - 6);
        const pillY = Math.max(layout.rulerH + 4, layout.h - pillH - 6);
        VC.drawPill(ctx, FLOW_PAD_L, pillY, pillW, pillH, {
          radius: 3,
          fillStyle: pal.surface,
          strokeStyle: focusItem.isCve || focusItem.node.yanked ? pal.statusError : pal.accent,
          lineWidth: 1,
          label: hudLabel,
          font: hudFont,
          textColor: focusItem.isCve || focusItem.node.yanked ? pal.statusError : pal.text,
        });

        ctx.restore();
      },

      hitTest(layout, x, y) {
        if (!layout || !layout.items || layout.items.length === 0) return null;
        if (x < 0 || x > layout.w || y < layout.rulerH || y > layout.h) return null;

        let best = null;
        let bestDist = Infinity;
        for (let i = 0; i < layout.items.length; i++) {
          const it = layout.items[i];
          if (x < it.x || x > it.x + it.w) continue;
          const tol = it.h < 8 ? 3 : 0;
          if (y >= it.y - tol && y <= it.y + it.h + tol) {
            const dist = Math.abs(y - it.cy);
            if (dist < bestDist) {
              bestDist = dist;
              best = it;
            }
          }
        }
        return best;
      },

      onClick(_layout, hit) {
        if (!hit) return null;
        return { action: "select", purl: hit.purl, node: hit.node };
      },
    };
  }

  // ── Plate 1: Squarified Drillable Dependency Treemap (`deps_treemap`) ────

  function makeDepsTreemapPlate(VC) {
    if (!VC) throw new Error("makeDepsTreemapPlate requires VizCanvas");

    function leafMeasureWeight(node, measure, hasByteData) {
      if (measure === "activeBytes") {
        const b = effectiveActiveBytes(node);
        return hasByteData ? Math.max(1, b) : 1;
      }
      if (measure === "lockfileBytes") {
        const b = Math.max(0, Number(node.artifactBytes) || 0);
        return hasByteData ? Math.max(1, b) : 1;
      }
      return Math.max(1, Number(node.exclusiveSubtreeNodes) || 1);
    }

    function fmtTreemapMeasure(val, measure, hasByteData) {
      if ((measure === "activeBytes" || measure === "lockfileBytes") && hasByteData) {
        return fmtBytes(val);
      }
      const n = Math.round(val);
      return `${n} pkg${n === 1 ? "" : "s"}`;
    }

    return {
      id: "deps_treemap",
      title: "Dependency Treemap",
      category: "supply-chain",
      maturity: "core",
      badge: "Squarified",
      description:
        "Drillable ecosystem -> direct-dep owner -> exclusive transitive treemap with Shared Hubs bucket and dev-only diagonal hatch.",

      layoutKey(data, state, dims) {
        const st = state || {};
        const scopesKey = Array.isArray(st.scopes)
          ? st.scopes.slice().sort().join(",")
          : st.scopes instanceof Set
            ? Array.from(st.scopes).sort().join(",")
            : "all";
        return JSON.stringify([
          objId(data),
          Math.round(dims.w),
          Math.round(dims.h),
          st.measure || "exclusiveNodes",
          st.colorAxis || "ecosystem",
          st.ecosystem || "all",
          scopesKey,
          st.drillEcosystem || "",
          st.drillOwner || "",
        ]);
      },

      computeLayout(data, state, dims) {
        const w = Math.max(1, fin(dims && dims.w, 640));
        const h = Math.max(1, fin(dims && dims.h, 380));
        const st = state && typeof state === "object" ? state : {};
        const measure = st.measure || "exclusiveNodes";
        const colorAxis = st.colorAxis || "ecosystem";
        const drillEco = st.drillEcosystem || null;
        const drillOwner = st.drillOwner || null;
        const idx = buildGraphIndex(data);

        const filtered = idx.externalNodes.filter((n) => {
          if (!nodeMatchesFilters(n, st)) return false;
          if (drillEco && n.ecosystem !== drillEco) return false;
          return true;
        });

        const hasByteData =
          measure === "activeBytes"
            ? filtered.some((n) => effectiveActiveBytes(n) > 0)
            : measure === "lockfileBytes"
              ? filtered.some((n) => (Number(n.artifactBytes) || 0) > 0)
              : false;

        const breadcrumb = [{ label: "All Ecosystems", drillEcosystem: null, drillOwner: null }];
        if (drillEco) {
          breadcrumb.push({ label: drillEco, drillEcosystem: drillEco, drillOwner: null });
        }

        if (filtered.length === 0) {
          return {
            w,
            h,
            measure,
            colorAxis,
            hasByteData,
            payload: data,
            breadcrumb,
            groups: [],
            cells: [],
          };
        }

        const pad = 6;
        const inner = { x: pad, y: pad, w: Math.max(1, w - pad * 2), h: Math.max(1, h - pad * 2) };
        const groups = [];
        const cells = [];

        function buildOwnerBuckets(ecoNodes, eco) {
          const buckets = new Map();
          for (let i = 0; i < ecoNodes.length; i++) {
            const n = ecoNodes[i];
            const own = idx.ownerMap.get(n.purl);
            let bKey;
            let bLabel;
            let isShared = false;
            if (own && own.shared) {
              bKey = "__shared__";
              bLabel = "Shared Hubs";
              isShared = true;
            } else if (own && own.ownerPurl && idx.nodesMap.has(own.ownerPurl)) {
              const ownerNode = idx.nodesMap.get(own.ownerPurl);
              bKey = own.ownerPurl;
              bLabel = ownerNode.name;
            } else {
              bKey = "__other__";
              bLabel = "Direct / Other";
            }
            if (!buckets.has(bKey)) {
              buckets.set(bKey, { key: bKey, label: bLabel, ecosystem: eco, isShared, nodes: [], value: 0 });
            }
            const bucket = buckets.get(bKey);
            bucket.nodes.push(n);
            bucket.value += leafMeasureWeight(n, measure, hasByteData);
          }
          return Array.from(buckets.values());
        }

        function tileLeaves(leafNodes, rect, eco, ownerKey) {
          const items = leafNodes.map((n) => ({
            key: n.purl,
            purl: n.purl,
            label: n.name,
            node: n,
            value: leafMeasureWeight(n, measure, hasByteData),
          }));
          const tiled = squarify(items, rect);
          for (let i = 0; i < tiled.length; i++) {
            const t = tiled[i];
            if (t.w < 1.5 || t.h < 1.5) continue;
            cells.push({
              type: "package",
              purl: t.item.purl,
              node: t.item.node,
              ecosystem: eco,
              ownerKey,
              value: t.value,
              devOnly: isDevOnlyNode(t.item.node),
              hasCve: Array.isArray(t.item.node.advisoryIds) && t.item.node.advisoryIds.length > 0,
              isCoolOff: isCoolOffHit(t.item.node, data),
              x: t.x,
              y: t.y,
              w: t.w,
              h: t.h,
            });
          }
        }

        // Case A: Drilled into a single direct-dep owner bucket
        if (drillEco && drillOwner) {
          const buckets = buildOwnerBuckets(filtered, drillEco);
          const target = buckets.find((b) => b.key === drillOwner) || buckets[0];
          if (target) {
            breadcrumb.push({ label: target.label, drillEcosystem: drillEco, drillOwner: target.key });
            const hdrH = 20;
            groups.push({
              type: "group",
              level: "owner",
              ecosystem: drillEco,
              drillEcosystem: drillEco,
              drillOwner: target.key,
              label: `${target.label} (${target.nodes.length})`,
              value: target.value,
              x: inner.x,
              y: inner.y,
              w: inner.w,
              h: inner.h,
              headerH: hdrH,
            });
            tileLeaves(
              target.nodes,
              { x: inner.x + 2, y: inner.y + hdrH + 2, w: Math.max(1, inner.w - 4), h: Math.max(1, inner.h - hdrH - 4) },
              drillEco,
              target.key
            );
          }
          return { w, h, measure, colorAxis, hasByteData, payload: data, breadcrumb, groups, cells };
        }

        // Case B: Drilled into a single ecosystem -> tile owner buckets
        if (drillEco) {
          const buckets = buildOwnerBuckets(filtered, drillEco);
          const tiledOwners = squarify(buckets, inner);
          for (let i = 0; i < tiledOwners.length; i++) {
            const tb = tiledOwners[i];
            const b = tb.item;
            const showHdr = tb.w >= 54 && tb.h >= 34;
            const hdrH = showHdr ? 18 : 0;
            groups.push({
              type: "group",
              level: "owner",
              ecosystem: drillEco,
              drillEcosystem: drillEco,
              drillOwner: b.key,
              label: `${b.label} (${b.nodes.length})`,
              value: b.value,
              x: tb.x,
              y: tb.y,
              w: tb.w,
              h: tb.h,
              headerH: hdrH,
            });
            const leafRect = {
              x: tb.x + 2,
              y: tb.y + hdrH + 2,
              w: Math.max(1, tb.w - 4),
              h: Math.max(1, tb.h - hdrH - 4),
            };
            tileLeaves(b.nodes, leafRect, drillEco, b.key);
          }
          return { w, h, measure, colorAxis, hasByteData, payload: data, breadcrumb, groups, cells };
        }

        // Case C: Top-level all ecosystems -> ecosystem -> owner bucket -> leaves
        const byEco = new Map();
        for (let i = 0; i < filtered.length; i++) {
          const n = filtered[i];
          if (!byEco.has(n.ecosystem)) byEco.set(n.ecosystem, []);
          byEco.get(n.ecosystem).push(n);
        }
        const ecoItems = Array.from(byEco.entries()).map(([eco, nodes]) => ({
          key: eco,
          label: eco,
          ecosystem: eco,
          nodes,
          value: nodes.reduce((acc, n) => acc + leafMeasureWeight(n, measure, hasByteData), 0),
        }));
        const tiledEcos = squarify(ecoItems, inner);
        for (let i = 0; i < tiledEcos.length; i++) {
          const te = tiledEcos[i];
          const eco = te.item.ecosystem;
          const ecoHdrH = te.w >= 72 && te.h >= 44 ? 20 : 0;
          groups.push({
            type: "group",
            level: "ecosystem",
            ecosystem: eco,
            drillEcosystem: eco,
            drillOwner: null,
            label: `${eco.toUpperCase()} · ${te.item.nodes.length} pkgs`,
            value: te.value,
            x: te.x,
            y: te.y,
            w: te.w,
            h: te.h,
            headerH: ecoHdrH,
          });
          const ecoInner = {
            x: te.x + 3,
            y: te.y + ecoHdrH + 3,
            w: Math.max(1, te.w - 6),
            h: Math.max(1, te.h - ecoHdrH - 6),
          };
          const buckets = buildOwnerBuckets(te.item.nodes, eco);
          const tiledOwners = squarify(buckets, ecoInner);
          for (let j = 0; j < tiledOwners.length; j++) {
            const tb = tiledOwners[j];
            const b = tb.item;
            const ownerHdrH = tb.w >= 62 && tb.h >= 34 ? 15 : 0;
            groups.push({
              type: "group",
              level: "owner",
              ecosystem: eco,
              drillEcosystem: eco,
              drillOwner: b.key,
              label: b.label,
              value: b.value,
              x: tb.x,
              y: tb.y,
              w: tb.w,
              h: tb.h,
              headerH: ownerHdrH,
            });
            tileLeaves(
              b.nodes,
              {
                x: tb.x + 1.5,
                y: tb.y + ownerHdrH + 1.5,
                w: Math.max(1, tb.w - 3),
                h: Math.max(1, tb.h - ownerHdrH - 3),
              },
              eco,
              b.key
            );
          }
        }

        return { w, h, measure, colorAxis, hasByteData, payload: data, breadcrumb, groups, cells };
      },

      paintBase(ctx, layout, rawPal) {
        const pal = normPal(rawPal);
        if (!layout || !layout.cells || layout.cells.length === 0) {
          paintEmptyNotice(ctx, layout ? layout.w : 640, layout ? layout.h : 380, pal);
          return;
        }
        ctx.save();
        ctx.fillStyle = pal.bg;
        ctx.fillRect(0, 0, layout.w, layout.h);

        // 1. Group containers & headers
        for (let i = 0; i < layout.groups.length; i++) {
          const g = layout.groups[i];
          const isEco = g.level === "ecosystem";
          VC.drawCrispRect(ctx, g.x, g.y, g.w, g.h, {
            fillStyle: isEco ? pal.surfaceRaised : pal.surface,
            strokeStyle: isEco ? pal.borderStrong : pal.border,
            lineWidth: 1,
          });
          if (g.headerH > 0) {
            const ecoCol =
              ECOSYSTEM_COLORS[pal.isDark ? "dark" : "light"][g.ecosystem] || pal.accent;
            if (isEco) {
              ctx.fillStyle = VC.hexWithAlpha(ecoCol, pal.isDark ? 0.22 : 0.12);
              ctx.fillRect(g.x + 1, g.y + 1, Math.max(0, g.w - 2), g.headerH - 1);
            }
            const labelFont = isEco
              ? `${pal.weightBold} 10.5px ${pal.fontSans}`
              : `${pal.weightMedium} 10px ${pal.fontSans}`;
            drawClippedText(
              VC,
              ctx,
              g.label,
              g.x + 5,
              g.y + (isEco ? 4 : 2.5),
              g.w - 10,
              labelFont,
              isEco ? pal.text : pal.textMeta
            );
          }
        }

        // 2. Package tiles
        for (let i = 0; i < layout.cells.length; i++) {
          const c = layout.cells[i];
          const baseCol = resolveDepNodeColor(c.node, layout.colorAxis, pal.isDark, layout.payload);
          // Paint opaque surface base first so group framing never muddies tile tint contrast
          VC.drawCrispRect(ctx, c.x, c.y, c.w, c.h, {
            fillStyle: pal.surface,
            lineWidth: 0,
          });
          const fillCol = VC.hexWithAlpha(baseCol, pal.isDark ? 0.28 : 0.18);
          VC.drawCrispRect(ctx, c.x, c.y, c.w, c.h, {
            fillStyle: fillCol,
            strokeStyle: VC.hexWithAlpha(baseCol, pal.isDark ? 0.76 : 0.62),
            lineWidth: 1,
          });
          if (c.devOnly) {
            paintDevHatch(ctx, c.x, c.y, c.w, c.h, pal);
          }
          // Left accent stripe
          if (c.w >= 8 && c.h >= 8) {
            ctx.fillStyle = baseCol;
            ctx.fillRect(c.x + 1, c.y + 1, Math.min(3, c.w - 2), Math.max(0, c.h - 2));
          }
          // CVE danger marker dot
          if (c.hasCve && c.w >= 14 && c.h >= 14) {
            ctx.fillStyle = pal.statusError;
            ctx.beginPath();
            ctx.arc(c.x + c.w - 6, c.y + 6, 3, 0, Math.PI * 2);
            ctx.fill();
          } else if (c.isCoolOff && c.w >= 14 && c.h >= 14) {
            ctx.fillStyle = pal.statusWarn;
            ctx.beginPath();
            ctx.arc(c.x + c.w - 6, c.y + 6, 2.5, 0, Math.PI * 2);
            ctx.fill();
          }
          // Tile label + metric (high-contrast pal.text / pal.textMeta over opaque tinted tile)
          if (c.w >= 42 && c.h >= 18) {
            const px = c.w >= 110 && c.h >= 44 ? 11.5 : 10;
            drawClippedText(
              VC,
              ctx,
              c.node.name,
              c.x + 6,
              c.y + 3,
              c.w - (c.hasCve || c.isCoolOff ? 18 : 10),
              `${pal.weightMedium} ${px}px ${pal.fontSans}`,
              pal.text
            );
            if (c.h >= 32 && c.w >= 56) {
              const verDisp = formatDepVersion(c.node.version);
              const measDisp = fmtTreemapMeasure(c.value, layout.measure, layout.hasByteData);
              const ageExtra =
                layout.colorAxis === "age" && c.w >= 116 && fmtAgeDays(c.node.releaseAgeDays) !== "—"
                  ? ` · ${fmtAgeDays(c.node.releaseAgeDays)}`
                  : "";
              const sub = verDisp ? `${verDisp} · ${measDisp}${ageExtra}` : `${measDisp}${ageExtra}`;
              drawClippedText(
                VC,
                ctx,
                sub,
                c.x + 6,
                c.y + 17,
                c.w - 10,
                `${pal.weightRegular} 9.5px ${pal.fontSans}`,
                pal.textMeta
              );
            }
          }
        }
        ctx.restore();
      },

      paintOverlay(ctx, layout, hoverState, rawPal) {
        if (!layout || !hoverState) return;
        const pal = normPal(rawPal);
        const activePurl = hoverState.purl || (hoverState.hit && hoverState.hit.purl) || hoverState.selectedPurl;
        const hoverGroup = hoverState.hit && hoverState.hit.type === "group" ? hoverState.hit : null;

        ctx.save();
        if (hoverGroup) {
          VC.drawCrispRect(ctx, hoverGroup.x, hoverGroup.y, hoverGroup.w, hoverGroup.h, {
            fillStyle: VC.hexWithAlpha(pal.accent, 0.08),
            strokeStyle: pal.accent,
            lineWidth: 1.5,
          });
        }
        if (activePurl) {
          for (let i = 0; i < layout.cells.length; i++) {
            const c = layout.cells[i];
            if (c.purl !== activePurl) continue;
            const baseCol = resolveDepNodeColor(c.node, layout.colorAxis, pal.isDark, layout.payload);
            const hCol = VC.hoverColor(baseCol, pal.isDark);
            VC.drawCrispRect(ctx, c.x, c.y, c.w, c.h, {
              fillStyle: VC.hexWithAlpha(hCol, pal.isDark ? 0.28 : 0.2),
              strokeStyle: hCol,
              lineWidth: 2,
            });
            break;
          }
        }
        ctx.restore();
      },

      hitTest(layout, x, y) {
        if (!layout) return null;
        // Check package leaves first
        for (let i = layout.cells.length - 1; i >= 0; i--) {
          const c = layout.cells[i];
          if (x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) {
            return c;
          }
        }
        // Then check group header strips (deepest group first)
        for (let i = layout.groups.length - 1; i >= 0; i--) {
          const g = layout.groups[i];
          const hdrH = Math.max(16, g.headerH || 16);
          if (x >= g.x && x <= g.x + g.w && y >= g.y && y <= g.y + hdrH) {
            return g;
          }
        }
        return null;
      },

      onClick(_layout, hit) {
        if (!hit) return null;
        if (hit.type === "group") {
          return {
            action: "drill",
            drillEcosystem: hit.drillEcosystem,
            drillOwner: hit.drillOwner,
            label: hit.label,
          };
        }
        return { action: "select", purl: hit.purl, node: hit.node };
      },
    };
  }

  // ── Plate 2: Bow-Tie Gravity Well & Blast Radius (`deps_bowtie`) ─────────

  function makeDepsBowtiePlate(VC) {
    if (!VC) throw new Error("makeDepsBowtiePlate requires VizCanvas");

    function computeBlastAndCvePath(idx, targetPurl, allowedScopes) {
      const targetNode = idx.nodesMap.get(targetPurl);
      if (!targetNode) {
        return {
          exclusivePurls: new Set(),
          dropSavings: { nodes: 0, bytes: 0 },
          cvePath: null,
          cveAdvisoryId: null,
        };
      }

      // 1. Live exclusive drop-savings via reachability from roots with vs without targetPurl
      const edgeOk = (e) => allowedScopes.has(e.scope);
      const bfsReach = (skipPurl) => {
        const vis = new Set();
        const q = [];
        for (let i = 0; i < idx.roots.length; i++) {
          const r = idx.roots[i];
          if (r === skipPurl) continue;
          vis.add(r);
          q.push(r);
        }
        while (q.length > 0) {
          const u = q.shift();
          const out = idx.adjOut.get(u) || [];
          for (let j = 0; j < out.length; j++) {
            const e = out[j];
            if (!edgeOk(e)) continue;
            if (e.target !== skipPurl && !vis.has(e.target)) {
              vis.add(e.target);
              q.push(e.target);
            }
          }
        }
        return vis;
      };

      const exclusivePurls = new Set();
      let dropNodes = 0;
      let dropBytes = 0;
      if (!targetNode.isRoot && !targetNode.isWorkspace) {
        const withAll = bfsReach(null);
        if (withAll.has(targetPurl)) {
          const withoutTarget = bfsReach(targetPurl);
          for (const p of withAll) {
            if (!withoutTarget.has(p)) {
              const n = idx.nodesMap.get(p);
              if (n && !n.isRoot && !n.isWorkspace) {
                exclusivePurls.add(p);
                dropNodes += 1;
                dropBytes += effectiveActiveBytes(n);
              }
            }
          }
        }
        if (dropNodes === 0 && (targetNode.exclusiveSubtreeNodes || 0) > 0) {
          exclusivePurls.add(targetPurl);
          dropNodes = targetNode.exclusiveSubtreeNodes;
          dropBytes = targetNode.exclusiveSubtreeBytes || effectiveActiveBytes(targetNode);
        }
      }

      // 2. Shortest path to any CVE downstream from targetPurl (or from root to targetPurl if vulnerable)
      let cvePath = null;
      let cveAdvisoryId = null;

      const downstreamQueue = [[targetPurl]];
      const seenDown = new Set([targetPurl]);
      if (Array.isArray(targetNode.advisoryIds) && targetNode.advisoryIds.length > 0) {
        // Trace shortest path from any root to targetPurl
        const qUp = idx.roots.map((r) => [r]);
        const seenUp = new Set(idx.roots);
        while (qUp.length > 0) {
          const path = qUp.shift();
          const last = path[path.length - 1];
          if (last === targetPurl) {
            cvePath = path;
            cveAdvisoryId = targetNode.advisoryIds[0];
            break;
          }
          const out = idx.adjOut.get(last) || [];
          for (let j = 0; j < out.length; j++) {
            const e = out[j];
            if (!edgeOk(e)) continue;
            if (!seenUp.has(e.target)) {
              seenUp.add(e.target);
              qUp.push(path.concat(e.target));
            }
          }
        }
        if (!cvePath) {
          cvePath = [targetPurl];
          cveAdvisoryId = targetNode.advisoryIds[0];
        }
      } else {
        while (downstreamQueue.length > 0) {
          const path = downstreamQueue.shift();
          const last = path[path.length - 1];
          const out = idx.adjOut.get(last) || [];
          for (let j = 0; j < out.length; j++) {
            const e = out[j];
            if (!edgeOk(e)) continue;
            if (seenDown.has(e.target)) continue;
            seenDown.add(e.target);
            const nextPath = path.concat(e.target);
            const dst = idx.nodesMap.get(e.target);
            if (dst && Array.isArray(dst.advisoryIds) && dst.advisoryIds.length > 0) {
              cvePath = nextPath;
              cveAdvisoryId = dst.advisoryIds[0];
              downstreamQueue.length = 0;
              break;
            }
            downstreamQueue.push(nextPath);
          }
        }
      }

      return {
        exclusivePurls,
        dropSavings: { nodes: dropNodes, bytes: dropBytes },
        cvePath,
        cveAdvisoryId,
      };
    }

    return {
      id: "deps_bowtie",
      title: "Bow-Tie Gravity Well & Blast Radius",
      category: "supply-chain",
      maturity: "core",
      badge: "Blast Radius",
      description:
        "Left: roots & direct deps. Center spine: shared high-fan-in hubs. Right: leaves & platform binaries. Hover shows exclusive drop-savings & shortest CVE path.",

      layoutKey(data, state, dims) {
        const st = state || {};
        const scopes = Array.from(normalizeScopesFilter(st.scopes)).sort().join(",");
        return JSON.stringify([
          objId(data),
          Math.round(dims.w),
          Math.round(dims.h),
          scopes,
          st.ecosystem || "all",
        ]);
      },

      computeLayout(data, state, dims) {
        const w = Math.max(1, fin(dims && dims.w, 680));
        const h = Math.max(1, fin(dims && dims.h, 390));
        const st = state && typeof state === "object" ? state : {};
        const allowedScopes = normalizeScopesFilter(st.scopes);
        const idx = buildGraphIndex(data);

        const activeEdges = idx.edges.filter((e) => {
          if (!allowedScopes.has(e.scope)) return false;
          const src = idx.nodesMap.get(e.source);
          const dst = idx.nodesMap.get(e.target);
          if (st.ecosystem && st.ecosystem !== "all") {
            if (src && src.ecosystem !== st.ecosystem && dst && dst.ecosystem !== st.ecosystem) {
              return false;
            }
          }
          return true;
        });

        const activePurls = new Set();
        for (let i = 0; i < activeEdges.length; i++) {
          activePurls.add(activeEdges[i].source);
          activePurls.add(activeEdges[i].target);
        }
        for (let i = 0; i < idx.allNodes.length; i++) {
          const n = idx.allNodes[i];
          if (nodeMatchesFilters(n, st)) activePurls.add(n.purl);
        }

        if (activePurls.size === 0) {
          return { w, h, idx, allowedScopes, payload: data, items: [], itemByPurl: new Map(), edges: [] };
        }

        // Partition into Left (roots + direct deps), Center (shared hubs inDegree >= 2), Right (leaves)
        const leftRaw = [];
        const centerRaw = [];
        const rightRaw = [];
        const placed = new Set();

        for (const purl of activePurls) {
          const n = idx.nodesMap.get(purl);
          if (!n) continue;
          if (n.isRoot || n.isWorkspace) {
            leftRaw.push(n);
            placed.add(purl);
          }
        }
        for (const purl of activePurls) {
          if (placed.has(purl)) continue;
          const n = idx.nodesMap.get(purl);
          if (!n) continue;
          if ((n.inDegree || 0) >= 2 && !idx.directPurls.has(purl)) {
            centerRaw.push(n);
            placed.add(purl);
          }
        }
        for (const purl of activePurls) {
          if (placed.has(purl)) continue;
          const n = idx.nodesMap.get(purl);
          if (!n) continue;
          if (idx.directPurls.has(purl) || n.depth === 1) {
            leftRaw.push(n);
            placed.add(purl);
          }
        }
        for (const purl of activePurls) {
          if (placed.has(purl)) continue;
          const n = idx.nodesMap.get(purl);
          if (!n) continue;
          if ((n.inDegree || 0) >= 2 || ((n.outDegree || 0) > 0 && centerRaw.length < 6)) {
            centerRaw.push(n);
          } else {
            rightRaw.push(n);
          }
          placed.add(purl);
        }

        const sortLeft = (a, b) => {
          const ra = a.isRoot || a.isWorkspace ? 0 : 1;
          const rb = b.isRoot || b.isWorkspace ? 0 : 1;
          if (ra !== rb) return ra - rb;
          const da = (b.exclusiveSubtreeNodes || 0) - (a.exclusiveSubtreeNodes || 0);
          return da !== 0 ? da : cmpText(a.name, b.name);
        };
        const sortCenter = (a, b) => {
          const sa = SEVERITY_RANK[maxNodeSeverity(b, data)] - SEVERITY_RANK[maxNodeSeverity(a, data)];
          if (sa !== 0) return sa;
          const ia = (b.inDegree || 0) - (a.inDegree || 0);
          return ia !== 0 ? ia : cmpText(a.name, b.name);
        };
        const sortRight = (a, b) => {
          const sa = SEVERITY_RANK[maxNodeSeverity(b, data)] - SEVERITY_RANK[maxNodeSeverity(a, data)];
          if (sa !== 0) return sa;
          const ba = effectiveActiveBytes(b) - effectiveActiveBytes(a);
          return ba !== 0 ? ba : cmpText(a.name, b.name);
        };

        const MAX_PER_COL = 16;
        const leftNodes = leftRaw.sort(sortLeft).slice(0, MAX_PER_COL);
        const centerNodes = centerRaw.sort(sortCenter).slice(0, MAX_PER_COL);
        const rightNodes = rightRaw.sort(sortRight).slice(0, MAX_PER_COL);

        const colW = Math.min(clamp(w * 0.23, 84, 192), Math.max(48, (w - 48) / 3));
        const topPad = 36;
        const botPad = 14;
        const usableH = Math.max(40, h - topPad - botPad);
        const colXs = [16, Math.round((w - colW) * 0.5), Math.max(16, w - colW - 16)];
        const items = [];
        const itemByPurl = new Map();

        function placeCol(list, colIdx) {
          const count = list.length;
          if (count === 0) return;
          const slotH = usableH / count;
          const boxH = clamp(slotH - 5, 16, 28);
          for (let i = 0; i < count; i++) {
            const n = list[i];
            const y = topPad + i * slotH + (slotH - boxH) * 0.5;
            const item = {
              type: "package",
              purl: n.purl,
              node: n,
              col: colIdx,
              x: colXs[colIdx],
              y,
              w: colW,
              h: boxH,
              cx: colXs[colIdx] + colW * 0.5,
              cy: y + boxH * 0.5,
            };
            items.push(item);
            itemByPurl.set(n.purl, item);
          }
        }

        placeCol(leftNodes, 0);
        placeCol(centerNodes, 1);
        placeCol(rightNodes, 2);

        const visEdges = [];
        for (let i = 0; i < activeEdges.length; i++) {
          const e = activeEdges[i];
          const a = itemByPurl.get(e.source);
          const b = itemByPurl.get(e.target);
          if (!a || !b || a === b) continue;
          visEdges.push({
            source: e.source,
            target: e.target,
            scope: e.scope,
            a,
            b,
            isVuln:
              (Array.isArray(b.node.advisoryIds) && b.node.advisoryIds.length > 0) ||
              (Array.isArray(a.node.advisoryIds) && a.node.advisoryIds.length > 0),
          });
        }

        return {
          w,
          h,
          idx,
          allowedScopes,
          payload: data,
          colXs,
          colW,
          overflow: {
            left: Math.max(0, leftRaw.length - leftNodes.length),
            center: Math.max(0, centerRaw.length - centerNodes.length),
            right: Math.max(0, rightRaw.length - rightNodes.length),
          },
          items,
          itemByPurl,
          edges: visEdges,
        };
      },

      paintBase(ctx, layout, rawPal) {
        const pal = normPal(rawPal);
        if (!layout || !layout.items || layout.items.length === 0) {
          paintEmptyNotice(ctx, layout ? layout.w : 680, layout ? layout.h : 390, pal);
          return;
        }
        ctx.save();
        ctx.fillStyle = pal.surface;
        ctx.fillRect(0, 0, layout.w, layout.h);

        // Column headers
        const headers = [
          `ROOTS & DIRECT (${layout.overflow.left ? `+${layout.overflow.left}` : "all"})`,
          `SHARED HUBS (${layout.overflow.center ? `+${layout.overflow.center}` : "fan-in >= 2"})`,
          `LEAVES & BINARIES (${layout.overflow.right ? `+${layout.overflow.right}` : "all"})`,
        ];
        for (let c = 0; c < 3; c++) {
          drawClippedText(
            VC,
            ctx,
            headers[c],
            layout.colXs[c],
            12,
            layout.colW,
            `${pal.weightBold} 10px ${pal.fontSans}`,
            pal.textMuted
          );
        }

        // Ribbons
        const mode = pal.isDark ? "dark" : "light";
        const gutterW = Math.max(16, (layout.colXs[1] - (layout.colXs[0] + layout.colW)) || 40);
        for (let i = 0; i < layout.edges.length; i++) {
          const ed = layout.edges[i];
          const col = ed.isVuln
            ? pal.statusError
            : SCOPE_COLORS[mode][ed.scope] || pal.borderStrong;
          ctx.save();
          ctx.strokeStyle = VC.hexWithAlpha(col, ed.isVuln ? 0.52 : 0.25);
          ctx.lineWidth = ed.isVuln ? 1.6 : 1.1;
          ctx.beginPath();
          if (ed.a.col === ed.b.col) {
            const onLeftEdge = ed.a.col === 2;
            const anchorX = onLeftEdge ? ed.a.x : ed.a.x + ed.a.w;
            const bow = clamp(Math.abs(ed.b.cy - ed.a.cy) * 0.28 + 14, 16, Math.max(18, gutterW * 0.6));
            const cpX = onLeftEdge ? anchorX - bow : anchorX + bow;
            ctx.moveTo(anchorX, ed.a.cy);
            ctx.bezierCurveTo(cpX, ed.a.cy, cpX, ed.b.cy, anchorX, ed.b.cy);
          } else {
            const goingRight = ed.a.col < ed.b.col;
            const x0 = goingRight ? ed.a.x + ed.a.w : ed.a.x;
            const x1 = goingRight ? ed.b.x : ed.b.x + ed.b.w;
            const dx = Math.abs(x1 - x0) * 0.45;
            ctx.moveTo(x0, ed.a.cy);
            ctx.bezierCurveTo(
              goingRight ? x0 + dx : x0 - dx,
              ed.a.cy,
              goingRight ? x1 - dx : x1 + dx,
              ed.b.cy,
              x1,
              ed.b.cy
            );
          }
          ctx.stroke();
          ctx.restore();
        }

        // Node boxes
        for (let i = 0; i < layout.items.length; i++) {
          const it = layout.items[i];
          const n = it.node;
          const ecoCol = resolveDepNodeColor(n, "ecosystem", pal.isDark, layout.payload);
          const hasCve = Array.isArray(n.advisoryIds) && n.advisoryIds.length > 0;
          const isRoot = n.isRoot || n.isWorkspace;
          VC.drawCrispRect(ctx, it.x, it.y, it.w, it.h, {
            fillStyle: hasCve
              ? VC.hexWithAlpha(pal.statusError, pal.isDark ? 0.22 : 0.12)
              : isRoot
                ? pal.surfaceRaised
                : pal.surface,
            strokeStyle: hasCve ? pal.statusError : isRoot ? pal.borderStrong : pal.border,
            lineWidth: hasCve ? 1.5 : 1,
          });
          if (isDevOnlyNode(n)) {
            paintDevHatch(ctx, it.x, it.y, it.w, it.h, pal);
          }
          ctx.fillStyle = ecoCol;
          ctx.fillRect(it.x + 1, it.y + 1, 3, Math.max(0, it.h - 2));
          const meta =
            it.col === 1
              ? `×${n.inDegree || 0}`
              : !isRoot && (n.exclusiveSubtreeNodes || 0) > 1
                ? `-${n.exclusiveSubtreeNodes}`
                : "";
          drawClippedText(
            VC,
            ctx,
            n.name,
            it.x + 8,
            it.cy,
            it.w - (meta ? 40 : 14),
            `${isRoot ? pal.weightBold : pal.weightMedium} 10.5px ${pal.fontSans}`,
            hasCve ? pal.statusError : pal.text,
            "left",
            "middle"
          );
          if (meta) {
            drawClippedText(
              VC,
              ctx,
              meta,
              it.x + it.w - 5,
              it.cy,
              32,
              `${pal.weightBold} 9.5px ${pal.fontSans}`,
              pal.textMuted,
              "right",
              "middle"
            );
          }
        }
        ctx.restore();
      },

      paintOverlay(ctx, layout, hoverState, rawPal) {
        if (!layout || !hoverState) return;
        const pal = normPal(rawPal);
        const activePurl =
          hoverState.purl || (hoverState.hit && hoverState.hit.purl) || hoverState.selectedPurl;
        if (!activePurl) return;

        const info = computeBlastAndCvePath(layout.idx, activePurl, layout.allowedScopes);
        ctx.save();

        // Highlight exclusive drop-savings nodes
        for (const ep of info.exclusivePurls) {
          const it = layout.itemByPurl.get(ep);
          if (!it) continue;
          VC.drawCrispRect(ctx, it.x, it.y, it.w, it.h, {
            fillStyle: VC.hexWithAlpha(pal.accent, pal.isDark ? 0.25 : 0.16),
            strokeStyle: pal.accent,
            lineWidth: 1.5,
          });
        }

        // Highlight shortest CVE path
        if (info.cvePath && info.cvePath.length >= 2) {
          const gutterW = Math.max(16, (layout.colXs[1] - (layout.colXs[0] + layout.colW)) || 40);
          for (let i = 0; i < info.cvePath.length - 1; i++) {
            const a = layout.itemByPurl.get(info.cvePath[i]);
            const b = layout.itemByPurl.get(info.cvePath[i + 1]);
            if (!a || !b) continue;
            if (a.col === b.col) {
              const onLeftEdge = a.col === 2;
              const anchorX = onLeftEdge ? a.x : a.x + a.w;
              const bow = clamp(Math.abs(b.cy - a.cy) * 0.28 + 18, 18, Math.max(20, gutterW * 0.65));
              const cpX = onLeftEdge ? anchorX - bow : anchorX + bow;
              ctx.save();
              ctx.strokeStyle = pal.statusError;
              ctx.lineWidth = 2.4;
              ctx.globalAlpha = 0.95;
              ctx.beginPath();
              ctx.moveTo(anchorX, a.cy);
              ctx.bezierCurveTo(cpX, a.cy, cpX, b.cy, anchorX, b.cy);
              ctx.stroke();
              const dir = onLeftEdge ? 1 : -1;
              ctx.fillStyle = pal.statusError;
              ctx.beginPath();
              ctx.moveTo(anchorX, b.cy);
              ctx.lineTo(anchorX - dir * 6, b.cy - 3.5);
              ctx.lineTo(anchorX - dir * 6, b.cy + 3.5);
              ctx.closePath();
              ctx.fill();
              ctx.restore();
            } else {
              const goingRight = a.col < b.col;
              const x0 = goingRight ? a.x + a.w : a.x;
              const x1 = goingRight ? b.x : b.x + b.w;
              VC.drawGracefulArc(ctx, x0, a.cy, x1, b.cy, {
                strokeStyle: pal.statusError,
                lineWidth: 2.4,
                alpha: 0.95,
                arrow: { size: 6, fill: true },
              });
            }
          }
        }

        // Focus ring on hovered node
        const activeIt = layout.itemByPurl.get(activePurl);
        if (activeIt) {
          VC.drawCrispRect(ctx, activeIt.x - 1, activeIt.y - 1, activeIt.w + 2, activeIt.h + 2, {
            strokeStyle: pal.accent,
            lineWidth: 2,
          });
        }

        // Readout badge
        const parts = [];
        if (info.dropSavings.nodes > 0) {
          const bPart = info.dropSavings.bytes > 0 ? ` · -${fmtBytes(info.dropSavings.bytes)}` : "";
          parts.push(`Drop savings: -${info.dropSavings.nodes} pkg${info.dropSavings.nodes === 1 ? "" : "s"}${bPart}`);
        }
        if (info.cvePath && info.cveAdvisoryId) {
          const hops = Math.max(0, info.cvePath.length - 1);
          parts.push(`CVE path: ${hops} hop${hops === 1 ? "" : "s"} -> ${info.cveAdvisoryId}`);
        }
        if (parts.length > 0) {
          const label = parts.join("   |   ");
          const pillW = Math.min(layout.w - 24, Math.max(180, label.length * 6.3 + 18));
          VC.drawPill(ctx, layout.w - pillW - 12, 6, pillW, 20, {
            radius: 3,
            fillStyle: pal.surfaceRaised,
            strokeStyle: info.cveAdvisoryId ? pal.statusError : pal.accent,
            lineWidth: 1,
            label,
            font: `${pal.weightMedium} 10px ${pal.fontSans}`,
            textColor: info.cveAdvisoryId ? pal.statusError : pal.accent,
          });
        }
        ctx.restore();
      },

      hitTest(layout, x, y) {
        if (!layout || !layout.items) return null;
        for (let i = layout.items.length - 1; i >= 0; i--) {
          const it = layout.items[i];
          if (x >= it.x && x <= it.x + it.w && y >= it.y && y <= it.y + it.h) {
            return it;
          }
        }
        return null;
      },

      onClick(layout, hit) {
        if (!hit || !layout) return null;
        const info = computeBlastAndCvePath(layout.idx, hit.purl, layout.allowedScopes);
        return {
          action: "select",
          purl: hit.purl,
          node: hit.node,
          dropSavings: info.dropSavings,
          cvePath: info.cvePath,
        };
      },
    };
  }

  // ── Plate 3: 5-Ring Radial Dependency Tree (`deps_radial`) ───────────────

  function makeDepsRadialPlate(VC) {
    if (!VC) throw new Error("makeDepsRadialPlate requires VizCanvas");

    return {
      id: "deps_radial",
      title: "5-Ring Radial Dependency Tree",
      category: "supply-chain",
      maturity: "core",
      badge: "5 Rings",
      description:
        "Spanning BFS tree with 5 outer trait rings (Ecosystem, Scope, License, Age/Cool-Off, CVE/Scorecard) and inner duplicate-version chords.",

      layoutKey(data, state, dims) {
        const st = state || {};
        return JSON.stringify([
          objId(data),
          Math.round(dims.w),
          Math.round(dims.h),
          st.ecosystem || "all",
          Array.from(normalizeScopesFilter(st.scopes)).sort().join(","),
        ]);
      },

      computeLayout(data, state, dims) {
        const w = Math.max(1, fin(dims && dims.w, 560));
        const h = Math.max(1, fin(dims && dims.h, 390));
        const st = state && typeof state === "object" ? state : {};
        const idx = buildGraphIndex(data);

        const eligibleSet = new Set();
        for (let i = 0; i < idx.allNodes.length; i++) {
          const n = idx.allNodes[i];
          if (n.isRoot || n.isWorkspace || nodeMatchesFilters(n, st)) {
            eligibleSet.add(n.purl);
          }
        }
        const extFiltered = idx.externalNodes.filter((n) => eligibleSet.has(n.purl));
        if (extFiltered.length === 0) {
          return {
            w,
            h,
            cx: w * 0.5,
            cy: h * 0.5,
            treeR: 0,
            ringStartR: 0,
            ringW: 0,
            payload: data,
            treeNodes: [],
            treeEdges: [],
            sectors: [],
            dupChords: [],
            nodePos: new Map(),
          };
        }

        // Build spanning BFS tree from roots
        const parentOf = new Map();
        const childrenOf = new Map();
        const depthOf = new Map();
        const queue = [];
        const virtualRoot = "__VROOT__";
        childrenOf.set(virtualRoot, []);
        depthOf.set(virtualRoot, 0);

        const startRoots = idx.roots.filter((r) => eligibleSet.has(r));
        if (startRoots.length > 0) {
          for (let i = 0; i < startRoots.length; i++) {
            const r = startRoots[i];
            parentOf.set(r, virtualRoot);
            childrenOf.get(virtualRoot).push(r);
            childrenOf.set(r, []);
            depthOf.set(r, 1);
            queue.push(r);
          }
        }

        while (queue.length > 0) {
          const u = queue.shift();
          const out = (idx.adjOut.get(u) || [])
            .map((e) => e.target)
            .filter((t) => eligibleSet.has(t))
            .sort((a, b) => {
              const na = idx.nodesMap.get(a);
              const nb = idx.nodesMap.get(b);
              const ec = cmpText(na && na.ecosystem, nb && nb.ecosystem);
              return ec !== 0 ? ec : cmpText(a, b);
            });
          for (let i = 0; i < out.length; i++) {
            const v = out[i];
            if (!depthOf.has(v)) {
              depthOf.set(v, depthOf.get(u) + 1);
              parentOf.set(v, u);
              childrenOf.get(u).push(v);
              childrenOf.set(v, []);
              queue.push(v);
            }
          }
        }

        // Attach any remaining disconnected filtered external nodes directly to virtualRoot
        for (let i = 0; i < extFiltered.length; i++) {
          const p = extFiltered[i].purl;
          if (!depthOf.has(p)) {
            depthOf.set(p, 1);
            parentOf.set(p, virtualRoot);
            childrenOf.get(virtualRoot).push(p);
            childrenOf.set(p, []);
          }
        }

        let maxDepth = 1;
        for (const d of depthOf.values()) {
          if (d > maxDepth) maxDepth = d;
        }

        // Post-order leaf/node weight count for balanced angular subdivision
        const subWeight = new Map();
        const postOrder = [];
        const stStack = [[virtualRoot, false]];
        while (stStack.length > 0) {
          const [u, done] = stStack.pop();
          if (done) {
            postOrder.push(u);
          } else {
            stStack.push([u, true]);
            const kids = childrenOf.get(u) || [];
            for (let i = kids.length - 1; i >= 0; i--) stStack.push([kids[i], false]);
          }
        }
        for (let i = 0; i < postOrder.length; i++) {
          const u = postOrder[i];
          const kids = childrenOf.get(u) || [];
          let sum = 0;
          for (let j = 0; j < kids.length; j++) sum += subWeight.get(kids[j]) || 1;
          subWeight.set(u, Math.max(1, sum));
        }

        const cx = w * 0.5;
        const cy = h * 0.5;
        const maxR = Math.max(48, Math.min(w, h) * 0.45);
        const ringW = clamp(maxR * 0.055, 6, 11);
        const ringGap = 1.5;
        const ringsTotal = 5 * (ringW + ringGap);
        const treeR = Math.max(24, maxR - ringsTotal - 10);
        const ringStartR = treeR + 8;

        const angleOf = new Map();
        const treeNodes = [];
        const treeEdges = [];
        const nodePos = new Map();

        function assignAngles(u, a0, a1) {
          const mid = (a0 + a1) * 0.5;
          angleOf.set(u, mid);
          if (u !== virtualRoot) {
            const d = depthOf.get(u) || 1;
            const r = maxDepth > 0 ? (d / maxDepth) * treeR : treeR * 0.5;
            const x = cx + Math.cos(mid) * r;
            const y = cy + Math.sin(mid) * r;
            const node = idx.nodesMap.get(u);
            const item = { type: "package", purl: u, node, x, y, r, angle: mid, depth: d };
            treeNodes.push(item);
            nodePos.set(u, item);
            const par = parentOf.get(u);
            if (par && par !== virtualRoot && nodePos.has(par)) {
              treeEdges.push({ from: nodePos.get(par), to: item });
            }
          }
          const kids = childrenOf.get(u) || [];
          if (kids.length === 0) return;
          let totalW = 0;
          for (let i = 0; i < kids.length; i++) totalW += subWeight.get(kids[i]) || 1;
          let cur = a0;
          for (let i = 0; i < kids.length; i++) {
            const span = ((subWeight.get(kids[i]) || 1) / totalW) * (a1 - a0);
            assignAngles(kids[i], cur, cur + span);
            cur += span;
          }
        }

        assignAngles(virtualRoot, -Math.PI * 0.5, Math.PI * 1.5);

        // Order external nodes by tree angle for crisp 5-ring outer wedges
        const orderedExt = extFiltered
          .slice()
          .sort((a, b) => {
            const ea = cmpText(a.ecosystem, b.ecosystem);
            if (ea !== 0) return ea;
            const aa = angleOf.get(a.purl) || 0;
            const ab = angleOf.get(b.purl) || 0;
            return aa !== ab ? aa - ab : cmpText(a.purl, b.purl);
          });

        const stepA = (Math.PI * 2) / orderedExt.length;
        const sectors = [];
        const sectorByPurl = new Map();
        for (let i = 0; i < orderedExt.length; i++) {
          const n = orderedExt[i];
          const a0 = -Math.PI * 0.5 + i * stepA;
          const a1 = a0 + stepA;
          const sec = {
            type: "package",
            purl: n.purl,
            node: n,
            a0,
            a1,
            aMid: (a0 + a1) * 0.5,
          };
          sectors.push(sec);
          sectorByPurl.set(n.purl, sec);
        }

        // Inner bezier chords linking duplicate versions of the same package
        const dupChords = [];
        for (const group of idx.dupByKey.values()) {
          const present = group.nodes.filter((g) => sectorByPurl.has(g.purl));
          for (let i = 0; i < present.length; i++) {
            for (let j = i + 1; j < present.length; j++) {
              const sA = sectorByPurl.get(present[i].purl);
              const sB = sectorByPurl.get(present[j].purl);
              const pA = nodePos.get(present[i].purl);
              const pB = nodePos.get(present[j].purl);
              if (!sA || !sB || !pA || !pB) continue;
              dupChords.push({
                name: group.name,
                ecosystem: group.ecosystem,
                purlA: present[i].purl,
                purlB: present[j].purl,
                x0: pA.x,
                y0: pA.y,
                x1: pB.x,
                y1: pB.y,
              });
            }
          }
        }

        return {
          w,
          h,
          cx,
          cy,
          treeR,
          ringStartR,
          ringW,
          ringGap,
          maxR,
          payload: data,
          parentOf,
          treeNodes,
          treeEdges,
          sectors,
          sectorByPurl,
          dupChords,
          nodePos,
        };
      },

      paintBase(ctx, layout, rawPal) {
        const pal = normPal(rawPal);
        if (!layout || !layout.sectors || layout.sectors.length === 0) {
          paintEmptyNotice(ctx, layout ? layout.w : 560, layout ? layout.h : 390, pal);
          return;
        }
        ctx.save();
        ctx.fillStyle = pal.surface;
        ctx.fillRect(0, 0, layout.w, layout.h);

        // Guide circles
        ctx.strokeStyle = VC.hexWithAlpha(pal.borderSubtle, 0.7);
        ctx.lineWidth = 0.8;
        for (let k = 1; k <= 3; k++) {
          ctx.beginPath();
          ctx.arc(layout.cx, layout.cy, (layout.treeR * k) / 3, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Duplicate-version inner bezier chords
        for (let i = 0; i < layout.dupChords.length; i++) {
          const ch = layout.dupChords[i];
          ctx.save();
          ctx.strokeStyle = VC.hexWithAlpha(pal.statusWarn, pal.isDark ? 0.65 : 0.55);
          ctx.lineWidth = 1.4;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(ch.x0, ch.y0);
          ctx.quadraticCurveTo(layout.cx, layout.cy, ch.x1, ch.y1);
          ctx.stroke();
          ctx.restore();
        }

        // Spanning BFS tree branches
        ctx.strokeStyle = VC.hexWithAlpha(pal.borderStrong, 0.65);
        ctx.lineWidth = 1;
        for (let i = 0; i < layout.treeEdges.length; i++) {
          const ed = layout.treeEdges[i];
          ctx.beginPath();
          ctx.moveTo(ed.from.x, ed.from.y);
          ctx.lineTo(ed.to.x, ed.to.y);
          ctx.stroke();
        }

        // 5 concentric outer trait rings
        const ringAxes = ["ecosystem", "scope", "license", "age", "scorecard"];
        for (let rIdx = 0; rIdx < 5; rIdx++) {
          const rInner = layout.ringStartR + rIdx * (layout.ringW + layout.ringGap);
          const rMid = rInner + layout.ringW * 0.5;
          const axis = ringAxes[rIdx];
          for (let i = 0; i < layout.sectors.length; i++) {
            const s = layout.sectors[i];
            let col;
            if (rIdx === 4) {
              const sev = maxNodeSeverity(s.node, layout.payload);
              col =
                sev !== "NONE" || s.node.yanked
                  ? pal.statusError
                  : resolveDepNodeColor(s.node, "scorecard", pal.isDark, layout.payload);
            } else {
              col = resolveDepNodeColor(s.node, axis, pal.isDark, layout.payload);
            }
            ctx.save();
            ctx.strokeStyle = col;
            ctx.lineWidth = layout.ringW;
            ctx.beginPath();
            ctx.arc(layout.cx, layout.cy, rMid, s.a0, Math.max(s.a0 + 0.015, s.a1 - 0.008));
            ctx.stroke();
            ctx.restore();
          }
        }

        // Tree vertices
        for (let i = 0; i < layout.treeNodes.length; i++) {
          const tn = layout.treeNodes[i];
          const hasCve = Array.isArray(tn.node.advisoryIds) && tn.node.advisoryIds.length > 0;
          const isRoot = tn.node.isRoot || tn.node.isWorkspace;
          const col = hasCve
            ? pal.statusError
            : resolveDepNodeColor(tn.node, "ecosystem", pal.isDark, layout.payload);
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(tn.x, tn.y, isRoot ? 4.5 : hasCve ? 3.8 : 2.6, 0, Math.PI * 2);
          ctx.fill();
        }

        // Compact inline ring-key indicators (top-left, square swatches matching design tokens)
        const mode = pal.isDark ? "dark" : "light";
        const coolDays = getCoolOffDays(layout.payload);
        const ringKeys = [
          { label: "R1 Eco", swatch: ECOSYSTEM_COLORS[mode].cargo },
          { label: "R2 Scope", swatch: SCOPE_COLORS[mode].runtime },
          { label: "R3 License", swatch: LICENSE_COLORS[mode].permissive },
          { label: `R4 Age/<${coolDays}d`, ramp: AGE_RAMPS[mode] },
          { label: "R5 CVE/Score", swatch: SEVERITY_COLORS[mode].CRITICAL },
        ];
        for (let i = 0; i < ringKeys.length; i++) {
          const rk = ringKeys[i];
          const ry = 10 + i * 14;
          if (rk.ramp) {
            // Compact 6-stop inline age temperature strip
            for (let b = 0; b < rk.ramp.length; b++) {
              ctx.fillStyle = rk.ramp[b];
              ctx.fillRect(10 + b * 3, ry + 2.5, 3, 6);
            }
            drawClippedText(
              VC,
              ctx,
              rk.label,
              32,
              ry,
              96,
              `${pal.weightMedium} 9.5px ${pal.fontSans}`,
              pal.textMeta
            );
          } else {
            ctx.fillStyle = rk.swatch;
            ctx.fillRect(10, ry + 2.5, 6, 6);
            drawClippedText(
              VC,
              ctx,
              rk.label,
              20,
              ry,
              106,
              `${pal.weightMedium} 9.5px ${pal.fontSans}`,
              pal.textMeta
            );
          }
        }
        if (layout.dupChords.length > 0) {
          drawClippedText(
            VC,
            ctx,
            `Dashed chords: ${layout.dupChords.length} duplicate-ver pair${layout.dupChords.length === 1 ? "" : "s"}`,
            10,
            layout.h - 18,
            layout.w - 20,
            `${pal.weightMedium} 9.5px ${pal.fontSans}`,
            pal.statusWarn
          );
        }
        ctx.restore();
      },

      paintOverlay(ctx, layout, hoverState, rawPal) {
        if (!layout || !hoverState) return;
        const pal = normPal(rawPal);
        const activePurl =
          hoverState.purl || (hoverState.hit && hoverState.hit.purl) || hoverState.selectedPurl;
        if (!activePurl) return;

        ctx.save();
        // Highlight radial lineage back to root
        let cur = activePurl;
        const guard = new Set();
        while (cur && !guard.has(cur)) {
          guard.add(cur);
          const pos = layout.nodePos.get(cur);
          const par = layout.parentOf && layout.parentOf.get(cur);
          const parPos = par ? layout.nodePos.get(par) : null;
          if (pos && parPos) {
            ctx.strokeStyle = pal.accent;
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.moveTo(parPos.x, parPos.y);
            ctx.lineTo(pos.x, pos.y);
            ctx.stroke();
          }
          cur = par;
        }

        // Highlight active sector across all 5 rings
        const sec = layout.sectorByPurl && layout.sectorByPurl.get(activePurl);
        if (sec) {
          const outerR = layout.ringStartR + 5 * (layout.ringW + layout.ringGap);
          ctx.strokeStyle = pal.accent;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(layout.cx, layout.cy, outerR + 2, sec.a0, sec.a1);
          ctx.stroke();
        }

        // Highlight active duplicate chords
        for (let i = 0; i < layout.dupChords.length; i++) {
          const ch = layout.dupChords[i];
          if (ch.purlA !== activePurl && ch.purlB !== activePurl) continue;
          ctx.strokeStyle = pal.statusWarn;
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(ch.x0, ch.y0);
          ctx.quadraticCurveTo(layout.cx, layout.cy, ch.x1, ch.y1);
          ctx.stroke();
        }

        const pos = layout.nodePos.get(activePurl);
        if (pos) {
          ctx.strokeStyle = pal.accent;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, 6, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      },

      hitTest(layout, x, y) {
        if (!layout) return null;
        // 1. Direct tree vertex hit
        let best = null;
        let bestDist = 11;
        for (let i = 0; i < layout.treeNodes.length; i++) {
          const tn = layout.treeNodes[i];
          const d = Math.hypot(x - tn.x, y - tn.y);
          if (d < bestDist) {
            bestDist = d;
            best = tn;
          }
        }
        if (best) return best;

        // 2. Outer 5-ring wedge hit
        const dx = x - layout.cx;
        const dy = y - layout.cy;
        const r = Math.hypot(dx, dy);
        const outerR = layout.ringStartR + 5 * (layout.ringW + layout.ringGap) + 4;
        if (r >= layout.ringStartR - 2 && r <= outerR && layout.sectors.length > 0) {
          let ang = Math.atan2(dy, dx);
          if (ang < -Math.PI * 0.5) ang += Math.PI * 2;
          for (let i = 0; i < layout.sectors.length; i++) {
            const s = layout.sectors[i];
            if (ang >= s.a0 && ang <= s.a1) return s;
          }
        }
        return null;
      },

      onClick(_layout, hit) {
        if (!hit) return null;
        return { action: "select", purl: hit.purl, node: hit.node };
      },
    };
  }

  // ── Plate 4: Dual-Mode Watershed Basins & 4-Axis Hive Plot (`deps_watershed`) ─

  function makeDepsWatershedPlate(VC) {
    if (!VC) throw new Error("makeDepsWatershedPlate requires VizCanvas");

    return {
      id: "deps_watershed",
      title: "Watershed Basins & 4-Axis Hive Plot",
      category: "supply-chain",
      maturity: "core",
      badge: "Dual Mode",
      description:
        "Watershed mode ranks chokepoint direct deps by exclusive transitive basin size; Hive mode plots 4 radial axes with curved inter-axis ribbons.",

      layoutKey(data, state, dims) {
        const st = state || {};
        return JSON.stringify([
          objId(data),
          Math.round(dims.w),
          Math.round(dims.h),
          st.mode === "hive" ? "hive" : "watershed",
          st.measure || "exclusiveNodes",
          st.ecosystem || "all",
          Array.from(normalizeScopesFilter(st.scopes)).sort().join(","),
        ]);
      },

      computeLayout(data, state, dims) {
        const w = Math.max(1, fin(dims && dims.w, 640));
        const h = Math.max(1, fin(dims && dims.h, 390));
        const st = state && typeof state === "object" ? state : {};
        const mode = st.mode === "hive" ? "hive" : "watershed";
        const measure = st.measure || "exclusiveNodes";
        const idx = buildGraphIndex(data);
        const filteredExt = idx.externalNodes.filter((n) => nodeMatchesFilters(n, st));

        if (filteredExt.length === 0) {
          return { w, h, mode, measure, payload: data, basins: [], aquifer: [], hiveAxes: [], hiveNodes: [], hiveEdges: [] };
        }

        if (mode === "watershed") {
          const directList = filteredExt.filter((n) => idx.directPurls.has(n.purl));
          const candidates = directList.length > 0 ? directList : filteredExt;
          const weightOf = (n) => {
            if (measure === "activeBytes") {
              return Math.max(1, Number(n.exclusiveSubtreeBytes) || effectiveActiveBytes(n) || 1);
            }
            return Math.max(1, Number(n.exclusiveSubtreeNodes) || 1);
          };
          const ranked = candidates
            .slice()
            .sort((a, b) => weightOf(b) - weightOf(a) || cmpText(a.name, b.name))
            .slice(0, 10);

          const aquiferNodes = filteredExt
            .filter((n) => (n.inDegree || 0) >= 2 && !idx.directPurls.has(n.purl))
            .sort((a, b) => (b.inDegree || 0) - (a.inDegree || 0) || cmpText(a.name, b.name))
            .slice(0, 8);

          const hasAquifer = aquiferNodes.length > 0;
          const topPad = 26;
          const aqH = hasAquifer ? 54 : 10;
          const usableH = Math.max(40, h - topPad - aqH - 12);
          const maxWVal = Math.max(1, ...ranked.map(weightOf));
          const rowStep = usableH / Math.max(1, ranked.length);
          const leftColW = clamp(w * 0.25, 118, 185);
          const rightColW = 92;
          const streamX0 = leftColW + 16;
          const streamX1 = Math.max(streamX0 + 40, w - rightColW - 14);

          const basins = [];
          for (let i = 0; i < ranked.length; i++) {
            const n = ranked[i];
            const val = weightOf(n);
            const ratio = clamp(val / maxWVal, 0.08, 1);
            const cy = topPad + i * rowStep + rowStep * 0.5;
            const channelH = clamp(rowStep * 0.68 * (0.28 + 0.72 * ratio), 7, 26);
            // Collect exclusive downstream packages owned by this direct dep
            const tribs = filteredExt
              .filter((t) => {
                const own = idx.ownerMap.get(t.purl);
                return t.purl !== n.purl && own && own.ownerPurl === n.purl;
              })
              .sort((a, b) => computeRiskScore(b, data) - computeRiskScore(a, data) || cmpText(a.name, b.name))
              .slice(0, 6);

            basins.push({
              type: "package",
              mode: "watershed",
              purl: n.purl,
              node: n,
              value: val,
              ratio,
              x: 12,
              y: cy - Math.max(10, channelH * 0.5),
              w: w - 24,
              h: Math.max(20, channelH),
              cy,
              leftColW,
              streamX0,
              streamX1,
              channelH,
              tribs,
            });
          }

          const aqY = h - aqH + 6;
          const aqW = Math.max(60, (w - 28 - Math.max(0, aquiferNodes.length - 1) * 6) / Math.max(1, aquiferNodes.length));
          const aquifer = aquiferNodes.map((n, i) => ({
            type: "package",
            mode: "watershed",
            isAquifer: true,
            purl: n.purl,
            node: n,
            x: 14 + i * (aqW + 6),
            y: aqY + 14,
            w: aqW,
            h: 24,
          }));

          return { w, h, mode, measure, payload: data, basins, aquifer, aqY, hiveAxes: [], hiveNodes: [], hiveEdges: [] };
        }

        // Mode === "hive": 4-Axis Radial Hive Plot
        // Axis 0 (Left 180°): Workspace Roots
        // Axis 1 (Top 270°): Direct Deps
        // Axis 2 (Right 0°): Shared Hubs (inDegree >= 2)
        // Axis 3 (Bottom 90°): Leaves / Duplicates / Vulnerable
        const cx = w * 0.5;
        const cy = h * 0.5;
        const innerR = 26;
        const maxHorizR = Math.max(54, w * 0.5 - 96);
        const outerR = Math.max(54, Math.min(h * 0.39, maxHorizR));

        const axisDefs = [
          { id: 0, label: "Roots", angle: Math.PI },
          { id: 1, label: "Direct Deps", angle: -Math.PI * 0.5 },
          { id: 2, label: "Shared Hubs", angle: 0 },
          { id: 3, label: "Leaves / Dups / CVEs", angle: Math.PI * 0.5 },
        ];

        const buckets = [[], [], [], []];
        const placed = new Set();

        for (let i = 0; i < idx.allNodes.length; i++) {
          const n = idx.allNodes[i];
          if ((n.isRoot || n.isWorkspace) && (!st.ecosystem || st.ecosystem === "all" || n.ecosystem === st.ecosystem)) {
            buckets[0].push(n);
            placed.add(n.purl);
          }
        }
        for (let i = 0; i < filteredExt.length; i++) {
          const n = filteredExt[i];
          if (placed.has(n.purl)) continue;
          const isVulnOrDup =
            (Array.isArray(n.advisoryIds) && n.advisoryIds.length > 0) || idx.dupPurls.has(n.purl);
          if (idx.directPurls.has(n.purl)) {
            buckets[1].push(n);
          } else if ((n.inDegree || 0) >= 2 && !isVulnOrDup) {
            buckets[2].push(n);
          } else if (isVulnOrDup || (n.outDegree || 0) === 0) {
            buckets[3].push(n);
          } else {
            buckets[2].push(n);
          }
          placed.add(n.purl);
        }

        const hiveAxes = axisDefs.map((ax) => ({
          id: ax.id,
          label: ax.label,
          angle: ax.angle,
          x0: cx + Math.cos(ax.angle) * innerR,
          y0: cy + Math.sin(ax.angle) * innerR,
          x1: cx + Math.cos(ax.angle) * outerR,
          y1: cy + Math.sin(ax.angle) * outerR,
        }));

        const hiveNodes = [];
        const hiveByPurl = new Map();
        for (let a = 0; a < 4; a++) {
          const list = buckets[a]
            .slice()
            .sort((x, y) => computeRiskScore(y, data) - computeRiskScore(x, data) || (y.exclusiveSubtreeNodes || 0) - (x.exclusiveSubtreeNodes || 0) || cmpText(x.name, y.name))
            .slice(0, 22);
          const ax = hiveAxes[a];
          for (let i = 0; i < list.length; i++) {
            const t = list.length === 1 ? 0.5 : i / (list.length - 1);
            const r = innerR + 10 + t * Math.max(12, outerR - innerR - 14);
            const x = cx + Math.cos(ax.angle) * r;
            const y = cy + Math.sin(ax.angle) * r;
            const hn = {
              type: "package",
              mode: "hive",
              axis: a,
              purl: list[i].purl,
              node: list[i],
              x,
              y,
              r: (list[i].advisoryIds && list[i].advisoryIds.length > 0) ? 5 : 3.6,
            };
            hiveNodes.push(hn);
            hiveByPurl.set(hn.purl, hn);
          }
        }

        const allowedScopes = normalizeScopesFilter(st.scopes);
        const hiveEdges = [];
        for (let i = 0; i < idx.edges.length; i++) {
          const e = idx.edges[i];
          if (!allowedScopes.has(e.scope)) continue;
          const a = hiveByPurl.get(e.source);
          const b = hiveByPurl.get(e.target);
          if (!a || !b || a.axis === b.axis) continue;
          hiveEdges.push({
            source: e.source,
            target: e.target,
            scope: e.scope,
            a,
            b,
            isVuln:
              (Array.isArray(b.node.advisoryIds) && b.node.advisoryIds.length > 0) ||
              (Array.isArray(a.node.advisoryIds) && a.node.advisoryIds.length > 0),
          });
        }

        return { w, h, mode, measure, payload: data, cx, cy, basins: [], aquifer: [], hiveAxes, hiveNodes, hiveEdges, hiveByPurl };
      },

      paintBase(ctx, layout, rawPal) {
        const pal = normPal(rawPal);
        if (!layout) return;
        if (layout.mode === "watershed") {
          if (!layout.basins || layout.basins.length === 0) {
            paintEmptyNotice(ctx, layout.w, layout.h, pal);
            return;
          }
          ctx.save();
          ctx.fillStyle = pal.surface;
          ctx.fillRect(0, 0, layout.w, layout.h);

          drawClippedText(
            VC,
            ctx,
            "CHOKEPOINT DIRECT DEPENDENCIES -> EXCLUSIVE TRANSITIVE BASINS",
            12,
            8,
            layout.w - 24,
            `${pal.weightBold} 10px ${pal.fontSans}`,
            pal.textMuted
          );

          for (let i = 0; i < layout.basins.length; i++) {
            const b = layout.basins[i];
            const col = resolveDepNodeColor(b.node, "ecosystem", pal.isDark, layout.payload);
            const hasCve = Array.isArray(b.node.advisoryIds) && b.node.advisoryIds.length > 0;
            const streamCol = hasCve ? pal.statusError : col;

            // Source ridge pill on left
            VC.drawCrispRect(ctx, 12, b.cy - 10, b.leftColW, 20, {
              fillStyle: pal.surfaceRaised,
              strokeStyle: hasCve ? pal.statusError : pal.border,
              lineWidth: 1,
            });
            ctx.fillStyle = col;
            ctx.fillRect(13, b.cy - 9, 3, 18);
            drawClippedText(
              VC,
              ctx,
              `${b.node.name}@${formatDepVersion(b.node.version)}`,
              20,
              b.cy,
              b.leftColW - 12,
              `${pal.weightMedium} 10.5px ${pal.fontSans}`,
              pal.text,
              "left",
              "middle"
            );

            // Flowing hydrological channel polygon
            const half0 = b.channelH * 0.5;
            const half1 = Math.max(3, half0 * 0.55);
            const midX = (b.streamX0 + b.streamX1) * 0.5;
            ctx.save();
            ctx.fillStyle = VC.hexWithAlpha(streamCol, pal.isDark ? 0.34 : 0.24);
            ctx.strokeStyle = VC.hexWithAlpha(streamCol, pal.isDark ? 0.8 : 0.65);
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(b.streamX0, b.cy - half0);
            ctx.bezierCurveTo(midX, b.cy - half0, midX, b.cy - half1, b.streamX1, b.cy - half1);
            ctx.lineTo(b.streamX1, b.cy + half1);
            ctx.bezierCurveTo(midX, b.cy + half1, midX, b.cy + half0, b.streamX0, b.cy + half0);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.restore();

            if (isDevOnlyNode(b.node)) {
              paintDevHatch(ctx, b.streamX0, b.cy - half0, b.streamX1 - b.streamX0, b.channelH, pal);
            }

            // Tributary markers inside channel
            for (let t = 0; t < b.tribs.length; t++) {
              const tn = b.tribs[t];
              const tx = b.streamX0 + 18 + (t / Math.max(1, b.tribs.length)) * (b.streamX1 - b.streamX0 - 36);
              const tCve = Array.isArray(tn.advisoryIds) && tn.advisoryIds.length > 0;
              ctx.fillStyle = tCve ? pal.statusError : isCoolOffHit(tn, layout.payload) ? pal.statusWarn : pal.textMeta;
              ctx.beginPath();
              ctx.arc(tx, b.cy, tCve ? 3.5 : 2.3, 0, Math.PI * 2);
              ctx.fill();
            }

            // Outflow readout
            const outLabel =
              layout.measure === "activeBytes"
                ? fmtBytes(b.value)
                : `-${b.value} pkg${b.value === 1 ? "" : "s"}`;
            drawClippedText(
              VC,
              ctx,
              outLabel,
              b.streamX1 + 8,
              b.cy,
              84,
              `${pal.weightBold} 10.5px ${pal.fontSans}`,
              hasCve ? pal.statusError : pal.textMeta,
              "left",
              "middle"
            );
          }

          // Shared aquifer bar
          if (layout.aquifer && layout.aquifer.length > 0) {
            ctx.strokeStyle = pal.border;
            ctx.beginPath();
            ctx.moveTo(12, layout.aqY);
            ctx.lineTo(layout.w - 12, layout.aqY);
            ctx.stroke();
            drawClippedText(
              VC,
              ctx,
              "SHARED AQUIFER (MULTI-PARENT HUBS — NOT DRAINED BY SINGLE DIRECT REMOVAL)",
              14,
              layout.aqY + 2,
              layout.w - 28,
              `${pal.weightBold} 9px ${pal.fontSans}`,
              pal.textMuted
            );
            for (let i = 0; i < layout.aquifer.length; i++) {
              const aq = layout.aquifer[i];
              VC.drawCrispRect(ctx, aq.x, aq.y, aq.w, aq.h, {
                fillStyle: pal.surfaceRaised,
                strokeStyle: pal.border,
                lineWidth: 1,
              });
              drawClippedText(
                VC,
                ctx,
                `${aq.node.name} ×${aq.node.inDegree}`,
                aq.x + 6,
                aq.y + aq.h * 0.5,
                aq.w - 12,
                `${pal.weightMedium} 10px ${pal.fontSans}`,
                pal.text,
                "left",
                "middle"
              );
            }
          }
          ctx.restore();
          return;
        }

        // Hive mode paintBase
        if (!layout.hiveNodes || layout.hiveNodes.length === 0) {
          paintEmptyNotice(ctx, layout.w, layout.h, pal);
          return;
        }
        ctx.save();
        ctx.fillStyle = pal.surface;
        ctx.fillRect(0, 0, layout.w, layout.h);

        // Inter-axis curved ribbons
        const mode = pal.isDark ? "dark" : "light";
        for (let i = 0; i < layout.hiveEdges.length; i++) {
          const ed = layout.hiveEdges[i];
          const col = ed.isVuln ? pal.statusError : SCOPE_COLORS[mode][ed.scope] || pal.borderStrong;
          ctx.save();
          ctx.strokeStyle = VC.hexWithAlpha(col, ed.isVuln ? 0.58 : 0.24);
          ctx.lineWidth = ed.isVuln ? 1.6 : 1;
          ctx.beginPath();
          ctx.moveTo(ed.a.x, ed.a.y);
          ctx.quadraticCurveTo(layout.cx, layout.cy, ed.b.x, ed.b.y);
          ctx.stroke();
          ctx.restore();
        }

        // 4 Radial Axes
        for (let i = 0; i < layout.hiveAxes.length; i++) {
          const ax = layout.hiveAxes[i];
          ctx.strokeStyle = pal.borderStrong;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(ax.x0, ax.y0);
          ctx.lineTo(ax.x1, ax.y1);
          ctx.stroke();

          const lx = ax.x1 + Math.cos(ax.angle) * 10;
          const ly = ax.y1 + Math.sin(ax.angle) * 10;
          const align = ax.id === 0 ? "right" : ax.id === 2 ? "left" : "center";
          const baseline = ax.id === 1 ? "bottom" : ax.id === 3 ? "top" : "middle";
          const maxW =
            align === "left"
              ? Math.max(40, layout.w - lx - 6)
              : align === "right"
                ? Math.max(40, lx - 6)
                : Math.min(180, layout.w - 16);
          drawClippedText(
            VC,
            ctx,
            ax.label.toUpperCase(),
            lx,
            ly,
            maxW,
            `${pal.weightBold} 10px ${pal.fontSans}`,
            pal.textMeta,
            align,
            baseline
          );
        }

        // Axis nodes
        for (let i = 0; i < layout.hiveNodes.length; i++) {
          const hn = layout.hiveNodes[i];
          const hasCve = Array.isArray(hn.node.advisoryIds) && hn.node.advisoryIds.length > 0;
          const col = hasCve
            ? pal.statusError
            : resolveDepNodeColor(hn.node, "ecosystem", pal.isDark, layout.payload);
          ctx.fillStyle = col;
          ctx.strokeStyle = pal.surface;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(hn.x, hn.y, hn.r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      },

      paintOverlay(ctx, layout, hoverState, rawPal) {
        if (!layout || !hoverState) return;
        const pal = normPal(rawPal);
        const activePurl =
          hoverState.purl || (hoverState.hit && hoverState.hit.purl) || hoverState.selectedPurl;
        if (!activePurl) return;

        ctx.save();
        if (layout.mode === "watershed") {
          for (let i = 0; i < layout.basins.length; i++) {
            const b = layout.basins[i];
            if (b.purl === activePurl) {
              VC.drawCrispRect(ctx, 11, b.cy - 11, b.leftColW + 2, 22, {
                strokeStyle: pal.accent,
                lineWidth: 2,
              });
              break;
            }
          }
          for (let i = 0; i < layout.aquifer.length; i++) {
            const aq = layout.aquifer[i];
            if (aq.purl === activePurl) {
              VC.drawCrispRect(ctx, aq.x - 1, aq.y - 1, aq.w + 2, aq.h + 2, {
                strokeStyle: pal.accent,
                lineWidth: 2,
              });
              break;
            }
          }
        } else {
          for (let i = 0; i < layout.hiveEdges.length; i++) {
            const ed = layout.hiveEdges[i];
            if (ed.source !== activePurl && ed.target !== activePurl) continue;
            ctx.strokeStyle = ed.isVuln ? pal.statusError : pal.accent;
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.moveTo(ed.a.x, ed.a.y);
            ctx.quadraticCurveTo(layout.cx, layout.cy, ed.b.x, ed.b.y);
            ctx.stroke();
          }
          const hn = layout.hiveByPurl && layout.hiveByPurl.get(activePurl);
          if (hn) {
            ctx.strokeStyle = pal.accent;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(hn.x, hn.y, hn.r + 3, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
        ctx.restore();
      },

      hitTest(layout, x, y) {
        if (!layout) return null;
        if (layout.mode === "watershed") {
          for (let i = 0; i < layout.basins.length; i++) {
            const b = layout.basins[i];
            if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b;
          }
          for (let i = 0; i < layout.aquifer.length; i++) {
            const aq = layout.aquifer[i];
            if (x >= aq.x && x <= aq.x + aq.w && y >= aq.y && y <= aq.y + aq.h) return aq;
          }
          return null;
        }
        let best = null;
        let bestD = 12;
        for (let i = 0; i < layout.hiveNodes.length; i++) {
          const hn = layout.hiveNodes[i];
          const d = Math.hypot(x - hn.x, y - hn.y);
          if (d < bestD) {
            bestD = d;
            best = hn;
          }
        }
        return best;
      },

      onClick(_layout, hit) {
        if (!hit) return null;
        return { action: "select", purl: hit.purl, node: hit.node, mode: hit.mode };
      },
    };
  }

  // ── Plate 5: Direct-Dep x Shared-Hub Coupling Matrix (`deps_matrix`) ─────

  function makeDepsMatrixPlate(VC) {
    if (!VC) throw new Error("makeDepsMatrixPlate requires VizCanvas");

    return {
      id: "deps_matrix",
      title: "Direct × Shared-Hub Coupling Matrix",
      category: "supply-chain",
      maturity: "core",
      badge: "Coupling",
      description:
        "Exposes hidden transitive coupling between direct dependencies and shared hubs or multi-version splits with log-intensity OKLCH cells.",

      layoutKey(data, state, dims) {
        const st = state || {};
        return JSON.stringify([
          objId(data),
          Math.round(dims.w),
          Math.round(dims.h),
          st.metric || "reach",
          st.ecosystem || "all",
          Array.from(normalizeScopesFilter(st.scopes)).sort().join(","),
        ]);
      },

      computeLayout(data, state, dims) {
        const w = Math.max(1, fin(dims && dims.w, 640));
        const h = Math.max(1, fin(dims && dims.h, 390));
        const st = state && typeof state === "object" ? state : {};
        const metric = st.metric || "reach";
        const idx = buildGraphIndex(data);
        const filteredExt = idx.externalNodes.filter((n) => nodeMatchesFilters(n, st));

        if (filteredExt.length === 0) {
          return { w, h, metric, payload: data, rows: [], cols: [], cells: [], splitBrackets: [], gridX: 0, gridY: 0, cellW: 0, cellH: 0 };
        }

        const directList = filteredExt
          .filter((n) => idx.directPurls.has(n.purl))
          .sort((a, b) => (b.exclusiveSubtreeNodes || 0) - (a.exclusiveSubtreeNodes || 0) || cmpText(a.name, b.name))
          .slice(0, 20);
        const rowNodes = directList.length > 0 ? directList : filteredExt.slice(0, 16);

        // Columns: shared hubs (inDegree >= 2) + duplicate-version siblings grouped adjacently
        const colCandidates = filteredExt.filter(
          (n) => (n.inDegree || 0) >= 2 || idx.dupPurls.has(n.purl)
        );
        const baseCols = colCandidates.length > 0 ? colCandidates : filteredExt;
        const colNodes = baseCols
          .slice()
          .sort((a, b) => {
            const da = idx.dupPurls.has(a.purl) ? 1 : 0;
            const db = idx.dupPurls.has(b.purl) ? 1 : 0;
            if (db !== da) return db - da;
            if (da === 1) {
              const nc = cmpText(a.name, b.name);
              if (nc !== 0) return nc;
              return cmpText(a.version, b.version);
            }
            const sc = SEVERITY_RANK[maxNodeSeverity(b, data)] - SEVERITY_RANK[maxNodeSeverity(a, data)];
            if (sc !== 0) return sc;
            return (b.inDegree || 0) - (a.inDegree || 0) || cmpText(a.name, b.name);
          })
          .slice(0, 22);

        const colSet = new Set(colNodes.map((n) => n.purl));

        const allowedScopes = normalizeScopesFilter(st.scopes);

        // BFS from each row direct dep to measure transitive hop distance & path multiplicity to each hub col
        const pairStats = new Map();
        let maxIntensity = 1;
        for (let r = 0; r < rowNodes.length; r++) {
          const start = rowNodes[r].purl;
          const dist = new Map([[start, 0]]);
          const ways = new Map([[start, 1]]);
          const q = [start];
          while (q.length > 0) {
            const u = q.shift();
            const d = dist.get(u);
            const wU = ways.get(u) || 1;
            const out = idx.adjOut.get(u) || [];
            for (let k = 0; k < out.length; k++) {
              const edge = out[k];
              if (!allowedScopes.has(edge.scope)) continue;
              const v = edge.target;
              if (!dist.has(v)) {
                dist.set(v, d + 1);
                ways.set(v, Math.min(99, wU));
                q.push(v);
              } else if (dist.get(v) === d + 1) {
                ways.set(v, Math.min(99, (ways.get(v) || 0) + wU));
              }
            }
          }
          for (const targetPurl of colSet) {
            if (!dist.has(targetPurl)) continue;
            const hops = dist.get(targetPurl);
            const pathCount = ways.get(targetPurl) || 1;
            const intensity = metric === "hops" ? Math.max(1, 7 - hops) : pathCount + (hops === 0 ? 2 : 0);
            if (intensity > maxIntensity) maxIntensity = intensity;
            pairStats.set(`${start}|${targetPurl}`, { hops, pathCount, intensity });
          }
        }

        const labelW = clamp(w * 0.24, 110, 168);
        const headerH = 88;
        const padR = 42;
        const padB = 16;
        const gridX = labelW;
        const gridY = headerH;
        const availW = Math.max(40, w - gridX - padR);
        const availH = Math.max(40, h - gridY - padB);
        const cellW = clamp(availW / Math.max(1, colNodes.length), 12, 34);
        const cellH = clamp(availH / Math.max(1, rowNodes.length), 12, 24);

        const rows = rowNodes.map((n, r) => ({
          type: "package",
          role: "row",
          index: r,
          purl: n.purl,
          node: n,
          x: 8,
          y: gridY + r * cellH,
          w: gridX - 12,
          h: cellH,
        }));

        const cols = colNodes.map((n, c) => ({
          type: "package",
          role: "col",
          index: c,
          purl: n.purl,
          node: n,
          isDup: idx.dupPurls.has(n.purl),
          hasCve: Array.isArray(n.advisoryIds) && n.advisoryIds.length > 0,
          x: gridX + c * cellW,
          y: 18,
          w: cellW,
          h: headerH - 20,
        }));

        // Multi-version split brackets across contiguous identical (eco, name) columns
        const splitBrackets = [];
        let cStart = 0;
        while (cStart < cols.length) {
          let cEnd = cStart;
          while (
            cEnd + 1 < cols.length &&
            cols[cEnd + 1].node.ecosystem === cols[cStart].node.ecosystem &&
            cols[cEnd + 1].node.name === cols[cStart].node.name
          ) {
            cEnd += 1;
          }
          if (cEnd > cStart) {
            splitBrackets.push({
              name: cols[cStart].node.name,
              count: cEnd - cStart + 1,
              x0: cols[cStart].x + 1,
              x1: cols[cEnd].x + cols[cEnd].w - 1,
              y: 14,
            });
          }
          cStart = cEnd + 1;
        }

        const cells = [];
        for (let r = 0; r < rows.length; r++) {
          for (let c = 0; c < cols.length; c++) {
            const key = `${rows[r].purl}|${cols[c].purl}`;
            const stPair = pairStats.get(key);
            if (!stPair) continue;
            cells.push({
              type: "cell",
              row: r,
              col: c,
              directPurl: rows[r].purl,
              hubPurl: cols[c].purl,
              purl: cols[c].purl,
              directNode: rows[r].node,
              node: cols[c].node,
              hops: stPair.hops,
              pathCount: stPair.pathCount,
              intensity: stPair.intensity,
              normLog: Math.log1p(stPair.intensity) / Math.log1p(maxIntensity),
              isVuln: cols[c].hasCve,
              x: gridX + c * cellW,
              y: gridY + r * cellH,
              w: cellW,
              h: cellH,
            });
          }
        }

        return { w, h, metric, payload: data, rows, cols, cells, splitBrackets, gridX, gridY, cellW, cellH };
      },

      paintBase(ctx, layout, rawPal) {
        const pal = normPal(rawPal);
        if (!layout || !layout.rows || layout.rows.length === 0 || layout.cols.length === 0) {
          paintEmptyNotice(ctx, layout ? layout.w : 640, layout ? layout.h : 390, pal);
          return;
        }
        ctx.save();
        ctx.fillStyle = pal.surface;
        ctx.fillRect(0, 0, layout.w, layout.h);

        const gridW = layout.cols.length * layout.cellW;
        const gridH = layout.rows.length * layout.cellH;

        // Subtle grid background & lines
        ctx.fillStyle = pal.surfaceRaised;
        ctx.fillRect(layout.gridX, layout.gridY, gridW, gridH);
        ctx.strokeStyle = pal.borderSubtle;
        ctx.lineWidth = 0.75;
        for (let r = 0; r <= layout.rows.length; r++) {
          const y = layout.gridY + r * layout.cellH;
          ctx.beginPath();
          ctx.moveTo(layout.gridX, y);
          ctx.lineTo(layout.gridX + gridW, y);
          ctx.stroke();
        }
        for (let c = 0; c <= layout.cols.length; c++) {
          const x = layout.gridX + c * layout.cellW;
          ctx.beginPath();
          ctx.moveTo(x, layout.gridY);
          ctx.lineTo(x, layout.gridY + gridH);
          ctx.stroke();
        }

        // Multi-version split brackets (suppress overlapping labels; compact ×N when narrow)
        const brFont = `${pal.weightBold} 9px ${pal.fontSans}`;
        ctx.font = brFont;
        let lastBrLabelRight = -Infinity;
        for (let i = 0; i < layout.splitBrackets.length; i++) {
          const br = layout.splitBrackets[i];
          ctx.strokeStyle = pal.statusWarn;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(br.x0, br.y + 4);
          ctx.lineTo(br.x0, br.y);
          ctx.lineTo(br.x1, br.y);
          ctx.lineTo(br.x1, br.y + 4);
          ctx.stroke();
          const brW = Math.max(12, br.x1 - br.x0);
          const centerX = (br.x0 + br.x1) * 0.5;
          const labelText = brW >= 62 ? `${br.name} ×${br.count}` : `×${br.count}`;
          const maxLabelW = brW >= 62 ? brW - 2 : Math.max(16, brW);
          const measuredW = Math.min(maxLabelW, ctx.measureText(labelText).width);
          const labelLeft = centerX - measuredW * 0.5;
          const labelRight = centerX + measuredW * 0.5;
          if (labelLeft >= lastBrLabelRight + 4 && labelRight <= layout.w - 4) {
            drawClippedText(
              VC,
              ctx,
              labelText,
              centerX,
              2,
              maxLabelW,
              brFont,
              pal.statusWarn,
              "center",
              "top"
            );
            lastBrLabelRight = labelRight;
          }
        }

        // Column headers (angled cleanly via translate/rotate or compact vertical text)
        for (let c = 0; c < layout.cols.length; c++) {
          const col = layout.cols[c];
          const lbl = col.isDup
            ? `${col.node.name}@${formatDepVersion(col.node.version)}`
            : col.node.name;
          ctx.save();
          ctx.translate(col.x + col.w * 0.5, layout.gridY - 5);
          if (typeof ctx.rotate === "function") ctx.rotate(-Math.PI * 0.32);
          ctx.font = `${col.hasCve ? pal.weightBold : pal.weightMedium} 9.5px ${pal.fontSans}`;
          ctx.fillStyle = col.hasCve ? pal.statusError : col.isDup ? pal.statusWarn : pal.textMeta;
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(VC.truncateLabel(ctx, lbl, 72), 0, 0);
          ctx.restore();
        }

        // Row labels
        for (let r = 0; r < layout.rows.length; r++) {
          const row = layout.rows[r];
          drawClippedText(
            VC,
            ctx,
            row.node.name,
            row.x + row.w - 4,
            row.y + row.h * 0.5,
            row.w - 6,
            `${pal.weightMedium} 10px ${pal.fontSans}`,
            pal.text,
            "right",
            "middle"
          );
        }

        // Log-intensity OKLCH cells
        for (let i = 0; i < layout.cells.length; i++) {
          const cell = layout.cells[i];
          const t = clamp(cell.normLog, 0.15, 1);
          const hue = cell.isVuln ? 27.2 : 246.71;
          const L = pal.isDark ? 0.36 + 0.38 * t : 0.88 - 0.36 * t;
          const C = cell.isVuln ? 0.08 + 0.12 * t : 0.04 + 0.11 * t;
          const fillHex = VC.oklchToHex(L, C, hue);
          VC.drawCrispRect(ctx, cell.x + 1, cell.y + 1, cell.w - 2, cell.h - 2, {
            fillStyle: fillHex,
            strokeStyle: cell.isVuln ? pal.statusError : undefined,
            lineWidth: cell.isVuln ? 1.2 : 0,
          });
          if (cell.w >= 18 && cell.h >= 15) {
            const ink = VC.pickReadableInk(fillHex, "#121212", "#f5f7fa");
            drawClippedText(
              VC,
              ctx,
              cell.hops === 0 ? "●" : String(cell.hops),
              cell.x + cell.w * 0.5,
              cell.y + cell.h * 0.5,
              cell.w - 3,
              `${pal.weightBold} 9px ${pal.fontSans}`,
              ink,
              "center",
              "middle"
            );
          }
        }
        ctx.restore();
      },

      paintOverlay(ctx, layout, hoverState, rawPal) {
        if (!layout || !hoverState) return;
        const pal = normPal(rawPal);
        const hit = hoverState.hit;
        if (!hit) return;

        const gridW = layout.cols.length * layout.cellW;
        const gridH = layout.rows.length * layout.cellH;

        function highlightRowBand(rowObj) {
          if (!rowObj) return;
          ctx.fillStyle = VC.hexWithAlpha(pal.accent, pal.isDark ? 0.16 : 0.11);
          ctx.fillRect(rowObj.x, rowObj.y, layout.gridX - rowObj.x + gridW, rowObj.h);
          ctx.fillStyle = pal.accent;
          ctx.fillRect(rowObj.x, rowObj.y, 2.5, rowObj.h);
          drawClippedText(
            VC,
            ctx,
            rowObj.node.name,
            rowObj.x + rowObj.w - 4,
            rowObj.y + rowObj.h * 0.5,
            rowObj.w - 6,
            `${pal.weightBold} 10px ${pal.fontSans}`,
            pal.accent,
            "right",
            "middle"
          );
        }

        function highlightColBand(colObj) {
          if (!colObj) return;
          const colTone = colObj.hasCve ? pal.statusError : pal.accent;
          ctx.fillStyle = VC.hexWithAlpha(colTone, pal.isDark ? 0.16 : 0.11);
          ctx.fillRect(colObj.x, colObj.y, colObj.w, layout.gridY - colObj.y + gridH);
          ctx.fillStyle = colTone;
          ctx.fillRect(colObj.x, layout.gridY - 2, colObj.w, 2);
          const lbl = colObj.isDup
            ? `${colObj.node.name}@${formatDepVersion(colObj.node.version)}`
            : colObj.node.name;
          ctx.save();
          ctx.translate(colObj.x + colObj.w * 0.5, layout.gridY - 5);
          if (typeof ctx.rotate === "function") ctx.rotate(-Math.PI * 0.32);
          ctx.font = `${pal.weightBold} 9.5px ${pal.fontSans}`;
          ctx.fillStyle = colTone;
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(VC.truncateLabel(ctx, lbl, 72), 0, 0);
          ctx.restore();
        }

        ctx.save();
        if (hit.type === "cell") {
          const rowObj = layout.rows[hit.row];
          const colObj = layout.cols[hit.col];
          highlightRowBand(rowObj);
          highlightColBand(colObj);
          VC.drawCrispRect(ctx, hit.x, hit.y, hit.w, hit.h, {
            strokeStyle: hit.isVuln ? pal.statusError : pal.accent,
            lineWidth: 2,
          });
          const label = `${hit.directNode.name} -> ${hit.node.name}@${formatDepVersion(hit.node.version)} · ${hit.hops} hop${hit.hops === 1 ? "" : "s"}`;
          const pillW = Math.min(layout.w - 20, Math.max(150, label.length * 6.2 + 16));
          VC.drawPill(ctx, layout.w - pillW - 10, layout.h - 24, pillW, 19, {
            radius: 3,
            fillStyle: pal.surfaceRaised,
            strokeStyle: hit.isVuln ? pal.statusError : pal.accent,
            lineWidth: 1,
            label,
            font: `${pal.weightMedium} 9.5px ${pal.fontSans}`,
            textColor: hit.isVuln ? pal.statusError : pal.text,
          });
        } else if (hit.role === "row") {
          highlightRowBand(hit);
        } else if (hit.role === "col") {
          highlightColBand(hit);
        }
        ctx.restore();
      },

      hitTest(layout, x, y) {
        if (!layout) return null;
        for (let i = 0; i < layout.cells.length; i++) {
          const c = layout.cells[i];
          if (x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) return c;
        }
        for (let i = 0; i < layout.rows.length; i++) {
          const r = layout.rows[i];
          if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r;
        }
        for (let i = 0; i < layout.cols.length; i++) {
          const col = layout.cols[i];
          if (x >= col.x && x <= col.x + col.w && y >= col.y && y <= col.y + col.h) return col;
        }
        return null;
      },

      onClick(_layout, hit) {
        if (!hit) return null;
        return { action: "select", purl: hit.purl, node: hit.node, hitType: hit.type };
      },
    };
  }

  // ── Plate 6: 2D Supply-Chain Risk Contour Terrain (`deps_terrain`) ───────

  function makeDepsTerrainPlate(VC) {
    if (!VC) throw new Error("makeDepsTerrainPlate requires VizCanvas");

    return {
      id: "deps_terrain",
      title: "Supply-Chain Risk Contour Terrain",
      category: "supply-chain",
      maturity: "core",
      badge: "KDE Terrain",
      description:
        "2D KDE risk contour terrain plotting fan-in or depth against risk score, exclusive bytes, or release age.",

      layoutKey(data, state, dims) {
        const st = state || {};
        return JSON.stringify([
          objId(data),
          Math.round(dims.w),
          Math.round(dims.h),
          st.xAxis || "fanIn",
          st.yAxis || "riskScore",
          st.colorAxis || "risk",
          st.ecosystem || "all",
          Array.from(normalizeScopesFilter(st.scopes)).sort().join(","),
        ]);
      },

      computeLayout(data, state, dims) {
        const w = Math.max(1, fin(dims && dims.w, 640));
        const h = Math.max(1, fin(dims && dims.h, 390));
        const st = state && typeof state === "object" ? state : {};
        const xAxis = st.xAxis === "depth" ? "depth" : "fanIn";
        const yAxis =
          st.yAxis === "exclusiveBytes" || st.yAxis === "releaseAge" ? st.yAxis : "riskScore";
        const colorAxis = st.colorAxis || "risk";
        const idx = buildGraphIndex(data);
        const filtered = idx.externalNodes.filter((n) => nodeMatchesFilters(n, st));

        const padL = 56;
        const padR = 20;
        const padT = 24;
        const padB = 38;
        const plotW = Math.max(40, w - padL - padR);
        const plotH = Math.max(40, h - padT - padB);

        if (filtered.length === 0) {
          return {
            w,
            h,
            xAxis,
            yAxis,
            colorAxis,
            payload: data,
            padL,
            padT,
            plotW,
            plotH,
            minX: 0,
            maxX: 1,
            minY: 0,
            maxY: 100,
            gridCols: 0,
            gridRows: 0,
            grid: [],
            points: [],
          };
        }

        const rawX = filtered.map((n) =>
          xAxis === "depth" ? Math.max(0, Number(n.depth) || 0) : Math.log1p(Math.max(0, Number(n.inDegree) || 0))
        );
        const rawY = filtered.map((n) => {
          if (yAxis === "exclusiveBytes") {
            return Math.log1p(Math.max(0, Number(n.exclusiveSubtreeBytes) || effectiveActiveBytes(n) || 0));
          }
          if (yAxis === "releaseAge") {
            const rawAge =
              typeof n.releaseAgeDays === "number" && Number.isFinite(n.releaseAgeDays)
                ? n.releaseAgeDays
                : 365;
            const age = Math.max(0, rawAge);
            // Higher Y = fresher / closer to cool-off window
            return Math.max(0, 1 - Math.log1p(age) / Math.log1p(1500));
          }
          return computeRiskScore(n, data);
        });

        let minX = Infinity;
        let maxX = -Infinity;
        for (let i = 0; i < rawX.length; i++) {
          const vx = rawX[i];
          if (!Number.isFinite(vx)) continue;
          if (vx < minX) minX = vx;
          if (vx > maxX) maxX = vx;
        }
        if (!Number.isFinite(minX)) minX = 0;
        if (!Number.isFinite(maxX) || maxX <= minX) maxX = minX + 0.001;

        let minY = 0;
        let maxY = 100;
        if (yAxis !== "riskScore") {
          minY = Infinity;
          maxY = -Infinity;
          for (let i = 0; i < rawY.length; i++) {
            const vy = rawY[i];
            if (!Number.isFinite(vy)) continue;
            if (vy < minY) minY = vy;
            if (vy > maxY) maxY = vy;
          }
          if (!Number.isFinite(minY)) minY = 0;
          if (!Number.isFinite(maxY) || maxY <= minY) maxY = minY + 0.001;
        }

        const points = filtered.map((n, i) => {
          const nx = clamp((rawX[i] - minX) / (maxX - minX), 0.03, 0.97);
          const ny = clamp((rawY[i] - minY) / (maxY - minY), 0.04, 0.96);
          const risk = computeRiskScore(n, data);
          const hasCve = Array.isArray(n.advisoryIds) && n.advisoryIds.length > 0;
          const coolOff = isCoolOffHit(n, data);
          return {
            type: "package",
            purl: n.purl,
            node: n,
            nx,
            ny,
            x: padL + nx * plotW,
            y: padT + (1 - ny) * plotH,
            risk,
            hasCve,
            coolOff,
            r: hasCve ? 6 : coolOff ? 5 : clamp(3.5 + Math.log1p(n.exclusiveSubtreeNodes || 1) * 0.9, 3.5, 7),
          };
        });

        // 2D Gaussian KDE density grid
        const gridCols = 28;
        const gridRows = 18;
        const grid = new Array(gridCols * gridRows).fill(0);
        const sigma2 = 0.016;
        let maxDensity = 0.0001;
        for (let gy = 0; gy < gridRows; gy++) {
          const vY = 1 - (gy + 0.5) / gridRows;
          for (let gx = 0; gx < gridCols; gx++) {
            const vX = (gx + 0.5) / gridCols;
            let sum = 0;
            for (let p = 0; p < points.length; p++) {
              const pt = points[p];
              const dx = vX - pt.nx;
              const dy = vY - pt.ny;
              const d2 = dx * dx + dy * dy;
              if (d2 > 0.25) continue;
              const weight = 1 + pt.risk / 30 + (pt.hasCve ? 1.5 : 0);
              sum += weight * Math.exp(-d2 / (2 * sigma2));
            }
            grid[gy * gridCols + gx] = sum;
            if (sum > maxDensity) maxDensity = sum;
          }
        }
        for (let i = 0; i < grid.length; i++) grid[i] /= maxDensity;

        return {
          w,
          h,
          xAxis,
          yAxis,
          colorAxis,
          payload: data,
          padL,
          padT,
          plotW,
          plotH,
          minX,
          maxX,
          minY,
          maxY,
          gridCols,
          gridRows,
          grid,
          points,
        };
      },

      paintBase(ctx, layout, rawPal) {
        const pal = normPal(rawPal);
        if (!layout || !layout.points || layout.points.length === 0) {
          paintEmptyNotice(ctx, layout ? layout.w : 640, layout ? layout.h : 390, pal);
          return;
        }
        ctx.save();
        ctx.fillStyle = pal.surface;
        ctx.fillRect(0, 0, layout.w, layout.h);

        // KDE Elevation Contour Bands
        const cw = layout.plotW / layout.gridCols;
        const ch = layout.plotH / layout.gridRows;
        const levels = [0.18, 0.36, 0.54, 0.72, 0.88];
        for (let gy = 0; gy < layout.gridRows; gy++) {
          for (let gx = 0; gx < layout.gridCols; gx++) {
            const val = layout.grid[gy * layout.gridCols + gx];
            if (val < levels[0]) continue;
            let band = 0;
            for (let l = 0; l < levels.length; l++) {
              if (val >= levels[l]) band = l + 1;
            }
            const t = band / levels.length;
            const hue = 52 - 24 * t; // warm amber -> danger coral
            const L = pal.isDark ? 0.28 + 0.28 * t : 0.94 - 0.22 * t;
            const C = 0.04 + 0.11 * t;
            ctx.fillStyle = VC.hexWithAlpha(VC.oklchToHex(L, C, hue), pal.isDark ? 0.42 : 0.34);
            ctx.fillRect(layout.padL + gx * cw, layout.padT + gy * ch, cw + 0.5, ch + 0.5);
          }
        }

        // Contour isoline strokes between band steps
        ctx.strokeStyle = VC.hexWithAlpha(pal.statusWarn, pal.isDark ? 0.4 : 0.32);
        ctx.lineWidth = 0.8;
        for (let gy = 0; gy < layout.gridRows - 1; gy++) {
          for (let gx = 0; gx < layout.gridCols - 1; gx++) {
            const v00 = layout.grid[gy * layout.gridCols + gx];
            const v10 = layout.grid[gy * layout.gridCols + gx + 1];
            const v01 = layout.grid[(gy + 1) * layout.gridCols + gx];
            for (let l = 0; l < levels.length; l++) {
              const lv = levels[l];
              if ((v00 < lv) !== (v10 < lv)) {
                const x = layout.padL + (gx + 1) * cw;
                const y = layout.padT + gy * ch;
                ctx.beginPath();
                ctx.moveTo(x, y);
                ctx.lineTo(x, y + ch);
                ctx.stroke();
              }
              if ((v00 < lv) !== (v01 < lv)) {
                const x = layout.padL + gx * cw;
                const y = layout.padT + (gy + 1) * ch;
                ctx.beginPath();
                ctx.moveTo(x, y);
                ctx.lineTo(x + cw, y);
                ctx.stroke();
              }
            }
          }
        }

        // Subtle quadrant midpoint crosshairs & 4 corner guide labels (0.45 opacity)
        ctx.save();
        ctx.strokeStyle = pal.borderSubtle;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        const midX = layout.padL + layout.plotW * 0.5;
        const midY = layout.padT + layout.plotH * 0.5;
        ctx.beginPath();
        ctx.moveTo(midX, layout.padT);
        ctx.lineTo(midX, layout.padT + layout.plotH);
        ctx.moveTo(layout.padL, midY);
        ctx.lineTo(layout.padL + layout.plotW, midY);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.globalAlpha = 0.45;
        const quadFont = `${pal.weightBold} 9.5px ${pal.fontSans}`;
        const qMaxW = Math.max(40, layout.plotW * 0.44);
        drawClippedText(VC, ctx, "Watchlist", layout.padL + 8, layout.padT + 6, qMaxW, quadFont, pal.textMeta, "left", "top");
        drawClippedText(VC, ctx, "Critical Hotspots", layout.padL + layout.plotW - 8, layout.padT + 6, qMaxW, quadFont, pal.textMeta, "right", "top");
        drawClippedText(VC, ctx, "Quiet Bedrock", layout.padL + 8, layout.padT + layout.plotH - 6, qMaxW, quadFont, pal.textMeta, "left", "bottom");
        drawClippedText(VC, ctx, "Shared Hubs", layout.padL + layout.plotW - 8, layout.padT + layout.plotH - 6, qMaxW, quadFont, pal.textMeta, "right", "bottom");
        ctx.restore();

        // Plot frame, formatted X/Y axis ticks & titles
        VC.drawCrispRect(ctx, layout.padL, layout.padT, layout.plotW, layout.plotH, {
          strokeStyle: pal.borderStrong,
          lineWidth: 1,
        });

        function formatTerrainXTick(rawVal) {
          if (layout.xAxis === "depth") return String(Math.max(0, Math.round(rawVal)));
          return String(Math.max(0, Math.round(Math.expm1(Math.max(0, rawVal)))));
        }

        function formatTerrainYTick(rawVal) {
          if (layout.yAxis === "exclusiveBytes") {
            return fmtBytes(Math.max(0, Math.expm1(Math.max(0, rawVal))));
          }
          if (layout.yAxis === "releaseAge") {
            const age = Math.max(0, Math.expm1(clamp(1 - rawVal, 0, 1) * Math.log1p(1500)));
            return fmtAgeDays(age);
          }
          return String(Math.round(clamp(rawVal, 0, 100)));
        }

        const tickFont = `${pal.weightRegular} 9px ${pal.fontSans}`;
        const tickFracs = [0, 0.5, 1];
        const minXVal = fin(layout.minX, 0);
        const maxXVal = fin(layout.maxX, 1);
        const minYVal = fin(layout.minY, 0);
        const maxYVal = fin(layout.maxY, 100);
        for (let i = 0; i < tickFracs.length; i++) {
          const f = tickFracs[i];
          const tx = layout.padL + f * layout.plotW;
          const xLbl = formatTerrainXTick(minXVal + f * (maxXVal - minXVal));
          drawClippedText(
            VC,
            ctx,
            xLbl,
            tx,
            layout.padT + layout.plotH + 4,
            52,
            tickFont,
            pal.textMuted,
            f === 0 ? "left" : f === 1 ? "right" : "center",
            "top"
          );

          const ty = layout.padT + (1 - f) * layout.plotH;
          const yLbl = formatTerrainYTick(minYVal + f * (maxYVal - minYVal));
          drawClippedText(
            VC,
            ctx,
            yLbl,
            layout.padL - 6,
            ty,
            layout.padL - 10,
            tickFont,
            pal.textMuted,
            "right",
            "middle"
          );
        }

        const coolDays = getCoolOffDays(layout.payload);
        const xTitle = layout.xAxis === "depth" ? "TRANSITIVE DEPTH ->" : "FAN-IN (LOG SCALE) ->";
        const yTitle =
          layout.yAxis === "exclusiveBytes"
            ? "EXCLUSIVE BYTES"
            : layout.yAxis === "releaseAge"
              ? `RECENCY (<${coolDays}d TOP)`
              : "RISK SCORE (0-100)";
        drawClippedText(
          VC,
          ctx,
          xTitle,
          layout.padL + layout.plotW * 0.5,
          layout.h - 14,
          220,
          `${pal.weightBold} 9.5px ${pal.fontSans}`,
          pal.textMuted,
          "center",
          "top"
        );
        drawClippedText(
          VC,
          ctx,
          yTitle,
          layout.padL,
          7,
          220,
          `${pal.weightBold} 9.5px ${pal.fontSans}`,
          pal.textMuted
        );

        // Scatter markers
        const labeled = [];
        for (let i = 0; i < layout.points.length; i++) {
          const pt = layout.points[i];
          const col = resolveDepNodeColor(pt.node, layout.colorAxis, pal.isDark, layout.payload);
          ctx.save();
          ctx.fillStyle = col;
          ctx.strokeStyle = pal.surface;
          ctx.lineWidth = 1.2;
          if (pt.hasCve) {
            // Diamond marker for CVEs
            ctx.beginPath();
            ctx.moveTo(pt.x, pt.y - pt.r);
            ctx.lineTo(pt.x + pt.r, pt.y);
            ctx.lineTo(pt.x, pt.y + pt.r);
            ctx.lineTo(pt.x - pt.r, pt.y);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          } else if (pt.coolOff) {
            // Triangle marker for <14d cool-off
            ctx.beginPath();
            ctx.moveTo(pt.x, pt.y - pt.r);
            ctx.lineTo(pt.x + pt.r, pt.y + pt.r * 0.85);
            ctx.lineTo(pt.x - pt.r, pt.y + pt.r * 0.85);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          } else {
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
          ctx.restore();
          if (pt.hasCve || pt.coolOff || pt.risk >= 35) labeled.push(pt);
        }

        // Top risky callout labels (capped cleanly to avoid overlap & right-edge clipping)
        labeled.sort((a, b) => b.risk - a.risk);
        const maxLblW = 96;
        for (let i = 0; i < Math.min(6, labeled.length); i++) {
          const pt = labeled[i];
          const flipLeft = pt.x + pt.r + 4 + maxLblW > layout.w - 6;
          const lx = flipLeft ? pt.x - pt.r - 4 : pt.x + pt.r + 4;
          const availW = flipLeft
            ? Math.max(24, Math.min(maxLblW, lx - 6))
            : Math.max(24, Math.min(maxLblW, layout.w - 6 - lx));
          drawClippedText(
            VC,
            ctx,
            pt.node.name,
            lx,
            pt.y,
            availW,
            `${pal.weightMedium} 9.5px ${pal.fontSans}`,
            pt.hasCve ? pal.statusError : pal.text,
            flipLeft ? "right" : "left",
            "middle"
          );
        }
        ctx.restore();
      },

      paintOverlay(ctx, layout, hoverState, rawPal) {
        if (!layout || !hoverState) return;
        const pal = normPal(rawPal);
        const activePurl =
          hoverState.purl || (hoverState.hit && hoverState.hit.purl) || hoverState.selectedPurl;
        if (!activePurl) return;

        const pt = layout.points.find((p) => p.purl === activePurl);
        if (!pt) return;
        ctx.save();
        ctx.strokeStyle = VC.hexWithAlpha(pal.accent, 0.45);
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(layout.padL, pt.y);
        ctx.lineTo(pt.x, pt.y);
        ctx.lineTo(pt.x, layout.padT + layout.plotH);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.strokeStyle = pt.hasCve ? pal.statusError : pal.accent;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.r + 4, 0, Math.PI * 2);
        ctx.stroke();

        const tag = `${pt.node.name}@${formatDepVersion(pt.node.version)} · risk ${pt.risk} · age ${fmtAgeDays(pt.node.releaseAgeDays)}`;
        const pillW = Math.min(layout.w - 24, Math.max(150, tag.length * 6.1 + 16));
        const px = clamp(pt.x - pillW * 0.5, 10, layout.w - pillW - 10);
        const py = pt.y > layout.padT + 34 ? pt.y - pt.r - 26 : pt.y + pt.r + 8;
        VC.drawPill(ctx, px, py, pillW, 19, {
          radius: 3,
          fillStyle: pal.surfaceRaised,
          strokeStyle: pt.hasCve ? pal.statusError : pal.accent,
          lineWidth: 1,
          label: tag,
          font: `${pal.weightMedium} 9.5px ${pal.fontSans}`,
          textColor: pt.hasCve ? pal.statusError : pal.text,
        });
        ctx.restore();
      },

      hitTest(layout, x, y) {
        if (!layout || !layout.points) return null;
        let best = null;
        let bestD = 14;
        for (let i = 0; i < layout.points.length; i++) {
          const pt = layout.points[i];
          const d = Math.hypot(x - pt.x, y - pt.y);
          if (d < bestD) {
            bestD = d;
            best = pt;
          }
        }
        return best;
      },

      onClick(_layout, hit) {
        if (!hit) return null;
        return { action: "select", purl: hit.purl, node: hit.node, risk: hit.risk };
      },
    };
  }

  // ── Registry Integration ─────────────────────────────────────────────────

  function registerDepsPlates(registry, deps) {
    if (!registry || typeof registry.register !== "function") {
      throw new TypeError("registerDepsPlates requires a PlateRegistry instance");
    }
    const d = deps && typeof deps === "object" ? deps : {};
    const VC = d.VizCanvas || (typeof window !== "undefined" ? window.VizCanvas : null);
    if (!VC) {
      throw new Error("registerDepsPlates requires VizCanvas dependency");
    }
    const plates = [
      makeDepsFlowPlate(VC),
      makeDepsTreemapPlate(VC),
      makeDepsBowtiePlate(VC),
      makeDepsRadialPlate(VC),
      makeDepsWatershedPlate(VC),
      makeDepsMatrixPlate(VC),
      makeDepsTerrainPlate(VC),
    ];
    return plates.map((p) => registry.register(p, { replace: true }));
  }

  const VizzDepsPlates = Object.freeze({
    ECOSYSTEM_COLORS,
    SCOPE_COLORS,
    SEVERITY_COLORS,
    LICENSE_COLORS,
    AGE_RAMPS,
    AGE_BUCKETS,
    classifyReleaseAge,
    computeFlowDesiredHeight,
    formatDepVersion,
    classifyLicenseFamily,
    maxNodeSeverity,
    computeRiskScore,
    resolveDepNodeColor,
    squarify,
    paintDevHatch,
    registerDepsPlates,
    makeDepsFlowPlate,
    makeDepsTreemapPlate,
    makeDepsBowtiePlate,
    makeDepsRadialPlate,
    makeDepsWatershedPlate,
    makeDepsMatrixPlate,
    makeDepsTerrainPlate,
  });

  if (typeof module !== "undefined" && module.exports) module.exports = VizzDepsPlates;
  if (typeof window !== "undefined") window.VizzDepsPlates = VizzDepsPlates;
})();
