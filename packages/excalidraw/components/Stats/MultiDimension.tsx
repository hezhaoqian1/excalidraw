import { pointFrom, type GlobalPoint, type LocalPoint } from "@excalidraw/math";

import { MIN_WIDTH_OR_HEIGHT } from "@excalidraw/common";
import {
  computeBoundTextPosition,
  getElementsInResizingFrame,
  getNonDeletedElements,
  isArrowElement,
  isBindingElement,
  isBoundToContainer,
  isElbowArrow,
  isFrameLikeElement,
  replaceAllElementsInFrame,
  unbindBindingElement,
  updateBoundArrow,
  updateBoundElements,
} from "@excalidraw/element";
import {
  getStickyNoteResizeIntent,
  isStickyNoteBoundText,
  isStickyNoteElement,
  updateStickyNoteLayout,
} from "@excalidraw/element";
import {
  rescalePointsInElement,
  resizeSingleElement,
} from "@excalidraw/element";
import { getBoundTextElement, handleBindTextResize } from "@excalidraw/element";

import { isTextElement } from "@excalidraw/element";

import { getCommonBounds } from "@excalidraw/utils";

import type {
  ElementsMap,
  ExcalidrawElement,
  FixedSegment,
  NonDeletedExcalidrawElement,
  NonDeletedSceneElementsMap,
} from "@excalidraw/element/types";

import type { RenderEnvironment, Scene } from "@excalidraw/element";

import DragInput from "./DragInput";
import {
  getAtomicUnits,
  getSceneChildrenByFrameId,
  getStepSizedValue,
  isPropertyEditable,
} from "./utils";
import { getElementsInAtomicUnit } from "./utils";

import type {
  DragFinishedCallbackType,
  DragInputCallbackType,
} from "./DragInput";
import type { AtomicUnit } from "./utils";
import type { AppState } from "../../types";

interface MultiDimensionProps {
  property: "width" | "height";
  elements: readonly NonDeletedExcalidrawElement[];
  elementsMap: NonDeletedSceneElementsMap;
  atomicUnits: AtomicUnit[];
  scene: Scene;
  appState: AppState;
}

const STEP_SIZE = 10;

const isPositiveFinite = (value: number): boolean =>
  Number.isFinite(value) && value > 0;

const getResizedUpdates = (
  anchorX: number,
  anchorY: number,
  scale: number,
  origElement: NonDeletedExcalidrawElement,
) => {
  if (
    !isPositiveFinite(scale) ||
    !Number.isFinite(anchorX) ||
    !Number.isFinite(anchorY) ||
    !Number.isFinite(origElement.x) ||
    !Number.isFinite(origElement.y) ||
    !Number.isFinite(origElement.width) ||
    !Number.isFinite(origElement.height)
  ) {
    return null;
  }

  const offsetX = origElement.x - anchorX;
  const offsetY = origElement.y - anchorY;
  const nextWidth = origElement.width * scale;
  const nextHeight = origElement.height * scale;
  const x = anchorX + offsetX * scale;
  const y = anchorY + offsetY * scale;

  if (
    !Number.isFinite(nextWidth) ||
    !Number.isFinite(nextHeight) ||
    nextWidth < 0 ||
    nextHeight < 0 ||
    !Number.isFinite(x) ||
    !Number.isFinite(y)
  ) {
    return null;
  }

  const nextFontSize = isTextElement(origElement)
    ? origElement.fontSize * scale
    : undefined;
  if (nextFontSize !== undefined && !isPositiveFinite(nextFontSize)) {
    return null;
  }

  const rescaled = rescalePointsInElement(
    origElement,
    nextWidth,
    nextHeight,
    false,
  );
  let nextFixedSegments: FixedSegment[] | undefined;
  if (
    isElbowArrow(origElement) &&
    origElement.fixedSegments &&
    rescaled.points
  ) {
    const rescaledPts = rescaled.points;
    nextFixedSegments = [];
    for (let s = 0; s < origElement.fixedSegments.length; s++) {
      const segment = origElement.fixedSegments[s];
      if (segment.index > 0 && segment.index < rescaledPts.length) {
        const startPt = rescaledPts[segment.index - 1];
        const endPt = rescaledPts[segment.index];
        nextFixedSegments.push({
          ...segment,
          start: pointFrom<LocalPoint>(startPt[0], startPt[1]),
          end: pointFrom<LocalPoint>(endPt[0], endPt[1]),
        });
      }
    }
  }

  return {
    width: nextWidth,
    height: nextHeight,
    x,
    y,
    ...rescaled,
    ...(isElbowArrow(origElement) && nextFixedSegments !== undefined
      ? {
          fixedSegments: nextFixedSegments,
          startIsSpecial: origElement.startIsSpecial,
          endIsSpecial: origElement.endIsSpecial,
        }
      : {}),
    ...(nextFontSize !== undefined ? { fontSize: nextFontSize } : {}),
  };
};

