import React, { useEffect, useRef } from "react";

import { isShallowEqual } from "@excalidraw/common";

import type {
  NonDeletedExcalidrawElement,
  NonDeletedSceneElementsMap,
} from "@excalidraw/element/types";

import { isRenderThrottlingEnabled } from "../../reactUtils";
import { renderStaticScene } from "../../renderer/staticScene";

import type {
  RenderableElementsMap,
  StaticCanvasRenderConfig,
} from "../../scene/types";
import type { AppState, StaticCanvasAppState } from "../../types";
import type { RoughCanvas } from "roughjs/bin/canvas";

export type StaticCanvasDirectRenderParams = {
  elementsMap: RenderableElementsMap;
  allElementsMap: NonDeletedSceneElementsMap;
  visibleElements: readonly NonDeletedExcalidrawElement[];
  canvasNonce: string;
  scale: number;
  appState: StaticCanvasAppState;
  renderConfig: StaticCanvasRenderConfig;
};

export type StaticCanvasDirectRenderFn = (
  params: StaticCanvasDirectRenderParams,
) => void;

type StaticRenderSnapshot = StaticCanvasDirectRenderParams & {
  canvas: HTMLCanvasElement;
  rc: RoughCanvas;
  canvasWidth: number;
  canvasHeight: number;
};

type StaticCanvasProps = {
  canvas: HTMLCanvasElement;
  rc: RoughCanvas;
  elementsMap: RenderableElementsMap;
  allElementsMap: NonDeletedSceneElementsMap;
  visibleElements: readonly NonDeletedExcalidrawElement[];
  canvasNonce: string;
  selectionNonce: number | undefined;
  scale: number;
  appState: StaticCanvasAppState;
  renderConfig: StaticCanvasRenderConfig;
  directRenderRef?: React.MutableRefObject<StaticCanvasDirectRenderFn | null>;
  directSyncNonce?: number;
};

const isSameStaticRender = (
  prev: StaticRenderSnapshot | null,
  next: StaticRenderSnapshot,
) => {
  if (!prev) {
    return false;
  }

  return (
    prev.canvas === next.canvas &&
    prev.rc === next.rc &&
    prev.canvasWidth === next.canvasWidth &&
    prev.canvasHeight === next.canvasHeight &&
    prev.canvasNonce === next.canvasNonce &&
    prev.scale === next.scale &&
    prev.elementsMap === next.elementsMap &&
    prev.allElementsMap === next.allElementsMap &&
    prev.visibleElements === next.visibleElements &&
    (prev.appState === next.appState ||
      isShallowEqual(
        getRelevantAppStateProps(prev.appState as AppState),
        getRelevantAppStateProps(next.appState as AppState),
      )) &&
    isShallowEqual(prev.renderConfig, next.renderConfig)
  );
};

