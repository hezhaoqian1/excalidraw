import throttle from "lodash.throttle";

import {
  randomInteger,
  arrayToMap,
  toBrandedType,
  isDevEnv,
  isTestEnv,
  toArray,
} from "@excalidraw/common";
import {
  getBoundTextElementId,
  isFrameLikeElement,
  isNonDeletedElement,
  getElementsInGroup,
} from "@excalidraw/element";

import {
  syncInvalidIndices,
  syncMovedIndices,
  validateFractionalIndices,
} from "@excalidraw/element";

import { getSelectedElements } from "@excalidraw/element";

import { mutateElement, type ElementUpdate } from "@excalidraw/element";

import type {
  ExcalidrawElement,
  NonDeletedExcalidrawElement,
  NonDeleted,
  ExcalidrawFrameLikeElement,
  ExcalidrawIframeLikeElement,
  ExcalidrawStickyNoteElement,
  ExcalidrawTextElement,
  ElementsMap,
  ElementsMapOrArray,
  GroupId,
  SceneElementsMap,
  NonDeletedSceneElementsMap,
  OrderedExcalidrawElement,
  Ordered,
} from "@excalidraw/element/types";

import type {
  Assert,
  Mutable,
  SameType,
} from "@excalidraw/common/utility-types";

import type { AppState } from "../../excalidraw/types";

type SceneStateCallback = () => void;
type SceneStateCallbackRemover = () => void;

type SelectionCacheIndex = 0 | 1 | 2 | 3;

const validateIndicesThrottled = throttle(
  (elements: readonly ExcalidrawElement[]) => {
    if (isDevEnv() || isTestEnv() || window?.DEBUG_FRACTIONAL_INDICES) {
      validateFractionalIndices(elements, {
        // throw only in dev & test, to remain functional on `DEBUG_FRACTIONAL_INDICES`
        shouldThrow: isDevEnv() || isTestEnv(),
        includeBoundTextValidation: true,
      });
    }
  },
  1000 * 60,
  { leading: true, trailing: false },
);

const getSelectionCacheIndex = (
  opts: Parameters<InstanceType<typeof Scene>["getSelectedElements"]>[0],
): SelectionCacheIndex => {
  const keys = ["includeBoundTextElement", "includeElementsInFrames"] as const;

  type HashableKeys = Omit<typeof opts, "selectedElementIds" | "elements">;

  // just to ensure we're hashing all expected keys
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  type _ = Assert<
    SameType<
      Required<HashableKeys>,
      Pick<Required<HashableKeys>, typeof keys[number]>
    >
  >;

  return ((opts.includeBoundTextElement ? 1 : 0) |
    (opts.includeElementsInFrames ? 2 : 0)) as SelectionCacheIndex;
};

// ideally this would be a branded type but it'd be insanely hard to work with
// in our codebase
export type ExcalidrawElementsIncludingDeleted = readonly ExcalidrawElement[];

export class Scene {
  // ---------------------------------------------------------------------------
  // instance methods/props
  // ---------------------------------------------------------------------------

  private callbacks: Set<SceneStateCallback> = new Set();

  private nonDeletedElements: readonly Ordered<NonDeletedExcalidrawElement>[] =
    [];
  private nonDeletedElementsMap = toBrandedType<NonDeletedSceneElementsMap>(
    new Map(),
  );
  // ideally all elements within the scene should be wrapped around with `Ordered` type, but right now there is no real benefit doing so
  private elements: readonly OrderedExcalidrawElement[] = [];
  private nonDeletedFramesLikes: readonly NonDeleted<ExcalidrawFrameLikeElement>[] =
    [];
  private nonDeletedIframeLikes: readonly Ordered<
    NonDeleted<ExcalidrawIframeLikeElement>
  >[] = [];
  private nonDeletedStickyNotes: readonly Ordered<
    NonDeleted<ExcalidrawStickyNoteElement>
  >[] = [];
  private nonDeletedTextElements: readonly Ordered<
    NonDeleted<ExcalidrawTextElement>
  >[] = [];
  private frames: readonly ExcalidrawFrameLikeElement[] = [];
  private elementsMap = toBrandedType<SceneElementsMap>(new Map());
  private elementIndexById: Map<string, number> | null = null;
  private hasDuplicateElementIds = false;
  private hasOrphanBoundText = false;
  private hasInPlaceIsDeletedMutation = false;
  private nonDeletedElementsByGroupId: Map<
    GroupId,
    NonDeletedExcalidrawElement[]
  > | null = null;
  private nonDeletedChildrenByFrameId: Map<
    ExcalidrawFrameLikeElement["id"],
    NonDeletedExcalidrawElement[]
  > | null = null;
  private selectedElementsCache: {
    selectedElementIds: AppState["selectedElementIds"] | null;
    elements: readonly NonDeletedExcalidrawElement[] | null;
    cache: [
      NonDeletedExcalidrawElement[] | null,
      NonDeletedExcalidrawElement[] | null,
      NonDeletedExcalidrawElement[] | null,
      NonDeletedExcalidrawElement[] | null,
    ];
  } = {
    selectedElementIds: null,
    elements: null,
    cache: [null, null, null, null],
  };
  /**
   * Random integer regenerated each scene update.
   *
   * Does not relate to elements versions, it's only a renderer
   * cache-invalidation nonce at the moment.
   */
  private sceneNonce: number | undefined;

