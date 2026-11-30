import { arrayToMap, findIndex, findLastIndex } from "@excalidraw/common";

import { isFiniteNumber } from "@excalidraw/math";

import type { AppState } from "@excalidraw/excalidraw/types";
import type { GlobalPoint } from "@excalidraw/math";

import { isFrameLikeElement, isTextElement } from "./typeChecks";
import { getElementsInGroup } from "./groups";
import { syncMovedIndices } from "./fractionalIndex";
import { getSelectedElements } from "./selection";
import { getBoundTextElement, getContainerElement } from "./textElement";

import type { Scene } from "./Scene";
import type {
  ExcalidrawArrowElement,
  ExcalidrawElement,
  ExcalidrawFrameLikeElement,
  NonDeletedExcalidrawElement,
  NonDeletedSceneElementsMap,
  OrderedExcalidrawElement,
} from "./types";

const isOfTargetFrame = (element: ExcalidrawElement, frameId: string) => {
  return element.frameId === frameId || element.id === frameId;
};

/**
 * Returns indices of elements to move based on selected elements.
 * Includes contiguous deleted elements that are between two selected elements,
 *  e.g.: [0 (selected), 1 (deleted), 2 (deleted), 3 (selected)]
 *
 * Specified elements (elementsToBeMoved) take precedence over
 * appState.selectedElementsIds
 */
const getIndicesToMove = (
  elements: readonly ExcalidrawElement[],
  appState: AppState,
  elementsToBeMoved?: readonly ExcalidrawElement[],
) => {
  let selectedIndices: number[] = [];
  let deletedIndices: number[] = [];
  let includeDeletedIndex = null;
  let index = -1;
  const selectedElementIds = arrayToMap(
    elementsToBeMoved
      ? elementsToBeMoved
      : getSelectedElements(elements, appState, {
          includeBoundTextElement: true,
          includeElementsInFrames: true,
        }),
  );
  while (++index < elements.length) {
    const element = elements[index];
    if (selectedElementIds.get(element.id)) {
      if (deletedIndices.length) {
        selectedIndices = selectedIndices.concat(deletedIndices);
        deletedIndices = [];
      }
      selectedIndices.push(index);
      includeDeletedIndex = index + 1;
    } else if (element.isDeleted && includeDeletedIndex === index) {
      includeDeletedIndex = index + 1;
      deletedIndices.push(index);
    } else {
      deletedIndices = [];
    }
  }
  return selectedIndices;
};

const toContiguousGroups = (array: number[]) => {
  let cursor = 0;
  return array.reduce((acc, value, index) => {
    if (index > 0 && array[index - 1] !== value - 1) {
      cursor = ++cursor;
    }
    (acc[cursor] || (acc[cursor] = [])).push(value);
    return acc;
  }, [] as number[][]);
};

/**
 * @returns index of target element, consindering tightly-bound elements
 * (currently non-linear elements bound to a container) as a one unit.
 * If no binding present, returns `undefined`.
 */
const getTargetIndexAccountingForBinding = (
  nextElement: ExcalidrawElement,
  elements: readonly ExcalidrawElement[],
  direction: "left" | "right",
  scene: Scene,
) => {
  if ("containerId" in nextElement && nextElement.containerId) {
    // TODO: why not to get the container from the nextElements?
    const containerElement = scene.getElement(nextElement.containerId);
    if (containerElement) {
      return direction === "left"
        ? Math.min(
            elements.indexOf(containerElement),
            elements.indexOf(nextElement),
          )
        : Math.max(
            elements.indexOf(containerElement),
            elements.indexOf(nextElement),
          );
    }
  } else {
    const boundElementId = nextElement.boundElements?.find(
      (binding) => binding.type !== "arrow",
    )?.id;
    if (boundElementId) {
      const boundTextElement = scene.getElement(boundElementId);
      if (boundTextElement) {
        return direction === "left"
          ? Math.min(
              elements.indexOf(boundTextElement),
              elements.indexOf(nextElement),
            )
          : Math.max(
              elements.indexOf(boundTextElement),
              elements.indexOf(nextElement),
            );
      }
    }
  }
};

