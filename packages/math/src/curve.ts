import { LegendreGaussN24CValues, LegendreGaussN24TValues } from "./constants";
import { isPoint, pointDistance, pointFrom, pointFromVector } from "./point";
import { isFiniteNumber, PRECISION } from "./utils";
import { vector, vectorNormal, vectorNormalize, vectorScale } from "./vector";

import type { Curve, GlobalPoint, LineSegment, LocalPoint } from "./types";

/**
 *
 * @param a
 * @param b
 * @param c
 * @param d
 * @returns
 */
export function curve<Point extends GlobalPoint | LocalPoint>(
  a: Point,
  b: Point,
  c: Point,
  d: Point,
) {
  return [a, b, c, d] as Curve<Point>;
}

export const bezierEquation = <Point extends GlobalPoint | LocalPoint>(
  c: Curve<Point>,
  t: number,
) =>
  pointFrom<Point>(
    (1 - t) ** 3 * c[0][0] +
      3 * (1 - t) ** 2 * t * c[1][0] +
      3 * (1 - t) * t ** 2 * c[2][0] +
      t ** 3 * c[3][0],
    (1 - t) ** 3 * c[0][1] +
      3 * (1 - t) ** 2 * t * c[1][1] +
      3 * (1 - t) * t ** 2 * c[2][1] +
      t ** 3 * c[3][1],
  );

/**
 * Finds all real roots of `a * t^2 + b * t + c = 0` strictly inside `(0, 1)`,
 * sorted ascending, using scale normalization and the cancellation-free
 * Citardauq formula.
 */
const solveQuadraticInOpenUnitInterval = (
  a: number,
  b: number,
  c: number,
): number[] => {
  const maxCoeff = Math.max(Math.abs(a), Math.abs(b), Math.abs(c));
  if (!isFiniteNumber(maxCoeff) || maxCoeff === 0) {
    return [];
  }
  a /= maxCoeff;
  b /= maxCoeff;
  c /= maxCoeff;

  const roots: number[] = [];
  if (Math.abs(a) < 1e-14) {
    if (Math.abs(b) >= 1e-14) {
      const t = -c / b;
      if (isFiniteNumber(t) && t > 0 && t < 1) {
        roots.push(t);
      }
    }
    return roots;
  }

  const disc = b * b - 4 * a * c;
  if (disc < 0) {
    if (disc >= -1e-12) {
      const t = -b / (2 * a);
      if (isFiniteNumber(t) && t > 0 && t < 1) {
        roots.push(t);
      }
    }
    return roots;
  }

  const sqrtDisc = Math.sqrt(disc);
  const q = -0.5 * (b + (b >= 0 ? sqrtDisc : -sqrtDisc));
  if (q !== 0) {
    const t1 = q / a;
    const t2 = c / q;
    if (isFiniteNumber(t1) && t1 > 0 && t1 < 1) {
      roots.push(t1);
    }
    if (isFiniteNumber(t2) && t2 > 0 && t2 < 1 && Math.abs(t2 - t1) > 1e-12) {
      roots.push(t2);
    }
  }

  roots.sort((u, v) => u - v);
  return roots;
};

const evalCubic = (
  t: number,
  v0: number,
  v1: number,
  v2: number,
  v3: number,
): number => {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  return mt2 * mt * v0 + 3 * mt2 * t * v1 + 3 * mt * t2 * v2 + t2 * t * v3;
};

const evalCubicDerivative = (
  t: number,
  v0: number,
  v1: number,
  v2: number,
  v3: number,
): number => {
  const mt = 1 - t;
  return 3 * (mt * mt * (v1 - v0) + 2 * mt * t * (v2 - v1) + t * t * (v3 - v2));
};

/**
 * Finds the unique root of a monotonic cubic polynomial `y(t)` on `[lo, hi]`
 * with opposite signs at the endpoints using safeguarded Newton-Bisection
 * without closure allocations.
 */
const findMonotonicCubicRoot = (
  lo: number,
  hi: number,
  fLo: number,
  y0: number,
  y1: number,
  y2: number,
  y3: number,
): number => {
  let a = lo;
  let b = hi;
  let fa = fLo;
  let t = (a + b) / 2;

  for (let iter = 0; iter < 60; iter++) {
    const ft = evalCubic(t, y0, y1, y2, y3);
    if (ft === 0 || b - a <= 1e-15) {
      return t;
    }

    if ((fa < 0 && ft < 0) || (fa > 0 && ft > 0)) {
      a = t;
      fa = ft;
    } else {
      b = t;
    }

    const dft = evalCubicDerivative(t, y0, y1, y2, y3);
    if (dft !== 0 && isFiniteNumber(dft)) {
      const next = t - ft / dft;
      if (next > a && next < b) {
        t = next;
        continue;
      }
    }
    t = (a + b) / 2;
  }

  return (a + b) / 2;
};

