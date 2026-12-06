import { arrayToMap, type Bounds } from "@excalidraw/common";
import {
  isPointWithinBounds,
  pointFrom,
  PRECISION,
  segmentsIntersectAt,
} from "@excalidraw/math";

import type {
  AppClassProperties,
  AppState,
  StaticCanvasAppState,
} from "@excalidraw/excalidraw/types";

import type { ReadonlySetLike } from "@excalidraw/common/utility-types";

import { shouldIgnoreElementFromSelection } from "./selection";
import { selectGroupsFromGivenElements } from "./groups";

import {
  getElementLineSegmentsReadonly,
  getCommonBounds,
  getElementAbsoluteCoords,
  doBoundsIntersect,
  getElementBounds,
  boundsContainBounds,
  elementsOverlappingBBox,
} from "./bounds";
import { getCornerRadius } from "./utils";
import { mutateElement } from "./mutateElement";
import {
  getBoundTextElement,
  getBoundTextElementId,
  getContainerElement,
} from "./textElement";
import { syncMovedIndices } from "./fractionalIndex";
import { LinearElementEditor } from "./linearElementEditor";
import {
  isArrowElement,
  isElbowArrow,
  isFrameElement,
  isFrameLikeElement,
  isLineElement,
  isTextElement,
} from "./typeChecks";

import { isNonDeletedElement } from ".";

import type { ExcalidrawElementsIncludingDeleted, Scene } from "./Scene";

import type {
  ElementsMap,
  ElementsMapOrArray,
  ExcalidrawArrowElement,
  ExcalidrawElement,
  ExcalidrawFrameLikeElement,
  GroupId,
  NonDeleted,
  NonDeletedExcalidrawElement,
} from "./types";

// --------------------------- Frame State ------------------------------------
export const bindElementsToFramesAfterDuplication = (
  nextElements: readonly ExcalidrawElement[],
  origElements: readonly ExcalidrawElement[],
  origIdToDuplicateId: Map<ExcalidrawElement["id"], ExcalidrawElement["id"]>,
) => {
  let hasFramedOrig = false;
  for (let i = 0; i < origElements.length; i++) {
    if (origElements[i].frameId) {
      hasFramedOrig = true;
      break;
    }
  }
  if (!hasFramedOrig) {
    return;
  }

  const nextElementMap = arrayToMap(nextElements) as Map<
    ExcalidrawElement["id"],
    ExcalidrawElement
  >;

  for (const element of origElements) {
    if (element.frameId) {
      // use its frameId to get the new frameId
      const nextElementId = origIdToDuplicateId.get(element.id);
      const nextFrameId = origIdToDuplicateId.get(element.frameId);
      const nextElement = nextElementId && nextElementMap.get(nextElementId);
      if (nextElement) {
        mutateElement(nextElement, nextElementMap, {
          frameId: nextFrameId ?? null,
        });
      }
    }
  }
};

const getFrameOverlapTolerance = (element: ExcalidrawElement) => {
  if (element.type === "diamond") {
    return 2;
  }
  if (isElbowArrow(element)) {
    return Infinity;
  }
  if (isLineElement(element) && !element.roundness && element.roughness > 0) {
    return PRECISION + Math.SQRT2 * 2 * element.roughness;
  }
  return PRECISION;
};

const boundsOverlapWithTolerance = (
  bounds1: Bounds,
  bounds2: Bounds,
  tolerance: number = PRECISION,
): boolean => {
  if (!Number.isFinite(tolerance)) {
    return true;
  }
  return (
    bounds1[0] <= bounds2[2] + tolerance &&
    bounds1[2] >= bounds2[0] - tolerance &&
    bounds1[1] <= bounds2[3] + tolerance &&
    bounds1[3] >= bounds2[1] - tolerance
  );
};

const getFramePerimeterInset = (frame: ExcalidrawFrameLikeElement): number => {
  const radius = getCornerRadius(Math.min(frame.width, frame.height), frame);
  if (!Number.isFinite(radius) || radius < 0) {
    return Infinity;
  }
  return radius === 0 ? 0.01 : radius;
};

const isBoundsInFrameInnerBounds = (
  elementBounds: Bounds,
  frameBounds: Bounds,
): boolean => {
  return (
    frameBounds[0] - PRECISION <= elementBounds[0] &&
    frameBounds[1] - PRECISION <= elementBounds[1] &&
    frameBounds[2] + PRECISION >= elementBounds[2] &&
    frameBounds[3] + PRECISION >= elementBounds[3]
  );
};

const isElementSegmentsIntersectingFrame = (
  element: ExcalidrawElement,
  frame: ExcalidrawFrameLikeElement,
  elementsMap: ElementsMap,
) => {
  const frameLineSegments = getElementLineSegmentsReadonly(frame, elementsMap);
  const elementLineSegments = getElementLineSegmentsReadonly(
    element,
    elementsMap,
  );

  for (let i = 0; i < frameLineSegments.length; i++) {
    const frameLineSegment = frameLineSegments[i];
    for (let j = 0; j < elementLineSegments.length; j++) {
      if (segmentsIntersectAt(frameLineSegment, elementLineSegments[j])) {
        return true;
      }
    }
  }

  return false;
};

export function isElementIntersectingFrame(
  element: ExcalidrawElement,
  frame: ExcalidrawFrameLikeElement,
  elementsMap: ElementsMap,
) {
  const elementBounds = getElementBounds(element, elementsMap);
  const frameBounds = getElementBounds(frame, elementsMap);
  const tolerance = getFrameOverlapTolerance(element);

  if (!boundsOverlapWithTolerance(elementBounds, frameBounds, tolerance)) {
    return false;
  }

  // An element whose tolerance-expanded AABB lies strictly inside the frame's
  // inner perimeter (away from all 4 straight edges and 4 corner curves) cannot
  // intersect any frame boundary segment.
  if (
    Number.isFinite(tolerance) &&
    frame.angle === 0 &&
    frame.width > 0 &&
    frame.height > 0 &&
    element.width >= 0 &&
    element.height >= 0 &&
    !(element.type === "text" && element.containerId !== null)
  ) {
    const margin = getFramePerimeterInset(frame) + tolerance;
    if (
      frameBounds[0] + margin < frameBounds[2] - margin &&
      frameBounds[1] + margin < frameBounds[3] - margin &&
      elementBounds[0] > frameBounds[0] + margin &&
      elementBounds[2] < frameBounds[2] - margin &&
      elementBounds[1] > frameBounds[1] + margin &&
      elementBounds[3] < frameBounds[3] - margin
    ) {
      return false;
    }
  }

  return isElementSegmentsIntersectingFrame(element, frame, elementsMap);
}

/**
 * What's in the frame: to a hair beyond its edges, which snapping it to an
 * element's (or an element to its) leaves the element at.
 */
const getFrameInnerBounds = (
  frame: ExcalidrawFrameLikeElement,
  elementsMap: ElementsMap,
): Bounds => {
  const [x1, y1, x2, y2] = getElementBounds(frame, elementsMap);
  return [x1 - PRECISION, y1 - PRECISION, x2 + PRECISION, y2 + PRECISION];
};

export const getElementsCompletelyInFrame = (
  elements: readonly ExcalidrawElement[],
  frame: ExcalidrawFrameLikeElement,
  elementsMap: ElementsMap,
  elementsByGroupId?:
    | ReadonlyMap<GroupId, readonly NonDeletedExcalidrawElement[]>
    | (() => ReadonlyMap<
        GroupId,
        readonly NonDeletedExcalidrawElement[]
      > | null)
    | null,
) =>
  omitGroupsContainingFrameLikes(
    // by their outlines (as the frame's other bounds checks), so that a frame
    // snapped to an element's edges contains it
    elementsOverlappingBBox({
      elements,
      elementsMap,
      bounds: getFrameInnerBounds(frame, elementsMap),
      type: "contain",
      shouldIgnoreElementFromSelection,
      includeStroke: false,
      elementsByGroupId:
        typeof elementsByGroupId === "function" ? null : elementsByGroupId,
      getElementsByGroupId:
        typeof elementsByGroupId === "function" ? elementsByGroupId : undefined,
    }),
  ).filter(
    (element) =>
      (!isFrameLikeElement(element) && !element.frameId) ||
      element.frameId === frame.id,
  );

export const isElementContainingFrame = (
  element: ExcalidrawElement,
  frame: ExcalidrawFrameLikeElement,
  elementsMap: ElementsMap,
) => {
  return boundsContainBounds(
    getElementBounds(element, elementsMap),
    getElementBounds(frame, elementsMap),
  );
};

export const getElementsIntersectingFrame = (
  elements: readonly ExcalidrawElement[],
  frame: ExcalidrawFrameLikeElement,
) => {
  const elementsMap = arrayToMap(elements);
  return elements.filter((element) =>
    isElementIntersectingFrame(element, frame, elementsMap),
  );
};

