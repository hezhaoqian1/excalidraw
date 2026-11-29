import type { UIAppState } from "@excalidraw/excalidraw/types";

import type { NonDeletedExcalidrawElement } from "./types";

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
    if (selectedElementIds[element.id] && !element.isDeleted) {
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
