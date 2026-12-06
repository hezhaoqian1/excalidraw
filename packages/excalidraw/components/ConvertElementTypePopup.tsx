import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import {
  bumpVersion,
  getLinearElementSubType,
  updateElbowArrowPoints,
} from "@excalidraw/element";

import { pointFrom, pointRotateRads, type LocalPoint } from "@excalidraw/math";

import {
  hasBoundTextElement,
  isArrowBoundToElement,
  isArrowElement,
  isElbowArrow,
  isLinearElement,
  isUsingAdaptiveRadius,
} from "@excalidraw/element";

import {
  getCommonBoundingBox,
  getElementAbsoluteCoords,
} from "@excalidraw/element";

import {
  getBoundTextElement,
  getBoundTextMaxHeight,
  getBoundTextMaxWidth,
  redrawTextBoundingBox,
} from "@excalidraw/element";

import { wrapText } from "@excalidraw/element";

import {
  arrayToMap,
  assertNever,
  CLASSES,
  getFontString,
  isProdEnv,
  mapFind,
  MIN_FONT_SIZE,
  reduceToCommonValue,
  ROUNDNESS,
  sceneCoordsToViewportCoords,
  updateActiveTool,
} from "@excalidraw/common";

import { measureText } from "@excalidraw/element";

import { LinearElementEditor } from "@excalidraw/element";

import {
  newArrowElement,
  newElement,
  newLinearElement,
} from "@excalidraw/element";

import { ShapeCache } from "@excalidraw/element";

import {
  isBindableElement,
  reanchorBindingsToOutline,
  updateBoundElements,
} from "@excalidraw/element";

