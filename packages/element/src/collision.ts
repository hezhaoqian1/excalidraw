import { invariant, isTransparent, type Bounds } from "@excalidraw/common";
import {
  curve,
  curveIntersectLineSegment,
  lineSegment,
  lineSegmentIntersectionPoints,
  pointFrom,
  pointFromVector,
  pointRotateRads,
  pointsEqual,
  polygonIncludesPoint,
  vectorFromPoint,
  vectorNormalize,
  vectorScale,
} from "@excalidraw/math";

import {
  ellipse,
  ellipseSegmentInterceptPoints,
} from "@excalidraw/math/ellipse";

import type {
  Curve,
  GlobalPoint,
  LineSegment,
  LocalPoint,
  Radians,
} from "@excalidraw/math";

import type { AppState, FrameNameBounds } from "@excalidraw/excalidraw/types";

import { isPathALoop } from "./utils";
import {
  doBoundsIntersect,
  elementCenterPoint,
  getCubicBezierCurveBound,
  getDiamondPoints,
  getElementBounds,
} from "./bounds";
import {
  hasBoundTextElement,
  isBoundToContainer,
  isFrameLikeElement,
  isFreeDrawElement,
  isIframeLikeElement,
  isImageElement,
  isLinearElement,
  isTextElement,
} from "./typeChecks";
import {
  deconstructDiamondElement,
  deconstructLinearOrFreeDrawElement,
  deconstructRectanguloidElement,
  getLocalDeconstructedDiamondElement,
  getLocalDeconstructedRectanguloidElement,
} from "./utils";

import { getTextElementWithAccuratePosition } from "./textElement";

import { distanceToElement } from "./distance";

import { maxBindingDistance_simple } from "./binding";

import { hasBackground } from "./comparisons";

import { getFreedrawFillPolygon, getFreedrawMaxStrokeRadius } from "./shape";

import type {
  ElementsMap,
  ExcalidrawBindableElement,
  ExcalidrawDiamondElement,
  ExcalidrawElement,
  ExcalidrawEllipseElement,
  ExcalidrawFreeDrawElement,
  ExcalidrawLinearElement,
  ExcalidrawRectanguloidElement,
  NonDeleted,
  NonDeletedExcalidrawElement,
  NonDeletedSceneElementsMap,
  Ordered,
} from "./types";

export const shouldTestInside = (element: ExcalidrawElement) => {
  if (element.type === "arrow") {
    return false;
  }

  const isDraggableFromInside =
    (hasBackground(element.type) && !isTransparent(element.backgroundColor)) ||
    hasBoundTextElement(element) ||
    isIframeLikeElement(element) ||
    isTextElement(element);

  if (element.type === "line") {
    return isDraggableFromInside && isPathALoop(element.points);
  }

  if (element.type === "freedraw") {
    return isDraggableFromInside && isPathALoop(element.points);
  }

  return isDraggableFromInside || isImageElement(element);
};

export type HitTestArgs = {
  point: GlobalPoint;
  element: ExcalidrawElement;
  threshold: number;
  elementsMap: ElementsMap;
  frameNameBound?: FrameNameBounds | null;
  overrideShouldTestInside?: boolean;
};

let cachedPoint: GlobalPoint | null = null;
let cachedElementId: ExcalidrawElement["id"] | null = null;
let cachedElement: WeakRef<ExcalidrawElement> | null = null;
let cachedThreshold: number = Infinity;
let cachedHit: boolean = false;
let cachedOverrideShouldTestInside = false;
let cachedFrameNameBound: FrameNameBounds | null = null;

const frameNameBoundsEqual = (
  a: FrameNameBounds | null,
  b: FrameNameBounds | null,
) =>
  a === b ||
  (!!a &&
    !!b &&
    a.x === b.x &&
    a.y === b.y &&
    a.width === b.width &&
    a.height === b.height);

const isSimpleBoxElement = (element: ExcalidrawElement): boolean => {
  const type = element.type;
  return (
    type !== "line" &&
    type !== "arrow" &&
    type !== "freedraw" &&
    !(type === "text" && element.containerId != null)
  );
};

const isBindableCandidate = (
  element: NonDeletedExcalidrawElement,
): element is NonDeleted<ExcalidrawBindableElement> => {
  const type = element.type;
  return (
    type === "rectangle" ||
    type === "stickynote" ||
    type === "diamond" ||
    type === "ellipse" ||
    type === "image" ||
    type === "iframe" ||
    type === "embeddable" ||
    type === "frame" ||
    type === "magicframe" ||
    (type === "text" && !element.containerId)
  );
};

const isPointInAxisAlignedBounds = (
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
) => {
  const minX = x1 <= x2 ? x1 : x2;
  const maxX = x1 <= x2 ? x2 : x1;
  const minY = y1 <= y2 ? y1 : y2;
  const maxY = y1 <= y2 ? y2 : y1;
  return px <= maxX && px >= minX && py <= maxY && py >= minY;
};

const isPointInRotatedBoundsScalars = (
  px: number,
  py: number,
  b0: number,
  b1: number,
  b2: number,
  b3: number,
  angle: Radians,
  tolerance = 0,
) => {
  const x1 = b0 - tolerance;
  const y1 = b1 - tolerance;
  const x2 = b2 + tolerance;
  const y2 = b3 + tolerance;
  const minX = x1 <= x2 ? x1 : x2;
  const maxX = x1 <= x2 ? x2 : x1;
  const minY = y1 <= y2 ? y1 : y2;
  const maxY = y1 <= y2 ? y2 : y1;

  let tx = px;
  let ty = py;

  if (angle !== 0) {
    const cx = b0 + (b2 - b0) / 2;
    const cy = b1 + (b3 - b1) / 2;
    const dx = tx - cx;
    const dy = ty - cy;
    // Fast circumscribed-square rejection before computing trig.
    // Rotation around (cx, cy) preserves Euclidean distance, so any rotated
    // point landing inside [minX, maxX] x [minY, maxY] satisfies
    // |dx|, |dy| <= hypot(hx, hy) <= hx + hy.
    const hx = Math.max(Math.abs(minX - cx), Math.abs(maxX - cx));
    const hy = Math.max(Math.abs(minY - cy), Math.abs(maxY - cy));
    const maxRadius = hx + hy + 1e-6;
    if (Math.abs(dx) > maxRadius || Math.abs(dy) > maxRadius) {
      return false;
    }

    const cos = Math.cos(-angle);
    const sin = Math.sin(-angle);
    tx = dx * cos - dy * sin + cx;
    ty = dx * sin + dy * cos + cy;
  }

  return tx <= maxX && tx >= minX && ty <= maxY && ty >= minY;
};

