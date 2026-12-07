import { createHash } from "node:crypto";

import { ROUNDNESS, THEME } from "@excalidraw/common";
import { API } from "@excalidraw/excalidraw/tests/helpers/api";
import { pointFrom } from "@excalidraw/math";
import { RoughGenerator } from "roughjs/bin/generator";

import type { LocalPoint } from "@excalidraw/math";

import {
  ELBOW_ARROW_CORNER_RADIUS,
  generateElbowArrowShape,
  getFreedrawOutlinePoints,
  getSvgPathFromStroke,
  SHAPE_CONTENT_CACHE_MAX_SIZE,
  ShapeCache,
} from "../src/shape";

import type {
  ExcalidrawArrowElement,
  ExcalidrawDiamondElement,
  ExcalidrawElement,
  ExcalidrawEllipseElement,
  ExcalidrawEmbeddableElement,
  ExcalidrawFreeDrawElement,
  ExcalidrawIframeElement,
  ExcalidrawRectangleElement,
  ExcalidrawSelectionElement,
} from "../src/types";

import type { Op } from "roughjs/bin/core";

describe("arrowhead shapes", () => {
  it.each(["triangle", "diamond_outline", "circle"] as const)(
    "fills %s arrowheads along their outline",
    (arrowhead) => {
      const arrow = API.createElement({
        type: "arrow",
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(100, 0)],
        endArrowhead: arrowhead,
        roughness: 2,
      });
      const [, head] = ShapeCache.generateElementShape(arrow, null);
      const [fill, outline] = head.sets;
      const getCurves = (ops: Op[]) =>
        ops.filter((op) => op.op === "bcurveTo").map((op) => op.data);

      expect(fill.type).toBe("fillPath");
      expect(outline.type).toBe("path");
      // the fill only joins up the outline's curves
      expect(getCurves(fill.ops)).toEqual(getCurves(outline.ops));
    },
  );
});

describe("elbow arrow shapes", () => {
  const getCorners = (points: [number, number][]) =>
    generateElbowArrowShape(
      points.map(([x, y]) => pointFrom<LocalPoint>(x, y)),
      ELBOW_ARROW_CORNER_RADIUS,
    ).match(/Q/g)?.length ?? 0;

  it("draws a jog too short to see straight", () => {
    // a fixed segment lined up with the first one, while dragging
    expect(
      getCorners([
        [0, 0],
        [44, 0],
        [44, -1e-12],
        [195, -1e-12],
        [195, 34],
      ]),
    ).toBe(1);
  });

  it("keeps the corners of short segments in a row", () => {
    expect(
      getCorners([
        [0, 0],
        [100, 0],
        [100, 0.5],
        [100.5, 0.5],
        [100.5, 100],
      ]),
    ).toBe(3);
  });

  it("keeps a short U-turn", () => {
    expect(
      getCorners([
        [0, 0],
        [100, 0],
        [100, 0.5],
        [0, 0.5],
        [0, 50],
      ]),
    ).toBe(3);
  });
});