import type {
  ConvertibleGenericTypes,
  ConvertibleLinearTypes,
  ConvertibleTypes,
  ExcalidrawDiamondElement,
  ExcalidrawElbowArrowElement,
  ExcalidrawElement,
  ExcalidrawEllipseElement,
  ExcalidrawLinearElement,
  ExcalidrawRectangleElement,
  ExcalidrawSelectionElement,
  ExcalidrawTextContainer,
  ExcalidrawTextElementWithContainer,
  FixedSegment,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";

import type { Scene } from "@excalidraw/element";

import type { RenderEnvironment } from "@excalidraw/element/renderEnvironment";

import { isElementOrBoundTextLocked } from "../actions/actionDeleteSelected";
import { trackEvent } from "../analytics";
import { atom } from "../editor-jotai";

import "./ConvertElementTypePopup.scss";
import { IconButton } from "./IconButton";
import {
  DiamondIcon,
  elbowArrowIcon,
  EllipseIcon,
  LineIcon,
  RectangleIcon,
  roundArrowIcon,
  sharpArrowIcon,
} from "./icons";

import type App from "./App";

import type { AppClassProperties } from "../types";

const GAP_HORIZONTAL = 8;
const GAP_VERTICAL = 10;

type ExcalidrawConvertibleElement =
  | ExcalidrawRectangleElement
  | ExcalidrawDiamondElement
  | ExcalidrawEllipseElement
  | ExcalidrawLinearElement;

// indicates order of switching
const GENERIC_TYPES = ["rectangle", "diamond", "ellipse"] as const;
// indicates order of switching
const LINEAR_TYPES = [
  "line",
  "sharpArrow",
  "curvedArrow",
  "elbowArrow",
] as const;

const CONVERTIBLE_GENERIC_TYPES: ReadonlySet<ConvertibleGenericTypes> = new Set(
  GENERIC_TYPES,
);

const CONVERTIBLE_LINEAR_TYPES: ReadonlySet<ConvertibleLinearTypes> = new Set(
  LINEAR_TYPES,
);

const isConvertibleGenericType = (
  elementType: string,
): elementType is ConvertibleGenericTypes =>
  CONVERTIBLE_GENERIC_TYPES.has(elementType as ConvertibleGenericTypes);

const isConvertibleLinearType = (
  elementType: string,
): elementType is ConvertibleLinearTypes =>
  elementType === "arrow" ||
  CONVERTIBLE_LINEAR_TYPES.has(elementType as ConvertibleLinearTypes);

export const convertElementTypePopupAtom = atom<{
  type: "panel";
} | null>(null);

type CacheKey = string & { _brand: "CacheKey" };

const FONT_SIZE_CONVERSION_CACHE = new Map<
  ExcalidrawElement["id"],
  {
    fontSize: number;
  }
>();

const LINEAR_ELEMENT_CONVERSION_CACHE = new Map<
  CacheKey,
  ExcalidrawLinearElement
>();

type LinearGeometrySnapshot = {
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  points: readonly LocalPoint[];
};

const LINEAR_ELEMENT_CONVERSION_GEOMETRY_CACHE = new Map<
  ExcalidrawElement["id"],
  LinearGeometrySnapshot
>();

const snapshotLinearGeometry = (
  element: ExcalidrawLinearElement,
): LinearGeometrySnapshot => ({
  x: element.x,
  y: element.y,
  width: element.width,
  height: element.height,
  angle: element.angle,
  points: element.points.map((pt) => pointFrom<LocalPoint>(pt[0], pt[1])),
});

const hasLinearGeometryChanged = (
  element: ExcalidrawLinearElement,
  snapshot: LinearGeometrySnapshot,
): boolean => {
  if (
    element.x !== snapshot.x ||
    element.y !== snapshot.y ||
    element.width !== snapshot.width ||
    element.height !== snapshot.height ||
    element.angle !== snapshot.angle ||
    element.points.length !== snapshot.points.length
  ) {
    return true;
  }
  for (let i = 0; i < element.points.length; i++) {
    if (
      element.points[i][0] !== snapshot.points[i][0] ||
      element.points[i][1] !== snapshot.points[i][1]
    ) {
      return true;
    }
  }
  return false;
};

const evictStaleLinearConversionCache = (element: ExcalidrawLinearElement) => {
  const snapshot = LINEAR_ELEMENT_CONVERSION_GEOMETRY_CACHE.get(element.id);
  if (snapshot && hasLinearGeometryChanged(element, snapshot)) {
    for (const linearType of LINEAR_TYPES) {
      LINEAR_ELEMENT_CONVERSION_CACHE.delete(
        toCacheKey(element.id, linearType),
      );
    }
    LINEAR_ELEMENT_CONVERSION_GEOMETRY_CACHE.delete(element.id);
  }
};

const ConvertElementTypePopup = ({ app }: { app: App }) => {
  const selectedElements = app.scene.getSelectedElements(app.state);
  const elementsMap = app.scene.getNonDeletedElementsMap();
  const conversionType = app.state.viewModeEnabled
    ? null
    : getConversionTypeFromElements(selectedElements, elementsMap);
  const elementsCategoryRef = useRef<ConversionType>(null);

  // close shape switch panel if view mode is enabled or selecting
  // locked / non-convertible / different "types" of elements
  useEffect(() => {
    if (app.state.viewModeEnabled || selectedElements.length === 0) {
      app.updateEditorAtom(convertElementTypePopupAtom, null);
      elementsCategoryRef.current = null;
      return;
    }

    if (conversionType && !elementsCategoryRef.current) {
      elementsCategoryRef.current = conversionType;
    } else if (
      !conversionType ||
      (elementsCategoryRef.current &&
        conversionType !== elementsCategoryRef.current)
    ) {
      app.updateEditorAtom(convertElementTypePopupAtom, null);
      elementsCategoryRef.current = null;
    }
  }, [selectedElements, conversionType, app, app.state.viewModeEnabled]);

  useEffect(() => {
    return () => {
      FONT_SIZE_CONVERSION_CACHE.clear();
      LINEAR_ELEMENT_CONVERSION_CACHE.clear();
      LINEAR_ELEMENT_CONVERSION_GEOMETRY_CACHE.clear();
    };
  }, []);

  if (!conversionType) {
    return null;
  }

  return <Panel app={app} elements={selectedElements} />;
};

const Panel = ({
  app,
  elements,
}: {
  app: App;
  elements: readonly NonDeletedExcalidrawElement[];
}) => {
  const elementsMap = app.scene.getNonDeletedElementsMap();
  const conversionType = getConversionTypeFromElements(elements, elementsMap);

  const genericElements = useMemo(() => {
    return conversionType === "generic"
      ? filterGenericConvetibleElements(elements, elementsMap)
      : [];
  }, [conversionType, elements, elementsMap]);
  const linearElements = useMemo(() => {
    return conversionType === "linear"
      ? filterLinearConvertibleElements(elements, elementsMap)
      : [];
  }, [conversionType, elements, elementsMap]);

  const sameType =
    conversionType === "generic"
      ? genericElements.every(
          (element) => element.type === genericElements[0].type,
        )
      : conversionType === "linear"
      ? linearElements.every(
          (element) =>
            getLinearElementSubType(element) ===
            getLinearElementSubType(linearElements[0]),
        )
      : false;

  const [panelPosition, setPanelPosition] = useState({ x: 0, y: 0 });
  const positionRef = useRef("");
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const elements = [...genericElements, ...linearElements].sort((a, b) =>
      a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
    );
    const newPositionRef = `
      ${app.state.scrollX}${app.state.scrollY}${app.state.offsetTop}${
      app.state.offsetLeft
    }${app.state.zoom.value}${elements.map((el) => el.id).join(",")}`;

    if (newPositionRef === positionRef.current) {
      return;
    }

    positionRef.current = newPositionRef;

    let bottomLeft;

    if (elements.length === 1) {
      const [x1, , , y2, cx, cy] = getElementAbsoluteCoords(
        elements[0],
        app.scene.getNonDeletedElementsMap(),
      );
      bottomLeft = pointRotateRads(
        pointFrom(x1, y2),
        pointFrom(cx, cy),
        elements[0].angle,
      );
    } else {
      const { minX, maxY } = getCommonBoundingBox(elements);
      bottomLeft = pointFrom(minX, maxY);
    }

    const { x, y } = sceneCoordsToViewportCoords(
      { sceneX: bottomLeft[0], sceneY: bottomLeft[1] },
      app.state,
    );

    setPanelPosition({ x, y });
  }, [genericElements, linearElements, app.scene, app.state]);

  useEffect(() => {
    for (const linearElement of linearElements) {
      evictStaleLinearConversionCache(linearElement);
      const cacheKey = toCacheKey(
        linearElement.id,
        getConvertibleType(linearElement),
      );
      if (!LINEAR_ELEMENT_CONVERSION_CACHE.has(cacheKey)) {
        LINEAR_ELEMENT_CONVERSION_CACHE.set(cacheKey, linearElement);
      }
      if (!LINEAR_ELEMENT_CONVERSION_GEOMETRY_CACHE.has(linearElement.id)) {
        LINEAR_ELEMENT_CONVERSION_GEOMETRY_CACHE.set(
          linearElement.id,
          snapshotLinearGeometry(linearElement),
        );
      }
    }
  }, [linearElements]);

  useEffect(() => {
    for (const element of genericElements) {
      if (!FONT_SIZE_CONVERSION_CACHE.has(element.id)) {
        const boundText = getBoundTextElement(
          element,
          app.scene.getNonDeletedElementsMap(),
        );
        if (boundText) {
          FONT_SIZE_CONVERSION_CACHE.set(element.id, {
            fontSize: boundText.fontSize,
          });
        }
      }
    }
  }, [genericElements, app.scene]);

  const SHAPES: [string, ReactNode][] =
    conversionType === "linear"
      ? [
          ["line", LineIcon],
          ["sharpArrow", sharpArrowIcon],
          ["curvedArrow", roundArrowIcon],
          ["elbowArrow", elbowArrowIcon],
        ]
      : conversionType === "generic"
      ? [
          ["rectangle", RectangleIcon],
          ["diamond", DiamondIcon],
          ["ellipse", EllipseIcon],
        ]
      : [];

  return (
    <div
      ref={panelRef}
      tabIndex={-1}
      style={{
        position: "absolute",
        top: `${
          panelPosition.y +
          (GAP_VERTICAL + 8) * app.state.zoom.value -
          app.state.offsetTop
        }px`,
        left: `${panelPosition.x - app.state.offsetLeft - GAP_HORIZONTAL}px`,
        zIndex: 2,
      }}
      className={CLASSES.CONVERT_ELEMENT_TYPE_POPUP}
    >
      {SHAPES.map(([type, icon]) => {
        const isSelected =
          sameType &&
          ((conversionType === "generic" && genericElements[0].type === type) ||
            (conversionType === "linear" &&
              getLinearElementSubType(linearElements[0]) === type));

        return (
          <IconButton
            key={`${elements[0].id}${elements[0].version}_${type}`}
            type="toggle"
            icon={icon}
            checked={isSelected}
            title={type}
            aria-label={type}
            data-testid={`toolbar-${type}`}
            onSelect={() => {
              // selecting the already-selected type is a no-op
              if (isSelected) {
                return;
              }
              if (app.state.activeTool.type !== type) {
                trackEvent("convertElementType", type, "ui");
              }
              if (
                convertElementTypes(app, {
                  conversionType,
                  nextType: type as
                    | ConvertibleGenericTypes
                    | ConvertibleLinearTypes,
                })
              ) {
                app.store.scheduleCapture();
              }
              panelRef.current?.focus();
            }}
          />
        );
      })}
    </div>
  );
};

