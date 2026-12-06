import {
  isShallowEqual,
  viewportCoordsToSceneCoords,
  type Bounds,
} from "@excalidraw/common";

import type {
  AppState,
  BoxSelectionMode,
  InteractiveCanvasAppState,
} from "@excalidraw/excalidraw/types";

import { elementsOverlappingBBox, getElementAbsoluteCoords } from "./bounds";
import { isElementInViewport } from "./sizeHelpers";
import { getBoundTextElementId } from "./textElement";
import {
  isBoundToContainer,
  isFrameLikeElement,
  isTextElement,
} from "./typeChecks";

import { isNonDeletedElement } from ".";

import type { Scene } from "./Scene";
import type {
  ElementsMap,
  ElementsMapOrArray,
  ExcalidrawTextElement,
  ExcalidrawElement,
  ExcalidrawFrameLikeElement,
  GroupId,
  NonDeleted,
  NonDeletedExcalidrawElement,
} from "./types";

export const shouldIgnoreElementFromSelection = (element: ExcalidrawElement) =>
  element.locked || isBoundToContainer(element);

const excludeElementsFromFrames = <T extends ExcalidrawElement>(
  selectedElements: readonly T[],
  framesInSelection: Set<ExcalidrawFrameLikeElement["id"]>,
) => {
  return selectedElements.filter((element) => {
    if (element.frameId && framesInSelection.has(element.frameId)) {
      return false;
    }
    return true;
  });
};

/**
 * Frames and their containing elements are not to be selected at the same time.
 * Given an array of selected elements, if there are frames and their containing elements
 * we only keep the frames.
 * @param selectedElements
 */
export const excludeElementsInFramesFromSelection = <
  T extends ExcalidrawElement,
>(
  selectedElements: readonly T[],
) => {
  const framesInSelection = new Set<T["id"]>();

  selectedElements.forEach((element) => {
    if (isFrameLikeElement(element)) {
      framesInSelection.add(element.id);
    }
  });

  return excludeElementsFromFrames(selectedElements, framesInSelection);
};

export const getElementsWithinSelection = <T extends ExcalidrawElement>(
  elements: readonly T[],
  selection: ExcalidrawElement,
  elementsMap: ElementsMap,
  // TODO remove (this flag is effectively unused AFAIK)
  excludeElementsInFrames: boolean = true,
  boxSelectionMode: BoxSelectionMode = "contain",
  editingGroupId: GroupId | null = null,
  scene?: Scene,
): T[] => {
  const [selectionStartX, selectionStartY, selectionEndX, selectionEndY] =
    getElementAbsoluteCoords(selection, elementsMap);
  const selectionX1 = Math.min(selectionStartX, selectionEndX);
  const selectionY1 = Math.min(selectionStartY, selectionEndY);
  const selectionX2 = Math.max(selectionStartX, selectionEndX);
  const selectionY2 = Math.max(selectionStartY, selectionEndY);
  const selectionBounds = [
    selectionX1,
    selectionY1,
    selectionX2,
    selectionY2,
  ] as Bounds;

  const useSceneIndex =
    scene !== undefined &&
    elements === scene.getNonDeletedElements() &&
    elementsMap === scene.getNonDeletedElementsMap() &&
    elements.length === elementsMap.size &&
    typeof scene.getNonDeletedElementsByGroupId === "function";
  const getElementsByGroupId = useSceneIndex
    ? () => scene.getNonDeletedElementsByGroupId()
    : undefined;
  const getElementIndex =
    useSceneIndex &&
    boxSelectionMode === "overlap" &&
    typeof scene.hasUniqueElementIds === "function" &&
    scene.hasUniqueElementIds()
      ? (id: ExcalidrawElement["id"]) => scene.getElementIndex(id)
      : undefined;

  return elementsOverlappingBBox({
    elements,
    bounds: selectionBounds,
    elementsMap,
    type: boxSelectionMode,
    shouldIgnoreElementFromSelection,
    excludeElementsInFrames,
    editingGroupId,
    getElementsByGroupId,
    getElementIndex,
  });
};

export const getVisibleAndNonSelectedElements = <
  T extends NonDeletedExcalidrawElement,
