import {
  clamp,
  isFiniteNumber,
  isValidPoint,
  pointFrom,
} from "@excalidraw/math";

import {
  colorToHex,
  COLOR_TOP_PICKS_SLOTS,
  type CombineBrandsIfNeeded,
  DEFAULT_FONT_FAMILY,
  DEFAULT_FONT_SIZE,
  DEFAULT_STROKE_STREAMLINE,
  DEFAULT_TEXT_ALIGN,
  DEFAULT_VERTICAL_ALIGN,
  FONT_FAMILY,
  FONT_METADATA,
  FONT_TOP_PICKS_SLOTS,
  ROUNDNESS,
  DEFAULT_SIDEBAR,
  DEFAULT_ELEMENT_PROPS,
  DEFAULT_GRID_SIZE,
  DEFAULT_GRID_STEP,
  randomId,
  getUpdatedTimestamp,
  updateActiveTool,
  arrayToMap,
  getSizeFromPoints,
  normalizeLink,
  getLineHeight,
  STROKE_WIDTH,
  STROKE_WIDTH_KEYS,
  type StrokeWidthKey,
  isTransparent,
  DEFAULT_ZOOM,
} from "@excalidraw/common";
import {
  calculateFixedPointForNonElbowArrowBinding,
  getNonDeletedElements,
  normalizeArrowhead,
  isPointInElement,
  isValidPolygon,
  projectFixedPointOntoDiagonal,
  isNonDeletedElement,
} from "@excalidraw/element";
import { normalizeFixedPoint } from "@excalidraw/element";
import {
  updateElbowArrowPoints,
  validateElbowPoints,
} from "@excalidraw/element";
import { LinearElementEditor } from "@excalidraw/element";
import {
  bumpVersion,
  getStickyNoteLayout,
  isStickyNoteBoundText,
  normalizeStickyNote,
  normalizeStickyNoteBackgroundColor,
  normalizeStickyNoteFontSize,
  normalizeStickyNoteStrokeColor,
} from "@excalidraw/element";
import { getBoundTextElement, getContainerElement } from "@excalidraw/element";
import { isStickyNoteElement } from "@excalidraw/element";
import { detectLineHeight } from "@excalidraw/element";
import {
  isArrowBoundToElement,
  isArrowElement,
  isBindableElement,
  isElbowArrow,
  isFrameLikeElement,
  isLinearElement,
  isLineElement,
  isTextBindableContainer,
  isTextElement,
  isUsingAdaptiveRadius,
} from "@excalidraw/element";

import {
  normalizeBoundElementsOrder,
  syncInvalidIndices,
  syncMovedIndices,
} from "@excalidraw/element";

import { refreshTextDimensions } from "@excalidraw/element";

import { isInvisiblySmallElement } from "@excalidraw/element";

import type { LocalPoint, Radians } from "@excalidraw/math";

import type {
  ElementsMap,
  ElementsMapOrArray,
  ExcalidrawArrowElement,
  ExcalidrawBindableElement,
  ExcalidrawElbowArrowElement,
  ExcalidrawElement,
  ExcalidrawImageElement,
  ExcalidrawLinearElement,
  ExcalidrawSelectionElement,
  ExcalidrawTextElement,
  FixedPointBinding,
  FontFamilyValues,
  NonDeleted,
  NonDeletedSceneElementsMap,
  OrderedExcalidrawElement,
  StrokeVariability,
  StrokeRoundness,
} from "@excalidraw/element/types";

import type { MarkOptional, Mutable } from "@excalidraw/common/utility-types";

import { getDefaultAppState } from "../appState";

import {
  getNormalizedGridSize,
  getNormalizedGridStep,
  getNormalizedZoom,
} from "../scene";

import type { AppState, BinaryFiles, LibraryItem } from "../types";
import type { ImportedDataState, LegacyAppState } from "./types";

type RestoredAppState = Omit<
  AppState,
  "offsetTop" | "offsetLeft" | "width" | "height"
>;

const MAX_LINEAR_PX = 75_000;

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  return typeof value === "object" && value !== null && !Array.isArray(value);
};

const isRestorableElementCandidate = (
  element: unknown,
): element is ExcalidrawElement => {
  return isPlainObject(element) && typeof element.type === "string";
};

const restoreIdRecord = <T extends Record<string, unknown>>(
  value: unknown,
): T => {
  return isPlainObject(value) ? (value as T) : ({} as T);
};

const sanitizeFiniteNumber = (value: unknown, fallback: number): number => {
  if (!isFiniteNumber(value)) {
    return fallback;
  }
  return value === 0 ? 0 : value;
};

const sanitizePositiveFiniteNumber = (
  value: unknown,
  fallback: number,
): number => {
  return isFiniteNumber(value) && value > 0 ? value : fallback;
};

const restoreImageCrop = (
  crop: ExcalidrawImageElement["crop"],
): ExcalidrawImageElement["crop"] => {
  if (!crop || typeof crop !== "object" || Array.isArray(crop)) {
    return null;
  }
  return {
    x: sanitizeFiniteNumber(crop.x, 0),
    y: sanitizeFiniteNumber(crop.y, 0),
    width: sanitizeFiniteNumber(crop.width, 0),
    height: sanitizeFiniteNumber(crop.height, 0),
    naturalWidth: sanitizeFiniteNumber(crop.naturalWidth, 0),
    naturalHeight: sanitizeFiniteNumber(crop.naturalHeight, 0),
  };
};

// Last resort fix for extremely large linear elements (lines / arrows), which
// would otherwise freeze the editor while rendering — e.g. a dotted or dashed
// stroke spanning a huge distance generates an enormous dash array.
// https://github.com/excalidraw/excalidraw/issues/11497
const handleOversizedLinearElements = <T extends ExcalidrawLinearElement>(
  element: T,
): T => {
  if (element.width <= MAX_LINEAR_PX && element.height <= MAX_LINEAR_PX) {
    return element;
  }

  const label =
    element.type === "arrow"
      ? `${isElbowArrow(element) ? "elbow" : "simple"} arrow`
      : element.type;

  console.error(
    `Removing extremely large ${label} ${element.id} (width: ${element.width}, height: ${element.height}, x: ${element.x}, y: ${element.y})`,
  );

  return {
    ...element,
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(100, 100)],
    isDeleted: true,
  };
};

const restoreLinearElementPoints = (
  points: unknown,
  width: unknown,
  height: unknown,
): LocalPoint[] => {
  const restoredPoints: LocalPoint[] = [];
  if (Array.isArray(points)) {
    for (let i = 0; i < points.length; i++) {
      const point = points[i];
      if (isValidPoint(point)) {
        restoredPoints.push(
          pointFrom<LocalPoint>(
            sanitizeFiniteNumber(point[0], 0),
            sanitizeFiniteNumber(point[1], 0),
          ),
        );
      }
    }
  }

  return restoredPoints.length < 2
    ? [
        pointFrom<LocalPoint>(0, 0),
        pointFrom<LocalPoint>(
          sanitizeFiniteNumber(width, 0),
          sanitizeFiniteNumber(height, 0),
        ),
      ]
    : restoredPoints;
};

const restoreFreedrawPoints = (
  points: unknown,
  pressures: unknown,
): {
  points: LocalPoint[];
  pressures: number[];
} => {
  if (!Array.isArray(points)) {
    return {
      points: [],
      pressures: [],
    };
  }

  const pressureValues: readonly unknown[] = Array.isArray(pressures)
    ? pressures
    : [];
  const pressureLen = pressureValues.length;
  const restoredPoints: LocalPoint[] = [];
  const restoredPressures: number[] = [];

  for (let i = 0; i < points.length; i++) {
    if (!(i in points)) {
      continue;
    }
    const point = points[i];
    if (isValidPoint(point)) {
      restoredPoints.push(
        pointFrom<LocalPoint>(
          sanitizeFiniteNumber(point[0], 0),
          sanitizeFiniteNumber(point[1], 0),
        ),
      );
      if (i < pressureLen && i in pressureValues) {
        const pressure = pressureValues[i];
        restoredPressures.push(sanitizeFiniteNumber(pressure, 0.5));
      }
    }
  }

  return {
    points: restoredPoints,
    pressures: restoredPressures,
  };
};