export const adjustBoundTextSize = (
  container: ExcalidrawTextContainer,
  boundText: ExcalidrawTextElementWithContainer,
  scene: Scene,
  renderEnvironment?: RenderEnvironment,
  informMutation = true,
) => {
  const maxWidth = getBoundTextMaxWidth(container, boundText);
  const maxHeight = getBoundTextMaxHeight(container, boundText);

  let nextFontSize = Number.isFinite(boundText.fontSize)
    ? Math.max(MIN_FONT_SIZE, boundText.fontSize)
    : MIN_FONT_SIZE;
  let nextFontString = getFontString({
    ...boundText,
    fontSize: nextFontSize,
  });
  let nextText = wrapText(
    boundText.originalText,
    nextFontString,
    maxWidth,
    renderEnvironment,
  );
  let metrics = measureText(
    nextText,
    nextFontString,
    boundText.lineHeight,
    renderEnvironment,
  );

  while (
    (metrics.width > maxWidth || metrics.height > maxHeight) &&
    nextFontSize > MIN_FONT_SIZE
  ) {
    nextFontSize = Math.max(MIN_FONT_SIZE, nextFontSize - 1);
    nextFontString = getFontString({
      ...boundText,
      fontSize: nextFontSize,
    });
    nextText = wrapText(
      boundText.originalText,
      nextFontString,
      maxWidth,
      renderEnvironment,
    );
    metrics = measureText(
      nextText,
      nextFontString,
      boundText.lineHeight,
      renderEnvironment,
    );
  }

  scene.mutateElement(
    boundText,
    {
      fontSize: nextFontSize,
      text: nextText,
      width: metrics.width,
      height: metrics.height,
    },
    { informMutation, isDragging: false },
  );

  redrawTextBoundingBox(boundText, container, scene, renderEnvironment, {
    informMutation,
  });
};