const isPointNearSimpleBox = (
  px: number,
  py: number,
  element: ExcalidrawElement,
  tolerance: number,
): boolean => {
  const x = element.x;
  const y = element.y;
  const w = element.width;
  const h = element.height;
  if (element.angle === 0) {
    const minX = w >= 0 ? x : x + w;
    const maxX = w >= 0 ? x + w : x;
    const minY = h >= 0 ? y : y + h;
    const maxY = h >= 0 ? y + h : y;
    return (
      px - tolerance < maxX &&
      px + tolerance > minX &&
      py - tolerance < maxY &&
      py + tolerance > minY
    );
  }
  const cx = x + w / 2;
  const cy = y + h / 2;
  const maxHalf = (Math.abs(w) + Math.abs(h)) / 2 + tolerance + 1e-6;
  return !(
    px <= cx - maxHalf ||
    px >= cx + maxHalf ||
    py <= cy - maxHalf ||
    py >= cy + maxHalf
  );
};

export const hitElementItself = ({
  point,
  element,
  threshold,
  elementsMap,
  frameNameBound = null,
  overrideShouldTestInside = false,
}: HitTestArgs) => {
  // Return cached result if the same point and element version is tested again.
  // A cached hit stays valid for any larger threshold, while a cached miss
  // stays valid only for a threshold no larger than the cached one (a larger
  // threshold could turn a miss into a hit).
  // Skipped for container-bound labels — their position can change without
  // their version being bumped (see ElementBounds.getBounds).
  if (
    cachedElementId === element.id &&
    cachedPoint &&
    overrideShouldTestInside === cachedOverrideShouldTestInside &&
    (cachedHit ? cachedThreshold <= threshold : cachedThreshold >= threshold) &&
    pointsEqual(point, cachedPoint)
  ) {
    const derefElement = cachedElement?.deref();
    if (
      derefElement &&
      derefElement.id === element.id &&
      derefElement.version === element.version &&
      derefElement.versionNonce === element.versionNonce &&
      !isBoundToContainer(element) &&
      frameNameBoundsEqual(frameNameBound, cachedFrameNameBound)
    ) {
      return cachedHit;
    }
  }

  const px = point[0];
  const py = point[1];

  // Hit test against a frame's name
  const hitFrameName = frameNameBound
    ? isPointInAxisAlignedBounds(
        px,
        py,
        frameNameBound.x - threshold,
        frameNameBound.y - threshold,
        frameNameBound.x + frameNameBound.width + threshold,
        frameNameBound.y + frameNameBound.height + threshold,
      )
    : false;

  // Hit test against the extended, rotated bounding box of the element first
  let hitBounds: boolean;
  if (isSimpleBoxElement(element)) {
    const x = element.x;
    const y = element.y;
    const w = element.width;
    const h = element.height;
    if (element.angle === 0 && w >= 0 && h >= 0) {
      hitBounds =
        px <= x + w + threshold &&
        px >= x - threshold &&
        py <= y + h + threshold &&
        py >= y - threshold;
    } else {
      const b0 = w >= 0 ? x : x + w;
      const b2 = w >= 0 ? x + w : x;
      const b1 = h >= 0 ? y : y + h;
      const b3 = h >= 0 ? y + h : y;
      hitBounds = isPointInRotatedBoundsScalars(
        px,
        py,
        b0,
        b1,
        b2,
        b3,
        element.angle,
        threshold,
      );
    }
  } else {
    const bounds = getElementBounds(element, elementsMap, true);
    const tol =
      element.type === "freedraw"
        ? threshold + getFreedrawMaxStrokeRadius(element)
        : threshold;
    if (
      element.angle === 0 &&
      bounds[0] <= bounds[2] &&
      bounds[1] <= bounds[3]
    ) {
      hitBounds =
        px <= bounds[2] + tol &&
        px >= bounds[0] - tol &&
        py <= bounds[3] + tol &&
        py >= bounds[1] - tol;
    } else {
      hitBounds = isPointInRotatedBoundsScalars(
        px,
        py,
        bounds[0],
        bounds[1],
        bounds[2],
        bounds[3],
        element.angle,
        tol,
      );
    }
  }

  // PERF: Bail out early if the point is not even in the
  // rotated bounding box or not hitting the frame name (saves 99%)
  if (!hitBounds && !hitFrameName) {
    return false;
  }

  // an arrow label's stored coords can be stale. The bounds test above
  // already accounts for it (getElementBounds derives the position
  // internally), but the precise test below reads the element coords
  // directly, so substitute them. Done after the early bail so the common
  // miss path stays allocation-free.
  if (isTextElement(element)) {
    element = getTextElementWithAccuratePosition(element, elementsMap);
  }

  // Do the precise (and relatively costly) hit test
  const hitElement = (
    overrideShouldTestInside ? true : shouldTestInside(element)
  )
    ? // Since `inShape` tests STRICTLY againt the insides of a shape
      // we would need `onShape` as well to include the "borders"
      isPointInElement(point, element, elementsMap) ||
      isPointOnElementOutline(point, element, elementsMap, threshold)
    : isPointOnElementOutline(point, element, elementsMap, threshold);

  const result = hitElement || hitFrameName;

  // Cache end result
  cachedPoint = point;
  cachedElementId = element.id;
  cachedElement = new WeakRef(element);
  cachedThreshold = threshold;
  cachedOverrideShouldTestInside = overrideShouldTestInside;
  cachedFrameNameBound = frameNameBound;
  cachedHit = result;

  return result;
};

