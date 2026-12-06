import rough from "roughjs/bin/rough";
import {
  arrayToMap,
  type Bounds,
  invariant,
  rescalePoints,
  sizeOf,
} from "@excalidraw/common";
import {
  clamp,
  degreesToRadians,
  lineSegment,
  pointFrom,
  pointDistance,
  pointFromArray,
  pointRotateRads,
  vectorDot,
  vectorFromPoint,
} from "@excalidraw/math";
import { getCurvePathOps } from "@excalidraw/utils/shape";
import { pointsOnBezierCurves } from "points-on-curve";

import type {
  Curve,
  Degrees,
  GlobalPoint,
  LineSegment,
  LocalPoint,
  Radians,
} from "@excalidraw/math";
import type { AppState } from "@excalidraw/excalidraw/types";
import type { Mutable } from "@excalidraw/common/utility-types";

import {
  ELBOW_ARROW_CORNER_RADIUS,
  generateElbowArrowShape,
  generateRoughOptions,
} from "./shape";
import { ShapeCache } from "./shape";
import { LinearElementEditor } from "./linearElementEditor";
import { getBoundTextElement, getContainerElement } from "./textElement";
import {
  isArrowElement,
  isElbowArrow,
  isFrameLikeElement,
  isFreeDrawElement,
  isLinearElement,
  isLineElement,
  isTextElement,
  isExcalidrawElement,
} from "./typeChecks";
import { getElementShape } from "./shape";
import {
  deconstructDiamondElement,
  deconstructRectanguloidElement,
} from "./utils";
import { intersectElementWithLineSegment } from "./collision";
import {
  elementOverlapsWithFrame,
  getContainingFrame,
  isFrameClippable,
} from "./frame";

import type { Drawable, Op } from "roughjs/bin/core";
import type { Point as RoughPoint } from "roughjs/bin/geometry";
import type {
  Arrowhead,
  CardinalityArrowhead,
  ElementsMap,
  ElementsMapOrArray,
  ExcalidrawDiamondElement,
  ExcalidrawElement,
  ExcalidrawEllipseElement,
  ExcalidrawFrameLikeElement,
  ExcalidrawFreeDrawElement,
  ExcalidrawLinearElement,
  ExcalidrawRectanguloidElement,
  ExcalidrawTextElementWithContainer,
  GroupId,
  NonDeleted,
  NonDeletedExcalidrawElement,
} from "./types";

export type RectangleBox = {
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
};

type MaybeQuadraticSolution = [number | null, number | null] | false;

export type SceneBounds = readonly [
  sceneX: number,
  sceneY: number,
  sceneX2: number,
  sceneY2: number,
];

type ElementBoundsCacheEntry = {
  bounds: Bounds;
  localX1: number;
  localY1: number;
  localX2: number;
  localY2: number;
  hasLocalBounds: boolean;
  type: ExcalidrawElement["type"];
  version: ExcalidrawElement["version"];
  versionNonce: ExcalidrawElement["versionNonce"];
  x: ExcalidrawElement["x"];
  y: ExcalidrawElement["y"];
  width: ExcalidrawElement["width"];
  height: ExcalidrawElement["height"];
  angle: ExcalidrawElement["angle"];
  roundnessType: number | null;
  roundnessValue: number | null;
  points: readonly LocalPoint[] | null;
  pointsLength: number;
  elbowed: boolean;
  roughness: ExcalidrawElement["roughness"];
  seed: ExcalidrawElement["seed"];
  strokeWidth: ExcalidrawElement["strokeWidth"];
  strokeStyle: ExcalidrawElement["strokeStyle"];
  backgroundColor: ExcalidrawElement["backgroundColor"];
  fillStyle: ExcalidrawElement["fillStyle"];
  polygon: boolean;
  shapeRef: Drawable | null;
  boundTextId: ExcalidrawElement["id"] | null;
  boundTextVersion: ExcalidrawElement["version"] | null;
  boundTextVersionNonce: ExcalidrawElement["versionNonce"] | null;
  boundTextWidth: number;
  boundTextHeight: number;
  boundTextLabelPosition: number | null | undefined;
  boundTextX: number;
  boundTextY: number;
};

const EMPTY_LOCAL_BOUNDS: Readonly<Bounds> = Object.freeze([
  0, 0, 0, 0,
] as const);

const curveDrawableBoundsCache = new WeakMap<
  Drawable,
  Readonly<Bounds> | null
>();

export const getCurveDrawableBounds = (
  drawable: Drawable | undefined,
): Readonly<Bounds> | null => {
  if (!drawable) {
    return null;
  }
  const cached = curveDrawableBoundsCache.get(drawable);
  if (cached !== undefined) {
    return cached;
  }
  const ops = getCurvePathOps(drawable);
  const bounds = ops.length > 0 ? getMinMaxXYFromCurvePathOps(ops) : null;
  curveDrawableBoundsCache.set(drawable, bounds);
  return bounds;
};

export const getLinearElementLocalBounds = (
  element: ExcalidrawLinearElement,
): Readonly<Bounds> => {
  const shape = ShapeCache.generateElementShape(element, null);
  const curveBounds = getCurveDrawableBounds(shape[0]);
  return curveBounds !== null
    ? curveBounds
    : getBoundsFromPoints(element.points);
};

type FreeDrawLocalBoundsCacheEntry = {
  bounds: Readonly<Bounds>;
  points: readonly LocalPoint[];
  pointsLength: number;
  version: number;
  versionNonce: number;
  x: number;
  y: number;
  width: number;
  height: number;
  p0x: number;
  p0y: number;
  pLastX: number;
  pLastY: number;
};

const freeDrawLocalBoundsCache = new WeakMap<
  ExcalidrawFreeDrawElement,
  FreeDrawLocalBoundsCacheEntry
>();

