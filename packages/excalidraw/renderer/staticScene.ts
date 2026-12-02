import {
  applyDarkModeFilter,
  COLOR_WHITE,
  FRAME_STYLE,
  THEME,
  throttleRAF,
} from "@excalidraw/common";
import {
  createBatchRenderContextState,
  createPlaceholderEmbeddableLabel,
  elementWithCanvasCache,
  flushBatchRenderContextState,
  getBoundTextElement,
  getElementAbsoluteCoords,
  getRenderElementWithPositionOverride,
  getTargetFrame,
  invalidateBatchTransform,
  isElementLink,
  isEmbeddableElement,
  isFrameClippable,
  isIframeLikeElement,
  recoverBatchRenderContextStateAfterError,
  renderElement,
  resetBatchRenderContextStateAfterRestore,
  resolveElementRenderState,
  shouldApplyFrameClip,
} from "@excalidraw/element";

import { getRenderEnvironment } from "@excalidraw/element/renderEnvironment";

import type { RenderEnvironment } from "@excalidraw/element/renderEnvironment";

import type {
  ElementRenderState,
  ExcalidrawElementWithCanvas,
} from "@excalidraw/element";

import type {
  ElementsMap,
  ExcalidrawElement,
  ExcalidrawFrameLikeElement,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";

import {
  getExternalLinkImg,
  getElementLinkImg,
  getLinkHandleFromCoords,
} from "../components/hyperlink/helpers";

import {
  bootstrapCanvas,
  getNormalizedCanvasDimensions,
  snapScrollToDevicePixels,
} from "./helpers";

import type { LinkImgStatus } from "../components/hyperlink/helpers";
import type {
  StaticCanvasRenderConfig,
  StaticSceneRenderConfig,
} from "../scene/types";
import type { StaticCanvasAppState, Zoom } from "../types";

/**
 * A render failure is per-element on purpose, on export too: one bad element
 * must not blank the canvas or fail the export, the rest of the scene
 * survives it.
 */
const logElementRenderError = (
  error: unknown,
  element: NonDeletedExcalidrawElement,
) => {
  console.error(
    error,
    element.id,
    element.x,
    element.y,
    element.width,
    element.height,
  );
};

const GridLineColor = {
  [THEME.LIGHT]: {
    bold: "#dddddd",
    regular: "#e5e5e5",
  },
  [THEME.DARK]: {
    bold: applyDarkModeFilter("#dddddd"),
    regular: applyDarkModeFilter("#e5e5e5"),
  },
} as const;

const strokeGrid = (
  context: CanvasRenderingContext2D,
  /** grid cell pixel size */
  gridSize: number,
  /** setting to 1 will disble bold lines */
  gridStep: number,
  scrollX: number,
  scrollY: number,
  zoom: Zoom,
  theme: StaticCanvasRenderConfig["theme"],
  width: number,
  height: number,
  scale: number,
) => {
  const offsetX = (scrollX % gridSize) - gridSize;
  const offsetY = (scrollY % gridSize) - gridSize;

  const actualGridSize = gridSize * zoom.value;
  const drawRegular = actualGridSize >= 10;
  const drawBold = gridStep > 1;
  if (!drawRegular && !drawBold) {
    return;
  }

  const spaceWidth = 1 / zoom.value;

  // scene units → device pixels
  const devicePixels = zoom.value * scale;

  const xEnd = offsetX + width + gridSize * 2;
  const yEnd = offsetY + height + gridSize * 2;
  const vY1 = offsetY - gridSize;
  const vY2 = Math.ceil(yEnd);
  const hX1 = offsetX - gridSize;
  const hX2 = Math.ceil(xEnd);
  const boldMod = gridStep * gridSize;

  // A line at least a device pixel wide is drawn a whole number of device
  // pixels wide and centered to cover them exactly — on the half pixel when
  // the count is odd. Straddling a pixel boundary renders it as two lighter
  // pixels, which is how the grid looked at every zoom but 100%. Thinner
  // lines (zoomed far out) keep their sub-pixel width: their lightness is
  // the point.
  const snapPosition = (
    position: number,
    isWhole: boolean,
    center: number,
  ): number =>
    isWhole
      ? (Math.round(position * devicePixels - center) + center) / devicePixels
      : position;

  context.save();
  try {
    // Pass 1: regular lines (single beginPath + stroke)
    if (drawRegular) {
      // a line is `min(1 / zoom, max)` scene units wide; computed straight in
      // device pixels, so `(1 / zoom) × zoom` never lands just under 1
      const regWidthInDevicePixels = Math.min(scale, devicePixels);
      const regIsWhole = regWidthInDevicePixels >= 1;
      const regWholeWidth = Math.round(regWidthInDevicePixels);
      const regCenter = regWholeWidth % 2 ? 0.5 : 0;
      const regLineWidth = regIsWhole
        ? regWholeWidth / devicePixels
        : regWidthInDevicePixels / devicePixels;

      let hasRegular = false;
      for (let x = offsetX; x < xEnd; x += gridSize) {
        if (drawBold && Math.round(x - scrollX) % boldMod === 0) {
          continue;
        }
        if (!hasRegular) {
          hasRegular = true;
          context.beginPath();
          context.lineWidth = regLineWidth;
          context.setLineDash([
            regLineWidth * 3,
            spaceWidth + (regLineWidth + spaceWidth),
          ]);
          context.strokeStyle = GridLineColor[theme].regular;
        }
        const position = snapPosition(x, regIsWhole, regCenter);
        context.moveTo(position, vY1);
        context.lineTo(position, vY2);
      }

      for (let y = offsetY; y < yEnd; y += gridSize) {
        if (drawBold && Math.round(y - scrollY) % boldMod === 0) {
          continue;
        }
        if (!hasRegular) {
          hasRegular = true;
          context.beginPath();
          context.lineWidth = regLineWidth;
          context.setLineDash([
            regLineWidth * 3,
            spaceWidth + (regLineWidth + spaceWidth),
          ]);
          context.strokeStyle = GridLineColor[theme].regular;
        }
        const position = snapPosition(y, regIsWhole, regCenter);
        context.moveTo(hX1, position);
        context.lineTo(hX2, position);
      }

      if (hasRegular) {
        context.stroke();
      }
    }

    // Pass 2: bold lines (single beginPath + stroke)
    if (drawBold) {
      const boldWidthInDevicePixels = Math.min(scale, 4 * devicePixels);
      const boldIsWhole = boldWidthInDevicePixels >= 1;
      const boldWholeWidth = Math.round(boldWidthInDevicePixels);
      const boldCenter = boldWholeWidth % 2 ? 0.5 : 0;
      const boldLineWidth = boldIsWhole
        ? boldWholeWidth / devicePixels
        : boldWidthInDevicePixels / devicePixels;

      let hasBold = false;
      for (let x = offsetX; x < xEnd; x += gridSize) {
        if (Math.round(x - scrollX) % boldMod !== 0) {
          continue;
        }
        if (!hasBold) {
          hasBold = true;
          context.beginPath();
          context.lineWidth = boldLineWidth;
          context.setLineDash([]);
          context.strokeStyle = GridLineColor[theme].bold;
        }
        const position = snapPosition(x, boldIsWhole, boldCenter);
        context.moveTo(position, vY1);
        context.lineTo(position, vY2);
      }

      for (let y = offsetY; y < yEnd; y += gridSize) {
        if (Math.round(y - scrollY) % boldMod !== 0) {
          continue;
        }
        if (!hasBold) {
          hasBold = true;
          context.beginPath();
          context.lineWidth = boldLineWidth;
          context.setLineDash([]);
          context.strokeStyle = GridLineColor[theme].bold;
        }
        const position = snapPosition(y, boldIsWhole, boldCenter);
        context.moveTo(hX1, position);
        context.lineTo(hX2, position);
      }

      if (hasBold) {
        context.stroke();
      }
    }
  } finally {
    context.restore();
  }
};

export const frameClip = (
  frame: ExcalidrawFrameLikeElement,
  context: CanvasRenderingContext2D,
  renderConfig: StaticCanvasRenderConfig,
  appState: StaticCanvasAppState,
) => {
  context.translate(frame.x + appState.scrollX, frame.y + appState.scrollY);
  context.beginPath();
  if (context.roundRect) {
    context.roundRect(
      0,
      0,
      frame.width,
      frame.height,
      FRAME_STYLE.radius / appState.zoom.value,
    );
  } else {
    context.rect(0, 0, frame.width, frame.height);
  }
  context.clip();
  context.translate(
    -(frame.x + appState.scrollX),
    -(frame.y + appState.scrollY),
  );
};

type LinkIconCanvasCacheType = "regularLink" | "elementLink";

const linkIconCanvasCache = new WeakMap<
  RenderEnvironment,
  Map<string, HTMLCanvasElement>
>();
const LINK_ICON_CACHE_MAX_ENTRIES = 8;

const getLinkIconCacheKey = (
  type: LinkIconCanvasCacheType,
  canvasWidth: number,
  canvasHeight: number,
  backgroundColor: string,
) => `${type}:${canvasWidth}x${canvasHeight}:${backgroundColor}`;

const renderLinkIcon = (
  element: NonDeletedExcalidrawElement,
  context: CanvasRenderingContext2D,
  appState: StaticCanvasAppState,
  elementsMap: ElementsMap,
  renderState: ElementRenderState,
  /** backing-store scale, see StaticCanvasRenderConfig["scale"] */
  scale: number,
  renderEnvironment: RenderEnvironment,
) => {
  if (element.link && !appState.selectedElementIds[element.id]) {
    const [x1, y1, x2, y2] = getElementAbsoluteCoords(element, elementsMap);
    const [x, y, width, height] = getLinkHandleFromCoords(
      [
        x1 + renderState.offset.x,
        y1 + renderState.offset.y,
        x2 + renderState.offset.x,
        y2 + renderState.offset.y,
      ],
      element.angle,
      appState,
    );
    const centerX = x + width / 2;
    const centerY = y + height / 2;
    context.save();
    context.translate(appState.scrollX + centerX, appState.scrollY + centerY);
    context.rotate(element.angle);

    const canvasKey: LinkIconCanvasCacheType = isElementLink(element.link)
      ? "elementLink"
      : "regularLink";

    const linkImg =
      canvasKey === "elementLink"
        ? getElementLinkImg(renderEnvironment)
        : getExternalLinkImg(renderEnvironment);

    if (linkImg.status !== "decoded") {
      context.restore();
      return;
    }

    const canvasWidth = Math.max(
      1,
      Math.floor(width * scale * appState.zoom.value),
    );
    const canvasHeight = Math.max(
      1,
      Math.floor(height * scale * appState.zoom.value),
    );
    const backgroundColor = appState.viewBackgroundColor || COLOR_WHITE;
    const cacheKey = getLinkIconCacheKey(
      canvasKey,
      canvasWidth,
      canvasHeight,
      backgroundColor,
    );

    let cache = linkIconCanvasCache.get(renderEnvironment);
    if (!cache) {
      cache = new Map();
      linkIconCanvasCache.set(renderEnvironment, cache);
    }

    let linkCanvas = cache.get(cacheKey);

    if (linkCanvas) {
      cache.delete(cacheKey);
      cache.set(cacheKey, linkCanvas);
    } else {
      linkCanvas = renderEnvironment.createCanvas();
      linkCanvas.width = canvasWidth;
      linkCanvas.height = canvasHeight;
      cache.set(cacheKey, linkCanvas);
      if (cache.size > LINK_ICON_CACHE_MAX_ENTRIES) {
        const lruKey = cache.keys().next().value;
        if (lruKey !== undefined) {
          cache.delete(lruKey);
        }
      }

      const linkCanvasCacheContext = linkCanvas.getContext("2d")!;
      linkCanvasCacheContext.scale(
        scale * appState.zoom.value,
        scale * appState.zoom.value,
      );

      // Seed a sane default so a corrupted color (silently rejected by the
      // canvas) falls back to white instead of a stale fillStyle.
      linkCanvasCacheContext.fillStyle = COLOR_WHITE;
      linkCanvasCacheContext.fillStyle = backgroundColor;

      linkCanvasCacheContext.fillRect(0, 0, width, height);

      linkCanvasCacheContext.drawImage(linkImg.img, 0, 0, width, height);

      linkCanvasCacheContext.restore();
    }
    context.globalAlpha = renderState.opacity;
    context.drawImage(linkCanvas, x - centerX, y - centerY, width, height);
    context.restore();
  }
};
const DRAG_BACKDROP_MIN_VISIBLE_ELEMENTS = 100;
const DRAG_BACKDROP_MIN_STATIC_ELEMENTS = 50;
const DRAG_BACKDROP_MIN_SLAB_ELEMENTS = 48;
const DRAG_BACKDROP_MAX_TINY_LIVE_SPLIT = 24;
const DRAG_BACKDROP_MAX_SLABS = 4;
const DRAG_BACKDROP_LARGE_CANVAS_AREA = 8_388_608;
const DRAG_BACKDROP_MAX_CANVAS_AREA = 16_777_216;
const OPAQUE_HEX_COLOR_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

type DragStaticBackdropScalars = {
  canvasWidth: number;
  canvasHeight: number;
  scale: number;
  renderConfigScale: number;
  renderEnvironment: RenderEnvironment;
  zoomValue: number;
  scrollX: number;
  scrollY: number;
  theme: StaticCanvasAppState["theme"];
  renderConfigTheme: StaticCanvasRenderConfig["theme"];
  viewBackgroundColor: StaticCanvasAppState["viewBackgroundColor"];
  canvasBackgroundColor: StaticCanvasRenderConfig["canvasBackgroundColor"];
  renderGrid: boolean;
  gridSize: number;
  gridStep: number;
  renderLinks: boolean;
  frameRenderingEnabled: boolean;
  frameRenderingClip: boolean;
  frameRenderingOutline: boolean;
};

type DragBackdropSliceItemSignature = {
  element: NonDeletedExcalidrawElement;
  version: number;
  versionNonce: number;
  elementCanvas: ExcalidrawElementWithCanvas | undefined;
  boundText: ExcalidrawElement | null;
  boundTextVersion: number;
  boundTextVersionNonce: number;
  boundTextCanvas: ExcalidrawElementWithCanvas | undefined;
  allBoundText: ExcalidrawElement | null;
  allBoundTextVersion: number;
  allBoundTextVersionNonce: number;
  containingFrame: ExcalidrawElement | undefined;
  containingFrameVersion: number;
  containingFrameVersionNonce: number;
  orphanContainer: ExcalidrawElement | undefined;
  orphanContainerVersion: number;
  orphanContainerVersionNonce: number;
  image: HTMLImageElement | Promise<HTMLImageElement> | undefined;
  imageMimeType: string | undefined;
  linkImgStatus: LinkImgStatus | undefined;
};

type DragBackdropSlab = {
  /** True only for the single bottom-most slab containing background + grid. */
  hasBackground: boolean;
  canvas: HTMLCanvasElement;
  signature: DragBackdropSliceItemSignature[];
};

type DragStaticBackdropCacheEntry = {
  scalars: DragStaticBackdropScalars;
  slabs: DragBackdropSlab[];
};

const dragStaticBackdropCache = new WeakMap<
  HTMLCanvasElement,
  DragStaticBackdropCacheEntry
>();

const clearDragStaticBackdropCache = (canvas: HTMLCanvasElement) => {
  const entry = dragStaticBackdropCache.get(canvas);
  if (!entry) {
    return;
  }
  for (let i = 0; i < entry.slabs.length; i++) {
    entry.slabs[i].canvas.width = 0;
    entry.slabs[i].canvas.height = 0;
  }
  dragStaticBackdropCache.delete(canvas);
};

const addElementGroupIds = (
  target: Set<string> | null,
  element: ExcalidrawElement,
): Set<string> | null => {
  if (element.groupIds.length === 0) {
    return target;
  }
  const next = target ?? new Set<string>();
  for (let i = 0; i < element.groupIds.length; i++) {
    next.add(element.groupIds[i]);
  }
  return next;
};

const areDragBackdropScalarsEqual = (
  a: DragStaticBackdropScalars,
  b: DragStaticBackdropScalars,
): boolean =>
  a.canvasWidth === b.canvasWidth &&
  a.canvasHeight === b.canvasHeight &&
  a.scale === b.scale &&
  a.renderConfigScale === b.renderConfigScale &&
  a.renderEnvironment === b.renderEnvironment &&
  a.zoomValue === b.zoomValue &&
  a.scrollX === b.scrollX &&
  a.scrollY === b.scrollY &&
  a.theme === b.theme &&
  a.renderConfigTheme === b.renderConfigTheme &&
  a.viewBackgroundColor === b.viewBackgroundColor &&
  a.canvasBackgroundColor === b.canvasBackgroundColor &&
  a.renderGrid === b.renderGrid &&
  a.gridSize === b.gridSize &&
  a.gridStep === b.gridStep &&
  a.renderLinks === b.renderLinks &&
  a.frameRenderingEnabled === b.frameRenderingEnabled &&
  a.frameRenderingClip === b.frameRenderingClip &&
  a.frameRenderingOutline === b.frameRenderingOutline;

const hasUnsupportedStaticSliceElement = (
  paintable: readonly NonDeletedExcalidrawElement[],
  startIdx: number,
  endIdx: number,
  selectedGroupIds: Set<string> | null,
  imageCache: StaticCanvasRenderConfig["imageCache"],
): boolean => {
  for (let i = startIdx; i < endIdx; i++) {
    const element = paintable[i];
    if (selectedGroupIds && element.groupIds.length > 0) {
      for (let g = 0; g < element.groupIds.length; g++) {
        if (selectedGroupIds.has(element.groupIds[g])) {
          return true;
        }
      }
    }
    if (element.type === "image" && element.fileId) {
      const cacheEntry = imageCache.get(element.fileId);
      if (!cacheEntry || cacheEntry.image instanceof Promise) {
        return true;
      }
    }
  }
  return false;
};

const isSliceSignatureValid = (
  signature: readonly DragBackdropSliceItemSignature[],
  paintable: readonly NonDeletedExcalidrawElement[],
  startIdx: number,
  endIdx: number,
  elementsMap: ElementsMap,
  allElementsMap: ElementsMap,
  renderConfig: StaticCanvasRenderConfig,
  renderLinks: boolean,
  renderEnvironment: RenderEnvironment,
): boolean => {
  const length = endIdx - startIdx;
  if (signature.length !== length) {
    return false;
  }

  const canvasCache = elementWithCanvasCache;
  const imageCache = renderConfig.imageCache;
  let lastFrameId: string | null = null;
  let lastFrame: ExcalidrawElement | undefined;

  for (let i = 0; i < length; i++) {
    const sig = signature[i];
    const element = paintable[startIdx + i];
    if (
      sig.element !== element ||
      sig.version !== element.version ||
      sig.versionNonce !== element.versionNonce ||
      sig.elementCanvas !== canvasCache.get(element)
    ) {
      return false;
    }

    let boundText: ExcalidrawElement | null = null;
    let allBoundText: ExcalidrawElement | null = null;
    if (element.boundElements?.length) {
      boundText = getBoundTextElement(element, elementsMap);
      if (element.type === "arrow") {
        allBoundText = getBoundTextElement(element, allElementsMap);
      }
    }
    if (
      sig.boundText !== boundText ||
      (boundText !== null &&
        (sig.boundTextVersion !== boundText.version ||
          sig.boundTextVersionNonce !== boundText.versionNonce ||
          sig.boundTextCanvas !== canvasCache.get(boundText)))
    ) {
      return false;
    }
    if (
      sig.allBoundText !== allBoundText ||
      (allBoundText !== null &&
        (sig.allBoundTextVersion !== allBoundText.version ||
          sig.allBoundTextVersionNonce !== allBoundText.versionNonce))
    ) {
      return false;
    }

    let containingFrame: ExcalidrawElement | undefined;
    const frameId = element.frameId;
    if (frameId !== null) {
      if (frameId === lastFrameId) {
        containingFrame = lastFrame;
      } else {
        containingFrame = elementsMap.get(frameId);
        lastFrameId = frameId;
        lastFrame = containingFrame;
      }
    }
    if (
      sig.containingFrame !== containingFrame ||
      (containingFrame !== undefined &&
        (sig.containingFrameVersion !== containingFrame.version ||
          sig.containingFrameVersionNonce !== containingFrame.versionNonce))
    ) {
      return false;
    }

    const orphanContainer =
      element.type === "text" && element.containerId !== null
        ? allElementsMap.get(element.containerId)
        : undefined;
    if (
      sig.orphanContainer !== orphanContainer ||
      (orphanContainer !== undefined &&
        (sig.orphanContainerVersion !== orphanContainer.version ||
          sig.orphanContainerVersionNonce !== orphanContainer.versionNonce))
    ) {
      return false;
    }

    if (element.type === "image") {
      const cacheEntry =
        element.fileId !== null ? imageCache.get(element.fileId) : undefined;
      if (
        sig.image !== cacheEntry?.image ||
        sig.imageMimeType !== cacheEntry?.mimeType
      ) {
        return false;
      }
    } else if (sig.image !== undefined || sig.imageMimeType !== undefined) {
      return false;
    }

    if (renderLinks && element.link) {
      const linkImg = isElementLink(element.link)
        ? getElementLinkImg(renderEnvironment)
        : getExternalLinkImg(renderEnvironment);
      if (sig.linkImgStatus !== linkImg.status) {
        return false;
      }
    } else if (sig.linkImgStatus !== undefined) {
      return false;
    }
  }

  return true;
};

const buildSliceSignature = (
  paintable: readonly NonDeletedExcalidrawElement[],
  startIdx: number,
  endIdx: number,
  elementsMap: ElementsMap,
  allElementsMap: ElementsMap,
  renderConfig: StaticCanvasRenderConfig,
  renderLinks: boolean,
  renderEnvironment: RenderEnvironment,
): DragBackdropSliceItemSignature[] => {
  const length = endIdx - startIdx;
  const signature = new Array<DragBackdropSliceItemSignature>(length);
  const canvasCache = elementWithCanvasCache;
  const imageCache = renderConfig.imageCache;
  let lastFrameId: string | null = null;
  let lastFrame: ExcalidrawElement | undefined;

  for (let i = 0; i < length; i++) {
    const element = paintable[startIdx + i];
    let boundText: ExcalidrawElement | null = null;
    let allBoundText: ExcalidrawElement | null = null;
    if (element.boundElements?.length) {
      boundText = getBoundTextElement(element, elementsMap);
      if (element.type === "arrow") {
        allBoundText = getBoundTextElement(element, allElementsMap);
      }
    }

    let containingFrame: ExcalidrawElement | undefined;
    const frameId = element.frameId;
    if (frameId !== null) {
      if (frameId === lastFrameId) {
        containingFrame = lastFrame;
      } else {
        containingFrame = elementsMap.get(frameId);
        lastFrameId = frameId;
        lastFrame = containingFrame;
      }
    }
    const orphanContainer =
      element.type === "text" && element.containerId !== null
        ? allElementsMap.get(element.containerId)
        : undefined;

    let image: HTMLImageElement | Promise<HTMLImageElement> | undefined;
    let imageMimeType: string | undefined;
    if (element.type === "image" && element.fileId !== null) {
      const cacheEntry = imageCache.get(element.fileId);
      image = cacheEntry?.image;
      imageMimeType = cacheEntry?.mimeType;
    }

    let linkImgStatus: LinkImgStatus | undefined;
    if (renderLinks && element.link) {
      const linkImg = isElementLink(element.link)
        ? getElementLinkImg(renderEnvironment)
        : getExternalLinkImg(renderEnvironment);
      linkImgStatus = linkImg.status;
    }

    signature[i] = {
      element,
      version: element.version,
      versionNonce: element.versionNonce,
      elementCanvas: canvasCache.get(element),
      boundText,
      boundTextVersion: boundText ? boundText.version : -1,
      boundTextVersionNonce: boundText ? boundText.versionNonce : -1,
      boundTextCanvas: boundText ? canvasCache.get(boundText) : undefined,
      allBoundText,
      allBoundTextVersion: allBoundText ? allBoundText.version : -1,
      allBoundTextVersionNonce: allBoundText ? allBoundText.versionNonce : -1,
      containingFrame,
      containingFrameVersion: containingFrame ? containingFrame.version : -1,
      containingFrameVersionNonce: containingFrame
        ? containingFrame.versionNonce
        : -1,
      orphanContainer,
      orphanContainerVersion: orphanContainer ? orphanContainer.version : -1,
      orphanContainerVersionNonce: orphanContainer
        ? orphanContainer.versionNonce
        : -1,
      image,
      imageMimeType,
      linkImgStatus,
    };
  }

  return signature;
};

const collectFrameInsertionBoundaries = (
  paintable: readonly NonDeletedExcalidrawElement[],
  isDynamicFlags: Uint8Array,
  elementsMap: ElementsMap,
): number[] => {
  const boundaryByFrameId = new Map<string, number>();
  let lastFrameId: string | null = null;
  let lastFrame: ExcalidrawElement | undefined;
  for (let i = 0; i < paintable.length; i++) {
    if (isDynamicFlags[i]) {
      continue;
    }
    const el = paintable[i];
    if ((el.type === "frame" || el.type === "magicframe") && !el.locked) {
      boundaryByFrameId.set(el.id, i);
    } else if (el.frameId !== null) {
      const frameId = el.frameId;
      let frame: ExcalidrawElement | undefined;
      if (frameId === lastFrameId) {
        frame = lastFrame;
      } else {
        frame = elementsMap.get(frameId);
        lastFrameId = frameId;
        lastFrame = frame;
      }
      if (
        frame &&
        (frame.type === "frame" || frame.type === "magicframe") &&
        !frame.locked
      ) {
        boundaryByFrameId.set(frameId, i + 1);
      }
    }
  }
  if (boundaryByFrameId.size === 0) {
    return [];
  }
  return Array.from(new Set(boundaryByFrameId.values())).sort((a, b) => a - b);
};

type DragPlanPiece =
  | {
      kind: "reused-slab";
      slab: DragBackdropSlab;
      startIdx: number;
      endIdx: number;
    }
  | {
      kind: "uncovered";
      hasBackground: boolean;
      startIdx: number;
      endIdx: number;
    }
  | {
      kind: "live";
      startIdx: number;
      endIdx: number;
    };

type DragRenderStep =
  | {
      kind: "reused-slab";
      slab: DragBackdropSlab;
      startIdx: number;
      endIdx: number;
    }
  | {
      kind: "bake-slab";
      hasBackground: boolean;
      startIdx: number;
      endIdx: number;
      bakedSlab?: DragBackdropSlab;
    }
  | {
      kind: "live";
      startIdx: number;
      endIdx: number;
    };

const splitSpanAtFrameBoundaries = (
  span: { hasBackground: boolean; startIdx: number; endIdx: number },
  frameBoundaries: readonly number[],
  extraSplitsBudget: { remaining: number },
  depth = 0,
): Array<{ hasBackground: boolean; startIdx: number; endIdx: number }> => {
  const { hasBackground, startIdx: s, endIdx: e } = span;
  const length = e - s;
  if (
    frameBoundaries.length === 0 ||
    length < DRAG_BACKDROP_MIN_SLAB_ELEMENTS ||
    depth >= 2
  ) {
    return [span];
  }

  // Prefer the highest interior frame boundary leaving a cacheable upper tail
  // (>= DRAG_BACKDROP_MIN_SLAB_ELEMENTS) with zero interior frame boundaries
  // above it, so entering ANY lower frame never invalidates the upper slab.
  let chosenBoundary = -1;
  let consumesExtraSplit = false;
  for (let i = frameBoundaries.length - 1; i >= 0; i--) {
    const b = frameBoundaries[i];
    if (b <= s || b >= e) {
      continue;
    }
    const leftLen = b - s;
    const rightLen = e - b;
    if (rightLen < DRAG_BACKDROP_MIN_SLAB_ELEMENTS) {
      continue;
    }
    if (hasBackground) {
      if (extraSplitsBudget.remaining > 0) {
        chosenBoundary = b;
        consumesExtraSplit = true;
        break;
      }
    } else if (leftLen <= DRAG_BACKDROP_MAX_TINY_LIVE_SPLIT) {
      // Zero extra slab slot: tiny prefix stays live, large tail is cached.
      chosenBoundary = b;
      consumesExtraSplit = false;
      break;
    } else if (
      leftLen >= DRAG_BACKDROP_MIN_SLAB_ELEMENTS &&
      extraSplitsBudget.remaining > 0
    ) {
      chosenBoundary = b;
      consumesExtraSplit = true;
      break;
    }
  }

  // Fallback: all frame boundaries sit near the top of the span — split at the
  // lowest boundary that leaves a cacheable bottom slab and a tiny live tail.
  if (chosenBoundary === -1) {
    for (let i = 0; i < frameBoundaries.length; i++) {
      const b = frameBoundaries[i];
      if (b <= s || b >= e) {
        continue;
      }
      const leftLen = b - s;
      const rightLen = e - b;
      if (
        leftLen >= DRAG_BACKDROP_MIN_SLAB_ELEMENTS &&
        rightLen <= DRAG_BACKDROP_MAX_TINY_LIVE_SPLIT
      ) {
        chosenBoundary = b;
        consumesExtraSplit = false;
        break;
      }
    }
  }

  if (chosenBoundary === -1) {
    return [span];
  }

  if (consumesExtraSplit) {
    extraSplitsBudget.remaining--;
  }

  const leftSpan = {
    hasBackground,
    startIdx: s,
    endIdx: chosenBoundary,
  };
  const rightSpan = {
    hasBackground: false,
    startIdx: chosenBoundary,
    endIdx: e,
  };

  if (
    extraSplitsBudget.remaining > 0 &&
    leftSpan.endIdx - leftSpan.startIdx >= DRAG_BACKDROP_MIN_SLAB_ELEMENTS * 2
  ) {
    return [
      ...splitSpanAtFrameBoundaries(
        leftSpan,
        frameBoundaries,
        extraSplitsBudget,
        depth + 1,
      ),
      rightSpan,
    ];
  }

  return [leftSpan, rightSpan];
};

const DEFAULT_RENDER_OFFSET = Object.freeze({ x: 0, y: 0 } as const);
const DEFAULT_ELEMENT_RENDER_STATE: Readonly<ElementRenderState> =
  Object.freeze({
    opacity: 1,
    offset: DEFAULT_RENDER_OFFSET,
  });

const _renderStaticScene = ({
  canvas,
  rc,
  elementsMap,
  allElementsMap,
  visibleElements,
  scale,
  appState: unsnappedAppState,
  renderConfig,
}: StaticSceneRenderConfig) => {
  if (canvas === null) {
    return;
  }

  const { renderGrid = true, isExporting } = renderConfig;
  const renderLinks = renderConfig.renderLinks !== false;
  const renderEnvironment = getRenderEnvironment(
    renderConfig.renderEnvironment,
  );
  // export draws vectors, not cached bitmaps — nothing to keep on the grid
  const appState = isExporting
    ? unsnappedAppState
    : snapScrollToDevicePixels(unsnappedAppState, scale);

  const [normalizedWidth, normalizedHeight] = getNormalizedCanvasDimensions(
    canvas,
    scale,
  );

  const hasNoRenderConfigModifiers =
    (!renderConfig.elementRenderOverrides ||
      renderConfig.elementRenderOverrides.size === 0) &&
    renderConfig.elementsPendingErasure.size === 0 &&
    (!renderConfig.pendingFlowchartNodes ||
      renderConfig.pendingFlowchartNodes.length === 0);

  const canClipFrames =
    appState.frameRendering.enabled && appState.frameRendering.clip;
  const isDraggingSelected = appState.selectedElementsAreBeingDragged;

  let cachedTargetFrame: ExcalidrawFrameLikeElement | null = null;
  let cachedTargetFrameFromMap = false;
  let cachedResolvedFrame: ExcalidrawFrameLikeElement | null = null;
  let cachedFrameIsTranslated = false;

  const getRenderState = (element: ExcalidrawElement): ElementRenderState => {
    if (hasNoRenderConfigModifiers && element.opacity === 100) {
      const frameId = element.frameId;
      if (!frameId) {
        return DEFAULT_ELEMENT_RENDER_STATE;
      }
      const containingFrame =
        cachedTargetFrameFromMap &&
        cachedTargetFrame !== null &&
        cachedTargetFrame.id === frameId
          ? cachedTargetFrame
          : elementsMap.get(frameId) ?? null;
      if (containingFrame === null || containingFrame.opacity === 100) {
        return DEFAULT_ELEMENT_RENDER_STATE;
      }
    }
    return resolveElementRenderState(
      element,
      elementsMap,
      renderConfig,
      allElementsMap,
    );
  };

  const resolveFrameWithOverride = (
    targetFrame: ExcalidrawFrameLikeElement,
    fromElementsMap: boolean,
  ): {
    frame: ExcalidrawFrameLikeElement;
    isFrameTranslated: boolean;
  } => {
    if (cachedTargetFrame === targetFrame && cachedResolvedFrame !== null) {
      if (fromElementsMap) {
        cachedTargetFrameFromMap = true;
      }
      return {
        frame: cachedResolvedFrame,
        isFrameTranslated: cachedFrameIsTranslated,
      };
    }
    const frameState = getRenderState(targetFrame);
    const frame = getRenderElementWithPositionOverride(
      targetFrame,
      frameState.offset,
    );
    const isFrameTranslated =
      frameState.offset.x !== 0 || frameState.offset.y !== 0;
    cachedTargetFrame = targetFrame;
    cachedTargetFrameFromMap = fromElementsMap;
    cachedResolvedFrame = frame;
    cachedFrameIsTranslated = isFrameTranslated;
    return { frame, isFrameTranslated };
  };

  const resolveActiveClipFrame = (
    element: NonDeletedExcalidrawElement,
    renderState: ElementRenderState,
    inFrameGroupsMap: Map<string, boolean>,
  ): ExcalidrawFrameLikeElement | null => {
    if (!canClipFrames) {
      return null;
    }
    const type = element.type;
    if (type === "arrow") {
      return null;
    }

    // Fast path: when not dragging (or for unselected, ungrouped elements
    // during drag), a non-arrow non-bound-text element's clip target is
    // strictly its containing frame (if any) and `shouldApplyFrameClip` always
    // evaluates to true without mutating or reading `inFrameGroupsMap`.
    if (
      (type !== "text" || !element.containerId) &&
      (!isDraggingSelected ||
        (!appState.selectedElementIds[element.id] &&
          element.groupIds.length === 0))
    ) {
      const frameId = element.frameId;
      if (!frameId) {
        return null;
      }
      if (
        cachedTargetFrameFromMap &&
        cachedTargetFrame !== null &&
        cachedTargetFrame.id === frameId &&
        cachedResolvedFrame !== null
      ) {
        return cachedResolvedFrame;
      }
      const targetFrame = elementsMap.get(frameId) as
        | ExcalidrawFrameLikeElement
        | undefined;
      if (!targetFrame) {
        return null;
      }
      return resolveFrameWithOverride(targetFrame, true).frame;
    }

    if (
      !(element.frameId || appState.frameToHighlight?.id) ||
      !isFrameClippable(element, elementsMap)
    ) {
      return null;
    }
    const targetFrame = getTargetFrame(element, elementsMap, appState);
    if (!targetFrame) {
      return null;
    }
    const { frame, isFrameTranslated } = resolveFrameWithOverride(
      targetFrame,
      elementsMap.get(targetFrame.id) === targetFrame,
    );
    const isElementTranslated =
      renderState.offset.x !== 0 || renderState.offset.y !== 0;
    if (
      (element.frameId === frame.id &&
        (isElementTranslated || isFrameTranslated)) ||
      shouldApplyFrameClip(
        getRenderElementWithPositionOverride(element, renderState.offset),
        frame,
        appState,
        elementsMap,
        inFrameGroupsMap,
      )
    ) {
      return frame;
    }
    return null;
  };

  const clipElementToFrame = (
    targetContext: CanvasRenderingContext2D,
    element: NonDeletedExcalidrawElement,
    renderState: ElementRenderState,
    inFrameGroupsMap: Map<string, boolean>,
  ): boolean => {
    const frame = resolveActiveClipFrame(
      element,
      renderState,
      inFrameGroupsMap,
    );
    if (!frame) {
      return false;
    }
    targetContext.save();
    try {
      frameClip(frame, targetContext, renderConfig, appState);
    } catch (error) {
      targetContext.restore();
      throw error;
    }
    return true;
  };

  const renderBatchedElements = (
    targetContext: CanvasRenderingContext2D,
    elements: readonly NonDeletedExcalidrawElement[],
    startIdx: number,
    endIdx: number,
    inFrameGroupsMap: Map<string, boolean>,
    iframeElementsOut: NonDeletedExcalidrawElement[] | null,
  ) => {
    const batchState = !isExporting
      ? createBatchRenderContextState(targetContext)
      : null;
    let activeClipId: string | null = null;
    let activeClipX = 0;
    let activeClipY = 0;
    let activeClipWidth = 0;
    let activeClipHeight = 0;

    const closeActiveClip = () => {
      if (activeClipId !== null) {
        activeClipId = null;
        targetContext.restore();
        if (batchState) {
          resetBatchRenderContextStateAfterRestore(batchState);
        }
      }
    };

    const ensureActiveClip = (nextFrame: ExcalidrawFrameLikeElement | null) => {
      if (!nextFrame) {
        closeActiveClip();
        return;
      }
      if (
        activeClipId === nextFrame.id &&
        activeClipX === nextFrame.x &&
        activeClipY === nextFrame.y &&
        activeClipWidth === nextFrame.width &&
        activeClipHeight === nextFrame.height
      ) {
        return;
      }
      closeActiveClip();
      if (batchState) {
        flushBatchRenderContextState(targetContext, batchState);
      }
      targetContext.save();
      try {
        frameClip(nextFrame, targetContext, renderConfig, appState);
      } catch (error) {
        targetContext.restore();
        if (batchState) {
          resetBatchRenderContextStateAfterRestore(batchState);
        }
        throw error;
      }
      if (batchState) {
        invalidateBatchTransform(batchState);
      }
      activeClipId = nextFrame.id;
      activeClipX = nextFrame.x;
      activeClipY = nextFrame.y;
      activeClipWidth = nextFrame.width;
      activeClipHeight = nextFrame.height;
    };

    try {
      for (let i = startIdx; i < endIdx; i++) {
        const element = elements[i];
        if (iframeElementsOut !== null) {
          if (element.type === "iframe" || element.type === "embeddable") {
            iframeElementsOut.push(element);
            continue;
          }
          if (
            element.type === "text" &&
            element.containerId &&
            elementsMap.has(element.containerId)
          ) {
            // will be rendered with the container
            continue;
          }
        }

        try {
          const boundTextElement = element.boundElements?.length
            ? getBoundTextElement(element, elementsMap)
            : null;

          const renderState = getRenderState(element);
          const clipFrame = resolveActiveClipFrame(
            element,
            renderState,
            inFrameGroupsMap,
          );
          ensureActiveClip(clipFrame);

          renderElement(
            element,
            elementsMap,
            allElementsMap,
            rc,
            targetContext,
            renderConfig,
            appState,
            renderState,
            batchState ?? undefined,
          );

          if (boundTextElement) {
            renderElement(
              boundTextElement,
              elementsMap,
              allElementsMap,
              rc,
              targetContext,
              renderConfig,
              appState,
              getRenderState(boundTextElement),
              batchState ?? undefined,
            );
          }

          if (
            !isExporting &&
            renderLinks &&
            element.link &&
            !appState.selectedElementIds[element.id]
          ) {
            closeActiveClip();
            if (batchState) {
              flushBatchRenderContextState(targetContext, batchState);
            }
            renderLinkIcon(
              element,
              targetContext,
              appState,
              elementsMap,
              renderState,
              scale,
              renderEnvironment,
            );
          }
        } catch (error) {
          if (activeClipId !== null) {
            closeActiveClip();
          } else if (batchState) {
            recoverBatchRenderContextStateAfterError(targetContext, batchState);
          }
          logElementRenderError(error, element);
        }
      }
    } finally {
      closeActiveClip();
      if (batchState) {
        flushBatchRenderContextState(targetContext, batchState);
      }
    }
  };

  const renderPaintableSlice = (
    targetContext: CanvasRenderingContext2D,
    slice: readonly NonDeletedExcalidrawElement[],
    startIdx: number,
    endIdx: number,
    inFrameGroupsMap: Map<string, boolean>,
  ) => {
    renderBatchedElements(
      targetContext,
      slice,
      startIdx,
      endIdx,
      inFrameGroupsMap,
      null,
    );
  };

  const renderIframeElements = (
    targetContext: CanvasRenderingContext2D,
    elements: readonly NonDeletedExcalidrawElement[],
    inFrameGroupsMap: Map<string, boolean>,
  ) => {
    for (const element of elements) {
      try {
        const renderState = getRenderState(element);
        const didClip = clipElementToFrame(
          targetContext,
          element,
          renderState,
          inFrameGroupsMap,
        );
        try {
          renderElement(
            element,
            elementsMap,
            allElementsMap,
            rc,
            targetContext,
            renderConfig,
            appState,
            renderState,
          );

          if (
            isIframeLikeElement(element) &&
            (isExporting ||
              (isEmbeddableElement(element) &&
                renderConfig.embedsValidationStatus.get(element.id) !==
                  true)) &&
            element.width &&
            element.height
          ) {
            const label = {
              ...createPlaceholderEmbeddableLabel(
                element,
                renderConfig.renderEnvironment,
              ),
              // Synthetic visual: resolve overrides and frame opacity through
              // its owner, without creating another animation target.
              id: element.id,
              frameId: element.frameId,
            };
            renderElement(
              label,
              elementsMap,
              allElementsMap,
              rc,
              targetContext,
              renderConfig,
              appState,
            );
          }
          if (!isExporting && renderLinks) {
            renderLinkIcon(
              element,
              targetContext,
              appState,
              elementsMap,
              renderState,
              scale,
              renderEnvironment,
            );
          }
        } finally {
          if (didClip) {
            targetContext.restore();
          }
        }
      } catch (error) {
        logElementRenderError(error, element);
      }
    }
  };

  const tryRenderWithDragBackdropCache = (): boolean => {
    const canUseDragBackdropCache =
      !isExporting &&
      appState.selectedElementsAreBeingDragged &&
      !renderConfig.clipToFrame &&
      renderConfig.elementsPendingErasure.size === 0 &&
      !renderConfig.pendingFlowchartNodes?.length &&
      !renderConfig.elementRenderOverrides?.size &&
      !appState.croppingElementId &&
      appState.openDialog?.name !== "elementLinkSelector" &&
      !appState.editingGroupId &&
      !appState.shouldCacheIgnoreZoom &&
      canvas.width > 0 &&
      canvas.height > 0 &&
      canvas.width * canvas.height <= DRAG_BACKDROP_MAX_CANVAS_AREA &&
      Number.isFinite(scale) &&
      scale > 0 &&
      Number.isFinite(appState.zoom.value) &&
      appState.zoom.value > 0 &&
      visibleElements.length >= DRAG_BACKDROP_MIN_VISIBLE_ELEMENTS;

    if (!canUseDragBackdropCache) {
      clearDragStaticBackdropCache(canvas);
      return false;
    }

    const selectedElementIds = appState.selectedElementIds;
    const isDirectlyMoving = (
      element: ExcalidrawElement | undefined,
    ): boolean =>
      Boolean(
        element &&
          (selectedElementIds[element.id] ||
            (element.frameId !== null && selectedElementIds[element.frameId])),
      );

    const paintable: NonDeletedExcalidrawElement[] = [];
    const iframeElements: NonDeletedExcalidrawElement[] = [];
    const isDynamicFlags = new Uint8Array(visibleElements.length);
    let totalDynamicCount = 0;
    let hasSelectedFrame = false;
    let dynamicContainerIds: Set<string> | null = null;
    let selectedGroupIds: Set<string> | null = null;

    for (let i = 0; i < visibleElements.length; i++) {
      const element = visibleElements[i];
      if (element.type === "iframe" || element.type === "embeddable") {
        iframeElements.push(element);
        if (isDirectlyMoving(element)) {
          selectedGroupIds = addElementGroupIds(selectedGroupIds, element);
        }
        continue;
      }
      if (
        element.type === "text" &&
        element.containerId &&
        elementsMap.has(element.containerId)
      ) {
        if (isDirectlyMoving(element)) {
          if (!dynamicContainerIds) {
            dynamicContainerIds = new Set();
          }
          dynamicContainerIds.add(element.containerId);
          selectedGroupIds = addElementGroupIds(selectedGroupIds, element);
        }
        continue;
      }

      const paintIdx = paintable.length;
      paintable.push(element);

      let isDynamic = false;
      if (isDirectlyMoving(element)) {
        isDynamic = true;
        if (
          element.type === "frame" ||
          element.type === "magicframe" ||
          (element.frameId !== null && selectedElementIds[element.frameId])
        ) {
          hasSelectedFrame = true;
        }
        selectedGroupIds = addElementGroupIds(selectedGroupIds, element);
      } else if (dynamicContainerIds?.has(element.id)) {
        isDynamic = true;
        selectedGroupIds = addElementGroupIds(selectedGroupIds, element);
      } else if (element.boundElements?.length) {
        const boundText = getBoundTextElement(element, elementsMap);
        if (boundText && isDirectlyMoving(boundText)) {
          isDynamic = true;
          selectedGroupIds = addElementGroupIds(selectedGroupIds, element);
          selectedGroupIds = addElementGroupIds(selectedGroupIds, boundText);
        }
      }

      if (!isDynamic) {
        if (element.type === "arrow") {
          if (
            (element.startBinding &&
              isDirectlyMoving(
                allElementsMap.get(element.startBinding.elementId),
              )) ||
            (element.endBinding &&
              isDirectlyMoving(
                allElementsMap.get(element.endBinding.elementId),
              ))
          ) {
            isDynamic = true;
          }
        } else if (element.type === "text" && element.containerId !== null) {
          if (isDirectlyMoving(allElementsMap.get(element.containerId))) {
            isDynamic = true;
          }
        }
      }

      if (isDynamic) {
        isDynamicFlags[paintIdx] = 1;
        totalDynamicCount++;
      }
    }

    if (dynamicContainerIds) {
      for (let i = 0; i < paintable.length; i++) {
        if (isDynamicFlags[i]) {
          continue;
        }
        const element = paintable[i];
        if (dynamicContainerIds.has(element.id)) {
          isDynamicFlags[i] = 1;
          totalDynamicCount++;
          selectedGroupIds = addElementGroupIds(selectedGroupIds, element);
        }
      }
    }

    const paintableLength = paintable.length;
    const totalStaticCount = paintableLength - totalDynamicCount;
    if (totalStaticCount < DRAG_BACKDROP_MIN_STATIC_ELEMENTS) {
      clearDragStaticBackdropCache(canvas);
      return false;
    }

    const context = canvas.getContext("2d");
    if (!context) {
      clearDragStaticBackdropCache(canvas);
      return false;
    }

    let cachedEntry = dragStaticBackdropCache.get(canvas);
    if (
      cachedEntry &&
      cachedEntry.scalars.renderEnvironment !== renderEnvironment
    ) {
      clearDragStaticBackdropCache(canvas);
      cachedEntry = undefined;
    }

    const nextScalars: DragStaticBackdropScalars = {
      canvasWidth: canvas.width,
      canvasHeight: canvas.height,
      scale,
      renderConfigScale: renderConfig.scale,
      renderEnvironment,
      zoomValue: appState.zoom.value,
      scrollX: appState.scrollX,
      scrollY: appState.scrollY,
      theme: appState.theme,
      renderConfigTheme: renderConfig.theme,
      viewBackgroundColor: appState.viewBackgroundColor,
      canvasBackgroundColor: renderConfig.canvasBackgroundColor,
      renderGrid,
      gridSize: appState.gridSize,
      gridStep: appState.gridStep,
      renderLinks,
      frameRenderingEnabled: appState.frameRendering.enabled,
      frameRenderingClip: appState.frameRendering.clip,
      frameRenderingOutline: appState.frameRendering.outline,
    };

    const validCachedEntry =
      cachedEntry &&
      areDragBackdropScalarsEqual(cachedEntry.scalars, nextScalars)
        ? cachedEntry
        : undefined;

    const maxSlabs =
      canvas.width * canvas.height > DRAG_BACKDROP_LARGE_CANVAS_AREA
        ? 2
        : DRAG_BACKDROP_MAX_SLABS;

    // Stage 1: Partition `paintable` into alternating static and dynamic runs.
    // Run 0 is always a static prefix starting at 0 (possibly empty `[0, 0)`)
    // that anchors the single `hasBackground: true` slab.
    const rawRuns: Array<{
      isDynamic: boolean;
      startIdx: number;
      endIdx: number;
    }> = [];
    if (paintableLength === 0 || isDynamicFlags[0]) {
      rawRuns.push({ isDynamic: false, startIdx: 0, endIdx: 0 });
    }
    let runStart = 0;
    while (runStart < paintableLength) {
      const runIsDynamic = isDynamicFlags[runStart] === 1;
      let runEnd = runStart + 1;
      while (
        runEnd < paintableLength &&
        (isDynamicFlags[runEnd] === 1) === runIsDynamic
      ) {
        runEnd++;
      }
      rawRuns.push({
        isDynamic: runIsDynamic,
        startIdx: runStart,
        endIdx: runEnd,
      });
      runStart = runEnd;
    }

    // Stage 2: Match valid cached slabs against static runs first so frame
    // crossings and z-span shifts reuse existing offscreen canvases with zero
    // re-bake whenever possible.
    const cachedSlabs = validCachedEntry ? validCachedEntry.slabs : [];
    const reusedSlabFlags = new Array<boolean>(cachedSlabs.length).fill(false);

    let bgSlabIdx = -1;
    const overlaySlabIndices: number[] = [];
    for (let i = 0; i < cachedSlabs.length; i++) {
      if (cachedSlabs[i].hasBackground) {
        bgSlabIdx = i;
      } else if (cachedSlabs[i].signature.length > 0) {
        overlaySlabIndices.push(i);
      }
    }

    const tryMatchOverlaySlabAt = (pos: number, rangeEnd: number): number => {
      const firstEl = paintable[pos];
      for (let k = 0; k < overlaySlabIndices.length; k++) {
        const slabIdx = overlaySlabIndices[k];
        if (reusedSlabFlags[slabIdx]) {
          continue;
        }
        const slab = cachedSlabs[slabIdx];
        const len = slab.signature.length;
        if (
          pos + len <= rangeEnd &&
          slab.signature[0].element === firstEl &&
          slab.signature[len - 1].element === paintable[pos + len - 1] &&
          !hasUnsupportedStaticSliceElement(
            paintable,
            pos,
            pos + len,
            selectedGroupIds,
            renderConfig.imageCache,
          ) &&
          isSliceSignatureValid(
            slab.signature,
            paintable,
            pos,
            pos + len,
            elementsMap,
            allElementsMap,
            renderConfig,
            renderLinks,
            renderEnvironment,
          )
        ) {
          reusedSlabFlags[slabIdx] = true;
          return slabIdx;
        }
      }
      return -1;
    };

    const pieces: DragPlanPiece[] = [];
    let reusedCount = 0;
    let hasRemainingOverlayToMatch = overlaySlabIndices.length > 0;

    const appendMatchedOverlayRange = (
      rangeStart: number,
      rangeEnd: number,
      firstUncoveredHasBackground: boolean,
    ) => {
      let pos = rangeStart;
      let pendingBg = firstUncoveredHasBackground;
      while (pos < rangeEnd) {
        let matchedIdx = -1;
        let matchPos = -1;

        if (hasRemainingOverlayToMatch) {
          let anyLeft = false;
          for (let k = 0; k < overlaySlabIndices.length; k++) {
            if (!reusedSlabFlags[overlaySlabIndices[k]]) {
              anyLeft = true;
              break;
            }
          }
          if (!anyLeft) {
            hasRemainingOverlayToMatch = false;
          }
        }

        if (hasRemainingOverlayToMatch) {
          matchedIdx = tryMatchOverlaySlabAt(pos, rangeEnd);
          if (matchedIdx !== -1) {
            matchPos = pos;
          } else {
            for (let scan = pos + 1; scan < rangeEnd; scan++) {
              const found = tryMatchOverlaySlabAt(scan, rangeEnd);
              if (found !== -1) {
                matchedIdx = found;
                matchPos = scan;
                break;
              }
            }
          }
        }

        if (matchedIdx !== -1) {
          if (matchPos > pos || pendingBg) {
            pieces.push({
              kind: "uncovered",
              hasBackground: pendingBg,
              startIdx: pos,
              endIdx: matchPos,
            });
            pendingBg = false;
          }
          const slab = cachedSlabs[matchedIdx];
          pieces.push({
            kind: "reused-slab",
            slab,
            startIdx: matchPos,
            endIdx: matchPos + slab.signature.length,
          });
          reusedCount++;
          pos = matchPos + slab.signature.length;
        } else {
          pieces.push({
            kind: "uncovered",
            hasBackground: pendingBg,
            startIdx: pos,
            endIdx: rangeEnd,
          });
          pendingBg = false;
          pos = rangeEnd;
        }
      }

      if (pendingBg) {
        pieces.push({
          kind: "uncovered",
          hasBackground: true,
          startIdx: rangeStart,
          endIdx: rangeStart,
        });
      }
    };

    for (let r = 0; r < rawRuns.length; r++) {
      const run = rawRuns[r];
      if (run.isDynamic) {
        pieces.push({
          kind: "live",
          startIdx: run.startIdx,
          endIdx: run.endIdx,
        });
        continue;
      }

      if (r === 0) {
        let reusedBg = false;
        if (bgSlabIdx !== -1) {
          const bgSlab = cachedSlabs[bgSlabIdx];
          const bgLen = bgSlab.signature.length;
          // On tight 4K slab budgets (`maxSlabs <= 2`), avoid retaining an
          // empty `[0, 0)` background slab when Run 0 now has a large static
          // prefix with no matching overlay slab starting at 0.
          const skipEmptyBgOnTightBudget =
            bgLen === 0 &&
            run.endIdx >= DRAG_BACKDROP_MIN_SLAB_ELEMENTS &&
            maxSlabs <= 2 &&
            !overlaySlabIndices.some((idx) => {
              if (reusedSlabFlags[idx]) {
                return false;
              }
              const sig = cachedSlabs[idx].signature;
              return (
                sig.length <= run.endIdx &&
                sig[0].element === paintable[0] &&
                sig[sig.length - 1].element === paintable[sig.length - 1]
              );
            });

          if (
            !skipEmptyBgOnTightBudget &&
            bgLen <= run.endIdx &&
            !hasUnsupportedStaticSliceElement(
              paintable,
              0,
              bgLen,
              selectedGroupIds,
              renderConfig.imageCache,
            ) &&
            isSliceSignatureValid(
              bgSlab.signature,
              paintable,
              0,
              bgLen,
              elementsMap,
              allElementsMap,
              renderConfig,
              renderLinks,
              renderEnvironment,
            )
          ) {
            reusedSlabFlags[bgSlabIdx] = true;
            reusedCount++;
            reusedBg = true;
            pieces.push({
              kind: "reused-slab",
              slab: bgSlab,
              startIdx: 0,
              endIdx: bgLen,
            });
            if (bgLen < run.endIdx) {
              appendMatchedOverlayRange(bgLen, run.endIdx, false);
            }
          }
        }
        if (!reusedBg) {
          appendMatchedOverlayRange(0, run.endIdx, true);
        }
      } else {
        appendMatchedOverlayRange(run.startIdx, run.endIdx, false);
      }
    }

    // Stage 3: Pre-split large uncovered static spans at unlocked visible frame
    // insertion boundaries, then allocate remaining slab budget to the largest
    // safe static spans.
    let hasUncoveredPiece = false;
    let needBgBake = 0;
    let largeUncoveredOverlayCount = 0;
    for (let i = 0; i < pieces.length; i++) {
      const piece = pieces[i];
      if (piece.kind !== "uncovered") {
        continue;
      }
      hasUncoveredPiece = true;
      if (piece.hasBackground) {
        needBgBake = 1;
      } else if (
        piece.endIdx - piece.startIdx >=
        DRAG_BACKDROP_MIN_SLAB_ELEMENTS
      ) {
        largeUncoveredOverlayCount++;
      }
    }

    let expandedPieces: DragPlanPiece[];
    let bakeOverlayPieceIndices: Set<number> | null = null;
    if (!hasUncoveredPiece) {
      expandedPieces = pieces;
    } else {
      const spareOverlaySlots = Math.max(
        0,
        maxSlabs - reusedCount - needBgBake,
      );
      const frameBoundaries =
        !hasSelectedFrame && appState.frameRendering.enabled
          ? collectFrameInsertionBoundaries(
              paintable,
              isDynamicFlags,
              elementsMap,
            )
          : [];
      const extraSplitsBudget = {
        remaining: Math.max(0, spareOverlaySlots - largeUncoveredOverlayCount),
      };

      expandedPieces = [];
      for (let i = 0; i < pieces.length; i++) {
        const piece = pieces[i];
        if (piece.kind !== "uncovered") {
          expandedPieces.push(piece);
          continue;
        }
        const splitSpans =
          frameBoundaries.length > 0
            ? splitSpanAtFrameBoundaries(
                piece,
                frameBoundaries,
                extraSplitsBudget,
              )
            : [piece];
        for (let s = 0; s < splitSpans.length; s++) {
          expandedPieces.push({
            kind: "uncovered",
            hasBackground: splitSpans[s].hasBackground,
            startIdx: splitSpans[s].startIdx,
            endIdx: splitSpans[s].endIdx,
          });
        }
      }

      // Select up to `spareOverlaySlots` largest safe non-background spans to
      // bake as cached slabs; keep unsupported or smaller spans live.
      if (spareOverlaySlots > 0) {
        const overlayCandidates: Array<{ pieceIdx: number; length: number }> =
          [];
        for (let i = 0; i < expandedPieces.length; i++) {
          const piece = expandedPieces[i];
          if (piece.kind !== "uncovered" || piece.hasBackground) {
            continue;
          }
          const len = piece.endIdx - piece.startIdx;
          if (
            len >= DRAG_BACKDROP_MIN_SLAB_ELEMENTS &&
            !hasUnsupportedStaticSliceElement(
              paintable,
              piece.startIdx,
              piece.endIdx,
              selectedGroupIds,
              renderConfig.imageCache,
            )
          ) {
            overlayCandidates.push({ pieceIdx: i, length: len });
          }
        }
        if (overlayCandidates.length > 0) {
          overlayCandidates.sort((a, b) => b.length - a.length);
          bakeOverlayPieceIndices = new Set<number>();
          const overlayBakeLimit = Math.min(
            spareOverlaySlots,
            overlayCandidates.length,
          );
          for (let i = 0; i < overlayBakeLimit; i++) {
            bakeOverlayPieceIndices.add(overlayCandidates[i].pieceIdx);
          }
        }
      }
    }

    const steps: DragRenderStep[] = [];
    let totalCachedStaticElements = 0;
    let bakeCount = 0;
    for (let i = 0; i < expandedPieces.length; i++) {
      const piece = expandedPieces[i];
      if (piece.kind === "reused-slab") {
        steps.push(piece);
        totalCachedStaticElements += piece.endIdx - piece.startIdx;
      } else if (piece.kind === "live") {
        steps.push(piece);
      } else if (piece.hasBackground) {
        if (
          piece.endIdx > piece.startIdx &&
          hasUnsupportedStaticSliceElement(
            paintable,
            piece.startIdx,
            piece.endIdx,
            selectedGroupIds,
            renderConfig.imageCache,
          )
        ) {
          // Keep background + grid cached in `[0, 0)` and render the
          // unsupported leading static slice live.
          steps.push({
            kind: "bake-slab",
            hasBackground: true,
            startIdx: 0,
            endIdx: 0,
          });
          bakeCount++;
          steps.push({
            kind: "live",
            startIdx: piece.startIdx,
            endIdx: piece.endIdx,
          });
        } else {
          steps.push({
            kind: "bake-slab",
            hasBackground: true,
            startIdx: piece.startIdx,
            endIdx: piece.endIdx,
          });
          bakeCount++;
          totalCachedStaticElements += piece.endIdx - piece.startIdx;
        }
      } else if (bakeOverlayPieceIndices?.has(i)) {
        steps.push({
          kind: "bake-slab",
          hasBackground: false,
          startIdx: piece.startIdx,
          endIdx: piece.endIdx,
        });
        bakeCount++;
        totalCachedStaticElements += piece.endIdx - piece.startIdx;
      } else if (piece.endIdx > piece.startIdx) {
        steps.push({
          kind: "live",
          startIdx: piece.startIdx,
          endIdx: piece.endIdx,
        });
      }
    }

    if (totalCachedStaticElements < DRAG_BACKDROP_MIN_STATIC_ELEMENTS) {
      clearDragStaticBackdropCache(canvas);
      return false;
    }

    // Stage 4: Bake only uncached slabs, recycling any unused canvases from
    // `cachedEntry` and releasing surplus backing stores immediately.
    const unusedCanvases: HTMLCanvasElement[] = [];
    if (cachedEntry) {
      for (let i = 0; i < cachedEntry.slabs.length; i++) {
        if (!validCachedEntry || !reusedSlabFlags[i]) {
          unusedCanvases.push(cachedEntry.slabs[i].canvas);
        }
      }
    }

    const newlyCreatedCanvases: HTMLCanvasElement[] = [];
    const releaseUncommittedCanvases = () => {
      for (let i = 0; i < newlyCreatedCanvases.length; i++) {
        newlyCreatedCanvases[i].width = 0;
        newlyCreatedCanvases[i].height = 0;
      }
      clearDragStaticBackdropCache(canvas);
    };

    const isFullCacheHit =
      validCachedEntry !== undefined &&
      bakeCount === 0 &&
      unusedCanvases.length === 0;

    if (!isFullCacheHit) {
      try {
        const nextSlabs: DragBackdropSlab[] = [];
        for (let i = 0; i < steps.length; i++) {
          const step = steps[i];
          if (step.kind === "reused-slab") {
            nextSlabs.push(step.slab);
            continue;
          }
          if (step.kind !== "bake-slab") {
            continue;
          }

          let slabCanvas = unusedCanvases.pop();
          if (!slabCanvas) {
            slabCanvas = renderEnvironment.createCanvas();
            newlyCreatedCanvases.push(slabCanvas);
          }
          if (
            slabCanvas.width !== canvas.width ||
            slabCanvas.height !== canvas.height
          ) {
            slabCanvas.width = canvas.width;
            slabCanvas.height = canvas.height;
          }
          const slabContext = slabCanvas.getContext("2d");
          if (!slabContext) {
            releaseUncommittedCanvases();
            return false;
          }
          slabContext.setTransform(1, 0, 0, 1, 0, 0);
          slabContext.globalAlpha = 1;
          slabContext.globalCompositeOperation = "source-over";
          slabContext.imageSmoothingEnabled = true;

          if (step.hasBackground) {
            bootstrapCanvas({
              canvas: slabCanvas,
              scale,
              normalizedWidth,
              normalizedHeight,
              theme: appState.theme,
              isExporting: false,
              viewBackgroundColor: appState.viewBackgroundColor,
            });
            slabContext.scale(appState.zoom.value, appState.zoom.value);
            if (renderGrid) {
              strokeGrid(
                slabContext,
                appState.gridSize,
                appState.gridStep,
                appState.scrollX,
                appState.scrollY,
                appState.zoom,
                renderConfig.theme,
                normalizedWidth / appState.zoom.value,
                normalizedHeight / appState.zoom.value,
                scale,
              );
            }
          } else {
            slabContext.clearRect(0, 0, canvas.width, canvas.height);
            slabContext.scale(scale, scale);
            slabContext.scale(appState.zoom.value, appState.zoom.value);
          }

          if (step.endIdx > step.startIdx) {
            renderPaintableSlice(
              slabContext,
              paintable,
              step.startIdx,
              step.endIdx,
              new Map<string, boolean>(),
            );
          }

          const signature = buildSliceSignature(
            paintable,
            step.startIdx,
            step.endIdx,
            elementsMap,
            allElementsMap,
            renderConfig,
            renderLinks,
            renderEnvironment,
          );

          const bakedSlab: DragBackdropSlab = {
            hasBackground: step.hasBackground,
            canvas: slabCanvas,
            signature,
          };
          step.bakedSlab = bakedSlab;
          nextSlabs.push(bakedSlab);
        }

        for (let i = 0; i < unusedCanvases.length; i++) {
          unusedCanvases[i].width = 0;
          unusedCanvases[i].height = 0;
        }

        dragStaticBackdropCache.set(canvas, {
          scalars: nextScalars,
          slabs: nextSlabs,
        });
      } catch (error) {
        releaseUncommittedCanvases();
        throw error;
      }
    }

    // Stage 5: Composite slabs and live slices onto the main canvas in exact
    // ascending z-order.
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalAlpha = 1;
    context.globalCompositeOperation = "source-over";

    const isOpaque =
      typeof appState.viewBackgroundColor === "string" &&
      OPAQUE_HEX_COLOR_RE.test(appState.viewBackgroundColor);
    if (!isOpaque) {
      context.clearRect(0, 0, canvas.width, canvas.height);
    }

    const liveInFrameGroupsMap = new Map<string, boolean>();
    let isTransformScaled = false;

    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      if (step.kind === "live") {
        if (!isTransformScaled) {
          context.scale(scale, scale);
          context.scale(appState.zoom.value, appState.zoom.value);
          isTransformScaled = true;
        }
        renderPaintableSlice(
          context,
          paintable,
          step.startIdx,
          step.endIdx,
          liveInFrameGroupsMap,
        );
      } else {
        const slab = step.kind === "reused-slab" ? step.slab : step.bakedSlab;
        if (!slab) {
          clearDragStaticBackdropCache(canvas);
          return false;
        }
        if (isTransformScaled) {
          context.setTransform(1, 0, 0, 1, 0, 0);
          isTransformScaled = false;
        }
        const prevImageSmoothing = context.imageSmoothingEnabled;
        context.imageSmoothingEnabled = false;
        try {
          context.drawImage(slab.canvas, 0, 0);
        } finally {
          context.imageSmoothingEnabled = prevImageSmoothing;
        }
      }
    }

    // render embeddables on top
    if (iframeElements.length > 0) {
      if (!isTransformScaled) {
        context.scale(scale, scale);
        context.scale(appState.zoom.value, appState.zoom.value);
      }
      renderIframeElements(context, iframeElements, liveInFrameGroupsMap);
    }

    return true;
  };

  if (tryRenderWithDragBackdropCache()) {
    return;
  }

  const context = bootstrapCanvas({
    canvas,
    scale,
    normalizedWidth,
    normalizedHeight,
    theme: appState.theme,
    isExporting,
    viewBackgroundColor: appState.viewBackgroundColor,
  });

  // Apply zoom
  context.scale(appState.zoom.value, appState.zoom.value);

  // Grid
  if (renderGrid) {
    strokeGrid(
      context,
      appState.gridSize,
      appState.gridStep,
      appState.scrollX,
      appState.scrollY,
      appState.zoom,
      renderConfig.theme,
      normalizedWidth / appState.zoom.value,
      normalizedHeight / appState.zoom.value,
      scale,
    );
  }

  if (renderConfig.clipToFrame) {
    const frame = renderConfig.clipToFrame;
    context.beginPath();
    context.rect(
      frame.x + appState.scrollX,
      frame.y + appState.scrollY,
      frame.width,
      frame.height,
    );
    context.clip();
  }

  const inFrameGroupsMap = new Map<string, boolean>();

  // Paint visible elements (collecting iframe-like elements in the same pass)
  const iframeElements: NonDeletedExcalidrawElement[] = [];
  renderBatchedElements(
    context,
    visibleElements,
    0,
    visibleElements.length,
    inFrameGroupsMap,
    iframeElements,
  );

  // render embeddables on top
  renderIframeElements(context, iframeElements, inFrameGroupsMap);

  // render pending nodes for flowcharts
  renderConfig.pendingFlowchartNodes?.forEach((element) => {
    try {
      renderElement(
        element,
        elementsMap,
        allElementsMap,
        rc,
        context,
        renderConfig,
        appState,
      );
    } catch (error) {
      logElementRenderError(error, element);
    }
  });
};

