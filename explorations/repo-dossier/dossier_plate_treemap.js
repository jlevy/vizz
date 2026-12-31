// Dossier Squarified Canvas Treemap Plates — Band 1 MetaBrowser-Fidelity Overview & Full Drillable Treemap.
// Zero-dependency ES2020 UMD/CJS module (`window.VizzDossierPlateTreemap` / `module.exports`).
// Exports: SIZE_PRESETS, nodeWeight, squarify, findDirNode, makeCompactTreemapPlate, makeFullTreemapPlate.
(function () {
  "use strict";

  const HIT_BUCKET_PX = 16;

  const SIZE_PRESETS = Object.freeze({
    compact: Object.freeze({
      maxNestDepth: 2,
      outerFramePad: 1,
      outerHeaderH: 17,
      outerHeaderMinW: 120,
      outerHeaderMinH: 100,
      dirHeaderH: 15,
      dirHeaderMinW: 64,
      dirHeaderMinH: 28,
      dirPad: 2,
      frameNestMinW: 18,
      frameNestMinH: 14,
      minCellPx: 3,
      minInnerPx: 10,
      fileLabelMinW: 46,
      fileLabelMinH: 18,
      restLabelMinW: 48,
      restLabelMinH: 18,
      showValues: false,
      showDirHeaderValues: false,
      maxCells: 1200,
      padX: 4,
      labelMinPx: 9.5,
      labelMaxPx: 11.5,
      dirFontPx: 10,
      valueMinPx: 9,
      valueMaxPx: 10,
    }),
    full: Object.freeze({
      maxNestDepth: 3,
      outerFramePad: 1,
      outerHeaderH: 20,
      outerHeaderMinW: 100,
      outerHeaderMinH: 80,
      dirHeaderH: 18,
      dirHeaderMinW: 68,
      dirHeaderMinH: 34,
      dirPad: 3,
      frameNestMinW: 20,
      frameNestMinH: 16,
      minCellPx: 3,
      minInnerPx: 12,
      fileLabelMinW: 42,
      fileLabelMinH: 16,
      restLabelMinW: 46,
      restLabelMinH: 16,
      showValues: true,
      showDirHeaderValues: true,
      maxCells: 3000,
      padX: 5,
      labelMinPx: 9.5,
      labelMaxPx: 19,
      dirFontPx: 11,
      valueMinPx: 9,
      valueMaxPx: 13,
    }),
  });

  const _objIds = new WeakMap();
  const _synthTreeCache = new WeakMap();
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

  function compareText(a, b) {
    const x = String(a == null ? "" : a);
    const y = String(b == null ? "" : b);
    return x < y ? -1 : x > y ? 1 : 0;
  }

  function normMeasure(raw) {
    const s = String(raw || "bytes").toLowerCase();
    if (s === "files" || s === "count") return "files";
    if (s === "loc" || s === "lines") return "loc";
    return "bytes";
  }

  function resolveShowIgnored(state) {
    if (!state || typeof state !== "object") return true;
    if (state.showIgnored !== undefined) return !!state.showIgnored;
    if (state.includeIgnored !== undefined) return !!state.includeIgnored;
    return true;
  }

  function normPath(raw) {
    if (raw == null) return "";
    let s = String(raw).trim().replace(/\\/g, "/");
    while (s.startsWith("./")) s = s.slice(2);
    s = s.replace(/^\/+|\/+$/g, "");
    if (s === ".") return "";
    return s;
  }

  function normPal(pal) {
    const p = pal && typeof pal === "object" ? pal : {};
    const d = !!p.isDark;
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
      fontSans:
        p.fontSans ||
        "'Source Sans 3 Variable', 'Source Sans 3', -apple-system, BlinkMacSystemFont, sans-serif",
      fontMono: p.fontMono || "ui-monospace, SFMono-Regular, Menlo, Monaco, monospace",
      weightNormal: p.weightNormal || 400,
      weightMedium: p.weightMedium || 550,
      weightBold: p.weightBold || 700,
      weightProseNormal: p.weightProseNormal || 400,
      weightProseBold: p.weightProseBold || 610,
      weightMonoNormal: p.weightMonoNormal || 400,
      weightMonoBold: p.weightMonoBold || 580,
    };
  }

  function fmtBytes(n) {
    const v = Math.max(0, Number(n) || 0);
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

  function fmtFiles(n) {
    const v = Math.max(0, Math.round(Number(n) || 0));
    if (v === 1) return "1 file";
    if (v >= 10000) return `${Math.round(v / 1000)}k files`;
    if (v >= 1000) return `${(v / 1000).toFixed(1)}k files`;
    return `${v} files`;
  }

  function fmtLoc(n) {
    const v = Math.max(0, Math.round(Number(n) || 0));
    if (v >= 1000000) return `${(v / 1000000).toFixed(1)}M LOC`;
    if (v >= 10000) return `${Math.round(v / 1000)}k LOC`;
    if (v >= 1000) return `${(v / 1000).toFixed(1)}k LOC`;
    return `${v} LOC`;
  }

  function fmtMeasure(val, measure) {
    if (measure === "files") return fmtFiles(val);
    if (measure === "loc") return fmtLoc(val);
    return fmtBytes(val);
  }

  function fmtCount(n) {
    const v = Math.max(0, Math.round(Number(n) || 0));
    if (v >= 10000) return `${Math.round(v / 1000)}k`;
    if (v >= 1000) return `${(v / 1000).toFixed(1)}k`;
    return String(v);
  }

  function unwrapDossier(raw) {
    if (!raw || typeof raw !== "object") return {};
    if (raw.dossier && typeof raw.dossier === "object") return raw.dossier;
    return raw;
  }

  // ── Weight Extraction & Directory Tree Lookup ────────────────────────────

  function isContainerNode(node) {
    return (
      node.trackedBytes !== undefined ||
      node.trackedFiles !== undefined ||
      node.trackedLoc !== undefined ||
      Array.isArray(node.children) ||
      Array.isArray(node.topFiles) ||
      node.dirs !== undefined
    );
  }

  /**
   * Extract truthful positive weight for a dirTree node, direct file leaf, or rest bucket.
   * When `showIgnored` is false, gitignored nodes return 0 and containers use `tracked*` counts.
   * When `showIgnored` is true, containers use total `bytes`/`files`/`loc` (keeping 0 LOC on
   * ignored binary caches rather than fabricating synthetic line counts).
   */
  function nodeWeight(node, measure, showIgnored) {
    if (!node || typeof node !== "object") return 0;
    const m = normMeasure(measure);
    const incIgn = showIgnored !== false;
    if (!incIgn && node.gitignored) return 0;
    const container = isContainerNode(node);
    let raw = 0;
    if (m === "files") {
      if (!incIgn) {
        raw = node.trackedFiles !== undefined ? node.trackedFiles : container ? node.files : 1;
      } else {
        raw = node.files !== undefined ? node.files : container ? 0 : 1;
      }
    } else if (m === "loc") {
      raw = !incIgn && node.trackedLoc !== undefined ? node.trackedLoc : node.loc;
    } else {
      raw = !incIgn && node.trackedBytes !== undefined ? node.trackedBytes : node.bytes;
    }
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  function nodeMetrics(node, showIgnored) {
    const incIgn = showIgnored !== false;
    const container = isContainerNode(node);
    const bytes = Math.max(
      0,
      Number(!incIgn && node.trackedBytes !== undefined ? node.trackedBytes : node.bytes) || 0
    );
    const files = Math.max(
      0,
      Number(
        !incIgn && node.trackedFiles !== undefined
          ? node.trackedFiles
          : node.files !== undefined
            ? node.files
            : container
              ? 0
              : 1
      ) || 0
    );
    const loc = Math.max(
      0,
      Number(!incIgn && node.trackedLoc !== undefined ? node.trackedLoc : node.loc) || 0
    );
    return { bytes, files, loc };
  }

  /**
   * Resolve a relative directory path inside `dirTree`, falling back cleanly to `dirTree` root
   * if `path` is empty, root-equivalent, or not present in the tree.
   */
  function findDirNode(dirTree, targetPath) {
    if (!dirTree || typeof dirTree !== "object") return null;
    const norm = normPath(targetPath);
    const rootNorm = normPath(dirTree.path);
    if (!norm || norm === rootNorm) return dirTree;

    // Fast path: walk segment-by-segment down `children`.
    const parts = norm.split("/");
    let cur = dirTree;
    let matched = true;
    let accum = rootNorm;
    for (let i = 0; i < parts.length; i++) {
      const seg = parts[i];
      accum = accum ? `${accum}/${seg}` : seg;
      const kids = Array.isArray(cur.children) ? cur.children : [];
      let next = null;
      for (let j = 0; j < kids.length; j++) {
        const kid = kids[j];
        if (!kid) continue;
        if (normPath(kid.path) === accum || kid.name === seg) {
          next = kid;
          break;
        }
      }
      if (!next) {
        matched = false;
        break;
      }
      cur = next;
    }
    if (matched && cur) return cur;

    // Fallback DFS exact path match (handles subtrees with skipped intermediate folders).
    const stack = [dirTree];
    while (stack.length > 0) {
      const n = stack.pop();
      if (!n || typeof n !== "object") continue;
      if (normPath(n.path) === norm) return n;
      if (Array.isArray(n.children)) {
        for (let i = n.children.length - 1; i >= 0; i--) stack.push(n.children[i]);
      }
    }
    return dirTree;
  }

  /**
   * Synthesize a conserved fallback `dirTree` from `dossier.files` for vizz.dossier/1 payloads
   * that do not carry a pre-extracted `dirTree`.
   */
  function resolveDirTree(dossier) {
    if (!dossier || typeof dossier !== "object") return null;
    if (
      dossier.dirTree &&
      typeof dossier.dirTree === "object" &&
      (Array.isArray(dossier.dirTree.children) || Array.isArray(dossier.dirTree.topFiles))
    ) {
      return dossier.dirTree;
    }
    const files = Array.isArray(dossier.files) ? dossier.files : [];
    if (!files.length) return null;
    const cached = _synthTreeCache.get(dossier);
    if (cached && cached.len === files.length) return cached.tree;

    const repoName = (dossier.repo && (dossier.repo.name || dossier.repo.fullName)) || "repo";
    const mkDir = (path, name) => ({
      name,
      path,
      files: 0,
      bytes: 0,
      loc: 0,
      trackedFiles: 0,
      trackedBytes: 0,
      trackedLoc: 0,
      ignoredFiles: 0,
      ignoredBytes: 0,
      mtime: null,
      gitignored: false,
      dominantFamily: "other",
      colorLight: "#6d767e",
      colorDark: "#a4acb7",
      children: [],
      topFiles: [],
      rest: null,
      _childMap: new Map(),
      _famBytes: new Map(),
      _famColors: new Map(),
    });
    const root = mkDir("", String(repoName));

    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (!f || !f.path) continue;
      const rel = normPath(f.path);
      if (!rel) continue;
      const parts = rel.split("/");
      const fname = parts.pop();
      const bytes = Math.max(0, Number(f.bytes) || 0);
      const loc = Math.max(0, Number(f.loc) || 0);
      const fam = String(f.family || "other");
      const cl = String(f.colorLight || "#6d767e");
      const cd = String(f.colorDark || "#a4acb7");
      const mtime = Number.isFinite(f.modTs) ? f.modTs : null;
      const chain = [root];
      let cur = root;
      let accum = "";
      for (let j = 0; j < parts.length; j++) {
        const seg = parts[j];
        accum = accum ? `${accum}/${seg}` : seg;
        let nxt = cur._childMap.get(seg);
        if (!nxt) {
          nxt = mkDir(accum, seg);
          cur._childMap.set(seg, nxt);
          cur.children.push(nxt);
        }
        chain.push(nxt);
        cur = nxt;
      }
      for (let j = 0; j < chain.length; j++) {
        const d = chain[j];
        d.files += 1;
        d.bytes += bytes;
        d.loc += loc;
        d.trackedFiles += 1;
        d.trackedBytes += bytes;
        d.trackedLoc += loc;
        if (mtime != null && (d.mtime == null || mtime > d.mtime)) d.mtime = mtime;
        d._famBytes.set(fam, (d._famBytes.get(fam) || 0) + Math.max(1, bytes));
        if (!d._famColors.has(fam)) d._famColors.set(fam, [cl, cd]);
      }
      cur.topFiles.push({
        name: f.name || fname,
        path: rel,
        bytes,
        loc,
        family: fam,
        colorLight: cl,
        colorDark: cd,
        mtime,
        gitignored: false,
        fileIndex: Number.isInteger(f.i) ? f.i : i,
      });
    }

    const finalize = (d) => {
      let bestFam = "other";
      let bestVal = -1;
      for (const [fam, val] of d._famBytes.entries()) {
        if (val > bestVal || (val === bestVal && fam < bestFam)) {
          bestVal = val;
          bestFam = fam;
        }
      }
      d.dominantFamily = bestFam;
      const pair = d._famColors.get(bestFam);
      if (pair) {
        d.colorLight = pair[0];
        d.colorDark = pair[1];
      }
      delete d._childMap;
      delete d._famBytes;
      delete d._famColors;
      for (let i = 0; i < d.children.length; i++) finalize(d.children[i]);
    };
    finalize(root);

    _synthTreeCache.set(dossier, { len: files.length, tree: root });
    return root;
  }

  // ── Classic Bruls/Huizing/van Wijk Squarified Treemap Algorithm ──────────

  function rowAspect(sum, minA, maxA, side) {
    if (!(sum > 0 && minA > 0 && maxA > 0 && side > 0)) return Infinity;
    const s2 = side * side;
    const sum2 = sum * sum;
    return Math.max((s2 * maxA) / sum2, sum2 / (s2 * minA));
  }

  function extractItemWeight(it) {
    if (!it || typeof it !== "object") return 0;
    const raw = it.value !== undefined ? it.value : it.weight;
    return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? raw : 0;
  }

  /**
   * Classic Bruls, Huizing & van Wijk (2000) squarified treemap strip minimization.
   * Sorts a copy of valid positive items descending by value (tie-breaking deterministically by
   * `path` / `name`, with remainder items trailing ties) and tiles `rect` with finite coordinates.
   */
  function squarify(items, rect) {
    if (!Array.isArray(items) || items.length === 0 || !rect || typeof rect !== "object") {
      return [];
    }
    const rx = fin(rect.x, NaN);
    const ry = fin(rect.y, NaN);
    const rw = fin(rect.w, NaN);
    const rh = fin(rect.h, NaN);
    if (!(Number.isFinite(rx) && Number.isFinite(ry) && rw > 0 && rh > 0)) {
      return [];
    }

    const usable = [];
    let totalValue = 0;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const v = extractItemWeight(it);
      if (v > 0) {
        usable.push({
          item: it,
          value: v,
          isRest: !!(it.isRest || it.rest),
          sortPath: String(it.path != null ? it.path : it.name != null ? it.name : ""),
          sortName: String(it.name != null ? it.name : ""),
          origIdx: i,
        });
        totalValue += v;
      }
    }
    if (usable.length === 0 || !(totalValue > 0 && Number.isFinite(totalValue))) {
      return [];
    }

    usable.sort((a, b) => {
      if (b.value !== a.value) return b.value - a.value;
      if (a.isRest !== b.isRest) return a.isRest ? 1 : -1;
      const pCmp = compareText(a.sortPath, b.sortPath);
      if (pCmp !== 0) return pCmp;
      const nCmp = compareText(a.sortName, b.sortName);
      if (nCmp !== 0) return nCmp;
      return a.origIdx - b.origIdx;
    });

    if (usable.length === 1) {
      return [{ item: usable[0].item, x: rx, y: ry, w: rw, h: rh, value: usable[0].value }];
    }

    const totalArea = rw * rh;
    const scale = totalArea / totalValue;
    if (!(scale > 0 && Number.isFinite(scale))) return [];

    const placed = [];
    const free = { x: rx, y: ry, w: rw, h: rh };
    let row = [];
    let rowArea = 0;
    let minA = Infinity;
    let maxA = 0;

    function flushRow(isFinal) {
      if (row.length === 0) return;
      const horizontal = free.w >= free.h;
      const side = horizontal ? free.h : free.w;
      const availThick = horizontal ? free.w : free.h;
      const thickness = isFinal
        ? Math.max(0, availThick)
        : side > 0
          ? clamp(rowArea / side, 0, Math.max(0, availThick))
          : 0;
      let offset = 0;
      const lastIdx = row.length - 1;
      for (let j = 0; j < row.length; j++) {
        const entry = row[j];
        const remSide = Math.max(0, side - offset);
        const along =
          j === lastIdx
            ? remSide
            : thickness > 0
              ? clamp((entry.value * scale) / thickness, 0, remSide)
              : 0;
        if (horizontal) {
          placed.push({
            item: entry.item,
            x: free.x,
            y: free.y + offset,
            w: thickness,
            h: along,
            value: entry.value,
          });
        } else {
          placed.push({
            item: entry.item,
            x: free.x + offset,
            y: free.y,
            w: along,
            h: thickness,
            value: entry.value,
          });
        }
        offset += along;
      }
      if (horizontal) {
        free.x += thickness;
        free.w = Math.max(0, free.w - thickness);
      } else {
        free.y += thickness;
        free.h = Math.max(0, free.h - thickness);
      }
      row = [];
      rowArea = 0;
      minA = Infinity;
      maxA = 0;
    }

    for (let i = 0; i < usable.length; i++) {
      const entry = usable[i];
      const area = entry.value * scale;
      const side = Math.min(free.w, free.h);
      if (
        row.length > 0 &&
        rowAspect(rowArea + area, Math.min(minA, area), Math.max(maxA, area), side) >
          rowAspect(rowArea, minA, maxA, side)
      ) {
        flushRow(false);
      }
      row.push(entry);
      rowArea += area;
      if (area < minA) minA = area;
      if (area > maxA) maxA = area;
    }
    flushRow(true);
    return placed;
  }

  // ── Two-Pass Conserved Level Packing & Spatial Hit Grid ──────────────────

  function packLevel(items, restSeed, rect, capacity, minCellPx) {
    if (capacity <= 0 || !(rect.w > 0 && rect.h > 0)) {
      return { placed: [], remainder: null };
    }
    let remValue = restSeed ? restSeed.value : 0;
    let remBytes = restSeed ? restSeed.bytes : 0;
    let remFiles = restSeed ? restSeed.files : 0;
    let remLoc = restSeed ? restSeed.loc : 0;
    let remDirs = restSeed ? restSeed.dirs : 0;

    let survivors = items.slice().sort((a, b) => {
      if (b.value !== a.value) return b.value - a.value;
      const pCmp = compareText(a.path, b.path);
      return pCmp !== 0 ? pCmp : compareText(a.name, b.name);
    });

    const foldCut = (kept, cut) => {
      for (let i = 0; i < cut.length; i++) {
        const it = cut[i];
        remValue += it.value;
        remBytes += it.bytes;
        remFiles += it.files;
        remLoc += it.loc;
        if (it.isDir) remDirs += 1;
      }
      survivors = kept;
    };

    const reserved = remValue > 0 ? 1 : 0;
    if (survivors.length > capacity - reserved) {
      const lim = Math.max(0, capacity - 1);
      foldCut(survivors.slice(0, lim), survivors.slice(lim));
    }

    const layoutOnce = () => {
      const list = survivors.slice();
      if (remValue > 0) {
        list.push({
          isRest: true,
          isDir: false,
          value: remValue,
          bytes: remBytes,
          files: remFiles,
          loc: remLoc,
          dirs: remDirs,
          path: "\uffff__rest__",
          name: "other",
        });
      }
      return squarify(list, rect);
    };

    let placed = layoutOnce();
    const tiny = [];
    for (let i = 0; i < placed.length; i++) {
      const p = placed[i];
      if (!p.item.isRest && (p.w < minCellPx || p.h < minCellPx)) tiny.push(p.item);
    }
    if (tiny.length > 0 && survivors.length > 0) {
      const cutSet = new Set(tiny);
      const kept = [];
      const cut = [];
      for (let i = 0; i < survivors.length; i++) {
        if (cutSet.has(survivors[i])) cut.push(survivors[i]);
        else kept.push(survivors[i]);
      }
      foldCut(kept, cut);
      placed = layoutOnce();
    }

    const emitted = [];
    let remainder = null;
    for (let i = 0; i < placed.length; i++) {
      const p = placed[i];
      if (p.item.isRest) {
        remainder = {
          x: p.x,
          y: p.y,
          w: p.w,
          h: p.h,
          value: remValue,
          bytes: remBytes,
          files: remFiles,
          loc: remLoc,
          dirs: remDirs,
        };
      } else {
        emitted.push(p);
      }
    }
    return { placed: emitted, remainder };
  }

  function hasPositiveChild(dirNode, measure, showIgnored) {
    if (!dirNode || typeof dirNode !== "object") return false;
    const kids = Array.isArray(dirNode.children) ? dirNode.children : [];
    for (let i = 0; i < kids.length; i++) {
      if (nodeWeight(kids[i], measure, showIgnored) > 0) return true;
    }
    const tops = Array.isArray(dirNode.topFiles) ? dirNode.topFiles : [];
    for (let i = 0; i < tops.length; i++) {
      if (nodeWeight(tops[i], measure, showIgnored) > 0) return true;
    }
    return false;
  }

  function buildHitGrid(cells, w, h) {
    const cols = Math.max(1, Math.ceil(Math.max(1, w) / HIT_BUCKET_PX));
    const rows = Math.max(1, Math.ceil(Math.max(1, h) / HIT_BUCKET_PX));
    const buckets = new Array(cols * rows);
    for (let i = 0; i < buckets.length; i++) buckets[i] = [];
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      if (!(c.w > 0 && c.h > 0)) continue;
      const c0 = clamp(Math.floor(c.x / HIT_BUCKET_PX), 0, cols - 1);
      const c1 = clamp(Math.floor((c.x + c.w) / HIT_BUCKET_PX), 0, cols - 1);
      const r0 = clamp(Math.floor(c.y / HIT_BUCKET_PX), 0, rows - 1);
      const r1 = clamp(Math.floor((c.y + c.h) / HIT_BUCKET_PX), 0, rows - 1);
      for (let r = r0; r <= r1; r++) {
        const off = r * cols;
        for (let col = c0; col <= c1; col++) buckets[off + col].push(i);
      }
    }
    return { cols, rows, bucketPx: HIT_BUCKET_PX, buckets };
  }

  function lookupHitCell(layout, x, y) {
    if (
      !layout ||
      !layout.hitGrid ||
      !Array.isArray(layout.cells) ||
      layout.cells.length === 0 ||
      !Number.isFinite(x) ||
      !Number.isFinite(y)
    ) {
      return null;
    }
    if (x < 0 || y < 0 || x > layout.w || y > layout.h) return null;
    const g = layout.hitGrid;
    const col = clamp(Math.floor(x / g.bucketPx), 0, g.cols - 1);
    const row = clamp(Math.floor(y / g.bucketPx), 0, g.rows - 1);
    const list = g.buckets[row * g.cols + col];
    if (!list || list.length === 0) return null;

    // Pass 1: strict half-open match [x, x+w) x [y, y+h) deepest-first so sibling seams stay exact.
    for (let k = list.length - 1; k >= 0; k--) {
      const c = layout.cells[list[k]];
      if (x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h) return c;
    }
    // Pass 2: inclusive edge fallback for right/bottom boundary coordinates.
    for (let k = list.length - 1; k >= 0; k--) {
      const c = layout.cells[list[k]];
      if (x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) return c;
    }
    return null;
  }

  // ── Typography, Hatch & Paint Helpers ────────────────────────────────────

  function fluidFontSizes(w, h, preset) {
    const shortSide = Math.min(Math.max(0, w), Math.max(0, h));
    const areaBasis = Math.sqrt(Math.max(0, w * h)) * 0.7;
    const basis = Math.min(shortSide, areaBasis);
    const t = clamp((basis - 24) / (280 - 24), 0, 1);
    const labelPx = Number((preset.labelMinPx + (preset.labelMaxPx - preset.labelMinPx) * t).toFixed(1));
    const valuePx = Number((preset.valueMinPx + (preset.valueMaxPx - preset.valueMinPx) * t).toFixed(1));
    return { labelPx, valuePx };
  }

  function cellFamilyColor(cell, isDark, pal) {
    const c = isDark ? cell.colorDark || cell.colorLight : cell.colorLight || cell.colorDark;
    return c || pal.textMuted;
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

  function paintIgnoredHatch(ctx, x, y, w, h, pal) {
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
    ctx.strokeStyle = pal.isDark ? "rgba(255,255,255,0.085)" : "rgba(18,18,18,0.075)";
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

  function paintEmptyNotice(ctx, w, h, pal, msg) {
    ctx.save();
    ctx.fillStyle = pal.textMuted;
    ctx.font = `${pal.weightMedium || 550} 12px ${pal.fontSans}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(msg, w * 0.5, h * 0.5);
    ctx.restore();
  }

  // ── Shared Plate Factory (Compact & Full Modes) ──────────────────────────

  function makeTreemapPlate(VC, mode) {
    if (!VC) throw new Error("Treemap plate requires VizCanvas dependency");
    const isFull = mode === "full";
    const preset = isFull ? SIZE_PRESETS.full : SIZE_PRESETS.compact;

    return {
      id: isFull ? "treemap_full" : "treemap_compact",
      title: isFull
        ? "Full Drillable Squarified Folder Treemap"
        : "Compact Squarified File Overview Treemap",
      category: "population",
      maturity: "core",
      badge: "Band 1",
      surface: "dossier",
      order: isFull ? 0.5 : 0,

      layoutKey(raw, state, dims) {
        const d = unwrapDossier(raw);
        const s = state && typeof state === "object" ? state : {};
        const measure = normMeasure(s.measure);
        const showIgnored = resolveShowIgnored(s);
        const tPath = normPath(s.treemapPath);
        const selPkg = s.selectedPackageId ? String(s.selectedPackageId) : "";
        const treeRef = d && d.dirTree ? objId(d.dirTree) : 0;
        const filesLen = d && Array.isArray(d.files) ? d.files.length : 0;
        return `tm_${mode}|${objId(d)}|${treeRef}|${filesLen}|${measure}|${showIgnored ? 1 : 0}|${tPath}|${selPkg}|${dims.w}x${dims.h}`;
      },

      computeLayout(raw, state, dims) {
        const dossier = unwrapDossier(raw);
        const s = state && typeof state === "object" ? state : {};
        const w = Math.max(0, fin(dims && dims.w, 0));
        const h = Math.max(0, fin(dims && dims.h, 0));
        const measure = normMeasure(s.measure);
        const showIgnored = resolveShowIgnored(s);
        const requestedPath = normPath(s.treemapPath);
        const selectedPackageId = s.selectedPackageId ? String(s.selectedPackageId) : "";
        const allFiles = Array.isArray(dossier.files) ? dossier.files : [];

        let selectedPkgDir = "";
        if (selectedPackageId && Array.isArray(dossier.packages)) {
          for (let i = 0; i < dossier.packages.length; i++) {
            const p = dossier.packages[i];
            if (p && p.id === selectedPackageId && p.dir) {
              selectedPkgDir = normPath(p.dir);
              break;
            }
          }
        }

        const dirTree = resolveDirTree(dossier);
        const rootNode = findDirNode(dirTree, requestedPath);

        if (!rootNode || !(w > 2 && h > 2)) {
          return {
            mode,
            preset,
            dossier,
            allFiles,
            w,
            h,
            measure,
            showIgnored,
            treemapPath: requestedPath,
            resolvedPath: "",
            selectedPackageId,
            cells: [],
            byFamily: new Map(),
            hitGrid: null,
            totalValue: 0,
            emptyReason: "No directory tree data available.",
          };
        }

        const rootWeight = nodeWeight(rootNode, measure, showIgnored);
        const rootMetrics = nodeMetrics(rootNode, showIgnored);
        const resolvedPath = normPath(rootNode.path);
        const rootName = String(rootNode.name || resolvedPath || "repo");

        if (!(rootWeight > 0)) {
          const reason =
            measure === "loc"
              ? "No line-count data in this folder."
              : !showIgnored && rootNode.gitignored
                ? "Folder contains only gitignored files (enable Show ignored to inspect)."
                : "Folder has zero footprint under the selected measure.";
          return {
            mode,
            preset,
            dossier,
            allFiles,
            w,
            h,
            measure,
            showIgnored,
            treemapPath: requestedPath,
            resolvedPath,
            selectedPackageId,
            cells: [],
            byFamily: new Map(),
            hitGrid: null,
            totalValue: 0,
            emptyReason: reason,
          };
        }

        const hasOuterHeader = w >= preset.outerHeaderMinW && h >= preset.outerHeaderMinH;
        const outerHeaderH = hasOuterHeader ? preset.outerHeaderH : 0;
        const pad = preset.outerFramePad + 1;
        const rootInner = {
          x: pad,
          y: hasOuterHeader ? outerHeaderH + 2 : pad,
          w: Math.max(0, w - pad * 2),
          h: Math.max(0, h - (hasOuterHeader ? outerHeaderH + 2 : pad) - pad),
        };

        const matchesSelectedPkg = (pathStr, fileIndex) => {
          if (!selectedPackageId) return false;
          if (fileIndex != null && allFiles[fileIndex]) {
            return allFiles[fileIndex].packageId === selectedPackageId;
          }
          if (!selectedPkgDir) return false;
          return pathStr === selectedPkgDir || pathStr.startsWith(`${selectedPkgDir}/`);
        };

        const cells = [];
        const rootCell = {
          index: 0,
          parentIndex: -1,
          parentPath: "",
          depth: -1,
          isRoot: true,
          isDir: true,
          isRest: false,
          nested: true,
          headerH: outerHeaderH,
          inner: rootInner,
          x: 0,
          y: 0,
          w,
          h,
          path: resolvedPath,
          name: rootName,
          family: String(rootNode.dominantFamily || "other"),
          colorLight: String(rootNode.colorLight || "#6d767e"),
          colorDark: String(rootNode.colorDark || "#a4acb7"),
          bytes: rootMetrics.bytes,
          files: rootMetrics.files,
          loc: rootMetrics.loc,
          value: rootWeight,
          fileIndex: null,
          gitignored: !!rootNode.gitignored,
          mtime: rootNode.mtime != null ? rootNode.mtime : null,
          inSelectedPackage: false,
        };
        cells.push(rootCell);

        const queue = [
          {
            parentCellIndex: 0,
            node: rootNode,
            rect: rootInner,
            depth: 0,
            area: rootInner.w * rootInner.h,
          },
        ];
        let remainingBudget = Math.max(0, preset.maxCells - 1);

        while (queue.length > 0 && remainingBudget > 0) {
          // Breadth-first by depth, largest area first within each depth level.
          let bestIdx = 0;
          let sameDepthArea = 0;
          for (let i = 0; i < queue.length; i++) {
            const q = queue[i];
            const best = queue[bestIdx];
            if (q.depth < best.depth || (q.depth === best.depth && q.area > best.area)) {
              bestIdx = i;
            }
          }
          const task = queue.splice(bestIdx, 1)[0];
          sameDepthArea = task.area;
          let sameDepthPeers = 0;
          for (let i = 0; i < queue.length; i++) {
            if (queue[i].depth === task.depth) {
              sameDepthArea += queue[i].area;
              sameDepthPeers += 1;
            }
          }

          const shareCap =
            sameDepthPeers === 0
              ? remainingBudget
              : clamp(
                  Math.round(remainingBudget * (sameDepthArea > 0 ? task.area / sameDepthArea : 1)),
                  Math.min(remainingBudget, 6),
                  remainingBudget
                );

          const rawItems = [];
          const childDirs = Array.isArray(task.node.children) ? task.node.children : [];
          for (let i = 0; i < childDirs.length; i++) {
            const cd = childDirs[i];
            const val = nodeWeight(cd, measure, showIgnored);
            if (!(val > 0)) continue;
            const met = nodeMetrics(cd, showIgnored);
            rawItems.push({
              isDir: true,
              isRest: false,
              node: cd,
              path: normPath(cd.path),
              name: String(cd.name || normPath(cd.path) || "dir"),
              family: String(cd.dominantFamily || "other"),
              colorLight: String(cd.colorLight || "#6d767e"),
              colorDark: String(cd.colorDark || "#a4acb7"),
              bytes: met.bytes,
              files: met.files,
              loc: met.loc,
              value: val,
              fileIndex: null,
              gitignored: !!cd.gitignored,
              mtime: cd.mtime != null ? cd.mtime : null,
            });
          }

          const topFiles = Array.isArray(task.node.topFiles) ? task.node.topFiles : [];
          for (let i = 0; i < topFiles.length; i++) {
            const tf = topFiles[i];
            const val = nodeWeight(tf, measure, showIgnored);
            if (!(val > 0)) continue;
            const met = nodeMetrics(tf, showIgnored);
            rawItems.push({
              isDir: false,
              isRest: false,
              node: tf,
              path: normPath(tf.path),
              name: String(tf.name || normPath(tf.path) || "file"),
              family: String(tf.family || "other"),
              colorLight: String(tf.colorLight || "#6d767e"),
              colorDark: String(tf.colorDark || "#a4acb7"),
              bytes: met.bytes,
              files: met.files,
              loc: met.loc,
              value: val,
              fileIndex: Number.isInteger(tf.fileIndex) ? tf.fileIndex : null,
              gitignored: !!tf.gitignored,
              mtime: tf.mtime != null ? tf.mtime : null,
            });
          }

          let restSeed = null;
          if (task.node.rest && typeof task.node.rest === "object") {
            const rv = nodeWeight(task.node.rest, measure, showIgnored);
            if (rv > 0) {
              const rmet = nodeMetrics(task.node.rest, showIgnored);
              restSeed = {
                value: rv,
                bytes: rmet.bytes,
                files: rmet.files,
                loc: rmet.loc,
                dirs: Math.max(0, Number(task.node.rest.dirs) || 0),
              };
            }
          }

          const packed = packLevel(rawItems, restSeed, task.rect, shareCap, preset.minCellPx);

          // If a non-root nested folder folded everything into a single remainder cell, keep it
          // as a solid colored directory cell rather than a hollow frame wrapping one gray box.
          if (task.parentCellIndex > 0 && packed.placed.length === 0) {
            const parentCell = cells[task.parentCellIndex];
            parentCell.nested = false;
            parentCell.headerH = 0;
            parentCell.inner = null;
            continue;
          }

          const parentCell = cells[task.parentCellIndex];
          const parentPath = parentCell.path;

          for (let i = 0; i < packed.placed.length; i++) {
            const p = packed.placed[i];
            const it = p.item;
            const cellIndex = cells.length;
            let nested = false;
            let headerH = 0;
            let inner = null;

            if (
              it.isDir &&
              task.depth < preset.maxNestDepth &&
              hasPositiveChild(it.node, measure, showIgnored)
            ) {
              const hasHeader = p.w >= preset.dirHeaderMinW && p.h >= preset.dirHeaderMinH;
              if (hasHeader) {
                const inset = preset.dirPad;
                const hh = preset.dirHeaderH;
                const cand = {
                  x: p.x + inset,
                  y: p.y + hh + 1,
                  w: p.w - inset * 2,
                  h: p.h - hh - 1 - inset,
                };
                if (cand.w >= preset.minInnerPx && cand.h >= preset.minInnerPx) {
                  nested = true;
                  headerH = hh;
                  inner = cand;
                }
              } else if (p.w >= preset.frameNestMinW && p.h >= preset.frameNestMinH) {
                const inset = 1;
                const cand = {
                  x: p.x + inset,
                  y: p.y + inset,
                  w: p.w - inset * 2,
                  h: p.h - inset * 2,
                };
                if (cand.w >= preset.minInnerPx && cand.h >= preset.minInnerPx) {
                  nested = true;
                  headerH = 0;
                  inner = cand;
                }
              }
            }

            const cell = {
              index: cellIndex,
              parentIndex: task.parentCellIndex,
              parentPath,
              depth: task.depth,
              isRoot: false,
              isDir: it.isDir,
              isRest: false,
              nested,
              headerH,
              inner,
              x: p.x,
              y: p.y,
              w: p.w,
              h: p.h,
              path: it.path,
              name: it.name,
              family: it.family,
              colorLight: it.colorLight,
              colorDark: it.colorDark,
              bytes: it.bytes,
              files: it.files,
              loc: it.loc,
              value: it.value,
              fileIndex: it.fileIndex,
              gitignored: it.gitignored,
              mtime: it.mtime,
              inSelectedPackage: matchesSelectedPkg(it.path, it.fileIndex),
            };
            cells.push(cell);
            remainingBudget = Math.max(0, remainingBudget - 1);

            if (nested && inner) {
              queue.push({
                parentCellIndex: cellIndex,
                node: it.node,
                rect: inner,
                depth: task.depth + 1,
                area: inner.w * inner.h,
              });
            }
          }

          if (packed.remainder && packed.remainder.w > 0 && packed.remainder.h > 0) {
            const rem = packed.remainder;
            const remLabel =
              rem.files > 0
                ? `+${fmtCount(rem.files)} more`
                : rem.dirs > 0
                  ? `+${fmtCount(rem.dirs)} dirs`
                  : "other";
            cells.push({
              index: cells.length,
              parentIndex: task.parentCellIndex,
              parentPath,
              depth: task.depth,
              isRoot: false,
              isDir: false,
              isRest: true,
              nested: false,
              headerH: 0,
              inner: null,
              x: rem.x,
              y: rem.y,
              w: rem.w,
              h: rem.h,
              path: parentPath ? `${parentPath}/…` : "…",
              name: remLabel,
              family: "",
              colorLight: "#6d767e",
              colorDark: "#a4acb7",
              bytes: rem.bytes,
              files: rem.files,
              loc: rem.loc,
              value: rem.value,
              fileIndex: null,
              gitignored: !!parentCell.gitignored,
              mtime: null,
              inSelectedPackage: false,
            });
            remainingBudget = Math.max(0, remainingBudget - 1);
          }
        }

        // Any queued directory that ran out of cell budget reverts cleanly to a solid cell
        // so no empty hollow container frames are ever painted.
        for (let i = 0; i < queue.length; i++) {
          const unexpanded = cells[queue[i].parentCellIndex];
          if (unexpanded) {
            unexpanded.nested = false;
            unexpanded.headerH = 0;
            unexpanded.inner = null;
          }
        }

        // Build per-family cell lookup for O(matches) linked DistributionHover overlay painting.
        const byFamily = new Map();
        for (let i = 1; i < cells.length; i++) {
          const c = cells[i];
          if (c.isRest || (c.isDir && c.nested) || !c.family) continue;
          let arr = byFamily.get(c.family);
          if (!arr) {
            arr = [];
            byFamily.set(c.family, arr);
          }
          arr.push(c);
        }

        return {
          mode,
          preset,
          dossier,
          allFiles,
          w,
          h,
          measure,
          showIgnored,
          treemapPath: requestedPath,
          resolvedPath,
          selectedPackageId,
          cells,
          byFamily,
          hitGrid: buildHitGrid(cells, w, h),
          totalValue: rootWeight,
          emptyReason: "",
        };
      },

      paintBase(ctx, layout, rawPal) {
        if (!ctx || !layout) return;
        const pal = normPal(rawPal);
        const { w, h, cells, preset, measure } = layout;

        // Outer architectural background + 1px borderStrong frame (0px corners).
        VC.drawCrispRect(ctx, 0, 0, w, h, {
          fillStyle: pal.surface,
          strokeStyle: pal.borderStrong,
          lineWidth: 1,
        });

        if (!cells || cells.length === 0) {
          paintEmptyNotice(ctx, w, h, pal, layout.emptyReason || "No items to display.");
          return;
        }

        // Paint root folder header strip when outer header is enabled.
        const rootCell = cells[0];
        if (rootCell && rootCell.headerH > 0) {
          const hh = rootCell.headerH;
          VC.drawCrispRect(ctx, 1, 1, Math.max(0, w - 2), hh, {
            fillStyle: pal.isDark ? "rgba(255,255,255,0.035)" : "rgba(18,18,18,0.025)",
            lineWidth: 0,
          });
          ctx.save();
          ctx.strokeStyle = pal.borderSubtle;
          ctx.lineWidth = 1;
          const hy = Math.round(hh + 1) + 0.5;
          ctx.beginPath();
          ctx.moveTo(1, hy);
          ctx.lineTo(Math.max(1, w - 1), hy);
          ctx.stroke();
          ctx.restore();

          const rootLabel = `${rootCell.name}/`;
          const valText = preset.showDirHeaderValues ? fmtMeasure(rootCell.value, measure) : "";
          let rightReserve = 0;
          if (valText && w >= 160) {
            ctx.save();
            ctx.font = `${pal.weightMedium || 550} ${Math.max(9, preset.dirFontPx - 1)}px ${pal.fontSans}`;
            const vw = ctx.measureText(valText).width;
            ctx.restore();
            if (w - preset.padX * 2 - vw - 12 >= 48) {
              rightReserve = vw + 10;
              drawClippedText(
                VC,
                ctx,
                valText,
                w - preset.padX - 1,
                1 + hh * 0.5,
                vw + 4,
                `${pal.weightMedium || 550} ${Math.max(9, preset.dirFontPx - 1)}px ${pal.fontSans}`,
                pal.textMuted,
                "right",
                "middle"
              );
            }
          }
          drawClippedText(
            VC,
            ctx,
            rootLabel,
            preset.padX + 1,
            1 + hh * 0.5,
            Math.max(0, w - preset.padX * 2 - 2 - rightReserve),
            `${pal.weightMedium || 550} ${preset.dirFontPx}px ${pal.fontSans}`,
            pal.text,
            "left",
            "middle"
          );
        }

        // Paint cells strictly parent-first.
        for (let i = 1; i < cells.length; i++) {
          const c = cells[i];
          if (!(c.w > 0 && c.h > 0)) continue;

          if (c.isRest) {
            ctx.save();
            if (c.gitignored) ctx.globalAlpha = 0.45;
            VC.drawCrispRect(ctx, c.x, c.y, c.w, c.h, {
              fillStyle: pal.isDark ? "rgba(255,255,255,0.035)" : "rgba(18,18,18,0.03)",
              strokeStyle: pal.border,
              lineWidth: 1,
              dash: [3, 2],
            });
            if (c.w >= preset.restLabelMinW && c.h >= preset.restLabelMinH) {
              const showRestVal = preset.showValues && c.h >= 30 && c.w >= 64;
              if (showRestVal) {
                drawClippedText(
                  VC,
                  ctx,
                  c.name,
                  c.x + preset.padX,
                  c.y + 3,
                  c.w - preset.padX * 2,
                  `${pal.weightMedium || 550} 9.5px ${pal.fontSans}`,
                  pal.textMuted,
                  "left",
                  "top"
                );
                drawClippedText(
                  VC,
                  ctx,
                  fmtMeasure(c.value, measure),
                  c.x + preset.padX,
                  c.y + 15,
                  c.w - preset.padX * 2,
                  `${pal.weightNormal || 400} 9px ${pal.fontSans}`,
                  pal.textMuted,
                  "left",
                  "top"
                );
              } else {
                drawClippedText(
                  VC,
                  ctx,
                  c.name,
                  c.x + preset.padX,
                  c.y + c.h * 0.5,
                  c.w - preset.padX * 2,
                  `${pal.weightMedium || 550} 9.5px ${pal.fontSans}`,
                  pal.textMuted,
                  "left",
                  "middle"
                );
              }
            }
            ctx.restore();
            continue;
          }

          if (c.isDir && c.nested) {
            ctx.save();
            if (c.gitignored) ctx.globalAlpha = 0.45;
            const bgFill = c.depth % 2 === 0 ? pal.surface : pal.surfaceRaised;
            const borderCol = c.depth === 0 ? pal.borderStrong : pal.border;
            VC.drawCrispRect(ctx, c.x, c.y, c.w, c.h, {
              fillStyle: bgFill,
              strokeStyle: borderCol,
              lineWidth: 1,
              dash: c.gitignored ? [4, 2] : undefined,
            });
            if (c.headerH > 0) {
              const hx = Math.round(c.x) + 1;
              const hy = Math.round(c.y) + 1;
              const hw = Math.max(0, Math.round(c.x + c.w) - hx - 1);
              const hh = Math.max(0, c.headerH - 1);
              VC.drawCrispRect(ctx, hx, hy, hw, hh, {
                fillStyle: pal.isDark ? "rgba(255,255,255,0.038)" : "rgba(18,18,18,0.026)",
                lineWidth: 0,
              });
              ctx.strokeStyle = pal.borderSubtle;
              ctx.lineWidth = 1;
              const lineY = Math.round(c.y + c.headerH) + 0.5;
              ctx.beginPath();
              ctx.moveTo(hx, lineY);
              ctx.lineTo(hx + hw, lineY);
              ctx.stroke();

              const dirLabel = `${c.name}/`;
              let rightReserve = 0;
              if (preset.showDirHeaderValues && hw >= 104) {
                const valText = fmtMeasure(c.value, measure);
                ctx.save();
                ctx.font = `${pal.weightMedium || 550} ${Math.max(9, preset.dirFontPx - 1.5)}px ${pal.fontSans}`;
                const vw = ctx.measureText(valText).width;
                ctx.restore();
                if (hw - preset.padX * 2 - vw - 8 >= 38) {
                  rightReserve = vw + 8;
                  drawClippedText(
                    VC,
                    ctx,
                    valText,
                    hx + hw - preset.padX,
                    hy + hh * 0.5,
                    vw + 4,
                    `${pal.weightMedium || 550} ${Math.max(9, preset.dirFontPx - 1.5)}px ${pal.fontSans}`,
                    pal.textMuted,
                    "right",
                    "middle"
                  );
                }
              }
              drawClippedText(
                VC,
                ctx,
                dirLabel,
                hx + preset.padX,
                hy + hh * 0.5,
                Math.max(0, hw - preset.padX * 2 - rightReserve),
                `${pal.weightMedium || 550} ${preset.dirFontPx}px ${pal.fontSans}`,
                pal.text,
                "left",
                "middle"
              );
            }
            ctx.restore();
            if (c.gitignored) {
              paintIgnoredHatch(ctx, c.x, c.y, c.w, c.headerH > 0 ? c.headerH + 1 : c.h, pal);
            }
            continue;
          }

          // Leaf file OR solid un-nested directory cell.
          const famCol = cellFamilyColor(c, pal.isDark, pal);
          const fillAlpha = c.isDir ? (pal.isDark ? 0.22 : 0.16) : pal.isDark ? 0.28 : 0.22;
          const strokeAlpha = c.isDir ? (pal.isDark ? 0.66 : 0.56) : pal.isDark ? 0.72 : 0.64;

          ctx.save();
          if (c.gitignored) ctx.globalAlpha = 0.45;

          // Base raised surface so OKLCH family alpha blends consistently over surfaceRaised.
          VC.drawCrispRect(ctx, c.x, c.y, c.w, c.h, {
            fillStyle: pal.surfaceRaised,
            lineWidth: 0,
          });
          VC.drawCrispRect(ctx, c.x, c.y, c.w, c.h, {
            fillStyle: VC.hexWithAlpha(famCol, fillAlpha),
            strokeStyle: VC.hexWithAlpha(famCol, strokeAlpha),
            lineWidth: 1,
            dash: c.gitignored ? [4, 2] : undefined,
          });
          if (c.isDir && c.w >= 8 && c.h >= 6) {
            VC.drawCrispRect(ctx, c.x + 1, c.y + 1, Math.max(0, c.w - 2), 2, {
              fillStyle: VC.hexWithAlpha(famCol, pal.isDark ? 0.78 : 0.7),
              lineWidth: 0,
            });
          }

          const minLabelW = c.isDir ? Math.min(preset.fileLabelMinW, 44) : preset.fileLabelMinW;
          const minLabelH = c.isDir ? Math.min(preset.fileLabelMinH, 16) : preset.fileLabelMinH;
          if (c.w >= minLabelW && c.h >= minLabelH) {
            const label = c.isDir ? `${c.name}/` : c.name;
            const { labelPx, valuePx } = fluidFontSizes(c.w, c.h, preset);
            const weight = pal.weightMedium || 550;
            const labelFont = `${weight} ${labelPx}px ${pal.fontSans}`;
            const padX = preset.padX;
            const maxW = c.w - padX * 2;
            const topPad = c.isDir ? 4 : 3;

            if (preset.showValues) {
              const valText = fmtMeasure(c.value, measure);
              const valFont = `${pal.weightMedium || 550} ${valuePx}px ${pal.fontSans}`;
              const stackedH = topPad + Math.ceil(labelPx * 1.2) + 2 + Math.ceil(valuePx * 1.15) + 3;

              if (c.h >= stackedH && maxW >= 36) {
                drawClippedText(VC, ctx, label, c.x + padX, c.y + topPad, maxW, labelFont, pal.text, "left", "top");
                ctx.save();
                ctx.font = valFont;
                const valW = ctx.measureText(valText).width;
                ctx.restore();
                if (valW <= maxW) {
                  drawClippedText(
                    VC,
                    ctx,
                    valText,
                    c.x + padX,
                    c.y + topPad + Math.ceil(labelPx * 1.22) + 1,
                    maxW,
                    valFont,
                    pal.textMeta,
                    "left",
                    "top"
                  );
                }
              } else if (c.w >= 112 && c.h >= labelPx + 6) {
                ctx.save();
                ctx.font = valFont;
                const valW = ctx.measureText(valText).width;
                ctx.restore();
                if (maxW - valW - 8 >= 40) {
                  drawClippedText(
                    VC,
                    ctx,
                    label,
                    c.x + padX,
                    c.y + c.h * 0.5,
                    maxW - valW - 8,
                    labelFont,
                    pal.text,
                    "left",
                    "middle"
                  );
                  drawClippedText(
                    VC,
                    ctx,
                    valText,
                    c.x + c.w - padX,
                    c.y + c.h * 0.5,
                    valW + 4,
                    valFont,
                    pal.textMeta,
                    "right",
                    "middle"
                  );
                } else {
                  drawClippedText(VC, ctx, label, c.x + padX, c.y + c.h * 0.5, maxW, labelFont, pal.text, "left", "middle");
                }
              } else {
                drawClippedText(VC, ctx, label, c.x + padX, c.y + c.h * 0.5, maxW, labelFont, pal.text, "left", "middle");
              }
            } else {
              // Compact mode: crisp basename only, never crowded value sublabels.
              drawClippedText(VC, ctx, label, c.x + padX, c.y + c.h * 0.5, maxW, labelFont, pal.text, "left", "middle");
            }
          }
          ctx.restore();
          if (c.gitignored) {
            paintIgnoredHatch(ctx, c.x, c.y, c.w, c.h, pal);
          }
        }

        // Optional selectedPackageId highlight border (top-most matched nodes to avoid double borders).
        if (layout.selectedPackageId) {
          for (let i = 1; i < cells.length; i++) {
            const c = cells[i];
            if (!c.inSelectedPackage) continue;
            const parent = c.parentIndex > 0 ? cells[c.parentIndex] : null;
            if (parent && parent.inSelectedPackage) continue;
            VC.drawCrispRect(ctx, c.x, c.y, c.w, c.h, {
              strokeStyle: pal.accent,
              lineWidth: 1.8,
            });
          }
        }
      },

      paintOverlay(ctx, layout, hover, rawPal) {
        if (!ctx || !layout || !hover || !layout.cells || layout.cells.length === 0) return;
        const pal = normPal(rawPal);

        // 1. Linked DistributionHover family highlight (zero area distortion — strictly inset).
        const hoveredFam =
          typeof hover.hoveredFamilyId === "string" && hover.hoveredFamilyId
            ? hover.hoveredFamilyId
            : hover.type === "family" && typeof hover.family === "string"
              ? hover.family
              : "";
        if (hoveredFam && hoveredFam !== "__other__") {
          const matches = layout.byFamily.get(hoveredFam);
          if (matches && matches.length > 0) {
            ctx.save();
            for (let i = 0; i < matches.length; i++) {
              const c = matches[i];
              const famCol = cellFamilyColor(c, pal.isDark, pal);
              const bright = VC.hoverColor(famCol, pal.isDark);
              VC.drawCrispRect(ctx, c.x, c.y, c.w, c.h, {
                fillStyle: VC.hexWithAlpha(bright, pal.isDark ? 0.22 : 0.18),
                strokeStyle: bright,
                lineWidth: 1.8,
                alpha: c.gitignored ? 0.65 : 1,
              });
            }
            ctx.restore();
          }
        }

        // 2. Direct hovered cell highlight (zero scaling / zero area distortion).
        if (hover.type === "treemap-cell") {
          let target = null;
          if (Number.isInteger(hover.cellIndex) && layout.cells[hover.cellIndex]) {
            target = layout.cells[hover.cellIndex];
          } else if (typeof hover.path === "string") {
            for (let i = layout.cells.length - 1; i >= 0; i--) {
              const c = layout.cells[i];
              if (c.path === hover.path && !!c.isRest === !!hover.isRest && !!c.isDir === !!hover.isDir) {
                target = c;
                break;
              }
            }
          }
          const rect = target
            ? { x: target.x, y: target.y, w: target.w, h: target.h }
            : hover.rect && typeof hover.rect === "object"
              ? hover.rect
              : null;
          if (!rect || !(rect.w > 0 && rect.h > 0)) return;

          const isRest = target ? target.isRest : !!hover.isRest;
          const isNestedDir = target ? target.isDir && target.nested : false;
          const famCol = isRest
            ? pal.borderStrong
            : cellFamilyColor(target || hover, pal.isDark, pal);
          const hue = isRest ? pal.textMeta : VC.hoverColor(famCol, pal.isDark);

          ctx.save();
          // Crisp outline on enclosing subfolder when hovering a nested file or child dir.
          if (target && target.parentIndex > 0 && layout.cells[target.parentIndex]) {
            const parent = layout.cells[target.parentIndex];
            VC.drawCrispRect(ctx, parent.x, parent.y, parent.w, parent.h, {
              strokeStyle: VC.hexWithAlpha(hue, pal.isDark ? 0.62 : 0.55),
              lineWidth: 1.25,
            });
          }

          if (isNestedDir) {
            // Highlight nested folder header softly without veiling its child tiles.
            if (target.headerH > 0) {
              VC.drawCrispRect(ctx, rect.x + 1, rect.y + 1, Math.max(0, rect.w - 2), target.headerH, {
                fillStyle: VC.hexWithAlpha(hue, pal.isDark ? 0.18 : 0.12),
                lineWidth: 0,
              });
            }
            VC.drawCrispRect(ctx, rect.x, rect.y, rect.w, rect.h, {
              strokeStyle: hue,
              lineWidth: 2,
            });
          } else {
            // Leaf file, solid dir, or remainder: luminous surface sheen + sharp 2px natural-hue border.
            VC.drawCrispRect(ctx, rect.x, rect.y, rect.w, rect.h, {
              fillStyle: VC.hexWithAlpha(pal.isDark ? "#ffffff" : hue, pal.isDark ? 0.12 : 0.11),
              strokeStyle: hue,
              lineWidth: 2,
            });
          }
          ctx.restore();
        }
      },

      hitTest(layout, x, y) {
        const cell = lookupHitCell(layout, x, y);
        if (!cell) return null;
        const fileObj =
          cell.fileIndex != null && layout.allFiles && layout.allFiles[cell.fileIndex]
            ? layout.allFiles[cell.fileIndex]
            : null;
        return {
          type: "treemap-cell",
          isDir: cell.isDir,
          isRest: cell.isRest,
          path: cell.path,
          name: cell.name,
          family: cell.family,
          colorLight: cell.colorLight,
          colorDark: cell.colorDark,
          bytes: cell.bytes,
          files: cell.files,
          loc: cell.loc,
          fileIndex: cell.fileIndex,
          gitignored: cell.gitignored,
          mtime: cell.mtime,
          rect: { x: cell.x, y: cell.y, w: cell.w, h: cell.h },
          file: fileObj,
          value: cell.value,
          measure: layout.measure,
          parentPath: cell.parentPath,
          cellIndex: cell.index,
        };
      },
    };
  }

  function makeCompactTreemapPlate(VC) {
    return makeTreemapPlate(VC, "compact");
  }

  function makeFullTreemapPlate(VC) {
    return makeTreemapPlate(VC, "full");
  }

  const VizzDossierPlateTreemap = Object.freeze({
    SIZE_PRESETS,
    nodeWeight,
    squarify,
    findDirNode,
    makeCompactTreemapPlate,
    makeFullTreemapPlate,
  });

  if (typeof module !== "undefined" && module.exports) module.exports = VizzDossierPlateTreemap;
  if (typeof window !== "undefined") window.VizzDossierPlateTreemap = VizzDossierPlateTreemap;
})();
