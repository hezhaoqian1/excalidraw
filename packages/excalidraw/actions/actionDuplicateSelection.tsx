import {
  DEFAULT_GRID_SIZE,
  KEYS,
  MOBILE_ACTION_BUTTON_BG,
  arrayToMap,
} from "@excalidraw/common";

import { getNonDeletedElements } from "@excalidraw/element";

import { LinearElementEditor } from "@excalidraw/element";

import { getSelectedElements } from "@excalidraw/element";

import { syncMovedIndices } from "@excalidraw/element";

import { duplicateElements } from "@excalidraw/element";

import { CaptureUpdateAction } from "@excalidraw/element";

import type { NonDeletedExcalidrawElement } from "@excalidraw/element/types";

import { IconButton } from "../components/IconButton";
import { DuplicateIcon } from "../components/icons";

import { t } from "../i18n";
import { isSomeElementSelected } from "../scene";
import { getShortcutKey } from "../shortcut";

import { useStylesPanelMode } from "../components/App";

import { getSelectionStateForElements } from "../components/App.selection";

import { isElementOrBoundTextLocked } from "./actionDeleteSelected";
import { register } from "./register";

export const actionDuplicateSelection = register({
  name: "duplicateSelection",
  label: "labels.duplicateSelection",
  icon: DuplicateIcon,
  trackEvent: { category: "element" },
  perform: (elements, appState, formData, app) => {
    if (appState.viewModeEnabled || appState.selectedElementsAreBeingDragged) {
      return false;
    }

    // duplicate selected point(s) if editing a line
    if (appState.selectedLinearElement?.isEditing) {
      const elementsMap = app.scene.getNonDeletedElementsMap();
      const linearElement = LinearElementEditor.getElement(
        appState.selectedLinearElement.elementId,
        elementsMap,
      );
      if (
        !linearElement ||
        isElementOrBoundTextLocked(linearElement, elementsMap)
      ) {
        return false;
      }
      // TODO: Invariants should be checked here instead of duplicateSelectedPoints()
      try {
        const newAppState = LinearElementEditor.duplicateSelectedPoints(
          appState,
          app.scene,
          app.renderEnvironment,
        );
        if (newAppState === appState) {
          return false;
        }

        return {
          elements,
          appState: newAppState,
          captureUpdate: CaptureUpdateAction.IMMEDIATELY,
        };
      } catch {
        return false;
      }
    }

    const isLiveIncludingDeleted =
      elements === app.scene.getElementsIncludingDeleted();
    const isLiveNonDeleted =
      !isLiveIncludingDeleted && elements === app.scene.getNonDeletedElements();
    const isLiveSceneElements = isLiveIncludingDeleted || isLiveNonDeleted;
    const selectedToDuplicate = isLiveSceneElements
      ? app.scene.getSelectedElements({
          selectedElementIds: appState.selectedElementIds,
          includeBoundTextElement: true,
          includeElementsInFrames: true,
        })
      : getSelectedElements(elements, appState, {
          includeBoundTextElement: true,
          includeElementsInFrames: true,
        });

    const duplication = duplicateElements({
      type: "in-place",
      elements,
      elementsMap: isLiveIncludingDeleted
        ? app.scene.getElementsMapIncludingDeleted()
        : isLiveNonDeleted
        ? app.scene.getNonDeletedElementsMap()
        : undefined,
      idsOfElementsToDuplicate: arrayToMap(selectedToDuplicate),
      appState,
      randomizeSeed: true,
      overrides: ({ origElement, origIdToDuplicateId }) => {
        const duplicateFrameId =
          origElement.frameId && origIdToDuplicateId.get(origElement.frameId);
        return {
          x: origElement.x + DEFAULT_GRID_SIZE / 2,
          y: origElement.y + DEFAULT_GRID_SIZE / 2,
          frameId: duplicateFrameId ?? origElement.frameId,
        };
      },
    });

    let { duplicatedElements, elementsWithDuplicates } = duplication;

    if (app.props.onDuplicate) {
      ({ elements: elementsWithDuplicates, duplicatedElements } =
        app.duplicate.runOnDuplicate(
          duplication,
          elementsWithDuplicates,
          elements,
        ));

      // host vetoed the duplication
      if (!duplicatedElements.length) {
        return false;
      }
    }

    app.duplicate.advanceListMarkers(duplicatedElements);

    const hasNoDeletedSource =
      !app.props.onDuplicate &&
      isLiveSceneElements &&
      elements.length === app.scene.getNonDeletedElements().length;
    const nonDeletedWithDuplicates = hasNoDeletedSource
      ? (elementsWithDuplicates as readonly NonDeletedExcalidrawElement[])
      : getNonDeletedElements(elementsWithDuplicates);

    const movedDuplicatesMap = app.props.onDuplicate
      ? arrayToMap(duplicatedElements)
      : duplication.duplicateElementsMap;

    let canReuseDuplicateMapForSelection = !app.props.onDuplicate;
    if (canReuseDuplicateMapForSelection) {
      for (let i = 0; i < duplicatedElements.length; i++) {
        if (duplicatedElements[i].groupIds.length > 0) {
          canReuseDuplicateMapForSelection = false;
          break;
        }
      }
    }

    return {
      elements: syncMovedIndices(elementsWithDuplicates, movedDuplicatesMap),
      appState: {
        ...appState,
        ...getSelectionStateForElements(
          duplicatedElements,
          nonDeletedWithDuplicates,
          appState,
          undefined,
          canReuseDuplicateMapForSelection
            ? duplication.duplicateElementsMap
            : undefined,
        ),
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  keyTest: (event) => event[KEYS.CTRL_OR_CMD] && event.key === KEYS.D,
  PanelComponent: ({ elements, appState, updateData, app }) => {
    const isMobile = useStylesPanelMode() === "mobile";
    const isDisabled =
      elements === app.scene.getElementsIncludingDeleted() ||
      elements === app.scene.getNonDeletedElements()
        ? app.scene.getSelectedElements(appState).length === 0
        : !isSomeElementSelected(getNonDeletedElements(elements), appState);

    return (
      <IconButton
        type="button"
        icon={DuplicateIcon}
        title={`${t("labels.duplicateSelection")} — ${getShortcutKey(
          "CtrlOrCmd+D",
        )}`}
        aria-label={t("labels.duplicateSelection")}
        onClick={() => updateData(null)}
        disabled={isDisabled}
        style={{
          ...(isMobile && appState.openPopup !== "compactOtherProperties"
            ? MOBILE_ACTION_BUTTON_BG
            : {}),
        }}
      />
    );
  },
});