// Reusable scratch buffers for synchronous leaf cubic Bezier computations.
const CURVE_CLOSEST_MAX_STEPS = 30;
const CURVE_CLOSEST_DISTS = new Float64Array(CURVE_CLOSEST_MAX_STEPS + 1);
const INTERSECT_PART = new Float64Array(4);
const INTERSECT_YS = new Float64Array(4);
const INTERSECT_SIGN = new Uint8Array(3);
const INTERSECT_CANDIDATES = new Float64Array(7);
const INTERSECT_UNIQUE = new Float64Array(7);
const NEWTON_GUESSES: readonly [number, number, number] = [0.5, 0.2, 0.8];

/**
 * 2D analytical-Jacobian Newton pass used to preserve exact single-root
 * numeric compatibility with legacy callers when it converges tightly within
 * `tolerance` inside `[0, 1] x [0, 1]`.
 */
const solveSingleRootNewton = <Point extends GlobalPoint | LocalPoint>(
  c: Curve<Point>,
  l: LineSegment<Point>,
  t0: number,
  s0: number,
  tolerance: number,
  iterLimit: number,
): [number, number] | null => {
  let error = Infinity;
  let iter = 0;

  while (error >= tolerance) {
    if (iter >= iterLimit) {
      return null;
    }

    const bt = 1 - t0;
    const bt2 = bt * bt;
    const bt3 = bt2 * bt;
    const t0_2 = t0 * t0;
    const t0_3 = t0_2 * t0;

    const bezierX =
      bt3 * c[0][0] +
      3 * bt2 * t0 * c[1][0] +
      3 * bt * t0_2 * c[2][0] +
      t0_3 * c[3][0];
    const bezierY =
      bt3 * c[0][1] +
      3 * bt2 * t0 * c[1][1] +
      3 * bt * t0_2 * c[2][1] +
      t0_3 * c[3][1];

    const lineX = l[0][0] + s0 * (l[1][0] - l[0][0]);
    const lineY = l[0][1] + s0 * (l[1][1] - l[0][1]);

    const fx = bezierX - lineX;
    const fy = bezierY - lineY;

    error = Math.abs(fx) + Math.abs(fy);

    if (!isFiniteNumber(error)) {
      return null;
    }

    if (error < tolerance) {
      break;
    }

    const dfx_dt =
      -3 * bt2 * c[0][0] +
      3 * bt2 * c[1][0] -
      6 * bt * t0 * c[1][0] -
      3 * t0_2 * c[2][0] +
      6 * bt * t0 * c[2][0] +
      3 * t0_2 * c[3][0];

    const dfy_dt =
      -3 * bt2 * c[0][1] +
      3 * bt2 * c[1][1] -
      6 * bt * t0 * c[1][1] -
      3 * t0_2 * c[2][1] +
      6 * bt * t0 * c[2][1] +
      3 * t0_2 * c[3][1];

    const dfx_ds = -(l[1][0] - l[0][0]);
    const dfy_ds = -(l[1][1] - l[0][1]);

    const det = dfx_dt * dfy_ds - dfx_ds * dfy_dt;

    if (!isFiniteNumber(det) || Math.abs(det) < 1e-12) {
      return null;
    }

    const invDet = 1 / det;
    const dt = invDet * (dfy_ds * -fx - dfx_ds * -fy);
    const ds = invDet * (-dfy_dt * -fx + dfx_dt * -fy);

    t0 += dt;
    s0 += ds;
    iter += 1;
  }

  if (
    !isFiniteNumber(t0) ||
    !isFiniteNumber(s0) ||
    t0 < 0 ||
    t0 > 1 ||
    s0 < 0 ||
    s0 > 1
  ) {
    return null;
  }

  return [t0, s0];
};

/**
 * Computes all intersections between a cubic Bezier curve and a line segment
 * by aligning the segment along the X axis and analytically partitioning the
 * cubic polynomial `y(t) = 0` at its critical points.
 */
export function curveIntersectLineSegment<
  Point extends GlobalPoint | LocalPoint,
