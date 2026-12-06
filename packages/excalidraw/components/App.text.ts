import { flushSync } from "react-dom";

import {
  DEFAULT_VERTICAL_ALIGN,
  TEXT_MAX_WRAP_WIDTH,
  TEXT_MAX_WRAP_WIDTH_ZOOMED_OUT,
  TEXT_TO_CENTER_SNAP_THRESHOLD,
  TEXT_VIEWPORT_PADDING,
  VERTICAL_ALIGN,
  getFontString,
  getGridPoint,
  getLineHeight,
  KEYS,
  sceneCoordsToViewportCoords,
  viewportCoordsToSceneCoords,
  type Bounds,
  type StylesPanelMode,
} from "@excalidraw/common";
import {
  pointFrom,
  pointRotateRads,
  type GlobalPoint,
  type LocalPoint,
  type Radians,
} from "@excalidraw/math";

import {
  CaptureUpdateAction,
  DEFAULT_BOUND_TEXT_LABEL_POSITION,
  canResizeFromSides,
  deepCopyElement,
  fixBindingsAfterDeletion,
  getActiveTextElement,
  getApproxMinLineHeight,
  getApproxMinLineWidth,
  getBoundTextElement,
  getContainerCenter,
  getContainerElement,
  getCursorForResizingElement,
  getElementAbsoluteCoords,
  getElementBounds,
  getLineHeightInPx,
  getResizeOffsetXY,
  getStickyNoteLayout,
  handleBindTextResize,
  hitElementItself,
  isArrowElement,
  isBindableElement,
  isElbowArrow,
  isFrameLikeElement,
  isFreeDrawElement,
  isLinearElement,
  isNonDeletedElement,
  isOpaqueForBinding,
  isStickyNoteBoundText,
  isStickyNoteElement,
  isTextBindableContainer,
  isTextElement,
  isValidTextContainer,
  makeNextSelectedElementIds,
  newElementWith,
  newTextElement,
  refreshTextDimensions,
  resetOriginalContainerCache,
  transformElements,
  updateBoundElements,
} from "@excalidraw/element";

import type { ArrowEndpoint } from "@excalidraw/element";
import type {
  ExcalidrawElbowArrowElement,
  ExcalidrawElement,
  ExcalidrawLinearElement,
  ExcalidrawTextContainer,
  ExcalidrawTextElement,
  FixedSegment,
  NonDeleted,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";

import {
  isElementEffectivelyLocked,
  isElementOrBoundTextLocked,
} from "../actions/actionDeleteSelected";
import { actionTextAutoResize } from "../actions/actionTextAutoResize";
import { withBatchedUpdates } from "../reactUtils";
import { SnapCache, snapResizingElements } from "../snapping";
import {
  getTextBoxPadding,
  isPointHittingTextAutoResizeHandle,
} from "../textAutoResizeHandle";
import { scrollBoundsIntoView } from "../viewport";
import { textWysiwyg } from "../wysiwyg/textWysiwyg";

import type App from "./App";
import type { AppState, Offsets, ViewportUIName } from "../types";

/** the scene point in the (rotated) text's own axes */
const unrotatePoint = (
  point: Readonly<{ x: number; y: number }>,
  text: ExcalidrawTextElement,
) =>
  pointRotateRads(
    pointFrom<GlobalPoint>(point.x, point.y),
    pointFrom<GlobalPoint>(text.x + text.width / 2, text.y + text.height / 2),
    -text.angle as Radians,
  );

type AppTextDependencies = {
  getContainer: () => HTMLDivElement | null;
  getStylesPanelMode: () => StylesPanelMode;
};

type PreEditContainerSnapshot = {
  id: ExcalidrawElement["id"];
  x: number;
  y: number;
  width: number;
  height: number;
  angle: Radians;
};

type PreEditArrowSnapshot = {
  id: ExcalidrawElement["id"];
  x: number;
  y: number;
  width: number;
  height: number;
  angle: Radians;
  points: LocalPoint[];
  elbow?: {
    fixedSegments: FixedSegment[] | null;
    startIsSpecial: ExcalidrawElbowArrowElement["startIsSpecial"];
    endIsSpecial: ExcalidrawElbowArrowElement["endIsSpecial"];
  };
};

type PendingNewTextPreEdit = {
  textId: ExcalidrawTextElement["id"];
  containerSnapshot?: PreEditContainerSnapshot | null;
  arrowSnapshot?: PreEditArrowSnapshot | null;
};

const hasContainerGeometryChanged = (
  a: Pick<ExcalidrawElement, "x" | "y" | "width" | "height" | "angle">,
  b: Pick<ExcalidrawElement, "x" | "y" | "width" | "height" | "angle">,
): boolean =>
  a.x !== b.x ||
  a.y !== b.y ||
  a.width !== b.width ||
  a.height !== b.height ||
  a.angle !== b.angle;

const areFixedSegmentsEqual = (
  a: readonly FixedSegment[] | null | undefined,
  b: readonly FixedSegment[] | null | undefined,
): boolean => {
  if (a === b) {
    return true;
  }
  if (!a || !b) {
    return (a?.length ?? 0) === 0 && (b?.length ?? 0) === 0;
  }
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i++) {
    const segA = a[i];
    const segB = b[i];
    if (
      segA.index !== segB.index ||
      segA.start[0] !== segB.start[0] ||
      segA.start[1] !== segB.start[1] ||
      segA.end[0] !== segB.end[0] ||
      segA.end[1] !== segB.end[1]
    ) {
      return false;
    }
  }
  return true;
};

const getArrowElbowState = (
  arrow: ExcalidrawLinearElement | PreEditArrowSnapshot,
):
  | {
      fixedSegments: readonly FixedSegment[] | null;
      startIsSpecial: ExcalidrawElbowArrowElement["startIsSpecial"];
      endIsSpecial: ExcalidrawElbowArrowElement["endIsSpecial"];
    }
  | undefined => {
  if ("type" in arrow) {
    return isElbowArrow(arrow)
      ? {
          fixedSegments: arrow.fixedSegments ?? null,
          startIsSpecial: arrow.startIsSpecial,
          endIsSpecial: arrow.endIsSpecial,
        }
      : undefined;
  }
  return arrow.elbow;
};

const hasArrowGeometryChanged = (
  a: ExcalidrawLinearElement,
  b: ExcalidrawLinearElement | PreEditArrowSnapshot,
): boolean => {
  if (
    a.x !== b.x ||
    a.y !== b.y ||
    a.width !== b.width ||
    a.height !== b.height ||
    a.angle !== b.angle ||
    a.points.length !== b.points.length ||
    a.points.some(
      (pt, idx) => pt[0] !== b.points[idx][0] || pt[1] !== b.points[idx][1],
    )
  ) {
    return true;
  }
  const elbowA = getArrowElbowState(a);
  const elbowB = getArrowElbowState(b);
  if (!elbowA && !elbowB) {
    return false;
  }
  if (!elbowA || !elbowB) {
    return true;
  }
  return (
    elbowA.startIsSpecial !== elbowB.startIsSpecial ||
    elbowA.endIsSpecial !== elbowB.endIsSpecial ||
    !areFixedSegmentsEqual(elbowA.fixedSegments, elbowB.fixedSegments)
  );
};

