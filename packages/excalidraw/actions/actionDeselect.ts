import {
  getElementsInGroup,
  makeNextSelectedElementIds,
} from "@excalidraw/element";
import { CaptureUpdateAction } from "@excalidraw/element";
import { KEYS, isWritableElement, updateActiveTool } from "@excalidraw/common";

import type {
  GroupId,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";

import { TOGGLE_TOOLS } from "../components/Tools";

import { getSelectionStateForElements } from "../components/App.selection";

import { register } from "./register";

import type { AppClassProperties, AppState } from "../types";

const getNextActiveTool = (
  appState: Readonly<AppState>,
  app: AppClassProperties,
) => {
  if (TOGGLE_TOOLS.includes(appState.activeTool.type)) {
    return updateActiveTool(appState, {
      ...(appState.activeTool.lastActiveTool || {
        type: app.state.preferredSelectionTool.type,
      }),
      lastActiveTool: null,
    });
  }

  return updateActiveTool(appState, {
    type: app.state.preferredSelectionTool.type,
  });
};

const getParentEditingGroupId = (
  appState: Readonly<AppState>,
  app: AppClassProperties,
  candidateElements: readonly NonDeletedExcalidrawElement[],
): GroupId | null => {
  if (!appState.editingGroupId) {
    return null;
  }

  const elementsToCheck = candidateElements.length
    ? candidateElements
    : getElementsInGroup(
        app.scene.getNonDeletedElements(),
        appState.editingGroupId,
      );

  for (const element of elementsToCheck) {
    const editingGroupIndex = element.groupIds.indexOf(appState.editingGroupId);
    if (editingGroupIndex !== -1 && element.groupIds[editingGroupIndex + 1]) {
      return element.groupIds[editingGroupIndex + 1] as GroupId;
    }
  }

  return null;
};

export const actionDeselect = register({
  name: "deselect",
  label: "",
  trackEvent: false,
  perform: (_elements, appState, _, app) => {
    const activeTool = getNextActiveTool(appState, app);
    app.cursor.applyForTool(activeTool);

    if (appState.editingGroupId) {
      const nonDeletedElements = app.scene.getNonDeletedElements();
      const nonDeletedElementsMap = app.scene.getNonDeletedElementsMap();
      const targetElements: NonDeletedExcalidrawElement[] = [];
      for (const id in appState.selectedElementIds) {
        if (
          Object.prototype.hasOwnProperty.call(
            appState.selectedElementIds,
            id,
          ) &&
          appState.selectedElementIds[id]
        ) {
          const element = nonDeletedElementsMap.get(id);
          if (element) {
            targetElements.push(element);
          }
        }
      }
      if (targetElements.length === 0) {
        const groupElements = getElementsInGroup(
          nonDeletedElements,
          appState.editingGroupId,
        );
        for (let i = 0; i < groupElements.length; i++) {
          const element = nonDeletedElementsMap.get(groupElements[i].id);
          if (element) {
            targetElements.push(element);
          }
        }
      }
      const parentEditingGroupId = getParentEditingGroupId(
        appState,
        app,
        targetElements,
      );

      return {
        appState: {
          ...appState,
          ...getSelectionStateForElements(targetElements, nonDeletedElements, {
            ...appState,
            editingGroupId: parentEditingGroupId,
          }),
          activeEmbeddable: null,
          activeTool,
          selectionElement: null,
          showHyperlinkPopup: false,
          suggestedBinding: null,
          frameToHighlight: null,
        },
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      };
    }

    return {
      appState: {
        ...appState,
        activeEmbeddable: null,
        activeTool,
        editingGroupId: null,
        selectedElementIds: makeNextSelectedElementIds({}, appState),
        selectedGroupIds: {},
        selectedLinearElement: null,
        selectionElement: null,
        showHyperlinkPopup: false,
        suggestedBinding: null,
        frameToHighlight: null,
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  keyTest: (event, appState, elements, app) => {
    if (event.key !== KEYS.ESCAPE) {
      return false;
    }

    if (isWritableElement(event.target)) {
      return false;
    }

    return (
      !appState.newElement &&
      !appState.selectionElement &&
      !appState.selectedElementsAreBeingDragged &&
      !appState.resizingElement &&
      !appState.isResizing &&
      !appState.isRotating &&
      !appState.isCropping &&
      !appState.editingTextElement &&
      !appState.editingFrame &&
      appState.multiElement === null &&
      !appState.selectedLinearElement?.isEditing &&
      !appState.selectedLinearElement?.isDragging &&
      !appState.selectedLinearElement?.draggedFocusPointBinding &&
      !app.lassoTrail?.hasCurrentTrail &&
      !app.eraserTrail?.hasCurrentTrail &&
      !app.isScrubbingStatsInput?.() &&
      !app.flowchart?.isCreatingChart &&
      !app.drawShape?.hasPendingGesture?.() &&
      (appState.activeEmbeddable !== null ||
        appState.activeTool.type !== app.state.preferredSelectionTool.type ||
        !!appState.editingGroupId ||
        !!appState.selectedLinearElement ||
        (Boolean(app.scene) &&
        (elements === app.scene.getElementsIncludingDeleted() ||
          elements === app.scene.getNonDeletedElements())
          ? app.scene.getSelectedElements(appState).length > 0
          : elements.some(
              (el) =>
                !el.isDeleted &&
                Object.prototype.hasOwnProperty.call(
                  appState.selectedElementIds,
                  el.id,
                ) &&
                Boolean(appState.selectedElementIds[el.id]),
            )))
    );
  },
});
