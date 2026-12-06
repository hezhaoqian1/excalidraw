import {
  KEYS,
  MOBILE_ACTION_BUTTON_BG,
  arrayToMap,
  updateActiveTool,
} from "@excalidraw/common";

import { getNonDeletedElements } from "@excalidraw/element";
import { fixBindingsAfterDeletion } from "@excalidraw/element";
import { LinearElementEditor } from "@excalidraw/element";
import { newElementWith } from "@excalidraw/element";
import {
  getContainerElement,
  getBoundTextElementId,
} from "@excalidraw/element";
import {
  isBoundToContainer,
  isElbowArrow,
  isFrameLikeElement,
  isLinearElement,
} from "@excalidraw/element";

import { CaptureUpdateAction } from "@excalidraw/element";

import type {
  ExcalidrawElement,
  GroupId,
  NonDeletedExcalidrawElement,
  NonDeletedSceneElementsMap,
} from "@excalidraw/element/types";

import type { Scene } from "@excalidraw/element";

import { t } from "../i18n";
import { TrashIcon } from "../components/icons";
import { IconButton } from "../components/IconButton";

import { useStylesPanelMode } from "../components/App";

import { getSelectionStateForElements } from "../components/App.selection";

import { register } from "./register";

import type { AppClassProperties, AppState } from "../types";

const isInLockedFrame = (
  element: ExcalidrawElement,
  elementsMap: ReadonlyMap<ExcalidrawElement["id"], ExcalidrawElement>,
): boolean => {
  if (!element.frameId) {
    return false;
  }
  const frame = elementsMap.get(element.frameId);
  return Boolean(frame && !frame.isDeleted && frame.locked);
};

export const isElementEffectivelyLocked = (
  element: ExcalidrawElement,
  elementsMap: ReadonlyMap<ExcalidrawElement["id"], ExcalidrawElement>,
): boolean => {
  if (element.locked || isInLockedFrame(element, elementsMap)) {
    return true;
  }
  if (isBoundToContainer(element)) {
    const container = elementsMap.get(element.containerId);
    if (
      container &&
      !container.isDeleted &&
      (container.locked || isInLockedFrame(container, elementsMap))
    ) {
      return true;
    }
  }
  return false;
};

export const isElementOrBoundTextLocked = (
  element: ExcalidrawElement,
  elementsMap: ReadonlyMap<ExcalidrawElement["id"], ExcalidrawElement>,
): boolean => {
  if (isElementEffectivelyLocked(element, elementsMap)) {
    return true;
  }
  const boundTextId = getBoundTextElementId(element);
  if (!boundTextId) {
    return false;
  }
  const boundText = elementsMap.get(boundTextId);
  return Boolean(
    boundText &&
      !boundText.isDeleted &&
      isElementEffectivelyLocked(boundText, elementsMap),
  );
};

export const getLockedBoundContainerIds = (
  elementsMap: ReadonlyMap<ExcalidrawElement["id"], ExcalidrawElement>,
): Set<ExcalidrawElement["id"]> => {
  const lockedBoundContainerIds = new Set<ExcalidrawElement["id"]>();
  for (const el of elementsMap.values()) {
    if (
      !el.isDeleted &&
      isBoundToContainer(el) &&
      (el.locked || isInLockedFrame(el, elementsMap))
    ) {
      lockedBoundContainerIds.add(el.containerId);
    }
  }
  return lockedBoundContainerIds;
};

const lockedBoundContainerIdsCache = new WeakMap<
  NonDeletedSceneElementsMap,
  { sceneNonce: number; ids: Set<ExcalidrawElement["id"]> }
>();

const getLockedBoundContainerIdsFromTexts = (
  textElements: readonly NonDeletedExcalidrawElement[],
  elementsMap: ReadonlyMap<ExcalidrawElement["id"], ExcalidrawElement>,
): Set<ExcalidrawElement["id"]> => {
  const lockedBoundContainerIds = new Set<ExcalidrawElement["id"]>();
  for (let i = 0; i < textElements.length; i++) {
    const el = textElements[i];
    if (
      !el.isDeleted &&
      elementsMap.get(el.id) === el &&
      isBoundToContainer(el) &&
      (el.locked || isInLockedFrame(el, elementsMap))
    ) {
      lockedBoundContainerIds.add(el.containerId);
    }
  }
  return lockedBoundContainerIds;
};

/**
 * Scene-scoped cached version of `getLockedBoundContainerIds` keyed by
 * `(nonDeletedElementsMap, sceneNonce)` so repeated Styles Panel / Command
 * Palette / action renders stay O(1) on 10k-element canvases, and cold misses
 * scan only `scene.getNonDeletedTextElements()` (`O(T)` instead of `O(N)`).
 */
export const getLockedBoundContainerIdsForScene = (
  scene: Scene,
): ReadonlySet<ExcalidrawElement["id"]> => {
  const elementsMap = scene.getNonDeletedElementsMap();
  const computeLockedBoundContainerIds = () =>
    typeof scene.getNonDeletedTextElements === "function" &&
    scene.getNonDeletedElements().length === elementsMap.size
      ? getLockedBoundContainerIdsFromTexts(
          scene.getNonDeletedTextElements(),
          elementsMap,
        )
      : getLockedBoundContainerIds(elementsMap);

  const sceneNonce = scene.getSceneNonce();
  if (sceneNonce === undefined) {
    return computeLockedBoundContainerIds();
  }
  const cached = lockedBoundContainerIdsCache.get(elementsMap);
  if (cached && cached.sceneNonce === sceneNonce) {
    return cached.ids;
  }
  const ids = computeLockedBoundContainerIds();
  lockedBoundContainerIdsCache.set(elementsMap, { sceneNonce, ids });
  return ids;
};

export const isElementDeletionBlocked = (
  element: ExcalidrawElement,
  elementsMap: ReadonlyMap<ExcalidrawElement["id"], ExcalidrawElement>,
  lockedBoundContainerIds: ReadonlySet<ExcalidrawElement["id"]>,
): boolean =>
  isElementEffectivelyLocked(element, elementsMap) ||
  lockedBoundContainerIds.has(element.id);

