import {
  ShapeCache,
  getCommonFrameId,
  getContainerElement,
  getElementBounds,
  getFrameChildrenInsertionIndex,
  isArrowElement,
  isBoundToContainer,
  isElementInViewport,
  isTextElement,
} from "@excalidraw/element";

import {
  FRAME_STYLE,
  arrayToMap,
  memoize,
  toBrandedType,
  viewportCoordsToSceneCoords,
  type Bounds,
} from "@excalidraw/common";

import type { LocalPoint } from "@excalidraw/math";

import type {
  ExcalidrawElement,
  ExcalidrawFrameLikeElement,
  NonDeleted,
  NonDeletedElementsMap,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";

import type { Scene } from "@excalidraw/element";

import { cancelStaticSceneThrottle } from "../renderer/staticScene";

import type { RenderableElementsMap } from "./types";

import type { AppState, ElementRenderOffsets } from "../types";
import type { Drawable } from "roughjs/bin/core";

type GetRenderableElementsOpts = {
  zoom: AppState["zoom"];
  offsetLeft: AppState["offsetLeft"];
  offsetTop: AppState["offsetTop"];
  scrollX: AppState["scrollX"];
  scrollY: AppState["scrollY"];
  height: AppState["height"];
  width: AppState["width"];
  editingTextElement: AppState["editingTextElement"];
  newElement: AppState["newElement"];
  selectedElements: readonly NonDeletedExcalidrawElement[];
  selectedElementsAreBeingDragged: AppState["selectedElementsAreBeingDragged"];
  frameToHighlight: AppState["frameToHighlight"];
};

const ARROWHEAD_VIEWPORT_BLEED = 40;
const FRAME_TITLE_HEIGHT =
  FRAME_STYLE.nameOffsetY +
  FRAME_STYLE.nameFontSize * FRAME_STYLE.nameLineHeight;

const HOT_NUM_STRIDE = 8;
const CULL_BOUNDS_STRIDE = 4;

const META_DEP_KIND_MASK = 0x7;
const META_HAS_POINTS_BIT = 0x8;
const META_IS_FRAME_BIT = 0x10;
const META_HAS_ARROWHEAD_BIT = 0x20;
const META_IS_TEXT_BIT = 0x40;
const META_HOT_CHECK_MASK =
  META_DEP_KIND_MASK |
  META_HAS_POINTS_BIT |
  META_HAS_ARROWHEAD_BIT |
  META_IS_TEXT_BIT;

const findBoundTextId = (
  boundElements: ExcalidrawElement["boundElements"],
): string | null => {
  if (!boundElements) {
    return null;
  }
  const len = boundElements.length;
  for (let i = 0; i < len; i++) {
    const entry = boundElements[i];
    if (entry.type === "text") {
      return entry.id;
    }
  }
  return null;
};

type DepEntry = {
  id: string;
  element: ExcalidrawElement | null;
  partnerType: ExcalidrawElement["type"] | null;
  version: number;
  versionNonce: number;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  strokeWidth: number;
  pointsRef: readonly LocalPoint[] | null;
  pointsLen: number;
  labelPosition: number | null | undefined;
  roundnessType: number | null;
  roundnessValue: number | null;
  elbowed: boolean;
  roughness: number;
  seed: number;
  strokeStyle: ExcalidrawElement["strokeStyle"];
  backgroundColor: string;
  fillStyle: ExcalidrawElement["fillStyle"];
  polygon: boolean;
  shapeRef: Drawable | null;
};

type FrameEntry = {
  rawY1: number;
  baseBleed: number;
};

type ViewportVisibilityCache = {
  elementsMap: NonDeletedElementsMap;
  zoomValue: number;
  offsetLeft: number;
  offsetTop: number;
  scrollX: number;
  scrollY: number;
  width: number;
  height: number;
  viewportSceneBounds: Bounds;
  elements: NonDeletedExcalidrawElement[];
  types: ExcalidrawElement["type"][];
  /**
   * Packed 8 doubles/element:
   * [version, versionNonce, x, y, width, height, angle, strokeWidth]
   */
  hotNums: Float64Array;
  /**
   * Packed 4 doubles/element:
   * [x1 - bleed, y1 - topBleed, x2 + bleed, y2 + bleed]
   */
  cullBounds: Float64Array;
  visibleFlags: Uint8Array;
  /**
   * Low 3 bits = depKind:
   *   0 = self-contained;
   *   1 = bound text with arrow container;
   *   2 = bound text with missing or non-arrow container;
   *   3 = linear element with bound text;
   *   4 = linear element without bound text.
   * Bit 3 (0x8)  = hasPoints (line | arrow | freedraw).
   * Bit 4 (0x10) = isFrame (frame | magicframe).
   * Bit 5 (0x20) = hasArrowhead (arrow with startArrowhead or endArrowhead).
   * Bit 6 (0x40) = isText (text).
   */
  metaFlags: Uint8Array;
  pointsRefs: Array<readonly LocalPoint[] | null>;
  pointsLengths: Int32Array;
  depEntries: Map<number, DepEntry> | null;
  frameEntries: Map<number, FrameEntry> | null;
  visibleElements: NonDeletedExcalidrawElement[];
};

const computeFrameTitleBleed = (zoomValue: number): number =>
  zoomValue > 0 && zoomValue !== Infinity
    ? FRAME_TITLE_HEIGHT / zoomValue
    : FRAME_TITLE_HEIGHT;

const computeViewportSceneBounds = (
  zoom: AppState["zoom"],
  offsetLeft: number,
  offsetTop: number,
  scrollX: number,
  scrollY: number,
  width: number,
  height: number,
): Bounds => {
  const viewTransformations = {
    zoom,
    offsetLeft,
    offsetTop,
    scrollX,
    scrollY,
  };
  const topLeftSceneCoords = viewportCoordsToSceneCoords(
    {
      clientX: offsetLeft,
      clientY: offsetTop,
    },
    viewTransformations,
  );
  const bottomRightSceneCoords = viewportCoordsToSceneCoords(
    {
      clientX: offsetLeft + width,
      clientY: offsetTop + height,
    },
    viewTransformations,
  );
  return [
    topLeftSceneCoords.x,
    topLeftSceneCoords.y,
    bottomRightSceneCoords.x,
    bottomRightSceneCoords.y,
  ];
};

const populateVisibilityElementState = (
  cache: ViewportVisibilityCache,
  idx: number,
  el: NonDeletedExcalidrawElement,
  elementsMap: NonDeletedElementsMap,
  frameTitleBleed: number,
): void => {
  const bounds = getElementBounds(el, elementsMap);
  const x1 = bounds[0];
  const y1 = bounds[1];
  const x2 = bounds[2];
  const y2 = bounds[3];

  const sw = el.strokeWidth;
  const safeStrokeWidth = sw > 0 && sw !== Infinity ? sw : 0;
  let bleed = safeStrokeWidth / 2;

  const type = el.type;
  if (type === "freedraw") {
    bleed = safeStrokeWidth * 4.25;
  } else if (type === "arrow" && (el.startArrowhead || el.endArrowhead)) {
    bleed = bleed > ARROWHEAD_VIEWPORT_BLEED ? bleed : ARROWHEAD_VIEWPORT_BLEED;
  }

  let topBleed = bleed;
  const isFrame = type === "frame" || type === "magicframe";
  if (isFrame) {
    topBleed = topBleed > frameTitleBleed ? topBleed : frameTitleBleed;
    let frameMap = cache.frameEntries;
    if (frameMap === null) {
      frameMap = new Map();
      cache.frameEntries = frameMap;
    }
    const existingFrame = frameMap.get(idx);
    if (existingFrame !== undefined) {
      existingFrame.rawY1 = y1;
      existingFrame.baseBleed = bleed;
    } else {
      frameMap.set(idx, { rawY1: y1, baseBleed: bleed });
    }
  } else if (cache.frameEntries !== null) {
    cache.frameEntries.delete(idx);
  }

  const cullBase = idx * CULL_BOUNDS_STRIDE;
  cache.cullBounds[cullBase] = x1 - bleed;
  cache.cullBounds[cullBase + 1] = y1 - topBleed;
  cache.cullBounds[cullBase + 2] = x2 + bleed;
  cache.cullBounds[cullBase + 3] = y2 + bleed;

  const hotBase = idx * HOT_NUM_STRIDE;
  cache.elements[idx] = el;
  cache.types[idx] = type;
  // Store NaN when version === 0 so `el.version === hotNums[h]` fails
  // automatically without a separate `el.version !== 0` property read.
  cache.hotNums[hotBase] = el.version === 0 ? NaN : el.version;
  cache.hotNums[hotBase + 1] = el.versionNonce;
  cache.hotNums[hotBase + 2] = el.x;
  cache.hotNums[hotBase + 3] = el.y;
  cache.hotNums[hotBase + 4] = el.width;
  cache.hotNums[hotBase + 5] = el.height;
  cache.hotNums[hotBase + 6] = el.angle;
  cache.hotNums[hotBase + 7] = sw;

  const isLinear = type === "line" || type === "arrow";
  const hasPoints = isLinear || type === "freedraw";
  let flags = 0;
  if (hasPoints) {
    flags |= META_HAS_POINTS_BIT;
    cache.pointsRefs[idx] = el.points;
    cache.pointsLengths[idx] = el.points.length;
  } else {
    cache.pointsRefs[idx] = null;
    cache.pointsLengths[idx] = 0;
  }
  if (isFrame) {
    flags |= META_IS_FRAME_BIT;
  }
  if (type === "arrow" && (el.startArrowhead || el.endArrowhead)) {
    flags |= META_HAS_ARROWHEAD_BIT;
  }
  if (type === "text") {
    flags |= META_IS_TEXT_BIT;
  }

  if (isBoundToContainer(el)) {
    const containerId = el.containerId;
    const container = elementsMap.get(containerId) ?? null;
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
        partnerType: container.type,
        version: container.version === 0 ? NaN : container.version,
        versionNonce: container.versionNonce,
        x: container.x,
        y: container.y,
        width: container.width,
        height: container.height,
        angle: container.angle,
        strokeWidth: container.strokeWidth,
        pointsRef: container.points,
        pointsLen: container.points.length,
        labelPosition: el.labelPosition,
        roundnessType: container.roundness?.type ?? null,
        roundnessValue: container.roundness?.value ?? null,
        elbowed: Boolean(container.elbowed),
        roughness: container.roughness,
        seed: container.seed,
        strokeStyle: container.strokeStyle,
        backgroundColor: container.backgroundColor,
        fillStyle: container.fillStyle,
        polygon: false,
        shapeRef: ShapeCache.get(container, null)?.[0] ?? null,
      });
    } else {
      flags |= 2;
      depMap.set(idx, {
        id: containerId,
        element: container,
        partnerType: container !== null ? container.type : null,
        version: NaN,
        versionNonce: -1,
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        angle: 0,
        strokeWidth: 0,
        pointsRef: null,
        pointsLen: 0,
        labelPosition: undefined,
        roundnessType: null,
        roundnessValue: null,
        elbowed: false,
        roughness: 0,
        seed: 0,
        strokeStyle: el.strokeStyle,
        backgroundColor: el.backgroundColor,
        fillStyle: el.fillStyle,
        polygon: false,
        shapeRef: null,
      });
    }
    cache.metaFlags[idx] = flags;
    return;
  }

  if (isLinear) {
    let depMap = cache.depEntries;
    if (depMap === null) {
      depMap = new Map();
      cache.depEntries = depMap;
    }
    const roundness = el.roundness;
    const roundnessType = roundness ? roundness.type : null;
    const roundnessValue = roundness ? roundness.value ?? null : null;
    const elbowed =
      el.type === "arrow" && "elbowed" in el && Boolean(el.elbowed);
    const polygon =
      el.type === "line" && "polygon" in el && Boolean(el.polygon);
    const shapeRef = ShapeCache.get(el, null)?.[0] ?? null;

    const boundTextId = findBoundTextId(el.boundElements);
    if (boundTextId) {
      const bt = elementsMap.get(boundTextId) ?? null;
      flags |= 3;
      depMap.set(idx, {
        id: boundTextId,
        element: bt,
        partnerType: bt !== null ? bt.type : null,
        version: bt !== null && bt.version !== 0 ? bt.version : NaN,
        versionNonce: bt !== null ? bt.versionNonce : -1,
        x: bt !== null ? bt.x : 0,
        y: bt !== null ? bt.y : 0,
        width: bt !== null ? bt.width : 0,
        height: bt !== null ? bt.height : 0,
        angle: bt !== null ? bt.angle : 0,
        strokeWidth: bt !== null ? bt.strokeWidth : 0,
        pointsRef: null,
        pointsLen: 0,
        labelPosition:
          bt !== null && bt.type === "text" ? bt.labelPosition : undefined,
        roundnessType,
        roundnessValue,
        elbowed,
        roughness: el.roughness,
        seed: el.seed,
        strokeStyle: el.strokeStyle,
        backgroundColor: el.backgroundColor,
        fillStyle: el.fillStyle,
        polygon,
        shapeRef,
      });
    } else {
      flags |= 4;
      depMap.set(idx, {
        id: "",
        element: null,
        partnerType: null,
        version: NaN,
        versionNonce: -1,
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        angle: 0,
        strokeWidth: 0,
        pointsRef: null,
        pointsLen: 0,
        labelPosition: undefined,
        roundnessType,
        roundnessValue,
        elbowed,
        roughness: el.roughness,
        seed: el.seed,
        strokeStyle: el.strokeStyle,
        backgroundColor: el.backgroundColor,
        fillStyle: el.fillStyle,
        polygon,
        shapeRef,
      });
    }
    cache.metaFlags[idx] = flags;
    return;
  }

  if (cache.depEntries !== null) {
    cache.depEntries.delete(idx);
  }
  cache.metaFlags[idx] = flags;
};