>(
  c: Curve<Point>,
  l: LineSegment<Point>,
  opts?: {
    tolerance?: number;
    iterLimit?: number;
  },
): Point[] {
  const [p0, p1, p2, p3] = c;
  const [s0, s1] = l;

  if (
    !isFiniteNumber(p0[0]) ||
    !isFiniteNumber(p0[1]) ||
    !isFiniteNumber(p1[0]) ||
    !isFiniteNumber(p1[1]) ||
    !isFiniteNumber(p2[0]) ||
    !isFiniteNumber(p2[1]) ||
    !isFiniteNumber(p3[0]) ||
    !isFiniteNumber(p3[1]) ||
    !isFiniteNumber(s0[0]) ||
    !isFiniteNumber(s0[1]) ||
    !isFiniteNumber(s1[0]) ||
    !isFiniteNumber(s1[1])
  ) {
    return [];
  }

  const dx = s1[0] - s0[0];
  const dy = s1[1] - s0[1];
  const L = Math.hypot(dx, dy);

  if (!isFiniteNumber(L)) {
    return [];
  }

  if (L === 0) {
    const tol =
      opts?.tolerance !== undefined &&
      isFiniteNumber(opts.tolerance) &&
      opts.tolerance > 0
        ? opts.tolerance
        : PRECISION;
    return curvePointDistance(c, s0, 1e-6) <= tol
      ? [pointFrom<Point>(s0[0], s0[1])]
      : [];
  }

  const ux = dx / L;
  const uy = dy / L;
  const s0x = s0[0];
  const s0y = s0[1];

  const x0 = (p0[0] - s0x) * ux + (p0[1] - s0y) * uy;
  const x1 = (p1[0] - s0x) * ux + (p1[1] - s0y) * uy;
  const x2 = (p2[0] - s0x) * ux + (p2[1] - s0y) * uy;
  const x3 = (p3[0] - s0x) * ux + (p3[1] - s0y) * uy;

  const y0 = -(p0[0] - s0x) * uy + (p0[1] - s0y) * ux;
  const y1 = -(p1[0] - s0x) * uy + (p1[1] - s0y) * ux;
  const y2 = -(p2[0] - s0x) * uy + (p2[1] - s0y) * ux;
  const y3 = -(p3[0] - s0x) * uy + (p3[1] - s0y) * ux;

  const maxY = Math.max(Math.abs(y0), Math.abs(y1), Math.abs(y2), Math.abs(y3));
  const scale = Math.max(L, maxY);

  if (
    !isFiniteNumber(x0) ||
    !isFiniteNumber(x1) ||
    !isFiniteNumber(x2) ||
    !isFiniteNumber(x3) ||
    !isFiniteNumber(y0) ||
    !isFiniteNumber(y1) ||
    !isFiniteNumber(y2) ||
    !isFiniteNumber(y3) ||
    !isFiniteNumber(maxY) ||
    !isFiniteNumber(scale)
  ) {
    return [];
  }

  const xTol = 1e-10 * scale;

  if (maxY <= 1e-12 * L) {
    const isPointCurve =
      p0[0] === p1[0] &&
      p0[1] === p1[1] &&
      p0[0] === p2[0] &&
      p0[1] === p2[1] &&
      p0[0] === p3[0] &&
      p0[1] === p3[1];
    if (isPointCurve && x0 >= -xTol && x0 <= L + xTol) {
      return [pointFrom<Point>(p0[0], p0[1])];
    }
    return [];
  }

  const yTol = 1e-10 * scale;

  // Convex hull fast reject: a cubic Bezier lies strictly inside the convex
  // hull of its 4 control points, so if all control points sit strictly outside
  // the segment's X or Y tolerance band, no root can exist.
  if (
    (y0 > yTol && y1 > yTol && y2 > yTol && y3 > yTol) ||
    (y0 < -yTol && y1 < -yTol && y2 < -yTol && y3 < -yTol) ||
    (x0 < -xTol && x1 < -xTol && x2 < -xTol && x3 < -xTol) ||
    (x0 > L + xTol && x1 > L + xTol && x2 > L + xTol && x3 > L + xTol)
  ) {
    return [];
  }

  const qa = y3 - 3 * y2 + 3 * y1 - y0;
  const qb = 2 * (y2 - 2 * y1 + y0);
  const qc = y1 - y0;
  const criticalPoints = solveQuadraticInOpenUnitInterval(qa, qb, qc);

  let partLen = 0;
  INTERSECT_PART[partLen++] = 0;
  for (let i = 0; i < criticalPoints.length; i++) {
    INTERSECT_PART[partLen++] = criticalPoints[i];
  }
  INTERSECT_PART[partLen++] = 1;

  for (let i = 0; i < partLen; i++) {
    const t = INTERSECT_PART[i];
    INTERSECT_YS[i] =
      t === 0 ? y0 : t === 1 ? y3 : evalCubic(t, y0, y1, y2, y3);
  }

  const segCount = partLen - 1;
  for (let i = 0; i < segCount; i++) {
    const yi = INTERSECT_YS[i];
    const yn = INTERSECT_YS[i + 1];
    INTERSECT_SIGN[i] = (yi < 0 && yn > 0) || (yi > 0 && yn < 0) ? 1 : 0;
  }

  let candLen = 0;

  for (let i = 0; i < partLen; i++) {
    const adjacentSignChange =
      (i > 0 && INTERSECT_SIGN[i - 1] === 1) ||
      (i < segCount && INTERSECT_SIGN[i] === 1);
    const yi = INTERSECT_YS[i];
    if (yi === 0 || (Math.abs(yi) <= yTol && !adjacentSignChange)) {
      INTERSECT_CANDIDATES[candLen++] = INTERSECT_PART[i];
    }
  }

  for (let i = 0; i < segCount; i++) {
    if (INTERSECT_SIGN[i] === 1) {
      INTERSECT_CANDIDATES[candLen++] = findMonotonicCubicRoot(
        INTERSECT_PART[i],
        INTERSECT_PART[i + 1],
        INTERSECT_YS[i],
        y0,
        y1,
        y2,
        y3,
      );
    }
  }

  if (candLen === 0) {
    return [];
  }

  // Insertion sort on <= 7 elements (zero allocations)
  for (let i = 1; i < candLen; i++) {
    const key = INTERSECT_CANDIDATES[i];
    let j = i - 1;
    while (j >= 0 && INTERSECT_CANDIDATES[j] > key) {
      INTERSECT_CANDIDATES[j + 1] = INTERSECT_CANDIDATES[j];
      j--;
    }
    INTERSECT_CANDIDATES[j + 1] = key;
  }

  // Deduplicate close roots, preferring the candidate with smaller |y(t)|
  let uniqueLen = 0;
  const tTol = 1e-6;
  for (let i = 0; i < candLen; i++) {
    const t = INTERSECT_CANDIDATES[i];
    if (
      uniqueLen > 0 &&
      Math.abs(t - INTERSECT_UNIQUE[uniqueLen - 1]) <= tTol
    ) {
      if (
        Math.abs(evalCubic(t, y0, y1, y2, y3)) <
        Math.abs(evalCubic(INTERSECT_UNIQUE[uniqueLen - 1], y0, y1, y2, y3))
      ) {
        INTERSECT_UNIQUE[uniqueLen - 1] = t;
      }
    } else {
      INTERSECT_UNIQUE[uniqueLen++] = t;
    }
  }

  const intersections: Point[] = [];
  for (let i = 0; i < uniqueLen; i++) {
    const t = INTERSECT_UNIQUE[i];
    const xt = evalCubic(t, x0, x1, x2, x3);
    if (xt >= -xTol && xt <= L + xTol) {
      const pt = bezierEquation(c, t);
      if (isFiniteNumber(pt[0]) && isFiniteNumber(pt[1])) {
        intersections.push(
          pointFrom<Point>(pt[0] === 0 ? 0 : pt[0], pt[1] === 0 ? 0 : pt[1]),
        );
      }
    }
  }

  if (intersections.length === 1 && scale >= 1) {
    const newtonTol =
      opts?.tolerance !== undefined &&
      isFiniteNumber(opts.tolerance) &&
      opts.tolerance > 0
        ? Math.min(opts.tolerance, 1e-4)
        : 1e-4;
    const newtonIterLimit =
      opts?.iterLimit !== undefined &&
      isFiniteNumber(opts.iterLimit) &&
      opts.iterLimit > 0
        ? Math.min(Math.floor(opts.iterLimit), 20)
        : 4;
    const maxNewtonDrift = Math.min(newtonTol * 10, 1e-3 * scale);
    for (let g = 0; g < 3; g++) {
      const newtonSol = solveSingleRootNewton(
        c,
        l,
        NEWTON_GUESSES[g],
        0,
        newtonTol,
        newtonIterLimit,
      );
      if (newtonSol) {
        const pt = bezierEquation(c, newtonSol[0]);
        if (
          isFiniteNumber(pt[0]) &&
          isFiniteNumber(pt[1]) &&
          pointDistance(pt, intersections[0]) <= maxNewtonDrift
        ) {
          return [
            pointFrom<Point>(pt[0] === 0 ? 0 : pt[0], pt[1] === 0 ? 0 : pt[1]),
          ];
        }
      }
    }
  }

  return intersections;
}

