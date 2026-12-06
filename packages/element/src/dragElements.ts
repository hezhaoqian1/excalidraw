import {
  type Bounds,
  TEXT_AUTOWRAP_THRESHOLD,
  getGridPoint,
  getFontString,
  DRAGGING_THRESHOLD,
} from "@excalidraw/common";

import type {
  AppState,
  NormalizedZoomValue,
  NullableGridSize,
  PointerDownState,
} from "@excalidraw/excalidraw/types";

import type { NonDeletedExcalidrawElement } from "@excalidraw/element/types";

import {
  getFrameArrowIdsToReattach,
  getSimultaneouslyUpdatedElementIds,
  moveFrameArrows,
  unbindBindingElement,
  updateBoundElements,
} from "./binding";
import { getCommonBounds } from "./bounds";
import { getPerfectElementSize } from "./sizeHelpers";
import { getMinTextElementWidth } from "./textMeasurements";
import {
  isArrowElement,
  isElbowArrow,
  isFrameLikeElement,
  isImageElement,
  isTextElement,
} from "./typeChecks";

import type { RenderEnvironment } from "./renderEnvironment";
import type { Scene } from "./Scene";

import type {
  ElementsMap,
  ExcalidrawArrowElement,
  ExcalidrawElement,
  ExcalidrawTextElement,
} from "./types";

type TrackedDragArrow = {
  arrow: ExcalidrawArrowElement;
  startBindingId: ExcalidrawElement["id"] | null;
  endBindingId: ExcalidrawElement["id"] | null;
  frameId: ExcalidrawElement["frameId"];
};

type DragSelectedElementsCache = {
  elementsMap: ReturnType<Scene["getNonDeletedElementsMap"]>;
  nonDeletedElements: ReturnType<Scene["getNonDeletedElements"]>;
  originalElements: PointerDownState["originalElements"];
  originalElementsSize: number;
  selectedElementsRef: readonly NonDeletedExcalidrawElement[] | null;
  selectedElementsSnapshot: readonly NonDeletedExcalidrawElement[];
  elementsToUpdateArray: readonly NonDeletedExcalidrawElement[];
  elementsToUpdateFrameIds: readonly ExcalidrawElement["frameId"][];
  origElements: readonly ExcalidrawElement[];
  origCommonBounds: Bounds;
  elementsToUpdateIds: ReadonlySet<ExcalidrawElement["id"]>;
  frameArrowIds: ReadonlySet<ExcalidrawElement["id"]>;
  trackedArrows: readonly TrackedDragArrow[];
};

const dragSelectedElementsCache = new WeakMap<
  PointerDownState,
  DragSelectedElementsCache
>();

const isDragCacheValid = (
  cache: DragSelectedElementsCache,
  elementsMap: ReturnType<Scene["getNonDeletedElementsMap"]>,
  nonDeletedElements: ReturnType<Scene["getNonDeletedElements"]>,
  originalElements: PointerDownState["originalElements"],
  selectedElements: readonly NonDeletedExcalidrawElement[],
  isCachedSelected: boolean,
): boolean => {
  if (
    cache.elementsMap !== elementsMap ||
    cache.nonDeletedElements !== nonDeletedElements ||
    cache.originalElements !== originalElements ||
    cache.originalElementsSize !== originalElements.size ||
    cache.selectedElementsSnapshot.length !== selectedElements.length
  ) {
    return false;
  }

  if (!(isCachedSelected && cache.selectedElementsRef === selectedElements)) {
    for (let i = 0; i < selectedElements.length; i++) {
      if (cache.selectedElementsSnapshot[i] !== selectedElements[i]) {
        return false;
      }
    }
  }

  for (let i = 0; i < cache.trackedArrows.length; i++) {
    const tracked = cache.trackedArrows[i];
    const arrow = tracked.arrow;
    if (
      (arrow.startBinding?.elementId ?? null) !== tracked.startBindingId ||
      (arrow.endBinding?.elementId ?? null) !== tracked.endBindingId ||
      arrow.frameId !== tracked.frameId
    ) {
      return false;
    }
  }

  for (let i = 0; i < cache.elementsToUpdateArray.length; i++) {
    const el = cache.elementsToUpdateArray[i];
    if (
      el.isDeleted ||
      el.frameId !== cache.elementsToUpdateFrameIds[i] ||
      originalElements.get(el.id) !== cache.origElements[i]
    ) {
      return false;
    }
  }

  return true;
};