export const getFreeDrawElementLocalBounds = (
  element: ExcalidrawFreeDrawElement,
): Readonly<Bounds> => {
  const pts = element.points;
  const len = pts.length;
  if (len === 0) {
    return EMPTY_LOCAL_BOUNDS;
  }

  const p0 = pts[0];
  const pLast = pts[len - 1];
  const p0x = p0[0];
  const p0y = p0[1];
  const pLastX = pLast[0];
  const pLastY = pLast[1];
  const version = element.version;
  const versionNonce = element.versionNonce;
  const cached = freeDrawLocalBoundsCache.get(element);

  if (
    cached !== undefined &&
    Number.isFinite(version) &&
    version !== 0 &&
    cached.points === pts &&
    cached.pointsLength === len &&
    cached.width === element.width &&
    cached.height === element.height &&
    cached.p0x === p0x &&
    cached.p0y === p0y &&
    cached.pLastX === pLastX &&
    cached.pLastY === pLastY
  ) {
    // Tier 1: Exact hit (0 allocations)
    if (
      cached.version === version &&
      cached.versionNonce === versionNonce &&
      cached.x === element.x &&
      cached.y === element.y
    ) {
      return cached.bounds;
    }

    // Tier 2: Pure finite (x, y) translation hit (drag)
    if (
      Number.isFinite(element.x) &&
      Number.isFinite(element.y) &&
      (cached.x !== element.x || cached.y !== element.y)
    ) {
      cached.x = element.x;
      cached.y = element.y;
      cached.version = version;
      cached.versionNonce = versionNonce;
      return cached.bounds;
    }
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < len; i++) {
    const pt = pts[i];
    const x = pt[0];
    const y = pt[1];
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  const bounds: Bounds = [minX, minY, maxX, maxY];

  if (cached !== undefined) {
    cached.bounds = bounds;
    cached.points = pts;
    cached.pointsLength = len;
    cached.version = version;
    cached.versionNonce = versionNonce;
    cached.x = element.x;
    cached.y = element.y;
    cached.width = element.width;
    cached.height = element.height;
    cached.p0x = p0x;
    cached.p0y = p0y;
    cached.pLastX = pLastX;
    cached.pLastY = pLastY;
  } else {
    freeDrawLocalBoundsCache.set(element, {
      bounds,
      points: pts,
      pointsLength: len,
      version,
      versionNonce,
      x: element.x,
      y: element.y,
      width: element.width,
      height: element.height,
      p0x,
      p0y,
      pLastX,
      pLastY,
    });
  }

  return bounds;
};

export class ElementBounds {
  private static boundsCache = new WeakMap<
    ExcalidrawElement,
    ElementBoundsCacheEntry
  >();
  private static nonRotatedBoundsCache = new WeakMap<
    ExcalidrawElement,
    ElementBoundsCacheEntry
  >();

  static getBounds(
    element: ExcalidrawElement,
    elementsMap: ElementsMap,
    nonRotated: boolean = false,
  ): Bounds {
    const isNonRotated = nonRotated && element.angle !== 0;
    const elType = element.type;

    // Bound text position can depend on its container (e.g. arrows) without
    // bumping the label's own version; skip both cache read and write.
    if (elType === "text" && element.containerId != null) {
      return isNonRotated
        ? ElementBounds.calculateBounds(
            {
              ...element,
              angle: 0 as Radians,
            },
            elementsMap,
          )
        : ElementBounds.calculateBounds(element, elementsMap);
    }

    const cache = isNonRotated
      ? ElementBounds.nonRotatedBoundsCache
      : ElementBounds.boundsCache;
    const isLinear = elType === "line" || elType === "arrow";
    const isFreeDraw = elType === "freedraw";
    const points = isLinear || isFreeDraw ? element.points : null;
    const pointsLength = points ? points.length : 0;
    let boundTextElement: NonDeleted<ExcalidrawTextElementWithContainer> | null =
      null;
    if (isLinear && element.boundElements && element.boundElements.length > 0) {
      boundTextElement = getBoundTextElement(element, elementsMap);
    }

    const roundnessType = isLinear ? element.roundness?.type ?? null : null;
    const roundnessValue = isLinear ? element.roundness?.value ?? null : null;
    const elbowed = isLinear && isElbowArrow(element);
    const polygon = isLinear && isLineElement(element) && !!element.polygon;
    const shapeRef = isLinear
      ? ShapeCache.get(element, null)?.[0] ?? null
      : null;

    const cached = cache.get(element);

    const linearOptionsMatch =
      !isLinear ||
      (cached !== undefined &&
        cached.roundnessType === roundnessType &&
        cached.roundnessValue === roundnessValue &&
        cached.elbowed === elbowed &&
        cached.roughness === element.roughness &&
        cached.seed === element.seed &&
        cached.strokeWidth === element.strokeWidth &&
        cached.strokeStyle === element.strokeStyle &&
        cached.backgroundColor === element.backgroundColor &&
        cached.fillStyle === element.fillStyle &&
        cached.polygon === polygon);

    const shapeAndGeomMatch =
      cached !== undefined &&
      cached.type === element.type &&
      cached.width === element.width &&
      cached.height === element.height &&
      cached.angle === element.angle &&
      cached.points === points &&
      cached.pointsLength === pointsLength &&
      linearOptionsMatch &&
      (!isLinear || cached.shapeRef === shapeRef);

    const boundTextGeomMatch =
      cached !== undefined &&
      (boundTextElement === null
        ? cached.boundTextId === null
        : cached.boundTextId === boundTextElement.id &&
          cached.boundTextWidth === boundTextElement.width &&
          cached.boundTextHeight === boundTextElement.height &&
          cached.boundTextLabelPosition === boundTextElement.labelPosition);

    // Tier 1: Exact hit (0 allocations)
    if (
      shapeAndGeomMatch &&
      boundTextGeomMatch &&
      cached.version === element.version &&
      cached.versionNonce === element.versionNonce &&
      cached.x === element.x &&
      cached.y === element.y &&
      (boundTextElement === null ||
        (cached.boundTextVersion === boundTextElement.version &&
          cached.boundTextVersionNonce === boundTextElement.versionNonce &&
          cached.boundTextX === boundTextElement.x &&
          cached.boundTextY === boundTextElement.y))
    ) {
      return cached.bounds;
    }

    const isFiniteElement =
      Number.isFinite(element.x) &&
      Number.isFinite(element.y) &&
      Number.isFinite(element.width) &&
      Number.isFinite(element.height) &&
      Number.isFinite(element.angle);

    const disallowLinearTranslationReuse =
      isLinear && boundTextElement !== null && pointsLength < 2;

    // Tier 2: Translation hit — pure (x, y) move with identical local geometry
    // (0 cache-entry allocation, 0 cumulative drift)
    if (
      isFiniteElement &&
      shapeAndGeomMatch &&
      boundTextGeomMatch &&
      cached.hasLocalBounds &&
      !disallowLinearTranslationReuse
    ) {
      const bounds: Bounds = [
        element.x + cached.localX1,
        element.y + cached.localY1,
        element.x + cached.localX2,
        element.y + cached.localY2,
      ];
      cached.bounds = bounds;
      cached.x = element.x;
      cached.y = element.y;
      cached.version = element.version;
      cached.versionNonce = element.versionNonce;
      if (boundTextElement) {
        cached.boundTextVersion = boundTextElement.version;
        cached.boundTextVersionNonce = boundTextElement.versionNonce;
        cached.boundTextX = boundTextElement.x;
        cached.boundTextY = boundTextElement.y;
      }
      return bounds;
    }

    // If a linear element's shape-defining properties or points changed in place
    // without going through `mutateElement` (which invalidates `ShapeCache`),
    // drop the stale cached drawable so recomputation reflects the live fields.
    if (
      isLinear &&
      cached !== undefined &&
      shapeRef !== null &&
      cached.shapeRef === shapeRef &&
      (!linearOptionsMatch ||
        cached.type !== element.type ||
        cached.width !== element.width ||
        cached.height !== element.height ||
        cached.points !== points ||
        cached.pointsLength !== pointsLength)
    ) {
      ShapeCache.delete(element);
    }

    // Tier 3: Cold miss
    let bounds: Bounds;
    let localX1 = 0;
    let localY1 = 0;
    let localX2 = 0;
    let localY2 = 0;
    let hasLocalBounds = false;

    if (isFiniteElement && !disallowLinearTranslationReuse) {
      const effectiveAngle = (isNonRotated ? 0 : element.angle) as Radians;
      const localBounds = ElementBounds.calculateLocalBounds(
        element,
        elementsMap,
        effectiveAngle,
        boundTextElement,
      );
      localX1 = localBounds[0];
      localY1 = localBounds[1];
      localX2 = localBounds[2];
      localY2 = localBounds[3];
      hasLocalBounds =
        Number.isFinite(localX1) &&
        Number.isFinite(localY1) &&
        Number.isFinite(localX2) &&
        Number.isFinite(localY2);
      bounds = [
        element.x + localX1,
        element.y + localY1,
        element.x + localX2,
        element.y + localY2,
      ];
    } else {
      bounds = isNonRotated
        ? ElementBounds.calculateBounds(
            {
              ...element,
              angle: 0 as Radians,
            },
            elementsMap,
          )
        : ElementBounds.calculateBounds(element, elementsMap);
    }

    const nextShapeRef = isLinear
      ? ShapeCache.get(element, null)?.[0] ?? null
      : null;

    if (cached) {
      cached.bounds = bounds;
      cached.localX1 = localX1;
      cached.localY1 = localY1;
      cached.localX2 = localX2;
      cached.localY2 = localY2;
      cached.hasLocalBounds = hasLocalBounds;
      cached.type = element.type;
      cached.version = element.version;
      cached.versionNonce = element.versionNonce;
      cached.x = element.x;
      cached.y = element.y;
      cached.width = element.width;
      cached.height = element.height;
      cached.angle = element.angle;
      cached.roundnessType = roundnessType;
      cached.roundnessValue = roundnessValue;
      cached.points = points;
      cached.pointsLength = pointsLength;
      cached.elbowed = elbowed;
      cached.roughness = element.roughness;
      cached.seed = element.seed;
      cached.strokeWidth = element.strokeWidth;
      cached.strokeStyle = element.strokeStyle;
      cached.backgroundColor = element.backgroundColor;
      cached.fillStyle = element.fillStyle;
      cached.polygon = polygon;
      cached.shapeRef = nextShapeRef;
      cached.boundTextId = boundTextElement ? boundTextElement.id : null;
      cached.boundTextVersion = boundTextElement
        ? boundTextElement.version
        : null;
      cached.boundTextVersionNonce = boundTextElement
        ? boundTextElement.versionNonce
        : null;
      cached.boundTextWidth = boundTextElement ? boundTextElement.width : 0;
      cached.boundTextHeight = boundTextElement ? boundTextElement.height : 0;
      cached.boundTextLabelPosition = boundTextElement?.labelPosition;
      cached.boundTextX = boundTextElement ? boundTextElement.x : 0;
      cached.boundTextY = boundTextElement ? boundTextElement.y : 0;
    } else {
      cache.set(element, {
        bounds,
        localX1,
        localY1,
        localX2,
        localY2,
        hasLocalBounds,
        type: element.type,
        version: element.version,
        versionNonce: element.versionNonce,
        x: element.x,
        y: element.y,
        width: element.width,
        height: element.height,
        angle: element.angle,
        roundnessType,
        roundnessValue,
        points,
        pointsLength,
        elbowed,
        roughness: element.roughness,
        seed: element.seed,
        strokeWidth: element.strokeWidth,
        strokeStyle: element.strokeStyle,
        backgroundColor: element.backgroundColor,
        fillStyle: element.fillStyle,
        polygon,
        shapeRef: nextShapeRef,
        boundTextId: boundTextElement ? boundTextElement.id : null,
        boundTextVersion: boundTextElement ? boundTextElement.version : null,
        boundTextVersionNonce: boundTextElement
          ? boundTextElement.versionNonce
          : null,
        boundTextWidth: boundTextElement ? boundTextElement.width : 0,
        boundTextHeight: boundTextElement ? boundTextElement.height : 0,
        boundTextLabelPosition: boundTextElement?.labelPosition,
        boundTextX: boundTextElement ? boundTextElement.x : 0,
        boundTextY: boundTextElement ? boundTextElement.y : 0,
      });
    }

    return bounds;
  }

  private static calculateLocalBounds(
    element: ExcalidrawElement,
    elementsMap: ElementsMap,
    effectiveAngle: Radians,
    boundTextElement: NonDeleted<ExcalidrawTextElementWithContainer> | null,
  ): Readonly<Bounds> {
    if (isFreeDrawElement(element)) {
      const localBounds = getFreeDrawElementLocalBounds(element);
      if (effectiveAngle === 0) {
        return localBounds;
      }

      const pts = element.points;
      const len = pts.length;
      if (len === 0) {
        return localBounds;
      }

      const localCx = (localBounds[0] + localBounds[2]) / 2;
      const localCy = (localBounds[1] + localBounds[3]) / 2;
      const cos = Math.cos(effectiveAngle);
      const sin = Math.sin(effectiveAngle);
      let rMinX = Infinity;
      let rMinY = Infinity;
      let rMaxX = -Infinity;
      let rMaxY = -Infinity;
      for (let i = 0; i < len; i++) {
        const pt = pts[i];
        const dx = pt[0] - localCx;
        const dy = pt[1] - localCy;
        const rx = dx * cos - dy * sin + localCx;
        const ry = dx * sin + dy * cos + localCy;
        rMinX = Math.min(rMinX, rx);
        rMinY = Math.min(rMinY, ry);
        rMaxX = Math.max(rMaxX, rx);
        rMaxY = Math.max(rMaxY, ry);
      }

      return [rMinX, rMinY, rMaxX, rMaxY];
    }

    if (isLinearElement(element)) {
      const shape = ShapeCache.generateElementShape(element, null);
      const curveBounds = getCurveDrawableBounds(shape[0]);
      const rawBounds =
        curveBounds !== null
          ? curveBounds
          : getBoundsFromPoints(element.points);

      let coords: Readonly<Bounds>;
      if (element.points.length < 2) {
        const [pointX, pointY] = element.points[0] ?? [0, 0];
        if (effectiveAngle === 0) {
          coords = [pointX, pointY, pointX, pointY];
        } else {
          const localCx = (rawBounds[0] + rawBounds[2]) / 2;
          const localCy = (rawBounds[1] + rawBounds[3]) / 2;
          const [rx, ry] = pointRotateRads(
            pointFrom(pointX, pointY),
            pointFrom(localCx, localCy),
            effectiveAngle,
          );
          coords = [rx, ry, rx, ry];
        }
      } else if (effectiveAngle === 0) {
        coords = rawBounds;
      } else {
        const ops =
          curveBounds !== null && shape[0] ? getCurvePathOps(shape[0]) : [];
        const localCenter = pointFrom<GlobalPoint>(
          (rawBounds[0] + rawBounds[2]) / 2,
          (rawBounds[1] + rawBounds[3]) / 2,
        );
        const transformLocalXY = (p: GlobalPoint) =>
          pointRotateRads<GlobalPoint>(p, localCenter, effectiveAngle);
        coords =
          ops.length > 0
            ? getMinMaxXYFromCurvePathOps(ops, transformLocalXY)
            : getBoundsFromPoints(
                element.points.map(([px, py]) =>
                  transformLocalXY(pointFrom<GlobalPoint>(px, py)),
                ),
              );
      }

      if (boundTextElement) {
        const localElement: ExcalidrawLinearElement = {
          ...element,
          x: 0,
          y: 0,
          angle: effectiveAngle,
        };
        const { x: boundTextX1, y: boundTextY1 } =
          LinearElementEditor.getBoundTextElementPosition(
            localElement,
            boundTextElement,
            elementsMap,
          );
        coords = [
          Math.min(coords[0], boundTextX1),
          Math.min(coords[1], boundTextY1),
          Math.max(coords[2], boundTextX1 + boundTextElement.width),
          Math.max(coords[3], boundTextY1 + boundTextElement.height),
        ];
      }

      return coords;
    }

    const w = element.width;
    const h = element.height;
    if (effectiveAngle === 0) {
      return w >= 0
        ? h >= 0
          ? [0, 0, w, h]
          : [0, h, w, 0]
        : h >= 0
        ? [w, 0, 0, h]
        : [w, h, 0, 0];
    }

    const halfW = w / 2;
    const halfH = h / 2;

    if (element.type === "diamond") {
      const absCos = Math.abs(Math.cos(effectiveAngle));
      const absSin = Math.abs(Math.sin(effectiveAngle));
      const extX = Math.max(Math.abs(halfW) * absCos, Math.abs(halfH) * absSin);
      const extY = Math.max(Math.abs(halfW) * absSin, Math.abs(halfH) * absCos);
      return [halfW - extX, halfH - extY, halfW + extX, halfH + extY];
    }

    if (element.type === "ellipse") {
      const cos = Math.cos(effectiveAngle);
      const sin = Math.sin(effectiveAngle);
      const ww = Math.hypot(halfW * cos, halfH * sin);
      const hh = Math.hypot(halfH * cos, halfW * sin);
      return [halfW - ww, halfH - hh, halfW + ww, halfH + hh];
    }

    const absCos = Math.abs(Math.cos(effectiveAngle));
    const absSin = Math.abs(Math.sin(effectiveAngle));
    const extX = Math.abs(halfW) * absCos + Math.abs(halfH) * absSin;
    const extY = Math.abs(halfW) * absSin + Math.abs(halfH) * absCos;
    return [halfW - extX, halfH - extY, halfW + extX, halfH + extY];
  }

  private static calculateBounds(
    element: ExcalidrawElement,
    elementsMap: ElementsMap,
  ): Bounds {
    let bounds: Bounds;

    const [x1, y1, x2, y2, cx, cy] = getElementAbsoluteCoords(
      element,
      elementsMap,
    );
    if (isFreeDrawElement(element)) {
      const [minX, minY, maxX, maxY] = getBoundsFromPoints(
        element.points.map(([x, y]) =>
          pointRotateRads(
            pointFrom(x, y),
            pointFrom(cx - element.x, cy - element.y),
            element.angle,
          ),
        ),
      );

      return [
        minX + element.x,
        minY + element.y,
        maxX + element.x,
        maxY + element.y,
      ];
    } else if (isLinearElement(element)) {
      bounds = getLinearElementRotatedBounds(element, cx, cy, elementsMap);
    } else if (element.type === "diamond") {
      const [x11, y11] = pointRotateRads(
        pointFrom(cx, y1),
        pointFrom(cx, cy),
        element.angle,
      );
      const [x12, y12] = pointRotateRads(
        pointFrom(cx, y2),
        pointFrom(cx, cy),
        element.angle,
      );
      const [x22, y22] = pointRotateRads(
        pointFrom(x1, cy),
        pointFrom(cx, cy),
        element.angle,
      );
      const [x21, y21] = pointRotateRads(
        pointFrom(x2, cy),
        pointFrom(cx, cy),
        element.angle,
      );
      const minX = Math.min(x11, x12, x22, x21);
      const minY = Math.min(y11, y12, y22, y21);
      const maxX = Math.max(x11, x12, x22, x21);
      const maxY = Math.max(y11, y12, y22, y21);
      bounds = [minX, minY, maxX, maxY];
    } else if (element.type === "ellipse") {
      const w = (x2 - x1) / 2;
      const h = (y2 - y1) / 2;
      const cos = Math.cos(element.angle);
      const sin = Math.sin(element.angle);
      const ww = Math.hypot(w * cos, h * sin);
      const hh = Math.hypot(h * cos, w * sin);
      bounds = [cx - ww, cy - hh, cx + ww, cy + hh];
    } else if (
      element.angle === 0 &&
      Number.isFinite(x1) &&
      Number.isFinite(y1) &&
      Number.isFinite(x2) &&
      Number.isFinite(y2)
    ) {
      bounds =
        x1 <= x2
          ? y1 <= y2
            ? [x1, y1, x2, y2]
            : [x1, y2, x2, y1]
          : y1 <= y2
          ? [x2, y1, x1, y2]
          : [x2, y2, x1, y1];
    } else {
      const [x11, y11] = pointRotateRads(
        pointFrom(x1, y1),
        pointFrom(cx, cy),
        element.angle,
      );
      const [x12, y12] = pointRotateRads(
        pointFrom(x1, y2),
        pointFrom(cx, cy),
        element.angle,
      );
      const [x22, y22] = pointRotateRads(
        pointFrom(x2, y2),
        pointFrom(cx, cy),
        element.angle,
      );
      const [x21, y21] = pointRotateRads(
        pointFrom(x2, y1),
        pointFrom(cx, cy),
        element.angle,
      );
      const minX = Math.min(x11, x12, x22, x21);
      const minY = Math.min(y11, y12, y22, y21);
      const maxX = Math.max(x11, x12, x22, x21);
      const maxY = Math.max(y11, y12, y22, y21);
      bounds = [minX, minY, maxX, maxY];
    }

    return bounds;
  }
}

// Scene -> Scene coords, but in x1,x2,y1,y2 format.
//
// If the element is created from right to left, the width is going to be negative
// This set of functions retrieves the absolute position of the 4 points.
export const getElementAbsoluteCoords = (
  element: ExcalidrawElement,
  elementsMap: ElementsMap,
  includeBoundText: boolean = false,
): [number, number, number, number, number, number] => {
  if (isFreeDrawElement(element)) {
    return getFreeDrawElementAbsoluteCoords(element);
  } else if (isLinearElement(element)) {
    return LinearElementEditor.getElementAbsoluteCoords(
      element,
      elementsMap,
      includeBoundText,
    );
  } else if (isTextElement(element)) {
    const container = elementsMap
      ? getContainerElement(element, elementsMap)
      : null;
    if (isArrowElement(container)) {
      const { x, y } = LinearElementEditor.getBoundTextElementPosition(
        container,
        element as ExcalidrawTextElementWithContainer,
        elementsMap,
      );
      return [
        x,
        y,
        x + element.width,
        y + element.height,
        x + element.width / 2,
        y + element.height / 2,
      ];
    }
  }
  return [
    element.x,
    element.y,
    element.x + element.width,
    element.y + element.height,
    element.x + element.width / 2,
    element.y + element.height / 2,
  ];
};

type ElementLineSegmentsCacheEntry = {
  type: ExcalidrawElement["type"];
  x: number;
  y: number;
  width: number;
  height: number;
  angle: Radians;
  roundnessType: number | null;
  roundnessValue: number | null;
  version: number;
  versionNonce: number;
  segments: readonly LineSegment<GlobalPoint>[];
};

const elementLineSegmentsCache = new WeakMap<
  ExcalidrawElement,
  ElementLineSegmentsCacheEntry
>();

const computeSelfContainedLineSegments = (
  element: ExcalidrawElement,
): readonly LineSegment<GlobalPoint>[] | null => {
  const isRectanguloid = _isRectanguloidElement(element);
  const isDiamond = !isRectanguloid && element.type === "diamond";
  const isEllipse = !isRectanguloid && !isDiamond && element.type === "ellipse";

  if (!isRectanguloid && !isDiamond && !isEllipse) {
    return null;
  }

  const roundnessType = element.roundness?.type ?? null;
  const roundnessValue = element.roundness?.value ?? null;
  const cached = elementLineSegmentsCache.get(element);
  if (
    cached &&
    cached.type === element.type &&
    cached.x === element.x &&
    cached.y === element.y &&
    cached.width === element.width &&
    cached.height === element.height &&
    cached.angle === element.angle &&
    cached.roundnessType === roundnessType &&
    cached.roundnessValue === roundnessValue &&
    cached.version === element.version &&
    cached.versionNonce === element.versionNonce
  ) {
    return cached.segments;
  }

  let segments: LineSegment<GlobalPoint>[];
  if (isEllipse) {
    segments = getSegmentsOnEllipse(element as ExcalidrawEllipseElement);
  } else {
    const [sides, corners] = isRectanguloid
      ? deconstructRectanguloidElement(element)
      : deconstructDiamondElement(element as ExcalidrawDiamondElement);
    const cx = element.x + element.width / 2;
    const cy = element.y + element.height / 2;
    const angle = element.angle;
    segments = [];
    appendRotatedSides(segments, sides, cx, cy, angle);
    for (let i = 0; i < corners.length; i++) {
      appendSegmentsOnCurve(segments, corners[i], cx, cy, angle);
    }
  }

  elementLineSegmentsCache.set(element, {
    type: element.type,
    x: element.x,
    y: element.y,
    width: element.width,
    height: element.height,
    angle: element.angle,
    roundnessType,
    roundnessValue,
    version: element.version,
    versionNonce: element.versionNonce,
    segments,
  });

  return segments;
};

/**
 * Readonly internal variant of `getElementLineSegments` that avoids defensive
 * array cloning for cached self-contained shapes. Callers MUST NOT mutate the
 * returned array.
 */
export const getElementLineSegmentsReadonly = (
  element: ExcalidrawElement,
  elementsMap: ElementsMap,
): readonly LineSegment<GlobalPoint>[] => {
  const cached = computeSelfContainedLineSegments(element);
  if (cached !== null) {
    return cached;
  }
  return getElementLineSegments(element, elementsMap);
};

/*
 * for a given element, `getElementLineSegments` returns line segments
 * that can be used for visual collision detection (useful for frames)
 * as opposed to bounding box collision detection
 */
/**
 * Given an element, return the line segments that make up the element.
 *
 * Uses helpers from /math
 */
export const getElementLineSegments = (
  element: ExcalidrawElement,
  elementsMap: ElementsMap,
): LineSegment<GlobalPoint>[] => {
  const cached = computeSelfContainedLineSegments(element);
  if (cached !== null) {
    return cached.slice();
  }

  const shape = getElementShape(element, elementsMap);
  const [x1, y1, x2, y2, cx, cy] = getElementAbsoluteCoords(
    element,
    elementsMap,
  );
  const center = pointFrom<GlobalPoint>(cx, cy);

  if (shape.type === "polycurve") {
    const curves = shape.data;
    const pointsOnCurves = curves.map((curve) =>
      pointsOnBezierCurves(curve, 10),
    );

    const segments: LineSegment<GlobalPoint>[] = [];

    if (
      (isLineElement(element) && !element.polygon) ||
      isArrowElement(element)
    ) {
      for (const points of pointsOnCurves) {
        let i = 0;

        while (i < points.length - 1) {
          segments.push(
            lineSegment(
              pointFrom(points[i][0], points[i][1]),
              pointFrom(points[i + 1][0], points[i + 1][1]),
            ),
          );
          i++;
        }
      }
    } else {
      const points = pointsOnCurves.flat();
      let i = 0;

      while (i < points.length - 1) {
        segments.push(
          lineSegment(
            pointFrom(points[i][0], points[i][1]),
            pointFrom(points[i + 1][0], points[i + 1][1]),
          ),
        );
        i++;
      }
    }

    return segments;
  } else if (shape.type === "polyline") {
    return shape.data as LineSegment<GlobalPoint>[];
  } else if (shape.type === "polygon") {
    if (isTextElement(element)) {
      const container = getContainerElement(element, elementsMap);
      if (container && isLinearElement(container)) {
        const segments: LineSegment<GlobalPoint>[] = [
          lineSegment(pointFrom(x1, y1), pointFrom(x2, y1)),
          lineSegment(pointFrom(x2, y1), pointFrom(x2, y2)),
          lineSegment(pointFrom(x2, y2), pointFrom(x1, y2)),
          lineSegment(pointFrom(x1, y2), pointFrom(x1, y1)),
        ];
        return segments;
      }
    }

    const points = shape.data as GlobalPoint[];
    const segments: LineSegment<GlobalPoint>[] = [];
    for (let i = 0; i < points.length - 1; i++) {
      segments.push(lineSegment(points[i], points[i + 1]));
    }
    return segments;
  }

  const [nw, ne, sw, se, , , w, e] = (
    [
      [x1, y1],
      [x2, y1],
      [x1, y2],
      [x2, y2],
      [cx, y1],
      [cx, y2],
      [x1, cy],
      [x2, cy],
    ] as GlobalPoint[]
  ).map((point) => pointRotateRads(point, center, element.angle));

  return [
    lineSegment(nw, ne),
    lineSegment(sw, se),
    lineSegment(nw, sw),
    lineSegment(ne, se),
    lineSegment(nw, e),
    lineSegment(sw, e),
    lineSegment(ne, w),
    lineSegment(se, w),
  ];
};

const _isRectanguloidElement = (
  element: ExcalidrawElement,
): element is ExcalidrawRectanguloidElement => {
  return (
    element != null &&
    (element.type === "rectangle" ||
      element.type === "stickynote" ||
      element.type === "image" ||
      element.type === "iframe" ||
      element.type === "embeddable" ||
      element.type === "frame" ||
      element.type === "magicframe" ||
      (element.type === "text" && !element.containerId))
  );
};

const appendRotatedSides = (
  target: LineSegment<GlobalPoint>[],
  sides: readonly LineSegment<GlobalPoint>[],
  cx: number,
  cy: number,
  angle: Radians,
) => {
  if (!angle) {
    for (let i = 0; i < sides.length; i++) {
      const side = sides[i];
      target.push(lineSegment(side[0], side[1]));
    }
    return;
  }
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  for (let i = 0; i < sides.length; i++) {
    const side = sides[i];
    const x0 = side[0][0];
    const y0 = side[0][1];
    const x1 = side[1][0];
    const y1 = side[1][1];
    target.push(
      lineSegment(
        pointFrom<GlobalPoint>(
          (x0 - cx) * cos - (y0 - cy) * sin + cx,
          (x0 - cx) * sin + (y0 - cy) * cos + cy,
        ),
        pointFrom<GlobalPoint>(
          (x1 - cx) * cos - (y1 - cy) * sin + cx,
          (x1 - cx) * sin + (y1 - cy) * cos + cy,
        ),
      ),
    );
  }
};

const appendSegmentsOnCurve = (
  target: LineSegment<GlobalPoint>[],
  curve: Curve<GlobalPoint>,
  cx: number,
  cy: number,
  angle: Radians,
) => {
  const points = pointsOnBezierCurves(curve, 10);
  const len = points.length;
  if (len < 2) {
    return;
  }
  if (!angle) {
    let prev = pointFrom<GlobalPoint>(points[0][0], points[0][1]);
    for (let i = 1; i < len; i++) {
      const next = pointFrom<GlobalPoint>(points[i][0], points[i][1]);
      target.push(lineSegment(prev, next));
      prev = next;
    }
    return;
  }
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const p0x = points[0][0];
  const p0y = points[0][1];
  let prev = pointFrom<GlobalPoint>(
    (p0x - cx) * cos - (p0y - cy) * sin + cx,
    (p0x - cx) * sin + (p0y - cy) * cos + cy,
  );
  for (let i = 1; i < len; i++) {
    const px = points[i][0];
    const py = points[i][1];
    const next = pointFrom<GlobalPoint>(
      (px - cx) * cos - (py - cy) * sin + cx,
      (px - cx) * sin + (py - cy) * cos + cy,
    );
    target.push(lineSegment(prev, next));
    prev = next;
  }
};

const getSegmentsOnEllipse = (
  ellipse: ExcalidrawEllipseElement,
): LineSegment<GlobalPoint>[] => {
  const cx = ellipse.x + ellipse.width / 2;
  const cy = ellipse.y + ellipse.height / 2;

  const a = ellipse.width / 2;
  const b = ellipse.height / 2;
  const angle = ellipse.angle;

  const n = 90;
  const deltaT = (Math.PI * 2) / n;
  const points = new Array<GlobalPoint>(n);

  if (!angle) {
    for (let i = 0; i < n; i++) {
      const t = i * deltaT;
      points[i] = pointFrom<GlobalPoint>(
        cx + a * Math.cos(t),
        cy + b * Math.sin(t),
      );
    }
  } else {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    for (let i = 0; i < n; i++) {
      const t = i * deltaT;
      const x = cx + a * Math.cos(t);
      const y = cy + b * Math.sin(t);
      points[i] = pointFrom<GlobalPoint>(
        (x - cx) * cos - (y - cy) * sin + cx,
        (x - cx) * sin + (y - cy) * cos + cy,
      );
    }
  }

  const segments = new Array<LineSegment<GlobalPoint>>(n);
  for (let i = 0; i < n - 1; i++) {
    segments[i] = lineSegment(points[i], points[i + 1]);
  }
  segments[n - 1] = lineSegment(points[n - 1], points[0]);
  return segments;
};

/**
 * Scene -> Scene coords, but in x1,x2,y1,y2 format.
 *
 * Rectangle here means any rectangular frame, not an excalidraw element.
 */
export const getRectangleBoxAbsoluteCoords = (boxSceneCoords: RectangleBox) => {
  return [
    boxSceneCoords.x,
    boxSceneCoords.y,
    boxSceneCoords.x + boxSceneCoords.width,
    boxSceneCoords.y + boxSceneCoords.height,
    boxSceneCoords.x + boxSceneCoords.width / 2,
    boxSceneCoords.y + boxSceneCoords.height / 2,
  ];
};

export const getDiamondPoints = (element: ExcalidrawElement) => {
  // Here we add +1 to avoid these numbers to be 0
  // otherwise rough.js will throw an error complaining about it
  const topX = Math.floor(element.width / 2) + 1;
  const topY = 0;
  const rightX = element.width;
  const rightY = Math.floor(element.height / 2) + 1;
  const bottomX = topX;
  const bottomY = element.height;
  const leftX = 0;
  const leftY = rightY;

  return [topX, topY, rightX, rightY, bottomX, bottomY, leftX, leftY];
};

// reference: https://eliot-jones.com/2019/12/cubic-bezier-curve-bounding-boxes
const getBezierValueForT = (
  t: number,
  p0: number,
  p1: number,
  p2: number,
  p3: number,
) => {
  const oneMinusT = 1 - t;
  return (
    Math.pow(oneMinusT, 3) * p0 +
    3 * Math.pow(oneMinusT, 2) * t * p1 +
    3 * oneMinusT * Math.pow(t, 2) * p2 +
    Math.pow(t, 3) * p3
  );
};

const solveQuadratic = (
  p0: number,
  p1: number,
  p2: number,
  p3: number,
): MaybeQuadraticSolution => {
  const i = p1 - p0;
  const j = p2 - p1;
  const k = p3 - p2;

  const a = 3 * i - 6 * j + 3 * k;
  const b = 6 * j - 6 * i;
  const c = 3 * i;

  const sqrtPart = b * b - 4 * a * c;
  const hasSolution = sqrtPart >= 0;

  if (!hasSolution) {
    return false;
  }

  let s1 = null;
  let s2 = null;

  let t1 = Infinity;
  let t2 = Infinity;

  if (a === 0) {
    t1 = t2 = -c / b;
  } else {
    t1 = (-b + Math.sqrt(sqrtPart)) / (2 * a);
    t2 = (-b - Math.sqrt(sqrtPart)) / (2 * a);
  }

  if (t1 >= 0 && t1 <= 1) {
    s1 = getBezierValueForT(t1, p0, p1, p2, p3);
  }

  if (t2 >= 0 && t2 <= 1) {
    s2 = getBezierValueForT(t2, p0, p1, p2, p3);
  }

  return [s1, s2];
};

export const getCubicBezierCurveBound = (
  p0: GlobalPoint,
  p1: GlobalPoint,
  p2: GlobalPoint,
  p3: GlobalPoint,
): Bounds => {
  const solX = solveQuadratic(p0[0], p1[0], p2[0], p3[0]);
  const solY = solveQuadratic(p0[1], p1[1], p2[1], p3[1]);

  let minX = Math.min(p0[0], p3[0]);
  let maxX = Math.max(p0[0], p3[0]);

  if (solX) {
    if (solX[0] !== null) {
      minX = Math.min(minX, solX[0]);
      maxX = Math.max(maxX, solX[0]);
    }
    if (solX[1] !== null) {
      minX = Math.min(minX, solX[1]);
      maxX = Math.max(maxX, solX[1]);
    }
  }

  let minY = Math.min(p0[1], p3[1]);
  let maxY = Math.max(p0[1], p3[1]);
  if (solY) {
    if (solY[0] !== null) {
      minY = Math.min(minY, solY[0]);
      maxY = Math.max(maxY, solY[0]);
    }
    if (solY[1] !== null) {
      minY = Math.min(minY, solY[1]);
      maxY = Math.max(maxY, solY[1]);
    }
  }
  return [minX, minY, maxX, maxY];
};

const getQuadraticBezierCurveBound = (
  p0: GlobalPoint,
  p1: GlobalPoint,
  p2: GlobalPoint,
): Bounds => {
  let minX = Math.min(p0[0], p2[0]);
  let maxX = Math.max(p0[0], p2[0]);
  const denomX = p0[0] - 2 * p1[0] + p2[0];
  if (denomX !== 0) {
    const t = (p0[0] - p1[0]) / denomX;
    if (t > 0 && t < 1) {
      const mt = 1 - t;
      const x = mt * mt * p0[0] + 2 * mt * t * p1[0] + t * t * p2[0];
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
    }
  }

  let minY = Math.min(p0[1], p2[1]);
  let maxY = Math.max(p0[1], p2[1]);
  const denomY = p0[1] - 2 * p1[1] + p2[1];
  if (denomY !== 0) {
    const t = (p0[1] - p1[1]) / denomY;
    if (t > 0 && t < 1) {
      const mt = 1 - t;
      const y = mt * mt * p0[1] + 2 * mt * t * p1[1] + t * t * p2[1];
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }

  return [minX, minY, maxX, maxY];
};

export const getMinMaxXYFromCurvePathOps = (
  ops: Op[],
  transformXY?: (p: GlobalPoint) => GlobalPoint,
): Bounds => {
  const len = ops.length;
  if (len === 0) {
    return [0, 0, 0, 0];
  }

  let currentP: GlobalPoint = pointFrom(0, 0);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < len; i++) {
    const { op, data } = ops[i];
    // There are only four operation types:
    // move, bcurveTo, lineTo, and qcurveTo
    if (op === "move") {
      // change starting point
      const p: GlobalPoint | undefined = pointFromArray(data);
      invariant(p != null, "Op data is not a point");
      currentP = p;
      // move operation does not draw anything
    } else if (op === "bcurveTo") {
      const _p1 = pointFrom<GlobalPoint>(data[0], data[1]);
      const _p2 = pointFrom<GlobalPoint>(data[2], data[3]);
      const _p3 = pointFrom<GlobalPoint>(data[4], data[5]);

      const p1 = transformXY ? transformXY(_p1) : _p1;
      const p2 = transformXY ? transformXY(_p2) : _p2;
      const p3 = transformXY ? transformXY(_p3) : _p3;

      const p0 = transformXY ? transformXY(currentP) : currentP;
      currentP = _p3;

      const bound = getCubicBezierCurveBound(p0, p1, p2, p3);
      minX = Math.min(minX, bound[0]);
      minY = Math.min(minY, bound[1]);
      maxX = Math.max(maxX, bound[2]);
      maxY = Math.max(maxY, bound[3]);
    } else if (op === "lineTo") {
      const _p1 = pointFrom<GlobalPoint>(data[0], data[1]);
      const p0 = transformXY ? transformXY(currentP) : currentP;
      const p1 = transformXY ? transformXY(_p1) : _p1;
      currentP = _p1;

      minX = Math.min(minX, p0[0], p1[0]);
      minY = Math.min(minY, p0[1], p1[1]);
      maxX = Math.max(maxX, p0[0], p1[0]);
      maxY = Math.max(maxY, p0[1], p1[1]);
    } else if (op === "qcurveTo") {
      const _p1 = pointFrom<GlobalPoint>(data[0], data[1]);
      const _p2 = pointFrom<GlobalPoint>(data[2], data[3]);

      const p0 = transformXY ? transformXY(currentP) : currentP;
      const p1 = transformXY ? transformXY(_p1) : _p1;
      const p2 = transformXY ? transformXY(_p2) : _p2;
      currentP = _p2;

      const bound = getQuadraticBezierCurveBound(p0, p1, p2);
      minX = Math.min(minX, bound[0]);
      minY = Math.min(minY, bound[1]);
      maxX = Math.max(maxX, bound[2]);
      maxY = Math.max(maxY, bound[3]);
    }
  }

  if (
    !Number.isFinite(minX) ||
    !Number.isFinite(minY) ||
    !Number.isFinite(maxX) ||
    !Number.isFinite(maxY)
  ) {
    let moveMinX = Infinity;
    let moveMinY = Infinity;
    let moveMaxX = -Infinity;
    let moveMaxY = -Infinity;
    for (let i = 0; i < len; i++) {
      const { op, data } = ops[i];
      if (op === "move") {
        const raw = pointFromArray<GlobalPoint>(data);
        if (raw) {
          const p = transformXY ? transformXY(raw) : raw;
          moveMinX = Math.min(moveMinX, p[0]);
          moveMinY = Math.min(moveMinY, p[1]);
          moveMaxX = Math.max(moveMaxX, p[0]);
          moveMaxY = Math.max(moveMaxY, p[1]);
        }
      }
    }
    if (Number.isFinite(moveMinX)) {
      return [moveMinX, moveMinY, moveMaxX, moveMaxY];
    }
    return [0, 0, 0, 0];
  }

  return [minX, minY, maxX, maxY];
};

export const getBoundsFromPoints = <P extends GlobalPoint | LocalPoint>(
  points: readonly P[],
  padding: number = 0,
): Bounds => {
  const len = points.length;
  if (len === 0) {
    return [0, 0, 0, 0];
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < len; i++) {
    const pt = points[i];
    const x = pt[0];
    const y = pt[1];
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }

  return [minX - padding, minY - padding, maxX + padding, maxY + padding];
};

const getFreeDrawElementAbsoluteCoords = (
  element: ExcalidrawFreeDrawElement,
): [number, number, number, number, number, number] => {
  const localBounds = getFreeDrawElementLocalBounds(element);
  const x1 = localBounds[0] + element.x;
  const y1 = localBounds[1] + element.y;
  const x2 = localBounds[2] + element.x;
  const y2 = localBounds[3] + element.y;
  return [x1, y1, x2, y2, (x1 + x2) / 2, (y1 + y2) / 2];
};

const CARDINALITY_MARKER_SIZE = 20;
const CROWFOOT_ARROWHEAD_SIZE = 15;

// layout of the parts of composite cardinality markers, in multiples of
// the part's size (negative offsets move a part toward the tip)
export const CARDINALITY_ONE_OR_MANY_BAR_OFFSET = -0.25;
export const CARDINALITY_INNER_BAR_OFFSET = -0.5;
export const CARDINALITY_ZERO_CIRCLE_OFFSET = 1.5;
export const CARDINALITY_ZERO_CIRCLE_SCALE = 0.8;

/** @returns number in pixels */
export const getArrowheadSize = (arrowhead: Arrowhead): number => {
  switch (arrowhead) {
    case "arrow":
      return 25;
    case "diamond":
    case "diamond_outline":
      return 12;
    case "cardinality_many":
    case "cardinality_one_or_many":
    case "cardinality_zero_or_many":
      return CROWFOOT_ARROWHEAD_SIZE;
    case "cardinality_one":
    case "cardinality_exactly_one":
    case "cardinality_zero_or_one":
      return CARDINALITY_MARKER_SIZE;
    default:
      return 15;
  }
};

const ARROW_ARROWHEAD_ANGLE = 20;
// scaled down `arrow` arrowheads open up to this angle so that they don't
// collapse into the line, reaching it at ARROW_ARROWHEAD_WIDEST_SIZE
const ARROW_ARROWHEAD_WIDEST_ANGLE = 30;
const ARROW_ARROWHEAD_WIDEST_SIZE = 10;

/** @returns number in degrees */
export const getArrowheadAngle = (
  arrowhead: Arrowhead,
  /** size the arrowhead is drawn at, if scaled down */
  size = getArrowheadSize(arrowhead),
): Degrees => {
  switch (arrowhead) {
    case "bar":
      return 90 as Degrees;
    case "arrow": {
      const fullSize = getArrowheadSize(arrowhead);
      const shrinkage = clamp(
        (fullSize - size) / (fullSize - ARROW_ARROWHEAD_WIDEST_SIZE),
        0,
        1,
      );
      return (ARROW_ARROWHEAD_ANGLE +
        (ARROW_ARROWHEAD_WIDEST_ANGLE - ARROW_ARROWHEAD_ANGLE) *
          shrinkage) as Degrees;
    }
    default:
      return 25 as Degrees;
  }
};

/**
 * The arrow's last segment at the arrowhead's end, and how much the arrow
 * turns into it from the previous segment (0 if it continues straight).
 *
 * @returns null if there's no previous segment
 */
const getArrowheadCorner = (
  element: ExcalidrawLinearElement,
  position: "start" | "end",
) => {
  const { points } = element;
  const [tip, corner, prev] =
    position === "end"
      ? [points.at(-1), points.at(-2), points.at(-3)]
      : [points[0], points[1], points[2]];

  if (!tip || !corner || !prev) {
    return null;
  }

  let length = pointDistance(tip, corner);
  let prevLength = pointDistance(corner, prev);

  if (length === 0 || prevLength === 0) {
    return null;
  }

  // elbow arrows round their corners off, the arrow effectively turns
  // halfway into the rounding
  if (isElbowArrow(element)) {
    const rounding =
      Math.min(ELBOW_ARROW_CORNER_RADIUS, length / 2, prevLength / 2) / 2;
    length -= rounding;
    prevLength -= rounding;
  }

  const turn = Math.acos(
    clamp(
      vectorDot(vectorFromPoint(tip, corner), vectorFromPoint(corner, prev)) /
        (length * prevLength),
      -1,
      1,
    ),
  );

  return { length, prevLength, turn };
};

type ArrowheadCorner = NonNullable<ReturnType<typeof getArrowheadCorner>>;

/**
 * Size up to which an arrowhead extending past the last segment's start
 * keeps its sides (at `sideAngle` to the last segment) `clearance` away
 * from the previous segment.
 */
const getSidesClearSize = (
  { length, turn }: ArrowheadCorner,
  sideAngle: Degrees,
  clearance: number,
) => {
  const angle = degreesToRadians(sideAngle);

  // the previous segment stays between the sides
  if (turn <= angle) {
    return Infinity;
  }

  // in the tip-corner-side-end triangle, the side end is
  // `length * sin(turn)` away from the previous segment at size 0,
  // and every unit of size takes it `sin(turn - angle)` closer
  return (length * Math.sin(turn) - clearance) / Math.sin(turn - angle);
};

const isCardinalityArrowhead = (
  arrowhead: Arrowhead,
): arrowhead is CardinalityArrowhead => arrowhead.startsWith("cardinality_");

/**
 * Scale (at most 1) at which all parts of a cardinality marker fit on the
 * last segment: the crow's foot reaches back at most to the corner, the
 * circle stays clear of it, and the bars' ends stay closer to the arrow than
 * to the previous segment.
 */
const getCardinalityMarkerScale = (
  marker: CardinalityArrowhead,
  { length, turn }: ArrowheadCorner,
  strokeWidth: number,
) => {
  // scales at which each part reaches back from the tip at most to the corner
  const bar = (offset: number) => {
    const angle = degreesToRadians(getArrowheadAngle("cardinality_one"));
    return (
      length /
      (getArrowheadSize("cardinality_one") *
        (offset +
          Math.cos(angle) +
          // the bar's ends stay closer to the arrow than to the previous
          // segment, which (other than when going straight) is at an angle
          Math.sin(angle) * Math.tan(turn / 2)))
    );
  };
  const crowsFoot = () => length / getArrowheadSize("cardinality_many");
  // see generateArrowheadOutlineCircle() for the diameter
  const circle = () =>
    (length -
      ((strokeWidth - 2) * CARDINALITY_ZERO_CIRCLE_SCALE) / 2 -
      strokeWidth) /
    (getArrowheadSize("circle_outline") *
      (CARDINALITY_ZERO_CIRCLE_OFFSET + CARDINALITY_ZERO_CIRCLE_SCALE / 2));

  switch (marker) {
    case "cardinality_one":
      return Math.min(1, bar(0));
    case "cardinality_many":
      return Math.min(1, crowsFoot());
    case "cardinality_one_or_many":
      return Math.min(1, crowsFoot(), bar(CARDINALITY_ONE_OR_MANY_BAR_OFFSET));
    case "cardinality_exactly_one":
      return Math.min(1, bar(CARDINALITY_INNER_BAR_OFFSET), bar(0));
    case "cardinality_zero_or_one":
      return Math.min(1, circle(), bar(CARDINALITY_INNER_BAR_OFFSET));
    case "cardinality_zero_or_many":
      return Math.min(1, crowsFoot(), circle());
  }
};

/**
 * Size an arrowhead may grow to when the last segment of an arrow is too
 * short to fit it, by using up the whole segment or extending past its start.
 *
 * @param arrowhead the arrowhead, or the part of a composite marker, to size
 * @returns 0 if the arrowhead shouldn't grow
 */
const getArrowheadSizeBeyondLastSegment = (
  element: ExcalidrawLinearElement,
  position: "start" | "end",
  arrowhead: Arrowhead,
): number => {
  const corner = getArrowheadCorner(element, position);

  if (!corner) {
    return 0;
  }

  const { length, prevLength, turn } = corner;
  // don't take up more than half of the last two segments
  const maxSize = (length + prevLength) / 2;
  // the end of curved arrows bends away from a longer arrowhead, and its
  // direction is too unreliable for a wider one
  const isCurved = !!element.roundness && !isElbowArrow(element);
  const marker =
    position === "start" ? element.startArrowhead : element.endArrowhead;

  // all parts of cardinality markers scale together, and the marker has to
  // stay on the last segment to be read along it
  if (marker && isCardinalityArrowhead(marker)) {
    return isCurved
      ? 0
      : getArrowheadSize(arrowhead) *
          getCardinalityMarkerScale(marker, corner, element.strokeWidth);
  }

  // circles have no direction, the previous segment can run into them
  if (arrowhead === "circle" || arrowhead === "circle_outline") {
    return maxSize;
  }

  if (isCurved) {
    return 0;
  }

  switch (arrowhead) {
    case "bar":
      // keep the bar's ends closer to the tip than to the previous segment,
      // which (other than when going straight) runs at an angle to the bar
      return Math.min(maxSize, length / Math.tan(turn / 2));
    case "diamond":
    case "diamond_outline":
      // the diamond can reach back to the corner (at twice its size), past
      // it the previous segment would cut through the diamond
      return length / 2;
    case "triangle":
    case "triangle_outline":
      // the triangle's base may sit on the previous segment
      return Math.min(
        maxSize,
        getSidesClearSize(corner, getArrowheadAngle(arrowhead), 0),
      );
    case "arrow": {
      // only grow as much as legibility needs, a full-size arrowhead past
      // a sharp turn looks like an outline triangle
      const legibleSize = getArrowheadSize(arrowhead) / 2;
      // keep the open sides' strokes off the previous segment's. Smaller
      // arrowheads are wider, so check the angles at both ends of the range.
      return Math.min(
        legibleSize,
        maxSize,
        getSidesClearSize(
          corner,
          getArrowheadAngle(arrowhead, legibleSize),
          element.strokeWidth,
        ),
        getSidesClearSize(
          corner,
          getArrowheadAngle(arrowhead, 0),
          element.strokeWidth,
        ),
      );
    }
    default:
      return 0;
  }
};

export const getArrowheadPoints = (
  element: ExcalidrawLinearElement,
  shape: Drawable[],
  position: "start" | "end",
  arrowhead: Arrowhead,
  offsetMultiplier = 0,
) => {
  if (arrowhead === null) {
    return null;
  }

  if (shape.length < 1 || element.points.length < 1) {
    return null;
  }

  const ops = getCurvePathOps(shape[0]);
  if (ops.length < 1) {
    return null;
  }

  // The index of the bCurve operation to examine.
  const index = position === "start" ? 1 : ops.length - 1;
  if (index < 1 || index >= ops.length) {
    return null;
  }

  const data = ops[index].data;

  invariant(data.length === 6, "Op data length is not 6");

  const p3 = pointFrom(data[4], data[5]);
  const p2 = pointFrom(data[2], data[3]);
  const p1 = pointFrom(data[0], data[1]);

  // We need to find p0 of the bezier curve.
  // It is typically the last point of the previous
  // curve; it can also be the position of moveTo operation.
  const prevOp = ops[index - 1];
  let p0 = pointFrom(0, 0);
  if (prevOp.op === "move") {
    const p = pointFromArray(prevOp.data);
    invariant(p != null, "Op data is not a point");
    p0 = p;
  } else if (prevOp.op === "bcurveTo") {
    p0 = pointFrom(prevOp.data[4], prevOp.data[5]);
  }

  // B(t) = p0 * (1-t)^3 + 3p1 * t * (1-t)^2 + 3p2 * t^2 * (1-t) + p3 * t^3
  const equation = (t: number, idx: number) =>
    Math.pow(1 - t, 3) * p3[idx] +
    3 * t * Math.pow(1 - t, 2) * p2[idx] +
    3 * Math.pow(t, 2) * (1 - t) * p1[idx] +
    p0[idx] * Math.pow(t, 3);

  // Ee know the last point of the arrow (or the first, if start arrowhead).
  const [x2, y2] = position === "start" ? p0 : p3;

  // By using cubic bezier equation (B(t)) and the given parameters,
  // we calculate a point that is closer to the last point.
  // The value 0.3 is chosen arbitrarily and it works best for all
  // the tested cases.
  const [x1, y1] = [equation(0.3, 0), equation(0.3, 1)];

  // Find the normalized direction vector based on the
  // previously calculated points.
  const distance = Math.hypot(x2 - x1, y2 - y1);
  if (distance === 0 || !Number.isFinite(distance)) {
    return null;
  }
  const nx = (x2 - x1) / distance;
  const ny = (y2 - y1) / distance;

  const size = getArrowheadSize(arrowhead);

  let length = 0;

  {
    // Length for -> arrows is based on the length of the last section
    const [cx, cy] =
      position === "end"
        ? element.points[element.points.length - 1]
        : element.points[0];
    const [px, py] =
      element.points.length > 1
        ? position === "end"
          ? element.points[element.points.length - 2]
          : element.points[1]
        : [0, 0];

    length = Math.hypot(cx - px, cy - py);
  }

  // Scale down the arrowhead until we hit a certain size so that it doesn't look weird.
  // This value is selected by minimizing a minimum size with the last segment of the arrowhead
  const lengthMultiplier =
    arrowhead === "diamond" || arrowhead === "diamond_outline" ? 0.25 : 0.5;
  let minSize = Math.min(size, length * lengthMultiplier);
  if (minSize < size) {
    minSize = Math.min(
      size,
      Math.max(
        minSize,
        getArrowheadSizeBeyondLastSegment(element, position, arrowhead),
      ),
    );
  }
  const tx = x2 - nx * minSize * offsetMultiplier;
  const ty = y2 - ny * minSize * offsetMultiplier;
  const xs = tx - nx * minSize;
  const ys = ty - ny * minSize;

  if (arrowhead === "circle" || arrowhead === "circle_outline") {
    const diameter = Math.hypot(ys - ty, xs - tx) + element.strokeWidth - 2;
    return [tx, ty, diameter];
  }

  const angle = getArrowheadAngle(arrowhead, minSize);

  if (
    arrowhead === "cardinality_many" ||
    arrowhead === "cardinality_one_or_many"
  ) {
    // swap (xs, ys) with (x2, y2)
    const [x3, y3] = pointRotateRads(
      pointFrom(tx, ty),
      pointFrom(xs, ys),
      degreesToRadians(-angle as Degrees),
    );
    const [x4, y4] = pointRotateRads(
      pointFrom(tx, ty),
      pointFrom(xs, ys),
      degreesToRadians(angle),
    );
    return [xs, ys, x3, y3, x4, y4];
  }

  // Return points
  const [x3, y3] = pointRotateRads(
    pointFrom(xs, ys),
    pointFrom(tx, ty),
    ((-angle * Math.PI) / 180) as Radians,
  );
  const [x4, y4] = pointRotateRads(
    pointFrom(xs, ys),
    pointFrom(tx, ty),
    degreesToRadians(angle),
  );

  if (arrowhead === "diamond" || arrowhead === "diamond_outline") {
    // point opposite to the arrowhead point
    let ox;
    let oy;

    if (position === "start") {
      const [px, py] = element.points.length > 1 ? element.points[1] : [0, 0];

      [ox, oy] = pointRotateRads(
        pointFrom(tx + minSize * 2, ty),
        pointFrom(tx, ty),
        Math.atan2(py - ty, px - tx) as Radians,
      );
    } else {
      const [px, py] =
        element.points.length > 1
          ? element.points[element.points.length - 2]
          : [0, 0];

      [ox, oy] = pointRotateRads(
        pointFrom(tx - minSize * 2, ty),
        pointFrom(tx, ty),
        Math.atan2(ty - py, tx - px) as Radians,
      );
    }

    return [tx, ty, x3, y3, ox, oy, x4, y4];
  }

  return [tx, ty, x3, y3, x4, y4];
};

// TODO reuse shape.ts
const generateLinearElementShape = (
  element: ExcalidrawLinearElement,
): Drawable | null => {
  const generator = rough.generator();
  if (isElbowArrow(element)) {
    if (
      !element.points.length ||
      !element.points.every(
        (point) => Math.abs(point[0]) <= 1e6 && Math.abs(point[1]) <= 1e6,
      )
    ) {
      return null;
    }
    return generator.path(
      generateElbowArrowShape(element.points, ELBOW_ARROW_CORNER_RADIUS),
      generateRoughOptions(element, true),
    );
  }

  const options = generateRoughOptions(element);

  const method = (() => {
    if (element.roundness) {
      return "curve";
    }
    if (options.fill) {
      return "polygon";
    }
    return "linearPath";
  })();

  return generator[method](
    element.points as Mutable<LocalPoint>[] as RoughPoint[],
    options,
  );
};

const getLinearElementRotatedBounds = (
  element: ExcalidrawLinearElement,
  cx: number,
  cy: number,
  elementsMap: ElementsMap,
): Bounds => {
  const boundTextElement = getBoundTextElement(element, elementsMap);

  let coords: Bounds;
  if (element.points.length < 2) {
    const [pointX, pointY] = element.points[0] ?? [0, 0];
    const [x, y] = pointRotateRads(
      pointFrom(element.x + pointX, element.y + pointY),
      pointFrom(cx, cy),
      element.angle,
    );

    coords = [x, y, x, y];
  } else {
    // first element is always the curve
    const cachedShape = ShapeCache.get(element, null)?.[0];
    const shape = cachedShape ?? generateLinearElementShape(element);
    const ops = shape ? getCurvePathOps(shape) : [];
    const transformXY = ([x, y]: GlobalPoint) =>
      pointRotateRads<GlobalPoint>(
        pointFrom(element.x + x, element.y + y),
        pointFrom(cx, cy),
        element.angle,
      );
    const res =
      ops.length > 0
        ? getMinMaxXYFromCurvePathOps(ops, transformXY)
        : getBoundsFromPoints(
            element.points.map(([x, y]) =>
              transformXY(pointFrom<GlobalPoint>(x, y)),
            ),
          );
    coords = [res[0], res[1], res[2], res[3]];
  }

  if (boundTextElement) {
    const { x: boundTextX1, y: boundTextY1 } =
      LinearElementEditor.getBoundTextElementPosition(
        element,
        boundTextElement,
        elementsMap,
      );
    coords = [
      Math.min(coords[0], boundTextX1),
      Math.min(coords[1], boundTextY1),
      Math.max(coords[2], boundTextX1 + boundTextElement.width),
      Math.max(coords[3], boundTextY1 + boundTextElement.height),
    ];
  }

  return coords;
};

export const getElementBounds = (
  element: ExcalidrawElement,
  elementsMap: ElementsMap,
  nonRotated: boolean = false,
): Bounds => {
  return ElementBounds.getBounds(element, elementsMap, nonRotated);
};

const EMPTY_ELEMENTS_MAP_FOR_BOUNDS: ElementsMap = new Map();

export const getCommonBounds = (
  elements: ElementsMapOrArray,
  elementsMap?: ElementsMap,
): Bounds => {
  if (!sizeOf(elements)) {
    return [0, 0, 0, 0];
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  let _elementsMap: ElementsMap | null =
    elementsMap ?? (elements instanceof Map ? elements : null);
  let hasAnyArrow = false;
  let deferredBoundTexts: ExcalidrawElement[] | null = null;

  const foldElement = (element: ExcalidrawElement) => {
    const type = element.type;
    if (type === "arrow") {
      hasAnyArrow = true;
    }
    if (type === "text" && element.containerId != null) {
      if (_elementsMap === null) {
        if (deferredBoundTexts === null) {
          deferredBoundTexts = [element];
        } else {
          deferredBoundTexts.push(element);
        }
        return;
      }
      const container = _elementsMap.get(element.containerId);
      if (container && container.type === "arrow") {
        const [x1, y1, x2, y2] = getElementBounds(element, _elementsMap);
        minX = Math.min(minX, x1);
        minY = Math.min(minY, y1);
        maxX = Math.max(maxX, x2);
        maxY = Math.max(maxY, y2);
        return;
      }
      // Non-arrow bound text derives its bounds strictly from its own geometry.
      if (element.angle === 0) {
        const x1 = element.x;
        const y1 = element.y;
        const x2 = x1 + element.width;
        const y2 = y1 + element.height;
        if (
          Number.isFinite(x1) &&
          Number.isFinite(y1) &&
          Number.isFinite(x2) &&
          Number.isFinite(y2)
        ) {
          const lx1 = x1 <= x2 ? x1 : x2;
          const ly1 = y1 <= y2 ? y1 : y2;
          const lx2 = x1 <= x2 ? x2 : x1;
          const ly2 = y1 <= y2 ? y2 : y1;
          minX = Math.min(minX, lx1);
          minY = Math.min(minY, ly1);
          maxX = Math.max(maxX, lx2);
          maxY = Math.max(maxY, ly2);
          return;
        }
      }
      const [x1, y1, x2, y2] = getElementBounds(element, _elementsMap);
      minX = Math.min(minX, x1);
      minY = Math.min(minY, y1);
      maxX = Math.max(maxX, x2);
      maxY = Math.max(maxY, y2);
      return;
    }

    if (
      element.angle === 0 &&
      type !== "line" &&
      type !== "arrow" &&
      type !== "freedraw"
    ) {
      const x1 = element.x;
      const y1 = element.y;
      const x2 = x1 + element.width;
      const y2 = y1 + element.height;
      if (
        Number.isFinite(x1) &&
        Number.isFinite(y1) &&
        Number.isFinite(x2) &&
        Number.isFinite(y2)
      ) {
        const lx1 = x1 <= x2 ? x1 : x2;
        const ly1 = y1 <= y2 ? y1 : y2;
        const lx2 = x1 <= x2 ? x2 : x1;
        const ly2 = y1 <= y2 ? y2 : y1;
        minX = Math.min(minX, lx1);
        minY = Math.min(minY, ly1);
        maxX = Math.max(maxX, lx2);
        maxY = Math.max(maxY, ly2);
        return;
      }
    }

    if (_elementsMap === null) {
      _elementsMap = arrayToMap(elements);
    }
    const [x1, y1, x2, y2] = getElementBounds(element, _elementsMap);
    minX = Math.min(minX, x1);
    minY = Math.min(minY, y1);
    maxX = Math.max(maxX, x2);
    maxY = Math.max(maxY, y2);
  };

  if (Array.isArray(elements)) {
    for (let i = 0, len = elements.length; i < len; i++) {
      foldElement(elements[i]);
    }
  } else {
    for (const element of elements.values()) {
      foldElement(element);
    }
  }

  const deferred = deferredBoundTexts as ExcalidrawElement[] | null;
  if (deferred !== null) {
    if (hasAnyArrow && _elementsMap === null) {
      _elementsMap = arrayToMap(elements);
    }
    const resolvedMap = _elementsMap ?? EMPTY_ELEMENTS_MAP_FOR_BOUNDS;
    for (let i = 0; i < deferred.length; i++) {
      const bt = deferred[i];
      if (!hasAnyArrow && bt.angle === 0) {
        const x1 = bt.x;
        const y1 = bt.y;
        const x2 = x1 + bt.width;
        const y2 = y1 + bt.height;
        if (
          Number.isFinite(x1) &&
          Number.isFinite(y1) &&
          Number.isFinite(x2) &&
          Number.isFinite(y2)
        ) {
          const lx1 = x1 <= x2 ? x1 : x2;
          const ly1 = y1 <= y2 ? y1 : y2;
          const lx2 = x1 <= x2 ? x2 : x1;
          const ly2 = y1 <= y2 ? y2 : y1;
          minX = Math.min(minX, lx1);
          minY = Math.min(minY, ly1);
          maxX = Math.max(maxX, lx2);
          maxY = Math.max(maxY, ly2);
          continue;
        }
      }
      const [x1, y1, x2, y2] = getElementBounds(bt, resolvedMap);
      minX = Math.min(minX, x1);
      minY = Math.min(minY, y1);
      maxX = Math.max(maxX, x2);
      maxY = Math.max(maxY, y2);
    }
  }

  return [minX, minY, maxX, maxY];
};

export const getDraggedElementsBounds = (
  elements: readonly NonDeletedExcalidrawElement[],
  dragOffset: { x: number; y: number },
) => {
  const [minX, minY, maxX, maxY] = getCommonBounds(elements);
  return [
    minX + dragOffset.x,
    minY + dragOffset.y,
    maxX + dragOffset.x,
    maxY + dragOffset.y,
  ];
};

export const getResizedElementAbsoluteCoords = (
  element: ExcalidrawElement,
  nextWidth: number,
  nextHeight: number,
  normalizePoints: boolean,
): Bounds => {
  if (!(isLinearElement(element) || isFreeDrawElement(element))) {
    return [
      element.x,
      element.y,
      element.x + nextWidth,
      element.y + nextHeight,
    ];
  }

  const points = rescalePoints(
    0,
    nextWidth,
    rescalePoints(1, nextHeight, element.points, normalizePoints),
    normalizePoints,
  );

  let bounds: Bounds;

  if (isFreeDrawElement(element)) {
    // Free Draw
    bounds = getBoundsFromPoints(points);
  } else {
    // Line
    const gen = rough.generator();
    const curve = !element.roundness
      ? gen.linearPath(
          points as [number, number][],
          generateRoughOptions(element),
        )
      : gen.curve(points as [number, number][], generateRoughOptions(element));

    const ops = getCurvePathOps(curve);
    bounds = getMinMaxXYFromCurvePathOps(ops);
  }

  const [minX, minY, maxX, maxY] = bounds;
  return [
    minX + element.x,
    minY + element.y,
    maxX + element.x,
    maxY + element.y,
  ];
};

export const getElementPointsCoords = (
  element: ExcalidrawLinearElement,
  points: readonly (readonly [number, number])[],
): Bounds => {
  // This might be computationally heavey
  const gen = rough.generator();
  const curve =
    element.roundness == null
      ? gen.linearPath(
          points as [number, number][],
          generateRoughOptions(element),
        )
      : gen.curve(points as [number, number][], generateRoughOptions(element));
  const ops = getCurvePathOps(curve);
  const [minX, minY, maxX, maxY] = getMinMaxXYFromCurvePathOps(ops);
  return [
    minX + element.x,
    minY + element.y,
    maxX + element.x,
    maxY + element.y,
  ];
};

export interface BoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  midX: number;
  midY: number;
  width: number;
  height: number;
}

export const getCommonBoundingBox = (
  elements:
    | readonly ExcalidrawElement[]
    | readonly NonDeleted<ExcalidrawElement>[],
): BoundingBox => {
  const [minX, minY, maxX, maxY] = getCommonBounds(elements);
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
    midX: (minX + maxX) / 2,
    midY: (minY + maxY) / 2,
  };
};

