import { line, linesIntersectAt } from "./line";
import { pointFrom, pointsEqual } from "./point";
import {
  distanceToLineSegment,
  lineSegment,
  lineSegmentIntersectionPoints,
  pointOnLineSegment,
} from "./segment";
import { isFiniteNumber, PRECISION } from "./utils";
import { vectorAdd, vectorFromPoint, vectorScale } from "./vector";

import type {
  Ellipse,
  GlobalPoint,
  Line,
  LineSegment,
  LocalPoint,
} from "./types";

/**
 * Construct an Ellipse object from the parameters
 *
 * @param center The center of the ellipse
 * @param angle The slanting of the ellipse in radians
 * @param halfWidth Half of the width of a non-slanted version of the ellipse
 * @param halfHeight Half of the height of a non-slanted version of the ellipse
 * @returns The constructed Ellipse object
 */
export function ellipse<Point extends GlobalPoint | LocalPoint>(
  center: Point,
  halfWidth: number,
  halfHeight: number,
): Ellipse<Point> {
  return {
    center,
    halfWidth,
    halfHeight,
  } as Ellipse<Point>;
}

/**
 * Determines if a point is inside or on the ellipse outline
 *
 * @param p The point to test
 * @param ellipse The ellipse to compare against
 * @returns TRUE if the point is inside or on the outline of the ellipse
 */
export const ellipseIncludesPoint = <Point extends GlobalPoint | LocalPoint>(
  p: Point,
  ellipse: Ellipse<Point>,
) => {
  const { center, halfWidth, halfHeight } = ellipse;
  if (
    !isFiniteNumber(p[0]) ||
    !isFiniteNumber(p[1]) ||
    !isFiniteNumber(center[0]) ||
    !isFiniteNumber(center[1]) ||
    !isFiniteNumber(halfWidth) ||
    !isFiniteNumber(halfHeight)
  ) {
    return false;
  }

  const a = Math.abs(halfWidth);
  const b = Math.abs(halfHeight);
  const dx = Math.abs(p[0] - center[0]);
  const dy = Math.abs(p[1] - center[1]);

  if (a === 0 && b === 0) {
    return dx === 0 && dy === 0;
  }
  if (a === 0) {
    return dx === 0 && dy <= b;
  }
  if (b === 0) {
    return dy === 0 && dx <= a;
  }

  const normalizedX = dx / a;
  const normalizedY = dy / b;

  return normalizedX * normalizedX + normalizedY * normalizedY <= 1;
};

/**
 * Tests whether a point lies on the outline of the ellipse within a given
 * tolerance
 *
 * @param point The point to test
 * @param ellipse The ellipse to compare against
 * @param threshold The distance to consider a point close enough to be "on" the outline
 * @returns TRUE if the point is on the ellise outline
 */
export const ellipseTouchesPoint = <Point extends GlobalPoint | LocalPoint>(
  point: Point,
  ellipse: Ellipse<Point>,
  threshold = PRECISION,
) => {
  return ellipseDistanceFromPoint(point, ellipse) <= threshold;
};

/**
 * Determine the shortest euclidean distance from a point to the
 * outline of the ellipse
 *
 * @param p The point to consider
 * @param ellipse The ellipse to calculate the distance to
 * @returns The eucledian distance
 */
export const ellipseDistanceFromPoint = <
  Point extends GlobalPoint | LocalPoint,