const restoreCachedLinearElement = (
  cachedElement: ExcalidrawLinearElement,
  liveElement: ExcalidrawLinearElement,
): ExcalidrawLinearElement => {
  const clonedPoints = cachedElement.points.map((point) =>
    pointFrom<LocalPoint>(point[0], point[1]),
  );
  const sharedLiveMetadata = {
    index: liveElement.index,
    isDeleted: liveElement.isDeleted,
    frameId: liveElement.frameId,
    groupIds: [...liveElement.groupIds],
    strokeColor: liveElement.strokeColor,
    backgroundColor: liveElement.backgroundColor,
    fillStyle: liveElement.fillStyle,
    strokeWidth: liveElement.strokeWidth,
    strokeStyle: liveElement.strokeStyle,
    roughness: liveElement.roughness,
    opacity: liveElement.opacity,
    seed: liveElement.seed,
    link: liveElement.link,
    locked: liveElement.locked,
    customData: liveElement.customData,
    boundElements: liveElement.boundElements
      ? [...liveElement.boundElements]
      : null,
    created: liveElement.created,
  };

  let cloned: ExcalidrawLinearElement;
  if (isElbowArrow(cachedElement)) {
    const clonedElbow: ExcalidrawElbowArrowElement = {
      ...cachedElement,
      ...sharedLiveMetadata,
      points: clonedPoints,
      fixedSegments: cachedElement.fixedSegments
        ? cachedElement.fixedSegments.map((segment) => ({
            ...segment,
            start: pointFrom<LocalPoint>(segment.start[0], segment.start[1]),
            end: pointFrom<LocalPoint>(segment.end[0], segment.end[1]),
          }))
        : cachedElement.fixedSegments,
    };
    cloned = clonedElbow;
  } else {
    cloned = {
      ...cachedElement,
      ...sharedLiveMetadata,
      points: clonedPoints,
    };
  }

  ShapeCache.delete(liveElement);

  return bumpVersion(
    cloned,
    Math.max(liveElement.version, cachedElement.version),
  );
};

type ConversionType = "generic" | "linear" | null;