export const AllowedExcalidrawActiveTools: Record<
  AppState["activeTool"]["type"],
  boolean
> = {
  selection: true,
  lasso: true,
  text: true,
  rectangle: true,
  diamond: true,
  ellipse: true,
  line: true,
  image: true,
  arrow: true,
  freedraw: true,
  stickynote: true,
  eraser: false,
  custom: true,
  frame: true,
  embeddable: true,
  hand: true,
  laser: false,
  autoshape: false,
  magicframe: false,
  bucketfill: true,
};

export type RestoredDataState = {
  elements: OrderedExcalidrawElement[];
  appState: RestoredAppState;
  files: BinaryFiles;
};

const ALLOWED_STROKE_VARIABILITIES = new Set<StrokeVariability>([
  "constant",
  "variable",
]);

const restoreStrokeVariability = (
  variability: unknown,
  defaultValue: StrokeVariability,
): StrokeVariability => {
  return typeof variability === "string" &&
    ALLOWED_STROKE_VARIABILITIES.has(variability as StrokeVariability)
    ? (variability as StrokeVariability)
    : defaultValue;
};

const getStrokeWidthKey = (strokeWidth: unknown): StrokeWidthKey | null => {
  return isFiniteNumber(strokeWidth)
    ? STROKE_WIDTH_KEYS.find((key) => STROKE_WIDTH[key] === strokeWidth) ?? null
    : null;
};

const restoreFreedrawStrokeOptions = (
  strokeOptions: unknown,
): { variability: StrokeVariability; streamline: number } => {
  const options =
    strokeOptions && typeof strokeOptions === "object"
      ? (strokeOptions as { variability?: unknown; streamline?: unknown })
      : null;

  return {
    variability: restoreStrokeVariability(options?.variability, "variable"),
    streamline: isFiniteNumber(options?.streamline)
      ? options?.streamline
      : DEFAULT_STROKE_STREAMLINE,
  };
};

const getFontFamilyByName = (fontFamilyName: string): FontFamilyValues => {
  if (Object.keys(FONT_FAMILY).includes(fontFamilyName)) {
    return FONT_FAMILY[
      fontFamilyName as keyof typeof FONT_FAMILY
    ] as FontFamilyValues;
  }
  return DEFAULT_FONT_FAMILY;
};

/**
 * Line-height might not be specified either when creating elements
 * programmatically, or when importing old diagrams. For the latter we want to
 * detect the original line height, which will likely differ from our per-font
 * fixed line height we now use, to maintain backward compatibility.
 *
 * Takes the element with the font properties already migrated: a diagram old
 * enough to carry the legacy `font` prop has neither `fontSize` nor
 * `fontFamily`, so detecting off the raw element divides by `undefined`.
 */
const restoreLineHeight = (
  element: ExcalidrawTextElement,
): ExcalidrawTextElement["lineHeight"] => {
  const detected =
    isFiniteNumber(element.height) && element.height > 0
      ? detectLineHeight(element)
      : null;

  return isFiniteNumber(detected) && detected > 0
    ? detected
    : getLineHeight(element.fontFamily);
};

const repairBinding = <T extends ExcalidrawArrowElement>(
  element: T,
  binding: FixedPointBinding | null,
  getTargetElementsMap: () => Readonly<ElementsMap>,
  /** used for context (arrow bindings) */
  existingElementsMap: Readonly<ElementsMap> | null | undefined,
  startOrEnd: "start" | "end",
): FixedPointBinding | null => {
  try {
    if (!binding || !isPlainObject(binding)) {
      return null;
    }

    // ---------------------------------------------------------------------------
    // elbow arrows
    // ---------------------------------------------------------------------------

    if (isElbowArrow(element)) {
      const fixedPointBinding:
        | ExcalidrawElbowArrowElement["startBinding"]
        | ExcalidrawElbowArrowElement["endBinding"] = {
        ...binding,
        fixedPoint: normalizeFixedPoint(binding.fixedPoint),
        mode: binding.mode || "orbit",
      };

      return fixedPointBinding;
    }

    // ---------------------------------------------------------------------------
    // simple arrows
    // ---------------------------------------------------------------------------

    // binding schema v2
    // ---------------------------------------------------------------------------

    if (binding.mode) {
      // if latest binding schema, don't check if binding.elementId exists
      // (it's done in a separate pass)
      if (binding.elementId) {
        return {
          elementId: binding.elementId,
          mode: binding.mode,
          fixedPoint: normalizeFixedPoint(binding.fixedPoint),
        } as FixedPointBinding | null;
      }
      return null;
    }

    // binding schema v1 (legacy) -> attempt to migrate to v2
    // ---------------------------------------------------------------------------

    const targetElementsMap = getTargetElementsMap();
    const targetBoundElement = targetElementsMap.get(binding.elementId) as
      | ExcalidrawBindableElement
      | undefined;
    const boundElement =
      targetBoundElement ||
      (existingElementsMap?.get(binding.elementId) as
        | ExcalidrawBindableElement
        | undefined);
    const elementsMap = targetBoundElement
      ? targetElementsMap
      : existingElementsMap;

    // migrating legacy focus point bindings
    if (boundElement && elementsMap) {
      const p = LinearElementEditor.getPointAtIndexGlobalCoordinates(
        element,
        startOrEnd === "start" ? 0 : element.points.length - 1,
        elementsMap,
      );
      const mode = isPointInElement(p, boundElement, elementsMap)
        ? "inside"
        : "orbit";

      if (!isNonDeletedElement(element)) {
        console.error("[NONDELETED][INVARIANT] Restoring a deleted element");
      }

      const safeElement = {
        ...element,
        startBinding: element.startBinding?.elementId
          ? {
              ...element.startBinding,
              mode,
              fixedPoint: normalizeFixedPoint(element.startBinding.fixedPoint),
            }
          : null,
        endBinding: element.endBinding?.elementId
          ? {
              ...element.endBinding,
              mode,
              fixedPoint: normalizeFixedPoint(element.endBinding.fixedPoint),
            }
          : null,
      };
      const focusPoint =
        mode === "inside"
          ? p
          : projectFixedPointOntoDiagonal(
              safeElement,
              p,
              boundElement,
              startOrEnd,
              elementsMap,
              DEFAULT_ZOOM,
            ) || p;
      const { fixedPoint } = calculateFixedPointForNonElbowArrowBinding(
        safeElement as NonDeleted<ExcalidrawArrowElement>,
        boundElement as NonDeleted<ExcalidrawBindableElement>,
        startOrEnd,
        elementsMap,
        focusPoint,
      );

      return {
        mode,
        elementId: binding.elementId,
        fixedPoint,
      };
    }

    console.error(
      `Could not repair binding for element "${boundElement?.id}" out of (${elementsMap?.size}) elements`,
    );
  } catch (error) {
    console.error("Error repairing binding:", error);
  }

  return null;
};

const EMPTY_RESTORE_EXTRA = Object.freeze({}) as Record<string, never>;

const restoreElementWithProperties = <
  T extends Required<Omit<ExcalidrawElement, "customData">> & {
    customData?: ExcalidrawElement["customData"];
    /** @deprecated */
    boundElementIds?: readonly ExcalidrawElement["id"][];
    /** @deprecated */
    strokeSharpness?: StrokeRoundness;
    /** @deprecated `movePoints()` option wrongly persisted on linear elements */
    moveMidPointsWithElement?: boolean | null;
  },
  K extends Pick<T, keyof Omit<Required<T>, keyof ExcalidrawElement>>,
