import type { AppState } from "@excalidraw/excalidraw/types";

import { unbindBindingElement, updateBoundElements } from "./binding";
import { getCommonBoundingBox } from "./bounds";
import { getSelectedElementsByGroup } from "./groups";
import { isArrowElement, isBindableElement, isTextElement } from "./typeChecks";

import { getNonDeletedElements } from ".";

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

const applyGroupTranslations = (
  groupTranslations: readonly {
    group: readonly NonDeletedExcalidrawElement[];
    translation: { x: number; y: number };
  }[],
  dependentElements: readonly NonDeletedExcalidrawElement[],
  unbindOnMoveArrowIds: ReadonlySet<string>,
  elementsMap: ElementsMap,
  scene: Scene,
  renderEnvironment?: RenderEnvironment,
): NonDeletedExcalidrawElement[] => {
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

export const distributeElements = (
  selectedElements: NonDeletedExcalidrawElement[],
  elementsMap: ElementsMap,
  distribution: Distribution,
  appState: Readonly<AppState>,
  scene: Scene,
  /** measures the labels of the bound arrows the distribution moves */
  renderEnvironment?: RenderEnvironment,
): NonDeletedExcalidrawElement[] => {
  const [start, mid, end, extent] =
    distribution.axis === "x"
      ? (["minX", "midX", "maxX", "width"] as const)
      : (["minY", "midY", "maxY", "height"] as const);

  const rawGroups = getSelectedElementsByGroup(
    selectedElements,
    elementsMap,
    appState,
  )
    .map(getNonDeletedElements) // Nothing to distribute on deleted elements
    .filter((group) => group.length > 0);

  const { layoutGroups, dependentElements, unbindOnMoveArrowIds } =
    partitionBucketsForBoundArrows(rawGroups, elementsMap);

  const groups = layoutGroups
    .map((group) => [group, getCommonBoundingBox(group)] as const)
    .sort((a, b) => a[1][mid] - b[1][mid]);

  if (groups.length < 2) {
    return selectedElements;
  }

  const bounds = getCommonBoundingBox(layoutGroups.flat());

  let span = 0;
  for (const group of groups) {
    span += group[1][extent];
  }

  const step = (bounds[extent] - span) / (groups.length - 1);

  if (step < 0) {
    // If we have a negative step, we'll need to distribute from centers
    // rather than from gaps. Buckle up, this is a weird one.

    // Get indices of boxes that define start and end of our bounding box
    let index0 = groups.findIndex((g) => g[1][start] === bounds[start]);
    let index1 = groups.findIndex((g) => g[1][end] === bounds[end]);

    if (index0 < 0 || index1 < 0 || index0 === index1) {
      index0 = 0;
      index1 = groups.length - 1;
    }

    // Get our step, based on the distance between the center points of our
    // start and end boxes
    const step =
      (groups[index1][1][mid] - groups[index0][1][mid]) / (groups.length - 1);

    let pos = groups[index0][1][mid];

    const groupTranslations = groups.map(([group, box], index) => {
      const translation = {
        x: 0,
        y: 0,
      };

      // Don't move our start and end boxes
      if (index !== index0 && index !== index1) {
        pos += step;
        translation[distribution.axis] = pos - box[mid];
      }

      return { group, translation };
    });

    return applyGroupTranslations(
      groupTranslations,
      dependentElements,
      unbindOnMoveArrowIds,
      elementsMap,
      scene,
      renderEnvironment,
    );
  }

  // Distribute from gaps

  let pos = bounds[start];

  const groupTranslations = groups.map(([group, box]) => {
    const translation = {
      x: 0,
      y: 0,
    };

    translation[distribution.axis] = pos - box[start];

    pos += step;
    pos += box[extent];

    return { group, translation };
  });

  return applyGroupTranslations(
    groupTranslations,
    dependentElements,
    unbindOnMoveArrowIds,
    elementsMap,
    scene,
    renderEnvironment,
  );
};
