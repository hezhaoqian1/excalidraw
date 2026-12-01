import type { AppState } from "@excalidraw/excalidraw/types";

import { unbindBindingElement, updateBoundElements } from "./binding";
import { getCommonBoundingBox } from "./bounds";
import { getSelectedElementsByGroup } from "./groups";
import { isArrowElement, isBindableElement, isTextElement } from "./typeChecks";

import { getNonDeletedElements } from ".";

import type { RenderEnvironment } from "./renderEnvironment";
import type { Scene } from "./Scene";

import type { BoundingBox } from "./bounds";
import type {
  ElementsMap,
  ExcalidrawArrowElement,
  ExcalidrawElement,
  NonDeletedExcalidrawElement,
} from "./types";

export interface Alignment {
  position: "start" | "center" | "end";
  axis: "x" | "y";
}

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
  const boundTextRef = element.boundElements?.find((b) => b.type === "text");
  if (boundTextRef) {
    const boundText = elementsMap.get(boundTextRef.id);
    if (
      boundText &&
      !boundText.isDeleted &&
      (boundText.locked || isInLockedFrame(boundText, elementsMap))
    ) {
      return true;
    }
  }
  return false;
};

const isGroupLocked = (
  group: readonly ExcalidrawElement[],
  elementsMap: ElementsMap,
): boolean =>
  group.some((element) => isElementEffectivelyLocked(element, elementsMap));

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
) => {
  const allSelectedIds = new Set<string>();
  for (const group of rawGroups) {
    for (const el of group) {
      allSelectedIds.add(el.id);
    }
  }

  const dependentArrowIds = new Set<string>();
  const unbindOnMoveArrowIds = new Set<string>();

  for (const group of rawGroups) {
    const bucketIds = new Set<string>();
    for (const el of group) {
      bucketIds.add(el.id);
    }

    for (const el of group) {
      if (!isArrowElement(el)) {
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

  const dependentElements: NonDeletedExcalidrawElement[] = [];
  const layoutGroups: NonDeletedExcalidrawElement[][] = [];

  for (const group of rawGroups) {
    const rigidMembers: NonDeletedExcalidrawElement[] = [];
    for (const el of group) {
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

export const alignElements = (
  selectedElements: NonDeletedExcalidrawElement[],
  alignment: Alignment,
  scene: Scene,
  appState: Readonly<AppState>,
  /** measures the labels of the bound arrows the alignment moves */
  renderEnvironment?: RenderEnvironment,
): NonDeletedExcalidrawElement[] => {
  const elementsMap = scene.getNonDeletedElementsMap();
  const rawGroups = getSelectedElementsByGroup(
    selectedElements,
    elementsMap,
    appState,
  )
    .map(getNonDeletedElements) // Nothing to align on deleted elements
    .filter((group) => group.length > 0);

  const { layoutGroups, dependentElements, unbindOnMoveArrowIds } =
    partitionBucketsForBoundArrows(rawGroups, elementsMap);

  if (layoutGroups.length < 2) {
    return selectedElements;
  }

  const selectionBoundingBox = getCommonBoundingBox(layoutGroups.flat());

  const groupTranslations = layoutGroups.map((group) => ({
    group,
    translation: calculateTranslation(
      group,
      selectionBoundingBox,
      alignment,
      elementsMap,
    ),
  }));

  const updatedElements: NonDeletedExcalidrawElement[] = [];
  const rigidlyMovedElements: NonDeletedExcalidrawElement[] = [];
  const movedBindableElements: NonDeletedExcalidrawElement[] = [];
  let didMutate = false;

  // Pass 1: translate all layout buckets without triggering intermediate
  // bound-arrow re-routes or observer updates, and unbind arrows moved away
  // from stationary unselected targets.
  for (const { group, translation } of groupTranslations) {
    const hasMoved =
      (translation.x !== 0 || translation.y !== 0) &&
      !isGroupLocked(group, elementsMap);
    for (const element of group) {
      if (hasMoved && !isElementEffectivelyLocked(element, elementsMap)) {
        const updatedEle = scene.mutateElement(
          element,
          {
            x: element.x + translation.x,
            y: element.y + translation.y,
          },
          { informMutation: false, isDragging: false },
        );
        didMutate = true;
        rigidlyMovedElements.push(updatedEle);

        if (
          unbindOnMoveArrowIds.has(updatedEle.id) &&
          isArrowElement(updatedEle)
        ) {
          if (updatedEle.startBinding) {
            unbindBindingElement(updatedEle, "start", scene, {
              informMutation: false,
            });
          }
          if (updatedEle.endBinding) {
            unbindBindingElement(updatedEle, "end", scene, {
              informMutation: false,
            });
          }
        } else if (isBindableElement(updatedEle)) {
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
  const updatedArrowIds = new Set<ExcalidrawElement["id"]>();
  for (const element of movedBindableElements) {
    if (
      updateBoundElements(element, scene, {
        simultaneouslyUpdated: rigidlyMovedElements,
        renderEnvironment,
        informMutation: false,
        updatedArrowIds,
      })
    ) {
      didMutate = true;
    }
  }

  for (const dep of dependentElements) {
    updatedElements.push(scene.getNonDeletedElement(dep.id) ?? dep);
  }

  if (didMutate) {
    scene.triggerUpdate();
  }

  return updatedElements;
};

const calculateTranslation = (
  group: readonly ExcalidrawElement[],
  selectionBoundingBox: BoundingBox,
  { axis, position }: Alignment,
  elementsMap: ElementsMap,
): { x: number; y: number } => {
  const noTranslation = { x: 0, y: 0 };
  if (isGroupLocked(group, elementsMap)) {
    return noTranslation;
  }

  const groupBoundingBox = getCommonBoundingBox(group);

  const [min, max]: ["minX" | "minY", "maxX" | "maxY"] =
    axis === "x" ? ["minX", "maxX"] : ["minY", "maxY"];

  if (position === "start") {
    return {
      ...noTranslation,
      [axis]: selectionBoundingBox[min] - groupBoundingBox[min],
    };
  } else if (position === "end") {
    return {
      ...noTranslation,
      [axis]: selectionBoundingBox[max] - groupBoundingBox[max],
    };
  } // else if (position === "center") {
  return {
    ...noTranslation,
    [axis]:
      (selectionBoundingBox[min] + selectionBoundingBox[max]) / 2 -
      (groupBoundingBox[min] + groupBoundingBox[max]) / 2,
  };
};
