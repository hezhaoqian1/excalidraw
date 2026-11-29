import { arrayToMap } from "@excalidraw/common";

import {
  validateOrderKey,
  generateNKeysBetween,
} from "@excalidraw/fractional-indexing";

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

  const elementsMap = includeBoundTextValidation ? arrayToMap(elements) : null;

  const indices = elements.map((x) => x.index);
  for (const [i, index] of indices.entries()) {
    const predecessorIndex = indices[i - 1];
    const successorIndex = indices[i + 1];

    if (!isValidFractionalIndex(index, predecessorIndex, successorIndex)) {
      errorMessages.push(
        `Fractional indices invariant has been compromised: "${stringifyElement(
          elements[i - 1],
        )}", "${stringifyElement(elements[i])}", "${stringifyElement(
          elements[i + 1],
        )}"`,
      );
    }

    // disabled by default, as we don't fix it
    if (
      includeBoundTextValidation &&
      elementsMap &&
      hasBoundTextElement(elements[i]) &&
      isNonDeletedElement(elements[i])
    ) {
      const container = elements[i];
      const boundTextElementId = getBoundTextElementId(container);
      const text = boundTextElementId
        ? elementsMap.get(boundTextElementId)
        : null;

      if (
        text &&
        isNonDeletedElement(text) &&
        text.index! <= container.index!
      ) {
        errorMessages.push(
          `Fractional indices invariant for bound elements has been compromised: "${stringifyElement(
            text,
          )}", "${stringifyElement(container)}"`,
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
  // and allocates nothing on the common all-valid path.
  let invalidOrderedElements: Set<OrderedExcalidrawElement> | null = null;
  for (let i = 0; i < elements.length; i++) {
    const element = elements[i];
    if (!isValidOrderKey(element.index)) {
      if (!invalidOrderedElements) {
        invalidOrderedElements = new Set();
      }
      invalidOrderedElements.add(element);
    }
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

/**
 * Synchronizes invalid fractional indices of moved elements with the array order by mutating passed elements.
 * If the synchronization fails or the result is invalid, it fallbacks to `syncInvalidIndices`.
 */
export const syncMovedIndices = (
  elements: readonly ExcalidrawElement[],
  movedElements: ElementsMap,
): OrderedExcalidrawElement[] => {
  try {
    const elementsMap = arrayToMap(elements);
    const indicesGroups = getMovedIndicesGroups(elements, movedElements);

    // try generatating indices, throws on invalid movedElements
    const elementsUpdates = generateIndices(elements, indicesGroups);
    const elementsCandidates = elements.map((x) => {
      const elementUpdates = elementsUpdates.get(x);

      if (elementUpdates) {
        return { ...x, index: elementUpdates.index };
      }

      return x;
    });

    // ensure next indices are valid before mutation, throws on invalid ones
    validateFractionalIndices(
      elementsCandidates,
      // we don't autofix invalid bound text indices, hence don't include it in the validation
      {
        includeBoundTextValidation: false,
        shouldThrow: true,
        ignoreLogs: true,
      },
    );

    // split mutation so we don't end up in an incosistent state
    for (const [element, { index }] of elementsUpdates) {
      mutateElement(element, elementsMap, { index });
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
  const elementsMap = arrayToMap(elements);
  const indicesGroups = getInvalidIndicesGroups(elements);
  const elementsUpdates = generateIndices(elements, indicesGroups);

  for (const [element, { index }] of elementsUpdates) {
    mutateElement(element, elementsMap, { index });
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
  const syncedElements = arrayToMap(elements);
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

  let i = 0;

  while (i < elements.length) {
    if (movedElements.has(elements[i].id)) {
      const indicesGroup = [i - 1, i]; // push the lower bound index as the first item

      while (++i < elements.length) {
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
  // Validate format once in O(N) so malformed/non-string keys can never poison
  // lowerBound/upperBound or cascade re-indexing onto valid neighbors.
  const validIndices: (FractionalIndex | undefined)[] = elements.map((el) =>
    isValidOrderKey(el.index) ? el.index : undefined,
  );

  // once we find lowerBound / upperBound, it cannot be lower than that, so we cache it for better perf.
  let lowerBound: FractionalIndex | undefined = undefined;
  let upperBound: FractionalIndex | undefined = undefined;
  let lowerBoundIndex: number = -1;
  let upperBoundIndex: number = 0;

  /** @returns always format-valid lowerBound (or undefined) */
  const getLowerBound = (
    index: number,
  ): [FractionalIndex | undefined, number] => {
    const lowerBound = validIndices[lowerBoundIndex];

    // we are already iterating left to right, therefore there is no need for additional looping
    const candidate = validIndices[index - 1];

    if (
      (!lowerBound && candidate) || // first lowerBound
      (lowerBound && candidate && candidate > lowerBound) // next lowerBound
    ) {
      // WARN: candidate's index could be higher or same as the current element's index
      return [candidate, index - 1];
    }

    // cache hit! take the last lower bound
    return [lowerBound, lowerBoundIndex];
  };

  /** @returns always format-valid upperBound (or undefined) */
  const getUpperBound = (
    index: number,
  ): [FractionalIndex | undefined, number] => {
    const upperBound = validIndices[upperBoundIndex];

    // cache hit! don't let it find the upper bound again
    if (upperBound && index < upperBoundIndex) {
      return [upperBound, upperBoundIndex];
    }

    // set the current upperBoundIndex as the starting point
    let i = upperBoundIndex;
    while (++i < elements.length) {
      const candidate = validIndices[i];

      if (
        (!upperBound && candidate) || // first upperBound
        (upperBound && candidate && candidate > upperBound) // next upperBound
      ) {
        return [candidate, i];
      }
    }

    // we reached the end, sky is the limit
    return [undefined, i];
  };

  let i = 0;

  while (i < elements.length) {
    const current = validIndices[i];
    [lowerBound, lowerBoundIndex] = getLowerBound(i);
    [upperBound, upperBoundIndex] = getUpperBound(i);

    if (!isWithinValidBounds(current, lowerBound, upperBound)) {
      // push the lower bound index as the first item
      const indicesGroup = [lowerBoundIndex, i];

      while (++i < elements.length) {
        const current = validIndices[i];
        const [nextLowerBound, nextLowerBoundIndex] = getLowerBound(i);
        const [nextUpperBound, nextUpperBoundIndex] = getUpperBound(i);

        if (isWithinValidBounds(current, nextLowerBound, nextUpperBound)) {
          break;
        }

        // assign bounds only for the moved elements
        [lowerBound, lowerBoundIndex] = [nextLowerBound, nextLowerBoundIndex];
        [upperBound, upperBoundIndex] = [nextUpperBound, nextUpperBoundIndex];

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

const isValidOrderKey = (index: unknown): index is FractionalIndex => {
  if (typeof index !== "string" || !index) {
    return false;
  }

  try {
    validateOrderKey(index);
    return true;
  } catch {
    return false;
  }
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