export const convertElementTypes = (
  app: App,
  {
    conversionType,
    nextType,
    direction = "right",
  }: {
    conversionType: ConversionType;
    nextType?: ConvertibleTypes;
    direction?: "left" | "right";
  },
): boolean => {
  if (app.state.viewModeEnabled || !conversionType) {
    return false;
  }

  const elementsMap = app.scene.getNonDeletedElementsMap();
  const selectedElements = app.scene.getSelectedElements(app.state);

  if (
    selectedElements.some((element) =>
      isElementOrBoundTextLocked(element, elementsMap),
    )
  ) {
    return false;
  }

  const selectedElementIds: Record<ExcalidrawElement["id"], true> = {};
  for (let i = 0; i < selectedElements.length; i++) {
    selectedElementIds[selectedElements[i].id] = true;
  }

  const advancement = direction === "right" ? 1 : -1;

  if (conversionType === "generic") {
    const convertibleGenericElements = filterGenericConvetibleElements(
      selectedElements,
      elementsMap,
    );

    if (convertibleGenericElements.length === 0) {
      return false;
    }

    const sameType = convertibleGenericElements.every(
      (element) => element.type === convertibleGenericElements[0].type,
    );

    const index = sameType
      ? GENERIC_TYPES.indexOf(convertibleGenericElements[0].type)
      : -1;

    nextType =
      nextType ??
      GENERIC_TYPES[
        (index + GENERIC_TYPES.length + advancement) % GENERIC_TYPES.length
      ];

    if (!nextType || !isConvertibleGenericType(nextType)) {
      return false;
    }

    const convertedElements = new Map<
      ExcalidrawElement["id"],
      NonDeletedExcalidrawElement
    >();

    for (const element of convertibleGenericElements) {
      if (element.type === nextType) {
        continue;
      }
      const convertedElement = convertElementType(element, nextType, app);
      convertedElements.set(convertedElement.id, convertedElement);
    }

    if (convertedElements.size === 0) {
      return false;
    }

    const allSceneElements = app.scene.getElementsIncludingDeleted();
    let nextElements: ExcalidrawElement[];
    if (
      allSceneElements.length > 64 &&
      convertedElements.size <= 64 &&
      typeof app.scene.hasElementIndexCache === "function" &&
      app.scene.hasElementIndexCache() &&
      (typeof app.scene.hasUniqueElementIds === "function"
        ? app.scene.hasUniqueElementIds()
        : allSceneElements.length ===
          app.scene.getElementsMapIncludingDeleted().size)
    ) {
      nextElements = allSceneElements.slice();
      for (const [id, converted] of convertedElements) {
        const idx = app.scene.getElementIndex(id);
        if (idx !== -1 && nextElements[idx]?.id === id) {
          nextElements[idx] = converted;
        }
      }
    } else {
      nextElements = new Array<ExcalidrawElement>(allSceneElements.length);
      for (let i = 0; i < allSceneElements.length; i++) {
        const element = allSceneElements[i];
        nextElements[i] = convertedElements.get(element.id) ?? element;
      }
    }

    app.scene.replaceAllElements(nextElements);

    const nextElementsMap = app.scene.getNonDeletedElementsMap();
    let didMutatePostReplace = false;

    // Pass 1: adjust bound text (and allow container growth at MIN_FONT_SIZE)
    // BEFORE anchoring & routing bound arrows so arrows attach to settled outlines.
    for (const element of convertedElements.values()) {
      const boundText = getBoundTextElement(element, nextElementsMap);
      if (boundText) {
        const cachedFontSize = FONT_SIZE_CONVERSION_CACHE.get(
          element.id,
        )?.fontSize;
        if (cachedFontSize !== undefined) {
          app.scene.mutateElement(
            boundText,
            {
              fontSize: cachedFontSize,
            },
            { informMutation: false, isDragging: false },
          );
        }

        adjustBoundTextSize(
          element as ExcalidrawTextContainer,
          boundText,
          app.scene,
          app.renderEnvironment,
          false,
        );
        didMutatePostReplace = true;
      }
    }

    // Pass 2: reanchor all converted bindables first, then route bound arrows
    // once (deduplicated across multi-shape conversions).
    const bindablesWithArrows: NonDeletedExcalidrawElement[] = [];
    for (const element of convertedElements.values()) {
      if (
        isBindableElement(element) &&
        element.boundElements?.some((b) => b.type === "arrow")
      ) {
        reanchorBindingsToOutline(element, app.scene, app.state.zoom);
        bindablesWithArrows.push(element);
      }
    }

    if (bindablesWithArrows.length > 0) {
      const updatedArrowIds = new Set<ExcalidrawElement["id"]>();
      for (const element of bindablesWithArrows) {
        if (
          updateBoundElements(element, app.scene, {
            updatedArrowIds,
            renderEnvironment: app.renderEnvironment,
            informMutation: false,
          })
        ) {
          didMutatePostReplace = true;
        }
      }
    }
    if (didMutatePostReplace) {
      app.scene.triggerUpdate();
    }

    app.setState((prevState) => {
      return {
        selectedElementIds,
        activeTool: updateActiveTool(prevState, {
          type: "selection",
        }),
      };
    });

    return true;
  }

  if (conversionType === "linear") {
    const convertibleLinearElements = filterLinearConvertibleElements(
      selectedElements,
      elementsMap,
    );

    if (convertibleLinearElements.length === 0) {
      return false;
    }

    if (!nextType) {
      const commonSubType = reduceToCommonValue(
        convertibleLinearElements,
        getLinearElementSubType,
      );

      const index = commonSubType ? LINEAR_TYPES.indexOf(commonSubType) : -1;
      nextType =
        LINEAR_TYPES[
          (index + LINEAR_TYPES.length + advancement) % LINEAR_TYPES.length
        ];
    }

    if (!CONVERTIBLE_LINEAR_TYPES.has(nextType as ConvertibleLinearTypes)) {
      return false;
    }

    const targetLinearType = nextType as ConvertibleLinearTypes;
    const newlyConvertedElements: ExcalidrawLinearElement[] = [];
    const convertedLinearIds: ExcalidrawElement["id"][] = [];
    const convertedById = new Map<ExcalidrawElement["id"], ExcalidrawElement>();

    for (const element of convertibleLinearElements) {
      if (getLinearElementSubType(element) === targetLinearType) {
        continue;
      }

      evictStaleLinearConversionCache(element);

      const cachedElement = LINEAR_ELEMENT_CONVERSION_CACHE.get(
        toCacheKey(element.id, targetLinearType),
      );

      // if switching to the original subType or a subType we've already
      // converted to, reuse the cached element's subtype geometry/style
      // while preserving live metadata and strictly advancing version
      if (
        cachedElement &&
        getLinearElementSubType(cachedElement) === targetLinearType
      ) {
        const restored = restoreCachedLinearElement(cachedElement, element);
        convertedById.set(restored.id, restored);
        convertedLinearIds.push(restored.id);
      } else {
        const converted = convertElementType(element, targetLinearType, app);
        convertedById.set(converted.id, converted);
        if (isLinearElement(converted)) {
          newlyConvertedElements.push(converted);
          convertedLinearIds.push(converted.id);
        }
      }
    }

    if (convertedById.size === 0) {
      return false;
    }

    const allSceneElements = app.scene.getElementsIncludingDeleted();
    let nextElements: ExcalidrawElement[];
    if (
      allSceneElements.length > 64 &&
      convertedById.size <= 64 &&
      typeof app.scene.hasElementIndexCache === "function" &&
      app.scene.hasElementIndexCache() &&
      (typeof app.scene.hasUniqueElementIds === "function"
        ? app.scene.hasUniqueElementIds()
        : allSceneElements.length ===
          app.scene.getElementsMapIncludingDeleted().size)
    ) {
      nextElements = allSceneElements.slice();
      for (const [id, converted] of convertedById) {
        const idx = app.scene.getElementIndex(id);
        if (idx !== -1 && nextElements[idx]?.id === id) {
          nextElements[idx] = converted;
        }
      }
    } else {
      nextElements = new Array<ExcalidrawElement>(allSceneElements.length);
      for (let i = 0; i < allSceneElements.length; i++) {
        const element = allSceneElements[i];
        nextElements[i] = convertedById.get(element.id) ?? element;
      }
    }

    app.scene.replaceAllElements(nextElements);

    // post normalization (only for freshly converted linear elements;
    // cache hits already hold their normalized subtype geometry/style)
    const nextNonDeletedMap = app.scene.getNonDeletedElementsMap();
    let didPostNormalize = false;
    for (const element of newlyConvertedElements) {
      if (isElbowArrow(element)) {
        const nextPoints = convertLineToElbow(element);
        if (nextPoints.length < 2) {
          // skip if not enough points to form valid segments
          continue;
        }
        const fixedSegments: FixedSegment[] = [];
        for (let i = 1; i < nextPoints.length - 2; i++) {
          fixedSegments.push({
            start: nextPoints[i],
            end: nextPoints[i + 1],
            index: i + 1,
          });
        }
        const updates = updateElbowArrowPoints(element, nextNonDeletedMap, {
          points: nextPoints,
          fixedSegments,
        });
        app.scene.mutateElement(
          element,
          {
            ...updates,
            endArrowhead: "arrow",
          },
          { informMutation: false, isDragging: false },
        );
        didPostNormalize = true;
      } else {
        // if we're converting to non-elbow linear element, check if
        // we've already cached one of these linear elements so we can
        // reuse the points (case: curved->elbow->line and similar)
        const similarCachedLinearElement = mapFind(
          ["line", "sharpArrow", "curvedArrow"] as const,
          (type) =>
            LINEAR_ELEMENT_CONVERSION_CACHE.get(toCacheKey(element.id, type)),
        );

        if (similarCachedLinearElement) {
          const points = similarCachedLinearElement.points.map((point) =>
            pointFrom<LocalPoint>(point[0], point[1]),
          );
          app.scene.mutateElement(
            element,
            {
              points,
            },
            { informMutation: false, isDragging: false },
          );
          didPostNormalize = true;
        }
      }
    }
    if (didPostNormalize) {
      app.scene.triggerUpdate();
    }

    if (LINEAR_ELEMENT_CONVERSION_GEOMETRY_CACHE.size > 0) {
      for (const id of convertedLinearIds) {
        if (!LINEAR_ELEMENT_CONVERSION_GEOMETRY_CACHE.has(id)) {
          continue;
        }
        const liveElement = app.scene.getElement(id);
        if (liveElement && isLinearElement(liveElement)) {
          LINEAR_ELEMENT_CONVERSION_GEOMETRY_CACHE.set(
            id,
            snapshotLinearGeometry(liveElement),
          );
        }
      }
    }

    const convertedSelectedLinearElements = filterLinearConvertibleElements(
      app.scene.getSelectedElements(app.state),
      app.scene.getNonDeletedElementsMap(),
    );

    app.setState((prevState) => ({
      selectedElementIds,
      selectedLinearElement:
        convertedSelectedLinearElements.length === 1
          ? new LinearElementEditor(
              convertedSelectedLinearElements[0],
              app.scene.getNonDeletedElementsMap(),
            )
          : null,
      activeTool: updateActiveTool(prevState, {
        type: "selection",
      }),
    }));

    return true;
  }

  return false;
};