export const elementsAreInFrameBounds = (
  elements: readonly ExcalidrawElement[],
  frame: ExcalidrawFrameLikeElement,
  elementsMap: ElementsMap,
) => {
  const [frameX1, frameY1, frameX2, frameY2] = getFrameInnerBounds(
    frame,
    elementsMap,
  );

  const [elementX1, elementY1, elementX2, elementY2] = getCommonBounds(
    elements,
    elementsMap,
  );

  return (
    frameX1 <= elementX1 &&
    frameY1 <= elementY1 &&
    frameX2 >= elementX2 &&
    frameY2 >= elementY2
  );
};

export const elementOverlapsWithFrame = (
  element: ExcalidrawElement,
  frame: ExcalidrawFrameLikeElement,
  elementsMap: ElementsMap,
) => {
  const elementBounds = getElementBounds(element, elementsMap);
  const frameBounds = getElementBounds(frame, elementsMap);

  if (
    !boundsOverlapWithTolerance(
      elementBounds,
      frameBounds,
      getFrameOverlapTolerance(element),
    )
  ) {
    return false;
  }

  if (
    frameBounds[0] - PRECISION <= elementBounds[0] &&
    frameBounds[1] - PRECISION <= elementBounds[1] &&
    frameBounds[2] + PRECISION >= elementBounds[2] &&
    frameBounds[3] + PRECISION >= elementBounds[3]
  ) {
    return true;
  }

  if (boundsContainBounds(elementBounds, frameBounds)) {
    return true;
  }

  return isElementSegmentsIntersectingFrame(element, frame, elementsMap);
};

export const isCursorInFrame = (
  cursorCoords: {
    x: number;
    y: number;
  },
  frame: NonDeleted<ExcalidrawFrameLikeElement>,
  elementsMap: ElementsMap,
) => {
  const [fx1, fy1, fx2, fy2] = getElementAbsoluteCoords(frame, elementsMap);

  return isPointWithinBounds(
    pointFrom(fx1, fy1),
    pointFrom(cursorCoords.x, cursorCoords.y),
    pointFrom(fx2, fy2),
  );
};

const collectElementsInGroups = <T extends ExcalidrawElement>(
  elements: readonly T[],
  groupIds: readonly string[],
): T[] => {
  if (groupIds.length === 0) {
    return [];
  }
  const groupIdSet = new Set<string>(groupIds);
  const result: T[] = [];
  for (let i = 0; i < elements.length; i++) {
    const element = elements[i];
    const elGroupIds = element.groupIds;
    for (let g = 0; g < elGroupIds.length; g++) {
      if (groupIdSet.has(elGroupIds[g])) {
        result.push(element);
        break;
      }
    }
  }
  return result;
};

export const groupsAreAtLeastIntersectingTheFrame = (
  elements: readonly NonDeletedExcalidrawElement[],
  groupIds: readonly string[],
  frame: ExcalidrawFrameLikeElement,
) => {
  const elementsMap = arrayToMap(elements);
  const elementsInGroup = collectElementsInGroups(elements, groupIds);

  if (elementsInGroup.length === 0) {
    return true;
  }

  return !!elementsInGroup.find(
    (element) =>
      elementsAreInFrameBounds([element], frame, elementsMap) ||
      isElementIntersectingFrame(element, frame, elementsMap),
  );
};

export const groupsAreCompletelyOutOfFrame = (
  elements: readonly NonDeletedExcalidrawElement[],
  groupIds: readonly string[],
  frame: ExcalidrawFrameLikeElement,
) => {
  const elementsMap = arrayToMap(elements);
  const elementsInGroup = collectElementsInGroups(elements, groupIds);

  if (elementsInGroup.length === 0) {
    return true;
  }

  return (
    elementsInGroup.find(
      (element) =>
        elementsAreInFrameBounds([element], frame, elementsMap) ||
        isElementIntersectingFrame(element, frame, elementsMap),
    ) === undefined
  );
};

// --------------------------- Frame Utils ------------------------------------

/**
 * Returns a map of frameId to frame elements. Includes empty frames.
 */
export const groupByFrameLikes = (elements: readonly ExcalidrawElement[]) => {
  const frameElementsMap = new Map<
    ExcalidrawElement["id"],
    ExcalidrawElement[]
  >();

  for (const element of elements) {
    if (isFrameLikeElement(element)) {
      if (!frameElementsMap.has(element.id)) {
        frameElementsMap.set(element.id, []);
      }
    }
    if (element.frameId) {
      let children = frameElementsMap.get(element.frameId);
      if (!children) {
        children = [];
        frameElementsMap.set(element.frameId, children);
      }
      children.push(element);
    }
  }

  return frameElementsMap;
};

export const getFrameChildren = (
  allElements: ElementsMapOrArray,
  frameId: string,
) => {
  const frameChildren: ExcalidrawElement[] = [];
  for (const element of allElements.values()) {
    if (element.frameId === frameId) {
      frameChildren.push(element);
    }
  }
  return frameChildren;
};

export const getFrameLikeElements = (
  allElements: ExcalidrawElementsIncludingDeleted,
): ExcalidrawFrameLikeElement[] => {
  return allElements.filter((element): element is ExcalidrawFrameLikeElement =>
    isFrameLikeElement(element),
  );
};

/**
 * Returns ExcalidrawFrameElements and non-frame-children elements.
 *
 * Considers children as root elements if they point to a frame parent
 * non-existing in the elements set.
 *
 * Considers non-frame bound elements (container or arrow labels) as root.
 */
export const getRootElements = <T extends ExcalidrawElement>(
  allElements: readonly T[],
) => {
  const frameElements = arrayToMap(getFrameLikeElements(allElements));
  return allElements.filter(
    (element) =>
      frameElements.has(element.id) ||
      !element.frameId ||
      !frameElements.has(element.frameId),
  );
};