>(
  elements: readonly T[],
  selectedElements: readonly ExcalidrawElement[],
  appState: AppState,
  elementsMap: ElementsMap,
) => {
  const len = elements.length;
  if (len === 0) {
    return [];
  }
  const selectedCount = selectedElements.length;
  if (selectedCount === len) {
    let allSelectedInOrder = true;
    for (let i = 0; i < len; i++) {
      if (
        elements[i] !== selectedElements[i] &&
        elements[i].id !== selectedElements[i].id
      ) {
        allSelectedInOrder = false;
        break;
      }
    }
    if (allSelectedInOrder) {
      return [];
    }
  }

  const topLeftSceneCoords = viewportCoordsToSceneCoords(
    {
      clientX: appState.offsetLeft,
      clientY: appState.offsetTop,
    },
    appState,
  );
  const bottomRightSceneCoords = viewportCoordsToSceneCoords(
    {
      clientX: appState.offsetLeft + appState.width,
      clientY: appState.offsetTop + appState.height,
    },
    appState,
  );
  const viewportSceneBounds: Bounds = [
    topLeftSceneCoords.x,
    topLeftSceneCoords.y,
    bottomRightSceneCoords.x,
    bottomRightSceneCoords.y,
  ];

  const singleSelectedId = selectedCount === 1 ? selectedElements[0].id : null;
  let selectedElementsSet: Set<string> | null = null;
  if (selectedCount > 1) {
    selectedElementsSet = new Set<string>();
    for (let i = 0; i < selectedCount; i++) {
      selectedElementsSet.add(selectedElements[i].id);
    }
  }

  const result: T[] = [];
  const width = appState.width;
  const height = appState.height;
  for (let i = 0; i < len; i++) {
    const element = elements[i];
    if (singleSelectedId !== null) {
      if (element.id === singleSelectedId) {
        continue;
      }
    } else if (
      selectedElementsSet !== null &&
      selectedElementsSet.has(element.id)
    ) {
      continue;
    }

    if (
      isElementInViewport(
        element,
        width,
        height,
        appState,
        elementsMap,
        viewportSceneBounds,
      )
    ) {
      result.push(element);
    }
  }

  return result;
};

// FIXME move this into the editor instance to keep utility methods stateless
export const isSomeElementSelected = (function () {
  let lastElements: readonly NonDeletedExcalidrawElement[] | null = null;
  let lastElementsMap: ElementsMap | undefined = undefined;
  let lastSelectedElementIds: AppState["selectedElementIds"] | null = null;
  let isSelected: boolean | null = null;

  const ret = (
    elements: readonly NonDeletedExcalidrawElement[],
    appState: Pick<AppState, "selectedElementIds">,
    elementsMap?: ElementsMap,
  ): boolean => {
    if (
      isSelected != null &&
      elements === lastElements &&
      elementsMap === lastElementsMap &&
      appState.selectedElementIds === lastSelectedElementIds
    ) {
      return isSelected;
    }

    const selectedIds = appState.selectedElementIds;
    let found = false;
    if (elementsMap !== undefined && elements.length === elementsMap.size) {
      for (const id in selectedIds) {
        if (
          Object.prototype.hasOwnProperty.call(selectedIds, id) &&
          selectedIds[id] &&
          elementsMap.has(id)
        ) {
          found = true;
          break;
        }
      }
    } else {
      let hasAnySelectedId = false;
      for (const id in selectedIds) {
        if (
          Object.prototype.hasOwnProperty.call(selectedIds, id) &&
          selectedIds[id]
        ) {
          hasAnySelectedId = true;
          break;
        }
      }
      if (hasAnySelectedId) {
        for (let i = 0, len = elements.length; i < len; i++) {
          const id = elements[i].id;
          if (
            Object.prototype.hasOwnProperty.call(selectedIds, id) &&
            selectedIds[id]
          ) {
            found = true;
            break;
          }
        }
      }
    }

    isSelected = found;
    lastElements = elements;
    lastElementsMap = elementsMap;
    lastSelectedElementIds = selectedIds;

    return isSelected;
  };

  ret.clearCache = () => {
    lastElements = null;
    lastElementsMap = undefined;
    lastSelectedElementIds = null;
    isSelected = null;
  };

  return ret;
})();

