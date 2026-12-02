import { arrayToMap } from "@excalidraw/common";

import type { AppState } from "@excalidraw/excalidraw/types";

import { unbindBindingElement, updateBoundElements } from "./binding";
import { getCommonBoundingBox, getElementBounds } from "./bounds";
import { getSelectedElementsByGroup } from "./groups";
import {
  isArrowElement,
  isBindableElement,
  isLinearElement,
  isTextElement,
} from "./typeChecks";

import { isNonDeletedElement } from ".";

import type { BoundingBox } from "./bounds";
import type { RenderEnvironment } from "./renderEnvironment";
import type { Scene } from "./Scene";

import type {
  ElementsMap,
  ExcalidrawArrowElement,
  ExcalidrawElement,
  NonDeletedExcalidrawElement,
} from "./types";

export interface Distribution {
  space: "between";
  axis: "x" | "y";
}

const EMPTY_ELEMENTS_MAP: ElementsMap = new Map();
const EMPTY_ELEMENTS: readonly NonDeletedExcalidrawElement[] = [];
const EMPTY_STRING_SET: ReadonlySet<string> = new Set();
const DISTRIBUTE_MUTATE_OPTS = {
  informMutation: false,
  isDragging: false,
} as const;
const UNBIND_OPTS = { informMutation: false } as const;

const hasBoundArrow = (element: ExcalidrawElement): boolean => {
  const boundElements = element.boundElements;
  if (!boundElements || boundElements.length === 0) {
    return false;
  }
  for (let i = 0; i < boundElements.length; i++) {
    if (boundElements[i].type === "arrow") {
      return true;
    }
  }
  return false;
};

const filterNonDeletedGroups = (
  rawGroups: readonly (readonly ExcalidrawElement[])[],
): NonDeletedExcalidrawElement[][] => {
  const result: NonDeletedExcalidrawElement[][] = [];
  for (let i = 0; i < rawGroups.length; i++) {
    const group = rawGroups[i];
    const len = group.length;
    if (len === 0) {
      continue;
    }
    if (len === 1) {
      if (!group[0].isDeleted) {
        result.push(group as NonDeletedExcalidrawElement[]);
      }
      continue;
    }
    let hasDeleted = false;
    for (let j = 0; j < len; j++) {
      if (group[j].isDeleted) {
        hasDeleted = true;
        break;
      }
    }
    if (!hasDeleted) {
      result.push(group as NonDeletedExcalidrawElement[]);
    } else {
      const filtered: NonDeletedExcalidrawElement[] = [];
      for (let j = 0; j < len; j++) {
        const el = group[j];
        if (isNonDeletedElement(el)) {
          filtered.push(el);
        }
      }
      if (filtered.length > 0) {
        result.push(filtered);
      }
    }
  }
  return result;
};

const isInLockedFrame = (
  element: ExcalidrawElement,
  elementsMap: ElementsMap,
): boolean => {
  if (!element.frameId) {
    return false;
  }
  const frame = elementsMap.get(element.frameId);
  return Boolean(frame && !frame.isDeleted && frame.locked);
};

const isElementEffectivelyLocked = (
  element: ExcalidrawElement,
  elementsMap: ElementsMap,
): boolean => {
  if (element.locked || isInLockedFrame(element, elementsMap)) {
    return true;
  }
  if (isTextElement(element) && element.containerId) {
    const container = elementsMap.get(element.containerId);
    if (
      container &&
      !container.isDeleted &&
      (container.locked || isInLockedFrame(container, elementsMap))
    ) {
      return true;
    }
  }
  const boundElements = element.boundElements;
  if (boundElements && boundElements.length > 0) {
    for (let i = 0; i < boundElements.length; i++) {
      if (boundElements[i].type === "text") {
        const boundText = elementsMap.get(boundElements[i].id);
        if (
          boundText &&
          !boundText.isDeleted &&
          (boundText.locked || isInLockedFrame(boundText, elementsMap))
        ) {
          return true;
        }
        break;
      }
    }
  }
  return false;
};