export const getElementsInResizingFrame = (
  allElements: ExcalidrawElementsIncludingDeleted,
  frame: ExcalidrawFrameLikeElement,
  appState: AppState,
  elementsMap: ElementsMap,
  /**
   * Optional non-deleted Scene indexes (`scene.getNonDeletedChildrenByFrameId()` /
   * `scene.getNonDeletedElementsByGroupId()`); must only be supplied when
   * `allElements` is `scene.getNonDeletedElements()` and `elementsMap` is
   * `scene.getNonDeletedElementsMap()`.
   */
  opts?: {
    childrenByFrameId?: ReadonlyMap<
      ExcalidrawFrameLikeElement["id"],
      readonly NonDeletedExcalidrawElement[]
    > | null;
    elementsByGroupId?: ReadonlyMap<
      GroupId,
      readonly NonDeletedExcalidrawElement[]
    > | null;
    getElementsByGroupId?: () => ReadonlyMap<
      GroupId,
      readonly NonDeletedExcalidrawElement[]
    > | null;
  },
): ExcalidrawElement[] => {
  const canUseSceneIndexes = allElements.length === elementsMap.size;
  let resolvedResizeElementsByGroupId:
    | ReadonlyMap<GroupId, readonly NonDeletedExcalidrawElement[]>
    | null
    | undefined =
    opts?.elementsByGroupId !== undefined ? opts.elementsByGroupId : undefined;
  const getResizeElementsByGroupId = () => {
    if (resolvedResizeElementsByGroupId === undefined) {
      resolvedResizeElementsByGroupId =
        canUseSceneIndexes && opts?.getElementsByGroupId
          ? opts.getElementsByGroupId()
          : null;
    }
    return resolvedResizeElementsByGroupId;
  };
  let prevElementsInFrame: ExcalidrawElement[];
  if (canUseSceneIndexes && opts?.childrenByFrameId != null) {
    const indexed = opts.childrenByFrameId.get(frame.id);
    if (indexed && indexed.length > 0) {
      prevElementsInFrame = [];
      for (let i = 0; i < indexed.length; i++) {
        const child = indexed[i];
        if (
          !child.isDeleted &&
          child.frameId === frame.id &&
          elementsMap.get(child.id) === child
        ) {
          prevElementsInFrame.push(child);
        }
      }
    } else {
      prevElementsInFrame = [];
    }
  } else {
    prevElementsInFrame = getFrameChildren(allElements, frame.id);
  }
  const nextElementsInFrame = new Set<ExcalidrawElement>(prevElementsInFrame);

  const elementsCompletelyInFrame = new Set<ExcalidrawElement>(
    getElementsCompletelyInFrame(
      allElements,
      frame,
      elementsMap,
      canUseSceneIndexes ? getResizeElementsByGroupId : null,
    ),
  );
  for (let i = 0; i < prevElementsInFrame.length; i++) {
    const element = prevElementsInFrame[i];
    if (isElementContainingFrame(element, frame, elementsMap)) {
      elementsCompletelyInFrame.add(element);
    }
  }

  const elementsNotCompletelyInFrame: ExcalidrawElement[] = [];
  for (let i = 0; i < prevElementsInFrame.length; i++) {
    const element = prevElementsInFrame[i];
    if (!elementsCompletelyInFrame.has(element)) {
      elementsNotCompletelyInFrame.push(element);
    }
  }

  // for elements that are completely in the frame
  // if they are part of some groups, then those groups are still
  // considered to belong to the frame
  const groupsToKeep = new Set<string>();
  const nonDeletedNewGroupElementsCompletelyInFrame: NonDeletedExcalidrawElement[] =
    [];
  for (const element of elementsCompletelyInFrame) {
    const elGroupIds = element.groupIds;
    if (elGroupIds.length === 0) {
      nextElementsInFrame.add(element);
    } else {
      for (let g = 0; g < elGroupIds.length; g++) {
        groupsToKeep.add(elGroupIds[g]);
      }
      if (isNonDeletedElement(element)) {
        nonDeletedNewGroupElementsCompletelyInFrame.push(element);
      }
    }
  }

  for (let i = 0; i < elementsNotCompletelyInFrame.length; i++) {
    const element = elementsNotCompletelyInFrame[i];
    if (!isElementIntersectingFrame(element, frame, elementsMap)) {
      if (element.groupIds.length === 0) {
        nextElementsInFrame.delete(element);
      }
    } else if (element.groupIds.length > 0) {
      // group element intersects with the frame, we should keep the groups
      // that this element is part of
      for (let g = 0; g < element.groupIds.length; g++) {
        groupsToKeep.add(element.groupIds[g]);
      }
    }
  }

  for (let i = 0; i < elementsNotCompletelyInFrame.length; i++) {
    const element = elementsNotCompletelyInFrame[i];
    if (element.groupIds.length > 0) {
      let shouldRemoveElement = true;

      for (let g = 0; g < element.groupIds.length; g++) {
        if (groupsToKeep.has(element.groupIds[g])) {
          shouldRemoveElement = false;
          break;
        }
      }

      if (shouldRemoveElement) {
        nextElementsInFrame.delete(element);
      }
    }
  }

  if (nonDeletedNewGroupElementsCompletelyInFrame.length > 0) {
    const groupIds = selectGroupsFromGivenElements(
      nonDeletedNewGroupElementsCompletelyInFrame,
      appState,
    );

    // new group elements
    const selectedGroupIdList: string[] = [];
    let selectedGroupIdSet: Set<string> | null = null;
    for (const id in groupIds) {
      if (Object.prototype.hasOwnProperty.call(groupIds, id) && groupIds[id]) {
        selectedGroupIdList.push(id);
        if (selectedGroupIdSet === null) {
          selectedGroupIdSet = new Set();
        }
        selectedGroupIdSet.add(id);
      }
    }

    if (selectedGroupIdSet !== null) {
      const indexedByGroup = canUseSceneIndexes
        ? getResizeElementsByGroupId()
        : null;
      if (indexedByGroup != null) {
        for (let i = 0; i < selectedGroupIdList.length; i++) {
          const gid = selectedGroupIdList[i];
          const indexed = indexedByGroup.get(gid);
          if (!indexed || indexed.length === 0) {
            continue;
          }
          let elementsInGroup: readonly ExcalidrawElement[] = indexed;
          for (let j = 0; j < indexed.length; j++) {
            const el = indexed[j];
            if (el.isDeleted || elementsMap.get(el.id) !== el) {
              const filtered: ExcalidrawElement[] = [];
              for (let k = 0; k < indexed.length; k++) {
                const cand = indexed[k];
                if (!cand.isDeleted && elementsMap.get(cand.id) === cand) {
                  filtered.push(cand);
                }
              }
              elementsInGroup = filtered;
              break;
            }
          }
          if (elementsAreInFrameBounds(elementsInGroup, frame, elementsMap)) {
            for (let j = 0; j < elementsInGroup.length; j++) {
              nextElementsInFrame.add(elementsInGroup[j]);
            }
          }
        }
      } else {
        const elementsByGroupId = new Map<string, ExcalidrawElement[]>();
        for (let i = 0; i < allElements.length; i++) {
          const element = allElements[i];
          const elGroupIds = element.groupIds;
          for (let g = 0; g < elGroupIds.length; g++) {
            const gid = elGroupIds[g];
            if (selectedGroupIdSet.has(gid)) {
              let bucket = elementsByGroupId.get(gid);
              if (!bucket) {
                bucket = [];
                elementsByGroupId.set(gid, bucket);
              }
              if (bucket[bucket.length - 1] !== element) {
                bucket.push(element);
              }
            }
          }
        }

        for (let i = 0; i < selectedGroupIdList.length; i++) {
          const elementsInGroup =
            elementsByGroupId.get(selectedGroupIdList[i]) ?? [];
          if (elementsAreInFrameBounds(elementsInGroup, frame, elementsMap)) {
            for (let j = 0; j < elementsInGroup.length; j++) {
              nextElementsInFrame.add(elementsInGroup[j]);
            }
          }
        }
      }
    }
  }

  const result: ExcalidrawElement[] = [];
  for (const element of nextElementsInFrame) {
    if (!(isTextElement(element) && element.containerId)) {
      result.push(element);
    }
  }
  return result;
};

export const getElementsInNewFrame = (
  elements: ExcalidrawElementsIncludingDeleted,
  frame: ExcalidrawFrameLikeElement,
  elementsMap: ElementsMap,
  /**
   * Optional non-deleted Scene indexes; `elementsByGroupId` must only be
   * supplied when `elements` is `scene.getNonDeletedElements()` and
   * `elementsMap` is `scene.getNonDeletedElementsMap()`.
   */
  opts?: {
    framesLikes?: readonly NonDeleted<ExcalidrawFrameLikeElement>[];
    elementsByGroupId?: ReadonlyMap<
      GroupId,
      readonly NonDeletedExcalidrawElement[]
    > | null;
    getElementsByGroupId?: () => ReadonlyMap<
      GroupId,
      readonly NonDeletedExcalidrawElement[]
    > | null;
  },
) => {
  const canUseGroupIndex = elements.length === elementsMap.size;
  let resolvedNewFrameGroupIndex:
    | ReadonlyMap<GroupId, readonly NonDeletedExcalidrawElement[]>
    | null
    | undefined =
    opts?.elementsByGroupId !== undefined ? opts.elementsByGroupId : undefined;
  const getNewFrameGroupIndex = () => {
    if (resolvedNewFrameGroupIndex === undefined) {
      resolvedNewFrameGroupIndex =
        canUseGroupIndex && opts?.getElementsByGroupId
          ? opts.getElementsByGroupId()
          : null;
    }
    return resolvedNewFrameGroupIndex;
  };
  return omitPartialGroups(
    omitGroupsContainingFrameLikes(
      elements,
      getElementsCompletelyInFrame(
        elements,
        frame,
        elementsMap,
        canUseGroupIndex ? getNewFrameGroupIndex : null,
      ),
      opts?.framesLikes,
    ),
    frame,
    elementsMap,
    canUseGroupIndex ? getNewFrameGroupIndex : null,
  );
};

