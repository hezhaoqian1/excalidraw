import { arrayToMap } from "@excalidraw/common";

import { generateNKeysBetween } from "@excalidraw/fractional-indexing";

import type { Mutable } from "@excalidraw/common/utility-types";

import { mutateElement, newElementWith } from "./mutateElement";
import { getBoundTextElementId } from "./textElement";
import { hasBoundTextElement } from "./typeChecks";

import { isNonDeletedElement } from ".";

import type {
  ElementsMap,
  ExcalidrawElement,
  FractionalIndex,
  Ordered,
  OrderedExcalidrawElement,
  SceneElementsMap,
} from "./types";

export class InvalidFractionalIndexError extends Error {
  public code = "ELEMENT_HAS_INVALID_INDEX" as const;
}

/**
 * Envisioned relation between array order and fractional indices:
 *
 * 1) Array (or array-like ordered data structure) should be used as a cache of elements order, hiding the internal fractional indices implementation.
 * - it's undesirable to perform reorder for each related operation, therefore it's necessary to cache the order defined by fractional indices into an ordered data structure
 * - it's easy enough to define the order of the elements from the outside (boundaries), without worrying about the underlying structure of fractional indices (especially for the host apps)
 * - it's necessary to always keep the array support for backwards compatibility (restore) - old scenes, old libraries, supporting multiple excalidraw versions etc.
 * - it's necessary to always keep the fractional indices in sync with the array order
 * - elements with invalid indices should be detected and synced, without altering the already valid indices
 *
 * 2) Fractional indices should be used to reorder the elements, whenever the cached order is expected to be invalidated.
 * - as the fractional indices are encoded as part of the elements, it opens up possibilities for incremental-like APIs
 * - re-order based on fractional indices should be part of (multiplayer) operations such as reconciliation & undo/redo
 * - technically all the z-index actions could perform also re-order based on fractional indices,but in current state it would not bring much benefits,
 *   as it's faster & more efficient to perform re-order based on array manipulation and later synchronisation of moved indices with the array order
 */

/**
 * Ensure that all elements have valid fractional indices.
 *
 * @throws `InvalidFractionalIndexError` if invalid index is detected.
 */
export const validateFractionalIndices = (
  elements: readonly ExcalidrawElement[],
  {
    shouldThrow = false,
    includeBoundTextValidation = false,
    ignoreLogs,
    reconciliationContext,
  }: {
    shouldThrow: boolean;
    includeBoundTextValidation: boolean;
    ignoreLogs?: true;
    reconciliationContext?: {
      localElements: ReadonlyArray<ExcalidrawElement>;
      remoteElements: ReadonlyArray<ExcalidrawElement>;
    };
  },
) => {
  const errorMessages = [];
  const stringifyElement = (element: ExcalidrawElement | void) =>
    `${element?.index}:${element?.id}:${element?.type}:${element?.isDeleted}:${element?.version}:${element?.versionNonce}`;

  let elementsMap: Map<string, ExcalidrawElement> | null = null;

  for (let i = 0, len = elements.length; i < len; i++) {
    const element = elements[i];
    const index = element.index;
    const predecessorIndex = i > 0 ? elements[i - 1].index : undefined;
    const successorIndex = i + 1 < len ? elements[i + 1].index : undefined;

    if (!isValidFractionalIndex(index, predecessorIndex, successorIndex)) {
      errorMessages.push(
        `Fractional indices invariant has been compromised: "${stringifyElement(
          elements[i - 1],
        )}", "${stringifyElement(element)}", "${stringifyElement(
          elements[i + 1],
        )}"`,
      );
    }

    // disabled by default, as we don't fix it
    if (
      includeBoundTextValidation &&
      hasBoundTextElement(element) &&
      isNonDeletedElement(element)
    ) {
      if (elementsMap === null) {
        elementsMap = arrayToMap(elements);
      }
      const boundTextElementId = getBoundTextElementId(element);
      const text = boundTextElementId
        ? elementsMap.get(boundTextElementId)
        : null;

      if (text && isNonDeletedElement(text) && text.index! <= element.index!) {
        errorMessages.push(
          `Fractional indices invariant for bound elements has been compromised: "${stringifyElement(
            text,
          )}", "${stringifyElement(element)}"`,
        );
      }
    }
  }

  if (errorMessages.length) {
    const error = new InvalidFractionalIndexError();
    const additionalContext = [];

    if (reconciliationContext) {
      additionalContext.push("Additional reconciliation context:");
      additionalContext.push(
        reconciliationContext.localElements.map((x) => stringifyElement(x)),
      );
      additionalContext.push(
        reconciliationContext.remoteElements.map((x) => stringifyElement(x)),
      );
    }

    if (!ignoreLogs) {
      // report just once and with the stacktrace
      console.error(
        errorMessages.join("\n\n"),
        error.stack,
        elements.map((x) => stringifyElement(x)),
        ...additionalContext,
      );
    }

    if (shouldThrow) {
      // if enabled, gather all the errors first, throw once
      throw error;
    }
  }
};