const evalCubicDistSq = (
  t: number,
  c0x: number,
  c0y: number,
  c1x: number,
  c1y: number,
  c2x: number,
  c2y: number,
  c3x: number,
  c3y: number,
  px: number,
  py: number,
): number => {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  const b0 = mt2 * mt;
  const b1 = 3 * mt2 * t;
  const b2 = 3 * mt * t2;
  const b3 = t2 * t;
  const dx = px - (b0 * c0x + b1 * c1x + b2 * c2x + b3 * c3x);
  const dy = py - (b0 * c0y + b1 * c1y + b2 * c2y + b3 * c3y);
  return dx * dx + dy * dy;
};

const evalCubicDistHypot = (
  t: number,
  c0x: number,
  c0y: number,
  c1x: number,
  c1y: number,
  c2x: number,
  c2y: number,
  c3x: number,
  c3y: number,
  px: number,
  py: number,
): number => {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  const b0 = mt2 * mt;
  const b1 = 3 * mt2 * t;
  const b2 = 3 * mt * t2;
  const b3 = t2 * t;
  const dx = px - (b0 * c0x + b1 * c1x + b2 * c2x + b3 * c3x);
  const dy = py - (b0 * c0y + b1 * c1y + b2 * c2y + b3 * c3y);
  return Math.hypot(dx, dy);
};