export const omitPartialGroups = (
  elements: ExcalidrawElement[],
  frame: ExcalidrawFrameLikeElement,
  allElementsMap: ElementsMap,
  precomputedElementsByGroupId?:
    | ReadonlyMap<GroupId, readonly NonDeletedExcalidrawElement[]>
    | (() => ReadonlyMap<
        GroupId,
        readonly NonDeletedExcalidrawElement[]
      > | null)
    | null,
) => {
  const candidateGroupIds = new Set<string>();
  for (let i = 0; i < elements.length; i++) {
    const elGroupIds = elements[i].groupIds;
    for (let g = 0; g < elGroupIds.length; g++) {
      candidateGroupIds.add(elGroupIds[g]);
    }
  }

  if (candidateGroupIds.size === 0) {
    return elements.slice();
  }

  const resolvedPrecomputed =
    typeof precomputedElementsByGroupId === "function"
      ? precomputedElementsByGroupId()
      : precomputedElementsByGroupId;
  let elementsByGroupId: ReadonlyMap<string, readonly ExcalidrawElement[]>;
  if (resolvedPrecomputed != null) {
    elementsByGroupId = resolvedPrecomputed;
  } else {
    const built = new Map<string, ExcalidrawElement[]>();
    for (const el of allElementsMap.values()) {
      const elGroupIds = el.groupIds;
      for (let g = 0; g < elGroupIds.length; g++) {
        const gid = elGroupIds[g];
        if (candidateGroupIds.has(gid)) {
          let bucket = built.get(gid);
          if (!bucket) {
            bucket = [];
            built.set(gid, bucket);
          }
          if (bucket[bucket.length - 1] !== el) {
            bucket.push(el);
          }
        }
      }
    }
    elementsByGroupId = built;
  }

  const elementsToReturn: ExcalidrawElement[] = [];
  const checkedGroups = new Map<string, boolean>();

  for (let i = 0; i < elements.length; i++) {
    const element = elements[i];
    let shouldOmit = false;
    const elGroupIds = element.groupIds;
    if (elGroupIds.length > 0) {
      let hasOmittedGroup = false;
      let allGroupsVerifiedInFrame = true;
      for (let g = 0; g < elGroupIds.length; g++) {
        const cached = checkedGroups.get(elGroupIds[g]);
        if (cached === true) {
          hasOmittedGroup = true;
          break;
        }
        if (cached !== false) {
          allGroupsVerifiedInFrame = false;
        }
      }

      if (hasOmittedGroup) {
        shouldOmit = true;
      } else if (!allGroupsVerifiedInFrame) {
        let allElementsInGroup: readonly ExcalidrawElement[];
        if (elGroupIds.length === 1) {
          const rawBucket = elementsByGroupId.get(elGroupIds[0]);
          if (!rawBucket || rawBucket.length === 0) {
            allElementsInGroup = [];
          } else if (resolvedPrecomputed == null) {
            allElementsInGroup = rawBucket;
          } else {
            let allValid = true;
            for (let j = 0; j < rawBucket.length; j++) {
              const cand = rawBucket[j];
              if (cand.isDeleted || allElementsMap.get(cand.id) !== cand) {
                allValid = false;
                break;
              }
            }
            if (allValid) {
              allElementsInGroup = rawBucket;
            } else {
              const filtered: ExcalidrawElement[] = [];
              for (let j = 0; j < rawBucket.length; j++) {
                const cand = rawBucket[j];
                if (!cand.isDeleted && allElementsMap.get(cand.id) === cand) {
                  filtered.push(cand);
                }
              }
              allElementsInGroup = filtered;
            }
          }
        } else {
          const uniqueMembers = new Set<ExcalidrawElement>();
          for (let g = 0; g < elGroupIds.length; g++) {
            const bucket = elementsByGroupId.get(elGroupIds[g]);
            if (bucket) {
              for (let j = 0; j < bucket.length; j++) {
                const cand = bucket[j];
                if (
                  resolvedPrecomputed == null ||
                  (!cand.isDeleted && allElementsMap.get(cand.id) === cand)
                ) {
                  uniqueMembers.add(cand);
                }
              }
            }
          }
          allElementsInGroup = Array.from(uniqueMembers);
        }

        shouldOmit = !elementsAreInFrameBounds(
          allElementsInGroup,
          frame,
          allElementsMap,
        );
      }

      for (let g = 0; g < elGroupIds.length; g++) {
        checkedGroups.set(elGroupIds[g], shouldOmit);
      }
    }

    if (!shouldOmit) {
      elementsToReturn.push(element);
    }
  }

  return elementsToReturn;
};

export const getContainingFrame = (
  element: ExcalidrawElement,
  elementsMap: ElementsMap,
) => {
  if (!element.frameId) {
    return null;
  }
  return (elementsMap.get(element.frameId) ||
    null) as null | ExcalidrawFrameLikeElement;
};

/**
 * Whether frames clip the element to their bounds (as their child, or when
 * dragged into them). Arrows (with their labels) aren't, so that they can
 * connect elements across and out of frames.
 */
export const isFrameClippable = (
  element: ExcalidrawElement,
  elementsMap: ElementsMap,
) => {
  if (isArrowElement(element)) {
    return false;
  }
  if (isTextElement(element) && element.containerId) {
    return !isArrowElement(elementsMap.get(element.containerId));
  }
  return true;
};

// --------------------------- Frame Operations -------------------------------

/** */
export const filterElementsEligibleAsFrameChildren = (
  elements: readonly ExcalidrawElement[],
  frame: ExcalidrawFrameLikeElement,
) => {
  const otherFrames = new Set<ExcalidrawFrameLikeElement["id"]>();
  const elementsMap = arrayToMap(elements);
  elements = omitGroupsContainingFrameLikes(elements);

  const elementsByGroupId = new Map<string, ExcalidrawElement[]>();
  for (const element of elements) {
    if (isFrameLikeElement(element) && element.id !== frame.id) {
      otherFrames.add(element.id);
    }
    for (const groupId of element.groupIds) {
      let groupBucket = elementsByGroupId.get(groupId);
      if (!groupBucket) {
        groupBucket = [];
        elementsByGroupId.set(groupId, groupBucket);
      }
      if (groupBucket[groupBucket.length - 1] !== element) {
        groupBucket.push(element);
      }
    }
  }

  const processedGroups = new Set<ExcalidrawElement["id"]>();

  const eligibleElements: ExcalidrawElement[] = [];

  for (const element of elements) {
    // don't add frames or their children
    if (
      isFrameLikeElement(element) ||
      (element.frameId && otherFrames.has(element.frameId))
    ) {
      continue;
    }

    if (element.groupIds.length) {
      const shallowestGroupId = element.groupIds.at(-1)!;
      if (!processedGroups.has(shallowestGroupId)) {
        processedGroups.add(shallowestGroupId);
        const groupElements = elementsByGroupId.get(shallowestGroupId) ?? [];
        if (
          groupElements.some((el) =>
            elementOverlapsWithFrame(el, frame, elementsMap),
          )
        ) {
          for (const child of groupElements) {
            eligibleElements.push(child);
          }
        }
      }
    } else {
      const overlaps = elementOverlapsWithFrame(element, frame, elementsMap);
      if (overlaps) {
        eligibleElements.push(element);
      }
    }
  }

  return eligibleElements;
};

export const getCommonFrameId = (elements: readonly ExcalidrawElement[]) => {
  let commonFrameId: ExcalidrawElement["frameId"] | undefined;

  for (const element of elements) {
    if (isFrameLikeElement(element) || !element.frameId) {
      return null;
    }

    if (commonFrameId === undefined) {
      commonFrameId = element.frameId;
    } else if (commonFrameId !== element.frameId) {
      return null;
    }
  }

  return commonFrameId ?? null;
};

export const getFrameChildrenInsertionIndex = (
  elements: readonly ExcalidrawElement[],
  frameId: ExcalidrawFrameLikeElement["id"],
): number | null => {
  for (let index = elements.length - 1; index >= 0; index--) {
    const element = elements[index];

    if (element.id === frameId) {
      return index;
    } else if (element.frameId === frameId && !element.isDeleted) {
      // deleted children keep their frameId (and index), but don't count:
      // they'd place the new ones as high as they were
      return index + 1;
    }
  }

  return null;
};

/**
 * Adds elements and their bound elements to frame. Reorders added elements to
 * be just below frame, or just above its highest child (whichever is higher).
 *
 * @param precomputedElementsMap optional map covering `elementsToAdd` and
 *   their bound text elements (avoids rebuilding a full map from `allElements`).
 * @param precomputedFramesLikes optional frame-like elements list for
 *   `omitGroupsContainingFrameLikes` (avoids scanning `allElements`).
 * @returns mutated allElements (same data structure)
 */
export const addElementsToFrame = <T extends ElementsMapOrArray>(
  allElements: T,
  elementsToAdd: ExcalidrawElement[],
  frame: ExcalidrawFrameLikeElement,
  precomputedElementsMap?: ElementsMap,
  precomputedFramesLikes?: readonly ExcalidrawFrameLikeElement[],
): T => {
  const elementsMap =
    allElements instanceof Map
      ? allElements
      : precomputedElementsMap ?? arrayToMap(allElements);
  const commonFrameId = getCommonFrameId(elementsToAdd);

  const finalElementsToAdd = new Map<
    ExcalidrawElement["id"],
    ExcalidrawElement
  >();

  const otherFrames = new Set<ExcalidrawFrameLikeElement["id"]>();

  for (let i = 0; i < elementsToAdd.length; i++) {
    const element = elementsToAdd[i];
    if (isFrameLikeElement(element) && element.id !== frame.id) {
      otherFrames.add(element.id);
    }
  }

  // - add bound text elements if not already in the map
  // - keep elements already in the frame so mixed selections can be reordered
  //   together
  const eligibleElements = omitGroupsContainingFrameLikes(
    allElements,
    elementsToAdd,
    precomputedFramesLikes,
  );
  for (let i = 0; i < eligibleElements.length; i++) {
    const element = eligibleElements[i];
    // don't add frames or their children
    if (
      isFrameLikeElement(element) ||
      (element.frameId && otherFrames.has(element.frameId))
    ) {
      continue;
    }

    finalElementsToAdd.set(element.id, element);

    const boundTextElement = getBoundTextElement(element, elementsMap);
    if (boundTextElement) {
      // Ensure bound text always follows its container in `reorderedElements`
      // even when `elementsToAdd` listed `[boundText, container]`.
      const resolvedBoundText =
        finalElementsToAdd.get(boundTextElement.id) ?? boundTextElement;
      finalElementsToAdd.delete(boundTextElement.id);
      finalElementsToAdd.set(boundTextElement.id, resolvedBoundText);
    }
  }

  for (const element of finalElementsToAdd.values()) {
    // we don't always need to update the element if it's already in the frame,
    // but we still need to accumulate in finalElementsToAdd so we potentially
    // reorder them if added together
    if (element.frameId !== frame.id) {
      mutateElement(element, elementsMap, {
        frameId: frame.id,
      });
    }
  }

  // (re)order elements to be just below the frame,
  // or just above the highest child if that is higher
  // (latter case is denormalized order until we migrate)
  // ---------------------------------------------------------------------------

  if (
    !finalElementsToAdd.size ||
    // if all elements to add already belong to the frame, then we don't want to
    // reorder (case: we're dragging element children within the frame)
    commonFrameId === frame.id
  ) {
    return allElements;
  }

  const otherElements: ExcalidrawElement[] = [];
  if (Array.isArray(allElements)) {
    for (let i = 0; i < allElements.length; i++) {
      const element = allElements[i];
      if (!finalElementsToAdd.has(element.id)) {
        otherElements.push(element);
      }
    }
  } else {
    for (const element of allElements.values()) {
      if (!finalElementsToAdd.has(element.id)) {
        otherElements.push(element);
      }
    }
  }

  const insertionIndex = getFrameChildrenInsertionIndex(
    otherElements,
    frame.id,
  );

  if (insertionIndex === null) {
    return allElements;
  }

  const totalLen = otherElements.length + finalElementsToAdd.size;
  const reorderedElements = new Array<ExcalidrawElement>(totalLen);
  let writeIdx = 0;
  for (let i = 0; i < insertionIndex; i++) {
    reorderedElements[writeIdx++] = otherElements[i];
  }
  for (const element of finalElementsToAdd.values()) {
    reorderedElements[writeIdx++] = element;
  }
  for (let i = insertionIndex; i < otherElements.length; i++) {
    reorderedElements[writeIdx++] = otherElements[i];
  }

  syncMovedIndices(reorderedElements, finalElementsToAdd);

  if (Array.isArray(allElements)) {
    return reorderedElements as unknown as T;
  }
  const nextMap = new Map<ExcalidrawElement["id"], ExcalidrawElement>();
  for (let i = 0; i < reorderedElements.length; i++) {
    nextMap.set(reorderedElements[i].id, reorderedElements[i]);
  }
  return nextMap as unknown as T;
};

