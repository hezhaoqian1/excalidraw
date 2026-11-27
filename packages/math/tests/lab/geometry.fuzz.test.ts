import {
  normalizeRadians,
  radiansBetweenAngles,
  radiansDifference,
} from "../../src/angle";
import {
  bezierEquation,
  curve,
  curveClosestParameter,
  curveIntersectLineSegment,
  curvePointDistance,
} from "../../src/curve";
import {
  ellipse,
  ellipseDistanceFromPoint,
  ellipseIncludesPoint,
  ellipseLineIntersectionPoints,
  ellipseSegmentInterceptPoints,
} from "../../src/ellipse";
import { line, linesIntersectAt } from "../../src/line";
import { centroid, principalAxes } from "../../src/pca";
import { pointDistance, pointFrom, pointRotateRads } from "../../src/point";
import {
  polygon,
  polygonArea,
  polygonFromPoints,
  polygonIsClosed,
  polygonSignedArea,
} from "../../src/polygon";
import { distanceToLineSegment, lineSegment } from "../../src/segment";
import { triangleIncludesPoint } from "../../src/triangle";
import { roundToStep } from "../../src/utils";
import { vectorDot, vectorMagnitude } from "../../src/vector";

import type { GlobalPoint, Radians, Triangle } from "../../src/types";

const TWO_PI = 2 * Math.PI;