const canUseCompactSelectionForDelete = (
  targetElements: readonly NonDeletedExcalidrawElement[],
  editingGroupId: AppState["editingGroupId"],
): boolean => {
  for (let i = 0; i < targetElements.length; i++) {
    const el = targetElements[i];
    if (isFrameLikeElement(el)) {
      return false;
    }
    if (isLinearElement(el)) {
      const firstPoint = el.points[0];
      if (
        firstPoint === undefined ||
        firstPoint[0] !== 0 ||
        firstPoint[1] !== 0
      ) {
        return false;
      }
    }
    const gids = el.groupIds;
    if (gids.length > 0) {
      let targetIdx = gids.length - 1;
      if (editingGroupId) {
        const editingIdx = gids.indexOf(editingGroupId);
        if (editingIdx > -1) {
          targetIdx = editingIdx - 1;
        }
      }
      if (targetIdx >= 0) {
        return false;
      }
    }
  }
  return true;
};

type GroupEditingFastOpts = {
  deletedIdSet: ReadonlySet<ExcalidrawElement["id"]>;
  lockedBoundContainerIds: ReadonlySet<ExcalidrawElement["id"]>;
  elementsMap: NonDeletedSceneElementsMap;
  warmByGroup: ReadonlyMap<GroupId, readonly NonDeletedExcalidrawElement[]>;
  hasFramesDeleted: boolean;
};