const refineClosestWindowSq = (
  step: number,
  e: number,
  c0x: number,
  c0y: number,
  c1x: number,
  c1y: number,
  c2x: number,
  c2y: number,
  c3x: number,
  c3y: number,
  px: number,
  py: number,
): number => {
  let m = step > 0 ? (step - 1) / CURVE_CLOSEST_MAX_STEPS : 0;
  let n =
    step < CURVE_CLOSEST_MAX_STEPS ? (step + 1) / CURVE_CLOSEST_MAX_STEPS : 1;
  let k = step / CURVE_CLOSEST_MAX_STEPS;

  for (let iter = 0; iter < 64 && n - m > e; iter++) {
    k = (n + m) / 2;
    const tL = k - e > 0 ? k - e : 0;
    const tR = k + e < 1 ? k + e : 1;
    if (
      evalCubicDistSq(tL, c0x, c0y, c1x, c1y, c2x, c2y, c3x, c3y, px, py) <
      evalCubicDistSq(tR, c0x, c0y, c1x, c1y, c2x, c2y, c3x, c3y, px, py)
    ) {
      n = k;
    } else {
      m = k;
    }
  }

  return k;
};

const refineClosestWindowHypot = (
  step: number,
  e: number,
  c0x: number,
  c0y: number,
  c1x: number,
  c1y: number,
  c2x: number,
  c2y: number,
  c3x: number,
  c3y: number,
  px: number,
  py: number,
): number => {
  let m = step > 0 ? (step - 1) / CURVE_CLOSEST_MAX_STEPS : 0;
  let n =
    step < CURVE_CLOSEST_MAX_STEPS ? (step + 1) / CURVE_CLOSEST_MAX_STEPS : 1;
  let k = step / CURVE_CLOSEST_MAX_STEPS;

  for (let iter = 0; iter < 64 && n - m > e; iter++) {
    k = (n + m) / 2;
    const tL = k - e > 0 ? k - e : 0;
    const tR = k + e < 1 ? k + e : 1;
    if (
      evalCubicDistHypot(tL, c0x, c0y, c1x, c1y, c2x, c2y, c3x, c3y, px, py) <
      evalCubicDistHypot(tR, c0x, c0y, c1x, c1y, c2x, c2y, c3x, c3y, px, py)
    ) {
      n = k;
    } else {
      m = k;
    }
  }

  return k;
};

