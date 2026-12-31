// Dossier Canvas2D Plates Facade — unites Band 1 Treemap, Band 2-3 Arch/Terrain,
// Band 4-5 Contact Sheet/Loom, and all 5 Alternate Lens Modules (A1, A2, B, C, D)
// into one UMD/CJS entrypoint (`window.VizzDossierPlates` / `module.exports`, 17 plates total).
(function () {
  "use strict";

  const hasReq = typeof require === "function" && typeof module !== "undefined" && !!module.exports;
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

  const Arch = loadOptional("./dossier_plates_arch.js", "VizzDossierPlatesArch");
  const Code = loadOptional("./dossier_plates_code.js", "VizzDossierPlatesCode");
  const Treemap = loadOptional("./dossier_plate_treemap.js", "VizzDossierPlateTreemap");
  const LensesA1 = loadOptional("./dossier_plates_lenses_a1.js", "VizzDossierPlatesLensesA1");
  const LensesA2 = loadOptional("./dossier_plates_lenses_a2.js", "VizzDossierPlatesLensesA2");
  const LensesB = loadOptional("./dossier_plates_lenses_b.js", "VizzDossierPlatesLensesB");
  const LensesC = loadOptional("./dossier_plates_lenses_c.js", "VizzDossierPlatesLensesC");
  const LensesD = loadOptional("./dossier_plates_lenses_d.js", "VizzDossierPlatesLensesD");

  const POSTURE_COLORS = (Arch && Arch.POSTURE_COLORS) || Object.freeze({
    light: Object.freeze({ "essential-core": "#157a4c", "clean-piercing": "#007e8c", "possible-accidental": "#c45d14", "boundary-friction": "#c93b2b", "transitional-overlap": "#6b57c7", "verification-gap": "#a66d08", "structural-note": "#4e647a" }),
    dark: Object.freeze({ "essential-core": "#4fd18e", "clean-piercing": "#2ec9d6", "possible-accidental": "#f3a74d", "boundary-friction": "#f27468", "transitional-overlap": "#b493f5", "verification-gap": "#e6b84c", "structural-note": "#8fa8c2" }),
  });
  const MATURITY_COLORS = (Arch && Arch.MATURITY_COLORS) || Object.freeze({
    light: Object.freeze({ "alpha-verified": "#0277bd", production: "#157a4c", beta: "#00898f", "contract-only": "#c46d12", prototype: "#7c54c7", sandbox: "#5e7180", drifting: "#c93b2b", unwired: "#a83a6d", unknown: "#77808a" }),
    dark: Object.freeze({ "alpha-verified": "#5caef3", production: "#4cd48d", beta: "#2ecad0", "contract-only": "#f3a74d", prototype: "#b493f5", sandbox: "#95a8b8", drifting: "#f27468", unwired: "#ec7db0", unknown: "#9ea8b3" }),
  });
  const SEAM_COLORS = (Arch && Arch.SEAM_COLORS) || Object.freeze({
    light: Object.freeze({ "declared-seam": "#0277bd", "clean-piercing": "#008b8f", "private-piercing": "#c93b2b", "fuzzy-piercing": "#c46d12", external: "#6e56cf" }),
    dark: Object.freeze({ "declared-seam": "#5caef3", "clean-piercing": "#2ecad0", "private-piercing": "#f27468", "fuzzy-piercing": "#f3a74d", external: "#a89bff" }),
  });
  const ROLE_COLORS = Object.freeze({
    light: Object.freeze({ "authored-source": "#0285d5", test: "#9055ce", doc: "#0070b6", "config-ci": "#cc5121", fixture: "#00999c", "generated-harness": "#6d767e" }),
    dark: Object.freeze({ "authored-source": "#5caef3", test: "#b386ec", doc: "#2c98eb", "config-ci": "#ed845f", fixture: "#00c6ca", "generated-harness": "#a4acb7" }),
  });
  const COUPLING_RAMPS = Object.freeze({ light: ["#7b848e", "#008491", "#b87408", "#cc5121", "#c93b2b"], dark: ["#8f99a4", "#2ec9d6", "#f0b443", "#ed845f", "#f27468"] });
  const RECENCY_RAMPS = Object.freeze({ light: ["#8a94a0", "#7d8790", "#8e8474", "#ab7d3c", "#c67614", "#cc5121"], dark: ["#6b7684", "#7e8a98", "#998f7c", "#c4984e", "#e39f38", "#f38042"] });
  const _idxCache = new WeakMap();

  function getIdx(dossier) {
    if (!dossier || typeof dossier !== "object") return { pkgById: new Map(), roleById: new Map(), minTs: 0, maxTs: 0 };
    let idx = _idxCache.get(dossier);
    if (idx) return idx;
    const pkgById = new Map((dossier.packages || []).filter(Boolean).map((p) => [p.id, p]));
    const roleById = new Map((dossier.roles || []).filter(Boolean).map((r) => [r.id, r]));
    let minTs = Infinity, maxTs = -Infinity;
    for (const f of dossier.files || []) if (f && Number.isFinite(f.modTs) && f.modTs > 0) { if (f.modTs < minTs) minTs = f.modTs; if (f.modTs > maxTs) maxTs = f.modTs; }
    _idxCache.set(dossier, (idx = { pkgById, roleById, minTs: Number.isFinite(minTs) ? minTs : 0, maxTs: Number.isFinite(maxTs) ? maxTs : 0 }));
    return idx;
  }

  function resolveFileColor(file, axis, isDark, dossier) {
    if (Code && typeof Code.resolveFileColor === "function") return Code.resolveFileColor(file, axis, isDark, dossier);
    if (Arch && typeof Arch.resolveFileColor === "function") return Arch.resolveFileColor(file, axis, isDark, dossier);
    const mode = isDark ? "dark" : "light", fb = isDark ? "#9aa3ae" : "#6d767e", key = axis || "filetype";
    const fam = (x) => (x && (isDark ? x.colorDark || x.colorLight : x.colorLight || x.colorDark)) || fb;
    if (!file || key === "family" || key === "filetype") return fam(file);
    const idx = getIdx(dossier), pkg = file.packageId ? idx.pkgById.get(file.packageId) : null;
    if (key === "role") { const ri = idx.roleById.get(file.role); return ri ? fam(ri) : ROLE_COLORS[mode][file.role] || fb; }
    if (key === "maturity") return MATURITY_COLORS[mode][file.maturity || (pkg && pkg.maturity) || "unknown"] || MATURITY_COLORS[mode].unknown;
    if (key === "coupling") {
      const r = COUPLING_RAMPS[mode], t = Number(file.tangleIndex) || 0, deg = (Number(file.inCode) || 0) + (Number(file.outCode) || 0);
      return t >= 16 ? r[4] : t >= 9 ? r[3] : t >= 3 || deg >= 8 ? r[2] : deg > 0 ? r[1] : r[0];
    }
    if (key === "recency" || key === "age") {
      const r = RECENCY_RAMPS[mode], ts = file.modTs;
      if (!Number.isFinite(ts) || ts <= 0 || idx.maxTs <= idx.minTs) return Number.isFinite(ts) && ts > 0 ? r[3] : r[0];
      return r[Math.min(r.length - 1, Math.floor(Math.max(0, Math.min(1, (ts - idx.minTs) / (idx.maxTs - idx.minTs))) * (r.length - 0.001)))];
    }
    return fam(file);
  }

  function registerDossierPlates(registry, deps) {
    if (!registry || typeof registry.register !== "function") throw new TypeError("registerDossierPlates requires a PlateRegistry instance");
    const d = deps && typeof deps === "object" ? deps : {};
    const VC = d.VizCanvas || (typeof window !== "undefined" ? window.VizCanvas : null);
    const VD = d.VizDoc || (typeof window !== "undefined" ? window.VizDoc : null);
    if (!VC) throw new Error("registerDossierPlates requires VizCanvas dependency");

    const archMod = d.Arch || Arch || (typeof window !== "undefined" ? window.VizzDossierPlatesArch : null);
    const codeMod = d.Code || Code || (typeof window !== "undefined" ? window.VizzDossierPlatesCode : null);
    const treemapMod = d.Treemap !== undefined
      ? d.Treemap
      : (Treemap || (typeof window !== "undefined" ? window.VizzDossierPlateTreemap : null));
    const a1Mod = d.LensesA1 !== undefined
      ? d.LensesA1
      : (LensesA1 || (typeof window !== "undefined" ? window.VizzDossierPlatesLensesA1 : null));
    const a2Mod = d.LensesA2 !== undefined
      ? d.LensesA2
      : (LensesA2 || (typeof window !== "undefined" ? window.VizzDossierPlatesLensesA2 : null));
    const bMod = d.LensesB !== undefined
      ? d.LensesB
      : (LensesB || (typeof window !== "undefined" ? window.VizzDossierPlatesLensesB : null));
    const cMod = d.LensesC !== undefined
      ? d.LensesC
      : (LensesC || (typeof window !== "undefined" ? window.VizzDossierPlatesLensesC : null));
    const dMod = d.LensesD !== undefined
      ? d.LensesD
      : (LensesD || (typeof window !== "undefined" ? window.VizzDossierPlatesLensesD : null));

    if (!archMod || !codeMod) throw new Error("registerDossierPlates requires VizzDossierPlatesArch and VizzDossierPlatesCode");

    const plates = [
      archMod.makeArchBlueprintPlate(VC),
      archMod.makeComplexityTerrainPlate(VC),
      codeMod.makeMnemonicWallPlate(VC, VD),
      codeMod.makeBowTieLoomPlate(VC),
    ];

    if (
      treemapMod &&
      typeof treemapMod.makeCompactTreemapPlate === "function" &&
      typeof treemapMod.makeFullTreemapPlate === "function"
    ) {
      plates.push(
        treemapMod.makeCompactTreemapPlate(VC),
        treemapMod.makeFullTreemapPlate(VC)
      );
    }

    if (a1Mod) {
      if (typeof a1Mod.makeCouplingMatrixPlate === "function") plates.push(a1Mod.makeCouplingMatrixPlate(VC));
      if (typeof a1Mod.makePcbBackplanePlate === "function") plates.push(a1Mod.makePcbBackplanePlate(VC));
    }
    if (a2Mod) {
      if (typeof a2Mod.makeGeologicalTectonicsPlate === "function") plates.push(a2Mod.makeGeologicalTectonicsPlate(VC));
      if (typeof a2Mod.makeSubsystemXrayMultiplesPlate === "function") plates.push(a2Mod.makeSubsystemXrayMultiplesPlate(VC));
    }
    if (bMod) {
      if (typeof bMod.makeKaryotypeGenomePlate === "function") plates.push(bMod.makeKaryotypeGenomePlate(VC));
      if (typeof bMod.makeItolRadialTreePlate === "function") plates.push(bMod.makeItolRadialTreePlate(VC));
    }
    if (cMod) {
      if (typeof cMod.makeWatershedBasinPlate === "function") plates.push(cMod.makeWatershedBasinPlate(VC));
      if (typeof cMod.makeRadialHivePlotPlate === "function") plates.push(cMod.makeRadialHivePlotPlate(VC));
      if (typeof cMod.makeSubsystemMiniRiversPlate === "function") plates.push(cMod.makeSubsystemMiniRiversPlate(VC));
    }
    if (dMod) {
      if (typeof dMod.makeVertebralSpinePlate === "function") plates.push(dMod.makeVertebralSpinePlate(VC));
      if (typeof dMod.makeChronicleStrataPlate === "function") plates.push(dMod.makeChronicleStrataPlate(VC));
    }

    return plates.map((p) => registry.register(p, { replace: true }));
  }

  function getVizDocTelemetry(registryOverride) {
    const codeMod = Code || (typeof window !== "undefined" ? window.VizzDossierPlatesCode : null);
    if (codeMod && typeof codeMod.getVizDocTelemetry === "function") return codeMod.getVizDocTelemetry(registryOverride);
    return null;
  }

  const VizzDossierPlates = Object.freeze({
    POSTURE_COLORS,
    MATURITY_COLORS,
    SEAM_COLORS,
    resolveFileColor,
    registerDossierPlates,
    getVizDocTelemetry,
    squarify: Treemap ? Treemap.squarify : null,
    findDirNode: Treemap ? Treemap.findDirNode : null,
    makeCompactTreemapPlate: Treemap ? Treemap.makeCompactTreemapPlate : null,
    makeFullTreemapPlate: Treemap ? Treemap.makeFullTreemapPlate : null,
  });
  if (typeof module !== "undefined" && module.exports) module.exports = VizzDossierPlates;
  if (typeof window !== "undefined") window.VizzDossierPlates = VizzDossierPlates;
})();