/**
 * Texts, but for the text tool's pointer interaction (`AppTextTool`):
 *
 * - the editing session: what text to edit, or create, and where
 *   (`startTextEditing`), and the editor's lifecycle (`handleTextWysiwyg`)
 * - the part of the canvas a typed or pasted text is kept within
 *   (`getTextViewportOffsets`, `getMaxTextWidth`)
 * - the queries that find the text or container to edit at a position
 * - the handle that turns a fixed-width text back into a growing one
 *
 * Every way into editing ends up here: Enter, double-click, pointerup on a
 * selected text or container, the text tool, a drag-created text or sticky
 * note, and a sticky note dropped from the toolbar.
 */
export class AppText {
  constructor(private app: App, private dependencies: AppTextDependencies) {}

  public textWysiwygSubmitHandler: ReturnType<typeof textWysiwyg> | null = null;
  private pendingNewTextPreEdit: PendingNewTextPreEdit | null = null;

  /**
   * Tears down an open text editor with the app: its listeners on the window
   * would otherwise outlive it.
   */
  public destroy = () => {
    this.textWysiwygSubmitHandler?.();
    this.textWysiwygSubmitHandler = null;
    this.pendingNewTextPreEdit = null;
  };

  /**
   * Synchronizes active-editor caches before `scene.replaceAllElements` fires
   * `textWysiwyg`'s `onUpdate` listener:
   * - Clears stale `originalContainerCache` if an external `updateScene`
   *   changed/deleted an actively edited container's width or height, so
   *   `textWysiwyg` cannot autoshrink it back to its pre-update cached height.
   * - Invalidates `pendingNewTextPreEdit` snapshots only when `incomingElements`
   *   actually changes/deletes the target relative to its current live state in
   *   `this.app.scene`, preserving restoration across unrelated `updateScene`s.
   */
  public prepareExternalSceneUpdate = (
    incomingElements: readonly ExcalidrawElement[],
  ) => {
    const cacheContainerId =
      this.app.state.editingTextElement?.containerId ??
      this.pendingNewTextPreEdit?.containerSnapshot?.id ??
      null;
    const preEditContainerId =
      this.pendingNewTextPreEdit?.containerSnapshot?.id ?? null;
    const preEditArrowId =
      this.pendingNewTextPreEdit?.arrowSnapshot?.id ?? null;

    if (!cacheContainerId && !preEditContainerId && !preEditArrowId) {
      return;
    }

    let nextCacheContainer: ExcalidrawElement | undefined;
    let nextPreEditContainer: ExcalidrawElement | undefined;
    let nextPreEditArrow: ExcalidrawElement | undefined;

    for (let i = incomingElements.length - 1; i >= 0; i--) {
      const el = incomingElements[i];
      if (
        cacheContainerId &&
        nextCacheContainer === undefined &&
        el.id === cacheContainerId
      ) {
        nextCacheContainer = el;
      }
      if (
        preEditContainerId &&
        nextPreEditContainer === undefined &&
        el.id === preEditContainerId
      ) {
        nextPreEditContainer = el;
      }
      if (
        preEditArrowId &&
        nextPreEditArrow === undefined &&
        el.id === preEditArrowId
      ) {
        nextPreEditArrow = el;
      }
      if (
        (!cacheContainerId || nextCacheContainer !== undefined) &&
        (!preEditContainerId || nextPreEditContainer !== undefined) &&
        (!preEditArrowId || nextPreEditArrow !== undefined)
      ) {
        break;
      }
    }

    if (cacheContainerId) {
      const prevContainer =
        this.app.scene.getNonDeletedElement(cacheContainerId);
      if (
        !nextCacheContainer ||
        nextCacheContainer.isDeleted ||
        !prevContainer ||
        nextCacheContainer.height !== prevContainer.height ||
        nextCacheContainer.width !== prevContainer.width
      ) {
        resetOriginalContainerCache(cacheContainerId);
      }
    }

    if (!this.pendingNewTextPreEdit) {
      return;
    }

    if (preEditContainerId) {
      const prevContainer =
        this.app.scene.getNonDeletedElement(preEditContainerId);
      if (
        !nextPreEditContainer ||
        nextPreEditContainer.isDeleted ||
        !prevContainer ||
        hasContainerGeometryChanged(nextPreEditContainer, prevContainer)
      ) {
        this.pendingNewTextPreEdit.containerSnapshot = null;
      }
    }

    if (preEditArrowId) {
      const prevArrow = this.app.scene.getNonDeletedElement(preEditArrowId);
      if (
        !nextPreEditArrow ||
        nextPreEditArrow.isDeleted ||
        !isLinearElement(nextPreEditArrow) ||
        !prevArrow ||
        !isLinearElement(prevArrow) ||
        hasArrowGeometryChanged(nextPreEditArrow, prevArrow)
      ) {
        this.pendingNewTextPreEdit.arrowSnapshot = null;
      }
    }

    if (
      !this.pendingNewTextPreEdit.containerSnapshot &&
      !this.pendingNewTextPreEdit.arrowSnapshot
    ) {
      this.pendingNewTextPreEdit = null;
    }
  };
  private getTextCreationGridPoint = (x: number, y: number) => {
    const effectiveGridSize = this.app.getEffectiveGridSize();

    if (effectiveGridSize === null) {
      return null;
    }

    const getTextCreationGridCoordinate = (coordinate: number) => {
      const topLeftGridPoint =
        Math.floor(coordinate / effectiveGridSize) * effectiveGridSize;

      return topLeftGridPoint;
    };

    return {
      x: getTextCreationGridCoordinate(x),
      y: getTextCreationGridCoordinate(y),
    };
  };

  /**
   * The side panels, besides the sidebar, that a typed or pasted text is
   * kept clear of: the stats panel, and the full styles panel (desktop),
   * which shows next to a text while it's edited, and once it's pasted and
   * selected.
   */
  public getTextSidePanels = (): ViewportUIName[] =>
    this.dependencies.getStylesPanelMode() === "full" &&
    this.app.isDefaultUIEnabled() &&
    !this.app.state.zenModeEnabled
      ? ["stats", "stylesPanel"]
      : ["stats"];

  /**
   * The part of the canvas a typed or pasted text is kept within, as offsets
   * from its edges (screen px): all of it but the sidebar and the side
   * panels (see getTextSidePanels), less some room at each side. The stats
   * panel covers the top of a side only, and counts only for a text beside
   * it: one (given by its scene bounds) with rows within that room of it.
   */
  public getTextViewportOffsets = (textBounds?: Bounds): Required<Offsets> => {
    const padding = TEXT_VIEWPORT_PADDING;
    const stats = textBounds && this.app.viewport.getSideUIRect("stats");
    const { scrollY, zoom } = this.app.state;
    const isBesideStats =
      !!stats &&
      !!textBounds &&
      (textBounds[1] + scrollY) * zoom.value < stats.bottom + padding &&
      (textBounds[3] + scrollY) * zoom.value > stats.top - padding;
    const { left, right } = this.app.viewport.getSideInsets(
      [
        "sidebar",
        ...this.getTextSidePanels().filter(
          (name) => name !== "stats" || isBesideStats,
        ),
      ],
      // the styles panel isn't shown yet when pasting with nothing selected
      { reserve: { stylesPanel: true } },
    );
    return {
      top: padding,
      right: right + padding,
      bottom: padding,
      left: left + padding,
    };
  };