export const hitElementBoundingBox = (
  point: GlobalPoint,
  element: ExcalidrawElement,
  elementsMap: ElementsMap,
  tolerance = 0,
) => {
  const px = point[0];
  const py = point[1];
  if (isSimpleBoxElement(element)) {
    const x = element.x;
    const y = element.y;
    const w = element.width;
    const h = element.height;
    if (element.angle === 0 && w >= 0 && h >= 0) {
      return (
        px <= x + w + tolerance &&
        px >= x - tolerance &&
        py <= y + h + tolerance &&
        py >= y - tolerance
      );
    }
    const b0 = w >= 0 ? x : x + w;
    const b2 = w >= 0 ? x + w : x;
    const b1 = h >= 0 ? y : y + h;
    const b3 = h >= 0 ? y + h : y;
    return isPointInRotatedBoundsScalars(
      px,
      py,
      b0,
      b1,
      b2,
      b3,
      element.angle,
      tolerance,
    );
  }
  const bounds = getElementBounds(element, elementsMap, true);
  if (element.angle === 0 && bounds[0] <= bounds[2] && bounds[1] <= bounds[3]) {
    return (
      px <= bounds[2] + tolerance &&
      px >= bounds[0] - tolerance &&
      py <= bounds[3] + tolerance &&
      py >= bounds[1] - tolerance
    );
  }
  return isPointInRotatedBoundsScalars(
    px,
    py,
    bounds[0],
    bounds[1],
    bounds[2],
    bounds[3],
    element.angle,
    tolerance,
  );
};

export const hitElementBoundingBoxOnly = (
  hitArgs: HitTestArgs,
  elementsMap: ElementsMap,
) =>
  !hitElementItself(hitArgs) &&
  // bound text is considered part of the element (even if it's outside the bounding box)
  !hitElementBoundText(hitArgs.point, hitArgs.element, elementsMap) &&
  hitElementBoundingBox(hitArgs.point, hitArgs.element, elementsMap);

export const hitElementBoundText = (
  point: GlobalPoint,
  element: ExcalidrawElement,
  elementsMap: ElementsMap,
): boolean => {
  const boundElements = element.boundElements;
  if (!boundElements || boundElements.length === 0) {
    return false;
  }

  let boundTextElementId: ExcalidrawElement["id"] | null = null;
  for (let i = 0; i < boundElements.length; i++) {
    if (boundElements[i].type === "text") {
      boundTextElementId = boundElements[i].id;
      break;
    }
  }
  if (!boundTextElementId) {
    return false;
  }

  const boundTextElementCandidate = elementsMap.get(boundTextElementId);
  if (!boundTextElementCandidate || !isTextElement(boundTextElementCandidate)) {
    return false;
  }
  const boundTextElement =
    element.type === "arrow" ||
    boundTextElementCandidate.containerId !== element.id
      ? getTextElementWithAccuratePosition(
          boundTextElementCandidate,
          elementsMap,
        )
      : boundTextElementCandidate;

  const bx = boundTextElement.x;
  const by = boundTextElement.y;
  const bw = boundTextElement.width;
  const bh = boundTextElement.height;
  const px = point[0];
  const py = point[1];
  if (boundTextElement.angle === 0) {
    if (bw >= 0 && bh >= 0) {
      if (!(px >= bx && px <= bx + bw && py >= by && py <= by + bh)) {
        return false;
      }
    } else {
      const minX = bw >= 0 ? bx : bx + bw;
      const maxX = bw >= 0 ? bx + bw : bx;
      const minY = bh >= 0 ? by : by + bh;
      const maxY = bh >= 0 ? by + bh : by;
      if (!(px >= minX && px <= maxX && py >= minY && py <= maxY)) {
        return false;
      }
    }
  } else {
    const cx = bx + bw / 2;
    const cy = by + bh / 2;
    const maxHalf = (Math.abs(bw) + Math.abs(bh)) / 2 + 1e-6;
    if (Math.abs(px - cx) > maxHalf || Math.abs(py - cy) > maxHalf) {
      return false;
    }
  }

  return isPointInElement(point, boundTextElement, elementsMap);
};

// Frame children are clipped to their enclosing frame, so a point outside
// the frame cannot hit them
const isPointClippedByFrameId = (
  frameId: ExcalidrawElement["id"],
  px: number,
  py: number,
  elementsMap: ElementsMap,
): boolean => {
  const enclosingFrame = elementsMap.get(frameId);
  if (!enclosingFrame || !isFrameLikeElement(enclosingFrame)) {
    return false;
  }
  if (enclosingFrame.angle === 0) {
    const fx = enclosingFrame.x;
    const fy = enclosingFrame.y;
    const fw = enclosingFrame.width;
    const fh = enclosingFrame.height;
    const minX = fw >= 0 ? fx : fx + fw;
    const maxX = fw >= 0 ? fx + fw : fx;
    const minY = fh >= 0 ? fy : fy + fh;
    const maxY = fh >= 0 ? fy + fh : fy;
    return !(px > minX && px < maxX && py > minY && py < maxY);
  }
  const frameBounds = getElementBounds(enclosingFrame, elementsMap);
  return !(
    px > frameBounds[0] &&
    px < frameBounds[2] &&
    py > frameBounds[1] &&
    py < frameBounds[3]
  );
};

