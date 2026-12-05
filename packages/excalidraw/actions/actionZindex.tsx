import { KEYS, CODES, arrayToMap, isDarwin } from "@excalidraw/common";

import {
  CaptureUpdateAction,
  getNonDeletedElements,
  isFrameLikeElement,
  moveOneLeft,
  moveOneRight,
  moveAllLeft,
  moveAllRight,
} from "@excalidraw/element";

import type { ExcalidrawElement } from "@excalidraw/element/types";

import {
  BringForwardIcon,
  BringToFrontIcon,
  SendBackwardIcon,
  SendToBackIcon,
} from "../components/icons";
import { t } from "../i18n";
import { getSelectedElements } from "../scene";
import { getShortcutKey } from "../shortcut";

import {
  getLockedBoundContainerIdsForScene,
  isElementEffectivelyLocked,
} from "./actionDeleteSelected";
import { register } from "./register";

import type { AppClassProperties, AppState } from "../types";

const hasAnySelectedId = (
  selectedElementIds: AppState["selectedElementIds"],
) => {
  for (const id in selectedElementIds) {
    if (selectedElementIds[id]) {
      return true;
    }
  }
  return false;
};

const canReorderSelectedElements = (
  elements: readonly ExcalidrawElement[],
  appState: Pick<AppState, "viewModeEnabled" | "selectedElementIds">,
  app?: AppClassProperties,
) => {
  if (
    appState.viewModeEnabled ||
    !hasAnySelectedId(appState.selectedElementIds)
  ) {
    return false;
  }

  if (
    app &&
    (elements === app.scene.getElementsIncludingDeleted() ||
      elements === app.scene.getNonDeletedElements())
  ) {
    const elementsMap = app.scene.getNonDeletedElementsMap();
    const rawSelected = app.scene.getSelectedElements(appState);
    if (rawSelected.length === 0) {
      return false;
    }
    let hasSelectedFrame = false;
    for (let i = 0; i < rawSelected.length; i++) {
      if (isFrameLikeElement(rawSelected[i])) {
        hasSelectedFrame = true;
        break;
      }
    }
    if (!hasSelectedFrame) {
      const lockedBoundContainerIds = getLockedBoundContainerIdsForScene(
        app.scene,
      );
      for (let i = 0; i < rawSelected.length; i++) {
        const el = rawSelected[i];
        if (
          isElementEffectivelyLocked(el, elementsMap) ||
          lockedBoundContainerIds.has(el.id)
        ) {
          return false;
        }
      }
      return true;
    }
    const selectedElements = app.scene.getSelectedElements({
      selectedElementIds: appState.selectedElementIds,
      includeBoundTextElement: true,
      includeElementsInFrames: true,
    });
    return (
      selectedElements.length > 0 &&
      !selectedElements.some((el) =>
        isElementEffectivelyLocked(el, elementsMap),
      )
    );
  }

  const nonDeletedElements = getNonDeletedElements(elements);
  const elementsMap = arrayToMap(nonDeletedElements);
  const selectedElements = getSelectedElements(nonDeletedElements, appState, {
    includeBoundTextElement: true,
    includeElementsInFrames: true,
  });

  return (
    selectedElements.length > 0 &&
    !selectedElements.some((el) => isElementEffectivelyLocked(el, elementsMap))
  );
};

