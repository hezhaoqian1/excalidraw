import {
  FRAME_STYLE,
  SHIFT_LOCKING_ANGLE,
  viewportCoordsToSceneCoords,
  type Bounds,
} from "@excalidraw/common";
import {
  normalizeRadians,
  radiansBetweenAngles,
  radiansDifference,
  type Radians,
} from "@excalidraw/math";

import { pointsEqual } from "@excalidraw/math";

import type { AppState, Offsets, Zoom } from "@excalidraw/excalidraw/types";

import { getCommonBounds, getElementBounds } from "./bounds";
import {
  isArrowElement,
  isFreeDrawElement,
  isLinearElement,
} from "./typeChecks";

import type { ElementsMap, ExcalidrawElement } from "./types";

export type VerticalResizeAnchor = "top" | "bottom" | "center";

/** Keeps the chosen edge or center fixed when an element's height changes. */
export const getPositionAfterHeightChange = (
  element: Pick<ExcalidrawElement, "x" | "y" | "height" | "angle">,
  nextHeight: number,
  anchor: VerticalResizeAnchor = "top",
) => {
  const delta = (element.height - nextHeight) / 2;

  if (anchor === "center") {
    // Rotation is about the center, so holding it is angle-independent.
    return { x: element.x, y: element.y + delta };
  }

  const sin = Math.sin(element.angle);
  const cos = Math.cos(element.angle);

  if (anchor === "bottom") {
    return {
      x: element.x - delta * sin,
      y: element.y + delta * (1 + cos),
    };
  }

  return {
    x: element.x + delta * sin,
    y: element.y + delta * (1 - cos),
  };
};

export const INVISIBLY_SMALL_ELEMENT_SIZE = 0.1;

// TODO:  remove invisible elements consistently actions, so that invisible elements are not recorded by the store, exported, broadcasted or persisted
//        - perhaps could be as part of a standalone 'cleanup' action, in addition to 'finalize'
//        - could also be part of `_clearElements`
export const isInvisiblySmallElement = (
  element: ExcalidrawElement,
): boolean => {
  if (isLinearElement(element) || isFreeDrawElement(element)) {
    return (
      element.points.length < 2 ||
      (element.points.length === 2 &&
        isArrowElement(element) &&
        pointsEqual(
          element.points[0],
          element.points[element.points.length - 1],
          INVISIBLY_SMALL_ELEMENT_SIZE,
        ))
    );
  }

  return element.width === 0 && element.height === 0;
};

const ARROWHEAD_VIEWPORT_BLEED = 40;
const CARDINAL_ANGLE_EPSILON = 1e-12;

export const isElementInViewport = (
  element: ExcalidrawElement,
  width: number,
  height: number,
  viewTransformations: {
    zoom: Zoom;
    offsetLeft: number;
    offsetTop: number;
    scrollX: number;
    scrollY: number;
  },
  elementsMap: ElementsMap,
  viewportSceneBounds?: Bounds,
) => {
  const bounds = getElementBounds(element, elementsMap); // scene coordinates
  const x1 = bounds[0];
  const y1 = bounds[1];
  const x2 = bounds[2];
  const y2 = bounds[3];

  let viewMinX: number;
  let viewMinY: number;
  let viewMaxX: number;
  let viewMaxY: number;

  if (viewportSceneBounds) {
    viewMinX = viewportSceneBounds[0];
    viewMinY = viewportSceneBounds[1];
    viewMaxX = viewportSceneBounds[2];
    viewMaxY = viewportSceneBounds[3];
  } else {
    const topLeftSceneCoords = viewportCoordsToSceneCoords(
      {
        clientX: viewTransformations.offsetLeft,
        clientY: viewTransformations.offsetTop,
      },
      viewTransformations,
    );
    const bottomRightSceneCoords = viewportCoordsToSceneCoords(
      {
        clientX: viewTransformations.offsetLeft + width,
        clientY: viewTransformations.offsetTop + height,
      },
      viewTransformations,
    );
    viewMinX = topLeftSceneCoords.x;
    viewMinY = topLeftSceneCoords.y;
    viewMaxX = bottomRightSceneCoords.x;
    viewMaxY = bottomRightSceneCoords.y;
  }

  const sw = element.strokeWidth;
  const safeStrokeWidth = sw > 0 && sw !== Infinity ? sw : 0;
  let bleed = safeStrokeWidth / 2;

  const type = element.type;
  if (type === "freedraw") {
    bleed = safeStrokeWidth * 4.25;
  } else if (
    type === "arrow" &&
    (element.startArrowhead || element.endArrowhead)
  ) {
    bleed = bleed > ARROWHEAD_VIEWPORT_BLEED ? bleed : ARROWHEAD_VIEWPORT_BLEED;
  }

  let topBleed = bleed;
  if (type === "frame" || type === "magicframe") {
    const zoomValue = viewTransformations.zoom.value;
    const frameTitleHeight =
      FRAME_STYLE.nameOffsetY +
      FRAME_STYLE.nameFontSize * FRAME_STYLE.nameLineHeight;
    const frameTitleBleed =
      zoomValue > 0 && zoomValue !== Infinity
        ? frameTitleHeight / zoomValue
        : frameTitleHeight;
    topBleed = topBleed > frameTitleBleed ? topBleed : frameTitleBleed;
  }

  return (
    viewMinX <= x2 + bleed &&
    viewMinY <= y2 + bleed &&
    viewMaxX >= x1 - bleed &&
    viewMaxY >= y1 - topBleed
  );
};