const getLiveFrameSpanBounds = (
  elements: readonly ExcalidrawElement[],
  frameId: ExcalidrawFrameLikeElement["id"],
): { minIndex: number; maxIndex: number } | null => {
  let minIndex = -1;
  let maxIndex = -1;
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (!el.isDeleted && isOfTargetFrame(el, frameId)) {
      if (minIndex === -1) {
        minIndex = i;
      }
      maxIndex = i;
    }
  }
  return minIndex !== -1 ? { minIndex, maxIndex } : null;
};

const getGroupSpanBounds = (
  elements: readonly ExcalidrawElement[],
  groupElements: readonly ExcalidrawElement[],
): { minIndex: number; maxIndex: number } | null => {
  let minIndex = Infinity;
  let maxIndex = -1;
  for (const el of groupElements) {
    if (el.isDeleted) {
      continue;
    }
    const idx = elements.indexOf(el);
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
      const frameBounds = getLiveFrameSpanBounds(elements, el.id);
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
    sceneElements.some((el) => el.id === arrow.id)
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

  const boundTextElement = getBoundTextElement(hoveredElement, elementsMap);

  const bindableIds = new Set<NonDeletedExcalidrawElement["id"]>(
    [hoveredElement.id, boundTextElement?.id, containerElement?.id].filter(
      (id): id is NonDeletedExcalidrawElement["id"] => !!id,
    ),
  );

  let targetIdx = findLastIndex(baseElements, (el) => bindableIds.has(el.id));
  const arrowIdx = baseElements.findIndex((el) => el.id === arrow.id);

  if (arrowIdx === -1 || targetIdx === -1) {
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

  if (targetFrameId) {
    if (arrow.frameId !== targetFrameId) {
      const frameEndIdx = findLastIndex(baseElements, (el) =>
        isOfTargetFrame(el, targetFrameId),
      );
      if (frameEndIdx !== -1) {
        targetIdx = Math.max(targetIdx, frameEndIdx);
        const frameEndBoundText = getBoundTextElement(
          baseElements[frameEndIdx],
          elementsMap,
        );
        if (frameEndBoundText) {
          const frameEndBoundTextIdx = baseElements.findIndex(
            (el) => el.id === frameEndBoundText.id,
          );
          if (frameEndBoundTextIdx !== -1) {
            targetIdx = Math.max(targetIdx, frameEndBoundTextIdx);
          }
        }
      }
    } else if (
      isFrameLikeElement(hoveredElement) &&
      hoveredElement.id === arrow.frameId
    ) {
      return baseElements;
    }
  }

  if (arrowIdx >= targetIdx) {
    return baseElements;
  }

  const arrowTextIdx = arrowBoundText
    ? baseElements.findIndex((el) => el.id === arrowBoundText.id)
    : -1;

  const movedElements: OrderedExcalidrawElement[] = [baseElements[arrowIdx]];
  const removedIndices = new Set<number>([arrowIdx]);
  if (arrowTextIdx !== -1 && arrowTextIdx !== arrowIdx) {
    movedElements.push(baseElements[arrowTextIdx]);
    removedIndices.add(arrowTextIdx);
  }

  const updatedElements: OrderedExcalidrawElement[] = [];
  let insertIdx = 0;
  for (let i = 0; i < baseElements.length; i++) {
    if (!removedIndices.has(i)) {
      updatedElements.push(baseElements[i]);
    }
    if (i === targetIdx) {
      insertIdx = updatedElements.length;
    }
  }
  updatedElements.splice(insertIdx, 0, ...movedElements);

  if (!hasSameElementIds(baseElements, updatedElements)) {
    return baseElements;
  }

  const movedElementsMap = arrayToMap(movedElements);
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
) => {
  const sourceElement = elements[boundaryIndex];

  const indexFilter = (element: ExcalidrawElement) => {
    if (element.isDeleted) {
      return false;
    }
    if (containingFrame) {
      return element.frameId === containingFrame;
    }
    // if we're editing group, find closest sibling irrespective of whether
    // there's a different-group element between them (for legacy reasons)
    if (appState.editingGroupId) {
      return element.groupIds.includes(appState.editingGroupId);
    }
    return true;
  };

  const candidateIndex =
    direction === "left"
      ? findLastIndex(
          elements,
          (el) => indexFilter(el),
          Math.max(0, boundaryIndex - 1),
        )
      : findIndex(elements, (el) => indexFilter(el), boundaryIndex + 1);

  const nextElement = elements[candidateIndex];

  if (!nextElement) {
    return -1;
  }

  if (appState.editingGroupId) {
    const nextEditingIdx = nextElement.groupIds.indexOf(
      appState.editingGroupId,
    );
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
        const frameBounds = getLiveFrameSpanBounds(
          elements,
          nextElement.frameId || nextElement.id,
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
          elements,
          direction,
          scene,
        ) ?? candidateIndex
      );
    }
  }

  if (
    !containingFrame &&
    (nextElement.frameId || isFrameLikeElement(nextElement))
  ) {
    const frameId = nextElement.frameId || nextElement.id;
    const frameOwner = isFrameLikeElement(nextElement)
      ? nextElement
      : elements.find((el) => el.id === frameId && !el.isDeleted);
    let frameSiblingGroupId: string | undefined;
    if (frameOwner?.groupIds.length) {
      if (appState.editingGroupId) {
        const editingIdx = frameOwner.groupIds.indexOf(appState.editingGroupId);
        if (editingIdx > 0) {
          frameSiblingGroupId = frameOwner.groupIds[editingIdx - 1];
        }
      } else {
        frameSiblingGroupId =
          frameOwner.groupIds[frameOwner.groupIds.length - 1];
      }
    }
    if (frameSiblingGroupId) {
      const groupBounds = getGroupSpanBounds(
        elements,
        getElementsInGroup(elements, frameSiblingGroupId),
      );
      if (groupBounds) {
        return direction === "left"
          ? groupBounds.minIndex
          : groupBounds.maxIndex;
      }
    }
    const frameBounds = getLiveFrameSpanBounds(elements, frameId);
    if (frameBounds) {
      return direction === "left" ? frameBounds.minIndex : frameBounds.maxIndex;
    }
    return candidateIndex;
  }

  if (!nextElement.groupIds.length) {
    return (
      getTargetIndexAccountingForBinding(
        nextElement,
        elements,
        direction,
        scene,
      ) ?? candidateIndex
    );
  }

  const siblingGroupId = appState.editingGroupId
    ? nextElement.groupIds[
        nextElement.groupIds.indexOf(appState.editingGroupId) - 1
      ]
    : nextElement.groupIds[nextElement.groupIds.length - 1];

  const elementsInSiblingGroup = getElementsInGroup(elements, siblingGroupId);

  if (elementsInSiblingGroup.length) {
    const groupBounds = getGroupSpanBounds(elements, elementsInSiblingGroup);
    if (groupBounds) {
      return direction === "left" ? groupBounds.minIndex : groupBounds.maxIndex;
    }
  }

  return candidateIndex;
};

