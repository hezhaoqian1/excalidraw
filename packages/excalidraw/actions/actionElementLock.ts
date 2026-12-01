import { KEYS, arrayToMap, randomId } from "@excalidraw/common";

import {
  elementsAreInSameGroup,
  getBoundTextElement,
  getNonDeletedElements,
  isBoundToContainer,
  isFrameLikeElement,
  newElementWith,
} from "@excalidraw/element";

import { CaptureUpdateAction } from "@excalidraw/element";

import type { ExcalidrawElement } from "@excalidraw/element/types";

import { getSelectionStateForElements } from "../components/App.selection";
import { LockedIcon, UnlockedIcon } from "../components/icons";

import { getSelectedElements } from "../scene";

import { register } from "./register";

import type { AppClassProperties, AppState } from "../types";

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
  const selectedIds = new Set(selectedElements.map((el) => el.id));
  return !selectedElements.some((element) => {
    if (!element.locked || !element.frameId) {
      return false;
    }
    const frame = elementsMap.get(element.frameId);
    return !!frame?.locked && !selectedIds.has(frame.id);
  });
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

    const initialSelectedElements = app.scene.getSelectedElements({
      selectedElementIds: appState.selectedElementIds,
      includeBoundTextElement: true,
      includeElementsInFrames: true,
    });

    if (!initialSelectedElements.length) {
      return false;
    }

    const elementsMap = app.scene.getNonDeletedElementsMap();
    const selectedElements = initialSelectedElements.slice();
    const selectedElementsMap = arrayToMap(selectedElements);
    // Include bound text of framed containers/arrows whose label has `frameId: null`
    for (const el of initialSelectedElements) {
      const boundText = getBoundTextElement(el, elementsMap);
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

    const nextElements = elements.map((element) => {
      if (!selectedElementsMap.has(element.id)) {
        return element;
      }

      let nextGroupIds = element.groupIds;

      // if locking together, add top-level lock units (and their bound text,
      // never children of locked frames) to the temporary group;
      // if unlocking, remove any temporary lock group
      if (nextLockState) {
        if (newGroupId && shouldReceiveLockGroup(element)) {
          nextGroupIds = [...nextGroupIds, newGroupId];
        }
      } else {
        nextGroupIds = nextGroupIds.filter(
          (groupId) => !appState.lockedMultiSelections[groupId],
        );
      }

      return newElementWith(element, {
        locked: nextLockState,
        // do not recreate the array unncessarily
        groupIds:
          nextGroupIds.length !== element.groupIds.length
            ? nextGroupIds
            : element.groupIds,
      });
    });

    let nextLockedMultiSelections = { ...appState.lockedMultiSelections };
    if (nextLockState) {
      if (newGroupId) {
        nextLockedMultiSelections = {
          ...nextLockedMultiSelections,
          [newGroupId]: true,
        };
      }
    } else {
      const remainingGroupIds = new Set<string>();
      for (const el of nextElements) {
        if (!el.isDeleted) {
          for (const groupId of el.groupIds) {
            remainingGroupIds.add(groupId);
          }
        }
      }
      for (const groupId of Object.keys(nextLockedMultiSelections)) {
        if (!remainingGroupIds.has(groupId)) {
          delete nextLockedMultiSelections[groupId];
        }
      }
    }

    const nextNonDeletedElements = getNonDeletedElements(nextElements);
    const nextElementsMap = arrayToMap(nextElements);
    const unlockedSelectedElements = selectedElements.map(
      (el) => nextElementsMap.get(el.id) || el,
    );
    const nextSelectionState = nextLockState
      ? {
          selectedElementIds: {},
          selectedGroupIds: {},
          editingGroupId: appState.editingGroupId,
          selectedLinearElement: null,
        }
      : getSelectionStateForElements(
          getNonDeletedElements(unlockedSelectedElements),
          nextNonDeletedElements,
          appState,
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
  predicate: (elements, appState) => {
    if (appState.viewModeEnabled) {
      return false;
    }
    const selectedElements = getSelectedElements(elements, appState);
    return (
      selectedElements.length === 0 &&
      elements.some((element) => !element.isDeleted && element.locked)
    );
  },
  perform: (elements, appState) => {
    if (appState.viewModeEnabled) {
      return false;
    }
    const lockedElements = elements.filter((el) => !el.isDeleted && el.locked);
    if (lockedElements.length === 0) {
      return false;
    }

    const nextElements = elements.map((element) => {
      if (!element.isDeleted && element.locked) {
        // remove the temporary groupId if it exists
        const nextGroupIds = element.groupIds.filter(
          (gid) => !appState.lockedMultiSelections[gid],
        );

        return newElementWith(element, {
          locked: false,
          groupIds:
            // do not recreate the array unncessarily
            element.groupIds.length !== nextGroupIds.length
              ? nextGroupIds
              : element.groupIds,
        });
      }
      return element;
    });

    const nextElementsMap = arrayToMap(nextElements);
    const nextNonDeletedElements = getNonDeletedElements(nextElements);

    const unlockedElements = lockedElements.map(
      (el) => nextElementsMap.get(el.id) || el,
    );
    const unlockedNonDeletedElements = getNonDeletedElements(unlockedElements);

    return {
      elements: nextElements,
      appState: {
        ...appState,
        ...getSelectionStateForElements(
          unlockedNonDeletedElements,
          nextNonDeletedElements,
          appState,
        ),
        lockedMultiSelections: {},
        activeLockedId: null,
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  label: "labels.elementLock.unlockAll",
});