  /**
   * The widest a text may grow to as it's typed or pasted, in scene units:
   * TEXT_MAX_WRAP_WIDTH — when zoomed out, that much on screen, up to
   * TEXT_MAX_WRAP_WIDTH_ZOOMED_OUT — or less, so that a text never outgrows
   * the part of the canvas it's kept within.
   */
  public getMaxTextWidth = (offsets: Required<Offsets>) => {
    const { left, right } = offsets;
    const zoom = this.app.state.zoom.value;
    const viewWidth = this.app.state.width - left - right;
    return Math.min(
      viewWidth > 0 ? viewWidth / zoom : Infinity,
      zoom < 1
        ? Math.min(TEXT_MAX_WRAP_WIDTH / zoom, TEXT_MAX_WRAP_WIDTH_ZOOMED_OUT)
        : TEXT_MAX_WRAP_WIDTH,
    );
  };

  public handleTextWysiwyg(
    element: NonDeleted<ExcalidrawTextElement>,
    {
      isExistingElement = false,
      initialCaretSceneCoords = null,
      initialSelection = null,
    }: {
      isExistingElement?: boolean;
      /**
       * supply null if no caret positioning is desired, and instead
       * text should be auto-selected
       */
      initialCaretSceneCoords?: { x: number; y: number } | null;
      /** range of the text to select (takes precedence over the caret) */
      initialSelection?: { start: number; end: number } | null;
    },
  ) {
    const elementsMap = this.app.scene.getElementsMapIncludingDeleted();

    const updateElement = (nextOriginalText: string, isDeleted: boolean) => {
      const latestTextElement =
        this.app.scene.getElement<ExcalidrawTextElement>(element.id);

      if (
        !latestTextElement ||
        !isTextElement(latestTextElement) ||
        // deleted from under the edit: the submit doesn't bring it back
        latestTextElement.isDeleted
      ) {
        return;
      }

      const container = getContainerElement(latestTextElement, elementsMap);
      const stickyContainer =
        container && isStickyNoteElement(container) ? container : null;
      // sticky notes: the fit owns both the label and the note geometry
      const stickyLayout = stickyContainer
        ? getStickyNoteLayout(stickyContainer, latestTextElement, {
            originalText: nextOriginalText,
            renderEnvironment: this.app.renderEnvironment,
          })
        : null;
      // a free text stops growing at the view's width (between the side
      // panels beside its rows), or TEXT_MAX_WRAP_WIDTH, and wraps from there
      const textViewportOffsets = this.getTextViewportOffsets(
        getElementBounds(latestTextElement, elementsMap),
      );
      const maxWidth = this.getMaxTextWidth(textViewportOffsets);

      const currentElements = this.app.scene.getElementsIncludingDeleted();
      const nextElements = currentElements.slice();
      const textIdx = this.app.scene.getElementIndex(latestTextElement.id);
      if (textIdx !== -1) {
        const _element = nextElements[textIdx];
        if (isTextElement(_element)) {
          nextElements[textIdx] = newElementWith(_element, {
            originalText: nextOriginalText,
            isDeleted: isDeleted ?? _element.isDeleted,
            ...(stickyLayout?.text ??
              // returns (wrapped) text and new dimensions
              refreshTextDimensions(
                _element,
                getContainerElement(_element, elementsMap),
                elementsMap,
                nextOriginalText,
                maxWidth,
                this.app.renderEnvironment,
              )),
          });
        }
      }
      if (stickyLayout && stickyContainer) {
        const stickyIdx = this.app.scene.getElementIndex(stickyContainer.id);
        if (stickyIdx !== -1) {
          const _element = nextElements[stickyIdx];
          if (isStickyNoteElement(_element)) {
            nextElements[stickyIdx] = newElementWith(
              _element,
              stickyLayout.container,
            );
          }
        }
      }
      this.app.scene.replaceAllElements(nextElements);

      const updatedTextElement = this.app.scene.getNonDeletedElement(
        latestTextElement.id,
      );
      if (
        latestTextElement.autoResize &&
        updatedTextElement &&
        isTextElement(updatedTextElement) &&
        !updatedTextElement.autoResize
      ) {
        // it just started wrapping: bring all of it into view, between the
        // side panels (with the same room at the edges as the width left)
        // — vertically only if it fits; the caret follows the rest
        const scroll = scrollBoundsIntoView({
          bounds: getElementBounds(
            updatedTextElement,
            this.app.scene.getNonDeletedElementsMap(),
          ),
          appState: this.app.state,
          offsets: textViewportOffsets,
          tooLarge: "leave",
        });
        if (scroll) {
          this.app.viewport.translate(scroll);
        }
      }

      if (stickyContainer) {
        // the note may have grown or shrunk — arrows bound to it must follow
        const latestContainer = this.app.scene.getNonDeletedElement(
          stickyContainer.id,
        );
        if (latestContainer) {
          updateBoundElements(latestContainer, this.app.scene, {
            renderEnvironment: this.app.renderEnvironment,
          });
        }
      }
    };

    this.textWysiwygSubmitHandler = textWysiwyg({
      canvas: this.app.canvas,
      getViewportCoords: (x, y) => {
        const { x: viewportX, y: viewportY } = sceneCoordsToViewportCoords(
          {
            sceneX: x,
            sceneY: y,
          },
          this.app.state,
        );
        return [
          viewportX - this.app.state.offsetLeft,
          viewportY - this.app.state.offsetTop,
        ];
      },
      onChange: withBatchedUpdates((nextOriginalText) => {
        updateElement(nextOriginalText, false);
        if (isNonDeletedElement(element)) {
          updateBoundElements(element, this.app.scene, {
            renderEnvironment: this.app.renderEnvironment,
          });
        }
      }),
      onSubmit: withBatchedUpdates(({ viaKeyboard, nextOriginalText }) => {
        this.textWysiwygSubmitHandler = null;

        const isDeleted = !nextOriginalText.trim();
        const prevFreeText = !element.containerId
          ? this.app.scene.getNonDeletedElement(element.id)
          : null;
        const prevFreeTextBounds =
          prevFreeText && isBindableElement(prevFreeText)
            ? {
                x: prevFreeText.x,
                y: prevFreeText.y,
                width: prevFreeText.width,
                height: prevFreeText.height,
              }
            : null;

        updateElement(nextOriginalText, isDeleted);

        if (!isDeleted && prevFreeTextBounds) {
          const latestText = this.app.scene.getNonDeletedElement(element.id);
          if (
            latestText &&
            isBindableElement(latestText) &&
            (latestText.x !== prevFreeTextBounds.x ||
              latestText.y !== prevFreeTextBounds.y ||
              latestText.width !== prevFreeTextBounds.width ||
              latestText.height !== prevFreeTextBounds.height)
          ) {
            updateBoundElements(latestText, this.app.scene, {
              renderEnvironment: this.app.renderEnvironment,
            });
          }
        }

        // keyboard-submit keeps focus on the edited object. For bound text, keep
        // the container selected even if the text becomes empty and is deleted.
        // The autoshape tool stays active through the editing session and never
        // selects anything — don't fight the finalize action's selection reset.
        const elementIdToSelect =
          viaKeyboard &&
          !this.app.isToolLocked() &&
          this.app.state.activeTool.type !== "autoshape"
            ? element.containerId || (!isDeleted ? element.id : null)
            : null;

        if (elementIdToSelect) {
          // needed to ensure state is updated before "finalize" action
          // that's invoked on keyboard-submit as well
          // TODO either move this into finalize as well, or handle all state
          // updates in one place, skipping finalize action
          flushSync(() => {
            this.app.setState((prevState) => ({
              selectedElementIds: makeNextSelectedElementIds(
                {
                  ...prevState.selectedElementIds,
                  [elementIdToSelect]: true,
                },
                prevState,
              ),
            }));
          });
        }

        const preEdit =
          this.pendingNewTextPreEdit?.textId === element.id
            ? this.pendingNewTextPreEdit
            : null;
        if (preEdit) {
          this.pendingNewTextPreEdit = null;
        }

        if (isDeleted) {
          fixBindingsAfterDeletion(this.app.scene.getNonDeletedElements(), [
            element,
          ]);
        }

        const snapshotElement = this.app.store.snapshot.elements.get(
          element.id,
        );
        const hasCommittedSnapshot =
          !!snapshotElement && !snapshotElement.isDeleted;
        const isStickyNoteEmptyPlaceholder =
          hasCommittedSnapshot &&
          isTextElement(snapshotElement) &&
          snapshotElement.originalText.trim().length === 0 &&
          isStickyNoteBoundText(
            snapshotElement,
            this.app.scene.getNonDeletedElementsMap(),
          );
        const wasCommitted =
          isExistingElement ||
          (hasCommittedSnapshot && !isStickyNoteEmptyPlaceholder);

        if (!isDeleted || wasCommitted) {
          this.app.store.scheduleCapture();
        } else if (!hasCommittedSnapshot) {
          // Brand-new text was canceled empty without ever being committed:
          // restore any temporary container/arrow geometry mutations made
          // while opening or typing whitespace/transient text (unless the
          // target was externally updated in `store.snapshot` or `updateScene`),
          // then sync `store.snapshot` with NEVER so subsequent appState-only
          // actions never wipe `redoStack`.
          if (preEdit?.containerSnapshot) {
            const snap = preEdit.containerSnapshot;
            const snapshotTarget = this.app.store.snapshot.elements.get(
              snap.id,
            );
            const isSnapshotTargetStale =
              !!snapshotTarget &&
              (snapshotTarget.isDeleted ||
                hasContainerGeometryChanged(snapshotTarget, snap));
            const liveContainer = isSnapshotTargetStale
              ? null
              : this.app.scene.getNonDeletedElement(snap.id);
            if (
              liveContainer &&
              hasContainerGeometryChanged(liveContainer, snap)
            ) {
              this.app.scene.mutateElement(liveContainer, {
                x: snap.x,
                y: snap.y,
                width: snap.width,
                height: snap.height,
                angle: snap.angle,
              });
              updateBoundElements(liveContainer, this.app.scene, {
                renderEnvironment: this.app.renderEnvironment,
              });
            }
          }

          if (preEdit?.arrowSnapshot) {
            const snap = preEdit.arrowSnapshot;
            const snapshotTarget = this.app.store.snapshot.elements.get(
              snap.id,
            );
            const isSnapshotTargetStale =
              !!snapshotTarget &&
              (snapshotTarget.isDeleted ||
                !isLinearElement(snapshotTarget) ||
                hasArrowGeometryChanged(snapshotTarget, snap));
            const liveArrow = isSnapshotTargetStale
              ? null
              : this.app.scene.getNonDeletedElement(snap.id);
            if (
              liveArrow &&
              isLinearElement(liveArrow) &&
              hasArrowGeometryChanged(liveArrow, snap)
            ) {
              this.app.scene.mutateElement(liveArrow, {
                x: snap.x,
                y: snap.y,
                width: snap.width,
                height: snap.height,
                angle: snap.angle,
                points: snap.points.map((p) =>
                  pointFrom<LocalPoint>(p[0], p[1]),
                ),
                ...(isElbowArrow(liveArrow) && snap.elbow
                  ? {
                      fixedSegments: snap.elbow.fixedSegments
                        ? snap.elbow.fixedSegments.map((seg) => ({
                            ...seg,
                            start: pointFrom<LocalPoint>(
                              seg.start[0],
                              seg.start[1],
                            ),
                            end: pointFrom<LocalPoint>(seg.end[0], seg.end[1]),
                          }))
                        : null,
                      startIsSpecial: snap.elbow.startIsSpecial,
                      endIsSpecial: snap.elbow.endIsSpecial,
                    }
                  : {}),
              });
              if (liveArrow.boundElements?.some((b) => b.type === "text")) {
                handleBindTextResize(
                  liveArrow,
                  this.app.scene,
                  false,
                  false,
                  false,
                  false,
                  this.app.renderEnvironment,
                );
              }
            }
          }

          this.app.store.scheduleAction(CaptureUpdateAction.NEVER);
        } else if (isStickyNoteEmptyPlaceholder) {
          // Sticky-note's empty placeholder text was committed with the note
          // creation snapshot, then deleted on Escape/blur without adding a
          // separate undo step. Advance `store.snapshot` with NEVER so later
          // captures or Undo/Redo never resurrect the deleted empty label.
          this.app.store.scheduleAction(CaptureUpdateAction.NEVER);
        }

        flushSync(() => {
          this.app.setState({
            newElement: null,
            editingTextElement: null,
          });
        });

        // tools that survive the submit (locked, or autoshape's
        // double-click-to-type flow) need their cursor back
        if (
          this.app.isToolLocked() ||
          this.app.state.activeTool.type === "autoshape"
        ) {
          this.app.cursor.applyForTool();
        }

        this.app.focusContainer();
      }),
      element,
      excalidrawContainer: this.dependencies.getContainer(),
      app: this.app,
      initialCaretSceneCoords,
      initialSelection,
      // when text is selected, it's hard (at least on iOS) to re-position the
      // caret (i.e. deselect). There's not much use for always selecting
      // the text on edit anyway (and users can select-all from contextmenu
      // if needed)
      autoSelect: !this.app.editorInterface.isTouchScreen,
    });
    // deselect all other elements when inserting text
    this.app.selection.clear();
    // the canvas keeps the cursor of what was hovered (the selected text's
    // move cursor, a resize handle's…) until the pointer next moves over it:
    // it would flash once the pointer leaves the editor
    this.app.cursor.reset();
    // (the linear element editor stays up, to come back to on submit — but
    // without the hover affordances, which are for the selection)
    if (this.app.state.selectedLinearElement) {
      this.app.setState({
        selectedLinearElement: {
          ...this.app.state.selectedLinearElement,
          hoverPointIndex: -1,
          segmentMidPointHoveredCoords: null,
          hoveredFocusPointBinding: null,
        },
      });
    }

    // do an initial update to re-initialize element position since we were
    // modifying element's x/y for sake of editor (case: syncing to remote)
    updateElement(element.originalText, false);
  }