  getSceneNonce() {
    return this.sceneNonce;
  }

  getNonDeletedElementsMap() {
    return this.nonDeletedElementsMap;
  }

  getElementsIncludingDeleted() {
    return this.elements;
  }

  getElementsMapIncludingDeleted() {
    return this.elementsMap;
  }

  getNonDeletedElements() {
    return this.nonDeletedElements;
  }

  getFramesIncludingDeleted() {
    return this.frames;
  }

  getNonDeletedStickyNotes() {
    return this.nonDeletedStickyNotes;
  }

  getNonDeletedTextElements() {
    return this.nonDeletedTextElements;
  }

  /**
   * Lightweight Scene factory for internal delta redraws over a small closure
   * of elements: skips fractional-index validation/sync and update callbacks
   * while preserving live object references so mutations reflect directly.
   */
  public static createForRedraw(
    elements: readonly OrderedExcalidrawElement[],
  ): Scene {
    const scene = new Scene();
    const nextNonDeletedElements: Ordered<NonDeletedExcalidrawElement>[] = [];
    const nextNonDeletedElementsMap = new Map() as NonDeletedSceneElementsMap;
    const nextNonDeletedFrameLikes: Ordered<
      NonDeleted<ExcalidrawFrameLikeElement>
    >[] = [];
    const nextNonDeletedStickyNotes: Ordered<
      NonDeleted<ExcalidrawStickyNoteElement>
    >[] = [];
    const nextNonDeletedTextElements: Ordered<
      NonDeleted<ExcalidrawTextElement>
    >[] = [];

    for (let i = 0, len = elements.length; i < len; i++) {
      const element = elements[i];
      scene.elementsMap.set(element.id, element);
      if (!element.isDeleted) {
        const nonDeleted = element as Ordered<NonDeletedExcalidrawElement>;
        nextNonDeletedElements.push(nonDeleted);
        nextNonDeletedElementsMap.set(nonDeleted.id, nonDeleted);
        if (element.type === "frame" || element.type === "magicframe") {
          nextNonDeletedFrameLikes.push(
            nonDeleted as Ordered<NonDeleted<ExcalidrawFrameLikeElement>>,
          );
        } else if (element.type === "stickynote") {
          nextNonDeletedStickyNotes.push(
            nonDeleted as Ordered<NonDeleted<ExcalidrawStickyNoteElement>>,
          );
        } else if (element.type === "text") {
          nextNonDeletedTextElements.push(
            nonDeleted as Ordered<NonDeleted<ExcalidrawTextElement>>,
          );
        }
      }
    }

    scene.elements = elements;
    scene.nonDeletedElements = nextNonDeletedElements;
    scene.nonDeletedElementsMap = nextNonDeletedElementsMap;
    scene.nonDeletedFramesLikes = nextNonDeletedFrameLikes;
    scene.nonDeletedStickyNotes = nextNonDeletedStickyNotes;
    scene.nonDeletedTextElements = nextNonDeletedTextElements;
    return scene;
  }

  constructor(
    elements: ElementsMapOrArray | null = null,
    options?: {
      skipValidation?: true;
    },
  ) {
    if (elements) {
      this.replaceAllElements(elements, options);
    }
  }

