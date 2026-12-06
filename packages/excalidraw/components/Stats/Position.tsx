import { clamp, pointFrom, pointRotateRads, round } from "@excalidraw/math";

import {
  getFlipAdjustedCropPosition,
  getUncroppedWidthAndHeight,
} from "@excalidraw/element";
import { isImageElement } from "@excalidraw/element";

import type {
  ElementsMap,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";

import type { Scene } from "@excalidraw/element";

import StatsDragInput from "./DragInput";
import {
  getSceneChildrenByFrameId,
  getStepSizedValue,
  isPropertyEditable,
  moveElement,
  STEP_SIZE,
} from "./utils";

import type { DragInputCallbackType } from "./DragInput";
import type { AppState } from "../../types";

interface PositionProps {
  property: "x" | "y";
  element: NonDeletedExcalidrawElement;
  elementsMap: ElementsMap;
  scene: Scene;
  appState: AppState;
  isElementLocked?: boolean;
}

const isPositiveFinite = (value: number): boolean =>
  Number.isFinite(value) && value > 0;

const handlePositionChange: DragInputCallbackType<"x" | "y"> = ({
  accumulatedChange,
  instantChange,
  originalElements,
  originalElementsMap,
  shouldChangeByStepSize,
  nextValue,
  property,
  scene,
  originalAppState,
  app,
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
  if (!origElement) {
    return;
  }
  const latestElement = elementsMap.get(origElement.id);
  if (
    !latestElement ||
    !isPropertyEditable(latestElement, property, elementsMap, () =>
      getSceneChildrenByFrameId(scene, elementsMap),
    )
  ) {
    return;
  }
  const [cx, cy] = [
    origElement.x + origElement.width / 2,
    origElement.y + origElement.height / 2,
  ];
  const [topLeftX, topLeftY] = pointRotateRads(
    pointFrom(origElement.x, origElement.y),
    pointFrom(cx, cy),
    origElement.angle,
  );

  if (originalAppState.croppingElementId === origElement.id) {
    const element = latestElement;

    if (!isImageElement(element) || !element.crop) {
      return;
    }

    const crop = element.crop;
    let nextCrop = crop;
    const isFlippedByX = element.scale[0] === -1;
    const isFlippedByY = element.scale[1] === -1;
    const { width: uncroppedWidth, height: uncroppedHeight } =
      getUncroppedWidthAndHeight(element);
    const naturalToUncroppedWidthRatio = crop.naturalWidth / uncroppedWidth;
    const naturalToUncroppedHeightRatio = crop.naturalHeight / uncroppedHeight;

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

    const maxCropX = Math.max(0, crop.naturalWidth - crop.width);
    const maxCropY = Math.max(0, crop.naturalHeight - crop.height);

    if (nextValue !== undefined) {
      if (property === "x") {
        const nextValueInNatural = nextValue * naturalToUncroppedWidthRatio;

        if (isFlippedByX) {
          nextCrop = {
            ...crop,
            x: clamp(
              crop.naturalWidth - nextValueInNatural - crop.width,
              0,
              maxCropX,
            ),
          };
        } else {
          nextCrop = {
            ...crop,
            x: clamp(nextValueInNatural, 0, maxCropX),
          };
        }
      }

      if (property === "y") {
        const nextValueInNatural = nextValue * naturalToUncroppedHeightRatio;

        if (isFlippedByY) {
          nextCrop = {
            ...crop,
            y: clamp(
              crop.naturalHeight - nextValueInNatural - crop.height,
              0,
              maxCropY,
            ),
          };
        } else {
          nextCrop = {
            ...crop,
            y: clamp(nextValueInNatural, 0, maxCropY),
          };
        }
      }

      if (!Number.isFinite(nextCrop.x) || !Number.isFinite(nextCrop.y)) {
        return;
      }

      scene.mutateElement(element, {
        crop: nextCrop,
      });

      return;
    }

    const changeInX =
      (property === "x" ? instantChange : 0) *
      naturalToUncroppedWidthRatio *
      (isFlippedByX ? -1 : 1);
    const changeInY =
      (property === "y" ? instantChange : 0) *
      naturalToUncroppedHeightRatio *
      (isFlippedByY ? -1 : 1);

    nextCrop = {
      ...crop,
      x: property === "x" ? clamp(crop.x + changeInX, 0, maxCropX) : crop.x,
      y: property === "y" ? clamp(crop.y + changeInY, 0, maxCropY) : crop.y,
    };

    if (!Number.isFinite(nextCrop.x) || !Number.isFinite(nextCrop.y)) {
      return;
    }

    scene.mutateElement(element, {
      crop: nextCrop,
    });

    return;
  }

  if (nextValue !== undefined) {
    const newTopLeftX = property === "x" ? nextValue : topLeftX;
    const newTopLeftY = property === "y" ? nextValue : topLeftY;
    if (!Number.isFinite(newTopLeftX) || !Number.isFinite(newTopLeftY)) {
      return;
    }
    moveElement(
      newTopLeftX,
      newTopLeftY,
      origElement,
      scene,
      app.state,
      originalElementsMap,
      true,
      app.renderEnvironment,
    );
    return;
  }

  const changeInTopX = property === "x" ? accumulatedChange : 0;
  const changeInTopY = property === "y" ? accumulatedChange : 0;

  const newTopLeftX =
    property === "x"
      ? Math.round(
          shouldChangeByStepSize
            ? getStepSizedValue(origElement.x + changeInTopX, STEP_SIZE)
            : topLeftX + changeInTopX,
        )
      : topLeftX;

  const newTopLeftY =
    property === "y"
      ? Math.round(
          shouldChangeByStepSize
            ? getStepSizedValue(origElement.y + changeInTopY, STEP_SIZE)
            : topLeftY + changeInTopY,
        )
      : topLeftY;

  if (!Number.isFinite(newTopLeftX) || !Number.isFinite(newTopLeftY)) {
    return;
  }

  moveElement(
    newTopLeftX,
    newTopLeftY,
    origElement,
    scene,
    app.state,
    originalElementsMap,
    true,
    app.renderEnvironment,
  );
};

const Position = ({
  property,
  element,
  elementsMap,
  scene,
  appState,
  isElementLocked,
}: PositionProps) => {
  const [topLeftX, topLeftY] = pointRotateRads(
    pointFrom(element.x, element.y),
    pointFrom(element.x + element.width / 2, element.y + element.height / 2),
    element.angle,
  );
  const rawPos = property === "x" ? topLeftX : topLeftY;
  let value = round(Number.isFinite(rawPos) ? rawPos : 0, 2);

  if (
    appState.croppingElementId === element.id &&
    isImageElement(element) &&
    element.crop
  ) {
    const flipAdjustedPosition = getFlipAdjustedCropPosition(element);

    if (flipAdjustedPosition) {
      const rawCropPos =
        property === "x" ? flipAdjustedPosition.x : flipAdjustedPosition.y;
      if (Number.isFinite(rawCropPos)) {
        value = round(rawCropPos, 2);
      }
    }
  }

  return (
    <StatsDragInput
      label={property === "x" ? "X" : "Y"}
      elements={[element]}
      dragInputCallback={handlePositionChange}
      scene={scene}
      value={value}
      editable={
        isElementLocked !== undefined
          ? !isElementLocked
          : isPropertyEditable(element, property, elementsMap, () =>
              getSceneChildrenByFrameId(scene, elementsMap),
            )
      }
      property={property}
      appState={appState}
    />
  );
};

export default Position;
