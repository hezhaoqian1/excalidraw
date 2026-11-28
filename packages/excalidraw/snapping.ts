import {
  pointFrom,
  pointRotateRads,
  rangeInclusive,
  rangeIntersection,
  type GlobalPoint,
} from "@excalidraw/math";

import { TOOL_TYPE, KEYS } from "@excalidraw/common";
import { getCommonBounds, getElementAbsoluteCoords } from "@excalidraw/element";
import { isBoundToContainer } from "@excalidraw/element";

import { getMaximumGroups } from "@excalidraw/element";

import {
  getSelectedElements,
  getVisibleAndNonSelectedElements,
} from "@excalidraw/element";

import type { InclusiveRange } from "@excalidraw/math";

import type { Bounds } from "@excalidraw/common";
import type { MaybeTransformHandleType } from "@excalidraw/element";
import type {
  ElementsMap,
  ExcalidrawElement,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";

import type {
  AppClassProperties,
  AppState,
  KeyboardModifiersObject,
} from "./types";

const SNAP_DISTANCE = 8;

// do not comput more gaps per axis than this limit
// TODO increase or remove once we optimize
const VISIBLE_GAPS_LIMIT_PER_AXIS = 99999;

// snap distance with zoom value taken into consideration
export const getSnapDistance = (zoomValue: number) => {
  return SNAP_DISTANCE / zoomValue;
};

type Vector2D = {
  x: number;
  y: number;
};

type PointPair = [GlobalPoint, GlobalPoint];

export type PointSnap = {
  type: "point";
  points: PointPair;
  offset: number;
};

export type Gap = {
  //  start side ↓     length
  // ┌───────────┐◄───────────────►
  // │           │-----------------┌───────────┐
  // │  start    │       ↑         │           │
  // │  element  │    overlap      │  end      │
  // │           │       ↓         │  element  │
  // └───────────┘-----------------│           │
  //                               └───────────┘
  //                               ↑ end side
  startBounds: Bounds;
  endBounds: Bounds;
  startSide: [GlobalPoint, GlobalPoint];
  endSide: [GlobalPoint, GlobalPoint];
  overlap: InclusiveRange;
  length: number;
};

export type GapSnap = {
  type: "gap";
  direction:
    | "center_horizontal"
    | "center_vertical"
    | "side_left"
    | "side_right"
    | "side_top"
    | "side_bottom";
  gap: Gap;
  offset: number;
};

export type GapSnaps = GapSnap[];

export type Snap = GapSnap | PointSnap;
export type Snaps = Snap[];

export type PointSnapLine = {
  type: "points";
  points: GlobalPoint[];
};

export type PointerSnapLine = {
  type: "pointer";
  points: PointPair;
  direction: "horizontal" | "vertical";
};

export type GapSnapLine = {
  type: "gap";
  direction: "horizontal" | "vertical";
  points: PointPair;
};

export type SnapLine = PointSnapLine | GapSnapLine | PointerSnapLine;

const ROUND_FACTOR = 1e6;
const POINT_SEARCH_EPS = 1 / ROUND_FACTOR;

const round = (x: number) => {
  const rounded = Math.round(x * ROUND_FACTOR) / ROUND_FACTOR;
  return rounded === 0 ? 0 : rounded;
};

export const areSnapLinesEqual = (
  a: readonly SnapLine[],
  b: readonly SnapLine[],
): boolean => {
  if (a === b) {
    return true;
  }
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i++) {
    const lineA = a[i];
    const lineB = b[i];
    if (lineA.type !== lineB.type) {
      return false;
    }
    if (
      "direction" in lineA &&
      "direction" in lineB &&
      lineA.direction !== lineB.direction
    ) {
      return false;
    }
    const pointsA = lineA.points;
    const pointsB = lineB.points;
    if (pointsA.length !== pointsB.length) {
      return false;
    }
    for (let j = 0; j < pointsA.length; j++) {
      if (pointsA[j][0] !== pointsB[j][0] || pointsA[j][1] !== pointsB[j][1]) {
        return false;
      }
    }
  }
  return true;
};

type IndexedSnapPoint = {
  point: GlobalPoint;
  index: number;
};

type IndexedGap = {
  gap: Gap;
  index: number;
};

type GapIntervalIndex = {
  items: IndexedGap[];
  prefixMaxOverlapEnd: Float64Array;
};

type VisibleGaps = {
  verticalGaps: Gap[];
  horizontalGaps: Gap[];
};

const buildGapIntervalIndex = (gaps: readonly Gap[]): GapIntervalIndex => {
  const len = gaps.length;
  const items: IndexedGap[] = [];
  for (let i = 0; i < len; i++) {
    const gap = gaps[i];
    if (Number.isFinite(gap.overlap[0]) && Number.isFinite(gap.overlap[1])) {
      items.push({ gap, index: i });
    }
  }
  items.sort(
    (a, b) => a.gap.overlap[0] - b.gap.overlap[0] || a.index - b.index,
  );

  const validLen = items.length;
  const prefixMaxOverlapEnd = new Float64Array(validLen);
  let runningMax = -Infinity;
  for (let i = 0; i < validLen; i++) {
    const end = items[i].gap.overlap[1];
    if (end > runningMax) {
      runningMax = end;
    }
    prefixMaxOverlapEnd[i] = runningMax;
  }

  return { items, prefixMaxOverlapEnd };
};

const lowerBoundPoint = (
  items: readonly IndexedSnapPoint[],
  target: number,
  axis: 0 | 1,
): number => {
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (items[mid].point[axis] < target) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
};

const upperBoundGapOverlapStart = (
  items: readonly IndexedGap[],
  target: number,
): number => {
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (items[mid].gap.overlap[0] <= target) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
};

// -----------------------------------------------------------------------------

export class SnapCache {
  private static referenceSnapPoints: GlobalPoint[] | null = null;
  private static sortedPointsByX: IndexedSnapPoint[] | null = null;
  private static sortedPointsByY: IndexedSnapPoint[] | null = null;

  private static visibleGaps: VisibleGaps | null = null;
  private static horizontalGapIndex: GapIntervalIndex | null = null;
  private static verticalGapIndex: GapIntervalIndex | null = null;

  public static setReferenceSnapPoints = (snapPoints: GlobalPoint[] | null) => {
    SnapCache.referenceSnapPoints = snapPoints;
    if (snapPoints) {
      const len = snapPoints.length;
      const byX: IndexedSnapPoint[] = [];
      const byY: IndexedSnapPoint[] = [];
      for (let i = 0; i < len; i++) {
        const point = snapPoints[i];
        const finiteX = Number.isFinite(point[0]);
        const finiteY = Number.isFinite(point[1]);
        if (finiteX || finiteY) {
          const item: IndexedSnapPoint = { point, index: i };
          if (finiteX) {
            byX.push(item);
          }
          if (finiteY) {
            byY.push(item);
          }
        }
      }
      byX.sort((a, b) => a.point[0] - b.point[0] || a.index - b.index);
      byY.sort((a, b) => a.point[1] - b.point[1] || a.index - b.index);
      SnapCache.sortedPointsByX = byX;
      SnapCache.sortedPointsByY = byY;
    } else {
      SnapCache.sortedPointsByX = null;
      SnapCache.sortedPointsByY = null;
    }
  };

  public static getReferenceSnapPoints = () => {
    return SnapCache.referenceSnapPoints;
  };