const syncArrowBoundTextPosition = (
  arrow: NonDeletedExcalidrawElement,
  scene: Scene,
) => {
  if (!isArrowElement(arrow)) {
    return;
  }
  const elementsMap = scene.getNonDeletedElementsMap();
  const boundText = getBoundTextElement(arrow, elementsMap);
  if (boundText && isBoundToContainer(boundText)) {
    const nextPos = computeBoundTextPosition(arrow, boundText, elementsMap);
    if (
      Number.isFinite(nextPos.x) &&
      Number.isFinite(nextPos.y) &&
      (nextPos.x !== boundText.x || nextPos.y !== boundText.y)
    ) {
      scene.mutateElement(boundText, nextPos, {
        informMutation: false,
        isDragging: false,
      });
    }
  }
};

const syncBoundArrowLabelsForElement = (
  element: NonDeletedExcalidrawElement,
  scene: Scene,
) => {
  if (isArrowElement(element)) {
    syncArrowBoundTextPosition(element, scene);
    return;
  }
  const boundElements = element.boundElements;
  if (!boundElements) {
    return;
  }
  const elementsMap = scene.getNonDeletedElementsMap();
  for (let i = 0; i < boundElements.length; i++) {
    if (boundElements[i].type === "arrow") {
      const boundArrow = elementsMap.get(boundElements[i].id);
      if (boundArrow) {
        syncArrowBoundTextPosition(boundArrow, scene);
      }
    }
  }
};

const resizeElementInGroup = (
  anchorX: number,
  anchorY: number,
  property: MultiDimensionProps["property"],
  scale: number,
  latestElement: NonDeletedExcalidrawElement,
  origElement: NonDeletedExcalidrawElement,
  originalElementsMap: ElementsMap,
  groupElementIds: ReadonlySet<ExcalidrawElement["id"]>,
  scene: Scene,
  renderEnvironment?: RenderEnvironment,
) => {
  const elementsMap = scene.getNonDeletedElementsMap();

  if (
    isTextElement(latestElement) &&
    (isStickyNoteBoundText(latestElement, elementsMap) ||
      (latestElement.containerId !== null &&
        groupElementIds.has(latestElement.containerId) &&
        elementsMap.has(latestElement.containerId)))
  ) {
    // Container/arrow owns its bound text's fontSize, wrapping, and position
    // (Pass 1a containers via updateStickyNoteLayout/handleBindTextResize,
    // Pass 1b arrows via updateBoundArrow/handleBindTextResize/computeBoundTextPosition).
    return;
  }

  const updates = getResizedUpdates(anchorX, anchorY, scale, origElement);
  if (!updates) {
    return;
  }

  if (isBindingElement(latestElement)) {
    const hasExternalStart =
      !!latestElement.startBinding &&
      !groupElementIds.has(latestElement.startBinding.elementId);
    const hasExternalEnd =
      !!latestElement.endBinding &&
      !groupElementIds.has(latestElement.endBinding.elementId);

    if (scale === 1 && (hasExternalStart || hasExternalEnd)) {
      // Group did not scale (and never scaled earlier in this gesture, or its
      // external ends would already be unbound); preserve routing performed by
      // any earlier atomic unit that resized the external target.
      return;
    }

    if (scale !== 1) {
      if (hasExternalStart) {
        unbindBindingElement(latestElement, "start", scene, {
          informMutation: false,
        });
      }
      if (hasExternalEnd) {
        unbindBindingElement(latestElement, "end", scene, {
          informMutation: false,
        });
      }
    }
  }

  scene.mutateElement(latestElement, updates, {
    informMutation: false,
    isDragging: false,
  });

  if (
    isBindingElement(latestElement) &&
    (latestElement.startBinding || latestElement.endBinding) &&
    (!isElbowArrow(latestElement) ||
      (updates.fixedSegments !== undefined && updates.fixedSegments.length > 0))
  ) {
    updateBoundArrow(
      latestElement,
      scene,
      scene.getNonDeletedElementsMap(),
      renderEnvironment,
      false,
      false,
    );
  }

  if (isStickyNoteElement(latestElement)) {
    // group scaling is uniform: base height and font ceiling scale with the
    // note (empty notes included); Pass 2 in resizeGroup handles bound arrows
    updateStickyNoteLayout(latestElement, scene, {
      ...getStickyNoteResizeIntent(
        latestElement,
        originalElementsMap,
        property === "width" ? "e" : "s",
        { proportional: true, fromCenter: false },
      ),
      anchor: "top",
      renderEnvironment,
      bindings: false,
      informMutation: false,
    });
    return;
  }

  const boundTextElement = getBoundTextElement(
    origElement,
    originalElementsMap,
  );
  if (boundTextElement) {
    const newFontSize = boundTextElement.fontSize * scale;
    const latestBoundTextElement = elementsMap.get(boundTextElement.id);
    if (
      latestBoundTextElement &&
      isTextElement(latestBoundTextElement) &&
      isPositiveFinite(newFontSize)
    ) {
      scene.mutateElement(
        latestBoundTextElement,
        {
          fontSize: newFontSize,
        },
        { informMutation: false, isDragging: false },
      );
      handleBindTextResize(
        latestElement,
        scene,
        property === "width" ? "e" : "s",
        true,
        false,
        false,
        renderEnvironment,
        false,
      );
      syncArrowBoundTextPosition(latestElement, scene);
    }
  }
};

