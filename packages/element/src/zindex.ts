import { findIndex, findLastIndex } from "@excalidraw/common";

import { isFiniteNumber } from "@excalidraw/math";

import type { AppState } from "@excalidraw/excalidraw/types";
import type { GlobalPoint } from "@excalidraw/math";

import { isFrameLikeElement, isTextElement } from "./typeChecks";
import { syncMovedIndices } from "./fractionalIndex";
import { getSelectedElements } from "./selection";
import { getBoundTextElement, getContainerElement } from "./textElement";

import type { Scene } from "./Scene";
import type {
  ExcalidrawArrowElement,
  ExcalidrawElement,
  ExcalidrawFrameLikeElement,
  GroupId,
  NonDeletedExcalidrawElement,
  NonDeletedSceneElementsMap,
  OrderedExcalidrawElement,
} from "./types";

type ZIndexLookup = {
  indexByElement: Map<ExcalidrawElement, number>;
  liveElementById: Map<ExcalidrawElement["id"], ExcalidrawElement>;
  liveFrameMembersByFrameId: Map<
    ExcalidrawFrameLikeElement["id"],
    ExcalidrawElement[]
  >;
  liveGroupMembersByGroupId: Map<string, ExcalidrawElement[]>;
};

const isOfTargetFrame = (element: ExcalidrawElement, frameId: string) => {
  return element.frameId === frameId || element.id === frameId;
};

const buildZIndexLookup = (
  elements: readonly ExcalidrawElement[],
): ZIndexLookup => {
  const indexByElement = new Map<ExcalidrawElement, number>();
  const liveElementById = new Map<ExcalidrawElement["id"], ExcalidrawElement>();
  const liveFrameMembersByFrameId = new Map<
    ExcalidrawFrameLikeElement["id"],
    ExcalidrawElement[]
  >();
  const liveGroupMembersByGroupId = new Map<string, ExcalidrawElement[]>();

  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    indexByElement.set(el, i);
    if (el.isDeleted) {
      continue;
    }
    if (!liveElementById.has(el.id)) {
      liveElementById.set(el.id, el);
    }
    if (isFrameLikeElement(el)) {
      let members = liveFrameMembersByFrameId.get(el.id);
      if (!members) {
        members = [];
        liveFrameMembersByFrameId.set(el.id, members);
      }
      members.push(el);
    }
    if (el.frameId && el.frameId !== el.id) {
      let members = liveFrameMembersByFrameId.get(el.frameId);
      if (!members) {
        members = [];
        liveFrameMembersByFrameId.set(el.frameId, members);
      }
      members.push(el);
    }
    const groupIds = el.groupIds;
    for (let g = 0; g < groupIds.length; g++) {
      const gid = groupIds[g];
      let members = liveGroupMembersByGroupId.get(gid);
      if (!members) {
        members = [];
        liveGroupMembersByGroupId.set(gid, members);
      }
      if (members[members.length - 1] !== el) {
        members.push(el);
      }
    }
  }

  return {
    indexByElement,
    liveElementById,
    liveFrameMembersByFrameId,
    liveGroupMembersByGroupId,
  };
};

/**
 * Returns indices of elements to move based on selected elements.
 * Includes contiguous deleted elements that are between two selected elements,
 *  e.g.: [0 (selected), 1 (deleted), 2 (deleted), 3 (selected)]
 *
 * Specified elements (elementsToBeMoved) take precedence over
 * appState.selectedElementsIds
 */
const canUseWarmSceneSelectedForZIndex = (
  scene: Scene,
  appState: AppState,
): boolean => {
  if (
    typeof scene.hasElementIndexCache !== "function" ||
    !scene.hasElementIndexCache() ||
    (typeof scene.hasInPlaceIsDeleted === "function" &&
      scene.hasInPlaceIsDeleted()) ||
    typeof scene.getSelectedElements !== "function"
  ) {
    return false;
  }
  if (
    typeof scene.hasNonDeletedChildrenByFrameIdCache === "function" &&
    scene.hasNonDeletedChildrenByFrameIdCache()
  ) {
    return true;
  }
  // Avoid triggering a throwaway `nonDeletedChildrenByFrameId` 10k Map build
  // right before `replaceAllElements()` when a frame is selected on a cold
  // frame-children cache.
  const elementsMap = scene.getNonDeletedElementsMap();
  const selectedIds = appState.selectedElementIds;
  let count = 0;
  for (const id in selectedIds) {
    if (
      Object.prototype.hasOwnProperty.call(selectedIds, id) &&
      selectedIds[id]
    ) {
      count++;
      if (count > 64) {
        return true;
      }
      const el = elementsMap.get(id);
      if (el && isFrameLikeElement(el)) {
        return false;
      }
    }
  }
  return true;
};

const getIndicesToMove = (
  elements: readonly ExcalidrawElement[],
  appState: AppState,
  elementsToBeMoved?: readonly ExcalidrawElement[],
  scene?: Scene,
) => {
  const selectedIndices: number[] = [];
  const deletedIndices: number[] = [];
  let includeDeletedIndex: number | null = null;
  const isLiveSceneElements =
    scene !== undefined && elements === scene.getElementsIncludingDeleted();
  const hasNoInPlaceDeleted =
    scene !== undefined &&
    (typeof scene.hasInPlaceIsDeleted !== "function" ||
      !scene.hasInPlaceIsDeleted());
  const hasWarmIndexCache =
    isLiveSceneElements &&
    hasNoInPlaceDeleted &&
    typeof scene.hasElementIndexCache === "function" &&
    scene.hasElementIndexCache();
  const sourceElements =
    elementsToBeMoved ??
    (hasWarmIndexCache && canUseWarmSceneSelectedForZIndex(scene, appState)
      ? scene.getSelectedElements({
          selectedElementIds: appState.selectedElementIds,
          includeBoundTextElement: true,
          includeElementsInFrames: true,
        })
      : getSelectedElements(elements, appState, {
          includeBoundTextElement: true,
          includeElementsInFrames: true,
        }));
  if (sourceElements.length === 0) {
    return selectedIndices;
  }

  // O(K log K) warm index resolution on unique live scenes (gated on
  // `hasElementIndexCache()` so cold scenes never build a throwaway 10k Map).
  if (
    hasWarmIndexCache &&
    sourceElements.length <= 64 &&
    typeof scene.hasUniqueElementIds === "function" &&
    scene.hasUniqueElementIds()
  ) {
    const rawIndices: number[] = [];
    let allFound = true;
    for (let i = 0; i < sourceElements.length; i++) {
      const idx = scene.getElementIndex(sourceElements[i].id);
      if (idx === -1) {
        allFound = false;
        break;
      }
      rawIndices.push(idx);
    }
    if (allFound) {
      if (rawIndices.length > 1) {
        rawIndices.sort((a, b) => a - b);
      }
      let prevIdx = -1;
      for (let i = 0; i < rawIndices.length; i++) {
        const idx = rawIndices[i];
        if (idx === prevIdx) {
          continue;
        }
        if (prevIdx !== -1 && idx > prevIdx + 1) {
          let allDeletedBetween = true;
          for (let p = prevIdx + 1; p < idx; p++) {
            if (!elements[p].isDeleted) {
              allDeletedBetween = false;
              break;
            }
          }
          if (allDeletedBetween) {
            for (let p = prevIdx + 1; p < idx; p++) {
              selectedIndices.push(p);
            }
          }
        }
        selectedIndices.push(idx);
        prevIdx = idx;
      }
      return selectedIndices;
    }
  }

  const soleId = sourceElements.length === 1 ? sourceElements[0].id : null;
  let selectedElementIdSet: Set<ExcalidrawElement["id"]> | null = null;
  if (soleId === null) {
    selectedElementIdSet = new Set<ExcalidrawElement["id"]>();
    for (let i = 0; i < sourceElements.length; i++) {
      selectedElementIdSet.add(sourceElements[i].id);
    }
  }
  for (let index = 0; index < elements.length; index++) {
    const element = elements[index];
    if (
      soleId !== null
        ? element.id === soleId
        : selectedElementIdSet!.has(element.id)
    ) {
      if (deletedIndices.length > 0) {
        for (let d = 0; d < deletedIndices.length; d++) {
          selectedIndices.push(deletedIndices[d]);
        }
        deletedIndices.length = 0;
      }
      selectedIndices.push(index);
      includeDeletedIndex = index + 1;
    } else if (element.isDeleted && includeDeletedIndex === index) {
      includeDeletedIndex = index + 1;
      deletedIndices.push(index);
    } else if (deletedIndices.length > 0) {
      deletedIndices.length = 0;
    }
  }
  return selectedIndices;
};