  public static getSortedPointsByX = () => {
    return SnapCache.sortedPointsByX;
  };

  public static getSortedPointsByY = () => {
    return SnapCache.sortedPointsByY;
  };

  public static setVisibleGaps = (gaps: VisibleGaps | null) => {
    SnapCache.visibleGaps = gaps;
    if (gaps) {
      SnapCache.horizontalGapIndex = buildGapIntervalIndex(gaps.horizontalGaps);
      SnapCache.verticalGapIndex = buildGapIntervalIndex(gaps.verticalGaps);
    } else {
      SnapCache.horizontalGapIndex = null;
      SnapCache.verticalGapIndex = null;
    }
  };

  public static getVisibleGaps = () => {
    return SnapCache.visibleGaps;
  };

  public static getHorizontalGapIndex = () => {
    return SnapCache.horizontalGapIndex;
  };

  public static getVerticalGapIndex = () => {
    return SnapCache.verticalGapIndex;
  };

  public static destroy = () => {
    SnapCache.referenceSnapPoints = null;
    SnapCache.sortedPointsByX = null;
    SnapCache.sortedPointsByY = null;
    SnapCache.visibleGaps = null;
    SnapCache.horizontalGapIndex = null;
    SnapCache.verticalGapIndex = null;
  };
}

// -----------------------------------------------------------------------------

export const isGridModeEnabled = (app: AppClassProperties): boolean =>
  app.props.gridModeEnabled ?? app.state.gridModeEnabled;

export const isSnappingEnabled = ({
  event,
  app,
  selectedElements,
}: {
  app: AppClassProperties;
  event: KeyboardModifiersObject;
  selectedElements: readonly NonDeletedExcalidrawElement[];
}) => {
  if (event) {
    // Allow snapping for lasso tool when dragging selected elements
    // but not during lasso selection phase
    const isLassoDragging =
      app.state.activeTool.type === "lasso" &&
      app.state.selectedElementsAreBeingDragged;

    return (
      (app.state.activeTool.type !== "lasso" || isLassoDragging) &&
      ((app.state.objectsSnapModeEnabled && !event[KEYS.CTRL_OR_CMD]) ||
        (!app.state.objectsSnapModeEnabled &&
          event[KEYS.CTRL_OR_CMD] &&
          !isGridModeEnabled(app)))
    );
  }

  // do not suggest snaps for an arrow to give way to binding
  if (selectedElements.length === 1 && selectedElements[0].type === "arrow") {
    return false;
  }
  return app.state.objectsSnapModeEnabled;
};

export const areRoughlyEqual = (a: number, b: number, precision = 0.01) => {
  return Math.abs(a - b) <= precision;
};

export const getElementsCorners = (
  elements: readonly NonDeletedExcalidrawElement[],
  elementsMap: ElementsMap,
  {
    omitCenter,
    boundingBoxCorners,
    dragOffset,
    baseBounds,
  }: {
    omitCenter?: boolean;
    boundingBoxCorners?: boolean;
    dragOffset?: Vector2D;
    baseBounds?: Bounds;
  } = {
    omitCenter: false,
    boundingBoxCorners: false,
  },
): GlobalPoint[] => {
  let result: GlobalPoint[] = [];

  if (elements.length === 1) {
    const element = elements[0];

    let [x1, y1, x2, y2, cx, cy] = getElementAbsoluteCoords(
      element,
      elementsMap,
    );

    if (dragOffset) {
      x1 += dragOffset.x;
      x2 += dragOffset.x;
      cx += dragOffset.x;

      y1 += dragOffset.y;
      y2 += dragOffset.y;
      cy += dragOffset.y;
    }

    const halfWidth = (x2 - x1) / 2;
    const halfHeight = (y2 - y1) / 2;

    if (
      (element.type === "diamond" || element.type === "ellipse") &&
      !boundingBoxCorners
    ) {
      const leftMid = pointRotateRads<GlobalPoint>(
        pointFrom(x1, y1 + halfHeight),
        pointFrom(cx, cy),
        element.angle,
      );
      const topMid = pointRotateRads<GlobalPoint>(
        pointFrom(x1 + halfWidth, y1),
        pointFrom(cx, cy),
        element.angle,
      );
      const rightMid = pointRotateRads<GlobalPoint>(
        pointFrom(x2, y1 + halfHeight),
        pointFrom(cx, cy),
        element.angle,
      );
      const bottomMid = pointRotateRads<GlobalPoint>(
        pointFrom(x1 + halfWidth, y2),
        pointFrom(cx, cy),
        element.angle,
      );
      const center = pointFrom<GlobalPoint>(cx, cy);

      result = omitCenter
        ? [leftMid, topMid, rightMid, bottomMid]
        : [leftMid, topMid, rightMid, bottomMid, center];
    } else {
      const topLeft = pointRotateRads<GlobalPoint>(
        pointFrom(x1, y1),
        pointFrom(cx, cy),
        element.angle,
      );
      const topRight = pointRotateRads<GlobalPoint>(
        pointFrom(x2, y1),
        pointFrom(cx, cy),
        element.angle,
      );
      const bottomLeft = pointRotateRads<GlobalPoint>(
        pointFrom(x1, y2),
        pointFrom(cx, cy),
        element.angle,
      );
      const bottomRight = pointRotateRads<GlobalPoint>(
        pointFrom(x2, y2),
        pointFrom(cx, cy),
        element.angle,
      );
      const center = pointFrom<GlobalPoint>(cx, cy);

      result = omitCenter
        ? [topLeft, topRight, bottomLeft, bottomRight]
        : [topLeft, topRight, bottomLeft, bottomRight, center];
    }
  } else if (elements.length > 1) {
    const [baseMinX, baseMinY, baseMaxX, baseMaxY] =
      baseBounds ?? getCommonBounds(elements, elementsMap);
    const offsetX = dragOffset?.x ?? 0;
    const offsetY = dragOffset?.y ?? 0;
    const minX = baseMinX + offsetX;
    const minY = baseMinY + offsetY;
    const maxX = baseMaxX + offsetX;
    const maxY = baseMaxY + offsetY;
    const width = maxX - minX;
    const height = maxY - minY;

    const topLeft = pointFrom<GlobalPoint>(minX, minY);
    const topRight = pointFrom<GlobalPoint>(maxX, minY);
    const bottomLeft = pointFrom<GlobalPoint>(minX, maxY);
    const bottomRight = pointFrom<GlobalPoint>(maxX, maxY);
    const center = pointFrom<GlobalPoint>(minX + width / 2, minY + height / 2);

    result = omitCenter
      ? [topLeft, topRight, bottomLeft, bottomRight]
      : [topLeft, topRight, bottomLeft, bottomRight, center];
  }

  return result.map((p) => pointFrom(round(p[0]), round(p[1])));
};

const getReferenceElements = (
  elements: readonly NonDeletedExcalidrawElement[],
  selectedElements: readonly ExcalidrawElement[],
  appState: AppState,
  elementsMap: ElementsMap,
) =>
  getVisibleAndNonSelectedElements(
    elements,
    selectedElements,
    appState,
    elementsMap,
  );