const computeCurveClosestParameterUnpacked = (
  c0x: number,
  c0y: number,
  c1x: number,
  c1y: number,
  c2x: number,
  c2y: number,
  c3x: number,
  c3y: number,
  px: number,
  py: number,
  tolerance: number,
): number => {
  const e =
    Number.isFinite(tolerance) && tolerance > 0
      ? Math.max(tolerance, 1e-9)
      : 1e-4;

  const maxAbs = Math.max(
    Math.abs(c0x),
    Math.abs(c0y),
    Math.abs(c1x),
    Math.abs(c1y),
    Math.abs(c2x),
    Math.abs(c2y),
    Math.abs(c3x),
    Math.abs(c3y),
    Math.abs(px),
    Math.abs(py),
  );
  const useSq = maxAbs < 1e100 && (maxAbs === 0 || maxAbs > 1e-100);

  let closestStep = 0;
  let minMetric = Infinity;

  if (useSq) {
    for (let step = 0; step <= CURVE_CLOSEST_MAX_STEPS; step++) {
      const d = evalCubicDistSq(
        step / CURVE_CLOSEST_MAX_STEPS,
        c0x,
        c0y,
        c1x,
        c1y,
        c2x,
        c2y,
        c3x,
        c3y,
        px,
        py,
      );
      CURVE_CLOSEST_DISTS[step] = d;
      if (d < minMetric) {
        minMetric = d;
        closestStep = step;
      }
    }

    let bestT = refineClosestWindowSq(
      closestStep,
      e,
      c0x,
      c0y,
      c1x,
      c1y,
      c2x,
      c2y,
      c3x,
      c3y,
      px,
      py,
    );
    let bestDist = evalCubicDistSq(
      bestT,
      c0x,
      c0y,
      c1x,
      c1y,
      c2x,
      c2y,
      c3x,
      c3y,
      px,
      py,
    );

    for (let step = 0; step <= CURVE_CLOSEST_MAX_STEPS; step++) {
      if (step === closestStep) {
        continue;
      }
      const isLocalMin =
        step === 0 ||
        step === CURVE_CLOSEST_MAX_STEPS ||
        (CURVE_CLOSEST_DISTS[step] <= CURVE_CLOSEST_DISTS[step - 1] &&
          CURVE_CLOSEST_DISTS[step] <= CURVE_CLOSEST_DISTS[step + 1] &&
          (CURVE_CLOSEST_DISTS[step] < CURVE_CLOSEST_DISTS[step - 1] ||
            CURVE_CLOSEST_DISTS[step] < CURVE_CLOSEST_DISTS[step + 1]));
      if (!isLocalMin) {
        continue;
      }
      const candidateT = refineClosestWindowSq(
        step,
        e,
        c0x,
        c0y,
        c1x,
        c1y,
        c2x,
        c2y,
        c3x,
        c3y,
        px,
        py,
      );
      const candidateDist = evalCubicDistSq(
        candidateT,
        c0x,
        c0y,
        c1x,
        c1y,
        c2x,
        c2y,
        c3x,
        c3y,
        px,
        py,
      );
      if (candidateDist < bestDist) {
        bestDist = candidateDist;
        bestT = candidateT;
      }
    }

    return bestT;
  }

  for (let step = 0; step <= CURVE_CLOSEST_MAX_STEPS; step++) {
    const d = evalCubicDistHypot(
      step / CURVE_CLOSEST_MAX_STEPS,
      c0x,
      c0y,
      c1x,
      c1y,
      c2x,
      c2y,
      c3x,
      c3y,
      px,
      py,
    );
    CURVE_CLOSEST_DISTS[step] = d;
    if (d < minMetric) {
      minMetric = d;
      closestStep = step;
    }
  }

  let bestT = refineClosestWindowHypot(
    closestStep,
    e,
    c0x,
    c0y,
    c1x,
    c1y,
    c2x,
    c2y,
    c3x,
    c3y,
    px,
    py,
  );
  let bestDist = evalCubicDistHypot(
    bestT,
    c0x,
    c0y,
    c1x,
    c1y,
    c2x,
    c2y,
    c3x,
    c3y,
    px,
    py,
  );

  for (let step = 0; step <= CURVE_CLOSEST_MAX_STEPS; step++) {
    if (step === closestStep) {
      continue;
    }
    const isLocalMin =
      step === 0 ||
      step === CURVE_CLOSEST_MAX_STEPS ||
      (CURVE_CLOSEST_DISTS[step] <= CURVE_CLOSEST_DISTS[step - 1] &&
        CURVE_CLOSEST_DISTS[step] <= CURVE_CLOSEST_DISTS[step + 1] &&
        (CURVE_CLOSEST_DISTS[step] < CURVE_CLOSEST_DISTS[step - 1] ||
          CURVE_CLOSEST_DISTS[step] < CURVE_CLOSEST_DISTS[step + 1]));
    if (!isLocalMin) {
      continue;
    }
    const candidateT = refineClosestWindowHypot(
      step,
      e,
      c0x,
      c0y,
      c1x,
      c1y,
      c2x,
      c2y,
      c3x,
      c3y,
      px,
      py,
    );
    const candidateDist = evalCubicDistHypot(
      candidateT,
      c0x,
      c0y,
      c1x,
      c1y,
      c2x,
      c2y,
      c3x,
      c3y,
      px,
      py,
    );
    if (candidateDist < bestDist) {
      bestDist = candidateDist;
      bestT = candidateT;
    }
  }

  return bestT;
};

/**
 * Finds the parameter on the Bezier curve whose point is closest to another
 * point
 *
 * @param c The curve to test
 * @param p The point to measure from
 * @param tolerance The width of the search window under which the bisection
 *   stops refining the parameter
 */
export function curveClosestParameter<Point extends GlobalPoint | LocalPoint>(
  c: Curve<Point>,
  p: Point,
  tolerance: number = 1e-3,
): number {
  return computeCurveClosestParameterUnpacked(
    c[0][0],
    c[0][1],
    c[1][0],
    c[1][1],
    c[2][0],
    c[2][1],
    c[3][0],
    c[3][1],
    p[0],
    p[1],
    tolerance,
  );
}

/**
 * Finds the closest point on the Bezier curve from another point
 *
 * @param c The curve to test
 * @param p The point to measure from
 * @param tolerance The width of the search window under which the bisection
 *   stops refining the parameter
 */
export function curveClosestPoint<Point extends GlobalPoint | LocalPoint>(
  c: Curve<Point>,
  p: Point,
  tolerance: number = 1e-3,
): Point {
  return bezierEquation(c, curveClosestParameter(c, p, tolerance));
}

/**
 * Determines the distance between a point and the closest point on the
 * Bezier curve.
 *
 * @param c The curve to test
 * @param p The point to measure from
 */