export const dragSelectedElements = (
  pointerDownState: PointerDownState,
  _selectedElements: NonDeletedExcalidrawElement[],
  offset: { x: number; y: number },
  scene: Scene,
  snapOffset: {
    x: number;
    y: number;
  },
  gridSize: NullableGridSize,
  /** measures the labels of the bound arrows the drag moves */
  renderEnvironment?: RenderEnvironment,
) => {
  if (
    _selectedElements.length === 1 &&
    isElbowArrow(_selectedElements[0]) &&
    (_selectedElements[0].startBinding || _selectedElements[0].endBinding)
  ) {
    return;
  }

  const elementsMap = scene.getNonDeletedElementsMap();
  const nonDeletedElements = scene.getNonDeletedElements();
  const originalElements = pointerDownState.originalElements;
  const isCachedSelected =
    (typeof scene.hasInPlaceIsDeleted !== "function" ||
      !scene.hasInPlaceIsDeleted()) &&
    typeof scene.isCachedSelectedElements === "function" &&
    scene.isCachedSelectedElements(_selectedElements);

  let cached = dragSelectedElementsCache.get(pointerDownState);
  if (
    !cached ||
    !isDragCacheValid(
      cached,
      elementsMap,
      nonDeletedElements,
      originalElements,
      _selectedElements,
      isCachedSelected,
    )
  ) {
    let hasBoundElbowArrow = false;
    for (let i = 0; i < _selectedElements.length; i++) {
      const el = _selectedElements[i];
      if (isElbowArrow(el) && el.startBinding && el.endBinding) {
        hasBoundElbowArrow = true;
        break;
      }
    }

    let selectedElements: readonly NonDeletedExcalidrawElement[] =
      _selectedElements;
    if (hasBoundElbowArrow) {
      const selectedElementIds = new Set<ExcalidrawElement["id"]>();
      for (let i = 0; i < _selectedElements.length; i++) {
        selectedElementIds.add(_selectedElements[i].id);
      }
      selectedElements = _selectedElements.filter((element) => {
        if (
          isElbowArrow(element) &&
          element.startBinding &&
          element.endBinding
        ) {
          return (
            selectedElementIds.has(element.startBinding.elementId) &&
            selectedElementIds.has(element.endBinding.elementId)
          );
        }

        return true;
      });
    }

    // we do not want a frame and its elements to be selected at the same time
    // but when it happens (due to some bug), we want to avoid updating element
    // in the frame twice, hence the use of set
    const elementsToUpdate = new Set<NonDeletedExcalidrawElement>(
      selectedElements,
    );
    let frameIds: Set<ExcalidrawElement["id"]> | null = null;
    for (let i = 0; i < selectedElements.length; i++) {
      const el = selectedElements[i];
      if (isFrameLikeElement(el)) {
        if (!frameIds) {
          frameIds = new Set<ExcalidrawElement["id"]>();
        }
        frameIds.add(el.id);
      }
    }

    if (frameIds !== null) {
      const childrenByFrameId =
        typeof scene.getNonDeletedChildrenByFrameId === "function" &&
        nonDeletedElements.length === elementsMap.size
          ? scene.getNonDeletedChildrenByFrameId()
          : null;
      if (childrenByFrameId !== null && frameIds.size === 1) {
        const soleFrameId = frameIds.values().next().value!;
        const children = childrenByFrameId.get(soleFrameId);
        if (children) {
          for (let i = 0; i < children.length; i++) {
            const child = children[i];
            if (
              !child.isDeleted &&
              child.frameId === soleFrameId &&
              elementsMap.get(child.id) === child
            ) {
              elementsToUpdate.add(child);
            }
          }
        }
      } else if (
        childrenByFrameId !== null &&
        typeof scene.hasUniqueElementIds === "function" &&
        scene.hasUniqueElementIds()
      ) {
        const collectedChildren: NonDeletedExcalidrawElement[] = [];
        for (const frameId of frameIds) {
          const children = childrenByFrameId.get(frameId);
          if (children) {
            for (let i = 0; i < children.length; i++) {
              const child = children[i];
              if (
                !child.isDeleted &&
                child.frameId === frameId &&
                elementsMap.get(child.id) === child
              ) {
                collectedChildren.push(child);
              }
            }
          }
        }
        if (collectedChildren.length > 1) {
          collectedChildren.sort(
            (a, b) => scene.getElementIndex(a.id) - scene.getElementIndex(b.id),
          );
        }
        for (let i = 0; i < collectedChildren.length; i++) {
          elementsToUpdate.add(collectedChildren[i]);
        }
      } else {
        for (let i = 0; i < nonDeletedElements.length; i++) {
          const element = nonDeletedElements[i];
          if (
            !element.isDeleted &&
            element.frameId &&
            frameIds.has(element.frameId)
          ) {
            elementsToUpdate.add(element);
          }
        }
      }
    }

    const elementsToUpdateArray: NonDeletedExcalidrawElement[] = [];
    const elementsToUpdateFrameIds: ExcalidrawElement["frameId"][] = [];
    const origElements: ExcalidrawElement[] = [];

    for (const element of elementsToUpdate) {
      const origElement = originalElements.get(element.id);
      // if original element is not set (e.g. when you duplicate during a drag
      // operation), exit to avoid undefined behavior
      if (!origElement) {
        return;
      }
      elementsToUpdateArray.push(element);
      elementsToUpdateFrameIds.push(element.frameId);
      origElements.push(origElement);
    }

    // one array for the whole update, so that every element's bound-arrow
    // update and the unbinding checks share its cached id set
    const elementsToUpdateIds = getSimultaneouslyUpdatedElementIds(
      elementsToUpdateArray,
    );
    const frameArrowIds = getFrameArrowIdsToReattach(elementsToUpdateArray);
    const origCommonBounds = getCommonBounds(origElements, originalElements);

    const trackedArrows: TrackedDragArrow[] = [];
    let seenTrackedArrowIds: Set<ExcalidrawElement["id"]> | null = null;
    for (let i = 0; i < _selectedElements.length; i++) {
      const el = _selectedElements[i];
      if (isArrowElement(el)) {
        if (!seenTrackedArrowIds) {
          seenTrackedArrowIds = new Set<ExcalidrawElement["id"]>();
        }
        if (!seenTrackedArrowIds.has(el.id)) {
          seenTrackedArrowIds.add(el.id);
          trackedArrows.push({
            arrow: el,
            startBindingId: el.startBinding?.elementId ?? null,
            endBindingId: el.endBinding?.elementId ?? null,
            frameId: el.frameId,
          });
        }
      }
    }
    for (let i = 0; i < elementsToUpdateArray.length; i++) {
      const el = elementsToUpdateArray[i];
      if (isArrowElement(el)) {
        if (!seenTrackedArrowIds) {
          seenTrackedArrowIds = new Set<ExcalidrawElement["id"]>();
        }
        if (!seenTrackedArrowIds.has(el.id)) {
          seenTrackedArrowIds.add(el.id);
          trackedArrows.push({
            arrow: el,
            startBindingId: el.startBinding?.elementId ?? null,
            endBindingId: el.endBinding?.elementId ?? null,
            frameId: el.frameId,
          });
        }
      }
    }

    cached = {
      elementsMap,
      nonDeletedElements,
      originalElements,
      originalElementsSize: originalElements.size,
      selectedElementsRef: isCachedSelected ? _selectedElements : null,
      selectedElementsSnapshot: _selectedElements.slice(),
      elementsToUpdateArray,
      elementsToUpdateFrameIds,
      origElements,
      origCommonBounds,
      elementsToUpdateIds,
      frameArrowIds,
      trackedArrows,
    };
    dragSelectedElementsCache.set(pointerDownState, cached);
  }

  const {
    elementsToUpdateArray,
    origElements,
    origCommonBounds,
    elementsToUpdateIds,
    frameArrowIds,
  } = cached;

  const adjustedOffset = calculateOffset(
    origCommonBounds,
    offset,
    snapOffset,
    gridSize,
  );

  const mutateOptions = {
    informMutation: false,
    isDragging: false,
    elementsMap,
  };
  const elementsWithExternalArrows: NonDeletedExcalidrawElement[] = [];
  const hasFrameArrows = frameArrowIds.size > 0;
  let didMutate = false;

  // Pass 1: translate all selected/frame elements (except frame arrows to
  // reattach) and unbind dragged arrows whose targets are not moving.
  for (let i = 0; i < elementsToUpdateArray.length; i++) {
    const element = elementsToUpdateArray[i];
    if (hasFrameArrows && frameArrowIds.has(element.id)) {
      // moved with their frame once the rest has (below)
      continue;
    }
    if (!isArrowElement(element)) {
      if (
        updateElementCoords(
          pointerDownState,
          element,
          scene,
          adjustedOffset,
          mutateOptions,
          !didMutate,
          origElements[i],
        )
      ) {
        didMutate = true;
      }

      const boundElements = element.boundElements;
      if (boundElements && boundElements.length > 0) {
        // skip arrow labels since we calculate its position during render
        let handledBoundText = false;
        let hasExternalArrow = false;
        for (let b = 0; b < boundElements.length; b++) {
          const bound = boundElements[b];
          const isSimultaneouslyUpdated = elementsToUpdateIds.has(bound.id);
          let resolvedBound: NonDeletedExcalidrawElement | undefined;
          if (!handledBoundText && bound.type === "text") {
            handledBoundText = true;
            if (!isSimultaneouslyUpdated) {
              resolvedBound = elementsMap.get(bound.id);
              if (
                resolvedBound &&
                updateElementCoords(
                  pointerDownState,
                  resolvedBound,
                  scene,
                  adjustedOffset,
                  mutateOptions,
                  !didMutate,
                )
              ) {
                didMutate = true;
              }
            }
          }
          if (!hasExternalArrow && !isSimultaneouslyUpdated) {
            const boundEl = resolvedBound ?? elementsMap.get(bound.id);
            if (boundEl && boundEl.type === "arrow") {
              hasExternalArrow = true;
            }
          }
        }
        if (hasExternalArrow) {
          elementsWithExternalArrows.push(element);
        }
      }
    } else if (
      // NOTE: Add a little initial drag to the arrow dragging when the arrow
      // is the single element being dragged to avoid accidentally unbinding
      // the arrow when the user just wants to select it.
      elementsToUpdateArray.length > 1 ||
      Math.max(Math.abs(adjustedOffset.x), Math.abs(adjustedOffset.y)) >
        DRAGGING_THRESHOLD ||
      (!element.startBinding && !element.endBinding)
    ) {
      if (
        updateElementCoords(
          pointerDownState,
          element,
          scene,
          adjustedOffset,
          mutateOptions,
          !didMutate,
          origElements[i],
        )
      ) {
        didMutate = true;
      }

      const shouldUnbindStart = element.startBinding
        ? !elementsToUpdateIds.has(element.startBinding.elementId)
        : true;
      const shouldUnbindEnd = element.endBinding
        ? !elementsToUpdateIds.has(element.endBinding.elementId)
        : true;
      if (shouldUnbindStart || shouldUnbindEnd) {
        // NOTE: Moving the bound arrow should unbind it, otherwise we would
        // have weird situations, like 0 lenght arrow when the user moves
        // the arrow outside a filled shape suddenly forcing the arrow start
        // and end point to jump "outside" the shape.
        if (shouldUnbindStart) {
          const unboundId = unbindBindingElement(element, "start", scene, {
            informMutation: false,
          });
          if (
            !didMutate &&
            unboundId !== null &&
            (scene.getElement(element.id) !== null ||
              scene.getElement(unboundId) !== null)
          ) {
            didMutate = true;
          }
        }
        if (shouldUnbindEnd) {
          const unboundId = unbindBindingElement(element, "end", scene, {
            informMutation: false,
          });
          if (
            !didMutate &&
            unboundId !== null &&
            (scene.getElement(element.id) !== null ||
              scene.getElement(unboundId) !== null)
          ) {
            didMutate = true;
          }
        }
      }
    }
  }

  // Pass 2: update bound arrows and frame arrows now that every moved element
  // has its final Pass 1 coordinates, deduplicating shared arrows and keeping
  // all mutations batched under a single scene.triggerUpdate().
  if (elementsWithExternalArrows.length > 0) {
    const updatedArrowIds = new Set<ExcalidrawElement["id"]>();
    for (let i = 0; i < elementsWithExternalArrows.length; i++) {
      if (
        updateBoundElements(elementsWithExternalArrows[i], scene, {
          simultaneouslyUpdated: elementsToUpdateArray,
          renderEnvironment,
          informMutation: false,
          updatedArrowIds,
        })
      ) {
        didMutate = true;
      }
    }
  }

  if (
    hasFrameArrows &&
    moveFrameArrows(frameArrowIds, adjustedOffset, scene, {
      originalElements: pointerDownState.originalElements,
      renderEnvironment,
      informMutation: false,
    })
  ) {
    didMutate = true;
  }

  if (didMutate) {
    scene.triggerUpdate();
  }
};

