import {
  ORIG_ID,
  randomId,
  randomInteger,
  arrayToMap,
  castArray,
  getUpdatedTimestamp,
  isTestEnv,
} from "@excalidraw/common";

import type { Mutable } from "@excalidraw/common/utility-types";

import type { AppState } from "@excalidraw/excalidraw/types";

import {
  getNewGroupIdsForDuplication,
  getSelectedGroupForElement,
} from "./groups";

import { bindElementsToFramesAfterDuplication } from "./frame";

import { normalizeElementOrder } from "./sortElements";

import { bumpVersion } from "./mutateElement";

import {
  hasBoundTextElement,
  isArrowElement,
  isBoundToContainer,
  isFrameLikeElement,
} from "./typeChecks";

import { getBoundTextElementId, getContainerElement } from "./textElement";

import { fixDuplicatedBindingsAfterDuplication } from "./binding";

import { ShapeCache } from "./shape";

import { isNonDeletedElement } from ".";

import type { ElementUpdate } from "./mutateElement";

import type {
  ElementsMap,
  ExcalidrawArrowElement,
  ExcalidrawElement,
  GroupId,
  NonDeletedExcalidrawElement,
  NonDeletedSceneElementsMap,
} from "./types";

/**
 * Lookups supplied to the host's `props.onDuplicate`, covering just the
 * elements taking part in the duplication.
 */
export type OnDuplicateData = {
  /** the duplicates, by their id */
  duplicateElements: ReadonlyMap<ExcalidrawElement["id"], ExcalidrawElement>;
  /**
   * The elements the duplicates were made from, by their id.
   *
   * On paste and library insert these are the inserted elements, which aren't
   * part of the scene (though they may share ids with the scene elements they
   * were copied from).
   */
  originalElements: ReadonlyMap<ExcalidrawElement["id"], ExcalidrawElement>;
  /**
   * id of an original -> id of its duplicate (e.g. to remap element ids you
   * keep in `customData`, which the duplicate copied from its original)
   */
  origIdToDuplicateId: ReadonlyMap<
    ExcalidrawElement["id"],
    ExcalidrawElement["id"]
  >;
  /**
   * id of a duplicate -> id of its original (e.g. to look up the original in
   * `originalElements` while modifying the duplicate)
   */
  duplicateIdToOrigId: ReadonlyMap<
    ExcalidrawElement["id"],
    ExcalidrawElement["id"]
  >;
};

/**
 * Duplicate an element, often used in the alt-drag operation.
 * Note that this method has gotten a bit complicated since the
 * introduction of gruoping/ungrouping elements.
 * @param editingGroupId The current group being edited. The new
 *                       element will inherit this group and its
 *                       parents.
 * @param groupIdMapForOperation A Map that maps old group IDs to
 *                               duplicated ones. If you are duplicating
 *                               multiple elements at once, share this map
 *                               amongst all of them
 * @param element Element to duplicate
 */
export const duplicateElement = <TElement extends ExcalidrawElement>(
  editingGroupId: AppState["editingGroupId"],
  groupIdMapForOperation: Map<GroupId, GroupId>,
  element: TElement,
  randomizeSeed?: boolean,
): Readonly<TElement> => {
  const copy = deepCopyElement(element);

  if (isTestEnv()) {
    __test__defineOrigId(copy, element.id);
  }

  copy.id = randomId();
  copy.updated = getUpdatedTimestamp();
  copy.created = copy.updated;
  if (randomizeSeed) {
    copy.seed = randomInteger();
    bumpVersion(copy);
  }

  copy.groupIds = getNewGroupIdsForDuplication(
    copy.groupIds,
    editingGroupId,
    (groupId) => {
      if (!groupIdMapForOperation.has(groupId)) {
        groupIdMapForOperation.set(groupId, randomId());
      }
      return groupIdMapForOperation.get(groupId)!;
    },
  );
  return copy;
};

