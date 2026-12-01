import {
  type Radians,
  pointFrom,
  pointRotateRads,
  vector,
  vectorFromPoint,
  vectorNormalize,
  vectorSubtract,
  vectorAdd,
  vectorScale,
  pointFromVector,
  clamp,
  isCloseTo,
} from "@excalidraw/math";

import type { Bounds } from "@excalidraw/common";

import { elementCenterPoint, getElementAbsoluteCoords } from "./bounds";
import { getNextSingleWidthAndHeightFromPointer } from "./resizeElements";

import type { TransformHandleDirection } from "./transformHandles";
import type { ElementsMap, ExcalidrawImageElement, ImageCrop } from "./types";

export const MINIMAL_CROP_SIZE = 10;

const isPositiveFinite = (value: number): boolean =>
  Number.isFinite(value) && value > 0;

const getUnchangedCropResult = (element: ExcalidrawImageElement) => ({
  x: Number.isFinite(element.x) ? element.x : 0,
  y: Number.isFinite(element.y) ? element.y : 0,
  width: Number.isFinite(element.width) ? element.width : 0,
  height: Number.isFinite(element.height) ? element.height : 0,
  crop: element.crop,
});

const hasValidCropDimensions = (crop: ImageCrop | null): boolean =>
  !crop ||
  (isPositiveFinite(crop.width) &&
    isPositiveFinite(crop.height) &&
    isPositiveFinite(crop.naturalWidth) &&
    isPositiveFinite(crop.naturalHeight) &&
    Number.isFinite(crop.x) &&
    Number.isFinite(crop.y));

/**
 * Crops the image (as it was at the drag's start) as resizing it would
 * resize it, as far as the image reaches.
 */
export const cropElement = (
  element: ExcalidrawImageElement,
  elementsMap: ElementsMap,
  transformHandle: TransformHandleDirection,
  naturalWidth: number,
  naturalHeight: number,
  pointerX: number,
  pointerY: number,
  {
    shouldMaintainAspectRatio = false,
    shouldResizeFromCenter = false,
  }: {
    shouldMaintainAspectRatio?: boolean;
    shouldResizeFromCenter?: boolean;
  } = {},
) => {
  const { width, height } = element;
  if (
    !isPositiveFinite(width) ||
    !isPositiveFinite(height) ||
    !isPositiveFinite(naturalWidth) ||
    !isPositiveFinite(naturalHeight) ||
    !Number.isFinite(element.x) ||
    !Number.isFinite(element.y) ||
    !Number.isFinite(element.angle) ||
    !Number.isFinite(pointerX) ||
    !Number.isFinite(pointerY) ||
    !hasValidCropDimensions(element.crop)
  ) {
    return getUnchangedCropResult(element);
  }
  const { width: uncroppedWidth, height: uncroppedHeight } =
    getUncroppedWidthAndHeight(element);
  if (!isPositiveFinite(uncroppedWidth) || !isPositiveFinite(uncroppedHeight)) {
    return getUnchangedCropResult(element);
  }
  const { x: left, y: top } = getFlipAdjustedCropPosition(element) ?? {
    x: 0,
    y: 0,
  };

  let { nextWidth, nextHeight } = getNextSingleWidthAndHeightFromPointer(
    element,
    element,
    transformHandle,
    pointerX,
    pointerY,
    { shouldResizeFromCenter },
  );
  if (!Number.isFinite(nextWidth) || !Number.isFinite(nextHeight)) {
    return getUnchangedCropResult(element);
  }

  // what stays put, as a fraction of the size: the opposite side (0 or 1),
  // or the center (also of a side handle's other axis, which keeping the
  // aspect ratio changes)
  const anchorX =
    shouldResizeFromCenter || !/[ew]/.test(transformHandle)
      ? 0.5
      : transformHandle.includes("w")
      ? 1
      : 0;
  const anchorY =
    shouldResizeFromCenter || !/[ns]/.test(transformHandle)
      ? 0.5
      : transformHandle.includes("n")
      ? 1
      : 0;
  // as far as the image reaches from what stays put
  const getMaxSize = (
    anchor: number,
    offset: number,
    size: number,
    uncroppedSize: number,
  ) => {
    const before = offset + anchor * size;
    const after = uncroppedSize - before;
    return anchor === 0
      ? after
      : anchor === 1
      ? before
      : Math.min(before, after) * 2;
  };
  // (an image already smaller than the minimal size crops no smaller)
  const minWidth = Math.min(MINIMAL_CROP_SIZE, width);
  const minHeight = Math.min(MINIMAL_CROP_SIZE, height);
  const maxWidth = Math.max(
    minWidth,
    getMaxSize(anchorX, left, width, uncroppedWidth),
  );
  const maxHeight = Math.max(
    minHeight,
    getMaxSize(anchorY, top, height, uncroppedHeight),
  );

  if (shouldMaintainAspectRatio) {
    const ratio = width / height;
    if (!isPositiveFinite(ratio)) {
      return getUnchangedCropResult(element);
    }
    const minAspectWidth = Math.max(minWidth, minHeight * ratio);
    const maxAspectWidth = Math.max(
      minAspectWidth,
      Math.min(maxWidth, maxHeight * ratio),
    );
    // as resizing, by a side handle's axis, or the one a corner grows most —
    // but an axis dragged past what stays put has no size (rather than flips)
    nextWidth = clamp(
      transformHandle === "n" || transformHandle === "s"
        ? nextHeight * ratio
        : transformHandle === "e" || transformHandle === "w"
        ? nextWidth
        : Math.max(nextWidth, nextHeight * ratio),
      minAspectWidth,
      maxAspectWidth,
    );
    nextHeight = nextWidth / ratio;
  } else {
    nextWidth = clamp(nextWidth, minWidth, maxWidth);
    nextHeight = clamp(nextHeight, minHeight, maxHeight);
  }

  if (!isPositiveFinite(nextWidth) || !isPositiveFinite(nextHeight)) {
    return getUnchangedCropResult(element);
  }

  const x1 = anchorX * (width - nextWidth);
  const y1 = anchorY * (height - nextHeight);

  return (
    cropElementToBounds(element, elementsMap, naturalWidth, naturalHeight, [
      x1,
      y1,
      x1 + nextWidth,
      y1 + nextHeight,
    ]) ?? getUnchangedCropResult(element)
  );
};