const bindableElementBorderDistanceIfClose = (
  element: NonDeleted<ExcalidrawBindableElement>,
  point: GlobalPoint,
  elementsMap: ElementsMap,
  tolerance: number = 0,
) => {
  // PERF: Run a cheap scalar AABB test to see if the binding element
  // is even close to the element (zero tuple allocation)
  const px = point[0];
  const py = point[1];
  const t = tolerance > 1 ? tolerance : 1;
  if (!isPointNearSimpleBox(px, py, element, t)) {
    return -Infinity;
  }
  if (element.angle !== 0) {
    const elementBounds = getElementBounds(element, elementsMap);
    if (
      !(
        px - t < elementBounds[2] &&
        px + t > elementBounds[0] &&
        py - t < elementBounds[3] &&
        py + t > elementBounds[1]
      )
    ) {
      return -Infinity;
    }
  }

  const isInside = isPointInElement(point, element, elementsMap);
  // frames are only bindable from the outside, so arrows ending inside
  // a frame can bind to its children (or stay unbound)
  if (isInside && isFrameLikeElement(element)) {
    return -Infinity;
  }

  const distance = distanceToElement(element, elementsMap, point);
  if (isInside) {
    return distance;
  }

  return distance > tolerance ? -Infinity : -distance;
};

/**
 * Whether an arrow endpoint at the point could bind to the element: inside it,
 * or within binding distance of its outline. Unlike `getBindingCandidates`,
 * it ignores frame clipping, as frames may not be sized yet (e.g. while
 * converting skeletons, where frames are sized around their children last)
 */
export const isPointInBindingArea = (
  point: GlobalPoint,
  element: NonDeleted<ExcalidrawBindableElement>,
  elementsMap: ElementsMap,
  zoom: AppState["zoom"],
) => {
  const maxDistance = maxBindingDistance_simple(zoom);
  return (
    bindableElementBorderDistanceIfClose(
      element,
      point,
      elementsMap,
      maxDistance,
    ) > -maxDistance
  );
};

type BindingCandidate = {
  element: NonDeleted<ExcalidrawBindableElement>;
  /** distance to the outline: positive inside, negative outside */
  distance: number;
};

/**
 * Whether the element hides what is behind it from binding — an arrow's or a
 * text label's. Images count as opaque, and frames once they support a
 * background.
 */
export const isOpaqueForBinding = (element: ExcalidrawElement) =>
  isImageElement(element) ||
  (hasBackground(element.type) && !isTransparent(element.backgroundColor));

/**
 * Bindable elements within binding distance of the point, front to back.
 * Stops at the first opaque element containing the point, since it hides
 * everything behind it. Locked elements can't be bound to, but still hide
 * what is behind them.
 */
const getBindingCandidates = (
  point: Readonly<GlobalPoint>,
  elements: readonly Ordered<NonDeletedExcalidrawElement>[],
  elementsMap: NonDeletedSceneElementsMap,
  zoom: AppState["zoom"],
): BindingCandidate[] => {
  const maxDistance = maxBindingDistance_simple(zoom);
  const t = maxDistance > 1 ? maxDistance : 1;
  const px = point[0];
  const py = point[1];
  const minPx = px - t;
  const maxPx = px + t;
  const minPy = py - t;
  const maxPy = py + t;
  const candidates: BindingCandidate[] = [];
  // A frame's children sit just below it in z-order, so a frame's background
  // can't end the search: it only hides the non-children behind it
  let occludingFrameId: ExcalidrawElement["id"] | null = null;
  let lastFrameId: ExcalidrawElement["id"] | null = null;
  let lastFrameClipped = false;
  let frameClipCache: Map<ExcalidrawElement["id"], boolean> | null = null;

  // We need to do hit testing from front (end of the array) to back (beginning of the array)
  // because array is ordered from lower z-index to highest and we want element z-index
  // with higher z-index
  for (let index = elements.length - 1; index >= 0; --index) {
    const element = elements[index];

    if (element.isDeleted) {
      invariant(
        false,
        "Elements passed to binding hit tests should not contain deleted elements",
      );
    }

    if (occludingFrameId && element.frameId !== occludingFrameId) {
      continue;
    }

    if (!isBindableCandidate(element)) {
      continue;
    }

    // Fast scalar AABB reject before frame-clip, occlusion, or distance checks.
    // Because `t >= 1 > 0`, any point rejected here can neither lie inside the
    // element (for frame occlusion) nor within `maxDistance` of its border.
    const x = element.x;
    const y = element.y;
    const w = element.width;
    const h = element.height;
    if (element.angle === 0 && w >= 0 && h >= 0) {
      if (!(minPx < x + w && maxPx > x && minPy < y + h && maxPy > y)) {
        continue;
      }
    } else if (!isPointNearSimpleBox(px, py, element, t)) {
      continue;
    }

    if (isFrameLikeElement(element)) {
      if (
        isOpaqueForBinding(element) &&
        isPointInElement(point, element, elementsMap)
      ) {
        occludingFrameId = element.id;
      }
    }

    const frameId = element.frameId;
    if (frameId) {
      let isClipped: boolean;
      if (frameId === lastFrameId) {
        isClipped = lastFrameClipped;
      } else if (lastFrameId === null) {
        isClipped = isPointClippedByFrameId(frameId, px, py, elementsMap);
        lastFrameId = frameId;
        lastFrameClipped = isClipped;
      } else {
        if (frameClipCache === null) {
          frameClipCache = new Map([[lastFrameId, lastFrameClipped]]);
        }
        const cachedClipped = frameClipCache.get(frameId);
        if (cachedClipped !== undefined) {
          isClipped = cachedClipped;
        } else {
          isClipped = isPointClippedByFrameId(frameId, px, py, elementsMap);
          frameClipCache.set(frameId, isClipped);
        }
        lastFrameId = frameId;
        lastFrameClipped = isClipped;
      }
      if (isClipped) {
        continue;
      }
    }

    const distance = bindableElementBorderDistanceIfClose(
      element,
      point,
      elementsMap,
      maxDistance,
    );

    if (distance > -maxDistance) {
      if (!element.locked) {
        candidates.push({ element, distance });
      }

      if (distance >= 0 && isOpaqueForBinding(element)) {
        break;
      }
    }
  }

  return candidates;
};

