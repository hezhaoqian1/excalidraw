import {
  CaptureUpdateAction,
  getBoundTextElementId,
  getSelectedElements,
  getTextFromElements,
  isBoundToContainer,
  isFrameLikeElement,
  isTextElement,
} from "@excalidraw/element";

import { CODES, KEYS, isFirefox } from "@excalidraw/common";

import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { Scene } from "@excalidraw/element";

import {
  copyTextToSystemClipboard,
  copyToClipboard,
  createPasteEvent,
  probablySupportsClipboardBlob,
  probablySupportsClipboardWriteText,
  readSystemClipboard,
} from "../clipboard";
import { DuplicateIcon, cutIcon, pngIcon, svgIcon } from "../components/icons";
import { exportCanvas, prepareElementsForExport } from "../data/index";
import { t } from "../i18n";

import {
  actionDeleteSelected,
  getLockedBoundContainerIdsForScene,
  isElementEffectivelyLocked,
} from "./actionDeleteSelected";
import { register } from "./register";

import type { AppClassProperties, AppState } from "../types";

const hasAnySelectedId = (
  selectedElementIds: AppState["selectedElementIds"],
): boolean => {
  for (const id in selectedElementIds) {
    if (
      Object.prototype.hasOwnProperty.call(selectedElementIds, id) &&
      selectedElementIds[id]
    ) {
      return true;
    }
  }
  return false;
};

const isFrameChildOrBoundTextLockedForCut = (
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

/**
 * Cold-safe O(K) check equivalent to:
 * `selectedElements.length > 0 && !selectedElements.some(el => isElementEffectivelyLocked(el, elementsMap))`
 * for `includeBoundTextElement: true, includeElementsInFrames: true` without
 * building throwaway 10k Scene caches right before `actionDeleteSelected`.
 */
const canCutSelectedElements = (
  appState: Pick<AppState, "selectedElementIds">,
  app: AppClassProperties,
): boolean => {
  const selectedIds = appState.selectedElementIds;
  if (!hasAnySelectedId(selectedIds)) {
    return false;
  }
  const nonDeletedElements = app.scene.getNonDeletedElements();
  const elementsMap = app.scene.getNonDeletedElementsMap();
  const hasNoInPlaceDeleted =
    typeof app.scene.hasInPlaceIsDeleted !== "function" ||
    !app.scene.hasInPlaceIsDeleted();

  if (hasNoInPlaceDeleted && nonDeletedElements.length === elementsMap.size) {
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
        lockedBoundContainerIds = getLockedBoundContainerIdsForScene(app.scene);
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
        typeof app.scene.hasNonDeletedChildrenByFrameIdCache === "function" &&
        app.scene.hasNonDeletedChildrenByFrameIdCache() &&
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
            if (isFrameChildOrBoundTextLockedForCut(child, elementsMap)) {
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
          if (isFrameChildOrBoundTextLockedForCut(child, elementsMap)) {
            return false;
          }
        }
      }
    }

    return true;
  }

  const selectedElements = getSelectedElements(nonDeletedElements, appState, {
    includeBoundTextElement: true,
    includeElementsInFrames: true,
  });
  return (
    selectedElements.length > 0 &&
    !selectedElements.some((el) => isElementEffectivelyLocked(el, elementsMap))
  );
};

/**
 * Cold-safe O(1)/O(T) check equivalent to:
 * `scene.getSelectedElements({ selectedElementIds, includeBoundTextElement: true, includeElementsInFrames: true }).length > 0`
 */
export const hasAnySelectedForExportToast = (
  appState: Pick<AppState, "selectedElementIds">,
  scene: Scene,
): boolean => {
  const selectedIds = appState.selectedElementIds;
  if (!hasAnySelectedId(selectedIds)) {
    return false;
  }
  const nonDeletedElements = scene.getNonDeletedElements();
  const elementsMap = scene.getNonDeletedElementsMap();
  const hasNoInPlaceDeleted =
    typeof scene.hasInPlaceIsDeleted !== "function" ||
    !scene.hasInPlaceIsDeleted();

  if (hasNoInPlaceDeleted && nonDeletedElements.length === elementsMap.size) {
    for (const id in selectedIds) {
      if (
        Object.prototype.hasOwnProperty.call(selectedIds, id) &&
        selectedIds[id]
      ) {
        const el = elementsMap.get(id);
        if (el && !el.isDeleted) {
          return true;
        }
      }
    }
    const textElements =
      typeof scene.getNonDeletedTextElements === "function"
        ? scene.getNonDeletedTextElements()
        : nonDeletedElements;
    for (let i = 0; i < textElements.length; i++) {
      const textEl = textElements[i];
      if (
        !textEl.isDeleted &&
        elementsMap.get(textEl.id) === textEl &&
        isBoundToContainer(textEl) &&
        Object.prototype.hasOwnProperty.call(selectedIds, textEl.containerId) &&
        selectedIds[textEl.containerId]
      ) {
        return true;
      }
    }
    return false;
  }

  return (
    getSelectedElements(nonDeletedElements, appState, {
      includeBoundTextElement: true,
    }).length > 0
  );
};

