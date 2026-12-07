import { pointsOnBezierCurves, simplify } from "points-on-curve";
import { getStroke, getStrokePoints } from "perfect-freehand";
import { LaserPointer } from "@excalidraw/laser-pointer";

import {
  type GeometricShape,
  getClosedCurveShape,
  getCurveShape,
  getEllipseShape,
  getFreedrawShape,
  getPolygonShape,
} from "@excalidraw/utils/shape";

import {
  pointFrom,
  pointDistance,
  type LocalPoint,
  pointRotateRads,
  polygonFromPoints,
} from "@excalidraw/math";
import {
  ROUGHNESS,
  THEME,
  isTransparent,
  assertNever,
  COLOR_PALETTE,
  LINE_POLYGON_POINT_MERGE_DISTANCE,
  applyDarkModeFilter,
  DEFAULT_STROKE_STREAMLINE,
} from "@excalidraw/common";

import { RoughGenerator } from "roughjs/bin/generator";

import type { GlobalPoint, Polygon } from "@excalidraw/math";

import type { Mutable } from "@excalidraw/common/utility-types";

import type {
  AppState,
  EmbedsValidationStatus,
} from "@excalidraw/excalidraw/types";
import type {
  ElementShape,
  ElementShapes,
  SVGPathString,
} from "@excalidraw/excalidraw/scene/types";

import { deleteElementFromCanvasCache } from "./renderElement";

import {
  canBecomePolygon,
  isElbowArrow,
  isEmbeddableElement,
  isIframeElement,
  isIframeLikeElement,
  isLinearElement,
} from "./typeChecks";
import { getCornerRadius, isPathALoop } from "./utils";
import { headingForPointIsHorizontal } from "./heading";

import { canChangeRoundness } from "./comparisons";
import {
  CARDINALITY_INNER_BAR_OFFSET,
  CARDINALITY_ONE_OR_MANY_BAR_OFFSET,
  CARDINALITY_ZERO_CIRCLE_OFFSET,
  CARDINALITY_ZERO_CIRCLE_SCALE,
  elementCenterPoint,
  getArrowheadPoints,
  getDiamondPoints,
  getElementAbsoluteCoords,
} from "./bounds";
import { shouldTestInside } from "./collision";

import type {
  ExcalidrawElement,
  ExcalidrawSelectionElement,
  ExcalidrawLinearElement,
  ExcalidrawFreeDrawElement,
  ElementsMap,
  ExcalidrawLineElement,
  Arrowhead,
} from "./types";

import type { Drawable, Options } from "roughjs/bin/core";
import type { Point as RoughPoint } from "roughjs/bin/geometry";

const isOutlineArrowhead = (arrowhead: Arrowhead | null | undefined): boolean =>
  arrowhead === "circle_outline" ||
  arrowhead === "triangle_outline" ||
  arrowhead === "diamond_outline" ||
  arrowhead === "cardinality_zero_or_one" ||
  arrowhead === "cardinality_zero_or_many";

/**
 * Returns true iff the element's cached rough shape and bitmap depend on
 * `canvasBackgroundColor` (currently outline/cardinality-zero arrowheads that
 * mask the arrow shaft with the canvas background fill).
 */
export const doesElementShapeDependOnCanvasBackgroundColor = (
  element: ExcalidrawElement,
): boolean =>
  element.type === "arrow" &&
  (isOutlineArrowhead(element.startArrowhead) ||
    isOutlineArrowhead(element.endArrowhead));

export const SHAPE_CONTENT_CACHE_MAX_SIZE = 8192;

type ContentCacheableElement =
  | Extract<ExcalidrawElement, { type: "rectangle" | "diamond" | "ellipse" }>
  | ExcalidrawLinearElement
  | ExcalidrawFreeDrawElement;

type ContentShapeCacheEntry = {
  shape: ElementShape;
  theme: AppState["theme"];
  canvasBackgroundColor: AppState["viewBackgroundColor"] | null;
  type: ContentCacheableElement["type"];
  width: number;
  height: number;
  seed: number;
  roughness: number;
  strokeWidth: number;
  strokeStyle: ExcalidrawElement["strokeStyle"];
  strokeColor: ExcalidrawElement["strokeColor"];
  backgroundColor: ExcalidrawElement["backgroundColor"];
  fillStyle: ExcalidrawElement["fillStyle"];
  hasRoundness: boolean;
  roundnessType: NonNullable<ExcalidrawElement["roundness"]>["type"] | null;
  roundnessValue: number | undefined;
  points: Float64Array | null;
  elbowed: boolean;
  startArrowhead: Arrowhead | null | undefined;
  endArrowhead: Arrowhead | null | undefined;
  simulatePressure: boolean;
  pressures: readonly unknown[] | null;
  variability:
    | NonNullable<ExcalidrawFreeDrawElement["strokeOptions"]>["variability"]
    | undefined;
  streamline: number | undefined;
};

const isContentCacheableElement = (
  element: Exclude<ExcalidrawElement, ExcalidrawSelectionElement>,
): element is ContentCacheableElement => {
  if (typeof element.id !== "string" || element.id.length === 0) {
    return false;
  }
  switch (element.type) {
    case "rectangle":
    case "diamond":
    case "ellipse":
    case "line":
    case "arrow":
    case "freedraw":
      return true;
    default:
      return false;
  }
};

const snapshotPoints = (points: unknown): Float64Array | null => {
  if (!Array.isArray(points)) {
    return null;
  }
  const len = points.length;
  const out = new Float64Array(len * 2);
  for (let i = 0; i < len; i++) {
    const pt = points[i];
    if (
      !Array.isArray(pt) ||
      pt.length !== 2 ||
      typeof pt[0] !== "number" ||
      typeof pt[1] !== "number"
    ) {
      return null;
    }
    out[i * 2] = pt[0];
    out[i * 2 + 1] = pt[1];
  }
  return out;
};

const matchesPointsSnapshot = (
  points: unknown,
  snap: Float64Array,
): boolean => {
  if (!Array.isArray(points) || points.length * 2 !== snap.length) {
    return false;
  }
  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    if (
      !Array.isArray(pt) ||
      pt.length !== 2 ||
      !Object.is(snap[i * 2], pt[0]) ||
      !Object.is(snap[i * 2 + 1], pt[1])
    ) {
      return false;
    }
  }
  return true;
};

const snapshotPressures = (pressures: unknown): readonly unknown[] | null => {
  if (!Array.isArray(pressures)) {
    return null;
  }
  const len = pressures.length;
  const out = new Array<unknown>(len);
  for (let i = 0; i < len; i++) {
    out[i] = pressures[i];
  }
  return out;
};

const matchesPressuresSnapshot = (
  pressures: unknown,
  snap: readonly unknown[],
): boolean => {
  if (!Array.isArray(pressures) || pressures.length !== snap.length) {
    return false;
  }
  for (let i = 0; i < snap.length; i++) {
    if (!Object.is(snap[i], pressures[i])) {
      return false;
    }
  }
  return true;
};