/**
 * All elements an arrow endpoint at the point could bind to. Always includes
 * the result of `getHoveredElementForBinding` for the same arguments.
 */
export const getAllHoveredElementAtPoint = (
  point: Readonly<GlobalPoint>,
  elements: readonly Ordered<NonDeletedExcalidrawElement>[],
  elementsMap: NonDeletedSceneElementsMap,
  zoom: AppState["zoom"],
): NonDeleted<ExcalidrawBindableElement>[] =>
  getBindingCandidates(point, elements, elementsMap, zoom).map(
    ({ element }) => element,
  );

export const getHoveredElementForBinding = (
  point: Readonly<GlobalPoint>,
  elements: readonly Ordered<NonDeletedExcalidrawElement>[],
  elementsMap: NonDeletedSceneElementsMap,
  zoom: AppState["zoom"],
): NonDeleted<ExcalidrawBindableElement> | null => {
  const candidates = getBindingCandidates(point, elements, elementsMap, zoom);

  if (candidates.length === 0) {
    return null;
  }

  if (candidates.length === 1) {
    return candidates[0].element;
  }

  const closestElements = candidates.sort(
    (a, b) => Math.abs(a.distance) - Math.abs(b.distance),
  );

  const candidate = closestElements[0];
  const [cx1, cy1, cx2, cy2] = getElementBounds(candidate.element, elementsMap);
  const candidateArea = Math.max(
    0.00001,
    Math.abs(cx2 - cx1) * Math.abs(cy2 - cy1),
  );
  // A smaller element overlapping the closest one takes precedence, but only
  // when the point is inside it: otherwise the closest outline wins, e.g. an
  // arrow ending just inside a container's edge next to a nested element
  const overlaps = closestElements
    .filter((c) => c.element !== candidate.element && c.distance >= 0)
    .map((c) => {
      const [x1, y1, x2, y2] = getElementBounds(c.element, elementsMap);
      const overlapWidth = Math.max(0, Math.min(x2, cx2) - Math.max(x1, cx1));
      const overlapHeight = Math.max(0, Math.min(y2, cy2) - Math.max(y1, cy1));
      const area = Math.max(0.00001, Math.abs(x2 - x1) * Math.abs(y2 - y1));

      return {
        ...c,
        overlapPercent: (overlapHeight * overlapWidth) / area,
        relativeArea: area / candidateArea,
      };
    })
    .filter((c) => c.overlapPercent > 0.25 && c.relativeArea < 0.75);

  return candidate.distance >= 0 && overlaps.length > 0
    ? overlaps[0].element
    : candidate.element;
};

/**
 * Intersect a line with an element for binding test
 *
 * @param element
 * @param line
 * @param offset
 * @returns
 */
export const intersectElementWithLineSegment = (
  element: ExcalidrawElement,
  elementsMap: ElementsMap,
  line: LineSegment<GlobalPoint>,
  offset: number = 0,
  onlyFirst = false,
): GlobalPoint[] => {
  // First check if the line intersects the element's axis-aligned bounding box
  // as it is much faster than checking intersection against the element's shape
  const l0x = line[0][0];
  const l0y = line[0][1];
  const l1x = line[1][0];
  const l1y = line[1][1];
  const segMinX = (l0x <= l1x ? l0x : l1x) - offset;
  const segMinY = (l0y <= l1y ? l0y : l1y) - offset;
  const segMaxX = (l0x <= l1x ? l1x : l0x) + offset;
  const segMaxY = (l0y <= l1y ? l1y : l0y) + offset;

  if (isSimpleBoxElement(element) && element.angle === 0) {
    const x = element.x;
    const y = element.y;
    const w = element.width;
    const h = element.height;
    const elMinX = w >= 0 ? x : x + w;
    const elMaxX = w >= 0 ? x + w : x;
    const elMinY = h >= 0 ? y : y + h;
    const elMaxY = h >= 0 ? y + h : y;
    if (
      !(
        segMinX < elMaxX &&
        segMaxX > elMinX &&
        segMinY < elMaxY &&
        segMaxY > elMinY
      )
    ) {
      return [];
    }
  } else {
    const elementBounds = getElementBounds(element, elementsMap);
    if (
      !(
        segMinX < elementBounds[2] &&
        segMaxX > elementBounds[0] &&
        segMinY < elementBounds[3] &&
        segMaxY > elementBounds[1]
      )
    ) {
      return [];
    }
  }

  // Do the actual intersection test against the element's shape
  switch (element.type) {
    case "rectangle":
    case "stickynote":
    case "image":
    case "text":
    case "iframe":
    case "embeddable":
    case "frame":
    case "selection":
    case "magicframe":
      return intersectRectanguloidWithLineSegment(
        element,
        elementsMap,
        line,
        offset,
        onlyFirst,
      );
    case "diamond":
      return intersectDiamondWithLineSegment(
        element,
        elementsMap,
        line,
        offset,
        onlyFirst,
      );
    case "ellipse":
      return intersectEllipseWithLineSegment(
        element,
        elementsMap,
        line,
        offset,
      );
    case "line":
    case "freedraw":
    case "arrow":
      return intersectLinearOrFreeDrawWithLineSegment(
        element,
        line,
        elementsMap,
        onlyFirst,
      );
  }
};

const CURVE_BOUNDS_EPSILON = 1e-6;