  private getSelectedTextElement(
    container?: ExcalidrawTextContainer | null,
  ): NonDeleted<ExcalidrawTextElement> | null {
    const selectedElements = this.app.scene.getSelectedElements(this.app.state);

    if (selectedElements.length !== 1) {
      return null;
    }

    const selectedElement = selectedElements[0]!;
    const elementsMap = this.app.scene.getNonDeletedElementsMap();

    if (isTextElement(selectedElement)) {
      return isElementEffectivelyLocked(selectedElement, elementsMap)
        ? null
        : selectedElement;
    }

    if (!container) {
      return null;
    }

    const boundText = getBoundTextElement(
      selectedElement,
      elementsMap,
    ) as NonDeleted<ExcalidrawTextElement> | null;
    return boundText && !isElementEffectivelyLocked(boundText, elementsMap)
      ? boundText
      : null;
  }

  public getSelectedTextEditingContainerAtPosition(
    hitElement: NonDeletedExcalidrawElement | null,
    sceneCoords: { x: number; y: number },
  ): ExcalidrawTextContainer | null | undefined {
    const selectedElements = this.app.scene.getSelectedElements(this.app.state);

    if (
      selectedElements.length !== 1 ||
      !hitElement ||
      hitElement.id !== selectedElements[0]!.id
    ) {
      return null;
    }

    const selectedElement = selectedElements[0]!;

    if (isTextElement(selectedElement)) {
      return null;
    }

    if (!isValidTextContainer(selectedElement)) {
      return undefined;
    }

    const textElement = this.getSelectedTextElement(selectedElement);
    const hitTextElement = this.getTextElementAtPosition(
      sceneCoords.x,
      sceneCoords.y,
    );

    if (!textElement || hitTextElement?.id !== textElement.id) {
      return undefined;
    }

    return selectedElement;
  }