export const removeElementsFromFrame = (
  elementsToRemove: ReadonlySetLike<ExcalidrawElement>,
  elementsMap: ElementsMap,
  scene?: Scene,
) => {
  const _elementsToRemove = new Map<
    ExcalidrawElement["id"],
    ExcalidrawElement
  >();

  for (const element of elementsToRemove) {
    if (element.isDeleted || !element.frameId) {
      continue;
    }
    _elementsToRemove.set(element.id, element);

    const boundTextId = getBoundTextElementId(element);
    const boundTextElement = boundTextId ? elementsMap.get(boundTextId) : null;
    if (
      boundTextElement &&
      !boundTextElement.isDeleted &&
      boundTextElement.frameId
    ) {
      _elementsToRemove.set(boundTextElement.id, boundTextElement);
    }
  }

  for (const [, element] of _elementsToRemove) {
    mutateElement(element, elementsMap, {
      frameId: null,
    });
  }
  if (_elementsToRemove.size > 0 && scene) {
    scene.invalidateFrameChildrenIndex();
  }
};

/**
 * Whether one of the arrow's ends is in the frame: bound to an element in it,
 * or, unbound, inside it. An arrow belongs to a frame only while one is.
 */
export const isArrowEndInFrame = (
  arrow: ExcalidrawArrowElement,
  frame: ExcalidrawFrameLikeElement,
  elementsMap: ElementsMap,
) => {
  const [x1, y1, x2, y2] = getElementAbsoluteCoords(frame, elementsMap);
  return [arrow.startBinding, arrow.endBinding].some((binding, index) =>
    binding
      ? elementsMap.get(binding.elementId)?.frameId === frame.id
      : isPointWithinBounds(
          pointFrom(x1, y1),
          LinearElementEditor.getPointAtIndexGlobalCoordinates(
            arrow,
            index ? -1 : 0,
            elementsMap,
          ),
          pointFrom(x2, y2),
        ),
  );
};

/**
 * Takes the arrows among `elements`, and those bound to them, that have no end
 * in their frame (see `isArrowEndInFrame()`) out of it. Call it once their ends
 * (and the elements they're bound to) may have left it. Arrows in groups are
 * left to their group.
 */
export const removeArrowsWithoutEndInFrame = (
  elements: Iterable<ExcalidrawElement>,
  elementsMap: ElementsMap,
  scene?: Scene,
) => {
  const arrows = new Set<ExcalidrawArrowElement>();
  for (const element of elements) {
    if (isArrowElement(element)) {
      arrows.add(element);
    }
    for (const { id, type } of element.boundElements ?? []) {
      const arrow = type === "arrow" ? elementsMap.get(id) : undefined;
      if (isArrowElement(arrow)) {
        arrows.add(arrow);
      }
    }
  }

  const arrowsToRemove = [];
  for (const arrow of arrows) {
    const frame = arrow.frameId ? elementsMap.get(arrow.frameId) : undefined;
    if (
      !arrow.isDeleted &&
      !arrow.groupIds.length &&
      frame &&
      isFrameLikeElement(frame) &&
      !isArrowEndInFrame(arrow, frame, elementsMap)
    ) {
      arrowsToRemove.push(arrow);
    }
  }
  removeElementsFromFrame(arrowsToRemove, elementsMap, scene);
};

/**
 * @param precomputedElementsMap optional map covering `frame`'s children and
 *   their bound text elements (avoids rebuilding a full map from `allElements`).
 * @param precomputedElementsInFrame optional non-deleted children of `frame`
 *   (avoids scanning `allElements` when already indexed by `Scene`).
 */
export const removeAllElementsFromFrame = <T extends ExcalidrawElement>(
  allElements: readonly T[],
  frame: ExcalidrawFrameLikeElement,
  precomputedElementsMap?: ElementsMap,
  precomputedElementsInFrame?: readonly NonDeleted<ExcalidrawElement>[],
  scene?: Scene,
) => {
  let elementsInFrame: readonly ExcalidrawElement[];
  if (precomputedElementsInFrame !== undefined) {
    elementsInFrame = precomputedElementsInFrame;
  } else {
    const collected: NonDeleted<T>[] = [];
    for (let i = 0; i < allElements.length; i++) {
      const el = allElements[i];
      if (!el.isDeleted && el.frameId === frame.id) {
        collected.push(el as NonDeleted<T>);
      }
    }
    elementsInFrame = collected;
  }
  if (elementsInFrame.length === 0) {
    return allElements;
  }
  removeElementsFromFrame(
    elementsInFrame,
    precomputedElementsMap ?? arrayToMap(allElements),
    scene,
  );
  return allElements;
};