const curveIntersections = (
  curves: Curve<GlobalPoint>[],
  segment: LineSegment<GlobalPoint>,
  intersections: GlobalPoint[],
  center: GlobalPoint,
  angle: Radians,
  onlyFirst = false,
) => {
  // Pad the segment bounds so an axis-aligned segment passing exactly through
  // the joint of two curves still overlaps their bounds, as
  // `doBoundsIntersect` treats bounds that only touch as not intersecting
  const b2 = [
    Math.min(segment[0][0], segment[1][0]) - CURVE_BOUNDS_EPSILON,
    Math.min(segment[0][1], segment[1][1]) - CURVE_BOUNDS_EPSILON,
    Math.max(segment[0][0], segment[1][0]) + CURVE_BOUNDS_EPSILON,
    Math.max(segment[0][1], segment[1][1]) + CURVE_BOUNDS_EPSILON,
  ] as Bounds;

  for (const c of curves) {
    // Optimize by doing a cheap bounding box check first
    const b1 = getCubicBezierCurveBound(c[0], c[1], c[2], c[3]);

    if (!doBoundsIntersect(b1, b2)) {
      continue;
    }

    const hits = curveIntersectLineSegment(c, segment);

    if (hits.length > 0) {
      if (angle === 0) {
        for (const j of hits) {
          intersections.push(j);
        }
      } else {
        for (const j of hits) {
          intersections.push(pointRotateRads(j, center, angle));
        }
      }

      if (onlyFirst) {
        return intersections;
      }
    }
  }

  return intersections;
};

const lineIntersections = (
  lines: LineSegment<GlobalPoint>[],
  segment: LineSegment<GlobalPoint>,
  intersections: GlobalPoint[],
  center: GlobalPoint,
  angle: Radians,
  onlyFirst = false,
) => {
  for (const l of lines) {
    const intersection = lineSegmentIntersectionPoints(l, segment);
    if (intersection) {
      intersections.push(
        angle === 0
          ? intersection
          : pointRotateRads(intersection, center, angle),
      );

      if (onlyFirst) {
        return intersections;
      }
    }
  }

  return intersections;
};

const intersectLinearOrFreeDrawWithLineSegment = (
  element: ExcalidrawLinearElement | ExcalidrawFreeDrawElement,
  segment: LineSegment<GlobalPoint>,
  elementsMap: ElementsMap,
  onlyFirst = false,
): GlobalPoint[] => {
  // NOTE: This is the only one which return the decomposed elements
  // rotated! This is due to taking advantage of roughjs definitions.
  const [lines, curves] = deconstructLinearOrFreeDrawElement(
    element,
    elementsMap,
  );
  const intersections: GlobalPoint[] = [];

  for (const l of lines) {
    const intersection = lineSegmentIntersectionPoints(l, segment);
    if (intersection) {
      intersections.push(intersection);

      if (onlyFirst) {
        return intersections;
      }
    }
  }

  for (const c of curves) {
    // Optimize by doing a cheap bounding box check first
    const b1 = getCubicBezierCurveBound(c[0], c[1], c[2], c[3]);
    const b2 = [
      Math.min(segment[0][0], segment[1][0]),
      Math.min(segment[0][1], segment[1][1]),
      Math.max(segment[0][0], segment[1][0]),
      Math.max(segment[0][1], segment[1][1]),
    ] as Bounds;

    if (!doBoundsIntersect(b1, b2)) {
      continue;
    }

    const hits = curveIntersectLineSegment(c, segment, {
      iterLimit: 10,
    });

    if (hits.length > 0) {
      intersections.push(...hits);

      if (onlyFirst) {
        return intersections;
      }
    }
  }

  return intersections;
};

const intersectLocalDeconstructedShape = (
  localLines: readonly LineSegment<GlobalPoint>[],
  localCurves: readonly Curve<GlobalPoint>[],
  localCurveBounds: readonly Bounds[],
  rotatedIntersector: LineSegment<GlobalPoint>,
  offsetX: number,
  offsetY: number,
  center: GlobalPoint,
  angle: Radians,
  onlyFirst: boolean,
  worldSides?: readonly LineSegment<GlobalPoint>[],
): GlobalPoint[] => {
  const intersections: GlobalPoint[] = [];

  if (worldSides) {
    for (let i = 0; i < worldSides.length; i++) {
      const hit = lineSegmentIntersectionPoints(
        worldSides[i],
        rotatedIntersector,
      );
      if (hit) {
        intersections.push(
          angle === 0 ? hit : pointRotateRads(hit, center, angle),
        );
        if (onlyFirst) {
          return intersections;
        }
      }
    }
  } else {
    for (let i = 0; i < localLines.length; i++) {
      const l = localLines[i];
      const worldLine = lineSegment<GlobalPoint>(
        pointFrom<GlobalPoint>(l[0][0] + offsetX, l[0][1] + offsetY),
        pointFrom<GlobalPoint>(l[1][0] + offsetX, l[1][1] + offsetY),
      );
      const hit = lineSegmentIntersectionPoints(worldLine, rotatedIntersector);
      if (hit) {
        intersections.push(
          angle === 0 ? hit : pointRotateRads(hit, center, angle),
        );
        if (onlyFirst) {
          return intersections;
        }
      }
    }
  }

  const s0x = rotatedIntersector[0][0] - offsetX;
  const s0y = rotatedIntersector[0][1] - offsetY;
  const s1x = rotatedIntersector[1][0] - offsetX;
  const s1y = rotatedIntersector[1][1] - offsetY;
  const b2MinX = Math.min(s0x, s1x) - CURVE_BOUNDS_EPSILON;
  const b2MinY = Math.min(s0y, s1y) - CURVE_BOUNDS_EPSILON;
  const b2MaxX = Math.max(s0x, s1x) + CURVE_BOUNDS_EPSILON;
  const b2MaxY = Math.max(s0y, s1y) + CURVE_BOUNDS_EPSILON;

  for (let i = 0; i < localCurves.length; i++) {
    const b1 = localCurveBounds[i];
    if (
      !(b1[0] < b2MaxX && b1[2] > b2MinX && b1[1] < b2MaxY && b1[3] > b2MinY)
    ) {
      continue;
    }

    const c = localCurves[i];
    const worldCurve = curve<GlobalPoint>(
      pointFrom<GlobalPoint>(c[0][0] + offsetX, c[0][1] + offsetY),
      pointFrom<GlobalPoint>(c[1][0] + offsetX, c[1][1] + offsetY),
      pointFrom<GlobalPoint>(c[2][0] + offsetX, c[2][1] + offsetY),
      pointFrom<GlobalPoint>(c[3][0] + offsetX, c[3][1] + offsetY),
    );
    const hits = curveIntersectLineSegment(worldCurve, rotatedIntersector);
    if (hits.length > 0) {
      for (let j = 0; j < hits.length; j++) {
        intersections.push(
          angle === 0 ? hits[j] : pointRotateRads(hits[j], center, angle),
        );
      }
      if (onlyFirst) {
        return intersections;
      }
    }
  }

  return intersections;
};

