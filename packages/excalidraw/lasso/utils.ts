import { simplify } from "points-on-curve";

import {
  polygonFromPoints,
  lineSegment,
  pointFrom,
  pointOnLineSegment,
  polygonIncludesPointNonZero,
  PRECISION,
} from "@excalidraw/math";

import { type Bounds } from "@excalidraw/common";

import {
  boundsContainBounds,
  computeBoundTextPosition,
  doBoundsIntersect,
  elementOverlapsWithFrame,
  getBoundTextElement,
  getContainingFrame,
  getElementBounds,
  getElementLineSegments,
  getFreedrawMaxStrokeRadius,
  intersectElementWithLineSegment,
  isBoundToContainer,
  isElementInGroup,
  isFrameClippable,
  isFreeDrawElement,
  isLinearElement,
  pointInsideBoundsInclusive,
} from "@excalidraw/element";

import type {
  ElementsSegmentsMap,
  GlobalPoint,
  LineSegment,
  Polygon,
} from "@excalidraw/math/types";
import type {
  ElementsMap,
  ExcalidrawElement,
  GroupId,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";

import type { BoxSelectionMode } from "../types";

const getEffectiveSelectionGroupId = (
  element: ExcalidrawElement,
  editingGroupId: GroupId | null | undefined,
): GroupId | undefined => {
  const groupIds = element.groupIds;
  if (groupIds.length === 0) {
    return undefined;
  }
  if (editingGroupId) {
    const editingGroupIndex = groupIds.indexOf(editingGroupId);
    if (editingGroupIndex > -1) {
      return editingGroupIndex > 0
        ? groupIds[editingGroupIndex - 1]
        : undefined;
    }
  }
  return groupIds[groupIds.length - 1];
};

export const getLassoSelectedElementIds = (input: {
  lassoPath: GlobalPoint[];
  elements: readonly ExcalidrawElement[];
  elementsMap: ElementsMap;
  elementsSegments: ElementsSegmentsMap;
  intersectedElements: Set<ExcalidrawElement["id"]>;
  enclosedElements: Set<ExcalidrawElement["id"]>;
  simplifyDistance?: number;
  mode?: BoxSelectionMode;
  editingGroupId?: GroupId | null;
  lazySegments?: boolean;
  groupMemberCounts?: ReadonlyMap<GroupId, number>;
  onGroupMemberCountsBuilt?: (counts: Map<GroupId, number>) => void;
  elementsByGroupId?: ReadonlyMap<
    GroupId,
    readonly NonDeletedExcalidrawElement[]
  > | null;
  getElementsByGroupId?: () => ReadonlyMap<
    GroupId,
    readonly NonDeletedExcalidrawElement[]
  > | null;
}): {
  selectedElementIds: string[];
} => {
  const {
    lassoPath,
    elements,
    elementsMap,
    elementsSegments,
    intersectedElements,
    enclosedElements,
    simplifyDistance,
    mode = "contain",
    editingGroupId = null,
    lazySegments = false,
    groupMemberCounts,
    onGroupMemberCountsBuilt,
    elementsByGroupId = null,
    getElementsByGroupId,
  } = input;
  // simplify the path to reduce the number of points
  let path: GlobalPoint[] = lassoPath;
  if (simplifyDistance) {
    path = simplify(lassoPath, simplifyDistance) as GlobalPoint[];
  }
  // as the path might not enclose a shape anymore, clear before checking
  enclosedElements.clear();
  intersectedElements.clear();

  let lassoMinX = Infinity;
  let lassoMinY = Infinity;
  let lassoMaxX = -Infinity;
  let lassoMaxY = -Infinity;
  for (let i = 0; i < lassoPath.length; i++) {
    const item = lassoPath[i];
    lassoMinX = Math.min(lassoMinX, item[0]);
    lassoMinY = Math.min(lassoMinY, item[1]);
    lassoMaxX = Math.max(lassoMaxX, item[0]);
    lassoMaxY = Math.max(lassoMaxY, item[1]);
  }
  const lassoBounds: Bounds = [lassoMinX, lassoMinY, lassoMaxX, lassoMaxY];
  const lassoPolygon = polygonFromPoints(path);
  const containBounds: Bounds = [
    lassoMinX - PRECISION,
    lassoMinY - PRECISION,
    lassoMaxX + PRECISION,
    lassoMaxY + PRECISION,
  ];

  // Lazily build closed lasso segments once per call instead of per candidate.
  let cachedLassoSegments: LineSegment<GlobalPoint>[] | null = null;
  const getLassoSegments = () => {
    if (cachedLassoSegments === null) {
      const segs: LineSegment<GlobalPoint>[] = [];
      for (let i = 1; i < path.length; i++) {
        segs.push(lineSegment(path[i - 1], path[i]));
      }
      if (path.length > 0) {
        segs.push(lineSegment(path[path.length - 1], path[0]));
      }
      cachedLassoSegments = segs;
    }
    return cachedLassoSegments;
  };

  let resolvedElementsByGroupId:
    | ReadonlyMap<GroupId, readonly NonDeletedExcalidrawElement[]>
    | null
    | undefined = elementsByGroupId !== null ? elementsByGroupId : undefined;
  const getResolvedElementsByGroupId = () => {
    if (resolvedElementsByGroupId === undefined) {
      resolvedElementsByGroupId = getElementsByGroupId
        ? getElementsByGroupId()
        : null;
    }
    return resolvedElementsByGroupId;
  };

  let frameBoundsCache: Map<string, Bounds> | null = null;
  const editingGroupIndex =
    editingGroupId && elements.length === elementsMap.size
      ? getResolvedElementsByGroupId()
      : null;
  const usingEditingGroupBucket = editingGroupIndex !== null;
  const candidateElements: readonly ExcalidrawElement[] =
    usingEditingGroupBucket
      ? editingGroupIndex.get(editingGroupId!) ?? []
      : elements;

  for (let i = 0; i < candidateElements.length; i++) {
    const element = candidateElements[i];
    if (
      usingEditingGroupBucket &&
      (element.isDeleted || elementsMap.get(element.id) !== element)
    ) {
      continue;
    }
    // bound text is never selected on its own, it's covered by its container;
    // while editing a group, restrict lasso candidates to that group
    if (
      element.locked ||
      isBoundToContainer(element) ||
      (editingGroupId && !isElementInGroup(element, editingGroupId))
    ) {
      continue;
    }

    // Fast scalar AABB rejection for unrotated non-linear, non-freedraw
    // elements before calling `getElementBounds` or `getFrameClipBounds`.
    // Frame clipping can only shrink bounds, so a disjoint unclipped box
    // cannot intersect `lassoBounds` after clipping.
    if (
      element.angle === 0 &&
      !isLinearElement(element) &&
      !isFreeDrawElement(element) &&
      element.width >= 0 &&
      element.height >= 0
    ) {
      const ex1 = element.x;
      const ey1 = element.y;
      const ex2 = ex1 + element.width;
      const ey2 = ey1 + element.height;
      if (
        ex2 <= lassoMinX ||
        ex1 >= lassoMaxX ||
        ey2 <= lassoMinY ||
        ey1 >= lassoMaxY
      ) {
        continue;
      }
    }

    // Only the visible (frame-clipped) portion of an element is relevant for
    // selection, so everything outside of its frame is disregarded below
    const bounds = getElementBounds(element, elementsMap);
    if (!doBoundsIntersect(lassoBounds, bounds)) {
      continue;
    }

    let clipBounds: Bounds | null = null;
    if (element.frameId) {
      if (frameBoundsCache === null) {
        frameBoundsCache = new Map();
      }
      clipBounds = getFrameClipBounds(
        element,
        bounds,
        elementsMap,
        frameBoundsCache,
      );
    }

    // First check if the lasso segment intersects the element's axis-aligned
    // bounding box as it is much faster than checking intersection against
    // the element's shape
    const elementBounds = clipToBounds(bounds, clipBounds);

    if (
      doBoundsIntersect(lassoBounds, elementBounds) &&
      !intersectedElements.has(element.id) &&
      !enclosedElements.has(element.id)
    ) {
      if (
        mode === "contain" &&
        !boundsContainBounds(containBounds, elementBounds)
      ) {
        continue;
      }

      const segments = getSelectionSegments(
        element,
        elementsMap,
        elementsSegments,
        clipBounds,
        lazySegments,
      );
      const enclosed = enclosureTest(
        lassoPolygon,
        segments,
        elementBounds,
        mode,
      );
      if (mode === "contain") {
        if (
          enclosed &&
          !intersectionTest(
            getLassoSegments(),
            element,
            bounds,
            elementsMap,
            clipBounds,
          )
        ) {
          enclosedElements.add(element.id);
        }
      } else if (enclosed) {
        enclosedElements.add(element.id);
      } else if (
        intersectionTest(
          getLassoSegments(),
          element,
          bounds,
          elementsMap,
          clipBounds,
        )
      ) {
        intersectedElements.add(element.id);
      }
    }
  }

  const results =
    mode === "contain"
      ? excludeIncompleteGroups(
          [...enclosedElements],
          elementsMap,
          editingGroupId,
          groupMemberCounts,
          onGroupMemberCountsBuilt,
          getResolvedElementsByGroupId,
        )
      : [...intersectedElements, ...enclosedElements];

  return {
    selectedElementIds: results,
  };
};

/**
 * The bounds an element is clipped to by the frame containing it, or `null`
 * when the element isn't clipped at all.
 */
const getFrameClipBounds = (
  element: ExcalidrawElement,
  elementBounds: Bounds,
  elementsMap: ElementsMap,
  frameBoundsCache?: Map<string, Bounds>,
): Bounds | null => {
  const frame = getContainingFrame(element, elementsMap);

  if (!frame || !isFrameClippable(element, elementsMap)) {
    return null;
  }

  let frameBounds = frameBoundsCache?.get(frame.id);
  if (!frameBounds) {
    frameBounds = getElementBounds(frame, elementsMap);
    frameBoundsCache?.set(frame.id, frameBounds);
  }

  // nothing is clipped away from an element fitting inside its frame
  if (boundsContainBounds(frameBounds, elementBounds)) {
    return null;
  }

  return elementOverlapsWithFrame(element, frame, elementsMap)
    ? frameBounds
    : null;
};

const clipToBounds = (bounds: Bounds, clipBounds: Bounds | null): Bounds =>
  clipBounds
    ? [
        Math.max(bounds[0], clipBounds[0]),
        Math.max(bounds[1], clipBounds[1]),
        Math.min(bounds[2], clipBounds[2]),
        Math.min(bounds[3], clipBounds[3]),
      ]
    : bounds;

/**
 * The segments taking part in the selection tests: the element's own outline
 * together with its label's, clipped to the element's containing frame.
 */
const getSelectionSegments = (
  element: ExcalidrawElement,
  elementsMap: ElementsMap,
  elementsSegments: ElementsSegmentsMap,
  clipBounds: Bounds | null,
  lazySegments: boolean,
): LineSegment<GlobalPoint>[] => {
  let elementSegments = elementsSegments.get(element.id);
  if (elementSegments === undefined) {
    if (lazySegments) {
      elementSegments = getElementLineSegments(element, elementsMap);
      elementsSegments.set(element.id, elementSegments);
    } else {
      elementSegments = [];
    }
  }
  const boundTextElement = getBoundTextElement(element, elementsMap);
  let boundTextSegments = boundTextElement
    ? elementsSegments.get(boundTextElement.id)
    : undefined;
  if (boundTextElement && boundTextSegments === undefined && lazySegments) {
    boundTextSegments = getElementLineSegments(boundTextElement, elementsMap);
    elementsSegments.set(boundTextElement.id, boundTextSegments);
  }

  const segments = boundTextSegments?.length
    ? [...elementSegments, ...boundTextSegments]
    : elementSegments;

  return clipBounds ? clipSegmentsToBounds(segments, clipBounds) : segments;
};

const clipSegmentsToBounds = (
  segments: LineSegment<GlobalPoint>[],
  bounds: Bounds,
): LineSegment<GlobalPoint>[] => {
  const minX = bounds[0];
  const minY = bounds[1];
  const maxX = bounds[2];
  const maxY = bounds[3];
  const clipped: LineSegment<GlobalPoint>[] = [];

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const x1 = seg[0][0];
    const y1 = seg[0][1];
    const dx = seg[1][0] - x1;
    const dy = seg[1][1] - y1;
    let t0 = 0;
    let t1 = 1;

    // Unrolled Liang-Barsky against all four edges without tuple allocations.
    if (dx === 0) {
      if (x1 < minX || x1 > maxX) {
        continue;
      }
    } else if (dx > 0) {
      const tMin = (minX - x1) / dx;
      const tMax = (maxX - x1) / dx;
      if (tMin > t1 || tMax < t0) {
        continue;
      }
      if (tMin > t0) {
        t0 = tMin;
      }
      if (tMax < t1) {
        t1 = tMax;
      }
    } else {
      const tMin = (maxX - x1) / dx;
      const tMax = (minX - x1) / dx;
      if (tMin > t1 || tMax < t0) {
        continue;
      }
      if (tMin > t0) {
        t0 = tMin;
      }
      if (tMax < t1) {
        t1 = tMax;
      }
    }

    if (dy === 0) {
      if (y1 < minY || y1 > maxY) {
        continue;
      }
    } else if (dy > 0) {
      const tMin = (minY - y1) / dy;
      const tMax = (maxY - y1) / dy;
      if (tMin > t1 || tMax < t0) {
        continue;
      }
      if (tMin > t0) {
        t0 = tMin;
      }
      if (tMax < t1) {
        t1 = tMax;
      }
    } else {
      const tMin = (maxY - y1) / dy;
      const tMax = (minY - y1) / dy;
      if (tMin > t1 || tMax < t0) {
        continue;
      }
      if (tMin > t0) {
        t0 = tMin;
      }
      if (tMax < t1) {
        t1 = tMax;
      }
    }

    if (t0 <= t1) {
      clipped.push(
        lineSegment(
          pointFrom<GlobalPoint>(x1 + t0 * dx, y1 + t0 * dy),
          pointFrom<GlobalPoint>(x1 + t1 * dx, y1 + t1 * dy),
        ),
      );
    }
  }

  return clipped;
};