/**
 * Crops the image to `bounds`, relative to the element as shown (flipped).
 */
const cropElementToBounds = (
  element: ExcalidrawImageElement,
  elementsMap: ElementsMap,
  naturalWidth: number,
  naturalHeight: number,
  [x1, y1, x2, y2]: Bounds,
) => {
  if (
    !isPositiveFinite(element.width) ||
    !isPositiveFinite(element.height) ||
    !isPositiveFinite(naturalWidth) ||
    !isPositiveFinite(naturalHeight) ||
    !Number.isFinite(element.x) ||
    !Number.isFinite(element.y) ||
    !Number.isFinite(element.angle) ||
    !Number.isFinite(x1) ||
    !Number.isFinite(y1) ||
    !Number.isFinite(x2) ||
    !Number.isFinite(y2)
  ) {
    return null;
  }
  const sourceCropWidth = element.crop?.width ?? naturalWidth;
  const sourceCropHeight = element.crop?.height ?? naturalHeight;
  const sourceCropX = element.crop?.x ?? 0;
  const sourceCropY = element.crop?.y ?? 0;
  if (
    !isPositiveFinite(sourceCropWidth) ||
    !isPositiveFinite(sourceCropHeight) ||
    !Number.isFinite(sourceCropX) ||
    !Number.isFinite(sourceCropY)
  ) {
    return null;
  }
  // the image's natural pixels per element unit
  const scaleX = sourceCropWidth / element.width;
  const scaleY = sourceCropHeight / element.height;
  const width = x2 - x1;
  const height = y2 - y1;
  if (
    !isPositiveFinite(scaleX) ||
    !isPositiveFinite(scaleY) ||
    !isPositiveFinite(width) ||
    !isPositiveFinite(height)
  ) {
    return null;
  }
  const [centerX, centerY] = pointRotateRads(
    pointFrom(element.x + (x1 + x2) / 2, element.y + (y1 + y2) / 2),
    elementCenterPoint(element, elementsMap),
    element.angle,
  );
  const crop = {
    x:
      sourceCropX +
      (element.scale[0] === -1 ? element.width - x2 : x1) * scaleX,
    y:
      sourceCropY +
      (element.scale[1] === -1 ? element.height - y2 : y1) * scaleY,
    width: width * scaleX,
    height: height * scaleY,
    naturalWidth,
    naturalHeight,
  };
  const nextX = centerX - width / 2;
  const nextY = centerY - height / 2;
  if (
    !Number.isFinite(nextX) ||
    !Number.isFinite(nextY) ||
    !Number.isFinite(crop.x) ||
    !Number.isFinite(crop.y) ||
    !isPositiveFinite(crop.width) ||
    !isPositiveFinite(crop.height)
  ) {
    return null;
  }

  return {
    x: nextX,
    y: nextY,
    width,
    height,
    // reset crop to null if we're back to orig size
    crop:
      isCloseTo(crop.width, naturalWidth) &&
      isCloseTo(crop.height, naturalHeight)
        ? null
        : crop,
  };
};