export function curvePointDistance<Point extends GlobalPoint | LocalPoint>(
  c: Curve<Point>,
  p: Point,
  tolerance: number = 1e-3,
) {
  const c0x = c[0][0];
  const c0y = c[0][1];
  const c1x = c[1][0];
  const c1y = c[1][1];
  const c2x = c[2][0];
  const c2y = c[2][1];
  const c3x = c[3][0];
  const c3y = c[3][1];
  const px = p[0];
  const py = p[1];
  const bestT = computeCurveClosestParameterUnpacked(
    c0x,
    c0y,
    c1x,
    c1y,
    c2x,
    c2y,
    c3x,
    c3y,
    px,
    py,
    tolerance,
  );
  return evalCubicDistHypot(
    bestT,
    c0x,
    c0y,
    c1x,
    c1y,
    c2x,
    c2y,
    c3x,
    c3y,
    px,
    py,
  );
}

/**
 * Determines if the parameter is a Curve
 */
export function isCurve<P extends GlobalPoint | LocalPoint>(
  v: unknown,
): v is Curve<P> {
  return (
    Array.isArray(v) &&
    v.length === 4 &&
    isPoint(v[0]) &&
    isPoint(v[1]) &&
    isPoint(v[2]) &&
    isPoint(v[3])
  );
}

export function curveTangent<Point extends GlobalPoint | LocalPoint>(
  [p0, p1, p2, p3]: Curve<Point>,
  t: number,
) {
  return vector(
    -3 * (1 - t) * (1 - t) * p0[0] +
      3 * (1 - t) * (1 - t) * p1[0] -
      6 * t * (1 - t) * p1[0] -
      3 * t * t * p2[0] +
      6 * t * (1 - t) * p2[0] +
      3 * t * t * p3[0],
    -3 * (1 - t) * (1 - t) * p0[1] +
      3 * (1 - t) * (1 - t) * p1[1] -
      6 * t * (1 - t) * p1[1] -
      3 * t * t * p2[1] +
      6 * t * (1 - t) * p2[1] +
      3 * t * t * p3[1],
  );
}

export function curveCatmullRomQuadraticApproxPoints(
  points: GlobalPoint[],
  tension = 0.5,
) {
  if (points.length < 2) {
    return;
  }

  const pointSets: [GlobalPoint, GlobalPoint][] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1 < 0 ? 0 : i - 1];
    const p1 = points[i];
    const p2 = points[i + 1 >= points.length ? points.length - 1 : i + 1];
    const cpX = p1[0] + ((p2[0] - p0[0]) * tension) / 2;
    const cpY = p1[1] + ((p2[1] - p0[1]) * tension) / 2;

    pointSets.push([
      pointFrom<GlobalPoint>(cpX, cpY),
      pointFrom<GlobalPoint>(p2[0], p2[1]),
    ]);
  }

  return pointSets;
}

export function curveCatmullRomCubicApproxPoints<
  Point extends GlobalPoint | LocalPoint,
>(points: Point[], tension = 0.5) {
  if (points.length < 2) {
    return;
  }

  const pointSets: Curve<Point>[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1 < 0 ? 0 : i - 1];
    const p1 = points[i];
    const p2 = points[i + 1 >= points.length ? points.length - 1 : i + 1];
    const p3 = points[i + 2 >= points.length ? points.length - 1 : i + 2];
    const tangent1 = [(p2[0] - p0[0]) * tension, (p2[1] - p0[1]) * tension];
    const tangent2 = [(p3[0] - p1[0]) * tension, (p3[1] - p1[1]) * tension];
    const cp1x = p1[0] + tangent1[0] / 3;
    const cp1y = p1[1] + tangent1[1] / 3;
    const cp2x = p2[0] - tangent2[0] / 3;
    const cp2y = p2[1] - tangent2[1] / 3;

    pointSets.push(
      curve(
        pointFrom(p1[0], p1[1]),
        pointFrom(cp1x, cp1y),
        pointFrom(cp2x, cp2y),
        pointFrom(p2[0], p2[1]),
      ),
    );
  }

  return pointSets;
}

export function curveOffsetPoints(
  [p0, p1, p2, p3]: Curve<GlobalPoint>,
  offset: number,
  steps = 50,
) {
  const offsetPoints = [];

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const c = curve(p0, p1, p2, p3);
    const point = bezierEquation(c, t);
    const tangent = vectorNormalize(curveTangent(c, t));
    const normal = vectorNormal(tangent);

    offsetPoints.push(pointFromVector(vectorScale(normal, offset), point));
  }

  return offsetPoints;
}

export function offsetPointsForQuadraticBezier(
  p0: GlobalPoint,
  p1: GlobalPoint,
  p2: GlobalPoint,
  offsetDist: number,
  steps = 50,
) {
  const offsetPoints = [];

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const t1 = 1 - t;
    const point = pointFrom<GlobalPoint>(
      t1 * t1 * p0[0] + 2 * t1 * t * p1[0] + t * t * p2[0],
      t1 * t1 * p0[1] + 2 * t1 * t * p1[1] + t * t * p2[1],
    );
    const tangentX = 2 * (1 - t) * (p1[0] - p0[0]) + 2 * t * (p2[0] - p1[0]);
    const tangentY = 2 * (1 - t) * (p1[1] - p0[1]) + 2 * t * (p2[1] - p1[1]);
    const tangent = vectorNormalize(vector(tangentX, tangentY));
    const normal = vectorNormal(tangent);

    offsetPoints.push(pointFromVector(vectorScale(normal, offsetDist), point));
  }

  return offsetPoints;
}