const matchesContentCacheEntry = (
  entry: ContentShapeCacheEntry,
  element: ContentCacheableElement,
  theme: AppState["theme"] | null,
  canvasBackgroundColor: AppState["viewBackgroundColor"] | null,
): boolean => {
  if (
    entry.type !== element.type ||
    (theme !== null && entry.theme !== theme) ||
    !Object.is(entry.width, element.width) ||
    !Object.is(entry.height, element.height) ||
    !Object.is(entry.seed, element.seed) ||
    !Object.is(entry.roughness, element.roughness) ||
    !Object.is(entry.strokeWidth, element.strokeWidth) ||
    entry.strokeStyle !== element.strokeStyle ||
    entry.strokeColor !== element.strokeColor ||
    entry.backgroundColor !== element.backgroundColor ||
    entry.fillStyle !== element.fillStyle
  ) {
    return false;
  }

  const hasRoundness = Boolean(element.roundness);
  if (
    entry.hasRoundness !== hasRoundness ||
    (hasRoundness &&
      (entry.roundnessType !== element.roundness!.type ||
        !Object.is(entry.roundnessValue, element.roundness!.value)))
  ) {
    return false;
  }

  if (element.type === "line" || element.type === "arrow") {
    if (!entry.points || !matchesPointsSnapshot(element.points, entry.points)) {
      return false;
    }
    if (element.type === "arrow") {
      if (
        entry.elbowed !== Boolean(isElbowArrow(element)) ||
        entry.startArrowhead !== element.startArrowhead ||
        entry.endArrowhead !== element.endArrowhead
      ) {
        return false;
      }
      if (
        canvasBackgroundColor !== null &&
        doesElementShapeDependOnCanvasBackgroundColor(element) &&
        entry.canvasBackgroundColor !== canvasBackgroundColor
      ) {
        return false;
      }
    }
    return true;
  }

  if (element.type === "freedraw") {
    if (
      !entry.points ||
      !matchesPointsSnapshot(element.points, entry.points) ||
      entry.simulatePressure !== element.simulatePressure ||
      entry.variability !== element.strokeOptions?.variability ||
      !Object.is(entry.streamline, element.strokeOptions?.streamline)
    ) {
      return false;
    }
    if (!element.simulatePressure) {
      if (
        !entry.pressures ||
        !matchesPressuresSnapshot(element.pressures, entry.pressures)
      ) {
        return false;
      }
    }
    return true;
  }

  return true;
};

const createContentCacheEntry = (
  element: ContentCacheableElement,
  shape: ElementShape,
  theme: AppState["theme"],
  canvasBackgroundColor: AppState["viewBackgroundColor"],
): ContentShapeCacheEntry | null => {
  let points: Float64Array | null = null;
  let pressures: readonly unknown[] | null = null;
  let elbowed = false;
  let startArrowhead: Arrowhead | null | undefined = null;
  let endArrowhead: Arrowhead | null | undefined = null;
  let simulatePressure = false;
  let variability:
    | NonNullable<ExcalidrawFreeDrawElement["strokeOptions"]>["variability"]
    | undefined;
  let streamline: number | undefined;
  let cachedCanvasBackgroundColor: AppState["viewBackgroundColor"] | null =
    null;

  if (element.type === "line" || element.type === "arrow") {
    points = snapshotPoints(element.points);
    if (!points) {
      return null;
    }
    if (element.type === "arrow") {
      elbowed = Boolean(isElbowArrow(element));
      startArrowhead = element.startArrowhead;
      endArrowhead = element.endArrowhead;
      if (doesElementShapeDependOnCanvasBackgroundColor(element)) {
        cachedCanvasBackgroundColor = canvasBackgroundColor;
      }
    }
  } else if (element.type === "freedraw") {
    points = snapshotPoints(element.points);
    if (!points) {
      return null;
    }
    simulatePressure = element.simulatePressure;
    if (!simulatePressure) {
      pressures = snapshotPressures(element.pressures);
      if (!pressures) {
        return null;
      }
    }
    variability = element.strokeOptions?.variability;
    streamline = element.strokeOptions?.streamline;
  }

  const hasRoundness = Boolean(element.roundness);
  return {
    shape,
    theme,
    canvasBackgroundColor: cachedCanvasBackgroundColor,
    type: element.type,
    width: element.width,
    height: element.height,
    seed: element.seed,
    roughness: element.roughness,
    strokeWidth: element.strokeWidth,
    strokeStyle: element.strokeStyle,
    strokeColor: element.strokeColor,
    backgroundColor: element.backgroundColor,
    fillStyle: element.fillStyle,
    hasRoundness,
    roundnessType: hasRoundness ? element.roundness!.type : null,
    roundnessValue: hasRoundness ? element.roundness!.value : undefined,
    points,
    elbowed,
    startArrowhead,
    endArrowhead,
    simulatePressure,
    pressures,
    variability,
    streamline,
  };
};

export class ShapeCache {
  private static rg = new RoughGenerator();
  private static cache = new WeakMap<
    ExcalidrawElement,
    {
      shape: ElementShape;
      theme: AppState["theme"];
      canvasBackgroundColor: AppState["viewBackgroundColor"];
    }
  >();
  // Bounded LRU secondary cache indexed by `element.id` with full input-field
  // validation (never relies on version/versionNonce alone and never retains
  // strong references to ExcalidrawElement objects). Enables safe reuse across
  // cloned/restored export elements without stale-shape risk.
  private static contentCache = new Map<string, ContentShapeCacheEntry>();

  private static setContentCache = (
    id: string,
    entry: ContentShapeCacheEntry,
  ) => {
    const cache = ShapeCache.contentCache;
    if (cache.has(id)) {
      cache.delete(id);
    } else if (cache.size >= SHAPE_CONTENT_CACHE_MAX_SIZE) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey !== undefined) {
        cache.delete(oldestKey);
      }
    }
    cache.set(id, entry);
  };

  /**
   * Retrieves shape from cache if available. Use this only if shape
   * is optional and you have a fallback in case it's not cached.
   */
  public static get = <T extends ExcalidrawElement>(
    element: T,
    theme: AppState["theme"] | null,
    canvasBackgroundColor: AppState["viewBackgroundColor"] | null = null,
  ) => {
    const cached = ShapeCache.cache.get(element);
    if (
      cached &&
      (theme === null || cached.theme === theme) &&
      (canvasBackgroundColor === null ||
        !doesElementShapeDependOnCanvasBackgroundColor(element) ||
        cached.canvasBackgroundColor === canvasBackgroundColor)
    ) {
      return cached.shape as T["type"] extends keyof ElementShapes
        ? ElementShapes[T["type"]] | undefined
        : ElementShape | undefined;
    }
    return undefined;
  };

  public static delete = (element: ExcalidrawElement) => {
    ShapeCache.cache.delete(element);
    if (typeof element.id === "string") {
      ShapeCache.contentCache.delete(element.id);
    }
    deleteElementFromCanvasCache(element);
  };

  public static destroy = () => {
    ShapeCache.cache = new WeakMap();
    ShapeCache.contentCache.clear();
  };

  /**
   * Generates & caches shape for element if not already cached, otherwise
   * returns cached shape.
   */
  public static generateElementShape = <
    T extends Exclude<ExcalidrawElement, ExcalidrawSelectionElement>,
  >(
    element: T,
    renderConfig: {
      isExporting: boolean;
      canvasBackgroundColor: AppState["viewBackgroundColor"];
      embedsValidationStatus: EmbedsValidationStatus;
      theme: AppState["theme"];
    } | null,
  ) => {
    const isExporting = Boolean(renderConfig?.isExporting);

    // Live renders hit the O(1) object-identity WeakMap first.
    if (!isExporting) {
      const cachedShape = ShapeCache.get(
        element,
        renderConfig ? renderConfig.theme : null,
        renderConfig ? renderConfig.canvasBackgroundColor : null,
      );

      // `null` indicates no rc shape applicable for this element type,
      // but it's considered a valid cache value (= do not regenerate)
      if (cachedShape !== undefined) {
        return cachedShape;
      }
    }

    const effectiveTheme = renderConfig?.theme || THEME.LIGHT;
    const effectiveCanvasBackgroundColor = renderConfig
      ? renderConfig.canvasBackgroundColor
      : COLOR_PALETTE.white;
    const contentThemeFilter = renderConfig ? effectiveTheme : null;
    const contentBgFilter = renderConfig
      ? effectiveCanvasBackgroundColor
      : null;

    const cacheable = isContentCacheableElement(element);
    if (cacheable) {
      const contentEntry = ShapeCache.contentCache.get(element.id);
      if (
        contentEntry &&
        matchesContentCacheEntry(
          contentEntry,
          element,
          contentThemeFilter,
          contentBgFilter,
        )
      ) {
        // Promote hit to MRU tail.
        ShapeCache.contentCache.delete(element.id);
        ShapeCache.contentCache.set(element.id, contentEntry);

        const reusedShape =
          contentEntry.shape as T["type"] extends keyof ElementShapes
            ? ElementShapes[T["type"]]
            : Drawable | null;

        if (!isExporting) {
          deleteElementFromCanvasCache(element);
          ShapeCache.cache.set(element, {
            shape: reusedShape,
            theme: contentEntry.theme,
            canvasBackgroundColor:
              contentEntry.canvasBackgroundColor ??
              effectiveCanvasBackgroundColor,
          });
        }

        return reusedShape;
      }
    }

    if (!isExporting) {
      deleteElementFromCanvasCache(element);
    }

    const shape = _generateElementShape(
      element,
      ShapeCache.rg,
      renderConfig || {
        isExporting: false,
        canvasBackgroundColor: effectiveCanvasBackgroundColor,
        embedsValidationStatus: null,
        theme: THEME.LIGHT,
      },
    ) as T["type"] extends keyof ElementShapes
      ? ElementShapes[T["type"]]
      : Drawable | null;

    if (!isExporting) {
      ShapeCache.cache.set(element, {
        shape,
        theme: effectiveTheme,
        canvasBackgroundColor: effectiveCanvasBackgroundColor,
      });
    }

    if (cacheable) {
      const entry = createContentCacheEntry(
        element,
        shape,
        effectiveTheme,
        effectiveCanvasBackgroundColor,
      );
      if (entry) {
        ShapeCache.setContentCache(element.id, entry);
      }
    }

    return shape;
  };
}

