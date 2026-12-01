import { CaptureUpdateAction } from "@excalidraw/element";

import {
  getConversionTypeFromElements,
  convertElementTypePopupAtom,
} from "../components/ConvertElementTypePopup";
import { editorJotaiStore } from "../editor-jotai";

import { register } from "./register";

export const actionToggleShapeSwitch = register({
  name: "toggleShapeSwitch",
  label: "labels.shapeSwitch",
  icon: () => null,
  viewMode: false,
  trackEvent: {
    category: "shape_switch",
    action: "toggle",
  },
  keywords: ["change", "switch", "swap"],
  perform(elements, appState, _, app) {
    if (appState.viewModeEnabled) {
      return false;
    }
    const elementsMap = app.scene.getNonDeletedElementsMap();
    const selectedElements = app.scene.getSelectedElements(appState);
    if (getConversionTypeFromElements(selectedElements, elementsMap) === null) {
      return false;
    }

    editorJotaiStore.set(convertElementTypePopupAtom, {
      type: "panel",
    });

    return {
      captureUpdate: CaptureUpdateAction.NEVER,
    };
  },
  checked: (appState) => appState.gridModeEnabled,
  predicate: (elements, appState, _props, app) => {
    if (appState.viewModeEnabled) {
      return false;
    }
    const elementsMap = app.scene.getNonDeletedElementsMap();
    const selectedElements = app.scene.getSelectedElements(appState);
    return (
      getConversionTypeFromElements(selectedElements, elementsMap) !== null
    );
  },
});