const toContiguousGroups = (array: number[]) => {
  const groups: number[][] = [];
  let currentGroup: number[] | null = null;
  for (let i = 0; i < array.length; i++) {
    const value = array[i];
    if (currentGroup === null || array[i - 1] !== value - 1) {
      currentGroup = [value];
      groups.push(currentGroup);
    } else {
      currentGroup.push(value);
    }
  }
  return groups;
};

type ZIndexLookupBox = {
  value: ZIndexLookup | null;
};

const getOrBuildZIndexLookup = (
  elements: readonly ExcalidrawElement[],
  lookupBox: ZIndexLookupBox,
): ZIndexLookup => {
  if (lookupBox.value === null) {
    lookupBox.value = buildZIndexLookup(elements);
  }
  return lookupBox.value;
};

/**
 * @returns index of target element, consindering tightly-bound elements
 * (currently non-linear elements bound to a container) as a one unit.
 * If no binding present, returns `undefined`.
 */
const getTargetIndexAccountingForBinding = (
  nextElement: ExcalidrawElement,
  direction: "left" | "right",
  scene: Scene,
  elements: readonly ExcalidrawElement[],
  lookupBox: ZIndexLookupBox,
  sceneOrderValid = false,
) => {
  const canUseSceneIdx =
    sceneOrderValid &&
    typeof scene.hasElementIndexCache === "function" &&
    scene.hasElementIndexCache() &&
    typeof scene.hasUniqueElementIds === "function" &&
    scene.hasUniqueElementIds();
  const resolveIndex = (el: ExcalidrawElement) => {
    if (lookupBox.value !== null) {
      return lookupBox.value.indexByElement.get(el) ?? -1;
    }
    if (canUseSceneIdx) {
      const idx = scene.getElementIndex(el.id);
      if (idx !== -1 && elements[idx] === el) {
        return idx;
      }
    }
    return elements.lastIndexOf(el);
  };

  if ("containerId" in nextElement && nextElement.containerId) {
    // TODO: why not to get the container from the nextElements?
    const containerElement = scene.getElement(nextElement.containerId);
    if (containerElement) {
      const containerIdx = resolveIndex(containerElement);
      const nextIdx = resolveIndex(nextElement);
      return direction === "left"
        ? Math.min(containerIdx, nextIdx)
        : Math.max(containerIdx, nextIdx);
    }
  } else {
    const boundElementId = nextElement.boundElements?.find(
      (binding) => binding.type !== "arrow",
    )?.id;
    if (boundElementId) {
      const boundTextElement = scene.getElement(boundElementId);
      if (boundTextElement) {
        const boundIdx = resolveIndex(boundTextElement);
        const nextIdx = resolveIndex(nextElement);
        return direction === "left"
          ? Math.min(boundIdx, nextIdx)
          : Math.max(boundIdx, nextIdx);
      }
    }
  }
};

const getLiveFrameSpanBoundsFromLookup = (
  lookup: ZIndexLookup,
  frameId: ExcalidrawFrameLikeElement["id"],
): { minIndex: number; maxIndex: number } | null => {
  const members = lookup.liveFrameMembersByFrameId.get(frameId);
  if (!members || members.length === 0) {
    return null;
  }
  let minIndex = Infinity;
  let maxIndex = -1;
  const indexByElement = lookup.indexByElement;
  for (let i = 0; i < members.length; i++) {
    const idx = indexByElement.get(members[i]);
    if (idx !== undefined) {
      if (idx < minIndex) {
        minIndex = idx;
      }
      if (idx > maxIndex) {
        maxIndex = idx;
      }
    }
  }
  return maxIndex >= minIndex ? { minIndex, maxIndex } : null;
};

const getGroupSpanBoundsFromLookup = (
  lookup: ZIndexLookup,
  groupId: string,
): { minIndex: number; maxIndex: number } | null => {
  const members = lookup.liveGroupMembersByGroupId.get(groupId);
  if (!members || members.length === 0) {
    return null;
  }
  let minIndex = Infinity;
  let maxIndex = -1;
  const indexByElement = lookup.indexByElement;
  for (let i = 0; i < members.length; i++) {
    const el = members[i];
    const idx = indexByElement.get(el);
    if (idx === undefined) {
      continue;
    }
    if (idx < minIndex) {
      minIndex = idx;
    }
    if (idx > maxIndex) {
      maxIndex = idx;
    }
    if (isFrameLikeElement(el)) {
      const frameBounds = getLiveFrameSpanBoundsFromLookup(lookup, el.id);
      if (frameBounds) {
        if (frameBounds.minIndex < minIndex) {
          minIndex = frameBounds.minIndex;
        }
        if (frameBounds.maxIndex > maxIndex) {
          maxIndex = frameBounds.maxIndex;
        }
      }
    }
  }
  return maxIndex >= minIndex ? { minIndex, maxIndex } : null;
};

const getGroupSpanBoundsLinear = (
  elements: readonly ExcalidrawElement[],
  groupId: string,
): { minIndex: number; maxIndex: number } | null => {
  let minIndex = Infinity;
  let maxIndex = -1;
  let frameIdsInGroup: Set<ExcalidrawFrameLikeElement["id"]> | null = null;

  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (el.isDeleted || el.groupIds.length === 0) {
      continue;
    }
    if (
      el.groupIds.length === 1
        ? el.groupIds[0] === groupId
        : el.groupIds.includes(groupId)
    ) {
      if (i < minIndex) {
        minIndex = i;
      }
      if (i > maxIndex) {
        maxIndex = i;
      }
      if (isFrameLikeElement(el)) {
        if (frameIdsInGroup === null) {
          frameIdsInGroup = new Set();
        }
        frameIdsInGroup.add(el.id);
      }
    }
  }

  if (frameIdsInGroup !== null) {
    for (let i = 0; i < elements.length; i++) {
      const el = elements[i];
      if (!el.isDeleted && el.frameId && frameIdsInGroup.has(el.frameId)) {
        if (i < minIndex) {
          minIndex = i;
        }
        if (i > maxIndex) {
          maxIndex = i;
        }
      }
    }
  }

  return maxIndex >= minIndex ? { minIndex, maxIndex } : null;
};