const getDashArrayDashed = (strokeWidth: number) => [8, 8 + strokeWidth];

const getDashArrayDotted = (strokeWidth: number) => [1.5, 6 + strokeWidth];

function adjustRoughness(element: ExcalidrawElement): number {
  const roughness = element.roughness;

  const maxSize = Math.max(element.width, element.height);
  const minSize = Math.min(element.width, element.height);

  // don't reduce roughness if
  if (
    // both sides relatively big
    (minSize >= 20 && maxSize >= 50) ||
    // is round & both sides above 15px
    (minSize >= 15 &&
      !!element.roundness &&
      canChangeRoundness(element.type)) ||
    // relatively long linear element
    (isLinearElement(element) && maxSize >= 50)
  ) {
    return roughness;
  }

  return Math.min(roughness / (maxSize < 10 ? 3 : 2), 2.5);
}

export const generateRoughOptions = (
  element: ExcalidrawElement,
  continuousPath = false,
  isDarkMode: boolean = false,
): Options => {
  const options: Options = {
    seed: element.seed,
    strokeLineDash:
      element.strokeStyle === "dashed"
        ? getDashArrayDashed(element.strokeWidth)
        : element.strokeStyle === "dotted"
        ? getDashArrayDotted(element.strokeWidth)
        : undefined,
    // for non-solid strokes, disable multiStroke because it tends to make
    // dashes/dots overlay each other
    disableMultiStroke: element.strokeStyle !== "solid",
    // for non-solid strokes, increase the width a bit to make it visually
    // similar to solid strokes, because we're also disabling multiStroke
    strokeWidth:
      element.strokeStyle !== "solid"
        ? element.strokeWidth + 0.5
        : element.strokeWidth,
    // when increasing strokeWidth, we must explicitly set fillWeight and
    // hachureGap because if not specified, roughjs uses strokeWidth to
    // calculate them (and we don't want the fills to be modified)
    fillWeight: element.strokeWidth / 2,
    hachureGap: element.strokeWidth * 4,
    roughness: adjustRoughness(element),
    stroke: applyDarkModeFilter(element.strokeColor, isDarkMode),
    preserveVertices:
      continuousPath || element.roughness < ROUGHNESS.cartoonist,
  };

  switch (element.type) {
    case "rectangle":
    case "iframe":
    case "embeddable":
    case "diamond":
    case "ellipse": {
      options.fillStyle = element.fillStyle;
      options.fill = isTransparent(element.backgroundColor)
        ? undefined
        : applyDarkModeFilter(element.backgroundColor, isDarkMode);
      if (element.type === "ellipse") {
        options.curveFitting = 1;
      }
      return options;
    }
    case "line":
    case "freedraw": {
      if (isPathALoop(element.points)) {
        options.fillStyle = element.fillStyle;
        options.fill =
          element.backgroundColor === "transparent"
            ? undefined
            : applyDarkModeFilter(element.backgroundColor, isDarkMode);
      }
      return options;
    }
    case "arrow":
      return options;
    default: {
      throw new Error(`Unimplemented type ${element.type}`);
    }
  }
};

const modifyIframeLikeForRoughOptions = (
  element: ExcalidrawElement,
  isExporting: boolean,
  embedsValidationStatus: EmbedsValidationStatus | null,
) => {
  if (
    isIframeLikeElement(element) &&
    (isExporting ||
      (isEmbeddableElement(element) &&
        embedsValidationStatus?.get(element.id) !== true)) &&
    isTransparent(element.backgroundColor) &&
    isTransparent(element.strokeColor)
  ) {
    return {
      ...element,
      roughness: 0,
      backgroundColor: "#d3d3d3",
      fillStyle: "solid",
    } as const;
  } else if (isIframeElement(element)) {
    return {
      ...element,
      strokeColor: isTransparent(element.strokeColor)
        ? "#000000"
        : element.strokeColor,
      backgroundColor: isTransparent(element.backgroundColor)
        ? "#f4f4f6"
        : element.backgroundColor,
    };
  }
  return element;
};

const generateArrowheadCardinalityOne = (
  generator: RoughGenerator,
  arrowheadPoints: number[] | null,
  lineOptions: Options,
) => {
  if (arrowheadPoints === null) {
    return [];
  }

  const [, , x3, y3, x4, y4] = arrowheadPoints;

  return [generator.line(x3, y3, x4, y4, lineOptions)];
};

const generateArrowheadLinesToTip = (
  generator: RoughGenerator,
  arrowheadPoints: number[] | null,
  lineOptions: Options,
) => {
  if (arrowheadPoints === null) {
    return [];
  }

  const [x2, y2, x3, y3, x4, y4] = arrowheadPoints;

  return [
    generator.line(x3, y3, x2, y2, lineOptions),
    generator.line(x4, y4, x2, y2, lineOptions),
  ];
};

const getArrowheadLineOptions = (
  element: ExcalidrawLinearElement,
  options: Options,
) => {
  const lineOptions = { ...options };

  if (element.strokeStyle === "dotted") {
    // for dotted arrows caps, reduce gap to make it more legible
    const dash = getDashArrayDotted(element.strokeWidth - 1);
    lineOptions.strokeLineDash = [dash[0], dash[1] - 1];
  } else {
    // for solid/dashed, keep solid arrow cap
    delete lineOptions.strokeLineDash;
  }
  lineOptions.roughness = Math.min(1, lineOptions.roughness || 0);

  return lineOptions;
};

const generateArrowheadOutlineCircle = (
  generator: RoughGenerator,
  options: Options,
  strokeColor: string,
  arrowheadPoints: number[] | null,
  fill: string,
  diameterScale = 1,
) => {
  if (arrowheadPoints === null) {
    return [];
  }

  const [x, y, diameter] = arrowheadPoints;
  const circleOptions = {
    ...options,
    stroke: strokeColor,
    roughness: Math.min(0.5, options.roughness || 0),
    // a second stroke would stray from the fill
    disableMultiStroke: true,
  };

  delete circleOptions.strokeLineDash;

  return [
    fillArrowheadOutline(
      generator.circle(x, y, diameter * diameterScale, circleOptions),
      fill,
    ),
  ];
};

/**
 * Fills an arrowhead's outline (a polygon or circle drawn as a single rough
 * stroke) along that stroke. rough.js' own solid fill is jittered separately
 * from the outline, by up to 2px, which shows on shapes as small as
 * arrowheads.
 */
const fillArrowheadOutline = (outline: Drawable, fill: string): Drawable => {
  // polygons are drawn edge by edge, each starting with a move
  const ops = outline.sets
    .flatMap((set) => set.ops)
    .map((op, index) =>
      index > 0 && op.op === "move" ? { ...op, op: "lineTo" as const } : op,
    );

  return {
    ...outline,
    options: { ...outline.options, fill },
    sets: [{ type: "fillPath", ops }, ...outline.sets],
  };
};

