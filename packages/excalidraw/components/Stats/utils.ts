import { pointFrom, pointRotateRads } from "@excalidraw/math";

import {
  getBoundTextElement,
  getNonDeletedElements,
  isArrowElement,
  isBindingElement,
  unbindBindingElement,
  updateBoundElements,
} from "@excalidraw/element";
import { isFrameLikeElement } from "@excalidraw/element";

import { getSelectedGroupIds, getElementsInGroup } from "@excalidraw/element";

import { getFrameChildren } from "@excalidraw/element";

import {
  getFrameArrowIdsToReattach,
  moveFrameArrows,
  removeArrowsWithoutEndInFrame,
} from "@excalidraw/element";
import { DRAGGING_THRESHOLD } from "@excalidraw/common";

import type { Radians } from "@excalidraw/math";

import type {
  ElementsMap,
  ExcalidrawElement,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";

import type { RenderEnvironment, Scene } from "@excalidraw/element";

import {
  isElementEffectivelyLocked,
  isElementOrBoundTextLocked,
} from "../../actions/actionDeleteSelected";

import type { AppState } from "../../types";

export type StatsInputProperty =
  | "x"
  | "y"
  | "width"
  | "height"
  | "angle"
  | "fontSize"
  | "gridStep";

export const SMALLEST_DELTA = 0.01;
export const STEP_SIZE = 10;

export const isStatsElementLocked = (
  element: ExcalidrawElement,
  elementsMap?: ReadonlyMap<ExcalidrawElement["id"], ExcalidrawElement>,
): boolean => {
  if (!elementsMap) {
    return element.locked;
  }
  if (isElementOrBoundTextLocked(element, elementsMap)) {
    return true;
  }
  if (isFrameLikeElement(element)) {
    for (const child of elementsMap.values()) {
      if (
        !child.isDeleted &&
        child.frameId === element.id &&
        isElementOrBoundTextLocked(child, elementsMap)
      ) {
        return true;
      }
    }
  }
  return false;
};

export const isPropertyEditable = (
  element: ExcalidrawElement,
  property: keyof ExcalidrawElement,
  elementsMap?: ReadonlyMap<ExcalidrawElement["id"], ExcalidrawElement>,
) => {
  if (isStatsElementLocked(element, elementsMap)) {
    return false;
  }
  if (property === "angle" && isFrameLikeElement(element)) {
    return false;
  }
  return true;
};

export const getStepSizedValue = (value: number, stepSize: number) => {
  const v = value + stepSize / 2;
  return v - (v % stepSize);
};

export type AtomicUnit = Record<string, true>;
export const getElementsInAtomicUnit = (
  atomicUnit: AtomicUnit,
  elementsMap: ElementsMap,
  originalElementsMap?: ElementsMap,
) => {
  return Object.keys(atomicUnit)
    .map((id) => ({
      original: (originalElementsMap ?? elementsMap).get(id),
      latest: elementsMap.get(id),
    }))
    .filter((el) => el.original !== undefined && el.latest !== undefined) as {
    original: NonDeletedExcalidrawElement;
    latest: NonDeletedExcalidrawElement;
  }[];
};

export const newOrigin = (
  x1: number,
  y1: number,
  w1: number,
  h1: number,
  w2: number,
  h2: number,
  angle: number,
) => {
  /**
   * The formula below is the result of solving
   *   rotate(x1, y1, cx1, cy1, angle) = rotate(x2, y2, cx2, cy2, angle)
   * where rotate is the function defined in math.ts
   *
   * This is so that the new origin (x2, y2),
   * when rotated against the new center (cx2, cy2),
   * coincides with (x1, y1) rotated against (cx1, cy1)
   *
   * The reason for doing this computation is so the element's top left corner
   * on the canvas remains fixed after any changes in its dimension.
   */

  return {
    x:
      x1 +
      (w1 - w2) / 2 +
      ((w2 - w1) / 2) * Math.cos(angle) +
      ((h1 - h2) / 2) * Math.sin(angle),
    y:
      y1 +
      (h1 - h2) / 2 +
      ((w2 - w1) / 2) * Math.sin(angle) +
      ((h2 - h1) / 2) * Math.cos(angle),
  };
};

export interface MoveTarget {
  originalElement: NonDeletedExcalidrawElement;
  newTopLeftX: number;
  newTopLeftY: number;
}

export const moveElementsWithBindings = (
  targets: readonly MoveTarget[],
  scene: Scene,
  _appState: AppState,
  originalElementsMap: ElementsMap,
  shouldInformMutation = true,
  /** measures the labels of the bound arrows the move moves */
  renderEnvironment?: RenderEnvironment,
) => {
  const elementsMap = scene.getNonDeletedElementsMap();

  const validTargets: {
    originalElement: NonDeletedExcalidrawElement;
    latestElement: NonDeletedExcalidrawElement;
    topLeftX: number;
    topLeftY: number;
    changeInX: number;
    changeInY: number;
    newTopLeftX: number;
    newTopLeftY: number;
    cx: number;
    cy: number;
  }[] = [];
  const rootMovedIds = new Set<ExcalidrawElement["id"]>();
  const deltaById = new Map<
    ExcalidrawElement["id"],
    { dx: number; dy: number }
  >();

  for (const target of targets) {
    const orig = target.originalElement;
    const latestElement = elementsMap.get(orig.id);
    if (!latestElement || isStatsElementLocked(latestElement, elementsMap)) {
      continue;
    }
    const cx = orig.x + orig.width / 2;
    const cy = orig.y + orig.height / 2;
    const [topLeftX, topLeftY] = pointRotateRads(
      pointFrom(orig.x, orig.y),
      pointFrom(cx, cy),
      orig.angle,
    );
    const changeInX = target.newTopLeftX - topLeftX;
    const changeInY = target.newTopLeftY - topLeftY;

    validTargets.push({
      originalElement: orig,
      latestElement,
      topLeftX,
      topLeftY,
      changeInX,
      changeInY,
      newTopLeftX: target.newTopLeftX,
      newTopLeftY: target.newTopLeftY,
      cx,
      cy,
    });
    rootMovedIds.add(latestElement.id);
    deltaById.set(latestElement.id, { dx: changeInX, dy: changeInY });
  }

  if (validTargets.length === 0) {
    return;
  }

  const frameChildrenByFrameId = new Map<
    ExcalidrawElement["id"],
    {
      originalChildren: readonly NonDeletedExcalidrawElement[];
      frameArrowIds: ReadonlySet<ExcalidrawElement["id"]>;
    }
  >();

  for (const item of validTargets) {
    if (isFrameLikeElement(item.originalElement)) {
      const originalChildren = getNonDeletedElements(
        getFrameChildren(originalElementsMap, item.originalElement.id),
      );
      for (const child of originalChildren) {
        const latestChild = elementsMap.get(child.id);
        if (
          !deltaById.has(child.id) &&
          latestChild &&
          !isElementOrBoundTextLocked(latestChild, elementsMap)
        ) {
          deltaById.set(child.id, { dx: item.changeInX, dy: item.changeInY });
        }
      }
      frameChildrenByFrameId.set(item.originalElement.id, {
        originalChildren,
        frameArrowIds: new Set(),
      });
    }
  }

  const allFrameArrowIds = new Set<ExcalidrawElement["id"]>();
  const allFrameArrowLatestElements: NonDeletedExcalidrawElement[] = [];
  for (const item of validTargets) {
    const frameInfo = frameChildrenByFrameId.get(item.originalElement.id);
    if (!frameInfo) {
      continue;
    }
    const coMovedWithFrame: NonDeletedExcalidrawElement[] = [];
    const coMovedIds = new Set<ExcalidrawElement["id"]>();
    const addCoMoved = (el: NonDeletedExcalidrawElement) => {
      if (!coMovedIds.has(el.id)) {
        coMovedIds.add(el.id);
        coMovedWithFrame.push(el);
      }
    };
    addCoMoved(item.originalElement);
    for (const child of frameInfo.originalChildren) {
      const childDelta = deltaById.get(child.id);
      if (
        childDelta &&
        Math.abs(childDelta.dx - item.changeInX) < SMALLEST_DELTA &&
        Math.abs(childDelta.dy - item.changeInY) < SMALLEST_DELTA
      ) {
        addCoMoved(child);
      }
    }
    for (const other of validTargets) {
      if (
        Math.abs(other.changeInX - item.changeInX) < SMALLEST_DELTA &&
        Math.abs(other.changeInY - item.changeInY) < SMALLEST_DELTA
      ) {
        addCoMoved(other.originalElement);
        const otherFrame = frameChildrenByFrameId.get(other.originalElement.id);
        if (otherFrame) {
          for (const otherChild of otherFrame.originalChildren) {
            addCoMoved(otherChild);
          }
        }
      }
    }
    const frameArrowIds = new Set<ExcalidrawElement["id"]>();
    for (const arrowId of getFrameArrowIdsToReattach(coMovedWithFrame)) {
      const latestArrow = elementsMap.get(arrowId);
      if (
        originalElementsMap.get(arrowId)?.frameId === item.originalElement.id &&
        latestArrow &&
        !isElementOrBoundTextLocked(latestArrow, elementsMap)
      ) {
        frameArrowIds.add(arrowId);
        if (!allFrameArrowIds.has(arrowId)) {
          allFrameArrowIds.add(arrowId);
          allFrameArrowLatestElements.push(latestArrow);
        }
      }
    }
    frameInfo.frameArrowIds = frameArrowIds;
  }

  // Pass 1: translate all moved elements, unbinding live arrows only from
  // stationary targets and deferring arrows whose targets move non-uniformly
  // so Pass 2 re-routes them cleanly.
  const movedLatestElements: NonDeletedExcalidrawElement[] = [];
  const movedLatestSet = new Set<ExcalidrawElement["id"]>();
  const addMoved = (el: NonDeletedExcalidrawElement) => {
    if (!movedLatestSet.has(el.id)) {
      movedLatestSet.add(el.id);
      movedLatestElements.push(el);
    }
  };
  let didMutate = false;

  for (const item of validTargets) {
    const {
      originalElement,
      latestElement,
      topLeftX,
      topLeftY,
      changeInX,
      changeInY,
      newTopLeftX,
      newTopLeftY,
      cx,
      cy,
    } = item;

    if (allFrameArrowIds.has(latestElement.id)) {
      continue;
    }

    if (
      isBindingElement(latestElement) &&
      (latestElement.startBinding || latestElement.endBinding)
    ) {
      const startDelta = latestElement.startBinding
        ? deltaById.get(latestElement.startBinding.elementId)
        : undefined;
      const endDelta = latestElement.endBinding
        ? deltaById.get(latestElement.endBinding.elementId)
        : undefined;

      const startMovesDifferently =
        startDelta !== undefined &&
        (Math.abs(startDelta.dx - changeInX) >= SMALLEST_DELTA ||
          Math.abs(startDelta.dy - changeInY) >= SMALLEST_DELTA);
      const endMovesDifferently =
        endDelta !== undefined &&
        (Math.abs(endDelta.dx - changeInX) >= SMALLEST_DELTA ||
          Math.abs(endDelta.dy - changeInY) >= SMALLEST_DELTA);

      if (startMovesDifferently || endMovesDifferently) {
        // Endpoints moved with different deltas (e.g. aligning ungrouped elements
        // to the same X/Y): let Pass 2 updateBoundElements re-route this arrow.
        continue;
      }

      const startIsStationary =
        Boolean(latestElement.startBinding) && startDelta === undefined;
      const endIsStationary =
        Boolean(latestElement.endBinding) && endDelta === undefined;

      if (startIsStationary || endIsStationary) {
        if (
          validTargets.length === 1 &&
          Math.abs(newTopLeftX - topLeftX) < DRAGGING_THRESHOLD &&
          Math.abs(newTopLeftY - topLeftY) < DRAGGING_THRESHOLD
        ) {
          continue;
        }
        if (startIsStationary) {
          unbindBindingElement(latestElement, "start", scene, {
            informMutation: false,
          });
          didMutate = true;
        }
        if (endIsStationary) {
          unbindBindingElement(latestElement, "end", scene, {
            informMutation: false,
          });
          didMutate = true;
        }
      }
    }

    const [x, y] = pointRotateRads(
      pointFrom(newTopLeftX, newTopLeftY),
      pointFrom(cx + changeInX, cy + changeInY),
      -originalElement.angle as Radians,
    );

    scene.mutateElement(
      latestElement,
      { x, y },
      { informMutation: false, isDragging: false },
    );
    didMutate = true;
    addMoved(latestElement);

    const boundTextElement = getBoundTextElement(
      originalElement,
      originalElementsMap,
    );
    if (boundTextElement && !rootMovedIds.has(boundTextElement.id)) {
      const latestBoundTextElement = elementsMap.get(boundTextElement.id);
      if (
        latestBoundTextElement &&
        !isElementEffectivelyLocked(latestBoundTextElement, elementsMap)
      ) {
        scene.mutateElement(
          latestBoundTextElement,
          {
            x: boundTextElement.x + changeInX,
            y: boundTextElement.y + changeInY,
          },
          { informMutation: false, isDragging: false },
        );
        addMoved(latestBoundTextElement);
      }
    }

    const frameInfo = frameChildrenByFrameId.get(originalElement.id);
    if (frameInfo) {
      for (const child of frameInfo.originalChildren) {
        const latestChildElement = elementsMap.get(child.id);

        // moved with their frame once the rest has (below)
        if (
          !latestChildElement ||
          isElementOrBoundTextLocked(latestChildElement, elementsMap) ||
          allFrameArrowIds.has(child.id) ||
          rootMovedIds.has(child.id)
        ) {
          continue;
        }

        const childCX = child.x + child.width / 2;
        const childCY = child.y + child.height / 2;
        const [childTopLeftX, childTopLeftY] = pointRotateRads(
          pointFrom(child.x, child.y),
          pointFrom(childCX, childCY),
          child.angle,
        );

        const childNewTopLeftX = Math.round(childTopLeftX + changeInX);
        const childNewTopLeftY = Math.round(childTopLeftY + changeInY);

        const [childX, childY] = pointRotateRads(
          pointFrom(childNewTopLeftX, childNewTopLeftY),
          pointFrom(childCX + changeInX, childCY + changeInY),
          -child.angle as Radians,
        );

        scene.mutateElement(
          latestChildElement,
          { x: childX, y: childY },
          { informMutation: false, isDragging: false },
        );
        addMoved(latestChildElement);

        const childBoundText = getBoundTextElement(child, originalElementsMap);
        if (
          childBoundText &&
          childBoundText.frameId !== originalElement.id &&
          !rootMovedIds.has(childBoundText.id)
        ) {
          const latestChildBoundText = elementsMap.get(childBoundText.id);
          if (
            latestChildBoundText &&
            !isElementEffectivelyLocked(latestChildBoundText, elementsMap)
          ) {
            scene.mutateElement(
              latestChildBoundText,
              {
                x: childBoundText.x + changeInX,
                y: childBoundText.y + changeInY,
              },
              { informMutation: false, isDragging: false },
            );
            addMoved(latestChildBoundText);
          }
        }
      }
    }
  }

  // Pass 2: re-route bound arrows attached to moved non-arrow elements once
  // against settled coordinates, then move frame arrows and update frame membership.
  const simultaneouslyUpdated =
    allFrameArrowLatestElements.length > 0
      ? [...movedLatestElements, ...allFrameArrowLatestElements]
      : movedLatestElements;
  const updatedArrowIds = new Set<ExcalidrawElement["id"]>();
  for (const latest of movedLatestElements) {
    if (!isArrowElement(latest)) {
      if (
        updateBoundElements(latest, scene, {
          simultaneouslyUpdated,
          renderEnvironment,
          informMutation: false,
          updatedArrowIds,
        })
      ) {
        didMutate = true;
      }
    }
  }

  for (const item of validTargets) {
    const frameInfo = frameChildrenByFrameId.get(item.originalElement.id);
    if (frameInfo && frameInfo.frameArrowIds.size > 0) {
      if (
        moveFrameArrows(
          frameInfo.frameArrowIds,
          { x: item.changeInX, y: item.changeInY },
          scene,
          {
            originalElements: originalElementsMap,
            renderEnvironment,
            informMutation: false,
          },
        )
      ) {
        didMutate = true;
      }
    }
  }

  // a moved arrow's ends may have left its frame
  removeArrowsWithoutEndInFrame(
    simultaneouslyUpdated,
    scene.getNonDeletedElementsMap(),
  );

  if (shouldInformMutation && didMutate) {
    scene.triggerUpdate();
  }
};

export const moveElement = (
  newTopLeftX: number,
  newTopLeftY: number,
  originalElement: NonDeletedExcalidrawElement,
  scene: Scene,
  appState: AppState,
  originalElementsMap: ElementsMap,
  shouldInformMutation = true,
  /** measures the labels of the bound arrows the move moves */
  renderEnvironment?: RenderEnvironment,
) => {
  moveElementsWithBindings(
    [{ originalElement, newTopLeftX, newTopLeftY }],
    scene,
    appState,
    originalElementsMap,
    shouldInformMutation,
    renderEnvironment,
  );
};

export const getAtomicUnits = (
  targetElements: readonly ExcalidrawElement[],
  appState: AppState,
) => {
  const selectedGroupIds = getSelectedGroupIds(appState);
  const groupedElementIds = new Set<ExcalidrawElement["id"]>();
  const _atomicUnits: AtomicUnit[] = [];

  for (const gid of selectedGroupIds) {
    if (gid === appState.editingGroupId) {
      continue;
    }
    const elementsInGroup = getElementsInGroup(targetElements, gid);
    if (elementsInGroup.length === 0) {
      continue;
    }
    const unit: AtomicUnit = {};
    for (const el of elementsInGroup) {
      unit[el.id] = true;
      groupedElementIds.add(el.id);
    }
    _atomicUnits.push(unit);
  }

  for (const el of targetElements) {
    if (!groupedElementIds.has(el.id)) {
      _atomicUnits.push({
        [el.id]: true,
      });
    }
  }

  return _atomicUnits;
};
