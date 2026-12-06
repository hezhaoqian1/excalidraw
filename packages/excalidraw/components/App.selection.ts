import {
  arrayToMap,
  DEFAULT_COLLISION_THRESHOLD,
  DEFAULT_TRANSFORM_HANDLE_SPACING,
  isReadonlyArray,
} from "@excalidraw/common";
import {
  getCommonBounds,
  getSelectedElements,
  getSelectedGroupForElement,
  isBoundToContainer,
  isEmbeddableElement,
  isFrameLikeElement,
  isLinearElement,
  isNonDeletedElement,
  LinearElementEditor,
  makeNextSelectedElementIds,
} from "@excalidraw/element";

import type {
  ElementsMap,
  ExcalidrawElement,
  ExcalidrawFrameLikeElement,
  ExcalidrawLinearElement,
  GroupId,
  NonDeleted,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";

import type { Mutable } from "@excalidraw/common/utility-types";
import type { CaptureUpdateActionType, Scene } from "@excalidraw/element";

import type {
  AppClassProperties,
  AppState,
  InteractiveCanvasAppState,
} from "../types";
import type App from "./App";

const getSelectedElementsFromMap = (
  elementsMap: ElementsMap,
  selectedElementIds: Readonly<Record<string, boolean>>,
): NonDeletedExcalidrawElement[] => {
  const result: NonDeletedExcalidrawElement[] = [];
  for (const id in selectedElementIds) {
    if (
      Object.prototype.hasOwnProperty.call(selectedElementIds, id) &&
      selectedElementIds[id]
    ) {
      const element = elementsMap.get(id);
      if (element && isNonDeletedElement(element)) {
        result.push(element);
      }
    }
  }
  return result;
};

type SelectGroupsReturnType = Pick<
  InteractiveCanvasAppState,
  "selectedGroupIds" | "editingGroupId" | "selectedElementIds"
>;

type SelectGroupsInternalResult = {
  selection: Mutable<SelectGroupsReturnType>;
  /**
   * When defined, already matches the exact live selected elements in
   * `selection.selectedElementIds` so callers (e.g. `withLinearElementEditor`)
   * can skip a second full-scene scan.
   */
  resolvedSelectedElements?: readonly NonDeletedExcalidrawElement[];
};

const selectGroupsImpl = (function () {
  let lastSelectedElements: readonly NonDeletedExcalidrawElement[] | null =
    null;
  let lastElements: readonly NonDeletedExcalidrawElement[] | null = null;
  let lastReturnValue: SelectGroupsReturnType | null = null;

  const _selectGroups = (
    selectedElements: readonly NonDeletedExcalidrawElement[],
    elements: readonly NonDeletedExcalidrawElement[],
    appState: Pick<AppState, "selectedElementIds" | "editingGroupId">,
    prevAppState: InteractiveCanvasAppState,
    elementsByGroupId?:
      | ReadonlyMap<GroupId, readonly NonDeletedExcalidrawElement[]>
      | (() => ReadonlyMap<
          GroupId,
          readonly NonDeletedExcalidrawElement[]
        > | null)
      | null,
  ): SelectGroupsInternalResult => {
    if (
      lastReturnValue !== null &&
      elements === lastElements &&
      selectedElements === lastSelectedElements &&
      appState.editingGroupId === lastReturnValue.editingGroupId
    ) {
      return {
        selection: lastReturnValue,
      };
    }

    const selectedGroupIds: Record<GroupId, boolean> = {};
    let hasSelectedGroup = false;
    // Gather all the groups within selected elements
    for (let i = 0; i < selectedElements.length; i++) {
      const selectedElement = selectedElements[i];
      const groupIds = selectedElement.groupIds;
      if (groupIds.length === 0) {
        continue;
      }
      let targetIdx = groupIds.length - 1;
      if (appState.editingGroupId) {
        // handle the case where a group is nested within a group
        const indexOfEditingGroup = groupIds.indexOf(appState.editingGroupId);
        if (indexOfEditingGroup > -1) {
          targetIdx = indexOfEditingGroup - 1;
        }
      }
      if (targetIdx >= 0) {
        selectedGroupIds[groupIds[targetIdx]] = true;
        hasSelectedGroup = true;
      }
    }

    let nextSelectedElementIds: Record<string, true>;
    if (!hasSelectedGroup) {
      // Fast path: when no selected element belongs to any selectable group,
      // skip scanning all scene elements and cloning selectedElementIds.
      nextSelectedElementIds = makeNextSelectedElementIds(
        appState.selectedElementIds,
        prevAppState,
      );
    } else {
      // Gather all the elements within selected groups
      const groupElementsCount = new Map<GroupId, number>();
      const selectedElementIdsInGroups: Record<string, true> = {};
      const resolvedElementsByGroupId =
        typeof elementsByGroupId === "function"
          ? elementsByGroupId()
          : elementsByGroupId;
      if (resolvedElementsByGroupId != null) {
        const visitedElements = new Set<NonDeletedExcalidrawElement>();
        for (const gid in selectedGroupIds) {
          if (
            !Object.prototype.hasOwnProperty.call(selectedGroupIds, gid) ||
            selectedGroupIds[gid] !== true
          ) {
            continue;
          }
          const bucket = resolvedElementsByGroupId.get(gid as GroupId);
          if (!bucket) {
            continue;
          }
          for (let i = 0; i < bucket.length; i++) {
            const element = bucket[i];
            if (element.isDeleted || visitedElements.has(element)) {
              continue;
            }
            visitedElements.add(element);
            const gids = element.groupIds;
            let matchedGroupId: GroupId | null = null;
            for (let j = 0; j < gids.length; j++) {
              const candidateGid = gids[j];
              if (selectedGroupIds[candidateGid] === true) {
                matchedGroupId = candidateGid;
                break;
              }
            }
            if (matchedGroupId !== null) {
              selectedElementIdsInGroups[element.id] = true;
              groupElementsCount.set(
                matchedGroupId,
                (groupElementsCount.get(matchedGroupId) ?? 0) + 1,
              );
            }
          }
        }
      } else {
        for (let i = 0; i < elements.length; i++) {
          const element = elements[i];
          if (element.isDeleted) {
            continue;
          }
          const gids = element.groupIds;
          if (gids.length === 0) {
            continue;
          }
          let matchedGroupId: GroupId | null = null;
          for (let j = 0; j < gids.length; j++) {
            const gid = gids[j];
            if (selectedGroupIds[gid] === true) {
              matchedGroupId = gid;
              break;
            }
          }
          if (matchedGroupId !== null) {
            selectedElementIdsInGroups[element.id] = true;
            groupElementsCount.set(
              matchedGroupId,
              (groupElementsCount.get(matchedGroupId) ?? 0) + 1,
            );
          }
        }
      }

      for (const [groupId, count] of groupElementsCount) {
        // If there is one element in the group, and the group is selected or it's being edited, it's not a group
        if (count < 2 && selectedGroupIds[groupId]) {
          selectedGroupIds[groupId] = false;
        }
      }

      nextSelectedElementIds = makeNextSelectedElementIds(
        {
          ...appState.selectedElementIds,
          ...selectedElementIdsInGroups,
        },
        prevAppState,
      );
    }

    lastElements = elements;
    lastSelectedElements = selectedElements;

    lastReturnValue = {
      editingGroupId: appState.editingGroupId,
      selectedGroupIds,
      selectedElementIds: nextSelectedElementIds,
    };

    return {
      selection: lastReturnValue,
      resolvedSelectedElements: hasSelectedGroup ? undefined : selectedElements,
    };
  };

  const run = (
    appState: Pick<AppState, "selectedElementIds" | "editingGroupId">,
    elements: readonly NonDeletedExcalidrawElement[],
    prevAppState: InteractiveCanvasAppState,
    app: AppClassProperties | null,
    elementsMap?: ElementsMap,
    scene?: Scene,
  ): SelectGroupsInternalResult => {
    const selectedElements = app
      ? elements === app.scene.getNonDeletedElements()
        ? app.scene.getSelectedElements({
            selectedElementIds: appState.selectedElementIds,
          })
        : app.scene.getSelectedElements({
            selectedElementIds: appState.selectedElementIds,
            // supplying elements explicitly in case we're passed non-state elements
            elements,
          })
      : elementsMap
      ? getSelectedElementsFromMap(elementsMap, appState.selectedElementIds)
      : getSelectedElements(elements, appState);

    if (!selectedElements.length) {
      return {
        selection: {
          selectedGroupIds: {},
          editingGroupId: null,
          selectedElementIds: makeNextSelectedElementIds(
            appState.selectedElementIds,
            prevAppState,
          ),
        },
        resolvedSelectedElements: selectedElements,
      };
    }

    const resolvedScene = scene ?? app?.scene ?? null;
    const getElementsByGroupId =
      resolvedScene &&
      elements === resolvedScene.getNonDeletedElements() &&
      typeof resolvedScene.getNonDeletedElementsByGroupId === "function"
        ? () => resolvedScene.getNonDeletedElementsByGroupId()
        : null;

    return _selectGroups(
      selectedElements,
      elements,
      appState,
      prevAppState,
      getElementsByGroupId,
    );
  };

  const clearCache = () => {
    lastElements = null;
    lastSelectedElements = null;
    lastReturnValue = null;
  };

  return { run, clearCache };
})();

/**
 * When you select an element, you often want to actually select the whole group it's in, unless
 * you're currently editing that group.
 */
export const selectGroupsForSelectedElements = Object.assign(
  (
    appState: Pick<AppState, "selectedElementIds" | "editingGroupId">,
    elements: readonly NonDeletedExcalidrawElement[],
    prevAppState: InteractiveCanvasAppState,
    /**
     * supply null in cases where you don't have access to App instance and
     * you don't care about optimizing selectElements retrieval
     */
    app: AppClassProperties | null,
    elementsMap?: ElementsMap,
  ): Mutable<SelectGroupsReturnType> =>
    selectGroupsImpl.run(appState, elements, prevAppState, app, elementsMap)
      .selection,
  {
    clearCache: selectGroupsImpl.clearCache,
  },
);

const EMPTY_ELEMENTS_MAP: ElementsMap = new Map();

const createLinearElementEditor = (
  linear: NonDeleted<ExcalidrawLinearElement>,
  allElements: readonly NonDeletedExcalidrawElement[],
  appState: Pick<AppState, "selectedLinearElement">,
  elementsMap?: ElementsMap,
) => {
  // keep the current one, e.g. not to reset its `hoverPointIndex`
  if (appState.selectedLinearElement?.elementId === linear.id) {
    return appState.selectedLinearElement;
  }
  // `new LinearElementEditor(linear, elementsMap)` only reads `elementsMap`
  // when `!pointsEqual(linear.points[0], [0, 0])` (unnormalized error recovery).
  // Skip building a 10k-entry Map for normal normalized linear elements.
  const firstPoint = linear.points[0];
  const isAlreadyOriginNormalized =
    firstPoint !== undefined && firstPoint[0] === 0 && firstPoint[1] === 0;
  return new LinearElementEditor(
    linear,
    isAlreadyOriginNormalized
      ? EMPTY_ELEMENTS_MAP
      : elementsMap ?? arrayToMap(allElements),
  );
};

const isElementBoundToLinear = (
  linear: ExcalidrawLinearElement,
  id: string,
): boolean => {
  const bound = linear.boundElements;
  if (!bound) {
    return false;
  }
  for (let i = 0; i < bound.length; i++) {
    if (bound[i].id === id) {
      return true;
    }
  }
  return false;
};

/**
 * The line editor of a lone selected line or arrow (with its labels) —
 * the current one if it's already that element's.
 */
const getLinearElementEditor = (
  targetElements: readonly NonDeletedExcalidrawElement[],
  allElements: readonly NonDeletedExcalidrawElement[],
  appState: Pick<AppState, "selectedLinearElement">,
  elementsMap?: ElementsMap,
) => {
  let linear: NonDeleted<ExcalidrawLinearElement> | null = null;
  for (let i = 0; i < targetElements.length; i++) {
    const el = targetElements[i];
    if (isLinearElement(el)) {
      if (linear !== null) {
        return null;
      }
      linear = el;
    }
  }
  if (linear === null) {
    return null;
  }
  for (let i = 0; i < targetElements.length; i++) {
    const el = targetElements[i];
    if (el.id !== linear.id && !isElementBoundToLinear(linear, el.id)) {
      return null;
    }
  }
  return createLinearElementEditor(linear, allElements, appState, elementsMap);
};

const getLinearElementEditorFromMap = (
  selectedElementIds: Readonly<Record<string, boolean>>,
  elementsMap: ElementsMap,
  allElements: readonly NonDeletedExcalidrawElement[],
  appState: Pick<AppState, "selectedLinearElement">,
) => {
  let linear: NonDeleted<ExcalidrawLinearElement> | null = null;
  let nonLinearIds: string[] | null = null;
  for (const id in selectedElementIds) {
    if (
      !Object.prototype.hasOwnProperty.call(selectedElementIds, id) ||
      !selectedElementIds[id]
    ) {
      continue;
    }
    const el = elementsMap.get(id);
    if (!el || !isNonDeletedElement(el)) {
      continue;
    }
    if (isLinearElement(el)) {
      if (linear !== null) {
        return null;
      }
      linear = el;
    } else if (linear !== null) {
      if (!isElementBoundToLinear(linear, el.id)) {
        return null;
      }
    } else if (nonLinearIds === null) {
      nonLinearIds = [el.id];
    } else {
      nonLinearIds.push(el.id);
    }
  }
  if (linear === null) {
    return null;
  }
  if (nonLinearIds !== null) {
    for (let i = 0; i < nonLinearIds.length; i++) {
      if (!isElementBoundToLinear(linear, nonLinearIds[i])) {
        return null;
      }
    }
  }
  return createLinearElementEditor(linear, allElements, appState, elementsMap);
};

const getSoleSelectedId = (
  selectedElementIds: Readonly<Record<string, boolean>>,
): string | null => {
  let soleId: string | null = null;
  for (const id in selectedElementIds) {
    if (
      Object.prototype.hasOwnProperty.call(selectedElementIds, id) &&
      selectedElementIds[id]
    ) {
      if (soleId !== null) {
        return null;
      }
      soleId = id;
    }
  }
  return soleId;
};

const hasAnySelectedId = (
  selectedElementIds: Readonly<Record<string, boolean>>,
): boolean => {
  for (const id in selectedElementIds) {
    if (
      Object.prototype.hasOwnProperty.call(selectedElementIds, id) &&
      selectedElementIds[id]
    ) {
      return true;
    }
  }
  return false;
};

/**
 * The selection state with the line editor of what it selects: of a lone
 * selected line or arrow, once groups are expanded.
 */
const withLinearElementEditor = <
  T extends Pick<AppState, "selectedElementIds">,
>(
  selectionState: T,
  allElements: readonly NonDeletedExcalidrawElement[],
  appState: Pick<AppState, "selectedLinearElement">,
  elementsMap?: ElementsMap,
  resolvedSelectedElements?: readonly NonDeletedExcalidrawElement[],
) => {
  if (!hasAnySelectedId(selectionState.selectedElementIds)) {
    return {
      ...selectionState,
      selectedLinearElement: null,
    };
  }
  return {
    ...selectionState,
    selectedLinearElement:
      resolvedSelectedElements !== undefined
        ? getLinearElementEditor(
            resolvedSelectedElements,
            allElements,
            appState,
            elementsMap,
          )
        : elementsMap !== undefined
        ? getLinearElementEditorFromMap(
            selectionState.selectedElementIds,
            elementsMap,
            allElements,
            appState,
          )
        : getLinearElementEditor(
            getSelectedElements(allElements, selectionState),
            allElements,
            appState,
          ),
  };
};

/**
 * The frames that selecting the elements selects through their groups (those
 * selected along with them, within the edited group) — of the elements
 * neither frames nor in frames.
 */
const getFramesSelectedViaGroups = (
  elements: readonly ExcalidrawElement[],
  allElements: readonly NonDeletedExcalidrawElement[],
  editingGroupId: AppState["editingGroupId"],
  framesLikes?: readonly NonDeleted<ExcalidrawFrameLikeElement>[],
) => {
  const groupIds = new Set<GroupId>();
  for (const element of elements) {
    if (isFrameLikeElement(element) || element.frameId) {
      continue;
    }
    const editingGroupIndex = editingGroupId
      ? element.groupIds.indexOf(editingGroupId)
      : -1;
    const elementGroupIds =
      editingGroupIndex > -1
        ? element.groupIds.slice(0, editingGroupIndex)
        : element.groupIds;
    if (elementGroupIds.length) {
      groupIds.add(elementGroupIds[elementGroupIds.length - 1]);
    }
  }

  const frameIds = new Set<ExcalidrawElement["id"]>();
  if (groupIds.size) {
    if (framesLikes !== undefined) {
      for (let i = 0; i < framesLikes.length; i++) {
        const frame = framesLikes[i];
        if (frame.isDeleted || frame.groupIds.length === 0) {
          continue;
        }
        const gids = frame.groupIds;
        for (let g = 0; g < gids.length; g++) {
          if (groupIds.has(gids[g])) {
            frameIds.add(frame.id);
            break;
          }
        }
      }
    } else {
      for (const element of allElements) {
        if (
          isFrameLikeElement(element) &&
          element.groupIds.some((groupId) => groupIds.has(groupId))
        ) {
          frameIds.add(element.id);
        }
      }
    }
  }
  return frameIds;
};

/**
 * The selection of the given elements alone, with their groups (within the
 * edited group): a frame wins over its children, bound text is left to its
 * container, and a lone line or arrow gets its line editor.
 *
 * @param allElements the (non-deleted) elements the selection is in
 * @param deep select the elements themselves rather than their groups,
 *   editing their innermost group if they share it (and no group otherwise)
 *   — as Ctrl+click does
 */
export const getSelectionStateForElements = (
  targetElements: readonly NonDeletedExcalidrawElement[],
  allElements: readonly NonDeletedExcalidrawElement[],
  appState: AppState,
  deep = false,
  elementsMap?: ElementsMap,
  scene?: Scene,
) => {
  const elements = targetElements.filter(
    (element) => !isBoundToContainer(element),
  );

  let editingGroupId = appState.editingGroupId;
  if (deep) {
    const innermostGroupIds = new Set(
      elements.map((element) => element.groupIds[0] ?? null),
    );
    editingGroupId =
      innermostGroupIds.size === 1 ? [...innermostGroupIds][0] : null;
  }

  const framesLikes =
    scene && allElements === scene.getNonDeletedElements()
      ? scene.getNonDeletedFramesLikes()
      : undefined;

  // frames win over their children: frames selected, or selected through
  // the groups (not when deep, selecting no groups)
  const selectedFrameIds = deep
    ? new Set<ExcalidrawElement["id"]>()
    : getFramesSelectedViaGroups(
        elements,
        allElements,
        editingGroupId,
        framesLikes,
      );
  for (const element of elements) {
    if (isFrameLikeElement(element)) {
      selectedFrameIds.add(element.id);
    }
  }
  const selectedElementIds: Record<ExcalidrawElement["id"], true> = {};
  for (const element of elements) {
    if (!element.frameId || !selectedFrameIds.has(element.frameId)) {
      selectedElementIds[element.id] = true;
    }
  }

  if (deep) {
    return withLinearElementEditor(
      {
        selectedElementIds: makeNextSelectedElementIds(
          selectedElementIds,
          appState,
        ),
        selectedGroupIds: {},
        editingGroupId,
      },
      allElements,
      appState,
      elementsMap,
    );
  }

  const { selection, resolvedSelectedElements } = selectGroupsImpl.run(
    { editingGroupId, selectedElementIds },
    allElements,
    appState,
    null,
    elementsMap,
    scene,
  );
  return withLinearElementEditor(
    selection,
    allElements,
    appState,
    elementsMap,
    resolvedSelectedElements,
  );
};

/**
 * The selection with the given elements added, with their groups (within the
 * edited group) — and the line editor of a lone selected line or arrow.
 *
 * A frame and its children aren't selected at the same time: an added frame
 * deselects its children, an added child of a selected (or added) frame is
 * left out, and adding elements grouped with frames deselects those frames'
 * children (and leaves the added ones out). In the element link selector, the
 * added elements replace the selection (unless one's group is selected).
 *
 * @param allElements the (non-deleted) elements the selection is in
 */
export const getSelectionStateAddingElements = (
  targetElements: readonly NonDeletedExcalidrawElement[],
  allElements: readonly NonDeletedExcalidrawElement[],
  appState: AppState,
  elementsMap?: ElementsMap,
  scene?: Scene,
) => {
  const elements = targetElements.filter(
    (element) => !isBoundToContainer(element),
  );

  let nextSelectedElementIds: Record<ExcalidrawElement["id"], true> = {
    ...appState.selectedElementIds,
  };
  for (const element of elements) {
    nextSelectedElementIds[element.id] = true;
  }

  // frames win over their children: the added frames, and the frames selected
  // through the groups of the added elements
  const addedFrameIds = new Set<ExcalidrawElement["id"]>();
  for (const element of elements) {
    if (isFrameLikeElement(element)) {
      addedFrameIds.add(element.id);
    }
  }
  const framesLikes =
    scene && allElements === scene.getNonDeletedElements()
      ? scene.getNonDeletedFramesLikes()
      : undefined;
  const framesInAddedGroups = getFramesSelectedViaGroups(
    elements,
    allElements,
    appState.editingGroupId,
    framesLikes,
  );
  for (const element of elements) {
    if (
      !isFrameLikeElement(element) &&
      element.frameId &&
      (nextSelectedElementIds[element.frameId] ||
        framesInAddedGroups.has(element.frameId))
    ) {
      delete nextSelectedElementIds[element.id];
    }
  }

  // deselect the previously selected children of those frames (and their
  // groups)
  const fullElementsMap =
    elementsMap !== undefined && elementsMap.size >= allElements.length
      ? elementsMap
      : undefined;
  if (addedFrameIds.size || framesInAddedGroups.size) {
    const deselectedGroupIds = new Set<string>();
    if (fullElementsMap !== undefined) {
      const prevSelectedIds = appState.selectedElementIds;
      for (const id in prevSelectedIds) {
        if (
          !Object.prototype.hasOwnProperty.call(prevSelectedIds, id) ||
          !prevSelectedIds[id]
        ) {
          continue;
        }
        const element = fullElementsMap.get(id);
        if (!element || !isNonDeletedElement(element) || !element.frameId) {
          continue;
        }
        const { frameId } = element;
        if (addedFrameIds.has(frameId)) {
          delete nextSelectedElementIds[id];
        }
        if (framesInAddedGroups.has(frameId)) {
          delete nextSelectedElementIds[id];
          for (const groupId of element.groupIds) {
            deselectedGroupIds.add(groupId);
          }
        }
      }
      if (deselectedGroupIds.size) {
        for (const id in nextSelectedElementIds) {
          if (
            !Object.prototype.hasOwnProperty.call(nextSelectedElementIds, id) ||
            !nextSelectedElementIds[id]
          ) {
            continue;
          }
          const element = fullElementsMap.get(id);
          if (
            element &&
            isNonDeletedElement(element) &&
            element.groupIds.length > 0
          ) {
            for (let g = 0; g < element.groupIds.length; g++) {
              if (deselectedGroupIds.has(element.groupIds[g])) {
                delete nextSelectedElementIds[id];
                break;
              }
            }
          }
        }
      }
    } else {
      for (const element of allElements) {
        const { frameId } = element;
        if (!frameId || !appState.selectedElementIds[element.id]) {
          continue;
        }
        if (addedFrameIds.has(frameId)) {
          delete nextSelectedElementIds[element.id];
        }
        if (framesInAddedGroups.has(frameId)) {
          delete nextSelectedElementIds[element.id];
          for (const groupId of element.groupIds) {
            deselectedGroupIds.add(groupId);
          }
        }
      }
      if (deselectedGroupIds.size) {
        for (const element of allElements) {
          if (
            element.groupIds.some((groupId) => deselectedGroupIds.has(groupId))
          ) {
            delete nextSelectedElementIds[element.id];
          }
        }
      }
    }
  }

  // in the element link selector, keep only one shape or group selected at a
  // time: the added elements replace the selection unless one's group is
  // selected
  if (
    appState.openDialog?.name === "elementLinkSelector" &&
    !elements.some((element) =>
      element.groupIds.some((groupId) => appState.selectedGroupIds[groupId]),
    )
  ) {
    nextSelectedElementIds = {};
    for (const element of elements) {
      nextSelectedElementIds[element.id] = true;
    }
  }

  const { selection, resolvedSelectedElements } = selectGroupsImpl.run(
    {
      editingGroupId: appState.editingGroupId,
      selectedElementIds: nextSelectedElementIds,
    },
    allElements,
    appState,
    null,
    fullElementsMap,
    scene,
  );
  return withLinearElementEditor(
    selection,
    allElements,
    appState,
    fullElementsMap,
    resolvedSelectedElements,
  );
};

/**
 * The selection with the given elements removed — with the group they're
 * selected via (if any) — and a lone remaining line or arrow getting its
 * line editor.
 *
 * @param allElements the (non-deleted) elements the selection is in
 */
export const getSelectionStateRemovingElements = (
  targetElements: readonly NonDeletedExcalidrawElement[],
  allElements: readonly NonDeletedExcalidrawElement[],
  appState: AppState,
  elementsMap?: ElementsMap,
  scene?: Scene,
) => {
  const fullElementsMap =
    elementsMap !== undefined && elementsMap.size >= allElements.length
      ? elementsMap
      : undefined;
  const nextSelectedElementIds = { ...appState.selectedElementIds };
  const removedGroupIds = new Set<string>();
  for (const element of targetElements) {
    delete nextSelectedElementIds[element.id];
    const groupId = getSelectedGroupForElement(appState, element);
    if (groupId) {
      removedGroupIds.add(groupId);
    }
  }
  if (removedGroupIds.size) {
    if (fullElementsMap !== undefined) {
      for (const id in nextSelectedElementIds) {
        if (
          !Object.prototype.hasOwnProperty.call(nextSelectedElementIds, id) ||
          !nextSelectedElementIds[id]
        ) {
          continue;
        }
        const element = fullElementsMap.get(id);
        if (
          element &&
          isNonDeletedElement(element) &&
          element.groupIds.length > 0
        ) {
          for (let g = 0; g < element.groupIds.length; g++) {
            if (removedGroupIds.has(element.groupIds[g])) {
              delete nextSelectedElementIds[id];
              break;
            }
          }
        }
      }
    } else {
      for (const element of allElements) {
        if (element.groupIds.some((groupId) => removedGroupIds.has(groupId))) {
          delete nextSelectedElementIds[element.id];
        }
      }
    }
  }

  const { selection, resolvedSelectedElements } = selectGroupsImpl.run(
    {
      editingGroupId: appState.editingGroupId,
      selectedElementIds: nextSelectedElementIds,
    },
    allElements,
    appState,
    null,
    fullElementsMap,
    scene,
  );
  return withLinearElementEditor(
    selection,
    allElements,
    appState,
    fullElementsMap,
    resolvedSelectedElements,
  );
};

/** elements, or their ids — one or many */
export type ElementsOrIds =
  | ExcalidrawElement
  | ExcalidrawElement["id"]
  | readonly (ExcalidrawElement | ExcalidrawElement["id"])[];

type SelectionChangeOptions = {
  /**
   * how the change is recorded for undo (see `updateScene()`) — by default,
   * along with the next undoable change
   */
  captureUpdate?: CaptureUpdateActionType;
};

type AddOptions = SelectionChangeOptions & {
  /**
   * select locked elements too — e.g. for the context menu to offer unlocking
   * them
   */
  includeLocked?: boolean;
};

type SelectOptions = AddOptions & {
  /**
   * select the elements themselves rather than their groups, editing their
   * innermost group (if they share it) — as Ctrl+click does
   */
  deep?: boolean;
};

/**
 * The selection: selecting elements, adding them to or removing them from
 * the selection, and clearing it — keeping its rules: an element is selected
 * with its group (but within the edited group), a frame and its children
 * aren't selected at the same time, locked elements aren't selected, and a
 * lone line or arrow gets its line editor (see the `getSelectionState*()`
 * functions above).
 *
 * What hangs on the selection follows it: the link popup shows for a lone
 * selected element with a link (or an embeddable), an embed stays active only
 * while selected, cropping ends (unless the cropped image is selected again),
 * and selecting (or adding) anything but the edited text ends text editing,
 * submitting the text. The line editor ends once its line is deselected (see
 * `componentDidUpdate()`).
 *
 * Elements are taken by id from the scene: missing and deleted ones are
 * skipped.
 */
export class AppSelection {
  constructor(private app: App) {}

  /**
   * Selects the elements alone (with their groups, unless `deep`).
   */
  select = (elementsOrIds: ElementsOrIds, opts: SelectOptions = {}) => {
    const elements = this.resolve(elementsOrIds, opts.includeLocked);
    this.beforeChange(
      // (a click inside the image in the crop editor selects it again)
      elements.length === 1 &&
        elements[0].id === this.app.state.croppingElementId,
      opts,
      elements,
    );
    this.app.setState((prevState) =>
      this.withFollowingState(
        prevState,
        getSelectionStateForElements(
          elements,
          this.app.scene.getNonDeletedElements(),
          prevState,
          opts.deep,
          this.app.scene.getNonDeletedElementsMap(),
          this.app.scene,
        ),
      ),
    );
  };

  /**
   * Adds the elements (with their groups) to the selection.
   */
  add = (elementsOrIds: ElementsOrIds, opts: AddOptions = {}) => {
    const elements = this.resolve(elementsOrIds, opts.includeLocked);
    this.beforeChange(false, opts, elements);
    this.app.setState((prevState) =>
      this.withFollowingState(
        prevState,
        getSelectionStateAddingElements(
          elements,
          this.app.scene.getNonDeletedElements(),
          prevState,
          this.app.scene.getNonDeletedElementsMap(),
          this.app.scene,
        ),
      ),
    );
  };

  /**
   * Removes the elements from the selection — with the group they're
   * selected via.
   */
  remove = (
    elementsOrIds: ElementsOrIds,
    opts: SelectionChangeOptions = {},
  ) => {
    const elements = this.resolve(elementsOrIds, true);
    this.beforeChange(false, opts);
    this.app.setState((prevState) =>
      this.withFollowingState(
        prevState,
        getSelectionStateRemovingElements(
          elements,
          this.app.scene.getNonDeletedElements(),
          prevState,
          this.app.scene.getNonDeletedElementsMap(),
          this.app.scene,
        ),
      ),
    );
  };

  /**
   * Clears the selection, leaving the edited group and ending cropping.
   *
   * (Doesn't end text editing: starting it clears the selection.)
   */
  clear = (opts: SelectionChangeOptions = {}) => {
    this.app.finishImageCropping();
    if (opts.captureUpdate) {
      this.app.store.scheduleAction(opts.captureUpdate);
    }
    this.app.setState({
      selectedElementIds: makeNextSelectedElementIds({}, this.app.state),
      selectedGroupIds: {},
      editingGroupId: null,
      activeEmbeddable: null,
      showHyperlinkPopup: false,
    });
  };

  /**
   * Ends what changing the selection ends — cropping (unless
   * `keepsCroppedImage`), and text editing (unless selecting the edited text,
   * or its container) — and records the change for undo as asked.
   *
   * @param elements the elements being selected (or added) — none for a
   *   change that leaves text editing be
   */
  private beforeChange(
    keepsCroppedImage: boolean,
    { captureUpdate }: SelectionChangeOptions,
    elements?: readonly NonDeletedExcalidrawElement[],
  ) {
    const { editingTextElement } = this.app.state;
    if (
      elements &&
      editingTextElement &&
      !elements.some(
        (element) =>
          element.id === editingTextElement.id ||
          element.id === editingTextElement.containerId,
      )
    ) {
      // after the current event, as the editor submits with a flushSync (and
      // a pointer event's own blur would end it then anyway) — unless another
      // editing session started meanwhile
      const submit = this.app.text.textWysiwygSubmitHandler;
      queueMicrotask(() => {
        if (submit && this.app.text.textWysiwygSubmitHandler === submit) {
          submit();
        }
      });
    }
    if (!keepsCroppedImage) {
      this.app.finishImageCropping();
    }
    if (captureUpdate) {
      this.app.store.scheduleAction(captureUpdate);
    }
  }

  /**
   * The next selection state with what follows it: the link popup — shown for
   * a lone selected element with a link (or an embeddable), the link editor
   * staying open if it's the same element, and hidden otherwise — and the
   * active embed, which stays active only while selected.
   */
  private withFollowingState<T extends Pick<AppState, "selectedElementIds">>(
    prevState: AppState,
    nextState: T,
  ): T & Pick<AppState, "showHyperlinkPopup" | "activeEmbeddable"> {
    const activeEmbeddable =
      prevState.activeEmbeddable &&
      nextState.selectedElementIds[prevState.activeEmbeddable.element.id]
        ? prevState.activeEmbeddable
        : null;

    const soleId = getSoleSelectedId(nextState.selectedElementIds);
    const element =
      soleId !== null
        ? this.app.scene.getNonDeletedElementsMap().get(soleId)
        : undefined;
    if (!element || !(element.link || isEmbeddableElement(element))) {
      return { ...nextState, activeEmbeddable, showHyperlinkPopup: false };
    }
    const prevSoleId = getSoleSelectedId(prevState.selectedElementIds);
    return {
      ...nextState,
      activeEmbeddable,
      showHyperlinkPopup:
        prevState.showHyperlinkPopup === "editor" && prevSoleId === element.id
          ? "editor"
          : "info",
    };
  }

  isASelectedElement(hitElement: ExcalidrawElement | null): boolean {
    return (
      hitElement != null && this.app.state.selectedElementIds[hitElement.id]
    );
  }

  isHittingCommonBoundingBoxOfSelectedElements(
    point: Readonly<{ x: number; y: number }>,
    selectedElements: readonly ExcalidrawElement[],
  ): boolean {
    if (selectedElements.length < 2) {
      return false;
    }

    // How many pixels off the shape boundary we still consider a hit
    const threshold = Math.max(
      DEFAULT_COLLISION_THRESHOLD / this.app.state.zoom.value,
      1,
    );
    const boundsPadding =
      (DEFAULT_TRANSFORM_HANDLE_SPACING * 2) / this.app.state.zoom.value;
    const [x1, y1, x2, y2] = getCommonBounds(
      selectedElements,
      this.app.scene.getNonDeletedElementsMap(),
    );
    return (
      point.x > x1 - boundsPadding - threshold &&
      point.x < x2 + boundsPadding + threshold &&
      point.y > y1 - boundsPadding - threshold &&
      point.y < y2 + boundsPadding + threshold
    );
  }

  /**
   * The scene's (non-deleted) elements, by id, once each — but locked ones,
   * unless `includeLocked`
   */
  private resolve(elementsOrIds: ElementsOrIds, includeLocked = false) {
    const elementsMap = this.app.scene.getNonDeletedElementsMap();
    const elements = new Map<
      ExcalidrawElement["id"],
      NonDeletedExcalidrawElement
    >();
    for (const elementOrId of (isReadonlyArray(elementsOrIds)
      ? elementsOrIds
      : [elementsOrIds]) as readonly (ExcalidrawElement | string)[]) {
      const id = typeof elementOrId === "string" ? elementOrId : elementOrId.id;
      const element = elementsMap.get(id);
      if (element && (includeLocked || !element.locked)) {
        elements.set(id, element);
      }
    }
    return [...elements.values()];
  }
}