const getArrowheadShapes = (
  element: ExcalidrawLinearElement,
  shape: Drawable[],
  position: "start" | "end",
  arrowhead: Arrowhead,
  generator: RoughGenerator,
  options: Options,
  canvasBackgroundColor: string,
  isDarkMode: boolean,
) => {
  if (arrowhead === null) {
    return [];
  }

  const strokeColor = applyDarkModeFilter(element.strokeColor, isDarkMode);
  const backgroundFillColor = applyDarkModeFilter(
    canvasBackgroundColor,
    isDarkMode,
  );
  switch (arrowhead) {
    case "circle":
    case "circle_outline": {
      return generateArrowheadOutlineCircle(
        generator,
        options,
        strokeColor,
        getArrowheadPoints(element, shape, position, arrowhead),
        arrowhead === "circle_outline" ? backgroundFillColor : strokeColor,
      );
    }
    case "triangle":
    case "triangle_outline": {
      const arrowheadPoints = getArrowheadPoints(
        element,
        shape,
        position,
        arrowhead,
      );

      if (arrowheadPoints === null) {
        return [];
      }

      const [x, y, x2, y2, x3, y3] = arrowheadPoints;
      const triangleOptions = {
        ...options,
        roughness: Math.min(1, options.roughness || 0),
        // a second stroke would stray from the fill
        disableMultiStroke: true,
        // keep the corners of the small polygon in place, only bow the edges
        preserveVertices: true,
      };

      // always use solid stroke for arrowhead
      delete triangleOptions.strokeLineDash;

      return [
        fillArrowheadOutline(
          generator.polygon(
            [
              [x, y],
              [x2, y2],
              [x3, y3],
            ],
            triangleOptions,
          ),
          arrowhead === "triangle_outline" ? backgroundFillColor : strokeColor,
        ),
      ];
    }
    case "diamond":
    case "diamond_outline": {
      const arrowheadPoints = getArrowheadPoints(
        element,
        shape,
        position,
        arrowhead,
      );

      if (arrowheadPoints === null) {
        return [];
      }

      const [x, y, x2, y2, x3, y3, x4, y4] = arrowheadPoints;
      const diamondOptions = {
        ...options,
        roughness: Math.min(1, options.roughness || 0),
        // a second stroke would stray from the fill
        disableMultiStroke: true,
        // keep the corners of the small polygon in place, only bow the edges
        preserveVertices: true,
      };

      // always use solid stroke for arrowhead
      delete diamondOptions.strokeLineDash;

      return [
        fillArrowheadOutline(
          generator.polygon(
            [
              [x, y],
              [x2, y2],
              [x3, y3],
              [x4, y4],
            ],
            diamondOptions,
          ),
          arrowhead === "diamond_outline" ? backgroundFillColor : strokeColor,
        ),
      ];
    }
    case "cardinality_one":
      return generateArrowheadCardinalityOne(
        generator,
        getArrowheadPoints(element, shape, position, arrowhead),
        getArrowheadLineOptions(element, options),
      );
    case "cardinality_many":
      return generateArrowheadLinesToTip(
        generator,
        getArrowheadPoints(element, shape, position, arrowhead),
        getArrowheadLineOptions(element, options),
      );
    case "cardinality_one_or_many": {
      const lineOptions = getArrowheadLineOptions(element, options);

      return [
        ...generateArrowheadLinesToTip(
          generator,
          getArrowheadPoints(element, shape, position, "cardinality_many"),
          lineOptions,
        ),
        ...generateArrowheadCardinalityOne(
          generator,
          getArrowheadPoints(
            element,
            shape,
            position,
            "cardinality_one",
            CARDINALITY_ONE_OR_MANY_BAR_OFFSET,
          ),
          lineOptions,
        ),
      ];
    }
    case "cardinality_exactly_one": {
      const lineOptions = getArrowheadLineOptions(element, options);

      return [
        ...generateArrowheadCardinalityOne(
          generator,
          getArrowheadPoints(
            element,
            shape,
            position,
            "cardinality_one",
            CARDINALITY_INNER_BAR_OFFSET,
          ),
          lineOptions,
        ),
        ...generateArrowheadCardinalityOne(
          generator,
          getArrowheadPoints(element, shape, position, "cardinality_one"),
          lineOptions,
        ),
      ];
    }
    case "cardinality_zero_or_one": {
      const lineOptions = getArrowheadLineOptions(element, options);

      return [
        ...generateArrowheadOutlineCircle(
          generator,
          options,
          strokeColor,
          getArrowheadPoints(
            element,
            shape,
            position,
            "circle_outline",
            CARDINALITY_ZERO_CIRCLE_OFFSET,
          ),
          backgroundFillColor,
          CARDINALITY_ZERO_CIRCLE_SCALE,
        ),
        ...generateArrowheadCardinalityOne(
          generator,
          getArrowheadPoints(
            element,
            shape,
            position,
            "cardinality_one",
            CARDINALITY_INNER_BAR_OFFSET,
          ),
          lineOptions,
        ),
      ];
    }
    case "cardinality_zero_or_many": {
      const lineOptions = getArrowheadLineOptions(element, options);

      return [
        ...generateArrowheadLinesToTip(
          generator,
          getArrowheadPoints(element, shape, position, "cardinality_many"),
          lineOptions,
        ),
        ...generateArrowheadOutlineCircle(
          generator,
          options,
          strokeColor,
          getArrowheadPoints(
            element,
            shape,
            position,
            "circle_outline",
            CARDINALITY_ZERO_CIRCLE_OFFSET,
          ),
          backgroundFillColor,
          CARDINALITY_ZERO_CIRCLE_SCALE,
        ),
      ];
    }
    case "bar":
    case "arrow":
    default: {
      return generateArrowheadLinesToTip(
        generator,
        getArrowheadPoints(element, shape, position, arrowhead),
        getArrowheadLineOptions(element, options),
      );
    }
  }
};

/** The simplified centerline the freedraw fill is drawn along. */
const getFreedrawFillCurvePoints = (element: ExcalidrawFreeDrawElement) =>
  simplify(element.points as Mutable<LocalPoint[]>, 0.75) as [number, number][];

const freedrawFillPolygonCache = new WeakMap<
  ExcalidrawFreeDrawElement,
  { version: number; polygon: Polygon<LocalPoint> }
>();

// Stateless shared RoughGenerator reused by collision-shape & fill-polygon
// helpers (matching `ShapeCache.rg`) to avoid per-call RoughGenerator allocations.
const sharedRoughGenerator = new RoughGenerator();

/**
 * Returns the flattened fill contour of a freedraw loop in local, unrotated
 * coordinates, following the rendered fill rather than the stroke outline.
 */
export const getFreedrawFillPolygon = (element: ExcalidrawFreeDrawElement) => {
  const cached = freedrawFillPolygonCache.get(element);
  if (cached?.version === element.version) {
    return cached.polygon;
  }

  // Same curve as the rendered fill, without roughness jitter. RoughJS also
  // handles inputs simplified to two points.
  const ops = sharedRoughGenerator.curve(getFreedrawFillCurvePoints(element), {
    roughness: 0,
    disableMultiStroke: true,
  }).sets[0].ops;
  const bezierPoints: LocalPoint[] = [];
  // A single curve pass consists of a move followed by cubic control points.
  for (const { data } of ops) {
    for (let i = 0; i < data.length; i += 2) {
      bezierPoints.push(pointFrom<LocalPoint>(data[i], data[i + 1]));
    }
  }

  // Omit the optional distance argument to avoid simplifying the boundary again.
  const polygon = polygonFromPoints(
    pointsOnBezierCurves(bezierPoints, 0.5) as LocalPoint[],
  );
  freedrawFillPolygonCache.set(element, { version: element.version, polygon });

  return polygon;
};

const areAll2DPointsFinite = (
  points: readonly (readonly [number, number])[],
) => {
  for (let i = 0; i < points.length; i++) {
    if (!Number.isFinite(points[i][0]) || !Number.isFinite(points[i][1])) {
      return false;
    }
  }
  return true;
};

