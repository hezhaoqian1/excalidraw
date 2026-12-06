import { KEYS, CODES, arrayToMap, isDarwin } from "@excalidraw/common";

import {
  CaptureUpdateAction,
  getBoundTextElementId,
  getNonDeletedElements,
  isBoundToContainer,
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

const isFrameChildOrBoundTextLocked = (
  child: ExcalidrawElement,
  elementsMap: ReadonlyMap<ExcalidrawElement["id"], ExcalidrawElement>,
): boolean => {
  if (isElementEffectivelyLocked(child, elementsMap)) {
    return true;
  }
  if (!child.boundElements?.length) {
    return false;
  }
  const boundTextId = getBoundTextElementId(child);
  if (!boundTextId) {
    return false;
  }
  const boundText = elementsMap.get(boundTextId);
  return Boolean(
    boundText &&
      !boundText.isDeleted &&
      isBoundToContainer(boundText) &&
      boundText.containerId === child.id &&
      isElementEffectivelyLocked(boundText, elementsMap),
  );
};

const canReorderSelectedElements = (
  elements: readonly ExcalidrawElement[],
  appState: Pick<AppState, "viewModeEnabled" | "selectedElementIds">,
  app?: AppClassProperties,
  onlyIfCacheWarm = false,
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
    const nonDeletedElements = app.scene.getNonDeletedElements();
    const elementsMap = app.scene.getNonDeletedElementsMap();
    const hasNoInPlaceDeleted =
      typeof app.scene.hasInPlaceIsDeleted !== "function" ||
      !app.scene.hasInPlaceIsDeleted();
    if (hasNoInPlaceDeleted && nonDeletedElements.length === elementsMap.size) {
      const selectedIds = appState.selectedElementIds;
      let hasLiveSelected = false;
      let hasMissingSelectedId = false;
      let selectedFrameIds: Set<ExcalidrawElement["id"]> | null = null;
      let lockedBoundContainerIds: ReadonlySet<ExcalidrawElement["id"]> | null =
        null;

      for (const id in selectedIds) {
        if (
          !Object.prototype.hasOwnProperty.call(selectedIds, id) ||
          !selectedIds[id]
        ) {
          continue;
        }
        const el = elementsMap.get(id);
        if (!el || el.isDeleted) {
          hasMissingSelectedId = true;
          continue;
        }
        hasLiveSelected = true;
        if (isElementEffectivelyLocked(el, elementsMap)) {
          return false;
        }
        if (lockedBoundContainerIds === null) {
          lockedBoundContainerIds = getLockedBoundContainerIdsForScene(
            app.scene,
          );
        }
        if (
          lockedBoundContainerIds.size > 0 &&
          lockedBoundContainerIds.has(el.id)
        ) {
          return false;
        }
        if (isFrameLikeElement(el)) {
          if (selectedFrameIds === null) {
            selectedFrameIds = new Set();
          }
          selectedFrameIds.add(el.id);
        }
      }

      if (hasMissingSelectedId) {
        const textElements =
          typeof app.scene.getNonDeletedTextElements === "function"
            ? app.scene.getNonDeletedTextElements()
            : nonDeletedElements;
        for (let i = 0; i < textElements.length; i++) {
          const textEl = textElements[i];
          if (
            !textEl.isDeleted &&
            elementsMap.get(textEl.id) === textEl &&
            isBoundToContainer(textEl) &&
            Object.prototype.hasOwnProperty.call(
              selectedIds,
              textEl.containerId,
            ) &&
            selectedIds[textEl.containerId]
          ) {
            hasLiveSelected = true;
            if (isElementEffectivelyLocked(textEl, elementsMap)) {
              return false;
            }
          }
        }
      }

      if (!hasLiveSelected) {
        return false;
      }

      if (selectedFrameIds !== null) {
        const childrenByFrameId =
          (!onlyIfCacheWarm ||
            (typeof app.scene.hasNonDeletedChildrenByFrameIdCache ===
              "function" &&
              app.scene.hasNonDeletedChildrenByFrameIdCache())) &&
          typeof app.scene.getNonDeletedChildrenByFrameId === "function"
            ? app.scene.getNonDeletedChildrenByFrameId()
            : null;
        if (childrenByFrameId !== null) {
          for (const frameId of selectedFrameIds) {
            const children = childrenByFrameId.get(frameId);
            if (!children) {
              continue;
            }
            for (let i = 0; i < children.length; i++) {
              const child = children[i];
              if (
                child.isDeleted ||
                child.frameId !== frameId ||
                elementsMap.get(child.id) !== child
              ) {
                continue;
              }
              if (isFrameChildOrBoundTextLocked(child, elementsMap)) {
                return false;
              }
            }
          }
        } else {
          for (let i = 0; i < nonDeletedElements.length; i++) {
            const child = nonDeletedElements[i];
            if (
              child.isDeleted ||
              !child.frameId ||
              !selectedFrameIds.has(child.frameId)
            ) {
              continue;
            }
            if (isFrameChildOrBoundTextLocked(child, elementsMap)) {
              return false;
            }
          }
        }
      }

      return true;
    }

    const canUseSceneSelected =
      hasNoInPlaceDeleted &&
      (!onlyIfCacheWarm ||
        (typeof app.scene.hasElementIndexCache === "function" &&
          app.scene.hasElementIndexCache()));
    const selectedElements = canUseSceneSelected
      ? app.scene.getSelectedElements({
          selectedElementIds: appState.selectedElementIds,
          includeBoundTextElement: true,
          includeElementsInFrames: true,
        })
      : getSelectedElements(nonDeletedElements, appState, {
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
    if (!canReorderSelectedElements(elements, appState, app, true)) {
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
    if (!canReorderSelectedElements(elements, appState, app, true)) {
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
    if (!canReorderSelectedElements(elements, appState, app, true)) {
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
    if (!canReorderSelectedElements(elements, appState, app, true)) {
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
