import {
  curvePointDistance,
  distanceToLineSegment,
  pointFrom,
  pointRotateRads,
  polygonIncludesPointNonZero,
} from "@excalidraw/math";

import { ellipse, ellipseDistanceFromPoint } from "@excalidraw/math/ellipse";

import type {
  Curve,
  GlobalPoint,
  LineSegment,
  Radians,
} from "@excalidraw/math";

import {
  deconstructDiamondElement,
  deconstructLinearOrFreeDrawElement,
  deconstructRectanguloidElement,
  getLocalDeconstructedDiamondElement,
  getLocalDeconstructedRectanguloidElement,
} from "./utils";

import { elementCenterPoint } from "./bounds";

import type { LocalDeconstructedElementShape } from "./utils";

import type {
  ElementsMap,
  ExcalidrawDiamondElement,
  ExcalidrawElement,
  ExcalidrawEllipseElement,
  ExcalidrawFreeDrawElement,
  ExcalidrawLinearElement,
  ExcalidrawRectanguloidElement,
} from "./types";

export const distanceToElement = (
  element: ExcalidrawElement,
  elementsMap: ElementsMap,
  p: GlobalPoint,
): number => {
  switch (element.type) {
    case "selection":
    case "rectangle":
    case "stickynote":
    case "image":
    case "text":
    case "iframe":
    case "embeddable":
    case "frame":
    case "magicframe":
      return distanceToRectanguloidElement(element, elementsMap, p);
    case "diamond":
      return distanceToDiamondElement(element, elementsMap, p);
    case "ellipse":
      return distanceToEllipseElement(element, elementsMap, p);
    case "line":
    case "arrow":
      return distanceToLinearOrFreeDraElement(element, elementsMap, p);
    case "freedraw":
      return distanceToFreeDrawElement(element, elementsMap, p);
  }
};