export const generateLinearCollisionShape = (
  element: ExcalidrawLinearElement | ExcalidrawFreeDrawElement,
  elementsMap: ElementsMap,
): {
  op: string;
  data: number[];
}[] => {
  const options: Options = {
    seed: element.seed,
    disableMultiStroke: true,
    disableMultiStrokeFill: true,
    roughness: 0,
    preserveVertices: true,
  };
  const isUnrotatedFinite =
    element.angle === 0 &&
    Number.isFinite(element.x) &&
    Number.isFinite(element.y);

  switch (element.type) {
    case "line":
    case "arrow": {
      // points array can be empty in the beginning, so it is important to add
      // initial position to it
      const points = element.points.length
        ? element.points
        : [pointFrom<LocalPoint>(0, 0)];

      if (isElbowArrow(element)) {
        return sharedRoughGenerator.path(
          generateElbowArrowShape(points, ELBOW_ARROW_CORNER_RADIUS),
          options,
        ).sets[0].ops;
      } else if (!element.roundness) {
        if (isUnrotatedFinite && areAll2DPointsFinite(points)) {
          const ops = new Array<{ op: string; data: number[] }>(points.length);
          for (let idx = 0; idx < points.length; idx++) {
            const point = points[idx];
            ops[idx] = {
              op: idx === 0 ? "move" : "lineTo",
              data: pointFrom<LocalPoint>(point[0], point[1]),
            };
          }
          return ops;
        }
        const center = elementCenterPoint(element, elementsMap);
        return points.map((point, idx) => {
          const p = pointRotateRads(
            pointFrom<GlobalPoint>(element.x + point[0], element.y + point[1]),
            center,
            element.angle,
          );

          return {
            op: idx === 0 ? "move" : "lineTo",
            data: pointFrom<LocalPoint>(p[0] - element.x, p[1] - element.y),
          };
        });
      }

      const rawOps = sharedRoughGenerator
        .curve(points as unknown as RoughPoint[], options)
        .sets[0].ops.slice(0, element.points.length);

      if (isUnrotatedFinite && areAll2DPointsFinite(points)) {
        let allOpDataFinite = true;
        for (let i = 0; i < rawOps.length && allOpDataFinite; i++) {
          const data = rawOps[i].data;
          for (let j = 0; j < data.length; j++) {
            if (!Number.isFinite(data[j])) {
              allOpDataFinite = false;
              break;
            }
          }
        }
        if (allOpDataFinite) {
          const ops = new Array<{ op: string; data: number[] }>(rawOps.length);
          for (let i = 0; i < rawOps.length; i++) {
            const d = rawOps[i].data;
            if (i === 0) {
              ops[i] = {
                op: "move",
                data: pointFrom<LocalPoint>(d[0], d[1]),
              };
            } else {
              ops[i] = {
                op: "bcurveTo",
                data: [d[0], d[1], d[2], d[3], d[4], d[5]],
              };
            }
          }
          return ops;
        }
      }

      const center = elementCenterPoint(element, elementsMap);
      return rawOps.map((op, i) => {
        if (i === 0) {
          const p = pointRotateRads<GlobalPoint>(
            pointFrom<GlobalPoint>(
              element.x + op.data[0],
              element.y + op.data[1],
            ),
            center,
            element.angle,
          );

          return {
            op: "move",
            data: pointFrom<LocalPoint>(p[0] - element.x, p[1] - element.y),
          };
        }

        const p1 = pointRotateRads(
          pointFrom<GlobalPoint>(
            element.x + op.data[0],
            element.y + op.data[1],
          ),
          center,
          element.angle,
        );
        const p2 = pointRotateRads(
          pointFrom<GlobalPoint>(
            element.x + op.data[2],
            element.y + op.data[3],
          ),
          center,
          element.angle,
        );
        const p3 = pointRotateRads(
          pointFrom<GlobalPoint>(
            element.x + op.data[4],
            element.y + op.data[5],
          ),
          center,
          element.angle,
        );

        return {
          op: "bcurveTo",
          data: [
            p1[0] - element.x,
            p1[1] - element.y,
            p2[0] - element.x,
            p2[1] - element.y,
            p3[0] - element.x,
            p3[1] - element.y,
          ],
        };
      });
    }
    case "freedraw": {
      const cacheEntry = getFreedrawOutlineCacheEntry(element);
      const outlinePoints = cacheEntry.outline;

      if (outlinePoints.length < 2) {
        return [];
      }

      const isConstant = element.strokeOptions?.variability === "constant";
      let collisionOutline: [number, number][];
      if (isConstant) {
        if (cacheEntry.simplifiedOutline === null) {
          cacheEntry.simplifiedOutline = simplify(
            outlinePoints as Mutable<LocalPoint[]>,
            CONSTANT_WIDTH_FREEDRAW.COLLISION_SIMPLIFY_TOLERANCE,
          ) as [number, number][];
        }
        collisionOutline = cacheEntry.simplifiedOutline;
      } else {
        collisionOutline = outlinePoints;
      }

      if (collisionOutline.length < 2) {
        return [];
      }

      // Close the outline polygon so its boundary never has a gap at the seam.
      const [firstX, firstY] = collisionOutline[0];
      const [lastX, lastY] = collisionOutline[collisionOutline.length - 1];
      const needsClosing = firstX !== lastX || firstY !== lastY;
      const outLen = collisionOutline.length + (needsClosing ? 1 : 0);

      if (isUnrotatedFinite) {
        let collisionFinite: boolean;
        if (isConstant) {
          if (cacheEntry.simplifiedFinite === null) {
            cacheEntry.simplifiedFinite =
              areAll2DPointsFinite(element.points) &&
              areAll2DPointsFinite(collisionOutline);
          }
          collisionFinite = cacheEntry.simplifiedFinite;
        } else {
          if (cacheEntry.outlineFinite === null) {
            cacheEntry.outlineFinite =
              areAll2DPointsFinite(element.points) &&
              areAll2DPointsFinite(collisionOutline);
          }
          collisionFinite = cacheEntry.outlineFinite;
        }
        if (collisionFinite) {
          const ops = new Array<{ op: string; data: number[] }>(outLen);
          for (let idx = 0; idx < collisionOutline.length; idx++) {
            const point = collisionOutline[idx];
            ops[idx] = {
              op: idx === 0 ? "move" : "lineTo",
              data: [point[0], point[1]],
            };
          }
          if (needsClosing) {
            ops[outLen - 1] = {
              op: "lineTo",
              data: [firstX, firstY],
            };
          }
          return ops;
        }
      }

      const closedOutline = needsClosing
        ? [...collisionOutline, collisionOutline[0]]
        : collisionOutline;
      const center = elementCenterPoint(element, elementsMap);

      return closedOutline.map((point, idx) => {
        const p = pointRotateRads<GlobalPoint>(
          pointFrom<GlobalPoint>(element.x + point[0], element.y + point[1]),
          center,
          element.angle,
        );

        return {
          op: idx === 0 ? "move" : "lineTo",
          data: pointFrom<LocalPoint>(p[0] - element.x, p[1] - element.y),
        };
      });
    }
  }
};

/**
 * Generates the roughjs shape for given element.
 *
 * Low-level. Use `ShapeCache.generateElementShape` instead.
 *
 * @private
 */