const getReferenceGroups = (
  elements: readonly NonDeletedExcalidrawElement[],
  selectedElements: readonly NonDeletedExcalidrawElement[],
  appState: AppState,
  elementsMap: ElementsMap,
): NonDeletedExcalidrawElement[][] => {
  const referenceElements = getReferenceElements(
    elements,
    selectedElements,
    appState,
    elementsMap,
  );
  return getMaximumGroups(referenceElements, elementsMap).filter(
    (elementsGroup) =>
      !(elementsGroup.length === 1 && isBoundToContainer(elementsGroup[0])),
  );
};

const computeVisibleGapsFromGroups = (
  referenceGroups: readonly (readonly NonDeletedExcalidrawElement[])[],
  elementsMap: ElementsMap,
): VisibleGaps => {
  const referenceBounds: Bounds[] = new Array(referenceGroups.length);
  for (let i = 0; i < referenceGroups.length; i++) {
    const b = getCommonBounds(referenceGroups[i], elementsMap);
    referenceBounds[i] = [round(b[0]), round(b[1]), round(b[2]), round(b[3])];
  }

  const horizontallySorted = referenceBounds.sort((a, b) => a[0] - b[0]);

  const horizontalGaps: Gap[] = [];

  let c = 0;

  horizontal: for (let i = 0; i < horizontallySorted.length; i++) {
    const startBounds = horizontallySorted[i];
    const startMinY = startBounds[1];
    const startMaxX = startBounds[2];
    const startMaxY = startBounds[3];

    for (let j = i + 1; j < horizontallySorted.length; j++) {
      if (++c > VISIBLE_GAPS_LIMIT_PER_AXIS) {
        break horizontal;
      }

      const endBounds = horizontallySorted[j];
      const endMinX = endBounds[0];
      const endMinY = endBounds[1];
      const endMaxY = endBounds[3];

      if (startMaxX < endMinX && startMinY <= endMaxY && endMinY <= startMaxY) {
        horizontalGaps.push({
          startBounds,
          endBounds,
          startSide: [
            pointFrom(startMaxX, startMinY),
            pointFrom(startMaxX, startMaxY),
          ],
          endSide: [pointFrom(endMinX, endMinY), pointFrom(endMinX, endMaxY)],
          length: endMinX - startMaxX,
          overlap: rangeInclusive(
            Math.max(startMinY, endMinY),
            Math.min(startMaxY, endMaxY),
          ),
        });
      }
    }
  }

  const verticallySorted = referenceBounds.sort((a, b) => a[1] - b[1]);

  const verticalGaps: Gap[] = [];

  c = 0;

  vertical: for (let i = 0; i < verticallySorted.length; i++) {
    const startBounds = verticallySorted[i];
    const startMinX = startBounds[0];
    const startMaxX = startBounds[2];
    const startMaxY = startBounds[3];

    for (let j = i + 1; j < verticallySorted.length; j++) {
      if (++c > VISIBLE_GAPS_LIMIT_PER_AXIS) {
        break vertical;
      }

      const endBounds = verticallySorted[j];
      const endMinX = endBounds[0];
      const endMinY = endBounds[1];
      const endMaxX = endBounds[2];

      if (startMaxY < endMinY && startMinX <= endMaxX && endMinX <= startMaxX) {
        verticalGaps.push({
          startBounds,
          endBounds,
          startSide: [
            pointFrom(startMinX, startMaxY),
            pointFrom(startMaxX, startMaxY),
          ],
          endSide: [pointFrom(endMinX, endMinY), pointFrom(endMaxX, endMinY)],
          length: endMinY - startMaxY,
          overlap: rangeInclusive(
            Math.max(startMinX, endMinX),
            Math.min(startMaxX, endMaxX),
          ),
        });
      }
    }
  }

  return {
    horizontalGaps,
    verticalGaps,
  };
};

const computeReferenceSnapPointsFromGroups = (
  referenceGroups: readonly (readonly NonDeletedExcalidrawElement[])[],
  elementsMap: ElementsMap,
): GlobalPoint[] => {
  const result: GlobalPoint[] = [];
  for (let i = 0; i < referenceGroups.length; i++) {
    const corners = getElementsCorners(referenceGroups[i], elementsMap);
    for (let j = 0; j < corners.length; j++) {
      result.push(corners[j]);
    }
  }
  return result;
};

export const getVisibleGaps = (
  elements: readonly NonDeletedExcalidrawElement[],
  selectedElements: readonly NonDeletedExcalidrawElement[],
  appState: AppState,
  elementsMap: ElementsMap,
) => {
  const referenceGroups = getReferenceGroups(
    elements,
    selectedElements,
    appState,
    elementsMap,
  );
  return computeVisibleGapsFromGroups(referenceGroups, elementsMap);
};

export const getReferenceSnapPointsAndVisibleGaps = (
  elements: readonly NonDeletedExcalidrawElement[],
  selectedElements: readonly NonDeletedExcalidrawElement[],
  appState: AppState,
  elementsMap: ElementsMap,
): {
  referenceSnapPoints: GlobalPoint[];
  visibleGaps: VisibleGaps;
} => {
  const referenceGroups = getReferenceGroups(
    elements,
    selectedElements,
    appState,
    elementsMap,
  );
  return {
    referenceSnapPoints: computeReferenceSnapPointsFromGroups(
      referenceGroups,
      elementsMap,
    ),
    visibleGaps: computeVisibleGapsFromGroups(referenceGroups, elementsMap),
  };
};

const evaluateHorizontalGapLinear = (
  gap: Gap,
  minX: number,
  maxX: number,
  centerX: number,
  nearestSnapsX: Snaps,
  minOffset: Vector2D,
) => {
  // center gap
  const gapMidX = gap.startSide[0][0] + gap.length / 2;
  const centerOffset = round(gapMidX - centerX);
  const gapIsLargerThanSelection = gap.length > maxX - minX;

  if (gapIsLargerThanSelection && Math.abs(centerOffset) <= minOffset.x) {
    if (Math.abs(centerOffset) < minOffset.x) {
      nearestSnapsX.length = 0;
    }
    minOffset.x = Math.abs(centerOffset);
    nearestSnapsX.push({
      type: "gap",
      direction: "center_horizontal",
      gap,
      offset: centerOffset,
    });
    return;
  }

  // side gap, from the right
  const endMaxX = gap.endBounds[2];
  const distanceToEndElementX = minX - endMaxX;
  const sideOffsetRight = round(gap.length - distanceToEndElementX);

  if (Math.abs(sideOffsetRight) <= minOffset.x) {
    if (Math.abs(sideOffsetRight) < minOffset.x) {
      nearestSnapsX.length = 0;
    }
    minOffset.x = Math.abs(sideOffsetRight);
    nearestSnapsX.push({
      type: "gap",
      direction: "side_right",
      gap,
      offset: sideOffsetRight,
    });
    return;
  }

  // side gap, from the left
  const startMinX = gap.startBounds[0];
  const distanceToStartElementX = startMinX - maxX;
  const sideOffsetLeft = round(distanceToStartElementX - gap.length);

  if (Math.abs(sideOffsetLeft) <= minOffset.x) {
    if (Math.abs(sideOffsetLeft) < minOffset.x) {
      nearestSnapsX.length = 0;
    }
    minOffset.x = Math.abs(sideOffsetLeft);
    nearestSnapsX.push({
      type: "gap",
      direction: "side_left",
      gap,
      offset: sideOffsetLeft,
    });
  }
};