>(
  element: T,
  extra: Pick<
    T,
    // This extra Pick<T, keyof K> ensure no excess properties are passed.
    // @ts-ignore TS complains here but type checks the call sites fine.
    keyof K
  > &
    Partial<Pick<ExcalidrawElement, "type" | "x" | "y" | "customData">>,
): T => {
  const isEmptyExtra = extra === EMPTY_RESTORE_EXTRA;

  let dimX = sanitizeFiniteNumber(
    isEmptyExtra ? element.x : extra.x ?? element.x,
    0,
  );
  let dimY = sanitizeFiniteNumber(
    isEmptyExtra ? element.y : extra.y ?? element.y,
    0,
  );
  let dimWidth = sanitizeFiniteNumber(element.width, 0);
  let dimHeight = sanitizeFiniteNumber(element.height, 0);
  if (dimWidth < 0) {
    dimWidth = -dimWidth;
    dimX = sanitizeFiniteNumber(dimX - dimWidth, 0);
  }
  if (dimHeight < 0) {
    dimHeight = -dimHeight;
    dimY = sanitizeFiniteNumber(dimY - dimHeight, 0);
  }

  const finalX =
    !isEmptyExtra && "x" in extra
      ? extra.x === undefined
        ? dimX
        : sanitizeFiniteNumber(extra.x, 0)
      : dimX;
  const finalY =
    !isEmptyExtra && "y" in extra
      ? extra.y === undefined
        ? dimY
        : sanitizeFiniteNumber(extra.y, 0)
      : dimY;

  const groupIds: string[] = [];
  if (Array.isArray(element.groupIds)) {
    const rawGroupIds = element.groupIds;
    for (let i = 0; i < rawGroupIds.length; i++) {
      const id = rawGroupIds[i];
      if (typeof id === "string") {
        groupIds.push(id);
      }
    }
  }

  const boundElements: Mutable<
    NonNullable<ExcalidrawElement["boundElements"]>
  > = [];
  if (Array.isArray(element.boundElementIds)) {
    const rawIds = element.boundElementIds;
    for (let i = 0; i < rawIds.length; i++) {
      const id = rawIds[i];
      if (typeof id === "string" && id) {
        boundElements.push({ type: "arrow", id });
      }
    }
  } else if (Array.isArray(element.boundElements)) {
    const rawBound = element.boundElements;
    for (let i = 0; i < rawBound.length; i++) {
      const binding = rawBound[i];
      if (
        binding &&
        typeof binding === "object" &&
        typeof binding.id === "string" &&
        binding.id &&
        (binding.type === "arrow" || binding.type === "text")
      ) {
        boundElements.push(binding);
      }
    }
  }

  const hasCustomData =
    "customData" in element || (!isEmptyExtra && "customData" in extra);

  const ret = {
    // spread the original element properties to not lose unknown ones
    // for forward-compatibility
    ...element,
    type: (!isEmptyExtra && extra.type) || element.type,
    // all elements must have version > 0 so getSceneVersion() will pick up
    // newly added elements
    version: sanitizePositiveFiniteNumber(element.version, 1),
    versionNonce: sanitizeFiniteNumber(element.versionNonce, 0),
    index: element.index ?? null,
    isDeleted: element.isDeleted ?? false,
    id: typeof element.id === "string" && element.id ? element.id : randomId(),
    fillStyle: element.fillStyle || DEFAULT_ELEMENT_PROPS.fillStyle,
    strokeWidth: sanitizePositiveFiniteNumber(
      element.strokeWidth,
      DEFAULT_ELEMENT_PROPS.strokeWidth,
    ),
    strokeStyle: element.strokeStyle ?? DEFAULT_ELEMENT_PROPS.strokeStyle,
    roughness: sanitizeFiniteNumber(
      element.roughness,
      DEFAULT_ELEMENT_PROPS.roughness,
    ),
    opacity: sanitizeFiniteNumber(
      element.opacity,
      DEFAULT_ELEMENT_PROPS.opacity,
    ),
    angle: sanitizeFiniteNumber(element.angle, 0) as Radians,
    x: finalX,
    y: finalY,
    strokeColor: element.strokeColor || DEFAULT_ELEMENT_PROPS.strokeColor,
    backgroundColor:
      element.backgroundColor || DEFAULT_ELEMENT_PROPS.backgroundColor,
    width: dimWidth,
    height: dimHeight,
    seed: sanitizeFiniteNumber(element.seed, 1),
    groupIds,
    frameId: element.frameId ?? null,
    roundness: element.roundness
      ? element.roundness
      : element.strokeSharpness === "round"
      ? {
          // for old elements that would now use adaptive radius algo,
          // use legacy algo instead
          type: isUsingAdaptiveRadius(element.type)
            ? ROUNDNESS.LEGACY
            : ROUNDNESS.PROPORTIONAL_RADIUS,
        }
      : null,
    boundElements,
    updated: isFiniteNumber(element.updated)
      ? element.updated === 0
        ? 0
        : element.updated
      : getUpdatedTimestamp(),
    created: isFiniteNumber(element.created)
      ? element.created === 0
        ? 0
        : element.created
      : null,
    link:
      typeof element.link === "string" && element.link
        ? normalizeLink(element.link)
        : null,
    locked: element.locked ?? false,
    ...(hasCustomData
      ? {
          customData:
            !isEmptyExtra && "customData" in extra
              ? extra.customData
              : element.customData,
        }
      : null),
    ...(isEmptyExtra ? null : extra),
  } as unknown as T & {
    strokeSharpness?: unknown;
    boundElementIds?: unknown;
    moveMidPointsWithElement?: unknown;
  };

  if (!isEmptyExtra) {
    if ("x" in extra) {
      (ret as Mutable<ExcalidrawElement>).x = finalX;
    }
    if ("y" in extra) {
      (ret as Mutable<ExcalidrawElement>).y = finalY;
    }
  }

  // strip legacy props only when present to avoid V8 dictionary-mode deopt
  if ("strokeSharpness" in ret) {
    delete ret.strokeSharpness;
  }
  if ("boundElementIds" in ret) {
    delete ret.boundElementIds;
  }
  // not an element prop, but used to leak onto linear elements
  if ("moveMidPointsWithElement" in ret) {
    delete ret.moveMidPointsWithElement;
  }

  return ret;
};

