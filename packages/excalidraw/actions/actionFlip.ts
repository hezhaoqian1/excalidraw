import { getNonDeletedElements } from "@excalidraw/element";
import { bindOrUnbindBindingElements } from "@excalidraw/element";
import { getCommonBoundingBox } from "@excalidraw/element";
import { newElementWith } from "@excalidraw/element";
import { deepCopyElement } from "@excalidraw/element";
import { resizeMultipleElements } from "@excalidraw/element";
import {
  getBoundTextElement,
  getBoundTextElementId,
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
  const isSceneElements = elements === app.scene.getElementsIncludingDeleted();
  const selectedElements = isSceneElements
    ? app.scene.getSelectedElements({
        selectedElementIds: appState.selectedElementIds,
        includeBoundTextElement: true,
        includeElementsInFrames: true,
      })
    : getSelectedElements(getNonDeletedElements(elements), appState, {
        includeBoundTextElement: true,
        includeElementsInFrames: true,
      });

  if (selectedElements.length === 0) {
    return null;
  }
  for (let i = 0; i < selectedElements.length; i++) {
    if (isElementEffectivelyLocked(selectedElements[i], elementsMap)) {
      return null;
    }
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
      elements: flipSelectedElements(
        elements,
        selectedElements,
        app.scene.getNonDeletedElementsMap(),
        appState,
        "horizontal",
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
      elements: flipSelectedElements(
        elements,
        selectedElements,
        app.scene.getNonDeletedElementsMap(),
        appState,
        "vertical",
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
  appState: AppState,
  flipDirection: "horizontal" | "vertical",
  app: AppClassProperties,
) => {
  const updatedElements = flipElements(
    selectedElements,
    elementsMap,
    flipDirection,
    app,
  );

  // On the normal resize path, `flipElements` mutates `selectedElements` in
  // place so every returned reference already lives in `elements` when
  // `elements` is the live scene array. Update frame membership directly on
  // `elements` (hitting Scene's cached selection & map) and return a shallow
  // copy instead of building a Map and remapping all 10k elements.
  const isLiveSceneElements =
    elements === app.scene.getElementsIncludingDeleted();
  const hasUniqueSceneIds =
    isLiveSceneElements &&
    (typeof app.scene.hasUniqueElementIds === "function"
      ? app.scene.hasUniqueElementIds()
      : elements.length === app.scene.getElementsMapIncludingDeleted().size);
  if (hasUniqueSceneIds) {
    let allSameRef = true;
    for (let i = 0; i < updatedElements.length; i++) {
      const el = updatedElements[i];
      if (elementsMap.get(el.id) !== el) {
        allSameRef = false;
        break;
      }
    }
    if (allSameRef) {
      updateFrameMembershipOfSelectedElements(elements, appState, app);
      return elements.slice();
    }
  }

  const updatedElementsMap = arrayToMap(updatedElements);

  if (
    hasUniqueSceneIds &&
    elements.length > 64 &&
    updatedElements.length <= 64 &&
    typeof app.scene.hasElementIndexCache === "function" &&
    app.scene.hasElementIndexCache()
  ) {
    const nextElements = elements.slice();
    for (let i = 0; i < updatedElements.length; i++) {
      const el = updatedElements[i];
      const idx = app.scene.getElementIndex(el.id);
      if (idx !== -1 && nextElements[idx]?.id === el.id) {
        nextElements[idx] = el;
      }
    }
    const baseSelected = app.scene.getSelectedElements({
      selectedElementIds: appState.selectedElementIds,
    });
    const nextSelected: NonDeletedExcalidrawElement[] = [];
    for (let i = 0; i < baseSelected.length; i++) {
      const el = baseSelected[i];
      const replacement = updatedElementsMap.get(el.id);
      const nextEl = replacement ?? el;
      if (!nextEl.isDeleted) {
        nextSelected.push(nextEl as NonDeletedExcalidrawElement);
      }
    }
    return updateFrameMembershipOfSelectedElements(
      nextElements,
      appState,
      app,
      nextSelected,
    );
  }

  return updateFrameMembershipOfSelectedElements(
    elements.map((element) => updatedElementsMap.get(element.id) || element),
    appState,
    app,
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
    const updatedElbowArrows: NonDeleted<ExcalidrawElbowArrowElement>[] = [];

    for (let i = 0; i < nonArrowLabelElements.length; i++) {
      const _element = nonArrowLabelElements[
        i
      ] as NonDeleted<ExcalidrawArrowElement>;
      const flipped = newElementWith(_element, {
        startArrowhead: _element.endArrowhead,
        endArrowhead: _element.startArrowhead,
      });
      const finalArrow = isElbowArrow(flipped)
        ? newElementWith(flipped, updateElbowArrowRoute(flipped, elementsMap))
        : flipped;
      updatedById.set(finalArrow.id, finalArrow);
      if (isElbowArrow(finalArrow)) {
        updatedElbowArrows.push(finalArrow);
      }
    }

    if (updatedElbowArrows.length > 0) {
      let nextElementsMap: Map<
        ExcalidrawElement["id"],
        NonDeletedExcalidrawElement
      > | null = null;
      for (let i = 0; i < updatedElbowArrows.length; i++) {
        const elbowArrow = updatedElbowArrows[i];
        const boundTextId = getBoundTextElementId(elbowArrow);
        if (!boundTextId) {
          continue;
        }
        const existingBoundText = elementsMap.get(boundTextId);
        if (!existingBoundText || existingBoundText.isDeleted) {
          continue;
        }
        if (nextElementsMap === null) {
          // Build a compact map containing only the flipped elbow arrows and
          // their binding endpoints/labels instead of cloning all 10k scene entries.
          nextElementsMap = new Map<
            ExcalidrawElement["id"],
            NonDeletedExcalidrawElement
          >();
          for (const [id, el] of updatedById) {
            nextElementsMap.set(id, el as NonDeletedExcalidrawElement);
          }
          for (let j = 0; j < updatedElbowArrows.length; j++) {
            const arrow = updatedElbowArrows[j];
            if (arrow.startBinding) {
              const startTarget = elementsMap.get(arrow.startBinding.elementId);
              if (startTarget && !nextElementsMap.has(startTarget.id)) {
                nextElementsMap.set(startTarget.id, startTarget);
              }
            }
            if (arrow.endBinding) {
              const endTarget = elementsMap.get(arrow.endBinding.elementId);
              if (endTarget && !nextElementsMap.has(endTarget.id)) {
                nextElementsMap.set(endTarget.id, endTarget);
              }
            }
            const labelId = getBoundTextElementId(arrow);
            if (labelId && !nextElementsMap.has(labelId)) {
              const label = elementsMap.get(labelId);
              if (label) {
                nextElementsMap.set(labelId, label);
              }
            }
          }
        }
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
    }

    return Array.from(updatedById.values());
  }

  const { midX, midY } = getCommonBoundingBox(selectedElements);

  // Snapshot only the selected elements and their direct relational neighbors
  // (bound texts, bound arrows, containers, binding targets, frames) instead of
  // deep-copying the entire 10k-element scene on every flip.
  const originalElementsMap = new Map<
    ExcalidrawElement["id"],
    NonDeletedExcalidrawElement
  >();
  const addOriginalSnapshot = (
    id: ExcalidrawElement["id"] | null | undefined,
  ) => {
    if (!id || originalElementsMap.has(id)) {
      return;
    }
    const existing = elementsMap.get(id);
    if (existing) {
      originalElementsMap.set(id, deepCopyElement(existing));
    }
  };
  for (let i = 0; i < selectedElements.length; i++) {
    const el = selectedElements[i];
    if (!originalElementsMap.has(el.id)) {
      originalElementsMap.set(el.id, deepCopyElement(el));
    }
    if (el.frameId) {
      addOriginalSnapshot(el.frameId);
    }
    if (isBoundToContainer(el)) {
      addOriginalSnapshot(el.containerId);
    }
    if (el.boundElements) {
      for (let j = 0; j < el.boundElements.length; j++) {
        addOriginalSnapshot(el.boundElements[j].id);
      }
    }
    if (isArrowElement(el)) {
      addOriginalSnapshot(el.startBinding?.elementId);
      addOriginalSnapshot(el.endBinding?.elementId);
    }
  }

  resizeMultipleElements(
    selectedElements,
    elementsMap,
    "nw",
    app.scene,
    originalElementsMap,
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

  const elbowArrows: NonDeleted<ExcalidrawElbowArrowElement>[] = [];
  const otherElements: NonDeleted<ExcalidrawElement>[] = [];
  const selectedArrows: NonDeleted<ExcalidrawArrowElement>[] = [];
  for (let i = 0; i < selectedElements.length; i++) {
    const element = selectedElements[i];
    if (isArrowElement(element)) {
      selectedArrows.push(element);
    }
    if (isElbowArrow(element)) {
      elbowArrows.push(element);
    } else {
      otherElements.push(element);
    }
  }

  const { midX: newMidX, midY: newMidY } =
    getCommonBoundingBox(selectedElements);
  const [diffX, diffY] = [midX - newMidX, midY - newMidY];
  if (diffX !== 0 || diffY !== 0) {
    for (let i = 0; i < otherElements.length; i++) {
      const element = otherElements[i];
      app.scene.mutateElement(
        element,
        {
          x: element.x + diffX,
          y: element.y + diffY,
        },
        { informMutation: false, isDragging: false },
      );
    }
    for (let i = 0; i < elbowArrows.length; i++) {
      const element = elbowArrows[i];
      app.scene.mutateElement(
        element,
        {
          x: element.x + diffX,
          y: element.y + diffY,
        },
        { informMutation: false, isDragging: false },
      );
    }
    const updatedArrowIds = new Set<ExcalidrawElement["id"]>();
    for (let i = 0; i < otherElements.length; i++) {
      updateBoundElements(otherElements[i], app.scene, {
        simultaneouslyUpdated: selectedElements,
        renderEnvironment: app.renderEnvironment,
        informMutation: false,
        updatedArrowIds,
      });
    }
    app.scene.triggerUpdate();
  }

  if (selectedArrows.length > 0) {
    bindOrUnbindBindingElements(selectedArrows, app.scene, app.state);
  }
  // ---------------------------------------------------------------------------

  return selectedElements;
};