const getSingleLiveFrameSpanBounds = (
  elements: readonly ExcalidrawElement[],
  frameId: ExcalidrawFrameLikeElement["id"],
  scene: Scene,
  lookupBox: ZIndexLookupBox,
  sceneOrderValid: boolean,
  preferLookup: boolean,
): { minIndex: number; maxIndex: number } | null => {
  if (lookupBox.value !== null || preferLookup) {
    return getLiveFrameSpanBoundsFromLookup(
      getOrBuildZIndexLookup(elements, lookupBox),
      frameId,
    );
  }
  if (
    sceneOrderValid &&
    typeof scene.hasElementIndexCache === "function" &&
    scene.hasElementIndexCache() &&
    typeof scene.hasUniqueElementIds === "function" &&
    scene.hasUniqueElementIds() &&
    (typeof scene.hasInPlaceIsDeleted !== "function" ||
      !scene.hasInPlaceIsDeleted()) &&
    typeof scene.hasNonDeletedChildrenByFrameIdCache === "function" &&
    scene.hasNonDeletedChildrenByFrameIdCache() &&
    typeof scene.getNonDeletedChildrenByFrameId === "function"
  ) {
    const childrenByFrameId = scene.getNonDeletedChildrenByFrameId();
    if (childrenByFrameId !== null) {
      let minIndex = Infinity;
      let maxIndex = -1;
      const frameEl = scene.getNonDeletedElementsMap().get(frameId);
      if (frameEl && !frameEl.isDeleted && isFrameLikeElement(frameEl)) {
        const fIdx = scene.getElementIndex(frameId);
        if (fIdx !== -1) {
          minIndex = fIdx;
          maxIndex = fIdx;
        }
      }
      const children = childrenByFrameId.get(frameId);
      if (children) {
        for (let i = 0; i < children.length; i++) {
          const child = children[i];
          if (!child.isDeleted && child.frameId === frameId) {
            const cIdx = scene.getElementIndex(child.id);
            if (cIdx !== -1) {
              if (cIdx < minIndex) {
                minIndex = cIdx;
              }
              if (cIdx > maxIndex) {
                maxIndex = cIdx;
              }
            }
          }
        }
      }
      return maxIndex >= minIndex ? { minIndex, maxIndex } : null;
    }
  }
  let minIndex = Infinity;
  let maxIndex = -1;
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (
      !el.isDeleted &&
      (el.frameId === frameId || (el.id === frameId && isFrameLikeElement(el)))
    ) {
      if (i < minIndex) {
        minIndex = i;
      }
      if (i > maxIndex) {
        maxIndex = i;
      }
    }
  }
  return maxIndex >= minIndex ? { minIndex, maxIndex } : null;
};

const getSingleLiveGroupSpanBounds = (
  elements: readonly ExcalidrawElement[],
  groupId: string,
  scene: Scene,
  lookupBox: ZIndexLookupBox,
  sceneOrderValid: boolean,
  preferLookup: boolean,
): { minIndex: number; maxIndex: number } | null => {
  if (lookupBox.value !== null || preferLookup) {
    return getGroupSpanBoundsFromLookup(
      getOrBuildZIndexLookup(elements, lookupBox),
      groupId,
    );
  }
  if (
    sceneOrderValid &&
    typeof scene.hasElementIndexCache === "function" &&
    scene.hasElementIndexCache() &&
    typeof scene.hasUniqueElementIds === "function" &&
    scene.hasUniqueElementIds() &&
    (typeof scene.hasInPlaceIsDeleted !== "function" ||
      !scene.hasInPlaceIsDeleted()) &&
    typeof scene.hasNonDeletedElementsByGroupIdCache === "function" &&
    scene.hasNonDeletedElementsByGroupIdCache() &&
    typeof scene.getNonDeletedElementsByGroupId === "function"
  ) {
    const byGroup = scene.getNonDeletedElementsByGroupId();
    if (byGroup !== null) {
      const members = byGroup.get(groupId as GroupId);
      if (!members || members.length === 0) {
        return null;
      }
      let minIndex = Infinity;
      let maxIndex = -1;
      for (let i = 0; i < members.length; i++) {
        const el = members[i];
        if (el.isDeleted || !el.groupIds.includes(groupId as GroupId)) {
          continue;
        }
        const idx = scene.getElementIndex(el.id);
        if (idx === -1) {
          continue;
        }
        if (idx < minIndex) {
          minIndex = idx;
        }
        if (idx > maxIndex) {
          maxIndex = idx;
        }
        if (isFrameLikeElement(el)) {
          const frameBounds = getSingleLiveFrameSpanBounds(
            elements,
            el.id,
            scene,
            lookupBox,
            sceneOrderValid,
            false,
          );
          if (frameBounds) {
            if (frameBounds.minIndex < minIndex) {
              minIndex = frameBounds.minIndex;
            }
            if (frameBounds.maxIndex > maxIndex) {
              maxIndex = frameBounds.maxIndex;
            }
          }
        }
      }
      return maxIndex >= minIndex ? { minIndex, maxIndex } : null;
    }
  }
  return getGroupSpanBoundsLinear(elements, groupId);
};

/**
 * Moves the arrow element (and its bound text, if any) above any bindable
 * element it intersects with or hovers over, keeping target bound-text pairs
 * and frame ranges contiguous and synchronizing moved fractional indices.
 */