const _generateElementShape = (
  element: Exclude<ExcalidrawElement, ExcalidrawSelectionElement>,
  generator: RoughGenerator,
  {
    isExporting,
    canvasBackgroundColor,
    embedsValidationStatus,
    theme,
  }: {
    isExporting: boolean;
    canvasBackgroundColor: string;
    embedsValidationStatus: EmbedsValidationStatus | null;
    theme?: AppState["theme"];
  },
): ElementShape => {
  const isDarkMode = theme === THEME.DARK;
  switch (element.type) {
    case "rectangle":
    case "iframe":
    case "embeddable": {
      let shape: ElementShapes[typeof element.type];
      // this is for rendering the stroke/bg of the embeddable, especially
      // when the src url is not set

      if (element.roundness) {
        const w = element.width;
        const h = element.height;
        const r = getCornerRadius(Math.min(w, h), element);
        shape = generator.path(
          `M ${r} 0 L ${w - r} 0 Q ${w} 0, ${w} ${r} L ${w} ${
            h - r
          } Q ${w} ${h}, ${w - r} ${h} L ${r} ${h} Q 0 ${h}, 0 ${
            h - r
          } L 0 ${r} Q 0 0, ${r} 0`,
          generateRoughOptions(
            modifyIframeLikeForRoughOptions(
              element,
              isExporting,
              embedsValidationStatus,
            ),
            true,
            isDarkMode,
          ),
        );
      } else {
        shape = generator.rectangle(
          0,
          0,
          element.width,
          element.height,
          generateRoughOptions(
            modifyIframeLikeForRoughOptions(
              element,
              isExporting,
              embedsValidationStatus,
            ),
            false,
            isDarkMode,
          ),
        );
      }
      return shape;
    }
    case "diamond": {
      let shape: ElementShapes[typeof element.type];

      const [topX, topY, rightX, rightY, bottomX, bottomY, leftX, leftY] =
        getDiamondPoints(element);
      if (element.roundness) {
        const verticalRadius = getCornerRadius(Math.abs(topX - leftX), element);

        const horizontalRadius = getCornerRadius(
          Math.abs(rightY - topY),
          element,
        );

        shape = generator.path(
          `M ${topX + verticalRadius} ${topY + horizontalRadius} L ${
            rightX - verticalRadius
          } ${rightY - horizontalRadius}
            C ${rightX} ${rightY}, ${rightX} ${rightY}, ${
            rightX - verticalRadius
          } ${rightY + horizontalRadius}
            L ${bottomX + verticalRadius} ${bottomY - horizontalRadius}
            C ${bottomX} ${bottomY}, ${bottomX} ${bottomY}, ${
            bottomX - verticalRadius
          } ${bottomY - horizontalRadius}
            L ${leftX + verticalRadius} ${leftY + horizontalRadius}
            C ${leftX} ${leftY}, ${leftX} ${leftY}, ${leftX + verticalRadius} ${
            leftY - horizontalRadius
          }
            L ${topX - verticalRadius} ${topY + horizontalRadius}
            C ${topX} ${topY}, ${topX} ${topY}, ${topX + verticalRadius} ${
            topY + horizontalRadius
          }`,
          generateRoughOptions(element, true, isDarkMode),
        );
      } else {
        shape = generator.polygon(
          [
            [topX, topY],
            [rightX, rightY],
            [bottomX, bottomY],
            [leftX, leftY],
          ],
          generateRoughOptions(element, false, isDarkMode),
        );
      }
      return shape;
    }
    case "ellipse": {
      const shape: ElementShapes[typeof element.type] = generator.ellipse(
        element.width / 2,
        element.height / 2,
        element.width,
        element.height,
        generateRoughOptions(element, false, isDarkMode),
      );
      return shape;
    }
    case "line":
    case "arrow": {
      let shape: ElementShapes[typeof element.type];
      const options = generateRoughOptions(element, false, isDarkMode);

      // points array can be empty in the beginning, so it is important to add
      // initial position to it
      const points = element.points.length
        ? element.points
        : [pointFrom<LocalPoint>(0, 0)];

      if (isElbowArrow(element)) {
        // NOTE (mtolmacs): Temporary fix for extremely big arrow shapes
        if (
          !points.every(
            (point) => Math.abs(point[0]) <= 1e6 && Math.abs(point[1]) <= 1e6,
          )
        ) {
          console.error(
            `Elbow arrow with extreme point positions detected. Arrow not rendered.`,
            element.id,
            JSON.stringify(points),
          );
          shape = [];
        } else {
          shape = [
            generator.path(
              generateElbowArrowShape(points, ELBOW_ARROW_CORNER_RADIUS),
              generateRoughOptions(element, true, isDarkMode),
            ),
          ];
        }
      } else if (!element.roundness) {
        // curve is always the first element
        // this simplifies finding the curve for an element
        if (options.fill) {
          shape = [
            generator.polygon(points as unknown as RoughPoint[], options),
          ];
        } else {
          shape = [
            generator.linearPath(points as unknown as RoughPoint[], options),
          ];
        }
      } else {
        shape = [generator.curve(points as unknown as RoughPoint[], options)];
      }

      // add lines only in arrow
      if (element.type === "arrow") {
        const { startArrowhead = null, endArrowhead = "arrow" } = element;

        if (startArrowhead !== null) {
          const shapes = getArrowheadShapes(
            element,
            shape,
            "start",
            startArrowhead,
            generator,
            options,
            canvasBackgroundColor,
            isDarkMode,
          );
          shape.push(...shapes);
        }

        if (endArrowhead !== null) {
          if (endArrowhead === undefined) {
            // Hey, we have an old arrow here!
          }

          const shapes = getArrowheadShapes(
            element,
            shape,
            "end",
            endArrowhead,
            generator,
            options,
            canvasBackgroundColor,
            isDarkMode,
          );
          shape.push(...shapes);
        }
      }
      return shape;
    }
    case "freedraw": {
      // oredered in terms of z-index [background, stroke]
      const shapes: ElementShapes[typeof element.type] = [];

      // (1) background fill (rc shape), optional
      if (isPathALoop(element.points)) {
        // generate rough polygon to fill freedraw shape
        shapes.push(
          generator.curve(getFreedrawFillCurvePoints(element), {
            ...generateRoughOptions(element, false, isDarkMode),
            stroke: "none",
          }),
        );
      }

      // (2) stroke
      shapes.push(getFreeDrawSvgPath(element));

      return shapes;
    }
    // sticky notes are painted directly (canvas + SVG) from
    // `getStickyNoteRenderPoints`, never through roughjs
    case "stickynote":
    case "frame":
    case "magicframe":
    case "text":
    case "image": {
      const shape: ElementShapes[typeof element.type] = null;
      // we return (and cache) `null` to make sure we don't regenerate
      // `element.canvas` on rerenders
      return shape;
    }
    default: {
      assertNever(
        element,
        `generateElementShape(): Unimplemented type ${(element as any)?.type}`,
      );
      return null;
    }
  }
};

export const ELBOW_ARROW_CORNER_RADIUS = 16;

export const generateElbowArrowShape = (
  routePoints: readonly LocalPoint[],
  radius: number,
) => {
  // a jog too short to see (e.g. a fixed segment lined up with the ones
  // around it, while dragging an element the arrow is bound to) is drawn
  // straight, as rough.js draws its two corners as a knot: a segment shorter
  // than 1px between two longer ones heading the same way (not a U-turn, nor
  // a corner of short segments)
  const isJog = (i: number) => {
    if (i < 2 || i > routePoints.length - 2) {
      return false;
    }
    const [a, b, c, d] = routePoints.slice(i - 2, i + 2);
    return (
      pointDistance(b, c) < 1 &&
      pointDistance(a, b) >= 1 &&
      pointDistance(c, d) >= 1 &&
      (b[0] - a[0]) * (d[0] - c[0]) + (b[1] - a[1]) * (d[1] - c[1]) > 0
    );
  };
  const points = routePoints.filter((_, i) => !isJog(i) && !isJog(i + 1));
  const subpoints = [] as [number, number][];
  for (let i = 1; i < points.length - 1; i += 1) {
    const prev = points[i - 1];
    const next = points[i + 1];
    const point = points[i];
    const prevIsHorizontal = headingForPointIsHorizontal(point, prev);
    const nextIsHorizontal = headingForPointIsHorizontal(next, point);
    const corner = Math.min(
      radius,
      pointDistance(points[i], next) / 2,
      pointDistance(points[i], prev) / 2,
    );

    if (prevIsHorizontal) {
      if (prev[0] < point[0]) {
        // LEFT
        subpoints.push([points[i][0] - corner, points[i][1]]);
      } else {
        // RIGHT
        subpoints.push([points[i][0] + corner, points[i][1]]);
      }
    } else if (prev[1] < point[1]) {
      // UP
      subpoints.push([points[i][0], points[i][1] - corner]);
    } else {
      subpoints.push([points[i][0], points[i][1] + corner]);
    }

    subpoints.push(points[i] as [number, number]);

    if (nextIsHorizontal) {
      if (next[0] < point[0]) {
        // LEFT
        subpoints.push([points[i][0] - corner, points[i][1]]);
      } else {
        // RIGHT
        subpoints.push([points[i][0] + corner, points[i][1]]);
      }
    } else if (next[1] < point[1]) {
      // UP
      subpoints.push([points[i][0], points[i][1] - corner]);
    } else {
      // DOWN
      subpoints.push([points[i][0], points[i][1] + corner]);
    }
  }

  const d = [`M ${points[0][0]} ${points[0][1]}`];
  for (let i = 0; i < subpoints.length; i += 3) {
    d.push(`L ${subpoints[i][0]} ${subpoints[i][1]}`);
    d.push(
      `Q ${subpoints[i + 1][0]} ${subpoints[i + 1][1]}, ${
        subpoints[i + 2][0]
      } ${subpoints[i + 2][1]}`,
    );
  }
  d.push(`L ${points[points.length - 1][0]} ${points[points.length - 1][1]}`);

  return d.join(" ");
};