const intersectRectanguloidWithLineSegment = (
  element: ExcalidrawRectanguloidElement,
  elementsMap: ElementsMap,
  segment: LineSegment<GlobalPoint>,
  offset: number = 0,
  onlyFirst = false,
): GlobalPoint[] => {
  const angle = element.angle;
  let center: GlobalPoint;
  let rotatedIntersector: LineSegment<GlobalPoint>;
  if (angle === 0) {
    center = segment[0];
    rotatedIntersector = segment;
  } else {
    center = elementCenterPoint(element, elementsMap);
    // To emulate a rotated rectangle we rotate the point in the inverse angle
    // instead. It's all the same distance-wise.
    const rotatedA = pointRotateRads<GlobalPoint>(
      segment[0],
      center,
      -angle as Radians,
    );
    const rotatedB = pointRotateRads<GlobalPoint>(
      segment[1],
      center,
      -angle as Radians,
    );
    rotatedIntersector = lineSegment(rotatedA, rotatedB);
  }

  const localEntry = getLocalDeconstructedRectanguloidElement(element, offset);
  if (localEntry) {
    let worldSides: LineSegment<GlobalPoint>[] | undefined;
    const radius = localEntry.radius;
    if (
      radius !== undefined &&
      radius > 0 &&
      element.width > 0 &&
      element.height > 0
    ) {
      const x0 = element.x;
      const y0 = element.y;
      const x1 = x0 + element.width;
      const y1 = y0 + element.height;
      const eff = offset > 0 ? offset : 0;
      if (
        Number.isFinite(x1) &&
        Number.isFinite(y1) &&
        Number.isFinite(x0 - eff) &&
        Number.isFinite(x1 + eff) &&
        Number.isFinite(y0 - eff) &&
        Number.isFinite(y1 + eff) &&
        x0 + radius !== x0 &&
        x1 - radius !== x1 &&
        y0 + radius !== y0 &&
        y1 - radius !== y1
      ) {
        worldSides = [
          lineSegment<GlobalPoint>(
            pointFrom<GlobalPoint>(x0 + radius, y0 - eff),
            pointFrom<GlobalPoint>(x1 - radius, y0 - eff),
          ),
          lineSegment<GlobalPoint>(
            pointFrom<GlobalPoint>(x1 + eff, y0 + radius),
            pointFrom<GlobalPoint>(x1 + eff, y1 - radius),
          ),
          lineSegment<GlobalPoint>(
            pointFrom<GlobalPoint>(x1 - radius, y1 + eff),
            pointFrom<GlobalPoint>(x0 + radius, y1 + eff),
          ),
          lineSegment<GlobalPoint>(
            pointFrom<GlobalPoint>(x0 - eff, y1 - radius),
            pointFrom<GlobalPoint>(x0 - eff, y0 + radius),
          ),
        ];
      }
    }
    return intersectLocalDeconstructedShape(
      localEntry.shape[0],
      localEntry.shape[1],
      localEntry.curveBounds,
      rotatedIntersector,
      element.x,
      element.y,
      center,
      angle,
      onlyFirst,
      worldSides,
    );
  }

  // Fallback for non-finite coordinates/dimensions
  const [sides, corners] = deconstructRectanguloidElement(element, offset);

  const intersections: GlobalPoint[] = [];

  lineIntersections(
    sides,
    rotatedIntersector,
    intersections,
    center,
    angle,
    onlyFirst,
  );

  if (onlyFirst && intersections.length > 0) {
    return intersections;
  }

  curveIntersections(
    corners,
    rotatedIntersector,
    intersections,
    center,
    angle,
    onlyFirst,
  );

  return intersections;
};

/**
 *
 * @param element
 * @param a
 * @param b
 * @returns
 */
const intersectDiamondWithLineSegment = (
  element: ExcalidrawDiamondElement,
  elementsMap: ElementsMap,
  l: LineSegment<GlobalPoint>,
  offset: number = 0,
  onlyFirst = false,
): GlobalPoint[] => {
  const angle = element.angle;
  let center: GlobalPoint;
  let rotatedIntersector: LineSegment<GlobalPoint>;
  if (angle === 0) {
    center = l[0];
    rotatedIntersector = l;
  } else {
    center = elementCenterPoint(element, elementsMap);

    // Rotate the point to the inverse direction to simulate the rotated diamond
    // points. It's all the same distance-wise.
    const rotatedA = pointRotateRads(l[0], center, -angle as Radians);
    const rotatedB = pointRotateRads(l[1], center, -angle as Radians);
    rotatedIntersector = lineSegment(rotatedA, rotatedB);
  }

  const localEntry = getLocalDeconstructedDiamondElement(element, offset);
  if (localEntry) {
    return intersectLocalDeconstructedShape(
      localEntry.shape[0],
      localEntry.shape[1],
      localEntry.curveBounds,
      rotatedIntersector,
      element.x,
      element.y,
      center,
      angle,
      onlyFirst,
    );
  }

  const [sides, corners] = deconstructDiamondElement(element, offset);
  const intersections: GlobalPoint[] = [];

  lineIntersections(
    sides,
    rotatedIntersector,
    intersections,
    center,
    angle,
    onlyFirst,
  );

  if (onlyFirst && intersections.length > 0) {
    return intersections;
  }

  curveIntersections(
    corners,
    rotatedIntersector,
    intersections,
    center,
    angle,
    onlyFirst,
  );

  return intersections;
};