/**
 * returns scene coords of user's editor viewport (visible canvas area) bounds
 */
export const getVisibleSceneBounds = ({
  scrollX,
  scrollY,
  width,
  height,
  zoom,
}: AppState): SceneBounds => {
  return [
    -scrollX,
    -scrollY,
    -scrollX + width / zoom.value,
    -scrollY + height / zoom.value,
  ];
};

export const getCenterForBounds = (bounds: Bounds): GlobalPoint =>
  pointFrom(
    bounds[0] + (bounds[2] - bounds[0]) / 2,
    bounds[1] + (bounds[3] - bounds[1]) / 2,
  );

/**
 * Get the axis-aligned bounding box for a given element
 */
export const aabbForElement = (
  element: Readonly<ExcalidrawElement>,
  elementsMap: ElementsMap,
  offset?: [number, number, number, number],
) => {
  const bbox = {
    minX: element.x,
    minY: element.y,
    maxX: element.x + element.width,
    maxY: element.y + element.height,
    midX: element.x + element.width / 2,
    midY: element.y + element.height / 2,
  };

  const center = elementCenterPoint(element, elementsMap);
  const [topLeftX, topLeftY] = pointRotateRads(
    pointFrom(bbox.minX, bbox.minY),
    center,
    element.angle,
  );
  const [topRightX, topRightY] = pointRotateRads(
    pointFrom(bbox.maxX, bbox.minY),
    center,
    element.angle,
  );
  const [bottomRightX, bottomRightY] = pointRotateRads(
    pointFrom(bbox.maxX, bbox.maxY),
    center,
    element.angle,
  );
  const [bottomLeftX, bottomLeftY] = pointRotateRads(
    pointFrom(bbox.minX, bbox.maxY),
    center,
    element.angle,
  );

  const bounds = [
    Math.min(topLeftX, topRightX, bottomRightX, bottomLeftX),
    Math.min(topLeftY, topRightY, bottomRightY, bottomLeftY),
    Math.max(topLeftX, topRightX, bottomRightX, bottomLeftX),
    Math.max(topLeftY, topRightY, bottomRightY, bottomLeftY),
  ] as Bounds;

  if (offset) {
    const [topOffset, rightOffset, downOffset, leftOffset] = offset;
    return [
      bounds[0] - leftOffset,
      bounds[1] - topOffset,
      bounds[2] + rightOffset,
      bounds[3] + downOffset,
    ] as Bounds;
  }

  return bounds;
};