export const isElementCompletelyInViewport = (
  elements: ExcalidrawElement[],
  width: number,
  height: number,
  viewTransformations: {
    zoom: Zoom;
    offsetLeft: number;
    offsetTop: number;
    scrollX: number;
    scrollY: number;
  },
  elementsMap: ElementsMap,
  padding?: Offsets,
) => {
  const [x1, y1, x2, y2] = getCommonBounds(elements, elementsMap); // scene coordinates
  const topLeftSceneCoords = viewportCoordsToSceneCoords(
    {
      clientX: viewTransformations.offsetLeft + (padding?.left || 0),
      clientY: viewTransformations.offsetTop + (padding?.top || 0),
    },
    viewTransformations,
  );
  const bottomRightSceneCoords = viewportCoordsToSceneCoords(
    {
      clientX: viewTransformations.offsetLeft + width - (padding?.right || 0),
      clientY: viewTransformations.offsetTop + height - (padding?.bottom || 0),
    },
    viewTransformations,
  );

  return (
    x1 >= topLeftSceneCoords.x &&
    y1 >= topLeftSceneCoords.y &&
    x2 <= bottomRightSceneCoords.x &&
    y2 <= bottomRightSceneCoords.y
  );
};

/**
 * Makes a perfect shape or diagonal/horizontal/vertical line
 */
export const getPerfectElementSize = (
  elementType: AppState["activeTool"]["type"],
  width: number,
  height: number,
): { width: number; height: number } => {
  const absWidth = Math.abs(width);
  const absHeight = Math.abs(height);

  if (
    elementType === "line" ||
    elementType === "arrow" ||
    elementType === "freedraw"
  ) {
    const lockedAngle =
      Math.round(Math.atan2(absHeight, absWidth) / SHIFT_LOCKING_ANGLE) *
      SHIFT_LOCKING_ANGLE;
    if (lockedAngle === 0) {
      height = 0;
    } else if (lockedAngle === Math.PI / 2) {
      width = 0;
    } else {
      height = absWidth * Math.tan(lockedAngle) * Math.sign(height) || height;
    }
  } else if (elementType !== "selection") {
    height = absWidth * Math.sign(height);
  }
  return {
    width: width === 0 ? 0 : width,
    height: height === 0 ? 0 : height,
  };
};

export const getLockedLinearCursorAlignSize = (
  originX: number,
  originY: number,
  x: number,
  y: number,
  customAngle?: number,
) => {
  let width = x - originX;
  let height = y - originY;

  const angle = Math.atan2(height, width) as Radians;
  let lockedAngle = (Math.round(angle / SHIFT_LOCKING_ANGLE) *
    SHIFT_LOCKING_ANGLE) as Radians;

  if (customAngle) {
    // If custom angle is provided, we check if the angle is close to the
    // custom angle, snap to that if close engough, otherwise snap to the
    // higher or lower angle depending on the current angle vs custom angle.
    const lower = (Math.floor(customAngle / SHIFT_LOCKING_ANGLE) *
      SHIFT_LOCKING_ANGLE) as Radians;
    if (
      radiansBetweenAngles(
        angle,
        lower,
        (lower + SHIFT_LOCKING_ANGLE) as Radians,
      )
    ) {
      if (
        radiansDifference(angle, customAngle as Radians) <
        SHIFT_LOCKING_ANGLE / 6
      ) {
        lockedAngle = customAngle as Radians;
      } else if (
        normalizeRadians(angle) > normalizeRadians(customAngle as Radians)
      ) {
        lockedAngle = (lower + SHIFT_LOCKING_ANGLE) as Radians;
      } else {
        lockedAngle = lower;
      }
    }
  }

  const cos = Math.cos(lockedAngle);
  const sin = Math.sin(lockedAngle);

  if (Math.abs(sin) < CARDINAL_ANGLE_EPSILON) {
    height = 0;
  } else if (Math.abs(cos) < CARDINAL_ANGLE_EPSILON) {
    width = 0;
  } else {
    const projection = width * cos + height * sin;
    width = projection * cos;
    height = projection * sin;
  }

  return {
    width: width === 0 ? 0 : width,
    height: height === 0 ? 0 : height,
  };
};

export const getNormalizedDimensions = (
  element: Pick<ExcalidrawElement, "width" | "height" | "x" | "y">,
): {
  width: ExcalidrawElement["width"];
  height: ExcalidrawElement["height"];
  x: ExcalidrawElement["x"];
  y: ExcalidrawElement["y"];
} => {
  const ret = {
    width: element.width,
    height: element.height,
    x: element.x,
    y: element.y,
  };

  if (element.width < 0) {
    const nextWidth = Math.abs(element.width);
    ret.width = nextWidth;
    ret.x = element.x - nextWidth;
  }

  if (element.height < 0) {
    const nextHeight = Math.abs(element.height);
    ret.height = nextHeight;
    ret.y = element.y - nextHeight;
  }

  return ret;
};
