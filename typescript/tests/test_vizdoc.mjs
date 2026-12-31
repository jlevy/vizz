// Deterministic structural contract tests for VizDoc (typescript/src/vizdoc.js).
// Zero DOM or AtlasViews globals required — verifies standalone extraction readiness.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../..");
const webDir = path.resolve(repoRoot, "typescript/src");
const require = createRequire(import.meta.url);
const VizDoc = require(path.join(webDir, "vizdoc.js"));

function loadLargeRustSample() {
  const base = fs.readFileSync(path.join(__dirname, "fixtures/sample_large.rs"), "utf8");
  const chunks = [];
  for (let i = 0; i < 36; i++) {
    chunks.push(`pub mod segment_${i} {\n${base}\n}\n`);
  }
  return chunks.join("\n");
}

test("VizDoc exports clean standalone API without polluting globalThis", () => {
  assert.equal(globalThis.VizDoc, undefined, "Node require must not pollute globalThis");
  assert.equal(VizDoc.SCHEMA_VERSION, "vizdoc-ir/1");
  assert.equal(VizDoc.TEXT_NODE_MAX_LENGTH, 65536);
  assert.equal(VizDoc.TILE_CSS_HEIGHT, 512);
  assert.equal(typeof VizDoc.buildDisplayList, "function");
  assert.equal(typeof VizDoc.createLodPolicy, "function");
  assert.equal(typeof VizDoc.createSurfaceBudget, "function");
  assert.equal(typeof VizDoc.createRegistry, "function");
  assert.equal(typeof VizDoc.splitTextChunks, "function");
  assert.equal(typeof VizDoc.groupMarkdownSections, "function");
});

test("LodPolicy enforces monotonic physical-pixel transitions and DPR scaling", () => {
  const p2 = VizDoc.createLodPolicy("retina", 2);
  const p1 = VizDoc.createLodPolicy("retina", 1);
  const p3 = VizDoc.createLodPolicy("retina", 3);

  // Same CSS size (2.2 px) resolves differently by DPR:
  // 1x -> 2.2 physPx (sketch), 2x -> 4.4 physPx (blend start), 3x -> 6.6 physPx (full text)
  assert.equal(p1.resolve("prose", 2.2, 1).mode, "sketch");
  assert.equal(p2.resolve("prose", 2.2, 1).mode, "blend");
  assert.equal(p3.resolve("prose", 2.2, 1).mode, "text");

  // Monotonic progression across zoom sweep for every element class
  const order = { omit: 0, sketch: 1, blend: 2, text: 3 };
  for (const cls of VizDoc.ELEMENT_CLASSES) {
    let prevModeRank = -1;
    let prevAlpha = -1;
    for (let z = 0.05; z <= 4.0; z += 0.08) {
      const res = p2.resolve(cls, 2.0, z);
      assert.ok(order[res.mode] >= prevModeRank, `${cls} mode regressed at zoom ${z}`);
      assert.ok(res.textAlpha >= prevAlpha - 1e-9, `${cls} textAlpha regressed at zoom ${z}`);
      prevModeRank = order[res.mode];
      prevAlpha = res.textAlpha;
    }
    assert.equal(prevModeRank, 3, `${cls} never reached full text mode`);
  }

  // Per-element override updates hash and affects only that class
  const hBefore = p2.hash();
  const proseBefore = p2.resolve("prose", 3.0, 1).mode;
  p2.setRule("title", { textPhysPx: 10.0 });
  assert.notEqual(p2.hash(), hBefore);
  assert.equal(p2.resolve("title", 3.0, 1).mode, "sketch");
  assert.equal(p2.resolve("prose", 3.0, 1).mode, proseBefore);
});

test("DisplayList covers Markdown monotonically with frontmatter KPIs, tables, diagrams, and O(log B) line<->Y", () => {
  const sampleMd = [
    "---",
    "status: active",
    "verdict: kept",
    "date: 2026-12-23",
    "bead: fdu-3u4u",
    "---",
    "# VizDoc Architecture",
    "",
    "Opening overview paragraph line one.",
    "Opening overview paragraph line two.",
    "",
    "## Metrics Table",
    "| Scale | Width | Surface |",
    "| --- | ---: | --- |",
    "| L1 | 80px | CardAtlas |",
    "| L3 | 320px | TileRibbon |",
    "",
    "```mermaid",
    "flowchart LR",
    "  A --> B",
    "```",
    "",
    "```rust",
    "pub struct DisplayList {",
    "    pub total_lines: usize,",
    "}",
    "```",
    "",
    "- Bullet item one",
    "- Bullet item two",
    "> Blockquote line",
  ].join("\n");

  const dl = VizDoc.buildDisplayList({ id: "sample.md", kind: "doc", ft: "markdown" }, sampleMd);
  assert.equal(dl.schema, "vizdoc-ir/1");
  assert.equal(dl.complete, true);
  assert.equal(dl.totalLines, sampleMd.split("\n").length);

  // Check monotonic non-overlapping block spans covering lines 1..N
  assert.equal(dl.blocks[0].l0, 1);
  assert.equal(dl.blocks[dl.blocks.length - 1].l1, dl.totalLines);
  for (let i = 1; i < dl.blocks.length; i++) {
    assert.equal(dl.blocks[i].l0, dl.blocks[i - 1].l1 + 1, `gap or overlap at block ${i}`);
  }

  // Verify elevated metadata fields and block kinds
  const kinds = new Set(dl.blocks.map((b) => b.kind));
  for (const expected of ["fm", "h1", "h2", "para", "table", "diagram", "code_fence", "list", "quote"]) {
    assert.ok(kinds.has(expected), `missing expected block kind ${expected}`);
  }
  assert.ok(dl.meta.fields.some((f) => f.key === "status" && f.tone === "ok"));
  assert.ok(dl.meta.fields.some((f) => f.key === "bead" && f.tone === "accent"));

  // Round-trip accuracy of lineToY <-> yToLine across zooms
  for (const zoom of [0.2, 0.5, 1.0, 2.5]) {
    for (let ln = 1; ln <= dl.totalLines; ln++) {
      const y = dl.lineToY(ln, zoom);
      const back = dl.yToLine(y, zoom);
      assert.ok(Math.abs(back - ln) <= 1.01, `line round-trip drifted at ln=${ln}, zoom=${zoom}: got ${back}`);
    }
  }
});

test("DisplayList handles large multi-thousand-line Rust and Markdown files monotonically", () => {
  const rsText = loadLargeRustSample();
  const dl = VizDoc.buildDisplayList({ id: "sample_large.rs", kind: "code", ft: "rust" }, rsText);

  assert.equal(dl.complete, true);
  assert.equal(dl.blocks[0].l0, 1);
  assert.equal(dl.blocks[dl.blocks.length - 1].l1, dl.totalLines);
  assert.ok(dl.meta.stats.symbols > 20, "expected landmark symbols extracted from sample_large.rs");
  assert.ok(dl.totalLines > 5000, "expected multi-thousand-line Rust input");

  // Block range query for a 512px tile returns only a small slice of blocks
  const [sIdx, eIdx] = dl.findBlockRangeForY(1024, 1536, 0.5);
  assert.ok(sIdx >= 0 && eIdx >= sIdx);
  assert.ok(eIdx - sIdx < 20, `tile slice too wide: ${eIdx - sIdx + 1} blocks`);

  // Markdown section grouping for real multi-hundred-line plan spec
  const mdPath = path.join(repoRoot, "docs/specs/plan-2026-12-23-vizdoc-multiscale-document-rendering.md");
  const mdText = fs.readFileSync(mdPath, "utf8");
  const mdDl = VizDoc.buildDisplayList({ id: "vizdoc-plan.md", kind: "doc", ft: "markdown" }, mdText);
  const sections = VizDoc.groupMarkdownSections(mdDl, 128);
  assert.ok(sections.length >= 4, `expected >= 4 128-line sections, got ${sections.length}`);
  assert.equal(sections[0].l0, 1);
  assert.equal(sections[sections.length - 1].l1, mdDl.totalLines);
});

test("SurfaceBudget enforces strict VRAM ceilings and zeroes evicted canvas backing stores", () => {
  const budget = VizDoc.createSurfaceBudget({
    atlasBytes: 1024,
    tileBytes: 512,
    fitBytes: 256,
  });

  const evicted = [];
  const surfaces = [];
  for (let i = 0; i < 6; i++) {
    const mockCanvas = { width: 16, height: 4 }; // 256 bytes each
    surfaces.push(mockCanvas);
    const ok = budget.put("tile", `t${i}`, mockCanvas, 256, (k) => evicted.push(k));
    assert.equal(ok, true);
    assert.ok(budget.stats().tileBytes <= 512, "tile pool exceeded hard VRAM cap");
  }

  // Only the 2 most recent tiles (t4, t5) remain; t0..t3 were evicted and zeroed
  assert.equal(budget.stats().tileCount, 2);
  assert.deepEqual(evicted, ["t0", "t1", "t2", "t3"]);
  for (let i = 0; i < 4; i++) {
    assert.equal(surfaces[i].width, 0);
    assert.equal(surfaces[i].height, 0);
  }
  assert.equal(surfaces[4].width, 16);
  assert.equal(surfaces[5].width, 16);

  // Oversized single surface is refused and zeroed rather than blowing cap
  const giant = { width: 100, height: 100 };
  assert.equal(budget.put("fit", "giant", giant, 4096), false);
  assert.equal(giant.width, 0);
  assert.equal(budget.stats().fitBytes, 0);
});

test("splitTextChunks honors WebKit TEXT_NODE_MAX_LENGTH and preserves UTF-16 surrogate pairs", () => {
  const line = "let x = 42; // 🦀 Rust emoji surrogate pair\n";
  const big = line.repeat(2000); // ~88k UTF-16 code units
  const chunks = VizDoc.splitTextChunks(big, 65536);

  assert.ok(chunks.length >= 2);
  assert.equal(chunks.join(""), big);
  for (const ch of chunks) {
    assert.ok(ch.length <= 65536);
    assert.ok(ch.endsWith("\n"), "ordinary source should split cleanly on newline boundaries");
  }

  // Huge single line with emoji at boundary must not tear a surrogate pair
  const emojiLine = "🦀".repeat(1200); // 2,400 UTF-16 code units
  const eChunks = VizDoc.splitTextChunks(emojiLine, 1025);
  assert.equal(eChunks.join(""), emojiLine);
  for (const ch of eChunks) {
    assert.ok(ch.length <= 1025);
    const last = ch.charCodeAt(ch.length - 1);
    assert.ok(!(last >= 0xd800 && last <= 0xdbff), "split tore a UTF-16 high surrogate");
  }
});

test("DrawBatch reduces ctx.font state switches across batched micro-text lines", () => {
  const batch = VizDoc.createDrawBatch();
  for (let i = 0; i < 200; i++) {
    const style = i % 3;
    batch.push(
      style === 0 ? "700 6px serif" : "400 3.2px serif",
      style === 0 ? "#111" : "#444",
      1,
      "middle",
      "left",
      `line ${i}`,
      4,
      i * 4
    );
  }
  let fontSets = 0;
  let drawCalls = 0;
  const mockCtx = {
    _font: "",
    set font(v) { this._font = v; fontSets++; },
    get font() { return this._font; },
    fillStyle: "",
    globalAlpha: 1,
    textBaseline: "",
    textAlign: "",
    fillText() { drawCalls++; },
  };
  const res = batch.flush(mockCtx);
  assert.equal(drawCalls, 200);
  assert.equal(res.opCount, 200);
  assert.ok(fontSets <= 3, `expected <= 3 font switches for 200 lines, got ${fontSets}`);
});

function createMockSurface(w, h) {
  const ops = { fillRect: 0, fillText: 0, drawImage: 0 };
  const ctx = {
    font: "",
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    globalAlpha: 1,
    shadowColor: "",
    shadowBlur: 0,
    shadowOffsetY: 0,
    textAlign: "left",
    textBaseline: "top",
    save() {},
    restore() {},
    translate() {},
    setTransform() {},
    clearRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    rect() {},
    arc() {},
    clip() {},
    fill() {},
    stroke() {},
    strokeRect() {},
    fillRect() { ops.fillRect++; },
    fillText() { ops.fillText++; },
    drawImage() { ops.drawImage++; },
  };
  return {
    width: w,
    height: h,
    style: {},
    _ops: ops,
    getContext() { return ctx; },
  };
}

test("CardAtlas packs slots, serves cache hits on repeated frames, and clears dangling refs on page eviction", () => {
  // 256x256 page = 262,144 bytes; cap at 524,288 bytes = max 2 pages
  const reg = VizDoc.createRegistry({
    budgetLimits: { atlasBytes: 524288, tileBytes: 1024 * 1024, fitBytes: 512 * 1024 },
    atlasOpts: { pageSize: 256, frameBudgetMs: 100, surfaceFactory: createMockSurface },
  });
  const atlas = reg.getAtlas();
  const dst = createMockSurface(400, 400);
  const dstCtx = dst.getContext("2d");

  let rasterCount = 0;
  const drawCardFn = (c) => {
    rasterCount++;
    c.fillRect(0, 0, 60, 80);
  };

  // Frame 1: cold miss -> rasterized once and blitted
  atlas.beginFrame();
  atlas.drawCard(dstCtx, 0, 0, 60, 80, "doc-a", 1.0, "doc-a|60x80|m1", 2, drawCardFn);
  assert.equal(rasterCount, 1);
  assert.equal(reg.telemetry.atlasMisses, 1);
  assert.equal(reg.telemetry.atlasHits, 0);

  // Frame 2: same key -> pure blit cache hit, zero re-raster
  atlas.beginFrame();
  atlas.drawCard(dstCtx, 10, 10, 60, 80, "doc-a", 1.0, "doc-a|60x80|m1", 2, drawCardFn);
  assert.equal(rasterCount, 1);
  assert.equal(reg.telemetry.atlasHits, 1);

  // Flood slots to force >2 pages and verify page eviction keeps VRAM bounded & cleans slots
  atlas.beginFrame();
  for (let i = 0; i < 18; i++) {
    atlas.drawCard(dstCtx, 0, 0, 80, 90, `flood-${i}`, 1.0, `flood-${i}|80x90|m1`, 2, drawCardFn);
  }
  const tel = reg.getTelemetry();
  assert.ok(tel.budget.atlasBytes <= 524288, `atlasBytes exceeded cap: ${tel.budget.atlasBytes}`);
  assert.ok(tel.atlas.pages <= 2, `expected <= 2 active pages, got ${tel.atlas.pages}`);
  assert.ok(tel.budget.evictions >= 1, "expected at least one LRU atlas page eviction");
});

test("renderFitStrip caches bitmaps in SurfaceBudget and returns exact monotonic geometry", () => {
  const reg = VizDoc.createRegistry({
    budgetLimits: { atlasBytes: 1024 * 1024, tileBytes: 1024 * 1024, fitBytes: 2 * 1024 * 1024 },
  });
  const md = [
    "---",
    "status: active",
    "---",
    "# Main Title",
    "",
    "Paragraph line one.",
    "## Table Section",
    "| A | B |",
    "| --- | --- |",
    "| 1 | 2 |",
    "",
    "```rust",
    "pub fn hello() {}",
    "```",
  ].join("\n");

  const dl = reg.getDisplayList({ id: "spec.md", name: "spec.md", kind: "doc", ft: "markdown" }, md);
  const lod = VizDoc.createLodPolicy("retina", 2);
  const target = createMockSurface(148, 260);

  const g1 = VizDoc.renderFitStrip(target, dl, { isDark: false }, lod, {
    width: 148,
    height: 260,
    dpr: 2,
    registry: reg,
    surfaceFactory: createMockSurface,
  });
  assert.equal(g1.cacheHit, false);
  assert.equal(g1.totalLines, md.split("\n").length);
  assert.ok(g1.contentBottom > g1.contentTop);
  assert.equal(reg.telemetry.fitMisses, 1);

  const g2 = VizDoc.renderFitStrip(target, dl, { isDark: false }, lod, {
    width: 148,
    height: 260,
    dpr: 2,
    registry: reg,
    surfaceFactory: createMockSurface,
  });
  assert.equal(g2.cacheHit, true);
  assert.equal(g2.contentTop, g1.contentTop);
  assert.equal(g2.contentBottom, g1.contentBottom);
  assert.equal(reg.telemetry.fitHits, 1);
  assert.ok(reg.getTelemetry().budget.fitBytes > 0);
});

