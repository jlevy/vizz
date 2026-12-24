// Strict genuine-ESM (`module: "NodeNext"`, `.mts`) consumer contract suite for @vizz/web-kit.
// Verifies every subpath and barrel resolves through `.d.mts` conditional `"import"` types
// with zero `FalseCJS` ("Masquerading as CJS") phantom `.default` leakage.

import WebKit, {
  VizDoc as BarrelVizDoc,
  VizCanvas as BarrelVizCanvas,
  AtlasShell as BarrelAtlasShell,
  PlateRegistry as BarrelPlateRegistry,
  CodeRiver as BarrelCodeRiver,
  TooltipDock as BarrelTooltipDock,
  CanvasMotion as BarrelCanvasMotion,
  type WebKitModule,
  type PlateRegistryModule as BarrelPlateRegistryModule,
  type PlateSurfaceLike as BarrelPlateSurfaceLike,
  type PlateDefinition as BarrelPlateDefinition,
  type RegisteredPlateDescriptor as BarrelRegisteredPlateDescriptor,
  type DefaultPlateCatalogEntry as BarrelDefaultPlateCatalogEntry,
  type RegisterPlateOptions as BarrelRegisterPlateOptions,
  type PlateListFilter as BarrelPlateListFilter,
  type PlateImplementationHooks as BarrelPlateImplementationHooks,
  type RegisterDefaultDescriptorsOptions as BarrelRegisterDefaultDescriptorsOptions,
} from "@vizz/web-kit";

import * as VizDocNamespace from "@vizz/web-kit/vizdoc";
import VizDoc, { buildDisplayList, SCHEMA_VERSION, type DisplayList } from "@vizz/web-kit/vizdoc";
import VizCanvas, { oklchToHex, contrastRatio } from "@vizz/web-kit/viz-canvas";
import AtlasShell, {
  createThemeController,
  DEFAULT_THEME_STORAGE_KEY,
  type ThemeController,
} from "@vizz/web-kit/atlas-shell";
import PlateRegistry, {
  createPlateRegistry,
  registerDefaultDescriptors,
  createPlateRenderer,
  DEFAULT_PLATE_DESCRIPTORS,
  type PlateRegistryInstance,
  type PlateDimensions,
} from "@vizz/web-kit/plate-registry";
import CodeRiver, { computeRiverLayout, type RiverLayout } from "@vizz/web-kit/code-river";
import TooltipDock, { computeDockSlot, type DockSlot } from "@vizz/web-kit/tooltip-dock";
import CanvasMotion, { createCubicBezier, parseCssMs } from "@vizz/web-kit/canvas-motion";

function assertType<T>(_value: T): void {}