export const moveArrowAboveBindable = (
  point: GlobalPoint,
  arrow: ExcalidrawArrowElement,
  elements: readonly OrderedExcalidrawElement[],
  elementsMap: NonDeletedSceneElementsMap,
  scene: Scene,
  hoveredElement: NonDeletedExcalidrawElement,
): readonly OrderedExcalidrawElement[] => {
  if (!hoveredElement) {
    return elements;
  }

  // Reorder against the authoritative scene array (including tombstones) so
  // `scene.replaceAllElements` never drops deleted elements needed by Undo/Collab.
  const sceneElements = scene.getElementsIncludingDeleted();
  const baseElements =
    sceneElements.length >= elements.length &&
    (typeof scene.getElementsMapIncludingDeleted === "function"
      ? scene.getElementsMapIncludingDeleted().has(arrow.id)
      : sceneElements.some((el) => el.id === arrow.id))
      ? sceneElements
      : elements;

  const arrowBoundText = getBoundTextElement(arrow, elementsMap);
  const containerElement = isTextElement(hoveredElement)
    ? getContainerElement(hoveredElement, elementsMap)
    : null;

  if (
    hoveredElement.id === arrow.id ||
    hoveredElement.id === arrowBoundText?.id ||
    containerElement?.id === arrow.id
  ) {
    return baseElements;
  }

  const targetFrameId =
    hoveredElement.frameId ||
    containerElement?.frameId ||
    (isFrameLikeElement(hoveredElement) ? hoveredElement.id : null);

  // Never rip a framed arrow out of its own frame's contiguous z-range (an arrow
  // with one endpoint still inside its frame keeps `frameId` after pointerup).
  if (arrow.frameId && arrow.frameId !== targetFrameId) {
    return baseElements;
  }

  if (
    targetFrameId &&
    arrow.frameId === targetFrameId &&
    isFrameLikeElement(hoveredElement) &&
    hoveredElement.id === arrow.frameId
  ) {
    return baseElements;
  }

  const boundTextElement = getBoundTextElement(hoveredElement, elementsMap);

  const id0 = hoveredElement.id;
  const id1 = boundTextElement?.id;
  const id2 = containerElement?.id;
  const arrowId = arrow.id;
  const arrowTextId = arrowBoundText?.id;
  const scanFrameId =
    targetFrameId && arrow.frameId !== targetFrameId ? targetFrameId : null;

  const isLiveBase = baseElements === sceneElements;
  const canUseWarmIndex =
    isLiveBase &&
    typeof scene.hasElementIndexCache === "function" &&
    scene.hasElementIndexCache() &&
    typeof scene.hasUniqueElementIds === "function" &&
    scene.hasUniqueElementIds();

  let targetIdx = -1;
  let arrowIdx = -1;
  let frameEndIdx = -1;
  let arrowTextIdx = -1;

  if (canUseWarmIndex) {
    const idx0 = scene.getElementIndex(id0);
    if (idx0 > targetIdx) {
      targetIdx = idx0;
    }
    if (id1 !== undefined) {
      const idx1 = scene.getElementIndex(id1);
      if (idx1 > targetIdx) {
        targetIdx = idx1;
      }
    }
    if (id2 !== undefined) {
      const idx2 = scene.getElementIndex(id2);
      if (idx2 > targetIdx) {
        targetIdx = idx2;
      }
    }
    arrowIdx = scene.getElementIndex(arrowId);
    if (arrowTextId !== undefined) {
      arrowTextIdx = scene.getElementIndex(arrowTextId);
    }
    if (scanFrameId !== null) {
      const frameSelfIdx = scene.getElementIndex(scanFrameId);
      if (frameSelfIdx > frameEndIdx) {
        frameEndIdx = frameSelfIdx;
      }
      const hasNoDeleted =
        baseElements.length === scene.getNonDeletedElements().length &&
        (typeof scene.hasInPlaceIsDeleted !== "function" ||
          !scene.hasInPlaceIsDeleted());
      const canBuildOrUseFrameIndex =
        (typeof scene.hasNonDeletedChildrenByFrameIdCache === "function" &&
          scene.hasNonDeletedChildrenByFrameIdCache()) ||
        arrowIdx >= targetIdx;
      const childrenByFrameId =
        hasNoDeleted &&
        canBuildOrUseFrameIndex &&
        typeof scene.getNonDeletedChildrenByFrameId === "function"
          ? scene.getNonDeletedChildrenByFrameId()
          : null;
      if (childrenByFrameId !== null) {
        const children = childrenByFrameId.get(scanFrameId);
        if (children) {
          for (let i = 0; i < children.length; i++) {
            const child = children[i];
            if (child.frameId === scanFrameId) {
              const cIdx = scene.getElementIndex(child.id);
              if (cIdx > frameEndIdx) {
                frameEndIdx = cIdx;
              }
            }
          }
        }
      } else {
        for (let i = 0, len = baseElements.length; i < len; i++) {
          if (isOfTargetFrame(baseElements[i], scanFrameId)) {
            frameEndIdx = i;
          }
        }
      }
    }
  } else {
    for (let i = 0, len = baseElements.length; i < len; i++) {
      const el = baseElements[i];
      const elId = el.id;
      if (elId === id0 || elId === id1 || elId === id2) {
        targetIdx = i;
      }
      if (arrowIdx === -1 && elId === arrowId) {
        arrowIdx = i;
      }
      if (
        arrowTextId !== undefined &&
        arrowTextIdx === -1 &&
        elId === arrowTextId
      ) {
        arrowTextIdx = i;
      }
      if (scanFrameId !== null && isOfTargetFrame(el, scanFrameId)) {
        frameEndIdx = i;
      }
    }
  }

  if (arrowIdx === -1 || targetIdx === -1) {
    return baseElements;
  }

  if (frameEndIdx !== -1) {
    if (frameEndIdx > targetIdx) {
      targetIdx = frameEndIdx;
    }
    const frameEndBoundText = getBoundTextElement(
      baseElements[frameEndIdx],
      elementsMap,
    );
    if (frameEndBoundText) {
      const frameEndBoundTextIdx = canUseWarmIndex
        ? scene.getElementIndex(frameEndBoundText.id)
        : baseElements.findIndex((el) => el.id === frameEndBoundText.id);
      if (frameEndBoundTextIdx > targetIdx) {
        targetIdx = frameEndBoundTextIdx;
      }
    }
  }

  if (arrowIdx >= targetIdx) {
    return baseElements;
  }

  const hasArrowText = arrowTextIdx !== -1 && arrowTextIdx !== arrowIdx;
  const len = baseElements.length;
  const updatedElements = new Array<OrderedExcalidrawElement>(len);
  let writeIdx = 0;

  for (let i = 0; i < len; i++) {
    if (i !== arrowIdx && i !== arrowTextIdx) {
      updatedElements[writeIdx++] = baseElements[i];
    }
    if (i === targetIdx) {
      updatedElements[writeIdx++] = baseElements[arrowIdx];
      if (hasArrowText) {
        updatedElements[writeIdx++] = baseElements[arrowTextIdx];
      }
    }
  }

  const movedElementsMap = new Map<
    ExcalidrawElement["id"],
    OrderedExcalidrawElement
  >();
  movedElementsMap.set(baseElements[arrowIdx].id, baseElements[arrowIdx]);
  if (hasArrowText) {
    movedElementsMap.set(
      baseElements[arrowTextIdx].id,
      baseElements[arrowTextIdx],
    );
  }
  const syncedElements = syncMovedIndices(updatedElements, movedElementsMap);

  scene.replaceAllElements(syncedElements);

  return syncedElements;
};

/**
 * Returns next candidate index that's available to be moved to. Currently that
 *  is a non-deleted element, and not inside a group (unless we're editing it).
 */