test("L3 TileCache enforces fixed 512px tile height, <=16 tile ceiling, SurfaceBudget VRAM cap, and hit accounting", () => {
  const rsText = loadLargeRustSample();
  const reg = VizDoc.createRegistry({
    budgetLimits: { atlasBytes: 1024 * 1024, tileBytes: 8 * 1024 * 1024, fitBytes: 512 * 1024 },
  });
  const dl = reg.getDisplayList({ id: "sample_large.rs", name: "sample_large.rs", kind: "code", ft: "rust" }, rsText);
  const lod = VizDoc.createLodPolicy("retina", 2);
  const tileCache = VizDoc.createTileCache(reg, { maxTiles: 6, surfaceFactory: createMockSurface });
  const bucket = VizDoc.quantizeZoomBucket(0.35);

  // Render tile 0 cold, then hit it warm
  const t0a = tileCache.getTile(dl, 0, 260, bucket, { isDark: false }, lod, { dpr: 2 });
  assert.equal(t0a.cacheHit, false);
  assert.equal(t0a.surface.height, VizDoc.TILE_CSS_HEIGHT * 2);
  assert.ok(t0a.surface.height <= 512 * 3, "tile device height exceeded 512 * maxDpr");

  const t0b = tileCache.getTile(dl, 0, 260, bucket, { isDark: false }, lod, { dpr: 2 });
  assert.equal(t0b.cacheHit, true);
  assert.equal(reg.telemetry.tileHits, 1);
  assert.equal(reg.telemetry.tileMisses, 1);

  // Churn across 12 distinct tiles to verify <= maxTiles cap and SurfaceBudget VRAM cap
  for (let ti = 1; ti <= 12; ti++) {
    tileCache.getTile(dl, ti, 260, bucket, { isDark: false }, lod, { dpr: 2 });
    assert.ok(tileCache.activeCount() <= 6, `active tiles exceeded maxTiles: ${tileCache.activeCount()}`);
    assert.ok(reg.getTelemetry().budget.tileBytes <= 8 * 1024 * 1024, "tileBytes exceeded VRAM cap");
  }
  assert.ok(reg.getTelemetry().budget.evictions >= 6);
});

test("L3 renderRetinaTile renders Markdown frontmatter, tables, mermaid diagrams, and code fences losslessly", () => {
  const mdPath = path.join(repoRoot, "docs/specs/plan-2026-12-23-vizdoc-multiscale-document-rendering.md");
  const mdText = fs.readFileSync(mdPath, "utf8");
  const dl = VizDoc.buildDisplayList({ id: "vizdoc-spec.md", name: "vizdoc-spec.md", kind: "doc", ft: "markdown" }, mdText);
  const lod = VizDoc.createLodPolicy("retina", 2);

  const res = VizDoc.renderRetinaTile(dl, 0, 280, 0.45, { isDark: false }, lod, {
    dpr: 2,
    surfaceFactory: createMockSurface,
  });
  assert.ok(res.surface);
  assert.equal(res.surface.width, 280 * 2);
  assert.equal(res.surface.height, VizDoc.TILE_CSS_HEIGHT * 2);
  assert.ok(res.surface._ops.fillText > 20, `expected rich micro-text on tile 0, got ${res.surface._ops.fillText}`);
});

test("buildCoarseFallbackBlocks never emits blocks past totalLines on overlapping spans", () => {
  const dlCode = VizDoc.buildDisplayList({
    id: "overlap.rs",
    name: "overlap.rs",
    kind: "code",
    ft: "rust",
    loc: 10,
    syms: [
      [0, 1, 10, "WholeFile"],
      [2, 10, 10, "TailA"],
      [2, 10, 10, "TailB"],
    ],
  });
  for (const b of dlCode.blocks) {
    assert.ok(b.l0 >= 1 && b.l0 <= 10, `code l0 out of bounds: ${b.l0}`);
    assert.ok(b.l1 >= b.l0 && b.l1 <= 10, `code l1 out of bounds: ${b.l1}`);
  }

  const dlDoc = VizDoc.buildDisplayList({
    id: "overlap.md",
    name: "overlap.md",
    kind: "doc",
    ft: "markdown",
    loc: 8,
    doc: [
      [0, 1, 8, "Title"],
      [1, 8, 8, "SubA"],
      [2, 8, 8, "SubB"],
    ],
  });
  for (const b of dlDoc.blocks) {
    assert.ok(b.l0 >= 1 && b.l0 <= 8, `doc l0 out of bounds: ${b.l0}`);
    assert.ok(b.l1 >= b.l0 && b.l1 <= 8, `doc l1 out of bounds: ${b.l1}`);
  }
});

test("TileCache and renderFitStrip handle SurfaceBudget.put() rejection cleanly without phantom leaks", () => {
  const tinyReg = VizDoc.createRegistry({
    budgetLimits: { atlasBytes: 1024, tileBytes: 100, fitBytes: 100 },
  });
  const dl = tinyReg.getDisplayList(
    { id: "tiny.md", name: "tiny.md", kind: "doc", ft: "markdown" },
    "# Heading\n\nParagraph text.\n"
  );
  const lod = VizDoc.createLodPolicy("retina", 2);

  // TileCache rejects oversized tile -> returns null and leaves activeKeys empty
  const tc = VizDoc.createTileCache(tinyReg, { maxTiles: 4, surfaceFactory: createMockSurface });
  const tileRes = tc.getTile(dl, 0, 260, VizDoc.quantizeZoomBucket(0.4), { isDark: false }, lod, { dpr: 2 });
  assert.equal(tileRes, null);
  assert.equal(tc.activeCount(), 0);
  assert.equal(tinyReg.getTelemetry().budget.tileCount, 0);

  // renderFitStrip blits cleanly and leaves _fitGeoms empty when budget rejects caching
  const target = createMockSurface(148, 240);
  const createdSurfaces = [];
  const geom = VizDoc.renderFitStrip(target, dl, { isDark: false }, lod, {
    width: 148,
    height: 240,
    dpr: 2,
    registry: tinyReg,
    surfaceFactory: (w, h) => {
      const s = createMockSurface(w, h);
      createdSurfaces.push(s);
      return s;
    },
  });
  assert.equal(geom.cacheHit, false);
  assert.equal(tinyReg._fitGeoms.size, 0);
  assert.equal(tinyReg.getTelemetry().budget.fitCount, 0);
  assert.equal(createdSurfaces.length, 1);
  assert.equal(createdSurfaces[0].width, 0);
  assert.equal(createdSurfaces[0].height, 0);
});

test("CardAtlas isolates identical file indices across distinct ds.id datasets and prunes stale mips", () => {
  const savedGlobal = { VizDoc: globalThis.VizDoc, AtlasViews: globalThis.AtlasViews };
  try {
    globalThis.VizDoc = VizDoc;
    delete globalThis.AtlasViews;
    const viewsA = require(path.join(webDir, "atlas_views_a.js"));
    const viewsC = require(path.join(webDir, "atlas_views_c.js"));
    void viewsA;
    void viewsC;

    const A = globalThis.AtlasViews;
    // Patch a fresh mock-backed registry onto A._vizRegistry via _drawVizDocCard's shared registry
    const makeDs = (id, fname) => ({
      id,
      isDag: id === "lean_full",
      groups: { g0: { label: "G0", color: "#2563eb", tier: 0 } },
      zones: { z0: { label: "Z0", color: "#2563eb", rank: 0 } },
      ftPalette: { rust: { label: "Rust", light: "#c25d27", dark: "#f39d69" }, lean: { label: "Lean", light: "#467ced", dark: "#7da8ff" } },
      kindLabels: ["Type", "Fn"],
      kindColors: ["#2563eb", "#0d9488"],
      files: [{ i: 0, n: fname, p: `src/${fname}`, g: "g0", z: "z0", cat: "code", ft: id === "lean_full" ? "lean" : "rust", fam: id === "lean_full" ? "lean" : "rust", loc: 120, sc: 4, in: 1, out: 1, wsi: 0, wsl: 0, l: 0, sh: "leaf", kc: [2, 2], bar: [] }],
      edges: [],
    });

    const dsA = makeDs("fdu_full", "scan.rs");
    const dsB = makeDs("lean_full", "Prelude.lean");
    const dst = createMockSurface(400, 400);
    const dstCtx = dst.getContext("2d");

    // Verify drawLongThumbnail produces distinct DisplayLists for identical f.i across ds.id
    const reg = A._vizRegistry;
    reg.clear();
    const fitA = A.drawLongThumbnail(createMockSurface(148, 220), dsA.files[0], dsA, { isDark: false }, { width: 148, height: 220, surfaceFactory: createMockSurface });
    const fitB = A.drawLongThumbnail(createMockSurface(148, 220), dsB.files[0], dsB, { isDark: false }, { width: 148, height: 220, surfaceFactory: createMockSurface });
    assert.ok(fitA && fitB);
    assert.equal(reg.telemetry.displayListMisses, 2, "distinct ds.id with same f.i must compile distinct DisplayLists");
    assert.equal(reg.telemetry.displayListHits, 0);

    // Verify CardAtlas docKey isolation and stale mip pruning
    const regIso = VizDoc.createRegistry({
      atlasOpts: { pageSize: 256, frameBudgetMs: 100, surfaceFactory: createMockSurface },
    });
    const atlas = regIso.getAtlas();
    const keyA = `${dsA.id}:${dsA.files[0].i}:${dsA.files[0].p}`;
    const keyB = `${dsB.id}:${dsB.files[0].i}:${dsB.files[0].p}`;
    assert.notEqual(keyA, keyB);

    atlas.beginFrame(1.0);
    atlas.drawCard(dstCtx, 0, 0, 60, 80, keyA, 1.0, `${keyA}|60x80|m1`, 2, (c) => c.fillRect(0, 0, 60, 80));
    atlas.drawCard(dstCtx, 70, 0, 60, 80, keyB, 1.0, `${keyB}|60x80|m1`, 2, (c) => c.fillRect(0, 0, 60, 80));
    assert.equal(regIso.telemetry.atlasMisses, 2, "distinct datasets with same file index must not collide in CardAtlas");
    assert.equal(regIso.telemetry.atlasHits, 0);

    // Verify stale mip jobs are pruned per ownerId on beginFrame(nextMipStep, ownerId) (A8 + B1)
    const tightReg = VizDoc.createRegistry({
      atlasOpts: { pageSize: 256, frameBudgetMs: 0, surfaceFactory: createMockSurface },
    });
    const tightAtlas = tightReg.getAtlas();
    tightAtlas.beginFrame(1.0, "plateA");
    for (let i = 0; i < 8; i++) {
      tightAtlas.drawCard(dstCtx, 0, 0, 60, 80, `a:${i}`, 1.0, `a:${i}|m1`, 2, (c) => c.fillRect(0, 0, 60, 80));
    }
    const pendingAfterA = tightAtlas.stats().pending;
    assert.ok(pendingAfterA > 0);
    // Another plate zooming to 2.25 must not discard plateA's pending queue
    tightAtlas.beginFrame(2.25, "plateB");
    assert.equal(tightAtlas.stats().pending, pendingAfterA, "other plate beginFrame must preserve plateA pending jobs");
    for (let i = 0; i < 6; i++) {
      tightAtlas.drawCard(dstCtx, 0, 0, 60, 80, `b:${i}`, 2.25, `b:${i}|m2`, 2, (c) => c.fillRect(0, 0, 60, 80));
    }
    const pendingWithBoth = tightAtlas.stats().pending;
    assert.ok(pendingWithBoth > pendingAfterA, "plateB should enqueue its own pending jobs");
    const pendingBOnly = pendingWithBoth - pendingAfterA;
    // plateA zooming to 2.25 prunes only plateA's stale mip 1.0 jobs, keeping plateB's intact
    tightAtlas.beginFrame(2.25, "plateA");
    assert.equal(tightAtlas.stats().pending, pendingBOnly, "stale mipStep pending jobs for plateA should be pruned without touching plateB");
  } finally {
    if (savedGlobal.VizDoc === undefined) delete globalThis.VizDoc;
    else globalThis.VizDoc = savedGlobal.VizDoc;
    if (savedGlobal.AtlasViews === undefined) delete globalThis.AtlasViews;
    else globalThis.AtlasViews = savedGlobal.AtlasViews;
  }
});

test("Tooltip builders escape HTML metacharacters in repository filenames and labels", () => {
  const savedGlobal = { VizDoc: globalThis.VizDoc, AtlasViews: globalThis.AtlasViews };
  try {
    globalThis.VizDoc = VizDoc;
    delete globalThis.AtlasViews;
    // Clear module cache so views bind fresh onto AtlasViews
    for (const fn of ["atlas_views_a.js", "atlas_views_c.js", "atlas_views_d.js"]) {
      delete require.cache[require.resolve(path.join(webDir, fn))];
    }
    require(path.join(webDir, "atlas_views_a.js"));
    require(path.join(webDir, "atlas_views_c.js"));
    require(path.join(webDir, "atlas_views_d.js"));

    const A = globalThis.AtlasViews;
    assert.equal(typeof A._util.escHtml, "function");
    const payload = '<img src=x onerror=alert(1)>.rs';
    const escaped = A._util.escHtml(payload);
    assert.ok(!escaped.includes("<img"), `expected escaped tag, got ${escaped}`);
    assert.ok(escaped.includes("&lt;img"));

    const ds = {
      id: "xss_test",
      isDag: false,
      groups: { g0: { label: '<b>Grp</b>', color: "#2563eb", tier: 0, desc: "<script>x</script>" } },
      zones: { z0: { label: '<i>Zone</i>', color: "#2563eb", rank: 0, desc: "<svg onload=1>" } },
      ftPalette: { rust: { label: '<img src=1>', light: "#c25d27", dark: "#f39d69" } },
      kindLabels: ['<b>Fn</b>'],
      kindColors: ["#2563eb"],
      files: [{ i: 0, n: payload, p: `src/${payload}`, g: "g0", z: "z0", cat: "code", ft: "rust", fam: "rust", loc: 50, sc: 2, in: 1, out: 0, wsi: 0, wsl: 0, l: 0, sh: "<bad>", kc: [2], bar: [] }],
      edges: [],
    };
    const tip = A._util.fileTip(ds.files[0], ds);
    assert.ok(!tip.html.includes("<img src=1>"), `unescaped famLabel in fileTip: ${tip.html}`);
    assert.ok(!tip.html.includes("<bad>"), `unescaped f.sh in fileTip: ${tip.html}`);
    assert.ok(!tip.html.includes("<b>Fn</b>"), `unescaped kindLabel in fileTip: ${tip.html}`);
  } finally {
    if (savedGlobal.VizDoc === undefined) delete globalThis.VizDoc;
    else globalThis.VizDoc = savedGlobal.VizDoc;
    if (savedGlobal.AtlasViews === undefined) delete globalThis.AtlasViews;
    else globalThis.AtlasViews = savedGlobal.AtlasViews;
  }
});

