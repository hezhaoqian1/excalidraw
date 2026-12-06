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
  GroupId,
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

export const hasLockedFrameChild = (
  frameId: ExcalidrawFrameLikeElement["id"],
  elementsMap: ElementsMap,
  childrenByFrameId?: ReadonlyMap<
    ExcalidrawFrameLikeElement["id"],
    readonly NonDeletedExcalidrawElement[]
  > | null,
): boolean => {
  if (childrenByFrameId != null) {
    const frameChildren = childrenByFrameId.get(frameId);
    if (!frameChildren) {
      return false;
    }
    for (let i = 0; i < frameChildren.length; i++) {
      const child = frameChildren[i];
      if (
        child.frameId === frameId &&
        !child.isDeleted &&
        elementsMap.get(child.id) === child &&
        isElementOrBoundTextLocked(child, elementsMap)
      ) {
        return true;
      }
    }
    return false;
  }
  for (const child of elementsMap.values()) {
    if (
      child.frameId === frameId &&
      !child.isDeleted &&
      isElementOrBoundTextLocked(child, elementsMap)
    ) {
      return true;
    }
  }
  return false;
};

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

    const isLiveSceneElements =
      elements === app.scene.getElementsIncludingDeleted();
    const nonDeletedElements = isLiveSceneElements
      ? app.scene.getNonDeletedElements()
      : getNonDeletedElements(elements);
    const liveElementsMap = isLiveSceneElements
      ? app.scene.getNonDeletedElementsMap()
      : undefined;
    const childrenByFrameId =
      isLiveSceneElements &&
      liveElementsMap !== undefined &&
      nonDeletedElements.length === liveElementsMap.size &&
      typeof app.scene.getNonDeletedChildrenByFrameId === "function"
        ? app.scene.getNonDeletedChildrenByFrameId()
        : null;
    const elementsInFrame: NonDeletedExcalidrawElement[] = [];
    if (childrenByFrameId !== null && liveElementsMap !== undefined) {
      const children = childrenByFrameId.get(selectedElement.id);
      if (children) {
        for (let i = 0; i < children.length; i++) {
          const element = children[i];
          if (
            !element.isDeleted &&
            element.frameId === selectedElement.id &&
            liveElementsMap.get(element.id) === element &&
            !isBoundToContainer(element) &&
            !element.locked
          ) {
            elementsInFrame.push(element);
          }
        }
      }
    } else {
      for (let i = 0; i < nonDeletedElements.length; i++) {
        const element = nonDeletedElements[i];
        if (
          element.frameId === selectedElement.id &&
          !isBoundToContainer(element) &&
          !element.locked
        ) {
          elementsInFrame.push(element);
        }
      }
    }

    return {
      elements,
      appState: {
        ...appState,
        ...getSelectionStateForElements(
          elementsInFrame,
          nonDeletedElements,
          {
            ...appState,
            editingGroupId: null,
          },
          undefined,
          liveElementsMap,
          isLiveSceneElements ? app.scene : undefined,
        ),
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
    if (!isFrameLikeElement(selectedElement) || selectedElement.locked) {
      return false;
    }
    const elementsMap = app.scene.getNonDeletedElementsMap();
    const isLiveSceneElements =
      elements === app.scene.getElementsIncludingDeleted();
    const childrenByFrameId =
      app.scene.getNonDeletedElements().length === elementsMap.size &&
      typeof app.scene.getNonDeletedChildrenByFrameId === "function"
        ? app.scene.getNonDeletedChildrenByFrameId()
        : null;

    if (
      hasLockedFrameChild(selectedElement.id, elementsMap, childrenByFrameId)
    ) {
      return false;
    }

    let precomputedElementsInFrame:
      | readonly NonDeletedExcalidrawElement[]
      | undefined;
    if (isLiveSceneElements && childrenByFrameId !== null) {
      const indexed = childrenByFrameId.get(selectedElement.id);
      if (!indexed || indexed.length === 0) {
        precomputedElementsInFrame = [];
      } else {
        const verified: NonDeletedExcalidrawElement[] = [];
        for (let i = 0; i < indexed.length; i++) {
          const child = indexed[i];
          if (
            !child.isDeleted &&
            child.frameId === selectedElement.id &&
            elementsMap.get(child.id) === child
          ) {
            verified.push(child);
          }
        }
        precomputedElementsInFrame = verified;
      }
    }

    return {
      elements: removeAllElementsFromFrame(
        elements,
        selectedElement,
        isLiveSceneElements
          ? app.scene.getElementsMapIncludingDeleted()
          : undefined,
        precomputedElementsInFrame,
        isLiveSceneElements ? app.scene : undefined,
      ),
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
    const elementsMap = app.scene.getNonDeletedElementsMap();
    const childrenByFrameId =
      app.scene.getNonDeletedElements().length === elementsMap.size &&
      typeof app.scene.getNonDeletedChildrenByFrameId === "function"
        ? app.scene.getNonDeletedChildrenByFrameId()
        : null;
    return !hasLockedFrameChild(
      selectedElement.id,
      elementsMap,
      childrenByFrameId,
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
  childrenByFrameId?:
    | ReadonlyMap<
        ExcalidrawFrameLikeElement["id"],
        readonly NonDeletedExcalidrawElement[]
      >
    | (() => ReadonlyMap<
        ExcalidrawFrameLikeElement["id"],
        readonly NonDeletedExcalidrawElement[]
      > | null)
    | null,
): ExcalidrawFrameLikeElement | null => {
  let selectedFrame: ExcalidrawFrameLikeElement | null = null;
  let firstNonBoundFrameId: ExcalidrawElement["frameId"] = null;
  let hasNonBound = false;

  for (let i = 0; i < selectedElements.length; i++) {
    const element = selectedElements[i];
    if (isBoundToContainer(element)) {
      continue;
    }
    if (!hasNonBound) {
      hasNonBound = true;
      firstNonBoundFrameId = element.frameId;
    }
    if (isFrameLikeElement(element)) {
      if (selectedFrame !== null) {
        return null;
      }
      selectedFrame = element;
    }
  }

  if (!hasNonBound) {
    return null;
  }

  const frameId = selectedFrame ? selectedFrame.id : firstNonBoundFrameId;
  const frame = frameId ? elementsMap.get(frameId) : null;
  if (!frame || frame.isDeleted || frame.locked || !isFrameLikeElement(frame)) {
    return null;
  }

  // Validate selection shape before touching the full scene map.
  let selectedChildrenCount = 0;
  for (let i = 0; i < selectedElements.length; i++) {
    const element = selectedElements[i];
    if (isBoundToContainer(element)) {
      continue;
    }
    if (element.frameId === frame.id) {
      selectedChildrenCount++;
    } else if (!selectedFrame || element !== selectedFrame) {
      return null;
    }
  }

  // Single zero-allocation pass checking both locked children and (when no
  // frame itself is selected) whether all non-bound children are selected,
  // exiting early as soon as either invariant fails.
  let liveNonBoundChildCount = 0;
  const resolvedChildrenByFrameId =
    typeof childrenByFrameId === "function"
      ? childrenByFrameId()
      : childrenByFrameId;
  if (resolvedChildrenByFrameId != null) {
    const indexedChildren = resolvedChildrenByFrameId.get(frame.id);
    if (indexedChildren) {
      for (let i = 0; i < indexedChildren.length; i++) {
        const child = indexedChildren[i];
        if (
          child.frameId !== frame.id ||
          child.isDeleted ||
          elementsMap.get(child.id) !== child
        ) {
          continue;
        }
        if (isElementOrBoundTextLocked(child, elementsMap)) {
          return null;
        }
        if (!selectedFrame && !isBoundToContainer(child)) {
          liveNonBoundChildCount++;
          if (liveNonBoundChildCount > selectedChildrenCount) {
            return null;
          }
        }
      }
    }
  } else {
    for (const child of elementsMap.values()) {
      if (child.frameId !== frame.id || child.isDeleted) {
        continue;
      }
      if (isElementOrBoundTextLocked(child, elementsMap)) {
        return null;
      }
      if (!selectedFrame && !isBoundToContainer(child)) {
        liveNonBoundChildCount++;
        if (liveNonBoundChildCount > selectedChildrenCount) {
          return null;
        }
      }
    }
  }

  if (selectedFrame) {
    return frame;
  }

  return liveNonBoundChildCount === selectedChildrenCount ? frame : null;
};

/** removes the frame, keeping its children selected in its place */
export const unwrapFrame = (
  elements: readonly ExcalidrawElement[],
  appState: AppState,
  frame: ExcalidrawFrameLikeElement,
  app: AppClassProperties,
): ActionResult => {
  const elementsMap = app.scene.getNonDeletedElementsMap();
  const isLiveSceneElements =
    elements === app.scene.getElementsIncludingDeleted();
  const childrenByFrameId =
    isLiveSceneElements &&
    typeof app.scene.hasNonDeletedChildrenByFrameIdCache === "function" &&
    app.scene.hasNonDeletedChildrenByFrameIdCache()
      ? app.scene.getNonDeletedChildrenByFrameId()
      : null;
  if (
    appState.viewModeEnabled ||
    frame.isDeleted ||
    frame.locked ||
    hasLockedFrameChild(frame.id, elementsMap, childrenByFrameId)
  ) {
    return false;
  }

  const preNonDeletedElements = isLiveSceneElements
    ? app.scene.getNonDeletedElements()
    : getNonDeletedElements(elements);
  const children: NonDeletedExcalidrawElement[] = [];
  if (childrenByFrameId != null) {
    const indexedChildren = childrenByFrameId.get(frame.id);
    if (indexedChildren) {
      for (let i = 0; i < indexedChildren.length; i++) {
        const el = indexedChildren[i];
        if (!el.isDeleted && el.frameId === frame.id) {
          children.push(el);
        }
      }
    }
  } else {
    for (let i = 0; i < preNonDeletedElements.length; i++) {
      const el = preNonDeletedElements[i];
      if (!el.isDeleted && el.frameId === frame.id) {
        children.push(el);
      }
    }
  }

  const liveAllMap = isLiveSceneElements
    ? app.scene.getElementsMapIncludingDeleted()
    : undefined;
  const framePreIdx =
    isLiveSceneElements &&
    childrenByFrameId !== null &&
    elements.length === preNonDeletedElements.length &&
    elements.length === liveAllMap!.size
      ? preNonDeletedElements.indexOf(frame as NonDeletedExcalidrawElement)
      : -1;

  removeAllElementsFromFrame(elements, frame, liveAllMap, children);
  app.scene.mutateElement(frame, { isDeleted: true });
  fixBindingsAfterDeletion(
    elements,
    [frame],
    isLiveSceneElements ? app.scene : undefined,
  );

  let nextNonDeleted: readonly NonDeletedExcalidrawElement[];
  if (framePreIdx !== -1 && preNonDeletedElements[framePreIdx] === frame) {
    const sliced = preNonDeletedElements.slice();
    sliced.splice(framePreIdx, 1);
    nextNonDeleted = sliced;
  } else {
    nextNonDeleted = getNonDeletedElements(elements);
  }

  return {
    elements,
    appState: {
      ...appState,
      ...getSelectionStateForElements(
        children,
        nextNonDeleted,
        { ...appState, editingGroupId: null },
        undefined,
        isLiveSceneElements ? elementsMap : undefined,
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
  const nonDeletedElements = app.scene.getNonDeletedElements();
  const elementsMap = app.scene.getNonDeletedElementsMap();
  const selected = new Set<ExcalidrawElement>(selectedElements);
  const overlapsSelection = (element: ExcalidrawElement) =>
    doBoundsIntersect(getElementBounds(element, elementsMap), selectionBounds);

  const hasNoInPlaceDeleted =
    typeof app.scene.hasInPlaceIsDeleted !== "function" ||
    !app.scene.hasInPlaceIsDeleted();
  let cachedElementsByGroupId:
    | ReadonlyMap<GroupId, readonly NonDeletedExcalidrawElement[]>
    | null
    | undefined;
  const getElementsByGroupId = () => {
    if (cachedElementsByGroupId === undefined) {
      cachedElementsByGroupId =
        hasNoInPlaceDeleted &&
        nonDeletedElements.length === elementsMap.size &&
        typeof app.scene.hasNonDeletedElementsByGroupIdCache === "function" &&
        app.scene.hasNonDeletedElementsByGroupIdCache() &&
        typeof app.scene.getNonDeletedElementsByGroupId === "function"
          ? app.scene.getNonDeletedElementsByGroupId()
          : null;
    }
    return cachedElementsByGroupId;
  };
  const framesLikes =
    hasNoInPlaceDeleted &&
    typeof app.scene.getNonDeletedFramesLikes === "function"
      ? app.scene.getNonDeletedFramesLikes()
      : undefined;

  // what drawing a frame around the padded selection would take in
  const candidates = getElementsInNewFrame(
    nonDeletedElements,
    newFrameElement(padBounds(selectionBounds, FRAME_PADDING)),
    elementsMap,
    {
      framesLikes,
      getElementsByGroupId,
    },
  );

  let candidateGroupIds: Set<string> | null = null;
  for (let i = 0; i < candidates.length; i++) {
    const element = candidates[i];
    if (!selected.has(element) && element.groupIds.length > 0) {
      if (candidateGroupIds === null) {
        candidateGroupIds = new Set();
      }
      candidateGroupIds.add(element.groupIds[element.groupIds.length - 1]);
    }
  }

  // Resolve candidate outermost groups via Scene group index when available,
  // falling back to a single O(N) pass over `elementsMap.values()`.
  let groupMembersById: Map<string, NonDeletedExcalidrawElement[]> | null =
    null;
  if (candidateGroupIds !== null) {
    const indexedByGroup = getElementsByGroupId();
    groupMembersById = new Map();
    if (indexedByGroup !== null) {
      for (const gid of candidateGroupIds) {
        const bucket = indexedByGroup.get(gid as GroupId);
        if (!bucket || bucket.length === 0) {
          continue;
        }
        const members: NonDeletedExcalidrawElement[] = [];
        for (let i = 0; i < bucket.length; i++) {
          const el = bucket[i];
          if (
            !el.isDeleted &&
            elementsMap.get(el.id) === el &&
            el.groupIds.includes(gid as GroupId)
          ) {
            members.push(el);
          }
        }
        if (members.length > 0) {
          groupMembersById.set(gid, members);
        }
      }
    } else {
      for (const el of elementsMap.values()) {
        const groupIds = el.groupIds;
        for (let g = 0; g < groupIds.length; g++) {
          const gid = groupIds[g];
          if (candidateGroupIds.has(gid)) {
            let members = groupMembersById.get(gid);
            if (!members) {
              members = [];
              groupMembersById.set(gid, members);
            }
            members.push(el);
          }
        }
      }
    }
  }

  const result: ExcalidrawElement[] = [];
  let processedGroupIds: Set<string> | null = null;
  for (let i = 0; i < candidates.length; i++) {
    const element = candidates[i];
    if (selected.has(element)) {
      continue;
    }
    if (element.groupIds.length === 0) {
      if (
        !isElementOrBoundTextLocked(element, elementsMap) &&
        overlapsSelection(element)
      ) {
        result.push(element);
      }
      continue;
    }
    const outermostGroupId = element.groupIds[element.groupIds.length - 1];
    if (processedGroupIds !== null && processedGroupIds.has(outermostGroupId)) {
      continue;
    }
    if (processedGroupIds === null) {
      processedGroupIds = new Set();
    }
    processedGroupIds.add(outermostGroupId);

    // groups go in whole, along with their locked elements (as when dragged
    // into a frame)
    const group = groupMembersById?.get(outermostGroupId);
    if (group && group.some(overlapsSelection)) {
      for (let j = 0; j < group.length; j++) {
        result.push(group[j]);
      }
    }
  }
  return result;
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

  // Single pass over `sceneElements` collecting live `frameRanges`, the first
  // child index (`frameIndex`), and `orderedChildren` (replacing 3 separate
  // 10k passes).
  const frameRanges = new Map<
    ExcalidrawElement["id"],
    { start: number; end: number }
  >();
  let frameIndex = -1;
  const orderedChildren: ExcalidrawElement[] = [];
  for (let i = 0; i < sceneElements.length; i++) {
    const element = sceneElements[i];
    if (children.has(element)) {
      if (frameIndex === -1) {
        frameIndex = i;
      }
      orderedChildren.push(element);
    }
    if (element.isDeleted || movedChildIds.has(element.id)) {
      continue;
    }
    let ownerFrameId: ExcalidrawElement["id"] | null = null;
    if (isFrameLikeElement(element)) {
      ownerFrameId = element.id;
    } else if (element.frameId) {
      const parentFrame = elementsMap.get(element.frameId);
      if (parentFrame && isFrameLikeElement(parentFrame)) {
        ownerFrameId = element.frameId;
      }
    }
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

  if (frameIndex === -1) {
    frameIndex = sceneElements.length;
  }

  let advanced = true;
  while (advanced) {
    advanced = false;
    if (frameRanges.size > 0) {
      for (const range of frameRanges.values()) {
        if (range.start < frameIndex && range.end >= frameIndex) {
          frameIndex = range.end + 1;
          advanced = true;
        }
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

  const elementsWithFrame = new Array<ExcalidrawElement>(
    sceneElements.length + 1,
  );
  for (let i = 0; i < frameIndex; i++) {
    elementsWithFrame[i] = sceneElements[i];
  }
  elementsWithFrame[frameIndex] = frame;
  for (let i = frameIndex; i < sceneElements.length; i++) {
    elementsWithFrame[i + 1] = sceneElements[i];
  }

  // `addElementsToFrame` only reads `elementsMap` for `orderedChildren` & their
  // bound text (never `frame.id`), so reusing `app.scene.getElementsMapIncludingDeleted()`
  // skips a 10k `arrayToMap(elementsWithFrame)` rebuild on every wrapInFrame!
  const nextElements = addElementsToFrame(
    syncMovedIndices(elementsWithFrame, arrayToMap([frame])),
    orderedChildren,
    frame,
    app.scene.getElementsMapIncludingDeleted(),
    typeof app.scene.getFramesIncludingDeleted === "function"
      ? app.scene.getFramesIncludingDeleted()
      : undefined,
  );

  const hasNoDeletedSource =
    sceneElements.length === app.scene.getNonDeletedElements().length &&
    (typeof app.scene.hasInPlaceIsDeleted !== "function" ||
      !app.scene.hasInPlaceIsDeleted());

  const frameSelectionMap = new Map<ExcalidrawElement["id"], ExcalidrawElement>(
    [[frame.id, frame]],
  );

  return {
    elements: nextElements,
    appState: {
      ...appState,
      // dropping the line editor of a framed arrow
      ...getSelectionStateForElements(
        [frame],
        hasNoDeletedSource
          ? (nextElements as readonly NonDeletedExcalidrawElement[])
          : getNonDeletedElements(nextElements),
        appState,
        undefined,
        frameSelectionMap,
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
  label: (elements, appState, app) => {
    const elementsMap = app.scene.getNonDeletedElementsMap();
    const getChildrenByFrameId = () =>
      app.scene.getNonDeletedElements().length === elementsMap.size &&
      typeof app.scene.getNonDeletedChildrenByFrameId === "function"
        ? app.scene.getNonDeletedChildrenByFrameId()
        : null;
    return getFrameToUnwrap(
      app.scene.getSelectedElements(appState),
      elementsMap,
      getChildrenByFrameId,
    )
      ? "labels.removeFrame"
      : "labels.wrapSelectionInFrame";
  },
  trackEvent: { category: "element" },
  predicate: (elements, appState, _, app) => {
    if (appState.viewModeEnabled) {
      return false;
    }
    const selectedElements =
      elements === app.scene.getElementsIncludingDeleted()
        ? app.scene.getSelectedElements(appState)
        : getSelectedElements(elements, appState);
    return canWrapElementsInFrame(
      selectedElements,
      app.scene.getNonDeletedElementsMap(),
    );
  },
  perform: (elements, appState, _, app) => {
    if (appState.viewModeEnabled) {
      return false;
    }
    const selectedElements =
      elements === app.scene.getElementsIncludingDeleted()
        ? app.scene.getSelectedElements(appState)
        : getSelectedElements(elements, appState);
    const elementsMap = app.scene.getNonDeletedElementsMap();
    const getChildrenByFrameId = () =>
      app.scene.getNonDeletedElements().length === elementsMap.size &&
      typeof app.scene.getNonDeletedChildrenByFrameId === "function"
        ? app.scene.getNonDeletedChildrenByFrameId()
        : null;
    // selecting all of a frame's children unwraps them instead
    const frameToUnwrap = getFrameToUnwrap(
      selectedElements,
      elementsMap,
      getChildrenByFrameId,
    );

    if (frameToUnwrap) {
      return unwrapFrame(elements, appState, frameToUnwrap, app);
    }

    if (!canWrapElementsInFrame(selectedElements, elementsMap)) {
      return false;
    }

    return wrapInFrame(elements, appState, selectedElements, app);
  },
});