const evaluateVerticalGapLinear = (
  gap: Gap,
  minY: number,
  maxY: number,
  centerY: number,
  nearestSnapsY: Snaps,
  minOffset: Vector2D,
) => {
  // center gap
  const gapMidY = gap.startSide[0][1] + gap.length / 2;
  const centerOffset = round(gapMidY - centerY);
  const gapIsLargerThanSelection = gap.length > maxY - minY;

  if (gapIsLargerThanSelection && Math.abs(centerOffset) <= minOffset.y) {
    if (Math.abs(centerOffset) < minOffset.y) {
      nearestSnapsY.length = 0;
    }
    minOffset.y = Math.abs(centerOffset);
    nearestSnapsY.push({
      type: "gap",
      direction: "center_vertical",
      gap,
      offset: centerOffset,
    });
    return;
  }

  // side gap, from the top
  const startMinY = gap.startBounds[1];
  const distanceToStartElementY = startMinY - maxY;
  const sideOffsetTop = round(distanceToStartElementY - gap.length);

  if (Math.abs(sideOffsetTop) <= minOffset.y) {
    if (Math.abs(sideOffsetTop) < minOffset.y) {
      nearestSnapsY.length = 0;
    }
    minOffset.y = Math.abs(sideOffsetTop);
    nearestSnapsY.push({
      type: "gap",
      direction: "side_top",
      gap,
      offset: sideOffsetTop,
    });
    return;
  }

  // side gap, from the bottom
  const endMaxY = gap.endBounds[3];
  const distanceToEndElementY = minY - endMaxY;
  const sideOffsetBottom = round(gap.length - distanceToEndElementY);

  if (Math.abs(sideOffsetBottom) <= minOffset.y) {
    if (Math.abs(sideOffsetBottom) < minOffset.y) {
      nearestSnapsY.length = 0;
    }
    minOffset.y = Math.abs(sideOffsetBottom);
    nearestSnapsY.push({
      type: "gap",
      direction: "side_bottom",
      gap,
      offset: sideOffsetBottom,
    });
  }
};

const collectHorizontalGapSnaps = (
  gapIndex: GapIntervalIndex,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  centerX: number,
  nearestSnapsX: Snaps,
  minOffset: Vector2D,
) => {
  const { items, prefixMaxOverlapEnd } = gapIndex;
  if (items.length === 0) {
    return;
  }

  const hi = upperBoundGapOverlapStart(items, maxY) - 1;
  if (hi < 0) {
    return;
  }

  const prevMin = minOffset.x;
  const prevMinBound = prevMin + POINT_SEARCH_EPS;
  let bestAbs = prevMin;
  let bestBound = prevMinBound;
  const bestSnaps: { snap: GapSnap; index: number }[] = [];
  const selectionWidth = maxX - minX;
  let needsExactOrder = false;

  for (let k = hi; k >= 0 && prefixMaxOverlapEnd[k] >= minY; k--) {
    const item = items[k];
    const gap = item.gap;
    if (gap.overlap[1] < minY) {
      continue;
    }

    const gapIsLargerThanSelection = gap.length > selectionWidth;
    const rawCenter = gapIsLargerThanSelection
      ? gap.startSide[0][0] + gap.length / 2 - centerX
      : Infinity;
    const rawRight = gap.length - (minX - gap.endBounds[2]);
    const rawLeft = gap.startBounds[0] - maxX - gap.length;

    if (
      Math.abs(rawCenter) > bestBound &&
      Math.abs(rawRight) > bestBound &&
      Math.abs(rawLeft) > bestBound
    ) {
      continue;
    }

    let centerOffset = 0;
    let absCenter = Infinity;
    if (gapIsLargerThanSelection && Math.abs(rawCenter) <= prevMinBound) {
      centerOffset = round(rawCenter);
      absCenter = Math.abs(centerOffset);
    }

    let sideOffsetRight = 0;
    let absRight = Infinity;
    if (Math.abs(rawRight) <= prevMinBound) {
      sideOffsetRight = round(rawRight);
      absRight = Math.abs(sideOffsetRight);
    }

    let sideOffsetLeft = 0;
    let absLeft = Infinity;
    if (Math.abs(rawLeft) <= prevMinBound) {
      sideOffsetLeft = round(rawLeft);
      absLeft = Math.abs(sideOffsetLeft);
    }

    if (gapIsLargerThanSelection && absCenter <= bestAbs) {
      if (absRight < absCenter || absLeft < absCenter) {
        needsExactOrder = true;
        break;
      }
      if (absCenter < bestAbs) {
        bestSnaps.length = 0;
        bestAbs = absCenter;
        bestBound = bestAbs + POINT_SEARCH_EPS;
      }
      bestSnaps.push({
        snap: {
          type: "gap",
          direction: "center_horizontal",
          gap,
          offset: centerOffset,
        },
        index: item.index,
      });
      continue;
    }

    if (absRight <= bestAbs) {
      if (absCenter <= prevMin || absLeft < absRight) {
        needsExactOrder = true;
        break;
      }
      if (absRight < bestAbs) {
        bestSnaps.length = 0;
        bestAbs = absRight;
        bestBound = bestAbs + POINT_SEARCH_EPS;
      }
      bestSnaps.push({
        snap: {
          type: "gap",
          direction: "side_right",
          gap,
          offset: sideOffsetRight,
        },
        index: item.index,
      });
      continue;
    }

    if (absLeft <= bestAbs) {
      if (absCenter <= prevMin || absRight <= prevMin) {
        needsExactOrder = true;
        break;
      }
      if (absLeft < bestAbs) {
        bestSnaps.length = 0;
        bestAbs = absLeft;
        bestBound = bestAbs + POINT_SEARCH_EPS;
      }
      bestSnaps.push({
        snap: {
          type: "gap",
          direction: "side_left",
          gap,
          offset: sideOffsetLeft,
        },
        index: item.index,
      });
    }
  }

  if (needsExactOrder) {
    const overlapping: IndexedGap[] = [];
    for (let k = hi; k >= 0 && prefixMaxOverlapEnd[k] >= minY; k--) {
      const item = items[k];
      if (item.gap.overlap[1] >= minY) {
        overlapping.push(item);
      }
    }
    overlapping.sort((a, b) => a.index - b.index);
    for (let i = 0; i < overlapping.length; i++) {
      evaluateHorizontalGapLinear(
        overlapping[i].gap,
        minX,
        maxX,
        centerX,
        nearestSnapsX,
        minOffset,
      );
    }
    return;
  }

  if (bestSnaps.length === 0) {
    return;
  }

  if (bestAbs < prevMin) {
    nearestSnapsX.length = 0;
    minOffset.x = bestAbs;
  }

  if (bestSnaps.length > 1) {
    bestSnaps.sort((a, b) => a.index - b.index);
  }

  for (let i = 0; i < bestSnaps.length; i++) {
    nearestSnapsX.push(bestSnaps[i].snap);
  }
};