const deleteSelectedElements = (
  elements: readonly ExcalidrawElement[],
  appState: AppState,
  app: AppClassProperties,
  /** a deleted frame takes its children along, rather than leaving them */
  withFrameChildren: boolean,
  lockedBoundContainerIds: ReadonlySet<ExcalidrawElement["id"]>,
  precomputedSelected?: readonly NonDeletedExcalidrawElement[],
) => {
  const elementsMap = app.scene.getNonDeletedElementsMap();
  const isDeletionBlocked = (el: ExcalidrawElement) =>
    isElementDeletionBlocked(el, elementsMap, lockedBoundContainerIds);

  const isLiveSceneElements =
    elements === app.scene.getElementsIncludingDeleted();
  const hasNoInPlaceDeleted =
    typeof app.scene.hasInPlaceIsDeleted !== "function" ||
    !app.scene.hasInPlaceIsDeleted();
  const hasUniqueLiveNonDel =
    isLiveSceneElements &&
    hasNoInPlaceDeleted &&
    app.scene.getNonDeletedElements().length === elementsMap.size;

  const framesToBeDeleted = new Set<ExcalidrawElement["id"]>();
  if (precomputedSelected) {
    for (let i = 0; i < precomputedSelected.length; i++) {
      const el = precomputedSelected[i];
      if (isFrameLikeElement(el) && !isDeletionBlocked(el)) {
        framesToBeDeleted.add(el.id);
      }
    }
  } else {
    for (let i = 0; i < elements.length; i++) {
      const el = elements[i];
      if (
        !el.isDeleted &&
        appState.selectedElementIds[el.id] &&
        isFrameLikeElement(el) &&
        !isDeletionBlocked(el)
      ) {
        framesToBeDeleted.add(el.id);
      }
    }
  }
  const hasFramesToDelete = framesToBeDeleted.size > 0;
  const isChildOfDeletedFrame = (el: ExcalidrawElement) =>
    hasFramesToDelete && !!el.frameId && framesToBeDeleted.has(el.frameId);

  const warmChildrenByFrameId =
    hasFramesToDelete &&
    hasUniqueLiveNonDel &&
    typeof app.scene.hasNonDeletedChildrenByFrameIdCache === "function" &&
    app.scene.hasNonDeletedChildrenByFrameIdCache() &&
    typeof app.scene.getNonDeletedChildrenByFrameId === "function"
      ? app.scene.getNonDeletedChildrenByFrameId()
      : null;

  const selectedElementIds: Record<ExcalidrawElement["id"], true> = {};

  const isNonBoundElementDeleted = (el: ExcalidrawElement) => {
    if (el.isDeleted) {
      return false;
    }
    if (isChildOfDeletedFrame(el)) {
      return withFrameChildren && !isDeletionBlocked(el);
    }
    return !!appState.selectedElementIds[el.id] && !isDeletionBlocked(el);
  };

  // Collect unframed children of all deleted frames: O(children) via warm Scene
  // frame-children index when available, else single O(N) pass (zero throwaway
  // Map allocation on cold scenes).
  if (!withFrameChildren && hasFramesToDelete) {
    const processedElements = new Set<ExcalidrawElement["id"]>();
    if (warmChildrenByFrameId !== null) {
      for (const frameId of framesToBeDeleted) {
        const children = warmChildrenByFrameId.get(frameId);
        if (!children) {
          continue;
        }
        for (let i = 0; i < children.length; i++) {
          const el = children[i];
          if (
            el.isDeleted ||
            el.frameId !== frameId ||
            elementsMap.get(el.id) !== el ||
            processedElements.has(el.id)
          ) {
            continue;
          }
          if (isBoundToContainer(el)) {
            const containerElement = getContainerElement(el, elementsMap);
            if (
              containerElement &&
              !isDeletionBlocked(containerElement) &&
              !isNonBoundElementDeleted(containerElement)
            ) {
              selectedElementIds[containerElement.id] = true;
            }
          } else if (!isDeletionBlocked(el)) {
            selectedElementIds[el.id] = true;
          }
          processedElements.add(el.id);
        }
      }
    } else {
      for (let i = 0; i < elements.length; i++) {
        const el = elements[i];
        if (
          el.isDeleted ||
          !el.frameId ||
          !framesToBeDeleted.has(el.frameId) ||
          processedElements.has(el.id)
        ) {
          continue;
        }

        if (isBoundToContainer(el)) {
          const containerElement = getContainerElement(el, elementsMap);
          if (
            containerElement &&
            !isDeletionBlocked(containerElement) &&
            !isNonBoundElementDeleted(containerElement)
          ) {
            selectedElementIds[containerElement.id] = true;
          }
        } else if (!isDeletionBlocked(el)) {
          selectedElementIds[el.id] = true;
        }
        processedElements.add(el.id);
      }
    }
  }

  let shouldSelectEditingGroup = true;

  const selectedIds = appState.selectedElementIds;
  let soleSelectedId: ExcalidrawElement["id"] | null = null;
  const smallSelectedIds: ExcalidrawElement["id"][] = [];
  let exceededSmallSelected = false;
  for (const id in selectedIds) {
    if (
      Object.prototype.hasOwnProperty.call(selectedIds, id) &&
      selectedIds[id]
    ) {
      if (smallSelectedIds.length >= 64) {
        exceededSmallSelected = true;
        break;
      }
      smallSelectedIds.push(id);
    }
  }
  if (
    !hasFramesToDelete &&
    !exceededSmallSelected &&
    smallSelectedIds.length === 1
  ) {
    soleSelectedId = smallSelectedIds[0];
  }

  const nextElements = elements.slice();
  const newlyDeletedElements: ExcalidrawElement[] = [];

  const canUseWarmSparseDelete =
    !exceededSmallSelected &&
    isLiveSceneElements &&
    hasNoInPlaceDeleted &&
    elements.length > 64 &&
    typeof app.scene.hasElementIndexCache === "function" &&
    app.scene.hasElementIndexCache() &&
    app.scene.hasUniqueIdsWithoutOrphanBoundText();

  // Case A: O(K) sparse delete fast path on unique warm live scenes without
  // frames to delete or active group editing.
  if (
    canUseWarmSparseDelete &&
    !hasFramesToDelete &&
    !appState.editingGroupId
  ) {
    if (smallSelectedIds.length > 0) {
      const targetIndices: number[] = [];
      const seenIndices = new Set<number>();
      for (let s = 0; s < smallSelectedIds.length; s++) {
        const idx = app.scene.getElementIndex(smallSelectedIds[s]);
        if (idx === -1) {
          continue;
        }
        const el = elements[idx];
        if (!el.isDeleted && !seenIndices.has(idx)) {
          seenIndices.add(idx);
          targetIndices.push(idx);
        }
        if (!el.isDeleted) {
          const btId = getBoundTextElementId(el);
          if (btId) {
            const btIdx = app.scene.getElementIndex(btId);
            if (btIdx !== -1 && !seenIndices.has(btIdx)) {
              const bt = elements[btIdx];
              if (
                !bt.isDeleted &&
                bt.type === "text" &&
                bt.containerId === el.id
              ) {
                seenIndices.add(btIdx);
                targetIndices.push(btIdx);
              }
            }
          }
        }
      }
      if (targetIndices.length > 1) {
        targetIndices.sort((a, b) => a - b);
      }
      for (let t = 0; t < targetIndices.length; t++) {
        const idx = targetIndices[t];
        const el = elements[idx];
        if (el.isDeleted) {
          continue;
        }
        let nextEl: ExcalidrawElement = el;
        if (isBoundToContainer(el)) {
          const containerElement = getContainerElement(el, elementsMap);
          if (
            !isDeletionBlocked(el) &&
            containerElement &&
            isNonBoundElementDeleted(containerElement)
          ) {
            nextEl = newElementWith(el, { isDeleted: true });
          } else if (isDeletionBlocked(el)) {
            nextEl = el;
          } else if (appState.selectedElementIds[el.id]) {
            nextEl = newElementWith(el, { isDeleted: true });
          }
        } else if (isNonBoundElementDeleted(el)) {
          nextEl = newElementWith(el, { isDeleted: true });
        }
        if (nextEl !== el) {
          nextElements[idx] = nextEl;
        }
        if (nextEl.isDeleted) {
          newlyDeletedElements.push(nextEl);
        }
      }
    }

    return {
      elements: nextElements,
      nonDeletedNextElements: undefined,
      newlyDeletedElements,
      groupEditingFastOpts: undefined,
      appState: {
        ...appState,
        ...getSelectionStateForElements([], [], {
          ...appState,
          editingGroupId: null,
          selectedLinearElement: null,
        }),
      },
    };
  }

  // Case B: O(K + children) sparse delete fast path for deleting frames while
  // keeping their children (`!withFrameChildren`) without active group editing.
  if (
    canUseWarmSparseDelete &&
    hasFramesToDelete &&
    !withFrameChildren &&
    !appState.editingGroupId &&
    warmChildrenByFrameId !== null
  ) {
    const targetIndices: number[] = [];
    const seenIndices = new Set<number>();
    const enqueueIdWithBoundText = (id: ExcalidrawElement["id"]) => {
      const idx = app.scene.getElementIndex(id);
      if (idx === -1) {
        return;
      }
      const el = elements[idx];
      if (el.isDeleted) {
        return;
      }
      if (!seenIndices.has(idx)) {
        seenIndices.add(idx);
        targetIndices.push(idx);
      }
      const btId = getBoundTextElementId(el);
      if (btId) {
        const btIdx = app.scene.getElementIndex(btId);
        if (btIdx !== -1 && !seenIndices.has(btIdx)) {
          const bt = elements[btIdx];
          if (!bt.isDeleted && bt.type === "text" && bt.containerId === el.id) {
            seenIndices.add(btIdx);
            targetIndices.push(btIdx);
          }
        }
      }
    };

    for (let s = 0; s < smallSelectedIds.length; s++) {
      enqueueIdWithBoundText(smallSelectedIds[s]);
    }
    for (const frameId of framesToBeDeleted) {
      const children = warmChildrenByFrameId.get(frameId);
      if (!children) {
        continue;
      }
      for (let c = 0; c < children.length; c++) {
        const child = children[c];
        if (!child.isDeleted && child.frameId === frameId) {
          enqueueIdWithBoundText(child.id);
        }
      }
    }

    if (targetIndices.length > 1) {
      targetIndices.sort((a, b) => a - b);
    }

    for (let t = 0; t < targetIndices.length; t++) {
      const idx = targetIndices[t];
      const el = elements[idx];
      if (el.isDeleted) {
        continue;
      }
      let nextEl: ExcalidrawElement = el;
      if (isBoundToContainer(el)) {
        const containerElement = getContainerElement(el, elementsMap);
        if (
          !isDeletionBlocked(el) &&
          containerElement &&
          isNonBoundElementDeleted(containerElement)
        ) {
          nextEl = newElementWith(el, { isDeleted: true });
        } else if (
          isChildOfDeletedFrame(el) ||
          (containerElement && isChildOfDeletedFrame(containerElement))
        ) {
          if (containerElement && !isDeletionBlocked(containerElement)) {
            selectedElementIds[containerElement.id] = true;
          }
          nextEl = isChildOfDeletedFrame(el)
            ? newElementWith(el, { frameId: null })
            : el;
        } else if (isDeletionBlocked(el)) {
          nextEl = isChildOfDeletedFrame(el)
            ? newElementWith(el, { frameId: null })
            : el;
        } else if (appState.selectedElementIds[el.id]) {
          nextEl = newElementWith(el, { isDeleted: true });
        }
      } else if (isNonBoundElementDeleted(el)) {
        nextEl = newElementWith(el, { isDeleted: true });
      } else if (isChildOfDeletedFrame(el)) {
        if (!isDeletionBlocked(el)) {
          selectedElementIds[el.id] = true;
        }
        nextEl = newElementWith(el, { frameId: null });
      }

      if (nextEl !== el) {
        nextElements[idx] = nextEl;
      }
      if (nextEl.isDeleted) {
        newlyDeletedElements.push(nextEl);
      }
    }

    const nextSelectedEntries: Array<{
      idx: number;
      el: NonDeletedExcalidrawElement;
    }> = [];
    for (const id in selectedElementIds) {
      if (
        Object.prototype.hasOwnProperty.call(selectedElementIds, id) &&
        selectedElementIds[id]
      ) {
        const idx = app.scene.getElementIndex(id);
        if (idx !== -1) {
          const el = nextElements[idx];
          if (el && !el.isDeleted) {
            nextSelectedEntries.push({
              idx,
              el: el as NonDeletedExcalidrawElement,
            });
          }
        }
      }
    }
    if (nextSelectedEntries.length > 1) {
      nextSelectedEntries.sort((a, b) => a.idx - b.idx);
    }
    const nextSelectedElements = nextSelectedEntries.map((entry) => entry.el);
    const nextSelectionBaseState: AppState = {
      ...appState,
      editingGroupId: null,
      selectedLinearElement: null,
    };
    if (canUseCompactSelectionForDelete(nextSelectedElements, null)) {
      return {
        elements: nextElements,
        nonDeletedNextElements: undefined,
        newlyDeletedElements,
        groupEditingFastOpts: undefined,
        appState: {
          ...appState,
          ...getSelectionStateForElements(
            nextSelectedElements,
            nextSelectedElements,
            nextSelectionBaseState,
            false,
            arrayToMap(nextSelectedElements),
          ),
        },
      };
    }
    const nonDeletedNextElements = getNonDeletedElements(nextElements);
    return {
      elements: nextElements,
      nonDeletedNextElements,
      newlyDeletedElements,
      groupEditingFastOpts: undefined,
      appState: {
        ...appState,
        ...getSelectionStateForElements(
          nextSelectedElements,
          nonDeletedNextElements,
          nextSelectionBaseState,
        ),
      },
    };
  }

  // Case C: O(K + group) sparse delete fast path when deleting inside an
  // active `editingGroupId` without frames to delete on a warm live scene.
  const warmByGroup =
    canUseWarmSparseDelete &&
    !hasFramesToDelete &&
    !!appState.editingGroupId &&
    hasUniqueLiveNonDel &&
    typeof app.scene.hasNonDeletedElementsByGroupIdCache === "function" &&
    app.scene.hasNonDeletedElementsByGroupIdCache() &&
    typeof app.scene.getNonDeletedElementsByGroupId === "function"
      ? app.scene.getNonDeletedElementsByGroupId()
      : null;

  if (
    canUseWarmSparseDelete &&
    !hasFramesToDelete &&
    appState.editingGroupId &&
    warmByGroup !== null
  ) {
    const deletedIdSet = new Set<ExcalidrawElement["id"]>();
    if (smallSelectedIds.length > 0) {
      const targetIndices: number[] = [];
      const seenIndices = new Set<number>();
      for (let s = 0; s < smallSelectedIds.length; s++) {
        const idx = app.scene.getElementIndex(smallSelectedIds[s]);
        if (idx === -1) {
          continue;
        }
        const el = elements[idx];
        if (!el.isDeleted && !seenIndices.has(idx)) {
          seenIndices.add(idx);
          targetIndices.push(idx);
        }
        if (!el.isDeleted) {
          const btId = getBoundTextElementId(el);
          if (btId) {
            const btIdx = app.scene.getElementIndex(btId);
            if (btIdx !== -1 && !seenIndices.has(btIdx)) {
              const bt = elements[btIdx];
              if (
                !bt.isDeleted &&
                bt.type === "text" &&
                bt.containerId === el.id
              ) {
                seenIndices.add(btIdx);
                targetIndices.push(btIdx);
              }
            }
          }
        }
      }
      if (targetIndices.length > 1) {
        targetIndices.sort((a, b) => a - b);
      }
      for (let t = 0; t < targetIndices.length; t++) {
        const idx = targetIndices[t];
        const el = elements[idx];
        if (el.isDeleted) {
          continue;
        }
        let nextEl: ExcalidrawElement = el;
        if (isBoundToContainer(el)) {
          const containerElement = getContainerElement(el, elementsMap);
          if (
            !isDeletionBlocked(el) &&
            containerElement &&
            isNonBoundElementDeleted(containerElement)
          ) {
            nextEl = newElementWith(el, { isDeleted: true });
          } else if (isDeletionBlocked(el)) {
            nextEl = el;
          } else if (appState.selectedElementIds[el.id]) {
            nextEl = newElementWith(el, { isDeleted: true });
          }
        } else if (isNonBoundElementDeleted(el)) {
          nextEl = newElementWith(el, { isDeleted: true });
        }
        if (nextEl !== el) {
          nextElements[idx] = nextEl;
        }
        if (nextEl.isDeleted) {
          newlyDeletedElements.push(nextEl);
          deletedIdSet.add(nextEl.id);
        }
      }
    }

    let nextEditingGroupId: AppState["editingGroupId"] =
      appState.editingGroupId;
    const editingGroupId = appState.editingGroupId;
    let remainingCount = 0;
    let firstEligible: NonDeletedExcalidrawElement | null = null;
    const editBucket = warmByGroup.get(editingGroupId);
    if (editBucket) {
      for (let i = 0; i < editBucket.length; i++) {
        const el = editBucket[i];
        if (
          el.isDeleted ||
          deletedIdSet.has(el.id) ||
          isBoundToContainer(el) ||
          !el.groupIds.includes(editingGroupId)
        ) {
          continue;
        }
        remainingCount++;
        if (firstEligible === null && !isDeletionBlocked(el)) {
          firstEligible = el;
        }
        if (firstEligible !== null && remainingCount > 1) {
          break;
        }
      }
    }
    if (firstEligible !== null && remainingCount > 1) {
      selectedElementIds[firstEligible.id] = true;
    } else {
      nextEditingGroupId = null;
      if (firstEligible) {
        selectedElementIds[firstEligible.id] = true;
        const editingGroupIdx = firstEligible.groupIds.indexOf(editingGroupId);
        const superGroupId = firstEligible.groupIds[editingGroupIdx + 1];
        if (superGroupId) {
          const superBucket = warmByGroup.get(superGroupId);
          if (superBucket) {
            let firstSuperEl: NonDeletedExcalidrawElement | null = null;
            let superCount = 0;
            for (let i = 0; i < superBucket.length; i++) {
              const el = superBucket[i];
              if (
                el.isDeleted ||
                deletedIdSet.has(el.id) ||
                isBoundToContainer(el) ||
                isDeletionBlocked(el) ||
                !el.groupIds.includes(superGroupId)
              ) {
                continue;
              }
              superCount++;
              if (superCount === 1) {
                firstSuperEl = el;
              } else {
                if (superCount === 2) {
                  nextEditingGroupId = superGroupId;
                  selectedElementIds[firstSuperEl!.id] = true;
                }
                selectedElementIds[el.id] = true;
              }
            }
          }
        }
      }
    }

    const nextSelectedEntries: Array<{
      idx: number;
      el: NonDeletedExcalidrawElement;
    }> = [];
    for (const id in selectedElementIds) {
      if (
        Object.prototype.hasOwnProperty.call(selectedElementIds, id) &&
        selectedElementIds[id]
      ) {
        const idx = app.scene.getElementIndex(id);
        if (idx !== -1) {
          const el = nextElements[idx];
          if (el && !el.isDeleted) {
            nextSelectedEntries.push({
              idx,
              el: el as NonDeletedExcalidrawElement,
            });
          }
        }
      }
    }
    if (nextSelectedEntries.length > 1) {
      nextSelectedEntries.sort((a, b) => a.idx - b.idx);
    }
    const nextSelectedElements = nextSelectedEntries.map((entry) => entry.el);
    const nextSelectionBaseState: AppState = {
      ...appState,
      editingGroupId: nextEditingGroupId,
      selectedLinearElement: null,
    };
    const groupEditingFastOpts: GroupEditingFastOpts = {
      deletedIdSet,
      lockedBoundContainerIds,
      elementsMap,
      warmByGroup,
      hasFramesDeleted: false,
    };

    if (
      canUseCompactSelectionForDelete(nextSelectedElements, nextEditingGroupId)
    ) {
      return {
        elements: nextElements,
        nonDeletedNextElements: undefined,
        newlyDeletedElements,
        groupEditingFastOpts,
        appState: {
          ...appState,
          ...getSelectionStateForElements(
            nextSelectedElements,
            nextSelectedElements,
            nextSelectionBaseState,
            false,
            arrayToMap(nextSelectedElements),
          ),
        },
      };
    }

    const nonDeletedNextElements = getNonDeletedElements(nextElements);
    return {
      elements: nextElements,
      nonDeletedNextElements,
      newlyDeletedElements,
      groupEditingFastOpts,
      appState: {
        ...appState,
        ...getSelectionStateForElements(
          nextSelectedElements,
          nonDeletedNextElements,
          nextSelectionBaseState,
        ),
      },
    };
  }

  const nonDeletedNextElements: NonDeletedExcalidrawElement[] = [];

  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (el.isDeleted) {
      continue;
    }

    if (!hasFramesToDelete) {
      if (soleSelectedId !== null) {
        if (
          el.id !== soleSelectedId &&
          (el.type !== "text" || el.containerId !== soleSelectedId)
        ) {
          nonDeletedNextElements.push(el as NonDeletedExcalidrawElement);
          continue;
        }
      } else if (
        !(
          Object.prototype.hasOwnProperty.call(selectedIds, el.id) &&
          selectedIds[el.id]
        ) &&
        (el.type !== "text" ||
          el.containerId == null ||
          !(
            Object.prototype.hasOwnProperty.call(selectedIds, el.containerId) &&
            selectedIds[el.containerId]
          ))
      ) {
        nonDeletedNextElements.push(el as NonDeletedExcalidrawElement);
        continue;
      }
    }

    let nextEl: ExcalidrawElement = el;

    if (isBoundToContainer(el)) {
      const containerElement = getContainerElement(el, elementsMap);

      if (
        !isDeletionBlocked(el) &&
        containerElement &&
        isNonBoundElementDeleted(containerElement)
      ) {
        nextEl = newElementWith(el, { isDeleted: true });
      } else if (
        !withFrameChildren &&
        (isChildOfDeletedFrame(el) ||
          (containerElement && isChildOfDeletedFrame(containerElement)))
      ) {
        shouldSelectEditingGroup = false;
        if (containerElement && !isDeletionBlocked(containerElement)) {
          selectedElementIds[containerElement.id] = true;
        }
        nextEl = isChildOfDeletedFrame(el)
          ? newElementWith(el, { frameId: null })
          : el;
      } else if (isDeletionBlocked(el)) {
        nextEl = isChildOfDeletedFrame(el)
          ? newElementWith(el, { frameId: null })
          : el;
      } else if (
        appState.selectedElementIds[el.id] ||
        (withFrameChildren && isChildOfDeletedFrame(el))
      ) {
        nextEl = newElementWith(el, { isDeleted: true });
      }
    } else if (isNonBoundElementDeleted(el)) {
      nextEl = newElementWith(el, { isDeleted: true });
    } else if (isChildOfDeletedFrame(el)) {
      // if deleting a frame without its children, remove the children from it and select them
      shouldSelectEditingGroup = false;
      if (!isDeletionBlocked(el)) {
        selectedElementIds[el.id] = true;
      }
      nextEl = newElementWith(el, { frameId: null });
    }

    if (nextEl !== el) {
      nextElements[i] = nextEl;
    }
    if (nextEl.isDeleted) {
      newlyDeletedElements.push(nextEl);
    } else {
      nonDeletedNextElements.push(nextEl as NonDeletedExcalidrawElement);
    }
  }

  let nextEditingGroupId = appState.editingGroupId;

  // select next eligible element in currently editing group or supergroup
  if (shouldSelectEditingGroup && appState.editingGroupId) {
    const editingGroupId = appState.editingGroupId;
    let remainingCount = 0;
    let firstEligible: NonDeletedExcalidrawElement | null = null;
    for (let i = 0; i < nonDeletedNextElements.length; i++) {
      const el = nonDeletedNextElements[i];
      if (
        el.groupIds.length > 0 &&
        el.groupIds.includes(editingGroupId) &&
        !isBoundToContainer(el)
      ) {
        remainingCount++;
        if (firstEligible === null && !isDeletionBlocked(el)) {
          firstEligible = el;
        }
        if (firstEligible !== null && remainingCount > 1) {
          break;
        }
      }
    }
    if (firstEligible !== null && remainingCount > 1) {
      selectedElementIds[firstEligible.id] = true;
    } else {
      nextEditingGroupId = null;
      if (firstEligible) {
        selectedElementIds[firstEligible.id] = true;
        const editingGroupIdx = firstEligible.groupIds.indexOf(editingGroupId);
        const superGroupId = firstEligible.groupIds[editingGroupIdx + 1];
        if (superGroupId) {
          let firstSuperEl: NonDeletedExcalidrawElement | null = null;
          let superCount = 0;
          for (let i = 0; i < nonDeletedNextElements.length; i++) {
            const el = nonDeletedNextElements[i];
            if (
              el.groupIds.length > 0 &&
              el.groupIds.includes(superGroupId) &&
              !isBoundToContainer(el) &&
              !isDeletionBlocked(el)
            ) {
              superCount++;
              if (superCount === 1) {
                firstSuperEl = el;
              } else {
                if (superCount === 2) {
                  nextEditingGroupId = superGroupId;
                  selectedElementIds[firstSuperEl!.id] = true;
                }
                selectedElementIds[el.id] = true;
              }
            }
          }
        }
      }
    }
  }

  const nextSelectedElements: NonDeletedExcalidrawElement[] = [];
  let hasNextSelectedIds = false;
  for (const id in selectedElementIds) {
    if (Object.prototype.hasOwnProperty.call(selectedElementIds, id)) {
      hasNextSelectedIds = true;
      break;
    }
  }
  if (hasNextSelectedIds) {
    for (let i = 0; i < nonDeletedNextElements.length; i++) {
      const el = nonDeletedNextElements[i];
      if (selectedElementIds[el.id]) {
        nextSelectedElements.push(el);
      }
    }
  }

  return {
    elements: nextElements,
    nonDeletedNextElements,
    newlyDeletedElements,
    groupEditingFastOpts: undefined,
    appState: {
      ...appState,
      ...getSelectionStateForElements(
        nextSelectedElements,
        nonDeletedNextElements,
        {
          ...appState,
          editingGroupId: nextEditingGroupId,
          selectedLinearElement: null,
        },
      ),
    },
  };
};