  getSelectedElements(opts: {
    // NOTE can be ommitted by making Scene constructor require App instance
    selectedElementIds: AppState["selectedElementIds"];
    /**
     * for specific cases where you need to use elements not from current
     * scene state. This in effect will likely result in cache-miss, and
     * the cache won't be updated in this case.
     */
    elements?: ElementsMapOrArray;
    // selection-related options
    includeBoundTextElement?: boolean;
    includeElementsInFrames?: boolean;
  }): NonDeletedExcalidrawElement[] {
    const cacheIdx = getSelectionCacheIndex(opts);

    const elements = opts?.elements || this.nonDeletedElements;
    if (
      this.selectedElementsCache.elements === elements &&
      this.selectedElementsCache.selectedElementIds === opts.selectedElementIds
    ) {
      const cached = this.selectedElementsCache.cache[cacheIdx];
      if (cached) {
        return cached;
      }
    } else if (opts?.elements == null) {
      // if we're operating on latest scene elements and the cache is not
      // storing the latest elements, clear the cache
      this.selectedElementsCache.cache[0] = null;
      this.selectedElementsCache.cache[1] = null;
      this.selectedElementsCache.cache[2] = null;
      this.selectedElementsCache.cache[3] = null;
    }

    let selectedElements: NonDeletedExcalidrawElement[] | null = null;
    if (opts?.elements == null && this.nonDeletedElementsMap.size > 64) {
      const selectedIds = opts.selectedElementIds;
      const smallIds: ExcalidrawElement["id"][] = [];
      let exceeded = false;
      for (const id in selectedIds) {
        if (
          Object.prototype.hasOwnProperty.call(selectedIds, id) &&
          selectedIds[id]
        ) {
          if (smallIds.length >= 64) {
            exceeded = true;
            break;
          }
          smallIds.push(id);
        }
      }
      if (!exceeded) {
        if (smallIds.length === 0) {
          selectedElements = [];
        } else if (
          (cacheIdx === 0 || cacheIdx === 2) &&
          smallIds.length === 1 &&
          (cacheIdx === 0 ||
            this.nonDeletedElements.length === this.nonDeletedElementsMap.size)
        ) {
          const el = this.nonDeletedElementsMap.get(smallIds[0]);
          if (!el) {
            selectedElements = [];
          } else if (isNonDeletedElement(el)) {
            if (cacheIdx === 0 || !isFrameLikeElement(el)) {
              selectedElements = [el];
            }
          } else {
            console.error(
              "[NONDELETED][INVARIANT] getSelectedElements skipping deleted selected element which should not be in the selection",
            );
            selectedElements = [];
          }
        }
        if (selectedElements === null && smallIds.length > 0) {
          const includeBoundText = cacheIdx === 1 || cacheIdx === 3;
          const includeElementsInFrames = cacheIdx === 2 || cacheIdx === 3;
          const indexById = this.ensureElementIndexById();
          if (
            !this.hasDuplicateElementIds &&
            (!includeBoundText || !this.hasOrphanBoundText)
          ) {
            const resolved: NonDeletedExcalidrawElement[] = [];
            let deletedSelectedCount = 0;
            let hasSelectedFrame = false;
            for (let i = 0; i < smallIds.length; i++) {
              const el = this.nonDeletedElementsMap.get(smallIds[i]);
              if (!el) {
                continue;
              }
              if (isNonDeletedElement(el)) {
                if (includeElementsInFrames && isFrameLikeElement(el)) {
                  hasSelectedFrame = true;
                }
                resolved.push(el);
              } else {
                deletedSelectedCount++;
              }
            }
            const childrenByFrameId = hasSelectedFrame
              ? this.getNonDeletedChildrenByFrameId()
              : null;
            // If `includeBoundText` sees an in-place-deleted selected container,
            // fall back to `getSelectedElements` so any live bound text pointing
            // to it is still pulled in without double-logging invariants.
            if (
              (!hasSelectedFrame || childrenByFrameId !== null) &&
              (!includeBoundText || deletedSelectedCount === 0)
            ) {
              if (includeBoundText) {
                const baseCount = resolved.length;
                for (let i = 0; i < baseCount; i++) {
                  const el = resolved[i];
                  if (el.boundElements && el.boundElements.length > 0) {
                    const boundTextId = getBoundTextElementId(el);
                    if (
                      boundTextId &&
                      !(
                        Object.prototype.hasOwnProperty.call(
                          selectedIds,
                          boundTextId,
                        ) && selectedIds[boundTextId]
                      )
                    ) {
                      const boundText =
                        this.nonDeletedElementsMap.get(boundTextId);
                      if (
                        boundText &&
                        isNonDeletedElement(boundText) &&
                        boundText.type === "text" &&
                        boundText.containerId === el.id
                      ) {
                        resolved.push(boundText);
                      }
                    }
                  }
                }
              }
              for (let d = 0; d < deletedSelectedCount; d++) {
                console.error(
                  "[NONDELETED][INVARIANT] getSelectedElements skipping deleted selected element which should not be in the selection",
                );
              }
              if (resolved.length === 2) {
                if (
                  (indexById.get(resolved[0].id) ?? -1) >
                  (indexById.get(resolved[1].id) ?? -1)
                ) {
                  const tmp = resolved[0];
                  resolved[0] = resolved[1];
                  resolved[1] = tmp;
                }
              } else if (resolved.length > 2) {
                resolved.sort(
                  (a, b) =>
                    (indexById.get(a.id) ?? -1) - (indexById.get(b.id) ?? -1),
                );
              }
              if (hasSelectedFrame && childrenByFrameId !== null) {
                const addedElements = new Set<ExcalidrawElement["id"]>();
                for (let i = 0; i < resolved.length; i++) {
                  addedElements.add(resolved[i].id);
                }
                const elementsToInclude: NonDeletedExcalidrawElement[] = [];
                for (let i = 0; i < resolved.length; i++) {
                  const element = resolved[i];
                  if (isFrameLikeElement(element)) {
                    const frameChildren = childrenByFrameId.get(element.id);
                    if (frameChildren) {
                      for (let j = 0; j < frameChildren.length; j++) {
                        const child = frameChildren[j];
                        if (
                          !isNonDeletedElement(child) ||
                          child.frameId !== element.id ||
                          addedElements.has(child.id)
                        ) {
                          continue;
                        }
                        addedElements.add(child.id);
                        elementsToInclude.push(child);

                        if (includeBoundText && child.boundElements?.length) {
                          const boundTextId = getBoundTextElementId(child);
                          const boundText = boundTextId
                            ? this.nonDeletedElementsMap.get(boundTextId)
                            : undefined;
                          if (
                            boundText &&
                            isNonDeletedElement(boundText) &&
                            boundText.type === "text" &&
                            boundText.containerId === child.id &&
                            !addedElements.has(boundText.id)
                          ) {
                            addedElements.add(boundText.id);
                            elementsToInclude.push(boundText);
                          }
                        }
                      }
                    }
                  }
                  elementsToInclude.push(element);
                }
                selectedElements = elementsToInclude;
              } else {
                selectedElements = resolved;
              }
            }
          }
        }
      }
    }

    if (selectedElements === null) {
      selectedElements = getSelectedElements(
        opts?.elements ??
          (cacheIdx === 0
            ? this.nonDeletedElementsMap
            : this.nonDeletedElements),
        { selectedElementIds: opts.selectedElementIds },
        opts,
      );
    }

    // cache only if we're not using custom elements
    if (opts?.elements == null) {
      this.selectedElementsCache.selectedElementIds = opts.selectedElementIds;
      this.selectedElementsCache.elements = this.nonDeletedElements;
      this.selectedElementsCache.cache[cacheIdx] = selectedElements;
    }

    return selectedElements;
  }