>(
  p: Point,
  ellipse: Ellipse<Point>,
): number => {
  const { halfWidth, halfHeight, center } = ellipse;
  if (
    !isFiniteNumber(p[0]) ||
    !isFiniteNumber(p[1]) ||
    !isFiniteNumber(center[0]) ||
    !isFiniteNumber(center[1]) ||
    !isFiniteNumber(halfWidth) ||
    !isFiniteNumber(halfHeight)
  ) {
    return Infinity;
  }

  const a = Math.abs(halfWidth);
  const b = Math.abs(halfHeight);
  const translatedPoint = vectorAdd(
    vectorFromPoint(p),
    vectorScale(vectorFromPoint(center), -1),
  );
  const px = Math.abs(translatedPoint[0]);
  const py = Math.abs(translatedPoint[1]);

  if (a === 0 && b === 0) {
    return Math.hypot(px, py);
  }
  if (a === 0) {
    return Math.hypot(px, Math.max(0, py - b));
  }
  if (b === 0) {
    return Math.hypot(Math.max(0, px - a), py);
  }

  // A circle's outline is equidistant along any ray from the center, so this
  // is exact, and it avoids the iteration below, which is 0/0 at the center
  if (a === b) {
    return Math.abs(Math.hypot(px, py) - a);
  }

  if (px === 0 && py === 0) {
    return Math.min(a, b);
  }

  const scale = Math.max(a, b);
  const sa = a / scale;
  const sb = b / scale;
  const spx = px / scale;
  const spy = py / scale;

  if (sa === 0) {
    return Math.hypot(px, Math.max(0, py - b));
  }
  if (sb === 0) {
    return Math.hypot(Math.max(0, px - a), py);
  }

  let tx = Math.SQRT1_2;
  let ty = Math.SQRT1_2;

  for (let i = 0; i < 3; i++) {
    const x = sa * tx;
    const y = sb * ty;

    const ex = ((sa * sa - sb * sb) * tx ** 3) / sa;
    const ey = ((sb * sb - sa * sa) * ty ** 3) / sb;

    const rx = x - ex;
    const ry = y - ey;

    const qx = spx - ex;
    const qy = spy - ey;

    const r = Math.hypot(ry, rx);
    const q = Math.hypot(qy, qx);

    if (q === 0) {
      break;
    }

    const nextTx = Math.min(1, Math.max(0, ((qx * r) / q + ex) / sa));
    const nextTy = Math.min(1, Math.max(0, ((qy * r) / q + ey) / sb));
    const t = Math.hypot(nextTy, nextTx);

    if (t === 0 || !isFiniteNumber(t)) {
      const distToXAxisVertex = Math.hypot(spx - sa, spy);
      const distToYAxisVertex = Math.hypot(spx, spy - sb);
      if (distToXAxisVertex <= distToYAxisVertex) {
        tx = 1;
        ty = 0;
      } else {
        tx = 0;
        ty = 1;
      }
      break;
    }

    tx = nextTx / t;
    ty = nextTy / t;
  }

  return Math.hypot(spx - sa * tx, spy - sb * ty) * scale;
};

const degenerateEllipseSegmentIntersections = <
  Point extends GlobalPoint | LocalPoint,
