import {
  getElementsInGroup,
  isSomeElementSelected,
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
  selectedElementIds: AppState["selectedElementIds"],
): GroupId | null => {
  if (!appState.editingGroupId) {
    return null;
  }

  const nonDeletedElements = app.scene.getNonDeletedElements();
  const selectedElements = app.scene.getSelectedElements({
    selectedElementIds,
    elements: nonDeletedElements,
  });
  const candidateElements = selectedElements.length
    ? selectedElements
    : getElementsInGroup(nonDeletedElements, appState.editingGroupId);

  for (const element of candidateElements) {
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
      const hasSelectedElementIds = Object.keys(
        appState.selectedElementIds,
      ).some((id) => appState.selectedElementIds[id]);
      const selectedElementIds = hasSelectedElementIds
        ? appState.selectedElementIds
        : getElementsInGroup(
            nonDeletedElements,
            appState.editingGroupId,
          ).reduce((acc, element) => {
            acc[element.id] = true;
            return acc;
          }, {} as Record<string, true>);
      const targetElements: NonDeletedExcalidrawElement[] = [];
      for (const id of Object.keys(selectedElementIds)) {
        if (!selectedElementIds[id]) {
          continue;
        }
        const element = nonDeletedElementsMap.get(id);
        if (element) {
          targetElements.push(element);
        }
      }
      const parentEditingGroupId = getParentEditingGroupId(
        appState,
        app,
        selectedElementIds,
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
  keyTest: (event, appState, _, app) => {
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
        isSomeElementSelected(app.scene.getNonDeletedElements(), appState))
    );
  },
});
