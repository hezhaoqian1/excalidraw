import { getNonDeletedElements } from "@excalidraw/element";
import { bindOrUnbindBindingElements } from "@excalidraw/element";
import { getCommonBoundingBox } from "@excalidraw/element";
import { newElementWith } from "@excalidraw/element";
import { deepCopyElement } from "@excalidraw/element";
import { resizeMultipleElements } from "@excalidraw/element";
import {
  getBoundTextElement,
  handleBindTextResize,
  isArrowElement,
  isBoundToContainer,
  isElbowArrow,
  updateBoundElements,
  updateElbowArrowRoute,
} from "@excalidraw/element";
import { updateFrameMembershipOfSelectedElements } from "@excalidraw/element";
import { CODES, KEYS, arrayToMap } from "@excalidraw/common";

import { CaptureUpdateAction } from "@excalidraw/element";

import type {
  ExcalidrawArrowElement,
  ExcalidrawElbowArrowElement,
  ExcalidrawElement,
  NonDeleted,
  NonDeletedExcalidrawElement,
  NonDeletedSceneElementsMap,
} from "@excalidraw/element/types";

import { getSelectedElements } from "../scene";

import { flipHorizontal, flipVertical } from "../components/icons";

import { isElementEffectivelyLocked } from "./actionDeleteSelected";
import { register } from "./register";

import type { AppClassProperties, AppState } from "../types";

const getFlippableSelectedElements = (
  elements: readonly ExcalidrawElement[],
  appState: Readonly<AppState>,
  app: AppClassProperties,
) => {
  if (appState.viewModeEnabled) {
    return null;
  }

  const elementsMap = app.scene.getNonDeletedElementsMap();
  const selectedElements = getSelectedElements(
    getNonDeletedElements(elements),
    appState,
    {
      includeBoundTextElement: true,
      includeElementsInFrames: true,
    },
  );

  if (
    selectedElements.length === 0 ||
    selectedElements.some((el) => isElementEffectivelyLocked(el, elementsMap))
  ) {
    return null;
  }

  return selectedElements;
};

