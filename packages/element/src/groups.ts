import type {
  AppState,
  InteractiveCanvasAppState,
} from "@excalidraw/excalidraw/types";

import { getBoundTextElement } from "./textElement";

import { isBoundToContainer } from "./typeChecks";

import type {
  GroupId,
  ExcalidrawElement,
  NonDeleted,
  ElementsMapOrArray,
  ElementsMap,
  NonDeletedExcalidrawElement,
  NonDeletedElementsMapOrArray,
} from "./types";

export const selectGroup = (
  groupId: GroupId,
  appState: InteractiveCanvasAppState,
  elements: readonly NonDeletedExcalidrawElement[],
  elementsByGroupId?: ReadonlyMap<
    GroupId,
    readonly NonDeletedExcalidrawElement[]
  > | null,
): Pick<
  InteractiveCanvasAppState,
  "selectedGroupIds" | "selectedElementIds" | "editingGroupId"
> => {
  const elementsInGroup: Record<string, true> = {};
  let count = 0;

  if (elementsByGroupId != null) {
    const bucket = elementsByGroupId.get(groupId);
    if (bucket) {
      for (let i = 0, len = bucket.length; i < len; i++) {
        const element = bucket[i];
        if (
          !element.isDeleted &&
          element.groupIds.includes(groupId) &&
          !Object.prototype.hasOwnProperty.call(elementsInGroup, element.id)
        ) {
          elementsInGroup[element.id] = true;
          count++;
        }
      }
    }
  } else {
    for (let i = 0, len = elements.length; i < len; i++) {
      const element = elements[i];
      const groupIds = element.groupIds;
      if (
        groupIds.length > 0 &&
        groupIds.includes(groupId) &&
        !Object.prototype.hasOwnProperty.call(elementsInGroup, element.id)
      ) {
        elementsInGroup[element.id] = true;
        count++;
      }
    }
  }

  if (count < 2) {
    if (
      appState.selectedGroupIds[groupId] ||
      appState.editingGroupId === groupId
    ) {
      return {
        selectedElementIds: appState.selectedElementIds,
        selectedGroupIds: { ...appState.selectedGroupIds, [groupId]: false },
        editingGroupId: null,
      };
    }
    return appState;
  }

  return {
    editingGroupId: appState.editingGroupId,
    selectedGroupIds: { ...appState.selectedGroupIds, [groupId]: true },
    selectedElementIds: {
      ...appState.selectedElementIds,
      ...elementsInGroup,
    },
  };
};

/**
 * If the element's group is selected, don't render an individual
 * selection border around it.
 */
export const isSelectedViaGroup = (
  appState: Pick<
    InteractiveCanvasAppState,
    "editingGroupId" | "selectedGroupIds"
  >,
  element: ExcalidrawElement,
) => getSelectedGroupForElement(appState, element) != null;

export const getSelectedGroupForElement = (
  appState: Pick<
    InteractiveCanvasAppState,
    "editingGroupId" | "selectedGroupIds"
  >,
  element: ExcalidrawElement,
) => {
  const groupIds = element.groupIds;
  const editingGroupId = appState.editingGroupId;
  const selectedGroupIds = appState.selectedGroupIds;
  for (let i = 0; i < groupIds.length; i++) {
    const groupId = groupIds[i];
    if (
      groupId !== editingGroupId &&
      Object.prototype.hasOwnProperty.call(selectedGroupIds, groupId) &&
      selectedGroupIds[groupId]
    ) {
      return groupId;
    }
  }
  return undefined;
};

export const getSelectedGroupIds = (
  appState: Pick<InteractiveCanvasAppState, "selectedGroupIds">,
): GroupId[] => {
  const selectedGroupIds = appState.selectedGroupIds;
  const result: GroupId[] = [];
  for (const groupId in selectedGroupIds) {
    if (
      Object.prototype.hasOwnProperty.call(selectedGroupIds, groupId) &&
      selectedGroupIds[groupId]
    ) {
      result.push(groupId);
    }
  }
  return result;
};

