import { line, linesIntersectAt } from "./line";

import { isPoint, pointCenter, pointFrom, pointRotateRads } from "./point";
import { isFiniteNumber, PRECISION } from "./utils";

import type { GlobalPoint, LineSegment, LocalPoint, Radians } from "./types";

/**
 * Create a line segment from two points.
 *
 * @param points The two points delimiting the line segment on each end
 * @returns The line segment delineated by the points
 */
export function lineSegment<P extends GlobalPoint | LocalPoint>(
  a: P,
  b: P,
): LineSegment<P> {
  return [a, b] as LineSegment<P>;
}

/**
 *
 * @param segment
 * @returns
 */
export const isLineSegment = <Point extends GlobalPoint | LocalPoint>(
  segment: unknown,
): segment is LineSegment<Point> =>
  Array.isArray(segment) &&
  segment.length === 2 &&
  isPoint(segment[0]) &&
  isPoint(segment[1]);

/**
 * Return the coordinates resulting from rotating the given line about an origin by an angle in radians
 * note that when the origin is not given, the midpoint of the given line is used as the origin.
 *
 * @param l
 * @param angle
 * @param origin
 * @returns
 */
export const lineSegmentRotate = <Point extends LocalPoint | GlobalPoint>(
  l: LineSegment<Point>,
  angle: Radians,
  origin?: Point,
): LineSegment<Point> => {
  return lineSegment(
    pointRotateRads(l[0], origin || pointCenter(l[0], l[1]), angle),
    pointRotateRads(l[1], origin || pointCenter(l[0], l[1]), angle),
  );
};

/**
 * Calculates the point two line segments with a definite start and end point
 * intersect at.
 */
export const segmentsIntersectAt = <Point extends GlobalPoint | LocalPoint>(
  a: Readonly<LineSegment<Point>>,
  b: Readonly<LineSegment<Point>>,
): Point | null => {
  const a0x = a[0][0];
  const a0y = a[0][1];
  const a1x = a[1][0];
  const a1y = a[1][1];
  const b0x = b[0][0];
  const b0y = b[0][1];
  const b1x = b[1][0];
  const b1y = b[1][1];

  const rx = a1x - a0x;
  const ry = a1y - a0y;
  const sx = b1x - b0x;
  const sy = b1y - b0y;
  const denominator = rx * sy - sx * ry;

  if (!Number.isFinite(denominator) || denominator === 0) {
    return null;
  }

  const ix = b0x - a0x;
  const iy = b0y - a0y;
  const u = (ix * ry - rx * iy) / denominator;

  if (!(u > 0 && u < 1)) {
    return null;
  }

  const t = (ix * sy - sx * iy) / denominator;

  if (!(t >= 0 && t < 1)) {
    return null;
  }

  const px = a0x + rx * t;
  const py = a0y + ry * t;

  if (Number.isFinite(px) && Number.isFinite(py)) {
    return pointFrom<Point>(px, py);
  }

  return null;
};

export const pointOnLineSegment = <Point extends LocalPoint | GlobalPoint>(
  point: Point,
  line: LineSegment<Point>,
  threshold = PRECISION,
) => {
  const distance = distanceToLineSegment(point, line);

  if (distance === 0) {
    return true;
  }

  return distance < threshold;
};

export const distanceToLineSegment = <Point extends LocalPoint | GlobalPoint>(
  point: Point,
  line: LineSegment<Point>,
) => {
  const x = point[0];
  const y = point[1];
  const p1 = line[0];
  const p2 = line[1];
  const x1 = p1[0];
  const y1 = p1[1];
  const C = p2[0] - x1;
  const D = p2[1] - y1;
  const A = x - x1;
  const B = y - y1;

  const dot = A * C + B * D;
  const len_sq = C * C + D * D;
  let param = 0;
  if (isFiniteNumber(len_sq) && len_sq > 0) {
    const candidate = dot / len_sq;
    if (isFiniteNumber(candidate)) {
      param = candidate <= 0 ? 0 : candidate >= 1 ? 1 : candidate;
    }
  }

  const px = x1 + param * C;
  const py = y1 + param * D;
  return Math.hypot(px - x, py - y);
};

/**
 * Returns the point at parameter `t` along the segment, where `t = 0` is the
 * segment's start and `t = 1` its end. Not clamped.
 */
export function lineSegmentPointAt<Point extends GlobalPoint | LocalPoint>(
  line: LineSegment<Point>,
  t: number,
): Point {
  const [[x1, y1], [x2, y2]] = line;

  return pointFrom<Point>(x1 + t * (x2 - x1), y1 + t * (y2 - y1));
}

/**
 * Returns the intersection point of a segment and a line
 *
 * @param l
 * @param s
 * @returns
 */
export function lineSegmentIntersectionPoints<
  Point extends GlobalPoint | LocalPoint,
>(
  l: LineSegment<Point>,
  s: LineSegment<Point>,
  threshold?: number,
): Point | null {
  const candidate = linesIntersectAt(line(l[0], l[1]), line(s[0], s[1]));

  if (
    !candidate ||
    !pointOnLineSegment(candidate, s, threshold) ||
    !pointOnLineSegment(candidate, l, threshold)
  ) {
    return null;
  }

  return candidate;
}

export function lineSegmentsDistance<Point extends GlobalPoint | LocalPoint>(
  s1: LineSegment<Point>,
  s2: LineSegment<Point>,
): number {
  if (lineSegmentIntersectionPoints(s1, s2)) {
    return 0;
  }

  return Math.min(
    distanceToLineSegment(s1[0], s2),
    distanceToLineSegment(s1[1], s2),
    distanceToLineSegment(s2[0], s1),
    distanceToLineSegment(s2[1], s1),
  );
}

export function lineSegmentClosestParameter<
  Point extends GlobalPoint | LocalPoint,
>(point: Point, line: LineSegment<Point>): number {
  const [x, y] = point;
  const [[x1, y1], [x2, y2]] = line;

  const A = x - x1;
  const B = y - y1;
  const C = x2 - x1;
  const D = y2 - y1;

  const dot = A * C + B * D;
  const len_sq = C * C + D * D;
  let param = 0;
  if (isFiniteNumber(len_sq) && len_sq > 0) {
    const candidate = dot / len_sq;
    if (isFiniteNumber(candidate)) {
      param = candidate;
    }
  }

  return Math.max(0, Math.min(1, param));
}
