import {
  getBoundTextElement,
  getBoundTextElementId,
  getNonDeletedElements,
  isArrowElement,
  isBoundToContainer,
  isFrameLikeElement,
  newElementWith,
} from "@excalidraw/element";

import {
  elementOverlapsWithFrame,
  frameAndChildrenSelectedTogether,
  getFrameChildren,
  getRootElements,
  isArrowEndInFrame,
} from "@excalidraw/element";

import { KEYS, randomId, arrayToMap } from "@excalidraw/common";

import {
  getSelectedGroupIds,
  selectGroup,
  getElementsInGroup,
  addToGroup,
  removeFromSelectedGroups,
  isElementInGroup,
} from "@excalidraw/element";

import { syncMovedIndices } from "@excalidraw/element";

import { CaptureUpdateAction } from "@excalidraw/element";

import type {
  ExcalidrawElement,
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

const enableActionGroup = (appState: UIAppState, app: AppClassProperties) => {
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

  for (const element of selectedElements) {
    if (isElementOrBoundTextLocked(element, elementsMap)) {
      return false;
    }
    if (
      isFrameLikeElement(element) &&
      getFrameChildren(elementsMap, element.id).some(
        (child) =>
          !child.isDeleted && isElementOrBoundTextLocked(child, elementsMap),
      )
    ) {
      return false;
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
    if (!enableActionGroup(appState, app)) {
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
    // if everything is already grouped into 1 group, there is nothing to do
    const selectedGroupIds = getSelectedGroupIds(appState);
    if (selectedGroupIds.length === 1) {
      const selectedGroupId = selectedGroupIds[0];
      const elementIdsInGroup = new Set(
        getElementsInGroup(elements, selectedGroupId).map(
          (element) => element.id,
        ),
      );
      const selectedElementIds = new Set(
        selectedElements.map((element) => element.id),
      );
      const combinedSet = new Set([
        ...Array.from(elementIdsInGroup),
        ...Array.from(selectedElementIds),
      ]);
      if (combinedSet.size === elementIdsInGroup.size) {
        // no incremental ids in the selected ids
        return {
          appState,
          elements,
          captureUpdate: CaptureUpdateAction.EVENTUALLY,
        };
      }
    }

    let nextElements = [...elements];

    // this includes the case where we are grouping elements inside a frame
    // and elements outside that frame
    const groupingElementsFromDifferentFrames =
      new Set(selectedElements.map((element) => element.frameId)).size > 1;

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
    const selectElementIds = arrayToMap(selectedElements);

    nextElements = nextElements.map((element) => {
      const shouldGroup = Boolean(selectElementIds.get(element.id));
      const shouldUnframe = unframeElementIds.has(element.id);
      if (!shouldGroup && !shouldUnframe) {
        return element;
      }
      return newElementWith(element, {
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
      });
    });

    // Keep the z-order within the group the same and move the group to the
    // z-level of its highest element, while keeping populated frames contiguous
    // with their children and never wedging unframed groups inside other frames.
    const elementsInGroup = getElementsInGroup(
      nextElements,
      newGroupId,
    ) as OrderedExcalidrawElement[];
    if (elementsInGroup.length === 0) {
      return {
        appState,
        elements,
        captureUpdate: CaptureUpdateAction.EVENTUALLY,
      };
    }

    const groupedFrameIds = new Set<string>();
    for (const element of elementsInGroup) {
      if (isFrameLikeElement(element)) {
        groupedFrameIds.add(element.id);
      }
    }

    const groupedFrameChildren = new Map<string, OrderedExcalidrawElement[]>();
    if (groupedFrameIds.size > 0) {
      for (const element of nextElements) {
        if (
          element.frameId &&
          groupedFrameIds.has(element.frameId) &&
          !isElementInGroup(element, newGroupId)
        ) {
          const children = groupedFrameChildren.get(element.frameId) ?? [];
          children.push({ ...element } as OrderedExcalidrawElement);
          groupedFrameChildren.set(element.frameId, children);
        }
      }
    }

    // Emit each grouped frame's children immediately before their frame so
    // populated frames stay contiguous with their children as an atomic unit.
    const movedElements: OrderedExcalidrawElement[] = [];
    for (const element of elementsInGroup) {
      if (isFrameLikeElement(element)) {
        const children = groupedFrameChildren.get(element.id);
        if (children) {
          movedElements.push(...children);
        }
      }
      movedElements.push(element);
    }

    const movedElementIds = new Set(movedElements.map((el) => el.id));
    const lastElementInGroup = elementsInGroup[elementsInGroup.length - 1];
    const lastGroupElementIndex = nextElements.lastIndexOf(lastElementInGroup);

    const remainingElements: OrderedExcalidrawElement[] = [];
    let insertionIndex = 0;
    for (let i = 0; i < nextElements.length; i++) {
      const element = nextElements[i] as OrderedExcalidrawElement;
      if (!movedElementIds.has(element.id)) {
        remainingElements.push(element);
      }
      if (i === lastGroupElementIndex) {
        insertionIndex = remainingElements.length;
      }
    }

    const commonGroupFrameId =
      !groupingElementsFromDifferentFrames &&
      elementsInGroup[0].frameId !== null &&
      elementsInGroup.every(
        (element) => element.frameId === elementsInGroup[0].frameId,
      )
        ? elementsInGroup[0].frameId
        : null;

    if (commonGroupFrameId === null && remainingElements.length > 0) {
      const frameRanges = new Map<string, { start: number; end: number }>();
      for (let i = 0; i < remainingElements.length; i++) {
        const element = remainingElements[i];
        if (element.isDeleted) {
          continue;
        }
        const fid = isFrameLikeElement(element) ? element.id : element.frameId;
        if (!fid) {
          continue;
        }
        const range = frameRanges.get(fid);
        if (range) {
          range.end = i;
        } else {
          frameRanges.set(fid, { start: i, end: i });
        }
      }

      const lastElementSourceFrameId =
        sourceFrameIdByElementId.get(lastElementInGroup.id) ?? null;

      let advanced = true;
      while (advanced) {
        advanced = false;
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

    const reorderedElements = syncMovedIndices(
      [
        ...remainingElements.slice(0, insertionIndex),
        ...movedElements,
        ...remainingElements.slice(insertionIndex),
      ],
      arrayToMap(movedElements),
    );

    return {
      appState: {
        ...appState,
        ...selectGroup(
          newGroupId,
          { ...appState, selectedGroupIds: {} },
          getNonDeletedElements(reorderedElements),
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
      visible={isSomeElementSelected(getNonDeletedElements(elements), appState)}
    ></IconButton>
  ),
});

const canUngroup = (
  elements: readonly ExcalidrawElement[],
  appState: UIAppState,
) => {
  if (appState.viewModeEnabled) {
    return false;
  }
  const groupIds = getSelectedGroupIds(appState);
  if (groupIds.length === 0) {
    return false;
  }
  const groupIdSet = new Set(groupIds);
  const elementsMap = arrayToMap(elements);
  for (const element of elements) {
    if (
      !element.isDeleted &&
      element.groupIds.some((gid) => groupIdSet.has(gid)) &&
      isElementOrBoundTextLocked(element, elementsMap)
    ) {
      return false;
    }
  }
  return true;
};

export const actionUngroup = register({
  name: "ungroup",
  label: "labels.ungroup",
  icon: (appState) => <UngroupIcon theme={appState.theme} />,
  trackEvent: { category: "element" },
  perform: (elements, appState) => {
    if (!canUngroup(elements, appState)) {
      return false;
    }

    const nextGroupIdsByElementId = new Map<
      ExcalidrawElement["id"],
      readonly ExcalidrawElement["groupIds"][number][]
    >();
    const previewElements: ExcalidrawElement[] = elements.map((element) => {
      if (element.isDeleted) {
        return element;
      }
      const nextGroupIds = removeFromSelectedGroups(
        element.groupIds,
        appState.selectedGroupIds,
      );
      if (nextGroupIds.length === element.groupIds.length) {
        return element;
      }
      nextGroupIdsByElementId.set(element.id, nextGroupIds);
      return {
        ...element,
        groupIds: nextGroupIds,
      };
    });

    if (nextGroupIdsByElementId.size === 0) {
      return {
        appState,
        elements,
        captureUpdate: CaptureUpdateAction.EVENTUALLY,
      };
    }

    // Re-evaluate frame membership ONLY for ungrouped elements already in a
    // live frame (never hijacking unframed overlays or mutating untouched
    // siblings / deleted tombstones).
    const previewNonDeleted = getNonDeletedElements(previewElements);
    const previewMap = arrayToMap(previewNonDeleted);
    const idsToUnframe = new Set<ExcalidrawElement["id"]>();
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
          const groupMembers = getElementsInGroup(
            previewNonDeleted,
            outerGid,
          ).filter(
            (member) =>
              member.frameId === frame.id && !isBoundToContainer(member),
          );
          staysInFrame = groupMembers.some((member) =>
            elementOverlapsWithFrame(member, frame, previewMap),
          );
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
    // against post-unframe membership.
    const postUnframeMap = new Map(previewMap);
    for (const id of idsToUnframe) {
      const el = postUnframeMap.get(id);
      if (el) {
        postUnframeMap.set(id, { ...el, frameId: null });
      }
    }

    const candidateArrowIds = new Set<ExcalidrawElement["id"]>();
    for (const elementId of nextGroupIdsByElementId.keys()) {
      const el = postUnframeMap.get(elementId);
      if (el && isArrowElement(el) && el.frameId && el.groupIds.length === 0) {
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
        const boundText = boundTextId ? postUnframeMap.get(boundTextId) : null;
        if (boundText && boundText.frameId === frame.id) {
          idsToUnframe.add(boundText.id);
        }
      }
    }

    const nextElements = elements.map((element) => {
      if (element.isDeleted) {
        return element;
      }
      const nextGroupIds = nextGroupIdsByElementId.get(element.id);
      const shouldUnframe = idsToUnframe.has(element.id);
      if (!nextGroupIds && !shouldUnframe) {
        return element;
      }
      return newElementWith(element, {
        ...(nextGroupIds ? { groupIds: nextGroupIds } : null),
        ...(shouldUnframe ? { frameId: null } : null),
      });
    });

    const nonDeletedNextElements = getNonDeletedElements(nextElements);
    const nextSelectedElements = nonDeletedNextElements.filter(
      (element) =>
        appState.selectedElementIds[element.id] && !isBoundToContainer(element),
    );
    const updateAppState = getSelectionStateForElements(
      nextSelectedElements,
      nonDeletedNextElements,
      appState,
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
  predicate: (elements, appState) => canUngroup(elements, appState),

  PanelComponent: ({ elements, appState, updateData }) => (
    <IconButton
      type="button"
      hidden={!canUngroup(elements, appState)}
      icon={<UngroupIcon theme={appState.theme} />}
      onClick={() => updateData(null)}
      title={`${t("labels.ungroup")} — ${getShortcutKey("CtrlOrCmd+Shift+G")}`}
      aria-label={t("labels.ungroup")}
      visible={isSomeElementSelected(getNonDeletedElements(elements), appState)}
    ></IconButton>
  ),
});