const collectVerticalGapSnaps = (
  gapIndex: GapIntervalIndex,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  centerY: number,
  nearestSnapsY: Snaps,
  minOffset: Vector2D,
) => {
  const { items, prefixMaxOverlapEnd } = gapIndex;
  if (items.length === 0) {
    return;
  }

  const hi = upperBoundGapOverlapStart(items, maxX) - 1;
  if (hi < 0) {
    return;
  }

  const prevMin = minOffset.y;
  const prevMinBound = prevMin + POINT_SEARCH_EPS;
  let bestAbs = prevMin;
  let bestBound = prevMinBound;
  const bestSnaps: { snap: GapSnap; index: number }[] = [];
  const selectionHeight = maxY - minY;
  let needsExactOrder = false;

  for (let k = hi; k >= 0 && prefixMaxOverlapEnd[k] >= minX; k--) {
    const item = items[k];
    const gap = item.gap;
    if (gap.overlap[1] < minX) {
      continue;
    }

    const gapIsLargerThanSelection = gap.length > selectionHeight;
    const rawCenter = gapIsLargerThanSelection
      ? gap.startSide[0][1] + gap.length / 2 - centerY
      : Infinity;
    const rawTop = gap.startBounds[1] - maxY - gap.length;
    const rawBottom = gap.length - (minY - gap.endBounds[3]);

    if (
      Math.abs(rawCenter) > bestBound &&
      Math.abs(rawTop) > bestBound &&
      Math.abs(rawBottom) > bestBound
    ) {
      continue;
    }

    let centerOffset = 0;
    let absCenter = Infinity;
    if (gapIsLargerThanSelection && Math.abs(rawCenter) <= prevMinBound) {
      centerOffset = round(rawCenter);
      absCenter = Math.abs(centerOffset);
    }

    let sideOffsetTop = 0;
    let absTop = Infinity;
    if (Math.abs(rawTop) <= prevMinBound) {
      sideOffsetTop = round(rawTop);
      absTop = Math.abs(sideOffsetTop);
    }

    let sideOffsetBottom = 0;
    let absBottom = Infinity;
    if (Math.abs(rawBottom) <= prevMinBound) {
      sideOffsetBottom = round(rawBottom);
      absBottom = Math.abs(sideOffsetBottom);
    }

    if (gapIsLargerThanSelection && absCenter <= bestAbs) {
      if (absTop < absCenter || absBottom < absCenter) {
        needsExactOrder = true;
        break;
      }
      if (absCenter < bestAbs) {
        bestSnaps.length = 0;
        bestAbs = absCenter;
        bestBound = bestAbs + POINT_SEARCH_EPS;
      }
      bestSnaps.push({
        snap: {
          type: "gap",
          direction: "center_vertical",
          gap,
          offset: centerOffset,
        },
        index: item.index,
      });
      continue;
    }

    if (absTop <= bestAbs) {
      if (absCenter <= prevMin || absBottom < absTop) {
        needsExactOrder = true;
        break;
      }
      if (absTop < bestAbs) {
        bestSnaps.length = 0;
        bestAbs = absTop;
        bestBound = bestAbs + POINT_SEARCH_EPS;
      }
      bestSnaps.push({
        snap: {
          type: "gap",
          direction: "side_top",
          gap,
          offset: sideOffsetTop,
        },
        index: item.index,
      });
      continue;
    }

    if (absBottom <= bestAbs) {
      if (absCenter <= prevMin || absTop <= prevMin) {
        needsExactOrder = true;
        break;
      }
      if (absBottom < bestAbs) {
        bestSnaps.length = 0;
        bestAbs = absBottom;
        bestBound = bestAbs + POINT_SEARCH_EPS;
      }
      bestSnaps.push({
        snap: {
          type: "gap",
          direction: "side_bottom",
          gap,
          offset: sideOffsetBottom,
        },
        index: item.index,
      });
    }
  }

  if (needsExactOrder) {
    const overlapping: IndexedGap[] = [];
    for (let k = hi; k >= 0 && prefixMaxOverlapEnd[k] >= minX; k--) {
      const item = items[k];
      if (item.gap.overlap[1] >= minX) {
        overlapping.push(item);
      }
    }
    overlapping.sort((a, b) => a.index - b.index);
    for (let i = 0; i < overlapping.length; i++) {
      evaluateVerticalGapLinear(
        overlapping[i].gap,
        minY,
        maxY,
        centerY,
        nearestSnapsY,
        minOffset,
      );
    }
    return;
  }

  if (bestSnaps.length === 0) {
    return;
  }

  if (bestAbs < prevMin) {
    nearestSnapsY.length = 0;
    minOffset.y = bestAbs;
  }

  if (bestSnaps.length > 1) {
    bestSnaps.sort((a, b) => a.index - b.index);
  }

  for (let i = 0; i < bestSnaps.length; i++) {
    nearestSnapsY.push(bestSnaps[i].snap);
  }
};

const getGapSnaps = (
  selectedElements: readonly NonDeletedExcalidrawElement[],
  dragOffset: Vector2D,
  app: AppClassProperties,
  event: KeyboardModifiersObject,
  nearestSnapsX: Snaps,
  nearestSnapsY: Snaps,
  minOffset: Vector2D,
  baseBounds: Bounds,
) => {
  if (!isSnappingEnabled({ app, event, selectedElements })) {
    return [];
  }

  if (selectedElements.length === 0) {
    return [];
  }

  const horizontalGapIndex = SnapCache.getHorizontalGapIndex();
  const verticalGapIndex = SnapCache.getVerticalGapIndex();

  if (horizontalGapIndex && verticalGapIndex) {
    const minX = round(baseBounds[0] + dragOffset.x);
    const minY = round(baseBounds[1] + dragOffset.y);
    const maxX = round(baseBounds[2] + dragOffset.x);
    const maxY = round(baseBounds[3] + dragOffset.y);
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;

    collectHorizontalGapSnaps(
      horizontalGapIndex,
      minX,
      minY,
      maxX,
      maxY,
      centerX,
      nearestSnapsX,
      minOffset,
    );

    collectVerticalGapSnaps(
      verticalGapIndex,
      minX,
      minY,
      maxX,
      maxY,
      centerY,
      nearestSnapsY,
      minOffset,
    );
  }
};

export const getReferenceSnapPoints = (
  elements: readonly NonDeletedExcalidrawElement[],
  selectedElements: readonly NonDeletedExcalidrawElement[],
  appState: AppState,
  elementsMap: ElementsMap,
) => {
  const referenceGroups = getReferenceGroups(
    elements,
    selectedElements,
    appState,
    elementsMap,
  );
  return computeReferenceSnapPointsFromGroups(referenceGroups, elementsMap);
};

