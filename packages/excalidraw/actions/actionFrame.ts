import { arrayToMap } from "@excalidraw/common";

import { getNonDeletedElements } from "@excalidraw/element";
import { mutateElement } from "@excalidraw/element";
import { newFrameElement } from "@excalidraw/element";
import { syncMovedIndices } from "@excalidraw/element";
import {
  isBoundToContainer,
  isFrameLikeElement,
  isImageElement,
} from "@excalidraw/element";
import {
  addElementsToFrame,
  getBoundTextElement,
  getElementsInNewFrame,
  removeAllElementsFromFrame,
} from "@excalidraw/element";
import { getFrameChildren } from "@excalidraw/element";
import { fixBindingsAfterDeletion } from "@excalidraw/element";

import { getElementsInGroup } from "@excalidraw/element";

import {
  boundsContainBounds,
  doBoundsIntersect,
  getCommonBounds,
  getElementBounds,
} from "@excalidraw/element";

import { CaptureUpdateAction } from "@excalidraw/element";

import type { Bounds } from "@excalidraw/common";

import type {
  ElementsMap,
  ExcalidrawElement,
  ExcalidrawFrameLikeElement,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";

import { getSelectionStateForElements } from "../components/App.selection";
import { getSelectedElements } from "../scene";

import { isElementOrBoundTextLocked } from "./actionDeleteSelected";
import { register } from "./register";

import type { ActionResult } from "./types";
import type { AppClassProperties, AppState, UIAppState } from "../types";

const isSingleFrameSelected = (
  appState: UIAppState,
  app: AppClassProperties,
) => {
  const selectedElements = app.scene.getSelectedElements(appState);

  return (
    selectedElements.length === 1 && isFrameLikeElement(selectedElements[0])
  );
};

const hasLockedFrameChild = (
  frameId: ExcalidrawFrameLikeElement["id"],
  elementsMap: ElementsMap,
): boolean =>
  getFrameChildren(elementsMap, frameId).some(
    (child) =>
      !child.isDeleted && isElementOrBoundTextLocked(child, elementsMap),
  );

export const actionSelectAllElementsInFrame = register({
  name: "selectAllElementsInFrame",
  label: "labels.selectAllElementsInFrame",
  trackEvent: { category: "canvas" },
  perform: (elements, appState, _, app) => {
    if (appState.viewModeEnabled) {
      return false;
    }
    const selectedElements = app.scene.getSelectedElements(appState);
    const selectedElement =
      selectedElements.length === 1 ? selectedElements[0] : null;

    if (!isFrameLikeElement(selectedElement) || selectedElement.locked) {
      return false;
    }

    const nonDeletedElements = getNonDeletedElements(elements);
    const elementsInFrame = getNonDeletedElements(
      getFrameChildren(nonDeletedElements, selectedElement.id),
    ).filter((element) => !isBoundToContainer(element) && !element.locked);

    return {
      elements,
      appState: {
        ...appState,
        ...getSelectionStateForElements(elementsInFrame, nonDeletedElements, {
          ...appState,
          editingGroupId: null,
        }),
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  predicate: (elements, appState, _, app) => {
    if (appState.viewModeEnabled || !isSingleFrameSelected(appState, app)) {
      return false;
    }
    const selectedElement = app.scene.getSelectedElements(appState)[0];
    return isFrameLikeElement(selectedElement) && !selectedElement.locked;
  },
});

export const actionRemoveAllElementsFromFrame = register({
  name: "removeAllElementsFromFrame",
  label: "labels.removeAllElementsFromFrame",
  trackEvent: { category: "history" },
  perform: (elements, appState, _, app) => {
    if (appState.viewModeEnabled) {
      return false;
    }
    const selectedElements = app.scene.getSelectedElements(appState);
    const selectedElement =
      selectedElements.length === 1 ? selectedElements[0] : null;
    const elementsMap = app.scene.getNonDeletedElementsMap();

    if (
      !isFrameLikeElement(selectedElement) ||
      selectedElement.locked ||
      hasLockedFrameChild(selectedElement.id, elementsMap)
    ) {
      return false;
    }

    return {
      elements: removeAllElementsFromFrame(elements, selectedElement),
      appState: {
        ...appState,
        selectedElementIds: {
          [selectedElement.id]: true,
        },
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  predicate: (elements, appState, _, app) => {
    if (appState.viewModeEnabled || !isSingleFrameSelected(appState, app)) {
      return false;
    }
    const selectedElement = app.scene.getSelectedElements(appState)[0];
    if (!isFrameLikeElement(selectedElement) || selectedElement.locked) {
      return false;
    }
    return !hasLockedFrameChild(
      selectedElement.id,
      app.scene.getNonDeletedElementsMap(),
    );
  },
});

export const actionupdateFrameRendering = register({
  name: "updateFrameRendering",
  label: "labels.updateFrameRendering",
  viewMode: true,
  trackEvent: { category: "canvas" },
  perform: (elements, appState) => {
    return {
      elements,
      appState: {
        ...appState,
        frameRendering: {
          ...appState.frameRendering,
          enabled: !appState.frameRendering.enabled,
        },
      },
      captureUpdate: CaptureUpdateAction.EVENTUALLY,
    };
  },
  checked: (appState) => appState.frameRendering.enabled,
});

const FRAME_PADDING = 16;

/**
 * The frame that wrapping the selection removes instead: the one frame the
 * selection holds (along with any of its children), or, with no frame
 * selected, the frame whose children are all selected.
 */
export const getFrameToUnwrap = (
  selectedElements: readonly ExcalidrawElement[],
  elementsMap: ElementsMap,
): ExcalidrawFrameLikeElement | null => {
  const elements = selectedElements.filter(
    (element) => !isBoundToContainer(element),
  );
  const frames = elements.filter((element) => isFrameLikeElement(element));
  if (frames.length > 1) {
    return null;
  }

  const frameId = frames[0]?.id ?? elements[0]?.frameId;
  const frame = frameId ? elementsMap.get(frameId) : null;
  if (
    !frame ||
    frame.isDeleted ||
    frame.locked ||
    !isFrameLikeElement(frame) ||
    hasLockedFrameChild(frame.id, elementsMap)
  ) {
    return null;
  }

  const selectedChildren = elements.filter(
    (element) => element.frameId === frame.id,
  );
  if (selectedChildren.length + frames.length !== elements.length) {
    return null;
  }
  if (frames.length) {
    return frame;
  }

  // with no frame selected, all of its children have to be
  const children = getFrameChildren(elementsMap, frame.id).filter(
    (element) => !element.isDeleted && !isBoundToContainer(element),
  );
  return children.length === selectedChildren.length ? frame : null;
};

/** removes the frame, keeping its children selected in its place */
export const unwrapFrame = (
  elements: readonly ExcalidrawElement[],
  appState: AppState,
  frame: ExcalidrawFrameLikeElement,
  app: AppClassProperties,
): ActionResult => {
  const elementsMap = app.scene.getNonDeletedElementsMap();
  if (
    appState.viewModeEnabled ||
    frame.isDeleted ||
    frame.locked ||
    hasLockedFrameChild(frame.id, elementsMap)
  ) {
    return false;
  }

  const children = getNonDeletedElements(getFrameChildren(elements, frame.id));

  removeAllElementsFromFrame(elements, frame);
  app.scene.mutateElement(frame, { isDeleted: true });
  fixBindingsAfterDeletion(elements, [frame]);

  return {
    elements,
    appState: {
      ...appState,
      ...getSelectionStateForElements(
        children,
        getNonDeletedElements(elements),
        { ...appState, editingGroupId: null },
      ),
    },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  };
};

const padBounds = ([x1, y1, x2, y2]: Bounds, padding: number) => ({
  x: x1 - padding,
  y: y1 - padding,
  width: x2 - x1 + padding * 2,
  height: y2 - y1 + padding * 2,
});

/**
 * The deselected elements framed along with the selection: those within its
 * bounds, or reaching out of them by no more than the frame's padding.
 */
const getElementsFramedWithSelection = (
  selectedElements: readonly NonDeletedExcalidrawElement[],
  selectionBounds: Bounds,
  app: AppClassProperties,
) => {
  const elementsMap = app.scene.getNonDeletedElementsMap();
  const selected = new Set<ExcalidrawElement>(selectedElements);
  const overlapsSelection = (element: ExcalidrawElement) =>
    doBoundsIntersect(getElementBounds(element, elementsMap), selectionBounds);

  // what drawing a frame around the padded selection would take in
  return getElementsInNewFrame(
    app.scene.getNonDeletedElements(),
    newFrameElement(padBounds(selectionBounds, FRAME_PADDING)),
    elementsMap,
  ).flatMap((element) => {
    if (selected.has(element)) {
      return [];
    }
    if (!element.groupIds.length) {
      return !isElementOrBoundTextLocked(element, elementsMap) &&
        overlapsSelection(element)
        ? [element]
        : [];
    }
    // groups go in whole, along with their locked elements (as when dragged
    // into a frame)
    const group = getElementsInGroup(elementsMap, element.groupIds.at(-1)!);
    return group.some(overlapsSelection) ? group : [];
  });
};

/**
 * Wraps the selection in a new frame, along with the deselected elements
 * within it — edge to edge when it's an image.
 */
export const wrapInFrame = (
  elements: readonly ExcalidrawElement[],
  appState: AppState,
  selectedElements: NonDeletedExcalidrawElement[],
  app: AppClassProperties,
): ActionResult => {
  const elementsMap = app.scene.getNonDeletedElementsMap();
  if (
    appState.viewModeEnabled ||
    !canWrapElementsInFrame(selectedElements, elementsMap)
  ) {
    return false;
  }

  const selectionBounds = getCommonBounds(selectedElements, elementsMap);
  const children = new Set<ExcalidrawElement>([
    ...selectedElements,
    ...getElementsFramedWithSelection(selectedElements, selectionBounds, app),
  ]);
  // an image framed along with what's drawn on it keeps no margin, clipping
  // what reaches out of it
  const isImageFrame = selectedElements.some(
    (element) =>
      isImageElement(element) &&
      boundsContainBounds(
        getElementBounds(element, elementsMap),
        selectionBounds,
      ),
  );
  const frame = newFrameElement(
    isImageFrame
      ? padBounds(selectionBounds, 0)
      : padBounds(getCommonBounds([...children], elementsMap), FRAME_PADDING),
  );

  // for a selected partial group, we want to remove it from the remainder of the group
  if (appState.editingGroupId) {
    const elementsInGroup = getElementsInGroup(
      selectedElements,
      appState.editingGroupId,
    );

    for (const elementInGroup of elementsInGroup) {
      const index = elementInGroup.groupIds.indexOf(appState.editingGroupId);

      mutateElement(elementInGroup, elementsMap, {
        groupIds: elementInGroup.groupIds.slice(0, index),
      });
    }
  }

  // the frame takes the place of its lowest child, so that it stays below
  // the elements on top of it — without wedging inside any remaining live
  // frame's contiguous child block or between a container and its bound text
  const sceneElements = app.scene.getElementsIncludingDeleted();
  const movedChildIds = new Set<ExcalidrawElement["id"]>();
  for (const child of children) {
    if (isFrameLikeElement(child)) {
      continue;
    }
    movedChildIds.add(child.id);
    const boundText = getBoundTextElement(child, elementsMap);
    if (boundText && !boundText.isDeleted) {
      movedChildIds.add(boundText.id);
    }
  }

  const liveFrameIds = new Set<ExcalidrawElement["id"]>();
  for (const element of sceneElements) {
    if (!element.isDeleted && isFrameLikeElement(element)) {
      liveFrameIds.add(element.id);
    }
  }

  const frameRanges = new Map<
    ExcalidrawElement["id"],
    { start: number; end: number }
  >();
  for (let i = 0; i < sceneElements.length; i++) {
    const element = sceneElements[i];
    if (element.isDeleted || movedChildIds.has(element.id)) {
      continue;
    }
    const ownerFrameId = liveFrameIds.has(element.id)
      ? element.id
      : element.frameId && liveFrameIds.has(element.frameId)
      ? element.frameId
      : null;
    if (!ownerFrameId) {
      continue;
    }
    const range = frameRanges.get(ownerFrameId);
    if (!range) {
      frameRanges.set(ownerFrameId, { start: i, end: i });
    } else {
      range.end = i;
    }
  }

  let frameIndex = sceneElements.findIndex((element) => children.has(element));
  if (frameIndex === -1) {
    frameIndex = sceneElements.length;
  }

  let advanced = true;
  while (advanced) {
    advanced = false;
    for (const range of frameRanges.values()) {
      if (range.start < frameIndex && range.end >= frameIndex) {
        frameIndex = range.end + 1;
        advanced = true;
      }
    }
    while (frameIndex > 0 && frameIndex < sceneElements.length) {
      const curr = sceneElements[frameIndex];
      if (
        curr.isDeleted ||
        movedChildIds.has(curr.id) ||
        !isBoundToContainer(curr)
      ) {
        break;
      }
      let prevIdx = frameIndex - 1;
      while (
        prevIdx >= 0 &&
        (sceneElements[prevIdx].isDeleted ||
          movedChildIds.has(sceneElements[prevIdx].id))
      ) {
        prevIdx--;
      }
      if (prevIdx >= 0 && curr.containerId === sceneElements[prevIdx].id) {
        frameIndex++;
        advanced = true;
      } else {
        break;
      }
    }
  }

  const nextElements = addElementsToFrame(
    syncMovedIndices(
      [
        ...sceneElements.slice(0, frameIndex),
        frame,
        ...sceneElements.slice(frameIndex),
      ],
      arrayToMap([frame]),
    ),
    sceneElements.filter((element) => children.has(element)),
    frame,
  );

  return {
    elements: nextElements,
    appState: {
      ...appState,
      // dropping the line editor of a framed arrow
      ...getSelectionStateForElements(
        [frame],
        getNonDeletedElements(nextElements),
        appState,
      ),
    },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  };
};

export const canWrapElementsInFrame = (
  selectedElements: readonly ExcalidrawElement[],
  elementsMap: ElementsMap,
) =>
  selectedElements.length > 0 &&
  !selectedElements.some(
    (element) =>
      isFrameLikeElement(element) ||
      isElementOrBoundTextLocked(element, elementsMap),
  );

export const actionWrapSelectionInFrame = register({
  name: "wrapSelectionInFrame",
  label: (elements, appState, app) =>
    getFrameToUnwrap(
      app.scene.getSelectedElements(appState),
      app.scene.getNonDeletedElementsMap(),
    )
      ? "labels.removeFrame"
      : "labels.wrapSelectionInFrame",
  trackEvent: { category: "element" },
  predicate: (elements, appState, _, app) => {
    if (appState.viewModeEnabled) {
      return false;
    }
    const selectedElements = getSelectedElements(elements, appState);
    return canWrapElementsInFrame(
      selectedElements,
      app.scene.getNonDeletedElementsMap(),
    );
  },
  perform: (elements, appState, _, app) => {
    if (appState.viewModeEnabled) {
      return false;
    }
    const selectedElements = getSelectedElements(elements, appState);
    const elementsMap = app.scene.getNonDeletedElementsMap();
    // selecting all of a frame's children unwraps them instead
    const frameToUnwrap = getFrameToUnwrap(selectedElements, elementsMap);

    if (frameToUnwrap) {
      return unwrapFrame(elements, appState, frameToUnwrap, app);
    }

    if (!canWrapElementsInFrame(selectedElements, elementsMap)) {
      return false;
    }

    return wrapInFrame(elements, appState, selectedElements, app);
  },
});