const resizeGroup = (
  nextWidth: number,
  nextHeight: number,
  initialWidth: number,
  initialHeight: number,
  anchor: GlobalPoint,
  property: MultiDimensionProps["property"],
  latestElements: NonDeletedExcalidrawElement[],
  originalElements: NonDeletedExcalidrawElement[],
  originalElementsMap: ElementsMap,
  scene: Scene,
  renderEnvironment?: RenderEnvironment,
) => {
  // keep aspect ratio for groups by scaling uniformly along the edited axis
  const initialSize = property === "width" ? initialWidth : initialHeight;
  const targetSize = property === "width" ? nextWidth : nextHeight;
  if (
    !isPositiveFinite(initialSize) ||
    !isPositiveFinite(targetSize) ||
    !Number.isFinite(anchor[0]) ||
    !Number.isFinite(anchor[1])
  ) {
    return;
  }

  const scale = targetSize / initialSize;
  if (!isPositiveFinite(scale)) {
    return;
  }

  const groupElementIds = new Set<ExcalidrawElement["id"]>(
    latestElements.map((el) => el.id),
  );

  // Pass 1a: scale all non-binding elements first so bindable targets
  // (including sticky notes and bound-text containers) settle before any
  // grouped bound arrow snaps or routes against them.
  for (let i = 0; i < originalElements.length; i++) {
    const origElement = originalElements[i];
    if (isBindingElement(origElement)) {
      continue;
    }
    const latestElement = latestElements[i];

    resizeElementInGroup(
      anchor[0],
      anchor[1],
      property,
      scale,
      latestElement,
      origElement,
      originalElementsMap,
      groupElementIds,
      scene,
      renderEnvironment,
    );
  }

  // Pass 1b: scale grouped binding elements (simple, curved, and elbow arrows)
  // against final Pass 1a target coordinates.
  for (let i = 0; i < originalElements.length; i++) {
    const origElement = originalElements[i];
    if (!isBindingElement(origElement)) {
      continue;
    }
    const latestElement = latestElements[i];

    resizeElementInGroup(
      anchor[0],
      anchor[1],
      property,
      scale,
      latestElement,
      origElement,
      originalElementsMap,
      groupElementIds,
      scene,
      renderEnvironment,
    );
  }

  // Pass 2: re-route bound arrows attached to any element in the group once
  // against final group coordinates, skipping arrows scaled inside the group.
  const updatedArrowIds = new Set<ExcalidrawElement["id"]>();
  for (let i = 0; i < latestElements.length; i++) {
    updateBoundElements(latestElements[i], scene, {
      simultaneouslyUpdated: latestElements,
      renderEnvironment,
      informMutation: false,
      updatedArrowIds,
    });
  }
  for (const arrowId of updatedArrowIds) {
    const arrow = scene.getNonDeletedElement(arrowId);
    if (arrow) {
      syncArrowBoundTextPosition(arrow, scene);
    }
  }
};