  isCachedSelectedElements(
    selectedElements: readonly NonDeletedExcalidrawElement[],
  ): boolean {
    // Only cache[0] (includeBoundTextElement=false, includeElementsInFrames=false)
    // is populated directly from nonDeletedElementsMap in exact scene z-order.
    // cache[2]/cache[3] splice frame children before their owning frame (and
    // callers like duplicateDraggedSelection may append to cache[3]).
    return (
      this.selectedElementsCache.elements === this.nonDeletedElements &&
      this.selectedElementsCache.cache[0] === selectedElements
    );
  }

  getNonDeletedFramesLikes(): readonly NonDeleted<ExcalidrawFrameLikeElement>[] {
    return this.nonDeletedFramesLikes;
  }

  getNonDeletedIframeLikes(): readonly Ordered<
    NonDeleted<ExcalidrawIframeLikeElement>
  >[] {
    return this.nonDeletedIframeLikes;
  }

  getElement<T extends ExcalidrawElement>(id: T["id"]): T | null {
    return (this.elementsMap.get(id) as T | undefined) || null;
  }

  getNonDeletedElement(
    id: ExcalidrawElement["id"],
  ): NonDeleted<ExcalidrawElement> | null {
    const element = this.getElement(id);
    if (element && isNonDeletedElement(element)) {
      return element;
    }
    return null;
  }