/**
 * Cold-safe O(K)/O(T) check equivalent to:
 * `scene.getSelectedElements({ selectedElementIds, includeBoundTextElement: true }).some(isTextElement)`
 */
export const hasSelectedTextForCopyText = (
  appState: Pick<AppState, "selectedElementIds">,
  scene: Scene,
): boolean => {
  const selectedIds = appState.selectedElementIds;
  if (!hasAnySelectedId(selectedIds)) {
    return false;
  }
  const nonDeletedElements = scene.getNonDeletedElements();
  const elementsMap = scene.getNonDeletedElementsMap();
  const hasNoInPlaceDeleted =
    typeof scene.hasInPlaceIsDeleted !== "function" ||
    !scene.hasInPlaceIsDeleted();

  if (hasNoInPlaceDeleted && nonDeletedElements.length === elementsMap.size) {
    for (const id in selectedIds) {
      if (
        !Object.prototype.hasOwnProperty.call(selectedIds, id) ||
        !selectedIds[id]
      ) {
        continue;
      }
      const el = elementsMap.get(id);
      if (!el || el.isDeleted) {
        continue;
      }
      if (isTextElement(el)) {
        return true;
      }
      if (el.boundElements?.length) {
        const boundTextId = getBoundTextElementId(el);
        if (boundTextId) {
          const boundText = elementsMap.get(boundTextId);
          if (
            boundText &&
            !boundText.isDeleted &&
            isBoundToContainer(boundText) &&
            boundText.containerId === el.id
          ) {
            return true;
          }
        }
      }
    }

    const textElements =
      typeof scene.getNonDeletedTextElements === "function"
        ? scene.getNonDeletedTextElements()
        : nonDeletedElements;
    for (let i = 0; i < textElements.length; i++) {
      const textEl = textElements[i];
      if (
        !textEl.isDeleted &&
        elementsMap.get(textEl.id) === textEl &&
        isBoundToContainer(textEl) &&
        Object.prototype.hasOwnProperty.call(selectedIds, textEl.containerId) &&
        selectedIds[textEl.containerId]
      ) {
        return true;
      }
    }
    return false;
  }

  return getSelectedElements(nonDeletedElements, appState, {
    includeBoundTextElement: true,
  }).some(isTextElement);
};

export const actionCopy = register<ClipboardEvent | null>({
  name: "copy",
  label: "labels.copy",
  icon: DuplicateIcon,
  trackEvent: { category: "element" },
  perform: async (elements, appState, event, app) => {
    const elementsToCopy = app.scene.getSelectedElements({
      selectedElementIds: appState.selectedElementIds,
      includeBoundTextElement: true,
      includeElementsInFrames: true,
    });

    try {
      await copyToClipboard(elementsToCopy, app.files, event);
    } catch (error: any) {
      return {
        captureUpdate: CaptureUpdateAction.EVENTUALLY,
        appState: {
          ...appState,
          errorMessage: error.message,
        },
      };
    }

    return {
      captureUpdate: CaptureUpdateAction.EVENTUALLY,
    };
  },
  // don't supply a shortcut since we handle this conditionally via onCopy event
  keyTest: undefined,
});

export const actionPaste = register({
  name: "paste",
  label: "labels.paste",
  trackEvent: { category: "element" },
  perform: async (elements, appState, data, app) => {
    if (appState.viewModeEnabled || !app.isInteractionEnabled()) {
      return false;
    }
    let types;
    try {
      types = await readSystemClipboard();
    } catch (error: any) {
      if (app.state.viewModeEnabled || !app.isInteractionEnabled()) {
        return false;
      }

      if (error.name === "AbortError" || error.name === "NotAllowedError") {
        // user probably aborted the action. Though not 100% sure, it's best
        // to not annoy them with an error message.
        return false;
      }

      console.error(`actionPaste ${error.name}: ${error.message}`);

      if (isFirefox) {
        return {
          captureUpdate: CaptureUpdateAction.EVENTUALLY,
          appState: {
            ...appState,
            errorMessage: t("hints.firefox_clipboard_write"),
          },
        };
      }

      return {
        captureUpdate: CaptureUpdateAction.EVENTUALLY,
        appState: {
          ...appState,
          errorMessage: t("errors.asyncPasteFailedOnRead"),
        },
      };
    }

    if (app.state.viewModeEnabled || !app.isInteractionEnabled()) {
      return false;
    }

    try {
      app.clipboard.pasteFromClipboard(createPasteEvent({ types }));
    } catch (error: any) {
      if (app.state.viewModeEnabled || !app.isInteractionEnabled()) {
        return false;
      }
      console.error(error);
      return {
        captureUpdate: CaptureUpdateAction.EVENTUALLY,
        appState: {
          ...appState,
          errorMessage: t("errors.asyncPasteFailedOnParse"),
        },
      };
    }

    return {
      captureUpdate: CaptureUpdateAction.EVENTUALLY,
    };
  },
  // don't supply a shortcut since we handle this conditionally via onCopy event
  keyTest: undefined,
});