// given a list of elements, return the the actual group ids that should be selected
// or used to update the elements
export const selectGroupsFromGivenElements = (
  elements: readonly NonDeletedExcalidrawElement[],
  appState: InteractiveCanvasAppState,
) => {
  const selectedGroupIds: { [groupId: string]: boolean } = {};
  if (elements.length === 0) {
    return selectedGroupIds;
  }

  const editingGroupId = appState.editingGroupId;
  let activeEditingGroupId = editingGroupId;
  const firstElementIdByGroup = new Map<string, string>();
  const multiMemberGroups = new Set<string>();
  const candidateGroupIds: string[] = [];
  const seenCandidates = new Set<string>();

  for (let i = 0; i < elements.length; i++) {
    const element = elements[i];
    const groupIds = element.groupIds;
    const len = groupIds.length;
    if (len === 0) {
      continue;
    }

    for (let g = 0; g < len; g++) {
      const gid = groupIds[g];
      if (!multiMemberGroups.has(gid)) {
        const firstId = firstElementIdByGroup.get(gid);
        if (firstId === undefined) {
          firstElementIdByGroup.set(gid, element.id);
        } else if (firstId !== element.id) {
          multiMemberGroups.add(gid);
        }
      }
    }

    let candidateIdx = len - 1;
    if (editingGroupId) {
      const indexOfEditingGroup = groupIds.indexOf(editingGroupId);
      if (indexOfEditingGroup > -1) {
        candidateIdx = indexOfEditingGroup - 1;
      }
    }
    if (candidateIdx >= 0) {
      const groupId = groupIds[candidateIdx];
      if (!seenCandidates.has(groupId)) {
        seenCandidates.add(groupId);
        candidateGroupIds.push(groupId);
      }
    }
  }

  for (let i = 0; i < candidateGroupIds.length; i++) {
    const groupId = candidateGroupIds[i];
    if (multiMemberGroups.has(groupId)) {
      selectedGroupIds[groupId] = true;
    } else if (activeEditingGroupId === groupId) {
      selectedGroupIds[groupId] = false;
      activeEditingGroupId = null;
    }
  }

  return selectedGroupIds;
};

export const editGroupForSelectedElement = (
  appState: AppState,
  element: NonDeleted<ExcalidrawElement>,
): AppState => {
  return {
    ...appState,
    editingGroupId: element.groupIds.length ? element.groupIds[0] : null,
    selectedGroupIds: {},
    selectedElementIds: {
      [element.id]: true,
    },
  };
};

export const isElementInGroup = (
  element: ExcalidrawElement,
  groupId: string,
) => {
  const groupIds = element.groupIds;
  const len = groupIds.length;
  if (len === 0) {
    return false;
  }
  if (len === 1) {
    return groupIds[0] === groupId;
  }
  return groupIds.includes(groupId);
};

export const getElementsInGroup = <
  P extends NonDeletedExcalidrawElement | ExcalidrawElement,
>(
  elements: P extends NonDeletedExcalidrawElement
    ? NonDeletedElementsMapOrArray
    : ElementsMapOrArray,
  groupId: string,
): P[] => {
  const elementsInGroup: P[] = [];
  if (Array.isArray(elements)) {
    for (let i = 0; i < elements.length; i++) {
      const element = elements[i];
      if (isElementInGroup(element, groupId)) {
        elementsInGroup.push(element as P);
      }
    }
    return elementsInGroup;
  }
  for (const element of elements.values()) {
    if (isElementInGroup(element, groupId)) {
      elementsInGroup.push(element as P);
    }
  }
  return elementsInGroup;
};

export const getSelectedGroupIdForElement = (
  element: ExcalidrawElement,
  selectedGroupIds: { [groupId: string]: boolean },
) => element.groupIds.find((groupId) => selectedGroupIds[groupId]);

export const addToGroup = (
  prevGroupIds: ExcalidrawElement["groupIds"],
  newGroupId: GroupId,
  editingGroupId: AppState["editingGroupId"],
) => {
  // insert before the editingGroupId, or push to the end.
  const groupIds = [...prevGroupIds];
  const positionOfEditingGroupId = editingGroupId
    ? groupIds.indexOf(editingGroupId)
    : -1;
  const positionToInsert =
    positionOfEditingGroupId > -1 ? positionOfEditingGroupId : groupIds.length;
  groupIds.splice(positionToInsert, 0, newGroupId);
  return groupIds;
};

export const removeFromSelectedGroups = (
  groupIds: ExcalidrawElement["groupIds"],
  selectedGroupIds: { [groupId: string]: boolean },
) => groupIds.filter((groupId) => !selectedGroupIds[groupId]);

export const getMaximumGroups = <
  T extends NonDeletedExcalidrawElement | ExcalidrawElement,
