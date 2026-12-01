import type { UIAppState } from "@excalidraw/excalidraw/types";

import { isBoundToContainer } from "./typeChecks";

import type { NonDeletedExcalidrawElement } from "./types";

const isElementInLockedFrame = (
  frameId: string,
  elements: readonly NonDeletedExcalidrawElement[],
): boolean => {
  for (let i = 0, len = elements.length; i < len; i++) {
    const candidate = elements[i];
    if (candidate.id === frameId) {
      return !candidate.isDeleted && candidate.locked;
    }
  }
  return false;
};

const isSelectedElementUnlocked = (
  element: NonDeletedExcalidrawElement,
  elements: readonly NonDeletedExcalidrawElement[],
): boolean => {
  if (element.locked) {
    return false;
  }
  if (element.frameId && isElementInLockedFrame(element.frameId, elements)) {
    return false;
  }
  if (isBoundToContainer(element)) {
    for (let i = 0, len = elements.length; i < len; i++) {
      const container = elements[i];
      if (container.id === element.containerId) {
        if (
          !container.isDeleted &&
          (container.locked ||
            (container.frameId &&
              isElementInLockedFrame(container.frameId, elements)))
        ) {
          return false;
        }
        break;
      }
    }
  }
  return true;
};

const hasSelectedNonDeletedElement = (
  elements: readonly NonDeletedExcalidrawElement[],
  selectedElementIds: UIAppState["selectedElementIds"],
): boolean => {
  let hasAnySelectedId = false;
  for (const id in selectedElementIds) {
    if (selectedElementIds[id]) {
      hasAnySelectedId = true;
      break;
    }
  }
  if (!hasAnySelectedId) {
    return false;
  }
  for (let i = 0, len = elements.length; i < len; i++) {
    const element = elements[i];
    if (
      selectedElementIds[element.id] &&
      !element.isDeleted &&
      isSelectedElementUnlocked(element, elements)
    ) {
      return true;
    }
  }
  return false;
};

export const showSelectedShapeActions = (
  appState: UIAppState,
  elements: readonly NonDeletedExcalidrawElement[],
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
        hasSelectedNonDeletedElement(elements, appState.selectedElementIds)),
  );