/**
 * Order the elements based on the fractional indices using a strict weak ordering:
 * - elements with valid fractional indices sort ascending by `index`, breaking ties by `id`
 * - elements with missing or malformed indices sort after valid ones, breaking ties by `id`
 */
export const orderByFractionalIndex = (
  elements: OrderedExcalidrawElement[],
) => {
  // Precompute invalid/missing indices once in O(N) so the comparator stays O(1)
  // and allocates nothing on the common all-valid path. Also track whether the
  // array is already in canonical order to skip TimSort on clean collab syncs.
  let invalidOrderedElements: Set<OrderedExcalidrawElement> | null = null;
  let isAlreadySorted = true;
  let prev: OrderedExcalidrawElement | null = null;
  for (let i = 0; i < elements.length; i++) {
    const element = elements[i];
    if (!isValidOrderKey(element.index)) {
      if (!invalidOrderedElements) {
        invalidOrderedElements = new Set();
      }
      invalidOrderedElements.add(element);
      isAlreadySorted = false;
    } else if (isAlreadySorted && prev !== null) {
      if (
        prev.index > element.index ||
        (prev.index === element.index && prev.id > element.id)
      ) {
        isAlreadySorted = false;
      }
    }
    prev = element;
  }

  if (isAlreadySorted) {
    return elements;
  }

  return elements.sort((a, b) => {
    const aOrdered = !invalidOrderedElements?.has(a);
    const bOrdered = !invalidOrderedElements?.has(b);

    if (aOrdered !== bOrdered) {
      return aOrdered ? -1 : 1;
    }

    if (aOrdered && bOrdered) {
      if (a.index < b.index) {
        return -1;
      }
      if (a.index > b.index) {
        return 1;
      }
    }

    // Strict weak ordering: reflexive (0 on equal id) and deterministic across peers
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
};

const EMPTY_ELEMENTS_MAP: ElementsMap = new Map();

/**
 * Synchronizes invalid fractional indices of moved elements with the array order by mutating passed elements.
 * If the synchronization fails or the result is invalid, it fallbacks to `syncInvalidIndices`.
 */
export const syncMovedIndices = (
  elements: readonly ExcalidrawElement[],
  movedElements: ElementsMap,
): OrderedExcalidrawElement[] => {
  try {
    const indicesGroups = getMovedIndicesGroups(elements, movedElements);

    // try generating indices, throws on invalid movedElements
    const elementsUpdates = generateIndices(elements, indicesGroups);
    const hasUpdates = elementsUpdates.size > 0;

    // Validate all 0..N-1 candidate indices in place without cloning `elements`,
    // so hidden unmoved duplicates, inversions, or malformed keys anywhere in
    // the array still trigger the fallback to `syncInvalidIndices`.
    let groupIdx = 0;
    let inGroupIdx = 0;
    let nextUpdatedPos =
      hasUpdates && indicesGroups.length > 0 ? indicesGroups[0][0] : -1;

    let prevIndex: FractionalIndex | undefined;
    for (let i = 0, len = elements.length; i < len; i++) {
      const element = elements[i];
      let candidateIndex: ExcalidrawElement["index"];
      if (i === nextUpdatedPos) {
        candidateIndex = elementsUpdates.get(element)!.index;
        inGroupIdx++;
        if (inGroupIdx >= indicesGroups[groupIdx].length) {
          groupIdx++;
          inGroupIdx = 0;
        }
        nextUpdatedPos =
          groupIdx < indicesGroups.length
            ? indicesGroups[groupIdx][inGroupIdx]
            : -1;
      } else {
        candidateIndex = element.index;
      }

      if (
        !isValidOrderKey(candidateIndex) ||
        (prevIndex !== undefined && !(prevIndex < candidateIndex))
      ) {
        throw new InvalidFractionalIndexError();
      }
      prevIndex = candidateIndex;
    }

    // split mutation so we don't end up in an inconsistent state
    if (hasUpdates) {
      for (const [element, { index }] of elementsUpdates) {
        mutateElement(element, EMPTY_ELEMENTS_MAP, { index });
      }
    }
  } catch (e) {
    // fallback to default sync
    syncInvalidIndices(elements);
  }

  return elements as OrderedExcalidrawElement[];
};

/**
 * Synchronizes all invalid fractional indices within the array order by mutating elements in the passed array.
 *
 * WARN: in edge cases it could modify the elements which were not moved, as it's impossible to guess the actually moved elements from the elements array itself.
 */
export const syncInvalidIndices = <T extends ExcalidrawElement>(
  elements: readonly T[],
): Ordered<T>[] => {
  if (hasOnlyValidSortedIndices(elements)) {
    return elements as Ordered<T>[];
  }

  const indicesGroups = getInvalidIndicesGroups(elements);
  if (indicesGroups.length === 0) {
    return elements as Ordered<T>[];
  }

  const elementsUpdates = generateIndices(elements, indicesGroups);
  if (elementsUpdates.size === 0) {
    return elements as Ordered<T>[];
  }

  for (const [element, { index }] of elementsUpdates) {
    mutateElement(element, EMPTY_ELEMENTS_MAP, { index });
  }

  return elements as Ordered<T>[];
};

/**
 * Synchronizes all invalid fractional indices within the array order by creating new instances of elements with corrected indices.
 *
 * WARN: in edge cases it could modify the elements which were not moved, as it's impossible to guess the actually moved elements from the elements array itself.
 */
export const syncInvalidIndicesImmutable = (
  elements: readonly ExcalidrawElement[],
): SceneElementsMap | undefined => {
  const syncedElements = new Map<ExcalidrawElement["id"], ExcalidrawElement>();
  let allValidSorted = true;
  let prevIndex: FractionalIndex | undefined;

  for (let i = 0, len = elements.length; i < len; i++) {
    const element = elements[i];
    syncedElements.set(element.id, element);
    if (allValidSorted) {
      const index = element.index;
      if (
        !isValidOrderKey(index) ||
        (prevIndex !== undefined && !(prevIndex < index))
      ) {
        allValidSorted = false;
      } else {
        prevIndex = index;
      }
    }
  }

  if (allValidSorted) {
    return syncedElements as SceneElementsMap;
  }

  const indicesGroups = getInvalidIndicesGroups(elements);
  const elementsUpdates = generateIndices(elements, indicesGroups);

  for (const [element, { index }] of elementsUpdates) {
    syncedElements.set(element.id, newElementWith(element, { index }));
  }

  return syncedElements as SceneElementsMap;
};

const canMutateIndexInPlace = (element: ExcalidrawElement): boolean => {
  if (Object.isFrozen(element)) {
    return false;
  }
  const descriptor = Object.getOwnPropertyDescriptor(element, "index");
  return descriptor
    ? descriptor.writable === true
    : Object.isExtensible(element);
};

/**
 * Deterministically synchronizes invalid fractional indices within the array
 * order without mutating input elements or bumping `version`/`versionNonce`/`updated`.
 *
 * - Untouched elements preserve object identity (`===`).
 * - Re-indexed elements are shallow-cloned with only `index` updated so
 *   concurrent peers converge to byte-identical element metadata.
 * - Optional `inPlaceIds` (e.g. active draft refs `newElement`/`multiElement`
 *   or freshly cloned elements) preserve object identity when writable, still
 *   updating only `index` without bumping `version`/`versionNonce`/`updated`.
 */
export const syncInvalidIndicesDeterministic = <T extends ExcalidrawElement>(
  elements: readonly T[],
  options?: {
    inPlaceIds?: ReadonlySet<string>;
  },
): Ordered<T>[] => {
  if (hasOnlyValidSortedIndices(elements)) {
    return elements as Ordered<T>[];
  }

  const indicesGroups = getInvalidIndicesGroups(elements);
  if (indicesGroups.length === 0) {
    return elements as Ordered<T>[];
  }

  const elementsUpdates = generateIndices(elements, indicesGroups);
  if (elementsUpdates.size === 0) {
    return elements as Ordered<T>[];
  }

  const inPlaceIds = options?.inPlaceIds;
  let didCloneArray = false;
  let result = elements as Ordered<T>[];

  for (let i = 0; i < elements.length; i++) {
    const element = elements[i];
    const update = elementsUpdates.get(element);
    if (!update || element.index === update.index) {
      continue;
    }

    if (inPlaceIds?.has(element.id) && canMutateIndexInPlace(element)) {
      (element as Mutable<T>).index = update.index;
      continue;
    }

    if (!didCloneArray) {
      result = elements.slice() as Ordered<T>[];
      didCloneArray = true;
    }

    result[i] = {
      ...element,
      index: update.index,
    } as Ordered<T>;
  }

  return result;
};

/**
 * Get contiguous groups of indices of passed moved elements.
 *
 * NOTE: First and last elements within the groups are indices of lower and upper bounds.
 */
const getMovedIndicesGroups = (
  elements: readonly ExcalidrawElement[],
  movedElements: ElementsMap,
) => {
  const indicesGroups: number[][] = [];
  const movedSize = movedElements.size;
  if (movedSize === 0) {
    return indicesGroups;
  }

  let i = 0;
  const len = elements.length;

  if (movedSize <= 3) {
    let id0 = "";
    let id1 = "";
    let id2 = "";
    let k = 0;
    for (const id of movedElements.keys()) {
      if (k === 0) {
        id0 = id;
        id1 = id;
        id2 = id;
      } else if (k === 1) {
        id1 = id;
      } else {
        id2 = id;
      }
      k++;
    }
    while (i < len) {
      const elId = elements[i].id;
      if (elId === id0 || elId === id1 || elId === id2) {
        const indicesGroup = [i - 1, i]; // push the lower bound index as the first item

        while (++i < len) {
          const nextId = elements[i].id;
          if (nextId !== id0 && nextId !== id1 && nextId !== id2) {
            break;
          }

          indicesGroup.push(i);
        }

        indicesGroup.push(i); // push the upper bound index as the last item
        indicesGroups.push(indicesGroup);
      } else {
        i++;
      }
    }
    return indicesGroups;
  }

  while (i < len) {
    if (movedElements.has(elements[i].id)) {
      const indicesGroup = [i - 1, i]; // push the lower bound index as the first item

      while (++i < len) {
        if (!movedElements.has(elements[i].id)) {
          break;
        }

        indicesGroup.push(i);
      }

      indicesGroup.push(i); // push the upper bound index as the last item
      indicesGroups.push(indicesGroup);
    } else {
      i++;
    }
  }

  return indicesGroups;
};

/**
 * Gets contiguous groups of all invalid indices automatically detected inside the elements array.
 *
 * WARN: First and last items within the groups do NOT have to be contiguous, those are the found lower and upper bounds!
 */
const getInvalidIndicesGroups = (elements: readonly ExcalidrawElement[]) => {
  const indicesGroups: number[][] = [];
  const len = elements.length;
  // Validate format once in O(N) so malformed/non-string keys can never poison
  // lowerBound/upperBound or cascade re-indexing onto valid neighbors.
  const validIndices: (FractionalIndex | undefined)[] = new Array(len);
  for (let idx = 0; idx < len; idx++) {
    const raw = elements[idx].index;
    validIndices[idx] = isValidOrderKey(raw) ? raw : undefined;
  }

  // once we find lowerBound / upperBound, it cannot be lower than that, so we cache it for better perf.
  let lowerBoundIndex: number = -1;
  let upperBoundIndex: number = 0;

  /** @returns index of always format-valid lowerBound (or -1) */
  const getNextLowerBoundIndex = (index: number): number => {
    const curLower =
      lowerBoundIndex >= 0 ? validIndices[lowerBoundIndex] : undefined;

    // we are already iterating left to right, therefore there is no need for additional looping
    const candidate = index > 0 ? validIndices[index - 1] : undefined;

    if (
      (!curLower && candidate) || // first lowerBound
      (curLower && candidate && candidate > curLower) // next lowerBound
    ) {
      // WARN: candidate's index could be higher or same as the current element's index
      return index - 1;
    }

    // cache hit! take the last lower bound
    return lowerBoundIndex;
  };

  /** @returns index of always format-valid upperBound (or len) */
  const getNextUpperBoundIndex = (index: number): number => {
    const curUpper = validIndices[upperBoundIndex];

    // cache hit! don't let it find the upper bound again
    if (curUpper && index < upperBoundIndex) {
      return upperBoundIndex;
    }

    // set the current upperBoundIndex as the starting point
    let j = upperBoundIndex;
    while (++j < len) {
      const candidate = validIndices[j];

      if (
        (!curUpper && candidate) || // first upperBound
        (curUpper && candidate && candidate > curUpper) // next upperBound
      ) {
        return j;
      }
    }

    // we reached the end, sky is the limit
    return j;
  };

  let i = 0;

  while (i < len) {
    const current = validIndices[i];
    lowerBoundIndex = getNextLowerBoundIndex(i);
    upperBoundIndex = getNextUpperBoundIndex(i);
    const lowerBound =
      lowerBoundIndex >= 0 ? validIndices[lowerBoundIndex] : undefined;
    const upperBound = validIndices[upperBoundIndex];

    if (!isWithinValidBounds(current, lowerBound, upperBound)) {
      // push the lower bound index as the first item
      const indicesGroup = [lowerBoundIndex, i];

      while (++i < len) {
        const nextCurrent = validIndices[i];
        const nextLowerBoundIndex = getNextLowerBoundIndex(i);
        const nextUpperBoundIndex = getNextUpperBoundIndex(i);
        const nextLowerBound =
          nextLowerBoundIndex >= 0
            ? validIndices[nextLowerBoundIndex]
            : undefined;
        const nextUpperBound = validIndices[nextUpperBoundIndex];

        if (isWithinValidBounds(nextCurrent, nextLowerBound, nextUpperBound)) {
          break;
        }

        // assign bounds only for the moved elements
        lowerBoundIndex = nextLowerBoundIndex;
        upperBoundIndex = nextUpperBoundIndex;

        indicesGroup.push(i);
      }

      // push the upper bound index as the last item
      indicesGroup.push(upperBoundIndex);
      indicesGroups.push(indicesGroup);
    } else {
      i++;
    }
  }

  return indicesGroups;
};

const SMALLEST_INTEGER_ORDER_KEY = `A${"0".repeat(26)}`;

const isValidOrderKey = (index: unknown): index is FractionalIndex => {
  if (typeof index !== "string") {
    return false;
  }
  const len = index.length;
  if (len < 2) {
    return false;
  }

  const c0 = index.charCodeAt(0);
  let intLen: number;
  if (c0 >= 97 && c0 <= 122) {
    // 'a'..'z' -> integer length 2..27
    intLen = c0 - 97 + 2;
  } else if (c0 >= 65 && c0 <= 90) {
    // 'A'..'Z' -> integer length 27..2
    intLen = 90 - c0 + 2;
  } else {
    return false;
  }

  if (len < intLen) {
    return false;
  }

  // Trailing '0' in fractional part (only invalid when fractional part is non-empty)
  if (len > intLen && index.charCodeAt(len - 1) === 48) {
    return false;
  }

  for (let i = 1; i < len; i++) {
    const c = index.charCodeAt(i);
    if (
      !(
        (
          (c >= 48 && c <= 57) || // '0'..'9'
          (c >= 65 && c <= 90) || // 'A'..'Z'
          (c >= 97 && c <= 122)
        ) // 'a'..'z'
      )
    ) {
      return false;
    }
  }

  if (len === 27 && c0 === 65 && index === SMALLEST_INTEGER_ORDER_KEY) {
    return false;
  }

  return true;
};

const hasOnlyValidSortedIndices = (
  elements: readonly ExcalidrawElement[],
): boolean => {
  let prevIndex: FractionalIndex | undefined;
  for (let i = 0, len = elements.length; i < len; i++) {
    const index = elements[i].index;
    if (!isValidOrderKey(index)) {
      return false;
    }
    if (prevIndex !== undefined && !(prevIndex < index)) {
      return false;
    }
    prevIndex = index;
  }
  return true;
};

const isWithinValidBounds = (
  index: FractionalIndex | undefined,
  predecessor: ExcalidrawElement["index"] | undefined,
  successor: ExcalidrawElement["index"] | undefined,
) => {
  if (!index) {
    return false;
  }

  if (predecessor && successor) {
    return predecessor < index && index < successor;
  }

  if (!predecessor && successor) {
    // first element
    return index < successor;
  }

  if (predecessor && !successor) {
    // last element
    return predecessor < index;
  }

  // only element in the array
  return true;
};

const isValidFractionalIndex = (
  index: ExcalidrawElement["index"] | undefined,
  predecessor: ExcalidrawElement["index"] | undefined,
  successor: ExcalidrawElement["index"] | undefined,
) => {
  if (!isValidOrderKey(index)) {
    return false;
  }

  return isWithinValidBounds(index, predecessor, successor);
};

const generateIndices = (
  elements: readonly ExcalidrawElement[],
  indicesGroups: number[][],
) => {
  const elementsUpdates = new Map<
    ExcalidrawElement,
    { index: FractionalIndex }
  >();

  for (const indices of indicesGroups) {
    const lowerBoundIndex = indices.shift()!;
    const upperBoundIndex = indices.pop()!;

    const fractionalIndices = generateNKeysBetween(
      elements[lowerBoundIndex]?.index,
      elements[upperBoundIndex]?.index,
      indices.length,
    ) as FractionalIndex[];

    for (let i = 0; i < indices.length; i++) {
      const element = elements[indices[i]];

      elementsUpdates.set(element, {
        index: fractionalIndices[i],
      });
    }
  }

  return elementsUpdates;
};