/**
 * In "contain" mode a group is only selected if every one of its members is,
 * mirroring marquee selection. When editing a group, containment is evaluated
 * at the editing depth and elements outside `editingGroupId` are ignored.
 */
const excludeIncompleteGroups = (
  selectedElementIds: ExcalidrawElement["id"][],
  elementsMap: ElementsMap,
  editingGroupId: GroupId | null = null,
  cachedGroupMemberCounts?: ReadonlyMap<GroupId, number>,
  onGroupMemberCountsBuilt?: (counts: Map<GroupId, number>) => void,
  elementsByGroupId?:
    | ReadonlyMap<GroupId, readonly NonDeletedExcalidrawElement[]>
    | (() => ReadonlyMap<
        GroupId,
        readonly NonDeletedExcalidrawElement[]
      > | null)
    | null,
): ExcalidrawElement["id"][] => {
  let selectedCountByGroup: Map<GroupId, number> | null = null;
  for (let i = 0; i < selectedElementIds.length; i++) {
    const element = elementsMap.get(selectedElementIds[i]);
    if (
      !element ||
      element.isDeleted ||
      element.locked ||
      isBoundToContainer(element) ||
      (editingGroupId && !isElementInGroup(element, editingGroupId))
    ) {
      continue;
    }
    const groupId = getEffectiveSelectionGroupId(element, editingGroupId);
    if (groupId) {
      if (selectedCountByGroup === null) {
        selectedCountByGroup = new Map();
      }
      selectedCountByGroup.set(
        groupId,
        (selectedCountByGroup.get(groupId) ?? 0) + 1,
      );
    }
  }
  if (selectedCountByGroup === null) {
    return selectedElementIds;
  }

  let totalCountByGroup = cachedGroupMemberCounts;
  if (!totalCountByGroup) {
    const resolvedElementsByGroupId =
      typeof elementsByGroupId === "function"
        ? elementsByGroupId()
        : elementsByGroupId;
    if (resolvedElementsByGroupId != null) {
      const incompleteGroupIds = new Set<GroupId>();
      for (const [groupId, selectedCount] of selectedCountByGroup) {
        const bucket = resolvedElementsByGroupId.get(groupId);
        if (!bucket) {
          continue;
        }
        let selectableCount = 0;
        for (let i = 0; i < bucket.length; i++) {
          const el = bucket[i];
          if (
            el.isDeleted ||
            el.locked ||
            isBoundToContainer(el) ||
            elementsMap.get(el.id) !== el ||
            (editingGroupId && !isElementInGroup(el, editingGroupId))
          ) {
            continue;
          }
          if (getEffectiveSelectionGroupId(el, editingGroupId) === groupId) {
            selectableCount++;
            if (selectableCount > selectedCount) {
              incompleteGroupIds.add(groupId);
              break;
            }
          }
        }
      }
      if (incompleteGroupIds.size === 0) {
        return selectedElementIds;
      }
      const filtered: ExcalidrawElement["id"][] = [];
      for (let i = 0; i < selectedElementIds.length; i++) {
        const id = selectedElementIds[i];
        const element = elementsMap.get(id);
        const groupId = element
          ? getEffectiveSelectionGroupId(element, editingGroupId)
          : undefined;
        if (!groupId || !incompleteGroupIds.has(groupId)) {
          filtered.push(id);
        }
      }
      return filtered;
    }
    if (onGroupMemberCountsBuilt) {
      // Build full selectable group counts once so subsequent pointermoves in
      // this lasso gesture resolve group completeness in O(S) without rescanning
      // the 10k scene.
      const counts = new Map<GroupId, number>();
      for (const element of elementsMap.values()) {
        if (
          element.isDeleted ||
          element.locked ||
          isBoundToContainer(element) ||
          (editingGroupId && !isElementInGroup(element, editingGroupId))
        ) {
          continue;
        }
        const groupId = getEffectiveSelectionGroupId(element, editingGroupId);
        if (groupId) {
          counts.set(groupId, (counts.get(groupId) ?? 0) + 1);
        }
      }
      onGroupMemberCountsBuilt(counts);
      totalCountByGroup = counts;
    } else {
      // One-shot direct caller: check only touched groups with early exit.
      const selected = new Set(selectedElementIds);
      const incompleteGroupIds = new Set<GroupId>();
      for (const element of elementsMap.values()) {
        if (
          element.isDeleted ||
          element.locked ||
          isBoundToContainer(element) ||
          (editingGroupId && !isElementInGroup(element, editingGroupId))
        ) {
          continue;
        }
        const groupId = getEffectiveSelectionGroupId(element, editingGroupId);
        if (
          groupId &&
          selectedCountByGroup.has(groupId) &&
          !selected.has(element.id)
        ) {
          incompleteGroupIds.add(groupId);
          if (incompleteGroupIds.size === selectedCountByGroup.size) {
            break;
          }
        }
      }
      if (incompleteGroupIds.size === 0) {
        return selectedElementIds;
      }
      const filtered: ExcalidrawElement["id"][] = [];
      for (let i = 0; i < selectedElementIds.length; i++) {
        const id = selectedElementIds[i];
        const element = elementsMap.get(id);
        const groupId = element
          ? getEffectiveSelectionGroupId(element, editingGroupId)
          : undefined;
        if (!groupId || !incompleteGroupIds.has(groupId)) {
          filtered.push(id);
        }
      }
      return filtered;
    }
  }

  let hasIncomplete = false;
  for (const [groupId, selectedCount] of selectedCountByGroup) {
    const totalCount = totalCountByGroup.get(groupId);
    if (totalCount !== undefined && selectedCount < totalCount) {
      hasIncomplete = true;
      break;
    }
  }
  if (!hasIncomplete) {
    return selectedElementIds;
  }

  const filtered: ExcalidrawElement["id"][] = [];
  for (let i = 0; i < selectedElementIds.length; i++) {
    const id = selectedElementIds[i];
    const element = elementsMap.get(id);
    const groupId = element
      ? getEffectiveSelectionGroupId(element, editingGroupId)
      : undefined;
    const totalCount = groupId ? totalCountByGroup.get(groupId) : undefined;
    if (
      !groupId ||
      totalCount === undefined ||
      (selectedCountByGroup.get(groupId) ?? 0) >= totalCount
    ) {
      filtered.push(id);
    }
  }
  return filtered;
};