/**
 * get the pure geometric shape of an excalidraw elementw
 * which is then used for hit detection
 */
export const getElementShape = <Point extends GlobalPoint | LocalPoint>(
  element: ExcalidrawElement,
  elementsMap: ElementsMap,
): GeometricShape<Point> => {
  switch (element.type) {
    case "rectangle":
    case "stickynote":
    case "diamond":
    case "frame":
    case "magicframe":
    case "embeddable":
    case "image":
    case "iframe":
    case "text":
    case "selection":
      return getPolygonShape(element);
    case "arrow":
    case "line": {
      const roughShape = ShapeCache.generateElementShape(element, null)[0];
      const [, , , , cx, cy] = getElementAbsoluteCoords(element, elementsMap);

      return shouldTestInside(element)
        ? getClosedCurveShape<Point>(
            element,
            roughShape,
            pointFrom<Point>(element.x, element.y),
            element.angle,
            pointFrom(cx, cy),
          )
        : getCurveShape<Point>(
            roughShape,
            pointFrom<Point>(element.x, element.y),
            element.angle,
            pointFrom(cx, cy),
          );
    }

    case "ellipse":
      return getEllipseShape(element);

    case "freedraw": {
      const [, , , , cx, cy] = getElementAbsoluteCoords(element, elementsMap);
      return getFreedrawShape(
        element,
        pointFrom(cx, cy),
        shouldTestInside(element),
      );
    }
  }
};

export const toggleLinePolygonState = (
  element: ExcalidrawLineElement,
  nextPolygonState: boolean,
): {
  polygon: ExcalidrawLineElement["polygon"];
  points: ExcalidrawLineElement["points"];
} | null => {
  const updatedPoints = [...element.points];

  if (nextPolygonState) {
    if (!canBecomePolygon(element.points)) {
      return null;
    }

    const firstPoint = updatedPoints[0];
    const lastPoint = updatedPoints[updatedPoints.length - 1];

    const distance = Math.hypot(
      firstPoint[0] - lastPoint[0],
      firstPoint[1] - lastPoint[1],
    );

    if (
      distance > LINE_POLYGON_POINT_MERGE_DISTANCE ||
      updatedPoints.length < 4
    ) {
      updatedPoints.push(pointFrom(firstPoint[0], firstPoint[1]));
    } else {
      updatedPoints[updatedPoints.length - 1] = pointFrom(
        firstPoint[0],
        firstPoint[1],
      );
    }
  }

  // TODO: satisfies ElementUpdate<ExcalidrawLineElement>
  const ret = {
    polygon: nextPolygonState,
    points: updatedPoints,
  };

  return ret;
};

// -----------------------------------------------------------------------------
//                         freedraw shape helper
// -----------------------------------------------------------------------------

// NOTE not cached (-> for SVG export)
const getFreeDrawSvgPath = (element: ExcalidrawFreeDrawElement) => {
  return getSvgPathFromStroke(
    getFreedrawOutlinePoints(element),
  ) as SVGPathString;
};

/**
 * Freedraw stroke geometry tuning constants.
 *
 * These factors are not derived analytically — they were tuned empirically by
 * visually comparing rendered strokes until they matched the desired feel.
 * Treat them as magic numbers backed by visual verification.
 */
const VARIABLE_WIDTH_FREEDRAW = {
  /** Stroke size relative to `strokeWidth` for pressure-sensitive strokes. */
  SIZE_FACTOR: 4.25,
  THINNING: 0.6,
  SMOOTHING: 0.5,
} as const;

const CONSTANT_WIDTH_FREEDRAW = {
  /** Stroke size relative to `strokeWidth` for uniform (laser) strokes. */
  SIZE_FACTOR: 1.4,
  /**
   * Max deviation (px) when dropping vertices of the dense laser outline for
   * collision. Perfect-freehand outlines are already thinned by `smoothing`.
   */
  COLLISION_SIMPLIFY_TOLERANCE: 0.2,
} as const;

const getFreedrawStreamline = (element: ExcalidrawFreeDrawElement) =>
  element.strokeOptions?.streamline ?? DEFAULT_STROKE_STREAMLINE;

/**
 * Pressure-sensitive (variable width) freedraw outline, rendered with
 * perfect-freehand. This is the original Excalidraw freedraw look.
 */
const getVariableWidthFreedrawOutline = (
  element: ExcalidrawFreeDrawElement,
): [number, number][] => {
  // If input points are empty (should they ever be?) return a dot
  const inputPoints = element.simulatePressure
    ? element.points
    : element.points.length
    ? element.points.map(
        ([x, y], i) => [x, y, element.pressures[i]] as [number, number, number],
      )
    : [[0, 0, 0.5]];

  return getStroke(inputPoints as number[][], {
    simulatePressure: element.simulatePressure,
    size: element.strokeWidth * VARIABLE_WIDTH_FREEDRAW.SIZE_FACTOR,
    thinning: VARIABLE_WIDTH_FREEDRAW.THINNING,
    smoothing: VARIABLE_WIDTH_FREEDRAW.SMOOTHING,
    streamline: getFreedrawStreamline(element),
    easing: (t) => Math.sin((t * Math.PI) / 2), // https://easings.net/#easeOutSine
    last: true,
  }) as [number, number][];
};

const createLaserPointer = (element: ExcalidrawFreeDrawElement) =>
  new LaserPointer({
    size: element.strokeWidth * CONSTANT_WIDTH_FREEDRAW.SIZE_FACTOR,
    streamline: getFreedrawStreamline(element),
    simplify: 0,
    sizeMapping: (details) => Math.max(0.1, details.pressure),
  });

/**
 * Uniform (constant width) freedraw outline, rendered with the laser-pointer
 * geometry. Pressure is pinned to 1 so the stroke keeps a constant width.
 */
const getConstantWidthFreedrawOutline = (
  element: ExcalidrawFreeDrawElement,
): [number, number][] => {
  const laserPointer = createLaserPointer(element);
  const pts = element.points;
  for (let i = 0; i < pts.length; i++) {
    const pt = pts[i];
    laserPointer.addPoint([pt[0], pt[1], 1]);
  }

  const rawOutline = laserPointer.getStrokeOutline();
  const out = new Array<[number, number]>(rawOutline.length);
  for (let i = 0; i < rawOutline.length; i++) {
    const pt = rawOutline[i];
    out[i] = [pt[0], pt[1]];
  }
  return out;
};

type FreedrawOutlineCacheEntry = {
  version: number;
  versionNonce: number;
  points: ExcalidrawFreeDrawElement["points"];
  pointsLength: number;
  pressures: ExcalidrawFreeDrawElement["pressures"];
  pressuresLength: number;
  simulatePressure: boolean;
  strokeWidth: number;
  variability: NonNullable<
    ExcalidrawFreeDrawElement["strokeOptions"]
  >["variability"];
  streamline: number | undefined;
  outline: [number, number][];
  outlineFinite: boolean | null;
  simplifiedOutline: [number, number][] | null;
  simplifiedFinite: boolean | null;
};