export const replaceAllElementsInFrame = <T extends ExcalidrawElement>(
  allElements: readonly T[],
  nextElementsInFrame: ExcalidrawElement[],
  frame: ExcalidrawFrameLikeElement,
  precomputedElementsMap?: ElementsMap,
): T[] => {
  // Single pass over `allElements` collecting current frame children, any
  // grouped frame-likes, and a compact `elementsMap` covering only the
  // relevant elements & relational neighbors (eliminating 3x 10k `arrayToMap`).
  let hasGroupedNext = false;
  const neededIds =
    precomputedElementsMap !== undefined
      ? null
      : new Set<ExcalidrawElement["id"]>();
  const addRelationalIds = (el: ExcalidrawElement, ids: Set<string>) => {
    ids.add(el.id);
    if (el.frameId) {
      ids.add(el.frameId);
    }
    if (el.boundElements && el.boundElements.length > 0) {
      for (let b = 0; b < el.boundElements.length; b++) {
        ids.add(el.boundElements[b].id);
      }
    }
    if (isArrowElement(el)) {
      if (el.startBinding) {
        ids.add(el.startBinding.elementId);
      }
      if (el.endBinding) {
        ids.add(el.endBinding.elementId);
      }
    }
  };

  if (neededIds !== null) {
    neededIds.add(frame.id);
  }
  for (let i = 0; i < nextElementsInFrame.length; i++) {
    const el = nextElementsInFrame[i];
    if (el.groupIds.length > 0) {
      hasGroupedNext = true;
    }
    if (neededIds !== null) {
      addRelationalIds(el, neededIds);
    }
  }

  const currentChildren: NonDeleted<T>[] = [];
  const framesWithGroups: ExcalidrawFrameLikeElement[] = [];
  const compactMap: Map<ExcalidrawElement["id"], ExcalidrawElement> | null =
    neededIds !== null ? new Map() : null;

  for (let i = 0; i < allElements.length; i++) {
    const el = allElements[i];
    if (!el.isDeleted && el.frameId === frame.id) {
      currentChildren.push(el as NonDeleted<T>);
      if (neededIds !== null) {
        addRelationalIds(el, neededIds);
      }
    }
    if (hasGroupedNext && isFrameLikeElement(el) && el.groupIds.length > 0) {
      framesWithGroups.push(el);
    }
    if (neededIds !== null && neededIds.has(el.id)) {
      compactMap!.set(el.id, el);
    }
  }

  let elementsMap: ElementsMap;
  if (precomputedElementsMap !== undefined) {
    elementsMap = precomputedElementsMap;
  } else {
    elementsMap = compactMap!;
    // Resolve any newly-discovered neighbor IDs (from `currentChildren` or
    // bound arrows) that appeared earlier in `allElements`, preserving
    // last-wins `arrayToMap` semantics.
    let missingIds: Set<ExcalidrawElement["id"]> | null = null;
    for (const id of neededIds!) {
      if (!compactMap!.has(id)) {
        if (missingIds === null) {
          missingIds = new Set();
        }
        missingIds.add(id);
      }
    }
    if (missingIds !== null) {
      for (let i = 0; i < allElements.length; i++) {
        const el = allElements[i];
        if (missingIds.has(el.id)) {
          compactMap!.set(el.id, el);
        }
      }
    }
    // Bound arrows found in `compactMap` may reference frames, bound texts, or
    // binding targets needed by `removeArrowsWithoutEndInFrame`.
    let arrowExtraIds: Set<ExcalidrawElement["id"]> | null = null;
    for (const el of compactMap!.values()) {
      if (isArrowElement(el)) {
        if (el.frameId && !compactMap!.has(el.frameId)) {
          if (arrowExtraIds === null) {
            arrowExtraIds = new Set();
          }
          arrowExtraIds.add(el.frameId);
        }
        if (el.startBinding && !compactMap!.has(el.startBinding.elementId)) {
          if (arrowExtraIds === null) {
            arrowExtraIds = new Set();
          }
          arrowExtraIds.add(el.startBinding.elementId);
        }
        if (el.endBinding && !compactMap!.has(el.endBinding.elementId)) {
          if (arrowExtraIds === null) {
            arrowExtraIds = new Set();
          }
          arrowExtraIds.add(el.endBinding.elementId);
        }
        const btId = getBoundTextElementId(el);
        if (btId && !compactMap!.has(btId)) {
          if (arrowExtraIds === null) {
            arrowExtraIds = new Set();
          }
          arrowExtraIds.add(btId);
        }
      }
    }
    if (arrowExtraIds !== null) {
      for (let i = 0; i < allElements.length; i++) {
        const el = allElements[i];
        if (arrowExtraIds.has(el.id)) {
          compactMap!.set(el.id, el);
        }
      }
    }
  }

  const nextInFrameIds = new Set<ExcalidrawElement["id"]>();
  const eligibleNext = omitGroupsContainingFrameLikes(
    allElements,
    nextElementsInFrame,
    framesWithGroups,
  );
  for (let i = 0; i < eligibleNext.length; i++) {
    const element = eligibleNext[i];
    if (element.isDeleted || isFrameLikeElement(element)) {
      continue;
    }
    nextInFrameIds.add(element.id);
    const boundTextId = getBoundTextElementId(element);
    const boundText = boundTextId ? elementsMap.get(boundTextId) : null;
    if (boundText && !boundText.isDeleted) {
      nextInFrameIds.add(boundText.id);
    }
  }

  const elementsToRemove: NonDeleted<T>[] = [];
  for (let i = 0; i < currentChildren.length; i++) {
    const child = currentChildren[i];
    if (!nextInFrameIds.has(child.id)) {
      elementsToRemove.push(child);
    }
  }
  if (elementsToRemove.length > 0) {
    removeElementsFromFrame(elementsToRemove, elementsMap);
  }

  const reordered = addElementsToFrame(
    allElements,
    nextElementsInFrame,
    frame,
    elementsMap,
    framesWithGroups,
  );
  const nextElements =
    reordered === allElements ? allElements.slice() : (reordered as T[]);
  // `addElementsToFrame` mutates `frameId` in place on the exact element
  // references already stored in `elementsMap`, so no 10k `arrayToMap(nextElements)` is needed.
  removeArrowsWithoutEndInFrame(
    elementsToRemove.length > 0
      ? [...nextElementsInFrame, ...elementsToRemove]
      : nextElementsInFrame,
    elementsMap,
  );
  return nextElements;
};

/** does not mutate elements, but returns new ones */
export const updateFrameMembershipOfSelectedElements = <
  T extends ElementsMapOrArray,
>(
  allElements: T,
  appState: AppState,
  app: AppClassProperties,
  precomputedSelected?: readonly NonDeletedExcalidrawElement[],
) => {
  const sceneAllElements = app.scene.getElementsIncludingDeleted();
  const sceneNonDeleted = app.scene.getNonDeletedElements();
  const sceneNonDeletedMap = app.scene.getNonDeletedElementsMap();
  const sceneAllMap = app.scene.getElementsMapIncludingDeleted();
  const allElementsRef: ElementsMapOrArray = allElements;
  const isSceneElementsArray = allElementsRef === sceneAllElements;
  const isSceneElementsMap =
    allElementsRef === sceneAllMap &&
    (typeof app.scene.hasUniqueElementIds !== "function" ||
      app.scene.hasUniqueElementIds());
  const isSceneNonDeleted =
    allElementsRef === sceneNonDeleted || allElementsRef === sceneNonDeletedMap;
  const isSceneElements =
    isSceneElementsArray || isSceneElementsMap || isSceneNonDeleted;
  const selectedElements =
    precomputedSelected ??
    (isSceneElements
      ? app.scene.getSelectedElements({
          selectedElementIds: appState.selectedElementIds,
        })
      : app.scene.getSelectedElements({
          selectedElementIds: appState.selectedElementIds,
          // supplying elements explicitly in case we're passed non-state elements
          elements: allElements,
        }));

  const hasNoDeletedInScene =
    sceneAllElements.length === sceneNonDeleted.length &&
    (typeof app.scene.hasInPlaceIsDeleted !== "function" ||
      !app.scene.hasInPlaceIsDeleted());
  const canUseSceneGroupIndex =
    (isSceneNonDeleted ||
      ((isSceneElementsArray || isSceneElementsMap) && hasNoDeletedInScene)) &&
    sceneNonDeleted.length === sceneNonDeletedMap.size &&
    typeof app.scene.getNonDeletedElementsByGroupId === "function";
  let liveElementsByGroupId:
    | ReadonlyMap<GroupId, readonly NonDeletedExcalidrawElement[]>
    | null
    | undefined;
  const getLiveElementsByGroupId = () => {
    if (liveElementsByGroupId === undefined) {
      liveElementsByGroupId = canUseSceneGroupIndex
        ? app.scene.getNonDeletedElementsByGroupId()
        : null;
    }
    return liveElementsByGroupId;
  };

  let elementsToFilter: Iterable<ExcalidrawElement> = selectedElements;

  if (appState.editingGroupId) {
    const filterSet = new Set<ExcalidrawElement>(selectedElements);
    let targetGroupIds: Set<string> | null = null;
    for (const element of selectedElements) {
      if (element.groupIds.length === 0) {
        filterSet.add(element);
      } else {
        if (targetGroupIds === null) {
          targetGroupIds = new Set();
        }
        for (let g = 0; g < element.groupIds.length; g++) {
          targetGroupIds.add(element.groupIds[g]);
        }
      }
    }
    if (targetGroupIds !== null) {
      const indexedByGroup = getLiveElementsByGroupId();
      if (indexedByGroup !== null) {
        for (const gid of targetGroupIds) {
          const bucket = indexedByGroup.get(gid);
          if (bucket) {
            for (let i = 0; i < bucket.length; i++) {
              const el = bucket[i];
              if (!el.isDeleted && sceneNonDeletedMap.get(el.id) === el) {
                filterSet.add(el);
              }
            }
          }
        }
      } else {
        for (const el of allElements.values()) {
          for (let g = 0; g < el.groupIds.length; g++) {
            if (targetGroupIds.has(el.groupIds[g])) {
              filterSet.add(el);
              break;
            }
          }
        }
      }
    }
    elementsToFilter = filterSet;
  }

  let elementsMap: ElementsMap | null = null;
  let elementsToRemove: Set<ExcalidrawElement> | null = null;
  let checkedGroupsByFrame: Map<string, Map<string, boolean>> | null = null;

  for (const element of elementsToFilter) {
    if (element.frameId && !isFrameLikeElement(element)) {
      if (elementsMap === null) {
        elementsMap =
          allElements instanceof Map
            ? allElements
            : isSceneNonDeleted
            ? sceneNonDeletedMap
            : isSceneElementsArray
            ? sceneAllMap
            : arrayToMap(allElements);
      }
      const targetFrame = getTargetFrame(element, elementsMap, appState);
      if (!targetFrame) {
        if (elementsToRemove === null) {
          elementsToRemove = new Set();
        }
        elementsToRemove.add(element);
        continue;
      }
      if (!appState.selectedElementsAreBeingDragged) {
        continue;
      }
      if (
        !isTextElement(element) &&
        (!appState.selectedElementIds[element.id] ||
          appState.selectedElementIds[targetFrame.id])
      ) {
        continue;
      }
      let checkedGroups: Map<string, boolean> | undefined;
      if (element.groupIds.length > 0) {
        if (checkedGroupsByFrame === null) {
          checkedGroupsByFrame = new Map();
        }
        checkedGroups = checkedGroupsByFrame.get(targetFrame.id);
        if (!checkedGroups) {
          checkedGroups = new Map();
          checkedGroupsByFrame.set(targetFrame.id, checkedGroups);
        }
      }
      const canUseIndexForMap =
        elementsMap === sceneNonDeletedMap ||
        (elementsMap === sceneAllMap && hasNoDeletedInScene);
      if (
        !isElementInFrame(element, elementsMap, appState, {
          targetFrame,
          checkedGroups,
          getElementsByGroupId: canUseIndexForMap
            ? getLiveElementsByGroupId
            : undefined,
        })
      ) {
        if (elementsToRemove === null) {
          elementsToRemove = new Set();
        }
        elementsToRemove.add(element);
      }
    }
  }

  if (elementsToRemove !== null && elementsMap !== null) {
    removeElementsFromFrame(
      elementsToRemove,
      elementsMap,
      isSceneElements ? app.scene : undefined,
    );
  }
  return allElements;
};