const isVisibilityDepClean = (
  el: NonDeletedExcalidrawElement,
  idx: number,
  depKind: number,
  depEntries: Map<number, DepEntry> | null,
  elementsMap: NonDeletedElementsMap,
  getShape: typeof ShapeCache.get,
): boolean => {
  const dep = depEntries?.get(idx);
  if (dep === undefined) {
    return false;
  }

  if (depKind === 1) {
    if (
      el.type !== "text" ||
      el.containerId === null ||
      el.containerId !== dep.id ||
      el.labelPosition !== dep.labelPosition
    ) {
      return false;
    }
    const partner = elementsMap.get(el.containerId) ?? null;
    if (
      partner === null ||
      partner !== dep.element ||
      partner.type !== "arrow" ||
      partner.isDeleted ||
      partner.version !== dep.version ||
      partner.versionNonce !== dep.versionNonce ||
      partner.x !== dep.x ||
      partner.y !== dep.y ||
      partner.width !== dep.width ||
      partner.height !== dep.height ||
      partner.angle !== dep.angle ||
      partner.strokeWidth !== dep.strokeWidth ||
      partner.points !== dep.pointsRef ||
      partner.points.length !== dep.pointsLen
    ) {
      return false;
    }
    const pr = partner.roundness;
    if (
      (pr ? pr.type : null) !== dep.roundnessType ||
      (pr ? pr.value ?? null : null) !== dep.roundnessValue ||
      ("elbowed" in partner && Boolean(partner.elbowed)) !== dep.elbowed ||
      partner.roughness !== dep.roughness ||
      partner.seed !== dep.seed ||
      partner.strokeStyle !== dep.strokeStyle ||
      partner.backgroundColor !== dep.backgroundColor ||
      partner.fillStyle !== dep.fillStyle ||
      (getShape(partner, null)?.[0] ?? null) !== dep.shapeRef
    ) {
      return false;
    }
    return true;
  }

  if (depKind === 2) {
    if (
      el.type !== "text" ||
      el.containerId === null ||
      el.containerId !== dep.id
    ) {
      return false;
    }
    const partner = elementsMap.get(el.containerId) ?? null;
    return (
      partner === dep.element && (partner === null || partner.type !== "arrow")
    );
  }

  // depKind === 3 (linear with bound text) or depKind === 4 (linear without bound text)
  if (el.type !== "line" && el.type !== "arrow") {
    return false;
  }
  const r = el.roundness;
  if (
    (r ? r.type : null) !== dep.roundnessType ||
    (r ? r.value ?? null : null) !== dep.roundnessValue ||
    (el.type === "arrow" && "elbowed" in el && Boolean(el.elbowed)) !==
      dep.elbowed ||
    el.roughness !== dep.roughness ||
    el.seed !== dep.seed ||
    el.strokeStyle !== dep.strokeStyle ||
    el.backgroundColor !== dep.backgroundColor ||
    el.fillStyle !== dep.fillStyle ||
    (el.type === "line" && "polygon" in el && Boolean(el.polygon)) !==
      dep.polygon ||
    (getShape(el, null)?.[0] ?? null) !== dep.shapeRef
  ) {
    return false;
  }

  if (depKind === 4) {
    return findBoundTextId(el.boundElements) === null;
  }

  const boundTextId = findBoundTextId(el.boundElements);
  if (boundTextId === null || boundTextId !== dep.id) {
    return false;
  }
  const partner = elementsMap.get(boundTextId) ?? null;
  if (
    partner !== dep.element ||
    (partner !== null &&
      (partner.isDeleted ||
        partner.type !== dep.partnerType ||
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
    return false;
  }
  return true;
};

export class Renderer {
  private scene: Scene;
  private viewportVisibilityCache: ViewportVisibilityCache | null = null;
  private viewportVisibilityRevision = 0;

  constructor(scene: Scene) {
    this.scene = scene;
  }

  /**
   * Adjusts the document-visible set for render-override translations: an
   * element leaves it when its offset moves it out of view and enters it when
   * its offset brings it in; everything else keeps its document visibility.
   * Only translated elements go through viewport geometry. The result is
   * memoized on the offsets' identity so that opacity-only snapshots don't
   * reach it at all.
   */
  public getVisibleElementsWithRenderOffsets(
    visibleElements: readonly NonDeletedExcalidrawElement[],
    elementsMap: RenderableElementsMap,
    appState: AppState,
    offsets: ElementRenderOffsets,
  ) {
    return this._getVisibleElementsWithRenderOffsets({
      visibleElements,
      elementsMap,
      offsets,
      sceneNonce: this.scene.getSceneNonce(),
      visibilityRevision: this.viewportVisibilityRevision,
      zoom: appState.zoom,
      scrollX: appState.scrollX,
      scrollY: appState.scrollY,
      offsetLeft: appState.offsetLeft,
      offsetTop: appState.offsetTop,
      width: appState.width,
      height: appState.height,
      selectedElements: this.scene.getSelectedElements(appState),
      frameToHighlight: appState.selectedElementsAreBeingDragged
        ? appState.frameToHighlight
        : null,
    });
  }

  private _getVisibleElementsWithRenderOffsets = memoize(
    (
      opts: Pick<
        GetRenderableElementsOpts,
        | "zoom"
        | "scrollX"
        | "scrollY"
        | "offsetLeft"
        | "offsetTop"
        | "width"
        | "height"
        | "selectedElements"
        | "frameToHighlight"
      > & {
        visibleElements: readonly NonDeletedExcalidrawElement[];
        elementsMap: RenderableElementsMap;
        offsets: ElementRenderOffsets;
        sceneNonce: number | undefined;
        visibilityRevision: number;
      },
    ) => {
      const {
        visibleElements,
        elementsMap,
        offsets,
        selectedElements,
        frameToHighlight,
        zoom,
        scrollX,
        scrollY,
        offsetLeft,
        offsetTop,
        width,
        height,
      } = opts;
      // Shifting the viewport instead of the element also works for arrow
      // labels, whose coordinates derive from their container.
      const isVisible = (
        element: NonDeletedExcalidrawElement,
        offset: ElementRenderOffsets extends ReadonlyMap<string, infer T>
          ? T
          : never,
      ) =>
        isElementInViewport(
          element,
          width,
          height,
          {
            zoom,
            offsetLeft,
            offsetTop,
            scrollX: scrollX + offset.x,
            scrollY: scrollY + offset.y,
          },
          elementsMap,
        );

      const documentVisible = this.getVisibleSet(visibleElements);
      const added = new Set<NonDeletedExcalidrawElement>();
      const removed = new Set<NonDeletedExcalidrawElement>();
      const update = (
        element: NonDeletedExcalidrawElement,
        visible: boolean,
      ) => {
        if (documentVisible.has(element) !== visible) {
          (visible ? added : removed).add(element);
        }
      };
      for (const [id, offset] of offsets) {
        const element = elementsMap.get(id);
        // A bound label's own offset is ignored, and it needs no entry of
        // its own: the static renderer draws it with its container and skips
        // its entry, so its document visibility can stay as it is.
        if (
          !element ||
          (isTextElement(element) && getContainerElement(element, elementsMap))
        ) {
          continue;
        }
        update(element, isVisible(element, offset));
      }

      if (!added.size && !removed.size) {
        return visibleElements;
      }

      const needsFrameReordering =
        frameToHighlight &&
        getCommonFrameId(selectedElements) !== frameToHighlight.id;
      if (!added.size && !needsFrameReordering) {
        return visibleElements.filter((element) => !removed.has(element));
      }

      // Rebuild in scene order when elements enter the view. Frame-drag
      // ordering also needs rebuilding on removals, since the anchoring frame
      // may have left the view.
      const result: NonDeletedExcalidrawElement[] = [];
      for (const element of elementsMap.values()) {
        if (
          added.has(element) ||
          (documentVisible.has(element) && !removed.has(element))
        ) {
          result.push(element);
        }
      }
      return needsFrameReordering
        ? this.sortSelectedElementsIntoHighlightedFrame({
            visibleElements: result,
            selectedElements,
            frameToHighlight,
          })
        : result;
    },
  );

  /** the document-visible elements as a set, cached per visible array */
  private visibleSets = new WeakMap<
    readonly NonDeletedExcalidrawElement[],
    Set<NonDeletedExcalidrawElement>
  >();

  private getVisibleSet(
    visibleElements: readonly NonDeletedExcalidrawElement[],
  ) {
    let set = this.visibleSets.get(visibleElements);
    if (!set) {
      set = new Set(visibleElements);
      this.visibleSets.set(visibleElements, set);
    }
    return set;
  }

  private getVisibleCanvasElements({
    elementsMap,
    zoom,
    offsetLeft,
    offsetTop,
    scrollX,
    scrollY,
    height,
    width,
  }: {
    elementsMap: NonDeletedElementsMap;
    zoom: AppState["zoom"];
    offsetLeft: AppState["offsetLeft"];
    offsetTop: AppState["offsetTop"];
    scrollX: AppState["scrollX"];
    scrollY: AppState["scrollY"];
    height: AppState["height"];
    width: AppState["width"];
  }): readonly NonDeletedExcalidrawElement[] {
    const zoomValue = zoom.value;
    const frameTitleBleed = computeFrameTitleBleed(zoomValue);
    const cache = this.viewportVisibilityCache;
    if (
      cache &&
      cache.elementsMap === elementsMap &&
      cache.elements.length === elementsMap.size
    ) {
      const zoomChanged = cache.zoomValue !== zoomValue;
      const viewportChanged =
        zoomChanged ||
        cache.offsetLeft !== offsetLeft ||
        cache.offsetTop !== offsetTop ||
        cache.scrollX !== scrollX ||
        cache.scrollY !== scrollY ||
        cache.width !== width ||
        cache.height !== height;

      let viewportSceneBounds = cache.viewportSceneBounds;
      const cullBounds = cache.cullBounds;
      if (viewportChanged) {
        viewportSceneBounds = computeViewportSceneBounds(
          zoom,
          offsetLeft,
          offsetTop,
          scrollX,
          scrollY,
          width,
          height,
        );
        if (zoomChanged && cache.frameEntries !== null) {
          for (const [frameIdx, entry] of cache.frameEntries) {
            const topBleed =
              entry.baseBleed > frameTitleBleed
                ? entry.baseBleed
                : frameTitleBleed;
            cullBounds[frameIdx * CULL_BOUNDS_STRIDE + 1] =
              entry.rawY1 - topBleed;
          }
        }
        cache.zoomValue = zoomValue;
        cache.offsetLeft = offsetLeft;
        cache.offsetTop = offsetTop;
        cache.scrollX = scrollX;
        cache.scrollY = scrollY;
        cache.width = width;
        cache.height = height;
        cache.viewportSceneBounds = viewportSceneBounds;
      }

      const viewMinX = viewportSceneBounds[0];
      const viewMinY = viewportSceneBounds[1];
      const viewMaxX = viewportSceneBounds[2];
      const viewMaxY = viewportSceneBounds[3];

      const {
        elements,
        types,
        hotNums,
        visibleFlags,
        metaFlags,
        pointsRefs,
        pointsLengths,
      } = cache;
      const count = elements.length;
      const getShape = ShapeCache.get;
      let anyElementRecomputed = false;
      let visibilityChanged = false;

      for (
        let i = 0, h = 0, b = 0;
        i < count;
        i++, h += HOT_NUM_STRIDE, b += CULL_BOUNDS_STRIDE
      ) {
        const el = elements[i];
        const flags = metaFlags[i];
        let isClean =
          el.version === hotNums[h] &&
          el.versionNonce === hotNums[h + 1] &&
          el.x === hotNums[h + 2] &&
          el.y === hotNums[h + 3] &&
          el.width === hotNums[h + 4] &&
          el.height === hotNums[h + 5] &&
          el.angle === hotNums[h + 6] &&
          el.strokeWidth === hotNums[h + 7] &&
          el.type === types[i];

        if (isClean && (flags & META_HOT_CHECK_MASK) !== 0) {
          if (
            (flags & META_HAS_POINTS_BIT) !== 0 &&
            (!(
              el.type === "line" ||
              el.type === "arrow" ||
              el.type === "freedraw"
            ) ||
              el.points !== pointsRefs[i] ||
              el.points.length !== pointsLengths[i])
          ) {
            isClean = false;
          } else if (
            el.type === "arrow" &&
            Boolean(el.startArrowhead || el.endArrowhead) !==
              ((flags & META_HAS_ARROWHEAD_BIT) !== 0)
          ) {
            isClean = false;
          } else {
            const depKind = flags & META_DEP_KIND_MASK;
            if (depKind === 0) {
              if (
                (flags & META_IS_TEXT_BIT) !== 0 &&
                (el.type !== "text" || el.containerId !== null)
              ) {
                isClean = false;
              }
            } else {
              isClean = isVisibilityDepClean(
                el,
                i,
                depKind,
                cache.depEntries,
                elementsMap,
                getShape,
              );
            }
          }
        }

        if (!isClean) {
          populateVisibilityElementState(
            cache,
            i,
            el,
            elementsMap,
            frameTitleBleed,
          );
          anyElementRecomputed = true;
        }

        if (viewportChanged || !isClean) {
          const nextVisible =
            viewMinX <= cullBounds[b + 2] &&
            viewMinY <= cullBounds[b + 3] &&
            viewMaxX >= cullBounds[b] &&
            viewMaxY >= cullBounds[b + 1]
              ? 1
              : 0;
          if (nextVisible !== visibleFlags[i]) {
            visibleFlags[i] = nextVisible;
            visibilityChanged = true;
          }
        }
      }

      if (anyElementRecomputed) {
        this.viewportVisibilityRevision++;
      }

      if (!visibilityChanged) {
        return cache.visibleElements;
      }

      const nextVisibleElements: NonDeletedExcalidrawElement[] = [];
      for (let i = 0; i < count; i++) {
        if (visibleFlags[i] === 1) {
          nextVisibleElements.push(elements[i]);
        }
      }
      cache.visibleElements = nextVisibleElements;
      return nextVisibleElements;
    }

    const viewportSceneBounds = computeViewportSceneBounds(
      zoom,
      offsetLeft,
      offsetTop,
      scrollX,
      scrollY,
      width,
      height,
    );
    const viewMinX = viewportSceneBounds[0];
    const viewMinY = viewportSceneBounds[1];
    const viewMaxX = viewportSceneBounds[2];
    const viewMaxY = viewportSceneBounds[3];

    const count = elementsMap.size;
    const visibleElements: NonDeletedExcalidrawElement[] = [];
    const nextCache: ViewportVisibilityCache = {
      elementsMap,
      zoomValue,
      offsetLeft,
      offsetTop,
      scrollX,
      scrollY,
      width,
      height,
      viewportSceneBounds,
      elements: new Array<NonDeletedExcalidrawElement>(count),
      types: new Array<ExcalidrawElement["type"]>(count),
      hotNums: new Float64Array(count * HOT_NUM_STRIDE),
      cullBounds: new Float64Array(count * CULL_BOUNDS_STRIDE),
      visibleFlags: new Uint8Array(count),
      metaFlags: new Uint8Array(count),
      pointsRefs: new Array<readonly LocalPoint[] | null>(count),
      pointsLengths: new Int32Array(count),
      depEntries: null,
      frameEntries: null,
      visibleElements,
    };

    const cullBounds = nextCache.cullBounds;
    const visibleFlags = nextCache.visibleFlags;
    let idx = 0;
    let cullBase = 0;
    for (const element of elementsMap.values()) {
      populateVisibilityElementState(
        nextCache,
        idx,
        element,
        elementsMap,
        frameTitleBleed,
      );
      if (
        viewMinX <= cullBounds[cullBase + 2] &&
        viewMinY <= cullBounds[cullBase + 3] &&
        viewMaxX >= cullBounds[cullBase] &&
        viewMaxY >= cullBounds[cullBase + 1]
      ) {
        visibleFlags[idx] = 1;
        visibleElements.push(element);
      }
      idx++;
      cullBase += CULL_BOUNDS_STRIDE;
    }

    this.viewportVisibilityCache = nextCache;
    this.viewportVisibilityRevision++;

    return visibleElements;
  }

  private getRenderableElementsMap({
    elements,
    editingTextElement,
    newElement,
  }: {
    elements: readonly NonDeletedExcalidrawElement[];
    editingTextElement: AppState["editingTextElement"];
    newElement: AppState["newElement"];
  }) {
    const elementsMap = toBrandedType<RenderableElementsMap>(new Map());
    const newElementCanvasElement = newElement?.frameId ? null : newElement;

    for (const element of elements) {
      if (newElementCanvasElement?.id === element.id) {
        continue;
      }

      // we don't want to render text element that's being currently edited
      // (it's rendered on remote only)
      if (
        !editingTextElement ||
        editingTextElement.type !== "text" ||
        element.id !== editingTextElement.id
      ) {
        elementsMap.set(element.id, element);
      }
    }
    return { elementsMap, newElementCanvasElement };
  }

  private sortSelectedElementsIntoHighlightedFrame<
    T extends ExcalidrawElement,
  >({
    visibleElements,
    selectedElements,
    frameToHighlight,
  }: {
    selectedElements: readonly NonDeletedExcalidrawElement[];
    visibleElements: readonly T[];
    frameToHighlight: NonDeleted<ExcalidrawFrameLikeElement>;
  }): readonly T[] {
    if (!selectedElements.length) {
      return visibleElements;
    }

    // we assume all selected elements are eligible frame children if
    // frameToHighlight is defined
    const selectedElementsMap = arrayToMap(selectedElements);

    // thus, all deselected elements are the ones we won't reorder
    const deselectedElements = visibleElements.filter(
      (element) => !selectedElementsMap.has(element.id),
    );

    const insertionIndex = getFrameChildrenInsertionIndex(
      deselectedElements,
      frameToHighlight.id,
    );

    if (insertionIndex === null) {
      return visibleElements;
    }

    return [
      ...deselectedElements.slice(0, insertionIndex),
      ...selectedElements,
      ...deselectedElements.slice(insertionIndex),
    ] as readonly T[];
  }

  private _getRenderableElementsMap = memoize(
    ({
      elements,
      editingTextElement,
      newElement,
      newElementFrameId,
    }: {
      elements: readonly NonDeletedExcalidrawElement[];
      editingTextElement: AppState["editingTextElement"];
      newElement: AppState["newElement"];
      newElementFrameId: ExcalidrawElement["frameId"];
    }) => {
      const newElementCanvasElement = newElementFrameId ? null : newElement;
      if (!newElementCanvasElement && editingTextElement?.type !== "text") {
        const nonDeletedElementsMap = this.scene.getNonDeletedElementsMap();
        if (nonDeletedElementsMap.size === elements.length) {
          return {
            elementsMap: toBrandedType<RenderableElementsMap>(
              nonDeletedElementsMap,
            ),
            newElementCanvasElement: null,
          };
        }
      }

      return this.getRenderableElementsMap({
        elements,
        editingTextElement,
        newElement,
      });
    },
  );

  private _getRenderableElements = memoize(
    ({
      canvasNonce,
      zoom,
      offsetLeft,
      offsetTop,
      scrollX,
      scrollY,
      height,
      width,
      editingTextElement,
      newElement,
      newElementFrameId,
    }: Pick<
      GetRenderableElementsOpts,
      | "zoom"
      | "offsetLeft"
      | "offsetTop"
      | "scrollX"
      | "scrollY"
      | "height"
      | "width"
      | "editingTextElement"
      | "newElement"
    > & {
      canvasNonce: string;
      newElementFrameId: ExcalidrawElement["frameId"];
    }) => {
      const { elementsMap, newElementCanvasElement } =
        this._getRenderableElementsMap({
          elements: this.scene.getNonDeletedElements(),
          editingTextElement,
          newElement,
          newElementFrameId,
        });

      const visibleElements = this.getVisibleCanvasElements({
        elementsMap,
        zoom,
        offsetLeft,
        offsetTop,
        scrollX,
        scrollY,
        height,
        width,
      });

      return {
        elementsMap,
        visibleElements,
        newElementCanvasElement,
        canvasNonce,
      };
    },
  );

  public getRenderableElements = (opts: GetRenderableElementsOpts) => {
    const { newElement } = opts;
    // A new element being drag-sized is mutated in place without informing
    // the scene, so `sceneNonce` doesn't move. Fold the element's own nonce
    // in where a canvas draws it from the live element but memoizes on this
    // nonce: a framed new element stays in the static canvas' element map
    // (see getRenderableElementsMap), and a new text gets its dashed text box
    // drawn by the interactive canvas (it doubles as `editingTextElement`).
    const canvasNonce = `${this.scene.getSceneNonce()}${
      newElement?.frameId || isTextElement(newElement)
        ? `:${newElement.versionNonce}`
        : ""
    }`;

    const ret = this._getRenderableElements({
      canvasNonce,

      // don't spread `opts` because we don't want to memoize on some props

      zoom: opts.zoom,
      offsetLeft: opts.offsetLeft,
      offsetTop: opts.offsetTop,
      scrollX: opts.scrollX,
      scrollY: opts.scrollY,
      height: opts.height,
      width: opts.width,
      editingTextElement: opts.editingTextElement,
      newElement: opts.newElement,
      newElementFrameId: opts.newElement?.frameId ?? null,
    });

    // if we're dragging elements over a frame, reorder the selected elements
    // inside the frame during render (we don't set the `element.frameId` until
    // pointerup else we'd have to painstainly restore the orig index if user
    // didn't end up adding elements to the frame)
    if (
      opts.frameToHighlight &&
      opts.selectedElementsAreBeingDragged &&
      // if all dragged elements are already in the frame, don't reorder
      getCommonFrameId(opts.selectedElements) !== opts.frameToHighlight.id
    ) {
      const reorderedVisibleElements =
        this.sortSelectedElementsIntoHighlightedFrame({
          visibleElements: ret.visibleElements,
          selectedElements: opts.selectedElements,
          frameToHighlight: opts.frameToHighlight,
        });

      return {
        ...ret,
        visibleElements: reorderedVisibleElements,
      };
    }

    return ret;
  };

  // NOTE Doesn't destroy everything (scene, rc, etc.) because it may not be
  // safe to break TS contract here (for upstream cases)
  public destroy(staticCanvas: HTMLCanvasElement) {
    cancelStaticSceneThrottle(staticCanvas);
    this._getRenderableElementsMap.clear();
    this._getRenderableElements.clear();
    this._getVisibleElementsWithRenderOffsets.clear();
    this.viewportVisibilityCache = null;
    this.viewportVisibilityRevision = 0;
  }
}