export const duplicateElements = (
  opts: {
    elements: readonly ExcalidrawElement[];
    /**
     * Optional precomputed map matching `opts.elements` (e.g.
     * `scene.getElementsMapIncludingDeleted()` when `opts.elements` includes
     * deleted elements).
     */
    elementsMap?: ElementsMap;
    randomizeSeed?: boolean;
    overrides?: (data: {
      duplicateElement: ExcalidrawElement;
      origElement: ExcalidrawElement;
      origIdToDuplicateId: Map<
        ExcalidrawElement["id"],
        ExcalidrawElement["id"]
      >;
    }) => Partial<ExcalidrawElement>;
  } & (
    | {
        /**
         * Duplicates all elements in array.
         *
         * Use this when programmaticaly duplicating elements, without direct
         * user interaction.
         */
        type: "everything";
        // TODO remove/review this once we add frame children order migration
        // and invariant checks
        preserveFrameChildrenOrder?: boolean;
      }
    | {
        /**
         * Duplicates specified elements and inserts them back into the array
         * in specified order.
         *
         * Use this when duplicating Scene elements, during user interaction
         * such as alt-drag or on duplicate action.
         */
        type: "in-place";
        idsOfElementsToDuplicate: Map<
          ExcalidrawElement["id"],
          ExcalidrawElement
        >;
        appState: {
          editingGroupId: AppState["editingGroupId"];
          selectedGroupIds: AppState["selectedGroupIds"];
        };
      }
  ),
) => {
  let { elements } = opts;

  const appState =
    "appState" in opts
      ? opts.appState
      : ({
          editingGroupId: null,
          selectedGroupIds: {},
        } as const);

  // Ids of elements that have already been processed so we don't push them
  // into the array twice if we end up backtracking when retrieving
  // discontiguous group of elements (can happen due to a bug, or in edge
  // cases such as a group containing deleted elements which were not selected).
  //
  // This is not enough to prevent duplicates, so we do a second loop afterwards
  // to remove them.
  //
  // For convenience we mark even the newly created ones even though we don't
  // loop over them.
  const processedIds = new Map<ExcalidrawElement["id"], true>();
  const groupIdMap = new Map();
  const duplicatedElements: NonDeletedExcalidrawElement[] = [];
  const origElements: ExcalidrawElement[] = [];
  const origIdToDuplicateId = new Map<
    ExcalidrawElement["id"],
    ExcalidrawElement["id"]
  >();
  const duplicateIdToOrigId = new Map<
    ExcalidrawElement["id"],
    ExcalidrawElement["id"]
  >();
  const duplicateElementsMap = new Map<string, NonDeletedExcalidrawElement>();
  const origElementsMap = new Map<ExcalidrawElement["id"], ExcalidrawElement>();
  const _idsOfElementsToDuplicate = new Map<
    ExcalidrawElement["id"],
    ExcalidrawElement
  >();
  let selectedGroupIdSet: Set<GroupId> | null = null;
  let hasFrameInRequestedTargets = false;
  if (opts.type === "in-place") {
    for (const [id, el] of opts.idsOfElementsToDuplicate.entries()) {
      if (isNonDeletedElement(el)) {
        _idsOfElementsToDuplicate.set(id, el);
        if (isFrameLikeElement(el)) {
          hasFrameInRequestedTargets = true;
        }
      }
    }
    const selectedGroupIds = opts.appState.selectedGroupIds;
    for (const groupId in selectedGroupIds) {
      if (
        groupId !== opts.appState.editingGroupId &&
        Object.prototype.hasOwnProperty.call(selectedGroupIds, groupId) &&
        selectedGroupIds[groupId]
      ) {
        if (selectedGroupIdSet === null) {
          selectedGroupIdSet = new Set();
        }
        selectedGroupIdSet.add(groupId);
      }
    }
  }

  const preserveFrameChildrenOrder =
    opts.type === "everything" && opts.preserveFrameChildrenOrder;

  const origInputElements = elements;
  const frameIdsToDuplicate = new Set<ExcalidrawElement["id"]>();
  const origIndexById = new Map<ExcalidrawElement["id"], number>();
  const lastLiveIndexById = new Map<ExcalidrawElement["id"], number>();
  const lastLiveBoundTextIndexByContainerId = new Map<
    ExcalidrawElement["id"],
    number
  >();
  const liveElementsByGroupId = new Map<
    GroupId,
    NonDeletedExcalidrawElement[]
  >();
  const liveFrameChildrenByFrameId = new Map<
    ExcalidrawElement["id"],
    NonDeletedExcalidrawElement[]
  >();

  let elementsMap: ElementsMap | null = opts.elementsMap ?? null;
  let fastCandidateIndices: number[] | null = null;

  // Fast path for ungrouped, non-frame in-place duplication (the common Ctrl+D /
  // Alt-drag case): collect only indices & lookup entries for the K targeted
  // elements (and their containers / bound texts) in one pass, avoiding 30k+
  // Map insertions and a 10k main loop on large canvases.
  if (
    opts.type === "in-place" &&
    selectedGroupIdSet === null &&
    !hasFrameInRequestedTargets
  ) {
    elements = normalizeElementOrder(elements);
    const candidateIndices: number[] = [];
    const relevantIds = new Set<ExcalidrawElement["id"]>();
    for (const [id, el] of _idsOfElementsToDuplicate.entries()) {
      relevantIds.add(id);
      if (isBoundToContainer(el)) {
        relevantIds.add(el.containerId);
      }
      if (hasBoundTextElement(el)) {
        const boundTextId = getBoundTextElementId(el);
        if (boundTextId) {
          relevantIds.add(boundTextId);
        }
      }
    }

    const canPopulateLocalMapFromNormalized =
      elementsMap === null && elements === origInputElements;
    const localElementsMap: Map<
      ExcalidrawElement["id"],
      ExcalidrawElement
    > | null = canPopulateLocalMapFromNormalized ? new Map() : null;

    let fastPathValid = true;
    if (relevantIds.size > 0) {
      for (let i = 0; i < elements.length; i++) {
        const el = elements[i];
        if (!relevantIds.has(el.id)) {
          if (
            isNonDeletedElement(el) &&
            "containerId" in el &&
            el.containerId &&
            _idsOfElementsToDuplicate.has(el.containerId)
          ) {
            lastLiveBoundTextIndexByContainerId.set(el.containerId, i);
            if (localElementsMap !== null) {
              localElementsMap.set(el.id, el);
            }
          }
          continue;
        }

        if (isNonDeletedElement(el) && _idsOfElementsToDuplicate.has(el.id)) {
          if (isFrameLikeElement(el)) {
            fastPathValid = false;
            break;
          }
          if (isBoundToContainer(el) && !relevantIds.has(el.containerId)) {
            fastPathValid = false;
            break;
          }
          if (hasBoundTextElement(el)) {
            const boundTextId = getBoundTextElementId(el);
            if (boundTextId && !relevantIds.has(boundTextId)) {
              fastPathValid = false;
              break;
            }
          }
          candidateIndices.push(i);
        }

        origIndexById.set(el.id, i);
        if (isNonDeletedElement(el)) {
          lastLiveIndexById.set(el.id, i);
          if ("containerId" in el && el.containerId) {
            lastLiveBoundTextIndexByContainerId.set(el.containerId, i);
          }
        }
        if (localElementsMap !== null) {
          localElementsMap.set(el.id, el);
        }
      }
    }

    if (fastPathValid) {
      fastCandidateIndices = candidateIndices;
      if (elementsMap === null) {
        if (localElementsMap !== null) {
          elementsMap = localElementsMap as ElementsMap;
        } else if (relevantIds.size > 0) {
          const preNormMap = new Map<
            ExcalidrawElement["id"],
            ExcalidrawElement
          >();
          for (let i = 0; i < origInputElements.length; i++) {
            const el = origInputElements[i];
            if (relevantIds.has(el.id)) {
              preNormMap.set(el.id, el);
            }
          }
          elementsMap = preNormMap as ElementsMap;
        } else {
          elementsMap = new Map() as ElementsMap;
        }
      }
    } else {
      origIndexById.clear();
      lastLiveIndexById.clear();
      lastLiveBoundTextIndexByContainerId.clear();
      elements = origInputElements;
    }
  }

  if (fastCandidateIndices === null) {
    if (elementsMap === null) {
      elementsMap = arrayToMap(elements) as ElementsMap;
    }

    for (let i = 0; i < elements.length; i++) {
      const el = elements[i];
      if (!isNonDeletedElement(el)) {
        continue;
      }
      if (opts.type === "everything") {
        _idsOfElementsToDuplicate.set(el.id, el);
      } else if (selectedGroupIdSet !== null && el.groupIds?.length) {
        for (let g = 0; g < el.groupIds.length; g++) {
          if (selectedGroupIdSet.has(el.groupIds[g])) {
            _idsOfElementsToDuplicate.set(el.id, el);
            break;
          }
        }
      }
      if (isFrameLikeElement(el) && _idsOfElementsToDuplicate.has(el.id)) {
        frameIdsToDuplicate.add(el.id);
      }
    }

    elements = normalizeElementOrder(elements);

    for (let i = 0; i < elements.length; i++) {
      const el = elements[i];
      origIndexById.set(el.id, i);
      if (!isNonDeletedElement(el)) {
        continue;
      }
      lastLiveIndexById.set(el.id, i);
      if ("containerId" in el && el.containerId) {
        lastLiveBoundTextIndexByContainerId.set(el.containerId, i);
      }
      if (selectedGroupIdSet !== null && el.groupIds.length > 0) {
        for (let g = 0; g < el.groupIds.length; g++) {
          const gid = el.groupIds[g];
          if (gid !== appState.editingGroupId && selectedGroupIdSet.has(gid)) {
            let bucket = liveElementsByGroupId.get(gid);
            if (!bucket) {
              bucket = [];
              liveElementsByGroupId.set(gid, bucket);
            }
            if (bucket[bucket.length - 1] !== el) {
              bucket.push(el);
            }
          }
        }
      }
      if (
        !preserveFrameChildrenOrder &&
        el.frameId &&
        frameIdsToDuplicate.has(el.frameId)
      ) {
        let children = liveFrameChildrenByFrameId.get(el.frameId);
        if (!children) {
          children = [];
          liveFrameChildrenByFrameId.set(el.frameId, children);
        }
        children.push(el);
      }
    }
  }

  if (elementsMap === null) {
    elementsMap = arrayToMap(elements) as ElementsMap;
  }
  const resolvedElementsMap: ElementsMap = elementsMap;

  // helper functions
  // -------------------------------------------------------------------------

  // Used for the heavy lifing of copying a single element, a group of elements
  // an element with bound text etc.
  const copyElements = <T extends ExcalidrawElement | ExcalidrawElement[]>(
    element: T,
  ): T extends ExcalidrawElement[]
    ? ExcalidrawElement[]
    : ExcalidrawElement | null => {
    const elementsToCopy = castArray(element);

    const _newElements: ExcalidrawElement[] = [];
    for (let i = 0; i < elementsToCopy.length; i++) {
      const el = elementsToCopy[i];
      if (processedIds.has(el.id)) {
        continue;
      }

      processedIds.set(el.id, true);

      // SAFETY: this should never happen, but we
      // want to make sure we log it if it does
      if (!isNonDeletedElement(el)) {
        console.error(
          "[NONDELETED][INVARIANT] Element to duplicate should be non-deleted",
        );
        continue;
      }

      const newElement = duplicateElement(
        appState.editingGroupId,
        groupIdMap,
        el,
        opts.randomizeSeed,
      ) as NonDeletedExcalidrawElement;

      processedIds.set(newElement.id, true);

      duplicateElementsMap.set(newElement.id, newElement);
      origElementsMap.set(el.id, el);
      origIdToDuplicateId.set(el.id, newElement.id);
      duplicateIdToOrigId.set(newElement.id, el.id);

      origElements.push(el);
      duplicatedElements.push(newElement);

      _newElements.push(newElement);
    }

    return (
      Array.isArray(element) ? _newElements : _newElements[0] || null
    ) as T extends ExcalidrawElement[]
      ? ExcalidrawElement[]
      : ExcalidrawElement | null;
  };

  // Deferred O(1) insertion queue keyed by original element index (-1 for leading).
  // Emitted in LIFO order per anchor to match repeated `splice(idx + 1, 0, ...)`.
  const insertionsAfterIndex = new Map<number, ExcalidrawElement[][]>();
  let totalInsertedCount = 0;
  const recordInsertionAfterIndex = (
    origIndex: number,
    inserted: ExcalidrawElement | null | ExcalidrawElement[],
  ) => {
    if (!inserted) {
      return;
    }
    const batch = Array.isArray(inserted) ? inserted : [inserted];
    if (batch.length === 0) {
      return;
    }
    const key =
      origIndex < -1
        ? -1
        : origIndex > elements.length - 1
        ? elements.length - 1
        : origIndex;
    let batches = insertionsAfterIndex.get(key);
    if (!batches) {
      batches = [];
      insertionsAfterIndex.set(key, batches);
    }
    batches.push(batch);
    totalInsertedCount += batch.length;
  };

  const getMaxLiveIndex = (list: readonly ExcalidrawElement[]): number => {
    let maxIdx = -1;
    for (let j = 0; j < list.length; j++) {
      const idx = lastLiveIndexById.get(list[j].id);
      if (idx !== undefined && idx > maxIdx) {
        maxIdx = idx;
      }
    }
    return maxIdx;
  };

  const getLiveBoundTextElement = (element: ExcalidrawElement) => {
    const boundTextId = getBoundTextElementId(element);
    if (!boundTextId) {
      return null;
    }
    const boundText = resolvedElementsMap.get(boundTextId);
    return boundText &&
      isNonDeletedElement(boundText) &&
      isBoundToContainer(boundText) &&
      boundText.containerId === element.id
      ? boundText
      : null;
  };

  const getLiveFrameElements = (frame: ExcalidrawElement) => {
    const result: ExcalidrawElement[] = [];
    const seen = new Set<ExcalidrawElement["id"]>();
    const frameChildren = liveFrameChildrenByFrameId.get(frame.id);
    if (frameChildren) {
      for (let j = 0; j < frameChildren.length; j++) {
        const child = frameChildren[j];
        if (seen.has(child.id)) {
          continue;
        }
        seen.add(child.id);
        result.push(child);
        const boundText = getLiveBoundTextElement(child);
        if (boundText && !seen.has(boundText.id)) {
          seen.add(boundText.id);
          result.push(boundText);
        }
      }
    }
    result.push(frame);
    return result;
  };

  // main
  // ---------------------------------------------------------------------------

  const mainLoopCount =
    fastCandidateIndices !== null
      ? fastCandidateIndices.length
      : elements.length;
  for (let loopIdx = 0; loopIdx < mainLoopCount; loopIdx++) {
    const element =
      fastCandidateIndices !== null
        ? elements[fastCandidateIndices[loopIdx]]
        : elements[loopIdx];
    if (!isNonDeletedElement(element) || processedIds.has(element.id)) {
      continue;
    }

    if (
      fastCandidateIndices === null &&
      !_idsOfElementsToDuplicate.has(element.id)
    ) {
      continue;
    }

    // groups
    // -------------------------------------------------------------------------

    const groupId = getSelectedGroupForElement(appState, element);
    if (groupId) {
      const groupMembers = liveElementsByGroupId.get(groupId) ?? [];
      const groupElements: ExcalidrawElement[] = [];
      for (let m = 0; m < groupMembers.length; m++) {
        const el = groupMembers[m];
        if (isFrameLikeElement(el) && !preserveFrameChildrenOrder) {
          const frameEls = getLiveFrameElements(el);
          for (let f = 0; f < frameEls.length; f++) {
            groupElements.push(frameEls[f]);
          }
        } else {
          groupElements.push(el);
          if (hasBoundTextElement(el)) {
            const boundText = getLiveBoundTextElement(el);
            if (boundText) {
              groupElements.push(boundText);
            }
          }
        }
      }

      const targetIndex = getMaxLiveIndex(groupElements);
      recordInsertionAfterIndex(targetIndex, copyElements(groupElements));
      continue;
    }

    // frame duplication
    // -------------------------------------------------------------------------

    if (!preserveFrameChildrenOrder) {
      if (element.frameId && frameIdsToDuplicate.has(element.frameId)) {
        continue;
      }
      if (isBoundToContainer(element)) {
        const container = getContainerElement(element, resolvedElementsMap);
        if (
          container &&
          isNonDeletedElement(container) &&
          container.frameId &&
          frameIdsToDuplicate.has(container.frameId)
        ) {
          continue;
        }
      }
    }

    if (isFrameLikeElement(element)) {
      const frameId = element.id;

      if (preserveFrameChildrenOrder) {
        recordInsertionAfterIndex(
          origIndexById.get(frameId) ?? -1,
          copyElements(element),
        );
        continue;
      }

      const frameElements = getLiveFrameElements(element);
      const targetIndex = getMaxLiveIndex(frameElements);

      recordInsertionAfterIndex(targetIndex, copyElements(frameElements));
      continue;
    }

    // text container
    // -------------------------------------------------------------------------

    if (hasBoundTextElement(element)) {
      const boundTextElement = getLiveBoundTextElement(element);
      const selfIdx = lastLiveIndexById.get(element.id) ?? -1;
      const boundTextIdx =
        lastLiveBoundTextIndexByContainerId.get(element.id) ?? -1;
      const targetIndex = selfIdx > boundTextIdx ? selfIdx : boundTextIdx;

      if (boundTextElement) {
        recordInsertionAfterIndex(
          targetIndex,
          copyElements([element, boundTextElement]),
        );
      } else {
        recordInsertionAfterIndex(targetIndex, copyElements(element));
      }

      continue;
    }

    if (isBoundToContainer(element)) {
      const container = getContainerElement(element, resolvedElementsMap);
      const selfIdx = lastLiveIndexById.get(element.id) ?? -1;
      const containerIdx =
        container !== null ? lastLiveIndexById.get(container.id) ?? -1 : -1;
      const targetIndex = selfIdx > containerIdx ? selfIdx : containerIdx;

      if (container && isNonDeletedElement(container)) {
        recordInsertionAfterIndex(
          targetIndex,
          copyElements([container, element]),
        );
      } else {
        recordInsertionAfterIndex(targetIndex, copyElements(element));
      }

      continue;
    }

    // default duplication (regular elements)
    // -------------------------------------------------------------------------

    recordInsertionAfterIndex(
      origIndexById.get(element.id) ?? -1,
      copyElements(element),
    );
  }

  let elementsWithDuplicates: ExcalidrawElement[];
  if (insertionsAfterIndex.size === 0) {
    elementsWithDuplicates = elements.slice();
  } else if (insertionsAfterIndex.size <= 64) {
    elementsWithDuplicates = new Array<ExcalidrawElement>(
      elements.length + totalInsertedCount,
    );
    let writeIdx = 0;
    const anchors: number[] = [];
    for (const anchor of insertionsAfterIndex.keys()) {
      if (anchor >= 0) {
        anchors.push(anchor);
      }
    }
    if (anchors.length > 1) {
      anchors.sort((a, b) => a - b);
    }

    const leadingBatches = insertionsAfterIndex.get(-1);
    if (leadingBatches) {
      for (let b = leadingBatches.length - 1; b >= 0; b--) {
        const batch = leadingBatches[b];
        for (let j = 0; j < batch.length; j++) {
          elementsWithDuplicates[writeIdx++] = batch[j];
        }
      }
    }

    let readIdx = 0;
    for (let a = 0; a < anchors.length; a++) {
      const anchor = anchors[a];
      while (readIdx <= anchor) {
        elementsWithDuplicates[writeIdx++] = elements[readIdx++];
      }
      const batches = insertionsAfterIndex.get(anchor)!;
      for (let b = batches.length - 1; b >= 0; b--) {
        const batch = batches[b];
        for (let j = 0; j < batch.length; j++) {
          elementsWithDuplicates[writeIdx++] = batch[j];
        }
      }
    }
    while (readIdx < elements.length) {
      elementsWithDuplicates[writeIdx++] = elements[readIdx++];
    }
  } else {
    elementsWithDuplicates = new Array<ExcalidrawElement>(
      elements.length + totalInsertedCount,
    );
    let writeIdx = 0;
    const leadingBatches = insertionsAfterIndex.get(-1);
    if (leadingBatches) {
      for (let b = leadingBatches.length - 1; b >= 0; b--) {
        const batch = leadingBatches[b];
        for (let j = 0; j < batch.length; j++) {
          elementsWithDuplicates[writeIdx++] = batch[j];
        }
      }
    }
    for (let i = 0; i < elements.length; i++) {
      elementsWithDuplicates[writeIdx++] = elements[i];
      const batches = insertionsAfterIndex.get(i);
      if (batches) {
        for (let b = batches.length - 1; b >= 0; b--) {
          const batch = batches[b];
          for (let j = 0; j < batch.length; j++) {
            elementsWithDuplicates[writeIdx++] = batch[j];
          }
        }
      }
    }
  }

  // ---------------------------------------------------------------------------

  fixDuplicatedBindingsAfterDuplication(
    duplicatedElements,
    origIdToDuplicateId,
    duplicateElementsMap as NonDeletedSceneElementsMap,
  );

  bindElementsToFramesAfterDuplication(
    elementsWithDuplicates,
    origElements,
    origIdToDuplicateId,
  );

  if (opts.overrides) {
    for (const duplicateElement of duplicatedElements) {
      const origElement = origElementsMap.get(
        duplicateIdToOrigId.get(duplicateElement.id)!,
      );
      if (origElement) {
        Object.assign(
          duplicateElement,
          opts.overrides({
            duplicateElement,
            origElement,
            origIdToDuplicateId,
          }),
        );
      }
    }
  }

  return {
    duplicatedElements,
    duplicateElementsMap,
    origElementsMap,
    elementsWithDuplicates,
    origIdToDuplicateId,
    duplicateIdToOrigId,
  };
};