export const pointInsideBounds = <P extends GlobalPoint | LocalPoint>(
  p: P,
  bounds: Bounds,
): boolean =>
  p[0] > bounds[0] && p[0] < bounds[2] && p[1] > bounds[1] && p[1] < bounds[3];

// TODO make pointInsideBounds inclusive and remove this function once we
// test nothing is breaking
export const pointInsideBoundsInclusive = <P extends GlobalPoint | LocalPoint>(
  p: P,
  bounds: Bounds,
): boolean =>
  p[0] >= bounds[0] &&
  p[0] <= bounds[2] &&
  p[1] >= bounds[1] &&
  p[1] <= bounds[3];

export const doBoundsIntersect = (
  bounds1: Bounds | null,
  bounds2: Bounds | null,
): boolean => {
  if (bounds1 == null || bounds2 == null) {
    return false;
  }

  return (
    bounds1[0] < bounds2[2] &&
    bounds1[2] > bounds2[0] &&
    bounds1[1] < bounds2[3] &&
    bounds1[3] > bounds2[1]
  );
};

export const boundsContainBounds = (
  outerBounds: Bounds,
  innerBounds: Bounds,
): boolean =>
  innerBounds[0] >= outerBounds[0] &&
  innerBounds[0] <= outerBounds[2] &&
  innerBounds[2] >= outerBounds[0] &&
  innerBounds[2] <= outerBounds[2] &&
  innerBounds[1] >= outerBounds[1] &&
  innerBounds[1] <= outerBounds[3] &&
  innerBounds[3] >= outerBounds[1] &&
  innerBounds[3] <= outerBounds[3];