export const getConversionTypeFromElements = (
  elements: readonly ExcalidrawElement[],
  elementsMap?: ReadonlyMap<ExcalidrawElement["id"], ExcalidrawElement>,
): ConversionType => {
  if (elements.length === 0) {
    return null;
  }

  const resolvedMap = elementsMap ?? arrayToMap(elements);
  if (
    elements.some((element) => isElementOrBoundTextLocked(element, resolvedMap))
  ) {
    return null;
  }

  let canBeLinear = false;
  for (const element of elements) {
    if (isConvertibleGenericType(element.type)) {
      // generic type conversion have preference
      return "generic";
    }
    if (isEligibleLinearElement(element)) {
      canBeLinear = true;
    }
  }

  if (canBeLinear) {
    return "linear";
  }

  return null;
};

type ConvertibleGenericElement =
  | ExcalidrawRectangleElement
  | ExcalidrawDiamondElement
  | ExcalidrawEllipseElement;

const isConvertibleGenericElement = <T extends ExcalidrawElement>(
  element: T,
): element is T & ConvertibleGenericElement =>
  isConvertibleGenericType(element.type);

const isEligibleLinearElement = <T extends ExcalidrawElement>(
  element: T,
): element is T & ExcalidrawLinearElement => {
  return (
    isLinearElement(element) &&
    (!isArrowElement(element) ||
      (!isArrowBoundToElement(element) && !hasBoundTextElement(element)))
  );
};