const handleGroupEditingState = (
  appState: AppState,
  elements: readonly ExcalidrawElement[],
  precomputedNonDeleted?: readonly NonDeletedExcalidrawElement[],
  fastOpts?: GroupEditingFastOpts,
): AppState => {
  if (appState.editingGroupId) {
    const editingGroupId = appState.editingGroupId;
    if (fastOpts && !fastOpts.hasFramesDeleted) {
      const bucket = fastOpts.warmByGroup.get(editingGroupId);
      let firstEligibleSibling: NonDeletedExcalidrawElement | null = null;
      if (bucket) {
        for (let i = 0; i < bucket.length; i++) {
          const el = bucket[i];
          if (
            el.isDeleted ||
            fastOpts.deletedIdSet.has(el.id) ||
            isBoundToContainer(el) ||
            !el.groupIds.includes(editingGroupId)
          ) {
            continue;
          }
          if (
            !isElementDeletionBlocked(
              el,
              fastOpts.elementsMap,
              fastOpts.lockedBoundContainerIds,
            )
          ) {
            firstEligibleSibling = el;
            break;
          }
        }
      }
      if (!firstEligibleSibling) {
        return {
          ...appState,
          editingGroupId: null,
          selectedGroupIds: {},
          selectedLinearElement: null,
        };
      }
      if (
        canUseCompactSelectionForDelete([firstEligibleSibling], editingGroupId)
      ) {
        return {
          ...appState,
          ...getSelectionStateForElements(
            [firstEligibleSibling],
            [firstEligibleSibling],
            {
              ...appState,
              selectedLinearElement: null,
            },
            false,
            arrayToMap([firstEligibleSibling]),
          ),
        };
      }
      const nonDeletedElements =
        precomputedNonDeleted ?? getNonDeletedElements(elements);
      return {
        ...appState,
        ...getSelectionStateForElements(
          [firstEligibleSibling],
          nonDeletedElements,
          {
            ...appState,
            selectedLinearElement: null,
          },
        ),
      };
    }

    const nonDeletedElements =
      precomputedNonDeleted ?? getNonDeletedElements(elements);

    // Collect non-bound group siblings and check whether any live element is
    // locked in one pass. When nothing in the scene is locked (or no siblings
    // remain), we avoid allocating a 10k `arrayToMap` + `getLockedBoundContainerIds`.
    const rawSiblings: NonDeletedExcalidrawElement[] = [];
    let hasAnyLocked = false;
    for (let i = 0; i < nonDeletedElements.length; i++) {
      const el = nonDeletedElements[i];
      if (el.locked) {
        hasAnyLocked = true;
      }
      if (
        el.groupIds.length > 0 &&
        el.groupIds.includes(editingGroupId) &&
        !isBoundToContainer(el)
      ) {
        rawSiblings.push(el);
      }
    }

    if (rawSiblings.length === 0) {
      return {
        ...appState,
        editingGroupId: null,
        selectedGroupIds: {},
        selectedLinearElement: null,
      };
    }

    if (!hasAnyLocked) {
      return {
        ...appState,
        ...getSelectionStateForElements([rawSiblings[0]], nonDeletedElements, {
          ...appState,
          selectedLinearElement: null,
        }),
      };
    }

    const nonDeletedElementsMap = arrayToMap(nonDeletedElements);
    const lockedBoundContainerIds = getLockedBoundContainerIds(
      nonDeletedElementsMap,
    );
    let firstEligibleSibling: NonDeletedExcalidrawElement | null = null;
    for (let i = 0; i < rawSiblings.length; i++) {
      const el = rawSiblings[i];
      if (
        !isElementDeletionBlocked(
          el,
          nonDeletedElementsMap,
          lockedBoundContainerIds,
        )
      ) {
        firstEligibleSibling = el;
        break;
      }
    }
    if (firstEligibleSibling) {
      return {
        ...appState,
        ...getSelectionStateForElements(
          [firstEligibleSibling],
          nonDeletedElements,
          {
            ...appState,
            selectedLinearElement: null,
          },
          undefined,
          nonDeletedElementsMap,
        ),
      };
    }
    return {
      ...appState,
      editingGroupId: null,
      selectedGroupIds: {},
      selectedLinearElement: null,
    };
  }
  return appState;
};

