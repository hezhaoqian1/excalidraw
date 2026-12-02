import {
  CaptureUpdateAction,
  getNonDeletedElements,
  isBoundToContainer,
} from "@excalidraw/element";

import { arrayToMap, KEYS } from "@excalidraw/common";

import type { ExcalidrawElement, GroupId } from "@excalidraw/element/types";

import { getSelectionStateForElements } from "../components/App.selection";

import { selectAllIcon } from "../components/icons";

import {
  getLockedBoundContainerIds,
  isElementOrBoundTextLocked,
} from "./actionDeleteSelected";
import { register } from "./register";

const isElementLockedForSelectAll = (
  element: ExcalidrawElement,
  elementsMap: ReadonlyMap<ExcalidrawElement["id"], ExcalidrawElement>,
  lockedBoundContainerIds: ReadonlySet<ExcalidrawElement["id"]>,
): boolean =>
  isElementOrBoundTextLocked(element, elementsMap) ||
  lockedBoundContainerIds.has(element.id);

export const actionSelectAll = register({
  name: "selectAll",
  label: "labels.selectAll",
  icon: selectAllIcon,
  trackEvent: { category: "canvas" },
  viewMode: false,
  perform: (elements, appState, _, app) => {
    if (appState.viewModeEnabled || appState.selectedLinearElement?.isEditing) {
      return false;
    }

    const nonDeletedElements = getNonDeletedElements(elements);
    const elementsMap =
      app?.scene.getElementsIncludingDeleted() === elements
        ? app.scene.getNonDeletedElementsMap()
        : arrayToMap(nonDeletedElements);
    const lockedBoundContainerIds = getLockedBoundContainerIds(elementsMap);

    const lockedGroupIds = new Set<GroupId>();
    for (const element of nonDeletedElements) {
      if (
        element.groupIds.length > 0 &&
        isElementLockedForSelectAll(
          element,
          elementsMap,
          lockedBoundContainerIds,
        )
      ) {
        for (const groupId of element.groupIds) {
          lockedGroupIds.add(groupId);
        }
      }
    }

    const hasLockedGroups = lockedGroupIds.size > 0;
    const selectableElements = nonDeletedElements.filter(
      (element) =>
        !isBoundToContainer(element) &&
        !isElementLockedForSelectAll(
          element,
          elementsMap,
          lockedBoundContainerIds,
        ) &&
        (!hasLockedGroups ||
          !element.groupIds.some((groupId) => lockedGroupIds.has(groupId))),
    );

    return {
      appState: {
        ...appState,
        ...getSelectionStateForElements(
          selectableElements,
          nonDeletedElements,
          {
            ...appState,
            editingGroupId: null,
          },
        ),
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  keyTest: (event) => event[KEYS.CTRL_OR_CMD] && event.key === KEYS.A,
});