const collectAxisPointSnaps = (
  selectionSnapPoints: readonly GlobalPoint[],
  sortedReferencePoints: readonly IndexedSnapPoint[],
  axis: 0 | 1,
  nearestSnaps: Snaps,
  minOffset: Vector2D,
) => {
  const refLen = sortedReferencePoints.length;
  if (refLen === 0) {
    return;
  }

  const matches: { item: IndexedSnapPoint; offset: number }[] = [];

  for (let pIdx = 0; pIdx < selectionSnapPoints.length; pIdx++) {
    const thisSnapPoint = selectionSnapPoints[pIdx];
    const thisCoord = thisSnapPoint[axis];
    if (!Number.isFinite(thisCoord)) {
      continue;
    }

    const prevMin = axis === 0 ? minOffset.x : minOffset.y;
    let bestAbs = prevMin;
    matches.length = 0;

    const mid = lowerBoundPoint(sortedReferencePoints, thisCoord, axis);

    // Scan right: sortedReferencePoints[i].point[axis] >= thisCoord
    for (let i = mid; i < refLen; i++) {
      const item = sortedReferencePoints[i];
      const rawDiff = item.point[axis] - thisCoord;
      if (!(rawDiff <= bestAbs + POINT_SEARCH_EPS)) {
        break;
      }
      const offset = round(rawDiff);
      const absOffset = Math.abs(offset);
      if (absOffset <= bestAbs) {
        if (absOffset < bestAbs) {
          matches.length = 0;
          bestAbs = absOffset;
        }
        matches.push({ item, offset });
      }
    }

    // Scan left: sortedReferencePoints[i].point[axis] < thisCoord
    for (let i = mid - 1; i >= 0; i--) {
      const item = sortedReferencePoints[i];
      const rawDiff = item.point[axis] - thisCoord;
      if (!(-rawDiff <= bestAbs + POINT_SEARCH_EPS)) {
        break;
      }
      const offset = round(rawDiff);
      const absOffset = Math.abs(offset);
      if (absOffset <= bestAbs) {
        if (absOffset < bestAbs) {
          matches.length = 0;
          bestAbs = absOffset;
        }
        matches.push({ item, offset });
      }
    }

    if (matches.length === 0) {
      continue;
    }

    if (bestAbs < prevMin) {
      nearestSnaps.length = 0;
      if (axis === 0) {
        minOffset.x = bestAbs;
      } else {
        minOffset.y = bestAbs;
      }
    }

    if (matches.length > 1) {
      matches.sort((a, b) => a.item.index - b.item.index);
    }

    for (let i = 0; i < matches.length; i++) {
      nearestSnaps.push({
        type: "point",
        points: [thisSnapPoint, matches[i].item.point],
        offset: matches[i].offset,
      });
    }
  }
};

const getPointSnaps = (
  selectedElements: readonly NonDeletedExcalidrawElement[],
  selectionSnapPoints: GlobalPoint[],
  app: AppClassProperties,
  event: KeyboardModifiersObject,
  nearestSnapsX: Snaps,
  nearestSnapsY: Snaps,
  minOffset: Vector2D,
) => {
  if (
    !isSnappingEnabled({ app, event, selectedElements }) ||
    (selectedElements.length === 0 && selectionSnapPoints.length === 0)
  ) {
    return [];
  }

  const sortedPointsByX = SnapCache.getSortedPointsByX();
  const sortedPointsByY = SnapCache.getSortedPointsByY();

  if (sortedPointsByX && sortedPointsByY) {
    collectAxisPointSnaps(
      selectionSnapPoints,
      sortedPointsByX,
      0,
      nearestSnapsX,
      minOffset,
    );
    collectAxisPointSnaps(
      selectionSnapPoints,
      sortedPointsByY,
      1,
      nearestSnapsY,
      minOffset,
    );
  }
};

export const snapDraggedElements = (
  elements: readonly ExcalidrawElement[],
  dragOffset: Vector2D,
  app: AppClassProperties,
  event: KeyboardModifiersObject,
  elementsMap: ElementsMap,
) => {
  const appState = app.state;
  const selectedElements = getSelectedElements(elements, appState);
  if (
    !isSnappingEnabled({ app, event, selectedElements }) ||
    selectedElements.length === 0
  ) {
    return {
      snapOffset: {
        x: 0,
        y: 0,
      },
      snapLines: [],
    };
  }
  dragOffset.x = round(dragOffset.x);
  dragOffset.y = round(dragOffset.y);
  const nearestSnapsX: Snaps = [];
  const nearestSnapsY: Snaps = [];
  const snapDistance = getSnapDistance(appState.zoom.value);
  const minOffset = {
    x: snapDistance,
    y: snapDistance,
  };

  const baseBounds = getCommonBounds(selectedElements, elementsMap);

  const selectionPoints = getElementsCorners(selectedElements, elementsMap, {
    dragOffset,
    baseBounds,
  });

  // get the nearest horizontal and vertical point and gap snaps
  getPointSnaps(
    selectedElements,
    selectionPoints,
    app,
    event,
    nearestSnapsX,
    nearestSnapsY,
    minOffset,
  );

  getGapSnaps(
    selectedElements,
    dragOffset,
    app,
    event,
    nearestSnapsX,
    nearestSnapsY,
    minOffset,
    baseBounds,
  );

  if (nearestSnapsX.length === 0 && nearestSnapsY.length === 0) {
    return {
      snapOffset: {
        x: 0,
        y: 0,
      },
      snapLines: [],
    };
  }

  // using the nearest snaps to figure out how
  // much the elements need to be offset to be snapped
  // to some reference elements
  const snapOffset = {
    x: nearestSnapsX[0]?.offset ?? 0,
    y: nearestSnapsY[0]?.offset ?? 0,
  };

  // once the elements are snapped
  // and moved to the snapped position
  // we want to use the element's snapped position
  // to update nearest snaps so that we can create
  // point and gap snap lines correctly without any shifting

  minOffset.x = 0;
  minOffset.y = 0;
  nearestSnapsX.length = 0;
  nearestSnapsY.length = 0;
  const newDragOffset = {
    x: round(dragOffset.x + snapOffset.x),
    y: round(dragOffset.y + snapOffset.y),
  };

  getPointSnaps(
    selectedElements,
    getElementsCorners(selectedElements, elementsMap, {
      dragOffset: newDragOffset,
      baseBounds,
    }),
    app,
    event,
    nearestSnapsX,
    nearestSnapsY,
    minOffset,
  );

  getGapSnaps(
    selectedElements,
    newDragOffset,
    app,
    event,
    nearestSnapsX,
    nearestSnapsY,
    minOffset,
    baseBounds,
  );

  const pointSnapLines = createPointSnapLines(nearestSnapsX, nearestSnapsY);

  const gapSnaps: GapSnap[] = [];
  for (let i = 0; i < nearestSnapsX.length; i++) {
    const snap = nearestSnapsX[i];
    if (snap.type === "gap") {
      gapSnaps.push(snap);
    }
  }
  for (let i = 0; i < nearestSnapsY.length; i++) {
    const snap = nearestSnapsY[i];
    if (snap.type === "gap") {
      gapSnaps.push(snap);
    }
  }

  const gapSnapLines = createGapSnapLines(newDragOffset, gapSnaps, baseBounds);

  return {
    snapOffset,
    snapLines: [...pointSnapLines, ...gapSnapLines],
  };
};

const dedupePoints = (points: GlobalPoint[]): GlobalPoint[] => {
  const map = new Map<string, GlobalPoint>();

  for (const point of points) {
    const key = point.join(",");

    if (!map.has(key)) {
      map.set(key, point);
    }
  }

  return Array.from(map.values());
};