  getTextElementAtPosition(
    x: number,
    y: number,
  ): NonDeleted<ExcalidrawTextElement> | null {
    const element = this.app.getElementAtPosition(x, y, {
      includeBoundTextElement: true,
    });
    const elementsMap = this.app.scene.getNonDeletedElementsMap();
    if (
      element &&
      isTextElement(element) &&
      !element.isDeleted &&
      !isElementEffectivelyLocked(element, elementsMap)
    ) {
      return element;
    }
    return null;
  }

  public isHittingTextAutoResizeHandle = (
    selectedElements: NonDeleted<ExcalidrawElement>[],
    point: Readonly<{ x: number; y: number }>,
  ): boolean => {
    const activeTextElement = getActiveTextElement(
      selectedElements,
      this.app.state,
      this.app.scene.getNonDeletedElementsMap(),
    );

    if (
      activeTextElement &&
      !activeTextElement.isDeleted &&
      !activeTextElement.autoResize &&
      isPointHittingTextAutoResizeHandle(
        point,
        activeTextElement,
        this.app.state.zoom.value,
        this.app.editorInterface.formFactor,
      )
    ) {
      return true;
    }

    return false;
  };

  public handleTextAutoResizeHandlePointerDown = (
    selectedElements: NonDeleted<ExcalidrawElement>[],
    point: Readonly<{ x: number; y: number }>,
  ) => {
    const activeTextElement = getActiveTextElement(
      selectedElements,
      this.app.state,
      this.app.scene.getNonDeletedElementsMap(),
    );
    if (
      !activeTextElement ||
      !this.isHittingTextAutoResizeHandle(selectedElements, point)
    ) {
      return false;
    }

    this.app.actionManager.executeAction(
      actionTextAutoResize,
      "ui",
      // we need to pass down the element since it may already be deselected
      // due to the pointerdown
      activeTextElement,
    );
    this.app.cursor.reset();
    return true;
  };

  /**
   * The side handle, at a scene point, of the free text being edited: dragging
   * it sets the width the text wraps at, as it does for a selected text.
   *
   * A side's handle is the strip from the text's edge — where the editor
   * ends, leaving no gap between the two — to as far past the box drawn
   * around a wrapped text as the box is from the text.
   *
   * (The edited text isn't necessarily selected, and has no transform handles
   * of the selection's: see `AppSelectionTool.getTransformHandleAt()`.)
   */
  public getEditedTextResizeHandleAt = (
    point: Readonly<{ x: number; y: number }>,
  ): {
    element: NonDeleted<ExcalidrawTextElement>;
    transformHandleType: "e" | "w";
  } | null => {
    const element = this.getEditedTextResizableFromSides();
    if (!element) {
      return null;
    }

    const padding = getTextBoxPadding(this.app.state.zoom.value);
    const [x, y] = unrotatePoint(point, element);

    if (y < element.y - padding || y > element.y + element.height + padding) {
      return null;
    }

    const right = element.x + element.width;
    const transformHandleType =
      x >= right && x <= right + padding * 2
        ? "e"
        : x <= element.x && x >= element.x - padding * 2
        ? "w"
        : null;

    return transformHandleType ? { element, transformHandleType } : null;
  };

  /**
   * Gives the canvas, while the pointer is over the editor (at the scene
   * point), the cursor of what the pointer would leave the editor onto: the
   * side handle (see `getEditedTextResizeHandleAt()`) if a side is its
   * nearest edge, the canvas itself otherwise.
   *
   * The browser shows the canvas' cursor as it is when the pointer gets
   * there, and what the canvas then sets only a frame later — a flash of
   * another cursor between the editor's and the handle's.
   */
  public primeCursorAroundEditedText = (
    point: Readonly<{ x: number; y: number }>,
  ) => {
    const element = this.getEditedTextResizableFromSides();
    if (!element) {
      return;
    }
    const [x, y] = unrotatePoint(point, element);
    const toLeft = x - element.x;
    const toRight = element.x + element.width - x;
    const toSide = Math.min(toLeft, toRight);
    const toTopOrBottom = Math.min(
      y - element.y,
      element.y + element.height - y,
    );

    if (toSide < toTopOrBottom) {
      this.app.cursor.set(
        getCursorForResizingElement({
          element,
          transformHandleType: toLeft < toRight ? "w" : "e",
        }),
      );
    } else {
      this.app.cursor.reset();
    }
  };

  /** the free text being edited, where texts are resized from their sides */
  private getEditedTextResizableFromSides() {
    const { editingTextElement } = this.app.state;
    const element =
      editingTextElement &&
      this.app.scene.getNonDeletedElement(editingTextElement.id);

    return element &&
      isTextElement(element) &&
      !element.containerId &&
      canResizeFromSides(this.app.editorInterface)
      ? element
      : null;
  }