const calculateOffset = (
  commonBounds: Bounds,
  dragOffset: { x: number; y: number },
  snapOffset: { x: number; y: number },
  gridSize: NullableGridSize,
): { x: number; y: number } => {
  const [x, y] = commonBounds;
  let nextX = x + dragOffset.x + snapOffset.x;
  let nextY = y + dragOffset.y + snapOffset.y;

  if (gridSize && (snapOffset.x === 0 || snapOffset.y === 0)) {
    const [nextGridX, nextGridY] = getGridPoint(
      x + dragOffset.x,
      y + dragOffset.y,
      gridSize,
    );

    if (snapOffset.x === 0) {
      nextX = nextGridX;
    }

    if (snapOffset.y === 0) {
      nextY = nextGridY;
    }
  }
  return {
    x: nextX - x,
    y: nextY - y,
  };
};

const updateElementCoords = (
  pointerDownState: PointerDownState,
  element: ExcalidrawElement,
  scene: Scene,
  dragOffset: { x: number; y: number },
  mutateOptions: {
    informMutation: boolean;
    isDragging: boolean;
    elementsMap: ElementsMap;
  },
  checkMutated: boolean,
  cachedOriginalElement?: ExcalidrawElement,
): boolean => {
  const originalElement =
    cachedOriginalElement ??
    pointerDownState.originalElements.get(element.id) ??
    element;

  const nextX = originalElement.x + dragOffset.x;
  const nextY = originalElement.y + dragOffset.y;

  if (element.x === nextX && element.y === nextY) {
    return false;
  }

  const prevVersion = element.version;
  scene.mutateElement(
    element,
    {
      x: nextX,
      y: nextY,
    },
    mutateOptions,
  );
  return (
    checkMutated &&
    element.version !== prevVersion &&
    scene.getElement(element.id) !== null
  );
};

