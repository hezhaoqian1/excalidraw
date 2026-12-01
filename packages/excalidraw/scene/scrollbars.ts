import {
  getBoundTextElementId,
  getElementBounds,
  isArrowElement,
  isBoundToContainer,
  isFreeDrawElement,
  isLinearElement,
  isTextElement,
} from "@excalidraw/element";

import type { Bounds } from "@excalidraw/common";
import type {
  ExcalidrawElement,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";
import type { LocalPoint } from "@excalidraw/math";

import { getLanguage } from "../i18n";

import type { InteractiveCanvasAppState } from "../types";
import type { RenderableElementsMap, ScrollBars } from "./types";

export const SCROLLBAR_MARGIN = 4;
export const SCROLLBAR_WIDTH = 6;
export const SCROLLBAR_COLOR = "rgba(0,0,0,0.3)";

const HOT_NUM_STRIDE = 7;
const BOUNDS_STRIDE = 4;
const META_DEP_KIND_MASK = 7;
const META_HAS_POINTS_BIT = 8;

type DepEntry = {
  id: string;
  element: ExcalidrawElement | null;
  version: number;
  versionNonce: number;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  pointsRef: readonly LocalPoint[] | null;
  pointsLen: number;
  labelPosition: number | null | undefined;
};

type ScrollBarsBoundsCache = {
  elements: NonDeletedExcalidrawElement[];
  types: ExcalidrawElement["type"][];
  /** Packed 7 doubles/element: [version, versionNonce, x, y, width, height, angle] */
  hotNums: Float64Array;
  /** Packed 4 doubles/element: [x1, y1, x2, y2] */
  bounds: Float64Array;
  /**
   * Low 3 bits = depKind:
   *   0 = self-contained bounds;
   *   1 = bound text with arrow container;
   *   2 = bound text with missing or non-arrow container;
   *   3 = linear element with bound text;
   *   4 = linear element without bound text.
   * Bit 3 (8) = hasPoints (linear or freedraw).
   */
  metaFlags: Uint8Array;
  pointsRefs: Array<readonly LocalPoint[] | null>;
  pointsLengths: Int32Array;
  depEntries: Map<number, DepEntry> | null;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  minXIdx: number;
  minYIdx: number;
  maxXIdx: number;
  maxYIdx: number;
  hasNonFinite: boolean;
};

const scrollBarsBoundsCache = new WeakMap<
  RenderableElementsMap,
  ScrollBarsBoundsCache
>();

const populateElementState = (
  cache: ScrollBarsBoundsCache,
  idx: number,
  el: NonDeletedExcalidrawElement,
  elements: RenderableElementsMap,
): void => {
  const hotBase = idx * HOT_NUM_STRIDE;
  cache.elements[idx] = el;
  cache.types[idx] = el.type;
  cache.hotNums[hotBase] = el.version;
  cache.hotNums[hotBase + 1] = el.versionNonce;
  cache.hotNums[hotBase + 2] = el.x;
  cache.hotNums[hotBase + 3] = el.y;
  cache.hotNums[hotBase + 4] = el.width;
  cache.hotNums[hotBase + 5] = el.height;
  cache.hotNums[hotBase + 6] = el.angle;

  const isLinear = isLinearElement(el);
  const hasPoints = isLinear || isFreeDrawElement(el);
  let flags = hasPoints ? META_HAS_POINTS_BIT : 0;
  if (hasPoints) {
    cache.pointsRefs[idx] = el.points;
    cache.pointsLengths[idx] = el.points.length;
  } else {
    cache.pointsRefs[idx] = null;
    cache.pointsLengths[idx] = 0;
  }

  if (isBoundToContainer(el)) {
    const containerId = el.containerId;
    const container = elements.get(containerId) ?? null;
    let depMap = cache.depEntries;
    if (depMap === null) {
      depMap = new Map();
      cache.depEntries = depMap;
    }
    if (container !== null && isArrowElement(container)) {
      flags |= 1;
      depMap.set(idx, {
        id: containerId,
        element: container,
        version: container.version,
        versionNonce: container.versionNonce,
        x: container.x,
        y: container.y,
        width: container.width,
        height: container.height,
        angle: container.angle,
        pointsRef: container.points,
        pointsLen: container.points.length,
        labelPosition: el.labelPosition,
      });
    } else {
      flags |= 2;
      depMap.set(idx, {
        id: containerId,
        element: container,
        version: -1,
        versionNonce: -1,
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        angle: 0,
        pointsRef: null,
        pointsLen: 0,
        labelPosition: undefined,
      });
    }
    cache.metaFlags[idx] = flags;
    return;
  }

  if (isLinear) {
    const boundTextId =
      el.boundElements && el.boundElements.length > 0
        ? getBoundTextElementId(el)
        : null;
    if (boundTextId) {
      const bt = elements.get(boundTextId) ?? null;
      let depMap = cache.depEntries;
      if (depMap === null) {
        depMap = new Map();
        cache.depEntries = depMap;
      }
      flags |= 3;
      depMap.set(idx, {
        id: boundTextId,
        element: bt,
        version: bt !== null ? bt.version : -1,
        versionNonce: bt !== null ? bt.versionNonce : -1,
        x: bt !== null ? bt.x : 0,
        y: bt !== null ? bt.y : 0,
        width: bt !== null ? bt.width : 0,
        height: bt !== null ? bt.height : 0,
        angle: bt !== null ? bt.angle : 0,
        pointsRef: null,
        pointsLen: 0,
        labelPosition:
          bt !== null && isTextElement(bt) ? bt.labelPosition : undefined,
      });
      cache.metaFlags[idx] = flags;
      return;
    }
    flags |= 4;
    if (cache.depEntries !== null) {
      cache.depEntries.delete(idx);
    }
    cache.metaFlags[idx] = flags;
    return;
  }

  if (cache.depEntries !== null) {
    cache.depEntries.delete(idx);
  }
  cache.metaFlags[idx] = flags;
};

const rescanExtremalBounds = (cache: ScrollBarsBoundsCache): void => {
  const count = cache.elements.length;
  const bounds = cache.bounds;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let minXIdx = -1;
  let minYIdx = -1;
  let maxXIdx = -1;
  let maxYIdx = -1;
  let hasNonFinite = false;

  for (let i = 0, b = 0; i < count; i++, b += BOUNDS_STRIDE) {
    const x1 = bounds[b];
    const y1 = bounds[b + 1];
    const x2 = bounds[b + 2];
    const y2 = bounds[b + 3];
    if (
      !(
        Number.isFinite(x1) &&
        Number.isFinite(y1) &&
        Number.isFinite(x2) &&
        Number.isFinite(y2)
      )
    ) {
      hasNonFinite = true;
    }
    if (hasNonFinite) {
      minX = Math.min(minX, x1);
      minY = Math.min(minY, y1);
      maxX = Math.max(maxX, x2);
      maxY = Math.max(maxY, y2);
    } else {
      if (x1 < minX) {
        minX = x1;
        minXIdx = i;
      }
      if (y1 < minY) {
        minY = y1;
        minYIdx = i;
      }
      if (x2 > maxX) {
        maxX = x2;
        maxXIdx = i;
      }
      if (y2 > maxY) {
        maxY = y2;
        maxYIdx = i;
      }
    }
  }

  cache.minX = minX;
  cache.minY = minY;
  cache.maxX = maxX;
  cache.maxY = maxY;
  cache.hasNonFinite = hasNonFinite;
  if (hasNonFinite) {
    cache.minXIdx = -1;
    cache.minYIdx = -1;
    cache.maxXIdx = -1;
    cache.maxYIdx = -1;
  } else {
    cache.minXIdx = minXIdx;
    cache.minYIdx = minYIdx;
    cache.maxXIdx = maxXIdx;
    cache.maxYIdx = maxYIdx;
  }
};

const getSceneCommonBounds = (elements: RenderableElementsMap): Bounds => {
  const count = elements.size;
  if (count === 0) {
    return [0, 0, 0, 0];
  }

  const cache = scrollBarsBoundsCache.get(elements);
  if (cache !== undefined && cache.elements.length === count) {
    const cachedElements = cache.elements;
    const types = cache.types;
    const hotNums = cache.hotNums;
    const bounds = cache.bounds;
    const metaFlags = cache.metaFlags;
    const pointsRefs = cache.pointsRefs;
    const pointsLengths = cache.pointsLengths;
    const depEntries = cache.depEntries;

    let needsExtremalRescan = false;
    let idx = 0;
    let hotBase = 0;
    for (const el of elements.values()) {
      const flags = metaFlags[idx];
      let isClean =
        el === cachedElements[idx] &&
        el.version !== 0 &&
        el.version === hotNums[hotBase] &&
        el.versionNonce === hotNums[hotBase + 1] &&
        el.x === hotNums[hotBase + 2] &&
        el.y === hotNums[hotBase + 3] &&
        el.width === hotNums[hotBase + 4] &&
        el.height === hotNums[hotBase + 5] &&
        el.angle === hotNums[hotBase + 6] &&
        el.type === types[idx];

      if (isClean && flags !== 0) {
        if ((flags & META_HAS_POINTS_BIT) !== 0) {
          if (
            !(
              el.type === "line" ||
              el.type === "arrow" ||
              el.type === "freedraw"
            ) ||
            el.points !== pointsRefs[idx] ||
            el.points.length !== pointsLengths[idx]
          ) {
            isClean = false;
          }
        }

        const depKind = flags & META_DEP_KIND_MASK;
        if (isClean && depKind !== 0) {
          if (depKind === 4) {
            if (
              el.boundElements &&
              el.boundElements.length > 0 &&
              getBoundTextElementId(el)
            ) {
              isClean = false;
            }
          } else {
            const dep = depEntries?.get(idx);
            if (dep === undefined) {
              isClean = false;
            } else if (depKind === 1) {
              if (
                el.type !== "text" ||
                el.containerId === null ||
                el.containerId !== dep.id ||
                el.labelPosition !== dep.labelPosition
              ) {
                isClean = false;
              } else {
                const partner = elements.get(el.containerId) ?? null;
                if (
                  partner === null ||
                  partner !== dep.element ||
                  partner.type !== "arrow" ||
                  partner.version === 0 ||
                  partner.version !== dep.version ||
                  partner.versionNonce !== dep.versionNonce ||
                  partner.x !== dep.x ||
                  partner.y !== dep.y ||
                  partner.width !== dep.width ||
                  partner.height !== dep.height ||
                  partner.angle !== dep.angle ||
                  partner.points !== dep.pointsRef ||
                  partner.points.length !== dep.pointsLen
                ) {
                  isClean = false;
                }
              }
            } else if (depKind === 2) {
              const containerId = el.type === "text" ? el.containerId : null;
              if (containerId === null || containerId !== dep.id) {
                isClean = false;
              } else {
                const partner = elements.get(containerId) ?? null;
                if (
                  partner !== dep.element ||
                  (partner !== null && partner.type === "arrow")
                ) {
                  isClean = false;
                }
              }
            } else {
              const boundTextId =
                el.boundElements && el.boundElements.length > 0
                  ? getBoundTextElementId(el)
                  : null;
              if (!boundTextId || boundTextId !== dep.id) {
                isClean = false;
              } else {
                const partner = elements.get(boundTextId) ?? null;
                if (
                  partner !== dep.element ||
                  (partner !== null &&
                    (partner.version === 0 ||
                      partner.version !== dep.version ||
                      partner.versionNonce !== dep.versionNonce ||
                      partner.x !== dep.x ||
                      partner.y !== dep.y ||
                      partner.width !== dep.width ||
                      partner.height !== dep.height ||
                      partner.angle !== dep.angle ||
                      (partner.type === "text" &&
                        partner.labelPosition !== dep.labelPosition)))
                ) {
                  isClean = false;
                }
              }
            }
          }
        }
      }

      if (!isClean) {
        const [x1, y1, x2, y2] = getElementBounds(el, elements);
        const b = idx * BOUNDS_STRIDE;
        bounds[b] = x1;
        bounds[b + 1] = y1;
        bounds[b + 2] = x2;
        bounds[b + 3] = y2;
        populateElementState(cache, idx, el, elements);

        if (!needsExtremalRescan) {
          if (
            cache.hasNonFinite ||
            !(
              Number.isFinite(x1) &&
              Number.isFinite(y1) &&
              Number.isFinite(x2) &&
              Number.isFinite(y2)
            )
          ) {
            needsExtremalRescan = true;
          } else {
            if (idx === cache.minXIdx) {
              if (x1 > cache.minX) {
                needsExtremalRescan = true;
              } else {
                cache.minX = x1;
              }
            } else if (x1 < cache.minX) {
              cache.minX = x1;
              cache.minXIdx = idx;
            }

            if (idx === cache.minYIdx) {
              if (y1 > cache.minY) {
                needsExtremalRescan = true;
              } else {
                cache.minY = y1;
              }
            } else if (y1 < cache.minY) {
              cache.minY = y1;
              cache.minYIdx = idx;
            }

            if (idx === cache.maxXIdx) {
              if (x2 < cache.maxX) {
                needsExtremalRescan = true;
              } else {
                cache.maxX = x2;
              }
            } else if (x2 > cache.maxX) {
              cache.maxX = x2;
              cache.maxXIdx = idx;
            }

            if (idx === cache.maxYIdx) {
              if (y2 < cache.maxY) {
                needsExtremalRescan = true;
              } else {
                cache.maxY = y2;
              }
            } else if (y2 > cache.maxY) {
              cache.maxY = y2;
              cache.maxYIdx = idx;
            }
          }
        }
      }

      idx++;
      hotBase += HOT_NUM_STRIDE;
    }

    if (needsExtremalRescan) {
      rescanExtremalBounds(cache);
    }

    return [cache.minX, cache.minY, cache.maxX, cache.maxY];
  }

  const nextCache: ScrollBarsBoundsCache = {
    elements: new Array<NonDeletedExcalidrawElement>(count),
    types: new Array<ExcalidrawElement["type"]>(count),
    hotNums: new Float64Array(count * HOT_NUM_STRIDE),
    bounds: new Float64Array(count * BOUNDS_STRIDE),
    metaFlags: new Uint8Array(count),
    pointsRefs: new Array<readonly LocalPoint[] | null>(count),
    pointsLengths: new Int32Array(count),
    depEntries: null,
    minX: Infinity,
    minY: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
    minXIdx: -1,
    minYIdx: -1,
    maxXIdx: -1,
    maxYIdx: -1,
    hasNonFinite: false,
  };

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let minXIdx = -1;
  let minYIdx = -1;
  let maxXIdx = -1;
  let maxYIdx = -1;
  let hasNonFinite = false;

  let idx = 0;
  let b = 0;
  for (const el of elements.values()) {
    const [x1, y1, x2, y2] = getElementBounds(el, elements);
    nextCache.bounds[b] = x1;
    nextCache.bounds[b + 1] = y1;
    nextCache.bounds[b + 2] = x2;
    nextCache.bounds[b + 3] = y2;
    populateElementState(nextCache, idx, el, elements);

    if (
      !(
        Number.isFinite(x1) &&
        Number.isFinite(y1) &&
        Number.isFinite(x2) &&
        Number.isFinite(y2)
      )
    ) {
      hasNonFinite = true;
    }
    if (hasNonFinite) {
      minX = Math.min(minX, x1);
      minY = Math.min(minY, y1);
      maxX = Math.max(maxX, x2);
      maxY = Math.max(maxY, y2);
    } else {
      if (x1 < minX) {
        minX = x1;
        minXIdx = idx;
      }
      if (y1 < minY) {
        minY = y1;
        minYIdx = idx;
      }
      if (x2 > maxX) {
        maxX = x2;
        maxXIdx = idx;
      }
      if (y2 > maxY) {
        maxY = y2;
        maxYIdx = idx;
      }
    }
    idx++;
    b += BOUNDS_STRIDE;
  }

  nextCache.minX = minX;
  nextCache.minY = minY;
  nextCache.maxX = maxX;
  nextCache.maxY = maxY;
  nextCache.hasNonFinite = hasNonFinite;
  if (!hasNonFinite) {
    nextCache.minXIdx = minXIdx;
    nextCache.minYIdx = minYIdx;
    nextCache.maxXIdx = maxXIdx;
    nextCache.maxYIdx = maxYIdx;
  }

  scrollBarsBoundsCache.set(elements, nextCache);
  return [minX, minY, maxX, maxY];
};

// The scrollbar represents where the viewport is in relationship to the scene
export const getScrollBars = (
  elements: RenderableElementsMap,
  viewportWidth: number,
  viewportHeight: number,
  appState: InteractiveCanvasAppState,
  ownerDocument?: Document | null,
): ScrollBars => {
  if (!elements.size) {
    scrollBarsBoundsCache.delete(elements);
    return {
      horizontal: null,
      vertical: null,
    };
  }
  // This is the bounding box of all the elements
  const [elementsMinX, elementsMinY, elementsMaxX, elementsMaxY] =
    getSceneCommonBounds(elements);

  // Apply zoom
  const viewportWidthWithZoom = viewportWidth / appState.zoom.value;
  const viewportHeightWithZoom = viewportHeight / appState.zoom.value;

  const doc =
    ownerDocument !== undefined
      ? ownerDocument
      : typeof document !== "undefined"
      ? document
      : null;
  const win = doc?.defaultView ?? null;
  const rootStyles =
    win && doc?.documentElement
      ? win.getComputedStyle(doc.documentElement)
      : null;

  const safeArea = rootStyles
    ? {
        top: parseInt(rootStyles.getPropertyValue("--sat")) || 0,
        bottom: parseInt(rootStyles.getPropertyValue("--sab")) || 0,
        left: parseInt(rootStyles.getPropertyValue("--sal")) || 0,
        right: parseInt(rootStyles.getPropertyValue("--sar")) || 0,
      }
    : {
        top: 0,
        bottom: 0,
        left: 0,
        right: 0,
      };

  const isRTL = getLanguage().rtl;

  // The viewport is the rectangle currently visible for the user
  const viewportMinX = -appState.scrollX + safeArea.left;
  const viewportMinY = -appState.scrollY + safeArea.top;
  const viewportMaxX = viewportMinX + viewportWidthWithZoom - safeArea.right;
  const viewportMaxY = viewportMinY + viewportHeightWithZoom - safeArea.bottom;

  // The scene is the bounding box of both the elements and viewport
  const sceneMinX = Math.min(elementsMinX, viewportMinX);
  const sceneMinY = Math.min(elementsMinY, viewportMinY);
  const sceneMaxX = Math.max(elementsMaxX, viewportMaxX);
  const sceneMaxY = Math.max(elementsMaxY, viewportMaxY);

  // the elements-only bbox
  const sceneWidth = elementsMaxX - elementsMinX;
  const sceneHeight = elementsMaxY - elementsMinY;

  // scene (elements) bbox + the viewport bbox that extends outside of it
  const extendedSceneWidth = sceneMaxX - sceneMinX;
  const extendedSceneHeight = sceneMaxY - sceneMinY;

  const scrollWidthOffset =
    Math.max(SCROLLBAR_MARGIN * 2, safeArea.left + safeArea.right) +
    SCROLLBAR_WIDTH * 2;

  const scrollbarWidth =
    viewportWidth * (viewportWidthWithZoom / extendedSceneWidth) -
    scrollWidthOffset;

  const scrollbarHeightOffset =
    Math.max(SCROLLBAR_MARGIN * 2, safeArea.top + safeArea.bottom) +
    SCROLLBAR_WIDTH * 2;

  const scrollbarHeight =
    viewportHeight * (viewportHeightWithZoom / extendedSceneHeight) -
    scrollbarHeightOffset;
  // NOTE the delta multiplier calculation isn't quite correct when viewport
  // is extended outside the scene (elements) bbox as there's some small
  // accumulation error. I'll let this be an exercise for others to fix. ^^
  const horizontalDeltaMultiplier =
    extendedSceneWidth > sceneWidth
      ? (extendedSceneWidth * appState.zoom.value) /
        (scrollbarWidth + scrollWidthOffset)
      : viewportWidth / (scrollbarWidth + scrollWidthOffset);

  const verticalDeltaMultiplier =
    extendedSceneHeight > sceneHeight
      ? (extendedSceneHeight * appState.zoom.value) /
        (scrollbarHeight + scrollbarHeightOffset)
      : viewportHeight / (scrollbarHeight + scrollbarHeightOffset);
  return {
    horizontal:
      viewportMinX === sceneMinX && viewportMaxX === sceneMaxX
        ? null
        : {
            x:
              Math.max(safeArea.left, SCROLLBAR_MARGIN) +
              SCROLLBAR_WIDTH +
              ((viewportMinX - sceneMinX) / extendedSceneWidth) * viewportWidth,
            y:
              viewportHeight -
              SCROLLBAR_WIDTH -
              Math.max(SCROLLBAR_MARGIN, safeArea.bottom),
            width: scrollbarWidth,
            height: SCROLLBAR_WIDTH,
            deltaMultiplier: horizontalDeltaMultiplier,
          },

    vertical:
      viewportMinY === sceneMinY && viewportMaxY === sceneMaxY
        ? null
        : {
            x: isRTL
              ? Math.max(safeArea.left, SCROLLBAR_MARGIN)
              : viewportWidth -
                SCROLLBAR_WIDTH -
                Math.max(safeArea.right, SCROLLBAR_MARGIN),
            y:
              Math.max(safeArea.top, SCROLLBAR_MARGIN) +
              SCROLLBAR_WIDTH +
              ((viewportMinY - sceneMinY) / extendedSceneHeight) *
                viewportHeight,
            width: SCROLLBAR_WIDTH,
            height: scrollbarHeight,
            deltaMultiplier: verticalDeltaMultiplier,
          },
  };
};

export const isOverScrollBars = (
  scrollBars: ScrollBars,
  x: number,
  y: number,
): {
  isOverEither: boolean;
  isOverHorizontal: boolean;
  isOverVertical: boolean;
} => {
  const [isOverHorizontal, isOverVertical] = [
    scrollBars.horizontal,
    scrollBars.vertical,
  ].map((scrollBar) => {
    return (
      scrollBar != null &&
      scrollBar.x <= x &&
      x <= scrollBar.x + scrollBar.width &&
      scrollBar.y <= y &&
      y <= scrollBar.y + scrollBar.height
    );
  });
  const isOverEither = isOverHorizontal || isOverVertical;
  return { isOverEither, isOverHorizontal, isOverVertical };
};