const restoreElementInternal = (
  /** element to be restored */
  element: Exclude<ExcalidrawElement, ExcalidrawSelectionElement>,
  /** lazy getter for all elements to be restored (only needed for legacy v1 arrows) */
  getTargetElementsMap: () => Readonly<ElementsMap>,
  /** used for additional context */
  existingElementsMap: Readonly<ElementsMap> | null | undefined,
  opts?: {
    deleteInvisibleElements?: boolean;
  },
): typeof element | null => {
  if (!isRestorableElementCandidate(element)) {
    return null;
  }

  switch (element.type) {
    case "text": {
      let fontSize = element.fontSize;
      let fontFamily = element.fontFamily;
      if (
        "font" in element &&
        typeof (element as { font?: unknown }).font === "string"
      ) {
        const [fontPx, _fontFamily]: [string, string] = (
          element as { font: string }
        ).font.split(" ") as [string, string];
        fontSize = parseFloat(fontPx);
        fontFamily = getFontFamilyByName(_fontFamily);
      }
      if (!isFiniteNumber(fontSize) || fontSize <= 0) {
        fontSize = DEFAULT_FONT_SIZE;
      }
      const text = (typeof element.text === "string" && element.text) || "";

      const lineHeight =
        isFiniteNumber(element.lineHeight) && element.lineHeight > 0
          ? element.lineHeight
          : restoreLineHeight({ ...element, fontSize, fontFamily, text });
      let restoredText = restoreElementWithProperties(element, {
        fontSize,
        fontFamily,
        text,
        textAlign: element.textAlign || DEFAULT_TEXT_ALIGN,
        verticalAlign: element.verticalAlign || DEFAULT_VERTICAL_ALIGN,
        containerId: element.containerId ?? null,
        originalText: element.originalText || text,
        autoResize: element.autoResize ?? true,
        lineHeight,
        labelPosition: isFiniteNumber(element.labelPosition)
          ? clamp(element.labelPosition, 0, 1)
          : null,
        // only meaningful for sticky note labels; reconciled against the
        // container in `restoreStickyNotes` once bindings are repaired
        baseFontSize: isFiniteNumber(element.baseFontSize)
          ? normalizeStickyNoteFontSize(element.baseFontSize)
          : null,
      });

      // temp fix: cleanup legacy obsidian-excalidraw attribute on the restored
      // copy only (never mutate caller's input; guard `in` to stay in V8 fast mode)
      if ("rawText" in restoredText) {
        delete (restoredText as Record<string, unknown>).rawText;
      }

      // if empty text, mark as deleted. We keep in array
      // for data integrity purposes (collab etc.)
      if (opts?.deleteInvisibleElements && !text && !restoredText.isDeleted) {
        // TODO: we should not do this since it breaks sync / versioning when we exchange / apply just deltas and restore the elements (deletion isn't recorded)
        restoredText = { ...restoredText, originalText: text, isDeleted: true };
        restoredText = bumpVersion(restoredText);
      }

      return restoredText;
    }
    case "freedraw": {
      const { points, pressures } = restoreFreedrawPoints(
        element.points,
        element.pressures,
      );

      return restoreElementWithProperties(element, {
        points,
        simulatePressure: element.simulatePressure,
        strokeOptions: restoreFreedrawStrokeOptions(element.strokeOptions),
        pressures,
      });
    }
    case "image":
      return restoreElementWithProperties(element, {
        status: element.status || "pending",
        fileId: element.fileId,
        scale:
          Array.isArray(element.scale) &&
          element.scale.length === 2 &&
          (element.scale[0] === 1 || element.scale[0] === -1) &&
          (element.scale[1] === 1 || element.scale[1] === -1)
            ? element.scale
            : [1, 1],
        crop: restoreImageCrop(element.crop),
      });
    case "line":
    // @ts-ignore LEGACY type
    // eslint-disable-next-line no-fallthrough
    case "draw":
      const startArrowhead = normalizeArrowhead(element.startArrowhead);
      const endArrowhead = normalizeArrowhead(element.endArrowhead);
      let x = sanitizeFiniteNumber(element.x, 0);
      let y = sanitizeFiniteNumber(element.y, 0);
      let points = restoreLinearElementPoints(
        element.points,
        element.width,
        element.height,
      );

      if (points[0][0] !== 0 || points[0][1] !== 0) {
        ({ points, x, y } =
          LinearElementEditor.getNormalizeElementPointsAndCoords({
            ...element,
            points,
            x,
            y,
          } as ExcalidrawLinearElement));
        x = sanitizeFiniteNumber(x, 0);
        y = sanitizeFiniteNumber(y, 0);
      }

      const restoredLine = restoreElementWithProperties(element, {
        type: "line",
        startBinding: null,
        endBinding: null,
        startArrowhead,
        endArrowhead,
        points,
        x,
        y,
        ...(isLineElement(element)
          ? {
              polygon: isValidPolygon(points)
                ? element.polygon ?? false
                : false,
            }
          : {}),
        ...getSizeFromPoints(points),
      });

      return handleOversizedLinearElements(restoredLine);
    case "arrow": {
      const startArrowhead = normalizeArrowhead(element.startArrowhead);
      const endArrowhead =
        element.endArrowhead === undefined
          ? "arrow"
          : normalizeArrowhead(element.endArrowhead);
      const x = sanitizeFiniteNumber(element.x, 0);
      const y = sanitizeFiniteNumber(element.y, 0);
      const points = restoreLinearElementPoints(
        element.points,
        element.width,
        element.height,
      );
      const hasAnyBinding = Boolean(element.startBinding || element.endBinding);
      const elementWithRestoredPoints = hasAnyBinding
        ? ({
            ...element,
            points,
            x,
            y,
            angle: sanitizeFiniteNumber(element.angle, 0) as Radians,
          } as ExcalidrawArrowElement)
        : null;

      const base = {
        type: element.type,
        startBinding: elementWithRestoredPoints
          ? repairBinding(
              elementWithRestoredPoints,
              element.startBinding,
              getTargetElementsMap,
              existingElementsMap,
              "start",
            )
          : null,
        endBinding: elementWithRestoredPoints
          ? repairBinding(
              elementWithRestoredPoints,
              element.endBinding,
              getTargetElementsMap,
              existingElementsMap,
              "end",
            )
          : null,
        startArrowhead,
        endArrowhead,
        points,
        x,
        y,
        elbowed: (element as ExcalidrawArrowElement).elbowed,
        ...getSizeFromPoints(points),
      };

      // TODO: Separate arrow from linear element
      const restoredElement = isElbowArrow(element)
        ? restoreElementWithProperties(element as ExcalidrawElbowArrowElement, {
            ...base,
            elbowed: true,
            fixedSegments:
              Array.isArray(element.fixedSegments) &&
              element.fixedSegments.length &&
              base.points.length >= 4
                ? element.fixedSegments
                : null,
            startIsSpecial: element.startIsSpecial,
            endIsSpecial: element.endIsSpecial,
          })
        : restoreElementWithProperties(element as ExcalidrawArrowElement, base);

      const firstPoint = restoredElement.points[0];
      if (firstPoint && (firstPoint[0] !== 0 || firstPoint[1] !== 0)) {
        const normalizedCoords =
          LinearElementEditor.getNormalizeElementPointsAndCoords(
            restoredElement,
          );
        const normalizedRestoredElement = {
          ...restoredElement,
          ...normalizedCoords,
          x: sanitizeFiniteNumber(normalizedCoords.x, 0),
          y: sanitizeFiniteNumber(normalizedCoords.y, 0),
        };
        return handleOversizedLinearElements(normalizedRestoredElement);
      }

      return handleOversizedLinearElements(restoredElement);
    }

    // generic elements
    case "ellipse":
    case "rectangle":
    case "diamond":
    case "iframe":
    case "embeddable":
      return restoreElementWithProperties(element, EMPTY_RESTORE_EXTRA);
    case "stickynote": {
      const legacyMaxHeight = (
        element as typeof element & { maxHeight?: number }
      ).maxHeight;
      const sanitizedHeight = Math.abs(sanitizeFiniteNumber(element.height, 0));
      const rawBaseHeight =
        element.baseHeight ?? legacyMaxHeight ?? sanitizedHeight;
      const baseHeight = isFiniteNumber(rawBaseHeight)
        ? rawBaseHeight === 0
          ? 0
          : rawBaseHeight
        : sanitizedHeight;
      return normalizeStickyNote(
        restoreElementWithProperties(element, {
          baseHeight,
        }),
      );
    }
    case "magicframe":
    case "frame":
      return restoreElementWithProperties(element, {
        name: element.name ?? null,
      });

    // Don't use default case so as to catch a missing an element type case.
    // We also don't want to throw, but instead return void so we filter
    // out these unsupported elements from the restored array.
  }
  return null;
};

export const restoreElement = (
  /** element to be restored */
  element: Exclude<ExcalidrawElement, ExcalidrawSelectionElement>,
  /** all elements to be restored */
  targetElementsMap: Readonly<ElementsMap>,
  /** used for additional context */
  existingElementsMap: Readonly<ElementsMap> | null | undefined,
  opts?: {
    deleteInvisibleElements?: boolean;
  },
): typeof element | null =>
  restoreElementInternal(
    element,
    () => targetElementsMap,
    existingElementsMap,
    opts,
  );

/**
 * Repairs container element's boundElements array by removing duplicates and
 * fixing containerId of bound elements if not present. Also removes any
 * bound elements that do not exist in the elements array.
 *
 * NOTE mutates elements.
 */