const isGroupLocked = (
  group: readonly ExcalidrawElement[],
  elementsMap: ElementsMap,
): boolean => {
  for (let i = 0; i < group.length; i++) {
    if (isElementEffectivelyLocked(group[i], elementsMap)) {
      return true;
    }
  }
  return false;
};

const getLiveBoundTargetId = (
  binding: ExcalidrawArrowElement["startBinding"],
  elementsMap: ElementsMap,
): string | null => {
  if (!binding) {
    return null;
  }
  const target = elementsMap.get(binding.elementId);
  return target && !target.isDeleted && isBindableElement(target)
    ? target.id
    : null;
};

const partitionBucketsForBoundArrows = (
  rawGroups: readonly (readonly NonDeletedExcalidrawElement[])[],
  elementsMap: ElementsMap,
): {
  layoutGroups: readonly (readonly NonDeletedExcalidrawElement[])[];
  dependentElements: readonly NonDeletedExcalidrawElement[];
  unbindOnMoveArrowIds: ReadonlySet<string>;
} => {
  let hasAnyBoundArrow = false;
  for (let g = 0; g < rawGroups.length && !hasAnyBoundArrow; g++) {
    const group = rawGroups[g];
    for (let i = 0; i < group.length; i++) {
      const el = group[i];
      if (isArrowElement(el) && (el.startBinding || el.endBinding)) {
        hasAnyBoundArrow = true;
        break;
      }
    }
  }

  if (!hasAnyBoundArrow) {
    return {
      layoutGroups: rawGroups,
      dependentElements: EMPTY_ELEMENTS,
      unbindOnMoveArrowIds: EMPTY_STRING_SET,
    };
  }

  const allSelectedIds = new Set<string>();
  for (let g = 0; g < rawGroups.length; g++) {
    const group = rawGroups[g];
    for (let i = 0; i < group.length; i++) {
      allSelectedIds.add(group[i].id);
    }
  }

  const dependentArrowIds = new Set<string>();
  const unbindOnMoveArrowIds = new Set<string>();

  for (let g = 0; g < rawGroups.length; g++) {
    const group = rawGroups[g];
    if (group.length === 1) {
      const el = group[0];
      if (!isArrowElement(el) || (!el.startBinding && !el.endBinding)) {
        continue;
      }
      const startTargetId = getLiveBoundTargetId(el.startBinding, elementsMap);
      const endTargetId = getLiveBoundTargetId(el.endBinding, elementsMap);
      const hasTargetOutsideBucket =
        (startTargetId !== null && startTargetId !== el.id) ||
        (endTargetId !== null && endTargetId !== el.id);

      if (!hasTargetOutsideBucket) {
        continue;
      }

      const hasAnyTargetInSelection =
        (startTargetId !== null && allSelectedIds.has(startTargetId)) ||
        (endTargetId !== null && allSelectedIds.has(endTargetId));

      if (hasAnyTargetInSelection) {
        dependentArrowIds.add(el.id);
      } else {
        unbindOnMoveArrowIds.add(el.id);
      }
      continue;
    }

    let groupHasBoundArrow = false;
    for (let i = 0; i < group.length; i++) {
      const el = group[i];
      if (isArrowElement(el) && (el.startBinding || el.endBinding)) {
        groupHasBoundArrow = true;
        break;
      }
    }
    if (!groupHasBoundArrow) {
      continue;
    }

    const bucketIds = new Set<string>();
    for (let i = 0; i < group.length; i++) {
      bucketIds.add(group[i].id);
    }

    for (let i = 0; i < group.length; i++) {
      const el = group[i];
      if (!isArrowElement(el) || (!el.startBinding && !el.endBinding)) {
        continue;
      }
      const startTargetId = getLiveBoundTargetId(el.startBinding, elementsMap);
      const endTargetId = getLiveBoundTargetId(el.endBinding, elementsMap);
      const hasTargetOutsideBucket =
        (startTargetId !== null && !bucketIds.has(startTargetId)) ||
        (endTargetId !== null && !bucketIds.has(endTargetId));

      if (!hasTargetOutsideBucket) {
        continue;
      }

      const hasAnyTargetInSelection =
        (startTargetId !== null && allSelectedIds.has(startTargetId)) ||
        (endTargetId !== null && allSelectedIds.has(endTargetId));

      if (hasAnyTargetInSelection) {
        dependentArrowIds.add(el.id);
      } else {
        unbindOnMoveArrowIds.add(el.id);
      }
    }
  }

  if (dependentArrowIds.size === 0) {
    return {
      layoutGroups: rawGroups,
      dependentElements: EMPTY_ELEMENTS,
      unbindOnMoveArrowIds,
    };
  }

  const dependentElements: NonDeletedExcalidrawElement[] = [];
  const layoutGroups: (readonly NonDeletedExcalidrawElement[])[] = [];

  for (let g = 0; g < rawGroups.length; g++) {
    const group = rawGroups[g];
    if (group.length === 1) {
      const el = group[0];
      if (
        dependentArrowIds.has(el.id) ||
        (isTextElement(el) &&
          el.containerId !== null &&
          dependentArrowIds.has(el.containerId))
      ) {
        dependentElements.push(el);
      } else {
        layoutGroups.push(group);
      }
      continue;
    }

    let hasDependent = false;
    for (let i = 0; i < group.length; i++) {
      const el = group[i];
      if (
        dependentArrowIds.has(el.id) ||
        (isTextElement(el) &&
          el.containerId !== null &&
          dependentArrowIds.has(el.containerId))
      ) {
        hasDependent = true;
        break;
      }
    }

    if (!hasDependent) {
      layoutGroups.push(group);
      continue;
    }

    const rigidMembers: NonDeletedExcalidrawElement[] = [];
    for (let i = 0; i < group.length; i++) {
      const el = group[i];
      if (
        dependentArrowIds.has(el.id) ||
        (isTextElement(el) &&
          el.containerId !== null &&
          dependentArrowIds.has(el.containerId))
      ) {
        dependentElements.push(el);
      } else {
        rigidMembers.push(el);
      }
    }

    if (rigidMembers.length > 0) {
      layoutGroups.push(rigidMembers);
    }
  }

  return {
    layoutGroups,
    dependentElements,
    unbindOnMoveArrowIds,
  };
};

