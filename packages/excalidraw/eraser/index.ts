import { easeOut, THEME } from "@excalidraw/common";

import {
  computeBoundTextPosition,
  getBoundTextElement,
  getElementBounds,
  getElementLineSegments,
  getFreedrawOutlineAsSegments,
  getFreedrawOutlinePoints,
  intersectElementWithLineSegment,
  isArrowElement,
  isFreeDrawElement,
  isLineElement,
  isPointInElement,
} from "@excalidraw/element";
import {
  lineSegment,
  lineSegmentsDistance,
  pointFrom,
  polygonIncludesPointNonZero,
} from "@excalidraw/math";

import { getElementsInGroup } from "@excalidraw/element";

import { shouldTestInside } from "@excalidraw/element";
import { hasBoundTextElement, isBoundToContainer } from "@excalidraw/element";

import type { GlobalPoint, LineSegment } from "@excalidraw/math/types";
import type {
  ElementsMap,
  ExcalidrawElement,
  NonDeletedExcalidrawElement,
  NonDeletedSceneElementsMap,
} from "@excalidraw/element/types";

import {
  getLockedBoundContainerIds,
  isElementDeletionBlocked,
} from "../actions/actionDeleteSelected";
import { AnimatedTrail } from "../animatedTrail";

import type App from "../components/App";

export const collectErasableRelatedElements = (
  element: ExcalidrawElement,
  nonDeletedElementsMap: NonDeletedSceneElementsMap,
  lockedBoundContainerIds: ReadonlySet<
    ExcalidrawElement["id"]
  > = getLockedBoundContainerIds(nonDeletedElementsMap),
  groupMembersLookup?: (
    groupId: string,
  ) => readonly NonDeletedExcalidrawElement[],
): Set<ExcalidrawElement["id"]> => {
  const elementIds = new Set<ExcalidrawElement["id"]>();
  const isDeletionBlocked = (el: ExcalidrawElement) =>
    isElementDeletionBlocked(
      el,
      nonDeletedElementsMap,
      lockedBoundContainerIds,
    );

  if (element.isDeleted || isDeletionBlocked(element)) {
    return elementIds;
  }

  elementIds.add(element.id);

  let erasableContainer: NonDeletedExcalidrawElement | undefined;
  if (isBoundToContainer(element)) {
    const container = nonDeletedElementsMap.get(element.containerId);
    if (container && !isDeletionBlocked(container)) {
      erasableContainer = container;
      elementIds.add(container.id);
    }
  }

  const shallowestGroupId =
    erasableContainer?.groupIds.at(-1) ?? element.groupIds.at(-1);

  if (shallowestGroupId) {
    const elementsInGroup = groupMembersLookup
      ? groupMembersLookup(shallowestGroupId)
      : getElementsInGroup(nonDeletedElementsMap, shallowestGroupId);
    for (let i = 0; i < elementsInGroup.length; i++) {
      const elementInGroup = elementsInGroup[i];
      if (!isDeletionBlocked(elementInGroup)) {
        elementIds.add(elementInGroup.id);
      }
    }
  }

  for (const id of Array.from(elementIds)) {
    const current = nonDeletedElementsMap.get(id);
    if (!current || isDeletionBlocked(current)) {
      continue;
    }

    if (hasBoundTextElement(current)) {
      const boundText = getBoundTextElement(current, nonDeletedElementsMap);
      if (boundText && !isDeletionBlocked(boundText)) {
        elementIds.add(boundText.id);
      }
    }

    if (isBoundToContainer(current)) {
      const container = nonDeletedElementsMap.get(current.containerId);
      if (container && !isDeletionBlocked(container)) {
        elementIds.add(container.id);
      }
    }
  }

  return elementIds;
};

export class EraserTrail extends AnimatedTrail {
  private elementsToErase: Set<ExcalidrawElement["id"]> = new Set();
  private lockedBoundContainerCache: {
    elementsMap: NonDeletedSceneElementsMap;
    sceneNonce: number | undefined;
    ids: Set<ExcalidrawElement["id"]>;
    groupMembersById: Map<string, NonDeletedExcalidrawElement[]> | null;
  } | null = null;

  constructor(app: App) {
    super(app, {
      streamline: 0.2,
      size: 5,
      keepHead: true,
      sizeMapping: (c) => {
        const DECAY_TIME = 200;
        const DECAY_LENGTH = 10;
        const t = Math.max(
          0,
          1 - (performance.now() - c.pressure) / DECAY_TIME,
        );
        const l =
          (DECAY_LENGTH -
            Math.min(DECAY_LENGTH, c.totalLength - c.currentIndex)) /
          DECAY_LENGTH;

        return Math.min(easeOut(l), easeOut(t));
      },
      fill: () =>
        app.state.theme === THEME.LIGHT
          ? "rgba(0, 0, 0, 0.2)"
          : "rgba(255, 255, 255, 0.2)",
    });
  }