>(
  elements: T[],
  elementsMap: ElementsMap,
): T[][] => {
  const groups = new Map<string, T[]>();
  for (let i = 0; i < elements.length; i++) {
    const element = elements[i];
    const groupIds = element.groupIds;
    const groupId =
      groupIds.length === 0 ? element.id : groupIds[groupIds.length - 1];

    // Include bound text if present when grouping
    const boundTextElement =
      element.boundElements && element.boundElements.length > 0
        ? getBoundTextElement(element, elementsMap)
        : null;

    const currentGroupMembers = groups.get(groupId);
    if (currentGroupMembers) {
      if (boundTextElement) {
        currentGroupMembers.push(boundTextElement as T);
      }
      currentGroupMembers.push(element);
    } else {
      groups.set(
        groupId,
        boundTextElement ? [boundTextElement as T, element] : [element],
      );
    }
  }

  return Array.from(groups.values());
};

export const getNonDeletedGroupIds = (elements: ElementsMap) => {
  const nonDeletedGroupIds = new Set<string>();

  for (const [, element] of elements) {
    // defensive check
    if (element.isDeleted) {
      continue;
    }

    // defensive fallback
    for (const groupId of element.groupIds ?? []) {
      nonDeletedGroupIds.add(groupId);
    }
  }

  return nonDeletedGroupIds;
};

const hasInternalDuplicateGroupId = (groupIds: readonly GroupId[]): boolean => {
  const len = groupIds.length;
  if (len <= 1) {
    return false;
  }
  if (len === 2) {
    return groupIds[0] === groupIds[1];
  }
  for (let i = 0; i < len - 1; i++) {
    const gid = groupIds[i];
    for (let j = i + 1; j < len; j++) {
      if (groupIds[j] === gid) {
        return true;
      }
    }
  }
  return false;
};

export const elementsAreInSameGroup = (
  elements: readonly ExcalidrawElement[],
) => {
  const len = elements.length;
  if (len === 0) {
    return true;
  }

  const firstGroupIds = elements[0].groupIds;
  const firstLen = firstGroupIds.length;

  // Fast path: every element has at most 1 groupId (zero internal duplicates
  // possible, zero allocations).
  if (firstLen === 0) {
    let allSimple = true;
    for (let i = 1; i < len; i++) {
      if (elements[i].groupIds.length > 1) {
        allSimple = false;
        break;
      }
    }
    if (allSimple) {
      return false;
    }
  } else if (firstLen === 1) {
    const targetGid = firstGroupIds[0];
    let allSimple = true;
    let allMatch = true;
    for (let i = 1; i < len; i++) {
      const gids = elements[i].groupIds;
      const gLen = gids.length;
      if (gLen > 1) {
        allSimple = false;
        break;
      }
      if (gLen === 0 || gids[0] !== targetGid) {
        allMatch = false;
      }
    }
    if (allSimple) {
      return allMatch;
    }
  }

  // Zero-allocation intersection for valid elements (distinct groupIds per
  // element). Only falls back to Map counting if a corrupted element repeats
  // the same groupId within its own `groupIds` array.
  let hasAnyEmpty = firstLen === 0;
  let hasInternalDuplicate = hasInternalDuplicateGroupId(firstGroupIds);
  if (!hasInternalDuplicate) {
    for (let i = 1; i < len; i++) {
      const gids = elements[i].groupIds;
      if (gids.length === 0) {
        hasAnyEmpty = true;
      } else if (gids.length > 1 && hasInternalDuplicateGroupId(gids)) {
        hasInternalDuplicate = true;
        break;
      }
    }
  }

  if (!hasInternalDuplicate) {
    if (hasAnyEmpty) {
      return false;
    }
    for (let c = 0; c < firstLen; c++) {
      const candidate = firstGroupIds[c];
      let sharedByAll = true;
      for (let i = 1; i < len; i++) {
        if (!elements[i].groupIds.includes(candidate)) {
          sharedByAll = false;
          break;
        }
      }
      if (sharedByAll) {
        return true;
      }
    }
    return false;
  }

  const groupCount = new Map<string, number>();
  let maxGroup = 0;
  for (let i = 0; i < len; i++) {
    const gids = elements[i].groupIds;
    for (let j = 0, gLen = gids.length; j < gLen; j++) {
      const group = gids[j];
      const next = (groupCount.get(group) ?? 0) + 1;
      groupCount.set(group, next);
      if (next > maxGroup) {
        maxGroup = next;
      }
    }
  }

  return maxGroup === len;
};