  /**
   * Resizes the text being edited for as long as the pointer, pressed on one
   * of its side handles, is dragged — without leaving the editor.
   *
   * @param onClick called on release if the pointer wasn't dragged
   * @returns `false` if the press isn't on a side handle of the edited text
   */
  public resizeEditedTextOnPointerDown = (
    event: PointerEvent,
    onClick: () => void,
  ): boolean => {
    const origin = viewportCoordsToSceneCoords(event, this.app.state);
    const handle = this.getEditedTextResizeHandleAt(origin);
    if (!handle) {
      return false;
    }

    const { element, transformHandleType } = handle;
    const { ownerWindow } = this.app;
    const originalElement = deepCopyElement(element);
    const originalElements = new Map([[element.id, originalElement]]);
    const getGridSize = (pointerEvent: PointerEvent) =>
      pointerEvent[KEYS.CTRL_OR_CMD] ? null : this.app.getEffectiveGridSize();
    const [originInGridX, originInGridY] = getGridPoint(
      origin.x,
      origin.y,
      getGridSize(event),
    );
    const [offsetX, offsetY] = getResizeOffsetXY(
      transformHandleType,
      [element],
      this.app.scene.getNonDeletedElementsMap(),
      origin.x,
      origin.y,
    );
    let dragged = false;

    // the canvas stays the pointer's target, and so does its resize cursor,
    // while the pointer is over the editor
    const canvas = event.target as HTMLCanvasElement;
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {}

    const stop = () => {
      ownerWindow.removeEventListener("pointermove", onPointerMove, true);
      ownerWindow.removeEventListener("pointerup", onPointerUp, true);
      ownerWindow.removeEventListener("pointercancel", onPointerUp, true);
      SnapCache.setReferenceSnapPoints(null);
      if (this.app.state.snapLines.length) {
        this.app.setState({ snapLines: [] });
      }
    };

    const onPointerMove = (moveEvent: PointerEvent) => {
      // the editor may have been closed from the keyboard meanwhile
      if (this.app.state.editingTextElement?.id !== element.id) {
        stop();
        return;
      }
      // the canvas' own handling is for hovering and for its selection
      moveEvent.stopPropagation();

      if (
        !dragged &&
        moveEvent.clientX === event.clientX &&
        moveEvent.clientY === event.clientY
      ) {
        return;
      }
      dragged = true;

      const pointer = viewportCoordsToSceneCoords(moveEvent, this.app.state);
      const gridSize = getGridSize(moveEvent);
      const [gridX, gridY] = getGridPoint(pointer.x, pointer.y, gridSize);
      let [x, y] = getGridPoint(
        pointer.x - offsetX,
        pointer.y - offsetY,
        gridSize,
      );

      // snap the dragged side to the other elements, as when resizing on the
      // canvas
      this.app.maybeCacheReferenceSnapPoints(moveEvent, [element]);
      const { snapOffset, snapLines } = snapResizingElements(
        [element],
        [originalElement],
        this.app,
        moveEvent,
        { x: gridX - originInGridX, y: gridY - originInGridY },
        transformHandleType,
      );
      x += snapOffset.x;
      y += snapOffset.y;
      if (snapLines.length || this.app.state.snapLines.length) {
        this.app.setState({ snapLines });
      }

      transformElements(
        originalElements,
        transformHandleType,
        [element],
        this.app.scene,
        false,
        moveEvent.altKey,
        false,
        x,
        y,
        origin.x,
        origin.y,
        this.app.renderEnvironment,
      );
    };

    const onPointerUp = () => {
      stop();
      if (!dragged && this.app.state.editingTextElement?.id === element.id) {
        onClick();
      }
    };

    ownerWindow.addEventListener("pointermove", onPointerMove, true);
    ownerWindow.addEventListener("pointerup", onPointerUp, true);
    ownerWindow.addEventListener("pointercancel", onPointerUp, true);

    return true;
  };

  /**
   * The text container at a position — an arrow hit on its path, any other
   * container hit anywhere in its bounds (frames are skipped so a container
   * inside one can be hit, and a frame's children are only hit inside it,
   * where they are drawn). Purely positional: the selection plays no part.
   *
   * Only what hides the rest ends the search — a filled element or an image
   * (as for arrow binding), or an arrow — so containers below a transparent
   * one stay in reach whatever their z-order. Of the containers found, the
   * innermost one centered on the position wins, since that is where its
   * label would go (an arrow counting as innermost: it is pointed at, not just
   * enclosing); failing that, the top-most.
   */
  getTextBindableContainerAtPosition(x: number, y: number) {
    const elements = this.app.scene.getNonDeletedElements();
    const elementsMap = this.app.scene.getNonDeletedElementsMap();
    // top-most first, each with the area it is ranked by
    const hits: {
      container: NonDeleted<ExcalidrawTextContainer>;
      area: number;
    }[] = [];
    // We need to do hit testing from front (end of the array) to back (beginning of the array)
    for (let index = elements.length - 1; index >= 0; --index) {
      const element = elements[index];
      // to allow binding to containers within frames,
      // ignore frames in hit testing
      if (isFrameLikeElement(element)) {
        continue;
      }

      const isArrow = isArrowElement(element);
      let x1 = 0;
      let y1 = 0;
      let x2 = 0;
      let y2 = 0;
      if (isArrow) {
        // For unrotated 2-point straight arrows (no curve bulge), quickly
        // reject points far outside the padded endpoint AABB before calling
        // `isClippedByFrameAt` or `hitElementItself`. Note `x1..y2` are unused
        // for arrows (`area` is 0).
        const threshold = this.app.getElementHitThreshold(element);
        if (
          element.angle === 0 &&
          element.points.length === 2 &&
          Number.isFinite(threshold) &&
          threshold >= 0
        ) {
          const p0 = element.points[0];
          const p1 = element.points[1];
          const ax0 = element.x + p0[0];
          const ay0 = element.y + p0[1];
          const ax1 = element.x + p1[0];
          const ay1 = element.y + p1[1];
          if (
            Number.isFinite(ax0) &&
            Number.isFinite(ay0) &&
            Number.isFinite(ax1) &&
            Number.isFinite(ay1)
          ) {
            const minX = ax0 < ax1 ? ax0 : ax1;
            const maxX = ax0 > ax1 ? ax0 : ax1;
            const minY = ay0 < ay1 ? ay0 : ay1;
            const maxY = ay0 > ay1 ? ay0 : ay1;
            const pad =
              threshold +
              (Number.isFinite(element.strokeWidth) && element.strokeWidth > 0
                ? element.strokeWidth * 4
                : 0) +
              60;
            if (
              x < minX - pad ||
              x > maxX + pad ||
              y < minY - pad ||
              y > maxY + pad
            ) {
              continue;
            }
          }
        }
        if (
          this.app.isClippedByFrameAt(x, y, element) ||
          !hitElementItself({
            point: pointFrom(x, y),
            element,
            elementsMap,
            threshold,
          })
        ) {
          continue;
        }
      } else if (
        !isLinearElement(element) &&
        !isFreeDrawElement(element) &&
        !(isTextElement(element) && element.containerId !== null)
      ) {
        // Matches `getElementAbsoluteCoords` identically for non-linear,
        // non-freedraw, non-bound-text elements without tuple allocations.
        x1 = element.x;
        y1 = element.y;
        x2 = x1 + element.width;
        y2 = y1 + element.height;
        if (!(x1 < x && x < x2 && y1 < y && y < y2)) {
          continue;
        }
        if (this.app.isClippedByFrameAt(x, y, element)) {
          continue;
        }
      } else {
        if (this.app.isClippedByFrameAt(x, y, element)) {
          continue;
        }
        [x1, y1, x2, y2] = getElementAbsoluteCoords(element, elementsMap);
        if (!(x1 < x && x < x2 && y1 < y && y < y2)) {
          continue;
        }
      }
      if (
        isTextBindableContainer(element, false) &&
        !isElementEffectivelyLocked(element, elementsMap)
      ) {
        hits.push({
          container: element,
          area: isArrow ? 0 : (x2 - x1) * (y2 - y1),
        });
      }
      if (isArrow || isOpaqueForBinding(element)) {
        break;
      }
    }

    if (hits.length === 0) {
      return null;
    }

    let innermostCentered: typeof hits[number] | null = null;
    for (let i = 0; i < hits.length; i++) {
      const hit = hits[i];
      if (
        this.getTextWysiwygSnappedToCenterPosition(
          x,
          y,
          this.app.state,
          hit.container,
        ) &&
        (!innermostCentered || hit.area < innermostCentered.area)
      ) {
        innermostCentered = hit;
      }
    }

    return (innermostCentered ?? hits[0]).container;
  }