export const actionCut = register<ClipboardEvent | null>({
  name: "cut",
  label: "labels.cut",
  icon: cutIcon,
  trackEvent: { category: "element" },
  perform: (elements, appState, event, app) => {
    if (appState.viewModeEnabled || !canCutSelectedElements(appState, app)) {
      return false;
    }

    actionCopy.perform(elements, appState, event, app);
    // the cut frame's children are on the clipboard with it, so go with it
    return actionDeleteSelected.perform(
      elements,
      appState,
      { withFrameChildren: true },
      app,
    );
  },
  keyTest: (event) => event[KEYS.CTRL_OR_CMD] && event.key === KEYS.X,
});

export const actionCopyAsSvg = register({
  name: "copyAsSvg",
  label: "labels.copyAsSvg",
  icon: svgIcon,
  trackEvent: { category: "element" },
  perform: async (elements, appState, _data, app) => {
    if (!app.canvas) {
      return {
        captureUpdate: CaptureUpdateAction.EVENTUALLY,
      };
    }

    const { exportedElements, exportingFrame } = prepareElementsForExport(
      elements,
      appState,
      true,
    );

    try {
      await exportCanvas(
        "clipboard-svg",
        exportedElements,
        appState,
        app.files,
        {
          exportingFrame,
          name: app.getName(),
          renderEnvironment: app.renderEnvironment,
        },
      );

      const hasSelection = hasAnySelectedForExportToast(appState, app.scene);

      return {
        appState: {
          toast: {
            message: t("toast.copyToClipboardAsSvg", {
              exportSelection: hasSelection
                ? t("toast.selection")
                : t("toast.canvas"),
              exportColorScheme: appState.exportWithDarkMode
                ? t("buttons.darkMode")
                : t("buttons.lightMode"),
            }),
          },
        },
        captureUpdate: CaptureUpdateAction.EVENTUALLY,
      };
    } catch (error: any) {
      console.error(error);
      return {
        appState: {
          errorMessage: error.message,
        },
        captureUpdate: CaptureUpdateAction.EVENTUALLY,
      };
    }
  },
  predicate: (elements) => {
    return probablySupportsClipboardWriteText && elements.length > 0;
  },
  keywords: ["svg", "clipboard", "copy"],
});

export const actionCopyAsPng = register({
  name: "copyAsPng",
  label: "labels.copyAsPng",
  icon: pngIcon,
  trackEvent: { category: "element" },
  perform: async (elements, appState, _data, app) => {
    if (!app.canvas) {
      return {
        captureUpdate: CaptureUpdateAction.EVENTUALLY,
      };
    }
    const hasSelection = hasAnySelectedForExportToast(appState, app.scene);

    const { exportedElements, exportingFrame } = prepareElementsForExport(
      elements,
      appState,
      true,
    );
    try {
      await exportCanvas("clipboard", exportedElements, appState, app.files, {
        exportingFrame,
        name: app.getName(),
        renderEnvironment: app.renderEnvironment,
      });
      return {
        appState: {
          ...appState,
          toast: {
            message: t("toast.copyToClipboardAsPng", {
              exportSelection: hasSelection
                ? t("toast.selection")
                : t("toast.canvas"),
              exportColorScheme: appState.exportWithDarkMode
                ? t("buttons.darkMode")
                : t("buttons.lightMode"),
            }),
          },
        },
        captureUpdate: CaptureUpdateAction.EVENTUALLY,
      };
    } catch (error: any) {
      console.error(error);
      return {
        appState: {
          ...appState,
          errorMessage: error.message,
        },
        captureUpdate: CaptureUpdateAction.EVENTUALLY,
      };
    }
  },
  predicate: (elements) => {
    return probablySupportsClipboardBlob && elements.length > 0;
  },
  keyTest: (event) => event.code === CODES.C && event.altKey && event.shiftKey,
  keywords: ["png", "clipboard", "copy"],
});

export const copyText = register({
  name: "copyText",
  label: "labels.copyText",
  trackEvent: { category: "element" },
  perform: (elements, appState, _, app) => {
    const selectedElements = app.scene.getSelectedElements({
      selectedElementIds: appState.selectedElementIds,
      includeBoundTextElement: true,
    });

    try {
      copyTextToSystemClipboard(getTextFromElements(selectedElements));
    } catch (e) {
      throw new Error(t("errors.copyToSystemClipboardFailed"));
    }
    return {
      captureUpdate: CaptureUpdateAction.EVENTUALLY,
    };
  },
  predicate: (elements, appState, _, app) => {
    return (
      probablySupportsClipboardWriteText &&
      hasSelectedTextForCopyText(appState, app.scene)
    );
  },
  keywords: ["text", "clipboard", "copy"],
});