test("Lean 4 DisplayList parses multi-line docstrings, multi-line strings, inline comments, primed sorry', attributes, and subtype //", () => {
  const leanSrc = [
    "module",
    "public meta import Mathlib.Algebra.Ring.Basic",
    "import all Mathlib.Init",
    "/-!",
    "  # Algebra Module Docstring",
    "  Do not use sorry or theorem fake inside docs",
    "-/",
    "namespace Mathlib.Demo",
    "@[simp]",
    "private noncomputable def evalNorm (x : Nat) : Nat := x",
    "@[simp] theorem inline_attr_thm : True := trivial",
    "@[ext] structure SubtypeBox where",
    "  val : { x : Nat // x > 0 }",
    "protected class HasTower (α : Type*) where",
    "  level : Nat",
    "scoped instance : HasTower Nat := ⟨0⟩",
    "def inlineBlockComment := /- sorry -/ 42",
    'def stringWithSorry := "do not use sorry"',
    "def sorry' := 1",
    "-- note: avoid sorry in finished proofs",
    "theorem primed_thm' (n : Nat) : n = n := by",
    "  sorry",
    "end Mathlib.Demo",
  ].join("\n");

  const dl = VizDoc.buildDisplayList(
    { id: "Mathlib/Demo.lean", name: "Demo.lean", path: "Mathlib/Demo.lean", kind: "code", ft: "lean4" },
    leanSrc
  );
  assert.equal(dl.schema, "vizdoc-ir/1");
  assert.equal(dl.totalLines, 23);
  const allLines = dl.blocks.flatMap((b) => b.lines || []);
  assert.equal(allLines.length, 23);

  assert.equal(allLines[0][1], VizDoc.TINT.KEYWORD); // module
  assert.equal(allLines[1][1], VizDoc.TINT.KEYWORD); // public meta import
  // Multi-line /-! ... -/ docstring lines 4..7 must ALL be COMMENT with zero false alerts/landmarks
  for (const li of [3, 4, 5, 6]) {
    assert.equal(allLines[li][1], VizDoc.TINT.COMMENT, `docstring line ${li + 1} must be COMMENT`);
    assert.equal(allLines[li][2], false, `docstring line ${li + 1} must not be landmark`);
  }
  assert.equal(allLines[8][1], VizDoc.TINT.KEYWORD);  // standalone @[simp]
  assert.equal(allLines[9][1], VizDoc.TINT.FN);       // private noncomputable def
  assert.equal(allLines[9][2], true);
  assert.equal(allLines[10][1], VizDoc.TINT.FN);      // @[simp] theorem inline_attr_thm
  assert.equal(allLines[10][2], true);
  assert.equal(allLines[11][1], VizDoc.TINT.TYPE);    // @[ext] structure SubtypeBox
  assert.equal(allLines[11][2], true);
  assert.equal(allLines[12][1], VizDoc.TINT.PLAIN);   // subtype // must NOT be COMMENT
  assert.equal(allLines[13][1], VizDoc.TINT.TYPE);    // protected class
  assert.equal(allLines[15][1], VizDoc.TINT.FN);      // scoped instance
  assert.equal(allLines[16][1], VizDoc.TINT.FN);      // /- sorry -/ must NOT be ALERT
  assert.equal(allLines[17][1], VizDoc.TINT.FN);      // "do not use sorry" must NOT be ALERT
  assert.equal(allLines[18][1], VizDoc.TINT.FN);      // primed sorry' must NOT be ALERT
  assert.equal(allLines[19][1], VizDoc.TINT.COMMENT); // -- sorry comment must NOT be ALERT
  assert.equal(allLines[21][1], VizDoc.TINT.ALERT);   // real sorry -> ALERT
  assert.equal(allLines[21][2], true);
  assert.equal(dl.meta.stats.alerts, 1, "exactly one real sorry alert expected");
});

test("splitTextChunks preserves ZWJ emoji, Regional Indicator flag parity, long combining runs, surrogate safety, and small maxCodeUnits", () => {
  const family = "👨‍👩‍👧‍👦";
  const accented = "e\u0301";
  const text1 = "a".repeat(1020) + family + "b".repeat(50);
  const chunks1 = VizDoc.splitTextChunks(text1, 1024);
  assert.equal(chunks1.join(""), text1);
  assert.equal(chunks1.length, 2);
  assert.ok(chunks1[1].startsWith(family));

  const text2 = "x".repeat(1023) + accented + "y".repeat(40);
  const chunks2 = VizDoc.splitTextChunks(text2, 1024);
  assert.equal(chunks2.join(""), text2);
  assert.ok(chunks2[1].startsWith(accented));

  // Regional Indicator parity ("🇺🇸".repeat(400) at maxLen = 1026 must never tear a flag pair)
  const flags = "🇺🇸".repeat(400);
  const flagChunks = VizDoc.splitTextChunks(flags, 1026);
  assert.equal(flagChunks.join(""), flags);
  for (const ch of flagChunks) {
    assert.equal(ch.length % 4, 0, `flag chunk length ${ch.length} tore a Regional Indicator pair`);
    assert.ok(ch.startsWith("🇺🇸") && ch.endsWith("🇺🇸"));
  }

  // Long combining-mark cluster (>64 code units) straddling boundary stays whole
  const longCluster = "a" + "\u0301".repeat(80);
  const text3 = "z".repeat(1000) + longCluster + "q".repeat(40);
  const chunks3 = VizDoc.splitTextChunks(text3, 1024);
  assert.equal(chunks3.join(""), text3);
  assert.ok(chunks3[1].startsWith(longCluster), "80-mark combining cluster must stay whole");

  // Single grapheme exceeding maxLen still avoids splitting a UTF-16 surrogate pair
  const hugeEmojiCluster = "👨" + "\u200d👩".repeat(400);
  const hugeChunks = VizDoc.splitTextChunks(hugeEmojiCluster, 1024);
  assert.equal(hugeChunks.join(""), hugeEmojiCluster);
  for (const ch of hugeChunks) {
    const last = ch.charCodeAt(ch.length - 1);
    assert.ok(!(last >= 0xd800 && last <= 0xdbff), "must not end chunk with lone high surrogate");
  }

  // Smaller maxCodeUnits are honored (floored at 2) instead of silently inflating to 1024
  const smallChunks = VizDoc.splitTextChunks("abcdefghij", 4);
  assert.deepEqual(smallChunks, ["abcd", "efgh", "ij"]);
  const tinyEmoji = VizDoc.splitTextChunks("🦀🦀🦀", 3);
  assert.deepEqual(tinyEmoji, ["🦀", "🦀", "🦀"]);
  const floorTwo = VizDoc.splitTextChunks("abcde", 1);
  assert.deepEqual(floorTwo, ["ab", "cd", "e"]);
  // Omitted maxCodeUnits preserves TEXT_NODE_MAX_LENGTH default
  const midText = "x".repeat(2000);
  assert.equal(VizDoc.splitTextChunks(midText).length, 1);
});

test("Full-content stamp invalidates DisplayList, FitStrip, and TileCache on middle-offset same-length edits", () => {
  const reg = VizDoc.createRegistry();
  const baseA = "x".repeat(400) + "ALPHA" + "y".repeat(1595);
  const baseB = "x".repeat(400) + "OMEGA" + "y".repeat(1595);
  assert.equal(baseA.length, baseB.length);

  const dlA = reg.getDisplayList({ id: "big.rs", name: "big.rs", kind: "code", ft: "rust" }, baseA);
  const dlB = reg.getDisplayList({ id: "big.rs", name: "big.rs", kind: "code", ft: "rust" }, baseB);
  assert.notEqual(dlA, dlB, "middle-offset same-length mutation must compile fresh DisplayList");
  assert.notEqual(dlA.contentStamp, dlB.contentStamp);

  // Verify FitStrip & TileCache both treat mutated content as a cache miss (no stale bitmap)
  const lod = VizDoc.createLodPolicy("retina", 2);
  const dst = createMockSurface(148, 240);
  const f1 = VizDoc.renderFitStrip(dst, dlA, { isDark: false }, lod, { width: 148, height: 240, dpr: 2, registry: reg, surfaceFactory: createMockSurface });
  const f2 = VizDoc.renderFitStrip(dst, dlB, { isDark: false }, lod, { width: 148, height: 240, dpr: 2, registry: reg, surfaceFactory: createMockSurface });
  assert.equal(f1.cacheHit, false);
  assert.equal(f2.cacheHit, false, "FitStrip must not serve stale bitmap after content mutation");

  const tc = VizDoc.createTileCache(reg, { maxTiles: 8, surfaceFactory: createMockSurface });
  const zb = VizDoc.quantizeZoomBucket(0.4);
  const t1 = tc.getTile(dlA, 0, 260, zb, { isDark: false }, lod, { dpr: 2 });
  const t2 = tc.getTile(dlB, 0, 260, zb, { isDark: false }, lod, { dpr: 2 });
  assert.equal(t1.cacheHit, false);
  assert.equal(t2.cacheHit, false, "TileCache must not serve stale tile after content mutation");

  // Explicit contentStamp override
  const s1 = reg.getDisplayList({ id: "stamped.md", kind: "doc", ft: "markdown", contentStamp: "v1" }, "# Stamp One\n");
  const s1Hit = reg.getDisplayList({ id: "stamped.md", kind: "doc", ft: "markdown", contentStamp: "v1" }, "# Stamp One\n");
  const s2 = reg.getDisplayList({ id: "stamped.md", kind: "doc", ft: "markdown", contentStamp: "v2" }, "# Stamp Two\n");
  assert.equal(s1, s1Hit);
  assert.notEqual(s1, s2);
});

test("LodPolicy.toJSON() round-trips cleanly through createLodPolicy with identical hash", () => {
  const original = VizDoc.createLodPolicy("retina", 2.5);
  original.setRule("heading", { sketchPhysPx: 1.9, textPhysPx: 4.7 });
  original.setRule("table", { sketchPhysPx: 2.2, textPhysPx: 5.1 });
  const snap = original.toJSON();
  const restored = VizDoc.createLodPolicy(snap);
  assert.equal(restored.hash(), original.hash());
  assert.equal(restored.dpr, 2.5);
  assert.equal(restored.rules.heading.textPhysPx, 4.7);
  assert.equal(restored.rules.table.textPhysPx, 5.1);
});

test("CardAtlas cancelPending() cancels scheduled rAF and double dispose() is idempotent", () => {
  const savedRaf = globalThis.requestAnimationFrame;
  const savedCancel = globalThis.cancelAnimationFrame;
  const cancelledIds = [];
  let nextRafId = 100;
  try {
    globalThis.requestAnimationFrame = () => ++nextRafId;
    globalThis.cancelAnimationFrame = (id) => cancelledIds.push(id);

    const reg = VizDoc.createRegistry({
      atlasOpts: { pageSize: 256, frameBudgetMs: 1, surfaceFactory: createMockSurface },
    });
    const atlas = reg.getAtlas();
    const dst = createMockSurface(256, 256);
    const ctx = dst.getContext("2d");

    atlas.beginFrame(1.0, "plate02");
    for (let i = 0; i < 10; i++) {
      atlas.drawCard(ctx, 0, 0, 60, 80, `k:${i}`, 1.0, `k:${i}|m1`, 2, (c) => {
        if (i === 3) {
          const t0 = performance.now();
          while (performance.now() - t0 < 2) {}
        }
        c.fillRect(0, 0, 60, 80);
      });
    }
    assert.ok(atlas.stats().pending > 0);
    atlas.cancelPending();
    assert.equal(atlas.stats().pending, 0, "cancelPending clears pending queue");
    assert.equal(cancelledIds.length, 1, "cancelPending must invoke cancelAnimationFrame(pumpRafId)");
    assert.ok(atlas.stats().pages > 0, "cancelPending preserves already-rastered atlas pages");

    reg.dispose();
    reg.dispose();
    const tel = reg.getTelemetry();
    assert.equal(tel.displayListCount, 0);
    assert.equal(tel.atlas.pages, 0);
    assert.equal(tel.atlas.slots, 0);
    assert.equal(tel.budget.totalBytes, 0);
  } finally {
    if (savedRaf === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = savedRaf;
    if (savedCancel === undefined) delete globalThis.cancelAnimationFrame;
    else globalThis.cancelAnimationFrame = savedCancel;
  }
});

test("ESM facade vizdoc.mjs exports every single standalone VizDoc symbol", async () => {
  const esm = await import(new URL("../src/vizdoc.mjs", import.meta.url).href);
  assert.equal(esm.SCHEMA_VERSION, "vizdoc-ir/1");
  assert.equal(esm.default, VizDoc);
  const expectedKeys = Object.keys(VizDoc).sort();
  const actualKeys = Object.keys(esm).filter((k) => k !== "default").sort();
  assert.deepEqual(actualKeys, expectedKeys, "vizdoc.mjs named exports must match vizdoc.js 1:1");
});

test("Staged handoff: disposing one TileCache preserves sibling TileCache tiles in shared Registry", () => {
  const reg = VizDoc.createRegistry();
  const lod = VizDoc.createLodPolicy("retina", 2);
  const dlA = reg.getDisplayList({ id: "viewA.md", kind: "doc", ft: "markdown" }, "# View A\n\nBody A.\n");
  const dlB = reg.getDisplayList({ id: "viewB.md", kind: "doc", ft: "markdown" }, "# View B\n\nBody B.\n");
  const cacheA = VizDoc.createTileCache(reg, { maxTiles: 8, surfaceFactory: createMockSurface });
  const cacheB = VizDoc.createTileCache(reg, { maxTiles: 8, surfaceFactory: createMockSurface });
  const zb = VizDoc.quantizeZoomBucket(0.4);

  cacheA.getTile(dlA, 0, 240, zb, { isDark: false }, lod, { dpr: 2 });
  cacheB.getTile(dlB, 0, 240, zb, { isDark: false }, lod, { dpr: 2 });
  assert.equal(reg.budget.stats().tileCount, 2);

  // Disposing view A must release ONLY view A's tiles and preserve view B's tile intact
  cacheA.clear();
  assert.equal(cacheA.activeCount(), 0);
  assert.equal(cacheB.activeCount(), 1);
  assert.equal(reg.budget.stats().tileCount, 1, "sibling TileCache entry must survive peer clear()");
  const hitB = cacheB.getTile(dlB, 0, 240, zb, { isDark: false }, lod, { dpr: 2 });
  assert.equal(hitB.cacheHit, true);

  cacheB.clear();
  assert.equal(reg.budget.stats().tileCount, 0);
});

test("mountTileRibbon & metabrowser plugin adapter handle null loadText, post-dispose guards, and sibling DOM isolation", async () => {
  // Lightweight mock DOM covering mountTileRibbon + metabrowser-plugin-example/index.js
  function makeEl(tag) {
    const el = {
      tagName: String(tag).toUpperCase(),
      className: "",
      style: {},
      children: [],
      parentNode: null,
      scrollTop: 0,
      clientWidth: 260,
      clientHeight: 520,
      offsetHeight: 520,
      textContent: "",
      value: "38",
      attrs: {},
      listeners: new Map(),
      classList: {
        _set: new Set(),
        add(c) { this._set.add(c); },
        remove(c) { this._set.delete(c); },
        contains(c) { return this._set.has(c); },
      },
      setAttribute(k, v) { this.attrs[k] = v; },
      appendChild(child) {
        if (child.parentNode) child.parentNode.removeChild(child);
        child.parentNode = this;
        this.children.push(child);
        return child;
      },
      removeChild(child) {
        const idx = this.children.indexOf(child);
        if (idx >= 0) this.children.splice(idx, 1);
        child.parentNode = null;
        return child;
      },
      replaceChildren(...nodes) {
        for (const c of this.children.slice()) this.removeChild(c);
        for (const n of nodes) this.appendChild(n);
      },
      addEventListener(type, fn) {
        if (!this.listeners.has(type)) this.listeners.set(type, new Set());
        this.listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        const set = this.listeners.get(type);
        if (set) set.delete(fn);
      },
      getBoundingClientRect() { return { left: 0, top: 0, right: 260, bottom: 520, width: 260, height: 520 }; },
      getContext(kind) {
        if (tag === "canvas" && kind === "2d") return createMockSurface(260, 520).getContext("2d");
        return null;
      },
      set innerHTML(_v) {
        for (const c of this.children.slice()) this.removeChild(c);
      },
    };
    return el;
  }

  const saved = {
    document: globalThis.document,
    window: globalThis.window,
    getComputedStyle: globalThis.getComputedStyle,
    VizDoc: globalThis.VizDoc,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
  };
  let rafCount = 0;
  let cancelCount = 0;
  try {
    globalThis.VizDoc = VizDoc;
    globalThis.requestAnimationFrame = () => ++rafCount;
    globalThis.cancelAnimationFrame = () => { cancelCount++; };
    globalThis.window = {
      addEventListener() {},
      removeEventListener() {},
    };
    globalThis.document = {
      documentElement: { dataset: { theme: "light" } },
      createElement: (tag) => makeEl(tag),
    };
    globalThis.getComputedStyle = () => ({ getPropertyValue: () => "" });

    // 1. mountTileRibbon post-dispose guard and sibling DOM preservation (A1)
    const reg = VizDoc.createRegistry();
    const host = makeEl("div");
    const ribbon = VizDoc.mountTileRibbon(host, { registry: reg });
    const dl = reg.getDisplayList({ id: "doc.md", kind: "doc", ft: "markdown" }, "# Hello\n\nWorld.\n");
    ribbon.setDoc(dl);
    assert.ok(reg.budget.stats().tileCount >= 1);

    // Simulate incoming staged view mounting a sibling node into host BEFORE old ribbon disposes
    const sibling = makeEl("div");
    host.appendChild(sibling);
    const rafBeforeDispose = rafCount;
    ribbon.dispose();
    assert.equal(sibling.parentNode, host, "dispose() must preserve sibling replacement nodes");
    assert.equal(reg.budget.stats().tileCount, 0);

    // Post-dispose method calls must be strict no-ops (zero tiles reallocated, zero new rAF)
    ribbon.setDoc(dl);
    ribbon.setZoom(0.6);
    ribbon.resize();
    assert.equal(reg.budget.stats().tileCount, 0, "post-dispose setDoc/setZoom must not reallocate tiles");
    assert.equal(rafCount, rafBeforeDispose, "post-dispose calls must not schedule new rAF");

    // 2. plugins/metabrowser-vizdoc/index.js handles null loadText & sibling isolation (A6)
    const pluginMod = await import(new URL("../../plugins/metabrowser-vizdoc/index.js", import.meta.url).href);
    const views = new Map();
    const mb = { registerView(kind, id, def) { views.set(`${kind}:${id}`, def); } };
    const api = pluginMod.default(mb);
    assert.ok(api && views.has("source:vizdoc-ribbon"));

    const container = makeEl("div");
    const handle = views.get("source:vizdoc-ribbon").render(container, {
      path: "src/empty%25file.lean",
      loadText: async () => null,
    });
    await handle.ready; // Must NOT throw on null loadText
    const nextViewNode = makeEl("div");
    container.appendChild(nextViewNode);
    handle.cancelPending();
    handle.dispose();
    handle.dispose(); // Idempotent
    assert.equal(nextViewNode.parentNode, container, "plugin dispose() must not clear incoming replacement view");
    assert.ok(cancelCount >= 1);
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete globalThis[k];
      else globalThis[k] = v;
    }
  }
});