>(
  center: Point,
  rx: number,
  ry: number,
  s: Readonly<LineSegment<Point>>,
): Point[] => {
  const [cx, cy] = center;
  const seg = lineSegment(s[0], s[1]);

  if (rx === 0 && ry === 0) {
    return distanceToLineSegment(center, seg) <= PRECISION
      ? [pointFrom<Point>(cx, cy)]
      : [];
  }

  const isHorizontal = ry === 0;
  const degSeg = isHorizontal
    ? lineSegment(pointFrom<Point>(cx - rx, cy), pointFrom<Point>(cx + rx, cy))
    : lineSegment(pointFrom<Point>(cx, cy - ry), pointFrom<Point>(cx, cy + ry));

  if (s[0][0] === s[1][0] && s[0][1] === s[1][1]) {
    return distanceToLineSegment(s[0], degSeg) <= PRECISION
      ? [pointFrom<Point>(s[0][0], s[0][1])]
      : [];
  }

  const crossing = lineSegmentIntersectionPoints(seg, degSeg);
  if (crossing) {
    return [crossing];
  }

  if (isHorizontal) {
    if (
      Math.abs(s[0][1] - cy) <= PRECISION &&
      Math.abs(s[1][1] - cy) <= PRECISION
    ) {
      const segMin = Math.min(s[0][0], s[1][0]);
      const segMax = Math.max(s[0][0], s[1][0]);
      const lo = Math.max(segMin, cx - rx);
      const hi = Math.min(segMax, cx + rx);
      if (lo > hi + PRECISION) {
        return [];
      }
      if (hi - lo <= PRECISION) {
        return [pointFrom<Point>((lo + hi) / 2, cy)];
      }
      const first = s[0][0] <= s[1][0] ? lo : hi;
      const second = s[0][0] <= s[1][0] ? hi : lo;
      return [pointFrom<Point>(first, cy), pointFrom<Point>(second, cy)];
    }
  } else if (
    Math.abs(s[0][0] - cx) <= PRECISION &&
    Math.abs(s[1][0] - cx) <= PRECISION
  ) {
    const segMin = Math.min(s[0][1], s[1][1]);
    const segMax = Math.max(s[0][1], s[1][1]);
    const lo = Math.max(segMin, cy - ry);
    const hi = Math.min(segMax, cy + ry);
    if (lo > hi + PRECISION) {
      return [];
    }
    if (hi - lo <= PRECISION) {
      return [pointFrom<Point>(cx, (lo + hi) / 2)];
    }
    const first = s[0][1] <= s[1][1] ? lo : hi;
    const second = s[0][1] <= s[1][1] ? hi : lo;
    return [pointFrom<Point>(cx, first), pointFrom<Point>(cx, second)];
  }

  return [];
};

/**
 * Calculate a maximum of two intercept points for a line going throug an
 * ellipse.
 */
export function ellipseSegmentInterceptPoints<
  Point extends GlobalPoint | LocalPoint,
>(e: Readonly<Ellipse<Point>>, s: Readonly<LineSegment<Point>>): Point[] {
  const rx = Math.abs(e.halfWidth);
  const ry = Math.abs(e.halfHeight);

  if (
    !isFiniteNumber(e.center[0]) ||
    !isFiniteNumber(e.center[1]) ||
    !isFiniteNumber(rx) ||
    !isFiniteNumber(ry) ||
    !isFiniteNumber(s[0][0]) ||
    !isFiniteNumber(s[0][1]) ||
    !isFiniteNumber(s[1][0]) ||
    !isFiniteNumber(s[1][1])
  ) {
    return [];
  }

  if (rx === 0 || ry === 0) {
    return degenerateEllipseSegmentIntersections(e.center, rx, ry, s);
  }

  const dx = (s[1][0] - s[0][0]) / rx;
  const dy = (s[1][1] - s[0][1]) / ry;
  const ox = (s[0][0] - e.center[0]) / rx;
  const oy = (s[0][1] - e.center[1]) / ry;

  const a = dx * dx + dy * dy;
  if (!isFiniteNumber(a) || a === 0) {
    if (
      s[0][0] === s[1][0] &&
      s[0][1] === s[1][1] &&
      ellipseTouchesPoint(s[0], e)
    ) {
      return [pointFrom<Point>(s[0][0], s[0][1])];
    }
    return [];
  }

  const b = dx * ox + dy * oy;
  const c = ox * ox + oy * oy - 1;
  const d = b * b - a * c;

  if (!isFiniteNumber(d) || d < 0) {
    return [];
  }

  const intersections: Point[] = [];
  const pushIfValid = (t: number) => {
    if (isFiniteNumber(t) && 0 <= t && t <= 1) {
      const px = s[0][0] + (s[1][0] - s[0][0]) * t;
      const py = s[0][1] + (s[1][1] - s[0][1]) * t;
      if (isFiniteNumber(px) && isFiniteNumber(py)) {
        intersections.push(
          pointFrom<Point>(px === 0 ? 0 : px, py === 0 ? 0 : py),
        );
      }
    }
  };

  if (d > 0) {
    const sqrtD = Math.sqrt(d);
    const tA = (-b - sqrtD) / a;
    const tB = (-b + sqrtD) / a;
    pushIfValid(tA);
    if (tB !== tA) {
      pushIfValid(tB);
    }
  } else {
    pushIfValid(-b / a);
  }

  return intersections;
}