export const actionSendBackward = register({
  name: "sendBackward",
  label: "labels.sendBackward",
  keywords: ["move down", "zindex", "layer"],
  icon: SendBackwardIcon,
  trackEvent: { category: "element" },
  perform: (elements, appState, value, app) => {
    if (!canReorderSelectedElements(elements, appState, app)) {
      return false;
    }

    return {
      elements: moveOneLeft(elements, appState, app.scene),
      appState,
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  keyPriority: 40,
  keyTest: (event) =>
    event[KEYS.CTRL_OR_CMD] &&
    !event.shiftKey &&
    event.code === CODES.BRACKET_LEFT,
  PanelComponent: ({ elements, updateData, appState, app }) => (
    <button
      type="button"
      className="zIndexButton"
      onClick={() => updateData(null)}
      disabled={!canReorderSelectedElements(elements, appState, app)}
      title={`${t("labels.sendBackward")} — ${getShortcutKey("CtrlOrCmd+[")}`}
    >
      {SendBackwardIcon}
    </button>
  ),
});

export const actionBringForward = register({
  name: "bringForward",
  label: "labels.bringForward",
  keywords: ["move up", "zindex", "layer"],
  icon: BringForwardIcon,
  trackEvent: { category: "element" },
  perform: (elements, appState, value, app) => {
    if (!canReorderSelectedElements(elements, appState, app)) {
      return false;
    }

    return {
      elements: moveOneRight(elements, appState, app.scene),
      appState,
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  keyPriority: 40,
  keyTest: (event) =>
    event[KEYS.CTRL_OR_CMD] &&
    !event.shiftKey &&
    event.code === CODES.BRACKET_RIGHT,
  PanelComponent: ({ elements, updateData, appState, app }) => (
    <button
      type="button"
      className="zIndexButton"
      onClick={() => updateData(null)}
      disabled={!canReorderSelectedElements(elements, appState, app)}
      title={`${t("labels.bringForward")} — ${getShortcutKey("CtrlOrCmd+]")}`}
    >
      {BringForwardIcon}
    </button>
  ),
});

export const actionSendToBack = register({
  name: "sendToBack",
  label: "labels.sendToBack",
  keywords: ["move down", "zindex", "layer"],
  icon: SendToBackIcon,
  trackEvent: { category: "element" },
  perform: (elements, appState, _, app) => {
    if (!canReorderSelectedElements(elements, appState, app)) {
      return false;
    }

    return {
      elements: moveAllLeft(elements, appState, app.scene),
      appState,
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  keyTest: (event) =>
    isDarwin
      ? event[KEYS.CTRL_OR_CMD] &&
        event.altKey &&
        event.code === CODES.BRACKET_LEFT
      : event[KEYS.CTRL_OR_CMD] &&
        event.shiftKey &&
        event.code === CODES.BRACKET_LEFT,
  PanelComponent: ({ elements, updateData, appState, app }) => (
    <button
      type="button"
      className="zIndexButton"
      onClick={() => updateData(null)}
      disabled={!canReorderSelectedElements(elements, appState, app)}
      title={`${t("labels.sendToBack")} — ${
        isDarwin
          ? getShortcutKey("CtrlOrCmd+Alt+[")
          : getShortcutKey("CtrlOrCmd+Shift+[")
      }`}
    >
      {SendToBackIcon}
    </button>
  ),
});

export const actionBringToFront = register({
  name: "bringToFront",
  label: "labels.bringToFront",
  keywords: ["move up", "zindex", "layer"],
  icon: BringToFrontIcon,
  trackEvent: { category: "element" },

  perform: (elements, appState, _, app) => {
    if (!canReorderSelectedElements(elements, appState, app)) {
      return false;
    }

    return {
      elements: moveAllRight(elements, appState, app.scene),
      appState,
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  keyTest: (event) =>
    isDarwin
      ? event[KEYS.CTRL_OR_CMD] &&
        event.altKey &&
        event.code === CODES.BRACKET_RIGHT
      : event[KEYS.CTRL_OR_CMD] &&
        event.shiftKey &&
        event.code === CODES.BRACKET_RIGHT,
  PanelComponent: ({ elements, updateData, appState, app }) => (
    <button
      type="button"
      className="zIndexButton"
      onClick={(event) => updateData(null)}
      disabled={!canReorderSelectedElements(elements, appState, app)}
      title={`${t("labels.bringToFront")} — ${
        isDarwin
          ? getShortcutKey("CtrlOrCmd+Alt+]")
          : getShortcutKey("CtrlOrCmd+Shift+]")
      }`}
    >
      {BringToFrontIcon}
    </button>
  ),
});
