import type { ExcalidrawElement } from "./types";

const defragmentGroups = (elements: readonly ExcalidrawElement[]) => {
  const len = elements.length;
  if (len <= 1) {
    return elements;
  }

  // O(N) zero-array fast-verify pass: an element array is already defragmented
  // at every nesting level iff no closed group ever re-opens (and no element
  // has non-string or self-duplicate groupIds). Falls back to exact multi-level
  // bucket expansion on any fragmentation or anomaly.
  const activeStack: string[] = [];
  let closedGroups: Set<string> | null = null;
  let alreadyDefragmented = true;

  for (let i = 0; i < len; i++) {
    const gids = elements[i].groupIds;
    const d = gids.length;
    if (d === 0) {
      if (activeStack.length > 0) {
        if (closedGroups === null) {
          closedGroups = new Set();
        }
        for (let k = 0; k < activeStack.length; k++) {
          closedGroups.add(activeStack[k]);
        }
        activeStack.length = 0;
      }
      continue;
    }

    let common = 0;
    const activeLen = activeStack.length;
    const maxCommon = activeLen < d ? activeLen : d;
    while (common < maxCommon && activeStack[common] === gids[d - 1 - common]) {
      common++;
    }

    if (common < activeLen) {
      if (closedGroups === null) {
        closedGroups = new Set();
      }
      for (let k = common; k < activeLen; k++) {
        closedGroups.add(activeStack[k]);
      }
      activeStack.length = common;
    }

    for (let k = common; k < d; k++) {
      const gid = gids[d - 1 - k];
      if (
        typeof gid !== "string" ||
        (closedGroups !== null && closedGroups.has(gid)) ||
        activeStack.includes(gid)
      ) {
        alreadyDefragmented = false;
        break;
      }
      activeStack.push(gid);
    }
    if (!alreadyDefragmented) {
      break;
    }
  }

  if (alreadyDefragmented) {
    return elements;
  }

  const appendOrderedLevel = (
    levelElements: readonly ExcalidrawElement[],
    level: number,
    out: ExcalidrawElement[],
  ): void => {
    const levelLen = levelElements.length;
    if (levelLen <= 1) {
      if (levelLen === 1) {
        out.push(levelElements[0]);
      }
      return;
    }

    if (level > 0) {
      let hasGroupAtLevel = false;
      for (let i = 0; i < levelLen; i++) {
        const gids = levelElements[i].groupIds;
        if (
          gids.length > level &&
          gids[gids.length - level - 1] !== undefined
        ) {
          hasGroupAtLevel = true;
          break;
        }
      }
      if (!hasGroupAtLevel) {
        for (let i = 0; i < levelLen; i++) {
          out.push(levelElements[i]);
        }
        return;
      }
    }

    const buckets = new Map<string, ExcalidrawElement[]>();
    // Slots preserve first-occurrence order: a groupId reserves its slot
    // the first time one of its members is seen; loose elements occupy
    // their own slot. Groups are then expanded (and recursed into) in place.
    const slots: (ExcalidrawElement | string)[] = [];

    for (let i = 0; i < levelLen; i++) {
      const element = levelElements[i];
      const gids = element.groupIds;
      const idx = gids.length - level - 1;
      const groupId = idx >= 0 ? gids[idx] : undefined;
      if (groupId === undefined) {
        slots.push(element);
        continue;
      }
      let bucket = buckets.get(groupId);
      if (!bucket) {
        bucket = [element];
        buckets.set(groupId, bucket);
        slots.push(groupId);
      } else {
        bucket.push(element);
      }
    }

    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      if (typeof slot === "string") {
        appendOrderedLevel(buckets.get(slot)!, level + 1, out);
      } else {
        out.push(slot);
      }
    }
  };

  // `groupIds` is stored innermost-first, so the outermost group is the
  // last entry. We recurse from level 0 (outermost) inward.
  const sortedElements: ExcalidrawElement[] = [];
  appendOrderedLevel(elements, 0, sortedElements);

  // if there's a bug which resulted in losing some of the elements, return
  // original instead as that's better than losing data
  if (sortedElements.length !== len) {
    console.error("defragmentGroups: lost some elements... bailing!");
    return elements;
  }

  return sortedElements;
};