const enclosureTest = (
  lassoPolygon: Polygon<GlobalPoint>,
  segments: LineSegment<GlobalPoint>[],
  elementBounds: Bounds,
  mode: BoxSelectionMode,
): boolean => {
  const isContain = mode === "contain";

  const includesPoint = (point: GlobalPoint) =>
    polygonIncludesPointNonZero(point, lassoPolygon) ||
    (isContain && isPointOnPolygon(point, lassoPolygon));

  // NOTE: elements without an outline (e.g. a single point freedraw dot) are
  // tested by the corners of their bounding box instead
  if (segments.length === 0) {
    const corners = boundsCorners(elementBounds);
    if (isContain) {
      for (let i = 0; i < corners.length; i++) {
        if (!includesPoint(corners[i])) {
          return false;
        }
      }
      return true;
    }
    for (let i = 0; i < corners.length; i++) {
      if (includesPoint(corners[i])) {
        return true;
      }
    }
    return false;
  }

  let prevEndX = Number.NaN;
  let prevEndY = Number.NaN;
  if (isContain) {
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      const p0 = seg[0];
      const p1 = seg[1];
      if (p0[0] !== prevEndX || p0[1] !== prevEndY) {
        if (!includesPoint(p0)) {
          return false;
        }
      }
      if (!includesPoint(p1)) {
        return false;
      }
      prevEndX = p1[0];
      prevEndY = p1[1];
    }
    return true;
  }
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const p0 = seg[0];
    const p1 = seg[1];
    if (p0[0] !== prevEndX || p0[1] !== prevEndY) {
      if (includesPoint(p0)) {
        return true;
      }
    }
    if (includesPoint(p1)) {
      return true;
    }
    prevEndX = p1[0];
    prevEndY = p1[1];
  }
  return false;
};