/**
 * Implementation based on Legendre-Gauss quadrature for more accurate arc
 * length calculation.
 *
 * Reference: https://pomax.github.io/bezierinfo/#arclength
 *
 * @param c The curve to calculate the length of
 * @returns The approximated length of the curve
 */
export function curveLength<P extends GlobalPoint | LocalPoint>(
  c: Curve<P>,
): number {
  const d0x = 3 * (c[1][0] - c[0][0]);
  const d0y = 3 * (c[1][1] - c[0][1]);
  const d1x = 6 * (c[2][0] - c[1][0]);
  const d1y = 6 * (c[2][1] - c[1][1]);
  const d2x = 3 * (c[3][0] - c[2][0]);
  const d2y = 3 * (c[3][1] - c[2][1]);

  const z2 = 0.5;
  let sum = 0;

  for (let i = 0; i < 24; i++) {
    const t = z2 * LegendreGaussN24TValues[i] + z2;
    const mt = 1 - t;
    const mt2 = mt * mt;
    const mtt = mt * t;
    const t2 = t * t;
    const tx = mt2 * d0x + mtt * d1x + t2 * d2x;
    const ty = mt2 * d0y + mtt * d1y + t2 * d2y;
    sum += LegendreGaussN24CValues[i] * Math.sqrt(tx * tx + ty * ty);
  }

  return z2 * sum;
}

/**
 * Calculates the curve length from t=0 to t=parameter using the same
 * Legendre-Gauss quadrature method used in curveLength
 *
 * @param c The curve to calculate the partial length for
 * @param t The parameter value (0 to 1) to calculate length up to
 * @returns The length of the curve from beginning to parameter t
 */
export function curveLengthAtParameter<P extends GlobalPoint | LocalPoint>(
  c: Curve<P>,
  t: number,
): number {
  if (t <= 0) {
    return 0;
  }
  if (t >= 1) {
    return curveLength(c);
  }

  const d0x = 3 * (c[1][0] - c[0][0]);
  const d0y = 3 * (c[1][1] - c[0][1]);
  const d1x = 6 * (c[2][0] - c[1][0]);
  const d1y = 6 * (c[2][1] - c[1][1]);
  const d2x = 3 * (c[3][0] - c[2][0]);
  const d2y = 3 * (c[3][1] - c[2][1]);

  // Scale and shift the integration interval from [0,t] to [-1,1]
  // which is what the Legendre-Gauss quadrature expects
  const z1 = t / 2;
  const z2 = t / 2;

  let sum = 0;

  for (let i = 0; i < 24; i++) {
    const parameter = z1 * LegendreGaussN24TValues[i] + z2;
    const mt = 1 - parameter;
    const mt2 = mt * mt;
    const mtt = mt * parameter;
    const t2 = parameter * parameter;
    const tx = mt2 * d0x + mtt * d1x + t2 * d2x;
    const ty = mt2 * d0y + mtt * d1y + t2 * d2y;
    sum += LegendreGaussN24CValues[i] * Math.sqrt(tx * tx + ty * ty);
  }

  return z1 * sum; // Scale the result back to the original interval
}

/**
 * Calculates the point at a specific percentage of a curve's total length
 * using binary search for improved efficiency and accuracy.
 *
 * @param c The curve to calculate point on
 * @param percent A value between 0 and 1 representing the percentage of the curve's length
 * @returns The point at the specified percentage of curve length
 */
export function curvePointAtLength<P extends GlobalPoint | LocalPoint>(
  c: Curve<P>,
  percent: number,
  /** pass the curve's total length when already known to skip recomputing it */
  totalLength: number = curveLength(c),
): P {
  if (percent <= 0) {
    return bezierEquation(c, 0);
  }

  if (percent >= 1) {
    return bezierEquation(c, 1);
  }

  const targetLength = totalLength * percent;

  // Binary search to find parameter t where length at t equals target length
  let tMin = 0;
  let tMax = 1;
  let t = percent; // Start with a reasonable guess (t = percent)
  let currentLength = 0;

  // Tolerance for length comparison and iteration limit to avoid infinite loops
  const tolerance = totalLength * 0.0001;
  const maxIterations = 20;

  for (let iteration = 0; iteration < maxIterations; iteration++) {
    currentLength = curveLengthAtParameter(c, t);
    const error = Math.abs(currentLength - targetLength);

    if (error < tolerance) {
      break;
    }

    if (currentLength < targetLength) {
      tMin = t;
    } else {
      tMax = t;
    }

    t = (tMin + tMax) / 2;
  }

  return bezierEquation(c, t);
}
