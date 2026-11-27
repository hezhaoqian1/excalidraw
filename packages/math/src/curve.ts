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

/**
 * Finds the unique root of a monotonic function on `[lo, hi]` with opposite
 * signs at the endpoints using safeguarded Newton-Bisection.
 */
const findMonotonicRoot = (
  lo: number,
  hi: number,
  fLo: number,
  evalY: (t: number) => number,
  evalDY: (t: number) => number,
): number => {
  let a = lo;
  let b = hi;
  let fa = fLo;
  let t = (a + b) / 2;

  for (let iter = 0; iter < 60; iter++) {
    const ft = evalY(t);
    if (ft === 0 || b - a <= 1e-15) {
      return t;
    }

    if ((fa < 0 && ft < 0) || (fa > 0 && ft > 0)) {
      a = t;
      fa = ft;
    } else {
      b = t;
    }

    const dft = evalDY(t);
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

  const toLocalX = (p: Point) => (p[0] - s0[0]) * ux + (p[1] - s0[1]) * uy;
  const toLocalY = (p: Point) => -(p[0] - s0[0]) * uy + (p[1] - s0[1]) * ux;

  const x0 = toLocalX(p0);
  const x1 = toLocalX(p1);
  const x2 = toLocalX(p2);
  const x3 = toLocalX(p3);

  const y0 = toLocalY(p0);
  const y1 = toLocalY(p1);
  const y2 = toLocalY(p2);
  const y3 = toLocalY(p3);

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

  const evalX = (t: number) => {
    const mt = 1 - t;
    const mt2 = mt * mt;
    const t2 = t * t;
    return mt2 * mt * x0 + 3 * mt2 * t * x1 + 3 * mt * t2 * x2 + t2 * t * x3;
  };

  const evalY = (t: number) => {
    const mt = 1 - t;
    const mt2 = mt * mt;
    const t2 = t * t;
    return mt2 * mt * y0 + 3 * mt2 * t * y1 + 3 * mt * t2 * y2 + t2 * t * y3;
  };

  const evalDY = (t: number) => {
    const mt = 1 - t;
    return (
      3 * (mt * mt * (y1 - y0) + 2 * mt * t * (y2 - y1) + t * t * (y3 - y2))
    );
  };

  const qa = y3 - 3 * y2 + 3 * y1 - y0;
  const qb = 2 * (y2 - 2 * y1 + y0);
  const qc = y1 - y0;
  const criticalPoints = solveQuadraticInOpenUnitInterval(qa, qb, qc);

  const partition = [0, ...criticalPoints, 1];
  const ys = partition.map(evalY);
  const yTol = 1e-10 * scale;

  const hasSignChange = new Array<boolean>(partition.length - 1);
  for (let i = 0; i < partition.length - 1; i++) {
    hasSignChange[i] =
      (ys[i] < 0 && ys[i + 1] > 0) || (ys[i] > 0 && ys[i + 1] < 0);
  }

  const candidateRoots: number[] = [];

  for (let i = 0; i < partition.length; i++) {
    const adjacentSignChange =
      (i > 0 && hasSignChange[i - 1]) ||
      (i < hasSignChange.length && hasSignChange[i]);
    if (ys[i] === 0 || (Math.abs(ys[i]) <= yTol && !adjacentSignChange)) {
      candidateRoots.push(partition[i]);
    }
  }

  for (let i = 0; i < partition.length - 1; i++) {
    if (hasSignChange[i]) {
      candidateRoots.push(
        findMonotonicRoot(partition[i], partition[i + 1], ys[i], evalY, evalDY),
      );
    }
  }

  if (candidateRoots.length === 0) {
    return [];
  }

  candidateRoots.sort((u, v) => u - v);

  // Deduplicate close roots, preferring the candidate with smaller |y(t)|
  const uniqueRoots: number[] = [];
  const tTol = 1e-6;
  for (const t of candidateRoots) {
    if (
      uniqueRoots.length > 0 &&
      Math.abs(t - uniqueRoots[uniqueRoots.length - 1]) <= tTol
    ) {
      if (
        Math.abs(evalY(t)) <
        Math.abs(evalY(uniqueRoots[uniqueRoots.length - 1]))
      ) {
        uniqueRoots[uniqueRoots.length - 1] = t;
      }
    } else {
      uniqueRoots.push(t);
    }
  }

  const intersections: Point[] = [];
  for (const t of uniqueRoots) {
    const xt = evalX(t);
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
    for (const tGuess of [0.5, 0.2, 0.8]) {
      const newtonSol = solveSingleRootNewton(
        c,
        l,
        tGuess,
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
  const e =
    Number.isFinite(tolerance) && tolerance > 0
      ? Math.max(tolerance, 1e-9)
      : 1e-4;

  const distAt = (t: number) => pointDistance(p, bezierEquation(c, t));

  const localMinimum = (min: number, max: number) => {
    let m = min;
    let n = max;
    let k: number | undefined;
    const maxIterations = 64;

    for (let iter = 0; iter < maxIterations && n - m > e; iter++) {
      k = (n + m) / 2;
      if (distAt(Math.max(0, k - e)) < distAt(Math.min(1, k + e))) {
        n = k;
      } else {
        m = k;
      }
    }

    return k;
  };

  const maxSteps = 30;
  const dists = new Array<number>(maxSteps + 1);
  let closestStep = 0;
  let minDist = Infinity;

  for (let step = 0; step <= maxSteps; step++) {
    const d = distAt(step / maxSteps);
    dists[step] = d;
    if (d < minDist) {
      minDist = d;
      closestStep = step;
    }
  }

  const refineStep = (step: number): number => {
    const t0 = Math.max((step - 1) / maxSteps, 0);
    const t1 = Math.min((step + 1) / maxSteps, 1);
    return localMinimum(t0, t1) ?? step / maxSteps;
  };

  let bestT = refineStep(closestStep);
  let bestDist = distAt(bestT);

  for (let step = 0; step <= maxSteps; step++) {
    if (step === closestStep) {
      continue;
    }
    const isLocalMin =
      step === 0 ||
      step === maxSteps ||
      (dists[step] <= dists[step - 1] &&
        dists[step] <= dists[step + 1] &&
        (dists[step] < dists[step - 1] || dists[step] < dists[step + 1]));
    if (!isLocalMin) {
      continue;
    }
    const candidateT = refineStep(step);
    const candidateDist = distAt(candidateT);
    if (candidateDist < bestDist) {
      bestDist = candidateDist;
      bestT = candidateT;
    }
  }

  return bestT;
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
  return pointDistance(p, curveClosestPoint(c, p, tolerance));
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
  const z2 = 0.5;
  let sum = 0;

  for (let i = 0; i < 24; i++) {
    const t = z2 * LegendreGaussN24TValues[i] + z2;
    const derivativeVector = curveTangent(c, t);
    const magnitude = Math.sqrt(
      derivativeVector[0] * derivativeVector[0] +
        derivativeVector[1] * derivativeVector[1],
    );
    sum += LegendreGaussN24CValues[i] * magnitude;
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

  // Scale and shift the integration interval from [0,t] to [-1,1]
  // which is what the Legendre-Gauss quadrature expects
  const z1 = t / 2;
  const z2 = t / 2;

  let sum = 0;

  for (let i = 0; i < 24; i++) {
    const parameter = z1 * LegendreGaussN24TValues[i] + z2;
    const derivativeVector = curveTangent(c, parameter);
    const magnitude = Math.sqrt(
      derivativeVector[0] * derivativeVector[0] +
        derivativeVector[1] * derivativeVector[1],
    );
    sum += LegendreGaussN24CValues[i] * magnitude;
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