test("100-cycle soak test across Registry, CardAtlas, FitStrip, and TileCache leaves zero leaked VRAM", () => {
  const reg = VizDoc.createRegistry({
    budgetLimits: { atlasBytes: 4 * 1024 * 1024, tileBytes: 4 * 1024 * 1024, fitBytes: 2 * 1024 * 1024 },
    atlasOpts: { pageSize: 256, frameBudgetMs: 100, surfaceFactory: createMockSurface },
  });
  const tileCache = VizDoc.createTileCache(reg, { maxTiles: 8, surfaceFactory: createMockSurface });
  const lod = VizDoc.createLodPolicy("retina", 2);
  const dst = createMockSurface(200, 300);
  const dstCtx = dst.getContext("2d");

  let peakTotalBytes = 0;
  for (let cycle = 0; cycle < 100; cycle++) {
    const md = `# Cycle ${cycle}\n\n## Section A\n\n` + "Body line of prose.\n".repeat(120);
    const dl = reg.getDisplayList({ id: `soak-${cycle}.md`, name: `soak-${cycle}.md`, kind: "doc", ft: "markdown" }, md);
    reg.getAtlas().beginFrame(1.0, "soak");
    reg.getAtlas().drawCard(dstCtx, 0, 0, 64, 96, `soak-${cycle}`, 1.0, `soak-${cycle}|m1`, 2, (c) => c.fillRect(0, 0, 64, 96));
    VizDoc.renderFitStrip(dst, dl, { isDark: cycle % 2 === 1 }, lod, {
      width: 148,
      height: 240,
      dpr: 2,
      registry: reg,
      surfaceFactory: createMockSurface,
    });
    const zb = VizDoc.quantizeZoomBucket(0.25 + (cycle % 5) * 0.1);
    tileCache.getTile(dl, 0, 260, zb, { isDark: false }, lod, { dpr: 2 });

    const st = reg.budget.stats();
    peakTotalBytes = Math.max(peakTotalBytes, st.totalBytes);
    assert.ok(st.atlasBytes <= st.caps.atlas, `atlas cap exceeded on cycle ${cycle}`);
    assert.ok(st.tileBytes <= st.caps.tile, `tile cap exceeded on cycle ${cycle}`);
    assert.ok(st.fitBytes <= st.caps.fit, `fit cap exceeded on cycle ${cycle}`);
    assert.ok(tileCache.activeCount() <= 8, `tile ceiling exceeded on cycle ${cycle}`);
  }

  assert.ok(peakTotalBytes > 0);
  tileCache.clear();
  reg.dispose();
  assert.equal(tileCache.activeCount(), 0);
  assert.equal(reg.budget.stats().totalBytes, 0, "all GPU VRAM bytes must be zero after dispose()");
  assert.equal(reg.getTelemetry().displayListCount, 0);
});

