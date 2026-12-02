import {
  BOUND_TEXT_PADDING,
  ROUNDNESS,
  TEXT_ALIGN,
  VERTICAL_ALIGN,
  arrayToMap,
  isTransparent,
} from "@excalidraw/common";
import {
  getOriginalContainerHeightFromCache,
  isBoundToContainer,
  resetOriginalContainerCache,
  updateOriginalContainerCache,
} from "@excalidraw/element";

import {
  DEFAULT_BOUND_TEXT_LABEL_POSITION,
  computeBoundTextPosition,
  computeContainerDimensionForBoundText,
  getBoundTextElement,
  normalizeStickyNoteFontSize,
  reanchorTransferredBinding,
  redrawTextBoundingBox,
  updateBoundElements,
  updateStickyNoteLayout,
} from "@excalidraw/element";

import {
  isArrowElement,
  isBindableElement,
  isNonDeletedElement,
  isStickyNoteElement,
  isTextBindableContainer,
  isTextElement,
  isUsingAdaptiveRadius,
} from "@excalidraw/element";

import { getNonDeletedElements } from "@excalidraw/element";

import { syncMovedIndices } from "@excalidraw/element";

import { newElement } from "@excalidraw/element";

import { CaptureUpdateAction } from "@excalidraw/element";

import type {
  ElementsMap,
  ExcalidrawElement,
  ExcalidrawTextContainer,
  ExcalidrawTextElement,
  ExcalidrawTextElementWithContainer,
  NonDeleted,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";

import type { Mutable } from "@excalidraw/common/utility-types";

import type { Radians } from "@excalidraw/math";

import { getDefaultAppState } from "../appState";
import { getSelectionStateForElements } from "../components/App.selection";

import {
  isElementEffectivelyLocked,
  isElementOrBoundTextLocked,
} from "./actionDeleteSelected";
import { register } from "./register";

import type { ActionResult } from "./types";
import type { AppClassProperties, AppState, UIAppState } from "../types";

const canUnbindElement = (
  element: ExcalidrawElement,
  elementsMap: ElementsMap,
): boolean =>
  !isElementOrBoundTextLocked(element, elementsMap) &&
  getBoundTextElement(element, elementsMap) !== null;

const getBindTextTargets = (
  appState: UIAppState,
  app: AppClassProperties,
): {
  textElement: NonDeleted<ExcalidrawTextElement>;
  container: NonDeleted<ExcalidrawTextContainer>;
} | null => {
  if (appState.viewModeEnabled) {
    return null;
  }
  const selectedElements = app.scene.getSelectedElements(appState);
  if (selectedElements.length !== 2) {
    return null;
  }
  const elementsMap = app.scene.getNonDeletedElementsMap();
  if (
    selectedElements.some((element) =>
      isElementEffectivelyLocked(element, elementsMap),
    )
  ) {
    return null;
  }

  const [first, second] = selectedElements;
  let textElement: NonDeleted<ExcalidrawTextElement> | null = null;
  let container: NonDeleted<ExcalidrawTextContainer> | null = null;

  if (
    isTextElement(first) &&
    !isBoundToContainer(first) &&
    isTextBindableContainer(second)
  ) {
    textElement = first;
    container = second;
  } else if (
    isTextElement(second) &&
    !isBoundToContainer(second) &&
    isTextBindableContainer(first)
  ) {
    textElement = second;
    container = first;
  }

  if (
    !textElement ||
    !container ||
    getBoundTextElement(container, elementsMap) !== null
  ) {
    return null;
  }

  return { textElement, container };
};

/**
 * Frees the container's text as it rendered (wrapped the same, at a fixed
 * width), the container going back to the height it had without it.
 */
export const unbindTextFromContainer = (
  container: ExcalidrawElement,
  boundTextElement: ExcalidrawTextElementWithContainer,
  app: AppClassProperties,
  options?: {
    updateBoundArrows?: boolean;
    informMutation?: boolean;
  },
) => {
  const { scene } = app;
  const informMutation = options?.informMutation ?? true;
  const updateBoundArrows = options?.updateBoundArrows ?? true;
  const originalContainerHeight = !isArrowElement(container)
    ? getOriginalContainerHeightFromCache(container.id)
    : null;
  resetOriginalContainerCache(container.id);

  const { x, y } = computeBoundTextPosition(
    container,
    boundTextElement,
    scene.getNonDeletedElementsMap(),
  );
  scene.mutateElement(
    boundTextElement as ExcalidrawTextElement,
    {
      containerId: null,
      autoResize: false,
      baseFontSize: null,
      x,
      y,
      labelPosition: null,
    },
    { informMutation, isDragging: false },
  );
  scene.mutateElement(
    container,
    {
      boundElements: container.boundElements?.filter(
        (ele) => ele.id !== boundTextElement.id,
      ),
    },
    { informMutation, isDragging: false },
  );

  if (isStickyNoteElement(container)) {
    // an empty note sits at its base height; bound arrows follow unless caller owns the pass
    updateStickyNoteLayout(container, scene, {
      bindings: updateBoundArrows ? undefined : false,
      renderEnvironment: app.renderEnvironment,
      informMutation,
    });
  } else if (
    originalContainerHeight &&
    originalContainerHeight !== container.height
  ) {
    scene.mutateElement(
      container,
      { height: originalContainerHeight },
      {
        informMutation: updateBoundArrows ? false : informMutation,
        isDragging: false,
      },
    );
    if (updateBoundArrows && isNonDeletedElement(container)) {
      updateBoundElements(container, scene, {
        renderEnvironment: app.renderEnvironment,
        informMutation: false,
      });
      if (informMutation) {
        scene.triggerUpdate();
      }
    }
  }
};

export const actionUnbindText = register({
  name: "unbindText",
  label: "labels.unbindText",
  trackEvent: { category: "element" },
  predicate: (elements, appState, _, app) => {
    if (appState.viewModeEnabled) {
      return false;
    }
    const elementsMap = app.scene.getNonDeletedElementsMap();
    const selectedElements = app.scene.getSelectedElements(appState);

    return selectedElements.some((element) =>
      canUnbindElement(element, elementsMap),
    );
  },
  perform: (elements, appState, _, app) => {
    if (appState.viewModeEnabled) {
      return false;
    }
    const selectedElements = app.scene.getSelectedElements(appState);
    const elementsMap = app.scene.getNonDeletedElementsMap();
    const freedTextElements: NonDeletedExcalidrawElement[] = [];
    const resizedContainers: NonDeletedExcalidrawElement[] = [];

    selectedElements.forEach((element) => {
      if (isElementOrBoundTextLocked(element, elementsMap)) {
        return;
      }
      const boundTextElement = getBoundTextElement(element, elementsMap);
      if (boundTextElement) {
        freedTextElements.push(boundTextElement);
        const prevWidth = element.width;
        const prevHeight = element.height;
        const prevX = element.x;
        const prevY = element.y;
        unbindTextFromContainer(element, boundTextElement, app, {
          updateBoundArrows: false,
          informMutation: false,
        });
        if (
          isBindableElement(element) &&
          (element.width !== prevWidth ||
            element.height !== prevHeight ||
            element.x !== prevX ||
            element.y !== prevY)
        ) {
          resizedContainers.push(element);
        }
      }
    });

    if (freedTextElements.length === 0) {
      return false;
    }

    const updatedArrowIds = new Set<ExcalidrawElement["id"]>();
    for (const container of resizedContainers) {
      updateBoundElements(container, app.scene, {
        updatedArrowIds,
        renderEnvironment: app.renderEnvironment,
        informMutation: false,
      });
    }

    return {
      elements,
      appState: {
        ...appState,
        // the freed texts stay selected along with their former containers
        ...getSelectionStateForElements(
          [...selectedElements, ...freedTextElements],
          elements === app.scene.getElementsIncludingDeleted()
            ? app.scene.getNonDeletedElements()
            : getNonDeletedElements(elements),
          appState,
        ),
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
});

export const actionBindText = register({
  name: "bindText",
  label: "labels.bindText",
  trackEvent: { category: "element" },
  predicate: (elements, appState, _, app) =>
    getBindTextTargets(appState, app) !== null,
  perform: (elements, appState, _, app) => {
    const targets = getBindTextTargets(appState, app);
    if (!targets) {
      return false;
    }

    return bindTextToContainer(
      elements,
      appState,
      targets.textElement,
      targets.container,
      app,
    );
  },
});

/**
 * A note and its label share one ink: the text the user styled wins, unless it
 * is transparent (a note's label never is).
 */
export const getStickyNoteInk = (
  textElement: ExcalidrawTextElement,
  container: ExcalidrawElement,
) =>
  isStickyNoteElement(container)
    ? isTransparent(textElement.strokeColor)
      ? container.strokeColor
      : textElement.strokeColor
    : null;

/** binds the text to the (label-less) container, selecting the container */
export const bindTextToContainer = (
  elements: readonly ExcalidrawElement[],
  appState: Readonly<AppState>,
  textElement: ExcalidrawTextElement,
  container: NonDeleted<ExcalidrawTextContainer>,
  app: AppClassProperties,
): ActionResult => {
  const elementsMap = app.scene.getNonDeletedElementsMap();
  const textBoundArrowIds = new Set<ExcalidrawElement["id"]>();
  for (const binding of textElement.boundElements ?? []) {
    if (binding.type !== "arrow") {
      continue;
    }
    const arrow = elementsMap.get(binding.id);
    if (
      arrow &&
      isArrowElement(arrow) &&
      !arrow.isDeleted &&
      (arrow.startBinding?.elementId === textElement.id ||
        arrow.endBinding?.elementId === textElement.id)
    ) {
      textBoundArrowIds.add(arrow.id);
    }
  }

  const canTransferArrows = isBindableElement(container);

  // When binding text onto an arrow container (which cannot host bound arrows /
  // self-loops), unbind freestanding text's arrows before laying out the label.
  if (!canTransferArrows) {
    for (const arrowId of textBoundArrowIds) {
      const arrow = elementsMap.get(arrowId);
      if (!arrow || !isArrowElement(arrow) || arrow.isDeleted) {
        continue;
      }
      const nextStartBinding =
        arrow.startBinding?.elementId === textElement.id
          ? null
          : arrow.startBinding;
      const nextEndBinding =
        arrow.endBinding?.elementId === textElement.id
          ? null
          : arrow.endBinding;

      if (
        nextStartBinding !== arrow.startBinding ||
        nextEndBinding !== arrow.endBinding
      ) {
        app.scene.mutateElement(
          arrow,
          {
            startBinding: nextStartBinding,
            endBinding: nextEndBinding,
          },
          { informMutation: false, isDragging: false },
        );
      }
    }
  }

  const nextContainerBoundElements = [...(container.boundElements || [])];
  const existingBoundIds = new Set(
    nextContainerBoundElements.map((binding) => binding.id),
  );
  if (canTransferArrows) {
    for (const arrowId of textBoundArrowIds) {
      if (!existingBoundIds.has(arrowId)) {
        nextContainerBoundElements.push({ type: "arrow", id: arrowId });
        existingBoundIds.add(arrowId);
      }
    }
  }
  if (!existingBoundIds.has(textElement.id)) {
    nextContainerBoundElements.push({
      type: "text",
      id: textElement.id,
    });
  }

  const stickyInk = getStickyNoteInk(textElement, container);
  app.scene.mutateElement(
    textElement,
    {
      containerId: container.id,
      boundElements: null,
      frameId: container.frameId,
      groupIds: [...container.groupIds],
      verticalAlign: VERTICAL_ALIGN.MIDDLE,
      textAlign: TEXT_ALIGN.CENTER,
      autoResize: true,
      angle: (isArrowElement(container) ? 0 : container?.angle ?? 0) as Radians,
      labelPosition: isArrowElement(container)
        ? DEFAULT_BOUND_TEXT_LABEL_POSITION
        : null,
      ...(stickyInk
        ? {
            baseFontSize: normalizeStickyNoteFontSize(
              textElement.baseFontSize ?? textElement.fontSize,
            ),
            strokeColor: stickyInk,
          }
        : null),
    },
    { informMutation: false, isDragging: false },
  );
  app.scene.mutateElement(
    container,
    {
      boundElements: nextContainerBoundElements,
      // the footer paints with the note's ink
      ...(stickyInk ? { strokeColor: stickyInk } : null),
    },
    { informMutation: false, isDragging: false },
  );

  const originalContainerHeight = container.height;
  const prevWidth = container.width;
  const prevX = container.x;
  const prevY = container.y;

  if (isStickyNoteElement(container)) {
    updateStickyNoteLayout(container, app.scene, {
      text: textElement,
      bindings: false,
      renderEnvironment: app.renderEnvironment,
      informMutation: false,
    });
  } else {
    redrawTextBoundingBox(
      textElement,
      container,
      app.scene,
      app.renderEnvironment,
      { informMutation: false },
    );
  }
  // overwritting the cache with original container height so
  // it can be restored when unbind
  if (!isArrowElement(container)) {
    updateOriginalContainerCache(container.id, originalContainerHeight);
  }

  // Re-anchor transferred arrows AFTER container layout settles so elbow gap
  // ratios & non-rectangular outlines (diamond/ellipse) match final bounds.
  if (canTransferArrows) {
    for (const arrowId of textBoundArrowIds) {
      const arrow = elementsMap.get(arrowId);
      if (!arrow || !isArrowElement(arrow) || arrow.isDeleted) {
        continue;
      }
      const nextStartBinding =
        arrow.startBinding?.elementId === textElement.id
          ? reanchorTransferredBinding(
              arrow,
              container,
              "start",
              arrow.startBinding,
              elementsMap,
              appState.zoom,
            )
          : arrow.startBinding;
      const nextEndBinding =
        arrow.endBinding?.elementId === textElement.id
          ? reanchorTransferredBinding(
              arrow,
              container,
              "end",
              arrow.endBinding,
              elementsMap,
              appState.zoom,
            )
          : arrow.endBinding;

      if (
        nextStartBinding !== arrow.startBinding ||
        nextEndBinding !== arrow.endBinding
      ) {
        app.scene.mutateElement(
          arrow,
          {
            startBinding: nextStartBinding,
            endBinding: nextEndBinding,
          },
          { informMutation: false, isDragging: false },
        );
      }
    }
  }

  const containerGeometryChanged =
    container.height !== originalContainerHeight ||
    container.width !== prevWidth ||
    container.x !== prevX ||
    container.y !== prevY;

  if (
    canTransferArrows &&
    (containerGeometryChanged || textBoundArrowIds.size > 0)
  ) {
    updateBoundElements(container, app.scene, {
      renderEnvironment: app.renderEnvironment,
      informMutation: false,
    });
  }

  const nextElements = pushTextAboveContainer(elements, container, textElement);

  const hasNoDeletedSource =
    elements === app.scene.getElementsIncludingDeleted() &&
    elements.length === app.scene.getNonDeletedElements().length;

  return {
    elements: nextElements,
    appState: {
      ...appState,
      // with the line editor of an arrow
      ...getSelectionStateForElements(
        [container],
        hasNoDeletedSource
          ? (nextElements as readonly NonDeletedExcalidrawElement[])
          : getNonDeletedElements(nextElements),
        appState,
      ),
    },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  };
};

export const pushTextAboveContainer = (
  elements: readonly ExcalidrawElement[],
  container: ExcalidrawElement,
  textElement: ExcalidrawTextElement,
) => {
  const updatedElements = elements.slice();
  const textElementIndex = updatedElements.findIndex(
    (ele) => ele.id === textElement.id,
  );
  if (textElementIndex === -1) {
    return elements;
  }
  updatedElements.splice(textElementIndex, 1);

  const containerIndex = updatedElements.findIndex(
    (ele) => ele.id === container.id,
  );
  if (containerIndex === -1) {
    return elements;
  }
  updatedElements.splice(containerIndex + 1, 0, textElement);
  syncMovedIndices(updatedElements, arrayToMap([container, textElement]));

  return updatedElements;
};

export const pushContainerBelowText = (
  elements: readonly ExcalidrawElement[],
  container: ExcalidrawElement,
  textElement: ExcalidrawTextElement,
) => {
  const updatedElements = elements.slice();
  const containerIndex = updatedElements.findIndex(
    (ele) => ele.id === container.id,
  );
  if (containerIndex === -1) {
    return elements;
  }
  updatedElements.splice(containerIndex, 1);

  const textElementIndex = updatedElements.findIndex(
    (ele) => ele.id === textElement.id,
  );
  if (textElementIndex === -1) {
    return elements;
  }
  updatedElements.splice(textElementIndex, 0, container);
  syncMovedIndices(updatedElements, arrayToMap([container, textElement]));

  return updatedElements;
};

export const actionWrapTextInContainer = register({
  name: "wrapTextInContainer",
  label: "labels.createContainerFromText",
  trackEvent: { category: "element" },
  predicate: (elements, appState, _, app) => {
    if (appState.viewModeEnabled) {
      return false;
    }
    const elementsMap = app.scene.getNonDeletedElementsMap();
    const selectedElements = app.scene.getSelectedElements(appState);
    return selectedElements.some(
      (el) =>
        isTextElement(el) &&
        !isBoundToContainer(el) &&
        !isElementEffectivelyLocked(el, elementsMap),
    );
  },
  perform: (elements, appState, _, app) => {
    if (appState.viewModeEnabled) {
      return false;
    }
    const elementsMap = app.scene.getNonDeletedElementsMap();
    const eligibleTexts = app.scene
      .getSelectedElements(appState)
      .filter(
        (element): element is NonDeleted<ExcalidrawTextElement> =>
          isTextElement(element) &&
          !isBoundToContainer(element) &&
          !isElementEffectivelyLocked(element, elementsMap),
      );
    if (eligibleTexts.length === 0) {
      return false;
    }
    return wrapTextsInContainers(elements, appState, eligibleTexts, app);
  },
});

/** wraps each (unbound) text in a new container, selecting the containers */
export const wrapTextsInContainers = (
  elements: readonly ExcalidrawElement[],
  appState: Readonly<AppState>,
  textElements: readonly ExcalidrawTextElement[],
  app: AppClassProperties,
): ActionResult => {
  if (textElements.length === 0) {
    return {
      elements: elements.slice(),
      appState: {
        ...appState,
        selectedElementIds: {},
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  }

  const isLiveScene = elements === app.scene.getElementsIncludingDeleted();
  const updatedElementsMap = new Map<
    ExcalidrawElement["id"],
    ExcalidrawElement
  >(
    isLiveScene
      ? app.scene.getElementsMapIncludingDeleted()
      : arrayToMap(elements),
  );
  const containerIds: Mutable<AppState["selectedElementIds"]> = {};
  const containersWithArrows: NonDeleted<ExcalidrawElement>[] = [];
  const containersBeforeTextId = new Map<
    ExcalidrawElement["id"],
    ExcalidrawElement[]
  >();
  const movedMap = new Map<ExcalidrawElement["id"], ExcalidrawElement>();
  const defaultRoundnessType =
    getDefaultAppState().currentItemRoundness === "round"
      ? isUsingAdaptiveRadius("rectangle")
        ? ROUNDNESS.ADAPTIVE_RADIUS
        : ROUNDNESS.PROPORTIONAL_RADIUS
      : null;

  for (const textElement of textElements) {
    const liveArrowIds = new Set<ExcalidrawElement["id"]>();
    for (const binding of textElement.boundElements ?? []) {
      if (binding.type !== "arrow") {
        continue;
      }
      const arrow = updatedElementsMap.get(binding.id);
      if (
        arrow &&
        isArrowElement(arrow) &&
        !arrow.isDeleted &&
        (arrow.startBinding?.elementId === textElement.id ||
          arrow.endBinding?.elementId === textElement.id)
      ) {
        liveArrowIds.add(arrow.id);
      }
    }

    // a default rectangle (not the current item's style), drawn in the
    // text's color
    const container = newElement({
      type: "rectangle",
      boundElements: [
        ...Array.from(liveArrowIds, (id) => ({
          id,
          type: "arrow" as const,
        })),
        { id: textElement.id, type: "text" },
      ],
      angle: textElement.angle,
      strokeColor: textElement.strokeColor,
      roundness:
        defaultRoundnessType !== null ? { type: defaultRoundnessType } : null,
      x: textElement.x - BOUND_TEXT_PADDING,
      y: textElement.y - BOUND_TEXT_PADDING,
      width: computeContainerDimensionForBoundText(
        textElement.width,
        "rectangle",
      ),
      height: computeContainerDimensionForBoundText(
        textElement.height,
        "rectangle",
      ),
      groupIds: textElement.groupIds,
      frameId: textElement.frameId,
    });
    updatedElementsMap.set(container.id, container);

    app.scene.mutateElement(
      textElement,
      {
        containerId: container.id,
        verticalAlign: VERTICAL_ALIGN.MIDDLE,
        boundElements: null,
        textAlign: TEXT_ALIGN.CENTER,
        autoResize: true,
      },
      { informMutation: false, isDragging: false },
    );

    redrawTextBoundingBox(
      textElement,
      container,
      app.scene,
      app.renderEnvironment,
      { informMutation: false, elementsMap: updatedElementsMap },
    );

    // Re-anchor & update bindings on live arrows AFTER container settles
    // (reading from `updatedElementsMap` so arrows connecting two wrapped texts
    // preserve the first container's rebind)
    if (isBindableElement(container)) {
      for (const arrowId of liveArrowIds) {
        const ele = updatedElementsMap.get(arrowId);
        if (!ele || !isArrowElement(ele) || !isNonDeletedElement(ele)) {
          continue;
        }
        const startBinding =
          ele.startBinding?.elementId === textElement.id
            ? reanchorTransferredBinding(
                ele,
                container,
                "start",
                ele.startBinding,
                updatedElementsMap,
                appState.zoom,
              )
            : ele.startBinding;
        const endBinding =
          ele.endBinding?.elementId === textElement.id
            ? reanchorTransferredBinding(
                ele,
                container,
                "end",
                ele.endBinding,
                updatedElementsMap,
                appState.zoom,
              )
            : ele.endBinding;

        if (
          startBinding !== ele.startBinding ||
          endBinding !== ele.endBinding
        ) {
          app.scene.mutateElement(
            ele,
            {
              startBinding,
              endBinding,
            },
            { informMutation: false, isDragging: false },
          );
        }
      }
    }

    let bucket = containersBeforeTextId.get(textElement.id);
    if (!bucket) {
      bucket = [];
      containersBeforeTextId.set(textElement.id, bucket);
    }
    bucket.push(container);
    movedMap.set(container.id, container);
    movedMap.set(textElement.id, textElement);

    containerIds[container.id] = true;
    if (liveArrowIds.size > 0) {
      containersWithArrows.push(container);
    }
  }

  // Emit all wrapped containers directly below their texts in ONE O(N + K) pass
  // and sync moved indices once (replacing K x O(N) `pushContainerBelowText`).
  const nextElements: ExcalidrawElement[] = new Array(
    elements.length + textElements.length,
  );
  let writeIdx = 0;
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    const containersForEl = containersBeforeTextId.get(el.id);
    if (containersForEl) {
      for (let j = 0; j < containersForEl.length; j++) {
        nextElements[writeIdx++] = containersForEl[j];
      }
      containersBeforeTextId.delete(el.id);
    }
    nextElements[writeIdx++] = el;
  }
  if (containersBeforeTextId.size > 0) {
    for (const [missingTextId, leftover] of containersBeforeTextId) {
      movedMap.delete(missingTextId);
      for (let j = 0; j < leftover.length; j++) {
        nextElements[writeIdx++] = leftover[j];
        movedMap.delete(leftover[j].id);
      }
    }
  }
  if (movedMap.size > 0) {
    syncMovedIndices(nextElements, movedMap);
  }

  // Pass 2: re-route all inherited simple & elbow arrows onto the padded outer
  // container outlines once every newly created container has settled.
  if (containersWithArrows.length > 0) {
    const updatedArrowIds = new Set<ExcalidrawElement["id"]>();
    for (const container of containersWithArrows) {
      updateBoundElements(container, app.scene, {
        changedElements: updatedElementsMap,
        updatedArrowIds,
        renderEnvironment: app.renderEnvironment,
        informMutation: false,
      });
    }
  }

  return {
    elements: nextElements,
    appState: {
      ...appState,
      selectedElementIds: containerIds,
    },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  };
};