type StaticSceneThrottle = ReturnType<typeof throttleRAF>;

const staticSceneThrottles = new WeakMap<
  HTMLCanvasElement,
  { throttle: StaticSceneThrottle; ownerWindow: Window }
>();

const getStaticSceneThrottle = (canvas: HTMLCanvasElement) => {
  const ownerWindow = canvas.ownerDocument.defaultView ?? window;
  let entry = staticSceneThrottles.get(canvas);
  // the owner window is captured when the throttle is built, so a canvas
  // adopted into another document (moved rather than remounted) would keep
  // scheduling on the old window's rAF -- which never fires once that window
  // is closed. rebuild whenever the owner window no longer matches.
  if (entry && entry.ownerWindow !== ownerWindow) {
    entry.throttle.cancel();
    clearDragStaticBackdropCache(canvas);
    entry = undefined;
  }
  if (!entry) {
    entry = {
      throttle: throttleRAF((config: StaticSceneRenderConfig) => {
        _renderStaticScene(config);
      }, ownerWindow),
      ownerWindow,
    };
    staticSceneThrottles.set(canvas, entry);
  }
  return entry.throttle;
};

/**
 * Throttled to animation framerate, one throttle per canvas. A shared
 * throttle drops all but the last caller's pending frame when multiple
 * editors render in the same frame, and a module-realm scheduler would run
 * popout renders on the main window's rAF, which freezes while that window
 * is hidden.
 */
export const renderStaticSceneThrottled = (config: StaticSceneRenderConfig) => {
  getStaticSceneThrottle(config.canvas)(config);
};

/** Drops the canvas' pending frame; the throttle itself is dropped with the
 * canvas. */
export const cancelStaticSceneThrottle = (canvas: HTMLCanvasElement) => {
  staticSceneThrottles.get(canvas)?.throttle.cancel();
  clearDragStaticBackdropCache(canvas);
};

/**
 * Static scene is the non-ui canvas where we render elements.
 */
export const renderStaticScene = (
  renderConfig: StaticSceneRenderConfig,
  throttle?: boolean,
) => {
  if (throttle) {
    renderStaticSceneThrottled(renderConfig);
    return;
  }

  _renderStaticScene(renderConfig);
};