export const getSelectedElements = (
  elements: ElementsMapOrArray,
  appState: Pick<InteractiveCanvasAppState, "selectedElementIds">,
  opts?: {
    includeBoundTextElement?: boolean;
    includeElementsInFrames?: boolean;
  },
) => {
  const selectedIds = appState.selectedElementIds;
  let id0 = "";
  let id1 = "";
  let id2 = "";
  let selectedCount = 0;
  let selectedIdSet: Set<ExcalidrawElement["id"]> | null = null;
  for (const id in selectedIds) {
    if (
      Object.prototype.hasOwnProperty.call(selectedIds, id) &&
      selectedIds[id]
    ) {
      selectedCount++;
      if (selectedCount === 1) {
        id0 = id;
        id1 = id;
        id2 = id;
      } else if (selectedCount === 2) {
        id1 = id;
      } else if (selectedCount === 3) {
        id2 = id;
      } else {
        if (selectedIdSet === null) {
          selectedIdSet = new Set<ExcalidrawElement["id"]>([id0, id1, id2]);
        }
        selectedIdSet.add(id);
      }
    }
  }
  if (selectedCount === 0) {
    return [];
  }

  const includeBoundTextElement = Boolean(opts?.includeBoundTextElement);
  const includeElementsInFrames = Boolean(opts?.includeElementsInFrames);

  if (
    selectedCount === 1 &&
    !includeBoundTextElement &&
    !includeElementsInFrames &&
    elements instanceof Map
  ) {
    const element = elements.get(id0);
    if (!element) {
      return [];
    }
    if (isNonDeletedElement(element)) {
      return [element as NonDeletedExcalidrawElement];
    }
    console.error(
      "[NONDELETED][INVARIANT] getSelectedElements skipping deleted selected element which should not be in the selection",
    );
    return [];
  }

  const addedElements = includeElementsInFrames
    ? new Set<ExcalidrawElement["id"]>()
    : null;
  // selection can only contain non-deleted elements
  const selectedElements: NonDeletedExcalidrawElement[] = [];

  if (Array.isArray(elements)) {
    for (let i = 0, len = elements.length; i < len; i++) {
      const element = elements[i];
      const elId = element.id;
      if (
        selectedIdSet !== null
          ? selectedIdSet.has(elId)
          : elId === id0 || elId === id1 || elId === id2
      ) {
        if (isNonDeletedElement(element)) {
          selectedElements.push(element as NonDeletedExcalidrawElement);
          if (addedElements) {
            addedElements.add(elId);
          }
        } else {
          console.error(
            "[NONDELETED][INVARIANT] getSelectedElements skipping deleted selected element which should not be in the selection",
          );
        }
        continue;
      }
      if (
        includeBoundTextElement &&
        element.type === "text" &&
        element.containerId !== null &&
        element.containerId !== undefined &&
        isNonDeletedElement(element) &&
        (selectedIdSet !== null
          ? selectedIdSet.has(element.containerId)
          : element.containerId === id0 ||
            element.containerId === id1 ||
            element.containerId === id2)
      ) {
        selectedElements.push(element as NonDeletedExcalidrawElement);
        if (addedElements) {
          addedElements.add(elId);
        }
      }
    }
  } else {
    for (const element of elements.values()) {
      const elId = element.id;
      if (
        selectedIdSet !== null
          ? selectedIdSet.has(elId)
          : elId === id0 || elId === id1 || elId === id2
      ) {
        if (isNonDeletedElement(element)) {
          selectedElements.push(element as NonDeletedExcalidrawElement);
          if (addedElements) {
            addedElements.add(elId);
          }
        } else {
          console.error(
            "[NONDELETED][INVARIANT] getSelectedElements skipping deleted selected element which should not be in the selection",
          );
        }
        continue;
      }
      if (
        includeBoundTextElement &&
        element.type === "text" &&
        element.containerId !== null &&
        element.containerId !== undefined &&
        isNonDeletedElement(element) &&
        (selectedIdSet !== null
          ? selectedIdSet.has(element.containerId)
          : element.containerId === id0 ||
            element.containerId === id1 ||
            element.containerId === id2)
      ) {
        selectedElements.push(element as NonDeletedExcalidrawElement);
        if (addedElements) {
          addedElements.add(elId);
        }
      }
    }
  }

  if (includeElementsInFrames && selectedElements.length > 0 && addedElements) {
    let selectedFrameIds: Set<ExcalidrawFrameLikeElement["id"]> | null = null;
    for (let i = 0, len = selectedElements.length; i < len; i++) {
      const element = selectedElements[i];
      if (isFrameLikeElement(element)) {
        if (selectedFrameIds === null) {
          selectedFrameIds = new Set();
        }
        selectedFrameIds.add(element.id);
      }
    }

    if (selectedFrameIds === null) {
      return selectedElements;
    }

    const childrenByFrameId = new Map<
      ExcalidrawFrameLikeElement["id"],
      NonDeletedExcalidrawElement[]
    >();
    const isMap = elements instanceof Map;
    let boundTextById: Map<
      ExcalidrawElement["id"],
      NonDeletedExcalidrawElement
    > | null = null;

    if (Array.isArray(elements)) {
      for (let i = 0, len = elements.length; i < len; i++) {
        const el = elements[i];
        if (
          el.frameId !== null &&
          selectedFrameIds.has(el.frameId) &&
          isNonDeletedElement(el)
        ) {
          let bucket = childrenByFrameId.get(el.frameId);
          if (!bucket) {
            bucket = [];
            childrenByFrameId.set(el.frameId, bucket);
          }
          bucket.push(el as NonDeletedExcalidrawElement);
        }
        if (includeBoundTextElement && isBoundToContainer(el)) {
          const elId = el.id;
          if (isNonDeletedElement(el)) {
            if (boundTextById === null) {
              boundTextById = new Map();
            }
            boundTextById.set(elId, el as NonDeletedExcalidrawElement);
          } else if (boundTextById !== null) {
            boundTextById.delete(elId);
          }
        }
      }
    } else {
      for (const el of elements.values()) {
        if (
          el.frameId !== null &&
          selectedFrameIds.has(el.frameId) &&
          isNonDeletedElement(el)
        ) {
          let bucket = childrenByFrameId.get(el.frameId);
          if (!bucket) {
            bucket = [];
            childrenByFrameId.set(el.frameId, bucket);
          }
          bucket.push(el as NonDeletedExcalidrawElement);
        }
      }
    }

    const boundTextLookup: ElementsMap | null = includeBoundTextElement
      ? isMap
        ? (elements as ElementsMap)
        : boundTextById
      : null;

    const elementsToInclude: NonDeletedExcalidrawElement[] = [];
    for (let i = 0, len = selectedElements.length; i < len; i++) {
      const element = selectedElements[i];
      if (isFrameLikeElement(element)) {
        const frameChildren = childrenByFrameId.get(element.id);
        if (frameChildren) {
          for (let j = 0, childLen = frameChildren.length; j < childLen; j++) {
            const child = frameChildren[j];
            if (addedElements.has(child.id)) {
              continue;
            }
            addedElements.add(child.id);
            elementsToInclude.push(child);

            if (boundTextLookup !== null && child.boundElements?.length) {
              const boundTextId = getBoundTextElementId(child);
              const boundText = boundTextId
                ? boundTextLookup.get(boundTextId)
                : undefined;
              if (
                boundText &&
                isNonDeletedElement(boundText) &&
                isBoundToContainer(boundText) &&
                boundText.containerId === child.id &&
                !addedElements.has(boundText.id)
              ) {
                addedElements.add(boundText.id);
                elementsToInclude.push(boundText);
              }
            }
          }
        }
      }
      elementsToInclude.push(element);
    }

    return elementsToInclude;
  }

  return selectedElements;
};