const repairContainerElement = (
  container: Mutable<ExcalidrawElement>,
  elementsMap: Map<string, Mutable<ExcalidrawElement>>,
) => {
  if (container.boundElements) {
    // copy because we're not cloning on restore, and we don't want to mutate upstream
    const boundElements = container.boundElements.slice();

    // dedupe bindings & fix boundElement.containerId if not set already
    const boundIds = new Set<ExcalidrawElement["id"]>();
    let hasBoundText = false;
    container.boundElements = boundElements.reduce(
      (
        acc: Mutable<NonNullable<ExcalidrawElement["boundElements"]>>,
        binding,
      ) => {
        const boundElement = elementsMap.get(binding.id);
        if (
          boundElement &&
          boundElement.id !== container.id &&
          !boundIds.has(binding.id)
        ) {
          if (container.isDeleted || boundElement.isDeleted) {
            return acc;
          }

          if (binding.type === "text") {
            if (
              hasBoundText ||
              !isTextBindableContainer(container, true) ||
              !isTextElement(boundElement) ||
              (boundElement.containerId &&
                boundElement.containerId !== container.id)
            ) {
              return acc;
            }
            hasBoundText = true;
            boundIds.add(binding.id);
            acc.push(binding);

            if (
              // being slightly conservative here, preserving existing containerId
              // if defined, lest boundElements is stale
              !boundElement.containerId
            ) {
              (boundElement as Mutable<typeof boundElement>).containerId =
                container.id;
            }
          } else if (binding.type === "arrow") {
            if (
              !isBindableElement(container, true) ||
              !isArrowElement(boundElement) ||
              (boundElement.startBinding?.elementId !== container.id &&
                boundElement.endBinding?.elementId !== container.id)
            ) {
              return acc;
            }
            boundIds.add(binding.id);
            acc.push(binding);
          }
        }
        return acc;
      },
      [],
    );
  }
};

/**
 * Repairs target bound element's container's boundElements array,
 * or removes containerId if container does not exist or cannot host bound text.
 *
 * NOTE mutates elements.
 */
const repairBoundElement = (
  boundElement: Mutable<ExcalidrawTextElement>,
  elementsMap: Map<string, Mutable<ExcalidrawElement>>,
) => {
  const container = boundElement.containerId
    ? elementsMap.get(boundElement.containerId)
    : null;

  if (
    !container ||
    container.id === boundElement.id ||
    !isTextBindableContainer(container, true) ||
    (!boundElement.isDeleted && container.isDeleted)
  ) {
    boundElement.containerId = null;
    if (boundElement.boundElements?.length) {
      repairContainerElement(boundElement, elementsMap);
    }
    return;
  }

  if (boundElement.isDeleted) {
    if (boundElement.boundElements?.length) {
      boundElement.boundElements = [];
    }
    (boundElement as Mutable<typeof boundElement>).angle = (
      isArrowElement(container) ? 0 : container.angle ?? 0
    ) as Radians;
    return;
  }

  const existingLiveBoundText = container.boundElements?.find((binding) => {
    if (binding.type !== "text" || binding.id === boundElement.id) {
      return false;
    }
    const other = elementsMap.get(binding.id);
    return Boolean(
      other &&
        !other.isDeleted &&
        isTextElement(other) &&
        other.containerId === container.id,
    );
  });

  if (existingLiveBoundText) {
    boundElement.containerId = null;
    if (boundElement.boundElements?.length) {
      repairContainerElement(boundElement, elementsMap);
    }
    return;
  }

  (boundElement as Mutable<typeof boundElement>).angle = (
    isArrowElement(container) ? 0 : container.angle ?? 0
  ) as Radians;

  if (boundElement.boundElements?.length) {
    boundElement.boundElements = [];
  }

  if (
    !container.boundElements?.some(
      (binding) => binding.type === "text" && binding.id === boundElement.id,
    )
  ) {
    // copy because we're not cloning on restore, and we don't want to mutate upstream
    const boundElements = (container.boundElements || []).slice();
    boundElements.push({ type: "text", id: boundElement.id });
    container.boundElements = boundElements;
  }
};

/**
 * Places bound text directly after its container while preserving the
 * container's fractional index.
 *
 * NOTE mutates indices of reordered bound text elements.
 */
const repairBoundTextElementOrder = (
  elements: readonly ExcalidrawElement[],
) => {
  const normalizedElements = normalizeBoundElementsOrder(elements);
  if (normalizedElements === elements) {
    return elements;
  }

  const originalPositions = new Map<string, number>();
  for (let i = 0; i < elements.length; i++) {
    originalPositions.set(elements[i].id, i);
  }
  const reorderedBoundTextElements: ExcalidrawElement[] = [];
  for (let i = 0; i < normalizedElements.length; i++) {
    const element = normalizedElements[i];
    if (
      isTextElement(element) &&
      element.containerId &&
      originalPositions.get(element.id) !== i
    ) {
      reorderedBoundTextElements.push(element);
    }
  }

  return reorderedBoundTextElements.length
    ? syncMovedIndices(
        normalizedElements,
        arrayToMap(reorderedBoundTextElements),
      )
    : normalizedElements;
};

/**
 * Remove an element's frameId if its containing frame is non-existent
 *
 * NOTE mutates elements.
 */
const repairFrameMembership = (
  element: Mutable<ExcalidrawElement>,
  elementsMap: Map<string, Mutable<ExcalidrawElement>>,
) => {
  if (element.frameId) {
    const containingFrame = elementsMap.get(element.frameId);

    if (
      !containingFrame ||
      !isFrameLikeElement(containingFrame) ||
      containingFrame.id === element.id ||
      isFrameLikeElement(element) ||
      (!element.isDeleted && containingFrame.isDeleted)
    ) {
      element.frameId = null;
    }
  }
};

/**
 * Sticky note invariants that need both halves of the pair present, so they
 * run after binding repair. Mutates elements (like the repair helpers).
 * - a label's `baseFontSize` is meaningful only while bound to a sticky note:
 *   seeded from `fontSize` when missing, cleared everywhere else
 * - a sticky label's stroke is never transparent (it is the visible text)
 * - a note's stroke — its ink, which the footer paints with — equals its label's
 * - with `refreshDimensions`, the note and its label are refitted together
 */
const restoreStickyNotes = (
  elements: readonly ExcalidrawElement[],
  elementsMap: ElementsMap,
  opts: { refreshDimensions: boolean },
) => {
  for (const element of elements) {
    if (!isTextElement(element) || element.isDeleted) {
      continue;
    }
    if (isStickyNoteBoundText(element, elementsMap)) {
      const container = elementsMap.get(element.containerId!);
      // one ink per note: a transparent label takes the note's color;
      // otherwise the label — the visible text — wins over a note that
      // drifted (edit-mode coloring on older builds)
      const strokeColor = normalizeStickyNoteStrokeColor(
        isTransparent(element.strokeColor)
          ? container?.strokeColor
          : element.strokeColor,
      );
      Object.assign(element, {
        baseFontSize: normalizeStickyNoteFontSize(
          element.baseFontSize ?? element.fontSize,
        ),
        strokeColor,
      });
      if (container && container.strokeColor !== strokeColor) {
        Object.assign(container, { strokeColor });
      }
    } else if (element.baseFontSize != null) {
      Object.assign(element, { baseFontSize: null });
    }
  }

  if (opts.refreshDimensions) {
    for (const element of elements) {
      if (!isStickyNoteElement(element) || element.isDeleted) {
        continue;
      }
      const textElement = getBoundTextElement(element, elementsMap);
      const layout = getStickyNoteLayout(element, textElement);
      Object.assign(element, layout.container);
      if (textElement && layout.text) {
        Object.assign(textElement, layout.text);
      }
    }
  }
};