const getTargetIndex = (
  appState: AppState,
  elements: readonly ExcalidrawElement[],
  boundaryIndex: number,
  direction: "left" | "right",
  /**
   * Frame id if moving frame children.
   * If whole frame (including all children) is being moved, supply `null`.
   */
  containingFrame: ExcalidrawFrameLikeElement["id"] | null,
  scene: Scene,
  lookupBox: ZIndexLookupBox,
  sceneOrderValid = false,
  preferLookup = false,
) => {
  const sourceElement = elements[boundaryIndex];
  const editingGroupId = appState.editingGroupId;

  let scanMin = 0;
  let scanMax = elements.length - 1;
  if (containingFrame) {
    const frameBounds = getSingleLiveFrameSpanBounds(
      elements,
      containingFrame,
      scene,
      lookupBox,
      sceneOrderValid,
      preferLookup,
    );
    if (!frameBounds) {
      return -1;
    }
    scanMin = frameBounds.minIndex;
    scanMax = frameBounds.maxIndex;
  } else if (editingGroupId) {
    const editBounds = getSingleLiveGroupSpanBounds(
      elements,
      editingGroupId,
      scene,
      lookupBox,
      sceneOrderValid,
      preferLookup,
    );
    if (!editBounds) {
      return -1;
    }
    scanMin = editBounds.minIndex;
    scanMax = editBounds.maxIndex;
  }

  const indexFilter = (element: ExcalidrawElement) => {
    if (element.isDeleted) {
      return false;
    }
    if (containingFrame) {
      return element.frameId === containingFrame;
    }
    // if we're editing group, find closest sibling irrespective of whether
    // there's a different-group element between them (for legacy reasons)
    if (editingGroupId) {
      return element.groupIds.includes(editingGroupId);
    }
    return true;
  };

  let candidateIndex = -1;
  if (direction === "left") {
    const startIdx = Math.min(boundaryIndex - 1, scanMax);
    for (let i = startIdx; i >= scanMin; i--) {
      if (indexFilter(elements[i])) {
        candidateIndex = i;
        break;
      }
    }
  } else {
    const startIdx = Math.max(boundaryIndex + 1, scanMin);
    for (let i = startIdx; i <= scanMax; i++) {
      if (indexFilter(elements[i])) {
        candidateIndex = i;
        break;
      }
    }
  }

  const nextElement = candidateIndex !== -1 ? elements[candidateIndex] : null;

  if (!nextElement) {
    return -1;
  }

  if (editingGroupId) {
    const nextEditingIdx = nextElement.groupIds.indexOf(editingGroupId);
    if (nextEditingIdx === -1) {
      // candidate element is outside current editing group → prevent
      return -1;
    }
    if (
      // candidate element is a direct sibling in current editing group → return
      nextEditingIdx === 0 ||
      sourceElement?.groupIds.join("") === nextElement?.groupIds.join("")
    ) {
      if (
        !containingFrame &&
        (nextElement.frameId || isFrameLikeElement(nextElement))
      ) {
        const frameBounds = getSingleLiveFrameSpanBounds(
          elements,
          nextElement.frameId || nextElement.id,
          scene,
          lookupBox,
          sceneOrderValid,
          preferLookup,
        );
        if (frameBounds) {
          return direction === "left"
            ? frameBounds.minIndex
            : frameBounds.maxIndex;
        }
      }
      return (
        getTargetIndexAccountingForBinding(
          nextElement,
          direction,
          scene,
          elements,
          lookupBox,
          sceneOrderValid,
        ) ?? candidateIndex
      );
    }
  }

  if (
    !containingFrame &&
    (nextElement.frameId || isFrameLikeElement(nextElement))
  ) {
    const frameId = nextElement.frameId || nextElement.id;
    let frameOwner: ExcalidrawElement | undefined;
    if (isFrameLikeElement(nextElement)) {
      frameOwner = nextElement;
    } else if (lookupBox.value !== null) {
      frameOwner = lookupBox.value.liveElementById.get(frameId);
    } else if (
      sceneOrderValid &&
      typeof scene.hasUniqueElementIds === "function" &&
      scene.hasUniqueElementIds() &&
      (typeof scene.hasInPlaceIsDeleted !== "function" ||
        !scene.hasInPlaceIsDeleted())
    ) {
      frameOwner = scene.getNonDeletedElementsMap().get(frameId);
    } else {
      for (let i = 0; i < elements.length; i++) {
        const el = elements[i];
        if (!el.isDeleted && el.id === frameId) {
          frameOwner = el;
          break;
        }
      }
    }
    let frameSiblingGroupId: string | undefined;
    if (frameOwner?.groupIds.length) {
      if (editingGroupId) {
        const editingIdx = frameOwner.groupIds.indexOf(editingGroupId);
        if (editingIdx > 0) {
          frameSiblingGroupId = frameOwner.groupIds[editingIdx - 1];
        }
      } else {
        frameSiblingGroupId =
          frameOwner.groupIds[frameOwner.groupIds.length - 1];
      }
    }
    if (frameSiblingGroupId) {
      const groupBounds = getSingleLiveGroupSpanBounds(
        elements,
        frameSiblingGroupId,
        scene,
        lookupBox,
        sceneOrderValid,
        preferLookup,
      );
      if (groupBounds) {
        return direction === "left"
          ? groupBounds.minIndex
          : groupBounds.maxIndex;
      }
    }
    const frameBounds = getSingleLiveFrameSpanBounds(
      elements,
      frameId,
      scene,
      lookupBox,
      sceneOrderValid,
      preferLookup,
    );
    if (frameBounds) {
      return direction === "left" ? frameBounds.minIndex : frameBounds.maxIndex;
    }
    return candidateIndex;
  }

  if (!nextElement.groupIds.length) {
    return (
      getTargetIndexAccountingForBinding(
        nextElement,
        direction,
        scene,
        elements,
        lookupBox,
        sceneOrderValid,
      ) ?? candidateIndex
    );
  }

  const siblingGroupId = editingGroupId
    ? nextElement.groupIds[nextElement.groupIds.indexOf(editingGroupId) - 1]
    : nextElement.groupIds[nextElement.groupIds.length - 1];

  const groupBounds = getSingleLiveGroupSpanBounds(
    elements,
    siblingGroupId,
    scene,
    lookupBox,
    sceneOrderValid,
    preferLookup,
  );
  if (groupBounds) {
    return direction === "left" ? groupBounds.minIndex : groupBounds.maxIndex;
  }

  return candidateIndex;
};

const getTargetElementsMap = <T extends ExcalidrawElement>(
  elements: readonly T[],
  indices: number[],
) => {
  const map = new Map<string, ExcalidrawElement>();
  for (let i = 0; i < indices.length; i++) {
    const element = elements[indices[i]];
    map.set(element.id, element);
  }
  return map;
};

const hasSameElementIds = (
  prevElements: readonly ExcalidrawElement[],
  nextElements: readonly ExcalidrawElement[],
) => {
  const len = prevElements.length;
  if (len !== nextElements.length) {
    console.error(
      "z-index reordering failed: resulting array have different lengths",
    );
    return false;
  }

  // Common prefix/suffix with matching IDs cancel out identically in multiset
  // equality (even when duplicate IDs exist), shrinking `[`/`]` validation from
  // O(N) Map ops to O(window) (typically 2 entries).
  let start = 0;
  while (
    start < len &&
    (prevElements[start] === nextElements[start] ||
      prevElements[start].id === nextElements[start].id)
  ) {
    start++;
  }
  if (start === len) {
    return true;
  }

  let end = len - 1;
  while (
    end > start &&
    (prevElements[end] === nextElements[end] ||
      prevElements[end].id === nextElements[end].id)
  ) {
    end--;
  }

  // Zero-allocation bijection check for contiguous cyclic rotations (the common
  // `Send to Back` / `Bring to Front` path): if `next[start..end]` is an exact
  // cyclic shift of `prev[start..end]`, multiset ID equality holds provably
  // (even with duplicate IDs) without allocating a 10k Map.
  const windowLen = end - start + 1;
  if (windowLen > 16) {
    const firstPrev = prevElements[start];
    const lastPrev = prevElements[end];
    let shiftK = -1;
    // Check small right-shift of prefix (i.e. small block moved left to `start`)
    const maxProbe = Math.min(windowLen - 1, 64);
    for (let k = 1; k <= maxProbe; k++) {
      const cand = nextElements[start + k];
      if (cand === firstPrev || cand.id === firstPrev.id) {
        shiftK = k;
        break;
      }
    }
    if (shiftK === -1) {
      // Check small left-shift of suffix (i.e. small block moved right to `end`)
      for (let m = 1; m <= maxProbe; m++) {
        const cand = nextElements[end - m];
        if (cand === lastPrev || cand.id === lastPrev.id) {
          shiftK = windowLen - m;
          break;
        }
      }
    }
    if (shiftK > 0 && shiftK < windowLen) {
      let isCyclicBijection = true;
      const split = windowLen - shiftK;
      for (let j = 0; j < split; j++) {
        const a = prevElements[start + j];
        const b = nextElements[start + j + shiftK];
        if (a !== b && a.id !== b.id) {
          isCyclicBijection = false;
          break;
        }
      }
      if (isCyclicBijection) {
        for (let j = 0; j < shiftK; j++) {
          const a = prevElements[start + split + j];
          const b = nextElements[start + j];
          if (a !== b && a.id !== b.id) {
            isCyclicBijection = false;
            break;
          }
        }
      }
      if (isCyclicBijection) {
        return true;
      }
    }
  }

  const prevElementIdCounts = new Map<ExcalidrawElement["id"], number>();
  for (let i = start; i <= end; i++) {
    const id = prevElements[i].id;
    prevElementIdCounts.set(id, (prevElementIdCounts.get(id) || 0) + 1);
  }

  for (let i = start; i <= end; i++) {
    const id = nextElements[i].id;
    const count = prevElementIdCounts.get(id);
    if (!count) {
      console.error(
        "z-index reordering failed: element id mismatch / duplicate ids",
      );
      return false;
    }
    prevElementIdCounts.set(id, count - 1);
  }

  return true;
};