export function ellipseLineIntersectionPoints<
  Point extends GlobalPoint | LocalPoint,
>(
  { center, halfWidth, halfHeight }: Ellipse<Point>,
  [g, h]: Line<Point>,
): Point[] {
  const [cx, cy] = center;
  const rx = Math.abs(halfWidth);
  const ry = Math.abs(halfHeight);

  if (
    !isFiniteNumber(cx) ||
    !isFiniteNumber(cy) ||
    !isFiniteNumber(rx) ||
    !isFiniteNumber(ry) ||
    !isFiniteNumber(g[0]) ||
    !isFiniteNumber(g[1]) ||
    !isFiniteNumber(h[0]) ||
    !isFiniteNumber(h[1])
  ) {
    return [];
  }

  const dx = h[0] - g[0];
  const dy = h[1] - g[1];
  const lineLen = Math.hypot(dx, dy);
  if (!isFiniteNumber(lineLen) || lineLen === 0) {
    return [];
  }

  if (rx === 0 && ry === 0) {
    const dist = Math.abs((cx - g[0]) * dy - (cy - g[1]) * dx) / lineLen;
    return dist <= PRECISION ? [pointFrom<Point>(cx, cy)] : [];
  }

  if (rx === 0 || ry === 0) {
    const isHorizontal = ry === 0;
    const degSeg = isHorizontal
      ? lineSegment(
          pointFrom<Point>(cx - rx, cy),
          pointFrom<Point>(cx + rx, cy),
        )
      : lineSegment(
          pointFrom<Point>(cx, cy - ry),
          pointFrom<Point>(cx, cy + ry),
        );

    const crossing = linesIntersectAt(line(g, h), line(degSeg[0], degSeg[1]));
    if (crossing) {
      return pointOnLineSegment(crossing, degSeg) ? [crossing] : [];
    }

    const dist = Math.abs((cx - g[0]) * dy - (cy - g[1]) * dx) / lineLen;
    if (dist <= PRECISION) {
      if (isHorizontal) {
        return dx >= 0
          ? [pointFrom<Point>(cx + rx, cy), pointFrom<Point>(cx - rx, cy)]
          : [pointFrom<Point>(cx - rx, cy), pointFrom<Point>(cx + rx, cy)];
      }
      return dy >= 0
        ? [pointFrom<Point>(cx, cy + ry), pointFrom<Point>(cx, cy - ry)]
        : [pointFrom<Point>(cx, cy - ry), pointFrom<Point>(cx, cy + ry)];
    }

    return [];
  }

  const x1 = g[0] - cx;
  const y1 = g[1] - cy;
  const nx1 = x1 / rx;
  const ny1 = y1 / ry;
  const ndx = dx / rx;
  const ndy = dy / ry;

  const a = ndx * ndx + ndy * ndy;
  if (!isFiniteNumber(a) || a === 0) {
    return [];
  }

  const b = 2 * (nx1 * ndx + ny1 * ndy);
  const c = nx1 * nx1 + ny1 * ny1 - 1;
  const discriminant = b * b - 4 * a * c;
  if (!isFiniteNumber(discriminant) || discriminant < 0) {
    return [];
  }

  const sqrtD = Math.sqrt(discriminant);
  const t1 = (-b + sqrtD) / (2 * a);
  const t2 = (-b - sqrtD) / (2 * a);
  const candidates = [t1, t2]
    .filter((t) => isFiniteNumber(t))
    .map((t) => {
      const px = x1 + t * dx + cx;
      const py = y1 + t * dy + cy;
      return pointFrom<Point>(px === 0 ? 0 : px, py === 0 ? 0 : py);
    })
    .filter((p) => isFiniteNumber(p[0]) && isFiniteNumber(p[1]));

  if (candidates.length === 2 && pointsEqual(candidates[0], candidates[1])) {
    return [candidates[0]];
  }

  return candidates;
}