const StaticCanvas = (props: StaticCanvasProps) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const isComponentMounted = useRef(false);
  const lastRenderedRef = useRef<StaticRenderSnapshot | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const { directRenderRef } = props;

  useEffect(() => {
    return () => {
      lastRenderedRef.current = null;
    };
  }, []);

  useEffect(() => {
    props.canvas.style.width = `${props.appState.width}px`;
    props.canvas.style.height = `${props.appState.height}px`;
    props.canvas.width = props.appState.width * props.scale;
    props.canvas.height = props.appState.height * props.scale;
    lastRenderedRef.current = null;
  }, [props.appState.height, props.appState.width, props.canvas, props.scale]);

  useEffect(() => {
    if (!directRenderRef) {
      return;
    }

    directRenderRef.current = (params) => {
      if (!isComponentMounted.current || !wrapperRef.current) {
        return;
      }

      const { canvas, rc } = propsRef.current;
      const expectedWidth = Math.trunc(params.appState.width * params.scale);
      const expectedHeight = Math.trunc(params.appState.height * params.scale);
      if (canvas.width !== expectedWidth || canvas.height !== expectedHeight) {
        return;
      }

      const snapshot: StaticRenderSnapshot = {
        canvas,
        rc,
        canvasWidth: canvas.width,
        canvasHeight: canvas.height,
        canvasNonce: params.canvasNonce,
        scale: params.scale,
        elementsMap: params.elementsMap,
        allElementsMap: params.allElementsMap,
        visibleElements: params.visibleElements,
        appState: params.appState,
        renderConfig: params.renderConfig,
      };

      if (isSameStaticRender(lastRenderedRef.current, snapshot)) {
        return;
      }

      renderStaticScene(
        {
          canvas,
          rc,
          scale: params.scale,
          elementsMap: params.elementsMap,
          allElementsMap: params.allElementsMap,
          visibleElements: params.visibleElements,
          appState: params.appState,
          renderConfig: params.renderConfig,
        },
        isRenderThrottlingEnabled(),
      );
      lastRenderedRef.current = snapshot;
    };

    return () => {
      directRenderRef.current = null;
    };
  }, [directRenderRef]);

  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) {
      return;
    }

    const canvas = props.canvas;

    if (!isComponentMounted.current) {
      isComponentMounted.current = true;

      wrapper.replaceChildren(canvas);
      canvas.classList.add("excalidraw__canvas", "static");
    }

    const currentSnapshot: StaticRenderSnapshot = {
      canvas,
      rc: props.rc,
      canvasWidth: canvas.width,
      canvasHeight: canvas.height,
      canvasNonce: props.canvasNonce,
      scale: props.scale,
      elementsMap: props.elementsMap,
      allElementsMap: props.allElementsMap,
      visibleElements: props.visibleElements,
      appState: props.appState,
      renderConfig: props.renderConfig,
    };

    if (isSameStaticRender(lastRenderedRef.current, currentSnapshot)) {
      return;
    }

    renderStaticScene(
      {
        canvas,
        rc: props.rc,
        scale: props.scale,
        elementsMap: props.elementsMap,
        allElementsMap: props.allElementsMap,
        visibleElements: props.visibleElements,
        appState: props.appState,
        renderConfig: props.renderConfig,
      },
      isRenderThrottlingEnabled(),
    );
    lastRenderedRef.current = currentSnapshot;
  });

  return <div className="excalidraw__canvas-wrapper" ref={wrapperRef} />;
};

const getRelevantAppStateProps = (appState: AppState): StaticCanvasAppState => {
  const relevantAppStateProps = {
    zoom: appState.zoom,
    scrollX: appState.scrollX,
    scrollY: appState.scrollY,
    width: appState.width,
    height: appState.height,
    viewModeEnabled: appState.viewModeEnabled,
    openDialog: appState.openDialog,
    hoveredElementIds: appState.hoveredElementIds,
    offsetLeft: appState.offsetLeft,
    offsetTop: appState.offsetTop,
    theme: appState.theme,
    shouldCacheIgnoreZoom: appState.shouldCacheIgnoreZoom,
    viewBackgroundColor: appState.viewBackgroundColor,
    exportScale: appState.exportScale,
    selectedElementsAreBeingDragged: appState.selectedElementsAreBeingDragged,
    gridSize: appState.gridSize,
    gridStep: appState.gridStep,
    frameRendering: appState.frameRendering,
    selectedElementIds: appState.selectedElementIds,
    frameToHighlight: appState.frameToHighlight,
    editingGroupId: appState.editingGroupId,
    currentHoveredFontFamily: appState.currentHoveredFontFamily,
    croppingElementId: appState.croppingElementId,
    suggestedBinding: appState.suggestedBinding,
  };

  return relevantAppStateProps;
};

const areEqual = (
  prevProps: StaticCanvasProps,
  nextProps: StaticCanvasProps,
) => {
  if (
    prevProps.directSyncNonce !== nextProps.directSyncNonce ||
    prevProps.canvasNonce !== nextProps.canvasNonce ||
    prevProps.scale !== nextProps.scale ||
    // we need to memoize on elementsMap because they may have renewed
    // even if canvasNonce didn't change (e.g. we filter elements out based
    // on appState)
    prevProps.elementsMap !== nextProps.elementsMap ||
    prevProps.visibleElements !== nextProps.visibleElements
  ) {
    return false;
  }

  return (
    isShallowEqual(
      // asserting AppState because we're being passed the whole AppState
      // but resolve to only the StaticCanvas-relevant props
      getRelevantAppStateProps(prevProps.appState as AppState),
      getRelevantAppStateProps(nextProps.appState as AppState),
    ) && isShallowEqual(prevProps.renderConfig, nextProps.renderConfig)
  );
};

export default React.memo(StaticCanvas, areEqual);