export const restoreElements = <T extends ExcalidrawElement>(
  targetElements: readonly T[] | undefined | null,
  /** used for additional context (e.g. repairing arrow bindings) */
  existingElements: Readonly<ElementsMapOrArray> | null | undefined,
  opts?:
    | {
        refreshDimensions?: boolean;
        repairBindings?: boolean;
        deleteInvisibleElements?: boolean;
      }
    | undefined,
): CombineBrandsIfNeeded<T, OrderedExcalidrawElement> => {
  const validCandidates: ExcalidrawElement[] = [];
  if (Array.isArray(targetElements)) {
    for (let i = 0; i < targetElements.length; i++) {
      const el = targetElements[i];
      if (isRestorableElementCandidate(el)) {
        validCandidates.push(el);
      }
    }
  }
  // used to detect duplicate top-level element ids
  const existingIds = new Set<string>();
  let targetElementsMap: ElementsMap | null = null;
  const getTargetElementsMap = (): Readonly<ElementsMap> =>
    (targetElementsMap ??= arrayToMap(validCandidates));
  const existingElementsMap =
    existingElements instanceof Map
      ? existingElements
      : Array.isArray(existingElements)
      ? arrayToMap(existingElements.filter(isRestorableElementCandidate))
      : null;

  const restoreElementOpts = opts?.deleteInvisibleElements
    ? { deleteInvisibleElements: true }
    : undefined;
  const migratedList: ExcalidrawElement[] = [];
  for (let i = 0; i < validCandidates.length; i++) {
    const element = validCandidates[i];
    // filtering out selection, which is legacy, no longer kept in elements,
    // and causing issues if retained
    if (element.type === "selection") {
      continue;
    }
    let migratedElement: ExcalidrawElement | null;
    try {
      migratedElement = restoreElementInternal(
        element,
        getTargetElementsMap,
        existingElementsMap,
        restoreElementOpts,
      );
    } catch (error) {
      console.error("Error restoring element:", error);
      migratedElement = null;
    }
    if (migratedElement) {
      const localElement = existingElementsMap?.get(migratedElement.id);

      const shouldMarkAsDeleted =
        opts?.deleteInvisibleElements &&
        !migratedElement.isDeleted &&
        isInvisiblySmallElement(migratedElement);

      if (shouldMarkAsDeleted) {
        migratedElement = bumpVersion(migratedElement, localElement?.version);
        migratedElement = { ...migratedElement, isDeleted: true };
      }

      if (existingIds.has(migratedElement.id)) {
        migratedElement = { ...migratedElement, id: randomId() };
      }
      existingIds.add(migratedElement.id);

      migratedList.push(migratedElement);
    }
  }

  const restoredElements = syncInvalidIndices(migratedList);

  if (!opts?.repairBindings) {
    return restoredElements as CombineBrandsIfNeeded<
      T,
      OrderedExcalidrawElement
    >;
  }

  // repair binding. Mutates elements.
  // Pass 1 repairs container `boundElements` before Pass 2 clears orphaned
  // `containerId`s so stale live containers cannot hijack text detached from
  // a soft-deleted container regardless of element array order.
  const restoredElementsMap = arrayToMap(restoredElements);
  for (const element of restoredElements) {
    if (
      !(isTextElement(element) && element.containerId) &&
      element.boundElements
    ) {
      repairContainerElement(element, restoredElementsMap);
    }
  }

  for (const element of restoredElements) {
    if (element.frameId) {
      repairFrameMembership(element, restoredElementsMap);
    }

    if (isTextElement(element) && element.containerId) {
      repairBoundElement(element, restoredElementsMap);
    }

    if (
      opts.refreshDimensions &&
      isTextElement(element) &&
      // sticky labels are refitted together with their note below
      !isStickyNoteBoundText(element, restoredElementsMap)
    ) {
      Object.assign(
        element,
        refreshTextDimensions(
          element,
          getContainerElement(element, restoredElementsMap),
          restoredElementsMap,
        ),
      );
    }
  }

  // Pass 3: validate linear-element bindings after Pass 2 finalizes text
  // containerIds, and backfill missing arrow entries onto live bindable targets.
  const ensureArrowBoundOnTarget = (
    target: Mutable<ExcalidrawElement>,
    arrowId: ExcalidrawElement["id"],
  ) => {
    if (
      !target.boundElements?.some(
        (binding) => binding.type === "arrow" && binding.id === arrowId,
      )
    ) {
      const boundElements = (target.boundElements || []).slice();
      boundElements.push({ type: "arrow", id: arrowId });
      target.boundElements = boundElements;
    }
  };

  for (const element of restoredElements) {
    if (isLinearElement(element)) {
      if (element.startBinding) {
        const startTarget = restoredElementsMap.get(
          element.startBinding.elementId,
        );
        if (
          !isArrowElement(element) ||
          !startTarget ||
          startTarget.id === element.id ||
          !isBindableElement(startTarget, true) ||
          (!element.isDeleted && startTarget.isDeleted)
        ) {
          (element as Mutable<ExcalidrawLinearElement>).startBinding = null;
        } else if (!element.isDeleted && !startTarget.isDeleted) {
          ensureArrowBoundOnTarget(startTarget, element.id);
        }
      }
      if (element.endBinding) {
        const endTarget = restoredElementsMap.get(element.endBinding.elementId);
        if (
          !isArrowElement(element) ||
          !endTarget ||
          endTarget.id === element.id ||
          !isBindableElement(endTarget, true) ||
          (!element.isDeleted && endTarget.isDeleted)
        ) {
          (element as Mutable<ExcalidrawLinearElement>).endBinding = null;
        } else if (!element.isDeleted && !endTarget.isDeleted) {
          ensureArrowBoundOnTarget(endTarget, element.id);
        }
      }
    }
  }

  restoreStickyNotes(restoredElements, restoredElementsMap, {
    refreshDimensions: !!opts.refreshDimensions,
  });

  const repairedElements = repairBoundTextElementOrder(restoredElements);

  // NOTE (mtolmacs): Temporary fix for invalid/self-bound elbow arrows
  // Need to iterate again so we have attached text nodes in elementsMap
  return repairedElements.map((element) => {
    if (
      isElbowArrow(element) &&
      !isArrowBoundToElement(element) &&
      !validateElbowPoints(element.points)
    ) {
      return {
        ...element,
        ...updateElbowArrowPoints(
          element,
          restoredElementsMap as NonDeletedSceneElementsMap,
          {
            points: [
              pointFrom<LocalPoint>(0, 0),
              element.points[element.points.length - 1],
            ],
          },
        ),
        index: element.index,
      };
    }

    if (
      isElbowArrow(element) &&
      element.startBinding &&
      element.endBinding &&
      element.startBinding.elementId === element.endBinding.elementId &&
      element.points.length > 1 &&
      element.points.some(
        ([rx, ry]) => Math.abs(rx) > 1e6 || Math.abs(ry) > 1e6,
      )
    ) {
      console.error("Fixing self-bound elbow arrow", element.id);
      const boundElement = restoredElementsMap.get(
        element.startBinding.elementId,
      );
      if (!boundElement) {
        console.error(
          "Bound element not found",
          element.startBinding.elementId,
        );
        return element;
      }

      return {
        ...element,
        x: boundElement.x + boundElement.width / 2,
        y: boundElement.y - 5,
        width: boundElement.width,
        height: boundElement.height,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(0, -10),
          pointFrom<LocalPoint>(boundElement.width / 2 + 5, -10),
          pointFrom<LocalPoint>(
            boundElement.width / 2 + 5,
            boundElement.height / 2 + 5,
          ),
        ],
      };
    }

    return element;
  }) as CombineBrandsIfNeeded<T, OrderedExcalidrawElement>;
};

/**
 * When replacing elements that may exist locally, this bumps their versions
 * to the local version + 1. Mainly for later reconciliation to work properly.
 *
 * See https://github.com/excalidraw/excalidraw/issues/3795
 *
 * Generally use this on editor boundaries (importing from file etc.), though
 * it does not apply universally (e.g. we don't want to do this for collab
 * updates).
 */