export const getTargetElements = (
  elements: ElementsMapOrArray,
  appState: Pick<
    AppState,
    "selectedElementIds" | "editingTextElement" | "newElement" | "activeTool"
  >,
) =>
  appState.editingTextElement
    ? [appState.editingTextElement]
    : // the drawShape recognition preview in `newElement` is not a real
    // in-progress element — targeting it would make the styles panel track
    // whatever shape is currently recognized instead of the tool defaults
    appState.newElement && appState.activeTool.type !== "autoshape"
    ? [appState.newElement]
    : getSelectedElements(elements, appState, {
        includeBoundTextElement: true,
      });

/**
 * returns prevState's selectedElementids if no change from previous, so as to
 * retain reference identity for memoization
 */
export const makeNextSelectedElementIds = (
  nextSelectedElementIds: AppState["selectedElementIds"],
  prevState: Pick<AppState, "selectedElementIds">,
) => {
  if (isShallowEqual(prevState.selectedElementIds, nextSelectedElementIds)) {
    return prevState.selectedElementIds;
  }

  return nextSelectedElementIds;
};

/**
 * Returns editing or single-selected text element, if any.
 */
export const getActiveTextElement = (
  selectedElements: readonly NonDeleted<ExcalidrawElement>[],
  appState: Pick<AppState, "editingTextElement">,
  elementsMap: ElementsMap,
) => {
  // `editingTextElement` is the element as it was when editing started, so
  // resolve the current one (typing changes its dimensions and position)
  const editingTextElement =
    appState.editingTextElement &&
    ((elementsMap.get(appState.editingTextElement.id) as
      | ExcalidrawTextElement
      | undefined) ||
      appState.editingTextElement);

  const activeTextElement =
    editingTextElement ||
    (selectedElements.length === 1 &&
      isTextElement(selectedElements[0]) &&
      selectedElements[0]);

  return activeTextElement || null;
};