  /**
   * A utility method to help with updating all scene elements, with the added
   * performance optimization of not renewing the array if no change is made.
   *
   * Maps all current excalidraw elements, invoking the callback for each
   * element. The callback should either return a new mapped element, or the
   * original element if no changes are made. If no changes are made to any
   * element, this results in a no-op. Otherwise, the newly mapped elements
   * are set as the next scene's elements.
   *
   * @returns whether a change was made
   */
  mapElements(
    iteratee: (element: ExcalidrawElement) => ExcalidrawElement,
  ): boolean {
    let didChange = false;
    const newElements = this.elements.map((element) => {
      const nextElement = iteratee(element);
      if (nextElement !== element) {
        didChange = true;
      }
      return nextElement;
    });
    if (didChange) {
      this.replaceAllElements(newElements);
    }
    return didChange;
  }

  replaceAllElements(
    nextElements: ElementsMapOrArray,
    options?: {
      skipValidation?: true;
    },
  ) {
    // we do trust the insertion order on the map, though maybe we shouldn't and should prefer order defined by fractional indices
    const _nextElements = Array.isArray(nextElements)
      ? nextElements
      : toArray(nextElements);

    if (!options?.skipValidation) {
      validateIndicesThrottled(_nextElements);
    }

    const syncedElements = syncInvalidIndices(_nextElements);
    this.elements = syncedElements;
    this.elementsMap.clear();

    const nextNonDeletedElements: Ordered<NonDeletedExcalidrawElement>[] = [];
    // MUST allocate a brand-new Map instance on EVERY replaceAllElements()
    // because downstream WeakMap caches (scrollbars.ts, Renderer.ts) key on
    // `scene.getNonDeletedElementsMap()` object identity.
    const nextNonDeletedElementsMap = new Map() as NonDeletedSceneElementsMap;
    const nextFrameLikes: ExcalidrawFrameLikeElement[] = [];
    const nextNonDeletedFrameLikes: NonDeleted<ExcalidrawFrameLikeElement>[] =
      [];
    const nextNonDeletedIframeLikes: Ordered<
      NonDeleted<ExcalidrawIframeLikeElement>
    >[] = [];
    const nextNonDeletedStickyNotes: Ordered<
      NonDeleted<ExcalidrawStickyNoteElement>
    >[] = [];
    const nextNonDeletedTextElements: Ordered<
      NonDeleted<ExcalidrawTextElement>
    >[] = [];

    for (let i = 0, len = syncedElements.length; i < len; i++) {
      const element = syncedElements[i];
      this.elementsMap.set(element.id, element);

      const type = element.type;
      if (!element.isDeleted) {
        const nonDeleted = element as Ordered<NonDeletedExcalidrawElement>;
        nextNonDeletedElements.push(nonDeleted);
        nextNonDeletedElementsMap.set(nonDeleted.id, nonDeleted);

        if (type === "frame" || type === "magicframe") {
          const frame = nonDeleted as NonDeleted<ExcalidrawFrameLikeElement>;
          nextFrameLikes.push(frame);
          nextNonDeletedFrameLikes.push(frame);
        } else if (type === "iframe" || type === "embeddable") {
          nextNonDeletedIframeLikes.push(
            nonDeleted as Ordered<NonDeleted<ExcalidrawIframeLikeElement>>,
          );
        } else if (type === "stickynote") {
          nextNonDeletedStickyNotes.push(
            nonDeleted as Ordered<NonDeleted<ExcalidrawStickyNoteElement>>,
          );
        } else if (type === "text") {
          nextNonDeletedTextElements.push(
            nonDeleted as Ordered<NonDeleted<ExcalidrawTextElement>>,
          );
        }
      } else if (type === "frame" || type === "magicframe") {
        nextFrameLikes.push(element as ExcalidrawFrameLikeElement);
      }
    }

    this.nonDeletedElements = nextNonDeletedElements;
    this.nonDeletedElementsMap = nextNonDeletedElementsMap;
    this.elementIndexById = null;
    this.hasDuplicateElementIds = false;
    this.hasOrphanBoundText = false;
    this.hasInPlaceIsDeletedMutation = false;
    this.nonDeletedElementsByGroupId = null;
    this.nonDeletedChildrenByFrameId = null;
    this.frames = nextFrameLikes;
    this.nonDeletedFramesLikes = nextNonDeletedFrameLikes;
    this.nonDeletedIframeLikes = nextNonDeletedIframeLikes;
    this.nonDeletedStickyNotes = nextNonDeletedStickyNotes;
    this.nonDeletedTextElements = nextNonDeletedTextElements;

    this.selectedElementsCache.selectedElementIds = null;
    this.selectedElementsCache.elements = null;
    this.selectedElementsCache.cache[0] = null;
    this.selectedElementsCache.cache[1] = null;
    this.selectedElementsCache.cache[2] = null;
    this.selectedElementsCache.cache[3] = null;

    this.triggerUpdate();
  }