export const actionFlipHorizontal = register({
  name: "flipHorizontal",
  label: "labels.flipHorizontal",
  icon: flipHorizontal,
  trackEvent: { category: "element" },
  perform: (elements, appState, _, app) => {
    const selectedElements = getFlippableSelectedElements(
      elements,
      appState,
      app,
    );
    if (!selectedElements) {
      return false;
    }

    return {
      elements: updateFrameMembershipOfSelectedElements(
        flipSelectedElements(
          elements,
          selectedElements,
          app.scene.getNonDeletedElementsMap(),
          "horizontal",
          app,
        ),
        appState,
        app,
      ),
      appState,
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  keyTest: (event) => event.shiftKey && event.code === CODES.H,
});

export const actionFlipVertical = register({
  name: "flipVertical",
  label: "labels.flipVertical",
  icon: flipVertical,
  trackEvent: { category: "element" },
  perform: (elements, appState, _, app) => {
    const selectedElements = getFlippableSelectedElements(
      elements,
      appState,
      app,
    );
    if (!selectedElements) {
      return false;
    }

    return {
      elements: updateFrameMembershipOfSelectedElements(
        flipSelectedElements(
          elements,
          selectedElements,
          app.scene.getNonDeletedElementsMap(),
          "vertical",
          app,
        ),
        appState,
        app,
      ),
      appState,
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  keyTest: (event) =>
    event.shiftKey && event.code === CODES.V && !event[KEYS.CTRL_OR_CMD],
});

const flipSelectedElements = (
  elements: readonly ExcalidrawElement[],
  selectedElements: NonDeleted<ExcalidrawElement>[],
  elementsMap: NonDeletedSceneElementsMap,
  flipDirection: "horizontal" | "vertical",
  app: AppClassProperties,
) => {
  const updatedElements = flipElements(
    selectedElements,
    elementsMap,
    flipDirection,
    app,
  );

  const updatedElementsMap = arrayToMap(updatedElements);

  return elements.map(
    (element) => updatedElementsMap.get(element.id) || element,
  );
};

const flipElements = (
  selectedElements: NonDeleted<ExcalidrawElement>[],
  elementsMap: NonDeletedSceneElementsMap,
  flipDirection: "horizontal" | "vertical",
  app: AppClassProperties,
): ExcalidrawElement[] => {
  if (!selectedElements.length) {
    return [];
  }

  const selectedArrowIds = new Set(
    selectedElements.filter(isArrowElement).map((element) => element.id),
  );
  const nonArrowLabelElements = selectedElements.filter(
    (element) =>
      !(
        isBoundToContainer(element) && selectedArrowIds.has(element.containerId)
      ),
  );

  if (
    nonArrowLabelElements.length > 0 &&
    nonArrowLabelElements.every(
      (element) =>
        isArrowElement(element) && (element.startBinding || element.endBinding),
    )
  ) {
    const updatedById = new Map<ExcalidrawElement["id"], ExcalidrawElement>();
    const nextElementsMap = new Map<
      ExcalidrawElement["id"],
      NonDeletedExcalidrawElement
    >(elementsMap);
    const updatedElbowArrows: NonDeleted<ExcalidrawElbowArrowElement>[] = [];

    for (const element of nonArrowLabelElements) {
      const _element = element as NonDeleted<ExcalidrawArrowElement>;
      const flipped = newElementWith(_element, {
        startArrowhead: _element.endArrowhead,
        endArrowhead: _element.startArrowhead,
      });
      const finalArrow = isElbowArrow(flipped)
        ? newElementWith(flipped, updateElbowArrowRoute(flipped, elementsMap))
        : flipped;
      updatedById.set(finalArrow.id, finalArrow);
      nextElementsMap.set(finalArrow.id, finalArrow);
      if (isElbowArrow(finalArrow)) {
        updatedElbowArrows.push(finalArrow);
      }
    }

    for (const elbowArrow of updatedElbowArrows) {
      const boundText = getBoundTextElement(elbowArrow, nextElementsMap);
      if (boundText && !boundText.isDeleted) {
        const clonedBoundText = { ...boundText };
        nextElementsMap.set(clonedBoundText.id, clonedBoundText);
        handleBindTextResize(
          elbowArrow,
          app.scene,
          false,
          false,
          false,
          false,
          app.renderEnvironment,
          false,
          nextElementsMap,
        );
        const updatedBoundText = nextElementsMap.get(clonedBoundText.id);
        if (
          updatedBoundText &&
          updatedBoundText.version !== boundText.version
        ) {
          updatedById.set(updatedBoundText.id, updatedBoundText);
        }
      }
    }

    return Array.from(updatedById.values());
  }

  const { midX, midY } = getCommonBoundingBox(selectedElements);

  resizeMultipleElements(
    selectedElements,
    elementsMap,
    "nw",
    app.scene,
    new Map(
      Array.from(elementsMap.values()).map((element) => [
        element.id,
        deepCopyElement(element),
      ]),
    ),
    {
      flipByX: flipDirection === "horizontal",
      flipByY: flipDirection === "vertical",
      shouldResizeFromCenter: true,
      shouldMaintainAspectRatio: true,
      renderEnvironment: app.renderEnvironment,
    },
  );

  // ---------------------------------------------------------------------------
  // flipping arrow elements (and potentially other) makes the selection group
  // "move" across the canvas because of how arrows can bump against the "wall"
  // of the selection, so we need to center the group back to the original
  // position so that repeated flips don't accumulate the offset

  const { elbowArrows, otherElements } = selectedElements.reduce(
    (
      acc: {
        elbowArrows: NonDeleted<ExcalidrawElbowArrowElement>[];
        otherElements: NonDeleted<ExcalidrawElement>[];
      },
      element,
    ) =>
      isElbowArrow(element)
        ? { ...acc, elbowArrows: acc.elbowArrows.concat(element) }
        : { ...acc, otherElements: acc.otherElements.concat(element) },
    { elbowArrows: [], otherElements: [] },
  );

  const { midX: newMidX, midY: newMidY } =
    getCommonBoundingBox(selectedElements);
  const [diffX, diffY] = [midX - newMidX, midY - newMidY];
  if (diffX !== 0 || diffY !== 0) {
    otherElements.forEach((element) =>
      app.scene.mutateElement(
        element,
        {
          x: element.x + diffX,
          y: element.y + diffY,
        },
        { informMutation: false, isDragging: false },
      ),
    );
    elbowArrows.forEach((element) =>
      app.scene.mutateElement(
        element,
        {
          x: element.x + diffX,
          y: element.y + diffY,
        },
        { informMutation: false, isDragging: false },
      ),
    );
    const updatedArrowIds = new Set<ExcalidrawElement["id"]>();
    otherElements.forEach((element) => {
      updateBoundElements(element, app.scene, {
        simultaneouslyUpdated: selectedElements,
        renderEnvironment: app.renderEnvironment,
        informMutation: false,
        updatedArrowIds,
      });
    });
    app.scene.triggerUpdate();
  }

  bindOrUnbindBindingElements(
    selectedElements.filter(isArrowElement),
    app.scene,
    app.state,
  );
  // ---------------------------------------------------------------------------

  return selectedElements;
};
