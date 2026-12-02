import {
  pointFrom,
  pointOnLineSegment,
  pointRotateRads,
  type Radians,
} from "@excalidraw/math";

import {
  SIDE_RESIZING_THRESHOLD,
  type EditorInterface,
} from "@excalidraw/common";

import type { GlobalPoint, LineSegment, LocalPoint } from "@excalidraw/math";

import type { AppState, Zoom } from "@excalidraw/excalidraw/types";
import type { Bounds } from "@excalidraw/common";

import { getElementAbsoluteCoords } from "./bounds";
import {
  getTransformHandlesFromCoords,
  getTransformHandles,
  getOmitSidesForEditorInterface,
  canResizeFromSides,
} from "./transformHandles";
import { isImageElement, isLinearElement } from "./typeChecks";

import type {
  TransformHandleType,
  TransformHandle,
  MaybeTransformHandleType,
} from "./transformHandles";
import type {
  ExcalidrawElement,
  PointerType,
  NonDeletedExcalidrawElement,
  ElementsMap,
} from "./types";

const isInsideTransformHandle = (
  transformHandle: TransformHandle,
  x: number,
  y: number,
) =>
  x >= transformHandle[0] &&
  x <= transformHandle[0] + transformHandle[2] &&
  y >= transformHandle[1] &&
  y <= transformHandle[1] + transformHandle[3];

const testSideSegments = <Point extends GlobalPoint | LocalPoint>(
  x: number,
  y: number,
  topLeft: Point,
  topRight: Point,
  bottomRight: Point,
  bottomLeft: Point,
  threshold: number,
): TransformHandleType | false => {
  const pt = pointFrom<Point>(x, y);
  if (
    pointOnLineSegment(pt, [topLeft, topRight] as LineSegment<Point>, threshold)
  ) {
    return "n";
  }
  if (
    pointOnLineSegment(
      pt,
      [topRight, bottomRight] as LineSegment<Point>,
      threshold,
    )
  ) {
    return "e";
  }
  if (
    pointOnLineSegment(
      pt,
      [bottomRight, bottomLeft] as LineSegment<Point>,
      threshold,
    )
  ) {
    return "s";
  }
  if (
    pointOnLineSegment(
      pt,
      [bottomLeft, topLeft] as LineSegment<Point>,
      threshold,
    )
  ) {
    return "w";
  }
  return false;
};

export const resizeTest = <Point extends GlobalPoint | LocalPoint>(
  element: NonDeletedExcalidrawElement,
  elementsMap: ElementsMap,
  appState: AppState,
  x: number,
  y: number,
  zoom: Zoom,
  pointerType: PointerType,
  editorInterface: EditorInterface,
): MaybeTransformHandleType => {
  if (
    !Object.prototype.hasOwnProperty.call(
      appState.selectedElementIds,
      element.id,
    ) ||
    !appState.selectedElementIds[element.id]
  ) {
    return false;
  }

  const { rotation: rotationTransformHandle, ...transformHandles } =
    getTransformHandles(
      element,
      zoom,
      elementsMap,
      pointerType,
      getOmitSidesForEditorInterface(editorInterface),
    );

  if (
    rotationTransformHandle &&
    // (the crop editor has none, nor draws it)
    !appState.croppingElementId &&
    isInsideTransformHandle(rotationTransformHandle, x, y)
  ) {
    return "rotation" as TransformHandleType;
  }

  for (const key in transformHandles) {
    if (!Object.prototype.hasOwnProperty.call(transformHandles, key)) {
      continue;
    }
    const transformHandle =
      transformHandles[key as Exclude<TransformHandleType, "rotation">];
    if (transformHandle && isInsideTransformHandle(transformHandle, x, y)) {
      return key as TransformHandleType;
    }
  }

  if (canResizeFromSides(editorInterface)) {
    const [x1, y1, x2, y2, cx, cy] = getElementAbsoluteCoords(
      element,
      elementsMap,
    );

    // do not resize from the sides for linear elements with only two points
    if (!(isLinearElement(element) && element.points.length <= 2)) {
      const SPACING = isImageElement(element)
        ? 0
        : SIDE_RESIZING_THRESHOLD / zoom.value;
      const ZOOMED_SIDE_RESIZING_THRESHOLD =
        SIDE_RESIZING_THRESHOLD / zoom.value;
      const minX = x1 - SPACING;
      const minY = y1 - SPACING;
      const maxX = x2 + SPACING;
      const maxY = y2 + SPACING;

      if (element.angle === 0) {
        if (
          minX <= maxX &&
          minY <= maxY &&
          (x < minX - ZOOMED_SIDE_RESIZING_THRESHOLD ||
            x > maxX + ZOOMED_SIDE_RESIZING_THRESHOLD ||
            y < minY - ZOOMED_SIDE_RESIZING_THRESHOLD ||
            y > maxY + ZOOMED_SIDE_RESIZING_THRESHOLD)
        ) {
          return false;
        }
        return testSideSegments<Point>(
          x,
          y,
          pointFrom<Point>(minX, minY),
          pointFrom<Point>(maxX, minY),
          pointFrom<Point>(maxX, maxY),
          pointFrom<Point>(minX, maxY),
          ZOOMED_SIDE_RESIZING_THRESHOLD,
        );
      }

      const center = pointFrom<Point>(cx, cy);
      const topLeft = pointRotateRads(
        pointFrom<Point>(minX, minY),
        center,
        element.angle,
      );
      const topRight = pointRotateRads(
        pointFrom<Point>(maxX, minY),
        center,
        element.angle,
      );
      const bottomLeft = pointRotateRads(
        pointFrom<Point>(minX, maxY),
        center,
        element.angle,
      );
      const bottomRight = pointRotateRads(
        pointFrom<Point>(maxX, maxY),
        center,
        element.angle,
      );
      return testSideSegments<Point>(
        x,
        y,
        topLeft,
        topRight,
        bottomRight,
        bottomLeft,
        ZOOMED_SIDE_RESIZING_THRESHOLD,
      );
    }
  }

  return false;
};