  triggerUpdate() {
    this.sceneNonce = randomInteger();

    if (this.callbacks.size > 0) {
      for (const callback of Array.from(this.callbacks)) {
        callback();
      }
    }
  }

  onUpdate(cb: SceneStateCallback): SceneStateCallbackRemover {
    if (this.callbacks.has(cb)) {
      throw new Error();
    }

    this.callbacks.add(cb);

    return () => {
      // may already be gone if the scene was destroyed in the meantime
      // (e.g. listeners of components unmounting along with the editor)
      this.callbacks.delete(cb);
    };
  }

  destroy() {
    this.elements = [];
    this.nonDeletedElements = [];
    this.nonDeletedElementsMap = toBrandedType<NonDeletedSceneElementsMap>(
      new Map(),
    );
    this.nonDeletedFramesLikes = [];
    this.nonDeletedIframeLikes = [];
    this.nonDeletedStickyNotes = [];
    this.nonDeletedTextElements = [];
    this.frames = [];
    this.elementsMap.clear();
    this.elementIndexById = null;
    this.hasDuplicateElementIds = false;
    this.hasOrphanBoundText = false;
    this.hasInPlaceIsDeletedMutation = false;
    this.nonDeletedElementsByGroupId = null;
    this.nonDeletedChildrenByFrameId = null;
    this.selectedElementsCache.selectedElementIds = null;
    this.selectedElementsCache.elements = null;
    this.selectedElementsCache.cache[0] = null;
    this.selectedElementsCache.cache[1] = null;
    this.selectedElementsCache.cache[2] = null;
    this.selectedElementsCache.cache[3] = null;

    // done not for memory leaks, but to guard against possible late fires
    // (I guess?)
    this.callbacks.clear();
  }

  /** low-level - generally use app.insertNewElements() */
  insertElementsAtIndex(
    elements: ExcalidrawElement[],
    /** null indicates end of the array */
    index: number | null,
  ) {
    if (!elements.length) {
      return;
    }

    if (index === null) {
      index = this.elements.length;
    }

    if (!Number.isFinite(index) || index < 0) {
      throw new Error(
        "insertElementAtIndex can only be called with index >= 0",
      );
    }

    const nextElements = [
      ...this.elements.slice(0, index),
      ...elements,
      ...this.elements.slice(index),
    ];

    syncMovedIndices(nextElements, arrayToMap(elements));

    this.replaceAllElements(nextElements);
  }

  /** low-level - generally use app.insertNewElement() */
  insertElement = (element: ExcalidrawElement) => {
    this.insertElementsAtIndex([element], null);
  };

