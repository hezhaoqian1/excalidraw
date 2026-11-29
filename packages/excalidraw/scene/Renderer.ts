import {
  getCommonFrameId,
  getFrameChildrenInsertionIndex,
  getContainerElement,
  isArrowElement,
  isBoundToContainer,
  isElementInViewport,
  isLinearElement,
  isTextElement,
} from "@excalidraw/element";

import {
  arrayToMap,
  memoize,
  toBrandedType,
  viewportCoordsToSceneCoords,
  type Bounds,
} from "@excalidraw/common";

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
  versions: Float64Array;
  versionNonces: Float64Array;
  visibleFlags: Uint8Array;
  hasExternalDeps: Uint8Array;
  visibleElements: NonDeletedExcalidrawElement[];
};

const hasExternalVisibilityDeps = (
  element: NonDeletedExcalidrawElement,
  elementsMap: NonDeletedElementsMap,
): boolean => {
  if (isBoundToContainer(element)) {
    const container = getContainerElement(element, elementsMap);
    return container !== null && isArrowElement(container);
  }
  return (
    isLinearElement(element) &&
    element.boundElements !== null &&
    element.boundElements.length > 0
  );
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
    const cache = this.viewportVisibilityCache;
    if (
      cache &&
      cache.elementsMap === elementsMap &&
      cache.elements.length === elementsMap.size &&
      cache.zoomValue === zoomValue &&
      cache.offsetLeft === offsetLeft &&
      cache.offsetTop === offsetTop &&
      cache.scrollX === scrollX &&
      cache.scrollY === scrollY &&
      cache.width === width &&
      cache.height === height
    ) {
      const {
        elements,
        versions,
        versionNonces,
        visibleFlags,
        hasExternalDeps,
        viewportSceneBounds,
      } = cache;
      const count = elements.length;
      let viewTransformations: {
        zoom: AppState["zoom"];
        offsetLeft: AppState["offsetLeft"];
        offsetTop: AppState["offsetTop"];
        scrollX: AppState["scrollX"];
        scrollY: AppState["scrollY"];
      } | null = null;
      let visibilityChanged = false;

      for (let i = 0; i < count; i++) {
        const element = elements[i];
        const version = element.version;
        const versionNonce = element.versionNonce;
        if (
          hasExternalDeps[i] === 0 &&
          version !== 0 &&
          version === versions[i] &&
          versionNonce === versionNonces[i]
        ) {
          continue;
        }

        if (!viewTransformations) {
          viewTransformations = {
            zoom,
            offsetLeft,
            offsetTop,
            scrollX,
            scrollY,
          };
        }

        versions[i] = version;
        versionNonces[i] = versionNonce;
        hasExternalDeps[i] = hasExternalVisibilityDeps(element, elementsMap)
          ? 1
          : 0;

        const nextVisible = isElementInViewport(
          element,
          width,
          height,
          viewTransformations,
          elementsMap,
          viewportSceneBounds,
        )
          ? 1
          : 0;

        if (nextVisible !== visibleFlags[i]) {
          visibleFlags[i] = nextVisible;
          visibilityChanged = true;
        }
      }

      if (viewTransformations !== null) {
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
    const viewportSceneBounds: Bounds = [
      topLeftSceneCoords.x,
      topLeftSceneCoords.y,
      bottomRightSceneCoords.x,
      bottomRightSceneCoords.y,
    ];

    const count = elementsMap.size;
    const elements = new Array<NonDeletedExcalidrawElement>(count);
    const versions = new Float64Array(count);
    const versionNonces = new Float64Array(count);
    const visibleFlags = new Uint8Array(count);
    const hasExternalDeps = new Uint8Array(count);
    const visibleElements: NonDeletedExcalidrawElement[] = [];

    let idx = 0;
    for (const element of elementsMap.values()) {
      elements[idx] = element;
      versions[idx] = element.version;
      versionNonces[idx] = element.versionNonce;
      hasExternalDeps[idx] = hasExternalVisibilityDeps(element, elementsMap)
        ? 1
        : 0;

      if (
        isElementInViewport(
          element,
          width,
          height,
          viewTransformations,
          elementsMap,
          viewportSceneBounds,
        )
      ) {
        visibleFlags[idx] = 1;
        visibleElements.push(element);
      }
      idx++;
    }

    this.viewportVisibilityCache = {
      elementsMap,
      zoomValue,
      offsetLeft,
      offsetTop,
      scrollX,
      scrollY,
      width,
      height,
      viewportSceneBounds,
      elements,
      versions,
      versionNonces,
      visibleFlags,
      hasExternalDeps,
      visibleElements,
    };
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
