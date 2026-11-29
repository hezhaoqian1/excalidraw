import React, { useCallback, useEffect, useRef } from "react";

import {
  isShallowEqual,
  sceneCoordsToViewportCoords,
  type EditorInterface,
} from "@excalidraw/common";

import type {
  InteractiveCanvasRenderConfig,
  InteractiveSceneRenderAnimationState,
  InteractiveSceneRenderConfig,
  RenderableElementsMap,
  RenderInteractiveSceneCallback,
} from "@excalidraw/excalidraw/scene/types";

import type {
  NonDeletedExcalidrawElement,
  NonDeletedSceneElementsMap,
} from "@excalidraw/element/types";

import { t } from "../../i18n";
import { getSelectionColor } from "../../renderer/helpers";
import { renderInteractiveScene } from "../../renderer/interactiveScene";

import { AnimationController } from "../../renderer/animation";

import type {
  AppClassProperties,
  AppState,
  InteractiveCanvasAppState,
} from "../../types";
import type { DOMAttributes } from "react";

export type InteractiveCanvasDirectRenderParams = {
  elementsMap: RenderableElementsMap;
  visibleElements: readonly NonDeletedExcalidrawElement[];
  selectedElements: readonly NonDeletedExcalidrawElement[];
  allElementsMap: NonDeletedSceneElementsMap;
  canvasNonce: string;
  selectionNonce: number | undefined;
  scale: number;
  appState: InteractiveCanvasAppState;
};

export type InteractiveCanvasDirectRenderFn = (
  params: InteractiveCanvasDirectRenderParams,
) => void;

type InteractiveRenderSnapshot = InteractiveCanvasDirectRenderParams & {
  canvas: HTMLCanvasElement | null;
  canvasWidth: number;
  canvasHeight: number;
  renderScrollbars: boolean;
  interactionEnabled: boolean;
  navigationEnabled: boolean;
};

const EMPTY_REMOTE_POINTER_BUTTON: InteractiveCanvasRenderConfig["remotePointerButton"] =
  new Map();
const EMPTY_REMOTE_POINTER_VIEWPORT_COORDS: InteractiveCanvasRenderConfig["remotePointerViewportCoords"] =
  new Map();
const EMPTY_REMOTE_SELECTED_ELEMENT_IDS: InteractiveCanvasRenderConfig["remoteSelectedElementIds"] =
  new Map();
const EMPTY_REMOTE_POINTER_USERNAMES: InteractiveCanvasRenderConfig["remotePointerUsernames"] =
  new Map();
const EMPTY_REMOTE_POINTER_USER_STATES: InteractiveCanvasRenderConfig["remotePointerUserStates"] =
  new Map();

const isSameInteractiveRender = (
  prev: InteractiveRenderSnapshot | null,
  next: InteractiveRenderSnapshot,
) => {
  if (!prev) {
    return false;
  }

  return (
    prev.canvas === next.canvas &&
    prev.canvasWidth === next.canvasWidth &&
    prev.canvasHeight === next.canvasHeight &&
    prev.canvasNonce === next.canvasNonce &&
    prev.selectionNonce === next.selectionNonce &&
    prev.scale === next.scale &&
    prev.elementsMap === next.elementsMap &&
    prev.visibleElements === next.visibleElements &&
    prev.selectedElements === next.selectedElements &&
    prev.allElementsMap === next.allElementsMap &&
    prev.renderScrollbars === next.renderScrollbars &&
    prev.interactionEnabled === next.interactionEnabled &&
    prev.navigationEnabled === next.navigationEnabled &&
    (prev.appState === next.appState ||
      isShallowEqual(
        getRelevantAppStateProps(prev.appState as AppState),
        getRelevantAppStateProps(next.appState as AppState),
      ))
  );
};