  private ensureElementIndexById() {
    if (this.elementIndexById === null) {
      const indexById = new Map<string, number>();
      const elements = this.elements;
      let hasDup = false;
      let hasOrphan = this.hasOrphanBoundText;
      for (let i = 0; i < elements.length; i++) {
        const el = elements[i];
        const id = el.id;
        // Preserve Array.prototype.findIndex first-seen semantics
        if (!indexById.has(id)) {
          indexById.set(id, i);
        } else {
          hasDup = true;
        }
        if (
          !hasOrphan &&
          !el.isDeleted &&
          el.type === "text" &&
          el.containerId !== null &&
          el.containerId !== undefined
        ) {
          const container = this.nonDeletedElementsMap.get(el.containerId);
          if (
            !container ||
            container.isDeleted ||
            getBoundTextElementId(container) !== id
          ) {
            hasOrphan = true;
          }
        }
      }
      this.elementIndexById = indexById;
      this.hasDuplicateElementIds = hasDup;
      this.hasOrphanBoundText = hasOrphan;
    }
    return this.elementIndexById;
  }

  getElementIndex(elementId: string) {
    return this.ensureElementIndexById().get(elementId) ?? -1;
  }

  /**
   * Returns true iff the lazy `elementIndexById` map is already built (so
   * one-shot commit paths can avoid allocating a throwaway 10k Map on cold scenes).
   */
  hasElementIndexCache() {
    return this.elementIndexById !== null;
  }

  /**
   * Returns true iff the lazy `nonDeletedChildrenByFrameId` map is already
   * built and valid (so one-shot teardown paths like `unwrapFrame` can avoid
   * allocating a throwaway 10k Map right before invalidating it).
   */
  hasNonDeletedChildrenByFrameIdCache() {
    return (
      this.nonDeletedChildrenByFrameId !== null &&
      !this.hasInPlaceIsDeletedMutation
    );
  }

  /**
   * Returns true iff the lazy `nonDeletedElementsByGroupId` map is already
   * built and valid (so one-shot commit paths can avoid allocating a throwaway
   * group index right before invalidating or replacing the scene).
   */
  hasNonDeletedElementsByGroupIdCache() {
    return (
      this.nonDeletedElementsByGroupId !== null &&
      !this.hasInPlaceIsDeletedMutation
    );
  }

  /**
   * Returns true iff every element in `this.elements` has a unique ID.
   * Uses `this.elementsMap` (maintained 1-to-1 with `this.elements`) in O(1)
   * without triggering a lazy `ensureElementIndexById()` map build.
   */
  hasUniqueElementIds() {
    return this.elements.length === this.elementsMap.size;
  }

  /**
   * Returns true iff an in-place `isDeleted` mutation occurred since the last
   * `replaceAllElements()` (meaning `this.elements.length === this.nonDeletedElements.length`
   * no longer implies all elements are non-deleted).
   */
  hasInPlaceIsDeleted() {
    return this.hasInPlaceIsDeletedMutation;
  }

  /**
   * Drops the lazy `nonDeletedChildrenByFrameId` cache after standalone
   * `mutateElement` frame-membership updates that do not call
   * `scene.replaceAllElements()`.
   */
  invalidateFrameChildrenIndex() {
    this.nonDeletedChildrenByFrameId = null;
  }

  /**
   * Returns true iff every element in `this.elements` has a unique ID and
   * every live bound text element is bidirectionally referenced by its
   * non-deleted container's `boundElements` (so O(K) lookups cannot miss
   * duplicate-ID or orphan bound texts).
   */
  hasUniqueIdsWithoutOrphanBoundText() {
    this.ensureElementIndexById();
    return !this.hasDuplicateElementIds && !this.hasOrphanBoundText;
  }

  /**
   * Lazily indexes non-deleted scene elements by each `GroupId` in exact scene
   * z-order. Returns `null` if an in-place `isDeleted` mutation occurred since
   * the last `replaceAllElements()` so callers fall back to an exact scan.
   */
  getNonDeletedElementsByGroupId(): ReadonlyMap<
    GroupId,
    readonly NonDeletedExcalidrawElement[]
  > | null {
    if (this.hasInPlaceIsDeletedMutation) {
      return null;
    }
    if (this.nonDeletedElementsByGroupId === null) {
      const byGroup = new Map<GroupId, NonDeletedExcalidrawElement[]>();
      const nonDeleted = this.nonDeletedElements;
      for (let i = 0; i < nonDeleted.length; i++) {
        const el = nonDeleted[i];
        if (el.isDeleted || el.groupIds.length === 0) {
          continue;
        }
        const gids = el.groupIds;
        for (let g = 0; g < gids.length; g++) {
          const gid = gids[g];
          let bucket = byGroup.get(gid);
          if (!bucket) {
            bucket = [];
            byGroup.set(gid, bucket);
          }
          if (bucket[bucket.length - 1] !== el) {
            bucket.push(el);
          }
        }
      }
      this.nonDeletedElementsByGroupId = byGroup;
    }
    return this.nonDeletedElementsByGroupId;
  }