/**
 * filters out elements that are inside groups that contain a frame element
 * anywhere in the group tree
 */
export const omitGroupsContainingFrameLikes = (
  allElements: ElementsMapOrArray,
  /** subset of elements you want to filter. Optional perf optimization so we
   * don't have to filter all elements unnecessarily
   */
  selectedElements?: readonly ExcalidrawElement[],
  /** optional pre-filtered frame-like elements list (avoids scanning allElements) */
  framesLikes?: readonly ExcalidrawFrameLikeElement[],
): ExcalidrawElement[] => {
  if (selectedElements) {
    let hasGroupedSelection = false;
    for (let i = 0; i < selectedElements.length; i++) {
      if (selectedElements[i].groupIds.length > 0) {
        hasGroupedSelection = true;
        break;
      }
    }
    if (!hasGroupedSelection) {
      return selectedElements.slice();
    }
  }

  const elements = selectedElements || allElements;
  const rejectedGroupIds = new Set<string>();

  if (framesLikes !== undefined) {
    for (let i = 0; i < framesLikes.length; i++) {
      const gids = framesLikes[i].groupIds;
      for (let g = 0; g < gids.length; g++) {
        rejectedGroupIds.add(gids[g]);
      }
    }
  } else if (Array.isArray(allElements)) {
    const allArr = allElements as readonly ExcalidrawElement[];
    for (let i = 0, len = allArr.length; i < len; i++) {
      const el = allArr[i];
      if (
        (el.type === "frame" || el.type === "magicframe") &&
        el.groupIds.length > 0
      ) {
        const gids = el.groupIds;
        for (let g = 0; g < gids.length; g++) {
          rejectedGroupIds.add(gids[g]);
        }
      }
    }
  } else {
    for (const el of allElements.values()) {
      if (
        (el.type === "frame" || el.type === "magicframe") &&
        el.groupIds.length > 0
      ) {
        const gids = el.groupIds;
        for (let g = 0; g < gids.length; g++) {
          rejectedGroupIds.add(gids[g]);
        }
      }
    }
  }

  if (rejectedGroupIds.size === 0) {
    return Array.isArray(elements)
      ? (elements as readonly ExcalidrawElement[]).slice()
      : Array.from(elements.values());
  }

  const ret: ExcalidrawElement[] = [];

  if (Array.isArray(elements)) {
    const elArr = elements as readonly ExcalidrawElement[];
    for (let i = 0, len = elArr.length; i < len; i++) {
      const element = elArr[i];
      const topMostGroupId = element.groupIds[element.groupIds.length - 1];
      if (!topMostGroupId || !rejectedGroupIds.has(topMostGroupId)) {
        ret.push(element);
      }
    }
  } else {
    for (const element of elements.values()) {
      const topMostGroupId = element.groupIds[element.groupIds.length - 1];
      if (!topMostGroupId || !rejectedGroupIds.has(topMostGroupId)) {
        ret.push(element);
      }
    }
  }

  return ret;
};

/**
 * depending on the appState, return target frame, which is the frame the given element
 * is going to be added to or remove from
 */
export const getTargetFrame = (
  element: ExcalidrawElement,
  elementsMap: ElementsMap,
  appState: StaticCanvasAppState,
) => {
  const _element = isTextElement(element)
    ? getContainerElement(element, elementsMap) || element
    : element;

  // if the element and its containing frame are both selected, then
  // the containing frame is the target frame
  if (
    _element.frameId &&
    appState.selectedElementIds[_element.id] &&
    appState.selectedElementIds[_element.frameId]
  ) {
    return getContainingFrame(_element, elementsMap);
  }

  return appState.selectedElementIds[_element.id] &&
    appState.selectedElementsAreBeingDragged
    ? appState.frameToHighlight
    : getContainingFrame(_element, elementsMap);
};

// TODO: this a huge bottleneck for large scenes, optimise
// given an element, return if the element is in some frame
export const isElementInFrame = (
  element: ExcalidrawElement,
  allElementsMap: ElementsMap,
  appState: StaticCanvasAppState,
  opts?: {
    targetFrame?: ExcalidrawFrameLikeElement;
    checkedGroups?: Map<string, boolean>;
    elementsByGroupId?: ReadonlyMap<
      GroupId,
      readonly NonDeletedExcalidrawElement[]
    > | null;
    getElementsByGroupId?: () => ReadonlyMap<
      GroupId,
      readonly NonDeletedExcalidrawElement[]
    > | null;
  },
) => {
  const frame =
    opts?.targetFrame ?? getTargetFrame(element, allElementsMap, appState);

  if (!frame) {
    return false;
  }

  const _element = isTextElement(element)
    ? getContainerElement(element, allElementsMap) || element
    : element;

  const setGroupsInFrame = (isInFrame: boolean) => {
    if (opts?.checkedGroups) {
      _element.groupIds.forEach((groupId) => {
        opts.checkedGroups?.set(groupId, isInFrame);
      });
    }
  };

  if (
    // if the element is not selected, or it is selected but not being dragged,
    // frame membership won't update, so return true
    !appState.selectedElementIds[_element.id] ||
    !appState.selectedElementsAreBeingDragged ||
    // if both frame and element are selected, won't update membership, so return true
    (appState.selectedElementIds[_element.id] &&
      appState.selectedElementIds[frame.id])
  ) {
    return true;
  }

  if (_element.groupIds.length === 0) {
    return elementOverlapsWithFrame(_element, frame, allElementsMap);
  }

  for (const gid of _element.groupIds) {
    if (opts?.checkedGroups?.has(gid)) {
      return opts.checkedGroups.get(gid)!!;
    }
  }

  const isEditingGroupDrag =
    Boolean(appState.editingGroupId) &&
    appState.selectedElementsAreBeingDragged;
  if (isEditingGroupDrag && appState.frameToHighlight !== null) {
    return true;
  }

  const allElementsInGroup: ExcalidrawElement[] = [];
  const selectedIds = appState.selectedElementIds;

  const indexedByGroup =
    opts?.elementsByGroupId !== undefined
      ? opts.elementsByGroupId
      : opts?.getElementsByGroupId?.() ?? null;

  if (indexedByGroup != null) {
    const gids = _element.groupIds;
    if (gids.length === 1) {
      const bucket = indexedByGroup.get(gids[0]);
      if (bucket) {
        for (let i = 0; i < bucket.length; i++) {
          const candidate = bucket[i];
          if (
            candidate.isDeleted ||
            allElementsMap.get(candidate.id) !== candidate
          ) {
            continue;
          }
          if (
            isEditingGroupDrag &&
            Object.prototype.hasOwnProperty.call(selectedIds, candidate.id) &&
            selectedIds[candidate.id]
          ) {
            continue;
          }
          if (isFrameLikeElement(candidate)) {
            setGroupsInFrame(false);
            return false;
          }
          allElementsInGroup.push(candidate);
        }
      }
    } else {
      const seen = new Set<ExcalidrawElement>();
      for (let g = 0; g < gids.length; g++) {
        const bucket = indexedByGroup.get(gids[g]);
        if (!bucket) {
          continue;
        }
        for (let i = 0; i < bucket.length; i++) {
          const candidate = bucket[i];
          if (
            seen.has(candidate) ||
            candidate.isDeleted ||
            allElementsMap.get(candidate.id) !== candidate
          ) {
            continue;
          }
          seen.add(candidate);
          if (
            isEditingGroupDrag &&
            Object.prototype.hasOwnProperty.call(selectedIds, candidate.id) &&
            selectedIds[candidate.id]
          ) {
            continue;
          }
          if (isFrameLikeElement(candidate)) {
            setGroupsInFrame(false);
            return false;
          }
          allElementsInGroup.push(candidate);
        }
      }
    }
  } else {
    // Collect all elements across `_element.groupIds` in a single O(N) pass
    // (instead of G separate O(N) `getElementsInGroup` scans + a separate
    // `getSelectedElements` scan). None of `_element.groupIds` were in
    // `opts.checkedGroups` (otherwise the loop above returned early).
    const targetGroupIds = new Set<string>(_element.groupIds);

    for (const candidate of allElementsMap.values()) {
      const candidateGroups = candidate.groupIds;
      if (candidateGroups.length === 0) {
        continue;
      }
      let inTargetGroup = false;
      for (let g = 0; g < candidateGroups.length; g++) {
        if (targetGroupIds.has(candidateGroups[g])) {
          inTargetGroup = true;
          break;
        }
      }
      if (!inTargetGroup) {
        continue;
      }
      if (
        isEditingGroupDrag &&
        !candidate.isDeleted &&
        Object.prototype.hasOwnProperty.call(selectedIds, candidate.id) &&
        selectedIds[candidate.id]
      ) {
        continue;
      }
      if (isFrameLikeElement(candidate)) {
        setGroupsInFrame(false);
        return false;
      }
      allElementsInGroup.push(candidate);
    }
  }

  for (let i = 0; i < allElementsInGroup.length; i++) {
    if (
      elementOverlapsWithFrame(allElementsInGroup[i], frame, allElementsMap)
    ) {
      setGroupsInFrame(true);
      return true;
    }
  }

  setGroupsInFrame(false);
  return false;
};