export const getElementWithTransformHandleType = (
  elements: readonly NonDeletedExcalidrawElement[],
  appState: AppState,
  scenePointerX: number,
  scenePointerY: number,
  zoom: Zoom,
  pointerType: PointerType,
  elementsMap: ElementsMap,
  editorInterface: EditorInterface,
) => {
  const selectedElementIds = appState.selectedElementIds;
  let soleSelectedId: string | null = null;
  let selectedCount = 0;
  for (const id in selectedElementIds) {
    if (
      Object.prototype.hasOwnProperty.call(selectedElementIds, id) &&
      selectedElementIds[id]
    ) {
      selectedCount++;
      if (selectedCount === 1) {
        soleSelectedId = id;
      } else {
        soleSelectedId = null;
        break;
      }
    }
  }
  if (selectedCount === 0) {
    return null;
  }

  if (soleSelectedId !== null) {
    for (let i = 0; i < elements.length; i++) {
      const element = elements[i];
      if (element.id === soleSelectedId) {
        const transformHandleType = resizeTest(
          element,
          elementsMap,
          appState,
          scenePointerX,
          scenePointerY,
          zoom,
          pointerType,
          editorInterface,
        );
        return transformHandleType ? { element, transformHandleType } : null;
      }
    }
    return null;
  }

  for (let i = 0; i < elements.length; i++) {
    const element = elements[i];
    if (
      !selectedElementIds[element.id] ||
      !Object.prototype.hasOwnProperty.call(selectedElementIds, element.id)
    ) {
      continue;
    }
    const transformHandleType = resizeTest(
      element,
      elementsMap,
      appState,
      scenePointerX,
      scenePointerY,
      zoom,
      pointerType,
      editorInterface,
    );
    if (transformHandleType) {
      return { element, transformHandleType };
    }
  }

  return null;
};

export const getTransformHandleTypeFromCoords = <
  Point extends GlobalPoint | LocalPoint,
>(
  [x1, y1, x2, y2]: Bounds,
  scenePointerX: number,
  scenePointerY: number,
  zoom: Zoom,
  pointerType: PointerType,
  editorInterface: EditorInterface,
): MaybeTransformHandleType => {
  const transformHandles = getTransformHandlesFromCoords(
    [x1, y1, x2, y2, (x1 + x2) / 2, (y1 + y2) / 2],
    0 as Radians,
    zoom,
    pointerType,
    getOmitSidesForEditorInterface(editorInterface),
  );

  for (const key in transformHandles) {
    if (!Object.prototype.hasOwnProperty.call(transformHandles, key)) {
      continue;
    }
    const transformHandle = transformHandles[key as TransformHandleType];
    if (
      transformHandle &&
      isInsideTransformHandle(transformHandle, scenePointerX, scenePointerY)
    ) {
      return key as MaybeTransformHandleType;
    }
  }

  if (canResizeFromSides(editorInterface)) {
    const SPACING = SIDE_RESIZING_THRESHOLD / zoom.value;
    const minX = x1 - SPACING;
    const minY = y1 - SPACING;
    const maxX = x2 + SPACING;
    const maxY = y2 + SPACING;

    if (
      minX <= maxX &&
      minY <= maxY &&
      (scenePointerX < minX - SPACING ||
        scenePointerX > maxX + SPACING ||
        scenePointerY < minY - SPACING ||
        scenePointerY > maxY + SPACING)
    ) {
      return false;
    }

    return testSideSegments<Point>(
      scenePointerX,
      scenePointerY,
      pointFrom<Point>(minX, minY),
      pointFrom<Point>(maxX, minY),
      pointFrom<Point>(maxX, maxY),
      pointFrom<Point>(minX, maxY),
      SPACING,
    );
  }

  return false;
};

const RESIZE_CURSORS = ["ns", "nesw", "ew", "nwse"];
const rotateResizeCursor = (cursor: string, angle: number) => {
  const index = RESIZE_CURSORS.indexOf(cursor);
  if (index >= 0) {
    const a = Math.round(angle / (Math.PI / 4));
    cursor = RESIZE_CURSORS[(index + a) % RESIZE_CURSORS.length];
  }
  return cursor;
};

/*
 * Returns bi-directional cursor for the element being resized
 */
export const getCursorForResizingElement = (resizingElement: {
  element?: ExcalidrawElement;
  transformHandleType: MaybeTransformHandleType;
}): string => {
  const { element, transformHandleType } = resizingElement;
  const shouldSwapCursors =
    element && Math.sign(element.height) * Math.sign(element.width) === -1;
  let cursor = null;

  switch (transformHandleType) {
    case "n":
    case "s":
      cursor = "ns";
      break;
    case "w":
    case "e":
      cursor = "ew";
      break;
    case "nw":
    case "se":
      if (shouldSwapCursors) {
        cursor = "nesw";
      } else {
        cursor = "nwse";
      }
      break;
    case "ne":
    case "sw":
      if (shouldSwapCursors) {
        cursor = "nwse";
      } else {
        cursor = "nesw";
      }
      break;
    case "rotation":
      return "grab";
  }

  if (cursor && element) {
    cursor = rotateResizeCursor(cursor, element.angle);
  }

  return cursor ? `${cursor}-resize` : "";
};