  startPath(x: number, y: number): void {
    this.endPath();
    super.startPath(x, y);
    this.elementsToErase.clear();
    this.lockedBoundContainerCache = null;
  }

  addPointToPath(x: number, y: number, restore = false) {
    if (this.app.state.viewModeEnabled) {
      this.endPath();
      return [];
    }

    super.addPointToPath(x, y);

    const elementsToEraser = this.updateElementsToBeErased(restore);

    return elementsToEraser;
  }

  private updateElementsToBeErased(restoreToErase?: boolean) {
    if (this.app.state.viewModeEnabled) {
      this.elementsToErase.clear();
      return [];
    }

    const originalPoints = super.getCurrentTrail()?.originalPoints;
    if (!originalPoints || originalPoints.length < 2) {
      return [];
    }

    // Read only the trailing segment in O(1) instead of remapping the full trail
    // on every pointermove.
    const trailLen = originalPoints.length;
    const p0Raw = originalPoints[trailLen - 1];
    const p1Raw = originalPoints[trailLen - 2];
    const p0 = pointFrom<GlobalPoint>(p0Raw[0], p0Raw[1]);
    const p1 = pointFrom<GlobalPoint>(p1Raw[0], p1Raw[1]);
    const pathSegment = lineSegment<GlobalPoint>(p0, p1);

    const nonDeletedElementsMap = this.app.scene.getNonDeletedElementsMap();
    const sceneNonce = this.app.scene.getSceneNonce();
    let lockedBoundContainerIds: Set<ExcalidrawElement["id"]>;
    if (
      this.lockedBoundContainerCache &&
      sceneNonce !== undefined &&
      this.lockedBoundContainerCache.elementsMap === nonDeletedElementsMap &&
      this.lockedBoundContainerCache.sceneNonce === sceneNonce
    ) {
      lockedBoundContainerIds = this.lockedBoundContainerCache.ids;
    } else {
      lockedBoundContainerIds = getLockedBoundContainerIds(
        nonDeletedElementsMap,
      );
      this.lockedBoundContainerCache = {
        elementsMap: nonDeletedElementsMap,
        sceneNonce,
        ids: lockedBoundContainerIds,
        groupMembersById: null,
      };
    }
    const cacheEntry = this.lockedBoundContainerCache;
    const lookupGroupMembers = (
      groupId: string,
    ): readonly NonDeletedExcalidrawElement[] => {
      if (cacheEntry.groupMembersById === null) {
        const byGroup = new Map<string, NonDeletedExcalidrawElement[]>();
        for (const el of nonDeletedElementsMap.values()) {
          const groupIds = el.groupIds;
          for (let g = 0; g < groupIds.length; g++) {
            const gid = groupIds[g];
            let list = byGroup.get(gid);
            if (!list) {
              list = [];
              byGroup.set(gid, list);
            }
            list.push(el);
          }
        }
        cacheEntry.groupMembersById = byGroup;
      }
      return cacheEntry.groupMembersById.get(groupId) ?? [];
    };

    if (this.elementsToErase.size > 0) {
      for (const id of this.elementsToErase) {
        const existing = nonDeletedElementsMap.get(id);
        if (
          !existing ||
          isElementDeletionBlocked(
            existing,
            nonDeletedElementsMap,
            lockedBoundContainerIds,
          )
        ) {
          this.elementsToErase.delete(id);
        }
      }
    }

    const segMinX = Math.min(p0[0], p1[0]);
    const segMinY = Math.min(p0[1], p1[1]);
    const segMaxX = Math.max(p0[0], p1[0]);
    const segMaxY = Math.max(p0[1], p1[1]);
    const zoom = this.app.state.zoom.value;
    const visibleElements = this.app.visibleElements;

    for (let i = 0; i < visibleElements.length; i++) {
      const element = visibleElements[i];
      const isPendingErase = this.elementsToErase.has(element.id);
      if (restoreToErase ? !isPendingErase : isPendingErase) {
        continue;
      }

      // Quick scalar AABB reject matching doBoundsIntersect before lock checks
      // and geometric intersection tests. For unrotated finite non-linear,
      // non-freedraw, non-bound-text shapes, `[x, y, x+w, y+h]` (normalized for
      // negative w/h) matches `getElementBounds()` bit-for-bit without
      // WeakMap/tuple overhead (bound text is excluded because arrow-bound text
      // derives its box dynamically from its container rather than stored x/y).
      const type = element.type;
      const threshold = type === "freedraw" ? 15 : element.strokeWidth / 2;
      let bx0: number;
      let by0: number;
      let bx2: number;
      let by2: number;
      if (
        element.angle === 0 &&
        type !== "freedraw" &&
        type !== "line" &&
        type !== "arrow" &&
        !(type === "text" && element.containerId != null)
      ) {
        const ex = element.x;
        const ey = element.y;
        const ew = element.width;
        const eh = element.height;
        if (
          Number.isFinite(ex) &&
          Number.isFinite(ey) &&
          Number.isFinite(ew) &&
          Number.isFinite(eh)
        ) {
          bx0 = ew >= 0 ? ex : ex + ew;
          bx2 = ew >= 0 ? ex + ew : ex;
          by0 = eh >= 0 ? ey : ey + eh;
          by2 = eh >= 0 ? ey + eh : ey;
        } else {
          const origBounds = getElementBounds(element, nonDeletedElementsMap);
          bx0 = origBounds[0];
          by0 = origBounds[1];
          bx2 = origBounds[2];
          by2 = origBounds[3];
        }
      } else {
        const origBounds = getElementBounds(element, nonDeletedElementsMap);
        bx0 = origBounds[0];
        by0 = origBounds[1];
        bx2 = origBounds[2];
        by2 = origBounds[3];
      }
      if (
        !(
          segMinX - threshold < bx2 + threshold &&
          segMaxX + threshold > bx0 - threshold &&
          segMinY - threshold < by2 + threshold &&
          segMaxY + threshold > by0 - threshold
        )
      ) {
        continue;
      }

      if (
        isElementDeletionBlocked(
          element,
          nonDeletedElementsMap,
          lockedBoundContainerIds,
        )
      ) {
        continue;
      }

      if (
        eraserTestAfterBounds(pathSegment, element, nonDeletedElementsMap, zoom)
      ) {
        const relatedIds = collectErasableRelatedElements(
          element,
          nonDeletedElementsMap,
          lockedBoundContainerIds,
          lookupGroupMembers,
        );
        if (restoreToErase) {
          for (const id of relatedIds) {
            this.elementsToErase.delete(id);
          }
        } else {
          for (const id of relatedIds) {
            this.elementsToErase.add(id);
          }
        }
      }
    }

    return Array.from(this.elementsToErase);
  }