export const bumpElementVersions = <T extends ExcalidrawElement>(
  targetElements: readonly T[],
  localElements: Readonly<ElementsMapOrArray> | null | undefined,
) => {
  const localElementsMap = localElements ? arrayToMap(localElements) : null;

  return targetElements.map((element) => {
    const localElement = localElementsMap?.get(element.id);

    if (
      localElement &&
      (localElement.version > element.version ||
        // same versions but different versionNonce means different edits
        // (this often means the element was bumped during restore e.g. due
        // to re-indexing, and the original element was modified elsewhere
        // and supplied as localElements)
        (localElement.version === element.version &&
          localElement.versionNonce !== element.versionNonce))
    ) {
      return bumpVersion(element, localElement.version);
    }
    return element;
  });
};

const coalesceAppStateValue = <
  T extends keyof ReturnType<typeof getDefaultAppState>,
>(
  key: T,
  appState: Exclude<ImportedDataState["appState"], null | undefined>,
  defaultAppState: ReturnType<typeof getDefaultAppState>,
) => {
  const value = appState[key];
  // NOTE the value! assertion is needed in TS 4.5.5 (fixed in newer versions)
  return value !== undefined ? value! : defaultAppState[key];
};

const LegacyAppStateMigrations: {
  [K in keyof LegacyAppState]: (
    ImportedDataState: Exclude<ImportedDataState["appState"], null | undefined>,
    defaultAppState: ReturnType<typeof getDefaultAppState>,
  ) => [LegacyAppState[K][1], AppState[LegacyAppState[K][1]]];
} = {
  isSidebarDocked: (appState, defaultAppState) => {
    return [
      "defaultSidebarDockedPreference",
      appState.isSidebarDocked ??
        coalesceAppStateValue(
          "defaultSidebarDockedPreference",
          appState,
          defaultAppState,
        ),
    ];
  },
};

const restoreColorTopPicksList = (value: unknown): readonly string[] | null => {
  if (!Array.isArray(value)) {
    return null;
  }
  // keyed by normalized color value so notation variants (`#fff` vs
  // `#ffffff` vs `white`) dedupe, while the value keeps the original
  // notation — normalizing the output would break e.g. `transparent`
  // (→ `#00000000`), which the picker matches by literal value
  const colors = new Map<string, string>();
  for (const color of value) {
    if (typeof color !== "string") {
      continue;
    }
    const normalized = colorToHex(color) ?? color.toLowerCase();
    if (!colors.has(normalized)) {
      colors.set(normalized, color);
    }
    // the strip layout fits exactly this many slots — longer lists (hostile
    // or hand-edited storage) would overflow the properties island
    if (colors.size >= COLOR_TOP_PICKS_SLOTS) {
      break;
    }
  }
  return colors.size ? [...colors.values()] : null;
};

const restoreFontTopPicks = (
  value: unknown,
): readonly FontFamilyValues[] | null => {
  if (!Array.isArray(value)) {
    return null;
  }
  const fontFamilies = new Set<FontFamilyValues>();
  for (const fontFamily of value) {
    const metadata =
      typeof fontFamily === "number" ? FONT_METADATA[fontFamily] : undefined;
    // only families the font picker lists (no internal or fallback fonts)
    if (!metadata || metadata.private || metadata.fallback) {
      continue;
    }
    fontFamilies.add(fontFamily as FontFamilyValues);
    if (fontFamilies.size >= FONT_TOP_PICKS_SLOTS) {
      break;
    }
  }
  return fontFamilies.size ? [...fontFamilies] : null;
};