/**
 * Folds the elements returned by the host (`props.onDuplicate`) back into the
 * duplicates the editor created, so that everything that follows (frame
 * assignment, bound text redraw, selection, alt-drag handover) can keep
 * working with the editor's own objects, whether the host mutated the
 * duplicates or returned new objects for them.
 *
 * - A returned element with a duplicate's id is shallow-merged into that
 *   duplicate, which takes its place in the returned array. Properties the
 *   host omits are kept, so that a partial element can't invalidate the
 *   duplicate. Safe only because the duplicates are fresh (not in the scene or
 *   the store snapshot yet), which is why nothing but the passed duplicates is
 *   ever merged into. Since the merge goes around `mutateElement`, what may
 *   have been cached for the duplicate by then is invalidated here.
 * - A duplicate missing from the returned array (or returned as deleted) is
 *   vetoed. So is the bound text of a vetoed container. What the remaining
 *   duplicates reference of the vetoed ones is cleared, as if those were never
 *   part of the duplication (see `fixDuplicatedBindingsAfterDuplication`).
 * - Any other returned element is used as is (existing elements must not be
 *   mutated, so the host replaces them).
 * - `false` vetoes all the duplicates.
 *
 * @returns next elements, and the duplicates that weren't vetoed
 */
export const reconcileDuplicatedElements = <
  TDuplicate extends ExcalidrawElement,