const toCacheKey = (
  elementId: ExcalidrawElement["id"],
  convertitleType: ConvertibleTypes,
) => {
  return `${elementId}:${convertitleType}` as CacheKey;
};

const filterGenericConvetibleElements = <T extends ExcalidrawElement>(
  elements: readonly T[],
  elementsMap?: ReadonlyMap<ExcalidrawElement["id"], ExcalidrawElement>,
): (T & ConvertibleGenericElement)[] => {
  const resolvedMap = elementsMap ?? arrayToMap(elements);
  if (
    elements.some((element) => isElementOrBoundTextLocked(element, resolvedMap))
  ) {
    return [];
  }

  return elements.filter(isConvertibleGenericElement);
};

const filterLinearConvertibleElements = <T extends ExcalidrawElement>(
  elements: readonly T[],
  elementsMap?: ReadonlyMap<ExcalidrawElement["id"], ExcalidrawElement>,
): (T & ExcalidrawLinearElement)[] => {
  const resolvedMap = elementsMap ?? arrayToMap(elements);
  if (
    elements.some((element) => isElementOrBoundTextLocked(element, resolvedMap))
  ) {
    return [];
  }

  return elements.filter(isEligibleLinearElement);
};

const THRESHOLD = 20;
const isVert = (a: LocalPoint, b: LocalPoint) => a[0] === b[0];
const isHorz = (a: LocalPoint, b: LocalPoint) => a[1] === b[1];
const dist = (a: LocalPoint, b: LocalPoint) =>
  isVert(a, b) ? Math.abs(a[1] - b[1]) : Math.abs(a[0] - b[0]);

const convertLineToElbow = (line: ExcalidrawLinearElement): LocalPoint[] => {
  // 1. build an *orthogonal* route, snapping offsets < SNAP
  const src = sanitizePoints(line.points);
  if (src.length === 0) {
    return [];
  }
  const ortho: LocalPoint[] = [pointFrom<LocalPoint>(src[0][0], src[0][1])];

  for (let i = 1; i < src.length; ++i) {
    const start = ortho[ortho.length - 1];
    const end = [...src[i]] as LocalPoint; // clone

    // snap tiny offsets onto the current axis
    if (Math.abs(end[0] - start[0]) < THRESHOLD) {
      end[0] = start[0];
    } else if (Math.abs(end[1] - start[1]) < THRESHOLD) {
      end[1] = start[1];
    }

    // straight or needs a 90 ° bend?
    if (isVert(start, end) || isHorz(start, end)) {
      ortho.push(end);
    } else {
      ortho.push(pointFrom<LocalPoint>(start[0], end[1]));
      ortho.push(end);
    }
  }

  // 2. drop obviously colinear middle points
  const trimmed: LocalPoint[] = [ortho[0]];
  for (let i = 1; i < ortho.length - 1; ++i) {
    if (
      !(
        (isVert(ortho[i - 1], ortho[i]) && isVert(ortho[i], ortho[i + 1])) ||
        (isHorz(ortho[i - 1], ortho[i]) && isHorz(ortho[i], ortho[i + 1]))
      )
    ) {
      trimmed.push(ortho[i]);
    }
  }
  trimmed.push(ortho[ortho.length - 1]);

  // 3. collapse micro “jogs” (V-H-V / H-V-H whose short leg < SNAP)
  const clean: LocalPoint[] = [trimmed[0]];
  for (let i = 1; i < trimmed.length - 1; ++i) {
    const a = clean[clean.length - 1];
    const b = trimmed[i];
    const c = trimmed[i + 1];

    const v1 = isVert(a, b);
    const v2 = isVert(b, c);
    if (v1 !== v2) {
      const d1 = dist(a, b);
      const d2 = dist(b, c);

      if (d1 < THRESHOLD || d2 < THRESHOLD) {
        // pick the shorter leg to remove
        if (d2 < d1) {
          // … absorb leg 2 – pull *c* onto axis of *a-b*
          if (v1) {
            c[0] = a[0];
          } else {
            c[1] = a[1];
          }
        } else {
          // … absorb leg 1 – slide the whole first leg onto *b-c* axis
          // eslint-disable-next-line no-lonely-if
          if (v2) {
            for (
              let k = clean.length - 1;
              k >= 0 && clean[k][0] === a[0];
              --k
            ) {
              clean[k][0] = b[0];
            }
          } else {
            for (
              let k = clean.length - 1;
              k >= 0 && clean[k][1] === a[1];
              --k
            ) {
              clean[k][1] = b[1];
            }
          }
        }
        // *b* is gone, don’t add it
        continue;
      }
    }
    clean.push(b);
  }
  clean.push(trimmed[trimmed.length - 1]);
  return clean;
};