const shiftElementsByOne = (
  elements: readonly ExcalidrawElement[],
  appState: AppState,
  direction: "left" | "right",
  scene: Scene,
) => {
  const originalElements = elements;
  const indicesToMove = getIndicesToMove(elements, appState, undefined, scene);
  if (indicesToMove.length === 0) {
    return originalElements;
  }
  const targetElementsMap = getTargetElementsMap(elements, indicesToMove);

  let groupedIndices = toContiguousGroups(indicesToMove);

  if (direction === "right") {
    groupedIndices = groupedIndices.reverse();
  }

  const selectedFrames = new Set<ExcalidrawFrameLikeElement["id"]>();
  for (let i = 0; i < indicesToMove.length; i++) {
    const el = elements[indicesToMove[i]];
    if (isFrameLikeElement(el)) {
      selectedFrames.add(el.id);
    }
  }

  const nextElements = elements.slice();
  const lookupBox: ZIndexLookupBox = { value: null };
  let sceneOrderValid = elements === scene.getElementsIncludingDeleted();
  const preferLookup = groupedIndices.length > 4;

  for (let g = 0; g < groupedIndices.length; g++) {
    const indices = groupedIndices[g];
    const leadingIndex = indices[0];
    const trailingIndex = indices[indices.length - 1];
    const boundaryIndex = direction === "left" ? leadingIndex : trailingIndex;

    let hasSelectedFrameChild = false;
    if (selectedFrames.size > 0) {
      for (let j = 0; j < indices.length; j++) {
        const el = nextElements[indices[j]];
        if (el.frameId && selectedFrames.has(el.frameId)) {
          hasSelectedFrameChild = true;
          break;
        }
      }
    }
    const containingFrame = hasSelectedFrameChild
      ? null
      : nextElements[boundaryIndex]?.frameId;

    const targetIndex = getTargetIndex(
      appState,
      nextElements,
      boundaryIndex,
      direction,
      containingFrame,
      scene,
      lookupBox,
      sceneOrderValid,
      preferLookup,
    );

    if (targetIndex === -1 || boundaryIndex === targetIndex) {
      continue;
    }

    const runLen = trailingIndex - leadingIndex + 1;
    if (direction === "left") {
      if (targetIndex >= leadingIndex) {
        continue;
      }
      sceneOrderValid = false;
      const dispLen = leadingIndex - targetIndex;
      if (dispLen <= runLen) {
        const disp = nextElements.slice(targetIndex, leadingIndex);
        for (let k = 0; k < runLen; k++) {
          nextElements[targetIndex + k] = nextElements[leadingIndex + k];
        }
        for (let k = 0; k < dispLen; k++) {
          nextElements[targetIndex + runLen + k] = disp[k];
        }
      } else {
        const run = nextElements.slice(leadingIndex, trailingIndex + 1);
        for (let k = dispLen - 1; k >= 0; k--) {
          nextElements[targetIndex + runLen + k] =
            nextElements[targetIndex + k];
        }
        for (let k = 0; k < runLen; k++) {
          nextElements[targetIndex + k] = run[k];
        }
      }
      if (lookupBox.value !== null) {
        const indexByElement = lookupBox.value.indexByElement;
        for (let k = targetIndex; k <= trailingIndex; k++) {
          indexByElement.set(nextElements[k], k);
        }
      }
    } else {
      if (targetIndex <= trailingIndex) {
        continue;
      }
      sceneOrderValid = false;
      const dispLen = targetIndex - trailingIndex;
      if (dispLen <= runLen) {
        const disp = nextElements.slice(trailingIndex + 1, targetIndex + 1);
        for (let k = runLen - 1; k >= 0; k--) {
          nextElements[leadingIndex + dispLen + k] =
            nextElements[leadingIndex + k];
        }
        for (let k = 0; k < dispLen; k++) {
          nextElements[leadingIndex + k] = disp[k];
        }
      } else {
        const run = nextElements.slice(leadingIndex, trailingIndex + 1);
        for (let k = 0; k < dispLen; k++) {
          nextElements[leadingIndex + k] = nextElements[trailingIndex + 1 + k];
        }
        for (let k = 0; k < runLen; k++) {
          nextElements[leadingIndex + dispLen + k] = run[k];
        }
      }
      if (lookupBox.value !== null) {
        const indexByElement = lookupBox.value.indexByElement;
        for (let k = leadingIndex; k <= targetIndex; k++) {
          indexByElement.set(nextElements[k], k);
        }
      }
    }
  }

  if (!hasSameElementIds(originalElements, nextElements)) {
    return originalElements;
  }

  syncMovedIndices(nextElements, targetElementsMap);

  return nextElements;
};

const getIndicesToMoveInRange = (
  elements: readonly ExcalidrawElement[],
  selectedElementIdSet: ReadonlySet<ExcalidrawElement["id"]> | null,
  soleId: ExcalidrawElement["id"] | null,
  rangeStart: number,
  rangeEnd: number,
) => {
  const selectedIndices: number[] = [];
  const deletedIndices: number[] = [];
  let includeDeletedIndex: number | null = null;
  for (let index = rangeStart; index <= rangeEnd; index++) {
    const element = elements[index];
    if (
      soleId !== null
        ? element.id === soleId
        : selectedElementIdSet!.has(element.id)
    ) {
      if (deletedIndices.length > 0) {
        for (let d = 0; d < deletedIndices.length; d++) {
          selectedIndices.push(deletedIndices[d]);
        }
        deletedIndices.length = 0;
      }
      selectedIndices.push(index);
      includeDeletedIndex = index + 1;
    } else if (element.isDeleted && includeDeletedIndex === index) {
      includeDeletedIndex = index + 1;
      deletedIndices.push(index);
    } else if (deletedIndices.length > 0) {
      deletedIndices.length = 0;
    }
  }
  return selectedIndices;
};