>(
  /** what the host returned from `props.onDuplicate`, if anything */
  hostElements: readonly ExcalidrawElement[] | void | false,
  /** elements that were passed to the host */
  nextElements: ExcalidrawElement[],
  duplicatedElements: TDuplicate[],
): {
  elements: ExcalidrawElement[];
  duplicatedElements: TDuplicate[];
} => {
  if (hostElements === false) {
    return { elements: nextElements, duplicatedElements: [] };
  }

  if (!hostElements) {
    return { elements: nextElements, duplicatedElements };
  }

  const duplicatesMap = arrayToMap(duplicatedElements);
  // (if a duplicate is returned more than once, the last one wins)
  const hostDuplicates = new Map<ExcalidrawElement["id"], ExcalidrawElement>();

  for (const element of hostElements) {
    if (duplicatesMap.has(element.id)) {
      hostDuplicates.set(element.id, element);
    }
  }

  // merge first, so that everything below sees the duplicates as the host
  // wants them (what the host returned may be partial)
  const survivedIds = new Set<ExcalidrawElement["id"]>();

  for (const [id, element] of hostDuplicates) {
    const duplicate = duplicatesMap.get(id)!;

    if (element !== duplicate) {
      Object.assign(duplicate, element);
      // The duplicate may have been measured already (e.g. to resolve the
      // frame it's pasted into), and we're going around `mutateElement`.
      // The shape is cached by identity, the bounds by version.
      ShapeCache.delete(duplicate);
      bumpVersion(duplicate);
    }

    if (!duplicate.isDeleted) {
      survivedIds.add(id);
    }
  }

  const isVetoed = (id: ExcalidrawElement["id"]) =>
    duplicatesMap.has(id) && !survivedIds.has(id);

  for (const id of survivedIds) {
    const duplicate = duplicatesMap.get(id)!;
    if (isBoundToContainer(duplicate) && isVetoed(duplicate.containerId)) {
      survivedIds.delete(id);
    }
  }

  const elements: ExcalidrawElement[] = [];

  for (const element of hostElements) {
    const duplicate = duplicatesMap.get(element.id);

    if (!duplicate) {
      elements.push(element);
    } else if (
      survivedIds.has(element.id) &&
      hostDuplicates.get(element.id) === element
    ) {
      elements.push(duplicate);
    }
  }

  if (survivedIds.size === duplicatedElements.length) {
    return { elements, duplicatedElements };
  }

  const survivedDuplicates = duplicatedElements.filter((duplicate) =>
    survivedIds.has(duplicate.id),
  );

  for (const duplicate of survivedDuplicates) {
    const updates: Mutable<ElementUpdate<ExcalidrawArrowElement>> = {};

    if (duplicate.boundElements?.some((binding) => isVetoed(binding.id))) {
      updates.boundElements = duplicate.boundElements.filter(
        (binding) => !isVetoed(binding.id),
      );
    }
    if (duplicate.frameId && isVetoed(duplicate.frameId)) {
      updates.frameId = null;
    }
    if (isArrowElement(duplicate)) {
      if (
        duplicate.startBinding &&
        isVetoed(duplicate.startBinding.elementId)
      ) {
        updates.startBinding = null;
      }
      if (duplicate.endBinding && isVetoed(duplicate.endBinding.elementId)) {
        updates.endBinding = null;
      }
    }

    Object.assign(duplicate, updates);
  }

  return { elements, duplicatedElements: survivedDuplicates };
};