  endPath(): void {
    super.endPath();
    super.clearTrails();
    this.elementsToErase.clear();
    this.lockedBoundContainerCache = null;
  }
}

const eraserTestAfterBounds = (
  pathSegment: LineSegment<GlobalPoint>,
  element: ExcalidrawElement,
  elementsMap: ElementsMap,
  zoom: number,
): boolean => {
  const lastPoint = pathSegment[1];

  // There are shapes where the inner area should trigger erasing
  // even though the eraser path segment doesn't intersect with or
  // get close to the shape's stroke
  if (
    shouldTestInside(element) &&
    isPointInElement(lastPoint, element, elementsMap)
  ) {
    return true;
  }

  // Freedraw elements are tested for erasure by measuring the distance
  // of the eraser path and the freedraw shape outline lines to a tolerance
  // which offers a good visual precision at various zoom levels
  if (isFreeDrawElement(element)) {
    const outlinePoints = getFreedrawOutlinePoints(element);
    const strokeSegments = getFreedrawOutlineAsSegments(
      element,
      outlinePoints,
      elementsMap,
    );
    const tolerance = Math.max(2.25, 5 / zoom); // NOTE: Visually fine-tuned approximation

    for (let i = 0; i < strokeSegments.length; i++) {
      if (lineSegmentsDistance(strokeSegments[i], pathSegment) <= tolerance) {
        return true;
      }
    }

    // PERF: Test in element-local coordinates directly against the cached
    // outline without mapping or spreading all vertices into a global polygon.
    const localStart: [number, number] = [
      pathSegment[0][0] - element.x,
      pathSegment[0][1] - element.y,
    ];
    if (polygonIncludesPointNonZero(localStart, outlinePoints)) {
      return true;
    }

    return false;
  }

  const boundTextElement = getBoundTextElement(element, elementsMap);

  if (isArrowElement(element) || (isLineElement(element) && !element.polygon)) {
    const tolerance = Math.max(
      element.strokeWidth,
      (element.strokeWidth * 2) / zoom,
    );

    // If the eraser movement is so fast that a large distance is covered
    // between the last two points, the distanceToElement miss, so we test
    // agaist each segment of the linear element
    const segments = getElementLineSegments(element, elementsMap);
    for (const seg of segments) {
      if (lineSegmentsDistance(seg, pathSegment) <= tolerance) {
        return true;
      }
    }

    return false;
  }

  return (
    intersectElementWithLineSegment(element, elementsMap, pathSegment, 0, true)
      .length > 0 ||
    (!!boundTextElement &&
      intersectElementWithLineSegment(
        {
          ...boundTextElement,
          ...computeBoundTextPosition(element, boundTextElement, elementsMap),
        },
        elementsMap,
        pathSegment,
        0,
        true,
      ).length > 0)
  );
};