export const restoreAppState = (
  appState: ImportedDataState["appState"],
  localAppState: Partial<AppState> | null | undefined,
): RestoredAppState => {
  const safeAppState: Exclude<ImportedDataState["appState"], null | undefined> =
    isPlainObject(appState)
      ? (appState as Exclude<ImportedDataState["appState"], null | undefined>)
      : {};
  const safeLocalAppState: Partial<AppState> | null = isPlainObject(
    localAppState,
  )
    ? (localAppState as Partial<AppState>)
    : null;
  const defaultAppState = getDefaultAppState();
  const nextAppState = {} as typeof defaultAppState;
  const nextAppStateRecord = nextAppState as unknown as Record<string, unknown>;

  // first, migrate all legacy AppState properties to new ones. We do it
  // in one go before migrate the rest of the properties in case the new ones
  // depend on checking any other key (i.e. they are coupled)
  for (const legacyKey of Object.keys(
    LegacyAppStateMigrations,
  ) as (keyof typeof LegacyAppStateMigrations)[]) {
    if (Object.prototype.hasOwnProperty.call(safeAppState, legacyKey)) {
      const [nextKey, nextValue] = LegacyAppStateMigrations[legacyKey](
        safeAppState,
        defaultAppState,
      );
      nextAppStateRecord[nextKey] = nextValue;
    }
  }

  for (const [key, defaultValue] of Object.entries(defaultAppState) as [
    keyof typeof defaultAppState,
    unknown,
  ][]) {
    // if AppState contains a legacy key, prefer that one and migrate its
    // value to the new one
    const suppliedValue = safeAppState[key];

    const localValue = safeLocalAppState ? safeLocalAppState[key] : undefined;
    nextAppStateRecord[key] =
      suppliedValue !== undefined
        ? suppliedValue
        : localValue !== undefined
        ? localValue
        : defaultValue;
  }

  const boxSelectionMode =
    safeAppState.boxSelectionMode ?? safeLocalAppState?.boxSelectionMode;
  if (boxSelectionMode !== undefined) {
    nextAppState.boxSelectionMode = boxSelectionMode;
  }

  // drop malformed persisted custom top picks (imported data is untrusted)
  const rawColorTopPicks = isPlainObject(nextAppState.colorTopPicks)
    ? nextAppState.colorTopPicks
    : null;
  nextAppState.colorTopPicks = {
    elementStroke: restoreColorTopPicksList(rawColorTopPicks?.elementStroke),
    elementBackground: restoreColorTopPicksList(
      rawColorTopPicks?.elementBackground,
    ),
    bucketFill: restoreColorTopPicksList(rawColorTopPicks?.bucketFill),
    stickyNoteStroke: restoreColorTopPicksList(
      rawColorTopPicks?.stickyNoteStroke,
    ),
    stickyNoteBackground: restoreColorTopPicksList(
      rawColorTopPicks?.stickyNoteBackground,
    ),
  };
  nextAppState.fontTopPicks = restoreFontTopPicks(nextAppState.fontTopPicks);

  // legacy
  const legacyStrokeWidth = (safeAppState as Record<string, unknown>)
    .currentItemStrokeWidth;
  if (legacyStrokeWidth !== undefined) {
    nextAppState.currentItemStrokeWidthKey =
      getStrokeWidthKey(legacyStrokeWidth) ??
      defaultAppState.currentItemStrokeWidthKey;
  }

  const rawActiveTool = isPlainObject(nextAppState.activeTool)
    ? (nextAppState.activeTool as Record<string, unknown>)
    : null;
  const activeToolType =
    rawActiveTool && typeof rawActiveTool.type === "string"
      ? rawActiveTool.type
      : null;
  const isAllowedActiveTool =
    activeToolType !== null &&
    Object.prototype.hasOwnProperty.call(
      AllowedExcalidrawActiveTools,
      activeToolType,
    ) &&
    AllowedExcalidrawActiveTools[
      activeToolType as AppState["activeTool"]["type"]
    ] &&
    (activeToolType !== "custom" ||
      (typeof rawActiveTool?.customType === "string" &&
        rawActiveTool.customType.length > 0));

  const rawZoomValue = isFiniteNumber(safeAppState.zoom)
    ? safeAppState.zoom
    : isPlainObject(safeAppState.zoom) &&
      isFiniteNumber(safeAppState.zoom.value)
    ? safeAppState.zoom.value
    : defaultAppState.zoom.value;

  const rawFrameRendering = isPlainObject(nextAppState.frameRendering)
    ? nextAppState.frameRendering
    : null;
  const rawPreferredSelectionTool = isPlainObject(
    nextAppState.preferredSelectionTool,
  )
    ? nextAppState.preferredSelectionTool
    : null;
  const rawStats = isPlainObject(nextAppState.stats)
    ? nextAppState.stats
    : null;
  const rawOriginSnapOffset = isPlainObject(nextAppState.originSnapOffset)
    ? nextAppState.originSnapOffset
    : null;

  return {
    ...nextAppState,
    collaborators:
      nextAppState.collaborators instanceof Map
        ? nextAppState.collaborators
        : safeLocalAppState?.collaborators instanceof Map
        ? safeLocalAppState.collaborators
        : defaultAppState.collaborators,
    currentItemStrokeVariability: restoreStrokeVariability(
      nextAppState.currentItemStrokeVariability,
      defaultAppState.currentItemStrokeVariability,
    ),
    cursorButton:
      safeLocalAppState?.cursorButton === "down" ||
      safeLocalAppState?.cursorButton === "up"
        ? safeLocalAppState.cursorButton
        : "up",
    // reset on fresh restore so as to hide the UI button if penMode not active
    penDetected:
      safeLocalAppState?.penDetected ??
      (safeAppState.penMode ? safeAppState.penDetected ?? false : false),
    activeTool: {
      ...updateActiveTool(
        defaultAppState,
        isAllowedActiveTool
          ? (rawActiveTool as AppState["activeTool"])
          : { type: "selection" },
      ),
      lastActiveTool: null,
      locked:
        typeof rawActiveTool?.locked === "boolean"
          ? rawActiveTool.locked
          : false,
    },
    preferredSelectionTool: rawPreferredSelectionTool
      ? {
          type:
            rawPreferredSelectionTool.type === "lasso" ? "lasso" : "selection",
          initialized:
            typeof rawPreferredSelectionTool.initialized === "boolean"
              ? rawPreferredSelectionTool.initialized
              : false,
        }
      : defaultAppState.preferredSelectionTool,
    // Migrates from previous version where appState.zoom was a number
    zoom: {
      value: getNormalizedZoom(rawZoomValue),
    },
    openSidebar:
      // string (legacy)
      typeof (safeAppState.openSidebar as unknown) === "string"
        ? { name: DEFAULT_SIDEBAR.name }
        : isPlainObject(nextAppState.openSidebar) &&
          typeof nextAppState.openSidebar.name === "string"
        ? {
            name: nextAppState.openSidebar.name,
            ...(typeof nextAppState.openSidebar.tab === "string"
              ? { tab: nextAppState.openSidebar.tab }
              : {}),
          }
        : null,
    gridSize: getNormalizedGridSize(
      isFiniteNumber(safeAppState.gridSize)
        ? safeAppState.gridSize
        : DEFAULT_GRID_SIZE,
    ),
    gridStep: getNormalizedGridStep(
      isFiniteNumber(safeAppState.gridStep)
        ? safeAppState.gridStep
        : DEFAULT_GRID_STEP,
    ),
    frameRendering: rawFrameRendering
      ? {
          enabled:
            typeof rawFrameRendering.enabled === "boolean"
              ? rawFrameRendering.enabled
              : defaultAppState.frameRendering.enabled,
          clip:
            typeof rawFrameRendering.clip === "boolean"
              ? rawFrameRendering.clip
              : defaultAppState.frameRendering.clip,
          name:
            typeof rawFrameRendering.name === "boolean"
              ? rawFrameRendering.name
              : defaultAppState.frameRendering.name,
          outline:
            typeof rawFrameRendering.outline === "boolean"
              ? rawFrameRendering.outline
              : defaultAppState.frameRendering.outline,
        }
      : defaultAppState.frameRendering,
    stats: rawStats
      ? {
          open:
            typeof rawStats.open === "boolean"
              ? rawStats.open
              : defaultAppState.stats.open,
          panels: isFiniteNumber(rawStats.panels)
            ? rawStats.panels
            : defaultAppState.stats.panels,
        }
      : typeof (nextAppState.stats as unknown) === "boolean"
      ? {
          ...defaultAppState.stats,
          open: nextAppState.stats as unknown as boolean,
        }
      : defaultAppState.stats,
    selectedElementIds: restoreIdRecord<AppState["selectedElementIds"]>(
      nextAppState.selectedElementIds,
    ),
    previousSelectedElementIds: restoreIdRecord<
      AppState["previousSelectedElementIds"]
    >(nextAppState.previousSelectedElementIds),
    hoveredElementIds: restoreIdRecord<AppState["hoveredElementIds"]>(
      nextAppState.hoveredElementIds,
    ),
    selectedGroupIds: restoreIdRecord<AppState["selectedGroupIds"]>(
      nextAppState.selectedGroupIds,
    ),
    lockedMultiSelections: restoreIdRecord<AppState["lockedMultiSelections"]>(
      nextAppState.lockedMultiSelections,
    ),
    editingGroupId:
      typeof nextAppState.editingGroupId === "string" &&
      nextAppState.editingGroupId
        ? nextAppState.editingGroupId
        : null,
    originSnapOffset: rawOriginSnapOffset
      ? {
          x: sanitizeFiniteNumber(rawOriginSnapOffset.x, 0),
          y: sanitizeFiniteNumber(rawOriginSnapOffset.y, 0),
        }
      : defaultAppState.originSnapOffset,
    snapLines: Array.isArray(nextAppState.snapLines)
      ? nextAppState.snapLines
      : defaultAppState.snapLines,
    scrollX: sanitizeFiniteNumber(
      nextAppState.scrollX,
      defaultAppState.scrollX,
    ),
    scrollY: sanitizeFiniteNumber(
      nextAppState.scrollY,
      defaultAppState.scrollY,
    ),
    exportScale: sanitizePositiveFiniteNumber(
      nextAppState.exportScale,
      defaultAppState.exportScale,
    ),
    currentItemStickynoteStrokeColor: normalizeStickyNoteStrokeColor(
      nextAppState.currentItemStickynoteStrokeColor,
    ),
    currentItemStickynoteBackgroundColor: normalizeStickyNoteBackgroundColor(
      nextAppState.currentItemStickynoteBackgroundColor,
    ),
    editingFrame: null,
  };
};

const restoreLibraryItem = (libraryItem: LibraryItem): LibraryItem | null => {
  if (!Array.isArray(libraryItem.elements)) {
    return null;
  }
  const elements = getNonDeletedElements(
    restoreElements(libraryItem.elements, null),
  );
  return elements.length ? { ...libraryItem, elements } : null;
};

export const restoreLibraryItems = (
  libraryItems: ImportedDataState["libraryItems"] = [],
  defaultStatus: LibraryItem["status"],
) => {
  if (!Array.isArray(libraryItems)) {
    return [];
  }
  const restoredItems: LibraryItem[] = [];
  for (const item of libraryItems) {
    // migrate older libraries
    if (Array.isArray(item)) {
      const restoredItem = restoreLibraryItem({
        status: defaultStatus,
        elements: item,
        id: randomId(),
        created: Date.now(),
      });
      if (restoredItem) {
        restoredItems.push(restoredItem);
      }
    } else if (isPlainObject(item) && Array.isArray(item.elements)) {
      const _item = item as MarkOptional<
        LibraryItem,
        "id" | "status" | "created"
      >;
      const restoredItem = restoreLibraryItem({
        ..._item,
        id: typeof _item.id === "string" && _item.id ? _item.id : randomId(),
        status:
          _item.status === "published" || _item.status === "unpublished"
            ? _item.status
            : defaultStatus,
        created:
          isFiniteNumber(_item.created) && _item.created >= 0
            ? _item.created
            : Date.now(),
      });
      if (restoredItem) {
        restoredItems.push(restoredItem);
      }
    }
  }
  return restoredItems;
};