/**
 * In theory, when we have text elements bound to a container, they
 * should be right after the container element in the elements array.
 * However, this is not guaranteed due to old and potential future bugs.
 *
 * This function sorts containers and their bound texts together. It prefers
 * original z-index of container (i.e. it moves bound text elements after
 * containers).
 */
export const normalizeBoundElementsOrder = <T extends ExcalidrawElement>(
  elements: readonly T[],
) => {
  const len = elements.length;
  if (len <= 1) {
    return elements;
  }

  // O(N) zero-Map fast-verify pass: confirm that every container's bound text
  // elements are already immediately adjacent with no unpaired bound texts or
  // duplicate bound-text IDs. Falls through to the full slow path on any mismatch.
  let alreadyOrdered = true;
  let seenBoundTextIds: Set<string> | null = null;
  for (let i = 0; i < len; i++) {
    const element = elements[i];
    if (seenBoundTextIds !== null && seenBoundTextIds.has(element.id)) {
      alreadyOrdered = false;
      break;
    }

    const boundElements = element.boundElements;
    if (boundElements && boundElements.length > 0) {
      for (let j = 0; j < boundElements.length; j++) {
        const bound = boundElements[j];
        if (bound.type !== "text") {
          continue;
        }
        if (bound.id === element.id) {
          alreadyOrdered = false;
          break;
        }
        const nextIdx = i + 1;
        if (nextIdx >= len) {
          alreadyOrdered = false;
          break;
        }
        const next = elements[nextIdx];
        if (
          next.id !== bound.id ||
          next === element ||
          (next.boundElements && next.boundElements.length > 0) ||
          (seenBoundTextIds !== null && seenBoundTextIds.has(next.id))
        ) {
          alreadyOrdered = false;
          break;
        }
        if (seenBoundTextIds === null) {
          seenBoundTextIds = new Set();
        }
        seenBoundTextIds.add(next.id);
        i = nextIdx;
      }
      if (!alreadyOrdered) {
        break;
      }
      continue;
    }

    if (element.type === "text" && element.containerId) {
      alreadyOrdered = false;
      break;
    }
  }

  if (alreadyOrdered) {
    return elements;
  }

  // Slow path: preserve exact last-wins `arrayToMap` semantics and bailout
  // guarantees using an index map + Uint8Array placement bitmap (zero Set<T>
  // hashing / spread overhead).
  const indexById = new Map<string, number>();
  for (let i = 0; i < len; i++) {
    indexById.set(elements[i].id, i);
  }

  const placed = new Uint8Array(len);
  const out = new Array<T>(len);
  let outLen = 0;

  for (let i = 0; i < len; i++) {
    if (placed[i]) {
      continue;
    }

    const element = elements[i];
    const boundElements = element.boundElements;
    if (boundElements && boundElements.length > 0) {
      placed[i] = 1;
      out[outLen++] = element;
      for (let j = 0; j < boundElements.length; j++) {
        const boundElement = boundElements[j];
        if (boundElement.type === "text") {
          const childIdx = indexById.get(boundElement.id);
          if (childIdx !== undefined && !placed[childIdx]) {
            placed[childIdx] = 1;
            out[outLen++] = elements[childIdx];
          }
        }
      }
      continue;
    }

    // if element has a container and container lists it, skip this element
    // as it'll be taken care of by the container
    if (element.type === "text" && element.containerId) {
      const containerIdx = indexById.get(element.containerId);
      const containerBound =
        containerIdx !== undefined
          ? elements[containerIdx].boundElements
          : null;
      if (containerBound && containerBound.length > 0) {
        let containerListsText = false;
        for (let j = 0; j < containerBound.length; j++) {
          if (containerBound[j].id === element.id) {
            containerListsText = true;
            break;
          }
        }
        if (containerListsText) {
          continue;
        }
      }
    }

    placed[i] = 1;
    out[outLen++] = element;
  }

  // if there's a bug which resulted in losing some of the elements, return
  // original instead as that's better than losing data
  if (outLen !== len) {
    console.error(
      "normalizeBoundElementsOrder: lost some elements... bailing!",
    );
    return elements;
  }

  return out;
};

export const normalizeElementOrder = (
  elements: readonly ExcalidrawElement[],
) => {
  return normalizeBoundElementsOrder(defragmentGroups(elements));
};