type InteractiveCanvasProps = {
  containerRef: React.RefObject<HTMLDivElement | null>;
  canvas: HTMLCanvasElement | null;
  elementsMap: RenderableElementsMap;
  visibleElements: readonly NonDeletedExcalidrawElement[];
  selectedElements: readonly NonDeletedExcalidrawElement[];
  allElementsMap: NonDeletedSceneElementsMap;
  canvasNonce: string;
  selectionNonce: number | undefined;
  scale: number;
  appState: InteractiveCanvasAppState;
  renderScrollbars: boolean;
  editorInterface: EditorInterface;
  app: AppClassProperties;
  interactionEnabled: boolean;
  navigationEnabled: boolean;
  directRenderRef?: React.MutableRefObject<InteractiveCanvasDirectRenderFn | null>;
  directSyncNonce?: number;
  renderInteractiveSceneCallback: (
    data: RenderInteractiveSceneCallback,
  ) => void;
  handleCanvasRef: (canvas: HTMLCanvasElement | null) => void;
  onContextMenu: Exclude<
    DOMAttributes<HTMLCanvasElement | HTMLDivElement>["onContextMenu"],
    undefined
  >;
  onClick: Exclude<DOMAttributes<HTMLCanvasElement>["onClick"], undefined>;
  onPointerMove: Exclude<
    DOMAttributes<HTMLCanvasElement>["onPointerMove"],
    undefined
  >;
  onPointerUp: Exclude<
    DOMAttributes<HTMLCanvasElement>["onPointerUp"],
    undefined
  >;
  onPointerCancel: Exclude<
    DOMAttributes<HTMLCanvasElement>["onPointerCancel"],
    undefined
  >;
  onTouchMove: Exclude<
    DOMAttributes<HTMLCanvasElement>["onTouchMove"],
    undefined
  >;
  onPointerDown: Exclude<
    DOMAttributes<HTMLCanvasElement>["onPointerDown"],
    undefined
  >;
  onDoubleClick: Exclude<
    DOMAttributes<HTMLCanvasElement>["onDoubleClick"],
    undefined
  >;
};