const getTargetElementsMap = <T extends ExcalidrawElement>(
  elements: readonly T[],
  indices: number[],
) => {
  return indices.reduce((acc, index) => {
    const element = elements[index];
    acc.set(element.id, element);
    return acc;
  }, new Map<string, ExcalidrawElement>());
};

const hasSameElementIds = (
  prevElements: readonly ExcalidrawElement[],
  nextElements: readonly ExcalidrawElement[],
) => {
  if (prevElements.length !== nextElements.length) {
    console.error(
      "z-index reordering failed: resulting array have different lengths",
    );
    return false;
  }

  const prevElementIdCounts = new Map<ExcalidrawElement["id"], number>();
  for (const element of prevElements) {
    prevElementIdCounts.set(
      element.id,
      (prevElementIdCounts.get(element.id) || 0) + 1,
    );
  }

  for (const element of nextElements) {
    const count = prevElementIdCounts.get(element.id);
    if (!count) {
      console.error(
        "z-index reordering failed: element id mismatch / duplicate ids",
      );
      return false;
    }
    prevElementIdCounts.set(element.id, count - 1);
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
  const indicesToMove = getIndicesToMove(elements, appState);
  const targetElementsMap = getTargetElementsMap(elements, indicesToMove);

  let groupedIndices = toContiguousGroups(indicesToMove);

  if (direction === "right") {
    groupedIndices = groupedIndices.reverse();
  }

  const selectedFrames = new Set<ExcalidrawFrameLikeElement["id"]>(
    indicesToMove
      .filter((idx) => isFrameLikeElement(elements[idx]))
      .map((idx) => elements[idx].id),
  );

  groupedIndices.forEach((indices, i) => {
    const leadingIndex = indices[0];
    const trailingIndex = indices[indices.length - 1];
    const boundaryIndex = direction === "left" ? leadingIndex : trailingIndex;

    const containingFrame = indices.some((idx) => {
      const el = elements[idx];
      return el.frameId && selectedFrames.has(el.frameId);
    })
      ? null
      : elements[boundaryIndex]?.frameId;

    const targetIndex = getTargetIndex(
      appState,
      elements,
      boundaryIndex,
      direction,
      containingFrame,
      scene,
    );

    if (targetIndex === -1 || boundaryIndex === targetIndex) {
      return;
    }

    const leadingElements =
      direction === "left"
        ? elements.slice(0, targetIndex)
        : elements.slice(0, leadingIndex);
    const targetElements = elements.slice(leadingIndex, trailingIndex + 1);
    const displacedElements =
      direction === "left"
        ? elements.slice(targetIndex, leadingIndex)
        : elements.slice(trailingIndex + 1, targetIndex + 1);
    const trailingElements =
      direction === "left"
        ? elements.slice(trailingIndex + 1)
        : elements.slice(targetIndex + 1);

    elements =
      direction === "left"
        ? [
            ...leadingElements,
            ...targetElements,
            ...displacedElements,
            ...trailingElements,
          ]
        : [
            ...leadingElements,
            ...displacedElements,
            ...targetElements,
            ...trailingElements,
          ];
  });

  if (!hasSameElementIds(originalElements, elements)) {
    return originalElements;
  }

  syncMovedIndices(elements, targetElementsMap);

  return elements;
};

const shiftElementsToEnd = (
  elements: readonly ExcalidrawElement[],
  appState: AppState,
  direction: "left" | "right",
  containingFrame: ExcalidrawFrameLikeElement["id"] | null,
  elementsToBeMoved?: readonly ExcalidrawElement[],
) => {
  const indicesToMove = getIndicesToMove(elements, appState, elementsToBeMoved);

  // Nothing to move (e.g. `elementsToBeMoved` is empty because all selected
  // elements were frame children handled in a prior pass). Bail out early —
  // otherwise `leadingIndex`/`trailingIndex` below resolve to `undefined` and
  // the resulting `slice()` calls overlap, duplicating elements.
  if (indicesToMove.length === 0) {
    return elements;
  }

  const targetElementsMap = getTargetElementsMap(elements, indicesToMove);
  const displacedElements: ExcalidrawElement[] = [];

  let leadingIndex: number | undefined;
  let trailingIndex: number | undefined;
  if (direction === "left") {
    if (containingFrame) {
      leadingIndex = findIndex(elements, (el) =>
        isOfTargetFrame(el, containingFrame),
      );
    } else if (appState.editingGroupId) {
      const groupElements = getElementsInGroup(
        elements,
        appState.editingGroupId,
      );
      const groupBounds = getGroupSpanBounds(elements, groupElements);
      if (!groupBounds) {
        return elements;
      }
      leadingIndex = groupBounds.minIndex;
    } else {
      leadingIndex = 0;
    }

    trailingIndex = indicesToMove[indicesToMove.length - 1];
  } else {
    if (containingFrame) {
      trailingIndex = findLastIndex(elements, (el) =>
        isOfTargetFrame(el, containingFrame),
      );
    } else if (appState.editingGroupId) {
      const groupElements = getElementsInGroup(
        elements,
        appState.editingGroupId,
      );
      const groupBounds = getGroupSpanBounds(elements, groupElements);
      if (!groupBounds) {
        return elements;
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
    indicesToMove.some((index) => index < leadingIndex || index > trailingIndex)
  ) {
    return elements;
  }

  for (let index = leadingIndex; index < trailingIndex + 1; index++) {
    if (!indicesToMove.includes(index)) {
      displacedElements.push(elements[index]);
    }
  }

  const targetElements = Array.from(targetElementsMap.values());
  const leadingElements = elements.slice(0, leadingIndex);
  const trailingElements = elements.slice(trailingIndex + 1);
  const nextElements =
    direction === "left"
      ? [
          ...leadingElements,
          ...targetElements,
          ...displacedElements,
          ...trailingElements,
        ]
      : [
          ...leadingElements,
          ...displacedElements,
          ...targetElements,
          ...trailingElements,
        ];

  if (!hasSameElementIds(elements, nextElements)) {
    return elements;
  }

  syncMovedIndices(nextElements, targetElementsMap);

  return nextElements;
};

function shiftElementsAccountingForFrames(
  allElements: readonly ExcalidrawElement[],
  appState: AppState,
  direction: "left" | "right",
  shiftFunction: (
    elements: readonly ExcalidrawElement[],
    appState: AppState,
    direction: "left" | "right",
    containingFrame: ExcalidrawFrameLikeElement["id"] | null,
    elementsToBeMoved?: readonly ExcalidrawElement[],
  ) => ExcalidrawElement[] | readonly ExcalidrawElement[],
) {
  const elementsToMove = arrayToMap(
    getSelectedElements(allElements, appState, {
      includeBoundTextElement: true,
      includeElementsInFrames: true,
    }),
  );

  const frameAwareContiguousElementsToMove: {
    regularElements: ExcalidrawElement[];
    frameChildren: Map<ExcalidrawFrameLikeElement["id"], ExcalidrawElement[]>;
  } = { regularElements: [], frameChildren: new Map() };

  const fullySelectedFrames = new Set<ExcalidrawFrameLikeElement["id"]>();

  for (const element of allElements) {
    if (elementsToMove.has(element.id) && isFrameLikeElement(element)) {
      fullySelectedFrames.add(element.id);
    }
  }

  for (const element of allElements) {
    if (elementsToMove.has(element.id)) {
      if (
        isFrameLikeElement(element) ||
        (element.frameId && fullySelectedFrames.has(element.frameId))
      ) {
        frameAwareContiguousElementsToMove.regularElements.push(element);
      } else if (!element.frameId) {
        frameAwareContiguousElementsToMove.regularElements.push(element);
      } else {
        const frameChildren =
          frameAwareContiguousElementsToMove.frameChildren.get(
            element.frameId,
          ) || [];
        frameChildren.push(element);
        frameAwareContiguousElementsToMove.frameChildren.set(
          element.frameId,
          frameChildren,
        );
      }
    }
  }

  let nextElements = allElements;

  const frameChildrenSets = Array.from(
    frameAwareContiguousElementsToMove.frameChildren.entries(),
  );

  for (const [frameId, children] of frameChildrenSets) {
    nextElements = shiftFunction(
      nextElements,
      appState,
      direction,
      frameId,
      children,
    );
  }

  return shiftFunction(
    nextElements,
    appState,
    direction,
    null,
    frameAwareContiguousElementsToMove.regularElements,
  );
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
) => {
  return shiftElementsAccountingForFrames(
    allElements,
    appState,
    "left",
    shiftElementsToEnd,
  );
};

export const moveAllRight = (
  allElements: readonly ExcalidrawElement[],
  appState: AppState,
) => {
  return shiftElementsAccountingForFrames(
    allElements,
    appState,
    "right",
    shiftElementsToEnd,
  );
};
