import {
  isElbowArrow,
  isLinearElement,
  isLineElement,
  LinearElementEditor,
} from "@excalidraw/element";
import { arrayToMap } from "@excalidraw/common";

import {
  toggleLinePolygonState,
  CaptureUpdateAction,
} from "@excalidraw/element";

import type {
  ExcalidrawLinearElement,
  ExcalidrawLineElement,
} from "@excalidraw/element/types";

import { DEFAULT_CATEGORIES } from "../components/CommandPalette/CommandPalette";
import { IconButton } from "../components/IconButton";
import { lineEditorIcon, polygonIcon } from "../components/icons";
import { t } from "../i18n";

import { newElementWith } from "../../element/src/mutateElement";

import {
  isElementEffectivelyLocked,
  isElementOrBoundTextLocked,
} from "./actionDeleteSelected";
import { register } from "./register";

export const actionToggleLinearEditor = register({
  name: "toggleLinearEditor",
  category: DEFAULT_CATEGORIES.elements,
  label: (elements, appState, app) => {
    const selectedElement = app.scene.getSelectedElements({
      selectedElementIds: appState.selectedElementIds,
    })[0] as ExcalidrawLinearElement | undefined;

    return selectedElement?.type === "arrow"
      ? "labels.lineEditor.editArrow"
      : "labels.lineEditor.edit";
  },
  keywords: ["line"],
  trackEvent: {
    category: "element",
  },
  predicate: (elements, appState, _, app) => {
    if (appState.viewModeEnabled) {
      return false;
    }
    const elementsMap = app.scene.getNonDeletedElementsMap();
    const selectedElements = app.scene.getSelectedElements(appState);
    if (
      selectedElements.length === 1 &&
      isLinearElement(selectedElements[0]) &&
      !isElbowArrow(selectedElements[0]) &&
      !isElementOrBoundTextLocked(selectedElements[0], elementsMap) &&
      (!appState.selectedLinearElement?.isEditing ||
        appState.selectedLinearElement.elementId !== selectedElements[0].id)
    ) {
      return true;
    }
    return false;
  },
  perform(elements, appState, _, app) {
    const elementsMap = app.scene.getNonDeletedElementsMap();
    const selectedElements = app.scene.getSelectedElements(appState);
    const singleSelectedEditableLinear =
      !appState.viewModeEnabled &&
      selectedElements.length === 1 &&
      isLinearElement(selectedElements[0]) &&
      !isElbowArrow(selectedElements[0]) &&
      !isElementOrBoundTextLocked(selectedElements[0], elementsMap)
        ? selectedElements[0]
        : null;

    if (
      appState.selectedLinearElement?.isEditing &&
      (!singleSelectedEditableLinear ||
        singleSelectedEditableLinear.id ===
          appState.selectedLinearElement.elementId)
    ) {
      const editingElement = app.scene.getNonDeletedElement(
        appState.selectedLinearElement.elementId,
      );
      const isEditingElementSoleSelection =
        editingElement !== null &&
        isLinearElement(editingElement) &&
        selectedElements.length === 1 &&
        selectedElements[0].id === editingElement.id;

      return {
        appState: {
          ...appState,
          selectedLinearElement: isEditingElementSoleSelection
            ? {
                ...appState.selectedLinearElement,
                isEditing: false,
              }
            : null,
        },
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      };
    }

    if (!singleSelectedEditableLinear) {
      return false;
    }

    const baseSelectedLinearElement =
      appState.selectedLinearElement?.elementId ===
      singleSelectedEditableLinear.id
        ? appState.selectedLinearElement
        : new LinearElementEditor(
            singleSelectedEditableLinear,
            app.scene.getNonDeletedElementsMap(),
          );

    return {
      appState: {
        ...appState,
        selectedLinearElement: {
          ...baseSelectedLinearElement,
          isEditing: true,
        },
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  PanelComponent: ({ appState, updateData, app }) => {
    if (appState.viewModeEnabled) {
      return null;
    }
    const elementsMap = app.scene.getNonDeletedElementsMap();
    const selectedElements = app.scene.getSelectedElements({
      selectedElementIds: appState.selectedElementIds,
    });
    const selectedElement =
      selectedElements.length === 1 ? selectedElements[0] : undefined;

    if (
      !selectedElement ||
      !isLinearElement(selectedElement) ||
      isElbowArrow(selectedElement) ||
      isElementOrBoundTextLocked(selectedElement, elementsMap)
    ) {
      return null;
    }

    const label = t(
      selectedElement.type === "arrow"
        ? "labels.lineEditor.editArrow"
        : "labels.lineEditor.edit",
    );
    return (
      <IconButton
        type="button"
        icon={lineEditorIcon}
        title={label}
        aria-label={label}
        onClick={() => updateData(null)}
      />
    );
  },
});

export const actionTogglePolygon = register({
  name: "togglePolygon",
  category: DEFAULT_CATEGORIES.elements,
  icon: polygonIcon,
  keywords: ["loop"],
  label: (elements, appState, app) => {
    const selectedElements = app.scene.getSelectedElements({
      selectedElementIds: appState.selectedElementIds,
    });

    const allPolygons = !selectedElements.some(
      (element) => !isLineElement(element) || !element.polygon,
    );

    return allPolygons
      ? "labels.polygon.breakPolygon"
      : "labels.polygon.convertToPolygon";
  },
  trackEvent: {
    category: "element",
  },
  predicate: (elements, appState, _, app) => {
    if (appState.viewModeEnabled) {
      return false;
    }
    const elementsMap = app.scene.getNonDeletedElementsMap();
    const selectedElements = app.scene.getSelectedElements({
      selectedElementIds: appState.selectedElementIds,
    });

    return (
      selectedElements.length > 0 &&
      selectedElements.every(
        (element) =>
          isLineElement(element) &&
          !isElementEffectivelyLocked(element, elementsMap) &&
          element.points.length >= 4,
      )
    );
  },
  perform(elements, appState, _, app) {
    if (appState.viewModeEnabled) {
      return false;
    }
    const elementsMap = app.scene.getNonDeletedElementsMap();
    const selectedElements = app.scene.getSelectedElements(appState);

    if (
      selectedElements.length === 0 ||
      selectedElements.some(
        (element) =>
          !isLineElement(element) ||
          isElementEffectivelyLocked(element, elementsMap),
      )
    ) {
      return false;
    }

    const targetElements = selectedElements as ExcalidrawLineElement[];

    // if one element not a polygon, convert all to polygon
    const nextPolygonState = targetElements.some((element) => !element.polygon);

    const targetElementsMap = arrayToMap(targetElements);

    return {
      elements: elements.map((element) => {
        if (!targetElementsMap.has(element.id) || !isLineElement(element)) {
          return element;
        }

        return newElementWith(element, {
          backgroundColor: nextPolygonState
            ? element.backgroundColor
            : "transparent",
          ...toggleLinePolygonState(element, nextPolygonState),
        });
      }),
      appState,
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  PanelComponent: ({ appState, updateData, app }) => {
    if (appState.viewModeEnabled) {
      return null;
    }
    const elementsMap = app.scene.getNonDeletedElementsMap();
    const selectedElements = app.scene.getSelectedElements({
      selectedElementIds: appState.selectedElementIds,
    });

    if (
      selectedElements.length === 0 ||
      selectedElements.some(
        (element) =>
          !isLineElement(element) ||
          isElementEffectivelyLocked(element, elementsMap) ||
          // only show polygon button if every selected element is already
          // a polygon, effectively showing this button only to allow for
          // disabling the polygon state
          !element.polygon ||
          element.points.length < 3,
      )
    ) {
      return null;
    }

    const allPolygon = selectedElements.every(
      (element) => isLineElement(element) && element.polygon,
    );

    const label = t(
      allPolygon
        ? "labels.polygon.breakPolygon"
        : "labels.polygon.convertToPolygon",
    );

    return (
      <IconButton
        type="toggle"
        icon={polygonIcon}
        title={label}
        aria-label={label}
        checked={allPolygon}
        onSelect={() => updateData(null)}
        style={{ marginLeft: "auto" }}
      />
    );
  },
});
