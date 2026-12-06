import type { UIAppState } from "@excalidraw/excalidraw/types";

import { isBoundToContainer } from "./typeChecks";

import type {
  ElementsMap,
  ExcalidrawElement,
  NonDeletedExcalidrawElement,
} from "./types";

const hasOwn = Object.prototype.hasOwnProperty;

const isFrameLockedInMap = (
  frameId: string,
  elementsMap: ElementsMap,
): boolean => {
  const frame = elementsMap.get(frameId);
  return Boolean(frame && !frame.isDeleted && frame.locked);
};

const isSelectedElementUnlockedInMap = (
  element: ExcalidrawElement,
  elementsMap: ElementsMap,
): boolean => {
  if (element.locked) {
    return false;
  }
  if (element.frameId && isFrameLockedInMap(element.frameId, elementsMap)) {
    return false;
  }
  if (isBoundToContainer(element)) {
    const container = elementsMap.get(element.containerId);
    if (
      container &&
      !container.isDeleted &&
      (container.locked ||
        (container.frameId &&
          isFrameLockedInMap(container.frameId, elementsMap)))
    ) {
      return false;
    }
  }
  return true;
};

const hasSelectedNonDeletedElement = (
  elements: readonly NonDeletedExcalidrawElement[],
  selectedElementIds: UIAppState["selectedElementIds"],
  elementsMap?: ElementsMap,
): boolean => {
  const len = elements.length;
  if (len === 0) {
    return false;
  }

  if (elementsMap !== undefined && elementsMap.size === len) {
    for (const id in selectedElementIds) {
      if (hasOwn.call(selectedElementIds, id) && selectedElementIds[id]) {
        const element = elementsMap.get(id);
        if (
          element &&
          !element.isDeleted &&
          isSelectedElementUnlockedInMap(element, elementsMap)
        ) {
          return true;
        }
      }
    }
    return false;
  }

  let hasAnySelectedId = false;
  for (const id in selectedElementIds) {
    if (hasOwn.call(selectedElementIds, id) && selectedElementIds[id]) {
      hasAnySelectedId = true;
      break;
    }
  }
  if (!hasAnySelectedId) {
    return false;
  }

  // O(1) single-slot cache handles the common single-locked-frame selection
  // with zero allocations; a second distinct lookup lazily builds a first-match
  // Map once to prevent O(K * N) quadratic scans while preserving exact
  // first-occurrence semantics on duplicate IDs.
  let hasLastLookup = false;
  let lastLookupId = "";
  let lastLookupElement: NonDeletedExcalidrawElement | undefined;
  let firstById: Map<string, NonDeletedExcalidrawElement> | null = null;

  const findFirstById = (
    id: string,
  ): NonDeletedExcalidrawElement | undefined => {
    if (firstById !== null) {
      return firstById.get(id);
    }
    if (hasLastLookup && lastLookupId === id) {
      return lastLookupElement;
    }
    if (!hasLastLookup) {
      let found: NonDeletedExcalidrawElement | undefined;
      for (let j = 0; j < len; j++) {
        const candidate = elements[j];
        if (candidate.id === id) {
          found = candidate;
          break;
        }
      }
      hasLastLookup = true;
      lastLookupId = id;
      lastLookupElement = found;
      return found;
    }
    firstById = new Map<string, NonDeletedExcalidrawElement>();
    for (let j = 0; j < len; j++) {
      const candidate = elements[j];
      if (!firstById.has(candidate.id)) {
        firstById.set(candidate.id, candidate);
      }
    }
    return firstById.get(id);
  };

  const isFrameLocked = (frameId: string): boolean => {
    const frame = findFirstById(frameId);
    return Boolean(frame && !frame.isDeleted && frame.locked);
  };

  for (let i = 0; i < len; i++) {
    const element = elements[i];
    if (
      hasOwn.call(selectedElementIds, element.id) &&
      selectedElementIds[element.id] &&
      !element.isDeleted &&
      !element.locked
    ) {
      if (element.frameId && isFrameLocked(element.frameId)) {
        continue;
      }
      if (isBoundToContainer(element)) {
        const container = findFirstById(element.containerId);
        if (
          container &&
          !container.isDeleted &&
          (container.locked ||
            (container.frameId && isFrameLocked(container.frameId)))
        ) {
          continue;
        }
      }
      return true;
    }
  }
  return false;
};

export const showSelectedShapeActions = (
  appState: UIAppState,
  elements: readonly NonDeletedExcalidrawElement[],
  elementsMap?: ElementsMap,
) =>
  Boolean(
    !appState.viewModeEnabled &&
      appState.openDialog?.name !== "elementLinkSelector" &&
      ((appState.activeTool.type !== "custom" &&
        (appState.editingTextElement ||
          (appState.activeTool.type !== "selection" &&
            appState.activeTool.type !== "lasso" &&
            appState.activeTool.type !== "eraser" &&
            appState.activeTool.type !== "hand" &&
            appState.activeTool.type !== "laser"))) ||
        hasSelectedNonDeletedElement(
          elements,
          appState.selectedElementIds,
          elementsMap,
        )),
  );