const handleDimensionChange: DragInputCallbackType<
  MultiDimensionProps["property"]
> = ({
  accumulatedChange,
  originalElements,
  originalElementsMap,
  originalAppState,
  shouldChangeByStepSize,
  nextValue,
  scene,
  property,
  setAppState,
  app,
}) => {
  let elementsMap = scene.getNonDeletedElementsMap();
  const atomicUnits = getAtomicUnits(originalElements, originalAppState);
  const getChildrenByFrameId = () =>
    getSceneChildrenByFrameId(scene, elementsMap);

  if (nextValue !== undefined) {
    if (!Number.isFinite(nextValue)) {
      return;
    }
    for (const atomicUnit of atomicUnits) {
      const currentElementsMap = elementsMap;
      const getCurrentChildrenByFrameId = () =>
        getSceneChildrenByFrameId(scene, currentElementsMap);
      const elementsInUnit = getElementsInAtomicUnit(
        atomicUnit,
        currentElementsMap,
        originalElementsMap,
      );

      if (elementsInUnit.length > 1) {
        if (
          elementsInUnit.some(
            (el) =>
              !isPropertyEditable(
                el.latest,
                property,
                currentElementsMap,
                getCurrentChildrenByFrameId,
              ),
          )
        ) {
          continue;
        }
        const latestElements = elementsInUnit.map((el) => el.latest!);
        const originalElements = elementsInUnit.map((el) => el.original!);
        const [x1, y1, x2, y2] = getCommonBounds(originalElements);
        const initialWidth = x2 - x1;
        const initialHeight = y2 - y1;
        const nextWidth = Math.max(
          MIN_WIDTH_OR_HEIGHT,
          property === "width" ? Math.max(0, nextValue) : initialWidth,
        );
        const nextHeight = Math.max(
          MIN_WIDTH_OR_HEIGHT,
          property === "height" ? Math.max(0, nextValue) : initialHeight,
        );

        resizeGroup(
          nextWidth,
          nextHeight,
          initialWidth,
          initialHeight,
          pointFrom(x1, y1),
          property,
          latestElements,
          originalElements,
          originalElementsMap,
          scene,
          app.renderEnvironment,
        );
      } else {
        const [el] = elementsInUnit;
        const latestElement = el?.latest;
        const origElement = el?.original;

        if (
          latestElement &&
          origElement &&
          isPropertyEditable(
            latestElement,
            property,
            currentElementsMap,
            getCurrentChildrenByFrameId,
          )
        ) {
          let nextWidth =
            property === "width"
              ? Math.max(0, nextValue)
              : Number.isFinite(latestElement.width)
              ? latestElement.width
              : 0;
          if (property === "width") {
            if (shouldChangeByStepSize) {
              nextWidth = getStepSizedValue(nextWidth, STEP_SIZE);
            } else {
              nextWidth = Math.round(nextWidth);
            }
          }

          let nextHeight =
            property === "height"
              ? Math.max(0, nextValue)
              : Number.isFinite(latestElement.height)
              ? latestElement.height
              : 0;
          if (property === "height") {
            if (shouldChangeByStepSize) {
              nextHeight = getStepSizedValue(nextHeight, STEP_SIZE);
            } else {
              nextHeight = Math.round(nextHeight);
            }
          }

          nextWidth = Math.max(MIN_WIDTH_OR_HEIGHT, nextWidth);
          nextHeight = Math.max(MIN_WIDTH_OR_HEIGHT, nextHeight);
          if (!isPositiveFinite(nextWidth) || !isPositiveFinite(nextHeight)) {
            continue;
          }

          resizeSingleElement(
            nextWidth,
            nextHeight,
            latestElement,
            origElement,
            originalElementsMap,
            scene,
            property === "width" ? "e" : "s",
            {
              shouldInformMutation: false,
              renderEnvironment: app.renderEnvironment,
            },
          );
          syncBoundArrowLabelsForElement(latestElement, scene);

          // Handle frame membership update for resized frames
          if (isFrameLikeElement(latestElement)) {
            const nextElementsInFrame = getElementsInResizingFrame(
              scene.getElementsIncludingDeleted(),
              latestElement,
              originalAppState,
              scene.getNonDeletedElementsMap(),
            );

            const updatedElements = replaceAllElementsInFrame(
              scene.getElementsIncludingDeleted(),
              nextElementsInFrame,
              latestElement,
            );

            scene.replaceAllElements(updatedElements);
            elementsMap = scene.getNonDeletedElementsMap();
          }
        }
      }
    }

    scene.triggerUpdate();

    return;
  }

  if (!Number.isFinite(accumulatedChange)) {
    return;
  }

  const changeInWidth = property === "width" ? accumulatedChange : 0;
  const changeInHeight = property === "height" ? accumulatedChange : 0;
  const elementsToHighlight: NonDeletedExcalidrawElement[] = [];

  for (const atomicUnit of atomicUnits) {
    const elementsInUnit = getElementsInAtomicUnit(
      atomicUnit,
      elementsMap,
      originalElementsMap,
    );

    if (elementsInUnit.length > 1) {
      if (
        elementsInUnit.some(
          (el) =>
            !isPropertyEditable(
              el.latest,
              property,
              elementsMap,
              getChildrenByFrameId,
            ),
        )
      ) {
        continue;
      }
      const latestElements = elementsInUnit.map((el) => el.latest!);
      const originalElements = elementsInUnit.map((el) => el.original!);

      const [x1, y1, x2, y2] = getCommonBounds(originalElements);
      const initialWidth = x2 - x1;
      const initialHeight = y2 - y1;
      let nextWidth = Math.max(0, initialWidth + changeInWidth);
      if (property === "width") {
        if (shouldChangeByStepSize) {
          nextWidth = getStepSizedValue(nextWidth, STEP_SIZE);
        } else {
          nextWidth = Math.round(nextWidth);
        }
      }

      let nextHeight = Math.max(0, initialHeight + changeInHeight);
      if (property === "height") {
        if (shouldChangeByStepSize) {
          nextHeight = getStepSizedValue(nextHeight, STEP_SIZE);
        } else {
          nextHeight = Math.round(nextHeight);
        }
      }

      nextWidth = Math.max(MIN_WIDTH_OR_HEIGHT, nextWidth);
      nextHeight = Math.max(MIN_WIDTH_OR_HEIGHT, nextHeight);

      resizeGroup(
        nextWidth,
        nextHeight,
        initialWidth,
        initialHeight,
        pointFrom(x1, y1),
        property,
        latestElements,
        originalElements,
        originalElementsMap,
        scene,
        app.renderEnvironment,
      );
    } else {
      const [el] = elementsInUnit;
      const latestElement = el?.latest;
      const origElement = el?.original;

      if (
        latestElement &&
        origElement &&
        isPropertyEditable(
          latestElement,
          property,
          elementsMap,
          getChildrenByFrameId,
        )
      ) {
        const origWidth = Number.isFinite(origElement.width)
          ? origElement.width
          : 0;
        const origHeight = Number.isFinite(origElement.height)
          ? origElement.height
          : 0;
        let nextWidth = Math.max(0, origWidth + changeInWidth);
        if (property === "width") {
          if (shouldChangeByStepSize) {
            nextWidth = getStepSizedValue(nextWidth, STEP_SIZE);
          } else {
            nextWidth = Math.round(nextWidth);
          }
        }

        let nextHeight = Math.max(0, origHeight + changeInHeight);
        if (property === "height") {
          if (shouldChangeByStepSize) {
            nextHeight = getStepSizedValue(nextHeight, STEP_SIZE);
          } else {
            nextHeight = Math.round(nextHeight);
          }
        }

        nextWidth = Math.max(MIN_WIDTH_OR_HEIGHT, nextWidth);
        nextHeight = Math.max(MIN_WIDTH_OR_HEIGHT, nextHeight);
        if (!isPositiveFinite(nextWidth) || !isPositiveFinite(nextHeight)) {
          continue;
        }

        resizeSingleElement(
          nextWidth,
          nextHeight,
          latestElement,
          origElement,
          originalElementsMap,
          scene,
          property === "width" ? "e" : "s",
          {
            shouldInformMutation: false,
            renderEnvironment: app.renderEnvironment,
          },
        );
        syncBoundArrowLabelsForElement(latestElement, scene);

        // Handle highlighting frame element candidates
        if (isFrameLikeElement(latestElement)) {
          const nextElementsInFrame = getNonDeletedElements(
            getElementsInResizingFrame(
              scene.getElementsIncludingDeleted(),
              latestElement,
              originalAppState,
              scene.getNonDeletedElementsMap(),
            ),
          );

          elementsToHighlight.push(...nextElementsInFrame);
        }
      }
    }
  }

  setAppState({
    elementsToHighlight,
  });

  scene.triggerUpdate();
};