const InteractiveCanvas = (props: InteractiveCanvasProps) => {
  const isComponentMounted = useRef(false);
  const rendererParams = useRef(null as InteractiveSceneRenderConfig | null);
  const lastRenderedRef = useRef<InteractiveRenderSnapshot | null>(null);
  const selectionColorCacheRef = useRef<{
    container: HTMLDivElement | null;
    ownerDocument: Document | null;
    isDarkClass: boolean;
    theme: AppState["theme"];
    color: string;
  } | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const { directRenderRef } = props;

  // Unique per mounted instance so concurrent editors don't share the
  // interactive scene animation slot.
  const animationKeyRef = useRef<symbol | null>(null);
  if (animationKeyRef.current === null) {
    animationKeyRef.current = Symbol("interactiveSceneAnimation");
  }
  const animationKey = animationKeyRef.current;

  const scheduleInteractiveRender = useCallback(
    (
      params: InteractiveCanvasDirectRenderParams,
      snapshot: InteractiveRenderSnapshot,
    ) => {
      const currentProps = propsRef.current;

      let remotePointerButton = EMPTY_REMOTE_POINTER_BUTTON;
      let remotePointerViewportCoords = EMPTY_REMOTE_POINTER_VIEWPORT_COORDS;
      let remoteSelectedElementIds = EMPTY_REMOTE_SELECTED_ELEMENT_IDS;
      let remotePointerUsernames = EMPTY_REMOTE_POINTER_USERNAMES;
      let remotePointerUserStates = EMPTY_REMOTE_POINTER_USER_STATES;

      if (params.appState.collaborators.size > 0) {
        remotePointerButton = new Map();
        remotePointerViewportCoords = new Map();
        remoteSelectedElementIds = new Map();
        remotePointerUsernames = new Map();
        remotePointerUserStates = new Map();

        params.appState.collaborators.forEach((user, socketId) => {
          if (user.selectedElementIds) {
            for (const id of Object.keys(user.selectedElementIds)) {
              if (!remoteSelectedElementIds.has(id)) {
                remoteSelectedElementIds.set(id, []);
              }
              remoteSelectedElementIds.get(id)!.push(socketId);
            }
          }
          if (!user.pointer || user.pointer.renderCursor === false) {
            return;
          }
          if (user.username) {
            remotePointerUsernames.set(socketId, user.username);
          }
          if (user.userState) {
            remotePointerUserStates.set(socketId, user.userState);
          }
          remotePointerViewportCoords.set(
            socketId,
            sceneCoordsToViewportCoords(
              {
                sceneX: user.pointer.x,
                sceneY: user.pointer.y,
              },
              params.appState,
            ),
          );
          remotePointerButton.set(socketId, user.button);
        });
      }

      const container = currentProps.containerRef?.current ?? null;
      const ownerDocument = container?.ownerDocument ?? null;
      const isDarkClass = container?.classList.contains("theme--dark") ?? false;
      let selectionColor: string;
      if (
        selectionColorCacheRef.current &&
        selectionColorCacheRef.current.container === container &&
        selectionColorCacheRef.current.ownerDocument === ownerDocument &&
        selectionColorCacheRef.current.isDarkClass === isDarkClass &&
        selectionColorCacheRef.current.theme === params.appState.theme
      ) {
        selectionColor = selectionColorCacheRef.current.color;
      } else {
        selectionColor = getSelectionColor(container);
        selectionColorCacheRef.current = {
          container,
          ownerDocument,
          isDarkClass,
          theme: params.appState.theme,
          color: selectionColor,
        };
      }

      rendererParams.current = {
        app: currentProps.app,
        canvas: snapshot.canvas,
        elementsMap: params.elementsMap,
        visibleElements: params.visibleElements,
        selectedElements: params.selectedElements,
        allElementsMap: params.allElementsMap,
        scale: params.scale,
        appState: params.appState,
        renderConfig: {
          remotePointerViewportCoords,
          remotePointerButton,
          remoteSelectedElementIds,
          remotePointerUsernames,
          remotePointerUserStates,
          selectionColor,
          renderScrollbars: currentProps.renderScrollbars,
          // NOTE not memoized on so we don't rerender on cursor move
          lastViewportPosition: currentProps.app.viewport.lastPosition,
        },
        editorInterface: currentProps.editorInterface,
        callback: currentProps.renderInteractiveSceneCallback,
        animationState: {
          bindingHighlight: undefined,
        },
        deltaTime: 0,
      };

      if (!AnimationController.running(animationKey)) {
        AnimationController.start<InteractiveSceneRenderAnimationState>(
          animationKey,
          ({ deltaTime, state }) => {
            const nextAnimationState = renderInteractiveScene({
              ...rendererParams.current!,
              deltaTime,
              animationState: state,
            }).animationState;

            if (nextAnimationState) {
              for (const key in nextAnimationState) {
                if (
                  nextAnimationState[
                    key as keyof InteractiveSceneRenderAnimationState
                  ] !== undefined
                ) {
                  return nextAnimationState;
                }
              }
            }

            return undefined;
          },
          currentProps.app.ownerWindow,
        );
      }

      lastRenderedRef.current = snapshot;
    },
    [animationKey],
  );

  useEffect(() => {
    return () => {
      AnimationController.cancel(animationKey);
      lastRenderedRef.current = null;
      selectionColorCacheRef.current = null;
    };
  }, [animationKey]);

  useEffect(() => {
    if (!directRenderRef) {
      return;
    }

    directRenderRef.current = (params) => {
      if (!isComponentMounted.current) {
        return;
      }

      const currentProps = propsRef.current;
      const canvas = currentProps.canvas;
      const expectedWidth = Math.trunc(params.appState.width * params.scale);
      const expectedHeight = Math.trunc(params.appState.height * params.scale);
      if (
        !canvas ||
        canvas.width !== expectedWidth ||
        canvas.height !== expectedHeight
      ) {
        return;
      }

      const snapshot: InteractiveRenderSnapshot = {
        canvas,
        canvasWidth: canvas.width,
        canvasHeight: canvas.height,
        canvasNonce: params.canvasNonce,
        selectionNonce: params.selectionNonce,
        scale: params.scale,
        elementsMap: params.elementsMap,
        visibleElements: params.visibleElements,
        selectedElements: params.selectedElements,
        allElementsMap: params.allElementsMap,
        renderScrollbars: currentProps.renderScrollbars,
        interactionEnabled: currentProps.interactionEnabled,
        navigationEnabled: currentProps.navigationEnabled,
        appState: params.appState,
      };

      if (isSameInteractiveRender(lastRenderedRef.current, snapshot)) {
        return;
      }

      scheduleInteractiveRender(params, snapshot);
    };

    return () => {
      directRenderRef.current = null;
    };
  }, [directRenderRef, scheduleInteractiveRender]);

  useEffect(() => {
    if (!isComponentMounted.current) {
      isComponentMounted.current = true;
      return;
    }

    const snapshot: InteractiveRenderSnapshot = {
      canvas: props.canvas,
      canvasWidth: props.canvas
        ? props.canvas.width
        : Math.trunc(props.appState.width * props.scale),
      canvasHeight: props.canvas
        ? props.canvas.height
        : Math.trunc(props.appState.height * props.scale),
      canvasNonce: props.canvasNonce,
      selectionNonce: props.selectionNonce,
      scale: props.scale,
      elementsMap: props.elementsMap,
      visibleElements: props.visibleElements,
      selectedElements: props.selectedElements,
      allElementsMap: props.allElementsMap,
      renderScrollbars: props.renderScrollbars,
      interactionEnabled: props.interactionEnabled,
      navigationEnabled: props.navigationEnabled,
      appState: props.appState,
    };

    if (isSameInteractiveRender(lastRenderedRef.current, snapshot)) {
      return;
    }

    scheduleInteractiveRender(
      {
        elementsMap: props.elementsMap,
        visibleElements: props.visibleElements,
        selectedElements: props.selectedElements,
        allElementsMap: props.allElementsMap,
        canvasNonce: props.canvasNonce,
        selectionNonce: props.selectionNonce,
        scale: props.scale,
        appState: props.appState,
      },
      snapshot,
    );
  });

  return (
    <canvas
      className="excalidraw__canvas interactive"
      // NOTE no `cursor` style here — the cursor is managed imperatively
      // (see `AppCursor`); an inline style would clobber it whenever its
      // computed value changes across rerenders
      style={{
        width: props.appState.width,
        height: props.appState.height,
      }}
      width={props.appState.width * props.scale}
      height={props.appState.height * props.scale}
      ref={props.handleCanvasRef}
      // NOTE all the handlers early-exit in App when the editor is
      // non-interactive (running only a restricted, link-only code path if
      // `interaction.allowed.links` is enabled), so they're safe to bind
      // unconditionally
      onContextMenu={props.onContextMenu}
      onClick={props.onClick}
      onPointerMove={props.onPointerMove}
      onPointerUp={props.onPointerUp}
      onPointerCancel={props.onPointerCancel}
      onTouchMove={props.onTouchMove}
      onPointerDown={props.onPointerDown}
      onDoubleClick={
        props.appState.viewModeEnabled ? undefined : props.onDoubleClick
      }
    >
      {t("labels.drawingCanvas")}
    </canvas>
  );
};

