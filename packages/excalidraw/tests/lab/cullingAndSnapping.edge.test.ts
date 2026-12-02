import {
  cleanup,
  fireEvent,
  render as rtlRender,
} from "@testing-library/react";
import React from "react";
import rough from "roughjs/bin/rough";
import { vi } from "vitest";

import {
  BOUND_TEXT_PADDING,
  DEFAULT_ELEMENT_BACKGROUND_COLOR_PALETTE,
  DEFAULT_ELEMENT_STROKE_COLOR_PALETTE,
  DEFAULT_FONT_FAMILY,
  DEFAULT_TRANSFORM_HANDLE_SPACING,
  FRAME_STYLE,
  IMAGE_MIME_TYPES,
  ROUNDNESS,
  SVG_NS,
  THEME,
  applyDarkModeFilter,
  arrayToMap,
  distance,
  getFontString,
  getGlobalCSSVariable,
  toBrandedType,
} from "@excalidraw/common";
import {
  CaptureUpdateAction,
  DEFAULT_ELEMENT_CANVAS_CACHE_MAX_PIXELS,
  ElementBounds,
  ElementsDelta,
  FlowChartNavigator,
  LinearElementEditor,
  Scene,
  ShapeCache,
  Store,
  StoreChange,
  StoreDelta,
  StoreSnapshot,
  AppStateDelta,
  addElementsToFrame,
  addNewNodes,
  alignElements,
  bindBindingElement,
  charWidth,
  clearElementCanvasCache,
  deconstructDiamondElement,
  deconstructRectanguloidElement,
  detectLineHeight,
  distanceToElement,
  distributeElements,
  dragSelectedElements,
  duplicateElements,
  elementCenterPoint,
  elementOverlapsWithFrame,
  elementWithCanvasCache,
  elementsOverlappingBBox,
  fixBindingsAfterDeletion,
  generateLinearCollisionShape,
  getAllHoveredElementAtPoint,
  getApproxMinLineWidth,
  getBoundTextElement,
  getBoundTextElementId,
  getBoundsFromPoints,
  getCommonBounds,
  getContainerElement,
  getElementAbsoluteCoords,
  getElementCanvasCacheStats,
  getElementsInGroup,
  getElementsInNewFrame,
  getElementsInResizingFrame,
  getFreedrawOutlinePoints,
  getHoveredElementForBinding,
  getLineWidth,
  getLockedLinearCursorAlignSize,
  getMaxCharWidth,
  getMinCharWidth,
  getMinMaxXYFromCurvePathOps,
  getPerfectElementSize,
  getRenderEnvironment,
  getSelectedElements,
  getSelectedElementsByGroup,
  getSelectedGroupForElement,
  getSelectedGroupIds,
  getTextHeight,
  getTextWidth,
  getWrappedTextLines,
  handleBindTextResize,
  hasBoundingBox,
  hitElementBoundText,
  hitElementBoundingBox,
  hitElementItself,
  intersectElementWithLineSegment,
  isCursorInFrame,
  isElementInViewport,
  isElementIntersectingFrame,
  isFrameLikeElement,
  isIframeLikeElement,
  isNodeInFlowchart,
  isPointInBindingArea,
  isPointInElement,
  isSelectedViaGroup,
  isTextElement,
  measureText,
  moveAllLeft,
  moveAllRight,
  moveArrowAboveBindable,
  moveOneLeft,
  moveOneRight,
  mutateElement,
  newArrowElement,
  newElement,
  newElementWith,
  newEmbeddableElement,
  newFrameElement,
  newFreeDrawElement,
  newIframeElement,
  newImageElement,
  newLinearElement,
  newStickyNoteElement,
  newTextElement,
  normalizeBoundElementsOrder,
  normalizeElementOrder,
  normalizeFixedPoint,
  normalizeText,
  orderByFractionalIndex,
  parseTokens,
  redrawTextBoundingBox,
  renderElement,
  replaceAllElementsInFrame,
  resizeMultipleElements,
  selectGroupsFromGivenElements,
  setElementCanvasCacheMaxPixels,
  shouldIgnoreElementFromSelection,
  syncInvalidIndices,
  syncInvalidIndicesDeterministic,
  syncInvalidIndicesImmutable,
  syncMovedIndices,
  syncStickyNoteInk,
  transformElements,
  updateBindings,
  updateBoundArrow,
  updateBoundElements,
  updateBoundPoint,
  updateElbowArrowPoints,
  updateFrameMembershipOfSelectedElements,
  validateElbowPoints,
  validateFractionalIndices,
  wrapText,
} from "@excalidraw/element";
import {
  curve,
  curveClosestParameter,
  curveIntersectLineSegment,
  curveLength,
  curveLengthAtParameter,
  curvePointAtLength,
  curvePointDistance,
  distanceToLineSegment,
  isRightAngleRads,
  lineSegment,
  lineSegmentClosestParameter,
  lineSegmentPointAt,
  pointDistance,
  pointFrom,
  pointRotateRads,
  polygonIncludesPointNonZero,
  polygonSignedArea,
  rangeInclusive,
  rangesOverlap,
} from "@excalidraw/math";

import type { Bounds, EditorInterface } from "@excalidraw/common";
import type { RenderEnvironment } from "@excalidraw/element/renderEnvironment";

import type { Mutable } from "@excalidraw/common/utility-types";

import type {
  Arrowhead,
  ElementsMap,
  ExcalidrawArrowElement,
  ExcalidrawDiamondElement,
  ExcalidrawElbowArrowElement,
  ExcalidrawElement,
  ExcalidrawEllipseElement,
  ExcalidrawEmbeddableElement,
  ExcalidrawFrameElement,
  ExcalidrawFreeDrawElement,
  ExcalidrawImageElement,
  ExcalidrawLineElement,
  ExcalidrawRectangleElement,
  ExcalidrawStickyNoteElement,
  ExcalidrawTextElement,
  ExcalidrawTextElementWithContainer,
  FileId,
  FixedPointBinding,
  FixedSegment,
  FontFamilyValues,
  FractionalIndex,
  GroupId,
  NonDeleted,
  NonDeletedExcalidrawElement,
  NonDeletedSceneElementsMap,
  OrderedExcalidrawElement,
  SceneElementsMap,
} from "@excalidraw/element/types";

import type {
  GlobalPoint,
  LineSegment,
  LocalPoint,
  Polygon,
  Radians,
} from "@excalidraw/math";

import {
  SAVE_TO_LOCAL_STORAGE_TIMEOUT,
  STORAGE_KEYS,
} from "../../../../excalidraw-app/app_constants";
import { LocalData } from "../../../../excalidraw-app/data/LocalData";
import { Excalidraw } from "../../index";
import {
  actionAlignTop,
  alignActionsPredicate,
} from "../../actions/actionAlign";
import { wrapTextsInContainers } from "../../actions/actionBoundText";
import {
  actionZoomToFit,
  actionZoomToFitSelection,
  actionZoomToFitSelectionInViewport,
} from "../../actions/actionCanvas";
import {
  actionDeleteSelected,
  getLockedBoundContainerIdsForScene,
} from "../../actions/actionDeleteSelected";
import { actionDeselect } from "../../actions/actionDeselect";
import { actionDuplicateSelection } from "../../actions/actionDuplicateSelection";
import {
  distributeActionsPredicate,
  distributeHorizontally,
  distributeVertically,
} from "../../actions/actionDistribute";
import { actionCopyElementLink } from "../../actions/actionElementLink";
import {
  actionToggleElementLock,
  actionUnlockAllElements,
} from "../../actions/actionElementLock";
import { actionFinalize } from "../../actions/actionFinalize";
import {
  actionRemoveAllElementsFromFrame,
  actionSelectAllElementsInFrame,
  actionWrapSelectionInFrame,
  getFrameToUnwrap,
  unwrapFrame,
  wrapInFrame,
} from "../../actions/actionFrame";
import {
  actionFlipHorizontal,
  actionFlipVertical,
} from "../../actions/actionFlip";
import { actionGroup, actionUngroup } from "../../actions/actionGroup";
import {
  createRedoAction,
  createUndoAction,
} from "../../actions/actionHistory";
import { actionLink } from "../../actions/actionLink";
import {
  actionChangeArrowType,
  actionChangeArrowhead,
  actionChangeBackgroundColor,
  actionChangeFontFamily,
  actionChangeFontSize,
  actionChangeOpacity,
  actionChangeStrokeColor,
  actionChangeTextAlign,
  actionChangeVerticalAlign,
  changeProperty,
  getFormValue,
} from "../../actions/actionProperties";
import {
  actionCopyStyles,
  actionPasteStyles,
} from "../../actions/actionStyles";
import {
  actionBringForward,
  actionBringToFront,
  actionSendBackward,
  actionSendToBack,
} from "../../actions/actionZindex";
import * as AppModule from "../../components/App";
import { getMostUsedCustomColors } from "../../components/ColorPicker/colorPickerUtils";
import { convertElementTypes } from "../../components/ConvertElementTypePopup";
import ElementLinkDialog from "../../components/ElementLinkDialog";
import { executeSearch } from "../../components/SearchMenu";
import StatsDragInput from "../../components/Stats/DragInput";
import {
  buildStatsOriginalElementsMap,
  getAtomicUnits,
  moveElementsWithBindings,
} from "../../components/Stats/utils";
import {
  getContextMenuLabel,
  getContextMenuLabelForElement,
} from "../../components/hyperlink/Hyperlink";
import { getShapeActionPredicates } from "../../components/shapeActionPredicates";
import { EraserTrail } from "../../eraser";
import { History } from "../../history";
import { LassoTrail } from "../../lasso";
import { getLassoSelectedElementIds } from "../../lasso/utils";
import {
  getSelectionStateForElements,
  selectGroupsForSelectedElements,
} from "../../components/App.selection";
import { getDefaultAppState } from "../../appState";
import { getClientColor } from "../../clients";
import { getLanguage } from "../../i18n";
import * as ReactUtils from "../../reactUtils";
import * as RendererHelpers from "../../renderer/helpers";
import * as InteractiveScene from "../../renderer/interactiveScene";
import * as StaticScene from "../../renderer/staticScene";
import { renderSceneToSvg } from "../../renderer/staticSvgScene";
import { reconcileElements } from "../../data/reconcile";
import { exportScene } from "../../scene/export";
import { Renderer } from "../../scene/Renderer";
import {
  SCROLLBAR_MARGIN,
  SCROLLBAR_WIDTH,
  getScrollBars,
} from "../../scene/scrollbars";
import {
  SnapCache,
  getElementsCorners,
  getReferenceSnapPoints,
  getReferenceSnapPointsAndVisibleGaps,
  getSnapDistance,
  getVisibleGaps,
  isSnappingEnabled,
  snapDraggedElements,
} from "../../snapping";
import { API } from "../helpers/api";
import { Keyboard, Pointer, UI } from "../helpers/ui";
import {
  GlobalTestState,
  act,
  mockBoundingClientRect,
  render,
  restoreOriginalGetBoundingClientRect,
  waitFor,
} from "../test-utils";

import type { Op } from "roughjs/bin/core";

import type { SearchQuery } from "../../components/SearchMenu";
import type { RemoteExcalidrawElement } from "../../data/reconcile";
import type {
  InteractiveCanvasRenderConfig,
  RenderableElementsMap,
  SVGRenderConfig,
  ScrollBars,
  StaticCanvasRenderConfig,
} from "../../scene/types";
import type {
  Gap,
  GapSnap,
  GapSnapLine,
  PointSnapLine,
  SnapLine,
  Snaps,
} from "../../snapping";
import type { Action } from "../../actions/types";
import type App from "../../components/App";
import type {
  AppClassProperties,
  AppState,
  BinaryFiles,
  Collaborator,
  DataURL,
  ElementRenderOffsets,
  ElementRenderOverrides,
  ExcalidrawProps,
  FrameNameBounds,
  InteractiveCanvasAppState,
  KeyboardModifiersObject,
  NormalizedZoomValue,
  NullableGridSize,
  PointerDownState,
  SocketId,
} from "../../types";

const createAppState = (overrides: Partial<AppState> = {}): AppState => ({
  ...getDefaultAppState(),
  offsetLeft: 0,
  offsetTop: 0,
  width: 800,
  height: 600,
  ...overrides,
});

const createMockApp = (state: AppState, scene?: Scene): AppClassProperties => {
  const partial: Pick<AppClassProperties, "props" | "state" | "scene"> = {
    props: { gridModeEnabled: false } as AppClassProperties["props"],
    state,
    scene: scene ?? new Scene(),
  };
  return partial as AppClassProperties;
};

const NO_MODIFIERS: KeyboardModifiersObject = {
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  metaKey: false,
};

describe("Wave 2: Viewport Culling, Size Helpers, Alignment Snapping, Distribute & Renderer Cache Edge Suite", () => {
  afterEach(() => {
    SnapCache.destroy();
  });

  describe("viewport culling & offscreen padding (sizeHelpers.ts, frame.ts)", () => {
    const viewport = {
      zoom: { value: 1 as NormalizedZoomValue },
      offsetLeft: 0,
      offsetTop: 0,
      scrollX: 0,
      scrollY: 0,
    };

    it("isElementInViewport retains arrow with offscreen stem and onscreen arrowhead, thick freedraw with onscreen ink, and frame with onscreen title", () => {
      // Arrow stem at y = -4 (strictly above viewport top y = 0),
      // while arrowhead barb (size 25, angle 20 deg) reaches y ≈ +4.55 inside viewport
      const arrow = newArrowElement({
        type: "arrow",
        x: 200,
        y: -4,
        width: 200,
        height: 0,
        strokeWidth: 4,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(200, 0)],
        endArrowhead: "arrow",
        elbowed: false,
        seed: 101,
        version: 1,
        versionNonce: 101,
        created: 1,
      }) as NonDeleted<ExcalidrawArrowElement>;

      // Thick freedraw centerline at x = -4 (strictly left of viewport x = 0),
      // while strokeWidth = 16 puts ink inside x ∈ [0, +4]
      const freedraw = newFreeDrawElement({
        type: "freedraw",
        x: -4,
        y: 100,
        width: 0,
        height: 200,
        strokeWidth: 16,
        simulatePressure: true,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(0, 100),
          pointFrom<LocalPoint>(0, 200),
        ],
        seed: 102,
        version: 1,
        versionNonce: 102,
        created: 1,
      }) as NonDeleted<ExcalidrawFreeDrawElement>;

      // Frame starts at y = 608 (8px below viewport bottom y = 600),
      // while its title renders ~25px above frame.y (y ≈ 583 inside viewport)
      const frame = newFrameElement({
        x: 100,
        y: 608,
        width: 300,
        height: 200,
        name: "Visible Frame Title",
        seed: 103,
        version: 1,
        versionNonce: 103,
        created: 1,
      }) as NonDeleted<ExcalidrawFrameElement>;

      // Truly distant element far outside viewport
      const distantRect = newElement({
        type: "rectangle",
        x: 2000,
        y: 2000,
        width: 100,
        height: 100,
        seed: 104,
        version: 1,
        versionNonce: 104,
        created: 1,
      }) as NonDeleted<ExcalidrawRectangleElement>;

      const elementsMap = arrayToMap([
        arrow,
        freedraw,
        frame,
        distantRect,
      ]) as ElementsMap;

      expect(isElementInViewport(arrow, 800, 600, viewport, elementsMap)).toBe(
        true,
      );
      expect(
        isElementInViewport(freedraw, 800, 600, viewport, elementsMap),
      ).toBe(true);
      expect(isElementInViewport(frame, 800, 600, viewport, elementsMap)).toBe(
        true,
      );
      expect(
        isElementInViewport(distantRect, 800, 600, viewport, elementsMap),
      ).toBe(false);
    });

    it("getLockedLinearCursorAlignSize returns exact zero orthogonal component at cardinal angles (0, ±pi/2, ±pi) and getPerfectElementSize(0, 0) has zero NaN", () => {
      const originX = 1_000;
      const originY = -500;

      for (const radius of [10_000, 500_000]) {
        // Angle 0 (+X)
        const right = getLockedLinearCursorAlignSize(
          originX,
          originY,
          originX + radius,
          originY,
        );
        expect(Number.isFinite(right.width)).toBe(true);
        expect(right.width).toBeCloseTo(radius, 3);
        expect(right.height).toBe(0);

        // Angle +pi/2 (+Y)
        const down = getLockedLinearCursorAlignSize(
          originX,
          originY,
          originX,
          originY + radius,
        );
        expect(down.width).toBe(0);
        expect(Number.isFinite(down.height)).toBe(true);
        expect(down.height).toBeCloseTo(radius, 3);

        // Angle -pi/2 (-Y)
        const up = getLockedLinearCursorAlignSize(
          originX,
          originY,
          originX,
          originY - radius,
        );
        expect(up.width).toBe(0);
        expect(Number.isFinite(up.height)).toBe(true);
        expect(up.height).toBeCloseTo(-radius, 3);

        // Angle +pi (-X, y slightly >= originY)
        const leftPos = getLockedLinearCursorAlignSize(
          originX,
          originY,
          originX - radius,
          originY,
        );
        expect(Number.isFinite(leftPos.width)).toBe(true);
        expect(leftPos.width).toBeCloseTo(-radius, 3);
        expect(leftPos.height).toBe(0);

        // Angle -pi (-X, y slightly below originY -> atan2 ≈ -pi)
        const leftNeg = getLockedLinearCursorAlignSize(
          originX,
          originY,
          originX - radius,
          originY - 1e-6,
        );
        expect(Number.isFinite(leftNeg.width)).toBe(true);
        expect(leftNeg.width).toBeCloseTo(-radius, 3);
        expect(leftNeg.height).toBe(0);
      }

      // getPerfectElementSize with (0, 0) must never emit NaN for any tool type
      const toolTypes = [
        "rectangle",
        "ellipse",
        "diamond",
        "line",
        "arrow",
        "freedraw",
      ] as const;
      for (const toolType of toolTypes) {
        const size = getPerfectElementSize(toolType, 0, 0);
        expect(Number.isFinite(size.width)).toBe(true);
        expect(Number.isFinite(size.height)).toBe(true);
        expect(size.width).toBe(0);
        expect(size.height).toBe(0);
      }
    });

    it("elementOverlapsWithFrame & isElementIntersectingFrame handle touching edges, 0-dim boundary lines, distant ellipses, and thick freedraw crossings", () => {
      const frame = newFrameElement({
        x: 100,
        y: 100,
        width: 300,
        height: 200,
        name: "Test Frame",
        seed: 201,
        version: 1,
        versionNonce: 201,
        created: 1,
      }) as NonDeleted<ExcalidrawFrameElement>;

      // 0-height horizontal line lying strictly on the frame's top edge
      const topEdgeLine = newLinearElement({
        type: "line",
        x: 150,
        y: 100,
        width: 200,
        height: 0,
        roughness: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(200, 0)],
        seed: 202,
        version: 1,
        versionNonce: 202,
        created: 1,
      }) as NonDeleted<ExcalidrawLineElement>;

      // 0-width vertical line crossing the frame's top edge
      const crossingVertLine = newLinearElement({
        type: "line",
        x: 250,
        y: 50,
        width: 0,
        height: 100,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 100)],
        seed: 203,
        version: 1,
        versionNonce: 203,
        created: 1,
      }) as NonDeleted<ExcalidrawLineElement>;

      // Rect touching frame's right edge at x = 400
      const touchingRect = newElement({
        type: "rectangle",
        x: 400,
        y: 150,
        width: 80,
        height: 80,
        seed: 204,
        version: 1,
        versionNonce: 204,
        created: 1,
      }) as NonDeleted<ExcalidrawRectangleElement>;

      // Distant ellipse well outside the frame
      const distantEllipse = newElement({
        type: "ellipse",
        x: 5_000,
        y: 5_000,
        width: 120,
        height: 80,
        seed: 205,
        version: 1,
        versionNonce: 205,
        created: 1,
      }) as NonDeleted<ExcalidrawEllipseElement>;

      // Thick freedraw stroke crossing the frame's left edge (x = 100)
      const crossingFreedraw = newFreeDrawElement({
        type: "freedraw",
        x: 80,
        y: 180,
        width: 60,
        height: 0,
        strokeWidth: 12,
        simulatePressure: true,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(30, 0),
          pointFrom<LocalPoint>(60, 0),
        ],
        seed: 206,
        version: 1,
        versionNonce: 206,
        created: 1,
      }) as NonDeleted<ExcalidrawFreeDrawElement>;

      const elementsMap = arrayToMap([
        frame,
        topEdgeLine,
        crossingVertLine,
        touchingRect,
        distantEllipse,
        crossingFreedraw,
      ]) as ElementsMap;

      expect(elementOverlapsWithFrame(topEdgeLine, frame, elementsMap)).toBe(
        true,
      );
      expect(
        elementOverlapsWithFrame(crossingVertLine, frame, elementsMap),
      ).toBe(true);
      expect(
        isElementIntersectingFrame(crossingVertLine, frame, elementsMap),
      ).toBe(true);
      // Exterior rectangle sharing only the x = 400 tangent edge must NOT overlap the frame
      expect(elementOverlapsWithFrame(touchingRect, frame, elementsMap)).toBe(
        false,
      );
      expect(isElementIntersectingFrame(touchingRect, frame, elementsMap)).toBe(
        false,
      );

      expect(elementOverlapsWithFrame(distantEllipse, frame, elementsMap)).toBe(
        false,
      );
      expect(
        isElementIntersectingFrame(distantEllipse, frame, elementsMap),
      ).toBe(false);

      expect(
        elementOverlapsWithFrame(crossingFreedraw, frame, elementsMap),
      ).toBe(true);
      expect(
        isElementIntersectingFrame(crossingFreedraw, frame, elementsMap),
      ).toBe(true);
    });
  });

  describe("alignment snapping & distribute P0 checks (snapping.ts, distribute.ts, actionDistribute.tsx)", () => {
    it("snapDraggedElements retains side_bottom gap snap line on Pass-2 with fractional gap, snaps exact points at minOffset = 0, and aligns to rotated element corners", () => {
      // 1. side_bottom gap snap with IEEE-754 non-exact gap.length = 100.3 - 50.1 = 50.199999999999996
      const rectTop = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 100,
        height: 50.1,
        seed: 301,
        version: 1,
        versionNonce: 301,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rectTop.id = "gap-top";

      const rectMid = newElement({
        type: "rectangle",
        x: 0,
        y: 100.3,
        width: 100,
        height: 50.1,
        seed: 302,
        version: 1,
        versionNonce: 302,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rectMid.id = "gap-mid";

      // Offset X slightly so no point snap competes with the vertical gap snap
      const rectBot = newElement({
        type: "rectangle",
        x: 20,
        y: 203,
        width: 100,
        height: 50.1,
        seed: 303,
        version: 1,
        versionNonce: 303,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rectBot.id = "gap-bot";

      const gapElements = [rectTop, rectMid, rectBot];
      const gapMap = arrayToMap(gapElements) as ElementsMap;
      const gapAppState = createAppState({
        objectsSnapModeEnabled: true,
        gridModeEnabled: false,
        selectedElementIds: { [rectBot.id]: true },
        selectedElementsAreBeingDragged: true,
      });
      const gapApp = createMockApp(gapAppState);

      SnapCache.destroy();
      SnapCache.setVisibleGaps(
        getVisibleGaps(gapElements, [rectBot], gapAppState, gapMap),
      );
      SnapCache.setReferenceSnapPoints(
        getReferenceSnapPoints(gapElements, [rectBot], gapAppState, gapMap),
      );

      // Dragged to y = 202.0 (1.4px below exact gap target 150.4 + 50.2 = 200.6)
      const gapResult = snapDraggedElements(
        gapElements,
        { x: 0, y: -1 },
        gapApp,
        NO_MODIFIERS,
        gapMap,
      );
      expect(Math.abs(gapResult.snapOffset.y - -1.4)).toBeLessThan(1e-3);
      const gapSnapLines = gapResult.snapLines.filter(
        (line) => line.type === "gap",
      );
      // Pass-2 (minOffset = 0) must retain the vertical gap snap lines!
      expect(gapSnapLines.length).toBeGreaterThanOrEqual(2);

      // 2. Exact point snap at minOffset = 0
      const refRect = newElement({
        type: "rectangle",
        x: 100,
        y: 100,
        width: 100,
        height: 80,
        seed: 311,
        version: 1,
        versionNonce: 311,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      refRect.id = "pt-ref";

      const draggedRect = newElement({
        type: "rectangle",
        x: 300,
        y: 104,
        width: 100,
        height: 80,
        seed: 312,
        version: 1,
        versionNonce: 312,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      draggedRect.id = "pt-drag";

      const ptElements = [refRect, draggedRect];
      const ptMap = arrayToMap(ptElements) as ElementsMap;
      const ptState = createAppState({
        objectsSnapModeEnabled: true,
        gridModeEnabled: false,
        selectedElementIds: { [draggedRect.id]: true },
        selectedElementsAreBeingDragged: true,
      });
      const ptApp = createMockApp(ptState);

      SnapCache.destroy();
      SnapCache.setVisibleGaps(
        getVisibleGaps(ptElements, [draggedRect], ptState, ptMap),
      );
      SnapCache.setReferenceSnapPoints(
        getReferenceSnapPoints(ptElements, [draggedRect], ptState, ptMap),
      );

      // Dragged by y = -4 -> lands exactly on y = 100 (offset === 0)
      const ptResult = snapDraggedElements(
        ptElements,
        { x: 0, y: -4 },
        ptApp,
        NO_MODIFIERS,
        ptMap,
      );
      expect(ptResult.snapOffset.y).toBe(0);
      expect(ptResult.snapLines.some((line) => line.type === "points")).toBe(
        true,
      );

      // 3. Rotated element corner alignment snapping precision
      const rotatedRef = newElement({
        type: "rectangle",
        x: 100,
        y: 100,
        width: 100,
        height: 100,
        angle: (Math.PI / 4) as Radians,
        seed: 321,
        version: 1,
        versionNonce: 321,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rotatedRef.id = "rot-ref";

      // Top-most rotated corner of 100x100 square centered at (150, 150) rotated pi/4
      const expectedTopCornerY = 150 - 50 * Math.SQRT2;

      const movingBox = newElement({
        type: "rectangle",
        x: 350,
        y: expectedTopCornerY + 3,
        width: 80,
        height: 60,
        seed: 322,
        version: 1,
        versionNonce: 322,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      movingBox.id = "rot-mover";

      const rotElements = [rotatedRef, movingBox];
      const rotMap = arrayToMap(rotElements) as ElementsMap;
      const rotState = createAppState({
        objectsSnapModeEnabled: true,
        gridModeEnabled: false,
        selectedElementIds: { [movingBox.id]: true },
        selectedElementsAreBeingDragged: true,
      });
      const rotApp = createMockApp(rotState);

      SnapCache.destroy();
      SnapCache.setVisibleGaps(
        getVisibleGaps(rotElements, [movingBox], rotState, rotMap),
      );
      SnapCache.setReferenceSnapPoints(
        getReferenceSnapPoints(rotElements, [movingBox], rotState, rotMap),
      );

      const rotResult = snapDraggedElements(
        rotElements,
        { x: 0, y: 0 },
        rotApp,
        NO_MODIFIERS,
        rotMap,
      );
      const snappedTopY = movingBox.y + rotResult.snapOffset.y;
      expect(Math.abs(snappedTopY - expectedTopCornerY)).toBeLessThan(0.02);
      expect(rotResult.snapLines.some((line) => line.type === "points")).toBe(
        true,
      );
    });

    it("distributeElements does NOT collapse all 3 centers to the exact same X when one wide element spans both outer bounds", () => {
      const wide = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 300,
        height: 50,
        seed: 401,
        version: 1,
        versionNonce: 401,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      wide.id = "dist-wide";

      const inner1 = newElement({
        type: "rectangle",
        x: 50,
        y: 80,
        width: 50,
        height: 50,
        seed: 402,
        version: 1,
        versionNonce: 402,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      inner1.id = "dist-inner-1";

      const inner2 = newElement({
        type: "rectangle",
        x: 150,
        y: 160,
        width: 50,
        height: 50,
        seed: 403,
        version: 1,
        versionNonce: 403,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      inner2.id = "dist-inner-2";

      const scene = new Scene(syncInvalidIndices([wide, inner1, inner2]));
      const elementsMap = scene.getNonDeletedElementsMap();
      const appState = createAppState({
        selectedElementIds: {
          [wide.id]: true,
          [inner1.id]: true,
          [inner2.id]: true,
        },
      });

      const result = distributeElements(
        [wide, inner1, inner2],
        elementsMap,
        { space: "between", axis: "x" },
        appState,
        scene,
      );

      expect(result).toHaveLength(3);
      for (const el of result) {
        expect(Number.isFinite(el.x)).toBe(true);
        expect(Number.isFinite(el.y)).toBe(true);
      }

      const centers = result.map((el) => el.x + el.width / 2);
      const spread = Math.max(...centers) - Math.min(...centers);
      // Must NOT collapse all 3 centers onto X = 150!
      expect(spread).toBeGreaterThan(10);
    });

    it("distributeHorizontally & distributeVertically predicates reject 1 element and 3 childless frames while accepting 3 normal shapes", () => {
      const hAction: Action = distributeHorizontally;
      const vAction: Action = distributeVertically;

      expect(typeof hAction.predicate).toBe("function");
      expect(typeof vAction.predicate).toBe("function");

      const rects = [0, 1, 2].map((i) => {
        const r = newElement({
          type: "rectangle",
          x: i * 150,
          y: 0,
          width: 80,
          height: 60,
          seed: 500 + i,
          version: 1,
          versionNonce: 500 + i,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        r.id = `pred-rect-${i}`;
        return r;
      });

      const frames = [0, 1, 2].map((i) => {
        const f = newFrameElement({
          x: i * 250,
          y: 200,
          width: 200,
          height: 150,
          name: `Frame ${i}`,
          seed: 510 + i,
          version: 1,
          versionNonce: 510 + i,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
        f.id = `pred-frame-${i}`;
        return f;
      });

      const allElements = syncInvalidIndices([...rects, ...frames]);
      const scene = new Scene(allElements);
      const appProps: ExcalidrawProps = {};

      const altHEvent = {
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        altKey: true,
        code: "KeyH",
      } as React.KeyboardEvent | KeyboardEvent;
      const altVEvent = {
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        altKey: true,
        code: "KeyV",
      } as React.KeyboardEvent | KeyboardEvent;

      // 1 selected element -> predicate, keyTest & perform MUST reject (prevents Alt+H 0/0 = NaN!)
      const oneState = createAppState({
        selectedElementIds: { [rects[0].id]: true },
      });
      const oneApp = createMockApp(oneState, scene);
      expect(hAction.predicate?.(allElements, oneState, appProps, oneApp)).toBe(
        false,
      );
      expect(vAction.predicate?.(allElements, oneState, appProps, oneApp)).toBe(
        false,
      );
      expect(hAction.keyTest?.(altHEvent, oneState, allElements, oneApp)).toBe(
        false,
      );
      expect(vAction.keyTest?.(altVEvent, oneState, allElements, oneApp)).toBe(
        false,
      );
      expect(hAction.perform(allElements, oneState, null, oneApp)).toBe(false);
      expect(vAction.perform(allElements, oneState, null, oneApp)).toBe(false);

      // 3 selected frames without children -> predicate, keyTest & perform MUST reject
      const framesState = createAppState({
        selectedElementIds: {
          [frames[0].id]: true,
          [frames[1].id]: true,
          [frames[2].id]: true,
        },
      });
      const framesApp = createMockApp(framesState, scene);
      expect(
        hAction.predicate?.(allElements, framesState, appProps, framesApp),
      ).toBe(false);
      expect(
        vAction.predicate?.(allElements, framesState, appProps, framesApp),
      ).toBe(false);
      expect(
        hAction.keyTest?.(altHEvent, framesState, allElements, framesApp),
      ).toBe(false);
      expect(
        vAction.keyTest?.(altVEvent, framesState, allElements, framesApp),
      ).toBe(false);
      expect(hAction.perform(allElements, framesState, null, framesApp)).toBe(
        false,
      );
      expect(vAction.perform(allElements, framesState, null, framesApp)).toBe(
        false,
      );

      // 3 selected normal shapes -> predicate & keyTest MUST return true
      const threeRectsState = createAppState({
        selectedElementIds: {
          [rects[0].id]: true,
          [rects[1].id]: true,
          [rects[2].id]: true,
        },
      });
      const threeRectsApp = createMockApp(threeRectsState, scene);
      expect(
        hAction.predicate?.(
          allElements,
          threeRectsState,
          appProps,
          threeRectsApp,
        ),
      ).toBe(true);
      expect(
        vAction.predicate?.(
          allElements,
          threeRectsState,
          appProps,
          threeRectsApp,
        ),
      ).toBe(true);
      expect(
        hAction.keyTest?.(
          altHEvent,
          threeRectsState,
          allElements,
          threeRectsApp,
        ),
      ).toBe(true);
      expect(
        vAction.keyTest?.(
          altVEvent,
          threeRectsState,
          allElements,
          threeRectsApp,
        ),
      ).toBe(true);

      // Modifier isolation: Alt+Shift+H/V and Ctrl/Cmd+Alt+H/V must NOT trigger distribute
      const altShiftHEvent = {
        ...altHEvent,
        shiftKey: true,
      } as React.KeyboardEvent | KeyboardEvent;
      const altShiftVEvent = {
        ...altVEvent,
        shiftKey: true,
      } as React.KeyboardEvent | KeyboardEvent;
      const ctrlAltVEvent = {
        ...altVEvent,
        ctrlKey: true,
        metaKey: true,
      } as React.KeyboardEvent | KeyboardEvent;
      expect(
        hAction.keyTest?.(
          altShiftHEvent,
          threeRectsState,
          allElements,
          threeRectsApp,
        ),
      ).toBe(false);
      expect(
        vAction.keyTest?.(
          altShiftVEvent,
          threeRectsState,
          allElements,
          threeRectsApp,
        ),
      ).toBe(false);
      expect(
        vAction.keyTest?.(
          ctrlAltVEvent,
          threeRectsState,
          allElements,
          threeRectsApp,
        ),
      ).toBe(false);
    });

    it("distributeElements handles single-group (1 element & 3 elements in 1 group) without 0/0 NaN, prevents axis:'y' overlapping collapse, and keeps bound arrows attached", () => {
      // (a) Single standalone element & 3 elements sharing ONE group (groups.length === 1 -> distribute.ts:49 0/0 guard)
      const solo = newElement({
        type: "rectangle",
        x: 40,
        y: 60,
        width: 100,
        height: 80,
        seed: 550,
        version: 1,
        versionNonce: 550,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      solo.id = "dist-solo";

      const soloOrdered = syncInvalidIndices([solo]);
      const soloScene = new Scene(soloOrdered);
      const soloState = createAppState({
        selectedElementIds: { [solo.id]: true },
      });

      for (const axis of ["x", "y"] as const) {
        const res = distributeElements(
          [soloScene.getNonDeletedElement(solo.id)!],
          soloScene.getNonDeletedElementsMap(),
          { space: "between", axis },
          soloState,
          soloScene,
        );
        expect(res).toHaveLength(1);
        expect(Number.isFinite(res[0].x)).toBe(true);
        expect(Number.isFinite(res[0].y)).toBe(true);
        expect(res[0].x).toBe(40);
        expect(res[0].y).toBe(60);
      }

      // Nested group (inner-group inside outer-group) so getSelectedElementsByGroup returns groups.length === 1
      const groupedThree = [0, 1, 2].map((i) => {
        const r = newElement({
          type: "rectangle",
          x: i * 120,
          y: i * 90,
          width: 60,
          height: 50,
          groupIds: ["inner-group", "outer-group"],
          seed: 551 + i,
          version: 1,
          versionNonce: 551 + i,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        r.id = `dist-same-grp-${i}`;
        return r;
      });
      const grpOrdered = syncInvalidIndices(groupedThree);
      const grpScene = new Scene(grpOrdered);
      const grpState = createAppState({
        selectedElementIds: {
          [groupedThree[0].id]: true,
          [groupedThree[1].id]: true,
          [groupedThree[2].id]: true,
        },
        selectedGroupIds: { "outer-group": true },
      });

      for (const axis of ["x", "y"] as const) {
        const res = distributeElements(
          [...grpScene.getNonDeletedElements()],
          grpScene.getNonDeletedElementsMap(),
          { space: "between", axis },
          grpState,
          grpScene,
        );
        expect(res).toHaveLength(3);
        res.forEach((el, idx) => {
          expect(Number.isFinite(el.x)).toBe(true);
          expect(Number.isFinite(el.y)).toBe(true);
          expect(el.x).toBe(idx * 120);
          expect(el.y).toBe(idx * 90);
        });
      }

      // (b) Vertical overlapping collapse (axis: "y", index0 === index1 === 0)
      const tall = newElement({
        type: "rectangle",
        x: 100,
        y: 0,
        width: 80,
        height: 300,
        seed: 560,
        version: 1,
        versionNonce: 560,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      tall.id = "dist-y-tall";

      const innerTop = newElement({
        type: "rectangle",
        x: 100,
        y: 40,
        width: 80,
        height: 40,
        seed: 561,
        version: 1,
        versionNonce: 561,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      innerTop.id = "dist-y-inner-top";

      const innerBottom = newElement({
        type: "rectangle",
        x: 100,
        y: 210,
        width: 80,
        height: 40,
        seed: 562,
        version: 1,
        versionNonce: 562,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      innerBottom.id = "dist-y-inner-bottom";

      const yScene = new Scene(
        syncInvalidIndices([tall, innerTop, innerBottom]),
      );
      const yState = createAppState({
        selectedElementIds: {
          [tall.id]: true,
          [innerTop.id]: true,
          [innerBottom.id]: true,
        },
      });
      const yResult = distributeElements(
        [...yScene.getNonDeletedElements()],
        yScene.getNonDeletedElementsMap(),
        { space: "between", axis: "y" },
        yState,
        yScene,
      );
      expect(yResult).toHaveLength(3);
      for (const el of yResult) {
        expect(Number.isFinite(el.x)).toBe(true);
        expect(Number.isFinite(el.y)).toBe(true);
      }
      const centersY = yResult.map((el) => el.y + el.height / 2);
      const spreadY = Math.max(...centersY) - Math.min(...centersY);
      expect(spreadY).toBeGreaterThan(10);

      // (c) Bound arrow stays finite and attached when its bound shapes are distributed
      const leftBox = newElement({
        type: "rectangle",
        x: 0,
        y: 100,
        width: 80,
        height: 60,
        seed: 570,
        version: 1,
        versionNonce: 570,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      leftBox.id = "dist-bound-left";

      const midBox = newElement({
        type: "rectangle",
        x: 120,
        y: 100,
        width: 80,
        height: 60,
        seed: 571,
        version: 1,
        versionNonce: 571,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      midBox.id = "dist-bound-mid";

      const rightBox = newElement({
        type: "rectangle",
        x: 420,
        y: 100,
        width: 80,
        height: 60,
        seed: 572,
        version: 1,
        versionNonce: 572,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rightBox.id = "dist-bound-right";

      const boundArrow = newArrowElement({
        type: "arrow",
        x: 86,
        y: 130,
        width: 28,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(28, 0)],
        endArrowhead: "arrow",
        elbowed: false,
        seed: 573,
        version: 1,
        versionNonce: 573,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      boundArrow.id = "dist-bound-arrow";

      const bScene = new Scene(
        syncInvalidIndices([leftBox, midBox, rightBox, boundArrow]),
      );
      const bState = createAppState({
        selectedElementIds: {
          [leftBox.id]: true,
          [midBox.id]: true,
          [rightBox.id]: true,
        },
      });
      const liveArrow = bScene.getNonDeletedElement(
        boundArrow.id,
      ) as NonDeleted<ExcalidrawArrowElement>;
      bindBindingElement(
        liveArrow,
        bScene.getNonDeletedElement(
          leftBox.id,
        ) as NonDeleted<ExcalidrawRectangleElement>,
        "orbit",
        "start",
        bScene,
        bState.zoom,
      );
      bindBindingElement(
        liveArrow,
        bScene.getNonDeletedElement(
          midBox.id,
        ) as NonDeleted<ExcalidrawRectangleElement>,
        "orbit",
        "end",
        bScene,
        bState.zoom,
      );
      updateBoundArrow(liveArrow, bScene, bScene.getNonDeletedElementsMap());

      distributeElements(
        [
          bScene.getNonDeletedElement(leftBox.id)!,
          bScene.getNonDeletedElement(midBox.id)!,
          bScene.getNonDeletedElement(rightBox.id)!,
        ],
        bScene.getNonDeletedElementsMap(),
        { space: "between", axis: "x" },
        bState,
        bScene,
      );

      const movedMid = bScene.getNonDeletedElement(midBox.id)!;
      const movedArrow = bScene.getNonDeletedElement(
        boundArrow.id,
      ) as NonDeleted<ExcalidrawArrowElement>;
      expect(movedMid.x).toBeCloseTo(210, 4);
      for (const pt of movedArrow.points) {
        expect(Number.isFinite(pt[0])).toBe(true);
        expect(Number.isFinite(pt[1])).toBe(true);
      }
      const arrowEndGlobal =
        LinearElementEditor.getPointAtIndexGlobalCoordinates(
          movedArrow,
          -1,
          bScene.getNonDeletedElementsMap(),
        );
      expect(Math.abs(arrowEndGlobal[0] - movedMid.x)).toBeLessThan(12);
    });
  });

  describe("offscreen cache & redraw sanity (Renderer.ts)", () => {
    it("preserves identical elementsMap reference across pan/zoom frames when scene is unchanged, and updates when scene mutates", () => {
      const elements = syncInvalidIndices(
        Array.from({ length: 50 }, (_, i) => {
          const rect = newElement({
            type: "rectangle",
            x: (i % 10) * 140,
            y: Math.floor(i / 10) * 120,
            width: 100,
            height: 70,
            seed: 600 + i,
            version: 1,
            versionNonce: 600 + i,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
          rect.id = `render-el-${i}`;
          return rect;
        }),
      );

      const scene = new Scene(elements, { skipValidation: true });
      const renderer = new Renderer(scene);

      const viewports = [
        { scrollX: 0, scrollY: 0, zoom: 1 as NormalizedZoomValue },
        { scrollX: -120, scrollY: -80, zoom: 1 as NormalizedZoomValue },
        { scrollX: -300, scrollY: -150, zoom: 0.75 as NormalizedZoomValue },
        { scrollX: -50, scrollY: -200, zoom: 1.5 as NormalizedZoomValue },
        { scrollX: 100, scrollY: 50, zoom: 0.5 as NormalizedZoomValue },
      ];

      const results = viewports.map((vp) =>
        renderer.getRenderableElements({
          zoom: { value: vp.zoom },
          offsetLeft: 0,
          offsetTop: 0,
          scrollX: vp.scrollX,
          scrollY: vp.scrollY,
          width: 800,
          height: 600,
          editingTextElement: null,
          newElement: null,
          selectedElements: [] as readonly NonDeletedExcalidrawElement[],
          selectedElementsAreBeingDragged: false,
          frameToHighlight: null,
        }),
      );

      const firstMap = results[0].elementsMap;
      expect(firstMap.size).toBe(50);

      for (let i = 1; i < results.length; i++) {
        // Pan/zoom alone MUST NOT rebuild elementsMap from scratch
        expect(results[i].elementsMap).toBe(firstMap);
      }

      // Mutating the scene MUST invalidate and produce a fresh map containing the new element
      const extra = newElement({
        type: "rectangle",
        x: 50,
        y: 50,
        width: 80,
        height: 80,
        seed: 700,
        version: 1,
        versionNonce: 700,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      extra.id = "render-el-extra";
      scene.replaceAllElements(syncInvalidIndices([...elements, extra]));

      const afterMutation = renderer.getRenderableElements({
        zoom: { value: 1 as NormalizedZoomValue },
        offsetLeft: 0,
        offsetTop: 0,
        scrollX: 0,
        scrollY: 0,
        width: 800,
        height: 600,
        editingTextElement: null,
        newElement: null,
        selectedElements: [] as readonly NonDeletedExcalidrawElement[],
        selectedElementsAreBeingDragged: false,
        frameToHighlight: null,
      });
      expect(afterMutation.elementsMap).not.toBe(firstMap);
      expect(afterMutation.elementsMap.size).toBe(51);
      expect(afterMutation.elementsMap.has(extra.id)).toBe(true);
    });

    it("preserves identical elementsMap & visibleElements across selection-only changes, enforces newElement/editingTextElement contracts, and handles getVisibleElementsWithRenderOffsets", () => {
      const frame = newFrameElement({
        x: 20,
        y: 20,
        width: 300,
        height: 220,
        name: "Render Frame",
        seed: 800,
        version: 1,
        versionNonce: 800,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      frame.id = "rend-frame";

      const onscreenA = newElement({
        type: "rectangle",
        x: 60,
        y: 60,
        width: 100,
        height: 70,
        boundElements: [{ id: "rend-bound-label", type: "text" }],
        seed: 801,
        version: 1,
        versionNonce: 801,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      onscreenA.id = "rend-onscreen-a";

      const boundLabel = newTextElement({
        x: 75,
        y: 80,
        text: "Bound Label",
        containerId: onscreenA.id,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 16,
        seed: 802,
        version: 1,
        versionNonce: 802,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      boundLabel.id = "rend-bound-label";

      const offscreenB = newElement({
        type: "rectangle",
        x: 2_000,
        y: 120,
        width: 100,
        height: 70,
        seed: 803,
        version: 1,
        versionNonce: 803,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      offscreenB.id = "rend-offscreen-b";

      const onscreenC = newElement({
        type: "rectangle",
        x: 360,
        y: 120,
        width: 100,
        height: 70,
        seed: 804,
        version: 1,
        versionNonce: 804,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      onscreenC.id = "rend-onscreen-c";

      const framedNew = newElement({
        type: "rectangle",
        x: 100,
        y: 100,
        width: 60,
        height: 40,
        frameId: frame.id,
        seed: 805,
        version: 1,
        versionNonce: 805,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      framedNew.id = "rend-framed-new";

      const ordered = syncInvalidIndices([
        frame,
        onscreenA,
        boundLabel,
        offscreenB,
        onscreenC,
        framedNew,
      ]);
      const scene = new Scene(ordered, { skipValidation: true });
      const renderer = new Renderer(scene);

      const baseOpts = {
        zoom: { value: 1 as NormalizedZoomValue },
        offsetLeft: 0,
        offsetTop: 0,
        scrollX: 0,
        scrollY: 0,
        width: 800,
        height: 600,
        editingTextElement: null,
        newElement: null,
        selectedElementsAreBeingDragged: false,
        frameToHighlight: null,
      };

      // (a) Selection-only change (without dragging into a frame) MUST NOT invalidate elementsMap or visibleElements
      const first = renderer.getRenderableElements({
        ...baseOpts,
        selectedElements: [],
      });
      const afterSelect = renderer.getRenderableElements({
        ...baseOpts,
        selectedElements: [scene.getNonDeletedElement(onscreenA.id)!],
      });
      expect(afterSelect.elementsMap).toBe(first.elementsMap);
      expect(afterSelect.visibleElements).toBe(first.visibleElements);
      expect(first.visibleElements.some((el) => el.id === offscreenB.id)).toBe(
        false,
      );

      // (b) Unframed newElement & editingTextElement are excluded from elementsMap; framed newElement stays & updates canvasNonce
      const withUnframedNew = renderer.getRenderableElements({
        ...baseOpts,
        newElement: scene.getNonDeletedElement(
          onscreenC.id,
        ) as NonDeleted<ExcalidrawRectangleElement>,
        selectedElements: [],
      });
      expect(withUnframedNew.elementsMap.has(onscreenC.id)).toBe(false);

      const withEditingText = renderer.getRenderableElements({
        ...baseOpts,
        editingTextElement: scene.getNonDeletedElement(
          boundLabel.id,
        ) as NonDeleted<ExcalidrawTextElementWithContainer>,
        selectedElements: [],
      });
      expect(withEditingText.elementsMap.has(boundLabel.id)).toBe(false);

      const liveFramedNew = scene.getNonDeletedElement(framedNew.id) as Mutable<
        NonDeleted<ExcalidrawRectangleElement>
      >;
      const withFramedNew1 = renderer.getRenderableElements({
        ...baseOpts,
        newElement: liveFramedNew,
        selectedElements: [],
      });
      expect(withFramedNew1.elementsMap.has(framedNew.id)).toBe(true);
      liveFramedNew.versionNonce = 99_999;
      const withFramedNew2 = renderer.getRenderableElements({
        ...baseOpts,
        newElement: liveFramedNew,
        selectedElements: [],
      });
      expect(withFramedNew2.canvasNonce).not.toBe(withFramedNew1.canvasNonce);

      // (c) getVisibleElementsWithRenderOffsets: zero-alloc fast-path + offscreen->onscreen z-order + bound-text ignore
      const appState = createAppState({ width: 800, height: 600 });
      const smallOffsets: ElementRenderOffsets = new Map([
        [onscreenA.id, { x: 5, y: 5 }],
      ]);
      const unchangedVisible = renderer.getVisibleElementsWithRenderOffsets(
        first.visibleElements,
        first.elementsMap,
        appState,
        smallOffsets,
      );
      expect(unchangedVisible).toBe(first.visibleElements);

      const crossingOffsets: ElementRenderOffsets = new Map([
        [offscreenB.id, { x: -1_800, y: 0 }], // enters viewport
        [onscreenC.id, { x: 2_000, y: 0 }], // leaves viewport
        [boundLabel.id, { x: 5_000, y: 0 }], // bound text offset MUST be ignored
      ]);
      const shiftedVisible = renderer.getVisibleElementsWithRenderOffsets(
        first.visibleElements,
        first.elementsMap,
        appState,
        crossingOffsets,
      );
      const shiftedIds = shiftedVisible.map((el) => el.id);
      expect(shiftedIds.includes(offscreenB.id)).toBe(true);
      expect(shiftedIds.includes(onscreenC.id)).toBe(false);
      expect(shiftedIds.includes(boundLabel.id)).toBe(true);
      expect(shiftedIds.indexOf(onscreenA.id)).toBeLessThan(
        shiftedIds.indexOf(offscreenB.id),
      );
    });

    it("keeps elementsMap identity across in-place drag mutations and invalidates on replaceAllElements, editingTextElement, and newElement frameId transitions", () => {
      const frame = newFrameElement({
        x: 20,
        y: 20,
        width: 300,
        height: 220,
        name: "Drag Cache Frame",
        seed: 900,
        version: 1,
        versionNonce: 900,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      frame.id = "drag-cache-frame";

      const movable = newElement({
        type: "rectangle",
        x: 60,
        y: 60,
        width: 100,
        height: 70,
        seed: 901,
        version: 1,
        versionNonce: 901,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      movable.id = "drag-cache-rect";

      const editableText = newTextElement({
        x: 200,
        y: 80,
        text: "Editable",
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 16,
        seed: 902,
        version: 1,
        versionNonce: 902,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      editableText.id = "drag-cache-text";

      const draft = newElement({
        type: "rectangle",
        x: 100,
        y: 100,
        width: 50,
        height: 40,
        frameId: null,
        seed: 903,
        version: 1,
        versionNonce: 903,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      draft.id = "drag-cache-draft";

      const scene = new Scene(
        syncInvalidIndices([frame, movable, editableText, draft]),
        { skipValidation: true },
      );
      const renderer = new Renderer(scene);

      const baseOpts = {
        zoom: { value: 1 as NormalizedZoomValue },
        offsetLeft: 0,
        offsetTop: 0,
        scrollX: 0,
        scrollY: 0,
        width: 800,
        height: 600,
        editingTextElement: null,
        newElement: null,
        selectedElements: [] as readonly NonDeletedExcalidrawElement[],
        selectedElementsAreBeingDragged: false,
        frameToHighlight: null,
      };

      const initial = renderer.getRenderableElements(baseOpts);
      expect(initial.elementsMap).toBe(scene.getNonDeletedElementsMap());

      // In-place drag mutations change sceneNonce while keeping the nonDeletedElements array stable
      const liveRect = scene.getNonDeletedElement(movable.id)!;
      scene.mutateElement(
        liveRect,
        { x: 140, y: 120 },
        { informMutation: true, isDragging: true },
      );
      const afterDrag1 = renderer.getRenderableElements(baseOpts);
      expect(afterDrag1.canvasNonce).not.toBe(initial.canvasNonce);
      expect(afterDrag1.elementsMap).toBe(initial.elementsMap);

      // Moving completely outside viewport still recomputes visibleElements while keeping elementsMap identity
      scene.mutateElement(
        liveRect,
        { x: 3_000, y: 3_000 },
        { informMutation: true, isDragging: true },
      );
      const afterDragOffscreen = renderer.getRenderableElements(baseOpts);
      expect(afterDragOffscreen.canvasNonce).not.toBe(afterDrag1.canvasNonce);
      expect(afterDragOffscreen.elementsMap).toBe(initial.elementsMap);
      expect(
        afterDragOffscreen.visibleElements.some((el) => el.id === movable.id),
      ).toBe(false);

      // replaceAllElements replaces the elements array and MUST invalidate elementsMap
      const added = newElement({
        type: "rectangle",
        x: 300,
        y: 200,
        width: 60,
        height: 60,
        seed: 904,
        version: 1,
        versionNonce: 904,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      added.id = "drag-cache-added";
      scene.replaceAllElements(
        syncInvalidIndices([...scene.getNonDeletedElements(), added]),
        { skipValidation: true },
      );
      const afterReplace = renderer.getRenderableElements(baseOpts);
      expect(afterReplace.elementsMap).not.toBe(initial.elementsMap);
      expect(afterReplace.elementsMap).toBe(scene.getNonDeletedElementsMap());
      expect(afterReplace.elementsMap.has(added.id)).toBe(true);

      // editingTextElement invalidates and excludes the edited text
      const liveText = scene.getNonDeletedElement(
        editableText.id,
      ) as NonDeleted<ExcalidrawTextElementWithContainer>;
      const whileEditingText = renderer.getRenderableElements({
        ...baseOpts,
        editingTextElement: liveText,
      });
      expect(whileEditingText.elementsMap).not.toBe(afterReplace.elementsMap);
      expect(whileEditingText.elementsMap.has(liveText.id)).toBe(false);

      // newElement with frameId: null is excluded; mutating frameId in-place to frame.id includes it
      const liveDraft = scene.getNonDeletedElement(draft.id) as Mutable<
        NonDeleted<ExcalidrawRectangleElement>
      >;
      const unframedDraft = renderer.getRenderableElements({
        ...baseOpts,
        newElement: liveDraft,
      });
      expect(unframedDraft.elementsMap.has(liveDraft.id)).toBe(false);
      expect(unframedDraft.newElementCanvasElement).toBe(liveDraft);

      liveDraft.frameId = frame.id;
      const framedDraft = renderer.getRenderableElements({
        ...baseOpts,
        newElement: liveDraft,
      });
      expect(framedDraft.elementsMap.has(liveDraft.id)).toBe(true);
      expect(framedDraft.newElementCanvasElement).toBe(null);

      liveDraft.frameId = null;
      const unframedDraftAgain = renderer.getRenderableElements({
        ...baseOpts,
        newElement: liveDraft,
      });
      expect(unframedDraftAgain.elementsMap.has(liveDraft.id)).toBe(false);
      expect(unframedDraftAgain.newElementCanvasElement).toBe(liveDraft);
    });
  });

  describe("Drag Shot 1: LocalData deferral & steady-state direct canvas drag/resize", () => {
    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
      restoreOriginalGetBoundingClientRect();
      LocalData.pauseSave("collaboration");
      LocalData.resumeSave("collaboration");
    });

    it("LocalData.save defers saves during active pointer gestures, flushes on pointerUp and flushSave(), and drops deferred saves on pauseSave()", () => {
      localStorage.clear();
      vi.useFakeTimers();
      const saveFilesSpy = vi
        .spyOn(LocalData.fileStorage, "saveFiles")
        .mockResolvedValue({
          savedFiles: new Map(),
          erroredFiles: new Map(),
        });
      const setItemSpy = vi.spyOn(localStorage, "setItem");
      const onFilesSaved = vi.fn();

      const rect = newElement({
        type: "rectangle",
        x: 10,
        y: 20,
        width: 100,
        height: 60,
        seed: 950,
        version: 1,
        versionNonce: 950,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rect.id = "local-data-rect";

      const idleState = createAppState({
        cursorButton: "up",
        selectedElementsAreBeingDragged: false,
        isResizing: false,
        isRotating: false,
        isCropping: false,
      });
      const draggingState = createAppState({
        cursorButton: "down",
        selectedElementsAreBeingDragged: true,
      });
      const resizingState = createAppState({
        cursorButton: "up",
        isResizing: true,
      });

      // Schedule a normal debounced save, then start dragging before it fires
      LocalData.save([rect], idleState, {}, onFilesSaved);
      vi.advanceTimersByTime(SAVE_TO_LOCAL_STORAGE_TIMEOUT - 50);
      expect(setItemSpy).not.toHaveBeenCalled();

      // Active drag MUST cancel the pending debounce and defer saving
      rect.x = 75;
      LocalData.save([rect], draggingState, {}, onFilesSaved);
      vi.advanceTimersByTime(SAVE_TO_LOCAL_STORAGE_TIMEOUT * 3);
      expect(setItemSpy).not.toHaveBeenCalled();
      expect(saveFilesSpy).not.toHaveBeenCalled();

      // Active resize MUST continue deferring
      rect.x = 125;
      LocalData.save([rect], resizingState, {}, onFilesSaved);
      vi.advanceTimersByTime(SAVE_TO_LOCAL_STORAGE_TIMEOUT * 3);
      expect(setItemSpy).not.toHaveBeenCalled();

      // PointerUp (idle state) schedules the debounced save normally with latest state
      LocalData.save([rect], idleState, {}, onFilesSaved);
      expect(setItemSpy).not.toHaveBeenCalled();
      vi.advanceTimersByTime(SAVE_TO_LOCAL_STORAGE_TIMEOUT);
      expect(setItemSpy).toHaveBeenCalled();
      expect(saveFilesSpy).toHaveBeenCalledTimes(1);
      const savedAfterUp = JSON.parse(
        localStorage.getItem(STORAGE_KEYS.LOCAL_STORAGE_ELEMENTS) || "[]",
      );
      expect(savedAfterUp).toHaveLength(1);
      expect(savedAfterUp[0].x).toBe(125);

      // Mid-drag flushSave() immediately persists deferred args once
      setItemSpy.mockClear();
      saveFilesSpy.mockClear();
      rect.x = 240;
      LocalData.save([rect], draggingState, {}, onFilesSaved);
      expect(setItemSpy).not.toHaveBeenCalled();
      LocalData.flushSave();
      expect(setItemSpy).toHaveBeenCalled();
      expect(saveFilesSpy).toHaveBeenCalledTimes(1);
      const savedAfterFlush = JSON.parse(
        localStorage.getItem(STORAGE_KEYS.LOCAL_STORAGE_ELEMENTS) || "[]",
      );
      expect(savedAfterFlush[0].x).toBe(240);

      // Subsequent flushSave() with no pending data is a no-op
      setItemSpy.mockClear();
      saveFilesSpy.mockClear();
      LocalData.flushSave();
      expect(setItemSpy).not.toHaveBeenCalled();
      expect(saveFilesSpy).not.toHaveBeenCalled();

      // pauseSave() clears deferred args so a later flushSave() does not write
      rect.x = 999;
      LocalData.save([rect], draggingState, {}, onFilesSaved);
      LocalData.pauseSave("collaboration");
      LocalData.flushSave();
      expect(setItemSpy).not.toHaveBeenCalled();
      expect(saveFilesSpy).not.toHaveBeenCalled();
    });

    it("uses the direct canvas fast path across steady-state drag and resize moves while keeping Stats live and firing onChange", async () => {
      mockBoundingClientRect({
        width: 800,
        height: 600,
        x: 0,
        left: 0,
        y: 0,
        top: 0,
        right: 800,
        bottom: 600,
      });

      const onChange = vi.fn();
      await render(
        React.createElement(Excalidraw, {
          handleKeyboardGlobally: true,
          onChange,
        }),
      );

      const ownerWindow =
        GlobalTestState.interactiveCanvas.ownerDocument.defaultView!;
      const { h } = ownerWindow;

      await waitFor(() => {
        expect(h.state.width).toBe(800);
        expect(h.state.height).toBe(600);
      });

      const rect = API.createElement({
        type: "rectangle",
        id: "direct-drag-rect",
        x: 100,
        y: 100,
        width: 120,
        height: 80,
      });
      API.setElements([rect]);
      API.setSelectedElements([rect]);
      act(() => {
        h.setState({
          stats: {
            ...h.state.stats,
            open: true,
          },
        });
      });

      const appRenderSpy = vi.spyOn(h.app, "render");
      const staticRenderSpy = vi.spyOn(StaticScene, "renderStaticScene");
      const interactiveRenderSpy = vi.spyOn(
        InteractiveScene,
        "renderInteractiveScene",
      );

      const mouse = new Pointer("mouse");

      // Begin drag inside rectangle (150, 140)
      mouse.downAt(150, 140);
      // First pointerMove transitions selectedElementsAreBeingDragged -> true
      mouse.moveTo(170, 150);
      expect(h.state.selectedElementsAreBeingDragged).toBe(true);

      appRenderSpy.mockClear();
      staticRenderSpy.mockClear();
      interactiveRenderSpy.mockClear();
      onChange.mockClear();

      // Steady-state drag moves MUST bypass App.render() while painting both canvases,
      // updating Stats live, and triggering onChange
      mouse.moveTo(190, 160);
      mouse.moveTo(210, 175);
      mouse.moveTo(230, 190);
      mouse.moveTo(250, 205);

      expect(appRenderSpy).not.toHaveBeenCalled();
      expect(staticRenderSpy).toHaveBeenCalledTimes(4);
      expect(interactiveRenderSpy).toHaveBeenCalledTimes(4);
      expect(onChange).toHaveBeenCalledTimes(4);

      const draggedRect = h.elements[0];
      expect(draggedRect.x).toBe(200);
      expect(draggedRect.y).toBe(165);

      const xInput = UI.queryStatsProperty("X")?.querySelector(
        ".drag-input",
      ) as HTMLInputElement | null;
      const yInput = UI.queryStatsProperty("Y")?.querySelector(
        ".drag-input",
      ) as HTMLInputElement | null;
      expect(xInput?.value).toBe("200");
      expect(yInput?.value).toBe("165");

      mouse.upAt(250, 205);
      expect(h.state.selectedElementsAreBeingDragged).toBe(false);
      expect(h.elements[0].x).toBe(200);
      expect(h.elements[0].y).toBe(165);

      // Steady-state resize from SE handle (x + width + 4 = 324, y + height + 4 = 249)
      mouse.downAt(324, 249);
      mouse.moveTo(344, 269);
      expect(h.state.isResizing).toBe(true);

      appRenderSpy.mockClear();
      staticRenderSpy.mockClear();
      interactiveRenderSpy.mockClear();
      onChange.mockClear();

      mouse.moveTo(364, 289);
      mouse.moveTo(384, 309);
      mouse.moveTo(404, 329);

      expect(appRenderSpy).not.toHaveBeenCalled();
      expect(staticRenderSpy).toHaveBeenCalledTimes(3);
      expect(interactiveRenderSpy).toHaveBeenCalledTimes(3);
      expect(onChange).toHaveBeenCalledTimes(3);

      const resizedRect = h.elements[0];
      expect(resizedRect.width).toBeGreaterThan(180);
      expect(resizedRect.height).toBeGreaterThan(140);

      const wInput = UI.queryStatsProperty("W")?.querySelector(
        ".drag-input",
      ) as HTMLInputElement | null;
      const hInput = UI.queryStatsProperty("H")?.querySelector(
        ".drag-input",
      ) as HTMLInputElement | null;
      expect(wInput?.value).toBe(String(Math.round(resizedRect.width)));
      expect(hInput?.value).toBe(String(Math.round(resizedRect.height)));

      mouse.upAt(404, 329);
      expect(h.state.isResizing).toBe(false);

      // Direct canvas fast path MUST fall back when a store increment subscriber is active
      const onIncrement = vi.fn();
      const unsubscribeIncrement =
        h.store.onStoreIncrementEmitter.on(onIncrement);
      try {
        mouse.downAt(250, 180);
        mouse.moveTo(265, 190);
        appRenderSpy.mockClear();
        onIncrement.mockClear();
        mouse.moveTo(280, 200);
        expect(appRenderSpy).toHaveBeenCalled();
        expect(onIncrement).toHaveBeenCalled();
        mouse.upAt(280, 200);
      } finally {
        unsubscribeIncrement();
      }

      // Batched updateScene({ elements }) + setElementRenderOverrides must commit in both orders
      const nextRect = API.createElement({
        type: "rectangle",
        id: "batched-override-rect",
        x: 50,
        y: 50,
        width: 80,
        height: 60,
      });
      onChange.mockClear();
      act(() => {
        h.app.api.updateScene({ elements: [h.elements[0], nextRect] });
        h.app.api.setElementRenderOverrides(
          new Map([[nextRect.id, { opacity: 40 }]]),
        );
      });
      expect(onChange).toHaveBeenCalledTimes(1);

      const thirdRect = API.createElement({
        type: "rectangle",
        id: "batched-override-rect-2",
        x: 150,
        y: 50,
        width: 80,
        height: 60,
      });
      onChange.mockClear();
      act(() => {
        h.app.api.setElementRenderOverrides(
          new Map([[thirdRect.id, { opacity: 60 }]]),
        );
        h.app.api.updateScene({
          elements: [h.elements[0], nextRect, thirdRect],
        });
      });
      expect(onChange).toHaveBeenCalledTimes(1);

      act(() => {
        h.app.api.setElementRenderOverrides(null);
      });
    });

    it("mid-drag Alt-duplicate does not swallow host onChange scene updates or drop vetoed-duplicate host updates", async () => {
      mockBoundingClientRect({
        width: 800,
        height: 600,
        x: 0,
        left: 0,
        y: 0,
        top: 0,
        right: 800,
        bottom: 600,
      });

      // (a) Host onChange mutating scene inside flushSync on mid-drag Alt-duplicate
      let triggerOnChangeUpdate = false;
      let syncedExtraAdded = false;
      const onChange = vi.fn();

      await render(
        React.createElement(Excalidraw, {
          handleKeyboardGlobally: true,
          onChange: (elements, appState, files) => {
            onChange(elements, appState, files);
            if (triggerOnChangeUpdate && elements.length === 2) {
              triggerOnChangeUpdate = false;
              syncedExtraAdded = true;
              const ownerWindow =
                GlobalTestState.interactiveCanvas.ownerDocument.defaultView!;
              const badge = API.createElement({
                type: "rectangle",
                id: "onchange-added-during-alt-dup",
                x: 400,
                y: 400,
                width: 40,
                height: 40,
              });
              ownerWindow.h.app.api.updateScene({
                elements: [...elements, badge],
              });
            }
          },
        }),
      );

      const ownerWindow =
        GlobalTestState.interactiveCanvas.ownerDocument.defaultView!;
      const { h } = ownerWindow;

      await waitFor(() => {
        expect(h.state.width).toBe(800);
        expect(h.state.height).toBe(600);
      });

      const rect = API.createElement({
        type: "rectangle",
        id: "mid-drag-alt-rect",
        x: 100,
        y: 100,
        width: 120,
        height: 80,
      });
      API.setElements([rect]);
      API.setSelectedElements([rect]);

      const staticRenderSpy = vi.spyOn(StaticScene, "renderStaticScene");
      const mouse = new Pointer("mouse");

      // Move 1 without Alt transitions selectedElementsAreBeingDragged -> true
      mouse.downAt(150, 140);
      mouse.moveTo(170, 150);
      expect(h.state.selectedElementsAreBeingDragged).toBe(true);

      // Move 2 presses Alt mid-drag, triggering duplicateDraggedSelection + flushSync
      triggerOnChangeUpdate = true;
      staticRenderSpy.mockClear();
      onChange.mockClear();
      Keyboard.withModifierKeys({ alt: true }, () => {
        mouse.moveTo(210, 180);
      });

      expect(syncedExtraAdded).toBe(true);
      // The host's updateScene({ elements }) triggered inside onChange MUST be
      // committed and rendered (not swallowed by directCanvasBatchDepth > 0).
      expect(
        staticRenderSpy.mock.calls.some(([config]) =>
          config.elementsMap.has("onchange-added-during-alt-dup"),
        ),
      ).toBe(true);
      expect(
        onChange.mock.calls.some(([els]) =>
          els.some(
            (el: { id: string }) => el.id === "onchange-added-during-alt-dup",
          ),
        ),
      ).toBe(true);

      // Subsequent moves while still holding Alt MUST re-enter the direct canvas fast path
      const appRenderSpy = vi.spyOn(h.app, "render");
      staticRenderSpy.mockClear();
      onChange.mockClear();
      Keyboard.withModifierKeys({ alt: true }, () => {
        mouse.moveTo(230, 195);
        mouse.moveTo(250, 210);
      });
      expect(appRenderSpy).not.toHaveBeenCalled();
      expect(staticRenderSpy).toHaveBeenCalledTimes(2);
      expect(onChange).toHaveBeenCalledTimes(2);
      appRenderSpy.mockRestore();

      mouse.upAt(250, 210);
      staticRenderSpy.mockRestore();

      // (b) Host onDuplicate vetoes duplication after calling updateScene({ elements })
      const vetoOnChange = vi.fn();
      let vetoTriggered = false;
      await render(
        React.createElement(Excalidraw, {
          handleKeyboardGlobally: true,
          onChange: vetoOnChange,
          onDuplicate: (_nextElements, prevElements) => {
            vetoTriggered = true;
            const win =
              GlobalTestState.interactiveCanvas.ownerDocument.defaultView!;
            const marker = API.createElement({
              type: "rectangle",
              id: "veto-host-marker",
              x: 450,
              y: 350,
              width: 30,
              height: 30,
            });
            win.h.app.api.updateScene({
              elements: [...prevElements, marker],
            });
            return [...prevElements];
          },
        }),
      );

      const ownerWindow2 =
        GlobalTestState.interactiveCanvas.ownerDocument.defaultView!;
      const h2 = ownerWindow2.h;
      await waitFor(() => {
        expect(h2.state.width).toBe(800);
        expect(h2.state.height).toBe(600);
      });

      const rect2 = API.createElement({
        type: "rectangle",
        id: "mid-drag-veto-rect",
        x: 100,
        y: 100,
        width: 120,
        height: 80,
      });
      API.setElements([rect2]);
      API.setSelectedElements([rect2]);

      const staticRenderSpy2 = vi.spyOn(StaticScene, "renderStaticScene");
      const mouse2 = new Pointer("mouse");

      mouse2.downAt(150, 140);
      mouse2.moveTo(170, 150);
      expect(h2.state.selectedElementsAreBeingDragged).toBe(true);

      staticRenderSpy2.mockClear();
      vetoOnChange.mockClear();
      Keyboard.withModifierKeys({ alt: true }, () => {
        mouse2.moveTo(220, 190);
      });

      expect(vetoTriggered).toBe(true);
      // Both the dragged original position and host marker MUST render and emit onChange
      expect(staticRenderSpy2).toHaveBeenCalled();
      expect(
        staticRenderSpy2.mock.calls.some(([config]) =>
          config.elementsMap.has("veto-host-marker"),
        ),
      ).toBe(true);
      expect(vetoOnChange).toHaveBeenCalled();

      mouse2.upAt(220, 190);
    });

    it("activates the direct canvas fast path on fractional devicePixelRatio with odd viewport dimensions (Windows 125%/150% DPI)", async () => {
      mockBoundingClientRect({
        width: 801,
        height: 601,
        x: 0,
        left: 0,
        y: 0,
        top: 0,
        right: 801,
        bottom: 601,
      });

      const onChange = vi.fn();
      await render(
        React.createElement(Excalidraw, {
          handleKeyboardGlobally: true,
          onChange,
        }),
      );

      const ownerWindow =
        GlobalTestState.interactiveCanvas.ownerDocument.defaultView!;
      const { h } = ownerWindow;

      const originalDprDescriptor = Object.getOwnPropertyDescriptor(
        ownerWindow,
        "devicePixelRatio",
      );
      Object.defineProperty(ownerWindow, "devicePixelRatio", {
        configurable: true,
        value: 1.25,
      });

      try {
        act(() => {
          h.setState({ width: 801, height: 601 });
        });

        await waitFor(() => {
          // 801 * 1.25 = 1001.25 -> canvas.width truncates to 1001
          expect(h.app.canvas.width).toBe(1001);
          expect(h.app.canvas.height).toBe(751);
          expect(h.app.interactiveCanvas?.width).toBe(1001);
          expect(h.app.interactiveCanvas?.height).toBe(751);
        });

        const rect = API.createElement({
          type: "rectangle",
          id: "fractional-dpr-rect",
          x: 100,
          y: 100,
          width: 120,
          height: 80,
        });
        API.setElements([rect]);
        API.setSelectedElements([rect]);

        const appRenderSpy = vi.spyOn(h.app, "render");
        const staticRenderSpy = vi.spyOn(StaticScene, "renderStaticScene");
        const interactiveRenderSpy = vi.spyOn(
          InteractiveScene,
          "renderInteractiveScene",
        );

        const mouse = new Pointer("mouse");
        mouse.downAt(150, 140);
        mouse.moveTo(170, 150);
        expect(h.state.selectedElementsAreBeingDragged).toBe(true);

        appRenderSpy.mockClear();
        staticRenderSpy.mockClear();
        interactiveRenderSpy.mockClear();
        onChange.mockClear();

        mouse.moveTo(190, 165);
        mouse.moveTo(210, 180);

        expect(appRenderSpy).not.toHaveBeenCalled();
        expect(staticRenderSpy).toHaveBeenCalledTimes(2);
        expect(interactiveRenderSpy).toHaveBeenCalledTimes(2);
        expect(onChange).toHaveBeenCalledTimes(2);

        mouse.upAt(210, 180);

        // Steady-state resize on fractional DPR also stays on direct canvas fast path
        const moved = h.elements[0];
        mouse.downAt(moved.x + moved.width + 4, moved.y + moved.height + 4);
        mouse.moveTo(moved.x + moved.width + 24, moved.y + moved.height + 24);
        expect(h.state.isResizing).toBe(true);

        appRenderSpy.mockClear();
        staticRenderSpy.mockClear();
        interactiveRenderSpy.mockClear();
        onChange.mockClear();

        mouse.moveTo(moved.x + moved.width + 44, moved.y + moved.height + 44);
        mouse.moveTo(moved.x + moved.width + 64, moved.y + moved.height + 64);

        expect(appRenderSpy).not.toHaveBeenCalled();
        expect(staticRenderSpy).toHaveBeenCalledTimes(2);
        expect(interactiveRenderSpy).toHaveBeenCalledTimes(2);
        expect(onChange).toHaveBeenCalledTimes(2);

        mouse.upAt(moved.x + moved.width + 64, moved.y + moved.height + 64);
      } finally {
        if (originalDprDescriptor) {
          Object.defineProperty(
            ownerWindow,
            "devicePixelRatio",
            originalDprDescriptor,
          );
        } else {
          Reflect.deleteProperty(ownerWindow, "devicePixelRatio");
        }
      }
    });

    it("does not poison dark-mode selectionColor under React.StrictMode mount", async () => {
      mockBoundingClientRect({
        width: 800,
        height: 600,
        x: 0,
        left: 0,
        y: 0,
        top: 0,
        right: 800,
        bottom: 600,
      });

      const getSelectionColorSpy = vi
        .spyOn(RendererHelpers, "getSelectionColor")
        .mockImplementation((el) =>
          el?.classList.contains("theme--dark") ? "#b4b0ff" : "#6965db",
        );
      const interactiveRenderSpy = vi.spyOn(
        InteractiveScene,
        "renderInteractiveScene",
      );

      await render(
        React.createElement(
          React.StrictMode,
          null,
          React.createElement(Excalidraw, {
            theme: "dark",
            handleKeyboardGlobally: true,
          }),
        ),
      );

      const ownerWindow =
        GlobalTestState.interactiveCanvas.ownerDocument.defaultView!;
      const { h } = ownerWindow;

      await waitFor(() => {
        expect(h.state.theme).toBe("dark");
        expect(h.state.isLoading).toBe(false);
        expect(
          GlobalTestState.interactiveCanvas
            .closest(".excalidraw")
            ?.classList.contains("theme--dark"),
        ).toBe(true);
      });

      const lastInteractiveCall =
        interactiveRenderSpy.mock.calls[
          interactiveRenderSpy.mock.calls.length - 1
        ];
      expect(lastInteractiveCall?.[0].renderConfig.selectionColor).toBe(
        "#b4b0ff",
      );
      expect(getSelectionColorSpy).toHaveBeenCalled();
    });

    it("renders snapLines directly without App.render during snap-on drag, notifies AppStateObserver once per transition, and clears snapLines on pointerUp", async () => {
      mockBoundingClientRect({
        width: 800,
        height: 600,
        x: 0,
        left: 0,
        y: 0,
        top: 0,
        right: 800,
        bottom: 600,
      });

      const onChange = vi.fn();
      await render(
        React.createElement(Excalidraw, {
          handleKeyboardGlobally: true,
          onChange,
        }),
      );

      const ownerWindow =
        GlobalTestState.interactiveCanvas.ownerDocument.defaultView!;
      const { h } = ownerWindow;

      await waitFor(() => {
        expect(h.state.width).toBe(800);
        expect(h.state.height).toBe(600);
      });

      const dragged = API.createElement({
        type: "rectangle",
        id: "direct-snap-dragged",
        x: 60,
        y: 60,
        width: 80,
        height: 60,
      });
      const targetA = API.createElement({
        type: "rectangle",
        id: "direct-snap-target-a",
        x: 200,
        y: 260,
        width: 80,
        height: 60,
      });
      const targetB = API.createElement({
        type: "rectangle",
        id: "direct-snap-target-b",
        x: 340,
        y: 260,
        width: 80,
        height: 60,
      });
      API.setElements([dragged, targetA, targetB]);
      API.setSelectedElements([dragged]);
      act(() => {
        h.setState({
          objectsSnapModeEnabled: true,
        });
      });

      const observedKeySnapCounts: number[] = [];
      const observedSelectorSnapCounts: number[] = [];
      const unsubscribeKey = h.app.api.onStateChange("snapLines", (lines) => {
        observedKeySnapCounts.push(lines.length);
      });
      const unsubscribeSelector = h.app.api.onStateChange(
        (state) => state.snapLines.length,
        (count) => {
          observedSelectorSnapCounts.push(count);
        },
      );

      const appRenderSpy = vi.spyOn(h.app, "render");
      const interactiveRenderSpy = vi.spyOn(
        InteractiveScene,
        "renderInteractiveScene",
      );

      try {
        const mouse = new Pointer("mouse");

        // Grab center of `dragged` (100, 90) and initiate drag
        mouse.downAt(100, 90);
        mouse.moveTo(120, 90);
        expect(h.state.selectedElementsAreBeingDragged).toBe(true);

        appRenderSpy.mockClear();
        interactiveRenderSpy.mockClear();
        onChange.mockClear();
        observedKeySnapCounts.length = 0;
        observedSelectorSnapCounts.length = 0;

        // Move onto targetA's left edge (x = 200 -> dx = 140 -> pointer x = 240)
        mouse.moveTo(240, 90);
        expect(appRenderSpy).not.toHaveBeenCalled();
        const snapLinesA = h.app.api.getAppState().snapLines;
        expect(snapLinesA.length).toBeGreaterThan(0);
        expect(
          interactiveRenderSpy.mock.calls[
            interactiveRenderSpy.mock.calls.length - 1
          ]?.[0].appState.snapLines,
        ).toBe(snapLinesA);
        expect(
          onChange.mock.calls[onChange.mock.calls.length - 1]?.[1].snapLines,
        ).toBe(snapLinesA);
        expect(observedKeySnapCounts).toEqual([snapLinesA.length]);
        expect(observedSelectorSnapCounts).toEqual([snapLinesA.length]);

        // Move to an unsnapped gap between targetA and targetB (x = 270 -> pointer x = 310)
        mouse.moveTo(310, 90);
        expect(appRenderSpy).not.toHaveBeenCalled();
        expect(h.app.api.getAppState().snapLines).toEqual([]);
        expect(
          interactiveRenderSpy.mock.calls[
            interactiveRenderSpy.mock.calls.length - 1
          ]?.[0].appState.snapLines,
        ).toEqual([]);
        expect(observedKeySnapCounts).toEqual([snapLinesA.length, 0]);
        expect(observedSelectorSnapCounts).toEqual([snapLinesA.length, 0]);

        // Move onto targetB's left edge (x = 340 -> dx = 280 -> pointer x = 380)
        mouse.moveTo(380, 90);
        expect(appRenderSpy).not.toHaveBeenCalled();
        const snapLinesB = h.app.api.getAppState().snapLines;
        expect(snapLinesB.length).toBeGreaterThan(0);
        expect(
          interactiveRenderSpy.mock.calls[
            interactiveRenderSpy.mock.calls.length - 1
          ]?.[0].appState.snapLines,
        ).toBe(snapLinesB);
        expect(observedKeySnapCounts).toEqual([
          snapLinesA.length,
          0,
          snapLinesB.length,
        ]);
        expect(observedSelectorSnapCounts).toEqual([
          snapLinesA.length,
          0,
          snapLinesB.length,
        ]);

        // Release pointer while snapLines are visibly rendered -> must erase on InteractiveCanvas
        // and fire AppStateObserver exactly once with []
        interactiveRenderSpy.mockClear();
        mouse.upAt(380, 90);
        expect(h.app.api.getAppState().snapLines).toEqual([]);
        expect(h.state.snapLines).toEqual([]);
        expect(interactiveRenderSpy).toHaveBeenCalled();
        expect(
          interactiveRenderSpy.mock.calls[
            interactiveRenderSpy.mock.calls.length - 1
          ]?.[0].appState.snapLines,
        ).toEqual([]);
        expect(observedKeySnapCounts).toEqual([
          snapLinesA.length,
          0,
          snapLinesB.length,
          0,
        ]);
        expect(observedSelectorSnapCounts).toEqual([
          snapLinesA.length,
          0,
          snapLinesB.length,
          0,
        ]);
      } finally {
        unsubscribeKey();
        unsubscribeSelector();
      }
    });

    it("keeps direct frameToHighlight and snapLines off React on frame crossing, and flushes without duplicating observer notifications on a mid-drag React commit", async () => {
      mockBoundingClientRect({
        width: 800,
        height: 600,
        x: 0,
        left: 0,
        y: 0,
        top: 0,
        right: 800,
        bottom: 600,
      });

      await render(
        React.createElement(Excalidraw, {
          handleKeyboardGlobally: true,
        }),
      );

      const ownerWindow =
        GlobalTestState.interactiveCanvas.ownerDocument.defaultView!;
      const { h } = ownerWindow;

      await waitFor(() => {
        expect(h.state.width).toBe(800);
        expect(h.state.height).toBe(600);
      });

      const dragged = API.createElement({
        type: "rectangle",
        id: "direct-snap-frame-dragged",
        x: 40,
        y: 40,
        width: 80,
        height: 60,
      });
      // X-axis alignment ref (left edge x = 240) and Y-axis alignment ref (top edge y = 150).
      // Frame top border sits at y = 200 (10px clear of dragged edges y = 150/180/210)
      // and X edges at 170/290/410 (10px clear of dragged edges x = 240/280/320).
      const alignRefX = API.createElement({
        type: "rectangle",
        id: "direct-snap-frame-ref-x",
        x: 240,
        y: 450,
        width: 80,
        height: 60,
      });
      const alignRefY = API.createElement({
        type: "rectangle",
        id: "direct-snap-frame-ref-y",
        x: 520,
        y: 150,
        width: 80,
        height: 60,
      });
      const frame = API.createElement({
        type: "frame",
        id: "direct-snap-target-frame",
        x: 170,
        y: 200,
        width: 240,
        height: 200,
      });
      API.setElements([frame, alignRefX, alignRefY, dragged]);
      API.setSelectedElements([dragged]);
      act(() => {
        h.setState({
          objectsSnapModeEnabled: true,
        });
      });

      const observedSnapTransitions: number[] = [];
      const observedFrameTransitions: (string | null)[] = [];
      const unsubscribeSnap = h.app.api.onStateChange("snapLines", (lines) => {
        observedSnapTransitions.push(lines.length);
      });
      const unsubscribeFrame = h.app.api.onStateChange(
        "frameToHighlight",
        (highlighted) => {
          observedFrameTransitions.push(highlighted?.id ?? null);
        },
      );
      const appRenderSpy = vi.spyOn(h.app, "render");
      const staticRenderSpy = vi.spyOn(StaticScene, "renderStaticScene");
      const interactiveRenderSpy = vi.spyOn(
        InteractiveScene,
        "renderInteractiveScene",
      );

      try {
        const mouse = new Pointer("mouse");
        // Grab dragged near bottom center (80, 88) -> offset (+40, +48) from (40, 40)
        mouse.downAt(80, 88);
        mouse.moveTo(100, 88);
        expect(h.state.selectedElementsAreBeingDragged).toBe(true);

        appRenderSpy.mockClear();
        staticRenderSpy.mockClear();
        interactiveRenderSpy.mockClear();
        observedSnapTransitions.length = 0;
        observedFrameTransitions.length = 0;

        // Move A: pointer at (280, 198) -> outside frame (y < 200), snapped on BOTH X (240) and Y (150)
        mouse.moveTo(280, 198);
        expect(appRenderSpy).not.toHaveBeenCalled();
        expect(h.state.frameToHighlight).toBeNull();
        const directLines = h.app.api.getAppState().snapLines;
        expect(directLines.length).toBeGreaterThanOrEqual(2);
        expect(observedSnapTransitions).toEqual([directLines.length]);
        expect(observedFrameTransitions).toEqual([]);

        // Move B: pointer crosses frame top border into (280, 203), within SNAP_DISTANCE=8
        // of y=150 so dragged stays snapped at exact (240, 150) with byte-identical snapLines.
        // frameToHighlight now routes directly to both canvases with 0 App.render() calls
        // and notifies frameToHighlight once without re-firing snapLines observer.
        mouse.moveTo(280, 203);
        expect(appRenderSpy).not.toHaveBeenCalled();
        expect(h.state.frameToHighlight).toBeNull();
        expect(h.app.api.getAppState().frameToHighlight?.id).toBe(frame.id);
        expect(h.app.api.getAppState().snapLines).toBe(directLines);
        expect(
          staticRenderSpy.mock.calls[staticRenderSpy.mock.calls.length - 1]?.[0]
            .appState.frameToHighlight?.id,
        ).toBe(frame.id);
        expect(
          interactiveRenderSpy.mock.calls[
            interactiveRenderSpy.mock.calls.length - 1
          ]?.[0].appState.frameToHighlight?.id,
        ).toBe(frame.id);
        expect(
          interactiveRenderSpy.mock.calls[
            interactiveRenderSpy.mock.calls.length - 1
          ]?.[0].appState.snapLines,
        ).toBe(directLines);
        expect(observedSnapTransitions).toEqual([directLines.length]);
        expect(observedFrameTransitions).toEqual([frame.id]);

        // Unrelated mid-drag React commit (theme toggle) must preserve both direct overrides
        // on rendered canvases without duplicating either observer notification.
        act(() => {
          h.app.api.updateScene({ appState: { theme: THEME.DARK } });
        });
        expect(h.app.api.getAppState().frameToHighlight?.id).toBe(frame.id);
        expect(h.app.api.getAppState().snapLines).toBe(directLines);
        expect(
          staticRenderSpy.mock.calls[staticRenderSpy.mock.calls.length - 1]?.[0]
            .appState.frameToHighlight?.id,
        ).toBe(frame.id);
        expect(
          interactiveRenderSpy.mock.calls[
            interactiveRenderSpy.mock.calls.length - 1
          ]?.[0].appState.snapLines,
        ).toBe(directLines);
        expect(observedSnapTransitions).toEqual([directLines.length]);
        expect(observedFrameTransitions).toEqual([frame.id]);

        // pointerUp must commit frame membership from the direct frameToHighlight,
        // repaint both canvases with null highlight, and notify each observer once.
        mouse.upAt(280, 203);
        expect(h.app.api.getAppState().snapLines).toEqual([]);
        expect(h.state.snapLines).toEqual([]);
        expect(h.app.api.getAppState().frameToHighlight).toBeNull();
        expect(h.state.frameToHighlight).toBeNull();
        expect(h.elements.find((el) => el.id === dragged.id)?.frameId).toBe(
          frame.id,
        );
        expect(
          staticRenderSpy.mock.calls[staticRenderSpy.mock.calls.length - 1]?.[0]
            .appState.frameToHighlight,
        ).toBeNull();
        expect(
          interactiveRenderSpy.mock.calls[
            interactiveRenderSpy.mock.calls.length - 1
          ]?.[0].appState.frameToHighlight,
        ).toBeNull();
        expect(observedSnapTransitions).toEqual([directLines.length, 0]);
        expect(observedFrameTransitions).toEqual([frame.id, null]);
      } finally {
        unsubscribeSnap();
        unsubscribeFrame();
      }
    });

    it("handles host gesture abort via updateScene cleanly across non-empty, stale-state, and empty directSnapLines", async () => {
      mockBoundingClientRect({
        width: 800,
        height: 600,
        x: 0,
        left: 0,
        y: 0,
        top: 0,
        right: 800,
        bottom: 600,
      });

      const onChange = vi.fn();
      await render(
        React.createElement(Excalidraw, {
          handleKeyboardGlobally: true,
          onChange,
        }),
      );

      const ownerWindow =
        GlobalTestState.interactiveCanvas.ownerDocument.defaultView!;
      const { h } = ownerWindow;

      await waitFor(() => {
        expect(h.state.width).toBe(800);
        expect(h.state.height).toBe(600);
      });

      const dragged = API.createElement({
        type: "rectangle",
        id: "abort-snap-dragged",
        x: 60,
        y: 60,
        width: 80,
        height: 60,
      });
      const targetA = API.createElement({
        type: "rectangle",
        id: "abort-snap-target-a",
        x: 200,
        y: 260,
        width: 80,
        height: 60,
      });
      API.setElements([dragged, targetA]);
      API.setSelectedElements([dragged]);
      act(() => {
        h.setState({ objectsSnapModeEnabled: true });
      });

      const observedSnapCounts: number[] = [];
      const observedArrayCounts: number[] = [];
      const unrelatedScrollCalls = vi.fn();
      const unsubKey = h.app.api.onStateChange("snapLines", (lines) => {
        observedSnapCounts.push(lines.length);
      });
      const unsubArray = h.app.api.onStateChange(
        ["snapLines", "theme"],
        (s) => {
          observedArrayCounts.push(s.snapLines.length);
        },
      );
      const unsubScroll = h.app.api.onStateChange(
        ["scrollX", "scrollY", "zoom", "width", "height"],
        unrelatedScrollCalls,
      );

      const interactiveRenderSpy = vi.spyOn(
        InteractiveScene,
        "renderInteractiveScene",
      );

      try {
        // Case A: Non-empty directSnapLines aborted by host updateScene({ selectedElementsAreBeingDragged: false })
        const mouse = new Pointer("mouse");
        mouse.downAt(100, 90);
        mouse.moveTo(120, 90);
        expect(h.state.selectedElementsAreBeingDragged).toBe(true);

        observedSnapCounts.length = 0;
        observedArrayCounts.length = 0;
        unrelatedScrollCalls.mockClear();

        mouse.moveTo(240, 90);
        const snapLenA = h.app.api.getAppState().snapLines.length;
        expect(snapLenA).toBeGreaterThan(0);
        expect(observedSnapCounts).toEqual([snapLenA]);
        expect(observedArrayCounts).toEqual([snapLenA]);
        expect(unrelatedScrollCalls).not.toHaveBeenCalled();

        interactiveRenderSpy.mockClear();
        act(() => {
          h.app.api.updateScene({
            appState: { selectedElementsAreBeingDragged: false },
          });
        });

        expect(h.state.snapLines).toEqual([]);
        expect(h.app.api.getAppState().snapLines).toEqual([]);
        expect(interactiveRenderSpy).toHaveBeenCalled();
        expect(
          interactiveRenderSpy.mock.calls[
            interactiveRenderSpy.mock.calls.length - 1
          ]?.[0].appState.snapLines,
        ).toEqual([]);
        expect(observedSnapCounts).toEqual([snapLenA, 0]);
        expect(observedArrayCounts).toEqual([snapLenA, 0]);
        mouse.upAt(240, 90);

        // Case B: Empty directSnapLines over non-empty React state.snapLines (from Move 1)
        // Aborting via updateScene must NOT resurrect stale state.snapLines or double-notify [].
        const draggedB = API.createElement({
          type: "rectangle",
          id: "abort-snap-dragged-b",
          x: 60,
          y: 60,
          width: 80,
          height: 60,
        });
        API.setElements([draggedB, targetA]);
        API.setSelectedElements([draggedB]);

        observedSnapCounts.length = 0;
        onChange.mockClear();

        mouse.downAt(100, 90);
        // Move 1 jumps directly onto targetA (x = 200), committing non-empty state.snapLines
        mouse.moveTo(240, 90);
        expect(h.state.selectedElementsAreBeingDragged).toBe(true);
        expect(h.state.snapLines.length).toBeGreaterThan(0);
        const move1SnapLen = h.state.snapLines.length;

        // Direct Move 2 moves into unsnapped gap -> directSnapLines = [] while state.snapLines is still non-empty
        mouse.moveTo(310, 90);
        expect(h.app.api.getAppState().snapLines).toEqual([]);
        expect(h.state.snapLines.length).toBe(move1SnapLen);
        expect(observedSnapCounts).toEqual([move1SnapLen, 0]);

        onChange.mockClear();
        act(() => {
          h.app.api.updateScene({
            appState: { selectedElementsAreBeingDragged: false },
          });
        });

        expect(h.state.snapLines).toEqual([]);
        expect(h.app.api.getAppState().snapLines).toEqual([]);
        // Zero resurrected non-empty snapLines in observer or onChange, and zero duplicate []
        expect(observedSnapCounts).toEqual([move1SnapLen, 0]);
        for (const call of onChange.mock.calls) {
          expect(call[1].snapLines).toEqual([]);
        }
        mouse.upAt(310, 90);

        // Case C: Empty directSnapLines over empty React state.snapLines (direct [] -> A -> [])
        // Aborting via updateScene must NOT emit a duplicate [] notification.
        const draggedC = API.createElement({
          type: "rectangle",
          id: "abort-snap-dragged-c",
          x: 60,
          y: 60,
          width: 80,
          height: 60,
        });
        API.setElements([draggedC, targetA]);
        API.setSelectedElements([draggedC]);

        mouse.downAt(100, 90);
        mouse.moveTo(120, 90);
        expect(h.state.snapLines).toEqual([]);

        observedSnapCounts.length = 0;
        mouse.moveTo(240, 90);
        const snapLenC = h.app.api.getAppState().snapLines.length;
        expect(snapLenC).toBeGreaterThan(0);
        mouse.moveTo(310, 90);
        expect(h.app.api.getAppState().snapLines).toEqual([]);
        expect(observedSnapCounts).toEqual([snapLenC, 0]);

        act(() => {
          h.app.api.updateScene({
            appState: { selectedElementsAreBeingDragged: false },
          });
        });
        expect(h.state.snapLines).toEqual([]);
        expect(observedSnapCounts).toEqual([snapLenC, 0]);
        mouse.upAt(310, 90);
      } finally {
        unsubKey();
        unsubArray();
        unsubScroll();
      }
    });

    it("clears directSnapLines without duplicate notifications or stale resurrection when props.viewModeEnabled flips mid-drag", async () => {
      mockBoundingClientRect({
        width: 800,
        height: 600,
        x: 0,
        left: 0,
        y: 0,
        top: 0,
        right: 800,
        bottom: 600,
      });

      const onChange = vi.fn();
      const { rerender } = await render(
        React.createElement(Excalidraw, {
          handleKeyboardGlobally: true,
          viewModeEnabled: false,
          onChange,
        }),
      );

      const ownerWindow =
        GlobalTestState.interactiveCanvas.ownerDocument.defaultView!;
      const { h } = ownerWindow;

      await waitFor(() => {
        expect(h.state.width).toBe(800);
        expect(h.state.height).toBe(600);
      });

      const dragged = API.createElement({
        type: "rectangle",
        id: "viewmode-snap-dragged",
        x: 60,
        y: 60,
        width: 80,
        height: 60,
      });
      const targetA = API.createElement({
        type: "rectangle",
        id: "viewmode-snap-target-a",
        x: 200,
        y: 260,
        width: 80,
        height: 60,
      });
      API.setElements([dragged, targetA]);
      API.setSelectedElements([dragged]);
      act(() => {
        h.setState({ objectsSnapModeEnabled: true });
      });

      const observedSnapCounts: number[] = [];
      const unsub = h.app.api.onStateChange("snapLines", (lines) => {
        observedSnapCounts.push(lines.length);
      });
      const interactiveRenderSpy = vi.spyOn(
        InteractiveScene,
        "renderInteractiveScene",
      );

      try {
        // Sub-case 4a: state.snapLines = [], directSnapLines = non-empty -> viewModeEnabled flips true
        const mouse = new Pointer("mouse");
        mouse.downAt(100, 90);
        mouse.moveTo(120, 90);
        expect(h.state.selectedElementsAreBeingDragged).toBe(true);
        expect(h.state.snapLines).toEqual([]);

        observedSnapCounts.length = 0;
        mouse.moveTo(240, 90);
        const snapLen = h.app.api.getAppState().snapLines.length;
        expect(snapLen).toBeGreaterThan(0);
        expect(observedSnapCounts).toEqual([snapLen]);

        interactiveRenderSpy.mockClear();
        rerender(
          React.createElement(Excalidraw, {
            handleKeyboardGlobally: true,
            viewModeEnabled: true,
            onChange,
          }),
        );

        expect(h.state.snapLines).toEqual([]);
        expect(h.app.api.getAppState().snapLines).toEqual([]);
        expect(
          interactiveRenderSpy.mock.calls[
            interactiveRenderSpy.mock.calls.length - 1
          ]?.[0].appState.snapLines,
        ).toEqual([]);
        // Must notify [] exactly once (no Commit-1 + Commit-2 duplicate [])
        expect(observedSnapCounts).toEqual([snapLen, 0]);
        mouse.upAt(240, 90);

        // Sub-case 4b: state.snapLines = A0 (non-empty from Move 1), directSnapLines = [] (unsnapped gap)
        // -> viewModeEnabled flips true must NOT resurrect A0 in observer or onChange
        rerender(
          React.createElement(Excalidraw, {
            handleKeyboardGlobally: true,
            viewModeEnabled: false,
            onChange,
          }),
        );
        const dragged2 = API.createElement({
          type: "rectangle",
          id: "viewmode-snap-dragged-2",
          x: 60,
          y: 60,
          width: 80,
          height: 60,
        });
        API.setElements([dragged2, targetA]);
        API.setSelectedElements([dragged2]);

        observedSnapCounts.length = 0;
        mouse.downAt(100, 90);
        mouse.moveTo(240, 90);
        const move1Len = h.state.snapLines.length;
        expect(move1Len).toBeGreaterThan(0);

        mouse.moveTo(310, 90);
        expect(h.app.api.getAppState().snapLines).toEqual([]);
        expect(observedSnapCounts).toEqual([move1Len, 0]);

        onChange.mockClear();
        rerender(
          React.createElement(Excalidraw, {
            handleKeyboardGlobally: true,
            viewModeEnabled: true,
            onChange,
          }),
        );

        expect(h.state.snapLines).toEqual([]);
        expect(h.app.api.getAppState().snapLines).toEqual([]);
        expect(observedSnapCounts).toEqual([move1Len, 0]);
        for (const call of onChange.mock.calls) {
          expect(call[1].snapLines).toEqual([]);
        }
        mouse.upAt(310, 90);
      } finally {
        unsub();
      }
    });

    it("keeps snapLines observers and canvas clean when viewModeEnabled flips while a throttled rAF pointermove is pending", async () => {
      mockBoundingClientRect({
        width: 800,
        height: 600,
        x: 0,
        left: 0,
        y: 0,
        top: 0,
        right: 800,
        bottom: 600,
      });

      const onChange = vi.fn();
      const { rerender } = await render(
        React.createElement(Excalidraw, {
          handleKeyboardGlobally: true,
          viewModeEnabled: false,
          onChange,
        }),
      );

      const ownerWindow =
        GlobalTestState.interactiveCanvas.ownerDocument.defaultView!;
      const { h } = ownerWindow;

      await waitFor(() => {
        expect(h.state.width).toBe(800);
        expect(h.state.height).toBe(600);
      });

      const targetA = API.createElement({
        type: "rectangle",
        id: "raf-abort-target-a",
        x: 200,
        y: 260,
        width: 80,
        height: 60,
      });

      const observedSnapCounts: number[] = [];
      const unsub = h.app.api.onStateChange("snapLines", (lines) => {
        observedSnapCounts.push(lines.length);
      });

      let deferMove = false;
      let deferredMoveCount = 0;
      let flushedMoveCount = 0;
      const throttleSpy = vi
        .spyOn(ReactUtils, "withBatchedUpdatesThrottled")
        .mockImplementation(((fn: (event?: unknown) => void) => {
          let lastArgs: [unknown] | null = null;
          const ret = ((event: unknown) => {
            if (deferMove) {
              lastArgs = [event];
              deferredMoveCount++;
              return;
            }
            ReactUtils.withBatchedUpdates(fn)(event);
          }) as ((event: unknown) => void) & {
            flush: () => void;
            cancel: () => void;
          };
          ret.flush = () => {
            if (lastArgs) {
              const args = lastArgs;
              lastArgs = null;
              flushedMoveCount++;
              ReactUtils.withBatchedUpdates(fn)(args[0]);
            }
          };
          ret.cancel = () => {
            lastArgs = null;
          };
          return ret;
        }) as typeof ReactUtils.withBatchedUpdatesThrottled);

      try {
        const mouse = new Pointer("mouse");

        // Failure Mode 1a: Move 1 commits non-empty state.snapLines = A0; Move 2 (unsnapped)
        // is deferred in throttleRAF; viewModeEnabled flips true -> must emit [A0.length, 0]
        // with zero A0 resurrection in observer or onChange.
        const dragged1a = API.createElement({
          type: "rectangle",
          id: "raf-abort-dragged-1a",
          x: 60,
          y: 60,
          width: 80,
          height: 60,
        });
        API.setElements([dragged1a, targetA]);
        API.setSelectedElements([dragged1a]);
        act(() => {
          h.setState({ objectsSnapModeEnabled: true });
        });

        observedSnapCounts.length = 0;
        mouse.downAt(100, 90);
        mouse.moveTo(240, 90);
        const len1a = h.state.snapLines.length;
        expect(len1a).toBeGreaterThan(0);
        expect(observedSnapCounts).toEqual([len1a]);

        deferMove = true;
        deferredMoveCount = 0;
        flushedMoveCount = 0;
        mouse.moveTo(310, 90);
        expect(deferredMoveCount).toBeGreaterThanOrEqual(1);

        onChange.mockClear();
        rerender(
          React.createElement(Excalidraw, {
            handleKeyboardGlobally: true,
            viewModeEnabled: true,
            onChange,
          }),
        );
        deferMove = false;

        expect(flushedMoveCount).toBe(1);
        expect(h.state.snapLines).toEqual([]);
        expect(h.app.api.getAppState().snapLines).toEqual([]);
        expect(observedSnapCounts).toEqual([len1a, 0]);
        mouse.upAt(310, 90);

        // Failure Mode 1b: Move 1 unsnapped (state=E0); Move 2 snaps to A1 in deferred throttleRAF;
        // viewModeEnabled flips true -> must emit zero spurious [] notifications.
        rerender(
          React.createElement(Excalidraw, {
            handleKeyboardGlobally: true,
            viewModeEnabled: false,
            onChange,
          }),
        );
        const dragged1b = API.createElement({
          type: "rectangle",
          id: "raf-abort-dragged-1b",
          x: 60,
          y: 60,
          width: 80,
          height: 60,
        });
        API.setElements([dragged1b, targetA]);
        API.setSelectedElements([dragged1b]);

        mouse.downAt(100, 90);
        mouse.moveTo(120, 90);
        expect(h.state.snapLines).toEqual([]);

        observedSnapCounts.length = 0;
        deferMove = true;
        deferredMoveCount = 0;
        flushedMoveCount = 0;
        mouse.moveTo(240, 90);
        expect(deferredMoveCount).toBeGreaterThanOrEqual(1);

        rerender(
          React.createElement(Excalidraw, {
            handleKeyboardGlobally: true,
            viewModeEnabled: true,
            onChange,
          }),
        );
        deferMove = false;

        expect(flushedMoveCount).toBe(1);
        expect(h.state.snapLines).toEqual([]);
        expect(h.app.api.getAppState().snapLines).toEqual([]);
        expect(observedSnapCounts).toEqual([]);
        mouse.upAt(240, 90);

        // Failure Mode 1c: Move 1 unsnapped (E0), Direct Move 2 snapped (A1), Direct Move 3
        // unsnapped (directSnapLines = E1 = []), Move 4 snapped (A2) deferred in throttleRAF;
        // viewModeEnabled flips true -> must stay [A1.length, 0] with zero duplicate [].
        rerender(
          React.createElement(Excalidraw, {
            handleKeyboardGlobally: true,
            viewModeEnabled: false,
            onChange,
          }),
        );
        const dragged1c = API.createElement({
          type: "rectangle",
          id: "raf-abort-dragged-1c",
          x: 60,
          y: 60,
          width: 80,
          height: 60,
        });
        API.setElements([dragged1c, targetA]);
        API.setSelectedElements([dragged1c]);

        mouse.downAt(100, 90);
        mouse.moveTo(120, 90);
        observedSnapCounts.length = 0;

        mouse.moveTo(240, 90);
        const len1c = h.app.api.getAppState().snapLines.length;
        expect(len1c).toBeGreaterThan(0);
        mouse.moveTo(310, 90);
        expect(h.app.api.getAppState().snapLines).toEqual([]);
        expect(observedSnapCounts).toEqual([len1c, 0]);

        deferMove = true;
        deferredMoveCount = 0;
        flushedMoveCount = 0;
        mouse.moveTo(240, 90);
        expect(deferredMoveCount).toBeGreaterThanOrEqual(1);

        rerender(
          React.createElement(Excalidraw, {
            handleKeyboardGlobally: true,
            viewModeEnabled: true,
            onChange,
          }),
        );
        deferMove = false;

        expect(flushedMoveCount).toBe(1);
        expect(h.state.snapLines).toEqual([]);
        expect(h.app.api.getAppState().snapLines).toEqual([]);
        expect(observedSnapCounts).toEqual([len1c, 0]);
        mouse.upAt(240, 90);
      } finally {
        throttleSpy.mockRestore();
        unsub();
      }
    });
  });

  describe("Drag Shot 2 hit-testing & getTopLayerFrameAtSceneCoords parity", () => {
    it("Scene.getNonDeletedIframeLikes tracks iframes and embeddables in z-order, skips deleted, and clears on destroy", () => {
      const rect = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 100,
        height: 100,
      });
      const iframe1 = newIframeElement({
        type: "iframe",
        x: 10,
        y: 10,
        width: 120,
        height: 80,
      });
      const deletedEmbeddable = {
        ...newEmbeddableElement({
          type: "embeddable",
          x: 20,
          y: 20,
          width: 120,
          height: 80,
        }),
        isDeleted: true,
      };
      const embeddable2 = newEmbeddableElement({
        type: "embeddable",
        x: 30,
        y: 30,
        width: 120,
        height: 80,
      });
      const frame = newFrameElement({
        x: 0,
        y: 0,
        width: 300,
        height: 300,
      });

      const scene = new Scene([
        rect,
        iframe1,
        deletedEmbeddable,
        frame,
        embeddable2,
      ]);

      expect(scene.getNonDeletedIframeLikes().map((el) => el.id)).toEqual([
        iframe1.id,
        embeddable2.id,
      ]);

      scene.replaceAllElements([rect, frame]);
      expect(scene.getNonDeletedIframeLikes()).toEqual([]);

      scene.replaceAllElements([embeddable2, iframe1]);
      expect(scene.getNonDeletedIframeLikes().map((el) => el.id)).toEqual([
        embeddable2.id,
        iframe1.id,
      ]);

      scene.destroy();
      expect(scene.getNonDeletedIframeLikes()).toEqual([]);
    });

    it("getTopLayerFrameAtSceneCoords preserves exact parity for iframe z-priority, locked/unlocked upper frames, clipped children, protruding bound text, and rotated/negative bounds", async () => {
      await render(
        React.createElement(Excalidraw, { handleKeyboardGlobally: true }),
      );
      const ownerWindow =
        GlobalTestState.interactiveCanvas.ownerDocument.defaultView!;
      const { h } = ownerWindow;

      // Independent reference oracle matching the exact pre-Shot-2 specification
      // (without calling canPossiblyHitElement or top-down Pass 1/Pass 2).
      const referenceHitElement = (
        x: number,
        y: number,
        element: NonDeletedExcalidrawElement,
      ) => {
        const elementsMap = h.app.scene.getNonDeletedElementsMap();
        const threshold = h.app.getElementHitThreshold(element);
        const pt = pointFrom<GlobalPoint>(x, y);
        if (
          h.app.state.selectedElementIds[element.id] &&
          hasBoundingBox([element], h.app.state, h.app.editorInterface) &&
          hitElementBoundingBox(pt, element, elementsMap, threshold)
        ) {
          return true;
        }
        if (hitElementBoundText(pt, element, elementsMap)) {
          return true;
        }
        return hitElementItself({
          point: pt,
          element,
          threshold,
          elementsMap,
          frameNameBound: isFrameLikeElement(element)
            ? h.app.frameNameBoundsCache.get(element)
            : null,
        });
      };

      const referenceGetElementsAtPosition = (
        x: number,
        y: number,
        opts?: {
          includeBoundTextElement?: boolean;
          includeLockedElements?: boolean;
        },
      ) => {
        const iframeLikes: NonDeletedExcalidrawElement[] = [];
        const nonIframes: NonDeletedExcalidrawElement[] = [];
        for (const el of h.app.scene.getNonDeletedElements()) {
          if (
            (!opts?.includeLockedElements && el.locked) ||
            (!opts?.includeBoundTextElement &&
              isTextElement(el) &&
              el.containerId)
          ) {
            continue;
          }
          if (
            !referenceHitElement(x, y, el) ||
            h.app.isClippedByFrameAt(x, y, el)
          ) {
            continue;
          }
          if (isIframeLikeElement(el)) {
            iframeLikes.push(el);
          } else {
            nonIframes.push(el);
          }
        }
        return nonIframes.concat(iframeLikes);
      };

      const referenceGetTopLayerFrameAtSceneCoords = (
        sceneCoords: { x: number; y: number },
        opts?: {
          excludeElementIds?: AppState["selectedElementIds"];
          currentFrameId?: string | null;
        },
      ) => {
        const elementsMap = h.app.scene.getNonDeletedElementsMap();
        const framesUnderCursor = h.app.scene
          .getNonDeletedFramesLikes()
          .filter(
            (frame) =>
              !frame.locked && isCursorInFrame(sceneCoords, frame, elementsMap),
          );
        if (!framesUnderCursor.length) {
          return null;
        }
        const topLayerFrame = framesUnderCursor.at(-1)!;
        const hits = referenceGetElementsAtPosition(
          sceneCoords.x,
          sceneCoords.y,
          { includeLockedElements: true },
        );
        const hitElement = hits.findLast(
          (el) => !opts?.excludeElementIds?.[el.id],
        );
        if (hitElement) {
          if (isFrameLikeElement(hitElement) && !hitElement.locked) {
            return topLayerFrame;
          }
          const hitIndex = h.app.scene.getElementIndex(hitElement.id);
          const topIndex = h.app.scene.getElementIndex(topLayerFrame.id);
          if (hitIndex !== -1 && topIndex !== -1 && hitIndex <= topIndex) {
            return topLayerFrame;
          }
          const currentFrame = opts?.currentFrameId
            ? framesUnderCursor.find((f) => f.id === opts.currentFrameId) ??
              null
            : null;
          if (currentFrame) {
            return currentFrame;
          }
          return hitElement.frameId
            ? framesUnderCursor.find((f) => f.id === hitElement.frameId) ?? null
            : null;
        }
        return topLayerFrame;
      };

      // Construct an adversarial scene containing EVERY edge case:
      // 1) iframe BELOW baseFrame, while a filled rect sits ABOVE baseFrame at same coords
      const iframeBelow = newIframeElement({
        type: "iframe",
        x: 50,
        y: 50,
        width: 120,
        height: 120,
      });
      const baseFrame = newFrameElement({
        x: 0,
        y: 0,
        width: 500,
        height: 400,
        name: "Base Frame",
      });
      const clipOwnerFrame = newFrameElement({
        x: 600,
        y: 0,
        width: 180,
        height: 180,
        name: "Clip Owner",
      });
      // Child of clipOwnerFrame extending into baseFrame — must be clipped outside clipOwnerFrame
      const clippedChild = newElement({
        type: "rectangle",
        x: 350,
        y: 40,
        width: 300,
        height: 80,
        backgroundColor: "#ff0000",
        fillStyle: "solid",
        frameId: clipOwnerFrame.id,
      });
      // Non-iframe covering (90, 90) ABOVE baseFrame (conflicts with iframeBelow)
      const blockerAbove = newElement({
        type: "rectangle",
        x: 60,
        y: 60,
        width: 100,
        height: 100,
        backgroundColor: "#00ff00",
        fillStyle: "solid",
      });
      // Embeddable ABOVE baseFrame at (220, 60)
      const embeddableAbove = newEmbeddableElement({
        type: "embeddable",
        x: 200,
        y: 50,
        width: 90,
        height: 90,
      });
      // Locked frame ABOVE baseFrame (outline at x=300..420, y=200..300)
      const lockedUpperFrame = newFrameElement({
        x: 300,
        y: 200,
        width: 120,
        height: 100,
        locked: true,
        name: "Locked Frame",
      });
      // Unlocked frame ABOVE baseFrame (cursor on its exterior outline tolerance at y=217)
      const unlockedUpperFrame = newFrameElement({
        x: 40,
        y: 220,
        width: 120,
        height: 100,
        name: "Unlocked Frame",
      });
      // Non-frame blocker ABOVE both baseFrame and unlockedUpperFrame at (80, 260)
      // to exercise multi-frame `framesUnderCursor` lookup (`findFrameUnderCursor`).
      const multiFrameBlocker = newElement({
        type: "rectangle",
        x: 60,
        y: 245,
        width: 40,
        height: 30,
        backgroundColor: "#ffaa00",
        fillStyle: "solid",
      });
      // Unselected rotated ellipse to exercise canPossiblyHitElement rotated-ellipse geometry
      const unselectedRotatedEllipse = newElement({
        type: "ellipse",
        x: 110,
        y: 335,
        width: 60,
        height: 36,
        angle: (Math.PI / 5) as Radians,
        backgroundColor: "#00aa88",
        fillStyle: "solid",
      });
      // Container with protruding bound text (text taller than rect) ABOVE baseFrame
      const smallBoxId = "protruding-box";
      const protrudingTextId = "protruding-text";
      const smallBox = newElement({
        type: "rectangle",
        x: 190,
        y: 240,
        width: 60,
        height: 20,
        backgroundColor: "#cccccc",
        fillStyle: "solid",
        boundElements: [{ id: protrudingTextId, type: "text" }],
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      smallBox.id = smallBoxId;
      const protrudingText = newTextElement({
        x: 170,
        y: 205,
        width: 100,
        height: 90,
        text: "Line 1\nLine 2\nLine 3\nLine 4",
        containerId: smallBoxId,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      protrudingText.id = protrudingTextId;

      // Rotated diamond, rotated ellipse, negative-width rect, and freedraw ABOVE baseFrame
      const rotatedDiamond = newElement({
        type: "diamond",
        x: 400,
        y: 310,
        width: 70,
        height: 50,
        angle: (Math.PI / 4) as Radians,
        backgroundColor: "#0000ff",
        fillStyle: "solid",
      });
      const rotatedEllipse = newElement({
        type: "ellipse",
        x: 260,
        y: 310,
        width: 80,
        height: 40,
        angle: (-Math.PI / 3) as Radians,
        backgroundColor: "#ff00ff",
        fillStyle: "solid",
      });
      const negativeRect = newElement({
        type: "rectangle",
        x: 480,
        y: 180,
        width: -60,
        height: -40,
        angle: (Math.PI / 6) as Radians,
        backgroundColor: "#ffff00",
        fillStyle: "solid",
      });
      const freedraw = newFreeDrawElement({
        type: "freedraw",
        x: 10,
        y: 340,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(30, 10),
          pointFrom<LocalPoint>(60, -10),
        ],
        simulatePressure: true,
        strokeWidth: 4,
      });

      // Add 300 filler rectangles outside probe zone to exercise fast AABB rejection
      const fillers: NonDeletedExcalidrawElement[] = [];
      for (let i = 0; i < 300; i++) {
        fillers.push(
          newElement({
            type:
              i % 3 === 0 ? "rectangle" : i % 3 === 1 ? "ellipse" : "diamond",
            x: 1000 + (i % 20) * 80,
            y: 1000 + Math.floor(i / 20) * 80,
            width: 60,
            height: 40,
            angle: (i % 5 === 0 ? 0.4 : 0) as Radians,
            backgroundColor: "#eeeeee",
            fillStyle: "solid",
          }),
        );
      }

      API.setElements([
        iframeBelow,
        baseFrame,
        clipOwnerFrame,
        clippedChild,
        blockerAbove,
        embeddableAbove,
        lockedUpperFrame,
        unlockedUpperFrame,
        multiFrameBlocker,
        unselectedRotatedEllipse,
        smallBox,
        protrudingText,
        rotatedDiamond,
        rotatedEllipse,
        negativeRect,
        freedraw,
        ...fillers,
      ]);

      act(() => {
        h.setState({
          frameRendering: {
            enabled: true,
            name: true,
            outline: true,
            clip: true,
          },
          selectedElementIds: { [rotatedEllipse.id]: true },
        });
      });

      // Explicitly assert the signature edge cases first
      // (a) iframeBelow + blockerAbove at (90, 90): iframeBelow wins tail priority -> index <= baseFrame -> returns baseFrame
      expect(h.app.getTopLayerFrameAtSceneCoords({ x: 90, y: 90 })?.id).toBe(
        baseFrame.id,
      );
      // Excluding iframeBelow exposes blockerAbove -> blocks baseFrame (returns null)
      expect(
        h.app.getTopLayerFrameAtSceneCoords(
          { x: 90, y: 90 },
          { excludeElementIds: { [iframeBelow.id]: true } },
        ),
      ).toBeNull();
      // With currentFrameId = baseFrame.id even when blockerAbove blocks -> returns baseFrame
      expect(
        h.app.getTopLayerFrameAtSceneCoords(
          { x: 90, y: 90 },
          {
            excludeElementIds: { [iframeBelow.id]: true },
            currentFrameId: baseFrame.id,
          },
        )?.id,
      ).toBe(baseFrame.id);

      // (b) embeddableAbove at (240, 90) -> above baseFrame -> blocks baseFrame
      expect(h.app.getTopLayerFrameAtSceneCoords({ x: 240, y: 90 })).toBeNull();

      // (c) lockedUpperFrame outline at (300, 250) -> blocks baseFrame
      expect(
        h.app.getTopLayerFrameAtSceneCoords({ x: 300, y: 250 }),
      ).toBeNull();

      // (c2) unlockedUpperFrame outline just outside its top edge at (80, 217) -> isCursorInFrame(unlockedUpperFrame) is false,
      // hitElement is unlockedUpperFrame (!locked) -> returns baseFrame!
      expect(h.app.getTopLayerFrameAtSceneCoords({ x: 80, y: 217 })?.id).toBe(
        baseFrame.id,
      );

      // (d) clippedChild at (400, 80) is outside clipOwnerFrame -> ignored -> returns baseFrame!
      expect(h.app.getTopLayerFrameAtSceneCoords({ x: 400, y: 80 })?.id).toBe(
        baseFrame.id,
      );

      // (e) protrudingText at (220, 215) is outside smallBox [190..250, 240..260] -> smallBox MUST still hit & block baseFrame!
      expect(
        h.app.getTopLayerFrameAtSceneCoords({ x: 220, y: 215 }),
      ).toBeNull();

      // (f) Dense probe sweep comparing BOTH getElementsAtPosition AND getTopLayerFrameAtSceneCoords against oracle
      const probePoints: Array<{ x: number; y: number }> = [
        { x: 10, y: 10 },
        { x: 90, y: 90 },
        { x: 165, y: 90 },
        { x: 240, y: 90 },
        { x: 400, y: 80 },
        { x: 640, y: 80 },
        { x: 300, y: 250 },
        { x: 350, y: 250 },
        { x: 80, y: 217 },
        { x: 80, y: 260 },
        { x: 140, y: 353 },
        { x: 220, y: 215 },
        { x: 220, y: 250 },
        { x: 435, y: 335 },
        { x: 465, y: 335 },
        { x: 300, y: 330 },
        { x: 450, y: 160 },
        { x: 480, y: 180 },
        { x: 40, y: 350 },
        { x: -20, y: -20 },
        { x: 520, y: 250 },
      ];

      const optionCombos: Array<{
        excludeElementIds?: AppState["selectedElementIds"];
        currentFrameId?: string | null;
      }> = [
        {},
        { excludeElementIds: { [iframeBelow.id]: true } },
        { excludeElementIds: { [baseFrame.id]: true } },
        { excludeElementIds: { [blockerAbove.id]: true, [smallBox.id]: true } },
        { currentFrameId: baseFrame.id },
        { currentFrameId: unlockedUpperFrame.id },
        {
          excludeElementIds: { [iframeBelow.id]: true },
          currentFrameId: baseFrame.id,
        },
      ];

      for (const pt of probePoints) {
        for (const includeLockedElements of [false, true]) {
          for (const includeBoundTextElement of [false, true]) {
            const actualIds = h.app
              .getElementsAtPosition(pt.x, pt.y, {
                includeLockedElements,
                includeBoundTextElement,
              })
              .map((el) => el.id);
            const expectedIds = referenceGetElementsAtPosition(pt.x, pt.y, {
              includeLockedElements,
              includeBoundTextElement,
            }).map((el) => el.id);
            expect(actualIds).toEqual(expectedIds);
          }
        }

        for (const opts of optionCombos) {
          const actualFrame = h.app.getTopLayerFrameAtSceneCoords(pt, opts);
          const expectedFrame = referenceGetTopLayerFrameAtSceneCoords(
            pt,
            opts,
          );
          expect(actualFrame?.id ?? null).toBe(expectedFrame?.id ?? null);
        }
      }
    });

    it("hitElementItself matches exact rotated bounds at ±0.5px tolerance and never caches stale container-bound labels", () => {
      const rect = newElement({
        type: "rectangle",
        x: 100,
        y: 100,
        width: 100,
        height: 40,
        angle: (Math.PI / 4) as Radians,
        backgroundColor: "#ff0000",
        fillStyle: "solid",
      });
      const elementsMap = arrayToMap([rect]);
      const cx = 150;
      const cy = 120;
      const cos = Math.cos(Math.PI / 4);
      const sin = Math.sin(Math.PI / 4);
      const rotateLocal = (lx: number, ly: number) =>
        pointFrom<GlobalPoint>(
          cx + lx * cos - ly * sin,
          cy + lx * sin + ly * cos,
        );

      const threshold = 5;
      // Right edge in local space is lx = +50; with threshold=5, +54.5 hits and +55.5 misses
      expect(
        hitElementItself({
          point: rotateLocal(54.5, 0),
          element: rect,
          threshold,
          elementsMap,
        }),
      ).toBe(true);
      expect(
        hitElementItself({
          point: rotateLocal(55.5, 0),
          element: rect,
          threshold,
          elementsMap,
        }),
      ).toBe(false);
      // Far outside circumscribed radius (exercises fast rejection path)
      expect(
        hitElementItself({
          point: pointFrom<GlobalPoint>(400, 400),
          element: rect,
          threshold,
          elementsMap,
        }),
      ).toBe(false);

      // Direct frameNameBound ±0.5px boundary check (exercises isPointInAxisAlignedBounds)
      const frame = newFrameElement({
        x: 100,
        y: 100,
        width: 200,
        height: 150,
      });
      const frameMap = arrayToMap([frame]);
      const frameNameBound = { x: 100, y: 76, width: 80, height: 18 };
      expect(
        hitElementItself({
          point: pointFrom<GlobalPoint>(184.5, 85),
          element: frame,
          threshold: 5,
          elementsMap: frameMap,
          frameNameBound,
        }),
      ).toBe(true);
      expect(
        hitElementItself({
          point: pointFrom<GlobalPoint>(185.5, 85),
          element: frame,
          threshold: 5,
          elementsMap: frameMap,
          frameNameBound,
        }),
      ).toBe(false);

      // Container-bound arrow label: moving arrow without bumping label version must NOT reuse cached hit
      const arrowId = "cache-arrow-id";
      const labelId = "cache-label-id";
      const arrow = newArrowElement({
        type: "arrow",
        x: 0,
        y: 0,
        width: 200,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(200, 0)],
        boundElements: [{ id: labelId, type: "text" }],
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arrow.id = arrowId;
      const label = newTextElement({
        x: 80,
        y: -10,
        width: 40,
        height: 20,
        text: "lbl",
        containerId: arrowId,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      label.id = labelId;

      const map1 = arrayToMap([arrow, label]);
      const probe = pointFrom<GlobalPoint>(100, 0);
      expect(
        hitElementItself({
          point: probe,
          element: label,
          threshold: 5,
          elementsMap: map1,
        }),
      ).toBe(true);

      // Move the arrow far away while keeping label.version & label.versionNonce unchanged
      const movedArrow = {
        ...arrow,
        x: 500,
        y: 500,
        version: arrow.version + 1,
      };
      const map2 = arrayToMap([movedArrow, label]);
      expect(
        hitElementItself({
          point: probe,
          element: label,
          threshold: 5,
          elementsMap: map2,
        }),
      ).toBe(false);
    });
  });

  describe("Drag Shot 3: multi-slab split-retaining drag backdrop cache & null-safe getTransform", () => {
    const createInstrumentedDragRenderHarness = async (
      canvasWidth = 1000,
      canvasHeight = 800,
    ) => {
      await render(
        React.createElement(Excalidraw, { handleKeyboardGlobally: true }),
      );
      const ownerDocument = GlobalTestState.canvas.ownerDocument;
      const ownerWindow = ownerDocument.defaultView!;
      const mainCanvas = ownerDocument.createElement("canvas");
      mainCanvas.width = canvasWidth;
      mainCanvas.height = canvasHeight;

      const slabCanvases: HTMLCanvasElement[] = [];
      const slabDrawCounts = new Map<HTMLCanvasElement, number>();
      let recordingSlabs = false;

      type CompositeEvent =
        | { kind: "slab"; slabIndex: number }
        | { kind: "live-draw" };
      const compositeLog: CompositeEvent[] = [];

      const instrumentSlabCanvas = (c: HTMLCanvasElement) => {
        const ctx = c.getContext("2d")!;
        const origDrawImage = ctx.drawImage.bind(ctx);
        ctx.drawImage = ((...args: Parameters<typeof ctx.drawImage>) => {
          slabDrawCounts.set(c, (slabDrawCounts.get(c) ?? 0) + 1);
          return origDrawImage(...args);
        }) as typeof ctx.drawImage;
      };

      const mainCtx = mainCanvas.getContext("2d")!;
      const origMainDrawImage = mainCtx.drawImage.bind(mainCtx);
      mainCtx.drawImage = ((...args: Parameters<typeof mainCtx.drawImage>) => {
        const src = args[0] as HTMLCanvasElement;
        const slabIdx = slabCanvases.indexOf(src);
        if (slabIdx !== -1) {
          compositeLog.push({ kind: "slab", slabIndex: slabIdx });
        } else {
          compositeLog.push({ kind: "live-draw" });
        }
        return origMainDrawImage(...args);
      }) as typeof mainCtx.drawImage;

      const renderEnvironment: RenderEnvironment = {
        document: ownerDocument,
        createCanvas: () => {
          const c = ownerDocument.createElement("canvas");
          if (recordingSlabs) {
            slabCanvases.push(c);
            slabDrawCounts.set(c, 0);
            instrumentSlabCanvas(c);
          }
          return c;
        },
        createImage: () => new ownerWindow.Image(),
      };

      const rc = rough.canvas(mainCanvas);
      const makeRenderConfig = (): StaticCanvasRenderConfig => ({
        canvasBackgroundColor: "#ffffff",
        imageCache: new Map(),
        renderGrid: true,
        isExporting: false,
        embedsValidationStatus: new Map(),
        elementsPendingErasure: new Set(),
        pendingFlowchartNodes: null,
        theme: THEME.LIGHT,
        scale: 1,
        renderEnvironment,
      });

      const resetStepCounters = () => {
        compositeLog.length = 0;
        for (const c of slabCanvases) {
          slabDrawCounts.set(c, 0);
        }
      };

      const totalSlabBakeDraws = () => {
        let sum = 0;
        for (const count of slabDrawCounts.values()) {
          sum += count;
        }
        return sum;
      };

      return {
        ownerDocument,
        mainCanvas,
        rc,
        renderEnvironment,
        slabCanvases,
        slabDrawCounts,
        compositeLog,
        makeRenderConfig,
        startRecordingSlabs: () => {
          recordingSlabs = true;
        },
        resetStepCounters,
        totalSlabBakeDraws,
      };
    };

    it("pre-splits overlay at frame insertion boundary so entering and leaving a frame re-bakes 0 static elements", async () => {
      const harness = await createInstrumentedDragRenderHarness(1000, 800);
      const {
        mainCanvas,
        rc,
        slabCanvases,
        compositeLog,
        makeRenderConfig,
        startRecordingSlabs,
        resetStepCounters,
        totalSlabBakeDraws,
      } = harness;

      const frame0 = newFrameElement({
        x: 100,
        y: 100,
        width: 300,
        height: 250,
        name: "Target Frame",
      });
      const existingChild = newElement({
        type: "rectangle",
        x: 120,
        y: 120,
        width: 40,
        height: 30,
        backgroundColor: "#a5d8ff",
        fillStyle: "solid",
        frameId: frame0.id,
      });

      const draggedGroup: Mutable<NonDeleted<ExcalidrawRectangleElement>>[] =
        [];
      for (let i = 0; i < 10; i++) {
        draggedGroup.push(
          newElement({
            type: "rectangle",
            x: 20 + i * 12,
            y: 20,
            width: 30,
            height: 20,
            backgroundColor: "#ffd8a8",
            fillStyle: "solid",
            groupIds: ["drag-grp"],
          }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>,
        );
      }

      // 55 static elements after draggedGroup, with the last 10 belonging to frame0
      // so frame0's insertion boundary sits at index 67 (leaving 55 below + 130 above)
      const midStatic: NonDeletedExcalidrawElement[] = [];
      for (let i = 0; i < 55; i++) {
        midStatic.push(
          newElement({
            type: "rectangle",
            x: 130 + (i % 10) * 20,
            y: 150 + Math.floor(i / 10) * 20,
            width: 24,
            height: 18,
            backgroundColor: "#b2f2bb",
            fillStyle: "solid",
            frameId: i >= 45 ? frame0.id : null,
          }),
        );
      }

      const upperTail: NonDeletedExcalidrawElement[] = [];
      for (let i = 0; i < 130; i++) {
        upperTail.push(
          newElement({
            type: "rectangle",
            x: 450 + (i % 13) * 30,
            y: 50 + Math.floor(i / 13) * 30,
            width: 22,
            height: 18,
            backgroundColor: "#d0bfff",
            fillStyle: "solid",
          }),
        );
      }

      const baseOrder: NonDeletedExcalidrawElement[] = [
        frame0,
        existingChild,
        ...draggedGroup,
        ...midStatic,
        ...upperTail,
      ];
      // Reordered visibleElements produced by Renderer.sortSelectedElementsIntoHighlightedFrame
      // when draggedGroup enters frame0 (placed immediately after midStatic's frame0 children)
      const inFrameOrder: NonDeletedExcalidrawElement[] = [
        frame0,
        existingChild,
        ...midStatic,
        ...draggedGroup,
        ...upperTail,
      ];

      const allElementsMap = new Scene(baseOrder).getNonDeletedElementsMap();
      const elementsMap = toBrandedType<RenderableElementsMap>(allElementsMap);
      const selectedElementIds = Object.fromEntries(
        draggedGroup.map((el) => [el.id, true as const]),
      );
      const renderConfig = makeRenderConfig();

      // Warm per-element bitmap caches outside drag so subsequent canvas creations are slabs only
      StaticScene.renderStaticScene({
        canvas: mainCanvas,
        rc,
        elementsMap,
        allElementsMap,
        visibleElements: baseOrder,
        scale: 1,
        appState: createAppState({
          width: 1000,
          height: 800,
          selectedElementIds,
          selectedElementsAreBeingDragged: false,
        }),
        renderConfig,
      });

      startRecordingSlabs();

      // Step 1 (initial drag, frameToHighlight = null): bakes 3 slabs [0..2), [12..67), [67..197)
      resetStepCounters();
      StaticScene.renderStaticScene({
        canvas: mainCanvas,
        rc,
        elementsMap,
        allElementsMap,
        visibleElements: baseOrder,
        scale: 1,
        appState: createAppState({
          width: 1000,
          height: 800,
          selectedElementIds,
          selectedElementsAreBeingDragged: true,
          frameToHighlight: null,
        }),
        renderConfig,
      });

      expect(slabCanvases.length).toBe(3);
      expect(totalSlabBakeDraws()).toBeGreaterThanOrEqual(185);
      // Composite order: Slab 0 -> 10 live dragged -> Slab 1 -> Slab 2
      expect(compositeLog[0]).toEqual({ kind: "slab", slabIndex: 0 });
      expect(compositeLog[compositeLog.length - 2]).toEqual({
        kind: "slab",
        slabIndex: 1,
      });
      expect(compositeLog[compositeLog.length - 1]).toEqual({
        kind: "slab",
        slabIndex: 2,
      });
      expect(compositeLog.filter((e) => e.kind === "live-draw").length).toBe(
        10,
      );

      // Step 2 (steady drag move): 0 new slabs, 0 re-bakes
      for (const el of draggedGroup) {
        el.x += 25;
        el.version += 1;
      }
      resetStepCounters();
      StaticScene.renderStaticScene({
        canvas: mainCanvas,
        rc,
        elementsMap,
        allElementsMap,
        visibleElements: baseOrder,
        scale: 1,
        appState: createAppState({
          width: 1000,
          height: 800,
          selectedElementIds,
          selectedElementsAreBeingDragged: true,
          frameToHighlight: null,
        }),
        renderConfig,
      });
      expect(slabCanvases.length).toBe(3);
      expect(totalSlabBakeDraws()).toBe(0);

      // Step 3 (Step 13 frame crossing: draggedGroup jumps after midStatic!):
      // Must reuse ALL 3 slabs with 0 re-bakes and composite: Slab 0 -> Slab 1 -> 10 live -> Slab 2!
      for (const el of draggedGroup) {
        el.x += 120;
        el.y += 120;
        el.version += 1;
      }
      resetStepCounters();
      StaticScene.renderStaticScene({
        canvas: mainCanvas,
        rc,
        elementsMap,
        allElementsMap,
        visibleElements: inFrameOrder,
        scale: 1,
        appState: createAppState({
          width: 1000,
          height: 800,
          selectedElementIds,
          selectedElementsAreBeingDragged: true,
          frameToHighlight: frame0,
        }),
        renderConfig,
      });
      expect(slabCanvases.length).toBe(3);
      expect(totalSlabBakeDraws()).toBe(0);
      expect(compositeLog[0]).toEqual({ kind: "slab", slabIndex: 0 });
      expect(compositeLog[1]).toEqual({ kind: "slab", slabIndex: 1 });
      expect(compositeLog[compositeLog.length - 1]).toEqual({
        kind: "slab",
        slabIndex: 2,
      });
      expect(compositeLog.filter((e) => e.kind === "live-draw").length).toBe(
        10,
      );

      // Step 4 (dragging back out of frame): still 0 re-bakes, restores Slab 0 -> live -> Slab 1 -> Slab 2!
      resetStepCounters();
      StaticScene.renderStaticScene({
        canvas: mainCanvas,
        rc,
        elementsMap,
        allElementsMap,
        visibleElements: baseOrder,
        scale: 1,
        appState: createAppState({
          width: 1000,
          height: 800,
          selectedElementIds,
          selectedElementsAreBeingDragged: true,
          frameToHighlight: null,
        }),
        renderConfig,
      });
      expect(slabCanvases.length).toBe(3);
      expect(totalSlabBakeDraws()).toBe(0);
      expect(compositeLog[0]).toEqual({ kind: "slab", slabIndex: 0 });
      expect(compositeLog[compositeLog.length - 2]).toEqual({
        kind: "slab",
        slabIndex: 1,
      });
      expect(compositeLog[compositeLog.length - 1]).toEqual({
        kind: "slab",
        slabIndex: 2,
      });
      expect(compositeLog.filter((e) => e.kind === "live-draw").length).toBe(
        10,
      );

      // Step 5 (drag end): clears and zero-sizes all slab backing stores
      StaticScene.renderStaticScene({
        canvas: mainCanvas,
        rc,
        elementsMap,
        allElementsMap,
        visibleElements: baseOrder,
        scale: 1,
        appState: createAppState({
          width: 1000,
          height: 800,
          selectedElementIds,
          selectedElementsAreBeingDragged: false,
        }),
        renderConfig,
      });
      for (const c of slabCanvases) {
        expect(c.width).toBe(0);
        expect(c.height).toBe(0);
      }
    });

    it("caches the middle static slab between a dragged shape and its high-z bound arrow without cache collapse", async () => {
      const harness = await createInstrumentedDragRenderHarness(1000, 800);
      const {
        mainCanvas,
        rc,
        slabCanvases,
        slabDrawCounts,
        compositeLog,
        makeRenderConfig,
        startRecordingSlabs,
        resetStepCounters,
        totalSlabBakeDraws,
      } = harness;

      const prefix: NonDeletedExcalidrawElement[] = [];
      for (let i = 0; i < 3; i++) {
        prefix.push(
          newElement({
            type: "rectangle",
            x: 10 + i * 30,
            y: 10,
            width: 24,
            height: 24,
            backgroundColor: "#eee",
            fillStyle: "solid",
          }),
        );
      }

      const arrowId = "high-z-bound-arrow";
      const shapeA = newElement({
        type: "rectangle",
        x: 50,
        y: 80,
        width: 60,
        height: 40,
        backgroundColor: "#a5d8ff",
        fillStyle: "solid",
        boundElements: [{ id: arrowId, type: "arrow" }],
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;

      // 188 static shapes sitting strictly between shapeA (idx 3) and bound arrowB (idx 192)
      const middleStatic: Mutable<NonDeleted<ExcalidrawRectangleElement>>[] =
        [];
      for (let i = 0; i < 188; i++) {
        middleStatic.push(
          newElement({
            type: "rectangle",
            x: 150 + (i % 16) * 40,
            y: 50 + Math.floor(i / 16) * 40,
            width: 24,
            height: 20,
            backgroundColor: "#ffec99",
            fillStyle: "solid",
          }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>,
        );
      }

      const arrowB = newArrowElement({
        type: "arrow",
        x: 110,
        y: 100,
        width: 120,
        height: 40,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 40)],
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arrowB.id = arrowId;
      arrowB.startBinding = {
        elementId: shapeA.id,
        fixedPoint: [0.5, 0.5],
        mode: "orbit",
      };

      // 7 tiny static tail elements (< 48 -> rendered live, 0 extra slab canvas)
      const tail: NonDeletedExcalidrawElement[] = [];
      for (let i = 0; i < 7; i++) {
        tail.push(
          newElement({
            type: "rectangle",
            x: 800 + i * 25,
            y: 700,
            width: 20,
            height: 20,
            backgroundColor: "#ffc9c9",
            fillStyle: "solid",
          }),
        );
      }

      const sceneElements: NonDeletedExcalidrawElement[] = [
        ...prefix,
        shapeA,
        ...middleStatic,
        arrowB,
        ...tail,
      ];
      const allElementsMap = new Scene(
        sceneElements,
      ).getNonDeletedElementsMap();
      const elementsMap = toBrandedType<RenderableElementsMap>(allElementsMap);
      const selectedElementIds = { [shapeA.id]: true as const };
      const renderConfig = makeRenderConfig();

      // Warm per-element bitmap caches
      StaticScene.renderStaticScene({
        canvas: mainCanvas,
        rc,
        elementsMap,
        allElementsMap,
        visibleElements: sceneElements,
        scale: 1,
        appState: createAppState({
          width: 1000,
          height: 800,
          selectedElementIds,
          selectedElementsAreBeingDragged: false,
        }),
        renderConfig,
      });

      startRecordingSlabs();

      // Frame 1: caches Slab 0 ([0..3)) and Slab 1 ([4..192), 188 els); draws shapeA + arrowB + 7 tail live
      resetStepCounters();
      StaticScene.renderStaticScene({
        canvas: mainCanvas,
        rc,
        elementsMap,
        allElementsMap,
        visibleElements: sceneElements,
        scale: 1,
        appState: createAppState({
          width: 1000,
          height: 800,
          selectedElementIds,
          selectedElementsAreBeingDragged: true,
        }),
        renderConfig,
      });
      expect(slabCanvases.length).toBe(2);
      expect(slabDrawCounts.get(slabCanvases[0])).toBe(3);
      expect(slabDrawCounts.get(slabCanvases[1])).toBe(188);
      // Composite order: Slab 0 -> shapeA (1 live) -> Slab 1 -> arrowB + 7 tail (8 live)
      expect(compositeLog[0]).toEqual({ kind: "slab", slabIndex: 0 });
      expect(compositeLog[1]).toEqual({ kind: "live-draw" });
      expect(compositeLog[2]).toEqual({ kind: "slab", slabIndex: 1 });
      expect(compositeLog.filter((e) => e.kind === "live-draw").length).toBe(9);

      // Frame 2: moving shapeA & bound arrowB produces 0 slab re-bakes
      shapeA.x += 15;
      shapeA.version += 1;
      arrowB.x += 15;
      arrowB.version += 1;
      resetStepCounters();
      StaticScene.renderStaticScene({
        canvas: mainCanvas,
        rc,
        elementsMap,
        allElementsMap,
        visibleElements: sceneElements,
        scale: 1,
        appState: createAppState({
          width: 1000,
          height: 800,
          selectedElementIds,
          selectedElementsAreBeingDragged: true,
        }),
        renderConfig,
      });
      expect(slabCanvases.length).toBe(2);
      expect(totalSlabBakeDraws()).toBe(0);

      // Frame 3: mutating 1 element inside Slab 1 re-bakes ONLY Slab 1 (Slab 0 stays untouched)
      middleStatic[50].version += 1;
      resetStepCounters();
      StaticScene.renderStaticScene({
        canvas: mainCanvas,
        rc,
        elementsMap,
        allElementsMap,
        visibleElements: sceneElements,
        scale: 1,
        appState: createAppState({
          width: 1000,
          height: 800,
          selectedElementIds,
          selectedElementsAreBeingDragged: true,
        }),
        renderConfig,
      });
      expect(slabCanvases.length).toBe(2);
      expect(slabDrawCounts.get(slabCanvases[0])).toBe(0);
      expect(slabDrawCounts.get(slabCanvases[1])).toBe(188);

      StaticScene.cancelStaticSceneThrottle(mainCanvas);
      for (const c of slabCanvases) {
        expect(c.width).toBe(0);
        expect(c.height).toBe(0);
      }
    });

    it("handles dynamic index 0, caps slabs at 2 on >8M px canvases, and releases canvases cleanly", async () => {
      // 3000 x 3000 = 9,000,000 px (> DRAG_BACKDROP_LARGE_CANVAS_AREA = 8,388,608)
      const harness = await createInstrumentedDragRenderHarness(3000, 3000);
      const {
        mainCanvas,
        rc,
        slabCanvases,
        makeRenderConfig,
        startRecordingSlabs,
        resetStepCounters,
        totalSlabBakeDraws,
      } = harness;

      const dynFirst = newElement({
        type: "rectangle",
        x: 20,
        y: 20,
        width: 50,
        height: 40,
        backgroundColor: "#a5d8ff",
        fillStyle: "solid",
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;

      const frame = newFrameElement({
        x: 400,
        y: 400,
        width: 200,
        height: 200,
        name: "Big Frame",
      });

      const rest: NonDeletedExcalidrawElement[] = [];
      for (let i = 0; i < 140; i++) {
        rest.push(
          newElement({
            type: "rectangle",
            x: 100 + (i % 14) * 50,
            y: 100 + Math.floor(i / 14) * 50,
            width: 30,
            height: 25,
            backgroundColor: "#b2f2bb",
            fillStyle: "solid",
            frameId: i === 60 ? frame.id : null,
          }),
        );
      }

      const sceneElements: NonDeletedExcalidrawElement[] = [
        dynFirst,
        frame,
        ...rest,
      ];
      const allElementsMap = new Scene(
        sceneElements,
      ).getNonDeletedElementsMap();
      const elementsMap = toBrandedType<RenderableElementsMap>(allElementsMap);
      const selectedElementIds = { [dynFirst.id]: true as const };
      const renderConfig = makeRenderConfig();

      StaticScene.renderStaticScene({
        canvas: mainCanvas,
        rc,
        elementsMap,
        allElementsMap,
        visibleElements: sceneElements,
        scale: 1,
        appState: createAppState({
          width: 3000,
          height: 3000,
          selectedElementIds,
          selectedElementsAreBeingDragged: false,
        }),
        renderConfig,
      });

      startRecordingSlabs();

      resetStepCounters();
      StaticScene.renderStaticScene({
        canvas: mainCanvas,
        rc,
        elementsMap,
        allElementsMap,
        visibleElements: sceneElements,
        scale: 1,
        appState: createAppState({
          width: 3000,
          height: 3000,
          selectedElementIds,
          selectedElementsAreBeingDragged: true,
        }),
        renderConfig,
      });

      // Strictly capped at maxSlabs = 2 on >8M px canvas
      expect(slabCanvases.length).toBe(2);
      expect(harness.slabDrawCounts.get(slabCanvases[0])).toBe(0);
      expect(harness.slabDrawCounts.get(slabCanvases[1])).toBe(140);
      expect(harness.compositeLog).toEqual([
        { kind: "slab", slabIndex: 0 },
        { kind: "live-draw" },
        { kind: "slab", slabIndex: 1 },
      ]);

      // Frame 2: full cache hit (0 re-bakes)
      dynFirst.x += 10;
      dynFirst.version += 1;
      resetStepCounters();
      StaticScene.renderStaticScene({
        canvas: mainCanvas,
        rc,
        elementsMap,
        allElementsMap,
        visibleElements: sceneElements,
        scale: 1,
        appState: createAppState({
          width: 3000,
          height: 3000,
          selectedElementIds,
          selectedElementsAreBeingDragged: true,
        }),
        renderConfig,
      });
      expect(totalSlabBakeDraws()).toBe(0);

      StaticScene.cancelStaticSceneThrottle(mainCanvas);
      for (const c of slabCanvases) {
        expect(c.width).toBe(0);
        expect(c.height).toBe(0);
      }
    });

    it("renderElement fast path handles contexts where getTransform is missing or returns undefined without throwing", async () => {
      await render(
        React.createElement(Excalidraw, { handleKeyboardGlobally: true }),
      );
      const ownerDocument = GlobalTestState.canvas.ownerDocument;
      const ownerWindow = ownerDocument.defaultView!;
      const canvas = ownerDocument.createElement("canvas");
      canvas.width = 400;
      canvas.height = 300;
      const rc = rough.canvas(canvas);

      const rect = newElement({
        type: "rectangle",
        x: 40,
        y: 50,
        width: 100,
        height: 60,
        angle: 0 as Radians,
        backgroundColor: "#a5d8ff",
        fillStyle: "solid",
      });
      const allElementsMap = new Scene([rect]).getNonDeletedElementsMap();
      const elementsMap = toBrandedType<RenderableElementsMap>(allElementsMap);
      const renderConfig: StaticCanvasRenderConfig = {
        canvasBackgroundColor: "#ffffff",
        imageCache: new Map(),
        renderGrid: false,
        isExporting: false,
        embedsValidationStatus: new Map(),
        elementsPendingErasure: new Set(),
        pendingFlowchartNodes: null,
        theme: THEME.LIGHT,
        scale: 1,
        renderEnvironment: {
          document: ownerDocument,
          createCanvas: () => ownerDocument.createElement("canvas"),
          createImage: () => new ownerWindow.Image(),
        },
      };
      const appState = createAppState({ width: 400, height: 300 });

      const ctx = canvas.getContext("2d")!;
      const drawSpy = vi.spyOn(ctx, "drawImage");

      // Case 1: getTransform returns undefined
      const origGetTransform = ctx.getTransform;
      ctx.getTransform = (() =>
        undefined) as unknown as typeof ctx.getTransform;
      try {
        expect(() =>
          renderElement(
            rect,
            elementsMap,
            allElementsMap,
            rc,
            ctx,
            renderConfig,
            appState,
          ),
        ).not.toThrow();
        expect(drawSpy).toHaveBeenCalled();

        // Case 2: getTransform property itself is undefined
        drawSpy.mockClear();
        (ctx as { getTransform?: typeof ctx.getTransform }).getTransform =
          undefined;
        expect(() =>
          renderElement(
            rect,
            elementsMap,
            allElementsMap,
            rc,
            ctx,
            renderConfig,
            appState,
          ),
        ).not.toThrow();
        expect(drawSpy).toHaveBeenCalled();

        // Case 3: scale=2 + rotated element exercises fallback getTransform?.() path
        drawSpy.mockClear();
        const rotatedRect = newElement({
          type: "rectangle",
          x: 40,
          y: 50,
          width: 100,
          height: 60,
          angle: (Math.PI / 4) as Radians,
          backgroundColor: "#a5d8ff",
          fillStyle: "solid",
        });
        const rotAllMap = new Scene([rotatedRect]).getNonDeletedElementsMap();
        const rotElementsMap = toBrandedType<RenderableElementsMap>(rotAllMap);
        expect(() =>
          renderElement(
            rotatedRect,
            rotElementsMap,
            rotAllMap,
            rc,
            ctx,
            { ...renderConfig, scale: 2 },
            appState,
          ),
        ).not.toThrow();
        expect(drawSpy).toHaveBeenCalled();
      } finally {
        ctx.getTransform = origGetTransform;
        drawSpy.mockRestore();
      }
    });
  });

  describe("Drag Shot 4: snapping max-segment tree & SoA exact parity", () => {
    it("matches brute-force linear oracle under wide spanning frames, exact-order fallbacks, rotated shapes, and non-power-of-two gap counts", () => {
      const round6 = (x: number) => {
        const r = Math.round(x * 1e6) / 1e6;
        return r === 0 ? 0 : r;
      };

      const bruteForceHorizontal = (
        gaps: readonly Gap[],
        minX: number,
        minY: number,
        maxX: number,
        maxY: number,
        centerX: number,
        minOffset: { x: number; y: number },
        bestSnaps: Array<{
          type: "gap";
          direction: string;
          gap: Gap;
          offset: number;
        }>,
      ) => {
        for (const gap of gaps) {
          if (
            !Number.isFinite(gap.overlap[0]) ||
            !Number.isFinite(gap.overlap[1]) ||
            gap.overlap[0] > maxY ||
            gap.overlap[1] < minY
          ) {
            continue;
          }
          const gapMidX = gap.startSide[0][0] + gap.length / 2;
          const centerOffset = round6(gapMidX - centerX);
          if (
            gap.length > maxX - minX &&
            Math.abs(centerOffset) <= minOffset.x
          ) {
            if (Math.abs(centerOffset) < minOffset.x) {
              bestSnaps.length = 0;
            }
            minOffset.x = Math.abs(centerOffset);
            bestSnaps.push({
              type: "gap",
              direction: "center_horizontal",
              gap,
              offset: centerOffset,
            });
            continue;
          }
          const sideOffsetRight = round6(
            gap.length - (minX - gap.endBounds[2]),
          );
          if (Math.abs(sideOffsetRight) <= minOffset.x) {
            if (Math.abs(sideOffsetRight) < minOffset.x) {
              bestSnaps.length = 0;
            }
            minOffset.x = Math.abs(sideOffsetRight);
            bestSnaps.push({
              type: "gap",
              direction: "side_right",
              gap,
              offset: sideOffsetRight,
            });
            continue;
          }
          const sideOffsetLeft = round6(gap.startBounds[0] - maxX - gap.length);
          if (Math.abs(sideOffsetLeft) <= minOffset.x) {
            if (Math.abs(sideOffsetLeft) < minOffset.x) {
              bestSnaps.length = 0;
            }
            minOffset.x = Math.abs(sideOffsetLeft);
            bestSnaps.push({
              type: "gap",
              direction: "side_left",
              gap,
              offset: sideOffsetLeft,
            });
          }
        }
      };

      const bruteForceVertical = (
        gaps: readonly Gap[],
        minX: number,
        minY: number,
        maxX: number,
        maxY: number,
        centerY: number,
        minOffset: { x: number; y: number },
        bestSnaps: Array<{
          type: "gap";
          direction: string;
          gap: Gap;
          offset: number;
        }>,
      ) => {
        for (const gap of gaps) {
          if (
            !Number.isFinite(gap.overlap[0]) ||
            !Number.isFinite(gap.overlap[1]) ||
            gap.overlap[0] > maxX ||
            gap.overlap[1] < minX
          ) {
            continue;
          }
          const gapMidY = gap.startSide[0][1] + gap.length / 2;
          const centerOffset = round6(gapMidY - centerY);
          if (
            gap.length > maxY - minY &&
            Math.abs(centerOffset) <= minOffset.y
          ) {
            if (Math.abs(centerOffset) < minOffset.y) {
              bestSnaps.length = 0;
            }
            minOffset.y = Math.abs(centerOffset);
            bestSnaps.push({
              type: "gap",
              direction: "center_vertical",
              gap,
              offset: centerOffset,
            });
            continue;
          }
          const sideOffsetTop = round6(gap.startBounds[1] - maxY - gap.length);
          if (Math.abs(sideOffsetTop) <= minOffset.y) {
            if (Math.abs(sideOffsetTop) < minOffset.y) {
              bestSnaps.length = 0;
            }
            minOffset.y = Math.abs(sideOffsetTop);
            bestSnaps.push({
              type: "gap",
              direction: "side_top",
              gap,
              offset: sideOffsetTop,
            });
            continue;
          }
          const sideOffsetBottom = round6(
            gap.length - (minY - gap.endBounds[3]),
          );
          if (Math.abs(sideOffsetBottom) <= minOffset.y) {
            if (Math.abs(sideOffsetBottom) < minOffset.y) {
              bestSnaps.length = 0;
            }
            minOffset.y = Math.abs(sideOffsetBottom);
            bestSnaps.push({
              type: "gap",
              direction: "side_bottom",
              gap,
              offset: sideOffsetBottom,
            });
          }
        }
      };

      // Wide frames/banners spanning x=[-400..2600] and y=[-400..2200] that
      // defeated `prefixMaxOverlapEnd`, plus rotated diamonds/ellipses & dense grid.
      const wideTop = newElement({
        type: "rectangle",
        x: -400,
        y: -350,
        width: 3000,
        height: 40,
      });
      const wideBot = newElement({
        type: "rectangle",
        x: -400,
        y: 1900,
        width: 3000,
        height: 40,
      });
      const tallLeft = newElement({
        type: "rectangle",
        x: -350,
        y: -400,
        width: 40,
        height: 2400,
      });
      const tallRight = newElement({
        type: "rectangle",
        x: 2400,
        y: -400,
        width: 40,
        height: 2400,
      });

      const gridShapes: NonDeletedExcalidrawElement[] = [];
      for (let r = 0; r < 10; r++) {
        for (let c = 0; c < 12; c++) {
          const idx = r * 12 + c;
          const type =
            idx % 3 === 0 ? "rectangle" : idx % 3 === 1 ? "diamond" : "ellipse";
          gridShapes.push(
            newElement({
              type,
              x: c * 140 + 40,
              y: r * 120 + 40,
              width: 50 + (idx % 4) * 5,
              height: 40 + (idx % 3) * 6,
              angle: (idx % 4 === 0 ? Math.PI / 6 : 0) as Radians,
            }),
          );
        }
      }

      const dragged = newElement({
        type: "rectangle",
        x: 10,
        y: 10,
        width: 40,
        height: 30,
      });

      const allElements: NonDeletedExcalidrawElement[] = [
        wideTop,
        wideBot,
        tallLeft,
        tallRight,
        ...gridShapes,
        dragged,
      ];
      const scene = new Scene(allElements);
      const elementsMap = scene.getNonDeletedElementsMap();
      const appState = createAppState({
        width: 4000,
        height: 3000,
        scrollX: 500,
        scrollY: 500,
        zoom: { value: 1 as NormalizedZoomValue },
        objectsSnapModeEnabled: true,
        selectedElementIds: { [dragged.id]: true },
      });
      const mockApp = createMockApp(appState, scene);
      const event = {
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        altKey: false,
      } as KeyboardModifiersObject;

      const { referenceSnapPoints, visibleGaps } =
        getReferenceSnapPointsAndVisibleGaps(
          allElements,
          [dragged],
          appState,
          elementsMap,
        );
      expect(visibleGaps.horizontalGaps.length).toBeGreaterThan(200);
      expect(visibleGaps.verticalGaps.length).toBeGreaterThan(200);

      SnapCache.destroy();
      SnapCache.setVisibleGaps(visibleGaps);
      SnapCache.setReferenceSnapPoints(referenceSnapPoints);

      const probeOffsets = [
        { x: 0, y: 0 },
        { x: 30, y: 30 },
        { x: 96, y: 40 },
        { x: 162, y: 80 },
        { x: 248, y: 155 },
        { x: 382, y: 277 },
        { x: 525, y: 410 },
        { x: 710, y: 540 },
        { x: 990, y: 780 },
        { x: 1210, y: 920 },
        { x: 1500, y: 1120 },
        { x: 1850, y: 1350 },
        { x: -120, y: -80 },
        { x: 2200, y: 1700 },
        // Near-tie probes across wide gap center & adjacent grid gaps
        { x: 1005, y: 760 },
        { x: 1007, y: 762 },
        { x: 110, y: 102 },
        { x: 250, y: 222 },
      ];

      for (const offset of probeOffsets) {
        const dragOffsetCopy = { x: offset.x, y: offset.y };
        const actual = snapDraggedElements(
          allElements,
          dragOffsetCopy,
          mockApp,
          event,
          elementsMap,
        );

        // Compute brute-force expected snapOffset (point + gap passes)
        const minOffset = { x: 8, y: 8 };
        const snapsX: Array<{ offset: number }> = [];
        const snapsY: Array<{ offset: number }> = [];
        const roundedOff = { x: round6(offset.x), y: round6(offset.y) };
        const selPts = getElementsCorners([dragged], elementsMap, {
          dragOffset: roundedOff,
        });
        for (const sp of selPts) {
          for (const rp of referenceSnapPoints) {
            const ox = round6(rp[0] - sp[0]);
            if (Math.abs(ox) <= minOffset.x) {
              if (Math.abs(ox) < minOffset.x) {
                snapsX.length = 0;
              }
              minOffset.x = Math.abs(ox);
              snapsX.push({ offset: ox });
            }
            const oy = round6(rp[1] - sp[1]);
            if (Math.abs(oy) <= minOffset.y) {
              if (Math.abs(oy) < minOffset.y) {
                snapsY.length = 0;
              }
              minOffset.y = Math.abs(oy);
              snapsY.push({ offset: oy });
            }
          }
        }
        const bMinX = round6(dragged.x + roundedOff.x);
        const bMinY = round6(dragged.y + roundedOff.y);
        const bMaxX = round6(dragged.x + dragged.width + roundedOff.x);
        const bMaxY = round6(dragged.y + dragged.height + roundedOff.y);
        const hSnaps: Array<{
          type: "gap";
          direction: string;
          gap: Gap;
          offset: number;
        }> = [];
        const vSnaps: Array<{
          type: "gap";
          direction: string;
          gap: Gap;
          offset: number;
        }> = [];
        const prevMinX = minOffset.x;
        const prevMinY = minOffset.y;
        bruteForceHorizontal(
          visibleGaps.horizontalGaps,
          bMinX,
          bMinY,
          bMaxX,
          bMaxY,
          (bMinX + bMaxX) / 2,
          minOffset,
          hSnaps,
        );
        if (minOffset.x < prevMinX) {
          snapsX.length = 0;
        }
        snapsX.push(...hSnaps);

        bruteForceVertical(
          visibleGaps.verticalGaps,
          bMinX,
          bMinY,
          bMaxX,
          bMaxY,
          (bMinY + bMaxY) / 2,
          minOffset,
          vSnaps,
        );
        if (minOffset.y < prevMinY) {
          snapsY.length = 0;
        }
        snapsY.push(...vSnaps);

        const expectedOffset = {
          x: snapsX[0]?.offset ?? 0,
          y: snapsY[0]?.offset ?? 0,
        };
        expect(actual.snapOffset).toEqual(expectedOffset);
        if (snapsX.length === 0 && snapsY.length === 0) {
          expect(actual.snapLines).toEqual([]);
        }
      }

      // Exercise exact-order fallback (needsExactOrder) + non-power-of-2 gap counts (1 & 3)
      // + non-finite overlap/point resilience without crashing or poisoning maxOverlapEndTree
      const syntheticGaps: Gap[] = [
        {
          startBounds: [0, 0, 50, 100],
          endBounds: [200, 0, 250, 100],
          startSide: [pointFrom(50, 0), pointFrom(50, 100)],
          endSide: [pointFrom(200, 0), pointFrom(200, 100)],
          overlap: rangeInclusive(0, 100),
          length: 150,
        },
        // Non-finite overlap entry must be safely skipped by buildGapIntervalIndex
        {
          startBounds: [0, 0, 10, 10],
          endBounds: [20, 0, 30, 10],
          startSide: [pointFrom(10, 0), pointFrom(10, 10)],
          endSide: [pointFrom(20, 0), pointFrom(20, 10)],
          overlap: rangeInclusive(Number.NaN, 10),
          length: 10,
        },
        {
          startBounds: [100, 10, 120, 90],
          endBounds: [170, 10, 190, 90],
          startSide: [pointFrom(120, 10), pointFrom(120, 90)],
          endSide: [pointFrom(170, 10), pointFrom(170, 90)],
          overlap: rangeInclusive(10, 90),
          length: 50,
        },
        {
          startBounds: [300, 20, 320, 80],
          endBounds: [370, 20, 390, 80],
          startSide: [pointFrom(320, 20), pointFrom(320, 80)],
          endSide: [pointFrom(370, 20), pointFrom(370, 80)],
          overlap: rangeInclusive(20, 80),
          length: 50,
        },
      ];

      SnapCache.destroy();
      SnapCache.setVisibleGaps({
        horizontalGaps: syntheticGaps,
        verticalGaps: [syntheticGaps[0]],
      });
      SnapCache.setReferenceSnapPoints([
        pointFrom<GlobalPoint>(Number.NaN, 50),
        pointFrom<GlobalPoint>(125, Number.POSITIVE_INFINITY),
      ]);

      // Dragged rect [10,10,50,40] + offset (96, 20) -> [106,30,146,60], centerX=126 (1px from gap0 mid=125),
      // centerY=45 (5px from refPoint0 y=50, verifying per-axis finite filtering of (NaN, 50)).
      const synRes = snapDraggedElements(
        [dragged],
        { x: 96, y: 20 },
        mockApp,
        event,
        elementsMap,
      );
      expect(synRes.snapOffset.x).toBe(-1);
      expect(synRes.snapOffset.y).toBe(5);
      expect(
        synRes.snapLines.some(
          (l: SnapLine) => l.type === "gap" && l.direction === "horizontal",
        ),
      ).toBe(true);

      // Explicitly trigger `needsExactOrder` fallback on multi-gap horizontal & vertical
      // indices (exercising internal-node DFS + origIndices sort in collectOverlappingGapPositions):
      // Dragged rect [10,10,50,40] + offset (74, 79) -> minX=84, maxX=124, centerX=104,
      // minY=89, maxY=119, centerY=104.
      // Horizontal conflictGap: gapMidX=100 (centerOffset=-4, abs=4 <= 8),
      // sideOffsetRight = 100 - (84 - (-17)) = -1 (abs=1 < 4) -> triggers needsExactOrder,
      // linear order picks center_horizontal (-4) before side_right!
      const hConflictGap: Gap = {
        startBounds: [0, 0, 50, 150],
        endBounds: [150, 0, -17, 150],
        startSide: [pointFrom(50, 0), pointFrom(50, 150)],
        endSide: [pointFrom(150, 0), pointFrom(150, 150)],
        overlap: rangeInclusive(0, 150),
        length: 100,
      };
      // Vertical conflictGap: gapMidY=100 (centerOffset=-4, abs=4 <= 8),
      // sideOffsetBottom = 100 - (89 - (-12)) = -1 (abs=1 < 4) -> triggers needsExactOrder,
      // linear order picks center_vertical (-4) before side_bottom!
      const vConflictGap: Gap = {
        startBounds: [0, 0, 150, 50],
        endBounds: [0, 150, 150, -12],
        startSide: [pointFrom(0, 50), pointFrom(150, 50)],
        endSide: [pointFrom(0, 150), pointFrom(150, 150)],
        overlap: rangeInclusive(0, 150),
        length: 100,
      };
      SnapCache.destroy();
      SnapCache.setVisibleGaps({
        horizontalGaps: [hConflictGap, syntheticGaps[2], syntheticGaps[3]],
        verticalGaps: [vConflictGap, syntheticGaps[2], syntheticGaps[3]],
      });
      SnapCache.setReferenceSnapPoints([]);
      const exactOrderRes = snapDraggedElements(
        [dragged],
        { x: 74, y: 79 },
        mockApp,
        event,
        elementsMap,
      );
      expect(exactOrderRes.snapOffset).toEqual({ x: -4, y: -4 });

      // Empty gap index must cleanly produce no snaps
      SnapCache.destroy();
      SnapCache.setVisibleGaps({ horizontalGaps: [], verticalGaps: [] });
      SnapCache.setReferenceSnapPoints([]);
      const emptyRes = snapDraggedElements(
        [dragged],
        { x: 50, y: 50 },
        mockApp,
        event,
        elementsMap,
      );
      expect(emptyRes).toEqual({
        snapOffset: { x: 0, y: 0 },
        snapLines: [],
      });
      SnapCache.destroy();
    });
  });

  describe("Drag Shot 5: direct frameToHighlight, direct elementsToHighlight, and Frame-resize direct path", () => {
    it("routes frameToHighlight directly across enter/leave/re-enter with 0 App.render calls, preserves z-order preview, and commits enter and exit frame membership on pointerUp", async () => {
      mockBoundingClientRect({
        width: 800,
        height: 600,
        x: 0,
        left: 0,
        y: 0,
        top: 0,
        right: 800,
        bottom: 600,
      });

      const onChange = vi.fn();
      await render(
        React.createElement(Excalidraw, {
          handleKeyboardGlobally: true,
          onChange,
        }),
      );

      const ownerWindow =
        GlobalTestState.interactiveCanvas.ownerDocument.defaultView!;
      const { h } = ownerWindow;

      await waitFor(() => {
        expect(h.state.width).toBe(800);
        expect(h.state.height).toBe(600);
      });

      const frame = API.createElement({
        type: "frame",
        id: "shot5-frame",
        x: 300,
        y: 120,
        width: 240,
        height: 220,
      });
      const aboveFrame = API.createElement({
        type: "rectangle",
        id: "shot5-above-frame",
        x: 620,
        y: 120,
        width: 80,
        height: 80,
      });
      const dragged = API.createElement({
        type: "rectangle",
        id: "shot5-dragged",
        x: 60,
        y: 160,
        width: 80,
        height: 60,
      });
      API.setElements([frame, aboveFrame, dragged]);
      API.setSelectedElements([dragged]);

      const multiKeyEvents: (string | null)[] = [];
      const selectorEvents: (string | null)[] = [];
      const unsubMulti = h.app.api.onStateChange(
        ["frameToHighlight", "snapLines"],
        (values) => {
          multiKeyEvents.push(values.frameToHighlight?.id ?? null);
        },
      );
      const unsubSelector = h.app.api.onStateChange(
        (state) => state.frameToHighlight?.id ?? null,
        (id) => {
          selectorEvents.push(id);
        },
      );

      const appRenderSpy = vi.spyOn(h.app, "render");
      const staticRenderSpy = vi.spyOn(StaticScene, "renderStaticScene");
      const interactiveRenderSpy = vi.spyOn(
        InteractiveScene,
        "renderInteractiveScene",
      );

      try {
        // 1. Drag from outside -> enter frame -> leave frame -> re-enter frame -> pointerUp
        const mouse = new Pointer("mouse");
        mouse.downAt(100, 190);
        mouse.moveTo(130, 190);
        expect(h.state.selectedElementsAreBeingDragged).toBe(true);

        appRenderSpy.mockClear();
        staticRenderSpy.mockClear();
        interactiveRenderSpy.mockClear();
        onChange.mockClear();
        multiKeyEvents.length = 0;
        selectorEvents.length = 0;

        // Enter frame (0 App.render calls, StaticCanvas sorts dragged right after frame)
        mouse.moveTo(400, 220);
        expect(appRenderSpy).not.toHaveBeenCalled();
        expect(h.app.api.getAppState().frameToHighlight?.id).toBe(frame.id);
        expect(onChange.mock.calls.at(-1)?.[1].frameToHighlight?.id).toBe(
          frame.id,
        );
        const enterStaticCall = staticRenderSpy.mock.calls.at(-1)?.[0];
        expect(enterStaticCall?.appState.frameToHighlight?.id).toBe(frame.id);
        const enterOrder = enterStaticCall?.visibleElements.map((el) => el.id);
        expect(enterOrder?.indexOf(dragged.id)).toBeLessThan(
          enterOrder!.indexOf(aboveFrame.id),
        );
        expect(
          interactiveRenderSpy.mock.calls.at(-1)?.[0].appState.frameToHighlight
            ?.id,
        ).toBe(frame.id);

        // Leave frame (0 App.render calls)
        mouse.moveTo(150, 220);
        expect(appRenderSpy).not.toHaveBeenCalled();
        expect(h.app.api.getAppState().frameToHighlight).toBeNull();
        expect(
          staticRenderSpy.mock.calls.at(-1)?.[0].appState.frameToHighlight,
        ).toBeNull();

        // Re-enter frame (0 App.render calls) and drop -> dragged.frameId === frame.id
        mouse.moveTo(410, 230);
        expect(appRenderSpy).not.toHaveBeenCalled();
        expect(h.app.api.getAppState().frameToHighlight?.id).toBe(frame.id);
        expect(multiKeyEvents).toEqual([frame.id, null, frame.id]);
        expect(selectorEvents).toEqual([frame.id, null, frame.id]);

        mouse.upAt(410, 230);
        expect(h.elements.find((el) => el.id === dragged.id)?.frameId).toBe(
          frame.id,
        );
        expect(h.app.api.getAppState().frameToHighlight).toBeNull();
        expect(multiKeyEvents).toEqual([frame.id, null, frame.id, null]);

        // 2. Start Move 1 INSIDE frame (React state has frameToHighlight = frame),
        // then Direct Move 2 exits frame (directFrameToHighlight = null) and drops ->
        // dragged must LEAVE the frame (frameId === null)!
        const movedDragged = h.elements.find((el) => el.id === dragged.id)!;
        const startX = movedDragged.x + movedDragged.width / 2;
        const startY = movedDragged.y + movedDragged.height / 2;
        mouse.downAt(startX, startY);
        mouse.moveTo(startX + 10, startY);
        expect(h.state.selectedElementsAreBeingDragged).toBe(true);
        expect(h.state.frameToHighlight?.id).toBe(frame.id);

        appRenderSpy.mockClear();
        selectorEvents.length = 0;

        mouse.moveTo(80, 230);
        expect(appRenderSpy).not.toHaveBeenCalled();
        expect(h.state.frameToHighlight?.id).toBe(frame.id);
        expect(h.app.api.getAppState().frameToHighlight).toBeNull();
        expect(selectorEvents).toEqual([null]);

        mouse.upAt(80, 230);
        expect(
          h.elements.find((el) => el.id === dragged.id)?.frameId,
        ).toBeNull();
        expect(h.state.frameToHighlight).toBeNull();
        expect(h.app.api.getAppState().frameToHighlight).toBeNull();
        // Zero duplicate null notification on pointerUp after direct exit
        expect(selectorEvents).toEqual([null]);
      } finally {
        unsubMulti();
        unsubSelector();
      }
    });

    it("handles direct frameToHighlight aborts cleanly across updateScene, Escape, setActiveTool, and viewModeEnabled with deferred rAF", async () => {
      mockBoundingClientRect({
        width: 800,
        height: 600,
        x: 0,
        left: 0,
        y: 0,
        top: 0,
        right: 800,
        bottom: 600,
      });

      const onChange = vi.fn();
      const { rerender } = await render(
        React.createElement(Excalidraw, {
          handleKeyboardGlobally: true,
          viewModeEnabled: false,
          onChange,
        }),
      );

      const ownerWindow =
        GlobalTestState.interactiveCanvas.ownerDocument.defaultView!;
      const { h } = ownerWindow;

      await waitFor(() => {
        expect(h.state.width).toBe(800);
        expect(h.state.height).toBe(600);
      });

      const frame = API.createElement({
        type: "frame",
        id: "shot5-abort-frame",
        x: 300,
        y: 120,
        width: 240,
        height: 220,
      });
      const dragged = API.createElement({
        type: "rectangle",
        id: "shot5-abort-rect",
        x: 60,
        y: 160,
        width: 80,
        height: 60,
      });
      API.setElements([frame, dragged]);
      API.setSelectedElements([dragged]);

      const observedFrames: (string | null)[] = [];
      const unsub = h.app.api.onStateChange("frameToHighlight", (f) => {
        observedFrames.push(f?.id ?? null);
      });
      const staticRenderSpy = vi.spyOn(StaticScene, "renderStaticScene");
      const interactiveRenderSpy = vi.spyOn(
        InteractiveScene,
        "renderInteractiveScene",
      );

      try {
        const mouse = new Pointer("mouse");

        // Case A: non-null direct over null React state -> host updateScene aborts drag
        mouse.downAt(100, 190);
        mouse.moveTo(130, 190);
        observedFrames.length = 0;
        mouse.moveTo(400, 220);
        expect(h.state.frameToHighlight).toBeNull();
        expect(h.app.api.getAppState().frameToHighlight?.id).toBe(frame.id);
        expect(observedFrames).toEqual([frame.id]);

        act(() => {
          h.app.api.updateScene({
            appState: { selectedElementsAreBeingDragged: false },
          });
        });
        expect(h.state.frameToHighlight).toBeNull();
        expect(h.app.api.getAppState().frameToHighlight).toBeNull();
        expect(observedFrames).toEqual([frame.id, null]);
        expect(
          staticRenderSpy.mock.calls.at(-1)?.[0].appState.frameToHighlight,
        ).toBeNull();
        expect(
          interactiveRenderSpy.mock.calls.at(-1)?.[0].appState.frameToHighlight,
        ).toBeNull();
        mouse.upAt(400, 220);

        // Case B: null direct over null React state (null -> frame -> null) -> host abort emits 0 duplicate null
        const draggedB = { ...dragged, x: 60, y: 160, frameId: null };
        API.setElements([frame, draggedB]);
        API.setSelectedElements([draggedB]);
        mouse.downAt(100, 190);
        mouse.moveTo(130, 190);
        observedFrames.length = 0;
        mouse.moveTo(400, 220);
        mouse.moveTo(140, 220);
        expect(observedFrames).toEqual([frame.id, null]);
        act(() => {
          h.app.api.updateScene({
            appState: { selectedElementsAreBeingDragged: false },
          });
        });
        expect(observedFrames).toEqual([frame.id, null]);
        mouse.upAt(140, 220);

        // Case C: Escape mid-drag is safely ignored (#83), while programmatic actionDeselect
        // still flushes directFrameToHighlight and canvas highlight
        const draggedC = { ...dragged, x: 60, y: 160, frameId: null };
        API.setElements([frame, draggedC]);
        API.setSelectedElements([draggedC]);
        mouse.downAt(100, 190);
        mouse.moveTo(130, 190);
        observedFrames.length = 0;
        mouse.moveTo(400, 220);
        expect(h.app.api.getAppState().frameToHighlight?.id).toBe(frame.id);
        Keyboard.keyPress("Escape");
        expect(h.app.api.getAppState().frameToHighlight?.id).toBe(frame.id);
        expect(h.app.api.getAppState().selectedElementIds).toEqual({
          [draggedC.id]: true,
        });
        act(() => {
          h.app.actionManager.executeAction(actionDeselect);
        });
        expect(h.app.api.getAppState().frameToHighlight).toBeNull();
        expect(observedFrames).toEqual([frame.id, null]);
        expect(
          staticRenderSpy.mock.calls.at(-1)?.[0].appState.frameToHighlight,
        ).toBeNull();
        mouse.upAt(400, 220);

        // Case D: Move 1 inside frame (React state = frame), Direct Move 2 exits (direct = null),
        // then a REAL deferred throttleRAF Move 3 re-enters frame while viewModeEnabled flips true ->
        // onMove.flush() must supply post-flush frameToHighlight (committing frame membership)
        // AND keep observer / onChange free of stale resurrection!
        let deferMove = false;
        const throttleSpy = vi
          .spyOn(ReactUtils, "withBatchedUpdatesThrottled")
          .mockImplementation(((fn: (event?: unknown) => void) => {
            let lastArgs: [unknown] | null = null;
            const ret = ((event: unknown) => {
              if (deferMove) {
                lastArgs = [event];
                return;
              }
              ReactUtils.withBatchedUpdates(fn)(event);
            }) as ((event: unknown) => void) & {
              flush: () => void;
              cancel: () => void;
            };
            ret.flush = () => {
              if (lastArgs) {
                const args = lastArgs;
                lastArgs = null;
                ReactUtils.withBatchedUpdates(fn)(args[0]);
              }
            };
            ret.cancel = () => {
              lastArgs = null;
            };
            return ret;
          }) as typeof ReactUtils.withBatchedUpdatesThrottled);

        try {
          const draggedD = {
            ...dragged,
            x: 360,
            y: 180,
            frameId: frame.id,
          };
          API.setElements([frame, draggedD]);
          API.setSelectedElements([draggedD]);
          mouse.downAt(400, 210);
          mouse.moveTo(410, 210);
          expect(h.state.frameToHighlight?.id).toBe(frame.id);

          observedFrames.length = 0;
          onChange.mockClear();
          mouse.moveTo(100, 210);
          expect(h.state.frameToHighlight?.id).toBe(frame.id);
          expect(h.app.api.getAppState().frameToHighlight).toBeNull();
          expect(observedFrames).toEqual([null]);

          // Queue deferred Move 3 re-entering frame before viewModeEnabled flips true
          deferMove = true;
          mouse.moveTo(410, 210);
          deferMove = false;

          onChange.mockClear();
          rerender(
            React.createElement(Excalidraw, {
              handleKeyboardGlobally: true,
              viewModeEnabled: true,
              onChange,
            }),
          );
          expect(h.state.frameToHighlight).toBeNull();
          expect(h.app.api.getAppState().frameToHighlight).toBeNull();
          // Flushed Move 3 re-entered frame before abort -> element must remain in frame!
          expect(h.elements.find((el) => el.id === dragged.id)?.frameId).toBe(
            frame.id,
          );
          // Zero stale frame resurrection and zero duplicate null
          expect(observedFrames).toEqual([null]);
          expect(
            onChange.mock.calls.every(
              (call) => call[1].frameToHighlight === null,
            ),
          ).toBe(true);
          mouse.upAt(410, 210);
        } finally {
          throttleSpy.mockRestore();
        }
      } finally {
        unsub();
      }
    });

    it("uses the direct canvas fast path during Frame resize with direct elementsToHighlight, live .frame-name DOM sync, and viewport fallback", async () => {
      mockBoundingClientRect({
        width: 800,
        height: 600,
        x: 0,
        left: 0,
        y: 0,
        top: 0,
        right: 800,
        bottom: 600,
      });

      await render(
        React.createElement(Excalidraw, {
          handleKeyboardGlobally: true,
        }),
      );

      const ownerDocument = GlobalTestState.interactiveCanvas.ownerDocument;
      const ownerWindow = ownerDocument.defaultView!;
      const { h } = ownerWindow;

      await waitFor(() => {
        expect(h.state.width).toBe(800);
        expect(h.state.height).toBe(600);
      });

      const frame = API.createElement({
        type: "frame",
        id: "shot5-resize-frame",
        x: 100,
        y: 100,
        width: 160,
        height: 140,
      });
      const box0 = API.createElement({
        type: "rectangle",
        id: "shot5-resize-box0",
        x: 68,
        y: 78,
        width: 24,
        height: 20,
      });
      const box1 = API.createElement({
        type: "rectangle",
        id: "shot5-resize-box1",
        x: 280,
        y: 120,
        width: 60,
        height: 60,
      });
      const box2 = API.createElement({
        type: "rectangle",
        id: "shot5-resize-box2",
        x: 380,
        y: 120,
        width: 60,
        height: 60,
      });
      API.setElements([frame, box0, box1, box2]);
      API.setSelectedElements([frame]);

      const frameNameId = `${h.app.id}-frame-name-${frame.id}`;
      const frameNameDiv = ownerDocument.getElementById(frameNameId);
      expect(frameNameDiv).not.toBeNull();

      const observedHighlights: (string[] | null)[] = [];
      const unsub = h.app.api.onStateChange("elementsToHighlight", (els) => {
        observedHighlights.push(els ? els.map((e) => e.id) : null);
      });
      const appRenderSpy = vi.spyOn(h.app, "render");
      const interactiveRenderSpy = vi.spyOn(
        InteractiveScene,
        "renderInteractiveScene",
      );

      try {
        const mouse = new Pointer("mouse");
        // Grab SE resize handle of frame at (260, 240)
        // Margin on SE handle is outside corner at ~(264, 244)
        mouse.downAt(264, 244);
        // Move 1 enters isResizing = true via React commit
        mouse.moveTo(290, 250);
        expect(h.state.isResizing).toBe(true);

        appRenderSpy.mockClear();
        interactiveRenderSpy.mockClear();
        observedHighlights.length = 0;

        // Move 2 expands frame to cover box1 (280..340) -> 0 App.render() calls!
        mouse.moveTo(360, 260);
        expect(appRenderSpy).not.toHaveBeenCalled();
        expect(
          h.app.api.getAppState().elementsToHighlight?.map((e) => e.id),
        ).toEqual([box1.id]);
        expect(
          interactiveRenderSpy.mock.calls
            .at(-1)?.[0]
            .appState.elementsToHighlight?.map((e) => e.id),
        ).toEqual([box1.id]);

        const resizedFrameAfterMove2 = h.elements.find(
          (el) => el.id === frame.id,
        )!;
        expect(frameNameDiv!.style.maxWidth).toBe(
          `${resizedFrameAfterMove2.width * h.state.zoom.value}px`,
        );

        // Move 3 expands frame to cover box1 & box2 (380..440) -> 0 App.render() calls!
        mouse.moveTo(470, 260);
        expect(appRenderSpy).not.toHaveBeenCalled();
        expect(
          h.app.api.getAppState().elementsToHighlight?.map((e) => e.id),
        ).toEqual([box1.id, box2.id]);
        expect(observedHighlights).toEqual([[box1.id], [box1.id, box2.id]]);

        const resizedFrameAfterMove3 = h.elements.find(
          (el) => el.id === frame.id,
        )!;
        expect(frameNameDiv!.style.left).toBe(
          `${resizedFrameAfterMove3.x + h.state.scrollX}px`,
        );
        expect(frameNameDiv!.style.bottom).toBe(
          `${
            h.state.height +
            FRAME_STYLE.nameOffsetY -
            (resizedFrameAfterMove3.y + h.state.scrollY) +
            h.state.offsetTop
          }px`,
        );
        expect(frameNameDiv!.style.maxWidth).toBe(
          `${resizedFrameAfterMove3.width * h.state.zoom.value}px`,
        );

        // pointerUp commits frame membership for box1 & box2 and clears elementsToHighlight to null
        mouse.upAt(470, 260);
        expect(h.app.api.getAppState().elementsToHighlight).toBeNull();
        expect(h.state.elementsToHighlight).toBeNull();
        expect(h.elements.find((el) => el.id === box1.id)?.frameId).toBe(
          frame.id,
        );
        expect(h.elements.find((el) => el.id === box2.id)?.frameId).toBe(
          frame.id,
        );
        expect(observedHighlights).toEqual([
          [box1.id],
          [box1.id, box2.id],
          null,
        ]);

        // NW handle resize updates .frame-name left/bottom/maxWidth live with 0 App.render calls,
        // brings box0 into directElementsToHighlight, and host abort clears directElementsToHighlight cleanly
        const currentFrame = h.elements.find((el) => el.id === frame.id)!;
        mouse.downAt(currentFrame.x - 4, currentFrame.y - 4);
        mouse.moveTo(currentFrame.x - 8, currentFrame.y - 8);
        expect(h.state.isResizing).toBe(true);
        expect(h.state.elementsToHighlight?.map((e) => e.id)).toEqual([
          box1.id,
          box2.id,
        ]);
        const move1FrameSnapshot = {
          ...frame,
          x: h.elements.find((el) => el.id === frame.id)!.x,
          y: h.elements.find((el) => el.id === frame.id)!.y,
          width: h.elements.find((el) => el.id === frame.id)!.width,
          height: h.elements.find((el) => el.id === frame.id)!.height,
        };

        appRenderSpy.mockClear();
        mouse.moveTo(currentFrame.x - 45, currentFrame.y - 35);
        expect(appRenderSpy).not.toHaveBeenCalled();
        expect(
          h.app.api.getAppState().elementsToHighlight?.map((e) => e.id),
        ).toEqual([box1.id, box2.id, box0.id]);
        const nwFrame = h.elements.find((el) => el.id === frame.id)!;
        const liveDiv = ownerDocument.getElementById(frameNameId)!;
        expect(liveDiv.style.left).toBe(`${nwFrame.x + h.state.scrollX}px`);
        expect(liveDiv.style.bottom).toBe(
          `${
            h.state.height +
            FRAME_STYLE.nameOffsetY -
            (nwFrame.y + h.state.scrollY) +
            h.state.offsetTop
          }px`,
        );
        expect(liveDiv.style.maxWidth).toBe(
          `${nwFrame.width * h.state.zoom.value}px`,
        );

        // Host abort via updateScene({ isResizing: false }) clears directElementsToHighlight,
        // and reverting frame geometry back to Move 1's exact committed React Fiber style
        // must re-sync `.frame-name` inline styles (no stale DOM style stuck at Move 2!).
        act(() => {
          h.app.api.updateScene({
            elements: [move1FrameSnapshot, box0, box1, box2],
            appState: { isResizing: false },
          });
        });
        expect(h.app.api.getAppState().elementsToHighlight).toBeNull();
        expect(h.state.elementsToHighlight).toBeNull();
        const resyncedDiv = ownerDocument.getElementById(frameNameId)!;
        expect(resyncedDiv.style.left).toBe(
          `${move1FrameSnapshot.x + h.state.scrollX}px`,
        );
        expect(resyncedDiv.style.bottom).toBe(
          `${
            h.state.height +
            FRAME_STYLE.nameOffsetY -
            (move1FrameSnapshot.y + h.state.scrollY) +
            h.state.offsetTop
          }px`,
        );
        expect(resyncedDiv.style.maxWidth).toBe(
          `${move1FrameSnapshot.width * h.state.zoom.value}px`,
        );
        mouse.upAt(currentFrame.x - 45, currentFrame.y - 35);

        // Viewport-crossing fallback: shrinking frame completely offscreen to the right
        // triggers React fallback to unmount .frame-name cleanly.
        const offFrame = API.createElement({
          type: "frame",
          id: "shot5-offscreen-frame",
          x: 740,
          y: 120,
          width: 200,
          height: 160,
        });
        API.setElements([offFrame]);
        API.setSelectedElements([offFrame]);
        const edgeNameId = `${h.app.id}-frame-name-${offFrame.id}`;
        expect(ownerDocument.getElementById(edgeNameId)).not.toBeNull();

        // Grab W (left) handle of offFrame at x = 740 - 4 = 736, y = 200
        mouse.downAt(736, 200);
        mouse.moveTo(750, 200);
        expect(h.state.isResizing).toBe(true);
        appRenderSpy.mockClear();

        // Drag W edge far right past x = 800 (+ stroke/title padding) so frame leaves viewport
        mouse.moveTo(920, 200);
        expect(appRenderSpy).toHaveBeenCalled();
        expect(ownerDocument.getElementById(edgeNameId)).toBeNull();
        mouse.upAt(920, 200);
      } finally {
        unsub();
      }
    });
  });

  describe("12. Drag Shot 6a — Incremental Viewport Visibility Cache (Renderer.ts) & Scalar isElementInViewport", () => {
    it("incrementally re-checks only mutated elements on unchanged viewport and preserves exact scene z-order on edge crossings", async () => {
      const ElementModule = await import("@excalidraw/element");
      const getBoundsSpy = vi.spyOn(ElementModule.ElementBounds, "getBounds");

      try {
        const scene = new Scene();
        const rects: Mutable<ExcalidrawRectangleElement>[] = [];
        for (let i = 0; i < 60; i++) {
          rects.push(
            newElement({
              type: "rectangle",
              x: i < 30 ? 40 + (i % 6) * 80 : 2000 + i * 20,
              y: 40 + Math.floor(i / 6) * 50,
              width: 50,
              height: 30,
              version: 1,
              versionNonce: 1000 + i,
            }) as Mutable<ExcalidrawRectangleElement>,
          );
        }
        scene.replaceAllElements(rects);

        const renderer = new Renderer(scene);
        const appState = createAppState({
          width: 800,
          height: 600,
          scrollX: 0,
          scrollY: 0,
          offsetLeft: 0,
          offsetTop: 0,
          zoom: { value: 1 as NormalizedZoomValue },
        });
        const baseOpts = {
          zoom: appState.zoom,
          offsetLeft: appState.offsetLeft,
          offsetTop: appState.offsetTop,
          scrollX: appState.scrollX,
          scrollY: appState.scrollY,
          height: appState.height,
          width: appState.width,
          editingTextElement: null,
          newElement: null,
          selectedElements: [] as NonDeletedExcalidrawElement[],
          selectedElementsAreBeingDragged: false,
          frameToHighlight: null,
        };

        // Cold build checks all 60 elements once.
        const initial = renderer.getRenderableElements(baseOpts);
        expect(getBoundsSpy).toHaveBeenCalledTimes(60);
        expect(initial.visibleElements.map((el) => el.id)).toEqual(
          rects.slice(0, 30).map((el) => el.id),
        );

        // Mutating 1 visible element while staying in view: checks ONLY that 1
        // element and reuses the exact visibleElements array reference.
        getBoundsSpy.mockClear();
        scene.mutateElement(rects[5], { x: rects[5].x + 15 });
        const afterInViewMove = renderer.getRenderableElements(baseOpts);
        expect(getBoundsSpy).toHaveBeenCalledTimes(1);
        expect(getBoundsSpy.mock.calls[0][0]).toBe(rects[5]);
        expect(afterInViewMove.visibleElements).toBe(initial.visibleElements);

        // Moving element #5 out of the viewport: checks ONLY that 1 element
        // and removes it while preserving exact scene z-order.
        getBoundsSpy.mockClear();
        scene.mutateElement(rects[5], { x: 5000 });
        const afterExit = renderer.getRenderableElements(baseOpts);
        expect(getBoundsSpy).toHaveBeenCalledTimes(1);
        expect(afterExit.visibleElements).not.toBe(initial.visibleElements);
        expect(afterExit.visibleElements.map((el) => el.id)).toEqual(
          rects
            .slice(0, 30)
            .filter((el) => el.id !== rects[5].id)
            .map((el) => el.id),
        );

        // Moving element #5 back in and element #45 into view: preserves exact z-order.
        getBoundsSpy.mockClear();
        scene.mutateElement(
          rects[5],
          { x: 100 },
          { informMutation: false, isDragging: true },
        );
        scene.mutateElement(rects[45], { x: 200, y: 120 });
        const afterReenter = renderer.getRenderableElements(baseOpts);
        expect(getBoundsSpy).toHaveBeenCalledTimes(2);
        expect(afterReenter.visibleElements.map((el) => el.id)).toEqual([
          ...rects.slice(0, 30).map((el) => el.id),
          rects[45].id,
        ]);

        // Viewport pan reuses persistent SoA cullBounds (0 bounds recomputes)
        // while still producing exact visibility parity.
        getBoundsSpy.mockClear();
        const afterPan = renderer.getRenderableElements({
          ...baseOpts,
          scrollX: -50,
        });
        expect(getBoundsSpy).toHaveBeenCalledTimes(0);
        expect(afterPan.visibleElements.map((el) => el.id)).toEqual(
          rects
            .filter((el) =>
              ElementModule.isElementInViewport(
                el,
                baseOpts.width,
                baseOpts.height,
                {
                  zoom: baseOpts.zoom,
                  offsetLeft: baseOpts.offsetLeft,
                  offsetTop: baseOpts.offsetTop,
                  scrollX: -50,
                  scrollY: baseOpts.scrollY,
                },
                scene.getNonDeletedElementsMap(),
              ),
            )
            .map((el) => el.id),
        );

        // destroy() clears viewport visibility cache cleanly and forces a full rebuild.
        renderer.destroy({} as HTMLCanvasElement);
        getBoundsSpy.mockClear();
        renderer.getRenderableElements({
          ...baseOpts,
          scrollX: -50,
        });
        expect(getBoundsSpy).toHaveBeenCalledTimes(60);
      } finally {
        getBoundsSpy.mockRestore();
      }
    });

    it("always re-evaluates version: 0 elements, arrow-bound labels, and labeled linear containers", () => {
      const scene = new Scene();

      // 1. version === 0 element mutated without bumping version
      const v0Rect = newElement({
        type: "rectangle",
        x: 50,
        y: 50,
        width: 40,
        height: 40,
        versionNonce: 1,
      }) as Mutable<ExcalidrawRectangleElement>;
      v0Rect.version = 0;

      // 2. Arrow starting off-screen with a bound text label whose own version
      //    does NOT change when the arrow is dragged into the viewport
      const arrow = newArrowElement({
        type: "arrow",
        x: 1500,
        y: 200,
        width: 200,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(200, 0)],
        version: 1,
        versionNonce: 200,
      }) as Mutable<ExcalidrawArrowElement>;
      const arrowLabel = newTextElement({
        x: 1580,
        y: 190,
        text: "edge",
        width: 40,
        height: 20,
        containerId: arrow.id,
        version: 1,
        versionNonce: 201,
      }) as Mutable<ExcalidrawTextElementWithContainer>;
      arrow.boundElements = [{ id: arrowLabel.id, type: "text" }];

      // 3. Rectangle with bound text (non-arrow container: rect-bound text
      //    moves with its own coords and has no arrow external dep)
      const labeledRect = newElement({
        type: "rectangle",
        x: 100,
        y: 100,
        width: 80,
        height: 50,
        version: 1,
        versionNonce: 300,
      }) as Mutable<ExcalidrawRectangleElement>;
      const rectLabel = newTextElement({
        x: 110,
        y: 115,
        text: "box",
        width: 60,
        height: 20,
        containerId: labeledRect.id,
        version: 1,
        versionNonce: 301,
      }) as Mutable<ExcalidrawTextElementWithContainer>;
      labeledRect.boundElements = [{ id: rectLabel.id, type: "text" }];

      scene.replaceAllElements([
        v0Rect,
        arrow,
        arrowLabel,
        labeledRect,
        rectLabel,
      ]);
      // Reset after replaceAllElements (syncInvalidIndices assigns index & bumps version).
      v0Rect.version = 0;

      const renderer = new Renderer(scene);
      const baseOpts = {
        zoom: { value: 1 as NormalizedZoomValue },
        offsetLeft: 0,
        offsetTop: 0,
        scrollX: 0,
        scrollY: 0,
        height: 600,
        width: 800,
        editingTextElement: null,
        newElement: null,
        selectedElements: [] as NonDeletedExcalidrawElement[],
        selectedElementsAreBeingDragged: false,
        frameToHighlight: null,
      };

      const initialIds = renderer
        .getRenderableElements(baseOpts)
        .visibleElements.map((el) => el.id);
      expect(initialIds).toEqual([v0Rect.id, labeledRect.id, rectLabel.id]);

      // In-place mutation of version: 0 element (keeping version === 0) + scene update
      v0Rect.x = 5000;
      scene.triggerUpdate();
      const afterV0Exit = renderer
        .getRenderableElements(baseOpts)
        .visibleElements.map((el) => el.id);
      expect(afterV0Exit).toEqual([labeledRect.id, rectLabel.id]);

      // Dragging the arrow into the viewport without mutating arrowLabel's version
      // MUST make both arrow and arrowLabel visible.
      const prevLabelVersion = arrowLabel.version;
      const prevLabelNonce = arrowLabel.versionNonce;
      scene.mutateElement(arrow, { x: 200 });
      expect(arrowLabel.version).toBe(prevLabelVersion);
      expect(arrowLabel.versionNonce).toBe(prevLabelNonce);
      const afterArrowEnter = renderer
        .getRenderableElements(baseOpts)
        .visibleElements.map((el) => el.id);
      expect(afterArrowEnter).toEqual([
        arrow.id,
        arrowLabel.id,
        labeledRect.id,
        rectLabel.id,
      ]);

      // Moving the arrow back off-screen hides both arrow and arrowLabel again.
      scene.mutateElement(arrow, { x: 2500 });
      const afterArrowExit = renderer
        .getRenderableElements(baseOpts)
        .visibleElements.map((el) => el.id);
      expect(afterArrowExit).toEqual([labeledRect.id, rectLabel.id]);
    });

    it("scalar isElementInViewport matches exact bleed rules for strokeWidth edge cases, freedraw, arrowheads, and frame titles", () => {
      const view = {
        zoom: { value: 0.5 as NormalizedZoomValue },
        offsetLeft: 0,
        offsetTop: 0,
        scrollX: 0,
        scrollY: 0,
      };
      // Viewport in scene coords: [0, 0, 1600, 1200] (width=800, height=600 at zoom=0.5)
      const nanStrokeRect = newElement({
        type: "rectangle",
        x: -25,
        y: 100,
        width: 20,
        height: 20,
        strokeWidth: Number.NaN,
      });
      const infStrokeRect = newElement({
        type: "rectangle",
        x: -25,
        y: 100,
        width: 20,
        height: 20,
        strokeWidth: Number.POSITIVE_INFINITY,
      });
      const negStrokeRect = newElement({
        type: "rectangle",
        x: -25,
        y: 100,
        width: 20,
        height: 20,
        strokeWidth: -10,
      });
      // Arrowhead bleed (40px): right edge at x = -30 stays visible because -30 + 40 >= 0
      const arrowheadEdge = newArrowElement({
        type: "arrow",
        x: -130,
        y: 100,
        width: 100,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(100, 0)],
        endArrowhead: "arrow",
      });
      const bareArrowEdge = newArrowElement({
        type: "arrow",
        x: -130,
        y: 100,
        width: 100,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(100, 0)],
        startArrowhead: null,
        endArrowhead: null,
        strokeWidth: 2,
      });
      // Frame title bleed at zoom=0.5: (nameOffsetY=5 + 14*1.25=17.5)/0.5 = 45px above y1
      const titleJustBelowBottom = newFrameElement({
        x: 100,
        y: 1230, // 30px below viewport bottom (1200), within 45px frame title bleed
        width: 200,
        height: 150,
      });
      const titleTooFarBelow = newFrameElement({
        x: 100,
        y: 1260, // 60px below viewport bottom, outside 45px frame title bleed
        width: 200,
        height: 150,
      });
      // Freedraw bleed: strokeWidth * 4.25 = 42.5px for strokeWidth=10
      const freedrawEdge = newFreeDrawElement({
        type: "freedraw",
        x: -35,
        y: 100,
        width: 10,
        height: 10,
        strokeWidth: 10,
        simulatePressure: true,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(10, 10)],
      });

      const all = [
        nanStrokeRect,
        infStrokeRect,
        negStrokeRect,
        arrowheadEdge,
        bareArrowEdge,
        titleJustBelowBottom,
        titleTooFarBelow,
        freedrawEdge,
      ];
      const map = arrayToMap(all);

      expect(isElementInViewport(nanStrokeRect, 800, 600, view, map)).toBe(
        false,
      );
      expect(isElementInViewport(infStrokeRect, 800, 600, view, map)).toBe(
        false,
      );
      expect(isElementInViewport(negStrokeRect, 800, 600, view, map)).toBe(
        false,
      );
      expect(isElementInViewport(arrowheadEdge, 800, 600, view, map)).toBe(
        true,
      );
      expect(isElementInViewport(bareArrowEdge, 800, 600, view, map)).toBe(
        false,
      );
      expect(
        isElementInViewport(titleJustBelowBottom, 800, 600, view, map),
      ).toBe(true);
      expect(isElementInViewport(titleTooFarBelow, 800, 600, view, map)).toBe(
        false,
      );
      expect(isElementInViewport(freedrawEdge, 800, 600, view, map)).toBe(true);
    });

    it("invalidates getVisibleElementsWithRenderOffsets on in-place element mutations even when document visibility is unchanged", async () => {
      const ElementModule = await import("@excalidraw/element");
      const inViewportSpy = vi.spyOn(ElementModule, "isElementInViewport");

      try {
        const scene = new Scene();
        // Repro 1: rectA is document-visible [50..100], visually offscreen [-150..-100] with offset -200
        const rectA = newElement({
          type: "rectangle",
          x: 50,
          y: 100,
          width: 50,
          height: 50,
          version: 1,
          versionNonce: 11,
        }) as Mutable<ExcalidrawRectangleElement>;
        // Repro 2: rectB is document-offscreen [1500..1550], visually offscreen [1300..1350] with offset -200
        const rectB = newElement({
          type: "rectangle",
          x: 1500,
          y: 100,
          width: 50,
          height: 50,
          version: 1,
          versionNonce: 12,
        }) as Mutable<ExcalidrawRectangleElement>;
        scene.replaceAllElements([rectA, rectB]);

        const renderer = new Renderer(scene);
        const appState = createAppState({
          width: 800,
          height: 600,
          scrollX: 0,
          scrollY: 0,
          offsetLeft: 0,
          offsetTop: 0,
          zoom: { value: 1 as NormalizedZoomValue },
        });
        const baseOpts = {
          zoom: appState.zoom,
          offsetLeft: appState.offsetLeft,
          offsetTop: appState.offsetTop,
          scrollX: appState.scrollX,
          scrollY: appState.scrollY,
          height: appState.height,
          width: appState.width,
          editingTextElement: null,
          newElement: null,
          selectedElements: [] as NonDeletedExcalidrawElement[],
          selectedElementsAreBeingDragged: false,
          frameToHighlight: null,
        };
        const offsets: ElementRenderOffsets = new Map([
          [rectA.id, { x: -200, y: 0 }],
          [rectB.id, { x: -200, y: 0 }],
        ]);

        const r0 = renderer.getRenderableElements(baseOpts);
        expect(r0.visibleElements.map((el) => el.id)).toEqual([rectA.id]);
        const v0 = renderer.getVisibleElementsWithRenderOffsets(
          r0.visibleElements,
          r0.elementsMap,
          appState,
          offsets,
        );
        expect(v0).toEqual([]);

        // Unchanged scene + same offsets reference: memo-hits with 0 isElementInViewport calls
        inViewportSpy.mockClear();
        const v0Repeat = renderer.getVisibleElementsWithRenderOffsets(
          r0.visibleElements,
          r0.elementsMap,
          appState,
          offsets,
        );
        expect(v0Repeat).toBe(v0);
        expect(inViewportSpy).not.toHaveBeenCalled();

        // Repro 1: mutate rectA in place to x=400 (still document-visible so
        // r1.visibleElements === r0.visibleElements, but visually now [200..250]!)
        scene.mutateElement(rectA, { x: 400 });
        const r1 = renderer.getRenderableElements(baseOpts);
        expect(r1.visibleElements).toBe(r0.visibleElements);
        const v1 = renderer.getVisibleElementsWithRenderOffsets(
          r1.visibleElements,
          r1.elementsMap,
          appState,
          offsets,
        );
        expect(v1.map((el) => el.id)).toEqual([rectA.id]);

        // Repro 2: mutate rectB in place to x=900 (still document-offscreen so
        // r2.visibleElements === r1.visibleElements, but visually now [700..750]!)
        scene.mutateElement(rectB, { x: 900 });
        const r2 = renderer.getRenderableElements(baseOpts);
        expect(r2.visibleElements).toBe(r1.visibleElements);
        const v2 = renderer.getVisibleElementsWithRenderOffsets(
          r2.visibleElements,
          r2.elementsMap,
          appState,
          offsets,
        );
        expect(v2.map((el) => el.id)).toEqual([rectA.id, rectB.id]);

        // Also verify informMutation: false (framed newElement drag-sizing) invalidation
        scene.mutateElement(
          rectA,
          { x: 50 },
          { informMutation: false, isDragging: true },
        );
        const r3 = renderer.getRenderableElements({
          ...baseOpts,
          newElement: {
            ...rectA,
            isDeleted: false,
            frameId: "f1",
          },
        });
        expect(r3.visibleElements).toBe(r2.visibleElements);
        const v3 = renderer.getVisibleElementsWithRenderOffsets(
          r3.visibleElements,
          r3.elementsMap,
          appState,
          offsets,
        );
        expect(v3.map((el) => el.id)).toEqual([rectB.id]);
      } finally {
        inViewportSpy.mockRestore();
      }
    });
  });

  describe("13. Drag Shot 6b — Fast getSelectedElements, Bitmask Scene Cache & Hot UI Panel Routing", () => {
    it("getSelectedElements uses O(1) Map.get for single selection and matches full semantics across empty, deleted, bound-text, frame-children, and multi-select cases", async () => {
      const ElementModule = await import("@excalidraw/element");
      const { getSelectedElements, showSelectedShapeActions } = ElementModule;

      const frame = newFrameElement({
        x: 0,
        y: 0,
        width: 400,
        height: 300,
      });
      const childA = newElement({
        type: "rectangle",
        x: 20,
        y: 20,
        width: 80,
        height: 60,
        frameId: frame.id,
      }) as Mutable<ExcalidrawRectangleElement>;
      const childAText = newTextElement({
        x: 30,
        y: 35,
        text: "childA",
        width: 50,
        height: 20,
        containerId: childA.id,
        frameId: frame.id,
      }) as Mutable<ExcalidrawTextElementWithContainer>;
      childA.boundElements = [{ id: childAText.id, type: "text" }];

      const childB = newElement({
        type: "rectangle",
        x: 140,
        y: 20,
        width: 80,
        height: 60,
        frameId: frame.id,
      });
      const deletedRect = newElement({
        type: "rectangle",
        x: 500,
        y: 500,
        width: 40,
        height: 40,
      }) as Mutable<ExcalidrawRectangleElement>;
      deletedRect.isDeleted = true;
      const solo = newElement({
        type: "rectangle",
        x: 600,
        y: 100,
        width: 60,
        height: 60,
      });

      const arr: ExcalidrawElement[] = [
        childA,
        childAText,
        childB,
        frame,
        deletedRect,
        solo,
      ];
      const map = arrayToMap(arr);

      // 1. Empty / falsy selectedElementIds -> O(1) [] without iterating Map
      const valuesSpy = vi.spyOn(map, "values");
      expect(getSelectedElements(map, { selectedElementIds: {} })).toEqual([]);
      expect(
        getSelectedElements(map, {
          selectedElementIds: { [solo.id]: false as unknown as true },
        }),
      ).toEqual([]);
      expect(valuesSpy).not.toHaveBeenCalled();

      // 2. Single-selected on Map (default opts) -> O(1) Map.get, 0 map.values() calls
      expect(
        getSelectedElements(map, { selectedElementIds: { [solo.id]: true } }),
      ).toEqual([solo]);
      expect(valuesSpy).not.toHaveBeenCalled();

      // 3. Single-selected deleted element on Map & Array logs invariant error and skips it
      const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        expect(
          getSelectedElements(map, {
            selectedElementIds: { [deletedRect.id]: true },
          }),
        ).toEqual([]);
        expect(errSpy).toHaveBeenCalledTimes(1);
        expect(valuesSpy).not.toHaveBeenCalled();

        expect(
          getSelectedElements(arr, {
            selectedElementIds: { [deletedRect.id]: true },
          }),
        ).toEqual([]);
        expect(errSpy).toHaveBeenCalledTimes(2);
      } finally {
        errSpy.mockRestore();
      }
      valuesSpy.mockRestore();

      // 4. includeBoundTextElement on single & multi selection across Map & Array
      expect(
        getSelectedElements(
          map,
          { selectedElementIds: { [childA.id]: true } },
          { includeBoundTextElement: true },
        ).map((el) => el.id),
      ).toEqual([childA.id, childAText.id]);
      expect(
        getSelectedElements(
          arr,
          { selectedElementIds: { [childA.id]: true } },
          { includeBoundTextElement: true },
        ).map((el) => el.id),
      ).toEqual([childA.id, childAText.id]);

      // 5. includeElementsInFrames preserves frame children before frame & deduplicates
      const withFrameMap = getSelectedElements(
        map,
        { selectedElementIds: { [frame.id]: true, [childA.id]: true } },
        { includeElementsInFrames: true },
      ).map((el) => el.id);
      const withFrameArr = getSelectedElements(
        arr,
        { selectedElementIds: { [frame.id]: true, [childA.id]: true } },
        { includeElementsInFrames: true },
      ).map((el) => el.id);
      expect(withFrameMap).toEqual([
        childA.id,
        childAText.id,
        childB.id,
        frame.id,
      ]);
      expect(withFrameArr).toEqual(withFrameMap);

      // 6. showSelectedShapeActions parity
      const nonDeleted = arr.filter(
        (el): el is NonDeletedExcalidrawElement => !el.isDeleted,
      );
      expect(
        showSelectedShapeActions(
          createAppState({ selectedElementIds: {} }),
          nonDeleted,
        ),
      ).toBe(false);
      expect(
        showSelectedShapeActions(
          createAppState({ selectedElementIds: { [deletedRect.id]: true } }),
          nonDeleted,
        ),
      ).toBe(false);
      expect(
        showSelectedShapeActions(
          createAppState({ selectedElementIds: { [solo.id]: true } }),
          nonDeleted,
        ),
      ).toBe(true);
    });

    it("Scene.getSelectedElements caches all 4 bitmask option combinations independently and preserves custom-elements isolation", () => {
      const scene = new Scene();
      const frame = newFrameElement({
        x: 0,
        y: 0,
        width: 300,
        height: 200,
      });
      const box = newElement({
        type: "rectangle",
        x: 20,
        y: 20,
        width: 80,
        height: 50,
        frameId: frame.id,
      }) as Mutable<ExcalidrawRectangleElement>;
      const boxLabel = newTextElement({
        x: 30,
        y: 30,
        text: "lbl",
        width: 40,
        height: 20,
        containerId: box.id,
        frameId: frame.id,
      }) as Mutable<ExcalidrawTextElementWithContainer>;
      box.boundElements = [{ id: boxLabel.id, type: "text" }];
      const outside = newElement({
        type: "rectangle",
        x: 500,
        y: 50,
        width: 60,
        height: 40,
      });

      scene.replaceAllElements([box, boxLabel, frame, outside]);

      const selectedIds = {
        [frame.id]: true as const,
        [box.id]: true as const,
      };

      const m0 = scene.getSelectedElements({ selectedElementIds: selectedIds });
      const m1 = scene.getSelectedElements({
        selectedElementIds: selectedIds,
        includeBoundTextElement: true,
      });
      const m2 = scene.getSelectedElements({
        selectedElementIds: selectedIds,
        includeElementsInFrames: true,
      });
      const m3 = scene.getSelectedElements({
        selectedElementIds: selectedIds,
        includeBoundTextElement: true,
        includeElementsInFrames: true,
      });

      expect(m0.map((el) => el.id)).toEqual([box.id, frame.id]);
      expect(m1.map((el) => el.id)).toEqual([box.id, boxLabel.id, frame.id]);
      expect(m2.map((el) => el.id)).toEqual([box.id, boxLabel.id, frame.id]);
      expect(m3.map((el) => el.id)).toEqual([box.id, boxLabel.id, frame.id]);

      // All 4 bitmask slots stay cached independently (exact reference hits)
      expect(
        scene.getSelectedElements({ selectedElementIds: selectedIds }),
      ).toBe(m0);
      expect(
        scene.getSelectedElements({
          selectedElementIds: selectedIds,
          includeBoundTextElement: true,
        }),
      ).toBe(m1);
      expect(
        scene.getSelectedElements({
          selectedElementIds: selectedIds,
          includeElementsInFrames: true,
        }),
      ).toBe(m2);
      expect(
        scene.getSelectedElements({
          selectedElementIds: selectedIds,
          includeBoundTextElement: true,
          includeElementsInFrames: true,
        }),
      ).toBe(m3);

      // Custom elements argument neither hits nor pollutes scene cache
      const customRes = scene.getSelectedElements({
        selectedElementIds: selectedIds,
        elements: [outside],
      });
      expect(customRes).toEqual([]);
      expect(
        scene.getSelectedElements({ selectedElementIds: selectedIds }),
      ).toBe(m0);

      // New selectedElementIds reference invalidates all 4 slots
      const nextSelectedIds = { [outside.id]: true as const };
      expect(
        scene.getSelectedElements({ selectedElementIds: nextSelectedIds }),
      ).toEqual([outside]);

      // destroy() clears all cached slots cleanly
      scene.destroy();
      expect(
        scene.getSelectedElements({ selectedElementIds: nextSelectedIds }),
      ).toEqual([]);
    });

    it("resolveColorTarget produces identical targets with and without precomputed elementsMap and selectedElements", async () => {
      const { resolveColorTarget } = await import("../../actions/colorTargets");
      const scene = new Scene();
      const rect = newElement({
        type: "rectangle",
        x: 10,
        y: 10,
        width: 80,
        height: 60,
      });
      const label = newTextElement({
        x: 20,
        y: 25,
        text: "hello",
        width: 40,
        height: 20,
        containerId: rect.id,
      });
      scene.replaceAllElements([rect, label]);
      const allEls = scene.getElementsIncludingDeleted();
      const appState = createAppState({
        selectedElementIds: { [rect.id]: true },
      });

      for (const prop of ["strokeColor", "backgroundColor"] as const) {
        const baseline = resolveColorTarget(appState, allEls, prop);
        const fast = resolveColorTarget(appState, allEls, prop, {
          elementsMap: scene.getElementsMapIncludingDeleted(),
          selectedElements: scene.getSelectedElements({
            selectedElementIds: appState.selectedElementIds,
            includeBoundTextElement: prop === "strokeColor",
          }),
        });
        expect(fast).toEqual(baseline);
      }
    });
  });

  describe("14. Drag Shot 6c — Scalar boundsContainBounds, Disjoint Pre-Reject in elementsOverlappingBBox & Type-First isBoundToContainer", () => {
    it("scalar boundsContainBounds and doBoundsIntersect match exact edge semantics on touching, 0-width, inverted, and NaN bounds", async () => {
      const { boundsContainBounds, doBoundsIntersect, isBoundToContainer } =
        await import("@excalidraw/element");

      expect(boundsContainBounds([0, 0, 100, 100], [0, 0, 100, 100])).toBe(
        true,
      );
      expect(boundsContainBounds([0, 0, 100, 100], [0, 20, 0, 80])).toBe(true);
      expect(boundsContainBounds([0, 0, 100, 100], [-1, 20, 50, 80])).toBe(
        false,
      );
      expect(boundsContainBounds([100, 0, 0, 100], [20, 20, 40, 40])).toBe(
        false,
      );
      expect(
        boundsContainBounds([0, 0, 100, 100], [Number.NaN, 10, 50, 50]),
      ).toBe(false);

      expect(doBoundsIntersect([0, 0, 50, 50], [50, 0, 100, 50])).toBe(false);
      expect(doBoundsIntersect([0, 0, 51, 50], [50, 0, 100, 50])).toBe(true);
      expect(doBoundsIntersect(null, [0, 0, 10, 10])).toBe(false);
      expect(
        doBoundsIntersect([0, 0, 100, 100], [10, Number.NaN, 50, 50]),
      ).toBe(false);

      const rect = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 50,
        height: 50,
      });
      const freeText = newTextElement({
        x: 0,
        y: 0,
        text: "free",
        width: 40,
        height: 20,
      });
      const boundText = newTextElement({
        x: 5,
        y: 5,
        text: "bound",
        width: 40,
        height: 20,
        containerId: rect.id,
      });
      expect(isBoundToContainer(null)).toBe(false);
      expect(isBoundToContainer(rect)).toBe(false);
      expect(isBoundToContainer(freeText)).toBe(false);
      expect(isBoundToContainer(boundText)).toBe(true);
    });

    it("elementsOverlappingBBox preserves group expansion/pruning, frame-clipped containment, arrow labels, touching 0-width lines, and empty selection", async () => {
      const { elementsOverlappingBBox } = await import("@excalidraw/element");

      // Group spanning inside + far outside the selection box
      const grpInside = newElement({
        type: "rectangle",
        x: 120,
        y: 120,
        width: 40,
        height: 40,
        groupIds: ["grp-span"],
      });
      const grpFarOutside = newElement({
        type: "rectangle",
        x: 2000,
        y: 2000,
        width: 40,
        height: 40,
        groupIds: ["grp-span"],
      });

      // Frame + child extending outside frame whose clipped portion IS contained in selection
      const frame = newFrameElement({
        x: 110,
        y: 110,
        width: 120,
        height: 120,
      });
      const clippedChild = newElement({
        type: "rectangle",
        x: 150,
        y: 150,
        width: 300, // extends past frame right edge (230), clipped to [150, 150, 230, 230]
        height: 40,
        frameId: frame.id,
      });

      // Arrow outside selection on the left whose bound label overlaps the selection box
      const labeledArrow = newArrowElement({
        type: "arrow",
        x: 20,
        y: 150,
        width: 120,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 0)],
      }) as Mutable<ExcalidrawArrowElement>;
      const arrowLabel = newTextElement({
        x: 80,
        y: 140,
        text: "wide-label-text",
        width: 90,
        height: 20,
        containerId: labeledArrow.id,
      }) as Mutable<ExcalidrawTextElementWithContainer>;
      labeledArrow.boundElements = [{ id: arrowLabel.id, type: "text" }];

      // 0-width vertical line sitting right on selectionX1 = 100 (roughness: 0 for exact x=100)
      const edgeLine = newLinearElement({
        type: "line",
        x: 100,
        y: 120,
        width: 0,
        height: 40,
        roughness: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 40)],
      });

      const all: ExcalidrawElement[] = [
        grpInside,
        grpFarOutside,
        clippedChild,
        frame,
        labeledArrow,
        arrowLabel,
        edgeLine,
      ];
      const map = arrayToMap(all);
      const box = [100, 100, 260, 260] as const;

      // Overlap mode: grpFarOutside MUST be pulled in because grpInside is hit!
      // Frame + clippedChild, labeledArrow, edgeLine are all overlapped.
      const overlapIds = elementsOverlappingBBox({
        elements: all,
        elementsMap: map,
        bounds: [box[0], box[1], box[2], box[3]],
        type: "overlap",
        includeStroke: false,
      }).map((el) => el.id);
      expect(overlapIds).toEqual([
        grpInside.id,
        grpFarOutside.id,
        clippedChild.id,
        frame.id,
        labeledArrow.id,
        arrowLabel.id,
        edgeLine.id,
      ]);

      // Overlap with excludeElementsInFrames: frame is contained so clippedChild is excluded.
      const overlapExcludeFrameChildren = elementsOverlappingBBox({
        elements: all,
        elementsMap: map,
        bounds: [box[0], box[1], box[2], box[3]],
        type: "overlap",
        excludeElementsInFrames: true,
        includeStroke: false,
      }).map((el) => el.id);
      expect(overlapExcludeFrameChildren).not.toContain(clippedChild.id);
      expect(overlapExcludeFrameChildren).toContain(frame.id);

      // Contain mode: grpInside MUST be pruned because grpFarOutside is NOT contained!
      // clippedChild (clipped to [150,150,230,190]) IS contained, as is frame & edgeLine.
      const containIds = elementsOverlappingBBox({
        elements: all,
        elementsMap: map,
        bounds: [box[0], box[1], box[2], box[3]],
        type: "contain",
        includeStroke: false,
      }).map((el) => el.id);
      expect(containIds).toEqual([clippedChild.id, frame.id, edgeLine.id]);

      // Empty box far away returns [] cleanly.
      expect(
        elementsOverlappingBBox({
          elements: all,
          elementsMap: map,
          bounds: [-9000, -9000, -8000, -8000],
          type: "contain",
          includeStroke: false,
        }),
      ).toEqual([]);
    });
  });

  describe("15. Drag Shot 6d — Direct SoA SnapCache, Stable Float64 LSD Radix Sort & Hoisted Pair Loop", () => {
    it("matches legacy SnapCache bit-for-bit across mixed shapes, -0/+0 ties, equal-minY stability, rotated freedraw, groups, and lazy materialization", () => {
      const elements: NonDeletedExcalidrawElement[] = [];

      // Dragged target
      const dragged = newElement({
        type: "rectangle",
        x: 50,
        y: 50,
        width: 60,
        height: 40,
      });
      elements.push(dragged);

      // Explicit -0 / +0 and equal-minY shapes (intentionally unsorted in X to test
      // horizontal -> vertical sort tie-break stability!)
      elements.push(
        newElement({
          type: "rectangle",
          x: 320,
          y: -0,
          width: 40,
          height: 30,
        }),
        newElement({
          type: "rectangle",
          x: -0,
          y: 0,
          width: 40,
          height: 30,
        }),
        newElement({
          type: "rectangle",
          x: 160,
          y: 0,
          width: 40,
          height: 30,
        }),
        newElement({
          type: "rectangle",
          x: -120.123456,
          y: -40.654321,
          width: 55.5,
          height: 35.25,
        }),
        // Wide frame spanning many elements
        newFrameElement({
          x: -200,
          y: -100,
          width: 1400,
          height: 900,
        }),
        // Unrotated freedraw with half-way rounding coordinate (1.0000005)
        newFreeDrawElement({
          type: "freedraw",
          x: 1.0000005,
          y: 220,
          width: 90,
          height: 45,
          angle: 0 as Radians,
          simulatePressure: true,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(45, 22.5),
            pointFrom<LocalPoint>(90, 45),
          ],
        }),
        // Rotated freedraw
        newFreeDrawElement({
          type: "freedraw",
          x: 260,
          y: 240,
          width: 80,
          height: 40,
          angle: 0.45 as Radians,
          simulatePressure: true,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(80, 15),
            pointFrom<LocalPoint>(30, 40),
          ],
        }),
        // Rotated diamond & ellipse (midpoint snap shapes)
        newElement({
          type: "diamond",
          x: 420,
          y: 120,
          width: 70,
          height: 50,
          angle: 0.3 as Radians,
        }),
        newElement({
          type: "ellipse",
          x: 540,
          y: 120,
          width: 80,
          height: 60,
          angle: -0.25 as Radians,
        }),
      );

      // Arrow with bound text + container with bound text in a multi-element group
      const groupedContainer = newElement({
        type: "rectangle",
        x: 660,
        y: 180,
        width: 90,
        height: 50,
        groupIds: ["grp-alpha"],
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const containerLabel = newTextElement({
        x: 675,
        y: 195,
        text: "lbl",
        width: 60,
        height: 20,
        containerId: groupedContainer.id,
        groupIds: ["grp-alpha"],
      });
      groupedContainer.boundElements = [
        { id: containerLabel.id, type: "text" },
      ];
      const groupedPeer = newElement({
        type: "rectangle",
        x: 780,
        y: 200,
        width: 60,
        height: 40,
        groupIds: ["grp-alpha"],
      });

      const arrow = newArrowElement({
        type: "arrow",
        x: 120,
        y: 360,
        width: 150,
        height: 30,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(150, 30)],
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      const arrowLabel = newTextElement({
        x: 170,
        y: 365,
        text: "edge",
        width: 40,
        height: 20,
        containerId: arrow.id,
      });
      arrow.boundElements = [{ id: arrowLabel.id, type: "text" }];

      elements.push(
        groupedContainer,
        containerLabel,
        groupedPeer,
        arrow,
        arrowLabel,
      );

      // Push > 80 additional grid shapes (crossing count > 64 LSD radix-sort threshold!)
      for (let i = 0; i < 84; i++) {
        const col = i % 12;
        const row = Math.floor(i / 12);
        elements.push(
          newElement({
            type:
              i % 3 === 0 ? "rectangle" : i % 3 === 1 ? "diamond" : "ellipse",
            x: -180 + col * 110 + (i % 5 === 0 ? -0 : (i % 7) * 0.125),
            y: 420 + row * 75 + (row % 2 === 0 ? 0 : 0.375),
            width: 50 + (i % 4) * 5,
            height: 35 + (i % 3) * 4,
            angle: (i % 6 === 0 ? 0.2 : 0) as Radians,
          }),
        );
      }

      // Off-screen element (must be excluded by getVisibleAndNonSelectedElements)
      elements.push(
        newElement({
          type: "rectangle",
          x: 9000,
          y: 9000,
          width: 100,
          height: 100,
        }),
      );

      const map = arrayToMap(elements);
      const appState = createAppState({
        width: 1600,
        height: 1200,
        scrollX: 300,
        scrollY: 200,
        zoom: { value: 0.8 as NormalizedZoomValue },
        objectsSnapModeEnabled: true,
        selectedElementIds: { [dragged.id]: true },
      });
      const app = createMockApp(appState);
      const evt = {
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        altKey: false,
      };

      const offsets = Array.from({ length: 25 }, (_, i) => ({
        x: -140 + i * 37.5,
        y: -70 + (i % 7) * 82.25,
      }));

      // 1. Legacy oracle path
      SnapCache.destroy();
      const { referenceSnapPoints: oraclePoints, visibleGaps: oracleGaps } =
        getReferenceSnapPointsAndVisibleGaps(
          elements,
          [dragged],
          appState,
          map,
        );
      SnapCache.setVisibleGaps(oracleGaps);
      SnapCache.setReferenceSnapPoints(oraclePoints);

      const legacyResults = offsets.map((off) =>
        snapDraggedElements(elements, { ...off }, app, evt, map),
      );

      // 2. Direct SoA path — test snapping BEFORE lazy materialization
      SnapCache.destroy();
      expect(SnapCache.hasVisibleGaps()).toBe(false);
      expect(SnapCache.hasReferenceSnapPoints()).toBe(false);

      SnapCache.cacheSnapData(elements, [dragged], appState, map);
      expect(SnapCache.hasVisibleGaps()).toBe(true);
      expect(SnapCache.hasReferenceSnapPoints()).toBe(true);

      const soaResults = offsets.map((off) =>
        snapDraggedElements(elements, { ...off }, app, evt, map),
      );
      expect(soaResults).toEqual(legacyResults);

      // 3. Lazy materialization parity
      expect(SnapCache.getReferenceSnapPoints()).toEqual(oraclePoints);
      expect(SnapCache.getVisibleGaps()).toEqual(oracleGaps);

      // 4. Partial caching (points-only then gaps-only) and teardown
      SnapCache.destroy();
      SnapCache.cacheSnapData(elements, [dragged], appState, map, {
        points: true,
        gaps: false,
      });
      expect(SnapCache.hasReferenceSnapPoints()).toBe(true);
      expect(SnapCache.hasVisibleGaps()).toBe(false);
      expect(SnapCache.getVisibleGaps()).toBeNull();

      SnapCache.cacheSnapData(elements, [dragged], appState, map, {
        points: false,
        gaps: true,
      });
      expect(SnapCache.hasVisibleGaps()).toBe(true);
      expect(SnapCache.getReferenceSnapPoints()).toEqual(oraclePoints);
      expect(SnapCache.getVisibleGaps()).toEqual(oracleGaps);

      // Empty scene parity
      SnapCache.destroy();
      SnapCache.cacheSnapData([], [], appState, new Map());
      expect(SnapCache.hasVisibleGaps()).toBe(true);
      expect(SnapCache.hasReferenceSnapPoints()).toBe(true);
      expect(SnapCache.getReferenceSnapPoints()).toEqual([]);
      expect(SnapCache.getVisibleGaps()).toEqual({
        horizontalGaps: [],
        verticalGaps: [],
      });

      SnapCache.setVisibleGaps(null);
      SnapCache.setReferenceSnapPoints(null);
      expect(SnapCache.hasVisibleGaps()).toBe(false);
      expect(SnapCache.hasReferenceSnapPoints()).toBe(false);
      expect(SnapCache.getVisibleGaps()).toBeNull();
      expect(SnapCache.getReferenceSnapPoints()).toBeNull();
    });

    it("preserves exact 99,999-pair VISIBLE_GAPS_LIMIT_PER_AXIS cutoff and falls back safely on non-finite coordinates", () => {
      // 460 elements -> 460 * 459 / 2 = 105,570 > 99,999 pairs per axis
      const overflowEls: NonDeletedExcalidrawElement[] = [];
      for (let i = 0; i < 460; i++) {
        const col = i % 23;
        const row = Math.floor(i / 23);
        overflowEls.push(
          newElement({
            type: "rectangle",
            x: col * 70,
            y: row * 50,
            width: 40,
            height: 28,
          }),
        );
      }
      const dragged = overflowEls[0];
      const overflowMap = arrayToMap(overflowEls);
      const appState = createAppState({
        width: 2400,
        height: 1600,
        scrollX: 0,
        scrollY: 0,
        zoom: { value: 1 as NormalizedZoomValue },
        objectsSnapModeEnabled: true,
        selectedElementIds: { [dragged.id]: true },
      });
      const app = createMockApp(appState);
      const evt = {
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        altKey: false,
      };

      // Pure unoptimized reference oracle for exact ++c > 99999 semantics
      const refRects = overflowEls
        .slice(1)
        .map((el) => [el.x, el.y, el.x + el.width, el.y + el.height]);
      const hSorted = [...refRects].sort((a, b) => a[0] - b[0]);
      let oracleHCount = 0;
      let c = 0;
      outerH: for (let i = 0; i < hSorted.length; i++) {
        for (let j = i + 1; j < hSorted.length; j++) {
          if (++c > 99999) {
            break outerH;
          }
          if (
            hSorted[i][2] < hSorted[j][0] &&
            hSorted[i][1] <= hSorted[j][3] &&
            hSorted[j][1] <= hSorted[i][3]
          ) {
            oracleHCount++;
          }
        }
      }
      const vSorted = [...hSorted].sort((a, b) => a[1] - b[1]);
      let oracleVCount = 0;
      c = 0;
      outerV: for (let i = 0; i < vSorted.length; i++) {
        for (let j = i + 1; j < vSorted.length; j++) {
          if (++c > 99999) {
            break outerV;
          }
          if (
            vSorted[i][3] < vSorted[j][1] &&
            vSorted[i][0] <= vSorted[j][2] &&
            vSorted[j][0] <= vSorted[i][2]
          ) {
            oracleVCount++;
          }
        }
      }

      const legacyGaps = getVisibleGaps(
        overflowEls,
        [dragged],
        appState,
        overflowMap,
      );
      expect(legacyGaps.horizontalGaps.length).toBe(oracleHCount);
      expect(legacyGaps.verticalGaps.length).toBe(oracleVCount);

      SnapCache.destroy();
      SnapCache.cacheSnapData(overflowEls, [dragged], appState, overflowMap);

      const soaSnap = snapDraggedElements(
        overflowEls,
        { x: 15, y: 12 },
        app,
        evt,
        overflowMap,
      );
      const soaGaps = SnapCache.getVisibleGaps()!;
      expect(soaGaps.horizontalGaps.length).toBe(oracleHCount);
      expect(soaGaps.verticalGaps.length).toBe(oracleVCount);
      expect(soaGaps.horizontalGaps[0]).toEqual(legacyGaps.horizontalGaps[0]);
      expect(soaGaps.horizontalGaps[oracleHCount - 1]).toEqual(
        legacyGaps.horizontalGaps[oracleHCount - 1],
      );
      expect(soaGaps.verticalGaps[0]).toEqual(legacyGaps.verticalGaps[0]);
      expect(soaGaps.verticalGaps[oracleVCount - 1]).toEqual(
        legacyGaps.verticalGaps[oracleVCount - 1],
      );

      SnapCache.destroy();
      SnapCache.setVisibleGaps(legacyGaps);
      SnapCache.setReferenceSnapPoints(
        getReferenceSnapPoints(overflowEls, [dragged], appState, overflowMap),
      );
      const legacySnap = snapDraggedElements(
        overflowEls,
        { x: 15, y: 12 },
        app,
        evt,
        overflowMap,
      );
      expect(soaSnap).toEqual(legacySnap);

      // Non-finite resilience: NaN / Infinity coordinates must not throw
      const normalA = newElement({
        type: "rectangle",
        x: 100,
        y: 100,
        width: 50,
        height: 40,
      });
      const normalB = newElement({
        type: "rectangle",
        x: 220,
        y: 100,
        width: 50,
        height: 40,
      });
      const nanRect = newElement({
        type: "rectangle",
        x: Number.NaN,
        y: 100,
        width: 50,
        height: 40,
      });
      const infRect = newElement({
        type: "rectangle",
        x: 100,
        y: Number.POSITIVE_INFINITY,
        width: 50,
        height: 40,
      });
      const corruptEls = [dragged, normalA, normalB, nanRect, infRect];
      const corruptMap = arrayToMap(corruptEls);

      SnapCache.destroy();
      expect(() =>
        SnapCache.cacheSnapData(corruptEls, [dragged], appState, corruptMap),
      ).not.toThrow();
      expect(SnapCache.getVisibleGaps()).toEqual(
        getVisibleGaps(corruptEls, [dragged], appState, corruptMap),
      );
      SnapCache.destroy();
    });

    it("preserves exact parity for getVisibleAndNonSelectedElements, getMaximumGroups, isElementInGroup, and getElementsInGroup", async () => {
      const {
        getVisibleAndNonSelectedElements,
        getMaximumGroups,
        isElementInGroup,
        getElementsInGroup,
      } = await import("@excalidraw/element");

      const visibleA = newElement({
        type: "rectangle",
        x: 20,
        y: 20,
        width: 50,
        height: 40,
        groupIds: ["g1"],
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const labelA = newTextElement({
        x: 30,
        y: 30,
        text: "A",
        width: 20,
        height: 20,
        containerId: visibleA.id,
        groupIds: ["g1"],
      });
      visibleA.boundElements = [{ id: labelA.id, type: "text" }];

      const visibleB = newElement({
        type: "rectangle",
        x: 120,
        y: 20,
        width: 50,
        height: 40,
        groupIds: ["g2", "g1"],
      });
      const visibleSolo = newElement({
        type: "rectangle",
        x: 220,
        y: 20,
        width: 50,
        height: 40,
      });
      const offscreen = newElement({
        type: "rectangle",
        x: 5000,
        y: 5000,
        width: 50,
        height: 40,
        groupIds: ["g1"],
      });

      const all = [visibleA, labelA, visibleB, visibleSolo, offscreen];
      const map = arrayToMap(all);
      const appState = createAppState({
        width: 800,
        height: 600,
        scrollX: 0,
        scrollY: 0,
        zoom: { value: 1 as NormalizedZoomValue },
      });

      // 0 selected, 1 selected (single-ID fast path), >1 selected (Set path)
      expect(
        getVisibleAndNonSelectedElements(all, [], appState, map).map(
          (el) => el.id,
        ),
      ).toEqual([visibleA.id, labelA.id, visibleB.id, visibleSolo.id]);
      expect(
        getVisibleAndNonSelectedElements(all, [visibleSolo], appState, map).map(
          (el) => el.id,
        ),
      ).toEqual([visibleA.id, labelA.id, visibleB.id]);
      expect(
        getVisibleAndNonSelectedElements(
          all,
          [visibleA, visibleSolo],
          appState,
          map,
        ).map((el) => el.id),
      ).toEqual([labelA.id, visibleB.id]);

      // getMaximumGroups preserves Map insertion order & boundText-before-container order
      const maxGroups = getMaximumGroups(
        [visibleA, visibleSolo, visibleB],
        map,
      );
      expect(maxGroups.map((g) => g.map((el) => el.id))).toEqual([
        [labelA.id, visibleA.id, visibleB.id],
        [visibleSolo.id],
      ]);

      // isElementInGroup & getElementsInGroup for 0, 1, and >1 groupIds on Array & Map
      expect(isElementInGroup(visibleSolo, "g1")).toBe(false);
      expect(isElementInGroup(visibleA, "g1")).toBe(true);
      expect(isElementInGroup(visibleA, "g2")).toBe(false);
      expect(isElementInGroup(visibleB, "g1")).toBe(true);
      expect(isElementInGroup(visibleB, "g2")).toBe(true);
      expect(getElementsInGroup(all, "g1").map((el) => el.id)).toEqual([
        visibleA.id,
        labelA.id,
        visibleB.id,
        offscreen.id,
      ]);
      expect(getElementsInGroup(map, "g2").map((el) => el.id)).toEqual([
        visibleB.id,
      ]);
    });
  });

  describe("16. Drag Shot 6e — Zero-Alloc segmentsIntersectAt, Cached getElementLineSegments & Frame-Clip Fast Paths", () => {
    it("scalar segmentsIntersectAt matches vector-based oracle across crossings, endpoints (t=0/1, u=0/1), parallel, collinear, and non-finite inputs", async () => {
      const {
        lineSegment,
        pointFromVector,
        segmentsIntersectAt,
        vectorAdd,
        vectorCross,
        vectorFromPoint,
        vectorScale,
        vectorSubtract,
      } = await import("@excalidraw/math");

      const oracleSegmentsIntersectAt = (
        a: readonly [GlobalPoint, GlobalPoint],
        b: readonly [GlobalPoint, GlobalPoint],
      ): GlobalPoint | null => {
        const a0 = vectorFromPoint(a[0]);
        const a1 = vectorFromPoint(a[1]);
        const b0 = vectorFromPoint(b[0]);
        const b1 = vectorFromPoint(b[1]);
        const r = vectorSubtract(a1, a0);
        const s = vectorSubtract(b1, b0);
        const denominator = vectorCross(r, s);
        if (!Number.isFinite(denominator) || denominator === 0) {
          return null;
        }
        const i = vectorSubtract(vectorFromPoint(b[0]), vectorFromPoint(a[0]));
        const u = vectorCross(i, r) / denominator;
        const t = vectorCross(i, s) / denominator;
        if (u === 0) {
          return null;
        }
        const p = vectorAdd(a0, vectorScale(r, t));
        if (
          t >= 0 &&
          t < 1 &&
          u >= 0 &&
          u < 1 &&
          Number.isFinite(p[0]) &&
          Number.isFinite(p[1])
        ) {
          return pointFromVector<GlobalPoint>(p);
        }
        return null;
      };

      const edgeCases: [LineSegment<GlobalPoint>, LineSegment<GlobalPoint>][] =
        [
          // Classic crossing
          [
            lineSegment(
              pointFrom<GlobalPoint>(0, 0),
              pointFrom<GlobalPoint>(10, 10),
            ),
            lineSegment(
              pointFrom<GlobalPoint>(0, 10),
              pointFrom<GlobalPoint>(10, 0),
            ),
          ],
          // t === 0, u === 0.5 -> hit at a[0]
          [
            lineSegment(
              pointFrom<GlobalPoint>(5, 5),
              pointFrom<GlobalPoint>(15, 5),
            ),
            lineSegment(
              pointFrom<GlobalPoint>(5, 0),
              pointFrom<GlobalPoint>(5, 10),
            ),
          ],
          // u === 0 -> null
          [
            lineSegment(
              pointFrom<GlobalPoint>(0, 5),
              pointFrom<GlobalPoint>(10, 5),
            ),
            lineSegment(
              pointFrom<GlobalPoint>(5, 5),
              pointFrom<GlobalPoint>(5, 15),
            ),
          ],
          // t === 1 -> null
          [
            lineSegment(
              pointFrom<GlobalPoint>(0, 5),
              pointFrom<GlobalPoint>(5, 5),
            ),
            lineSegment(
              pointFrom<GlobalPoint>(5, 0),
              pointFrom<GlobalPoint>(5, 10),
            ),
          ],
          // u === 1 -> null
          [
            lineSegment(
              pointFrom<GlobalPoint>(0, 5),
              pointFrom<GlobalPoint>(10, 5),
            ),
            lineSegment(
              pointFrom<GlobalPoint>(5, 0),
              pointFrom<GlobalPoint>(5, 5),
            ),
          ],
          // Parallel & collinear
          [
            lineSegment(
              pointFrom<GlobalPoint>(0, 0),
              pointFrom<GlobalPoint>(10, 0),
            ),
            lineSegment(
              pointFrom<GlobalPoint>(0, 1),
              pointFrom<GlobalPoint>(10, 1),
            ),
          ],
          [
            lineSegment(
              pointFrom<GlobalPoint>(0, 0),
              pointFrom<GlobalPoint>(10, 0),
            ),
            lineSegment(
              pointFrom<GlobalPoint>(5, 0),
              pointFrom<GlobalPoint>(15, 0),
            ),
          ],
          // Negative zero & non-finite
          [
            lineSegment(
              pointFrom<GlobalPoint>(-0, -0),
              pointFrom<GlobalPoint>(4, 4),
            ),
            lineSegment(
              pointFrom<GlobalPoint>(0, 4),
              pointFrom<GlobalPoint>(4, -0),
            ),
          ],
          [
            lineSegment(
              pointFrom<GlobalPoint>(Number.NaN, 0),
              pointFrom<GlobalPoint>(10, 10),
            ),
            lineSegment(
              pointFrom<GlobalPoint>(0, 10),
              pointFrom<GlobalPoint>(10, 0),
            ),
          ],
          [
            lineSegment(
              pointFrom<GlobalPoint>(0, 0),
              pointFrom<GlobalPoint>(Number.POSITIVE_INFINITY, 10),
            ),
            lineSegment(
              pointFrom<GlobalPoint>(0, 10),
              pointFrom<GlobalPoint>(10, 0),
            ),
          ],
        ];

      for (const [segA, segB] of edgeCases) {
        expect(segmentsIntersectAt(segA, segB)).toEqual(
          oracleSegmentsIntersectAt(segA, segB),
        );
      }

      // Deterministic 200-pair random parity check
      let seed = 0x12345678;
      const nextRand = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return (seed / 0xffffffff) * 200 - 100;
      };
      for (let i = 0; i < 200; i++) {
        const segA = lineSegment(
          pointFrom<GlobalPoint>(nextRand(), nextRand()),
          pointFrom<GlobalPoint>(nextRand(), nextRand()),
        );
        const segB = lineSegment(
          pointFrom<GlobalPoint>(nextRand(), nextRand()),
          pointFrom<GlobalPoint>(nextRand(), nextRand()),
        );
        expect(segmentsIntersectAt(segA, segB)).toEqual(
          oracleSegmentsIntersectAt(segA, segB),
        );
      }
    });

    it("caches getElementLineSegments safely with mutation isolation, in-place invalidation, and exact strictly-inside/shouldApplyFrameClip parity", async () => {
      const { getElementLineSegments, shouldApplyFrameClip } = await import(
        "@excalidraw/element"
      );
      const { ROUNDNESS } = await import("@excalidraw/common");

      const frame = newFrameElement({
        x: 100,
        y: 100,
        width: 300,
        height: 200,
      });
      const rect = newElement({
        type: "rectangle",
        x: 150,
        y: 150,
        width: 60,
        height: 40,
        version: 1,
        versionNonce: 10,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const rotEllipse = newElement({
        type: "ellipse",
        x: 170,
        y: 140,
        width: 50,
        height: 30,
        angle: 0.6 as Radians,
      }) as Mutable<NonDeleted<ExcalidrawEllipseElement>>;
      const crossingEllipse = newElement({
        type: "ellipse",
        x: 375,
        y: 150,
        width: 60,
        height: 40,
        angle: 0.35 as Radians,
        groupIds: ["drag-grp"],
      });
      const insideGrpRect = newElement({
        type: "rectangle",
        x: 140,
        y: 140,
        width: 40,
        height: 30,
        groupIds: ["drag-grp"],
      });
      const outsideGrpRect = newElement({
        type: "rectangle",
        x: 520,
        y: 140,
        width: 40,
        height: 30,
        groupIds: ["drag-grp"],
      });
      // Multi-group element with mixed checkedGroups state (g-false=false, g-true=true)
      const mixedGrpOutside = newElement({
        type: "rectangle",
        x: 560,
        y: 220,
        width: 40,
        height: 30,
        groupIds: ["g-false", "g-true"],
      });
      const edgeTouchingDiamond = newElement({
        type: "diamond",
        x: 99.5,
        y: 160,
        width: 40,
        height: 40,
      });
      const freeText = newTextElement({
        x: 160,
        y: 160,
        text: "hello",
        width: 40,
        height: 20,
      }) as Mutable<NonDeleted<ExcalidrawElement>>;
      const hostArrow = newArrowElement({
        type: "arrow",
        x: 600,
        y: 600,
        width: 100,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(100, 0)],
      });

      const all = [
        frame,
        rect,
        rotEllipse,
        crossingEllipse,
        insideGrpRect,
        outsideGrpRect,
        mixedGrpOutside,
        edgeTouchingDiamond,
        freeText,
        hostArrow,
      ];
      const map = arrayToMap(all);

      // 1. Defensive isolation: mutating returned array must not poison cache
      const segs1 = getElementLineSegments(rotEllipse, map);
      expect(segs1.length).toBe(90);
      segs1.pop();
      expect(segs1.length).toBe(89);
      const segs2 = getElementLineSegments(rotEllipse, map);
      expect(segs2.length).toBe(90);

      // 2. Cache invalidation: in-place scalar mutation on ellipse (without version bump)
      //    and version-bumped geometry/roundness mutation on rect
      const ellipseBeforeX = getElementLineSegments(rotEllipse, map)[0][0][0];
      rotEllipse.x = 240;
      const ellipseAfterX = getElementLineSegments(rotEllipse, map)[0][0][0];
      expect(ellipseAfterX - ellipseBeforeX).toBeCloseTo(70, 5);
      rotEllipse.x = 170;

      const beforeX = getElementLineSegments(rect, map)[0][0][0];
      rect.x = 220;
      rect.version += 1;
      const afterX = getElementLineSegments(rect, map)[0][0][0];
      expect(afterX - beforeX).toBeCloseTo(70, 5);
      rect.roundness = { type: ROUNDNESS.ADAPTIVE_RADIUS, value: 12 };
      rect.version += 1;
      const roundedSegs = getElementLineSegments(rect, map);
      expect(roundedSegs.length).toBeGreaterThanOrEqual(8);

      // Standalone text mutated to arrow-bound text bypasses cache
      const unboundSegs = getElementLineSegments(freeText, map);
      (freeText as Mutable<ExcalidrawTextElementWithContainer>).containerId =
        hostArrow.id;
      const boundSegs = getElementLineSegments(freeText, map);
      expect(boundSegs[0][0][0]).not.toBeCloseTo(unboundSegs[0][0][0], 1);

      // 3. Strictly-inside fast reject vs edge-touching & crossing
      expect(isElementIntersectingFrame(insideGrpRect, frame, map)).toBe(false);
      expect(isElementIntersectingFrame(rotEllipse, frame, map)).toBe(false);
      expect(isElementIntersectingFrame(crossingEllipse, frame, map)).toBe(
        true,
      );
      expect(isElementIntersectingFrame(edgeTouchingDiamond, frame, map)).toBe(
        true,
      );

      // Negative-dimension frame falls through safely without misclassifying
      const negFrame = newFrameElement({
        x: 200,
        y: 200,
        width: -100,
        height: -100,
      });
      const negMap = arrayToMap([negFrame, insideGrpRect]);
      expect(() =>
        isElementIntersectingFrame(insideGrpRect, negFrame, negMap),
      ).not.toThrow();

      // 4. shouldApplyFrameClip with checkedGroups during group drag
      const dragState = createAppState({
        selectedElementsAreBeingDragged: true,
        selectedElementIds: {
          [crossingEllipse.id]: true,
          [insideGrpRect.id]: true,
          [outsideGrpRect.id]: true,
          [mixedGrpOutside.id]: true,
        },
        frameToHighlight: frame,
      });
      const checkedGroups = new Map<string, boolean>();
      // Crossing element sets drag-grp -> true and clips
      expect(
        shouldApplyFrameClip(
          crossingEllipse,
          frame,
          dragState,
          map,
          checkedGroups,
        ),
      ).toBe(true);
      expect(checkedGroups.get("drag-grp")).toBe(true);
      // Strictly inside element of same group returns false (no clip needed)
      expect(
        shouldApplyFrameClip(
          insideGrpRect,
          frame,
          dragState,
          map,
          checkedGroups,
        ),
      ).toBe(false);
      // Outside element of same group hits checkedGroups fast path and clips
      expect(
        shouldApplyFrameClip(
          outsideGrpRect,
          frame,
          dragState,
          map,
          checkedGroups,
        ),
      ).toBe(true);
      // Mixed multi-group element (g-false=false, g-true=true) MUST NOT wrongly
      // short-circuit to true — preserves exact isElementInFrame order (false)
      checkedGroups.set("g-false", false);
      checkedGroups.set("g-true", true);
      expect(
        shouldApplyFrameClip(
          mixedGrpOutside,
          frame,
          dragState,
          map,
          checkedGroups,
        ),
      ).toBe(false);
    });
  });

  describe("17. Drag Shot 6f — Zero-Alloc Snap Line Deduplication & Rounding Parity", () => {
    it("deduplicates high-multiplicity grid gap and point snap lines with exact rounding and key order across all 6 gap directions", () => {
      // Build a 4x4 uniform grid (spacing = 40px, size = 40x40) plus negative/fractional anchors
      // so dragging a rect triggers all 6 gap directions + high-multiplicity duplicate lines.
      const elements: NonDeletedExcalidrawElement[] = [];
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 4; col++) {
          elements.push(
            newElement({
              type: "rectangle",
              x: col * 80,
              y: row * 80,
              width: 40,
              height: 40,
            }),
          );
        }
      }
      // Negative & fractional anchors to verify Object.entries key ordering in createPointSnapLines
      elements.push(
        newElement({
          type: "rectangle",
          x: -80.25,
          y: -40.5,
          width: 40,
          height: 40,
        }),
      );
      const dragged = newElement({
        type: "rectangle",
        x: 500,
        y: 500,
        width: 40,
        height: 40,
      });
      elements.push(dragged);

      const map = arrayToMap(elements);
      const appState = createAppState({
        width: 1200,
        height: 900,
        scrollX: 200,
        scrollY: 200,
        zoom: { value: 1 as NormalizedZoomValue },
        objectsSnapModeEnabled: true,
        selectedElementIds: { [dragged.id]: true },
      });
      const app = createMockApp(appState);
      const evt = {
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        altKey: false,
      };

      SnapCache.destroy();
      SnapCache.cacheSnapData(elements, [dragged], appState, map);

      // Probe positions exercising side_right, side_left, side_top, side_bottom,
      // center_horizontal, center_vertical, and negative/fractional point snaps
      const probeOffsets = [
        { x: -180, y: -500 }, // x=320, y=0 (side_right + point snaps across all 4 rows)
        { x: -580, y: -500 }, // x=-80, y=0 (side_left + negative/integer key mix)
        { x: -500, y: -180 }, // x=0, y=320 (side_bottom)
        { x: -500, y: -580 }, // x=0, y=-80 (side_top)
        { x: -460, y: -460 }, // x=40, y=40 (center_horizontal + center_vertical in 120px gap)
        { x: -580.25, y: -540.5 }, // exact negative/fractional point align
      ];

      let sawHorizontalGap = false;
      let sawVerticalGap = false;
      let sawPointLine = false;

      for (const offset of probeOffsets) {
        const res = snapDraggedElements(elements, { ...offset }, app, evt, map);

        // Verify zero duplicate gap snap lines (by rounded 4-coord key)
        const seenGapKeys = new Set<string>();
        for (const line of res.snapLines) {
          if (line.type === "gap") {
            if (line.direction === "horizontal") {
              sawHorizontalGap = true;
            } else {
              sawVerticalGap = true;
            }
            const [[x0, y0], [x1, y1]] = line.points;
            const key = `${x0},${y0},${x1},${y1}`;
            expect(seenGapKeys.has(key)).toBe(false);
            seenGapKeys.add(key);
            // Coordinates must be rounded (no -0, finite)
            expect(Object.is(x0, -0)).toBe(false);
            expect(Object.is(y0, -0)).toBe(false);
            expect(Object.is(x1, -0)).toBe(false);
            expect(Object.is(y1, -0)).toBe(false);
          } else if (line.type === "points") {
            sawPointLine = true;
            // Verify points on each line are strictly deduplicated and sorted along axis
            const seenPtKeys = new Set<string>();
            for (const pt of line.points) {
              const pk = `${pt[0]},${pt[1]}`;
              expect(seenPtKeys.has(pk)).toBe(false);
              seenPtKeys.add(pk);
            }
          }
        }
      }

      expect(sawHorizontalGap).toBe(true);
      expect(sawVerticalGap).toBe(true);
      expect(sawPointLine).toBe(true);
      SnapCache.destroy();
    });
  });

  describe("18. Drag Shot 7 — Direct Canvas Fast Path for Populated Frame Drag", () => {
    it("drags a populated frame on the direct canvas path with 0 App.render calls, live .frame-name DOM sync, return-to-origin resync, viewport fallback, and iframe/MagicFrame guards", async () => {
      mockBoundingClientRect({
        width: 800,
        height: 600,
        x: 0,
        left: 0,
        y: 0,
        top: 0,
        right: 800,
        bottom: 600,
      });

      try {
        await render(
          React.createElement(Excalidraw, {
            handleKeyboardGlobally: true,
          }),
        );

        const ownerDocument = GlobalTestState.interactiveCanvas.ownerDocument;
        const ownerWindow = ownerDocument.defaultView!;
        const { h } = ownerWindow;

        await waitFor(() => {
          expect(h.state.width).toBe(800);
          expect(h.state.height).toBe(600);
        });

        const frame = API.createElement({
          type: "frame",
          id: "shot7-drag-frame",
          x: 100,
          y: 120,
          width: 220,
          height: 160,
        });
        const child = API.createElement({
          type: "rectangle",
          id: "shot7-frame-child",
          x: 130,
          y: 150,
          width: 60,
          height: 40,
          frameId: frame.id,
        });
        const outside = API.createElement({
          type: "rectangle",
          id: "shot7-outside-rect",
          x: 420,
          y: 120,
          width: 80,
          height: 60,
        });
        API.setElements([frame, child, outside]);
        API.setSelectedElements([frame]);

        const frameNameId = `${h.app.id}-frame-name-${frame.id}`;
        const frameNameDiv = ownerDocument.getElementById(frameNameId);
        expect(frameNameDiv).not.toBeNull();

        const appRenderSpy = vi.spyOn(h.app, "render");
        const mouse = new Pointer("mouse");

        // Grab top border of frame at (160, 120), away from resize handles
        mouse.downAt(160, 120);
        // Move 1 enters selectedElementsAreBeingDragged = true via React commit
        mouse.moveTo(180, 130);
        expect(h.state.selectedElementsAreBeingDragged).toBe(true);
        const move1Frame = h.elements.find((e) => e.id === frame.id)!;
        const move1Child = h.elements.find((e) => e.id === child.id)!;
        const move1X = move1Frame.x;
        const move1Y = move1Frame.y;
        const move1ChildX = move1Child.x;
        const move1ChildY = move1Child.y;

        appRenderSpy.mockClear();

        // Moves 2 & 3 MUST stay on direct canvas path (0 App.render calls),
        // move frame + children, and sync .frame-name left/bottom live
        mouse.moveTo(260, 190);
        mouse.moveTo(310, 220);
        expect(appRenderSpy).not.toHaveBeenCalled();

        const movedFrame = h.elements.find((e) => e.id === frame.id)!;
        const movedChild = h.elements.find((e) => e.id === child.id)!;
        expect(movedFrame.x).toBe(move1X + 130);
        expect(movedFrame.y).toBe(move1Y + 90);
        expect(movedChild.x).toBe(move1ChildX + 130);
        expect(movedChild.y).toBe(move1ChildY + 90);

        const liveDiv = ownerDocument.getElementById(frameNameId)!;
        expect(liveDiv.style.left).toBe(`${movedFrame.x + h.state.scrollX}px`);
        expect(liveDiv.style.bottom).toBe(
          `${
            h.state.height +
            FRAME_STYLE.nameOffsetY -
            (movedFrame.y + h.state.scrollY) +
            h.state.offsetTop
          }px`,
        );

        // Drag back to Move 1's exact committed position and release:
        // resyncDirtyDirectFrameNames MUST sync DOM styles even when React Fiber sees identical props
        mouse.moveTo(180, 130);
        expect(appRenderSpy).not.toHaveBeenCalled();
        mouse.upAt(180, 130);
        expect(h.state.selectedElementsAreBeingDragged).toBe(false);
        const settledDiv = ownerDocument.getElementById(frameNameId)!;
        expect(settledDiv.style.left).toBe(`${move1X + h.state.scrollX}px`);
        expect(settledDiv.style.bottom).toBe(
          `${
            h.state.height +
            FRAME_STYLE.nameOffsetY -
            (move1Y + h.state.scrollY) +
            h.state.offsetTop
          }px`,
        );

        // Viewport-crossing fallback: dragging frame completely off-screen right
        // triggers React fallback so .frame-name unmounts cleanly
        mouse.downAt(move1X + 60, move1Y);
        mouse.moveTo(move1X + 80, move1Y);
        expect(h.state.selectedElementsAreBeingDragged).toBe(true);
        appRenderSpy.mockClear();
        mouse.moveTo(move1X + 950, move1Y);
        expect(appRenderSpy).toHaveBeenCalled();
        expect(ownerDocument.getElementById(frameNameId)).toBeNull();
        mouse.upAt(move1X + 950, move1Y);

        // Frame containing an iframe/embeddable child MUST fall back to React during drag
        const iframeFrame = API.createElement({
          type: "frame",
          id: "shot7-iframe-frame",
          x: 100,
          y: 120,
          width: 240,
          height: 180,
        });
        const iframeChild = API.createElement({
          type: "iframe",
          id: "shot7-iframe-child",
          x: 130,
          y: 150,
          width: 120,
          height: 90,
          frameId: iframeFrame.id,
        });
        API.setElements([iframeFrame, iframeChild]);
        API.setSelectedElements([iframeFrame]);

        mouse.downAt(160, 120);
        mouse.moveTo(180, 130);
        expect(h.state.selectedElementsAreBeingDragged).toBe(true);
        appRenderSpy.mockClear();
        mouse.moveTo(230, 170);
        expect(appRenderSpy).toHaveBeenCalled();
        mouse.upAt(230, 170);

        // Single selected MagicFrame MUST still fall back to React during drag (ElementCanvasButtons)
        const magicFrame = API.createElement({
          type: "magicframe",
          id: "shot7-magic-frame",
          x: 100,
          y: 120,
          width: 240,
          height: 180,
        });
        API.setElements([magicFrame]);
        API.setSelectedElements([magicFrame]);

        mouse.downAt(160, 120);
        mouse.moveTo(180, 130);
        expect(h.state.selectedElementsAreBeingDragged).toBe(true);
        appRenderSpy.mockClear();
        mouse.moveTo(230, 170);
        expect(appRenderSpy).toHaveBeenCalled();
        mouse.upAt(230, 170);
      } finally {
        restoreOriginalGetBoundingClientRect();
      }
    });
  });

  describe("19. Perf-2 — Dense-Rank 1-Pass Counting Sort Gap Index Parity & Edge Cases", () => {
    const createSeededRand = (initialSeed: number) => {
      let state = initialSeed | 0;
      return () => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    };

    const assertGapIndexBitExact = (
      actual: ReturnType<typeof SnapCache.getHorizontalGapIndex>,
      oracle: ReturnType<typeof SnapCache.getHorizontalGapIndex>,
      label: string,
    ) => {
      expect(actual).not.toBeNull();
      expect(oracle).not.toBeNull();
      expect(actual!.count).toBe(oracle!.count);
      expect(actual!.leafOffset).toBe(oracle!.leafOffset);
      for (let i = 0; i < actual!.count; i++) {
        if (actual!.origIndices[i] !== oracle!.origIndices[i]) {
          throw new Error(
            `${label}: origIndices[${i}] actual=${
              actual!.origIndices[i]
            } !== oracle=${oracle!.origIndices[i]}`,
          );
        }
        if (
          !Object.is(actual!.overlapStarts[i], oracle!.overlapStarts[i]) ||
          actual!.startMins[i] !== oracle!.startMins[i] ||
          actual!.startSideCoords[i] !== oracle!.startSideCoords[i] ||
          actual!.endMaxs[i] !== oracle!.endMaxs[i] ||
          actual!.lengths[i] !== oracle!.lengths[i]
        ) {
          throw new Error(
            `${label}: SoA mismatch at k=${i}: ovStart=${
              actual!.overlapStarts[i]
            } vs ${oracle!.overlapStarts[i]}`,
          );
        }
      }
      for (let i = 1; i < actual!.maxOverlapEndTree.length; i++) {
        if (actual!.maxOverlapEndTree[i] !== oracle!.maxOverlapEndTree[i]) {
          throw new Error(
            `${label}: maxOverlapEndTree[${i}] actual=${
              actual!.maxOverlapEndTree[i]
            } !== oracle=${oracle!.maxOverlapEndTree[i]}`,
          );
        }
      }
    };

    const assertDirectMatchesOracle = (
      elements: readonly NonDeletedExcalidrawElement[],
      dragged: NonDeletedExcalidrawElement,
      appState: AppState,
      offsets: readonly { x: number; y: number }[],
      label: string,
    ) => {
      const map = arrayToMap(elements);
      const app = createMockApp(appState);
      const evt: KeyboardModifiersObject = {
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        altKey: false,
      };

      // Oracle: legacy getReferenceSnapPointsAndVisibleGaps -> setVisibleGaps (uses radixSortFloat64Indices)
      SnapCache.destroy();
      const { referenceSnapPoints: oraclePoints, visibleGaps: oracleGaps } =
        getReferenceSnapPointsAndVisibleGaps(
          elements,
          [dragged],
          appState,
          map,
        );
      SnapCache.setReferenceSnapPoints(oraclePoints);
      SnapCache.setVisibleGaps(oracleGaps);
      const oracleH = SnapCache.getHorizontalGapIndex();
      const oracleV = SnapCache.getVerticalGapIndex();
      const oracleSnaps = offsets.map((off) =>
        snapDraggedElements([dragged], { ...off }, app, evt, map),
      );

      // Direct SoA path: SnapCache.cacheSnapData (uses dense-rank counting sort)
      SnapCache.destroy();
      SnapCache.cacheSnapData(elements, [dragged], appState, map);
      const directH = SnapCache.getHorizontalGapIndex();
      const directV = SnapCache.getVerticalGapIndex();

      assertGapIndexBitExact(directH, oracleH, `${label}.horizontal`);
      assertGapIndexBitExact(directV, oracleV, `${label}.vertical`);

      for (let i = 0; i < offsets.length; i++) {
        const actualSnap = snapDraggedElements(
          [dragged],
          { ...offsets[i] },
          app,
          evt,
          map,
        );
        expect(actualSnap).toEqual(oracleSnaps[i]);
      }

      // Lazy materialization parity
      const materialized = SnapCache.getVisibleGaps();
      expect(materialized).toEqual(oracleGaps);
      SnapCache.destroy();

      return {
        hCount: directH!.count,
        vCount: directV!.count,
      };
    };

    it("matches oracle GapIntervalIndex & snapDraggedElements bit-for-bit on 200 fractional rotated elements (high cardinality)", () => {
      const rand = createSeededRand(9921);
      const dragged = newElement({
        type: "rectangle",
        x: 120.5,
        y: 120.25,
        width: 55,
        height: 38,
      });
      const elements: NonDeletedExcalidrawElement[] = [dragged];

      for (let i = 0; i < 200; i++) {
        const type =
          i % 3 === 0 ? "rectangle" : i % 3 === 1 ? "diamond" : "ellipse";
        elements.push(
          newElement({
            type,
            x: -240 + rand() * 1600,
            y: -180 + rand() * 1100,
            width: 30 + rand() * 90,
            height: 24 + rand() * 75,
            angle: (rand() * Math.PI * 2) as Radians,
          }),
        );
      }

      const appState = createAppState({
        width: 2400,
        height: 1800,
        scrollX: 400,
        scrollY: 300,
        zoom: { value: 1 as NormalizedZoomValue },
        objectsSnapModeEnabled: true,
        selectedElementIds: { [dragged.id]: true },
      });

      const offsets = Array.from({ length: 20 }, (_, i) => ({
        x: -200 + i * 67.35,
        y: -150 + ((i * 5) % 13) * 74.2,
      }));

      const counts = assertDirectMatchesOracle(
        elements,
        dragged,
        appState,
        offsets,
        "200-fractional-rotated",
      );
      expect(counts.hCount).toBeGreaterThan(500);
      expect(counts.vCount).toBeGreaterThan(500);
    });

    it("preserves exact original-order stability under heavy duplicate minY/minX rows & columns and -0/+0 negative coords", () => {
      const dragged = newElement({
        type: "rectangle",
        x: 500,
        y: 500,
        width: 40,
        height: 30,
      });
      const elements: NonDeletedExcalidrawElement[] = [dragged];

      // 6 rows x 15 cols with deliberately scrambled input order + explicit -0 / +0 / negative values
      const rowYs = [-0, 0, -120.5, -120.5, 80.25, 80.25];
      const colXs = [
        240, -0, 0, -160.75, 480, 120, 360, -80.25, 600, 720, -240, 840, 960,
        1080, 1200,
      ];
      for (let r = 0; r < rowYs.length; r++) {
        for (let c = 0; c < colXs.length; c++) {
          elements.push(
            newElement({
              type: "rectangle",
              x: colXs[(c * 7 + r * 3) % colXs.length],
              y: rowYs[r],
              width: 32,
              height: 28,
            }),
          );
        }
      }

      const appState = createAppState({
        width: 2400,
        height: 1400,
        scrollX: 400,
        scrollY: 300,
        zoom: { value: 1 as NormalizedZoomValue },
        objectsSnapModeEnabled: true,
        selectedElementIds: { [dragged.id]: true },
      });

      const offsets = [
        { x: -500, y: -500 },
        { x: -460, y: -620.5 },
        { x: -340, y: -419.75 },
        { x: -200, y: -500 },
        { x: 100, y: -419.75 },
      ];

      const counts = assertDirectMatchesOracle(
        elements,
        dragged,
        appState,
        offsets,
        "heavy-ties-neg-zero",
      );
      expect(counts.hCount).toBeGreaterThan(200);
      expect(counts.vCount).toBeGreaterThan(200);

      // Verify zero -0 in overlapStarts
      SnapCache.cacheSnapData(
        elements,
        [dragged],
        appState,
        arrayToMap(elements),
      );
      const hIdx = SnapCache.getHorizontalGapIndex()!;
      const vIdx = SnapCache.getVerticalGapIndex()!;
      for (let k = 0; k < hIdx.count; k++) {
        expect(Object.is(hIdx.overlapStarts[k], -0)).toBe(false);
      }
      for (let k = 0; k < vIdx.count; k++) {
        expect(Object.is(vIdx.overlapStarts[k], -0)).toBe(false);
      }
      SnapCache.destroy();
    });

    it("handles empty (0 ref), 1-element, and 2-element scenes cleanly without OOB reads", () => {
      const dragged = newElement({
        type: "rectangle",
        x: 10,
        y: 10,
        width: 50,
        height: 40,
      });
      const ref1 = newElement({
        type: "rectangle",
        x: 120,
        y: 10,
        width: 50,
        height: 40,
      });
      const ref2 = newElement({
        type: "rectangle",
        x: 240,
        y: 15,
        width: 50,
        height: 40,
      });

      const appState = createAppState({
        width: 1000,
        height: 800,
        scrollX: 0,
        scrollY: 0,
        zoom: { value: 1 as NormalizedZoomValue },
        objectsSnapModeEnabled: true,
        selectedElementIds: { [dragged.id]: true },
      });

      // 0 reference elements
      const c0 = assertDirectMatchesOracle(
        [dragged],
        dragged,
        appState,
        [{ x: 20, y: 0 }],
        "empty-0-ref",
      );
      expect(c0).toEqual({ hCount: 0, vCount: 0 });

      // 1 reference element
      const c1 = assertDirectMatchesOracle(
        [dragged, ref1],
        dragged,
        appState,
        [{ x: 20, y: 0 }],
        "single-1-ref",
      );
      expect(c1).toEqual({ hCount: 0, vCount: 0 });

      // 2 reference elements -> exactly 1 horizontal gap, 0 vertical gaps
      const c2 = assertDirectMatchesOracle(
        [dragged, ref1, ref2],
        dragged,
        appState,
        [{ x: 180, y: 2 }],
        "pair-2-ref",
      );
      expect(c2).toEqual({ hCount: 1, vCount: 0 });
    });

    it("grows tmpOvRank & order past GAP_SCRATCH_MAX (65,536) and preserves bit-exact parity at the 99,999-pair cap", () => {
      // 460 tall narrow bars staggered horizontally and vertically so nearly every pair
      // overlaps in Y and is separated in X -> produces > 70,000 horizontal gaps and hits
      // the 99,999 pair-count cutoff (crossing GAP_SCRATCH_MAX = 65,536!).
      const dragged = newElement({
        type: "rectangle",
        x: -200,
        y: 100,
        width: 20,
        height: 40,
      });
      const elements: NonDeletedExcalidrawElement[] = [dragged];
      for (let i = 0; i < 460; i++) {
        elements.push(
          newElement({
            type: "rectangle",
            x: i * 10,
            y: (i % 97) * 0.5,
            width: 5,
            height: 200,
          }),
        );
      }

      const appState = createAppState({
        width: 6000,
        height: 1000,
        scrollX: 300,
        scrollY: 100,
        zoom: { value: 1 as NormalizedZoomValue },
        objectsSnapModeEnabled: true,
        selectedElementIds: { [dragged.id]: true },
      });

      const counts = assertDirectMatchesOracle(
        elements,
        dragged,
        appState,
        [
          { x: 250, y: 10 },
          { x: 500, y: 40 },
        ],
        "spike-over-65536-and-99999-cap",
      );
      expect(counts.hCount).toBeGreaterThan(65536);
      expect(counts.hCount).toBeLessThanOrEqual(99999);
    });
  });

  describe("20. Perf Shot 1 — Block-32 Compact SoA GapIndex, Ungrouped cacheSnapData & Pass-2 Parity", () => {
    const oracleRound = (x: number): number => {
      const rounded = Math.round(x * 1e6) / 1e6;
      return rounded === 0 ? 0 : rounded;
    };

    const buildOraclePointSnapLines = (
      nearestSnapsX: Snaps,
      nearestSnapsY: Snaps,
    ): PointSnapLine[] => {
      const snapsX: { [key: string]: number[] } = {};
      const snapsY: { [key: string]: number[] } = {};

      for (const snap of nearestSnapsX) {
        if (snap.type === "point") {
          const key = oracleRound(snap.points[0][0]);
          if (!snapsX[key]) {
            snapsX[key] = [];
          }
          for (const pt of snap.points) {
            snapsX[key].push(oracleRound(pt[1]));
          }
        }
      }

      for (const snap of nearestSnapsY) {
        if (snap.type === "point") {
          const key = oracleRound(snap.points[0][1]);
          if (!snapsY[key]) {
            snapsY[key] = [];
          }
          for (const pt of snap.points) {
            snapsY[key].push(oracleRound(pt[0]));
          }
        }
      }

      const dedupeAxis = (
        fixed: number,
        coords: number[],
        fixedIsX: boolean,
      ): GlobalPoint[] => {
        coords.sort((a, b) => a - b);
        const seen = new Set<number>();
        const out: GlobalPoint[] = [];
        for (const c of coords) {
          if (!seen.has(c)) {
            seen.add(c);
            out.push(
              fixedIsX
                ? pointFrom<GlobalPoint>(fixed, c)
                : pointFrom<GlobalPoint>(c, fixed),
            );
          }
        }
        return out;
      };

      const lines: PointSnapLine[] = [];
      for (const [key, ys] of Object.entries(snapsX)) {
        lines.push({
          type: "points",
          points: dedupeAxis(Number(key), ys, true),
        });
      }
      for (const [key, xs] of Object.entries(snapsY)) {
        lines.push({
          type: "points",
          points: dedupeAxis(Number(key), xs, false),
        });
      }
      return lines;
    };

    const buildOracleGapSnapLines = (
      dragOffset: { x: number; y: number },
      gapSnaps: readonly GapSnap[],
      baseBounds: readonly [number, number, number, number],
    ): GapSnapLine[] => {
      if (gapSnaps.length === 0) {
        return [];
      }
      const minX = baseBounds[0] + dragOffset.x;
      const minY = baseBounds[1] + dragOffset.y;
      const maxX = baseBounds[2] + dragOffset.x;
      const maxY = baseBounds[3] + dragOffset.y;
      const rMinX = oracleRound(minX);
      const rMinY = oracleRound(minY);
      const rMaxX = oracleRound(maxX);
      const rMaxY = oracleRound(maxY);

      const seen = new Set<string>();
      const out: GapSnapLine[] = [];
      const pushUnique = (
        direction: "horizontal" | "vertical",
        rx0: number,
        ry0: number,
        rx1: number,
        ry1: number,
      ) => {
        const key = `${rx0},${ry0},${rx1},${ry1}`;
        if (!seen.has(key)) {
          seen.add(key);
          out.push({
            type: "gap",
            direction,
            points: [
              pointFrom<GlobalPoint>(rx0, ry0),
              pointFrom<GlobalPoint>(rx1, ry1),
            ],
          });
        }
      };

      for (const gapSnap of gapSnaps) {
        const { gap, direction } = gapSnap;
        const { overlap, startBounds, endBounds } = gap;
        switch (direction) {
          case "center_horizontal": {
            const rangeStart = Math.max(minY, overlap[0]);
            const rangeEnd = Math.min(maxY, overlap[1]);
            if (rangeStart <= rangeEnd) {
              const rY = oracleRound((rangeStart + rangeEnd) / 2);
              pushUnique(
                "horizontal",
                oracleRound(gap.startSide[0][0]),
                rY,
                rMinX,
                rY,
              );
              pushUnique(
                "horizontal",
                rMaxX,
                rY,
                oracleRound(gap.endSide[0][0]),
                rY,
              );
            }
            break;
          }
          case "center_vertical": {
            const rangeStart = Math.max(minX, overlap[0]);
            const rangeEnd = Math.min(maxX, overlap[1]);
            if (rangeStart <= rangeEnd) {
              const rX = oracleRound((rangeStart + rangeEnd) / 2);
              pushUnique(
                "vertical",
                rX,
                oracleRound(gap.startSide[0][1]),
                rX,
                rMinY,
              );
              pushUnique(
                "vertical",
                rX,
                rMaxY,
                rX,
                oracleRound(gap.endSide[0][1]),
              );
            }
            break;
          }
          case "side_right": {
            const rangeStart = Math.max(minY, overlap[0]);
            const rangeEnd = Math.min(maxY, overlap[1]);
            if (rangeStart <= rangeEnd) {
              const rY = oracleRound((rangeStart + rangeEnd) / 2);
              pushUnique(
                "horizontal",
                oracleRound(startBounds[2]),
                rY,
                oracleRound(endBounds[0]),
                rY,
              );
              pushUnique(
                "horizontal",
                oracleRound(endBounds[2]),
                rY,
                rMinX,
                rY,
              );
            }
            break;
          }
          case "side_left": {
            const rangeStart = Math.max(minY, overlap[0]);
            const rangeEnd = Math.min(maxY, overlap[1]);
            if (rangeStart <= rangeEnd) {
              const rY = oracleRound((rangeStart + rangeEnd) / 2);
              pushUnique(
                "horizontal",
                rMaxX,
                rY,
                oracleRound(startBounds[0]),
                rY,
              );
              pushUnique(
                "horizontal",
                oracleRound(startBounds[2]),
                rY,
                oracleRound(endBounds[0]),
                rY,
              );
            }
            break;
          }
          case "side_top": {
            const rangeStart = Math.max(minX, overlap[0]);
            const rangeEnd = Math.min(maxX, overlap[1]);
            if (rangeStart <= rangeEnd) {
              const rX = oracleRound((rangeStart + rangeEnd) / 2);
              pushUnique(
                "vertical",
                rX,
                rMaxY,
                rX,
                oracleRound(startBounds[1]),
              );
              pushUnique(
                "vertical",
                rX,
                oracleRound(startBounds[3]),
                rX,
                oracleRound(endBounds[1]),
              );
            }
            break;
          }
          case "side_bottom": {
            const rangeStart = Math.max(minX, overlap[0]);
            const rangeEnd = Math.min(maxX, overlap[1]);
            if (rangeStart <= rangeEnd) {
              const rX = oracleRound((rangeStart + rangeEnd) / 2);
              pushUnique(
                "vertical",
                rX,
                oracleRound(startBounds[3]),
                rX,
                oracleRound(endBounds[1]),
              );
              pushUnique("vertical", rX, oracleRound(endBounds[3]), rX, rMinY);
            }
            break;
          }
        }
      }
      return out;
    };

    const linearSnapDraggedElementsOracle = (
      elements: readonly ExcalidrawElement[],
      rawDragOffset: { x: number; y: number },
      app: AppClassProperties,
      event: KeyboardModifiersObject,
      elementsMap: ElementsMap,
      referenceSnapPoints: readonly GlobalPoint[],
      visibleGaps: {
        horizontalGaps: readonly Gap[];
        verticalGaps: readonly Gap[];
      },
    ): {
      snapOffset: { x: number; y: number };
      snapLines: SnapLine[];
    } => {
      const selectedElements = getSelectedElements(elements, app.state);
      if (
        !isSnappingEnabled({ app, event, selectedElements }) ||
        selectedElements.length === 0
      ) {
        return { snapOffset: { x: 0, y: 0 }, snapLines: [] };
      }

      const dragOffset = {
        x: oracleRound(rawDragOffset.x),
        y: oracleRound(rawDragOffset.y),
      };
      const baseBounds = getCommonBounds(selectedElements, elementsMap);

      const collectLinearPoints = (
        selectionSnapPoints: readonly GlobalPoint[],
        nearestSnapsX: Snaps,
        nearestSnapsY: Snaps,
        minOffset: { x: number; y: number },
      ) => {
        for (const thisPt of selectionSnapPoints) {
          for (const refPt of referenceSnapPoints) {
            const offsetX = oracleRound(refPt[0] - thisPt[0]);
            const offsetY = oracleRound(refPt[1] - thisPt[1]);

            if (Math.abs(offsetX) <= minOffset.x) {
              if (Math.abs(offsetX) < minOffset.x) {
                nearestSnapsX.length = 0;
              }
              nearestSnapsX.push({
                type: "point",
                points: [thisPt, refPt],
                offset: offsetX,
              });
              minOffset.x = Math.abs(offsetX);
            }

            if (Math.abs(offsetY) <= minOffset.y) {
              if (Math.abs(offsetY) < minOffset.y) {
                nearestSnapsY.length = 0;
              }
              nearestSnapsY.push({
                type: "point",
                points: [thisPt, refPt],
                offset: offsetY,
              });
              minOffset.y = Math.abs(offsetY);
            }
          }
        }
      };

      const collectLinearGaps = (
        offset: { x: number; y: number },
        nearestSnapsX: Snaps,
        nearestSnapsY: Snaps,
        minOffset: { x: number; y: number },
      ) => {
        const minX = oracleRound(baseBounds[0] + offset.x);
        const minY = oracleRound(baseBounds[1] + offset.y);
        const maxX = oracleRound(baseBounds[2] + offset.x);
        const maxY = oracleRound(baseBounds[3] + offset.y);
        const centerX = (minX + maxX) / 2;
        const centerY = (minY + maxY) / 2;

        for (const gap of visibleGaps.horizontalGaps) {
          if (
            !Number.isFinite(gap.overlap[0]) ||
            !Number.isFinite(gap.overlap[1]) ||
            !rangesOverlap(rangeInclusive(minY, maxY), gap.overlap)
          ) {
            continue;
          }

          const gapMidX = gap.startSide[0][0] + gap.length / 2;
          const centerOffset = oracleRound(gapMidX - centerX);
          const gapIsLargerThanSelection = gap.length > maxX - minX;
          if (
            gapIsLargerThanSelection &&
            Math.abs(centerOffset) <= minOffset.x
          ) {
            if (Math.abs(centerOffset) < minOffset.x) {
              nearestSnapsX.length = 0;
            }
            minOffset.x = Math.abs(centerOffset);
            nearestSnapsX.push({
              type: "gap",
              direction: "center_horizontal",
              gap,
              offset: centerOffset,
            });
            continue;
          }

          const sideOffsetRight = oracleRound(
            gap.length - (minX - gap.endBounds[2]),
          );
          if (Math.abs(sideOffsetRight) <= minOffset.x) {
            if (Math.abs(sideOffsetRight) < minOffset.x) {
              nearestSnapsX.length = 0;
            }
            minOffset.x = Math.abs(sideOffsetRight);
            nearestSnapsX.push({
              type: "gap",
              direction: "side_right",
              gap,
              offset: sideOffsetRight,
            });
            continue;
          }

          const sideOffsetLeft = oracleRound(
            gap.startBounds[0] - maxX - gap.length,
          );
          if (Math.abs(sideOffsetLeft) <= minOffset.x) {
            if (Math.abs(sideOffsetLeft) < minOffset.x) {
              nearestSnapsX.length = 0;
            }
            minOffset.x = Math.abs(sideOffsetLeft);
            nearestSnapsX.push({
              type: "gap",
              direction: "side_left",
              gap,
              offset: sideOffsetLeft,
            });
          }
        }

        for (const gap of visibleGaps.verticalGaps) {
          if (
            !Number.isFinite(gap.overlap[0]) ||
            !Number.isFinite(gap.overlap[1]) ||
            !rangesOverlap(rangeInclusive(minX, maxX), gap.overlap)
          ) {
            continue;
          }

          const gapMidY = gap.startSide[0][1] + gap.length / 2;
          const centerOffset = oracleRound(gapMidY - centerY);
          const gapIsLargerThanSelection = gap.length > maxY - minY;
          if (
            gapIsLargerThanSelection &&
            Math.abs(centerOffset) <= minOffset.y
          ) {
            if (Math.abs(centerOffset) < minOffset.y) {
              nearestSnapsY.length = 0;
            }
            minOffset.y = Math.abs(centerOffset);
            nearestSnapsY.push({
              type: "gap",
              direction: "center_vertical",
              gap,
              offset: centerOffset,
            });
            continue;
          }

          const sideOffsetTop = oracleRound(
            gap.startBounds[1] - maxY - gap.length,
          );
          if (Math.abs(sideOffsetTop) <= minOffset.y) {
            if (Math.abs(sideOffsetTop) < minOffset.y) {
              nearestSnapsY.length = 0;
            }
            minOffset.y = Math.abs(sideOffsetTop);
            nearestSnapsY.push({
              type: "gap",
              direction: "side_top",
              gap,
              offset: sideOffsetTop,
            });
            continue;
          }

          const sideOffsetBottom = oracleRound(
            gap.length - (minY - gap.endBounds[3]),
          );
          if (Math.abs(sideOffsetBottom) <= minOffset.y) {
            if (Math.abs(sideOffsetBottom) < minOffset.y) {
              nearestSnapsY.length = 0;
            }
            minOffset.y = Math.abs(sideOffsetBottom);
            nearestSnapsY.push({
              type: "gap",
              direction: "side_bottom",
              gap,
              offset: sideOffsetBottom,
            });
          }
        }
      };

      const nearestSnapsX: Snaps = [];
      const nearestSnapsY: Snaps = [];
      const snapDistance = getSnapDistance(app.state.zoom.value);
      const minOffset = { x: snapDistance, y: snapDistance };

      collectLinearPoints(
        getElementsCorners(selectedElements, elementsMap, {
          dragOffset,
          baseBounds,
        }),
        nearestSnapsX,
        nearestSnapsY,
        minOffset,
      );
      collectLinearGaps(dragOffset, nearestSnapsX, nearestSnapsY, minOffset);

      if (nearestSnapsX.length === 0 && nearestSnapsY.length === 0) {
        return { snapOffset: { x: 0, y: 0 }, snapLines: [] };
      }

      const snapOffset = {
        x: nearestSnapsX[0]?.offset ?? 0,
        y: nearestSnapsY[0]?.offset ?? 0,
      };

      minOffset.x = 0;
      minOffset.y = 0;
      nearestSnapsX.length = 0;
      nearestSnapsY.length = 0;
      const newDragOffset = {
        x: oracleRound(dragOffset.x + snapOffset.x),
        y: oracleRound(dragOffset.y + snapOffset.y),
      };

      collectLinearPoints(
        getElementsCorners(selectedElements, elementsMap, {
          dragOffset: newDragOffset,
          baseBounds,
        }),
        nearestSnapsX,
        nearestSnapsY,
        minOffset,
      );
      collectLinearGaps(newDragOffset, nearestSnapsX, nearestSnapsY, minOffset);

      const pointSnapLines = buildOraclePointSnapLines(
        nearestSnapsX,
        nearestSnapsY,
      );
      const gapSnaps: GapSnap[] = [];
      for (const snap of nearestSnapsX) {
        if (snap.type === "gap") {
          gapSnaps.push(snap);
        }
      }
      for (const snap of nearestSnapsY) {
        if (snap.type === "gap") {
          gapSnaps.push(snap);
        }
      }
      const gapSnapLines = buildOracleGapSnapLines(
        newDragOffset,
        gapSnaps,
        baseBounds,
      );

      return {
        snapOffset,
        snapLines: [...pointSnapLines, ...gapSnapLines],
      };
    };

    it("(a) matches linear oracle bit-for-bit across Block-32 gap boundaries (0, 1, 31, 32, 33, 63, 64, 65) with empty rank buckets, -0/+0 coords, and duplicate overlapStart ties", () => {
      const boundaryCounts = [0, 1, 31, 32, 33, 63, 64, 65] as const;

      const buildExactGapScene = (
        targetCount: number,
        axis: "horizontal" | "vertical",
      ) => {
        const makeRect = (
          id: string,
          x: number,
          y: number,
          width: number,
          height: number,
          seed: number,
        ): NonDeleted<ExcalidrawRectangleElement> => {
          const rect = newElement({
            type: "rectangle",
            x: axis === "horizontal" ? x : y,
            y: axis === "horizontal" ? y : x,
            width: axis === "horizontal" ? width : height,
            height: axis === "horizontal" ? height : width,
            seed,
            version: 1,
            versionNonce: seed,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
          rect.id = id;
          return rect;
        };

        const dragged = makeRect(
          `b32-${axis}-${targetCount}-drag`,
          0,
          0,
          60,
          20,
          20_000,
        );

        if (targetCount === 0) {
          const c0 = makeRect(`b32-${axis}-0-c0`, -190, -50, 360, 20, 20_001);
          const c1 = makeRect(`b32-${axis}-0-c1`, -185, 25, 360, 10, 20_002);
          return { elements: [dragged, c0, c1], dragged };
        }

        const anchor = makeRect(
          `b32-${axis}-${targetCount}-anchor`,
          -200,
          -0,
          20,
          2000,
          20_010,
        );
        // Overlapping in primary axis with both anchor and all B_r -> 0 gaps,
        // forcing empty rank buckets at minCross = -50 and minCross = 25.
        const emptyBefore = makeRect(
          `b32-${axis}-${targetCount}-empty-before`,
          -190,
          -50,
          360,
          20,
          20_011,
        );
        const emptyMid = makeRect(
          `b32-${axis}-${targetCount}-empty-mid`,
          -190,
          25,
          360,
          10,
          20_012,
        );

        const elements: NonDeletedExcalidrawElement[] = [
          dragged,
          anchor,
          emptyBefore,
          emptyMid,
        ];

        for (let r = 0; r < targetCount; r++) {
          const primary = 100 + (r % 3) * 5;
          const cross =
            r === 0 ? -0 : r === 1 ? 0 : (Math.floor((r - 2) / 3) + 1) * 40;
          const crossLen = 18 + ((r * 7) % 19);
          elements.push(
            makeRect(
              `b32-${axis}-${targetCount}-b-${r}`,
              primary,
              cross,
              40,
              crossLen,
              20_100 + r,
            ),
          );
        }

        return { elements, dragged };
      };

      const baseProbeOffsets: readonly { x: number; y: number }[] = [
        { x: -68, y: 0 }, // k = 0..1 (-0 / +0 tie)
        { x: 422, y: 40 }, // k = 2..4 (duplicate overlapStart tie)
        { x: -542, y: 26 }, // empty rank bucket cross-range
        { x: -68, y: 405 }, // k = 31 (last slot of Block 0)
        { x: 422, y: 445 }, // k = 32 (first slot of Block 1)
        { x: -68, y: 425 }, // straddling Block 0 | Block 1 boundary (k = 31..32)
        { x: 422, y: 842 }, // k = 63..64 (duplicate overlapStart split across Block 1 | Block 2)
        { x: -542, y: 1200 }, // beyond max overlapStart
      ];

      const assertGapIndexLazyGettersBitExact = (
        directIdx: ReturnType<typeof SnapCache.getHorizontalGapIndex>,
        oracleIdx: ReturnType<typeof SnapCache.getHorizontalGapIndex>,
      ) => {
        expect(directIdx).not.toBeNull();
        expect(oracleIdx).not.toBeNull();
        const direct = directIdx!;
        const oracle = oracleIdx!;
        expect(direct.count).toBe(oracle.count);
        expect(direct.origIndices).toEqual(oracle.origIndices);

        // Cold materialization + cached identity checks on all 5 lazy getters
        const dOv = direct.overlapStarts;
        const dStartMins = direct.startMins;
        const dStartSide = direct.startSideCoords;
        const dEndMaxs = direct.endMaxs;
        const dLengths = direct.lengths;

        expect(direct.overlapStarts).toBe(dOv);
        expect(direct.startMins).toBe(dStartMins);
        expect(direct.startSideCoords).toBe(dStartSide);
        expect(direct.endMaxs).toBe(dEndMaxs);
        expect(direct.lengths).toBe(dLengths);

        expect(dOv.length).toBe(oracle.count);
        expect(dStartMins.length).toBe(oracle.count);
        expect(dStartSide.length).toBe(oracle.count);
        expect(dEndMaxs.length).toBe(oracle.count);
        expect(dLengths.length).toBe(oracle.count);

        for (let k = 0; k < oracle.count; k++) {
          expect(Object.is(dOv[k], -0)).toBe(false);
          expect(Object.is(dOv[k], oracle.overlapStarts[k])).toBe(true);
          expect(Object.is(dStartMins[k], oracle.startMins[k])).toBe(true);
          expect(Object.is(dStartSide[k], oracle.startSideCoords[k])).toBe(
            true,
          );
          expect(Object.is(dEndMaxs[k], oracle.endMaxs[k])).toBe(true);
          expect(Object.is(dLengths[k], oracle.lengths[k])).toBe(true);
        }
      };

      for (const axis of ["horizontal", "vertical"] as const) {
        for (const targetCount of boundaryCounts) {
          const { elements, dragged } = buildExactGapScene(targetCount, axis);
          const map = arrayToMap(elements);
          const appState = createAppState({
            width: 3200,
            height: 4000,
            scrollX: 1200,
            scrollY: 1200,
            zoom: { value: 1 as NormalizedZoomValue },
            objectsSnapModeEnabled: true,
            gridModeEnabled: false,
            selectedElementIds: { [dragged.id]: true },
            selectedElementsAreBeingDragged: true,
          });
          const app = createMockApp(appState);

          const oracle = getReferenceSnapPointsAndVisibleGaps(
            elements,
            [dragged],
            appState,
            map,
          );

          // Build oracle indices via setVisibleGaps for direct lazy-getter parity
          SnapCache.destroy();
          SnapCache.setVisibleGaps(oracle.visibleGaps);
          const oracleHIdx = SnapCache.getHorizontalGapIndex();
          const oracleVIdx = SnapCache.getVerticalGapIndex();

          SnapCache.destroy();
          SnapCache.cacheSnapData(elements, [dragged], appState, map);

          const directHIdx = SnapCache.getHorizontalGapIndex();
          const directVIdx = SnapCache.getVerticalGapIndex();
          const targetIdx = axis === "horizontal" ? directHIdx : directVIdx;
          expect(targetIdx).not.toBeNull();
          expect(targetIdx!.count).toBe(targetCount);

          assertGapIndexLazyGettersBitExact(directHIdx, oracleHIdx);
          assertGapIndexLazyGettersBitExact(directVIdx, oracleVIdx);

          const materializedGaps = SnapCache.getVisibleGaps();
          expect(materializedGaps).toEqual(oracle.visibleGaps);
          expect(SnapCache.getReferenceSnapPoints()).toEqual(
            oracle.referenceSnapPoints,
          );

          // Confirm -0 is normalized to +0 in materialized gap overlap starts
          for (const g of materializedGaps!.horizontalGaps) {
            expect(Object.is(g.overlap[0], -0)).toBe(false);
          }
          for (const g of materializedGaps!.verticalGaps) {
            expect(Object.is(g.overlap[0], -0)).toBe(false);
          }

          for (const baseOff of baseProbeOffsets) {
            const off =
              axis === "horizontal"
                ? { x: baseOff.x, y: baseOff.y }
                : { x: baseOff.y, y: baseOff.x };
            const actualSnap = snapDraggedElements(
              elements,
              { ...off },
              app,
              NO_MODIFIERS,
              map,
            );
            const expectedSnap = linearSnapDraggedElementsOracle(
              elements,
              { ...off },
              app,
              NO_MODIFIERS,
              map,
              oracle.referenceSnapPoints,
              oracle.visibleGaps,
            );
            expect(actualSnap).toEqual(expectedSnap);
          }
        }
      }
      SnapCache.destroy();
    });

    it("(b) never skips Pass-2 gap collection on snapOffset={0,0} (early-return center/side_right trap) or single-axis snapOffset={0,nonzero} Y-shift into a new horizontal gap", () => {
      // Trap 1: Pass 1 (minOffset.x = 8) evaluates Gap #1 (absCenter = 5, absRight = 0)
      // and early-returns on center_horizontal, then Gap #2 (absLeft = 0) wins with
      // snapOffset = { x: 0, y: 0 }. Pass 2 (minOffset.x = 0) skips absCenter = 5 and
      // MUST emit Gap #1's side_right snap lines alongside Gap #2's side_left lines!
      const makeRect = (
        id: string,
        x: number,
        y: number,
        width: number,
        height: number,
        seed: number,
      ): NonDeleted<ExcalidrawRectangleElement> => {
        const rect = newElement({
          type: "rectangle",
          x,
          y,
          width,
          height,
          seed,
          version: 1,
          versionNonce: seed,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        rect.id = id;
        return rect;
      };

      const dragged1 = makeRect("p2-trap1-drag", 105.5, 100, 1, 60, 21_001);
      // Gap #1: L = 2 (> W = 1), gapMidX = 101, centerOffset = -5 (absCenter = 5),
      // sideOffsetRight = 2 - (105.5 - 103.5) = 0 (absRight = 0), overlap = [100, 120]
      const e1 = makeRect("p2-trap1-e1", 90, 100, 10, 20, 21_002);
      const e2 = makeRect("p2-trap1-e2", 102, 100, 1.5, 20, 21_003);
      // Gap #2 on disjoint Y band [140, 160]: L = 13.5,
      // sideOffsetLeft = 120 - 106.5 - 13.5 = 0 (absLeft = 0), overlap = [140, 160]
      const e3 = makeRect("p2-trap1-e3", 120, 140, 5, 20, 21_004);
      const e4 = makeRect("p2-trap1-e4", 138.5, 140, 6.5, 20, 21_005);

      const elements1: NonDeletedExcalidrawElement[] = [
        dragged1,
        e1,
        e2,
        e3,
        e4,
      ];
      const map1 = arrayToMap(elements1);
      const appState1 = createAppState({
        width: 800,
        height: 600,
        scrollX: 0,
        scrollY: 0,
        zoom: { value: 1 as NormalizedZoomValue },
        objectsSnapModeEnabled: true,
        gridModeEnabled: false,
        selectedElementIds: { [dragged1.id]: true },
        selectedElementsAreBeingDragged: true,
      });
      const app1 = createMockApp(appState1);

      const oracleGaps1 = getVisibleGaps(
        elements1,
        [dragged1],
        appState1,
        map1,
      );
      expect(oracleGaps1.horizontalGaps).toHaveLength(2);
      expect(oracleGaps1.verticalGaps).toHaveLength(0);

      SnapCache.destroy();
      SnapCache.setReferenceSnapPoints([]);
      SnapCache.cacheSnapData(elements1, [dragged1], appState1, map1, {
        points: false,
        gaps: true,
      });

      const actual1 = snapDraggedElements(
        elements1,
        { x: 0, y: 0 },
        app1,
        NO_MODIFIERS,
        map1,
      );
      const oracle1 = linearSnapDraggedElementsOracle(
        elements1,
        { x: 0, y: 0 },
        app1,
        NO_MODIFIERS,
        map1,
        [],
        oracleGaps1,
      );

      expect(actual1.snapOffset).toEqual({ x: 0, y: 0 });
      expect(actual1.snapLines).toHaveLength(4);
      // Verify Gap #1's side_right snap line at y = 110 is explicitly emitted in Pass 2
      expect(actual1.snapLines).toContainEqual({
        type: "gap",
        direction: "horizontal",
        points: [
          pointFrom<GlobalPoint>(103.5, 110),
          pointFrom<GlobalPoint>(105.5, 110),
        ],
      });
      // Verify Gap #2's side_left snap line at y = 150 is also emitted
      expect(actual1.snapLines).toContainEqual({
        type: "gap",
        direction: "horizontal",
        points: [
          pointFrom<GlobalPoint>(106.5, 150),
          pointFrom<GlobalPoint>(120, 150),
        ],
      });
      expect(actual1).toEqual(oracle1);

      // Trap 2: snapOffset.x === 0, snapOffset.y === +5 shifts [minY, maxY] from
      // [98, 118] (disjoint from Gap H's [120, 160]) into [103, 123] (strictly
      // overlapping [120, 160] at y = 121.5) where Gap H has X offset === 0!
      const gapStart = newElement({
        type: "ellipse",
        x: 100,
        y: 120,
        width: 40,
        height: 40,
        angle: (Math.PI / 4) as Radians,
        seed: 21_101,
        version: 1,
        versionNonce: 21_101,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawEllipseElement>>;
      gapStart.id = "p2-trap2-gap-start";

      const gapEnd = newElement({
        type: "ellipse",
        x: 200,
        y: 120,
        width: 40,
        height: 40,
        angle: (Math.PI / 4) as Radians,
        seed: 21_102,
        version: 1,
        versionNonce: 21_102,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawEllipseElement>>;
      gapEnd.id = "p2-trap2-gap-end";

      const anchorX = makeRect("p2-trap2-anchor-x", 300, 300, 40, 20, 21_103);
      const anchorY = makeRect("p2-trap2-anchor-y", 550, 103, 40, 20, 21_104);
      const dragged2 = makeRect("p2-trap2-drag", 300, 98, 40, 20, 21_105);

      const elements2: NonDeletedExcalidrawElement[] = [
        dragged2,
        gapStart,
        gapEnd,
        anchorX,
        anchorY,
      ];
      const map2 = arrayToMap(elements2);
      const appState2 = createAppState({
        width: 900,
        height: 600,
        scrollX: 0,
        scrollY: 0,
        zoom: { value: 1 as NormalizedZoomValue },
        objectsSnapModeEnabled: true,
        gridModeEnabled: false,
        selectedElementIds: { [dragged2.id]: true },
        selectedElementsAreBeingDragged: true,
      });
      const app2 = createMockApp(appState2);

      const oracleData2 = getReferenceSnapPointsAndVisibleGaps(
        elements2,
        [dragged2],
        appState2,
        map2,
      );

      SnapCache.destroy();
      SnapCache.cacheSnapData(elements2, [dragged2], appState2, map2);

      const actual2 = snapDraggedElements(
        elements2,
        { x: 0, y: 0 },
        app2,
        NO_MODIFIERS,
        map2,
      );
      const oracle2 = linearSnapDraggedElementsOracle(
        elements2,
        { x: 0, y: 0 },
        app2,
        NO_MODIFIERS,
        map2,
        oracleData2.referenceSnapPoints,
        oracleData2.visibleGaps,
      );

      expect(actual2.snapOffset).toEqual({ x: 0, y: 5 });
      const horizontalGapLines2 = actual2.snapLines.filter(
        (line): line is GapSnapLine =>
          line.type === "gap" && line.direction === "horizontal",
      );
      expect(horizontalGapLines2).toEqual([
        {
          type: "gap",
          direction: "horizontal",
          points: [
            pointFrom<GlobalPoint>(140, 121.5),
            pointFrom<GlobalPoint>(200, 121.5),
          ],
        },
        {
          type: "gap",
          direction: "horizontal",
          points: [
            pointFrom<GlobalPoint>(240, 121.5),
            pointFrom<GlobalPoint>(300, 121.5),
          ],
        },
      ]);
      expect(actual2).toEqual(oracle2);
      SnapCache.destroy();
    });

    it("(c) matches getReferenceSnapPointsAndVisibleGaps bit-for-bit across pure ungrouped, mixed grouped, bound-text, negative-size, rotated/unrotated lines/arrows/freedraws, and non-finite fallback", () => {
      const buildAllElementTypes = (withGroups: boolean) => {
        const dragged = newElement({
          type: "rectangle",
          x: 30,
          y: 30,
          width: 48,
          height: 36,
          seed: 22_001,
          version: 1,
          versionNonce: 22_001,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        dragged.id = "p2c-drag";

        const rectPos = newElement({
          type: "rectangle",
          x: 110,
          y: 60,
          width: 72,
          height: 44,
          angle: 0 as Radians,
          seed: 22_002,
          version: 1,
          versionNonce: 22_002,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        rectPos.id = "p2c-rect-pos";

        const rectRot = newElement({
          type: "rectangle",
          x: 240,
          y: 70,
          width: 68,
          height: 42,
          angle: 0.45 as Radians,
          seed: 22_003,
          version: 1,
          versionNonce: 22_003,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        rectRot.id = "p2c-rect-rot";

        const diamondPos = newElement({
          type: "diamond",
          x: 360,
          y: 65,
          width: 66,
          height: 50,
          angle: 0 as Radians,
          seed: 22_004,
          version: 1,
          versionNonce: 22_004,
          created: 1,
        }) as Mutable<NonDeletedExcalidrawElement>;
        diamondPos.id = "p2c-diamond-pos";

        const diamondRot = newElement({
          type: "diamond",
          x: 470,
          y: 75,
          width: 60,
          height: 48,
          angle: 0.8 as Radians,
          seed: 22_005,
          version: 1,
          versionNonce: 22_005,
          created: 1,
        }) as Mutable<NonDeletedExcalidrawElement>;
        diamondRot.id = "p2c-diamond-rot";

        const ellipsePos = newElement({
          type: "ellipse",
          x: 590,
          y: 60,
          width: 74,
          height: 46,
          angle: 0 as Radians,
          seed: 22_006,
          version: 1,
          versionNonce: 22_006,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawEllipseElement>>;
        ellipsePos.id = "p2c-ellipse-pos";

        const ellipseRot = newElement({
          type: "ellipse",
          x: 710,
          y: 70,
          width: 64,
          height: 44,
          angle: 1.1 as Radians,
          seed: 22_007,
          version: 1,
          versionNonce: 22_007,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawEllipseElement>>;
        ellipseRot.id = "p2c-ellipse-rot";

        // Negative width & height shapes (unrotated & rotated)
        const negRect = newElement({
          type: "rectangle",
          x: 200,
          y: 190,
          width: -70,
          height: 48,
          angle: 0 as Radians,
          seed: 22_008,
          version: 1,
          versionNonce: 22_008,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        negRect.id = "p2c-neg-rect";

        const negDiamond = newElement({
          type: "diamond",
          x: 280,
          y: 250,
          width: 64,
          height: -42,
          angle: 0 as Radians,
          seed: 22_009,
          version: 1,
          versionNonce: 22_009,
          created: 1,
        }) as Mutable<NonDeletedExcalidrawElement>;
        negDiamond.id = "p2c-neg-diamond";

        const negEllipseRot = newElement({
          type: "ellipse",
          x: 450,
          y: 250,
          width: -56,
          height: -38,
          angle: 0.55 as Radians,
          seed: 22_010,
          version: 1,
          versionNonce: 22_010,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawEllipseElement>>;
        negEllipseRot.id = "p2c-neg-ellipse-rot";

        // 2-point straight line & multi-point rotated curved line
        const line2 = newLinearElement({
          type: "line",
          x: 100,
          y: 320,
          width: 90,
          height: 24,
          angle: 0 as Radians,
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(90, 24)],
          roundness: null,
          seed: 22_011,
          version: 1,
          versionNonce: 22_011,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
        line2.id = "p2c-line-2pt";

        const lineMultiRot = newLinearElement({
          type: "line",
          x: 240,
          y: 320,
          width: 110,
          height: 56,
          angle: 0.35 as Radians,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(55, -24),
            pointFrom<LocalPoint>(110, 32),
          ],
          roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
          seed: 22_012,
          version: 1,
          versionNonce: 22_012,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
        lineMultiRot.id = "p2c-line-multi-rot";

        // 2-point unrotated arrow without bound text & multi-point rotated arrow WITH bound text
        const arrowPlain = newArrowElement({
          type: "arrow",
          x: 400,
          y: 330,
          width: 88,
          height: 30,
          angle: 0 as Radians,
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(88, 30)],
          roundness: null,
          endArrowhead: "arrow",
          elbowed: false,
          seed: 22_013,
          version: 1,
          versionNonce: 22_013,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
        arrowPlain.id = "p2c-arrow-plain";

        const arrowLabelId = "p2c-arrow-label";
        const arrowWithLabel = newArrowElement({
          type: "arrow",
          x: 540,
          y: 325,
          width: 120,
          height: 44,
          angle: 0.4 as Radians,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(60, 44),
            pointFrom<LocalPoint>(120, 12),
          ],
          roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
          boundElements: [{ id: arrowLabelId, type: "text" }],
          endArrowhead: "arrow",
          elbowed: false,
          seed: 22_014,
          version: 1,
          versionNonce: 22_014,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
        arrowWithLabel.id = "p2c-arrow-labeled";

        const arrowLabel = newTextElement({
          x: 580,
          y: 335,
          text: "Arrow Label",
          originalText: "Arrow Label",
          containerId: arrowWithLabel.id,
          seed: 22_015,
          version: 1,
          versionNonce: 22_015,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
        arrowLabel.id = arrowLabelId;
        arrowLabel.width = 78;
        arrowLabel.height = 24;

        // Ungrouped rectangle with protruding bound text (verifies [boundText, rect] 2-el group parity!)
        const boxLabelId = "p2c-box-label";
        const boxWithLabel = newElement({
          type: "rectangle",
          x: 700,
          y: 330,
          width: 44,
          height: 30,
          boundElements: [{ id: boxLabelId, type: "text" }],
          seed: 22_016,
          version: 1,
          versionNonce: 22_016,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        boxWithLabel.id = "p2c-box-labeled";

        const boxLabel = newTextElement({
          x: 686,
          y: 334,
          text: "Wide Label",
          originalText: "Wide Label",
          containerId: boxWithLabel.id,
          seed: 22_017,
          version: 1,
          versionNonce: 22_017,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
        boxLabel.id = boxLabelId;
        boxLabel.width = 72;
        boxLabel.height = 22;

        // Standalone rotated unbound text
        const freeText = newTextElement({
          x: 110,
          y: 440,
          text: "Standalone",
          originalText: "Standalone",
          angle: 0.25 as Radians,
          seed: 22_018,
          version: 1,
          versionNonce: 22_018,
          created: 1,
        }) as Mutable<NonDeletedExcalidrawElement>;
        freeText.id = "p2c-free-text";
        freeText.width = 84;
        freeText.height = 24;

        // Freedraws: unrotated, rotated, and empty 0-point freedraw
        const freeDrawPlain = newFreeDrawElement({
          type: "freedraw",
          x: 250,
          y: 430,
          width: 80,
          height: 46,
          angle: 0 as Radians,
          points: [
            pointFrom<LocalPoint>(0, 10),
            pointFrom<LocalPoint>(40, 0),
            pointFrom<LocalPoint>(80, 46),
          ],
          simulatePressure: true,
          seed: 22_019,
          version: 1,
          versionNonce: 22_019,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawFreeDrawElement>>;
        freeDrawPlain.id = "p2c-fd-plain";

        const freeDrawRot = newFreeDrawElement({
          type: "freedraw",
          x: 380,
          y: 430,
          width: 70,
          height: 44,
          angle: 0.65 as Radians,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(35, 44),
            pointFrom<LocalPoint>(70, 18),
          ],
          simulatePressure: true,
          seed: 22_020,
          version: 1,
          versionNonce: 22_020,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawFreeDrawElement>>;
        freeDrawRot.id = "p2c-fd-rot";

        const freeDrawEmpty = newFreeDrawElement({
          type: "freedraw",
          x: 500,
          y: 450,
          width: 0,
          height: 0,
          angle: 0 as Radians,
          points: [],
          simulatePressure: true,
          seed: 22_021,
          version: 1,
          versionNonce: 22_021,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawFreeDrawElement>>;
        freeDrawEmpty.id = "p2c-fd-empty";

        const frame = newFrameElement({
          x: 560,
          y: 430,
          width: 140,
          height: 90,
          name: "Ref Frame",
          seed: 22_022,
          version: 1,
          versionNonce: 22_022,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
        frame.id = "p2c-frame";

        const offscreen = newElement({
          type: "rectangle",
          x: 4000,
          y: 4000,
          width: 80,
          height: 60,
          seed: 22_023,
          version: 1,
          versionNonce: 22_023,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        offscreen.id = "p2c-offscreen";

        const all: NonDeletedExcalidrawElement[] = [
          dragged,
          rectPos,
          rectRot,
          diamondPos,
          diamondRot,
          ellipsePos,
          ellipseRot,
          negRect,
          negDiamond,
          negEllipseRot,
          line2,
          lineMultiRot,
          arrowPlain,
          arrowWithLabel,
          arrowLabel,
          boxWithLabel,
          boxLabel,
          freeText,
          freeDrawPlain,
          freeDrawRot,
          freeDrawEmpty,
          frame,
          offscreen,
        ];

        if (withGroups) {
          const grpA1 = newElement({
            type: "rectangle",
            x: 110,
            y: 560,
            width: 50,
            height: 36,
            groupIds: ["p2c-grp-a"],
            seed: 22_030,
            version: 1,
            versionNonce: 22_030,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
          grpA1.id = "p2c-grp-a1";

          const grpA2 = newElement({
            type: "ellipse",
            x: 180,
            y: 575,
            width: 54,
            height: 38,
            angle: 0.3 as Radians,
            groupIds: ["p2c-grp-a"],
            seed: 22_031,
            version: 1,
            versionNonce: 22_031,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawEllipseElement>>;
          grpA2.id = "p2c-grp-a2";

          // Nested group with a grouped container + bound text
          const grpLblId = "p2c-grp-nested-lbl";
          const grpNested1 = newElement({
            type: "rectangle",
            x: 320,
            y: 560,
            width: 56,
            height: 34,
            groupIds: ["p2c-inner", "p2c-outer"],
            boundElements: [{ id: grpLblId, type: "text" }],
            seed: 22_032,
            version: 1,
            versionNonce: 22_032,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
          grpNested1.id = "p2c-grp-n1";

          const grpNestedLbl = newTextElement({
            x: 324,
            y: 566,
            text: "Nested",
            originalText: "Nested",
            containerId: grpNested1.id,
            groupIds: ["p2c-inner", "p2c-outer"],
            seed: 22_033,
            version: 1,
            versionNonce: 22_033,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
          grpNestedLbl.id = grpLblId;
          grpNestedLbl.width = 48;
          grpNestedLbl.height = 18;

          const grpNested2 = newElement({
            type: "diamond",
            x: 410,
            y: 570,
            width: 52,
            height: 40,
            groupIds: ["p2c-outer"],
            seed: 22_034,
            version: 1,
            versionNonce: 22_034,
            created: 1,
          }) as Mutable<NonDeletedExcalidrawElement>;
          grpNested2.id = "p2c-grp-n2";

          all.push(grpA1, grpA2, grpNested1, grpNestedLbl, grpNested2);
        }

        return { elements: all, dragged };
      };

      const dragProbeOffsets: readonly { x: number; y: number }[] = [
        { x: 82, y: 31 },
        { x: 210, y: 155 },
        { x: 325, y: 292 },
        { x: 485, y: 405 },
        { x: 640, y: 300 },
        { x: 290, y: 530 },
      ];

      // 1. Pure ungrouped (exercises fast ungrouped cacheSnapData path) & 2. Mixed grouped
      for (const withGroups of [false, true]) {
        const { elements, dragged } = buildAllElementTypes(withGroups);
        const map = arrayToMap(elements);
        const appState = createAppState({
          width: 1200,
          height: 900,
          scrollX: 100,
          scrollY: 100,
          zoom: { value: 1 as NormalizedZoomValue },
          objectsSnapModeEnabled: true,
          gridModeEnabled: false,
          selectedElementIds: { [dragged.id]: true },
          selectedElementsAreBeingDragged: true,
        });
        const app = createMockApp(appState);

        const oracle = getReferenceSnapPointsAndVisibleGaps(
          elements,
          [dragged],
          appState,
          map,
        );

        SnapCache.destroy();
        SnapCache.cacheSnapData(elements, [dragged], appState, map);

        expect(SnapCache.getReferenceSnapPoints()).toEqual(
          oracle.referenceSnapPoints,
        );
        expect(SnapCache.getVisibleGaps()).toEqual(oracle.visibleGaps);

        for (const off of dragProbeOffsets) {
          const actualSnap = snapDraggedElements(
            elements,
            { ...off },
            app,
            NO_MODIFIERS,
            map,
          );
          const expectedSnap = linearSnapDraggedElementsOracle(
            elements,
            { ...off },
            app,
            NO_MODIFIERS,
            map,
            oracle.referenceSnapPoints,
            oracle.visibleGaps,
          );
          expect(actualSnap).toEqual(expectedSnap);
        }
      }

      // 3. Non-finite (NaN / ±Infinity) fallback parity
      const nfDragged = newElement({
        type: "rectangle",
        x: 20,
        y: 200,
        width: 30,
        height: 40,
        seed: 22_101,
        version: 1,
        versionNonce: 22_101,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      nfDragged.id = "p2c-nf-drag";

      const nfNormal1 = newElement({
        type: "rectangle",
        x: 40,
        y: 200,
        width: 40,
        height: 50,
        seed: 22_102,
        version: 1,
        versionNonce: 22_102,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      nfNormal1.id = "p2c-nf-r1";

      const nfNormal2 = newElement({
        type: "rectangle",
        x: 120,
        y: 200,
        width: 40,
        height: 50,
        seed: 22_103,
        version: 1,
        versionNonce: 22_103,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      nfNormal2.id = "p2c-nf-r2";

      // Mutate post-construction to avoid newElement's >1e6 console.error warning
      const nfNan = newElement({
        type: "rectangle",
        x: 100,
        y: 100,
        width: 40,
        height: 40,
        seed: 22_104,
        version: 1,
        versionNonce: 22_104,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      nfNan.id = "p2c-nf-nan";
      nfNan.x = Number.NaN;

      const nfNegInf = newElement({
        type: "rectangle",
        x: 0,
        y: 200,
        width: 50,
        height: 50,
        seed: 22_105,
        version: 1,
        versionNonce: 22_105,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      nfNegInf.id = "p2c-nf-neginf";
      nfNegInf.x = -1e305;
      nfNegInf.width = 1e305;

      const nfPosInf = newElement({
        type: "rectangle",
        x: 100,
        y: 100,
        width: 50,
        height: 50,
        seed: 22_106,
        version: 1,
        versionNonce: 22_106,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      nfPosInf.id = "p2c-nf-posinf";
      nfPosInf.width = 1e305;

      const nfFreeDrawInf = newFreeDrawElement({
        type: "freedraw",
        x: 200,
        y: 320,
        width: 50,
        height: 40,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(50, Number.POSITIVE_INFINITY),
        ],
        simulatePressure: true,
        seed: 22_107,
        version: 1,
        versionNonce: 22_107,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFreeDrawElement>>;
      nfFreeDrawInf.id = "p2c-nf-fdinf";

      const nfElements: NonDeletedExcalidrawElement[] = [
        nfDragged,
        nfNormal1,
        nfNormal2,
        nfNan,
        nfNegInf,
        nfPosInf,
        nfFreeDrawInf,
      ];
      const nfMap = arrayToMap(nfElements);
      const nfAppState = createAppState({
        width: 1000,
        height: 800,
        scrollX: 100,
        scrollY: 100,
        zoom: { value: 1 as NormalizedZoomValue },
        objectsSnapModeEnabled: true,
        gridModeEnabled: false,
        selectedElementIds: { [nfDragged.id]: true },
        selectedElementsAreBeingDragged: true,
      });
      const nfApp = createMockApp(nfAppState);

      const nfOracle = getReferenceSnapPointsAndVisibleGaps(
        nfElements,
        [nfDragged],
        nfAppState,
        nfMap,
      );

      SnapCache.destroy();
      SnapCache.cacheSnapData(nfElements, [nfDragged], nfAppState, nfMap);

      expect(SnapCache.getReferenceSnapPoints()).toEqual(
        nfOracle.referenceSnapPoints,
      );
      expect(SnapCache.getVisibleGaps()).toEqual(nfOracle.visibleGaps);

      const nfActualSnap = snapDraggedElements(
        nfElements,
        { x: 18, y: 2 },
        nfApp,
        NO_MODIFIERS,
        nfMap,
      );
      const nfExpectedSnap = linearSnapDraggedElementsOracle(
        nfElements,
        { x: 18, y: 2 },
        nfApp,
        NO_MODIFIERS,
        nfMap,
        nfOracle.referenceSnapPoints,
        nfOracle.visibleGaps,
      );
      expect(Number.isFinite(nfActualSnap.snapOffset.x)).toBe(true);
      expect(Number.isFinite(nfActualSnap.snapOffset.y)).toBe(true);
      expect(nfActualSnap).toEqual(nfExpectedSnap);
      SnapCache.destroy();
    });

    it("(d) honors custom subset elements array instead of silently reading app.scene.getSelectedElements() when app.scene is populated", () => {
      const refRect = newElement({
        type: "rectangle",
        x: 100,
        y: 100,
        width: 60,
        height: 40,
        seed: 23_001,
        version: 1,
        versionNonce: 23_001,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      refRect.id = "p2d-ref";

      const selectedA = newElement({
        type: "rectangle",
        x: 103,
        y: 260,
        width: 60,
        height: 40,
        seed: 23_002,
        version: 1,
        versionNonce: 23_002,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      selectedA.id = "p2d-sel-a";

      const selectedB = newElement({
        type: "rectangle",
        x: 300,
        y: 260,
        width: 60,
        height: 40,
        seed: 23_003,
        version: 1,
        versionNonce: 23_003,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      selectedB.id = "p2d-sel-b";

      const scene = new Scene([refRect, selectedA, selectedB], {
        skipValidation: true,
      });
      const sceneElements = scene.getNonDeletedElements();
      const elementsMap = scene.getNonDeletedElementsMap();
      const liveRef = elementsMap.get(refRect.id)!;
      const liveA = elementsMap.get(selectedA.id)!;
      const liveB = elementsMap.get(selectedB.id)!;

      const appState = createAppState({
        width: 800,
        height: 600,
        scrollX: 0,
        scrollY: 0,
        zoom: { value: 1 as NormalizedZoomValue },
        objectsSnapModeEnabled: true,
        gridModeEnabled: false,
        selectedElementIds: {
          [liveA.id]: true,
          [liveB.id]: true,
        },
        selectedElementsAreBeingDragged: true,
      });
      const app = createMockApp(appState, scene);

      // Prime scene.getSelectedElements cache so it holds [liveA, liveB]
      const sceneSelected = scene.getSelectedElements({
        selectedElementIds: appState.selectedElementIds,
      });
      expect(sceneSelected.map((el) => el.id)).toEqual([liveA.id, liveB.id]);

      const oracleData = getReferenceSnapPointsAndVisibleGaps(
        sceneElements,
        [liveA, liveB],
        appState,
        elementsMap,
      );
      SnapCache.destroy();
      SnapCache.cacheSnapData(
        sceneElements,
        [liveA, liveB],
        appState,
        elementsMap,
      );

      // 1. Passing sceneElements (identical reference to app.scene.getNonDeletedElements())
      // snaps [liveA, liveB] (minX = 103 -> refRect.minX = 100 => offset -3)
      const fullRes = snapDraggedElements(
        sceneElements,
        { x: 0, y: 0 },
        app,
        NO_MODIFIERS,
        elementsMap,
      );
      const fullOracle = linearSnapDraggedElementsOracle(
        sceneElements,
        { x: 0, y: 0 },
        app,
        NO_MODIFIERS,
        elementsMap,
        oracleData.referenceSnapPoints,
        oracleData.visibleGaps,
      );
      expect(fullRes.snapOffset).toEqual({ x: -3, y: 0 });
      expect(fullRes.snapLines.length).toBeGreaterThan(0);
      expect(fullRes).toEqual(fullOracle);

      // 2. Passing custom subset [liveRef, liveB] (omitting liveA): liveB at x=300
      // is far from liveRef at x=100..160 -> MUST NOT snap!
      const subsetWithoutA: readonly NonDeletedExcalidrawElement[] = [
        liveRef,
        liveB,
      ];
      const subsetRes = snapDraggedElements(
        subsetWithoutA,
        { x: 0, y: 0 },
        app,
        NO_MODIFIERS,
        elementsMap,
      );
      const subsetOracle = linearSnapDraggedElementsOracle(
        subsetWithoutA,
        { x: 0, y: 0 },
        app,
        NO_MODIFIERS,
        elementsMap,
        oracleData.referenceSnapPoints,
        oracleData.visibleGaps,
      );
      expect(subsetRes).toEqual({ snapOffset: { x: 0, y: 0 }, snapLines: [] });
      expect(subsetRes).toEqual(subsetOracle);

      // 3. Passing custom subset [liveRef] with ZERO selected elements -> MUST return empty!
      const emptySelRes = snapDraggedElements(
        [liveRef],
        { x: 0, y: 0 },
        app,
        NO_MODIFIERS,
        elementsMap,
      );
      expect(emptySelRes).toEqual({
        snapOffset: { x: 0, y: 0 },
        snapLines: [],
      });

      // 4. Passing custom array with shifted selectedB (x = 104) -> MUST snap by -4,
      // NOT by -3 from app.scene's cached liveA!
      const shiftedB: NonDeletedExcalidrawElement = {
        ...liveB,
        x: 104,
      };
      const customElements: readonly NonDeletedExcalidrawElement[] = [
        liveRef,
        shiftedB,
      ];
      const customMap = arrayToMap(customElements);
      const shiftedRes = snapDraggedElements(
        customElements,
        { x: 0, y: 0 },
        app,
        NO_MODIFIERS,
        customMap,
      );
      const shiftedOracle = linearSnapDraggedElementsOracle(
        customElements,
        { x: 0, y: 0 },
        app,
        NO_MODIFIERS,
        customMap,
        oracleData.referenceSnapPoints,
        oracleData.visibleGaps,
      );
      expect(shiftedRes.snapOffset).toEqual({ x: -4, y: 0 });
      expect(shiftedRes).toEqual(shiftedOracle);

      SnapCache.destroy();
    });

    it("(e) preserves bit-exact parity for duplicate ungrouped IDs ([elA, elB], [elA, elA], [bt, bt]) across pure-ungrouped, mixed-grouped, and !allBoundsFinite scenes and bidirectional ungrouped.id === groupId collisions", () => {
      const makeShape = (
        type: "rectangle" | "diamond",
        id: string,
        x: number,
        y: number,
        width: number,
        height: number,
        seed: number,
        groupIds: readonly string[] = [],
      ): Mutable<NonDeletedExcalidrawElement> => {
        const el = newElement({
          type,
          x,
          y,
          width,
          height,
          groupIds,
          seed,
          version: 1,
          versionNonce: seed,
          created: 1,
        }) as Mutable<NonDeletedExcalidrawElement>;
        el.id = id;
        return el;
      };

      const assertSceneParity = (
        elements: readonly NonDeletedExcalidrawElement[],
        dragged: NonDeletedExcalidrawElement,
        probeOffsets: readonly { x: number; y: number }[],
      ) => {
        const map = arrayToMap(elements);
        const appState = createAppState({
          width: 1200,
          height: 900,
          scrollX: 100,
          scrollY: 100,
          zoom: { value: 1 as NormalizedZoomValue },
          objectsSnapModeEnabled: true,
          gridModeEnabled: false,
          selectedElementIds: { [dragged.id]: true },
          selectedElementsAreBeingDragged: true,
        });
        const app = createMockApp(appState);

        const oracle = getReferenceSnapPointsAndVisibleGaps(
          elements,
          [dragged],
          appState,
          map,
        );

        SnapCache.destroy();
        SnapCache.cacheSnapData(elements, [dragged], appState, map);

        const actualPoints = SnapCache.getReferenceSnapPoints();
        const actualGaps = SnapCache.getVisibleGaps();
        expect(actualPoints).toEqual(oracle.referenceSnapPoints);
        expect(actualGaps).toEqual(oracle.visibleGaps);

        for (const off of probeOffsets) {
          const actualSnap = snapDraggedElements(
            elements,
            { ...off },
            app,
            NO_MODIFIERS,
            map,
          );
          const expectedSnap = linearSnapDraggedElementsOracle(
            elements,
            { ...off },
            app,
            NO_MODIFIERS,
            map,
            oracle.referenceSnapPoints,
            oracle.visibleGaps,
          );
          expect(actualSnap).toEqual(expectedSnap);
        }

        SnapCache.destroy();
        return { actualPoints: actualPoints!, actualGaps: actualGaps! };
      };

      // 1a. Minimal distinct objects [elA, elB] sharing id: "dup-id" ->
      // MUST merge into 1 common-bounds group (5 snap points, 0 gaps between them).
      const minDragged = makeShape(
        "rectangle",
        "dup-min-drag",
        20,
        80,
        40,
        30,
        24_001,
      );
      const dupA = makeShape("diamond", "dup-id", 100, 80, 60, 40, 24_002);
      const dupB = makeShape("rectangle", "dup-id", 260, 90, 50, 44, 24_003);
      const minPairRes = assertSceneParity(
        [minDragged, dupA, dupB],
        minDragged,
        [
          { x: 78, y: 2 },
          { x: 185, y: 12 },
          { x: 292, y: 4 },
        ],
      );
      expect(minPairRes.actualPoints).toHaveLength(5);
      expect(minPairRes.actualGaps.horizontalGaps).toHaveLength(0);
      expect(minPairRes.actualGaps.verticalGaps).toHaveLength(0);

      // 1b. Repeated reference [elRep, elRep] (diamond -> 2-element group uses bbox
      // corners rather than diamond edge midpoints) + duplicate standalone bound text
      // [bt, bt] (length 2 in getReferenceGroups, MUST NOT be dropped!).
      const buildDuplicateSuite = (
        mode: "pure-ungrouped" | "mixed-grouped" | "non-finite",
      ) => {
        const dragged = makeShape(
          "rectangle",
          `dup-${mode}-drag`,
          20,
          40,
          44,
          32,
          24_100,
        );
        const elA = makeShape("diamond", "dup-id", 100, 80, 60, 40, 24_101);
        const elB = makeShape("rectangle", "dup-id", 260, 90, 50, 44, 24_102);
        const elRep = makeShape("diamond", "dup-rep", 400, 80, 60, 40, 24_103);

        const bt = newTextElement({
          x: 120,
          y: 220,
          text: "DupBT",
          originalText: "DupBT",
          containerId: "dup-bt-missing-host",
          seed: 24_104,
          version: 1,
          versionNonce: 24_104,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
        bt.id = "dup-bt";
        bt.x = 120;
        bt.y = 220;
        bt.width = 56;
        bt.height = 24;

        const anchor = makeShape(
          "rectangle",
          `dup-${mode}-anchor`,
          520,
          80,
          60,
          40,
          24_105,
        );

        const elements: NonDeletedExcalidrawElement[] = [
          dragged,
          elA,
          elB,
          elRep,
          elRep,
          bt,
          bt,
          anchor,
        ];

        if (mode === "mixed-grouped") {
          const g1 = makeShape(
            "rectangle",
            "dup-mix-g1",
            260,
            220,
            50,
            34,
            24_110,
            ["dup-mix-grp"],
          );
          const g2 = makeShape(
            "diamond",
            "dup-mix-g2",
            340,
            230,
            48,
            36,
            24_111,
            ["dup-mix-grp"],
          );
          elements.push(g1, g2);
        } else if (mode === "non-finite") {
          // Post-construction NaN coord element + post-construction 1e305 width
          // (rounds to +Infinity -> triggers !allBoundsFinite fallback cleanly).
          const elNan = makeShape(
            "rectangle",
            "dup-nf-nan",
            100,
            300,
            40,
            30,
            24_120,
          );
          elNan.x = Number.NaN;

          const elInf = makeShape(
            "rectangle",
            "dup-nf-inf",
            100,
            360,
            50,
            40,
            24_121,
          );
          elInf.width = 1e305;

          elements.push(elNan, elInf);
        }

        return { elements, dragged };
      };

      const dupProbeOffsets: readonly { x: number; y: number }[] = [
        { x: 82, y: 42 },
        { x: 382, y: 41 },
        { x: 102, y: 182 }, // snaps directly onto retained duplicate [bt, bt] at (120, 220)
        { x: 455, y: 40 },
        { x: 242, y: 184 },
      ];

      for (const mode of [
        "pure-ungrouped",
        "mixed-grouped",
        "non-finite",
      ] as const) {
        const { elements, dragged } = buildDuplicateSuite(mode);
        const { actualPoints } = assertSceneParity(
          elements,
          dragged,
          dupProbeOffsets,
        );
        // Confirm duplicate standalone bound text [bt, bt] (x=120, y=220) was NOT dropped
        expect(actualPoints.some((pt) => pt[0] === 120 && pt[1] === 220)).toBe(
          true,
        );
      }

      // 2. Bidirectional ungrouped.id === groupId collisions in BOTH encounter orders
      // (tested with both 2-member and 1-member groups).
      const collisionProbeOffsets: readonly { x: number; y: number }[] = [
        { x: 62, y: 2 },
        { x: 352, y: 4 },
        { x: 420, y: 2 }, // center_horizontal inside merged-group -> extraRef gap
        { x: 562, y: 3 },
      ];

      for (const memberCount of [2, 1] as const) {
        for (const order of ["ungrouped-first", "grouped-first"] as const) {
          const dragged = makeShape(
            "rectangle",
            `col-${memberCount}-${order}-drag`,
            40,
            120,
            44,
            34,
            24_200,
          );
          const ungroupedCollider = makeShape(
            "diamond",
            "gid-collide",
            100,
            120,
            60,
            40,
            24_201,
          );
          const grouped1 = makeShape(
            "rectangle",
            `col-${memberCount}-${order}-g1`,
            260,
            120,
            50,
            40,
            24_202,
            ["gid-collide"],
          );
          const grouped2 = makeShape(
            "rectangle",
            `col-${memberCount}-${order}-g2`,
            340,
            130,
            50,
            40,
            24_203,
            ["gid-collide"],
          );
          const extraRef = makeShape(
            "rectangle",
            `col-${memberCount}-${order}-ref`,
            500,
            120,
            60,
            40,
            24_204,
          );

          const groupedMembers =
            memberCount === 2 ? [grouped1, grouped2] : [grouped1];
          const elements: NonDeletedExcalidrawElement[] =
            order === "ungrouped-first"
              ? [dragged, ungroupedCollider, ...groupedMembers, extraRef]
              : memberCount === 2
              ? [dragged, grouped1, extraRef, grouped2, ungroupedCollider]
              : [dragged, grouped1, extraRef, ungroupedCollider];

          const { actualPoints, actualGaps } = assertSceneParity(
            elements,
            dragged,
            collisionProbeOffsets,
          );
          // Merged "gid-collide" group (5 pts) + extraRef (5 pts) = 10 pts, 1 horizontal gap
          expect(actualPoints).toHaveLength(10);
          expect(actualGaps.horizontalGaps).toHaveLength(1);
        }
      }
    });
  });

  describe("21. Perf Shot 2 — Interactive Scene O(S) Selection, Multi-Group Borders & Incremental ScrollBars Parity", () => {
    const DESKTOP_INTERFACE: EditorInterface = {
      formFactor: "desktop",
      desktopUIMode: "full",
      userAgent: {
        isMobileDevice: false,
        platform: "other",
      },
      isTouchScreen: false,
      canFitSidebar: true,
      isLandscape: true,
    };

    type CapturedBorderCall = {
      x: number;
      y: number;
      width: number;
      height: number;
      cx: number;
      cy: number;
      angle: number;
      fill: boolean;
      radius: number;
      strokeStyle: string;
      lineWidth: number;
      lineDash: number[];
      lineDashOffset: number;
    };

    const normalizeCanvasColor = (
      ctx: CanvasRenderingContext2D,
      color: string,
    ): string => {
      ctx.save();
      ctx.strokeStyle = color;
      const serialized = String(ctx.strokeStyle);
      ctx.restore();
      return serialized;
    };

    const makeRect = (
      id: string,
      x: number,
      y: number,
      width: number,
      height: number,
      seed: number,
      extra: Partial<{
        angle: Radians;
        locked: boolean;
        groupIds: readonly GroupId[];
        boundElements: ExcalidrawElement["boundElements"];
      }> = {},
    ): Mutable<NonDeleted<ExcalidrawRectangleElement>> => {
      const rect = newElement({
        type: "rectangle",
        x,
        y,
        width,
        height,
        angle: extra.angle ?? (0 as Radians),
        locked: extra.locked ?? false,
        groupIds: extra.groupIds ?? [],
        boundElements: extra.boundElements ?? null,
        seed,
        version: 1,
        versionNonce: seed,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rect.id = id;
      return rect;
    };

    const captureInteractiveBorders = ({
      scene,
      elementsMap,
      selectedElements,
      appState,
      remoteSelectedElementIds = new Map(),
      selectionColor = "#6965db",
      visibleElements,
    }: {
      scene: Scene;
      elementsMap: RenderableElementsMap;
      selectedElements: readonly NonDeletedExcalidrawElement[];
      appState: AppState;
      remoteSelectedElementIds?: Map<ExcalidrawElement["id"], SocketId[]>;
      selectionColor?: string;
      visibleElements?: readonly NonDeletedExcalidrawElement[];
    }) => {
      const canvas = document.createElement("canvas");
      canvas.width = appState.width;
      canvas.height = appState.height;
      const ctx = canvas.getContext("2d")!;

      const renderConfig: InteractiveCanvasRenderConfig = {
        remoteSelectedElementIds,
        remotePointerViewportCoords: new Map(),
        remotePointerUserStates: new Map(),
        remotePointerUsernames: new Map(),
        remotePointerButton: new Map(),
        selectionColor,
        lastViewportPosition: { x: 0, y: 0 },
        renderScrollbars: false,
      };

      const allCalls: CapturedBorderCall[] = [];
      const roundRectHandleCalls: CapturedBorderCall[] = [];
      let insideStrokeRect = false;
      const origStrokeRect = RendererHelpers.strokeRectWithRotation_simple;
      const strokeSpy = vi
        .spyOn(RendererHelpers, "strokeRectWithRotation_simple")
        .mockImplementation(
          (
            context,
            x,
            y,
            width,
            height,
            cx,
            cy,
            angle,
            fill = false,
            radius = 0,
          ) => {
            allCalls.push({
              x,
              y,
              width,
              height,
              cx,
              cy,
              angle,
              fill,
              radius,
              strokeStyle: String(context.strokeStyle),
              lineWidth: context.lineWidth,
              lineDash: [...context.getLineDash()],
              lineDashOffset: context.lineDashOffset,
            });
            insideStrokeRect = true;
            try {
              origStrokeRect(
                context,
                x,
                y,
                width,
                height,
                cx,
                cy,
                angle,
                fill,
                radius,
              );
            } finally {
              insideStrokeRect = false;
            }
          },
        );

      const hasOwnRoundRect = Object.prototype.hasOwnProperty.call(
        ctx,
        "roundRect",
      );
      const origRoundRect =
        typeof ctx.roundRect === "function" ? ctx.roundRect : null;
      if (origRoundRect) {
        ctx.roundRect = (
          ...args: Parameters<
            NonNullable<CanvasRenderingContext2D["roundRect"]>
          >
        ) => {
          const [x, y, width, height, radii] = args;
          if (!insideStrokeRect) {
            const radius = typeof radii === "number" ? radii : 0;
            roundRectHandleCalls.push({
              x,
              y,
              width,
              height,
              cx: x + width / 2,
              cy: y + height / 2,
              angle: 0,
              fill: true,
              radius,
              strokeStyle: String(ctx.strokeStyle),
              lineWidth: ctx.lineWidth,
              lineDash: [...ctx.getLineDash()],
              lineDashOffset: ctx.lineDashOffset,
            });
          }
          origRoundRect.apply(ctx, args);
        };
      }

      try {
        InteractiveScene.renderInteractiveScene({
          app: createMockApp(appState, scene),
          canvas,
          elementsMap,
          visibleElements: visibleElements ?? scene.getNonDeletedElements(),
          selectedElements,
          allElementsMap: scene.getNonDeletedElementsMap(),
          scale: 1,
          appState,
          renderConfig,
          editorInterface: DESKTOP_INTERFACE,
          callback: () => {},
          deltaTime: 16,
        });
      } finally {
        strokeSpy.mockRestore();
        if (origRoundRect) {
          if (hasOwnRoundRect) {
            ctx.roundRect = origRoundRect;
          } else {
            Reflect.deleteProperty(ctx, "roundRect");
          }
        }
      }

      return {
        borderCalls: allCalls.filter((call) => !call.fill),
        handleCalls: [
          ...allCalls.filter((call) => call.fill),
          ...roundRectHandleCalls,
        ],
        normalize: (color: string) => normalizeCanvasColor(ctx, color),
      };
    };

    const referenceGetScrollBars = (
      elements: RenderableElementsMap,
      viewportWidth: number,
      viewportHeight: number,
      appState: InteractiveCanvasAppState,
      safeAreaOverride?: {
        top: number;
        bottom: number;
        left: number;
        right: number;
      },
    ): ScrollBars => {
      if (!elements.size) {
        return {
          horizontal: null,
          vertical: null,
        };
      }
      const [elementsMinX, elementsMinY, elementsMaxX, elementsMaxY] =
        getCommonBounds(elements);
      const viewportWidthWithZoom = viewportWidth / appState.zoom.value;
      const viewportHeightWithZoom = viewportHeight / appState.zoom.value;
      const safeArea = safeAreaOverride ?? {
        top: parseInt(getGlobalCSSVariable("sat")) || 0,
        bottom: parseInt(getGlobalCSSVariable("sab")) || 0,
        left: parseInt(getGlobalCSSVariable("sal")) || 0,
        right: parseInt(getGlobalCSSVariable("sar")) || 0,
      };
      const isRTL = getLanguage().rtl;
      const viewportMinX = -appState.scrollX + safeArea.left;
      const viewportMinY = -appState.scrollY + safeArea.top;
      const viewportMaxX =
        viewportMinX + viewportWidthWithZoom - safeArea.right;
      const viewportMaxY =
        viewportMinY + viewportHeightWithZoom - safeArea.bottom;
      const sceneMinX = Math.min(elementsMinX, viewportMinX);
      const sceneMinY = Math.min(elementsMinY, viewportMinY);
      const sceneMaxX = Math.max(elementsMaxX, viewportMaxX);
      const sceneMaxY = Math.max(elementsMaxY, viewportMaxY);
      const sceneWidth = elementsMaxX - elementsMinX;
      const sceneHeight = elementsMaxY - elementsMinY;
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
                  ((viewportMinX - sceneMinX) / extendedSceneWidth) *
                    viewportWidth,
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

    it("(a) renderInteractiveScene preserves solo/multi selection, absent editingTextElement/newElement, bound elbow arrow exclusion, locked dashed border, cropping/image padding 0, and activeEmbeddable", () => {
      const zoomValue = 2 as NormalizedZoomValue;
      const pad = (DEFAULT_TRANSFORM_HANDLE_SPACING * 2) / zoomValue;
      const dashW = 8 / zoomValue;
      const dashS = 4 / zoomValue;
      const selectionColor = "#6965db";
      const lockedColor = "#ced4da";

      const rectA = makeRect("s21a-rect-a", 100, 120, 80, 60, 21_001, {
        angle: 0.25 as Radians,
      });
      const rectB = makeRect("s21a-rect-b", 240, 150, 70, 50, 21_002);

      const textEl = newTextElement({
        x: 40,
        y: 40,
        text: "Editing",
        originalText: "Editing",
        autoResize: true,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 16,
        seed: 21_003,
        version: 1,
        versionNonce: 21_003,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      textEl.id = "s21a-text-edit";
      textEl.width = 64;
      textEl.height = 20;

      const draftRect = makeRect("s21a-draft", 300, 80, 90, 50, 21_004);

      const startBinding: FixedPointBinding = {
        elementId: rectA.id,
        fixedPoint: [0.5, 0.5],
        mode: "orbit",
      };
      const boundElbow = newArrowElement({
        type: "arrow",
        x: 180,
        y: 150,
        width: 40,
        height: 60,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(40, 0),
          pointFrom<LocalPoint>(40, 60),
        ],
        elbowed: true,
        endArrowhead: "arrow",
        seed: 21_005,
        version: 1,
        versionNonce: 21_005,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawElbowArrowElement>>;
      boundElbow.id = "s21a-bound-elbow";
      boundElbow.startBinding = startBinding;

      const unboundElbow = newArrowElement({
        type: "arrow",
        x: 260,
        y: 260,
        width: 50,
        height: 50,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(50, 0),
          pointFrom<LocalPoint>(50, 50),
        ],
        elbowed: true,
        endArrowhead: "arrow",
        seed: 21_006,
        version: 1,
        versionNonce: 21_006,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawElbowArrowElement>>;
      unboundElbow.id = "s21a-unbound-elbow";

      const threePointLine = newLinearElement({
        type: "line",
        x: 340,
        y: 120,
        width: 90,
        height: 30,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(40, 30),
          pointFrom<LocalPoint>(90, 0),
        ],
        seed: 21_007,
        version: 1,
        versionNonce: 21_007,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
      threePointLine.id = "s21a-three-pt-line";

      const lockedRect = makeRect("s21a-locked", 60, 220, 90, 55, 21_008, {
        locked: true,
      });

      const imgEl = newImageElement({
        type: "image",
        x: 50,
        y: 60,
        width: 120,
        height: 80,
        seed: 21_009,
        version: 1,
        versionNonce: 21_009,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawImageElement>>;
      imgEl.id = "s21a-img";

      const embedEl = newEmbeddableElement({
        type: "embeddable",
        x: 40,
        y: 50,
        width: 200,
        height: 150,
        seed: 21_010,
        version: 1,
        versionNonce: 21_010,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawEmbeddableElement>>;
      embedEl.id = "s21a-embed";

      const allOrdered = syncInvalidIndices([
        rectA,
        rectB,
        textEl,
        draftRect,
        boundElbow,
        unboundElbow,
        threePointLine,
        lockedRect,
        imgEl,
        embedEl,
      ]);
      const scene = new Scene(allOrdered, { skipValidation: true });
      const allMap = scene.getNonDeletedElementsMap();
      const fullElementsMap = toBrandedType<RenderableElementsMap>(allMap);

      const liveRectA = allMap.get(rectA.id)!;
      const liveRectB = allMap.get(rectB.id)!;
      const liveText = allMap.get(
        textEl.id,
      )! as NonDeleted<ExcalidrawTextElement>;
      const liveDraft = allMap.get(
        draftRect.id,
      )! as NonDeleted<ExcalidrawRectangleElement>;
      const liveBoundElbow = allMap.get(boundElbow.id)!;
      const liveUnboundElbow = allMap.get(unboundElbow.id)!;
      const liveThreePtLine = allMap.get(threePointLine.id)!;
      const liveLocked = allMap.get(lockedRect.id)!;
      const liveImg = allMap.get(imgEl.id)!;
      const liveEmbed = allMap.get(
        embedEl.id,
      )! as NonDeleted<ExcalidrawEmbeddableElement>;

      const socketA = toBrandedType<SocketId>("s21a-sock-a");
      const socketB = toBrandedType<SocketId>("s21a-sock-b");
      const collaborators = new Map<SocketId, Collaborator>([
        [socketA, { id: "s21a-user-a" }],
        [socketB, { id: "s21a-user-b" }],
      ]);

      // 1. Solo 1-el selection
      {
        const appState = createAppState({
          zoom: { value: zoomValue },
          selectedElementIds: { [liveRectA.id]: true },
        });
        const { borderCalls, handleCalls, normalize } =
          captureInteractiveBorders({
            scene,
            elementsMap: fullElementsMap,
            selectedElements: [liveRectA],
            appState,
            selectionColor,
          });
        expect(borderCalls).toHaveLength(1);
        expect(borderCalls[0]).toEqual({
          x: 100 - pad,
          y: 120 - pad,
          width: 80 + pad * 2,
          height: 60 + pad * 2,
          cx: 140,
          cy: 150,
          angle: 0.25,
          fill: false,
          radius: 0,
          strokeStyle: normalize(selectionColor),
          lineWidth: 1 / zoomValue,
          lineDash: [],
          lineDashOffset: 0,
        });
        expect(handleCalls.length).toBeGreaterThan(0);
      }

      // 2. Multi-el selection (passed in reverse order -> drawn in elementsMap z-order + common dashed bbox)
      {
        const appState = createAppState({
          zoom: { value: zoomValue },
          selectedElementIds: { [liveRectA.id]: true, [liveRectB.id]: true },
        });
        const { borderCalls, handleCalls, normalize } =
          captureInteractiveBorders({
            scene,
            elementsMap: fullElementsMap,
            selectedElements: [liveRectB, liveRectA],
            appState,
            selectionColor,
          });
        expect(borderCalls).toHaveLength(3);
        expect(borderCalls[0].cx).toBe(140);
        expect(borderCalls[0].angle).toBe(0.25);
        expect(borderCalls[0].lineDash).toEqual([]);
        expect(borderCalls[1].cx).toBe(275);
        expect(borderCalls[1].angle).toBe(0);
        expect(borderCalls[1].lineDash).toEqual([]);

        const [cx1, cy1, cx2, cy2] = getCommonBounds(
          [liveRectB, liveRectA],
          fullElementsMap,
        );
        expect(borderCalls[2]).toEqual({
          x: cx1 - pad,
          y: cy1 - pad,
          width: cx2 - cx1 + pad * 2,
          height: cy2 - cy1 + pad * 2,
          cx: (cx1 + cx2) / 2,
          cy: (cy1 + cy2) / 2,
          angle: 0,
          fill: false,
          radius: 0,
          strokeStyle: normalize(selectionColor),
          lineWidth: 1 / zoomValue,
          lineDash: [2 / zoomValue, 2 / zoomValue],
          lineDashOffset: 0,
        });
        expect(handleCalls.length).toBeGreaterThan(0);
      }

      // 3. editingTextElement / newElement absent from elementsMap
      {
        const filteredMap = toBrandedType<RenderableElementsMap>(
          new Map(
            Array.from(allMap.entries()).filter(
              ([id]) => id !== liveText.id && id !== liveDraft.id,
            ),
          ),
        );

        // 3a. Solo editingTextElement absent from elementsMap -> 0 borders, 0 handles
        const editSolo = captureInteractiveBorders({
          scene,
          elementsMap: filteredMap,
          selectedElements: [liveText],
          appState: createAppState({
            zoom: { value: zoomValue },
            editingTextElement: liveText,
            selectedElementIds: { [liveText.id]: true },
          }),
          selectionColor,
        });
        expect(editSolo.borderCalls).toHaveLength(0);
        expect(editSolo.handleCalls).toHaveLength(0);

        // 3b. [editingTextElement (absent), rectA (present)] -> only rectA individual border + common bbox
        const editPlusRect = captureInteractiveBorders({
          scene,
          elementsMap: filteredMap,
          selectedElements: [liveText, liveRectA],
          appState: createAppState({
            zoom: { value: zoomValue },
            editingTextElement: liveText,
            selectedElementIds: { [liveText.id]: true, [liveRectA.id]: true },
          }),
          selectionColor,
        });
        expect(editPlusRect.borderCalls).toHaveLength(2);
        expect(editPlusRect.borderCalls[0].cx).toBe(140);
        expect(editPlusRect.borderCalls[1].lineDash).toEqual([
          2 / zoomValue,
          2 / zoomValue,
        ]);

        // 3c. Active appState.newElement suppresses entire selection border block
        const withNewEl = captureInteractiveBorders({
          scene,
          elementsMap: filteredMap,
          selectedElements: [liveRectA],
          appState: createAppState({
            zoom: { value: zoomValue },
            newElement: liveDraft,
            selectedElementIds: { [liveRectA.id]: true },
          }),
          selectionColor,
        });
        expect(withNewEl.borderCalls).toHaveLength(0);
        expect(withNewEl.handleCalls).toHaveLength(0);

        // 3d. Absent draft element in both selectedElements and remoteSelectedElementIds -> 0 borders
        const absentLocalAndRemote = captureInteractiveBorders({
          scene,
          elementsMap: filteredMap,
          selectedElements: [liveDraft],
          remoteSelectedElementIds: new Map([[liveDraft.id, [socketA]]]),
          appState: createAppState({
            zoom: { value: zoomValue },
            selectedElementIds: { [liveDraft.id]: true },
            collaborators,
          }),
          selectionColor,
        });
        expect(absentLocalAndRemote.borderCalls).toHaveLength(0);
      }

      // 4. Bound single elbow arrow excluded
      {
        // 4a. Solo selected bound elbow arrow -> hasBoundingBox is false -> 0 borders
        const soloBoundElbow = captureInteractiveBorders({
          scene,
          elementsMap: fullElementsMap,
          selectedElements: [liveBoundElbow],
          remoteSelectedElementIds: new Map([[liveRectA.id, [socketA]]]),
          appState: createAppState({
            zoom: { value: zoomValue },
            selectedElementIds: { [liveBoundElbow.id]: true },
            collaborators,
          }),
          selectionColor,
        });
        expect(soloBoundElbow.borderCalls).toHaveLength(0);

        // 4b. Solo 3-point non-elbow line (showBoundingBox=true & isSingleLinearElementSelected=true):
        // remote-selected boundElbow MUST be excluded while remote-selected unboundElbow IS included
        const lineSelectedWithRemoteElbows = captureInteractiveBorders({
          scene,
          elementsMap: fullElementsMap,
          selectedElements: [liveThreePtLine],
          remoteSelectedElementIds: new Map([
            [liveBoundElbow.id, [socketA]],
            [liveUnboundElbow.id, [socketA]],
          ]),
          appState: createAppState({
            zoom: { value: zoomValue },
            selectedElementIds: { [liveThreePtLine.id]: true },
            collaborators,
          }),
          selectionColor,
        });
        expect(lineSelectedWithRemoteElbows.borderCalls).toHaveLength(2);
        const [ux1, uy1, ux2, uy2] = getElementAbsoluteCoords(
          liveUnboundElbow,
          fullElementsMap,
          true,
        );
        const [lx1, ly1, lx2, ly2] = getElementAbsoluteCoords(
          liveThreePtLine,
          fullElementsMap,
          true,
        );
        const remoteColorA = lineSelectedWithRemoteElbows.normalize(
          getClientColor(socketA, collaborators.get(socketA)),
        );
        expect(lineSelectedWithRemoteElbows.borderCalls[0].x).toBe(ux1 - pad);
        expect(lineSelectedWithRemoteElbows.borderCalls[0].y).toBe(uy1 - pad);
        expect(lineSelectedWithRemoteElbows.borderCalls[0].width).toBe(
          ux2 - ux1 + pad * 2,
        );
        expect(lineSelectedWithRemoteElbows.borderCalls[0].height).toBe(
          uy2 - uy1 + pad * 2,
        );
        expect(lineSelectedWithRemoteElbows.borderCalls[0].strokeStyle).toBe(
          remoteColorA,
        );
        expect(lineSelectedWithRemoteElbows.borderCalls[1].x).toBe(lx1 - pad);
        expect(lineSelectedWithRemoteElbows.borderCalls[1].y).toBe(ly1 - pad);
        expect(lineSelectedWithRemoteElbows.borderCalls[1].width).toBe(
          lx2 - lx1 + pad * 2,
        );
        expect(lineSelectedWithRemoteElbows.borderCalls[1].height).toBe(
          ly2 - ly1 + pad * 2,
        );
        expect(lineSelectedWithRemoteElbows.borderCalls[1].strokeStyle).toBe(
          lineSelectedWithRemoteElbows.normalize(selectionColor),
        );

        // 4c. Same remoteSelectedElementIds when rectA is selected (isSingleLinearElementSelected=false) -> boundElbow IS included
        const rectSelectedWithRemoteElbows = captureInteractiveBorders({
          scene,
          elementsMap: fullElementsMap,
          selectedElements: [liveRectA],
          remoteSelectedElementIds: new Map([
            [liveBoundElbow.id, [socketA]],
            [liveUnboundElbow.id, [socketA]],
          ]),
          appState: createAppState({
            zoom: { value: zoomValue },
            selectedElementIds: { [liveRectA.id]: true },
            collaborators,
          }),
          selectionColor,
        });
        expect(rectSelectedWithRemoteElbows.borderCalls).toHaveLength(3);

        // 4d. Multi-selection [boundElbow, rectA] -> boundElbow IS included
        const multiWithBoundElbow = captureInteractiveBorders({
          scene,
          elementsMap: fullElementsMap,
          selectedElements: [liveBoundElbow, liveRectA],
          appState: createAppState({
            zoom: { value: zoomValue },
            selectedElementIds: {
              [liveBoundElbow.id]: true,
              [liveRectA.id]: true,
            },
          }),
          selectionColor,
        });
        expect(multiWithBoundElbow.borderCalls).toHaveLength(3);
      }

      // 5. Locked dashed border (solo, locked+remote collapses to 1 locked color, multi with 1 locked omits common bbox/handles)
      {
        const soloLocked = captureInteractiveBorders({
          scene,
          elementsMap: fullElementsMap,
          selectedElements: [liveLocked],
          appState: createAppState({
            zoom: { value: zoomValue },
            selectedElementIds: { [liveLocked.id]: true },
          }),
          selectionColor,
        });
        expect(soloLocked.borderCalls).toHaveLength(1);
        expect(soloLocked.borderCalls[0].strokeStyle).toBe(
          soloLocked.normalize(lockedColor),
        );
        expect(soloLocked.borderCalls[0].lineDash).toEqual([dashW, dashS]);
        expect(soloLocked.borderCalls[0].lineDashOffset).toBe(0);
        expect(soloLocked.handleCalls).toHaveLength(0);

        const lockedWithRemote = captureInteractiveBorders({
          scene,
          elementsMap: fullElementsMap,
          selectedElements: [liveLocked],
          remoteSelectedElementIds: new Map([
            [liveLocked.id, [socketA, socketB]],
          ]),
          appState: createAppState({
            zoom: { value: zoomValue },
            selectedElementIds: { [liveLocked.id]: true },
            collaborators,
          }),
          selectionColor,
        });
        expect(lockedWithRemote.borderCalls).toHaveLength(1);
        expect(lockedWithRemote.borderCalls[0].strokeStyle).toBe(
          lockedWithRemote.normalize(lockedColor),
        );
        expect(lockedWithRemote.borderCalls[0].lineDash).toEqual([
          dashW,
          dashS,
        ]);

        const multiWithLocked = captureInteractiveBorders({
          scene,
          elementsMap: fullElementsMap,
          selectedElements: [liveLocked, liveRectA],
          appState: createAppState({
            zoom: { value: zoomValue },
            selectedElementIds: { [liveLocked.id]: true, [liveRectA.id]: true },
          }),
          selectionColor,
        });
        expect(multiWithLocked.borderCalls).toHaveLength(2);
        expect(multiWithLocked.borderCalls[0].strokeStyle).toBe(
          multiWithLocked.normalize(selectionColor),
        );
        expect(multiWithLocked.borderCalls[0].lineDash).toEqual([]);
        expect(multiWithLocked.borderCalls[1].strokeStyle).toBe(
          multiWithLocked.normalize(lockedColor),
        );
        expect(multiWithLocked.borderCalls[1].lineDash).toEqual([dashW, dashS]);
        expect(multiWithLocked.handleCalls).toHaveLength(0);
      }

      // 6. croppingElementId & image padding === 0
      {
        const imgNormal = captureInteractiveBorders({
          scene,
          elementsMap: fullElementsMap,
          selectedElements: [liveImg],
          appState: createAppState({
            zoom: { value: zoomValue },
            selectedElementIds: { [liveImg.id]: true },
            croppingElementId: null,
          }),
          selectionColor,
        });
        expect(imgNormal.borderCalls).toHaveLength(1);
        expect(imgNormal.borderCalls[0].x).toBe(50);
        expect(imgNormal.borderCalls[0].y).toBe(60);
        expect(imgNormal.borderCalls[0].width).toBe(120);
        expect(imgNormal.borderCalls[0].height).toBe(80);
        expect(imgNormal.handleCalls.length).toBeGreaterThan(0);

        const imgCropping = captureInteractiveBorders({
          scene,
          elementsMap: fullElementsMap,
          selectedElements: [liveImg],
          appState: createAppState({
            zoom: { value: zoomValue },
            selectedElementIds: { [liveImg.id]: true },
            croppingElementId: liveImg.id,
            isCropping: false,
          }),
          selectionColor,
        });
        expect(imgCropping.borderCalls).toHaveLength(1);
        expect(imgCropping.borderCalls[0].x).toBe(50);
        expect(imgCropping.borderCalls[0].y).toBe(60);
        expect(imgCropping.borderCalls[0].width).toBe(120);
        expect(imgCropping.borderCalls[0].height).toBe(80);
        expect(imgCropping.handleCalls).toHaveLength(0);

        const nonImgCropping = captureInteractiveBorders({
          scene,
          elementsMap: fullElementsMap,
          selectedElements: [liveRectA],
          appState: createAppState({
            zoom: { value: zoomValue },
            selectedElementIds: { [liveRectA.id]: true },
            croppingElementId: liveRectA.id,
            isCropping: false,
          }),
          selectionColor,
        });
        expect(nonImgCropping.borderCalls).toHaveLength(1);
        expect(nonImgCropping.borderCalls[0].x).toBe(100);
        expect(nonImgCropping.borderCalls[0].y).toBe(120);
        expect(nonImgCropping.borderCalls[0].width).toBe(80);
        expect(nonImgCropping.borderCalls[0].height).toBe(60);
        expect(nonImgCropping.handleCalls).toHaveLength(0);
      }

      // 7. activeEmbeddable (strict object identity + state === "active" -> lineWidth 4/zoom, else 1/zoom)
      {
        const activeEmbed = captureInteractiveBorders({
          scene,
          elementsMap: fullElementsMap,
          selectedElements: [liveEmbed],
          appState: createAppState({
            zoom: { value: zoomValue },
            selectedElementIds: { [liveEmbed.id]: true },
            activeEmbeddable: { element: liveEmbed, state: "active" },
          }),
          selectionColor,
        });
        expect(activeEmbed.borderCalls).toHaveLength(1);
        expect(activeEmbed.borderCalls[0].lineWidth).toBe(4 / zoomValue);

        const hoverEmbed = captureInteractiveBorders({
          scene,
          elementsMap: fullElementsMap,
          selectedElements: [liveEmbed],
          appState: createAppState({
            zoom: { value: zoomValue },
            selectedElementIds: { [liveEmbed.id]: true },
            activeEmbeddable: { element: liveEmbed, state: "hover" },
          }),
          selectionColor,
        });
        expect(hoverEmbed.borderCalls).toHaveLength(1);
        expect(hoverEmbed.borderCalls[0].lineWidth).toBe(1 / zoomValue);

        const clonedEmbedRef = captureInteractiveBorders({
          scene,
          elementsMap: fullElementsMap,
          selectedElements: [liveEmbed],
          appState: createAppState({
            zoom: { value: zoomValue },
            selectedElementIds: { [liveEmbed.id]: true },
            activeEmbeddable: { element: { ...liveEmbed }, state: "active" },
          }),
          selectionColor,
        });
        expect(clonedEmbedRef.borderCalls).toHaveLength(1);
        expect(clonedEmbedRef.borderCalls[0].lineWidth).toBe(1 / zoomValue);
      }
    });

    it("(a2) renderInteractiveScene preserves remote-only (1 & multi-remote) and overlapping local+remote exact scene z-order", () => {
      const zoomValue = 2 as NormalizedZoomValue;
      const pad = (DEFAULT_TRANSFORM_HANDLE_SPACING * 2) / zoomValue;
      const dashW = 8 / zoomValue;
      const dashS = 4 / zoomValue;
      const selectionColor = "#6965db";

      const el0 = makeRect("s21r-el-0", 40, 50, 80, 60, 21_100);
      const el1 = makeRect("s21r-el-1", 160, 70, 90, 50, 21_101);
      const el2 = makeRect("s21r-el-2", 290, 90, 70, 65, 21_102);
      const el3 = makeRect("s21r-el-3", 410, 110, 85, 55, 21_103);

      const scene = new Scene(syncInvalidIndices([el0, el1, el2, el3]), {
        skipValidation: true,
      });
      const allMap = scene.getNonDeletedElementsMap();
      const elementsMap = toBrandedType<RenderableElementsMap>(allMap);

      const live0 = allMap.get(el0.id)!;
      const live1 = allMap.get(el1.id)!;
      const live2 = allMap.get(el2.id)!;
      const live3 = allMap.get(el3.id)!;

      const socketA = toBrandedType<SocketId>("s21r-sock-alpha");
      const socketB = toBrandedType<SocketId>("s21r-sock-beta");
      const socketC = toBrandedType<SocketId>("s21r-sock-gamma");
      const collaborators = new Map<SocketId, Collaborator>([
        [socketA, { id: "user-alpha" }],
        [socketB, { id: "user-beta" }],
        [socketC, { id: "user-gamma" }],
      ]);

      // 1. Remote-only single client
      {
        const { borderCalls, normalize } = captureInteractiveBorders({
          scene,
          elementsMap,
          selectedElements: [],
          remoteSelectedElementIds: new Map([[live0.id, [socketA]]]),
          appState: createAppState({
            zoom: { value: zoomValue },
            collaborators,
          }),
          selectionColor,
        });
        expect(borderCalls).toHaveLength(1);
        expect(borderCalls[0]).toEqual({
          x: 40 - pad,
          y: 50 - pad,
          width: 80 + pad * 2,
          height: 60 + pad * 2,
          cx: 80,
          cy: 80,
          angle: 0,
          fill: false,
          radius: 0,
          strokeStyle: normalize(
            getClientColor(socketA, collaborators.get(socketA)),
          ),
          lineWidth: 1 / zoomValue,
          lineDash: [dashW, dashS],
          lineDashOffset: 0,
        });
      }

      // 2. Remote-only multi-client (3 clients on el1 -> 3 interleaved dashed strokes)
      {
        const { borderCalls, normalize } = captureInteractiveBorders({
          scene,
          elementsMap,
          selectedElements: [],
          remoteSelectedElementIds: new Map([
            [live1.id, [socketA, socketB, socketC]],
          ]),
          appState: createAppState({
            zoom: { value: zoomValue },
            collaborators,
          }),
          selectionColor,
        });
        const expectedSpace = dashS + (dashW + dashS) * 2;
        const expectedColors = [socketA, socketB, socketC].map((sid) =>
          normalize(getClientColor(sid, collaborators.get(sid))),
        );
        expect(borderCalls).toHaveLength(3);
        borderCalls.forEach((call, idx) => {
          expect(call.x).toBe(160 - pad);
          expect(call.y).toBe(70 - pad);
          expect(call.strokeStyle).toBe(expectedColors[idx]);
          expect(call.lineDash).toEqual([dashW, expectedSpace]);
          expect(call.lineDashOffset).toBe((dashW + dashS) * idx);
        });
      }

      // 3. Overlapping local + remote with scrambled input orders -> MUST follow exact elementsMap z-order [el0, el1(3 strokes), el2, el3, common bbox]
      {
        const { borderCalls, normalize } = captureInteractiveBorders({
          scene,
          elementsMap,
          selectedElements: [live2, live1],
          remoteSelectedElementIds: new Map([
            [live3.id, [socketB]],
            [live0.id, [socketA]],
            [live1.id, [socketA, socketB]],
          ]),
          appState: createAppState({
            zoom: { value: zoomValue },
            selectedElementIds: { [live1.id]: true, [live2.id]: true },
            collaborators,
          }),
          selectionColor,
        });
        const colorLocal = normalize(selectionColor);
        const colorA = normalize(
          getClientColor(socketA, collaborators.get(socketA)),
        );
        const colorB = normalize(
          getClientColor(socketB, collaborators.get(socketB)),
        );
        const space3 = dashS + (dashW + dashS) * 2;

        expect(borderCalls).toHaveLength(7);
        // [0]: el0 (remote A)
        expect(borderCalls[0].x).toBe(40 - pad);
        expect(borderCalls[0].strokeStyle).toBe(colorA);
        expect(borderCalls[0].lineDash).toEqual([dashW, dashS]);
        expect(borderCalls[0].lineDashOffset).toBe(0);
        // [1..3]: el1 (local + remote A + remote B -> 3 dashed strokes)
        expect(borderCalls[1].x).toBe(160 - pad);
        expect(borderCalls[1].strokeStyle).toBe(colorLocal);
        expect(borderCalls[1].lineDash).toEqual([dashW, space3]);
        expect(borderCalls[1].lineDashOffset).toBe(0);
        expect(borderCalls[2].x).toBe(160 - pad);
        expect(borderCalls[2].strokeStyle).toBe(colorA);
        expect(borderCalls[2].lineDash).toEqual([dashW, space3]);
        expect(borderCalls[2].lineDashOffset).toBe(dashW + dashS);
        expect(borderCalls[3].x).toBe(160 - pad);
        expect(borderCalls[3].strokeStyle).toBe(colorB);
        expect(borderCalls[3].lineDash).toEqual([dashW, space3]);
        expect(borderCalls[3].lineDashOffset).toBe((dashW + dashS) * 2);
        // [4]: el2 (local only -> solid)
        expect(borderCalls[4].x).toBe(290 - pad);
        expect(borderCalls[4].strokeStyle).toBe(colorLocal);
        expect(borderCalls[4].lineDash).toEqual([]);
        expect(borderCalls[4].lineDashOffset).toBe(0);
        // [5]: el3 (remote B)
        expect(borderCalls[5].x).toBe(410 - pad);
        expect(borderCalls[5].strokeStyle).toBe(colorB);
        expect(borderCalls[5].lineDash).toEqual([dashW, dashS]);
        expect(borderCalls[5].lineDashOffset).toBe(0);
        // [6]: multi-select common dashed bbox around [el2, el1]
        const [bx1, by1, bx2, by2] = getCommonBounds(
          [live2, live1],
          elementsMap,
        );
        expect(borderCalls[6].x).toBe(bx1 - pad);
        expect(borderCalls[6].y).toBe(by1 - pad);
        expect(borderCalls[6].width).toBe(bx2 - bx1 + pad * 2);
        expect(borderCalls[6].height).toBe(by2 - by1 + pad * 2);
        expect(borderCalls[6].strokeStyle).toBe(colorLocal);
        expect(borderCalls[6].lineDash).toEqual([2 / zoomValue, 2 / zoomValue]);
      }
    });

    it("(b) multi-group selection (selectedGroupIds + editingGroupId) and groups.ts helpers parity including locked member & bound text", () => {
      // 1. groups.ts helper edge cases
      expect(getSelectedGroupIds({ selectedGroupIds: {} })).toEqual([]);
      expect(
        getSelectedGroupIds({
          selectedGroupIds: { g1: false, g2: false },
        }),
      ).toEqual([]);
      expect(
        getSelectedGroupIds({
          selectedGroupIds: {
            g1: true,
            g2: false,
            g3: true,
            g4: false,
            g5: true,
          },
        }),
      ).toEqual(["g1", "g3", "g5"]);

      const ungroupedEl = makeRect("s21b-ungrouped", 0, 0, 40, 40, 21_200);
      const nestedEl = makeRect("s21b-nested", 0, 0, 40, 40, 21_201, {
        groupIds: ["inner", "mid", "outer"] as GroupId[],
      });

      expect(
        getSelectedGroupForElement(
          { selectedGroupIds: { inner: true }, editingGroupId: null },
          ungroupedEl,
        ),
      ).toBeUndefined();
      expect(
        isSelectedViaGroup(
          { selectedGroupIds: { inner: true }, editingGroupId: null },
          ungroupedEl,
        ),
      ).toBe(false);

      // Returns FIRST matching groupId in element.groupIds order (even if outer appears first in selectedGroupIds)
      expect(
        getSelectedGroupForElement(
          {
            selectedGroupIds: { outer: true, inner: true },
            editingGroupId: null,
          },
          nestedEl,
        ),
      ).toBe("inner");
      expect(
        isSelectedViaGroup(
          {
            selectedGroupIds: { outer: true, inner: true },
            editingGroupId: null,
          },
          nestedEl,
        ),
      ).toBe(true);

      // Skips false entries in selectedGroupIds
      expect(
        getSelectedGroupForElement(
          {
            selectedGroupIds: { inner: false, mid: true, outer: true },
            editingGroupId: null,
          },
          nestedEl,
        ),
      ).toBe("mid");

      // Skips editingGroupId and falls through to next selected ancestor group
      expect(
        getSelectedGroupForElement(
          {
            selectedGroupIds: { inner: true, outer: true },
            editingGroupId: "inner",
          },
          nestedEl,
        ),
      ).toBe("outer");

      // Returns undefined when only editingGroupId is selected
      expect(
        getSelectedGroupForElement(
          {
            selectedGroupIds: { inner: true },
            editingGroupId: "inner",
          },
          nestedEl,
        ),
      ).toBeUndefined();
      expect(
        isSelectedViaGroup(
          {
            selectedGroupIds: { inner: true },
            editingGroupId: "inner",
          },
          nestedEl,
        ),
      ).toBe(false);

      // Prototype-key guard: groupIds containing "toString" against plain {} and Object.create(null)
      const protoKeyEl = makeRect("s21b-proto-key", 60, 70, 80, 50, 21_202, {
        groupIds: ["toString" as GroupId],
      });
      const nullProtoSelectedGroups = Object.create(null) as Record<
        GroupId,
        boolean
      >;
      for (const emptySelectedGroupIds of [
        {} as Record<GroupId, boolean>,
        nullProtoSelectedGroups,
      ]) {
        expect(
          getSelectedGroupIds({ selectedGroupIds: emptySelectedGroupIds }),
        ).toEqual([]);
        expect(
          getSelectedGroupForElement(
            {
              selectedGroupIds: emptySelectedGroupIds,
              editingGroupId: null,
            },
            protoKeyEl,
          ),
        ).toBeUndefined();
        expect(
          isSelectedViaGroup(
            {
              selectedGroupIds: emptySelectedGroupIds,
              editingGroupId: null,
            },
            protoKeyEl,
          ),
        ).toBe(false);
      }

      // 2. renderInteractiveScene multi-group border rendering
      const zoomValue = 1 as NormalizedZoomValue;
      const pad = (DEFAULT_TRANSFORM_HANDLE_SPACING * 2) / zoomValue;
      const selectionColor = "#6965db";
      const lockedColor = "#ced4da";
      const groupColor = "#000";

      const g1a = makeRect("s21b-g1-a", 20, 30, 80, 50, 21_210, {
        angle: 0.5 as Radians,
        groupIds: ["G1" as GroupId],
      });
      const g1b = makeRect("s21b-g1-b", 140, 60, 60, 40, 21_211, {
        groupIds: ["G1" as GroupId],
      });

      const g2Locked = makeRect("s21b-g2-locked", 260, 40, 70, 50, 21_212, {
        locked: true,
        groupIds: ["G2" as GroupId],
      });
      const g2Unlocked = makeRect("s21b-g2-unlocked", 350, 90, 60, 40, 21_213, {
        groupIds: ["G2" as GroupId],
      });

      const g3Rect = makeRect("s21b-g3-rect", 40, 220, 120, 60, 21_214, {
        groupIds: ["G3" as GroupId],
        boundElements: [{ id: "s21b-g3-rect-txt", type: "text" }],
      });
      const g3RectTxt = newTextElement({
        x: 50,
        y: 235,
        text: "Box",
        originalText: "Box",
        containerId: g3Rect.id,
        groupIds: ["G3" as GroupId],
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 16,
        seed: 21_215,
        version: 1,
        versionNonce: 21_215,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      g3RectTxt.id = "s21b-g3-rect-txt";
      g3RectTxt.width = 90;
      g3RectTxt.height = 24;

      const g3Arrow = newArrowElement({
        type: "arrow",
        x: 200,
        y: 250,
        width: 160,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(160, 0)],
        endArrowhead: "arrow",
        elbowed: false,
        groupIds: ["G3" as GroupId],
        boundElements: [{ id: "s21b-g3-arrow-txt", type: "text" }],
        seed: 21_216,
        version: 1,
        versionNonce: 21_216,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      g3Arrow.id = "s21b-g3-arrow";

      const g3ArrowTxt = newTextElement({
        x: 230,
        y: 190,
        text: "Tall Arrow Label",
        originalText: "Tall Arrow Label",
        containerId: g3Arrow.id,
        groupIds: ["G3" as GroupId],
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 16,
        seed: 21_217,
        version: 1,
        versionNonce: 21_217,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      g3ArrowTxt.id = "s21b-g3-arrow-txt";
      g3ArrowTxt.width = 100;
      g3ArrowTxt.height = 120;

      const gFalse1 = makeRect("s21b-gf-1", 460, 220, 50, 40, 21_218, {
        groupIds: ["G_FALSE" as GroupId],
      });
      const gFalse2 = makeRect("s21b-gf-2", 520, 220, 50, 40, 21_219, {
        groupIds: ["G_FALSE" as GroupId],
      });

      const ge1 = makeRect("s21b-ge-1", 40, 380, 75, 50, 21_220, {
        groupIds: ["G_EDIT" as GroupId],
      });
      const ge2 = makeRect("s21b-ge-2", 150, 410, 80, 45, 21_221, {
        groupIds: ["G_EDIT" as GroupId],
      });

      const n1 = makeRect("s21b-n1", 320, 380, 60, 40, 21_222, {
        groupIds: ["G_INNER" as GroupId, "G_OUTER" as GroupId],
      });
      const n2 = makeRect("s21b-n2", 400, 400, 60, 40, 21_223, {
        groupIds: ["G_INNER" as GroupId, "G_OUTER" as GroupId],
      });
      const n3 = makeRect("s21b-n3", 500, 420, 70, 50, 21_224, {
        groupIds: ["G_OUTER" as GroupId],
      });

      const scene = new Scene(
        syncInvalidIndices([
          g1a,
          g1b,
          g2Locked,
          g2Unlocked,
          g3Rect,
          g3RectTxt,
          g3Arrow,
          g3ArrowTxt,
          gFalse1,
          gFalse2,
          ge1,
          ge2,
          n1,
          n2,
          n3,
        ]),
        { skipValidation: true },
      );
      const allMap = scene.getNonDeletedElementsMap();
      const elementsMap = toBrandedType<RenderableElementsMap>(allMap);

      // Scenario 2a: Multiple selected groups (unlocked, locked, bound-text, false-skipped) + editingGroupId with 1 individually selected member
      {
        const selected = [
          allMap.get(g1a.id)!,
          allMap.get(g1b.id)!,
          allMap.get(g2Locked.id)!,
          allMap.get(g2Unlocked.id)!,
          allMap.get(g3Rect.id)!,
          allMap.get(g3Arrow.id)!,
          allMap.get(ge1.id)!,
        ];
        const selectedElementIds: Record<string, true> = {};
        selected.forEach((el) => {
          selectedElementIds[el.id] = true;
        });

        const { borderCalls, normalize } = captureInteractiveBorders({
          scene,
          elementsMap,
          selectedElements: selected,
          appState: createAppState({
            zoom: { value: zoomValue },
            selectedElementIds,
            selectedGroupIds: {
              G1: true,
              G_FALSE: false,
              G2: true,
              G3: true,
            },
            editingGroupId: "G_EDIT",
          }),
          selectionColor,
        });

        // 1 individual border (ge1) + 3 selected groups (G1, G2, G3) + 1 editingGroupId (G_EDIT) = 5
        expect(borderCalls).toHaveLength(5);

        // [0]: ge1 individual solid border
        expect(borderCalls[0]).toEqual({
          x: 40 - pad,
          y: 380 - pad,
          width: 75 + pad * 2,
          height: 50 + pad * 2,
          cx: 77.5,
          cy: 405,
          angle: 0,
          fill: false,
          radius: 0,
          strokeStyle: normalize(selectionColor),
          lineWidth: 1,
          lineDash: [],
          lineDashOffset: 0,
        });

        // [1..4]: G1, G2 (locked), G3 (includes tall bound text), G_EDIT
        const expectedGroups: readonly { id: GroupId; color: string }[] = [
          { id: "G1" as GroupId, color: normalize(groupColor) },
          { id: "G2" as GroupId, color: normalize(lockedColor) },
          { id: "G3" as GroupId, color: normalize(groupColor) },
          { id: "G_EDIT" as GroupId, color: normalize(groupColor) },
        ];
        expectedGroups.forEach(({ id, color }, idx) => {
          const [gx1, gy1, gx2, gy2] = getCommonBounds(
            getElementsInGroup(elementsMap, id),
          );
          expect(borderCalls[idx + 1]).toEqual({
            x: gx1 - pad,
            y: gy1 - pad,
            width: gx2 - gx1 + pad * 2,
            height: gy2 - gy1 + pad * 2,
            cx: gx1 + (gx2 - gx1) / 2,
            cy: gy1 + (gy2 - gy1) / 2,
            angle: 0,
            fill: false,
            radius: 0,
            strokeStyle: color,
            lineWidth: 1,
            lineDash: [8, 4],
            lineDashOffset: 0,
          });
        });
      }

      // Scenario 2b: Nested groups (editingGroupId = "G_OUTER", selectedGroupIds = { G_INNER: true })
      {
        const liveN1 = allMap.get(n1.id)!;
        const liveN2 = allMap.get(n2.id)!;
        const { borderCalls, normalize } = captureInteractiveBorders({
          scene,
          elementsMap,
          selectedElements: [liveN1, liveN2],
          appState: createAppState({
            zoom: { value: zoomValue },
            selectedElementIds: { [liveN1.id]: true, [liveN2.id]: true },
            selectedGroupIds: { G_INNER: true },
            editingGroupId: "G_OUTER",
          }),
          selectionColor,
        });
        expect(borderCalls).toHaveLength(3);

        const [ix1, iy1, ix2, iy2] = getCommonBounds(
          getElementsInGroup(elementsMap, "G_INNER"),
        );
        const [ox1, oy1, ox2, oy2] = getCommonBounds(
          getElementsInGroup(elementsMap, "G_OUTER"),
        );
        expect(borderCalls[0].x).toBe(ix1 - pad);
        expect(borderCalls[0].y).toBe(iy1 - pad);
        expect(borderCalls[0].width).toBe(ix2 - ix1 + pad * 2);
        expect(borderCalls[0].height).toBe(iy2 - iy1 + pad * 2);
        expect(borderCalls[0].strokeStyle).toBe(normalize(groupColor));
        expect(borderCalls[0].lineDash).toEqual([8, 4]);

        expect(borderCalls[1].x).toBe(ox1 - pad);
        expect(borderCalls[1].y).toBe(oy1 - pad);
        expect(borderCalls[1].width).toBe(ox2 - ox1 + pad * 2);
        expect(borderCalls[1].height).toBe(oy2 - oy1 + pad * 2);
        expect(borderCalls[1].strokeStyle).toBe(normalize(groupColor));
        expect(borderCalls[1].lineDash).toEqual([8, 4]);

        expect(borderCalls[2].strokeStyle).toBe(normalize(selectionColor));
        expect(borderCalls[2].lineDash).toEqual([2, 2]);
      }

      // Scenario 2c: Bound text excluded from elementsMap while editingTextElement -> G3 border reflects elementsMap bounds
      {
        const liveG3ArrowTxt = allMap.get(
          g3ArrowTxt.id,
        )! as NonDeleted<ExcalidrawTextElement>;
        const mapWithoutArrowTxt = toBrandedType<RenderableElementsMap>(
          new Map(
            Array.from(allMap.entries()).filter(([id]) => id !== g3ArrowTxt.id),
          ),
        );
        const withTxtBounds = getCommonBounds(
          getElementsInGroup(elementsMap, "G3"),
        );
        const withoutTxtBounds = getCommonBounds(
          getElementsInGroup(mapWithoutArrowTxt, "G3"),
        );
        expect(withoutTxtBounds[3] - withoutTxtBounds[1]).toBeLessThan(
          withTxtBounds[3] - withTxtBounds[1],
        );

        const { borderCalls, normalize } = captureInteractiveBorders({
          scene,
          elementsMap: mapWithoutArrowTxt,
          selectedElements: [allMap.get(g3Rect.id)!, allMap.get(g3Arrow.id)!],
          appState: createAppState({
            zoom: { value: zoomValue },
            editingTextElement: liveG3ArrowTxt,
            selectedElementIds: { [g3Rect.id]: true, [g3Arrow.id]: true },
            selectedGroupIds: { G3: true },
            editingGroupId: null,
          }),
          selectionColor,
        });
        expect(borderCalls).toHaveLength(2);
        expect(borderCalls[0].x).toBe(withoutTxtBounds[0] - pad);
        expect(borderCalls[0].y).toBe(withoutTxtBounds[1] - pad);
        expect(borderCalls[0].width).toBe(
          withoutTxtBounds[2] - withoutTxtBounds[0] + pad * 2,
        );
        expect(borderCalls[0].height).toBe(
          withoutTxtBounds[3] - withoutTxtBounds[1] + pad * 2,
        );
        expect(borderCalls[0].strokeStyle).toBe(normalize(groupColor));
      }

      // Scenario 2d: Prototype-key groupId ("toString") against {} and Object.create(null) renders individual selection border cleanly
      {
        const protoScene = new Scene(syncInvalidIndices([protoKeyEl]), {
          skipValidation: true,
        });
        const protoAllMap = protoScene.getNonDeletedElementsMap();
        const protoElementsMap =
          toBrandedType<RenderableElementsMap>(protoAllMap);
        const liveProtoEl = protoAllMap.get(protoKeyEl.id)!;

        for (const emptySelectedGroupIds of [
          {} as Record<GroupId, boolean>,
          Object.create(null) as Record<GroupId, boolean>,
        ]) {
          const { borderCalls, normalize } = captureInteractiveBorders({
            scene: protoScene,
            elementsMap: protoElementsMap,
            selectedElements: [liveProtoEl],
            appState: createAppState({
              zoom: { value: zoomValue },
              selectedElementIds: { [liveProtoEl.id]: true },
              selectedGroupIds: emptySelectedGroupIds,
              editingGroupId: null,
            }),
            selectionColor,
          });
          expect(borderCalls).toHaveLength(1);
          expect(borderCalls[0]).toEqual({
            x: 60 - pad,
            y: 70 - pad,
            width: 80 + pad * 2,
            height: 50 + pad * 2,
            cx: 100,
            cy: 95,
            angle: 0,
            fill: false,
            radius: 0,
            strokeStyle: normalize(selectionColor),
            lineWidth: 1,
            lineDash: [],
            lineDashOffset: 0,
          });
        }
      }
    });

    it("(c) getScrollBars matches pure getCommonBounds oracle across pan/zoom, outward expand, inward shrink/delete, version===0, arrow+boundText external deps, multi-instance, non-finite fallback, and safe-area CSS vars", () => {
      const VP_W = 800;
      const VP_H = 600;
      let nonce = 900_000;

      const assertScrollBarsParity = (
        map: RenderableElementsMap,
        state: AppState,
        w = VP_W,
        h = VP_H,
      ): ScrollBars => {
        const actual = getScrollBars(map, w, h, state);
        const expected = referenceGetScrollBars(map, w, h, state);
        expect(actual).toEqual(expected);
        return actual;
      };

      // 1. Empty map
      const emptyMap = toBrandedType<RenderableElementsMap>(new Map());
      const emptyRes = assertScrollBarsParity(emptyMap, createAppState());
      expect(emptyRes).toEqual({ horizontal: null, vertical: null });

      // 2. Pan/zoom + outward expand + inward shrink/move on all 4 extremal boundaries
      const leftEl = makeRect("sb-left", 100, 300, 80, 60, 21_301);
      const topEl = makeRect("sb-top", 400, 100, 80, 60, 21_302);
      const midEl = makeRect("sb-mid", 800, 620, 120, 100, 21_303);
      const rightEl = makeRect("sb-right", 1_100, 320, 100, 60, 21_304);
      const bottomEl = makeRect("sb-bottom", 500, 800, 90, 100, 21_305);

      const mainMap = toBrandedType<RenderableElementsMap>(
        new Map<string, NonDeletedExcalidrawElement>([
          [leftEl.id, leftEl],
          [topEl.id, topEl],
          [midEl.id, midEl],
          [rightEl.id, rightEl],
          [bottomEl.id, bottomEl],
        ]),
      );

      // 2a. Pan & zoom sweep covering null/single-axis/both-axis visibility
      const panZoomConfigs: readonly Partial<AppState>[] = [
        // Fits entirely inside viewport (0..3200 x 0..2400 at zoom 0.25) -> both null
        {
          scrollX: 0,
          scrollY: 0,
          zoom: { value: 0.25 as NormalizedZoomValue },
        },
        // Exceeds both axes at zoom 1 -> both non-null
        { scrollX: 0, scrollY: 0, zoom: { value: 1 as NormalizedZoomValue } },
        {
          scrollX: -200,
          scrollY: -120,
          zoom: { value: 0.75 as NormalizedZoomValue },
        },
        {
          scrollX: -450,
          scrollY: -300,
          zoom: { value: 2 as NormalizedZoomValue },
        },
        {
          scrollX: 300,
          scrollY: 200,
          zoom: { value: 4 as NormalizedZoomValue },
        },
      ];
      const fitBothNull = assertScrollBarsParity(
        mainMap,
        createAppState(panZoomConfigs[0]),
      );
      expect(fitBothNull).toEqual({ horizontal: null, vertical: null });
      for (let i = 1; i < panZoomConfigs.length; i++) {
        assertScrollBarsParity(mainMap, createAppState(panZoomConfigs[i]));
      }

      const fixedState = createAppState({
        scrollX: -50,
        scrollY: -40,
        zoom: { value: 1 as NormalizedZoomValue },
      });

      // 2b. Outward expansion on all 4 extremal boundaries + interior move
      const beforeExpand = assertScrollBarsParity(mainMap, fixedState);
      expect(beforeExpand.horizontal).not.toBeNull();
      expect(beforeExpand.vertical).not.toBeNull();

      leftEl.x = -600;
      leftEl.version += 1;
      leftEl.versionNonce = ++nonce;
      const afterLeftExpand = assertScrollBarsParity(mainMap, fixedState);
      expect(afterLeftExpand.horizontal!.width).toBeLessThan(
        beforeExpand.horizontal!.width,
      );

      topEl.y = -500;
      topEl.version += 1;
      topEl.versionNonce = ++nonce;
      const afterTopExpand = assertScrollBarsParity(mainMap, fixedState);
      expect(afterTopExpand.vertical!.height).toBeLessThan(
        beforeExpand.vertical!.height,
      );

      rightEl.x = 2_600;
      rightEl.version += 1;
      rightEl.versionNonce = ++nonce;
      const afterRightExpand = assertScrollBarsParity(mainMap, fixedState);
      expect(afterRightExpand.horizontal!.width).toBeLessThan(
        afterLeftExpand.horizontal!.width,
      );

      bottomEl.y = 2_000;
      bottomEl.version += 1;
      bottomEl.versionNonce = ++nonce;
      const afterBottomExpand = assertScrollBarsParity(mainMap, fixedState);
      expect(afterBottomExpand.vertical!.height).toBeLessThan(
        afterTopExpand.vertical!.height,
      );

      // Interior move -> bounds unchanged (stays exceeding viewportMaxX/Y so scrollbars stay non-null on shrink)
      midEl.x = 820;
      midEl.y = 630;
      midEl.version += 1;
      midEl.versionNonce = ++nonce;
      const afterInterior = assertScrollBarsParity(mainMap, fixedState);
      expect(afterInterior).toEqual(afterBottomExpand);

      // 2c. Inward partial shrink (still extremal) & inward full shrink/move (extremal owner switches on all 4 axes!)
      rightEl.x = 1_900;
      rightEl.version += 1;
      rightEl.versionNonce = ++nonce;
      const afterPartialRightShrink = assertScrollBarsParity(
        mainMap,
        fixedState,
      );
      expect(afterPartialRightShrink.horizontal!.width).toBeGreaterThan(
        afterBottomExpand.horizontal!.width,
      );

      // Pull all 4 former extremals strictly inside midEl's neighborhood
      leftEl.x = 500;
      leftEl.version += 1;
      leftEl.versionNonce = ++nonce;
      const afterLeftInward = assertScrollBarsParity(mainMap, fixedState);
      expect(afterLeftInward.horizontal!.width).toBeGreaterThan(
        afterPartialRightShrink.horizontal!.width,
      );

      rightEl.x = 540;
      rightEl.width = 60;
      rightEl.version += 1;
      rightEl.versionNonce = ++nonce;
      const afterRightInward = assertScrollBarsParity(mainMap, fixedState);
      expect(afterRightInward.horizontal!.width).toBeGreaterThan(
        afterLeftInward.horizontal!.width,
      );

      topEl.y = 380;
      topEl.version += 1;
      topEl.versionNonce = ++nonce;
      const afterTopInward = assertScrollBarsParity(mainMap, fixedState);
      expect(afterTopInward.vertical!.height).toBeGreaterThan(
        afterBottomExpand.vertical!.height,
      );

      bottomEl.y = 430;
      bottomEl.height = 50;
      bottomEl.version += 1;
      bottomEl.versionNonce = ++nonce;
      const afterBottomInward = assertScrollBarsParity(mainMap, fixedState);
      expect(afterBottomInward.vertical!.height).toBeGreaterThan(
        afterTopInward.vertical!.height,
      );

      // 3. Removing extremal element: same-Map delete, same-size delete+set, same-id object replace, and new Map
      const farRight = makeRect("sb-far-right", 3_200, 300, 120, 80, 21_310);
      const farLeft = makeRect("sb-far-left", -1_400, 300, 100, 80, 21_311);
      mainMap.set(farRight.id, farRight);
      mainMap.set(farLeft.id, farLeft);
      const withFarExtremals = assertScrollBarsParity(mainMap, fixedState);

      // 3a. Delete farRight in-place on same Map
      mainMap.delete(farRight.id);
      const afterDeleteRight = assertScrollBarsParity(mainMap, fixedState);
      expect(afterDeleteRight.horizontal!.width).toBeGreaterThan(
        withFarExtremals.horizontal!.width,
      );

      // 3b. Same-size delete(farLeft) + set(interiorReplacement) keeps map.size identical
      const sizeBeforeSwap = mainMap.size;
      const interiorReplacement = makeRect(
        "sb-interior-swap",
        480,
        390,
        50,
        40,
        21_312,
      );
      mainMap.delete(farLeft.id);
      mainMap.set(interiorReplacement.id, interiorReplacement);
      expect(mainMap.size).toBe(sizeBeforeSwap);
      const afterSameSizeSwap = assertScrollBarsParity(mainMap, fixedState);
      expect(afterSameSizeSwap.horizontal!.width).toBeGreaterThan(
        afterDeleteRight.horizontal!.width,
      );

      // 3c. Replace existing key with brand-new object (same version=1) at wider extremal position
      const replacedExtremal = makeRect(
        interiorReplacement.id,
        2_800,
        1_600,
        120,
        90,
        21_313,
      );
      mainMap.set(interiorReplacement.id, replacedExtremal);
      const afterObjReplace = assertScrollBarsParity(mainMap, fixedState);
      expect(afterObjReplace.horizontal!.width).toBeLessThan(
        afterSameSizeSwap.horizontal!.width,
      );

      // 3d. Fresh RenderableElementsMap omitting replacedExtremal
      const trimmedMap = toBrandedType<RenderableElementsMap>(
        new Map(
          Array.from(mainMap.entries()).filter(
            ([id]) => id !== interiorReplacement.id,
          ),
        ),
      );
      assertScrollBarsParity(trimmedMap, fixedState);

      // 4. version === 0 in-place mutation without bumping version or versionNonce
      {
        const v0El = makeRect("sb-v0", 200, 200, 100, 80, 21_320);
        v0El.version = 0;
        v0El.versionNonce = 0;
        const v0Anchor = makeRect("sb-v0-anchor", 100, 100, 80, 60, 21_321);
        const v0Map = toBrandedType<RenderableElementsMap>(
          new Map<string, NonDeletedExcalidrawElement>([
            [v0Anchor.id, v0Anchor],
            [v0El.id, v0El],
          ]),
        );

        const v0Initial = assertScrollBarsParity(v0Map, fixedState);
        // Expand outward in-place with version === 0, versionNonce === 0
        v0El.x = 2_400;
        v0El.y = 1_500;
        const v0Expanded = assertScrollBarsParity(v0Map, fixedState);
        expect(v0Expanded.horizontal).not.toBeNull();
        expect(v0Expanded).not.toEqual(v0Initial);

        // Shrink inward in-place with version === 0, versionNonce === 0
        v0El.x = 1_200;
        v0El.width = 40;
        const v0Shrunk = assertScrollBarsParity(v0Map, fixedState);
        expect(v0Shrunk.horizontal!.width).toBeGreaterThan(
          v0Expanded.horizontal!.width,
        );
      }

      // 5. Arrow + bound text (hasExternalDeps: mutating boundText alone or arrow alone)
      {
        const extAnchor = makeRect("sb-ext-anchor", 100, 100, 80, 60, 21_330);
        const extArrow = newArrowElement({
          type: "arrow",
          x: 200,
          y: 200,
          width: 400,
          height: 0,
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(400, 0)],
          endArrowhead: "arrow",
          elbowed: false,
          boundElements: [{ id: "sb-ext-arrow-txt", type: "text" }],
          seed: 21_331,
          version: 1,
          versionNonce: 21_331,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
        extArrow.id = "sb-ext-arrow";

        const extBoundTxt = newTextElement({
          x: 350,
          y: 188,
          text: "Label",
          originalText: "Label",
          containerId: extArrow.id,
          fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
          fontSize: 16,
          seed: 21_332,
          version: 1,
          versionNonce: 21_332,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
        extBoundTxt.id = "sb-ext-arrow-txt";
        extBoundTxt.width = 100;
        extBoundTxt.height = 24;

        const extMap = toBrandedType<RenderableElementsMap>(
          new Map<string, NonDeletedExcalidrawElement>([
            [extAnchor.id, extAnchor],
            [extArrow.id, extArrow],
            [extBoundTxt.id, extBoundTxt],
          ]),
        );
        const extState = createAppState({
          scrollX: 0,
          scrollY: 0,
          zoom: { value: 1 as NormalizedZoomValue },
        });

        const extInit = assertScrollBarsParity(extMap, extState);
        expect(extInit.vertical).toBeNull();
        expect(extInit.horizontal).toBeNull();

        // 5a. Mutate ONLY boundText.height (arrow version/nonce untouched) -> arrow bounds grow vertically!
        extBoundTxt.height = 900;
        extBoundTxt.version += 1;
        extBoundTxt.versionNonce = ++nonce;
        const extAfterTxtGrow = assertScrollBarsParity(extMap, extState);
        expect(extAfterTxtGrow.vertical).not.toBeNull();

        // 5b. Mutate ONLY arrow.x / arrow.y (boundText version/nonce untouched) -> boundText moves with arrow!
        extArrow.x = 1_600;
        extArrow.y = 1_100;
        extArrow.version += 1;
        extArrow.versionNonce = ++nonce;
        const extAfterArrowMove = assertScrollBarsParity(extMap, extState);
        expect(extAfterArrowMove.horizontal).not.toBeNull();
        expect(extAfterArrowMove.vertical).not.toBeNull();

        // 5c. Shrink boundText back down & restore arrow inward -> both scrollbars return to null
        extBoundTxt.height = 24;
        extBoundTxt.version += 1;
        extBoundTxt.versionNonce = ++nonce;
        extArrow.x = 200;
        extArrow.y = 200;
        extArrow.version += 1;
        extArrow.versionNonce = ++nonce;
        const extAfterRestore = assertScrollBarsParity(extMap, extState);
        expect(extAfterRestore).toEqual({ horizontal: null, vertical: null });
      }

      // 6. Interleaved independent RenderableElementsMap instances
      {
        const a1 = makeRect("sb-ia-1", 0, 0, 120, 90, 21_340);
        const a2 = makeRect("sb-ia-2", 1_050, 780, 150, 120, 21_341);
        const mapA = toBrandedType<RenderableElementsMap>(
          new Map<string, NonDeletedExcalidrawElement>([
            [a1.id, a1],
            [a2.id, a2],
          ]),
        );

        const b1 = makeRect("sb-ib-1", -2_500, -1_800, 200, 150, 21_342);
        const b2 = makeRect("sb-ib-2", 4_300, 3_050, 200, 150, 21_343);
        const mapB = toBrandedType<RenderableElementsMap>(
          new Map<string, NonDeletedExcalidrawElement>([
            [b1.id, b1],
            [b2.id, b2],
          ]),
        );

        const resA1 = assertScrollBarsParity(mapA, fixedState);
        const resB1 = assertScrollBarsParity(mapB, fixedState);
        expect(resA1.horizontal!.width).toBeGreaterThan(
          resB1.horizontal!.width,
        );

        // Interleave A -> empty -> B -> mutate A -> A -> B -> mutate B -> B -> A
        expect(assertScrollBarsParity(mapA, fixedState)).toEqual(resA1);
        expect(assertScrollBarsParity(emptyMap, fixedState)).toEqual({
          horizontal: null,
          vertical: null,
        });
        expect(assertScrollBarsParity(mapB, fixedState)).toEqual(resB1);

        a2.x = 3_500;
        a2.version += 1;
        a2.versionNonce = ++nonce;
        const resA2 = assertScrollBarsParity(mapA, fixedState);
        expect(resA2.horizontal!.width).toBeLessThan(resA1.horizontal!.width);
        expect(assertScrollBarsParity(mapB, fixedState)).toEqual(resB1);

        b2.x = 1_200;
        b2.version += 1;
        b2.versionNonce = ++nonce;
        const resB2 = assertScrollBarsParity(mapB, fixedState);
        expect(resB2.horizontal!.width).toBeGreaterThan(
          resB1.horizontal!.width,
        );
        expect(assertScrollBarsParity(mapA, fixedState)).toEqual(resA2);
      }

      // 7. Non-finite NaN / +Infinity / -Infinity fallback and finite recovery
      {
        const nfAnchor = makeRect("sb-nf-anchor", 100, 100, 120, 90, 21_350);
        const nfEl = makeRect("sb-nf-target", 1_200, 900, 100, 80, 21_351);
        const nfMap = toBrandedType<RenderableElementsMap>(
          new Map<string, NonDeletedExcalidrawElement>([
            [nfAnchor.id, nfAnchor],
            [nfEl.id, nfEl],
          ]),
        );

        const nfInitial = assertScrollBarsParity(nfMap, fixedState);

        // Finite -> NaN -> recover to finite
        nfEl.x = Number.NaN;
        nfEl.version += 1;
        nfEl.versionNonce = ++nonce;
        assertScrollBarsParity(nfMap, fixedState);

        nfEl.x = 1_200;
        nfEl.version += 1;
        nfEl.versionNonce = ++nonce;
        expect(assertScrollBarsParity(nfMap, fixedState)).toEqual(nfInitial);

        // Finite -> +Infinity -> -Infinity -> recover to finite
        nfEl.x = Number.POSITIVE_INFINITY;
        nfEl.version += 1;
        nfEl.versionNonce = ++nonce;
        assertScrollBarsParity(nfMap, fixedState);

        nfEl.x = Number.NEGATIVE_INFINITY;
        nfEl.version += 1;
        nfEl.versionNonce = ++nonce;
        assertScrollBarsParity(nfMap, fixedState);

        nfEl.x = 1_200;
        nfEl.version += 1;
        nfEl.versionNonce = ++nonce;
        expect(assertScrollBarsParity(nfMap, fixedState)).toEqual(nfInitial);
      }

      // 8. Safe-area CSS variables --sat / --sab / --sal / --sar
      {
        const sa1 = makeRect("sb-sa-1", -200, -150, 100, 80, 21_360);
        const sa2 = makeRect("sb-sa-2", 1_500, 1_100, 100, 100, 21_361);
        const saMap = toBrandedType<RenderableElementsMap>(
          new Map<string, NonDeletedExcalidrawElement>([
            [sa1.id, sa1],
            [sa2.id, sa2],
          ]),
        );

        const rootStyle = document.documentElement.style;
        const baseline = assertScrollBarsParity(saMap, fixedState);
        expect(baseline.horizontal).not.toBeNull();
        expect(baseline.vertical).not.toBeNull();

        try {
          rootStyle.setProperty("--sat", "44px");
          rootStyle.setProperty("--sab", "34px");
          rootStyle.setProperty("--sal", "16px");
          rootStyle.setProperty("--sar", "20px");

          const withSafeArea = assertScrollBarsParity(saMap, fixedState);
          expect(withSafeArea).not.toEqual(baseline);
          expect(withSafeArea.horizontal!.y).toBe(VP_H - SCROLLBAR_WIDTH - 34);
          expect(withSafeArea.vertical!.x).toBe(VP_W - SCROLLBAR_WIDTH - 20);

          // Live update of safe-area CSS vars on unchanged map & appState
          rootStyle.setProperty("--sat", "12px");
          rootStyle.setProperty("--sab", "18px");
          rootStyle.setProperty("--sal", "28px");
          rootStyle.setProperty("--sar", "10px");

          const updatedSafeArea = assertScrollBarsParity(saMap, fixedState);
          expect(updatedSafeArea).not.toEqual(withSafeArea);
          expect(updatedSafeArea.horizontal!.y).toBe(
            VP_H - SCROLLBAR_WIDTH - 18,
          );
          expect(updatedSafeArea.vertical!.x).toBe(VP_W - SCROLLBAR_WIDTH - 10);
        } finally {
          rootStyle.removeProperty("--sat");
          rootStyle.removeProperty("--sab");
          rootStyle.removeProperty("--sal");
          rootStyle.removeProperty("--sar");
        }

        const afterCleanup = assertScrollBarsParity(saMap, fixedState);
        expect(afterCleanup).toEqual(baseline);
      }

      // 9. External-dependency state transitions (P1 #1)
      {
        const morphRectToArrow = (
          el: Mutable<NonDeletedExcalidrawElement>,
          updates: {
            x: number;
            y: number;
            width: number;
            height: number;
            points: readonly LocalPoint[];
          },
        ): void => {
          const arrowPatch: Partial<Mutable<ExcalidrawArrowElement>> = {
            type: "arrow",
            x: updates.x,
            y: updates.y,
            width: updates.width,
            height: updates.height,
            points: updates.points,
            startBinding: null,
            endBinding: null,
            startArrowhead: null,
            endArrowhead: "arrow",
            elbowed: false,
          };
          Object.assign(el, arrowPatch);
        };

        const morphArrowToRect = (
          el: Mutable<NonDeletedExcalidrawElement>,
          updates: {
            x: number;
            y: number;
            width: number;
            height: number;
          },
        ): void => {
          const rectPatch: Partial<Mutable<ExcalidrawRectangleElement>> = {
            type: "rectangle",
            x: updates.x,
            y: updates.y,
            width: updates.width,
            height: updates.height,
          };
          Object.assign(el, rectPatch);
          Reflect.deleteProperty(el, "points");
          Reflect.deleteProperty(el, "startBinding");
          Reflect.deleteProperty(el, "endBinding");
          Reflect.deleteProperty(el, "startArrowhead");
          Reflect.deleteProperty(el, "endArrowhead");
          Reflect.deleteProperty(el, "elbowed");
        };

        // (i) Non-arrow container mutated into/out of arrow (both WITH version bump and WITHOUT version bump)
        for (const bumpVersion of [true, false] as const) {
          const container = makeRect(
            `sb-morph-c-${bumpVersion ? "v" : "nov"}`,
            100,
            100,
            120,
            80,
            bumpVersion ? 21_370 : 21_372,
          );
          const morphTxt = newTextElement({
            x: 110,
            y: 120,
            text: "MorphLabel",
            originalText: "MorphLabel",
            containerId: container.id,
            fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
            fontSize: 16,
            seed: bumpVersion ? 21_371 : 21_373,
            version: 1,
            versionNonce: bumpVersion ? 21_371 : 21_373,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
          morphTxt.id = `sb-morph-txt-${bumpVersion ? "v" : "nov"}`;
          morphTxt.width = 80;
          morphTxt.height = 400;

          const morphMap = toBrandedType<RenderableElementsMap>(
            new Map<string, NonDeletedExcalidrawElement>([
              [container.id, container],
              [morphTxt.id, morphTxt],
            ]),
          );

          const beforeMorph = assertScrollBarsParity(morphMap, fixedState);

          // Mutate container in place to an arrow at (5000, 5000) with points [[0,0],[4000,0]];
          // boundText's version/nonce is untouched, yet its bounds jump to y ∈ [4800, 5200]
          morphRectToArrow(container, {
            x: 5_000,
            y: 5_000,
            width: 4_000,
            height: 0,
            points: [
              pointFrom<LocalPoint>(0, 0),
              pointFrom<LocalPoint>(4_000, 0),
            ],
          });
          if (bumpVersion) {
            container.version += 1;
            container.versionNonce = ++nonce;
          }
          const asArrow = assertScrollBarsParity(morphMap, fixedState);
          expect(asArrow.horizontal).not.toBeNull();
          expect(asArrow.vertical).not.toBeNull();
          expect(asArrow).not.toEqual(beforeMorph);

          // Morph container back out of arrow into rectangle
          morphArrowToRect(container, {
            x: 100,
            y: 100,
            width: 120,
            height: 80,
          });
          if (bumpVersion) {
            container.version += 1;
            container.versionNonce = ++nonce;
          }
          const backToRect = assertScrollBarsParity(morphMap, fixedState);
          expect(backToRect).toEqual(beforeMorph);
        }

        // (ii) Linear element boundElements gain/swap/loss in-place WITHOUT bumping arrow version
        {
          const beAnchor = makeRect("sb-be-anchor", 100, 100, 80, 60, 21_380);
          const beArrow = newArrowElement({
            type: "arrow",
            x: 2_000,
            y: 1_500,
            width: 400,
            height: 0,
            points: [
              pointFrom<LocalPoint>(0, 0),
              pointFrom<LocalPoint>(400, 0),
            ],
            endArrowhead: "arrow",
            elbowed: false,
            boundElements: null,
            seed: 21_381,
            version: 1,
            versionNonce: 21_381,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
          beArrow.id = "sb-be-arrow";

          const txt1 = newTextElement({
            x: 120,
            y: 120,
            text: "Txt1",
            originalText: "Txt1",
            containerId: null,
            fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
            fontSize: 16,
            seed: 21_382,
            version: 1,
            versionNonce: 21_382,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
          txt1.id = "sb-be-txt-1";
          txt1.width = 100;
          txt1.height = 800;

          const txt2 = newTextElement({
            x: 120,
            y: 120,
            text: "Txt2",
            originalText: "Txt2",
            containerId: null,
            fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
            fontSize: 16,
            seed: 21_383,
            version: 1,
            versionNonce: 21_383,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
          txt2.id = "sb-be-txt-2";
          txt2.width = 100;
          txt2.height = 1_600;

          const beMap = toBrandedType<RenderableElementsMap>(
            new Map<string, NonDeletedExcalidrawElement>([
              [beAnchor.id, beAnchor],
              [beArrow.id, beArrow],
              [txt1.id, txt1],
              [txt2.id, txt2],
            ]),
          );

          const initial = assertScrollBarsParity(beMap, fixedState);

          // Gain boundElements -> txt1 (arrow.version / versionNonce unchanged)
          beArrow.boundElements = [{ id: txt1.id, type: "text" }];
          const afterGain = assertScrollBarsParity(beMap, fixedState);
          expect(afterGain.vertical!.height).toBeLessThan(
            initial.vertical!.height,
          );

          // Swap boundElements -> txt2 (arrow.version / versionNonce unchanged)
          beArrow.boundElements = [{ id: txt2.id, type: "text" }];
          const afterSwap = assertScrollBarsParity(beMap, fixedState);
          expect(afterSwap.vertical!.height).toBeLessThan(
            afterGain.vertical!.height,
          );

          // Mutate newly swapped partner txt2.height (arrow.version unchanged)
          txt2.height = 2_400;
          txt2.version += 1;
          txt2.versionNonce = ++nonce;
          const afterTxt2Grow = assertScrollBarsParity(beMap, fixedState);
          expect(afterTxt2Grow.vertical!.height).toBeLessThan(
            afterSwap.vertical!.height,
          );

          // Lose boundElements -> null (arrow.version / versionNonce unchanged)
          beArrow.boundElements = null;
          const afterLoss = assertScrollBarsParity(beMap, fixedState);
          expect(afterLoss.vertical!.height).toBeGreaterThan(
            afterTxt2Grow.vertical!.height,
          );
        }

        // (iii) Bound text containerId change & container appear/disappear
        {
          const arrow1 = newArrowElement({
            type: "arrow",
            x: 200,
            y: 200,
            width: 400,
            height: 0,
            points: [
              pointFrom<LocalPoint>(0, 0),
              pointFrom<LocalPoint>(400, 0),
            ],
            endArrowhead: "arrow",
            elbowed: false,
            boundElements: null,
            seed: 21_390,
            version: 1,
            versionNonce: 21_390,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
          arrow1.id = "sb-cid-arrow-1";

          const arrow2 = newArrowElement({
            type: "arrow",
            x: 2_000,
            y: 1_800,
            width: 400,
            height: 0,
            points: [
              pointFrom<LocalPoint>(0, 0),
              pointFrom<LocalPoint>(400, 0),
            ],
            endArrowhead: "arrow",
            elbowed: false,
            boundElements: null,
            seed: 21_391,
            version: 1,
            versionNonce: 21_391,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
          arrow2.id = "sb-cid-arrow-2";

          const cidTxt = newTextElement({
            x: 100,
            y: 100,
            text: "ContainerSwitch",
            originalText: "ContainerSwitch",
            containerId: arrow1.id,
            fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
            fontSize: 16,
            seed: 21_392,
            version: 1,
            versionNonce: 21_392,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
          cidTxt.id = "sb-cid-txt";
          cidTxt.width = 100;
          cidTxt.height = 1_000;

          const cidMap = toBrandedType<RenderableElementsMap>(
            new Map<string, NonDeletedExcalidrawElement>([
              [arrow1.id, arrow1],
              [arrow2.id, arrow2],
              [cidTxt.id, cidTxt],
            ]),
          );

          const cidInit = assertScrollBarsParity(cidMap, fixedState);

          // Switch containerId from arrow1 -> arrow2 in-place (without bumping cidTxt.version)
          cidTxt.containerId = arrow2.id;
          const afterSwitchToArrow2 = assertScrollBarsParity(
            cidMap,
            fixedState,
          );
          expect(afterSwitchToArrow2).not.toEqual(cidInit);

          // Arrow container disappears from map -> bound text falls back to stored coords
          cidMap.delete(arrow2.id);
          const afterArrow2Removed = assertScrollBarsParity(cidMap, fixedState);
          expect(afterArrow2Removed).not.toEqual(afterSwitchToArrow2);

          // Arrow container reappears in map -> bound text snaps back to arrow2 midpoint
          cidMap.set(arrow2.id, arrow2);
          const afterArrow2Readded = assertScrollBarsParity(cidMap, fixedState);
          expect(afterArrow2Readded).toEqual(afterSwitchToArrow2);

          // Same-size disappear/reappear via dummy swap (keeps cidMap.size constant)
          const dummy = makeRect("sb-cid-dummy", 150, 150, 40, 40, 21_393);
          const cidSize = cidMap.size;
          cidMap.delete(arrow2.id);
          cidMap.set(dummy.id, dummy);
          expect(cidMap.size).toBe(cidSize);
          assertScrollBarsParity(cidMap, fixedState);

          cidMap.delete(dummy.id);
          cidMap.set(arrow2.id, arrow2);
          expect(cidMap.size).toBe(cidSize);
          expect(assertScrollBarsParity(cidMap, fixedState)).toEqual(
            afterSwitchToArrow2,
          );

          // Switch containerId back to arrow1 WITH version bump
          cidTxt.containerId = arrow1.id;
          cidTxt.version += 1;
          cidTxt.versionNonce = ++nonce;
          expect(assertScrollBarsParity(cidMap, fixedState)).toEqual(cidInit);
        }
      }

      // 10. Cross-document iframe.contentDocument, detached ownerDocument (defaultView === null), and explicit ownerDocument = null (P1 #2)
      {
        const cross1 = makeRect("sb-cd-1", -200, -150, 100, 80, 21_400);
        const cross2 = makeRect("sb-cd-2", 1_500, 1_100, 100, 100, 21_401);
        const crossMap = toBrandedType<RenderableElementsMap>(
          new Map<string, NonDeletedExcalidrawElement>([
            [cross1.id, cross1],
            [cross2.id, cross2],
          ]),
        );

        const hostRootStyle = document.documentElement.style;
        const iframe = document.createElement("iframe");
        try {
          hostRootStyle.setProperty("--sat", "40px");
          hostRootStyle.setProperty("--sal", "30px");

          const expectedZeroSafeArea = referenceGetScrollBars(
            crossMap,
            VP_W,
            VP_H,
            fixedState,
            { top: 0, bottom: 0, left: 0, right: 0 },
          );
          const expectedHostSafeArea = referenceGetScrollBars(
            crossMap,
            VP_W,
            VP_H,
            fixedState,
            { top: 40, bottom: 0, left: 30, right: 0 },
          );
          expect(expectedHostSafeArea).not.toEqual(expectedZeroSafeArea);

          // Omitted 5th arg reads host document's 40/30 safe-area insets
          expect(getScrollBars(crossMap, VP_W, VP_H, fixedState)).toEqual(
            expectedHostSafeArea,
          );

          // Detached ownerDocument (defaultView === null) -> safeArea MUST be 0, NOT host's 40/30
          const detachedDoc =
            document.implementation.createHTMLDocument("detached");
          expect(detachedDoc.defaultView).toBeNull();
          const detachedResult = getScrollBars(
            crossMap,
            VP_W,
            VP_H,
            fixedState,
            detachedDoc,
          );
          expect(detachedResult).toEqual(expectedZeroSafeArea);
          expect(detachedResult).not.toEqual(expectedHostSafeArea);

          // Explicit null ownerDocument -> safeArea MUST be 0 (never leaks host document/window)
          const nullDocResult = getScrollBars(
            crossMap,
            VP_W,
            VP_H,
            fixedState,
            null,
          );
          expect(nullDocResult).toEqual(expectedZeroSafeArea);
          expect(nullDocResult).not.toEqual(expectedHostSafeArea);

          // Cross-document iframe.contentDocument -> MUST read iframe's 12/18, NOT host's 40/30
          document.body.appendChild(iframe);
          const iframeDoc = iframe.contentDocument!;
          expect(iframeDoc).not.toBeNull();
          expect(iframeDoc.defaultView).not.toBeNull();
          iframeDoc.documentElement.style.setProperty("--sat", "12px");
          iframeDoc.documentElement.style.setProperty("--sal", "18px");

          const expectedIframeSafeArea = referenceGetScrollBars(
            crossMap,
            VP_W,
            VP_H,
            fixedState,
            { top: 12, bottom: 0, left: 18, right: 0 },
          );
          expect(expectedIframeSafeArea).not.toEqual(expectedHostSafeArea);
          expect(expectedIframeSafeArea).not.toEqual(expectedZeroSafeArea);

          const iframeResult = getScrollBars(
            crossMap,
            VP_W,
            VP_H,
            fixedState,
            iframeDoc,
          );
          expect(iframeResult).toEqual(expectedIframeSafeArea);
          expect(iframeResult).not.toEqual(expectedHostSafeArea);
        } finally {
          iframe.remove();
          hostRootStyle.removeProperty("--sat");
          hostRootStyle.removeProperty("--sal");
        }
      }
    });
  });

  describe("Suite 22: Perf Shot #3 — Renderer pan/zoom culling, Drawable curve bounds, freedraw local bounds, and drawElementFromCanvas inline coords parity", () => {
    const makeS22Rect = (
      id: string,
      x: number,
      y: number,
      width: number,
      height: number,
      seed: number,
      extra: Partial<{
        angle: Radians;
        strokeWidth: number;
        boundElements: ExcalidrawElement["boundElements"];
      }> = {},
    ): Mutable<NonDeleted<ExcalidrawRectangleElement>> => {
      const rect = newElement({
        type: "rectangle",
        x,
        y,
        width,
        height,
        angle: extra.angle ?? (0 as Radians),
        strokeWidth: extra.strokeWidth ?? 2,
        boundElements: extra.boundElements ?? null,
        seed,
        version: 1,
        versionNonce: seed,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rect.id = id;
      return rect;
    };

    const referenceVisibleIds = (
      elementsMap: RenderableElementsMap,
      opts: {
        width: number;
        height: number;
        scrollX: number;
        scrollY: number;
        offsetLeft: number;
        offsetTop: number;
        zoom: { value: NormalizedZoomValue };
      },
    ): string[] => {
      const ids: string[] = [];
      for (const el of elementsMap.values()) {
        if (
          isElementInViewport(
            el,
            opts.width,
            opts.height,
            {
              zoom: opts.zoom,
              offsetLeft: opts.offsetLeft,
              offsetTop: opts.offsetTop,
              scrollX: opts.scrollX,
              scrollY: opts.scrollY,
            },
            elementsMap,
          )
        ) {
          ids.push(el.id);
        }
      }
      return ids;
    };

    it("(a) Renderer pan/zoom culling, unversioned mutation, external deps, getVisibleElementsWithRenderOffsets, and destroy() parity", () => {
      const VP_W = 800;
      const VP_H = 600;
      let nonce = 700_000;

      // 1. Mixed bleed/zoom/rotation/strokeWidth corpus
      const namedFrame = newFrameElement({
        x: 100,
        y: 612, // 12px below viewport bottom at zoom=1 -> visible via frame title topBleed, zoom-dependent
        width: 240,
        height: 180,
        name: "Zoom Bleed Frame",
        seed: 22_001,
        version: 1,
        versionNonce: 22_001,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      namedFrame.id = "s22a-frame";

      const thickFreedraw = newFreeDrawElement({
        type: "freedraw",
        x: -28, // 28px left of viewport x=0, strokeWidth=8 -> bleed=34 > 28 -> visible!
        y: 120,
        width: 0,
        height: 160,
        strokeWidth: 8,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(0, 80),
          pointFrom<LocalPoint>(0, 160),
        ],
        pressures: [],
        simulatePressure: true,
        seed: 22_002,
        version: 1,
        versionNonce: 22_002,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFreeDrawElement>>;
      thickFreedraw.id = "s22a-fd-bleed";

      const arrowWithHead = newArrowElement({
        type: "arrow",
        x: 830, // 30px right of viewport x=800 -> visible via 40px arrowhead bleed!
        y: 220,
        width: 120,
        height: 0,
        strokeWidth: 2,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 0)],
        startArrowhead: "arrow",
        endArrowhead: null,
        elbowed: false,
        seed: 22_003,
        version: 1,
        versionNonce: 22_003,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arrowWithHead.id = "s22a-arrow-head";

      const arrowNoHead = newArrowElement({
        type: "arrow",
        x: 830, // same 30px right, NO arrowheads -> bleed=1 -> NOT visible at zoom=1!
        y: 280,
        width: 120,
        height: 0,
        strokeWidth: 2,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 0)],
        startArrowhead: null,
        endArrowhead: null,
        elbowed: false,
        seed: 22_004,
        version: 1,
        versionNonce: 22_004,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arrowNoHead.id = "s22a-arrow-nohead";

      const rotatedRect = makeS22Rect(
        "s22a-rotated",
        760,
        120,
        140,
        40,
        22_005,
        { angle: (Math.PI / 4) as Radians },
      );
      const zeroStrokeRect = makeS22Rect("s22a-sw0", 801, 80, 60, 40, 22_006, {
        strokeWidth: 0,
      });
      const infStrokeRect = makeS22Rect(
        "s22a-swinf",
        801,
        160,
        60,
        40,
        22_007,
        { strokeWidth: Number.POSITIVE_INFINITY },
      );

      // Mutable elements for unversioned / v0 / undo-redo tests
      const unversionedEl = makeS22Rect("s22a-unver", 100, 100, 80, 60, 22_008);
      const v0El = makeS22Rect("s22a-v0", 240, 100, 80, 60, 22_009);
      const undoEl = makeS22Rect("s22a-undo", 380, 100, 80, 60, 22_010);

      // External dep elements: arrow + bound text
      const depArrow = newArrowElement({
        type: "arrow",
        x: 1_200,
        y: 200,
        width: 200,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(200, 0)],
        endArrowhead: "arrow",
        elbowed: false,
        boundElements: [{ id: "s22a-dep-txt", type: "text" }],
        seed: 22_011,
        version: 1,
        versionNonce: 22_011,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      depArrow.id = "s22a-dep-arrow";

      const depTxt = newTextElement({
        x: 1_260,
        y: 188,
        text: "DepLabel",
        originalText: "DepLabel",
        containerId: depArrow.id,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 16,
        seed: 22_012,
        version: 1,
        versionNonce: 22_012,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      depTxt.id = "s22a-dep-txt";
      depTxt.width = 80;
      depTxt.height = 24;

      // Morph / containerId / boundElements elements
      const morphContainer = makeS22Rect(
        "s22a-morph-c",
        100,
        420,
        100,
        60,
        22_013,
      );
      const morphTxt = newTextElement({
        x: 110,
        y: 435,
        text: "Morph",
        originalText: "Morph",
        containerId: morphContainer.id,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 16,
        seed: 22_014,
        version: 1,
        versionNonce: 22_014,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      morphTxt.id = "s22a-morph-txt";
      morphTxt.width = 80;
      morphTxt.height = 30;

      const swapArrowA = newArrowElement({
        type: "arrow",
        x: 1_500,
        y: 1_500,
        width: 200,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(200, 0)],
        endArrowhead: "arrow",
        elbowed: false,
        boundElements: null,
        seed: 22_015,
        version: 1,
        versionNonce: 22_015,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      swapArrowA.id = "s22a-swap-a";

      const swapArrowB = newArrowElement({
        type: "arrow",
        x: 300,
        y: 300,
        width: 200,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(200, 0)],
        endArrowhead: "arrow",
        elbowed: false,
        boundElements: null,
        seed: 22_016,
        version: 1,
        versionNonce: 22_016,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      swapArrowB.id = "s22a-swap-b";

      const swapTxt = newTextElement({
        x: 1_560,
        y: 1_490,
        text: "Swap",
        originalText: "Swap",
        containerId: swapArrowA.id,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 16,
        seed: 22_017,
        version: 1,
        versionNonce: 22_017,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      swapTxt.id = "s22a-swap-txt";
      swapTxt.width = 70;
      swapTxt.height = 24;

      const orderedS22aElements = syncInvalidIndices([
        namedFrame,
        thickFreedraw,
        arrowWithHead,
        arrowNoHead,
        rotatedRect,
        zeroStrokeRect,
        infStrokeRect,
        unversionedEl,
        v0El,
        undoEl,
        depArrow,
        depTxt,
        morphContainer,
        morphTxt,
        swapArrowA,
        swapArrowB,
        swapTxt,
      ]);
      // Reset v0El AFTER syncInvalidIndices (which calls mutateElement to assign fractional index)
      v0El.version = 0;
      v0El.versionNonce = 0;
      const scene = new Scene(orderedS22aElements, { skipValidation: true });
      const renderer = new Renderer(scene);

      const assertCullingParity = (vp: {
        scrollX: number;
        scrollY: number;
        zoomValue: number;
        offsetLeft?: number;
        offsetTop?: number;
      }) => {
        const opts = {
          width: VP_W,
          height: VP_H,
          scrollX: vp.scrollX,
          scrollY: vp.scrollY,
          offsetLeft: vp.offsetLeft ?? 0,
          offsetTop: vp.offsetTop ?? 0,
          zoom: { value: vp.zoomValue as NormalizedZoomValue },
        };
        const res = renderer.getRenderableElements({
          ...opts,
          editingTextElement: null,
          newElement: null,
          selectedElements: [],
          selectedElementsAreBeingDragged: false,
          frameToHighlight: null,
        });
        const actualIds = res.visibleElements.map((el) => el.id);
        const expectedIds = referenceVisibleIds(res.elementsMap, opts);
        expect(actualIds).toEqual(expectedIds);
        return res;
      };

      // 1a. Pan & zoom sweep (including zoom=0.2, 0.5, 1, 2, 4 and edge zoom=0)
      const initialAt1 = assertCullingParity({
        scrollX: 0,
        scrollY: 0,
        zoomValue: 1,
      });
      expect(
        initialAt1.visibleElements.some((e) => e.id === namedFrame.id),
      ).toBe(true);
      expect(
        initialAt1.visibleElements.some((e) => e.id === thickFreedraw.id),
      ).toBe(true);
      expect(
        initialAt1.visibleElements.some((e) => e.id === arrowWithHead.id),
      ).toBe(true);
      expect(
        initialAt1.visibleElements.some((e) => e.id === arrowNoHead.id),
      ).toBe(false);
      expect(
        initialAt1.visibleElements.some((e) => e.id === zeroStrokeRect.id),
      ).toBe(false);
      expect(
        initialAt1.visibleElements.some((e) => e.id === infStrokeRect.id),
      ).toBe(false);

      for (const vp of [
        { scrollX: 0, scrollY: 0, zoomValue: 0.2 },
        { scrollX: -120, scrollY: -80, zoomValue: 0.5 },
        { scrollX: -300, scrollY: -150, zoomValue: 1 },
        { scrollX: 0, scrollY: 0, zoomValue: 2 },
        { scrollX: -50, scrollY: -200, zoomValue: 4 },
        { scrollX: 0, scrollY: 0, zoomValue: 0 }, // edge zoom === 0 (must not poison cache!)
        { scrollX: 0, scrollY: 0, zoomValue: 1 },
      ]) {
        assertCullingParity(vp);
      }

      // 1b. Unversioned in-place mutations (version > 0 unchanged) across pan/zoom frames
      const liveUnver = scene.getNonDeletedElement(
        unversionedEl.id,
      )! as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const liveFd = scene.getNonDeletedElement(thickFreedraw.id)! as Mutable<
        NonDeleted<ExcalidrawFreeDrawElement>
      >;
      const liveArrowNoHead = scene.getNonDeletedElement(
        arrowNoHead.id,
      )! as Mutable<NonDeleted<ExcalidrawArrowElement>>;

      // Mutate x/y/width/height/angle/strokeWidth/startArrowhead/points WITHOUT changing version or versionNonce
      liveUnver.x = 2_400;
      liveUnver.y = 1_800;
      liveUnver.width = 160;
      liveUnver.height = 120;
      liveUnver.angle = 0.7 as Radians;
      liveFd.strokeWidth = 1;
      liveFd.points = [
        pointFrom<LocalPoint>(0, 0),
        pointFrom<LocalPoint>(10, 20),
      ];
      liveArrowNoHead.startArrowhead = "arrow";
      assertCullingParity({ scrollX: -10, scrollY: 0, zoomValue: 1 });
      assertCullingParity({ scrollX: 0, scrollY: 0, zoomValue: 1 });

      // 1c. version === 0 in-place mutation at SAME viewport (after triggerUpdate) and across pan
      const liveV0 = scene.getNonDeletedElement(v0El.id)! as Mutable<
        NonDeleted<ExcalidrawRectangleElement>
      >;
      expect(liveV0.version).toBe(0);
      liveV0.x = 3_000;
      scene.triggerUpdate();
      const afterV0Out = assertCullingParity({
        scrollX: 0,
        scrollY: 0,
        zoomValue: 1,
      });
      expect(afterV0Out.visibleElements.some((e) => e.id === liveV0.id)).toBe(
        false,
      );
      liveV0.x = 240;
      scene.triggerUpdate();
      const afterV0In = assertCullingParity({
        scrollX: 0,
        scrollY: 0,
        zoomValue: 1,
      });
      expect(afterV0In.visibleElements.some((e) => e.id === liveV0.id)).toBe(
        true,
      );

      // 1d. Undo/Redo reverting version with new versionNonce
      const liveUndo = scene.getNonDeletedElement(undoEl.id)! as Mutable<
        NonDeleted<ExcalidrawRectangleElement>
      >;
      const initialUndoVersion = liveUndo.version;
      liveUndo.x = 2_600;
      liveUndo.version = initialUndoVersion + 1;
      liveUndo.versionNonce = ++nonce;
      scene.triggerUpdate();
      const afterForward = assertCullingParity({
        scrollX: 0,
        scrollY: 0,
        zoomValue: 1,
      });
      expect(
        afterForward.visibleElements.some((e) => e.id === liveUndo.id),
      ).toBe(false);
      // Undo reverts version back to initialUndoVersion with a fresh versionNonce
      liveUndo.x = 380;
      liveUndo.version = initialUndoVersion;
      liveUndo.versionNonce = ++nonce;
      scene.triggerUpdate();
      const afterUndo = assertCullingParity({
        scrollX: 0,
        scrollY: 0,
        zoomValue: 1,
      });
      expect(afterUndo.visibleElements.some((e) => e.id === liveUndo.id)).toBe(
        true,
      );

      // 1e. External deps: arrow moves -> pulls bound text in/out; bound text grows -> pulls arrow in/out
      const liveDepArrow = scene.getNonDeletedElement(depArrow.id)! as Mutable<
        NonDeleted<ExcalidrawArrowElement>
      >;
      const liveDepTxt = scene.getNonDeletedElement(depTxt.id)! as Mutable<
        NonDeleted<ExcalidrawTextElementWithContainer>
      >;

      // Pull arrow into viewport -> bound text enters viewport even though bound text version is untouched
      liveDepArrow.x = 200;
      liveDepArrow.version += 1;
      liveDepArrow.versionNonce = ++nonce;
      scene.triggerUpdate();
      const afterArrowPullIn = assertCullingParity({
        scrollX: 0,
        scrollY: 0,
        zoomValue: 1,
      });
      expect(
        afterArrowPullIn.visibleElements.some((e) => e.id === liveDepTxt.id),
      ).toBe(true);

      // Move arrow just offscreen right (x=900, no arrowheads -> offscreen) and grow bound text width to reach into viewport
      liveDepArrow.x = 900;
      liveDepArrow.endArrowhead = null;
      liveDepArrow.version += 1;
      liveDepArrow.versionNonce = ++nonce;
      scene.triggerUpdate();
      const arrowOffscreen = assertCullingParity({
        scrollX: 0,
        scrollY: 0,
        zoomValue: 1,
      });
      expect(
        arrowOffscreen.visibleElements.some((e) => e.id === liveDepArrow.id),
      ).toBe(false);

      // Growing bound text width pulls depArrow's bounds back into [0..800] (depArrow version untouched!)
      liveDepTxt.width = 600;
      liveDepTxt.version += 1;
      liveDepTxt.versionNonce = ++nonce;
      scene.triggerUpdate();
      const arrowPulledByTxt = assertCullingParity({
        scrollX: 0,
        scrollY: 0,
        zoomValue: 1,
      });
      expect(
        arrowPulledByTxt.visibleElements.some((e) => e.id === liveDepArrow.id),
      ).toBe(true);

      // 1f. In-place rect <-> arrow morph, boundElements gain/loss, containerId switch
      const liveMorphC = scene.getNonDeletedElement(
        morphContainer.id,
      )! as Mutable<NonDeletedExcalidrawElement>;
      const liveSwapA = scene.getNonDeletedElement(swapArrowA.id)! as Mutable<
        NonDeleted<ExcalidrawArrowElement>
      >;
      const liveSwapTxt = scene.getNonDeletedElement(swapTxt.id)! as Mutable<
        NonDeleted<ExcalidrawTextElementWithContainer>
      >;

      const morphArrowPatch: Partial<Mutable<ExcalidrawArrowElement>> = {
        type: "arrow",
        x: 2_200,
        y: 2_200,
        width: 300,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(300, 0)],
        startBinding: null,
        endBinding: null,
        startArrowhead: null,
        endArrowhead: "arrow",
        elbowed: false,
      };
      Object.assign(liveMorphC, morphArrowPatch);
      liveMorphC.version += 1;
      liveMorphC.versionNonce = ++nonce;
      scene.triggerUpdate();
      // Verify same-viewport AND across pan frames (Shot #3 5-state depKind tracks non-arrow -> arrow morphs at same viewport too)
      assertCullingParity({ scrollX: 0, scrollY: 0, zoomValue: 1 });
      assertCullingParity({ scrollX: -20, scrollY: 0, zoomValue: 1 });
      assertCullingParity({ scrollX: 0, scrollY: 0, zoomValue: 1 });

      // Morph back to rectangle
      const morphRectPatch: Partial<Mutable<ExcalidrawRectangleElement>> = {
        type: "rectangle",
        x: 100,
        y: 420,
        width: 100,
        height: 60,
      };
      Object.assign(liveMorphC, morphRectPatch);
      Reflect.deleteProperty(liveMorphC, "points");
      Reflect.deleteProperty(liveMorphC, "startBinding");
      Reflect.deleteProperty(liveMorphC, "endBinding");
      Reflect.deleteProperty(liveMorphC, "startArrowhead");
      Reflect.deleteProperty(liveMorphC, "endArrowhead");
      Reflect.deleteProperty(liveMorphC, "elbowed");
      liveMorphC.version += 1;
      liveMorphC.versionNonce = ++nonce;
      scene.triggerUpdate();
      assertCullingParity({ scrollX: 0, scrollY: 0, zoomValue: 1 });
      assertCullingParity({ scrollX: -10, scrollY: 0, zoomValue: 1 });
      assertCullingParity({ scrollX: 0, scrollY: 0, zoomValue: 1 });

      // boundElements gain/loss + containerId switch
      liveSwapA.boundElements = [{ id: liveSwapTxt.id, type: "text" }];
      liveSwapA.version += 1;
      liveSwapA.versionNonce = ++nonce;
      scene.triggerUpdate();
      assertCullingParity({ scrollX: 0, scrollY: 0, zoomValue: 1 });

      liveSwapTxt.containerId = swapArrowB.id;
      liveSwapTxt.version += 1;
      liveSwapTxt.versionNonce = ++nonce;
      liveSwapA.boundElements = null;
      liveSwapA.version += 1;
      liveSwapA.versionNonce = ++nonce;
      scene.triggerUpdate();
      const afterSwap = assertCullingParity({
        scrollX: 0,
        scrollY: 0,
        zoomValue: 1,
      });
      expect(
        afterSwap.visibleElements.some((e) => e.id === liveSwapTxt.id),
      ).toBe(true);

      // 1g. getVisibleElementsWithRenderOffsets: revision invalidation on in-place mutation while staying visible,
      //     offset enter/leave, and frameToHighlight reordering
      const hostFrame = newFrameElement({
        x: 40,
        y: 40,
        width: 260,
        height: 200,
        name: "Host Frame",
        seed: 22_030,
        version: 1,
        versionNonce: 22_030,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      hostFrame.id = "s22a-off-frame";
      const onScreenA = makeS22Rect("s22a-off-a", 60, 60, 60, 40, 22_031);
      const offScreenB = makeS22Rect("s22a-off-b", 1_500, 100, 60, 40, 22_032);
      const offScene = new Scene(
        syncInvalidIndices([hostFrame, onScreenA, offScreenB]),
        { skipValidation: true },
      );
      const offRenderer = new Renderer(offScene);
      const liveOffA = offScene.getNonDeletedElement(onScreenA.id)! as Mutable<
        NonDeleted<ExcalidrawRectangleElement>
      >;
      const liveOffB = offScene.getNonDeletedElement(offScreenB.id)!;
      const liveHostFrame = offScene.getNonDeletedElement(
        hostFrame.id,
      )! as NonDeleted<ExcalidrawFrameElement>;

      const baseOffState = createAppState({
        width: VP_W,
        height: VP_H,
        scrollX: 0,
        scrollY: 0,
        zoom: { value: 1 as NormalizedZoomValue },
      });
      const r1 = offRenderer.getRenderableElements({
        zoom: baseOffState.zoom,
        offsetLeft: 0,
        offsetTop: 0,
        scrollX: 0,
        scrollY: 0,
        width: VP_W,
        height: VP_H,
        editingTextElement: null,
        newElement: null,
        selectedElements: [],
        selectedElementsAreBeingDragged: false,
        frameToHighlight: null,
      });

      // With offset -140, onScreenA at x=60 moves visually to [-80..-20] (leaves viewport)
      const offsets: ElementRenderOffsets = new Map([
        [liveOffA.id, { x: -140, y: 0 }],
      ]);
      const visWithOff1 = offRenderer.getVisibleElementsWithRenderOffsets(
        r1.visibleElements,
        r1.elementsMap,
        baseOffState,
        offsets,
      );
      expect(visWithOff1.some((e) => e.id === liveOffA.id)).toBe(false);

      // Mutate liveOffA in place from x=60 -> x=400 (STILL document-visible, so r2.visibleElements is same array ref,
      // but viewportVisibilityRevision MUST bump so getVisibleElementsWithRenderOffsets re-evaluates and brings it back!)
      liveOffA.x = 400;
      liveOffA.version += 1;
      liveOffA.versionNonce = ++nonce;
      offScene.triggerUpdate();
      const r2 = offRenderer.getRenderableElements({
        zoom: baseOffState.zoom,
        offsetLeft: 0,
        offsetTop: 0,
        scrollX: 0,
        scrollY: 0,
        width: VP_W,
        height: VP_H,
        editingTextElement: null,
        newElement: null,
        selectedElements: [],
        selectedElementsAreBeingDragged: false,
        frameToHighlight: null,
      });
      const visWithOff2 = offRenderer.getVisibleElementsWithRenderOffsets(
        r2.visibleElements,
        r2.elementsMap,
        baseOffState,
        offsets,
      );
      expect(visWithOff2.some((e) => e.id === liveOffA.id)).toBe(true);

      // Render offsets bring offScreenB INTO viewport + frameToHighlight reorders selected element right before frame (Excalidraw frame-child z-order)
      const enterAndHighlightState = createAppState({
        width: VP_W,
        height: VP_H,
        scrollX: 0,
        scrollY: 0,
        zoom: { value: 1 as NormalizedZoomValue },
        selectedElementIds: { [liveOffB.id]: true },
        selectedElementsAreBeingDragged: true,
        frameToHighlight: liveHostFrame,
      });
      const enterOffsets: ElementRenderOffsets = new Map([
        [liveOffB.id, { x: -1_350, y: 0 }],
      ]);
      const visReordered = offRenderer.getVisibleElementsWithRenderOffsets(
        r2.visibleElements,
        r2.elementsMap,
        enterAndHighlightState,
        enterOffsets,
      );
      const reorderedIds = visReordered.map((e) => e.id);
      expect(reorderedIds).toEqual([
        liveOffB.id,
        liveHostFrame.id,
        liveOffA.id,
      ]);

      // 1h. renderer.destroy(canvas) followed by fresh getRenderableElements works accurately
      const dummyCanvas = document.createElement("canvas");
      renderer.destroy(dummyCanvas);
      assertCullingParity({ scrollX: 0, scrollY: 0, zoomValue: 1 });
      assertCullingParity({ scrollX: -200, scrollY: -100, zoomValue: 0.5 });
    });

    it("(b) Drawable curve bounds, getMinMaxXYFromCurvePathOps, in-place points invalidation, and #39 outline arrowhead canvasBackgroundColor key parity", () => {
      // 1. getMinMaxXYFromCurvePathOps edge cases: empty ops & move-only ops (with and without transformXY)
      expect(getMinMaxXYFromCurvePathOps([])).toEqual([0, 0, 0, 0]);
      const moveOnlyOps: Op[] = [{ op: "move", data: [15, -25] }];
      expect(getMinMaxXYFromCurvePathOps(moveOnlyOps)).toEqual([
        15, -25, 15, -25,
      ]);
      expect(
        getMinMaxXYFromCurvePathOps(moveOnlyOps, (p) =>
          pointFrom<GlobalPoint>(p[0] + 100, p[1] - 50),
        ),
      ).toEqual([115, -75, 115, -75]);

      // 2. Curved arrow, straight line, elbow arrow, single-point line, rotated line repeated-call stability
      const curvedArrow = newArrowElement({
        type: "arrow",
        x: 120,
        y: 80,
        width: 240,
        height: 110,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(110, -85),
          pointFrom<LocalPoint>(240, 110),
        ],
        roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
        endArrowhead: "arrow",
        elbowed: false,
        seed: 22_100,
        version: 1,
        versionNonce: 22_100,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      curvedArrow.id = "s22b-curved";

      const straightLine = newLinearElement({
        type: "line",
        x: 50,
        y: 220,
        width: 180,
        height: 60,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(180, 60)],
        roundness: null,
        seed: 22_101,
        version: 1,
        versionNonce: 22_101,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
      straightLine.id = "s22b-straight";

      const elbowArrow = newArrowElement({
        type: "arrow",
        x: 300,
        y: 160,
        width: 140,
        height: 100,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(140, 0),
          pointFrom<LocalPoint>(140, 100),
        ],
        elbowed: true,
        endArrowhead: "arrow",
        seed: 22_102,
        version: 1,
        versionNonce: 22_102,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawElbowArrowElement>>;
      elbowArrow.id = "s22b-elbow";

      const singlePointLine = newLinearElement({
        type: "line",
        x: 75,
        y: 40,
        width: 0,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0)],
        roundness: null,
        seed: 22_103,
        version: 1,
        versionNonce: 22_103,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
      singlePointLine.id = "s22b-single-pt";

      const rotatedLine = newLinearElement({
        type: "line",
        x: 200,
        y: 300,
        width: 200,
        height: 90,
        angle: 0.7 as Radians,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(100, -60),
          pointFrom<LocalPoint>(200, 90),
        ],
        roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
        seed: 22_104,
        version: 1,
        versionNonce: 22_104,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
      rotatedLine.id = "s22b-rotated";

      const linearList = [
        curvedArrow,
        straightLine,
        elbowArrow,
        singlePointLine,
        rotatedLine,
      ];
      const map: ElementsMap = arrayToMap(linearList);

      for (const el of linearList) {
        const c1 = getElementAbsoluteCoords(el, map);
        const c2 = LinearElementEditor.getElementAbsoluteCoords(el, map);
        const c3 = getElementAbsoluteCoords(el, map);
        expect(c2).toEqual(c1);
        expect(c3).toEqual(c1);

        const b1 = ElementBounds.getBounds(el, map);
        const b2 = ElementBounds.getBounds(el, map);
        expect(b2).toEqual(b1);
      }

      // 3. mutateElement changing points & roundness (straight -> curved -> straight) matches fresh clone bit-for-bit
      const nextCurvedPoints: readonly LocalPoint[] = [
        pointFrom<LocalPoint>(0, 0),
        pointFrom<LocalPoint>(90, -140),
        pointFrom<LocalPoint>(260, 40),
      ];
      mutateElement(straightLine, map, {
        points: nextCurvedPoints,
        width: 260,
        height: 180,
        roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
      });
      const cloneCurved = { ...straightLine, points: [...nextCurvedPoints] };
      const cloneCurvedMap: ElementsMap = new Map([
        [cloneCurved.id, cloneCurved],
      ]);
      expect(getElementAbsoluteCoords(straightLine, map)).toEqual(
        getElementAbsoluteCoords(cloneCurved, cloneCurvedMap),
      );
      expect(ElementBounds.getBounds(straightLine, map)).toEqual(
        ElementBounds.getBounds(cloneCurved, cloneCurvedMap),
      );

      // 4. In-place points mutation (without mutateElement) followed by ElementBounds.getBounds (invalidates ShapeCache)
      const inPlacePoints: readonly LocalPoint[] = [
        pointFrom<LocalPoint>(0, 0),
        pointFrom<LocalPoint>(140, 220),
        pointFrom<LocalPoint>(380, -60),
      ];
      curvedArrow.points = inPlacePoints;
      const cloneInPlace = { ...curvedArrow, points: [...inPlacePoints] };
      const cloneInPlaceMap: ElementsMap = new Map([
        [cloneInPlace.id, cloneInPlace],
      ]);
      const updatedBounds = ElementBounds.getBounds(curvedArrow, map);
      const updatedCoords = getElementAbsoluteCoords(curvedArrow, map);
      expect(updatedBounds).toEqual(
        ElementBounds.getBounds(cloneInPlace, cloneInPlaceMap),
      );
      expect(updatedCoords).toEqual(
        getElementAbsoluteCoords(cloneInPlace, cloneInPlaceMap),
      );

      // 5. All 5 #39 outline arrowheads: canvasBackgroundColor key parity even with getElementAbsoluteCoords interleaved
      const outlineArrowheads: readonly Arrowhead[] = [
        "circle_outline",
        "triangle_outline",
        "diamond_outline",
        "cardinality_zero_or_one",
        "cardinality_zero_or_many",
      ];
      const cfgWhite = {
        isExporting: false,
        theme: THEME.LIGHT,
        canvasBackgroundColor: "#ffffff",
        embedsValidationStatus: new Map(),
      };
      const cfgCustom = {
        isExporting: false,
        theme: THEME.LIGHT,
        canvasBackgroundColor: "#123456",
        embedsValidationStatus: new Map(),
      };

      outlineArrowheads.forEach((head, idx) => {
        for (const endPos of ["end", "start"] as const) {
          const arrow = newArrowElement({
            type: "arrow",
            x: 100 + idx * 40,
            y: 120,
            width: 200,
            height: 70,
            points: [
              pointFrom<LocalPoint>(0, 0),
              pointFrom<LocalPoint>(100, -50),
              pointFrom<LocalPoint>(200, 70),
            ],
            roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
            startArrowhead: endPos === "start" ? head : null,
            endArrowhead: endPos === "end" ? head : null,
            elbowed: false,
            seed: 22_150 + idx * 2 + (endPos === "start" ? 1 : 0),
            version: 1,
            versionNonce: 22_150 + idx * 2 + (endPos === "start" ? 1 : 0),
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
          arrow.id = `s22b-outline-${head}-${endPos}`;
          const arrowMap: ElementsMap = new Map([[arrow.id, arrow]]);

          const shapeWhite = ShapeCache.generateElementShape(arrow, cfgWhite);
          const coordsWhite = getElementAbsoluteCoords(arrow, arrowMap);
          // Interleaved getElementAbsoluteCoords MUST NOT clobber the #ffffff ShapeCache entry
          expect(ShapeCache.generateElementShape(arrow, cfgWhite)).toBe(
            shapeWhite,
          );

          // Switching canvasBackgroundColor to "#123456" MUST regenerate a distinct shape using "#123456"
          const shapeCustom = ShapeCache.generateElementShape(arrow, cfgCustom);
          expect(shapeCustom).not.toBe(shapeWhite);
          expect(
            shapeCustom.some((drawable) => drawable.options.fill === "#123456"),
          ).toBe(true);

          // Interleaved getElementAbsoluteCoords again: coords stay bit-exact & cache key remains "#123456"
          const coordsCustom = getElementAbsoluteCoords(arrow, arrowMap);
          expect(coordsCustom).toEqual(coordsWhite);
          expect(ShapeCache.get(arrow, THEME.LIGHT, "#123456")).toBe(
            shapeCustom,
          );
          expect(ShapeCache.get(arrow, THEME.LIGHT, "#ffffff")).toBeUndefined();
        }
      });
    });

    it("(c) FreeDraw local bounds cache & ElementBounds isBoundToContainer contract parity", () => {
      const bruteForceFreeDrawCoords = (
        el: ExcalidrawFreeDrawElement,
      ): [number, number, number, number, number, number] => {
        const [minX, minY, maxX, maxY] = getBoundsFromPoints(el.points);
        const x1 = minX + el.x;
        const y1 = minY + el.y;
        const x2 = maxX + el.x;
        const y2 = maxY + el.y;
        return [x1, y1, x2, y2, (x1 + x2) / 2, (y1 + y2) / 2];
      };

      const bruteForceFreeDrawBounds = (
        el: ExcalidrawFreeDrawElement,
      ): [number, number, number, number] => {
        if (el.points.length === 0) {
          return [el.x, el.y, el.x, el.y];
        }
        const [minX, minY, maxX, maxY] = getBoundsFromPoints(el.points);
        if (el.angle === 0) {
          return [minX + el.x, minY + el.y, maxX + el.x, maxY + el.y];
        }
        const localCenter = pointFrom<LocalPoint>(
          (minX + maxX) / 2,
          (minY + maxY) / 2,
        );
        const [rMinX, rMinY, rMaxX, rMaxY] = getBoundsFromPoints(
          el.points.map(([px, py]) =>
            pointRotateRads(
              pointFrom<LocalPoint>(px, py),
              localCenter,
              el.angle,
            ),
          ),
        );
        return [rMinX + el.x, rMinY + el.y, rMaxX + el.x, rMaxY + el.y];
      };

      let nonce = 750_000;
      const makePoints = (count: number): LocalPoint[] => {
        const pts: LocalPoint[] = [];
        for (let i = 0; i < count; i++) {
          pts.push(
            pointFrom<LocalPoint>(
              i * 3.25 - 20,
              Math.sin(i * 0.25) * 45 + i * 0.6,
            ),
          );
        }
        return pts;
      };

      // 1. Multi-point unrotated & rotated freedraw strokes
      for (const angle of [0 as Radians, 0.65 as Radians]) {
        const pts = makePoints(80);
        const fd = newFreeDrawElement({
          type: "freedraw",
          x: 150,
          y: 220,
          width: 260,
          height: 120,
          angle,
          points: pts,
          pressures: [],
          simulatePressure: true,
          seed: angle === 0 ? 22_200 : 22_201,
          version: 1,
          versionNonce: angle === 0 ? 22_200 : 22_201,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawFreeDrawElement>>;
        fd.id = angle === 0 ? "s22c-fd-0" : "s22c-fd-rot";
        const fdMap: ElementsMap = new Map([[fd.id, fd]]);

        // Repeated static hits
        const expectedInitCoords = bruteForceFreeDrawCoords(fd);
        const expectedInitBounds = bruteForceFreeDrawBounds(fd);
        for (let k = 0; k < 5; k++) {
          expect(getElementAbsoluteCoords(fd, fdMap)).toEqual(
            expectedInitCoords,
          );
          expect(ElementBounds.getBounds(fd, fdMap)).toEqual(
            expectedInitBounds,
          );
        }

        // Pure (x, y) drag translations (20 fractional steps -> zero cumulative drift)
        for (let step = 0; step < 20; step++) {
          fd.x += 13.37;
          fd.y -= 7.89;
          fd.version += 1;
          fd.versionNonce = ++nonce;
          expect(getElementAbsoluteCoords(fd, fdMap)).toEqual(
            bruteForceFreeDrawCoords(fd),
          );
          expect(ElementBounds.getBounds(fd, fdMap)).toEqual(
            bruteForceFreeDrawBounds(fd),
          );
        }

        // Live points.push(...) in-place growth (both without version bump and with version bump)
        const mutablePts = fd.points as Mutable<LocalPoint>[];
        mutablePts.push(
          pointFrom<LocalPoint>(420, -180) as Mutable<LocalPoint>,
        );
        expect(getElementAbsoluteCoords(fd, fdMap)).toEqual(
          bruteForceFreeDrawCoords(fd),
        );
        expect(ElementBounds.getBounds(fd, fdMap)).toEqual(
          bruteForceFreeDrawBounds(fd),
        );

        mutablePts.push(
          pointFrom<LocalPoint>(-160, 310) as Mutable<LocalPoint>,
        );
        fd.version += 1;
        fd.versionNonce = ++nonce;
        expect(getElementAbsoluteCoords(fd, fdMap)).toEqual(
          bruteForceFreeDrawCoords(fd),
        );
        expect(ElementBounds.getBounds(fd, fdMap)).toEqual(
          bruteForceFreeDrawBounds(fd),
        );

        // In-place coordinate mutation of FIRST (unversioned), MIDDLE (version-bumped),
        // and LAST (unversioned) point — aligns interior mutation with ElementBounds contract
        mutablePts[0] = pointFrom<LocalPoint>(
          -320,
          -240,
        ) as Mutable<LocalPoint>;
        expect(getElementAbsoluteCoords(fd, fdMap)).toEqual(
          bruteForceFreeDrawCoords(fd),
        );

        const midIdx = mutablePts.length >> 1;
        mutablePts[midIdx] = pointFrom<LocalPoint>(
          600,
          450,
        ) as Mutable<LocalPoint>;
        fd.version += 1;
        fd.versionNonce = ++nonce;
        expect(getElementAbsoluteCoords(fd, fdMap)).toEqual(
          bruteForceFreeDrawCoords(fd),
        );

        mutablePts[mutablePts.length - 1] = pointFrom<LocalPoint>(
          -410,
          520,
        ) as Mutable<LocalPoint>;
        expect(getElementAbsoluteCoords(fd, fdMap)).toEqual(
          bruteForceFreeDrawCoords(fd),
        );

        // Mutate inner tuple elements in-place on first/last (unversioned) & middle (version-bumped)
        mutablePts[0][0] = -500;
        mutablePts[midIdx][1] = 700;
        mutablePts[mutablePts.length - 1][0] = 750;
        expect(getElementAbsoluteCoords(fd, fdMap)).toEqual(
          bruteForceFreeDrawCoords(fd),
        );
        fd.version += 1;
        fd.versionNonce = ++nonce;
        expect(getElementAbsoluteCoords(fd, fdMap)).toEqual(
          bruteForceFreeDrawCoords(fd),
        );
        // Updating width/height alongside in-place point edit invalidates ElementBounds Tier-2 translation cache too
        fd.width = 1250;
        fd.height = 940;
        expect(ElementBounds.getBounds(fd, fdMap)).toEqual(
          bruteForceFreeDrawBounds(fd),
        );

        // points array replacement
        fd.points = [
          pointFrom<LocalPoint>(-10, -20),
          pointFrom<LocalPoint>(30, 40),
          pointFrom<LocalPoint>(90, -5),
        ];
        fd.version += 1;
        fd.versionNonce = ++nonce;
        expect(getElementAbsoluteCoords(fd, fdMap)).toEqual(
          bruteForceFreeDrawCoords(fd),
        );
        expect(ElementBounds.getBounds(fd, fdMap)).toEqual(
          bruteForceFreeDrawBounds(fd),
        );
      }

      // 2. version === 0 in-place x/y & points mutations
      {
        const fdV0 = newFreeDrawElement({
          type: "freedraw",
          x: 40,
          y: 50,
          width: 60,
          height: 30,
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(60, 30)],
          pressures: [],
          simulatePressure: true,
          seed: 22_210,
          version: 1,
          versionNonce: 22_210,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawFreeDrawElement>>;
        fdV0.id = "s22c-fd-v0";
        fdV0.version = 0;
        fdV0.versionNonce = 0;
        const v0Map: ElementsMap = new Map([[fdV0.id, fdV0]]);

        expect(getElementAbsoluteCoords(fdV0, v0Map)).toEqual(
          bruteForceFreeDrawCoords(fdV0),
        );
        fdV0.x = 320;
        fdV0.y = -80;
        (fdV0.points as Mutable<LocalPoint>[]).push(
          pointFrom<LocalPoint>(180, -90) as Mutable<LocalPoint>,
        );
        expect(getElementAbsoluteCoords(fdV0, v0Map)).toEqual(
          bruteForceFreeDrawCoords(fdV0),
        );
        expect(ElementBounds.getBounds(fdV0, v0Map)).toEqual(
          bruteForceFreeDrawBounds(fdV0),
        );
      }

      // 3. Empty points: []
      {
        const fdEmpty = newFreeDrawElement({
          type: "freedraw",
          x: 77,
          y: -33,
          width: 0,
          height: 0,
          points: [],
          pressures: [],
          simulatePressure: true,
          seed: 22_211,
          version: 1,
          versionNonce: 22_211,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawFreeDrawElement>>;
        fdEmpty.id = "s22c-fd-empty";
        const emptyMap: ElementsMap = new Map([[fdEmpty.id, fdEmpty]]);
        expect(getElementAbsoluteCoords(fdEmpty, emptyMap)).toEqual([
          77, -33, 77, -33, 77, -33,
        ]);
        expect(ElementBounds.getBounds(fdEmpty, emptyMap)).toEqual([
          77, -33, 77, -33,
        ]);
      }

      // 4. ElementBounds isBoundToContainer contract: bound text on arrow tracks container move immediately
      {
        const arrow = newArrowElement({
          type: "arrow",
          x: 100,
          y: 120,
          width: 240,
          height: 0,
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(240, 0)],
          endArrowhead: "arrow",
          elbowed: false,
          boundElements: [{ id: "s22c-bt", type: "text" }],
          seed: 22_220,
          version: 1,
          versionNonce: 22_220,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
        arrow.id = "s22c-arrow";

        const bt = newTextElement({
          x: 180,
          y: 108,
          text: "ArrowBound",
          originalText: "ArrowBound",
          containerId: arrow.id,
          fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
          fontSize: 16,
          seed: 22_221,
          version: 1,
          versionNonce: 22_221,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
        bt.id = "s22c-bt";
        bt.width = 84;
        bt.height = 24;

        const map: ElementsMap = new Map<string, NonDeletedExcalidrawElement>([
          [arrow.id, arrow],
          [bt.id, bt],
        ]);

        const boundsBefore = ElementBounds.getBounds(bt, map);
        // Move arrow WITHOUT bumping boundText version or versionNonce
        arrow.x += 400;
        arrow.y -= 250;
        arrow.version += 1;
        arrow.versionNonce = ++nonce;
        const boundsAfter = ElementBounds.getBounds(bt, map);

        expect(boundsAfter[0]).toBeCloseTo(boundsBefore[0] + 400, 6);
        expect(boundsAfter[1]).toBeCloseTo(boundsBefore[1] - 250, 6);
        expect(boundsAfter[2]).toBeCloseTo(boundsBefore[2] + 400, 6);
        expect(boundsAfter[3]).toBeCloseTo(boundsBefore[3] - 250, 6);
      }

      // 5. FreeDraw local bounds cache poisoning defenses (unversioned move + versioned interior edit,
      //    x/y = NaN, and version = NaN)
      {
        const pts1: Mutable<LocalPoint>[] = [
          pointFrom<LocalPoint>(0, 0) as Mutable<LocalPoint>,
          pointFrom<LocalPoint>(50, 10) as Mutable<LocalPoint>,
          pointFrom<LocalPoint>(100, 0) as Mutable<LocalPoint>,
        ];
        const fdMoveEdit = newFreeDrawElement({
          type: "freedraw",
          x: 10,
          y: 10,
          width: 100,
          height: 10,
          points: pts1,
          pressures: [],
          simulatePressure: true,
          seed: 22_230,
          version: 1,
          versionNonce: 22_230,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawFreeDrawElement>>;
        fdMoveEdit.id = "s22c-fd-move-edit";
        const moveEditMap: ElementsMap = new Map([[fdMoveEdit.id, fdMoveEdit]]);

        expect(getElementAbsoluteCoords(fdMoveEdit, moveEditMap)).toEqual(
          bruteForceFreeDrawCoords(fdMoveEdit),
        );
        // Unversioned (x, y) move must update cached (x, y) or miss Tier 1 so a
        // subsequent versioned interior edit at the new (x, y) cannot falsely hit Tier 2
        fdMoveEdit.x = 20;
        expect(getElementAbsoluteCoords(fdMoveEdit, moveEditMap)).toEqual(
          bruteForceFreeDrawCoords(fdMoveEdit),
        );
        pts1[1] = pointFrom<LocalPoint>(50, 999) as Mutable<LocalPoint>;
        fdMoveEdit.version = 2;
        fdMoveEdit.versionNonce = ++nonce;
        expect(getElementAbsoluteCoords(fdMoveEdit, moveEditMap)).toEqual(
          bruteForceFreeDrawCoords(fdMoveEdit),
        );
        // Repeated call at version 2 must remain unpoisoned
        expect(getElementAbsoluteCoords(fdMoveEdit, moveEditMap)).toEqual(
          bruteForceFreeDrawCoords(fdMoveEdit),
        );

        // x: NaN must not trigger Tier-2 (NaN !== NaN) and poison cached version
        const ptsNanXY: Mutable<LocalPoint>[] = [
          pointFrom<LocalPoint>(0, 0) as Mutable<LocalPoint>,
          pointFrom<LocalPoint>(50, 10) as Mutable<LocalPoint>,
          pointFrom<LocalPoint>(100, 0) as Mutable<LocalPoint>,
        ];
        const fdNanXY = newFreeDrawElement({
          type: "freedraw",
          x: 10,
          y: 10,
          width: 100,
          height: 10,
          points: ptsNanXY,
          pressures: [],
          simulatePressure: true,
          seed: 22_231,
          version: 1,
          versionNonce: 22_231,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawFreeDrawElement>>;
        fdNanXY.id = "s22c-fd-nan-xy";
        fdNanXY.x = Number.NaN;
        const nanXYMap: ElementsMap = new Map([[fdNanXY.id, fdNanXY]]);
        getElementAbsoluteCoords(fdNanXY, nanXYMap);
        ptsNanXY[1] = pointFrom<LocalPoint>(50, 999) as Mutable<LocalPoint>;
        fdNanXY.version = 2;
        fdNanXY.versionNonce = ++nonce;
        const nanXYCoords = getElementAbsoluteCoords(fdNanXY, nanXYMap);
        expect(Number.isNaN(nanXYCoords[0])).toBe(true);
        expect(nanXYCoords[1]).toBe(10);
        expect(nanXYCoords[3]).toBe(1009);
        fdNanXY.x = 10;
        expect(getElementAbsoluteCoords(fdNanXY, nanXYMap)).toEqual(
          bruteForceFreeDrawCoords(fdNanXY),
        );

        // version: NaN must always recompute (never bypass into Tier 2)
        const ptsNanVer: Mutable<LocalPoint>[] = [
          pointFrom<LocalPoint>(0, 0) as Mutable<LocalPoint>,
          pointFrom<LocalPoint>(50, 10) as Mutable<LocalPoint>,
          pointFrom<LocalPoint>(100, 0) as Mutable<LocalPoint>,
        ];
        const fdNanVer = newFreeDrawElement({
          type: "freedraw",
          x: 10,
          y: 10,
          width: 100,
          height: 10,
          points: ptsNanVer,
          pressures: [],
          simulatePressure: true,
          seed: 22_232,
          version: 1,
          versionNonce: 22_232,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawFreeDrawElement>>;
        fdNanVer.id = "s22c-fd-nan-ver";
        fdNanVer.version = Number.NaN;
        const nanVerMap: ElementsMap = new Map([[fdNanVer.id, fdNanVer]]);
        expect(getElementAbsoluteCoords(fdNanVer, nanVerMap)).toEqual(
          bruteForceFreeDrawCoords(fdNanVer),
        );
        fdNanVer.x = 50;
        ptsNanVer[1] = pointFrom<LocalPoint>(50, 777) as Mutable<LocalPoint>;
        expect(getElementAbsoluteCoords(fdNanVer, nanVerMap)).toEqual(
          bruteForceFreeDrawCoords(fdNanVer),
        );
      }
    });

    it("(d) renderElement / drawElementFromCanvas inline coords parity across all element types, clipping, rotation/scale, shouldSnap, and DPR 1 & 2", () => {
      type Matrix6 = [number, number, number, number, number, number];
      type RecordedDrawImage = {
        dx: number;
        dy: number;
        dw: number;
        dh: number;
        matrix: Matrix6;
      };
      type RecordedClip = {
        fillRule: string | undefined;
        rects: [number, number, number, number][];
      };

      const createRecordingContext = () => {
        let a = 1;
        let b = 0;
        let c = 0;
        let d = 1;
        let e = 0;
        let f = 0;
        let globalAlpha = 1;
        let imageSmoothingEnabled = true;
        const stack: number[] = [];
        let pendingRects: [number, number, number, number][] = [];
        const drawImages: RecordedDrawImage[] = [];
        const setTransforms: Matrix6[] = [];
        const clips: RecordedClip[] = [];

        const ctxObj = {
          get globalAlpha() {
            return globalAlpha;
          },
          set globalAlpha(v: number) {
            globalAlpha = v;
          },
          get imageSmoothingEnabled() {
            return imageSmoothingEnabled;
          },
          set imageSmoothingEnabled(v: boolean) {
            imageSmoothingEnabled = v;
          },
          fillStyle: "#000000",
          strokeStyle: "#000000",
          lineWidth: 1,
          lineJoin: "round",
          lineCap: "round",
          font: "16px sans-serif",
          textAlign: "left",
          textBaseline: "alphabetic",
          save() {
            stack.push(
              a,
              b,
              c,
              d,
              e,
              f,
              globalAlpha,
              imageSmoothingEnabled ? 1 : 0,
            );
          },
          restore() {
            if (stack.length >= 8) {
              imageSmoothingEnabled = stack.pop() === 1;
              globalAlpha = stack.pop()!;
              f = stack.pop()!;
              e = stack.pop()!;
              d = stack.pop()!;
              c = stack.pop()!;
              b = stack.pop()!;
              a = stack.pop()!;
            }
          },
          scale(sx: number, sy: number) {
            a *= sx;
            b *= sx;
            c *= sy;
            d *= sy;
          },
          translate(tx: number, ty: number) {
            e += a * tx + c * ty;
            f += b * tx + d * ty;
          },
          rotate(rad: number) {
            const cos = Math.cos(rad);
            const sin = Math.sin(rad);
            const na = a * cos + c * sin;
            const nb = b * cos + d * sin;
            const nc = c * cos - a * sin;
            const nd = d * cos - b * sin;
            a = na;
            b = nb;
            c = nc;
            d = nd;
          },
          getTransform(): DOMMatrix {
            return { a, b, c, d, e, f } as DOMMatrix;
          },
          setTransform(
            aOrMatrix: number | DOMMatrix2DInit,
            bArg?: number,
            cArg?: number,
            dArg?: number,
            eArg?: number,
            fArg?: number,
          ) {
            if (typeof aOrMatrix === "number") {
              a = aOrMatrix;
              b = bArg ?? 0;
              c = cArg ?? 0;
              d = dArg ?? 1;
              e = eArg ?? 0;
              f = fArg ?? 0;
            } else {
              a = aOrMatrix.a ?? 1;
              b = aOrMatrix.b ?? 0;
              c = aOrMatrix.c ?? 0;
              d = aOrMatrix.d ?? 1;
              e = aOrMatrix.e ?? 0;
              f = aOrMatrix.f ?? 0;
            }
            setTransforms.push([a, b, c, d, e, f]);
          },
          drawImage(
            _image: CanvasImageSource,
            dx: number,
            dy: number,
            dw?: number,
            dh?: number,
          ) {
            drawImages.push({
              dx,
              dy,
              dw: dw ?? 0,
              dh: dh ?? 0,
              matrix: [a, b, c, d, e, f],
            });
          },
          beginPath() {
            pendingRects = [];
          },
          rect(x: number, y: number, w: number, h: number) {
            pendingRects.push([x, y, w, h]);
          },
          roundRect() {},
          clip(fillRule?: CanvasFillRule) {
            clips.push({ fillRule, rects: [...pendingRects] });
          },
          stroke() {},
          closePath() {},
          strokeRect() {},
          fillRect() {},
          fillText() {},
        };

        return {
          context: ctxObj as unknown as CanvasRenderingContext2D,
          reset(baseScale: number, zoomVal: number) {
            a = baseScale * zoomVal;
            b = 0;
            c = 0;
            d = baseScale * zoomVal;
            e = 0;
            f = 0;
            globalAlpha = 1;
            imageSmoothingEnabled = true;
            stack.length = 0;
            pendingRects = [];
            drawImages.length = 0;
            setTransforms.length = 0;
            clips.length = 0;
          },
          getState: () => ({
            matrix: [a, b, c, d, e, f] as Matrix6,
            stackDepth: stack.length,
            drawImages: [...drawImages],
            setTransforms: [...setTransforms],
            clips: [...clips],
          }),
        };
      };

      const refCanvasPadding = (el: ExcalidrawElement): number => {
        switch (el.type) {
          case "freedraw":
            return el.strokeWidth * 12;
          case "text":
            return el.fontSize / 2;
          case "arrow":
            return el.startArrowhead || el.endArrowhead ? 40 : 20;
          default:
            return 20;
        }
      };

      // Build all required element varieties
      const rectPlain = makeS22Rect("s22d-rect", 40.25, 55.5, 110, 70, 22_300);
      const rectRot = makeS22Rect("s22d-rect-rot", 200, 50, 100, 60, 22_301, {
        angle: 0.4 as Radians,
      });
      const rectRightAngle = makeS22Rect(
        "s22d-rect-90",
        350,
        50,
        90,
        60,
        22_302,
        { angle: (Math.PI / 2) as Radians },
      );

      const diamond = newElement({
        type: "diamond",
        x: 50,
        y: 160,
        width: 100,
        height: 80,
        seed: 22_303,
        version: 1,
        versionNonce: 22_303,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawDiamondElement>>;
      diamond.id = "s22d-diamond";

      const ellipse = newElement({
        type: "ellipse",
        x: 190,
        y: 160,
        width: 110,
        height: 70,
        seed: 22_304,
        version: 1,
        versionNonce: 22_304,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawEllipseElement>>;
      ellipse.id = "s22d-ellipse";

      const sticky = newStickyNoteElement({
        type: "stickynote",
        x: 340,
        y: 150,
        width: 140,
        height: 140,
        seed: 22_305,
        version: 1,
        versionNonce: 22_305,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawStickyNoteElement>>;
      sticky.id = "s22d-sticky";

      const unboundTxt = newTextElement({
        x: 50,
        y: 280,
        text: "Unbound",
        originalText: "Unbound",
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 18,
        seed: 22_306,
        version: 1,
        versionNonce: 22_306,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      unboundTxt.id = "s22d-txt-unbound";
      unboundTxt.width = 80;
      unboundTxt.height = 24;

      const hostRectUnrot = makeS22Rect(
        "s22d-host-unrot",
        180.5,
        270.25,
        130,
        70,
        22_307,
        { boundElements: [{ id: "s22d-bt-unrot", type: "text" }] },
      );
      const btUnrot = newTextElement({
        x: 205.5,
        y: 295.25,
        text: "BoxLabel",
        originalText: "BoxLabel",
        containerId: hostRectUnrot.id,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 16,
        seed: 22_308,
        version: 1,
        versionNonce: 22_308,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      btUnrot.id = "s22d-bt-unrot";
      btUnrot.width = 76;
      btUnrot.height = 20;

      const hostRectRot = makeS22Rect(
        "s22d-host-rot",
        360,
        310,
        130,
        70,
        22_309,
        {
          angle: 0.35 as Radians,
          boundElements: [{ id: "s22d-bt-rot", type: "text" }],
        },
      );
      const btRot = newTextElement({
        x: 385,
        y: 335,
        text: "RotLabel",
        originalText: "RotLabel",
        containerId: hostRectRot.id,
        angle: 0.35 as Radians,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 16,
        seed: 22_310,
        version: 1,
        versionNonce: 22_310,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      btRot.id = "s22d-bt-rot";
      btRot.width = 74;
      btRot.height = 20;

      const arrowNoTxt = newArrowElement({
        type: "arrow",
        x: 40,
        y: 390,
        width: 180,
        height: 60,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(90, -35),
          pointFrom<LocalPoint>(180, 60),
        ],
        roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
        endArrowhead: "arrow",
        elbowed: false,
        seed: 22_311,
        version: 1,
        versionNonce: 22_311,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arrowNoTxt.id = "s22d-arrow-plain";

      const arrowWithTxt = newArrowElement({
        type: "arrow",
        x: 260,
        y: 410,
        width: 210,
        height: 55,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(105, -40),
          pointFrom<LocalPoint>(210, 55),
        ],
        roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
        endArrowhead: "arrow",
        elbowed: false,
        boundElements: [{ id: "s22d-bt-arrow", type: "text" }],
        seed: 22_312,
        version: 1,
        versionNonce: 22_312,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arrowWithTxt.id = "s22d-arrow-bt";

      const btArrow = newTextElement({
        x: 330,
        y: 395,
        text: "ArrowTxt",
        originalText: "ArrowTxt",
        containerId: arrowWithTxt.id,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 16,
        seed: 22_313,
        version: 1,
        versionNonce: 22_313,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      btArrow.id = "s22d-bt-arrow";
      btArrow.width = 72;
      btArrow.height = 22;

      const freedraw = newFreeDrawElement({
        type: "freedraw",
        x: 50,
        y: 490,
        width: 120,
        height: 40,
        strokeWidth: 4,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(40, 35),
          pointFrom<LocalPoint>(80, -10),
          pointFrom<LocalPoint>(120, 25),
        ],
        pressures: [],
        simulatePressure: true,
        seed: 22_314,
        version: 1,
        versionNonce: 22_314,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFreeDrawElement>>;
      freedraw.id = "s22d-fd";

      const imgFileId = toBrandedType<FileId>("s22d-img-file");
      const flippedImg = newImageElement({
        type: "image",
        x: 520,
        y: 120,
        width: 140,
        height: 90,
        angle: 0.25 as Radians,
        scale: [-1, 1],
        status: "saved",
        fileId: imgFileId,
        seed: 22_315,
        version: 1,
        versionNonce: 22_315,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawImageElement>>;
      flippedImg.id = "s22d-img-flipped";

      const allElements = [
        rectPlain,
        rectRot,
        rectRightAngle,
        diamond,
        ellipse,
        sticky,
        unboundTxt,
        hostRectUnrot,
        btUnrot,
        hostRectRot,
        btRot,
        arrowNoTxt,
        arrowWithTxt,
        btArrow,
        freedraw,
        flippedImg,
      ];
      const scene = new Scene(syncInvalidIndices(allElements), {
        skipValidation: true,
      });
      const allMap = scene.getNonDeletedElementsMap();
      const elementsMap = toBrandedType<RenderableElementsMap>(allMap);
      const liveElements = scene.getNonDeletedElements();

      const hostCanvas = document.createElement("canvas");
      hostCanvas.width = 800;
      hostCanvas.height = 600;
      const ownerDoc = hostCanvas.ownerDocument;
      const ownerWin = ownerDoc.defaultView!;
      const rc = rough.canvas(hostCanvas);

      const mockImg = new ownerWin.Image();
      Object.defineProperty(mockImg, "naturalWidth", { value: 200 });
      Object.defineProperty(mockImg, "naturalHeight", { value: 120 });
      const imageCache: StaticCanvasRenderConfig["imageCache"] = new Map([
        [imgFileId, { image: mockImg, mimeType: IMAGE_MIME_TYPES.png }],
      ]);

      const recorder = createRecordingContext();
      const SNAP_TIE_BIAS = 1e-6;

      const matrixConfigs: readonly {
        scale: number;
        shouldCacheIgnoreZoom: boolean;
        zoomValue: NormalizedZoomValue;
        scrollX: number;
        scrollY: number;
      }[] = [
        {
          scale: 1,
          shouldCacheIgnoreZoom: false,
          zoomValue: 1 as NormalizedZoomValue,
          scrollX: -17.35,
          scrollY: 23.6,
        },
        {
          scale: 2,
          shouldCacheIgnoreZoom: false,
          zoomValue: 1 as NormalizedZoomValue,
          scrollX: -17.35,
          scrollY: 23.6,
        },
        {
          scale: 1,
          shouldCacheIgnoreZoom: true,
          zoomValue: 1.5 as NormalizedZoomValue,
          scrollX: 11.25,
          scrollY: -19.75,
        },
        {
          scale: 2,
          shouldCacheIgnoreZoom: true,
          zoomValue: 1.5 as NormalizedZoomValue,
          scrollX: 11.25,
          scrollY: -19.75,
        },
      ];

      for (const cfg of matrixConfigs) {
        const renderConfig: StaticCanvasRenderConfig = {
          canvasBackgroundColor: "#ffffff",
          scale: cfg.scale,
          renderEnvironment: {
            document: ownerDoc,
            createCanvas: () => ownerDoc.createElement("canvas"),
            createImage: () => new ownerWin.Image(),
          },
          imageCache,
          renderGrid: false,
          isExporting: false,
          embedsValidationStatus: new Map(),
          elementsPendingErasure: new Set(),
          pendingFlowchartNodes: null,
          theme: THEME.LIGHT,
        };
        const appState = createAppState({
          width: 800,
          height: 600,
          scrollX: cfg.scrollX,
          scrollY: cfg.scrollY,
          zoom: { value: cfg.zoomValue },
          shouldCacheIgnoreZoom: cfg.shouldCacheIgnoreZoom,
        });

        for (const el of liveElements) {
          // Warm cache once at this config, then test steady-state blit
          recorder.reset(cfg.scale, cfg.zoomValue);
          renderElement(
            el,
            elementsMap,
            allMap,
            rc,
            recorder.context,
            renderConfig,
            appState,
          );

          recorder.reset(cfg.scale, cfg.zoomValue);
          renderElement(
            el,
            elementsMap,
            allMap,
            rc,
            recorder.context,
            renderConfig,
            appState,
          );
          const recorded = recorder.getState();

          // Context stack & base transform MUST be cleanly restored after every element
          const baseScale = cfg.scale * cfg.zoomValue;
          expect(recorded.stackDepth).toBe(0);
          expect(recorded.matrix).toEqual([baseScale, 0, 0, baseScale, 0, 0]);
          expect(recorded.drawImages).toHaveLength(1);

          const cached = elementWithCanvasCache.get(el)!;
          expect(cached).toBeDefined();
          const expectedDrawW = cached.canvas.width / cached.scale;
          const expectedDrawH = cached.canvas.height / cached.scale;
          const blit = recorded.drawImages[0];
          expect(blit.dw).toBe(expectedDrawW);
          expect(blit.dh).toBe(expectedDrawH);

          // Reference coordinate & snapping oracle
          const dpr = cfg.scale;
          const padding = refCanvasPadding(el);
          const [x1, y1, x2, y2] = getElementAbsoluteCoords(el, allMap);
          const boundText =
            el.type === "arrow" ? getBoundTextElement(el, allMap) : null;
          const shouldSnap =
            !cfg.shouldCacheIgnoreZoom &&
            (!el.angle || isRightAngleRads(el.angle));
          const hasNonIdentityScale =
            el.type === "image" && (el.scale[0] !== 1 || el.scale[1] !== 1);

          // Verify even-odd clip hole for arrow with bound text
          if (boundText) {
            expect(recorded.clips).toHaveLength(1);
            expect(recorded.clips[0].fillRule).toBe("evenodd");
            expect(recorded.clips[0].rects).toHaveLength(2);
            const [, , , , btCx, btCy] = getElementAbsoluteCoords(
              boundText,
              allMap,
            );
            const expectedHole: [number, number, number, number] = [
              (btCx - boundText.width / 2 - BOUND_TEXT_PADDING + cfg.scrollX) *
                dpr,
              (btCy - boundText.height / 2 - BOUND_TEXT_PADDING + cfg.scrollY) *
                dpr,
              (boundText.width + BOUND_TEXT_PADDING * 2) * dpr,
              (boundText.height + BOUND_TEXT_PADDING * 2) * dpr,
            ];
            expect(recorded.clips[0].rects[1]).toEqual(expectedHole);
            const expectedOuterHalf =
              Math.max(distance(x1, x2), distance(y1, y2)) * dpr + padding * 10;
            const cx = ((x1 + x2) / 2 + cfg.scrollX) * dpr;
            const cy = ((y1 + y2) / 2 + cfg.scrollY) * dpr;
            expect(recorded.clips[0].rects[0]).toEqual([
              cx - expectedOuterHalf,
              cy - expectedOuterHalf,
              expectedOuterHalf * 2,
              expectedOuterHalf * 2,
            ]);
          } else {
            expect(recorded.clips).toHaveLength(0);
          }

          if (
            el.angle === 0 &&
            !hasNonIdentityScale &&
            !boundText &&
            shouldSnap
          ) {
            // Fast-path snapped blit: drawImage at (0, 0) with exact snapped transform, then restored
            expect(blit.dx).toBe(0);
            expect(blit.dy).toBe(0);
            expect(recorded.setTransforms).toHaveLength(2);
            const a = cfg.zoomValue;
            const d = cfg.zoomValue;
            const container = isTextElement(el)
              ? getContainerElement(el, allMap)
              : null;
            const anchor = container && !container.angle ? container : el;
            let expectedE: number;
            let expectedF: number;
            if (anchor === el) {
              const anchorX = (x1 + cfg.scrollX) * dpr - padding;
              const anchorY = (y1 + cfg.scrollY) * dpr - padding;
              expectedE = Math.round(a * anchorX);
              expectedF = Math.round(d * anchorY);
            } else {
              const [ax, ay] = getElementAbsoluteCoords(anchor, allMap);
              const anchorPad = refCanvasPadding(anchor);
              const anchorX = (ax + cfg.scrollX) * dpr - anchorPad;
              const anchorY = (ay + cfg.scrollY) * dpr - anchorPad;
              const dx = (x1 - ax) * dpr + anchorPad - padding;
              const dy = (y1 - ay) * dpr + anchorPad - padding;
              expectedE =
                Math.round(a * anchorX) + Math.round(a * dx + SNAP_TIE_BIAS);
              expectedF =
                Math.round(d * anchorY) + Math.round(d * dy + SNAP_TIE_BIAS);
            }
            expect(blit.matrix).toEqual([a, 0, 0, d, expectedE, expectedF]);
          } else if (
            el.angle === 0 &&
            !hasNonIdentityScale &&
            !boundText &&
            !shouldSnap &&
            dpr === 1
          ) {
            // Unsnapped DPR=1 fast path: direct drawImage(drawX, drawY) without setTransform
            expect(recorded.setTransforms).toHaveLength(0);
            expect(blit.dx).toBe(x1 + cfg.scrollX - padding);
            expect(blit.dy).toBe(y1 + cfg.scrollY - padding);
          } else if (!shouldSnap) {
            // General unsnapped path (rotated / flipped / boundText / DPR=2)
            expect(recorded.setTransforms).toHaveLength(0);
            expect(blit.dx).toBe((x1 + cfg.scrollX) * dpr - padding);
            expect(blit.dy).toBe((y1 + cfg.scrollY) * dpr - padding);
            if (hasNonIdentityScale) {
              // Verify scale(-1, 1) flipped the determinant negative
              const det =
                blit.matrix[0] * blit.matrix[3] -
                blit.matrix[1] * blit.matrix[2];
              expect(det).toBeLessThan(0);
            }
          } else {
            // General snapped path (right-angle rotated or arrow with boundText when shouldSnap=true)
            expect(blit.dx).toBe(0);
            expect(blit.dy).toBe(0);
            expect(recorded.setTransforms).toHaveLength(1);
            expect(Number.isInteger(blit.matrix[4])).toBe(true);
            expect(Number.isInteger(blit.matrix[5])).toBe(true);
          }
        }
      }
    });
  });

  describe("Suite 23: Perf Shot #4 — StaticScene resolved-frame clip batching, unclipped link icons, exception safety, renderOverrides, drag backdrop, and strokeGrid parity", () => {
    type RecordedClipRect = {
      x: number;
      y: number;
      w: number;
      h: number;
      r: number;
    };

    type RecordedDrawImage = {
      source: CanvasImageSource;
      activeClip: RecordedClipRect | null;
      dx: number;
      dy: number;
      dw: number;
      dh: number;
      matrix: readonly [number, number, number, number, number, number];
    };

    type RecordedGridSegment = {
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      strokeStyle: string;
      lineWidth: number;
      dashKey: string;
    };

    type SavedRecorderState = {
      a: number;
      b: number;
      c: number;
      d: number;
      e: number;
      f: number;
      clip: RecordedClipRect | null;
      strokeStyle: string;
      fillStyle: string;
      lineWidth: number;
      lineDash: readonly number[];
      globalAlpha: number;
      globalCompositeOperation: GlobalCompositeOperation;
      imageSmoothingEnabled: boolean;
    };

    const createStaticSceneRecorder = (
      ownerDoc: Document,
      pixelWidth: number,
      pixelHeight: number,
      opts?: {
        scaleFactor?: number;
        onDrawImage?: (source: CanvasImageSource) => void;
      },
    ) => {
      const canvas = ownerDoc.createElement("canvas");
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;

      const scaleFactor = opts?.scaleFactor ?? 1;
      let a = 1;
      let b = 0;
      let c = 0;
      let d = 1;
      let e = 0;
      let f = 0;
      let activeClip: RecordedClipRect | null = null;
      let pendingClip: RecordedClipRect | null = null;
      let strokeStyle = "#000000";
      let fillStyle = "#000000";
      let lineWidth = 1;
      let lineDash: readonly number[] = [];
      let globalAlpha = 1;
      let globalCompositeOperation: GlobalCompositeOperation = "source-over";
      let imageSmoothingEnabled = true;
      let curX = 0;
      let curY = 0;
      const pendingSegs: Array<[number, number, number, number]> = [];
      const stack: SavedRecorderState[] = [];

      let saveCount = 0;
      let restoreCount = 0;
      let clipCount = 0;
      let strokeCount = 0;
      const drawImages: RecordedDrawImage[] = [];
      const strokedSegments: RecordedGridSegment[] = [];
      const clipEvents: RecordedClipRect[] = [];

      const toSceneClip = (
        x: number,
        y: number,
        w: number,
        h: number,
        r: number,
      ): RecordedClipRect => ({
        x: (a * x + e) / scaleFactor,
        y: (d * y + f) / scaleFactor,
        w: (a * w) / scaleFactor,
        h: (d * h) / scaleFactor,
        r: (a * r) / scaleFactor,
      });

      const ctxImpl = {
        canvas,
        get strokeStyle() {
          return strokeStyle;
        },
        set strokeStyle(v: string) {
          strokeStyle = String(v);
        },
        get fillStyle() {
          return fillStyle;
        },
        set fillStyle(v: string) {
          fillStyle = String(v);
        },
        get lineWidth() {
          return lineWidth;
        },
        set lineWidth(v: number) {
          lineWidth = v;
        },
        get globalAlpha() {
          return globalAlpha;
        },
        set globalAlpha(v: number) {
          globalAlpha = v;
        },
        get globalCompositeOperation() {
          return globalCompositeOperation;
        },
        set globalCompositeOperation(v: GlobalCompositeOperation) {
          globalCompositeOperation = v;
        },
        get imageSmoothingEnabled() {
          return imageSmoothingEnabled;
        },
        set imageSmoothingEnabled(v: boolean) {
          imageSmoothingEnabled = v;
        },
        font: "16px sans-serif",
        textAlign: "left" as CanvasTextAlign,
        textBaseline: "alphabetic" as CanvasTextBaseline,
        lineCap: "butt" as CanvasLineCap,
        lineJoin: "miter" as CanvasLineJoin,
        save() {
          saveCount++;
          stack.push({
            a,
            b,
            c,
            d,
            e,
            f,
            clip: activeClip ? { ...activeClip } : null,
            strokeStyle,
            fillStyle,
            lineWidth,
            lineDash: lineDash.slice(),
            globalAlpha,
            globalCompositeOperation,
            imageSmoothingEnabled,
          });
        },
        restore() {
          restoreCount++;
          const prev = stack.pop();
          if (prev) {
            a = prev.a;
            b = prev.b;
            c = prev.c;
            d = prev.d;
            e = prev.e;
            f = prev.f;
            activeClip = prev.clip;
            strokeStyle = prev.strokeStyle;
            fillStyle = prev.fillStyle;
            lineWidth = prev.lineWidth;
            lineDash = prev.lineDash;
            globalAlpha = prev.globalAlpha;
            globalCompositeOperation = prev.globalCompositeOperation;
            imageSmoothingEnabled = prev.imageSmoothingEnabled;
          }
        },
        setTransform(
          na: number,
          nb: number,
          nc: number,
          nd: number,
          ne: number,
          nf: number,
        ) {
          a = na;
          b = nb;
          c = nc;
          d = nd;
          e = ne;
          f = nf;
        },
        resetTransform() {
          a = 1;
          b = 0;
          c = 0;
          d = 1;
          e = 0;
          f = 0;
        },
        getTransform() {
          return { a, b, c, d, e, f } as DOMMatrix;
        },
        translate(tx: number, ty: number) {
          e += a * tx + c * ty;
          f += b * tx + d * ty;
        },
        scale(sx: number, sy: number) {
          a *= sx;
          b *= sx;
          c *= sy;
          d *= sy;
        },
        rotate(angle: number) {
          const cos = Math.cos(angle);
          const sin = Math.sin(angle);
          const na = a * cos + c * sin;
          const nb = b * cos + d * sin;
          const nc = c * cos - a * sin;
          const nd = d * cos - b * sin;
          a = na;
          b = nb;
          c = nc;
          d = nd;
        },
        transform(
          m11: number,
          m12: number,
          m21: number,
          m22: number,
          dx: number,
          dy: number,
        ) {
          const na = a * m11 + c * m12;
          const nb = b * m11 + d * m12;
          const nc = a * m21 + c * m22;
          const nd = b * m21 + d * m22;
          const ne = a * dx + c * dy + e;
          const nf = b * dx + d * dy + f;
          a = na;
          b = nb;
          c = nc;
          d = nd;
          e = ne;
          f = nf;
        },
        beginPath() {
          pendingSegs.length = 0;
          pendingClip = null;
        },
        closePath() {},
        moveTo(x: number, y: number) {
          curX = x;
          curY = y;
        },
        lineTo(x: number, y: number) {
          pendingSegs.push([curX, curY, x, y]);
          curX = x;
          curY = y;
        },
        rect(x: number, y: number, w: number, h: number) {
          pendingClip = toSceneClip(x, y, w, h, 0);
        },
        roundRect(
          x: number,
          y: number,
          w: number,
          h: number,
          radii?: number | DOMPointInit | Iterable<number | DOMPointInit>,
        ) {
          const r = typeof radii === "number" ? radii : 0;
          pendingClip = toSceneClip(x, y, w, h, r);
        },
        clip() {
          clipCount++;
          if (pendingClip) {
            activeClip = { ...pendingClip };
            clipEvents.push({ ...pendingClip });
          }
        },
        setLineDash(segments: number[]) {
          lineDash = segments.length > 0 ? segments.slice() : [];
        },
        getLineDash() {
          return lineDash.slice();
        },
        stroke() {
          strokeCount++;
          const dashKey =
            lineDash.length > 0
              ? lineDash.map((n) => n.toFixed(6)).join(",")
              : "";
          for (let i = 0; i < pendingSegs.length; i++) {
            const [x1, y1, x2, y2] = pendingSegs[i];
            strokedSegments.push({
              x1,
              y1,
              x2,
              y2,
              strokeStyle,
              lineWidth,
              dashKey,
            });
          }
        },
        fill() {},
        fillRect() {},
        strokeRect() {},
        clearRect() {},
        fillText() {},
        strokeText() {},
        measureText(text: string) {
          return { width: text.length * 8 } as TextMetrics;
        },
        arc() {},
        ellipse() {},
        quadraticCurveTo() {},
        bezierCurveTo() {},
        drawImage(
          source: CanvasImageSource,
          dx: number,
          dy: number,
          dw = 0,
          dh = 0,
        ) {
          opts?.onDrawImage?.(source);
          drawImages.push({
            source,
            activeClip: activeClip ? { ...activeClip } : null,
            dx,
            dy,
            dw,
            dh,
            matrix: [a, b, c, d, e, f],
          });
        },
      };

      const context = ctxImpl as unknown as CanvasRenderingContext2D;
      Object.defineProperty(canvas, "getContext", {
        configurable: true,
        value: (type: string) => (type === "2d" ? context : null),
      });

      return {
        canvas,
        context,
        reset() {
          saveCount = 0;
          restoreCount = 0;
          clipCount = 0;
          strokeCount = 0;
          drawImages.length = 0;
          strokedSegments.length = 0;
          clipEvents.length = 0;
          stack.length = 0;
          activeClip = null;
          pendingClip = null;
          pendingSegs.length = 0;
        },
        getState() {
          return {
            saveCount,
            restoreCount,
            clipCount,
            strokeCount,
            stackDepth: stack.length,
            drawImages: drawImages.slice(),
            strokedSegments: strokedSegments.slice(),
            clipEvents: clipEvents.slice(),
          };
        },
      };
    };

    const createDecodedEnv = (
      ownerDoc: Document,
      createCanvasImpl?: () => HTMLCanvasElement,
    ): RenderEnvironment => {
      const ownerWin = ownerDoc.defaultView ?? window;
      return {
        document: ownerDoc,
        createCanvas:
          createCanvasImpl ?? (() => ownerDoc.createElement("canvas")),
        createImage: () => {
          const img = new ownerWin.Image();
          Object.defineProperties(img, {
            complete: { value: true, configurable: true },
            naturalWidth: { value: 16, configurable: true },
          });
          return img;
        },
      };
    };

    const expectClipMatchesFrame = (
      actual: RecordedClipRect | null,
      expected: { x: number; y: number; w: number; h: number; r: number },
    ) => {
      expect(actual).not.toBeNull();
      expect(actual!.x).toBeCloseTo(expected.x, 5);
      expect(actual!.y).toBeCloseTo(expected.y, 5);
      expect(actual!.w).toBeCloseTo(expected.w, 5);
      expect(actual!.h).toBeCloseTo(expected.h, 5);
      expect(actual!.r).toBeCloseTo(expected.r, 5);
    };

    const makeS23Rect = (
      id: string,
      x: number,
      y: number,
      w: number,
      h: number,
      seed: number,
      extra?: Partial<Mutable<ExcalidrawRectangleElement>>,
    ) => {
      const rect = newElement({
        type: "rectangle",
        x,
        y,
        width: w,
        height: h,
        seed,
        version: 1,
        versionNonce: seed,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rect.id = id;
      if (extra) {
        Object.assign(rect, extra);
      }
      return rect;
    };

    it("(a) Resolved-frame clip equivalence: contiguous runs, non-clippable arrows, cross-group children, unclipped link icons, frame renderOverrides, frameToHighlight, and bound text", () => {
      const ownerDoc = document;
      const scrollX = 15;
      const scrollY = -10;
      const zoomValue = 1 as NormalizedZoomValue;
      const expectedRadius = FRAME_STYLE.radius / zoomValue;

      const frameA = newFrameElement({
        x: 20,
        y: 20,
        width: 420,
        height: 300,
        name: "Frame A",
        seed: 23_001,
        version: 1,
        versionNonce: 23_001,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      frameA.id = "s23a-frame-a";

      const frameB = newFrameElement({
        x: 500,
        y: 40,
        width: 240,
        height: 200,
        name: "Frame B",
        seed: 23_002,
        version: 1,
        versionNonce: 23_002,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      frameB.id = "s23a-frame-b";

      const frameC = newFrameElement({
        x: 20,
        y: 360,
        width: 300,
        height: 180,
        name: "Frame C",
        seed: 23_003,
        version: 1,
        versionNonce: 23_003,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      frameC.id = "s23a-frame-c";

      // Companion frame inside cross-group so `isElementInFrame` returns false
      // when `aCrossGroup` is dragged (group contains a frame-like element!)
      const crossGroupId = "s23a-cross-group" as GroupId;
      const groupFrameCompanion = newFrameElement({
        x: 820,
        y: 40,
        width: 120,
        height: 100,
        name: "Grouped Frame",
        groupIds: [crossGroupId],
        seed: 23_004,
        version: 1,
        versionNonce: 23_004,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      groupFrameCompanion.id = "s23a-group-frame";

      // Frame A children (contiguous run with interleaved exceptions)
      const a1 = makeS23Rect("s23a-a1", 40, 40, 60, 40, 23_010, {
        frameId: frameA.id,
      });
      const a2 = makeS23Rect("s23a-a2", 110, 40, 60, 40, 23_011, {
        frameId: frameA.id,
      });
      const aArrow = newArrowElement({
        type: "arrow",
        x: 180,
        y: 60,
        width: 180,
        height: 20,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(180, 20)],
        endArrowhead: "arrow",
        elbowed: false,
        frameId: frameA.id,
        seed: 23_012,
        version: 1,
        versionNonce: 23_012,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      aArrow.id = "s23a-a-arrow";
      const a3 = makeS23Rect("s23a-a3", 40, 100, 60, 40, 23_013, {
        frameId: frameA.id,
      });
      const aCrossGroup = makeS23Rect(
        "s23a-a-cross",
        120,
        100,
        60,
        40,
        23_014,
        {
          frameId: frameA.id,
          groupIds: [crossGroupId],
        },
      );
      const aLinked = makeS23Rect("s23a-a-linked", 200, 100, 60, 40, 23_015, {
        frameId: frameA.id,
        link: "https://example.com",
      });
      const a4 = makeS23Rect("s23a-a4", 280, 100, 60, 40, 23_016, {
        frameId: frameA.id,
      });
      const a5 = makeS23Rect("s23a-a5", 40, 170, 60, 40, 23_017, {
        frameId: frameA.id,
      });

      // Frame B children (frame B will receive elementRenderOverrides offset)
      const b1 = makeS23Rect("s23a-b1", 520, 70, 60, 40, 23_020, {
        frameId: frameB.id,
      });
      const b2 = makeS23Rect("s23a-b2", 600, 70, 60, 40, 23_021, {
        frameId: frameB.id,
      });

      // Frame C child with bound text
      const cBox = makeS23Rect("s23a-c-box", 50, 390, 140, 70, 23_030, {
        frameId: frameC.id,
        boundElements: [{ id: "s23a-c-txt", type: "text" }],
      });
      const cBoundTxt = newTextElement({
        x: 65,
        y: 410,
        text: "ClippedLabel",
        originalText: "ClippedLabel",
        containerId: cBox.id,
        frameId: frameC.id,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 16,
        seed: 23_031,
        version: 1,
        versionNonce: 23_031,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      cBoundTxt.id = "s23a-c-txt";
      cBoundTxt.width = 110;
      cBoundTxt.height = 24;

      // Unframed elements: one straddling Frame A's right edge (so isElementIntersectingFrame === true
      // when dragged with frameToHighlight = frameA), and one completely outside Frame A
      const unframedDragOver = makeS23Rect(
        "s23a-drag-over",
        410,
        190,
        70,
        50,
        23_040,
      );
      const unframedPlain = makeS23Rect(
        "s23a-unframed",
        520,
        380,
        70,
        50,
        23_041,
      );

      const ordered = syncInvalidIndices([
        a1,
        a2,
        aArrow,
        a3,
        aCrossGroup,
        aLinked,
        a4,
        a5,
        frameA,
        b1,
        b2,
        frameB,
        cBox,
        cBoundTxt,
        frameC,
        groupFrameCompanion,
        unframedDragOver,
        unframedPlain,
      ]);
      const elementsMap = toBrandedType<RenderableElementsMap>(
        arrayToMap(ordered),
      );
      const allElementsMap = toBrandedType<NonDeletedSceneElementsMap>(
        arrayToMap(ordered),
      );

      const recorder = createStaticSceneRecorder(ownerDoc, 1000, 600, {
        scaleFactor: 1,
      });
      const rc = rough.canvas(recorder.canvas);
      const renderEnv = createDecodedEnv(ownerDoc);

      const findBlitByElement = (
        draws: readonly RecordedDrawImage[],
        el: NonDeletedExcalidrawElement,
      ) => {
        const cachedCanvas = elementWithCanvasCache.get(el)?.canvas;
        expect(cachedCanvas).toBeDefined();
        return draws.find((d) => d.source === cachedCanvas);
      };

      // --- Pass 1: Steady-state render with elementRenderOverrides on Frame B ---
      const overrides: ElementRenderOverrides = new Map([
        [frameB.id, { offset: { x: 40, y: -25 } }],
      ]);
      const steadyConfig: StaticCanvasRenderConfig = {
        canvasBackgroundColor: "#ffffff",
        scale: 1,
        renderEnvironment: renderEnv,
        imageCache: new Map(),
        renderGrid: false,
        isExporting: false,
        embedsValidationStatus: new Map(),
        elementsPendingErasure: new Set(),
        pendingFlowchartNodes: null,
        theme: THEME.LIGHT,
        elementRenderOverrides: overrides,
      };
      const steadyState = createAppState({
        width: 1000,
        height: 600,
        scrollX,
        scrollY,
        zoom: { value: zoomValue },
        frameRendering: {
          enabled: true,
          clip: true,
          outline: true,
          name: true,
        },
      });

      StaticScene.renderStaticScene({
        canvas: recorder.canvas,
        rc,
        elementsMap,
        allElementsMap,
        visibleElements: ordered,
        scale: 1,
        appState: steadyState,
        renderConfig: steadyConfig,
      });

      const pass1 = recorder.getState();
      expect(pass1.saveCount).toBe(pass1.restoreCount);
      expect(pass1.stackDepth).toBe(0);

      const frameAClip = {
        x: frameA.x + scrollX,
        y: frameA.y + scrollY,
        w: frameA.width,
        h: frameA.height,
        r: expectedRadius,
      };
      const frameBOffsetClip = {
        x: frameB.x + 40 + scrollX,
        y: frameB.y - 25 + scrollY,
        w: frameB.width,
        h: frameB.height,
        r: expectedRadius,
      };
      const frameCClip = {
        x: frameC.x + scrollX,
        y: frameC.y + scrollY,
        w: frameC.width,
        h: frameC.height,
        r: expectedRadius,
      };

      // Normal contiguous Frame A children are clipped to Frame A
      for (const child of [a1, a2, a3, aCrossGroup, aLinked, a4, a5]) {
        const blit = findBlitByElement(pass1.drawImages, child);
        expect(blit).toBeDefined();
        expectClipMatchesFrame(blit!.activeClip, frameAClip);
      }

      // Non-clippable arrow with frameId === frameA.id MUST draw UNCLIPPED!
      const arrowBlit = findBlitByElement(pass1.drawImages, aArrow);
      expect(arrowBlit).toBeDefined();
      expect(arrowBlit!.activeClip).toBeNull();

      // Link icon on aLinked MUST draw immediately AFTER aLinked and UNCLIPPED (activeClip === null),
      // while a4 immediately after it is clipped to Frame A!
      const linkedIdx = pass1.drawImages.findIndex(
        (d) => d.source === elementWithCanvasCache.get(aLinked)?.canvas,
      );
      const a4Idx = pass1.drawImages.findIndex(
        (d) => d.source === elementWithCanvasCache.get(a4)?.canvas,
      );
      expect(linkedIdx).toBeGreaterThanOrEqual(0);
      expect(a4Idx).toBe(linkedIdx + 2);
      const linkIconDraw = pass1.drawImages[linkedIdx + 1];
      expect(linkIconDraw.activeClip).toBeNull();
      expectClipMatchesFrame(pass1.drawImages[a4Idx].activeClip, frameAClip);

      // Frame B children clipped at Frame B's offset position (+40, -25)
      for (const child of [b1, b2]) {
        const blit = findBlitByElement(pass1.drawImages, child);
        expect(blit).toBeDefined();
        expectClipMatchesFrame(blit!.activeClip, frameBOffsetClip);
      }

      // Frame C container + bound text both clipped to Frame C
      const cBoxBlit = findBlitByElement(pass1.drawImages, cBox);
      const cTxtBlit = findBlitByElement(pass1.drawImages, cBoundTxt);
      expect(cBoxBlit).toBeDefined();
      expect(cTxtBlit).toBeDefined();
      expectClipMatchesFrame(cBoxBlit!.activeClip, frameCClip);
      expectClipMatchesFrame(cTxtBlit!.activeClip, frameCClip);

      // Unframed elements unclipped
      expect(
        findBlitByElement(pass1.drawImages, unframedDragOver)!.activeClip,
      ).toBeNull();
      expect(
        findBlitByElement(pass1.drawImages, unframedPlain)!.activeClip,
      ).toBeNull();

      // --- Pass 2: Drag pass — cross-group child unclipped, highlighted unframed child clipped ---
      recorder.reset();
      const dragConfig: StaticCanvasRenderConfig = {
        ...steadyConfig,
        elementRenderOverrides: undefined,
      };
      const dragState = createAppState({
        width: 1000,
        height: 600,
        scrollX,
        scrollY,
        zoom: { value: zoomValue },
        selectedElementIds: {
          [aCrossGroup.id]: true,
          [unframedDragOver.id]: true,
        },
        selectedElementsAreBeingDragged: true,
        frameToHighlight: frameA,
        frameRendering: {
          enabled: true,
          clip: true,
          outline: true,
          name: true,
        },
      });

      StaticScene.renderStaticScene({
        canvas: recorder.canvas,
        rc,
        elementsMap,
        allElementsMap,
        visibleElements: ordered,
        scale: 1,
        appState: dragState,
        renderConfig: dragConfig,
      });

      const pass2 = recorder.getState();
      expect(pass2.saveCount).toBe(pass2.restoreCount);
      expect(pass2.stackDepth).toBe(0);

      // Cross-group child has frameId === frameA.id, yet shouldApplyFrameClip === false
      // because its group contains a frame-like element -> MUST draw UNCLIPPED!
      expect(
        findBlitByElement(pass2.drawImages, aCrossGroup)!.activeClip,
      ).toBeNull();
      // Neighboring Frame A children before & after it remain clipped to Frame A
      expectClipMatchesFrame(
        findBlitByElement(pass2.drawImages, a3)!.activeClip,
        frameAClip,
      );
      expectClipMatchesFrame(
        findBlitByElement(pass2.drawImages, aLinked)!.activeClip,
        frameAClip,
      );
      // Unframed element being dragged over frameToHighlight = frameA IS clipped to Frame A,
      // while unselected unframed sibling remains unclipped!
      expectClipMatchesFrame(
        findBlitByElement(pass2.drawImages, unframedDragOver)!.activeClip,
        frameAClip,
      );
      expect(
        findBlitByElement(pass2.drawImages, unframedPlain)!.activeClip,
      ).toBeNull();

      // Pass 3: Phantom / stale-clone `frameToHighlight` must NOT leak into
      // unselected children's clip or opacity via 1-slot frame cache!
      {
        const phantomFrame = newFrameElement({
          x: 20,
          y: 20,
          width: 260,
          height: 160,
          opacity: 30,
          name: "Phantom Frame",
          seed: 23_080,
          version: 1,
          versionNonce: 23_080,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
        phantomFrame.id = "s23a-phantom-frame";

        // Straddles phantomFrame's right edge (20+260=280) so shouldApplyFrameClip
        // returns true and populates the 1-slot cachedTargetFrame with phantomFrame.
        const draggedIntoPhantom = makeS23Rect(
          "s23a-dragged-phantom",
          240,
          50,
          80,
          50,
          23_081,
        );
        const unselectedOrphanChild = makeS23Rect(
          "s23a-orphan-child",
          160,
          50,
          80,
          50,
          23_082,
          { frameId: phantomFrame.id, opacity: 100 },
        );
        // Deliberately omit `phantomFrame` from elementsMap
        const phantomOrdered = syncInvalidIndices([
          draggedIntoPhantom,
          unselectedOrphanChild,
        ]);
        const phantomMap = toBrandedType<RenderableElementsMap>(
          arrayToMap(phantomOrdered),
        );
        const phantomAllMap = toBrandedType<NonDeletedSceneElementsMap>(
          arrayToMap(phantomOrdered),
        );
        const phantomRec = createStaticSceneRecorder(ownerDoc, 600, 400, {
          scaleFactor: 1,
        });
        const phantomAlphaBySource = new Map<CanvasImageSource, number>();
        const origDrawImg = phantomRec.context.drawImage.bind(
          phantomRec.context,
        );
        phantomRec.context.drawImage = ((
          img: CanvasImageSource,
          ...rest: number[]
        ) => {
          phantomAlphaBySource.set(img, phantomRec.context.globalAlpha);
          (origDrawImg as (...args: unknown[]) => void)(img, ...rest);
        }) as CanvasRenderingContext2D["drawImage"];

        StaticScene.renderStaticScene({
          canvas: phantomRec.canvas,
          rc: rough.canvas(phantomRec.canvas),
          elementsMap: phantomMap,
          allElementsMap: phantomAllMap,
          visibleElements: phantomOrdered,
          scale: 1,
          appState: createAppState({
            width: 600,
            height: 400,
            scrollX: 0,
            scrollY: 0,
            zoom: { value: zoomValue },
            selectedElementIds: { [draggedIntoPhantom.id]: true },
            selectedElementsAreBeingDragged: true,
            frameToHighlight: phantomFrame,
            frameRendering: {
              enabled: true,
              clip: true,
              outline: true,
              name: true,
            },
          }),
          renderConfig: {
            canvasBackgroundColor: "#ffffff",
            scale: 1,
            renderEnvironment: renderEnv,
            imageCache: new Map(),
            renderGrid: false,
            isExporting: false,
            embedsValidationStatus: new Map(),
            elementsPendingErasure: new Set(),
            pendingFlowchartNodes: null,
            theme: THEME.LIGHT,
          },
        });
        const pState = phantomRec.getState();
        expect(pState.saveCount).toBe(pState.restoreCount);
        expect(pState.stackDepth).toBe(0);
        // Dragged element clips to frameToHighlight; unselected orphan child must stay UNCLIPPED and opacity=1
        expectClipMatchesFrame(
          findBlitByElement(pState.drawImages, draggedIntoPhantom)!.activeClip,
          {
            x: phantomFrame.x,
            y: phantomFrame.y,
            w: phantomFrame.width,
            h: phantomFrame.height,
            r: expectedRadius,
          },
        );
        expect(
          findBlitByElement(pState.drawImages, unselectedOrphanChild)!
            .activeClip,
        ).toBeNull();
        const orphanCanvas = elementWithCanvasCache.get(
          unselectedOrphanChild,
        )!.canvas;
        expect(phantomAlphaBySource.get(orphanCanvas)).toBe(1);

        // Stale-clone `frameToHighlight`: live frame in elementsMap has different rect & opacity=100
        const liveFrame = newFrameElement({
          x: 200,
          y: 120,
          width: 300,
          height: 180,
          opacity: 100,
          name: "Live Frame",
          seed: 23_085,
          version: 2,
          versionNonce: 23_085,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
        liveFrame.id = "s23a-stale-clone-frame";
        const staleCloneFrame = {
          ...liveFrame,
          x: 10,
          y: 10,
          width: 120,
          height: 90,
          opacity: 20,
        };
        // Straddles staleCloneFrame's right edge (10+120=130) so it populates
        // cachedTargetFrame with staleCloneFrame right before liveFrameChild.
        const draggedOverClone = makeS23Rect(
          "s23a-dragged-clone",
          90,
          25,
          60,
          40,
          23_086,
        );
        const liveFrameChild = makeS23Rect(
          "s23a-live-frame-child",
          240,
          160,
          60,
          40,
          23_087,
          { frameId: liveFrame.id, opacity: 100 },
        );
        const cloneOrdered = syncInvalidIndices([
          draggedOverClone,
          liveFrameChild,
          liveFrame,
        ]);
        const cloneMap = toBrandedType<RenderableElementsMap>(
          arrayToMap(cloneOrdered),
        );
        const cloneAllMap = toBrandedType<NonDeletedSceneElementsMap>(
          arrayToMap(cloneOrdered),
        );
        const cloneRec = createStaticSceneRecorder(ownerDoc, 600, 400, {
          scaleFactor: 1,
        });
        const cloneAlphaBySource = new Map<CanvasImageSource, number>();
        const origCloneDraw = cloneRec.context.drawImage.bind(cloneRec.context);
        cloneRec.context.drawImage = ((
          img: CanvasImageSource,
          ...rest: number[]
        ) => {
          cloneAlphaBySource.set(img, cloneRec.context.globalAlpha);
          (origCloneDraw as (...args: unknown[]) => void)(img, ...rest);
        }) as CanvasRenderingContext2D["drawImage"];

        StaticScene.renderStaticScene({
          canvas: cloneRec.canvas,
          rc: rough.canvas(cloneRec.canvas),
          elementsMap: cloneMap,
          allElementsMap: cloneAllMap,
          visibleElements: cloneOrdered,
          scale: 1,
          appState: createAppState({
            width: 600,
            height: 400,
            scrollX: 0,
            scrollY: 0,
            zoom: { value: zoomValue },
            selectedElementIds: { [draggedOverClone.id]: true },
            selectedElementsAreBeingDragged: true,
            frameToHighlight: staleCloneFrame,
            frameRendering: {
              enabled: true,
              clip: true,
              outline: true,
              name: true,
            },
          }),
          renderConfig: {
            canvasBackgroundColor: "#ffffff",
            scale: 1,
            renderEnvironment: renderEnv,
            imageCache: new Map(),
            renderGrid: false,
            isExporting: false,
            embedsValidationStatus: new Map(),
            elementsPendingErasure: new Set(),
            pendingFlowchartNodes: null,
            theme: THEME.LIGHT,
          },
        });
        const cState = cloneRec.getState();
        expect(cState.saveCount).toBe(cState.restoreCount);
        expect(cState.stackDepth).toBe(0);
        expectClipMatchesFrame(
          findBlitByElement(cState.drawImages, draggedOverClone)!.activeClip,
          {
            x: staleCloneFrame.x,
            y: staleCloneFrame.y,
            w: staleCloneFrame.width,
            h: staleCloneFrame.height,
            r: expectedRadius,
          },
        );
        expectClipMatchesFrame(
          findBlitByElement(cState.drawImages, liveFrameChild)!.activeClip,
          {
            x: liveFrame.x,
            y: liveFrame.y,
            w: liveFrame.width,
            h: liveFrame.height,
            r: expectedRadius,
          },
        );
        const liveChildCanvas =
          elementWithCanvasCache.get(liveFrameChild)!.canvas;
        expect(cloneAlphaBySource.get(liveChildCanvas)).toBe(1);
      }
    });

    it("(b) Exception safety mid-batch & multi-slab drag backdrop parity", () => {
      const ownerDoc = document;
      const zoomValue = 1 as NormalizedZoomValue;
      const expectedRadius = FRAME_STYLE.radius / zoomValue;

      // -----------------------------------------------------------------------
      // Part 1: Mid-batch drawImage throw must preserve sibling clip & zero stack leak
      // -----------------------------------------------------------------------
      const frameEx = newFrameElement({
        x: 30,
        y: 30,
        width: 400,
        height: 220,
        name: "Exception Frame",
        seed: 23_100,
        version: 1,
        versionNonce: 23_100,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      frameEx.id = "s23b-frame-ex";

      const exChildren = [0, 1, 2, 3, 4].map((i) =>
        makeS23Rect(`s23b-e${i}`, 50 + i * 70, 60, 50, 40, 23_110 + i, {
          frameId: frameEx.id,
        }),
      );
      const exUnframed1 = makeS23Rect("s23b-u1", 500, 60, 50, 40, 23_120);
      const exUnframed2 = makeS23Rect("s23b-u2", 570, 60, 50, 40, 23_121);
      const exOrdered = syncInvalidIndices([
        ...exChildren,
        frameEx,
        exUnframed1,
        exUnframed2,
      ]);
      const exMap = toBrandedType<RenderableElementsMap>(arrayToMap(exOrdered));
      const exAllMap = toBrandedType<NonDeletedSceneElementsMap>(
        arrayToMap(exOrdered),
      );
      const exEnv = createDecodedEnv(ownerDoc);
      const exConfig: StaticCanvasRenderConfig = {
        canvasBackgroundColor: "#ffffff",
        scale: 1,
        renderEnvironment: exEnv,
        imageCache: new Map(),
        renderGrid: false,
        isExporting: false,
        embedsValidationStatus: new Map(),
        elementsPendingErasure: new Set(),
        pendingFlowchartNodes: null,
        theme: THEME.LIGHT,
      };
      const exState = createAppState({
        width: 800,
        height: 400,
        scrollX: 0,
        scrollY: 0,
        zoom: { value: zoomValue },
        frameRendering: {
          enabled: true,
          clip: true,
          outline: true,
          name: true,
        },
      });

      // Warm cache once cleanly
      const warmRec = createStaticSceneRecorder(ownerDoc, 800, 400);
      StaticScene.renderStaticScene({
        canvas: warmRec.canvas,
        rc: rough.canvas(warmRec.canvas),
        elementsMap: exMap,
        allElementsMap: exAllMap,
        visibleElements: exOrdered,
        scale: 1,
        appState: exState,
        renderConfig: exConfig,
      });

      const poisonCanvas = elementWithCanvasCache.get(exChildren[2])!.canvas;
      const throwRec = createStaticSceneRecorder(ownerDoc, 800, 400, {
        onDrawImage: (source) => {
          if (source === poisonCanvas) {
            throw new Error("simulated mid-batch drawImage failure");
          }
        },
      });
      const consoleErrorSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      let recordedErrorCalls: unknown[][] = [];
      try {
        StaticScene.renderStaticScene({
          canvas: throwRec.canvas,
          rc: rough.canvas(throwRec.canvas),
          elementsMap: exMap,
          allElementsMap: exAllMap,
          visibleElements: exOrdered,
          scale: 1,
          appState: exState,
          renderConfig: exConfig,
        });
        recordedErrorCalls = consoleErrorSpy.mock.calls.slice();
      } finally {
        consoleErrorSpy.mockRestore();
      }

      const exResult = throwRec.getState();
      expect(recordedErrorCalls).toHaveLength(1);
      expect(recordedErrorCalls[0][1]).toBe(exChildren[2].id);
      expect(exResult.saveCount).toBe(exResult.restoreCount);
      expect(exResult.stackDepth).toBe(0);

      const expectedExClip = {
        x: frameEx.x,
        y: frameEx.y,
        w: frameEx.width,
        h: frameEx.height,
        r: expectedRadius,
      };

      // e0, e1 before throw AND e3, e4 after throw MUST all draw with FrameEx clip!
      for (const survivingIdx of [0, 1, 3, 4]) {
        const c = elementWithCanvasCache.get(exChildren[survivingIdx])!.canvas;
        const blit = exResult.drawImages.find((d) => d.source === c);
        expect(blit).toBeDefined();
        expectClipMatchesFrame(blit!.activeClip, expectedExClip);
      }
      // Unframed u1, u2 after frameEx MUST draw unclipped!
      for (const u of [exUnframed1, exUnframed2]) {
        const c = elementWithCanvasCache.get(u)!.canvas;
        const blit = exResult.drawImages.find((d) => d.source === c);
        expect(blit).toBeDefined();
        expect(blit!.activeClip).toBeNull();
      }

      // -----------------------------------------------------------------------
      // Part 2: Multi-slab drag backdrop parity (130 elements across 2 frames + live middle element)
      // -----------------------------------------------------------------------
      const dragFrame1 = newFrameElement({
        x: 20,
        y: 20,
        width: 440,
        height: 460,
        name: "Drag Frame 1",
        seed: 23_200,
        version: 1,
        versionNonce: 23_200,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      dragFrame1.id = "s23b-df1";

      const dragFrame2 = newFrameElement({
        x: 500,
        y: 20,
        width: 440,
        height: 460,
        name: "Drag Frame 2",
        seed: 23_201,
        version: 1,
        versionNonce: 23_201,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      dragFrame2.id = "s23b-df2";

      const dragEls: NonDeletedExcalidrawElement[] = [];
      let dSeed = 23_300;
      for (let i = 0; i < 60; i++) {
        if (i === 20) {
          const arr = newArrowElement({
            type: "arrow",
            x: 40 + (i % 6) * 60,
            y: 40 + Math.floor(i / 6) * 40,
            width: 40,
            height: 15,
            points: [
              pointFrom<LocalPoint>(0, 0),
              pointFrom<LocalPoint>(40, 15),
            ],
            endArrowhead: "arrow",
            elbowed: false,
            frameId: dragFrame1.id,
            seed: ++dSeed,
            version: 1,
            versionNonce: dSeed,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
          arr.id = `s23b-df1-arr-${i}`;
          dragEls.push(arr);
        } else {
          dragEls.push(
            makeS23Rect(
              `s23b-df1-c${i}`,
              40 + (i % 6) * 60,
              40 + Math.floor(i / 6) * 40,
              42,
              28,
              ++dSeed,
              {
                frameId: dragFrame1.id,
                link: i === 35 ? "https://example.com/slab" : null,
              },
            ),
          );
        }
      }
      dragEls.push(dragFrame1);

      // Middle dynamic element separating Frame 1 (lower slab) and Frame 2 (upper slab)
      const dragMid = makeS23Rect("s23b-drag-mid", 455, 220, 44, 44, ++dSeed);
      dragEls.push(dragMid);

      for (let i = 0; i < 60; i++) {
        dragEls.push(
          makeS23Rect(
            `s23b-df2-c${i}`,
            520 + (i % 6) * 60,
            40 + Math.floor(i / 6) * 40,
            42,
            28,
            ++dSeed,
            { frameId: dragFrame2.id },
          ),
        );
      }
      dragEls.push(dragFrame2);

      for (let i = 0; i < 7; i++) {
        dragEls.push(
          makeS23Rect(`s23b-un-${i}`, 40 + i * 110, 510, 50, 32, ++dSeed),
        );
      }

      const dragOrdered = syncInvalidIndices(dragEls);
      const dragMap = toBrandedType<RenderableElementsMap>(
        arrayToMap(dragOrdered),
      );
      const dragAllMap = toBrandedType<NonDeletedSceneElementsMap>(
        arrayToMap(dragOrdered),
      );

      // Shared renderEnvironment: toggle slab recording ON right before drag render so
      // element bitmaps stay warm in elementWithCanvasCache and createCanvas() only records slabs
      let recordSlabCanvases = false;
      const slabRecorders: Array<ReturnType<typeof createStaticSceneRecorder>> =
        [];
      const sharedDragEnv = createDecodedEnv(ownerDoc, () => {
        if (!recordSlabCanvases) {
          return ownerDoc.createElement("canvas");
        }
        const rec = createStaticSceneRecorder(ownerDoc, 1000, 600);
        slabRecorders.push(rec);
        return rec.canvas;
      });

      // Reference non-drag render to capture ground-truth per-element activeClip
      const refRec = createStaticSceneRecorder(ownerDoc, 1000, 600);
      const refConfig: StaticCanvasRenderConfig = {
        canvasBackgroundColor: "#ffffff",
        scale: 1,
        renderEnvironment: sharedDragEnv,
        imageCache: new Map(),
        renderGrid: false,
        isExporting: false,
        embedsValidationStatus: new Map(),
        elementsPendingErasure: new Set(),
        pendingFlowchartNodes: null,
        theme: THEME.LIGHT,
      };
      const nonDragState = createAppState({
        width: 1000,
        height: 600,
        scrollX: 0,
        scrollY: 0,
        zoom: { value: zoomValue },
        selectedElementIds: { [dragMid.id]: true },
        selectedElementsAreBeingDragged: false,
        frameRendering: {
          enabled: true,
          clip: true,
          outline: true,
          name: true,
        },
      });
      StaticScene.renderStaticScene({
        canvas: refRec.canvas,
        rc: rough.canvas(refRec.canvas),
        elementsMap: dragMap,
        allElementsMap: dragAllMap,
        visibleElements: dragOrdered,
        scale: 1,
        appState: nonDragState,
        renderConfig: refConfig,
      });

      const refCanvasToId = new Map<CanvasImageSource, string>();
      for (const el of dragOrdered) {
        const cached = elementWithCanvasCache.get(el);
        if (cached) {
          refCanvasToId.set(cached.canvas, el.id);
        }
      }
      const refClipById = new Map<string, RecordedClipRect | null>();
      for (const d of refRec.getState().drawImages) {
        const elId = refCanvasToId.get(d.source);
        if (elId) {
          refClipById.set(elId, d.activeClip);
        }
      }
      expect(refClipById.size).toBe(128);

      // Multi-slab drag render (capture offscreen slab canvases via sharedDragEnv.createCanvas)
      recordSlabCanvases = true;
      const mainDragRec = createStaticSceneRecorder(ownerDoc, 1000, 600);
      const dragRenderConfig: StaticCanvasRenderConfig = refConfig;
      const draggingState = createAppState({
        ...nonDragState,
        selectedElementsAreBeingDragged: true,
      });

      try {
        // Frame 1: bakes bottom + upper slabs + draws live dragMid
        StaticScene.renderStaticScene({
          canvas: mainDragRec.canvas,
          rc: rough.canvas(mainDragRec.canvas),
          elementsMap: dragMap,
          allElementsMap: dragAllMap,
          visibleElements: dragOrdered,
          scale: 1,
          appState: draggingState,
          renderConfig: dragRenderConfig,
        });

        // Must have created at least 2 offscreen slab canvases (excluding tiny link-icon cache canvas)
        const bakedSlabRecorders = slabRecorders.filter(
          (r) => r.getState().drawImages.length >= 40,
        );
        const bakedSlabCanvases = new Set<CanvasImageSource>(
          bakedSlabRecorders.map((r) => r.canvas),
        );
        expect(bakedSlabCanvases.size).toBeGreaterThanOrEqual(2);

        // Every baked slab + main canvas has balanced save/restore and stackDepth === 0
        for (const rec of bakedSlabRecorders) {
          const st = rec.getState();
          expect(st.saveCount).toBe(st.restoreCount);
          expect(st.stackDepth).toBe(0);
        }
        const mainFrame1 = mainDragRec.getState();
        expect(mainFrame1.saveCount).toBe(mainFrame1.restoreCount);
        expect(mainFrame1.stackDepth).toBe(0);

        // Collect all element draws across baked slabs + main live slices -> exact parity with non-drag!
        const dragClipById = new Map<string, RecordedClipRect | null>();
        const allDragDraws: RecordedDrawImage[] = [];
        for (const rec of slabRecorders) {
          if (bakedSlabCanvases.has(rec.canvas)) {
            allDragDraws.push(...rec.getState().drawImages);
          }
        }
        allDragDraws.push(...mainFrame1.drawImages);

        for (const d of allDragDraws) {
          const elId = refCanvasToId.get(d.source);
          if (elId) {
            dragClipById.set(elId, d.activeClip);
          }
        }

        expect(dragClipById.size).toBe(refClipById.size);
        for (const [elId, expectedClip] of refClipById.entries()) {
          const actualClip = dragClipById.get(elId) ?? null;
          if (expectedClip === null) {
            expect(actualClip).toBeNull();
          } else {
            expectClipMatchesFrame(actualClip, expectedClip);
          }
        }

        // Frame 2: full slab cache hit — move dragMid and re-render with zero new slab bakes
        const prevSlabCount = slabRecorders.length;
        mainDragRec.reset();
        dragMid.x += 12;
        dragMid.version += 1;
        dragMid.versionNonce = ++dSeed;
        StaticScene.renderStaticScene({
          canvas: mainDragRec.canvas,
          rc: rough.canvas(mainDragRec.canvas),
          elementsMap: dragMap,
          allElementsMap: dragAllMap,
          visibleElements: dragOrdered,
          scale: 1,
          appState: draggingState,
          renderConfig: dragRenderConfig,
        });
        expect(slabRecorders.length).toBe(prevSlabCount);
        const mainFrame2 = mainDragRec.getState();
        expect(mainFrame2.saveCount).toBe(mainFrame2.restoreCount);
        expect(mainFrame2.stackDepth).toBe(0);
        expect(
          mainFrame2.drawImages.some((d) => bakedSlabCanvases.has(d.source)),
        ).toBe(true);
        expect(
          mainFrame2.drawImages.some(
            (d) => d.source === elementWithCanvasCache.get(dragMid)?.canvas,
          ),
        ).toBe(true);
      } finally {
        StaticScene.cancelStaticSceneThrottle(mainDragRec.canvas);
      }
    });

    it("(c) strokeGrid segment & style parity across zoom, DPR scale, theme, and gridStep", () => {
      const ownerDoc = document;
      const emptyMap = toBrandedType<RenderableElementsMap>(new Map());
      const emptyAllMap = toBrandedType<NonDeletedSceneElementsMap>(new Map());
      const renderEnv = createDecodedEnv(ownerDoc);

      const referenceStrokeGridSegments = (params: {
        gridSize: number;
        gridStep: number;
        scrollX: number;
        scrollY: number;
        zoomValue: number;
        theme: StaticCanvasRenderConfig["theme"];
        width: number;
        height: number;
        scale: number;
      }): RecordedGridSegment[] => {
        const {
          gridSize,
          gridStep,
          scrollX,
          scrollY,
          zoomValue,
          theme,
          width,
          height,
          scale,
        } = params;
        const offsetX = (scrollX % gridSize) - gridSize;
        const offsetY = (scrollY % gridSize) - gridSize;
        const actualGridSize = gridSize * zoomValue;
        const spaceWidth = 1 / zoomValue;
        const devicePixels = zoomValue * scale;
        const boldColor =
          theme === THEME.DARK ? applyDarkModeFilter("#dddddd") : "#dddddd";
        const regularColor =
          theme === THEME.DARK ? applyDarkModeFilter("#e5e5e5") : "#e5e5e5";

        const snap = (position: number, maxWidthInCssPixels: number) => {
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
              (Math.round(position * devicePixels - center) + center) /
              devicePixels,
            lineWidth: wholeWidth / devicePixels,
          };
        };

        const out: RecordedGridSegment[] = [];
        for (
          let x = offsetX;
          x < offsetX + width + gridSize * 2;
          x += gridSize
        ) {
          const isBold =
            gridStep > 1 &&
            Math.round(x - scrollX) % (gridStep * gridSize) === 0;
          if (!isBold && actualGridSize < 10) {
            continue;
          }
          const { position, lineWidth } = snap(x, isBold ? 4 : 1);
          const lineDash = isBold
            ? []
            : [lineWidth * 3, spaceWidth + (lineWidth + spaceWidth)];
          out.push({
            x1: position,
            y1: offsetY - gridSize,
            x2: position,
            y2: Math.ceil(offsetY + height + gridSize * 2),
            strokeStyle: isBold ? boldColor : regularColor,
            lineWidth,
            dashKey: lineDash.map((n) => n.toFixed(6)).join(","),
          });
        }
        for (
          let y = offsetY;
          y < offsetY + height + gridSize * 2;
          y += gridSize
        ) {
          const isBold =
            gridStep > 1 &&
            Math.round(y - scrollY) % (gridStep * gridSize) === 0;
          if (!isBold && actualGridSize < 10) {
            continue;
          }
          const { position, lineWidth } = snap(y, isBold ? 4 : 1);
          const lineDash = isBold
            ? []
            : [lineWidth * 3, spaceWidth + (lineWidth + spaceWidth)];
          out.push({
            x1: offsetX - gridSize,
            y1: position,
            x2: Math.ceil(offsetX + width + gridSize * 2),
            y2: position,
            strokeStyle: isBold ? boldColor : regularColor,
            lineWidth,
            dashKey: lineDash.map((n) => n.toFixed(6)).join(","),
          });
        }
        return out;
      };

      const sortSegments = (segs: readonly RecordedGridSegment[]) =>
        segs.slice().sort((p, q) => {
          if (p.x1 !== q.x1) {
            return p.x1 - q.x1;
          }
          if (p.y1 !== q.y1) {
            return p.y1 - q.y1;
          }
          if (p.x2 !== q.x2) {
            return p.x2 - q.x2;
          }
          if (p.y2 !== q.y2) {
            return p.y2 - q.y2;
          }
          if (p.strokeStyle !== q.strokeStyle) {
            return p.strokeStyle < q.strokeStyle ? -1 : 1;
          }
          if (p.lineWidth !== q.lineWidth) {
            return p.lineWidth - q.lineWidth;
          }
          return p.dashKey < q.dashKey ? -1 : p.dashKey > q.dashKey ? 1 : 0;
        });

      const gridCases: Array<{
        label: string;
        width: number;
        height: number;
        scale: number;
        zoomValue: NormalizedZoomValue;
        theme: StaticCanvasRenderConfig["theme"];
        gridSize: number;
        gridStep: number;
        scrollX: number;
        scrollY: number;
        expectRegularCount: "nonzero" | "zero";
        expectBoldCount: "nonzero" | "zero";
      }> = [
        {
          label: "zoom=1 scale=1 light regular+bold",
          width: 400,
          height: 300,
          scale: 1,
          zoomValue: 1 as NormalizedZoomValue,
          theme: THEME.LIGHT,
          gridSize: 20,
          gridStep: 5,
          scrollX: 13,
          scrollY: -27,
          expectRegularCount: "nonzero",
          expectBoldCount: "nonzero",
        },
        {
          label: "zoom=1 scale=2 dark fractional scroll",
          width: 400,
          height: 300,
          scale: 2,
          zoomValue: 1 as NormalizedZoomValue,
          theme: THEME.DARK,
          gridSize: 20,
          gridStep: 5,
          scrollX: -7.5,
          scrollY: 19.25,
          expectRegularCount: "nonzero",
          expectBoldCount: "nonzero",
        },
        {
          label: "zoom=0.4 scale=2 light bold-only (actualGridSize=8 < 10)",
          width: 600,
          height: 400,
          scale: 2,
          zoomValue: 0.4 as NormalizedZoomValue,
          theme: THEME.LIGHT,
          gridSize: 20,
          gridStep: 5,
          scrollX: 25,
          scrollY: -15,
          expectRegularCount: "zero",
          expectBoldCount: "nonzero",
        },
        {
          label: "zoom=1 scale=1 gridStep=1 regular-only (no bold)",
          width: 300,
          height: 200,
          scale: 1,
          zoomValue: 1 as NormalizedZoomValue,
          theme: THEME.LIGHT,
          gridSize: 20,
          gridStep: 1,
          scrollX: 0,
          scrollY: 0,
          expectRegularCount: "nonzero",
          expectBoldCount: "zero",
        },
        {
          label: "zoom=0.4 scale=1 gridStep=1 empty grid (0 lines)",
          width: 300,
          height: 200,
          scale: 1,
          zoomValue: 0.4 as NormalizedZoomValue,
          theme: THEME.LIGHT,
          gridSize: 20,
          gridStep: 1,
          scrollX: 5,
          scrollY: 5,
          expectRegularCount: "zero",
          expectBoldCount: "zero",
        },
        {
          label:
            "zoom=0.5 scale=1 regular sub-pixel lineWidth branch (0.5 < 1)",
          width: 400,
          height: 300,
          scale: 1,
          zoomValue: 0.5 as NormalizedZoomValue,
          theme: THEME.LIGHT,
          gridSize: 20,
          gridStep: 5,
          scrollX: 0,
          scrollY: 0,
          expectRegularCount: "nonzero",
          expectBoldCount: "nonzero",
        },
        {
          label: "zoom=0.2 scale=1 bold sub-pixel lineWidth branch (0.8 < 1)",
          width: 400,
          height: 300,
          scale: 1,
          zoomValue: 0.2 as NormalizedZoomValue,
          theme: THEME.LIGHT,
          gridSize: 20,
          gridStep: 5,
          scrollX: 0,
          scrollY: 0,
          expectRegularCount: "zero",
          expectBoldCount: "nonzero",
        },
      ];

      for (const tc of gridCases) {
        const rec = createStaticSceneRecorder(
          ownerDoc,
          tc.width * tc.scale,
          tc.height * tc.scale,
          { scaleFactor: tc.scale * tc.zoomValue },
        );
        const rawAppState = createAppState({
          width: tc.width,
          height: tc.height,
          scrollX: tc.scrollX,
          scrollY: tc.scrollY,
          zoom: { value: tc.zoomValue },
          gridSize: tc.gridSize,
          gridStep: tc.gridStep,
          theme: tc.theme,
        });
        const renderConfig: StaticCanvasRenderConfig = {
          canvasBackgroundColor: "#ffffff",
          scale: tc.scale,
          renderEnvironment: renderEnv,
          imageCache: new Map(),
          renderGrid: true,
          isExporting: false,
          embedsValidationStatus: new Map(),
          elementsPendingErasure: new Set(),
          pendingFlowchartNodes: null,
          theme: tc.theme,
        };

        StaticScene.renderStaticScene({
          canvas: rec.canvas,
          rc: rough.canvas(rec.canvas),
          elementsMap: emptyMap,
          allElementsMap: emptyAllMap,
          visibleElements: [],
          scale: tc.scale,
          appState: rawAppState,
          renderConfig,
        });

        const st = rec.getState();
        expect(st.saveCount).toBe(st.restoreCount);
        expect(st.stackDepth).toBe(0);

        const snappedState = RendererHelpers.snapScrollToDevicePixels(
          rawAppState,
          tc.scale,
        );
        const expected = referenceStrokeGridSegments({
          gridSize: tc.gridSize,
          gridStep: tc.gridStep,
          scrollX: snappedState.scrollX,
          scrollY: snappedState.scrollY,
          zoomValue: tc.zoomValue,
          theme: tc.theme,
          width: tc.width / tc.zoomValue,
          height: tc.height / tc.zoomValue,
          scale: tc.scale,
        });

        const actualSorted = sortSegments(st.strokedSegments);
        const expectedSorted = sortSegments(expected);
        expect(actualSorted).toEqual(expectedSorted);

        const boldColor =
          tc.theme === THEME.DARK ? applyDarkModeFilter("#dddddd") : "#dddddd";
        const regularColor =
          tc.theme === THEME.DARK ? applyDarkModeFilter("#e5e5e5") : "#e5e5e5";
        const boldSegs = actualSorted.filter(
          (s) => s.strokeStyle === boldColor,
        );
        const regularSegs = actualSorted.filter(
          (s) => s.strokeStyle === regularColor,
        );
        if (tc.expectBoldCount === "nonzero") {
          expect(boldSegs.length).toBeGreaterThan(0);
          expect(boldSegs.every((s) => s.dashKey === "")).toBe(true);
        } else {
          expect(boldSegs.length).toBe(0);
        }
        if (tc.expectRegularCount === "nonzero") {
          expect(regularSegs.length).toBeGreaterThan(0);
          expect(regularSegs.every((s) => s.dashKey.length > 0)).toBe(true);
        } else {
          expect(regularSegs.length).toBe(0);
        }
      }
    });
  });

  describe("Suite 24: Perf Shot #5 — Element canvas cache 64M-pixel WeakRef LRU & explicit backing-store release", () => {
    const createSuite24Harness = (ownerDoc: Document) => {
      const ownerWin = ownerDoc.defaultView ?? window;
      const mintedCanvases: HTMLCanvasElement[] = [];

      const createTrackedEnv = (): {
        env: RenderEnvironment;
        canvases: HTMLCanvasElement[];
      } => {
        const canvases: HTMLCanvasElement[] = [];
        const env: RenderEnvironment = {
          document: ownerDoc,
          createCanvas: () => {
            const c = ownerDoc.createElement("canvas");
            canvases.push(c);
            mintedCanvases.push(c);
            return c;
          },
          createImage: () => new ownerWin.Image(),
        };
        return { env, canvases };
      };

      const destCanvas = ownerDoc.createElement("canvas");
      destCanvas.width = 1200;
      destCanvas.height = 900;
      let drawImageCalls = 0;
      let zeroSizedSourceBlits = 0;
      const blittedSources: CanvasImageSource[] = [];
      let a = 1;
      let d = 1;
      let e = 0;
      let f = 0;
      const stack: Array<[number, number, number, number]> = [];

      const destCtx = {
        canvas: destCanvas,
        strokeStyle: "#000000",
        fillStyle: "#000000",
        lineWidth: 1,
        globalAlpha: 1,
        filter: "none",
        imageSmoothingEnabled: true,
        font: "16px sans-serif",
        textAlign: "left" as CanvasTextAlign,
        textBaseline: "alphabetic" as CanvasTextBaseline,
        lineCap: "butt" as CanvasLineCap,
        lineJoin: "miter" as CanvasLineJoin,
        globalCompositeOperation: "source-over" as GlobalCompositeOperation,
        save() {
          stack.push([a, d, e, f]);
        },
        restore() {
          const prev = stack.pop();
          if (prev) {
            [a, d, e, f] = prev;
          }
        },
        setTransform(
          na: number,
          _nb: number,
          _nc: number,
          nd: number,
          ne: number,
          nf: number,
        ) {
          a = na;
          d = nd;
          e = ne;
          f = nf;
        },
        resetTransform() {
          a = 1;
          d = 1;
          e = 0;
          f = 0;
        },
        getTransform() {
          return { a, b: 0, c: 0, d, e, f } as DOMMatrix;
        },
        translate(tx: number, ty: number) {
          e += a * tx;
          f += d * ty;
        },
        scale(sx: number, sy: number) {
          a *= sx;
          d *= sy;
        },
        rotate() {},
        transform() {},
        beginPath() {},
        closePath() {},
        moveTo() {},
        lineTo() {},
        rect() {},
        roundRect() {},
        clip() {},
        setLineDash() {},
        getLineDash() {
          return [] as number[];
        },
        stroke() {},
        fill() {},
        fillRect() {},
        strokeRect() {},
        clearRect() {},
        fillText() {},
        strokeText() {},
        measureText(text: string) {
          return { width: text.length * 8 } as TextMetrics;
        },
        arc() {},
        ellipse() {},
        quadraticCurveTo() {},
        bezierCurveTo() {},
        drawImage(source: CanvasImageSource) {
          drawImageCalls++;
          blittedSources.push(source);
          const src = source as HTMLCanvasElement;
          if (src.width <= 0 || src.height <= 0) {
            zeroSizedSourceBlits++;
          }
        },
      } as unknown as CanvasRenderingContext2D;

      Object.defineProperty(destCanvas, "getContext", {
        configurable: true,
        value: (type: string) => (type === "2d" ? destCtx : null),
      });

      const rc = rough.canvas(destCanvas);

      const makeRect = (
        id: string,
        x: number,
        y: number,
        width: number,
        height: number,
        seed: number,
      ): Mutable<NonDeleted<ExcalidrawRectangleElement>> => {
        const el = newElement({
          type: "rectangle",
          x,
          y,
          width,
          height,
          seed,
          version: 1,
          versionNonce: seed,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        el.id = id;
        return el;
      };

      const makeConfig = (
        env: RenderEnvironment,
        overrides?: Partial<StaticCanvasRenderConfig>,
      ): StaticCanvasRenderConfig => ({
        canvasBackgroundColor: "#ffffff",
        scale: 1,
        renderEnvironment: env,
        imageCache: new Map(),
        renderGrid: false,
        isExporting: false,
        embedsValidationStatus: new Map(),
        elementsPendingErasure: new Set(),
        pendingFlowchartNodes: null,
        theme: THEME.LIGHT,
        ...overrides,
      });

      const makeState = (overrides?: Partial<AppState>): AppState => ({
        ...getDefaultAppState(),
        offsetLeft: 0,
        offsetTop: 0,
        width: 1200,
        height: 900,
        scrollX: 0,
        scrollY: 0,
        zoom: { value: 1 as NormalizedZoomValue },
        shouldCacheIgnoreZoom: false,
        croppingElementId: null,
        ...overrides,
      });

      return {
        ownerWin,
        destCtx,
        rc,
        mintedCanvases,
        createTrackedEnv,
        makeRect,
        makeConfig,
        makeState,
        resetBlitMetrics() {
          drawImageCalls = 0;
          zeroSizedSourceBlits = 0;
          blittedSources.length = 0;
        },
        getBlitMetrics() {
          return {
            drawImageCalls,
            zeroSizedSourceBlits,
            blittedSources: blittedSources.slice(),
          };
        },
      };
    };

    it("(a) Deterministic pixel-budget LRU eviction, MRU touch order, and zero-blank regeneration", () => {
      const prevMaxPixels = DEFAULT_ELEMENT_CANVAS_CACHE_MAX_PIXELS;
      try {
        clearElementCanvasCache();
        expect(getElementCanvasCacheStats()).toEqual({
          entryCount: 0,
          totalPixels: 0,
          maxPixels: DEFAULT_ELEMENT_CANVAS_CACHE_MAX_PIXELS,
        });

        const h = createSuite24Harness(document);
        const { env } = h.createTrackedEnv();
        const rectA = h.makeRect("s24a-a", 10, 10, 100, 80, 24_001);
        const rectB = h.makeRect("s24a-b", 130, 10, 100, 80, 24_002);
        const rectC = h.makeRect("s24a-c", 250, 10, 100, 80, 24_003);
        const rectD = h.makeRect("s24a-d", 370, 10, 100, 80, 24_004);
        const ordered = syncInvalidIndices([rectA, rectB, rectC, rectD]);
        const elementsMap = toBrandedType<RenderableElementsMap>(
          arrayToMap(ordered),
        );
        const allElementsMap = toBrandedType<NonDeletedSceneElementsMap>(
          arrayToMap(ordered),
        );
        const config = h.makeConfig(env);
        const state = h.makeState();

        const draw = (el: NonDeletedExcalidrawElement) =>
          renderElement(
            el,
            elementsMap,
            allElementsMap,
            h.rc,
            h.destCtx,
            config,
            state,
          );

        // Render A first to measure exact canvas pixel count, then set budget = 3 canvases
        draw(rectA);
        const canvasA = elementWithCanvasCache.get(rectA)!.canvas;
        expect(canvasA.width).toBeGreaterThan(0);
        expect(canvasA.height).toBeGreaterThan(0);
        const perCanvasPixels = canvasA.width * canvasA.height;

        const returnedPrev = setElementCanvasCacheMaxPixels(
          perCanvasPixels * 3,
        );
        expect(returnedPrev).toBe(DEFAULT_ELEMENT_CANVAS_CACHE_MAX_PIXELS);

        // Render B and C -> exactly 3 entries fit inside budget
        draw(rectB);
        draw(rectC);
        const canvasB = elementWithCanvasCache.get(rectB)!.canvas;
        const canvasC = elementWithCanvasCache.get(rectC)!.canvas;
        expect(canvasB.width * canvasB.height).toBe(perCanvasPixels);
        expect(canvasC.width * canvasC.height).toBe(perCanvasPixels);
        expect(getElementCanvasCacheStats()).toEqual({
          entryCount: 3,
          totalPixels: perCanvasPixels * 3,
          maxPixels: perCanvasPixels * 3,
        });

        // Re-render A -> MRU touch moves A to tail; LRU order is now [B, C, A]
        draw(rectA);
        expect(elementWithCanvasCache.get(rectA)?.canvas).toBe(canvasA);

        // Render D -> must evict B (oldest), NOT A!
        draw(rectD);
        const canvasD = elementWithCanvasCache.get(rectD)!.canvas;
        expect(elementWithCanvasCache.get(rectB)).toBeUndefined();
        expect(canvasB.width).toBe(0);
        expect(canvasB.height).toBe(0);
        expect(elementWithCanvasCache.get(rectA)?.canvas).toBe(canvasA);
        expect(elementWithCanvasCache.get(rectC)?.canvas).toBe(canvasC);
        expect(canvasA.width).toBeGreaterThan(0);
        expect(canvasC.width).toBeGreaterThan(0);
        expect(canvasD.width).toBeGreaterThan(0);
        expect(getElementCanvasCacheStats()).toEqual({
          entryCount: 3,
          totalPixels: perCanvasPixels * 3,
          maxPixels: perCanvasPixels * 3,
        });

        // Re-render B -> regenerates fresh non-zero canvas and evicts C (next oldest)
        draw(rectB);
        const newCanvasB = elementWithCanvasCache.get(rectB)!.canvas;
        expect(newCanvasB).not.toBe(canvasB);
        expect(newCanvasB.width).toBeGreaterThan(0);
        expect(newCanvasB.height).toBeGreaterThan(0);
        expect(elementWithCanvasCache.get(rectC)).toBeUndefined();
        expect(canvasC.width).toBe(0);
        expect(canvasC.height).toBe(0);
        expect(getElementCanvasCacheStats().entryCount).toBe(3);

        // Shrinking budget immediately evicts oldest remaining entry (A)
        setElementCanvasCacheMaxPixels(perCanvasPixels * 2);
        expect(elementWithCanvasCache.get(rectA)).toBeUndefined();
        expect(canvasA.width).toBe(0);
        expect(canvasA.height).toBe(0);
        expect(getElementCanvasCacheStats()).toEqual({
          entryCount: 2,
          totalPixels: perCanvasPixels * 2,
          maxPixels: perCanvasPixels * 2,
        });

        // Invalid budget values throw RangeError
        expect(() => setElementCanvasCacheMaxPixels(0)).toThrow(RangeError);
        expect(() => setElementCanvasCacheMaxPixels(-100)).toThrow(RangeError);
        expect(() => setElementCanvasCacheMaxPixels(Number.NaN)).toThrow(
          RangeError,
        );
        expect(() => setElementCanvasCacheMaxPixels(Infinity)).toThrow(
          RangeError,
        );

        // Every single drawImage across eviction + regeneration blitted a live non-zero canvas
        const metrics = h.getBlitMetrics();
        expect(metrics.drawImageCalls).toBe(6);
        expect(metrics.zeroSizedSourceBlits).toBe(0);
      } finally {
        setElementCanvasCacheMaxPixels(prevMaxPixels);
        clearElementCanvasCache();
      }
    });

    it("(b) Single oversized canvas never self-evicts & external zero-sized canvas recovery", () => {
      try {
        clearElementCanvasCache();
        const h = createSuite24Harness(document);
        const { env } = h.createTrackedEnv();

        const small1 = h.makeRect("s24b-s1", 10, 10, 60, 50, 24_101);
        const small2 = h.makeRect("s24b-s2", 90, 10, 60, 50, 24_102);
        const big = h.makeRect("s24b-big", 10, 90, 360, 260, 24_103);
        const ordered = syncInvalidIndices([small1, small2, big]);
        const elementsMap = toBrandedType<RenderableElementsMap>(
          arrayToMap(ordered),
        );
        const allElementsMap = toBrandedType<NonDeletedSceneElementsMap>(
          arrayToMap(ordered),
        );
        const config = h.makeConfig(env);
        const state = h.makeState();

        const draw = (el: NonDeletedExcalidrawElement) =>
          renderElement(
            el,
            elementsMap,
            allElementsMap,
            h.rc,
            h.destCtx,
            config,
            state,
          );

        // Warm 2 smaller elements first
        draw(small1);
        draw(small2);
        const cSmall1 = elementWithCanvasCache.get(small1)!.canvas;
        const cSmall2 = elementWithCanvasCache.get(small2)!.canvas;
        const smallSum =
          cSmall1.width * cSmall1.height + cSmall2.width * cSmall2.height;

        // Set budget larger than smallSum but strictly smaller than `big`'s canvas (~400x300 = 120k px)
        setElementCanvasCacheMaxPixels(Math.max(smallSum, 40_000));

        // Render oversized `big`: must evict both small1 & small2, yet NEVER self-evict `big`!
        draw(big);
        const cBig = elementWithCanvasCache.get(big)!.canvas;
        expect(elementWithCanvasCache.get(small1)).toBeUndefined();
        expect(elementWithCanvasCache.get(small2)).toBeUndefined();
        expect(cSmall1.width).toBe(0);
        expect(cSmall1.height).toBe(0);
        expect(cSmall2.width).toBe(0);
        expect(cSmall2.height).toBe(0);
        expect(cBig.width).toBeGreaterThan(0);
        expect(cBig.height).toBeGreaterThan(0);
        const bigPixels = cBig.width * cBig.height;
        expect(bigPixels).toBeGreaterThan(
          getElementCanvasCacheStats().maxPixels,
        );
        expect(getElementCanvasCacheStats().entryCount).toBe(1);
        expect(getElementCanvasCacheStats().totalPixels).toBe(bigPixels);
        expect(h.getBlitMetrics().zeroSizedSourceBlits).toBe(0);

        // Externally zero the cached canvas backing store -> next render must detect & regenerate cleanly
        cBig.width = 0;
        cBig.height = 0;
        draw(big);
        const rebuiltBig = elementWithCanvasCache.get(big)!.canvas;
        expect(rebuiltBig).not.toBe(cBig);
        expect(rebuiltBig.width).toBeGreaterThan(0);
        expect(rebuiltBig.height).toBeGreaterThan(0);
        expect(getElementCanvasCacheStats().entryCount).toBe(1);
        expect(getElementCanvasCacheStats().totalPixels).toBe(
          rebuiltBig.width * rebuiltBig.height,
        );
        expect(h.getBlitMetrics().zeroSizedSourceBlits).toBe(0);
      } finally {
        setElementCanvasCacheMaxPixels(DEFAULT_ELEMENT_CANVAS_CACHE_MAX_PIXELS);
        clearElementCanvasCache();
      }
    });

    it("(c) Explicit release on replacement, ShapeCache.delete, ShapeCache.generateElementShape, uncroppedElementCanvas, multi-renderEnvironment, & isExporting: true isolation", () => {
      try {
        clearElementCanvasCache();
        const h = createSuite24Harness(document);
        const { env: env1 } = h.createTrackedEnv();
        const { env: env2 } = h.createTrackedEnv();

        const rect = h.makeRect("s24c-rect", 20, 20, 120, 80, 24_201);
        const outlineArrow = newArrowElement({
          type: "arrow",
          x: 180,
          y: 30,
          width: 160,
          height: 60,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(80, -30),
            pointFrom<LocalPoint>(160, 60),
          ],
          roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
          endArrowhead: "circle_outline",
          elbowed: false,
          seed: 24_202,
          version: 1,
          versionNonce: 24_202,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
        outlineArrow.id = "s24c-outline-arrow";

        const imgFileId = "s24c-img-file" as FileId;
        const mockImg = new h.ownerWin.Image();
        Object.defineProperties(mockImg, {
          complete: { value: true, configurable: true },
          naturalWidth: { value: 320, configurable: true },
          naturalHeight: { value: 240, configurable: true },
        });
        const imageCache: StaticCanvasRenderConfig["imageCache"] = new Map([
          [imgFileId, { image: mockImg, mimeType: IMAGE_MIME_TYPES.png }],
        ]);
        const croppedImg = newImageElement({
          type: "image",
          x: 20,
          y: 160,
          width: 160,
          height: 120,
          fileId: imgFileId,
          status: "saved",
          scale: [1, 1],
          crop: {
            x: 40,
            y: 30,
            width: 160,
            height: 120,
            naturalWidth: 320,
            naturalHeight: 240,
          },
          seed: 24_203,
          version: 1,
          versionNonce: 24_203,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawImageElement>>;
        croppedImg.id = "s24c-cropped-img";

        const ordered = syncInvalidIndices([rect, outlineArrow, croppedImg]);
        const elementsMap = toBrandedType<RenderableElementsMap>(
          arrayToMap(ordered),
        );
        const allElementsMap = toBrandedType<NonDeletedSceneElementsMap>(
          arrayToMap(ordered),
        );

        // 1. Replacement releases old backing store immediately across zoom, scale, theme, and renderEnvironment
        renderElement(
          rect,
          elementsMap,
          allElementsMap,
          h.rc,
          h.destCtx,
          h.makeConfig(env1, { scale: 1, theme: THEME.LIGHT }),
          h.makeState({ zoom: { value: 1 as NormalizedZoomValue } }),
        );
        const c1 = elementWithCanvasCache.get(rect)!.canvas;
        expect(c1.width).toBeGreaterThan(0);

        // Zoom change (1 -> 2)
        renderElement(
          rect,
          elementsMap,
          allElementsMap,
          h.rc,
          h.destCtx,
          h.makeConfig(env1, { scale: 1, theme: THEME.LIGHT }),
          h.makeState({ zoom: { value: 2 as NormalizedZoomValue } }),
        );
        const c2 = elementWithCanvasCache.get(rect)!.canvas;
        expect(c2).not.toBe(c1);
        expect(c1.width).toBe(0);
        expect(c1.height).toBe(0);
        expect(getElementCanvasCacheStats()).toEqual({
          entryCount: 1,
          totalPixels: c2.width * c2.height,
          maxPixels: DEFAULT_ELEMENT_CANVAS_CACHE_MAX_PIXELS,
        });

        // Device scale change (1 -> 2)
        renderElement(
          rect,
          elementsMap,
          allElementsMap,
          h.rc,
          h.destCtx,
          h.makeConfig(env1, { scale: 2, theme: THEME.LIGHT }),
          h.makeState({ zoom: { value: 2 as NormalizedZoomValue } }),
        );
        const c3 = elementWithCanvasCache.get(rect)!.canvas;
        expect(c3).not.toBe(c2);
        expect(c2.width).toBe(0);
        expect(c2.height).toBe(0);
        expect(getElementCanvasCacheStats().totalPixels).toBe(
          c3.width * c3.height,
        );

        // Theme change (LIGHT -> DARK)
        renderElement(
          rect,
          elementsMap,
          allElementsMap,
          h.rc,
          h.destCtx,
          h.makeConfig(env1, { scale: 2, theme: THEME.DARK }),
          h.makeState({
            zoom: { value: 2 as NormalizedZoomValue },
            theme: THEME.DARK,
          }),
        );
        const c4 = elementWithCanvasCache.get(rect)!.canvas;
        expect(c4).not.toBe(c3);
        expect(c3.width).toBe(0);
        expect(c3.height).toBe(0);
        expect(getElementCanvasCacheStats().totalPixels).toBe(
          c4.width * c4.height,
        );

        // Multi-renderEnvironment swap (env1 -> env2) releases old backing store to 0 pixels
        renderElement(
          rect,
          elementsMap,
          allElementsMap,
          h.rc,
          h.destCtx,
          h.makeConfig(env2, { scale: 2, theme: THEME.DARK }),
          h.makeState({
            zoom: { value: 2 as NormalizedZoomValue },
            theme: THEME.DARK,
          }),
        );
        const c5 = elementWithCanvasCache.get(rect)!.canvas;
        expect(c5).not.toBe(c4);
        expect(c4.height).toBe(0);
        expect(c4.width * c4.height).toBe(0);
        expect(getElementCanvasCacheStats().entryCount).toBe(1);
        expect(getElementCanvasCacheStats().totalPixels).toBe(
          c5.width * c5.height,
        );

        // 2. ShapeCache.delete explicitly deletes + zeroes backing store + decrements stats
        ShapeCache.delete(rect);
        expect(elementWithCanvasCache.get(rect)).toBeUndefined();
        expect(c5.width).toBe(0);
        expect(c5.height).toBe(0);
        expect(getElementCanvasCacheStats()).toEqual({
          entryCount: 0,
          totalPixels: 0,
          maxPixels: DEFAULT_ELEMENT_CANVAS_CACHE_MAX_PIXELS,
        });

        // 3. isExporting: true isolation (must NOT evict/zero live editor bitmaps)
        const liveCfg = h.makeConfig(env1, {
          canvasBackgroundColor: "#ffffff",
          theme: THEME.LIGHT,
          isExporting: false,
        });
        const liveState = h.makeState({ theme: THEME.LIGHT });
        renderElement(
          rect,
          elementsMap,
          allElementsMap,
          h.rc,
          h.destCtx,
          liveCfg,
          liveState,
        );
        renderElement(
          outlineArrow,
          elementsMap,
          allElementsMap,
          h.rc,
          h.destCtx,
          liveCfg,
          liveState,
        );
        const liveRectCanvas = elementWithCanvasCache.get(rect)!.canvas;
        const liveArrowCanvas =
          elementWithCanvasCache.get(outlineArrow)!.canvas;
        const statsBeforeExport = getElementCanvasCacheStats();
        expect(statsBeforeExport.entryCount).toBe(2);

        const exportCfg = h.makeConfig(env1, {
          canvasBackgroundColor: "#123456",
          theme: THEME.DARK,
          isExporting: true,
        });
        const exportState = h.makeState({ theme: THEME.DARK });
        renderElement(
          rect,
          elementsMap,
          allElementsMap,
          h.rc,
          h.destCtx,
          exportCfg,
          exportState,
        );
        renderElement(
          outlineArrow,
          elementsMap,
          allElementsMap,
          h.rc,
          h.destCtx,
          exportCfg,
          exportState,
        );
        ShapeCache.generateElementShape(outlineArrow, {
          isExporting: true,
          theme: THEME.DARK,
          canvasBackgroundColor: "#123456",
          embedsValidationStatus: new Map(),
        });

        // Live editor canvases and stats MUST be 100% untouched
        expect(elementWithCanvasCache.get(rect)?.canvas).toBe(liveRectCanvas);
        expect(elementWithCanvasCache.get(outlineArrow)?.canvas).toBe(
          liveArrowCanvas,
        );
        expect(liveRectCanvas.width).toBeGreaterThan(0);
        expect(liveArrowCanvas.width).toBeGreaterThan(0);
        expect(getElementCanvasCacheStats()).toEqual(statsBeforeExport);

        // Non-exporting ShapeCache.generateElementShape invalidation on #39 outline arrow
        // with changed canvasBackgroundColor MUST release old arrow bitmap immediately
        ShapeCache.generateElementShape(outlineArrow, {
          isExporting: false,
          theme: THEME.LIGHT,
          canvasBackgroundColor: "#123456",
          embedsValidationStatus: new Map(),
        });
        expect(elementWithCanvasCache.get(outlineArrow)).toBeUndefined();
        expect(liveArrowCanvas.width).toBe(0);
        expect(liveArrowCanvas.height).toBe(0);
        expect(getElementCanvasCacheStats()).toEqual({
          entryCount: 1,
          totalPixels: liveRectCanvas.width * liveRectCanvas.height,
          maxPixels: DEFAULT_ELEMENT_CANVAS_CACHE_MAX_PIXELS,
        });

        // 4. Crop editor temporary uncroppedElementCanvas is released immediately in finally
        const { env: cropEnv, canvases: cropCanvases } = h.createTrackedEnv();
        const imgCfg = h.makeConfig(cropEnv, { imageCache });
        renderElement(
          croppedImg,
          elementsMap,
          allElementsMap,
          h.rc,
          h.destCtx,
          imgCfg,
          h.makeState({ croppingElementId: null }),
        );
        const cachedCroppedCanvas =
          elementWithCanvasCache.get(croppedImg)!.canvas;
        expect(cachedCroppedCanvas.width).toBeGreaterThan(0);
        const statsBeforeCrop = getElementCanvasCacheStats();
        const canvasesBeforeCrop = cropCanvases.length;

        h.resetBlitMetrics();
        renderElement(
          croppedImg,
          elementsMap,
          allElementsMap,
          h.rc,
          h.destCtx,
          imgCfg,
          h.makeState({ croppingElementId: croppedImg.id }),
        );

        expect(cropCanvases.length).toBe(canvasesBeforeCrop + 1);
        const tempUncroppedCanvas = cropCanvases[cropCanvases.length - 1];
        expect(tempUncroppedCanvas).not.toBe(cachedCroppedCanvas);
        // Temporary uncropped canvas MUST be zeroed immediately after both blits finish
        expect(tempUncroppedCanvas.width).toBe(0);
        expect(tempUncroppedCanvas.height).toBe(0);
        // Both faded + clipped crop blits drew non-zero sources
        const cropBlitMetrics = h.getBlitMetrics();
        expect(cropBlitMetrics.drawImageCalls).toBe(2);
        expect(cropBlitMetrics.zeroSizedSourceBlits).toBe(0);
        // Cached cropped image bitmap and LRU stats remain untouched
        expect(elementWithCanvasCache.get(croppedImg)?.canvas).toBe(
          cachedCroppedCanvas,
        );
        expect(cachedCroppedCanvas.width).toBeGreaterThan(0);
        expect(cachedCroppedCanvas.height).toBeGreaterThan(0);
        expect(getElementCanvasCacheStats()).toEqual(statsBeforeCrop);

        // -----------------------------------------------------------------
        // 5. [P0 #1] Curved arrow after ShapeCache.destroy() must NOT blit 0x0
        // -----------------------------------------------------------------
        const curvedArrow = newArrowElement({
          type: "arrow",
          x: 40,
          y: 40,
          width: 160,
          height: 60,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(80, -30),
            pointFrom<LocalPoint>(160, 60),
          ],
          roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
          endArrowhead: "arrow",
          elbowed: false,
          seed: 24_240,
          version: 1,
          versionNonce: 24_240,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
        curvedArrow.id = "s24c-curved-arrow";
        const arrowOrdered = syncInvalidIndices([curvedArrow]);
        const arrowAllMap = toBrandedType<NonDeletedSceneElementsMap>(
          arrayToMap(arrowOrdered),
        );
        const arrowRenderMap = toBrandedType<RenderableElementsMap>(
          arrayToMap(arrowOrdered),
        );
        const arrowCfg = h.makeConfig(env1);
        const arrowState = h.makeState();

        h.resetBlitMetrics();
        renderElement(
          curvedArrow,
          arrowRenderMap,
          arrowAllMap,
          h.rc,
          h.destCtx,
          arrowCfg,
          arrowState,
        );
        const arrowCanvasBeforeDestroy =
          elementWithCanvasCache.get(curvedArrow)!.canvas;
        expect(arrowCanvasBeforeDestroy.width).toBeGreaterThan(0);
        expect(h.getBlitMetrics().zeroSizedSourceBlits).toBe(0);

        // Clearing ShapeCache leaves elementWithCanvasCache populated; re-rendering
        // MUST regenerate cleanly instead of zeroing the in-flight canvas mid-blit!
        ShapeCache.destroy();
        h.resetBlitMetrics();
        renderElement(
          curvedArrow,
          arrowRenderMap,
          arrowAllMap,
          h.rc,
          h.destCtx,
          arrowCfg,
          arrowState,
        );
        const arrowCanvasAfterDestroy =
          elementWithCanvasCache.get(curvedArrow)!.canvas;
        expect(arrowCanvasAfterDestroy).not.toBe(arrowCanvasBeforeDestroy);
        expect(arrowCanvasAfterDestroy.width).toBeGreaterThan(0);
        expect(arrowCanvasAfterDestroy.height).toBeGreaterThan(0);
        expect(arrowCanvasBeforeDestroy.width).toBe(0);
        expect(arrowCanvasBeforeDestroy.height).toBe(0);
        expect(h.getBlitMetrics().drawImageCalls).toBe(1);
        expect(h.getBlitMetrics().zeroSizedSourceBlits).toBe(0);

        // -----------------------------------------------------------------
        // 6. [P1 #1] Throwing drawElementOnCanvas releases newly minted canvas
        //    and zero-sized element mints zero throwaway canvases
        // -----------------------------------------------------------------
        const statsBeforeError = getElementCanvasCacheStats();
        const canvasesBeforeError = h.mintedCanvases.length;
        const brokenRect = h.makeRect("s24c-broken", 10, 10, 120, 80, 24_245);
        const brokenOrdered = syncInvalidIndices([brokenRect]);
        const brokenAllMap = toBrandedType<NonDeletedSceneElementsMap>(
          arrayToMap(brokenOrdered),
        );
        const brokenRenderMap = toBrandedType<RenderableElementsMap>(
          arrayToMap(brokenOrdered),
        );
        const throwSpy = vi
          .spyOn(ShapeCache, "generateElementShape")
          .mockImplementationOnce(() => {
            throw new Error("simulated drawElementOnCanvas failure");
          });
        try {
          expect(() =>
            renderElement(
              brokenRect,
              brokenRenderMap,
              brokenAllMap,
              h.rc,
              h.destCtx,
              h.makeConfig(env1),
              h.makeState(),
            ),
          ).toThrow("simulated drawElementOnCanvas failure");
        } finally {
          throwSpy.mockRestore();
        }
        expect(h.mintedCanvases.length).toBe(canvasesBeforeError + 1);
        const failedCanvas = h.mintedCanvases[h.mintedCanvases.length - 1];
        expect(failedCanvas.width).toBe(0);
        expect(failedCanvas.height).toBe(0);
        expect(elementWithCanvasCache.get(brokenRect)).toBeUndefined();
        expect(getElementCanvasCacheStats()).toEqual(statsBeforeError);

        // Zero-sized canvas (zoom=0 -> cappedElementCanvasSize returns 0x0):
        // must return early BEFORE calling environment.createCanvas()!
        const canvasesBeforeZero = h.mintedCanvases.length;
        const zeroRect = h.makeRect("s24c-zero", 0, 0, 50, 50, 24_246);
        const zeroOrdered = syncInvalidIndices([zeroRect]);
        const zeroAllMap = toBrandedType<NonDeletedSceneElementsMap>(
          arrayToMap(zeroOrdered),
        );
        const zeroRenderMap = toBrandedType<RenderableElementsMap>(
          arrayToMap(zeroOrdered),
        );
        renderElement(
          zeroRect,
          zeroRenderMap,
          zeroAllMap,
          h.rc,
          h.destCtx,
          h.makeConfig(env1),
          h.makeState({ zoom: { value: 0 as NormalizedZoomValue } }),
        );
        expect(h.mintedCanvases.length).toBe(canvasesBeforeZero);
        expect(elementWithCanvasCache.get(zeroRect)).toBeUndefined();
        expect(getElementCanvasCacheStats()).toEqual(statsBeforeError);
      } finally {
        setElementCanvasCacheMaxPixels(DEFAULT_ELEMENT_CANVAS_CACHE_MAX_PIXELS);
        clearElementCanvasCache();
      }
    });
  });

  describe("Suite 25: Perf Shot #6 — Batched Canvas2D state hoisting (getTransform, lazy setTransform, imageSmoothingEnabled, globalAlpha) & drag-backdrop parity", () => {
    type S25ClipRect = {
      x: number;
      y: number;
      w: number;
      h: number;
      r: number;
    };

    type S25BlitRecord = {
      source: CanvasImageSource;
      dx: number;
      dy: number;
      dw: number;
      dh: number;
      matrix: readonly [number, number, number, number, number, number];
      imageSmoothingEnabled: boolean;
      globalAlpha: number;
      activeClip: S25ClipRect | null;
      clipRule: CanvasFillRule | null;
    };

    type S25SavedState = {
      a: number;
      b: number;
      c: number;
      d: number;
      e: number;
      f: number;
      imageSmoothingEnabled: boolean;
      globalAlpha: number;
      activeClip: S25ClipRect | null;
      clipRule: CanvasFillRule | null;
      strokeStyle: string;
      fillStyle: string;
      lineWidth: number;
      globalCompositeOperation: GlobalCompositeOperation;
    };

    const createS25StateRecorder = (
      ownerDoc: Document,
      pixelWidth: number,
      pixelHeight: number,
      opts?: {
        scaleFactor?: number;
        omitGetTransform?: boolean;
        onDrawImage?: (source: CanvasImageSource) => void;
      },
    ) => {
      const canvas = ownerDoc.createElement("canvas");
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;

      const scaleFactor = opts?.scaleFactor ?? 1;
      let a = 1;
      let b = 0;
      let c = 0;
      let d = 1;
      let e = 0;
      let f = 0;
      let imageSmoothingEnabled = true;
      let globalAlpha = 1;
      let activeClip: S25ClipRect | null = null;
      let pendingClip: S25ClipRect | null = null;
      let clipRule: CanvasFillRule | null = null;
      let strokeStyle = "#000000";
      let fillStyle = "#000000";
      let lineWidth = 1;
      let globalCompositeOperation: GlobalCompositeOperation = "source-over";
      const stack: S25SavedState[] = [];

      let saveCount = 0;
      let restoreCount = 0;
      let vectorOpCount = 0;
      const drawImages: S25BlitRecord[] = [];

      const toSceneClip = (
        x: number,
        y: number,
        w: number,
        h: number,
        r: number,
      ): S25ClipRect => ({
        x: (a * x + e) / scaleFactor,
        y: (d * y + f) / scaleFactor,
        w: (a * w) / scaleFactor,
        h: (d * h) / scaleFactor,
        r: (a * r) / scaleFactor,
      });

      const ctxImpl: Record<string, unknown> = {
        canvas,
        get strokeStyle() {
          return strokeStyle;
        },
        set strokeStyle(v: string) {
          strokeStyle = String(v);
        },
        get fillStyle() {
          return fillStyle;
        },
        set fillStyle(v: string) {
          fillStyle = String(v);
        },
        get lineWidth() {
          return lineWidth;
        },
        set lineWidth(v: number) {
          lineWidth = v;
        },
        get globalAlpha() {
          return globalAlpha;
        },
        set globalAlpha(v: number) {
          globalAlpha = v;
        },
        get imageSmoothingEnabled() {
          return imageSmoothingEnabled;
        },
        set imageSmoothingEnabled(v: boolean) {
          imageSmoothingEnabled = v;
        },
        get globalCompositeOperation() {
          return globalCompositeOperation;
        },
        set globalCompositeOperation(v: GlobalCompositeOperation) {
          globalCompositeOperation = v;
        },
        font: "16px sans-serif",
        textAlign: "left" as CanvasTextAlign,
        textBaseline: "alphabetic" as CanvasTextBaseline,
        lineCap: "butt" as CanvasLineCap,
        lineJoin: "miter" as CanvasLineJoin,
        save() {
          saveCount++;
          stack.push({
            a,
            b,
            c,
            d,
            e,
            f,
            imageSmoothingEnabled,
            globalAlpha,
            activeClip: activeClip ? { ...activeClip } : null,
            clipRule,
            strokeStyle,
            fillStyle,
            lineWidth,
            globalCompositeOperation,
          });
        },
        restore() {
          restoreCount++;
          const prev = stack.pop();
          if (prev) {
            a = prev.a;
            b = prev.b;
            c = prev.c;
            d = prev.d;
            e = prev.e;
            f = prev.f;
            imageSmoothingEnabled = prev.imageSmoothingEnabled;
            globalAlpha = prev.globalAlpha;
            activeClip = prev.activeClip;
            clipRule = prev.clipRule;
            strokeStyle = prev.strokeStyle;
            fillStyle = prev.fillStyle;
            lineWidth = prev.lineWidth;
            globalCompositeOperation = prev.globalCompositeOperation;
          }
        },
        setTransform(
          na: number,
          nb: number,
          nc: number,
          nd: number,
          ne: number,
          nf: number,
        ) {
          a = na;
          b = nb;
          c = nc;
          d = nd;
          e = ne;
          f = nf;
        },
        resetTransform() {
          a = 1;
          b = 0;
          c = 0;
          d = 1;
          e = 0;
          f = 0;
        },
        translate(tx: number, ty: number) {
          e += a * tx + c * ty;
          f += b * tx + d * ty;
        },
        scale(sx: number, sy: number) {
          a *= sx;
          b *= sx;
          c *= sy;
          d *= sy;
        },
        rotate(angle: number) {
          const cos = Math.cos(angle);
          const sin = Math.sin(angle);
          const na = a * cos + c * sin;
          const nb = b * cos + d * sin;
          const nc = c * cos - a * sin;
          const nd = d * cos - b * sin;
          a = na;
          b = nb;
          c = nc;
          d = nd;
        },
        transform(
          m11: number,
          m12: number,
          m21: number,
          m22: number,
          dx: number,
          dy: number,
        ) {
          const na = a * m11 + c * m12;
          const nb = b * m11 + d * m12;
          const nc = a * m21 + c * m22;
          const nd = b * m21 + d * m22;
          const ne = a * dx + c * dy + e;
          const nf = b * dx + d * dy + f;
          a = na;
          b = nb;
          c = nc;
          d = nd;
          e = ne;
          f = nf;
        },
        beginPath() {
          pendingClip = null;
        },
        closePath() {},
        moveTo() {},
        lineTo() {},
        rect(x: number, y: number, w: number, h: number) {
          pendingClip = toSceneClip(x, y, w, h, 0);
        },
        roundRect(
          x: number,
          y: number,
          w: number,
          h: number,
          radii?: number | DOMPointInit | Iterable<number | DOMPointInit>,
        ) {
          const r = typeof radii === "number" ? radii : 0;
          pendingClip = toSceneClip(x, y, w, h, r);
        },
        clip(fillRule?: CanvasFillRule) {
          clipRule = fillRule ?? "nonzero";
          if (pendingClip) {
            activeClip = { ...pendingClip };
          }
        },
        setLineDash() {},
        getLineDash() {
          return [] as number[];
        },
        stroke() {
          vectorOpCount++;
        },
        fill() {
          vectorOpCount++;
        },
        fillRect() {},
        strokeRect() {
          vectorOpCount++;
        },
        clearRect() {},
        fillText() {
          vectorOpCount++;
        },
        strokeText() {
          vectorOpCount++;
        },
        measureText(text: string) {
          return { width: text.length * 8 } as TextMetrics;
        },
        arc() {},
        ellipse() {},
        quadraticCurveTo() {},
        bezierCurveTo() {},
        drawImage(
          source: CanvasImageSource,
          dx: number,
          dy: number,
          dw = 0,
          dh = 0,
        ) {
          opts?.onDrawImage?.(source);
          drawImages.push({
            source,
            dx,
            dy,
            dw,
            dh,
            matrix: [a, b, c, d, e, f],
            imageSmoothingEnabled,
            globalAlpha,
            activeClip: activeClip ? { ...activeClip } : null,
            clipRule,
          });
        },
      };

      if (!opts?.omitGetTransform) {
        ctxImpl.getTransform = () => ({ a, b, c, d, e, f } as DOMMatrix);
      }

      const context = ctxImpl as unknown as CanvasRenderingContext2D;
      Object.defineProperty(canvas, "getContext", {
        configurable: true,
        value: (type: string) => (type === "2d" ? context : null),
      });

      return {
        canvas,
        context,
        reset(baseScale = 1) {
          a = baseScale;
          b = 0;
          c = 0;
          d = baseScale;
          e = 0;
          f = 0;
          imageSmoothingEnabled = true;
          globalAlpha = 1;
          activeClip = null;
          pendingClip = null;
          clipRule = null;
          saveCount = 0;
          restoreCount = 0;
          vectorOpCount = 0;
          drawImages.length = 0;
          stack.length = 0;
        },
        getState() {
          return {
            matrix: [a, b, c, d, e, f] as readonly [
              number,
              number,
              number,
              number,
              number,
              number,
            ],
            imageSmoothingEnabled,
            globalAlpha,
            saveCount,
            restoreCount,
            stackDepth: stack.length,
            vectorOpCount,
            drawImages: drawImages.slice(),
          };
        },
      };
    };

    const createS25DecodedEnv = (
      ownerDoc: Document,
      createCanvasImpl?: () => HTMLCanvasElement,
    ): RenderEnvironment => {
      const ownerWin = ownerDoc.defaultView ?? window;
      return {
        document: ownerDoc,
        createCanvas:
          createCanvasImpl ?? (() => ownerDoc.createElement("canvas")),
        createImage: () => {
          const img = new ownerWin.Image();
          Object.defineProperties(img, {
            complete: { value: true, configurable: true },
            naturalWidth: { value: 16, configurable: true },
          });
          return img;
        },
      };
    };

    const makeS25Rect = (
      id: string,
      x: number,
      y: number,
      w: number,
      h: number,
      seed: number,
      extra?: Partial<Mutable<ExcalidrawRectangleElement>>,
    ) => {
      const rect = newElement({
        type: "rectangle",
        x,
        y,
        width: w,
        height: h,
        seed,
        version: 1,
        versionNonce: seed,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rect.id = id;
      if (extra) {
        Object.assign(rect, extra);
      }
      return rect;
    };

    const expectBlitsEqual = (
      actual: S25BlitRecord,
      expected: S25BlitRecord,
    ) => {
      expect(actual.dx).toBeCloseTo(expected.dx, 5);
      expect(actual.dy).toBeCloseTo(expected.dy, 5);
      expect(actual.dw).toBeCloseTo(expected.dw, 5);
      expect(actual.dh).toBeCloseTo(expected.dh, 5);
      for (let k = 0; k < 6; k++) {
        expect(actual.matrix[k]).toBeCloseTo(expected.matrix[k], 5);
      }
      expect(actual.imageSmoothingEnabled).toBe(expected.imageSmoothingEnabled);
      expect(actual.globalAlpha).toBeCloseTo(expected.globalAlpha, 5);
      if (expected.activeClip === null) {
        expect(actual.activeClip).toBeNull();
      } else {
        expect(actual.activeClip).not.toBeNull();
        expect(actual.activeClip!.x).toBeCloseTo(expected.activeClip.x, 5);
        expect(actual.activeClip!.y).toBeCloseTo(expected.activeClip.y, 5);
        expect(actual.activeClip!.w).toBeCloseTo(expected.activeClip.w, 5);
        expect(actual.activeClip!.h).toBeCloseTo(expected.activeClip.h, 5);
        expect(actual.activeClip!.r).toBeCloseTo(expected.activeClip.r, 5);
      }
    };

    it("(a) Per-blit exact Canvas2D state parity across all element transitions, overrides, links, frames & standalone renderElement", () => {
      try {
        clearElementCanvasCache();
        const ownerDoc = document;
        const ownerWin = ownerDoc.defaultView ?? window;
        const renderEnv = createS25DecodedEnv(ownerDoc);

        // Saved images for flipped scale=[-1, 1] and crop preview
        const flippedFileId = "s25a-flip-file" as FileId;
        const croppedFileId = "s25a-crop-file" as FileId;
        const makeMockImg = (nw: number, nh: number) => {
          const img = new ownerWin.Image();
          Object.defineProperties(img, {
            complete: { value: true, configurable: true },
            naturalWidth: { value: nw, configurable: true },
            naturalHeight: { value: nh, configurable: true },
          });
          return img;
        };
        const imageCache: StaticCanvasRenderConfig["imageCache"] = new Map([
          [
            flippedFileId,
            { image: makeMockImg(120, 80), mimeType: IMAGE_MIME_TYPES.png },
          ],
          [
            croppedFileId,
            { image: makeMockImg(240, 160), mimeType: IMAGE_MIME_TYPES.png },
          ],
        ]);

        // Consecutive snapped rects with opacity transitions 100 -> 50 -> 100
        const r1 = makeS25Rect("s25a-r1", 20, 20, 60, 40, 25_001, {
          opacity: 100,
        });
        const r2 = makeS25Rect("s25a-r2", 100, 20, 60, 40, 25_002, {
          opacity: 50,
        });
        const r3 = makeS25Rect("s25a-r3", 180, 20, 60, 40, 25_003, {
          opacity: 100,
        });

        // Unrotated container with bound text (opacity 50)
        const cBox = makeS25Rect("s25a-cbox", 260, 20, 110, 56, 25_004, {
          opacity: 50,
          boundElements: [{ id: "s25a-ctxt", type: "text" }],
        });
        const cTxt = newTextElement({
          x: 274,
          y: 36,
          text: "Bound50",
          originalText: "Bound50",
          containerId: cBox.id,
          fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
          fontSize: 16,
          opacity: 50,
          seed: 25_005,
          version: 1,
          versionNonce: 25_005,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
        cTxt.id = "s25a-ctxt";
        cTxt.width = 80;
        cTxt.height = 24;

        // Rotated shape between snapped rects
        const rotShape = makeS25Rect("s25a-rot", 400, 20, 70, 44, 25_006, {
          angle: 0.4 as Radians,
        });
        const r4 = makeS25Rect("s25a-r4", 490, 20, 60, 40, 25_007);

        // FreeDraw stroke immediately after snapped rect -> MUST keep imageSmoothingEnabled === true!
        const fdStroke = newFreeDrawElement({
          type: "freedraw",
          x: 20,
          y: 100,
          width: 90,
          height: 36,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(30, 24),
            pointFrom<LocalPoint>(65, 8),
            pointFrom<LocalPoint>(90, 36),
          ],
          pressures: [],
          simulatePressure: true,
          seed: 25_008,
          version: 1,
          versionNonce: 25_008,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawFreeDrawElement>>;
        fdStroke.id = "s25a-fd";
        const r5 = makeS25Rect("s25a-r5", 130, 100, 60, 40, 25_009);

        // Flipped image & cropped image between snapped rects
        const flippedImg = newImageElement({
          type: "image",
          x: 210,
          y: 100,
          width: 80,
          height: 50,
          fileId: flippedFileId,
          status: "saved",
          scale: [-1, 1],
          seed: 25_010,
          version: 1,
          versionNonce: 25_010,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawImageElement>>;
        flippedImg.id = "s25a-flip-img";

        const croppedImg = newImageElement({
          type: "image",
          x: 310,
          y: 100,
          width: 90,
          height: 60,
          fileId: croppedFileId,
          status: "saved",
          scale: [1, 1],
          crop: {
            x: 30,
            y: 20,
            width: 90,
            height: 60,
            naturalWidth: 240,
            naturalHeight: 160,
          },
          seed: 25_011,
          version: 1,
          versionNonce: 25_011,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawImageElement>>;
        croppedImg.id = "s25a-crop-img";
        const r6 = makeS25Rect("s25a-r6", 420, 100, 60, 40, 25_012);

        // Curved arrow with bound text (even-odd hole clip!)
        const curvedArrow = newArrowElement({
          type: "arrow",
          x: 20,
          y: 190,
          width: 220,
          height: 60,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(110, 40),
            pointFrom<LocalPoint>(220, 10),
          ],
          roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
          endArrowhead: "arrow",
          elbowed: false,
          boundElements: [{ id: "s25a-arrow-txt", type: "text" }],
          seed: 25_013,
          version: 1,
          versionNonce: 25_013,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
        curvedArrow.id = "s25a-arrow";

        const arrowTxt = newTextElement({
          x: 90,
          y: 205,
          text: "Edge",
          originalText: "Edge",
          containerId: curvedArrow.id,
          fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
          fontSize: 16,
          seed: 25_014,
          version: 1,
          versionNonce: 25_014,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
        arrowTxt.id = "s25a-arrow-txt";
        arrowTxt.width = 48;
        arrowTxt.height = 20;

        // Frame A with normal child, linked child, non-clippable arrow, and trailing child
        const frameA = newFrameElement({
          x: 280,
          y: 190,
          width: 300,
          height: 180,
          name: "S25 Frame",
          seed: 25_015,
          version: 1,
          versionNonce: 25_015,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
        frameA.id = "s25a-frame";

        const fa1 = makeS25Rect("s25a-fa1", 300, 210, 50, 36, 25_016, {
          frameId: frameA.id,
        });
        const faLinked = makeS25Rect("s25a-falink", 365, 210, 50, 36, 25_017, {
          frameId: frameA.id,
          link: "https://example.com",
        });
        const faArrow = newArrowElement({
          type: "arrow",
          x: 430,
          y: 220,
          width: 80,
          height: 20,
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(80, 20)],
          endArrowhead: "arrow",
          elbowed: false,
          frameId: frameA.id,
          seed: 25_018,
          version: 1,
          versionNonce: 25_018,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
        faArrow.id = "s25a-fa-arr";
        const fa2 = makeS25Rect("s25a-fa2", 300, 270, 50, 36, 25_019, {
          frameId: frameA.id,
        });

        const ordered = syncInvalidIndices([
          r1,
          r2,
          r3,
          cBox,
          cTxt,
          rotShape,
          r4,
          fdStroke,
          r5,
          flippedImg,
          croppedImg,
          r6,
          curvedArrow,
          arrowTxt,
          fa1,
          faLinked,
          faArrow,
          fa2,
          frameA,
        ]);
        const elementsMap = toBrandedType<RenderableElementsMap>(
          arrayToMap(ordered),
        );
        const allElementsMap = toBrandedType<NonDeletedSceneElementsMap>(
          arrayToMap(ordered),
        );

        const matrixConfigs: Array<{
          scale: number;
          shouldCacheIgnoreZoom: boolean;
          overrides?: ElementRenderOverrides;
        }> = [
          { scale: 2, shouldCacheIgnoreZoom: false },
          { scale: 2, shouldCacheIgnoreZoom: true },
          { scale: 1, shouldCacheIgnoreZoom: false },
          { scale: 1, shouldCacheIgnoreZoom: true },
          {
            scale: 2,
            shouldCacheIgnoreZoom: false,
            overrides: new Map([
              [cBox.id, { offset: { x: 18, y: -12 }, opacity: 40 }],
            ]),
          },
        ];

        for (const cfg of matrixConfigs) {
          const baseScale = cfg.scale;
          const renderConfig: StaticCanvasRenderConfig = {
            canvasBackgroundColor: "#ffffff",
            scale: cfg.scale,
            renderEnvironment: renderEnv,
            imageCache,
            renderGrid: false,
            isExporting: false,
            embedsValidationStatus: new Map(),
            elementsPendingErasure: new Set(),
            pendingFlowchartNodes: null,
            theme: THEME.LIGHT,
            elementRenderOverrides: cfg.overrides,
          };
          const appState = createAppState({
            width: 700,
            height: 450,
            scrollX: 7,
            scrollY: -5,
            zoom: { value: 1 as NormalizedZoomValue },
            shouldCacheIgnoreZoom: cfg.shouldCacheIgnoreZoom,
            croppingElementId: croppedImg.id,
            frameRendering: {
              enabled: true,
              clip: true,
              outline: true,
              name: true,
            },
          });

          // 1. Batched renderStaticScene pass
          const batchRec = createS25StateRecorder(
            ownerDoc,
            700 * cfg.scale,
            450 * cfg.scale,
            { scaleFactor: cfg.scale },
          );
          StaticScene.renderStaticScene({
            canvas: batchRec.canvas,
            rc: rough.canvas(batchRec.canvas),
            elementsMap,
            allElementsMap,
            visibleElements: ordered,
            scale: cfg.scale,
            appState,
            renderConfig,
          });
          const batchState = batchRec.getState();

          // Post-render context MUST be 100% clean!
          expect(batchState.saveCount).toBe(batchState.restoreCount);
          expect(batchState.stackDepth).toBe(0);
          expect(batchState.imageSmoothingEnabled).toBe(true);
          expect(batchState.globalAlpha).toBe(1);
          expect(batchState.matrix).toEqual([baseScale, 0, 0, baseScale, 0, 0]);

          // 2. Independent standalone per-element renderElement reference pass (no batchState)
          const snappedState = RendererHelpers.snapScrollToDevicePixels(
            appState,
            cfg.scale,
          );
          const findBatchBlit = (el: NonDeletedExcalidrawElement) => {
            const c = elementWithCanvasCache.get(el)?.canvas;
            expect(c).toBeDefined();
            return batchState.drawImages.find((d) => d.source === c);
          };

          const refSingleElement = (
            el: NonDeletedExcalidrawElement,
            clipFrame: ExcalidrawFrameElement | null,
          ): S25BlitRecord => {
            const singleRec = createS25StateRecorder(
              ownerDoc,
              700 * cfg.scale,
              450 * cfg.scale,
              { scaleFactor: cfg.scale },
            );
            singleRec.reset(baseScale);
            if (clipFrame) {
              singleRec.context.save();
              StaticScene.frameClip(
                clipFrame,
                singleRec.context,
                renderConfig,
                snappedState,
              );
            }
            renderElement(
              el,
              elementsMap,
              allElementsMap,
              rough.canvas(singleRec.canvas),
              singleRec.context,
              renderConfig,
              snappedState,
            );
            if (clipFrame) {
              singleRec.context.restore();
            }
            const st = singleRec.getState();
            expect(st.saveCount).toBe(st.restoreCount);
            expect(st.stackDepth).toBe(0);
            expect(st.imageSmoothingEnabled).toBe(true);
            expect(st.globalAlpha).toBe(1);
            expect(st.matrix).toEqual([baseScale, 0, 0, baseScale, 0, 0]);
            expect(st.drawImages).toHaveLength(1);
            return st.drawImages[0];
          };

          // Assert bit-exact per-blit parity for every non-cropped element against standalone renderElement
          const parityPairs: Array<
            [NonDeletedExcalidrawElement, ExcalidrawFrameElement | null]
          > = [
            [r1, null],
            [r2, null],
            [r3, null],
            [cBox, null],
            [cTxt, null],
            [rotShape, null],
            [r4, null],
            [fdStroke, null],
            [r5, null],
            [flippedImg, null],
            [r6, null],
            [curvedArrow, null],
            [arrowTxt, null],
            [fa1, frameA],
            [faLinked, frameA],
            [faArrow, null],
            [fa2, frameA],
          ];
          for (const [el, clipFrame] of parityPairs) {
            const actual = findBatchBlit(el);
            expect(actual).toBeDefined();
            const expected = refSingleElement(el, clipFrame);
            expectBlitsEqual(actual!, expected);
          }

          // Explicit high-signal transition assertions:
          const expectedSnappedSmooth = cfg.shouldCacheIgnoreZoom;
          expect(findBatchBlit(r1)!.imageSmoothingEnabled).toBe(
            expectedSnappedSmooth,
          );
          expect(findBatchBlit(r2)!.globalAlpha).toBeCloseTo(0.5, 5);
          expect(findBatchBlit(r3)!.globalAlpha).toBeCloseTo(1, 5);
          // Container uses its override opacity (0.4), while bound text keeps its own opacity (0.5)
          // and inherits ONLY container's position offset (verified via expectBlitsEqual above!)
          const expectedBoxAlpha = cfg.overrides ? 0.4 : 0.5;
          expect(findBatchBlit(cBox)!.globalAlpha).toBeCloseTo(
            expectedBoxAlpha,
            5,
          );
          expect(findBatchBlit(cTxt)!.globalAlpha).toBeCloseTo(0.5, 5);
          // Rotated shape & freedraw stroke MUST have imageSmoothingEnabled === true!
          expect(findBatchBlit(rotShape)!.imageSmoothingEnabled).toBe(true);
          expect(findBatchBlit(r4)!.imageSmoothingEnabled).toBe(
            expectedSnappedSmooth,
          );
          expect(findBatchBlit(fdStroke)!.imageSmoothingEnabled).toBe(true);
          expect(findBatchBlit(r5)!.imageSmoothingEnabled).toBe(
            expectedSnappedSmooth,
          );
          // Flipped image negative determinant
          const flipM = findBatchBlit(flippedImg)!.matrix;
          expect(flipM[0] * flipM[3] - flipM[1] * flipM[2]).toBeLessThan(0);
          // Cropped image emits 2 blits between flippedImg and r6: faded (0.1) + clipped (1.0)
          const flipIdx = batchState.drawImages.findIndex(
            (d) => d.source === elementWithCanvasCache.get(flippedImg)?.canvas,
          );
          const r6Idx = batchState.drawImages.findIndex(
            (d) => d.source === elementWithCanvasCache.get(r6)?.canvas,
          );
          expect(r6Idx).toBe(flipIdx + 3);
          expect(batchState.drawImages[flipIdx + 1].globalAlpha).toBeCloseTo(
            0.1,
            5,
          );
          expect(batchState.drawImages[flipIdx + 2].globalAlpha).toBeCloseTo(
            1,
            5,
          );
          expect(batchState.drawImages[flipIdx + 2].activeClip).not.toBeNull();
          // Arrow bound-text even-odd clip hole
          expect(findBatchBlit(curvedArrow)!.clipRule).toBe("evenodd");
          // Link icon after faLinked is UNCLIPPED with globalAlpha === 1, followed by unclipped faArrow & clipped fa2
          const faLinkIdx = batchState.drawImages.findIndex(
            (d) => d.source === elementWithCanvasCache.get(faLinked)?.canvas,
          );
          expect(batchState.drawImages[faLinkIdx].activeClip).not.toBeNull();
          expect(batchState.drawImages[faLinkIdx + 1].activeClip).toBeNull();
          expect(batchState.drawImages[faLinkIdx + 1].globalAlpha).toBeCloseTo(
            1,
            5,
          );
          expect(findBatchBlit(faArrow)!.activeClip).toBeNull();
          expect(findBatchBlit(fa2)!.activeClip).not.toBeNull();
        }
      } finally {
        clearElementCanvasCache();
      }
    });

    it("(b) Exception isolation mid-batch, missing getTransform fallback, and isExporting: true isolation", () => {
      try {
        clearElementCanvasCache();
        const ownerDoc = document;
        const renderEnv = createS25DecodedEnv(ownerDoc);

        const s1 = makeS25Rect("s25b-s1", 20, 20, 60, 40, 25_101, {
          opacity: 100,
        });
        const sThrow = makeS25Rect("s25b-throw", 100, 20, 60, 40, 25_102, {
          opacity: 50,
        });
        const rotAfter = makeS25Rect("s25b-rot", 180, 20, 60, 40, 25_103, {
          angle: 0.4 as Radians,
          opacity: 100,
        });
        const fdAfter = newFreeDrawElement({
          type: "freedraw",
          x: 260,
          y: 20,
          width: 70,
          height: 30,
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(70, 30)],
          pressures: [],
          simulatePressure: true,
          seed: 25_104,
          version: 1,
          versionNonce: 25_104,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawFreeDrawElement>>;
        fdAfter.id = "s25b-fd";
        const sAfter = makeS25Rect("s25b-after", 360, 20, 60, 40, 25_105, {
          opacity: 100,
        });

        const ordered = syncInvalidIndices([
          s1,
          sThrow,
          rotAfter,
          fdAfter,
          sAfter,
        ]);
        const elementsMap = toBrandedType<RenderableElementsMap>(
          arrayToMap(ordered),
        );
        const allElementsMap = toBrandedType<NonDeletedSceneElementsMap>(
          arrayToMap(ordered),
        );

        const renderConfig: StaticCanvasRenderConfig = {
          canvasBackgroundColor: "#ffffff",
          scale: 2,
          renderEnvironment: renderEnv,
          imageCache: new Map(),
          renderGrid: false,
          isExporting: false,
          embedsValidationStatus: new Map(),
          elementsPendingErasure: new Set(),
          pendingFlowchartNodes: null,
          theme: THEME.LIGHT,
        };
        const appState = createAppState({
          width: 600,
          height: 200,
          scrollX: 0,
          scrollY: 0,
          zoom: { value: 1 as NormalizedZoomValue },
          shouldCacheIgnoreZoom: false,
        });

        // 1. Warm caches & capture clean reference blits for rotAfter, fdAfter, sAfter
        const cleanRec = createS25StateRecorder(ownerDoc, 1200, 400, {
          scaleFactor: 2,
        });
        StaticScene.renderStaticScene({
          canvas: cleanRec.canvas,
          rc: rough.canvas(cleanRec.canvas),
          elementsMap,
          allElementsMap,
          visibleElements: ordered,
          scale: 2,
          appState,
          renderConfig,
        });
        const cleanBlits = cleanRec.getState().drawImages;

        // Throw inside drawImage on sThrow (while snapped transform is dirty, smoothing=false, alpha=0.5)
        const poisonCanvas = elementWithCanvasCache.get(sThrow)!.canvas;
        const throwRec = createS25StateRecorder(ownerDoc, 1200, 400, {
          scaleFactor: 2,
          onDrawImage: (source) => {
            if (source === poisonCanvas) {
              throw new Error("simulated dirty-state batch drawImage failure");
            }
          },
        });
        const consoleErrorSpy = vi
          .spyOn(console, "error")
          .mockImplementation(() => {});
        let errorCalls: unknown[][] = [];
        try {
          StaticScene.renderStaticScene({
            canvas: throwRec.canvas,
            rc: rough.canvas(throwRec.canvas),
            elementsMap,
            allElementsMap,
            visibleElements: ordered,
            scale: 2,
            appState,
            renderConfig,
          });
          errorCalls = consoleErrorSpy.mock.calls.slice();
        } finally {
          consoleErrorSpy.mockRestore();
        }

        expect(errorCalls).toHaveLength(1);
        expect(errorCalls[0][1]).toBe(sThrow.id);

        const throwState = throwRec.getState();
        // Post-render context MUST have exact clean base matrix, smoothing=true, alpha=1, balanced stack
        expect(throwState.saveCount).toBe(throwState.restoreCount);
        expect(throwState.stackDepth).toBe(0);
        expect(throwState.imageSmoothingEnabled).toBe(true);
        expect(throwState.globalAlpha).toBe(1);
        expect(throwState.matrix).toEqual([2, 0, 0, 2, 0, 0]);

        // Surviving elements after throw MUST match clean reference blits 100%!
        for (const el of [s1, rotAfter, fdAfter, sAfter]) {
          const c = elementWithCanvasCache.get(el)!.canvas;
          const actual = throwState.drawImages.find((d) => d.source === c);
          const expected = cleanBlits.find((d) => d.source === c);
          expect(actual).toBeDefined();
          expect(expected).toBeDefined();
          expectBlitsEqual(actual!, expected!);
        }
        expect(
          throwState.drawImages.find(
            (d) => d.source === elementWithCanvasCache.get(rotAfter)!.canvas,
          )!.imageSmoothingEnabled,
        ).toBe(true);
        expect(
          throwState.drawImages.find(
            (d) => d.source === elementWithCanvasCache.get(fdAfter)!.canvas,
          )!.imageSmoothingEnabled,
        ).toBe(true);
        expect(
          throwState.drawImages.find(
            (d) => d.source === elementWithCanvasCache.get(sAfter)!.canvas,
          )!.imageSmoothingEnabled,
        ).toBe(false);

        // 2. Context without getTransform (undefined) falls back cleanly at scale=1 and scale=2
        for (const scaleVal of [1, 2]) {
          const noTransformRec = createS25StateRecorder(
            ownerDoc,
            600 * scaleVal,
            200 * scaleVal,
            { scaleFactor: scaleVal, omitGetTransform: true },
          );
          const noTransformConfig: StaticCanvasRenderConfig = {
            ...renderConfig,
            scale: scaleVal,
          };
          StaticScene.renderStaticScene({
            canvas: noTransformRec.canvas,
            rc: rough.canvas(noTransformRec.canvas),
            elementsMap,
            allElementsMap,
            visibleElements: ordered,
            scale: scaleVal,
            appState,
            renderConfig: noTransformConfig,
          });
          const noTfState = noTransformRec.getState();
          expect(noTfState.drawImages).toHaveLength(ordered.length);
          expect(noTfState.saveCount).toBe(noTfState.restoreCount);
          expect(noTfState.stackDepth).toBe(0);
          expect(noTfState.imageSmoothingEnabled).toBe(true);
          expect(noTfState.globalAlpha).toBe(1);
          expect(noTfState.matrix).toEqual([scaleVal, 0, 0, scaleVal, 0, 0]);
        }

        // 3. isExporting: true bypasses elementWithCanvasCache batching and draws vectors cleanly
        clearElementCanvasCache();
        const exportRec = createS25StateRecorder(ownerDoc, 600, 200);
        const exportConfig: StaticCanvasRenderConfig = {
          ...renderConfig,
          scale: 1,
          isExporting: true,
        };
        StaticScene.renderStaticScene({
          canvas: exportRec.canvas,
          rc: rough.canvas(exportRec.canvas),
          elementsMap,
          allElementsMap,
          visibleElements: ordered,
          scale: 1,
          appState,
          renderConfig: exportConfig,
        });
        const exportState = exportRec.getState();
        expect(exportState.drawImages).toHaveLength(0);
        expect(exportState.vectorOpCount).toBeGreaterThan(0);
        expect(exportState.saveCount).toBe(exportState.restoreCount);
        expect(exportState.stackDepth).toBe(0);
        expect(exportState.imageSmoothingEnabled).toBe(true);
        expect(exportState.globalAlpha).toBe(1);
        for (const el of ordered) {
          expect(elementWithCanvasCache.get(el)).toBeUndefined();
        }
      } finally {
        clearElementCanvasCache();
      }
    });

    it("(c) Steady-state drag backdrop parity across frame entry & exit (140 els across 3 unlocked frames)", () => {
      const ownerDoc = document;
      const mainRec = createS25StateRecorder(ownerDoc, 1200, 700, {
        scaleFactor: 1,
      });

      try {
        clearElementCanvasCache();

        const frames = [0, 1, 2].map((i) => {
          const fr = newFrameElement({
            x: 20 + i * 380,
            y: 30,
            width: 340,
            height: 440,
            name: `S25C Frame ${i}`,
            seed: 25_200 + i,
            version: 1,
            versionNonce: 25_200 + i,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
          fr.id = `s25c-f${i}`;
          return fr;
        });

        let seed = 25_300;
        const dragEl = makeS25Rect("s25c-drag", 365, 210, 44, 34, ++seed);
        const baseEls: NonDeletedExcalidrawElement[] = [];

        // Frame 0 (42 children + frame 0)
        for (let c = 0; c < 42; c++) {
          baseEls.push(
            makeS25Rect(
              `s25c-f0-c${c}`,
              34 + (c % 6) * 50,
              46 + Math.floor(c / 6) * 56,
              36,
              28,
              ++seed,
              { frameId: frames[0].id },
            ),
          );
        }
        baseEls.push(frames[0]);

        // Dragged element in static gap between Frame 0 and Frame 1
        baseEls.push(dragEl);

        // Frame 1 (42 children + frame 1)
        for (let c = 0; c < 42; c++) {
          baseEls.push(
            makeS25Rect(
              `s25c-f1-c${c}`,
              414 + (c % 6) * 50,
              46 + Math.floor(c / 6) * 56,
              36,
              28,
              ++seed,
              { frameId: frames[1].id },
            ),
          );
        }
        baseEls.push(frames[1]);

        // Frame 2 (42 children + frame 2)
        for (let c = 0; c < 42; c++) {
          baseEls.push(
            makeS25Rect(
              `s25c-f2-c${c}`,
              794 + (c % 6) * 50,
              46 + Math.floor(c / 6) * 56,
              36,
              28,
              ++seed,
              { frameId: frames[2].id },
            ),
          );
        }
        baseEls.push(frames[2]);

        // 10 unframed elements (total = 140 elements)
        for (let u = 0; u < 10; u++) {
          baseEls.push(
            makeS25Rect(`s25c-un-${u}`, 30 + u * 110, 520, 52, 32, ++seed),
          );
        }
        expect(baseEls.length).toBe(140);

        const orderedGap = syncInvalidIndices(baseEls);
        const gapMap = toBrandedType<RenderableElementsMap>(
          arrayToMap(orderedGap),
        );
        const gapAllMap = toBrandedType<NonDeletedSceneElementsMap>(
          arrayToMap(orderedGap),
        );

        let recordSlabs = false;
        const slabRecorders: Array<ReturnType<typeof createS25StateRecorder>> =
          [];
        const sharedEnv = createS25DecodedEnv(ownerDoc, () => {
          if (!recordSlabs) {
            return ownerDoc.createElement("canvas");
          }
          const rec = createS25StateRecorder(ownerDoc, 1200, 700, {
            scaleFactor: 1,
          });
          slabRecorders.push(rec);
          return rec.canvas;
        });

        const renderConfig: StaticCanvasRenderConfig = {
          canvasBackgroundColor: "#ffffff",
          scale: 1,
          renderEnvironment: sharedEnv,
          imageCache: new Map(),
          renderGrid: false,
          isExporting: false,
          embedsValidationStatus: new Map(),
          elementsPendingErasure: new Set(),
          pendingFlowchartNodes: null,
          theme: THEME.LIGHT,
        };

        const renderNonDragRef = (
          visibleEls: readonly NonDeletedExcalidrawElement[],
          elMap: RenderableElementsMap,
          allMap: NonDeletedSceneElementsMap,
          frameToHighlight: NonDeleted<ExcalidrawFrameElement> | null,
          isDragging: boolean,
        ) => {
          const prevRecFlag = recordSlabs;
          recordSlabs = false;
          const refRec = createS25StateRecorder(ownerDoc, 1200, 700, {
            scaleFactor: 1,
          });
          // Force non-drag or disabled backdrop via elementRenderOverrides empty? No:
          // use non-drag when frameToHighlight === null, or single-element render for highlighted dragEl
          const st = createAppState({
            width: 1200,
            height: 700,
            scrollX: 0,
            scrollY: 0,
            zoom: { value: 1 as NormalizedZoomValue },
            selectedElementIds: { [dragEl.id]: true },
            selectedElementsAreBeingDragged: isDragging,
            frameToHighlight,
            frameRendering: {
              enabled: true,
              clip: true,
              outline: true,
              name: true,
            },
          });
          // Passing a non-empty overrides map for an unrelated id disables drag backdrop
          // while keeping identical drag/highlight clipping semantics for reference!
          const refCfg: StaticCanvasRenderConfig = isDragging
            ? {
                ...renderConfig,
                elementRenderOverrides: new Map([
                  ["__s25c-nonexistent__", { offset: { x: 0, y: 0 } }],
                ]),
              }
            : renderConfig;
          StaticScene.renderStaticScene({
            canvas: refRec.canvas,
            rc: rough.canvas(refRec.canvas),
            elementsMap: elMap,
            allElementsMap: allMap,
            visibleElements: visibleEls,
            scale: 1,
            appState: st,
            renderConfig: refCfg,
          });
          recordSlabs = prevRecFlag;
          return refRec.getState();
        };

        // Reference pass for Frame 1 (warms elementWithCanvasCache too!)
        const refFrame1 = renderNonDragRef(
          orderedGap,
          gapMap,
          gapAllMap,
          null,
          false,
        );
        const canvasToId = new Map<CanvasImageSource, string>();
        for (const el of orderedGap) {
          const cached = elementWithCanvasCache.get(el);
          if (cached) {
            canvasToId.set(cached.canvas, el.id);
          }
        }
        const refBlitById = new Map<string, S25BlitRecord>();
        for (const d of refFrame1.drawImages) {
          const id = canvasToId.get(d.source);
          if (id) {
            refBlitById.set(id, d);
          }
        }
        expect(refBlitById.size).toBe(137);

        // Frame 1: Cold drag bake
        recordSlabs = true;
        const dragGapState = createAppState({
          width: 1200,
          height: 700,
          scrollX: 0,
          scrollY: 0,
          zoom: { value: 1 as NormalizedZoomValue },
          selectedElementIds: { [dragEl.id]: true },
          selectedElementsAreBeingDragged: true,
          frameToHighlight: null,
          frameRendering: {
            enabled: true,
            clip: true,
            outline: true,
            name: true,
          },
        });
        StaticScene.renderStaticScene({
          canvas: mainRec.canvas,
          rc: rough.canvas(mainRec.canvas),
          elementsMap: gapMap,
          allElementsMap: gapAllMap,
          visibleElements: orderedGap,
          scale: 1,
          appState: dragGapState,
          renderConfig,
        });

        expect(slabRecorders.length).toBeGreaterThanOrEqual(2);
        const mainF1 = mainRec.getState();
        expect(mainF1.saveCount).toBe(mainF1.restoreCount);
        expect(mainF1.stackDepth).toBe(0);
        expect(mainF1.imageSmoothingEnabled).toBe(true);
        expect(mainF1.globalAlpha).toBe(1);
        for (const sr of slabRecorders) {
          const st = sr.getState();
          expect(st.saveCount).toBe(st.restoreCount);
          expect(st.stackDepth).toBe(0);
          expect(st.imageSmoothingEnabled).toBe(true);
          expect(st.globalAlpha).toBe(1);
        }

        // Every element across slabs + live slice matches non-drag reference!
        const dragF1ById = new Map<string, S25BlitRecord>();
        for (const sr of slabRecorders) {
          for (const d of sr.getState().drawImages) {
            const id = canvasToId.get(d.source);
            if (id) {
              dragF1ById.set(id, d);
            }
          }
        }
        for (const d of mainF1.drawImages) {
          const id = canvasToId.get(d.source);
          if (id) {
            dragF1ById.set(id, d);
          }
        }
        expect(dragF1ById.size).toBe(refBlitById.size);
        for (const [id, expected] of refBlitById.entries()) {
          expectBlitsEqual(dragF1ById.get(id)!, expected);
        }

        // Frames 2-5: 100% slab cache hit while dragging inside static gap
        const slabsAfterF1 = slabRecorders.length;
        const bakedSlabSet = new Set(slabRecorders.map((r) => r.canvas));
        for (let step = 2; step <= 5; step++) {
          dragEl.x += 6;
          dragEl.version += 1;
          dragEl.versionNonce = ++seed;
          mainRec.reset();
          StaticScene.renderStaticScene({
            canvas: mainRec.canvas,
            rc: rough.canvas(mainRec.canvas),
            elementsMap: gapMap,
            allElementsMap: gapAllMap,
            visibleElements: orderedGap,
            scale: 1,
            appState: dragGapState,
            renderConfig,
          });
          expect(slabRecorders.length).toBe(slabsAfterF1);
          const st = mainRec.getState();
          expect(st.saveCount).toBe(st.restoreCount);
          expect(st.stackDepth).toBe(0);
          expect(st.imageSmoothingEnabled).toBe(true);
          expect(st.globalAlpha).toBe(1);

          // Compare live dragEl blit directly against non-drag reference at this position
          const liveDragBlit = st.drawImages.find(
            (d) => d.source === elementWithCanvasCache.get(dragEl)?.canvas,
          );
          expect(liveDragBlit).toBeDefined();
          const slabBlits = st.drawImages.filter((d) =>
            bakedSlabSet.has(d.source as HTMLCanvasElement),
          );
          expect(slabBlits.length).toBeGreaterThanOrEqual(2);
          const refStep = renderNonDragRef(
            orderedGap,
            gapMap,
            gapAllMap,
            null,
            false,
          );
          const refDragBlit = refStep.drawImages.find(
            (d) => d.source === elementWithCanvasCache.get(dragEl)?.canvas,
          );
          expectBlitsEqual(liveDragBlit!, refDragBlit!);
        }

        // Frame 6: Drag crosses into Frame 1 (reordered before frames[1], straddling Frame 1 border, frameToHighlight = frames[1])
        dragEl.x = frames[1].x - 12;
        dragEl.y = frames[1].y + 80;
        dragEl.version += 1;
        dragEl.versionNonce = ++seed;
        const withoutDrag = orderedGap.filter((e) => e.id !== dragEl.id);
        const f1Idx = withoutDrag.findIndex((e) => e.id === frames[1].id);
        const orderedInF1 = [
          ...withoutDrag.slice(0, f1Idx),
          dragEl,
          ...withoutDrag.slice(f1Idx),
        ];
        const inF1State = createAppState({
          ...dragGapState,
          frameToHighlight: frames[1],
        });
        mainRec.reset();
        StaticScene.renderStaticScene({
          canvas: mainRec.canvas,
          rc: rough.canvas(mainRec.canvas),
          elementsMap: gapMap,
          allElementsMap: gapAllMap,
          visibleElements: orderedInF1,
          scale: 1,
          appState: inF1State,
          renderConfig,
        });
        const f6Main = mainRec.getState();
        expect(f6Main.saveCount).toBe(f6Main.restoreCount);
        expect(f6Main.stackDepth).toBe(0);
        expect(f6Main.imageSmoothingEnabled).toBe(true);
        expect(f6Main.globalAlpha).toBe(1);
        for (const sr of slabRecorders) {
          const st = sr.getState();
          expect(st.saveCount).toBe(st.restoreCount);
          expect(st.stackDepth).toBe(0);
        }
        const f6DragBlit = f6Main.drawImages.find(
          (d) => d.source === elementWithCanvasCache.get(dragEl)?.canvas,
        );
        expect(f6DragBlit).toBeDefined();
        expect(f6DragBlit!.activeClip).not.toBeNull();
        const f6Ref = renderNonDragRef(
          orderedInF1,
          gapMap,
          gapAllMap,
          frames[1],
          true,
        );
        const f6RefDragBlit = f6Ref.drawImages.find(
          (d) => d.source === elementWithCanvasCache.get(dragEl)?.canvas,
        );
        expectBlitsEqual(f6DragBlit!, f6RefDragBlit!);

        // Frame 7: Drag exits Frame 1 back to static gap -> unclipped again, balanced stacks
        dragEl.x = 365;
        dragEl.y = 210;
        dragEl.version += 1;
        dragEl.versionNonce = ++seed;
        mainRec.reset();
        StaticScene.renderStaticScene({
          canvas: mainRec.canvas,
          rc: rough.canvas(mainRec.canvas),
          elementsMap: gapMap,
          allElementsMap: gapAllMap,
          visibleElements: orderedGap,
          scale: 1,
          appState: dragGapState,
          renderConfig,
        });
        const f7Main = mainRec.getState();
        expect(f7Main.saveCount).toBe(f7Main.restoreCount);
        expect(f7Main.stackDepth).toBe(0);
        const f7DragBlit = f7Main.drawImages.find(
          (d) => d.source === elementWithCanvasCache.get(dragEl)?.canvas,
        );
        expect(f7DragBlit).toBeDefined();
        expect(f7DragBlit!.activeClip).toBeNull();
      } finally {
        StaticScene.cancelStaticSceneThrottle(mainRec.canvas);
        clearElementCanvasCache();
      }
    });
  });

  describe("Suite 26: Perf Shot #7 — duplicateElements, zindex, groups, selection & frame linear-scaling edge parity", () => {
    const makeS26Rect = (
      id: string,
      x: number,
      y: number,
      w: number,
      h: number,
      seed: number,
      extra?: Partial<Mutable<ExcalidrawRectangleElement>>,
    ) => {
      const rect = newElement({
        type: "rectangle",
        x,
        y,
        width: w,
        height: h,
        seed,
        version: 1,
        versionNonce: seed,
        created: 1,
      }) as Mutable<ExcalidrawRectangleElement>;
      rect.id = id;
      if (extra) {
        Object.assign(rect, extra);
      }
      return rect;
    };

    const makeS26BoundText = (
      id: string,
      containerId: string,
      x: number,
      y: number,
      seed: number,
      extra?: Partial<Mutable<ExcalidrawTextElementWithContainer>>,
    ) => {
      const txt = newTextElement({
        x,
        y,
        text: id,
        originalText: id,
        containerId,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 16,
        seed,
        version: 1,
        versionNonce: seed,
        created: 1,
      }) as Mutable<ExcalidrawTextElementWithContainer>;
      txt.id = id;
      txt.width = 48;
      txt.height = 20;
      if (extra) {
        Object.assign(txt, extra);
      }
      return txt;
    };

    const makeS26Frame = (
      id: string,
      x: number,
      y: number,
      w: number,
      h: number,
      seed: number,
      extra?: Partial<Mutable<ExcalidrawFrameElement>>,
    ) => {
      const frame = newFrameElement({
        x,
        y,
        width: w,
        height: h,
        name: id,
        seed,
        version: 1,
        versionNonce: seed,
        created: 1,
      }) as Mutable<ExcalidrawFrameElement>;
      frame.id = id;
      if (extra) {
        Object.assign(frame, extra);
      }
      return frame;
    };

    const canonicalDuplicateTags = (
      elementsWithDuplicates: readonly ExcalidrawElement[],
      dupToOrig: ReadonlyMap<string, string>,
    ) =>
      elementsWithDuplicates.map((el) => {
        const orig = dupToOrig.get(el.id);
        return orig !== undefined ? `D:${orig}` : `O:${el.id}`;
      });

    it("(a) duplicateElements edge parity: caller map immutability, false selectedGroupIds, framed arrow w/ frameId:null text, 3-level nested groups, deleted tombstones & in-place vs everything", () => {
      const gInner = "s26a-g-inner" as GroupId;
      const gMid = "s26a-g-mid" as GroupId;
      const gOuter = "s26a-g-outer" as GroupId;
      const gFalse = "s26a-g-false" as GroupId;
      const gOther = "s26a-g-other" as GroupId;

      const f1 = makeS26Frame("s26a-f1", 20, 20, 320, 220, 26_001);
      const f1Child = makeS26Rect("s26a-f1-r", 40, 40, 60, 40, 26_002, {
        frameId: f1.id,
      });
      const f1DelChild = makeS26Rect("s26a-f1-del", 120, 40, 40, 40, 26_003, {
        frameId: f1.id,
        isDeleted: true,
      });
      const f1Arrow = newArrowElement({
        type: "arrow",
        x: 40,
        y: 120,
        width: 180,
        height: 10,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(180, 10)],
        endArrowhead: "arrow",
        elbowed: false,
        frameId: f1.id,
        boundElements: [{ id: "s26a-f1-arr-txt", type: "text" }],
        seed: 26_004,
        version: 1,
        versionNonce: 26_004,
        created: 1,
      }) as Mutable<ExcalidrawArrowElement>;
      f1Arrow.id = "s26a-f1-arr";
      // Framed arrow bound text intentionally has frameId: null!
      const f1ArrowTxt = makeS26BoundText(
        "s26a-f1-arr-txt",
        f1Arrow.id,
        100,
        112,
        26_005,
        { frameId: null },
      );

      // Interleaved groups + 3-level nested group + explicit-false group + deleted tombstone
      const g1a = makeS26Rect("s26a-g1-a", 400, 20, 50, 40, 26_010, {
        groupIds: [gInner, gMid, gOuter],
      });
      const gFalseA = makeS26Rect("s26a-gf-a", 470, 20, 50, 40, 26_011, {
        groupIds: [gFalse],
      });
      const delMid = makeS26Rect("s26a-del-mid", 540, 20, 40, 40, 26_012, {
        isDeleted: true,
        groupIds: [gInner, gMid, gOuter],
      });
      const g1b = makeS26Rect("s26a-g1-b", 600, 20, 50, 40, 26_013, {
        groupIds: [gInner, gMid, gOuter],
      });
      const gFalseB = makeS26Rect("s26a-gf-b", 670, 20, 50, 40, 26_014, {
        groupIds: [gFalse],
      });
      const g1c = makeS26Rect("s26a-g1-c", 740, 20, 50, 40, 26_015, {
        groupIds: [gMid, gOuter],
      });

      // Second interleaved group + standalone bound-text container
      const gOtherA = makeS26Rect("s26a-go-a", 400, 100, 50, 40, 26_016, {
        groupIds: [gOther],
      });
      const box = makeS26Rect("s26a-box", 480, 100, 90, 50, 26_017, {
        boundElements: [{ id: "s26a-box-txt", type: "text" }],
      });
      const boxTxt = makeS26BoundText("s26a-box-txt", box.id, 495, 115, 26_018);
      const gOtherB = makeS26Rect("s26a-go-b", 600, 100, 50, 40, 26_019, {
        groupIds: [gOther],
      });

      const sceneEls = syncInvalidIndices([
        f1Child,
        f1DelChild,
        f1Arrow,
        f1ArrowTxt,
        f1,
        g1a,
        gFalseA,
        delMid,
        g1b,
        gFalseB,
        g1c,
        gOtherA,
        box,
        boxTxt,
        gOtherB,
      ]);

      // 1. Caller's idsOfElementsToDuplicate Map must NOT be mutated (even when it contains a deleted element!)
      const callerIdsMap = new Map<ExcalidrawElement["id"], ExcalidrawElement>([
        [f1.id, f1],
        [delMid.id, delMid],
        [box.id, box],
      ]);
      const callerSnapshotBefore = Array.from(callerIdsMap.entries());

      const inPlaceRes = duplicateElements({
        type: "in-place",
        elements: sceneEls,
        idsOfElementsToDuplicate: callerIdsMap,
        appState: {
          editingGroupId: null,
          selectedGroupIds: {
            [gOuter]: true,
            [gFalse]: false,
            [gOther]: true,
          },
        },
        randomizeSeed: false,
      });

      // Caller Map is 100% untouched!
      expect(Array.from(callerIdsMap.entries())).toEqual(callerSnapshotBefore);
      expect(callerIdsMap.has(delMid.id)).toBe(true);
      expect(callerIdsMap.size).toBe(3);

      // Deleted elements & `false`-flagged group gFalse MUST NOT be duplicated!
      expect(inPlaceRes.origIdToDuplicateId.has(delMid.id)).toBe(false);
      expect(inPlaceRes.origIdToDuplicateId.has(f1DelChild.id)).toBe(false);
      expect(inPlaceRes.origIdToDuplicateId.has(gFalseA.id)).toBe(false);
      expect(inPlaceRes.origIdToDuplicateId.has(gFalseB.id)).toBe(false);

      // Framed arrow AND its frameId:null bound text MUST both duplicate with intact linkage & frameId semantics!
      const dupF1Id = inPlaceRes.origIdToDuplicateId.get(f1.id)!;
      const dupArrId = inPlaceRes.origIdToDuplicateId.get(f1Arrow.id)!;
      const dupArrTxtId = inPlaceRes.origIdToDuplicateId.get(f1ArrowTxt.id)!;
      expect(dupF1Id).toBeDefined();
      expect(dupArrId).toBeDefined();
      expect(dupArrTxtId).toBeDefined();
      const dupArr = inPlaceRes.duplicateElementsMap.get(
        dupArrId,
      ) as ExcalidrawArrowElement;
      const dupArrTxt = inPlaceRes.duplicateElementsMap.get(
        dupArrTxtId,
      ) as ExcalidrawTextElementWithContainer;
      expect(dupArr.frameId).toBe(dupF1Id);
      expect(dupArr.boundElements).toEqual([{ id: dupArrTxtId, type: "text" }]);
      expect(dupArrTxt.containerId).toBe(dupArrId);
      expect(dupArrTxt.frameId).toBeNull();

      // 3-level nested groups with editingGroupId=null: all 3 groupIds remapped consistently across g1a/g1b/g1c
      const dupG1a = inPlaceRes.duplicateElementsMap.get(
        inPlaceRes.origIdToDuplicateId.get(g1a.id)!,
      )!;
      const dupG1b = inPlaceRes.duplicateElementsMap.get(
        inPlaceRes.origIdToDuplicateId.get(g1b.id)!,
      )!;
      const dupG1c = inPlaceRes.duplicateElementsMap.get(
        inPlaceRes.origIdToDuplicateId.get(g1c.id)!,
      )!;
      expect(dupG1a.groupIds).toHaveLength(3);
      expect(dupG1a.groupIds).toEqual(dupG1b.groupIds);
      expect(dupG1a.groupIds[0]).not.toBe(gInner);
      expect(dupG1a.groupIds[1]).not.toBe(gMid);
      expect(dupG1a.groupIds[2]).not.toBe(gOuter);
      expect(dupG1c.groupIds).toEqual([dupG1a.groupIds[1], dupG1a.groupIds[2]]);

      // Exact canonical insertion sequence (after normalizeElementOrder groups interleaved siblings contiguously)
      expect(
        canonicalDuplicateTags(
          inPlaceRes.elementsWithDuplicates,
          inPlaceRes.duplicateIdToOrigId,
        ),
      ).toEqual([
        "O:s26a-f1-r",
        "O:s26a-f1-del",
        "O:s26a-f1-arr",
        "O:s26a-f1-arr-txt",
        "O:s26a-f1",
        "D:s26a-f1-r",
        "D:s26a-f1-arr",
        "D:s26a-f1-arr-txt",
        "D:s26a-f1",
        "O:s26a-g1-a",
        "O:s26a-del-mid",
        "O:s26a-g1-b",
        "O:s26a-g1-c",
        "D:s26a-g1-a",
        "D:s26a-g1-b",
        "D:s26a-g1-c",
        "O:s26a-gf-a",
        "O:s26a-gf-b",
        "O:s26a-go-a",
        "O:s26a-go-b",
        "D:s26a-go-a",
        "D:s26a-go-b",
        "O:s26a-box",
        "O:s26a-box-txt",
        "D:s26a-box",
        "D:s26a-box-txt",
      ]);

      // 2. 3-level nested group duplication while editing gMid: ONLY gInner remapped; gMid & gOuter preserved!
      const editingMidRes = duplicateElements({
        type: "in-place",
        elements: sceneEls,
        idsOfElementsToDuplicate: new Map([
          [g1a.id, g1a],
          [g1b.id, g1b],
        ]),
        appState: {
          editingGroupId: gMid,
          selectedGroupIds: { [gInner]: true, [gOuter]: false },
        },
        randomizeSeed: false,
      });
      const dupEditA = editingMidRes.duplicateElementsMap.get(
        editingMidRes.origIdToDuplicateId.get(g1a.id)!,
      )!;
      const dupEditB = editingMidRes.duplicateElementsMap.get(
        editingMidRes.origIdToDuplicateId.get(g1b.id)!,
      )!;
      expect(dupEditA.groupIds[0]).not.toBe(gInner);
      expect(dupEditA.groupIds[0]).toBe(dupEditB.groupIds[0]);
      expect(dupEditA.groupIds[1]).toBe(gMid);
      expect(dupEditA.groupIds[2]).toBe(gOuter);
      expect(editingMidRes.origIdToDuplicateId.has(g1c.id)).toBe(false);

      // 2b. [P1 regression] editingGroupId listed as true in selectedGroupIds MUST NOT pull in unselected siblings
      const editingSelfSelectedRes = duplicateElements({
        type: "in-place",
        elements: sceneEls,
        idsOfElementsToDuplicate: new Map([[g1a.id, g1a]]),
        appState: {
          editingGroupId: gMid,
          selectedGroupIds: { [gMid]: true },
        },
        randomizeSeed: false,
      });
      expect(
        editingSelfSelectedRes.duplicatedElements.map((e) =>
          editingSelfSelectedRes.duplicateIdToOrigId.get(e.id),
        ),
      ).toEqual([g1a.id]);
      expect(editingSelfSelectedRes.origIdToDuplicateId.has(g1b.id)).toBe(
        false,
      );
      expect(editingSelfSelectedRes.origIdToDuplicateId.has(g1c.id)).toBe(
        false,
      );

      // 3. Selecting ONLY f1Arrow (not f1) duplicates [f1Arrow, f1ArrowTxt] with intact container linkage
      const arrowOnlyRes = duplicateElements({
        type: "in-place",
        elements: sceneEls,
        idsOfElementsToDuplicate: new Map([[f1Arrow.id, f1Arrow]]),
        appState: { editingGroupId: null, selectedGroupIds: {} },
        randomizeSeed: false,
      });
      expect(
        arrowOnlyRes.duplicatedElements.map((e) =>
          arrowOnlyRes.duplicateIdToOrigId.get(e.id),
        ),
      ).toEqual([f1Arrow.id, f1ArrowTxt.id]);
      const soloDupArr = arrowOnlyRes
        .duplicatedElements[0] as ExcalidrawArrowElement;
      const soloDupTxt = arrowOnlyRes
        .duplicatedElements[1] as ExcalidrawTextElementWithContainer;
      expect(soloDupArr.boundElements).toEqual([
        { id: soloDupTxt.id, type: "text" },
      ]);
      expect(soloDupTxt.containerId).toBe(soloDupArr.id);
      expect(soloDupTxt.frameId).toBeNull();

      // 4. type: "everything" (preserveFrameChildrenOrder: false vs true)
      const everythingDefault = duplicateElements({
        type: "everything",
        elements: sceneEls,
        preserveFrameChildrenOrder: false,
        randomizeSeed: false,
      });
      expect(everythingDefault.duplicatedElements).toHaveLength(13);
      expect(
        canonicalDuplicateTags(
          everythingDefault.elementsWithDuplicates,
          everythingDefault.duplicateIdToOrigId,
        ),
      ).toEqual([
        "O:s26a-f1-r",
        "O:s26a-f1-del",
        "O:s26a-f1-arr",
        "O:s26a-f1-arr-txt",
        "O:s26a-f1",
        "D:s26a-f1-r",
        "D:s26a-f1-arr",
        "D:s26a-f1-arr-txt",
        "D:s26a-f1",
        "O:s26a-g1-a",
        "D:s26a-g1-a",
        "O:s26a-del-mid",
        "O:s26a-g1-b",
        "D:s26a-g1-b",
        "O:s26a-g1-c",
        "D:s26a-g1-c",
        "O:s26a-gf-a",
        "D:s26a-gf-a",
        "O:s26a-gf-b",
        "D:s26a-gf-b",
        "O:s26a-go-a",
        "D:s26a-go-a",
        "O:s26a-go-b",
        "D:s26a-go-b",
        "O:s26a-box",
        "O:s26a-box-txt",
        "D:s26a-box",
        "D:s26a-box-txt",
      ]);

      const everythingPreserve = duplicateElements({
        type: "everything",
        elements: sceneEls,
        preserveFrameChildrenOrder: true,
        randomizeSeed: false,
      });
      expect(everythingPreserve.duplicatedElements).toHaveLength(13);
      expect(
        canonicalDuplicateTags(
          everythingPreserve.elementsWithDuplicates,
          everythingPreserve.duplicateIdToOrigId,
        ).slice(0, 9),
      ).toEqual([
        "O:s26a-f1-r",
        "D:s26a-f1-r",
        "O:s26a-f1-del",
        "O:s26a-f1-arr",
        "O:s26a-f1-arr-txt",
        "D:s26a-f1-arr",
        "D:s26a-f1-arr-txt",
        "O:s26a-f1",
        "D:s26a-f1",
      ]);
    });

    it("(b) zindex.ts edge parity: moveOneLeft/Right & moveAllLeft/Right across nested groups, whole/partial frames, bound text, locked/deleted & boundaries", () => {
      const idsOf = (els: readonly ExcalidrawElement[]) =>
        els.map((el) => el.id);

      const runZOps = (
        rawEls: ExcalidrawElement[],
        appStateOverrides: Partial<AppState>,
      ) => {
        const makeFresh = () => {
          const clones = rawEls.map((el) => ({ ...el }));
          const ordered = syncInvalidIndices(clones);
          const scene = new Scene(ordered, { skipValidation: true });
          const appState = createAppState(appStateOverrides);
          return { ordered, scene, appState };
        };
        const a = makeFresh();
        const oneLeft = idsOf(moveOneLeft(a.ordered, a.appState, a.scene));
        const b = makeFresh();
        const oneRight = idsOf(moveOneRight(b.ordered, b.appState, b.scene));
        const c = makeFresh();
        const allLeft = idsOf(moveAllLeft(c.ordered, c.appState));
        const d = makeFresh();
        const allRight = idsOf(moveAllRight(d.ordered, d.appState));

        const expectedSortedIds = rawEls.map((e) => e.id).sort();
        for (const out of [oneLeft, oneRight, allLeft, allRight]) {
          expect(out.slice().sort()).toEqual(expectedSortedIds);
        }
        return { oneLeft, oneRight, allLeft, allRight };
      };

      // 1. Nested groups: jumping whole outer group vs editingGroupId scoped movement
      {
        const gInner = "s26b-gi" as GroupId;
        const gOuter = "s26b-go" as GroupId;
        const n0 = makeS26Rect("n0", 0, 0, 30, 30, 26_100);
        const g1 = makeS26Rect("g1", 40, 0, 30, 30, 26_101, {
          groupIds: [gInner, gOuter],
        });
        const g2 = makeS26Rect("g2", 80, 0, 30, 30, 26_102, {
          groupIds: [gInner, gOuter],
        });
        const g3 = makeS26Rect("g3", 120, 0, 30, 30, 26_103, {
          groupIds: [gOuter],
        });
        const n4 = makeS26Rect("n4", 160, 0, 30, 30, 26_104);

        // Moving n4 left outside editing group jumps the ENTIRE outer group [g1, g2, g3]!
        const outerJump = runZOps([n0, g1, g2, g3, n4], {
          selectedElementIds: { n4: true },
        });
        expect(outerJump.oneLeft).toEqual(["n0", "n4", "g1", "g2", "g3"]);
        expect(outerJump.oneRight).toEqual(["n0", "g1", "g2", "g3", "n4"]);
        expect(outerJump.allLeft).toEqual(["n4", "n0", "g1", "g2", "g3"]);
        expect(outerJump.allRight).toEqual(["n0", "g1", "g2", "g3", "n4"]);

        // Inside editingGroupId = gOuter: moving g3 left jumps inner sub-group [g1, g2],
        // and NEVER escapes gOuter past n0 or n4!
        const scopedEdit = runZOps([n0, g1, g2, g3, n4], {
          editingGroupId: gOuter,
          selectedElementIds: { g3: true },
        });
        expect(scopedEdit.oneLeft).toEqual(["n0", "g3", "g1", "g2", "n4"]);
        expect(scopedEdit.oneRight).toEqual(["n0", "g1", "g2", "g3", "n4"]);
        expect(scopedEdit.allLeft).toEqual(["n0", "g3", "g1", "g2", "n4"]);
        expect(scopedEdit.allRight).toEqual(["n0", "g1", "g2", "g3", "n4"]);
      }

      // 2. Whole frame selection vs partial frame child selection + framed arrow w/ frameId:null text
      {
        const pre = makeS26Rect("pre", 0, 0, 30, 30, 26_110);
        const f1 = makeS26Frame("f1", 50, 0, 220, 160, 26_111);
        const fc1 = makeS26Rect("fc1", 60, 20, 30, 30, 26_112, {
          frameId: f1.id,
        });
        const fc2 = makeS26Rect("fc2", 100, 20, 30, 30, 26_113, {
          frameId: f1.id,
        });
        const fArr = newArrowElement({
          type: "arrow",
          x: 60,
          y: 80,
          width: 120,
          height: 0,
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 0)],
          endArrowhead: "arrow",
          elbowed: false,
          frameId: f1.id,
          boundElements: [{ id: "fArrTxt", type: "text" }],
          seed: 26_114,
          version: 1,
          versionNonce: 26_114,
          created: 1,
        }) as Mutable<ExcalidrawArrowElement>;
        fArr.id = "fArr";
        const fArrTxt = makeS26BoundText("fArrTxt", fArr.id, 100, 72, 26_115, {
          frameId: null,
        });
        const post = makeS26Rect("post", 300, 0, 30, 30, 26_116);

        // Whole frame selected: moves [fc1, fc2, fArr, fArrTxt, f1] together across pre/post!
        const wholeFrame = runZOps([pre, fc1, fc2, fArr, fArrTxt, f1, post], {
          selectedElementIds: { f1: true },
        });
        expect(wholeFrame.oneLeft).toEqual([
          "fc1",
          "fc2",
          "fArr",
          "fArrTxt",
          "f1",
          "pre",
          "post",
        ]);
        expect(wholeFrame.oneRight).toEqual([
          "pre",
          "post",
          "fc1",
          "fc2",
          "fArr",
          "fArrTxt",
          "f1",
        ]);
        expect(wholeFrame.allLeft).toEqual([
          "fc1",
          "fc2",
          "fArr",
          "fArrTxt",
          "f1",
          "pre",
          "post",
        ]);
        expect(wholeFrame.allRight).toEqual([
          "pre",
          "post",
          "fc1",
          "fc2",
          "fArr",
          "fArrTxt",
          "f1",
        ]);

        // Partial frame selection (only fc2): stays strictly inside f1, never escapes past pre or f1!
        const partialFrame = runZOps([pre, fc1, fc2, fArr, fArrTxt, f1, post], {
          selectedElementIds: { fc2: true },
        });
        expect(partialFrame.oneLeft).toEqual([
          "pre",
          "fc2",
          "fc1",
          "fArr",
          "fArrTxt",
          "f1",
          "post",
        ]);
        expect(partialFrame.oneRight).toEqual([
          "pre",
          "fc1",
          "fArr",
          "fArrTxt",
          "fc2",
          "f1",
          "post",
        ]);
        expect(partialFrame.allLeft).toEqual([
          "pre",
          "fc2",
          "fc1",
          "fArr",
          "fArrTxt",
          "f1",
          "post",
        ]);
        expect(partialFrame.allRight).toEqual([
          "pre",
          "fc1",
          "fArr",
          "fArrTxt",
          "f1",
          "fc2",
          "post",
        ]);
      }

      // 3. Bound text pair, locked element, and interleaved deleted tombstones
      {
        const b0 = makeS26Rect("b0", 0, 0, 50, 40, 26_120, {
          boundElements: [{ id: "b0Txt", type: "text" }],
        });
        const b0Txt = makeS26BoundText("b0Txt", b0.id, 8, 8, 26_121);
        const del1 = makeS26Rect("del1", 60, 0, 20, 20, 26_122, {
          isDeleted: true,
        });
        const lockedEl = makeS26Rect("locked", 90, 0, 30, 30, 26_123, {
          locked: true,
        });
        const selA = makeS26Rect("selA", 130, 0, 30, 30, 26_124);
        const delBetween = makeS26Rect("delMid", 170, 0, 20, 20, 26_125, {
          isDeleted: true,
        });
        const selB = makeS26Rect("selB", 200, 0, 30, 30, 26_126);
        const tail = makeS26Rect("tail", 240, 0, 30, 30, 26_127);

        // Moving selA + selB (with contiguous delMid between them): delMid travels with them!
        const withDel = runZOps(
          [b0, b0Txt, del1, lockedEl, selA, delBetween, selB, tail],
          { selectedElementIds: { selA: true, selB: true } },
        );
        expect(withDel.oneLeft).toEqual([
          "b0",
          "b0Txt",
          "del1",
          "selA",
          "delMid",
          "selB",
          "locked",
          "tail",
        ]);
        expect(withDel.oneRight).toEqual([
          "b0",
          "b0Txt",
          "del1",
          "locked",
          "tail",
          "selA",
          "delMid",
          "selB",
        ]);
        expect(withDel.allLeft).toEqual([
          "selA",
          "delMid",
          "selB",
          "b0",
          "b0Txt",
          "del1",
          "locked",
          "tail",
        ]);
        expect(withDel.allRight).toEqual([
          "b0",
          "b0Txt",
          "del1",
          "locked",
          "tail",
          "selA",
          "delMid",
          "selB",
        ]);

        // Moving lockedEl left skips del1 AND jumps BOTH b0 and b0Txt together!
        const jumpBoundPair = runZOps(
          [b0, b0Txt, del1, lockedEl, selA, delBetween, selB, tail],
          { selectedElementIds: { locked: true } },
        );
        expect(jumpBoundPair.oneLeft).toEqual([
          "locked",
          "b0",
          "b0Txt",
          "del1",
          "selA",
          "delMid",
          "selB",
          "tail",
        ]);
      }

      // 4. Boundary & degenerate cases: index 0, index N-1, single element, all selected, empty selection
      {
        const e0 = makeS26Rect("e0", 0, 0, 20, 20, 26_130);
        const e1 = makeS26Rect("e1", 30, 0, 20, 20, 26_131);
        const e2 = makeS26Rect("e2", 60, 0, 20, 20, 26_132);

        const atZero = runZOps([e0, e1, e2], {
          selectedElementIds: { e0: true },
        });
        expect(atZero.oneLeft).toEqual(["e0", "e1", "e2"]);
        expect(atZero.allLeft).toEqual(["e0", "e1", "e2"]);
        expect(atZero.oneRight).toEqual(["e1", "e0", "e2"]);
        expect(atZero.allRight).toEqual(["e1", "e2", "e0"]);

        const atEnd = runZOps([e0, e1, e2], {
          selectedElementIds: { e2: true },
        });
        expect(atEnd.oneRight).toEqual(["e0", "e1", "e2"]);
        expect(atEnd.allRight).toEqual(["e0", "e1", "e2"]);
        expect(atEnd.oneLeft).toEqual(["e0", "e2", "e1"]);
        expect(atEnd.allLeft).toEqual(["e2", "e0", "e1"]);

        const allSel = runZOps([e0, e1, e2], {
          selectedElementIds: { e0: true, e1: true, e2: true },
        });
        expect(allSel.oneLeft).toEqual(["e0", "e1", "e2"]);
        expect(allSel.oneRight).toEqual(["e0", "e1", "e2"]);
        expect(allSel.allLeft).toEqual(["e0", "e1", "e2"]);
        expect(allSel.allRight).toEqual(["e0", "e1", "e2"]);

        const emptySel = runZOps([e0, e1, e2], { selectedElementIds: {} });
        expect(emptySel.oneLeft).toEqual(["e0", "e1", "e2"]);
        expect(emptySel.oneRight).toEqual(["e0", "e1", "e2"]);
        expect(emptySel.allLeft).toEqual(["e0", "e1", "e2"]);
        expect(emptySel.allRight).toEqual(["e0", "e1", "e2"]);

        const singleEl = runZOps([e0], { selectedElementIds: { e0: true } });
        expect(singleEl.oneLeft).toEqual(["e0"]);
        expect(singleEl.oneRight).toEqual(["e0"]);
        expect(singleEl.allLeft).toEqual(["e0"]);
        expect(singleEl.allRight).toEqual(["e0"]);
      }
    });

    it("(c) groups.ts, selection.ts & frame.ts edge parity: selectGroupsFromGivenElements, getSelectedElementsByGroup, getSelectedElements & replaceAllElementsInFrame", () => {
      // 1. selectGroupsFromGivenElements: 3-level nested groups, editingGroupId scoping, single-member orphan, false flags & empty
      {
        const gInner = "s26c-gi" as GroupId;
        const gMid = "s26c-gm" as GroupId;
        const gOuter = "s26c-go" as GroupId;
        const gOrphan = "s26c-gorphan" as GroupId;

        const a1 = makeS26Rect("a1", 0, 0, 30, 30, 26_200, {
          groupIds: [gInner, gMid, gOuter],
        }) as NonDeletedExcalidrawElement;
        const a2 = makeS26Rect("a2", 40, 0, 30, 30, 26_201, {
          groupIds: [gInner, gMid, gOuter],
        }) as NonDeletedExcalidrawElement;
        const a3 = makeS26Rect("a3", 80, 0, 30, 30, 26_202, {
          groupIds: [gMid, gOuter],
        }) as NonDeletedExcalidrawElement;
        const orphan = makeS26Rect("orphan", 120, 0, 30, 30, 26_203, {
          groupIds: [gOrphan],
        }) as NonDeletedExcalidrawElement;

        // Empty input -> {}
        expect(selectGroupsFromGivenElements([], createAppState())).toEqual({});

        // editingGroupId = null -> selects outermost gOuter (orphan has <2 members, not selected)
        expect(
          selectGroupsFromGivenElements(
            [a1, a2, a3, orphan],
            createAppState({ selectedGroupIds: { [gMid]: false } }),
          ),
        ).toEqual({ [gOuter]: true });

        // editingGroupId = gOuter -> slices before gOuter -> selects gMid
        expect(
          selectGroupsFromGivenElements(
            [a1, a2, a3, orphan],
            createAppState({ editingGroupId: gOuter }),
          ),
        ).toEqual({ [gMid]: true });

        // editingGroupId = gMid -> slices before gMid -> selects gInner
        expect(
          selectGroupsFromGivenElements(
            [a1, a2, a3],
            createAppState({ editingGroupId: gMid }),
          ),
        ).toEqual({ [gInner]: true });

        // Orphan group when editingGroupId === gOrphan -> sliced to [] before selectGroup -> {}
        expect(
          selectGroupsFromGivenElements(
            [orphan],
            createAppState({ editingGroupId: gOrphan }),
          ),
        ).toEqual({});
      }

      // 2. getSelectedElementsByGroup: multi-group, ungrouped, bound-text ordering & single-group inner drill-down
      {
        const gA = "s26c-ga" as GroupId;
        const gAInner = "s26c-ga-in" as GroupId;
        const gB = "s26c-gb" as GroupId;

        const c1 = makeS26Rect("c1", 0, 0, 60, 40, 26_210, {
          groupIds: [gAInner, gA],
          boundElements: [{ id: "c1Txt", type: "text" }],
        }) as NonDeletedExcalidrawElement;
        const c1Txt = makeS26BoundText("c1Txt", c1.id, 8, 8, 26_211, {
          groupIds: [gAInner, gA],
        }) as NonDeletedExcalidrawElement;
        const c2 = makeS26Rect("c2", 80, 0, 40, 40, 26_212, {
          groupIds: [gAInner, gA],
        }) as NonDeletedExcalidrawElement;
        const c3 = makeS26Rect("c3", 140, 0, 40, 40, 26_213, {
          groupIds: [gA],
        }) as NonDeletedExcalidrawElement;
        const b1 = makeS26Rect("b1", 200, 0, 40, 40, 26_214, {
          groupIds: [gB],
        }) as NonDeletedExcalidrawElement;
        const b2 = makeS26Rect("b2", 260, 0, 40, 40, 26_215, {
          groupIds: [gB],
        }) as NonDeletedExcalidrawElement;
        const solo = makeS26Rect(
          "solo",
          320,
          0,
          40,
          40,
          26_216,
        ) as NonDeletedExcalidrawElement;

        const allMap = arrayToMap([
          c1,
          c1Txt,
          c2,
          c3,
          b1,
          b2,
          solo,
        ]) as ElementsMap;

        // Multi-group + ungrouped: bound text c1Txt placed directly after c1 inside gA bucket!
        const multiBuckets = getSelectedElementsByGroup(
          [c1, c1Txt, c2, c3, b1, b2, solo],
          allMap,
          {
            editingGroupId: null,
            selectedGroupIds: { [gA]: true, [gB]: true },
          },
        );
        expect(multiBuckets.map((b) => b.map((e) => e.id))).toEqual([
          ["c1", "c1Txt", "c2", "c3"],
          ["b1", "b2"],
          ["solo"],
        ]);

        // Single selected group case (only gA selected & all elements inside gA):
        // drills down into inner group gAInner ([c1, c1Txt, c2]) and keeps c3 separate!
        const singleGroupBuckets = getSelectedElementsByGroup(
          [c1, c1Txt, c2, c3],
          allMap,
          {
            editingGroupId: null,
            selectedGroupIds: { [gA]: true, [gB]: false },
          },
        );
        expect(singleGroupBuckets.map((b) => b.map((e) => e.id))).toEqual([
          ["c1", "c1Txt", "c2"],
          ["c3"],
        ]);
      }

      // 3. getSelectedElements with includeElementsInFrames + includeBoundTextElement (Pass 2 framed arrow label)
      {
        const f1 = makeS26Frame("s26c-f1", 20, 20, 300, 200, 26_220);
        const fRect = makeS26Rect("s26c-frect", 40, 40, 60, 40, 26_221, {
          frameId: f1.id,
        });
        const fDelChild = makeS26Rect("s26c-fdel", 110, 40, 40, 40, 26_222, {
          frameId: f1.id,
          isDeleted: true,
        });
        const fArr = newArrowElement({
          type: "arrow",
          x: 40,
          y: 120,
          width: 150,
          height: 0,
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(150, 0)],
          endArrowhead: "arrow",
          elbowed: false,
          frameId: f1.id,
          boundElements: [{ id: "s26c-farr-txt", type: "text" }],
          seed: 26_223,
          version: 1,
          versionNonce: 26_223,
          created: 1,
        }) as Mutable<ExcalidrawArrowElement>;
        fArr.id = "s26c-farr";
        // Framed arrow label has frameId: null!
        const fArrTxt = makeS26BoundText(
          "s26c-farr-txt",
          fArr.id,
          90,
          112,
          26_224,
          { frameId: null },
        );
        const delSel = makeS26Rect("s26c-delsel", 400, 20, 40, 40, 26_225, {
          isDeleted: true,
        });
        const soloBox = makeS26Rect("s26c-sbox", 460, 20, 60, 40, 26_226, {
          boundElements: [{ id: "s26c-stxt", type: "text" }],
        });
        const soloTxt = makeS26BoundText(
          "s26c-stxt",
          soloBox.id,
          470,
          30,
          26_227,
        );

        const elsArr = syncInvalidIndices([
          fRect,
          fDelChild,
          fArr,
          fArrTxt,
          f1,
          delSel,
          soloBox,
          soloTxt,
        ]);
        const elsMap = arrayToMap(elsArr) as ElementsMap;
        const mapSnapshotBefore = Array.from(elsMap.entries());

        const selState = createAppState({
          selectedElementIds: { [f1.id]: true, [soloBox.id]: true },
        });
        const fromArr = getSelectedElements(elsArr, selState, {
          includeElementsInFrames: true,
          includeBoundTextElement: true,
        });
        const fromMap = getSelectedElements(elsMap, selState, {
          includeElementsInFrames: true,
          includeBoundTextElement: true,
        });

        // Caller elementsMap must NOT be mutated!
        expect(Array.from(elsMap.entries())).toEqual(mapSnapshotBefore);

        // Pass 2 pulls fArrTxt (frameId: null!) right after fArr, excludes fDelChild, and matches Array vs Map!
        const expectedIds = [
          fRect.id,
          fArr.id,
          fArrTxt.id,
          f1.id,
          soloBox.id,
          soloTxt.id,
        ];
        expect(fromArr.map((e) => e.id)).toEqual(expectedIds);
        expect(fromMap.map((e) => e.id)).toEqual(expectedIds);

        // Selecting a deleted element logs invariant error and excludes it cleanly
        const consoleErrSpy = vi
          .spyOn(console, "error")
          .mockImplementation(() => {});
        let errCallCount = 0;
        try {
          const withDeletedSel = getSelectedElements(
            elsMap,
            createAppState({ selectedElementIds: { [delSel.id]: true } }),
          );
          expect(withDeletedSel).toEqual([]);
          errCallCount = consoleErrSpy.mock.calls.length;
        } finally {
          consoleErrSpy.mockRestore();
        }
        expect(errCallCount).toBe(1);

        // Single-selected Map fast path (no flags) returns exact element
        expect(
          getSelectedElements(
            elsMap,
            createAppState({ selectedElementIds: { [soloBox.id]: true } }),
          ).map((e) => e.id),
        ).toEqual([soloBox.id]);
      }

      // 4. frame.ts: replaceAllElementsInFrame preserves retained child versions;
      //    getElementsInNewFrame & getElementsInResizingFrame handle straddling groups & frame-containing groups
      {
        const frame = makeS26Frame("s26c-rf", 0, 0, 300, 200, 26_240);
        const retained = makeS26Rect("s26c-ret", 20, 20, 50, 40, 26_241, {
          frameId: frame.id,
        });
        const removed = makeS26Rect("s26c-rem", 90, 20, 50, 40, 26_242, {
          frameId: frame.id,
        });
        const added = makeS26Rect("s26c-add", 160, 20, 50, 40, 26_243, {
          frameId: null,
        });
        const lockedIn = makeS26Rect("s26c-lock", 20, 100, 50, 40, 26_244, {
          locked: true,
        });
        const delIn = makeS26Rect("s26c-delin", 90, 100, 40, 40, 26_245, {
          frameId: frame.id,
          isDeleted: true,
        });

        // Order [removed, retained, frame, added, ...] so retained stays strictly ordered
        // without changing fractional index when removed leaves or added joins!
        const baseFrameEls = syncInvalidIndices([
          removed,
          retained,
          frame,
          added,
          lockedIn,
          delIn,
        ]);
        const retainedVersionBefore = retained.version;
        const retainedNonceBefore = retained.versionNonce;

        // First: remove `removed` while retaining `retained` -> retained version/nonce MUST NOT bump!
        const afterRemoveOnly = replaceAllElementsInFrame(
          baseFrameEls,
          [retained],
          frame,
        );
        const mapAfterRemove = arrayToMap(afterRemoveOnly);
        expect(mapAfterRemove.get(retained.id)!.frameId).toBe(frame.id);
        expect(mapAfterRemove.get(retained.id)!.version).toBe(
          retainedVersionBefore,
        );
        expect(mapAfterRemove.get(retained.id)!.versionNonce).toBe(
          retainedNonceBefore,
        );
        expect(mapAfterRemove.get(removed.id)!.frameId).toBeNull();

        // No-op replace with identical retained set ALSO must not bump version/nonce!
        const afterNoop = replaceAllElementsInFrame(
          afterRemoveOnly,
          [retained],
          frame,
        );
        const mapAfterNoop = arrayToMap(afterNoop);
        expect(mapAfterNoop.get(retained.id)!.version).toBe(
          retainedVersionBefore,
        );
        expect(mapAfterNoop.get(retained.id)!.versionNonce).toBe(
          retainedNonceBefore,
        );

        // Second: add `added` alongside `retained` -> added joins frame & reorders before frame
        const replaced = replaceAllElementsInFrame(
          afterNoop,
          [retained, added],
          frame,
        );
        const mapAfter = arrayToMap(replaced);
        expect(mapAfter.get(retained.id)!.frameId).toBe(frame.id);
        expect(mapAfter.get(removed.id)!.frameId).toBeNull();
        expect(mapAfter.get(added.id)!.frameId).toBe(frame.id);
        // Deleted tombstone child retains its historical frameId (Undo/Collab invariant)
        expect(mapAfter.get(delIn.id)!.frameId).toBe(frame.id);
        expect(replaced.findIndex((e) => e.id === added.id)).toBeLessThan(
          replaced.findIndex((e) => e.id === frame.id),
        );

        // Straddling group vs completely-inside group vs group-containing-frame
        const gInside = "s26c-g-in" as GroupId;
        const gStraddle = "s26c-g-straddle" as GroupId;
        const gHasFrame = "s26c-g-hasframe" as GroupId;

        const targetF = makeS26Frame("s26c-tf", 0, 0, 300, 200, 26_250);
        const gi1 = makeS26Rect("s26c-gi1", 20, 20, 40, 30, 26_251, {
          groupIds: [gInside],
        });
        const gi2 = makeS26Rect("s26c-gi2", 80, 20, 40, 30, 26_252, {
          groupIds: [gInside],
        });
        const gsIn = makeS26Rect("s26c-gs-in", 20, 80, 40, 30, 26_253, {
          groupIds: [gStraddle],
        });
        const gsOut = makeS26Rect("s26c-gs-out", 500, 80, 40, 30, 26_254, {
          groupIds: [gStraddle],
        });
        const gfRect = makeS26Rect("s26c-gf-r", 150, 20, 40, 30, 26_255, {
          groupIds: [gHasFrame],
        });
        const gfOtherFrame = makeS26Frame(
          "s26c-gf-f",
          500,
          200,
          100,
          80,
          26_256,
          { groupIds: [gHasFrame] },
        );
        const lockedEl = makeS26Rect("s26c-locked", 150, 80, 40, 30, 26_257, {
          locked: true,
        });
        const deletedEl = makeS26Rect("s26c-deleted", 210, 80, 40, 30, 26_258, {
          isDeleted: true,
        });

        const groupFrameEls = syncInvalidIndices([
          targetF,
          gi1,
          gi2,
          gsIn,
          gsOut,
          gfRect,
          gfOtherFrame,
          lockedEl,
          deletedEl,
        ]);
        const gfMap = arrayToMap(groupFrameEls) as ElementsMap;

        // Callers pass non-deleted elements into getElementsInNewFrame / getElementsInResizingFrame:
        // locked elements, straddling groups (gStraddle) & frame-containing groups (gHasFrame) are excluded!
        const nonDeletedGroupFrameEls = groupFrameEls.filter(
          (e) => !e.isDeleted,
        );
        const nonDeletedGfMap = arrayToMap(
          nonDeletedGroupFrameEls,
        ) as ElementsMap;

        const inNewFrame = getElementsInNewFrame(
          nonDeletedGroupFrameEls,
          targetF,
          nonDeletedGfMap,
        );
        expect(inNewFrame.map((e) => e.id).sort()).toEqual([gi1.id, gi2.id]);

        const inResizingFrame = getElementsInResizingFrame(
          nonDeletedGroupFrameEls,
          targetF,
          createAppState(),
          nonDeletedGfMap,
        );
        expect(inResizingFrame.map((e) => e.id).sort()).toEqual([
          gi1.id,
          gi2.id,
        ]);

        // Applying replaceAllElementsInFrame on full scene (incl. tombstones) assigns ONLY gi1 & gi2
        const afterGroupReplace = replaceAllElementsInFrame(
          groupFrameEls,
          inNewFrame,
          targetF,
        );
        const afterGroupMap = arrayToMap(afterGroupReplace);
        expect(afterGroupMap.get(gi1.id)!.frameId).toBe(targetF.id);
        expect(afterGroupMap.get(gi2.id)!.frameId).toBe(targetF.id);
        expect(afterGroupMap.get(deletedEl.id)!.frameId).toBeNull();
        expect(afterGroupMap.get(lockedEl.id)!.frameId).toBeNull();
        expect(afterGroupMap.get(gsIn.id)!.frameId).toBeNull();
        expect(afterGroupMap.get(gfRect.id)!.frameId).toBeNull();
        // Verify gfMap wasn't needed for deletion; keep gfMap referenced cleanly
        expect(gfMap.size).toBe(groupFrameEls.length);
      }
    });
  });

  describe("Suite 27: Perf Shot #8 — collision.ts hit-testing, bounds.ts marquee selection & dragElements.ts stale-cache parity", () => {
    const makeS27Rect = (
      id: string,
      x: number,
      y: number,
      w: number,
      h: number,
      seed: number,
      extra?: Partial<Mutable<ExcalidrawRectangleElement>>,
    ) => {
      const rect = newElement({
        type: "rectangle",
        x,
        y,
        width: w,
        height: h,
        seed,
        version: 1,
        versionNonce: seed,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rect.id = id;
      if (extra) {
        Object.assign(rect, extra);
      }
      return rect;
    };

    const makeS27Frame = (
      id: string,
      x: number,
      y: number,
      w: number,
      h: number,
      seed: number,
      extra?: Partial<Mutable<ExcalidrawFrameElement>>,
    ) => {
      const frame = newFrameElement({
        x,
        y,
        width: w,
        height: h,
        name: id,
        seed,
        version: 1,
        versionNonce: seed,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      frame.id = id;
      if (extra) {
        Object.assign(frame, extra);
      }
      return frame;
    };

    const makeS27BoundText = (
      id: string,
      containerId: string,
      x: number,
      y: number,
      w: number,
      h: number,
      seed: number,
      extra?: Partial<Mutable<ExcalidrawTextElementWithContainer>>,
    ) => {
      const txt = newTextElement({
        x,
        y,
        text: id,
        originalText: id,
        containerId,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 16,
        seed,
        version: 1,
        versionNonce: seed,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      txt.id = id;
      txt.width = w;
      txt.height = h;
      if (extra) {
        Object.assign(txt, extra);
      }
      return txt;
    };

    it("(a) collision.ts & App hit-testing edge parity: #28 iframe priority, locked/unlocked frames, clipped children, protruding bound text, rotated/linear/freedraw, negative/NaN bounds & frame name labels", async () => {
      // -----------------------------------------------------------------------
      // Part 1: Direct collision.ts invariants (binding occlusion, frame clip,
      // protruding bound text, rotated, linear/freedraw, negative/NaN dimensions, frame name)
      // -----------------------------------------------------------------------
      const frame1 = makeS27Frame("s27a-f1", 20, 40, 200, 160, 27_001);
      // Child protruding right past frame1 (frame1 ends at x=220; child spans x=170..280)
      const clippedChild = makeS27Rect(
        "s27a-clip-child",
        170,
        90,
        110,
        50,
        27_002,
        {
          frameId: frame1.id,
          backgroundColor: "#a5d8ff",
          fillStyle: "solid",
        },
      );
      // Occluded element behind a locked opaque blocker
      const behindLocked = makeS27Rect(
        "s27a-behind",
        320,
        40,
        100,
        80,
        27_003,
        {
          backgroundColor: "#b2f2bb",
          fillStyle: "solid",
        },
      );
      const lockedBlocker = makeS27Rect(
        "s27a-locked",
        320,
        40,
        100,
        80,
        27_004,
        {
          locked: true,
          backgroundColor: "#ffc9c9",
          fillStyle: "solid",
        },
      );
      // Protruding bound text on a rectangle + arrow with stale-coord bound text
      const textBox = makeS27Rect("s27a-tbox", 480, 50, 60, 40, 27_005, {
        backgroundColor: "#ffec99",
        fillStyle: "solid",
        boundElements: [{ id: "s27a-tbox-txt", type: "text" }],
      });
      const protrudingTxt = makeS27BoundText(
        "s27a-tbox-txt",
        textBox.id,
        440,
        58,
        140,
        24,
        27_006,
      );
      const boundArrow = newArrowElement({
        type: "arrow",
        x: 20,
        y: 260,
        width: 200,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(200, 0)],
        endArrowhead: "arrow",
        elbowed: false,
        boundElements: [{ id: "s27a-arr-txt", type: "text" }],
        seed: 27_007,
        version: 1,
        versionNonce: 27_007,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      boundArrow.id = "s27a-arr";
      // Intentionally stale stored x/y far from arrow midpoint (120, 260)
      const arrowStaleTxt = makeS27BoundText(
        "s27a-arr-txt",
        boundArrow.id,
        9_000,
        9_000,
        60,
        24,
        27_008,
      );

      // Rotated rectangle (45 deg around center (350, 270))
      const rotatedRect = makeS27Rect("s27a-rot", 300, 250, 100, 40, 27_009, {
        angle: (Math.PI / 4) as Radians,
        backgroundColor: "#d0bfff",
        fillStyle: "solid",
      });
      // Closed filled freedraw loop vs open freedraw stroke
      const closedLoopFd = newFreeDrawElement({
        type: "freedraw",
        x: 480,
        y: 230,
        width: 80,
        height: 80,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(80, 0),
          pointFrom<LocalPoint>(80, 80),
          pointFrom<LocalPoint>(0, 80),
          pointFrom<LocalPoint>(0, 0),
        ],
        pressures: [],
        simulatePressure: true,
        backgroundColor: "#a5d8ff",
        fillStyle: "solid",
        seed: 27_010,
        version: 1,
        versionNonce: 27_010,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFreeDrawElement>>;
      closedLoopFd.id = "s27a-fd-loop";

      // Negative width/height rectangle (spans x=100..200, y=340..400 via x=200,w=-100,y=400,h=-60)
      const negRect = makeS27Rect("s27a-neg", 200, 400, -100, -60, 27_011, {
        backgroundColor: "#b2f2bb",
        fillStyle: "solid",
      });
      // NaN-dimension element safety check
      const nanRect = makeS27Rect("s27a-nan", 500, 400, 80, 40, 27_012);
      nanRect.width = Number.NaN;

      const directEls = syncInvalidIndices([
        clippedChild,
        frame1,
        behindLocked,
        lockedBlocker,
        textBox,
        protrudingTxt,
        boundArrow,
        arrowStaleTxt,
        rotatedRect,
        closedLoopFd,
        negRect,
      ]);
      const directMap = toBrandedType<NonDeletedSceneElementsMap>(
        arrayToMap(directEls),
      );
      const zoom1 = { value: 1 as NormalizedZoomValue };

      // 1. Clipped frame child: hits & binds INSIDE frame1 (x=195, y=115), MISSES clipped-off exterior (x=255, y=115)!
      expect(
        getHoveredElementForBinding(
          pointFrom(195, 115),
          directEls,
          directMap,
          zoom1,
        )?.id,
      ).toBe(clippedChild.id);
      expect(
        getHoveredElementForBinding(
          pointFrom(255, 115),
          directEls,
          directMap,
          zoom1,
        ),
      ).toBeNull();
      // Frame is bindable from OUTSIDE border (x=16, y=100), not from interior
      expect(
        isPointInBindingArea(pointFrom(16, 100), frame1, directMap, zoom1),
      ).toBe(true);
      expect(
        isPointInBindingArea(pointFrom(80, 100), frame1, directMap, zoom1),
      ).toBe(false);

      // 2. Locked opaque blocker hides behindLocked without being returned itself!
      expect(
        getAllHoveredElementAtPoint(
          pointFrom(370, 80),
          directEls,
          directMap,
          zoom1,
        ),
      ).toEqual([]);
      expect(
        getHoveredElementForBinding(
          pointFrom(370, 80),
          directEls,
          directMap,
          zoom1,
        ),
      ).toBeNull();

      // 3. Protruding bound text hits OUTSIDE textBox (x=452, y=70); stale arrow text hits at arrow midpoint (120, 260)!
      expect(hitElementBoundText(pointFrom(452, 70), textBox, directMap)).toBe(
        true,
      );
      expect(
        hitElementItself({
          point: pointFrom(452, 70),
          element: textBox,
          threshold: 4,
          elementsMap: directMap,
        }),
      ).toBe(false);
      expect(
        hitElementBoundText(pointFrom(120, 260), boundArrow, directMap),
      ).toBe(true);
      expect(
        hitElementBoundText(pointFrom(9_020, 9_010), boundArrow, directMap),
      ).toBe(false);

      // 4. Rotated shape: hits rotated interior & rotated corners, misses unrotated corner outside rotated shape
      expect(
        hitElementItself({
          point: pointFrom(350, 270),
          element: rotatedRect,
          threshold: 4,
          elementsMap: directMap,
        }),
      ).toBe(true);
      // Top-right corner of unrotated box (398, 252) is ~26.7px outside the 45-deg rotated box!
      expect(
        hitElementItself({
          point: pointFrom(398, 252),
          element: rotatedRect,
          threshold: 2,
          elementsMap: directMap,
        }),
      ).toBe(false);

      // 5. Arrow outline hit vs non-loop miss; closed filled freedraw loop hits inside!
      expect(
        hitElementItself({
          point: pointFrom(60, 260),
          element: boundArrow,
          threshold: 5,
          elementsMap: directMap,
        }),
      ).toBe(true);
      expect(isPointInElement(pointFrom(60, 260), boundArrow, directMap)).toBe(
        false,
      );
      expect(
        hitElementItself({
          point: pointFrom(520, 270),
          element: closedLoopFd,
          threshold: 4,
          elementsMap: directMap,
        }),
      ).toBe(true);

      // 6. Frame name label hit-testing
      const frameLabelBound: FrameNameBounds = {
        x: 20,
        y: 16,
        width: 80,
        height: 18,
      };
      expect(
        hitElementItself({
          point: pointFrom(50, 24),
          element: frame1,
          threshold: 4,
          elementsMap: directMap,
          frameNameBound: frameLabelBound,
        }),
      ).toBe(true);
      expect(
        hitElementItself({
          point: pointFrom(150, 24),
          element: frame1,
          threshold: 4,
          elementsMap: directMap,
          frameNameBound: frameLabelBound,
        }),
      ).toBe(false);

      // 7. Negative width/height MUST hit (no false reject!) & NaN dimensions MUST NOT throw!
      expect(
        hitElementBoundingBox(pointFrom(150, 370), negRect, directMap, 4),
      ).toBe(true);
      expect(
        hitElementItself({
          point: pointFrom(150, 370),
          element: negRect,
          threshold: 4,
          elementsMap: directMap,
        }),
      ).toBe(true);
      expect(
        getHoveredElementForBinding(
          pointFrom(150, 370),
          directEls,
          directMap,
          zoom1,
        )?.id,
      ).toBe(negRect.id);

      const nanOrdered = syncInvalidIndices([nanRect]);
      const nanMap = toBrandedType<NonDeletedSceneElementsMap>(
        arrayToMap(nanOrdered),
      );
      expect(() =>
        hitElementBoundingBox(pointFrom(520, 420), nanRect, nanMap, 4),
      ).not.toThrow();
      expect(
        hitElementItself({
          point: pointFrom(520, 420),
          element: nanRect,
          threshold: 4,
          elementsMap: nanMap,
        }),
      ).toBe(false);

      // -----------------------------------------------------------------------
      // Part 2: Mounted App getElementsAtPosition / getElementAtPosition parity
      // (#28 iframe priority, locked/unlocked frames, clipped child, protruding text, neg bounds)
      // -----------------------------------------------------------------------
      await render(
        React.createElement(Excalidraw, { handleKeyboardGlobally: true }),
      );
      const ownerWindow =
        GlobalTestState.interactiveCanvas.ownerDocument.defaultView!;
      const { h } = ownerWindow;

      const appIframe = newIframeElement({
        type: "iframe",
        x: 40,
        y: 40,
        width: 120,
        height: 80,
        seed: 27_050,
        version: 1,
        versionNonce: 27_050,
        created: 1,
      }) as Mutable<NonDeletedExcalidrawElement>;
      appIframe.id = "s27a-app-iframe";

      const appOverRect = makeS27Rect(
        "s27a-app-over",
        60,
        50,
        120,
        80,
        27_051,
        { backgroundColor: "#ffc9c9", fillStyle: "solid" },
      );
      const appUnlockedFrame = makeS27Frame(
        "s27a-app-uf",
        240,
        40,
        180,
        140,
        27_052,
      );
      const appClipChild = makeS27Rect(
        "s27a-app-clip",
        380,
        80,
        90,
        40,
        27_053,
        {
          frameId: appUnlockedFrame.id,
          backgroundColor: "#a5d8ff",
          fillStyle: "solid",
        },
      );
      const appLockedFrame = makeS27Frame(
        "s27a-app-lf",
        240,
        220,
        180,
        100,
        27_054,
        { locked: true },
      );
      const appTextContainer = makeS27Rect(
        "s27a-app-tc",
        500,
        60,
        60,
        40,
        27_055,
        {
          backgroundColor: "#b2f2bb",
          fillStyle: "solid",
          boundElements: [{ id: "s27a-app-tt", type: "text" }],
        },
      );
      const appProtrudingTxt = makeS27BoundText(
        "s27a-app-tt",
        appTextContainer.id,
        460,
        68,
        140,
        24,
        27_056,
      );
      const appNegRect = makeS27Rect(
        "s27a-app-neg",
        180,
        320,
        -100,
        -60,
        27_057,
        {
          backgroundColor: "#ffec99",
          fillStyle: "solid",
        },
      );

      const appEls = syncInvalidIndices([
        appIframe,
        appOverRect,
        appClipChild,
        appUnlockedFrame,
        appLockedFrame,
        appTextContainer,
        appProtrudingTxt,
        appNegRect,
      ]);
      act(() => {
        h.app.scene.replaceAllElements(appEls);
        h.setState({
          frameRendering: {
            enabled: true,
            name: true,
            outline: true,
            clip: true,
          },
        });
      });

      // #28 iframe priority: appIframe is BELOW appOverRect in z-order, yet appears LAST in getElementsAtPosition & wins getElementAtPosition!
      const iframeHits = h.app.getElementsAtPosition(100, 80);
      expect(iframeHits.map((e) => e.id)).toEqual([
        appOverRect.id,
        appIframe.id,
      ]);
      expect(h.app.getElementAtPosition(100, 80)?.id).toBe(appIframe.id);

      // Clipped frame child: hits inside frame (x=400, y=100), MISSES clipped-off exterior (x=450, y=100)!
      expect(h.app.getElementAtPosition(400, 100)?.id).toBe(appClipChild.id);
      expect(h.app.getElementAtPosition(450, 100)).toBeNull();

      // Frame name label hits unlocked frame via App.frameNameBoundsCache
      h.app.frameNameBoundsCache._cache.set(appUnlockedFrame.id, {
        x: 240,
        y: 16,
        width: 90,
        height: 18,
        zoom: h.app.state.zoom.value,
        versionNonce: appUnlockedFrame.versionNonce,
      });
      expect(h.app.getElementAtPosition(270, 24)?.id).toBe(appUnlockedFrame.id);

      // Locked upper frame border: excluded when includeLockedElements=false, included when true!
      expect(
        h.app.getElementAtPosition(240, 260, { includeLockedElements: false }),
      ).toBeNull();
      expect(
        h.app.getElementAtPosition(240, 260, { includeLockedElements: true })
          ?.id,
      ).toBe(appLockedFrame.id);

      // Protruding bound text hits container when includeBoundTextElement=false, includes text when true!
      expect(
        h.app
          .getElementsAtPosition(472, 80, { includeBoundTextElement: false })
          .map((e) => e.id),
      ).toEqual([appTextContainer.id]);
      expect(
        h.app
          .getElementsAtPosition(472, 80, { includeBoundTextElement: true })
          .map((e) => e.id),
      ).toEqual([appTextContainer.id, appProtrudingTxt.id]);

      // Negative width/height rect hits cleanly through App.getElementAtPosition!
      expect(h.app.getElementAtPosition(130, 290)?.id).toBe(appNegRect.id);
    });

    it("(b) bounds.ts elementsOverlappingBBox edge parity: overlap/contain/inside-shape, nested & partial groups, excludeElementsInFrames, clipped children, rotated/linear/freedraw & degenerate zero-size boxes", () => {
      const gInner = "s27b-gi" as GroupId;
      const gOuter = "s27b-go" as GroupId;

      // 1. Nested 2-level group [g1, g2] inside gInner+gOuter, plus g3 in gOuter only
      const g1 = makeS27Rect("s27b-g1", 20, 20, 40, 40, 27_101, {
        groupIds: [gInner, gOuter],
      });
      const g2 = makeS27Rect("s27b-g2", 80, 20, 40, 40, 27_102, {
        groupIds: [gInner, gOuter],
      });
      const g3 = makeS27Rect("s27b-g3", 220, 20, 40, 40, 27_103, {
        groupIds: [gOuter],
      });

      // 2. Frame with interior child & protruding clipped child
      const f1 = makeS27Frame("s27b-f1", 20, 120, 200, 120, 27_104);
      const fcIn = makeS27Rect("s27b-fc-in", 40, 140, 50, 40, 27_105, {
        frameId: f1.id,
      });
      const fcProtrude = makeS27Rect(
        "s27b-fc-protrude",
        180,
        150,
        100,
        40,
        27_106,
        { frameId: f1.id },
      );

      // 3. Large box to test marquee strictly INSIDE a shape
      const bigBox = makeS27Rect("s27b-big", 340, 20, 200, 160, 27_107);

      // 4. Rotated diamond, freedraw stroke, arrow with protruding bound text, locked box
      const rotRect = makeS27Rect("s27b-rot", 340, 230, 100, 30, 27_108, {
        angle: (Math.PI / 4) as Radians,
      });
      const fd = newFreeDrawElement({
        type: "freedraw",
        x: 500,
        y: 230,
        width: 80,
        height: 40,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(40, 40),
          pointFrom<LocalPoint>(80, 0),
        ],
        pressures: [],
        simulatePressure: true,
        seed: 27_109,
        version: 1,
        versionNonce: 27_109,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFreeDrawElement>>;
      fd.id = "s27b-fd";

      const arr = newArrowElement({
        type: "arrow",
        x: 20,
        y: 320,
        width: 180,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(180, 0)],
        endArrowhead: "arrow",
        elbowed: false,
        boundElements: [{ id: "s27b-arr-txt", type: "text" }],
        seed: 27_110,
        version: 1,
        versionNonce: 27_110,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arr.id = "s27b-arr";
      const arrTxt = makeS27BoundText(
        "s27b-arr-txt",
        arr.id,
        70,
        305,
        80,
        30,
        27_111,
      );

      const lockedBox = makeS27Rect("s27b-locked", 240, 300, 40, 40, 27_112, {
        locked: true,
      });

      const els = syncInvalidIndices([
        g1,
        g2,
        g3,
        fcIn,
        fcProtrude,
        f1,
        bigBox,
        rotRect,
        fd,
        arr,
        arrTxt,
        lockedBox,
      ]);
      const map = arrayToMap(els) as ElementsMap;

      // 1. Overlap touching ONLY g1 pulls entire outer group [g1, g2, g3] in original order!
      expect(
        elementsOverlappingBBox({
          elements: els,
          elementsMap: map,
          bounds: [10, 10, 45, 45] as Bounds,
          type: "overlap",
          shouldIgnoreElementFromSelection,
        }).map((e) => e.id),
      ).toEqual([g1.id, g2.id, g3.id]);

      // 2. Contain wrapping ONLY [g1, g2] excludes outer group gOuter (g3 is outside!)
      expect(
        elementsOverlappingBBox({
          elements: els,
          elementsMap: map,
          bounds: [10, 10, 140, 80] as Bounds,
          type: "contain",
          shouldIgnoreElementFromSelection,
        }).map((e) => e.id),
      ).toEqual([]);

      // 3. Contain wrapping ALL of [g1, g2, g3] includes entire group!
      expect(
        elementsOverlappingBBox({
          elements: els,
          elementsMap: map,
          bounds: [10, 10, 280, 80] as Bounds,
          type: "contain",
          shouldIgnoreElementFromSelection,
        }).map((e) => e.id),
      ).toEqual([g1.id, g2.id, g3.id]);

      // 4. editingGroupId = gOuter: contain wrapping [g1, g2] matches inner group gInner!
      expect(
        elementsOverlappingBBox({
          elements: els,
          elementsMap: map,
          bounds: [10, 10, 140, 80] as Bounds,
          type: "contain",
          editingGroupId: gOuter,
          shouldIgnoreElementFromSelection,
        }).map((e) => e.id),
      ).toEqual([g1.id, g2.id]);

      // 5. excludeElementsInFrames: true vs false when marquee wraps whole frame f1
      expect(
        elementsOverlappingBBox({
          elements: els,
          elementsMap: map,
          bounds: [10, 110, 240, 260] as Bounds,
          type: "contain",
          excludeElementsInFrames: true,
          shouldIgnoreElementFromSelection,
        }).map((e) => e.id),
      ).toEqual([f1.id]);
      expect(
        elementsOverlappingBBox({
          elements: els,
          elementsMap: map,
          bounds: [10, 110, 240, 260] as Bounds,
          type: "contain",
          excludeElementsInFrames: false,
          shouldIgnoreElementFromSelection,
        }).map((e) => e.id),
      ).toEqual([fcIn.id, fcProtrude.id, f1.id]);

      // 6. Clipped frame child: marquee touching ONLY clipped-off exterior (x=235..290) MUST NOT select fcProtrude!
      expect(
        elementsOverlappingBBox({
          elements: els,
          elementsMap: map,
          bounds: [235, 145, 290, 200] as Bounds,
          type: "overlap",
          shouldIgnoreElementFromSelection,
        }).map((e) => e.id),
      ).toEqual([]);

      // 7. Marquee strictly INSIDE bigBox (no edge crossed, not wrapping bigBox) -> [] in both overlap and contain!
      expect(
        elementsOverlappingBBox({
          elements: els,
          elementsMap: map,
          bounds: [400, 60, 480, 120] as Bounds,
          type: "overlap",
          shouldIgnoreElementFromSelection,
        }).map((e) => e.id),
      ).toEqual([]);
      expect(
        elementsOverlappingBBox({
          elements: els,
          elementsMap: map,
          bounds: [400, 60, 480, 120] as Bounds,
          type: "contain",
          shouldIgnoreElementFromSelection,
        }).map((e) => e.id),
      ).toEqual([]);

      // 8. Arrow bound-text overlap selects arrow (not ignored bound text!), locked box excluded
      expect(
        elementsOverlappingBBox({
          elements: els,
          elementsMap: map,
          bounds: [100, 306, 120, 314] as Bounds,
          type: "overlap",
          shouldIgnoreElementFromSelection,
        }).map((e) => e.id),
      ).toEqual([arr.id]);
      expect(
        elementsOverlappingBBox({
          elements: els,
          elementsMap: map,
          bounds: [230, 290, 290, 350] as Bounds,
          type: "contain",
          shouldIgnoreElementFromSelection,
        }).map((e) => e.id),
      ).toEqual([]);

      // 9. Rotated rect & freedraw outline overlap + degenerate zero-width / zero-height marquee safety
      expect(
        elementsOverlappingBBox({
          elements: els,
          elementsMap: map,
          bounds: [380, 235, 410, 255] as Bounds,
          type: "overlap",
          shouldIgnoreElementFromSelection,
        }).map((e) => e.id),
      ).toEqual([rotRect.id]);
      expect(
        elementsOverlappingBBox({
          elements: els,
          elementsMap: map,
          bounds: [525, 250, 555, 280] as Bounds,
          type: "overlap",
          shouldIgnoreElementFromSelection,
        }).map((e) => e.id),
      ).toEqual([fd.id]);
      // Zero-width vertical line crossing g1 top/bottom edges & zero-height horizontal line crossing g1 left/right edges
      expect(
        elementsOverlappingBBox({
          elements: els,
          elementsMap: map,
          bounds: [40, 10, 40, 70] as Bounds,
          type: "overlap",
          shouldIgnoreElementFromSelection,
        }).map((e) => e.id),
      ).toEqual([g1.id, g2.id, g3.id]);
      expect(
        elementsOverlappingBBox({
          elements: els,
          elementsMap: map,
          bounds: [10, 40, 70, 40] as Bounds,
          type: "overlap",
          shouldIgnoreElementFromSelection,
        }).map((e) => e.id),
      ).toEqual([g1.id, g2.id, g3.id]);
      // Zero-area point marquee in empty space -> []
      expect(
        elementsOverlappingBBox({
          elements: els,
          elementsMap: map,
          bounds: [900, 900, 900, 900] as Bounds,
          type: "contain",
          shouldIgnoreElementFromSelection,
        }),
      ).toEqual([]);

      // 10. [P1 regression] excludeElementsInFrames: true + cross-frame group:
      // overlap MUST NOT resurrect childInFrame, and contain MUST NOT eject siblingOutside!
      const crossGroup = "s27b-g-cross-frame" as GroupId;
      const cfFrame = newFrameElement({
        x: 600,
        y: 600,
        width: 120,
        height: 100,
      });
      const cfChild = newElement({
        type: "rectangle",
        x: 620,
        y: 620,
        width: 40,
        height: 40,
        frameId: cfFrame.id,
        groupIds: [crossGroup],
      });
      const cfOutside = newElement({
        type: "rectangle",
        x: 760,
        y: 620,
        width: 40,
        height: 40,
        frameId: null,
        groupIds: [crossGroup],
      });
      const cfEls = syncInvalidIndices([cfChild, cfFrame, cfOutside]);
      const cfMap = arrayToMap(cfEls) as NonDeletedSceneElementsMap;
      expect(
        elementsOverlappingBBox({
          elements: cfEls,
          elementsMap: cfMap,
          bounds: [590, 590, 820, 720] as Bounds,
          type: "overlap",
          excludeElementsInFrames: true,
          shouldIgnoreElementFromSelection,
        }).map((e) => e.id),
      ).toEqual([cfFrame.id, cfOutside.id]);
      expect(
        elementsOverlappingBBox({
          elements: cfEls,
          elementsMap: cfMap,
          bounds: [590, 590, 820, 720] as Bounds,
          type: "contain",
          excludeElementsInFrames: true,
          shouldIgnoreElementFromSelection,
        }).map((e) => e.id),
      ).toEqual([cfFrame.id, cfOutside.id]);
    });

    it("(c) dragElements.ts dragSelectedElements edge parity: #40 2-pass batch + 1 triggerUpdate/tick, populated frame drag, and stale PointerDownState cache invalidation traps", () => {
      const makePointerDown = (scene: Scene): PointerDownState => {
        const pds: Pick<PointerDownState, "originalElements"> = {
          originalElements: new Map(
            scene.getNonDeletedElements().map((el) => [el.id, { ...el }]),
          ),
        };
        return pds as PointerDownState;
      };

      // -----------------------------------------------------------------------
      // Part 1: #40 2-pass batch move + shared arrow dedup + strictly 1 triggerUpdate per tick
      // -----------------------------------------------------------------------
      const s1 = makeS27Rect("s27c-s1", 40, 40, 80, 50, 27_201);
      const s2 = makeS27Rect("s27c-s2", 220, 40, 80, 50, 27_202);
      const s3Ext = makeS27Rect("s27c-s3", 40, 240, 80, 50, 27_203);
      const sharedArr = newArrowElement({
        type: "arrow",
        x: 120,
        y: 65,
        width: 100,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(100, 0)],
        endArrowhead: "arrow",
        elbowed: false,
        seed: 27_204,
        version: 1,
        versionNonce: 27_204,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      sharedArr.id = "s27c-shared-arr";

      const extArr = newArrowElement({
        type: "arrow",
        x: 80,
        y: 90,
        width: 0,
        height: 150,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 150)],
        endArrowhead: "arrow",
        elbowed: false,
        seed: 27_205,
        version: 1,
        versionNonce: 27_205,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      extArr.id = "s27c-ext-arr";

      const batchScene = new Scene(
        syncInvalidIndices([s1, s2, s3Ext, sharedArr, extArr]),
        { skipValidation: true },
      );
      const zoom1Drag = { value: 1 as NormalizedZoomValue };
      bindBindingElement(
        sharedArr,
        s1,
        "orbit",
        "start",
        batchScene,
        zoom1Drag,
      );
      bindBindingElement(sharedArr, s2, "orbit", "end", batchScene, zoom1Drag);
      bindBindingElement(extArr, s1, "orbit", "start", batchScene, zoom1Drag);
      bindBindingElement(extArr, s3Ext, "orbit", "end", batchScene, zoom1Drag);

      const batchPds = makePointerDown(batchScene);
      let tick1SharedX = 0;
      let tick1SharedY = 0;
      const batchTriggerSpy = vi.spyOn(batchScene, "triggerUpdate");
      try {
        for (let tick = 1; tick <= 5; tick++) {
          dragSelectedElements(
            batchPds,
            [s1, s2],
            { x: tick * 10, y: tick * 6 },
            batchScene,
            { x: 0, y: 0 },
            null,
          );
          if (tick === 1) {
            tick1SharedX = sharedArr.x;
            tick1SharedY = sharedArr.y;
          }
        }
        // Strictly 1 scene.triggerUpdate() per tick!
        expect(batchTriggerSpy).toHaveBeenCalledTimes(5);
      } finally {
        batchTriggerSpy.mockRestore();
      }
      expect(s1.x).toBe(90);
      expect(s1.y).toBe(70);
      expect(s2.x).toBe(270);
      expect(s2.y).toBe(70);
      expect(s3Ext.x).toBe(40);
      expect(s3Ext.y).toBe(240);
      // Shared arrow moved in lockstep from tick 1 -> tick 5 by exact (+40, +24) (zero double-shift!)
      expect(sharedArr.x).toBeCloseTo(tick1SharedX + 40, 3);
      expect(sharedArr.y).toBeCloseTo(tick1SharedY + 24, 3);
      expect(extArr.startBinding?.elementId).toBe(s1.id);
      expect(extArr.endBinding?.elementId).toBe(s3Ext.id);

      // -----------------------------------------------------------------------
      // Part 2: Populated Frame drag + Stale PointerDownState cache invalidation traps!
      // -----------------------------------------------------------------------
      const f1 = makeS27Frame("s27c-f1", 100, 100, 320, 240, 27_210);
      const fc1 = makeS27Rect("s27c-fc1", 120, 120, 60, 40, 27_211, {
        frameId: f1.id,
      });
      const fc2 = makeS27Rect("s27c-fc2", 260, 120, 60, 40, 27_212, {
        frameId: f1.id,
      });
      const fBox = makeS27Rect("s27c-fbox", 120, 210, 90, 44, 27_213, {
        frameId: f1.id,
        boundElements: [{ id: "s27c-ftxt", type: "text" }],
      });
      const fTxt = makeS27BoundText(
        "s27c-ftxt",
        fBox.id,
        130,
        220,
        60,
        20,
        27_214,
        { frameId: f1.id },
      );
      const fArrInt = newArrowElement({
        type: "arrow",
        x: 180,
        y: 140,
        width: 80,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(80, 0)],
        endArrowhead: "arrow",
        elbowed: false,
        frameId: f1.id,
        seed: 27_215,
        version: 1,
        versionNonce: 27_215,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      fArrInt.id = "s27c-farr-int";

      const extAnchor = makeS27Rect(
        "s27c-ext-anchor",
        520,
        120,
        60,
        40,
        27_216,
      );
      const fArrExt = newArrowElement({
        type: "arrow",
        x: 320,
        y: 140,
        width: 200,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(200, 0)],
        endArrowhead: "arrow",
        elbowed: false,
        frameId: null,
        seed: 27_217,
        version: 1,
        versionNonce: 27_217,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      fArrExt.id = "s27c-farr-ext";

      const frameScene = new Scene(
        syncInvalidIndices([
          fc1,
          fc2,
          fBox,
          fTxt,
          fArrInt,
          f1,
          extAnchor,
          fArrExt,
        ]),
        { skipValidation: true },
      );
      bindBindingElement(fArrInt, fc1, "orbit", "start", frameScene, zoom1Drag);
      bindBindingElement(fArrInt, fc2, "orbit", "end", frameScene, zoom1Drag);
      bindBindingElement(fArrExt, fc2, "orbit", "start", frameScene, zoom1Drag);
      bindBindingElement(
        fArrExt,
        extAnchor,
        "orbit",
        "end",
        frameScene,
        zoom1Drag,
      );

      const pds = makePointerDown(frameScene);
      const origFArrIntX = fArrInt.x;
      const origFArrIntY = fArrInt.y;
      const frameTriggerSpy = vi.spyOn(frameScene, "triggerUpdate");
      try {
        dragSelectedElements(
          pds,
          [f1],
          { x: 60, y: -40 },
          frameScene,
          { x: 0, y: 0 },
          null,
        );
        expect(frameTriggerSpy).toHaveBeenCalledTimes(1);
      } finally {
        frameTriggerSpy.mockRestore();
      }
      expect(f1.x).toBe(160);
      expect(f1.y).toBe(60);
      expect(fc1.x).toBe(180);
      expect(fc1.y).toBe(80);
      expect(fc2.x).toBe(320);
      expect(fc2.y).toBe(80);
      expect(fBox.x).toBe(180);
      expect(fBox.y).toBe(170);
      expect(fTxt.x).toBe(190);
      expect(fTxt.y).toBe(180);
      expect(fArrInt.x).toBeCloseTo(origFArrIntX + 60, 3);
      expect(fArrInt.y).toBeCloseTo(origFArrIntY - 40, 3);
      expect(extAnchor.x).toBe(520);
      expect(extAnchor.y).toBe(120);

      // Trap A: Remote collab replaces scene elementsMap (adding a new child to f1!) while reusing SAME `pds`!
      const fcNew = makeS27Rect("s27c-fc-new", 260, 210, 50, 30, 27_220, {
        frameId: f1.id,
      });
      const updatedSceneEls = syncInvalidIndices([
        ...frameScene.getElementsIncludingDeleted(),
        fcNew,
      ]);
      frameScene.replaceAllElements(updatedSceneEls);
      pds.originalElements.set(fcNew.id, { ...fcNew });

      dragSelectedElements(
        pds,
        [f1],
        { x: 30, y: 20 },
        frameScene,
        { x: 0, y: 0 },
        null,
      );
      expect(f1.x).toBe(130);
      expect(f1.y).toBe(120);
      expect(fc1.x).toBe(150);
      expect(fc1.y).toBe(140);
      // Newly added frame child MUST be picked up (ZERO stale cached frame children!)
      expect(fcNew.x).toBe(290);
      expect(fcNew.y).toBe(230);

      // Trap B: Swapping `pds.originalElements` (e.g. mid-drag Alt-duplicate) with shifted base coords + gridSize=20!
      // Shift every original element by (+107, +203) -> grid snapping at gridSize=20 depends on NEW commonBounds!
      const nextOrigMap = new Map<
        ExcalidrawElement["id"],
        NonDeletedExcalidrawElement
      >();
      for (const el of frameScene.getNonDeletedElements()) {
        const prevOrig = pds.originalElements.get(el.id) ?? el;
        nextOrigMap.set(el.id, {
          ...prevOrig,
          x: prevOrig.x + 107,
          y: prevOrig.y + 203,
        });
      }
      (pds as Mutable<PointerDownState>).originalElements = nextOrigMap;

      // With gridSize=20: new commonBounds top-left is (100+107, 100+203) = (207, 303);
      // adding offset (10, 10) -> (217, 313) -> snapped to (220, 320) -> adjustedOffset = (+13, +17)!
      dragSelectedElements(
        pds,
        [f1],
        { x: 10, y: 10 },
        frameScene,
        { x: 0, y: 0 },
        20 as NullableGridSize,
      );
      expect(f1.x).toBe(220);
      expect(f1.y).toBe(320);
      expect(fc1.x).toBe(120 + 107 + 13);
      expect(fc1.y).toBe(120 + 203 + 17);
      expect(fcNew.x).toBe(260 + 107 + 13);
      expect(fcNew.y).toBe(210 + 203 + 17);

      // Trap C: Changing `_selectedElements` on the SAME `pds` (drag ONLY [fc1], not [f1])!
      // fc1 original in nextOrigMap is (227, 323); offset (10, 10) -> (237, 333) -> snapped to (240, 340)!
      // Meanwhile f1 & fc2 must remain untouched at their previous positions!
      const prevF1X = f1.x;
      const prevF1Y = f1.y;
      const prevFc2X = fc2.x;
      const prevFc2Y = fc2.y;
      dragSelectedElements(
        pds,
        [fc1],
        { x: 10, y: 10 },
        frameScene,
        { x: 0, y: 0 },
        20 as NullableGridSize,
      );
      expect(fc1.x).toBe(240);
      expect(fc1.y).toBe(340);
      expect(f1.x).toBe(prevF1X);
      expect(f1.y).toBe(prevF1Y);
      expect(fc2.x).toBe(prevFc2X);
      expect(fc2.y).toBe(prevFc2Y);

      // Trap D [P1 regression]: Re-warm cache on [f1], then detach non-arrow child `fc2` IN PLACE
      // via `frameScene.mutateElement(fc2, { frameId: null })` (leaving `elementsMap` &
      // `nonDeletedElements` exact same object references!). Dragging [f1] MUST NOT drag `fc2`!
      dragSelectedElements(
        pds,
        [f1],
        { x: 20, y: 20 },
        frameScene,
        { x: 0, y: 0 },
        null,
      );
      const mapRefBeforeDetach = frameScene.getNonDeletedElementsMap();
      const arrRefBeforeDetach = frameScene.getNonDeletedElements();
      const fc2XBeforeDetach = fc2.x;
      const fc2YBeforeDetach = fc2.y;
      frameScene.mutateElement(fc2, { frameId: null });
      expect(frameScene.getNonDeletedElementsMap()).toBe(mapRefBeforeDetach);
      expect(frameScene.getNonDeletedElements()).toBe(arrRefBeforeDetach);

      dragSelectedElements(
        pds,
        [f1],
        { x: 60, y: 50 },
        frameScene,
        { x: 0, y: 0 },
        null,
      );
      // f1 & fc1 moved to nextOrigMap + (60, 50); detached fc2 MUST remain stationary!
      expect(f1.x).toBe(100 + 107 + 60);
      expect(f1.y).toBe(100 + 203 + 50);
      expect(fc1.x).toBe(120 + 107 + 60);
      expect(fc1.y).toBe(120 + 203 + 50);
      expect(fc2.x).toBe(fc2XBeforeDetach);
      expect(fc2.y).toBe(fc2YBeforeDetach);
    });
  });

  describe("Suite 28: Perf Shot #9 — ElementsDelta, Scene/StoreSnapshot & FractionalIndex parity", () => {
    it("(a) delta.ts: #93 bound-text/arrow redraw, preserved/co-transformed arrows, resolveConflicts & reorderElements parity", () => {
      let nonce = 920_000;
      const zoom1 = { value: 1 as NormalizedZoomValue };

      const rect1 = newElement({
        type: "rectangle",
        x: 100,
        y: 100,
        width: 120,
        height: 60,
        seed: 920_001,
        version: 1,
        versionNonce: ++nonce,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rect1.id = "s28a-rect-1";

      const text1 = newTextElement({
        x: 110,
        y: 116,
        text: "Hi",
        fontSize: 20,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        containerId: rect1.id,
        seed: 920_002,
        version: 1,
        versionNonce: ++nonce,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      text1.id = "s28a-text-1";

      const arrow1 = newArrowElement({
        type: "arrow",
        x: 160,
        y: 160,
        width: 0,
        height: 160,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 160)],
        endArrowhead: "arrow",
        elbowed: false,
        seed: 920_003,
        version: 1,
        versionNonce: ++nonce,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arrow1.id = "s28a-arrow-1";

      rect1.boundElements = [{ id: text1.id, type: "text" }];

      // 27 unrelated background rectangles to verify untouched reference identity
      const bgRects: Mutable<NonDeleted<ExcalidrawRectangleElement>>[] = [];
      for (let i = 0; i < 27; i++) {
        const bg = newElement({
          type: "rectangle",
          x: 600 + (i % 9) * 90,
          y: 100 + Math.floor(i / 9) * 80,
          width: 60,
          height: 40,
          seed: 920_100 + i,
          version: 1,
          versionNonce: ++nonce,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        bg.id = `s28a-bg-${i}`;
        bgRects.push(bg);
      }

      const orderedSetup = syncInvalidIndices([
        rect1,
        text1,
        arrow1,
        ...bgRects,
      ]);
      const setupScene = new Scene(orderedSetup, { skipValidation: true });
      redrawTextBoundingBox(
        text1 as ExcalidrawTextElementWithContainer,
        rect1,
        setupScene,
      );
      bindBindingElement(arrow1, rect1, "orbit", "start", setupScene, zoom1);

      const baseMap = arrayToMap(
        setupScene.getElementsIncludingDeleted(),
      ) as SceneElementsMap;
      const baseRect1 = baseMap.get(rect1.id)!;
      const baseText1 = baseMap.get(text1.id)! as OrderedExcalidrawElement &
        ExcalidrawTextElement;
      const baseArrow1 = baseMap.get(arrow1.id)! as OrderedExcalidrawElement &
        ExcalidrawArrowElement;

      // 1. #93: Updating ONLY bound text resizes container & redraws its bound arrow
      //    via `changed.keys() U textResizedContainerIds` (passing `idsToCheck` guard).
      const expandedText =
        "Line 1 expanded\nLine 2 expanded\nLine 3 expanded\nLine 4 expanded\nLine 5 expanded\nLine 6 expanded";
      const mapTextEdited = new Map(baseMap) as SceneElementsMap;
      mapTextEdited.set(
        text1.id,
        newElementWith(baseText1, {
          text: expandedText,
          originalText: expandedText,
        }),
      );
      const textResizeDelta = ElementsDelta.calculate(baseMap, mapTextEdited);
      expect(Object.keys(textResizeDelta.updated)).toEqual([text1.id]);

      const [afterTextApply, textApplyVisible] =
        textResizeDelta.applyTo(baseMap);
      expect(textApplyVisible).toBe(true);
      const resizedRect1 = afterTextApply.get(rect1.id)!;
      const redrawnArrow1 = afterTextApply.get(
        arrow1.id,
      )! as ExcalidrawArrowElement;
      expect(resizedRect1.height).toBeGreaterThan(baseRect1.height);
      expect(redrawnArrow1.version).toBeGreaterThan(baseArrow1.version);
      expect(
        Math.abs(redrawnArrow1.y - baseArrow1.y) > 5 ||
          Math.abs(redrawnArrow1.points[0][1] - baseArrow1.points[0][1]) > 5 ||
          Math.abs(redrawnArrow1.points[1][1] - baseArrow1.points[1][1]) > 5,
      ).toBe(true);

      // Undo back to baseMap restores both container height and arrow geometry
      const undoTextDelta = ElementsDelta.calculate(afterTextApply, baseMap);
      const [afterTextUndo, undoTextVisible] =
        undoTextDelta.applyTo(afterTextApply);
      expect(undoTextVisible).toBe(true);
      expect(afterTextUndo.get(rect1.id)!.height).toBeCloseTo(
        baseRect1.height,
        3,
      );
      expect(afterTextUndo.get(arrow1.id)!.y).toBeCloseTo(baseArrow1.y, 3);

      // 2. Preserved bound arrow + `clonedBeforeRedraw` exact reference restoration:
      //    Changing non-outline property (`backgroundColor`) MUST NOT mutate bound arrow
      //    and MUST restore exact `===` reference identity from `baseMap`.
      const mapColorOnly = new Map(baseMap) as SceneElementsMap;
      mapColorOnly.set(
        rect1.id,
        newElementWith(baseRect1, { backgroundColor: "#a5d8ff" }),
      );
      const colorDelta = ElementsDelta.calculate(baseMap, mapColorOnly);
      const [afterColorApply, colorVisible] = colorDelta.applyTo(baseMap);
      expect(colorVisible).toBe(true);
      expect(afterColorApply.get(rect1.id)!.backgroundColor).toBe("#a5d8ff");
      expect(afterColorApply.get(arrow1.id)).toBe(baseArrow1);

      // 3. Co-transformed container + bound arrow (`directlyChangedIds`):
      //    Moving both together by (+80, +50) preserves exact relative geometry cleanly.
      const mapCoMoved = new Map(baseMap) as SceneElementsMap;
      mapCoMoved.set(
        rect1.id,
        newElementWith(baseRect1, {
          x: baseRect1.x + 80,
          y: baseRect1.y + 50,
        }),
      );
      mapCoMoved.set(
        arrow1.id,
        newElementWith(baseArrow1, {
          x: baseArrow1.x + 80,
          y: baseArrow1.y + 50,
        }),
      );
      const coMoveDelta = ElementsDelta.calculate(baseMap, mapCoMoved);
      const [afterCoMove, coMoveVisible] = coMoveDelta.applyTo(baseMap);
      expect(coMoveVisible).toBe(true);
      const coRectAfter = afterCoMove.get(rect1.id)!;
      const coArrowAfter = afterCoMove.get(arrow1.id)!;
      expect(coRectAfter.x).toBeCloseTo(baseRect1.x + 80, 5);
      expect(coRectAfter.y).toBeCloseTo(baseRect1.y + 50, 5);
      expect(coArrowAfter.x).toBeCloseTo(baseArrow1.x + 80, 5);
      expect(coArrowAfter.y).toBeCloseTo(baseArrow1.y + 50, 5);

      // 4. resolveConflicts parity — empty vs non-empty `nextAffectedElements`:
      //    4a) Empty affected set (unbound bg rect move): every other element keeps `===` ref.
      const soloId = "s28a-bg-5";
      const soloBase = baseMap.get(soloId)!;
      const mapSoloMove = new Map(baseMap) as SceneElementsMap;
      mapSoloMove.set(
        soloId,
        newElementWith(soloBase, { x: soloBase.x + 33, y: soloBase.y - 19 }),
      );
      const soloDelta = ElementsDelta.calculate(baseMap, mapSoloMove);
      const [afterSoloMove, soloVisible] = soloDelta.applyTo(baseMap);
      expect(soloVisible).toBe(true);
      expect(afterSoloMove.get(soloId)!.x).toBe(soloBase.x + 33);
      for (const [id, prevEl] of baseMap) {
        if (id !== soloId) {
          expect(afterSoloMove.get(id)).toBe(prevEl);
        }
      }

      //    4b) Non-empty affected set (delete container -> unbind arrow; inverse -> rebind arrow).
      const mapDeleteContainer = new Map(baseMap) as SceneElementsMap;
      mapDeleteContainer.set(
        rect1.id,
        newElementWith(baseRect1, { isDeleted: true }),
      );
      const deleteContainerDelta = ElementsDelta.calculate(
        baseMap,
        mapDeleteContainer,
      );
      const [afterDelContainer, delVisible] =
        deleteContainerDelta.applyTo(baseMap);
      expect(delVisible).toBe(true);
      expect(afterDelContainer.get(rect1.id)!.isDeleted).toBe(true);
      const unboundArrow = afterDelContainer.get(
        arrow1.id,
      )! as ExcalidrawArrowElement;
      expect(unboundArrow.startBinding).toBeNull();
      expect(unboundArrow.version).toBeGreaterThan(baseArrow1.version);

      // Inverse restores container and rebinds arrow cleanly
      const [afterRestoreContainer, restoreVisible] = deleteContainerDelta
        .inverse()
        .applyTo(afterDelContainer);
      expect(restoreVisible).toBe(true);
      expect(afterRestoreContainer.get(rect1.id)!.isDeleted).toBe(false);
      const reboundArrow = afterRestoreContainer.get(
        arrow1.id,
      )! as ExcalidrawArrowElement;
      expect(reboundArrow.startBinding?.elementId).toBe(rect1.id);

      // 5. reorderElements duplicate-index conflict resolution rank:
      //    live unchanged (rank 2) > live changed (rank 1) > deleted (rank 0).
      const elUnchanged = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 50,
        height: 50,
        seed: 920_501,
        version: 1,
        versionNonce: ++nonce,
        created: 1,
      }) as Mutable<OrderedExcalidrawElement>;
      elUnchanged.id = "s28a-rank-unchanged";
      elUnchanged.index = "a0" as FractionalIndex;

      const elChanged = newElement({
        type: "rectangle",
        x: 80,
        y: 0,
        width: 50,
        height: 50,
        seed: 920_502,
        version: 1,
        versionNonce: ++nonce,
        created: 1,
      }) as Mutable<OrderedExcalidrawElement>;
      elChanged.id = "s28a-rank-changed";
      elChanged.index = "a1" as FractionalIndex;

      const elDeleted = newElement({
        type: "rectangle",
        x: 160,
        y: 0,
        width: 50,
        height: 50,
        seed: 920_503,
        version: 1,
        versionNonce: ++nonce,
        created: 1,
      }) as Mutable<OrderedExcalidrawElement>;
      elDeleted.id = "s28a-rank-deleted";
      elDeleted.index = "a2" as FractionalIndex;

      const rankBaseMap = arrayToMap([
        elUnchanged,
        elChanged,
        elDeleted,
      ]) as SceneElementsMap;
      const rankNextMap = new Map(rankBaseMap) as SceneElementsMap;
      // Collide both elChanged (live changed) and elDeleted (deleted) onto elUnchanged's "a0"
      rankNextMap.set(
        elChanged.id,
        newElementWith(elChanged, { index: "a0" as FractionalIndex }),
      );
      rankNextMap.set(
        elDeleted.id,
        newElementWith(elDeleted, {
          isDeleted: true,
          index: "a0" as FractionalIndex,
        }),
      );
      const rankDelta = ElementsDelta.calculate(rankBaseMap, rankNextMap);
      const [afterRankApply] = rankDelta.applyTo(rankBaseMap);
      const orderedAfterRank = Array.from(afterRankApply.values());
      expect(() =>
        validateFractionalIndices(orderedAfterRank, {
          shouldThrow: true,
          includeBoundTextValidation: true,
          ignoreLogs: true,
        }),
      ).not.toThrow();
      // Live unchanged element (rank 2) MUST preserve its exact "a0" index
      expect(afterRankApply.get(elUnchanged.id)!.index).toBe("a0");
      expect(afterRankApply.get(elChanged.id)!.index).not.toBe("a0");
      expect(afterRankApply.get(elDeleted.id)!.index).not.toBe("a0");
      expect(afterRankApply.get(elChanged.id)!.index).not.toBe(
        afterRankApply.get(elDeleted.id)!.index,
      );
    });

    it("(b) Scene.ts + store.ts: nonDeletedElementsMap identity, 4-slot selection cache, #54 same-version fields, deletion traps & inPlaceRefIndices", () => {
      let nonce = 921_000;

      // 1. Scene.replaceAllElements identity contract + collection accuracy + 4-slot selection cache + destroy()
      const frameLive = newFrameElement({
        x: 0,
        y: 0,
        width: 400,
        height: 300,
        name: "LiveFrame",
        seed: 921_001,
        version: 1,
        versionNonce: ++nonce,
        created: 1,
      }) as Mutable<ExcalidrawFrameElement>;
      frameLive.id = "s28b-frame-live";

      const frameDead = newFrameElement({
        x: 500,
        y: 0,
        width: 400,
        height: 300,
        name: "DeadFrame",
        seed: 921_002,
        version: 1,
        versionNonce: ++nonce,
        created: 1,
      }) as Mutable<ExcalidrawFrameElement>;
      frameDead.id = "s28b-frame-dead";
      frameDead.isDeleted = true;

      const iframeLive = newIframeElement({
        type: "iframe",
        x: 50,
        y: 400,
        width: 200,
        height: 150,
        seed: 921_003,
        version: 1,
        versionNonce: ++nonce,
        created: 1,
      }) as Mutable<ExcalidrawElement>;
      iframeLive.id = "s28b-iframe-live";

      const iframeDead = newIframeElement({
        type: "iframe",
        x: 300,
        y: 400,
        width: 200,
        height: 150,
        seed: 921_004,
        version: 1,
        versionNonce: ++nonce,
        created: 1,
      }) as Mutable<ExcalidrawElement>;
      iframeDead.id = "s28b-iframe-dead";
      iframeDead.isDeleted = true;

      const framedBox = newElement({
        type: "rectangle",
        x: 40,
        y: 40,
        width: 120,
        height: 70,
        frameId: frameLive.id,
        seed: 921_005,
        version: 1,
        versionNonce: ++nonce,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      framedBox.id = "s28b-box";

      const framedText = newTextElement({
        x: 55,
        y: 60,
        text: "Inside",
        fontSize: 20,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        containerId: framedBox.id,
        frameId: frameLive.id,
        seed: 921_006,
        version: 1,
        versionNonce: ++nonce,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      framedText.id = "s28b-text";
      framedBox.boundElements = [{ id: framedText.id, type: "text" }];

      const deletedRect = newElement({
        type: "rectangle",
        x: 700,
        y: 400,
        width: 50,
        height: 50,
        seed: 921_007,
        version: 1,
        versionNonce: ++nonce,
        created: 1,
      }) as Mutable<ExcalidrawElement>;
      deletedRect.id = "s28b-dead-rect";
      deletedRect.isDeleted = true;

      const sceneEls = syncInvalidIndices([
        frameLive,
        frameDead,
        iframeLive,
        iframeDead,
        framedBox,
        framedText,
        deletedRect,
      ]);

      const scene = new Scene(sceneEls, { skipValidation: true });
      const nonDeletedMap1 = scene.getNonDeletedElementsMap();
      expect(scene.getFramesIncludingDeleted().length).toBe(2);
      expect(scene.getNonDeletedFramesLikes().map((f) => f.id)).toEqual([
        frameLive.id,
      ]);
      expect(scene.getNonDeletedIframeLikes().map((f) => f.id)).toEqual([
        iframeLive.id,
      ]);
      expect(scene.getNonDeletedElements().length).toBe(4);
      expect(nonDeletedMap1.size).toBe(4);
      expect(scene.getElement(deletedRect.id)?.id).toBe(deletedRect.id);
      expect(scene.getNonDeletedElement(deletedRect.id)).toBeNull();
      expect(scene.getNonDeletedElement(framedBox.id)?.id).toBe(framedBox.id);

      // CRITICAL IDENTITY CONTRACT: replaceAllElements MUST allocate a brand-new
      // nonDeletedElementsMap reference even when passed the exact same elements array!
      scene.replaceAllElements(sceneEls, { skipValidation: true });
      const nonDeletedMap2 = scene.getNonDeletedElementsMap();
      expect(nonDeletedMap2).not.toBe(nonDeletedMap1);
      expect(nonDeletedMap2.size).toBe(4);

      // 4-slot bitmask selectedElementsCache isolation & invalidation
      const selIds: AppState["selectedElementIds"] = {
        [frameLive.id]: true,
        [framedBox.id]: true,
      };
      const slot0 = scene.getSelectedElements({
        selectedElementIds: selIds,
        includeBoundTextElement: false,
        includeElementsInFrames: false,
      });
      const slot1 = scene.getSelectedElements({
        selectedElementIds: selIds,
        includeBoundTextElement: true,
        includeElementsInFrames: false,
      });
      const slot2 = scene.getSelectedElements({
        selectedElementIds: selIds,
        includeBoundTextElement: false,
        includeElementsInFrames: true,
      });
      const slot3 = scene.getSelectedElements({
        selectedElementIds: selIds,
        includeBoundTextElement: true,
        includeElementsInFrames: true,
      });
      // Repeat queries return cached identical array references
      expect(
        scene.getSelectedElements({
          selectedElementIds: selIds,
          includeBoundTextElement: false,
          includeElementsInFrames: false,
        }),
      ).toBe(slot0);
      expect(
        scene.getSelectedElements({
          selectedElementIds: selIds,
          includeBoundTextElement: true,
          includeElementsInFrames: false,
        }),
      ).toBe(slot1);
      expect(
        scene.getSelectedElements({
          selectedElementIds: selIds,
          includeBoundTextElement: false,
          includeElementsInFrames: true,
        }),
      ).toBe(slot2);
      expect(
        scene.getSelectedElements({
          selectedElementIds: selIds,
          includeBoundTextElement: true,
          includeElementsInFrames: true,
        }),
      ).toBe(slot3);
      expect(slot0.map((e) => e.id).sort()).toEqual(
        [frameLive.id, framedBox.id].sort(),
      );
      expect(slot1.map((e) => e.id).sort()).toEqual(
        [frameLive.id, framedBox.id, framedText.id].sort(),
      );
      expect(slot3.map((e) => e.id).sort()).toEqual(
        [frameLive.id, framedBox.id, framedText.id].sort(),
      );

      // replaceAllElements invalidates all 4 cache slots
      scene.replaceAllElements(sceneEls, { skipValidation: true });
      const nonDeletedMap3 = scene.getNonDeletedElementsMap();
      expect(nonDeletedMap3).not.toBe(nonDeletedMap2);
      expect(
        scene.getSelectedElements({
          selectedElementIds: selIds,
          includeBoundTextElement: false,
          includeElementsInFrames: false,
        }),
      ).not.toBe(slot0);
      expect(
        scene.getSelectedElements({
          selectedElementIds: selIds,
          includeBoundTextElement: true,
          includeElementsInFrames: true,
        }),
      ).not.toBe(slot3);

      // destroy() resets collections, allocates brand-new empty nonDeletedElementsMap, clears selection cache
      scene.destroy();
      const destroyedMap = scene.getNonDeletedElementsMap();
      expect(destroyedMap).not.toBe(nonDeletedMap3);
      expect(destroyedMap.size).toBe(0);
      expect(scene.getNonDeletedElements().length).toBe(0);
      expect(scene.getNonDeletedFramesLikes().length).toBe(0);
      expect(scene.getNonDeletedIframeLikes().length).toBe(0);
      expect(
        scene.getSelectedElements({
          selectedElementIds: selIds,
          includeBoundTextElement: true,
          includeElementsInFrames: true,
        }),
      ).toEqual([]);

      // 2. StoreSnapshot.maybeClone & StoreChange.create adversarial deletion traps
      const appState = createAppState();
      const basePool = syncInvalidIndices(
        Array.from({ length: 5 }, (_, i) => {
          const el = newElement({
            type: "rectangle",
            x: i * 100,
            y: 0,
            width: 80,
            height: 50,
            seed: 921_100 + i,
            version: 2,
            versionNonce: ++nonce,
            created: 1,
          }) as Mutable<OrderedExcalidrawElement>;
          el.id = `s28b-st-${i}`;
          return el;
        }),
      );
      const map0 = arrayToMap(basePool) as SceneElementsMap;
      const snap0 = StoreSnapshot.create(map0, appState);

      // Trap 1: Simultaneous 1 hard-delete + 1 brand-new insert => SAME Map.size (5 === 5)!
      const elInserted = newElement({
        type: "rectangle",
        x: 900,
        y: 0,
        width: 80,
        height: 50,
        seed: 921_200,
        version: 1,
        versionNonce: ++nonce,
        created: 1,
      }) as Mutable<OrderedExcalidrawElement>;
      elInserted.id = "s28b-st-new";
      elInserted.index = "a9" as FractionalIndex;

      const mapSameSizeSwap = new Map(map0) as SceneElementsMap;
      mapSameSizeSwap.delete("s28b-st-2");
      mapSameSizeSwap.set(elInserted.id, elInserted);
      expect(mapSameSizeSwap.size).toBe(snap0.elements.size);

      const snap1 = snap0.maybeClone(
        CaptureUpdateAction.IMMEDIATELY,
        mapSameSizeSwap,
        appState,
      );
      expect(snap1).not.toBe(snap0);
      const change1 = StoreChange.create(snap0, snap1);
      expect(Object.keys(change1.elements).sort()).toEqual([
        "s28b-st-2",
        "s28b-st-new",
      ]);
      expect(change1.elements["s28b-st-2"].isDeleted).toBe(true);
      expect(change1.elements["s28b-st-new"].isDeleted).toBe(false);
      // Structural clone invariant: untouched keys keep exact `===` reference; changed key is deep-cloned
      expect(snap1.elements.get("s28b-st-0")).toBe(
        snap0.elements.get("s28b-st-0"),
      );
      expect(snap1.elements.get("s28b-st-new")).not.toBe(elInserted);

      // Trap 2: Simultaneous 1 hard-delete + 1 uninitialized pending image => SAME Map.size!
      const pendingImage = newImageElement({
        type: "image",
        x: 1_000,
        y: 0,
        width: 100,
        height: 100,
        fileId: null,
        status: "pending",
        seed: 921_201,
        version: 1,
        versionNonce: ++nonce,
        created: 1,
      }) as Mutable<OrderedExcalidrawElement>;
      pendingImage.id = "s28b-pending-img";
      pendingImage.index = "aA" as FractionalIndex;

      const mapDelPlusPending = new Map(snap1.elements) as SceneElementsMap;
      mapDelPlusPending.delete("s28b-st-3");
      mapDelPlusPending.set(pendingImage.id, pendingImage);
      expect(mapDelPlusPending.size).toBe(snap1.elements.size);

      const snap2 = snap1.maybeClone(
        CaptureUpdateAction.IMMEDIATELY,
        mapDelPlusPending,
        appState,
      );
      expect(snap2).not.toBe(snap1);
      const change2 = StoreChange.create(snap1, snap2);
      expect(Object.keys(change2.elements)).toEqual(["s28b-st-3"]);
      expect(change2.elements["s28b-st-3"].isDeleted).toBe(true);
      expect(pendingImage.id in change2.elements).toBe(false);

      // Trap 3: No-deletion 1-element version bump detects strictly that 1 element
      const mapSingleBump = new Map(snap2.elements) as SceneElementsMap;
      const el0Prev = mapSingleBump.get("s28b-st-0")!;
      mapSingleBump.set(
        "s28b-st-0",
        newElementWith(el0Prev, { x: el0Prev.x + 25 }),
      );
      const snap3 = snap2.maybeClone(
        CaptureUpdateAction.IMMEDIATELY,
        mapSingleBump,
        appState,
      );
      const change3 = StoreChange.create(snap2, snap3);
      expect(Object.keys(change3.elements)).toEqual(["s28b-st-0"]);
      expect(snap3.elements.get("s28b-st-1")).toBe(
        snap2.elements.get("s28b-st-1"),
      );

      // 3. #54 `hasSameVersionElementChange` exhaustive field matrix
      const svRect = newElement({
        type: "rectangle",
        x: 10,
        y: 10,
        width: 100,
        height: 60,
        seed: 921_301,
        version: 5,
        versionNonce: 500_001,
        created: 1,
      }) as Mutable<OrderedExcalidrawElement & ExcalidrawRectangleElement>;
      svRect.id = "s28b-sv-rect";
      svRect.index = "a0" as FractionalIndex;
      svRect.boundElements = [{ id: "s28b-sv-text", type: "text" }];

      const svText = newTextElement({
        x: 20,
        y: 20,
        text: "Label",
        fontSize: 20,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        containerId: svRect.id,
        seed: 921_302,
        version: 5,
        versionNonce: 500_002,
        created: 1,
      }) as Mutable<OrderedExcalidrawElement & ExcalidrawTextElement>;
      svText.id = "s28b-sv-text";
      svText.index = "a1" as FractionalIndex;
      svText.baseFontSize = 20;

      const svArrow = newArrowElement({
        type: "arrow",
        x: 110,
        y: 40,
        width: 120,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 0)],
        seed: 921_303,
        version: 5,
        versionNonce: 500_003,
        created: 1,
      }) as Mutable<OrderedExcalidrawElement & ExcalidrawArrowElement>;
      svArrow.id = "s28b-sv-arrow";
      svArrow.index = "a2" as FractionalIndex;
      svArrow.startBinding = {
        elementId: svRect.id,
        mode: "orbit",
        fixedPoint: [1, 0.5],
      };
      svArrow.endBinding = null;

      const svBaseMap = arrayToMap([
        svRect,
        svText,
        svArrow,
      ]) as SceneElementsMap;
      const svSnapBase = StoreSnapshot.create(svBaseMap, appState);

      // Identical references under NEVER -> no change (fast short-circuit)
      const svSameRefMap = new Map(svBaseMap) as SceneElementsMap;
      expect(
        svSnapBase.maybeClone(
          CaptureUpdateAction.NEVER,
          svSameRefMap,
          appState,
        ),
      ).toBe(svSnapBase);

      const sameVersionMutations: ReadonlyArray<{
        label: string;
        targetId: string;
        mutate: () => OrderedExcalidrawElement;
      }> = [
        {
          label: "versionNonce",
          targetId: svRect.id,
          mutate: () => ({ ...svRect, versionNonce: 500_999 }),
        },
        {
          label: "index",
          targetId: svRect.id,
          mutate: () => ({ ...svRect, index: "a0V" as FractionalIndex }),
        },
        {
          label: "frameId",
          targetId: svRect.id,
          mutate: () => ({ ...svRect, frameId: "frame-x" }),
        },
        {
          label: "angle",
          targetId: svRect.id,
          mutate: () => ({ ...svRect, angle: 0.25 as Radians }),
        },
        {
          label: "boundElements-add",
          targetId: svRect.id,
          mutate: () => ({
            ...svRect,
            boundElements: [
              { id: "s28b-sv-text", type: "text" },
              { id: "s28b-sv-arrow", type: "arrow" },
            ],
          }),
        },
        {
          label: "boundElements-type-change",
          targetId: svRect.id,
          mutate: () => ({
            ...svRect,
            boundElements: [{ id: "s28b-sv-text", type: "arrow" }],
          }),
        },
        {
          label: "containerId",
          targetId: svText.id,
          mutate: () => ({ ...svText, containerId: null }),
        },
        {
          label: "baseFontSize",
          targetId: svText.id,
          mutate: () => ({ ...svText, baseFontSize: 16 }),
        },
        {
          label: "startBinding.elementId",
          targetId: svArrow.id,
          mutate: () => ({
            ...svArrow,
            startBinding: {
              elementId: "other-rect",
              mode: "orbit",
              fixedPoint: [1, 0.5],
            },
          }),
        },
        {
          label: "endBinding.elementId",
          targetId: svArrow.id,
          mutate: () => ({
            ...svArrow,
            endBinding: {
              elementId: "target-rect",
              mode: "orbit",
              fixedPoint: [0, 0.5],
            },
          }),
        },
      ];

      for (const tc of sameVersionMutations) {
        const nextMap = new Map(svBaseMap) as SceneElementsMap;
        nextMap.set(tc.targetId, tc.mutate());

        // CaptureUpdateAction.NEVER MUST detect same-version change
        const nextNever = svSnapBase.maybeClone(
          CaptureUpdateAction.NEVER,
          nextMap,
          appState,
        );
        expect(nextNever).not.toBe(svSnapBase);
        const neverChange = StoreChange.create(svSnapBase, nextNever);
        expect(Object.keys(neverChange.elements)).toEqual([tc.targetId]);

        // CaptureUpdateAction.IMMEDIATELY MUST ignore same-version change
        const nextImm = svSnapBase.maybeClone(
          CaptureUpdateAction.IMMEDIATELY,
          nextMap,
          appState,
        );
        expect(nextImm).toBe(svSnapBase);
      }

      // 4. Store.scheduleMicroAction(NEVER) `inPlaceRefIndices` syncs reconciled in-place
      //    index onto `store.snapshot` WITHOUT swallowing uncommitted local draft edits!
      const draftEl = newElement({
        type: "rectangle",
        x: 100,
        y: 100,
        width: 80,
        height: 50,
        seed: 921_401,
        version: 1,
        versionNonce: ++nonce,
        created: 1,
      }) as Mutable<OrderedExcalidrawElement>;
      draftEl.id = "s28b-draft";
      draftEl.index = "a0" as FractionalIndex;

      const peerEl = newElement({
        type: "rectangle",
        x: 240,
        y: 100,
        width: 80,
        height: 50,
        seed: 921_402,
        version: 1,
        versionNonce: ++nonce,
        created: 1,
      }) as Mutable<OrderedExcalidrawElement>;
      peerEl.id = "s28b-peer";
      peerEl.index = "a1" as FractionalIndex;

      const microScene = new Scene([draftEl, peerEl], { skipValidation: true });
      const mockAppForStore = {
        scene: microScene,
        state: appState,
      } as unknown as App;
      const store = new Store(mockAppForStore);

      // Initial snapshot captures draftEl at (x=100, index="a0")
      store.snapshot = StoreSnapshot.create(
        arrayToMap([{ ...draftEl }, { ...peerEl }]) as SceneElementsMap,
        appState,
      );

      // Simulate reconciliation mutating live draftEl's `index` IN PLACE to "a2" (after peerEl "a1")
      // while user also has an uncommitted local edit `x = 555` on the same live object ref!
      draftEl.index = "a2" as FractionalIndex;
      draftEl.x = 555;

      store.scheduleMicroAction({
        action: CaptureUpdateAction.NEVER,
        elements: [peerEl, draftEl],
        appState,
      });
      store.commit(undefined, undefined);

      const syncedDraftInSnap = store.snapshot.elements.get(draftEl.id)!;
      expect(syncedDraftInSnap.index).toBe("a2");
      // Uncommitted local edit `x = 555` MUST NOT be swallowed into the snapshot!
      expect(syncedDraftInSnap.x).toBe(100);
    });

    it("(c) fractionalIndex.ts: validateOrderKey boundary matrix, endpoint dirty detection, immutable/deterministic & syncMovedIndices fallback traps", () => {
      let nonce = 922_000;
      const makeRawEl = (id: string, index: unknown): ExcalidrawElement => {
        const el = newElement({
          type: "rectangle",
          x: 0,
          y: 0,
          width: 40,
          height: 40,
          seed: ++nonce,
          version: 1,
          versionNonce: nonce,
          created: 1,
        }) as Mutable<ExcalidrawElement>;
        el.id = id;
        (el as { index: unknown }).index = index;
        return el;
      };

      // 1. Exact validateOrderKey boundary matrix (guards any fast-path ASCII validator!)
      const validBoundaryKeys = [
        "a0",
        "a1",
        "a01",
        "a001",
        "b00",
        "b001",
        "Y00",
        "Z0",
        "Zz",
        `z${"z".repeat(26)}`,
        `A${"0".repeat(26)}1`,
      ] as const;

      for (let i = 0; i < validBoundaryKeys.length; i++) {
        const key = validBoundaryKeys[i];
        const elMut = makeRawEl(`s28c-v-mut-${i}`, key);
        const elImm = makeRawEl(`s28c-v-imm-${i}`, key);
        const elDet = makeRawEl(`s28c-v-det-${i}`, key);

        const resMut = syncInvalidIndices([elMut]);
        expect(resMut[0].index).toBe(key);
        expect(resMut[0].version).toBe(1);

        const resImm = syncInvalidIndicesImmutable([elImm]);
        expect(resImm).toBeDefined();
        expect(resImm!.get(elImm.id)).toBe(elImm);
        expect(resImm!.get(elImm.id)!.index).toBe(key);

        const resDet = syncInvalidIndicesDeterministic([elDet]);
        expect(resDet[0]).toBe(elDet);
        expect(resDet[0].index).toBe(key);
      }

      const invalidBoundaryKeys: readonly unknown[] = [
        "",
        "a",
        "Z",
        "b0",
        "Y0",
        "a00", // trailing zero in fractional part (intLen=2, frac="0")
        "a010", // trailing zero in fractional part (intLen=2, frac="10")
        "b000", // trailing zero in fractional part (intLen=3, frac="0")
        `A${"0".repeat(26)}`, // smallest forbidden integer key
        "0a", // digit head
        "9z", // digit head
        "a0!", // non-base62 char
        "a0_", // non-base62 char
        "a0 ", // trailing space
        "zd0032", // intLen=27, too short
        123, // non-string
        null,
        undefined,
      ];

      for (let i = 0; i < invalidBoundaryKeys.length; i++) {
        const badKey = invalidBoundaryKeys[i];
        const elMut = makeRawEl(`s28c-inv-mut-${i}`, badKey);
        const elImm = makeRawEl(`s28c-inv-imm-${i}`, badKey);
        const elDet = makeRawEl(`s28c-inv-det-${i}`, badKey);

        const resMut = syncInvalidIndices([elMut]);
        expect(resMut[0].version).toBe(2);
        expect(() =>
          validateFractionalIndices(resMut, {
            shouldThrow: true,
            includeBoundTextValidation: true,
            ignoreLogs: true,
          }),
        ).not.toThrow();

        const resImm = syncInvalidIndicesImmutable([elImm]);
        expect(resImm).toBeDefined();
        const immEl = resImm!.get(elImm.id)!;
        expect(immEl).not.toBe(elImm);
        expect(elImm.version).toBe(1); // input NEVER mutated
        expect(immEl.version).toBe(2);
        expect(() =>
          validateFractionalIndices(Array.from(resImm!.values()), {
            shouldThrow: true,
            includeBoundTextValidation: true,
            ignoreLogs: true,
          }),
        ).not.toThrow();

        const resDet = syncInvalidIndicesDeterministic([elDet]);
        expect(resDet[0]).not.toBe(elDet);
        expect(resDet[0].version).toBe(1); // deterministic NEVER bumps version
        expect(resDet[0].versionNonce).toBe(elDet.versionNonce);
        expect(() =>
          validateFractionalIndices(resDet, {
            shouldThrow: true,
            includeBoundTextValidation: true,
            ignoreLogs: true,
          }),
        ).not.toThrow();
      }

      // 2. Single hidden duplicate or inverted pair at start (0/1), middle (50/51), and end (98/99)
      //    of a 100-element array MUST be caught by all 3 sync functions.
      const baseValid100 = syncInvalidIndices(
        Array.from({ length: 100 }, (_, i) => makeRawEl(`s28c-100-${i}`, null)),
      );

      const faultPositions: ReadonlyArray<{
        kind: "duplicate" | "inverted";
        idx: number;
      }> = [
        { kind: "duplicate", idx: 0 },
        { kind: "duplicate", idx: 50 },
        { kind: "duplicate", idx: 98 },
        { kind: "inverted", idx: 0 },
        { kind: "inverted", idx: 50 },
        { kind: "inverted", idx: 98 },
      ];

      for (const fault of faultPositions) {
        const makeFaulty100 = () => {
          const arr = baseValid100.map((el) => ({ ...el }));
          if (fault.kind === "duplicate") {
            arr[fault.idx + 1] = {
              ...arr[fault.idx + 1],
              index: arr[fault.idx].index,
            };
          } else {
            const tmp = arr[fault.idx].index;
            arr[fault.idx] = {
              ...arr[fault.idx],
              index: arr[fault.idx + 1].index,
            };
            arr[fault.idx + 1] = { ...arr[fault.idx + 1], index: tmp };
          }
          return arr;
        };

        const mutOut = syncInvalidIndices(makeFaulty100());
        expect(() =>
          validateFractionalIndices(mutOut, {
            shouldThrow: true,
            includeBoundTextValidation: true,
            ignoreLogs: true,
          }),
        ).not.toThrow();

        const immIn = makeFaulty100();
        const immOut = syncInvalidIndicesImmutable(immIn);
        expect(immOut).toBeDefined();
        expect(() =>
          validateFractionalIndices(Array.from(immOut!.values()), {
            shouldThrow: true,
            includeBoundTextValidation: true,
            ignoreLogs: true,
          }),
        ).not.toThrow();
        // Distant valid element preserves exact `===` ref in Immutable mode
        const farIdx = fault.idx < 50 ? 90 : 10;
        expect(immOut!.get(immIn[farIdx].id)).toBe(immIn[farIdx]);

        const detIn = makeFaulty100();
        const detOut = syncInvalidIndicesDeterministic(detIn);
        expect(() =>
          validateFractionalIndices(detOut, {
            shouldThrow: true,
            includeBoundTextValidation: true,
            ignoreLogs: true,
          }),
        ).not.toThrow();
        expect(detOut[farIdx]).toBe(detIn[farIdx]);
        expect(detOut[fault.idx + 1].version).toBe(
          detIn[fault.idx + 1].version,
        );
      }

      // 3. `syncInvalidIndicesDeterministic` with `inPlaceIds` honors writable in-place mutation
      //    and safely clones `Object.freeze` elements without throwing.
      const detValidPrev = makeRawEl("s28c-ip-0", "a1");
      const detWritableDirty = makeRawEl("s28c-ip-1", "a00"); // invalid trailing zero
      const detFrozenDirty = Object.freeze(makeRawEl("s28c-ip-2", "b0")); // invalid short key + frozen
      const detValidNext = makeRawEl("s28c-ip-3", "a9");

      const detInPlaceOut = syncInvalidIndicesDeterministic(
        [detValidPrev, detWritableDirty, detFrozenDirty, detValidNext],
        {
          inPlaceIds: new Set([detWritableDirty.id, detFrozenDirty.id]),
        },
      );
      expect(detInPlaceOut[0]).toBe(detValidPrev);
      expect(detInPlaceOut[1]).toBe(detWritableDirty); // mutated in place!
      expect(detInPlaceOut[2]).not.toBe(detFrozenDirty); // frozen -> safely cloned!
      expect(detInPlaceOut[3]).toBe(detValidNext);
      expect(detInPlaceOut[1].version).toBe(1);
      expect(detInPlaceOut[2].version).toBe(1);
      expect(() =>
        validateFractionalIndices(detInPlaceOut, {
          shouldThrow: true,
          includeBoundTextValidation: true,
          ignoreLogs: true,
        }),
      ).not.toThrow();

      // 4. `syncMovedIndices` valid batch move + adversarial hidden unmoved fault fallback traps
      const baseValid200 = syncInvalidIndices(
        Array.from({ length: 200 }, (_, i) => makeRawEl(`s28c-200-${i}`, null)),
      );
      const batchIn = baseValid200.map((el) => ({ ...el }));
      // Move 10 elements (5 contiguous + 5 scattered) to new slots
      const movedIds200 = new Set<string>();
      const movedEls200: ExcalidrawElement[] = [];
      for (const idx of [10, 11, 12, 13, 14, 40, 75, 110, 145, 180]) {
        movedIds200.add(batchIn[idx].id);
        movedEls200.push(batchIn[idx]);
      }
      const unmoved200 = batchIn.filter((el) => !movedIds200.has(el.id));
      const reordered200 = [
        ...unmoved200.slice(0, 60),
        ...movedEls200.slice(0, 5),
        ...unmoved200.slice(60, 130),
        ...movedEls200.slice(5),
        ...unmoved200.slice(130),
      ];
      const movedMap200 = arrayToMap(movedEls200) as ElementsMap;
      const origById200 = arrayToMap(baseValid200);
      const batchOut = syncMovedIndices(reordered200, movedMap200);
      expect(() =>
        validateFractionalIndices(batchOut, {
          shouldThrow: true,
          includeBoundTextValidation: true,
          ignoreLogs: true,
        }),
      ).not.toThrow();
      for (const el of batchOut) {
        const orig = origById200.get(el.id)!;
        if (movedIds200.has(el.id)) {
          expect(el.version).toBe(orig.version + 1);
        } else {
          expect(el.index).toBe(orig.index);
          expect(el.version).toBe(orig.version);
        }
      }

      // Trap A: Moving 1 valid element while a hidden UNMOVED duplicate exists elsewhere
      // MUST trigger full fallback and repair the hidden fault!
      const trapAIn = baseValid100.slice(0, 50).map((el) => ({ ...el }));
      // Plant hidden duplicate at [5, 6] (NOT in movedElements!)
      trapAIn[6] = { ...trapAIn[6], index: trapAIn[5].index };
      // Move element 35 validly to slot 30
      const [moved35] = trapAIn.splice(35, 1);
      trapAIn.splice(30, 0, moved35);
      const trapAOut = syncMovedIndices(
        trapAIn,
        new Map([[moved35.id, moved35]]) as ElementsMap,
      );
      expect(() =>
        validateFractionalIndices(trapAOut, {
          shouldThrow: true,
          includeBoundTextValidation: true,
          ignoreLogs: true,
        }),
      ).not.toThrow();

      // Trap B: Empty movedElements — fast no-op on valid array vs fallback on dirty array
      const emptyValidIn = baseValid100.slice(0, 50).map((el) => ({ ...el }));
      const emptyValidOut = syncMovedIndices(
        emptyValidIn,
        new Map() as ElementsMap,
      );
      for (let i = 0; i < emptyValidOut.length; i++) {
        expect(emptyValidOut[i].index).toBe(baseValid100[i].index);
        expect(emptyValidOut[i].version).toBe(baseValid100[i].version);
      }

      const emptyDirtyIn = baseValid100.slice(0, 50).map((el) => ({ ...el }));
      emptyDirtyIn[25] = { ...emptyDirtyIn[25], index: emptyDirtyIn[24].index };
      const emptyDirtyOut = syncMovedIndices(
        emptyDirtyIn,
        new Map() as ElementsMap,
      );
      expect(() =>
        validateFractionalIndices(emptyDirtyOut, {
          shouldThrow: true,
          includeBoundTextValidation: true,
          ignoreLogs: true,
        }),
      ).not.toThrow();

      // 5. orderByFractionalIndex strict weak order oracle across 60 mixed elements & 5 Mulberry32 shuffles
      const mixed60: OrderedExcalidrawElement[] = [];
      for (let i = 0; i < 36; i++) {
        mixed60.push(
          makeRawEl(
            `v-${String(i).padStart(2, "0")}`,
            baseValid100[i].index,
          ) as OrderedExcalidrawElement,
        );
      }
      // 6 duplicate valid keys with distinct IDs
      for (let i = 0; i < 6; i++) {
        mixed60.push(
          makeRawEl(
            `vdup-${i}`,
            baseValid100[i * 4].index,
          ) as OrderedExcalidrawElement,
        );
      }
      // 18 invalid / boundary / missing keys
      for (let i = 0; i < invalidBoundaryKeys.length; i++) {
        mixed60.push(
          makeRawEl(
            `inv-${String(i).padStart(2, "0")}`,
            invalidBoundaryKeys[i],
          ) as OrderedExcalidrawElement,
        );
      }
      expect(mixed60.length).toBe(60);

      const expectedSortedIds = orderByFractionalIndex(mixed60).map(
        (el) => el.id,
      );
      // All 42 valid elements MUST appear before all 18 invalid elements; invalid bucket sorted by `id`
      const validSlice = expectedSortedIds.slice(0, 42);
      const invalidSlice = expectedSortedIds.slice(42);
      expect(validSlice.every((id) => !id.startsWith("inv-"))).toBe(true);
      expect(invalidSlice.every((id) => id.startsWith("inv-"))).toBe(true);
      expect(invalidSlice).toEqual([...invalidSlice].sort());

      // Permutation invariance across 5 deterministic Mulberry32 shuffles
      let shuffleState = 922_777 | 0;
      const nextShuffleRand = () => {
        shuffleState = (shuffleState + 0x6d2b79f5) | 0;
        let t = Math.imul(
          shuffleState ^ (shuffleState >>> 15),
          1 | shuffleState,
        );
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      for (let s = 0; s < 5; s++) {
        const shuffled = mixed60.slice();
        for (let i = shuffled.length - 1; i > 0; i--) {
          const j = Math.floor(nextShuffleRand() * (i + 1));
          const tmp = shuffled[i];
          shuffled[i] = shuffled[j];
          shuffled[j] = tmp;
        }
        expect(orderByFractionalIndex(shuffled).map((el) => el.id)).toEqual(
          expectedSortedIds,
        );
      }
    });
  });

  describe("Suite 29: Perf Shot #10 — resizeElements.ts & elbowArrow.ts 60Hz invariants and parity", () => {
    it("(a) resizeElements.ts preserves #40 single triggerUpdate, all-or-nothing abort, sticky-note/elbow order, flip, and originalBoundingBox cache invalidation", () => {
      // 1. Mixed multi-resize: rect + labeled arrow + bound text + sticky note + selected elbow + external arrow
      const rect = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 120,
        height: 80,
        seed: 29_001,
      }) as Mutable<ExcalidrawRectangleElement>;
      const rect2 = newElement({
        type: "rectangle",
        x: 300,
        y: 200,
        width: 100,
        height: 60,
        seed: 29_002,
      }) as Mutable<ExcalidrawRectangleElement>;
      const arrow = newArrowElement({
        type: "arrow",
        x: 120,
        y: 40,
        width: 180,
        height: 160,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(90, 80),
          pointFrom<LocalPoint>(180, 160),
        ],
        seed: 29_003,
      }) as Mutable<ExcalidrawArrowElement>;
      arrow.startBinding = {
        elementId: rect.id,
        fixedPoint: [1, 0.5],
        mode: "orbit",
      };
      arrow.endBinding = {
        elementId: rect2.id,
        fixedPoint: [0, 0.5],
        mode: "orbit",
      };
      const arrowLabel = newTextElement({
        x: 190,
        y: 110,
        text: "edge",
        originalText: "edge",
        fontSize: 18,
        containerId: arrow.id,
        seed: 29_004,
      }) as Mutable<ExcalidrawTextElement>;
      arrow.boundElements = [{ id: arrowLabel.id, type: "text" }];

      const extArrow = newArrowElement({
        type: "arrow",
        x: -100,
        y: 40,
        width: 95,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(95, 0)],
        seed: 29_005,
      }) as Mutable<ExcalidrawArrowElement>;
      extArrow.endBinding = {
        elementId: rect.id,
        fixedPoint: [0, 0.5],
        mode: "orbit",
      };
      rect.boundElements = [
        { id: arrow.id, type: "arrow" },
        { id: extArrow.id, type: "arrow" },
      ];
      rect2.boundElements = [{ id: arrow.id, type: "arrow" }];

      const sticky = newStickyNoteElement({
        type: "stickynote",
        x: 0,
        y: 200,
        width: 160,
        height: 160,
        seed: 29_006,
      }) as Mutable<ExcalidrawStickyNoteElement>;
      const stickyLabel = newTextElement({
        x: 10,
        y: 210,
        text: "Note",
        originalText: "Note",
        fontSize: 20,
        containerId: sticky.id,
        seed: 29_007,
      }) as Mutable<ExcalidrawTextElement>;
      sticky.boundElements = [{ id: stickyLabel.id, type: "text" }];

      const scene = new Scene();
      scene.replaceAllElements(
        syncInvalidIndices([
          rect,
          rect2,
          arrow,
          arrowLabel,
          extArrow,
          sticky,
          stickyLabel,
        ]),
      );

      let triggerCount = 0;
      const unsub = scene.onUpdate(() => {
        triggerCount++;
      });

      const selected = [
        rect,
        rect2,
        arrow,
        arrowLabel,
        sticky,
        stickyLabel,
      ] as NonDeletedExcalidrawElement[];
      const origMap = new Map<string, NonDeletedExcalidrawElement>();
      for (const el of selected) {
        origMap.set(el.id, {
          ...el,
          ...("points" in el
            ? {
                points: el.points.map((p) => pointFrom<LocalPoint>(p[0], p[1])),
              }
            : {}),
        } as NonDeletedExcalidrawElement);
      }

      // Single resize tick -> exactly 1 triggerUpdate (#40)
      transformElements(
        origMap,
        "se",
        selected,
        scene,
        false,
        false,
        false,
        600,
        540,
        0,
        0,
      );
      expect(triggerCount).toBe(1);
      expect(rect.width).toBeGreaterThan(120);
      expect(rect2.x).toBeGreaterThan(300);

      // Flip across X/Y via "se" handle past anchor (0, 0) -> single triggerUpdate
      transformElements(
        origMap,
        "se",
        selected,
        scene,
        false,
        false,
        false,
        -200,
        -150,
        0,
        0,
      );
      expect(triggerCount).toBe(2);
      expect(rect.x).toBeLessThan(0);

      // Cache invalidation trap: reuse SAME `origMap` reference with a DIFFERENT `selected` subset
      const subSelected = [rect, rect2] as NonDeletedExcalidrawElement[];
      const prevRect2Width = rect2.width;
      transformElements(
        origMap,
        "se",
        subSelected,
        scene,
        false,
        false,
        false,
        800,
        520,
        0,
        0,
      );
      expect(triggerCount).toBe(3);
      // Subset bounding box is [0,0]..[400,260] (height 260, not 360 with sticky)
      expect(rect2.height).toBeCloseTo(60 * (520 / 260), 4);
      expect(rect2.width).not.toBe(prevRect2Width);

      // Cache aliasing trap: direct resizeMultipleElements with originalElementsMap === live elementsMap
      // MUST NOT serve a stale cached bbox after in-place mutations
      const liveElementsMap = scene.getNonDeletedElementsMap();
      const prevRectWidthAlias = rect.width;
      resizeMultipleElements(
        subSelected,
        liveElementsMap,
        "se",
        scene,
        liveElementsMap,
        { nextWidth: 1_000, nextHeight: 600 },
      );
      expect(rect.width).not.toBe(prevRectWidthAlias);
      const afterFirstAliasWidth = rect.width;
      resizeMultipleElements(
        subSelected,
        liveElementsMap,
        "se",
        scene,
        liveElementsMap,
        { nextWidth: 500, nextHeight: 300 },
      );
      expect(rect.width).toBeCloseTo(afterFirstAliasWidth / 2, 3);

      // All-or-nothing abort guard: shrink below MIN_FONT_SIZE -> 0 mutations, 0 triggerUpdates
      const vRectBefore = rect.version;
      const vRect2Before = rect2.version;
      const triggersBeforeAbort = triggerCount;
      resizeMultipleElements(
        selected,
        scene.getNonDeletedElementsMap(),
        "se",
        scene,
        origMap,
        { nextWidth: 1, nextHeight: 1, shouldMaintainAspectRatio: true },
      );
      expect(rect.version).toBe(vRectBefore);
      expect(rect2.version).toBe(vRect2Before);
      expect(triggerCount).toBe(triggersBeforeAbort);

      // [P1 #2 regression]: arrow label grown via keepAspectRatio (fontSize 20 -> ~28)
      // followed by non-proportional shrink at same fontSize MUST re-wrap (no stale pre-mutation maxWidth cache hit)
      const wrapArrow = newArrowElement({
        type: "arrow",
        x: 0,
        y: 0,
        width: 400,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(400, 0)],
        seed: 29_011,
      }) as Mutable<ExcalidrawArrowElement>;
      const wrapLabel = newTextElement({
        x: 50,
        y: -10,
        text: "alpha beta gamma delta epsilon zeta",
        originalText: "alpha beta gamma delta epsilon zeta",
        fontSize: 20,
        containerId: wrapArrow.id,
        seed: 29_012,
      }) as Mutable<ExcalidrawTextElement>;
      wrapArrow.boundElements = [{ id: wrapLabel.id, type: "text" }];
      const wrapRect = newElement({
        type: "rectangle",
        x: 0,
        y: 100,
        width: 400,
        height: 100,
        seed: 29_013,
      }) as Mutable<ExcalidrawRectangleElement>;
      const wrapScene = new Scene();
      wrapScene.replaceAllElements(
        syncInvalidIndices([wrapArrow, wrapLabel, wrapRect]),
      );
      const wrapSel = [wrapArrow, wrapRect] as NonDeletedExcalidrawElement[];
      const wrapOrig = new Map<string, NonDeletedExcalidrawElement>([
        [
          wrapArrow.id,
          {
            ...wrapArrow,
            points: wrapArrow.points.map((p) =>
              pointFrom<LocalPoint>(p[0], p[1]),
            ),
          } as NonDeletedExcalidrawElement,
        ],
        [wrapLabel.id, { ...wrapLabel } as NonDeletedExcalidrawElement],
        [wrapRect.id, { ...wrapRect } as NonDeletedExcalidrawElement],
      ]);
      // Tick 1: proportional grow (arrow width 600 -> maxWidth = 420px >= 350px, fits unwrapped; fontSize grows > 25)
      resizeMultipleElements(
        wrapSel,
        wrapScene.getNonDeletedElementsMap(),
        "se",
        wrapScene,
        wrapOrig,
        { nextWidth: 600, nextHeight: 300, shouldMaintainAspectRatio: true },
      );
      expect(wrapLabel.fontSize).toBeGreaterThan(25);
      expect(wrapLabel.text).toBe("alpha beta gamma delta epsilon zeta");
      // Tick 2: update orig snapshot fontSize on SAME wrapOrig ref (simulating non-proportional shrink at same grown fontSize)
      wrapOrig.set(wrapLabel.id, {
        ...wrapLabel,
      } as NonDeletedExcalidrawElement);
      // Shrink arrow width to 120 -> maxWidth = max(84, ~282) < 350px -> MUST wrap!
      resizeMultipleElements(
        wrapSel,
        wrapScene.getNonDeletedElementsMap(),
        "se",
        wrapScene,
        wrapOrig,
        { nextWidth: 120, nextHeight: 200, shouldMaintainAspectRatio: false },
      );
      expect(wrapLabel.text).toContain("\n");

      // Multi-rotate: skips frame, unbinds external-bound selected arrow, single triggerUpdate
      const frame = newFrameElement({
        x: 0,
        y: 0,
        width: 500,
        height: 500,
        seed: 29_008,
      }) as Mutable<ExcalidrawFrameElement>;
      const unSelectedTarget = newElement({
        type: "rectangle",
        x: 700,
        y: 700,
        width: 80,
        height: 80,
        seed: 29_009,
      }) as Mutable<ExcalidrawRectangleElement>;
      const halfBoundArrow = newArrowElement({
        type: "arrow",
        x: 400,
        y: 230,
        width: 300,
        height: 470,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(300, 470)],
        seed: 29_010,
      }) as Mutable<ExcalidrawArrowElement>;
      halfBoundArrow.startBinding = {
        elementId: rect2.id,
        fixedPoint: [1, 0.5],
        mode: "orbit",
      };
      halfBoundArrow.endBinding = {
        elementId: unSelectedTarget.id,
        fixedPoint: [0, 0.5],
        mode: "orbit",
      };
      rect2.boundElements = [
        ...(rect2.boundElements ?? []),
        { id: halfBoundArrow.id, type: "arrow" },
      ];
      unSelectedTarget.boundElements = [
        { id: halfBoundArrow.id, type: "arrow" },
      ];
      scene.replaceAllElements(
        syncInvalidIndices([
          ...scene.getElementsIncludingDeleted(),
          frame,
          unSelectedTarget,
          halfBoundArrow,
        ]),
      );
      const triggersBeforeRot = triggerCount;
      const rotSel = [
        frame,
        rect,
        rect2,
        halfBoundArrow,
      ] as NonDeletedExcalidrawElement[];
      const rotOrig = new Map(rotSel.map((el) => [el.id, { ...el }]));
      transformElements(
        rotOrig,
        "rotation",
        rotSel,
        scene,
        false,
        false,
        false,
        350,
        200,
        200,
        200,
      );
      expect(triggerCount).toBe(triggersBeforeRot + 1);
      expect(frame.angle).toBe(0);
      expect(rect.angle).not.toBe(0);
      // Unselected end MUST be unbound, selected start MUST remain bound
      expect(halfBoundArrow.startBinding?.elementId).toBe(rect2.id);
      expect(halfBoundArrow.endBinding).toBeNull();

      unsub();
    });

    it("(b) elbowArrow.ts preserves routing parity, drag short-circuits, live hover mutation safety, and validateElbowPoints", () => {
      const boxA = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 100,
        height: 60,
        seed: 29_101,
      }) as Mutable<ExcalidrawRectangleElement>;
      const boxB = newElement({
        type: "rectangle",
        x: 260,
        y: 140,
        width: 110,
        height: 70,
        angle: 0.25 as Radians,
        seed: 29_102,
      }) as Mutable<ExcalidrawRectangleElement>;
      const elbow = newArrowElement({
        type: "arrow",
        x: 100,
        y: 30,
        width: 160,
        height: 145,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(80, 0),
          pointFrom<LocalPoint>(80, 145),
          pointFrom<LocalPoint>(160, 145),
        ],
        elbowed: true,
        roundness: null,
        startArrowhead: "arrow",
        endArrowhead: "arrow",
        seed: 29_103,
      }) as Mutable<ExcalidrawElbowArrowElement>;
      elbow.startBinding = {
        elementId: boxA.id,
        fixedPoint: [1, 0.5],
        mode: "orbit",
      };
      elbow.endBinding = {
        elementId: boxB.id,
        fixedPoint: [0, 0.5],
        mode: "orbit",
      };

      const rawMap = arrayToMap(
        syncInvalidIndices([boxA, boxB, elbow]),
      ) as NonDeletedSceneElementsMap;

      // 1. Standard bound route is strictly orthogonal
      const routed = updateElbowArrowPoints(
        elbow,
        rawMap,
        {
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(160, 145),
          ],
        },
        { isDragging: false },
      );
      expect(routed.points && routed.points.length >= 2).toBe(true);
      expect(validateElbowPoints(routed.points!)).toBe(true);

      // 2. Drag short-circuit: identical points returns `{}`
      const noop = updateElbowArrowPoints(
        elbow,
        rawMap,
        {
          points: elbow.points,
          startBinding: elbow.startBinding,
          endBinding: elbow.endBinding,
        },
        { isDragging: true, isBindingEnabled: true },
      );
      expect(Object.keys(noop).length).toBe(0);

      // 3. Drag short-circuit: fixedSegments resize returns `updates` directly
      const fixedSeg: FixedSegment[] = [
        {
          index: 2,
          start: pointFrom<LocalPoint>(80, 0),
          end: pointFrom<LocalPoint>(80, 145),
        },
      ];
      const elbowWithFixed: ExcalidrawElbowArrowElement = {
        ...elbow,
        fixedSegments: fixedSeg,
      };
      const resizeUpdate = {
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(90, 0),
          pointFrom<LocalPoint>(90, 160),
          pointFrom<LocalPoint>(180, 160),
        ],
        fixedSegments: [
          {
            index: 2,
            start: pointFrom<LocalPoint>(90, 0),
            end: pointFrom<LocalPoint>(90, 160),
          },
        ],
      };
      const resizeRes = updateElbowArrowPoints(
        elbowWithFixed,
        rawMap,
        resizeUpdate,
        { isDragging: true, isBindingEnabled: true },
      );
      expect(resizeRes).toBe(resizeUpdate);

      // 4. Drag short-circuit: segment release routes cleanly without crashing
      const released = updateElbowArrowPoints(
        elbowWithFixed,
        rawMap,
        { fixedSegments: [] },
        { isDragging: true, isBindingEnabled: true },
      );
      expect(released.points && validateElbowPoints(released.points)).toBe(
        true,
      );

      // 5. Raw Map in-place mutation safety during active drag (`isDragging: true`):
      //    insert a brand-new bindable box under the dragged endpoint on the SAME Map ref
      const freeElbow = newArrowElement({
        type: "arrow",
        x: 500,
        y: 500,
        width: 100,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(100, 0)],
        elbowed: true,
        roundness: null,
        seed: 29_104,
      }) as Mutable<ExcalidrawElbowArrowElement>;
      rawMap.set(
        freeElbow.id,
        syncInvalidIndices([
          freeElbow,
        ])[0] as NonDeletedSceneElementsMap extends Map<string, infer V>
          ? V
          : never,
      );

      const beforeBoxAdded = updateElbowArrowPoints(
        freeElbow,
        rawMap,
        {
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(150, 40)],
        },
        { isDragging: true, isBindingEnabled: true },
      );
      const boxC = newElement({
        type: "rectangle",
        x: 640,
        y: 510,
        width: 100,
        height: 80,
        seed: 29_105,
      }) as Mutable<ExcalidrawRectangleElement>;
      // Mutate SAME Map ref in place
      rawMap.set(
        boxC.id,
        syncInvalidIndices([boxC])[0] as NonDeletedSceneElementsMap extends Map<
          string,
          infer V
        >
          ? V
          : never,
      );
      const afterBoxAdded = updateElbowArrowPoints(
        freeElbow,
        rawMap,
        {
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(150, 40)],
        },
        { isDragging: true, isBindingEnabled: true },
      );
      expect(
        afterBoxAdded.points && validateElbowPoints(afterBoxAdded.points),
      ).toBe(true);
      // Hovering boxC snaps endpoint onto boxC's outline/gap instead of raw (650, 540)
      expect(afterBoxAdded.points).not.toEqual(beforeBoxAdded.points);

      // 6. validateElbowPoints edge cases
      expect(validateElbowPoints([])).toBe(true);
      expect(validateElbowPoints([pointFrom<LocalPoint>(0, 0)])).toBe(true);
      expect(
        validateElbowPoints([
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(10, 0.5),
          pointFrom<LocalPoint>(10.2, 20),
        ]),
      ).toBe(true);
      expect(
        validateElbowPoints([
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(10, 10),
        ]),
      ).toBe(false);
    });
  });

  // =========================================================================
  // Suite 30: Phase-3 Shot #11 — Binding, Align/Distribute, Local Shape
  //           Intersection & Unrotated LinearElementEditor Edge Cases
  // =========================================================================
  describe("Suite 30: Shot #11 Binding, Align/Distribute & Local Shape Edge Cases", () => {
    it("30a. binding.ts updateBindings/updateBoundElements override cloning, fixBindingsAfterDeletion & normalizeFixedPoint", () => {
      const boxA = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 100,
        height: 60,
        seed: 30_001,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const boxB = newElement({
        type: "rectangle",
        x: 260,
        y: 0,
        width: 100,
        height: 60,
        seed: 30_002,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const labelOnlyBox = newElement({
        type: "rectangle",
        x: 500,
        y: 0,
        width: 100,
        height: 60,
        seed: 30_003,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const labelText = newTextElement({
        x: 510,
        y: 15,
        text: "OnlyText",
        containerId: labelOnlyBox.id,
        seed: 30_004,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      labelOnlyBox.boundElements = [{ id: labelText.id, type: "text" }];

      const arrow = newArrowElement({
        type: "arrow",
        x: 100,
        y: 30,
        width: 160,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(160, 0)],
        seed: 30_005,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arrow.startBinding = {
        elementId: boxA.id,
        mode: "orbit",
        fixedPoint: [1, 0.5001],
      };
      arrow.endBinding = {
        elementId: boxB.id,
        mode: "orbit",
        fixedPoint: [0, 0.5001],
      };
      boxA.boundElements = [{ id: arrow.id, type: "arrow" }];
      boxB.boundElements = [{ id: arrow.id, type: "arrow" }];

      const scene = new Scene(
        syncInvalidIndices([boxA, boxB, labelOnlyBox, labelText, arrow]),
      );
      const appState = createAppState({ width: 1200, height: 800 });

      // 1. Text-only boundElements & unbound element return false without error
      expect(updateBoundElements(labelOnlyBox, scene)).toBe(false);
      updateBindings(labelOnlyBox, scene, appState);

      // 2. Cloned `latestElement` NOT yet committed to scene MUST still clone
      //    elementsMap and move arrow to the cloned coordinates!
      const movedBoxAClone: Mutable<NonDeleted<ExcalidrawRectangleElement>> = {
        ...boxA,
        x: 40,
        y: 50,
      };
      updateBindings(movedBoxAClone, scene, appState);
      expect(arrow.x).toBeGreaterThan(135);
      expect(arrow.y).toBeGreaterThan(70);

      // 3. `changedElements` with `key !== element.id` & `isDeleted: true`
      const deletedBoxB: Mutable<ExcalidrawRectangleElement> = {
        ...boxB,
        isDeleted: true,
      };
      const oddKeyMap = new Map<string, ExcalidrawElement>([
        ["non-matching-key", deletedBoxB],
      ]);
      const prevArrowX = arrow.x;
      boxA.x = 10;
      boxA.y = 10;
      updateBoundElements(boxA, scene, {
        changedElements: oddKeyMap,
        informMutation: false,
      });
      expect(arrow.x).not.toBe(prevArrowX);

      // 4. `updateBoundPoint` short-arrow arrowhead asymmetry (start vs end)
      const closeBoxA = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 80,
        height: 60,
        seed: 30_006,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const closeBoxB = newElement({
        type: "rectangle",
        x: 90,
        y: 0,
        width: 80,
        height: 60,
        seed: 30_007,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const shortArrow = newArrowElement({
        type: "arrow",
        x: 80,
        y: 30,
        width: 10,
        height: 0,
        startArrowhead: null,
        endArrowhead: "arrow",
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(10, 0)],
        seed: 30_008,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      shortArrow.startBinding = {
        elementId: closeBoxA.id,
        mode: "orbit",
        fixedPoint: [1, 0.5001],
      };
      shortArrow.endBinding = {
        elementId: closeBoxB.id,
        mode: "orbit",
        fixedPoint: [0, 0.5001],
      };
      const shortMap = arrayToMap([closeBoxA, closeBoxB, shortArrow]);
      const startPt = updateBoundPoint(
        shortArrow,
        "startBinding",
        shortArrow.startBinding,
        closeBoxA,
        shortMap,
      );
      const endPt = updateBoundPoint(
        shortArrow,
        "endBinding",
        shortArrow.endBinding,
        closeBoxB,
        shortMap,
      );
      expect(startPt).not.toBeNull();
      expect(endPt).not.toBeNull();
      // End has arrowhead and arrow is short => falls back to focusPoint (x = 90)
      expect(shortArrow.x + endPt![0]).toBeCloseTo(90, 2);

      // 5. `fixBindingsAfterDeletion`: last-wins duplicate IDs & duplicate boundElements
      const staleHub = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 80,
        height: 80,
        seed: 30_010,
      }) as Mutable<ExcalidrawRectangleElement>;
      const liveHub = {
        ...staleHub,
        boundElements: [
          { id: "dup-arr-1", type: "arrow" as const },
          { id: "dup-arr-1", type: "arrow" as const },
          { id: "keep-arr", type: "arrow" as const },
        ],
      } as Mutable<ExcalidrawRectangleElement>;
      const delArr = newArrowElement({
        type: "arrow",
        x: 80,
        y: 40,
        width: 50,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(50, 0)],
        seed: 30_011,
      }) as Mutable<ExcalidrawArrowElement>;
      delArr.id = "dup-arr-1";
      delArr.isDeleted = true;
      delArr.startBinding = {
        elementId: liveHub.id,
        mode: "orbit",
        fixedPoint: [1, 0.5001],
      };
      const prevStaleVersion = staleHub.version;
      const prevLiveVersion = liveHub.version;
      fixBindingsAfterDeletion([staleHub, liveHub, delArr], [delArr]);
      // Last-wins: staleHub untouched, liveHub unbound!
      expect(staleHub.version).toBe(prevStaleVersion);
      expect(liveHub.boundElements).toEqual([
        { id: "keep-arr", type: "arrow" },
      ]);
      expect(liveHub.version).toBeGreaterThan(prevLiveVersion);

      // Unbound-only deletion is a fast no-op
      const plain = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 40,
        height: 40,
        seed: 30_012,
      }) as Mutable<ExcalidrawRectangleElement>;
      fixBindingsAfterDeletion([plain], [{ ...plain, isDeleted: true }]);
      expect(plain.boundElements).toBeNull();

      // [P1 #1] Regression: empty-points unbound arrow passed to updateBoundArrow must not throw
      const emptyPointsArrow = newArrowElement({
        type: "arrow",
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        points: [],
        seed: 30_013,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      const emptyArrowScene = new Scene(syncInvalidIndices([emptyPointsArrow]));
      expect(() =>
        updateBoundArrow(
          emptyPointsArrow,
          emptyArrowScene,
          emptyArrowScene.getNonDeletedElementsMap(),
        ),
      ).not.toThrow();

      // [P1 #2] Regression: text element whose containerId is cleared mid-loop
      // in fixBindingsAfterDeletion (flipping isBindableElement false -> true)
      // must still unbind its own boundElements!
      const hostRect = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 120,
        height: 80,
        seed: 30_014,
      }) as Mutable<ExcalidrawRectangleElement>;
      const legacyText = newTextElement({
        x: 10,
        y: 10,
        text: "Legacy",
        containerId: hostRect.id,
        seed: 30_015,
      }) as Mutable<ExcalidrawTextElement>;
      const danglingArrow = newArrowElement({
        type: "arrow",
        x: 120,
        y: 40,
        width: 80,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(80, 0)],
        seed: 30_016,
      }) as Mutable<ExcalidrawArrowElement>;
      danglingArrow.startBinding = {
        elementId: legacyText.id,
        mode: "orbit",
        fixedPoint: [1, 0.5001],
      };
      hostRect.boundElements = [{ id: legacyText.id, type: "text" }];
      legacyText.boundElements = [{ id: danglingArrow.id, type: "arrow" }];
      fixBindingsAfterDeletion(
        [hostRect, legacyText, danglingArrow],
        [hostRect, legacyText],
      );
      expect(legacyText.containerId).toBeNull();
      expect(danglingArrow.startBinding).toBeNull();

      // 6. `normalizeFixedPoint` edge cases
      expect(
        normalizeFixedPoint([NaN, 0.2] as unknown as [number, number]),
      ).toEqual([0.5001, 0.5001]);
      expect(
        normalizeFixedPoint([Infinity, 0.5] as unknown as [number, number]),
      ).toEqual([0.5001, 0.5001]);
      expect(normalizeFixedPoint([-50, 50])).toEqual([-10, 10]);
      expect(normalizeFixedPoint([0.5, 0.49995])).toEqual([0.5001, 0.5001]);
      expect(normalizeFixedPoint([0.25, 0.75])).toEqual([0.25, 0.75]);
    });

    it("30b. alignElements/distributeElements cross-group arrow-label parity, locks, negative step & local shape intersection", () => {
      // 1. Arrow with UNSELECTED wide bound text: alignment must NOT expand
      //    arrow's bbox to include unselected label!
      const rect1 = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 100,
        height: 60,
        seed: 30_101,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const freeArrow = newArrowElement({
        type: "arrow",
        x: 200,
        y: 0,
        width: 80,
        height: 40,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(80, 40)],
        seed: 30_102,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      const wideArrowLabel = newTextElement({
        x: 100,
        y: 10,
        width: 320,
        height: 40,
        text: "A very wide label on the arrow",
        containerId: freeArrow.id,
        seed: 30_103,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      freeArrow.boundElements = [{ id: wideArrowLabel.id, type: "text" }];

      const lockedFrame = newFrameElement({
        x: 0,
        y: 200,
        width: 300,
        height: 200,
        name: "Locked",
        locked: true,
        seed: 30_104,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      const lockedChild = newElement({
        type: "rectangle",
        x: 50,
        y: 250,
        width: 80,
        height: 50,
        frameId: lockedFrame.id,
        seed: 30_105,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;

      const scene = new Scene(
        syncInvalidIndices([
          rect1,
          freeArrow,
          wideArrowLabel,
          lockedFrame,
          lockedChild,
        ]),
      );
      const appState = createAppState({ width: 1200, height: 800 });

      let triggerCount = 0;
      const unsub = scene.onUpdate(() => {
        triggerCount++;
      });

      // Align rect1, freeArrow (whose bound label is pulled into freeArrow's
      // bucket by getSelectedElementsByGroup), and lockedChild to start (x=0)
      alignElements(
        [rect1, freeArrow, lockedChild],
        { axis: "x", position: "start" },
        scene,
        appState,
      );
      // Single scene update (#40), lockedChild did not move, and the
      // [freeArrow, wideArrowLabel] bucket's combined left edge aligns to x=0!
      expect(triggerCount).toBe(1);
      expect(lockedChild.x).toBe(50);
      expect(
        getCommonBounds(
          [freeArrow, wideArrowLabel],
          scene.getNonDeletedElementsMap(),
        )[0],
      ).toBeCloseTo(0, 1);

      // Cross-group linear-text parity: arrow whose bound label is NOT in the
      // scene map (unselected/external) must align by arrow's own x=0 without
      // polluting selection bounds.
      const orphanLabeledArrow = newArrowElement({
        type: "arrow",
        x: 240,
        y: 0,
        width: 80,
        height: 20,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(80, 20)],
        seed: 30_106,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      orphanLabeledArrow.boundElements = [
        { id: "missing-label-id", type: "text" },
      ];
      const orphanAnchor = newElement({
        type: "rectangle",
        x: 20,
        y: 0,
        width: 60,
        height: 40,
        seed: 30_107,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const orphanScene = new Scene(
        syncInvalidIndices([orphanAnchor, orphanLabeledArrow]),
      );
      alignElements(
        [orphanAnchor, orphanLabeledArrow],
        { axis: "x", position: "start" },
        orphanScene,
        appState,
      );
      expect(orphanLabeledArrow.x).toBeCloseTo(20, 1);

      // 2. Overlapping boxes -> negative-step center distribution
      const d1 = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 100,
        height: 40,
        seed: 30_110,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const d2 = newElement({
        type: "rectangle",
        x: 30,
        y: 0,
        width: 100,
        height: 40,
        seed: 30_111,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const d3 = newElement({
        type: "rectangle",
        x: 120,
        y: 0,
        width: 100,
        height: 40,
        seed: 30_112,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const distScene = new Scene(syncInvalidIndices([d1, d2, d3]));
      let distTriggers = 0;
      distScene.onUpdate(() => {
        distTriggers++;
      });
      distributeElements(
        [d1, d2, d3],
        distScene.getNonDeletedElementsMap(),
        { space: "between", axis: "x" },
        appState,
        distScene,
      );
      expect(distTriggers).toBe(1);
      expect(d1.x).toBe(0);
      expect(d3.x).toBe(120);
      // Midpoint of d2 is halfway between centers of d1 (50) and d3 (170) => center 110 => x=60
      expect(d2.x).toBeCloseTo(60, 4);

      unsub();

      // 3. Local deconstructed shape intersection & translation parity
      const rectShape = newElement({
        type: "rectangle",
        x: 120,
        y: 80,
        width: 100,
        height: 60,
        roundness: { type: ROUNDNESS.ADAPTIVE_RADIUS },
        angle: 0.4 as Radians,
        seed: 30_120,
      }) as Mutable<ExcalidrawRectangleElement>;
      const diamondShape = newElement({
        type: "diamond",
        x: 320,
        y: 120,
        width: 120,
        height: 90,
        roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
        angle: 0.25 as Radians,
        seed: 30_121,
      }) as Mutable<ExcalidrawDiamondElement>;
      const stickyShape = newStickyNoteElement({
        type: "stickynote",
        x: 520,
        y: 80,
        width: 140,
        height: 140,
        seed: 30_122,
      }) as Mutable<ExcalidrawElement>;

      const shapeMap = arrayToMap([rectShape, diamondShape, stickyShape]);
      const rectHits1 = intersectElementWithLineSegment(
        rectShape,
        shapeMap,
        lineSegment(
          pointFrom<GlobalPoint>(170, 110),
          pointFrom<GlobalPoint>(300, 110),
        ),
        5,
      );
      expect(rectHits1.length).toBeGreaterThan(0);

      // Move rectShape by (+50, +35) and shift segment by (+50, +35): hit shifts identically!
      rectShape.x += 50;
      rectShape.y += 35;
      rectShape.version += 1;
      const rectHits2 = intersectElementWithLineSegment(
        rectShape,
        shapeMap,
        lineSegment(
          pointFrom<GlobalPoint>(220, 145),
          pointFrom<GlobalPoint>(350, 145),
        ),
        5,
      );
      expect(rectHits2.length).toBe(rectHits1.length);
      expect(rectHits2[0][0]).toBeCloseTo(rectHits1[0][0] + 50, 6);
      expect(rectHits2[0][1]).toBeCloseTo(rectHits1[0][1] + 35, 6);

      // Same translation invariance for diamond
      const diaHits1 = intersectElementWithLineSegment(
        diamondShape,
        shapeMap,
        lineSegment(
          pointFrom<GlobalPoint>(380, 165),
          pointFrom<GlobalPoint>(500, 165),
        ),
        5,
      );
      expect(diaHits1.length).toBeGreaterThan(0);
      diamondShape.x -= 40;
      diamondShape.y += 25;
      diamondShape.version += 1;
      const diaHits2 = intersectElementWithLineSegment(
        diamondShape,
        shapeMap,
        lineSegment(
          pointFrom<GlobalPoint>(340, 190),
          pointFrom<GlobalPoint>(460, 190),
        ),
        5,
      );
      expect(diaHits2.length).toBe(diaHits1.length);
      expect(diaHits2[0][0]).toBeCloseTo(diaHits1[0][0] - 40, 6);
      expect(diaHits2[0][1]).toBeCloseTo(diaHits1[0][1] + 25, 6);

      // Deconstruct functions remain valid after translation & on NaN fallback
      const deconstructedRect = deconstructRectanguloidElement(rectShape, 5);
      expect(deconstructedRect[0].length).toBe(4);
      const deconstructedDiamond = deconstructDiamondElement(diamondShape, 5);
      expect(deconstructedDiamond[0].length).toBe(4);

      const nanRect = { ...rectShape, x: NaN } as ExcalidrawRectangleElement;
      const nanHits = intersectElementWithLineSegment(
        nanRect,
        shapeMap,
        lineSegment(
          pointFrom<GlobalPoint>(0, 0),
          pointFrom<GlobalPoint>(100, 100),
        ),
        5,
      );
      expect(nanHits).toEqual([]);

      // 4. LinearElementEditor unrotated vs rotated & NaN-safe fast paths
      const unrotatedLine = newLinearElement({
        type: "line",
        x: 50,
        y: 80,
        width: 100,
        height: 40,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(100, 40)],
        angle: 0 as Radians,
        seed: 30_130,
      });
      const lineMap = arrayToMap([unrotatedLine]);
      expect(
        LinearElementEditor.createPointAt(
          unrotatedLine,
          lineMap,
          120,
          130,
          null,
        ),
      ).toEqual([70, 50]);
      expect(
        LinearElementEditor.createPointAt(
          unrotatedLine,
          lineMap,
          123,
          137,
          20 as NullableGridSize,
        ),
      ).toEqual([70, 60]);
      expect(
        LinearElementEditor.getPointAtIndexGlobalCoordinates(
          unrotatedLine,
          -1,
          lineMap,
        ),
      ).toEqual([150, 120]);
      expect(
        LinearElementEditor.pointFromAbsoluteCoords(
          unrotatedLine,
          pointFrom<GlobalPoint>(150, 120),
          lineMap,
        ),
      ).toEqual([100, 40]);

      const nanLine = newLinearElement({
        type: "line",
        x: 50,
        y: 80,
        width: 100,
        height: 40,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(NaN, 40)],
        angle: 0 as Radians,
        seed: 30_131,
      });
      const nanPointsPt = LinearElementEditor.createPointAt(
        nanLine,
        arrayToMap([nanLine]),
        120,
        130,
        null,
      );
      expect(nanPointsPt).toEqual([70, 50]);

      const nanXLine = { ...unrotatedLine, x: NaN };
      const nanXPt = LinearElementEditor.createPointAt(
        nanXLine,
        arrayToMap([nanXLine]),
        120,
        130,
        null,
      );
      expect(Number.isNaN(nanXPt[0])).toBe(true);
    });
  });

  // =========================================================================
  // Suite 31: Phase-3 Shot #12 — staticSvgScene.ts, reconcile.ts &
  //           orderByFractionalIndex Edge Cases
  // =========================================================================
  describe("Suite 31: Shot #12 staticSvgScene, reconcile & orderByFractionalIndex Edge Cases", () => {
    it("31a. staticSvgScene.ts linked-image <a> defs parity, pre-existing symbol dedup, iframe top-layer & dark multi-line text", () => {
      const fileId1 = "s12-edge-file-1" as FileId;
      const fileId2 = "s12-edge-file-2" as FileId;
      const files: BinaryFiles = {
        [fileId1]: {
          id: fileId1,
          mimeType: IMAGE_MIME_TYPES.png,
          dataURL:
            "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==" as DataURL,
          created: 1,
        },
        [fileId2]: {
          id: fileId2,
          mimeType: IMAGE_MIME_TYPES.png,
          dataURL:
            "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==" as DataURL,
          created: 2,
        },
      };

      // First image with fileId1 is LINKED -> symbol must prepend inside <a> (not <defs>)!
      const linkedImg = newImageElement({
        type: "image",
        x: 0,
        y: 0,
        width: 80,
        height: 60,
        fileId: fileId1,
        status: "saved",
        link: "https://excalidraw.com",
        seed: 31_001,
      }) as Mutable<NonDeleted<ExcalidrawImageElement>>;
      // Second image with same fileId1 must REUSE the existing symbol (only 1 <symbol id="image-s12-edge-file-1">)
      const secondImgSameFile = newImageElement({
        type: "image",
        x: 100,
        y: 0,
        width: 80,
        height: 60,
        fileId: fileId1,
        status: "saved",
        seed: 31_002,
      }) as Mutable<NonDeleted<ExcalidrawImageElement>>;
      // Third image with fileId2 already has a pre-populated <symbol> in svgRoot before renderSceneToSvg!
      const preExistingSymbolImg = newImageElement({
        type: "image",
        x: 200,
        y: 0,
        width: 80,
        height: 60,
        fileId: fileId2,
        status: "saved",
        seed: 31_003,
      }) as Mutable<NonDeleted<ExcalidrawImageElement>>;

      // Embeddable appearing BEFORE a rectangle in elements array must still render AFTER the rectangle in SVG DOM
      const embeddable = newEmbeddableElement({
        type: "embeddable",
        x: 0,
        y: 120,
        width: 200,
        height: 120,
        link: "https://excalidraw.com",
        seed: 31_004,
      }) as Mutable<NonDeletedExcalidrawElement>;
      const multiLineText = newTextElement({
        x: 20,
        y: 300,
        text: "Alpha\nBeta\nGamma",
        strokeColor: "#1e1e1e",
        seed: 31_005,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      const rotatedArrow = newArrowElement({
        type: "arrow",
        x: 300,
        y: 200,
        width: 100,
        height: 40,
        angle: 0.4 as Radians,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(100, 40)],
        seed: 31_006,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      const arrowLabel = newTextElement({
        x: 330,
        y: 210,
        text: "RotLbl",
        containerId: rotatedArrow.id,
        seed: 31_007,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      rotatedArrow.boundElements = [{ id: arrowLabel.id, type: "text" }];

      const els = syncInvalidIndices([
        embeddable,
        linkedImg,
        secondImgSameFile,
        preExistingSymbolImg,
        multiLineText,
        rotatedArrow,
        arrowLabel,
      ]) as unknown as NonDeletedExcalidrawElement[];
      const map = toBrandedType<RenderableElementsMap>(arrayToMap(els));

      const svgRoot = document.createElementNS(SVG_NS, "svg");
      const defs = document.createElementNS(SVG_NS, "defs");
      const preSym = document.createElementNS(SVG_NS, "symbol");
      preSym.id = `image-${fileId2}`;
      defs.appendChild(preSym);
      svgRoot.appendChild(defs);

      const config: SVGRenderConfig = {
        offsetX: 0,
        offsetY: 0,
        isExporting: true,
        exportWithDarkMode: true,
        theme: THEME.DARK,
        canvasBackgroundColor: "#ffffff",
        embedsValidationStatus: new Map(),
        frameRendering: {
          enabled: true,
          clip: true,
          outline: true,
          name: false,
        },
        renderEmbeddables: false,
        reuseImages: true,
      };

      renderSceneToSvg(els, map, rough.svg(svgRoot), svgRoot, files, config);

      // 1. Linked image symbol prepended inside <a>, NOT <defs>, and reused by secondImgSameFile
      const anchors = svgRoot.querySelectorAll("a");
      expect(anchors.length).toBeGreaterThanOrEqual(1);
      expect(anchors[0].querySelector(`#image-${fileId1}`)).not.toBeNull();
      expect(svgRoot.querySelectorAll(`#image-${fileId1}`).length).toBe(1);

      // 2. Pre-existing symbol in <defs> was NOT duplicated
      expect(svgRoot.querySelectorAll(`#image-${fileId2}`).length).toBe(1);

      // 3. Dark-mode multi-line text rendered 3 <text> children with inverted fill
      const textGroup = svgRoot.querySelector(
        `g[data-id="${multiLineText.id}"]`,
      );
      expect(textGroup).not.toBeNull();
      const tNodes = textGroup!.querySelectorAll("text");
      expect(tNodes.length).toBe(3);
      expect(tNodes[0].getAttribute("fill")).toBe(
        applyDarkModeFilter("#1e1e1e", true),
      );
      expect(tNodes[2].textContent).toBe("Gamma");

      // 4. Rotated arrow label mask (#25) preserved
      expect(svgRoot.querySelector(`#mask-${rotatedArrow.id}`)).not.toBeNull();

      // 5. Embeddable rendered AFTER non-iframe elements even though it was index 0 in `els`
      //    (wrapped in <a> because embeddable has `link`)
      const children = Array.from(svgRoot.children);
      const lastChild = children[children.length - 1];
      expect(lastChild.tagName.toLowerCase()).toBe("a");
      expect(
        lastChild.querySelector(`[data-id="${embeddable.id}"]`),
      ).not.toBeNull();
    });

    it("31b. reconcileElements idle 1-Map vs active-gesture duplicate remotes, Pass-3/Pass-4 fast paths & orderByFractionalIndex", () => {
      const box = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 100,
        height: 60,
        seed: 31_101,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const boxText = newTextElement({
        x: 10,
        y: 15,
        text: "Hello",
        containerId: box.id,
        seed: 31_102,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      const arrow = newArrowElement({
        type: "arrow",
        x: 100,
        y: 30,
        width: 80,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(80, 0)],
        seed: 31_103,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arrow.startBinding = {
        elementId: box.id,
        mode: "orbit",
        fixedPoint: [1, 0.5001],
      };
      // Leave box.boundElements intentionally null so Pass 3 must repair BOTH text & arrow backlinks!
      box.boundElements = null;

      const draggedFrame = newFrameElement({
        x: 300,
        y: 0,
        width: 200,
        height: 200,
        name: "Dragged",
        seed: 31_104,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      const targetShape = newElement({
        type: "rectangle",
        x: 400,
        y: 400,
        width: 60,
        height: 40,
        seed: 31_105,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;

      // Place boxText at index 0 (out-of-order before box!) to exercise Pass 4 relocation
      const local = syncInvalidIndices([
        boxText,
        box,
        arrow,
        draggedFrame,
        targetShape,
      ]);
      const idleApp = createAppState();

      // 1. Idle 1-Map path: duplicate remote entries `[v1, v5]` and `[v5, v1]` converge identically
      const rLow = {
        ...targetShape,
        x: 410,
        version: targetShape.version + 1,
        versionNonce: 100,
      };
      const rHigh = {
        ...targetShape,
        x: 499,
        version: targetShape.version + 5,
        versionNonce: 200,
      };
      const outAsc = reconcileElements(
        local,
        [rLow, rHigh] as unknown as RemoteExcalidrawElement[],
        idleApp,
      );
      const outDesc = reconcileElements(
        local,
        [rHigh, rLow] as unknown as RemoteExcalidrawElement[],
        idleApp,
      );
      expect(outAsc.find((e) => e.id === targetShape.id)?.x).toBe(499);
      expect(outDesc.find((e) => e.id === targetShape.id)?.x).toBe(499);

      // 2. Pass 3 repaired BOTH text & arrow onto box.boundElements (sorted), and Pass 4 relocated boxText right after box!
      const repairedBoxIdx = outAsc.findIndex((e) => e.id === box.id);
      expect(outAsc[repairedBoxIdx].boundElements).toEqual([
        { id: arrow.id, type: "arrow" },
        { id: boxText.id, type: "text" },
      ]);
      expect(outAsc[repairedBoxIdx + 1]?.id).toBe(boxText.id);

      // 3. Subsequent clean reconcile preserves object identity (`===`) via Pass-3 & Pass-4 zero-alloc fast paths
      const cleanAgain = reconcileElements(
        outAsc,
        outAsc.map((el) => ({
          ...el,
          boundElements: el.boundElements
            ? el.boundElements.map((b) => ({ ...b }))
            : null,
          groupIds: el.groupIds.slice(),
        })) as unknown as RemoteExcalidrawElement[],
        idleApp,
      );
      for (let i = 0; i < outAsc.length; i++) {
        expect(cleanAgain[i]).toBe(outAsc[i]);
      }

      // 4. Active-gesture duplicate remote trap: local `targetShape` has `frameId: null`
      //    (NOT locally edited), remote sends `[R1(v2, frameId=draggedFrame.id), R2(v5, frameId=null)]`.
      //    Active drag of `draggedFrame` must NOT freeze R1 and reject R2!
      const draggingApp = createAppState({
        selectedElementIds: { [draggedFrame.id]: true },
        selectedElementsAreBeingDragged: true,
      });
      const r1Framed = {
        ...targetShape,
        frameId: draggedFrame.id,
        x: 510,
        version: targetShape.version + 2,
        versionNonce: 10,
      };
      const r2Higher = {
        ...targetShape,
        frameId: null,
        x: 620,
        version: targetShape.version + 5,
        versionNonce: 20,
      };
      const outGesture = reconcileElements(
        local,
        [r1Framed, r2Higher] as unknown as RemoteExcalidrawElement[],
        draggingApp,
      );
      expect(outGesture.find((e) => e.id === targetShape.id)?.x).toBe(620);

      // 5. `orderByFractionalIndex` already-sorted fast path vs equal-index ID tie-breaking vs invalid key
      const sorted = syncInvalidIndices([
        newElement({
          type: "rectangle",
          x: 0,
          y: 0,
          width: 10,
          height: 10,
          seed: 31_201,
        }),
        newElement({
          type: "rectangle",
          x: 10,
          y: 0,
          width: 10,
          height: 10,
          seed: 31_202,
        }),
        newElement({
          type: "rectangle",
          x: 20,
          y: 0,
          width: 10,
          height: 10,
          seed: 31_203,
        }),
      ]);
      const sameArr = orderByFractionalIndex(sorted);
      expect(sameArr).toBe(sorted);
      expect(sameArr.map((e) => e.id)).toEqual(sorted.map((e) => e.id));

      // Equal valid index must still tie-break by `id` ascending
      const tieA = { ...sorted[0], id: "b-id", index: sorted[0].index };
      const tieB = { ...sorted[1], id: "a-id", index: sorted[0].index };
      const orderedTie = orderByFractionalIndex([tieA, tieB]);
      expect(orderedTie.map((e) => e.id)).toEqual(["a-id", "b-id"]);
    });
  });

  // =========================================================================
  // Suite 32: Phase-3 Shot #13 — Text Measurements (CJK Sparse Cliff + Patch),
  //           ASCII/CJK/Emoji Wrapping Oracle, Geometry Distance & Sort Order
  // =========================================================================
  describe("Suite 32: Shot #13 Text Wrapping/Metrics, Distance & Sort Order Edge Cases", () => {
    it("32a. textMeasurements.ts CJK O(1) min/max, getContext monkey-patch, measureText CRLF/tab & ASCII parseTokens oracle", () => {
      const font = getFontString({
        fontSize: 20,
        fontFamily: DEFAULT_FONT_FAMILY,
      });
      const lineHeight = 1.25 as ExcalidrawTextElement["lineHeight"];

      // 1. charWidth O(1) min/max parity: empty -> 0, "" -> Infinity/-Infinity, CJK high codepoints, NaN propagation, env isolation
      const baseEnv = getRenderEnvironment();
      const customEnv1: RenderEnvironment = {
        ...baseEnv,
        textMetrics: {
          getLineWidth: (text: string) => {
            if (text === "NaN") {
              return NaN;
            }
            if (text === "中") {
              return 24;
            }
            if (text === "i") {
              return 6;
            }
            return text.length * 10;
          },
        },
      };
      const customEnv2: RenderEnvironment = {
        ...baseEnv,
        textMetrics: {
          getLineWidth: (text: string) => text.length * 17,
        },
      };

      charWidth.clearCache(font);
      expect(getMinCharWidth(font, customEnv1)).toBe(0);
      expect(getMaxCharWidth(font, customEnv1)).toBe(0);

      // Empty string charCodeAt(0) is NaN -> cache entry exists with no integer index -> Infinity / -Infinity
      charWidth.calculate("", font, customEnv1);
      expect(getMinCharWidth(font, customEnv1)).toBe(Infinity);
      expect(getMaxCharWidth(font, customEnv1)).toBe(-Infinity);

      // Populate ASCII + high CJK codepoint
      expect(charWidth.calculate("i", font, customEnv1)).toBe(6);
      expect(charWidth.calculate("中", font, customEnv1)).toBe(24);
      expect(getMinCharWidth(font, customEnv1)).toBe(6);
      expect(getMaxCharWidth(font, customEnv1)).toBe(24);
      expect(getApproxMinLineWidth(font, lineHeight, customEnv1)).toBe(
        24 + BOUND_TEXT_PADDING * 2,
      );
      // getCache() remains compatible sparse array indexed by charCodeAt(0)
      expect(charWidth.getCache(font, customEnv1)?.["中".charCodeAt(0)]).toBe(
        24,
      );

      // Switching render environment drops prior cache
      expect(getMinCharWidth(font, customEnv2)).toBe(0);
      expect(getMaxCharWidth(font, customEnv2)).toBe(0);
      charWidth.calculate("龙", font, customEnv2);
      expect(getMinCharWidth(font, customEnv2)).toBe(17);
      expect(getMaxCharWidth(font, customEnv2)).toBe(17);

      // NaN char width propagates identically to Math.min/Math.max
      const nanEnv: RenderEnvironment = {
        ...baseEnv,
        textMetrics: {
          getLineWidth: (text: string) => (text === "!" ? NaN : 12),
        },
      };
      charWidth.calculate("A", font, nanEnv);
      charWidth.calculate("!", font, nanEnv);
      expect(Number.isNaN(getMinCharWidth(font, nanEnv))).toBe(true);
      expect(Number.isNaN(getMaxCharWidth(font, nanEnv))).toBe(true);

      // 2. CanvasTextMetricsProvider auto-invalidates when HTMLCanvasElement.prototype.getContext is monkey-patched (App.test.tsx:29 pattern)
      const defaultEnv: RenderEnvironment = {
        ...baseEnv,
        document,
      };
      const origWidth = getLineWidth("Hello", font, defaultEnv);
      expect(origWidth).toBeGreaterThan(0);

      const originalProtoGetContext = HTMLCanvasElement.prototype.getContext;
      try {
        HTMLCanvasElement.prototype.getContext = (() => ({
          font: "",
          measureText: () => ({ width: 0 }),
        })) as unknown as typeof HTMLCanvasElement.prototype.getContext;

        expect(getLineWidth("Hello", font, defaultEnv)).toBe(0);
      } finally {
        HTMLCanvasElement.prototype.getContext = originalProtoGetContext;
      }
      expect(getLineWidth("Hello", font, defaultEnv)).toBe(origWidth);

      // 3. measureText / getTextWidth / getTextHeight / detectLineHeight / normalizeText CRLF & tab edge cases
      const measureInputs = [
        "",
        "Hello",
        "\n",
        "\n\n",
        "a\n\nb",
        "a\r\n\r\nb",
        "a\rb\rc",
        "col1\tcol2\n\tindented",
        "leading\n\ntrailing\n",
      ];
      for (const sample of measureInputs) {
        const refNormalized = sample
          .split("\n")
          .map((x) => x || " ")
          .join("\n")
          .replace(/\r?\n|\r/g, "\n")
          .replace(/\t/g, "        ");
        const refLines = refNormalized.split("\n");
        let refWidth = 0;
        for (const l of refLines) {
          refWidth = Math.max(refWidth, getLineWidth(l, font, customEnv1));
        }
        const refHeight = 20 * lineHeight * refLines.length;
        expect(measureText(sample, font, lineHeight, customEnv1)).toEqual({
          width: refWidth,
          height: refHeight,
        });
        expect(normalizeText(sample)).toBe(
          sample.replace(/\r?\n|\r/g, "\n").replace(/\t/g, "        "),
        );
        expect(getTextHeight(sample, 20, lineHeight)).toBe(
          20 * lineHeight * normalizeText(sample).split("\n").length,
        );
        const refPlainWidth = normalizeText(sample)
          .split("\n")
          .reduce(
            (acc, l) => Math.max(acc, getLineWidth(l, font, customEnv1)),
            0,
          );
        expect(getTextWidth(sample, font, customEnv1)).toBe(refPlainWidth);
      }

      const detectEl = newTextElement({
        x: 0,
        y: 0,
        text: "l1\nl2\nl3",
        height: 75,
        fontSize: 20,
      });
      expect(detectLineHeight(detectEl)).toBeCloseTo(1.25, 6);

      // 4. Exhaustive ASCII parseTokens oracle parity against the exact full
      //    ASCII projection of getLineBreakRegexAdvanced() (including
      //    Break.AfterMany(COMMON.CLOSING).FollowedBy(COMMON.OPENING))
      const refAsciiSplitRegex =
        /(?=[\s])|(?<=[\s-])|(?<=[>)\]}.,:;!?/])(?![>)\]}.,:;!?/])(?=[<([{])/u;
      const refAsciiTokens = (s: string) =>
        s.normalize("NFC").split(refAsciiSplitRegex).filter(Boolean);

      // Every single ASCII char 0x00..0x7F
      for (let c = 0; c <= 127; c++) {
        const ch = String.fromCharCode(c);
        expect(parseTokens(ch)).toEqual(refAsciiTokens(ch));
      }
      // Tricky boundary combinations (including CLOSING followed by OPENING)
      const trickyAscii = [
        "",
        " ",
        "  ",
        "-",
        "--",
        " - ",
        "-a-",
        "a- b",
        "a -b",
        "(a)(b)",
        "foo.(bar)",
        "foo...(bar)",
        ")-(",
        "()()",
        "Hello-world foo  bar\tbaz\r\nqux",
        "(#0*9)[foo/bar]:;!?...<tag>-end-",
      ];
      for (const s of trickyAscii) {
        expect(parseTokens(s)).toEqual(refAsciiTokens(s));
      }
      expect(parseTokens("(a)(b)")).toEqual(["(a)", "(b)"]);
      expect(parseTokens("foo.(bar)")).toEqual(["foo.", "(bar)"]);
      expect(parseTokens("(#0*9)[foo/bar]:;!?...<tag>-end-")).toEqual([
        "(#0*9)",
        "[foo/bar]:;!?...",
        "<tag>-",
        "end-",
      ]);
      // Seeded fuzz of 120 random ASCII strings
      let seed = 32_1337;
      const nextRand = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed;
      };
      const alphabet = "abcXYZ09#*- \t\r\f\v()[]{}/.,:;!?<>";
      for (let iter = 0; iter < 120; iter++) {
        const len = 1 + (nextRand() % 40);
        let str = "";
        for (let i = 0; i < len; i++) {
          str += alphabet[nextRand() % alphabet.length];
        }
        expect(parseTokens(str)).toEqual(refAsciiTokens(str));
      }

      // 5. Non-ASCII NFC, CJK, emoji, trailing whitespace & non-finite maxWidth wrapText parity
      expect(parseTokens("Hello 「世界。」")).toEqual([
        "Hello",
        " ",
        "「世",
        "界。」",
      ]);
      expect(parseTokens("Price￥100")).toEqual(["Price", "￥100"]);
      expect(parseTokens("👨‍👩‍👧‍👦🇨🇿1️⃣")).toEqual(["👨‍👩‍👧‍👦", "🇨🇿", "1️⃣"]);
      expect(parseTokens("e\u0301-x")).toEqual(["é-", "x"]);

      const wrapSamples = [
        "Short",
        "Hello world   ",
        "Line one with trailing spaces   \nLine two superlongwordwithoutbreaks123456",
        "中文混合English-hyphenated 🚀👨‍👩‍👧‍👦 测试文本",
      ];
      for (const s of wrapSamples) {
        for (const maxW of [NaN, Infinity, -10, 0, 50, 120, 500]) {
          const lines = getWrappedTextLines(s, font, maxW);
          expect(wrapText(s, font, maxW)).toBe(
            lines.map((l) => l.text).join("\n"),
          );
        }
      }

      // 6. textElement.ts getBoundTextElementId + redrawTextBoundingBox + handleBindTextResize
      const rect = newElement({
        type: "rectangle",
        x: 10,
        y: 20,
        width: 120,
        height: 60,
        boundElements: [
          { id: "arr-first", type: "arrow" },
          { id: "txt-second", type: "text" },
        ],
        seed: 32_001,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const boundTxt = newTextElement({
        x: 15,
        y: 25,
        text: "Hello wrapped bound text content",
        originalText: "Hello wrapped bound text content",
        containerId: rect.id,
        fontSize: 20,
        fontFamily: DEFAULT_FONT_FAMILY,
        seed: 32_002,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      boundTxt.id = "txt-second";
      expect(getBoundTextElementId(rect)).toBe("txt-second");
      expect(getBoundTextElementId(null)).toBeNull();

      const txtScene = new Scene(syncInvalidIndices([rect, boundTxt]));
      redrawTextBoundingBox(boundTxt, rect, txtScene);
      expect(boundTxt.text.includes("\n")).toBe(true);
      expect(rect.height).toBeGreaterThanOrEqual(boundTxt.height);

      handleBindTextResize(rect, txtScene, "se");
      expect(boundTxt.width).toBeGreaterThan(0);
    });

    it("32b. distance.ts oracle parity, NaN/bound-text/30k-freedraw safety & sortElements.ts adversarial order parity", () => {
      // 1. distance.ts oracle parity on rotated & rounded rects/diamonds/ellipses/arrows/bound-text
      const shapes: Mutable<ExcalidrawElement>[] = [
        newElement({
          type: "rectangle",
          x: 100,
          y: 200,
          width: 140,
          height: 80,
          angle: 0.45 as Radians,
          roundness: { type: ROUNDNESS.ADAPTIVE_RADIUS },
          seed: 32_101,
        }),
        newElement({
          type: "rectangle",
          x: -50,
          y: 30,
          width: 90,
          height: 50,
          angle: 0 as Radians,
          roundness: null,
          seed: 32_102,
        }),
        newElement({
          type: "diamond",
          x: 400,
          y: -80,
          width: 120,
          height: 90,
          angle: 0.7 as Radians,
          roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
          seed: 32_103,
        }),
        newElement({
          type: "diamond",
          x: 600,
          y: 100,
          width: 100,
          height: 70,
          angle: 0 as Radians,
          roundness: null,
          seed: 32_104,
        }),
      ];
      const map = arrayToMap(shapes) as ElementsMap;

      for (const el of shapes) {
        const center = elementCenterPoint(el, map);
        const [sides, curves] =
          el.type === "diamond"
            ? deconstructDiamondElement(el)
            : deconstructRectanguloidElement(el as ExcalidrawRectangleElement);
        for (let px = -30; px <= 180; px += 35) {
          for (let py = -25; py <= 120; py += 35) {
            const p = pointFrom<GlobalPoint>(el.x + px, el.y + py);
            const rotP = pointRotateRads(p, center, -el.angle as Radians);
            const refDist = Math.min(
              ...sides.map((s) => distanceToLineSegment(rotP, s)),
              ...curves.map((c) => curvePointDistance(c, rotP)),
            );
            const actualDist = distanceToElement(el, map, p);
            expect(actualDist).toBeCloseTo(refDist, 7);
          }
        }
      }

      // NaN probe & NaN element coordinates must NEVER be pruned into a finite distance
      expect(
        Number.isNaN(
          distanceToElement(shapes[0], map, pointFrom<GlobalPoint>(NaN, 220)),
        ),
      ).toBe(true);
      const nanRect = {
        ...shapes[0],
        x: NaN,
      } as ExcalidrawRectangleElement;
      expect(
        Number.isNaN(
          distanceToElement(nanRect, map, pointFrom<GlobalPoint>(10, 10)),
        ),
      ).toBe(true);

      // [P1 #2] Regression: 1D segment pruning must NOT hide NaN on a far-away
      // second segment (finite far-away x, NaN y) for linear or freedraw elements!
      const partialNanLine = newLinearElement({
        type: "line",
        x: 0,
        y: 0,
        width: 110,
        height: 10,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(10, 0),
          pointFrom<LocalPoint>(100, NaN),
          pointFrom<LocalPoint>(110, NaN),
        ],
        roundness: null,
        seed: 32_108,
      });
      expect(
        Number.isNaN(
          distanceToElement(
            partialNanLine,
            arrayToMap([partialNanLine]) as ElementsMap,
            pointFrom<GlobalPoint>(5, 1),
          ),
        ),
      ).toBe(true);
      const partialNanFreeDraw = newFreeDrawElement({
        type: "freedraw",
        x: 0,
        y: 0,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(10, 0),
          pointFrom<LocalPoint>(100, NaN),
          pointFrom<LocalPoint>(110, NaN),
        ],
        simulatePressure: true,
        seed: 32_109,
      });
      expect(
        Number.isNaN(
          distanceToElement(
            partialNanFreeDraw,
            arrayToMap([partialNanFreeDraw]) as ElementsMap,
            pointFrom<GlobalPoint>(5, 10),
          ),
        ),
      ).toBe(true);

      // Bound text on arrow must still use arrow-derived elementCenterPoint when rotated
      const hostArrow = newArrowElement({
        type: "arrow",
        x: 0,
        y: 0,
        width: 200,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(200, 0)],
        seed: 32_110,
      }) as Mutable<ExcalidrawArrowElement>;
      const arrowLabel = newTextElement({
        x: 500, // intentionally stale x/y
        y: 500,
        width: 40,
        height: 20,
        text: "Mid",
        containerId: hostArrow.id,
        angle: 0.3 as Radians,
        seed: 32_111,
      }) as Mutable<ExcalidrawTextElement>;
      hostArrow.boundElements = [{ id: arrowLabel.id, type: "text" }];
      const arrowMap = arrayToMap([hostArrow, arrowLabel]) as ElementsMap;
      const expectedArrowLabelDist = (() => {
        const c = elementCenterPoint(arrowLabel, arrowMap);
        const rp = pointRotateRads(
          pointFrom<GlobalPoint>(100, 0),
          c,
          -arrowLabel.angle as Radians,
        );
        const [s, cv] = deconstructRectanguloidElement(arrowLabel);
        return Math.min(
          ...s.map((seg) => distanceToLineSegment(rp, seg)),
          ...cv.map((crv) => curvePointDistance(crv, rp)),
        );
      })();
      expect(
        distanceToElement(arrowLabel, arrowMap, pointFrom<GlobalPoint>(100, 0)),
      ).toBeCloseTo(expectedArrowLabelDist, 7);

      // Huge freedraw stroke (2,500 points -> ~5,000+ outline segments): zero stack overflow, exact inside=0 / outside>0
      const bigPts: LocalPoint[] = [];
      for (let i = 0; i < 2_500; i++) {
        bigPts.push(pointFrom<LocalPoint>(i * 0.5, Math.sin(i * 0.1) * 12));
      }
      const bigFreeDraw = newFreeDrawElement({
        type: "freedraw",
        x: 0,
        y: 0,
        points: bigPts,
        simulatePressure: true,
        seed: 32_120,
      });
      const fdMap = arrayToMap([bigFreeDraw]) as ElementsMap;
      expect(
        distanceToElement(bigFreeDraw, fdMap, pointFrom<GlobalPoint>(0, 0)),
      ).toBe(0);
      expect(
        distanceToElement(bigFreeDraw, fdMap, pointFrom<GlobalPoint>(500, 200)),
      ).toBeGreaterThan(150);

      // 2. sortElements.ts adversarial & reference oracle parity
      const refNormalizeBound = <T extends ExcalidrawElement>(
        els: readonly T[],
      ): readonly T[] => {
        const m = arrayToMap(els);
        const set = new Set<T>();
        for (const el of els) {
          if (set.has(el)) {
            continue;
          }
          if (el.boundElements?.length) {
            set.add(el);
            for (const b of el.boundElements) {
              const ch = m.get(b.id);
              if (ch && b.type === "text") {
                set.add(ch);
              }
            }
            continue;
          }
          if (
            el.type === "text" &&
            el.containerId &&
            m.get(el.containerId)?.boundElements?.some((b) => b.id === el.id)
          ) {
            continue;
          }
          set.add(el);
        }
        return set.size !== els.length ? els : [...set];
      };

      const c1 = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 80,
        height: 40,
        groupIds: ["g-inner" as GroupId, "g-outer" as GroupId],
        seed: 32_201,
      }) as Mutable<ExcalidrawRectangleElement>;
      c1.id = "c1";
      const t1 = newTextElement({
        x: 10,
        y: 10,
        text: "T1",
        containerId: "c1",
        groupIds: ["g-inner" as GroupId, "g-outer" as GroupId],
        seed: 32_202,
      }) as Mutable<ExcalidrawTextElement>;
      t1.id = "t1";
      c1.boundElements = [
        { id: "t1", type: "text" },
        { id: "missing-t", type: "text" },
      ];

      const loose = newElement({
        type: "rectangle",
        x: 100,
        y: 0,
        width: 50,
        height: 50,
        seed: 32_203,
      }) as Mutable<ExcalidrawRectangleElement>;
      loose.id = "loose";

      const gPeer = newElement({
        type: "rectangle",
        x: 200,
        y: 0,
        width: 50,
        height: 50,
        groupIds: ["g-outer" as GroupId],
        seed: 32_204,
      }) as Mutable<ExcalidrawRectangleElement>;
      gPeer.id = "g-peer";

      // Self-bound container & orphan bound text & duplicate text ID after pair
      const selfBound = newElement({
        type: "rectangle",
        x: 300,
        y: 0,
        width: 50,
        height: 50,
        seed: 32_205,
      }) as Mutable<ExcalidrawRectangleElement>;
      selfBound.id = "self-c";
      selfBound.boundElements = [{ id: "self-c", type: "text" }];

      const orphanTxt = newTextElement({
        x: 310,
        y: 10,
        text: "Orphan",
        containerId: "non-existent",
        seed: 32_206,
      }) as Mutable<ExcalidrawTextElement>;
      orphanTxt.id = "orphan-t";

      const dupAfterT1 = {
        ...loose,
        id: "t1",
      } as Mutable<ExcalidrawRectangleElement>;

      const chainedTxt = newTextElement({
        x: 400,
        y: 10,
        text: "Chained",
        containerId: "chain-c",
        seed: 32_207,
      }) as Mutable<ExcalidrawTextElement>;
      chainedTxt.id = "chain-t";
      chainedTxt.boundElements = [{ id: "orphan-t", type: "text" }];
      const chainC = newElement({
        type: "rectangle",
        x: 390,
        y: 0,
        width: 60,
        height: 40,
        seed: 32_208,
      }) as Mutable<ExcalidrawRectangleElement>;
      chainC.id = "chain-c";
      chainC.boundElements = [{ id: "chain-t", type: "text" }];

      const cases: ExcalidrawElement[][] = [
        [c1, t1],
        [t1, loose, c1, gPeer],
        [c1, t1, dupAfterT1],
        [dupAfterT1, c1, t1],
        [selfBound, orphanTxt, loose],
        [chainC, chainedTxt, orphanTxt],
        [loose, loose],
      ];
      for (const sample of cases) {
        expect(normalizeBoundElementsOrder(sample).map((e) => e.id)).toEqual(
          refNormalizeBound(sample).map((e) => e.id),
        );
      }

      // Fragmented nested groups + interleaved bound text
      const norm = normalizeElementOrder([t1, loose, gPeer, c1]);
      expect(norm.map((e) => e.id)).toEqual(["c1", "t1", "g-peer", "loose"]);
    });
  });

  // =========================================================================
  // Suite 33: Phase-3 Shot #14 — Zero-Alloc Bezier Kernel, Bulk Frame
  //           Delete/Group/Ungroup, Selection & Flowchart Edge Cases
  // =========================================================================
  describe("Suite 33: Shot #14 Bezier Kernel, Delete/Group/Ungroup, Selection & Flowchart Edge Cases", () => {
    it("33a. curve.ts extreme scales (1e120 / 1e-120 hypot fallback), NaN, 3-root S-curve, hull reject & arc length", () => {
      // 1. Extreme large & extreme tiny scales must NOT overflow/underflow via squared distance
      const bigCurve = curve<GlobalPoint>(
        pointFrom<GlobalPoint>(0, 0),
        pointFrom<GlobalPoint>(1e120, 0),
        pointFrom<GlobalPoint>(2e120, 0),
        pointFrom<GlobalPoint>(3e120, 0),
      );
      const bigDist = curvePointDistance(
        bigCurve,
        pointFrom<GlobalPoint>(1.5e120, 4e119),
      );
      expect(Number.isFinite(bigDist)).toBe(true);
      expect(bigDist / 4e119).toBeCloseTo(1, 3);

      const tinyCurve = curve<GlobalPoint>(
        pointFrom<GlobalPoint>(0, 0),
        pointFrom<GlobalPoint>(1e-120, 0),
        pointFrom<GlobalPoint>(2e-120, 0),
        pointFrom<GlobalPoint>(3e-120, 0),
      );
      const tinyDist = curvePointDistance(
        tinyCurve,
        pointFrom<GlobalPoint>(1.5e-120, 4e-121),
      );
      expect(tinyDist).toBeGreaterThan(0);
      expect(tinyDist / 4e-121).toBeCloseTo(1, 3);

      // NaN coordinates propagate NaN in curvePointDistance and yield [] in curveIntersectLineSegment
      const nanCurve = curve<GlobalPoint>(
        pointFrom<GlobalPoint>(0, 0),
        pointFrom<GlobalPoint>(10, NaN),
        pointFrom<GlobalPoint>(20, 0),
        pointFrom<GlobalPoint>(30, 0),
      );
      expect(
        Number.isNaN(
          curvePointDistance(nanCurve, pointFrom<GlobalPoint>(15, 5)),
        ),
      ).toBe(true);
      expect(
        curveIntersectLineSegment(
          nanCurve,
          lineSegment<GlobalPoint>(
            pointFrom<GlobalPoint>(0, -10),
            pointFrom<GlobalPoint>(30, 10),
          ),
        ),
      ).toEqual([]);

      // 2. 3-root S-curve intersection, convex-hull reject, degenerate point curve & zero-length segment
      const sCurve = curve<GlobalPoint>(
        pointFrom<GlobalPoint>(0, -40),
        pointFrom<GlobalPoint>(30, 120),
        pointFrom<GlobalPoint>(70, -120),
        pointFrom<GlobalPoint>(100, 40),
      );
      const threeHits = curveIntersectLineSegment(
        sCurve,
        lineSegment<GlobalPoint>(
          pointFrom<GlobalPoint>(-10, 0),
          pointFrom<GlobalPoint>(110, 0),
        ),
      );
      expect(threeHits.length).toBe(3);
      for (const hit of threeHits) {
        expect(Math.abs(hit[1])).toBeLessThan(1e-3);
      }

      // Strictly outside Y convex hull & strictly outside X convex hull
      expect(
        curveIntersectLineSegment(
          sCurve,
          lineSegment<GlobalPoint>(
            pointFrom<GlobalPoint>(0, 200),
            pointFrom<GlobalPoint>(100, 200),
          ),
        ),
      ).toEqual([]);
      expect(
        curveIntersectLineSegment(
          sCurve,
          lineSegment<GlobalPoint>(
            pointFrom<GlobalPoint>(200, -100),
            pointFrom<GlobalPoint>(250, 100),
          ),
        ),
      ).toEqual([]);

      // Degenerate point curve on segment & zero-length segment on curve
      const ptCurve = curve<GlobalPoint>(
        pointFrom<GlobalPoint>(50, 0),
        pointFrom<GlobalPoint>(50, 0),
        pointFrom<GlobalPoint>(50, 0),
        pointFrom<GlobalPoint>(50, 0),
      );
      const ptHits = curveIntersectLineSegment(
        ptCurve,
        lineSegment<GlobalPoint>(
          pointFrom<GlobalPoint>(0, 0),
          pointFrom<GlobalPoint>(100, 0),
        ),
      );
      expect(ptHits.length).toBe(1);
      expect(ptHits[0][0]).toBe(50);
      expect(Object.is(ptHits[0][1], 0)).toBe(true);

      const zeroSegHits = curveIntersectLineSegment(
        sCurve,
        lineSegment<GlobalPoint>(
          pointFrom<GlobalPoint>(0, -40),
          pointFrom<GlobalPoint>(0, -40),
        ),
        { tolerance: 1e-3 },
      );
      expect(zeroSegHits.length).toBe(1);

      // 3. Arc length & curvePointAtLength exact parity on a diagonal straight cubic
      const diagCurve = curve<GlobalPoint>(
        pointFrom<GlobalPoint>(0, 0),
        pointFrom<GlobalPoint>(10, 10),
        pointFrom<GlobalPoint>(20, 20),
        pointFrom<GlobalPoint>(30, 30),
      );
      const exactLen = Math.hypot(30, 30);
      expect(curveLength(diagCurve)).toBeCloseTo(exactLen, 6);
      expect(curveLengthAtParameter(diagCurve, 0)).toBe(0);
      expect(curveLengthAtParameter(diagCurve, 0.5)).toBeCloseTo(
        exactLen / 2,
        6,
      );
      expect(curveLengthAtParameter(diagCurve, 1)).toBeCloseTo(exactLen, 6);
      const mid = curvePointAtLength(diagCurve, 0.5);
      expect(mid[0]).toBeCloseTo(15, 3);
      expect(mid[1]).toBeCloseTo(15, 3);
      expect(
        curveClosestParameter(diagCurve, pointFrom<GlobalPoint>(15, 15)),
      ).toBeCloseTo(0.5, 2);
      expect(
        curveClosestParameter(diagCurve, pointFrom<GlobalPoint>(15, 15), 1e-5),
      ).toBeCloseTo(0.5, 4);
    });

    it("33b. actionDeleteSelected, actionGroup/Ungroup, App.selection & flowchart edge invariants", () => {
      // 1. actionDeleteSelected & actionGroup: locked child + locked bound text (stale boundElements!)
      const frame1 = newFrameElement({
        x: 0,
        y: 0,
        width: 300,
        height: 240,
        name: "F1",
        seed: 33_001,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      const frame2 = newFrameElement({
        x: 400,
        y: 0,
        width: 300,
        height: 240,
        name: "F2",
        seed: 33_002,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      const unlockedChild = newElement({
        type: "rectangle",
        x: 20,
        y: 20,
        width: 80,
        height: 50,
        frameId: frame1.id,
        seed: 33_003,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const childWithLockedText = newElement({
        type: "rectangle",
        x: 420,
        y: 20,
        width: 80,
        height: 50,
        frameId: frame2.id,
        // intentionally omit boundElements back-pointer to verify lockedBoundContainerIds scan
        boundElements: null,
        seed: 33_004,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const lockedBoundTxt = newTextElement({
        x: 430,
        y: 30,
        text: "Locked",
        containerId: childWithLockedText.id,
        frameId: frame2.id,
        locked: true,
        seed: 33_005,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      const lockedFrame = newFrameElement({
        x: 800,
        y: 0,
        width: 200,
        height: 200,
        name: "LockedF",
        locked: true,
        seed: 33_006,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      const gLockedMember = newElement({
        type: "rectangle",
        x: 820,
        y: 20,
        width: 60,
        height: 40,
        frameId: lockedFrame.id,
        groupIds: ["grp-locked" as GroupId],
        seed: 33_007,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const gUnlockedPeer = newElement({
        type: "rectangle",
        x: 1050,
        y: 20,
        width: 60,
        height: 40,
        groupIds: ["grp-locked" as GroupId],
        seed: 33_008,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;

      // Nested group inside frame1 where inner group is outside frame1 bounds -> unframed on ungroup!
      const farNestedA = newElement({
        type: "rectangle",
        x: 1400,
        y: 400,
        width: 60,
        height: 40,
        frameId: frame1.id,
        groupIds: ["inner-far" as GroupId, "outer-mix" as GroupId],
        seed: 33_009,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const farNestedB = newElement({
        type: "rectangle",
        x: 1500,
        y: 400,
        width: 60,
        height: 40,
        frameId: frame1.id,
        groupIds: ["inner-far" as GroupId, "outer-mix" as GroupId],
        seed: 33_010,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const nearNested = newElement({
        type: "rectangle",
        x: 50,
        y: 50,
        width: 60,
        height: 40,
        frameId: frame1.id,
        groupIds: ["inner-near" as GroupId, "outer-mix" as GroupId],
        seed: 33_011,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const farBoundArrow = newArrowElement({
        type: "arrow",
        x: 1460,
        y: 420,
        width: 40,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(40, 0)],
        frameId: frame1.id,
        groupIds: ["outer-mix" as GroupId],
        seed: 33_012,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      farBoundArrow.startBinding = {
        elementId: farNestedA.id,
        mode: "orbit",
        fixedPoint: [1, 0.5001],
      };
      farBoundArrow.endBinding = {
        elementId: farNestedB.id,
        mode: "orbit",
        fixedPoint: [0, 0.5001],
      };
      farNestedA.boundElements = [{ id: farBoundArrow.id, type: "arrow" }];
      farNestedB.boundElements = [{ id: farBoundArrow.id, type: "arrow" }];

      const allEls = syncInvalidIndices([
        frame1,
        frame2,
        unlockedChild,
        childWithLockedText,
        lockedBoundTxt,
        lockedFrame,
        gLockedMember,
        gUnlockedPeer,
        farNestedA,
        farNestedB,
        nearNested,
        farBoundArrow,
      ]);
      const scene = new Scene(allEls);
      const baseState: AppState = {
        ...getDefaultAppState(),
        width: 1400,
        height: 900,
        offsetTop: 0,
        offsetLeft: 0,
        zoom: { value: 1 as NormalizedZoomValue },
      };
      const mockApp = {
        scene,
        state: baseState,
      } as unknown as AppClassProperties;

      // enableActionGroup: false when frame2 has a locked child (lockedBoundTxt)
      expect(
        actionGroup.predicate!(
          allEls,
          {
            ...baseState,
            selectedElementIds: { [frame1.id]: true, [frame2.id]: true },
          },
          {} as never,
          mockApp,
        ),
      ).toBe(false);

      // canUngroup: false when group member sits inside lockedFrame (both with & without app!)
      const lockedGrpState: AppState = {
        ...baseState,
        selectedElementIds: {
          [gLockedMember.id]: true,
          [gUnlockedPeer.id]: true,
        },
        selectedGroupIds: { ["grp-locked" as GroupId]: true },
      };
      expect(
        actionUngroup.predicate!(allEls, lockedGrpState, {} as never, mockApp),
      ).toBe(false);
      expect(
        actionUngroup.predicate!(
          allEls,
          lockedGrpState,
          {} as never,
          undefined as unknown as AppClassProperties,
        ),
      ).toBe(false);

      // actionUngroup.perform: unframes farNestedA/B + farBoundArrow while keeping nearNested in frame1!
      const ungroupRes = actionUngroup.perform(
        allEls,
        {
          ...baseState,
          selectedElementIds: {
            [farNestedA.id]: true,
            [farNestedB.id]: true,
            [nearNested.id]: true,
            [farBoundArrow.id]: true,
          },
          selectedGroupIds: { ["outer-mix" as GroupId]: true },
        },
        null,
        mockApp,
      );
      expect(
        ungroupRes && !("then" in ungroupRes) && ungroupRes.elements,
      ).toBeTruthy();
      const ungroupedEls: readonly ExcalidrawElement[] =
        ungroupRes && !("then" in ungroupRes) && ungroupRes.elements
          ? ungroupRes.elements
          : [];
      const ungroupedById = arrayToMap(ungroupedEls);
      expect(ungroupedById.get(farNestedA.id)?.frameId).toBeNull();
      expect(ungroupedById.get(farNestedB.id)?.frameId).toBeNull();
      expect(ungroupedById.get(farBoundArrow.id)?.frameId).toBeNull();
      expect(ungroupedById.get(nearNested.id)?.frameId).toBe(frame1.id);

      // actionDeleteSelected: deleting both frames withFrameChildren=false unframes children
      // and NEVER deletes childWithLockedText (protected by lockedBoundContainerIds)
      const delRes = actionDeleteSelected.perform(
        allEls,
        {
          ...baseState,
          selectedElementIds: { [frame1.id]: true, [frame2.id]: true },
        },
        { withFrameChildren: false },
        mockApp,
      );
      expect(delRes && !("then" in delRes) && delRes.elements).toBeTruthy();
      const delEls: readonly ExcalidrawElement[] =
        delRes && !("then" in delRes) && delRes.elements ? delRes.elements : [];
      const delById = arrayToMap(delEls);
      expect(delById.get(frame1.id)?.isDeleted).toBe(true);
      expect(delById.get(frame2.id)?.isDeleted).toBe(true);
      expect(delById.get(unlockedChild.id)?.isDeleted).toBe(false);
      expect(delById.get(unlockedChild.id)?.frameId).toBeNull();
      expect(delById.get(childWithLockedText.id)?.isDeleted).toBe(false);
      expect(delById.get(childWithLockedText.id)?.frameId).toBeNull();
      expect(delById.get(lockedBoundTxt.id)?.isDeleted).toBe(false);
      expect(delById.get(lockedBoundTxt.id)?.frameId).toBeNull();
      expect(
        delRes &&
          !("then" in delRes) &&
          delRes.appState?.selectedElementIds?.[unlockedChild.id],
      ).toBe(true);

      // 2. App.selection.ts: ungrouped fast path + prototype groupId safety + unnormalized linear editor
      selectGroupsForSelectedElements.clearCache();
      const protoA = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 50,
        height: 50,
        groupIds: ["toString" as GroupId],
        seed: 33_020,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const protoB = newElement({
        type: "rectangle",
        x: 80,
        y: 0,
        width: 50,
        height: 50,
        groupIds: ["toString" as GroupId],
        seed: 33_021,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const normArrow = newArrowElement({
        type: "arrow",
        x: 0,
        y: 100,
        width: 80,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(80, 0)],
        seed: 33_022,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      const unnormArrow = newArrowElement({
        type: "arrow",
        x: 0,
        y: 200,
        width: 80,
        height: 20,
        points: [pointFrom<LocalPoint>(15, -10), pointFrom<LocalPoint>(95, 10)],
        seed: 33_023,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;

      const selPool = [protoA, protoB, normArrow, unnormArrow];
      const normSel = getSelectionStateForElements(
        [normArrow],
        selPool,
        baseState,
      );
      expect(normSel.selectedLinearElement?.elementId).toBe(normArrow.id);
      expect(Object.keys(normSel.selectedGroupIds).length).toBe(0);

      // Prototype-named group still expands cleanly without colliding with Object.prototype
      const protoSel = getSelectionStateForElements(
        [protoA],
        selPool,
        baseState,
      );
      expect(protoSel.selectedElementIds[protoA.id]).toBe(true);
      expect(protoSel.selectedElementIds[protoB.id]).toBe(true);

      // Unnormalized linear element still falls back to arrayToMap & normalizes points[0] to [0, 0]
      const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const unnormSel = getSelectionStateForElements(
          [unnormArrow],
          selPool,
          baseState,
        );
        expect(unnormSel.selectedLinearElement?.elementId).toBe(unnormArrow.id);
        expect(unnormArrow.points[0]).toEqual([0, 0]);
      } finally {
        errSpy.mockRestore();
      }

      // 3. flowchart.ts: addNewNodes with framed startNode + bound text, navigator successor priority & stale boundElements isNodeInFlowchart
      const fNodeA = newElement({
        type: "rectangle",
        x: 20,
        y: 40,
        width: 100,
        height: 60,
        frameId: frame1.id,
        seed: 33_030,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const fNodeAText = newTextElement({
        x: 30,
        y: 55,
        text: "Start",
        containerId: fNodeA.id,
        frameId: frame1.id,
        seed: 33_031,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      fNodeA.boundElements = [{ id: fNodeAText.id, type: "text" }];

      const fNodeB = newElement({
        type: "rectangle",
        x: 260,
        y: 40,
        width: 100,
        height: 60,
        boundElements: null, // intentionally stale to test fallback scan in isNodeInFlowchart
        seed: 33_032,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const fLink = newArrowElement({
        type: "arrow",
        x: 120,
        y: 70,
        width: 140,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(140, 0)],
        elbowed: true,
        seed: 33_033,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      fLink.startBinding = {
        elementId: fNodeA.id,
        mode: "orbit",
        fixedPoint: [1, 0.5001],
      };
      fLink.endBinding = {
        elementId: fNodeB.id,
        mode: "orbit",
        fixedPoint: [0, 0.5001],
      };
      fNodeA.boundElements = [
        ...(fNodeA.boundElements ?? []),
        { id: fLink.id, type: "arrow" },
      ];

      const fScene = new Scene(
        syncInvalidIndices([frame1, fNodeA, fNodeAText, fNodeB, fLink]),
      );
      const fMap = fScene.getNonDeletedElementsMap();

      // O(deg) fast path (fNodeA has boundElements) & fallback scan (fNodeB has null boundElements)
      expect(isNodeInFlowchart(fNodeA, fMap)).toBe(true);
      expect(isNodeInFlowchart(fNodeB, fMap)).toBe(true);

      // FlowChartNavigator finds fNodeB to the right and fNodeA to the left
      const nav = new FlowChartNavigator();
      expect(nav.exploreByDirection(fNodeA, fMap, "right")).toBe(fNodeB.id);
      expect(nav.exploreByDirection(fNodeB, fMap, "left")).toBe(fNodeA.id);

      // addNewNodes creates 2 nodes + 2 elbow arrows without mutating fNodeA.boundElements
      const prevBoundCount = fNodeA.boundElements.length;
      const { nodes: addedNodes } = addNewNodes(
        fNodeA,
        baseState,
        "down",
        fScene,
        2,
      );
      expect(addedNodes.length).toBe(4);
      expect(fNodeA.boundElements.length).toBe(prevBoundCount);
      for (let i = 1; i < addedNodes.length; i += 2) {
        const arr = addedNodes[i] as ExcalidrawArrowElement;
        expect(arr.type).toBe("arrow");
        expect(arr.startBinding?.elementId).toBe(fNodeA.id);
        expect(arr.endBinding?.elementId).toBe(addedNodes[i - 1].id);
        expect(validateElbowPoints(arr.points)).toBe(true);
      }
    });
  });

  describe("Suite 34: Phase-3 Perf Shot #15 invariants (actionFlip, frame membership, segment/polygon math, export prep, collision shapes & actionProperties)", () => {
    it("34a: actionFlip + updateFrameMembershipOfSelectedElements + segment.ts & polygon.ts exact parity", () => {
      // 1. actionFlip.ts & frame.ts: locked block, frame membership update, and bound-arrows-only flip (with & without bound text)
      const lockedFrame = newFrameElement({
        x: 0,
        y: 0,
        width: 200,
        height: 200,
        locked: true,
        seed: 34_001,
      });
      const lockedChild = newElement({
        type: "rectangle",
        x: 20,
        y: 20,
        width: 50,
        height: 40,
        frameId: lockedFrame.id,
        seed: 34_002,
      });
      const openFrame = newFrameElement({
        x: 300,
        y: 0,
        width: 200,
        height: 200,
        seed: 34_003,
      });
      const framedBox = newElement({
        type: "rectangle",
        x: 320,
        y: 40,
        width: 60,
        height: 40,
        frameId: openFrame.id,
        seed: 34_004,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const framedBoxText = newTextElement({
        x: 330,
        y: 50,
        text: "Box",
        containerId: framedBox.id,
        frameId: openFrame.id,
        seed: 34_005,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      framedBox.boundElements = [{ id: framedBoxText.id, type: "text" }];

      // Far-away anchor so flipping framedBox + anchor horizontally moves framedBox outside openFrame
      const farAnchor = newElement({
        type: "rectangle",
        x: 900,
        y: 40,
        width: 60,
        height: 40,
        seed: 34_006,
      });

      // Bound elbow arrow with bound text + bound simple arrow without bound text
      const targetA = newElement({
        type: "rectangle",
        x: 0,
        y: 400,
        width: 80,
        height: 60,
        seed: 34_007,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const targetB = newElement({
        type: "rectangle",
        x: 240,
        y: 400,
        width: 80,
        height: 60,
        seed: 34_008,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const boundElbow = newArrowElement({
        type: "arrow",
        x: 80,
        y: 430,
        width: 160,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(160, 0)],
        elbowed: true,
        startArrowhead: "triangle",
        endArrowhead: "circle",
        seed: 34_009,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      boundElbow.startBinding = {
        elementId: targetA.id,
        mode: "orbit",
        fixedPoint: [1, 0.5001],
      };
      boundElbow.endBinding = {
        elementId: targetB.id,
        mode: "orbit",
        fixedPoint: [0, 0.5001],
      };
      const elbowLabel = newTextElement({
        x: 140,
        y: 420,
        text: "Edge",
        containerId: boundElbow.id,
        seed: 34_010,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      boundElbow.boundElements = [{ id: elbowLabel.id, type: "text" }];

      const boundElbowNoLabel = newArrowElement({
        type: "arrow",
        x: 80,
        y: 450,
        width: 160,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(160, 0)],
        elbowed: true,
        startArrowhead: "bar",
        endArrowhead: "arrow",
        seed: 34_011,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      boundElbowNoLabel.startBinding = {
        elementId: targetA.id,
        mode: "orbit",
        fixedPoint: [1, 0.75],
      };
      boundElbowNoLabel.endBinding = {
        elementId: targetB.id,
        mode: "orbit",
        fixedPoint: [0, 0.75],
      };
      targetA.boundElements = [
        { id: boundElbow.id, type: "arrow" },
        { id: boundElbowNoLabel.id, type: "arrow" },
      ];
      targetB.boundElements = [
        { id: boundElbow.id, type: "arrow" },
        { id: boundElbowNoLabel.id, type: "arrow" },
      ];

      const flipScene = new Scene(
        syncInvalidIndices([
          lockedFrame,
          lockedChild,
          openFrame,
          framedBox,
          framedBoxText,
          farAnchor,
          targetA,
          targetB,
          boundElbow,
          elbowLabel,
          boundElbowNoLabel,
        ]),
      );
      const baseState = createAppState();
      const flipApp = createMockApp(baseState, flipScene);

      // Locked frame child blocks flip
      const lockedState = createAppState({
        selectedElementIds: { [lockedChild.id]: true },
      });
      expect(
        actionFlipHorizontal.perform(
          flipScene.getElementsIncludingDeleted(),
          lockedState,
          null,
          flipApp,
        ),
      ).toBe(false);

      // Bound elbow arrow WITHOUT bound text swaps arrowheads on zero-Map fast path
      const noLabelArrowRes = actionFlipHorizontal.perform(
        flipScene.getElementsIncludingDeleted(),
        createAppState({
          selectedElementIds: { [boundElbowNoLabel.id]: true },
        }),
        null,
        flipApp,
      );
      expect(noLabelArrowRes).not.toBe(false);
      if (
        noLabelArrowRes &&
        !("then" in noLabelArrowRes) &&
        noLabelArrowRes.elements
      ) {
        const flippedNoLabel = noLabelArrowRes.elements.find(
          (e) => e.id === boundElbowNoLabel.id,
        ) as ExcalidrawArrowElement;
        expect(flippedNoLabel.startArrowhead).toBe("arrow");
        expect(flippedNoLabel.endArrowhead).toBe("bar");
      }

      // Bound elbow arrow WITH bound text swaps arrowheads & keeps label synced
      const withLabelArrowRes = actionFlipVertical.perform(
        flipScene.getElementsIncludingDeleted(),
        createAppState({ selectedElementIds: { [boundElbow.id]: true } }),
        null,
        flipApp,
      );
      expect(withLabelArrowRes).not.toBe(false);
      if (
        withLabelArrowRes &&
        !("then" in withLabelArrowRes) &&
        withLabelArrowRes.elements
      ) {
        const flippedLabeled = withLabelArrowRes.elements.find(
          (e) => e.id === boundElbow.id,
        ) as ExcalidrawArrowElement;
        expect(flippedLabeled.startArrowhead).toBe("circle");
        expect(flippedLabeled.endArrowhead).toBe("triangle");
      }

      // Flipping framedBox + farAnchor moves framedBox out of openFrame;
      // while not dragging, frameId stays intact per isElementInFrame;
      // when selectedElementsAreBeingDragged is true, updateFrameMembershipOfSelectedElements
      // removes framedBox & its bound text from openFrame (on both live scene & standalone array).
      const crossFrameState = createAppState({
        selectedElementIds: { [framedBox.id]: true, [farAnchor.id]: true },
      });
      const crossFrameRes = actionFlipHorizontal.perform(
        flipScene.getElementsIncludingDeleted(),
        crossFrameState,
        null,
        flipApp,
      );
      expect(crossFrameRes).not.toBe(false);
      if (
        crossFrameRes &&
        !("then" in crossFrameRes) &&
        crossFrameRes.elements
      ) {
        expect(crossFrameRes.elements).not.toBe(
          flipScene.getElementsIncludingDeleted(),
        );
        const movedBox = crossFrameRes.elements.find(
          (e) => e.id === framedBox.id,
        )!;
        expect(movedBox.x).toBeGreaterThan(700);
        expect(movedBox.frameId).toBe(openFrame.id);
      }

      // Live scene fast path in updateFrameMembershipOfSelectedElements removes escaped child + bound text
      updateFrameMembershipOfSelectedElements(
        flipScene.getElementsIncludingDeleted(),
        createAppState({
          selectedElementIds: { [framedBox.id]: true },
          selectedElementsAreBeingDragged: true,
        }),
        flipApp,
      );
      expect(framedBox.frameId).toBeNull();
      expect(framedBoxText.frameId).toBeNull();

      // Direct updateFrameMembershipOfSelectedElements on non-scene array copy still works
      const standaloneFrame = newFrameElement({
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        seed: 34_012,
      });
      const escapedChild = newElement({
        type: "rectangle",
        x: 500,
        y: 500,
        width: 40,
        height: 40,
        frameId: standaloneFrame.id,
        seed: 34_013,
      });
      updateFrameMembershipOfSelectedElements(
        [standaloneFrame, escapedChild],
        createAppState({
          selectedElementIds: { [escapedChild.id]: true },
          selectedElementsAreBeingDragged: true,
        }),
        flipApp,
      );
      expect(escapedChild.frameId).toBeNull();

      // 2. segment.ts: distanceToLineSegment oracle parity including degenerate, overflow & NaN
      const segCases: Array<{
        p: GlobalPoint;
        seg: LineSegment<GlobalPoint>;
      }> = [
        {
          p: pointFrom<GlobalPoint>(5, 5),
          seg: lineSegment(
            pointFrom<GlobalPoint>(0, 0),
            pointFrom<GlobalPoint>(10, 0),
          ),
        },
        {
          p: pointFrom<GlobalPoint>(-4, 3),
          seg: lineSegment(
            pointFrom<GlobalPoint>(0, 0),
            pointFrom<GlobalPoint>(10, 0),
          ),
        },
        {
          p: pointFrom<GlobalPoint>(14, 3),
          seg: lineSegment(
            pointFrom<GlobalPoint>(0, 0),
            pointFrom<GlobalPoint>(10, 0),
          ),
        },
        {
          // Zero-length segment
          p: pointFrom<GlobalPoint>(7, 11),
          seg: lineSegment(
            pointFrom<GlobalPoint>(4, 7),
            pointFrom<GlobalPoint>(4, 7),
          ),
        },
        {
          // Overflow len_sq = Infinity -> falls back to endpoint a matching lineSegmentClosestParameter
          p: pointFrom<GlobalPoint>(0, 0),
          seg: lineSegment(
            pointFrom<GlobalPoint>(0, 0),
            pointFrom<GlobalPoint>(1e200, 1e200),
          ),
        },
        {
          // NaN point
          p: pointFrom<GlobalPoint>(Number.NaN, 5),
          seg: lineSegment(
            pointFrom<GlobalPoint>(0, 0),
            pointFrom<GlobalPoint>(10, 0),
          ),
        },
        {
          // Infinite endpoint
          p: pointFrom<GlobalPoint>(5, 5),
          seg: lineSegment(
            pointFrom<GlobalPoint>(0, 0),
            pointFrom<GlobalPoint>(Number.POSITIVE_INFINITY, 0),
          ),
        },
      ];
      for (const { p, seg } of segCases) {
        const expected = pointDistance(
          p,
          lineSegmentPointAt(seg, lineSegmentClosestParameter(p, seg)),
        );
        const actual = distanceToLineSegment(p, seg);
        if (Number.isNaN(expected)) {
          expect(Number.isNaN(actual)).toBe(true);
        } else {
          expect(actual).toBeCloseTo(expected, 10);
        }
      }

      // 3. polygon.ts: polygonIncludesPointNonZero & polygonSignedArea edge cases (empty, concave, open vs closed)
      const emptyPoly = [] as unknown as Polygon<GlobalPoint>;
      const twoPtPoly = [
        pointFrom<GlobalPoint>(0, 0),
        pointFrom<GlobalPoint>(10, 0),
      ] as unknown as Polygon<GlobalPoint>;
      const singlePtPoly = [
        pointFrom<GlobalPoint>(1, 2),
      ] as unknown as Polygon<GlobalPoint>;
      expect(
        polygonIncludesPointNonZero(pointFrom<GlobalPoint>(0, 0), emptyPoly),
      ).toBe(false);
      expect(
        polygonIncludesPointNonZero(pointFrom<GlobalPoint>(0, 0), twoPtPoly),
      ).toBe(false);
      expect(polygonSignedArea(emptyPoly)).toBe(0);
      expect(polygonSignedArea(singlePtPoly)).toBe(0);

      // Concave L-shape (open and closed)
      const openL = [
        pointFrom<GlobalPoint>(0, 0),
        pointFrom<GlobalPoint>(100, 0),
        pointFrom<GlobalPoint>(100, 40),
        pointFrom<GlobalPoint>(40, 40),
        pointFrom<GlobalPoint>(40, 100),
        pointFrom<GlobalPoint>(0, 100),
      ] as unknown as Polygon<GlobalPoint>;
      const closedL = [
        ...openL,
        pointFrom<GlobalPoint>(0, 0),
      ] as unknown as Polygon<GlobalPoint>;
      const reversedL = [...openL].reverse() as unknown as Polygon<GlobalPoint>;
      expect(
        polygonIncludesPointNonZero(pointFrom<GlobalPoint>(20, 20), openL),
      ).toBe(true);
      expect(
        polygonIncludesPointNonZero(pointFrom<GlobalPoint>(20, 80), openL),
      ).toBe(true);
      expect(
        polygonIncludesPointNonZero(pointFrom<GlobalPoint>(80, 80), openL),
      ).toBe(false);
      expect(
        polygonIncludesPointNonZero(pointFrom<GlobalPoint>(20, 20), closedL),
      ).toBe(true);
      expect(
        polygonIncludesPointNonZero(pointFrom<GlobalPoint>(80, 80), closedL),
      ).toBe(false);
      // Area of 100x40 + 40x60 = 4000 + 2400 = 6400
      expect(polygonSignedArea(openL)).toBeCloseTo(6400, 10);
      expect(polygonSignedArea(closedL)).toBeCloseTo(6400, 10);
      expect(polygonSignedArea(reversedL)).toBeCloseTo(-6400, 10);
    });

    it("34b: scene/export.ts + shape.ts collision & cache invalidation + actionProperties.tsx edge parity", async () => {
      // 1. scene/export.ts: frameless, framed (name on/off), exportingFrame clip, and renderEmbeddables
      const expRect = newElement({
        type: "rectangle",
        x: 20,
        y: 20,
        width: 80,
        height: 50,
        seed: 34_101,
      });
      const expFrame = newFrameElement({
        x: 0,
        y: 0,
        width: 160,
        height: 120,
        name: "Shot15Frame",
        seed: 34_102,
      });
      const expFramedRect = newElement({
        type: "rectangle",
        x: 30,
        y: 30,
        width: 60,
        height: 40,
        frameId: expFrame.id,
        seed: 34_103,
      });
      const expEmbed = newEmbeddableElement({
        type: "embeddable",
        x: 200,
        y: 20,
        width: 100,
        height: 80,
        link: "https://example.com",
        seed: 34_104,
      });

      const framelessSvg = await exportScene({
        type: "svg",
        data: { elements: [expRect] },
        config: { skipInliningFonts: true },
      });
      expect(framelessSvg.tagName.toLowerCase()).toBe("svg");
      expect(framelessSvg.querySelectorAll("clipPath").length).toBe(0);

      const framedSvgWithLabels = await exportScene({
        type: "svg",
        data: { elements: [expFrame, expFramedRect, expEmbed] },
        config: { skipInliningFonts: true, renderEmbeddables: true },
      });
      expect(
        framedSvgWithLabels.querySelector(`clipPath[id="${expFrame.id}"]`),
      ).not.toBeNull();
      expect(framedSvgWithLabels.textContent).toContain("Shot15Frame");

      const framedSvgNoLabels = await exportScene({
        type: "svg",
        data: { elements: [expFrame, expFramedRect] },
        config: { skipInliningFonts: true, frames: { name: false } },
      });
      expect(
        framedSvgNoLabels.querySelector(`clipPath[id="${expFrame.id}"]`),
      ).not.toBeNull();
      expect(framedSvgNoLabels.textContent).not.toContain("Shot15Frame");

      const singleFrameSvg = await exportScene({
        type: "svg",
        data: { elements: [expFrame, expFramedRect, expRect] },
        config: { skipInliningFonts: true, exportingFrame: expFrame },
      });
      expect(
        singleFrameSvg.querySelector(`g[clip-path="url(#${expFrame.id})"]`),
      ).not.toBeNull();

      const framelessCanvas = await exportScene({
        type: "canvas",
        data: { elements: [expRect] },
      });
      expect(framelessCanvas.width).toBeGreaterThan(0);
      expect(framelessCanvas.height).toBeGreaterThan(0);

      // 2. shape.ts: generateLinearCollisionShape unrotated vs rotated, NaN fallback & freedraw outline cache invalidation
      const sharpLine = newLinearElement({
        type: "line",
        x: 50,
        y: 60,
        width: 100,
        height: 40,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(50, 40),
          pointFrom<LocalPoint>(100, 0),
        ],
        roundness: null,
        angle: 0 as Radians,
        seed: 34_110,
      });
      const curvedLine = newLinearElement({
        type: "line",
        x: 50,
        y: 60,
        width: 100,
        height: 40,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(50, 40),
          pointFrom<LocalPoint>(100, 0),
        ],
        roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
        angle: 0 as Radians,
        seed: 34_111,
      });
      const varFreedraw = newFreeDrawElement({
        type: "freedraw",
        x: 10,
        y: 20,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(20, 10),
          pointFrom<LocalPoint>(40, 5),
          pointFrom<LocalPoint>(60, 20),
        ],
        simulatePressure: true,
        strokeWidth: 2,
        angle: 0 as Radians,
        seed: 34_112,
      }) as Mutable<ExcalidrawFreeDrawElement>;
      const constFreedraw = newFreeDrawElement({
        type: "freedraw",
        x: 10,
        y: 20,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(20, 10),
          pointFrom<LocalPoint>(40, 5),
          pointFrom<LocalPoint>(60, 20),
        ],
        simulatePressure: true,
        strokeWidth: 2,
        strokeOptions: { variability: "constant", streamline: 0.5 },
        angle: 0 as Radians,
        seed: 34_113,
      });
      const nanLine = newLinearElement({
        type: "line",
        x: 10,
        y: 20,
        width: 100,
        height: 20,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(Number.NaN, 10),
          pointFrom<LocalPoint>(100, 0),
        ],
        roundness: null,
        angle: 0 as Radians,
        seed: 34_114,
      });

      const shapeMap = arrayToMap([
        sharpLine,
        curvedLine,
        varFreedraw,
        constFreedraw,
        nanLine,
      ]) as ElementsMap;
      const sharpOps = generateLinearCollisionShape(sharpLine, shapeMap);
      expect(sharpOps).toEqual([
        { op: "move", data: [0, 0] },
        { op: "lineTo", data: [50, 40] },
        { op: "lineTo", data: [100, 0] },
      ]);
      const curvedOps = generateLinearCollisionShape(curvedLine, shapeMap);
      expect(curvedOps.length).toBe(3);
      expect(curvedOps[0].op).toBe("move");
      expect(curvedOps[1].op).toBe("bcurveTo");

      // NaN point & NaN origin in unrotated line fall back cleanly to pointRotateRads
      const nanOps = generateLinearCollisionShape(nanLine, shapeMap);
      expect(nanOps.length).toBe(3);
      expect(nanOps[0].data[0]).toBe(0);
      expect(Number.isNaN(nanOps[1].data[0])).toBe(true);
      const nanXLine = { ...sharpLine, x: Number.NaN };
      const nanXOps = generateLinearCollisionShape(nanXLine, shapeMap);
      expect(nanXOps.length).toBe(3);
      expect(Number.isNaN(nanXOps[0].data[0])).toBe(true);

      // Freedraw outline WeakMap cache hits on repeat and invalidates on strokeWidth / variability / points change
      const outline1 = getFreedrawOutlinePoints(varFreedraw);
      const outline2 = getFreedrawOutlinePoints(varFreedraw);
      expect(outline2).toBe(outline1);
      varFreedraw.strokeWidth = 6;
      const outline3 = getFreedrawOutlinePoints(varFreedraw);
      expect(outline3).not.toBe(outline1);
      varFreedraw.strokeOptions = { variability: "constant", streamline: 0.5 };
      const outline4 = getFreedrawOutlinePoints(varFreedraw);
      expect(outline4).not.toBe(outline3);

      // Constant-width freedraw collision ops match unrotated & rotated parity
      const constOps1 = generateLinearCollisionShape(constFreedraw, shapeMap);
      const constOps2 = generateLinearCollisionShape(constFreedraw, shapeMap);
      expect(constOps2).toEqual(constOps1);
      expect(constOps1[0].op).toBe("move");
      expect(constOps1[constOps1.length - 1].data).toEqual(constOps1[0].data);

      // 3. actionProperties.tsx: getFormValue, changeProperty, actionChangeFontSize edge cases
      const lockedContainer = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 100,
        height: 60,
        strokeColor: "#111111",
        locked: true,
        seed: 34_120,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const lockedBoundText = newTextElement({
        x: 10,
        y: 10,
        text: "Locked",
        strokeColor: "#111111",
        containerId: lockedContainer.id,
        seed: 34_121,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      lockedContainer.boundElements = [
        { id: lockedBoundText.id, type: "text" },
      ];

      const unlockedA = newElement({
        type: "rectangle",
        x: 150,
        y: 0,
        width: 100,
        height: 60,
        strokeColor: "#222222",
        seed: 34_122,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      // Intentionally leave unlockedA.boundElements = null to verify includeBoundText uses containerId like getSelectedElements
      const unlockedABoundText = newTextElement({
        x: 160,
        y: 10,
        text: "StaleBound",
        strokeColor: "#222222",
        containerId: unlockedA.id,
        seed: 34_123,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;

      const unlockedB = newElement({
        type: "rectangle",
        x: 300,
        y: 0,
        width: 100,
        height: 60,
        strokeColor: "#333333",
        seed: 34_124,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;

      const protoIdRect = newElement({
        type: "rectangle",
        x: 450,
        y: 0,
        width: 80,
        height: 50,
        strokeColor: "#444444",
        seed: 34_125,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      protoIdRect.id = "toString";

      const unboundText = newTextElement({
        x: 0,
        y: 200,
        text: "Hello",
        fontSize: 20,
        seed: 34_126,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;

      const propEls = syncInvalidIndices([
        lockedContainer,
        lockedBoundText,
        unlockedA,
        unlockedABoundText,
        unlockedB,
        unboundText,
      ]);
      const propScene = new Scene(propEls);

      // Mixed locked + unlocked: prefers unlocked (#222222) even when locked (#111111) comes first
      const mixedState = createAppState({
        selectedElementIds: {
          [lockedContainer.id]: true,
          [unlockedA.id]: true,
        },
      });
      expect(
        getFormValue(
          propScene.getElementsIncludingDeleted(),
          createMockApp(mixedState, propScene),
          (el) => el.strokeColor,
          true,
          "#default",
        ),
      ).toBe("#222222");

      // Unlocked disagreement early-exits and returns defaultValue(true)
      const disagreeState = createAppState({
        selectedElementIds: {
          [lockedContainer.id]: true,
          [unlockedA.id]: true,
          [unlockedB.id]: true,
        },
      });
      expect(
        getFormValue(
          propScene.getElementsIncludingDeleted(),
          createMockApp(disagreeState, propScene),
          (el) => el.strokeColor,
          true,
          (sel) => (sel ? "#mixed" : "#none"),
        ),
      ).toBe("#mixed");

      // All-locked fallback returns locked common value
      const allLockedState = createAppState({
        selectedElementIds: {
          [lockedContainer.id]: true,
          [lockedBoundText.id]: true,
        },
      });
      expect(
        getFormValue(
          propScene.getElementsIncludingDeleted(),
          createMockApp(allLockedState, propScene),
          (el) => el.strokeColor,
          true,
          "#default",
        ),
      ).toBe("#111111");

      // NaN values do NOT match each other (matches reduceToCommonValue === semantics)
      expect(
        getFormValue(
          propScene.getElementsIncludingDeleted(),
          createMockApp(disagreeState, propScene),
          () => Number.NaN,
          true,
          -1,
        ),
      ).toBe(-1);

      // changeProperty: skips locked container & its bound text, skips prototype-named unselected "toString", updates unlockedA + stale bound text
      const changed = changeProperty(
        propScene.getElementsIncludingDeleted(),
        createAppState({
          selectedElementIds: {
            [lockedContainer.id]: true,
            [unlockedA.id]: true,
          },
        }),
        (el) => newElementWith(el, { strokeColor: "#ff0000" }),
        true,
      );
      expect(
        changed.find((e) => e.id === lockedContainer.id)!.strokeColor,
      ).toBe("#111111");
      expect(
        changed.find((e) => e.id === lockedBoundText.id)!.strokeColor,
      ).toBe("#111111");
      expect(changed.find((e) => e.id === unlockedA.id)!.strokeColor).toBe(
        "#ff0000",
      );
      expect(
        changed.find((e) => e.id === unlockedABoundText.id)!.strokeColor,
      ).toBe("#ff0000");

      // Prototype-named unselected id ("toString") is never treated as selected by changeProperty
      const protoChanged = changeProperty(
        [unlockedA, protoIdRect],
        createAppState({ selectedElementIds: { [unlockedA.id]: true } }),
        (el) => newElementWith(el, { strokeColor: "#ff0000" }),
        true,
      );
      expect(protoChanged.find((e) => e.id === unlockedA.id)!.strokeColor).toBe(
        "#ff0000",
      );
      expect(protoChanged.find((e) => e.id === "toString")!.strokeColor).toBe(
        "#444444",
      );

      // actionChangeFontSize on unbound text (fast path skipping 10k Maps)
      const fontState = createAppState({
        selectedElementIds: { [unboundText.id]: true },
      });
      const fontRes = actionChangeFontSize.perform(
        propScene.getElementsIncludingDeleted(),
        fontState,
        36,
        createMockApp(fontState, propScene),
      );
      expect(fontRes).not.toBe(false);
      if (fontRes && !("then" in fontRes) && fontRes.elements) {
        const resizedText = fontRes.elements.find(
          (e) => e.id === unboundText.id,
        ) as ExcalidrawTextElement;
        expect(resizedText.fontSize).toBe(36);
        expect(resizedText.height).toBeGreaterThan(unboundText.height);
      }
    });
  });

  describe("Suite 35: Phase-3 Perf Shot #16 invariants (eraser, lasso, actionStyles, actionAlign & actionDistribute)", () => {
    it("35a: EraserTrail & LassoTrail/getLassoSelectedElementIds edge parity (cache invalidation, locks, restore, groups, frame clips & hyperlinks)", () => {
      // 1. EraserTrail: freedraw interior hit, grouped erase + restore, locked-bound-text block & mid-drag lock invalidation
      const fdLoop = newFreeDrawElement({
        type: "freedraw",
        x: 100,
        y: 100,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(80, 0),
          pointFrom<LocalPoint>(80, 80),
          pointFrom<LocalPoint>(0, 80),
          pointFrom<LocalPoint>(0, 0),
        ],
        simulatePressure: true,
        backgroundColor: "#a5d8ff",
        fillStyle: "solid",
        seed: 35_001,
      });
      const grpA = newElement({
        type: "rectangle",
        x: 240,
        y: 100,
        width: 50,
        height: 50,
        groupIds: ["s35-grp" as GroupId],
        seed: 35_002,
      });
      const grpB = newElement({
        type: "rectangle",
        x: 500,
        y: 100,
        width: 50,
        height: 50,
        groupIds: ["s35-grp" as GroupId],
        seed: 35_003,
      });
      const lockedBox = newElement({
        type: "rectangle",
        x: 340,
        y: 100,
        width: 60,
        height: 50,
        seed: 35_004,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const lockedBoxText = newTextElement({
        x: 350,
        y: 115,
        text: "NoErase",
        containerId: lockedBox.id,
        locked: true,
        seed: 35_005,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      lockedBox.boundElements = [{ id: lockedBoxText.id, type: "text" }];

      const eraserScene = new Scene(
        syncInvalidIndices([fdLoop, grpA, grpB, lockedBox, lockedBoxText]),
      );
      const eraserState = createAppState();
      const eraserApp = {
        scene: eraserScene,
        state: eraserState,
        get visibleElements() {
          return eraserScene.getNonDeletedElements();
        },
      } as unknown as App;

      const eraser = new EraserTrail(eraserApp);
      try {
        // Erase across freedraw interior, grpA (pulls in grpB), and lockedBox (blocked by locked bound text)
        eraser.startPath(130, 130);
        let pending = eraser.addPointToPath(145, 145, false);
        expect(pending).toContain(fdLoop.id);

        pending = eraser.addPointToPath(265, 125, false);
        expect(pending).toContain(grpA.id);
        expect(pending).toContain(grpB.id);

        pending = eraser.addPointToPath(370, 125, false);
        expect(pending).not.toContain(lockedBox.id);
        expect(pending).not.toContain(lockedBoxText.id);

        // Locking grpA mid-drag bumps sceneNonce -> cache invalidates & prunes grpA from pending
        eraserScene.mutateElement(grpA, { locked: true });
        pending = eraser.addPointToPath(380, 125, false);
        expect(pending).not.toContain(grpA.id);
        expect(pending).toContain(grpB.id);

        // Restore mode over grpB removes grpB
        eraser.addPointToPath(490, 125, true);
        pending = eraser.addPointToPath(525, 125, true);
        expect(pending).not.toContain(grpB.id);
      } finally {
        eraser.endPath();
        eraser.stop();
      }

      // 2. LassoTrail & getLassoSelectedElementIds: contain incomplete groups, editingGroupId depth, frame clip, overlap & hyperlink popup
      const lassoFrame = newFrameElement({
        x: 0,
        y: 0,
        width: 120,
        height: 120,
        seed: 35_010,
      });
      // Clipped rect extends far right (x=80..260), visible portion is x=80..120 inside lassoFrame
      const clippedRect = newElement({
        type: "rectangle",
        x: 80,
        y: 20,
        width: 180,
        height: 40,
        frameId: lassoFrame.id,
        seed: 35_011,
      });
      const incGrp1 = newElement({
        type: "rectangle",
        x: 300,
        y: 20,
        width: 40,
        height: 40,
        groupIds: ["s35-inc" as GroupId],
        seed: 35_012,
      });
      const incGrp2 = newElement({
        type: "rectangle",
        x: 900,
        y: 20,
        width: 40,
        height: 40,
        groupIds: ["s35-inc" as GroupId],
        seed: 35_013,
      });
      const fullGrp1 = newElement({
        type: "rectangle",
        x: 360,
        y: 20,
        width: 30,
        height: 30,
        groupIds: ["s35-inner" as GroupId, "s35-outer" as GroupId],
        seed: 35_014,
      });
      const fullGrp2 = newElement({
        type: "rectangle",
        x: 400,
        y: 20,
        width: 30,
        height: 30,
        groupIds: ["s35-inner" as GroupId, "s35-outer" as GroupId],
        seed: 35_015,
      });
      const linkedRect = newElement({
        type: "rectangle",
        x: 500,
        y: 300,
        width: 60,
        height: 40,
        link: "https://excalidraw.com",
        seed: 35_016,
      });

      const lassoScene = new Scene(
        syncInvalidIndices([
          lassoFrame,
          clippedRect,
          incGrp1,
          incGrp2,
          fullGrp1,
          fullGrp2,
          linkedRect,
        ]),
      );
      let lassoState = createAppState({ boxSelectionMode: "contain" });
      const lassoApp = {
        scene: lassoScene,
        get state() {
          return lassoState;
        },
        setState(
          updater:
            | Partial<AppState>
            | ((prev: AppState) => Partial<AppState> | null),
        ) {
          const patch =
            typeof updater === "function" ? updater(lassoState) : updater;
          if (patch) {
            lassoState = { ...lassoState, ...patch };
          }
        },
        get visibleElements() {
          return lassoScene.getNonDeletedElements();
        },
        interactiveCanvas: null,
      } as unknown as App;

      const lasso = new LassoTrail(lassoApp);
      try {
        // Contain box around x=280..460, y=0..90 encloses incGrp1 (incomplete -> excluded!) and fullGrp1+fullGrp2 (complete -> included!)
        lasso.startPath(280, 0);
        lasso.addPointToPath(460, 0);
        lasso.addPointToPath(460, 90);
        lasso.addPointToPath(280, 90);
        expect(lassoState.selectedElementIds[incGrp1.id]).toBeUndefined();
        expect(lassoState.selectedElementIds[fullGrp1.id]).toBe(true);
        expect(lassoState.selectedElementIds[fullGrp2.id]).toBe(true);
        expect(lassoState.showHyperlinkPopup).toBe(false);
        lasso.endPath();

        // Contain box around visible clipped portion of clippedRect (x=60..130, y=10..80) selects clippedRect via Liang-Barsky clip
        lasso.startPath(60, 10);
        lasso.addPointToPath(130, 10);
        lasso.addPointToPath(130, 80);
        lasso.addPointToPath(60, 80);
        expect(lassoState.selectedElementIds[clippedRect.id]).toBe(true);
        lasso.endPath();

        // Sole linked element triggers showHyperlinkPopup: "info"
        lasso.startPath(480, 280);
        lasso.addPointToPath(580, 280);
        lasso.addPointToPath(580, 360);
        lasso.addPointToPath(480, 360);
        expect(lassoState.selectedElementIds[linkedRect.id]).toBe(true);
        expect(lassoState.showHyperlinkPopup).toBe("info");
        lasso.endPath();
      } finally {
        lasso.endPath();
        lasso.stop();
      }

      // Direct one-shot getLassoSelectedElementIds (lazySegments: false) excludes incomplete group & handles empty segments via boundsCorners
      const directRes = getLassoSelectedElementIds({
        lassoPath: [
          pointFrom<GlobalPoint>(280, 0),
          pointFrom<GlobalPoint>(460, 0),
          pointFrom<GlobalPoint>(460, 90),
          pointFrom<GlobalPoint>(280, 90),
        ],
        elements: lassoScene.getNonDeletedElements(),
        elementsMap: lassoScene.getNonDeletedElementsMap(),
        elementsSegments: new Map(),
        intersectedElements: new Set(),
        enclosedElements: new Set(),
        mode: "contain",
      });
      expect(directRes.selectedElementIds).not.toContain(incGrp1.id);
      expect(directRes.selectedElementIds).toContain(fullGrp1.id);
      expect(directRes.selectedElementIds).toContain(fullGrp2.id);

      // Regression [P1 #1]: queued async/batched setState must not drop ["a"] -> ["a","b"] -> ["a"] before flush,
      // and dismissing showHyperlinkPopup must not stay stale on repeated identical ids
      let asyncState = createAppState();
      const pendingUpdaters: Array<
        (prev: AppState) => Partial<AppState> | null
      > = [];
      const flushAsyncState = () => {
        while (pendingUpdaters.length > 0) {
          const fn = pendingUpdaters.shift()!;
          const patch = fn(asyncState);
          if (patch) {
            asyncState = { ...asyncState, ...patch };
          }
        }
      };
      const asyncLassoApp = {
        scene: lassoScene,
        get state() {
          return asyncState;
        },
        setState(
          updater:
            | Partial<AppState>
            | ((prev: AppState) => Partial<AppState> | null),
        ) {
          pendingUpdaters.push(
            typeof updater === "function" ? updater : () => updater,
          );
        },
        get visibleElements() {
          return lassoScene.getNonDeletedElements();
        },
        interactiveCanvas: null,
      } as unknown as App;
      const asyncLasso = new LassoTrail(asyncLassoApp);
      try {
        // 1. Commit ["linkedRect"]
        const mutableIds = [linkedRect.id];
        asyncLasso.selectElementsFromIds(mutableIds);
        flushAsyncState();
        expect(asyncState.selectedElementIds[linkedRect.id]).toBe(true);
        expect(asyncState.showHyperlinkPopup).toBe("info");

        // 2. Queue ["linkedRect", "clippedRect"] then revert to ["linkedRect"] BEFORE React flushes
        asyncLasso.selectElementsFromIds([linkedRect.id, clippedRect.id]);
        asyncLasso.selectElementsFromIds([linkedRect.id]);
        flushAsyncState();
        expect(asyncState.selectedElementIds[linkedRect.id]).toBe(true);
        expect(asyncState.selectedElementIds[clippedRect.id]).toBeUndefined();

        // 3. Dismiss showHyperlinkPopup while keeping selectedElementIds ref identical -> next call restores it
        asyncState = { ...asyncState, showHyperlinkPopup: false };
        asyncLasso.selectElementsFromIds([linkedRect.id]);
        flushAsyncState();
        expect(asyncState.showHyperlinkPopup).toBe("info");
      } finally {
        asyncLasso.endPath();
        asyncLasso.stop();
      }

      // Regression [P1 #2]: NaN strokeWidth must NOT suppress intersection hits in overlap mode
      const nanStrokeRect = {
        ...newElement({
          type: "rectangle",
          x: 700,
          y: 300,
          width: 80,
          height: 60,
          seed: 35_017,
        }),
        strokeWidth: Number.NaN,
      };
      const nanSceneMap = arrayToMap([nanStrokeRect]) as ElementsMap;
      const nanOverlapRes = getLassoSelectedElementIds({
        lassoPath: [
          pointFrom<GlobalPoint>(720, 280),
          pointFrom<GlobalPoint>(740, 280),
          pointFrom<GlobalPoint>(740, 380),
          pointFrom<GlobalPoint>(720, 380),
        ],
        elements: [nanStrokeRect],
        elementsMap: nanSceneMap,
        elementsSegments: new Map(),
        intersectedElements: new Set(),
        enclosedElements: new Set(),
        mode: "overlap",
        lazySegments: true,
      });
      expect(nanOverlapRes.selectedElementIds).toContain(nanStrokeRect.id);

      // Regression [Main Red-Team P1]: thick freedraw (strokeWidth = 4) outer stroke outline
      // extends ~8.5px past its centerline — intersectionTest uses getFreedrawMaxStrokeRadius
      // (and disables pruning if stroke radius is non-finite) so stroke-band hits are never pruned.
      const thickFreedraw = newFreeDrawElement({
        type: "freedraw",
        x: 800,
        y: 300,
        points: [
          pointFrom<LocalPoint>(0, 40),
          pointFrom<LocalPoint>(40, 0),
          pointFrom<LocalPoint>(80, 0),
          pointFrom<LocalPoint>(120, 40),
        ],
        strokeWidth: 4,
        simulatePressure: false,
        seed: 35_018,
      }) as Mutable<NonDeleted<ExcalidrawFreeDrawElement>>;
      thickFreedraw.pressures = [1, 1, 1, 1];
      const thickFdOutline = getFreedrawOutlinePoints(thickFreedraw);
      let peakPt = thickFdOutline[0];
      for (let i = 1; i < thickFdOutline.length; i++) {
        if (thickFdOutline[i][1] < peakPt[1]) {
          peakPt = thickFdOutline[i];
        }
      }
      const peakX = thickFreedraw.x + peakPt[0];
      const minOutlineY = thickFreedraw.y + peakPt[1];
      // Confirm outline extends well beyond raw strokeWidth (4px) above centerline y=300
      expect(thickFreedraw.y - minOutlineY).toBeGreaterThan(
        thickFreedraw.strokeWidth + 2,
      );
      const bandY = minOutlineY + 1.5; // strictly above centerline - strokeWidth, strictly inside outline
      const thickFdMap = arrayToMap([thickFreedraw]) as ElementsMap;

      // Overlap lasso crossing the upper outer stroke band at (peakX, bandY)
      const thickFdOverlap = getLassoSelectedElementIds({
        lassoPath: [
          pointFrom<GlobalPoint>(peakX - 10, 260),
          pointFrom<GlobalPoint>(peakX - 10, 305),
          pointFrom<GlobalPoint>(peakX + 10, bandY),
          pointFrom<GlobalPoint>(peakX + 10, 260),
        ],
        elements: [thickFreedraw],
        elementsMap: thickFdMap,
        elementsSegments: new Map(),
        intersectedElements: new Set(),
        enclosedElements: new Set(),
        mode: "overlap",
        lazySegments: true,
      });
      expect(thickFdOverlap.selectedElementIds).toContain(thickFreedraw.id);

      // Contain mode: concave notch dipping across the upper stroke band -> must NOT be contained
      const thickFdContainNotch = getLassoSelectedElementIds({
        lassoPath: [
          pointFrom<GlobalPoint>(770, 260),
          pointFrom<GlobalPoint>(peakX - 5, 260),
          pointFrom<GlobalPoint>(peakX - 5, 302),
          pointFrom<GlobalPoint>(peakX + 5, 302),
          pointFrom<GlobalPoint>(peakX + 5, 260),
          pointFrom<GlobalPoint>(950, 260),
          pointFrom<GlobalPoint>(950, 360),
          pointFrom<GlobalPoint>(770, 360),
        ],
        elements: [thickFreedraw],
        elementsMap: thickFdMap,
        elementsSegments: new Map(),
        intersectedElements: new Set(),
        enclosedElements: new Set(),
        mode: "contain",
        lazySegments: true,
      });
      expect(thickFdContainNotch.selectedElementIds).not.toContain(
        thickFreedraw.id,
      );
    });

    it("35b: actionStyles.ts (plain/text/bound-arrow/sticky/elbow) + actionAlign & actionDistribute exact predicate & panel parity", () => {
      // 1. actionStyles.ts: copy big-font/arrowhead styles and paste across container+bound text+bound arrow, sticky note, and elbow arrow
      const srcBox = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 100,
        height: 60,
        strokeColor: "#e03131",
        backgroundColor: "#ffc9c9",
        strokeWidth: 4,
        seed: 35_101,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const srcBoxText = newTextElement({
        x: 10,
        y: 10,
        text: "Src",
        fontSize: 36,
        strokeColor: "#1971c2",
        containerId: srcBox.id,
        seed: 35_102,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      srcBox.boundElements = [{ id: srcBoxText.id, type: "text" }];

      const dstBox = newElement({
        type: "rectangle",
        x: 200,
        y: 0,
        width: 60,
        height: 40,
        strokeColor: "#1e1e1e",
        seed: 35_103,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const dstBoxText = newTextElement({
        x: 205,
        y: 10,
        text: "Long bound label text that expands box",
        fontSize: 12,
        strokeColor: "#1e1e1e",
        containerId: dstBox.id,
        seed: 35_104,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      const boundArrow = newArrowElement({
        type: "arrow",
        x: 260,
        y: 20,
        width: 120,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 0)],
        seed: 35_105,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      boundArrow.startBinding = {
        elementId: dstBox.id,
        mode: "orbit",
        fixedPoint: [1, 0.5001],
      };
      dstBox.boundElements = [
        { id: dstBoxText.id, type: "text" },
        { id: boundArrow.id, type: "arrow" },
      ];

      const plainRect = newElement({
        type: "rectangle",
        x: 0,
        y: 200,
        width: 80,
        height: 50,
        strokeColor: "#1e1e1e",
        seed: 35_106,
      });
      const lockedRect = newElement({
        type: "rectangle",
        x: 100,
        y: 200,
        width: 80,
        height: 50,
        strokeColor: "#1e1e1e",
        locked: true,
        seed: 35_107,
      });
      const sticky = newStickyNoteElement({
        type: "stickynote",
        x: 220,
        y: 200,
        width: 140,
        height: 140,
        strokeColor: "#1e1e1e",
        backgroundColor: "#fff3bf",
        seed: 35_108,
      }) as Mutable<NonDeleted<ExcalidrawStickyNoteElement>>;
      const stickyText = newTextElement({
        x: 230,
        y: 210,
        text: "Sticky",
        fontSize: 16,
        strokeColor: "#1e1e1e",
        containerId: sticky.id,
        seed: 35_109,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      sticky.boundElements = [{ id: stickyText.id, type: "text" }];

      const styleScene = new Scene(
        syncInvalidIndices([
          srcBox,
          srcBoxText,
          dstBox,
          dstBoxText,
          boundArrow,
          plainRect,
          lockedRect,
          sticky,
          stickyText,
        ]),
      );
      const styleApp = createMockApp(createAppState(), styleScene);
      const allStyleEls = styleScene.getElementsIncludingDeleted();

      actionCopyStyles.perform(
        allStyleEls,
        createAppState({ selectedElementIds: { [srcBox.id]: true } }),
        null,
        styleApp,
      );

      // All-locked selection returns false
      expect(
        actionPasteStyles.perform(
          allStyleEls,
          createAppState({ selectedElementIds: { [lockedRect.id]: true } }),
          null,
          styleApp,
        ),
      ).toBe(false);

      // Plain rect paste (skips Pass 2/3/4 heavy Maps while syncing style)
      const plainPasteRes = actionPasteStyles.perform(
        allStyleEls,
        createAppState({ selectedElementIds: { [plainRect.id]: true } }),
        null,
        styleApp,
      );
      expect(plainPasteRes).not.toBe(false);
      if (
        plainPasteRes &&
        !("then" in plainPasteRes) &&
        plainPasteRes.elements
      ) {
        const pastedPlain = plainPasteRes.elements.find(
          (e) => e.id === plainRect.id,
        )!;
        expect(pastedPlain.strokeColor).toBe("#e03131");
        expect(pastedPlain.backgroundColor).toBe("#ffc9c9");
      }

      // Container + bound text paste grows dstBox & re-routes boundArrow WITHOUT mutating live boundArrow
      const origArrowVersion = boundArrow.version;
      const origArrowX = boundArrow.x;
      const boxPasteRes = actionPasteStyles.perform(
        allStyleEls,
        createAppState({ selectedElementIds: { [dstBox.id]: true } }),
        null,
        styleApp,
      );
      expect(boxPasteRes).not.toBe(false);
      if (boxPasteRes && !("then" in boxPasteRes) && boxPasteRes.elements) {
        const updatedBox = boxPasteRes.elements.find(
          (e) => e.id === dstBox.id,
        )!;
        const updatedArrow = boxPasteRes.elements.find(
          (e) => e.id === boundArrow.id,
        )!;
        expect(updatedBox.height).toBeGreaterThan(dstBox.height);
        expect(updatedArrow).not.toBe(boundArrow);
        expect(boundArrow.version).toBe(origArrowVersion);
        expect(boundArrow.x).toBe(origArrowX);
      }

      // Sticky note paste triggers ink sync & relayout cleanly
      const stickyPasteRes = actionPasteStyles.perform(
        allStyleEls,
        createAppState({ selectedElementIds: { [sticky.id]: true } }),
        null,
        styleApp,
      );
      expect(stickyPasteRes).not.toBe(false);
      if (
        stickyPasteRes &&
        !("then" in stickyPasteRes) &&
        stickyPasteRes.elements
      ) {
        const updatedSticky = stickyPasteRes.elements.find(
          (e) => e.id === sticky.id,
        )!;
        const updatedStickyText = stickyPasteRes.elements.find(
          (e) => e.id === stickyText.id,
        )!;
        expect(updatedSticky.strokeColor).toBe(updatedStickyText.strokeColor);
      }

      // 2. actionAlign & actionDistribute exact predicate parity vs getSelectedElementsByGroup oracle
      const a1 = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 40,
        height: 40,
        groupIds: ["g-inner-a" as GroupId, "g-outer" as GroupId],
        seed: 35_120,
      });
      const a2 = newElement({
        type: "rectangle",
        x: 60,
        y: 0,
        width: 40,
        height: 40,
        groupIds: ["g-inner-a" as GroupId, "g-outer" as GroupId],
        seed: 35_121,
      });
      const a3 = newElement({
        type: "rectangle",
        x: 120,
        y: 0,
        width: 40,
        height: 40,
        groupIds: ["g-outer" as GroupId],
        seed: 35_122,
      });
      const b1 = newElement({
        type: "rectangle",
        x: 200,
        y: 0,
        width: 40,
        height: 40,
        seed: 35_123,
      });
      const b2 = newElement({
        type: "rectangle",
        x: 260,
        y: 0,
        width: 40,
        height: 40,
        seed: 35_124,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const b2LockedText = newTextElement({
        x: 265,
        y: 10,
        text: "Lock",
        containerId: b2.id,
        locked: true,
        seed: 35_125,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      b2.boundElements = [{ id: b2LockedText.id, type: "text" }];
      const fr = newFrameElement({
        x: 350,
        y: 0,
        width: 100,
        height: 100,
        seed: 35_126,
      });

      const alignScene = new Scene(
        syncInvalidIndices([a1, a2, a3, b1, b2, b2LockedText, fr]),
      );
      const alignMap = alignScene.getNonDeletedElementsMap();

      const cases: Array<{
        state: AppState;
        expectAlign: boolean;
        expectDist: boolean;
      }> = [
        // Single selected outer group containing 1 inner group (a1,a2) + 1 loose member (a3) -> 2 buckets (align true, dist false)
        {
          state: createAppState({
            selectedElementIds: { [a1.id]: true, [a2.id]: true, [a3.id]: true },
            selectedGroupIds: { "g-outer": true },
          }),
          expectAlign: true,
          expectDist: false,
        },
        // Single selected inner group containing 2 elements (a1, a2) -> 2 buckets (align true, dist false)
        {
          state: createAppState({
            selectedElementIds: { [a1.id]: true, [a2.id]: true },
            selectedGroupIds: { "g-inner-a": true },
          }),
          expectAlign: true,
          expectDist: false,
        },
        // Outer group (1 bucket) + b1 (1 bucket) -> 2 buckets (align true, dist false)
        {
          state: createAppState({
            selectedElementIds: {
              [a1.id]: true,
              [a2.id]: true,
              [a3.id]: true,
              [b1.id]: true,
            },
            selectedGroupIds: { "g-outer": true },
          }),
          expectAlign: true,
          expectDist: false,
        },
        // 3 ungrouped/inner items while editing g-outer -> 3 buckets (both true)
        {
          state: createAppState({
            selectedElementIds: { [a1.id]: true, [a3.id]: true, [b1.id]: true },
          }),
          expectAlign: true,
          expectDist: true,
        },
        // Container b2 with locked bound text blocks both align & distribute
        {
          state: createAppState({
            selectedElementIds: { [a1.id]: true, [a3.id]: true, [b2.id]: true },
          }),
          expectAlign: false,
          expectDist: false,
        },
        // Frame in selection blocks both
        {
          state: createAppState({
            selectedElementIds: { [a1.id]: true, [b1.id]: true, [fr.id]: true },
          }),
          expectAlign: false,
          expectDist: false,
        },
      ];

      for (const tc of cases) {
        const mockApp = createMockApp(tc.state, alignScene);
        const sel = alignScene.getSelectedElements(tc.state);
        const oracleBuckets = getSelectedElementsByGroup(
          sel,
          alignMap,
          tc.state,
        ).length;
        const oracleHasFrame = sel.some(isFrameLikeElement);
        const oracleHasLocked = alignScene
          .getSelectedElements({
            selectedElementIds: tc.state.selectedElementIds,
            includeBoundTextElement: true,
            includeElementsInFrames: true,
          })
          .some((el) => el.locked);

        expect(alignActionsPredicate(tc.state, mockApp)).toBe(tc.expectAlign);
        expect(alignActionsPredicate(tc.state, mockApp)).toBe(
          !oracleHasFrame && !oracleHasLocked && oracleBuckets > 1,
        );
        expect(distributeActionsPredicate(tc.state, mockApp)).toBe(
          tc.expectDist,
        );
        expect(distributeActionsPredicate(tc.state, mockApp)).toBe(
          !oracleHasFrame && !oracleHasLocked && oracleBuckets > 2,
        );
      }

      // PanelComponent visibility works on both live scene array and non-scene copy
      const sel3State = cases[3].state;
      const sel3App = createMockApp(sel3State, alignScene);
      const AlignPanel = actionAlignTop.PanelComponent!;
      const DistPanel = distributeHorizontally.PanelComponent!;
      const alignNode = AlignPanel({
        elements: alignScene.getElementsIncludingDeleted(),
        appState: sel3State,
        appProps: sel3App.props,
        updateData: () => {},
        app: sel3App,
        renderAction: () => null,
      }) as { props?: { hidden?: boolean; visible?: boolean } } | null;
      const distNode = DistPanel({
        elements: [...alignScene.getElementsIncludingDeleted()],
        appState: sel3State,
        appProps: sel3App.props,
        updateData: () => {},
        app: sel3App,
        renderAction: () => null,
      }) as { props?: { hidden?: boolean; visible?: boolean } } | null;
      expect(alignNode?.props?.hidden).toBe(false);
      expect(alignNode?.props?.visible).toBe(true);
      expect(distNode?.props?.hidden).toBe(false);
      expect(distNode?.props?.visible).toBe(true);
    });
  });

  describe("Suite 36: Phase-3 Perf Shot #17 invariants (actionFrame, addElementsToFrame, actionElementLock, SearchMenu & actionHistory)", () => {
    it("36a: actionFrame.ts + frame.ts addElementsToFrame + actionElementLock.ts edge parity", () => {
      // 1. actionFrame.ts: getFrameToUnwrap, locked child & locked bound text (#94), selectAll, unwrap, wrapInFrame w/ grouped overlaps
      const openFrame = newFrameElement({
        x: 0,
        y: 0,
        width: 240,
        height: 180,
        name: "OpenF",
        seed: 36_001,
      });
      const child1 = newElement({
        type: "rectangle",
        x: 20,
        y: 20,
        width: 60,
        height: 40,
        frameId: openFrame.id,
        seed: 36_002,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const child1Text = newTextElement({
        x: 30,
        y: 30,
        text: "C1",
        containerId: child1.id,
        frameId: openFrame.id,
        seed: 36_003,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      child1.boundElements = [{ id: child1Text.id, type: "text" }];
      const child2 = newElement({
        type: "rectangle",
        x: 110,
        y: 20,
        width: 60,
        height: 40,
        frameId: openFrame.id,
        seed: 36_004,
      });

      const lockedChildFrame = newFrameElement({
        x: 300,
        y: 0,
        width: 200,
        height: 160,
        name: "LockedChildF",
        seed: 36_005,
      });
      const boxWithLockedText = newElement({
        type: "rectangle",
        x: 320,
        y: 20,
        width: 80,
        height: 50,
        frameId: lockedChildFrame.id,
        seed: 36_006,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const lockedChildText = newTextElement({
        x: 330,
        y: 30,
        text: "Locked",
        containerId: boxWithLockedText.id,
        frameId: lockedChildFrame.id,
        locked: true,
        seed: 36_007,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      boxWithLockedText.boundElements = [
        { id: lockedChildText.id, type: "text" },
      ];

      // Deselected group overlapping wrap region (1 member inside selectionBounds, 1 outside -> whole group pulled in once!)
      const wrapAnchorA = newElement({
        type: "rectangle",
        x: 600,
        y: 0,
        width: 40,
        height: 40,
        seed: 36_008,
      });
      const wrapAnchorB = newElement({
        type: "rectangle",
        x: 820,
        y: 160,
        width: 40,
        height: 40,
        seed: 36_009,
      });
      const grpMember1 = newElement({
        type: "rectangle",
        x: 660,
        y: 40,
        width: 40,
        height: 40,
        groupIds: ["s36-wrap-grp" as GroupId],
        seed: 36_010,
      });
      const grpMember2 = newElement({
        type: "rectangle",
        x: 720,
        y: 40,
        width: 40,
        height: 40,
        groupIds: ["s36-wrap-grp" as GroupId],
        seed: 36_011,
      });

      const frameScene = new Scene(
        syncInvalidIndices([
          openFrame,
          child1,
          child1Text,
          child2,
          lockedChildFrame,
          boxWithLockedText,
          lockedChildText,
          wrapAnchorA,
          wrapAnchorB,
          grpMember1,
          grpMember2,
        ]),
      );
      const frameMap = frameScene.getNonDeletedElementsMap();
      const frameApp = createMockApp(createAppState(), frameScene);

      // getFrameToUnwrap edge checks
      expect(
        getFrameToUnwrap([openFrame, lockedChildFrame], frameMap),
      ).toBeNull();
      expect(getFrameToUnwrap([child1], frameMap)).toBeNull(); // partial children
      expect(getFrameToUnwrap([child1, wrapAnchorA], frameMap)).toBeNull(); // mixed outside
      expect(getFrameToUnwrap([child1, child2], frameMap)).toBe(openFrame); // all non-bound children
      expect(getFrameToUnwrap([openFrame, child1], frameMap)).toBe(openFrame); // frame + subset
      expect(getFrameToUnwrap([lockedChildFrame], frameMap)).toBeNull(); // #94 locked bound text blocks unwrap!
      expect(getFrameToUnwrap([boxWithLockedText], frameMap)).toBeNull();

      // actionRemoveAllElementsFromFrame predicate blocks frame with locked bound text child (#94)
      expect(
        actionRemoveAllElementsFromFrame.predicate!(
          frameScene.getElementsIncludingDeleted(),
          createAppState({
            selectedElementIds: { [lockedChildFrame.id]: true },
          }),
          frameApp.props,
          frameApp,
        ),
      ).toBe(false);
      expect(
        actionRemoveAllElementsFromFrame.predicate!(
          frameScene.getElementsIncludingDeleted(),
          createAppState({ selectedElementIds: { [openFrame.id]: true } }),
          frameApp.props,
          frameApp,
        ),
      ).toBe(true);

      // actionSelectAllElementsInFrame selects unlocked non-bound children
      const selectAllRes = actionSelectAllElementsInFrame.perform(
        frameScene.getElementsIncludingDeleted(),
        createAppState({ selectedElementIds: { [openFrame.id]: true } }),
        null,
        frameApp,
      );
      expect(selectAllRes).not.toBe(false);
      if (selectAllRes && !("then" in selectAllRes) && selectAllRes.appState) {
        expect(selectAllRes.appState.selectedElementIds?.[child1.id]).toBe(
          true,
        );
        expect(selectAllRes.appState.selectedElementIds?.[child2.id]).toBe(
          true,
        );
        expect(
          selectAllRes.appState.selectedElementIds?.[child1Text.id],
        ).toBeUndefined();
      }

      // wrapInFrame pulls in whole group deduplicated + maintains valid fractional indices
      const wrapRes = wrapInFrame(
        frameScene.getElementsIncludingDeleted(),
        createAppState({
          selectedElementIds: {
            [wrapAnchorA.id]: true,
            [wrapAnchorB.id]: true,
          },
        }),
        [wrapAnchorA, wrapAnchorB],
        frameApp,
      );
      expect(wrapRes).not.toBe(false);
      if (wrapRes && !("then" in wrapRes) && wrapRes.elements) {
        const newFrame = wrapRes.elements.find(
          (e) =>
            isFrameLikeElement(e) &&
            e.id !== openFrame.id &&
            e.id !== lockedChildFrame.id,
        )!;
        expect(newFrame).toBeDefined();
        expect(wrapAnchorA.frameId).toBe(newFrame.id);
        expect(wrapAnchorB.frameId).toBe(newFrame.id);
        expect(grpMember1.frameId).toBe(newFrame.id);
        expect(grpMember2.frameId).toBe(newFrame.id);
        expect(() =>
          validateFractionalIndices(wrapRes.elements!, {
            shouldThrow: true,
            includeBoundTextValidation: false,
          }),
        ).not.toThrow();
      }

      // unwrapFrame deletes openFrame and keeps children selected
      const unwrapRes = unwrapFrame(
        frameScene.getElementsIncludingDeleted(),
        createAppState({ selectedElementIds: { [openFrame.id]: true } }),
        openFrame,
        frameApp,
      );
      expect(unwrapRes).not.toBe(false);
      expect(openFrame.isDeleted).toBe(true);
      expect(child1.frameId).toBeNull();
      expect(child2.frameId).toBeNull();

      // actionWrapSelectionInFrame predicate works on live scene and detached array
      expect(
        actionWrapSelectionInFrame.predicate!(
          frameScene.getElementsIncludingDeleted(),
          createAppState({ selectedElementIds: { [child1.id]: true } }),
          frameApp.props,
          frameApp,
        ),
      ).toBe(true);

      // addElementsToFrame works on Map input too
      const standaloneFrame = newFrameElement({
        x: 0,
        y: 500,
        width: 200,
        height: 200,
        seed: 36_012,
      });
      const looseBox = newElement({
        type: "rectangle",
        x: 20,
        y: 520,
        width: 40,
        height: 40,
        seed: 36_013,
      });
      const mapInput = arrayToMap(
        syncInvalidIndices([looseBox, standaloneFrame]),
      );
      const mapOut = addElementsToFrame(mapInput, [looseBox], standaloneFrame);
      expect(mapOut instanceof Map).toBe(true);
      expect(mapOut.get(looseBox.id)?.frameId).toBe(standaloneFrame.id);

      // 2. actionElementLock.ts: locked frame child guard (#95a), multi-lock/unlock group cleanup, frame lock & unlockAll
      const lockFrame = newFrameElement({
        x: 0,
        y: 0,
        width: 200,
        height: 200,
        locked: true,
        seed: 36_020,
      });
      const lockFrameChild = newElement({
        type: "rectangle",
        x: 20,
        y: 20,
        width: 50,
        height: 40,
        frameId: lockFrame.id,
        locked: true,
        seed: 36_021,
      });
      const u1 = newElement({
        type: "rectangle",
        x: 300,
        y: 0,
        width: 50,
        height: 40,
        seed: 36_022,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const u1Text = newTextElement({
        x: 310,
        y: 10,
        text: "U1",
        containerId: u1.id,
        seed: 36_023,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      u1.boundElements = [{ id: u1Text.id, type: "text" }];
      const u2 = newElement({
        type: "rectangle",
        x: 400,
        y: 0,
        width: 50,
        height: 40,
        seed: 36_024,
      });
      const keptLockGrpEl = newElement({
        type: "rectangle",
        x: 500,
        y: 0,
        width: 50,
        height: 40,
        locked: true,
        groupIds: ["keep-lock-grp" as GroupId],
        seed: 36_025,
      });
      const deletedLocked = {
        ...newElement({
          type: "rectangle",
          x: 600,
          y: 0,
          width: 40,
          height: 40,
          locked: true,
          seed: 36_026,
        }),
        isDeleted: true,
      };

      const lockScene = new Scene(
        syncInvalidIndices([
          lockFrame,
          lockFrameChild,
          u1,
          u1Text,
          u2,
          keptLockGrpEl,
          deletedLocked,
        ]),
      );
      const lockApp = createMockApp(createAppState(), lockScene);

      // Cannot unlock locked child when its locked frame is NOT selected (#95a)
      expect(
        actionToggleElementLock.predicate!(
          lockScene.getElementsIncludingDeleted(),
          createAppState({ selectedElementIds: { [lockFrameChild.id]: true } }),
          lockApp.props,
          lockApp,
        ),
      ).toBe(false);
      // CAN unlock when both locked frame and child are selected
      expect(
        actionToggleElementLock.predicate!(
          lockScene.getElementsIncludingDeleted(),
          createAppState({
            selectedElementIds: {
              [lockFrame.id]: true,
              [lockFrameChild.id]: true,
            },
          }),
          lockApp.props,
          lockApp,
        ),
      ).toBe(true);

      // Lock u1 + u2 (non-frame fast path) -> locks u1, u1Text, u2 & adds temporary lock group
      const lockTwoState = createAppState({
        selectedElementIds: { [u1.id]: true, [u2.id]: true },
        lockedMultiSelections: { "keep-lock-grp": true },
      });
      const lockTwoRes = actionToggleElementLock.perform(
        lockScene.getElementsIncludingDeleted(),
        lockTwoState,
        null,
        lockApp,
      );
      expect(lockTwoRes).not.toBe(false);
      if (
        lockTwoRes &&
        !("then" in lockTwoRes) &&
        lockTwoRes.elements &&
        lockTwoRes.appState
      ) {
        const lockedU1 = lockTwoRes.elements.find((e) => e.id === u1.id)!;
        const lockedU1Text = lockTwoRes.elements.find(
          (e) => e.id === u1Text.id,
        )!;
        const lockedU2 = lockTwoRes.elements.find((e) => e.id === u2.id)!;
        expect(lockedU1.locked).toBe(true);
        expect(lockedU1Text.locked).toBe(true);
        expect(lockedU2.locked).toBe(true);
        const tempGroupId = lockTwoRes.appState.activeLockedId!;
        expect(lockTwoRes.appState.lockedMultiSelections?.[tempGroupId]).toBe(
          true,
        );

        // Unlock u1 + u2 -> removes tempGroupId from lockedMultiSelections while preserving "keep-lock-grp"!
        lockScene.replaceAllElements(lockTwoRes.elements);
        const unlockTwoRes = actionToggleElementLock.perform(
          lockScene.getElementsIncludingDeleted(),
          createAppState({
            selectedElementIds: { [u1.id]: true, [u2.id]: true },
            lockedMultiSelections: lockTwoRes.appState.lockedMultiSelections,
          }),
          null,
          lockApp,
        );
        expect(unlockTwoRes).not.toBe(false);
        if (
          unlockTwoRes &&
          !("then" in unlockTwoRes) &&
          unlockTwoRes.elements &&
          unlockTwoRes.appState
        ) {
          expect(
            unlockTwoRes.elements.find((e) => e.id === u1.id)!.locked,
          ).toBe(false);
          expect(
            unlockTwoRes.elements.find((e) => e.id === u1Text.id)!.locked,
          ).toBe(false);
          expect(
            unlockTwoRes.appState.lockedMultiSelections?.[tempGroupId],
          ).toBeUndefined();
          expect(
            unlockTwoRes.appState.lockedMultiSelections?.["keep-lock-grp"],
          ).toBe(true);
          expect(unlockTwoRes.appState.selectedElementIds?.[u1.id]).toBe(true);
          expect(unlockTwoRes.appState.selectedElementIds?.[u2.id]).toBe(true);
        }
      }

      // actionUnlockAllElements predicate (2-arg compat & 4-arg) + perform unlocks all non-deleted locked elements & skips deletedLocked
      expect(
        actionUnlockAllElements.predicate!(
          lockScene.getElementsIncludingDeleted(),
          createAppState(),
          lockApp.props,
          lockApp,
        ),
      ).toBe(true);
      const unlockAllRes = actionUnlockAllElements.perform(
        lockScene.getElementsIncludingDeleted(),
        createAppState({ lockedMultiSelections: { "keep-lock-grp": true } }),
      );
      expect(unlockAllRes).not.toBe(false);
      if (
        unlockAllRes &&
        !("then" in unlockAllRes) &&
        unlockAllRes.elements &&
        unlockAllRes.appState
      ) {
        expect(
          unlockAllRes.elements.find((e) => e.id === lockFrame.id)!.locked,
        ).toBe(false);
        expect(
          unlockAllRes.elements.find((e) => e.id === keptLockGrpEl.id)!.locked,
        ).toBe(false);
        expect(
          unlockAllRes.elements.find((e) => e.id === keptLockGrpEl.id)!
            .groupIds,
        ).toEqual([]);
        // Deleted locked element stays untouched
        expect(
          unlockAllRes.elements.find((e) => e.id === deletedLocked.id)!.locked,
        ).toBe(true);
        expect(unlockAllRes.appState.lockedMultiSelections).toEqual({});
      }

      // Red-team regressions:
      // 1) addElementsToFrame with cloned element ref (no duplicate IDs) & [boundText, container] ordering
      const rtFrame = newFrameElement({
        x: 0,
        y: 0,
        width: 300,
        height: 200,
        seed: 36_050,
      });
      const rtCont = newElement({
        type: "rectangle",
        x: 30,
        y: 30,
        width: 100,
        height: 60,
        seed: 36_051,
      });
      const rtBoundText = newTextElement({
        x: 40,
        y: 45,
        text: "rt",
        originalText: "rt",
        containerId: rtCont.id,
        seed: 36_052,
      });
      (rtCont as Mutable<ExcalidrawElement>).boundElements = [
        { id: rtBoundText.id, type: "text" },
      ];
      const rtSynced = syncInvalidIndices([rtFrame, rtCont, rtBoundText]);
      const rtClonedCont = { ...rtCont };
      const rtReordered = addElementsToFrame(
        rtSynced,
        [rtBoundText, rtClonedCont],
        rtFrame,
      );
      const rtIds = rtReordered.map((e) => e.id);
      expect(new Set(rtIds).size).toBe(rtIds.length);
      expect(rtIds.indexOf(rtCont.id)).toBeLessThan(
        rtIds.indexOf(rtBoundText.id),
      );
      expect(() =>
        validateFractionalIndices(rtReordered, {
          shouldThrow: true,
          includeBoundTextValidation: true,
        }),
      ).not.toThrow();

      // 2) actionElementLock: stale container (boundElements: null) + "toString" prototype groupId preservation
      const staleCont = newElement({
        type: "rectangle",
        x: 10,
        y: 10,
        width: 100,
        height: 60,
        groupIds: ["toString"],
        seed: 36_060,
      });
      const staleText = newTextElement({
        x: 20,
        y: 25,
        text: "stale",
        originalText: "stale",
        containerId: staleCont.id,
        groupIds: ["toString"],
        seed: 36_061,
      });
      const stalePeer = newElement({
        type: "rectangle",
        x: 200,
        y: 10,
        width: 80,
        height: 50,
        groupIds: ["toString"],
        seed: 36_062,
      });
      const staleScene = new Scene(
        syncInvalidIndices([staleCont, staleText, stalePeer]),
      );
      const staleApp = {
        scene: staleScene,
        state: createAppState(),
        props: {} as AppClassProperties["props"],
      } as unknown as AppClassProperties;
      const staleLockRes = actionToggleElementLock.perform(
        staleScene.getElementsIncludingDeleted(),
        createAppState({
          selectedElementIds: { [staleCont.id]: true, [stalePeer.id]: true },
        }),
        null,
        staleApp,
      );
      expect(staleLockRes).not.toBe(false);
      if (
        staleLockRes &&
        !("then" in staleLockRes) &&
        staleLockRes.elements &&
        staleLockRes.appState
      ) {
        expect(
          staleLockRes.elements.find((e) => e.id === staleCont.id)!.locked,
        ).toBe(true);
        expect(
          staleLockRes.elements.find((e) => e.id === staleText.id)!.locked,
        ).toBe(true);
        staleScene.replaceAllElements(staleLockRes.elements);
        const staleUnlockRes = actionToggleElementLock.perform(
          staleScene.getElementsIncludingDeleted(),
          createAppState({
            selectedElementIds: { [staleCont.id]: true, [stalePeer.id]: true },
            lockedMultiSelections: {
              ...staleLockRes.appState.lockedMultiSelections,
              "keep-other": true,
            },
          }),
          null,
          staleApp,
        );
        expect(staleUnlockRes).not.toBe(false);
        if (
          staleUnlockRes &&
          !("then" in staleUnlockRes) &&
          staleUnlockRes.elements
        ) {
          const uCont = staleUnlockRes.elements.find(
            (e) => e.id === staleCont.id,
          )!;
          const uText = staleUnlockRes.elements.find(
            (e) => e.id === staleText.id,
          )!;
          expect(uCont.locked).toBe(false);
          expect(uText.locked).toBe(false);
          expect(uCont.groupIds).toContain("toString");
          expect(uText.groupIds).toContain("toString");
        }
        // Also verify actionUnlockAllElements preserves "toString" when lockedMultiSelections is non-empty
        const staleUnlockAllRes = actionUnlockAllElements.perform(
          staleScene.getElementsIncludingDeleted(),
          createAppState({
            lockedMultiSelections: {
              ...staleLockRes.appState.lockedMultiSelections,
              "keep-other": true,
            },
          }),
        );
        expect(staleUnlockAllRes).not.toBe(false);
        if (
          staleUnlockAllRes &&
          !("then" in staleUnlockAllRes) &&
          staleUnlockAllRes.elements
        ) {
          expect(
            staleUnlockAllRes.elements.find((e) => e.id === staleCont.id)!
              .groupIds,
          ).toContain("toString");
        }
      }
    });

    it("36b: SearchMenu executeSearch (ordering, multiline/aligned/regex-escaped/focus) + actionHistory Undo/Redo map reuse", () => {
      // 1. SearchMenu.tsx: executeSearch edge cases
      const fLow = newFrameElement({
        x: 0,
        y: 300,
        width: 200,
        height: 150,
        name: "Alpha [a+b] Frame",
        seed: 36_101,
      });
      const fHigh = newFrameElement({
        x: 0,
        y: 50,
        width: 200,
        height: 150,
        name: "Beta [A+B] Frame",
        seed: 36_102,
      });
      const tMulti = newTextElement({
        x: 100,
        y: 120,
        text: "[a+b] first [a+b]\nsecond line\nthird [A+B] end",
        originalText: "[a+b] first [a+b]\nsecond line\nthird [A+B] end",
        textAlign: "center",
        fontSize: 20,
        seed: 36_103,
      });
      const tLowerY = newTextElement({
        x: 100,
        y: 20,
        text: "top [a+b]",
        originalText: "top [a+b]",
        textAlign: "right",
        fontSize: 20,
        seed: 36_104,
      });

      const searchScene = new Scene(
        syncInvalidIndices([fLow, fHigh, tMulti, tLowerY]),
      );
      const searchApp = {
        scene: searchScene,
        state: createAppState(),
        visibleElements: [tMulti, fLow],
      } as unknown as AppClassProperties;

      // Empty query -> [], null
      let lastItems: unknown[] = ["sentinel"];
      let lastFocus: number | null = 99;
      executeSearch("" as SearchQuery, searchApp, (items, focus) => {
        lastItems = items;
        lastFocus = focus;
      });
      expect(lastItems).toEqual([]);
      expect(lastFocus).toBeNull();

      // Miss query -> [], null
      executeSearch(
        "no_such_substring" as SearchQuery,
        searchApp,
        (items, focus) => {
          lastItems = items;
          lastFocus = focus;
        },
      );
      expect(lastItems).toEqual([]);
      expect(lastFocus).toBeNull();

      // Regex-special query "[a+b]": frames first (y-sorted: fHigh then fLow), then texts (y-sorted: tLowerY then tMulti x3)
      executeSearch("[a+b]" as SearchQuery, searchApp, (items, focus) => {
        expect(items.map((m) => m.element.id)).toEqual([
          fHigh.id,
          fLow.id,
          tLowerY.id,
          tMulti.id,
          tMulti.id,
          tMulti.id,
        ]);
        // First visible element in matchItems is fLow (index 1, since fHigh is not in visibleElements)
        expect(focus).toBe(1);
        // Line 0 col 0 match and Line 0 second match on tMulti have identical offsetY, increasing offsetX
        expect(items[3].matchedLines[0].offsetY).toBe(0);
        expect(items[4].matchedLines[0].offsetY).toBe(0);
        expect(items[4].matchedLines[0].offsetX).toBeGreaterThan(
          items[3].matchedLines[0].offsetX,
        );
        // Line 2 match on tMulti has strictly larger offsetY than line 0
        expect(items[5].matchedLines[0].offsetY).toBeGreaterThan(0);
        // Identical width for same-case / cached word metrics
        expect(items[3].matchedLines[0].width).toBe(
          items[4].matchedLines[0].width,
        );
      });

      // 2. actionHistory.tsx: Undo & Redo reuse SceneElementsMap without mutating it & preserve gesture guards
      const hRect = newElement({
        type: "rectangle",
        x: 10,
        y: 20,
        width: 80,
        height: 50,
        seed: 36_110,
      });
      const hPeer = newElement({
        type: "rectangle",
        x: 200,
        y: 20,
        width: 80,
        height: 50,
        seed: 36_111,
      });
      const syncedH = syncInvalidIndices([hRect, hPeer]);
      const histScene = new Scene(syncedH);
      const histState = createAppState();
      let pendingDrawShape = false;
      const histApp = {
        scene: histScene,
        state: histState,
        flowchart: { isCreatingChart: false },
        drawShape: { hasPendingGesture: () => pendingDrawShape },
      } as unknown as AppClassProperties;
      const store = new Store(histApp as unknown as App);
      const history = new History(store);

      const movedHRect = newElementWith(syncedH[0], { x: 444 });
      const afterEls = [movedHRect, syncedH[1]];
      const snap0 = arrayToMap(syncedH) as SceneElementsMap;
      const snap1 = arrayToMap(afterEls) as SceneElementsMap;
      store.snapshot = StoreSnapshot.create(snap1, histState);
      history.record(
        StoreDelta.create(
          ElementsDelta.calculate(snap0, snap1),
          AppStateDelta.empty(),
        ),
      );
      histScene.replaceAllElements(afterEls);

      const undoAction = createUndoAction(history);
      const redoAction = createRedoAction(history);

      // Gesture guard: pending drawShape gesture blocks undo without popping stack
      pendingDrawShape = true;
      const blockedUndo = undoAction.perform(
        histScene.getElementsIncludingDeleted(),
        histState,
        null,
        histApp,
      );
      expect(
        blockedUndo && !("then" in blockedUndo) && blockedUndo.elements,
      ).toBeUndefined();
      expect(history.isUndoStackEmpty).toBe(false);
      pendingDrawShape = false;

      // Live scene map reuse on Undo does NOT mutate live scene map in place
      const liveMapBefore = histScene.getElementsMapIncludingDeleted();
      const liveRectBefore = liveMapBefore.get(hRect.id)!;
      const undoRes = undoAction.perform(
        histScene.getElementsIncludingDeleted(),
        histState,
        null,
        histApp,
      );
      expect(undoRes && !("then" in undoRes) && undoRes.elements).toBeDefined();
      if (undoRes && !("then" in undoRes) && undoRes.elements) {
        expect(undoRes.elements.find((e) => e.id === hRect.id)!.x).toBe(10);
        // Live scene map entry was not mutated in place
        expect(liveMapBefore.get(hRect.id)).toBe(liveRectBefore);
        expect(liveMapBefore.get(hRect.id)!.x).toBe(444);
        histScene.replaceAllElements(undoRes.elements);
      }

      // Detached array fallback on Redo works identically
      const redoRes = redoAction.perform(
        [...histScene.getElementsIncludingDeleted()],
        histState,
        null,
        histApp,
      );
      expect(redoRes && !("then" in redoRes) && redoRes.elements).toBeDefined();
      if (redoRes && !("then" in redoRes) && redoRes.elements) {
        expect(redoRes.elements.find((e) => e.id === hRect.id)!.x).toBe(444);
      }
    });

    it("36c: World-space rectanguloid side distance & collision preserve 0-ULP exact boundary parity", () => {
      const rect1 = newElement({
        type: "rectangle",
        x: -100,
        y: -50,
        width: 100,
        height: 100,
        roundness: null,
        seed: 36_201,
      });
      const map = arrayToMap([rect1]);
      const edgeFocus = pointFrom<GlobalPoint>(0, -50 + 100 * 0.5001);

      // Must be exact 0 (not 7.1e-15) so `threshold: 0` outline hit stays true
      expect(distanceToElement(rect1, map, edgeFocus)).toBe(0);
      expect(
        hitElementItself({
          point: edgeFocus,
          element: rect1,
          elementsMap: map,
          threshold: 0,
          overrideShouldTestInside: true,
        }),
      ).toBe(true);

      // Right-edge intersection with offset=6 must produce exact integer x === 6
      const hits = intersectElementWithLineSegment(
        rect1,
        map,
        lineSegment<GlobalPoint>(
          edgeFocus,
          pointFrom<GlobalPoint>(100, edgeFocus[1]),
        ),
        6,
      );
      expect(hits.length).toBeGreaterThan(0);
      expect(hits[0][0]).toBe(6);
      expect(Number.isInteger(hits[0][0])).toBe(true);

      // Huge finite offset (overflow guard) must fall back safely without throwing
      expect(() =>
        intersectElementWithLineSegment(
          rect1,
          map,
          lineSegment<GlobalPoint>(
            pointFrom<GlobalPoint>(0, 0),
            pointFrom<GlobalPoint>(10, 0),
          ),
          1e308,
        ),
      ).not.toThrow();
    });
  });

  describe("Suite 37: Phase-3 Shot #18 Edge Cases (Stats Closure/AtomicUnits/DragInput + Cached LockedBoundContainerIds + Delete/Duplicate/ZIndex/Predicates)", () => {
    it("37a: Stats buildStatsOriginalElementsMap relational closure, getAtomicUnits order, multi-frame moveElementsWithBindings & DragInput lazy snapshot", async () => {
      // 1. buildStatsOriginalElementsMap: minimal relational closure + isolated deep copies
      const frame = newFrameElement({
        x: 0,
        y: 0,
        width: 400,
        height: 300,
        seed: 37_001,
      });
      const childRect = newElement({
        type: "rectangle",
        x: 30,
        y: 30,
        width: 100,
        height: 60,
        frameId: frame.id,
        seed: 37_002,
      });
      // Bound text of framed container with frameId: null (must still be included!)
      const childLabel = newTextElement({
        x: 40,
        y: 45,
        text: "child-label",
        originalText: "child-label",
        containerId: childRect.id,
        frameId: null,
        seed: 37_003,
      });
      const extTarget = newElement({
        type: "rectangle",
        x: 500,
        y: 30,
        width: 80,
        height: 50,
        seed: 37_004,
      });
      const boundArrow = newArrowElement({
        type: "arrow",
        x: 130,
        y: 60,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(370, 0)],
        seed: 37_005,
      });
      (boundArrow as Mutable<ExcalidrawArrowElement>).startBinding = {
        elementId: childRect.id,
        fixedPoint: [1, 0.5],
        mode: "orbit",
      };
      (boundArrow as Mutable<ExcalidrawArrowElement>).endBinding = {
        elementId: extTarget.id,
        fixedPoint: [0, 0.5],
        mode: "orbit",
      };
      const arrowLabel = newTextElement({
        x: 250,
        y: 45,
        text: "edge",
        originalText: "edge",
        containerId: boundArrow.id,
        seed: 37_006,
      });
      (childRect as Mutable<ExcalidrawElement>).boundElements = [
        { id: childLabel.id, type: "text" },
        { id: boundArrow.id, type: "arrow" },
      ];
      (extTarget as Mutable<ExcalidrawElement>).boundElements = [
        { id: boundArrow.id, type: "arrow" },
      ];
      (boundArrow as Mutable<ExcalidrawElement>).boundElements = [
        { id: arrowLabel.id, type: "text" },
      ];
      const unrelated = newElement({
        type: "rectangle",
        x: 900,
        y: 900,
        width: 50,
        height: 50,
        seed: 37_007,
      });
      const statsScene = new Scene(
        syncInvalidIndices([
          frame,
          childRect,
          childLabel,
          extTarget,
          boundArrow,
          arrowLabel,
          unrelated,
        ]),
      );

      // Single unrelated seed copies ONLY itself (not the other 6 elements)
      const soloMap = buildStatsOriginalElementsMap([unrelated], statsScene);
      expect(soloMap.size).toBe(1);
      expect(soloMap.has(unrelated.id)).toBe(true);
      expect(soloMap.get(unrelated.id)).not.toBe(unrelated);

      // Seeding the frame pulls frame + childRect + childLabel(frameId:null) + boundArrow + extTarget + arrowLabel, NOT unrelated
      const frameMap = buildStatsOriginalElementsMap([frame], statsScene);
      expect(frameMap.has(frame.id)).toBe(true);
      expect(frameMap.has(childRect.id)).toBe(true);
      expect(frameMap.has(childLabel.id)).toBe(true);
      expect(frameMap.has(boundArrow.id)).toBe(true);
      expect(frameMap.has(extTarget.id)).toBe(true);
      expect(frameMap.has(arrowLabel.id)).toBe(true);
      expect(frameMap.has(unrelated.id)).toBe(false);
      // Verify deep-copy isolation against live mutation
      mutateElement(childRect, statsScene.getNonDeletedElementsMap(), {
        x: 777,
      });
      expect(frameMap.get(childRect.id)!.x).toBe(30);

      // 2. getAtomicUnits exact parity (nested groups, editingGroupId skip, empty group skip, ungrouped order)
      const g1a = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 40,
        height: 40,
        groupIds: ["inner-g", "outer-g"],
        seed: 37_010,
      });
      const g1b = newElement({
        type: "rectangle",
        x: 50,
        y: 0,
        width: 40,
        height: 40,
        groupIds: ["outer-g"],
        seed: 37_011,
      });
      const gEdit = newElement({
        type: "rectangle",
        x: 100,
        y: 0,
        width: 40,
        height: 40,
        groupIds: ["edit-g"],
        seed: 37_012,
      });
      const gFree = newElement({
        type: "rectangle",
        x: 150,
        y: 0,
        width: 40,
        height: 40,
        seed: 37_013,
      });
      const units = getAtomicUnits(
        [gFree, g1a, gEdit, g1b],
        createAppState({
          editingGroupId: "edit-g",
          selectedGroupIds: {
            "empty-g": true,
            "outer-g": true,
            "edit-g": true,
            "inner-g": true,
          },
        }),
      );
      expect(units).toEqual([
        { [g1a.id]: true, [g1b.id]: true },
        { [g1a.id]: true },
        { [gFree.id]: true },
        { [gEdit.id]: true },
      ]);

      // 3. moveElementsWithBindings batched multi-frame move
      const mf1 = newFrameElement({
        x: 0,
        y: 0,
        width: 150,
        height: 120,
        seed: 37_020,
      });
      const mf1Child = newElement({
        type: "rectangle",
        x: 20,
        y: 20,
        width: 40,
        height: 30,
        frameId: mf1.id,
        seed: 37_021,
      });
      const mf2 = newFrameElement({
        x: 300,
        y: 0,
        width: 150,
        height: 120,
        seed: 37_022,
      });
      const mf2Child = newElement({
        type: "rectangle",
        x: 320,
        y: 20,
        width: 40,
        height: 30,
        frameId: mf2.id,
        seed: 37_023,
      });
      const mf2LockedChild = newElement({
        type: "rectangle",
        x: 380,
        y: 20,
        width: 40,
        height: 30,
        frameId: mf2.id,
        locked: true,
        seed: 37_024,
      });
      const mfScene = new Scene(
        syncInvalidIndices([mf1, mf1Child, mf2, mf2Child, mf2LockedChild]),
      );
      const mfOrigMap = buildStatsOriginalElementsMap([mf1, mf2], mfScene);
      moveElementsWithBindings(
        [
          {
            originalElement: mfOrigMap.get(
              mf1.id,
            ) as NonDeletedExcalidrawElement,
            newTopLeftX: 50,
            newTopLeftY: 10,
          },
          {
            originalElement: mfOrigMap.get(
              mf2.id,
            ) as NonDeletedExcalidrawElement,
            newTopLeftX: 350,
            newTopLeftY: 10,
          },
        ],
        mfScene,
        createAppState(),
        mfOrigMap,
      );
      expect(mfScene.getNonDeletedElementsMap().get(mf1Child.id)!.x).toBe(70);
      expect(mfScene.getNonDeletedElementsMap().get(mf1Child.id)!.y).toBe(30);
      // mf2 has a locked child so isStatsElementLocked blocks moving mf2 & its children
      expect(mfScene.getNonDeletedElementsMap().get(mf2.id)!.x).toBe(300);
      expect(mfScene.getNonDeletedElementsMap().get(mf2Child.id)!.x).toBe(320);

      // 4. StatsDragInput lazy originalAppState snapshot on unmount + scrub #53 + viewMode #103a
      const dragEl = newElement({
        type: "rectangle",
        x: 10,
        y: 20,
        width: 80,
        height: 50,
        seed: 37_030,
      });
      const dragScene = new Scene(syncInvalidIndices([dragEl]));
      const liveAppState = createAppState({
        viewModeEnabled: false,
        gridSize: 20,
      });
      let beginCount = 0;
      let endCount = 0;
      let receivedOrigAppStateGridSize: number | null = null;
      let receivedMapSize = 0;
      const dragApp = {
        scene: dragScene,
        state: liveAppState,
        ownerDocument: document,
        ownerWindow: window,
        isInteractionEnabled: () => true,
        syncActionResult: () => {},
        focusContainer: () => {},
        cancelStatsInputScrub: () => {},
        beginStatsInputScrub: () => {
          beginCount++;
        },
        endStatsInputScrub: () => {
          endCount++;
        },
      } as unknown as AppClassProperties;
      const useAppSpy = vi.spyOn(AppModule, "useApp").mockReturnValue(dragApp);
      const useSetSpy = vi
        .spyOn(AppModule, "useExcalidrawSetAppState")
        .mockReturnValue(() => {});
      try {
        const { container, unmount } = rtlRender(
          React.createElement(StatsDragInput, {
            label: "X",
            value: 10,
            elements: [dragEl],
            dragInputCallback: ({ originalElementsMap, originalAppState }) => {
              receivedMapSize = originalElementsMap.size;
              receivedOrigAppStateGridSize = originalAppState.gridSize;
            },
            property: "x",
            scene: dragScene,
            appState: liveAppState,
          }),
        );
        const input = container.querySelector("input.drag-input")!;
        const label = container.querySelector(".drag-input-label")!;
        // Scrub triggers #53 begin/end scrub hooks & selective originalElementsMap
        fireEvent.pointerDown(label, { button: 0, clientX: 50 });
        fireEvent.pointerMove(window, { clientX: 60 });
        fireEvent.pointerMove(window, { clientX: 70 });
        fireEvent.pointerUp(window, { clientX: 70 });
        expect(beginCount).toBe(1);
        expect(endCount).toBe(1);
        expect(receivedMapSize).toBe(1);
        // Lazy originalAppState snapshot on edit stays isolated if live appState mutates before unmount
        fireEvent.change(input, { target: { value: "99" } });
        (liveAppState as Mutable<AppState>).gridSize = 999;
        unmount();
        expect(receivedOrigAppStateGridSize).toBe(20);

        // Red-team [P1 #2] regressions:
        // (a) focus -> blur without edit -> appState changes -> change without focus -> unmount gets FRESH appState
        let session2GridSize: number | null = null;
        let session2Calls = 0;
        const appStateA = createAppState({
          viewModeEnabled: false,
          gridSize: 10,
        });
        const appStateB = createAppState({
          viewModeEnabled: false,
          gridSize: 42,
        });
        const r2 = rtlRender(
          React.createElement(StatsDragInput, {
            label: "X",
            value: 10,
            elements: [dragEl],
            dragInputCallback: ({ originalAppState }) => {
              session2Calls++;
              session2GridSize = originalAppState.gridSize;
            },
            property: "x",
            scene: dragScene,
            appState: appStateA,
          }),
        );
        const inp2 = r2.container.querySelector("input.drag-input")!;
        fireEvent.focus(inp2);
        fireEvent.blur(inp2); // no edit -> must clear hasAppStateSnapshot!
        r2.rerender(
          React.createElement(StatsDragInput, {
            label: "X",
            value: 10,
            elements: [dragEl],
            dragInputCallback: ({ originalAppState }) => {
              session2Calls++;
              session2GridSize = originalAppState.gridSize;
            },
            property: "x",
            scene: dragScene,
            appState: appStateB,
          }),
        );
        fireEvent.change(inp2, { target: { value: "77" } });
        r2.unmount();
        expect(session2Calls).toBe(1);
        expect(session2GridSize).toBe(42);

        // (b) focus -> clear to "" -> blur -> unmount must NOT commit stale edit
        let session3Calls = 0;
        const r3 = rtlRender(
          React.createElement(StatsDragInput, {
            label: "X",
            value: 10,
            elements: [dragEl],
            dragInputCallback: () => {
              session3Calls++;
            },
            property: "x",
            scene: dragScene,
            appState: appStateA,
          }),
        );
        const inp3 = r3.container.querySelector("input.drag-input")!;
        fireEvent.focus(inp3);
        fireEvent.change(inp3, { target: { value: "" } });
        fireEvent.blur(inp3);
        r3.unmount();
        expect(session3Calls).toBe(0);
      } finally {
        cleanup();
        useAppSpy.mockRestore();
        useSetSpy.mockRestore();
      }
    });

    it("37b: getLockedBoundContainerIdsForScene invalidation, stale boundElements parity across Delete/Duplicate/ZIndex/ShapeActionPredicates", () => {
      const staleCont = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 120,
        height: 80,
        backgroundColor: "#a5d8ff",
        seed: 37_100,
      });
      // Stale container: boundElements is null, text points via containerId & is locked!
      const lockedStaleText = newTextElement({
        x: 10,
        y: 20,
        text: "locked",
        originalText: "locked",
        containerId: staleCont.id,
        locked: true,
        seed: 37_101,
      });
      const freeImg = newImageElement({
        type: "image",
        x: 200,
        y: 0,
        width: 100,
        height: 80,
        fileId: "s18-img" as FileId,
        seed: 37_102,
      });
      const unlockedFrame = newFrameElement({
        x: 400,
        y: 0,
        width: 200,
        height: 150,
        seed: 37_103,
      });
      const lockedChildInFrame = newElement({
        type: "rectangle",
        x: 420,
        y: 20,
        width: 50,
        height: 40,
        frameId: unlockedFrame.id,
        locked: true,
        seed: 37_104,
      });
      const freeArrow = newArrowElement({
        type: "arrow",
        x: 700,
        y: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(80, 0)],
        seed: 37_105,
      });
      const freeFd = newFreeDrawElement({
        type: "freedraw",
        x: 820,
        y: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(20, 10)],
        simulatePressure: true,
        seed: 37_106,
      });
      const scene = new Scene(
        syncInvalidIndices([
          staleCont,
          lockedStaleText,
          freeImg,
          unlockedFrame,
          lockedChildInFrame,
          freeArrow,
          freeFd,
        ]),
      );

      // 1. Cache hit on identical (nonDeletedElementsMap, sceneNonce) & invalidation on triggerUpdate()
      const ids1 = getLockedBoundContainerIdsForScene(scene);
      const ids2 = getLockedBoundContainerIdsForScene(scene);
      expect(ids1).toBe(ids2);
      expect(ids1.has(staleCont.id)).toBe(true);

      // Unlocking in-place + triggerUpdate() must invalidate cache immediately!
      (lockedStaleText as Mutable<ExcalidrawElement>).locked = false;
      scene.triggerUpdate();
      const ids3 = getLockedBoundContainerIdsForScene(scene);
      expect(ids3).not.toBe(ids1);
      expect(ids3.has(staleCont.id)).toBe(false);

      // Re-lock and check sceneNonce === undefined never caches stale entries
      (lockedStaleText as Mutable<ExcalidrawElement>).locked = true;
      scene.triggerUpdate();
      const unnoncedScene = {
        getNonDeletedElementsMap: () => scene.getNonDeletedElementsMap(),
        getSceneNonce: () => undefined,
      } as unknown as Scene;
      const un1 = getLockedBoundContainerIdsForScene(unnoncedScene);
      const un2 = getLockedBoundContainerIdsForScene(unnoncedScene);
      expect(un1).not.toBe(un2);
      expect(un1.has(staleCont.id)).toBe(true);

      // 2. Delete, Duplicate, Z-Index PanelComponents & ShapeActionPredicates parity
      const staleSelState = createAppState({
        selectedElementIds: { [staleCont.id]: true },
      });
      const frameSelState = createAppState({
        selectedElementIds: { [unlockedFrame.id]: true },
      });
      const appMock = {
        scene,
        state: staleSelState,
        props: {} as AppClassProperties["props"],
      } as unknown as AppClassProperties;

      const stylesSpy = vi
        .spyOn(AppModule, "useStylesPanelMode")
        .mockReturnValue("full");
      try {
        const els = scene.getElementsIncludingDeleted();
        const delNode = actionDeleteSelected.PanelComponent!({
          elements: els,
          appState: staleSelState,
          appProps: {} as AppClassProperties["props"],
          updateData: () => {},
          app: appMock,
          renderAction: () => null,
        }) as { props?: { disabled?: boolean } };
        // Stale container with locked bound text MUST disable delete & all 4 z-index buttons!
        expect(delNode.props?.disabled).toBe(true);

        for (const zAct of [
          actionSendToBack,
          actionSendBackward,
          actionBringForward,
          actionBringToFront,
        ]) {
          const zStale = zAct.PanelComponent!({
            elements: els,
            appState: staleSelState,
            appProps: {} as AppClassProperties["props"],
            updateData: () => {},
            app: appMock,
            renderAction: () => null,
          }) as { props?: { disabled?: boolean } };
          expect(zStale.props?.disabled).toBe(true);

          // Unlocked frame with locked child MUST also disable z-index!
          const zFrame = zAct.PanelComponent!({
            elements: els,
            appState: frameSelState,
            appProps: {} as AppClassProperties["props"],
            updateData: () => {},
            app: appMock,
            renderAction: () => null,
          }) as { props?: { disabled?: boolean } };
          expect(zFrame.props?.disabled).toBe(true);
        }

        // Duplicate PanelComponent enabled on selection, disabled on empty selection (both live & detached array)
        const dupEnabled = actionDuplicateSelection.PanelComponent!({
          elements: els,
          appState: staleSelState,
          appProps: {} as AppClassProperties["props"],
          updateData: () => {},
          app: appMock,
          renderAction: () => null,
        }) as { props?: { disabled?: boolean } };
        expect(dupEnabled.props?.disabled).toBe(false);
        const dupDisabled = actionDuplicateSelection.PanelComponent!({
          elements: [...els],
          appState: createAppState(),
          appProps: {} as AppClassProperties["props"],
          updateData: () => {},
          app: appMock,
          renderAction: () => null,
        }) as { props?: { disabled?: boolean } };
        expect(dupDisabled.props?.disabled).toBe(true);
      } finally {
        stylesSpy.mockRestore();
      }

      // 3. getShapeActionPredicates: stale locked bound text disables layers; single image suppresses strokeColor; mixed early-exit matches all flags
      const map = scene.getNonDeletedElementsMap();
      const stalePred = getShapeActionPredicates(
        staleSelState,
        [staleCont],
        map,
        appMock,
      );
      expect(stalePred.layers).toBe(false);
      expect(stalePred.strokeColor).toBe(true);
      expect(stalePred.fill).toBe(true);

      const imgState = createAppState({
        selectedElementIds: { [freeImg.id]: true },
        activeTool: {
          type: "rectangle",
          customType: null,
          locked: false,
          fromSelection: false,
          lastActiveTool: null,
        },
      });
      const imgPred = getShapeActionPredicates(
        imgState,
        [freeImg],
        map,
        appMock,
      );
      expect(imgPred.strokeColor).toBe(false);
      expect(imgPred.cropEditor).toBe(true);
      expect(imgPred.layers).toBe(true);

      const mixedState = createAppState({
        selectedElementIds: {
          [freeImg.id]: true,
          [freeArrow.id]: true,
          [freeFd.id]: true,
        },
      });
      const mixedPred = getShapeActionPredicates(
        mixedState,
        [freeImg, freeArrow, freeFd],
        map,
        appMock,
      );
      expect(mixedPred.strokeColor).toBe(true);
      expect(mixedPred.arrowType).toBe(true);
      expect(mixedPred.arrowheads).toBe(true);
      expect(mixedPred.freedrawMode).toBe(true);
      expect(mixedPred.layers).toBe(true);
      expect(mixedPred.align).toBe(true);
      expect(mixedPred.distribute).toBe(true);

      // 4. Red-team [P1 #1] regression: actionZindex respects detached `elements` whose lock state diverges from `app.scene`
      const unlockedCopyOfLocked = newElementWith(lockedStaleText, {
        locked: false,
      });
      const detachedUnlockedEls = scene
        .getElementsIncludingDeleted()
        .map((e) => (e.id === lockedStaleText.id ? unlockedCopyOfLocked : e));
      // Live scene has lockedStaleText.locked === true -> disabled, but detached array has it unlocked -> enabled!
      const zDetachedUnlocked = actionBringToFront.PanelComponent!({
        elements: detachedUnlockedEls,
        appState: staleSelState,
        appProps: {} as AppClassProperties["props"],
        updateData: () => {},
        app: appMock,
        renderAction: () => null,
      }) as { props?: { disabled?: boolean } };
      expect(zDetachedUnlocked.props?.disabled).toBe(false);

      // Conversely, live scene has freeImg unlocked, but detached array has freeImg locked -> blocked!
      const lockedImg = newElementWith(freeImg, { locked: true });
      const detachedLockedImgEls = syncInvalidIndices(
        scene
          .getElementsIncludingDeleted()
          .map((e) => (e.id === freeImg.id ? lockedImg : e)),
      );
      const freeImgSelState = createAppState({
        selectedElementIds: { [freeImg.id]: true },
      });
      const zDetachedLocked = actionSendToBack.PanelComponent!({
        elements: detachedLockedImgEls,
        appState: freeImgSelState,
        appProps: {} as AppClassProperties["props"],
        updateData: () => {},
        app: appMock,
        renderAction: () => null,
      }) as { props?: { disabled?: boolean } };
      expect(zDetachedLocked.props?.disabled).toBe(true);
      expect(
        actionSendToBack.perform(
          detachedLockedImgEls,
          freeImgSelState,
          null,
          appMock,
        ),
      ).toBe(false);
    });
  });

  describe("Suite 38: Phase-3 Shot #19 (ColorPicker custom colors, wrapTextsInContainers batching, syncStickyNoteInk, actionProperties detached guard & ConvertElementTypePopup)", () => {
    it("38a: getMostUsedCustomColors hasOwn/transparent/tie-break parity, wrapTextsInContainers batch order/shared arrows/missing-text fallback & syncStickyNoteInk pre-scan", () => {
      // 1. getMostUsedCustomColors: prototype-inherited palette keys must NOT exclude custom colors,
      // repeated transparent variants are memoized, deleted skipped, tie-break order preserved.
      const protoPalette = Object.assign(
        Object.create({ inheritedKey: "#c0ffee" }),
        {
          black: "#1e1e1e",
          shades: ["#a5d8ff", "#4dabf7"],
        },
      );
      const cpEls = [
        newElement({
          type: "rectangle",
          x: 0,
          y: 0,
          width: 40,
          height: 40,
          strokeColor: "#1e1e1e", // in palette (string)
          backgroundColor: "transparent",
          seed: 38_001,
        }),
        newElement({
          type: "rectangle",
          x: 50,
          y: 0,
          width: 40,
          height: 40,
          strokeColor: "#4dabf7", // in palette (array)
          backgroundColor: "#00000000", // transparent hex8
          seed: 38_002,
        }),
        newElement({
          type: "rectangle",
          x: 100,
          y: 0,
          width: 40,
          height: 40,
          strokeColor: "#00000000", // transparent hex8 repeated
          backgroundColor: "rgba(0, 0, 0, 0)",
          seed: 38_003,
        }),
        newElement({
          type: "rectangle",
          x: 150,
          y: 0,
          width: 40,
          height: 40,
          strokeColor: "#c0ffee", // on palette prototype ONLY -> still custom!
          backgroundColor: "#112233",
          seed: 38_004,
        }),
        newElement({
          type: "rectangle",
          x: 200,
          y: 0,
          width: 40,
          height: 40,
          strokeColor: "#abcdef",
          backgroundColor: "#112233",
          seed: 38_005,
        }),
        {
          ...newElement({
            type: "rectangle",
            x: 250,
            y: 0,
            width: 40,
            height: 40,
            strokeColor: "#abcdef",
            backgroundColor: "#445566",
            seed: 38_006,
          }),
          isDeleted: true, // deleted -> ignored
        },
        newElement({
          type: "rectangle",
          x: 300,
          y: 0,
          width: 40,
          height: 40,
          strokeColor: "#998877", // ties with #c0ffee and #abcdef (1 each)
          backgroundColor: "#445566",
          seed: 38_007,
        }),
      ];
      expect(
        getMostUsedCustomColors(cpEls, "elementStroke", protoPalette),
      ).toEqual(["#c0ffee", "#abcdef", "#998877"]);
      expect(
        getMostUsedCustomColors(
          cpEls,
          "elementBackground",
          DEFAULT_ELEMENT_BACKGROUND_COLOR_PALETTE,
        ),
      ).toEqual(["#112233", "#445566"]);
      expect(
        getMostUsedCustomColors(
          cpEls,
          "elementStroke",
          DEFAULT_ELEMENT_STROKE_COLOR_PALETTE,
        ),
      ).toEqual(["#c0ffee", "#abcdef", "#998877"]);

      // 2. wrapTextsInContainers: empty list, batch wrapping with shared arrow between two wrapped texts,
      // fractional index invariants, and missing-text fallback.
      const baseState = createAppState();
      const emptyWrap = wrapTextsInContainers(cpEls, baseState, [], {
        scene: new Scene(syncInvalidIndices(cpEls)),
        state: baseState,
      } as unknown as AppClassProperties);
      expect(emptyWrap && !("then" in emptyWrap) && emptyWrap.elements).toEqual(
        cpEls,
      );
      expect(
        emptyWrap && !("then" in emptyWrap) && emptyWrap.elements,
      ).not.toBe(cpEls);

      const tA = newTextElement({
        x: 0,
        y: 0,
        text: "Alpha",
        originalText: "Alpha",
        seed: 38_010,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      const tB = newTextElement({
        x: 300,
        y: 0,
        text: "Beta",
        originalText: "Beta",
        seed: 38_011,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      const sharedArrow = newArrowElement({
        type: "arrow",
        x: 70,
        y: 12,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(220, 0)],
        seed: 38_012,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      sharedArrow.startBinding = {
        elementId: tA.id,
        fixedPoint: [1, 0.5],
        mode: "orbit",
      };
      sharedArrow.endBinding = {
        elementId: tB.id,
        fixedPoint: [0, 0.5],
        mode: "orbit",
      };
      tA.boundElements = [{ id: sharedArrow.id, type: "arrow" }];
      tB.boundElements = [{ id: sharedArrow.id, type: "arrow" }];
      const bgRect = newElement({
        type: "rectangle",
        x: 0,
        y: 200,
        width: 80,
        height: 40,
        seed: 38_013,
      });

      const wrapScene = new Scene(
        syncInvalidIndices([bgRect, tA, sharedArrow, tB]),
      );
      const wrapApp = {
        scene: wrapScene,
        state: baseState,
      } as unknown as AppClassProperties;

      const wrapRes = wrapTextsInContainers(
        wrapScene.getElementsIncludingDeleted(),
        baseState,
        [tA, tB],
        wrapApp,
      );
      expect(wrapRes && !("then" in wrapRes)).toBe(true);
      if (wrapRes && !("then" in wrapRes) && wrapRes.elements) {
        expect(wrapRes.elements.length).toBe(6);
        // Fractional indices AND bound-text adjacency invariants must hold
        validateFractionalIndices(wrapRes.elements, {
          shouldThrow: true,
          includeBoundTextValidation: true,
        });
        const idxA = wrapRes.elements.findIndex((e) => e.id === tA.id);
        const idxB = wrapRes.elements.findIndex((e) => e.id === tB.id);
        const contA = wrapRes.elements[idxA - 1];
        const contB = wrapRes.elements[idxB - 1];
        expect(contA.type).toBe("rectangle");
        expect(contB.type).toBe("rectangle");
        expect(tA.containerId).toBe(contA.id);
        expect(tB.containerId).toBe(contB.id);
        // Shared arrow must preserve BOTH re-anchored bindings onto the new containers!
        expect(sharedArrow.startBinding?.elementId).toBe(contA.id);
        expect(sharedArrow.endBinding?.elementId).toBe(contB.id);
        expect(
          contA.boundElements?.some(
            (b) => b.id === sharedArrow.id && b.type === "arrow",
          ),
        ).toBe(true);
        expect(
          contB.boundElements?.some(
            (b) => b.id === sharedArrow.id && b.type === "arrow",
          ),
        ).toBe(true);
      }

      // Missing text (not in elements array) appends container at tail without throwing
      const orphanText = newTextElement({
        x: 500,
        y: 500,
        text: "Orphan",
        originalText: "Orphan",
        seed: 38_014,
      });
      const fallbackScene = new Scene(syncInvalidIndices([bgRect]));
      const fallbackRes = wrapTextsInContainers(
        fallbackScene.getElementsIncludingDeleted(),
        baseState,
        [orphanText],
        {
          scene: fallbackScene,
          state: baseState,
        } as unknown as AppClassProperties,
      );
      expect(
        fallbackRes &&
          !("then" in fallbackRes) &&
          fallbackRes.elements?.length === 2,
      ).toBe(true);

      // 3. syncStickyNoteInk: zero-alloc ref-identity return when no unlocked non-deleted sticky exists,
      // and accurate ink sync when unlocked sticky note label color changes.
      const lockedSticky = newStickyNoteElement({
        type: "stickynote",
        x: 0,
        y: 0,
        width: 180,
        height: 180,
        locked: true,
        seed: 38_020,
      });
      const deletedSticky: ExcalidrawElement = {
        ...newStickyNoteElement({
          type: "stickynote",
          x: 200,
          y: 0,
          width: 180,
          height: 180,
          seed: 38_021,
        }),
        isDeleted: true,
      };
      const noActiveStickyEls = [bgRect, lockedSticky, deletedSticky];
      const noActiveStickyMap = arrayToMap(noActiveStickyEls);
      expect(syncStickyNoteInk(noActiveStickyEls, noActiveStickyMap)).toBe(
        noActiveStickyEls,
      );

      const liveSticky = newStickyNoteElement({
        type: "stickynote",
        x: 0,
        y: 0,
        width: 180,
        height: 180,
        strokeColor: "#1e1e1e",
        seed: 38_022,
      }) as Mutable<NonDeleted<ExcalidrawStickyNoteElement>>;
      const stickyLabel = newTextElement({
        x: 10,
        y: 10,
        text: "Note",
        originalText: "Note",
        strokeColor: "#1e1e1e",
        containerId: liveSticky.id,
        seed: 38_023,
      });
      liveSticky.boundElements = [{ id: stickyLabel.id, type: "text" }];
      const prevStickyMap = arrayToMap([liveSticky, stickyLabel]);
      const restyledLabel = newElementWith(stickyLabel, {
        strokeColor: "#e03131",
      });
      const syncedSticky = syncStickyNoteInk(
        [liveSticky, restyledLabel],
        prevStickyMap,
      );
      expect(syncedSticky).not.toBe(noActiveStickyEls);
      expect(syncedSticky[0].strokeColor).toBe("#e03131");
      expect(syncedSticky[1].strokeColor).toBe("#e03131");
    });

    it("38b: actionProperties detached-array lock isolation, standalone/bound text alignment & ConvertElementTypePopup batched updates + prototype-safe Map", () => {
      // 1. actionProperties detached-array fallback vs live-scene cache
      const rect1 = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 100,
        height: 60,
        strokeColor: "#1e1e1e",
        backgroundColor: "#ffffff",
        opacity: 100,
        seed: 38_100,
      });
      const standaloneText = newTextElement({
        x: 150,
        y: 0,
        text: "Standalone",
        originalText: "Standalone",
        textAlign: "left",
        seed: 38_101,
      });
      const boundBox = newElement({
        type: "rectangle",
        x: 300,
        y: 0,
        width: 120,
        height: 80,
        seed: 38_102,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const boundLabel = newTextElement({
        x: 310,
        y: 25,
        text: "Bound",
        originalText: "Bound",
        containerId: boundBox.id,
        textAlign: "center",
        seed: 38_103,
      });
      boundBox.boundElements = [{ id: boundLabel.id, type: "text" }];

      const propScene = new Scene(
        syncInvalidIndices([rect1, standaloneText, boundBox, boundLabel]),
      );
      const baseState = createAppState();
      const propApp = {
        scene: propScene,
        state: baseState,
        ownerDocument: document,
        fonts: { onLoaded: () => {} },
      } as unknown as AppClassProperties;

      // Detached array where rect1 is LOCKED while live scene has rect1 UNLOCKED -> MUST block!
      const lockedRect1 = newElementWith(rect1, { locked: true });
      const detachedLockedRectEls = syncInvalidIndices(
        propScene
          .getElementsIncludingDeleted()
          .map((e) => (e.id === rect1.id ? lockedRect1 : e)),
      );
      const selRect1State = createAppState({
        selectedElementIds: { [rect1.id]: true },
      });
      expect(
        actionChangeStrokeColor.perform(
          detachedLockedRectEls,
          selRect1State,
          { color: "#e03131" },
          propApp,
        ),
      ).toBe(false);
      expect(
        actionChangeBackgroundColor.perform(
          detachedLockedRectEls,
          selRect1State,
          { color: "#a5d8ff" },
          propApp,
        ),
      ).toBe(false);
      expect(
        actionChangeOpacity.perform(
          detachedLockedRectEls,
          selRect1State,
          50,
          propApp,
        ),
      ).toBe(false);

      // Detached array where standaloneText is LOCKED while live scene has it UNLOCKED -> MUST block!
      const lockedStandaloneText = newElementWith(standaloneText, {
        locked: true,
      });
      const detachedLockedTextEls = syncInvalidIndices(
        propScene
          .getElementsIncludingDeleted()
          .map((e) => (e.id === standaloneText.id ? lockedStandaloneText : e)),
      );
      const selTextState = createAppState({
        selectedElementIds: { [standaloneText.id]: true },
      });
      expect(
        actionChangeTextAlign.perform(
          detachedLockedTextEls,
          selTextState,
          "right",
          propApp,
        ),
      ).toBe(false);
      expect(
        actionChangeVerticalAlign.perform(
          detachedLockedTextEls,
          selTextState,
          "top",
          propApp,
        ),
      ).toBe(false);
      expect(
        actionChangeFontFamily.perform(
          detachedLockedTextEls,
          selTextState,
          { currentItemFontFamily: 2 as FontFamilyValues },
          propApp,
        ),
      ).toBe(false);

      // Live scene standalone text alignment fast path: updates alignment without mutating live scene object
      const liveTextAlignRes = actionChangeTextAlign.perform(
        propScene.getElementsIncludingDeleted(),
        selTextState,
        "right",
        propApp,
      );
      expect(
        liveTextAlignRes &&
          !("then" in liveTextAlignRes) &&
          (liveTextAlignRes.elements?.[1] as ExcalidrawTextElement).textAlign,
      ).toBe("right");
      expect(standaloneText.textAlign).toBe("left");

      // Live scene bound container alignment full path: updates boundLabel without mutating live object
      const selBoundBoxState = createAppState({
        selectedElementIds: { [boundBox.id]: true },
      });
      const liveBoundAlignRes = actionChangeTextAlign.perform(
        propScene.getElementsIncludingDeleted(),
        selBoundBoxState,
        "left",
        propApp,
      );
      expect(
        liveBoundAlignRes &&
          !("then" in liveBoundAlignRes) &&
          (liveBoundAlignRes.elements?.[3] as ExcalidrawTextElement).textAlign,
      ).toBe("left");
      expect(boundLabel.textAlign).toBe("center");

      // 2. ConvertElementTypePopup.convertElementTypes:
      //    (a) Generic batch with prototype-colliding ID "toString" + bound text + shared arrow
      //        verifies batched triggerUpdate (<= 2) & accurate conversion/re-anchoring.
      const protoRect = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 120,
        height: 70,
        seed: 38_200,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      protoRect.id = "toString";
      const protoLabel = newTextElement({
        x: 10,
        y: 20,
        text: "Proto",
        originalText: "Proto",
        containerId: protoRect.id,
        seed: 38_201,
      });
      const secondRect = newElement({
        type: "rectangle",
        x: 260,
        y: 0,
        width: 120,
        height: 70,
        seed: 38_202,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const secondLabel = newTextElement({
        x: 270,
        y: 20,
        text: "Second",
        originalText: "Second",
        containerId: secondRect.id,
        seed: 38_203,
      });
      const linkArrow = newArrowElement({
        type: "arrow",
        x: 120,
        y: 35,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(140, 0)],
        seed: 38_204,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      linkArrow.startBinding = {
        elementId: protoRect.id,
        fixedPoint: [1, 0.5],
        mode: "orbit",
      };
      linkArrow.endBinding = {
        elementId: secondRect.id,
        fixedPoint: [0, 0.5],
        mode: "orbit",
      };
      protoRect.boundElements = [
        { id: protoLabel.id, type: "text" },
        { id: linkArrow.id, type: "arrow" },
      ];
      secondRect.boundElements = [
        { id: secondLabel.id, type: "text" },
        { id: linkArrow.id, type: "arrow" },
      ];

      const convScene = new Scene(
        syncInvalidIndices([
          protoRect,
          protoLabel,
          secondRect,
          secondLabel,
          linkArrow,
        ]),
      );
      let genericTriggers = 0;
      const origGenTrigger = convScene.triggerUpdate.bind(convScene);
      convScene.triggerUpdate = () => {
        genericTriggers++;
        origGenTrigger();
      };
      const convState = createAppState({
        selectedElementIds: { [protoRect.id]: true, [secondRect.id]: true },
      });
      const convApp = {
        scene: convScene,
        state: convState,
        setState: () => {},
      } as unknown as App;

      expect(
        convertElementTypes(convApp, {
          conversionType: "generic",
          nextType: "diamond",
        }),
      ).toBe(true);
      expect(convScene.getElement("toString")?.type).toBe("diamond");
      expect(convScene.getElement(secondRect.id)?.type).toBe("diamond");
      expect(genericTriggers).toBeLessThanOrEqual(2);

      //    (b) Linear batch conversion (3 lines -> elbowArrow -> line) with batched triggerUpdate (<= 2)
      const lines = [0, 1, 2].map((idx) =>
        newLinearElement({
          type: "line",
          x: idx * 150,
          y: 200,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(80, 40),
            pointFrom<LocalPoint>(120, 40),
          ],
          seed: 38_210 + idx,
        }),
      );
      const linScene = new Scene(syncInvalidIndices(lines));
      let linTriggers = 0;
      const origLinTrigger = linScene.triggerUpdate.bind(linScene);
      linScene.triggerUpdate = () => {
        linTriggers++;
        origLinTrigger();
      };
      const linSel: Record<string, true> = {};
      for (const l of lines) {
        linSel[l.id] = true;
      }
      const linState = createAppState({ selectedElementIds: linSel });
      const linApp = {
        scene: linScene,
        state: linState,
        setState: () => {},
      } as unknown as App;

      expect(
        convertElementTypes(linApp, {
          conversionType: "linear",
          nextType: "elbowArrow",
        }),
      ).toBe(true);
      expect(linTriggers).toBeLessThanOrEqual(2);
      for (const l of lines) {
        const updated = linScene.getElement(l.id);
        expect(updated?.type).toBe("arrow");
        expect(updated && "elbowed" in updated ? updated.elbowed : false).toBe(
          true,
        );
      }

      linTriggers = 0;
      expect(
        convertElementTypes(linApp, {
          conversionType: "linear",
          nextType: "line",
        }),
      ).toBe(true);
      expect(linTriggers).toBeLessThanOrEqual(2);
      for (const l of lines) {
        const back = linScene.getElement(l.id);
        expect(back?.type).toBe("line");
        expect(back!.version).toBeGreaterThan(l.version);
      }
    });
  });

  describe("Suite 39: Phase-3 Shot #20 (actionFinalize, moveArrowAboveBindable, actionCanvas ZoomToFit, actionProperties arrows & actionLink/ElementLink)", () => {
    it("39a: actionFinalize detached/unnormalized/deleted-linear parity & moveArrowAboveBindable framed/corrupted-order/no-op parity", () => {
      // 1. actionFinalize: detached unnormalized linear element, deleted-in-detached fallback,
      //    and prototype-safe getSoleOwnKey
      const arrLive = newArrowElement({
        type: "arrow",
        x: 10,
        y: 10,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 40)],
        seed: 39_001,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      const rectA = newElement({
        type: "rectangle",
        x: 200,
        y: 0,
        width: 80,
        height: 50,
        seed: 39_002,
      });
      const rectB = newElement({
        type: "rectangle",
        x: 320,
        y: 0,
        width: 80,
        height: 50,
        seed: 39_003,
      });
      const finScene = new Scene(syncInvalidIndices([arrLive, rectA, rectB]));
      const baseState = createAppState();
      const finApp = {
        scene: finScene,
        state: baseState,
        focusContainer: () => {},
        drawShape: { hasPendingGesture: () => false, finalize: () => {} },
        isToolLocked: () => false,
        cursor: { applyForTool: () => {} },
      } as unknown as AppClassProperties;

      // Live fallback with live selectedLinearElement keeps it
      const liveEditor = new LinearElementEditor(
        arrLive,
        finScene.getNonDeletedElementsMap(),
      );
      const keepRes = actionFinalize.perform(
        finScene.getElementsIncludingDeleted(),
        createAppState({
          selectedElementIds: { [rectA.id]: true, [rectB.id]: true },
          selectedLinearElement: liveEditor,
        }),
        undefined,
        finApp,
      );
      expect(
        keepRes &&
          !("then" in keepRes) &&
          keepRes.appState?.selectedLinearElement?.elementId,
      ).toBe(arrLive.id);

      // Detached array where arrLive is DELETED while live scene has it alive -> MUST clear selectedLinearElement!
      const deletedArr: ExcalidrawElement = { ...arrLive, isDeleted: true };
      const detachedDelEls = syncInvalidIndices([deletedArr, rectA, rectB]);
      const delRes = actionFinalize.perform(
        detachedDelEls,
        createAppState({
          selectedElementIds: { [rectA.id]: true, [rectB.id]: true },
          selectedLinearElement: liveEditor,
        }),
        undefined,
        finApp,
      );
      expect(
        delRes && !("then" in delRes) && delRes.appState?.selectedLinearElement,
      ).toBeNull();

      // Detached unnormalized linear element (points[0] !== [0,0]) still normalizes cleanly via arrayToMap(newElements)
      const unnormArrow = newArrowElement({
        type: "arrow",
        x: 50,
        y: 50,
        points: [pointFrom<LocalPoint>(5, 5), pointFrom<LocalPoint>(105, 55)],
        seed: 39_004,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      const detachedUnnormEls = syncInvalidIndices([unnormArrow, rectA]);
      const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const unnormRes = actionFinalize.perform(
          detachedUnnormEls,
          createAppState({ newElement: unnormArrow }),
          undefined,
          finApp,
        );
        expect(
          unnormRes &&
            !("then" in unnormRes) &&
            unnormRes.appState?.selectedLinearElement?.elementId,
        ).toBe(unnormArrow.id);
        expect(unnormArrow.points[0]).toEqual([0, 0]);
      } finally {
        errSpy.mockRestore();
      }

      // Prototype-inherited key on selectedElementIds must NOT count as a second selected element
      const protoSel = Object.assign(Object.create({ inheritedId: true }), {
        [arrLive.id]: true,
      }) as AppState["selectedElementIds"];
      const protoRes = actionFinalize.perform(
        finScene.getElementsIncludingDeleted(),
        createAppState({ selectedElementIds: protoSel }),
        undefined,
        finApp,
      );
      expect(
        protoRes &&
          !("then" in protoRes) &&
          protoRes.appState?.selectedLinearElement?.elementId,
      ).toBe(arrLive.id);

      // 2. moveArrowAboveBindable: no-op ref identity, framed arrow guard, framed target + trailing boundText,
      //    and edge ordering where arrowBoundText starts AFTER targetIdx
      const lowerBox = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 80,
        height: 50,
        seed: 39_010,
      });
      const movArrow = newArrowElement({
        type: "arrow",
        x: 10,
        y: 10,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(100, 0)],
        seed: 39_011,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      const movArrowTxt = newTextElement({
        x: 40,
        y: 0,
        text: "ArrLbl",
        originalText: "ArrLbl",
        containerId: movArrow.id,
        seed: 39_012,
      });
      movArrow.boundElements = [{ id: movArrowTxt.id, type: "text" }];

      const targetFrame = newFrameElement({
        x: 200,
        y: 0,
        width: 240,
        height: 160,
        seed: 39_013,
      });
      const frameChild = newElement({
        type: "rectangle",
        x: 220,
        y: 20,
        width: 80,
        height: 50,
        frameId: targetFrame.id,
        seed: 39_014,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      // Trailing bound text with frameId: null (tests frameEndBoundText extension)
      const frameChildTrailingTxt = newTextElement({
        x: 230,
        y: 35,
        text: "Trail",
        originalText: "Trail",
        containerId: frameChild.id,
        frameId: null,
        seed: 39_015,
      });
      frameChild.boundElements = [
        { id: frameChildTrailingTxt.id, type: "text" },
      ];

      const framedArrow = newArrowElement({
        type: "arrow",
        x: 230,
        y: 100,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(60, 0)],
        frameId: targetFrame.id,
        seed: 39_016,
      });

      const zScene = new Scene(
        syncInvalidIndices([
          lowerBox,
          movArrow,
          movArrowTxt,
          targetFrame,
          frameChild,
          framedArrow,
          frameChildTrailingTxt,
        ]),
      );
      const pt = pointFrom<GlobalPoint>(10, 10);

      // (a) No-op when arrow already above lowerBox -> exact same array reference
      const beforeNoop = zScene.getElementsIncludingDeleted();
      expect(
        moveArrowAboveBindable(
          pt,
          movArrow,
          beforeNoop,
          zScene.getNonDeletedElementsMap(),
          zScene,
          lowerBox,
        ),
      ).toBe(beforeNoop);

      // (b) Framed arrow hovered over lowerBox outside its frame -> never ripped out!
      expect(
        moveArrowAboveBindable(
          pt,
          framedArrow,
          beforeNoop,
          zScene.getNonDeletedElementsMap(),
          zScene,
          lowerBox,
        ),
      ).toBe(beforeNoop);

      // (c) Framed arrow hovered over its OWN frame -> no-op
      expect(
        moveArrowAboveBindable(
          pt,
          framedArrow,
          beforeNoop,
          zScene.getNonDeletedElementsMap(),
          zScene,
          targetFrame,
        ),
      ).toBe(beforeNoop);

      // (d) Unframed arrow + boundText moved above frameChild -> lands strictly AFTER frameChildTrailingTxt
      const movedEls = moveArrowAboveBindable(
        pt,
        movArrow,
        zScene.getElementsIncludingDeleted(),
        zScene.getNonDeletedElementsMap(),
        zScene,
        frameChild,
      );
      expect(movedEls.length).toBe(7);
      const trailIdx = movedEls.findIndex(
        (e) => e.id === frameChildTrailingTxt.id,
      );
      const arrowIdxAfter = movedEls.findIndex((e) => e.id === movArrow.id);
      const arrowTxtIdxAfter = movedEls.findIndex(
        (e) => e.id === movArrowTxt.id,
      );
      expect(arrowIdxAfter).toBe(trailIdx + 1);
      expect(arrowTxtIdxAfter).toBe(trailIdx + 2);
      validateFractionalIndices(movedEls, {
        shouldThrow: true,
        includeBoundTextValidation: true,
      });

      // (e) Edge ordering where arrowBoundText initially sits AFTER targetIdx
      const edgeArrow = newArrowElement({
        type: "arrow",
        x: 0,
        y: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(50, 0)],
        seed: 39_017,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      const edgeMid = newElement({
        type: "rectangle",
        x: 100,
        y: 0,
        width: 50,
        height: 40,
        seed: 39_018,
      });
      const edgeArrowTxt = newTextElement({
        x: 10,
        y: 0,
        text: "After",
        originalText: "After",
        containerId: edgeArrow.id,
        seed: 39_019,
      });
      edgeArrow.boundElements = [{ id: edgeArrowTxt.id, type: "text" }];
      const edgeTail = newElement({
        type: "rectangle",
        x: 200,
        y: 0,
        width: 50,
        height: 40,
        seed: 39_020,
      });
      const edgeScene = new Scene(
        syncInvalidIndices([edgeArrow, edgeMid, edgeArrowTxt, edgeTail]),
        { skipValidation: true },
      );
      const edgeMoved = moveArrowAboveBindable(
        pt,
        edgeArrow,
        edgeScene.getElementsIncludingDeleted(),
        edgeScene.getNonDeletedElementsMap(),
        edgeScene,
        edgeMid,
      );
      expect(edgeMoved.map((e) => e.id)).toEqual([
        edgeMid.id,
        edgeArrow.id,
        edgeArrowTxt.id,
        edgeTail.id,
      ]);
    });

    it("39b: actionCanvas ZoomToFit parity & subset isolation, actionProperties arrow detached lock guard, and actionLink/ElementLinkDialog parity", () => {
      // 1. actionCanvas ZoomToFit: live scene vs detached array parity + strict-subset arrow bound text isolation
      const zRect = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 100,
        height: 80,
        seed: 39_100,
      });
      const zArrow = newArrowElement({
        type: "arrow",
        x: 400,
        y: 400,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(100, 0)],
        seed: 39_101,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      const zWideLabel = newTextElement({
        x: 350,
        y: 380,
        width: 400,
        height: 40,
        text: "A very wide protruding arrow label",
        originalText: "A very wide protruding arrow label",
        containerId: zArrow.id,
        seed: 39_102,
      });
      zArrow.boundElements = [{ id: zWideLabel.id, type: "text" }];

      const zfScene = new Scene(
        syncInvalidIndices([zRect, zArrow, zWideLabel]),
      );
      const zfState = createAppState({ width: 1200, height: 800 });
      const zfApp = {
        scene: zfScene,
        state: zfState,
        requestUnfollow: () => {},
        isNavigationEnabled: () => true,
        viewport: {
          getOffsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
        },
      } as unknown as AppClassProperties;

      const liveEls = zfScene.getElementsIncludingDeleted();
      const detachedCopy = liveEls.slice();
      for (const act of [
        actionZoomToFit,
        actionZoomToFitSelection,
        actionZoomToFitSelectionInViewport,
      ]) {
        const liveRes = act.perform(liveEls, zfState, undefined, zfApp);
        const detRes = act.perform(detachedCopy, zfState, undefined, zfApp);
        expect(
          liveRes && !("then" in liveRes) && liveRes.appState?.zoom,
        ).toEqual(detRes && !("then" in detRes) && detRes.appState?.zoom);
        expect(
          liveRes && !("then" in liveRes) && liveRes.appState?.scrollX,
        ).toBe(detRes && !("then" in detRes) && detRes.appState?.scrollX);
        expect(
          liveRes && !("then" in liveRes) && liveRes.appState?.scrollY,
        ).toBe(detRes && !("then" in detRes) && detRes.appState?.scrollY);
      }

      // Detached array with completely shifted geometry must NOT read app.scene
      const farRect = newElement({
        type: "rectangle",
        x: 5000,
        y: 5000,
        width: 100,
        height: 80,
        seed: 39_103,
      });
      const detFarRes = actionZoomToFit.perform(
        syncInvalidIndices([farRect]),
        zfState,
        undefined,
        zfApp,
      );
      const liveZoomRes = actionZoomToFit.perform(
        liveEls,
        zfState,
        undefined,
        zfApp,
      );
      expect(
        detFarRes && !("then" in detFarRes) && detFarRes.appState?.scrollX,
      ).not.toBe(
        liveZoomRes &&
          !("then" in liveZoomRes) &&
          liveZoomRes.appState?.scrollX,
      );

      // 2. actionProperties: actionChangeArrowhead & actionChangeArrowType detached lock isolation + selectedLinearElement
      const lockedArrow = newElementWith(zArrow, { locked: true });
      const detachedLockedArrowEls = syncInvalidIndices(
        liveEls.map((e) => (e.id === zArrow.id ? lockedArrow : e)),
      );
      const arrowSelState = createAppState({
        selectedElementIds: { [zArrow.id]: true },
        selectedLinearElement: new LinearElementEditor(
          zArrow,
          zfScene.getNonDeletedElementsMap(),
        ),
      });
      expect(
        actionChangeArrowhead.perform(
          detachedLockedArrowEls,
          arrowSelState,
          { position: "end", type: "triangle" },
          zfApp,
        ),
      ).toBe(false);
      expect(
        actionChangeArrowType.perform(
          detachedLockedArrowEls,
          arrowSelState,
          "sharp",
          zfApp,
        ),
      ).toBe(false);

      // Live scene arrow type toggle updates selectedLinearElement cleanly
      const liveArrowTypeRes = actionChangeArrowType.perform(
        liveEls,
        arrowSelState,
        "sharp",
        zfApp,
      );
      expect(
        liveArrowTypeRes &&
          !("then" in liveArrowTypeRes) &&
          liveArrowTypeRes.appState?.selectedLinearElement?.elementId,
      ).toBe(zArrow.id);
      expect(
        liveArrowTypeRes &&
          !("then" in liveArrowTypeRes) &&
          (liveArrowTypeRes.elements?.[1] as ExcalidrawArrowElement).roundness,
      ).toBeNull();

      // 3. actionLink + Hyperlink + actionElementLink + ElementLinkDialog
      const unlinkedRect = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 80,
        height: 50,
        seed: 39_110,
      });
      const linkedRect = newElement({
        type: "rectangle",
        x: 100,
        y: 0,
        width: 80,
        height: 50,
        link: "https://example.com",
        seed: 39_111,
      });
      const embedEl = newEmbeddableElement({
        type: "embeddable",
        x: 200,
        y: 0,
        width: 100,
        height: 80,
        link: "https://youtube.com/watch?v=test",
        seed: 39_112,
      });
      expect(getContextMenuLabelForElement(undefined)).toBe(
        "labels.link.create",
      );
      expect(getContextMenuLabelForElement(unlinkedRect)).toBe(
        "labels.link.create",
      );
      expect(getContextMenuLabelForElement(linkedRect)).toBe(
        "labels.link.edit",
      );
      expect(getContextMenuLabelForElement(embedEl)).toBe(
        "labels.link.editEmbed",
      );
      expect(
        getContextMenuLabel(
          [unlinkedRect, linkedRect, embedEl],
          createAppState({ selectedElementIds: { [embedEl.id]: true } }),
        ),
      ).toBe("labels.link.editEmbed");

      const linkScene = new Scene(
        syncInvalidIndices([unlinkedRect, linkedRect, embedEl]),
      );
      const linkApp = {
        scene: linkScene,
        state: createAppState(),
        props: {} as AppClassProperties["props"],
        ownerWindow: window,
        scheduleCapture: () => {},
      } as unknown as AppClassProperties;

      const selUnlinked = createAppState({
        selectedElementIds: { [unlinkedRect.id]: true },
      });
      const liveLinkEls = linkScene.getElementsIncludingDeleted();
      // Live scene label says create; detached array where unlinkedRect HAS a link must say edit!
      expect(
        typeof actionLink.label === "function"
          ? actionLink.label(liveLinkEls, selUnlinked, linkApp)
          : "",
      ).toBe("labels.link.create");
      const detachedLinkedEls = syncInvalidIndices(
        liveLinkEls.map((e) =>
          e.id === unlinkedRect.id
            ? newElementWith(e, { link: "https://detached.test" })
            : e,
        ),
      );
      expect(
        typeof actionLink.label === "function"
          ? actionLink.label(detachedLinkedEls, selUnlinked, linkApp)
          : "",
      ).toBe("labels.link.edit");

      // actionCopyElementLink.predicate: live single selection true, detached empty array false
      expect(
        actionCopyElementLink.predicate!(
          liveLinkEls,
          selUnlinked,
          {} as AppClassProperties["props"],
          linkApp,
        ),
      ).toBe(true);
      expect(
        actionCopyElementLink.predicate!(
          syncInvalidIndices([linkedRect]),
          selUnlinked,
          {} as AppClassProperties["props"],
          linkApp,
        ),
      ).toBe(false);

      // ElementLinkDialog uses scene.getSelectedElements(appState) cleanly
      const useAppSpy = vi.spyOn(AppModule, "useApp").mockReturnValue(linkApp);
      try {
        const { container } = rtlRender(
          React.createElement(ElementLinkDialog, {
            sourceElementId: unlinkedRect.id,
            appState: createAppState({
              selectedElementIds: { [linkedRect.id]: true },
              openDialog: {
                name: "elementLinkSelector",
                sourceElementId: unlinkedRect.id,
              },
            }),
            scene: linkScene,
            generateLinkForSelection: (id, type) =>
              `https://excalidraw.test/?${type}=${id}`,
          }),
        );
        const input = container.querySelector(
          ".ElementLinkDialog__input-field input",
        ) as HTMLInputElement | null;
        expect(input?.value).toBe(
          `https://excalidraw.test/?element=${linkedRect.id}`,
        );
      } finally {
        cleanup();
        useAppSpy.mockRestore();
      }
    });
  });
});