const handleDragFinished: DragFinishedCallbackType = ({
  setAppState,
  app,
  originalElements,
  originalAppState,
}) => {
  if (!originalElements?.length) {
    return;
  }
  let hadStandaloneFrame = false;

  // Handle frame membership update only for standalone unlocked frame units
  // (matching handleDimensionChange, which skips locked/grouped frames).
  for (const atomicUnit of getAtomicUnits(originalElements, originalAppState)) {
    const elementsMap = app.scene.getNonDeletedElementsMap();
    const elementsInUnit = getElementsInAtomicUnit(atomicUnit, elementsMap);
    if (elementsInUnit.length !== 1) {
      continue;
    }
    const latestElement = elementsInUnit[0]?.latest;
    if (latestElement && isFrameLikeElement(latestElement)) {
      hadStandaloneFrame = true;
      if (
        isPropertyEditable(latestElement, "width", elementsMap, () =>
          getSceneChildrenByFrameId(app.scene, elementsMap),
        )
      ) {
        const nextElementsInFrame = getElementsInResizingFrame(
          app.scene.getElementsIncludingDeleted(),
          latestElement,
          originalAppState,
          elementsMap,
        );

        const updatedElements = replaceAllElementsInFrame(
          app.scene.getElementsIncludingDeleted(),
          nextElementsInFrame,
          latestElement,
        );

        app.scene.replaceAllElements(updatedElements);
      }
    }
  }

  if (hadStandaloneFrame) {
    setAppState({
      elementsToHighlight: null,
    });
  }
};

