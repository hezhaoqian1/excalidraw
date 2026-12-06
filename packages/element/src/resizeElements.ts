import {
  pointCenter,
  normalizeRadians,
  pointFrom,
  pointRotateRads,
  type Radians,
  type LocalPoint,
} from "@excalidraw/math";

import {
  MIN_FONT_SIZE,
  SHIFT_LOCKING_ANGLE,
  STICKY_NOTE_MIN_SIZE,
  rescalePoints,
  getFontString,
  getSizeFromPoints,
} from "@excalidraw/common";

import type { GlobalPoint } from "@excalidraw/math";

import type { PointerDownState } from "@excalidraw/excalidraw/types";

import type { Mutable } from "@excalidraw/common/utility-types";

import {
  getArrowLocalFixedPoints,
  unbindBindingElement,
  updateBoundArrow,
  updateBoundElements,
} from "./binding";
import {
  getElementAbsoluteCoords,
  getCommonBounds,
  getResizedElementAbsoluteCoords,
  getCommonBoundingBox,
  getElementBounds,
} from "./bounds";
import { LinearElementEditor } from "./linearElementEditor";
import {
  getBoundTextElement,
  getBoundTextElementId,
  getContainerElement,
  handleBindTextResize,
  getBoundTextMaxWidth,
  computeBoundTextPosition,
} from "./textElement";
import {
  getMinTextElementWidth,
  measureText,
  getApproxMinLineWidth,
  getApproxMinLineHeight,
} from "./textMeasurements";
import { wrapText } from "./textWrapping";

import {
  isArrowElement,
  isBindingElement,
  isBoundToContainer,
  isElbowArrow,
  isFrameLikeElement,
  isFreeDrawElement,
  isLinearElement,
  isStickyNoteElement,
  isTextElement,
} from "./typeChecks";

import { isInGroup } from "./groups";
import {
  getStickyNoteMinSize,
  getStickyNoteResizeIntent,
  updateStickyNoteLayout,
} from "./stickyNote";

import type { RenderEnvironment } from "./renderEnvironment";

import type { Scene } from "./Scene";

import type { BoundingBox } from "./bounds";
import type {
  MaybeTransformHandleType,
  TransformHandleDirection,
} from "./transformHandles";
import type {
  ExcalidrawLinearElement,
  ExcalidrawTextElement,
  NonDeletedExcalidrawElement,
  NonDeleted,
  ExcalidrawElement,
  ExcalidrawTextElementWithContainer,
  ExcalidrawImageElement,
  ElementsMap,
  ExcalidrawElbowArrowElement,
  FixedSegment,
} from "./types";
import type { ElementUpdate } from "./mutateElement";

// Returns true when transform (resizing/rotation) happened
export const transformElements = (
  originalElements: PointerDownState["originalElements"],
  transformHandleType: MaybeTransformHandleType,
  selectedElements: readonly NonDeletedExcalidrawElement[],
  scene: Scene,
  shouldRotateWithDiscreteAngle: boolean,
  shouldResizeFromCenter: boolean,
  shouldMaintainAspectRatio: boolean,
  pointerX: number,
  pointerY: number,
  centerX: number,
  centerY: number,
  renderEnvironment?: RenderEnvironment,
): boolean => {
  const elementsMap = scene.getNonDeletedElementsMap();
  if (selectedElements.length === 1) {
    const [element] = selectedElements;
    if (transformHandleType === "rotation") {
      if (!isElbowArrow(element)) {
        const didRotateMutate = rotateSingleElement(
          element,
          scene,
          pointerX,
          pointerY,
          shouldRotateWithDiscreteAngle,
          false,
        );
        const didUpdateBound = updateBoundElements(element, scene, {
          renderEnvironment,
          informMutation: false,
        });
        if (didRotateMutate || didUpdateBound) {
          scene.triggerUpdate();
        }
      }
    } else if (transformHandleType) {
      const elementId = selectedElements[0].id;
      const latestElement = elementsMap.get(elementId);
      const origElement = originalElements.get(elementId);

      if (latestElement && origElement) {
        const { nextWidth, nextHeight } =
          getNextSingleWidthAndHeightFromPointer(
            latestElement,
            origElement,
            transformHandleType,
            pointerX,
            pointerY,
            {
              shouldMaintainAspectRatio,
              shouldResizeFromCenter,
            },
          );

        resizeSingleElement(
          nextWidth,
          nextHeight,
          latestElement,
          origElement,
          originalElements,
          scene,
          transformHandleType,
          {
            shouldMaintainAspectRatio,
            shouldResizeFromCenter,
            renderEnvironment,
          },
        );
      }
    }
    return true;
  } else if (selectedElements.length > 1) {
    if (transformHandleType === "rotation") {
      rotateMultipleElements(
        originalElements,
        selectedElements,
        scene,
        pointerX,
        pointerY,
        shouldRotateWithDiscreteAngle,
        centerX,
        centerY,
        renderEnvironment,
      );
      return true;
    } else if (transformHandleType) {
      const { nextWidth, nextHeight, flipByX, flipByY, originalBoundingBox } =
        getNextMultipleWidthAndHeightFromPointer(
          selectedElements,
          originalElements,
          elementsMap,
          transformHandleType,
          pointerX,
          pointerY,
          {
            shouldMaintainAspectRatio,
            shouldResizeFromCenter,
          },
        );

      resizeMultipleElements(
        selectedElements,
        elementsMap,
        transformHandleType,
        scene,
        originalElements,
        {
          shouldResizeFromCenter,
          shouldMaintainAspectRatio,
          flipByX,
          flipByY,
          nextWidth,
          nextHeight,
          originalBoundingBox,
          renderEnvironment,
        },
      );

      return true;
    }
  }
  return false;
};

const rotateSingleElement = (
  element: NonDeletedExcalidrawElement,
  scene: Scene,
  pointerX: number,
  pointerY: number,
  shouldRotateWithDiscreteAngle: boolean,
  informMutation = true,
): boolean => {
  const [x1, y1, x2, y2] = getElementAbsoluteCoords(
    element,
    scene.getNonDeletedElementsMap(),
  );
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;
  let angle: Radians;
  if (isFrameLikeElement(element)) {
    angle = 0 as Radians;
  } else {
    angle = ((5 * Math.PI) / 2 +
      Math.atan2(pointerY - cy, pointerX - cx)) as Radians;
    if (shouldRotateWithDiscreteAngle) {
      angle = (angle + SHIFT_LOCKING_ANGLE / 2) as Radians;
      angle = (angle - (angle % SHIFT_LOCKING_ANGLE)) as Radians;
    }
    angle = normalizeRadians(angle as Radians);
  }
  const boundTextElementId = getBoundTextElementId(element);

  let update: ElementUpdate<NonDeletedExcalidrawElement> = {
    angle,
  };

  if (isBindingElement(element)) {
    update = {
      ...update,
    } as ElementUpdate<NonDeletedExcalidrawElement>;

    if (element.startBinding) {
      unbindBindingElement(element, "start", scene);
    }
    if (element.endBinding) {
      unbindBindingElement(element, "end", scene);
    }
  }

  let didMutateInScene = false;
  const prevElementVersion = element.version;
  scene.mutateElement(element, update, {
    informMutation: false,
    isDragging: false,
  });
  if (
    element.version !== prevElementVersion &&
    scene.getElementsMapIncludingDeleted().has(element.id)
  ) {
    didMutateInScene = true;
  }

  if (boundTextElementId) {
    const textElement =
      scene.getElement<ExcalidrawTextElementWithContainer>(boundTextElementId);

    if (textElement && !isArrowElement(element)) {
      const { x, y } = computeBoundTextPosition(
        element,
        textElement,
        scene.getNonDeletedElementsMap(),
      );
      const prevTextVersion = textElement.version;
      scene.mutateElement(
        textElement,
        {
          angle,
          x,
          y,
        },
        {
          informMutation: false,
          isDragging: false,
        },
      );
      if (
        textElement.version !== prevTextVersion &&
        scene.getElementsMapIncludingDeleted().has(textElement.id)
      ) {
        didMutateInScene = true;
      }
    }
  }

  if (informMutation && didMutateInScene) {
    scene.triggerUpdate();
  }
  return didMutateInScene;
};

