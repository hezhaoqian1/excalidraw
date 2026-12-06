import { KEYS, arrayToMap, randomId } from "@excalidraw/common";

import {
  elementsAreInSameGroup,
  getBoundTextElement,
  isBoundToContainer,
  isFrameLikeElement,
  isNonDeletedElement,
  newElementWith,
} from "@excalidraw/element";

import { CaptureUpdateAction } from "@excalidraw/element";

import type {
  ExcalidrawElement,
  NonDeletedExcalidrawElement,
  OrderedExcalidrawElement,
} from "@excalidraw/element/types";

import { getSelectionStateForElements } from "../components/App.selection";
import { LockedIcon, UnlockedIcon } from "../components/icons";

import { getSelectedElements } from "../scene";

import { register } from "./register";

import type { AppClassProperties, AppState } from "../types";

const hasOwn = (obj: Readonly<Record<string, unknown>>, key: string) =>
  Object.prototype.hasOwnProperty.call(obj, key);

const shouldLock = (elements: readonly ExcalidrawElement[]) =>
  elements.every((el) => !el.locked);

const canToggleElementLock = (appState: AppState, app: AppClassProperties) => {
  if (appState.viewModeEnabled) {
    return false;
  }
  const elementsMap = app.scene.getNonDeletedElementsMap();
  const selectedElements = app.scene.getSelectedElements(appState);
  if (selectedElements.length === 0) {
    return false;
  }
  const selectedElementIds = appState.selectedElementIds;
  for (let i = 0; i < selectedElements.length; i++) {
    const element = selectedElements[i];
    if (!element.locked || !element.frameId) {
      continue;
    }
    const frame = elementsMap.get(element.frameId);
    if (frame?.locked && selectedElementIds[frame.id] !== true) {
      return false;
    }
  }
  return true;
};

