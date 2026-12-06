import { clamp, round } from "@excalidraw/math";

import { MIN_WIDTH_OR_HEIGHT } from "@excalidraw/common";
import {
  MINIMAL_CROP_SIZE,
  getNonDeletedElements,
  getUncroppedWidthAndHeight,
  updateBoundElements,
} from "@excalidraw/element";
import { resizeSingleElement } from "@excalidraw/element";
import { isImageElement } from "@excalidraw/element";
import { isFrameLikeElement } from "@excalidraw/element";
import { getElementsInResizingFrame } from "@excalidraw/element";
import { replaceAllElementsInFrame } from "@excalidraw/element";

import type {
  ExcalidrawElement,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";

import type { Scene } from "@excalidraw/element";

import DragInput from "./DragInput";
import {
  getSceneChildrenByFrameId,
  getStepSizedValue,
  isPropertyEditable,
} from "./utils";

import type {
  DragFinishedCallbackType,
  DragInputCallbackType,
} from "./DragInput";
import type { AppState } from "../../types";

interface DimensionDragInputProps {
  property: "width" | "height";
  element: NonDeletedExcalidrawElement;
  scene: Scene;
  appState: AppState;
  isElementLocked?: boolean;
}

const STEP_SIZE = 10;
const isPositiveFinite = (value: number): boolean =>
  Number.isFinite(value) && value > 0;
const _shouldKeepAspectRatio = (element: ExcalidrawElement) => {
  return element.type === "image";
};

export const handleDimensionChange: DragInputCallbackType<
  DimensionDragInputProps["property"]
> = ({
  accumulatedChange,
  originalElements,
  originalElementsMap,
  shouldKeepAspectRatio,
  shouldChangeByStepSize,
  nextValue,
  property,
  originalAppState,
  instantChange,
  scene,
  app,
  setAppState,
}) => {
  if (
    (nextValue !== undefined && !Number.isFinite(nextValue)) ||
    (nextValue === undefined &&
      (!Number.isFinite(accumulatedChange) || !Number.isFinite(instantChange)))
  ) {
    return;
  }

  const elementsMap = scene.getNonDeletedElementsMap();
  const origElement = originalElements[0];
  const latestElement = origElement && elementsMap.get(origElement.id);
  if (
    origElement &&
    latestElement &&
    isPropertyEditable(latestElement, property, elementsMap, () =>
      getSceneChildrenByFrameId(scene, elementsMap),
    )
  ) {
    const keepAspectRatio =
      shouldKeepAspectRatio || _shouldKeepAspectRatio(origElement);
    const rawAspectRatio =
      isPositiveFinite(origElement.width) &&
      isPositiveFinite(origElement.height)
        ? origElement.width / origElement.height
        : null;
    const aspectRatio =
      rawAspectRatio !== null && isPositiveFinite(rawAspectRatio)
        ? rawAspectRatio
        : null;
    const effectiveKeepAspectRatio = keepAspectRatio && aspectRatio !== null;

    if (originalAppState.croppingElementId === origElement.id) {
      const element = elementsMap.get(origElement.id);

      if (!element || !isImageElement(element) || !element.crop) {
        return;
      }

      const crop = element.crop;
      let nextCrop = { ...crop };

      const isFlippedByX = element.scale[0] === -1;
      const isFlippedByY = element.scale[1] === -1;

      const { width: uncroppedWidth, height: uncroppedHeight } =
        getUncroppedWidthAndHeight(element);

      const naturalToUncroppedWidthRatio = crop.naturalWidth / uncroppedWidth;
      const naturalToUncroppedHeightRatio =
        crop.naturalHeight / uncroppedHeight;

      if (
        !isPositiveFinite(element.width) ||
        !isPositiveFinite(element.height) ||
        !isPositiveFinite(crop.width) ||
        !isPositiveFinite(crop.height) ||
        !isPositiveFinite(crop.naturalWidth) ||
        !isPositiveFinite(crop.naturalHeight) ||
        !Number.isFinite(crop.x) ||
        !Number.isFinite(crop.y) ||
        !isPositiveFinite(uncroppedWidth) ||
        !isPositiveFinite(uncroppedHeight) ||
        !isPositiveFinite(naturalToUncroppedWidthRatio) ||
        !isPositiveFinite(naturalToUncroppedHeightRatio)
      ) {
        return;
      }

      const MIN_WIDTH = Math.min(
        MINIMAL_CROP_SIZE * naturalToUncroppedWidthRatio,
        crop.width,
      );
      const MIN_HEIGHT = Math.min(
        MINIMAL_CROP_SIZE * naturalToUncroppedHeightRatio,
        crop.height,
      );

      const MAX_POSSIBLE_WIDTH = Math.max(
        MIN_WIDTH,
        isFlippedByX ? crop.width + crop.x : crop.naturalWidth - crop.x,
      );
      const MAX_POSSIBLE_HEIGHT = Math.max(
        MIN_HEIGHT,
        isFlippedByY ? crop.height + crop.y : crop.naturalHeight - crop.y,
      );

      if (nextValue !== undefined) {
        if (property === "width") {
          const nextValueInNatural = nextValue * naturalToUncroppedWidthRatio;

          const nextCropWidth = clamp(
            nextValueInNatural,
            MIN_WIDTH,
            MAX_POSSIBLE_WIDTH,
          );

          nextCrop = {
            ...nextCrop,
            width: nextCropWidth,
            x: isFlippedByX ? crop.x + crop.width - nextCropWidth : crop.x,
          };
        } else if (property === "height") {
          const nextValueInNatural = nextValue * naturalToUncroppedHeightRatio;
          const nextCropHeight = clamp(
            nextValueInNatural,
            MIN_HEIGHT,
            MAX_POSSIBLE_HEIGHT,
          );

          nextCrop = {
            ...nextCrop,
            height: nextCropHeight,
            y: isFlippedByY ? crop.y + crop.height - nextCropHeight : crop.y,
          };
        }

        const nextElementWidth = nextCrop.width / naturalToUncroppedWidthRatio;
        const nextElementHeight =
          nextCrop.height / naturalToUncroppedHeightRatio;
        if (
          !isPositiveFinite(nextCrop.width) ||
          !isPositiveFinite(nextCrop.height) ||
          !Number.isFinite(nextCrop.x) ||
          !Number.isFinite(nextCrop.y) ||
          !isPositiveFinite(nextElementWidth) ||
          !isPositiveFinite(nextElementHeight)
        ) {
          return;
        }

        scene.mutateElement(
          element,
          {
            crop: nextCrop,
            width: nextElementWidth,
            height: nextElementHeight,
          },
          { informMutation: false, isDragging: false },
        );
        updateBoundElements(element, scene, {
          renderEnvironment: app.renderEnvironment,
          informMutation: false,
        });
        scene.triggerUpdate();
        return;
      }

      const changeInWidth =
        (property === "width" ? instantChange : 0) *
        naturalToUncroppedWidthRatio;
      const changeInHeight =
        (property === "height" ? instantChange : 0) *
        naturalToUncroppedHeightRatio;

      const nextCropWidth =
        property === "width"
          ? clamp(crop.width + changeInWidth, MIN_WIDTH, MAX_POSSIBLE_WIDTH)
          : crop.width;

      const nextCropHeight =
        property === "height"
          ? clamp(crop.height + changeInHeight, MIN_HEIGHT, MAX_POSSIBLE_HEIGHT)
          : crop.height;

      nextCrop = {
        ...crop,
        x:
          property === "width" && isFlippedByX
            ? crop.x + crop.width - nextCropWidth
            : crop.x,
        y:
          property === "height" && isFlippedByY
            ? crop.y + crop.height - nextCropHeight
            : crop.y,
        width: nextCropWidth,
        height: nextCropHeight,
      };

      const nextElementWidth = nextCrop.width / naturalToUncroppedWidthRatio;
      const nextElementHeight = nextCrop.height / naturalToUncroppedHeightRatio;
      if (
        !isPositiveFinite(nextCrop.width) ||
        !isPositiveFinite(nextCrop.height) ||
        !Number.isFinite(nextCrop.x) ||
        !Number.isFinite(nextCrop.y) ||
        !isPositiveFinite(nextElementWidth) ||
        !isPositiveFinite(nextElementHeight)
      ) {
        return;
      }

      scene.mutateElement(
        element,
        {
          crop: nextCrop,
          width: nextElementWidth,
          height: nextElementHeight,
        },
        { informMutation: false, isDragging: false },
      );
      updateBoundElements(element, scene, {
        renderEnvironment: app.renderEnvironment,
        informMutation: false,
      });
      scene.triggerUpdate();

      return;
    }

    const origWidth = Number.isFinite(origElement.width)
      ? origElement.width
      : 0;
    const origHeight = Number.isFinite(origElement.height)
      ? origElement.height
      : 0;

    // User types in a value to stats then presses Enter
    if (nextValue !== undefined) {
      const nextWidth = Math.max(
        property === "width"
          ? nextValue
          : effectiveKeepAspectRatio
          ? nextValue * aspectRatio
          : origWidth,
        MIN_WIDTH_OR_HEIGHT,
      );
      const nextHeight = Math.max(
        property === "height"
          ? nextValue
          : effectiveKeepAspectRatio
          ? nextValue / aspectRatio
          : origHeight,
        MIN_WIDTH_OR_HEIGHT,
      );

      if (!isPositiveFinite(nextWidth) || !isPositiveFinite(nextHeight)) {
        return;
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
          shouldMaintainAspectRatio: effectiveKeepAspectRatio,
          renderEnvironment: app.renderEnvironment,
        },
      );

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
      }

      return;
    }

    // Stats slider is dragged
    {
      const changeInWidth = property === "width" ? accumulatedChange : 0;
      const changeInHeight = property === "height" ? accumulatedChange : 0;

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

      if (effectiveKeepAspectRatio) {
        if (property === "width") {
          nextHeight = Math.round((nextWidth / aspectRatio) * 100) / 100;
        } else {
          nextWidth = Math.round(nextHeight * aspectRatio * 100) / 100;
        }
      }

      nextHeight = Math.max(MIN_WIDTH_OR_HEIGHT, nextHeight);
      nextWidth = Math.max(MIN_WIDTH_OR_HEIGHT, nextWidth);

      if (!isPositiveFinite(nextWidth) || !isPositiveFinite(nextHeight)) {
        return;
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
          shouldMaintainAspectRatio: effectiveKeepAspectRatio,
          renderEnvironment: app.renderEnvironment,
        },
      );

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

        setAppState({
          elementsToHighlight: nextElementsInFrame,
        });
      }
    }
  }
};