// Simplified deep clone for the purpose of cloning ExcalidrawElement.
//
// Only clones plain objects and arrays. Doesn't clone Date, RegExp, Map, Set,
// Typed arrays and other non-null objects.
//
// Adapted from https://github.com/lukeed/klona
//
// The reason for `deepCopyElement()` wrapper is type safety (only allow
// passing ExcalidrawElement as the top-level argument).
const _deepCopyElement = (val: any, depth: number = 0) => {
  // only clone non-primitives
  if (val == null || typeof val !== "object") {
    return val;
  }

  const objectType = Object.prototype.toString.call(val);

  if (objectType === "[object Object]") {
    const tmp =
      typeof val.constructor === "function"
        ? Object.create(Object.getPrototypeOf(val))
        : {};
    for (const key in val) {
      if (val.hasOwnProperty(key)) {
        // don't copy non-serializable objects like these caches. They'll be
        // populated when the element is rendered.
        if (depth === 0 && (key === "shape" || key === "canvas")) {
          continue;
        }
        tmp[key] = _deepCopyElement(val[key], depth + 1);
      }
    }
    return tmp;
  }

  if (Array.isArray(val)) {
    let k = val.length;
    const arr = new Array(k);
    while (k--) {
      arr[k] = _deepCopyElement(val[k], depth + 1);
    }
    return arr;
  }

  // we're not cloning non-array & non-plain-object objects because we
  // don't support them on excalidraw elements yet. If we do, we need to make
  // sure we start cloning them, so let's warn about it.
  if (import.meta.env.DEV) {
    if (
      objectType !== "[object Object]" &&
      objectType !== "[object Array]" &&
      objectType.startsWith("[object ")
    ) {
      console.warn(
        `_deepCloneElement: unexpected object type ${objectType}. This value will not be cloned!`,
      );
    }
  }

  return val;
};

/**
 * Clones ExcalidrawElement data structure. Does not regenerate id, nonce, or
 * any value. The purpose is to to break object references for immutability
 * reasons, whenever we want to keep the original element, but ensure it's not
 * mutated.
 *
 * Only clones plain objects and arrays. Doesn't clone Date, RegExp, Map, Set,
 * Typed arrays and other non-null objects.
 */
export const deepCopyElement = <T extends ExcalidrawElement>(
  val: T,
): Mutable<T> => {
  return _deepCopyElement(val);
};

const __test__defineOrigId = (clonedObj: object, origId: string) => {
  Object.defineProperty(clonedObj, ORIG_ID, {
    value: origId,
    writable: false,
    enumerable: false,
  });
};