const distanceToSegmentScalars = (
  x: number,
  y: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number => {
  const C = x2 - x1;
  const D = y2 - y1;
  const A = x - x1;
  const B = y - y1;

  const dot = A * C + B * D;
  const lenSq = C * C + D * D;
  let param = 0;
  if (Number.isFinite(lenSq) && lenSq > 0) {
    const candidate = dot / lenSq;
    if (Number.isFinite(candidate)) {
      param = candidate <= 0 ? 0 : candidate >= 1 ? 1 : candidate;
    }
  }

  const px = x1 + param * C;
  const py = y1 + param * D;
  return Math.hypot(px - x, py - y);
};

const distanceToLocalShape = (
  localEntry: LocalDeconstructedElementShape,
  localP: GlobalPoint,
): number => {
  const [sides, curves] = localEntry.shape;
  const curveBounds = localEntry.curveBounds;
  let minDist = Infinity;

  for (let i = 0; i < sides.length; i++) {
    const d = distanceToLineSegment(localP, sides[i]);
    if (Number.isNaN(d)) {
      return NaN;
    }
    if (d < minDist) {
      minDist = d;
    }
  }

  const px = localP[0];
  const py = localP[1];
  const finitePoint = Number.isFinite(px) && Number.isFinite(py);
  let minDistSq = minDist * minDist;
  let canPruneCurves = finitePoint && Number.isFinite(minDistSq);

  for (let i = 0; i < curves.length; i++) {
    if (canPruneCurves) {
      const cb = curveBounds[i];
      if (
        Number.isFinite(cb[0]) &&
        Number.isFinite(cb[1]) &&
        Number.isFinite(cb[2]) &&
        Number.isFinite(cb[3])
      ) {
        const dx = px < cb[0] ? cb[0] - px : px > cb[2] ? px - cb[2] : 0;
        const dy = py < cb[1] ? cb[1] - py : py > cb[3] ? py - cb[3] : 0;
        if (dx >= minDist || dy >= minDist || dx * dx + dy * dy >= minDistSq) {
          continue;
        }
      }
    }
    const d = curvePointDistance(curves[i], localP);
    if (Number.isNaN(d)) {
      return NaN;
    }
    if (d < minDist) {
      minDist = d;
      minDistSq = d * d;
      canPruneCurves = finitePoint && Number.isFinite(minDistSq);
    }
  }

  return minDist;
};

const distanceToSegmentsAndCurves = (
  sides: readonly LineSegment<GlobalPoint>[],
  curves: readonly Curve<GlobalPoint>[],
  p: GlobalPoint,
): number => {
  let minDist = Infinity;
  const px = p[0];
  const py = p[1];
  const finitePoint = Number.isFinite(px) && Number.isFinite(py);

  for (let i = 0; i < sides.length; i++) {
    const s = sides[i];
    const ax = s[0][0];
    const ay = s[0][1];
    const bx = s[1][0];
    const by = s[1][1];
    if (
      finitePoint &&
      ((px - ax > minDist && px - bx > minDist) ||
        (ax - px > minDist && bx - px > minDist) ||
        (py - ay > minDist && py - by > minDist) ||
        (ay - py > minDist && by - py > minDist)) &&
      Number.isFinite(ax) &&
      Number.isFinite(ay) &&
      Number.isFinite(bx) &&
      Number.isFinite(by)
    ) {
      continue;
    }
    const d = distanceToLineSegment(p, s);
    if (Number.isNaN(d)) {
      return NaN;
    }
    if (d < minDist) {
      minDist = d;
    }
  }

  let minDistSq = minDist * minDist;
  let canPruneCurves = finitePoint && Number.isFinite(minDistSq);

  for (let i = 0; i < curves.length; i++) {
    const c = curves[i];
    if (canPruneCurves) {
      const p0 = c[0];
      const p1 = c[1];
      const p2 = c[2];
      const p3 = c[3];
      const minX = Math.min(p0[0], p1[0], p2[0], p3[0]);
      const maxX = Math.max(p0[0], p1[0], p2[0], p3[0]);
      const minY = Math.min(p0[1], p1[1], p2[1], p3[1]);
      const maxY = Math.max(p0[1], p1[1], p2[1], p3[1]);
      if (
        Number.isFinite(minX) &&
        Number.isFinite(maxX) &&
        Number.isFinite(minY) &&
        Number.isFinite(maxY)
      ) {
        const dx = px < minX ? minX - px : px > maxX ? px - maxX : 0;
        const dy = py < minY ? minY - py : py > maxY ? py - maxY : 0;
        if (dx >= minDist || dy >= minDist || dx * dx + dy * dy >= minDistSq) {
          continue;
        }
      }
    }
    const d = curvePointDistance(c, p);
    if (Number.isNaN(d)) {
      return NaN;
    }
    if (d < minDist) {
      minDist = d;
      minDistSq = d * d;
      canPruneCurves = finitePoint && Number.isFinite(minDistSq);
    }
  }

  return minDist;
};

/**
 * Returns the distance of a point and the provided rectangular-shaped element,
 * accounting for roundness and rotation
 *
 * @param element The rectanguloid element
 * @param p The point to consider
 * @returns The eucledian distance to the outline of the rectanguloid element
 */
const distanceToRectanguloidElement = (
  element: ExcalidrawRectanguloidElement,
  elementsMap: ElementsMap,
  p: GlobalPoint,
) => {
  const canUseDirectCenter =
    (element.type !== "text" || element.containerId == null) &&
    Number.isFinite(element.x) &&
    Number.isFinite(element.y) &&
    Number.isFinite(element.width) &&
    Number.isFinite(element.height) &&
    Number.isFinite(element.angle);

  let rotatedPoint: GlobalPoint;
  if (canUseDirectCenter) {
    if (element.angle === 0) {
      rotatedPoint = p;
    } else {
      const center = pointFrom<GlobalPoint>(
        element.x + element.width / 2,
        element.y + element.height / 2,
      );
      rotatedPoint = pointRotateRads(p, center, -element.angle as Radians);
    }
  } else {
    const center = elementCenterPoint(element, elementsMap);
    // To emulate a rotated rectangle we rotate the point in the inverse angle
    // instead. It's all the same distance-wise.
    rotatedPoint = pointRotateRads(p, center, -element.angle as Radians);
  }

  // Reuse origin-local cached shape + precomputed curve AABBs when possible,
  // while evaluating the 4 straight sides directly in world coordinates so
  // exact boundary checks (`distance <= 0`) preserve bit-exact IEEE-754 parity.
  const localEntry = getLocalDeconstructedRectanguloidElement(element, 0);
  if (localEntry && localEntry.radius !== undefined) {
    const x0 = element.x;
    const y0 = element.y;
    const x1 = x0 + element.width;
    const y1 = y0 + element.height;
    const r = localEntry.radius;
    const lx = x0 + r;
    const rx = x1 - r;
    const ty = y0 + r;
    const by = y1 - r;
    if (
      Number.isFinite(x1) &&
      Number.isFinite(y1) &&
      Number.isFinite(lx) &&
      Number.isFinite(rx) &&
      Number.isFinite(ty) &&
      Number.isFinite(by)
    ) {
      const px = rotatedPoint[0];
      const py = rotatedPoint[1];
      let minDist = Infinity;

      const d0 = distanceToSegmentScalars(px, py, lx, y0, rx, y0);
      if (Number.isNaN(d0)) {
        return NaN;
      }
      if (d0 < minDist) {
        minDist = d0;
      }

      const d1 = distanceToSegmentScalars(px, py, x1, ty, x1, by);
      if (Number.isNaN(d1)) {
        return NaN;
      }
      if (d1 < minDist) {
        minDist = d1;
      }

      const d2 = distanceToSegmentScalars(px, py, rx, y1, lx, y1);
      if (Number.isNaN(d2)) {
        return NaN;
      }
      if (d2 < minDist) {
        minDist = d2;
      }

      const d3 = distanceToSegmentScalars(px, py, x0, by, x0, ty);
      if (Number.isNaN(d3)) {
        return NaN;
      }
      if (d3 < minDist) {
        minDist = d3;
      }

      const curves = localEntry.shape[1];
      const curveBounds = localEntry.curveBounds;
      const localPx = px - x0;
      const localPy = py - y0;
      const finiteLocalPoint =
        Number.isFinite(localPx) && Number.isFinite(localPy);
      let minDistSq = minDist * minDist;
      let canPruneCurves = finiteLocalPoint && Number.isFinite(minDistSq);
      let localP: GlobalPoint | null = null;

      for (let i = 0; i < curves.length; i++) {
        if (canPruneCurves) {
          const cb = curveBounds[i];
          if (
            Number.isFinite(cb[0]) &&
            Number.isFinite(cb[1]) &&
            Number.isFinite(cb[2]) &&
            Number.isFinite(cb[3])
          ) {
            const dx =
              localPx < cb[0]
                ? cb[0] - localPx
                : localPx > cb[2]
                ? localPx - cb[2]
                : 0;
            const dy =
              localPy < cb[1]
                ? cb[1] - localPy
                : localPy > cb[3]
                ? localPy - cb[3]
                : 0;
            if (
              dx >= minDist ||
              dy >= minDist ||
              dx * dx + dy * dy >= minDistSq
            ) {
              continue;
            }
          }
        }
        if (localP === null) {
          localP = pointFrom<GlobalPoint>(localPx, localPy);
        }
        const d = curvePointDistance(curves[i], localP);
        if (Number.isNaN(d)) {
          return NaN;
        }
        if (d < minDist) {
          minDist = d;
          minDistSq = d * d;
          canPruneCurves = finiteLocalPoint && Number.isFinite(minDistSq);
        }
      }

      return minDist;
    }
  }

  // Get the element's building components we can test against
  const [sides, corners] = deconstructRectanguloidElement(element);

  return distanceToSegmentsAndCurves(sides, corners, rotatedPoint);
};

/**
 * Returns the distance of a point and the provided diamond element, accounting
 * for roundness and rotation
 *
 * @param element The diamond element
 * @param p The point to consider
 * @returns The eucledian distance to the outline of the diamond
 */
const distanceToDiamondElement = (
  element: ExcalidrawDiamondElement,
  elementsMap: ElementsMap,
  p: GlobalPoint,
): number => {
  const canUseDirectCenter =
    Number.isFinite(element.x) &&
    Number.isFinite(element.y) &&
    Number.isFinite(element.width) &&
    Number.isFinite(element.height) &&
    Number.isFinite(element.angle);

  let rotatedPoint: GlobalPoint;
  if (canUseDirectCenter) {
    if (element.angle === 0) {
      rotatedPoint = p;
    } else {
      const center = pointFrom<GlobalPoint>(
        element.x + element.width / 2,
        element.y + element.height / 2,
      );
      rotatedPoint = pointRotateRads(p, center, -element.angle as Radians);
    }
  } else {
    const center = elementCenterPoint(element, elementsMap);
    // Rotate the point to the inverse direction to simulate the rotated diamond
    // points. It's all the same distance-wise.
    rotatedPoint = pointRotateRads(p, center, -element.angle as Radians);
  }

  const localEntry = getLocalDeconstructedDiamondElement(element, 0);
  if (localEntry) {
    return distanceToLocalShape(
      localEntry,
      pointFrom<GlobalPoint>(
        rotatedPoint[0] - element.x,
        rotatedPoint[1] - element.y,
      ),
    );
  }

  const [sides, curves] = deconstructDiamondElement(element);

  return distanceToSegmentsAndCurves(sides, curves, rotatedPoint);
};

/**
 * Returns the distance of a point and the provided ellipse element, accounting
 * for roundness and rotation
 *
 * @param element The ellipse element
 * @param p The point to consider
 * @returns The eucledian distance to the outline of the ellipse
 */
const distanceToEllipseElement = (
  element: ExcalidrawEllipseElement,
  elementsMap: ElementsMap,
  p: GlobalPoint,
): number => {
  const canUseDirectCenter =
    Number.isFinite(element.x) &&
    Number.isFinite(element.y) &&
    Number.isFinite(element.width) &&
    Number.isFinite(element.height) &&
    Number.isFinite(element.angle);

  const center = canUseDirectCenter
    ? pointFrom<GlobalPoint>(
        element.x + element.width / 2,
        element.y + element.height / 2,
      )
    : elementCenterPoint(element, elementsMap);
  const rotatedPoint =
    canUseDirectCenter && element.angle === 0
      ? p
      : pointRotateRads(p, center, -element.angle as Radians);
  return ellipseDistanceFromPoint(
    rotatedPoint,
    ellipse(center, element.width / 2, element.height / 2),
  );
};

const distanceToLinearOrFreeDraElement = (
  element: ExcalidrawLinearElement | ExcalidrawFreeDrawElement,
  elementsMap: ElementsMap,
  p: GlobalPoint,
) => {
  const [lines, curves] = deconstructLinearOrFreeDrawElement(
    element,
    elementsMap,
  );
  return distanceToSegmentsAndCurves(lines, curves, p);
};

/**
 * Returns the distance of a point to a freedraw element.
 *
 * @param element The freedraw element
 * @param p The point to consider
 * @returns 0 if the point is within the inked area, otherwise the euclidean
 * distance to the stroke outline
 */
const distanceToFreeDrawElement = (
  element: ExcalidrawFreeDrawElement,
  elementsMap: ElementsMap,
  p: GlobalPoint,
) => {
  const [lines] = deconstructLinearOrFreeDrawElement(element, elementsMap);
  const len = lines.length;

  if (len === 0) {
    return Infinity;
  }

  const px = p[0];
  const py = p[1];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let hasNonFiniteVertex = false;

  for (let i = 0; i < len; i++) {
    const v = lines[i][0];
    const vx = v[0];
    const vy = v[1];
    if (!Number.isFinite(vx) || !Number.isFinite(vy)) {
      hasNonFiniteVertex = true;
      break;
    }
    if (vx < minX) {
      minX = vx;
    }
    if (vx > maxX) {
      maxX = vx;
    }
    if (vy < minY) {
      minY = vy;
    }
    if (vy > maxY) {
      maxY = vy;
    }
  }

  if (
    hasNonFiniteVertex ||
    !Number.isFinite(px) ||
    !Number.isFinite(py) ||
    (px >= minX && px <= maxX && py >= minY && py <= maxY)
  ) {
    const polygon = new Array<GlobalPoint>(len);
    for (let i = 0; i < len; i++) {
      polygon[i] = lines[i][0];
    }
    if (polygonIncludesPointNonZero(p, polygon)) {
      return 0;
    }
  }

  const finitePoint = Number.isFinite(px) && Number.isFinite(py);
  let minDist = Infinity;
  for (let i = 0; i < len; i++) {
    const s = lines[i];
    const ax = s[0][0];
    const ay = s[0][1];
    const bx = s[1][0];
    const by = s[1][1];
    if (
      finitePoint &&
      ((px - ax > minDist && px - bx > minDist) ||
        (ax - px > minDist && bx - px > minDist) ||
        (py - ay > minDist && py - by > minDist) ||
        (ay - py > minDist && by - py > minDist)) &&
      Number.isFinite(ax) &&
      Number.isFinite(ay) &&
      Number.isFinite(bx) &&
      Number.isFinite(by)
    ) {
      continue;
    }
    const d = distanceToLineSegment(p, s);
    if (Number.isNaN(d)) {
      return NaN;
    }
    if (d < minDist) {
      minDist = d;
    }
  }

  return minDist;
};
