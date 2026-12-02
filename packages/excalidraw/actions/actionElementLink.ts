import { arrayToMap } from "@excalidraw/common";
import {
  canCreateLinkFromElements,
  defaultGetElementLinkFromSelection,
  getLinkIdAndTypeFromSelection,
} from "@excalidraw/element";

import { CaptureUpdateAction } from "@excalidraw/element";

import { copyTextToSystemClipboard } from "../clipboard";
import { copyIcon, elementLinkIcon } from "../components/icons";
import { t } from "../i18n";
import { getSelectedElements } from "../scene";

import { isElementEffectivelyLocked } from "./actionDeleteSelected";
import { register } from "./register";

export const actionCopyElementLink = register({
  name: "copyElementLink",
  label: "labels.copyElementLink",
  icon: copyIcon,
  trackEvent: { category: "element" },
  perform: async (elements, appState, _, app) => {
    const isSceneElements =
      Boolean(app) && elements === app.scene.getElementsIncludingDeleted();
    const selectedElements = isSceneElements
      ? app.scene.getSelectedElements(appState)
      : getSelectedElements(elements, appState);

    try {
      if (window.location) {
        const idAndType = getLinkIdAndTypeFromSelection(
          selectedElements,
          appState,
        );

        if (idAndType) {
          await copyTextToSystemClipboard(
            app.props.generateLinkForSelection
              ? app.props.generateLinkForSelection(idAndType.id, idAndType.type)
              : defaultGetElementLinkFromSelection(
                  idAndType.id,
                  idAndType.type,
                ),
          );

          return {
            appState: {
              toast: {
                message: t("toast.elementLinkCopied"),
                closable: true,
              },
            },
            captureUpdate: CaptureUpdateAction.EVENTUALLY,
          };
        }
        return {
          appState,
          elements,
          app,
          captureUpdate: CaptureUpdateAction.EVENTUALLY,
        };
      }
    } catch (error: any) {
      console.error(error);
    }

    return {
      appState,
      elements,
      app,
      captureUpdate: CaptureUpdateAction.EVENTUALLY,
    };
  },
  predicate: (elements, appState, _, app) => {
    const isSceneElements =
      Boolean(app) && elements === app.scene.getElementsIncludingDeleted();
    const selectedElements = isSceneElements
      ? app.scene.getSelectedElements(appState)
      : getSelectedElements(elements, appState);
    return canCreateLinkFromElements(selectedElements);
  },
});

export const actionLinkToElement = register({
  name: "linkToElement",
  label: "labels.linkToElement",
  icon: elementLinkIcon,
  perform: (elements, appState, _, app) => {
    if (appState.viewModeEnabled) {
      return false;
    }
    const isSceneElements =
      Boolean(app) && elements === app.scene.getElementsIncludingDeleted();
    const elementsMap = isSceneElements
      ? app.scene.getNonDeletedElementsMap()
      : arrayToMap(elements);
    const selectedElements = isSceneElements
      ? app.scene.getSelectedElements(appState)
      : getSelectedElements(elements, appState);

    if (
      selectedElements.length !== 1 ||
      isElementEffectivelyLocked(selectedElements[0], elementsMap) ||
      !canCreateLinkFromElements(selectedElements)
    ) {
      return false;
    }

    return {
      appState: {
        ...appState,
        openDialog: {
          name: "elementLinkSelector",
          sourceElementId: selectedElements[0].id,
        },
      },
      captureUpdate: CaptureUpdateAction.EVENTUALLY,
    };
  },
  predicate: (elements, appState, appProps, app) => {
    if (appState.viewModeEnabled) {
      return false;
    }
    const isSceneElements =
      Boolean(app) && elements === app.scene.getElementsIncludingDeleted();
    const elementsMap = isSceneElements
      ? app.scene.getNonDeletedElementsMap()
      : arrayToMap(elements);
    const selectedElements = isSceneElements
      ? app.scene.getSelectedElements(appState)
      : getSelectedElements(elements, appState);

    return (
      appState.openDialog?.name !== "elementLinkSelector" &&
      selectedElements.length === 1 &&
      !isElementEffectivelyLocked(selectedElements[0], elementsMap) &&
      canCreateLinkFromElements(selectedElements)
    );
  },
  trackEvent: false,
});