export const getDragOffsetXY = (
  selectedElements: NonDeletedExcalidrawElement[],
  x: number,
  y: number,
  elementsMap?: ElementsMap,
): [number, number] => {
  const [x1, y1] = getCommonBounds(selectedElements, elementsMap);
  return [x - x1, y - y1];
};

/**
 * Sizes a text element as it is dragged out.
 *
 * A dragged text pins one point and grows away from it; `anchorRatio` says
 * where along the box that point sits — 0 for its left edge, 1 for its right,
 * 0.5 for its centre.
 *
 * A free text pins the point the drag started from and takes the ratio from
 * the drag direction, so it can be pulled either way. A text bound to an arrow
 * endpoint instead pins whatever the binding placed it against and takes the
 * ratio from its alignment — which is also what keeps it from growing back
 * over the arrow, since dragging that way makes no progress rather than
 * flipping the box around.
 */
export const dragNewTextElement = ({
  newElement,
  anchorX,
  anchorRatio,
  pointerX,
  nextY,
  zoom,
  scene,
  renderEnvironment,
  informMutation = true,
}: {
  newElement: ExcalidrawTextElement;
  anchorX: number;
  /** 0 = anchored by its left edge, 1 = by its right, 0.5 = by its centre */
  anchorRatio: number;
  pointerX: number;
  /** free text re-tops itself to the drag origin; a bound one must not move */
  nextY?: number;
  zoom: NormalizedZoomValue;
  scene: Scene;
  renderEnvironment?: RenderEnvironment;
  informMutation?: boolean;
}) => {
  const offset = pointerX - anchorX;

  // how far the pointer has travelled away from the anchor along the direction
  // the box may grow — negative once it heads back the other way
  const reach =
    anchorRatio === 0 ? offset : anchorRatio === 1 ? -offset : Math.abs(offset);

  const width = Math.max(
    // a centred box grows on both sides, so it widens at twice the reach
    anchorRatio === 0.5 ? reach * 2 : reach,
    getMinTextElementWidth(
      getFontString({
        fontSize: newElement.fontSize,
        fontFamily: newElement.fontFamily,
      }),
      newElement.lineHeight,
      renderEnvironment,
    ),
  );

  scene.mutateElement(
    newElement,
    {
      x: anchorX - width * anchorRatio,
      ...(nextY === undefined ? {} : { y: nextY }),
      width,
      ...(reach > TEXT_AUTOWRAP_THRESHOLD / zoom ? { autoResize: false } : {}),
    },
    { informMutation, isDragging: false },
  );
};

