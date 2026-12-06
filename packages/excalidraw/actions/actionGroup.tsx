import {
  getBoundTextElement,
  getBoundTextElementId,
  getNonDeletedElements,
  isArrowElement,
  isBoundToContainer,
  isFrameLikeElement,
  isLinearElement,
  newElementWith,
} from "@excalidraw/element";

import {
  elementOverlapsWithFrame,
  frameAndChildrenSelectedTogether,
  getRootElements,
  isArrowEndInFrame,
} from "@excalidraw/element";

import { KEYS, randomId, arrayToMap } from "@excalidraw/common";

import {
  getSelectedGroupIds,
  selectGroup,
  addToGroup,
  removeFromSelectedGroups,
  isElementInGroup,
} from "@excalidraw/element";

import { syncMovedIndices } from "@excalidraw/element";

import { CaptureUpdateAction } from "@excalidraw/element";

import type {
  ExcalidrawElement,
  GroupId,
  NonDeletedExcalidrawElement,
  OrderedExcalidrawElement,
} from "@excalidraw/element/types";

import { IconButton } from "../components/IconButton";
import { UngroupIcon, GroupIcon } from "../components/icons";

import { t } from "../i18n";

import { isSomeElementSelected } from "../scene";

import { getShortcutKey } from "../shortcut";

import { getSelectionStateForElements } from "../components/App.selection";

import { isElementOrBoundTextLocked } from "./actionDeleteSelected";
import { register } from "./register";

import type { AppClassProperties, UIAppState } from "../types";

const allElementsInSameGroup = (
  elements: readonly ExcalidrawElement[],
  editingGroupId: UIAppState["editingGroupId"],
) => {
  if (elements.length >= 2) {
    const editingGroupIndex = editingGroupId
      ? elements[0].groupIds.indexOf(editingGroupId)
      : -1;
    const groupIds =
      editingGroupIndex > -1
        ? elements[0].groupIds.slice(0, editingGroupIndex)
        : elements[0].groupIds;
    for (const groupId of groupIds) {
      if (elements.every((element) => isElementInGroup(element, groupId))) {
        return true;
      }
    }
  }
  return false;
};

const enableActionGroup = (
  appState: UIAppState,
  app: AppClassProperties,
  onlyIfFrameIndexWarm = false,
) => {
  if (appState.viewModeEnabled) {
    return false;
  }
  const elementsMap = app.scene.getNonDeletedElementsMap();
  const selectedElements = app.scene.getSelectedElements({
    selectedElementIds: appState.selectedElementIds,
    includeBoundTextElement: false,
  });

  if (
    selectedElements.length < 2 ||
    allElementsInSameGroup(selectedElements, appState.editingGroupId) ||
    frameAndChildrenSelectedTogether(selectedElements)
  ) {
    return false;
  }

  let selectedFrameIds: Set<ExcalidrawElement["id"]> | null = null;
  for (let i = 0; i < selectedElements.length; i++) {
    const element = selectedElements[i];
    if (isElementOrBoundTextLocked(element, elementsMap)) {
      return false;
    }
    if (isFrameLikeElement(element)) {
      if (selectedFrameIds === null) {
        selectedFrameIds = new Set();
      }
      selectedFrameIds.add(element.id);
    }
  }

  // O(children) via Scene frame-children index when live & unique, falling back
  // to a single O(N) pass across all selected frames.
  if (selectedFrameIds !== null) {
    const childrenByFrameId =
      app.scene.getNonDeletedElements().length === elementsMap.size &&
      (!onlyIfFrameIndexWarm ||
        (typeof app.scene.hasNonDeletedChildrenByFrameIdCache === "function" &&
          app.scene.hasNonDeletedChildrenByFrameIdCache())) &&
      typeof app.scene.getNonDeletedChildrenByFrameId === "function"
        ? app.scene.getNonDeletedChildrenByFrameId()
        : null;
    if (childrenByFrameId !== null) {
      for (const frameId of selectedFrameIds) {
        const children = childrenByFrameId.get(frameId);
        if (children) {
          for (let i = 0; i < children.length; i++) {
            const child = children[i];
            if (
              !child.isDeleted &&
              child.frameId === frameId &&
              elementsMap.get(child.id) === child &&
              isElementOrBoundTextLocked(child, elementsMap)
            ) {
              return false;
            }
          }
        }
      }
    } else {
      for (const child of elementsMap.values()) {
        if (
          !child.isDeleted &&
          child.frameId &&
          selectedFrameIds.has(child.frameId) &&
          isElementOrBoundTextLocked(child, elementsMap)
        ) {
          return false;
        }
      }
    }
  }

  return true;
};