const freedrawOutlinePointsCache = new WeakMap<
  ExcalidrawFreeDrawElement,
  FreedrawOutlineCacheEntry
>();

const getFreedrawOutlineCacheEntry = (
  element: ExcalidrawFreeDrawElement,
): FreedrawOutlineCacheEntry => {
  const variability = element.strokeOptions?.variability;
  const streamline = element.strokeOptions?.streamline;
  const cached = freedrawOutlinePointsCache.get(element);
  if (
    cached &&
    cached.version === element.version &&
    cached.versionNonce === element.versionNonce &&
    cached.points === element.points &&
    cached.pointsLength === element.points.length &&
    cached.pressures === element.pressures &&
    cached.pressuresLength === element.pressures.length &&
    cached.simulatePressure === element.simulatePressure &&
    cached.strokeWidth === element.strokeWidth &&
    cached.variability === variability &&
    cached.streamline === streamline
  ) {
    return cached;
  }

  // Unknown/absent variability falls back to the original variable rendering.
  const outline =
    variability === "constant"
      ? getConstantWidthFreedrawOutline(element)
      : getVariableWidthFreedrawOutline(element);
  const entry: FreedrawOutlineCacheEntry = {
    version: element.version,
    versionNonce: element.versionNonce,
    points: element.points,
    pointsLength: element.points.length,
    pressures: element.pressures,
    pressuresLength: element.pressures.length,
    simulatePressure: element.simulatePressure,
    strokeWidth: element.strokeWidth,
    variability,
    streamline,
    outline,
    outlineFinite: null,
    simplifiedOutline: null,
    simplifiedFinite: null,
  };
  freedrawOutlinePointsCache.set(element, entry);
  return entry;
};

export const getFreedrawOutlinePoints = (
  element: ExcalidrawFreeDrawElement,
): [number, number][] => getFreedrawOutlineCacheEntry(element).outline;

/**
 * Upper bound on how far a freedraw stroke's ink reaches past its centerline
 * points. Both stroke generators scale the stroke size by at most 1 (easing
 * or pressure), so the size itself bounds the radius, except for
 * perfect-freehand's short strokes: under 3px long, the start cap is drawn
 * around the first point from an outline point of the last one (reaching
 * sqrt(size² + 3²)), and a single point gets a synthetic neighbor 1px away.
 */
export const getFreedrawMaxStrokeRadius = (
  element: ExcalidrawFreeDrawElement,
) =>
  element.strokeOptions?.variability === "constant"
    ? element.strokeWidth * CONSTANT_WIDTH_FREEDRAW.SIZE_FACTOR
    : element.strokeWidth * VARIABLE_WIDTH_FREEDRAW.SIZE_FACTOR + 3;

/**
 * The streamline-smoothed centerline the freedraw stroke is rendered
 * around, in element-local coordinates. Boundary-sensitive consumers (e.g.
 * bucket fill) should use this instead of `element.points`: raw input
 * points can sit 20px+ apart and the rendered stroke is smoothed between
 * them, so raw chords visibly deviate from what's on screen.
 *
 * Constant-width ("laser geometry") strokes technically smooth via
 * `LaserPointer` instead; the perfect-freehand centerline with the same
 * `streamline` is a close approximation the stroke width hides.
 */
export const getFreedrawStrokeCenterPoints = (
  element: ExcalidrawFreeDrawElement,
): [number, number][] =>
  getStrokePoints(element.points as unknown as number[][], {
    size: element.strokeWidth * VARIABLE_WIDTH_FREEDRAW.SIZE_FACTOR,
    streamline: getFreedrawStreamline(element),
    last: true,
  }).map((strokePoint) => strokePoint.point as [number, number]);

const med = (A: number[], B: number[]) => {
  return [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
};

// Trim SVG path data so number are each two decimal points. This
// improves SVG exports, and prevents rendering errors on points
// with long decimals.
const TO_FIXED_PRECISION = /(\s?[A-Z]?,?-?[0-9]*\.[0-9]{0,2})(([0-9]|e|-)*)/g;

const SVG_STROKE_TWO_DECIMAL_SUFFIX = Array.from({ length: 100 }, (_, i) =>
  i < 10 ? `.0${i}` : `.${i}`,
);

const formatSvgStrokeNumber = (n: number): string => {
  if ((n | 0) === n) {
    return `${n}`;
  }
  const abs = n < 0 ? -n : n;
  // For 1e-6 <= |n| < 1e7, ECMA-262 Number::toString always uses fixed decimal
  // notation (never scientific notation), and |100 * d - fl(|n| * 100)| <= 1.53e-7
  // (combining 0.5 ULP of the shortest round-trip decimal d and 0.5 ULP of
  // |n| * 100). Guarding rem strictly inside (1e-5, 0.99999) (65x margin) proves
  // the decimal string has >= 3 fractional digits, so truncating to 2 decimals
  // always emits exact ".00"..".99" and preserves "-" even on "-0.001" -> "-0.00".
  if (abs >= 1e-6 && abs < 1e7) {
    const scaled = abs * 100;
    const t = scaled | 0;
    const rem = scaled - t;
    if (rem > 1e-5 && rem < 0.99999) {
      const whole = (t / 100) | 0;
      const frac = t - whole * 100;
      return n < 0
        ? `-${whole}${SVG_STROKE_TWO_DECIMAL_SUFFIX[frac]}`
        : `${whole}${SVG_STROKE_TWO_DECIMAL_SUFFIX[frac]}`;
    }
  }
  if (abs >= 1e-6 && abs < 1e21) {
    const s = `${n}`;
    const dot = s.indexOf(".");
    return dot === -1 || dot + 3 >= s.length ? s : s.slice(0, dot + 3);
  }
  return Number.isFinite(n) ? `${n}`.replace(TO_FIXED_PRECISION, "$1") : `${n}`;
};

const getSvgPathFromStrokeFallback = (points: number[][]): string => {
  const max = points.length - 1;
  return points
    .reduce(
      (acc, point, i, arr) => {
        if (i === max) {
          acc.push(point, med(point, arr[0]), "L", arr[0], "Z");
        } else {
          acc.push(point, med(point, arr[i + 1]));
        }
        return acc;
      },
      ["M", points[0], "Q"] as Array<string | number[]>,
    )
    .join(" ")
    .replace(TO_FIXED_PRECISION, "$1");
};

export const getSvgPathFromStroke = (points: number[][]): string => {
  const len = points.length;
  if (!len) {
    return "";
  }

  const p0 = points[0];
  if (
    !Array.isArray(p0) ||
    p0.length !== 2 ||
    typeof p0[0] !== "number" ||
    typeof p0[1] !== "number"
  ) {
    return getSvgPathFromStrokeFallback(points);
  }

  const x0 = p0[0];
  const y0 = p0[1];
  const p0Str = `${formatSvgStrokeNumber(x0)},${formatSvgStrokeNumber(y0)}`;
  let out = `M ${p0Str} Q ${p0Str} `;
  let px = x0;
  let py = y0;

  for (let i = 1; i < len; i++) {
    const p = points[i];
    if (
      !Array.isArray(p) ||
      p.length !== 2 ||
      typeof p[0] !== "number" ||
      typeof p[1] !== "number"
    ) {
      return getSvgPathFromStrokeFallback(points);
    }
    const nx = p[0];
    const ny = p[1];
    out += `${formatSvgStrokeNumber((px + nx) / 2)},${formatSvgStrokeNumber(
      (py + ny) / 2,
    )} ${formatSvgStrokeNumber(nx)},${formatSvgStrokeNumber(ny)} `;
    px = nx;
    py = ny;
  }

  return `${out}${formatSvgStrokeNumber((px + x0) / 2)},${formatSvgStrokeNumber(
    (py + y0) / 2,
  )} L ${p0Str} Z`;
};

// -----------------------------------------------------------------------------