test("CardAtlas avoids infinite rAF spin loops on frameBudgetMs=0, guarantees forward progress, and stops cleanly on allocation failure", () => {
  const savedRaf = globalThis.requestAnimationFrame;
  const savedCancel = globalThis.cancelAnimationFrame;
  try {
    const rafQueue = [];
    let nextId = 1;
    globalThis.requestAnimationFrame = (cb) => {
      const id = nextId++;
      rafQueue.push({ id, cb, active: true });
      return id;
    };
    globalThis.cancelAnimationFrame = (id) => {
      for (const item of rafQueue) if (item.id === id) item.active = false;
    };

    const dst = createMockSurface(256, 256);
    const ctx = dst.getContext("2d");

    // 1. frameBudgetMs: 0 is non-pumping and never schedules rAF spin loops
    const regZero = VizDoc.createRegistry({
      atlasOpts: { pageSize: 256, frameBudgetMs: 0, surfaceFactory: createMockSurface },
    });
    const atlasZero = regZero.getAtlas();
    atlasZero.beginFrame(1.0, "zero");
    for (let i = 0; i < 10; i++) {
      atlasZero.drawCard(ctx, 0, 0, 60, 80, `z:${i}`, 1.0, `z:${i}|m1`, 2, (c) => c.fillRect(0, 0, 60, 80));
    }
    assert.equal(rafQueue.length, 0, "frameBudgetMs: 0 must not schedule any rAF");

    // 2. Tiny positive frameBudgetMs executes at least 1 job per pump tick until queue drains
    const regTiny = VizDoc.createRegistry({
      atlasOpts: { pageSize: 256, frameBudgetMs: 0.0001, surfaceFactory: createMockSurface },
    });
    const atlasTiny = regTiny.getAtlas();
    let dirtyCalls = 0;
    const onDirty = () => { dirtyCalls++; };
    atlasTiny.beginFrame(1.0, "tiny");
    for (let i = 0; i < 8; i++) {
      atlasTiny.drawCard(
        ctx,
        0,
        0,
        50,
        50,
        `p:${i}`,
        1.0,
        `p:${i}|m1`,
        1,
        (c) => {
          if (i === 3) {
            const t0 = performance.now();
            while (performance.now() - t0 < 2) {}
          }
          c.fillRect(0, 0, 50, 50);
        },
        onDirty
      );
    }
    assert.ok(atlasTiny.stats().pending > 0);
    let ticks = 0;
    while (rafQueue.length > 0 && ticks < 20) {
      const item = rafQueue.shift();
      if (item && item.active) {
        ticks++;
        item.cb();
      }
    }
    assert.equal(atlasTiny.stats().pending, 0, "tiny positive frameBudgetMs must drain pending queue");
    assert.ok(dirtyCalls >= 1 && ticks <= 10, `expected bounded pump ticks, got ticks=${ticks}, dirty=${dirtyCalls}`);

    // 3. Budget too small for a single atlas page never fires onDirty and never schedules rAFs
    rafQueue.length = 0;
    let smallDirty = 0;
    const regTooSmall = VizDoc.createRegistry({
      budgetLimits: { atlasBytes: 1024, tileBytes: 1024, fitBytes: 1024 },
      atlasOpts: { pageSize: 256, frameBudgetMs: 6, surfaceFactory: createMockSurface },
    });
    const atlasTooSmall = regTooSmall.getAtlas();
    atlasTooSmall.beginFrame(1.0, "small");
    for (let i = 0; i < 10; i++) {
      atlasTooSmall.drawCard(ctx, 0, 0, 60, 80, `s:${i}`, 1.0, `s:${i}|m1`, 2, (c) => c.fillRect(0, 0, 60, 80), () => {
        smallDirty++;
      });
    }
    assert.equal(rafQueue.length, 0, "unfit atlas page budget must not schedule rAF");
    assert.equal(smallDirty, 0, "allocation failure must not fire onDirty");

    // 4. Mid-pump allocatePage() failure (surfaceFactory returns null on page 2) stops pumping & never fires onDirty
    rafQueue.length = 0;
    let pagesCreated = 0;
    let failDirty = 0;
    const regMidFail = VizDoc.createRegistry({
      atlasOpts: {
        pageSize: 256,
        frameBudgetMs: 1,
        surfaceFactory: (w, h) => {
          pagesCreated++;
          if (pagesCreated > 1) return null; // page 1 succeeds, page 2 fails!
          return createMockSurface(w, h);
        },
      },
    });
    const atlasMidFail = regMidFail.getAtlas();
    atlasMidFail.beginFrame(1.0, "midfail");
    // Cards 0..3 fill page 1 (each 120x120 at 1x); card 3 burns budget so cards 4..7 go to pendingQueue requiring page 2
    for (let i = 0; i < 8; i++) {
      atlasMidFail.drawCard(
        ctx,
        0,
        0,
        120,
        120,
        `mf:${i}`,
        1.0,
        `mf:${i}|m1`,
        1,
        (c) => {
          if (i === 3) {
            const t0 = performance.now();
            while (performance.now() - t0 < 2) {}
          }
          c.fillRect(0, 0, 120, 120);
        },
        () => {
          failDirty++;
        }
      );
    }
    assert.equal(rafQueue.length, 1, "pending cards should schedule initial pump");
    const firstPump = rafQueue.shift();
    firstPump.cb();
    assert.equal(failDirty, 0, "failed rasterSlot inside schedulePump must not invoke onDirty");
    assert.equal(rafQueue.length, 0, "failed allocatePage inside schedulePump must not re-enqueue rAF");
    assert.equal(atlasMidFail.stats().pending, 0, "pendingQueue must clear after allocation failure");
  } finally {
    if (savedRaf === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = savedRaf;
    if (savedCancel === undefined) delete globalThis.cancelAnimationFrame;
    else globalThis.cancelAnimationFrame = savedCancel;
  }
});

test("LodPolicy rejects non-finite overrides, enforces sketch <= text invariant, and computes live hash on dpr mutation", () => {
  const p = VizDoc.createLodPolicy(
    {
      preset: "retina",
      rampPhysPx: NaN,
      minLinePitchPx: Infinity,
      rules: {
        prose: { sketchPhysPx: NaN, textPhysPx: Infinity },
        heading: { sketchPhysPx: 7.5 }, // exceeds default heading textPhysPx (4.0)
        title: { sketchPhysPx: 6.0, textPhysPx: 2.0 }, // text < sketch
      },
    },
    2
  );
  assert.equal(p.rampPhysPx, VizDoc.LOD_PRESETS.retina.rampPhysPx);
  assert.equal(p.minLinePitchPx, VizDoc.LOD_PRESETS.retina.minLinePitchPx);
  assert.equal(p.rules.prose.sketchPhysPx, VizDoc.LOD_PRESETS.retina.rules.prose.sketchPhysPx);
  assert.equal(p.rules.prose.textPhysPx, VizDoc.LOD_PRESETS.retina.rules.prose.textPhysPx);
  assert.equal(p.rules.heading.sketchPhysPx, 7.5);
  assert.equal(p.rules.heading.textPhysPx, 7.5, "raising sketchPhysPx must bump textPhysPx >= sketchPhysPx");
  assert.equal(p.rules.title.sketchPhysPx, 6.0);
  assert.equal(p.rules.title.textPhysPx, 6.0, "textPhysPx below sketchPhysPx must clamp up to sketchPhysPx");

  // setRule rejects NaN/Infinity and maintains sketch <= text invariant
  p.setRule("prose", { sketchPhysPx: NaN, textPhysPx: -Infinity });
  assert.equal(p.rules.prose.sketchPhysPx, VizDoc.LOD_PRESETS.retina.rules.prose.sketchPhysPx);
  assert.equal(p.rules.prose.textPhysPx, VizDoc.LOD_PRESETS.retina.rules.prose.textPhysPx);

  p.setRule("prose", { sketchPhysPx: 9.0 });
  assert.equal(p.rules.prose.sketchPhysPx, 9.0);
  assert.equal(p.rules.prose.textPhysPx, 9.0, "setRule raising sketchPhysPx must maintain text >= sketch");

  // Mutating policy.dpr directly must immediately update policy.hash() (never stale!)
  const hAt2 = p.hash();
  p.dpr = 3;
  const hAt3 = p.hash();
  assert.notEqual(hAt3, hAt2, "mutating policy.dpr must immediately invalidate hash()");
  assert.ok(hAt3.includes("|3.00|"), `expected live 3.00 dpr in hash, got ${hAt3}`);
  p.dpr = NaN;
  assert.ok(!p.hash().includes("NaN"), `non-finite dpr mutation must clamp safely: ${p.hash()}`);
});

test("renderFitStrip fingerprints custom themes, includes all visual options in cacheKey, supports standalone opts.budget, and handles null getContext", () => {
  const reg = VizDoc.createRegistry();
  const dl = reg.getDisplayList(
    { id: "mod.rs", name: "mod.rs", kind: "code", ft: "rust" },
    "pub fn alpha() {}\npub struct Beta {}\n"
  );
  const lod = VizDoc.createLodPolicy("retina", 2);
  const dst = createMockSurface(148, 240);

  // 1. Distinct custom light themes must never collide in FitStrip or TileCache
  const themeA = { isDark: false, surface: "#ffffff", accent: "#1474b8" };
  const themeB = { isDark: false, surface: "#f0e8d8", accent: "#1474b8" };
  const rA1 = VizDoc.renderFitStrip(dst, dl, themeA, lod, { width: 148, height: 240, dpr: 2, registry: reg, surfaceFactory: createMockSurface });
  const rB1 = VizDoc.renderFitStrip(dst, dl, themeB, lod, { width: 148, height: 240, dpr: 2, registry: reg, surfaceFactory: createMockSurface });
  assert.equal(rA1.cacheHit, false);
  assert.equal(rB1.cacheHit, false, "distinct custom light themes must not collide under 'light'");

  // 2. Changing visual options (isSorry, isCycle, ftTag, symCount, couplingDeg, isDag, footerLeft, footerRight, syms, kindCounts) must miss cache
  const baseOpts = {
    width: 148,
    height: 240,
    dpr: 2,
    registry: reg,
    surfaceFactory: createMockSurface,
    isSorry: false,
    isCycle: false,
    ftTag: "RUST",
    symCount: 2,
    couplingDeg: 3,
    isDag: false,
    footerLeft: "↓1 ↑2",
    footerRight: "1c",
    syms: [[0, 1, 1, "alpha"]],
    kindCounts: [1, 1],
  };
  assert.equal(VizDoc.renderFitStrip(dst, dl, themeA, lod, baseOpts).cacheHit, false);
  assert.equal(VizDoc.renderFitStrip(dst, dl, themeA, lod, baseOpts).cacheHit, true);
  const mutations = [
    { isSorry: true },
    { isCycle: true },
    { ftTag: "TEST" },
    { symCount: 9 },
    { couplingDeg: 25 },
    { isDag: true },
    { footerLeft: "↓9 ↑9" },
    { footerRight: "9c" },
    { syms: [[0, 1, 2, "beta"]] },
    { kindCounts: [5, 0] },
  ];
  for (const patch of mutations) {
    const res = VizDoc.renderFitStrip(dst, dl, themeA, lod, { ...baseOpts, ...patch });
    assert.equal(res.cacheHit, false, `changing ${Object.keys(patch)[0]} must not hit stale FitStrip cache`);
  }

  // 3. Standalone opts.budget (without opts.registry) caches and reuses offscreen bitmaps
  const standaloneBudget = VizDoc.createSurfaceBudget();
  let allocs = 0;
  const factory = (w, h) => {
    allocs++;
    return createMockSurface(w, h);
  };
  const s1 = VizDoc.renderFitStrip(dst, dl, themeA, lod, { width: 148, height: 240, dpr: 2, budget: standaloneBudget, surfaceFactory: factory });
  const s2 = VizDoc.renderFitStrip(dst, dl, themeA, lod, { width: 148, height: 240, dpr: 2, budget: standaloneBudget, surfaceFactory: factory });
  assert.equal(s1.cacheHit, false);
  assert.equal(s2.cacheHit, true, "standalone opts.budget must cache and reuse FitStrip bitmaps");
  assert.equal(allocs, 1, "cache hit must not allocate a second offscreen surface");
  assert.equal(standaloneBudget.stats().fitCount, 1);

  // 4. Null offscreen getContext("2d") falls back cleanly to dst ctx and releases offscreen backing store
  const brokenOffscreens = [];
  const nullOffFactory = (w, h) => {
    const bad = { width: w, height: h, getContext: () => null };
    brokenOffscreens.push(bad);
    return bad;
  };
  const fbRes = VizDoc.renderFitStrip(dst, dl, themeB, lod, { width: 148, height: 240, dpr: 2, budget: standaloneBudget, surfaceFactory: nullOffFactory });
  assert.ok(fbRes && fbRes.cacheHit === false);
  assert.equal(brokenOffscreens.length, 1);
  assert.equal(brokenOffscreens[0].width, 0, "null-context offscreen surface must be released");
  assert.equal(brokenOffscreens[0].height, 0);

  // 5. renderRetinaTile releases backing store when getContext("2d") returns null
  const badTileSurfaces = [];
  const nullTile = VizDoc.renderRetinaTile(dl, 0, 240, 0.4, themeA, lod, {
    dpr: 2,
    surfaceFactory: (w, h) => {
      const bad = { width: w, height: h, getContext: () => null };
      badTileSurfaces.push(bad);
      return bad;
    },
  });
  assert.equal(nullTile, null);
  assert.equal(badTileSurfaces[0].width, 0);
  assert.equal(badTileSurfaces[0].height, 0);
});

test("DisplayList parser handles empty 0-byte files, out-of-range findBlockRangeForY, bare CR, 4-backtick fences, multi-line HTML comments, H5/H6, unclosed mermaid, and multi-line Lean strings", () => {
  // 1. Empty 0-byte file ("") is a complete real document, while null/undefined uses coarse fallback
  const emptyDl = VizDoc.buildDisplayList({ id: "empty.md", kind: "doc", ft: "markdown", loc: 50 }, "");
  assert.equal(emptyDl.complete, true, 'empty string "" must produce complete: true');
  assert.ok(emptyDl.contentStamp.startsWith("full:0:"), `expected full:0 stamp, got ${emptyDl.contentStamp}`);
  assert.equal(emptyDl.meta.byteLen, 0);
  const coarseDl = VizDoc.buildDisplayList({ id: "absent.md", kind: "doc", ft: "markdown", loc: 50 }, null);
  assert.equal(coarseDl.complete, false);
  assert.ok(coarseDl.contentStamp.startsWith("coarse:"));

  // 2. findBlockRangeForY returns [0, -1] when completely out of range
  const shortDl = VizDoc.buildDisplayList({ id: "short.md", kind: "doc", ft: "markdown" }, "# One\n\nTwo.\n");
  assert.deepEqual(shortDl.findBlockRangeForY(-200, -10, 1), [0, -1]);
  assert.deepEqual(shortDl.findBlockRangeForY(0, 0, 1), [0, -1]);
  assert.deepEqual(shortDl.findBlockRangeForY(shortDl.totalBaseH * 1.5, shortDl.totalBaseH * 2, 1), [0, -1]);
  assert.deepEqual(shortDl.findBlockRangeForY(20, 10, 1), [0, -1]);

  // 3. Bare CR (\r) and CRLF (\r\n) line normalization
  const crDl = VizDoc.buildDisplayList({ id: "cr.rs", kind: "code", ft: "rust" }, "fn a() {}\rfn b() {}\r\nfn c() {}");
  assert.equal(crDl.totalLines, 3);
  assert.equal(crDl.meta.stats.symbols, 3);

  // 4. Markdown 4-backtick fences with inner 3-backtick fences, info-string first token, multi-line HTML comments, H5/H6, and unclosed mermaid
  const mdComplex = [
    "# Top",
    "##### Level Five Heading",
    "###### Level Six Heading",
    "<!-- This document follows common-doc-guidelines.md.",
    "See practical-prose guidelines before editing.",
    "-->",
    "````markdown title=\"nested example\"",
    "```rust",
    "fn inside_nested_fence() {}",
    "```",
    "~~~~",
    "````",
    "~~~python linenums=1",
    "def py_fn(): pass",
    "~~~",
    "```mermaid",
    "flowchart LR",
    "  A --> B",
  ].join("\n");
  const mdDl = VizDoc.buildDisplayList({ id: "complex.md", kind: "doc", ft: "markdown" }, mdComplex);
  // Monotonic coverage 1..N
  assert.equal(mdDl.blocks[0].l0, 1);
  assert.equal(mdDl.blocks[mdDl.blocks.length - 1].l1, mdDl.totalLines);
  for (let i = 1; i < mdDl.blocks.length; i++) {
    assert.equal(mdDl.blocks[i].l0, mdDl.blocks[i - 1].l1 + 1);
  }
  // H5/H6 mapped cleanly to kind "h4" with original level preserved
  const h5 = mdDl.blocks.find((b) => b.text === "Level Five Heading");
  const h6 = mdDl.blocks.find((b) => b.text === "Level Six Heading");
  assert.ok(h5 && h5.kind === "h4" && h5.level === 5);
  assert.ok(h6 && h6.kind === "h4" && h6.level === 6);
  // Multi-line HTML comment skipped as spacer, NEVER rendered as prose para
  assert.equal(
    mdDl.blocks.some((b) => b.kind === "para" && String(b.text || "").includes("common-doc-guidelines")),
    false,
    "multi-line HTML comment must be skipped as spacer"
  );
  // 4-backtick fence stayed intact around inner 3-backtick fence and extracted first info token "markdown"
  const fences = mdDl.blocks.filter((b) => b.kind === "code_fence");
  assert.equal(fences.length, 2);
  assert.equal(fences[0].lang, "markdown");
  assert.equal(fences[0].lines.length, 4, "inner ``` and ~~~~ lines must remain inside 4-backtick fence");
  assert.equal(fences[1].lang, "python");
  // Unclosed mermaid fence at EOF increments stats.images++ (not codeBlocks++)
  const diags = mdDl.blocks.filter((b) => b.kind === "diagram");
  assert.equal(diags.length, 1);
  assert.equal(mdDl.meta.stats.images, 1);
  assert.equal(mdDl.meta.stats.codeBlocks, 2);

  // 5. Multi-line Lean string literal does not trigger false sorry alert or false theorem landmark
  const leanMultiStr = [
    'def banner := "line one',
    "  sorry -- inside multiline string",
    "  theorem fake_thm : True := trivial",
    'line four"',
    "theorem real_thm : True := by",
    "  sorry",
  ].join("\n");
  const leanDl = VizDoc.buildDisplayList({ id: "str.lean", kind: "code", ft: "lean4" }, leanMultiStr);
  const lines = leanDl.blocks.flatMap((b) => b.lines || []);
  assert.equal(lines[0][1], VizDoc.TINT.FN);
  assert.equal(lines[1][1], VizDoc.TINT.PLAIN, "sorry inside multi-line Lean string must not be ALERT");
  assert.equal(lines[1][2], false);
  assert.equal(lines[2][1], VizDoc.TINT.PLAIN, "theorem inside multi-line Lean string must not be FN landmark");
  assert.equal(lines[2][2], false);
  assert.equal(lines[3][1], VizDoc.TINT.PLAIN);
  assert.equal(lines[4][1], VizDoc.TINT.FN);
  assert.equal(lines[5][1], VizDoc.TINT.ALERT);
  assert.equal(leanDl.meta.stats.alerts, 1);
});

test("TileCache preserves existing cached tiles on rejected oversized tile and exposes dispose()", () => {
  // Single tile at 200x512@1x = 409,600 bytes; cap at 900,000 bytes fits 2 tiles of 200w, rejects 500w (1,024,000 bytes)
  const reg = VizDoc.createRegistry({
    budgetLimits: { atlasBytes: 1024 * 1024, tileBytes: 900000, fitBytes: 512 * 1024 },
  });
  const dl = reg.getDisplayList({ id: "preserve.rs", kind: "code", ft: "rust" }, "fn main() {}\n".repeat(400));
  const lod = VizDoc.createLodPolicy("retina", 1);
  const tc = VizDoc.createTileCache(reg, { maxTiles: 2, surfaceFactory: createMockSurface });
  const zb = VizDoc.quantizeZoomBucket(0.4);

  const t0 = tc.getTile(dl, 0, 200, zb, { isDark: false }, lod, { dpr: 1 });
  const t1 = tc.getTile(dl, 1, 200, zb, { isDark: false }, lod, { dpr: 1 });
  assert.ok(t0 && t1);
  assert.equal(tc.activeCount(), 2);

  // Oversized tile (> budget.caps.tile) must be rejected WITHOUT evicting t0 or t1!
  const rejected = tc.getTile(dl, 2, 500, zb, { isDark: false }, lod, { dpr: 1 });
  assert.equal(rejected, null);
  assert.equal(tc.activeCount(), 2, "rejected oversized tile must not evict existing cached tiles");
  assert.equal(tc.getTile(dl, 0, 200, zb, { isDark: false }, lod, { dpr: 1 }).cacheHit, true);
  assert.equal(tc.getTile(dl, 1, 200, zb, { isDark: false }, lod, { dpr: 1 }).cacheHit, true);

  assert.equal(typeof tc.dispose, "function");
  tc.dispose();
  assert.equal(tc.activeCount(), 0);
  assert.equal(reg.budget.stats().tileCount, 0);
});

test("mountTileRibbon clears canvas on setDoc(null), works without window, deduplicates hoverLine, and disposes owned registry", () => {
  let clearCount = 0;
  let fillCount = 0;
  function makeSimpleEl(tag) {
    const mockCtx = {
      font: "",
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      globalAlpha: 1,
      textAlign: "left",
      textBaseline: "top",
      save() {},
      restore() {},
      setTransform() {},
      clearRect() { clearCount++; },
      beginPath() {},
      closePath() {},
      moveTo() {},
      lineTo() {},
      rect() {},
      clip() {},
      fill() {},
      stroke() {},
      strokeRect() {},
      fillRect() { fillCount++; },
      fillText() {},
      drawImage() {},
    };
    const el = {
      tagName: String(tag).toUpperCase(),
      className: "",
      style: {},
      children: [],
      parentNode: null,
      scrollTop: 0,
      clientWidth: 260,
      clientHeight: 520,
      width: 0,
      height: 0,
      textContent: "",
      listeners: new Map(),
      classList: {
        _set: new Set(),
        add(c) { this._set.add(c); },
        remove(c) { this._set.delete(c); },
        contains(c) { return this._set.has(c); },
      },
      appendChild(child) {
        if (child.parentNode) child.parentNode.removeChild(child);
        child.parentNode = this;
        this.children.push(child);
        return child;
      },
      removeChild(child) {
        const idx = this.children.indexOf(child);
        if (idx >= 0) this.children.splice(idx, 1);
        child.parentNode = null;
        return child;
      },
      addEventListener(type, fn) {
        if (!this.listeners.has(type)) this.listeners.set(type, new Set());
        this.listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        const s = this.listeners.get(type);
        if (s) s.delete(fn);
      },
      dispatch(type, ev) {
        const s = this.listeners.get(type);
        if (s) for (const fn of s) fn(ev);
      },
      getBoundingClientRect() { return { left: 0, top: 0, right: 260, bottom: 520, width: 260, height: 520 }; },
      getContext() { return tag === "canvas" ? mockCtx : null; },
      set innerHTML(_v) {
        for (const c of this.children.slice()) this.removeChild(c);
      },
    };
    return el;
  }

  const savedDoc = globalThis.document;
  const savedWin = globalThis.window;
  try {
    delete globalThis.window; // Must work cleanly when window is undefined!
    globalThis.document = { createElement: (tag) => makeSimpleEl(tag) };

    const host = makeSimpleEl("div");
    let sfCalls = 0;
    const ribbon = VizDoc.mountTileRibbon(host, {
      surfaceFactory: (w, h) => {
        sfCalls++;
        return createMockSurface(w, h);
      },
    });
    const dl = VizDoc.buildDisplayList({ id: "r.rs", kind: "code", ft: "rust" }, "fn x() {}\n".repeat(40));
    ribbon.setDoc(dl);
    assert.ok(sfCalls >= 1, "mountTileRibbon must forward surfaceFactory to TileCache");

    // Same-line mousemove events must deduplicate hoverLine without redundant re-compositing
    const scroller = host.children[0];
    fillCount = 0;
    scroller.dispatch("mousemove", { clientX: 50, clientY: 10 });
    const fillsAfterFirst = fillCount;
    assert.ok(fillsAfterFirst > 0);
    scroller.dispatch("mousemove", { clientX: 52, clientY: 10 });
    assert.equal(fillCount, fillsAfterFirst, "identical hoverLine mousemove must not trigger redundant composite()");

    // setDoc(null) clears canvas and resets visible tiles
    clearCount = 0;
    ribbon.setDoc(null);
    assert.ok(clearCount >= 1, "setDoc(null) must clear canvas");
    assert.equal(ribbon.getTelemetry().visibleTiles, 0);

    // dispose() cleans up owned registry cleanly without window global
    ribbon.dispose();
  } finally {
    if (savedDoc === undefined) delete globalThis.document;
    else globalThis.document = savedDoc;
    if (savedWin === undefined) delete globalThis.window;
    else globalThis.window = savedWin;
  }
});

test("DisplayList extracts normalized landmarks from symbols, syms, headings, and regex fallback with ±1 dedup and exact half-open EOF lineToY", () => {
  // 1. docDesc.symbols (dossier fdu format) + regex merge + ±1 line dedup
  const pyLines = [
    "# header comment",
    "import os",
    "@dataclass",
    "class ProcessRunner:",
    "    def __init__(self):",
    "        pass",
    "",
    "def helper_only_in_source():",
    "    return 1",
    "",
    "CONST_VAL = 42",
  ];
  const dlPy = VizDoc.buildDisplayList(
    {
      id: "runner.py",
      name: "runner.py",
      kind: "code",
      ft: "python",
      symbols: [
        { n: "ProcessRunner", k: "class", l: 3 }, // ±1 line from regex `class ProcessRunner:` at line 4!
        { n: "__init__", k: "method", l: 5 },
        { n: "CONST_VAL", k: "const", l: 11 },
      ],
    },
    pyLines.join("\n")
  );
  assert.ok(Array.isArray(dlPy.landmarks));
  // Sorted ascending by line
  for (let i = 1; i < dlPy.landmarks.length; i++) {
    assert.ok(dlPy.landmarks[i].line >= dlPy.landmarks[i - 1].line);
  }
  const byName = new Map(dlPy.landmarks.map((lm) => [lm.name, lm]));
  assert.equal(byName.get("ProcessRunner").line, 3);
  assert.equal(byName.get("ProcessRunner").priority, 3);
  assert.equal(byName.get("ProcessRunner").tint, VizDoc.TINT.TYPE);
  // Regex detection on line 4 must be suppressed because explicit symbol exists at line 3 (±1)
  assert.equal(dlPy.landmarks.filter((lm) => lm.line === 4).length, 0, "±1 dedup must suppress duplicate regex landmark");
  assert.equal(byName.get("__init__").priority, 2);
  assert.equal(byName.get("__init__").tint, VizDoc.TINT.FN);
  // Regex-only symbol at line 8 is merged cleanly
  assert.equal(byName.get("helper_only_in_source").line, 8);
  assert.equal(byName.get("helper_only_in_source").priority, 2);
  assert.equal(byName.get("helper_only_in_source").tint, VizDoc.TINT.FN);
  assert.equal(byName.get("CONST_VAL").priority, 1);
  assert.equal(byName.get("CONST_VAL").tint, VizDoc.TINT.KEYWORD);

  // 2. docDesc.syms (atlas tuple format)
  const dlAtlas = VizDoc.buildDisplayList({
    id: "atlas.lean",
    name: "atlas.lean",
    kind: "code",
    ft: "lean4",
    loc: 50,
    isDag: true,
    syms: [
      [0, 5, 12, "RingHom"],
      [1, 15, 25, "evalMap"],
      [4, 30, 32, "sorry"],
      [2, 40, 42, "auxMeta"],
    ],
  });
  assert.deepEqual(
    dlAtlas.landmarks.map((lm) => [lm.line, lm.name, lm.priority, lm.tint]),
    [
      [5, "RingHom", 3, VizDoc.TINT.TYPE],
      [15, "evalMap", 2, VizDoc.TINT.FN],
      [30, "sorry", 3, VizDoc.TINT.ALERT],
      [40, "auxMeta", 1, VizDoc.TINT.KEYWORD],
    ]
  );

  // 3. docDesc.headings (Markdown heading format) + regex H1-H3 merge
  const mdText = "# Intro\n\nBody.\n\n## Details\n\n### Subnote\n";
  const dlMd = VizDoc.buildDisplayList(
    {
      id: "guide.md",
      name: "guide.md",
      kind: "doc",
      ft: "markdown",
      headings: [
        { level: 1, text: "Intro", line: 1 },
        { level: 2, text: "Details", line: 5 },
      ],
    },
    mdText
  );
  assert.deepEqual(
    dlMd.landmarks.map((lm) => [lm.line, lm.name, lm.priority, lm.tint]),
    [
      [1, "Intro", 3, VizDoc.TINT.TYPE],
      [5, "Details", 3, VizDoc.TINT.TYPE],
      [7, "Subnote", 2, VizDoc.TINT.FN],
    ]
  );

  // 4. Exact half-open EOF lineToY on an 8,282-line Python file (zero 1-line shrink at EOF)
  const bigLines = new Array(8282);
  for (let i = 0; i < 8282; i++) {
    bigLines[i] = i % 200 === 0 ? `class Stage${i}:` : i % 40 === 0 ? `def step_${i}(self):` : `    x = ${i}`;
  }
  const bigDl = VizDoc.buildDisplayList({ id: "run_process.py", name: "run_process.py", kind: "code", ft: "python" }, bigLines.join("\n"));
  assert.equal(bigDl.totalLines, 8282);
  const z = 0.20;
  assert.equal(bigDl.lineToY(1, z), 0);
  assert.equal(bigDl.lineToY(8283, z), bigDl.totalBaseH * z);
  const spanTop = bigDl.lineToY(1 + 40, z) - bigDl.lineToY(1, z);
  const spanMid = bigDl.lineToY(4122 + 40, z) - bigDl.lineToY(4122, z);
  const spanEof = bigDl.lineToY(8243 + 40, z) - bigDl.lineToY(8243, z);
  assert.ok(Math.abs(spanTop - 40 * 12.5 * z) < 1e-6);
  assert.ok(Math.abs(spanMid - spanTop) < 1e-6, `mid span drifted: ${spanMid} vs ${spanTop}`);
  assert.ok(Math.abs(spanEof - spanTop) < 1e-6, `EOF span shrunk: ${spanEof} vs ${spanTop}`);
});

test("Prominent symbols render crisply in renderRetinaTile, wide renderFitStrip, and compact 128x200 symbolMap", () => {
  function parseFontPx(fontStr) {
    const m = String(fontStr || "").match(/(\d+(?:\.\d+)?)px/);
    return m ? Number(m[1]) : 10;
  }
  function createCapturingSurface(w, h) {
    const texts = [];
    const ctx = {
      font: "",
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      globalAlpha: 1,
      shadowColor: "",
      shadowBlur: 0,
      shadowOffsetY: 0,
      textAlign: "left",
      textBaseline: "top",
      save() {},
      restore() {},
      translate() {},
      setTransform() {},
      clearRect() {},
      beginPath() {},
      closePath() {},
      moveTo() {},
      lineTo() {},
      rect() {},
      arc() {},
      clip() {},
      fill() {},
      stroke() {},
      strokeRect() {},
      fillRect() {},
      measureText(str) {
        const px = parseFontPx(this.font);
        const mono = /mono/i.test(this.font);
        return { width: String(str || "").length * px * (mono ? 0.60 : 0.50) };
      },
      fillText(text, x, y) {
        texts.push({
          text: String(text),
          x,
          y,
          font: this.font,
          fillStyle: this.fillStyle,
          globalAlpha: this.globalAlpha,
          textAlign: this.textAlign,
        });
      },
      drawImage() {},
    };
    return {
      width: w,
      height: h,
      style: {},
      _texts: texts,
      getContext() { return ctx; },
    };
  }

  const lines = new Array(8282);
  const symbols = [];
  for (let i = 0; i < 8282; i++) {
    if (i % 700 === 10) {
      lines[i] = `class RunnerStage${i}:`;
      symbols.push({ n: `RunnerStage${i}`, k: "class", l: i + 1 });
    } else if (i % 120 === 25) {
      lines[i] = `def execute_step_${i}(ctx):`;
      symbols.push({ n: `execute_step_${i}`, k: "def", l: i + 1 });
    } else {
      lines[i] = `    val = ${i}`;
    }
  }
  const dl = VizDoc.buildDisplayList(
    { id: "run_process.py", name: "run_process.py", kind: "code", ft: "python", symbols },
    lines.join("\n")
  );
  const lod = VizDoc.createLodPolicy("retina", 2);

  // 1. renderRetinaTile at compact 20% zoom draws prominent >= 8px symbol labels without raw-line collision
  const tile = VizDoc.renderRetinaTile(dl, 0, 212, 0.20, { isDark: false }, lod, {
    dpr: 2,
    surfaceFactory: createCapturingSurface,
  });
  const tileTexts = tile.surface._texts;
  const clsDraw = tileTexts.find((t) => t.text.includes("RunnerStage10"));
  const defDraw = tileTexts.find((t) => t.text.includes("execute_step_25"));
  assert.ok(clsDraw, "expected prominent class pill in zoomed tile");
  assert.ok(defDraw, "expected prominent def pill in zoomed tile");
  assert.match(clsDraw.font, /\b(?:8(?:\.\d+)?|9(?:\.\d+)?|10(?:\.\d+)?)px\b/, `expected >= 8px landmark font, got ${clsDraw.font}`);
  // Raw source line `class RunnerStage10:` must not be double-drawn beneath the pill
  assert.equal(
    tileTexts.filter((t) => t.text.includes("RunnerStage10")).length,
    1,
    "landmark line must not be double-drawn under symbol pill"
  );

  // 2. Wide/tall FitStrip (212x560) draws ~25-40 evenly distributed, collision-free (>= 14px) prominent landmarks
  const reg = VizDoc.createRegistry();
  const wideTarget = createCapturingSurface(212, 560);
  const offscreens = [];
  const gWide = VizDoc.renderFitStrip(wideTarget, dl, { isDark: false }, lod, {
    width: 212,
    height: 560,
    dpr: 2,
    registry: reg,
    surfaceFactory: (w, h) => {
      const s = createCapturingSurface(w, h);
      offscreens.push(s);
      return s;
    },
  });
  assert.ok(gWide && gWide.contentBottom > gWide.contentTop);
  const wideLmDraws = offscreens[0]._texts.filter((t) => t.font.includes("8.5px"));
  assert.ok(wideLmDraws.length >= 20, `expected >= 20 prominent FitStrip symbols on 8,282-line file, got ${wideLmDraws.length}`);
  for (let i = 1; i < wideLmDraws.length; i++) {
    assert.ok(wideLmDraws[i].y - wideLmDraws[i - 1].y >= 13.9, `FitStrip landmarks overlapped: gap ${wideLmDraws[i].y - wideLmDraws[i - 1].y}`);
  }
  // Spans from top region to bottom region of the file
  assert.ok(wideLmDraws[0].y < gWide.contentTop + 40, "expected landmark near top of file");
  assert.ok(wideLmDraws[wideLmDraws.length - 1].y > gWide.contentBottom - 40, "expected landmark near bottom of file");

  // showLandmarks: false misses cache and draws zero 8.5px landmark pills
  const gNoLm = VizDoc.renderFitStrip(wideTarget, dl, { isDark: false }, lod, {
    width: 212,
    height: 560,
    dpr: 2,
    registry: reg,
    showLandmarks: false,
    surfaceFactory: (w, h) => {
      const s = createCapturingSurface(w, h);
      offscreens.push(s);
      return s;
    },
  });
  assert.equal(gNoLm.cacheHit, false, "showLandmarks must be part of FitStrip cache key");
  assert.equal(offscreens[1]._texts.filter((t) => t.font.includes("8.5px")).length, 0);

  // 3. Compact hover card (128x200) now switches to legible symbolMap with >= 8.5px names, >= 14px row pitch, and zero < 6px dust
  const smallTarget = createCapturingSurface(128, 200);
  const smallOff = [];
  VizDoc.renderFitStrip(smallTarget, dl, { isDark: false }, lod, {
    width: 128,
    height: 200,
    dpr: 2,
    registry: reg,
    surfaceFactory: (w, h) => {
      const s = createCapturingSurface(w, h);
      smallOff.push(s);
      return s;
    },
  });
  const smallTexts = smallOff[0]._texts;
  const smallSymRows = smallTexts.filter((t) => parseFontPx(t.font) >= 8.5).sort((a, b) => a.y - b.y);
  assert.ok(smallSymRows.length >= 8, `expected >= 8 legible symbolMap rows on 128x200 card, got ${smallSymRows.length}`);
  for (let i = 1; i < smallSymRows.length; i++) {
    assert.ok(smallSymRows[i].y - smallSymRows[i - 1].y >= 14.0, `128x200 symbolMap rows overlapped: gap ${smallSymRows[i].y - smallSymRows[i - 1].y}`);
  }
  const subSix = smallTexts.filter((t) => parseFontPx(t.font) < 6.0);
  assert.equal(subSix.length, 0, `expected zero < 6.0px dust on 128x200 card, found ${subSix.map((t) => `${t.text}@${t.font}`).join(", ")}`);
});

test("Unified mountTileRibbon supports Fit <-> Zoom, constant-height clamped viewport, proportional tracking on 8,282 lines, wheel transitions, and symbol hover pill", () => {
  const strokeRects = [];
  const VIEW_W = 212;
  const VIEW_H = 520;

  function makeRibbonEl(tag) {
    const mockCtx = {
      font: "",
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      globalAlpha: 1,
      shadowColor: "",
      shadowBlur: 0,
      shadowOffsetY: 0,
      textAlign: "left",
      textBaseline: "top",
      save() {},
      restore() {},
      setTransform() {},
      clearRect() {},
      beginPath() {},
      closePath() {},
      moveTo() {},
      lineTo() {},
      rect() {},
      arc() {},
      clip() {},
      fill() {},
      stroke() {},
      strokeRect(x, y, w, h) {
        if (this.lineWidth === 1.5) strokeRects.push({ x, y, w, h });
      },
      fillRect() {},
      fillText() {},
      drawImage() {},
    };
    return {
      tagName: String(tag).toUpperCase(),
      className: "",
      style: {},
      children: [],
      parentNode: null,
      scrollTop: 0,
      clientWidth: VIEW_W,
      clientHeight: VIEW_H,
      width: 0,
      height: 0,
      textContent: "",
      listeners: new Map(),
      classList: {
        _set: new Set(),
        add(c) { this._set.add(c); },
        remove(c) { this._set.delete(c); },
        contains(c) { return this._set.has(c); },
      },
      appendChild(child) {
        if (child.parentNode) child.parentNode.removeChild(child);
        child.parentNode = this;
        this.children.push(child);
        return child;
      },
      removeChild(child) {
        const idx = this.children.indexOf(child);
        if (idx >= 0) this.children.splice(idx, 1);
        child.parentNode = null;
        return child;
      },
      addEventListener(type, fn) {
        if (!this.listeners.has(type)) this.listeners.set(type, new Set());
        this.listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        const s = this.listeners.get(type);
        if (s) s.delete(fn);
      },
      dispatch(type, ev) {
        const s = this.listeners.get(type);
        if (s) for (const fn of s) fn(ev);
      },
      getBoundingClientRect() { return { left: 0, top: 0, right: VIEW_W, bottom: VIEW_H, width: VIEW_W, height: VIEW_H }; },
      getContext() { return tag === "canvas" ? mockCtx : null; },
      set innerHTML(_v) {
        for (const c of this.children.slice()) this.removeChild(c);
      },
    };
  }

  const savedDoc = globalThis.document;
  const savedWin = globalThis.window;
  try {
    delete globalThis.window;
    globalThis.document = { createElement: (tag) => makeRibbonEl(tag) };

    const lines = new Array(8282);
    const symbols = [
      { n: "ProcessRunner", k: "class", l: 100 },
      { n: "_run_stage", k: "def", l: 4200 },
      { n: "finalize_output", k: "def", l: 8100 },
    ];
    for (let i = 0; i < 8282; i++) lines[i] = `    step_${i} = ${i}`;
    const dl = VizDoc.buildDisplayList(
      { id: "run_process.py", name: "run_process.py", kind: "code", ft: "python", symbols },
      lines.join("\n")
    );

    const fitEvents = [];
    const zoomEvents = [];
    const jumpLines = [];
    const host = makeRibbonEl("div");
    const ribbon = VizDoc.mountTileRibbon(host, {
      surfaceFactory: createMockSurface,
      onFitModeChange: (fm) => fitEvents.push(fm),
      onZoomChange: (z) => zoomEvents.push(z),
      onJumpLine: (ln) => jumpLines.push(ln),
    });

    // Default compact zoom is 0.20 and fitMode starts false
    assert.equal(ribbon.getZoom(), 0.20);
    assert.equal(ribbon.isFitMode(), false);

    ribbon.setDoc(dl);
    const scroller = host.children[0];
    const spacer = scroller.children[0];
    const hoverTag = host.children[1];

    // 1. Zoomed mode: proportional scroll tracking + constant-height clamped viewport across 8,282 lines
    const docH = dl.totalBaseH * 0.20;
    const zoomPositions = [1, 2061, 4122, 6182, 8243];
    const zoomFrames = [];
    const scrollTops = [];
    for (const topLine of zoomPositions) {
      strokeRects.length = 0;
      ribbon.setLineWindow({ topLine, bottomLine: topLine + 40, totalLines: 8282 });
      assert.equal(strokeRects.length, 1, `expected 1 viewport frame at topLine=${topLine}`);
      zoomFrames.push(strokeRects[0]);
      scrollTops.push(scroller.scrollTop);
    }

    // Constant viewport height across top, mid, and EOF
    const expectedH = zoomFrames[0].h;
    for (let i = 0; i < zoomFrames.length; i++) {
      const f = zoomFrames[i];
      assert.ok(Math.abs(f.h - expectedH) < 1e-6, `viewport height changed at idx=${i}: ${f.h} vs ${expectedH}`);
      assert.ok(f.y >= 0 && f.y + f.h <= VIEW_H, `viewport overflowed viewH at idx=${i}: y=${f.y}, h=${f.h}`);
      if (i > 0) {
        assert.ok(f.y > zoomFrames[i - 1].y, "blue window must glide monotonically downward");
        assert.ok(scrollTops[i] > scrollTops[i - 1], "ribbon scroller must track proportionally downward");
      }
    }
    assert.equal(scrollTops[0], 0);
    assert.ok(Math.abs(scrollTops[scrollTops.length - 1] - (docH - VIEW_H)) < 1, "EOF scrollTop must reach bottom");
    assert.ok(zoomFrames[0].y <= 1, "top viewport must sit flush at top");
    assert.ok(Math.abs(zoomFrames[zoomFrames.length - 1].y + expectedH + 0.5 - VIEW_H) < 1, "EOF viewport must sit flush at bottom");

    // 2. Oversized line window never overflows viewH
    strokeRects.length = 0;
    ribbon.setLineWindow({ topLine: 1, bottomLine: 8283, totalLines: 8282 });
    assert.equal(strokeRects.length, 1);
    assert.ok(strokeRects[0].y >= 0 && strokeRects[0].y + strokeRects[0].h <= VIEW_H);

    // 3. Switch to Fit mode -> zero scrollbar, constant-height blue window clamped strictly inside [contentTop, contentBottom]
    ribbon.setFitMode(true);
    assert.equal(ribbon.isFitMode(), true);
    assert.deepEqual(fitEvents, [true]);
    assert.equal(spacer.style.height, `${VIEW_H}px`, "Fit mode spacer must equal viewH (no scrollbar)");
    assert.equal(ribbon.getTelemetry().fitMode, true);
    assert.equal(ribbon.getTelemetry().visibleTiles, 0);

    const fitFrames = [];
    for (const topLine of zoomPositions) {
      strokeRects.length = 0;
      ribbon.setLineWindow({ topLine, bottomLine: topLine + 40, totalLines: 8282 });
      assert.equal(strokeRects.length, 1);
      fitFrames.push(strokeRects[0]);
    }
    for (let i = 0; i < fitFrames.length; i++) {
      const f = fitFrames[i];
      assert.ok(Math.abs(f.h - fitFrames[0].h) < 1e-6, `Fit viewport height changed at idx=${i}: ${f.h} vs ${fitFrames[0].h}`);
      assert.ok(f.y >= 20 && f.y + f.h <= VIEW_H - 14, `Fit viewport escaped track at idx=${i}: y=${f.y}, h=${f.h}`);
      if (i > 0) assert.ok(f.y > fitFrames[i - 1].y, "Fit viewport must advance monotonically");
    }

    // 4. Hover pill shows enclosing symbol (`L<line> · def _run_stage`) in Fit mode
    scroller.dispatch("mousemove", { clientX: 80, clientY: Math.round(VIEW_H * 0.55) });
    assert.ok(hoverTag.textContent.includes("def _run_stage"), `expected enclosing symbol in hover pill, got "${hoverTag.textContent}"`);
    // Hover before line 100 shows plain line number
    scroller.dispatch("mousemove", { clientX: 80, clientY: 24 });
    assert.match(hoverTag.textContent, /^L\d+$/);

    // 5. Ctrl/Meta+Wheel zooming IN from Fit mode exits to zoom=0.18 and notifies callbacks
    scroller.dispatch("wheel", { ctrlKey: true, deltaY: -100, clientY: 260, preventDefault() {} });
    assert.equal(ribbon.isFitMode(), false);
    assert.equal(ribbon.getZoom(), 0.18);
    assert.deepEqual(fitEvents, [true, false]);
    assert.deepEqual(zoomEvents, [0.18]);

    // 6. Ctrl/Meta+Wheel zooming OUT past 0.15 automatically enters Fit mode
    ribbon.setZoom(0.16);
    scroller.dispatch("wheel", { metaKey: true, deltaY: 120, clientY: 260, preventDefault() {} });
    assert.equal(ribbon.isFitMode(), true);
    assert.deepEqual(fitEvents, [true, false, true]);

    // 7. setZoom() while in Fit mode exits Fit mode and fires onFitModeChange(false)
    ribbon.setZoom(0.30);
    assert.equal(ribbon.isFitMode(), false);
    assert.equal(ribbon.getZoom(), 0.30);
    assert.deepEqual(fitEvents, [true, false, true, false]);

    // 8. Click in Fit mode jumps proportionally across the whole file
    ribbon.setFitMode(true);
    scroller.dispatch("mousedown", { button: 0, clientY: VIEW_H - 25 });
    assert.ok(jumpLines.length === 1 && jumpLines[0] > 7500, `expected jump near EOF, got ${jumpLines[0]}`);

    ribbon.dispose();
  } finally {
    if (savedDoc === undefined) delete globalThis.document;
    else globalThis.document = savedDoc;
    if (savedWin === undefined) delete globalThis.window;
    else globalThis.window = savedWin;
  }
});

test("Non-Lean files never trigger Lean sorry scanning or render '★ SORRY' alert badge", () => {
  // 1. Non-Lean source containing 'sorry' / 'admit' tokens must NOT be classified as TINT.ALERT
  const pySrc = [
    "def apologize(msg):",
    "    sorry = msg",
    "    admit = True",
    "    return sorry if admit else ''",
  ].join("\n");
  const dlPy = VizDoc.buildDisplayList(
    { id: "apologize.py", name: "apologize.py", kind: "code", ft: "python" },
    pySrc
  );
  assert.equal(dlPy.meta.stats.alerts, 0, "Python file with sorry/admit identifiers must have 0 alerts");
  for (const blk of dlPy.blocks) {
    assert.equal(blk.hasAlert, false);
    for (const entry of blk.lines || []) {
      assert.notEqual(entry[1], VizDoc.TINT.ALERT);
    }
  }

  // 2. Non-Lean FitStrip with alert renders 'ALERT' (or custom alertLabel), NEVER '★ SORRY'
  const texts = [];
  const recCtx = {
    font: "",
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    globalAlpha: 1,
    textAlign: "left",
    textBaseline: "alphabetic",
    shadowColor: "",
    shadowBlur: 0,
    shadowOffsetY: 0,
    save() {},
    restore() {},
    beginPath() {},
    closePath() {},
    rect() {},
    clip() {},
    moveTo() {},
    lineTo() {},
    arcTo() {},
    fill() {},
    stroke() {},
    fillRect() {},
    strokeRect() {},
    clearRect() {},
    setTransform() {},
    scale() {},
    measureText(s) { return { width: String(s || "").length * 6 }; },
    fillText(txt) { texts.push(String(txt)); },
  };
  const fakeCanvas = { width: 160, height: 240, getContext: () => recCtx };
  const lod = VizDoc.createLodPolicy("retina", 1);
  const theme = {
    isDark: false,
    surface: "#ffffff",
    bg: "#f8fafc",
    border: "#cbd5e1",
    borderStrong: "#94a3b8",
    text: "#0f172a",
    textMeta: "#334155",
    textMuted: "#64748b",
    accent: "#1474b8",
    statusError: "#dc2626",
    fontSans: "sans-serif",
    fontSerif: "serif",
    fontMono: "monospace",
  };
  const budget = VizDoc.createSurfaceBudget();

  // Direct draw without cache surfaceFactory by calling renderFitStrip on a mocked canvas
  const pyAlertDl = VizDoc.buildDisplayList(
    { id: "warn.py", name: "warn.py", kind: "code", ft: "python" },
    "def check():\n    return 1\n"
  );
  VizDoc.renderFitStrip(fakeCanvas, pyAlertDl, theme, lod, {
    cssW: 160,
    cssH: 240,
    dpr: 1,
    hasAlert: true,
    budget,
  });
  assert.ok(!texts.includes("★ SORRY"), `Non-Lean alert badge must not render '★ SORRY', got: ${texts.join(", ")}`);
  assert.ok(texts.includes("ALERT"), `Non-Lean alert badge must render 'ALERT', got: ${texts.join(", ")}`);

  // Custom doc.meta.alertLabel overrides default badge
  texts.length = 0;
  const customAlertDl = VizDoc.buildDisplayList(
    { id: "custom.ts", name: "custom.ts", kind: "code", ft: "typescript", alertLabel: "WARN" },
    "export const ok = true;\n"
  );
  VizDoc.renderFitStrip(fakeCanvas, customAlertDl, theme, lod, {
    cssW: 160,
    cssH: 240,
    dpr: 1,
    hasAlert: true,
    budget,
  });
  assert.ok(texts.includes("WARN"), `Expected custom alertLabel 'WARN', got: ${texts.join(", ")}`);
  assert.ok(!texts.includes("★ SORRY"));

  // Lean 4 file with sorry still renders '★ SORRY'
  texts.length = 0;
  const leanDl = VizDoc.buildDisplayList(
    { id: "Main.lean", name: "Main.lean", kind: "code", ft: "lean" },
    "theorem t : True := by\n  sorry\n"
  );
  assert.equal(leanDl.meta.stats.alerts, 1);
  VizDoc.renderFitStrip(fakeCanvas, leanDl, theme, lod, {
    cssW: 160,
    cssH: 240,
    dpr: 1,
    budget,
  });
  assert.ok(texts.includes("★ SORRY"), `Lean sorry alert badge must render '★ SORRY', got: ${texts.join(", ")}`);
});

test("AtlasViews safety helpers: safeCssColor, 100k maxNum without stack overflow, hexA, empty ds.files, pal.isDark fileTip, and guarded buildAdjacency", () => {
  const savedAV = globalThis.AtlasViews;
  const savedDoc = globalThis.document;
  try {
    delete globalThis.AtlasViews;
    delete require.cache[require.resolve("../src/atlas_views_a.js")];
    require("../src/atlas_views_a.js");
    const A = globalThis.AtlasViews;
    const U = A._util;

    // 1. safeCssColor allows valid colors and blocks CSS injection
    assert.equal(U.safeCssColor("#2563eb"), "#2563eb");
    assert.equal(U.safeCssColor("rgb(10, 20, 30)"), "rgb(10, 20, 30)");
    assert.equal(U.safeCssColor("rgba(10, 20, 30, 0.5)"), "rgba(10, 20, 30, 0.5)");
    assert.equal(U.safeCssColor("oklch(0.62 0.14 240)"), "oklch(0.62 0.14 240)");
    assert.equal(U.safeCssColor("var(--accent)"), "var(--accent)");
    assert.equal(
      U.safeCssColor("#2563eb; background: url(https://evil.example)", "currentColor"),
      "currentColor"
    );

    // 2. maxNum handles 100,000 items cleanly without RangeError: Maximum call stack size exceeded
    const big = new Array(100000);
    for (let i = 0; i < big.length; i++) big[i] = { v: i === 77777 ? 987654 : i % 1000 };
    assert.equal(U.maxNum(big, (x) => x.v, 1), 987654);

    // 3. hexA handles 3/4/6/8-digit hex, rgb(...), and invalid inputs safely
    assert.equal(U.hexA("#0f0", 0.5), "rgba(0,255,0,0.5)");
    assert.equal(U.hexA("#2563eb", 0.5), "rgba(37,99,235,0.5)");
    assert.equal(U.hexA("#2563eb80", 1).startsWith("rgba(37,99,235,0.5"), true);
    assert.equal(U.hexA("rgb(12, 34, 56)", 0.5), "rgba(12,34,56,0.5)");
    assert.equal(U.hexA("not-a-color", 0.4), "rgba(100,116,139,0.4)");

    // 4. buildAdjacency guards missing/empty edges and out-of-range file indices
    const badAdj = U.buildAdjacency({
      files: [{ i: 0 }],
      edges: [null, { f: 0, t: 99 }, { f: -1, t: 0 }, { f: 0, t: 0, w: 1 }],
    });
    assert.equal(badAdj.outE[0].length, 1);
    assert.equal(badAdj.inE[0].length, 1);
    assert.deepEqual(U.buildAdjacency({ files: [] }), { inE: [], outE: [] });

    // 5. fileTip honors pal.isDark (not document.documentElement) and blocks CSS color injection
    globalThis.document = {
      documentElement: { getAttribute: () => "light" },
    };
    const ds = {
      isDag: false,
      groups: { core: { label: "Core", color: "#2563eb" } },
      ftPalette: {
        py: {
          label: "Python",
          light: "#111111",
          dark: "#eeeeee; background: url(https://evil.example)",
        },
      },
      kindLabels: ["Fn"],
      kindColors: ["#123456; background: url(https://evil.example)"],
      kindColorsDark: ["#abcdef"],
      files: [
        {
          i: 0, n: "app.py", p: "src/app.py", g: "core", cat: "code", fam: "py", ft: "python",
          loc: 50, sc: 2, in: 1, out: 1, wsi: 0, wsl: 0, l: 0, sh: "nucleus", kc: [2],
        },
      ],
      edges: [],
    };
    const darkTip = U.fileTip(ds.files[0], ds, { isDark: true });
    assert.ok(!darkTip.html.includes("background: url"), `CSS injection leaked into fileTip: ${darkTip.html}`);
    assert.ok(darkTip.html.includes("color:#abcdef"), "fileTip must use pal.isDark=true kindColorsDark over document");
    const lightTip = U.fileTip(ds.files[0], ds, { isDark: false });
    assert.ok(!lightTip.html.includes("background: url"), `CSS injection leaked into light fileTip: ${lightTip.html}`);
    assert.ok(lightTip.html.includes("color:#111111"));

    // 6. All 4 renderers in atlas_views_a.js handle empty ds.files without throwing
    const noopCtx = {
      font: "", fillStyle: "", strokeStyle: "", lineWidth: 1, globalAlpha: 1,
      textAlign: "left", textBaseline: "alphabetic",
      save() {}, restore() {}, beginPath() {}, closePath() {}, rect() {}, clip() {},
      moveTo() {}, lineTo() {}, quadraticCurveTo() {}, bezierCurveTo() {}, arc() {}, arcTo() {},
      fill() {}, stroke() {}, fillRect() {}, strokeRect() {}, fillText() {}, setLineDash() {},
      createRadialGradient() { return { addColorStop() {} }; },
      createLinearGradient() { return { addColorStop() {} }; },
      measureText(s) { return { width: String(s || "").length * 6 }; },
    };
    const emptyDs = { files: [], edges: [], groups: {}, kindLabels: [], kindColors: [], stats: {} };
    const pal = { isDark: false, surface: "#fff", text: "#111", textMuted: "#666", fontSans: "sans-serif", fontMono: "monospace" };
    for (const viewName of ["genome", "bowtie", "tectonics", "pcb"]) {
      const res = A[viewName](noopCtx, 600, 320, emptyDs, {}, pal);
      assert.equal(res.hitTest(50, 50), null, `${viewName} must return clean null hitTest on empty ds.files`);
    }
  } finally {
    if (savedAV === undefined) delete globalThis.AtlasViews;
    else globalThis.AtlasViews = savedAV;
    if (savedDoc === undefined) delete globalThis.document;
    else globalThis.document = savedDoc;
  }
});

test("vz-d92v Code Symbol Map: font-size floor, WCAG AA >= 4.5:1 contrast, rawText=null parity, zero overlap, bounds & CODE_KIND_MAP", () => {
  function parseFontPx(fontStr) {
    const m = String(fontStr || "").match(/(\d+(?:\.\d+)?)px/);
    return m ? Number(m[1]) : 0;
  }

  function parseRgba(str) {
    const s = String(str || "").trim();
    if (s.startsWith("#")) {
      const h = s.slice(1);
      if (h.length === 3 || h.length === 4) {
        return [
          parseInt(h[0] + h[0], 16),
          parseInt(h[1] + h[1], 16),
          parseInt(h[2] + h[2], 16),
          h.length === 4 ? parseInt(h[3] + h[3], 16) / 255 : 1,
        ];
      }
      if (h.length === 6 || h.length === 8) {
        return [
          parseInt(h.slice(0, 2), 16),
          parseInt(h.slice(2, 4), 16),
          parseInt(h.slice(4, 6), 16),
          h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1,
        ];
      }
    }
    const m = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i);
    if (m) {
      return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] !== undefined ? Number(m[4]) : 1];
    }
    throw new Error(`Unparseable color: ${str}`);
  }

  function relLum(r, g, b) {
    const lin = (v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  }

  function wcagContrast(fgStr, globalAlpha, bgHex) {
    const fg = parseRgba(fgStr);
    const bg = parseRgba(bgHex);
    const a = Math.max(0, Math.min(1, fg[3] * (globalAlpha == null ? 1 : globalAlpha)));
    const cr = fg[0] * a + bg[0] * (1 - a);
    const cg = fg[1] * a + bg[1] * (1 - a);
    const cb = fg[2] * a + bg[2] * (1 - a);
    const l1 = relLum(cr, cg, cb);
    const l2 = relLum(bg[0], bg[1], bg[2]);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  function createDetailedCapturingSurface(w, h) {
    const texts = [];
    const ctx = {
      font: "",
      fillStyle: "#000000",
      strokeStyle: "",
      lineWidth: 1,
      globalAlpha: 1,
      shadowColor: "",
      shadowBlur: 0,
      shadowOffsetY: 0,
      textAlign: "left",
      textBaseline: "top",
      save() {},
      restore() {},
      translate() {},
      setTransform() {},
      clearRect() {},
      beginPath() {},
      closePath() {},
      moveTo() {},
      lineTo() {},
      rect() {},
      arc() {},
      clip() {},
      fill() {},
      stroke() {},
      strokeRect() {},
      fillRect() {},
      measureText(str) {
        const px = parseFontPx(this.font) || 8.5;
        const mono = /mono/i.test(this.font);
        return { width: String(str || "").length * px * (mono ? 0.60 : 0.50) };
      },
      fillText(text, x, y) {
        texts.push({
          text: String(text),
          x,
          y,
          font: this.font,
          px: parseFontPx(this.font),
          fillStyle: this.fillStyle,
          globalAlpha: this.globalAlpha,
          textAlign: this.textAlign,
        });
      },
      drawImage() {},
    };
    return {
      width: w,
      height: h,
      style: {},
      _texts: texts,
      getContext() { return ctx; },
    };
  }

  function makeSyntheticCodeFile(totalLines, symCount) {
    const lines = new Array(totalLines).fill("    let step = compute_next();");
    const symbols = [];
    const syms = [];
    for (let i = 0; i < symCount; i++) {
      const ln = Math.max(1, Math.min(totalLines, Math.floor(((i + 0.5) / symCount) * totalLines)));
      const isType = i % 4 === 0;
      const isMod = i % 4 === 1;
      const name = isType ? `EngineType${i}` : isMod ? `StageMod${i}` : `compute_metric_${i}`;
      lines[ln - 1] = isType ? `pub struct ${name} {` : isMod ? `impl Display for ${name} {` : `pub async fn ${name}() -> usize {`;
      symbols.push({ n: name, k: isType ? "struct" : isMod ? "mod" : "function", l: ln });
      syms.push([isType ? 0 : isMod ? 1 : 2, ln, Math.min(totalLines, ln + 4), name]);
    }
    return { text: lines.join("\n"), symbols, syms };
  }

  // 1 & 2. Font-size floor & WCAG AA contrast floor across 30L, 250L, 5000L x 1x/2x DPR x 156x232 & 164x250 x Light/Dark
  let minSymPx = Infinity;
  let minMetaPx = Infinity;
  let minLightContrast = Infinity;
  let minDarkContrast = Infinity;
  let minPrimaryLightContrast = Infinity;
  let minPrimaryDarkContrast = Infinity;

  for (const totalLines of [30, 250, 5000]) {
    const { text, symbols } = makeSyntheticCodeFile(totalLines, 15);
    const dl = VizDoc.buildDisplayList(
      { id: `sample_${totalLines}.rs`, name: `sample_${totalLines}.rs`, kind: "code", ft: "rust", loc: totalLines, symbols },
      text
    );
    for (const [cssW, cssH] of [[156, 232], [164, 250]]) {
      for (const dpr of [1, 2]) {
        for (const isDark of [false, true]) {
          const bgHex = isDark ? "#1b1e27" : "#ffffff";
          const lod = VizDoc.createLodPolicy("retina", dpr);
          const surf = createDetailedCapturingSurface(cssW * dpr, cssH * dpr);
          VizDoc.renderFitStrip(surf, dl, { isDark }, lod, {
            width: cssW,
            height: cssH,
            dpr,
            mode: "symbolMap",
            ftTag: "RUST",
            symCount: symbols.length,
          });

          const draws = surf._texts;
          assert.ok(draws.length > 0, `expected fillText draws for ${totalLines}L ${cssW}x${cssH} @${dpr}x dark=${isDark}`);

          const subSix = draws.filter((d) => d.px < 6.0);
          assert.equal(subSix.length, 0, `found < 6.0px draw: ${JSON.stringify(subSix)}`);

          for (const d of draws) {
            const isSymRow = d.y >= 28 && d.y <= cssH - 20 && d.textAlign === "left";
            if (isSymRow) {
              minSymPx = Math.min(minSymPx, d.px);
              assert.ok(d.px >= 8.5, `symbol name "${d.text}" rendered at ${d.px}px < 8.5px`);
            } else {
              minMetaPx = Math.min(minMetaPx, d.px);
              assert.ok(d.px >= 6.5, `metadata "${d.text}" rendered at ${d.px}px < 6.5px`);
            }
            const cr = wcagContrast(d.fillStyle, d.globalAlpha, bgHex);
            if (isDark) {
              minDarkContrast = Math.min(minDarkContrast, cr);
              if (isSymRow) minPrimaryDarkContrast = Math.min(minPrimaryDarkContrast, cr);
            } else {
              minLightContrast = Math.min(minLightContrast, cr);
              if (isSymRow) minPrimaryLightContrast = Math.min(minPrimaryLightContrast, cr);
            }
            assert.ok(
              cr >= 4.5,
              `WCAG AA contrast failure (${cr.toFixed(2)}:1 < 4.5:1) on "${d.text}" fill=${d.fillStyle} alpha=${d.globalAlpha} bg=${bgHex}`
            );
            if (isSymRow) {
              assert.ok(cr >= 10.0, `primary symbol contrast (${cr.toFixed(2)}:1 < 10:1) on "${d.text}"`);
            }
          }
        }
      }
    }
  }
  assert.ok(minSymPx >= 8.5, `minSymPx=${minSymPx}`);
  assert.ok(minMetaPx >= 6.5, `minMetaPx=${minMetaPx}`);
  assert.ok(minLightContrast >= 4.5 && minDarkContrast >= 4.5);
  assert.ok(minPrimaryLightContrast >= 10.0 && minPrimaryDarkContrast >= 10.0);

  // 3. Non-empty landmark count & rawText === null (coarse) vs 1,000-line complete parity at 1x & 2x DPR
  const parityData = makeSyntheticCodeFile(1000, 15);
  const dlCoarseSymbols = VizDoc.buildDisplayList(
    { id: "parity_sym.rs", name: "parity_sym.rs", kind: "code", ft: "rust", loc: 1000, symbols: parityData.symbols },
    null
  );
  const dlCoarseSyms = VizDoc.buildDisplayList(
    { id: "parity_tup.rs", name: "parity_tup.rs", kind: "code", ft: "rust", loc: 1000, isDag: false, syms: parityData.syms },
    null
  );
  const dlComplete = VizDoc.buildDisplayList(
    { id: "parity_full.rs", name: "parity_full.rs", kind: "code", ft: "rust", loc: 1000, symbols: parityData.symbols },
    parityData.text
  );
  assert.ok(dlCoarseSymbols.blocks.some((b) => b.hasLandmark), "coarse buildDisplayList must map docDesc.symbols into landmark blocks");
  assert.ok(dlCoarseSyms.blocks.some((b) => b.hasLandmark), "coarse buildDisplayList must map docDesc.syms into landmark blocks");

  for (const dpr of [1, 2]) {
    const lod = VizDoc.createLodPolicy("retina", dpr);
    for (const [label, dl] of [["coarse-symbols", dlCoarseSymbols], ["coarse-syms", dlCoarseSyms], ["complete-1000L", dlComplete]]) {
      const surf = createDetailedCapturingSurface(156 * dpr, 232 * dpr);
      VizDoc.renderFitStrip(surf, dl, { isDark: false }, lod, {
        width: 156,
        height: 232,
        dpr,
        mode: "symbolMap",
        ftTag: "RUST",
      });
      const symNames = new Set(
        surf._texts
          .filter((t) => t.px >= 8.5 && t.textAlign === "left")
          .map((t) => t.text)
      );
      assert.ok(
        symNames.size >= 8,
        `expected >= 8 distinct symbol names for ${label} @${dpr}x, got ${symNames.size}: ${Array.from(symNames).join(", ")}`
      );
    }
  }

  // 4. Zero overlap, horizontal bounds [gutterRight, cssW - 6], and 45-char ellipsis truncation
  const longSymName = "very_long_descriptive_symbol_name_that_exceeds";
  assert.ok(longSymName.length >= 45);
  const longSyms = [
    { n: longSymName, k: "function", l: 10 },
    ...Array.from({ length: 14 }, (_, idx) => ({ n: `stage_handler_${idx}`, k: idx % 3 === 0 ? "struct" : "function", l: 25 + idx * 18 })),
  ];
  const dlLong = VizDoc.buildDisplayList(
    { id: "long_names.ts", name: "long_names.ts", kind: "code", ft: "typescript", loc: 320, symbols: longSyms },
    null
  );
  const surfBounds = createDetailedCapturingSurface(156 * 2, 232 * 2);
  const lod2 = VizDoc.createLodPolicy("retina", 2);
  VizDoc.renderFitStrip(surfBounds, dlLong, { isDark: false }, lod2, {
    width: 156,
    height: 232,
    dpr: 2,
    mode: "symbolMap",
    ftTag: "TS",
  });
  const gutterRight = 4 + 16; // px(4) + gutterW(16) = 20
  const bodyDraws = surfBounds._texts.filter((t) => t.y >= 28 && t.y <= 212);
  const symNameRows = bodyDraws.filter((t) => t.px >= 8.5 && t.textAlign === "left").sort((a, b) => a.y - b.y);
  assert.ok(symNameRows.length >= 10, `expected >= 10 rows on 156x232, got ${symNameRows.length}`);
  for (let i = 1; i < symNameRows.length; i++) {
    const gap = symNameRows[i].y - symNameRows[i - 1].y;
    assert.ok(gap >= 14.0, `symbol rows overlapped: y[${i}]-y[${i - 1}] = ${gap.toFixed(2)} < 14.0`);
  }
  for (const d of bodyDraws) {
    assert.ok(
      d.x >= gutterRight && d.x <= 156 - 6,
      `outline draw "${d.text}" x=${d.x} escaped [${gutterRight}, ${156 - 6}]`
    );
  }
  const truncatedDraw = symNameRows.find((r) => r.text.startsWith("very_long"));
  assert.ok(truncatedDraw, "expected 45-char symbol row to be rendered");
  assert.ok(truncatedDraw.text.endsWith("…"), `expected 45-char symbol name to be truncated with '…', got "${truncatedDraw.text}"`);
  assert.ok(truncatedDraw.text.length < longSymName.length, "45-char symbol name must be shortened");
  assert.ok(
    surfBounds._texts.some((t) => /\+\d+ more/.test(t.text) && t.px >= 7.5),
    "expected '+N more' footer row at >= 7.5px when landmarks exceed visible rows"
  );

  // 5. CODE_KIND_MAP Regression (isDag: false)
  const dlKind = VizDoc.buildDisplayList({
    id: "score.rs",
    name: "score.rs",
    kind: "code",
    ft: "rust",
    loc: 140,
    isDag: false,
    syms: [
      [0, 1, 20, "MyStruct"],
      [1, 22, 40, "MyStruct"],
      [2, 45, 90, "compute_score"],
      [4, 95, 120, "test_score"],
    ],
  }, null);
  const byName = new Map(dlKind.landmarks.map((lm) => [`${lm.line}:${lm.name}`, lm]));
  assert.equal(byName.get("1:MyStruct").kind, "type");
  assert.equal(byName.get("1:MyStruct").priority, 3);
  assert.equal(byName.get("22:MyStruct").kind, "mod");
  assert.equal(byName.get("22:MyStruct").priority, 2);
  assert.equal(byName.get("45:compute_score").kind, "fn");
  assert.equal(byName.get("45:compute_score").priority, 2);
  assert.equal(byName.get("95:test_score").kind, "test");
  assert.equal(byName.get("95:test_score").priority, 1);
  assert.notEqual(byName.get("95:test_score").tint, VizDoc.TINT.ALERT);
  assert.equal(dlKind.alertCount, 0);

  // 6. classifyCodeLine improvements + zero-symbol fallback + mode cache-key separation + retina code threshold
  assert.equal(VizDoc.LOD_PRESETS.retina.rules.code.textPhysPx, 7.6);
  const tsSrc = [
    "export interface ScoreConfig {",
    "  limit: number;",
    "}",
    "export type ScoreId = string;",
    "export class ScoreEngine {",
    "  async computeBatch(items: string[]) {",
    "    if (items.length === 0) {",
    "      return [];",
    "    }",
    "    return items;",
    "  }",
    "}",
    "export const DEFAULT_LIMIT = 100;",
    "export async function runPipeline() {",
    "  return true;",
    "}",
    "export function formatScore(v: number) {",
    "  return String(v);",
    "}",
  ].join("\n");
  const dlTs = VizDoc.buildDisplayList({ id: "engine.ts", name: "engine.ts", kind: "code", ft: "typescript" }, tsSrc);
  const tsLmNames = new Set(dlTs.landmarks.map((l) => l.name));
  for (const expected of ["ScoreConfig", "ScoreId", "ScoreEngine", "computeBatch", "DEFAULT_LIMIT", "runPipeline", "formatScore"]) {
    assert.ok(tsLmNames.has(expected), `expected classifyCodeLine/extractLandmarks to find "${expected}", got: ${Array.from(tsLmNames).join(", ")}`);
  }
  assert.equal(tsLmNames.has("if"), false, "control flow 'if (...)' must not be misclassified as a class method");

  const zeroSymDl = VizDoc.buildDisplayList(
    { id: "script.sh", name: "script.sh", kind: "code", ft: "shell" },
    "#!/usr/bin/env bash\nset -euo pipefail\necho 'ready'\n"
  );
  const zeroSurf = createDetailedCapturingSurface(156, 232);
  VizDoc.renderFitStrip(zeroSurf, zeroSymDl, { isDark: false }, VizDoc.createLodPolicy("retina", 1), {
    width: 156,
    height: 232,
    dpr: 1,
    mode: "symbolMap",
    ftTag: "SH",
  });
  assert.ok(zeroSurf._texts.length >= 2, "zero-symbol file must still render readable summary rows");
  for (const d of zeroSurf._texts) {
    assert.ok(d.px >= 6.5, `zero-symbol fallback drew sub-6.5px text: ${d.text}@${d.px}`);
    assert.ok(wcagContrast(d.fillStyle, d.globalAlpha, "#ffffff") >= 4.5);
  }

  // Mode cache-key separation: symbolMap vs fit at identical dimensions must not collide in SurfaceBudget
  const reg = VizDoc.createRegistry();
  const cTarget = createDetailedCapturingSurface(212, 320);
  const g1 = VizDoc.renderFitStrip(cTarget, dlComplete, { isDark: false }, lod2, {
    width: 212,
    height: 320,
    dpr: 2,
    mode: "symbolMap",
    registry: reg,
    surfaceFactory: createDetailedCapturingSurface,
  });
  const g2 = VizDoc.renderFitStrip(cTarget, dlComplete, { isDark: false }, lod2, {
    width: 212,
    height: 320,
    dpr: 2,
    mode: "fit",
    registry: reg,
    surfaceFactory: createDetailedCapturingSurface,
  });
  assert.equal(g1.cacheHit, false);
  assert.equal(g2.cacheHit, false, "mode: 'fit' must miss cache entry stored under mode: 'symbolMap'");
});