interface GroupWithBox {
  group: readonly NonDeletedExcalidrawElement[];
  box: BoundingBox;
  delta: number;
}

const applyGroupTranslations = (
  groups: readonly GroupWithBox[],
  isXAxis: boolean,
  dependentElements: readonly NonDeletedExcalidrawElement[],
  unbindOnMoveArrowIds: ReadonlySet<string>,
  elementsMap: ElementsMap,
  scene: Scene,
  renderEnvironment?: RenderEnvironment,
): NonDeletedExcalidrawElement[] => {
  const updatedElements: NonDeletedExcalidrawElement[] = [];
  const rigidlyMovedElements: NonDeletedExcalidrawElement[] = [];
  const movedBindableElements: NonDeletedExcalidrawElement[] = [];
  const hasUnbindArrows = unbindOnMoveArrowIds.size > 0;
  let didMutate = false;

  // Pass 1: translate all layout buckets without triggering intermediate
  // bound-arrow re-routes or observer updates, and unbind arrows moved away
  // from stationary unselected targets.
  for (let g = 0; g < groups.length; g++) {
    const { group, delta } = groups[g];
    const hasMoved = delta !== 0 && !isGroupLocked(group, elementsMap);
    const tx = isXAxis ? delta : 0;
    const ty = isXAxis ? 0 : delta;

    for (let i = 0; i < group.length; i++) {
      const element = group[i];
      if (hasMoved) {
        const updatedEle = scene.mutateElement(
          element,
          {
            x: element.x + tx,
            y: element.y + ty,
          },
          DISTRIBUTE_MUTATE_OPTS,
        );
        didMutate = true;
        rigidlyMovedElements.push(updatedEle);

        if (
          hasUnbindArrows &&
          unbindOnMoveArrowIds.has(updatedEle.id) &&
          isArrowElement(updatedEle)
        ) {
          if (updatedEle.startBinding) {
            unbindBindingElement(updatedEle, "start", scene, UNBIND_OPTS);
          }
          if (updatedEle.endBinding) {
            unbindBindingElement(updatedEle, "end", scene, UNBIND_OPTS);
          }
        } else if (isBindableElement(updatedEle) && hasBoundArrow(updatedEle)) {
          movedBindableElements.push(updatedEle);
        }

        updatedElements.push(updatedEle);
      } else {
        rigidlyMovedElements.push(element);
        updatedElements.push(element);
      }
    }
  }

  // Pass 2: update bound arrows (both unselected and selected dependent arrows)
  // once against final target coordinates, deduplicating shared arrows.
  if (movedBindableElements.length > 0) {
    const updatedArrowIds = new Set<ExcalidrawElement["id"]>();
    for (let i = 0; i < movedBindableElements.length; i++) {
      if (
        updateBoundElements(movedBindableElements[i], scene, {
          simultaneouslyUpdated: rigidlyMovedElements,
          renderEnvironment,
          informMutation: false,
          updatedArrowIds,
        })
      ) {
        didMutate = true;
      }
    }
  }

  for (let i = 0; i < dependentElements.length; i++) {
    const dep = dependentElements[i];
    updatedElements.push(scene.getNonDeletedElement(dep.id) ?? dep);
  }

  if (didMutate) {
    scene.triggerUpdate();
  }

  return updatedElements;
};