/**
 *
 * @param element
 * @param a
 * @param b
 * @returns
 */
const intersectEllipseWithLineSegment = (
  element: ExcalidrawEllipseElement,
  elementsMap: ElementsMap,
  l: LineSegment<GlobalPoint>,
  offset: number = 0,
): GlobalPoint[] => {
  const angle = element.angle;
  if (angle === 0) {
    const center = pointFrom<GlobalPoint>(
      element.x + element.width / 2,
      element.y + element.height / 2,
    );
    return ellipseSegmentInterceptPoints(
      ellipse(center, element.width / 2 + offset, element.height / 2 + offset),
      l,
    );
  }

  const center = elementCenterPoint(element, elementsMap);

  const rotatedA = pointRotateRads(l[0], center, -angle as Radians);
  const rotatedB = pointRotateRads(l[1], center, -angle as Radians);

  return ellipseSegmentInterceptPoints(
    ellipse(center, element.width / 2 + offset, element.height / 2 + offset),
    lineSegment(rotatedA, rotatedB),
  ).map((p) => pointRotateRads(p, center, angle));
};

/**
 * Check if the given point is considered on the given shape's border
 *
 * @param point
 * @param element
 * @param tolerance
 * @returns
 */
const isPointOnElementOutline = (
  point: GlobalPoint,
  element: ExcalidrawElement,
  elementsMap: ElementsMap,
  tolerance = 1,
) => distanceToElement(element, elementsMap, point) <= tolerance;

/**
 * Check if the given point is considered inside the element's border
 *
 * @param point
 * @param element
 * @returns
 */
export const isPointInElement = (
  point: GlobalPoint,
  element: ExcalidrawElement,
  elementsMap: ElementsMap,
) => {
  if (
    (isLinearElement(element) || isFreeDrawElement(element)) &&
    !isPathALoop(element.points)
  ) {
    // There isn't any "inside" for a non-looping path
    return false;
  }

  if (isFreeDrawElement(element)) {
    // Test before the rotated-bounds check below: the smoothed fill can bulge
    // past the recorded points, and how much of it those bounds would clip
    // depends on the angle. An asymmetric loop's rotated bounds center is also
    // not its rotation pivot.
    const [x1, y1, x2, y2] = getElementBounds(element, elementsMap, true);
    const [px, py] = pointRotateRads(
      point,
      pointFrom<GlobalPoint>((x1 + x2) / 2, (y1 + y2) / 2),
      -element.angle as Radians,
    );

    // The fill follows the centerline rather than the stroke outline, and uses
    // the same even-odd rule as RoughJS's filled curves.
    return polygonIncludesPoint(
      pointFrom<LocalPoint>(px - element.x, py - element.y),
      getFreedrawFillPolygon(element),
    );
  }

  const [x1, y1, x2, y2] = getElementBounds(element, elementsMap);

  if (!isPointInAxisAlignedBounds(point[0], point[1], x1, y1, x2, y2)) {
    return false;
  }

  const center = pointFrom<GlobalPoint>((x1 + x2) / 2, (y1 + y2) / 2);
  const otherPoint = pointFromVector(
    vectorScale(
      vectorNormalize(vectorFromPoint(point, center, 0.1)),
      Math.max(element.width, element.height) * 2,
    ),
    center,
  );
  const intersector = lineSegment(point, otherPoint);
  const intersections = intersectElementWithLineSegment(
    element,
    elementsMap,
    intersector,
  ).filter((p, pos, arr) => arr.findIndex((q) => pointsEqual(q, p)) === pos);

  return intersections.length % 2 === 1;
};

export const isBindableElementInsideOtherBindable = (
  innerElement: ExcalidrawBindableElement,
  outerElement: ExcalidrawBindableElement,
  elementsMap: ElementsMap,
): boolean => {
  // Get corner points of the inner element based on its type
  const getCornerPoints = (
    element: ExcalidrawElement,
    offset: number,
  ): GlobalPoint[] => {
    const { x, y, width, height, angle } = element;
    const center = elementCenterPoint(element, elementsMap);

    if (element.type === "diamond") {
      // Diamond has 4 corner points at the middle of each side
      const [topX, topY, rightX, rightY, bottomX, bottomY, leftX, leftY] =
        getDiamondPoints(element);
      const corners: GlobalPoint[] = [
        pointFrom(x + topX, y + topY - offset), // top
        pointFrom(x + rightX + offset, y + rightY), // right
        pointFrom(x + bottomX, y + bottomY + offset), // bottom
        pointFrom(x + leftX - offset, y + leftY), // left
      ];
      return corners.map((corner) => pointRotateRads(corner, center, angle));
    }
    if (element.type === "ellipse") {
      // For ellipse, test points at the extremes (top, right, bottom, left)
      const cx = x + width / 2;
      const cy = y + height / 2;
      const rx = width / 2;
      const ry = height / 2;
      const corners: GlobalPoint[] = [
        pointFrom(cx, cy - ry - offset), // top
        pointFrom(cx + rx + offset, cy), // right
        pointFrom(cx, cy + ry + offset), // bottom
        pointFrom(cx - rx - offset, cy), // left
      ];
      return corners.map((corner) => pointRotateRads(corner, center, angle));
    }
    // Rectangle and other rectangular shapes (image, text, etc.)
    const corners: GlobalPoint[] = [
      pointFrom(x - offset, y - offset), // top-left
      pointFrom(x + width + offset, y - offset), // top-right
      pointFrom(x + width + offset, y + height + offset), // bottom-right
      pointFrom(x - offset, y + height + offset), // bottom-left
    ];
    return corners.map((corner) => pointRotateRads(corner, center, angle));
  };

  const offset = (-1 * Math.max(innerElement.width, innerElement.height)) / 20; // 5% offset
  const innerCorners = getCornerPoints(innerElement, offset);

  // Check if all corner points of the inner element are inside the outer element
  return innerCorners.every((corner) =>
    isPointInElement(corner, outerElement, elementsMap),
  );
};