export const actionToggleElementLock = register({
  name: "toggleElementLock",
  label: (elements, appState, app) => {
    const selected = app.scene.getSelectedElements({
      selectedElementIds: appState.selectedElementIds,
      includeBoundTextElement: false,
    });

    return shouldLock(selected)
      ? "labels.elementLock.lock"
      : "labels.elementLock.unlock";
  },
  icon: (appState, elements) => {
    const selectedElements = getSelectedElements(elements, appState);
    return shouldLock(selectedElements) ? LockedIcon : UnlockedIcon;
  },
  trackEvent: { category: "element" },
  predicate: (elements, appState, _, app) =>
    canToggleElementLock(appState, app),
  perform: (elements, appState, _, app) => {
    if (!canToggleElementLock(appState, app)) {
      return false;
    }

    const elementsMap = app.scene.getNonDeletedElementsMap();
    const baseSelected = app.scene.getSelectedElements(appState);
    if (!baseSelected.length) {
      return false;
    }

    let hasSelectedFrame = false;
    for (let i = 0; i < baseSelected.length; i++) {
      if (isFrameLikeElement(baseSelected[i])) {
        hasSelectedFrame = true;
        break;
      }
    }

    // Only trigger a full-scene `includeElementsInFrames: true` selection scan
    // when at least one frame is actually selected; bound texts of non-frame
    // containers are already resolved in O(S) below via `getBoundTextElement`.
    const initialSelectedElements = hasSelectedFrame
      ? app.scene.getSelectedElements({
          selectedElementIds: appState.selectedElementIds,
          includeBoundTextElement: true,
          includeElementsInFrames: true,
        })
      : baseSelected;

    if (!initialSelectedElements.length) {
      return false;
    }

    const selectedElements = initialSelectedElements.slice();
    const selectedElementsMap = arrayToMap(selectedElements);
    // Include bound text of selected/framed containers & arrows (including
    // labels with `frameId: null`) in O(S).
    for (let i = 0; i < initialSelectedElements.length; i++) {
      const boundText = getBoundTextElement(
        initialSelectedElements[i],
        elementsMap,
      );
      if (boundText && !selectedElementsMap.has(boundText.id)) {
        selectedElements.push(boundText);
        selectedElementsMap.set(boundText.id, boundText);
      }
    }
    const selectedFrameIds = new Set(
      selectedElements
        .filter((el) => isFrameLikeElement(el))
        .map((el) => el.id),
    );
    const rootSelectedElements = selectedElements.filter((el) => {
      if (el.frameId && selectedFrameIds.has(el.frameId)) {
        return false;
      }
      if (isBoundToContainer(el) && selectedElementsMap.has(el.containerId)) {
        return false;
      }
      return true;
    });

    if (!rootSelectedElements.length) {
      return false;
    }

    const nextLockState = shouldLock(rootSelectedElements);
    const rootSelectedIds = new Set(rootSelectedElements.map((el) => el.id));
    const shouldReceiveLockGroup = (el: ExcalidrawElement) =>
      rootSelectedIds.has(el.id) ||
      (isBoundToContainer(el) && rootSelectedIds.has(el.containerId));

    const isAGroup =
      rootSelectedElements.length > 1 &&
      elementsAreInSameGroup(rootSelectedElements);
    const isASingleUnit = rootSelectedElements.length === 1 || isAGroup;
    const newGroupId = isASingleUnit ? null : randomId();

    let nextLockedMultiSelections = { ...appState.lockedMultiSelections };
    let remainingTrackedLockGroups: Set<string> | null = null;
    if (nextLockState) {
      if (newGroupId) {
        nextLockedMultiSelections = {
          ...nextLockedMultiSelections,
          [newGroupId]: true,
        };
      }
    } else {
      const trackedKeys = Object.keys(nextLockedMultiSelections);
      if (trackedKeys.length > 0) {
        remainingTrackedLockGroups = new Set(trackedKeys);
      }
    }

    const updateLockedTarget = (
      element: OrderedExcalidrawElement,
    ): OrderedExcalidrawElement => {
      let nextGroupIds = element.groupIds;

      // if locking together, add top-level lock units (and their bound text,
      // never children of locked frames) to the temporary group;
      // if unlocking, remove any temporary lock group
      if (nextLockState) {
        if (newGroupId && shouldReceiveLockGroup(element)) {
          nextGroupIds = [...nextGroupIds, newGroupId];
        }
      } else if (nextGroupIds.length > 0) {
        let hasLockGroup = false;
        for (let g = 0; g < nextGroupIds.length; g++) {
          const gid = nextGroupIds[g];
          if (
            hasOwn(appState.lockedMultiSelections, gid) &&
            appState.lockedMultiSelections[gid]
          ) {
            hasLockGroup = true;
            break;
          }
        }
        if (hasLockGroup) {
          nextGroupIds = nextGroupIds.filter(
            (groupId) =>
              !(
                hasOwn(appState.lockedMultiSelections, groupId) &&
                appState.lockedMultiSelections[groupId]
              ),
          );
        }
      }

      return newElementWith(element, {
        locked: nextLockState,
        // do not recreate the array unncessarily
        groupIds:
          nextGroupIds.length !== element.groupIds.length
            ? nextGroupIds
            : element.groupIds,
      });
    };

    const isLiveSceneElements =
      elements === app.scene.getElementsIncludingDeleted();
    const isLiveUniqueNoOrphanScene =
      isLiveSceneElements &&
      elements.length > 64 &&
      selectedElementsMap.size <= 64 &&
      app.scene.hasUniqueIdsWithoutOrphanBoundText();
    const isLiveNoDeletedScene =
      isLiveSceneElements &&
      elements.length === app.scene.getNonDeletedElements().length;

    let nextElements: OrderedExcalidrawElement[];
    let nextNonDeletedElements: readonly NonDeletedExcalidrawElement[] | null =
      null;
    let unlockedNonDeletedSelected: NonDeletedExcalidrawElement[] | null = null;

    if (
      isLiveUniqueNoOrphanScene &&
      (nextLockState ||
        (remainingTrackedLockGroups === null && isLiveNoDeletedScene))
    ) {
      // O(K) sparse lock/unlock on unique live scenes without orphan bound
      // texts: clone only the K targeted indices onto `elements.slice()` in
      // ascending z-order.
      nextElements = elements.slice();
      const targetIndices: number[] = [];
      for (let i = 0; i < selectedElements.length; i++) {
        const idx = app.scene.getElementIndex(selectedElements[i].id);
        if (idx !== -1) {
          targetIndices.push(idx);
        }
      }
      targetIndices.sort((a, b) => a - b);
      if (nextLockState) {
        for (let i = 0; i < targetIndices.length; i++) {
          const idx = targetIndices[i];
          nextElements[idx] = updateLockedTarget(nextElements[idx]);
        }
      } else {
        unlockedNonDeletedSelected = [];
        for (let i = 0; i < targetIndices.length; i++) {
          const idx = targetIndices[i];
          const nextEl = updateLockedTarget(nextElements[idx]);
          nextElements[idx] = nextEl;
          if (isNonDeletedElement(nextEl)) {
            unlockedNonDeletedSelected.push(nextEl);
          }
        }
        nextNonDeletedElements =
          nextElements as readonly NonDeletedExcalidrawElement[];
      }
    } else {
      nextElements = new Array<OrderedExcalidrawElement>(elements.length);
      const nonDeletedList: NonDeletedExcalidrawElement[] | null = nextLockState
        ? null
        : [];
      unlockedNonDeletedSelected = nextLockState ? null : [];

      for (let i = 0; i < elements.length; i++) {
        const element = elements[i];
        const isTarget =
          selectedElementsMap.has(element.id) ||
          (isNonDeletedElement(element) &&
            isBoundToContainer(element) &&
            selectedElementsMap.has(element.containerId));
        const nextEl = isTarget ? updateLockedTarget(element) : element;
        nextElements[i] = nextEl;

        if (nonDeletedList !== null && isNonDeletedElement(nextEl)) {
          nonDeletedList.push(nextEl);
          if (unlockedNonDeletedSelected !== null && isTarget) {
            unlockedNonDeletedSelected.push(nextEl);
          }
          if (
            remainingTrackedLockGroups !== null &&
            remainingTrackedLockGroups.size > 0 &&
            nextEl.groupIds.length > 0
          ) {
            for (let g = 0; g < nextEl.groupIds.length; g++) {
              remainingTrackedLockGroups.delete(nextEl.groupIds[g]);
            }
          }
        }
      }
      nextNonDeletedElements = nonDeletedList;
    }

    if (
      remainingTrackedLockGroups !== null &&
      remainingTrackedLockGroups.size > 0
    ) {
      for (const groupId of remainingTrackedLockGroups) {
        delete nextLockedMultiSelections[groupId];
      }
    }

    let canUseCompactUnlockMap = false;
    if (!nextLockState && unlockedNonDeletedSelected !== null) {
      canUseCompactUnlockMap = true;
      for (let i = 0; i < unlockedNonDeletedSelected.length; i++) {
        const el = unlockedNonDeletedSelected[i];
        if (
          el.groupIds.length > 0 ||
          el.type === "arrow" ||
          el.type === "line"
        ) {
          canUseCompactUnlockMap = false;
          break;
        }
      }
    }

    const nextSelectionState = nextLockState
      ? {
          selectedElementIds: {},
          selectedGroupIds: {},
          editingGroupId: appState.editingGroupId,
          selectedLinearElement: null,
        }
      : getSelectionStateForElements(
          unlockedNonDeletedSelected!,
          nextNonDeletedElements!,
          appState,
          undefined,
          canUseCompactUnlockMap
            ? arrayToMap(unlockedNonDeletedSelected!)
            : undefined,
        );

    const activeLockedId = nextLockState
      ? newGroupId
        ? newGroupId
        : isAGroup
        ? rootSelectedElements[0].groupIds.at(-1)!
        : rootSelectedElements[0].id
      : null;

    return {
      elements: nextElements,

      appState: {
        ...appState,
        ...nextSelectionState,
        lockedMultiSelections: nextLockedMultiSelections,
        activeLockedId,
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  keyTest: (event, appState, elements, app) => {
    return (
      event.key.toLocaleLowerCase() === KEYS.L &&
      event[KEYS.CTRL_OR_CMD] &&
      event.shiftKey &&
      canToggleElementLock(appState, app)
    );
  },
});

export const actionUnlockAllElements = register({
  name: "unlockAllElements",
  trackEvent: { category: "canvas" },
  viewMode: false,
  icon: UnlockedIcon,
  predicate: (elements, appState, _?, app?) => {
    if (appState.viewModeEnabled) {
      return false;
    }
    const selectedElements =
      app && elements === app.scene.getElementsIncludingDeleted()
        ? app.scene.getSelectedElements(appState)
        : getSelectedElements(elements, appState);
    if (selectedElements.length > 0) {
      return false;
    }
    for (let i = 0; i < elements.length; i++) {
      const el = elements[i];
      if (!el.isDeleted && el.locked) {
        return true;
      }
    }
    return false;
  },
  perform: (elements, appState, _?, app?) => {
    if (appState.viewModeEnabled) {
      return false;
    }

    let firstLockedIdx = -1;
    for (let i = 0; i < elements.length; i++) {
      const el = elements[i];
      if (!el.isDeleted && el.locked) {
        firstLockedIdx = i;
        break;
      }
    }
    if (firstLockedIdx === -1) {
      return false;
    }

    const lockedMultiSelections = appState.lockedMultiSelections;
    const hasLockedMultiSelections =
      Object.keys(lockedMultiSelections).length > 0;
    const isLiveNoDeletedScene =
      app != null &&
      elements === app.scene.getElementsIncludingDeleted() &&
      elements.length === app.scene.getNonDeletedElements().length &&
      (typeof app.scene.hasInPlaceIsDeleted !== "function" ||
        !app.scene.hasInPlaceIsDeleted());
    const nextElements = elements.slice();
    const nonDeletedList: NonDeletedExcalidrawElement[] | null =
      isLiveNoDeletedScene ? null : [];
    const unlockedNonDeletedElements: NonDeletedExcalidrawElement[] = [];

    if (nonDeletedList !== null) {
      for (let i = 0; i < firstLockedIdx; i++) {
        const element = elements[i];
        if (isNonDeletedElement(element)) {
          nonDeletedList.push(element);
        }
      }
    }

    for (let i = firstLockedIdx; i < elements.length; i++) {
      const element = elements[i];
      if (!element.isDeleted && element.locked) {
        let nextGroupIds = element.groupIds;
        if (hasLockedMultiSelections && nextGroupIds.length > 0) {
          let hasLockGroup = false;
          for (let g = 0; g < nextGroupIds.length; g++) {
            const gid = nextGroupIds[g];
            if (
              hasOwn(lockedMultiSelections, gid) &&
              lockedMultiSelections[gid]
            ) {
              hasLockGroup = true;
              break;
            }
          }
          if (hasLockGroup) {
            nextGroupIds = nextGroupIds.filter(
              (gid) =>
                !(
                  hasOwn(lockedMultiSelections, gid) &&
                  lockedMultiSelections[gid]
                ),
            );
          }
        }
        const unlocked = newElementWith(element, {
          locked: false,
          groupIds:
            // do not recreate the array unncessarily
            element.groupIds.length !== nextGroupIds.length
              ? nextGroupIds
              : element.groupIds,
        });
        nextElements[i] = unlocked;
        if (nonDeletedList !== null) {
          nonDeletedList.push(unlocked as NonDeletedExcalidrawElement);
        }
        unlockedNonDeletedElements.push(
          unlocked as NonDeletedExcalidrawElement,
        );
      } else if (nonDeletedList !== null && isNonDeletedElement(element)) {
        nonDeletedList.push(element);
      }
    }

    const nextNonDeletedElements: readonly NonDeletedExcalidrawElement[] =
      nonDeletedList ??
      (nextElements as readonly NonDeletedExcalidrawElement[]);

    let canUseCompactSelectionMap = true;
    for (let i = 0; i < unlockedNonDeletedElements.length; i++) {
      const el = unlockedNonDeletedElements[i];
      if (el.groupIds.length > 0 || el.type === "arrow" || el.type === "line") {
        canUseCompactSelectionMap = false;
        break;
      }
    }

    return {
      elements: nextElements,
      appState: {
        ...appState,
        ...getSelectionStateForElements(
          unlockedNonDeletedElements,
          nextNonDeletedElements,
          appState,
          undefined,
          canUseCompactSelectionMap
            ? arrayToMap(unlockedNonDeletedElements)
            : undefined,
        ),
        lockedMultiSelections: {},
        activeLockedId: null,
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  label: "labels.elementLock.unlockAll",
});