/**
 * Uncrops the image on the handle's side (a corner's two); mirrored, on the
 * opposite side(s) too.
 */
export const uncropElementSides = (
  element: ExcalidrawImageElement,
  elementsMap: ElementsMap,
  handle: TransformHandleDirection,
  mirrored = false,
) => {
  if (
    !element.crop ||
    !isPositiveFinite(element.width) ||
    !isPositiveFinite(element.height) ||
    !Number.isFinite(element.x) ||
    !Number.isFinite(element.y) ||
    !Number.isFinite(element.angle) ||
    !hasValidCropDimensions(element.crop)
  ) {
    return null;
  }
  const { width, height } = getUncroppedWidthAndHeight(element);
  const flipAdjusted = getFlipAdjustedCropPosition(element);
  if (!flipAdjusted || !isPositiveFinite(width) || !isPositiveFinite(height)) {
    return null;
  }
  const { x: left, y: top } = flipAdjusted;
  const uncrops = (side: string, opposite: string) =>
    handle.includes(side) || (mirrored && handle.includes(opposite));

  const x1 = uncrops("w", "e") ? -left : 0;
  const y1 = uncrops("n", "s") ? -top : 0;
  const x2 = uncrops("e", "w") ? width - left : element.width;
  const y2 = uncrops("s", "n") ? height - top : element.height;
  if (!isPositiveFinite(x2 - x1) || !isPositiveFinite(y2 - y1)) {
    return null;
  }

  return cropElementToBounds(
    element,
    elementsMap,
    element.crop.naturalWidth,
    element.crop.naturalHeight,
    [x1, y1, x2, y2],
  );
};

// refer to https://link.excalidraw.com/l/6rfy1007QOo/6stx5PmRn0k
export const getUncroppedImageElement = (
  element: ExcalidrawImageElement,
  elementsMap: ElementsMap,
) => {
  if (element.crop) {
    const { width, height } = getUncroppedWidthAndHeight(element);

    const [x1, y1, x2, y2, cx, cy] = getElementAbsoluteCoords(
      element,
      elementsMap,
    );

    const angle = Number.isFinite(element.angle)
      ? element.angle
      : (0 as Radians);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);

    const topLeftVector = vectorFromPoint(
      pointRotateRads(pointFrom(x1, y1), pointFrom(cx, cy), angle),
    );
    const topRightVector = vectorFromPoint(
      pointRotateRads(pointFrom(x2, y1), pointFrom(cx, cy), angle),
    );
    const topEdgeVector = vectorSubtract(topRightVector, topLeftVector);
    const topEdgeNormalized =
      !Number.isFinite(topEdgeVector[0]) ||
      !Number.isFinite(topEdgeVector[1]) ||
      (topEdgeVector[0] === 0 && topEdgeVector[1] === 0)
        ? vector(cos, sin)
        : vectorNormalize(topEdgeVector);
    const bottomLeftVector = vectorFromPoint(
      pointRotateRads(pointFrom(x1, y2), pointFrom(cx, cy), angle),
    );
    const leftEdgeVector = vectorSubtract(bottomLeftVector, topLeftVector);
    const leftEdgeNormalized =
      !Number.isFinite(leftEdgeVector[0]) ||
      !Number.isFinite(leftEdgeVector[1]) ||
      (leftEdgeVector[0] === 0 && leftEdgeVector[1] === 0)
        ? vector(-sin, cos)
        : vectorNormalize(leftEdgeVector);

    const { x: cropX, y: cropY } = getFlipAdjustedNaturalCropPosition(
      element.crop,
      element.scale,
    );

    const horizontalOffset =
      isPositiveFinite(element.crop.naturalWidth) &&
      Number.isFinite(cropX) &&
      Number.isFinite(width)
        ? (-cropX * width) / element.crop.naturalWidth
        : 0;
    const verticalOffset =
      isPositiveFinite(element.crop.naturalHeight) &&
      Number.isFinite(cropY) &&
      Number.isFinite(height)
        ? (-cropY * height) / element.crop.naturalHeight
        : 0;

    const rotatedTopLeft = vectorAdd(
      vectorAdd(
        topLeftVector,
        vectorScale(
          topEdgeNormalized,
          Number.isFinite(horizontalOffset) ? horizontalOffset : 0,
        ),
      ),
      vectorScale(
        leftEdgeNormalized,
        Number.isFinite(verticalOffset) ? verticalOffset : 0,
      ),
    );

    const center = pointFromVector(
      vectorAdd(
        vectorAdd(rotatedTopLeft, vectorScale(topEdgeNormalized, width / 2)),
        vectorScale(leftEdgeNormalized, height / 2),
      ),
    );

    const unrotatedTopLeft = pointRotateRads(
      pointFromVector(rotatedTopLeft),
      center,
      -angle as Radians,
    );

    const uncroppedElement: ExcalidrawImageElement = {
      ...element,
      x: Number.isFinite(unrotatedTopLeft[0])
        ? unrotatedTopLeft[0]
        : Number.isFinite(element.x)
        ? element.x
        : 0,
      y: Number.isFinite(unrotatedTopLeft[1])
        ? unrotatedTopLeft[1]
        : Number.isFinite(element.y)
        ? element.y
        : 0,
      width: Number.isFinite(width)
        ? width
        : Number.isFinite(element.width)
        ? element.width
        : 0,
      height: Number.isFinite(height)
        ? height
        : Number.isFinite(element.height)
        ? element.height
        : 0,
      crop: null,
    };

    return uncroppedElement;
  }

  return element;
};