const rescalePointsXY = (
  points: readonly LocalPoint[],
  newWidth: number,
  newHeight: number,
): { points: LocalPoint[]; width: number; height: number } => {
  const len = points.length;
  if (len === 0) {
    return { points: [], width: 0, height: 0 };
  }
  let minX = points[0][0];
  let maxX = minX;
  let minY = points[0][1];
  let maxY = minY;
  for (let i = 1; i < len; i++) {
    const px = points[i][0];
    const py = points[i][1];
    if (px < minX || Number.isNaN(px)) {
      minX = px;
    }
    if (px > maxX || Number.isNaN(px)) {
      maxX = px;
    }
    if (py < minY || Number.isNaN(py)) {
      minY = py;
    }
    if (py > maxY || Number.isNaN(py)) {
      maxY = py;
    }
  }
  const sizeX = maxX - minX;
  const sizeY = maxY - minY;
  const scaleX = sizeX === 0 ? 1 : newWidth / sizeX;
  const scaleY = sizeY === 0 ? 1 : newHeight / sizeY;

  const scaledPoints = new Array<LocalPoint>(len);
  let outMinX = Infinity;
  let outMaxX = -Infinity;
  let outMinY = Infinity;
  let outMaxY = -Infinity;
  for (let i = 0; i < len; i++) {
    const nx = points[i][0] * scaleX;
    const ny = points[i][1] * scaleY;
    scaledPoints[i] = pointFrom<LocalPoint>(nx, ny);
    if (nx < outMinX || Number.isNaN(nx)) {
      outMinX = nx;
    }
    if (nx > outMaxX || Number.isNaN(nx)) {
      outMaxX = nx;
    }
    if (ny < outMinY || Number.isNaN(ny)) {
      outMinY = ny;
    }
    if (ny > outMaxY || Number.isNaN(ny)) {
      outMaxY = ny;
    }
  }
  return {
    points: scaledPoints,
    width: outMaxX - outMinX,
    height: outMaxY - outMinY,
  };
};

export const rescalePointsInElement = (
  element: NonDeletedExcalidrawElement,
  width: number,
  height: number,
  normalizePoints: boolean,
) =>
  isLinearElement(element) || isFreeDrawElement(element)
    ? {
        points: rescalePoints(
          0,
          width,
          rescalePoints(1, height, element.points, normalizePoints),
          normalizePoints,
        ),
      }
    : {};

export const measureFontSizeFromWidth = (
  element: NonDeleted<ExcalidrawTextElement>,
  elementsMap: ElementsMap,
  nextWidth: number,
): { size: number } | null => {
  // We only use width to scale font on resize
  let width = element.width;

  const hasContainer = isBoundToContainer(element);
  if (hasContainer) {
    const container = getContainerElement(element, elementsMap);
    if (container) {
      width = getBoundTextMaxWidth(container, element);
    }
  }
  if (
    !Number.isFinite(width) ||
    width <= 0 ||
    !Number.isFinite(nextWidth) ||
    nextWidth <= 0
  ) {
    return null;
  }
  const nextFontSize = element.fontSize * (nextWidth / width);
  if (!Number.isFinite(nextFontSize) || nextFontSize < MIN_FONT_SIZE) {
    return null;
  }

  return {
    size: nextFontSize,
  };
};

export const resizeSingleTextElement = (
  origElement: NonDeleted<ExcalidrawTextElement>,
  element: NonDeleted<ExcalidrawTextElement>,
  scene: Scene,
  transformHandleType: TransformHandleDirection,
  shouldResizeFromCenter: boolean,
  nextWidth: number,
  nextHeight: number,
  renderEnvironment?: RenderEnvironment,
) => {
  const elementsMap = scene.getNonDeletedElementsMap();

  // a corner follows the axis it grows most, as keeping the aspect ratio
  // does (which text always does)
  if (transformHandleType.length === 2 && origElement.width > 0) {
    nextHeight = Math.max(
      nextHeight,
      (nextWidth / origElement.width) * origElement.height,
    );
  }

  const metricsWidth =
    element.height > 0
      ? element.width * (nextHeight / element.height)
      : nextWidth;

  if (
    !Number.isFinite(metricsWidth) ||
    metricsWidth <= 0 ||
    !Number.isFinite(nextHeight) ||
    nextHeight <= 0
  ) {
    return;
  }

  const metrics = measureFontSizeFromWidth(element, elementsMap, metricsWidth);
  if (metrics === null) {
    return;
  }

  if (transformHandleType.includes("n") || transformHandleType.includes("s")) {
    const previousOrigin = pointFrom<GlobalPoint>(origElement.x, origElement.y);

    const newOrigin = getResizedOrigin(
      previousOrigin,
      origElement.width,
      origElement.height,
      metricsWidth,
      nextHeight,
      origElement.angle,
      transformHandleType,
      false,
      shouldResizeFromCenter,
    );

    scene.mutateElement(element, {
      fontSize: metrics.size,
      width: metricsWidth,
      height: nextHeight,
      x: newOrigin.x,
      y: newOrigin.y,
    });
    updateBoundElements(element, scene, { renderEnvironment });
    return;
  }

  if (transformHandleType === "e" || transformHandleType === "w") {
    const minWidth = getMinTextElementWidth(
      getFontString({
        fontSize: element.fontSize,
        fontFamily: element.fontFamily,
      }),
      element.lineHeight,
      renderEnvironment,
    );

    const newWidth = Math.max(minWidth, nextWidth);

    const text = wrapText(
      element.originalText,
      getFontString(element),
      Math.abs(newWidth),
      renderEnvironment,
    );
    const metrics = measureText(
      text,
      getFontString(element),
      element.lineHeight,
      renderEnvironment,
    );

    const newHeight = metrics.height;

    const previousOrigin = pointFrom<GlobalPoint>(origElement.x, origElement.y);

    const newOrigin = getResizedOrigin(
      previousOrigin,
      origElement.width,
      origElement.height,
      newWidth,
      newHeight,
      element.angle,
      transformHandleType,
      false,
      shouldResizeFromCenter,
    );

    const resizedElement: Partial<NonDeleted<ExcalidrawTextElement>> = {
      width: Math.abs(newWidth),
      height: Math.abs(metrics.height),
      x: newOrigin.x,
      y: newOrigin.y,
      text,
      autoResize: false,
    };

    scene.mutateElement(element, resizedElement);
    updateBoundElements(element, scene, { renderEnvironment });
  }
};

const MUTATE_NO_INFORM_OPTS = {
  informMutation: false,
  isDragging: false,
} as const;

const hasBoundArrow = (element: NonDeletedExcalidrawElement): boolean => {
  const bound = element.boundElements;
  if (!bound || bound.length === 0) {
    return false;
  }
  for (let i = 0, len = bound.length; i < len; i++) {
    if (bound[i].type === "arrow") {
      return true;
    }
  }
  return false;
};

type ArrowLabelResizeEntry = {
  version: number;
  fontSize: number;
  fontFamily: number;
  lineHeight: number;
  originalText: string;
  text: string;
  width: number;
  height: number;
  maxWidth: number;
  isUnwrapped: boolean;
  renderEnvironment: RenderEnvironment | undefined;
};

const gestureArrowLabelCache = new WeakMap<
  ElementsMap,
  Map<string, ArrowLabelResizeEntry>
>();

