import { createHash } from "node:crypto";

import { API } from "@excalidraw/excalidraw/tests/helpers/api";
import { pointFrom } from "@excalidraw/math";

import type { LocalPoint } from "@excalidraw/math";

import {
  ELBOW_ARROW_CORNER_RADIUS,
  generateElbowArrowShape,
  getFreedrawOutlinePoints,
  getSvgPathFromStroke,
  ShapeCache,
} from "../src/shape";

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