export const isInGroup = (element: ExcalidrawElement) => {
  return element.groupIds.length > 0;
};

export const getNewGroupIdsForDuplication = (
  groupIds: ExcalidrawElement["groupIds"],
  editingGroupId: AppState["editingGroupId"],
  mapper: (groupId: GroupId) => GroupId,
) => {
  const copy = [...groupIds];
  const positionOfEditingGroupId = editingGroupId
    ? groupIds.indexOf(editingGroupId)
    : -1;
  const endIndex =
    positionOfEditingGroupId > -1 ? positionOfEditingGroupId : groupIds.length;
  for (let index = 0; index < endIndex; index++) {
    copy[index] = mapper(copy[index]);
  }

  return copy;
};

// given a list of selected elements, return the element grouped by their immediate group selected state
// in the case if only one group is selected and all elements selected are within the group, it will respect group hierarchy in accordance to their nested grouping order
export const getSelectedElementsByGroup = (
  selectedElements: NonDeletedExcalidrawElement[],
  elementsMap: ElementsMap,
  appState: Readonly<Pick<AppState, "selectedGroupIds" | "editingGroupId">>,
): NonDeletedExcalidrawElement[][] => {
  const result: NonDeletedExcalidrawElement[][] = [];
  let groupBuckets: Map<GroupId, NonDeletedExcalidrawElement[]> | null = null;
  let soloBuckets: Map<string, NonDeletedExcalidrawElement[]> | null = null;
  const selectedGroupIds = getSelectedGroupIds(appState);
  const hasAnySelectedGroup = selectedGroupIds.length > 0;
  const isSingleSelectedGroupCase =
    selectedGroupIds.length === 1 &&
    selectedElements.every((element) => isSelectedViaGroup(appState, element));
  const selectedGroupFlags = appState.selectedGroupIds;

  for (let i = 0; i < selectedElements.length; i++) {
    const element = selectedElements[i];
    // skip dependent boundTextElements, they are appended after their container
    if (isBoundToContainer(element)) {
      continue;
    }

    let bucketGroupId: GroupId | null = null;
    if (hasAnySelectedGroup) {
      const groupIds = element.groupIds;
      let selectedGroupIndex = -1;
      for (let g = 0; g < groupIds.length; g++) {
        if (
          Object.prototype.hasOwnProperty.call(
            selectedGroupFlags,
            groupIds[g],
          ) &&
          selectedGroupFlags[groupIds[g]]
        ) {
          selectedGroupIndex = g;
          break;
        }
      }

      if (selectedGroupIndex !== -1) {
        // if only one group is selected, grouping is based on inner hierarchy
        const keyIndex = isSingleSelectedGroupCase
          ? selectedGroupIndex - 1
          : selectedGroupIndex;

        // edge case: single selected group where element is non member of inner group
        if (keyIndex >= 0) {
          bucketGroupId = groupIds[keyIndex];
        }
      }
    }

    const boundTextElement =
      element.boundElements && element.boundElements.length > 0
        ? getBoundTextElement(element, elementsMap)
        : null;

    // preserve boundtext after container ordering, using separate raw-key Maps
    // to avoid `${id}_element` / `${gid}_group` string allocations while
    // keeping identical insertion order, duplicate-ID merging, and namespace
    // separation when an element.id matches a GroupId.
    if (bucketGroupId !== null) {
      if (groupBuckets === null) {
        groupBuckets = new Map();
      }
      let currentBucketMembers = groupBuckets.get(bucketGroupId);
      if (!currentBucketMembers) {
        currentBucketMembers = boundTextElement
          ? [element, boundTextElement]
          : [element];
        groupBuckets.set(bucketGroupId, currentBucketMembers);
        result.push(currentBucketMembers);
      } else {
        currentBucketMembers.push(element);
        if (boundTextElement) {
          currentBucketMembers.push(boundTextElement);
        }
      }
    } else {
      if (soloBuckets === null) {
        soloBuckets = new Map();
      }
      let currentBucketMembers = soloBuckets.get(element.id);
      if (!currentBucketMembers) {
        currentBucketMembers = boundTextElement
          ? [element, boundTextElement]
          : [element];
        soloBuckets.set(element.id, currentBucketMembers);
        result.push(currentBucketMembers);
      } else {
        currentBucketMembers.push(element);
        if (boundTextElement) {
          currentBucketMembers.push(boundTextElement);
        }
      }
    }
  }
  return result;
};