  /**
   * Lazily indexes non-deleted frame children by `frameId` in exact scene
   * z-order. Returns `null` if an in-place `isDeleted` mutation occurred since
   * the last `replaceAllElements()` so callers fall back to an exact scan.
   */
  getNonDeletedChildrenByFrameId(): ReadonlyMap<
    ExcalidrawFrameLikeElement["id"],
    readonly NonDeletedExcalidrawElement[]
  > | null {
    if (this.hasInPlaceIsDeletedMutation) {
      return null;
    }
    if (this.nonDeletedChildrenByFrameId === null) {
      const byFrame = new Map<
        ExcalidrawFrameLikeElement["id"],
        NonDeletedExcalidrawElement[]
      >();
      const nonDeleted = this.nonDeletedElements;
      for (let i = 0; i < nonDeleted.length; i++) {
        const el = nonDeleted[i];
        if (el.isDeleted || !el.frameId) {
          continue;
        }
        let bucket = byFrame.get(el.frameId);
        if (!bucket) {
          bucket = [];
          byFrame.set(el.frameId, bucket);
        }
        bucket.push(el);
      }
      this.nonDeletedChildrenByFrameId = byFrame;
    }
    return this.nonDeletedChildrenByFrameId;
  }

  getContainerElement = (
    element:
      | (ExcalidrawElement & {
          containerId: ExcalidrawElement["id"] | null;
        })
      | null,
  ) => {
    if (!element) {
      return null;
    }
    if (element.containerId) {
      return this.getElement(element.containerId) || null;
    }
    return null;
  };

  getElementsFromId = (id: string): ExcalidrawElement[] => {
    const elementsMap = this.getNonDeletedElementsMap();
    // first check if the id is an element
    const el = elementsMap.get(id);
    if (el) {
      return [el];
    }

    // then, check if the id is a group
    if (this.nonDeletedElements.length === elementsMap.size) {
      const byGroup = this.getNonDeletedElementsByGroupId();
      if (byGroup !== null) {
        const members = byGroup.get(id);
        return members ? members.slice() : [];
      }
    }
    return getElementsInGroup(elementsMap, id);
  };

  // Mutate an element with passed updates and trigger the component to update. Make sure you
  // are calling it either from a React event handler or within unstable_batchedUpdates().
  mutateElement<TElement extends Mutable<ExcalidrawElement>>(
    element: TElement,
    updates: ElementUpdate<TElement>,
    options: {
      informMutation: boolean;
      isDragging: boolean;
      isBindingEnabled?: boolean;
      isMidpointSnappingEnabled?: boolean;
      elementsMap?: ElementsMap;
    } = {
      informMutation: true,
      isDragging: false,
    },
  ) {
    const elementsMap = options.elementsMap ?? this.getNonDeletedElementsMap();

    const { version: prevVersion, versionNonce: prevVersionNonce } = element;
    const { version: nextVersion, versionNonce: nextVersionNonce } =
      mutateElement(element, elementsMap, updates, options);

    if (prevVersion !== nextVersion || prevVersionNonce !== nextVersionNonce) {
      if (
        "containerId" in updates ||
        "boundElements" in updates ||
        "isDeleted" in updates
      ) {
        this.hasOrphanBoundText = true;
      }
      if ("isDeleted" in updates) {
        this.hasInPlaceIsDeletedMutation = true;
        this.nonDeletedElementsByGroupId = null;
        this.nonDeletedChildrenByFrameId = null;
      } else {
        if ("groupIds" in updates) {
          this.nonDeletedElementsByGroupId = null;
        }
        if ("frameId" in updates) {
          this.nonDeletedChildrenByFrameId = null;
        }
      }
    }

    if (
      options.informMutation &&
      // skip if the element's version hasn't changed, as mutateElement returned the same element
      prevVersion !== nextVersion &&
      // skip if the element is not in the scene (i.e. selection)
      this.elementsMap.has(element.id)
    ) {
      this.triggerUpdate();
    }

    return element;
  }
}