const shiftElementsToEndInPlace = (
  elements: ExcalidrawElement[],
  appState: AppState,
  direction: "left" | "right",
  containingFrame: ExcalidrawFrameLikeElement["id"] | null,
  elementsToBeMoved: readonly ExcalidrawElement[],
  combinedMovedMap: Map<string, ExcalidrawElement>,
  knownFrameSpan?: { minIndex: number; maxIndex: number },
  scene?: Scene,
  sceneOrderValid = false,
): boolean => {
  if (elementsToBeMoved.length === 0) {
    return false;
  }

  const rangeStart = knownFrameSpan ? knownFrameSpan.minIndex : 0;
  const rangeEnd = knownFrameSpan
    ? knownFrameSpan.maxIndex
    : elements.length - 1;

  let indicesToMove: number[] | null = null;
  if (
    sceneOrderValid &&
    scene !== undefined &&
    elementsToBeMoved.length <= 64 &&
    typeof scene.hasElementIndexCache === "function" &&
    scene.hasElementIndexCache() &&
    typeof scene.hasUniqueElementIds === "function" &&
    scene.hasUniqueElementIds() &&
    (typeof scene.hasInPlaceIsDeleted !== "function" ||
      !scene.hasInPlaceIsDeleted())
  ) {
    const rawIndices: number[] = [];
    let allValid = true;
    for (let i = 0; i < elementsToBeMoved.length; i++) {
      const targetId = elementsToBeMoved[i].id;
      const idx = scene.getElementIndex(targetId);
      if (idx === -1) {
        allValid = false;
        break;
      }
      if (elements[idx]?.id !== targetId) {
        allValid = false;
        break;
      }
      if (idx >= rangeStart && idx <= rangeEnd) {
        rawIndices.push(idx);
      }
    }
    if (allValid) {
      if (rawIndices.length > 1) {
        rawIndices.sort((a, b) => a - b);
      }
      const bridged: number[] = [];
      let prevIdx = -1;
      for (let i = 0; i < rawIndices.length; i++) {
        const idx = rawIndices[i];
        if (idx === prevIdx) {
          continue;
        }
        if (prevIdx !== -1 && idx > prevIdx + 1) {
          let allDeletedBetween = true;
          for (let p = prevIdx + 1; p < idx; p++) {
            if (!elements[p].isDeleted) {
              allDeletedBetween = false;
              break;
            }
          }
          if (allDeletedBetween) {
            for (let p = prevIdx + 1; p < idx; p++) {
              bridged.push(p);
            }
          }
        }
        bridged.push(idx);
        prevIdx = idx;
      }
      indicesToMove = bridged;
    }
  }

  if (indicesToMove === null) {
    const soleId =
      elementsToBeMoved.length === 1 ? elementsToBeMoved[0].id : null;
    let selectedElementIdSet: Set<ExcalidrawElement["id"]> | null = null;
    if (soleId === null) {
      selectedElementIdSet = new Set<ExcalidrawElement["id"]>();
      for (let i = 0; i < elementsToBeMoved.length; i++) {
        selectedElementIdSet.add(elementsToBeMoved[i].id);
      }
    }
    indicesToMove = getIndicesToMoveInRange(
      elements,
      selectedElementIdSet,
      soleId,
      rangeStart,
      rangeEnd,
    );
  }

  if (indicesToMove.length === 0) {
    return false;
  }

  const targetElementsMap = getTargetElementsMap(elements, indicesToMove);

  let leadingIndex: number | undefined;
  let trailingIndex: number | undefined;
  if (direction === "left") {
    if (containingFrame) {
      leadingIndex = knownFrameSpan
        ? knownFrameSpan.minIndex
        : findIndex(elements, (el) => isOfTargetFrame(el, containingFrame));
    } else if (appState.editingGroupId) {
      const groupBounds = scene
        ? getSingleLiveGroupSpanBounds(
            elements,
            appState.editingGroupId,
            scene,
            { value: null },
            sceneOrderValid,
            false,
          )
        : getGroupSpanBoundsLinear(elements, appState.editingGroupId);
      if (!groupBounds) {
        return false;
      }
      leadingIndex = groupBounds.minIndex;
    } else {
      leadingIndex = 0;
    }

    trailingIndex = indicesToMove[indicesToMove.length - 1];
  } else {
    if (containingFrame) {
      trailingIndex = knownFrameSpan
        ? knownFrameSpan.maxIndex
        : findLastIndex(elements, (el) => isOfTargetFrame(el, containingFrame));
    } else if (appState.editingGroupId) {
      const groupBounds = scene
        ? getSingleLiveGroupSpanBounds(
            elements,
            appState.editingGroupId,
            scene,
            { value: null },
            sceneOrderValid,
            false,
          )
        : getGroupSpanBoundsLinear(elements, appState.editingGroupId);
      if (!groupBounds) {
        return false;
      }
      trailingIndex = groupBounds.maxIndex;
    } else {
      trailingIndex = elements.length - 1;
    }

    leadingIndex = indicesToMove[0];
  }

  if (leadingIndex === -1) {
    leadingIndex = 0;
  }

  const isValidIndex = (index: number | undefined): index is number => {
    return isFiniteNumber(index) && index >= 0;
  };

  if (
    !isValidIndex(leadingIndex) ||
    !isValidIndex(trailingIndex) ||
    leadingIndex > trailingIndex ||
    indicesToMove[0] < leadingIndex ||
    indicesToMove[indicesToMove.length - 1] > trailingIndex
  ) {
    return false;
  }

  if (targetElementsMap.size !== indicesToMove.length) {
    console.error(
      "z-index reordering failed: resulting array have different lengths",
    );
    return false;
  }

  let didReorder = false;
  const moveLen = indicesToMove.length;
  const firstMoveIdx = indicesToMove[0];
  const lastMoveIdx = indicesToMove[moveLen - 1];
  if (lastMoveIdx - firstMoveIdx + 1 === moveLen) {
    // Contiguous run fast path: shift in place with only an O(moveLen) temp
    // copy, avoiding allocating an up-to-10k `displacedElements` array.
    if (direction === "left") {
      const dispLen = firstMoveIdx - leadingIndex;
      if (dispLen > 0) {
        didReorder = true;
        const movedRun = elements.slice(firstMoveIdx, lastMoveIdx + 1);
        for (let k = dispLen - 1; k >= 0; k--) {
          elements[leadingIndex + moveLen + k] = elements[leadingIndex + k];
        }
        for (let k = 0; k < moveLen; k++) {
          elements[leadingIndex + k] = movedRun[k];
        }
      }
    } else {
      const dispLen = trailingIndex - lastMoveIdx;
      if (dispLen > 0) {
        didReorder = true;
        const movedRun = elements.slice(firstMoveIdx, lastMoveIdx + 1);
        for (let k = 0; k < dispLen; k++) {
          elements[leadingIndex + k] = elements[lastMoveIdx + 1 + k];
        }
        for (let k = 0; k < moveLen; k++) {
          elements[leadingIndex + dispLen + k] = movedRun[k];
        }
      }
    }
  } else {
    didReorder = true;
    const displacedElements: ExcalidrawElement[] = [];
    let moveCursor = 0;
    for (let index = leadingIndex; index <= trailingIndex; index++) {
      if (moveCursor < moveLen && indicesToMove[moveCursor] === index) {
        moveCursor++;
      } else {
        displacedElements.push(elements[index]);
      }
    }

    let out = leadingIndex;
    if (direction === "left") {
      for (const el of targetElementsMap.values()) {
        elements[out++] = el;
      }
      for (let i = 0; i < displacedElements.length; i++) {
        elements[out++] = displacedElements[i];
      }
    } else {
      for (let i = 0; i < displacedElements.length; i++) {
        elements[out++] = displacedElements[i];
      }
      for (const el of targetElementsMap.values()) {
        elements[out++] = el;
      }
    }
  }

  for (const [id, el] of targetElementsMap.entries()) {
    combinedMovedMap.set(id, el);
  }
  return didReorder;
};