const createMulberry32 = (initialSeed: number) => {
  let state = initialSeed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const randRange = (rand: () => number, min: number, max: number): number =>
  min + rand() * (max - min);

const assertWithContext = (condition: boolean, message: string): void => {
  if (!condition) {
    throw new Error(message);
  }
};

const assertFinitePoint = (
  pt: readonly [number, number],
  context: string,
): void => {
  assertWithContext(Number.isFinite(pt[0]), `${context}: x=${pt[0]}`);
  assertWithContext(Number.isFinite(pt[1]), `${context}: y=${pt[1]}`);
};

describe("@excalidraw/math Deterministic Property & Fuzz Suite", () => {
  describe("normalizeRadians", () => {
    const assertNormalized = (angle: number, label: string) => {
      const r = normalizeRadians(angle as Radians);
      assertWithContext(Number.isFinite(r), `${label}: finite`);
      assertWithContext(r >= 0, `${label}: r=${r} >= 0`);
      assertWithContext(r < TWO_PI, `${label}: r=${r} < 2π`);
      assertWithContext(!Object.is(r, -0), `${label}: must not be -0`);
      // Idempotence
      expect(normalizeRadians(r)).toBe(r);
      return r;
    };

    it("handles all boundary and non-finite edge cases strictly in [0, 2π) without -0", () => {
      const edgeCases: readonly number[] = [
        -0,
        0,
        -1e-17,
        -Number.MIN_VALUE,
        1e-17,
        -Math.PI,
        Math.PI,
        -TWO_PI,
        TWO_PI,
        -4 * Math.PI,
        4 * Math.PI,
        -100 * Math.PI,
        100 * Math.PI,
        TWO_PI - 1e-16,
        TWO_PI + 1e-16,
        -TWO_PI + 1e-16,
        -TWO_PI - 1e-16,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
      ];

      for (const angle of edgeCases) {
        const r = assertNormalized(
          angle,
          `edge(${Object.is(angle, -0) ? "-0" : angle})`,
        );
        if (
          angle === 0 ||
          Object.is(angle, -0) ||
          angle === TWO_PI ||
          angle === -TWO_PI ||
          angle === -4 * Math.PI
        ) {
          expect(r).toBe(0);
        } else if (angle === 100 * Math.PI || angle === -100 * Math.PI) {
          // 100 * Math.PI is not a power-of-two multiple of 2*Math.PI in IEEE-754,
          // so its remainder is ~1.42e-14 (~1/4 ULP of 100*Math.PI).
          expect(radiansDifference(r, 0 as Radians)).toBeLessThan(1e-12);
        }
      }
    });

    it("fuzz: 500 seeded random angles in [-1e6, 1e6]", () => {
      const seed = 1001;
      const rand = createMulberry32(seed);

      for (let i = 0; i < 500; i++) {
        const angle = randRange(rand, -1e6, 1e6);
        const r = assertNormalized(angle, `seed=${seed} i=${i} angle=${angle}`);
        // Trigonometric equivalence (within floating-point range-reduction error)
        expect(Math.abs(Math.cos(r) - Math.cos(angle))).toBeLessThan(1e-7);
        expect(Math.abs(Math.sin(r) - Math.sin(angle))).toBeLessThan(1e-7);
      }
    });
  });

  describe("radiansBetweenAngles", () => {
    it("handles equal bounds (min === max), equivalent bounds, wrap-around intervals, and non-finite inputs", () => {
      // Equal bounds: only the exact angle (mod 2π) should match
      const target = 1.234 as Radians;
      expect(radiansBetweenAngles(target, target, target)).toBe(true);
      expect(
        radiansBetweenAngles((target + TWO_PI) as Radians, target, target),
      ).toBe(true);
      expect(
        radiansBetweenAngles((target - TWO_PI) as Radians, target, target),
      ).toBe(true);
      expect(
        radiansBetweenAngles((target + 0.01) as Radians, target, target),
      ).toBe(false);
      expect(
        radiansBetweenAngles((target + Math.PI) as Radians, target, target),
      ).toBe(false);

      // Zero-width at 0 / 2π seam
      expect(
        radiansBetweenAngles(0 as Radians, 0 as Radians, TWO_PI as Radians),
      ).toBe(true);
      expect(
        radiansBetweenAngles(
          Math.PI as Radians,
          0 as Radians,
          TWO_PI as Radians,
        ),
      ).toBe(false);

      // Wrap-around interval [3π/2, π/2]
      const minWrap = ((3 * Math.PI) / 2) as Radians;
      const maxWrap = (Math.PI / 2) as Radians;
      expect(radiansBetweenAngles(0 as Radians, minWrap, maxWrap)).toBe(true);
      expect(radiansBetweenAngles(TWO_PI as Radians, minWrap, maxWrap)).toBe(
        true,
      );
      expect(radiansBetweenAngles(-0.2 as Radians, minWrap, maxWrap)).toBe(
        true,
      );
      expect(radiansBetweenAngles(0.2 as Radians, minWrap, maxWrap)).toBe(true);
      expect(radiansBetweenAngles(minWrap, minWrap, maxWrap)).toBe(true);
      expect(radiansBetweenAngles(maxWrap, minWrap, maxWrap)).toBe(true);
      expect(radiansBetweenAngles(Math.PI as Radians, minWrap, maxWrap)).toBe(
        false,
      );
      expect(radiansBetweenAngles(2.5 as Radians, minWrap, maxWrap)).toBe(
        false,
      );

      // Non-finite inputs
      expect(
        radiansBetweenAngles(Number.NaN as Radians, 0 as Radians, 1 as Radians),
      ).toBe(false);
      expect(
        radiansBetweenAngles(
          0.5 as Radians,
          Number.POSITIVE_INFINITY as Radians,
          1 as Radians,
        ),
      ).toBe(false);
      expect(
        radiansBetweenAngles(
          0.5 as Radians,
          0 as Radians,
          Number.NEGATIVE_INFINITY as Radians,
        ),
      ).toBe(false);
    });

    it("fuzz: 500 seeded random triples satisfy canonical arc membership and 2π-periodicity", () => {
      const seed = 2002;
      const rand = createMulberry32(seed);

      for (let i = 0; i < 500; i++) {
        const a = randRange(rand, -20, 20) as Radians;
        const min = randRange(rand, -20, 20) as Radians;
        const max = randRange(rand, -20, 20) as Radians;

        const actual = radiansBetweenAngles(a, min, max);
        const na = normalizeRadians(a);
        const nmin = normalizeRadians(min);
        const nmax = normalizeRadians(max);

        // Endpoints must always be included
        expect(radiansBetweenAngles(min, min, max)).toBe(true);
        expect(radiansBetweenAngles(max, min, max)).toBe(true);

        // Periodicity under ±2π shifts
        expect(radiansBetweenAngles((a + TWO_PI) as Radians, min, max)).toBe(
          actual,
        );
        expect(
          radiansBetweenAngles(
            a,
            (min - TWO_PI) as Radians,
            (max + 2 * TWO_PI) as Radians,
          ),
        ).toBe(actual);

        // Compare against forward-arc distance when not right on epsilon boundary
        if (
          radiansDifference(nmin, nmax) > 1e-8 &&
          radiansDifference(na, nmin) > 1e-8 &&
          radiansDifference(na, nmax) > 1e-8
        ) {
          const span = (nmax - nmin + TWO_PI) % TWO_PI;
          const offset = (na - nmin + TWO_PI) % TWO_PI;
          const expected = offset <= span;
          assertWithContext(
            actual === expected,
            `seed=${seed} i=${i} a=${a} min=${min} max=${max} expected=${expected} actual=${actual}`,
          );
        }
      }
    });
  });

  describe("pointRotateRads & pointFrom", () => {
    it("fuzz: 1,000 seeded random (point, center, angle) round-trips preserve coordinates and radius with zero NaN/Infinity", () => {
      const seed = 3003;
      const rand = createMulberry32(seed);

      const specialAngles: readonly number[] = [
        0,
        -0,
        Math.PI / 2,
        Math.PI,
        -Math.PI,
        TWO_PI,
        1e-12,
        -1e-12,
      ];

      for (let i = 0; i < 1000; i++) {
        const px = randRange(rand, -1e4, 1e4);
        const py = randRange(rand, -1e4, 1e4);
        const cx = randRange(rand, -1e4, 1e4);
        const cy = randRange(rand, -1e4, 1e4);
        const angle = (
          i < specialAngles.length
            ? specialAngles[i]
            : randRange(rand, -1e4, 1e4)
        ) as Radians;

        const pTuple = pointFrom<GlobalPoint>(px, py);
        const pObj = pointFrom<GlobalPoint>({ x: px, y: py });
        expect(pTuple[0]).toBe(pObj[0]);
        expect(pTuple[1]).toBe(pObj[1]);

        const center = pointFrom<GlobalPoint>(cx, cy);
        const rotated = pointRotateRads(pTuple, center, angle);
        const restored = pointRotateRads(rotated, center, -angle as Radians);

        const ctx = `seed=${seed} i=${i} p=(${px},${py}) c=(${cx},${cy}) angle=${angle}`;
        assertFinitePoint(rotated, `${ctx} rotated`);
        assertFinitePoint(restored, `${ctx} restored`);

        const radiusBefore = pointDistance(pTuple, center);
        const radiusAfter = pointDistance(rotated, center);
        const tol = 1e-8 * (1 + Math.hypot(px, py, cx, cy));

        assertWithContext(
          Math.abs(radiusAfter - radiusBefore) < tol,
          `${ctx} radius diff=${Math.abs(
            radiusAfter - radiusBefore,
          )} >= ${tol}`,
        );
        assertWithContext(
          Math.abs(restored[0] - px) < tol,
          `${ctx} roundTrip.x diff=${Math.abs(restored[0] - px)} >= ${tol}`,
        );
        assertWithContext(
          Math.abs(restored[1] - py) < tol,
          `${ctx} roundTrip.y diff=${Math.abs(restored[1] - py)} >= ${tol}`,
        );
      }
    });
  });

  describe("degenerate and extreme-aspect-ratio ellipses", () => {
    it("matches axis-aligned segments exactly for zero-width, zero-height, and zero-area ellipses", () => {
      const center = pointFrom<GlobalPoint>(10, -20);

      // 1. halfWidth = 0, halfHeight = 50 -> vertical segment [(10, -70), (10, 30)]
      const verticalEllipse = ellipse(center, 0, 50);
      const verticalSeg = lineSegment(
        pointFrom<GlobalPoint>(10, -70),
        pointFrom<GlobalPoint>(10, 30),
      );
      const testPoints: GlobalPoint[] = [
        pointFrom(10, -20),
        pointFrom(10, 30),
        pointFrom(10, -70),
        pointFrom(10, 40),
        pointFrom(25, -5),
        pointFrom(-15, -90),
      ];

      for (const p of testPoints) {
        const dist = ellipseDistanceFromPoint(p, verticalEllipse);
        expect(Number.isFinite(dist)).toBe(true);
        expect(dist).toBeGreaterThanOrEqual(0);
        expect(dist).toBeCloseTo(distanceToLineSegment(p, verticalSeg), 9);
      }
      expect(
        ellipseIncludesPoint(pointFrom<GlobalPoint>(10, 0), verticalEllipse),
      ).toBe(true);
      expect(
        ellipseIncludesPoint(pointFrom<GlobalPoint>(10, 30), verticalEllipse),
      ).toBe(true);
      expect(
        ellipseIncludesPoint(pointFrom<GlobalPoint>(10, 31), verticalEllipse),
      ).toBe(false);
      expect(
        ellipseIncludesPoint(pointFrom<GlobalPoint>(11, -20), verticalEllipse),
      ).toBe(false);

      const crossingHorizSeg = lineSegment(
        pointFrom<GlobalPoint>(0, -10),
        pointFrom<GlobalPoint>(20, -10),
      );
      const vSegHits = ellipseSegmentInterceptPoints(
        verticalEllipse,
        crossingHorizSeg,
      );
      expect(vSegHits).toHaveLength(1);
      expect(vSegHits[0][0]).toBeCloseTo(10, 9);
      expect(vSegHits[0][1]).toBeCloseTo(-10, 9);

      const vLineHits = ellipseLineIntersectionPoints(
        verticalEllipse,
        line(pointFrom<GlobalPoint>(0, -10), pointFrom<GlobalPoint>(20, -10)),
      );
      expect(vLineHits).toHaveLength(1);
      expect(vLineHits[0][0]).toBeCloseTo(10, 9);
      expect(vLineHits[0][1]).toBeCloseTo(-10, 9);

      // 2. halfWidth = 50, halfHeight = 0 -> horizontal segment [(-40, -20), (60, -20)]
      const horizontalEllipse = ellipse(center, 50, 0);
      const horizontalSeg = lineSegment(
        pointFrom<GlobalPoint>(-40, -20),
        pointFrom<GlobalPoint>(60, -20),
      );
      for (const p of testPoints) {
        const dist = ellipseDistanceFromPoint(p, horizontalEllipse);
        expect(Number.isFinite(dist)).toBe(true);
        expect(dist).toBeGreaterThanOrEqual(0);
        expect(dist).toBeCloseTo(distanceToLineSegment(p, horizontalSeg), 9);
      }
      expect(
        ellipseIncludesPoint(
          pointFrom<GlobalPoint>(40, -20),
          horizontalEllipse,
        ),
      ).toBe(true);
      expect(
        ellipseIncludesPoint(
          pointFrom<GlobalPoint>(61, -20),
          horizontalEllipse,
        ),
      ).toBe(false);
      expect(
        ellipseIncludesPoint(
          pointFrom<GlobalPoint>(10, -19),
          horizontalEllipse,
        ),
      ).toBe(false);

      const crossingVertSeg = lineSegment(
        pointFrom<GlobalPoint>(25, -40),
        pointFrom<GlobalPoint>(25, 10),
      );
      const hSegHits = ellipseSegmentInterceptPoints(
        horizontalEllipse,
        crossingVertSeg,
      );
      expect(hSegHits).toHaveLength(1);
      expect(hSegHits[0][0]).toBeCloseTo(25, 9);
      expect(hSegHits[0][1]).toBeCloseTo(-20, 9);

      const hLineHits = ellipseLineIntersectionPoints(
        horizontalEllipse,
        line(pointFrom<GlobalPoint>(25, -40), pointFrom<GlobalPoint>(25, 10)),
      );
      expect(hLineHits).toHaveLength(1);
      expect(hLineHits[0][0]).toBeCloseTo(25, 9);
      expect(hLineHits[0][1]).toBeCloseTo(-20, 9);

      // 3. halfWidth = 0, halfHeight = 0 -> single point (10, -20)
      const pointEllipse = ellipse(center, 0, 0);
      for (const p of testPoints) {
        const dist = ellipseDistanceFromPoint(p, pointEllipse);
        expect(Number.isFinite(dist)).toBe(true);
        expect(dist).toBeCloseTo(pointDistance(p, center), 9);
      }
      expect(ellipseIncludesPoint(center, pointEllipse)).toBe(true);
      expect(
        ellipseIncludesPoint(pointFrom<GlobalPoint>(10, -19.999), pointEllipse),
      ).toBe(false);

      const throughCenterSeg = lineSegment(
        pointFrom<GlobalPoint>(0, -30),
        pointFrom<GlobalPoint>(20, -10),
      );
      const ptSegHits = ellipseSegmentInterceptPoints(
        pointEllipse,
        throughCenterSeg,
      );
      expect(ptSegHits).toHaveLength(1);
      expect(ptSegHits[0][0]).toBeCloseTo(10, 9);
      expect(ptSegHits[0][1]).toBeCloseTo(-20, 9);

      const ptLineHits = ellipseLineIntersectionPoints(
        pointEllipse,
        line(pointFrom<GlobalPoint>(0, -30), pointFrom<GlobalPoint>(20, -10)),
      );
      expect(ptLineHits).toHaveLength(1);
      expect(ptLineHits[0][0]).toBeCloseTo(10, 9);
      expect(ptLineHits[0][1]).toBeCloseTo(-20, 9);
    });

    it("fuzz: zero NaN/Infinity across tiny (1e-9), degenerate, and extreme aspect ratios (1e-6 vs 1e6)", () => {
      const seed = 4004;
      const rand = createMulberry32(seed);

      const configurations: readonly [number, number][] = [
        [0, 0],
        [0, 100],
        [100, 0],
        [1e-9, 1e-9],
        [1e-9, 100],
        [100, 1e-9],
        [1e-6, 1e6],
        [1e6, 1e-6],
      ];

      for (let i = 0; i < 200; i++) {
        const [rx, ry] = configurations[i % configurations.length];
        const cx = randRange(rand, -500, 500);
        const cy = randRange(rand, -500, 500);
        const e = ellipse(pointFrom<GlobalPoint>(cx, cy), rx, ry);

        const p = pointFrom<GlobalPoint>(
          cx + randRange(rand, -200, 200),
          cy + randRange(rand, -200, 200),
        );
        const seg = lineSegment(
          pointFrom<GlobalPoint>(
            cx + randRange(rand, -200, 200),
            cy + randRange(rand, -200, 200),
          ),
          pointFrom<GlobalPoint>(
            cx + randRange(rand, -200, 200),
            cy + randRange(rand, -200, 200),
          ),
        );
        const ln = line(seg[0], seg[1]);

        const ctx = `seed=${seed} i=${i} rx=${rx} ry=${ry}`;
        const dist = ellipseDistanceFromPoint(p, e);
        assertWithContext(Number.isFinite(dist), `${ctx} dist=${dist}`);
        assertWithContext(dist >= 0, `${ctx} dist=${dist} >= 0`);

        const includes = ellipseIncludesPoint(p, e);
        expect(typeof includes).toBe("boolean");

        const segHits = ellipseSegmentInterceptPoints(e, seg);
        expect(segHits.length).toBeLessThanOrEqual(2);
        for (const hit of segHits) {
          assertFinitePoint(hit, `${ctx} segHit`);
        }

        const lineHits = ellipseLineIntersectionPoints(e, ln);
        expect(lineHits.length).toBeLessThanOrEqual(2);
        for (const hit of lineHits) {
          assertFinitePoint(hit, `${ctx} lineHit`);
        }
      }
    });
  });

  describe("degenerate and valid triangles (triangleIncludesPoint)", () => {
    it("returns false for coincident vertices and collinear triangles", () => {
      const p0 = pointFrom<GlobalPoint>(10, 10);
      const p1 = pointFrom<GlobalPoint>(20, 20);
      const p2 = pointFrom<GlobalPoint>(30, 30);

      // All 3 vertices coincident
      expect(
        triangleIncludesPoint([p0, p0, p0] as Triangle<GlobalPoint>, p0),
      ).toBe(false);
      // Two vertices coincident
      expect(
        triangleIncludesPoint(
          [p0, p0, p2] as Triangle<GlobalPoint>,
          pointFrom<GlobalPoint>(15, 15),
        ),
      ).toBe(false);
      // Collinear diagonal
      expect(
        triangleIncludesPoint([p0, p1, p2] as Triangle<GlobalPoint>, p1),
      ).toBe(false);
      expect(
        triangleIncludesPoint(
          [p0, p1, p2] as Triangle<GlobalPoint>,
          pointFrom<GlobalPoint>(15, 15),
        ),
      ).toBe(false);
    });

    it("fuzz: 500 seeded random degenerate triangles always return false", () => {
      const seed = 5005;
      const rand = createMulberry32(seed);

      for (let i = 0; i < 500; i++) {
        const ax = randRange(rand, -1000, 1000);
        const ay = randRange(rand, -1000, 1000);
        const a = pointFrom<GlobalPoint>(ax, ay);

        let b: GlobalPoint;
        let c: GlobalPoint;
        let query: GlobalPoint;

        if (i % 3 === 0) {
          // All coincident
          b = pointFrom<GlobalPoint>(ax, ay);
          c = pointFrom<GlobalPoint>(ax, ay);
          query = i % 2 === 0 ? a : pointFrom<GlobalPoint>(ax + 1, ay + 1);
        } else if (i % 3 === 1) {
          // Two coincident
          b = pointFrom<GlobalPoint>(ax, ay);
          c = pointFrom<GlobalPoint>(
            ax + randRange(rand, -200, 200),
            ay + randRange(rand, -200, 200),
          );
          const t = randRange(rand, 0, 1);
          query = pointFrom<GlobalPoint>(
            a[0] + t * (c[0] - a[0]),
            a[1] + t * (c[1] - a[1]),
          );
        } else {
          // Strictly collinear along arbitrary axis/direction
          const dx = randRange(rand, -100, 100);
          const dy = randRange(rand, -100, 100);
          const s1 = randRange(rand, -5, 5);
          const s2 = randRange(rand, -5, 5);
          b = pointFrom<GlobalPoint>(ax + dx * s1, ay + dy * s1);
          c = pointFrom<GlobalPoint>(ax + dx * s2, ay + dy * s2);
          const sq = randRange(rand, -5, 5);
          query = pointFrom<GlobalPoint>(ax + dx * sq, ay + dy * sq);
        }

        const tri = [a, b, c] as Triangle<GlobalPoint>;
        assertWithContext(
          !triangleIncludesPoint(tri, query),
          `seed=${seed} i=${i}: expected degenerate triangle to return false`,
        );
      }
    });

    it("fuzz: 500 seeded random valid triangles contain centroid and exclude far outside points", () => {
      const seed = 5006;
      const rand = createMulberry32(seed);

      for (let i = 0; i < 500; i++) {
        const ax = randRange(rand, -1000, 1000);
        const ay = randRange(rand, -1000, 1000);
        const angle1 = randRange(rand, 0, TWO_PI);
        const angle2 = angle1 + randRange(rand, 0.2, Math.PI - 0.2);
        const r1 = randRange(rand, 5, 300);
        const r2 = randRange(rand, 5, 300);

        const a = pointFrom<GlobalPoint>(ax, ay);
        const b = pointFrom<GlobalPoint>(
          ax + Math.cos(angle1) * r1,
          ay + Math.sin(angle1) * r1,
        );
        const c = pointFrom<GlobalPoint>(
          ax + Math.cos(angle2) * r2,
          ay + Math.sin(angle2) * r2,
        );

        const tri = [a, b, c] as Triangle<GlobalPoint>;
        const triReversed = [a, c, b] as Triangle<GlobalPoint>;

        const triCentroid = pointFrom<GlobalPoint>(
          (a[0] + b[0] + c[0]) / 3,
          (a[1] + b[1] + c[1]) / 3,
        );
        const maxRadius = Math.max(r1, r2);
        const farAngle = randRange(rand, 0, TWO_PI);
        const farOutside = pointFrom<GlobalPoint>(
          triCentroid[0] + Math.cos(farAngle) * (maxRadius * 5 + 50),
          triCentroid[1] + Math.sin(farAngle) * (maxRadius * 5 + 50),
        );

        const ctx = `seed=${seed} i=${i}`;
        assertWithContext(
          triangleIncludesPoint(tri, triCentroid),
          `${ctx} centroid`,
        );
        assertWithContext(
          triangleIncludesPoint(triReversed, triCentroid),
          `${ctx} reversed centroid`,
        );
        assertWithContext(
          !triangleIncludesPoint(tri, farOutside),
          `${ctx} farOutside`,
        );
        assertWithContext(
          !triangleIncludesPoint(triReversed, farOutside),
          `${ctx} reversed farOutside`,
        );
      }
    });
  });

  describe("multi-root curveIntersectLineSegment", () => {
    it("finds all 3 intersections on an S-shaped cubic Bezier", () => {
      // y(0) = -50, y(0.25) = +50, y(0.5) = 0, y(0.75) = -50, y(1) = +50
      const sCurve = curve(
        pointFrom<GlobalPoint>(0, -50),
        pointFrom<GlobalPoint>(30, 250),
        pointFrom<GlobalPoint>(70, -250),
        pointFrom<GlobalPoint>(100, 50),
      );
      const seg = lineSegment(
        pointFrom<GlobalPoint>(-10, 0),
        pointFrom<GlobalPoint>(110, 0),
      );

      const hits = curveIntersectLineSegment(sCurve, seg);
      expect(hits).toHaveLength(3);

      const sortedByX = [...hits].sort((p1, p2) => p1[0] - p2[0]);
      for (const hit of sortedByX) {
        assertFinitePoint(hit, "S-curve hit");
        expect(curvePointDistance(sCurve, hit, 1e-6)).toBeLessThan(1e-3);
        expect(distanceToLineSegment(hit, seg)).toBeLessThan(1e-3);
      }
      // Symmetric middle root at (50, 0)
      expect(sortedByX[1][0]).toBeCloseTo(50, 3);
      expect(sortedByX[1][1]).toBeCloseTo(0, 3);
      // Roots must be well-separated
      expect(sortedByX[1][0] - sortedByX[0][0]).toBeGreaterThan(20);
      expect(sortedByX[2][0] - sortedByX[1][0]).toBeGreaterThan(20);
    });

    it("finds both intersections on a U-shaped cubic Bezier", () => {
      // y(0) = 100, y(0.5) = -50, y(1) = 100
      const uCurve = curve(
        pointFrom<GlobalPoint>(0, 100),
        pointFrom<GlobalPoint>(0, -100),
        pointFrom<GlobalPoint>(100, -100),
        pointFrom<GlobalPoint>(100, 100),
      );
      const seg = lineSegment(
        pointFrom<GlobalPoint>(-10, 0),
        pointFrom<GlobalPoint>(110, 0),
      );

      const hits = curveIntersectLineSegment(uCurve, seg);
      expect(hits).toHaveLength(2);
      for (const hit of hits) {
        assertFinitePoint(hit, "U-curve hit");
        expect(curvePointDistance(uCurve, hit, 1e-6)).toBeLessThan(1e-3);
        expect(distanceToLineSegment(hit, seg)).toBeLessThan(1e-3);
      }
      expect(pointDistance(hits[0], hits[1])).toBeGreaterThan(40);
    });

    it("handles straight-line cubic, zero-length segment, and large-scale (10000x10000) rounded corner", () => {
      // Straight-line cubic crossed transversely
      const straightCurve = curve(
        pointFrom<GlobalPoint>(0, 0),
        pointFrom<GlobalPoint>(30, 30),
        pointFrom<GlobalPoint>(70, 70),
        pointFrom<GlobalPoint>(100, 100),
      );
      const crossSeg = lineSegment(
        pointFrom<GlobalPoint>(0, 100),
        pointFrom<GlobalPoint>(100, 0),
      );
      const straightHits = curveIntersectLineSegment(straightCurve, crossSeg);
      expect(straightHits).toHaveLength(1);
      expect(straightHits[0][0]).toBeCloseTo(50, 3);
      expect(straightHits[0][1]).toBeCloseTo(50, 3);

      // Zero-length segment ON curve vs OFF curve
      const midPoint = bezierEquation(straightCurve, 0.4);
      const zeroOnHits = curveIntersectLineSegment(
        straightCurve,
        lineSegment(midPoint, midPoint),
      );
      expect(zeroOnHits).toHaveLength(1);
      expect(pointDistance(zeroOnHits[0], midPoint)).toBeLessThan(1e-3);

      const offPoint = pointFrom<GlobalPoint>(50, 0);
      const zeroOffHits = curveIntersectLineSegment(
        straightCurve,
        lineSegment(offPoint, offPoint),
      );
      expect(zeroOffHits).toHaveLength(0);

      // Large-scale (10000x10000) rounded corner
      const bigCorner = curve(
        pointFrom<GlobalPoint>(10_000, 0),
        pointFrom<GlobalPoint>(10_000, 6_000),
        pointFrom<GlobalPoint>(6_000, 10_000),
        pointFrom<GlobalPoint>(0, 10_000),
      );
      const diagSeg = lineSegment(
        pointFrom<GlobalPoint>(0, 0),
        pointFrom<GlobalPoint>(12_000, 12_000),
      );
      const bigHits = curveIntersectLineSegment(bigCorner, diagSeg);
      expect(bigHits).toHaveLength(1);
      expect(bigHits[0][0]).toBeCloseTo(7_250, 2);
      expect(bigHits[0][1]).toBeCloseTo(7_250, 2);
      expect(curvePointDistance(bigCorner, bigHits[0], 1e-6)).toBeLessThan(
        1e-2,
      );
      expect(distanceToLineSegment(bigHits[0], diagSeg)).toBeLessThan(1e-3);
    });

    it("fuzz: 300 seeded random cubics — every returned point lies on BOTH curve and segment (< 1e-3)", () => {
      const seed = 6006;
      const rand = createMulberry32(seed);
      let totalIntersectionsFound = 0;

      for (let i = 0; i < 300; i++) {
        const c = curve(
          pointFrom<GlobalPoint>(
            randRange(rand, -500, 500),
            randRange(rand, -500, 500),
          ),
          pointFrom<GlobalPoint>(
            randRange(rand, -500, 500),
            randRange(rand, -500, 500),
          ),
          pointFrom<GlobalPoint>(
            randRange(rand, -500, 500),
            randRange(rand, -500, 500),
          ),
          pointFrom<GlobalPoint>(
            randRange(rand, -500, 500),
            randRange(rand, -500, 500),
          ),
        );

        let seg;
        if (i < 150) {
          // Construct a segment guaranteed to pass through a random point on the curve
          const tStar = randRange(rand, 0.1, 0.9);
          const pStar = bezierEquation(c, tStar);
          const dirAngle = randRange(rand, 0, TWO_PI);
          const halfLen = randRange(rand, 50, 400);
          seg = lineSegment(
            pointFrom<GlobalPoint>(
              pStar[0] - Math.cos(dirAngle) * halfLen,
              pStar[1] - Math.sin(dirAngle) * halfLen,
            ),
            pointFrom<GlobalPoint>(
              pStar[0] + Math.cos(dirAngle) * halfLen,
              pStar[1] + Math.sin(dirAngle) * halfLen,
            ),
          );
        } else {
          // Fully unconstrained random segment
          seg = lineSegment(
            pointFrom<GlobalPoint>(
              randRange(rand, -500, 500),
              randRange(rand, -500, 500),
            ),
            pointFrom<GlobalPoint>(
              randRange(rand, -500, 500),
              randRange(rand, -500, 500),
            ),
          );
        }

        const hits = curveIntersectLineSegment(c, seg);
        expect(hits.length).toBeLessThanOrEqual(3);
        totalIntersectionsFound += hits.length;

        for (const hit of hits) {
          const ctx = `seed=${seed} i=${i}`;
          assertFinitePoint(hit, ctx);
          const distCurve = curvePointDistance(c, hit, 1e-6);
          const distSeg = distanceToLineSegment(hit, seg);
          assertWithContext(
            distCurve < 1e-3,
            `${ctx} distToCurve=${distCurve} >= 1e-3`,
          );
          assertWithContext(
            distSeg < 1e-3,
            `${ctx} distToSegment=${distSeg} >= 1e-3`,
          );
        }
      }

      expect(totalIntersectionsFound).toBeGreaterThan(140);
    });
  });

  describe("curveClosestParameter edge tolerances", () => {
    it("terminates and returns finite t in [0, 1] for tolerance = 0, -1, NaN, and extremes", () => {
      const curves = [
        curve(
          pointFrom<GlobalPoint>(-50, -50),
          pointFrom<GlobalPoint>(10, -50),
          pointFrom<GlobalPoint>(10, 50),
          pointFrom<GlobalPoint>(50, 50),
        ),
        // Degenerate point curve
        curve(
          pointFrom<GlobalPoint>(5, 5),
          pointFrom<GlobalPoint>(5, 5),
          pointFrom<GlobalPoint>(5, 5),
          pointFrom<GlobalPoint>(5, 5),
        ),
      ];
      const tolerances: readonly number[] = [
        0,
        -0,
        -1,
        -1e-6,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
        1e-15,
      ];
      const query = pointFrom<GlobalPoint>(0, 0);

      for (const c of curves) {
        for (const tol of tolerances) {
          const t = curveClosestParameter(c, query, tol);
          assertWithContext(Number.isFinite(t), `tol=${tol} t=${t}`);
          assertWithContext(t >= 0 && t <= 1, `tol=${tol} t=${t} in [0, 1]`);
        }
      }
    });
  });

  describe("empty/degenerate polygon, PCA, near-parallel lines, and roundToStep", () => {
    it("handles empty and degenerate polygons in polygonIsClosed, polygonClose (via polygon/polygonFromPoints), and polygonSignedArea", () => {
      const p0 = pointFrom<GlobalPoint>(0, 0);
      const p1 = pointFrom<GlobalPoint>(10, 0);
      const p2 = pointFrom<GlobalPoint>(20, 0);

      // polygonIsClosed
      expect(polygonIsClosed([])).toBe(false);
      expect(polygonIsClosed([p0])).toBe(false);
      expect(polygonIsClosed([p0, p0])).toBe(true);
      expect(polygonIsClosed([p0, p1])).toBe(false);
      expect(polygonIsClosed([p0, p1, pointFrom<GlobalPoint>(0, 10)])).toBe(
        false,
      );
      expect(polygonIsClosed([p0, p1, pointFrom<GlobalPoint>(0, 10), p0])).toBe(
        true,
      );

      // polygonClose behavior via polygon() and polygonFromPoints()
      expect(polygon<GlobalPoint>()).toEqual([]);
      expect(polygonFromPoints<GlobalPoint>([])).toEqual([]);
      expect(polygon(p0)).toEqual([p0]);
      expect(polygonFromPoints([p0])).toEqual([p0]);
      expect(polygon(p0, p1)).toEqual([p0, p1, p0]);
      expect(polygonFromPoints([p0, p1, p0])).toEqual([p0, p1, p0]);

      // polygonSignedArea & polygonArea on empty / degenerate / collinear inputs
      expect(polygonSignedArea([])).toBe(0);
      expect(polygonSignedArea([p0])).toBe(0);
      expect(polygonSignedArea([p0, p1])).toBe(0);
      expect(polygonSignedArea([p0, p1, p0])).toBe(0);
      expect(polygonSignedArea([p0, p1, p2])).toBe(0);
      expect(polygonArea([])).toBe(0);
      expect(polygonArea([p0, p1, p2])).toBe(0);
    });

    it("handles empty, single-point, coincident, and collinear inputs in centroid and principalAxes", () => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      try {
        // centroid
        expect(centroid<GlobalPoint>([])).toEqual([0, 0]);
        const single = pointFrom<GlobalPoint>(42, -17);
        expect(centroid([single])).toEqual([42, -17]);

        // principalAxes on empty, single, coincident, collinear sets
        const pointSets: readonly (readonly GlobalPoint[])[] = [
          [],
          [single],
          [single, single, single],
          [
            pointFrom<GlobalPoint>(0, 0),
            pointFrom<GlobalPoint>(10, 20),
            pointFrom<GlobalPoint>(20, 40),
            pointFrom<GlobalPoint>(30, 60),
          ],
        ];

        for (const pts of pointSets) {
          const axes = principalAxes(pts);
          assertFinitePoint(axes.centroid, "pca centroid");
          assertFinitePoint(axes.major, "pca major");
          assertFinitePoint(axes.minor, "pca minor");
          expect(Number.isFinite(axes.majorVariance)).toBe(true);
          expect(Number.isFinite(axes.minorVariance)).toBe(true);
          expect(axes.majorVariance).toBeGreaterThanOrEqual(0);
          expect(axes.minorVariance).toBeGreaterThanOrEqual(0);
          expect(axes.majorVariance).toBeGreaterThanOrEqual(axes.minorVariance);

          // Orthonormal axes
          expect(vectorMagnitude(axes.major)).toBeCloseTo(1, 9);
          expect(vectorMagnitude(axes.minor)).toBeCloseTo(1, 9);
          expect(Math.abs(vectorDot(axes.major, axes.minor))).toBeLessThan(
            1e-9,
          );
        }
      } finally {
        errorSpy.mockRestore();
      }
    });

    it("handles parallel, coincident, zero-length, and near-parallel lines in linesIntersectAt", () => {
      // Exact parallel
      expect(
        linesIntersectAt(
          line(pointFrom<GlobalPoint>(0, 0), pointFrom<GlobalPoint>(10, 0)),
          line(pointFrom<GlobalPoint>(0, 5), pointFrom<GlobalPoint>(10, 5)),
        ),
      ).toBeNull();

      // Coincident
      expect(
        linesIntersectAt(
          line(pointFrom<GlobalPoint>(0, 0), pointFrom<GlobalPoint>(10, 10)),
          line(pointFrom<GlobalPoint>(2, 2), pointFrom<GlobalPoint>(8, 8)),
        ),
      ).toBeNull();

      // Zero-length degenerate line
      expect(
        linesIntersectAt(
          line(pointFrom<GlobalPoint>(5, 5), pointFrom<GlobalPoint>(5, 5)),
          line(pointFrom<GlobalPoint>(0, 0), pointFrom<GlobalPoint>(10, 10)),
        ),
      ).toBeNull();

      // Near-parallel at normal and large scales
      for (const eps of [1e-15, 1e-13]) {
        expect(
          linesIntersectAt(
            line(pointFrom<GlobalPoint>(0, 0), pointFrom<GlobalPoint>(1, 0)),
            line(
              pointFrom<GlobalPoint>(0, 1),
              pointFrom<GlobalPoint>(1, 1 + eps),
            ),
          ),
        ).toBeNull();

        expect(
          linesIntersectAt(
            line(pointFrom<GlobalPoint>(0, 0), pointFrom<GlobalPoint>(1e6, 0)),
            line(
              pointFrom<GlobalPoint>(0, 1),
              pointFrom<GlobalPoint>(1e6, 1 + eps * 1e6),
            ),
          ),
        ).toBeNull();
      }

      // Well-conditioned perpendicular lines return exact finite point without -0
      const hit = linesIntersectAt(
        line(pointFrom<GlobalPoint>(-10, 0), pointFrom<GlobalPoint>(10, 0)),
        line(pointFrom<GlobalPoint>(0, -10), pointFrom<GlobalPoint>(0, 10)),
      );
      expect(hit).not.toBeNull();
      if (hit) {
        assertFinitePoint(hit, "perpendicular lines");
        expect(Object.is(hit[0], -0)).toBe(false);
        expect(Object.is(hit[1], -0)).toBe(false);
        expect(hit[0]).toBe(0);
        expect(hit[1]).toBe(0);
      }
    });

    it("handles roundToStep with step = 0, negative zero, non-finite, subnormal, and normal steps", () => {
      for (const v of [-123.456, -0, 0, 1e-9, 42.75, 1e9]) {
        expect(roundToStep(v, 0)).toBe(v);
        expect(roundToStep(v, -0)).toBe(v);
        expect(roundToStep(v, Number.NaN)).toBe(v);
        expect(roundToStep(v, Number.POSITIVE_INFINITY)).toBe(v);
        expect(roundToStep(v, Number.NEGATIVE_INFINITY)).toBe(v);
        expect(Number.isFinite(roundToStep(v, Number.MIN_VALUE))).toBe(true);
      }

      expect(Number.isNaN(roundToStep(Number.NaN, 0.5))).toBe(true);

      // Normal rounding modes
      expect(roundToStep(7.3, 0.5, "round")).toBeCloseTo(7.5, 9);
      expect(roundToStep(7.3, 0.5, "floor")).toBeCloseTo(7.0, 9);
      expect(roundToStep(7.3, 0.5, "ceil")).toBeCloseTo(7.5, 9);
      expect(roundToStep(-7.3, 5, "round")).toBeCloseTo(-5, 9);
    });
  });

  describe("PR-1A red-team regression cases", () => {
    it("curveIntersectLineSegment: monotonic near-zero cubic yields single root (no phantom double root)", () => {
      const c = curve(
        pointFrom<GlobalPoint>(0, -5e-9),
        pointFrom<GlobalPoint>(33, -5e-9),
        pointFrom<GlobalPoint>(66, -5e-9),
        pointFrom<GlobalPoint>(100, 100),
      );
      const seg = lineSegment(
        pointFrom<GlobalPoint>(-10, 0),
        pointFrom<GlobalPoint>(110, 0),
      );

      const hits = curveIntersectLineSegment(c, seg);
      expect(hits).toHaveLength(1);
      assertFinitePoint(hits[0], "monotonic near-zero cubic hit");
      expect(distanceToLineSegment(hits[0], seg)).toBeLessThan(1e-3);
    });

    it("curveIntersectLineSegment: extreme overflow coordinates return [] without false positives", () => {
      const c = curve(
        pointFrom<GlobalPoint>(-1.5e308, 1.5e308),
        pointFrom<GlobalPoint>(0, 0),
        pointFrom<GlobalPoint>(1, 0),
        pointFrom<GlobalPoint>(2, 0),
      );
      const seg = lineSegment(
        pointFrom<GlobalPoint>(0, 0),
        pointFrom<GlobalPoint>(1, 1),
      );

      expect(curveIntersectLineSegment(c, seg)).toEqual([]);
    });

    it("linesIntersectAt: tiny 90-degree perpendicular lines remain scale-invariant", () => {
      const a = line(
        pointFrom<GlobalPoint>(0, 0),
        pointFrom<GlobalPoint>(1e-7, 0),
      );
      const b = line(
        pointFrom<GlobalPoint>(0.5e-7, -1e-7),
        pointFrom<GlobalPoint>(0.5e-7, 1e-7),
      );

      const hit = linesIntersectAt(a, b);
      expect(hit).not.toBeNull();
      if (hit) {
        assertFinitePoint(hit, "tiny perpendicular lines");
        expect(Math.abs(hit[0] - 0.5e-7)).toBeLessThan(1e-12);
        expect(Math.abs(hit[1])).toBeLessThan(1e-12);
      }
    });

    it("ellipseDistanceFromPoint: non-finite point or ellipse parameters return Infinity (not NaN)", () => {
      const validEllipse = ellipse(pointFrom<GlobalPoint>(0, 0), 50, 30);
      const validPoint = pointFrom<GlobalPoint>(10, 20);

      const nonFinitePoints: readonly GlobalPoint[] = [
        pointFrom<GlobalPoint>(Number.NaN, 0),
        pointFrom<GlobalPoint>(0, Number.NaN),
        pointFrom<GlobalPoint>(Number.POSITIVE_INFINITY, 0),
        pointFrom<GlobalPoint>(0, Number.NEGATIVE_INFINITY),
      ];

      for (const p of nonFinitePoints) {
        const d = ellipseDistanceFromPoint(p, validEllipse);
        expect(Number.isNaN(d)).toBe(false);
        expect(d).toBe(Number.POSITIVE_INFINITY);
      }

      const nonFiniteEllipses = [
        ellipse(pointFrom<GlobalPoint>(Number.NaN, 0), 50, 30),
        ellipse(pointFrom<GlobalPoint>(0, Number.POSITIVE_INFINITY), 50, 30),
        ellipse(pointFrom<GlobalPoint>(0, 0), Number.NaN, 30),
        ellipse(pointFrom<GlobalPoint>(0, 0), 50, Number.POSITIVE_INFINITY),
      ];

      for (const e of nonFiniteEllipses) {
        const d = ellipseDistanceFromPoint(validPoint, e);
        expect(Number.isNaN(d)).toBe(false);
        expect(d).toBe(Number.POSITIVE_INFINITY);
      }
    });

    it("triangleIncludesPoint: includes edge midpoints and vertices on non-degenerate triangles", () => {
      const a = pointFrom<GlobalPoint>(0, 0);
      const b = pointFrom<GlobalPoint>(100, 0);
      const c = pointFrom<GlobalPoint>(40, 80);
      const tri = [a, b, c] as Triangle<GlobalPoint>;
      const triReversed = [a, c, b] as Triangle<GlobalPoint>;

      const boundaryPoints: readonly GlobalPoint[] = [
        a,
        b,
        c,
        pointFrom<GlobalPoint>((a[0] + b[0]) / 2, (a[1] + b[1]) / 2),
        pointFrom<GlobalPoint>((b[0] + c[0]) / 2, (b[1] + c[1]) / 2),
        pointFrom<GlobalPoint>((c[0] + a[0]) / 2, (c[1] + a[1]) / 2),
      ];

      for (const p of boundaryPoints) {
        expect(triangleIncludesPoint(tri, p)).toBe(true);
        expect(triangleIncludesPoint(triReversed, p)).toBe(true);
      }
    });

    it("curveIntersectLineSegment: small-scale (1e-5) single-root intersection stays accurate", () => {
      const c = curve(
        pointFrom<GlobalPoint>(0, 0),
        pointFrom<GlobalPoint>(0, 1e-5),
        pointFrom<GlobalPoint>(1e-5, 1e-5),
        pointFrom<GlobalPoint>(1e-5, 0),
      );
      const seg = lineSegment(
        pointFrom<GlobalPoint>(0.8e-5, -1e-5),
        pointFrom<GlobalPoint>(0.8e-5, 1e-5),
      );

      const hits = curveIntersectLineSegment(c, seg);
      expect(hits).toHaveLength(1);
      assertFinitePoint(hits[0], "small-scale 1e-5 hit");
      expect(distanceToLineSegment(hits[0], seg)).toBeLessThan(1e-9);
      expect(Math.abs(hits[0][0] - 0.8e-5)).toBeLessThan(1e-9);
    });

    it("curveIntersectLineSegment: grazing near-miss at t = 0.5 does not hijack distant true crossing at x > 50", () => {
      // Exact Bezier for x(t) = -125 + 250*t, y(t) = 5e-5 + 80*(t-0.5)^2 - 250*(t-0.5)^3:
      // - At t = 0.5: (0, 5e-5) local minimum grazing l[0] = (0, 0) without crossing (y > 0 on [0, 0.82]).
      // - Unique true crossing of y = 0 in [0, 1] occurs at t ≈ 0.820002 -> x ≈ 80.0005 > 50.
      const c = curve(
        pointFrom<GlobalPoint>(-125, 51.25005),
        pointFrom<GlobalPoint>(-125 + 250 / 3, 51.25005 - 267.5 / 3),
        pointFrom<GlobalPoint>(-125 + 500 / 3, 51.25005 - 80 / 3),
        pointFrom<GlobalPoint>(125, -11.24995),
      );
      const seg = lineSegment(
        pointFrom<GlobalPoint>(0, 0),
        pointFrom<GlobalPoint>(100, 0),
      );

      // Sanity check curve geometry at t = 0.5
      const grazePt = bezierEquation(c, 0.5);
      expect(Math.abs(grazePt[0])).toBeLessThan(1e-12);
      expect(Math.abs(grazePt[1] - 5e-5)).toBeLessThan(1e-12);

      const hits = curveIntersectLineSegment(c, seg);
      expect(hits).toHaveLength(1);
      assertFinitePoint(hits[0], "grazing near-miss true crossing");
      expect(hits[0][0]).toBeGreaterThan(50);
      expect(Math.abs(hits[0][0] - 80)).toBeLessThan(0.05);
      expect(distanceToLineSegment(hits[0], seg)).toBeLessThan(1e-3);
    });
  });
});