const createPointSnapLines = (
  nearestSnapsX: Snaps,
  nearestSnapsY: Snaps,
): PointSnapLine[] => {
  const snapsX = {} as { [key: string]: GlobalPoint[] };
  const snapsY = {} as { [key: string]: GlobalPoint[] };

  if (nearestSnapsX.length > 0) {
    for (const snap of nearestSnapsX) {
      if (snap.type === "point") {
        // key = thisPoint.x
        const key = round(snap.points[0][0]);
        if (!snapsX[key]) {
          snapsX[key] = [];
        }
        snapsX[key].push(
          ...snap.points.map((p) =>
            pointFrom<GlobalPoint>(round(p[0]), round(p[1])),
          ),
        );
      }
    }
  }

  if (nearestSnapsY.length > 0) {
    for (const snap of nearestSnapsY) {
      if (snap.type === "point") {
        // key = thisPoint.y
        const key = round(snap.points[0][1]);
        if (!snapsY[key]) {
          snapsY[key] = [];
        }
        snapsY[key].push(
          ...snap.points.map((p) =>
            pointFrom<GlobalPoint>(round(p[0]), round(p[1])),
          ),
        );
      }
    }
  }

  return Object.entries(snapsX)
    .map(([key, points]) => {
      return {
        type: "points",
        points: dedupePoints(
          points
            .map((p) => {
              return pointFrom<GlobalPoint>(Number(key), p[1]);
            })
            .sort((a, b) => a[1] - b[1]),
        ),
      } as PointSnapLine;
    })
    .concat(
      Object.entries(snapsY).map(([key, points]) => {
        return {
          type: "points",
          points: dedupePoints(
            points
              .map((p) => {
                return pointFrom<GlobalPoint>(p[0], Number(key));
              })
              .sort((a, b) => a[0] - b[0]),
          ),
        } as PointSnapLine;
      }),
    );
};

const dedupeGapSnapLines = (gapSnapLines: GapSnapLine[]) => {
  const map = new Map<string, GapSnapLine>();

  for (const gapSnapLine of gapSnapLines) {
    const key = gapSnapLine.points
      .flat()
      .map((point) => [round(point)])
      .join(",");

    if (!map.has(key)) {
      map.set(key, gapSnapLine);
    }
  }

  return Array.from(map.values());
};

const createGapSnapLines = (
  dragOffset: Vector2D,
  gapSnaps: GapSnap[],
  baseBounds: Bounds,
): GapSnapLine[] => {
  if (gapSnaps.length === 0) {
    return [];
  }

  const minX = baseBounds[0] + dragOffset.x;
  const minY = baseBounds[1] + dragOffset.y;
  const maxX = baseBounds[2] + dragOffset.x;
  const maxY = baseBounds[3] + dragOffset.y;

  const gapSnapLines: GapSnapLine[] = [];

  for (const gapSnap of gapSnaps) {
    const [startMinX, startMinY, startMaxX, startMaxY] =
      gapSnap.gap.startBounds;
    const [endMinX, endMinY, endMaxX, endMaxY] = gapSnap.gap.endBounds;

    const verticalIntersection = rangeIntersection(
      rangeInclusive(minY, maxY),
      gapSnap.gap.overlap,
    );

    const horizontalGapIntersection = rangeIntersection(
      rangeInclusive(minX, maxX),
      gapSnap.gap.overlap,
    );

    switch (gapSnap.direction) {
      case "center_horizontal": {
        if (verticalIntersection) {
          const gapLineY =
            (verticalIntersection[0] + verticalIntersection[1]) / 2;

          gapSnapLines.push(
            {
              type: "gap",
              direction: "horizontal",
              points: [
                pointFrom(gapSnap.gap.startSide[0][0], gapLineY),
                pointFrom(minX, gapLineY),
              ],
            },
            {
              type: "gap",
              direction: "horizontal",
              points: [
                pointFrom(maxX, gapLineY),
                pointFrom(gapSnap.gap.endSide[0][0], gapLineY),
              ],
            },
          );
        }
        break;
      }
      case "center_vertical": {
        if (horizontalGapIntersection) {
          const gapLineX =
            (horizontalGapIntersection[0] + horizontalGapIntersection[1]) / 2;

          gapSnapLines.push(
            {
              type: "gap",
              direction: "vertical",
              points: [
                pointFrom(gapLineX, gapSnap.gap.startSide[0][1]),
                pointFrom(gapLineX, minY),
              ],
            },
            {
              type: "gap",
              direction: "vertical",
              points: [
                pointFrom(gapLineX, maxY),
                pointFrom(gapLineX, gapSnap.gap.endSide[0][1]),
              ],
            },
          );
        }
        break;
      }
      case "side_right": {
        if (verticalIntersection) {
          const gapLineY =
            (verticalIntersection[0] + verticalIntersection[1]) / 2;

          gapSnapLines.push(
            {
              type: "gap",
              direction: "horizontal",
              points: [
                pointFrom(startMaxX, gapLineY),
                pointFrom(endMinX, gapLineY),
              ],
            },
            {
              type: "gap",
              direction: "horizontal",
              points: [pointFrom(endMaxX, gapLineY), pointFrom(minX, gapLineY)],
            },
          );
        }
        break;
      }
      case "side_left": {
        if (verticalIntersection) {
          const gapLineY =
            (verticalIntersection[0] + verticalIntersection[1]) / 2;

          gapSnapLines.push(
            {
              type: "gap",
              direction: "horizontal",
              points: [
                pointFrom(maxX, gapLineY),
                pointFrom(startMinX, gapLineY),
              ],
            },
            {
              type: "gap",
              direction: "horizontal",
              points: [
                pointFrom(startMaxX, gapLineY),
                pointFrom(endMinX, gapLineY),
              ],
            },
          );
        }
        break;
      }
      case "side_top": {
        if (horizontalGapIntersection) {
          const gapLineX =
            (horizontalGapIntersection[0] + horizontalGapIntersection[1]) / 2;

          gapSnapLines.push(
            {
              type: "gap",
              direction: "vertical",
              points: [
                pointFrom(gapLineX, maxY),
                pointFrom(gapLineX, startMinY),
              ],
            },
            {
              type: "gap",
              direction: "vertical",
              points: [
                pointFrom(gapLineX, startMaxY),
                pointFrom(gapLineX, endMinY),
              ],
            },
          );
        }
        break;
      }
      case "side_bottom": {
        if (horizontalGapIntersection) {
          const gapLineX =
            (horizontalGapIntersection[0] + horizontalGapIntersection[1]) / 2;

          gapSnapLines.push(
            {
              type: "gap",
              direction: "vertical",
              points: [
                pointFrom(gapLineX, startMaxY),
                pointFrom(gapLineX, endMinY),
              ],
            },
            {
              type: "gap",
              direction: "vertical",
              points: [pointFrom(gapLineX, endMaxY), pointFrom(gapLineX, minY)],
            },
          );
        }
        break;
      }
    }
  }

  return dedupeGapSnapLines(
    gapSnapLines.map((gapSnapLine) => {
      return {
        ...gapSnapLine,
        points: gapSnapLine.points.map((p) =>
          pointFrom(round(p[0]), round(p[1])),
        ) as PointPair,
      };
    }),
  );
};