const handleDragFinished: DragFinishedCallbackType = ({
  setAppState,
  app,
  originalElements,
  originalAppState,
}) => {
  const elementsMap = app.scene.getNonDeletedElementsMap();
  const origElement = originalElements?.[0];
  const latestElement = origElement && elementsMap.get(origElement.id);

  // Handle frame membership update for resized frames
  if (latestElement && isFrameLikeElement(latestElement)) {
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

    setAppState({
      elementsToHighlight: null,
    });
  }
};

const DimensionDragInput = ({
  property,
  element,
  scene,
  appState,
  isElementLocked,
}: DimensionDragInputProps) => {
  const rawDim = property === "width" ? element.width : element.height;
  let value = round(Number.isFinite(rawDim) ? rawDim : 0, 2);

  if (
    appState.croppingElementId &&
    appState.croppingElementId === element.id &&
    isImageElement(element) &&
    element.crop
  ) {
    const { width: uncroppedWidth, height: uncroppedHeight } =
      getUncroppedWidthAndHeight(element);
    if (
      property === "width" &&
      isPositiveFinite(element.crop.naturalWidth) &&
      isPositiveFinite(uncroppedWidth) &&
      Number.isFinite(element.crop.width)
    ) {
      const ratio = uncroppedWidth / element.crop.naturalWidth;
      const nextVal = round(element.crop.width * ratio, 2);
      if (Number.isFinite(nextVal)) {
        value = nextVal;
      }
    }
    if (
      property === "height" &&
      isPositiveFinite(element.crop.naturalHeight) &&
      isPositiveFinite(uncroppedHeight) &&
      Number.isFinite(element.crop.height)
    ) {
      const ratio = uncroppedHeight / element.crop.naturalHeight;
      const nextVal = round(element.crop.height * ratio, 2);
      if (Number.isFinite(nextVal)) {
        value = nextVal;
      }
    }
  }

  return (
    <DragInput
      label={property === "width" ? "W" : "H"}
      elements={[element]}
      dragInputCallback={handleDimensionChange}
      value={value}
      editable={
        isElementLocked !== undefined
          ? !isElementLocked
          : (() => {
              const elementsMap = scene.getNonDeletedElementsMap();
              return isPropertyEditable(element, property, elementsMap, () =>
                getSceneChildrenByFrameId(scene, elementsMap),
              );
            })()
      }
      scene={scene}
      appState={appState}
      property={property}
      dragFinishedCallback={handleDragFinished}
    />
  );
};

export default DimensionDragInput;