const getRelevantAppStateProps = (
  appState: AppState,
): InteractiveCanvasAppState => ({
  zoom: appState.zoom,
  scrollX: appState.scrollX,
  scrollY: appState.scrollY,
  width: appState.width,
  height: appState.height,
  viewModeEnabled: appState.viewModeEnabled,
  activeTool: appState.activeTool,
  openDialog: appState.openDialog,
  editingGroupId: appState.editingGroupId,
  selectedElementIds: appState.selectedElementIds,
  frameToHighlight: appState.frameToHighlight,
  offsetLeft: appState.offsetLeft,
  offsetTop: appState.offsetTop,
  theme: appState.theme,
  selectionElement: appState.selectionElement,
  selectedGroupIds: appState.selectedGroupIds,
  selectedLinearElement: appState.selectedLinearElement,
  multiElement: appState.multiElement,
  newElement: appState.newElement,
  isBindingEnabled: appState.isBindingEnabled,
  isMidpointSnappingEnabled: appState.isMidpointSnappingEnabled,
  gridModeEnabled: appState.gridModeEnabled,
  suggestedBinding: appState.suggestedBinding,
  textToolHover: appState.textToolHover,
  isRotating: appState.isRotating,
  elementsToHighlight: appState.elementsToHighlight,
  collaborators: appState.collaborators, // Necessary for collab. sessions
  activeEmbeddable: appState.activeEmbeddable,
  snapLines: appState.snapLines,
  zenModeEnabled: appState.zenModeEnabled,
  editingTextElement: appState.editingTextElement,
  isCropping: appState.isCropping,
  croppingElementId: appState.croppingElementId,
  searchMatches: appState.searchMatches,
  activeLockedId: appState.activeLockedId,
  hoveredElementIds: appState.hoveredElementIds,
  frameRendering: appState.frameRendering,
  shouldCacheIgnoreZoom: appState.shouldCacheIgnoreZoom,
  exportScale: appState.exportScale,
  currentItemArrowType: appState.currentItemArrowType,
});

const areEqual = (
  prevProps: InteractiveCanvasProps,
  nextProps: InteractiveCanvasProps,
) => {
  // This could be further optimised if needed, as we don't have to render interactive canvas on each scene mutation
  if (
    prevProps.directSyncNonce !== nextProps.directSyncNonce ||
    prevProps.selectionNonce !== nextProps.selectionNonce ||
    prevProps.canvasNonce !== nextProps.canvasNonce ||
    prevProps.scale !== nextProps.scale ||
    // we need to memoize on elementsMap because they may have renewed
    // even if canvasNonce didn't change (e.g. we filter elements out based
    // on appState)
    prevProps.elementsMap !== nextProps.elementsMap ||
    prevProps.visibleElements !== nextProps.visibleElements ||
    prevProps.selectedElements !== nextProps.selectedElements ||
    prevProps.renderScrollbars !== nextProps.renderScrollbars ||
    prevProps.interactionEnabled !== nextProps.interactionEnabled ||
    prevProps.navigationEnabled !== nextProps.navigationEnabled
  ) {
    return false;
  }

  // Comparing the interactive appState for changes in case of some edge cases
  return isShallowEqual(
    // asserting AppState because we're being passed the whole AppState
    // but resolve to only the InteractiveCanvas-relevant props
    getRelevantAppStateProps(prevProps.appState as AppState),
    getRelevantAppStateProps(nextProps.appState as AppState),
  );
};

export default React.memo(InteractiveCanvas, areEqual);