export const shouldApplyFrameClip = (
  element: ExcalidrawElement,
  frame: ExcalidrawFrameLikeElement,
  appState: StaticCanvasAppState,
  elementsMap: ElementsMap,
  checkedGroups?: Map<string, boolean>,
) => {
  if (
    !appState.frameRendering ||
    !appState.frameRendering.clip ||
    !isFrameClippable(element, elementsMap)
  ) {
    return false;
  }

  // a frame's children are clipped to it (as in SVG exports): one inside it
  // may still reach out of it with its stroke. Only those being dragged are
  // checked (as their drop will be), the rest are in it as they stand.
  if (element.frameId === frame.id) {
    const shouldClip = isElementInFrame(element, elementsMap, appState, {
      targetFrame: frame,
      checkedGroups,
    });

    for (const groupId of element.groupIds) {
      checkedGroups?.set(groupId, shouldClip);
    }
    return shouldClip;
  }

  const elementBounds = getElementBounds(element, elementsMap);
  const frameBounds = getElementBounds(frame, elementsMap);
  const inFrameBounds = isBoundsInFrameInnerBounds(elementBounds, frameBounds);

  // If this non-text single-group element is being dragged outside the frame
  // bounds and its group is already confirmed to clip to `frame`, both the
  // direct-intersection branch and the dragged-group branch return `true` and
  // keep `checkedGroups.get(gid) === true`.
  if (
    appState.selectedElementsAreBeingDragged &&
    !inFrameBounds &&
    element.groupIds.length === 1 &&
    !isTextElement(element) &&
    checkedGroups?.get(element.groupIds[0]) === true
  ) {
    return true;
  }

  // for individual elements, only clip when the element is
  // a. overlapping with the frame, or
  // b. containing the frame, for example when an element is used as a background
  //    and is therefore bigger than the frame and completely contains the frame
  const shouldClipElementItself =
    isElementIntersectingFrame(element, frame, elementsMap) ||
    boundsContainBounds(elementBounds, frameBounds);

  if (shouldClipElementItself) {
    for (const groupId of element.groupIds) {
      checkedGroups?.set(groupId, true);
    }

    return true;
  }

  // if an element is outside the frame, but is part of a group being dragged
  // "in" the frame, we should clip the element
  if (
    appState.selectedElementsAreBeingDragged &&
    element.groupIds.length > 0 &&
    !inFrameBounds
  ) {
    const shouldClip = isElementInFrame(element, elementsMap, appState, {
      targetFrame: frame,
      checkedGroups,
    });

    for (const groupId of element.groupIds) {
      checkedGroups?.set(groupId, shouldClip);
    }

    return shouldClip;
  }

  return false;
};

const DEFAULT_FRAME_NAME = "Frame";
const DEFAULT_AI_FRAME_NAME = "AI Frame";

export const getDefaultFrameName = (element: ExcalidrawFrameLikeElement) => {
  // TODO name frames "AI" only if specific to AI frames
  return isFrameElement(element) ? DEFAULT_FRAME_NAME : DEFAULT_AI_FRAME_NAME;
};

export const getFrameLikeTitle = (element: ExcalidrawFrameLikeElement) => {
  return element.name === null ? getDefaultFrameName(element) : element.name;
};

export const getElementsOverlappingFrame = <T extends ExcalidrawElement>(
  elements: readonly T[],
  frame: ExcalidrawFrameLikeElement,
  elementsMap: ElementsMap,
) => {
  const frameBounds = getElementBounds(frame, elementsMap);
  const fx1 = frameBounds[0];
  const fy1 = frameBounds[1];
  const fx2 = frameBounds[2];
  const fy2 = frameBounds[3];
  const frameId = frame.id;
  const result: T[] = [];

  for (let i = 0, len = elements.length; i < len; i++) {
    const el = elements[i];
    let target: ExcalidrawElement = el;
    if (el.type === "text" && el.containerId != null) {
      const container = elementsMap.get(el.containerId);
      if (container && isArrowElement(container)) {
        target = container;
      }
    }

    // exclude elements which are overlapping, but are in a different frame,
    // and thus invisible in target frame (unless not clipped by theirs)
    if (
      target.frameId &&
      target.frameId !== frameId &&
      isFrameClippable(target, elementsMap)
    ) {
      continue;
    }

    const type = target.type;
    if (
      target.angle === 0 &&
      type !== "line" &&
      type !== "arrow" &&
      type !== "freedraw"
    ) {
      const tx1 = target.x;
      const ty1 = target.y;
      const tx2 = tx1 + target.width;
      const ty2 = ty1 + target.height;
      if (
        Number.isFinite(tx1) &&
        Number.isFinite(ty1) &&
        Number.isFinite(tx2) &&
        Number.isFinite(ty2)
      ) {
        const lx1 = tx1 <= tx2 ? tx1 : tx2;
        const lx2 = tx1 <= tx2 ? tx2 : tx1;
        const ly1 = ty1 <= ty2 ? ty1 : ty2;
        const ly2 = ty1 <= ty2 ? ty2 : ty1;
        // Strict inequalities match `doBoundsIntersect` bit-for-bit.
        if (lx1 < fx2 && lx2 > fx1 && ly1 < fy2 && ly2 > fy1) {
          result.push(el);
        }
        continue;
      }
    }

    if (doBoundsIntersect(getElementBounds(target, elementsMap), frameBounds)) {
      result.push(el);
    }
  }

  return result;
};

export const frameAndChildrenSelectedTogether = (
  selectedElements: readonly ExcalidrawElement[],
) => {
  const len = selectedElements.length;
  if (len <= 1) {
    return false;
  }
  let singleFrameId: string | null = null;
  let wantedFrameIds: Set<string> | null = null;
  let singleSeenFrameLikeId: string | null = null;
  let seenFrameLikeIds: Set<string> | null = null;

  for (let i = 0; i < len; i++) {
    const el = selectedElements[i];
    const frameId = el.frameId;
    if (isFrameLikeElement(el)) {
      const id = el.id;
      if (
        wantedFrameIds !== null ? wantedFrameIds.has(id) : singleFrameId === id
      ) {
        return true;
      }
      if (singleSeenFrameLikeId === null) {
        singleSeenFrameLikeId = id;
      } else if (id !== singleSeenFrameLikeId) {
        if (seenFrameLikeIds === null) {
          seenFrameLikeIds = new Set<string>();
          seenFrameLikeIds.add(singleSeenFrameLikeId);
        }
        seenFrameLikeIds.add(id);
      }
    }
    if (frameId) {
      if (
        seenFrameLikeIds !== null
          ? seenFrameLikeIds.has(frameId)
          : singleSeenFrameLikeId === frameId
      ) {
        return true;
      }
      if (singleFrameId === null) {
        singleFrameId = frameId;
      } else if (frameId !== singleFrameId) {
        if (wantedFrameIds === null) {
          wantedFrameIds = new Set<string>();
          wantedFrameIds.add(singleFrameId);
        }
        wantedFrameIds.add(frameId);
      }
    }
  }
  if (singleFrameId === null) {
    return false;
  }
  // Fallback preserving exact `arrayToMap(selectedElements).has(frameId)`
  // semantics if a malformed `frameId` references a non-frame element.
  if (wantedFrameIds === null) {
    for (let i = 0; i < len; i++) {
      if (selectedElements[i].id === singleFrameId) {
        return true;
      }
    }
    return false;
  }
  for (let i = 0; i < len; i++) {
    if (wantedFrameIds.has(selectedElements[i].id)) {
      return true;
    }
  }
  return false;
};