function shiftElementsAccountingForFrames(
  allElements: readonly ExcalidrawElement[],
  appState: AppState,
  direction: "left" | "right",
  scene?: Scene,
) {
  const isLiveAllElements =
    scene !== undefined && allElements === scene.getElementsIncludingDeleted();
  const hasNoInPlaceDeleted =
    scene !== undefined &&
    (typeof scene.hasInPlaceIsDeleted !== "function" ||
      !scene.hasInPlaceIsDeleted());
  const hasUniqueLiveAll =
    isLiveAllElements &&
    hasNoInPlaceDeleted &&
    typeof scene.hasUniqueElementIds === "function" &&
    scene.hasUniqueElementIds();

  const selected =
    scene &&
    (isLiveAllElements || allElements === scene.getNonDeletedElements()) &&
    canUseWarmSceneSelectedForZIndex(scene, appState)
      ? scene.getSelectedElements({
          selectedElementIds: appState.selectedElementIds,
          includeBoundTextElement: true,
          includeElementsInFrames: true,
        })
      : getSelectedElements(allElements, appState, {
          includeBoundTextElement: true,
          includeElementsInFrames: true,
        });
  if (selected.length === 0) {
    return allElements;
  }

  const soleSelectedId = selected.length === 1 ? selected[0].id : null;
  let elementsToMoveIds: Set<ExcalidrawElement["id"]> | null = null;
  let fullySelectedFrames: Set<ExcalidrawFrameLikeElement["id"]> | null = null;
  if (soleSelectedId === null) {
    elementsToMoveIds = new Set<ExcalidrawElement["id"]>();
    for (let i = 0; i < selected.length; i++) {
      const el = selected[i];
      elementsToMoveIds.add(el.id);
      if (isFrameLikeElement(el)) {
        if (fullySelectedFrames === null) {
          fullySelectedFrames = new Set();
        }
        fullySelectedFrames.add(el.id);
      }
    }
  } else if (isFrameLikeElement(selected[0])) {
    fullySelectedFrames = new Set([soleSelectedId]);
  }

  const regularElements: ExcalidrawElement[] = [];
  const frameChildren = new Map<
    ExcalidrawFrameLikeElement["id"],
    ExcalidrawElement[]
  >();

  if (hasUniqueLiveAll && selected.length <= 64) {
    for (let i = 0; i < selected.length; i++) {
      const element = selected[i];
      if (
        isFrameLikeElement(element) ||
        !element.frameId ||
        (fullySelectedFrames !== null &&
          fullySelectedFrames.has(element.frameId))
      ) {
        regularElements.push(element);
      } else {
        let children = frameChildren.get(element.frameId);
        if (!children) {
          children = [];
          frameChildren.set(element.frameId, children);
        }
        children.push(element);
      }
    }
  } else {
    for (let i = 0; i < allElements.length; i++) {
      const element = allElements[i];
      if (
        soleSelectedId !== null
          ? element.id === soleSelectedId
          : elementsToMoveIds!.has(element.id)
      ) {
        if (
          isFrameLikeElement(element) ||
          !element.frameId ||
          (fullySelectedFrames !== null &&
            fullySelectedFrames.has(element.frameId))
        ) {
          regularElements.push(element);
        } else {
          let children = frameChildren.get(element.frameId);
          if (!children) {
            children = [];
            frameChildren.set(element.frameId, children);
          }
          children.push(element);
        }
      }
    }
  }

  const workElements = allElements.slice();
  const combinedMovedMap = new Map<string, ExcalidrawElement>();
  let sceneOrderValid = hasUniqueLiveAll;

  if (frameChildren.size > 0) {
    const frameSpans = new Map<
      ExcalidrawFrameLikeElement["id"],
      { minIndex: number; maxIndex: number }
    >();
    const hasNoDeletedAll =
      hasUniqueLiveAll &&
      allElements.length === scene!.getNonDeletedElements().length;
    const warmChildrenByFrameId =
      hasNoDeletedAll &&
      typeof scene!.hasElementIndexCache === "function" &&
      scene!.hasElementIndexCache() &&
      typeof scene!.hasNonDeletedChildrenByFrameIdCache === "function" &&
      scene!.hasNonDeletedChildrenByFrameIdCache() &&
      typeof scene!.getNonDeletedChildrenByFrameId === "function"
        ? scene!.getNonDeletedChildrenByFrameId()
        : null;

    if (warmChildrenByFrameId !== null) {
      for (const frameId of frameChildren.keys()) {
        let minIndex = Infinity;
        let maxIndex = -1;
        const fIdx = scene!.getElementIndex(frameId);
        if (fIdx !== -1) {
          minIndex = fIdx;
          maxIndex = fIdx;
        }
        const kids = warmChildrenByFrameId.get(frameId);
        if (kids) {
          for (let i = 0; i < kids.length; i++) {
            const kid = kids[i];
            if (!kid.isDeleted && kid.frameId === frameId) {
              const cIdx = scene!.getElementIndex(kid.id);
              if (cIdx !== -1) {
                if (cIdx < minIndex) {
                  minIndex = cIdx;
                }
                if (cIdx > maxIndex) {
                  maxIndex = cIdx;
                }
              }
            }
          }
        }
        if (maxIndex >= minIndex) {
          frameSpans.set(frameId, { minIndex, maxIndex });
        }
      }
    } else {
      for (let i = 0; i < workElements.length; i++) {
        const el = workElements[i];
        if (frameChildren.has(el.id)) {
          const span = frameSpans.get(el.id);
          if (!span) {
            frameSpans.set(el.id, { minIndex: i, maxIndex: i });
          } else {
            span.maxIndex = i;
          }
        }
        if (
          el.frameId &&
          el.frameId !== el.id &&
          frameChildren.has(el.frameId)
        ) {
          const span = frameSpans.get(el.frameId);
          if (!span) {
            frameSpans.set(el.frameId, { minIndex: i, maxIndex: i });
          } else {
            span.maxIndex = i;
          }
        }
      }
    }

    let hasOverlappingFrameSpans = false;
    if (frameSpans.size > 1) {
      const spansList = Array.from(frameSpans.values());
      spansList.sort((a, b) => a.minIndex - b.minIndex);
      for (let i = 1; i < spansList.length; i++) {
        if (spansList[i].minIndex <= spansList[i - 1].maxIndex) {
          hasOverlappingFrameSpans = true;
          break;
        }
      }
    }

    for (const [frameId, children] of frameChildren.entries()) {
      const didShift = shiftElementsToEndInPlace(
        workElements,
        appState,
        direction,
        frameId,
        children,
        combinedMovedMap,
        hasOverlappingFrameSpans ? undefined : frameSpans.get(frameId),
        scene,
        sceneOrderValid,
      );
      if (didShift) {
        sceneOrderValid = false;
      }
    }
  }

  if (regularElements.length > 0) {
    shiftElementsToEndInPlace(
      workElements,
      appState,
      direction,
      null,
      regularElements,
      combinedMovedMap,
      undefined,
      scene,
      sceneOrderValid,
    );
  }

  if (combinedMovedMap.size === 0) {
    return allElements;
  }

  if (!hasSameElementIds(allElements, workElements)) {
    return allElements;
  }

  syncMovedIndices(workElements, combinedMovedMap);

  return workElements;
}

// public API
// -----------------------------------------------------------------------------

export const moveOneLeft = (
  allElements: readonly ExcalidrawElement[],
  appState: AppState,
  scene: Scene,
) => {
  return shiftElementsByOne(allElements, appState, "left", scene);
};

export const moveOneRight = (
  allElements: readonly ExcalidrawElement[],
  appState: AppState,
  scene: Scene,
) => {
  return shiftElementsByOne(allElements, appState, "right", scene);
};

export const moveAllLeft = (
  allElements: readonly ExcalidrawElement[],
  appState: AppState,
  scene?: Scene,
) => {
  return shiftElementsAccountingForFrames(allElements, appState, "left", scene);
};

export const moveAllRight = (
  allElements: readonly ExcalidrawElement[],
  appState: AppState,
  scene?: Scene,
) => {
  return shiftElementsAccountingForFrames(
    allElements,
    appState,
    "right",
    scene,
  );
};