export const distributeElements = (
  selectedElements: NonDeletedExcalidrawElement[],
  elementsMap: ElementsMap,
  distribution: Distribution,
  appState: Readonly<AppState>,
  scene: Scene,
  /** measures the labels of the bound arrows the distribution moves */
  renderEnvironment?: RenderEnvironment,
): NonDeletedExcalidrawElement[] => {
  const isXAxis = distribution.axis === "x";
  const [start, mid, end, extent] = isXAxis
    ? (["minX", "midX", "maxX", "width"] as const)
    : (["minY", "midY", "maxY", "height"] as const);

  const rawGroups = filterNonDeletedGroups(
    getSelectedElementsByGroup(selectedElements, elementsMap, appState),
  );

  const { layoutGroups, dependentElements, unbindOnMoveArrowIds } =
    partitionBucketsForBoundArrows(rawGroups, elementsMap);

  const groupCount = layoutGroups.length;
  if (groupCount < 2) {
    return selectedElements;
  }

  const groups = new Array<GroupWithBox>(groupCount);
  let selMinX = Infinity;
  let selMinY = Infinity;
  let selMaxX = -Infinity;
  let selMaxY = -Infinity;
  let hasPossibleCrossGroupLinearText = false;
  let span = 0;

  for (let g = 0; g < groupCount; g++) {
    const group = layoutGroups[g];
    const len = group.length;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    if (len === 1) {
      const el = group[0];
      if (!hasPossibleCrossGroupLinearText) {
        if (el.type === "text" && el.containerId != null) {
          const container = elementsMap.get(el.containerId);
          if (!container || isLinearElement(container)) {
            hasPossibleCrossGroupLinearText = true;
          }
        } else if (
          (el.type === "line" || el.type === "arrow") &&
          el.boundElements &&
          el.boundElements.length > 0
        ) {
          for (let k = 0; k < el.boundElements.length; k++) {
            if (el.boundElements[k].type === "text") {
              hasPossibleCrossGroupLinearText = true;
              break;
            }
          }
        }
      }
      const [x1, y1, x2, y2] = getElementBounds(el, EMPTY_ELEMENTS_MAP);
      minX = x1;
      minY = y1;
      maxX = x2;
      maxY = y2;
    } else {
      let needsGroupMap = false;
      for (let i = 0; i < len; i++) {
        const el = group[i];
        if (
          (el.type === "text" && el.containerId != null) ||
          ((el.type === "line" || el.type === "arrow") &&
            el.boundElements &&
            el.boundElements.length > 0)
        ) {
          needsGroupMap = true;
          break;
        }
      }

      const lookupMap = needsGroupMap ? arrayToMap(group) : EMPTY_ELEMENTS_MAP;
      for (let i = 0; i < len; i++) {
        const el = group[i];
        if (needsGroupMap && !hasPossibleCrossGroupLinearText) {
          if (el.type === "text" && el.containerId != null) {
            if (!lookupMap.has(el.containerId)) {
              const container = elementsMap.get(el.containerId);
              if (!container || isLinearElement(container)) {
                hasPossibleCrossGroupLinearText = true;
              }
            }
          } else if (
            (el.type === "line" || el.type === "arrow") &&
            el.boundElements &&
            el.boundElements.length > 0
          ) {
            for (let k = 0; k < el.boundElements.length; k++) {
              const be = el.boundElements[k];
              if (be.type === "text" && !lookupMap.has(be.id)) {
                hasPossibleCrossGroupLinearText = true;
                break;
              }
            }
          }
        }
        const [x1, y1, x2, y2] = getElementBounds(el, lookupMap);
        minX = Math.min(minX, x1);
        minY = Math.min(minY, y1);
        maxX = Math.max(maxX, x2);
        maxY = Math.max(maxY, y2);
      }
    }

    const box: BoundingBox = {
      minX,
      minY,
      maxX,
      maxY,
      width: maxX - minX,
      height: maxY - minY,
      midX: (minX + maxX) / 2,
      midY: (minY + maxY) / 2,
    };
    groups[g] = { group, box, delta: 0 };
    selMinX = Math.min(selMinX, minX);
    selMinY = Math.min(selMinY, minY);
    selMaxX = Math.max(selMaxX, maxX);
    selMaxY = Math.max(selMaxY, maxY);
  }

  groups.sort((a, b) => a.box[mid] - b.box[mid]);

  const bounds: BoundingBox = hasPossibleCrossGroupLinearText
    ? getCommonBoundingBox(layoutGroups.flat())
    : {
        minX: selMinX,
        minY: selMinY,
        maxX: selMaxX,
        maxY: selMaxY,
        width: selMaxX - selMinX,
        height: selMaxY - selMinY,
        midX: (selMinX + selMaxX) / 2,
        midY: (selMinY + selMaxY) / 2,
      };

  // Sum in sorted order to guarantee identical IEEE-754 rounding with original.
  for (let i = 0; i < groupCount; i++) {
    span += groups[i].box[extent];
  }

  const step = (bounds[extent] - span) / (groupCount - 1);

  if (step < 0) {
    // If we have a negative step, we'll need to distribute from centers
    // rather than from gaps. Buckle up, this is a weird one.

    // Get indices of boxes that define start and end of our bounding box
    let index0 = -1;
    let index1 = -1;
    const boundsStart = bounds[start];
    const boundsEnd = bounds[end];
    for (let i = 0; i < groupCount; i++) {
      if (index0 < 0 && groups[i].box[start] === boundsStart) {
        index0 = i;
      }
      if (index1 < 0 && groups[i].box[end] === boundsEnd) {
        index1 = i;
      }
      if (index0 >= 0 && index1 >= 0) {
        break;
      }
    }

    if (index0 < 0 || index1 < 0 || index0 === index1) {
      index0 = 0;
      index1 = groupCount - 1;
    }

    // Get our step, based on the distance between the center points of our
    // start and end boxes
    const centerStep =
      (groups[index1].box[mid] - groups[index0].box[mid]) / (groupCount - 1);

    let pos = groups[index0].box[mid];

    for (let index = 0; index < groupCount; index++) {
      // Don't move our start and end boxes
      if (index !== index0 && index !== index1) {
        pos += centerStep;
        groups[index].delta = pos - groups[index].box[mid];
      }
    }

    return applyGroupTranslations(
      groups,
      isXAxis,
      dependentElements,
      unbindOnMoveArrowIds,
      elementsMap,
      scene,
      renderEnvironment,
    );
  }

  // Distribute from gaps
  let pos = bounds[start];

  for (let i = 0; i < groupCount; i++) {
    const box = groups[i].box;
    groups[i].delta = pos - box[start];
    pos += step;
    pos += box[extent];
  }

  return applyGroupTranslations(
    groups,
    isXAxis,
    dependentElements,
    unbindOnMoveArrowIds,
    elementsMap,
    scene,
    renderEnvironment,
  );
};