export const actionDeleteSelected = register<{
  withFrameChildren?: boolean;
} | null>({
  name: "deleteSelectedElements",
  label: "labels.delete",
  icon: TrashIcon,
  trackEvent: { category: "element", action: "delete" },
  perform: (elements, appState, formData, app) => {
    if (appState.viewModeEnabled) {
      return false;
    }

    const elementsMap = app.scene.getNonDeletedElementsMap();
    const lockedBoundContainerIds = getLockedBoundContainerIdsForScene(
      app.scene,
    );

    if (appState.selectedLinearElement?.isEditing) {
      const { elementId, selectedPointsIndices } =
        appState.selectedLinearElement;
      const linearElement = LinearElementEditor.getElement(
        elementId,
        elementsMap,
      );
      if (
        !linearElement ||
        isElementDeletionBlocked(
          linearElement,
          elementsMap,
          lockedBoundContainerIds,
        )
      ) {
        return false;
      }
      // case: no point selected → do nothing, as deleting the whole element
      // is most likely a mistake, where you wanted to delete a specific point
      // but failed to select it (or you thought it's selected, while it was
      // only in a hover state)
      if (selectedPointsIndices == null) {
        return false;
      }

      const uniqueValidSelectedIndices = Array.from(
        new Set(
          selectedPointsIndices.filter(
            (idx) => idx >= 0 && idx < linearElement.points.length,
          ),
        ),
      );
      if (uniqueValidSelectedIndices.length === 0) {
        return false;
      }

      const isUncommittedPoint =
        Boolean(appState.selectedLinearElement.isEditing) &&
        appState.selectedLinearElement.elementId === linearElement.id &&
        appState.selectedLinearElement.lastUncommittedPoint ===
          linearElement.points[linearElement.points.length - 1];
      const nextPointsAfterDelete =
        LinearElementEditor.computePointsAfterDeletion(
          linearElement,
          uniqueValidSelectedIndices,
          isUncommittedPoint,
        );
      const isDeletingElbowEndpoint =
        isElbowArrow(linearElement) &&
        (uniqueValidSelectedIndices.includes(0) ||
          uniqueValidSelectedIndices.includes(linearElement.points.length - 1));

      // case: deleting all points, leaving fewer than the minimum valid points
      // (2 for open linear elements, 3 unique vertices / 4 points for closed
      // polygons), or deleting an elbow arrow's semantic endpoint -> delete the
      // entire linear element
      if (!nextPointsAfterDelete || isDeletingElbowEndpoint) {
        const newlyDeletedElements: ExcalidrawElement[] = [];
        const isLiveLinearDeleteScene =
          elements === app.scene.getElementsIncludingDeleted();
        let nextElements: ExcalidrawElement[];
        if (
          isLiveLinearDeleteScene &&
          elements.length > 64 &&
          typeof app.scene.hasElementIndexCache === "function" &&
          app.scene.hasElementIndexCache() &&
          app.scene.hasUniqueIdsWithoutOrphanBoundText()
        ) {
          nextElements = elements.slice();
          const targetIndices: number[] = [];
          const linIdx = app.scene.getElementIndex(linearElement.id);
          if (linIdx !== -1) {
            targetIndices.push(linIdx);
          }
          const btId = getBoundTextElementId(linearElement);
          if (btId) {
            const btIdx = app.scene.getElementIndex(btId);
            if (btIdx !== -1 && btIdx !== linIdx) {
              const bt = elements[btIdx];
              if (
                isBoundToContainer(bt) &&
                bt.containerId === linearElement.id
              ) {
                targetIndices.push(btIdx);
              }
            }
          }
          if (
            targetIndices.length === 2 &&
            targetIndices[0] > targetIndices[1]
          ) {
            const tmp = targetIndices[0];
            targetIndices[0] = targetIndices[1];
            targetIndices[1] = tmp;
          }
          for (let t = 0; t < targetIndices.length; t++) {
            const idx = targetIndices[t];
            const el = elements[idx];
            if (
              !isElementDeletionBlocked(
                el,
                elementsMap,
                lockedBoundContainerIds,
              )
            ) {
              const deleted = newElementWith(el, { isDeleted: true });
              if (!el.isDeleted && deleted.isDeleted) {
                newlyDeletedElements.push(deleted);
              }
              nextElements[idx] = deleted;
            }
          }
        } else {
          nextElements = elements.map((el) => {
            if (
              !isElementDeletionBlocked(
                el,
                elementsMap,
                lockedBoundContainerIds,
              ) &&
              (el.id === linearElement.id ||
                (isBoundToContainer(el) && el.containerId === linearElement.id))
            ) {
              const deleted = newElementWith(el, { isDeleted: true });
              if (!el.isDeleted && deleted.isDeleted) {
                newlyDeletedElements.push(deleted);
              }
              return deleted;
            }
            return el;
          });
        }
        fixBindingsAfterDeletion(
          nextElements,
          newlyDeletedElements,
          isLiveLinearDeleteScene ? app.scene : undefined,
        );
        const nextAppState = handleGroupEditingState(
          {
            ...appState,
            selectedLinearElement: null,
          },
          nextElements,
        );
        const nextSelectedElementIds = { ...nextAppState.selectedElementIds };
        for (const deleted of newlyDeletedElements) {
          delete nextSelectedElementIds[deleted.id];
        }

        return {
          elements: nextElements,
          appState: {
            ...nextAppState,
            selectedElementIds: nextSelectedElementIds,
            selectedLinearElement: nextAppState.selectedLinearElement,
            multiElement:
              nextAppState.multiElement?.id === linearElement.id
                ? null
                : nextAppState.multiElement,
            newElement:
              nextAppState.newElement?.id === linearElement.id
                ? null
                : nextAppState.newElement,
          },
          captureUpdate: CaptureUpdateAction.IMMEDIATELY,
        };
      }

      const prevVersion = linearElement.version;
      LinearElementEditor.deletePoints(
        linearElement,
        app,
        uniqueValidSelectedIndices,
      );

      if (linearElement.version === prevVersion) {
        return false;
      }

      const minDeletedIndex = Math.min(...uniqueValidSelectedIndices);
      const nextSelectedPointIndex = Math.min(
        Math.max(0, minDeletedIndex - 1),
        Math.max(0, linearElement.points.length - 1),
      );

      return {
        elements,
        appState: {
          ...appState,
          selectedLinearElement: {
            ...appState.selectedLinearElement,
            selectedPointsIndices: [nextSelectedPointIndex],
            lastUncommittedPoint:
              appState.selectedLinearElement.lastUncommittedPoint &&
              linearElement.points[linearElement.points.length - 1] ===
                appState.selectedLinearElement.lastUncommittedPoint
                ? appState.selectedLinearElement.lastUncommittedPoint
                : null,
          },
        },
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      };
    }

    let hasSelected = false;
    let hasUnblockedSelected = false;
    const isLiveSceneElements =
      elements === app.scene.getElementsIncludingDeleted();
    let hasMultipleSelectedIds = false;
    let seenSelectedKeyCount = 0;
    for (const id in appState.selectedElementIds) {
      if (
        Object.prototype.hasOwnProperty.call(appState.selectedElementIds, id) &&
        appState.selectedElementIds[id]
      ) {
        seenSelectedKeyCount++;
        if (seenSelectedKeyCount > 1) {
          hasMultipleSelectedIds = true;
          break;
        }
      }
    }
    const canUseSceneSelected =
      isLiveSceneElements &&
      (!hasMultipleSelectedIds ||
        (typeof app.scene.hasElementIndexCache === "function" &&
          app.scene.hasElementIndexCache()));
    const precomputedSelected = canUseSceneSelected
      ? app.scene.getSelectedElements(appState)
      : undefined;
    if (precomputedSelected) {
      hasSelected = precomputedSelected.length > 0;
      for (let i = 0; i < precomputedSelected.length; i++) {
        if (
          !isElementDeletionBlocked(
            precomputedSelected[i],
            elementsMap,
            lockedBoundContainerIds,
          )
        ) {
          hasUnblockedSelected = true;
          break;
        }
      }
    } else {
      for (let i = 0; i < elements.length; i++) {
        const el = elements[i];
        if (!el.isDeleted && appState.selectedElementIds[el.id]) {
          hasSelected = true;
          if (
            !isElementDeletionBlocked(el, elementsMap, lockedBoundContainerIds)
          ) {
            hasUnblockedSelected = true;
            break;
          }
        }
      }
    }
    if (hasSelected && !hasUnblockedSelected) {
      return false;
    }

    let {
      elements: nextElements,
      nonDeletedNextElements,
      newlyDeletedElements,
      groupEditingFastOpts,
      appState: nextAppState,
    } = deleteSelectedElements(
      elements,
      appState,
      app,
      !!formData?.withFrameChildren,
      lockedBoundContainerIds,
      precomputedSelected,
    );

    fixBindingsAfterDeletion(
      nextElements,
      newlyDeletedElements,
      isLiveSceneElements ? app.scene : undefined,
    );

    nextAppState = handleGroupEditingState(
      nextAppState,
      nextElements,
      nonDeletedNextElements,
      groupEditingFastOpts,
    );

    return {
      elements: nextElements,
      appState: {
        ...nextAppState,
        activeTool: updateActiveTool(appState, {
          type: app.state.preferredSelectionTool.type,
        }),
        multiElement: null,
        newElement: null,
        activeEmbeddable: null,
        selectedLinearElement: nextAppState.selectedLinearElement,
      },
      captureUpdate: hasSelected
        ? CaptureUpdateAction.IMMEDIATELY
        : CaptureUpdateAction.EVENTUALLY,
    };
  },
  keyTest: (event, appState, elements) =>
    (event.key === KEYS.BACKSPACE || event.key === KEYS.DELETE) &&
    !event[KEYS.CTRL_OR_CMD],
  PanelComponent: ({ elements, appState, updateData, app }) => {
    const isMobile = useStylesPanelMode() === "mobile";
    const selectedElements = app.scene.getSelectedElements({
      selectedElementIds: appState.selectedElementIds,
      includeBoundTextElement: false,
      includeElementsInFrames: false,
    });
    let isDisabled = appState.viewModeEnabled || selectedElements.length === 0;
    if (!isDisabled) {
      const elementsMap = app.scene.getNonDeletedElementsMap();
      let hasEffectivelyUnlocked = false;
      for (let i = 0; i < selectedElements.length; i++) {
        if (!isElementEffectivelyLocked(selectedElements[i], elementsMap)) {
          hasEffectivelyUnlocked = true;
          break;
        }
      }
      if (!hasEffectivelyUnlocked) {
        isDisabled = true;
      } else {
        const lockedBoundContainerIds = getLockedBoundContainerIdsForScene(
          app.scene,
        );
        isDisabled = selectedElements.every((el) =>
          isElementDeletionBlocked(el, elementsMap, lockedBoundContainerIds),
        );
      }
    }

    return (
      <IconButton
        type="button"
        icon={TrashIcon}
        title={t("labels.delete")}
        aria-label={t("labels.delete")}
        onClick={() => updateData(null)}
        disabled={isDisabled}
        style={{
          ...(isMobile && appState.openPopup !== "compactOtherProperties"
            ? MOBILE_ACTION_BUTTON_BG
            : {}),
        }}
      />
    );
  },
});
