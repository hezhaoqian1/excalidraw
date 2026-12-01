import { isImageElement } from "@excalidraw/element";

import { CaptureUpdateAction } from "@excalidraw/element";

import type { ExcalidrawImageElement } from "@excalidraw/element/types";

import { IconButton } from "../components/IconButton";
import { cropIcon } from "../components/icons";
import { t } from "../i18n";

import { isElementEffectivelyLocked } from "./actionDeleteSelected";
import { register } from "./register";

export const actionToggleCropEditor = register({
  name: "cropEditor",
  label: "helpDialog.cropStart",
  icon: cropIcon,
  // Keep `viewMode: true` to preserve serialized action metadata in upstream
  // contextmenu snapshots; `actionToggleCropEditor` has no `keyTest`, and
  // `predicate`, `perform`, and `PanelComponent` all reject `viewModeEnabled`.
  viewMode: true,
  trackEvent: { category: "menu" },
  keywords: ["image", "crop"],
  perform(elements, appState, _, app) {
    if (appState.viewModeEnabled || appState.croppingElementId) {
      return false;
    }

    const elementsMap = app.scene.getNonDeletedElementsMap();
    const selectedElements = app.scene.getSelectedElements(appState);
    if (
      selectedElements.length !== 1 ||
      !isImageElement(selectedElements[0]) ||
      isElementEffectivelyLocked(selectedElements[0], elementsMap)
    ) {
      return false;
    }

    const selectedElement = selectedElements[0] as ExcalidrawImageElement;

    return {
      appState: {
        ...appState,
        isCropping: false,
        croppingElementId: selectedElement.id,
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  predicate: (elements, appState, _, app) => {
    if (appState.viewModeEnabled) {
      return false;
    }
    const elementsMap = app.scene.getNonDeletedElementsMap();
    const selectedElements = app.scene.getSelectedElements(appState);
    if (
      !appState.croppingElementId &&
      selectedElements.length === 1 &&
      isImageElement(selectedElements[0]) &&
      !isElementEffectivelyLocked(selectedElements[0], elementsMap)
    ) {
      return true;
    }
    return false;
  },
  PanelComponent: ({ appState, updateData, app }) => {
    if (appState.viewModeEnabled) {
      return null;
    }
    const elementsMap = app.scene.getNonDeletedElementsMap();
    const selectedElements = app.scene.getSelectedElements(appState);
    if (
      selectedElements.length !== 1 ||
      !isImageElement(selectedElements[0]) ||
      isElementEffectivelyLocked(selectedElements[0], elementsMap)
    ) {
      return null;
    }
    const label = t("helpDialog.cropStart");

    return (
      <IconButton
        type="button"
        icon={cropIcon}
        title={label}
        aria-label={label}
        onClick={() => updateData(null)}
      />
    );
  },
});