export const getUncroppedWidthAndHeight = (element: ExcalidrawImageElement) => {
  const safeWidth = Number.isFinite(element.width) ? element.width : 0;
  const safeHeight = Number.isFinite(element.height) ? element.height : 0;

  if (element.crop) {
    const {
      width: cropWidth,
      height: cropHeight,
      naturalWidth,
      naturalHeight,
    } = element.crop;

    const hasValidWidth =
      isPositiveFinite(cropWidth) && isPositiveFinite(naturalWidth);
    const hasValidHeight =
      isPositiveFinite(cropHeight) && isPositiveFinite(naturalHeight);

    const width = hasValidWidth
      ? safeWidth / (cropWidth / naturalWidth)
      : safeWidth;
    const height = hasValidHeight
      ? safeHeight / (cropHeight / naturalHeight)
      : safeHeight;

    return {
      width: Number.isFinite(width) ? width : safeWidth,
      height: Number.isFinite(height) ? height : safeHeight,
    };
  }

  return {
    width: safeWidth,
    height: safeHeight,
  };
};

const getFlipAdjustedNaturalCropPosition = (
  crop: ImageCrop,
  scale: ExcalidrawImageElement["scale"],
) => {
  const rawX =
    scale[0] === -1 ? crop.naturalWidth - crop.width - crop.x : crop.x;
  const rawY =
    scale[1] === -1 ? crop.naturalHeight - crop.height - crop.y : crop.y;

  return {
    x: Number.isFinite(rawX) ? rawX : 0,
    y: Number.isFinite(rawY) ? rawY : 0,
  };
};

export const getFlipAdjustedCropPosition = (
  element: ExcalidrawImageElement,
  natural = false,
) => {
  const crop = element.crop;
  if (!crop) {
    return null;
  }

  const { x: cropX, y: cropY } = getFlipAdjustedNaturalCropPosition(
    crop,
    element.scale,
  );

  if (natural) {
    return {
      x: cropX,
      y: cropY,
    };
  }

  const { width, height } = getUncroppedWidthAndHeight(element);

  const x =
    isPositiveFinite(crop.naturalWidth) &&
    isPositiveFinite(width) &&
    Number.isFinite(cropX)
      ? cropX / (crop.naturalWidth / width)
      : 0;
  const y =
    isPositiveFinite(crop.naturalHeight) &&
    isPositiveFinite(height) &&
    Number.isFinite(cropY)
      ? cropY / (crop.naturalHeight / height)
      : 0;

  return {
    x: Number.isFinite(x) ? x : 0,
    y: Number.isFinite(y) ? y : 0,
  };
};
