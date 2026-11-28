import {
  applyDarkModeFilter,
  COLOR_WHITE,
  FRAME_STYLE,
  THEME,
  throttleRAF,
} from "@excalidraw/common";
import {
  createPlaceholderEmbeddableLabel,
  elementWithCanvasCache,
  getBoundTextElement,
  getElementAbsoluteCoords,
  getRenderElementWithPositionOverride,
  getTargetFrame,
  isArrowElement,
  isElementLink,
  isEmbeddableElement,
  isFrameClippable,
  isIframeLikeElement,
  isImageElement,
  isInitializedImageElement,
  isTextElement,
  renderElement,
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

  const spaceWidth = 1 / zoom.value;

  // scene units → device pixels
  const devicePixels = zoom.value * scale;

  // A line at least a device pixel wide is drawn a whole number of device
  // pixels wide and centered to cover them exactly — on the half pixel when
  // the count is odd. Straddling a pixel boundary renders it as two lighter
  // pixels, which is how the grid looked at every zoom but 100%. Thinner
  // lines (zoomed far out) keep their sub-pixel width: their lightness is
  // the point.
  const snap = (position: number, maxWidthInCssPixels: number) => {
    // a line is `min(1 / zoom, max)` scene units wide; computed straight in
    // device pixels, so `(1 / zoom) × zoom` never lands just under 1
    const widthInDevicePixels = Math.min(
      scale,
      maxWidthInCssPixels * devicePixels,
    );
    if (widthInDevicePixels < 1) {
      return { position, lineWidth: widthInDevicePixels / devicePixels };
    }
    const wholeWidth = Math.round(widthInDevicePixels);
    const center = wholeWidth % 2 ? 0.5 : 0;
    return {
      position:
        (Math.round(position * devicePixels - center) + center) / devicePixels,
      lineWidth: wholeWidth / devicePixels,
    };
  };

  context.save();

  // vertical lines
  for (let x = offsetX; x < offsetX + width + gridSize * 2; x += gridSize) {
    const isBold =
      gridStep > 1 && Math.round(x - scrollX) % (gridStep * gridSize) === 0;
    // don't render regular lines when zoomed out and they're barely visible
    if (!isBold && actualGridSize < 10) {
      continue;
    }

    const { position, lineWidth } = snap(x, isBold ? 4 : 1);
    context.lineWidth = lineWidth;
    const lineDash = [lineWidth * 3, spaceWidth + (lineWidth + spaceWidth)];

    context.beginPath();
    context.setLineDash(isBold ? [] : lineDash);
    context.strokeStyle = isBold
      ? GridLineColor[theme].bold
      : GridLineColor[theme].regular;
    context.moveTo(position, offsetY - gridSize);
    context.lineTo(position, Math.ceil(offsetY + height + gridSize * 2));
    context.stroke();
  }

  for (let y = offsetY; y < offsetY + height + gridSize * 2; y += gridSize) {
    const isBold =
      gridStep > 1 && Math.round(y - scrollY) % (gridStep * gridSize) === 0;
    if (!isBold && actualGridSize < 10) {
      continue;
    }

    const { position, lineWidth } = snap(y, isBold ? 4 : 1);
    context.lineWidth = lineWidth;
    const lineDash = [lineWidth * 3, spaceWidth + (lineWidth + spaceWidth)];

    context.beginPath();
    context.setLineDash(isBold ? [] : lineDash);
    context.strokeStyle = isBold
      ? GridLineColor[theme].bold
      : GridLineColor[theme].regular;
    context.moveTo(offsetX - gridSize, position);
    context.lineTo(Math.ceil(offsetX + width + gridSize * 2), position);
    context.stroke();
  }
  context.restore();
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

type DragStaticBackdropCacheEntry = {
  scalars: DragStaticBackdropScalars;
  underlayCanvas: HTMLCanvasElement;
  underlaySignature: DragBackdropSliceItemSignature[];
  overlayCanvas: HTMLCanvasElement | null;
  overlaySignature: DragBackdropSliceItemSignature[] | null;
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
  entry.underlayCanvas.width = 0;
  entry.underlayCanvas.height = 0;
  if (entry.overlayCanvas) {
    entry.overlayCanvas.width = 0;
    entry.overlayCanvas.height = 0;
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
    if (isInitializedImageElement(element)) {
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

  for (let i = 0; i < length; i++) {
    const sig = signature[i];
    const element = paintable[startIdx + i];
    if (
      sig.element !== element ||
      sig.version !== element.version ||
      sig.versionNonce !== element.versionNonce ||
      sig.elementCanvas !== elementWithCanvasCache.get(element)
    ) {
      return false;
    }

    let boundText: ExcalidrawElement | null = null;
    let allBoundText: ExcalidrawElement | null = null;
    if (element.boundElements?.length) {
      boundText = getBoundTextElement(element, elementsMap);
      if (isArrowElement(element)) {
        allBoundText = getBoundTextElement(element, allElementsMap);
      }
    }
    if (
      sig.boundText !== boundText ||
      (boundText !== null &&
        (sig.boundTextVersion !== boundText.version ||
          sig.boundTextVersionNonce !== boundText.versionNonce ||
          sig.boundTextCanvas !== elementWithCanvasCache.get(boundText)))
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

    const containingFrame =
      element.frameId !== null ? elementsMap.get(element.frameId) : undefined;
    if (
      sig.containingFrame !== containingFrame ||
      (containingFrame !== undefined &&
        (sig.containingFrameVersion !== containingFrame.version ||
          sig.containingFrameVersionNonce !== containingFrame.versionNonce))
    ) {
      return false;
    }

    const orphanContainer =
      isTextElement(element) && element.containerId !== null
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

    if (isImageElement(element)) {
      const cacheEntry =
        element.fileId !== null
          ? renderConfig.imageCache.get(element.fileId)
          : undefined;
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

  for (let i = 0; i < length; i++) {
    const element = paintable[startIdx + i];
    let boundText: ExcalidrawElement | null = null;
    let allBoundText: ExcalidrawElement | null = null;
    if (element.boundElements?.length) {
      boundText = getBoundTextElement(element, elementsMap);
      if (isArrowElement(element)) {
        allBoundText = getBoundTextElement(element, allElementsMap);
      }
    }

    const containingFrame =
      element.frameId !== null ? elementsMap.get(element.frameId) : undefined;
    const orphanContainer =
      isTextElement(element) && element.containerId !== null
        ? allElementsMap.get(element.containerId)
        : undefined;

    let image: HTMLImageElement | Promise<HTMLImageElement> | undefined;
    let imageMimeType: string | undefined;
    if (isImageElement(element) && element.fileId !== null) {
      const cacheEntry = renderConfig.imageCache.get(element.fileId);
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
      elementCanvas: elementWithCanvasCache.get(element),
      boundText,
      boundTextVersion: boundText ? boundText.version : -1,
      boundTextVersionNonce: boundText ? boundText.versionNonce : -1,
      boundTextCanvas: boundText
        ? elementWithCanvasCache.get(boundText)
        : undefined,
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

  const getRenderState = (element: ExcalidrawElement) =>
    resolveElementRenderState(
      element,
      elementsMap,
      renderConfig,
      allElementsMap,
    );

  const clipElementToFrame = (
    targetContext: CanvasRenderingContext2D,
    element: NonDeletedExcalidrawElement,
    renderState: ElementRenderState,
    inFrameGroupsMap: Map<string, boolean>,
  ): boolean => {
    if (
      !(element.frameId || appState.frameToHighlight?.id) ||
      !appState.frameRendering.enabled ||
      !appState.frameRendering.clip ||
      !isFrameClippable(element, elementsMap)
    ) {
      return false;
    }
    const targetFrame = getTargetFrame(element, elementsMap, appState);
    if (!targetFrame) {
      return false;
    }
    const frameState = getRenderState(targetFrame);
    const frame = getRenderElementWithPositionOverride(
      targetFrame,
      frameState.offset,
    );
    const isTranslated = (state: ElementRenderState) =>
      state.offset.x !== 0 || state.offset.y !== 0;
    if (
      (element.frameId === frame.id &&
        (isTranslated(renderState) || isTranslated(frameState))) ||
      shouldApplyFrameClip(
        getRenderElementWithPositionOverride(element, renderState.offset),
        frame,
        appState,
        elementsMap,
        inFrameGroupsMap,
      )
    ) {
      targetContext.save();
      try {
        frameClip(frame, targetContext, renderConfig, appState);
      } catch (error) {
        targetContext.restore();
        throw error;
      }
      return true;
    }
    return false;
  };

  const renderPaintableElement = (
    targetContext: CanvasRenderingContext2D,
    element: NonDeletedExcalidrawElement,
    inFrameGroupsMap: Map<string, boolean>,
  ) => {
    try {
      const boundTextElement = getBoundTextElement(element, elementsMap);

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

        if (boundTextElement) {
          renderElement(
            boundTextElement,
            elementsMap,
            allElementsMap,
            rc,
            targetContext,
            renderConfig,
            appState,
          );
        }
      } finally {
        if (didClip) {
          targetContext.restore();
        }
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
    } catch (error) {
      logElementRenderError(error, element);
    }
  };

  const renderPaintableSlice = (
    targetContext: CanvasRenderingContext2D,
    slice: readonly NonDeletedExcalidrawElement[],
    startIdx: number,
    endIdx: number,
    inFrameGroupsMap: Map<string, boolean>,
  ) => {
    for (let i = startIdx; i < endIdx; i++) {
      renderPaintableElement(targetContext, slice[i], inFrameGroupsMap);
    }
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

    const isDirectlyMoving = (
      element: ExcalidrawElement | undefined,
    ): boolean =>
      Boolean(
        element &&
          (appState.selectedElementIds[element.id] ||
            (element.frameId !== null &&
              appState.selectedElementIds[element.frameId])),
      );

    const paintable: NonDeletedExcalidrawElement[] = [];
    const iframeElements: NonDeletedExcalidrawElement[] = [];
    let firstDynIdx = -1;
    let lastDynIdx = -1;
    let dynamicContainerIds: Set<string> | null = null;
    let selectedGroupIds: Set<string> | null = null;

    for (let i = 0; i < visibleElements.length; i++) {
      const element = visibleElements[i];
      if (isIframeLikeElement(element)) {
        iframeElements.push(element);
        if (isDirectlyMoving(element)) {
          selectedGroupIds = addElementGroupIds(selectedGroupIds, element);
        }
        continue;
      }
      if (
        isTextElement(element) &&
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
        if (isArrowElement(element)) {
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
        } else if (isTextElement(element) && element.containerId !== null) {
          if (isDirectlyMoving(allElementsMap.get(element.containerId))) {
            isDynamic = true;
          }
        }
      }

      if (isDynamic) {
        if (firstDynIdx === -1) {
          firstDynIdx = paintIdx;
        }
        lastDynIdx = paintIdx;
      }
    }

    if (dynamicContainerIds) {
      for (let i = 0; i < paintable.length; i++) {
        const element = paintable[i];
        if (dynamicContainerIds.has(element.id)) {
          selectedGroupIds = addElementGroupIds(selectedGroupIds, element);
          if (firstDynIdx === -1 || i < firstDynIdx) {
            firstDynIdx = i;
          }
          if (i > lastDynIdx) {
            lastDynIdx = i;
          }
        }
      }
    }

    const paintableLength = paintable.length;
    const underlayEnd = firstDynIdx === -1 ? paintableLength : firstDynIdx;
    const middleStart = firstDynIdx === -1 ? paintableLength : firstDynIdx;
    const middleEnd = firstDynIdx === -1 ? paintableLength : lastDynIdx + 1;
    const overlayStart = middleEnd;
    const underlayCount = underlayEnd;
    const overlayCount = paintableLength - overlayStart;
    const cachedStaticCount = underlayCount + overlayCount;

    if (
      cachedStaticCount < DRAG_BACKDROP_MIN_STATIC_ELEMENTS ||
      hasUnsupportedStaticSliceElement(
        paintable,
        0,
        underlayEnd,
        selectedGroupIds,
        renderConfig.imageCache,
      ) ||
      hasUnsupportedStaticSliceElement(
        paintable,
        overlayStart,
        paintableLength,
        selectedGroupIds,
        renderConfig.imageCache,
      )
    ) {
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

    const underlayValid =
      validCachedEntry !== undefined &&
      isSliceSignatureValid(
        validCachedEntry.underlaySignature,
        paintable,
        0,
        underlayEnd,
        elementsMap,
        allElementsMap,
        renderConfig,
        renderLinks,
        renderEnvironment,
      );

    const overlayValid =
      validCachedEntry !== undefined &&
      overlayCount > 0 &&
      validCachedEntry.overlayCanvas !== null &&
      validCachedEntry.overlaySignature !== null &&
      isSliceSignatureValid(
        validCachedEntry.overlaySignature,
        paintable,
        overlayStart,
        paintableLength,
        elementsMap,
        allElementsMap,
        renderConfig,
        renderLinks,
        renderEnvironment,
      );

    let underlayCanvas = cachedEntry?.underlayCanvas ?? null;
    let underlaySignature =
      underlayValid && validCachedEntry
        ? validCachedEntry.underlaySignature
        : null;
    let overlayCanvas = cachedEntry?.overlayCanvas ?? null;
    let overlaySignature =
      overlayValid && validCachedEntry
        ? validCachedEntry.overlaySignature
        : null;

    let createdUnderlayCanvas: HTMLCanvasElement | null = null;
    let createdOverlayCanvas: HTMLCanvasElement | null = null;

    const releaseUncommittedCanvases = () => {
      if (createdUnderlayCanvas) {
        createdUnderlayCanvas.width = 0;
        createdUnderlayCanvas.height = 0;
      }
      if (createdOverlayCanvas) {
        createdOverlayCanvas.width = 0;
        createdOverlayCanvas.height = 0;
      }
      clearDragStaticBackdropCache(canvas);
    };

    const isFullCacheHit =
      validCachedEntry !== undefined &&
      underlayValid &&
      (overlayCount === 0
        ? validCachedEntry.overlayCanvas === null
        : overlayValid);

    if (!isFullCacheHit) {
      try {
        if (!underlayValid) {
          if (!underlayCanvas) {
            underlayCanvas = renderEnvironment.createCanvas();
            createdUnderlayCanvas = underlayCanvas;
          }
          if (
            underlayCanvas.width !== canvas.width ||
            underlayCanvas.height !== canvas.height
          ) {
            underlayCanvas.width = canvas.width;
            underlayCanvas.height = canvas.height;
          }
          const underlayContext = underlayCanvas.getContext("2d");
          if (!underlayContext) {
            releaseUncommittedCanvases();
            return false;
          }
          underlayContext.setTransform(1, 0, 0, 1, 0, 0);
          underlayContext.globalAlpha = 1;
          underlayContext.globalCompositeOperation = "source-over";
          underlayContext.imageSmoothingEnabled = true;
          bootstrapCanvas({
            canvas: underlayCanvas,
            scale,
            normalizedWidth,
            normalizedHeight,
            theme: appState.theme,
            isExporting: false,
            viewBackgroundColor: appState.viewBackgroundColor,
          });
          underlayContext.scale(appState.zoom.value, appState.zoom.value);
          if (renderGrid) {
            strokeGrid(
              underlayContext,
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
          renderPaintableSlice(
            underlayContext,
            paintable,
            0,
            underlayEnd,
            new Map<string, boolean>(),
          );
          underlaySignature = buildSliceSignature(
            paintable,
            0,
            underlayEnd,
            elementsMap,
            allElementsMap,
            renderConfig,
            renderLinks,
            renderEnvironment,
          );
        }

        if (overlayCount === 0) {
          if (overlayCanvas) {
            overlayCanvas.width = 0;
            overlayCanvas.height = 0;
            overlayCanvas = null;
          }
          overlaySignature = null;
        } else if (!overlayValid) {
          if (!overlayCanvas) {
            overlayCanvas = renderEnvironment.createCanvas();
            createdOverlayCanvas = overlayCanvas;
          }
          if (
            overlayCanvas.width !== canvas.width ||
            overlayCanvas.height !== canvas.height
          ) {
            overlayCanvas.width = canvas.width;
            overlayCanvas.height = canvas.height;
          }
          const overlayContext = overlayCanvas.getContext("2d");
          if (!overlayContext) {
            releaseUncommittedCanvases();
            return false;
          }
          overlayContext.setTransform(1, 0, 0, 1, 0, 0);
          overlayContext.globalAlpha = 1;
          overlayContext.globalCompositeOperation = "source-over";
          overlayContext.imageSmoothingEnabled = true;
          overlayContext.clearRect(0, 0, canvas.width, canvas.height);
          overlayContext.scale(scale, scale);
          overlayContext.scale(appState.zoom.value, appState.zoom.value);
          renderPaintableSlice(
            overlayContext,
            paintable,
            overlayStart,
            paintableLength,
            new Map<string, boolean>(),
          );
          overlaySignature = buildSliceSignature(
            paintable,
            overlayStart,
            paintableLength,
            elementsMap,
            allElementsMap,
            renderConfig,
            renderLinks,
            renderEnvironment,
          );
        }

        if (!underlayCanvas || !underlaySignature) {
          releaseUncommittedCanvases();
          return false;
        }

        dragStaticBackdropCache.set(canvas, {
          scalars: nextScalars,
          underlayCanvas,
          underlaySignature,
          overlayCanvas,
          overlaySignature,
        });
      } catch (error) {
        releaseUncommittedCanvases();
        throw error;
      }
    }

    if (!underlayCanvas) {
      clearDragStaticBackdropCache(canvas);
      return false;
    }

    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalAlpha = 1;
    context.globalCompositeOperation = "source-over";

    const isOpaque =
      typeof appState.viewBackgroundColor === "string" &&
      OPAQUE_HEX_COLOR_RE.test(appState.viewBackgroundColor);
    if (!isOpaque) {
      context.clearRect(0, 0, canvas.width, canvas.height);
    }

    const prevImageSmoothingUnderlay = context.imageSmoothingEnabled;
    context.imageSmoothingEnabled = false;
    try {
      context.drawImage(underlayCanvas, 0, 0);
    } finally {
      context.imageSmoothingEnabled = prevImageSmoothingUnderlay;
    }

    context.scale(scale, scale);
    context.scale(appState.zoom.value, appState.zoom.value);

    const middleInFrameGroupsMap = new Map<string, boolean>();
    renderPaintableSlice(
      context,
      paintable,
      middleStart,
      middleEnd,
      middleInFrameGroupsMap,
    );

    if (overlayCount > 0 && overlayCanvas) {
      context.setTransform(1, 0, 0, 1, 0, 0);
      const prevImageSmoothingOverlay = context.imageSmoothingEnabled;
      context.imageSmoothingEnabled = false;
      try {
        context.drawImage(overlayCanvas, 0, 0);
      } finally {
        context.imageSmoothingEnabled = prevImageSmoothingOverlay;
      }
      context.scale(scale, scale);
      context.scale(appState.zoom.value, appState.zoom.value);
    }

    // render embeddables on top
    renderIframeElements(context, iframeElements, middleInFrameGroupsMap);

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
  for (const element of visibleElements) {
    if (isIframeLikeElement(element)) {
      iframeElements.push(element);
      continue;
    }
    if (
      isTextElement(element) &&
      element.containerId &&
      elementsMap.has(element.containerId)
    ) {
      // will be rendered with the container
      continue;
    }
    renderPaintableElement(context, element, inFrameGroupsMap);
  }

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