export function checkEsmImports(): void {
  // 1. Barrel default and named exports carry exact module types.
  assertType<WebKitModule>(WebKit);
  assertType<typeof VizDoc>(BarrelVizDoc);
  assertType<typeof VizCanvas>(BarrelVizCanvas);
  assertType<typeof AtlasShell>(BarrelAtlasShell);
  assertType<BarrelPlateRegistryModule>(BarrelPlateRegistry);
  assertType<typeof PlateRegistry>(BarrelPlateRegistry);
  assertType<typeof CodeRiver>(BarrelCodeRiver);
  assertType<typeof TooltipDock>(BarrelTooltipDock);
  assertType<typeof CanvasMotion>(BarrelCanvasMotion);

  // 2. Namespace import exposes named functions + `default` typed directly as VizDocModule.
  assertType<typeof VizDoc>(VizDocNamespace.default);
  assertType<typeof buildDisplayList>(VizDocNamespace.buildDisplayList);

  // 3. Genuine ESM runtime calls across all seven subpath modules.
  const dl: DisplayList = buildDisplayList(
    { id: "esm-ts-1", name: "README.md", path: "README.md", kind: "doc" },
    "# ESM"
  );
  assertType<"vizdoc-ir/1">(SCHEMA_VERSION);
  assertType<string>(dl.docId);

  const hex: string = oklchToHex(0.62, 0.14, 240);
  assertType<number>(contrastRatio(hex, "#ffffff"));

  const theme: ThemeController = createThemeController({ doc: null, storage: null });
  assertType<string>(DEFAULT_THEME_STORAGE_KEY + theme.getTheme());
  theme.dispose();

  const reg: PlateRegistryInstance = createPlateRegistry();
  const implHooks: BarrelPlateImplementationHooks = {
    computeLayout: (_data: unknown, _state: unknown, dims: Required<PlateDimensions>) => ({ w: dims.w }),
  };
  const defaultOpts: BarrelRegisterDefaultDescriptorsOptions = {
    replace: true,
    implementations: { treemap: implHooks },
  };
  registerDefaultDescriptors(reg, defaultOpts);
  const filter: BarrelPlateListFilter = { maturity: "core" };
  assertType<BarrelRegisteredPlateDescriptor[]>(reg.list(filter));
  const firstEntry: BarrelDefaultPlateCatalogEntry | undefined = DEFAULT_PLATE_DESCRIPTORS[0];
  assertType<BarrelDefaultPlateCatalogEntry | undefined>(firstEntry);
  const sampleDef: BarrelPlateDefinition<{ id: string }, { key: string }, { w: number }, { isDark: boolean }> = {
    id: "esm_plate",
    title: "ESM Plate",
    category: "architecture",
    maturity: "core",
    computeLayout: (_data, _state, dims: Required<PlateDimensions>) => ({ w: dims.w }),
    paintBase: (baseCtx, layout) => {
      baseCtx.clearRect(0, 0, layout.w, 10);
    },
  };
  const regOpts: BarrelRegisterPlateOptions = { replace: true };
  const desc: BarrelRegisteredPlateDescriptor<{ id: string }, { key: string }, { w: number }, { isDark: boolean }> =
    reg.register(sampleDef, regOpts);
  const surfaceFactory = (physW: number, physH: number): BarrelPlateSurfaceLike => ({
    width: physW,
    height: physH,
    getContext: () => null,
  });
  const renderer = createPlateRenderer(desc, { surfaceFactory });
  assertType<boolean>(renderer.isDisposed());
  renderer.dispose();

  const river: RiverLayout = computeRiverLayout(
    [{ id: "s1", label: "S1", color: "#2563eb", values: [1, 2, 3] }],
    "stacked"
  );
  assertType<number>(river.S + river.N);

  const slot: DockSlot = computeDockSlot({
    stageRect: { left: 0, top: 0, right: 1200, bottom: 700 },
    panelW: 320,
    panelH: 180,
    pointer: { x: 100, y: 200 },
    viewport: { w: 1280, h: 800 },
    plateId: "esm-ts",
  });
  assertType<string>(slot.slotKey);

  const ease = createCubicBezier(0.25, 0.1, 0.25, 1.0);
  assertType<number>(ease(0.5) + parseCssMs("120ms", 0));

  // 4. Regression guards against NodeNext `FalseCJS` ("Masquerading as CJS"):
  //    none of the default imports, named barrel exports, or named functions may expose
  //    a phantom `.default` property that is `undefined` at runtime in Node ESM.

  // @ts-expect-error WebKit default import is WebKitModule directly, never { default: WebKitModule }
  void WebKit.default;
  // @ts-expect-error VizDoc default import has no phantom .default
  void VizDoc.default;
  // @ts-expect-error VizDocNamespace.default is VizDocModule directly, no nested .default
  void VizDocNamespace.default.default;
  // @ts-expect-error VizCanvas default import has no phantom .default
  void VizCanvas.default;
  // @ts-expect-error AtlasShell default import has no phantom .default
  void AtlasShell.default;
  // @ts-expect-error PlateRegistry default import has no phantom .default
  void PlateRegistry.default;
  // @ts-expect-error CodeRiver default import has no phantom .default
  void CodeRiver.default;
  // @ts-expect-error TooltipDock default import has no phantom .default
  void TooltipDock.default;
  // @ts-expect-error CanvasMotion default import has no phantom .default
  void CanvasMotion.default;

  // @ts-expect-error Barrel named VizDoc export has no phantom .default
  void BarrelVizDoc.default;
  // @ts-expect-error Barrel named VizCanvas export has no phantom .default
  void BarrelVizCanvas.default;
  // @ts-expect-error Barrel named AtlasShell export has no phantom .default
  void BarrelAtlasShell.default;
  // @ts-expect-error Barrel named PlateRegistry export has no phantom .default
  void BarrelPlateRegistry.default;
  // @ts-expect-error Barrel named CodeRiver export has no phantom .default
  void BarrelCodeRiver.default;
  // @ts-expect-error Barrel named TooltipDock export has no phantom .default
  void BarrelTooltipDock.default;
  // @ts-expect-error Barrel named CanvasMotion export has no phantom .default
  void BarrelCanvasMotion.default;
  // @ts-expect-error Named ESM function export has no phantom .default
  void buildDisplayList.default;
  // @ts-expect-error Named ESM function export has no phantom .default
  void createPlateRegistry.default;
}