const sanitizePoints = (points: readonly LocalPoint[]): LocalPoint[] => {
  if (points.length === 0) {
    return [];
  }

  const sanitized: LocalPoint[] = [points[0]];

  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = sanitized[sanitized.length - 1];
    const [x2, y2] = points[i];

    if (x1 !== x2 || y1 !== y2) {
      sanitized.push(points[i]);
    }
  }

  return sanitized;
};

/**
 * Converts an element to a new type, adding or removing properties as needed
 * so that the element object is always valid.
 *
 * Valid conversions at this point:
 * - switching between generic elements
 *   e.g. rectangle -> diamond
 * - switching between linear elements
 *   e.g. elbow arrow -> line
 */
const convertElementType = <
  TElement extends Exclude<
    NonDeletedExcalidrawElement,
    ExcalidrawSelectionElement
  >,
>(
  element: TElement,
  targetType: ConvertibleTypes,
  app: AppClassProperties,
): NonDeletedExcalidrawElement => {
  if (!isValidConversion(element.type, targetType)) {
    if (!isProdEnv()) {
      throw Error(`Invalid conversion from ${element.type} to ${targetType}.`);
    }
    return element;
  }

  if (
    getConvertibleType(element as ExcalidrawConvertibleElement) === targetType
  ) {
    return element;
  }

  ShapeCache.delete(element);

  if (isConvertibleGenericType(targetType)) {
    const nextElement = bumpVersion(
      newElement({
        ...element,
        type: targetType,
        roundness: element.roundness
          ? {
              type: isUsingAdaptiveRadius(targetType)
                ? ROUNDNESS.ADAPTIVE_RADIUS
                : ROUNDNESS.PROPORTIONAL_RADIUS,
            }
          : element.roundness,
      }),
    ) as typeof element;

    return nextElement;
  }

  if (isConvertibleLinearType(targetType)) {
    switch (targetType) {
      case "line": {
        return bumpVersion(
          newLinearElement({
            ...element,
            type: "line",
          }),
        );
      }
      case "sharpArrow": {
        return bumpVersion(
          newArrowElement({
            ...element,
            type: "arrow",
            elbowed: false,
            roundness: null,
            startArrowhead: app.state.currentItemStartArrowhead,
            endArrowhead: app.state.currentItemEndArrowhead,
          }),
        );
      }
      case "curvedArrow": {
        return bumpVersion(
          newArrowElement({
            ...element,
            type: "arrow",
            elbowed: false,
            roundness: {
              type: ROUNDNESS.PROPORTIONAL_RADIUS,
            },
            startArrowhead: app.state.currentItemStartArrowhead,
            endArrowhead: app.state.currentItemEndArrowhead,
          }),
        );
      }
      case "elbowArrow": {
        return bumpVersion(
          newArrowElement({
            ...element,
            type: "arrow",
            elbowed: true,
            fixedSegments: null,
            roundness: null,
          }),
        );
      }
    }
  }

  assertNever(targetType, `unhandled conversion type: ${targetType}`);

  return element;
};

const isValidConversion = (
  startType: string,
  targetType: ConvertibleTypes,
): startType is ConvertibleTypes => {
  if (
    isConvertibleGenericType(startType) &&
    isConvertibleGenericType(targetType)
  ) {
    return true;
  }

  if (
    isConvertibleLinearType(startType) &&
    isConvertibleLinearType(targetType)
  ) {
    return true;
  }

  // NOTE: add more conversions when needed

  return false;
};

const getConvertibleType = (
  element: ExcalidrawConvertibleElement,
): ConvertibleTypes => {
  if (isLinearElement(element)) {
    return getLinearElementSubType(element);
  }
  return element.type;
};

export default ConvertElementTypePopup;