const rotateMultipleElements = (
  originalElements: PointerDownState["originalElements"],
  elements: readonly NonDeletedExcalidrawElement[],
  scene: Scene,
  pointerX: number,
  pointerY: number,
  shouldRotateWithDiscreteAngle: boolean,
  centerX: number,
  centerY: number,
  renderEnvironment?: RenderEnvironment,
) => {
  const elementsMap = scene.getNonDeletedElementsMap();
  let centerAngle =
    (5 * Math.PI) / 2 + Math.atan2(pointerY - centerY, pointerX - centerX);
  if (shouldRotateWithDiscreteAngle) {
    centerAngle += SHIFT_LOCKING_ANGLE / 2;
    centerAngle -= centerAngle % SHIFT_LOCKING_ANGLE;
  }

  const rotatedElementIds = new Set<ExcalidrawElement["id"]>();
  for (let i = 0, len = elements.length; i < len; i++) {
    rotatedElementIds.add(elements[i].id);
  }

  const elementsWithBoundArrows: NonDeletedExcalidrawElement[] = [];
  const selectedElbowArrows: NonDeleted<ExcalidrawElbowArrowElement>[] = [];
  let didMutate = false;
  let lastDeltaAngle = NaN;
  let lastCos = 1;
  let lastSin = 0;

  // Pass 1: rotate all non-frame, non-elbow elements (and their bound text)
  // and unbind any selected arrows whose targets are outside the selection.
  for (let i = 0, len = elements.length; i < len; i++) {
    const element = elements[i];
    const type = element.type;
    if (type === "frame" || type === "magicframe") {
      continue;
    }

    if (isElbowArrow(element)) {
      if (
        element.startBinding &&
        !rotatedElementIds.has(element.startBinding.elementId)
      ) {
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
      if (
        element.endBinding &&
        !rotatedElementIds.has(element.endBinding.elementId)
      ) {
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
      selectedElbowArrows.push(element);
      continue;
    }

    let cx: number;
    let cy: number;
    if (
      type === "freedraw" ||
      type === "line" ||
      type === "arrow" ||
      (type === "text" && element.containerId !== null)
    ) {
      const [x1, y1, x2, y2] = getElementAbsoluteCoords(element, elementsMap);
      cx = (x1 + x2) / 2;
      cy = (y1 + y2) / 2;
    } else {
      cx = (element.x + (element.x + element.width)) / 2;
      cy = (element.y + (element.y + element.height)) / 2;
    }

    const origAngle = originalElements.get(element.id)?.angle ?? element.angle;
    const deltaAngle = centerAngle + origAngle - element.angle;
    let rotatedCX: number;
    let rotatedCY: number;
    if (deltaAngle === 0) {
      rotatedCX = cx;
      rotatedCY = cy;
    } else {
      if (deltaAngle !== lastDeltaAngle) {
        lastDeltaAngle = deltaAngle;
        lastCos = Math.cos(deltaAngle);
        lastSin = Math.sin(deltaAngle);
      }
      const dx = cx - centerX;
      const dy = cy - centerY;
      rotatedCX = dx * lastCos - dy * lastSin + centerX;
      rotatedCY = dx * lastSin + dy * lastCos + centerY;
    }

    const nextAngle = normalizeRadians((centerAngle + origAngle) as Radians);
    const prevVersion = element.version;
    scene.mutateElement(
      element,
      {
        x: element.x + (rotatedCX - cx),
        y: element.y + (rotatedCY - cy),
        angle: nextAngle,
      },
      MUTATE_NO_INFORM_OPTS,
    );
    if (
      !didMutate &&
      element.version !== prevVersion &&
      scene.getElement(element.id) !== null
    ) {
      didMutate = true;
    }

    if (isBindingElement(element)) {
      if (
        element.startBinding &&
        !rotatedElementIds.has(element.startBinding.elementId)
      ) {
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
      if (
        element.endBinding &&
        !rotatedElementIds.has(element.endBinding.elementId)
      ) {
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
    } else if (element.boundElements && element.boundElements.length > 0) {
      const boundText = getBoundTextElement(element, elementsMap);
      if (boundText) {
        const { x, y } = computeBoundTextPosition(
          element,
          boundText,
          elementsMap,
        );
        const prevTextVersion = boundText.version;
        scene.mutateElement(
          boundText,
          {
            x,
            y,
            angle: nextAngle,
          },
          MUTATE_NO_INFORM_OPTS,
        );
        if (
          !didMutate &&
          boundText.version !== prevTextVersion &&
          scene.getElement(boundText.id) !== null
        ) {
          didMutate = true;
        }
      }
      if (hasBoundArrow(element)) {
        elementsWithBoundArrows.push(element);
      }
    }
  }

  // Pass 2: re-route selected elbow arrows and unselected bound arrows now
  // that every rotated element has settled its final Pass 1 coordinates.
  for (let i = 0, len = selectedElbowArrows.length; i < len; i++) {
    const elbowArrow = selectedElbowArrows[i];
    const prevVersion = elbowArrow.version;
    scene.mutateElement(
      elbowArrow,
      {
        // Needed to re-route the arrow against final rotated endpoints
        points: getArrowLocalFixedPoints(elbowArrow, elementsMap),
      },
      MUTATE_NO_INFORM_OPTS,
    );
    if (
      !didMutate &&
      elbowArrow.version !== prevVersion &&
      scene.getElement(elbowArrow.id) !== null
    ) {
      didMutate = true;
    }

    if (elbowArrow.boundElements && elbowArrow.boundElements.length > 0) {
      const boundText = getBoundTextElement(elbowArrow, elementsMap);
      if (boundText && !boundText.isDeleted) {
        const prevTextVersion = boundText.version;
        handleBindTextResize(
          elbowArrow,
          scene,
          false,
          false,
          false,
          false,
          renderEnvironment,
          false,
        );
        if (
          !didMutate &&
          boundText.version !== prevTextVersion &&
          scene.getElement(boundText.id) !== null
        ) {
          didMutate = true;
        }
      }
    }
  }

  if (elementsWithBoundArrows.length > 0) {
    const updatedArrowIds = new Set<ExcalidrawElement["id"]>();
    for (let i = 0, len = elementsWithBoundArrows.length; i < len; i++) {
      if (
        updateBoundElements(elementsWithBoundArrows[i], scene, {
          simultaneouslyUpdated: elements,
          renderEnvironment,
          informMutation: false,
          updatedArrowIds,
        })
      ) {
        didMutate = true;
      }
    }
  }

  if (didMutate) {
    scene.triggerUpdate();
  }
};

export const getResizeOffsetXY = (
  transformHandleType: MaybeTransformHandleType,
  selectedElements: NonDeletedExcalidrawElement[],
  elementsMap: ElementsMap,
  x: number,
  y: number,
): [number, number] => {
  const [x1, y1, x2, y2] =
    selectedElements.length === 1
      ? getElementAbsoluteCoords(selectedElements[0], elementsMap)
      : getCommonBounds(selectedElements);
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;
  const angle = (
    selectedElements.length === 1 ? selectedElements[0].angle : 0
  ) as Radians;
  [x, y] = pointRotateRads(
    pointFrom(x, y),
    pointFrom(cx, cy),
    -angle as Radians,
  );
  switch (transformHandleType) {
    case "n":
      return pointRotateRads(
        pointFrom(x - (x1 + x2) / 2, y - y1),
        pointFrom(0, 0),
        angle,
      );
    case "s":
      return pointRotateRads(
        pointFrom(x - (x1 + x2) / 2, y - y2),
        pointFrom(0, 0),
        angle,
      );
    case "w":
      return pointRotateRads(
        pointFrom(x - x1, y - (y1 + y2) / 2),
        pointFrom(0, 0),
        angle,
      );
    case "e":
      return pointRotateRads(
        pointFrom(x - x2, y - (y1 + y2) / 2),
        pointFrom(0, 0),
        angle,
      );
    case "nw":
      return pointRotateRads(pointFrom(x - x1, y - y1), pointFrom(0, 0), angle);
    case "ne":
      return pointRotateRads(pointFrom(x - x2, y - y1), pointFrom(0, 0), angle);
    case "sw":
      return pointRotateRads(pointFrom(x - x1, y - y2), pointFrom(0, 0), angle);
    case "se":
      return pointRotateRads(pointFrom(x - x2, y - y2), pointFrom(0, 0), angle);
    default:
      return [0, 0];
  }
};

export const getResizeArrowDirection = (
  transformHandleType: MaybeTransformHandleType,
  element: NonDeleted<ExcalidrawLinearElement>,
): "origin" | "end" => {
  const [, [px, py]] = element.points;
  const isResizeEnd =
    (transformHandleType === "nw" && (px < 0 || py < 0)) ||
    (transformHandleType === "ne" && px >= 0) ||
    (transformHandleType === "sw" && px <= 0) ||
    (transformHandleType === "se" && (px > 0 || py > 0));
  return isResizeEnd ? "end" : "origin";
};

type ResizeAnchor =
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right"
  | "west-side"
  | "north-side"
  | "east-side"
  | "south-side"
  | "center";

const getResizeAnchor = (
  handleDirection: TransformHandleDirection,
  shouldMaintainAspectRatio: boolean,
  shouldResizeFromCenter: boolean,
): ResizeAnchor => {
  if (shouldResizeFromCenter) {
    return "center";
  }

  if (shouldMaintainAspectRatio) {
    switch (handleDirection) {
      case "n":
        return "south-side";
      case "e": {
        return "west-side";
      }
      case "s":
        return "north-side";
      case "w":
        return "east-side";
      case "ne":
        return "bottom-left";
      case "nw":
        return "bottom-right";
      case "se":
        return "top-left";
      case "sw":
        return "top-right";
    }
  }

  if (["e", "se", "s"].includes(handleDirection)) {
    return "top-left";
  } else if (["n", "nw", "w"].includes(handleDirection)) {
    return "bottom-right";
  } else if (handleDirection === "ne") {
    return "bottom-left";
  }
  return "top-right";
};

const getResizedOrigin = (
  prevOrigin: GlobalPoint,
  prevWidth: number,
  prevHeight: number,
  newWidth: number,
  newHeight: number,
  angle: number,
  handleDirection: TransformHandleDirection,
  shouldMaintainAspectRatio: boolean,
  shouldResizeFromCenter: boolean,
): { x: number; y: number } => {
  const anchor = getResizeAnchor(
    handleDirection,
    shouldMaintainAspectRatio,
    shouldResizeFromCenter,
  );

  const [x, y] = prevOrigin;

  switch (anchor) {
    case "top-left":
      return {
        x:
          x +
          (prevWidth - newWidth) / 2 +
          ((newWidth - prevWidth) / 2) * Math.cos(angle) +
          ((prevHeight - newHeight) / 2) * Math.sin(angle),
        y:
          y +
          (prevHeight - newHeight) / 2 +
          ((newWidth - prevWidth) / 2) * Math.sin(angle) +
          ((newHeight - prevHeight) / 2) * Math.cos(angle),
      };
    case "top-right":
      return {
        x:
          x +
          ((prevWidth - newWidth) / 2) * (Math.cos(angle) + 1) +
          ((prevHeight - newHeight) / 2) * Math.sin(angle),
        y:
          y +
          (prevHeight - newHeight) / 2 +
          ((prevWidth - newWidth) / 2) * Math.sin(angle) +
          ((newHeight - prevHeight) / 2) * Math.cos(angle),
      };

    case "bottom-left":
      return {
        x:
          x +
          ((prevWidth - newWidth) / 2) * (1 - Math.cos(angle)) +
          ((newHeight - prevHeight) / 2) * Math.sin(angle),
        y:
          y +
          ((prevHeight - newHeight) / 2) * (Math.cos(angle) + 1) +
          ((newWidth - prevWidth) / 2) * Math.sin(angle),
      };
    case "bottom-right":
      return {
        x:
          x +
          ((prevWidth - newWidth) / 2) * (Math.cos(angle) + 1) +
          ((newHeight - prevHeight) / 2) * Math.sin(angle),
        y:
          y +
          ((prevHeight - newHeight) / 2) * (Math.cos(angle) + 1) +
          ((prevWidth - newWidth) / 2) * Math.sin(angle),
      };
    case "center":
      return {
        x: x - (newWidth - prevWidth) / 2,
        y: y - (newHeight - prevHeight) / 2,
      };
    case "east-side":
      return {
        x: x + ((prevWidth - newWidth) / 2) * (Math.cos(angle) + 1),
        y:
          y +
          ((prevWidth - newWidth) / 2) * Math.sin(angle) +
          (prevHeight - newHeight) / 2,
      };
    case "west-side":
      return {
        x: x + ((prevWidth - newWidth) / 2) * (1 - Math.cos(angle)),
        y:
          y +
          ((newWidth - prevWidth) / 2) * Math.sin(angle) +
          (prevHeight - newHeight) / 2,
      };
    case "north-side":
      return {
        x:
          x +
          (prevWidth - newWidth) / 2 +
          ((prevHeight - newHeight) / 2) * Math.sin(angle),
        y: y + ((newHeight - prevHeight) / 2) * (Math.cos(angle) - 1),
      };
    case "south-side":
      return {
        x:
          x +
          (prevWidth - newWidth) / 2 +
          ((newHeight - prevHeight) / 2) * Math.sin(angle),
        y: y + ((prevHeight - newHeight) / 2) * (Math.cos(angle) + 1),
      };
  }
};

export const resizeSingleElement = (
  nextWidth: number,
  nextHeight: number,
  latestElement: NonDeletedExcalidrawElement,
  origElement: NonDeletedExcalidrawElement,
  originalElementsMap: ElementsMap,
  scene: Scene,
  handleDirection: TransformHandleDirection,
  {
    shouldInformMutation = true,
    shouldMaintainAspectRatio = false,
    shouldResizeFromCenter = false,
    renderEnvironment,
  }: {
    shouldMaintainAspectRatio?: boolean;
    shouldResizeFromCenter?: boolean;
    shouldInformMutation?: boolean;
    renderEnvironment?: RenderEnvironment;
  } = {},
) => {
  if (isTextElement(latestElement) && isTextElement(origElement)) {
    return resizeSingleTextElement(
      origElement,
      latestElement,
      scene,
      handleDirection,
      shouldResizeFromCenter,
      nextWidth,
      nextHeight,
      renderEnvironment,
    );
  }

  // Constraints and font scaling use magnitudes. Keep the signs for the
  // geometry below, where crossing the opposite edge flips the element.
  const flipFactorX = nextWidth < 0 ? -1 : 1;
  const flipFactorY = nextHeight < 0 ? -1 : 1;
  nextWidth = Math.abs(nextWidth);
  nextHeight = Math.abs(nextHeight);

  const elementsMap = scene.getNonDeletedElementsMap();
  const boundTextElement = getBoundTextElement(latestElement, elementsMap);
  const isResizingStickyNote = isStickyNoteElement(latestElement);
  let minSize: { width: number; height: number } | undefined;
  if (isResizingStickyNote) {
    // A note must fit one line at its label's font ceiling.
    minSize = boundTextElement
      ? getStickyNoteMinSize({
          fontSize: boundTextElement.baseFontSize ?? boundTextElement.fontSize,
          fontFamily: boundTextElement.fontFamily,
        })
      : { width: STICKY_NOTE_MIN_SIZE, height: STICKY_NOTE_MIN_SIZE };
  } else if (boundTextElement && !shouldMaintainAspectRatio) {
    minSize = {
      width: getApproxMinLineWidth(
        getFontString(boundTextElement),
        boundTextElement.lineHeight,
        renderEnvironment,
      ),
      height: getApproxMinLineHeight(
        boundTextElement.fontSize,
        boundTextElement.lineHeight,
      ),
    };
  }

  if (minSize) {
    nextWidth = Math.max(nextWidth, minSize.width);
    nextHeight = Math.max(nextHeight, minSize.height);
    if (shouldMaintainAspectRatio) {
      // Both dimensions must use the same scale even at the minimum size.
      const widthScale =
        origElement.width > 0 ? nextWidth / origElement.width : 0;
      const heightScale =
        origElement.height > 0 ? nextHeight / origElement.height : 0;
      const scale = Math.max(widthScale, heightScale);
      if (scale > 0 && Number.isFinite(scale)) {
        if (origElement.width > 0) {
          nextWidth = origElement.width * scale;
        }
        if (origElement.height > 0) {
          nextHeight = origElement.height * scale;
        }
      }
    }
  }

  let boundTextFont: { fontSize?: number } = {};
  if (boundTextElement && !isResizingStickyNote) {
    const stateOfBoundTextElementAtResize = originalElementsMap.get(
      boundTextElement.id,
    ) as typeof boundTextElement | undefined;
    if (stateOfBoundTextElementAtResize) {
      boundTextFont = {
        fontSize: stateOfBoundTextElementAtResize.fontSize,
      };
    }
    if (shouldMaintainAspectRatio) {
      const updatedElement = {
        ...latestElement,
        width: nextWidth,
        height: nextHeight,
      };

      const nextFont = measureFontSizeFromWidth(
        boundTextElement,
        elementsMap,
        getBoundTextMaxWidth(updatedElement, boundTextElement),
      );
      if (nextFont === null) {
        return;
      }
      boundTextFont = {
        fontSize: nextFont.size,
      };
    }
  }

  nextWidth *= flipFactorX;
  nextHeight *= flipFactorY;

  const rescaledPoints = rescalePointsInElement(
    origElement,
    nextWidth,
    nextHeight,
    true,
  );
  const rescaledSize = rescaledPoints.points?.length
    ? getSizeFromPoints(rescaledPoints.points)
    : null;
  const effectiveWidth =
    rescaledSize && rescaledSize.width === 0 ? 0 : nextWidth;
  const effectiveHeight =
    rescaledSize && rescaledSize.height === 0 ? 0 : nextHeight;

  let previousOrigin = pointFrom<GlobalPoint>(origElement.x, origElement.y);

  if (isLinearElement(origElement)) {
    const [x1, y1] = getElementBounds(origElement, originalElementsMap);
    previousOrigin = pointFrom<GlobalPoint>(x1, y1);
  }

  const newOrigin: {
    x: number;
    y: number;
  } = getResizedOrigin(
    previousOrigin,
    origElement.width,
    origElement.height,
    effectiveWidth,
    effectiveHeight,
    origElement.angle,
    handleDirection,
    shouldMaintainAspectRatio!!,
    shouldResizeFromCenter!!,
  );

  if (isLinearElement(origElement) && rescaledPoints.points) {
    const offsetX = origElement.x - previousOrigin[0];
    const offsetY = origElement.y - previousOrigin[1];

    newOrigin.x += offsetX;
    newOrigin.y += offsetY;

    const scaledX = rescaledPoints.points[0][0];
    const scaledY = rescaledPoints.points[0][1];

    newOrigin.x += scaledX;
    newOrigin.y += scaledY;

    rescaledPoints.points = rescaledPoints.points.map((p) =>
      pointFrom<LocalPoint>(p[0] - scaledX, p[1] - scaledY),
    );
  }

  // flipping
  if (effectiveWidth < 0) {
    newOrigin.x = newOrigin.x + effectiveWidth;
  }
  if (effectiveHeight < 0) {
    newOrigin.y = newOrigin.y + effectiveHeight;
  }

  let didMutateAuxInScene = false;
  let didMutateMainInScene = false;

  if ("scale" in latestElement && "scale" in origElement) {
    const prevScaleVersion = latestElement.version;
    scene.mutateElement(
      latestElement,
      {
        scale: [
          // defaulting because scaleX/Y can be 0/-0
          (Math.sign(nextWidth) || origElement.scale[0]) * origElement.scale[0],
          (Math.sign(nextHeight) || origElement.scale[1]) *
            origElement.scale[1],
        ],
      },
      {
        informMutation: false,
        isDragging: false,
      },
    );
    if (
      latestElement.version !== prevScaleVersion &&
      scene.getElementsMapIncludingDeleted().has(latestElement.id)
    ) {
      didMutateAuxInScene = true;
    }
  }

  if (
    isArrowElement(latestElement) &&
    boundTextElement &&
    shouldMaintainAspectRatio
  ) {
    const scale =
      latestElement.width > 0
        ? Math.abs(nextWidth) / latestElement.width
        : latestElement.height > 0
        ? Math.abs(nextHeight) / latestElement.height
        : 1;
    const fontSize = scale * boundTextElement.fontSize;
    if (!Number.isFinite(fontSize) || fontSize < MIN_FONT_SIZE) {
      if (didMutateAuxInScene) {
        scene.triggerUpdate();
      }
      return;
    }
    boundTextFont.fontSize = fontSize;
  }

  if (
    nextWidth !== 0 &&
    nextHeight !== 0 &&
    Number.isFinite(nextWidth) &&
    Number.isFinite(nextHeight) &&
    Number.isFinite(newOrigin.x) &&
    Number.isFinite(newOrigin.y)
  ) {
    const updates: ElementUpdate<ExcalidrawElement> = {
      ...newOrigin,
      width: Math.abs(nextWidth),
      height: Math.abs(nextHeight),
      ...rescaledPoints,
      ...(rescaledSize ?? {}),
    };

    if (isBindingElement(latestElement)) {
      if (latestElement.startBinding) {
        unbindBindingElement(latestElement, "start", scene);
      }

      if (latestElement.endBinding) {
        unbindBindingElement(latestElement, "end", scene);
      }
    }

    const prevElementWidth = latestElement.width;
    const prevMainVersion = latestElement.version;
    scene.mutateElement(latestElement, updates, {
      informMutation: false,
      isDragging: false,
    });
    if (
      shouldInformMutation &&
      latestElement.version !== prevMainVersion &&
      scene.getElementsMapIncludingDeleted().has(latestElement.id)
    ) {
      didMutateMainInScene = true;
    }

    if (isStickyNoteElement(latestElement)) {
      const stickyTextElement = getBoundTextElement(
        latestElement,
        scene.getNonDeletedElementsMap(),
      );
      const prevStickyVersion = latestElement.version;
      const prevStickyTextVersion = stickyTextElement?.version;
      updateStickyNoteLayout(latestElement, scene, {
        ...getStickyNoteResizeIntent(
          latestElement,
          originalElementsMap,
          handleDirection,
          {
            proportional: shouldMaintainAspectRatio,
            fromCenter: shouldResizeFromCenter,
          },
        ),
        // the arrow pass below is this function's — keep it single
        bindings: false,
        renderEnvironment,
        informMutation: false,
      });
      if (
        (latestElement.version !== prevStickyVersion &&
          scene.getElementsMapIncludingDeleted().has(latestElement.id)) ||
        (stickyTextElement &&
          stickyTextElement.version !== prevStickyTextVersion &&
          scene.getElementsMapIncludingDeleted().has(stickyTextElement.id))
      ) {
        didMutateAuxInScene = true;
      }
    } else {
      if (boundTextElement && boundTextFont != null) {
        const prevBoundTextVersion = boundTextElement.version;
        scene.mutateElement(
          boundTextElement,
          {
            fontSize: boundTextFont.fontSize,
          },
          {
            informMutation: false,
            isDragging: false,
          },
        );
        if (
          boundTextElement.version !== prevBoundTextVersion &&
          scene.getElementsMapIncludingDeleted().has(boundTextElement.id)
        ) {
          didMutateAuxInScene = true;
        }
      }
      handleBindTextResize(
        latestElement,
        scene,
        handleDirection,
        shouldMaintainAspectRatio ||
          ((handleDirection === "n" || handleDirection === "s") &&
            latestElement.width !== prevElementWidth),
        shouldResizeFromCenter,
        flipFactorY < 0,
        renderEnvironment,
      );
    }

    if (
      updateBoundElements(latestElement, scene, {
        renderEnvironment,
        informMutation: false,
      })
    ) {
      didMutateAuxInScene = true;
    }
  }

  if (didMutateMainInScene || didMutateAuxInScene) {
    scene.triggerUpdate();
  }
};

export const getNextSingleWidthAndHeightFromPointer = (
  latestElement: ExcalidrawElement,
  origElement: ExcalidrawElement,
  handleDirection: TransformHandleDirection,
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
  // Gets bounds corners
  const [x1, y1, x2, y2] = getResizedElementAbsoluteCoords(
    origElement,
    origElement.width,
    origElement.height,
    true,
  );
  const startTopLeft = pointFrom(x1, y1);
  const startBottomRight = pointFrom(x2, y2);
  const startCenter = pointCenter(startTopLeft, startBottomRight);

  // Calculate new dimensions based on cursor position
  const rotatedPointer = pointRotateRads(
    pointFrom(pointerX, pointerY),
    startCenter,
    -origElement.angle as Radians,
  );

  // Get bounds corners rendered on screen
  const [esx1, esy1, esx2, esy2] = getResizedElementAbsoluteCoords(
    latestElement,
    latestElement.width,
    latestElement.height,
    true,
  );

  const boundsCurrentWidth = esx2 - esx1;
  const boundsCurrentHeight = esy2 - esy1;

  // It's important we set the initial scale value based on the width and height at resize start,
  // otherwise previous dimensions affected by modifiers will be taken into account.
  const atStartBoundsWidth = startBottomRight[0] - startTopLeft[0];
  const atStartBoundsHeight = startBottomRight[1] - startTopLeft[1];

  // We have to use dimensions of element on screen, otherwise the scaling of the
  // dimensions won't match the cursor for linear elements.
  let nextWidth: number;
  if (boundsCurrentWidth > 0) {
    let scaleX = atStartBoundsWidth / boundsCurrentWidth;
    if (handleDirection.includes("e")) {
      scaleX = (rotatedPointer[0] - startTopLeft[0]) / boundsCurrentWidth;
    }
    if (handleDirection.includes("w")) {
      scaleX = (startBottomRight[0] - rotatedPointer[0]) / boundsCurrentWidth;
    }
    nextWidth = latestElement.width * scaleX;
  } else if (handleDirection.includes("e")) {
    nextWidth = rotatedPointer[0] - startTopLeft[0];
  } else if (handleDirection.includes("w")) {
    nextWidth = startBottomRight[0] - rotatedPointer[0];
  } else {
    nextWidth = origElement.width;
  }

  let nextHeight: number;
  if (boundsCurrentHeight > 0) {
    let scaleY = atStartBoundsHeight / boundsCurrentHeight;
    if (handleDirection.includes("s")) {
      scaleY = (rotatedPointer[1] - startTopLeft[1]) / boundsCurrentHeight;
    }
    if (handleDirection.includes("n")) {
      scaleY = (startBottomRight[1] - rotatedPointer[1]) / boundsCurrentHeight;
    }
    nextHeight = latestElement.height * scaleY;
  } else if (handleDirection.includes("s")) {
    nextHeight = rotatedPointer[1] - startTopLeft[1];
  } else if (handleDirection.includes("n")) {
    nextHeight = startBottomRight[1] - rotatedPointer[1];
  } else {
    nextHeight = origElement.height;
  }

  if (shouldResizeFromCenter) {
    nextWidth = 2 * nextWidth - origElement.width;
    nextHeight = 2 * nextHeight - origElement.height;
  }

  // adjust dimensions to keep sides ratio
  if (shouldMaintainAspectRatio) {
    if (handleDirection.length === 1) {
      const widthRatio =
        origElement.width > 0 ? Math.abs(nextWidth) / origElement.width : 1;
      const heightRatio =
        origElement.height > 0 ? Math.abs(nextHeight) / origElement.height : 1;
      nextHeight *= widthRatio;
      nextWidth *= heightRatio;
    }
    if (handleDirection.length === 2) {
      const widthRatio =
        origElement.width > 0 ? Math.abs(nextWidth) / origElement.width : 0;
      const heightRatio =
        origElement.height > 0 ? Math.abs(nextHeight) / origElement.height : 0;
      const ratio = Math.max(widthRatio, heightRatio);
      if (origElement.width > 0) {
        nextWidth = origElement.width * ratio * Math.sign(nextWidth);
      }
      if (origElement.height > 0) {
        nextHeight = origElement.height * ratio * Math.sign(nextHeight);
      }
    }
  }

  return {
    nextWidth,
    nextHeight,
  };
};

type OriginalBBoxCacheEntry = {
  originalMapSize: number;
  elementsMap: ElementsMap;
  hasBoundLinearText: boolean;
  selectedIds: readonly string[];
  origRefs: readonly (ExcalidrawElement | undefined)[];
  origVersions: readonly number[];
  boundTextIds: readonly string[];
  boundTextOrigRefs: readonly ExcalidrawElement[];
  boundTextOrigVersions: readonly number[];
  boundingBox: BoundingBox;
};

const originalSelectionBBoxCache = new WeakMap<
  ElementsMap,
  OriginalBBoxCacheEntry
>();

const getOriginalSelectionBoundingBox = (
  selectedElements: readonly NonDeletedExcalidrawElement[],
  originalElementsMap: ElementsMap,
  elementsMap: ElementsMap,
): BoundingBox => {
  const selLen = selectedElements.length;
  // Never cache when `originalElementsMap` aliases the live mutable `elementsMap`
  // (e.g. direct `resizeMultipleElements` calls omitting `originalElementsMap`).
  const canCache = originalElementsMap !== elementsMap;
  const cached = canCache
    ? originalSelectionBBoxCache.get(originalElementsMap)
    : undefined;
  if (
    cached !== undefined &&
    cached.originalMapSize === originalElementsMap.size &&
    cached.selectedIds.length === selLen &&
    (!cached.hasBoundLinearText || cached.elementsMap === elementsMap)
  ) {
    let valid = true;
    for (let i = 0; i < selLen; i++) {
      const id = selectedElements[i].id;
      const orig = originalElementsMap.get(id);
      if (
        id !== cached.selectedIds[i] ||
        orig !== cached.origRefs[i] ||
        (orig !== undefined && orig.version !== cached.origVersions[i])
      ) {
        valid = false;
        break;
      }
    }
    if (valid && cached.hasBoundLinearText) {
      for (let i = 0, len = cached.boundTextIds.length; i < len; i++) {
        const text = originalElementsMap.get(cached.boundTextIds[i]);
        if (
          text !== cached.boundTextOrigRefs[i] ||
          text.version !== cached.boundTextOrigVersions[i]
        ) {
          valid = false;
          break;
        }
      }
    }
    if (valid) {
      return cached.boundingBox;
    }
  }

  // getCommonBoundingBox() uses getBoundTextElement() which returns null for
  // original elements from pointerDownState, so we have to find and add these
  // bound text elements manually. Additionally, the coordinates of bound text
  // elements aren't always up to date.
  const combined: ExcalidrawElement[] = [];
  const selectedIds = canCache ? new Array<string>(selLen) : [];
  const origRefs = canCache
    ? new Array<ExcalidrawElement | undefined>(selLen)
    : [];
  const origVersions = canCache ? new Array<number>(selLen) : [];
  const boundTextIds: string[] = [];
  const boundTextOrigRefs: ExcalidrawElement[] = [];
  const boundTextOrigVersions: number[] = [];

  for (let i = 0; i < selLen; i++) {
    const id = selectedElements[i].id;
    const orig = originalElementsMap.get(id) as
      | NonDeletedExcalidrawElement
      | undefined;
    if (canCache) {
      selectedIds[i] = id;
      origRefs[i] = orig;
      origVersions[i] = orig ? orig.version : -1;
    }
    if (orig) {
      combined.push(orig);
    }
  }

  for (let i = 0, baseLen = combined.length; i < baseLen; i++) {
    const orig = combined[i];
    if (!isLinearElement(orig)) {
      continue;
    }
    const textId = getBoundTextElementId(orig);
    if (!textId) {
      continue;
    }
    const text = originalElementsMap.get(textId) ?? null;
    if (!isBoundToContainer(text)) {
      continue;
    }
    if (canCache) {
      boundTextIds.push(textId);
      boundTextOrigRefs.push(text);
      boundTextOrigVersions.push(text.version);
    }
    combined.push({
      ...text,
      ...LinearElementEditor.getBoundTextElementPosition(
        orig,
        text,
        elementsMap,
      ),
    } as ExcalidrawTextElementWithContainer);
  }

  const boundingBox = getCommonBoundingBox(combined);
  if (canCache) {
    originalSelectionBBoxCache.set(originalElementsMap, {
      originalMapSize: originalElementsMap.size,
      elementsMap,
      hasBoundLinearText: boundTextIds.length > 0,
      selectedIds,
      origRefs,
      origVersions,
      boundTextIds,
      boundTextOrigRefs,
      boundTextOrigVersions,
      boundingBox,
    });
  }
  return boundingBox;
};

const getResizeHandleAnchor = (
  handleDirection: TransformHandleDirection,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  width: number,
  height: number,
): [number, number] => {
  switch (handleDirection) {
    case "ne":
      return [minX, maxY];
    case "se":
      return [minX, minY];
    case "sw":
      return [maxX, minY];
    case "nw":
      return [maxX, maxY];
    case "e":
      return [minX, minY + height / 2];
    case "w":
      return [maxX, minY + height / 2];
    case "n":
      return [minX + width / 2, maxY];
    case "s":
      return [minX + width / 2, minY];
  }
};

const getNextMultipleWidthAndHeightFromPointer = (
  selectedElements: readonly NonDeletedExcalidrawElement[],
  originalElementsMap: ElementsMap,
  elementsMap: ElementsMap,
  handleDirection: TransformHandleDirection,
  pointerX: number,
  pointerY: number,
  {
    shouldMaintainAspectRatio = false,
    shouldResizeFromCenter = false,
  }: {
    shouldResizeFromCenter?: boolean;
    shouldMaintainAspectRatio?: boolean;
  } = {},
) => {
  const originalBoundingBox = getOriginalSelectionBoundingBox(
    selectedElements,
    originalElementsMap,
    elementsMap,
  );

  const { minX, minY, maxX, maxY, midX, midY } = originalBoundingBox;
  const width = maxX - minX;
  const height = maxY - minY;

  // anchor point must be on the opposite side of the dragged selection handle
  // or be the center of the selection if shouldResizeFromCenter
  const [anchorX, anchorY] = shouldResizeFromCenter
    ? [midX, midY]
    : getResizeHandleAnchor(
        handleDirection,
        minX,
        minY,
        maxX,
        maxY,
        width,
        height,
      );

  const resizeFromCenterScale = shouldResizeFromCenter ? 2 : 1;

  const scale =
    Math.max(
      width > 0 ? Math.abs(pointerX - anchorX) / width : 0,
      height > 0 ? Math.abs(pointerY - anchorY) / height : 0,
    ) * resizeFromCenterScale;

  let nextWidth =
    handleDirection.includes("e") || handleDirection.includes("w")
      ? Math.abs(pointerX - anchorX) * resizeFromCenterScale
      : width;
  let nextHeight =
    handleDirection.includes("n") || handleDirection.includes("s")
      ? Math.abs(pointerY - anchorY) * resizeFromCenterScale
      : height;

  if (shouldMaintainAspectRatio) {
    nextWidth = width * scale * Math.sign(pointerX - anchorX);
    nextHeight = height * scale * Math.sign(pointerY - anchorY);
  }

  let flipByX = false;
  let flipByY = false;
  switch (handleDirection) {
    case "ne":
      flipByX = pointerX < anchorX;
      flipByY = pointerY > anchorY;
      break;
    case "se":
      flipByX = pointerX < anchorX;
      flipByY = pointerY < anchorY;
      break;
    case "sw":
      flipByX = pointerX > anchorX;
      flipByY = pointerY < anchorY;
      break;
    case "nw":
      flipByX = pointerX > anchorX;
      flipByY = pointerY > anchorY;
      break;
    case "e":
      flipByX = pointerX < anchorX;
      break;
    case "w":
      flipByX = pointerX > anchorX;
      break;
    case "n":
      flipByY = pointerY > anchorY;
      break;
    case "s":
      flipByY = pointerY < anchorY;
      break;
  }

  return {
    originalBoundingBox,
    nextWidth,
    nextHeight,
    flipByX,
    flipByY,
  };
};

export const resizeMultipleElements = (
  selectedElements: readonly NonDeletedExcalidrawElement[],
  elementsMap: ElementsMap,
  handleDirection: TransformHandleDirection,
  scene: Scene,
  originalElementsMap: ElementsMap,
  {
    shouldMaintainAspectRatio = false,
    shouldResizeFromCenter = false,
    flipByX = false,
    flipByY = false,
    nextHeight,
    nextWidth,
    originalBoundingBox,
    renderEnvironment,
  }: {
    nextWidth?: number;
    nextHeight?: number;
    shouldMaintainAspectRatio?: boolean;
    shouldResizeFromCenter?: boolean;
    flipByX?: boolean;
    flipByY?: boolean;
    // added to improve performance
    originalBoundingBox?: BoundingBox;
    renderEnvironment?: RenderEnvironment;
  } = {},
) => {
  // in the case of just flipping, there is no need to specify the next width and height
  if (
    nextWidth === undefined &&
    nextHeight === undefined &&
    flipByX === undefined &&
    flipByY === undefined
  ) {
    return;
  }

  // do not allow next width or height to be 0
  if (nextHeight === 0 || nextWidth === 0) {
    return;
  }

  if (!originalElementsMap) {
    originalElementsMap = elementsMap;
  }

  const targetOrigs: NonDeletedExcalidrawElement[] = [];
  const targetLatests: NonDeletedExcalidrawElement[] = [];
  let keepAspectRatio = shouldMaintainAspectRatio;

  for (let i = 0, len = selectedElements.length; i < len; i++) {
    const element = selectedElements[i];
    // originalElementsMap holds snapshots of the (non-deleted) selection
    const origElement = originalElementsMap.get(element.id) as
      | NonDeletedExcalidrawElement
      | undefined;
    if (origElement) {
      targetOrigs.push(origElement);
      targetLatests.push(element);
      if (
        !keepAspectRatio &&
        (element.angle !== 0 || element.type === "text" || isInGroup(element))
      ) {
        keepAspectRatio = true;
      }
    }
  }

  const boundingBox =
    originalBoundingBox ??
    getOriginalSelectionBoundingBox(
      selectedElements,
      originalElementsMap,
      elementsMap,
    );
  const { minX, minY, maxX, maxY, midX, midY } = boundingBox;
  const width = maxX - minX;
  const height = maxY - minY;

  if (nextWidth === undefined && nextHeight === undefined) {
    nextWidth = width;
    nextHeight = height;
  }

  if (shouldMaintainAspectRatio) {
    if (nextWidth === undefined) {
      nextWidth = height > 0 ? nextHeight! * (width / height) : width;
    } else if (nextHeight === undefined) {
      nextHeight = width > 0 ? nextWidth! * (height / width) : height;
    } else if (
      nextHeight !== 0 &&
      height > 0 &&
      Math.abs(nextWidth / nextHeight - width / height) > 0.001
    ) {
      nextWidth = nextHeight * (width / height);
    }
  }

  if (nextWidth && nextHeight) {
    let scaleX =
      handleDirection.includes("e") || handleDirection.includes("w")
        ? width > 0
          ? Math.abs(nextWidth) / width
          : 1
        : 1;
    let scaleY =
      handleDirection.includes("n") || handleDirection.includes("s")
        ? height > 0
          ? Math.abs(nextHeight) / height
          : 1
        : 1;

    let scale: number;

    if (handleDirection.length === 1) {
      scale =
        handleDirection.includes("e") || handleDirection.includes("w")
          ? scaleX
          : scaleY;
    } else {
      scale = Math.max(
        width > 0 ? Math.abs(nextWidth) / width : 0,
        height > 0 ? Math.abs(nextHeight) / height : 0,
      );
    }

    // anchor point must be on the opposite side of the dragged selection handle
    // or be the center of the selection if shouldResizeFromCenter
    const [anchorX, anchorY] = shouldResizeFromCenter
      ? [midX, midY]
      : getResizeHandleAnchor(
          handleDirection,
          minX,
          minY,
          maxX,
          maxY,
          width,
          height,
        );

    if (keepAspectRatio) {
      scaleX = scale;
      scaleY = scale;
    }

    /**
     * to flip an element:
     * 1. determine over which axis is the element being flipped
     *    (could be x, y, or both) indicated by `flipFactorX` & `flipFactorY`
     * 2. shift element's position by the amount of width or height (or both) or
     *    mirror points in the case of linear & freedraw elemenets
     * 3. adjust element angle
     */
    const flipFactorX = flipByX ? -1 : 1;
    const flipFactorY = flipByY ? -1 : 1;

    type ResizeElementUpdate = Mutable<
      Pick<ExcalidrawElement, "x" | "y" | "width" | "height" | "angle">
    > & {
      points?: ExcalidrawLinearElement["points"];
      fontSize?: ExcalidrawTextElement["fontSize"];
      scale?: ExcalidrawImageElement["scale"];
      startBinding?: ExcalidrawElbowArrowElement["startBinding"];
      endBinding?: ExcalidrawElbowArrowElement["endBinding"];
      fixedSegments?: ExcalidrawElbowArrowElement["fixedSegments"];
    };

    const elementsAndUpdates: {
      element: NonDeletedExcalidrawElement;
      update: ResizeElementUpdate;
      boundTextFontSize: ExcalidrawTextElement["fontSize"] | undefined;
    }[] = [];

    for (let i = 0, len = targetOrigs.length; i < len; i++) {
      const orig = targetOrigs[i];
      const latest = targetLatests[i];
      const origType = orig.type;

      // bounded text elements are updated along with their container elements
      if (origType === "text" && orig.containerId !== null) {
        continue;
      }

      const nextElWidth = orig.width * scaleX;
      const nextElHeight = orig.height * scaleY;
      const angle = normalizeRadians(
        (orig.angle * flipFactorX * flipFactorY) as Radians,
      );

      const isLinearOrFreeDraw =
        origType === "line" || origType === "arrow" || origType === "freedraw";
      const offsetX = orig.x - anchorX;
      const offsetY = orig.y - anchorY;
      const shiftX = flipByX && !isLinearOrFreeDraw ? nextElWidth : 0;
      const shiftY = flipByY && !isLinearOrFreeDraw ? nextElHeight : 0;
      const x = anchorX + flipFactorX * (offsetX * scaleX + shiftX);
      const y = anchorY + flipFactorY * (offsetY * scaleY + shiftY);

      const update: ResizeElementUpdate = {
        x,
        y,
        width: nextElWidth,
        height: nextElHeight,
        angle,
      };

      if (isLinearOrFreeDraw) {
        const rescaled = rescalePointsXY(
          orig.points,
          nextElWidth * flipFactorX,
          nextElHeight * flipFactorY,
        );
        update.points = rescaled.points;
        if (rescaled.points.length) {
          update.width = rescaled.width;
          update.height = rescaled.height;
        }

        if (isElbowArrow(orig)) {
          // Mirror fixed point binding for elbow arrows
          // when resize goes into the negative direction
          if (orig.startBinding) {
            update.startBinding = {
              ...orig.startBinding,
              fixedPoint: [
                flipByX
                  ? -orig.startBinding.fixedPoint[0] + 1
                  : orig.startBinding.fixedPoint[0],
                flipByY
                  ? -orig.startBinding.fixedPoint[1] + 1
                  : orig.startBinding.fixedPoint[1],
              ],
            };
          }
          if (orig.endBinding) {
            update.endBinding = {
              ...orig.endBinding,
              fixedPoint: [
                flipByX
                  ? -orig.endBinding.fixedPoint[0] + 1
                  : orig.endBinding.fixedPoint[0],
                flipByY
                  ? -orig.endBinding.fixedPoint[1] + 1
                  : orig.endBinding.fixedPoint[1],
              ],
            };
          }
          if (orig.fixedSegments && rescaled.points) {
            const rescaledPts = rescaled.points;
            const nextFixedSegments: FixedSegment[] = [];
            for (let s = 0; s < orig.fixedSegments.length; s++) {
              const segment = orig.fixedSegments[s];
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
            update.fixedSegments = nextFixedSegments;
          }
        }
      } else if (origType === "image") {
        update.scale = [
          orig.scale[0] * flipFactorX,
          orig.scale[1] * flipFactorY,
        ];
      } else if (origType === "text") {
        const metrics = measureFontSizeFromWidth(
          orig,
          elementsMap,
          nextElWidth,
        );
        if (!metrics) {
          return;
        }
        update.fontSize = metrics.size;
      }

      let boundTextFontSize: ExcalidrawTextElement["fontSize"] | undefined;
      if (
        orig.boundElements &&
        orig.boundElements.length > 0 &&
        origType !== "stickynote"
      ) {
        const boundTextId = getBoundTextElementId(orig);
        const boundTextElement = boundTextId
          ? (originalElementsMap.get(boundTextId) as
              | ExcalidrawTextElementWithContainer
              | undefined)
          : undefined;
        // sticky notes derive their label's size from the layout below
        if (boundTextElement) {
          if (keepAspectRatio) {
            const newFontSize = boundTextElement.fontSize * scale;
            if (!Number.isFinite(newFontSize) || newFontSize < MIN_FONT_SIZE) {
              return;
            }
            boundTextFontSize = newFontSize;
          } else {
            boundTextFontSize = boundTextElement.fontSize;
          }
        }
      }

      if (
        !Number.isFinite(update.x) ||
        !Number.isFinite(update.y) ||
        !Number.isFinite(update.width) ||
        !Number.isFinite(update.height) ||
        !Number.isFinite(update.angle)
      ) {
        return;
      }

      elementsAndUpdates.push({
        element: latest,
        update,
        boundTextFontSize,
      });
    }

    const updateCount = elementsAndUpdates.length;
    const elementsToUpdate = new Array<NonDeletedExcalidrawElement>(
      updateCount,
    );
    const resizedElementIds = new Set<ExcalidrawElement["id"]>();
    const elementsWithBoundArrows: NonDeletedExcalidrawElement[] = [];

    for (let i = 0; i < updateCount; i++) {
      const el = elementsAndUpdates[i].element;
      elementsToUpdate[i] = el;
      resizedElementIds.add(el.id);
    }

    const selectedElbowUpdates: {
      element: NonDeleted<ExcalidrawElbowArrowElement>;
      boundTextFontSize: ExcalidrawTextElement["fontSize"] | undefined;
      update: ResizeElementUpdate;
    }[] = [];
    let didMutate = false;

    const unbindUnselectedArrowEnds = (
      element: NonDeletedExcalidrawElement,
    ) => {
      if (!isBindingElement(element)) {
        return;
      }
      if (
        element.startBinding &&
        !resizedElementIds.has(element.startBinding.elementId)
      ) {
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
      if (
        element.endBinding &&
        !resizedElementIds.has(element.endBinding.elementId)
      ) {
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
    };

    const canCacheArrowLabel = originalElementsMap !== elementsMap;
    let arrowLabelCache: Map<string, ArrowLabelResizeEntry> | undefined;

    const resizeBoundText = (
      element: NonDeletedExcalidrawElement,
      boundTextFontSize: ExcalidrawTextElement["fontSize"] | undefined,
      angle: Radians,
    ) => {
      if (!boundTextFontSize) {
        return;
      }
      const boundTextElement = getBoundTextElement(element, elementsMap);
      if (boundTextElement) {
        const isArrowContainer = element.type === "arrow";
        const useArrowLabelCache = canCacheArrowLabel && isArrowContainer;
        let arrowMaxWidth = 0;
        if (useArrowLabelCache) {
          if (arrowLabelCache === undefined) {
            arrowLabelCache = gestureArrowLabelCache.get(originalElementsMap);
            if (arrowLabelCache === undefined) {
              arrowLabelCache = new Map();
              gestureArrowLabelCache.set(originalElementsMap, arrowLabelCache);
            }
          }
          arrowMaxWidth = getBoundTextMaxWidth(element, boundTextElement);
          if (boundTextElement.fontSize === boundTextFontSize) {
            const cached = arrowLabelCache.get(boundTextElement.id);
            if (
              cached !== undefined &&
              cached.version === boundTextElement.version &&
              cached.fontSize === boundTextElement.fontSize &&
              cached.fontFamily === boundTextElement.fontFamily &&
              cached.lineHeight === boundTextElement.lineHeight &&
              cached.originalText === boundTextElement.originalText &&
              cached.text === boundTextElement.text &&
              cached.width === boundTextElement.width &&
              cached.height === boundTextElement.height &&
              cached.renderEnvironment === renderEnvironment &&
              (arrowMaxWidth === cached.maxWidth ||
                (cached.isUnwrapped && arrowMaxWidth >= cached.maxWidth))
            ) {
              return;
            }
          }
        }

        const prevContainerVersion = element.version;
        const prevTextVersion = boundTextElement.version;
        const prevFontSize = boundTextElement.fontSize;
        const nextTextAngle = isLinearElement(element) ? undefined : angle;
        if (
          prevFontSize !== boundTextFontSize ||
          (nextTextAngle !== undefined &&
            boundTextElement.angle !== nextTextAngle)
        ) {
          scene.mutateElement(
            boundTextElement,
            {
              fontSize: boundTextFontSize,
              angle: nextTextAngle,
            },
            MUTATE_NO_INFORM_OPTS,
          );
        }
        handleBindTextResize(
          element,
          scene,
          handleDirection,
          true,
          shouldResizeFromCenter,
          flipByY,
          renderEnvironment,
          false,
          elementsMap,
        );
        if (useArrowLabelCache && arrowLabelCache !== undefined) {
          const postMaxWidth =
            prevFontSize === boundTextElement.fontSize
              ? arrowMaxWidth
              : getBoundTextMaxWidth(element, boundTextElement);
          const origText = boundTextElement.originalText;
          arrowLabelCache.set(boundTextElement.id, {
            version: boundTextElement.version,
            fontSize: boundTextElement.fontSize,
            fontFamily: boundTextElement.fontFamily,
            lineHeight: boundTextElement.lineHeight,
            originalText: origText,
            text: boundTextElement.text,
            width: boundTextElement.width,
            height: boundTextElement.height,
            maxWidth: postMaxWidth,
            isUnwrapped:
              Number.isFinite(postMaxWidth) &&
              postMaxWidth >= 0 &&
              boundTextElement.text === origText &&
              origText.indexOf("\t") === -1 &&
              origText.indexOf("\r") === -1,
            renderEnvironment,
          });
        }
        if (
          !didMutate &&
          ((element.version !== prevContainerVersion &&
            scene.getElement(element.id) !== null) ||
            (boundTextElement.version !== prevTextVersion &&
              scene.getElement(boundTextElement.id) !== null))
        ) {
          didMutate = true;
        }
      }
    };

    // Pass 1: resize all non-elbow elements (and settle sticky note / bound-text
    // layout) and unbind any selected arrows whose targets are outside the selection.
    for (let i = 0; i < updateCount; i++) {
      const { element, update, boundTextFontSize } = elementsAndUpdates[i];
      if (isElbowArrow(element)) {
        unbindUnselectedArrowEnds(element);
        let nextUpdate = update;
        if (!element.startBinding && "startBinding" in nextUpdate) {
          const { startBinding: _, ...rest } = nextUpdate;
          nextUpdate = rest;
        }
        if (!element.endBinding && "endBinding" in nextUpdate) {
          const { endBinding: _, ...rest } = nextUpdate;
          nextUpdate = rest;
        }
        selectedElbowUpdates.push({
          element,
          boundTextFontSize,
          update: nextUpdate,
        });
        continue;
      }

      const { angle } = update;
      const prevVersion = element.version;
      scene.mutateElement(element, update, MUTATE_NO_INFORM_OPTS);
      if (
        !didMutate &&
        element.version !== prevVersion &&
        scene.getElement(element.id) !== null
      ) {
        didMutate = true;
      }

      unbindUnselectedArrowEnds(element);

      if (element.type === "stickynote") {
        const prevStickyVersion = element.version;
        const stickyText = getBoundTextElement(element, elementsMap);
        const prevStickyTextVersion = stickyText?.version;
        // the content correction runs before the (single) arrow pass below
        updateStickyNoteLayout(element, scene, {
          ...getStickyNoteResizeIntent(
            element,
            originalElementsMap,
            handleDirection,
            {
              proportional: keepAspectRatio,
              fromCenter: shouldResizeFromCenter,
              flip: flipByX || flipByY,
            },
          ),
          bindings: false,
          renderEnvironment,
          informMutation: false,
        });
        if (
          !didMutate &&
          ((element.version !== prevStickyVersion &&
            scene.getElement(element.id) !== null) ||
            (stickyText &&
              stickyText.version !== prevStickyTextVersion &&
              scene.getElement(stickyText.id) !== null))
        ) {
          didMutate = true;
        }
      } else {
        resizeBoundText(element, boundTextFontSize, angle);
      }

      if (hasBoundArrow(element)) {
        elementsWithBoundArrows.push(element);
      }
    }

    // Pass 2A: route selected elbow arrows (and their bound text) against
    // final Pass 1 target bounds (including sticky note & text-expanded containers).
    for (let i = 0, len = selectedElbowUpdates.length; i < len; i++) {
      const { element, boundTextFontSize, update } = selectedElbowUpdates[i];
      const prevVersion = element.version;
      scene.mutateElement(element, update, MUTATE_NO_INFORM_OPTS);
      if (
        !didMutate &&
        element.version !== prevVersion &&
        scene.getElement(element.id) !== null
      ) {
        didMutate = true;
      }

      // `updateElbowArrowPoints` short-circuits when both `points` and
      // `fixedSegments` are provided (preserving scaled fixed segments). Snap
      // any still-bound endpoints onto Pass 1's settled target outlines (e.g.
      // sticky notes / text-expanded containers & constant binding gaps).
      if (
        update.fixedSegments &&
        (element.startBinding || element.endBinding) &&
        updateBoundArrow(
          element,
          scene,
          scene.getNonDeletedElementsMap(),
          renderEnvironment,
          false,
          false,
        )
      ) {
        didMutate = true;
      }

      resizeBoundText(element, boundTextFontSize, update.angle);

      if (hasBoundArrow(element)) {
        elementsWithBoundArrows.push(element);
      }
    }

    // Pass 2B: update unselected bound arrows once against every resized
    // element's final geometry.
    if (elementsWithBoundArrows.length > 0) {
      const updatedArrowIds = new Set<ExcalidrawElement["id"]>();
      for (let i = 0, len = elementsWithBoundArrows.length; i < len; i++) {
        if (
          updateBoundElements(elementsWithBoundArrows[i], scene, {
            simultaneouslyUpdated: elementsToUpdate,
            renderEnvironment,
            informMutation: false,
            updatedArrowIds,
          })
        ) {
          didMutate = true;
        }
      }
    }

    if (didMutate) {
      scene.triggerUpdate();
    }
  }
};