export const snapResizingElements = (
  // use the latest elements to create snap lines
  selectedElements: readonly NonDeletedExcalidrawElement[],
  // while using the original elements to appy dragOffset to calculate snaps
  selectedOriginalElements: readonly NonDeletedExcalidrawElement[],
  app: AppClassProperties,
  event: KeyboardModifiersObject,
  dragOffset: Vector2D,
  transformHandle: MaybeTransformHandleType,
) => {
  if (
    !isSnappingEnabled({ event, selectedElements, app }) ||
    selectedElements.length === 0 ||
    (selectedElements.length === 1 &&
      !areRoughlyEqual(selectedElements[0].angle, 0))
  ) {
    return {
      snapOffset: { x: 0, y: 0 },
      snapLines: [],
    };
  }

  let [minX, minY, maxX, maxY] = getCommonBounds(selectedOriginalElements);

  if (transformHandle) {
    if (transformHandle.includes("e")) {
      maxX += dragOffset.x;
    } else if (transformHandle.includes("w")) {
      minX += dragOffset.x;
    }

    if (transformHandle.includes("n")) {
      minY += dragOffset.y;
    } else if (transformHandle.includes("s")) {
      maxY += dragOffset.y;
    }
  }

  const selectionSnapPoints: GlobalPoint[] = [];

  if (transformHandle) {
    switch (transformHandle) {
      case "e": {
        selectionSnapPoints.push(pointFrom(maxX, minY), pointFrom(maxX, maxY));
        break;
      }
      case "w": {
        selectionSnapPoints.push(pointFrom(minX, minY), pointFrom(minX, maxY));
        break;
      }
      case "n": {
        selectionSnapPoints.push(pointFrom(minX, minY), pointFrom(maxX, minY));
        break;
      }
      case "s": {
        selectionSnapPoints.push(pointFrom(minX, maxY), pointFrom(maxX, maxY));
        break;
      }
      case "ne": {
        selectionSnapPoints.push(pointFrom(maxX, minY));
        break;
      }
      case "nw": {
        selectionSnapPoints.push(pointFrom(minX, minY));
        break;
      }
      case "se": {
        selectionSnapPoints.push(pointFrom(maxX, maxY));
        break;
      }
      case "sw": {
        selectionSnapPoints.push(pointFrom(minX, maxY));
        break;
      }
    }
  }

  const snapDistance = getSnapDistance(app.state.zoom.value);

  const minOffset = {
    x: snapDistance,
    y: snapDistance,
  };

  const nearestSnapsX: Snaps = [];
  const nearestSnapsY: Snaps = [];

  getPointSnaps(
    selectedOriginalElements,
    selectionSnapPoints,
    app,
    event,
    nearestSnapsX,
    nearestSnapsY,
    minOffset,
  );

  const snapOffset = {
    x: nearestSnapsX[0]?.offset ?? 0,
    y: nearestSnapsY[0]?.offset ?? 0,
  };

  // again, once snap offset is calculated
  // reset to recompute for creating snap lines to be rendered
  minOffset.x = 0;
  minOffset.y = 0;
  nearestSnapsX.length = 0;
  nearestSnapsY.length = 0;

  const [x1, y1, x2, y2] = getCommonBounds(selectedElements).map((bound) =>
    round(bound),
  );

  const corners: GlobalPoint[] = [
    pointFrom(x1, y1),
    pointFrom(x1, y2),
    pointFrom(x2, y1),
    pointFrom(x2, y2),
  ];

  getPointSnaps(
    selectedElements,
    corners,
    app,
    event,
    nearestSnapsX,
    nearestSnapsY,
    minOffset,
  );

  const pointSnapLines = createPointSnapLines(nearestSnapsX, nearestSnapsY);

  return {
    snapOffset,
    snapLines: pointSnapLines,
  };
};

export const snapNewElement = (
  newElement: NonDeletedExcalidrawElement,
  app: AppClassProperties,
  event: KeyboardModifiersObject,
  origin: Vector2D,
  dragOffset: Vector2D,
  elementsMap: ElementsMap,
) => {
  if (!isSnappingEnabled({ event, selectedElements: [newElement], app })) {
    return {
      snapOffset: { x: 0, y: 0 },
      snapLines: [],
    };
  }

  const selectionSnapPoints: GlobalPoint[] = [
    pointFrom(origin.x + dragOffset.x, origin.y + dragOffset.y),
  ];

  const snapDistance = getSnapDistance(app.state.zoom.value);

  const minOffset = {
    x: snapDistance,
    y: snapDistance,
  };

  const nearestSnapsX: Snaps = [];
  const nearestSnapsY: Snaps = [];

  getPointSnaps(
    [newElement],
    selectionSnapPoints,
    app,
    event,
    nearestSnapsX,
    nearestSnapsY,
    minOffset,
  );

  const snapOffset = {
    x: nearestSnapsX[0]?.offset ?? 0,
    y: nearestSnapsY[0]?.offset ?? 0,
  };

  minOffset.x = 0;
  minOffset.y = 0;
  nearestSnapsX.length = 0;
  nearestSnapsY.length = 0;

  const corners = getElementsCorners([newElement], elementsMap, {
    boundingBoxCorners: true,
    omitCenter: true,
  });

  getPointSnaps(
    [newElement],
    corners,
    app,
    event,
    nearestSnapsX,
    nearestSnapsY,
    minOffset,
  );

  const pointSnapLines = createPointSnapLines(nearestSnapsX, nearestSnapsY);

  return {
    snapOffset,
    snapLines: pointSnapLines,
  };
};

export const getSnapLinesAtPointer = (
  elements: readonly NonDeletedExcalidrawElement[],
  app: AppClassProperties,
  pointer: Vector2D,
  event: KeyboardModifiersObject,
  elementsMap: ElementsMap,
) => {
  if (!isSnappingEnabled({ event, selectedElements: [], app })) {
    return {
      originOffset: { x: 0, y: 0 },
      snapLines: [],
    };
  }

  const referenceElements = getVisibleAndNonSelectedElements(
    elements,
    [],
    app.state,
    elementsMap,
  );

  const snapDistance = getSnapDistance(app.state.zoom.value);

  const minOffset = {
    x: snapDistance,
    y: snapDistance,
  };

  const horizontalSnapLines: PointerSnapLine[] = [];
  const verticalSnapLines: PointerSnapLine[] = [];

  for (const referenceElement of referenceElements) {
    const corners = getElementsCorners([referenceElement], elementsMap);

    for (const corner of corners) {
      const offsetX = corner[0] - pointer.x;

      if (Math.abs(offsetX) <= Math.abs(minOffset.x)) {
        if (Math.abs(offsetX) < Math.abs(minOffset.x)) {
          verticalSnapLines.length = 0;
        }

        verticalSnapLines.push({
          type: "pointer",
          points: [corner, pointFrom(corner[0], pointer.y)],
          direction: "vertical",
        });

        minOffset.x = offsetX;
      }

      const offsetY = corner[1] - pointer.y;

      if (Math.abs(offsetY) <= Math.abs(minOffset.y)) {
        if (Math.abs(offsetY) < Math.abs(minOffset.y)) {
          horizontalSnapLines.length = 0;
        }

        horizontalSnapLines.push({
          type: "pointer",
          points: [corner, pointFrom(pointer.x, corner[1])],
          direction: "horizontal",
        });

        minOffset.y = offsetY;
      }
    }
  }

  return {
    originOffset: {
      x:
        verticalSnapLines.length > 0
          ? verticalSnapLines[0].points[0][0] - pointer.x
          : 0,
      y:
        horizontalSnapLines.length > 0
          ? horizontalSnapLines[0].points[0][1] - pointer.y
          : 0,
    },
    snapLines: [...verticalSnapLines, ...horizontalSnapLines],
  };
};

export const isActiveToolNonLinearSnappable = (
  activeToolType: AppState["activeTool"]["type"],
) => {
  return (
    activeToolType === TOOL_TYPE.rectangle ||
    activeToolType === TOOL_TYPE.ellipse ||
    activeToolType === TOOL_TYPE.diamond ||
    activeToolType === TOOL_TYPE.frame ||
    activeToolType === TOOL_TYPE.magicframe ||
    activeToolType === TOOL_TYPE.image ||
    activeToolType === TOOL_TYPE.text
  );
};