describe("getSvgPathFromStroke (#142)", () => {
  const REFERENCE_TO_FIXED_PRECISION =
    /(\s?[A-Z]?,?-?[0-9]*\.[0-9]{0,2})(([0-9]|e|-)*)/g;
  const referenceMed = (A: number[], B: number[]) => [
    (A[0] + B[0]) / 2,
    (A[1] + B[1]) / 2,
  ];
  const referenceGetSvgPathFromStroke = (points: number[][]): string => {
    if (!points.length) {
      return "";
    }
    const max = points.length - 1;
    return points
      .reduce(
        (acc, point, i, arr) => {
          if (i === max) {
            acc.push(point, referenceMed(point, arr[0]), "L", arr[0], "Z");
          } else {
            acc.push(point, referenceMed(point, arr[i + 1]));
          }
          return acc;
        },
        ["M", points[0], "Q"] as Array<string | number[]>,
      )
      .join(" ")
      .replace(REFERENCE_TO_FIXED_PRECISION, "$1");
  };

  const sha256 = (text: string) =>
    createHash("sha256").update(text, "utf8").digest("hex");

  it("matches the original regex oracle character-for-character and SHA-256 across float64 boundaries, cents, and random strokes", () => {
    expect(getSvgPathFromStroke([])).toBe("");

    const edges = [
      0,
      -0,
      1,
      -1,
      0.001,
      -0.001,
      0.00999999,
      -0.00999999,
      0.01,
      -0.01,
      0.1,
      0.14,
      0.15,
      0.29,
      0.57,
      0.58,
      1.101,
      -1.101,
      1.15,
      -1.15,
      2.3,
      1.005,
      1.009,
      1.9999,
      1e-6,
      -1e-6,
      1.000001e-6,
      -1.000001e-6,
      9999999.995,
      -9999999.995,
      9999999.999999,
      -9999999.999999,
      1e7,
      -1e7,
      1e20,
      9.999999999999999e20,
      2147483647,
      -2147483648,
      2147483648,
      -2147483649,
      Number.MAX_SAFE_INTEGER,
      -Number.MAX_SAFE_INTEGER,
    ];

    for (const val of edges) {
      const pts = [[val, val]];
      expect(getSvgPathFromStroke(pts)).toBe(
        referenceGetSvgPathFromStroke(pts),
      );
    }

    // Every exact 2-decimal cent from -10.00 to +10.00 and subtle boundary offsets
    const offsets = [0, 1e-9, -1e-9, 1e-7, -1e-7, 1e-5, -1e-5, 1e-4, -1e-4];
    for (let c = -1000; c <= 1000; c++) {
      const base = Number((c / 100).toFixed(2));
      const pts: number[][] = [];
      for (const d of offsets) {
        pts.push([base + d, -(base + d)]);
      }
      expect(getSvgPathFromStroke(pts)).toBe(
        referenceGetSvgPathFromStroke(pts),
      );
    }

    // Seeded random strokes across normal, near-zero, cent, and large ranges
    let seed = 142_2026;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const actualBatch: string[] = [];
    const expectedBatch: string[] = [];
    for (let t = 0; t < 1_000; t++) {
      const n = 1 + (t % 30);
      const pts: number[][] = [];
      for (let i = 0; i < n; i++) {
        const mode = i % 5;
        let x = (nextRand() - 0.5) * 2000;
        let y = (nextRand() - 0.5) * 2000;
        if (mode === 1) {
          x = Math.round(x * 100) / 100;
          y = Math.round(y);
        } else if (mode === 2) {
          x = (nextRand() - 0.5) * 1e-5;
          y = (nextRand() - 0.5) * 1e-10;
        } else if (mode === 3) {
          x = (nextRand() - 0.5) * 1e22;
          y = (nextRand() - 0.5) * 1e308;
        } else if (mode === 4) {
          x = Math.floor(nextRand() * 10000) / 100;
          y = -x;
        }
        pts.push([x, y]);
      }
      const actual = getSvgPathFromStroke(pts);
      const expected = referenceGetSvgPathFromStroke(pts);
      expect(actual).toBe(expected);
      actualBatch.push(actual);
      expectedBatch.push(expected);
    }
    expect(sha256(actualBatch.join("\n"))).toBe(
      sha256(expectedBatch.join("\n")),
    );
  });

  it("matches the original regex oracle character-for-character and SHA-256 across scientific-notation and non-2-tuple fallback branches", () => {
    // 1. Scientific notation (< 1e-6, >= 1e21), non-finite values, and midpoints
    //    that cancel into < 1e-6 or overflow to Infinity
    const sciValues = [
      9.999999999999999e-7,
      -9.999999999999999e-7,
      1e-7,
      -1e-7,
      1.2e-7,
      -1.2e-7,
      1.23e-7,
      1.234e-7,
      -1.234e-7,
      1e-16,
      -1e-16,
      Number.EPSILON,
      Number.MIN_VALUE,
      5e-324,
      -5e-324,
      1e21,
      -1e21,
      1.234e21,
      1.234e25,
      -1.234e25,
      1e308,
      -1e308,
      NaN,
      Infinity,
      -Infinity,
    ];
    const sciActual: string[] = [];
    const sciExpected: string[] = [];
    for (let i = 0; i < sciValues.length; i++) {
      const single = [[sciValues[i], sciValues[(i + 7) % sciValues.length]]];
      const a1 = getSvgPathFromStroke(single);
      const e1 = referenceGetSvgPathFromStroke(single);
      expect(a1).toBe(e1);
      expect(sha256(a1)).toBe(sha256(e1));
      sciActual.push(a1);
      sciExpected.push(e1);

      const multi: number[][] = [
        [10.234, -20.567],
        [sciValues[i], sciValues[(i + 3) % sciValues.length]],
        [1e-6, -1e-6 + 1e-12], // midpoint cancellation -> scientific notation
        [-1e-6, 1e-6 + 1e-12],
        [1e308, -1e308], // midpoint with next overflows to Infinity
        [1e308, 1e308],
      ];
      const a2 = getSvgPathFromStroke(multi);
      const e2 = referenceGetSvgPathFromStroke(multi);
      expect(a2).toBe(e2);
      expect(sha256(a2)).toBe(sha256(e2));
      sciActual.push(a2);
      sciExpected.push(e2);
    }
    expect(sha256(sciActual.join("\n"))).toBe(sha256(sciExpected.join("\n")));

    // 2. Non-2-tuple & non-number fallback branches (at index 0 and later indices)
    const nonTupleCases = [
      [[1.2345]],
      [
        [1.2345, 2.3456, 3.4567],
        [4.5678, 5.8912],
      ],
      [
        [10.123, 20.456],
        [30.789, 40.987, 50.654, 60.321],
      ],
      [[10.123, 20.456], [30.789]],
      [
        [undefined, 1.2345],
        [2.3456, null],
      ],
      [
        [10.5, 20.5],
        ["1.23456", 5.6789],
      ],
      [[], [1.2345, 2.3456]],
    ] as unknown as number[][][];

    const fallbackActual: string[] = [];
    const fallbackExpected: string[] = [];
    for (const pts of nonTupleCases) {
      const actual = getSvgPathFromStroke(pts);
      const expected = referenceGetSvgPathFromStroke(pts);
      expect(actual).toBe(expected);
      expect(sha256(actual)).toBe(sha256(expected));
      fallbackActual.push(actual);
      fallbackExpected.push(expected);
    }
    expect(sha256(fallbackActual.join("\n"))).toBe(
      sha256(fallbackExpected.join("\n")),
    );

    // 3. Sparse array throws identically to the original implementation
    const sparse = new Array<number[]>(3);
    sparse[0] = [1, 2];
    sparse[2] = [3, 4];
    expect(() => referenceGetSvgPathFromStroke(sparse)).toThrow();
    expect(() => getSvgPathFromStroke(sparse)).toThrow();
  });

  it("avoids regex replacement on standard freedraw strokes while preserving exact ShapeCache freedraw SVG path and SHA-256", () => {
    const standardStroke: number[][] = [
      [0, -0],
      [1.15, -1.15],
      [0.001, -0.001],
      [12.34567, -89.10123],
      [123.4, 567.89],
      [9999999.995, -9999999.999999],
      [42, -17],
    ];
    const freedraw = API.createElement({
      type: "freedraw",
      points: [
        pointFrom<LocalPoint>(0, 0),
        pointFrom<LocalPoint>(18.456, 9.123),
        pointFrom<LocalPoint>(42.789, 27.654),
        pointFrom<LocalPoint>(81.234, 14.987),
      ],
      strokeWidth: 4,
    });
    const expectedStandard = referenceGetSvgPathFromStroke(standardStroke);
    const expectedFreedraw = referenceGetSvgPathFromStroke(
      getFreedrawOutlinePoints(freedraw),
    );

    const replaceSpy = vi.spyOn(String.prototype, "replace");
    try {
      const actualStandard = getSvgPathFromStroke(standardStroke);
      expect(actualStandard).toBe(expectedStandard);
      expect(sha256(actualStandard)).toBe(sha256(expectedStandard));

      ShapeCache.delete(freedraw);
      const shapes = ShapeCache.generateElementShape(freedraw, null);
      const svgPath = shapes[shapes.length - 1];
      expect(typeof svgPath).toBe("string");
      expect(svgPath).toBe(expectedFreedraw);
      expect(sha256(svgPath as string)).toBe(sha256(expectedFreedraw));

      expect(replaceSpy).toHaveBeenCalledTimes(0);
    } finally {
      replaceSpy.mockRestore();
    }
  });
});