const MultiDimension = ({
  property,
  elements,
  elementsMap,
  atomicUnits,
  scene,
  appState,
}: MultiDimensionProps) => {
  // Do not memoize on `elementsMap` alone: Scene.mutateElement updates elements
  // in place without replacing the Map or `atomicUnits` references.
  const sizes = atomicUnits
    .map((atomicUnit) => {
      const elementsInUnit = getElementsInAtomicUnit(atomicUnit, elementsMap);
      if (elementsInUnit.length === 0) {
        return null;
      }

      if (elementsInUnit.length > 1) {
        const [x1, y1, x2, y2] = getCommonBounds(
          elementsInUnit.map((el) => el.latest),
        );
        return (
          Math.round((property === "width" ? x2 - x1 : y2 - y1) * 100) / 100
        );
      }
      const [el] = elementsInUnit;

      return (
        Math.round(
          (property === "width" ? el.latest.width : el.latest.height) * 100,
        ) / 100
      );
    })
    .filter((size): size is number => size !== null && Number.isFinite(size));

  const value =
    new Set(sizes).size === 1 ? Math.round(sizes[0] * 100) / 100 : "Mixed";

  // Do not memoize on `elementsMap` alone: Scene.mutateElement updates elements
  // in place without replacing the Map reference (e.g. toggling a frame's lock).
  const getChildrenByFrameId = () =>
    getSceneChildrenByFrameId(scene, elementsMap);
  const editable = atomicUnits.some((atomicUnit) => {
    const elementsInUnit = getElementsInAtomicUnit(atomicUnit, elementsMap);
    return (
      elementsInUnit.length > 0 &&
      elementsInUnit.every((el) =>
        isPropertyEditable(
          el.latest,
          property,
          elementsMap,
          getChildrenByFrameId,
        ),
      )
    );
  });

  return (
    <DragInput
      label={property === "width" ? "W" : "H"}
      elements={elements}
      dragInputCallback={handleDimensionChange}
      value={value}
      editable={editable}
      appState={appState}
      property={property}
      scene={scene}
      dragFinishedCallback={handleDragFinished}
    />
  );
};

export default MultiDimension;