export const dragNewElement = ({
  newElement,
  elementType,
  originX,
  originY,
  x,
  y,
  width,
  height,
  shouldMaintainAspectRatio,
  shouldResizeFromCenter,
  zoom,
  scene,
  renderEnvironment,
  widthAspectRatio = null,
  originOffset = null,
  informMutation = true,
}: {
  newElement: NonDeletedExcalidrawElement;
  elementType: AppState["activeTool"]["type"];
  originX: number;
  originY: number;
  x: number;
  y: number;
  width: number;
  height: number;
  shouldMaintainAspectRatio: boolean;
  shouldResizeFromCenter: boolean;
  zoom: NormalizedZoomValue;
  scene: Scene;
  renderEnvironment?: RenderEnvironment;
  /** whether to keep given aspect ratio when `isResizeWithSidesSameLength` is
      true */
  widthAspectRatio?: number | null;
  originOffset?: {
    x: number;
    y: number;
  } | null;
  informMutation?: boolean;
}) => {
  if (shouldMaintainAspectRatio && newElement.type !== "selection") {
    if (widthAspectRatio) {
      height = width / widthAspectRatio;
    } else {
      // Depending on where the cursor is at (x, y) relative to where the starting point is
      // (originX, originY), we use ONLY width or height to control size increase.
      // This allows the cursor to always "stick" to one of the sides of the bounding box.
      if (Math.abs(y - originY) > Math.abs(x - originX)) {
        ({ width, height } = getPerfectElementSize(
          elementType,
          height,
          x < originX ? -width : width,
        ));
      } else {
        ({ width, height } = getPerfectElementSize(
          elementType,
          width,
          y < originY ? -height : height,
        ));
      }

      if (height < 0) {
        height = -height;
      }
    }
  }

  if (isTextElement(newElement)) {
    // a text is only ever sized horizontally — its height follows the wrapped
    // content — so it grows away from the point the drag started at
    dragNewTextElement({
      newElement,
      anchorX: originX + (originOffset?.x ?? 0),
      anchorRatio: shouldResizeFromCenter ? 0.5 : x < originX ? 1 : 0,
      pointerX: x,
      nextY: originY + (originOffset?.y ?? 0),
      zoom,
      scene,
      renderEnvironment,
      informMutation,
    });
    return;
  }

  let newX = x < originX ? originX - width : originX;
  let newY = y < originY ? originY - height : originY;

  if (shouldResizeFromCenter) {
    width += width;
    height += height;
    newX = originX - width / 2;
    newY = originY - height / 2;
  }

  if (width !== 0 && height !== 0) {
    let imageInitialDimension = null;
    if (isImageElement(newElement)) {
      imageInitialDimension = {
        initialWidth: width,
        initialHeight: height,
      };
    }

    scene.mutateElement(
      newElement,
      {
        x: newX + (originOffset?.x ?? 0),
        y: newY + (originOffset?.y ?? 0),
        width,
        height,
        ...imageInitialDimension,
      },
      { informMutation, isDragging: false },
    );
  }
};
