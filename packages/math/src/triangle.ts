import { isFiniteNumber } from "./utils";

import type { GlobalPoint, LocalPoint, Triangle } from "./types";

// Types

/**
 * Tests if a point lies inside or on the boundary (edges/vertices) of a
 * non-degenerate triangle. Returns FALSE for degenerate or collinear
 * triangles (zero area).
 *
 * @param triangle The triangle to test the point for
 * @param p The point to test whether is in the triangle
 * @returns TRUE if the point is inside or on the boundary of the triangle
 */
export function triangleIncludesPoint<P extends GlobalPoint | LocalPoint>(
  [a, b, c]: Triangle<P>,
  p: P,
): boolean {
  const triangleSign = (p1: P, p2: P, p3: P) =>
    (p1[0] - p3[0]) * (p2[1] - p3[1]) - (p2[0] - p3[0]) * (p1[1] - p3[1]);

  const area = triangleSign(a, b, c);
  const coordScale = Math.max(
    Math.abs(a[0]),
    Math.abs(a[1]),
    Math.abs(b[0]),
    Math.abs(b[1]),
    Math.abs(c[0]),
    Math.abs(c[1]),
  );
  const maxEdge = Math.max(
    Math.hypot(b[0] - a[0], b[1] - a[1]),
    Math.hypot(c[0] - b[0], c[1] - b[1]),
    Math.hypot(a[0] - c[0], a[1] - c[1]),
  );
  const collinearEps = 1e-12 * maxEdge * Math.max(maxEdge, coordScale);
  if (
    !isFiniteNumber(area) ||
    !isFiniteNumber(collinearEps) ||
    Math.abs(area) <= collinearEps
  ) {
    return false;
  }

  const d1 = triangleSign(p, a, b);
  const d2 = triangleSign(p, b, c);
  const d3 = triangleSign(p, c, a);

  if (!isFiniteNumber(d1) || !isFiniteNumber(d2) || !isFiniteNumber(d3)) {
    return false;
  }

  const has_neg = d1 < 0 || d2 < 0 || d3 < 0;
  const has_pos = d1 > 0 || d2 > 0 || d3 > 0;

  return !(has_neg && has_pos);
}