export const actionGroup = register({
  name: "group",
  label: "labels.group",
  icon: (appState) => <GroupIcon theme={appState.theme} />,
  trackEvent: { category: "element" },
  perform: (elements, appState, _, app) => {
    if (!enableActionGroup(appState, app, true)) {
      return false;
    }

    const selectedElements = getRootElements(
      app.scene.getSelectedElements({
        selectedElementIds: appState.selectedElementIds,
        includeBoundTextElement: true,
      }),
    );
    if (selectedElements.length < 2) {
      // nothing to group
      return {
        appState,
        elements,
        captureUpdate: CaptureUpdateAction.EVENTUALLY,
      };
    }
    const isLiveSceneElements =
      elements === app.scene.getElementsIncludingDeleted();
    // if everything is already grouped into 1 group, there is nothing to do
    const selectedGroupIds = getSelectedGroupIds(appState);
    if (selectedGroupIds.length === 1) {
      const selectedGroupId = selectedGroupIds[0];
      let allAlreadyInGroup = true;
      if (isLiveSceneElements) {
        for (let i = 0; i < selectedElements.length; i++) {
          if (!isElementInGroup(selectedElements[i], selectedGroupId)) {
            allAlreadyInGroup = false;
            break;
          }
        }
      } else {
        const elementIdsInGroup = new Set<ExcalidrawElement["id"]>();
        for (let i = 0; i < elements.length; i++) {
          const el = elements[i];
          if (isElementInGroup(el, selectedGroupId)) {
            elementIdsInGroup.add(el.id);
          }
        }
        for (let i = 0; i < selectedElements.length; i++) {
          if (!elementIdsInGroup.has(selectedElements[i].id)) {
            allAlreadyInGroup = false;
            break;
          }
        }
      }
      if (allAlreadyInGroup) {
        // no incremental ids in the selected ids
        return {
          appState,
          elements,
          captureUpdate: CaptureUpdateAction.EVENTUALLY,
        };
      }
    }

    // this includes the case where we are grouping elements inside a frame
    // and elements outside that frame
    let groupingElementsFromDifferentFrames = false;
    const firstSelectedFrameId = selectedElements[0].frameId;
    for (let i = 1; i < selectedElements.length; i++) {
      if (selectedElements[i].frameId !== firstSelectedFrameId) {
        groupingElementsFromDifferentFrames = true;
        break;
      }
    }

    const sourceFrameIdByElementId = new Map<
      ExcalidrawElement["id"],
      ExcalidrawElement["frameId"]
    >();
    const unframeElementIds = new Set<ExcalidrawElement["id"]>();
    const removedFromFrameIds = new Set<string>();

    // when grouping across frames (or frame + outside), remove framed elements
    // (and their bound text) from their frames immutably
    if (groupingElementsFromDifferentFrames) {
      const nonDeletedElementsMap = app.scene.getNonDeletedElementsMap();
      for (const element of selectedElements) {
        if (element.frameId) {
          sourceFrameIdByElementId.set(element.id, element.frameId);
          unframeElementIds.add(element.id);
          removedFromFrameIds.add(element.frameId);
          const boundText = getBoundTextElement(element, nonDeletedElementsMap);
          if (boundText) {
            sourceFrameIdByElementId.set(
              boundText.id,
              boundText.frameId ?? element.frameId,
            );
            unframeElementIds.add(boundText.id);
          }
        }
      }
    }

    const newGroupId = randomId();
    let sid0 = "";
    let sid1 = "";
    let sid2 = "";
    let selectedElementIdSet: Set<ExcalidrawElement["id"]> | null = null;
    let hasSelectedFrame = false;
    for (let i = 0; i < selectedElements.length; i++) {
      const el = selectedElements[i];
      const id = el.id;
      if (isFrameLikeElement(el)) {
        hasSelectedFrame = true;
      }
      if (i === 0) {
        sid0 = id;
        sid1 = id;
        sid2 = id;
      } else if (i === 1) {
        sid1 = id;
      } else if (i === 2) {
        sid2 = id;
      } else {
        if (selectedElementIdSet === null) {
          selectedElementIdSet = new Set<ExcalidrawElement["id"]>([
            sid0,
            sid1,
            sid2,
          ]);
        }
        selectedElementIdSet.add(id);
      }
    }
    const hasUnframeIds = unframeElementIds.size > 0;

    const elementsInGroup: OrderedExcalidrawElement[] = [];
    const movedElements: OrderedExcalidrawElement[] = [];
    const movedElementsMap = new Map<
      ExcalidrawElement["id"],
      OrderedExcalidrawElement
    >();
    let frameRanges: Map<string, { start: number; end: number }> | null = null;
    const remainingElements: OrderedExcalidrawElement[] = [];
    let insertionIndex = 0;

    if (!hasSelectedFrame && isLiveSceneElements) {
      // Single fused O(N) pass for the common non-frame live-scene group:
      // sparsely clones only grouped/unframed elements while partitioning into
      // `remainingElements`, recording `frameRanges` and `insertionIndex`
      // without allocating an intermediate 10k `elements.slice()`.
      const trackFrameRanges =
        groupingElementsFromDifferentFrames || firstSelectedFrameId === null;
      if (trackFrameRanges) {
        frameRanges = new Map();
      }
      for (let i = 0; i < elements.length; i++) {
        const element = elements[i];
        const elId = element.id;
        const shouldGroup =
          selectedElementIdSet !== null
            ? selectedElementIdSet.has(elId)
            : elId === sid0 || elId === sid1 || elId === sid2;
        const shouldUnframe = hasUnframeIds && unframeElementIds.has(elId);
        if (shouldGroup) {
          const nextEl = newElementWith(element, {
            groupIds: addToGroup(
              element.groupIds,
              newGroupId,
              appState.editingGroupId,
            ),
            ...(shouldUnframe ? { frameId: null } : {}),
          }) as OrderedExcalidrawElement;
          elementsInGroup.push(nextEl);
          movedElements.push(nextEl);
          movedElementsMap.set(nextEl.id, nextEl);
          insertionIndex = remainingElements.length;
        } else {
          const outEl = (
            shouldUnframe ? newElementWith(element, { frameId: null }) : element
          ) as OrderedExcalidrawElement;
          const remIdx = remainingElements.length;
          remainingElements.push(outEl);
          if (frameRanges !== null && !outEl.isDeleted) {
            const fid = isFrameLikeElement(outEl) ? outEl.id : outEl.frameId;
            if (fid) {
              const range = frameRanges.get(fid);
              if (range) {
                range.end = remIdx;
              } else {
                frameRanges.set(fid, { start: remIdx, end: remIdx });
              }
            }
          }
        }
      }
      if (elementsInGroup.length === 0) {
        return {
          appState,
          elements,
          captureUpdate: CaptureUpdateAction.EVENTUALLY,
        };
      }
    } else {
      // General path (grouped frames whose children move along, or detached
      // `elements` arrays): sparsely clone onto `elements.slice()`, collect
      // grouped frame children, then partition into `remainingElements`.
      const nextElements = elements.slice();
      let groupedFrameIds: Set<string> | null = null;
      let lastGroupElementIndex = -1;

      for (let i = 0; i < elements.length; i++) {
        const element = elements[i];
        const elId = element.id;
        const shouldGroup =
          selectedElementIdSet !== null
            ? selectedElementIdSet.has(elId)
            : elId === sid0 || elId === sid1 || elId === sid2;
        const shouldUnframe = hasUnframeIds && unframeElementIds.has(elId);
        if (!shouldGroup && !shouldUnframe) {
          continue;
        }
        const nextEl = newElementWith(element, {
          ...(shouldGroup
            ? {
                groupIds: addToGroup(
                  element.groupIds,
                  newGroupId,
                  appState.editingGroupId,
                ),
              }
            : {}),
          ...(shouldUnframe ? { frameId: null } : {}),
        }) as OrderedExcalidrawElement;
        nextElements[i] = nextEl;
        if (shouldGroup) {
          elementsInGroup.push(nextEl);
          lastGroupElementIndex = i;
          if (isFrameLikeElement(nextEl)) {
            if (groupedFrameIds === null) {
              groupedFrameIds = new Set();
            }
            groupedFrameIds.add(nextEl.id);
          }
        }
      }

      if (elementsInGroup.length === 0) {
        return {
          appState,
          elements,
          captureUpdate: CaptureUpdateAction.EVENTUALLY,
        };
      }

      const groupedFrameChildren = new Map<
        string,
        OrderedExcalidrawElement[]
      >();
      if (groupedFrameIds !== null && groupedFrameIds.size > 0) {
        for (let i = 0; i < nextElements.length; i++) {
          const element = nextElements[i];
          if (
            element.frameId &&
            groupedFrameIds.has(element.frameId) &&
            !isElementInGroup(element, newGroupId)
          ) {
            let children = groupedFrameChildren.get(element.frameId);
            if (!children) {
              children = [];
              groupedFrameChildren.set(element.frameId, children);
            }
            children.push({ ...element } as OrderedExcalidrawElement);
          }
        }
      }

      // Emit each grouped frame's children immediately before their frame so
      // populated frames stay contiguous with their children as an atomic unit.
      for (let i = 0; i < elementsInGroup.length; i++) {
        const element = elementsInGroup[i];
        if (isFrameLikeElement(element)) {
          const children = groupedFrameChildren.get(element.id);
          if (children) {
            for (let j = 0; j < children.length; j++) {
              const child = children[j];
              movedElements.push(child);
              movedElementsMap.set(child.id, child);
            }
          }
        }
        movedElements.push(element);
        movedElementsMap.set(element.id, element);
      }

      let commonGroupFrameId: ExcalidrawElement["frameId"] = null;
      if (!groupingElementsFromDifferentFrames && elementsInGroup[0].frameId) {
        const firstFid = elementsInGroup[0].frameId;
        let allSameFrame = true;
        for (let i = 1; i < elementsInGroup.length; i++) {
          if (elementsInGroup[i].frameId !== firstFid) {
            allSameFrame = false;
            break;
          }
        }
        if (allSameFrame) {
          commonGroupFrameId = firstFid;
        }
      }

      if (commonGroupFrameId === null) {
        frameRanges = new Map();
      }

      for (let i = 0; i < nextElements.length; i++) {
        const element = nextElements[i] as OrderedExcalidrawElement;
        if (!movedElementsMap.has(element.id)) {
          const remIdx = remainingElements.length;
          remainingElements.push(element);
          if (frameRanges !== null && !element.isDeleted) {
            const fid = isFrameLikeElement(element)
              ? element.id
              : element.frameId;
            if (fid) {
              const range = frameRanges.get(fid);
              if (range) {
                range.end = remIdx;
              } else {
                frameRanges.set(fid, { start: remIdx, end: remIdx });
              }
            }
          }
        }
        if (i === lastGroupElementIndex) {
          insertionIndex = remainingElements.length;
        }
      }
    }

    const lastElementInGroup = elementsInGroup[elementsInGroup.length - 1];

    if (frameRanges !== null && remainingElements.length > 0) {
      const lastElementSourceFrameId =
        sourceFrameIdByElementId.get(lastElementInGroup.id) ?? null;

      let advanced = true;
      while (advanced) {
        advanced = false;
        if (frameRanges.size > 0) {
          for (const [fid, range] of frameRanges) {
            const straddles =
              range.start < insertionIndex && range.end >= insertionIndex;
            const unframedSourceAbove =
              removedFromFrameIds.has(fid) &&
              lastElementSourceFrameId === fid &&
              range.end >= insertionIndex;
            if (straddles || unframedSourceAbove) {
              insertionIndex = range.end + 1;
              advanced = true;
            }
          }
        }
        if (insertionIndex > 0 && insertionIndex < remainingElements.length) {
          const candidate = remainingElements[insertionIndex];
          if (
            !candidate.isDeleted &&
            isBoundToContainer(candidate) &&
            candidate.containerId === remainingElements[insertionIndex - 1]?.id
          ) {
            insertionIndex++;
            advanced = true;
          }
        }
      }
    }

    const assembledElements = new Array<OrderedExcalidrawElement>(
      remainingElements.length + movedElements.length,
    );
    let writeIdx = 0;
    for (let i = 0; i < insertionIndex; i++) {
      assembledElements[writeIdx++] = remainingElements[i];
    }
    for (let i = 0; i < movedElements.length; i++) {
      assembledElements[writeIdx++] = movedElements[i];
    }
    for (let i = insertionIndex; i < remainingElements.length; i++) {
      assembledElements[writeIdx++] = remainingElements[i];
    }

    const reorderedElements = syncMovedIndices(
      assembledElements,
      movedElementsMap,
    );

    return {
      appState: {
        ...appState,
        ...selectGroup(
          newGroupId,
          { ...appState, selectedGroupIds: {} },
          getNonDeletedElements(elementsInGroup),
        ),
      },
      elements: reorderedElements,
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  predicate: (elements, appState, _, app) => enableActionGroup(appState, app),
  keyTest: (event) =>
    !event.shiftKey && event[KEYS.CTRL_OR_CMD] && event.key === KEYS.G,
  PanelComponent: ({ elements, appState, updateData, app }) => (
    <IconButton
      hidden={!enableActionGroup(appState, app)}
      type="button"
      icon={<GroupIcon theme={appState.theme} />}
      onClick={() => updateData(null)}
      title={`${t("labels.group")} — ${getShortcutKey("CtrlOrCmd+G")}`}
      aria-label={t("labels.group")}
      visible={
        elements === app.scene.getElementsIncludingDeleted()
          ? isSomeElementSelected(
              app.scene.getNonDeletedElements(),
              appState,
              app.scene.getNonDeletedElementsMap(),
            )
          : isSomeElementSelected(getNonDeletedElements(elements), appState)
      }
    ></IconButton>
  ),
});

const canUngroup = (
  elements: readonly ExcalidrawElement[],
  appState: UIAppState,
  app?: AppClassProperties,
  onlyIfGroupIndexWarm = false,
) => {
  if (appState.viewModeEnabled) {
    return false;
  }
  const groupIds = getSelectedGroupIds(appState);
  if (groupIds.length === 0) {
    return false;
  }

  const isLiveSceneElements =
    app !== undefined &&
    (elements === app.scene.getElementsIncludingDeleted() ||
      elements === app.scene.getNonDeletedElements());
  if (isLiveSceneElements) {
    const liveNonDelMap = app.scene.getNonDeletedElementsMap();
    const elementsByGroupId =
      app.scene.getNonDeletedElements().length === liveNonDelMap.size &&
      (!onlyIfGroupIndexWarm ||
        (typeof app.scene.hasNonDeletedElementsByGroupIdCache === "function" &&
          app.scene.hasNonDeletedElementsByGroupIdCache())) &&
      typeof app.scene.getNonDeletedElementsByGroupId === "function"
        ? app.scene.getNonDeletedElementsByGroupId()
        : null;
    if (elementsByGroupId !== null) {
      const seen = groupIds.length > 1 ? new Set<ExcalidrawElement>() : null;
      for (let g = 0; g < groupIds.length; g++) {
        const gid = groupIds[g];
        const bucket = elementsByGroupId.get(gid);
        if (!bucket) {
          continue;
        }
        for (let i = 0; i < bucket.length; i++) {
          const element = bucket[i];
          if (
            element.isDeleted ||
            liveNonDelMap.get(element.id) !== element ||
            !element.groupIds.includes(gid)
          ) {
            continue;
          }
          if (seen !== null) {
            if (seen.has(element)) {
              continue;
            }
            seen.add(element);
          }
          if (element.locked) {
            return false;
          }
          if (
            (element.frameId ||
              isBoundToContainer(element) ||
              getBoundTextElementId(element)) &&
            isElementOrBoundTextLocked(element, liveNonDelMap)
          ) {
            return false;
          }
        }
      }
      return true;
    }
  }

  const groupIdSet = new Set(groupIds);
  let elementsMap: ReadonlyMap<
    ExcalidrawElement["id"],
    ExcalidrawElement
  > | null = null;

  for (let i = 0; i < elements.length; i++) {
    const element = elements[i];
    if (element.isDeleted) {
      continue;
    }
    const gids = element.groupIds;
    if (gids.length === 0) {
      continue;
    }
    let inSelectedGroup = false;
    for (let j = 0; j < gids.length; j++) {
      if (groupIdSet.has(gids[j])) {
        inSelectedGroup = true;
        break;
      }
    }
    if (!inSelectedGroup) {
      continue;
    }
    if (element.locked) {
      return false;
    }
    // `isElementOrBoundTextLocked` only queries `elementsMap` when the element
    // is in a frame, bound to a container, or owns a bound text element.
    if (
      element.frameId ||
      isBoundToContainer(element) ||
      getBoundTextElementId(element)
    ) {
      if (elementsMap === null) {
        elementsMap =
          app &&
          (elements === app.scene.getElementsIncludingDeleted() ||
            elements === app.scene.getNonDeletedElements())
            ? app.scene.getNonDeletedElementsMap()
            : arrayToMap(elements);
      }
      if (isElementOrBoundTextLocked(element, elementsMap)) {
        return false;
      }
    }
  }
  return true;
};

export const actionUngroup = register({
  name: "ungroup",
  label: "labels.ungroup",
  icon: (appState) => <UngroupIcon theme={appState.theme} />,
  trackEvent: { category: "element" },
  perform: (elements, appState, _, app) => {
    if (!canUngroup(elements, appState, app, true)) {
      return false;
    }

    const selectedGroupIdsList = getSelectedGroupIds(appState);
    const soleSelectedGroupId =
      selectedGroupIdsList.length === 1 ? selectedGroupIdsList[0] : null;
    const selectedGroupIdSet =
      soleSelectedGroupId === null ? new Set(selectedGroupIdsList) : null;

    const isLiveSceneElements =
      elements === app.scene.getElementsIncludingDeleted();
    const liveNonDelElements = app.scene.getNonDeletedElements();
    const liveNonDelMap = app.scene.getNonDeletedElementsMap();
    const hasUniqueLiveNonDel =
      isLiveSceneElements && liveNonDelElements.length === liveNonDelMap.size;
    const hasUniqueAllIds =
      isLiveSceneElements &&
      typeof app.scene.hasUniqueElementIds === "function" &&
      app.scene.hasUniqueElementIds();
    const hasWarmIndexCache =
      hasUniqueAllIds &&
      typeof app.scene.hasElementIndexCache === "function" &&
      app.scene.hasElementIndexCache();
    const liveByGroup =
      hasUniqueLiveNonDel &&
      typeof app.scene.hasNonDeletedElementsByGroupIdCache === "function" &&
      app.scene.hasNonDeletedElementsByGroupIdCache() &&
      typeof app.scene.getNonDeletedElementsByGroupId === "function"
        ? app.scene.getNonDeletedElementsByGroupId()
        : null;

    const nextGroupIdsByElementId = new Map<
      ExcalidrawElement["id"],
      readonly ExcalidrawElement["groupIds"][number][]
    >();
    const ungroupTargets: Array<{
      index: number;
      element: OrderedExcalidrawElement;
      nextGroupIds: readonly ExcalidrawElement["groupIds"][number][];
    }> = [];
    let hasFramedUngrouped = false;

    let collectedViaGroupIndex = false;
    if (liveByGroup !== null && hasUniqueAllIds) {
      const candidates: OrderedExcalidrawElement[] = [];
      const seen =
        selectedGroupIdsList.length > 1 ? new Set<ExcalidrawElement>() : null;
      for (let g = 0; g < selectedGroupIdsList.length; g++) {
        const gid = selectedGroupIdsList[g];
        const bucket = liveByGroup.get(gid);
        if (!bucket) {
          continue;
        }
        for (let i = 0; i < bucket.length; i++) {
          const el = bucket[i];
          if (
            el.isDeleted ||
            liveNonDelMap.get(el.id) !== el ||
            !el.groupIds.includes(gid)
          ) {
            continue;
          }
          if (seen !== null) {
            if (seen.has(el)) {
              continue;
            }
            seen.add(el);
          }
          candidates.push(el as OrderedExcalidrawElement);
        }
      }
      if (hasWarmIndexCache) {
        let allResolved = true;
        for (let c = 0; c < candidates.length; c++) {
          const element = candidates[c];
          const gids = element.groupIds;
          const nextGroupIds =
            gids.length === 1
              ? []
              : removeFromSelectedGroups(gids, appState.selectedGroupIds);
          if (nextGroupIds.length === gids.length) {
            continue;
          }
          const idx = app.scene.getElementIndex(element.id);
          if (idx === -1 || elements[idx] !== element) {
            allResolved = false;
            break;
          }
          ungroupTargets.push({ index: idx, element, nextGroupIds });
        }
        if (allResolved) {
          if (ungroupTargets.length > 1) {
            ungroupTargets.sort((a, b) => a.index - b.index);
          }
          for (let t = 0; t < ungroupTargets.length; t++) {
            const target = ungroupTargets[t];
            nextGroupIdsByElementId.set(target.element.id, target.nextGroupIds);
            if (
              target.element.frameId &&
              !isFrameLikeElement(target.element) &&
              !isBoundToContainer(target.element)
            ) {
              hasFramedUngrouped = true;
            }
          }
          collectedViaGroupIndex = true;
        } else {
          ungroupTargets.length = 0;
        }
      }
    }

    if (!collectedViaGroupIndex) {
      for (let i = 0; i < elements.length; i++) {
        const element = elements[i];
        if (element.isDeleted || element.groupIds.length === 0) {
          continue;
        }
        const gids = element.groupIds;
        let hasMatchingGroup = false;
        if (soleSelectedGroupId !== null) {
          if (gids.length === 1) {
            hasMatchingGroup = gids[0] === soleSelectedGroupId;
          } else {
            for (let g = 0; g < gids.length; g++) {
              if (gids[g] === soleSelectedGroupId) {
                hasMatchingGroup = true;
                break;
              }
            }
          }
        } else {
          for (let g = 0; g < gids.length; g++) {
            if (selectedGroupIdSet!.has(gids[g])) {
              hasMatchingGroup = true;
              break;
            }
          }
        }
        if (!hasMatchingGroup) {
          continue;
        }
        const nextGroupIds =
          gids.length === 1
            ? []
            : removeFromSelectedGroups(gids, appState.selectedGroupIds);
        if (nextGroupIds.length === gids.length) {
          continue;
        }
        nextGroupIdsByElementId.set(element.id, nextGroupIds);
        ungroupTargets.push({ index: i, element, nextGroupIds });
        if (
          element.frameId &&
          !isFrameLikeElement(element) &&
          !isBoundToContainer(element)
        ) {
          hasFramedUngrouped = true;
        }
      }
    }

    if (nextGroupIdsByElementId.size === 0) {
      return {
        appState,
        elements,
        captureUpdate: CaptureUpdateAction.EVENTUALLY,
      };
    }

    // Re-evaluate frame membership ONLY when at least one ungrouped non-frame,
    // non-bound element lives in a frame. On unique live scenes with Scene's
    // group index we build a compact relational `previewMap` covering only the
    // ungrouped targets, their frames, remaining group members, bound texts &
    // bound arrows (avoiding 4x 10k Maps/Arrays).
    const idsToUnframe = new Set<ExcalidrawElement["id"]>();
    if (hasFramedUngrouped) {
      if (hasUniqueLiveNonDel && liveByGroup !== null) {
        const previewMap = new Map<
          ExcalidrawElement["id"],
          ExcalidrawElement
        >();
        for (let t = 0; t < ungroupTargets.length; t++) {
          const target = ungroupTargets[t];
          previewMap.set(target.element.id, {
            ...target.element,
            groupIds: target.nextGroupIds,
          });
        }
        const resolvePreviewEl = (
          id: ExcalidrawElement["id"] | null | undefined,
        ): ExcalidrawElement | undefined => {
          if (!id) {
            return undefined;
          }
          const existing = previewMap.get(id);
          if (existing) {
            return existing;
          }
          const live = liveNonDelMap.get(id);
          if (live && !live.isDeleted) {
            previewMap.set(id, live);
            return live;
          }
          return undefined;
        };
        const ensureElementClosure = (el: ExcalidrawElement) => {
          if (!previewMap.has(el.id)) {
            previewMap.set(el.id, el);
          }
          if (el.frameId) {
            resolvePreviewEl(el.frameId);
          }
          if (isBoundToContainer(el)) {
            const container = resolvePreviewEl(el.containerId);
            if (container?.frameId) {
              resolvePreviewEl(container.frameId);
            }
          }
          const boundTextId = getBoundTextElementId(el);
          if (boundTextId) {
            const boundText = resolvePreviewEl(boundTextId);
            if (boundText?.frameId) {
              resolvePreviewEl(boundText.frameId);
            }
          }
          if (isArrowElement(el)) {
            if (el.startBinding) {
              const startTarget = resolvePreviewEl(el.startBinding.elementId);
              if (startTarget?.frameId) {
                resolvePreviewEl(startTarget.frameId);
              }
            }
            if (el.endBinding) {
              const endTarget = resolvePreviewEl(el.endBinding.elementId);
              if (endTarget?.frameId) {
                resolvePreviewEl(endTarget.frameId);
              }
            }
          }
        };

        const checkedRemainingGroups = new Map<string, boolean>();
        for (const elementId of nextGroupIdsByElementId.keys()) {
          const element = previewMap.get(elementId);
          if (
            !element ||
            !element.frameId ||
            isFrameLikeElement(element) ||
            isBoundToContainer(element)
          ) {
            continue;
          }
          const frame = resolvePreviewEl(element.frameId);
          if (!frame || !isFrameLikeElement(frame)) {
            continue;
          }
          ensureElementClosure(element);

          let staysInFrame = false;
          if (element.groupIds.length > 0) {
            const outerGid = element.groupIds[
              element.groupIds.length - 1
            ] as GroupId;
            const cacheKey = `${frame.id}:${outerGid}`;
            const cached = checkedRemainingGroups.get(cacheKey);
            if (cached !== undefined) {
              staysInFrame = cached;
            } else {
              const bucket = liveByGroup.get(outerGid);
              if (bucket) {
                for (let i = 0; i < bucket.length; i++) {
                  const rawMember = bucket[i];
                  if (
                    rawMember.isDeleted ||
                    liveNonDelMap.get(rawMember.id) !== rawMember
                  ) {
                    continue;
                  }
                  const member = previewMap.get(rawMember.id) ?? rawMember;
                  if (
                    member.frameId !== frame.id ||
                    isBoundToContainer(member) ||
                    !member.groupIds.includes(outerGid)
                  ) {
                    continue;
                  }
                  ensureElementClosure(member);
                  if (elementOverlapsWithFrame(member, frame, previewMap)) {
                    staysInFrame = true;
                    break;
                  }
                }
              }
              checkedRemainingGroups.set(cacheKey, staysInFrame);
            }
          } else if (isArrowElement(element)) {
            staysInFrame = true;
          } else {
            staysInFrame = elementOverlapsWithFrame(element, frame, previewMap);
          }

          if (!staysInFrame) {
            idsToUnframe.add(element.id);
            const boundTextId = getBoundTextElementId(element);
            const boundText = resolvePreviewEl(boundTextId);
            if (boundText && boundText.frameId === frame.id) {
              idsToUnframe.add(boundText.id);
            }
          }
        }

        // Populate relational closure for candidate arrows (their bindings,
        // labels, and frames) before creating the compact `postUnframeMap`.
        const candidateArrowIds = new Set<ExcalidrawElement["id"]>();
        for (const elementId of nextGroupIdsByElementId.keys()) {
          const el = previewMap.get(elementId);
          if (
            el &&
            isArrowElement(el) &&
            el.frameId &&
            el.groupIds.length === 0 &&
            !idsToUnframe.has(el.id)
          ) {
            ensureElementClosure(el);
            candidateArrowIds.add(el.id);
          }
        }
        for (const unframedId of idsToUnframe) {
          const el = previewMap.get(unframedId);
          for (const bound of el?.boundElements ?? []) {
            if (bound.type === "arrow") {
              const arrow = resolvePreviewEl(bound.id);
              if (
                arrow &&
                isArrowElement(arrow) &&
                arrow.frameId &&
                arrow.groupIds.length === 0 &&
                !idsToUnframe.has(arrow.id)
              ) {
                ensureElementClosure(arrow);
                candidateArrowIds.add(arrow.id);
              }
            }
          }
        }

        const postUnframeMap =
          idsToUnframe.size > 0 ? new Map(previewMap) : previewMap;
        if (idsToUnframe.size > 0) {
          for (const id of idsToUnframe) {
            const el = postUnframeMap.get(id);
            if (el) {
              postUnframeMap.set(id, { ...el, frameId: null });
            }
          }
        }

        for (const arrowId of candidateArrowIds) {
          const arrow = postUnframeMap.get(arrowId);
          if (
            !arrow ||
            !isArrowElement(arrow) ||
            !arrow.frameId ||
            arrow.locked ||
            isElementOrBoundTextLocked(arrow, postUnframeMap)
          ) {
            continue;
          }
          const frame = postUnframeMap.get(arrow.frameId);
          if (
            frame &&
            !frame.locked &&
            isFrameLikeElement(frame) &&
            !isArrowEndInFrame(arrow, frame, postUnframeMap)
          ) {
            idsToUnframe.add(arrow.id);
            const boundTextId = getBoundTextElementId(arrow);
            const boundText = boundTextId
              ? postUnframeMap.get(boundTextId)
              : null;
            if (boundText && boundText.frameId === frame.id) {
              idsToUnframe.add(boundText.id);
            }
          }
        }
      } else {
        const previewNonDeleted: ExcalidrawElement[] = [];
        const previewMap = new Map<
          ExcalidrawElement["id"],
          ExcalidrawElement
        >();
        for (let i = 0; i < elements.length; i++) {
          const el = elements[i];
          if (el.isDeleted) {
            continue;
          }
          const nextGroupIds = nextGroupIdsByElementId.get(el.id);
          const previewEl = nextGroupIds
            ? { ...el, groupIds: nextGroupIds }
            : el;
          previewNonDeleted.push(previewEl);
          previewMap.set(previewEl.id, previewEl);
        }
        const checkedRemainingGroups = new Map<string, boolean>();
        let frameGroupMembersMap: Map<string, ExcalidrawElement[]> | null =
          null;

        for (const elementId of nextGroupIdsByElementId.keys()) {
          const element = previewMap.get(elementId);
          if (
            !element ||
            !element.frameId ||
            isFrameLikeElement(element) ||
            isBoundToContainer(element)
          ) {
            continue;
          }
          const frame = previewMap.get(element.frameId);
          if (!frame || !isFrameLikeElement(frame)) {
            continue;
          }

          let staysInFrame = false;
          if (element.groupIds.length > 0) {
            const outerGid = element.groupIds[element.groupIds.length - 1];
            const cacheKey = `${frame.id}:${outerGid}`;
            const cached = checkedRemainingGroups.get(cacheKey);
            if (cached !== undefined) {
              staysInFrame = cached;
            } else {
              // Lazily index all framed non-bound group members once in O(N)
              // instead of scanning `previewNonDeleted` per distinct remaining group.
              if (frameGroupMembersMap === null) {
                frameGroupMembersMap = new Map();
                for (let i = 0; i < previewNonDeleted.length; i++) {
                  const member = previewNonDeleted[i];
                  if (
                    !member.frameId ||
                    member.groupIds.length === 0 ||
                    isBoundToContainer(member)
                  ) {
                    continue;
                  }
                  for (let j = 0; j < member.groupIds.length; j++) {
                    const key = `${member.frameId}:${member.groupIds[j]}`;
                    let list = frameGroupMembersMap.get(key);
                    if (!list) {
                      list = [member];
                      frameGroupMembersMap.set(key, list);
                    } else {
                      list.push(member);
                    }
                  }
                }
              }
              const groupMembers = frameGroupMembersMap.get(cacheKey);
              if (groupMembers) {
                for (let i = 0; i < groupMembers.length; i++) {
                  if (
                    elementOverlapsWithFrame(groupMembers[i], frame, previewMap)
                  ) {
                    staysInFrame = true;
                    break;
                  }
                }
              }
              checkedRemainingGroups.set(cacheKey, staysInFrame);
            }
          } else if (isArrowElement(element)) {
            // Ungrouped arrows are evaluated after non-arrow unframing below so
            // arrows bound to unframed targets leave the frame too.
            staysInFrame = true;
          } else {
            staysInFrame = elementOverlapsWithFrame(element, frame, previewMap);
          }

          if (!staysInFrame) {
            idsToUnframe.add(element.id);
            const boundTextId = getBoundTextElementId(element);
            const boundText = boundTextId ? previewMap.get(boundTextId) : null;
            if (boundText && boundText.frameId === frame.id) {
              idsToUnframe.add(boundText.id);
            }
          }
        }

        // Re-evaluate ungrouped arrows and arrows bound to newly unframed elements
        // against post-unframe membership. Skip cloning the entire 10k Map when no
        // elements were unframed.
        const postUnframeMap =
          idsToUnframe.size > 0 ? new Map(previewMap) : previewMap;
        if (idsToUnframe.size > 0) {
          for (const id of idsToUnframe) {
            const el = postUnframeMap.get(id);
            if (el) {
              postUnframeMap.set(id, { ...el, frameId: null });
            }
          }
        }

        const candidateArrowIds = new Set<ExcalidrawElement["id"]>();
        for (const elementId of nextGroupIdsByElementId.keys()) {
          const el = postUnframeMap.get(elementId);
          if (
            el &&
            isArrowElement(el) &&
            el.frameId &&
            el.groupIds.length === 0
          ) {
            candidateArrowIds.add(el.id);
          }
        }
        for (const unframedId of idsToUnframe) {
          const el = previewMap.get(unframedId);
          for (const bound of el?.boundElements ?? []) {
            if (bound.type === "arrow") {
              const arrow = postUnframeMap.get(bound.id);
              if (
                arrow &&
                isArrowElement(arrow) &&
                arrow.frameId &&
                arrow.groupIds.length === 0
              ) {
                candidateArrowIds.add(arrow.id);
              }
            }
          }
        }

        for (const arrowId of candidateArrowIds) {
          const arrow = postUnframeMap.get(arrowId);
          if (
            !arrow ||
            !isArrowElement(arrow) ||
            !arrow.frameId ||
            arrow.locked ||
            isElementOrBoundTextLocked(arrow, postUnframeMap)
          ) {
            continue;
          }
          const frame = postUnframeMap.get(arrow.frameId);
          if (
            frame &&
            !frame.locked &&
            isFrameLikeElement(frame) &&
            !isArrowEndInFrame(arrow, frame, postUnframeMap)
          ) {
            idsToUnframe.add(arrow.id);
            const boundTextId = getBoundTextElementId(arrow);
            const boundText = boundTextId
              ? postUnframeMap.get(boundTextId)
              : null;
            if (boundText && boundText.frameId === frame.id) {
              idsToUnframe.add(boundText.id);
            }
          }
        }
      }
    }

    const hasIdsToUnframe = idsToUnframe.size > 0;
    const isLiveNoDeletedScene =
      isLiveSceneElements &&
      elements.length === liveNonDelElements.length &&
      elements.length === liveNonDelMap.size &&
      (typeof app.scene.hasInPlaceIsDeleted !== "function" ||
        !app.scene.hasInPlaceIsDeleted());
    const nextElements = elements.slice();
    let nonDeletedNextElements: readonly NonDeletedExcalidrawElement[] = [];
    const nextSelectedElements: NonDeletedExcalidrawElement[] = [];

    let sparseCloned = false;
    let updatedByOrigRef: Map<ExcalidrawElement, ExcalidrawElement> | null =
      null;
    if (
      isLiveNoDeletedScene &&
      hasWarmIndexCache &&
      (!hasIdsToUnframe || hasUniqueAllIds)
    ) {
      const extraUnframeTargets: Array<{
        index: number;
        element: OrderedExcalidrawElement;
      }> = [];
      let allExtraResolved = true;
      if (hasIdsToUnframe) {
        for (const id of idsToUnframe) {
          if (nextGroupIdsByElementId.has(id)) {
            continue;
          }
          const orig = liveNonDelMap.get(id);
          if (!orig || orig.isDeleted) {
            continue;
          }
          const idx = app.scene.getElementIndex(id);
          if (idx === -1 || elements[idx] !== orig) {
            allExtraResolved = false;
            break;
          }
          extraUnframeTargets.push({
            index: idx,
            element: orig as OrderedExcalidrawElement,
          });
        }
      }
      if (allExtraResolved) {
        updatedByOrigRef = new Map<ExcalidrawElement, ExcalidrawElement>();
        for (let t = 0; t < ungroupTargets.length; t++) {
          const target = ungroupTargets[t];
          const shouldUnframe =
            hasIdsToUnframe && idsToUnframe.has(target.element.id);
          const nextEl = newElementWith(target.element, {
            groupIds: target.nextGroupIds,
            ...(shouldUnframe ? { frameId: null } : null),
          });
          nextElements[target.index] = nextEl;
          updatedByOrigRef.set(target.element, nextEl);
        }
        for (let e = 0; e < extraUnframeTargets.length; e++) {
          const extra = extraUnframeTargets[e];
          const nextEl = newElementWith(extra.element, { frameId: null });
          nextElements[extra.index] = nextEl;
          updatedByOrigRef.set(extra.element, nextEl);
        }
        nonDeletedNextElements =
          nextElements as readonly NonDeletedExcalidrawElement[];
        const rawSelected = app.scene.getSelectedElements(appState);
        for (let i = 0; i < rawSelected.length; i++) {
          const orig = rawSelected[i];
          const liveEl = (updatedByOrigRef.get(orig) ??
            orig) as NonDeletedExcalidrawElement;
          if (!isBoundToContainer(liveEl)) {
            nextSelectedElements.push(liveEl);
          }
        }
        sparseCloned = true;
      }
    }

    if (!sparseCloned) {
      const selectedIds = appState.selectedElementIds;
      let selId0 = "";
      let selId1 = "";
      let selId2 = "";
      let selCount = 0;
      let selectedIdSet: Set<ExcalidrawElement["id"]> | null = null;
      for (const id in selectedIds) {
        if (
          Object.prototype.hasOwnProperty.call(selectedIds, id) &&
          selectedIds[id]
        ) {
          selCount++;
          if (selCount === 1) {
            selId0 = id;
            selId1 = id;
            selId2 = id;
          } else if (selCount === 2) {
            selId1 = id;
          } else if (selCount === 3) {
            selId2 = id;
          } else {
            if (selectedIdSet === null) {
              selectedIdSet = new Set<ExcalidrawElement["id"]>([
                selId0,
                selId1,
                selId2,
              ]);
            }
            selectedIdSet.add(id);
          }
        }
      }
      const nonDeletedList: NonDeletedExcalidrawElement[] = [];
      for (let i = 0; i < elements.length; i++) {
        const element = elements[i];
        if (element.isDeleted) {
          continue;
        }
        const nextGroupIds =
          element.groupIds.length > 0
            ? nextGroupIdsByElementId.get(element.id)
            : undefined;
        const shouldUnframe = hasIdsToUnframe && idsToUnframe.has(element.id);
        let nextEl: OrderedExcalidrawElement = element;
        if (nextGroupIds || shouldUnframe) {
          nextEl = newElementWith(element, {
            ...(nextGroupIds ? { groupIds: nextGroupIds } : null),
            ...(shouldUnframe ? { frameId: null } : null),
          });
          nextElements[i] = nextEl;
        }
        const liveEl = nextEl as NonDeletedExcalidrawElement;
        nonDeletedList.push(liveEl);
        if (
          selCount > 0 &&
          (selectedIdSet !== null
            ? selectedIdSet.has(liveEl.id)
            : liveEl.id === selId0 ||
              liveEl.id === selId1 ||
              liveEl.id === selId2) &&
          !isBoundToContainer(liveEl)
        ) {
          nextSelectedElements.push(liveEl);
        }
      }
      nonDeletedNextElements = nonDeletedList;
    }
    let selectionAllElements: readonly NonDeletedExcalidrawElement[] =
      nonDeletedNextElements;
    let compactSelectionMap:
      | Map<ExcalidrawElement["id"], NonDeletedExcalidrawElement>
      | undefined;

    if (sparseCloned && updatedByOrigRef !== null) {
      let hasSelectableGroup = false;
      let hasUnnormalizedLinear = false;
      const selectableGroupIds = new Set<GroupId>();
      for (let i = 0; i < nextSelectedElements.length; i++) {
        const selEl = nextSelectedElements[i];
        if (isLinearElement(selEl)) {
          const firstPt = selEl.points[0];
          if (firstPt === undefined || firstPt[0] !== 0 || firstPt[1] !== 0) {
            hasUnnormalizedLinear = true;
            break;
          }
        }
        const gids = selEl.groupIds;
        if (gids.length > 0) {
          let targetIdx = gids.length - 1;
          if (appState.editingGroupId) {
            const editingIdx = gids.indexOf(appState.editingGroupId);
            if (editingIdx > -1) {
              targetIdx = editingIdx - 1;
            }
          }
          if (targetIdx >= 0) {
            hasSelectableGroup = true;
            selectableGroupIds.add(gids[targetIdx]);
          }
        }
      }

      if (!hasUnnormalizedLinear) {
        if (!hasSelectableGroup) {
          selectionAllElements = nextSelectedElements;
          compactSelectionMap = arrayToMap(nextSelectedElements);
        } else if (liveByGroup !== null) {
          // Ungrouping only removes groupIds (never adds any or deletes
          // elements), so every live element/frame matching a remaining
          // selectable groupId in `nonDeletedNextElements` is already in
          // `liveByGroup.get(gid)` mapped through `updatedByOrigRef`.
          const compactList: NonDeletedExcalidrawElement[] = [];
          const compactMap = new Map<
            ExcalidrawElement["id"],
            NonDeletedExcalidrawElement
          >();
          for (let i = 0; i < nextSelectedElements.length; i++) {
            const el = nextSelectedElements[i];
            if (!compactMap.has(el.id)) {
              compactMap.set(el.id, el);
              compactList.push(el);
            }
          }
          let expandedUnnormalizedLinear = false;
          for (const gid of selectableGroupIds) {
            const bucket = liveByGroup.get(gid);
            if (!bucket) {
              continue;
            }
            for (let i = 0; i < bucket.length; i++) {
              const orig = bucket[i];
              if (orig.isDeleted || liveNonDelMap.get(orig.id) !== orig) {
                continue;
              }
              const liveEl = (updatedByOrigRef.get(orig) ??
                orig) as NonDeletedExcalidrawElement;
              if (isLinearElement(liveEl)) {
                const firstPt = liveEl.points[0];
                if (
                  firstPt === undefined ||
                  firstPt[0] !== 0 ||
                  firstPt[1] !== 0
                ) {
                  expandedUnnormalizedLinear = true;
                  break;
                }
              }
              if (!compactMap.has(liveEl.id)) {
                compactMap.set(liveEl.id, liveEl);
                compactList.push(liveEl);
              }
            }
            if (expandedUnnormalizedLinear) {
              break;
            }
          }
          if (!expandedUnnormalizedLinear) {
            selectionAllElements = compactList;
            compactSelectionMap = compactMap;
          }
        }
      }
    } else {
      let canUseCompactSelectionMap = true;
      for (let i = 0; i < nextSelectedElements.length; i++) {
        const selEl = nextSelectedElements[i];
        if (
          selEl.groupIds.length > 0 ||
          selEl.type === "arrow" ||
          selEl.type === "line"
        ) {
          canUseCompactSelectionMap = false;
          break;
        }
      }
      if (canUseCompactSelectionMap) {
        compactSelectionMap = arrayToMap(nextSelectedElements);
      }
    }

    const updateAppState = getSelectionStateForElements(
      nextSelectedElements,
      selectionAllElements,
      appState,
      undefined,
      compactSelectionMap,
    );

    return {
      appState: { ...appState, ...updateAppState },
      elements: nextElements,
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  keyTest: (event) =>
    event.shiftKey &&
    event[KEYS.CTRL_OR_CMD] &&
    event.key === KEYS.G.toUpperCase(),
  predicate: (elements, appState, _?, app?) =>
    canUngroup(elements, appState, app),

  PanelComponent: ({ elements, appState, updateData, app }) => (
    <IconButton
      type="button"
      hidden={!canUngroup(elements, appState, app)}
      icon={<UngroupIcon theme={appState.theme} />}
      onClick={() => updateData(null)}
      title={`${t("labels.ungroup")} — ${getShortcutKey("CtrlOrCmd+Shift+G")}`}
      aria-label={t("labels.ungroup")}
      visible={
        elements === app.scene.getElementsIncludingDeleted()
          ? isSomeElementSelected(
              app.scene.getNonDeletedElements(),
              appState,
              app.scene.getNonDeletedElementsMap(),
            )
          : isSomeElementSelected(getNonDeletedElements(elements), appState)
      }
    ></IconButton>
  ),
});