/**
 * High level helper to get elements overlapping a bounding box.
 * It can be used to get elements overlapping a selection box, for example.
 *
 */
const getEffectiveSelectionGroupId = (
  element: ExcalidrawElement,
  editingGroupId: GroupId | null | undefined,
): GroupId | undefined => {
  const groupIds = element.groupIds;
  if (groupIds.length === 0) {
    return undefined;
  }
  if (editingGroupId) {
    const editingGroupIndex = groupIds.indexOf(editingGroupId);
    if (editingGroupIndex > -1) {
      return editingGroupIndex > 0
        ? groupIds[editingGroupIndex - 1]
        : undefined;
    }
  }
  return groupIds[groupIds.length - 1];
};

export const elementsOverlappingBBox = <T extends ExcalidrawElement>({
  elements,
  elementsMap,
  bounds,
  type,
  excludeElementsInFrames,
  shouldIgnoreElementFromSelection,
  includeStroke = true,
  editingGroupId = null,
  elementsByGroupId = null,
  getElementsByGroupId,
  getElementIndex,
}: {
  elements: readonly T[];
  elementsMap?: ElementsMap;
  bounds: Bounds | ExcalidrawElement;
  /**
   * - overlap: elements overlapping or inside bounds
   * - contain: elements inside bounds
   **/
  type: "contain" | "overlap";
  excludeElementsInFrames?: boolean;
  shouldIgnoreElementFromSelection?: (element: T) => boolean;
  /** whether elements extend by their stroke, as they render */
  includeStroke?: boolean;
  /** when editing a group, restrict selection and group containment to its members */
  editingGroupId?: GroupId | null;
  /**
   * Optional Scene group index (`scene.getNonDeletedElementsByGroupId()`),
   * supplied only when `elements` matches `scene.getNonDeletedElements()` and
   * `elementsMap` matches `scene.getNonDeletedElementsMap()`.
   */
  elementsByGroupId?: ReadonlyMap<GroupId, readonly ExcalidrawElement[]> | null;
  /**
   * Lazy supplier for `elementsByGroupId` so cold scenes avoid building a
   * full group index when `!editingGroupId` and no grouped elements match.
   */
  getElementsByGroupId?: () => ReadonlyMap<
    GroupId,
    readonly ExcalidrawElement[]
  > | null;
  /**
   * Optional monotonic scene index lookup (`scene.getElementIndex`) used to
   * preserve exact scene z-order when expanding `"overlap"` groups via
   * `elementsByGroupId`.
   */
  getElementIndex?: (id: ExcalidrawElement["id"]) => number;
}) => {
  if (!elementsMap) {
    elementsMap = arrayToMap(elements) as ElementsMap;
  }
  const hasUniqueElementsMap = elements.length === elementsMap.size;
  let resolvedElementsByGroupId:
    | ReadonlyMap<GroupId, readonly ExcalidrawElement[]>
    | null
    | undefined =
    elementsByGroupId !== null
      ? hasUniqueElementsMap
        ? elementsByGroupId
        : null
      : undefined;
  const getResolvedElementsByGroupId = () => {
    if (resolvedElementsByGroupId === undefined) {
      resolvedElementsByGroupId =
        hasUniqueElementsMap && getElementsByGroupId
          ? getElementsByGroupId()
          : null;
    }
    return resolvedElementsByGroupId;
  };
  const selectionBounds = isExcalidrawElement(bounds)
    ? getElementBounds(bounds, elementsMap)
    : bounds;
  const selectionX1 = selectionBounds[0];
  const selectionY1 = selectionBounds[1];
  const selectionX2 = selectionBounds[2];
  const selectionY2 = selectionBounds[3];
  let selectionEdges: LineSegment<GlobalPoint>[] | null = null;

  const framesInSelection = excludeElementsInFrames
    ? new Set<ExcalidrawElement["id"]>()
    : null;
  const elementsInSelection: Set<T> = new Set();

  let lastFrameId: ExcalidrawElement["id"] | null = null;
  let lastFrame: ExcalidrawFrameLikeElement | null = null;
  let lastFrameAABB: Bounds | null = null;

  const editingGroupIndex = editingGroupId
    ? getResolvedElementsByGroupId()
    : null;
  const usingEditingGroupBucket = editingGroupIndex !== null;
  const candidateElements: readonly T[] = usingEditingGroupBucket
    ? (editingGroupIndex.get(editingGroupId!) as readonly T[] | undefined) ?? []
    : elements;

  for (let i = 0, len = candidateElements.length; i < len; i++) {
    const element = candidateElements[i];
    if (
      usingEditingGroupBucket &&
      (element.isDeleted || elementsMap.get(element.id) !== element)
    ) {
      continue;
    }
    if (shouldIgnoreElementFromSelection?.(element)) {
      continue;
    }
    if (editingGroupId && !element.groupIds.includes(editingGroupId)) {
      continue;
    }

    const strokeWidth = includeStroke ? element.strokeWidth : 0;
    const halfStroke = strokeWidth / 2;
    const elType = element.type;
    let isSimpleBox =
      elType !== "line" && elType !== "arrow" && elType !== "freedraw";

    if (isSimpleBox && elType === "text" && element.containerId != null) {
      const container = elementsMap.get(element.containerId);
      if (container && container.type === "arrow") {
        isSimpleBox = false;
        // Arrow bounds already enclose its bound text label; fast-reject if
        // the parent arrow's cached AABB is strictly disjoint from the marquee.
        if (
          element.angle === 0 &&
          element.width >= 0 &&
          element.height >= 0 &&
          container.boundElements &&
          container.boundElements.length > 0
        ) {
          let isListedOnArrow = false;
          for (let b = 0; b < container.boundElements.length; b++) {
            const bound = container.boundElements[b];
            if (bound.type === "text") {
              isListedOnArrow = bound.id === element.id;
              break;
            }
          }
          if (isListedOnArrow) {
            const arrowBounds = getElementBounds(container, elementsMap);
            if (
              arrowBounds[2] + halfStroke < selectionX1 ||
              arrowBounds[0] - halfStroke > selectionX2 ||
              arrowBounds[3] + halfStroke < selectionY1 ||
              arrowBounds[1] - halfStroke > selectionY2
            ) {
              continue;
            }
          }
        }
      }
    }

    let elMinX: number;
    let elMinY: number;
    let elMaxX: number;
    let elMaxY: number;

    if (isSimpleBox) {
      const x = element.x;
      const y = element.y;
      const w = element.width;
      const h = element.height;
      if (element.angle === 0) {
        if (w >= 0 && h >= 0) {
          elMinX = x - halfStroke;
          elMaxX = x + w + halfStroke;
          if (elMaxX < selectionX1 || elMinX > selectionX2) {
            continue;
          }
          elMinY = y - halfStroke;
          elMaxY = y + h + halfStroke;
          if (elMaxY < selectionY1 || elMinY > selectionY2) {
            continue;
          }
        } else {
          const x1 = w >= 0 ? x : x + w;
          const x2 = w >= 0 ? x + w : x;
          const y1 = h >= 0 ? y : y + h;
          const y2 = h >= 0 ? y + h : y;
          elMinX = x1 - halfStroke;
          elMinY = y1 - halfStroke;
          elMaxX = x2 + halfStroke;
          elMaxY = y2 + halfStroke;
          if (
            elMaxX < selectionX1 ||
            elMinX > selectionX2 ||
            elMaxY < selectionY1 ||
            elMinY > selectionY2
          ) {
            continue;
          }
        }
        // NaN guard: fall through to exact getElementBounds when non-finite
        if (
          !(
            Number.isFinite(elMinX) &&
            Number.isFinite(elMinY) &&
            Number.isFinite(elMaxX) &&
            Number.isFinite(elMaxY)
          )
        ) {
          const rawBounds = getElementBounds(element, elementsMap);
          elMinX = rawBounds[0] - halfStroke;
          elMinY = rawBounds[1] - halfStroke;
          elMaxX = rawBounds[2] + halfStroke;
          elMaxY = rawBounds[3] + halfStroke;
        }
      } else {
        const cx = x + w / 2;
        const cy = y + h / 2;
        const maxHalf = (Math.abs(w) + Math.abs(h)) / 2 + halfStroke + 1e-6;
        if (
          cx + maxHalf < selectionX1 ||
          cx - maxHalf > selectionX2 ||
          cy + maxHalf < selectionY1 ||
          cy - maxHalf > selectionY2
        ) {
          continue;
        }
        const rawBounds = getElementBounds(element, elementsMap);
        elMinX = rawBounds[0] - halfStroke;
        elMinY = rawBounds[1] - halfStroke;
        elMaxX = rawBounds[2] + halfStroke;
        elMaxY = rawBounds[3] + halfStroke;
        if (
          elMaxX < selectionX1 ||
          elMinX > selectionX2 ||
          elMaxY < selectionY1 ||
          elMinY > selectionY2
        ) {
          continue;
        }
      }
    } else {
      const rawBounds = getElementBounds(element, elementsMap);
      elMinX = rawBounds[0] - halfStroke;
      elMinY = rawBounds[1] - halfStroke;
      elMaxX = rawBounds[2] + halfStroke;
      elMaxY = rawBounds[3] + halfStroke;
      // Fast scalar AABB reject: for arrows with bound labels, `getElementBounds`
      // already merges the label's AABB into `rawBounds`, and frame clipping can
      // only shrink bounds. NaN fails all < / > checks and falls through safely.
      if (
        elMaxX < selectionX1 ||
        elMinX > selectionX2 ||
        elMaxY < selectionY1 ||
        elMinY > selectionY2
      ) {
        continue;
      }
    }

    const mayHaveArrowLabel =
      elType === "arrow" &&
      Boolean(element.boundElements && element.boundElements.length > 0);

    let hasLabel = false;
    let labelMinX = 0;
    let labelMinY = 0;
    let labelMaxX = 0;
    let labelMaxY = 0;

    // Whether the element bounds should include the bound text element bounds
    const boundTextElement =
      mayHaveArrowLabel && getBoundTextElement(element, elementsMap);
    if (boundTextElement) {
      const { x, y } = LinearElementEditor.getBoundTextElementPosition(
        element,
        boundTextElement,
        elementsMap,
      );
      hasLabel = true;
      labelMinX = x;
      labelMinY = y;
      labelMaxX = x + boundTextElement.width;
      labelMaxY = y + boundTextElement.height;
    }

    // Clip element bounds by its containing frame (if any), since only the
    // visible (frame-clipped) portion of the element is relevant for selection.
    const frameId = element.frameId;
    if (frameId) {
      let associatedFrame: ExcalidrawFrameLikeElement | null;
      let frameAABB: Bounds | null;
      if (frameId === lastFrameId) {
        associatedFrame = lastFrame;
        frameAABB = lastFrameAABB;
      } else {
        associatedFrame = getContainingFrame(element, elementsMap);
        frameAABB = associatedFrame
          ? getElementBounds(associatedFrame, elementsMap)
          : null;
        lastFrameId = frameId;
        lastFrame = associatedFrame;
        lastFrameAABB = frameAABB;
      }
      if (
        associatedFrame &&
        frameAABB &&
        isFrameClippable(element, elementsMap) &&
        elementOverlapsWithFrame(element, associatedFrame, elementsMap)
      ) {
        elMinX = Math.max(elMinX, frameAABB[0]);
        elMinY = Math.max(elMinY, frameAABB[1]);
        elMaxX = Math.min(elMaxX, frameAABB[2]);
        elMaxY = Math.min(elMaxY, frameAABB[3]);

        if (hasLabel) {
          labelMinX = Math.max(labelMinX, frameAABB[0]);
          labelMinY = Math.max(labelMinY, frameAABB[1]);
          labelMaxX = Math.min(labelMaxX, frameAABB[2]);
          labelMaxY = Math.min(labelMaxY, frameAABB[3]);
        }
      }
    }

    const commonMinX = hasLabel ? Math.min(labelMinX, elMinX) : elMinX;
    const commonMinY = hasLabel ? Math.min(labelMinY, elMinY) : elMinY;
    const commonMaxX = hasLabel ? Math.max(labelMaxX, elMaxX) : elMaxX;
    const commonMaxY = hasLabel ? Math.max(labelMaxY, elMaxY) : elMaxY;

    // ============== Evaluation ==============

    // 1. If the selection box WRAPs the element's AABB, then add it to the
    //    selection and move on, regardless of the selection mode.
    //
    //    PERF: This trick only works with axis-aligned box selection and the
    //          current convex element shapes!
    if (
      commonMinX >= selectionX1 &&
      commonMinX <= selectionX2 &&
      commonMaxX >= selectionX1 &&
      commonMaxX <= selectionX2 &&
      commonMinY >= selectionY1 &&
      commonMinY <= selectionY2 &&
      commonMaxY >= selectionY1 &&
      commonMaxY <= selectionY2
    ) {
      if (framesInSelection && isFrameLikeElement(element)) {
        framesInSelection.add(element.id);
      }
      elementsInSelection.add(element);
      continue;
    }

    // 2. Handle the case where the label is overlapped by the selection box
    if (
      type === "overlap" &&
      hasLabel &&
      selectionX1 < labelMaxX &&
      selectionX2 > labelMinX &&
      selectionY1 < labelMaxY &&
      selectionY2 > labelMinY
    ) {
      elementsInSelection.add(element);
      continue;
    }

    // 3. Handle the case where the selection is not wrapping the element, but
    //    it does intersect the element's outline (non-AABB).
    if (
      type === "overlap" &&
      selectionX1 < elMaxX &&
      selectionX2 > elMinX &&
      selectionY1 < elMaxY &&
      selectionY2 > elMinY
    ) {
      let hasIntersection = false;

      // Preliminary check potential intersection imprecision
      if (isLinearElement(element) || isFreeDrawElement(element)) {
        const center = elementCenterPoint(element, elementsMap);
        const cx = center[0];
        const cy = center[1];
        const angle = element.angle;
        const cos = angle !== 0 ? Math.cos(angle) : 1;
        const sin = angle !== 0 ? Math.sin(angle) : 0;
        const pts = element.points;
        for (let p = 0; p < pts.length; p++) {
          const gx = element.x + pts[p][0];
          const gy = element.y + pts[p][1];
          const rx = angle !== 0 ? (gx - cx) * cos - (gy - cy) * sin + cx : gx;
          const ry = angle !== 0 ? (gx - cx) * sin + (gy - cy) * cos + cy : gy;
          if (
            rx > selectionX1 &&
            rx < selectionX2 &&
            ry > selectionY1 &&
            ry < selectionY2
          ) {
            hasIntersection = true;
            break;
          }
        }
      } else {
        const nonRotatedElementBounds = getElementBounds(
          element,
          elementsMap,
          true,
        );
        const b0 = nonRotatedElementBounds[0];
        const b1 = nonRotatedElementBounds[1];
        const b2 = nonRotatedElementBounds[2];
        const b3 = nonRotatedElementBounds[3];
        const midX = (b0 + b2) / 2;
        const midY = (b1 + b3) / 2;
        if (element.angle === 0) {
          hasIntersection =
            (midX > selectionX1 &&
              midX < selectionX2 &&
              b1 > selectionY1 &&
              b1 < selectionY2) ||
            (b2 > selectionX1 &&
              b2 < selectionX2 &&
              midY > selectionY1 &&
              midY < selectionY2) ||
            (midX > selectionX1 &&
              midX < selectionX2 &&
              b3 > selectionY1 &&
              b3 < selectionY2) ||
            (b0 > selectionX1 &&
              b0 < selectionX2 &&
              midY > selectionY1 &&
              midY < selectionY2);
        } else {
          const center = elementCenterPoint(element, elementsMap);
          const cx = center[0];
          const cy = center[1];
          const cos = Math.cos(element.angle);
          const sin = Math.sin(element.angle);
          const testMidpoint = (mx: number, my: number) => {
            const dx = mx - cx;
            const dy = my - cy;
            const rx = dx * cos - dy * sin + cx;
            const ry = dx * sin + dy * cos + cy;
            return (
              rx > selectionX1 &&
              rx < selectionX2 &&
              ry > selectionY1 &&
              ry < selectionY2
            );
          };
          hasIntersection =
            testMidpoint(midX, b1) ||
            testMidpoint(b2, midY) ||
            testMidpoint(midX, b3) ||
            testMidpoint(b0, midY);
        }
      }

      if (!hasIntersection) {
        if (!selectionEdges) {
          selectionEdges = [
            lineSegment<GlobalPoint>(
              pointFrom(selectionX1, selectionY1),
              pointFrom(selectionX2, selectionY1),
            ),
            lineSegment<GlobalPoint>(
              pointFrom(selectionX2, selectionY1),
              pointFrom(selectionX2, selectionY2),
            ),
            lineSegment<GlobalPoint>(
              pointFrom(selectionX2, selectionY2),
              pointFrom(selectionX1, selectionY2),
            ),
            lineSegment<GlobalPoint>(
              pointFrom(selectionX1, selectionY2),
              pointFrom(selectionX1, selectionY1),
            ),
          ];
        }
        hasIntersection = selectionEdges.some(
          (selectionEdge) =>
            intersectElementWithLineSegment(
              element,
              elementsMap,
              selectionEdge,
              strokeWidth / 2,
              true, // Stop at first hit for better performance
            ).length > 0,
        );
      }

      if (hasIntersection) {
        if (framesInSelection && isFrameLikeElement(element)) {
          framesInSelection.add(element.id);
        }

        elementsInSelection.add(element);
        continue;
      }
    }

    // 4. We don't need to handle when the selection is inside the element
    //    as it is separately handled in App.
  }

  if (elementsInSelection.size === 0) {
    return [];
  }

  if (framesInSelection && framesInSelection.size > 0) {
    elementsInSelection.forEach((element) => {
      if (element.frameId && framesInSelection.has(element.frameId)) {
        elementsInSelection.delete(element);
      }
    });
    if (elementsInSelection.size === 0) {
      return [];
    }
  }

  // Lazy group resolution: collect ONLY the effective group IDs touched by
  // currently matched elements instead of eagerly bucketing all N elements.
  let touchedGroupIds: Set<GroupId> | null = null;
  for (const element of elementsInSelection) {
    const groupId = getEffectiveSelectionGroupId(element, editingGroupId);
    if (groupId) {
      if (touchedGroupIds === null) {
        touchedGroupIds = new Set();
      }
      touchedGroupIds.add(groupId);
    }
  }

  if (touchedGroupIds === null) {
    // Elements were inserted into `elementsInSelection` in original `elements`
    // order and no group expansion occurred, so Set order is already exact.
    return Array.from(elementsInSelection);
  }

  if (type === "overlap") {
    const overlapGroupIndex = getElementIndex
      ? getResolvedElementsByGroupId()
      : null;
    if (overlapGroupIndex !== null && getElementIndex) {
      let addedCount = 0;
      const expanded = new Set<T>(elementsInSelection);
      let overflowed = false;
      const maxIndexedResult = Math.max(64, elements.length >>> 2);

      for (const gid of touchedGroupIds) {
        const bucket = overlapGroupIndex.get(gid);
        if (!bucket) {
          continue;
        }
        for (let i = 0; i < bucket.length; i++) {
          const el = bucket[i] as T;
          if (
            expanded.has(el) ||
            el.isDeleted ||
            elementsMap.get(el.id) !== el ||
            (framesInSelection &&
              el.frameId &&
              framesInSelection.has(el.frameId)) ||
            shouldIgnoreElementFromSelection?.(el) ||
            (editingGroupId && !el.groupIds.includes(editingGroupId))
          ) {
            continue;
          }
          const effGid = getEffectiveSelectionGroupId(el, editingGroupId);
          if (effGid && touchedGroupIds.has(effGid)) {
            expanded.add(el);
            addedCount++;
            if (expanded.size > maxIndexedResult) {
              overflowed = true;
              break;
            }
          }
        }
        if (overflowed) {
          break;
        }
      }

      if (!overflowed) {
        if (addedCount === 0) {
          return Array.from(elementsInSelection);
        }
        const result = Array.from(expanded);
        result.sort((a, b) => getElementIndex(a.id) - getElementIndex(b.id));
        return result;
      }
    }

    // Combine group expansion and original-order emission into a single pass.
    const result: T[] = [];
    for (let i = 0, len = elements.length; i < len; i++) {
      const element = elements[i];
      if (elementsInSelection.has(element)) {
        result.push(element);
      } else if (
        element.groupIds.length > 0 &&
        !(
          framesInSelection &&
          element.frameId &&
          framesInSelection.has(element.frameId)
        ) &&
        !shouldIgnoreElementFromSelection?.(element) &&
        (!editingGroupId || element.groupIds.includes(editingGroupId))
      ) {
        const groupId = getEffectiveSelectionGroupId(element, editingGroupId);
        if (groupId && touchedGroupIds.has(groupId)) {
          result.push(element);
        }
      }
    }
    return result;
  }

  // type === "contain": omit any group that has at least one selectable member
  // outside `elementsInSelection`.
  let incompleteGroupIds: Set<GroupId> | null = null;
  const containGroupIndex = getResolvedElementsByGroupId();
  if (containGroupIndex !== null) {
    for (const gid of touchedGroupIds) {
      const bucket = containGroupIndex.get(gid);
      if (!bucket) {
        continue;
      }
      for (let i = 0; i < bucket.length; i++) {
        const el = bucket[i] as T;
        if (
          el.isDeleted ||
          elementsMap.get(el.id) !== el ||
          elementsInSelection.has(el) ||
          (framesInSelection &&
            el.frameId &&
            framesInSelection.has(el.frameId)) ||
          shouldIgnoreElementFromSelection?.(el) ||
          (editingGroupId && !el.groupIds.includes(editingGroupId))
        ) {
          continue;
        }
        const effGid = getEffectiveSelectionGroupId(el, editingGroupId);
        if (effGid && touchedGroupIds.has(effGid)) {
          if (incompleteGroupIds === null) {
            incompleteGroupIds = new Set();
          }
          incompleteGroupIds.add(effGid);
          if (effGid === gid) {
            break;
          }
        }
      }
    }
  } else {
    for (let i = 0, len = elements.length; i < len; i++) {
      const element = elements[i];
      if (
        element.groupIds.length === 0 ||
        elementsInSelection.has(element) ||
        (framesInSelection &&
          element.frameId &&
          framesInSelection.has(element.frameId)) ||
        shouldIgnoreElementFromSelection?.(element) ||
        (editingGroupId && !element.groupIds.includes(editingGroupId))
      ) {
        continue;
      }
      const groupId = getEffectiveSelectionGroupId(element, editingGroupId);
      if (groupId && touchedGroupIds.has(groupId)) {
        if (incompleteGroupIds === null) {
          incompleteGroupIds = new Set();
        }
        incompleteGroupIds.add(groupId);
      }
    }
  }

  if (incompleteGroupIds === null) {
    return Array.from(elementsInSelection);
  }

  const result: T[] = [];
  for (const element of elementsInSelection) {
    const groupId = getEffectiveSelectionGroupId(element, editingGroupId);
    if (!groupId || !incompleteGroupIds.has(groupId)) {
      result.push(element);
    }
  }
  return result;
};

export const elementCenterPoint = (
  element: ExcalidrawElement,
  elementsMap: ElementsMap,
  xOffset: number = 0,
  yOffset: number = 0,
) => {
  if (isLinearElement(element) || isFreeDrawElement(element)) {
    const [x1, y1, x2, y2] = getElementAbsoluteCoords(element, elementsMap);
    const [x, y] = pointFrom<GlobalPoint>((x1 + x2) / 2, (y1 + y2) / 2);

    return pointFrom<GlobalPoint>(x + xOffset, y + yOffset);
  }

  const [x, y] = getCenterForBounds(getElementBounds(element, elementsMap));

  return pointFrom<GlobalPoint>(x + xOffset, y + yOffset);
};