const boundsCorners = ([minX, minY, maxX, maxY]: Bounds): GlobalPoint[] => [
  pointFrom(minX, minY),
  pointFrom(maxX, minY),
  pointFrom(maxX, maxY),
  pointFrom(minX, maxY),
];

const isPointOnPolygon = (
  point: GlobalPoint,
  polygon: Polygon<GlobalPoint>,
): boolean => {
  const px = point[0];
  const py = point[1];
  for (let i = 1; i < polygon.length; i++) {
    const a = polygon[i - 1];
    const b = polygon[i];
    const minX = a[0] < b[0] ? a[0] : b[0];
    const maxX = a[0] > b[0] ? a[0] : b[0];
    const minY = a[1] < b[1] ? a[1] : b[1];
    const maxY = a[1] > b[1] ? a[1] : b[1];
    if (
      px >= minX - PRECISION &&
      px <= maxX + PRECISION &&
      py >= minY - PRECISION &&
      py <= maxY + PRECISION &&
      pointOnLineSegment(point, lineSegment(a, b))
    ) {
      return true;
    }
  }
  return false;
};

const intersectionTest = (
  lassoSegments: LineSegment<GlobalPoint>[],
  element: ExcalidrawElement,
  elementBounds: Bounds,
  elementsMap: ElementsMap,
  clipBounds: Bounds | null,
): boolean => {
  const boundTextElement = getBoundTextElement(element, elementsMap);
  const positionedBoundText = boundTextElement
    ? {
        ...boundTextElement,
        ...computeBoundTextPosition(element, boundTextElement, elementsMap),
      }
    : null;
  const boundTextBounds = positionedBoundText
    ? getElementBounds(positionedBoundText, elementsMap)
    : null;

  const isFreedraw = isFreeDrawElement(element);
  const rawMargin = isFreedraw
    ? getFreedrawMaxStrokeRadius(element)
    : element.strokeWidth;
  const elemMargin = Number.isFinite(rawMargin) ? Math.max(2, rawMargin) : 2;
  const elemFinite =
    (!isFreedraw || Number.isFinite(rawMargin)) &&
    Number.isFinite(elementBounds[0]) &&
    Number.isFinite(elementBounds[1]) &&
    Number.isFinite(elementBounds[2]) &&
    Number.isFinite(elementBounds[3]);
  const textFinite =
    boundTextBounds !== null &&
    Number.isFinite(boundTextBounds[0]) &&
    Number.isFinite(boundTextBounds[1]) &&
    Number.isFinite(boundTextBounds[2]) &&
    Number.isFinite(boundTextBounds[3]);

  // hits on the part of the element clipped away by its frame are invisible,
  // hence they do not count as an intersection
  const intersects = (
    target: ExcalidrawElement,
    lassoSegment: LineSegment<GlobalPoint>,
  ) => {
    const hits = intersectElementWithLineSegment(
      target,
      elementsMap,
      lassoSegment,
      0,
      !clipBounds,
    );

    if (!clipBounds) {
      return hits.length > 0;
    }
    for (let j = 0; j < hits.length; j++) {
      if (pointInsideBoundsInclusive(hits[j], clipBounds)) {
        return true;
      }
    }
    return false;
  };

  for (let i = 0; i < lassoSegments.length; i++) {
    const lassoSegment = lassoSegments[i];
    const ax = lassoSegment[0][0];
    const ay = lassoSegment[0][1];
    const bx = lassoSegment[1][0];
    const by = lassoSegment[1][1];
    const segFinite =
      Number.isFinite(ax) &&
      Number.isFinite(ay) &&
      Number.isFinite(bx) &&
      Number.isFinite(by);
    const sMinX = ax < bx ? ax : bx;
    const sMaxX = ax > bx ? ax : bx;
    const sMinY = ay < by ? ay : by;
    const sMaxY = ay > by ? ay : by;

    if (
      !segFinite ||
      !elemFinite ||
      (sMaxX >= elementBounds[0] - elemMargin &&
        sMinX <= elementBounds[2] + elemMargin &&
        sMaxY >= elementBounds[1] - elemMargin &&
        sMinY <= elementBounds[3] + elemMargin)
    ) {
      if (intersects(element, lassoSegment)) {
        return true;
      }
    }

    if (positionedBoundText) {
      if (
        !segFinite ||
        !textFinite ||
        (boundTextBounds !== null &&
          sMaxX >= boundTextBounds[0] - 2 &&
          sMinX <= boundTextBounds[2] + 2 &&
          sMaxY >= boundTextBounds[1] - 2 &&
          sMinY <= boundTextBounds[3] + 2)
      ) {
        if (intersects(positionedBoundText, lassoSegment)) {
          return true;
        }
      }
    }
  }

  return false;
};