  /**
   * Whether a text element's content is still being authored.
   *
   * Creating a text reverts the tool to selection during pointerdown, so the
   * pointerup that follows looks like an ordinary canvas click and would
   * capture the still-empty element as a history entry of its own. Undo would
   * then rewind only the typing, restoring an invisible, zero-content element
   * (and, for an endpoint label, leaving the arrow bound to it) rather than
   * removing it. The editor's own submit captures the finished text instead,
   * so the whole create-and-type lands in a single entry.
   */
  public isEditingTextContent() {
    return (
      !!this.app.state.editingTextElement ||
      isTextElement(this.app.state.newElement)
    );
  }

  public startTextEditing = ({
    sceneX,
    sceneY,
    insertAtParentCenter = true,
    container,
    autoEdit = true,
    initialCaretSceneCoords,
    initialSelection,
    arrowEndpoint,
    textElement,
  }: {
    /** X position to insert text at */
    sceneX: number;
    /** Y position to insert text at */
    sceneY: number;
    /** whether to attempt to insert at element center if applicable */
    insertAtParentCenter?: boolean;
    container?: ExcalidrawTextContainer | null;
    autoEdit?: boolean;
    initialCaretSceneCoords?: { x: number; y: number };
    /** range of an existing text to select (takes precedence over the caret) */
    initialSelection?: { start: number; end: number };
    /**
     * creates the text as a label for this arrow endpoint: the binding then
     * dictates the text's position and alignment, overriding (sceneX, sceneY)
     */
    arrowEndpoint?: ArrowEndpoint | null;
    /**
     * the text to edit: an element to edit exactly that one; `null` to always
     * create, never adopting a selected text or one under the pointer;
     * `undefined` to resolve it here — a single selected text, the label of a
     * selected or passed arrow container, else the text at (sceneX, sceneY)
     */
    textElement?: NonDeleted<ExcalidrawTextElement> | null;
  }) => {
    const elementsMap = this.app.scene.getNonDeletedElementsMap();
    if (
      this.app.state.viewModeEnabled ||
      (container && isElementOrBoundTextLocked(container, elementsMap)) ||
      (textElement && isElementEffectivelyLocked(textElement, elementsMap)) ||
      (arrowEndpoint &&
        isElementOrBoundTextLocked(arrowEndpoint.arrow, elementsMap))
    ) {
      return;
    }

    let shouldBindToContainer = false;

    // Resolved here rather than by the caller so that the stroke width the
    // binding gap derives from (see `getBindingGap`) is, by construction, the
    // one the text is created with below.
    const arrowEndpointBinding =
      arrowEndpoint &&
      this.app.arrowText.getTextBinding(
        arrowEndpoint,
        this.app.getCurrentItemStrokeWidth("text"),
      );

    if (arrowEndpointBinding) {
      // an arrow endpoint is not a text container — the text is a sibling the
      // arrow binds to, not a label inside it
      container = null;
      insertAtParentCenter = false;
      // the scene position of the text's bound side midpoint, not a caret
      // position
      sceneX = arrowEndpointBinding.anchor[0];
      sceneY = arrowEndpointBinding.anchor[1];
    }

    const boundTextElementToContainer = container
      ? getBoundTextElement(container, elementsMap)
      : null;
    if (
      boundTextElementToContainer &&
      isElementEffectivelyLocked(boundTextElementToContainer, elementsMap)
    ) {
      return;
    }

    let parentCenterPosition =
      insertAtParentCenter &&
      this.getTextWysiwygSnappedToCenterPosition(
        sceneX,
        sceneY,
        this.app.state,
        container,
      );
    if (container && parentCenterPosition && !boundTextElementToContainer) {
      shouldBindToContainer = true;
    }
    const existingTextElement = arrowEndpointBinding
      ? null
      : textElement !== undefined
      ? textElement
      : this.getSelectedTextElement(container) ||
        (container && isArrowElement(container)
          ? boundTextElementToContainer
          : null) ||
        this.getTextElementAtPosition(sceneX, sceneY);

    if (
      existingTextElement &&
      isElementEffectivelyLocked(existingTextElement, elementsMap)
    ) {
      return;
    }

    this.pendingNewTextPreEdit = null;
    const preEditContainerSnapshot: PreEditContainerSnapshot | undefined =
      !existingTextElement && shouldBindToContainer && container
        ? {
            id: container.id,
            x: container.x,
            y: container.y,
            width: container.width,
            height: container.height,
            angle: container.angle,
          }
        : undefined;

    const fontFamily =
      existingTextElement?.fontFamily || this.app.state.currentItemFontFamily;

    const lineHeight =
      existingTextElement?.lineHeight || getLineHeight(fontFamily);
    const fontSize = this.app.state.currentItemFontSize;

    if (
      !existingTextElement &&
      shouldBindToContainer &&
      container &&
      !isArrowElement(container) &&
      !isStickyNoteElement(container)
    ) {
      const fontString = {
        fontSize,
        fontFamily,
      };
      const minWidth = getApproxMinLineWidth(
        getFontString(fontString),
        lineHeight,
        this.app.renderEnvironment,
      );
      const minHeight = getApproxMinLineHeight(fontSize, lineHeight);
      const newHeight = Math.max(container.height, minHeight);
      const newWidth = Math.max(container.width, minWidth);
      if (newHeight !== container.height || newWidth !== container.width) {
        this.app.scene.mutateElement(container, {
          height: newHeight,
          width: newWidth,
        });
        const latestContainer = this.app.scene
          .getNonDeletedElementsMap()
          .get(container.id);
        if (latestContainer) {
          updateBoundElements(latestContainer, this.app.scene, {
            renderEnvironment: this.app.renderEnvironment,
          });
        }
      }
      sceneX = container.x + newWidth / 2;
      sceneY = container.y + newHeight / 2;
      if (parentCenterPosition) {
        parentCenterPosition = this.getTextWysiwygSnappedToCenterPosition(
          sceneX,
          sceneY,
          this.app.state,
          container,
        );
      }
    }

    const textCreationGridPoint = this.getTextCreationGridPoint(sceneX, sceneY);

    const newTextElementPosition = arrowEndpointBinding
      ? // the anchor is dictated by the arrow, so neither the grid nor the
        // caret-centering fudge may nudge it
        { x: sceneX, y: sceneY }
      : parentCenterPosition
      ? {
          x: parentCenterPosition.elementCenterX,
          y: parentCenterPosition.elementCenterY,
        }
      : !existingTextElement
      ? {
          x: textCreationGridPoint?.x ?? sceneX,
          y:
            textCreationGridPoint === null
              ? // Free text starts from a point cursor, so center the first line box on it.
                sceneY - getLineHeightInPx(fontSize, lineHeight) / 2
              : textCreationGridPoint.y,
        }
      : {
          x: sceneX,
          y: sceneY,
        };

    const topLayerFrame = this.app.getTopLayerFrameAtSceneCoords({
      x: newTextElementPosition.x,
      y: newTextElementPosition.y,
    });

    // Bound text always inherits its container's frameId (arrow labels are
    // already excluded from frame clipping by `isFrameClippable`, and sharing
    // `container.frameId` keeps them contiguous and moving with the frame).
    const frameId =
      shouldBindToContainer && container
        ? container.frameId
        : topLayerFrame?.id ?? null;

    const element =
      existingTextElement ||
      newTextElement({
        x: newTextElementPosition.x,
        y: newTextElementPosition.y,
        // a note's stroke color is its text color: the label inherits it
        strokeColor:
          shouldBindToContainer && isStickyNoteElement(container)
            ? container.strokeColor
            : this.app.state.currentItemStrokeColor,
        backgroundColor: this.app.state.currentItemBackgroundColor,
        fillStyle: this.app.state.currentItemFillStyle,
        strokeWidth: this.app.getCurrentItemStrokeWidth("text"),
        strokeStyle: this.app.state.currentItemStrokeStyle,
        roughness: this.app.state.currentItemRoughness,
        opacity: this.app.state.currentItemOpacity,
        text: "",
        fontSize,
        baseFontSize:
          shouldBindToContainer && isStickyNoteElement(container)
            ? fontSize
            : null,
        fontFamily,
        textAlign:
          arrowEndpointBinding?.textAlign ??
          (parentCenterPosition
            ? "center"
            : this.app.state.currentItemTextAlign),
        verticalAlign:
          arrowEndpointBinding?.verticalAlign ??
          (parentCenterPosition
            ? VERTICAL_ALIGN.MIDDLE
            : DEFAULT_VERTICAL_ALIGN),
        containerId: shouldBindToContainer ? container?.id : undefined,
        labelPosition:
          shouldBindToContainer && container && isArrowElement(container)
            ? DEFAULT_BOUND_TEXT_LABEL_POSITION
            : null,
        groupIds: shouldBindToContainer ? container?.groupIds ?? [] : [],
        lineHeight,
        angle:
          shouldBindToContainer && container && !isArrowElement(container)
            ? container.angle
            : (0 as Radians),
        frameId,
        renderEnvironment: this.app.renderEnvironment,
      });

    if (!existingTextElement && shouldBindToContainer && container) {
      this.app.scene.mutateElement(container, {
        boundElements: (container.boundElements || []).concat({
          type: "text",
          id: element.id,
        }),
      });
    }
    this.app.setState({ editingTextElement: element });

    if (!existingTextElement) {
      if (container && shouldBindToContainer) {
        const containerIndex = this.app.scene.getElementIndex(container.id);
        // TODO should use insertNewElement, after we update it to handle
        // elements with containerId + frameId at the same time (containerId
        // should take precedence when it comes to z-index)
        this.app.scene.insertElementsAtIndex([element], containerIndex + 1);
      } else {
        this.app.insertNewElement(element);
      }
    }

    let preEditArrowSnapshot: PreEditArrowSnapshot | undefined;
    if (!existingTextElement && arrowEndpoint && arrowEndpointBinding) {
      const targetArrow = arrowEndpoint.arrow;
      preEditArrowSnapshot = {
        id: targetArrow.id,
        x: targetArrow.x,
        y: targetArrow.y,
        width: targetArrow.width,
        height: targetArrow.height,
        angle: targetArrow.angle,
        points: targetArrow.points.map((p) =>
          pointFrom<LocalPoint>(p[0], p[1]),
        ),
        ...(isElbowArrow(targetArrow)
          ? {
              elbow: {
                fixedSegments: targetArrow.fixedSegments
                  ? targetArrow.fixedSegments.map((seg) => ({
                      ...seg,
                      start: pointFrom<LocalPoint>(seg.start[0], seg.start[1]),
                      end: pointFrom<LocalPoint>(seg.end[0], seg.end[1]),
                    }))
                  : null,
                startIsSpecial: targetArrow.startIsSpecial,
                endIsSpecial: targetArrow.endIsSpecial,
              },
            }
          : {}),
      };
    }

    if (
      !existingTextElement &&
      (preEditContainerSnapshot || preEditArrowSnapshot)
    ) {
      this.pendingNewTextPreEdit = {
        textId: element.id,
        containerSnapshot: preEditContainerSnapshot,
        arrowSnapshot: preEditArrowSnapshot,
      };
    }

    if (arrowEndpoint && arrowEndpointBinding) {
      this.app.arrowText.bindText(
        arrowEndpoint,
        element,
        arrowEndpointBinding.fixedPoint,
      );
    }

    // A nearby container only skips drag sizing when the text binds to it.
    if (autoEdit || existingTextElement || shouldBindToContainer) {
      this.handleTextWysiwyg(element, {
        isExistingElement: !!existingTextElement,
        initialCaretSceneCoords: existingTextElement
          ? initialCaretSceneCoords
          : null,
        initialSelection: existingTextElement ? initialSelection : null,
      });
    } else {
      this.app.setState({
        newElement: element,
        multiElement: null,
      });
    }
  };

  getTextWysiwygSnappedToCenterPosition(
    x: number,
    y: number,
    appState: AppState,
    container?: ExcalidrawTextContainer | null,
  ) {
    if (container) {
      let elementCenterX = container.x + container.width / 2;
      let elementCenterY = container.y + container.height / 2;

      const elementCenter = getContainerCenter(
        container,
        this.app.scene.getNonDeletedElementsMap(),
      );
      if (elementCenter) {
        elementCenterX = elementCenter.x;
        elementCenterY = elementCenter.y;
      }
      const distanceToCenter = Math.hypot(
        x - elementCenterX,
        y - elementCenterY,
      );
      const isSnappedToCenter =
        distanceToCenter < TEXT_TO_CENTER_SNAP_THRESHOLD;
      if (isSnappedToCenter) {
        const { x: viewportX, y: viewportY } = sceneCoordsToViewportCoords(
          { sceneX: elementCenterX, sceneY: elementCenterY },
          appState,
        );
        return { viewportX, viewportY, elementCenterX, elementCenterY };
      }
    }
  }
}