describe("ShapeCache bounded content-validated export reuse (#145)", () => {
  type NonSelectionElement = Exclude<
    ExcalidrawElement,
    ExcalidrawSelectionElement
  >;

  const cloneEl = <T extends NonSelectionElement>(el: T): T =>
    JSON.parse(JSON.stringify(el)) as T;

  const makeConfig = (
    isExporting: boolean,
    theme: "light" | "dark" = THEME.LIGHT,
    canvasBackgroundColor = "#ffffff",
    embedsValidationStatus = new Map<string, boolean>(),
  ) => ({
    isExporting,
    theme,
    canvasBackgroundColor,
    embedsValidationStatus,
  });

  beforeEach(() => {
    ShapeCache.destroy();
  });

  afterEach(() => {
    ShapeCache.destroy();
  });

  it("reuses live-cached shapes during export across cloned objects with zero RoughGenerator calls across all shape types", () => {
    const elements: NonSelectionElement[] = [
      API.createElement({
        type: "rectangle",
        id: "r-round-145",
        width: 120,
        height: 80,
        roundness: { type: ROUNDNESS.ADAPTIVE_RADIUS },
        backgroundColor: "#a5d8ff",
        fillStyle: "hachure",
      }) as ExcalidrawRectangleElement,
      API.createElement({
        type: "rectangle",
        id: "r-sharp-145",
        width: 100,
        height: 60,
        roundness: null,
      }) as ExcalidrawRectangleElement,
      API.createElement({
        type: "diamond",
        id: "d-round-145",
        width: 90,
        height: 90,
        roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
      }) as ExcalidrawDiamondElement,
      API.createElement({
        type: "ellipse",
        id: "e-145",
        width: 110,
        height: 70,
        backgroundColor: "#ffc9c9",
      }) as ExcalidrawEllipseElement,
      API.createElement({
        type: "line",
        id: "l-145",
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(40, 20),
          pointFrom<LocalPoint>(80, 0),
        ],
        roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
      }),
      API.createElement({
        type: "arrow",
        id: "a-outline-145",
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(90, 30)],
        endArrowhead: "circle_outline",
        startArrowhead: "bar",
      }),
      API.createElement({
        type: "arrow",
        id: "a-elbow-145",
        elbowed: true,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(40, 0),
          pointFrom<LocalPoint>(40, 40),
          pointFrom<LocalPoint>(80, 40),
        ],
      }),
      {
        ...API.createElement({
          type: "freedraw",
          id: "fd-145",
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(15, 10),
            pointFrom<LocalPoint>(30, 5),
            pointFrom<LocalPoint>(45, 20),
          ],
          strokeWidth: 4,
        }),
        simulatePressure: false,
        pressures: [0.3, 0.5, 0.7, 0.9],
      } as ExcalidrawFreeDrawElement,
    ];

    const liveCfg = makeConfig(false, THEME.LIGHT, "#f8f9fa");
    const liveShapes = elements.map((el) =>
      ShapeCache.generateElementShape(el, liveCfg),
    );

    const spies = [
      vi.spyOn(RoughGenerator.prototype, "path"),
      vi.spyOn(RoughGenerator.prototype, "rectangle"),
      vi.spyOn(RoughGenerator.prototype, "polygon"),
      vi.spyOn(RoughGenerator.prototype, "ellipse"),
      vi.spyOn(RoughGenerator.prototype, "curve"),
      vi.spyOn(RoughGenerator.prototype, "linearPath"),
      vi.spyOn(RoughGenerator.prototype, "line"),
      vi.spyOn(RoughGenerator.prototype, "circle"),
    ];

    try {
      // Export with brand-new cloned elements (like cloneJSON + restoreElements)
      const exportCfg = makeConfig(true, THEME.LIGHT, "#f8f9fa");
      for (let i = 0; i < elements.length; i++) {
        const cloned = cloneEl(elements[i]);
        const exportedShape = ShapeCache.generateElementShape(
          cloned,
          exportCfg,
        );
        expect(exportedShape).toBe(liveShapes[i]);
        // Live WeakMap entry must remain intact
        expect(ShapeCache.get(elements[i], THEME.LIGHT, "#f8f9fa")).toBe(
          liveShapes[i],
        );
        // Cloned export element must NOT be inserted into live WeakMap
        expect(ShapeCache.get(cloned, null)).toBeUndefined();
      }

      for (const spy of spies) {
        expect(spy).toHaveBeenCalledTimes(0);
      }

      // Repeated headless export without prior live render also reuses across passes
      ShapeCache.destroy();
      const coldClones = elements.map((el) => cloneEl(el));
      const pass1 = coldClones.map((el) =>
        ShapeCache.generateElementShape(el, exportCfg),
      );
      for (const spy of spies) {
        spy.mockClear();
      }
      const pass2 = elements.map((el) =>
        ShapeCache.generateElementShape(cloneEl(el), exportCfg),
      );
      expect(pass2).toEqual(pass1);
      for (let i = 0; i < pass1.length; i++) {
        expect(pass2[i]).toBe(pass1[i]);
      }
      for (const spy of spies) {
        expect(spy).toHaveBeenCalledTimes(0);
      }
    } finally {
      for (const spy of spies) {
        spy.mockRestore();
      }
    }
  });

  it("misses and regenerates on ANY shape-affecting input mutation even when id/version/versionNonce are unchanged", () => {
    const baseRect = {
      ...(API.createElement({
        type: "rectangle",
        id: "mut-rect-145",
        width: 100,
        height: 60,
        roughness: 1,
        strokeWidth: 2,
        strokeStyle: "solid",
        strokeColor: "#1e1e1e",
        backgroundColor: "#a5d8ff",
        fillStyle: "hachure",
        roundness: { type: ROUNDNESS.ADAPTIVE_RADIUS, value: 16 },
      }) as ExcalidrawRectangleElement),
      seed: 42,
    };
    const exportCfg = makeConfig(true, THEME.LIGHT, "#ffffff");
    const baseShape = ShapeCache.generateElementShape(baseRect, exportCfg);

    // Non-shape props (x, y, angle, opacity) still hit!
    const movedClone = {
      ...cloneEl(baseRect),
      x: baseRect.x + 500,
      y: baseRect.y - 250,
      opacity: 50,
    };
    expect(ShapeCache.generateElementShape(movedClone, exportCfg)).toBe(
      baseShape,
    );
    // Changing canvasBackgroundColor on a non-outline shape still hits!
    expect(
      ShapeCache.generateElementShape(
        cloneEl(baseRect),
        makeConfig(true, THEME.LIGHT, "#123456"),
      ),
    ).toBe(baseShape);

    // Every shape-affecting field mutation (same id/version/versionNonce) MUST miss & regenerate
    const rectMutations = [
      { ...cloneEl(baseRect), width: 101 },
      { ...cloneEl(baseRect), height: 61 },
      { ...cloneEl(baseRect), seed: 43 },
      { ...cloneEl(baseRect), roughness: 2 },
      { ...cloneEl(baseRect), strokeWidth: 4 },
      { ...cloneEl(baseRect), strokeStyle: "dashed" as const },
      { ...cloneEl(baseRect), strokeColor: "#e03131" },
      { ...cloneEl(baseRect), backgroundColor: "#b2f2bb" },
      { ...cloneEl(baseRect), fillStyle: "solid" as const },
      { ...cloneEl(baseRect), roundness: null },
      {
        ...cloneEl(baseRect),
        roundness: { type: ROUNDNESS.ADAPTIVE_RADIUS, value: 8 },
      },
      {
        ...cloneEl(baseRect),
        roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
      },
    ];
    for (const mutated of rectMutations) {
      // Seed cache with baseRect before each mutation check
      ShapeCache.generateElementShape(cloneEl(baseRect), exportCfg);
      const next = ShapeCache.generateElementShape(mutated, exportCfg);
      expect(next).not.toBe(baseShape);
    }

    // Theme change MUST miss & regenerate
    ShapeCache.generateElementShape(cloneEl(baseRect), exportCfg);
    expect(
      ShapeCache.generateElementShape(
        cloneEl(baseRect),
        makeConfig(true, THEME.DARK, "#ffffff"),
      ),
    ).not.toBe(baseShape);

    // Outline arrow: canvasBackgroundColor, points, arrowheads, elbowed MUST miss
    const baseArrow = API.createElement({
      type: "arrow",
      id: "mut-arrow-145",
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(80, 20)],
      startArrowhead: null,
      endArrowhead: "circle_outline",
    }) as ExcalidrawArrowElement;
    const arrowShape = ShapeCache.generateElementShape(baseArrow, exportCfg);
    expect(
      ShapeCache.generateElementShape(
        cloneEl(baseArrow),
        makeConfig(true, THEME.LIGHT, "#ffe8cc"),
      ),
    ).not.toBe(arrowShape);

    ShapeCache.generateElementShape(cloneEl(baseArrow), exportCfg);
    expect(
      ShapeCache.generateElementShape(
        {
          ...cloneEl(baseArrow),
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(81, 20)],
        },
        exportCfg,
      ),
    ).not.toBe(arrowShape);

    ShapeCache.generateElementShape(cloneEl(baseArrow), exportCfg);
    expect(
      ShapeCache.generateElementShape(
        { ...cloneEl(baseArrow), endArrowhead: "triangle" },
        exportCfg,
      ),
    ).not.toBe(arrowShape);

    ShapeCache.generateElementShape(cloneEl(baseArrow), exportCfg);
    expect(
      ShapeCache.generateElementShape(
        { ...cloneEl(baseArrow), startArrowhead: "bar" },
        exportCfg,
      ),
    ).not.toBe(arrowShape);

    ShapeCache.generateElementShape(cloneEl(baseArrow), exportCfg);
    expect(
      ShapeCache.generateElementShape(
        {
          ...cloneEl(baseArrow),
          elbowed: true,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(80, 0),
            pointFrom<LocalPoint>(80, 20),
          ],
        } as unknown as ExcalidrawArrowElement,
        exportCfg,
      ),
    ).not.toBe(arrowShape);

    // Freedraw: pressures, simulatePressure, strokeOptions MUST miss
    const baseFd = {
      ...API.createElement({
        type: "freedraw",
        id: "mut-fd-145",
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(20, 10),
          pointFrom<LocalPoint>(40, 5),
        ],
        strokeWidth: 4,
      }),
      simulatePressure: false,
      pressures: [0.2, 0.5, 0.8],
      strokeOptions: { variability: "variable" as const, streamline: 0.5 },
    } as ExcalidrawFreeDrawElement;
    const fdShape = ShapeCache.generateElementShape(baseFd, exportCfg);
    expect(
      ShapeCache.generateElementShape(
        { ...cloneEl(baseFd), pressures: [0.2, 0.9, 0.8] },
        exportCfg,
      ),
    ).not.toBe(fdShape);

    ShapeCache.generateElementShape(cloneEl(baseFd), exportCfg);
    expect(
      ShapeCache.generateElementShape(
        { ...cloneEl(baseFd), simulatePressure: true },
        exportCfg,
      ),
    ).not.toBe(fdShape);

    ShapeCache.generateElementShape(cloneEl(baseFd), exportCfg);
    expect(
      ShapeCache.generateElementShape(
        {
          ...cloneEl(baseFd),
          strokeOptions: { variability: "constant", streamline: 0.5 },
        },
        exportCfg,
      ),
    ).not.toBe(fdShape);

    ShapeCache.generateElementShape(cloneEl(baseFd), exportCfg);
    expect(
      ShapeCache.generateElementShape(
        {
          ...cloneEl(baseFd),
          strokeOptions: { variability: "variable", streamline: 0.9 },
        },
        exportCfg,
      ),
    ).not.toBe(fdShape);
  });

  it("excludes iframe and embeddable from export content cache, preserves dark-mode arrow slot across null geometry lookups, and respects ShapeCache.delete / destroy", () => {
    const embed = API.createElement({
      type: "embeddable",
      id: "emb-145",
      width: 200,
      height: 150,
      backgroundColor: "transparent",
      strokeColor: "transparent",
    }) as unknown as ExcalidrawEmbeddableElement;
    const validated = new Map<string, boolean>([[embed.id, true]]);
    // Live render with validated embed has transparent fill
    const liveEmbedShape = ShapeCache.generateElementShape(
      embed,
      makeConfig(false, THEME.LIGHT, "#ffffff", validated),
    );
    expect(liveEmbedShape.options.fill).toBeUndefined();

    // Export render MUST regenerate placeholder fill (#d3d3d3) instead of reusing live shape!
    const exportEmbedShape = ShapeCache.generateElementShape(
      cloneEl(embed),
      makeConfig(true, THEME.LIGHT, "#ffffff", validated),
    );
    expect(exportEmbedShape).not.toBe(liveEmbedShape);
    expect(exportEmbedShape.options.fill).toBe("#d3d3d3");
    // Repeated export of embeddable also does not reuse across export calls
    const exportEmbedShape2 = ShapeCache.generateElementShape(
      cloneEl(embed),
      makeConfig(true, THEME.LIGHT, "#ffffff", validated),
    );
    expect(exportEmbedShape2).not.toBe(exportEmbedShape);

    // Iframe with transparent background & stroke: live renders #f4f4f6/#000000,
    // export MUST regenerate #d3d3d3 placeholder instead of reusing live iframe shape!
    const iframe = API.createElement({
      type: "iframe",
      id: "ifr-145",
      width: 240,
      height: 160,
      backgroundColor: "transparent",
      strokeColor: "transparent",
    }) as unknown as ExcalidrawIframeElement;
    const liveIframeShape = ShapeCache.generateElementShape(
      iframe,
      makeConfig(false, THEME.LIGHT, "#ffffff"),
    );
    expect(liveIframeShape.options.fill).toBe("#f4f4f6");
    expect(liveIframeShape.options.stroke).toBe("#000000");

    const exportIframeShape = ShapeCache.generateElementShape(
      cloneEl(iframe),
      makeConfig(true, THEME.LIGHT, "#ffffff"),
    );
    expect(exportIframeShape).not.toBe(liveIframeShape);
    expect(exportIframeShape.options.fill).toBe("#d3d3d3");

    // Dark-mode arrow: null geometry lookup on cloned arrow reuses dark slot without
    // overwriting it, so subsequent dark-mode export still hits!
    const darkArrow = API.createElement({
      type: "arrow",
      id: "dark-arrow-145",
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(80, 20)],
    });
    const darkLiveShape = ShapeCache.generateElementShape(
      darkArrow,
      makeConfig(false, THEME.DARK, "#121212"),
    );
    const clonedForDarkExport = cloneEl(darkArrow);
    expect(ShapeCache.generateElementShape(clonedForDarkExport, null)).toBe(
      darkLiveShape,
    );
    expect(
      ShapeCache.generateElementShape(
        clonedForDarkExport,
        makeConfig(true, THEME.DARK, "#121212"),
      ),
    ).toBe(darkLiveShape);

    // ShapeCache.delete & destroy invalidate content cache immediately
    const rect = API.createElement({
      type: "rectangle",
      id: "del-145",
      width: 50,
      height: 50,
    }) as ExcalidrawRectangleElement;
    const exportCfg = makeConfig(true);
    const s1 = ShapeCache.generateElementShape(rect, exportCfg);
    expect(ShapeCache.generateElementShape(cloneEl(rect), exportCfg)).toBe(s1);
    ShapeCache.delete(rect);
    const s2 = ShapeCache.generateElementShape(cloneEl(rect), exportCfg);
    expect(s2).not.toBe(s1);
    ShapeCache.destroy();
    const s3 = ShapeCache.generateElementShape(cloneEl(rect), exportCfg);
    expect(s3).not.toBe(s2);
  });

  it("handles in-place points mutation, empty id, -0/+0 distinction, and enforces bounded LRU eviction", () => {
    const exportCfg = makeConfig(true, THEME.LIGHT, "#ffffff");

    // 1. In-place mutation of points[1][0] on the exact same array reference MUST miss
    const line = API.createElement({
      type: "line",
      id: "inplace-line-145",
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(50, 10)],
    });
    const lineShape1 = ShapeCache.generateElementShape(line, exportCfg);
    expect(ShapeCache.generateElementShape(line, exportCfg)).toBe(lineShape1);
    (line.points[1] as unknown as number[])[0] = 75;
    const lineShape2 = ShapeCache.generateElementShape(line, exportCfg);
    expect(lineShape2).not.toBe(lineShape1);

    // 2. -0 vs +0 coordinate distinction via Object.is
    const arrowPosZero = API.createElement({
      type: "arrow",
      id: "zero-sign-145",
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(40, 0)],
    });
    const arrowNegZero = {
      ...cloneEl(arrowPosZero),
      points: [pointFrom<LocalPoint>(-0, 0), pointFrom<LocalPoint>(40, 0)],
    };
    const posZeroShape = ShapeCache.generateElementShape(
      arrowPosZero,
      exportCfg,
    );
    expect(ShapeCache.generateElementShape(arrowNegZero, exportCfg)).not.toBe(
      posZeroShape,
    );

    // 3. Empty id safely bypasses content cache (never collides)
    const emptyIdRect1 = {
      ...(API.createElement({
        type: "rectangle",
        width: 30,
        height: 30,
      }) as ExcalidrawRectangleElement),
      id: "",
    };
    const emptyIdRect2 = {
      ...(API.createElement({
        type: "rectangle",
        width: 30,
        height: 30,
      }) as ExcalidrawRectangleElement),
      id: "",
    };
    const e1 = ShapeCache.generateElementShape(emptyIdRect1, exportCfg);
    const e2 = ShapeCache.generateElementShape(emptyIdRect2, exportCfg);
    expect(e2).not.toBe(e1);

    // 4. Bounded LRU eviction: el-0 promoted to MRU survives; el-1 (oldest) evicted
    ShapeCache.destroy();
    const makeSmallRect = (id: string) =>
      API.createElement({
        type: "rectangle",
        id,
        width: 20,
        height: 20,
        roughness: 0,
        roundness: null,
      }) as ExcalidrawRectangleElement;
    const el0 = makeSmallRect("lru-0");
    const el1 = makeSmallRect("lru-1");
    const s0 = ShapeCache.generateElementShape(el0, exportCfg);
    const s1 = ShapeCache.generateElementShape(el1, exportCfg);
    // Touch el-0 so order is [lru-1 (oldest), lru-0 (MRU)]
    expect(ShapeCache.generateElementShape(cloneEl(el0), exportCfg)).toBe(s0);

    // Insert SHAPE_CONTENT_CACHE_MAX_SIZE - 1 additional distinct IDs:
    // total insertions = MAX + 1 -> lru-1 must be evicted, lru-0 must survive!
    for (let i = 2; i <= SHAPE_CONTENT_CACHE_MAX_SIZE; i++) {
      ShapeCache.generateElementShape(makeSmallRect(`lru-${i}`), exportCfg);
    }
    expect(ShapeCache.generateElementShape(cloneEl(el0), exportCfg)).toBe(s0);
    expect(ShapeCache.generateElementShape(cloneEl(el1), exportCfg)).not.toBe(
      s1,
    );
  });
});
