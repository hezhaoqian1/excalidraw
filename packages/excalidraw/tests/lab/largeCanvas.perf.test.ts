import { cleanup, fireEvent, render } from "@testing-library/react";
import React from "react";
import rough from "roughjs/bin/rough";
import { vi } from "vitest";

import {
  DEFAULT_ELEMENT_BACKGROUND_COLOR_PALETTE,
  DEFAULT_ELEMENT_STROKE_COLOR_PALETTE,
  DEFAULT_FONT_FAMILY,
  IMAGE_MIME_TYPES,
  ROUNDNESS,
  SVG_NS,
  THEME,
  arrayToMap,
  getFontString,
  toBrandedType,
} from "@excalidraw/common";
import {
  AppStateDelta,
  CaptureUpdateAction,
  ElementsDelta,
  FlowChartNavigator,
  LinearElementEditor,
  Scene,
  ShapeCache,
  Store,
  StoreChange,
  StoreDelta,
  StoreSnapshot,
  addNewNodes,
  alignElements,
  bindBindingElement,
  bindElementsToFramesAfterDuplication,
  boundsContainBounds,
  charWidth,
  clearElementCanvasCache,
  distanceToElement,
  distributeElements,
  doBoundsIntersect,
  dragSelectedElements,
  duplicateElements,
  elementOverlapsWithFrame,
  elementWithCanvasCache,
  elementsAreInSameGroup,
  elementsOverlappingBBox,
  fixBindingsAfterDeletion,
  frameAndChildrenSelectedTogether,
  generateLinearCollisionShape,
  getAllHoveredElementAtPoint,
  getApproxMinLineWidth,
  getCommonBounds,
  getDraggedElementsBounds,
  getElementAbsoluteCoords,
  getElementBounds,
  getElementLineSegments,
  getElementWithTransformHandleType,
  getElementsInNewFrame,
  getElementsInResizingFrame,
  getElementsOverlappingFrame,
  getElementsWithinSelection,
  getHoveredElementForBinding,
  getMaxCharWidth,
  getMaximumGroups,
  getMinCharWidth,
  getSelectedElements,
  getSelectedElementsByGroup,
  getUnboundArrowEndpointAtPoint,
  getVisibleAndNonSelectedElements,
  getWrappedTextLines,
  handleBindTextResize,
  hitElementBoundText,
  hitElementBoundingBox,
  hitElementItself,
  isArrowElement,
  isBindableElement,
  isBoundToContainer,
  isElementInFrame,
  isElementIntersectingFrame,
  isFrameClippable,
  isFrameLikeElement,
  isNodeInFlowchart,
  isTextElement,
  measureText,
  moveAllLeft,
  moveAllRight,
  moveArrowAboveBindable,
  moveOneLeft,
  moveOneRight,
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
  normalizeStickyNoteBackgroundColor,
  normalizeStickyNoteStrokeColor,
  omitGroupsContainingFrameLikes,
  redrawTextBoundingBox,
  relayoutStickyNotes,
  renderElement,
  replaceAllElementsInFrame,
  resizeMultipleElements,
  resizeSingleElement,
  selectGroup,
  selectGroupsFromGivenElements,
  showSelectedShapeActions,
  syncInvalidIndices,
  syncInvalidIndicesDeterministic,
  syncMovedIndices,
  syncStickyNoteInk,
  transformElements,
  updateBindings,
  updateBoundArrow,
  updateBoundElements,
  updateElbowArrowPoints,
  updateFrameMembershipOfSelectedElements,
  validateFractionalIndices,
  wrapText,
} from "@excalidraw/element";
import {
  PRECISION,
  curve,
  curveClosestParameter,
  curveIntersectLineSegment,
  curveLength,
  curveLengthAtParameter,
  curvePointAtLength,
  curvePointDistance,
  distanceToLineSegment,
  lineSegment,
  pointFrom,
  polygonIncludesPointNonZero,
  polygonSignedArea,
  rangeInclusive,
  rangeIntersection,
  rangesOverlap,
  segmentsIntersectAt,
} from "@excalidraw/math";

import type { Bounds, EditorInterface } from "@excalidraw/common";
import type { Mutable } from "@excalidraw/common/utility-types";
import type { RenderEnvironment } from "@excalidraw/element/renderEnvironment";
import type {
  Arrowhead,
  ElementsMap,
  ExcalidrawArrowElement,
  ExcalidrawBindableElement,
  ExcalidrawDiamondElement,
  ExcalidrawElbowArrowElement,
  ExcalidrawElement,
  ExcalidrawEllipseElement,
  ExcalidrawFrameElement,
  ExcalidrawFrameLikeElement,
  ExcalidrawFreeDrawElement,
  ExcalidrawImageElement,
  ExcalidrawLineElement,
  ExcalidrawRectangleElement,
  ExcalidrawStickyNoteElement,
  ExcalidrawTextElement,
  ExcalidrawTextElementWithContainer,
  FileId,
  FillStyle,
  FixedSegment,
  FontFamilyValues,
  GroupId,
  NonDeleted,
  NonDeletedExcalidrawElement,
  NonDeletedSceneElementsMap,
  OrderedExcalidrawElement,
  SceneElementsMap,
} from "@excalidraw/element/types";
import type { GlobalPoint, LocalPoint, Radians } from "@excalidraw/math";

import {
  SnapCache,
  getElementsCorners,
  getReferenceSnapPoints,
  getSnapDistance,
  getVisibleGaps,
  isSnappingEnabled,
  snapDraggedElements,
} from "../../snapping";
import * as RendererHelpers from "../../renderer/helpers";
import { renderInteractiveScene } from "../../renderer/interactiveScene";
import {
  cancelStaticSceneThrottle,
  renderStaticScene,
} from "../../renderer/staticScene";
import { renderSceneToSvg } from "../../renderer/staticSvgScene";
import { reconcileElements } from "../../data/reconcile";
import { Renderer } from "../../scene/Renderer";
import { getScrollBars } from "../../scene/scrollbars";
import { getDefaultAppState } from "../../appState";
import {
  actionAlignBottom,
  actionAlignHorizontallyCentered,
  actionAlignLeft,
  actionAlignRight,
  actionAlignTop,
  actionAlignVerticallyCentered,
  alignActionsPredicate,
} from "../../actions/actionAlign";
import {
  pushContainerBelowText,
  pushTextAboveContainer,
  wrapTextsInContainers,
} from "../../actions/actionBoundText";
import {
  actionZoomToFit,
  actionZoomToFitSelection,
  actionZoomToFitSelectionInViewport,
} from "../../actions/actionCanvas";
import { actionCut, copyText } from "../../actions/actionClipboard";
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
  changeProperty,
  getFormValue,
} from "../../actions/actionProperties";
import {
  actionCopyStyles,
  actionPasteStyles,
} from "../../actions/actionStyles";
import { actionTextAutoResize } from "../../actions/actionTextAutoResize";
import {
  actionBringForward,
  actionBringToFront,
  actionSendBackward,
  actionSendToBack,
} from "../../actions/actionZindex";
import { ActionManager } from "../../actions/manager";
import { SelectedShapeActions } from "../../components/Actions";
import * as AppModule from "../../components/App";
import { resolveBucketFillInsertionIndex } from "../../components/App.bucketFill";
import { AppDuplicate } from "../../components/App.duplicate";
import { AppFlowchart } from "../../components/App.flowchart";
import {
  AppSelection,
  getSelectionStateAddingElements,
  getSelectionStateForElements,
  getSelectionStateRemovingElements,
  selectGroupsForSelectedElements,
} from "../../components/App.selection";
import { AppSelectionTool } from "../../components/App.selectionTool";
import { AppText } from "../../components/App.text";
import {
  getMostUsedCustomColors,
  isCustomColor,
} from "../../components/ColorPicker/colorPickerUtils";
import { convertElementTypes } from "../../components/ConvertElementTypePopup";
import {
  MinimapRecord,
  createMinimapEndpoint,
} from "../../components/Minimap/minimap-shared.chunk";
import { executeSearch } from "../../components/SearchMenu";
import StatsDragInput from "../../components/Stats/DragInput";
import {
  buildStatsOriginalElementsMap,
  getAtomicUnits,
  moveElementsWithBindings,
} from "../../components/Stats/utils";
import { getShapeActionPredicates } from "../../components/shapeActionPredicates";
import { EraserTrail } from "../../eraser";
import { History } from "../../history";
import { LassoTrail } from "../../lasso";
import { getLassoSelectedElementIds } from "../../lasso/utils";
import { exportScene } from "../../scene/export";

import type App from "../../components/App";
import type { Action, ActionName } from "../../actions/types";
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
import type {
  AppClassProperties,
  AppState,
  BinaryFiles,
  Collaborator,
  DataURL,
  FrameNameBounds,
  KeyboardModifiersObject,
  NormalizedZoomValue,
  PointerDownState,
  SocketId,
} from "../../types";

const SCENE_SEED = 42;
const GRID_COLUMNS = 50;
const GRID_ROWS = 40;
const CELL_WIDTH = 140;
const CELL_HEIGHT = 110;
const TOTAL_ELEMENTS = GRID_COLUMNS * GRID_ROWS;

const STROKE_COLORS = [
  "#1e1e1e",
  "#e03131",
  "#2f9e44",
  "#1971c2",
  "#f08c00",
] as const;

const BACKGROUND_COLORS = [
  "transparent",
  "#ffc9c9",
  "#b2f2bb",
  "#a5d8ff",
  "#ffec99",
] as const;

const FILL_STYLES: readonly FillStyle[] = ["solid", "hachure", "cross-hatch"];

const WORDS = [
  "Idea",
  "Draft",
  "Review",
  "Ship it",
  "Backlog",
  "Q3 plan",
  "API",
  "Users",
] as const;

const createMulberry32 = (initialSeed: number) => {
  let state = initialSeed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

type BenchmarkResult = {
  name: string;
  warmupRuns: number;
  measuredRuns: number;
  medianMs: number;
  p95Ms: number;
  minMs: number;
  maxMs: number;
};

const quantile = (sorted: readonly number[], q: number): number => {
  if (sorted.length === 0) {
    return 0;
  }
  const position = (sorted.length - 1) * q;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
};

const measureBenchmark = (
  name: string,
  warmupRuns: number,
  measuredRuns: number,
  fn: (iteration: number) => void,
  details?: string,
): BenchmarkResult => {
  for (let i = 0; i < warmupRuns; i++) {
    fn(i);
  }

  const samples: number[] = [];
  for (let i = 0; i < measuredRuns; i++) {
    const start = performance.now();
    fn(warmupRuns + i);
    samples.push(performance.now() - start);
  }

  const sorted = [...samples].sort((a, b) => a - b);
  const result: BenchmarkResult = {
    name,
    warmupRuns,
    measuredRuns,
    medianMs: quantile(sorted, 0.5),
    p95Ms: quantile(sorted, 0.95),
    minMs: sorted[0],
    maxMs: sorted[sorted.length - 1],
  };

  const detailSuffix = details ? ` | ${details}` : "";
  console.info(
    `[BENCH] | ${result.name} | median: ${result.medianMs.toFixed(
      2,
    )} ms | p95: ${result.p95Ms.toFixed(2)} ms | min: ${result.minMs.toFixed(
      2,
    )} ms | max: ${result.maxMs.toFixed(2)} ms | runs: ${result.warmupRuns}w/${
      result.measuredRuns
    }m${detailSuffix} |`,
  );

  return result;
};

const createFullAppState = (overrides: Partial<AppState> = {}): AppState => ({
  ...getDefaultAppState(),
  offsetLeft: 0,
  offsetTop: 0,
  width: 1440,
  height: 900,
  ...overrides,
});

const createSnappingApp = (
  state: AppState,
  scene?: Scene,
): AppClassProperties => {
  const partial: Pick<AppClassProperties, "props" | "state" | "scene"> = {
    props: { gridModeEnabled: false } as AppClassProperties["props"],
    state,
    scene: scene ?? new Scene(),
  };
  return partial as AppClassProperties;
};

const createPointerDownState = (scene: Scene): PointerDownState => {
  const state: Pick<PointerDownState, "originalElements"> = {
    originalElements: new Map(
      scene
        .getNonDeletedElements()
        .map((element) => [element.id, { ...element }]),
    ),
  };
  return state as PointerDownState;
};

const assertFiniteCoordinates = (
  elements: Iterable<ExcalidrawElement>,
): void => {
  for (const el of elements) {
    expect(Number.isFinite(el.x)).toBe(true);
    expect(Number.isFinite(el.y)).toBe(true);
    expect(Number.isFinite(el.width)).toBe(true);
    expect(Number.isFinite(el.height)).toBe(true);
    expect(Number.isFinite(el.angle)).toBe(true);
  }
};

const cloneOrderedElements = (
  elements: readonly NonDeleted<OrderedExcalidrawElement>[],
): NonDeleted<OrderedExcalidrawElement>[] =>
  elements.map((el) => ({
    ...el,
    groupIds: [...el.groupIds],
    boundElements: el.boundElements
      ? el.boundElements.map((b) => ({ ...b }))
      : el.boundElements,
  }));

/**
 * Unoptimized primitive geometric oracle for `isElementIntersectingFrame`:
 * tests exact segment-segment intersection against all frame border segments.
 */
const referenceIsElementIntersectingFrame = (
  element: ExcalidrawElement,
  frame: ExcalidrawFrameLikeElement,
  elementsMap: ElementsMap,
): boolean => {
  const frameSegments = getElementLineSegments(frame, elementsMap);
  const elementSegments = getElementLineSegments(element, elementsMap);
  return frameSegments.some((frameSeg) =>
    elementSegments.some((elSeg) => segmentsIntersectAt(frameSeg, elSeg)),
  );
};

/**
 * Unoptimized primitive geometric oracle for `elementOverlapsWithFrame`:
 * matches inside-frame-with-PRECISION || contains-frame || segment-intersection
 * without calling any `frame.ts` fast-path helper.
 */
const referenceElementOverlapsWithFrame = (
  element: ExcalidrawElement,
  frame: ExcalidrawFrameLikeElement,
  elementsMap: ElementsMap,
): boolean => {
  const [fx1, fy1, fx2, fy2] = getElementBounds(frame, elementsMap);
  const [ex1, ey1, ex2, ey2] = getElementBounds(element, elementsMap);
  const insideFrame =
    fx1 - PRECISION <= ex1 &&
    fy1 - PRECISION <= ey1 &&
    fx2 + PRECISION >= ex2 &&
    fy2 + PRECISION >= ey2;
  if (insideFrame) {
    return true;
  }
  if (boundsContainBounds([ex1, ey1, ex2, ey2], [fx1, fy1, fx2, fy2])) {
    return true;
  }
  return referenceIsElementIntersectingFrame(element, frame, elementsMap);
};

const SNAP_VISIBLE_GAPS_LIMIT_PER_AXIS = 99999;

const snapRound = (x: number): number => {
  const factor = 1_000_000;
  return Math.round(x * factor) / factor;
};

type VisibleGapsSet = {
  horizontalGaps: Gap[];
  verticalGaps: Gap[];
};

/**
 * Unoptimized pure-JS reference oracle for `getVisibleGaps`, preserving the
 * exact `++c > VISIBLE_GAPS_LIMIT_PER_AXIS` pair-count break semantics and
 * in-place horizontal -> vertical stable sort order.
 */
const referenceGetVisibleGaps = (
  elements: readonly NonDeletedExcalidrawElement[],
  selectedElements: readonly NonDeletedExcalidrawElement[],
  appState: AppState,
  elementsMap: ElementsMap,
): VisibleGapsSet => {
  const referenceElements: ExcalidrawElement[] =
    getVisibleAndNonSelectedElements(
      elements,
      selectedElements,
      appState,
      elementsMap,
    );

  const referenceBounds: Bounds[] = getMaximumGroups(
    referenceElements,
    elementsMap,
  )
    .filter(
      (elementsGroup) =>
        !(elementsGroup.length === 1 && isBoundToContainer(elementsGroup[0])),
    )
    .map(
      (group) =>
        getCommonBounds(group).map((bound) =>
          snapRound(bound),
        ) as unknown as Bounds,
    );

  const horizontallySorted = referenceBounds.sort((a, b) => a[0] - b[0]);
  const horizontalGaps: Gap[] = [];

  let c = 0;
  horizontal: for (let i = 0; i < horizontallySorted.length; i++) {
    const startBounds = horizontallySorted[i];
    for (let j = i + 1; j < horizontallySorted.length; j++) {
      if (++c > SNAP_VISIBLE_GAPS_LIMIT_PER_AXIS) {
        break horizontal;
      }
      const endBounds = horizontallySorted[j];
      const [, startMinY, startMaxX, startMaxY] = startBounds;
      const [endMinX, endMinY, , endMaxY] = endBounds;
      if (
        startMaxX < endMinX &&
        rangesOverlap(
          rangeInclusive(startMinY, startMaxY),
          rangeInclusive(endMinY, endMaxY),
        )
      ) {
        const overlap = rangeIntersection(
          rangeInclusive(startMinY, startMaxY),
          rangeInclusive(endMinY, endMaxY),
        );
        if (overlap) {
          horizontalGaps.push({
            startBounds,
            endBounds,
            startSide: [
              pointFrom(startMaxX, startMinY),
              pointFrom(startMaxX, startMaxY),
            ],
            endSide: [pointFrom(endMinX, endMinY), pointFrom(endMinX, endMaxY)],
            length: endMinX - startMaxX,
            overlap,
          });
        }
      }
    }
  }

  const verticallySorted = referenceBounds.sort((a, b) => a[1] - b[1]);
  const verticalGaps: Gap[] = [];

  c = 0;
  vertical: for (let i = 0; i < verticallySorted.length; i++) {
    const startBounds = verticallySorted[i];
    for (let j = i + 1; j < verticallySorted.length; j++) {
      if (++c > SNAP_VISIBLE_GAPS_LIMIT_PER_AXIS) {
        break vertical;
      }
      const endBounds = verticallySorted[j];
      const [startMinX, , startMaxX, startMaxY] = startBounds;
      const [endMinX, endMinY, endMaxX] = endBounds;
      if (
        startMaxY < endMinY &&
        rangesOverlap(
          rangeInclusive(startMinX, startMaxX),
          rangeInclusive(endMinX, endMaxX),
        )
      ) {
        const overlap = rangeIntersection(
          rangeInclusive(startMinX, startMaxX),
          rangeInclusive(endMinX, endMaxX),
        );
        if (overlap) {
          verticalGaps.push({
            startBounds,
            endBounds,
            startSide: [
              pointFrom(startMinX, startMaxY),
              pointFrom(startMaxX, startMaxY),
            ],
            endSide: [pointFrom(endMinX, endMinY), pointFrom(endMaxX, endMinY)],
            length: endMinY - startMaxY,
            overlap,
          });
        }
      }
    }
  }

  return { horizontalGaps, verticalGaps };
};

const assertGapArraysEqual = (
  actual: readonly Gap[],
  expected: readonly Gap[],
  label: string,
): void => {
  expect(actual).toHaveLength(expected.length);
  const mismatches: string[] = [];

  for (let i = 0; i < actual.length; i++) {
    const a = actual[i];
    const e = expected[i];
    const sameBounds =
      a.startBounds[0] === e.startBounds[0] &&
      a.startBounds[1] === e.startBounds[1] &&
      a.startBounds[2] === e.startBounds[2] &&
      a.startBounds[3] === e.startBounds[3] &&
      a.endBounds[0] === e.endBounds[0] &&
      a.endBounds[1] === e.endBounds[1] &&
      a.endBounds[2] === e.endBounds[2] &&
      a.endBounds[3] === e.endBounds[3];
    const sameGeom =
      a.length === e.length &&
      a.overlap[0] === e.overlap[0] &&
      a.overlap[1] === e.overlap[1] &&
      a.startSide[0][0] === e.startSide[0][0] &&
      a.startSide[0][1] === e.startSide[0][1] &&
      a.startSide[1][0] === e.startSide[1][0] &&
      a.startSide[1][1] === e.startSide[1][1] &&
      a.endSide[0][0] === e.endSide[0][0] &&
      a.endSide[0][1] === e.endSide[0][1] &&
      a.endSide[1][0] === e.endSide[1][0] &&
      a.endSide[1][1] === e.endSide[1][1];

    if (!sameBounds || !sameGeom) {
      mismatches.push(
        `${label}[${i}]: actual={start:${JSON.stringify(
          a.startBounds,
        )},end:${JSON.stringify(a.endBounds)},len:${
          a.length
        },overlap:${JSON.stringify(
          a.overlap,
        )}} expected={start:${JSON.stringify(
          e.startBounds,
        )},end:${JSON.stringify(e.endBounds)},len:${
          e.length
        },overlap:${JSON.stringify(e.overlap)}}`,
      );
      if (mismatches.length >= 5) {
        break;
      }
    }
  }

  expect(mismatches).toEqual([]);
};

const assertVisibleGapsParity = (
  actual: VisibleGapsSet,
  expected: VisibleGapsSet,
  label: string,
): void => {
  assertGapArraysEqual(
    actual.horizontalGaps,
    expected.horizontalGaps,
    `${label}.horizontalGaps`,
  );
  assertGapArraysEqual(
    actual.verticalGaps,
    expected.verticalGaps,
    `${label}.verticalGaps`,
  );
};

const referenceDedupePoints = (points: GlobalPoint[]): GlobalPoint[] => {
  const map = new Map<string, GlobalPoint>();
  for (const point of points) {
    const key = point.join(",");
    if (!map.has(key)) {
      map.set(key, point);
    }
  }
  return Array.from(map.values());
};

const referenceCreatePointSnapLines = (
  nearestSnapsX: Snaps,
  nearestSnapsY: Snaps,
): PointSnapLine[] => {
  const snapsX: { [key: string]: GlobalPoint[] } = {};
  const snapsY: { [key: string]: GlobalPoint[] } = {};

  for (const snap of nearestSnapsX) {
    if (snap.type === "point") {
      const key = snapRound(snap.points[0][0]);
      if (!snapsX[key]) {
        snapsX[key] = [];
      }
      snapsX[key].push(
        ...snap.points.map((p) =>
          pointFrom<GlobalPoint>(snapRound(p[0]), snapRound(p[1])),
        ),
      );
    }
  }

  for (const snap of nearestSnapsY) {
    if (snap.type === "point") {
      const key = snapRound(snap.points[0][1]);
      if (!snapsY[key]) {
        snapsY[key] = [];
      }
      snapsY[key].push(
        ...snap.points.map((p) =>
          pointFrom<GlobalPoint>(snapRound(p[0]), snapRound(p[1])),
        ),
      );
    }
  }

  return Object.entries(snapsX)
    .map(
      ([key, points]): PointSnapLine => ({
        type: "points",
        points: referenceDedupePoints(
          points
            .map((p) => pointFrom<GlobalPoint>(Number(key), p[1]))
            .sort((a, b) => a[1] - b[1]),
        ),
      }),
    )
    .concat(
      Object.entries(snapsY).map(
        ([key, points]): PointSnapLine => ({
          type: "points",
          points: referenceDedupePoints(
            points
              .map((p) => pointFrom<GlobalPoint>(p[0], Number(key)))
              .sort((a, b) => a[0] - b[0]),
          ),
        }),
      ),
    );
};

const referenceCreateGapSnapLines = (
  selectedElements: readonly NonDeletedExcalidrawElement[],
  dragOffset: { x: number; y: number },
  gapSnaps: readonly GapSnap[],
): GapSnapLine[] => {
  const [minX, minY, maxX, maxY] = getDraggedElementsBounds(
    selectedElements,
    dragOffset,
  );
  const gapSnapLines: GapSnapLine[] = [];

  for (const gapSnap of gapSnaps) {
    const [startMinX, startMinY, startMaxX, startMaxY] =
      gapSnap.gap.startBounds;
    const [endMinX, endMinY, endMaxX, endMaxY] = gapSnap.gap.endBounds;

    const verticalIntersection = rangeIntersection(
      rangeInclusive(minY, maxY),
      gapSnap.gap.overlap,
    );
    const horizontalGapIntersection = rangeIntersection(
      rangeInclusive(minX, maxX),
      gapSnap.gap.overlap,
    );

    switch (gapSnap.direction) {
      case "center_horizontal": {
        if (verticalIntersection) {
          const gapLineY =
            (verticalIntersection[0] + verticalIntersection[1]) / 2;
          gapSnapLines.push(
            {
              type: "gap",
              direction: "horizontal",
              points: [
                pointFrom(gapSnap.gap.startSide[0][0], gapLineY),
                pointFrom(minX, gapLineY),
              ],
            },
            {
              type: "gap",
              direction: "horizontal",
              points: [
                pointFrom(maxX, gapLineY),
                pointFrom(gapSnap.gap.endSide[0][0], gapLineY),
              ],
            },
          );
        }
        break;
      }
      case "center_vertical": {
        if (horizontalGapIntersection) {
          const gapLineX =
            (horizontalGapIntersection[0] + horizontalGapIntersection[1]) / 2;
          gapSnapLines.push(
            {
              type: "gap",
              direction: "vertical",
              points: [
                pointFrom(gapLineX, gapSnap.gap.startSide[0][1]),
                pointFrom(gapLineX, minY),
              ],
            },
            {
              type: "gap",
              direction: "vertical",
              points: [
                pointFrom(gapLineX, maxY),
                pointFrom(gapLineX, gapSnap.gap.endSide[0][1]),
              ],
            },
          );
        }
        break;
      }
      case "side_right": {
        if (verticalIntersection) {
          const gapLineY =
            (verticalIntersection[0] + verticalIntersection[1]) / 2;
          gapSnapLines.push(
            {
              type: "gap",
              direction: "horizontal",
              points: [
                pointFrom(startMaxX, gapLineY),
                pointFrom(endMinX, gapLineY),
              ],
            },
            {
              type: "gap",
              direction: "horizontal",
              points: [pointFrom(endMaxX, gapLineY), pointFrom(minX, gapLineY)],
            },
          );
        }
        break;
      }
      case "side_left": {
        if (verticalIntersection) {
          const gapLineY =
            (verticalIntersection[0] + verticalIntersection[1]) / 2;
          gapSnapLines.push(
            {
              type: "gap",
              direction: "horizontal",
              points: [
                pointFrom(maxX, gapLineY),
                pointFrom(startMinX, gapLineY),
              ],
            },
            {
              type: "gap",
              direction: "horizontal",
              points: [
                pointFrom(startMaxX, gapLineY),
                pointFrom(endMinX, gapLineY),
              ],
            },
          );
        }
        break;
      }
      case "side_top": {
        if (horizontalGapIntersection) {
          const gapLineX =
            (horizontalGapIntersection[0] + horizontalGapIntersection[1]) / 2;
          gapSnapLines.push(
            {
              type: "gap",
              direction: "vertical",
              points: [
                pointFrom(gapLineX, maxY),
                pointFrom(gapLineX, startMinY),
              ],
            },
            {
              type: "gap",
              direction: "vertical",
              points: [
                pointFrom(gapLineX, startMaxY),
                pointFrom(gapLineX, endMinY),
              ],
            },
          );
        }
        break;
      }
      case "side_bottom": {
        if (horizontalGapIntersection) {
          const gapLineX =
            (horizontalGapIntersection[0] + horizontalGapIntersection[1]) / 2;
          gapSnapLines.push(
            {
              type: "gap",
              direction: "vertical",
              points: [
                pointFrom(gapLineX, startMaxY),
                pointFrom(gapLineX, endMinY),
              ],
            },
            {
              type: "gap",
              direction: "vertical",
              points: [pointFrom(gapLineX, endMaxY), pointFrom(gapLineX, minY)],
            },
          );
        }
        break;
      }
    }
  }

  const deduped = new Map<string, GapSnapLine>();
  for (const line of gapSnapLines) {
    const roundedLine: GapSnapLine = {
      ...line,
      points: [
        pointFrom<GlobalPoint>(
          snapRound(line.points[0][0]),
          snapRound(line.points[0][1]),
        ),
        pointFrom<GlobalPoint>(
          snapRound(line.points[1][0]),
          snapRound(line.points[1][1]),
        ),
      ],
    };
    const key = roundedLine.points
      .flat()
      .map((coord) => [snapRound(coord)])
      .join(",");
    if (!deduped.has(key)) {
      deduped.set(key, roundedLine);
    }
  }
  return Array.from(deduped.values());
};

/**
 * Unoptimized naive linear-scan reference oracle for `snapDraggedElements`.
 * Scans `referenceSnapPoints` and `visibleGaps` in exact original array order
 * without consulting `SnapCache`.
 */
const referenceSnapDraggedElements = (
  elements: readonly ExcalidrawElement[],
  rawDragOffset: { x: number; y: number },
  app: AppClassProperties,
  event: KeyboardModifiersObject,
  elementsMap: ElementsMap,
  referenceSnapPoints: readonly GlobalPoint[],
  visibleGaps: VisibleGapsSet,
): {
  snapOffset: { x: number; y: number };
  snapLines: SnapLine[];
} => {
  const appState = app.state;
  const selectedElements = getSelectedElements(elements, appState);
  if (
    !isSnappingEnabled({ app, event, selectedElements }) ||
    selectedElements.length === 0
  ) {
    return { snapOffset: { x: 0, y: 0 }, snapLines: [] };
  }

  const dragOffset = {
    x: snapRound(rawDragOffset.x),
    y: snapRound(rawDragOffset.y),
  };

  const collectNaivePointSnaps = (
    selectionSnapPoints: readonly GlobalPoint[],
    nearestSnapsX: Snaps,
    nearestSnapsY: Snaps,
    minOffset: { x: number; y: number },
  ) => {
    for (const thisSnapPoint of selectionSnapPoints) {
      for (const otherSnapPoint of referenceSnapPoints) {
        const offsetX = snapRound(otherSnapPoint[0] - thisSnapPoint[0]);
        const offsetY = snapRound(otherSnapPoint[1] - thisSnapPoint[1]);

        if (Math.abs(offsetX) <= minOffset.x) {
          if (Math.abs(offsetX) < minOffset.x) {
            nearestSnapsX.length = 0;
          }
          nearestSnapsX.push({
            type: "point",
            points: [thisSnapPoint, otherSnapPoint],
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
            points: [thisSnapPoint, otherSnapPoint],
            offset: offsetY,
          });
          minOffset.y = Math.abs(offsetY);
        }
      }
    }
  };

  const collectNaiveGapSnaps = (
    offset: { x: number; y: number },
    nearestSnapsX: Snaps,
    nearestSnapsY: Snaps,
    minOffset: { x: number; y: number },
  ) => {
    const [minX, minY, maxX, maxY] = getDraggedElementsBounds(
      selectedElements,
      offset,
    ).map((bound) => snapRound(bound));
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;

    for (const gap of visibleGaps.horizontalGaps) {
      if (!rangesOverlap(rangeInclusive(minY, maxY), gap.overlap)) {
        continue;
      }

      const gapMidX = gap.startSide[0][0] + gap.length / 2;
      const centerOffset = snapRound(gapMidX - centerX);
      const gapIsLargerThanSelection = gap.length > maxX - minX;
      if (gapIsLargerThanSelection && Math.abs(centerOffset) <= minOffset.x) {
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

      const [, , endMaxX] = gap.endBounds;
      const sideOffsetRight = snapRound(gap.length - (minX - endMaxX));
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

      const [startMinX] = gap.startBounds;
      const sideOffsetLeft = snapRound(startMinX - maxX - gap.length);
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
        continue;
      }
    }

    for (const gap of visibleGaps.verticalGaps) {
      if (!rangesOverlap(rangeInclusive(minX, maxX), gap.overlap)) {
        continue;
      }

      const gapMidY = gap.startSide[0][1] + gap.length / 2;
      const centerOffset = snapRound(gapMidY - centerY);
      const gapIsLargerThanSelection = gap.length > maxY - minY;
      if (gapIsLargerThanSelection && Math.abs(centerOffset) <= minOffset.y) {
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

      const [, startMinY] = gap.startBounds;
      const sideOffsetTop = snapRound(startMinY - maxY - gap.length);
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

      const [, , , endMaxY] = gap.endBounds;
      const distanceToEndElementY = minY - endMaxY;
      const sideOffsetBottom = snapRound(gap.length - distanceToEndElementY);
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
        continue;
      }
    }
  };

  const nearestSnapsX: Snaps = [];
  const nearestSnapsY: Snaps = [];
  const snapDistance = getSnapDistance(appState.zoom.value);
  const minOffset = { x: snapDistance, y: snapDistance };

  const selectionPoints = getElementsCorners(selectedElements, elementsMap, {
    dragOffset,
  });
  collectNaivePointSnaps(
    selectionPoints,
    nearestSnapsX,
    nearestSnapsY,
    minOffset,
  );
  collectNaiveGapSnaps(dragOffset, nearestSnapsX, nearestSnapsY, minOffset);

  const snapOffset = {
    x: nearestSnapsX[0]?.offset ?? 0,
    y: nearestSnapsY[0]?.offset ?? 0,
  };

  minOffset.x = 0;
  minOffset.y = 0;
  nearestSnapsX.length = 0;
  nearestSnapsY.length = 0;
  const newDragOffset = {
    x: snapRound(dragOffset.x + snapOffset.x),
    y: snapRound(dragOffset.y + snapOffset.y),
  };

  collectNaivePointSnaps(
    getElementsCorners(selectedElements, elementsMap, {
      dragOffset: newDragOffset,
    }),
    nearestSnapsX,
    nearestSnapsY,
    minOffset,
  );
  collectNaiveGapSnaps(newDragOffset, nearestSnapsX, nearestSnapsY, minOffset);

  const pointSnapLines = referenceCreatePointSnapLines(
    nearestSnapsX,
    nearestSnapsY,
  );
  const gapSnapLines = referenceCreateGapSnapLines(
    selectedElements,
    newDragOffset,
    [...nearestSnapsX, ...nearestSnapsY].filter(
      (snap): snap is GapSnap => snap.type === "gap",
    ),
  );

  return {
    snapOffset,
    snapLines: [...pointSnapLines, ...gapSnapLines],
  };
};

type LargeLabScene = {
  elements: readonly NonDeleted<OrderedExcalidrawElement>[];
  cornerFrame: NonDeleted<ExcalidrawFrameElement>;
  boundShapeIds: readonly string[];
  boundArrowIds: readonly string[];
};

const createLargeLabScene = (seed = SCENE_SEED): LargeLabScene => {
  const random = createMulberry32(seed);
  const pick = <T>(list: readonly T[]): T =>
    list[Math.floor(random() * list.length)];

  const rawElements: Mutable<NonDeletedExcalidrawElement>[] = [];
  const bindableShapes: Mutable<NonDeleted<ExcalidrawBindableElement>>[] = [];
  const boundShapeIdSet = new Set<string>();
  const boundArrowIds: string[] = [];

  const frameSpecs = [
    { id: "lab-frame-0", x: 0, y: 0, width: 520, height: 400, name: "Corner" },
    {
      id: "lab-frame-1",
      x: 3500,
      y: 0,
      width: 560,
      height: 440,
      name: "TopRight",
    },
    {
      id: "lab-frame-2",
      x: 0,
      y: 2600,
      width: 560,
      height: 440,
      name: "BottomLeft",
    },
    {
      id: "lab-frame-3",
      x: 4200,
      y: 2800,
      width: 560,
      height: 440,
      name: "BottomRight",
    },
  ] as const;

  const frames: Mutable<NonDeleted<ExcalidrawFrameElement>>[] = frameSpecs.map(
    (spec, index) => {
      const frame = newFrameElement({
        x: spec.x,
        y: spec.y,
        width: spec.width,
        height: spec.height,
        name: spec.name,
        seed: 10_000 + index,
        version: 1,
        versionNonce: 100_000 + index,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      frame.id = spec.id;
      return frame;
    },
  );

  let nextId = 0;
  let rectangleCount = 0;
  const gridSlotsToFill = TOTAL_ELEMENTS - frames.length;

  for (
    let row = 0;
    row < GRID_ROWS && rawElements.length < gridSlotsToFill;
    row++
  ) {
    for (
      let column = 0;
      column < GRID_COLUMNS && rawElements.length < gridSlotsToFill;
      column++
    ) {
      const id = `lab-el-${nextId}`;
      const elSeed = Math.floor(random() * 2 ** 31) || 1;
      const versionNonce = (nextId + 1) * 7919;
      const x = column * CELL_WIDTH;
      const y = row * CELL_HEIGHT;
      const strokeColor = pick(STROKE_COLORS);
      const backgroundColor = pick(BACKGROUND_COLORS);
      const fillStyle = pick(FILL_STYLES);

      // Assign small realistic groups (3 elements per group) to ~15% of slots
      // so snapping & marquee tests exercise grouped elements without
      // collapsing the entire viewport into a few giant group bounds.
      const groupIds =
        column % 20 >= 17 && row % 2 === 0
          ? [`lab-small-group-${row}-${Math.floor(column / 20)}`]
          : [];

      const kind = random();
      let createdElement: Mutable<NonDeletedExcalidrawElement>;

      if (kind < 0.35) {
        const isRotated = rectangleCount % 2 === 1;
        rectangleCount++;
        const angle = (
          isRotated ? 0.2 + random() * (Math.PI - 0.4) : 0
        ) as Radians;
        const rect = newElement({
          type: "rectangle",
          x,
          y,
          width: 100,
          height: 70,
          angle,
          strokeColor,
          backgroundColor,
          fillStyle,
          strokeWidth: 2,
          roughness: 1,
          roundness: { type: ROUNDNESS.ADAPTIVE_RADIUS },
          groupIds,
          seed: elSeed,
          version: 1,
          versionNonce,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        rect.id = id;
        bindableShapes.push(rect);
        createdElement = rect;
      } else if (kind < 0.5) {
        const angle = (
          random() < 0.5 ? 0.15 + random() * (Math.PI - 0.3) : 0
        ) as Radians;
        const ellipse = newElement({
          type: "ellipse",
          x,
          y,
          width: 100,
          height: 70,
          angle,
          strokeColor,
          backgroundColor,
          fillStyle,
          strokeWidth: 2,
          roughness: 1,
          groupIds,
          seed: elSeed,
          version: 1,
          versionNonce,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawEllipseElement>>;
        ellipse.id = id;
        bindableShapes.push(ellipse);
        createdElement = ellipse;
      } else if (kind < 0.6) {
        const angle = (
          random() < 0.35 ? 0.25 + random() * (Math.PI - 0.5) : 0
        ) as Radians;
        const diamond = newElement({
          type: "diamond",
          x,
          y,
          width: 100,
          height: 70,
          angle,
          strokeColor,
          backgroundColor,
          fillStyle,
          strokeWidth: 2,
          roughness: 1,
          roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
          groupIds,
          seed: elSeed,
          version: 1,
          versionNonce,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawDiamondElement>>;
        diamond.id = id;
        bindableShapes.push(diamond);
        createdElement = diamond;
      } else if (kind < 0.75) {
        const text = pick(WORDS);
        const textEl = newTextElement({
          x,
          y,
          text,
          originalText: text,
          fontSize: 20,
          fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
          strokeColor,
          backgroundColor: "transparent",
          groupIds,
          seed: elSeed,
          version: 1,
          versionNonce,
          created: 1,
        }) as Mutable<NonDeletedExcalidrawElement>;
        textEl.id = id;
        textEl.width = text.length * 11;
        textEl.height = 25;
        createdElement = textEl;
      } else if (kind < 0.85) {
        const arrow = newArrowElement({
          type: "arrow",
          x,
          y,
          width: 100,
          height: 70,
          strokeColor,
          backgroundColor: "transparent",
          strokeWidth: 2,
          roughness: 1,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(50, random() * 70 - 35),
            pointFrom<LocalPoint>(100, 70),
          ],
          endArrowhead: "arrow",
          elbowed: false,
          seed: elSeed,
          version: 1,
          versionNonce,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
        arrow.id = id;

        // Bind arrows to distinct pairs of previously created bindable shapes
        // so we accumulate >= 200 bound shapes connected by >= 100 bound arrows.
        const pairIndex = boundArrowIds.length;
        const startShape = bindableShapes[pairIndex * 2];
        const endShape = bindableShapes[pairIndex * 2 + 1];
        if (startShape && endShape) {
          const sx = startShape.x + startShape.width;
          const sy = startShape.y + startShape.height / 2;
          const ex = endShape.x;
          const ey = endShape.y + endShape.height / 2;
          const dx = ex - sx;
          const dy = ey - sy;

          arrow.x = sx;
          arrow.y = sy;
          arrow.width = Math.abs(dx);
          arrow.height = Math.abs(dy);
          arrow.points = [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(dx / 2, dy / 2 + (random() * 20 - 10)),
            pointFrom<LocalPoint>(dx, dy),
          ];
          arrow.startBinding = {
            elementId: startShape.id,
            fixedPoint: [1, 0.5],
            mode: "orbit",
          };
          arrow.endBinding = {
            elementId: endShape.id,
            fixedPoint: [0, 0.5],
            mode: "orbit",
          };

          startShape.boundElements = [
            ...(startShape.boundElements ?? []),
            { id: arrow.id, type: "arrow" },
          ];
          endShape.boundElements = [
            ...(endShape.boundElements ?? []),
            { id: arrow.id, type: "arrow" },
          ];
          boundShapeIdSet.add(startShape.id);
          boundShapeIdSet.add(endShape.id);
          boundArrowIds.push(arrow.id);
        }

        createdElement = arrow;
      } else if (kind < 0.9) {
        const line = newLinearElement({
          type: "line",
          x,
          y,
          width: 100,
          height: 70,
          strokeColor,
          backgroundColor: "transparent",
          strokeWidth: 2,
          roughness: 1,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(50, random() * 70 - 35),
            pointFrom<LocalPoint>(100, 70),
          ],
          groupIds,
          seed: elSeed,
          version: 1,
          versionNonce,
          created: 1,
        }) as Mutable<NonDeletedExcalidrawElement>;
        line.id = id;
        createdElement = line;
      } else {
        const points: LocalPoint[] = Array.from({ length: 40 }, (_, index) =>
          pointFrom<LocalPoint>(
            index * 2.5,
            35 + Math.sin(index / 3) * 30 * random(),
          ),
        );
        const freedraw = newFreeDrawElement({
          type: "freedraw",
          x,
          y,
          width: 100,
          height: 70,
          strokeColor,
          backgroundColor: "transparent",
          strokeWidth: 2,
          roughness: 1,
          points,
          pressures: [],
          simulatePressure: true,
          groupIds,
          seed: elSeed,
          version: 1,
          versionNonce,
          created: 1,
        }) as Mutable<NonDeletedExcalidrawElement>;
        freedraw.id = id;
        createdElement = freedraw;
      }

      rawElements.push(createdElement);
      nextId++;
    }
  }

  const orderedElements = syncInvalidIndices([
    ...frames,
    ...rawElements,
  ]) as readonly NonDeleted<OrderedExcalidrawElement>[];

  return {
    elements: orderedElements,
    cornerFrame: frames[0],
    boundShapeIds: Array.from(boundShapeIdSet),
    boundArrowIds,
  };
};

describe("Large Canvas (2,000 elements) Quantitative Performance Benchmarks", () => {
  const labScene = createLargeLabScene(SCENE_SEED);

  afterEach(() => {
    SnapCache.destroy();
  });

  it("constructs a valid deterministic 2,000-element scene with mixed types, rotations, bindings, groups, and frames", () => {
    expect(labScene.elements).toHaveLength(TOTAL_ELEMENTS);
    assertFiniteCoordinates(labScene.elements);

    const typeCounts = new Map<string, number>();
    let rotatedRects = 0;
    let totalRects = 0;
    let groupedCount = 0;

    for (const el of labScene.elements) {
      typeCounts.set(el.type, (typeCounts.get(el.type) ?? 0) + 1);
      if (el.type === "rectangle") {
        totalRects++;
        if (el.angle !== 0) {
          rotatedRects++;
        }
      }
      if (el.groupIds.length > 0) {
        groupedCount++;
      }
    }

    expect(typeCounts.get("rectangle")).toBeGreaterThan(500);
    expect(rotatedRects).toBe(Math.floor(totalRects / 2));
    expect(typeCounts.get("ellipse")).toBeGreaterThan(200);
    expect(typeCounts.get("diamond")).toBeGreaterThan(100);
    expect(typeCounts.get("text")).toBeGreaterThan(200);
    expect(typeCounts.get("arrow")).toBeGreaterThan(120);
    expect(typeCounts.get("line")).toBeGreaterThan(50);
    expect(typeCounts.get("freedraw")).toBeGreaterThan(100);
    expect(typeCounts.get("frame")).toBe(4);
    expect(groupedCount).toBeGreaterThan(100);
    expect(labScene.boundShapeIds.length).toBeGreaterThanOrEqual(200);
    expect(labScene.boundArrowIds.length).toBeGreaterThanOrEqual(100);
  });

  it("1. Viewport Culling: Renderer.getRenderableElements across 20 simulated pan/zoom frames", () => {
    const scene = new Scene(labScene.elements, { skipValidation: true });
    const renderer = new Renderer(scene);

    const frames = Array.from({ length: 20 }, (_, i) => {
      const zoomValue = (0.35 + (i % 5) * 0.25) as NormalizedZoomValue;
      return {
        zoom: { value: zoomValue },
        offsetLeft: 0,
        offsetTop: 0,
        scrollX: -200 - i * 180,
        scrollY: -150 - (i % 10) * 160,
        width: 1440,
        height: 900,
        editingTextElement: null,
        newElement: null,
        selectedElements: [] as readonly NonDeletedExcalidrawElement[],
        selectedElementsAreBeingDragged: false,
        frameToHighlight: null,
      };
    });

    let lastTotalVisible = 0;
    let lastMinVisible = Infinity;
    let lastMaxVisible = 0;

    const bench = measureBenchmark(
      "1. Viewport Culling (20 pan/zoom frames, 2000 els)",
      1,
      5,
      () => {
        let totalVisible = 0;
        let minVisible = Infinity;
        let maxVisible = 0;
        for (const frameOpts of frames) {
          const { visibleElements } = renderer.getRenderableElements(frameOpts);
          const count = visibleElements.length;
          totalVisible += count;
          if (count < minVisible) {
            minVisible = count;
          }
          if (count > maxVisible) {
            maxVisible = count;
          }
        }
        lastTotalVisible = totalVisible;
        lastMinVisible = minVisible;
        lastMaxVisible = maxVisible;
      },
    );

    expect(bench.medianMs).toBeGreaterThanOrEqual(0);
    expect(lastTotalVisible).toBeGreaterThan(200);
    expect(lastMinVisible).toBeGreaterThan(0);
    expect(lastMaxVisible).toBeLessThanOrEqual(TOTAL_ELEMENTS);
    console.info(
      `[BENCH-DETAIL] Viewport Culling visible/frame: min=${lastMinVisible}, avg=${(
        lastTotalVisible / frames.length
      ).toFixed(1)}, max=${lastMaxVisible}`,
    );
  });

  it("2. Marquee Overlap Selection: elementsOverlappingBBox on ~400-600 elements of 2,000", () => {
    const elementsMap = arrayToMap(labScene.elements);
    // Columns 10..31 (22 cols) x Rows 8..27 (20 rows) => ~440-550 overlapping elements
    const selectionBounds: Bounds = [
      10 * CELL_WIDTH - 20,
      8 * CELL_HEIGHT - 20,
      32 * CELL_WIDTH + 20,
      28 * CELL_HEIGHT + 20,
    ];

    let selected: readonly NonDeleted<OrderedExcalidrawElement>[] = [];

    const bench = measureBenchmark(
      "2. Marquee Overlap Selection (2000 els, ~500 hit)",
      1,
      5,
      () => {
        selected = elementsOverlappingBBox({
          elements: labScene.elements,
          elementsMap,
          bounds: selectionBounds,
          type: "overlap",
          includeStroke: true,
        });
      },
    );

    expect(bench.medianMs).toBeGreaterThanOrEqual(0);
    expect(selected.length).toBeGreaterThanOrEqual(400);
    expect(selected.length).toBeLessThanOrEqual(650);
    assertFiniteCoordinates(selected);
    console.info(
      `[BENCH-DETAIL] Marquee Overlap selectedCount=${selected.length} / ${labScene.elements.length}`,
    );
  });

  it("3. Alignment Snapping: SnapCache setup + 10 snapDraggedElements calls on 400 visible elements", () => {
    // Select 400 non-frame elements inside a 20x20 visible viewport region
    const visibleSubset = labScene.elements
      .filter(
        (el) =>
          el.type !== "frame" &&
          el.x >= 0 &&
          el.x < 20 * CELL_WIDTH &&
          el.y >= 0 &&
          el.y < 20 * CELL_HEIGHT,
      )
      .slice(0, 400);

    expect(visibleSubset).toHaveLength(400);

    const draggedElement = visibleSubset.find((el) => el.type === "rectangle");
    expect(draggedElement).toBeDefined();
    if (!draggedElement) {
      throw new Error("Expected at least one rectangle in visible subset");
    }

    const subsetMap = arrayToMap(visibleSubset);
    const snapAppState = createFullAppState({
      width: 20 * CELL_WIDTH + 200,
      height: 20 * CELL_HEIGHT + 200,
      scrollX: 100,
      scrollY: 100,
      zoom: { value: 1 as NormalizedZoomValue },
      objectsSnapModeEnabled: true,
      gridModeEnabled: false,
      selectedElementIds: { [draggedElement.id]: true },
      selectedElementsAreBeingDragged: true,
    });
    const snapApp = createSnappingApp(snapAppState);
    const noModifiers: KeyboardModifiersObject = {
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      metaKey: false,
    };
    const mutableSubset = [...visibleSubset];
    const selectedElements = [draggedElement];

    let horizontalGapCount = 0;
    let verticalGapCount = 0;
    let referencePointCount = 0;
    let snapLineTotal = 0;

    const bench = measureBenchmark(
      "3. Alignment Snapping (400 visible els, cache + 10 drags)",
      1,
      3,
      () => {
        SnapCache.destroy();
        const visibleGaps = getVisibleGaps(
          visibleSubset,
          selectedElements,
          snapAppState,
          subsetMap,
        );
        SnapCache.setVisibleGaps(visibleGaps);

        const referenceSnapPoints = getReferenceSnapPoints(
          visibleSubset,
          selectedElements,
          snapAppState,
          subsetMap,
        );
        SnapCache.setReferenceSnapPoints(referenceSnapPoints);

        horizontalGapCount = visibleGaps.horizontalGaps.length;
        verticalGapCount = visibleGaps.verticalGaps.length;
        referencePointCount = referenceSnapPoints.length;

        let stepSnapLines = 0;
        for (let step = 0; step < 10; step++) {
          const { snapOffset, snapLines } = snapDraggedElements(
            mutableSubset,
            { x: step * 7 + 3, y: step * 5 + 2 },
            snapApp,
            noModifiers,
            subsetMap,
          );
          expect(Number.isFinite(snapOffset.x)).toBe(true);
          expect(Number.isFinite(snapOffset.y)).toBe(true);
          stepSnapLines += snapLines.length;
        }
        snapLineTotal = stepSnapLines;
      },
    );

    expect(bench.medianMs).toBeGreaterThanOrEqual(0);
    expect(horizontalGapCount).toBeGreaterThan(0);
    expect(verticalGapCount).toBeGreaterThan(0);
    expect(referencePointCount).toBeGreaterThan(500);
    console.info(
      `[BENCH-DETAIL] Alignment Snapping: horizontalGaps=${horizontalGapCount}, verticalGaps=${verticalGapCount}, totalGaps=${
        horizontalGapCount + verticalGapCount
      }, referenceSnapPoints=${referencePointCount}, snapLines(10 drags)=${snapLineTotal}`,
    );

    // -------------------------------------------------------------------------
    // Strict mathematical parity checks (outside the timed Bench #3 loop)
    // -------------------------------------------------------------------------

    // 3A. Exact `getVisibleGaps` parity against pure-JS reference oracle on Bench #3's 400 elements
    const actualBenchGaps = getVisibleGaps(
      visibleSubset,
      selectedElements,
      snapAppState,
      subsetMap,
    );
    const oracleBenchGaps = referenceGetVisibleGaps(
      visibleSubset,
      selectedElements,
      snapAppState,
      subsetMap,
    );
    assertVisibleGapsParity(
      actualBenchGaps,
      oracleBenchGaps,
      "Bench #3 400-element visibleSubset",
    );

    // 3B. Exact `++c > VISIBLE_GAPS_LIMIT_PER_AXIS` (99,999 pair-count) overflow parity probe
    //     23 cols x 20 rows = 460 ungrouped rects => 460*459/2 = 105,570 pairs/axis > 99,999
    const overflowCols = 23;
    const overflowRows = 20;
    const overflowElements: NonDeleted<ExcalidrawRectangleElement>[] = [];
    for (let r = 0; r < overflowRows; r++) {
      for (let col = 0; col < overflowCols; col++) {
        const idx = r * overflowCols + col;
        const rect = newElement({
          type: "rectangle",
          x: col * 140,
          y: r * 110,
          width: 100,
          height: 70,
          seed: 31_000 + idx,
          version: 1,
          versionNonce: 31_000 + idx,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        rect.id = `snap-overflow-${idx}`;
        overflowElements.push(rect);
      }
    }
    const overflowMap = arrayToMap(overflowElements);
    const overflowAppState = createFullAppState({
      width: overflowCols * 140 + 400,
      height: overflowRows * 110 + 400,
      scrollX: 100,
      scrollY: 100,
      zoom: { value: 1 as NormalizedZoomValue },
      objectsSnapModeEnabled: true,
      gridModeEnabled: false,
    });
    const actualOverflowGaps = getVisibleGaps(
      overflowElements,
      [],
      overflowAppState,
      overflowMap,
    );
    const oracleOverflowGaps = referenceGetVisibleGaps(
      overflowElements,
      [],
      overflowAppState,
      overflowMap,
    );
    // Uncapped 23x20 grid would yield 20*(23*22/2)=5060 horizontal and 23*(20*19/2)=4370 vertical gaps
    expect(actualOverflowGaps.horizontalGaps.length).toBeGreaterThan(0);
    expect(actualOverflowGaps.horizontalGaps.length).toBeLessThan(5_060);
    expect(actualOverflowGaps.verticalGaps.length).toBeGreaterThan(0);
    expect(actualOverflowGaps.verticalGaps.length).toBeLessThan(4_370);
    assertVisibleGapsParity(
      actualOverflowGaps,
      oracleOverflowGaps,
      "460-element VISIBLE_GAPS_LIMIT_PER_AXIS overflow",
    );

    // 3C. End-to-end `snapDraggedElements` naive linear-scan parity across all 10 Bench #3 drag steps
    SnapCache.destroy();
    SnapCache.setVisibleGaps(actualBenchGaps);
    const actualBenchRefPoints = getReferenceSnapPoints(
      visibleSubset,
      selectedElements,
      snapAppState,
      subsetMap,
    );
    SnapCache.setReferenceSnapPoints(actualBenchRefPoints);

    for (let step = 0; step < 10; step++) {
      const offset = { x: step * 7 + 3, y: step * 5 + 2 };
      const actual = snapDraggedElements(
        mutableSubset,
        { ...offset },
        snapApp,
        noModifiers,
        subsetMap,
      );
      const oracle = referenceSnapDraggedElements(
        mutableSubset,
        { ...offset },
        snapApp,
        noModifiers,
        subsetMap,
        actualBenchRefPoints,
        oracleBenchGaps,
      );
      expect(actual.snapOffset).toEqual(oracle.snapOffset);
      expect(actual.snapLines).toEqual(oracle.snapLines);
    }

    // 3D. Targeted equal-distance tie-break parity probes (point `origIndex` + symmetric gaps)
    const makeProbeRect = (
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

    const runTieBreakProbe = (
      label: string,
      sceneElements: readonly NonDeleted<ExcalidrawRectangleElement>[],
      dragged: NonDeleted<ExcalidrawRectangleElement>,
      dragOffset: { x: number; y: number },
      expectedOffset: { x: number; y: number },
    ) => {
      const probeMap = arrayToMap(sceneElements);
      const probeAppState = createFullAppState({
        width: 1200,
        height: 1200,
        scrollX: 200,
        scrollY: 200,
        zoom: { value: 1 as NormalizedZoomValue },
        objectsSnapModeEnabled: true,
        gridModeEnabled: false,
        selectedElementIds: { [dragged.id]: true },
        selectedElementsAreBeingDragged: true,
      });
      const probeApp = createSnappingApp(probeAppState);

      SnapCache.destroy();
      const probeGaps = getVisibleGaps(
        sceneElements,
        [dragged],
        probeAppState,
        probeMap,
      );
      const oracleProbeGaps = referenceGetVisibleGaps(
        sceneElements,
        [dragged],
        probeAppState,
        probeMap,
      );
      assertVisibleGapsParity(probeGaps, oracleProbeGaps, label);
      SnapCache.setVisibleGaps(probeGaps);

      const probeRefPoints = getReferenceSnapPoints(
        sceneElements,
        [dragged],
        probeAppState,
        probeMap,
      );
      SnapCache.setReferenceSnapPoints(probeRefPoints);

      const actual = snapDraggedElements(
        [...sceneElements],
        { ...dragOffset },
        probeApp,
        noModifiers,
        probeMap,
      );
      const oracle = referenceSnapDraggedElements(
        sceneElements,
        { ...dragOffset },
        probeApp,
        noModifiers,
        probeMap,
        probeRefPoints,
        oracleProbeGaps,
      );

      expect(actual.snapOffset).toEqual(expectedOffset);
      expect(actual.snapOffset).toEqual(oracle.snapOffset);
      expect(actual.snapLines).toEqual(oracle.snapLines);
      expect(actual.snapLines.length).toBeGreaterThan(0);
    };

    // Probe 1: Symmetric X reference points at x = 100 and x = 110 (both ascending & descending order)
    //          testing dragged center, left edge, and right edge equidistant +-5 around x = 105
    const refX100 = makeProbeRect("tie-ref-x100", 0, 0, 100, 40, 32_001);
    const refX110 = makeProbeRect("tie-ref-x110", 110, 0, 120, 40, 32_002);
    const draggedXCenter = makeProbeRect(
      "tie-drag-x-center",
      85,
      200,
      40,
      40,
      32_003,
    );
    const draggedXLeft = makeProbeRect(
      "tie-drag-x-left",
      105,
      200,
      40,
      40,
      32_004,
    );
    const draggedXRight = makeProbeRect(
      "tie-drag-x-right",
      65,
      200,
      40,
      40,
      32_005,
    );

    for (const [tag, dragged] of [
      ["center", draggedXCenter],
      ["left-edge", draggedXLeft],
      ["right-edge", draggedXRight],
    ] as const) {
      runTieBreakProbe(
        `X-point tie (${tag}, ascending [100,110])`,
        [refX100, refX110, dragged],
        dragged,
        { x: 0, y: 0 },
        { x: -5, y: 0 },
      );
      runTieBreakProbe(
        `X-point tie (${tag}, descending [110,100])`,
        [refX110, refX100, dragged],
        dragged,
        { x: 0, y: 0 },
        { x: 5, y: 0 },
      );
    }

    // Probe 2: Symmetric Y reference points at y = 100 and y = 110 (ascending & descending order)
    const refY100 = makeProbeRect("tie-ref-y100", 0, 0, 40, 100, 32_011);
    const refY110 = makeProbeRect("tie-ref-y110", 0, 110, 40, 120, 32_012);
    const draggedYCenter = makeProbeRect(
      "tie-drag-y-center",
      200,
      85,
      40,
      40,
      32_013,
    );
    runTieBreakProbe(
      "Y-point tie (center, ascending [100,110])",
      [refY100, refY110, draggedYCenter],
      draggedYCenter,
      { x: 0, y: 0 },
      { x: 0, y: -5 },
    );
    runTieBreakProbe(
      "Y-point tie (center, descending [110,100])",
      [refY110, refY100, draggedYCenter],
      draggedYCenter,
      { x: 0, y: 0 },
      { x: 0, y: 5 },
    );

    // Probe 3: Symmetric HORIZONTAL gaps with equal |offset| = 5 (both -5 first and +5 first)
    const hGapA1 = makeProbeRect("tie-hgap-a1", 0, 0, 40, 50, 32_021);
    const hGapA2 = makeProbeRect("tie-hgap-a2", 140, 0, 40, 50, 32_022);
    const hGapB1After = makeProbeRect(
      "tie-hgap-b1-after",
      10,
      150,
      40,
      50,
      32_023,
    );
    const hGapB1Before = makeProbeRect(
      "tie-hgap-b1-before",
      -10,
      150,
      60,
      50,
      32_024,
    );
    const hGapB2 = makeProbeRect("tie-hgap-b2", 150, 150, 40, 50, 32_025);
    const draggedHGap = makeProbeRect("tie-drag-hgap", 75, 35, 40, 130, 32_026);

    runTieBreakProbe(
      "Horizontal gap tie (-5 first)",
      [hGapA1, hGapA2, hGapB1After, hGapB2, draggedHGap],
      draggedHGap,
      { x: 0, y: 0 },
      { x: -5, y: 0 },
    );
    runTieBreakProbe(
      "Horizontal gap tie (+5 first)",
      [hGapA1, hGapA2, hGapB1Before, hGapB2, draggedHGap],
      draggedHGap,
      { x: 0, y: 0 },
      { x: 5, y: 0 },
    );

    // Probe 4: Symmetric VERTICAL gaps with equal |offset| = 5 (both -5 first and +5 first)
    const vGapA1 = makeProbeRect("tie-vgap-a1", 0, 0, 50, 40, 32_031);
    const vGapA2 = makeProbeRect("tie-vgap-a2", 0, 140, 50, 40, 32_032);
    const vGapB1After = makeProbeRect(
      "tie-vgap-b1-after",
      150,
      10,
      50,
      40,
      32_033,
    );
    const vGapB1Before = makeProbeRect(
      "tie-vgap-b1-before",
      150,
      -10,
      50,
      60,
      32_034,
    );
    const vGapB2 = makeProbeRect("tie-vgap-b2", 150, 150, 50, 40, 32_035);
    const draggedVGap = makeProbeRect("tie-drag-vgap", 35, 75, 130, 40, 32_036);

    runTieBreakProbe(
      "Vertical gap tie (-5 first)",
      [vGapA1, vGapA2, vGapB1After, vGapB2, draggedVGap],
      draggedVGap,
      { x: 0, y: 0 },
      { x: 0, y: -5 },
    );
    runTieBreakProbe(
      "Vertical gap tie (+5 first)",
      [vGapA1, vGapA2, vGapB1Before, vGapB2, draggedVGap],
      draggedVGap,
      { x: 0, y: 0 },
      { x: 0, y: 5 },
    );

    // Probe 5: Point-vs-Gap equal-|offset| precedence (+5 point snap beats -5 horizontal gap)
    const refPointTie = makeProbeRect("tie-ref-pt", 120, 400, 40, 40, 32_041);
    runTieBreakProbe(
      "Point-vs-Gap equal-|offset| precedence (+5 point vs -5 gap)",
      [hGapA1, hGapA2, hGapB1After, hGapB2, refPointTie, draggedHGap],
      draggedHGap,
      { x: 0, y: 0 },
      { x: 5, y: 0 },
    );
  });

  it("4. Frame Overlap Check: elementOverlapsWithFrame across all 2,000 elements vs corner frame + exact geometric parity", () => {
    const elementsMap = arrayToMap(labScene.elements);
    const frame = labScene.cornerFrame;
    const candidates = labScene.elements.filter((el) => el.id !== frame.id);

    let overlapCount = 0;

    const bench = measureBenchmark(
      "4. Frame Overlap Check (1999 els vs corner frame)",
      1,
      5,
      () => {
        let count = 0;
        for (const element of candidates) {
          if (elementOverlapsWithFrame(element, frame, elementsMap)) {
            count++;
          }
        }
        overlapCount = count;
      },
    );

    expect(bench.medianMs).toBeGreaterThanOrEqual(0);
    expect(overlapCount).toBeGreaterThan(5);
    expect(overlapCount).toBeLessThan(150);

    // Byte-exact parity against unoptimized primitive geometric oracle across all 1,999 candidates
    const actualOverlapIds: string[] = [];
    const oracleOverlapIds: string[] = [];
    const actualIntersectIds: string[] = [];
    const oracleIntersectIds: string[] = [];

    for (const element of candidates) {
      if (elementOverlapsWithFrame(element, frame, elementsMap)) {
        actualOverlapIds.push(element.id);
      }
      if (referenceElementOverlapsWithFrame(element, frame, elementsMap)) {
        oracleOverlapIds.push(element.id);
      }
      if (isElementIntersectingFrame(element, frame, elementsMap)) {
        actualIntersectIds.push(element.id);
      }
      if (referenceIsElementIntersectingFrame(element, frame, elementsMap)) {
        oracleIntersectIds.push(element.id);
      }
    }

    actualOverlapIds.sort();
    oracleOverlapIds.sort();
    actualIntersectIds.sort();
    oracleIntersectIds.sort();

    expect(actualOverlapIds).toEqual(oracleOverlapIds);
    expect(actualIntersectIds).toEqual(oracleIntersectIds);
    expect(actualOverlapIds).toHaveLength(overlapCount);

    // Explicit boundary probes around cornerFrame [0..520] x [0..400]:
    // 1. AABB-overlap / true-rotated-disjoint false-positive probe (rotated -pi/4 near (520,400))
    const rotatedAabbFalsePositive = newElement({
      type: "rectangle",
      x: 475,
      y: 435,
      width: 200,
      height: 40,
      angle: (-Math.PI / 4) as Radians,
      seed: 4401,
      version: 1,
      versionNonce: 4401,
      created: 1,
    }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
    rotatedAabbFalsePositive.id = "probe-rot-aabb-fp";

    // 2. Center outside frame (555, 200) whose rotated corner crosses x = 520 into frame
    const rotatedCornerCrossing = newElement({
      type: "rectangle",
      x: 475,
      y: 170,
      width: 160,
      height: 60,
      angle: (Math.PI / 4) as Radians,
      seed: 4402,
      version: 1,
      versionNonce: 4402,
      created: 1,
    }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
    rotatedCornerCrossing.id = "probe-rot-crossing";

    // 3. Element completely containing cornerFrame
    const enclosingRect = newElement({
      type: "rectangle",
      x: -80,
      y: -80,
      width: 700,
      height: 560,
      seed: 4403,
      version: 1,
      versionNonce: 4403,
      created: 1,
    }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
    enclosingRect.id = "probe-enclosing";

    // 4. Element strictly inside cornerFrame
    const strictlyInsideRect = newElement({
      type: "rectangle",
      x: 100,
      y: 100,
      width: 60,
      height: 40,
      seed: 4404,
      version: 1,
      versionNonce: 4404,
      created: 1,
    }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
    strictlyInsideRect.id = "probe-strict-inside";

    const probeElements: readonly ExcalidrawElement[] = [
      frame,
      rotatedAabbFalsePositive,
      rotatedCornerCrossing,
      enclosingRect,
      strictlyInsideRect,
    ];
    const probeMap: ElementsMap = new Map<string, ExcalidrawElement>(
      probeElements.map((el) => [el.id, el]),
    );

    // Confirm probe 1 really has an overlapping AABB yet is geometrically disjoint
    expect(
      doBoundsIntersect(
        getElementBounds(rotatedAabbFalsePositive, probeMap),
        getElementBounds(frame, probeMap),
      ),
    ).toBe(true);
    expect(
      isElementIntersectingFrame(rotatedAabbFalsePositive, frame, probeMap),
    ).toBe(false);
    expect(
      elementOverlapsWithFrame(rotatedAabbFalsePositive, frame, probeMap),
    ).toBe(false);

    expect(
      isElementIntersectingFrame(rotatedCornerCrossing, frame, probeMap),
    ).toBe(true);
    expect(
      elementOverlapsWithFrame(rotatedCornerCrossing, frame, probeMap),
    ).toBe(true);

    expect(isElementIntersectingFrame(enclosingRect, frame, probeMap)).toBe(
      false,
    );
    expect(elementOverlapsWithFrame(enclosingRect, frame, probeMap)).toBe(true);

    expect(
      isElementIntersectingFrame(strictlyInsideRect, frame, probeMap),
    ).toBe(false);
    expect(elementOverlapsWithFrame(strictlyInsideRect, frame, probeMap)).toBe(
      true,
    );

    // 5. P1 regression probe: rotated sharp diamond (100x100, pi/4, roundness: null)
    //    vs frame at x=85.7 (tests frame.ts AABB pre-filter tolerance vs deconstructed segments)
    const sharpRotDiamond = newElement({
      type: "diamond",
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      angle: (Math.PI / 4) as Radians,
      roundness: null,
      seed: 4420,
      version: 1,
      versionNonce: 4420,
      created: 1,
    }) as Mutable<NonDeleted<ExcalidrawDiamondElement>>;
    sharpRotDiamond.id = "probe-sharp-rot-diamond";

    const diamondEdgeFrame = newFrameElement({
      x: 85.7,
      y: 0,
      width: 100,
      height: 100,
      name: "DiamondEdgeFrame",
      seed: 4421,
      version: 1,
      versionNonce: 4421,
      created: 1,
    }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
    diamondEdgeFrame.id = "probe-diamond-edge-frame";

    const diamondProbeMap: ElementsMap = new Map<string, ExcalidrawElement>([
      [sharpRotDiamond.id, sharpRotDiamond],
      [diamondEdgeFrame.id, diamondEdgeFrame],
    ]);
    expect(
      referenceIsElementIntersectingFrame(
        sharpRotDiamond,
        diamondEdgeFrame,
        diamondProbeMap,
      ),
    ).toBe(true);
    expect(
      referenceElementOverlapsWithFrame(
        sharpRotDiamond,
        diamondEdgeFrame,
        diamondProbeMap,
      ),
    ).toBe(true);
    expect(
      isElementIntersectingFrame(
        sharpRotDiamond,
        diamondEdgeFrame,
        diamondProbeMap,
      ),
    ).toBe(true);
    expect(
      elementOverlapsWithFrame(
        sharpRotDiamond,
        diamondEdgeFrame,
        diamondProbeMap,
      ),
    ).toBe(true);

    // 6. P1 regression probe: closed unrounded filled line (roughness: 2, polygon: true)
    //    where roughjs jitter pulls getElementBounds inward relative to unjittered getElementLineSegments
    const filledLineBoundarySpecs: readonly { x: number; y: number }[] = [
      { x: 98.5, y: 0 },
      { x: 99.5, y: 0 },
      { x: 100.5, y: 0 },
      { x: -99.5, y: 0 },
      { x: 0, y: 99.5 },
      { x: 0, y: -99.5 },
      { x: 140, y: 0 },
    ];
    let filledLineHits = 0;
    let filledLineMisses = 0;

    for (let seedOffset = 0; seedOffset < 5; seedOffset++) {
      const closedFilledLine = newLinearElement({
        type: "line",
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        roughness: 2,
        roundness: null,
        backgroundColor: "#a5d8ff",
        polygon: true,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(100, 0),
          pointFrom<LocalPoint>(100, 100),
          pointFrom<LocalPoint>(0, 100),
          pointFrom<LocalPoint>(0, 0),
        ],
        seed: 4430 + seedOffset,
        version: 1,
        versionNonce: 4430 + seedOffset,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
      closedFilledLine.id = `probe-closed-filled-line-${seedOffset}`;

      for (let fIdx = 0; fIdx < filledLineBoundarySpecs.length; fIdx++) {
        const spec = filledLineBoundarySpecs[fIdx];
        const boundaryFrame = newFrameElement({
          x: spec.x,
          y: spec.y,
          width: 100,
          height: 100,
          name: `LineBoundary-${fIdx}`,
          seed: 4440 + fIdx,
          version: 1,
          versionNonce: 4440 + fIdx,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
        boundaryFrame.id = `probe-line-boundary-${seedOffset}-${fIdx}`;

        const lineMap: ElementsMap = new Map<string, ExcalidrawElement>([
          [closedFilledLine.id, closedFilledLine],
          [boundaryFrame.id, boundaryFrame],
        ]);
        const oracleIntersect = referenceIsElementIntersectingFrame(
          closedFilledLine,
          boundaryFrame,
          lineMap,
        );
        const oracleOverlap = referenceElementOverlapsWithFrame(
          closedFilledLine,
          boundaryFrame,
          lineMap,
        );
        expect(
          isElementIntersectingFrame(closedFilledLine, boundaryFrame, lineMap),
        ).toBe(oracleIntersect);
        expect(
          elementOverlapsWithFrame(closedFilledLine, boundaryFrame, lineMap),
        ).toBe(oracleOverlap);

        if (oracleOverlap) {
          filledLineHits++;
        } else {
          filledLineMisses++;
        }
      }
    }
    expect(filledLineHits).toBeGreaterThan(0);
    expect(filledLineMisses).toBeGreaterThan(0);

    // 7. P1 regression probe: cold-cache elbowArrow (ShapeCache.delete right before each call)
    const coldElbowArrow = newArrowElement({
      type: "arrow",
      x: 0,
      y: 0,
      width: 200,
      height: 120,
      points: [
        pointFrom<LocalPoint>(0, 0),
        pointFrom<LocalPoint>(100, 0),
        pointFrom<LocalPoint>(100, 120),
        pointFrom<LocalPoint>(200, 120),
      ],
      endArrowhead: "arrow",
      elbowed: true,
      roundness: null,
      seed: 4460,
      version: 1,
      versionNonce: 4460,
      created: 1,
    }) as Mutable<NonDeleted<ExcalidrawElbowArrowElement>>;
    coldElbowArrow.id = "probe-cold-elbow";

    const elbowBoundarySpecs: readonly {
      x: number;
      y: number;
      width: number;
      height: number;
    }[] = [
      { x: 99.5, y: -20, width: 100, height: 100 },
      { x: 100.5, y: 40, width: 100, height: 100 },
      { x: 199.5, y: 60, width: 100, height: 100 },
      { x: 202, y: 60, width: 100, height: 100 },
      { x: 260, y: 60, width: 100, height: 100 },
    ];
    let elbowHits = 0;
    let elbowMisses = 0;

    for (let eIdx = 0; eIdx < elbowBoundarySpecs.length; eIdx++) {
      const spec = elbowBoundarySpecs[eIdx];
      const elbowFrame = newFrameElement({
        x: spec.x,
        y: spec.y,
        width: spec.width,
        height: spec.height,
        name: `ElbowBoundary-${eIdx}`,
        seed: 4470 + eIdx,
        version: 1,
        versionNonce: 4470 + eIdx,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      elbowFrame.id = `probe-elbow-boundary-${eIdx}`;

      const elbowMap: ElementsMap = new Map<string, ExcalidrawElement>([
        [coldElbowArrow.id, coldElbowArrow],
        [elbowFrame.id, elbowFrame],
      ]);

      ShapeCache.delete(coldElbowArrow);
      const actualElbowIntersect = isElementIntersectingFrame(
        coldElbowArrow,
        elbowFrame,
        elbowMap,
      );
      ShapeCache.delete(coldElbowArrow);
      const oracleElbowIntersect = referenceIsElementIntersectingFrame(
        coldElbowArrow,
        elbowFrame,
        elbowMap,
      );
      expect(actualElbowIntersect).toBe(oracleElbowIntersect);

      ShapeCache.delete(coldElbowArrow);
      const actualElbowOverlap = elementOverlapsWithFrame(
        coldElbowArrow,
        elbowFrame,
        elbowMap,
      );
      ShapeCache.delete(coldElbowArrow);
      const oracleElbowOverlap = referenceElementOverlapsWithFrame(
        coldElbowArrow,
        elbowFrame,
        elbowMap,
      );
      expect(actualElbowOverlap).toBe(oracleElbowOverlap);

      if (oracleElbowOverlap) {
        elbowHits++;
      } else {
        elbowMisses++;
      }
    }
    expect(elbowHits).toBeGreaterThan(0);
    expect(elbowMisses).toBeGreaterThan(0);

    // Call #1 (cold ShapeCache) -> Call #2 (warm ShapeCache, stale ElementBounds.boundsCache)
    // WITHOUT calling ShapeCache.delete between frames
    const warmFrameA = newFrameElement({
      x: 99.5,
      y: -20,
      width: 100,
      height: 100,
      name: "ElbowWarmA",
      seed: 4480,
      version: 1,
      versionNonce: 4480,
      created: 1,
    }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
    warmFrameA.id = "probe-elbow-warm-a";
    const warmFrameB = newFrameElement({
      x: 199.5,
      y: 60,
      width: 100,
      height: 100,
      name: "ElbowWarmB",
      seed: 4481,
      version: 1,
      versionNonce: 4481,
      created: 1,
    }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
    warmFrameB.id = "probe-elbow-warm-b";
    const warmElbowMap: ElementsMap = new Map<string, ExcalidrawElement>([
      [coldElbowArrow.id, coldElbowArrow],
      [warmFrameA.id, warmFrameA],
      [warmFrameB.id, warmFrameB],
    ]);
    ShapeCache.delete(coldElbowArrow);
    expect(
      elementOverlapsWithFrame(coldElbowArrow, warmFrameA, warmElbowMap),
    ).toBe(
      referenceElementOverlapsWithFrame(
        coldElbowArrow,
        warmFrameA,
        warmElbowMap,
      ),
    );
    // Call #2 immediately without ShapeCache.delete:
    expect(
      isElementIntersectingFrame(coldElbowArrow, warmFrameB, warmElbowMap),
    ).toBe(
      referenceIsElementIntersectingFrame(
        coldElbowArrow,
        warmFrameB,
        warmElbowMap,
      ),
    );
    expect(
      elementOverlapsWithFrame(coldElbowArrow, warmFrameB, warmElbowMap),
    ).toBe(
      referenceElementOverlapsWithFrame(
        coldElbowArrow,
        warmFrameB,
        warmElbowMap,
      ),
    );

    // isElementInFrame group-cache parity (positive group, negative group, and frame-containing group)
    const grpPosIn = newElement({
      type: "rectangle",
      x: 100,
      y: 100,
      width: 60,
      height: 40,
      groupIds: ["grp-pos"],
      seed: 4410,
      version: 1,
      versionNonce: 4410,
      created: 1,
    }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
    grpPosIn.id = "probe-grp-pos-in";

    const grpPosOut = newElement({
      type: "rectangle",
      x: 2_400,
      y: 2_400,
      width: 60,
      height: 40,
      groupIds: ["grp-pos"],
      seed: 4411,
      version: 1,
      versionNonce: 4411,
      created: 1,
    }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
    grpPosOut.id = "probe-grp-pos-out";

    const grpNegA = newElement({
      type: "rectangle",
      x: 3_000,
      y: 3_000,
      width: 60,
      height: 40,
      groupIds: ["grp-neg"],
      seed: 4412,
      version: 1,
      versionNonce: 4412,
      created: 1,
    }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
    grpNegA.id = "probe-grp-neg-a";

    const grpNegB = newElement({
      type: "rectangle",
      x: 3_120,
      y: 3_000,
      width: 60,
      height: 40,
      groupIds: ["grp-neg"],
      seed: 4413,
      version: 1,
      versionNonce: 4413,
      created: 1,
    }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
    grpNegB.id = "probe-grp-neg-b";

    const grpWithFrameChild = newElement({
      type: "rectangle",
      x: 120,
      y: 120,
      width: 60,
      height: 40,
      groupIds: ["grp-has-frame"],
      seed: 4414,
      version: 1,
      versionNonce: 4414,
      created: 1,
    }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
    grpWithFrameChild.id = "probe-grp-frame-child";

    const grpOtherFrame = newFrameElement({
      x: 3_600,
      y: 3_600,
      width: 200,
      height: 150,
      name: "GroupedFrame",
      groupIds: ["grp-has-frame"],
      seed: 4415,
      version: 1,
      versionNonce: 4415,
      created: 1,
    }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
    grpOtherFrame.id = "probe-grp-other-frame";

    const grpAllElements: readonly ExcalidrawElement[] = [
      frame,
      grpPosIn,
      grpPosOut,
      grpNegA,
      grpNegB,
      grpWithFrameChild,
      grpOtherFrame,
    ];
    const grpMap: ElementsMap = new Map<string, ExcalidrawElement>(
      grpAllElements.map((el) => [el.id, el]),
    );
    const grpAppState = createFullAppState({
      selectedElementIds: {
        [grpPosIn.id]: true,
        [grpPosOut.id]: true,
        [grpNegA.id]: true,
        [grpNegB.id]: true,
        [grpWithFrameChild.id]: true,
      },
      selectedElementsAreBeingDragged: true,
      frameToHighlight: frame,
    });

    const sharedCheckedGroups = new Map<string, boolean>();
    const groupProbes: readonly {
      el: ExcalidrawElement;
      expected: boolean;
    }[] = [
      { el: grpPosOut, expected: true },
      { el: grpPosIn, expected: true },
      { el: grpNegA, expected: false },
      { el: grpNegB, expected: false },
      { el: grpWithFrameChild, expected: false },
    ];
    for (const { el, expected } of groupProbes) {
      const cachedRes = isElementInFrame(el, grpMap, grpAppState, {
        targetFrame: frame,
        checkedGroups: sharedCheckedGroups,
      });
      const uncachedRes = isElementInFrame(el, grpMap, grpAppState, {
        targetFrame: frame,
      });
      expect(cachedRes).toBe(expected);
      expect(uncachedRes).toBe(expected);
    }

    console.info(
      `[BENCH-DETAIL] Frame Overlap Check: overlapping=${overlapCount} / ${candidates.length} candidates (intersecting=${actualIntersectIds.length}, oracle parity=100%)`,
    );
  });

  it("5. Bulk Drag & Group Resolution: getMaximumGroups + selectGroupsFromGivenElements (20x100) + dragSelectedElements (300 els) with byte-exact parity", () => {
    // 2,000 grouped elements: 20 groups x 100 elements each
    const groupedElements = syncInvalidIndices(
      labScene.elements.map((el, index) => ({
        ...el,
        groupIds: [`bulk-group-${Math.floor(index / 100)}`],
      })),
    ) as readonly NonDeleted<OrderedExcalidrawElement>[];
    const groupedMap = arrayToMap(groupedElements);
    const mutableGrouped = [...groupedElements];

    const appState = createFullAppState();

    // Prepare dedicated scene for dragSelectedElements moving 300 non-frame elements
    const dragScene = new Scene(cloneOrderedElements(labScene.elements), {
      skipValidation: true,
    });
    const pointerDownState = createPointerDownState(dragScene);
    const dragged300 = dragScene
      .getNonDeletedElements()
      .filter((el) => el.type !== "frame")
      .slice(0, 300);

    expect(dragged300).toHaveLength(300);

    const draggedIdSet = new Set(dragged300.map((el) => el.id));
    const origById = new Map<
      string,
      {
        x: number;
        y: number;
        version: number;
        startBindingId: string | null;
        endBindingId: string | null;
      }
    >();
    const boundToDraggedArrowIds = new Set<string>();
    const targetedByDraggedArrowIds = new Set<string>();

    for (const el of dragScene.getNonDeletedElements()) {
      const startBindingId = isArrowElement(el)
        ? el.startBinding?.elementId ?? null
        : null;
      const endBindingId = isArrowElement(el)
        ? el.endBinding?.elementId ?? null
        : null;
      origById.set(el.id, {
        x: el.x,
        y: el.y,
        version: el.version,
        startBindingId,
        endBindingId,
      });
      if (
        !draggedIdSet.has(el.id) &&
        ((startBindingId && draggedIdSet.has(startBindingId)) ||
          (endBindingId && draggedIdSet.has(endBindingId)))
      ) {
        boundToDraggedArrowIds.add(el.id);
      }
      if (draggedIdSet.has(el.id) && isArrowElement(el)) {
        if (startBindingId) {
          targetedByDraggedArrowIds.add(startBindingId);
        }
        if (endBindingId) {
          targetedByDraggedArrowIds.add(endBindingId);
        }
      }
    }

    let maxGroupCount = 0;
    let selectedGroupCount = 0;

    const benchGroups = measureBenchmark(
      "5a. Group Resolution (getMaximumGroups + selectGroups, 20x100)",
      1,
      5,
      () => {
        const groups = getMaximumGroups(mutableGrouped, groupedMap);
        const selectedGroups = selectGroupsFromGivenElements(
          groupedElements,
          appState,
        );
        maxGroupCount = groups.length;
        selectedGroupCount =
          Object.values(selectedGroups).filter(Boolean).length;
      },
    );

    const dragWarmup = 1;
    const dragMeasured = 5;
    const finalDragIter = dragWarmup + dragMeasured - 1;
    const finalDx = 25 + finalDragIter * 3;
    const finalDy = 15 + finalDragIter * 2;

    const benchDrag = measureBenchmark(
      "5b. Bulk Drag (dragSelectedElements moving 300 els in 2000-el scene)",
      dragWarmup,
      dragMeasured,
      (iter) => {
        dragSelectedElements(
          pointerDownState,
          dragged300,
          { x: 25 + iter * 3, y: 15 + iter * 2 },
          dragScene,
          { x: 0, y: 0 },
          null,
        );
      },
    );

    expect(benchGroups.medianMs).toBeGreaterThanOrEqual(0);
    expect(benchDrag.medianMs).toBeGreaterThanOrEqual(0);
    expect(maxGroupCount).toBe(20);
    expect(selectedGroupCount).toBe(20);

    const finalDragElements = dragScene.getNonDeletedElements();
    const finalDragMap = dragScene.getNonDeletedElementsMap();
    assertFiniteCoordinates(finalDragElements);

    let verifiedMovedShapes = 0;
    let verifiedBothEndArrows = 0;
    let verifiedExternalBoundArrows = 0;
    let verifiedUntouched = 0;

    for (const el of finalDragElements) {
      const orig = origById.get(el.id)!;
      if (draggedIdSet.has(el.id)) {
        if (!isArrowElement(el)) {
          expect(Math.abs(el.x - (orig.x + finalDx))).toBeLessThan(1e-6);
          expect(Math.abs(el.y - (orig.y + finalDy))).toBeLessThan(1e-6);
          verifiedMovedShapes++;
        } else {
          expect(Math.abs(el.x - (orig.x + finalDx))).toBeLessThan(1e-6);
          expect(Math.abs(el.y - (orig.y + finalDy))).toBeLessThan(1e-6);
          const bothEndsDragged =
            orig.startBindingId !== null &&
            orig.endBindingId !== null &&
            draggedIdSet.has(orig.startBindingId) &&
            draggedIdSet.has(orig.endBindingId);
          if (bothEndsDragged) {
            expect(el.startBinding?.elementId).toBe(orig.startBindingId);
            expect(el.endBinding?.elementId).toBe(orig.endBindingId);
            verifiedBothEndArrows++;
          }
        }
      } else if (boundToDraggedArrowIds.has(el.id) && isArrowElement(el)) {
        // Non-selected arrow bound to a dragged shape must keep finite points & intact binding
        for (const pt of el.points) {
          expect(Number.isFinite(pt[0])).toBe(true);
          expect(Number.isFinite(pt[1])).toBe(true);
        }
        if (orig.startBindingId && draggedIdSet.has(orig.startBindingId)) {
          expect(el.startBinding?.elementId).toBe(orig.startBindingId);
          const startGlobal =
            LinearElementEditor.getPointAtIndexGlobalCoordinates(
              el,
              0,
              finalDragMap,
            );
          expect(Number.isFinite(startGlobal[0])).toBe(true);
          expect(Number.isFinite(startGlobal[1])).toBe(true);
        }
        if (orig.endBindingId && draggedIdSet.has(orig.endBindingId)) {
          expect(el.endBinding?.elementId).toBe(orig.endBindingId);
          const endGlobal =
            LinearElementEditor.getPointAtIndexGlobalCoordinates(
              el,
              -1,
              finalDragMap,
            );
          expect(Number.isFinite(endGlobal[0])).toBe(true);
          expect(Number.isFinite(endGlobal[1])).toBe(true);
        }
        verifiedExternalBoundArrows++;
      } else if (!targetedByDraggedArrowIds.has(el.id)) {
        // Completely disjoint non-dragged element must remain byte-exact untouched
        expect(el.x).toBe(orig.x);
        expect(el.y).toBe(orig.y);
        expect(el.version).toBe(orig.version);
        verifiedUntouched++;
      }
    }

    expect(verifiedMovedShapes).toBeGreaterThan(240);
    expect(verifiedBothEndArrows).toBeGreaterThanOrEqual(1);
    expect(verifiedUntouched).toBeGreaterThan(1_400);
    console.info(
      `[BENCH-DETAIL] Bulk Drag & Groups: maxGroups=${maxGroupCount}, selectedGroups=${selectedGroupCount}, dragged=${dragged300.length}, movedShapes=${verifiedMovedShapes}, bothEndArrows=${verifiedBothEndArrows}, extBoundArrows=${verifiedExternalBoundArrows}, untouched=${verifiedUntouched}`,
    );
  });

  it("5c. Frame Drag & Membership: 10 drag ticks moving populated frame + overlap/group membership parity across 2,000 elements & 4 frames", () => {
    const cloned = cloneOrderedElements(labScene.elements) as Mutable<
      NonDeleted<OrderedExcalidrawElement>
    >[];
    const cornerFrameId = labScene.cornerFrame.id;
    const bottomRightFrameId = "lab-frame-3";

    const framedChildIds = new Set<string>();
    const overlapGroupMembers: Mutable<NonDeleted<OrderedExcalidrawElement>>[] =
      [];
    const frameGroupPeers: Mutable<NonDeleted<OrderedExcalidrawElement>>[] = [];

    for (const el of cloned) {
      // Populate cornerFrame [0..520] x [0..400] with ungrouped non-frame, non-arrow interior elements
      if (
        el.type !== "frame" &&
        el.type !== "arrow" &&
        el.groupIds.length === 0 &&
        el.x >= 0 &&
        el.x + el.width <= 520 &&
        el.y >= 0 &&
        el.y + el.height <= 400
      ) {
        el.frameId = cornerFrameId;
        framedChildIds.add(el.id);
        continue;
      }

      // Build 1 overlapping normal group ("lab-overlap-group"): 1 member inside moved frame [120..640]x[80..480] + 2 far away
      if (
        overlapGroupMembers.length === 0 &&
        el.type !== "frame" &&
        el.type !== "arrow" &&
        el.groupIds.length === 0 &&
        el.x >= 540 &&
        el.x <= 600 &&
        el.y >= 110 &&
        el.y <= 330
      ) {
        el.groupIds = ["lab-overlap-group"];
        overlapGroupMembers.push(el);
        continue;
      }
      if (
        overlapGroupMembers.length >= 1 &&
        overlapGroupMembers.length < 3 &&
        el.type !== "frame" &&
        el.type !== "arrow" &&
        el.groupIds.length === 0 &&
        el.x >= 1_800 &&
        el.x <= 2_200 &&
        el.y >= 1_800 &&
        el.y <= 2_200
      ) {
        el.groupIds = ["lab-overlap-group"];
        overlapGroupMembers.push(el);
        continue;
      }

      // Build 1 frame-containing group ("lab-frame-group") with bottomRightFrame + 2 nearby peers
      if (
        frameGroupPeers.length < 2 &&
        el.type !== "frame" &&
        el.type !== "arrow" &&
        el.groupIds.length === 0 &&
        el.x >= 4_200 &&
        el.y >= 2_800
      ) {
        el.groupIds = ["lab-frame-group"];
        frameGroupPeers.push(el);
      }
    }

    const brFrame = cloned.find((el) => el.id === bottomRightFrameId);
    expect(brFrame).toBeDefined();
    if (brFrame) {
      brFrame.groupIds = ["lab-frame-group"];
    }

    expect(framedChildIds.size).toBeGreaterThanOrEqual(5);
    expect(overlapGroupMembers).toHaveLength(3);
    expect(frameGroupPeers).toHaveLength(2);

    const frameScene = new Scene(syncInvalidIndices(cloned), {
      skipValidation: true,
    });
    const liveCornerFrame = frameScene.getNonDeletedElement(cornerFrameId);
    expect(
      Boolean(liveCornerFrame && isFrameLikeElement(liveCornerFrame)),
    ).toBe(true);
    if (!liveCornerFrame || !isFrameLikeElement(liveCornerFrame)) {
      throw new Error("Expected cornerFrame in frameScene");
    }

    const pointerDownState = createPointerDownState(frameScene);
    const origById = new Map<
      string,
      { x: number; y: number; version: number }
    >();
    const arrowsBoundToFramedChildren = new Set<string>();
    for (const el of frameScene.getNonDeletedElements()) {
      origById.set(el.id, { x: el.x, y: el.y, version: el.version });
      if (
        isArrowElement(el) &&
        ((el.startBinding && framedChildIds.has(el.startBinding.elementId)) ||
          (el.endBinding && framedChildIds.has(el.endBinding.elementId)))
      ) {
        arrowsBoundToFramedChildren.add(el.id);
      }
    }

    // Build drag-hover probe list covering all 3 group outcomes + ungrouped shapes
    const farSmallGroup = frameScene
      .getNonDeletedElements()
      .filter(
        (el) =>
          el.groupIds.length === 1 &&
          el.groupIds[0].startsWith("lab-small-group-") &&
          el.x >= 2_000,
      )
      .slice(0, 6);
    const ungroupedProbes = frameScene
      .getNonDeletedElements()
      .filter(
        (el) =>
          el.type !== "frame" &&
          el.groupIds.length === 0 &&
          !framedChildIds.has(el.id),
      )
      .slice(0, 40);
    const liveOverlapGroup = overlapGroupMembers.map(
      (m) => frameScene.getNonDeletedElement(m.id)!,
    );
    const liveFrameGroupPeers = frameGroupPeers.map(
      (p) => frameScene.getNonDeletedElement(p.id)!,
    );
    const hoverProbes: readonly NonDeletedExcalidrawElement[] = [
      ...liveOverlapGroup,
      ...liveFrameGroupPeers,
      ...farSmallGroup,
      ...ungroupedProbes,
    ];
    const hoverSelectedIds: Record<string, true> = {};
    for (const probe of hoverProbes) {
      hoverSelectedIds[probe.id] = true;
    }
    const dragHoverAppState = createFullAppState({
      selectedElementIds: hoverSelectedIds,
      selectedElementsAreBeingDragged: true,
      frameToHighlight: liveCornerFrame,
    });

    const dragTicks = 10;
    const tickStepX = 12;
    const tickStepY = 8;
    let lastOverlapping: readonly ExcalidrawElement[] = [];
    let lastWithoutFrameGroups: readonly ExcalidrawElement[] = [];
    let lastInFrameCount = 0;

    const benchFrameDrag = measureBenchmark(
      "5c. Frame Drag & Membership (10 ticks + overlap/group checks, 2000 els)",
      1,
      5,
      () => {
        for (let tick = 0; tick < dragTicks; tick++) {
          dragSelectedElements(
            pointerDownState,
            [liveCornerFrame],
            { x: (tick + 1) * tickStepX, y: (tick + 1) * tickStepY },
            frameScene,
            { x: 0, y: 0 },
            null,
          );
          const liveElements = frameScene.getNonDeletedElements();
          const liveMap = frameScene.getNonDeletedElementsMap();
          lastOverlapping = getElementsOverlappingFrame(
            liveElements,
            liveCornerFrame,
            liveMap,
          );
          lastWithoutFrameGroups = omitGroupsContainingFrameLikes(liveElements);

          const checkedGroups = new Map<string, boolean>();
          let inFrameHits = 0;
          for (const probe of hoverProbes) {
            if (
              isElementInFrame(probe, liveMap, dragHoverAppState, {
                targetFrame: liveCornerFrame,
                checkedGroups,
              })
            ) {
              inFrameHits++;
            }
          }
          lastInFrameCount = inFrameHits;
        }
      },
    );

    expect(benchFrameDrag.medianMs).toBeGreaterThanOrEqual(0);

    const finalDx = dragTicks * tickStepX;
    const finalDy = dragTicks * tickStepY;
    const finalElements = frameScene.getNonDeletedElements();
    const finalMap = frameScene.getNonDeletedElementsMap();
    assertFiniteCoordinates(finalElements);

    // 1. Frame + all framed children followed exact finalDx/finalDy; non-framed disjoint elements untouched
    const origFrame = origById.get(cornerFrameId)!;
    expect(Math.abs(liveCornerFrame.x - (origFrame.x + finalDx))).toBeLessThan(
      1e-6,
    );
    expect(Math.abs(liveCornerFrame.y - (origFrame.y + finalDy))).toBeLessThan(
      1e-6,
    );

    let untouchedCount = 0;
    for (const el of finalElements) {
      const orig = origById.get(el.id)!;
      if (el.id === cornerFrameId || framedChildIds.has(el.id)) {
        expect(Math.abs(el.x - (orig.x + finalDx))).toBeLessThan(1e-6);
        expect(Math.abs(el.y - (orig.y + finalDy))).toBeLessThan(1e-6);
      } else if (!arrowsBoundToFramedChildren.has(el.id)) {
        expect(el.x).toBe(orig.x);
        expect(el.y).toBe(orig.y);
        expect(el.version).toBe(orig.version);
        untouchedCount++;
      }
    }
    expect(untouchedCount).toBeGreaterThan(1_900);

    // 2. Exact getElementsOverlappingFrame parity against primitive bounds oracle
    const finalFrameBounds = getElementBounds(liveCornerFrame, finalMap);
    const oracleOverlappingIds = finalElements
      .filter((el) => {
        const container =
          isTextElement(el) && el.containerId
            ? finalMap.get(el.containerId)
            : null;
        const target = container && isArrowElement(container) ? container : el;
        return (
          (!target.frameId ||
            target.frameId === liveCornerFrame.id ||
            !isFrameClippable(target, finalMap)) &&
          doBoundsIntersect(
            getElementBounds(target, finalMap),
            finalFrameBounds,
          )
        );
      })
      .map((el) => el.id)
      .sort();
    const actualOverlappingIds = lastOverlapping.map((el) => el.id).sort();
    expect(actualOverlappingIds).toEqual(oracleOverlappingIds);

    // 3. Exact omitGroupsContainingFrameLikes parity: rejects all 3 "lab-frame-group" members, retains normal groups
    const groupsWithFrameLike = new Set<string>();
    for (const el of finalElements) {
      if (isFrameLikeElement(el)) {
        for (const gid of el.groupIds) {
          groupsWithFrameLike.add(gid);
        }
      }
    }
    const oracleWithoutFrameGroupIds = finalElements
      .filter((el) => {
        const topGroup = el.groupIds[el.groupIds.length - 1];
        return !topGroup || !groupsWithFrameLike.has(topGroup);
      })
      .map((el) => el.id)
      .sort();
    const actualWithoutFrameGroupIds = lastWithoutFrameGroups
      .map((el) => el.id)
      .sort();
    expect(actualWithoutFrameGroupIds).toEqual(oracleWithoutFrameGroupIds);
    expect(actualWithoutFrameGroupIds.includes(bottomRightFrameId)).toBe(false);
    for (const peer of liveFrameGroupPeers) {
      expect(actualWithoutFrameGroupIds.includes(peer.id)).toBe(false);
    }
    for (const member of liveOverlapGroup) {
      expect(actualWithoutFrameGroupIds.includes(member.id)).toBe(true);
    }

    // 4. Exact isElementInFrame cached vs uncached parity across 100% of hoverProbes
    const verifyCheckedGroups = new Map<string, boolean>();
    for (const probe of hoverProbes) {
      const cached = isElementInFrame(probe, finalMap, dragHoverAppState, {
        targetFrame: liveCornerFrame,
        checkedGroups: verifyCheckedGroups,
      });
      const uncached = isElementInFrame(probe, finalMap, dragHoverAppState, {
        targetFrame: liveCornerFrame,
      });
      expect(cached).toBe(uncached);
    }
    for (const member of liveOverlapGroup) {
      expect(
        isElementInFrame(member, finalMap, dragHoverAppState, {
          targetFrame: liveCornerFrame,
          checkedGroups: verifyCheckedGroups,
        }),
      ).toBe(true);
    }
    for (const peer of liveFrameGroupPeers) {
      expect(
        isElementInFrame(peer, finalMap, dragHoverAppState, {
          targetFrame: liveCornerFrame,
          checkedGroups: verifyCheckedGroups,
        }),
      ).toBe(false);
    }

    console.info(
      `[BENCH-DETAIL] Frame Drag & Membership: framedChildren=${framedChildIds.size}, overlapping=${actualOverlappingIds.length}, hoverInFrame=${lastInFrameCount}/${hoverProbes.length}, untouched=${untouchedCount}`,
    );
  });

  it("6. Bulk Undo/Redo Bound Arrows: ElementsDelta.applyTo on 200 bound shapes + arrows in 2,000-el scene", () => {
    const beforeScene = new Scene(
      labScene.elements.map((el) => ({ ...el })),
      { skipValidation: true },
    );
    const beforeMap = new Map(
      beforeScene.getElementsMapIncludingDeleted(),
    ) as SceneElementsMap;

    const targetShapeIds = new Set(labScene.boundShapeIds.slice(0, 200));
    expect(targetShapeIds.size).toBe(200);

    const targetArrowIds = new Set<string>();
    for (const shapeId of targetShapeIds) {
      const shape = beforeMap.get(shapeId);
      if (shape && isBindableElement(shape)) {
        for (const bound of shape.boundElements ?? []) {
          if (bound.type === "arrow") {
            targetArrowIds.add(bound.id);
          }
        }
      }
    }
    expect(targetArrowIds.size).toBeGreaterThanOrEqual(100);

    // Move the 200 bound shapes and all their bound arrows via dragSelectedElements
    // to construct a realistic post-move SceneElementsMap for undo/redo deltas.
    const movedScene = new Scene(
      labScene.elements.map((el) => ({ ...el })),
      { skipValidation: true },
    );
    const pointerDownState = createPointerDownState(movedScene);
    const elementsToMove = movedScene
      .getNonDeletedElements()
      .filter((el) => targetShapeIds.has(el.id) || targetArrowIds.has(el.id));
    dragSelectedElements(
      pointerDownState,
      elementsToMove,
      { x: 60, y: 40 },
      movedScene,
      { x: 0, y: 0 },
      null,
    );

    const afterMap = new Map(
      movedScene.getElementsMapIncludingDeleted(),
    ) as SceneElementsMap;

    const redoDelta = ElementsDelta.calculate(beforeMap, afterMap);
    const undoDelta = redoDelta.inverse();

    expect(Object.keys(redoDelta.updated).length).toBeGreaterThanOrEqual(300);

    let lastUndoVisible = false;
    let lastRedoVisible = false;
    let lastUndoneMap: SceneElementsMap = beforeMap;
    let lastRedoneMap: SceneElementsMap = afterMap;

    const bench = measureBenchmark(
      "6. Bulk Undo/Redo Bound Arrows (ElementsDelta.applyTo undo+redo, 200 shapes + arrows)",
      1,
      3,
      () => {
        const [undoneMap, undoVisible] = undoDelta.applyTo(afterMap, beforeMap);
        const [redoneMap, redoVisible] = redoDelta.applyTo(
          undoneMap,
          beforeMap,
        );
        lastUndoVisible = undoVisible;
        lastRedoVisible = redoVisible;
        lastUndoneMap = undoneMap;
        lastRedoneMap = redoneMap;
      },
    );

    expect(bench.medianMs).toBeGreaterThanOrEqual(0);
    expect(lastUndoVisible).toBe(true);
    expect(lastRedoVisible).toBe(true);

    const sampleShapeId = labScene.boundShapeIds[0];
    const origShape = beforeMap.get(sampleShapeId);
    const movedShape = afterMap.get(sampleShapeId);
    const undoneShape = lastUndoneMap.get(sampleShapeId);
    const redoneShape = lastRedoneMap.get(sampleShapeId);

    expect(origShape).toBeDefined();
    expect(movedShape).toBeDefined();
    expect(undoneShape?.x).toBeCloseTo(origShape!.x, 5);
    expect(undoneShape?.y).toBeCloseTo(origShape!.y, 5);
    expect(redoneShape?.x).toBeCloseTo(movedShape!.x, 5);
    expect(redoneShape?.y).toBeCloseTo(movedShape!.y, 5);
    assertFiniteCoordinates(lastUndoneMap.values());
    assertFiniteCoordinates(lastRedoneMap.values());
    console.info(
      `[BENCH-DETAIL] Bulk Undo/Redo: boundShapes=${
        targetShapeIds.size
      }, boundArrows=${targetArrowIds.size}, updatedDeltaKeys=${
        Object.keys(redoDelta.updated).length
      }`,
    );
  });

  it("7. 200-Child Mixed Frame Drag Bounds: getElementBounds across 30 drag ticks", () => {
    const rand = createMulberry32(9307);
    const frame = newFrameElement({
      x: 0,
      y: 0,
      width: 2400,
      height: 1800,
      name: "Perf-1 Mixed Frame",
      seed: 9301,
      version: 1,
      versionNonce: 9301,
      created: 1,
    }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
    frame.id = "lab-perf1-frame";

    const children: Mutable<NonDeletedExcalidrawElement>[] = [];
    const extraLabels: Mutable<NonDeletedExcalidrawElement>[] = [];

    const make20Pts = (offsetSeed: number): LocalPoint[] => {
      const pts: LocalPoint[] = [];
      for (let p = 0; p < 20; p++) {
        pts.push(
          pointFrom<LocalPoint>(
            p * 7.5 + Math.sin(p * 0.6 + offsetSeed) * 12,
            Math.cos(p * 0.4 + offsetSeed) * 20 + p * 1.8,
          ),
        );
      }
      return pts;
    };

    for (let i = 0; i < 200; i++) {
      const col = i % 20;
      const row = Math.floor(i / 20);
      const x = 40 + col * 115;
      const y = 40 + row * 170;
      const seed = 9400 + i;

      if (i < 40) {
        // 40 rectangles (half rotated)
        const rect = newElement({
          type: "rectangle",
          x,
          y,
          width: 80 + (i % 5) * 8,
          height: 50 + (i % 4) * 9,
          angle: (i % 2 === 0 ? 0 : 0.25 + (i % 7) * 0.17) as Radians,
          frameId: frame.id,
          seed,
          version: 1,
          versionNonce: seed,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        rect.id = `perf1-child-${i}`;
        children.push(rect);
      } else if (i < 75) {
        // 35 rotated diamonds
        const diamond = newElement({
          type: "diamond",
          x,
          y,
          width: 84 + (i % 4) * 10,
          height: 62 + (i % 3) * 12,
          angle: (0.18 + (i % 9) * 0.22) as Radians,
          frameId: frame.id,
          seed,
          version: 1,
          versionNonce: seed,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawDiamondElement>>;
        diamond.id = `perf1-child-${i}`;
        children.push(diamond);
      } else if (i < 110) {
        // 35 rotated ellipses
        const ellipse = newElement({
          type: "ellipse",
          x,
          y,
          width: 90 + (i % 5) * 7,
          height: 58 + (i % 4) * 11,
          angle: (0.31 + (i % 8) * 0.21) as Radians,
          frameId: frame.id,
          seed,
          version: 1,
          versionNonce: seed,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawEllipseElement>>;
        ellipse.id = `perf1-child-${i}`;
        children.push(ellipse);
      } else if (i < 140) {
        // 30 20-point freedraws (half rotated)
        const fd = newFreeDrawElement({
          type: "freedraw",
          x,
          y,
          points: make20Pts(i),
          simulatePressure: true,
          angle: (i % 2 === 0 ? 0 : 0.15 + (i % 6) * 0.24) as Radians,
          frameId: frame.id,
          seed,
          version: 1,
          versionNonce: seed,
          created: 1,
        }) as Mutable<NonDeletedExcalidrawElement>;
        fd.id = `perf1-child-${i}`;
        children.push(fd);
      } else if (i < 165) {
        // 25 curved arrows (10 with bound text)
        const hasLabel = i - 140 < 10;
        const labelId = `perf1-label-${i}`;
        const arrowId = `perf1-child-${i}`;
        const arrow = newArrowElement({
          type: "arrow",
          x,
          y,
          width: 100,
          height: 70,
          angle: (i % 2 === 0 ? 0 : 0.35 + (i % 5) * 0.19) as Radians,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(45 + rand() * 15, -25 - rand() * 15),
            pointFrom<LocalPoint>(100, 35 + rand() * 20),
          ],
          roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
          boundElements: hasLabel ? [{ id: labelId, type: "text" }] : null,
          elbowed: false,
          frameId: frame.id,
          seed,
          version: 1,
          versionNonce: seed,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
        arrow.id = arrowId;
        children.push(arrow);
        if (hasLabel) {
          const label = newTextElement({
            x: x + 20,
            y: y + 10,
            text: `Edge ${i}`,
            originalText: `Edge ${i}`,
            width: 64,
            height: 20,
            containerId: arrowId,
            labelPosition: i % 2 === 0 ? 0.45 : null,
            frameId: frame.id,
            seed: seed + 1000,
            version: 1,
            versionNonce: seed + 1000,
            created: 1,
          }) as Mutable<NonDeletedExcalidrawElement>;
          label.id = labelId;
          extraLabels.push(label);
        }
      } else if (i < 185) {
        // 20 elbow arrows (8 with bound text)
        const hasLabel = i - 165 < 8;
        const labelId = `perf1-label-${i}`;
        const arrowId = `perf1-child-${i}`;
        const elbow = newArrowElement({
          type: "arrow",
          x,
          y,
          width: 110,
          height: 80,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(55, 0),
            pointFrom<LocalPoint>(55, 80),
            pointFrom<LocalPoint>(110, 80),
          ],
          roundness: null,
          boundElements: hasLabel ? [{ id: labelId, type: "text" }] : null,
          elbowed: true,
          frameId: frame.id,
          seed,
          version: 1,
          versionNonce: seed,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawElbowArrowElement>>;
        elbow.id = arrowId;
        children.push(elbow);
        if (hasLabel) {
          const label = newTextElement({
            x: x + 25,
            y: y + 25,
            text: `Step ${i}`,
            originalText: `Step ${i}`,
            width: 60,
            height: 20,
            containerId: arrowId,
            frameId: frame.id,
            seed: seed + 1000,
            version: 1,
            versionNonce: seed + 1000,
            created: 1,
          }) as Mutable<NonDeletedExcalidrawElement>;
          label.id = labelId;
          extraLabels.push(label);
        }
      } else if (i % 2 === 0) {
        // 15 mixed lines & unbound texts
        const line = newLinearElement({
          type: "line",
          x,
          y,
          width: 90,
          height: 60,
          angle: (0.2 + (i % 4) * 0.25) as Radians,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(90, 0),
            pointFrom<LocalPoint>(45, 60),
            pointFrom<LocalPoint>(0, 0),
          ],
          backgroundColor: "#b2f2bb",
          fillStyle: "solid",
          polygon: true,
          roundness: null,
          frameId: frame.id,
          seed,
          version: 1,
          versionNonce: seed,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
        line.id = `perf1-child-${i}`;
        children.push(line);
      } else {
        const txt = newTextElement({
          x,
          y,
          text: `Note ${i}`,
          originalText: `Note ${i}`,
          width: 72,
          height: 24,
          angle: (0.12 * (i % 5)) as Radians,
          frameId: frame.id,
          seed,
          version: 1,
          versionNonce: seed,
          created: 1,
        }) as Mutable<NonDeletedExcalidrawElement>;
        txt.id = `perf1-child-${i}`;
        children.push(txt);
      }
    }

    const allSceneElements = syncInvalidIndices([
      frame,
      ...children,
      ...extraLabels,
    ]);
    const scene = new Scene(allSceneElements, { skipValidation: true });
    const elementsMap = scene.getNonDeletedElementsMap();
    const liveFrame = elementsMap.get(frame.id)!;
    const liveChildren = children.map((c) => elementsMap.get(c.id)!);

    // Warm ElementBounds + ShapeCache before drag starts (realistic Frame drag start)
    getElementBounds(liveFrame, elementsMap);
    for (const child of liveChildren) {
      getElementBounds(child, elementsMap);
    }

    const dragTicks = 30;
    const stepX = 7.5;
    const stepY = -4.25;
    let boundsChecksum = 0;

    const bench = measureBenchmark(
      "7. 200-Child Mixed Frame Drag Bounds (getElementBounds x 30 ticks)",
      2,
      7,
      () => {
        for (let tick = 0; tick < dragTicks; tick++) {
          scene.mutateElement(
            liveFrame,
            { x: liveFrame.x + stepX, y: liveFrame.y + stepY },
            { informMutation: false, isDragging: true },
          );
          const fb = getElementBounds(liveFrame, elementsMap);
          boundsChecksum += fb[0] + fb[1] + fb[2] + fb[3];

          for (let i = 0; i < liveChildren.length; i++) {
            const child = liveChildren[i];
            scene.mutateElement(
              child,
              { x: child.x + stepX, y: child.y + stepY },
              { informMutation: false, isDragging: true },
            );
            const cb = getElementBounds(child, elementsMap);
            boundsChecksum += cb[0] + cb[1] + cb[2] + cb[3];
          }
        }
      },
      `children=${liveChildren.length}, ticks=${dragTicks}`,
    );

    expect(bench.medianMs).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(boundsChecksum)).toBe(true);

    // Cold-vs-warm oracle parity across all 200 dragged children + frame
    expect(getElementBounds(liveFrame, elementsMap)).toEqual(
      getElementBounds({ ...liveFrame }, elementsMap),
    );
    for (const child of liveChildren) {
      const warm = getElementBounds(child, elementsMap);
      const cold = getElementBounds({ ...child }, elementsMap);
      expect(warm).toEqual(cold);
    }
    console.info(
      `[BENCH-DETAIL] 200-Child Frame Drag Bounds: children=${
        liveChildren.length
      }, labels=${
        extraLabels.length
      }, ticks=${dragTicks}, checksum=${boundsChecksum.toFixed(2)}`,
    );
  });

  it("8. High-Cardinality SnapCache Cold Build: 700 visible fractional/rotated elements + 10 drags", () => {
    const rand = createMulberry32(9808);
    const dragged = newElement({
      type: "rectangle",
      x: 420.5,
      y: 310.25,
      width: 72,
      height: 48,
      seed: 9801,
      version: 1,
      versionNonce: 9801,
      created: 1,
    }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
    dragged.id = "perf2-snap-dragged";

    const elements: NonDeletedExcalidrawElement[] = [dragged];
    for (let i = 0; i < 700; i++) {
      const col = i % 25;
      const row = Math.floor(i / 25);
      const type =
        i % 3 === 0 ? "rectangle" : i % 3 === 1 ? "diamond" : "ellipse";
      const el = newElement({
        type,
        x: col * 64 + (rand() - 0.5) * 18.75,
        y: row * 64 + (rand() - 0.5) * 18.5,
        width: 42 + rand() * 120,
        height: 42 + rand() * 120,
        angle: (i % 2 === 0 ? 0 : (rand() - 0.5) * 1.2) as Radians,
        seed: 9810 + i,
        version: 1,
        versionNonce: 9810 + i,
        created: 1,
      }) as Mutable<NonDeletedExcalidrawElement>;
      el.id = `perf2-snap-el-${i}`;
      elements.push(el);
    }

    const elementsMap = arrayToMap(elements) as ElementsMap;
    const appState = createFullAppState({
      width: 2400,
      height: 2400,
      scrollX: 200,
      scrollY: 200,
      zoom: { value: 1 as NormalizedZoomValue },
      objectsSnapModeEnabled: true,
      selectedElementIds: { [dragged.id]: true },
    });
    const app = createSnappingApp(appState);
    const snapEvent: KeyboardModifiersObject = {
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      altKey: false,
    };
    const dragOffsets = Array.from({ length: 10 }, (_, idx) => ({
      x: -180 + idx * 93.5,
      y: -120 + ((idx * 3) % 7) * 64.25,
    }));

    let lastHGaps = 0;
    let lastVGaps = 0;
    let lastSnapLinesCount = 0;
    let lastOverlapChecksum = 0;

    const bench = measureBenchmark(
      "8. High-Cardinality SnapCache Cold Build (700 visible fractional/rotated els + 10 drags)",
      1,
      5,
      () => {
        SnapCache.destroy();
        SnapCache.cacheSnapData(elements, [dragged], appState, elementsMap);
        const hIdx = SnapCache.getHorizontalGapIndex();
        const vIdx = SnapCache.getVerticalGapIndex();
        lastHGaps = hIdx?.count ?? 0;
        lastVGaps = vIdx?.count ?? 0;

        let ovSum = 0;
        if (hIdx) {
          for (let k = 0; k < hIdx.count; k += 17) {
            ovSum += hIdx.overlapStarts[k];
          }
        }
        if (vIdx) {
          for (let k = 0; k < vIdx.count; k += 17) {
            ovSum += vIdx.overlapStarts[k];
          }
        }
        lastOverlapChecksum = ovSum;

        let lineCount = 0;
        for (let i = 0; i < dragOffsets.length; i++) {
          const res = snapDraggedElements(
            [dragged],
            { ...dragOffsets[i] },
            app,
            snapEvent,
            elementsMap,
          );
          lineCount += res.snapLines.length;
        }
        lastSnapLinesCount = lineCount;
      },
    );

    expect(bench.medianMs).toBeGreaterThanOrEqual(0);
    expect(lastHGaps).toBeGreaterThan(10_000);
    expect(lastVGaps).toBeGreaterThan(10_000);
    expect(Number.isFinite(lastOverlapChecksum)).toBe(true);
    expect(lastSnapLinesCount).toBeGreaterThan(0);

    SnapCache.destroy();
    console.info(
      `[BENCH-DETAIL] High-Cardinality SnapCache (700 els): hGaps=${lastHGaps}, vGaps=${lastVGaps}, snapLines(10 drags)=${lastSnapLinesCount}, ovChecksum=${lastOverlapChecksum.toFixed(
        2,
      )}`,
    );
  });

  it("9. Ultra-Large Canvas Snapping (5,000 els, ~1,500 visible): cold SnapCache build vs 30 drag ticks (tall frame + shape)", () => {
    const rand = createMulberry32(9909);

    const tallFrame = newFrameElement({
      x: 640,
      y: 280,
      width: 180,
      height: 400,
      name: "Perf9 Tall Frame",
      seed: 99_001,
      version: 1,
      versionNonce: 99_001,
      created: 1,
    }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
    tallFrame.id = "perf9-tall-frame";

    const smallShape = newElement({
      type: "rectangle",
      x: 1120,
      y: 520,
      width: 72,
      height: 48,
      seed: 99_002,
      version: 1,
      versionNonce: 99_002,
      created: 1,
    }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
    smallShape.id = "perf9-small-shape";

    const gridElements: Mutable<NonDeletedExcalidrawElement>[] = [];
    const boundTexts: Mutable<NonDeletedExcalidrawElement>[] = [];
    const gridCount = 4_948;
    const targetBoundTexts = 50;

    for (let idx = 0; idx < gridCount; idx++) {
      const col = idx % 100;
      const row = Math.floor(idx / 100);
      const seed = 99_100 + idx;
      const groupIds =
        row === 4 && col >= 10 && col < 40
          ? [`perf9-grp-${Math.floor((col - 10) / 2)}`]
          : [];

      if (idx === 0) {
        const anchor = newElement({
          type: "rectangle",
          x: 200,
          y: 200,
          width: 80,
          height: 60,
          angle: 0 as Radians,
          seed,
          version: 1,
          versionNonce: seed,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        anchor.id = "perf9-el-0";
        gridElements.push(anchor);
        continue;
      }

      const x = 200 + col * 80 + (col === 0 ? rand() * 8 : (rand() - 0.5) * 16);
      const y = 200 + row * 60 + (row === 0 ? rand() * 8 : (rand() - 0.5) * 16);
      const allowRotate = col >= 8 && row >= 8;
      const kind = idx % 6;

      if (kind === 0) {
        const isTallPanel = idx % 12 === 0;
        const w = isTallPanel ? 50 + rand() * 40 : 620 + rand() * 680;
        const h = isTallPanel ? 420 + rand() * 480 : 42 + rand() * 45;
        const rectId = `perf9-el-${idx}`;
        const addBoundText =
          col >= 1 &&
          col <= 25 &&
          row >= 1 &&
          row <= 15 &&
          boundTexts.length < targetBoundTexts;
        const labelId = `perf9-btext-${boundTexts.length}`;

        const rect = newElement({
          type: "rectangle",
          x,
          y,
          width: w,
          height: h,
          angle: 0 as Radians,
          groupIds,
          boundElements: addBoundText ? [{ id: labelId, type: "text" }] : null,
          seed,
          version: 1,
          versionNonce: seed,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        rect.id = rectId;
        gridElements.push(rect);

        if (addBoundText) {
          const label = newTextElement({
            x: x + 8,
            y: y + 8,
            text: `Item ${boundTexts.length}`,
            originalText: `Item ${boundTexts.length}`,
            containerId: rectId,
            groupIds,
            seed: seed + 50_000,
            version: 1,
            versionNonce: seed + 50_000,
            created: 1,
          }) as Mutable<NonDeletedExcalidrawElement>;
          label.id = labelId;
          label.width = 48;
          label.height = 18;
          boundTexts.push(label);
        }
      } else if (kind === 1) {
        const diamond = newElement({
          type: "diamond",
          x,
          y,
          width: 110 + rand() * 220,
          height: 90 + rand() * 180,
          angle: (allowRotate && idx % 4 === 1
            ? (rand() - 0.5) * 1.1
            : 0) as Radians,
          groupIds,
          seed,
          version: 1,
          versionNonce: seed,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawDiamondElement>>;
        diamond.id = `perf9-el-${idx}`;
        gridElements.push(diamond);
      } else if (kind === 2) {
        const ellipse = newElement({
          type: "ellipse",
          x,
          y,
          width: 110 + rand() * 220,
          height: 90 + rand() * 180,
          angle: (allowRotate && idx % 4 === 2
            ? (rand() - 0.5) * 1.1
            : 0) as Radians,
          groupIds,
          seed,
          version: 1,
          versionNonce: seed,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawEllipseElement>>;
        ellipse.id = `perf9-el-${idx}`;
        gridElements.push(ellipse);
      } else if (kind === 3) {
        const isTallLine = idx % 12 === 3;
        const w = isTallLine ? 32 + rand() * 20 : 550 + rand() * 550;
        const h = isTallLine ? 380 + rand() * 400 : 28 + rand() * 20;
        const points: LocalPoint[] = isTallLine
          ? [
              pointFrom<LocalPoint>(0, 0),
              pointFrom<LocalPoint>(w * 0.5, h * 0.5),
              pointFrom<LocalPoint>(w, h),
            ]
          : [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(w, h)];
        const line = newLinearElement({
          type: "line",
          x,
          y,
          width: w,
          height: h,
          angle: 0 as Radians,
          points,
          roundness: null,
          groupIds,
          seed,
          version: 1,
          versionNonce: seed,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
        line.id = `perf9-el-${idx}`;
        gridElements.push(line);
      } else if (kind === 4) {
        const isTallArrow = idx % 12 === 4;
        const w = isTallArrow ? 36 + rand() * 24 : 520 + rand() * 520;
        const h = isTallArrow ? 360 + rand() * 360 : 30 + rand() * 20;
        const points: LocalPoint[] = isTallArrow
          ? [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(w, h)]
          : [
              pointFrom<LocalPoint>(0, 0),
              pointFrom<LocalPoint>(w * 0.5, h * 0.3),
              pointFrom<LocalPoint>(w, h),
            ];
        const arrow = newArrowElement({
          type: "arrow",
          x,
          y,
          width: w,
          height: h,
          angle: 0 as Radians,
          points,
          roundness: null,
          endArrowhead: "arrow",
          elbowed: false,
          groupIds,
          seed,
          version: 1,
          versionNonce: seed,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
        arrow.id = `perf9-el-${idx}`;
        gridElements.push(arrow);
      } else {
        const w = 180 + rand() * 240;
        const h = 140 + rand() * 200;
        const freedraw = newFreeDrawElement({
          type: "freedraw",
          x,
          y,
          width: w,
          height: h,
          angle: (allowRotate && idx % 24 === 5
            ? (rand() - 0.5) * 0.6
            : 0) as Radians,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(w * 0.35, h * 0.7),
            pointFrom<LocalPoint>(w * 0.7, h * 0.25),
            pointFrom<LocalPoint>(w, h),
          ],
          pressures: [],
          simulatePressure: true,
          groupIds,
          seed,
          version: 1,
          versionNonce: seed,
          created: 1,
        }) as Mutable<NonDeletedExcalidrawElement>;
        freedraw.id = `perf9-el-${idx}`;
        gridElements.push(freedraw);
      }
    }

    expect(boundTexts).toHaveLength(targetBoundTexts);

    const rawElements: NonDeletedExcalidrawElement[] = [
      tallFrame,
      smallShape,
      ...gridElements,
      ...boundTexts,
    ];
    const scene = new Scene(rawElements, { skipValidation: true });
    const sceneElements = scene.getNonDeletedElements();
    const elementsMap = scene.getNonDeletedElementsMap();
    expect(sceneElements).toHaveLength(5_000);

    const liveTallFrame = elementsMap.get(tallFrame.id)!;
    const liveSmallShape = elementsMap.get(smallShape.id)!;

    const baseViewportState = {
      width: 1760,
      height: 1030,
      scrollX: 0,
      scrollY: 0,
      zoom: { value: 0.5 as NormalizedZoomValue },
      objectsSnapModeEnabled: true,
      gridModeEnabled: false,
      selectedElementsAreBeingDragged: true,
    };
    const tallAppState = createFullAppState({
      ...baseViewportState,
      selectedElementIds: { [liveTallFrame.id]: true },
    });
    const smallAppState = createFullAppState({
      ...baseViewportState,
      selectedElementIds: { [liveSmallShape.id]: true },
    });
    const tallApp = createSnappingApp(tallAppState, scene);
    const smallApp = createSnappingApp(smallAppState, scene);

    const snapEvent: KeyboardModifiersObject = {
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      altKey: false,
    };
    const dragSelections: readonly NonDeletedExcalidrawElement[] = [
      liveTallFrame,
      liveSmallShape,
    ];

    let lastHGaps = 0;
    let lastVGaps = 0;
    let lastVisibleRefGroups = 0;

    const benchBuild = measureBenchmark(
      "9a. Ultra-Large SnapCache Cold Build (5k scene, ~1.4k visible els)",
      1,
      5,
      () => {
        SnapCache.destroy();
        SnapCache.cacheSnapData(
          sceneElements,
          dragSelections,
          tallAppState,
          elementsMap,
        );
        lastHGaps = SnapCache.getHorizontalGapIndex()?.count ?? 0;
        lastVGaps = SnapCache.getVerticalGapIndex()?.count ?? 0;
        lastVisibleRefGroups = Math.floor(
          (SnapCache.getSortedPointsByX()?.coords.length ?? 0) / 5,
        );
      },
    );

    // Build SnapCache ONCE outside the 9b drag-query timed loop
    SnapCache.destroy();
    SnapCache.cacheSnapData(
      sceneElements,
      dragSelections,
      tallAppState,
      elementsMap,
    );
    lastHGaps = SnapCache.getHorizontalGapIndex()?.count ?? 0;
    lastVGaps = SnapCache.getVerticalGapIndex()?.count ?? 0;

    const tallOffsets: readonly { x: number; y: number }[] = [
      // Exact (0, 0) hit aligned to anchorRect (200, 200)
      { x: 200 - liveTallFrame.x, y: 200 - liveTallFrame.y },
      // Complete miss far outside reference bounds
      { x: -5000 - liveTallFrame.x, y: -5000 - liveTallFrame.y },
      // 13 interior ticks sweeping 400px-tall frame across dense multi-row overlap
      ...Array.from({ length: 13 }, (_, k) => ({
        x: 240 + k * 173.25 - liveTallFrame.x,
        y: 220 + ((k * 5) % 9) * 117.5 - liveTallFrame.y,
      })),
    ];

    const smallOffsets: readonly { x: number; y: number }[] = [
      // Exact (0, 0) hit aligned to anchorRect (200, 200)
      { x: 200 - liveSmallShape.x, y: 200 - liveSmallShape.y },
      // Guaranteed snapOffset.x === 0, snapOffset.y !== 0 (maxY = 194.7341 < 200)
      { x: 200 - liveSmallShape.x, y: 146.7341 - liveSmallShape.y },
      // Guaranteed snapOffset.x !== 0, snapOffset.y === 0 (maxX = 194.7341 < 200)
      { x: 122.7341 - liveSmallShape.x, y: 200 - liveSmallShape.y },
      // Guaranteed both non-zero snaps (maxX = 194.7341 < 200, maxY = 194.7341 < 200)
      { x: 122.7341 - liveSmallShape.x, y: 146.7341 - liveSmallShape.y },
      // Complete miss far outside reference bounds
      { x: -5000 - liveSmallShape.x, y: -5000 - liveSmallShape.y },
      // 10 interior ticks sweeping small shape across dense viewport
      ...Array.from({ length: 10 }, (_, k) => ({
        x: 320 + k * 211.75 - liveSmallShape.x,
        y: 260 + ((k * 3) % 8) * 163.5 - liveSmallShape.y,
      })),
    ];

    let lastOffsetSumX = 0;
    let lastOffsetSumY = 0;
    let lastAbsOffsetSum = 0;
    let lastTotalSnapLines = 0;
    let lastCoordChecksum = 0;
    let lastMissCount = 0;
    let lastBothZeroHitCount = 0;
    let lastZeroXNonZeroYCount = 0;
    let lastNonZeroXZeroYCount = 0;
    let lastBothNonZeroHitCount = 0;

    const benchDrag = measureBenchmark(
      "9b. Ultra-Large Snapping Drag Queries (30 ticks, tall selection + small selection)",
      1,
      5,
      () => {
        let offsetSumX = 0;
        let offsetSumY = 0;
        let absOffsetSum = 0;
        let totalSnapLines = 0;
        let coordChecksum = 0;
        let missCount = 0;
        let bothZeroHitCount = 0;
        let zeroXNonZeroYCount = 0;
        let nonZeroXZeroYCount = 0;
        let bothNonZeroHitCount = 0;

        const recordTick = (res: {
          snapOffset: { x: number; y: number };
          snapLines: readonly SnapLine[];
        }) => {
          const sx = res.snapOffset.x;
          const sy = res.snapOffset.y;
          offsetSumX += sx;
          offsetSumY += sy;
          absOffsetSum += Math.abs(sx) + Math.abs(sy);

          const lines = res.snapLines;
          totalSnapLines += lines.length;
          if (lines.length === 0 && sx === 0 && sy === 0) {
            missCount++;
          } else if (sx === 0 && sy === 0) {
            bothZeroHitCount++;
          } else if (sx === 0 && sy !== 0) {
            zeroXNonZeroYCount++;
          } else if (sx !== 0 && sy === 0) {
            nonZeroXZeroYCount++;
          } else {
            bothNonZeroHitCount++;
          }

          for (let li = 0; li < lines.length; li++) {
            const pts = lines[li].points;
            for (let pi = 0; pi < pts.length; pi++) {
              coordChecksum += pts[pi][0] + pts[pi][1];
            }
          }
        };

        for (let i = 0; i < tallOffsets.length; i++) {
          recordTick(
            snapDraggedElements(
              sceneElements,
              { x: tallOffsets[i].x, y: tallOffsets[i].y },
              tallApp,
              snapEvent,
              elementsMap,
            ),
          );
        }
        for (let i = 0; i < smallOffsets.length; i++) {
          recordTick(
            snapDraggedElements(
              sceneElements,
              { x: smallOffsets[i].x, y: smallOffsets[i].y },
              smallApp,
              snapEvent,
              elementsMap,
            ),
          );
        }

        lastOffsetSumX = offsetSumX;
        lastOffsetSumY = offsetSumY;
        lastAbsOffsetSum = absOffsetSum;
        lastTotalSnapLines = totalSnapLines;
        lastCoordChecksum = coordChecksum;
        lastMissCount = missCount;
        lastBothZeroHitCount = bothZeroHitCount;
        lastZeroXNonZeroYCount = zeroXNonZeroYCount;
        lastNonZeroXZeroYCount = nonZeroXZeroYCount;
        lastBothNonZeroHitCount = bothNonZeroHitCount;
      },
    );

    expect(benchBuild.medianMs).toBeGreaterThanOrEqual(0);
    expect(benchDrag.medianMs).toBeGreaterThanOrEqual(0);
    expect(lastVisibleRefGroups).toBeGreaterThan(1_100);
    expect(lastVisibleRefGroups).toBeLessThan(1_700);
    expect(lastHGaps).toBeGreaterThan(10_000);
    expect(lastVGaps).toBeGreaterThan(10_000);
    expect(Number.isFinite(lastOffsetSumX)).toBe(true);
    expect(Number.isFinite(lastOffsetSumY)).toBe(true);
    expect(lastAbsOffsetSum).toBeGreaterThan(0);
    expect(lastTotalSnapLines).toBeGreaterThan(0);
    expect(Number.isFinite(lastCoordChecksum)).toBe(true);
    expect(lastCoordChecksum).not.toBe(0);
    expect(lastMissCount).toBeGreaterThanOrEqual(2);
    expect(lastBothZeroHitCount).toBeGreaterThanOrEqual(2);
    expect(lastZeroXNonZeroYCount).toBeGreaterThanOrEqual(1);
    expect(lastNonZeroXZeroYCount).toBeGreaterThanOrEqual(1);
    expect(lastBothNonZeroHitCount).toBeGreaterThanOrEqual(1);

    SnapCache.destroy();
    console.info(
      `[BENCH-DETAIL] Ultra-Large Snapping (5k els, ~${lastVisibleRefGroups} visible ref groups): hGaps=${lastHGaps}, vGaps=${lastVGaps}, offsetSum=(${lastOffsetSumX.toFixed(
        4,
      )}, ${lastOffsetSumY.toFixed(
        4,
      )}), absOffsetSum=${lastAbsOffsetSum.toFixed(
        4,
      )}, snapLines(30 ticks)=${lastTotalSnapLines}, coordChecksum=${lastCoordChecksum.toFixed(
        2,
      )}, breakdown={miss:${lastMissCount}, zeroXY:${lastBothZeroHitCount}, zeroX:${lastZeroXNonZeroYCount}, zeroY:${lastNonZeroXZeroYCount}, nonZeroXY:${lastBothNonZeroHitCount}}`,
    );
  });

  it("10. Interactive Scene & ScrollBars (5,000 els): 60 frames of solo drag, pan/zoom, multi-group selection & remote selection", () => {
    const rand = createMulberry32(10010);
    const VIEWPORT_W = 1440;
    const VIEWPORT_H = 900;

    const canvas = document.createElement("canvas");
    canvas.width = VIEWPORT_W;
    canvas.height = VIEWPORT_H;

    const rawElements: NonDeletedExcalidrawElement[] = [];

    // 1. 10 frames spread across the canvas
    for (let f = 0; f < 10; f++) {
      const seed = 100_000 + f;
      const frame = newFrameElement({
        x: (f % 5) * 2_000,
        y: Math.floor(f / 5) * 1_800,
        width: 900,
        height: 650,
        name: `Perf10 Frame ${f}`,
        seed,
        version: 1,
        versionNonce: seed,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      frame.id = `perf10-frame-${f}`;
      rawElements.push(frame);
    }

    // 2. 20 groups of 10 elements each (200 grouped elements)
    const GROUP_COUNT = 20;
    const GROUP_SIZE = 10;
    const groupMemberIds: string[][] = [];
    for (let g = 0; g < GROUP_COUNT; g++) {
      const groupId = `perf10-group-${g}` as GroupId;
      const memberIds: string[] = [];
      const baseX = 120 + (g % 5) * 480;
      const baseY = 120 + Math.floor(g / 5) * 400;

      for (let m = 0; m < GROUP_SIZE; m++) {
        const idx = g * GROUP_SIZE + m;
        const seed = 110_000 + idx;
        const id = `perf10-grp-${g}-${m}`;
        memberIds.push(id);
        const x = baseX + (m % 5) * 76 + rand() * 14;
        const y = baseY + Math.floor(m / 5) * 72 + rand() * 14;
        const w = 52 + rand() * 24;
        const h = 40 + rand() * 20;
        const angle = (m % 3 === 0 ? 0.25 : 0) as Radians;
        const kind = idx % 5;

        if (kind === 0) {
          const rect = newElement({
            type: "rectangle",
            x,
            y,
            width: w,
            height: h,
            angle,
            groupIds: [groupId],
            seed,
            version: 1,
            versionNonce: seed,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
          rect.id = id;
          rawElements.push(rect);
        } else if (kind === 1) {
          const ellipse = newElement({
            type: "ellipse",
            x,
            y,
            width: w,
            height: h,
            angle,
            groupIds: [groupId],
            seed,
            version: 1,
            versionNonce: seed,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawEllipseElement>>;
          ellipse.id = id;
          rawElements.push(ellipse);
        } else if (kind === 2) {
          const diamond = newElement({
            type: "diamond",
            x,
            y,
            width: w,
            height: h,
            angle,
            groupIds: [groupId],
            seed,
            version: 1,
            versionNonce: seed,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawDiamondElement>>;
          diamond.id = id;
          rawElements.push(diamond);
        } else if (kind === 3) {
          const line = newLinearElement({
            type: "line",
            x,
            y,
            width: w,
            height: h,
            angle: 0 as Radians,
            points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(w, h)],
            groupIds: [groupId],
            seed,
            version: 1,
            versionNonce: seed,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
          line.id = id;
          rawElements.push(line);
        } else {
          const arrow = newArrowElement({
            type: "arrow",
            x,
            y,
            width: w,
            height: h,
            angle: 0 as Radians,
            points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(w, h)],
            endArrowhead: "arrow",
            elbowed: false,
            groupIds: [groupId],
            seed,
            version: 1,
            versionNonce: seed,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
          arrow.id = id;
          rawElements.push(arrow);
        }
      }
      groupMemberIds.push(memberIds);
    }

    // 3. Dedicated solo-selected rectangle (inside initial viewport) & extremal rectangle
    const soloRect = newElement({
      type: "rectangle",
      x: 320,
      y: 260,
      width: 140,
      height: 90,
      seed: 120_000,
      version: 1,
      versionNonce: 120_000,
      created: 1,
    }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
    soloRect.id = "perf10-solo";
    rawElements.push(soloRect);

    const extremalRect = newElement({
      type: "rectangle",
      x: 13_500,
      y: 9_800,
      width: 200,
      height: 150,
      seed: 120_001,
      version: 1,
      versionNonce: 120_001,
      created: 1,
    }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
    extremalRect.id = "perf10-extremal";
    rawElements.push(extremalRect);

    // 4. 200 bound-text pairs (150 rect + bound text, 50 arrow + bound text = 400 elements)
    for (let i = 0; i < 150; i++) {
      const seed = 130_000 + i;
      const rectId = `perf10-bt-rect-${i}`;
      const textId = `perf10-bt-text-${i}`;
      const x = -2_000 + rand() * 12_000;
      const y = -1_500 + rand() * 8_500;
      const rect = newElement({
        type: "rectangle",
        x,
        y,
        width: 140,
        height: 70,
        boundElements: [{ id: textId, type: "text" }],
        seed,
        version: 1,
        versionNonce: seed,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rect.id = rectId;

      const label = newTextElement({
        x: x + 12,
        y: y + 18,
        text: WORDS[i % WORDS.length],
        originalText: WORDS[i % WORDS.length],
        containerId: rectId,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 16,
        seed: seed + 1_000,
        version: 1,
        versionNonce: seed + 1_000,
        created: 1,
      }) as Mutable<NonDeletedExcalidrawElement>;
      label.id = textId;
      label.width = 64;
      label.height = 20;

      rawElements.push(rect, label);
    }

    for (let i = 0; i < 50; i++) {
      const seed = 140_000 + i;
      const arrowId = `perf10-bt-arrow-${i}`;
      const textId = `perf10-bt-arrow-text-${i}`;
      const x = -2_000 + rand() * 11_500;
      const y = -1_500 + rand() * 8_000;
      const arrow = newArrowElement({
        type: "arrow",
        x,
        y,
        width: 180,
        height: 40,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(180, 40)],
        endArrowhead: "arrow",
        elbowed: false,
        boundElements: [{ id: textId, type: "text" }],
        seed,
        version: 1,
        versionNonce: seed,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arrow.id = arrowId;

      const label = newTextElement({
        x: x + 60,
        y: y + 10,
        text: WORDS[i % WORDS.length],
        originalText: WORDS[i % WORDS.length],
        containerId: arrowId,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 16,
        seed: seed + 1_000,
        version: 1,
        versionNonce: seed + 1_000,
        created: 1,
      }) as Mutable<NonDeletedExcalidrawElement>;
      label.id = textId;
      label.width = 58;
      label.height = 20;

      rawElements.push(arrow, label);
    }

    // 5. Remaining 4,388 mixed ungrouped elements (total = 10 + 200 + 2 + 400 + 4,388 = 5,000)
    const remoteVisiblePositions: readonly [number, number][] = [
      [120, 120],
      [560, 160],
      [880, 320],
      [1_080, 480],
    ];
    for (let i = 0; i < 4_388; i++) {
      const seed = 150_000 + i;
      const id = `perf10-el-${i}`;
      if (i < remoteVisiblePositions.length) {
        const [rx, ry] = remoteVisiblePositions[i];
        const rect = newElement({
          type: "rectangle",
          x: rx,
          y: ry,
          width: 110,
          height: 75,
          seed,
          version: 1,
          versionNonce: seed,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        rect.id = id;
        rawElements.push(rect);
        continue;
      }

      const x = -2_500 + rand() * 13_000;
      const y = -1_800 + rand() * 9_000;
      const w = 40 + rand() * 160;
      const h = 30 + rand() * 130;
      const kind = i % 6;

      if (kind === 0) {
        const rect = newElement({
          type: "rectangle",
          x,
          y,
          width: w,
          height: h,
          angle: (i % 12 === 0 ? (rand() - 0.5) * 0.8 : 0) as Radians,
          seed,
          version: 1,
          versionNonce: seed,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        rect.id = id;
        rawElements.push(rect);
      } else if (kind === 1) {
        const ellipse = newElement({
          type: "ellipse",
          x,
          y,
          width: w,
          height: h,
          angle: (i % 18 === 1 ? (rand() - 0.5) * 0.8 : 0) as Radians,
          seed,
          version: 1,
          versionNonce: seed,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawEllipseElement>>;
        ellipse.id = id;
        rawElements.push(ellipse);
      } else if (kind === 2) {
        const diamond = newElement({
          type: "diamond",
          x,
          y,
          width: w,
          height: h,
          seed,
          version: 1,
          versionNonce: seed,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawDiamondElement>>;
        diamond.id = id;
        rawElements.push(diamond);
      } else if (kind === 3) {
        const line = newLinearElement({
          type: "line",
          x,
          y,
          width: w,
          height: h,
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(w, h)],
          seed,
          version: 1,
          versionNonce: seed,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
        line.id = id;
        rawElements.push(line);
      } else if (kind === 4) {
        const arrow = newArrowElement({
          type: "arrow",
          x,
          y,
          width: w,
          height: h,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(w * 0.5, h * 0.3),
            pointFrom<LocalPoint>(w, h),
          ],
          endArrowhead: "arrow",
          elbowed: false,
          seed,
          version: 1,
          versionNonce: seed,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
        arrow.id = id;
        rawElements.push(arrow);
      } else {
        const freedraw = newFreeDrawElement({
          type: "freedraw",
          x,
          y,
          width: w,
          height: h,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(w * 0.4, h * 0.7),
            pointFrom<LocalPoint>(w, h),
          ],
          pressures: [],
          simulatePressure: true,
          seed,
          version: 1,
          versionNonce: seed,
          created: 1,
        }) as Mutable<NonDeletedExcalidrawElement>;
        freedraw.id = id;
        rawElements.push(freedraw);
      }
    }

    const scene = new Scene(rawElements, { skipValidation: true });
    expect(scene.getNonDeletedElements()).toHaveLength(5_000);

    const allElementsMap = scene.getNonDeletedElementsMap();
    const elementsMap = toBrandedType<RenderableElementsMap>(allElementsMap);
    const renderer = new Renderer(scene);
    const { visibleElements } = renderer.getRenderableElements({
      zoom: { value: 1 as NormalizedZoomValue },
      offsetLeft: 0,
      offsetTop: 0,
      scrollX: 0,
      scrollY: 0,
      width: VIEWPORT_W,
      height: VIEWPORT_H,
      editingTextElement: null,
      newElement: null,
      selectedElements: [],
      selectedElementsAreBeingDragged: false,
      frameToHighlight: null,
    });

    const desktopEditorInterface: EditorInterface = {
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

    const liveSolo = allElementsMap.get(soloRect.id)! as Mutable<
      NonDeleted<ExcalidrawRectangleElement>
    >;
    const soloBaseX = liveSolo.x;
    const soloBaseY = liveSolo.y;
    let mutationNonce = 500_000;

    // --- 10a: Interactive Scene Solo Selection Render (5k els, 60 frames, 1 selected) ---
    const soloAppState = createFullAppState({
      width: VIEWPORT_W,
      height: VIEWPORT_H,
      scrollX: 0,
      scrollY: 0,
      zoom: { value: 1 as NormalizedZoomValue },
      selectedElementIds: { [liveSolo.id]: true },
      selectedGroupIds: {},
      editingGroupId: null,
      selectedLinearElement: null,
    });
    const soloApp = createSnappingApp(soloAppState, scene);
    const soloSelectedElements: readonly NonDeletedExcalidrawElement[] = [
      liveSolo,
    ];
    const soloRenderConfig: InteractiveCanvasRenderConfig = {
      remoteSelectedElementIds: new Map(),
      remotePointerViewportCoords: new Map(),
      remotePointerUserStates: new Map(),
      remotePointerUsernames: new Map(),
      remotePointerButton: new Map(),
      selectionColor: "#6965db",
      lastViewportPosition: { x: 0, y: 0 },
      renderScrollbars: false,
    };

    let last10aCallbacks = 0;
    const bench10a = measureBenchmark(
      "10a. Interactive Scene Solo Selection Render (5k els, 60 frames, 1 selected)",
      1,
      5,
      () => {
        let callbacks = 0;
        const onRenderCallback = () => {
          callbacks++;
        };
        for (let f = 0; f < 60; f++) {
          liveSolo.x = soloBaseX + f * 3;
          liveSolo.y = soloBaseY + (f % 10) * 2;
          liveSolo.version += 1;
          liveSolo.versionNonce = ++mutationNonce;

          renderInteractiveScene({
            app: soloApp,
            canvas,
            elementsMap,
            visibleElements,
            selectedElements: soloSelectedElements,
            allElementsMap,
            scale: 1,
            appState: soloAppState,
            renderConfig: soloRenderConfig,
            editorInterface: desktopEditorInterface,
            callback: onRenderCallback,
            deltaTime: 16,
          });
        }
        liveSolo.x = soloBaseX;
        liveSolo.y = soloBaseY;
        liveSolo.version += 1;
        liveSolo.versionNonce = ++mutationNonce;
        last10aCallbacks = callbacks;
      },
    );

    // --- 10b: Interactive Scene Multi-Group + Remote Selection (5k els, 30 frames) ---
    const selectedGroupIds10b: Record<GroupId, boolean> = {};
    const selectedElementIds10b: Record<string, true> = {};
    const selectedElements10b: NonDeletedExcalidrawElement[] = [];
    for (let g = 0; g < 10; g++) {
      const groupId = `perf10-group-${g}` as GroupId;
      selectedGroupIds10b[groupId] = true;
      for (const id of groupMemberIds[g]) {
        selectedElementIds10b[id] = true;
        selectedElements10b.push(allElementsMap.get(id)!);
      }
    }
    const editingGroupId10b = "perf10-group-10" as GroupId;
    const editingGroupSelectedId = groupMemberIds[10][0];
    selectedElementIds10b[editingGroupSelectedId] = true;
    selectedElements10b.push(allElementsMap.get(editingGroupSelectedId)!);

    const socketA = toBrandedType<SocketId>("perf10-client-a");
    const socketB = toBrandedType<SocketId>("perf10-client-b");
    const collaborators10b = new Map<SocketId, Collaborator>([
      [socketA, { id: "perf10-user-a", username: "Alice" }],
      [socketB, { id: "perf10-user-b", username: "Bob" }],
    ]);
    const remoteSelectedElementIds10b = new Map<
      ExcalidrawElement["id"],
      SocketId[]
    >([
      ["perf10-el-0", [socketA]],
      ["perf10-el-1", [socketA]],
      ["perf10-el-2", [socketB]],
      ["perf10-el-3", [socketA, socketB]],
    ]);
    const multiGroupRenderConfig: InteractiveCanvasRenderConfig = {
      remoteSelectedElementIds: remoteSelectedElementIds10b,
      remotePointerViewportCoords: new Map(),
      remotePointerUserStates: new Map(),
      remotePointerUsernames: new Map(),
      remotePointerButton: new Map(),
      selectionColor: "#6965db",
      lastViewportPosition: { x: 0, y: 0 },
      renderScrollbars: false,
    };
    const multiGroupFrameStates: AppState[] = Array.from(
      { length: 30 },
      (_, f) =>
        createFullAppState({
          width: VIEWPORT_W,
          height: VIEWPORT_H,
          scrollX: -f * 4,
          scrollY: -f * 2,
          zoom: { value: 1 as NormalizedZoomValue },
          selectedElementIds: selectedElementIds10b,
          selectedGroupIds: selectedGroupIds10b,
          editingGroupId: editingGroupId10b,
          collaborators: collaborators10b,
          selectedLinearElement: null,
        }),
    );
    const multiGroupApp = createSnappingApp(multiGroupFrameStates[0], scene);

    let last10bCallbacks = 0;
    const bench10b = measureBenchmark(
      "10b. Interactive Scene Multi-Group + Remote Selection (5k els, 30 frames, 10 selected groups + 2 remote clients)",
      1,
      5,
      () => {
        let callbacks = 0;
        const onRenderCallback = () => {
          callbacks++;
        };
        for (let f = 0; f < 30; f++) {
          renderInteractiveScene({
            app: multiGroupApp,
            canvas,
            elementsMap,
            visibleElements,
            selectedElements: selectedElements10b,
            allElementsMap,
            scale: 1,
            appState: multiGroupFrameStates[f],
            renderConfig: multiGroupRenderConfig,
            editorInterface: desktopEditorInterface,
            callback: onRenderCallback,
            deltaTime: 16,
          });
        }
        last10bCallbacks = callbacks;
      },
    );

    // Deterministic single-frame geometric verification outside timed loops
    let borderCount10a = 0;
    let checksum10a = 0;
    let borderCount10b = 0;
    let checksum10b = 0;
    {
      const origStrokeRect = RendererHelpers.strokeRectWithRotation_simple;
      let activeCount = 0;
      let activeChecksum = 0;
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
            if (!fill) {
              activeCount++;
              activeChecksum += Math.abs(x) + Math.abs(y) + width + height;
            }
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
          },
        );
      try {
        renderInteractiveScene({
          app: soloApp,
          canvas,
          elementsMap,
          visibleElements,
          selectedElements: soloSelectedElements,
          allElementsMap,
          scale: 1,
          appState: soloAppState,
          renderConfig: soloRenderConfig,
          editorInterface: desktopEditorInterface,
          callback: () => {},
          deltaTime: 16,
        });
        borderCount10a = activeCount;
        checksum10a = activeChecksum;

        activeCount = 0;
        activeChecksum = 0;
        renderInteractiveScene({
          app: multiGroupApp,
          canvas,
          elementsMap,
          visibleElements,
          selectedElements: selectedElements10b,
          allElementsMap,
          scale: 1,
          appState: multiGroupFrameStates[0],
          renderConfig: multiGroupRenderConfig,
          editorInterface: desktopEditorInterface,
          callback: () => {},
          deltaTime: 16,
        });
        borderCount10b = activeCount;
        checksum10b = activeChecksum;
      } finally {
        strokeSpy.mockRestore();
      }
    }

    // --- 10c: ScrollBars Scene Bounds (5k els, 60 frames: 40 pan/zoom + 20 drags incl. extremal shrink) ---
    const liveExtremal = allElementsMap.get(extremalRect.id)! as Mutable<
      NonDeleted<ExcalidrawRectangleElement>
    >;
    const extBaseX = liveExtremal.x;
    const extBaseY = liveExtremal.y;

    const panZoomStates: AppState[] = Array.from({ length: 40 }, (_, f) =>
      createFullAppState({
        width: VIEWPORT_W,
        height: VIEWPORT_H,
        scrollX: -1_500 + f * 95,
        scrollY: -1_000 + (f % 10) * 140,
        zoom: { value: (0.5 + (f % 8) * 0.25) as NormalizedZoomValue },
      }),
    );
    const dragViewportState = createFullAppState({
      width: VIEWPORT_W,
      height: VIEWPORT_H,
      scrollX: -200,
      scrollY: -150,
      zoom: { value: 1 as NormalizedZoomValue },
    });

    const accumulateBar = (bar: ScrollBars["horizontal"]): number =>
      bar ? bar.x + bar.y + bar.width + bar.height + bar.deltaMultiplier : 0;

    let last10cChecksum = 0;
    let last10cHCount = 0;
    let last10cVCount = 0;
    let lastExpandedHWidth = 0;
    let lastShrunkHWidth = 0;

    const bench10c = measureBenchmark(
      "10c. ScrollBars Scene Bounds (5k els, 60 frames: 40 pan/zoom + 20 single-element drags incl. extremal shrink)",
      1,
      5,
      () => {
        if (liveSolo.x !== soloBaseX || liveSolo.y !== soloBaseY) {
          liveSolo.x = soloBaseX;
          liveSolo.y = soloBaseY;
          liveSolo.version += 1;
          liveSolo.versionNonce = ++mutationNonce;
        }
        if (liveExtremal.x !== extBaseX || liveExtremal.y !== extBaseY) {
          liveExtremal.x = extBaseX;
          liveExtremal.y = extBaseY;
          liveExtremal.version += 1;
          liveExtremal.versionNonce = ++mutationNonce;
        }

        let checksum = 0;
        let hCount = 0;
        let vCount = 0;
        let expandedHWidth = 0;
        let shrunkHWidth = 0;

        for (let f = 0; f < 40; f++) {
          const sb = getScrollBars(
            elementsMap,
            VIEWPORT_W,
            VIEWPORT_H,
            panZoomStates[f],
          );
          if (sb.horizontal) {
            hCount++;
            checksum += accumulateBar(sb.horizontal);
          }
          if (sb.vertical) {
            vCount++;
            checksum += accumulateBar(sb.vertical);
          }
        }

        for (let d = 0; d < 20; d++) {
          if (d < 5) {
            // Interior element drag (scene bounds unchanged)
            liveSolo.x = soloBaseX + (d + 1) * 15;
            liveSolo.y = soloBaseY + (d + 1) * 10;
            liveSolo.version += 1;
            liveSolo.versionNonce = ++mutationNonce;
          } else if (d < 12) {
            // Outward expansion of extremal element
            const step = d - 4;
            liveExtremal.x = extBaseX + step * 140;
            liveExtremal.y = extBaseY + step * 110;
            liveExtremal.version += 1;
            liveExtremal.versionNonce = ++mutationNonce;
          } else {
            // Inward shrink of extremal element strictly inside remaining 4,999 elements
            const step = d - 11;
            liveExtremal.x = extBaseX + 980 - step * 1_100;
            liveExtremal.y = extBaseY + 770 - step * 750;
            liveExtremal.version += 1;
            liveExtremal.versionNonce = ++mutationNonce;
          }

          const sb = getScrollBars(
            elementsMap,
            VIEWPORT_W,
            VIEWPORT_H,
            dragViewportState,
          );
          if (sb.horizontal) {
            hCount++;
            checksum += accumulateBar(sb.horizontal);
            if (d === 11) {
              expandedHWidth = sb.horizontal.width;
            } else if (d === 19) {
              shrunkHWidth = sb.horizontal.width;
            }
          }
          if (sb.vertical) {
            vCount++;
            checksum += accumulateBar(sb.vertical);
          }
        }

        last10cChecksum = checksum;
        last10cHCount = hCount;
        last10cVCount = vCount;
        lastExpandedHWidth = expandedHWidth;
        lastShrunkHWidth = shrunkHWidth;
      },
    );

    // Restore mutated elements cleanly
    liveSolo.x = soloBaseX;
    liveSolo.y = soloBaseY;
    liveSolo.version += 1;
    liveSolo.versionNonce = ++mutationNonce;
    liveExtremal.x = extBaseX;
    liveExtremal.y = extBaseY;
    liveExtremal.version += 1;
    liveExtremal.versionNonce = ++mutationNonce;

    expect(bench10a.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench10b.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench10c.medianMs).toBeGreaterThanOrEqual(0);
    expect(last10aCallbacks).toBe(60);
    expect(last10bCallbacks).toBe(30);
    expect(borderCount10a).toBe(1);
    expect(borderCount10b).toBe(18);
    expect(Number.isFinite(checksum10a)).toBe(true);
    expect(checksum10a).toBeGreaterThan(0);
    expect(Number.isFinite(checksum10b)).toBe(true);
    expect(checksum10b).toBeGreaterThan(0);
    expect(last10cHCount).toBe(60);
    expect(last10cVCount).toBe(60);
    expect(Number.isFinite(last10cChecksum)).toBe(true);
    expect(last10cChecksum).not.toBe(0);
    expect(lastShrunkHWidth).toBeGreaterThan(lastExpandedHWidth);

    console.info(
      `[BENCH-DETAIL] Interactive Scene & ScrollBars (5k els, visible=${
        visibleElements.length
      }): 10a(borders=${borderCount10a}, checksum=${checksum10a.toFixed(
        2,
      )}), 10b(borders=${borderCount10b}, checksum=${checksum10b.toFixed(
        2,
      )}), 10c(hNonNull=${last10cHCount}, vNonNull=${last10cVCount}, expandedHWidth=${lastExpandedHWidth.toFixed(
        4,
      )}, shrunkHWidth=${lastShrunkHWidth.toFixed(
        4,
      )}, checksum=${last10cChecksum.toFixed(4)})`,
    );
  });

  it("Bench #11: Renderer Pan/Zoom Culling, Curve/FreeDraw Absolute Coords & Steady-State Blit (5,000 els)", () => {
    const VIEWPORT_W = 1440;
    const VIEWPORT_H = 900;

    // =========================================================================
    // 11a. 5,000-element Pan + Zoom + Drag Viewport Culling (60 frames)
    // =========================================================================
    const rand11a = createMulberry32(11011);
    const raw11a: NonDeletedExcalidrawElement[] = [];

    // 40 named frames to exercise zoom-dependent topBleed = frameTitleHeight / zoomValue
    for (let f = 0; f < 40; f++) {
      const seed = 210_000 + f;
      const frame = newFrameElement({
        x: -1_500 + (f % 8) * 1_650,
        y: -1_000 + Math.floor(f / 8) * 1_900,
        width: 820,
        height: 580,
        name: `Perf11 Frame ${f}`,
        seed,
        version: 1,
        versionNonce: seed,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      frame.id = `perf11a-frame-${f}`;
      raw11a.push(frame);
    }

    // 300 curved arrows (roundness type 2) + 150 bound text labels = 450 elements
    for (let i = 0; i < 300; i++) {
      const seed = 211_000 + i;
      const arrowId = `perf11a-carrow-${i}`;
      const textId = `perf11a-carrow-txt-${i}`;
      const hasBoundText = i < 150;
      const x = -1_800 + rand11a() * 13_000;
      const y = -1_200 + rand11a() * 10_000;
      const w = 140 + rand11a() * 240;
      const h = 40 + rand11a() * 140;
      const pts: LocalPoint[] =
        i % 2 === 0
          ? [
              pointFrom<LocalPoint>(0, 0),
              pointFrom<LocalPoint>(w * 0.45, -h * 0.6),
              pointFrom<LocalPoint>(w, h),
            ]
          : [
              pointFrom<LocalPoint>(0, 0),
              pointFrom<LocalPoint>(w * 0.3, h * 0.8),
              pointFrom<LocalPoint>(w * 0.7, -h * 0.3),
              pointFrom<LocalPoint>(w, h * 0.5),
            ];
      const arrow = newArrowElement({
        type: "arrow",
        x,
        y,
        width: w,
        height: h,
        angle: (i % 4 === 0 ? (rand11a() - 0.5) * 0.8 : 0) as Radians,
        points: pts,
        roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
        endArrowhead: i % 5 === 0 ? "circle_outline" : "arrow",
        elbowed: false,
        boundElements: hasBoundText ? [{ id: textId, type: "text" }] : null,
        seed,
        version: 1,
        versionNonce: seed,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arrow.id = arrowId;
      raw11a.push(arrow);

      if (hasBoundText) {
        const label = newTextElement({
          x: x + w * 0.35,
          y: y + h * 0.25,
          text: WORDS[i % WORDS.length],
          originalText: WORDS[i % WORDS.length],
          containerId: arrowId,
          fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
          fontSize: 16,
          seed: seed + 10_000,
          version: 1,
          versionNonce: seed + 10_000,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
        label.id = textId;
        label.width = 62;
        label.height = 22;
        raw11a.push(label);
      }
    }

    // 150 straight / elbow arrows (75 elbow, 75 straight)
    for (let i = 0; i < 150; i++) {
      const seed = 212_000 + i;
      const x = -1_800 + rand11a() * 13_000;
      const y = -1_200 + rand11a() * 10_000;
      const w = 120 + rand11a() * 200;
      const h = 60 + rand11a() * 140;
      const isElbow = i < 75;
      const arrow = newArrowElement({
        type: "arrow",
        x,
        y,
        width: w,
        height: h,
        points: isElbow
          ? [
              pointFrom<LocalPoint>(0, 0),
              pointFrom<LocalPoint>(w, 0),
              pointFrom<LocalPoint>(w, h),
            ]
          : [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(w, h)],
        roundness: null,
        endArrowhead: i % 3 === 0 ? null : "arrow",
        elbowed: isElbow,
        seed,
        version: 1,
        versionNonce: seed,
        created: 1,
      }) as Mutable<
        NonDeleted<ExcalidrawArrowElement | ExcalidrawElbowArrowElement>
      >;
      arrow.id = `perf11a-sarrow-${i}`;
      raw11a.push(arrow);
    }

    // 200 lines (2–4 points, some rotated)
    for (let i = 0; i < 200; i++) {
      const seed = 213_000 + i;
      const x = -1_800 + rand11a() * 13_000;
      const y = -1_200 + rand11a() * 10_000;
      const w = 100 + rand11a() * 220;
      const h = 40 + rand11a() * 150;
      const line = newLinearElement({
        type: "line",
        x,
        y,
        width: w,
        height: h,
        angle: (i % 3 === 0 ? (rand11a() - 0.5) * 0.9 : 0) as Radians,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(w * 0.5, h * 0.7),
          pointFrom<LocalPoint>(w, h),
        ],
        seed,
        version: 1,
        versionNonce: seed,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
      line.id = `perf11a-line-${i}`;
      raw11a.push(line);
    }

    // 200 freedraw strokes with 60–100 points each
    for (let i = 0; i < 200; i++) {
      const seed = 214_000 + i;
      const x = -1_800 + rand11a() * 13_000;
      const y = -1_200 + rand11a() * 10_000;
      const ptCount = 60 + (i % 41);
      const pts: LocalPoint[] = [];
      let curX = 0;
      let curY = 0;
      for (let p = 0; p < ptCount; p++) {
        pts.push(pointFrom<LocalPoint>(curX, curY));
        curX += 2.5 + rand11a() * 3.5;
        curY += (rand11a() - 0.48) * 6;
      }
      const fd = newFreeDrawElement({
        type: "freedraw",
        x,
        y,
        width: Math.max(20, Math.abs(curX)),
        height: 80,
        strokeWidth: 2 + (i % 7),
        angle: (i % 5 === 0 ? (rand11a() - 0.5) * 0.7 : 0) as Radians,
        points: pts,
        pressures: [],
        simulatePressure: true,
        seed,
        version: 1,
        versionNonce: seed,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFreeDrawElement>>;
      fd.id = `perf11a-fd-${i}`;
      raw11a.push(fd);
    }

    // 200 standalone text elements
    for (let i = 0; i < 200; i++) {
      const seed = 215_000 + i;
      const txt = newTextElement({
        x: -1_800 + rand11a() * 13_000,
        y: -1_200 + rand11a() * 10_000,
        text: WORDS[i % WORDS.length],
        originalText: WORDS[i % WORDS.length],
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 16 + (i % 3) * 4,
        angle: (i % 6 === 0 ? 0.3 : 0) as Radians,
        seed,
        version: 1,
        versionNonce: seed,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      txt.id = `perf11a-txt-${i}`;
      txt.width = 72;
      txt.height = 24;
      raw11a.push(txt);
    }

    // 1 dedicated drag rectangle along the pan path
    const dragRect11a = newElement({
      type: "rectangle",
      x: 1_800,
      y: 1_200,
      width: 140,
      height: 90,
      seed: 216_000,
      version: 1,
      versionNonce: 216_000,
      created: 1,
    }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
    dragRect11a.id = "perf11a-drag-rect";
    raw11a.push(dragRect11a);

    // 3,759 mixed shapes (rectangles, diamonds, ellipses; ~25% rotated) -> total 5,000
    for (let i = 0; i < 3_759; i++) {
      const seed = 217_000 + i;
      const x = -1_800 + rand11a() * 13_000;
      const y = -1_200 + rand11a() * 10_000;
      const w = 50 + rand11a() * 170;
      const h = 36 + rand11a() * 130;
      const angle = (i % 4 === 0 ? (rand11a() - 0.5) * 1.2 : 0) as Radians;
      const kind = i % 3;
      const type =
        kind === 0 ? "rectangle" : kind === 1 ? "diamond" : "ellipse";
      const shape = newElement({
        type,
        x,
        y,
        width: w,
        height: h,
        angle,
        seed,
        version: 1,
        versionNonce: seed,
        created: 1,
      }) as Mutable<
        NonDeleted<
          | ExcalidrawRectangleElement
          | ExcalidrawDiamondElement
          | ExcalidrawEllipseElement
        >
      >;
      shape.id = `perf11a-shape-${i}`;
      raw11a.push(shape);
    }

    const scene11a = new Scene(raw11a, { skipValidation: true });
    expect(scene11a.getNonDeletedElements()).toHaveLength(5_000);
    const renderer11a = new Renderer(scene11a);
    const liveDrag11a = scene11a.getNonDeletedElement(
      dragRect11a.id,
    )! as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
    const drag11aBaseX = liveDrag11a.x;
    const drag11aBaseY = liveDrag11a.y;
    const emptySelected11a: readonly NonDeletedExcalidrawElement[] = [];

    type ViewportFrame = {
      scrollX: number;
      scrollY: number;
      zoom: { value: NormalizedZoomValue };
      dragStep: number;
    };
    const frames11a: ViewportFrame[] = [];
    // 30 smooth pan frames
    for (let f = 0; f < 30; f++) {
      frames11a.push({
        scrollX: -200 - f * 260,
        scrollY: -100 - (f % 10) * 240,
        zoom: { value: 1 as NormalizedZoomValue },
        dragStep: -1,
      });
    }
    // 15 zoom frames sweeping 0.25 -> 2.0
    for (let k = 0; k < 15; k++) {
      frames11a.push({
        scrollX: -1_200,
        scrollY: -900,
        zoom: { value: (0.25 + (k / 14) * 1.75) as NormalizedZoomValue },
        dragStep: -1,
      });
    }
    // 15 pan + single-element drag frames
    for (let k = 0; k < 15; k++) {
      frames11a.push({
        scrollX: -1_400 - k * 35,
        scrollY: -950 - k * 20,
        zoom: { value: 1 as NormalizedZoomValue },
        dragStep: k,
      });
    }

    let last11aVisibleSum = 0;
    let last11aCoordChecksum = 0;
    let last11aFinalVisible = 0;

    const bench11a = measureBenchmark(
      "11a. Renderer Pan+Zoom+Drag Viewport Culling (5k els, 60 frames)",
      1,
      3,
      () => {
        if (liveDrag11a.x !== drag11aBaseX || liveDrag11a.y !== drag11aBaseY) {
          scene11a.mutateElement(
            liveDrag11a,
            { x: drag11aBaseX, y: drag11aBaseY },
            { informMutation: true, isDragging: false },
          );
        }

        let visibleSum = 0;
        let coordChecksum = 0;
        let finalVisible = 0;

        for (let f = 0; f < frames11a.length; f++) {
          const frame = frames11a[f];
          if (frame.dragStep >= 0) {
            scene11a.mutateElement(
              liveDrag11a,
              {
                x: drag11aBaseX + (frame.dragStep + 1) * 24,
                y: drag11aBaseY + (frame.dragStep + 1) * 14,
              },
              { informMutation: true, isDragging: true },
            );
          }

          const { visibleElements } = renderer11a.getRenderableElements({
            zoom: frame.zoom,
            offsetLeft: 0,
            offsetTop: 0,
            scrollX: frame.scrollX,
            scrollY: frame.scrollY,
            width: VIEWPORT_W,
            height: VIEWPORT_H,
            editingTextElement: null,
            newElement: null,
            selectedElements: emptySelected11a,
            selectedElementsAreBeingDragged: false,
            frameToHighlight: null,
          });
          const len = visibleElements.length;
          visibleSum += len;
          finalVisible = len;
          if (len > 0) {
            const first = visibleElements[0];
            const mid = visibleElements[len >> 1];
            const last = visibleElements[len - 1];
            coordChecksum +=
              (f + 1) * (first.x + first.y + mid.x + mid.y + last.x + last.y);
          }
        }

        last11aVisibleSum = visibleSum;
        last11aCoordChecksum = coordChecksum;
        last11aFinalVisible = finalVisible;
      },
    );

    scene11a.mutateElement(
      liveDrag11a,
      { x: drag11aBaseX, y: drag11aBaseY },
      { informMutation: true, isDragging: false },
    );

    // =========================================================================
    // 11b. getElementAbsoluteCoords (400 Curved Arrows + 200 High-Point FreeDraws)
    // =========================================================================
    const rand11b = createMulberry32(11012);
    const arrowheads11b: readonly (Arrowhead | null)[] = [
      null,
      "arrow",
      "triangle",
      "circle_outline",
      "diamond_outline",
      "triangle_outline",
      "cardinality_zero_or_one",
      "cardinality_zero_or_many",
    ];
    const arrows11b: Mutable<NonDeleted<ExcalidrawArrowElement>>[] = [];
    const freedraws11b: Mutable<NonDeleted<ExcalidrawFreeDrawElement>>[] = [];
    const map11bEntries: [string, NonDeletedExcalidrawElement][] = [];

    for (let i = 0; i < 400; i++) {
      const seed = 220_000 + i;
      const arrowId = `perf11b-arrow-${i}`;
      const btId = `perf11b-arrow-bt-${i}`;
      const hasBoundText = i < 80;
      const x = -500 + rand11b() * 4_000;
      const y = -400 + rand11b() * 3_000;
      const w = 140 + rand11b() * 260;
      const h = 50 + rand11b() * 180;
      const ptCount = 3 + (i % 3); // 3..5 points
      const pts: LocalPoint[] = [];
      for (let p = 0; p < ptCount; p++) {
        const t = p / (ptCount - 1);
        const wave =
          p === 0 || p === ptCount - 1 ? 0 : (p % 2 === 1 ? -1 : 1) * h * 0.65;
        pts.push(pointFrom<LocalPoint>(w * t, h * t + wave));
      }
      const arrow = newArrowElement({
        type: "arrow",
        x,
        y,
        width: w,
        height: h,
        angle: (i % 3 === 0 ? (rand11b() - 0.5) * 1.1 : 0) as Radians,
        points: pts,
        roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
        startArrowhead: i % 7 === 0 ? "diamond_outline" : null,
        endArrowhead: arrowheads11b[i % arrowheads11b.length],
        elbowed: false,
        boundElements: hasBoundText ? [{ id: btId, type: "text" }] : null,
        seed,
        version: 1,
        versionNonce: seed,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arrow.id = arrowId;
      arrows11b.push(arrow);
      map11bEntries.push([arrowId, arrow]);

      if (hasBoundText) {
        const bt = newTextElement({
          x: x + w * 0.4,
          y: y + h * 0.3,
          text: WORDS[i % WORDS.length],
          originalText: WORDS[i % WORDS.length],
          containerId: arrowId,
          fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
          fontSize: 16,
          seed: seed + 10_000,
          version: 1,
          versionNonce: seed + 10_000,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
        bt.id = btId;
        bt.width = 68;
        bt.height = 22;
        map11bEntries.push([btId, bt]);
      }

      // Pre-warm ShapeCache for steady-state measurement
      ShapeCache.generateElementShape(arrow, null);
    }

    for (let i = 0; i < 200; i++) {
      const seed = 225_000 + i;
      const fdId = `perf11b-fd-${i}`;
      const x = -500 + rand11b() * 4_000;
      const y = -400 + rand11b() * 3_000;
      const ptCount = 80 + (i % 41); // 80..120 points
      const pts: LocalPoint[] = [];
      let curX = 0;
      let curY = 0;
      for (let p = 0; p < ptCount; p++) {
        pts.push(pointFrom<LocalPoint>(curX, curY));
        curX += 2 + rand11b() * 3;
        curY += (rand11b() - 0.5) * 8;
      }
      const fd = newFreeDrawElement({
        type: "freedraw",
        x,
        y,
        width: Math.max(20, Math.abs(curX)),
        height: 90,
        angle: (i % 3 === 0 ? (rand11b() - 0.5) * 1.1 : 0) as Radians,
        points: pts,
        pressures: [],
        simulatePressure: true,
        seed,
        version: 1,
        versionNonce: seed,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFreeDrawElement>>;
      fd.id = fdId;
      freedraws11b.push(fd);
      map11bEntries.push([fdId, fd]);
    }

    const map11b: ElementsMap = new Map(map11bEntries);
    const targets11b: readonly NonDeletedExcalidrawElement[] = [
      ...arrows11b,
      ...freedraws11b,
    ];
    const dragged11b: readonly Mutable<NonDeletedExcalidrawElement>[] = [
      ...arrows11b.slice(0, 50),
      ...freedraws11b.slice(0, 50),
    ];
    const dragged11bOrigins: readonly { x: number; y: number }[] =
      dragged11b.map((el) => ({ x: el.x, y: el.y }));
    let drag11bNonce = 600_000;
    let last11bChecksum = 0;

    const bench11b = measureBenchmark(
      "11b. getElementAbsoluteCoords (400 curved arrows + 200 freedraws, 40 static + 20 drag passes)",
      1,
      5,
      () => {
        let checksum = 0;
        const targetCount = targets11b.length;

        // 40 static passes
        for (let pass = 0; pass < 40; pass++) {
          for (let i = 0; i < targetCount; i++) {
            const c = getElementAbsoluteCoords(targets11b[i], map11b, true);
            checksum += c[0] + c[1] + c[2] + c[3] + c[4] + c[5];
          }
        }

        // 20 pure (x, y) drag passes on 50 arrows + 50 freedraws
        for (let step = 0; step < 20; step++) {
          for (let d = 0; d < dragged11b.length; d++) {
            const el = dragged11b[d];
            el.x += 3.5;
            el.y += 2.25;
            el.version += 1;
            el.versionNonce = ++drag11bNonce;
          }
          for (let i = 0; i < targetCount; i++) {
            const c = getElementAbsoluteCoords(targets11b[i], map11b, true);
            checksum += c[0] + c[1] + c[2] + c[3] + c[4] + c[5];
          }
        }

        // Restore exact initial coordinates after each round
        for (let d = 0; d < dragged11b.length; d++) {
          const el = dragged11b[d];
          el.x = dragged11bOrigins[d].x;
          el.y = dragged11bOrigins[d].y;
          el.version += 1;
          el.versionNonce = ++drag11bNonce;
        }

        last11bChecksum = checksum;
      },
    );

    // =========================================================================
    // 11c. renderElement / drawElementFromCanvas Steady-State Blit (1k els x 30 frames)
    // =========================================================================
    const buildBlitScene = (
      seedBase: number,
      tag: string,
    ): {
      scene: Scene;
      elements: readonly NonDeletedExcalidrawElement[];
      elementsMap: RenderableElementsMap;
      allElementsMap: ReturnType<Scene["getNonDeletedElementsMap"]>;
    } => {
      const r = createMulberry32(seedBase);
      const list: NonDeletedExcalidrawElement[] = [];

      // 220 rectangles (first 60 with rect-bound text labels) + 60 bound texts = 280
      for (let i = 0; i < 220; i++) {
        const s = seedBase + 1_000 + i;
        const rectId = `perf11c-${tag}-rect-${i}`;
        const btId = `perf11c-${tag}-rbt-${i}`;
        const hasText = i < 60;
        const x = 20 + r() * 1_220;
        const y = 20 + r() * 720;
        const rect = newElement({
          type: "rectangle",
          x,
          y,
          width: 110,
          height: 64,
          angle: (i % 5 === 0 ? 0.3 : 0) as Radians,
          boundElements: hasText ? [{ id: btId, type: "text" }] : null,
          seed: s,
          version: 1,
          versionNonce: s,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        rect.id = rectId;
        list.push(rect);

        if (hasText) {
          const bt = newTextElement({
            x: x + 16,
            y: y + 20,
            text: WORDS[i % WORDS.length],
            originalText: WORDS[i % WORDS.length],
            containerId: rectId,
            fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
            fontSize: 16,
            seed: s + 10_000,
            version: 1,
            versionNonce: s + 10_000,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
          bt.id = btId;
          bt.width = 70;
          bt.height = 20;
          list.push(bt);
        }
      }

      // 120 diamonds
      for (let i = 0; i < 120; i++) {
        const s = seedBase + 2_000 + i;
        const dia = newElement({
          type: "diamond",
          x: 20 + r() * 1_220,
          y: 20 + r() * 720,
          width: 90,
          height: 70,
          angle: (i % 4 === 0 ? 0.25 : 0) as Radians,
          seed: s,
          version: 1,
          versionNonce: s,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawDiamondElement>>;
        dia.id = `perf11c-${tag}-dia-${i}`;
        list.push(dia);
      }

      // 120 ellipses
      for (let i = 0; i < 120; i++) {
        const s = seedBase + 3_000 + i;
        const ell = newElement({
          type: "ellipse",
          x: 20 + r() * 1_220,
          y: 20 + r() * 720,
          width: 96,
          height: 64,
          seed: s,
          version: 1,
          versionNonce: s,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawEllipseElement>>;
        ell.id = `perf11c-${tag}-ell-${i}`;
        list.push(ell);
      }

      // 80 stickynotes
      for (let i = 0; i < 80; i++) {
        const s = seedBase + 4_000 + i;
        const note = newStickyNoteElement({
          type: "stickynote",
          x: 20 + r() * 1_200,
          y: 20 + r() * 680,
          width: 140,
          height: 140,
          seed: s,
          version: 1,
          versionNonce: s,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawStickyNoteElement>>;
        note.id = `perf11c-${tag}-sticky-${i}`;
        list.push(note);
      }

      // 100 unbound texts
      for (let i = 0; i < 100; i++) {
        const s = seedBase + 5_000 + i;
        const txt = newTextElement({
          x: 20 + r() * 1_240,
          y: 20 + r() * 760,
          text: WORDS[i % WORDS.length],
          originalText: WORDS[i % WORDS.length],
          fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
          fontSize: 18,
          seed: s,
          version: 1,
          versionNonce: s,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
        txt.id = `perf11c-${tag}-txt-${i}`;
        txt.width = 76;
        txt.height = 24;
        list.push(txt);
      }

      // 80 curved arrows (first 40 with arrow-bound text) + 40 bound texts = 120
      for (let i = 0; i < 80; i++) {
        const s = seedBase + 6_000 + i;
        const arrowId = `perf11c-${tag}-arr-${i}`;
        const btId = `perf11c-${tag}-abt-${i}`;
        const hasText = i < 40;
        const x = 30 + r() * 1_100;
        const y = 30 + r() * 700;
        const arrow = newArrowElement({
          type: "arrow",
          x,
          y,
          width: 180,
          height: 60,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(90, -30),
            pointFrom<LocalPoint>(180, 60),
          ],
          roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
          endArrowhead: "arrow",
          elbowed: false,
          boundElements: hasText ? [{ id: btId, type: "text" }] : null,
          seed: s,
          version: 1,
          versionNonce: s,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
        arrow.id = arrowId;
        list.push(arrow);

        if (hasText) {
          const bt = newTextElement({
            x: x + 65,
            y: y + 10,
            text: WORDS[i % WORDS.length],
            originalText: WORDS[i % WORDS.length],
            containerId: arrowId,
            fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
            fontSize: 16,
            seed: s + 10_000,
            version: 1,
            versionNonce: s + 10_000,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
          bt.id = btId;
          bt.width = 60;
          bt.height = 20;
          list.push(bt);
        }
      }

      // 140 freedraw strokes
      for (let i = 0; i < 140; i++) {
        const s = seedBase + 7_000 + i;
        const pts: LocalPoint[] = [];
        for (let p = 0; p < 20; p++) {
          pts.push(pointFrom<LocalPoint>(p * 5, ((p * 7 + i) % 19) - 9));
        }
        const fd = newFreeDrawElement({
          type: "freedraw",
          x: 20 + r() * 1_200,
          y: 20 + r() * 740,
          width: 95,
          height: 20,
          points: pts,
          pressures: [],
          simulatePressure: true,
          seed: s,
          version: 1,
          versionNonce: s,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawFreeDrawElement>>;
        fd.id = `perf11c-${tag}-fd-${i}`;
        list.push(fd);
      }

      // 40 frames -> total 280 + 120 + 120 + 80 + 100 + 120 + 140 + 40 = 1,000
      for (let i = 0; i < 40; i++) {
        const s = seedBase + 8_000 + i;
        const frame = newFrameElement({
          x: 20 + (i % 8) * 165,
          y: 20 + Math.floor(i / 8) * 160,
          width: 150,
          height: 130,
          name: `Blit Frame ${i}`,
          seed: s,
          version: 1,
          versionNonce: s,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
        frame.id = `perf11c-${tag}-frame-${i}`;
        list.push(frame);
      }

      const scene = new Scene(list, { skipValidation: true });
      const allElementsMap = scene.getNonDeletedElementsMap();
      return {
        scene,
        elements: scene.getNonDeletedElements(),
        elementsMap: toBrandedType<RenderableElementsMap>(allElementsMap),
        allElementsMap,
      };
    };

    const createBlitMockContext = () => {
      let a = 1;
      let b = 0;
      let c = 0;
      let d = 1;
      let e = 0;
      let f = 0;
      let globalAlpha = 1;
      let imageSmoothingEnabled = true;
      const stack: number[] = [];
      let drawImageCount = 0;
      let setTransformCount = 0;
      let checksum = 0;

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
          setTransformCount++;
          checksum += a + b + c + d + e * 0.01 + f * 0.01;
        },
        drawImage(
          _image: CanvasImageSource,
          dx: number,
          dy: number,
          dw?: number,
          dh?: number,
        ) {
          drawImageCount++;
          checksum += dx + dy + (dw ?? 0) * 0.1 + (dh ?? 0) * 0.1 + e + f;
        },
        beginPath() {},
        rect() {},
        roundRect() {},
        clip() {},
        stroke() {},
        closePath() {},
        strokeRect() {},
        fillRect() {},
        fillText() {},
      };

      return {
        context: ctxObj as unknown as CanvasRenderingContext2D,
        resetMetrics() {
          drawImageCount = 0;
          setTransformCount = 0;
          checksum = 0;
        },
        resetTransform(scale: number) {
          a = scale;
          b = 0;
          c = 0;
          d = scale;
          e = 0;
          f = 0;
          stack.length = 0;
        },
        getMetrics() {
          return { drawImageCount, setTransformCount, checksum };
        },
      };
    };

    const blitScale1 = buildBlitScene(11013, "s1");
    const blitScale2 = buildBlitScene(11013, "s2");
    expect(blitScale1.elements).toHaveLength(1_000);
    expect(blitScale2.elements).toHaveLength(1_000);

    const hostCanvas11c = document.createElement("canvas");
    hostCanvas11c.width = VIEWPORT_W;
    hostCanvas11c.height = VIEWPORT_H;
    const ownerDoc11c = hostCanvas11c.ownerDocument;
    const ownerWin11c = ownerDoc11c.defaultView!;
    const rc11c = rough.canvas(hostCanvas11c);
    const blitMock = createBlitMockContext();

    const makeRenderConfig11c = (scale: number): StaticCanvasRenderConfig => ({
      canvasBackgroundColor: "#ffffff",
      scale,
      renderEnvironment: {
        document: ownerDoc11c,
        createCanvas: () => ownerDoc11c.createElement("canvas"),
        createImage: () => new ownerWin11c.Image(),
      },
      imageCache: new Map(),
      renderGrid: false,
      isExporting: false,
      embedsValidationStatus: new Map(),
      elementsPendingErasure: new Set(),
      pendingFlowchartNodes: null,
      theme: THEME.LIGHT,
    });
    const renderConfigScale1 = makeRenderConfig11c(1);
    const renderConfigScale2 = makeRenderConfig11c(2);

    const blitStates11c: AppState[] = Array.from({ length: 30 }, (_, f) =>
      createFullAppState({
        width: VIEWPORT_W,
        height: VIEWPORT_H,
        scrollX: -12.5 + f * 3.25,
        scrollY: -8.25 + (f % 7) * 4.5,
        zoom: { value: 1 as NormalizedZoomValue },
        shouldCacheIgnoreZoom: false,
      }),
    );

    // Pre-warm elementWithCanvasCache for both scale=1 and scale=2 scenes ONCE outside timing
    blitMock.resetTransform(1);
    for (let i = 0; i < blitScale1.elements.length; i++) {
      renderElement(
        blitScale1.elements[i],
        blitScale1.elementsMap,
        blitScale1.allElementsMap,
        rc11c,
        blitMock.context,
        renderConfigScale1,
        blitStates11c[0],
      );
    }
    blitMock.resetTransform(2);
    for (let i = 0; i < blitScale2.elements.length; i++) {
      renderElement(
        blitScale2.elements[i],
        blitScale2.elementsMap,
        blitScale2.allElementsMap,
        rc11c,
        blitMock.context,
        renderConfigScale2,
        blitStates11c[15],
      );
    }

    let last11cDrawImages = 0;
    let last11cSetTransforms = 0;
    let last11cChecksum = 0;

    const bench11c = measureBenchmark(
      "11c. renderElement/drawElementFromCanvas Steady-State Blit (1k els x 30 frames, scale 1 & 2)",
      1,
      3,
      () => {
        blitMock.resetMetrics();

        // 15 frames at scale = 1
        for (let f = 0; f < 15; f++) {
          blitMock.resetTransform(1);
          const state = blitStates11c[f];
          const els = blitScale1.elements;
          for (let i = 0; i < els.length; i++) {
            renderElement(
              els[i],
              blitScale1.elementsMap,
              blitScale1.allElementsMap,
              rc11c,
              blitMock.context,
              renderConfigScale1,
              state,
            );
          }
        }

        // 15 frames at scale = 2
        for (let f = 15; f < 30; f++) {
          blitMock.resetTransform(2);
          const state = blitStates11c[f];
          const els = blitScale2.elements;
          for (let i = 0; i < els.length; i++) {
            renderElement(
              els[i],
              blitScale2.elementsMap,
              blitScale2.allElementsMap,
              rc11c,
              blitMock.context,
              renderConfigScale2,
              state,
            );
          }
        }

        const metrics = blitMock.getMetrics();
        last11cDrawImages = metrics.drawImageCount;
        last11cSetTransforms = metrics.setTransformCount;
        last11cChecksum = metrics.checksum;
      },
    );

    expect(bench11a.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench11b.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench11c.medianMs).toBeGreaterThanOrEqual(0);
    expect(last11aVisibleSum).toBeGreaterThan(0);
    expect(last11aFinalVisible).toBeGreaterThan(0);
    expect(Number.isFinite(last11aCoordChecksum)).toBe(true);
    expect(last11aCoordChecksum).not.toBe(0);
    expect(Number.isFinite(last11bChecksum)).toBe(true);
    expect(last11bChecksum).not.toBe(0);
    // 960 cached non-frame elements x 30 frames = 28,800 drawImage blits
    expect(last11cDrawImages).toBe(28_800);
    expect(last11cSetTransforms).toBeGreaterThan(0);
    expect(Number.isFinite(last11cChecksum)).toBe(true);
    expect(last11cChecksum).not.toBe(0);

    console.info(
      `[BENCH-DETAIL] Perf Shot #3 Baseline: 11a(visibleSum=${last11aVisibleSum}, finalVisible=${last11aFinalVisible}, coordChecksum=${last11aCoordChecksum.toFixed(
        2,
      )}), 11b(coordsChecksum=${last11bChecksum.toFixed(
        2,
      )}), 11c(drawImages=${last11cDrawImages}, setTransforms=${last11cSetTransforms}, blitChecksum=${last11cChecksum.toFixed(
        2,
      )})`,
    );
  }, 30_000);

  it("Bench #12: StaticScene Frame Clip Batching & Grid Stroke Batching (1,000 framed els + grid)", () => {
    const ownerDoc = document;
    const ownerWin = ownerDoc.defaultView ?? window;

    type ClipRect = {
      x: number;
      y: number;
      w: number;
      h: number;
      r: number;
    };

    type SavedCtxState = {
      a: number;
      b: number;
      c: number;
      d: number;
      e: number;
      f: number;
      clip: ClipRect | null;
      strokeStyle: string;
      fillStyle: string;
      lineWidth: number;
      lineDash: readonly number[];
      globalAlpha: number;
      globalCompositeOperation: GlobalCompositeOperation;
      imageSmoothingEnabled: boolean;
    };

    const createStaticSceneBenchCanvas = (
      pixelWidth: number,
      pixelHeight: number,
    ) => {
      const canvas = ownerDoc.createElement("canvas");
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;

      let a = 1;
      let b = 0;
      let c = 0;
      let d = 1;
      let e = 0;
      let f = 0;
      let activeClip: ClipRect | null = null;
      let pendingClip: ClipRect | null = null;
      let strokeStyle = "#000000";
      let fillStyle = "#000000";
      let lineWidth = 1;
      let lineDash: readonly number[] = [];
      let globalAlpha = 1;
      let globalCompositeOperation: GlobalCompositeOperation = "source-over";
      let imageSmoothingEnabled = true;
      let curX = 0;
      let curY = 0;
      // Flat quads [x1, y1, x2, y2, ...] for zero-object-allocation path tracking
      const pendingSegs: number[] = [];
      const stack: SavedCtxState[] = [];

      let saveCalls = 0;
      let restoreCalls = 0;
      let clipCalls = 0;
      let roundRectCalls = 0;
      let rectCalls = 0;
      let drawImageCalls = 0;
      let strokeCalls = 0;
      let beginPathCalls = 0;
      let moveToCalls = 0;
      let lineToCalls = 0;
      let segmentCount = 0;
      let clipDrawChecksum = 0;
      let gridLineChecksum = 0;

      const styleHash = (color: string): number => {
        let h = 0;
        for (let i = 0; i < color.length; i++) {
          h = (h * 31 + color.charCodeAt(i)) % 1009;
        }
        return h;
      };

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
          saveCalls++;
          stack.push({
            a,
            b,
            c,
            d,
            e,
            f,
            clip: activeClip,
            strokeStyle,
            fillStyle,
            lineWidth,
            lineDash,
            globalAlpha,
            globalCompositeOperation,
            imageSmoothingEnabled,
          });
        },
        restore() {
          restoreCalls++;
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
          beginPathCalls++;
          pendingSegs.length = 0;
          pendingClip = null;
        },
        closePath() {},
        moveTo(x: number, y: number) {
          moveToCalls++;
          curX = x;
          curY = y;
        },
        lineTo(x: number, y: number) {
          lineToCalls++;
          pendingSegs.push(curX, curY, x, y);
          curX = x;
          curY = y;
        },
        rect(x: number, y: number, w: number, h: number) {
          rectCalls++;
          pendingClip = {
            x: a * x + e,
            y: d * y + f,
            w: a * w,
            h: d * h,
            r: 0,
          };
        },
        roundRect(
          x: number,
          y: number,
          w: number,
          h: number,
          radii?: number | DOMPointInit | Iterable<number | DOMPointInit>,
        ) {
          roundRectCalls++;
          const r = typeof radii === "number" ? radii : 0;
          pendingClip = {
            x: a * x + e,
            y: d * y + f,
            w: a * w,
            h: d * h,
            r: a * r,
          };
        },
        clip() {
          clipCalls++;
          if (pendingClip) {
            activeClip = pendingClip;
          }
        },
        setLineDash(segments: number[]) {
          lineDash = segments.length > 0 ? segments.slice() : [];
        },
        getLineDash() {
          return lineDash.slice();
        },
        stroke() {
          strokeCalls++;
          const len = pendingSegs.length;
          if (len > 0) {
            const sCode = styleHash(strokeStyle);
            const dCode =
              lineDash.length > 0 ? lineDash[0] * 7 + lineDash[1] * 13 : 0;
            for (let i = 0; i < len; i += 4) {
              segmentCount++;
              const segHash =
                pendingSegs[i] * 1.13 +
                pendingSegs[i + 1] * 2.27 +
                pendingSegs[i + 2] * 3.41 +
                pendingSegs[i + 3] * 4.53 +
                lineWidth * 17.1 +
                sCode * 0.19 +
                dCode * 0.37;
              gridLineChecksum += Math.round(segHash * 1e3) / 1e3;
            }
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
          _image: CanvasImageSource,
          dx: number,
          dy: number,
          dw = 0,
          dh = 0,
        ) {
          drawImageCalls++;
          const wx = a * dx + e;
          const wy = d * dy + f;
          const clipVal = activeClip
            ? activeClip.x * 0.17 +
              activeClip.y * 0.23 +
              activeClip.w * 0.29 +
              activeClip.h * 0.31 +
              activeClip.r * 0.37
            : -1;
          const drawVal =
            wx * 0.11 + wy * 0.13 + dw * 0.07 + dh * 0.09 + clipVal;
          clipDrawChecksum += Math.round(drawVal * 1e3) / 1e3;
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
        resetMetrics() {
          saveCalls = 0;
          restoreCalls = 0;
          clipCalls = 0;
          roundRectCalls = 0;
          rectCalls = 0;
          drawImageCalls = 0;
          strokeCalls = 0;
          beginPathCalls = 0;
          moveToCalls = 0;
          lineToCalls = 0;
          segmentCount = 0;
          clipDrawChecksum = 0;
          gridLineChecksum = 0;
          stack.length = 0;
          activeClip = null;
          pendingClip = null;
          pendingSegs.length = 0;
        },
        getMetrics() {
          return {
            saveCalls,
            restoreCalls,
            clipCalls,
            roundRectCalls,
            rectCalls,
            drawImageCalls,
            strokeCalls,
            beginPathCalls,
            moveToCalls,
            lineToCalls,
            segmentCount,
            clipDrawChecksum,
            gridLineChecksum,
            stackDepth: stack.length,
          };
        },
      };
    };

    const createDecodedRenderEnv = (): RenderEnvironment => ({
      document: ownerDoc,
      createCanvas: () => ownerDoc.createElement("canvas"),
      createImage: () => {
        const img = new ownerWin.Image();
        Object.defineProperties(img, {
          complete: { value: true, configurable: true },
          naturalWidth: { value: 16, configurable: true },
        });
        return img;
      },
    });

    // -------------------------------------------------------------------------
    // 12a. Contiguous Frame Clip Rendering (10 frames x 80 children + 100 unframed, 20 frames)
    // -------------------------------------------------------------------------
    const rng12a = createMulberry32(12012);
    const elements12a: NonDeletedExcalidrawElement[] = [];
    let nonce12a = 120_000;

    const FRAME_COUNT = 10;
    const CHILDREN_PER_FRAME = 80;
    for (let fIdx = 0; fIdx < FRAME_COUNT; fIdx++) {
      const fx = (fIdx % 5) * 310 + 16;
      const fy = Math.floor(fIdx / 5) * 470 + 24;
      const frame = newFrameElement({
        x: fx,
        y: fy,
        width: 290,
        height: 440,
        name: `Frame ${fIdx}`,
        seed: 120_100 + fIdx,
        version: 1,
        versionNonce: ++nonce12a,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      frame.id = `b12-frame-${fIdx}`;

      // Children precede their frame in Excalidraw z-order
      for (let cIdx = 0; cIdx < CHILDREN_PER_FRAME; cIdx++) {
        const cx = fx + 12 + (cIdx % 8) * 32;
        const cy = fy + 16 + Math.floor(cIdx / 8) * 40;
        const isArrow = cIdx === 25 || cIdx === 55;
        const isLinked = cIdx === 40;
        if (isArrow) {
          const arr = newArrowElement({
            type: "arrow",
            x: cx,
            y: cy,
            width: 30,
            height: 16,
            points: [
              pointFrom<LocalPoint>(0, 0),
              pointFrom<LocalPoint>(30, 16),
            ],
            endArrowhead: "arrow",
            elbowed: false,
            frameId: frame.id,
            strokeColor: STROKE_COLORS[cIdx % STROKE_COLORS.length],
            seed: 121_000 + fIdx * 100 + cIdx,
            version: 1,
            versionNonce: ++nonce12a,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
          arr.id = `b12-f${fIdx}-arr-${cIdx}`;
          elements12a.push(arr);
        } else {
          const shapeType =
            cIdx % 3 === 0
              ? "rectangle"
              : cIdx % 3 === 1
              ? "diamond"
              : "ellipse";
          const child = newElement({
            type: shapeType,
            x: cx,
            y: cy,
            width: 24 + Math.floor(rng12a() * 10),
            height: 20 + Math.floor(rng12a() * 10),
            frameId: frame.id,
            link: isLinked ? "https://example.com/excalidraw" : null,
            strokeColor: STROKE_COLORS[cIdx % STROKE_COLORS.length],
            backgroundColor:
              BACKGROUND_COLORS[(fIdx + cIdx) % BACKGROUND_COLORS.length],
            fillStyle: "solid",
            roughness: 1,
            seed: 121_000 + fIdx * 100 + cIdx,
            version: 1,
            versionNonce: ++nonce12a,
            created: 1,
          }) as Mutable<NonDeletedExcalidrawElement>;
          child.id = `b12-f${fIdx}-el-${cIdx}`;
          elements12a.push(child);
        }
      }
      elements12a.push(frame);
    }

    // 100 unframed elements
    for (let u = 0; u < 100; u++) {
      const ux = (u % 20) * 76 + 10;
      const uy = Math.floor(u / 20) * 185 + 8;
      const el = newElement({
        type: u % 2 === 0 ? "rectangle" : "ellipse",
        x: ux,
        y: uy,
        width: 36,
        height: 24,
        strokeColor: STROKE_COLORS[u % STROKE_COLORS.length],
        backgroundColor: BACKGROUND_COLORS[u % BACKGROUND_COLORS.length],
        fillStyle: "solid",
        roughness: 1,
        seed: 129_000 + u,
        version: 1,
        versionNonce: ++nonce12a,
        created: 1,
      }) as Mutable<NonDeletedExcalidrawElement>;
      el.id = `b12-unframed-${u}`;
      elements12a.push(el);
    }

    const ordered12a = syncInvalidIndices(elements12a);
    const elementsMap12a = toBrandedType<RenderableElementsMap>(
      arrayToMap(ordered12a),
    );
    const allElementsMap12a = toBrandedType<NonDeletedSceneElementsMap>(
      arrayToMap(ordered12a),
    );

    const recorder12a = createStaticSceneBenchCanvas(1600, 1000);
    const rc12a = rough.canvas(recorder12a.canvas);
    const renderEnv12a = createDecodedRenderEnv();
    const renderConfig12a: StaticCanvasRenderConfig = {
      canvasBackgroundColor: "#ffffff",
      scale: 1,
      renderEnvironment: renderEnv12a,
      imageCache: new Map(),
      renderGrid: false,
      isExporting: false,
      embedsValidationStatus: new Map(),
      elementsPendingErasure: new Set(),
      pendingFlowchartNodes: null,
      theme: THEME.LIGHT,
    };
    const appState12a: AppState = {
      ...getDefaultAppState(),
      width: 1600,
      height: 1000,
      offsetLeft: 0,
      offsetTop: 0,
      scrollX: 0,
      scrollY: 0,
      zoom: { value: 1 as NormalizedZoomValue },
      frameRendering: {
        enabled: true,
        clip: true,
        outline: true,
        name: true,
      },
    };

    // Pre-warm elementWithCanvasCache once before timing
    renderStaticScene({
      canvas: recorder12a.canvas,
      rc: rc12a,
      elementsMap: elementsMap12a,
      allElementsMap: allElementsMap12a,
      visibleElements: ordered12a,
      scale: 1,
      appState: appState12a,
      renderConfig: renderConfig12a,
    });

    let last12aSaveCalls = 0;
    let last12aRestoreCalls = 0;
    let last12aClipCalls = 0;
    let last12aRoundRectCalls = 0;
    let last12aDrawImageCalls = 0;
    let last12aClipDrawChecksum = 0;

    const bench12a = measureBenchmark(
      "12a. StaticScene Contiguous Frame Clip Render (10 frames x 80 children + 100 unframed, 20 frames)",
      1,
      3,
      () => {
        recorder12a.resetMetrics();
        for (let frameIdx = 0; frameIdx < 20; frameIdx++) {
          renderStaticScene({
            canvas: recorder12a.canvas,
            rc: rc12a,
            elementsMap: elementsMap12a,
            allElementsMap: allElementsMap12a,
            visibleElements: ordered12a,
            scale: 1,
            appState: appState12a,
            renderConfig: renderConfig12a,
          });
        }
        const m = recorder12a.getMetrics();
        last12aSaveCalls = m.saveCalls;
        last12aRestoreCalls = m.restoreCalls;
        last12aClipCalls = m.clipCalls;
        last12aRoundRectCalls = m.roundRectCalls;
        last12aDrawImageCalls = m.drawImageCalls;
        last12aClipDrawChecksum = m.clipDrawChecksum;
      },
    );

    // -------------------------------------------------------------------------
    // 12b. Grid Rendering (60 frames: 30 @ zoom=1.0 + 30 @ zoom=0.4, scale=2)
    // -------------------------------------------------------------------------
    const recorder12b = createStaticSceneBenchCanvas(3200, 2000);
    const rc12b = rough.canvas(recorder12b.canvas);
    const renderEnv12b = createDecodedRenderEnv();
    const emptyMap12b = toBrandedType<RenderableElementsMap>(new Map());
    const emptyAllMap12b = toBrandedType<NonDeletedSceneElementsMap>(new Map());
    const renderConfig12b: StaticCanvasRenderConfig = {
      canvasBackgroundColor: "#ffffff",
      scale: 2,
      renderEnvironment: renderEnv12b,
      imageCache: new Map(),
      renderGrid: true,
      isExporting: false,
      embedsValidationStatus: new Map(),
      elementsPendingErasure: new Set(),
      pendingFlowchartNodes: null,
      theme: THEME.LIGHT,
    };

    const gridStates12b: AppState[] = [];
    for (let f = 0; f < 60; f++) {
      const zoomVal = (f < 30 ? 1.0 : 0.4) as NormalizedZoomValue;
      gridStates12b.push({
        ...getDefaultAppState(),
        width: 1600,
        height: 1000,
        offsetLeft: 0,
        offsetTop: 0,
        scrollX: ((f * 13) % 100) - 50,
        scrollY: ((f * 17) % 100) - 50,
        zoom: { value: zoomVal },
        gridSize: 20,
        gridStep: 5,
      });
    }

    let last12bStrokeCalls = 0;
    let last12bMoveToCalls = 0;
    let last12bLineToCalls = 0;
    let last12bSegmentCount = 0;
    let last12bGridChecksum = 0;

    const bench12b = measureBenchmark(
      "12b. StaticScene strokeGrid (60 frames: 30 @ zoom=1.0 + 30 @ zoom=0.4, 1600x1000, scale=2)",
      1,
      3,
      () => {
        recorder12b.resetMetrics();
        for (let f = 0; f < 60; f++) {
          renderStaticScene({
            canvas: recorder12b.canvas,
            rc: rc12b,
            elementsMap: emptyMap12b,
            allElementsMap: emptyAllMap12b,
            visibleElements: [],
            scale: 2,
            appState: gridStates12b[f],
            renderConfig: renderConfig12b,
          });
        }
        const m = recorder12b.getMetrics();
        last12bStrokeCalls = m.strokeCalls;
        last12bMoveToCalls = m.moveToCalls;
        last12bLineToCalls = m.lineToCalls;
        last12bSegmentCount = m.segmentCount;
        last12bGridChecksum = m.gridLineChecksum;
      },
    );

    expect(bench12a.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench12b.medianMs).toBeGreaterThanOrEqual(0);
    expect(last12aSaveCalls).toBe(last12aRestoreCalls);
    expect(recorder12a.getMetrics().stackDepth).toBe(0);
    // 900 non-frame elements (800 framed + 100 unframed) + 10 linked icons = 910 drawImages x 20 frames = 18,200
    expect(last12aDrawImageCalls).toBe(18_200);
    expect(last12aClipCalls).toBeGreaterThan(0);
    expect(Number.isFinite(last12aClipDrawChecksum)).toBe(true);
    expect(last12aClipDrawChecksum).not.toBe(0);

    expect(recorder12b.getMetrics().stackDepth).toBe(0);
    expect(last12bStrokeCalls).toBeGreaterThan(0);
    expect(last12bMoveToCalls).toBe(last12bLineToCalls);
    expect(last12bSegmentCount).toBe(last12bLineToCalls);
    expect(Number.isFinite(last12bGridChecksum)).toBe(true);
    expect(last12bGridChecksum).not.toBe(0);

    console.info(
      `[BENCH-DETAIL] Perf Shot #4 Baseline: 12a(saves=${last12aSaveCalls}, restores=${last12aRestoreCalls}, clips=${last12aClipCalls}, roundRects=${last12aRoundRectCalls}, drawImages=${last12aDrawImageCalls}, clipDrawChecksum=${last12aClipDrawChecksum.toFixed(
        2,
      )}), 12b(strokes=${last12bStrokeCalls}, moveTos=${last12bMoveToCalls}, lineTos=${last12bLineToCalls}, segments=${last12bSegmentCount}, gridLineChecksum=${last12bGridChecksum.toFixed(
        2,
      )})`,
    );
  });

  it("Bench #13: Element Canvas Cache Memory Footprint & Explicit Backing-Store Release (500 els x multi-zoom + mutations + crop)", () => {
    const ownerDoc = document;
    const ownerWin = ownerDoc.defaultView ?? window;

    // Fast lightweight no-op 2D context for offscreen element canvases so
    // canvas.width / canvas.height stay real DOM backing-store metrics without
    // jest-canvas-mock _events overhead.
    const attachLightweightNoopContext = (canvas: HTMLCanvasElement) => {
      let strokeStyle = "#000000";
      let fillStyle = "#000000";
      let lineWidth = 1;
      let globalAlpha = 1;
      let filter = "none";
      let imageSmoothingEnabled = true;
      const noopCtx = {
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
        get filter() {
          return filter;
        },
        set filter(v: string) {
          filter = v;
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
        globalCompositeOperation: "source-over" as GlobalCompositeOperation,
        save() {},
        restore() {},
        setTransform() {},
        resetTransform() {},
        getTransform() {
          return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 } as DOMMatrix;
        },
        translate() {},
        scale() {},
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
        drawImage() {},
      } as unknown as CanvasRenderingContext2D;

      Object.defineProperty(canvas, "getContext", {
        configurable: true,
        value: (type: string) => (type === "2d" ? noopCtx : null),
      });
    };

    const createBlitIntegrityCanvas = () => {
      const canvas = ownerDoc.createElement("canvas");
      canvas.width = 2400;
      canvas.height = 1600;
      let a = 1;
      let d = 1;
      let e = 0;
      let f = 0;
      const stack: Array<[number, number, number, number]> = [];
      let drawImageCalls = 0;
      let zeroSizedSourceBlits = 0;
      let checksum = 0;

      const ctxImpl = {
        canvas,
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
        drawImage(
          source: CanvasImageSource,
          dx: number,
          dy: number,
          dw = 0,
          dh = 0,
        ) {
          drawImageCalls++;
          const srcCanvas = source as HTMLCanvasElement;
          if (srcCanvas.width <= 0 || srcCanvas.height <= 0) {
            zeroSizedSourceBlits++;
          }
          const val =
            (a * dx + e) * 0.013 +
            (d * dy + f) * 0.017 +
            dw * 0.023 +
            dh * 0.029;
          checksum += Math.round(val * 1e2) / 1e2;
        },
      } as unknown as CanvasRenderingContext2D;

      Object.defineProperty(canvas, "getContext", {
        configurable: true,
        value: (type: string) => (type === "2d" ? ctxImpl : null),
      });

      return {
        canvas,
        context: ctxImpl,
        reset(scaleVal: number, zoomVal: number) {
          a = scaleVal * zoomVal;
          d = scaleVal * zoomVal;
          e = 0;
          f = 0;
          stack.length = 0;
        },
        getMetrics() {
          return { drawImageCalls, zeroSizedSourceBlits, checksum };
        },
      };
    };

    const buildFreshWorkloadScene = () => {
      const rng = createMulberry32(13013);
      const elements: NonDeletedExcalidrawElement[] = [];
      const croppedImages: Mutable<NonDeleted<ExcalidrawImageElement>>[] = [];
      const imageCache: StaticCanvasRenderConfig["imageCache"] = new Map();
      let nonce = 130_000;

      // 480 mixed shapes (rectangles, diamonds, ellipses, arrows, texts) ~220x160 scene units
      for (let i = 0; i < 480; i++) {
        const col = i % 24;
        const row = Math.floor(i / 24);
        const x = col * 260 + 20;
        const y = row * 200 + 20;
        const w = 210 + Math.floor(rng() * 30);
        const h = 150 + Math.floor(rng() * 24);
        const kind = i % 5;

        if (kind === 0 || kind === 1 || kind === 2) {
          const type =
            kind === 0 ? "rectangle" : kind === 1 ? "diamond" : "ellipse";
          const el = newElement({
            type,
            x,
            y,
            width: w,
            height: h,
            strokeColor: STROKE_COLORS[i % STROKE_COLORS.length],
            backgroundColor: BACKGROUND_COLORS[i % BACKGROUND_COLORS.length],
            fillStyle: "solid",
            roughness: 1,
            seed: 131_000 + i,
            version: 1,
            versionNonce: ++nonce,
            created: 1,
          }) as Mutable<NonDeletedExcalidrawElement>;
          el.id = `b13-shape-${i}`;
          elements.push(el);
        } else if (kind === 3) {
          const arr = newArrowElement({
            type: "arrow",
            x,
            y,
            width: w,
            height: h,
            points: [
              pointFrom<LocalPoint>(0, 0),
              pointFrom<LocalPoint>(w * 0.5, h * 0.25),
              pointFrom<LocalPoint>(w, h),
            ],
            roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
            endArrowhead: "arrow",
            elbowed: false,
            strokeColor: STROKE_COLORS[i % STROKE_COLORS.length],
            seed: 131_000 + i,
            version: 1,
            versionNonce: ++nonce,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
          arr.id = `b13-arrow-${i}`;
          elements.push(arr);
        } else {
          const txt = newTextElement({
            x,
            y,
            text: `Label ${i}\nMulti-line text block`,
            originalText: `Label ${i}\nMulti-line text block`,
            fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
            fontSize: 28,
            strokeColor: STROKE_COLORS[i % STROKE_COLORS.length],
            seed: 131_000 + i,
            version: 1,
            versionNonce: ++nonce,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
          txt.id = `b13-text-${i}`;
          txt.width = w;
          txt.height = h;
          elements.push(txt);
        }
      }

      // 20 saved cropped images (total = 500 elements) for uncroppedElementCanvas measurement
      for (let imgIdx = 0; imgIdx < 20; imgIdx++) {
        const fileId = `b13-file-${imgIdx}` as FileId;
        const mockImg = new ownerWin.Image();
        Object.defineProperties(mockImg, {
          complete: { value: true, configurable: true },
          naturalWidth: { value: 420, configurable: true },
          naturalHeight: { value: 300, configurable: true },
        });
        imageCache.set(fileId, {
          image: mockImg,
          mimeType: IMAGE_MIME_TYPES.png,
        });

        const imgEl = newImageElement({
          type: "image",
          x: (imgIdx % 10) * 260 + 20,
          y: 4100 + Math.floor(imgIdx / 10) * 200,
          width: 220,
          height: 160,
          fileId,
          status: "saved",
          scale: [1, 1],
          crop: {
            x: 60,
            y: 40,
            width: 220,
            height: 160,
            naturalWidth: 420,
            naturalHeight: 300,
          },
          seed: 132_000 + imgIdx,
          version: 1,
          versionNonce: ++nonce,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawImageElement>>;
        imgEl.id = `b13-img-${imgIdx}`;
        elements.push(imgEl);
        croppedImages.push(imgEl);
      }

      const ordered = syncInvalidIndices(elements);
      const elementsMap = toBrandedType<RenderableElementsMap>(
        arrayToMap(ordered),
      );
      const allElementsMap = toBrandedType<NonDeletedSceneElementsMap>(
        arrayToMap(ordered),
      );
      return {
        ordered,
        croppedImages,
        elementsMap,
        allElementsMap,
        imageCache,
      };
    };

    let totalCreatedCanvases = 0;
    let liveNonZeroCanvases = 0;
    let retainedCanvasPixels = 0;
    let retainedCanvasMB = 0;
    let cachedEntriesStillAlive = 0;
    let totalDrawImageCalls = 0;
    let zeroSizedSourceBlits = 0;
    let renderIntegrityChecksum = 0;

    const bench13 = measureBenchmark(
      "13. Element Canvas Cache Memory Footprint (500 els x zoom 1/2/3 + 100 mutations + 20 crop renders)",
      0,
      1,
      () => {
        try {
          const {
            ordered,
            croppedImages,
            elementsMap,
            allElementsMap,
            imageCache,
          } = buildFreshWorkloadScene();

          const createdCanvases: HTMLCanvasElement[] = [];
          const trackedEnv: RenderEnvironment = {
            document: ownerDoc,
            createCanvas: () => {
              const c = ownerDoc.createElement("canvas");
              attachLightweightNoopContext(c);
              createdCanvases.push(c);
              return c;
            },
            createImage: () => new ownerWin.Image(),
          };

          const dest = createBlitIntegrityCanvas();
          const rc = rough.canvas(dest.canvas);
          const renderConfig: StaticCanvasRenderConfig = {
            canvasBackgroundColor: "#ffffff",
            scale: 2,
            renderEnvironment: trackedEnv,
            imageCache,
            renderGrid: false,
            isExporting: false,
            embedsValidationStatus: new Map(),
            elementsPendingErasure: new Set(),
            pendingFlowchartNodes: null,
            theme: THEME.LIGHT,
          };

          const baseState = {
            ...getDefaultAppState(),
            offsetLeft: 0,
            offsetTop: 0,
            width: 1200,
            height: 800,
            scrollX: 0,
            scrollY: 0,
            shouldCacheIgnoreZoom: false,
            croppingElementId: null,
          };

          // 1. Multi-zoom sweep: zoom = 1.0, 2.0, 3.0 at scale = 2 (500 elements each)
          for (const zoomValue of [1, 2, 3] as NormalizedZoomValue[]) {
            const state: AppState = {
              ...baseState,
              zoom: { value: zoomValue },
            };
            dest.reset(2, zoomValue);
            for (let i = 0; i < ordered.length; i++) {
              renderElement(
                ordered[i],
                elementsMap,
                allElementsMap,
                rc,
                dest.context,
                renderConfig,
                state,
              );
            }
          }

          // 2. 100 element mutations: ShapeCache.delete(el) + re-render at zoom = 2.0
          const zoom2State: AppState = {
            ...baseState,
            zoom: { value: 2 as NormalizedZoomValue },
          };
          dest.reset(2, 2);
          for (let i = 0; i < 100; i++) {
            const el = ordered[i];
            ShapeCache.delete(el);
            renderElement(
              el,
              elementsMap,
              allElementsMap,
              rc,
              dest.context,
              renderConfig,
              zoom2State,
            );
          }

          // 3. 20 crop-editor renders generating temporary uncroppedElementCanvas
          for (let i = 0; i < croppedImages.length; i++) {
            const imgEl = croppedImages[i];
            const cropState: AppState = {
              ...zoom2State,
              croppingElementId: imgEl.id,
            };
            dest.reset(2, 2);
            renderElement(
              imgEl,
              elementsMap,
              allElementsMap,
              rc,
              dest.context,
              renderConfig,
              cropState,
            );
          }

          // Measure backing-store footprint across ALL created canvases
          let nonZeroCount = 0;
          let pixelSum = 0;
          for (let i = 0; i < createdCanvases.length; i++) {
            const c = createdCanvases[i];
            if (c.width > 0 && c.height > 0) {
              nonZeroCount++;
              pixelSum += c.width * c.height;
            }
          }

          let aliveEntries = 0;
          for (let i = 0; i < ordered.length; i++) {
            if (elementWithCanvasCache.get(ordered[i]) !== undefined) {
              aliveEntries++;
            }
          }

          const blitMetrics = dest.getMetrics();
          totalCreatedCanvases = createdCanvases.length;
          liveNonZeroCanvases = nonZeroCount;
          retainedCanvasPixels = pixelSum;
          retainedCanvasMB = (pixelSum * 4) / (1024 * 1024);
          cachedEntriesStillAlive = aliveEntries;
          totalDrawImageCalls = blitMetrics.drawImageCalls;
          zeroSizedSourceBlits = blitMetrics.zeroSizedSourceBlits;
          renderIntegrityChecksum = blitMetrics.checksum;
        } finally {
          clearElementCanvasCache();
        }
      },
    );

    expect(bench13.medianMs).toBeGreaterThanOrEqual(0);
    // 500x3 zoom sweeps + 100 mutations + 20x2 crop blits (faded uncropped + clipped uncropped) = 1,640 drawImages
    expect(totalDrawImageCalls).toBe(1_640);
    expect(zeroSizedSourceBlits).toBe(0);
    expect(totalCreatedCanvases).toBeGreaterThanOrEqual(1_620);
    expect(liveNonZeroCanvases).toBeGreaterThan(0);
    expect(retainedCanvasPixels).toBeGreaterThan(0);
    expect(cachedEntriesStillAlive).toBeGreaterThan(0);
    expect(Number.isFinite(renderIntegrityChecksum)).toBe(true);
    expect(renderIntegrityChecksum).not.toBe(0);

    console.info(
      `[BENCH-DETAIL] Perf Shot #5 Baseline: totalCreatedCanvases=${totalCreatedCanvases}, liveNonZeroCanvases=${liveNonZeroCanvases}, retainedCanvasPixels=${retainedCanvasPixels}, retainedCanvasMB=${retainedCanvasMB.toFixed(
        2,
      )} MB, cachedEntriesStillAlive=${cachedEntriesStillAlive}, drawImages=${totalDrawImageCalls}, zeroSizedSourceBlits=${zeroSizedSourceBlits}, renderIntegrityChecksum=${renderIntegrityChecksum.toFixed(
        2,
      )}`,
    );
  });

  it("Bench #14: StaticScene Batched Canvas2D State Hoisting & Steady-State Drag Backdrop (1,500 visible els)", () => {
    const ownerDoc = document;
    const ownerWin = ownerDoc.defaultView ?? window;

    const attachFastNoopContext = (canvas: HTMLCanvasElement) => {
      let strokeStyle = "#000000";
      let fillStyle = "#000000";
      let lineWidth = 1;
      let globalAlpha = 1;
      let filter = "none";
      let imageSmoothingEnabled = true;
      const noopCtx = {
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
        get filter() {
          return filter;
        },
        set filter(v: string) {
          filter = v;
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
        globalCompositeOperation: "source-over" as GlobalCompositeOperation,
        save() {},
        restore() {},
        setTransform() {},
        resetTransform() {},
        getTransform() {
          return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 } as DOMMatrix;
        },
        translate() {},
        scale() {},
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
        drawImage() {},
      } as unknown as CanvasRenderingContext2D;

      Object.defineProperty(canvas, "getContext", {
        configurable: true,
        value: (type: string) => (type === "2d" ? noopCtx : null),
      });
    };

    type SavedHoistState = {
      a: number;
      b: number;
      c: number;
      d: number;
      e: number;
      f: number;
      clipId: number;
      imageSmoothingEnabled: boolean;
      globalAlpha: number;
      strokeStyle: string;
      fillStyle: string;
      lineWidth: number;
      globalCompositeOperation: GlobalCompositeOperation;
    };

    const createStateHoistBenchCanvas = (
      pixelWidth: number,
      pixelHeight: number,
    ) => {
      const canvas = ownerDoc.createElement("canvas");
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;

      let a = 1;
      let b = 0;
      let c = 0;
      let d = 1;
      let e = 0;
      let f = 0;
      let activeClipId = 0;
      let pendingClipId = 0;
      let imageSmoothingEnabled = true;
      let globalAlpha = 1;
      let strokeStyle = "#000000";
      let fillStyle = "#000000";
      let lineWidth = 1;
      let globalCompositeOperation: GlobalCompositeOperation = "source-over";
      const stack: SavedHoistState[] = [];

      let getTransformCalls = 0;
      let setTransformCalls = 0;
      let imageSmoothingGets = 0;
      let imageSmoothingSets = 0;
      let globalAlphaGets = 0;
      let globalAlphaSets = 0;
      let drawImageCalls = 0;
      let renderStateChecksum = 0;

      const computeClipHash = (x: number, y: number, w: number, h: number) =>
        Math.round(
          (a * x + e) * 1.13 + (d * y + f) * 2.17 + a * w * 3.19 + d * h * 4.23,
        );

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
          globalAlphaGets++;
          return globalAlpha;
        },
        set globalAlpha(v: number) {
          globalAlphaSets++;
          globalAlpha = v;
        },
        get imageSmoothingEnabled() {
          imageSmoothingGets++;
          return imageSmoothingEnabled;
        },
        set imageSmoothingEnabled(v: boolean) {
          imageSmoothingSets++;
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
          stack.push({
            a,
            b,
            c,
            d,
            e,
            f,
            clipId: activeClipId,
            imageSmoothingEnabled,
            globalAlpha,
            strokeStyle,
            fillStyle,
            lineWidth,
            globalCompositeOperation,
          });
        },
        restore() {
          const prev = stack.pop();
          if (prev) {
            a = prev.a;
            b = prev.b;
            c = prev.c;
            d = prev.d;
            e = prev.e;
            f = prev.f;
            activeClipId = prev.clipId;
            imageSmoothingEnabled = prev.imageSmoothingEnabled;
            globalAlpha = prev.globalAlpha;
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
          setTransformCalls++;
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
          getTransformCalls++;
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
          pendingClipId = 0;
        },
        closePath() {},
        moveTo() {},
        lineTo() {},
        rect(x: number, y: number, w: number, h: number) {
          pendingClipId = computeClipHash(x, y, w, h);
        },
        roundRect(x: number, y: number, w: number, h: number) {
          pendingClipId = computeClipHash(x, y, w, h);
        },
        clip() {
          if (pendingClipId !== 0) {
            activeClipId = pendingClipId;
          }
        },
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
        drawImage(
          _source: CanvasImageSource,
          dx: number,
          dy: number,
          dw = 0,
          dh = 0,
        ) {
          drawImageCalls++;
          // Read backing fields directly (never inflate getter counters)
          const smoothBit = imageSmoothingEnabled ? 1 : 0;
          const stateVal =
            dx * 0.011 +
            dy * 0.013 +
            dw * 0.017 +
            dh * 0.019 +
            a * 0.23 +
            b * 0.29 +
            c * 0.31 +
            d * 0.37 +
            e * 0.007 +
            f * 0.009 +
            smoothBit * 17.3 +
            globalAlpha * 41.7 +
            activeClipId * 0.0013;
          renderStateChecksum += Math.round(stateVal * 1e3) / 1e3;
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
        resetMetrics() {
          getTransformCalls = 0;
          setTransformCalls = 0;
          imageSmoothingGets = 0;
          imageSmoothingSets = 0;
          globalAlphaGets = 0;
          globalAlphaSets = 0;
          drawImageCalls = 0;
          renderStateChecksum = 0;
          stack.length = 0;
          activeClipId = 0;
          pendingClipId = 0;
        },
        getMetrics() {
          return {
            getTransformCalls,
            setTransformCalls,
            imageSmoothingGets,
            imageSmoothingSets,
            globalAlphaGets,
            globalAlphaSets,
            drawImageCalls,
            renderStateChecksum,
            stackDepth: stack.length,
          };
        },
      };
    };

    const fastEnv14: RenderEnvironment = {
      document: ownerDoc,
      createCanvas: () => {
        const c = ownerDoc.createElement("canvas");
        attachFastNoopContext(c);
        return c;
      },
      createImage: () => new ownerWin.Image(),
    };

    try {
      clearElementCanvasCache();

      // -----------------------------------------------------------------------
      // 14a. 1,500 visible cached mixed elements x 20 frames (scale=2, zoom=1)
      // -----------------------------------------------------------------------
      const rng14a = createMulberry32(14014);
      const elements14a: NonDeletedExcalidrawElement[] = [];
      let nonce14a = 140_000;

      // 5 frames x 15 children = 80 elements (frames placed right after children)
      for (let fIdx = 0; fIdx < 5; fIdx++) {
        const fx = fIdx * 280 + 20;
        const fy = 20;
        const frame = newFrameElement({
          x: fx,
          y: fy,
          width: 250,
          height: 180,
          name: `F${fIdx}`,
          seed: 140_100 + fIdx,
          version: 1,
          versionNonce: ++nonce14a,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
        frame.id = `b14a-frame-${fIdx}`;

        for (let cIdx = 0; cIdx < 15; cIdx++) {
          const child = newElement({
            type: cIdx % 2 === 0 ? "rectangle" : "ellipse",
            x: fx + 10 + (cIdx % 5) * 44,
            y: fy + 16 + Math.floor(cIdx / 5) * 48,
            width: 34,
            height: 26,
            frameId: frame.id,
            strokeColor: STROKE_COLORS[cIdx % STROKE_COLORS.length],
            backgroundColor: BACKGROUND_COLORS[cIdx % BACKGROUND_COLORS.length],
            fillStyle: "solid",
            roughness: 1,
            seed: 141_000 + fIdx * 30 + cIdx,
            version: 1,
            versionNonce: ++nonce14a,
            created: 1,
          }) as Mutable<NonDeletedExcalidrawElement>;
          child.id = `b14a-fc-${fIdx}-${cIdx}`;
          elements14a.push(child);
        }
        elements14a.push(frame);
      }

      // 150 containers + 150 bound texts = 300 elements
      for (let i = 0; i < 150; i++) {
        const bx = (i % 25) * 58 + 20;
        const by = 220 + Math.floor(i / 25) * 44;
        const boxId = `b14a-box-${i}`;
        const txtId = `b14a-btxt-${i}`;
        const box = newElement({
          type: "rectangle",
          x: bx,
          y: by,
          width: 48,
          height: 30,
          opacity: i % 5 === 0 ? 50 : 100,
          boundElements: [{ id: txtId, type: "text" }],
          strokeColor: STROKE_COLORS[i % STROKE_COLORS.length],
          backgroundColor: BACKGROUND_COLORS[i % BACKGROUND_COLORS.length],
          fillStyle: "solid",
          roughness: 1,
          seed: 142_000 + i,
          version: 1,
          versionNonce: ++nonce14a,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        box.id = boxId;

        const txt = newTextElement({
          x: bx + 6,
          y: by + 6,
          text: `B${i}`,
          originalText: `B${i}`,
          containerId: boxId,
          fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
          fontSize: 14,
          opacity: box.opacity,
          seed: 143_000 + i,
          version: 1,
          versionNonce: ++nonce14a,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
        txt.id = txtId;
        txt.width = 34;
        txt.height = 18;
        elements14a.push(box, txt);
      }

      // 100 rotated shapes
      for (let i = 0; i < 100; i++) {
        const rx = (i % 25) * 58 + 20;
        const ry = 500 + Math.floor(i / 25) * 42;
        const el = newElement({
          type: i % 3 === 0 ? "rectangle" : i % 3 === 1 ? "diamond" : "ellipse",
          x: rx,
          y: ry,
          width: 40,
          height: 28,
          angle: (0.25 + (i % 5) * 0.15) as Radians,
          strokeColor: STROKE_COLORS[i % STROKE_COLORS.length],
          backgroundColor: BACKGROUND_COLORS[i % BACKGROUND_COLORS.length],
          fillStyle: "solid",
          roughness: 1,
          seed: 144_000 + i,
          version: 1,
          versionNonce: ++nonce14a,
          created: 1,
        }) as Mutable<NonDeletedExcalidrawElement>;
        el.id = `b14a-rot-${i}`;
        elements14a.push(el);
      }

      // 75 freedraw strokes (imageSmoothingEnabled === true)
      for (let i = 0; i < 75; i++) {
        const fx = (i % 25) * 58 + 20;
        const fy = 680 + Math.floor(i / 25) * 38;
        const pts: LocalPoint[] = [];
        for (let p = 0; p < 12; p++) {
          pts.push(pointFrom<LocalPoint>(p * 3, Math.sin(p * 0.7 + i) * 10));
        }
        const fd = newFreeDrawElement({
          type: "freedraw",
          x: fx,
          y: fy,
          width: 34,
          height: 20,
          points: pts,
          pressures: [],
          simulatePressure: true,
          strokeColor: STROKE_COLORS[i % STROKE_COLORS.length],
          seed: 145_000 + i,
          version: 1,
          versionNonce: ++nonce14a,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawFreeDrawElement>>;
        fd.id = `b14a-fd-${i}`;
        elements14a.push(fd);
      }

      // 945 axis-aligned snapped shapes (1,500 total visible elements)
      for (let i = 0; i < 945; i++) {
        const sx = (i % 45) * 34 + 16;
        const sy = 800 + Math.floor(i / 45) * 32;
        const el = newElement({
          type: i % 3 === 0 ? "rectangle" : i % 3 === 1 ? "diamond" : "ellipse",
          x: sx,
          y: sy,
          width: 26 + Math.floor(rng14a() * 8),
          height: 20 + Math.floor(rng14a() * 6),
          opacity: i % 10 === 0 ? 60 : 100,
          strokeColor: STROKE_COLORS[i % STROKE_COLORS.length],
          backgroundColor: BACKGROUND_COLORS[i % BACKGROUND_COLORS.length],
          fillStyle: "solid",
          roughness: 1,
          seed: 146_000 + i,
          version: 1,
          versionNonce: ++nonce14a,
          created: 1,
        }) as Mutable<NonDeletedExcalidrawElement>;
        el.id = `b14a-snap-${i}`;
        elements14a.push(el);
      }

      expect(elements14a.length).toBe(1_500);
      const ordered14a = syncInvalidIndices(elements14a);
      const elementsMap14a = toBrandedType<RenderableElementsMap>(
        arrayToMap(ordered14a),
      );
      const allElementsMap14a = toBrandedType<NonDeletedSceneElementsMap>(
        arrayToMap(ordered14a),
      );

      const rec14a = createStateHoistBenchCanvas(3200, 3200);
      const rc14a = rough.canvas(rec14a.canvas);
      const renderConfig14a: StaticCanvasRenderConfig = {
        canvasBackgroundColor: "#ffffff",
        scale: 2,
        renderEnvironment: fastEnv14,
        imageCache: new Map(),
        renderGrid: false,
        isExporting: false,
        embedsValidationStatus: new Map(),
        elementsPendingErasure: new Set(),
        pendingFlowchartNodes: null,
        theme: THEME.LIGHT,
      };
      const appState14a: AppState = {
        ...getDefaultAppState(),
        offsetLeft: 0,
        offsetTop: 0,
        width: 1600,
        height: 1600,
        scrollX: 0,
        scrollY: 0,
        zoom: { value: 1 as NormalizedZoomValue },
        shouldCacheIgnoreZoom: false,
        frameRendering: {
          enabled: true,
          clip: true,
          outline: true,
          name: true,
        },
      };

      // Pre-warm elementWithCanvasCache once before timing
      renderStaticScene({
        canvas: rec14a.canvas,
        rc: rc14a,
        elementsMap: elementsMap14a,
        allElementsMap: allElementsMap14a,
        visibleElements: ordered14a,
        scale: 2,
        appState: appState14a,
        renderConfig: renderConfig14a,
      });

      let m14aGetTransform = 0;
      let m14aSetTransform = 0;
      let m14aSmoothGets = 0;
      let m14aSmoothSets = 0;
      let m14aAlphaGets = 0;
      let m14aAlphaSets = 0;
      let m14aDrawImages = 0;
      let m14aChecksum = 0;

      const bench14a = measureBenchmark(
        "14a. StaticScene Batched Canvas2D State Hoisting (1,500 visible mixed els x 20 frames, scale=2)",
        1,
        3,
        () => {
          rec14a.resetMetrics();
          for (let f = 0; f < 20; f++) {
            renderStaticScene({
              canvas: rec14a.canvas,
              rc: rc14a,
              elementsMap: elementsMap14a,
              allElementsMap: allElementsMap14a,
              visibleElements: ordered14a,
              scale: 2,
              appState: appState14a,
              renderConfig: renderConfig14a,
            });
          }
          const m = rec14a.getMetrics();
          m14aGetTransform = m.getTransformCalls;
          m14aSetTransform = m.setTransformCalls;
          m14aSmoothGets = m.imageSmoothingGets;
          m14aSmoothSets = m.imageSmoothingSets;
          m14aAlphaGets = m.globalAlphaGets;
          m14aAlphaSets = m.globalAlphaSets;
          m14aDrawImages = m.drawImageCalls;
          m14aChecksum = m.renderStateChecksum;
        },
      );

      // -----------------------------------------------------------------------
      // 14b. Steady-state Drag Backdrop Cache Hit (1,500 visible els across 10 unlocked frames, 60 drag frames)
      // -----------------------------------------------------------------------
      clearElementCanvasCache();

      const elements14b: NonDeletedExcalidrawElement[] = [];
      let nonce14b = 148_000;
      const dragMidEl = newElement({
        type: "rectangle",
        x: 680,
        y: 440,
        width: 44,
        height: 32,
        strokeColor: STROKE_COLORS[1],
        backgroundColor: BACKGROUND_COLORS[1],
        fillStyle: "solid",
        roughness: 1,
        seed: 148_001,
        version: 1,
        versionNonce: ++nonce14b,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      dragMidEl.id = "b14b-drag-mid";

      // 10 unlocked frames x 140 small children + 10 frames + 89 unframed + 1 dragged middle rect = 1,500 visible els
      for (let fIdx = 0; fIdx < 10; fIdx++) {
        if (fIdx === 5) {
          elements14b.push(dragMidEl);
        }
        const fx = (fIdx % 5) * 310 + 16;
        const fy = Math.floor(fIdx / 5) * 470 + 16;
        const frame = newFrameElement({
          x: fx,
          y: fy,
          width: 290,
          height: 440,
          name: `DF${fIdx}`,
          seed: 148_100 + fIdx,
          version: 1,
          versionNonce: ++nonce14b,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
        frame.id = `b14b-frame-${fIdx}`;

        for (let cIdx = 0; cIdx < 140; cIdx++) {
          const child = newElement({
            type: cIdx % 2 === 0 ? "rectangle" : "ellipse",
            x: fx + 6 + (cIdx % 10) * 27,
            y: fy + 8 + Math.floor(cIdx / 10) * 30,
            width: 22,
            height: 20,
            frameId: frame.id,
            strokeColor: STROKE_COLORS[cIdx % STROKE_COLORS.length],
            backgroundColor: BACKGROUND_COLORS[cIdx % BACKGROUND_COLORS.length],
            fillStyle: "solid",
            roughness: 1,
            seed: 149_000 + fIdx * 200 + cIdx,
            version: 1,
            versionNonce: ++nonce14b,
            created: 1,
          }) as Mutable<NonDeletedExcalidrawElement>;
          child.id = `b14b-f${fIdx}-c${cIdx}`;
          elements14b.push(child);
        }
        elements14b.push(frame);
      }

      for (let u = 0; u < 89; u++) {
        const el = newElement({
          type: "rectangle",
          x: (u % 30) * 50 + 10,
          y: 940 + Math.floor(u / 30) * 18,
          width: 24,
          height: 14,
          strokeColor: STROKE_COLORS[u % STROKE_COLORS.length],
          backgroundColor: BACKGROUND_COLORS[u % BACKGROUND_COLORS.length],
          fillStyle: "solid",
          roughness: 1,
          seed: 155_000 + u,
          version: 1,
          versionNonce: ++nonce14b,
          created: 1,
        }) as Mutable<NonDeletedExcalidrawElement>;
        el.id = `b14b-un-${u}`;
        elements14b.push(el);
      }

      expect(elements14b.length).toBe(1_500);
      const ordered14b = syncInvalidIndices(elements14b);
      const elementsMap14b = toBrandedType<RenderableElementsMap>(
        arrayToMap(ordered14b),
      );
      const allElementsMap14b = toBrandedType<NonDeletedSceneElementsMap>(
        arrayToMap(ordered14b),
      );

      const rec14b = createStateHoistBenchCanvas(1600, 1000);
      const rc14b = rough.canvas(rec14b.canvas);
      const renderConfig14b: StaticCanvasRenderConfig = {
        canvasBackgroundColor: "#ffffff",
        scale: 1,
        renderEnvironment: fastEnv14,
        imageCache: new Map(),
        renderGrid: false,
        isExporting: false,
        embedsValidationStatus: new Map(),
        elementsPendingErasure: new Set(),
        pendingFlowchartNodes: null,
        theme: THEME.LIGHT,
      };
      const dragState14b: AppState = {
        ...getDefaultAppState(),
        offsetLeft: 0,
        offsetTop: 0,
        width: 1600,
        height: 1000,
        scrollX: 0,
        scrollY: 0,
        zoom: { value: 1 as NormalizedZoomValue },
        selectedElementIds: { [dragMidEl.id]: true },
        selectedElementsAreBeingDragged: true,
        frameRendering: {
          enabled: true,
          clip: true,
          outline: true,
          name: true,
        },
      };

      let m14bDrawImages = 0;
      let m14bChecksum = 0;
      let bench14b: ReturnType<typeof measureBenchmark>;

      try {
        // Warm Frame 1: bakes offscreen drag slabs + populates elementWithCanvasCache
        renderStaticScene({
          canvas: rec14b.canvas,
          rc: rc14b,
          elementsMap: elementsMap14b,
          allElementsMap: allElementsMap14b,
          visibleElements: ordered14b,
          scale: 1,
          appState: dragState14b,
          renderConfig: renderConfig14b,
        });

        const baseDragX = dragMidEl.x;
        bench14b = measureBenchmark(
          "14b. StaticScene Steady-State Drag Backdrop Hit (1,500 els across 10 unlocked frames, 60 drag frames)",
          1,
          3,
          () => {
            rec14b.resetMetrics();
            dragMidEl.x = baseDragX;
            for (let f = 0; f < 60; f++) {
              dragMidEl.x = baseDragX + (f + 1) * 2;
              dragMidEl.version += 1;
              dragMidEl.versionNonce = ++nonce14b;
              renderStaticScene({
                canvas: rec14b.canvas,
                rc: rc14b,
                elementsMap: elementsMap14b,
                allElementsMap: allElementsMap14b,
                visibleElements: ordered14b,
                scale: 1,
                appState: dragState14b,
                renderConfig: renderConfig14b,
              });
            }
            const m = rec14b.getMetrics();
            m14bDrawImages = m.drawImageCalls;
            m14bChecksum = m.renderStateChecksum;
          },
        );
      } finally {
        cancelStaticSceneThrottle(rec14b.canvas);
      }

      expect(bench14a.medianMs).toBeGreaterThanOrEqual(0);
      expect(bench14b.medianMs).toBeGreaterThanOrEqual(0);
      // 1,495 non-frame elements (incl. 150 bound texts) x 20 frames = 29,900 drawImages
      expect(m14aDrawImages).toBe(29_900);
      expect(rec14a.getMetrics().stackDepth).toBe(0);
      expect(Number.isFinite(m14aChecksum)).toBe(true);
      expect(m14aChecksum).not.toBe(0);

      // 60 frames x (2+ cached slabs + 1 live dragged rect)
      expect(m14bDrawImages).toBeGreaterThanOrEqual(180);
      expect(rec14b.getMetrics().stackDepth).toBe(0);
      expect(Number.isFinite(m14bChecksum)).toBe(true);
      expect(m14bChecksum).not.toBe(0);

      console.info(
        `[BENCH-DETAIL] Perf Shot #6 Baseline: 14a(getTransform=${m14aGetTransform}, setTransform=${m14aSetTransform}, smoothGets=${m14aSmoothGets}, smoothSets=${m14aSmoothSets}, alphaGets=${m14aAlphaGets}, alphaSets=${m14aAlphaSets}, drawImages=${m14aDrawImages}, renderStateChecksum=${m14aChecksum.toFixed(
          2,
        )}), 14b(drawImages=${m14bDrawImages}, dragChecksum=${m14bChecksum.toFixed(
          2,
        )})`,
      );
    } finally {
      clearElementCanvasCache();
    }
  });

  it("Bench #15: duplicateElements, zindex & groups/selection/frame Linear Scaling (5,000 els)", () => {
    const hashStrStep = (h: number, s: string): number => {
      let out = h;
      for (let i = 0; i < s.length; i++) {
        out = ((out << 5) - out + s.charCodeAt(i)) | 0;
      }
      return out >>> 0;
    };

    // -------------------------------------------------------------------------
    // 15a. duplicateElements (5,000 els, ~1,300 selected across groups + frames + bound texts + framed arrows)
    // -------------------------------------------------------------------------
    const rng15a = createMulberry32(15015);
    const elements15a: ExcalidrawElement[] = [];
    let nonce15a = 150_000;

    const selectedIds15a = new Map<
      ExcalidrawElement["id"],
      ExcalidrawElement
    >();
    const selectedGroupIds15a: Record<string, boolean> = {};

    // 40 frames x (14 shapes + 2 bound-text pairs + 1 framed arrow w/ frameId:null label + 1 frame) = 840 els
    for (let fIdx = 0; fIdx < 40; fIdx++) {
      const fx = (fIdx % 8) * 320 + 20;
      const fy = Math.floor(fIdx / 8) * 280 + 20;
      const frame = newFrameElement({
        x: fx,
        y: fy,
        width: 280,
        height: 240,
        name: `DupFrame ${fIdx}`,
        seed: 150_100 + fIdx,
        version: 1,
        versionNonce: ++nonce15a,
        created: 1,
      }) as Mutable<ExcalidrawFrameElement>;
      frame.id = `b15a-f-${fIdx}`;

      for (let c = 0; c < 14; c++) {
        const child = newElement({
          type: c % 3 === 0 ? "rectangle" : c % 3 === 1 ? "diamond" : "ellipse",
          x: fx + 10 + (c % 5) * 50,
          y: fy + 14 + Math.floor(c / 5) * 50,
          width: 38,
          height: 28,
          frameId: frame.id,
          seed: 151_000 + fIdx * 40 + c,
          version: 1,
          versionNonce: ++nonce15a,
          created: 1,
        }) as Mutable<ExcalidrawElement>;
        child.id = `b15a-f${fIdx}-c${c}`;
        elements15a.push(child);
      }

      for (let b = 0; b < 2; b++) {
        const boxId = `b15a-f${fIdx}-box-${b}`;
        const txtId = `b15a-f${fIdx}-txt-${b}`;
        const box = newElement({
          type: "rectangle",
          x: fx + 10 + b * 120,
          y: fy + 165,
          width: 96,
          height: 36,
          frameId: frame.id,
          boundElements: [{ id: txtId, type: "text" }],
          seed: 151_000 + fIdx * 40 + 20 + b * 2,
          version: 1,
          versionNonce: ++nonce15a,
          created: 1,
        }) as Mutable<ExcalidrawRectangleElement>;
        box.id = boxId;

        const txt = newTextElement({
          x: fx + 18 + b * 120,
          y: fy + 172,
          text: `F${fIdx}B${b}`,
          originalText: `F${fIdx}B${b}`,
          containerId: boxId,
          frameId: frame.id,
          fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
          fontSize: 14,
          seed: 151_000 + fIdx * 40 + 21 + b * 2,
          version: 1,
          versionNonce: ++nonce15a,
          created: 1,
        }) as Mutable<ExcalidrawTextElementWithContainer>;
        txt.id = txtId;
        txt.width = 64;
        txt.height = 18;
        elements15a.push(box, txt);
      }

      // Framed arrow whose bound text intentionally has frameId: null
      const fArrId = `b15a-f${fIdx}-arr`;
      const fArrTxtId = `b15a-f${fIdx}-arrtxt`;
      const fArr = newArrowElement({
        type: "arrow",
        x: fx + 14,
        y: fy + 212,
        width: 180,
        height: 10,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(180, 10)],
        endArrowhead: "arrow",
        elbowed: false,
        frameId: frame.id,
        boundElements: [{ id: fArrTxtId, type: "text" }],
        seed: 151_000 + fIdx * 40 + 30,
        version: 1,
        versionNonce: ++nonce15a,
        created: 1,
      }) as Mutable<ExcalidrawArrowElement>;
      fArr.id = fArrId;

      const fArrTxt = newTextElement({
        x: fx + 80,
        y: fy + 206,
        text: `A${fIdx}`,
        originalText: `A${fIdx}`,
        containerId: fArrId,
        frameId: null,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 14,
        seed: 151_000 + fIdx * 40 + 31,
        version: 1,
        versionNonce: ++nonce15a,
        created: 1,
      }) as Mutable<ExcalidrawTextElementWithContainer>;
      fArrTxt.id = fArrTxtId;
      fArrTxt.width = 36;
      fArrTxt.height = 18;

      elements15a.push(fArr, fArrTxt, frame);
      if (fIdx < 20) {
        selectedIds15a.set(frame.id, frame);
      }
    }

    // 120 groups x 10 elements = 1,200 els (select first 60 groups + explicit false for 10 groups)
    for (let gIdx = 0; gIdx < 120; gIdx++) {
      const outerGid = `b15a-g-${gIdx}` as GroupId;
      const innerGid = `b15a-gi-${gIdx}` as GroupId;
      if (gIdx < 60) {
        selectedGroupIds15a[outerGid] = true;
      } else if (gIdx < 70) {
        selectedGroupIds15a[outerGid] = false;
      }
      for (let m = 0; m < 10; m++) {
        const el = newElement({
          type: m % 2 === 0 ? "rectangle" : "ellipse",
          x: (gIdx % 20) * 140 + (m % 5) * 24,
          y: 1600 + Math.floor(gIdx / 20) * 90 + Math.floor(m / 5) * 28,
          width: 20,
          height: 18,
          groupIds: m < 4 ? [innerGid, outerGid] : [outerGid],
          seed: 155_000 + gIdx * 10 + m,
          version: 1,
          versionNonce: ++nonce15a,
          created: 1,
        }) as Mutable<ExcalidrawElement>;
        el.id = `b15a-g${gIdx}-m${m}`;
        elements15a.push(el);
        if (gIdx < 60) {
          selectedIds15a.set(el.id, el);
        }
      }
    }

    // 150 standalone bound-text containers + 150 bound texts = 300 els (select first 80 containers)
    for (let i = 0; i < 150; i++) {
      const bx = (i % 25) * 90 + 10;
      const by = 2400 + Math.floor(i / 25) * 60;
      const boxId = `b15a-sbox-${i}`;
      const txtId = `b15a-stxt-${i}`;
      const box = newElement({
        type: "rectangle",
        x: bx,
        y: by,
        width: 72,
        height: 40,
        boundElements: [{ id: txtId, type: "text" }],
        seed: 158_000 + i * 2,
        version: 1,
        versionNonce: ++nonce15a,
        created: 1,
      }) as Mutable<ExcalidrawRectangleElement>;
      box.id = boxId;

      const txt = newTextElement({
        x: bx + 8,
        y: by + 10,
        text: `S${i}`,
        originalText: `S${i}`,
        containerId: boxId,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 14,
        seed: 158_000 + i * 2 + 1,
        version: 1,
        versionNonce: ++nonce15a,
        created: 1,
      }) as Mutable<ExcalidrawTextElementWithContainer>;
      txt.id = txtId;
      txt.width = 48;
      txt.height = 18;
      elements15a.push(box, txt);
      if (i < 80) {
        selectedIds15a.set(box.id, box);
      }
    }

    // 60 deleted tombstones + 2,600 standalone shapes = 5,000 total elements
    for (let d = 0; d < 60; d++) {
      const del = newElement({
        type: "rectangle",
        x: d * 40,
        y: 3000,
        width: 24,
        height: 20,
        seed: 159_000 + d,
        version: 1,
        versionNonce: ++nonce15a,
        created: 1,
      }) as Mutable<ExcalidrawElement>;
      del.id = `b15a-del-${d}`;
      del.isDeleted = true;
      elements15a.push(del);
    }

    for (let u = 0; u < 2_600; u++) {
      const el = newElement({
        type: u % 3 === 0 ? "rectangle" : u % 3 === 1 ? "diamond" : "ellipse",
        x: (u % 65) * 44 + Math.floor(rng15a() * 6),
        y: 3100 + Math.floor(u / 65) * 34,
        width: 30,
        height: 22,
        seed: 160_000 + u,
        version: 1,
        versionNonce: ++nonce15a,
        created: 1,
      }) as Mutable<ExcalidrawElement>;
      el.id = `b15a-u-${u}`;
      elements15a.push(el);
      if (u % 20 === 0) {
        selectedIds15a.set(el.id, el);
      }
    }

    expect(elements15a.length).toBe(5_000);
    const ordered15a = syncInvalidIndices(elements15a);

    let dup15aTotalCount = 0;
    let dup15aNewCount = 0;
    let dup15aStructuralHash = 0;

    const bench15a = measureBenchmark(
      "15a. duplicateElements (5,000 els, ~1,310 duplicated across 60 groups + 20 frames + bound texts)",
      1,
      3,
      () => {
        const res = duplicateElements({
          type: "in-place",
          elements: ordered15a,
          idsOfElementsToDuplicate: selectedIds15a,
          appState: {
            editingGroupId: null,
            selectedGroupIds: selectedGroupIds15a,
          },
          randomizeSeed: false,
        });

        let h = 5381;
        const dupToOrig = res.duplicateIdToOrigId;
        const arr = res.elementsWithDuplicates;
        for (let i = 0; i < arr.length; i++) {
          const el = arr[i];
          const origId = dupToOrig.get(el.id);
          if (origId === undefined) {
            h = hashStrStep(h, `O:${el.id}`);
          } else {
            const mappedFrame = el.frameId
              ? dupToOrig.get(el.frameId) ?? el.frameId
              : "0";
            const mappedContainer =
              "containerId" in el && el.containerId
                ? dupToOrig.get(el.containerId) ?? el.containerId
                : "0";
            h = hashStrStep(
              h,
              `D:${origId}|${mappedFrame}|${mappedContainer}|${
                el.groupIds.length
              }|${el.boundElements?.length ?? 0}`,
            );
          }
        }
        dup15aTotalCount = arr.length;
        dup15aNewCount = res.duplicatedElements.length;
        dup15aStructuralHash = h;
      },
    );

    // -------------------------------------------------------------------------
    // 15b. zindex.ts (5,000 els, ~1,000 selected across interleaved groups/frames/bound pairs)
    // -------------------------------------------------------------------------
    const elements15b: ExcalidrawElement[] = [];
    let nonce15b = 170_000;
    const selected15bIds: Record<string, true> = {};

    // 20 frames x 25 children + 20 frames = 520 els
    for (let fIdx = 0; fIdx < 20; fIdx++) {
      const frame = newFrameElement({
        x: (fIdx % 5) * 320 + 20,
        y: Math.floor(fIdx / 5) * 260 + 20,
        width: 280,
        height: 220,
        name: `ZFrame ${fIdx}`,
        seed: 170_100 + fIdx,
        version: 1,
        versionNonce: ++nonce15b,
        created: 1,
      }) as Mutable<ExcalidrawFrameElement>;
      frame.id = `b15b-f-${fIdx}`;

      for (let c = 0; c < 25; c++) {
        const child = newElement({
          type: c % 2 === 0 ? "rectangle" : "ellipse",
          x: frame.x + 10 + (c % 5) * 50,
          y: frame.y + 12 + Math.floor(c / 5) * 38,
          width: 36,
          height: 24,
          frameId: frame.id,
          seed: 171_000 + fIdx * 30 + c,
          version: 1,
          versionNonce: ++nonce15b,
          created: 1,
        }) as Mutable<ExcalidrawElement>;
        child.id = `b15b-f${fIdx}-c${c}`;
        elements15b.push(child);
        // Partial child selections inside frames 10..14
        if (fIdx >= 10 && fIdx < 15 && c % 3 === 0) {
          selected15bIds[child.id] = true;
        }
      }
      elements15b.push(frame);
      // Whole-frame selections for frames 0..9
      if (fIdx < 10) {
        selected15bIds[frame.id] = true;
      }
    }

    // 100 groups x 10 elements = 1,000 els (select every other group up to 40 groups -> interleaved!)
    for (let gIdx = 0; gIdx < 100; gIdx++) {
      const gid = `b15b-g-${gIdx}` as GroupId;
      for (let m = 0; m < 10; m++) {
        const el = newElement({
          type: "rectangle",
          x: (gIdx % 20) * 80 + m * 6,
          y: 1200 + Math.floor(gIdx / 20) * 60,
          width: 24,
          height: 18,
          groupIds: [gid],
          seed: 173_000 + gIdx * 10 + m,
          version: 1,
          versionNonce: ++nonce15b,
          created: 1,
        }) as Mutable<ExcalidrawElement>;
        el.id = `b15b-g${gIdx}-m${m}`;
        elements15b.push(el);
        if (gIdx % 2 === 0 && gIdx < 80) {
          selected15bIds[el.id] = true;
        }
      }
    }

    // 150 bound-text pairs = 300 els (select every 3rd container)
    for (let i = 0; i < 150; i++) {
      const boxId = `b15b-box-${i}`;
      const txtId = `b15b-txt-${i}`;
      const box = newElement({
        type: "rectangle",
        x: (i % 25) * 60,
        y: 1700 + Math.floor(i / 25) * 44,
        width: 48,
        height: 30,
        boundElements: [{ id: txtId, type: "text" }],
        seed: 175_000 + i * 2,
        version: 1,
        versionNonce: ++nonce15b,
        created: 1,
      }) as Mutable<ExcalidrawRectangleElement>;
      box.id = boxId;
      const txt = newTextElement({
        x: box.x + 6,
        y: box.y + 6,
        text: `Z${i}`,
        originalText: `Z${i}`,
        containerId: boxId,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 14,
        seed: 175_000 + i * 2 + 1,
        version: 1,
        versionNonce: ++nonce15b,
        created: 1,
      }) as Mutable<ExcalidrawTextElementWithContainer>;
      txt.id = txtId;
      txt.width = 32;
      txt.height = 16;
      elements15b.push(box, txt);
      if (i % 3 === 0) {
        selected15bIds[boxId] = true;
      }
    }

    // 80 deleted tombstones + 3,100 standalone shapes interleaved = 5,000 total
    for (let i = 0; i < 3_180; i++) {
      const isDel = i < 80 * 39 && i % 39 === 19;
      const el = newElement({
        type: i % 2 === 0 ? "rectangle" : "diamond",
        x: (i % 60) * 42,
        y: 2100 + Math.floor(i / 60) * 32,
        width: 28,
        height: 20,
        seed: 176_000 + i,
        version: 1,
        versionNonce: ++nonce15b,
        created: 1,
      }) as Mutable<ExcalidrawElement>;
      el.id = isDel ? `b15b-del-${i}` : `b15b-u-${i}`;
      el.isDeleted = isDel;
      elements15b.push(el);
      // Select ~260 non-adjacent individual elements to expose O(K*N) contiguous-group shifting
      if (!isDel && i % 12 === 3) {
        selected15bIds[el.id] = true;
      }
    }

    expect(elements15b.length).toBe(5_000);
    const ordered15b = syncInvalidIndices(elements15b);
    const savedIndices15b = ordered15b.map((el) => el.index);
    const scene15b = new Scene(ordered15b, { skipValidation: true });
    const appState15b: AppState = {
      ...getDefaultAppState(),
      offsetLeft: 0,
      offsetTop: 0,
      width: 1600,
      height: 1000,
      selectedElementIds: selected15bIds,
    };

    const hashIdOrder = (h: number, list: readonly ExcalidrawElement[]) => {
      let out = h;
      for (let i = 0; i < list.length; i++) {
        out = hashStrStep(out, list[i].id);
      }
      return out;
    };

    let zindex15bRollingHash = 0;
    let zindex15bFinalLen = 0;

    const bench15b = measureBenchmark(
      "15b. zindex moveOneLeft/Right + moveAllLeft/Right (5,000 els, ~1,000 selected, 300+ runs)",
      1,
      3,
      () => {
        // Restore identical initial fractional indices while preserving Scene object references
        for (let i = 0; i < ordered15b.length; i++) {
          (ordered15b[i] as Mutable<OrderedExcalidrawElement>).index =
            savedIndices15b[i];
        }
        const afterOneLeft = moveOneLeft(ordered15b, appState15b, scene15b);
        const afterOneRight = moveOneRight(afterOneLeft, appState15b, scene15b);
        const afterAllLeft = moveAllLeft(afterOneRight, appState15b);
        const afterAllRight = moveAllRight(afterAllLeft, appState15b);

        let h = 5381;
        h = hashIdOrder(h, afterOneLeft);
        h = hashIdOrder(h, afterOneRight);
        h = hashIdOrder(h, afterAllLeft);
        h = hashIdOrder(h, afterAllRight);
        zindex15bRollingHash = h;
        zindex15bFinalLen = afterAllRight.length;
      },
    );

    // -------------------------------------------------------------------------
    // 15c. groups + selection + frame O(G*N)/O(F*N) helpers (5,000 els, 200 groups, 50 frames)
    // -------------------------------------------------------------------------
    const elements15c: NonDeletedExcalidrawElement[] = [];
    let nonce15c = 190_000;
    const allFrameIdsSelected15c: Record<string, true> = {};

    // Large target frames for getElementsInResizingFrame & getElementsInNewFrame
    const resizeTargetFrame = newFrameElement({
      x: 0,
      y: 2000,
      width: 2400,
      height: 1600,
      name: "BigResizeFrame",
      seed: 190_001,
      version: 1,
      versionNonce: ++nonce15c,
      created: 1,
    }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
    resizeTargetFrame.id = "b15c-big-resize-frame";

    const newTargetFrame = newFrameElement({
      x: 0,
      y: 2000,
      width: 2400,
      height: 1600,
      name: "BigNewFrame",
      seed: 190_002,
      version: 1,
      versionNonce: ++nonce15c,
      created: 1,
    }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
    newTargetFrame.id = "b15c-big-new-frame";

    // 50 frames x 24 children (incl. framed arrow w/ frameId:null bound text) + 50 frames = 1,250 els
    for (let fIdx = 0; fIdx < 50; fIdx++) {
      const fx = (fIdx % 10) * 240 + 10;
      const fy = Math.floor(fIdx / 10) * 320 + 10;
      const frame = newFrameElement({
        x: fx,
        y: fy,
        width: 220,
        height: 290,
        name: `SelFrame ${fIdx}`,
        seed: 190_100 + fIdx,
        version: 1,
        versionNonce: ++nonce15c,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      frame.id = `b15c-f-${fIdx}`;
      allFrameIdsSelected15c[frame.id] = true;

      for (let c = 0; c < 22; c++) {
        const child = newElement({
          type: c % 2 === 0 ? "rectangle" : "ellipse",
          x: fx + 8 + (c % 4) * 50,
          y: fy + 10 + Math.floor(c / 4) * 42,
          width: 36,
          height: 24,
          frameId: frame.id,
          seed: 191_000 + fIdx * 30 + c,
          version: 1,
          versionNonce: ++nonce15c,
          created: 1,
        }) as Mutable<NonDeletedExcalidrawElement>;
        child.id = `b15c-f${fIdx}-c${c}`;
        elements15c.push(child);
      }

      const arrId = `b15c-f${fIdx}-arr`;
      const arrTxtId = `b15c-f${fIdx}-arrtxt`;
      const arr = newArrowElement({
        type: "arrow",
        x: fx + 10,
        y: fy + 260,
        width: 140,
        height: 8,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(140, 8)],
        endArrowhead: "arrow",
        elbowed: false,
        frameId: frame.id,
        boundElements: [{ id: arrTxtId, type: "text" }],
        seed: 191_000 + fIdx * 30 + 25,
        version: 1,
        versionNonce: ++nonce15c,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arr.id = arrId;

      const arrTxt = newTextElement({
        x: fx + 55,
        y: fy + 252,
        text: `FL${fIdx}`,
        originalText: `FL${fIdx}`,
        containerId: arrId,
        frameId: null,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 14,
        seed: 191_000 + fIdx * 30 + 26,
        version: 1,
        versionNonce: ++nonce15c,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      arrTxt.id = arrTxtId;
      arrTxt.width = 36;
      arrTxt.height = 18;

      elements15c.push(arr, arrTxt, frame);
    }

    // 200 groups x 12 elements = 2,400 els (first 100 groups inside bigResizeFrame/bigNewFrame,
    // with 20 groups straddling the right boundary to exercise omitPartialGroups!)
    const selectedByGroupEls15c: NonDeletedExcalidrawElement[] = [];
    const selectedGroupFlags15c: Record<string, boolean> = {};
    const megaGroupId = "b15c-mega-g" as GroupId;
    selectedGroupFlags15c[megaGroupId] = true;

    for (let gIdx = 0; gIdx < 200; gIdx++) {
      const gid = `b15c-g-${gIdx}` as GroupId;
      const straddlesBoundary = gIdx >= 80 && gIdx < 100;
      if (gIdx < 40) {
        selectedGroupFlags15c[gid] = true;
      }
      for (let m = 0; m < 12; m++) {
        const insideFrame = gIdx < 100 && (!straddlesBoundary || m < 6);
        const x = insideFrame
          ? 40 + (gIdx % 20) * 110 + (m % 4) * 22
          : 2600 + (gIdx % 20) * 110 + (m % 4) * 22;
        const y =
          2040 + Math.floor((gIdx % 100) / 20) * 280 + Math.floor(m / 4) * 30;
        const el = newElement({
          type: "rectangle",
          x,
          y,
          width: 18,
          height: 16,
          groupIds: [gid],
          seed: 195_000 + gIdx * 12 + m,
          version: 1,
          versionNonce: ++nonce15c,
          created: 1,
        }) as Mutable<NonDeletedExcalidrawElement>;
        el.id = `b15c-g${gIdx}-m${m}`;
        elements15c.push(el);
        if (gIdx < 40) {
          selectedByGroupEls15c.push(el);
        }
      }
    }

    // 500 elements in one mega group (exposes O(M^2) spread in getSelectedElementsByGroup)
    // + 848 standalone shapes + resizeTargetFrame + newTargetFrame = 5,000 total
    for (let i = 0; i < 500; i++) {
      const el = newElement({
        type: "rectangle",
        x: 3000 + (i % 25) * 32,
        y: 200 + Math.floor(i / 25) * 26,
        width: 24,
        height: 18,
        groupIds: [megaGroupId],
        seed: 198_000 + i,
        version: 1,
        versionNonce: ++nonce15c,
        created: 1,
      }) as Mutable<NonDeletedExcalidrawElement>;
      el.id = `b15c-mega-${i}`;
      elements15c.push(el);
      selectedByGroupEls15c.push(el);
    }

    for (let u = 0; u < 848; u++) {
      const el = newElement({
        type: "ellipse",
        x: 3000 + (u % 40) * 36,
        y: 1200 + Math.floor(u / 40) * 30,
        width: 26,
        height: 20,
        seed: 199_000 + u,
        version: 1,
        versionNonce: ++nonce15c,
        created: 1,
      }) as Mutable<NonDeletedExcalidrawElement>;
      el.id = `b15c-u-${u}`;
      elements15c.push(el);
    }

    elements15c.push(resizeTargetFrame, newTargetFrame);
    expect(elements15c.length).toBe(5_000);
    const ordered15c = syncInvalidIndices(elements15c);
    const elementsMap15c = arrayToMap(ordered15c) as ElementsMap;

    const appState15cBase: AppState = {
      ...getDefaultAppState(),
      offsetLeft: 0,
      offsetTop: 0,
      width: 1600,
      height: 1000,
    };
    const appState15cFrames: AppState = {
      ...appState15cBase,
      selectedElementIds: allFrameIdsSelected15c,
    };
    const appState15cByGroup = {
      editingGroupId: null,
      selectedGroupIds: selectedGroupFlags15c,
    };

    let c15SelectedGroupCount = 0;
    let c15ByGroupBucketCount = 0;
    let c15FrameSelCount = 0;
    let c15ResizeFrameCount = 0;
    let c15NewFrameCount = 0;
    let c15Checksum = 0;

    const bench15c = measureBenchmark(
      "15c. groups + selection + frame O(G*N)/O(F*N) helpers (5,000 els, 200 groups, 50 frames)",
      1,
      3,
      () => {
        const selectedGroupsMap = selectGroupsFromGivenElements(
          ordered15c,
          appState15cBase,
        );
        const byGroupBuckets = getSelectedElementsByGroup(
          selectedByGroupEls15c,
          elementsMap15c,
          appState15cByGroup,
        );
        const frameSelected = getSelectedElements(
          ordered15c,
          appState15cFrames,
          {
            includeElementsInFrames: true,
            includeBoundTextElement: true,
          },
        );
        const resizingEls = getElementsInResizingFrame(
          ordered15c,
          resizeTargetFrame,
          appState15cBase,
          elementsMap15c,
        );
        const newFrameEls = getElementsInNewFrame(
          ordered15c,
          newTargetFrame,
          elementsMap15c,
        );

        let h = 5381;
        const selectedGroupKeys = Object.keys(selectedGroupsMap).sort();
        for (let i = 0; i < selectedGroupKeys.length; i++) {
          const k = selectedGroupKeys[i];
          h = hashStrStep(h, `${k}:${selectedGroupsMap[k] ? 1 : 0}`);
        }
        for (let b = 0; b < byGroupBuckets.length; b++) {
          h = hashIdOrder(h, byGroupBuckets[b]);
          h = (h * 31 + byGroupBuckets[b].length) >>> 0;
        }
        h = hashIdOrder(h, frameSelected);
        h = hashIdOrder(h, resizingEls);
        h = hashIdOrder(h, newFrameEls);

        c15SelectedGroupCount = selectedGroupKeys.filter(
          (k) => selectedGroupsMap[k],
        ).length;
        c15ByGroupBucketCount = byGroupBuckets.length;
        c15FrameSelCount = frameSelected.length;
        c15ResizeFrameCount = resizingEls.length;
        c15NewFrameCount = newFrameEls.length;
        c15Checksum = h;
      },
    );

    expect(bench15a.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench15b.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench15c.medianMs).toBeGreaterThanOrEqual(0);

    // 15a sanity: 20 frames * 21 + 60 groups * 10 + 80 bound-text pairs * 2 + 130 standalone = 1,310 duplicates
    expect(dup15aNewCount).toBe(1_310);
    expect(dup15aTotalCount).toBe(6_310);
    expect(dup15aStructuralHash).not.toBe(0);

    // 15b sanity: all 5,000 elements preserved across all 4 zindex operations
    expect(zindex15bFinalLen).toBe(5_000);
    expect(zindex15bRollingHash).not.toBe(0);

    // 15c sanity: 201 groups (200 + megaGroup), 41 buckets, 50 frames * 25 = 1,250 frame-selected els
    expect(c15SelectedGroupCount).toBe(201);
    expect(c15ByGroupBucketCount).toBe(41);
    expect(c15FrameSelCount).toBe(1_250);
    expect(c15ResizeFrameCount).toBeGreaterThan(0);
    expect(c15NewFrameCount).toBeGreaterThan(0);
    expect(c15Checksum).not.toBe(0);

    console.info(
      `[BENCH-DETAIL] Perf Shot #7 Baseline: 15a(total=${dup15aTotalCount}, new=${dup15aNewCount}, structHash=${dup15aStructuralHash}), 15b(len=${zindex15bFinalLen}, rollingIdHash=${zindex15bRollingHash}), 15c(selGroups=${c15SelectedGroupCount}, buckets=${c15ByGroupBucketCount}, frameSel=${c15FrameSelCount}, resizeFrame=${c15ResizeFrameCount}, newFrame=${c15NewFrameCount}, checksum=${c15Checksum})`,
    );
  }, 30_000);

  it("Bench #16: collision.ts Hover/Binding, bounds.ts Marquee & dragElements.ts 60Hz PointerMove (5,000 els)", () => {
    const hashStrStep = (h: number, s: string): number => {
      let out = h;
      for (let i = 0; i < s.length; i++) {
        out = ((out << 5) - out + s.charCodeAt(i)) | 0;
      }
      return out >>> 0;
    };

    // -------------------------------------------------------------------------
    // 16a. collision.ts 60Hz hover & binding hit-testing on 5,000 elements
    // -------------------------------------------------------------------------
    const rng16a = createMulberry32(16016);
    const elements16a: NonDeletedExcalidrawElement[] = [];
    const frameNameBounds16a = new Map<
      ExcalidrawElement["id"],
      FrameNameBounds
    >();
    const selectedSet16a = new Set<ExcalidrawElement["id"]>();
    let nonce16a = 160_000;

    // 20 Frames (half locked, half unlocked) x 20 children (some protruding past frame edge) + 20 frames = 420 els
    for (let fIdx = 0; fIdx < 20; fIdx++) {
      const fx = (fIdx % 5) * 420 + 40;
      const fy = Math.floor(fIdx / 5) * 320 + 60;
      const frame = newFrameElement({
        x: fx,
        y: fy,
        width: 340,
        height: 240,
        name: `HitFrame ${fIdx}`,
        locked: fIdx % 2 === 1,
        seed: 160_100 + fIdx,
        version: 1,
        versionNonce: ++nonce16a,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      frame.id = `b16a-f-${fIdx}`;
      frameNameBounds16a.set(frame.id, {
        x: fx,
        y: fy - 22,
        width: 90,
        height: 18,
      });

      for (let c = 0; c < 20; c++) {
        // Place c === 19 protruding right past frame border to test clipped-off exteriors
        const cx = c === 19 ? fx + 310 : fx + 12 + (c % 5) * 62;
        const cy = c === 19 ? fy + 100 : fy + 16 + Math.floor(c / 5) * 52;
        const child = newElement({
          type: c % 3 === 0 ? "rectangle" : c % 3 === 1 ? "diamond" : "ellipse",
          x: cx,
          y: cy,
          width: c === 19 ? 80 : 44,
          height: 32,
          frameId: frame.id,
          backgroundColor: c % 2 === 0 ? "#a5d8ff" : "transparent",
          fillStyle: "solid",
          seed: 161_000 + fIdx * 25 + c,
          version: 1,
          versionNonce: ++nonce16a,
          created: 1,
        }) as Mutable<NonDeletedExcalidrawElement>;
        child.id = `b16a-f${fIdx}-c${c}`;
        elements16a.push(child);
      }
      elements16a.push(frame);
    }

    // 250 containers with bound text (some protruding wide labels) = 500 els
    for (let i = 0; i < 250; i++) {
      const bx = (i % 25) * 140 + 40;
      const by = 1400 + Math.floor(i / 25) * 90;
      const boxId = `b16a-box-${i}`;
      const txtId = `b16a-btxt-${i}`;
      const box = newElement({
        type: "rectangle",
        x: bx,
        y: by,
        width: 80,
        height: 44,
        backgroundColor: "#b2f2bb",
        fillStyle: "solid",
        boundElements: [{ id: txtId, type: "text" }],
        seed: 162_000 + i * 2,
        version: 1,
        versionNonce: ++nonce16a,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      box.id = boxId;

      const txt = newTextElement({
        x: bx - 16,
        y: by + 10,
        text: `Protruding Label ${i}`,
        originalText: `Protruding Label ${i}`,
        containerId: boxId,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 16,
        seed: 162_000 + i * 2 + 1,
        version: 1,
        versionNonce: ++nonce16a,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      txt.id = txtId;
      txt.width = 112;
      txt.height = 24;
      elements16a.push(box, txt);
      if (i < 15) {
        selectedSet16a.add(box.id);
      }
    }

    // 200 rotated shapes
    for (let i = 0; i < 200; i++) {
      const el = newElement({
        type: i % 3 === 0 ? "rectangle" : i % 3 === 1 ? "diamond" : "ellipse",
        x: (i % 20) * 160 + 60,
        y: 2400 + Math.floor(i / 20) * 90,
        width: 72,
        height: 48,
        angle: (0.25 + (i % 7) * 0.2) as Radians,
        backgroundColor: "#ffc9c9",
        fillStyle: "solid",
        seed: 163_000 + i,
        version: 1,
        versionNonce: ++nonce16a,
        created: 1,
      }) as Mutable<NonDeletedExcalidrawElement>;
      el.id = `b16a-rot-${i}`;
      elements16a.push(el);
    }

    // 200 arrows + 200 lines + 100 freedraw strokes = 500 els
    for (let i = 0; i < 200; i++) {
      const ax = (i % 20) * 160 + 40;
      const ay = 3400 + Math.floor(i / 20) * 80;
      const arr = newArrowElement({
        type: "arrow",
        x: ax,
        y: ay,
        width: 110,
        height: 40,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(55, 28),
          pointFrom<LocalPoint>(110, 40),
        ],
        roundness: i % 2 === 0 ? { type: ROUNDNESS.PROPORTIONAL_RADIUS } : null,
        endArrowhead: "arrow",
        elbowed: false,
        seed: 164_000 + i,
        version: 1,
        versionNonce: ++nonce16a,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arr.id = `b16a-arr-${i}`;
      elements16a.push(arr);
    }

    for (let i = 0; i < 200; i++) {
      const lx = (i % 20) * 160 + 40;
      const ly = 4250 + Math.floor(i / 20) * 70;
      const ln = newLinearElement({
        type: "line",
        x: lx,
        y: ly,
        width: 100,
        height: 36,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(50, 36),
          pointFrom<LocalPoint>(100, 0),
        ],
        seed: 164_500 + i,
        version: 1,
        versionNonce: ++nonce16a,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
      ln.id = `b16a-line-${i}`;
      elements16a.push(ln);
    }

    for (let i = 0; i < 100; i++) {
      const fx = (i % 20) * 160 + 40;
      const fy = 5000 + Math.floor(i / 20) * 80;
      const pts: LocalPoint[] = [];
      for (let p = 0; p < 12; p++) {
        pts.push(pointFrom<LocalPoint>(p * 8, Math.sin(p * 0.6 + i) * 16));
      }
      const fd = newFreeDrawElement({
        type: "freedraw",
        x: fx,
        y: fy,
        width: 88,
        height: 32,
        points: pts,
        pressures: [],
        simulatePressure: true,
        seed: 165_000 + i,
        version: 1,
        versionNonce: ++nonce16a,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFreeDrawElement>>;
      fd.id = `b16a-fd-${i}`;
      elements16a.push(fd);
    }

    // 15 iframes + 15 embeddables + 50 locked shapes + 300 standalone texts = 380 els
    for (let i = 0; i < 15; i++) {
      const ifr = newIframeElement({
        type: "iframe",
        x: i * 180 + 40,
        y: 5450,
        width: 140,
        height: 90,
        seed: 165_500 + i,
        version: 1,
        versionNonce: ++nonce16a,
        created: 1,
      }) as Mutable<NonDeletedExcalidrawElement>;
      ifr.id = `b16a-iframe-${i}`;
      elements16a.push(ifr);

      const emb = newEmbeddableElement({
        type: "embeddable",
        x: i * 180 + 40,
        y: 5570,
        width: 140,
        height: 90,
        seed: 165_600 + i,
        version: 1,
        versionNonce: ++nonce16a,
        created: 1,
      }) as Mutable<NonDeletedExcalidrawElement>;
      emb.id = `b16a-embed-${i}`;
      elements16a.push(emb);
    }

    for (let i = 0; i < 50; i++) {
      const lk = newElement({
        type: "rectangle",
        x: (i % 25) * 110 + 40,
        y: 5700 + Math.floor(i / 25) * 70,
        width: 80,
        height: 44,
        locked: true,
        backgroundColor: "#ffec99",
        fillStyle: "solid",
        seed: 165_700 + i,
        version: 1,
        versionNonce: ++nonce16a,
        created: 1,
      }) as Mutable<NonDeletedExcalidrawElement>;
      lk.id = `b16a-locked-${i}`;
      elements16a.push(lk);
    }

    for (let i = 0; i < 300; i++) {
      const txt = newTextElement({
        x: (i % 30) * 110 + 40,
        y: 5900 + Math.floor(i / 30) * 50,
        text: `Text ${i}`,
        originalText: `Text ${i}`,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 16,
        seed: 166_000 + i,
        version: 1,
        versionNonce: ++nonce16a,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      txt.id = `b16a-txt-${i}`;
      txt.width = 64;
      txt.height = 22;
      elements16a.push(txt);
    }

    // 3,000 mixed rectangles/diamonds/ellipses (total = 5,000 elements)
    for (let i = 0; i < 3_000; i++) {
      const el = newElement({
        type: i % 3 === 0 ? "rectangle" : i % 3 === 1 ? "diamond" : "ellipse",
        x: (i % 60) * 84 + Math.floor(rng16a() * 12),
        y: 6500 + Math.floor(i / 60) * 64 + Math.floor(rng16a() * 8),
        width: 56 + Math.floor(rng16a() * 20),
        height: 40 + Math.floor(rng16a() * 16),
        backgroundColor: BACKGROUND_COLORS[i % BACKGROUND_COLORS.length],
        fillStyle: "solid",
        seed: 167_000 + i,
        version: 1,
        versionNonce: ++nonce16a,
        created: 1,
      }) as Mutable<NonDeletedExcalidrawElement>;
      el.id = `b16a-s-${i}`;
      elements16a.push(el);
    }

    expect(elements16a.length).toBe(5_000);
    const ordered16a = syncInvalidIndices(elements16a);
    const nonDeletedMap16a = toBrandedType<NonDeletedSceneElementsMap>(
      arrayToMap(ordered16a),
    );
    const zoom16a = { value: 1 as NormalizedZoomValue };

    // 60 deterministic probe points across empty space, frames, clipped exteriors, protruding bound text,
    // rotated shapes, arrows, freedraw, iframes, locked shapes, and dense grid shapes
    const probes16a: GlobalPoint[] = [
      // Empty space probes (10)
      pointFrom(-200, -200),
      pointFrom(9_500, 9_500),
      pointFrom(2_500, 10),
      pointFrom(10, 1_350),
      pointFrom(4_000, 2_200),
      pointFrom(4_500, 3_300),
      pointFrom(4_200, 5_350),
      pointFrom(5_500, 6_450),
      pointFrom(-50, 4_000),
      pointFrom(8_000, 1_000),
      // Clipped frame interiors (5) & clipped-off protruding exteriors (5) & frame labels (5)
      pointFrom(70, 90),
      pointFrom(490, 90),
      pointFrom(910, 90),
      pointFrom(1_330, 90),
      pointFrom(1_750, 90),
      pointFrom(405, 175), // protrudes right outside frame 0 (fx=40, w=340 -> right=380)
      pointFrom(825, 175), // protrudes right outside frame 1
      pointFrom(1_245, 175),
      pointFrom(1_665, 175),
      pointFrom(2_085, 175),
      pointFrom(80, 46), // frame 0 name label
      pointFrom(500, 46), // frame 1 name label
      pointFrom(920, 46),
      pointFrom(1_340, 46),
      pointFrom(1_760, 46),
      // Protruding bound text & container interiors (10)
      pointFrom(30, 1_420), // protruding left of box 0 (bx=40, txt starts at 24)
      pointFrom(170, 1_420),
      pointFrom(310, 1_420),
      pointFrom(450, 1_420),
      pointFrom(590, 1_420),
      pointFrom(80, 1_422),
      pointFrom(220, 1_422),
      pointFrom(360, 1_422),
      pointFrom(500, 1_422),
      pointFrom(640, 1_422),
      // Rotated shapes, arrows, lines, freedraw, iframes, locked (15)
      pointFrom(96, 2_424),
      pointFrom(256, 2_424),
      pointFrom(416, 2_424),
      pointFrom(95, 3_428),
      pointFrom(255, 3_428),
      pointFrom(90, 4_286),
      pointFrom(250, 4_286),
      pointFrom(72, 5_008),
      pointFrom(232, 5_008),
      pointFrom(100, 5_490),
      pointFrom(280, 5_610),
      pointFrom(80, 5_720),
      pointFrom(190, 5_720),
      pointFrom(60, 5_910),
      pointFrom(170, 5_910),
      // Dense 3,000-shape region (10)
      pointFrom(70, 6_525),
      pointFrom(500, 6_650),
      pointFrom(1_000, 7_000),
      pointFrom(1_500, 7_500),
      pointFrom(2_000, 8_000),
      pointFrom(2_500, 8_200),
      pointFrom(3_000, 8_600),
      pointFrom(3_500, 8_900),
      pointFrom(4_000, 9_200),
      pointFrom(4_500, 9_500),
    ];
    expect(probes16a.length).toBe(60);

    let hoverHits16a = 0;
    let bindingHits16a = 0;
    let hitHash16a = 0;

    const bench16a = measureBenchmark(
      "16a. collision.ts Hover + Binding Hit-Testing (5,000 els x 60 pointermove probes)",
      1,
      3,
      () => {
        let h = 5381;
        let hCount = 0;
        let bCount = 0;
        const threshold = 8.5;

        for (let p = 0; p < probes16a.length; p++) {
          const pt = probes16a[p];

          // 1. Binding proximity & occlusion scan across all 5,000 elements
          const hoveredBindable = getHoveredElementForBinding(
            pt,
            ordered16a,
            nonDeletedMap16a,
            zoom16a,
          );
          const allBindables = getAllHoveredElementAtPoint(
            pt,
            ordered16a,
            nonDeletedMap16a,
            zoom16a,
          );
          if (hoveredBindable) {
            bCount++;
            h = hashStrStep(h, `B:${hoveredBindable.id}`);
          }
          h = (h * 31 + allBindables.length) >>> 0;
          for (let k = 0; k < allBindables.length; k++) {
            h = hashStrStep(h, allBindables[k].id);
          }

          // 2. Full-scene pointer hover pass exercising hitElementItself, hitElementBoundingBox & hitElementBoundText
          for (let i = 0; i < ordered16a.length; i++) {
            const el = ordered16a[i];
            if (el.type === "text" && el.containerId) {
              continue;
            }
            const hitBox =
              selectedSet16a.has(el.id) &&
              hitElementBoundingBox(pt, el, nonDeletedMap16a, threshold);
            const hitText =
              !hitBox &&
              el.boundElements !== null &&
              el.boundElements.length > 0 &&
              hitElementBoundText(pt, el, nonDeletedMap16a);
            const hitSelf =
              hitBox ||
              hitText ||
              hitElementItself({
                point: pt,
                element: el,
                threshold,
                elementsMap: nonDeletedMap16a,
                frameNameBound: isFrameLikeElement(el)
                  ? frameNameBounds16a.get(el.id) ?? null
                  : null,
              });
            if (hitSelf) {
              hCount++;
              h = hashStrStep(h, `H:${el.id}`);
            }
          }
        }

        hoverHits16a = hCount;
        bindingHits16a = bCount;
        hitHash16a = h;
      },
    );

    // -------------------------------------------------------------------------
    // 16b. bounds.ts elementsOverlappingBBox marquee selection (5,000 els x 40 ticks)
    // -------------------------------------------------------------------------
    const rng16b = createMulberry32(16017);
    const elements16b: NonDeletedExcalidrawElement[] = [];
    let nonce16b = 170_000;

    // 20 frames x 25 children + 20 frames = 520 els
    for (let fIdx = 0; fIdx < 20; fIdx++) {
      const fx = (fIdx % 5) * 380 + 20;
      const fy = Math.floor(fIdx / 5) * 300 + 20;
      const frame = newFrameElement({
        x: fx,
        y: fy,
        width: 320,
        height: 240,
        name: `MarqueeFrame ${fIdx}`,
        seed: 170_100 + fIdx,
        version: 1,
        versionNonce: ++nonce16b,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      frame.id = `b16b-f-${fIdx}`;

      for (let c = 0; c < 25; c++) {
        const child = newElement({
          type: c % 2 === 0 ? "rectangle" : "ellipse",
          x: fx + 10 + (c % 5) * 58,
          y: fy + 12 + Math.floor(c / 5) * 44,
          width: c === 24 ? 90 : 42,
          height: 28,
          frameId: frame.id,
          seed: 171_000 + fIdx * 30 + c,
          version: 1,
          versionNonce: ++nonce16b,
          created: 1,
        }) as Mutable<NonDeletedExcalidrawElement>;
        child.id = `b16b-f${fIdx}-c${c}`;
        elements16b.push(child);
      }
      elements16b.push(frame);
    }

    // 150 groups x 12 elements = 1,800 els (incl. nested 2-level groups)
    for (let gIdx = 0; gIdx < 150; gIdx++) {
      const outerG = `b16b-go-${gIdx}` as GroupId;
      const innerG = `b16b-gi-${gIdx}` as GroupId;
      for (let m = 0; m < 12; m++) {
        const el = newElement({
          type: m % 3 === 0 ? "rectangle" : m % 3 === 1 ? "diamond" : "ellipse",
          x: (gIdx % 15) * 180 + (m % 4) * 38 + 20,
          y: 1300 + Math.floor(gIdx / 15) * 140 + Math.floor(m / 4) * 36,
          width: 30,
          height: 24,
          groupIds: m < 6 ? [innerG, outerG] : [outerG],
          seed: 173_000 + gIdx * 12 + m,
          version: 1,
          versionNonce: ++nonce16b,
          created: 1,
        }) as Mutable<NonDeletedExcalidrawElement>;
        el.id = `b16b-g${gIdx}-m${m}`;
        elements16b.push(el);
      }
    }

    // 150 arrows with bound text labels = 300 els
    for (let i = 0; i < 150; i++) {
      const ax = (i % 15) * 180 + 20;
      const ay = 2800 + Math.floor(i / 15) * 70;
      const arrId = `b16b-arr-${i}`;
      const txtId = `b16b-atxt-${i}`;
      const arr = newArrowElement({
        type: "arrow",
        x: ax,
        y: ay,
        width: 120,
        height: 20,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 20)],
        endArrowhead: "arrow",
        elbowed: false,
        boundElements: [{ id: txtId, type: "text" }],
        seed: 176_000 + i * 2,
        version: 1,
        versionNonce: ++nonce16b,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arr.id = arrId;
      const txt = newTextElement({
        x: ax + 40,
        y: ay,
        text: `AL${i}`,
        originalText: `AL${i}`,
        containerId: arrId,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 14,
        seed: 176_000 + i * 2 + 1,
        version: 1,
        versionNonce: ++nonce16b,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      txt.id = txtId;
      txt.width = 40;
      txt.height = 18;
      elements16b.push(arr, txt);
    }

    // 200 rotated + 150 freedraw + 2,030 mixed shapes = 5,000 total
    for (let i = 0; i < 200; i++) {
      const el = newElement({
        type: i % 2 === 0 ? "rectangle" : "diamond",
        x: (i % 20) * 130 + 20,
        y: 3550 + Math.floor(i / 20) * 80,
        width: 64,
        height: 40,
        angle: (0.3 + (i % 5) * 0.2) as Radians,
        seed: 177_000 + i,
        version: 1,
        versionNonce: ++nonce16b,
        created: 1,
      }) as Mutable<NonDeletedExcalidrawElement>;
      el.id = `b16b-rot-${i}`;
      elements16b.push(el);
    }

    for (let i = 0; i < 150; i++) {
      const fx = (i % 15) * 180 + 20;
      const fy = 4400 + Math.floor(i / 15) * 70;
      const fd = newFreeDrawElement({
        type: "freedraw",
        x: fx,
        y: fy,
        width: 80,
        height: 30,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(28, 22),
          pointFrom<LocalPoint>(56, 8),
          pointFrom<LocalPoint>(80, 30),
        ],
        pressures: [],
        simulatePressure: true,
        seed: 177_500 + i,
        version: 1,
        versionNonce: ++nonce16b,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFreeDrawElement>>;
      fd.id = `b16b-fd-${i}`;
      elements16b.push(fd);
    }

    for (let i = 0; i < 2_030; i++) {
      const el = newElement({
        type: i % 3 === 0 ? "rectangle" : i % 3 === 1 ? "diamond" : "ellipse",
        x: (i % 50) * 72 + Math.floor(rng16b() * 10),
        y: 5150 + Math.floor(i / 50) * 56,
        width: 48,
        height: 34,
        seed: 178_000 + i,
        version: 1,
        versionNonce: ++nonce16b,
        created: 1,
      }) as Mutable<NonDeletedExcalidrawElement>;
      el.id = `b16b-s-${i}`;
      elements16b.push(el);
    }

    expect(elements16b.length).toBe(5_000);
    const ordered16b = syncInvalidIndices(elements16b);
    const map16b = arrayToMap(ordered16b) as ElementsMap;

    // 40 sweeping/expanding marquee boxes across overlap/contain & excludeElementsInFrames true/false
    const marquees16b: Array<{
      bounds: Bounds;
      type: "overlap" | "contain";
      excludeElementsInFrames: boolean;
    }> = [];
    for (let t = 0; t < 40; t++) {
      const mode: "overlap" | "contain" = t < 25 ? "overlap" : "contain";
      const excludeFrames = t < 15 || (t >= 25 && t < 35);
      const bx = (t % 8) * 320;
      const by = Math.floor(t / 8) * 1_400 + (t % 3) * 120;
      const bw = 220 + (t % 5) * 140;
      const bh = 180 + (t % 4) * 160;
      marquees16b.push({
        bounds: [bx, by, bx + bw, by + bh] as Bounds,
        type: mode,
        excludeElementsInFrames: excludeFrames,
      });
    }

    let marqueeMatches16b = 0;
    let marqueeHash16b = 0;

    const bench16b = measureBenchmark(
      "16b. bounds.ts elementsOverlappingBBox Marquee (5,000 els x 40 sweeping ticks)",
      1,
      3,
      () => {
        let h = 5381;
        let totalMatches = 0;
        for (let t = 0; t < marquees16b.length; t++) {
          const mq = marquees16b[t];
          const matched = elementsOverlappingBBox({
            elements: ordered16b,
            elementsMap: map16b,
            bounds: mq.bounds,
            type: mq.type,
            excludeElementsInFrames: mq.excludeElementsInFrames,
          });
          totalMatches += matched.length;
          h = (h * 31 + matched.length) >>> 0;
          for (let i = 0; i < matched.length; i++) {
            h = hashStrStep(h, matched[i].id);
          }
        }
        marqueeMatches16b = totalMatches;
        marqueeHash16b = h;
      },
    );

    // -------------------------------------------------------------------------
    // 16c. dragElements.ts dragSelectedElements over 60 pointermove ticks on 5,000 elements
    // -------------------------------------------------------------------------
    const elements16c: NonDeletedExcalidrawElement[] = [];
    let nonce16c = 185_000;

    // 1 populated Frame with 250 children (200 shapes + 20 bound-text pairs + 10 bound arrows)
    const bigDragFrame = newFrameElement({
      x: 100,
      y: 100,
      width: 1_200,
      height: 800,
      name: "BigDragFrame",
      seed: 185_001,
      version: 1,
      versionNonce: ++nonce16c,
      created: 1,
    }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
    bigDragFrame.id = "b16c-big-frame";

    const frameShapeChildren16c: Mutable<
      NonDeleted<ExcalidrawRectangleElement>
    >[] = [];
    for (let c = 0; c < 200; c++) {
      const child = newElement({
        type: "rectangle",
        x: 120 + (c % 20) * 56,
        y: 120 + Math.floor(c / 20) * 60,
        width: 44,
        height: 36,
        frameId: bigDragFrame.id,
        seed: 185_100 + c,
        version: 1,
        versionNonce: ++nonce16c,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      child.id = `b16c-fc-${c}`;
      elements16c.push(child);
      frameShapeChildren16c.push(child);
    }

    for (let b = 0; b < 20; b++) {
      const bx = 120 + (b % 10) * 110;
      const by = 740 + Math.floor(b / 10) * 70;
      const boxId = `b16c-fbox-${b}`;
      const txtId = `b16c-ftxt-${b}`;
      const box = newElement({
        type: "rectangle",
        x: bx,
        y: by,
        width: 90,
        height: 44,
        frameId: bigDragFrame.id,
        boundElements: [{ id: txtId, type: "text" }],
        seed: 185_400 + b * 2,
        version: 1,
        versionNonce: ++nonce16c,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      box.id = boxId;
      const txt = newTextElement({
        x: bx + 8,
        y: by + 10,
        text: `FB${b}`,
        originalText: `FB${b}`,
        containerId: boxId,
        frameId: bigDragFrame.id,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 14,
        seed: 185_400 + b * 2 + 1,
        version: 1,
        versionNonce: ++nonce16c,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      txt.id = txtId;
      txt.width = 50;
      txt.height = 18;
      elements16c.push(box, txt);
    }

    // 10 external targets for bound arrows from bigDragFrame children
    const externalTargets16c: Mutable<
      NonDeleted<ExcalidrawRectangleElement>
    >[] = [];
    for (let e = 0; e < 10; e++) {
      const ext = newElement({
        type: "rectangle",
        x: 1_500 + (e % 2) * 140,
        y: 120 + Math.floor(e / 2) * 140,
        width: 80,
        height: 50,
        seed: 185_600 + e,
        version: 1,
        versionNonce: ++nonce16c,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      ext.id = `b16c-ext-${e}`;
      externalTargets16c.push(ext);
    }

    // 10 bound arrows attached to frame children (5 internal frame->frame, 5 frame->external)
    const boundArrows16c: Mutable<NonDeleted<ExcalidrawArrowElement>>[] = [];
    for (let a = 0; a < 10; a++) {
      const src = frameShapeChildren16c[a * 2];
      const dst =
        a < 5 ? frameShapeChildren16c[a * 2 + 1] : externalTargets16c[a];
      const arr = newArrowElement({
        type: "arrow",
        x: src.x + src.width,
        y: src.y + src.height / 2,
        width: dst.x - (src.x + src.width),
        height: dst.y - src.y,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(dst.x - (src.x + src.width), dst.y - src.y),
        ],
        endArrowhead: "arrow",
        elbowed: false,
        frameId: a < 5 ? bigDragFrame.id : null,
        seed: 185_700 + a,
        version: 1,
        versionNonce: ++nonce16c,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arr.id = `b16c-arr-${a}`;
      elements16c.push(arr);
      boundArrows16c.push(arr);
    }
    elements16c.push(bigDragFrame, ...externalTargets16c);

    // 150-element group (120 shapes + 15 bound-text pairs)
    const dragGroupId16c = "b16c-drag-group" as GroupId;
    const groupSelectedEls16c: NonDeletedExcalidrawElement[] = [];
    for (let i = 0; i < 120; i++) {
      const el = newElement({
        type: i % 2 === 0 ? "rectangle" : "ellipse",
        x: 100 + (i % 15) * 60,
        y: 1_050 + Math.floor(i / 15) * 50,
        width: 44,
        height: 32,
        groupIds: [dragGroupId16c],
        seed: 186_000 + i,
        version: 1,
        versionNonce: ++nonce16c,
        created: 1,
      }) as Mutable<NonDeletedExcalidrawElement>;
      el.id = `b16c-grp-${i}`;
      elements16c.push(el);
      groupSelectedEls16c.push(el);
    }
    for (let i = 0; i < 15; i++) {
      const bx = 100 + i * 74;
      const by = 1_500;
      const boxId = `b16c-gbox-${i}`;
      const txtId = `b16c-gtxt-${i}`;
      const box = newElement({
        type: "rectangle",
        x: bx,
        y: by,
        width: 62,
        height: 36,
        groupIds: [dragGroupId16c],
        boundElements: [{ id: txtId, type: "text" }],
        seed: 186_200 + i * 2,
        version: 1,
        versionNonce: ++nonce16c,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      box.id = boxId;
      const txt = newTextElement({
        x: bx + 6,
        y: by + 8,
        text: `G${i}`,
        originalText: `G${i}`,
        containerId: boxId,
        groupIds: [dragGroupId16c],
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 14,
        seed: 186_200 + i * 2 + 1,
        version: 1,
        versionNonce: ++nonce16c,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      txt.id = txtId;
      txt.width = 40;
      txt.height = 18;
      elements16c.push(box, txt);
      groupSelectedEls16c.push(box);
    }

    // 4,589 static background shapes = 5,000 total elements
    for (let i = 0; i < 4_589; i++) {
      const el = newElement({
        type: i % 2 === 0 ? "rectangle" : "diamond",
        x: 2_000 + (i % 70) * 60,
        y: 100 + Math.floor(i / 70) * 50,
        width: 40,
        height: 30,
        seed: 187_000 + i,
        version: 1,
        versionNonce: ++nonce16c,
        created: 1,
      }) as Mutable<NonDeletedExcalidrawElement>;
      el.id = `b16c-bg-${i}`;
      elements16c.push(el);
    }

    expect(elements16c.length).toBe(5_000);
    const ordered16c = syncInvalidIndices(elements16c);
    const scene16c = new Scene(ordered16c, { skipValidation: true });
    // Properly bind the 10 arrows to their source & destination shapes in scene16c
    const zoom16c = { value: 1 as NormalizedZoomValue };
    for (let a = 0; a < 10; a++) {
      const src = frameShapeChildren16c[a * 2];
      const dst =
        a < 5 ? frameShapeChildren16c[a * 2 + 1] : externalTargets16c[a];
      bindBindingElement(
        boundArrows16c[a],
        src,
        "orbit",
        "start",
        scene16c,
        zoom16c,
      );
      bindBindingElement(
        boundArrows16c[a],
        dst,
        "orbit",
        "end",
        scene16c,
        zoom16c,
      );
    }

    const selectedDragEls16c: NonDeletedExcalidrawElement[] = [
      bigDragFrame,
      ...groupSelectedEls16c,
    ];
    const pointerDown16c = createPointerDownState(scene16c);

    let dragCoordChecksum16c = 0;
    let dragTriggerUpdates16c = 0;

    const triggerSpy16c = vi.spyOn(scene16c, "triggerUpdate");
    let bench16c: ReturnType<typeof measureBenchmark>;
    try {
      bench16c = measureBenchmark(
        "16c. dragElements.ts dragSelectedElements (5,000 els: 250-child frame + 150-el group x 60 ticks)",
        1,
        3,
        () => {
          triggerSpy16c.mockClear();
          for (let tick = 1; tick <= 60; tick++) {
            dragSelectedElements(
              pointerDown16c,
              selectedDragEls16c,
              { x: tick * 3, y: tick * 2 },
              scene16c,
              { x: 0, y: 0 },
              null,
            );
          }

          let coordSum = 0;
          const allAfter = scene16c.getNonDeletedElements();
          for (let i = 0; i < allAfter.length; i++) {
            const el = allAfter[i];
            if (
              el.id === bigDragFrame.id ||
              el.frameId === bigDragFrame.id ||
              el.groupIds.includes(dragGroupId16c) ||
              el.id.startsWith("b16c-arr-")
            ) {
              coordSum += Math.round((el.x * 1.13 + el.y * 2.27) * 1e2) / 1e2;
              if (el.type === "arrow") {
                const lastPt = el.points[el.points.length - 1];
                coordSum +=
                  Math.round((lastPt[0] * 0.31 + lastPt[1] * 0.47) * 1e2) / 1e2;
              }
            }
          }
          dragCoordChecksum16c = coordSum;
          dragTriggerUpdates16c = triggerSpy16c.mock.calls.length;
        },
      );
    } finally {
      triggerSpy16c.mockRestore();
    }

    expect(bench16a.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench16b.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench16c.medianMs).toBeGreaterThanOrEqual(0);

    expect(hoverHits16a).toBeGreaterThan(0);
    expect(bindingHits16a).toBeGreaterThan(0);
    expect(hitHash16a).not.toBe(0);

    expect(marqueeMatches16b).toBeGreaterThan(0);
    expect(marqueeHash16b).not.toBe(0);

    // Strictly 1 scene.triggerUpdate() per drag tick (60 ticks = 60 triggerUpdate calls)
    expect(dragTriggerUpdates16c).toBe(60);
    expect(Number.isFinite(dragCoordChecksum16c)).toBe(true);
    expect(dragCoordChecksum16c).not.toBe(0);

    console.info(
      `[BENCH-DETAIL] Perf Shot #8 Baseline: 16a(hoverHits=${hoverHits16a}, bindingHits=${bindingHits16a}, hitHash=${hitHash16a}), 16b(matches=${marqueeMatches16b}, marqueeHash=${marqueeHash16b}), 16c(triggerUpdates=${dragTriggerUpdates16c}, coordChecksum=${dragCoordChecksum16c.toFixed(
        2,
      )})`,
    );
  }, 30_000);

  it("Bench #17: Undo/Redo ElementsDelta, Scene/StoreSnapshot 10k Commits & FractionalIndex Fast Paths (10,000 els)", () => {
    const N_ELEMENTS = 10_000;
    const rand17 = createMulberry32(90_901);
    const hashStrStep = (h: number, s: string): number => {
      let acc = h;
      for (let i = 0; i < s.length; i++) {
        acc = (Math.imul(acc, 31) + s.charCodeAt(i)) >>> 0;
      }
      return acc;
    };

    const rawElements17: ExcalidrawElement[] = [];
    let nonce17 = 900_000;

    // 40 Frames (4 deleted tombstones)
    for (let i = 0; i < 40; i++) {
      const frame = newFrameElement({
        x: (i % 8) * 900,
        y: Math.floor(i / 8) * 700,
        width: 800,
        height: 600,
        name: `Frame-${i}`,
        seed: 901_000 + i,
        version: 1,
        versionNonce: ++nonce17,
        created: 1,
      }) as Mutable<ExcalidrawFrameElement>;
      frame.id = `b17-frame-${i}`;
      if (i >= 36) {
        frame.isDeleted = true;
      }
      rawElements17.push(frame);
    }

    // 10 Iframes (2 deleted tombstones)
    for (let i = 0; i < 10; i++) {
      const iframe = newIframeElement({
        type: "iframe",
        x: 50 + i * 320,
        y: 3_800,
        width: 280,
        height: 180,
        seed: 901_200 + i,
        version: 1,
        versionNonce: ++nonce17,
        created: 1,
      }) as Mutable<ExcalidrawElement>;
      iframe.id = `b17-iframe-${i}`;
      if (i >= 8) {
        iframe.isDeleted = true;
      }
      rawElements17.push(iframe);
    }

    // 10 Container + BoundText + BoundArrow triplets (30 elements) for realistic Undo/Redo & #93
    const cboxes17: Mutable<NonDeleted<ExcalidrawRectangleElement>>[] = [];
    const ctexts17: Mutable<NonDeleted<ExcalidrawTextElement>>[] = [];
    const carrows17: Mutable<NonDeleted<ExcalidrawArrowElement>>[] = [];
    for (let k = 0; k < 10; k++) {
      const bx = 200 + k * 340;
      const by = 200;
      const box = newElement({
        type: "rectangle",
        x: bx,
        y: by,
        width: 120,
        height: 60,
        seed: 902_000 + k,
        version: 1,
        versionNonce: ++nonce17,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      box.id = `b17-cbox-${k}`;

      const txt = newTextElement({
        x: bx + 10,
        y: by + 16,
        text: `Node ${k}`,
        fontSize: 20,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        containerId: box.id,
        seed: 902_100 + k,
        version: 1,
        versionNonce: ++nonce17,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      txt.id = `b17-ctext-${k}`;

      const arr = newArrowElement({
        type: "arrow",
        x: bx + 60,
        y: by + 60,
        width: 0,
        height: 160,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 160)],
        endArrowhead: "arrow",
        elbowed: false,
        seed: 902_200 + k,
        version: 1,
        versionNonce: ++nonce17,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arr.id = `b17-carr-${k}`;

      box.boundElements = [{ id: txt.id, type: "text" }];

      cboxes17.push(box);
      ctexts17.push(txt);
      carrows17.push(arr);
      rawElements17.push(box, txt, arr);
    }

    // Fill remaining elements to exact 10,000 (with ~5% deleted tombstones)
    const remaining17 = N_ELEMENTS - rawElements17.length;
    for (let i = 0; i < remaining17; i++) {
      const col = i % 100;
      const row = Math.floor(i / 100);
      const rect = newElement({
        type: "rectangle",
        x: col * 130 + Math.floor(rand17() * 20),
        y: 600 + row * 95 + Math.floor(rand17() * 15),
        width: 90,
        height: 55,
        strokeColor: STROKE_COLORS[i % STROKE_COLORS.length],
        backgroundColor: BACKGROUND_COLORS[i % BACKGROUND_COLORS.length],
        seed: 910_000 + i,
        version: 1,
        versionNonce: ++nonce17,
        created: 1,
      }) as Mutable<ExcalidrawElement>;
      rect.id = `b17-rect-${i}`;
      if (i % 20 === 19) {
        rect.isDeleted = true;
      }
      rawElements17.push(rect);
    }

    expect(rawElements17.length).toBe(N_ELEMENTS);

    // Wire bindings & bound-text layout on a setup scene before freezing base snapshot
    const setupOrdered17 = syncInvalidIndices(rawElements17);
    const setupScene17 = new Scene(setupOrdered17, { skipValidation: true });
    const zoom17 = { value: 1 as NormalizedZoomValue };
    for (let k = 0; k < 10; k++) {
      redrawTextBoundingBox(
        ctexts17[k] as ExcalidrawTextElementWithContainer,
        cboxes17[k],
        setupScene17,
      );
      bindBindingElement(
        carrows17[k],
        cboxes17[k],
        "orbit",
        "start",
        setupScene17,
        zoom17,
      );
    }

    const baseElements17 = setupScene17.getElementsIncludingDeleted();
    expect(() =>
      validateFractionalIndices(baseElements17, {
        shouldThrow: true,
        includeBoundTextValidation: true,
        ignoreLogs: true,
      }),
    ).not.toThrow();
    const baseMap17 = arrayToMap(baseElements17) as SceneElementsMap;

    // -------------------------------------------------------------------------
    // 17a. delta.ts — 10k-el 1-el Undo/Redo applyTo (plain move, #93 bound-text/arrow, conflict delete/restore)
    // -------------------------------------------------------------------------
    const plainTargetId17 = "b17-rect-500";
    const plainTargetBase17 = baseMap17.get(plainTargetId17)!;
    const mapAfterPlainMove17 = new Map(baseMap17) as SceneElementsMap;
    mapAfterPlainMove17.set(
      plainTargetId17,
      newElementWith(plainTargetBase17, {
        x: plainTargetBase17.x + 45,
        y: plainTargetBase17.y - 30,
      }),
    );
    const fwdPlainDelta17 = ElementsDelta.calculate(
      baseMap17,
      mapAfterPlainMove17,
    );
    const invPlainDelta17 = fwdPlainDelta17.inverse();

    const textTargetId17 = "b17-ctext-0";
    const boxTargetId17 = "b17-cbox-0";
    const arrTargetId17 = "b17-carr-0";
    const textTargetBase17 = baseMap17.get(
      textTargetId17,
    )! as OrderedExcalidrawElement & ExcalidrawTextElement;
    const expandedLabel17 =
      "Node 0 expanded\nSecond line of label\nThird line of label\nFourth line of label\nFifth line of label";
    const mapAfterTextEdit17 = new Map(baseMap17) as SceneElementsMap;
    mapAfterTextEdit17.set(
      textTargetId17,
      newElementWith(textTargetBase17, {
        text: expandedLabel17,
        originalText: expandedLabel17,
      }),
    );
    const fwdTextDelta17 = ElementsDelta.calculate(
      baseMap17,
      mapAfterTextEdit17,
    );
    const [afterTextApplyRef17] = fwdTextDelta17.applyTo(baseMap17);
    const invTextDelta17 = ElementsDelta.calculate(
      afterTextApplyRef17,
      baseMap17,
    );

    const delBoxId17 = "b17-cbox-1";
    const delArrId17 = "b17-carr-1";
    const delBoxBase17 = baseMap17.get(delBoxId17)!;
    const mapAfterDeleteBox17 = new Map(baseMap17) as SceneElementsMap;
    mapAfterDeleteBox17.set(
      delBoxId17,
      newElementWith(delBoxBase17, { isDeleted: true }),
    );
    // Keep an immutable inverse template so each cycle clones a fresh un-squashed forward delta
    // (resolveConflicts squashes affected unbindings into `this` on applyTo, just like History).
    const deleteInvTemplate17 = ElementsDelta.calculate(
      baseMap17,
      mapAfterDeleteBox17,
    ).inverse();

    let visibleCount17a = 0;
    let deltaChecksum17a = 0;
    let textResizedHeight17a = 0;
    let arrowShifted17a = false;
    let unboundOnDelete17a = false;
    let reboundOnRestore17a = false;

    const trackedIds17a = [
      plainTargetId17,
      textTargetId17,
      boxTargetId17,
      arrTargetId17,
      delBoxId17,
      delArrId17,
    ] as const;

    const bench17a = measureBenchmark(
      "17a. delta.ts ElementsDelta.applyTo 10k-el 1-el Undo/Redo (plain + #93 text/arrow + conflict x 18)",
      1,
      3,
      () => {
        let visCount = 0;
        let checksum = 2166136261;
        let lastResizedHeight = 0;
        let lastArrowShifted = false;
        let lastUnbound = false;
        let lastRebound = false;

        const baseArr0 = baseMap17.get(
          arrTargetId17,
        )! as ExcalidrawArrowElement;

        for (let cycle = 0; cycle < 3; cycle++) {
          // Op 0: plain 1-el move forward + undo
          const [m1, v1] = fwdPlainDelta17.applyTo(baseMap17);
          const [m2, v2] = invPlainDelta17.applyTo(m1);
          if (v1) {
            visCount++;
          }
          if (v2) {
            visCount++;
          }

          // Op 1: #93 bound-text edit resizing container & redrawing bound arrow + undo
          const [t1, v3] = fwdTextDelta17.applyTo(m2);
          const resizedBox = t1.get(boxTargetId17)!;
          const redrawnArr = t1.get(arrTargetId17)! as ExcalidrawArrowElement;
          lastResizedHeight = resizedBox.height;
          lastArrowShifted =
            Math.abs(redrawnArr.y - baseArr0.y) > 1 ||
            Math.abs(redrawnArr.points[0][1] - baseArr0.points[0][1]) > 1 ||
            Math.abs(redrawnArr.points[1][1] - baseArr0.points[1][1]) > 1;
          const [t2, v4] = invTextDelta17.applyTo(t1);
          if (v3) {
            visCount++;
          }
          if (v4) {
            visCount++;
          }

          // Op 2: container delete + restore triggering fresh resolveConflicts unbind/rebind
          const freshFwdDeleteDelta = deleteInvTemplate17.inverse();
          const [d1, v5] = freshFwdDeleteDelta.applyTo(t2);
          const delArrAfter = d1.get(delArrId17)! as ExcalidrawArrowElement;
          lastUnbound = delArrAfter.startBinding === null;
          const [d2, v6] = freshFwdDeleteDelta.inverse().applyTo(d1);
          const restArrAfter = d2.get(delArrId17)! as ExcalidrawArrowElement;
          lastRebound = restArrAfter.startBinding?.elementId === delBoxId17;
          if (v5) {
            visCount++;
          }
          if (v6) {
            visCount++;
          }

          for (const stateMap of [m1, m2, t1, t2, d1, d2]) {
            for (let j = 0; j < trackedIds17a.length; j++) {
              const el = stateMap.get(trackedIds17a[j])!;
              checksum = hashStrStep(checksum, el.id);
              checksum =
                (Math.imul(checksum, 31) +
                  (el.isDeleted ? 1 : 0) +
                  Math.round(el.x * 10) +
                  Math.round(el.y * 10) +
                  Math.round(el.width * 10) +
                  Math.round(el.height * 10) +
                  (el.boundElements?.length ?? 0)) >>>
                0;
              if (el.type === "arrow") {
                const pEnd = el.points[el.points.length - 1];
                checksum =
                  (Math.imul(checksum, 31) +
                    Math.round(pEnd[0] * 10) +
                    Math.round(pEnd[1] * 10) +
                    (el.startBinding ? 1 : 0)) >>>
                  0;
              }
            }
          }
        }

        visibleCount17a = visCount;
        deltaChecksum17a = checksum;
        textResizedHeight17a = lastResizedHeight;
        arrowShifted17a = lastArrowShifted;
        unboundOnDelete17a = lastUnbound;
        reboundOnRestore17a = lastRebound;
      },
    );

    // -------------------------------------------------------------------------
    // 17b1. Scene.ts — 10k-el replaceAllElements x 20 ticks (valid indices, fresh nonDeletedElementsMap identity)
    // -------------------------------------------------------------------------
    const scene17b = new Scene();
    let uniqueMapRefs17b1 = 0;
    let sceneCountsHash17b1 = 0;

    const bench17b1 = measureBenchmark(
      "17b1. Scene.ts replaceAllElements (10,000 els valid indices x 20 ticks)",
      1,
      3,
      () => {
        let prevNonDeletedMap = scene17b.getNonDeletedElementsMap();
        let freshCount = 0;
        let h = 5381;
        for (let tick = 0; tick < 20; tick++) {
          scene17b.replaceAllElements(baseElements17, {
            skipValidation: true,
          });
          const nextNonDeletedMap = scene17b.getNonDeletedElementsMap();
          if (nextNonDeletedMap !== prevNonDeletedMap) {
            freshCount++;
          }
          prevNonDeletedMap = nextNonDeletedMap;
          h =
            (Math.imul(h, 31) +
              nextNonDeletedMap.size +
              scene17b.getNonDeletedFramesLikes().length * 7 +
              scene17b.getNonDeletedIframeLikes().length * 13) >>>
            0;
        }
        uniqueMapRefs17b1 = freshCount;
        sceneCountsHash17b1 = h;
      },
    );

    // -------------------------------------------------------------------------
    // 17b2. store.ts — 10k-el StoreSnapshot.maybeClone + StoreChange.create x 20 commits
    //       (14 no-deletion 1-el updates [IMMEDIATELY + NEVER same-version] + 6 hard-delete/reinsert commits)
    // -------------------------------------------------------------------------
    const appState17b2 = getDefaultAppState();
    const storeTicks17b2: ReadonlyArray<{
      action:
        | typeof CaptureUpdateAction.IMMEDIATELY
        | typeof CaptureUpdateAction.NEVER;
      nextMap: SceneElementsMap;
    }> = (() => {
      const ticks: Array<{
        action:
          | typeof CaptureUpdateAction.IMMEDIATELY
          | typeof CaptureUpdateAction.NEVER;
        nextMap: SceneElementsMap;
      }> = [];
      let rollingMap = new Map(baseMap17) as SceneElementsMap;
      const removedPool: OrderedExcalidrawElement[] = [];

      for (let t = 0; t < 20; t++) {
        const nextMap = new Map(rollingMap) as SceneElementsMap;
        if (t < 7) {
          // 7 no-deletion IMMEDIATELY 1-el version bumps
          const targetId = `b17-rect-${100 + t}`;
          const prev = nextMap.get(targetId)!;
          nextMap.set(
            targetId,
            newElementWith(prev, {
              x: prev.x + 12,
              y: prev.y + 8,
            }),
          );
          ticks.push({
            action: CaptureUpdateAction.IMMEDIATELY,
            nextMap,
          });
        } else if (t < 14) {
          // 7 no-deletion NEVER same-version field changes (#54 hasSameVersionElementChange)
          const targetId = `b17-rect-${200 + t}`;
          const prev = nextMap.get(targetId)!;
          nextMap.set(targetId, {
            ...prev,
            angle: (prev.angle + 0.15) as Radians,
          });
          ticks.push({
            action: CaptureUpdateAction.NEVER,
            nextMap,
          });
        } else if (t < 17) {
          // 3 hard-deletion commits (key removed from nextElements -> tombstone in changedElements)
          const targetId = `b17-rect-${300 + t}`;
          const removed = nextMap.get(targetId)!;
          removedPool.push(removed);
          nextMap.delete(targetId);
          ticks.push({
            action: CaptureUpdateAction.IMMEDIATELY,
            nextMap,
          });
        } else {
          // 3 re-insertions back to 10k (version + 2 so it strictly exceeds the deletion tombstone's version + 1)
          const restored = removedPool[t - 17];
          nextMap.set(
            restored.id,
            newElementWith(
              { ...restored, version: restored.version + 1 },
              {
                isDeleted: false,
                x: restored.x + 5,
              },
            ),
          );
          ticks.push({
            action: CaptureUpdateAction.IMMEDIATELY,
            nextMap,
          });
        }
        rollingMap = nextMap;
      }
      return ticks;
    })();

    let storeChangedTotal17b2 = 0;
    let storeChecksum17b2 = 0;

    const bench17b2 = measureBenchmark(
      "17b2. store.ts StoreSnapshot.maybeClone + StoreChange.create (10,000 els: 14 no-del + 6 del/reinsert)",
      1,
      3,
      () => {
        let snap = StoreSnapshot.create(baseMap17, appState17b2);
        let totalChanged = 0;
        let checksum = 2166136261;

        for (let t = 0; t < storeTicks17b2.length; t++) {
          const tick = storeTicks17b2[t];
          const nextSnap = snap.maybeClone(
            tick.action,
            tick.nextMap,
            appState17b2,
          );
          const change = StoreChange.create(snap, nextSnap);
          const changedIds = Object.keys(change.elements).sort();
          totalChanged += changedIds.length;
          for (let i = 0; i < changedIds.length; i++) {
            const id = changedIds[i];
            const el = change.elements[id];
            checksum = hashStrStep(checksum, id);
            checksum =
              (Math.imul(checksum, 31) +
                (el.isDeleted ? 1 : 0) +
                Math.round(el.x * 10) +
                Math.round(el.angle * 100)) >>>
              0;
          }
          snap = nextSnap;
        }

        storeChangedTotal17b2 = totalChanged;
        storeChecksum17b2 = checksum;
      },
    );

    // -------------------------------------------------------------------------
    // 17c1. fractionalIndex.ts — 10k-el valid-order fast path (syncInvalidIndices + Deterministic x 10 each)
    // -------------------------------------------------------------------------
    let validZeroBumps17c1 = true;
    let validDeterministicRefs17c1 = true;
    let validIndexHash17c1 = 0;

    const bench17c1 = measureBenchmark(
      "17c1. fractionalIndex.ts valid-order fast path (10,000 els: syncInvalidIndices x10 + Deterministic x10)",
      1,
      3,
      () => {
        let zeroBumps = true;
        let sameRefs = true;
        let h = 5381;

        for (let i = 0; i < 10; i++) {
          const synced = syncInvalidIndices(baseElements17);
          if (
            synced[0].version !== baseElements17[0].version ||
            synced[N_ELEMENTS - 1].version !==
              baseElements17[N_ELEMENTS - 1].version
          ) {
            zeroBumps = false;
          }
          h = hashStrStep(h, synced[i * 997].index);
        }

        for (let i = 0; i < 10; i++) {
          const det = syncInvalidIndicesDeterministic(baseElements17);
          if (
            det[0] !== baseElements17[0] ||
            det[N_ELEMENTS - 1] !== baseElements17[N_ELEMENTS - 1]
          ) {
            sameRefs = false;
          }
          h = hashStrStep(h, det[i * 991].index);
        }

        validZeroBumps17c1 = zeroBumps;
        validDeterministicRefs17c1 = sameRefs;
        validIndexHash17c1 = h;
      },
    );

    // -------------------------------------------------------------------------
    // 17c2. fractionalIndex.ts — 10k-el syncMovedIndices batch move (25 moved els x 15 calls)
    // -------------------------------------------------------------------------
    // Build a deterministic reordered 10,000-el template where 25 elements (5 contiguous + 20 scattered)
    // moved to new positions, while the remaining 9,975 stay strictly ascending.
    const movedSourceIndices17c2 = new Set<number>([
      4000, 4001, 4002, 4003, 4004,
    ]);
    for (let k = 0; k < 20; k++) {
      movedSourceIndices17c2.add(250 + k * 420);
    }
    const stationary17c2: OrderedExcalidrawElement[] = [];
    const movedOrig17c2: OrderedExcalidrawElement[] = [];
    for (let i = 0; i < baseElements17.length; i++) {
      if (movedSourceIndices17c2.has(i)) {
        movedOrig17c2.push(baseElements17[i]);
      } else {
        stationary17c2.push(baseElements17[i]);
      }
    }
    const movedTemplate17c2: OrderedExcalidrawElement[] = [];
    const movedTargetSlots17c2: Array<{
      slotIndex: number;
      templateEl: OrderedExcalidrawElement;
    }> = [];
    let movedCursor17c2 = 0;
    for (let i = 0; i < stationary17c2.length; i++) {
      movedTemplate17c2.push(stationary17c2[i]);
      if (i === 5200) {
        // Insert 5 contiguous moved elements
        for (let c = 0; c < 5; c++) {
          const el = movedOrig17c2[movedCursor17c2++];
          movedTargetSlots17c2.push({
            slotIndex: movedTemplate17c2.length,
            templateEl: el,
          });
          movedTemplate17c2.push(el);
        }
      } else if (
        movedCursor17c2 < movedOrig17c2.length &&
        i > 600 &&
        i % 410 === 0
      ) {
        const el = movedOrig17c2[movedCursor17c2++];
        movedTargetSlots17c2.push({
          slotIndex: movedTemplate17c2.length,
          templateEl: el,
        });
        movedTemplate17c2.push(el);
      }
    }
    while (movedCursor17c2 < movedOrig17c2.length) {
      const el = movedOrig17c2[movedCursor17c2++];
      movedTargetSlots17c2.push({
        slotIndex: movedTemplate17c2.length,
        templateEl: el,
      });
      movedTemplate17c2.push(el);
    }
    expect(movedTemplate17c2.length).toBe(N_ELEMENTS);
    expect(movedTargetSlots17c2.length).toBe(25);

    let movedIndexHash17c2 = 0;
    let movedValidAll17c2 = true;

    const bench17c2 = measureBenchmark(
      "17c2. fractionalIndex.ts syncMovedIndices (10,000 els, 25 moved els x 15 calls)",
      1,
      3,
      () => {
        let h = 2166136261;
        let allValid = true;
        for (let iter = 0; iter < 15; iter++) {
          const workArr = movedTemplate17c2.slice();
          const movedMap = new Map<string, OrderedExcalidrawElement>();
          for (let j = 0; j < movedTargetSlots17c2.length; j++) {
            const { slotIndex, templateEl } = movedTargetSlots17c2[j];
            const freshClone: OrderedExcalidrawElement = { ...templateEl };
            workArr[slotIndex] = freshClone;
            movedMap.set(freshClone.id, freshClone);
          }

          const synced = syncMovedIndices(workArr, movedMap);
          for (let j = 0; j < movedTargetSlots17c2.length; j++) {
            const { slotIndex } = movedTargetSlots17c2[j];
            const el = synced[slotIndex];
            h = hashStrStep(h, el.index);
            if (slotIndex > 0 && !(synced[slotIndex - 1].index < el.index)) {
              allValid = false;
            }
            if (
              slotIndex + 1 < synced.length &&
              !(el.index < synced[slotIndex + 1].index)
            ) {
              allValid = false;
            }
          }
        }
        movedIndexHash17c2 = h;
        movedValidAll17c2 = allValid;
      },
    );

    expect(bench17a.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench17b1.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench17b2.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench17c1.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench17c2.medianMs).toBeGreaterThanOrEqual(0);

    expect(visibleCount17a).toBe(18);
    expect(textResizedHeight17a).toBeGreaterThan(60);
    expect(arrowShifted17a).toBe(true);
    expect(unboundOnDelete17a).toBe(true);
    expect(reboundOnRestore17a).toBe(true);
    expect(deltaChecksum17a).not.toBe(0);

    expect(uniqueMapRefs17b1).toBe(20);
    expect(sceneCountsHash17b1).not.toBe(0);

    // 7 IMMEDIATELY + 7 NEVER + (1+2+3) hard-deletes + (3+2+1) re-insertions while remaining deleted keys stay absent = 26
    expect(storeChangedTotal17b2).toBe(26);
    expect(storeChecksum17b2).not.toBe(0);

    expect(validZeroBumps17c1).toBe(true);
    expect(validDeterministicRefs17c1).toBe(true);
    expect(validIndexHash17c1).not.toBe(0);

    expect(movedValidAll17c2).toBe(true);
    expect(movedIndexHash17c2).not.toBe(0);

    console.info(
      `[BENCH-DETAIL] Perf Shot #9 Baseline: 17a(vis=${visibleCount17a}, h=${textResizedHeight17a.toFixed(
        1,
      )}, checksum=${deltaChecksum17a}), 17b1(freshMaps=${uniqueMapRefs17b1}, hash=${sceneCountsHash17b1}), 17b2(changed=${storeChangedTotal17b2}, checksum=${storeChecksum17b2}), 17c1(hash=${validIndexHash17c1}), 17c2(movedHash=${movedIndexHash17c2})`,
    );
  }, 30_000);

  it("Bench #18: 60Hz Multi-Resize/Rotate (resizeElements.ts) & Elbow Arrow Drag/Routing (elbowArrow.ts)", () => {
    const hashNum18 = (h: number, v: number): number =>
      (Math.imul(h, 31) + Math.round(v * 100)) >>> 0;

    // -------------------------------------------------------------------------
    // 18a. resizeElements.ts — 60Hz multi-resize of 1,000 selected elements
    //      (200 labeled arrows + 200 bound texts + 600 shapes, plus 40 external
    //      bound arrows on a 2,500-el scene) x 40 pointermove ticks
    // -------------------------------------------------------------------------
    const sceneEls18a: ExcalidrawElement[] = [];
    const selected18a: NonDeletedExcalidrawElement[] = [];
    const externalArrows18a: ExcalidrawArrowElement[] = [];

    // 600 selected shapes (rects / ellipses / diamonds)
    for (let i = 0; i < 600; i++) {
      const col = i % 30;
      const row = Math.floor(i / 30);
      const shape = newElement({
        type: i % 3 === 0 ? "rectangle" : i % 3 === 1 ? "ellipse" : "diamond",
        x: col * 110,
        y: row * 90,
        width: 80,
        height: 55,
        seed: 180_000 + i,
      }) as Mutable<ExcalidrawElement>;
      shape.id = `b18a-shape-${i}`;
      sceneEls18a.push(shape);
      selected18a.push(shape as NonDeletedExcalidrawElement);
    }

    // 200 selected labeled arrows + 200 bound texts (hits O(B^2) spread in BEFORE)
    for (let i = 0; i < 200; i++) {
      const x = (i % 20) * 140 + 20;
      const y = Math.floor(i / 20) * 120 + 20;
      const arrowId = `b18a-arrow-${i}`;
      const labelId = `b18a-label-${i}`;
      const arrow = newArrowElement({
        type: "arrow",
        x,
        y,
        width: 100,
        height: 40,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(50, 20),
          pointFrom<LocalPoint>(100, 40),
        ],
        boundElements: [{ id: labelId, type: "text" }],
        seed: 181_000 + i,
      }) as Mutable<ExcalidrawArrowElement>;
      arrow.id = arrowId;

      const label = newTextElement({
        x: x + 35,
        y: y + 12,
        text: `L${i}`,
        originalText: `L${i}`,
        fontSize: 16,
        containerId: arrowId,
        seed: 182_000 + i,
      }) as Mutable<ExcalidrawTextElement>;
      label.id = labelId;

      sceneEls18a.push(arrow, label);
      selected18a.push(
        arrow as NonDeletedExcalidrawElement,
        label as NonDeletedExcalidrawElement,
      );
    }

    // 40 unselected external arrows bound to first 40 selected shapes
    for (let i = 0; i < 40; i++) {
      const target = sceneEls18a[i] as Mutable<ExcalidrawElement>;
      const extId = `b18a-ext-arrow-${i}`;
      target.boundElements = [{ id: extId, type: "arrow" }];
      const extArrow = newArrowElement({
        type: "arrow",
        x: target.x - 90,
        y: target.y + 25,
        width: 85,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(85, 0)],
        seed: 183_000 + i,
      }) as Mutable<ExcalidrawArrowElement>;
      extArrow.id = extId;
      extArrow.endBinding = {
        elementId: target.id,
        fixedPoint: [0, 0.5],
        mode: "orbit",
      };
      sceneEls18a.push(extArrow);
      externalArrows18a.push(extArrow);
    }

    // 1,460 background unselected elements to total 2,500 elements
    for (let i = 0; i < 1_460; i++) {
      const bg = newElement({
        type: "rectangle",
        x: 4_000 + (i % 40) * 90,
        y: Math.floor(i / 40) * 70,
        width: 60,
        height: 40,
        seed: 184_000 + i,
      }) as Mutable<ExcalidrawElement>;
      bg.id = `b18a-bg-${i}`;
      sceneEls18a.push(bg);
    }

    const synced18a = syncInvalidIndices(sceneEls18a);
    const baseSnapshots18a = synced18a.map((el) => ({
      ...el,
      ...("points" in el && Array.isArray(el.points)
        ? { points: el.points.map((p) => pointFrom<LocalPoint>(p[0], p[1])) }
        : {}),
      boundElements: el.boundElements
        ? el.boundElements.map((b) => ({ ...b }))
        : null,
    }));

    let triggerUpdates18a = 0;
    let resizeChecksum18a = 0;

    const bench18a = measureBenchmark(
      "18a. resizeElements.ts 60Hz multi-resize (1,000 selected incl. 200 labeled arrows x 40 ticks)",
      1,
      3,
      () => {
        const workEls = baseSnapshots18a.map((el) => ({
          ...el,
          ...("points" in el && Array.isArray(el.points)
            ? {
                points: el.points.map((p) => pointFrom<LocalPoint>(p[0], p[1])),
              }
            : {}),
          boundElements: el.boundElements
            ? el.boundElements.map((b) => ({ ...b }))
            : null,
        })) as unknown as OrderedExcalidrawElement[];
        const scene = new Scene();
        scene.replaceAllElements(workEls);

        let updates = 0;
        const unsub = scene.onUpdate(() => {
          updates++;
        });

        const liveMap = scene.getNonDeletedElementsMap();
        const selLive: NonDeletedExcalidrawElement[] = [];
        const origMap = new Map<string, NonDeletedExcalidrawElement>();
        for (let i = 0; i < selected18a.length; i++) {
          const el = liveMap.get(selected18a[i].id)!;
          selLive.push(el);
          origMap.set(el.id, {
            ...el,
            ...("points" in el && Array.isArray(el.points)
              ? {
                  points: el.points.map((p) =>
                    pointFrom<LocalPoint>(p[0], p[1]),
                  ),
                }
              : {}),
          } as NonDeletedExcalidrawElement);
        }

        for (let tick = 1; tick <= 40; tick++) {
          transformElements(
            origMap,
            "se",
            selLive,
            scene,
            false,
            false,
            false,
            3_300 + tick * 15,
            1_800 + tick * 10,
            0,
            0,
          );
        }
        // Also exercise direct resizeMultipleElements (without originalBoundingBox)
        resizeMultipleElements(
          selLive,
          scene.getNonDeletedElementsMap(),
          "se",
          scene,
          origMap,
          { nextWidth: 3_600, nextHeight: 2_000 },
        );

        unsub();

        let h = 2166136261;
        for (let i = 0; i < selLive.length; i += 7) {
          const el = selLive[i];
          h = hashNum18(h, el.x);
          h = hashNum18(h, el.y);
          h = hashNum18(h, el.width);
          h = hashNum18(h, el.height);
        }
        for (let i = 0; i < externalArrows18a.length; i++) {
          const ext = liveMap.get(externalArrows18a[i].id)!;
          h = hashNum18(h, ext.x);
          h = hashNum18(h, ext.y);
          h = hashNum18(h, ext.width);
        }

        triggerUpdates18a = updates;
        resizeChecksum18a = h;
      },
    );

    // -------------------------------------------------------------------------
    // 18b. resizeElements.ts — 60Hz multi-rotate of 1,000 selected shapes +
    //      80 bound texts + 40 external bound arrows x 40 ticks
    // -------------------------------------------------------------------------
    const sceneEls18b: ExcalidrawElement[] = [];
    const selectedIds18b: string[] = [];
    const extIds18b: string[] = [];

    for (let i = 0; i < 1_000; i++) {
      const col = i % 40;
      const row = Math.floor(i / 40);
      const id = `b18b-shape-${i}`;
      const shape = newElement({
        type: i % 2 === 0 ? "rectangle" : "ellipse",
        x: col * 90,
        y: row * 70,
        width: 65,
        height: 45,
        seed: 185_000 + i,
      }) as Mutable<ExcalidrawElement>;
      shape.id = id;
      sceneEls18b.push(shape);
      selectedIds18b.push(id);

      if (i < 80) {
        const textId = `b18b-txt-${i}`;
        shape.boundElements = [{ id: textId, type: "text" }];
        const txt = newTextElement({
          x: shape.x + 10,
          y: shape.y + 10,
          text: `R${i}`,
          originalText: `R${i}`,
          fontSize: 14,
          containerId: id,
          seed: 186_000 + i,
        }) as Mutable<ExcalidrawTextElement>;
        txt.id = textId;
        sceneEls18b.push(txt);
      } else if (i < 120) {
        const extId = `b18b-ext-${i}`;
        shape.boundElements = [{ id: extId, type: "arrow" }];
        const extArrow = newArrowElement({
          type: "arrow",
          x: shape.x - 80,
          y: shape.y + 20,
          width: 75,
          height: 0,
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(75, 0)],
          seed: 187_000 + i,
        }) as Mutable<ExcalidrawArrowElement>;
        extArrow.id = extId;
        extArrow.endBinding = {
          elementId: id,
          fixedPoint: [0, 0.5],
          mode: "orbit",
        };
        sceneEls18b.push(extArrow);
        extIds18b.push(extId);
      }
    }

    const synced18b = syncInvalidIndices(sceneEls18b);
    const baseSnapshots18b = synced18b.map((el) => ({
      ...el,
      ...("points" in el && Array.isArray(el.points)
        ? { points: el.points.map((p) => pointFrom<LocalPoint>(p[0], p[1])) }
        : {}),
      boundElements: el.boundElements
        ? el.boundElements.map((b) => ({ ...b }))
        : null,
    }));

    let triggerUpdates18b = 0;
    let rotateChecksum18b = 0;

    const bench18b = measureBenchmark(
      "18b. resizeElements.ts 60Hz multi-rotate (1,000 selected + 80 bound texts + 40 ext arrows x 40 ticks)",
      1,
      3,
      () => {
        const workEls = baseSnapshots18b.map((el) => ({
          ...el,
          ...("points" in el && Array.isArray(el.points)
            ? {
                points: el.points.map((p) => pointFrom<LocalPoint>(p[0], p[1])),
              }
            : {}),
          boundElements: el.boundElements
            ? el.boundElements.map((b) => ({ ...b }))
            : null,
        })) as unknown as OrderedExcalidrawElement[];
        const scene = new Scene();
        scene.replaceAllElements(workEls);

        let updates = 0;
        const unsub = scene.onUpdate(() => {
          updates++;
        });

        const liveMap = scene.getNonDeletedElementsMap();
        const selLive: NonDeletedExcalidrawElement[] = [];
        const origMap = new Map<string, NonDeletedExcalidrawElement>();
        for (let i = 0; i < selectedIds18b.length; i++) {
          const el = liveMap.get(selectedIds18b[i])!;
          selLive.push(el);
          origMap.set(el.id, { ...el });
        }

        const cx = 1_800;
        const cy = 900;
        for (let tick = 1; tick <= 40; tick++) {
          const theta = (tick / 40) * Math.PI * 1.5;
          transformElements(
            origMap,
            "rotation",
            selLive,
            scene,
            false,
            false,
            false,
            cx + Math.cos(theta) * 500,
            cy + Math.sin(theta) * 500,
            cx,
            cy,
          );
        }

        unsub();

        let h = 2166136261;
        for (let i = 0; i < selLive.length; i += 9) {
          const el = selLive[i];
          h = hashNum18(h, el.x);
          h = hashNum18(h, el.y);
          h = hashNum18(h, el.angle);
        }
        for (let i = 0; i < extIds18b.length; i++) {
          const ext = liveMap.get(extIds18b[i])!;
          h = hashNum18(h, ext.x);
          h = hashNum18(h, ext.y);
        }

        triggerUpdates18b = updates;
        rotateChecksum18b = h;
      },
    );

    // -------------------------------------------------------------------------
    // 18c1 & 18c2. elbowArrow.ts — 5,000-element scene:
    //   18c1: 60Hz drag short-circuits (no-op + fixedSegments resize + renorm x 60)
    //   18c2: Batch bound elbow A* routing (50 bound elbow arrows x 8 moves = 400 routes)
    // -------------------------------------------------------------------------
    const sceneEls18c: ExcalidrawElement[] = [];
    const elbowPairs18c: {
      arrow: ExcalidrawElbowArrowElement;
      startBox: Mutable<ExcalidrawRectangleElement>;
      endBox: Mutable<ExcalidrawRectangleElement>;
    }[] = [];

    for (let i = 0; i < 50; i++) {
      const bx = (i % 10) * 500;
      const by = Math.floor(i / 10) * 400;
      const startId = `b18c-start-${i}`;
      const endId = `b18c-end-${i}`;
      const arrowId = `b18c-elbow-${i}`;

      const startBox = newElement({
        type: "rectangle",
        x: bx,
        y: by,
        width: 110,
        height: 70,
        angle: ((i % 4) * 0.15) as Radians,
        boundElements: [{ id: arrowId, type: "arrow" }],
        seed: 188_000 + i,
      }) as Mutable<ExcalidrawRectangleElement>;
      startBox.id = startId;

      const endBox = newElement({
        type: "rectangle",
        x: bx + 220 + (i % 3) * 40,
        y: by + 110 + (i % 5) * 25,
        width: 120,
        height: 75,
        angle: (((i + 1) % 3) * 0.2) as Radians,
        boundElements: [{ id: arrowId, type: "arrow" }],
        seed: 189_000 + i,
      }) as Mutable<ExcalidrawRectangleElement>;
      endBox.id = endId;

      const elbow = newArrowElement({
        type: "arrow",
        x: startBox.x + startBox.width,
        y: startBox.y + 35,
        width: 200,
        height: 120,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(100, 0),
          pointFrom<LocalPoint>(100, 120),
          pointFrom<LocalPoint>(200, 120),
        ],
        elbowed: true,
        roundness: null,
        startArrowhead: i % 2 === 0 ? "arrow" : null,
        endArrowhead: "arrow",
        seed: 190_000 + i,
      }) as Mutable<ExcalidrawElbowArrowElement>;
      elbow.id = arrowId;
      elbow.startBinding = {
        elementId: startId,
        fixedPoint: [1, 0.5],
        mode: "orbit",
      };
      elbow.endBinding = {
        elementId: endId,
        fixedPoint: [0, 0.5],
        mode: "orbit",
      };

      sceneEls18c.push(startBox, endBox, elbow);
      elbowPairs18c.push({ arrow: elbow, startBox, endBox });
    }

    // Pad scene to 5,000 elements
    for (let i = 0; i < 4_850; i++) {
      const pad = newElement({
        type: "rectangle",
        x: 6_000 + (i % 70) * 80,
        y: Math.floor(i / 70) * 65,
        width: 55,
        height: 40,
        seed: 191_000 + i,
      }) as Mutable<ExcalidrawElement>;
      pad.id = `b18c-pad-${i}`;
      sceneEls18c.push(pad);
    }

    const scene18c = new Scene();
    scene18c.replaceAllElements(syncInvalidIndices(sceneEls18c));
    const elementsMap18c = scene18c.getNonDeletedElementsMap();

    const fixedSegElbow18c: ExcalidrawElbowArrowElement = {
      ...elbowPairs18c[0].arrow,
      fixedSegments: [
        {
          index: 2,
          start: pointFrom<LocalPoint>(100, 0),
          end: pointFrom<LocalPoint>(100, 120),
        },
      ],
    };

    let shortCircuitChecksum18c1 = 0;
    const bench18c1 = measureBenchmark(
      "18c1. elbowArrow.ts 60Hz drag short-circuits on 5,000-el map (no-op + fixedSeg resize + renorm x 60)",
      1,
      3,
      () => {
        let h = 2166136261;
        for (let iter = 0; iter < 20; iter++) {
          // 1) No-op identical points during drag
          const baseArrow = elbowPairs18c[iter % 10].arrow;
          const noop = updateElbowArrowPoints(
            baseArrow,
            elementsMap18c,
            {
              points: baseArrow.points,
              startBinding: baseArrow.startBinding,
              endBinding: baseArrow.endBinding,
            },
            { isDragging: true, isBindingEnabled: true },
          );
          h = hashNum18(h, Object.keys(noop).length);

          // 2) Fixed-segment resize during drag
          const scaledPts: LocalPoint[] = [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(100 + iter * 2, 0),
            pointFrom<LocalPoint>(100 + iter * 2, 120 + iter),
            pointFrom<LocalPoint>(200 + iter * 4, 120 + iter),
          ];
          const scaledFixed: FixedSegment[] = [
            {
              index: 2,
              start: scaledPts[1],
              end: scaledPts[2],
            },
          ];
          const resized = updateElbowArrowPoints(
            fixedSegElbow18c,
            elementsMap18c,
            { points: scaledPts, fixedSegments: scaledFixed },
            { isDragging: true, isBindingEnabled: true },
          );
          h = hashNum18(h, resized.points?.length ?? 0);
          if (resized.points) {
            h = hashNum18(h, resized.points[resized.points.length - 1][0]);
          }

          // 3) Pure renormalization during drag
          const renorm = updateElbowArrowPoints(
            fixedSegElbow18c,
            elementsMap18c,
            {},
            { isDragging: true, isBindingEnabled: true },
          );
          h = hashNum18(h, renorm.x ?? 0);
          h = hashNum18(h, renorm.points?.length ?? 0);
        }
        shortCircuitChecksum18c1 = h;
      },
    );

    let routeCount18c2 = 0;
    let routeChecksum18c2 = 0;
    const bench18c2 = measureBenchmark(
      "18c2. elbowArrow.ts batch bound A* routing (50 bound arrows x 8 moves = 400 routes on 5,000-el map)",
      1,
      3,
      () => {
        let count = 0;
        let h = 2166136261;
        for (let move = 0; move < 8; move++) {
          const dx = (move - 4) * 35;
          const dy = ((move % 4) - 1) * 45;
          for (let i = 0; i < elbowPairs18c.length; i++) {
            const { arrow, endBox } = elbowPairs18c[i];
            const prevEndX = endBox.x;
            const prevEndY = endBox.y;
            endBox.x = prevEndX + dx;
            endBox.y = prevEndY + dy;

            const updated = updateElbowArrowPoints(
              arrow,
              elementsMap18c,
              {
                points: [
                  pointFrom<LocalPoint>(0, 0),
                  pointFrom<LocalPoint>(200 + dx, 120 + dy),
                ],
              },
              { isDragging: false },
            );

            endBox.x = prevEndX;
            endBox.y = prevEndY;

            const pts = updated.points ?? [];
            count++;
            h = hashNum18(h, updated.x ?? 0);
            h = hashNum18(h, updated.y ?? 0);
            h = hashNum18(h, pts.length);
            for (let p = 0; p < pts.length; p++) {
              h = hashNum18(h, pts[p][0]);
              h = hashNum18(h, pts[p][1]);
            }
          }
        }
        routeCount18c2 = count;
        routeChecksum18c2 = h;
      },
    );

    expect(bench18a.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench18b.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench18c1.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench18c2.medianMs).toBeGreaterThanOrEqual(0);

    expect(triggerUpdates18a).toBe(41);
    expect(resizeChecksum18a).not.toBe(0);
    expect(triggerUpdates18b).toBe(40);
    expect(rotateChecksum18b).not.toBe(0);
    expect(shortCircuitChecksum18c1).not.toBe(0);
    expect(routeCount18c2).toBe(400);
    expect(routeChecksum18c2).not.toBe(0);

    console.info(
      `[BENCH-DETAIL] Perf Shot #10 Baseline: 18a(updates=${triggerUpdates18a}, checksum=${resizeChecksum18a}), 18b(updates=${triggerUpdates18b}, checksum=${rotateChecksum18b}), 18c1(checksum=${shortCircuitChecksum18c1}), 18c2(routes=${routeCount18c2}, checksum=${routeChecksum18c2})`,
    );
  }, 30_000);

  it("19. Phase-3 Shot #11 Baseline (10k Binding Updates/Deletes + 2.5k Bulk Align/Distribute)", () => {
    const hashNum19 = (h: number, v: number): number => {
      const q = Number.isFinite(v) ? Math.round(v * 100) : 0;
      return Math.imul(h ^ (q | 0), 16777619) >>> 0;
    };
    const hashStr19 = (h: number, s: string | null | undefined): number => {
      if (!s) {
        return Math.imul(h ^ 0x9e3779b9, 16777619) >>> 0;
      }
      let out = h;
      for (let i = 0; i < s.length; i++) {
        out = Math.imul(out ^ s.charCodeAt(i), 16777619) >>> 0;
      }
      return out;
    };

    const appState19: AppState = {
      ...getDefaultAppState(),
      width: 1440,
      height: 900,
      offsetTop: 0,
      offsetLeft: 0,
      zoom: { value: 1 as NormalizedZoomValue },
    };

    // -------------------------------------------------------------------------
    // 19a. binding.ts: 10,000-element Scene updateBindings / updateBoundElements
    // -------------------------------------------------------------------------
    const elements19a: Mutable<NonDeletedExcalidrawElement>[] = [];
    const plainTargets19a: Mutable<NonDeleted<ExcalidrawRectangleElement>>[] =
      [];
    const textLabeledTargets19a: Mutable<
      NonDeleted<ExcalidrawRectangleElement>
    >[] = [];
    const arrowBoundBoxes19a: Mutable<
      NonDeleted<ExcalidrawRectangleElement>
    >[] = [];
    const boundArrows19a: Mutable<NonDeleted<ExcalidrawArrowElement>>[] = [];

    for (let i = 0; i < 8_000; i++) {
      const rect = newElement({
        type: "rectangle",
        x: (i % 100) * 140,
        y: Math.floor(i / 100) * 110,
        width: 100,
        height: 70,
        seed: 190_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rect.id = `s11-plain-${i}`;
      elements19a.push(rect);
      if (i < 120) {
        plainTargets19a.push(rect);
      }
    }

    for (let i = 0; i < 800; i++) {
      const rect = newElement({
        type: "rectangle",
        x: (i % 40) * 180,
        y: 9_000 + Math.floor(i / 40) * 110,
        width: 120,
        height: 70,
        seed: 200_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rect.id = `s11-lblbox-${i}`;
      const txt = newTextElement({
        x: rect.x + 10,
        y: rect.y + 20,
        text: `Node ${i}`,
        containerId: rect.id,
        seed: 205_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      txt.id = `s11-lbltxt-${i}`;
      rect.boundElements = [{ id: txt.id, type: "text" }];
      elements19a.push(rect, txt);
      if (i < 120) {
        textLabeledTargets19a.push(rect);
      }
    }

    for (let i = 0; i < 200; i++) {
      const src = newElement({
        type: "rectangle",
        x: (i % 20) * 320,
        y: 12_000 + Math.floor(i / 20) * 160,
        width: 110,
        height: 70,
        seed: 210_000 + i * 2,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      src.id = `s11-src-${i}`;
      const dst = newElement({
        type: "rectangle",
        x: src.x + 170,
        y: src.y + 15,
        width: 110,
        height: 70,
        seed: 210_001 + i * 2,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      dst.id = `s11-dst-${i}`;
      const arrow = newArrowElement({
        type: "arrow",
        x: src.x + src.width,
        y: src.y + src.height / 2,
        width: 60,
        height: 15,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(60, 15)],
        seed: 215_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arrow.id = `s11-arr-${i}`;
      arrow.startBinding = {
        elementId: src.id,
        mode: "orbit",
        fixedPoint: [1, 0.5001],
      };
      arrow.endBinding = {
        elementId: dst.id,
        mode: "orbit",
        fixedPoint: [0, 0.5001],
      };
      src.boundElements = [{ id: arrow.id, type: "arrow" }];
      dst.boundElements = [{ id: arrow.id, type: "arrow" }];
      elements19a.push(src, dst, arrow);
      arrowBoundBoxes19a.push(src);
      boundArrows19a.push(arrow);
    }

    const scene19a = new Scene(syncInvalidIndices(elements19a));
    const simultaneousBatch19a: NonDeletedExcalidrawElement[] = [
      ...arrowBoundBoxes19a.slice(100, 160),
      ...boundArrows19a.slice(100, 160),
    ];

    const origSrcCoords19a = arrowBoundBoxes19a.map((b) => ({
      x: b.x,
      y: b.y,
    }));
    const origArrState19a = boundArrows19a.map((a) => ({
      x: a.x,
      y: a.y,
      width: a.width,
      height: a.height,
      points: a.points.map((p) => pointFrom<LocalPoint>(p[0], p[1])),
    }));

    const reset19a = () => {
      for (let i = 0; i < arrowBoundBoxes19a.length; i++) {
        arrowBoundBoxes19a[i].x = origSrcCoords19a[i].x;
        arrowBoundBoxes19a[i].y = origSrcCoords19a[i].y;
      }
      for (let i = 0; i < boundArrows19a.length; i++) {
        const s = origArrState19a[i];
        boundArrows19a[i].x = s.x;
        boundArrows19a[i].y = s.y;
        boundArrows19a[i].width = s.width;
        boundArrows19a[i].height = s.height;
        boundArrows19a[i].points = s.points.map((p) =>
          pointFrom<LocalPoint>(p[0], p[1]),
        );
      }
    };

    let checksum19a = 0;
    const bench19a = measureBenchmark(
      "19a. binding.ts 10k scene updateBindings + updateBoundElements (340 edits + 60 simultaneous)",
      1,
      5,
      () => {
        reset19a();
        let h = 2166136261;
        // 120 plain + 120 text-labeled shapes edited via updateBindings on 10k scene
        for (let i = 0; i < plainTargets19a.length; i++) {
          updateBindings(plainTargets19a[i], scene19a, appState19);
        }
        for (let i = 0; i < textLabeledTargets19a.length; i++) {
          updateBindings(textLabeledTargets19a[i], scene19a, appState19);
        }
        // 100 arrow-bound boxes moved via updateBindings on 10k scene
        for (let i = 0; i < 100; i++) {
          const box = arrowBoundBoxes19a[i];
          box.x += 12;
          box.y -= 7;
          updateBindings(box, scene19a, appState19);
          const arr = boundArrows19a[i];
          h = hashNum19(h, arr.x);
          h = hashNum19(h, arr.y);
          h = hashNum19(h, arr.points[0][0]);
          h = hashNum19(h, arr.points[arr.points.length - 1][0]);
          h = hashNum19(h, arr.points[arr.points.length - 1][1]);
        }
        // 60 simultaneously-updated boxes (arrows already moved in batch)
        const updatedArrowIds = new Set<string>();
        for (let i = 100; i < 160; i++) {
          const didMutate = updateBoundElements(
            arrowBoundBoxes19a[i],
            scene19a,
            {
              simultaneouslyUpdated: simultaneousBatch19a,
              informMutation: false,
              updatedArrowIds,
            },
          );
          h = hashNum19(h, didMutate ? 1 : 0);
        }
        checksum19a = h;
      },
    );

    // -------------------------------------------------------------------------
    // 19b1. binding.ts: fixBindingsAfterDeletion on 10,000-element scene
    // -------------------------------------------------------------------------
    const baseScene19b: Mutable<ExcalidrawElement>[] = [];
    for (let i = 0; i < 9_650; i++) {
      const rect = newElement({
        type: "rectangle",
        x: (i % 100) * 120,
        y: Math.floor(i / 100) * 90,
        width: 80,
        height: 50,
        seed: 220_000 + i,
      }) as Mutable<ExcalidrawRectangleElement>;
      rect.id = `s11-del-bg-${i}`;
      baseScene19b.push(rect);
    }

    const hubStartIdx19b = baseScene19b.length;
    const HUB_COUNT = 5;
    const ARROWS_PER_HUB = 60;
    for (let hIdx = 0; hIdx < HUB_COUNT; hIdx++) {
      const hub = newElement({
        type: "rectangle",
        x: 500 + hIdx * 400,
        y: 500,
        width: 140,
        height: 100,
        seed: 230_000 + hIdx,
      }) as Mutable<ExcalidrawRectangleElement>;
      hub.id = `s11-hub-${hIdx}`;
      const boundEntries: { id: string; type: "arrow" }[] = [];
      baseScene19b.push(hub);
      for (let aIdx = 0; aIdx < ARROWS_PER_HUB; aIdx++) {
        const arr = newArrowElement({
          type: "arrow",
          x: hub.x + 140,
          y: hub.y + (aIdx % 10) * 8,
          width: 90,
          height: 20,
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(90, 20)],
          seed: 231_000 + hIdx * 100 + aIdx,
        }) as Mutable<ExcalidrawArrowElement>;
        arr.id = `s11-hub-${hIdx}-arr-${aIdx}`;
        arr.startBinding = {
          elementId: hub.id,
          mode: "orbit",
          fixedPoint: [1, 0.5001],
        };
        boundEntries.push({ id: arr.id, type: "arrow" });
        baseScene19b.push(arr);
      }
      hub.boundElements = boundEntries;
    }

    const plainDeleteBatch19b = baseScene19b.slice(0, 40).map((el) => ({
      ...el,
      isDeleted: true,
    }));

    let checksum19b1 = 0;
    const bench19b1 = measureBenchmark(
      "19b1. binding.ts fixBindingsAfterDeletion (10k scene: 20x unbound batch + 5x 200-arrow hub delete)",
      1,
      5,
      () => {
        let h = 2166136261;
        // 20x deleting 40 plain unbound elements from 10k scene
        for (let r = 0; r < 20; r++) {
          fixBindingsAfterDeletion(baseScene19b, plainDeleteBatch19b);
        }
        // 5x deleting 40 arrows per hub (200 bound arrows) + 1 hub with 60 arrows
        for (let r = 0; r < 5; r++) {
          const sceneCopy = baseScene19b.slice();
          const deletedBatch: Mutable<ExcalidrawElement>[] = [];
          for (let hIdx = 0; hIdx < HUB_COUNT; hIdx++) {
            const hubIdx = hubStartIdx19b + hIdx * (1 + ARROWS_PER_HUB);
            const origHub = baseScene19b[hubIdx] as ExcalidrawRectangleElement;
            const hubClone: Mutable<ExcalidrawRectangleElement> = {
              ...origHub,
              boundElements: origHub.boundElements
                ? origHub.boundElements.slice()
                : null,
            };
            sceneCopy[hubIdx] = hubClone;
            if (hIdx === HUB_COUNT - 1) {
              hubClone.isDeleted = true;
              deletedBatch.push(hubClone);
              for (let aIdx = 0; aIdx < ARROWS_PER_HUB; aIdx++) {
                const aPos = hubIdx + 1 + aIdx;
                const origArr = baseScene19b[aPos] as ExcalidrawArrowElement;
                sceneCopy[aPos] = { ...origArr };
              }
            } else {
              for (let aIdx = 0; aIdx < 50; aIdx++) {
                const aPos = hubIdx + 1 + aIdx;
                const origArr = baseScene19b[aPos] as ExcalidrawArrowElement;
                const arrClone: Mutable<ExcalidrawArrowElement> = {
                  ...origArr,
                  isDeleted: true,
                };
                sceneCopy[aPos] = arrClone;
                deletedBatch.push(arrClone);
              }
            }
          }
          fixBindingsAfterDeletion(sceneCopy, deletedBatch);
          for (let hIdx = 0; hIdx < HUB_COUNT - 1; hIdx++) {
            const hubIdx = hubStartIdx19b + hIdx * (1 + ARROWS_PER_HUB);
            const updatedHub = sceneCopy[hubIdx];
            h = hashNum19(h, updatedHub.boundElements?.length ?? -1);
            for (const be of updatedHub.boundElements ?? []) {
              h = hashStr19(h, be.id);
            }
          }
          const lastHubIdx =
            hubStartIdx19b + (HUB_COUNT - 1) * (1 + ARROWS_PER_HUB);
          for (let aIdx = 0; aIdx < ARROWS_PER_HUB; aIdx++) {
            const arr = sceneCopy[
              lastHubIdx + 1 + aIdx
            ] as ExcalidrawArrowElement;
            h = hashStr19(h, arr.startBinding?.elementId ?? null);
          }
        }
        checksum19b1 = h;
      },
    );

    // -------------------------------------------------------------------------
    // 19b2. binding.ts: normalizeFixedPoint + updateBoundArrow micro-hotpath
    // -------------------------------------------------------------------------
    const sceneMap19a = scene19a.getNonDeletedElementsMap();
    let checksum19b2 = 0;
    const bench19b2 = measureBenchmark(
      "19b2. binding.ts normalizeFixedPoint (40k) + updateBoundArrow (200 arrows x 6 moves = 1,200)",
      1,
      5,
      () => {
        reset19a();
        let h = 2166136261;
        for (let i = 0; i < 40_000; i++) {
          const rx = ((i % 200) - 100) / 80;
          const ry = i % 17 === 0 ? 0.5 : ((i % 150) - 75) / 60;
          const [nx, ny] = normalizeFixedPoint([rx, ry]);
          h = hashNum19(h, nx);
          h = hashNum19(h, ny);
        }
        for (let step = 0; step < 6; step++) {
          for (let i = 0; i < boundArrows19a.length; i++) {
            const box = arrowBoundBoxes19a[i];
            box.x += step % 2 === 0 ? 9 : -5;
            box.y += step % 3 === 0 ? 7 : -4;
            updateBoundArrow(
              boundArrows19a[i],
              scene19a,
              sceneMap19a,
              undefined,
              true,
              false,
            );
            const arr = boundArrows19a[i];
            h = hashNum19(h, arr.x);
            h = hashNum19(h, arr.y);
            h = hashNum19(h, arr.points[arr.points.length - 1][0]);
          }
        }
        checksum19b2 = h;
      },
    );

    // -------------------------------------------------------------------------
    // 19c. align.ts + distribute.ts: 2,500 selected elements in 5,000-el scene
    // -------------------------------------------------------------------------
    const rand19c = createMulberry32(19_113);
    const elements19c: Mutable<NonDeletedExcalidrawElement>[] = [];
    const selected19c: Mutable<NonDeletedExcalidrawElement>[] = [];

    // 2,500 unselected background elements
    for (let i = 0; i < 2_500; i++) {
      const rect = newElement({
        type: "rectangle",
        x: 10_000 + (i % 50) * 140,
        y: Math.floor(i / 50) * 100,
        width: 90,
        height: 60,
        seed: 240_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rect.id = `s11-bg-${i}`;
      elements19c.push(rect);
    }

    // Locked frame with 30 selected elements inside
    const lockedFrame19c = newFrameElement({
      x: 0,
      y: 0,
      width: 800,
      height: 600,
      name: "LockedFrame",
      locked: true,
      seed: 245_000,
    }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
    lockedFrame19c.id = "s11-locked-frame";
    elements19c.push(lockedFrame19c);

    // 1,800 ungrouped selected shapes (incl. rotated, locked, frame-locked)
    const ungroupedShapes19c: Mutable<
      NonDeleted<ExcalidrawRectangleElement>
    >[] = [];
    for (let i = 0; i < 1_800; i++) {
      const kind = i % 3;
      const el = newElement({
        type: kind === 0 ? "rectangle" : kind === 1 ? "ellipse" : "diamond",
        x: Math.floor(rand19c() * 4_000),
        y: Math.floor(rand19c() * 3_000),
        width: 40 + Math.floor(rand19c() * 120),
        height: 30 + Math.floor(rand19c() * 90),
        angle: (i % 5 === 0 ? 0.35 : 0) as Radians,
        locked: i % 30 === 0,
        frameId: i < 30 ? lockedFrame19c.id : null,
        seed: 250_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      el.id = `s11-sel-u-${i}`;
      elements19c.push(el);
      selected19c.push(el);
      ungroupedShapes19c.push(el);
    }

    // 100 groups x 5 elements = 500 grouped selected elements
    for (let g = 0; g < 100; g++) {
      const gid = `s11-grp-${g}` as GroupId;
      const gx = (g % 10) * 350;
      const gy = Math.floor(g / 10) * 280;
      for (let m = 0; m < 5; m++) {
        const el = newElement({
          type: m % 2 === 0 ? "rectangle" : "ellipse",
          x: gx + m * 45,
          y: gy + (m % 2) * 35,
          width: 60,
          height: 45,
          groupIds: [gid],
          locked: g % 20 === 0 && m === 0,
          seed: 260_000 + g * 10 + m,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        el.id = `s11-sel-g-${g}-${m}`;
        elements19c.push(el);
        selected19c.push(el);
      }
    }

    // 100 dependent bound arrows between selected shapes + 50 bound labels
    const arrows19c: Mutable<NonDeleted<ExcalidrawArrowElement>>[] = [];
    for (let i = 0; i < 100; i++) {
      const src = ungroupedShapes19c[100 + i * 2];
      const dst = ungroupedShapes19c[101 + i * 2];
      const arrow = newArrowElement({
        type: "arrow",
        x: src.x + src.width,
        y: src.y + src.height / 2,
        width: Math.max(20, Math.abs(dst.x - (src.x + src.width))),
        height: Math.max(10, Math.abs(dst.y - src.y)),
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(dst.x - (src.x + src.width), dst.y - src.y),
        ],
        seed: 270_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arrow.id = `s11-dep-arr-${i}`;
      arrow.startBinding = {
        elementId: src.id,
        mode: "orbit",
        fixedPoint: [1, 0.5001],
      };
      arrow.endBinding = {
        elementId: dst.id,
        mode: "orbit",
        fixedPoint: [0, 0.5001],
      };
      src.boundElements = [
        ...(src.boundElements ?? []),
        { id: arrow.id, type: "arrow" },
      ];
      dst.boundElements = [
        ...(dst.boundElements ?? []),
        { id: arrow.id, type: "arrow" },
      ];
      elements19c.push(arrow);
      selected19c.push(arrow);
      arrows19c.push(arrow);

      if (i < 50) {
        const lbl = newTextElement({
          x: arrow.x + 10,
          y: arrow.y + 10,
          text: `Edge ${i}`,
          containerId: arrow.id,
          seed: 275_000 + i,
        }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
        lbl.id = `s11-dep-lbl-${i}`;
        arrow.boundElements = [{ id: lbl.id, type: "text" }];
        elements19c.push(lbl);
        selected19c.push(lbl);
      }
    }

    // 50 arrows bound to UNSELECTED background boxes (unbind-on-move)
    for (let i = 0; i < 50; i++) {
      const bg = elements19c[i] as Mutable<
        NonDeleted<ExcalidrawRectangleElement>
      >;
      const arrow = newArrowElement({
        type: "arrow",
        x: 400 + i * 30,
        y: 300 + (i % 10) * 40,
        width: 80,
        height: 20,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(80, 20)],
        seed: 280_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arrow.id = `s11-ext-arr-${i}`;
      arrow.startBinding = {
        elementId: bg.id,
        mode: "orbit",
        fixedPoint: [0, 0.5001],
      };
      bg.boundElements = [{ id: arrow.id, type: "arrow" }];
      elements19c.push(arrow);
      selected19c.push(arrow);
      arrows19c.push(arrow);
    }

    const scene19c = new Scene(syncInvalidIndices(elements19c));
    const selectedIds19c: Record<string, true> = {};
    for (const el of selected19c) {
      selectedIds19c[el.id] = true;
    }
    const appState19c = {
      ...appState19,
      selectedElementIds: selectedIds19c,
    };

    const snap19c = elements19c.map((el) => ({
      x: el.x,
      y: el.y,
      width: el.width,
      height: el.height,
      points:
        "points" in el && Array.isArray(el.points)
          ? el.points.map((p) => pointFrom<LocalPoint>(p[0], p[1]))
          : null,
      boundElements: el.boundElements
        ? el.boundElements.map((b) => ({ ...b }))
        : null,
      startBinding:
        isArrowElement(el) && el.startBinding
          ? {
              ...el.startBinding,
              fixedPoint: [
                el.startBinding.fixedPoint[0],
                el.startBinding.fixedPoint[1],
              ] as [number, number],
            }
          : null,
      endBinding:
        isArrowElement(el) && el.endBinding
          ? {
              ...el.endBinding,
              fixedPoint: [
                el.endBinding.fixedPoint[0],
                el.endBinding.fixedPoint[1],
              ] as [number, number],
            }
          : null,
    }));

    const reset19c = () => {
      for (let i = 0; i < elements19c.length; i++) {
        const el = elements19c[i];
        const s = snap19c[i];
        el.x = s.x;
        el.y = s.y;
        el.width = s.width;
        el.height = s.height;
        if (s.points && "points" in el) {
          (el as Mutable<ExcalidrawArrowElement>).points = s.points.map((p) =>
            pointFrom<LocalPoint>(p[0], p[1]),
          );
        }
        el.boundElements = s.boundElements
          ? s.boundElements.map((b) => ({ ...b }))
          : null;
        if (isArrowElement(el)) {
          (el as Mutable<ExcalidrawArrowElement>).startBinding = s.startBinding
            ? {
                ...s.startBinding,
                fixedPoint: [
                  s.startBinding.fixedPoint[0],
                  s.startBinding.fixedPoint[1],
                ],
              }
            : null;
          (el as Mutable<ExcalidrawArrowElement>).endBinding = s.endBinding
            ? {
                ...s.endBinding,
                fixedPoint: [
                  s.endBinding.fixedPoint[0],
                  s.endBinding.fixedPoint[1],
                ],
              }
            : null;
        }
      }
    };

    const alignments19c: {
      axis: "x" | "y";
      position: "start" | "center" | "end";
    }[] = [
      { axis: "x", position: "start" },
      { axis: "x", position: "center" },
      { axis: "x", position: "end" },
      { axis: "y", position: "start" },
      { axis: "y", position: "center" },
      { axis: "y", position: "end" },
    ];

    let triggerUpdates19c = 0;
    let checksum19c = 0;
    const bench19c = measureBenchmark(
      "19c. align.ts + distribute.ts (2,500 sel in 5k scene: 6 alignments + 2 distributions)",
      1,
      3,
      () => {
        let updates = 0;
        const unsub = scene19c.onUpdate(() => {
          updates++;
        });
        let h = 2166136261;
        const map19c = scene19c.getNonDeletedElementsMap();

        for (const alignment of alignments19c) {
          reset19c();
          const res = alignElements(
            selected19c,
            alignment,
            scene19c,
            appState19c,
          );
          h = hashNum19(h, res.length);
          for (let i = 0; i < selected19c.length; i += 5) {
            h = hashNum19(h, selected19c[i].x);
            h = hashNum19(h, selected19c[i].y);
          }
          for (let i = 0; i < arrows19c.length; i++) {
            h = hashStr19(h, arrows19c[i].startBinding?.elementId ?? null);
            h = hashStr19(h, arrows19c[i].endBinding?.elementId ?? null);
          }
        }

        for (const axis of ["x", "y"] as const) {
          reset19c();
          const res = distributeElements(
            selected19c,
            map19c,
            { space: "between", axis },
            appState19c,
            scene19c,
          );
          h = hashNum19(h, res.length);
          for (let i = 0; i < selected19c.length; i += 5) {
            h = hashNum19(h, selected19c[i].x);
            h = hashNum19(h, selected19c[i].y);
          }
          for (let i = 0; i < arrows19c.length; i++) {
            h = hashStr19(h, arrows19c[i].startBinding?.elementId ?? null);
            h = hashStr19(h, arrows19c[i].endBinding?.elementId ?? null);
          }
        }

        unsub();
        triggerUpdates19c = updates;
        checksum19c = h;
      },
    );

    expect(bench19a.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench19b1.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench19b2.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench19c.medianMs).toBeGreaterThanOrEqual(0);

    expect(checksum19a).not.toBe(0);
    expect(checksum19b1).not.toBe(0);
    expect(checksum19b2).not.toBe(0);
    expect(triggerUpdates19c).toBe(8);
    expect(checksum19c).not.toBe(0);

    console.info(
      `[BENCH-DETAIL] Perf Shot #11 Baseline: 19a(checksum=${checksum19a}), 19b1(checksum=${checksum19b1}), 19b2(checksum=${checksum19b2}), 19c(updates=${triggerUpdates19c}, checksum=${checksum19c})`,
    );
  }, 60_000);

  it("20. Phase-3 Shot #12 Baseline (Large-Canvas SVG Export + 10k Collab Reconcile)", () => {
    const hashStr20 = (h: number, s: string | null | undefined): number => {
      if (!s) {
        return Math.imul(h ^ 0x9e3779b9, 16777619) >>> 0;
      }
      let out = h;
      for (let i = 0; i < s.length; i++) {
        out = Math.imul(out ^ s.charCodeAt(i), 16777619) >>> 0;
      }
      return out;
    };
    const hashNum20 = (h: number, v: number): number => {
      const q = Number.isFinite(v) ? Math.round(v * 100) : 0;
      return Math.imul(h ^ (q | 0), 16777619) >>> 0;
    };

    // -------------------------------------------------------------------------
    // 20a. staticSvgScene.ts: 1,500-element image-heavy + framed + text SVG export
    // -------------------------------------------------------------------------
    const svgElements20a: Mutable<NonDeletedExcalidrawElement>[] = [];
    const files20a: BinaryFiles = {};
    const FILE_COUNT_20A = 25;
    for (let f = 0; f < FILE_COUNT_20A; f++) {
      const fileId = `s12-file-${f}` as FileId;
      files20a[fileId] = {
        id: fileId,
        mimeType: IMAGE_MIME_TYPES.png,
        dataURL:
          `data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==` as DataURL,
        created: 1_700_000_000_000 + f,
      };
    }

    // 10 frames with 20 framed children each (210 elements)
    const frames20a: Mutable<NonDeleted<ExcalidrawFrameElement>>[] = [];
    for (let f = 0; f < 10; f++) {
      const frame = newFrameElement({
        x: (f % 5) * 600,
        y: Math.floor(f / 5) * 500,
        width: 520,
        height: 420,
        name: `SVG Frame ${f}`,
        seed: 200_000 + f,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      frame.id = `s12-svg-frame-${f}`;
      frames20a.push(frame);
      svgElements20a.push(frame);
      for (let c = 0; c < 20; c++) {
        const rect = newElement({
          type: c % 3 === 0 ? "ellipse" : c % 3 === 1 ? "diamond" : "rectangle",
          x: frame.x + 20 + (c % 5) * 95,
          y: frame.y + 20 + Math.floor(c / 5) * 95,
          width: 72,
          height: 54,
          frameId: frame.id,
          seed: 201_000 + f * 30 + c,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        rect.id = `s12-svg-fc-${f}-${c}`;
        svgElements20a.push(rect);
      }
    }

    // 500 images (reused symbols + cropped + linked + rounded) -> triggers O(I*N) querySelector in BEFORE!
    for (let i = 0; i < 500; i++) {
      const fileId = `s12-file-${i % FILE_COUNT_20A}` as FileId;
      const img = newImageElement({
        type: "image",
        x: (i % 25) * 110,
        y: 1_100 + Math.floor(i / 25) * 90,
        width: 80,
        height: 60,
        fileId,
        status: "saved",
        link: i % 20 === 0 ? "https://excalidraw.com" : null,
        roundness: i % 10 === 0 ? { type: ROUNDNESS.ADAPTIVE_RADIUS } : null,
        crop:
          i % 15 === 0
            ? {
                x: 10,
                y: 10,
                width: 60,
                height: 40,
                naturalWidth: 120,
                naturalHeight: 80,
              }
            : null,
        frameId: i < 40 ? frames20a[i % 10].id : null,
        seed: 205_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawImageElement>>;
      img.id = `s12-svg-img-${i}`;
      svgElements20a.push(img);
    }

    // 400 plain shapes + 200 multi-line texts + 100 labeled arrows (incl. rotated #25)
    for (let i = 0; i < 400; i++) {
      const el = newElement({
        type: i % 3 === 0 ? "rectangle" : i % 3 === 1 ? "diamond" : "ellipse",
        x: (i % 20) * 120,
        y: 3_000 + Math.floor(i / 20) * 90,
        width: 90,
        height: 55,
        angle: (i % 4 === 0 ? 0.25 : 0) as Radians,
        seed: 210_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      el.id = `s12-svg-sh-${i}`;
      svgElements20a.push(el);
    }

    for (let i = 0; i < 200; i++) {
      const txt = newTextElement({
        x: (i % 20) * 140,
        y: 5_000 + Math.floor(i / 20) * 110,
        text: `Line 1 of ${i}\nLine 2 value\nLine 3 metric\nLine 4 detail\nLine 5 end`,
        strokeColor: "#1971c2",
        seed: 215_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      txt.id = `s12-svg-txt-${i}`;
      svgElements20a.push(txt);
    }

    for (let i = 0; i < 80; i++) {
      const arr = newArrowElement({
        type: "arrow",
        x: (i % 10) * 180,
        y: 6_200 + Math.floor(i / 10) * 90,
        width: 120,
        height: 30,
        angle: (i % 3 === 0 ? 0.35 : 0) as Radians,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 30)],
        seed: 220_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arr.id = `s12-svg-arr-${i}`;
      const lbl = newTextElement({
        x: arr.x + 35,
        y: arr.y + 5,
        text: `A${i}`,
        containerId: arr.id,
        seed: 221_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      lbl.id = `s12-svg-arrlbl-${i}`;
      arr.boundElements = [{ id: lbl.id, type: "text" }];
      svgElements20a.push(arr, lbl);
    }

    // 2 embeddables
    for (let i = 0; i < 2; i++) {
      const emb = newEmbeddableElement({
        type: "embeddable",
        x: i * 320,
        y: 7_200,
        width: 280,
        height: 180,
        link: "https://excalidraw.com",
        seed: 225_000 + i,
      }) as Mutable<NonDeletedExcalidrawElement>;
      emb.id = `s12-svg-emb-${i}`;
      svgElements20a.push(emb);
    }

    const syncedSvgEls20a = syncInvalidIndices(
      svgElements20a,
    ) as unknown as NonDeletedExcalidrawElement[];
    const svgMap20a = toBrandedType<RenderableElementsMap>(
      arrayToMap(syncedSvgEls20a),
    );
    const svgRenderConfig20a: SVGRenderConfig = {
      offsetX: 10,
      offsetY: 10,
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

    // Pre-warm ShapeCache so benchmark measures staticSvgScene.ts rather than roughjs cache misses
    {
      const warmSvg = document.createElementNS(SVG_NS, "svg");
      warmSvg.appendChild(document.createElementNS(SVG_NS, "defs"));
      renderSceneToSvg(
        syncedSvgEls20a,
        svgMap20a,
        rough.svg(warmSvg),
        warmSvg,
        files20a,
        svgRenderConfig20a,
      );
    }

    let svgLen20a = 0;
    let svgHash20a = 0;
    const bench20a = measureBenchmark(
      "20a. staticSvgScene.ts 1,472-el image-heavy + framed + dark-text SVG export",
      1,
      3,
      () => {
        const svgRoot = document.createElementNS(SVG_NS, "svg");
        svgRoot.appendChild(document.createElementNS(SVG_NS, "defs"));
        const rsvg = rough.svg(svgRoot);
        renderSceneToSvg(
          syncedSvgEls20a,
          svgMap20a,
          rsvg,
          svgRoot,
          files20a,
          svgRenderConfig20a,
        );
        const html = svgRoot.outerHTML;
        svgLen20a = html.length;
        svgHash20a = hashStr20(2166136261, html);
      },
    );

    // -------------------------------------------------------------------------
    // 20b & 20c. reconcile.ts: 10,000-element clean & partial-repair collab sync
    // -------------------------------------------------------------------------
    const rawRec10k: Mutable<NonDeletedExcalidrawElement>[] = [];
    const recFrames: Mutable<NonDeleted<ExcalidrawFrameElement>>[] = [];
    for (let f = 0; f < 20; f++) {
      const frame = newFrameElement({
        x: (f % 5) * 800,
        y: Math.floor(f / 5) * 600,
        width: 700,
        height: 500,
        name: `RecFrame ${f}`,
        seed: 230_000 + f,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      frame.id = `s12-rec-f-${f}`;
      recFrames.push(frame);
      rawRec10k.push(frame);
    }

    // 1,000 labeled containers + 1,000 adjacent bound texts (2,000 els)
    const recContainers: Mutable<NonDeleted<ExcalidrawRectangleElement>>[] = [];
    for (let i = 0; i < 1_000; i++) {
      const rect = newElement({
        type: "rectangle",
        x: (i % 50) * 140,
        y: Math.floor(i / 50) * 100,
        width: 100,
        height: 60,
        frameId: i < 200 ? recFrames[i % 20].id : null,
        seed: 231_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rect.id = `s12-rec-c-${i}`;
      const txt = newTextElement({
        x: rect.x + 10,
        y: rect.y + 15,
        text: `C${i}`,
        containerId: rect.id,
        frameId: rect.frameId,
        seed: 233_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      txt.id = `s12-rec-t-${i}`;
      rect.boundElements = [{ id: txt.id, type: "text" }];
      recContainers.push(rect);
      rawRec10k.push(rect, txt);
    }

    // 500 bound arrows connecting containers
    for (let i = 0; i < 500; i++) {
      const src = recContainers[i];
      const dst = recContainers[i + 500];
      const arr = newArrowElement({
        type: "arrow",
        x: src.x + 100,
        y: src.y + 30,
        width: 60,
        height: 10,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(60, 10)],
        seed: 235_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arr.id = `s12-rec-a-${i}`;
      arr.startBinding = {
        elementId: src.id,
        mode: "orbit",
        fixedPoint: [1, 0.5001],
      };
      arr.endBinding = {
        elementId: dst.id,
        mode: "orbit",
        fixedPoint: [0, 0.5001],
      };
      src.boundElements = [
        ...(src.boundElements ?? []),
        { id: arr.id, type: "arrow" },
      ];
      dst.boundElements = [
        ...(dst.boundElements ?? []),
        { id: arr.id, type: "arrow" },
      ];
      rawRec10k.push(arr);
    }

    // 7,480 plain shapes -> total 10,000 elements
    for (let i = 0; i < 7_480; i++) {
      const el = newElement({
        type: i % 3 === 0 ? "rectangle" : i % 3 === 1 ? "ellipse" : "diamond",
        x: (i % 100) * 130,
        y: 3_000 + Math.floor(i / 100) * 90,
        width: 80,
        height: 50,
        frameId: i < 300 ? recFrames[i % 20].id : null,
        seed: 240_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      el.id = `s12-rec-p-${i}`;
      rawRec10k.push(el);
    }

    const local10k = syncInvalidIndices(rawRec10k);
    const idleAppState20: AppState = {
      ...getDefaultAppState(),
      width: 1440,
      height: 900,
      offsetTop: 0,
      offsetLeft: 0,
      zoom: { value: 1 as NormalizedZoomValue },
    };

    // Clean remote broadcast: JSON-cloned copies (distinct refs -> exercises areCanonicalEqual) + 20 newer updates
    const cleanRemote10k = local10k.map((el, idx) => {
      const cloned = {
        ...el,
        boundElements: el.boundElements
          ? el.boundElements.map((b) => ({ ...b }))
          : null,
        groupIds: el.groupIds.slice(),
      };
      if (idx >= 3_000 && idx < 3_020) {
        return {
          ...cloned,
          x: el.x + 25,
          version: el.version + 1,
          versionNonce: el.versionNonce + 7,
        };
      }
      return cloned;
    }) as unknown as RemoteExcalidrawElement[];

    let cleanChanged20b = 0;
    let cleanHash20b = 0;
    const bench20b = measureBenchmark(
      "20b. reconcile.ts 10k clean collab sync (9,980 equal JSON clones + 20 updates x 6)",
      1,
      3,
      () => {
        let h = 2166136261;
        let changed = 0;
        for (let r = 0; r < 6; r++) {
          const out = reconcileElements(
            local10k,
            cleanRemote10k,
            idleAppState20,
          );
          changed = 0;
          for (let i = 0; i < out.length; i++) {
            if (out[i] !== local10k[i]) {
              changed++;
            }
          }
          h = hashNum20(h, out.length);
          h = hashNum20(h, changed);
          for (let i = 0; i < out.length; i += 250) {
            h = hashStr20(h, out[i].id);
            h = hashStr20(h, out[i].index);
            h = hashNum20(h, out[i].version);
            h = hashNum20(h, out[i].x);
          }
        }
        cleanChanged20b = changed;
        cleanHash20b = h;
      },
    );

    // Partial-repair remote broadcast: 40 orphaned frameIds, 20 deleted containers w/ live bound texts,
    // 20 stale boundElements, 10 misplaced bound texts + active draft newElement protection
    const repairRemote10k = cleanRemote10k.map((el) => ({
      ...el,
      boundElements: el.boundElements
        ? el.boundElements.map((b) => ({ ...b }))
        : null,
    })) as unknown as Mutable<OrderedExcalidrawElement>[];

    // Delete 5 frames -> orphans their children's frameId (Pass 1a)
    for (let f = 0; f < 5; f++) {
      repairRemote10k[f] = {
        ...repairRemote10k[f],
        isDeleted: true,
        version: repairRemote10k[f].version + 2,
      };
    }
    // Inject stale boundElements & orphan arrow bindings on 25 elements
    for (let i = 0; i < 25; i++) {
      const idx = 4_000 + i;
      repairRemote10k[idx] = {
        ...repairRemote10k[idx],
        boundElements: [{ id: "non-existent-arrow", type: "arrow" }],
        version: repairRemote10k[idx].version + 2,
      };
    }
    // Move 10 bound texts out of adjacency by assigning them later indices (triggers Pass 4)
    for (let i = 0; i < 10; i++) {
      const textIdx = 20 + i * 2 + 1; // s12-rec-t-${i}
      repairRemote10k[textIdx] = {
        ...repairRemote10k[textIdx],
        index: local10k[9_900 + i].index,
        version: repairRemote10k[textIdx].version + 2,
      };
    }
    const pinnedDraft20c = local10k[5_000];
    const activeAppState20c: AppState = {
      ...idleAppState20,
      newElement: pinnedDraft20c as AppState["newElement"],
    };

    let repairDraftPreserved20c = false;
    let repairHash20c = 0;
    const bench20c = measureBenchmark(
      "20c. reconcile.ts 10k partial-repair collab sync (Pass 1a/3/4 repairs + draft pin x 4)",
      1,
      3,
      () => {
        let h = 2166136261;
        let preserved = true;
        for (let r = 0; r < 4; r++) {
          const out = reconcileElements(
            local10k,
            repairRemote10k as unknown as RemoteExcalidrawElement[],
            activeAppState20c,
          );
          let foundDraft = false;
          for (let i = 0; i < out.length; i++) {
            const el = out[i];
            if (el.id === pinnedDraft20c.id) {
              foundDraft = el === pinnedDraft20c;
            }
          }
          preserved = preserved && foundDraft;
          h = hashNum20(h, out.length);
          for (let i = 0; i < out.length; i += 100) {
            const el = out[i];
            h = hashStr20(h, el.id);
            h = hashStr20(h, el.index);
            h = hashStr20(h, el.frameId);
            h = hashNum20(h, el.boundElements?.length ?? -1);
          }
        }
        repairDraftPreserved20c = preserved;
        repairHash20c = h;
      },
    );

    expect(bench20a.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench20b.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench20c.medianMs).toBeGreaterThanOrEqual(0);

    expect(svgLen20a).toBeGreaterThan(50_000);
    expect(svgHash20a).not.toBe(0);
    expect(cleanChanged20b).toBe(20);
    expect(cleanHash20b).not.toBe(0);
    expect(repairDraftPreserved20c).toBe(true);
    expect(repairHash20c).not.toBe(0);

    console.info(
      `[BENCH-DETAIL] Perf Shot #12 Baseline: 20a(len=${svgLen20a}, svgHash=${svgHash20a}), 20b(changed=${cleanChanged20b}, cleanHash=${cleanHash20b}), 20c(draftPin=${repairDraftPreserved20c}, repairHash=${repairHash20c})`,
    );
  }, 60_000);

  it("21. Phase-3 Shot #13 Baseline (Text Wrapping/CJK Cliff + Geometry Distance + Element Sort)", () => {
    const hashStr21 = (h: number, s: string | null | undefined): number => {
      if (!s) {
        return Math.imul(h ^ 0x9e3779b1, 16777619) >>> 0;
      }
      for (let i = 0; i < s.length; i++) {
        h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
      }
      return h;
    };
    const hashNum21 = (h: number, v: number): number => {
      const q = Number.isFinite(v) ? Math.round(v * 1e6) : -999999;
      return Math.imul(h ^ (q & 0xffffffff), 16777619) >>> 0;
    };

    // -------------------------------------------------------------------------
    // 21a. textMeasurements.ts + textWrapping.ts + textElement.ts
    //   - CJK sparse-array cliff in getApproxMinLineWidth / getMinCharWidth / getMaxCharWidth
    //   - Large-canvas ASCII + CJK + emoji wrapText / getWrappedTextLines / measureText
    //   - Bulk redrawTextBoundingBox + handleBindTextResize
    // -------------------------------------------------------------------------
    const font21a = getFontString({
      fontSize: 20,
      fontFamily: DEFAULT_FONT_FAMILY,
    });
    const lineHeight21a = 1.25 as ExcalidrawTextElement["lineHeight"];

    const asciiParagraphs21a: string[] = [];
    for (let i = 0; i < 240; i++) {
      asciiParagraphs21a.push(
        `Service-node-${i} handles distributed canvas-rendering, state-sync, and sub-millisecond layout-wrapping across 10,000+ interactive elements.\nLine two keeps hyphenated-tokens like auto-layout-engine-v${i} and superlongunbreakableidentifier${i}xxxxxxxxxxxx cleanly wrapped.`,
      );
    }
    const mixedParagraphs21a: string[] = [];
    for (let i = 0; i < 60; i++) {
      mixedParagraphs21a.push(
        `第${i}节：大型画布性能架构设计（Excalidraw-Pro）「渲染管线」支持中文、日本語、한국어与🚀👨‍👩‍👧‍👦多码点表情！Price￥${
          100 + i
        }`,
      );
    }

    // Build 120 bound containers (rects/diamonds/ellipses/arrows) + bound texts for redrawTextBoundingBox / handleBindTextResize
    const textSceneEls21a: Mutable<NonDeletedExcalidrawElement>[] = [];
    const textPairs21a: Array<{
      container: Mutable<NonDeletedExcalidrawElement>;
      text: Mutable<NonDeleted<ExcalidrawTextElement>>;
    }> = [];
    for (let i = 0; i < 120; i++) {
      const kind = i % 4;
      const cid = `s13-c-${i}`;
      const tid = `s13-t-${i}`;
      const container = (
        kind === 3
          ? newArrowElement({
              type: "arrow",
              x: (i % 20) * 220,
              y: Math.floor(i / 20) * 140,
              width: 180,
              height: 40,
              points: [
                pointFrom<LocalPoint>(0, 0),
                pointFrom<LocalPoint>(90, 20),
                pointFrom<LocalPoint>(180, 40),
              ],
              boundElements: [{ id: tid, type: "text" }],
              seed: 250_000 + i,
            })
          : newElement({
              type:
                kind === 0 ? "rectangle" : kind === 1 ? "diamond" : "ellipse",
              x: (i % 20) * 220,
              y: Math.floor(i / 20) * 140,
              width: 160 + (i % 5) * 20,
              height: 90 + (i % 3) * 15,
              boundElements: [{ id: tid, type: "text" }],
              seed: 250_000 + i,
            })
      ) as Mutable<NonDeletedExcalidrawElement>;
      container.id = cid;
      const originalText =
        i % 5 === 0
          ? mixedParagraphs21a[i % mixedParagraphs21a.length]
          : `Component-${i}: renders cached layout-blocks and keeps bound-text aligned`;
      const txt = newTextElement({
        x: container.x + 10,
        y: container.y + 10,
        text: originalText,
        originalText,
        containerId: cid,
        fontSize: 20,
        fontFamily: DEFAULT_FONT_FAMILY,
        seed: 251_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      txt.id = tid;
      textSceneEls21a.push(container, txt);
      textPairs21a.push({ container, text: txt });
    }
    const textScene21a = new Scene(syncInvalidIndices(textSceneEls21a), {
      skipValidation: true,
    });
    const textSceneMap21a = textScene21a.getNonDeletedElementsMap();

    let textHash21a = 0;
    const bench21a1 = measureBenchmark(
      "21a1. textMeasurements.ts CJK sparse-array cliff (getApproxMinLineWidth/Min/Max x 600 after CJK)",
      1,
      5,
      () => {
        charWidth.clearCache(font21a);
        // Populate charWidth with high CJK code points (U+4E2D = 20013, U+9F99 = 40857)
        charWidth.calculate("A", font21a);
        charWidth.calculate(" ", font21a);
        charWidth.calculate("中", font21a);
        charWidth.calculate("龙", font21a);
        let h = 2166136261;
        for (let i = 0; i < 600; i++) {
          h = hashNum21(h, getApproxMinLineWidth(font21a, lineHeight21a));
          h = hashNum21(h, getMinCharWidth(font21a));
          h = hashNum21(h, getMaxCharWidth(font21a));
        }
        textHash21a = h;
      },
    );

    let wrapHash21a2 = 0;
    const bench21a2 = measureBenchmark(
      "21a2. textWrapping.ts + textElement.ts (240 ASCII + 60 CJK/emoji wrap/measure + 120 redraw/resize)",
      1,
      3,
      () => {
        let h = 2166136261;
        for (let i = 0; i < asciiParagraphs21a.length; i++) {
          const maxW = 180 + (i % 4) * 60;
          const wrapped = wrapText(asciiParagraphs21a[i], font21a, maxW);
          const m = measureText(wrapped, font21a, lineHeight21a);
          h = hashStr21(h, wrapped);
          h = hashNum21(h, m.width);
          h = hashNum21(h, m.height);
        }
        for (let i = 0; i < mixedParagraphs21a.length; i++) {
          const lines = getWrappedTextLines(
            mixedParagraphs21a[i],
            font21a,
            200 + (i % 3) * 40,
          );
          h = hashNum21(h, lines.length);
          for (let j = 0; j < lines.length; j++) {
            h = hashStr21(h, lines[j].text);
            h = hashNum21(h, lines[j].start);
            h = hashNum21(h, lines[j].end);
          }
        }
        for (let i = 0; i < textPairs21a.length; i++) {
          const { container, text } = textPairs21a[i];
          redrawTextBoundingBox(text, container, textScene21a, undefined, {
            informMutation: false,
            elementsMap: textSceneMap21a,
          });
          if (i % 3 === 0) {
            handleBindTextResize(
              container,
              textScene21a,
              "se",
              false,
              false,
              false,
              undefined,
              false,
              textSceneMap21a,
            );
          }
          h = hashNum21(h, text.width);
          h = hashNum21(h, text.height);
          h = hashNum21(h, container.width);
          h = hashNum21(h, container.height);
        }
        wrapHash21a2 = h;
      },
    );

    // -------------------------------------------------------------------------
    // 21b. distance.ts: 5,000 mixed elements x 3 probes (15,000 distanceToElement calls)
    //   incl. rounded rects/diamonds (unrotated & rotated), ellipses, curved arrows, 120-pt freedraws
    // -------------------------------------------------------------------------
    const distEls21b: Mutable<NonDeletedExcalidrawElement>[] = [];
    for (let i = 0; i < 5_000; i++) {
      const col = i % 100;
      const row = Math.floor(i / 100);
      const x = col * 160;
      const y = row * 120;
      const seed = 260_000 + i;
      const kind = i % 25;
      if (kind < 10) {
        const el = newElement({
          type: "rectangle",
          x,
          y,
          width: 100 + (i % 4) * 20,
          height: 60 + (i % 3) * 15,
          angle: (i % 3 === 0 ? 0 : 0.35 + (i % 5) * 0.12) as Radians,
          roundness: i % 2 === 0 ? { type: ROUNDNESS.ADAPTIVE_RADIUS } : null,
          seed,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        el.id = `s13-d-${i}`;
        distEls21b.push(el);
      } else if (kind < 17) {
        const el = newElement({
          type: "diamond",
          x,
          y,
          width: 110 + (i % 4) * 15,
          height: 80 + (i % 3) * 15,
          angle: (i % 3 === 0 ? 0 : 0.25 + (i % 4) * 0.18) as Radians,
          roundness:
            i % 2 === 0 ? { type: ROUNDNESS.PROPORTIONAL_RADIUS } : null,
          seed,
        }) as Mutable<NonDeleted<ExcalidrawDiamondElement>>;
        el.id = `s13-d-${i}`;
        distEls21b.push(el);
      } else if (kind < 21) {
        const el = newElement({
          type: "ellipse",
          x,
          y,
          width: 100 + (i % 3) * 20,
          height: 70 + (i % 3) * 10,
          angle: (i % 2 === 0 ? 0 : 0.42) as Radians,
          seed,
        }) as Mutable<NonDeleted<ExcalidrawEllipseElement>>;
        el.id = `s13-d-${i}`;
        distEls21b.push(el);
      } else if (kind < 24) {
        const el = newArrowElement({
          type: "arrow",
          x,
          y,
          width: 110,
          height: 60,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(55, -20),
            pointFrom<LocalPoint>(110, 40),
          ],
          roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
          seed,
        }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
        el.id = `s13-d-${i}`;
        distEls21b.push(el);
      } else {
        // 200 freedraws with 60 points each (large stroke outline polygons)
        const pts: LocalPoint[] = [];
        for (let p = 0; p < 60; p++) {
          pts.push(
            pointFrom<LocalPoint>(p * 2, Math.sin(p * 0.35 + i) * 25 + p * 0.4),
          );
        }
        const el = newFreeDrawElement({
          type: "freedraw",
          x,
          y,
          points: pts,
          simulatePressure: true,
          seed,
        }) as Mutable<NonDeleted<ExcalidrawFreeDrawElement>>;
        el.id = `s13-d-${i}`;
        distEls21b.push(el);
      }
    }
    const distMap21b = arrayToMap(distEls21b) as ElementsMap;
    // Pre-warm linear/freedraw collision shapes once so we measure distance.ts itself
    for (let i = 0; i < distEls21b.length; i++) {
      const el = distEls21b[i];
      if (el.type === "arrow" || el.type === "freedraw") {
        distanceToElement(el, distMap21b, pointFrom<GlobalPoint>(el.x, el.y));
      }
    }
    const probeOffsets21b: ReadonlyArray<readonly [number, number]> = [
      [-12, 18],
      [52, 34],
      [135, -8],
    ];

    let distHash21b = 0;
    const bench21b = measureBenchmark(
      "21b. distance.ts 5,000 mixed elements x 3 probes (15,000 distanceToElement calls)",
      1,
      3,
      () => {
        let h = 2166136261;
        for (let p = 0; p < probeOffsets21b.length; p++) {
          const ox = probeOffsets21b[p][0];
          const oy = probeOffsets21b[p][1];
          for (let i = 0; i < distEls21b.length; i++) {
            const el = distEls21b[i];
            const d = distanceToElement(
              el,
              distMap21b,
              pointFrom<GlobalPoint>(el.x + ox, el.y + oy),
            );
            h = hashNum21(h, d);
          }
        }
        distHash21b = h;
      },
    );

    // -------------------------------------------------------------------------
    // 21c. sortElements.ts: 10,000 elements normalizeElementOrder (clean + fragmented)
    // -------------------------------------------------------------------------
    const cleanSort10k: Mutable<NonDeletedExcalidrawElement>[] = [];
    for (let i = 0; i < 1_000; i++) {
      const rect = newElement({
        type: "rectangle",
        x: (i % 50) * 120,
        y: Math.floor(i / 50) * 80,
        width: 90,
        height: 50,
        seed: 270_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rect.id = `s13-sc-${i}`;
      const txt = newTextElement({
        x: rect.x + 8,
        y: rect.y + 8,
        text: `S${i}`,
        containerId: rect.id,
        seed: 271_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      txt.id = `s13-st-${i}`;
      rect.boundElements = [{ id: txt.id, type: "text" }];
      cleanSort10k.push(rect, txt);
    }
    for (let i = 0; i < 8_000; i++) {
      const el = newElement({
        type: "rectangle",
        x: (i % 100) * 100,
        y: 2_000 + Math.floor(i / 100) * 70,
        width: 70,
        height: 40,
        seed: 272_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      el.id = `s13-sp-${i}`;
      cleanSort10k.push(el);
    }

    // Fragmented 10k: 200 interleaved 2-level groups + 1,000 separated bound texts
    const fragSort10k: Mutable<NonDeletedExcalidrawElement>[] = [];
    const detachedTexts: Mutable<NonDeleted<ExcalidrawTextElement>>[] = [];
    for (let i = 0; i < 1_000; i++) {
      const outerGrp = `s13-outer-${i % 100}` as GroupId;
      const innerGrp = `s13-inner-${i % 200}` as GroupId;
      const groupIds = i < 600 ? [innerGrp, outerGrp] : [outerGrp];
      const rect = newElement({
        type: "rectangle",
        x: (i % 50) * 120,
        y: Math.floor(i / 50) * 80,
        width: 90,
        height: 50,
        groupIds,
        seed: 280_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rect.id = `s13-fc-${i}`;
      const txt = newTextElement({
        x: rect.x + 8,
        y: rect.y + 8,
        text: `F${i}`,
        containerId: rect.id,
        groupIds,
        seed: 281_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      txt.id = `s13-ft-${i}`;
      rect.boundElements = [{ id: txt.id, type: "text" }];
      fragSort10k.push(rect);
      detachedTexts.push(txt);
    }
    for (let i = 0; i < 8_000; i++) {
      const el = newElement({
        type: "rectangle",
        x: (i % 100) * 100,
        y: 2_000 + Math.floor(i / 100) * 70,
        width: 70,
        height: 40,
        groupIds: i < 2_000 ? [`s13-outer-${i % 100}` as GroupId] : [],
        seed: 282_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      el.id = `s13-fp-${i}`;
      fragSort10k.push(el);
    }
    fragSort10k.push(...detachedTexts);

    let cleanSortHash21c = 0;
    const bench21c1 = measureBenchmark(
      "21c1. sortElements.ts 10k clean normalizeElementOrder x 15",
      1,
      3,
      () => {
        let h = 2166136261;
        for (let r = 0; r < 15; r++) {
          const out = normalizeElementOrder(cleanSort10k);
          h = hashNum21(h, out.length);
          for (let i = 0; i < out.length; i += 250) {
            h = hashStr21(h, out[i].id);
          }
        }
        cleanSortHash21c = h;
      },
    );

    let fragSortHash21c = 0;
    const bench21c2 = measureBenchmark(
      "21c2. sortElements.ts 10k fragmented groups + bound text normalizeElementOrder x 10",
      1,
      3,
      () => {
        let h = 2166136261;
        for (let r = 0; r < 10; r++) {
          const out = normalizeElementOrder(fragSort10k);
          h = hashNum21(h, out.length);
          for (let i = 0; i < out.length; i += 100) {
            h = hashStr21(h, out[i].id);
          }
        }
        fragSortHash21c = h;
      },
    );

    expect(bench21a1.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench21a2.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench21b.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench21c1.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench21c2.medianMs).toBeGreaterThanOrEqual(0);
    expect(normalizeBoundElementsOrder(cleanSort10k).length).toBe(10_000);
    expect(textHash21a).not.toBe(0);
    expect(wrapHash21a2).not.toBe(0);
    expect(distHash21b).not.toBe(0);
    expect(cleanSortHash21c).not.toBe(0);
    expect(fragSortHash21c).not.toBe(0);

    console.info(
      `[BENCH-DETAIL] Perf Shot #13 Baseline: 21a1(cjkHash=${textHash21a}), 21a2(wrapHash=${wrapHash21a2}), 21b(distHash=${distHash21b}), 21c1(cleanHash=${cleanSortHash21c}), 21c2(fragHash=${fragSortHash21c})`,
    );
  }, 60_000);

  it("22. Phase-3 Shot #14 Baseline (Bezier Kernel + Bulk Frame Delete/Group/Ungroup + Selection + Flowchart)", () => {
    const hashStr22 = (h: number, s: string | null | undefined): number => {
      if (!s) {
        return Math.imul(h ^ 0x9e3779b1, 16777619) >>> 0;
      }
      for (let i = 0; i < s.length; i++) {
        h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
      }
      return h;
    };
    const hashNum22 = (h: number, v: number): number => {
      const q = Number.isFinite(v) ? Math.round(v * 1e5) : -999999;
      return Math.imul(h ^ (q & 0xffffffff), 16777619) >>> 0;
    };

    // -------------------------------------------------------------------------
    // 22a. packages/math/src/curve.ts: distance, closest param, arc length & intersection
    // -------------------------------------------------------------------------
    const rand22 = createMulberry32(22_014);
    const curves22a = Array.from({ length: 240 }, (_, i) => {
      const bx = (i % 20) * 120;
      const by = Math.floor(i / 20) * 90;
      return curve<GlobalPoint>(
        pointFrom<GlobalPoint>(bx, by),
        pointFrom<GlobalPoint>(
          bx + 20 + rand22() * 90,
          by - 60 + rand22() * 120,
        ),
        pointFrom<GlobalPoint>(
          bx + 40 + rand22() * 90,
          by - 60 + rand22() * 120,
        ),
        pointFrom<GlobalPoint>(bx + 110, by + (rand22() - 0.5) * 60),
      );
    });
    const probeOffsets22a: ReadonlyArray<readonly [number, number]> = [
      [-10, 5],
      [25, -20],
      [55, 10],
      [85, 35],
      [120, -10],
      [50, -45],
      [60, 50],
      [10, 20],
    ];
    const segOffsets22a: ReadonlyArray<
      readonly [number, number, number, number]
    > = [
      [-10, 0, 120, 0],
      [55, -80, 55, 80],
      [10, -50, 100, 50],
      [20, 40, 90, -40],
      [0, -70, 110, -70],
      [35, -60, 75, 60],
    ];

    let curveHash22a = 0;
    const bench22a = measureBenchmark(
      "22a. curve.ts (240 curves: 1,920 dist/closest + 720 length/pointAt + 1,440 intersect)",
      1,
      3,
      () => {
        let h = 2166136261;
        for (let i = 0; i < curves22a.length; i++) {
          const c = curves22a[i];
          const ox = c[0][0];
          const oy = c[0][1];
          for (let p = 0; p < probeOffsets22a.length; p++) {
            const pt = pointFrom<GlobalPoint>(
              ox + probeOffsets22a[p][0],
              oy + probeOffsets22a[p][1],
            );
            h = hashNum22(h, curvePointDistance(c, pt));
            if ((p & 1) === 0) {
              h = hashNum22(h, curveClosestParameter(c, pt));
            }
          }
          const len = curveLength(c);
          h = hashNum22(h, len);
          h = hashNum22(h, curveLengthAtParameter(c, 0.37));
          const midPt = curvePointAtLength(c, 0.5, len);
          h = hashNum22(h, midPt[0]);
          h = hashNum22(h, midPt[1]);

          for (let s = 0; s < segOffsets22a.length; s++) {
            const so = segOffsets22a[s];
            const seg = lineSegment<GlobalPoint>(
              pointFrom<GlobalPoint>(ox + so[0], oy + so[1]),
              pointFrom<GlobalPoint>(ox + so[2], oy + so[3]),
            );
            const hits = curveIntersectLineSegment(c, seg);
            h = hashNum22(h, hits.length);
            for (let k = 0; k < hits.length; k++) {
              h = hashNum22(h, hits[k][0]);
              h = hashNum22(h, hits[k][1]);
            }
          }
        }
        curveHash22a = h;
      },
    );

    // -------------------------------------------------------------------------
    // 22b1 & 22b2. actionDeleteSelected.tsx & actionGroup.tsx on 10,000-el framed/grouped scene
    // -------------------------------------------------------------------------
    const actionEls22b: Mutable<NonDeletedExcalidrawElement>[] = [];
    const frames22b: Mutable<NonDeleted<ExcalidrawFrameElement>>[] = [];
    for (let f = 0; f < 100; f++) {
      const frame = newFrameElement({
        x: (f % 10) * 600,
        y: Math.floor(f / 10) * 450,
        width: 520,
        height: 380,
        name: `F${f}`,
        seed: 290_000 + f,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      frame.id = `s14-frame-${f}`;
      frames22b.push(frame);
      actionEls22b.push(frame);
    }

    // 2,000 framed children (20 per frame; first 60 frames hold nested groups)
    const nestedOuterGroupIds22b: Record<GroupId, true> = {};
    const nestedSelectedIds22b: Record<string, true> = {};
    for (let f = 0; f < 100; f++) {
      const frame = frames22b[f];
      for (let c = 0; c < 20; c++) {
        const outerG = `s14-outer-${f}` as GroupId;
        const innerG = `s14-inner-${f}-${c >> 2}` as GroupId;
        const groupIds = f < 60 && c < 12 ? [innerG, outerG] : [];
        const child = newElement({
          type: "rectangle",
          x: frame.x + 20 + (c % 5) * 90,
          y: frame.y + 20 + Math.floor(c / 5) * 80,
          width: 65,
          height: 50,
          frameId: frame.id,
          groupIds,
          seed: 291_000 + f * 20 + c,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        child.id = `s14-fc-${f}-${c}`;
        actionEls22b.push(child);
        if (groupIds.length > 0) {
          nestedOuterGroupIds22b[outerG] = true;
          nestedSelectedIds22b[child.id] = true;
        }
      }
    }

    // 7,900 plain elements (total = 10,000)
    for (let i = 0; i < 7_900; i++) {
      const el = newElement({
        type: "rectangle",
        x: (i % 100) * 120,
        y: 5_000 + Math.floor(i / 100) * 80,
        width: 70,
        height: 40,
        seed: 295_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      el.id = `s14-plain-${i}`;
      actionEls22b.push(el);
    }

    const syncedActionEls22b = syncInvalidIndices(actionEls22b);
    const actionScene22b = new Scene(syncedActionEls22b, {
      skipValidation: true,
    });
    const allFramesSelectedIds: Record<string, true> = {};
    for (let f = 0; f < 100; f++) {
      allFramesSelectedIds[frames22b[f].id] = true;
    }

    const baseAppState22b: AppState = {
      ...getDefaultAppState(),
      width: 1440,
      height: 900,
      offsetTop: 0,
      offsetLeft: 0,
      zoom: { value: 1 as NormalizedZoomValue },
    };
    const mockApp22b = {
      scene: actionScene22b,
      state: baseAppState22b,
    } as unknown as AppClassProperties;

    const delAppState22b: AppState = {
      ...baseAppState22b,
      selectedElementIds: allFramesSelectedIds,
    };

    let delHash22b1 = 0;
    const bench22b1 = measureBenchmark(
      "22b1. actionDeleteSelected.tsx bulk delete 100 frames (unframing 2k children in 10k scene x 3)",
      1,
      3,
      () => {
        let h = 2166136261;
        for (let r = 0; r < 3; r++) {
          const res = actionDeleteSelected.perform(
            syncedActionEls22b,
            delAppState22b,
            { withFrameChildren: false },
            mockApp22b,
          );
          if (res && !("then" in res) && res.elements) {
            let delCount = 0;
            let unframedCount = 0;
            for (let i = 0; i < res.elements.length; i++) {
              const el = res.elements[i];
              if (el.isDeleted) {
                delCount++;
              } else if (
                syncedActionEls22b[i].frameId !== null &&
                el.frameId === null
              ) {
                unframedCount++;
              }
            }
            h = hashNum22(h, delCount);
            h = hashNum22(h, unframedCount);
            h = hashNum22(
              h,
              Object.keys(res.appState?.selectedElementIds ?? {}).length,
            );
          }
        }
        delHash22b1 = h;
      },
    );

    const ungroupAppState22b: AppState = {
      ...baseAppState22b,
      selectedElementIds: nestedSelectedIds22b,
      selectedGroupIds: nestedOuterGroupIds22b,
    };

    let groupHash22b2 = 0;
    const bench22b2 = measureBenchmark(
      "22b2. actionGroup.tsx (6x enableActionGroup 100 frames + 20x canUngroup + 2x ungroup 60 nested groups in 10k)",
      1,
      3,
      () => {
        let h = 2166136261;
        for (let r = 0; r < 6; r++) {
          const canGrp = actionGroup.predicate!(
            syncedActionEls22b,
            delAppState22b,
            mockApp22b.props ?? ({} as never),
            mockApp22b,
          );
          h = hashNum22(h, canGrp ? 1 : 0);
        }
        for (let r = 0; r < 20; r++) {
          const canUngrp = actionUngroup.predicate!(
            syncedActionEls22b,
            ungroupAppState22b,
            mockApp22b.props ?? ({} as never),
            mockApp22b,
          );
          h = hashNum22(h, canUngrp ? 1 : 0);
        }
        for (let r = 0; r < 2; r++) {
          const res = actionUngroup.perform(
            syncedActionEls22b,
            ungroupAppState22b,
            null,
            mockApp22b,
          );
          if (res && !("then" in res) && res.elements) {
            let groupLenSum = 0;
            for (let i = 0; i < 2_100; i += 5) {
              groupLenSum += res.elements[i].groupIds.length;
            }
            h = hashNum22(h, groupLenSum);
            h = hashNum22(
              h,
              Object.keys(res.appState?.selectedGroupIds ?? {}).length,
            );
          }
        }
        groupHash22b2 = h;
      },
    );

    // -------------------------------------------------------------------------
    // 22c1 & 22c2. App.selection.ts & flowchart.ts on 10,000-element scene
    // -------------------------------------------------------------------------
    const selFlowEls22c: Mutable<NonDeletedExcalidrawElement>[] = [];
    const flowNodes22c: Mutable<NonDeleted<ExcalidrawRectangleElement>>[] = [];
    for (let i = 0; i < 40; i++) {
      const node = newElement({
        type: "rectangle",
        x: (i % 8) * 260,
        y: Math.floor(i / 8) * 220,
        width: 120,
        height: 60,
        seed: 300_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      node.id = `s14-fn-${i}`;
      flowNodes22c.push(node);
      selFlowEls22c.push(node);
    }
    const flowArrows22c: Mutable<NonDeleted<ExcalidrawArrowElement>>[] = [];
    for (let i = 0; i < 39; i++) {
      const src = flowNodes22c[i];
      const dst = flowNodes22c[i + 1];
      const arr = newArrowElement({
        type: "arrow",
        x: src.x + 120,
        y: src.y + 30,
        width: dst.x - (src.x + 120),
        height: dst.y - src.y,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(dst.x - (src.x + 120), dst.y - src.y),
        ],
        elbowed: true,
        seed: 301_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arr.id = `s14-fa-${i}`;
      arr.startBinding = {
        elementId: src.id,
        mode: "orbit",
        fixedPoint: [1, 0.5001],
      };
      arr.endBinding = {
        elementId: dst.id,
        mode: "orbit",
        fixedPoint: [0, 0.5001],
      };
      src.boundElements = [
        ...(src.boundElements ?? []),
        { id: arr.id, type: "arrow" },
      ];
      dst.boundElements = [
        ...(dst.boundElements ?? []),
        { id: arr.id, type: "arrow" },
      ];
      flowArrows22c.push(arr);
      selFlowEls22c.push(arr);
    }
    for (let i = 0; i < 9_921; i++) {
      const el = newElement({
        type: "rectangle",
        x: (i % 100) * 140,
        y: 2_000 + Math.floor(i / 100) * 90,
        width: 80,
        height: 50,
        seed: 302_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      el.id = `s14-bg-${i}`;
      selFlowEls22c.push(el);
    }
    const syncedFlow22c = syncInvalidIndices(selFlowEls22c);
    const flowScene22c = new Scene(syncedFlow22c, { skipValidation: true });
    const flowMap22c = flowScene22c.getNonDeletedElementsMap();
    const nonDeletedFlow22c = flowScene22c.getNonDeletedElements();

    let selHash22c1 = 0;
    const bench22c1 = measureBenchmark(
      "22c1. App.selection.ts 10k ungrouped selection + lone arrow LinearElementEditor x 40",
      1,
      3,
      () => {
        let h = 2166136261;
        for (let i = 0; i < 40; i++) {
          selectGroupsForSelectedElements.clearCache();
          const target =
            i % 2 === 0
              ? flowArrows22c[i % flowArrows22c.length]
              : flowNodes22c[i % flowNodes22c.length];
          const nextSel = getSelectionStateForElements(
            [target],
            nonDeletedFlow22c,
            baseAppState22b,
          );
          h = hashStr22(h, nextSel.selectedLinearElement?.elementId ?? null);
          h = hashNum22(h, Object.keys(nextSel.selectedElementIds).length);
          h = hashNum22(h, Object.keys(nextSel.selectedGroupIds).length);
        }
        selHash22c1 = h;
      },
    );

    const navigator22c = new FlowChartNavigator();
    let flowHash22c2 = 0;
    const bench22c2 = measureBenchmark(
      "22c2. flowchart.ts 10k scene (5x addNewNodes(8) + 20x exploreByDirection + 40x isNodeInFlowchart)",
      1,
      3,
      () => {
        let h = 2166136261;
        const startNode = flowNodes22c[7];
        for (let r = 0; r < 5; r++) {
          const { nodes, crossStart } = addNewNodes(
            startNode,
            baseAppState22b,
            "right",
            flowScene22c,
            8,
          );
          h = hashNum22(h, nodes.length);
          h = hashNum22(h, crossStart);
          for (let k = 0; k < nodes.length; k++) {
            h = hashNum22(h, nodes[k].x);
            h = hashNum22(h, nodes[k].y);
          }
        }
        for (let i = 0; i < 20; i++) {
          const dir = (["right", "down", "left", "up"] as const)[i % 4];
          const nextId = navigator22c.exploreByDirection(
            flowNodes22c[i % flowNodes22c.length],
            flowMap22c,
            dir,
          );
          h = hashStr22(h, nextId);
        }
        for (let i = 0; i < 40; i++) {
          const inChart = isNodeInFlowchart(
            flowNodes22c[i % flowNodes22c.length],
            flowMap22c,
          );
          h = hashNum22(h, inChart ? 1 : 0);
        }
        flowHash22c2 = h;
      },
    );

    expect(bench22a.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench22b1.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench22b2.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench22c1.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench22c2.medianMs).toBeGreaterThanOrEqual(0);
    expect(curveHash22a).not.toBe(0);
    expect(delHash22b1).not.toBe(0);
    expect(groupHash22b2).not.toBe(0);
    expect(selHash22c1).not.toBe(0);
    expect(flowHash22c2).not.toBe(0);

    console.info(
      `[BENCH-DETAIL] Perf Shot #14 Baseline: 22a(curveHash=${curveHash22a}), 22b1(delHash=${delHash22b1}), 22b2(groupHash=${groupHash22b2}), 22c1(selHash=${selHash22c1}), 22c2(flowHash=${flowHash22c2})`,
    );
  }, 60_000);

  it("23. Phase-3 Shot #15 Baseline (Bulk Flip + Segment/Polygon Math + Export Prep + Collision Shape + Styles Panel)", async () => {
    const hashStr23 = (h: number, s: string | null | undefined): number => {
      if (!s) {
        return Math.imul(h ^ 0x9e3779b1, 16777619) >>> 0;
      }
      for (let i = 0; i < s.length; i++) {
        h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
      }
      return h;
    };
    const hashNum23 = (h: number, v: number): number => {
      const q = Number.isFinite(v) ? Math.round(v * 1e5) : -999999;
      return Math.imul(h ^ (q & 0xffffffff), 16777619) >>> 0;
    };

    // -------------------------------------------------------------------------
    // 23a. actionFlip.ts: 10k scene single-el flip x 10 + 1,200-el bulk flip x 2
    // -------------------------------------------------------------------------
    const buildFlipScene23a = () => {
      const els: Mutable<NonDeletedExcalidrawElement>[] = [];
      const bulkSelIds: Record<string, true> = {};
      for (let i = 0; i < 1_200; i++) {
        if (i % 6 === 5) {
          const elbow = newArrowElement({
            type: "arrow",
            x: (i % 40) * 120,
            y: Math.floor(i / 40) * 90,
            width: 80,
            height: 40,
            points: [
              pointFrom<LocalPoint>(0, 0),
              pointFrom<LocalPoint>(40, 0),
              pointFrom<LocalPoint>(40, 40),
              pointFrom<LocalPoint>(80, 40),
            ],
            elbowed: true,
            roundness: null,
            seed: 310_000 + i,
          }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
          elbow.id = `s15-fe-${i}`;
          els.push(elbow);
          bulkSelIds[elbow.id] = true;
        } else {
          const rect = newElement({
            type: "rectangle",
            x: (i % 40) * 120,
            y: Math.floor(i / 40) * 90,
            width: 80,
            height: 50,
            angle: (i % 3 === 0 ? 0.2 : 0) as Radians,
            seed: 310_000 + i,
          }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
          rect.id = `s15-fr-${i}`;
          els.push(rect);
          bulkSelIds[rect.id] = true;
        }
      }
      for (let i = 0; i < 8_800; i++) {
        const bg = newElement({
          type: "rectangle",
          x: (i % 100) * 120,
          y: 3_500 + Math.floor(i / 100) * 80,
          width: 70,
          height: 40,
          seed: 315_000 + i,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        bg.id = `s15-fbg-${i}`;
        els.push(bg);
      }
      const synced = syncInvalidIndices(els);
      const scene = new Scene(synced, { skipValidation: true });
      return { synced, scene, bulkSelIds };
    };

    const flipData23a = buildFlipScene23a();
    const baseState23: AppState = {
      ...getDefaultAppState(),
      width: 1440,
      height: 900,
      offsetTop: 0,
      offsetLeft: 0,
      zoom: { value: 1 as NormalizedZoomValue },
    };
    const flipApp23a = {
      scene: flipData23a.scene,
      state: baseState23,
    } as unknown as AppClassProperties;
    const singleFlipState23a: AppState = {
      ...baseState23,
      selectedElementIds: { [flipData23a.synced[0].id]: true },
    };
    const bulkFlipState23a: AppState = {
      ...baseState23,
      selectedElementIds: flipData23a.bulkSelIds,
    };

    let flipHash23a = 0;
    const bench23a = measureBenchmark(
      "23a. actionFlip.ts 10k scene (10x single-el flipH + 2x 1,200-el bulk flipV)",
      1,
      3,
      () => {
        let h = 2166136261;
        const els = flipData23a.scene.getElementsIncludingDeleted();
        for (let r = 0; r < 10; r++) {
          const res = actionFlipHorizontal.perform(
            els,
            singleFlipState23a,
            null,
            flipApp23a,
          );
          if (res && !("then" in res) && res.elements) {
            h = hashNum23(h, res.elements[0].x);
            h = hashNum23(h, res.elements[0].angle);
          }
        }
        for (let r = 0; r < 2; r++) {
          const res = actionFlipVertical.perform(
            els,
            bulkFlipState23a,
            null,
            flipApp23a,
          );
          if (res && !("then" in res) && res.elements) {
            for (let i = 0; i < 1_200; i += 40) {
              h = hashNum23(h, res.elements[i].x);
              h = hashNum23(h, res.elements[i].y);
              h = hashNum23(h, res.elements[i].angle);
            }
          }
        }
        flipHash23a = h;
      },
    );

    // -------------------------------------------------------------------------
    // 23b. segment.ts + polygon.ts: 30,000 distanceToLineSegment + polygon ops
    // -------------------------------------------------------------------------
    const segs23b = Array.from({ length: 300 }, (_, i) =>
      lineSegment<GlobalPoint>(
        pointFrom<GlobalPoint>((i % 30) * 40, Math.floor(i / 30) * 35),
        pointFrom<GlobalPoint>(
          (i % 30) * 40 + 30 + (i % 7) * 5,
          Math.floor(i / 30) * 35 + 15 - (i % 5) * 6,
        ),
      ),
    );
    const polyPts23b: GlobalPoint[] = [];
    for (let i = 0; i < 120; i++) {
      const a = (i / 120) * Math.PI * 2;
      const r = 100 + (i % 5) * 12;
      polyPts23b.push(pointFrom<GlobalPoint>(Math.cos(a) * r, Math.sin(a) * r));
    }
    polyPts23b.push(pointFrom<GlobalPoint>(polyPts23b[0][0], polyPts23b[0][1]));

    let geomHash23b = 0;
    const bench23b = measureBenchmark(
      "23b. segment.ts + polygon.ts (30k distanceToLineSegment + 1k nonZero + 500 signedArea)",
      1,
      5,
      () => {
        let h = 2166136261;
        for (let p = 0; p < 100; p++) {
          const pt = pointFrom<GlobalPoint>((p % 25) * 48 + 12, (p >> 2) * 14);
          for (let i = 0; i < segs23b.length; i++) {
            h = hashNum23(h, distanceToLineSegment(pt, segs23b[i]));
          }
        }
        for (let p = 0; p < 1_000; p++) {
          const pt = pointFrom<GlobalPoint>(
            ((p % 40) - 20) * 8,
            (Math.floor(p / 40) - 12) * 10,
          );
          h = hashNum23(h, polygonIncludesPointNonZero(pt, polyPts23b) ? 1 : 0);
        }
        for (let r = 0; r < 500; r++) {
          h = hashNum23(h, polygonSignedArea(polyPts23b));
        }
        geomHash23b = h;
      },
    );

    // -------------------------------------------------------------------------
    // 23c. scene/export.ts: exportScene(svg) prep on 2,000-el frameless scene x 2
    // -------------------------------------------------------------------------
    const exportEls23c: Mutable<NonDeletedExcalidrawElement>[] = [];
    for (let i = 0; i < 2_000; i++) {
      const el = newElement({
        type: i % 3 === 0 ? "rectangle" : i % 3 === 1 ? "ellipse" : "diamond",
        x: (i % 50) * 110,
        y: Math.floor(i / 50) * 80,
        width: 80,
        height: 50,
        seed: 320_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      el.id = `s15-exp-${i}`;
      exportEls23c.push(el);
    }
    const syncedExport23c = syncInvalidIndices(exportEls23c);
    // Warm RoughJS shapes so we isolate scene/export.ts overhead
    await exportScene({
      type: "svg",
      data: { elements: syncedExport23c, appState: baseState23 },
      config: { skipInliningFonts: true },
    });

    let exportHash23c = 0;
    const exportSamples23c: number[] = [];
    for (let m = 0; m < 3; m++) {
      const t0 = performance.now();
      let h = 2166136261;
      for (let r = 0; r < 2; r++) {
        const svg = await exportScene({
          type: "svg",
          data: { elements: syncedExport23c, appState: baseState23 },
          config: { skipInliningFonts: true },
        });
        const html = svg.outerHTML;
        h = hashNum23(h, html.length);
        h = hashStr23(h, html.slice(0, 512));
        h = hashStr23(h, html.slice(-512));
      }
      exportSamples23c.push(performance.now() - t0);
      exportHash23c = h;
    }
    exportSamples23c.sort((a, b) => a - b);
    console.info(
      `[BENCH] | 23c. scene/export.ts exportScene(svg) 2,000-el frameless x 2 | median: ${exportSamples23c[1].toFixed(
        2,
      )} ms | min: ${exportSamples23c[0].toFixed(
        2,
      )} ms | max: ${exportSamples23c[2].toFixed(2)} ms | runs: 1w/3m |`,
    );

    // -------------------------------------------------------------------------
    // 23d. shape.ts: generateLinearCollisionShape on unrotated lines & freedraws
    // -------------------------------------------------------------------------
    const collisionEls23d: Array<
      ExcalidrawLineElement | ExcalidrawFreeDrawElement
    > = [];
    for (let i = 0; i < 150; i++) {
      const pts: LocalPoint[] = [];
      for (let p = 0; p < 20; p++) {
        pts.push(pointFrom<LocalPoint>(p * 12, Math.sin(p + i) * 15));
      }
      const line = newLinearElement({
        type: "line",
        x: i * 10,
        y: i * 5,
        width: 240,
        height: 30,
        points: pts,
        roundness: null,
        angle: 0 as Radians,
        seed: 330_000 + i,
      }) as Mutable<ExcalidrawLineElement>;
      line.id = `s15-cl-${i}`;
      collisionEls23d.push(line);
    }
    for (let i = 0; i < 60; i++) {
      const pts: LocalPoint[] = [];
      for (let p = 0; p < 60; p++) {
        pts.push(pointFrom<LocalPoint>(p * 3, Math.cos(p * 0.3 + i) * 20));
      }
      const fd = newFreeDrawElement({
        type: "freedraw",
        x: i * 15,
        y: 500 + i * 8,
        points: pts,
        simulatePressure: true,
        angle: 0 as Radians,
        strokeOptions:
          i % 3 === 0
            ? { variability: "constant", streamline: 0.5 }
            : { variability: "variable", streamline: 0.5 },
        seed: 331_000 + i,
      }) as Mutable<ExcalidrawFreeDrawElement>;
      fd.id = `s15-cfd-${i}`;
      collisionEls23d.push(fd);
    }
    const collisionMap23d = arrayToMap(collisionEls23d) as ElementsMap;

    let shapeHash23d = 0;
    const bench23d = measureBenchmark(
      "23d. shape.ts generateLinearCollisionShape (150 unrotated lines + 60 freedraws x 3)",
      1,
      3,
      () => {
        let h = 2166136261;
        for (let r = 0; r < 3; r++) {
          for (let i = 0; i < collisionEls23d.length; i++) {
            const ops = generateLinearCollisionShape(
              collisionEls23d[i],
              collisionMap23d,
            );
            h = hashNum23(h, ops.length);
            if (ops.length > 0) {
              const last = ops[ops.length - 1];
              h = hashNum23(h, last.data[0] ?? 0);
              h = hashNum23(h, last.data[1] ?? 0);
            }
          }
        }
        shapeHash23d = h;
      },
    );

    // -------------------------------------------------------------------------
    // 23e. actionProperties.tsx: 40x getFormValue (5k sel) + 6x changeProperty + 3x changeFontSize in 10k
    // -------------------------------------------------------------------------
    const propEls23e: Mutable<NonDeletedExcalidrawElement>[] = [];
    const sel5kIds23e: Record<string, true> = {};
    const sel50TextIds23e: Record<string, true> = {};
    for (let i = 0; i < 300; i++) {
      const txt = newTextElement({
        x: (i % 30) * 140,
        y: Math.floor(i / 30) * 70,
        text: `Label ${i}`,
        originalText: `Label ${i}`,
        fontSize: 20,
        fontFamily: DEFAULT_FONT_FAMILY,
        seed: 340_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      txt.id = `s15-pt-${i}`;
      propEls23e.push(txt);
      sel5kIds23e[txt.id] = true;
      if (i < 50) {
        sel50TextIds23e[txt.id] = true;
      }
    }
    for (let i = 0; i < 9_700; i++) {
      const el = newElement({
        type: "rectangle",
        x: (i % 100) * 110,
        y: 1_000 + Math.floor(i / 100) * 70,
        width: 75,
        height: 45,
        strokeColor: "#1e1e1e",
        seed: 341_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      el.id = `s15-pr-${i}`;
      propEls23e.push(el);
      if (i < 4_700) {
        sel5kIds23e[el.id] = true;
      }
    }
    const syncedProp23e = syncInvalidIndices(propEls23e);
    const propScene23e = new Scene(syncedProp23e, { skipValidation: true });
    const sel5kState23e: AppState = {
      ...baseState23,
      selectedElementIds: sel5kIds23e,
    };
    const sel50TextState23e: AppState = {
      ...baseState23,
      selectedElementIds: sel50TextIds23e,
    };
    const propApp23e = {
      scene: propScene23e,
      state: sel5kState23e,
    } as unknown as AppClassProperties;

    let propsHash23e = 0;
    const bench23e = measureBenchmark(
      "23e. actionProperties.tsx (40x getFormValue 5k sel + 6x changeProperty + 3x changeFontSize in 10k)",
      1,
      3,
      () => {
        let h = 2166136261;
        const sceneEls = propScene23e.getElementsIncludingDeleted();
        for (let r = 0; r < 40; r++) {
          const val = getFormValue(
            sceneEls,
            propApp23e,
            (el) => el.strokeColor,
            true,
            "#000000",
          );
          h = hashStr23(h, val);
        }
        for (let r = 0; r < 6; r++) {
          const color = r % 2 === 0 ? "#e03131" : "#1971c2";
          const next = changeProperty(sceneEls, sel5kState23e, (el) =>
            newElementWith(el, { strokeColor: color }),
          );
          h = hashStr23(h, next[0].strokeColor);
          h = hashStr23(h, next[4_999].strokeColor);
          h = hashStr23(h, next[9_999].strokeColor);
        }
        for (let r = 0; r < 3; r++) {
          const res = actionChangeFontSize.perform(
            sceneEls,
            sel50TextState23e,
            28,
            propApp23e,
          );
          if (res && !("then" in res) && res.elements) {
            const firstTxt = res.elements[0] as ExcalidrawTextElement;
            h = hashNum23(h, firstTxt.fontSize);
            h = hashNum23(h, firstTxt.height);
          }
        }
        propsHash23e = h;
      },
    );

    expect(bench23a.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench23b.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench23d.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench23e.medianMs).toBeGreaterThanOrEqual(0);
    expect(flipHash23a).not.toBe(0);
    expect(geomHash23b).not.toBe(0);
    expect(exportHash23c).not.toBe(0);
    expect(shapeHash23d).not.toBe(0);
    expect(propsHash23e).not.toBe(0);

    console.info(
      `[BENCH-DETAIL] Perf Shot #15 Baseline: 23a(flipHash=${flipHash23a}), 23b(geomHash=${geomHash23b}), 23c(exportHash=${exportHash23c}), 23d(shapeHash=${shapeHash23d}), 23e(propsHash=${propsHash23e})`,
    );
  }, 60_000);

  it("24. Phase-3 Shot #16 Baseline (Eraser Trail + Lasso Trail + Paste Styles + Align/Distribute Panel & Predicates)", () => {
    const hashStr24 = (h: number, s: string): number => {
      for (let i = 0; i < s.length; i++) {
        h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
      }
      return h;
    };
    const hashNum24 = (h: number, v: number): number => {
      const q = Number.isFinite(v) ? Math.round(v * 1e4) : -999999;
      return Math.imul(h ^ (q & 0xffffffff), 16777619) >>> 0;
    };

    const baseState24: AppState = {
      ...getDefaultAppState(),
      width: 1440,
      height: 900,
      offsetTop: 0,
      offsetLeft: 0,
      zoom: { value: 1 as NormalizedZoomValue },
    };

    // -------------------------------------------------------------------------
    // 24a. eraser/index.ts: 10k scene (2k visible incl. 200 freedraws, 200 grouped,
    //      50 locked-bound-text containers) -> 40 erase points + 10 restore points
    // -------------------------------------------------------------------------
    const eraserEls24a: Mutable<NonDeletedExcalidrawElement>[] = [];
    for (let i = 0; i < 200; i++) {
      const pts: LocalPoint[] = [];
      for (let p = 0; p < 30; p++) {
        pts.push(pointFrom<LocalPoint>(p * 2.5, Math.sin(p * 0.4 + i) * 12));
      }
      const fd = newFreeDrawElement({
        type: "freedraw",
        x: (i % 20) * 140,
        y: Math.floor(i / 20) * 110,
        points: pts,
        simulatePressure: true,
        angle: 0 as Radians,
        seed: 410_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawFreeDrawElement>>;
      fd.id = `s16-efd-${i}`;
      eraserEls24a.push(fd);
    }
    for (let i = 0; i < 50; i++) {
      const box = newElement({
        type: "rectangle",
        x: (i % 10) * 160 + 20,
        y: 1_200 + Math.floor(i / 10) * 100,
        width: 90,
        height: 55,
        seed: 411_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      box.id = `s16-elc-${i}`;
      const lockedLbl = newTextElement({
        x: box.x + 10,
        y: box.y + 12,
        text: `L${i}`,
        containerId: box.id,
        locked: true,
        seed: 411_500 + i,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      lockedLbl.id = `s16-ellt-${i}`;
      box.boundElements = [{ id: lockedLbl.id, type: "text" }];
      eraserEls24a.push(box, lockedLbl);
    }
    for (let i = 0; i < 1_700; i++) {
      const rect = newElement({
        type: i % 4 === 0 ? "ellipse" : "rectangle",
        x: (i % 40) * 95 + 10,
        y: Math.floor(i / 40) * 75 + 10,
        width: 65,
        height: 45,
        groupIds: i < 200 ? [`s16-eg-${Math.floor(i / 4)}` as GroupId] : [],
        seed: 412_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rect.id = `s16-er-${i}`;
      eraserEls24a.push(rect);
    }
    for (let i = 0; i < 8_000; i++) {
      const far = newElement({
        type: "rectangle",
        x: 6_000 + (i % 100) * 100,
        y: 6_000 + Math.floor(i / 100) * 80,
        width: 60,
        height: 40,
        seed: 415_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      far.id = `s16-efar-${i}`;
      eraserEls24a.push(far);
    }
    const syncedEraser24a = syncInvalidIndices(eraserEls24a);
    const eraserScene24a = new Scene(syncedEraser24a, { skipValidation: true });
    const visibleEraser24a = syncedEraser24a.slice(0, 2_000);
    const eraserApp24a = {
      scene: eraserScene24a,
      state: baseState24,
      visibleElements: visibleEraser24a,
    } as unknown as App;

    let eraserHash24a = 0;
    const bench24a = measureBenchmark(
      "24a. eraser/index.ts 10k scene (2k visible, 40 erase + 10 restore pts)",
      1,
      3,
      () => {
        const trail = new EraserTrail(eraserApp24a);
        let h = 2166136261;
        try {
          trail.startPath(15, 20);
          let lastIds: string[] = [];
          for (let p = 1; p <= 40; p++) {
            lastIds = trail.addPointToPath(
              15 + p * 38,
              20 + p * 22 + Math.sin(p) * 30,
              false,
            );
          }
          for (let p = 40; p >= 31; p--) {
            lastIds = trail.addPointToPath(
              15 + p * 38,
              20 + p * 22 + Math.sin(p) * 30,
              true,
            );
          }
          const sorted = [...lastIds].sort();
          h = hashNum24(h, sorted.length);
          for (let i = 0; i < sorted.length; i++) {
            h = hashStr24(h, sorted[i]);
          }
        } finally {
          trail.endPath();
          trail.stop();
        }
        eraserHash24a = h;
      },
    );

    // -------------------------------------------------------------------------
    // 24b. lasso/index.ts + lasso/utils.ts: 10k scene (2k visible, 100 groups,
    //      5 frames) -> 30-pt contain lasso + 15-pt overlap lasso
    // -------------------------------------------------------------------------
    const lassoEls24b: Mutable<NonDeletedExcalidrawElement>[] = [];
    const lassoFrames: ExcalidrawFrameElement[] = [];
    for (let f = 0; f < 5; f++) {
      const fr = newFrameElement({
        x: 100 + f * 260,
        y: 100,
        width: 220,
        height: 220,
        seed: 420_000 + f,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      fr.id = `s16-lf-${f}`;
      lassoFrames.push(fr);
      lassoEls24b.push(fr);
    }
    for (let i = 0; i < 1_995; i++) {
      const inFrame = i < 50 ? lassoFrames[i % 5] : null;
      const rect = newElement({
        type: i % 5 === 0 ? "diamond" : i % 3 === 0 ? "ellipse" : "rectangle",
        x: inFrame ? inFrame.x + 20 + (i % 5) * 45 : (i % 45) * 90 + 30,
        y: inFrame
          ? inFrame.y + 30 + (i % 3) * 60
          : 380 + Math.floor(i / 45) * 70,
        width: 55,
        height: 40,
        frameId: inFrame ? inFrame.id : null,
        groupIds:
          i >= 50 && i < 450
            ? [`s16-lg-${Math.floor((i - 50) / 4)}` as GroupId]
            : [],
        seed: 421_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rect.id = `s16-lr-${i}`;
      lassoEls24b.push(rect);
    }
    for (let i = 0; i < 8_000; i++) {
      const far = newElement({
        type: "rectangle",
        x: 7_000 + (i % 100) * 100,
        y: 7_000 + Math.floor(i / 100) * 80,
        width: 60,
        height: 40,
        groupIds: i < 800 ? [`s16-lbg-${Math.floor(i / 4)}` as GroupId] : [],
        seed: 425_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      far.id = `s16-lfar-${i}`;
      lassoEls24b.push(far);
    }
    const syncedLasso24b = syncInvalidIndices(lassoEls24b);
    const lassoScene24b = new Scene(syncedLasso24b, { skipValidation: true });
    const visibleLasso24b = syncedLasso24b.slice(0, 2_000);
    let lassoState24b: AppState = {
      ...baseState24,
      boxSelectionMode: "contain",
    };
    const lassoApp24b = {
      scene: lassoScene24b,
      get state() {
        return lassoState24b;
      },
      setState(
        updater:
          | Partial<AppState>
          | ((prev: AppState) => Partial<AppState> | null),
      ) {
        const patch =
          typeof updater === "function" ? updater(lassoState24b) : updater;
        if (patch) {
          lassoState24b = { ...lassoState24b, ...patch };
        }
      },
      visibleElements: visibleLasso24b,
      interactiveCanvas: null,
    } as unknown as App;

    let lassoHash24b = 0;
    const bench24b = measureBenchmark(
      "24b. lasso/{index,utils}.ts 10k scene (2k visible, 30-pt contain + 15-pt overlap)",
      1,
      3,
      () => {
        const trail = new LassoTrail(lassoApp24b);
        let h = 2166136261;
        try {
          lassoState24b = { ...baseState24, boxSelectionMode: "contain" };
          trail.startPath(250, 420);
          for (let p = 1; p <= 30; p++) {
            const angle = (p / 30) * Math.PI * 2;
            trail.addPointToPath(
              450 + Math.cos(angle) * 260,
              580 + Math.sin(angle) * 180,
            );
          }
          const containIds = Object.keys(lassoState24b.selectedElementIds)
            .filter((id) => lassoState24b.selectedElementIds[id])
            .sort();
          h = hashNum24(h, containIds.length);
          for (let i = 0; i < containIds.length; i++) {
            h = hashStr24(h, containIds[i]);
          }
          trail.endPath();

          lassoState24b = { ...baseState24, boxSelectionMode: "overlap" };
          trail.startPath(80, 80);
          for (let p = 1; p <= 15; p++) {
            const angle = (p / 15) * Math.PI * 2;
            trail.addPointToPath(
              380 + Math.cos(angle) * 240,
              220 + Math.sin(angle) * 160,
            );
          }
          const overlapIds = Object.keys(lassoState24b.selectedElementIds)
            .filter((id) => lassoState24b.selectedElementIds[id])
            .sort();
          h = hashNum24(h, overlapIds.length);
          for (let i = 0; i < overlapIds.length; i++) {
            h = hashStr24(h, overlapIds[i]);
          }
        } finally {
          trail.endPath();
          trail.stop();
        }
        lassoHash24b = h;
      },
    );

    // -------------------------------------------------------------------------
    // 24c. actionStyles.ts: 10k scene -> copyStyles + 8x pasteStyles (50 rects)
    //      + 4x pasteStyles (20 standalone texts)
    // -------------------------------------------------------------------------
    const styleEls24c: Mutable<NonDeletedExcalidrawElement>[] = [];
    const selRectIds24c: Record<string, true> = {};
    const selTextIds24c: Record<string, true> = {};
    const srcStyleRect = newElement({
      type: "rectangle",
      x: 0,
      y: 0,
      width: 90,
      height: 55,
      strokeColor: "#e03131",
      backgroundColor: "#ffc9c9",
      strokeWidth: 4,
      fillStyle: "cross-hatch",
      seed: 430_000,
    }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
    srcStyleRect.id = "s16-style-src-rect";
    styleEls24c.push(srcStyleRect);

    const srcStyleText = newTextElement({
      x: 120,
      y: 0,
      text: "SrcText",
      strokeColor: "#1971c2",
      fontSize: 28,
      seed: 430_001,
    }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
    srcStyleText.id = "s16-style-src-text";
    styleEls24c.push(srcStyleText);

    for (let i = 0; i < 50; i++) {
      const r = newElement({
        type: "rectangle",
        x: (i % 10) * 100,
        y: 120 + Math.floor(i / 10) * 70,
        width: 70,
        height: 45,
        strokeColor: "#1e1e1e",
        seed: 430_100 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      r.id = `s16-st-r-${i}`;
      styleEls24c.push(r);
      selRectIds24c[r.id] = true;
    }
    for (let i = 0; i < 20; i++) {
      const t = newTextElement({
        x: (i % 10) * 110,
        y: 550 + Math.floor(i / 10) * 60,
        text: `PasteText ${i}`,
        fontSize: 16,
        seed: 430_200 + i,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      t.id = `s16-st-t-${i}`;
      styleEls24c.push(t);
      selTextIds24c[t.id] = true;
    }
    for (let i = 0; i < 9_928; i++) {
      const bg = newElement({
        type: "rectangle",
        x: (i % 100) * 100,
        y: 1_000 + Math.floor(i / 100) * 65,
        width: 60,
        height: 40,
        seed: 431_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      bg.id = `s16-st-bg-${i}`;
      styleEls24c.push(bg);
    }
    const syncedStyle24c = syncInvalidIndices(styleEls24c);
    const styleScene24c = new Scene(syncedStyle24c, { skipValidation: true });
    const styleApp24c = {
      scene: styleScene24c,
      state: baseState24,
    } as unknown as AppClassProperties;
    const copyRectState24c: AppState = {
      ...baseState24,
      selectedElementIds: { [srcStyleRect.id]: true },
    };
    const pasteRectState24c: AppState = {
      ...baseState24,
      selectedElementIds: selRectIds24c,
    };
    const copyTextState24c: AppState = {
      ...baseState24,
      selectedElementIds: { [srcStyleText.id]: true },
    };
    const pasteTextState24c: AppState = {
      ...baseState24,
      selectedElementIds: selTextIds24c,
    };

    let stylesHash24c = 0;
    const bench24c = measureBenchmark(
      "24c. actionStyles.ts 10k scene (8x paste 50 rects + 4x paste 20 texts)",
      1,
      3,
      () => {
        let h = 2166136261;
        const els = styleScene24c.getElementsIncludingDeleted();
        actionCopyStyles.perform(els, copyRectState24c, null, styleApp24c);
        for (let r = 0; r < 8; r++) {
          const res = actionPasteStyles.perform(
            els,
            pasteRectState24c,
            null,
            styleApp24c,
          );
          if (res && !("then" in res) && res.elements) {
            h = hashStr24(h, res.elements[2].strokeColor);
            h = hashStr24(h, res.elements[2].backgroundColor);
            h = hashNum24(h, res.elements[2].strokeWidth);
          }
        }
        actionCopyStyles.perform(els, copyTextState24c, null, styleApp24c);
        for (let r = 0; r < 4; r++) {
          const res = actionPasteStyles.perform(
            els,
            pasteTextState24c,
            null,
            styleApp24c,
          );
          if (res && !("then" in res) && res.elements) {
            const txt = res.elements[52] as ExcalidrawTextElement;
            h = hashStr24(h, txt.strokeColor);
            h = hashNum24(h, txt.fontSize);
            h = hashNum24(h, txt.height);
          }
        }
        stylesHash24c = h;
      },
    );

    // -------------------------------------------------------------------------
    // 24d. actionAlign.tsx + actionDistribute.tsx: 10k scene, 500 selected
    //      (100 groups) -> 25x (align/distribute predicates + 8 PanelComponents)
    // -------------------------------------------------------------------------
    const alignEls24d: Mutable<NonDeletedExcalidrawElement>[] = [];
    const selAlignIds24d: Record<string, true> = {};
    const selAlignGroups24d: Record<string, boolean> = {};
    for (let i = 0; i < 10_000; i++) {
      const gid = i < 500 ? (`s16-ag-${Math.floor(i / 5)}` as GroupId) : null;
      const r = newElement({
        type: "rectangle",
        x: (i % 100) * 100,
        y: Math.floor(i / 100) * 70,
        width: 60,
        height: 40,
        groupIds: gid ? [gid] : [],
        seed: 440_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      r.id = `s16-al-${i}`;
      alignEls24d.push(r);
      if (i < 500) {
        selAlignIds24d[r.id] = true;
        if (gid) {
          selAlignGroups24d[gid] = true;
        }
      }
    }
    const syncedAlign24d = syncInvalidIndices(alignEls24d);
    const alignScene24d = new Scene(syncedAlign24d, { skipValidation: true });
    const alignState24d: AppState = {
      ...baseState24,
      selectedElementIds: selAlignIds24d,
      selectedGroupIds: selAlignGroups24d,
    };
    const alignApp24d = {
      scene: alignScene24d,
      state: alignState24d,
    } as unknown as AppClassProperties;
    const alignPanelActions = [
      actionAlignTop,
      actionAlignBottom,
      actionAlignLeft,
      actionAlignRight,
      actionAlignVerticallyCentered,
      actionAlignHorizontallyCentered,
      distributeHorizontally,
      distributeVertically,
    ];
    const noopUpdate = () => {};

    let alignHash24d = 0;
    const bench24d = measureBenchmark(
      "24d. actionAlign + actionDistribute (10k scene, 500 sel, 25x 8 PanelComponents + predicates)",
      1,
      5,
      () => {
        let h = 2166136261;
        const els = alignScene24d.getElementsIncludingDeleted();
        for (let r = 0; r < 25; r++) {
          h = hashNum24(
            h,
            alignActionsPredicate(alignState24d, alignApp24d) ? 1 : 0,
          );
          h = hashNum24(
            h,
            distributeActionsPredicate(alignState24d, alignApp24d) ? 1 : 0,
          );
          for (let a = 0; a < alignPanelActions.length; a++) {
            const Panel = alignPanelActions[a].PanelComponent!;
            const el = Panel({
              elements: els,
              appState: alignState24d,
              appProps: {} as AppClassProperties["props"],
              updateData: noopUpdate,
              app: alignApp24d,
              renderAction: () => null,
            }) as { props?: { hidden?: boolean; visible?: boolean } } | null;
            h = hashNum24(h, el?.props?.hidden ? 1 : 0);
            h = hashNum24(h, el?.props?.visible ? 2 : 0);
          }
        }
        alignHash24d = h;
      },
    );

    expect(bench24a.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench24b.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench24c.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench24d.medianMs).toBeGreaterThanOrEqual(0);
    expect(eraserHash24a).not.toBe(0);
    expect(lassoHash24b).not.toBe(0);
    expect(stylesHash24c).not.toBe(0);
    expect(alignHash24d).not.toBe(0);

    console.info(
      `[BENCH-DETAIL] Perf Shot #16 Baseline: 24a(eraserHash=${eraserHash24a}), 24b(lassoHash=${lassoHash24b}), 24c(stylesHash=${stylesHash24c}), 24d(alignHash=${alignHash24d})`,
    );
  }, 60_000);

  it("25. Phase-3 Shot #17 Baseline (actionFrame + actionElementLock + SearchMenu + actionHistory)", () => {
    const hashStr25 = (h: number, s: string): number => {
      for (let i = 0; i < s.length; i++) {
        h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
      }
      return h;
    };
    const hashNum25 = (h: number, v: number): number => {
      const q = Number.isFinite(v) ? Math.round(v * 1e4) : -999999;
      return Math.imul(h ^ (q & 0xffffffff), 16777619) >>> 0;
    };

    const baseState25: AppState = {
      ...getDefaultAppState(),
      width: 1440,
      height: 900,
      offsetTop: 0,
      offsetLeft: 0,
      zoom: { value: 1 as NormalizedZoomValue },
    };

    // -------------------------------------------------------------------------
    // 25a. actionFrame.ts: 10k scene -> predicates + getFrameToUnwrap + wrapInFrame
    //      with 80 deselected grouped elements inside selection bounds
    // -------------------------------------------------------------------------
    const frameEls25a: Mutable<NonDeletedExcalidrawElement>[] = [];
    const mainFrame25a = newFrameElement({
      x: 0,
      y: 0,
      width: 400,
      height: 300,
      name: "MainFrame",
      seed: 510_000,
    }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
    mainFrame25a.id = "s17-f-main";
    frameEls25a.push(mainFrame25a);

    const frameChildA = newElement({
      type: "rectangle",
      x: 20,
      y: 20,
      width: 60,
      height: 40,
      frameId: mainFrame25a.id,
      seed: 510_001,
    }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
    frameChildA.id = "s17-fc-a";
    const frameChildB = newElement({
      type: "rectangle",
      x: 100,
      y: 20,
      width: 60,
      height: 40,
      frameId: mainFrame25a.id,
      seed: 510_002,
    }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
    frameChildB.id = "s17-fc-b";
    frameEls25a.push(frameChildA, frameChildB);

    // 2 corner anchors for wrapInFrame enclosing 80 deselected grouped shapes (20 groups x 4)
    const wrapAnchor1 = newElement({
      type: "rectangle",
      x: 500,
      y: 0,
      width: 40,
      height: 40,
      seed: 510_010,
    }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
    wrapAnchor1.id = "s17-wa-1";
    const wrapAnchor2 = newElement({
      type: "rectangle",
      x: 1_260,
      y: 560,
      width: 40,
      height: 40,
      seed: 510_011,
    }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
    wrapAnchor2.id = "s17-wa-2";
    frameEls25a.push(wrapAnchor1, wrapAnchor2);

    for (let i = 0; i < 80; i++) {
      const gEl = newElement({
        type: "rectangle",
        x: 540 + (i % 10) * 68,
        y: 50 + Math.floor(i / 10) * 58,
        width: 45,
        height: 35,
        groupIds: [`s17-wg-${Math.floor(i / 4)}` as GroupId],
        seed: 510_100 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      gEl.id = `s17-wge-${i}`;
      frameEls25a.push(gEl);
    }
    for (let i = 0; i < 9_915; i++) {
      const bg = newElement({
        type: "rectangle",
        x: 3_000 + (i % 100) * 90,
        y: 1_000 + Math.floor(i / 100) * 65,
        width: 50,
        height: 35,
        groupIds: i < 2_000 ? [`s17-bg-${Math.floor(i / 5)}` as GroupId] : [],
        seed: 511_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      bg.id = `s17-fbg-${i}`;
      frameEls25a.push(bg);
    }
    const syncedFrame25a = syncInvalidIndices(frameEls25a);
    const frameScene25a = new Scene(syncedFrame25a, { skipValidation: true });
    const frameApp25a = {
      scene: frameScene25a,
      state: baseState25,
    } as unknown as AppClassProperties;
    const singleFrameState25a: AppState = {
      ...baseState25,
      selectedElementIds: { [mainFrame25a.id]: true },
    };
    const mixedSelState25a: AppState = {
      ...baseState25,
      selectedElementIds: { [frameChildA.id]: true, [wrapAnchor1.id]: true },
    };
    const wrapSelState25a: AppState = {
      ...baseState25,
      selectedElementIds: { [wrapAnchor1.id]: true, [wrapAnchor2.id]: true },
    };

    let frameHash25a = 0;
    const bench25a = measureBenchmark(
      "25a. actionFrame.ts 10k scene (20x getFrameToUnwrap + 20x predicates + 3x wrapInFrame w/ 20 groups)",
      1,
      3,
      () => {
        let h = 2166136261;
        const els = frameScene25a.getElementsIncludingDeleted();
        const map = frameScene25a.getNonDeletedElementsMap();
        const mixedSel = [frameChildA, wrapAnchor1];
        const allChildrenSel = [frameChildA, frameChildB];
        for (let r = 0; r < 10; r++) {
          h = hashNum25(h, getFrameToUnwrap(mixedSel, map) ? 1 : 0);
          h = hashNum25(h, getFrameToUnwrap(allChildrenSel, map) ? 2 : 0);
          h = hashNum25(
            h,
            actionRemoveAllElementsFromFrame.predicate!(
              els,
              singleFrameState25a,
              {} as AppClassProperties["props"],
              frameApp25a,
            )
              ? 3
              : 0,
          );
          h = hashNum25(
            h,
            actionWrapSelectionInFrame.predicate!(
              els,
              mixedSelState25a,
              {} as AppClassProperties["props"],
              frameApp25a,
            )
              ? 4
              : 0,
          );
        }
        for (let r = 0; r < 3; r++) {
          // Clone elements inside a fresh scene so wrapInFrame mutations don't accumulate across runs
          const res = wrapInFrame(
            els,
            wrapSelState25a,
            [wrapAnchor1, wrapAnchor2],
            frameApp25a,
          );
          if (res && !("then" in res) && res.elements) {
            let framedCount = 0;
            const newFrameId = res.elements.find(
              (e) => e.type === "frame" && e.id !== mainFrame25a.id,
            )?.id;
            for (let i = 0; i < res.elements.length; i++) {
              if (res.elements[i].frameId === newFrameId) {
                framedCount++;
              }
            }
            h = hashNum25(h, framedCount);
          }
          // Restore frameId=null on wrapped shapes for deterministic repeated runs
          for (let i = 3; i < 85; i++) {
            (frameEls25a[i] as Mutable<ExcalidrawElement>).frameId = null;
          }
        }
        frameHash25a = h;
      },
    );

    // -------------------------------------------------------------------------
    // 25b. actionElementLock.ts: 10k scene -> 20x predicates + 4x lock/unlock
    //      200 elements + 2x unlockAllElements
    // -------------------------------------------------------------------------
    const lockEls25b: Mutable<NonDeletedExcalidrawElement>[] = [];
    const selLockIds25b: Record<string, true> = {};
    for (let i = 0; i < 10_000; i++) {
      const r = newElement({
        type: "rectangle",
        x: (i % 100) * 90,
        y: Math.floor(i / 100) * 65,
        width: 55,
        height: 35,
        locked: i >= 200 && i < 400,
        seed: 520_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      r.id = `s17-lk-${i}`;
      lockEls25b.push(r);
      if (i < 200) {
        selLockIds25b[r.id] = true;
      }
    }
    const syncedLock25b = syncInvalidIndices(lockEls25b);
    const lockScene25b = new Scene(syncedLock25b, { skipValidation: true });
    const lockSelState25b: AppState = {
      ...baseState25,
      selectedElementIds: selLockIds25b,
    };
    const lockApp25b = {
      scene: lockScene25b,
      state: lockSelState25b,
    } as unknown as AppClassProperties;

    let lockHash25b = 0;
    const bench25b = measureBenchmark(
      "25b. actionElementLock.ts 10k scene (20x predicates + 4x toggle 200 els + 2x unlockAll)",
      1,
      3,
      () => {
        let h = 2166136261;
        const els = lockScene25b.getElementsIncludingDeleted();
        for (let r = 0; r < 20; r++) {
          h = hashNum25(
            h,
            actionToggleElementLock.predicate!(
              els,
              lockSelState25b,
              {} as AppClassProperties["props"],
              lockApp25b,
            )
              ? 1
              : 0,
          );
          h = hashNum25(
            h,
            actionUnlockAllElements.predicate!(
              els,
              baseState25,
              {} as AppClassProperties["props"],
              lockApp25b,
            )
              ? 2
              : 0,
          );
        }
        for (let r = 0; r < 4; r++) {
          const lockedRes = actionToggleElementLock.perform(
            els,
            lockSelState25b,
            null,
            lockApp25b,
          );
          if (lockedRes && !("then" in lockedRes) && lockedRes.elements) {
            h = hashNum25(h, lockedRes.elements[0].locked ? 1 : 0);
            const lockedNextState: AppState = {
              ...lockSelState25b,
              lockedMultiSelections:
                lockedRes.appState?.lockedMultiSelections ?? {},
            };
            const unlockedRes = actionToggleElementLock.perform(
              lockedRes.elements,
              lockedNextState,
              null,
              lockApp25b,
            );
            if (
              unlockedRes &&
              !("then" in unlockedRes) &&
              unlockedRes.elements
            ) {
              h = hashNum25(h, unlockedRes.elements[0].locked ? 1 : 0);
            }
          }
        }
        for (let r = 0; r < 2; r++) {
          const allRes = actionUnlockAllElements.perform(els, baseState25);
          if (allRes && !("then" in allRes) && allRes.elements) {
            h = hashNum25(h, allRes.elements[200].locked ? 1 : 0);
            h = hashNum25(
              h,
              Object.keys(allRes.appState?.selectedElementIds ?? {}).length,
            );
          }
        }
        lockHash25b = h;
      },
    );

    // -------------------------------------------------------------------------
    // 25c. SearchMenu.tsx: executeSearch on 10k scene (2k texts + 100 frames + 7.9k shapes)
    //      10x multi-hit query + 10x miss query
    // -------------------------------------------------------------------------
    const searchEls25c: Mutable<NonDeletedExcalidrawElement>[] = [];
    const multiLineLines: string[] = [];
    for (let l = 0; l < 20; l++) {
      multiLineLines.push(
        l % 2 === 0
          ? `Line ${l} contains target token and another target hit here`
          : `Line ${l} regular filler copy without keyword`,
      );
    }
    const multiLineBody = multiLineLines.join("\n");
    for (let i = 0; i < 2_000; i++) {
      const isHit = i < 12;
      const body = isHit ? multiLineBody : `Regular label item ${i} note`;
      const txt = newTextElement({
        x: (i % 50) * 140,
        y: Math.floor(i / 50) * 90,
        text: body,
        originalText: body,
        textAlign: i % 3 === 0 ? "center" : "left",
        fontSize: 20,
        seed: 530_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      txt.id = `s17-st-${i}`;
      searchEls25c.push(txt);
    }
    for (let i = 0; i < 100; i++) {
      const fr = newFrameElement({
        x: (i % 10) * 320,
        y: 4_000 + Math.floor(i / 10) * 260,
        width: 280,
        height: 200,
        name: i < 5 ? `Target Section ${i}` : `Board Frame ${i}`,
        seed: 533_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      fr.id = `s17-sf-${i}`;
      searchEls25c.push(fr);
    }
    for (let i = 0; i < 7_900; i++) {
      const r = newElement({
        type: "rectangle",
        x: (i % 100) * 100,
        y: 7_000 + Math.floor(i / 100) * 70,
        width: 60,
        height: 40,
        seed: 534_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      r.id = `s17-sr-${i}`;
      searchEls25c.push(r);
    }
    const syncedSearch25c = syncInvalidIndices(searchEls25c);
    const searchScene25c = new Scene(syncedSearch25c, { skipValidation: true });
    const searchApp25c = {
      scene: searchScene25c,
      state: baseState25,
      visibleElements: syncedSearch25c.slice(0, 500),
    } as unknown as AppClassProperties;

    let searchHash25c = 0;
    const bench25c = measureBenchmark(
      "25c. SearchMenu.tsx executeSearch 10k scene (10x multi-line hit + 10x miss)",
      1,
      3,
      () => {
        let h = 2166136261;
        const onHit = (
          items: ReadonlyArray<{
            element: { id: string };
            matchedLines: ReadonlyArray<{
              offsetX: number;
              offsetY: number;
              width: number;
            }>;
          }>,
          focusIdx: number | null,
        ) => {
          h = hashNum25(h, items.length);
          h = hashNum25(h, focusIdx ?? -1);
          for (let i = 0; i < items.length; i += 15) {
            const ml = items[i].matchedLines[0];
            h = hashStr25(h, items[i].element.id);
            h = hashNum25(h, ml.offsetX);
            h = hashNum25(h, ml.offsetY);
            h = hashNum25(h, ml.width);
          }
        };
        const onMiss = (
          items: ReadonlyArray<unknown>,
          focusIdx: number | null,
        ) => {
          h = hashNum25(h, items.length);
          h = hashNum25(h, focusIdx ?? -1);
        };
        for (let r = 0; r < 10; r++) {
          executeSearch("target" as SearchQuery, searchApp25c, onHit);
          executeSearch(
            "zzz_nomatch_token" as SearchQuery,
            searchApp25c,
            onMiss,
          );
        }
        searchHash25c = h;
      },
    );

    // -------------------------------------------------------------------------
    // 25d. actionHistory.tsx: 10k scene -> 15x Undo + 15x Redo
    // -------------------------------------------------------------------------
    const histEls25d: Mutable<NonDeletedExcalidrawElement>[] = [];
    for (let i = 0; i < 10_000; i++) {
      const r = newElement({
        type: "rectangle",
        x: (i % 100) * 100,
        y: Math.floor(i / 100) * 70,
        width: 60,
        height: 40,
        seed: 540_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      r.id = `s17-h-${i}`;
      histEls25d.push(r);
    }
    const syncedHist25d = syncInvalidIndices(histEls25d);
    const histScene25d = new Scene(syncedHist25d, { skipValidation: true });
    const histApp25d = {
      scene: histScene25d,
      state: baseState25,
      flowchart: { isCreatingChart: false },
      drawShape: { hasPendingGesture: () => false },
    } as unknown as AppClassProperties;
    const histStore25d = new Store(histApp25d as unknown as App);
    const history25d = new History(histStore25d);
    const movedTarget = newElementWith(syncedHist25d[0], { x: 999, y: 888 });
    const afterEls25d = syncedHist25d.slice();
    afterEls25d[0] = movedTarget;
    const snap0 = new Map(
      syncedHist25d.map((e) => [e.id, e]),
    ) as SceneElementsMap;
    const snap1 = new Map(
      afterEls25d.map((e) => [e.id, e]),
    ) as SceneElementsMap;
    histStore25d.snapshot = StoreSnapshot.create(snap1, baseState25);
    const histDelta = ElementsDelta.calculate(snap0, snap1);
    history25d.record(StoreDelta.create(histDelta, AppStateDelta.empty()));
    histScene25d.replaceAllElements(afterEls25d);

    const undoAction25d = createUndoAction(history25d);
    const redoAction25d = createRedoAction(history25d);

    let histHash25d = 0;
    const bench25d = measureBenchmark(
      "25d. actionHistory.tsx 10k scene (15x Undo + 15x Redo)",
      1,
      3,
      () => {
        let h = 2166136261;
        for (let r = 0; r < 15; r++) {
          const uRes = undoAction25d.perform(
            histScene25d.getElementsIncludingDeleted(),
            baseState25,
            null,
            histApp25d,
          );
          if (uRes && !("then" in uRes) && uRes.elements) {
            histScene25d.replaceAllElements(uRes.elements);
            h = hashNum25(h, uRes.elements[0].x);
          }
          const rRes = redoAction25d.perform(
            histScene25d.getElementsIncludingDeleted(),
            baseState25,
            null,
            histApp25d,
          );
          if (rRes && !("then" in rRes) && rRes.elements) {
            histScene25d.replaceAllElements(rRes.elements);
            h = hashNum25(h, rRes.elements[0].x);
          }
        }
        histHash25d = h;
      },
    );

    expect(bench25a.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench25b.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench25c.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench25d.medianMs).toBeGreaterThanOrEqual(0);
    expect(frameHash25a).not.toBe(0);
    expect(lockHash25b).not.toBe(0);
    expect(searchHash25c).not.toBe(0);
    expect(histHash25d).not.toBe(0);

    console.info(
      `[BENCH-DETAIL] Perf Shot #17 Baseline: 25a(frameHash=${frameHash25a}), 25b(lockHash=${lockHash25b}), 25c(searchHash=${searchHash25c}), 25d(histHash=${histHash25d})`,
    );
  }, 60_000);

  it("26. Phase-3 Shot #18 Baseline (Stats DragInput/utils + Delete/Duplicate/ZIndex Panels + ShapeActionPredicates + Actions)", () => {
    const hashStr26 = (h: number, s: string): number => {
      for (let i = 0; i < s.length; i++) {
        h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
      }
      return h;
    };
    const hashNum26 = (h: number, v: number): number => {
      const q = Number.isFinite(v) ? Math.round(v * 1e4) : -999999;
      return Math.imul(h ^ (q & 0xffffffff), 16777619) >>> 0;
    };

    const baseState26: AppState = {
      ...getDefaultAppState(),
      width: 1440,
      height: 900,
      offsetTop: 0,
      offsetLeft: 0,
      zoom: { value: 1 as NormalizedZoomValue },
    };

    // -------------------------------------------------------------------------
    // 26a. Stats/DragInput.tsx + Stats/utils.ts:
    //      10k scene -> 10x typed Enter + 5x pointer scrub on 1 selected rect
    //      + 40x getAtomicUnits(500 elements across 100 groups)
    // -------------------------------------------------------------------------
    const statsEls26a: Mutable<NonDeletedExcalidrawElement>[] = [];
    const atomicGroupIds26a: Record<string, boolean> = {};
    for (let i = 0; i < 10_000; i++) {
      const gid = i < 500 ? `s18-ag-${Math.floor(i / 5)}` : null;
      const r = newElement({
        type: "rectangle",
        x: (i % 100) * 100,
        y: Math.floor(i / 100) * 70,
        width: 60,
        height: 40,
        groupIds: gid ? [gid] : [],
        seed: 610_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      r.id = `s18-st-${i}`;
      statsEls26a.push(r);
      if (gid) {
        atomicGroupIds26a[gid] = true;
      }
    }
    const syncedStats26a = syncInvalidIndices(statsEls26a);
    const statsScene26a = new Scene(syncedStats26a, { skipValidation: true });
    const atomicTarget500 = syncedStats26a.slice(0, 500);
    const atomicState26a: AppState = {
      ...baseState26,
      selectedGroupIds: atomicGroupIds26a,
    };
    const statsTargetEl = syncedStats26a[0];
    const statsApp26a = {
      scene: statsScene26a,
      state: baseState26,
      ownerDocument: document,
      ownerWindow: window,
      isInteractionEnabled: () => true,
      syncActionResult: () => {},
      focusContainer: () => {},
      cancelStatsInputScrub: () => {},
      beginStatsInputScrub: () => {},
      endStatsInputScrub: () => {},
    } as unknown as AppClassProperties;

    const useAppSpy = vi
      .spyOn(AppModule, "useApp")
      .mockReturnValue(statsApp26a);
    const useSetAppStateSpy = vi
      .spyOn(AppModule, "useExcalidrawSetAppState")
      .mockReturnValue(() => {});
    const useStylesPanelSpy = vi
      .spyOn(AppModule, "useStylesPanelMode")
      .mockReturnValue("full");

    let statsHash26a = 0;
    let panelsHash26b = 0;
    let predHash26c = 0;
    let actionsHash26d = 0;

    let bench26a!: ReturnType<typeof measureBenchmark>;
    let bench26b!: ReturnType<typeof measureBenchmark>;
    let bench26c!: ReturnType<typeof measureBenchmark>;
    let bench26d!: ReturnType<typeof measureBenchmark>;

    try {
      let cbHashAccum = 0;
      const onStatsDragInput = ({
        originalElements,
        originalElementsMap,
        nextValue,
        accumulatedChange,
      }: {
        originalElements: readonly ExcalidrawElement[];
        originalElementsMap: Map<string, ExcalidrawElement>;
        nextValue?: number;
        accumulatedChange: number;
      }) => {
        const orig = originalElementsMap.get(originalElements[0].id);
        const val =
          nextValue !== undefined
            ? nextValue
            : (orig?.x ?? 0) + accumulatedChange;
        cbHashAccum = hashNum26(cbHashAccum, val);
        cbHashAccum = hashNum26(cbHashAccum, orig?.width ?? 0);
      };

      const { container } = render(
        React.createElement(StatsDragInput, {
          label: "X",
          value: statsTargetEl.x,
          elements: [statsTargetEl],
          dragInputCallback: onStatsDragInput,
          property: "x",
          scene: statsScene26a,
          appState: baseState26,
        }),
      );
      const inputEl = container.querySelector("input.drag-input")!;
      const labelEl = container.querySelector(".drag-input-label")!;

      bench26a = measureBenchmark(
        "26a. Stats DragInput (10x Enter + 5x scrub on 10k) + getAtomicUnits (500 els x 100 grps x 40)",
        1,
        3,
        () => {
          let h = 2166136261;
          cbHashAccum = 2166136261;
          for (let r = 0; r < 10; r++) {
            const nextStr = String(100 + r * 17);
            fireEvent.change(inputEl, { target: { value: nextStr } });
            fireEvent.keyDown(inputEl, { key: "Enter" });
          }
          for (let r = 0; r < 5; r++) {
            fireEvent.pointerDown(labelEl, { button: 0, clientX: 100 });
            fireEvent.pointerMove(window, { clientX: 112 });
            fireEvent.pointerMove(window, { clientX: 125 });
            fireEvent.pointerUp(window, { clientX: 125 });
          }
          h = hashNum26(h, cbHashAccum);
          for (let r = 0; r < 40; r++) {
            const units = getAtomicUnits(atomicTarget500, atomicState26a);
            h = hashNum26(h, units.length);
            h = hashStr26(h, Object.keys(units[0])[0]);
          }
          statsHash26a = h;
        },
      );
      cleanup();

      // -----------------------------------------------------------------------
      // 26b. Delete + Duplicate + 4x Z-Index PanelComponents (10k scene, 500 sel x 40)
      // -----------------------------------------------------------------------
      const panelEls26b: Mutable<NonDeletedExcalidrawElement>[] = [];
      const panelSelIds26b: Record<string, true> = {};
      for (let i = 0; i < 10_000; i++) {
        const r = newElement({
          type: i % 5 === 0 ? "ellipse" : "rectangle",
          x: (i % 100) * 100,
          y: Math.floor(i / 100) * 70,
          width: 60,
          height: 40,
          backgroundColor: i % 2 === 0 ? "#a5d8ff" : "transparent",
          seed: 620_000 + i,
        }) as Mutable<NonDeletedExcalidrawElement>;
        r.id = `s18-p-${i}`;
        panelEls26b.push(r);
        if (i < 500) {
          panelSelIds26b[r.id] = true;
        }
      }
      const syncedPanels26b = syncInvalidIndices(panelEls26b);
      const panelScene26b = new Scene(syncedPanels26b, {
        skipValidation: true,
      });
      const panelState26b: AppState = {
        ...baseState26,
        selectedElementIds: panelSelIds26b,
      };
      const panelApp26b = {
        scene: panelScene26b,
        state: panelState26b,
        props: {} as AppClassProperties["props"],
      } as unknown as AppClassProperties;
      const panelActions26b = [
        actionDeleteSelected,
        actionDuplicateSelection,
        actionSendToBack,
        actionSendBackward,
        actionBringForward,
        actionBringToFront,
      ];
      const noopUpdate26 = () => {};

      bench26b = measureBenchmark(
        "26b. Delete + Duplicate + 4x ZIndex PanelComponents (10k scene, 500 sel x 40)",
        1,
        5,
        () => {
          let h = 2166136261;
          const els = panelScene26b.getElementsIncludingDeleted();
          for (let r = 0; r < 40; r++) {
            for (let a = 0; a < panelActions26b.length; a++) {
              const Panel = panelActions26b[a].PanelComponent!;
              const node = Panel({
                elements: els,
                appState: panelState26b,
                appProps: {} as AppClassProperties["props"],
                updateData: noopUpdate26,
                app: panelApp26b,
                renderAction: () => null,
              }) as { props?: { disabled?: boolean } } | null;
              h = hashNum26(h, node?.props?.disabled ? 1 : 2);
            }
          }
          panelsHash26b = h;
        },
      );

      // -----------------------------------------------------------------------
      // 26c. shapeActionPredicates.ts getShapeActionPredicates:
      //      10k scene -> 40x idle (0 sel) + 40x 500-sel mixed shapes
      // -----------------------------------------------------------------------
      const panelTarget500 = syncedPanels26b.slice(0, 500);
      const panelMap26b = panelScene26b.getNonDeletedElementsMap();
      bench26c = measureBenchmark(
        "26c. shapeActionPredicates getShapeActionPredicates (10k scene: 40x idle + 40x 500-sel)",
        1,
        5,
        () => {
          let h = 2166136261;
          for (let r = 0; r < 40; r++) {
            const idleP = getShapeActionPredicates(
              baseState26,
              [],
              panelMap26b,
              panelApp26b,
            );
            h = hashNum26(
              h,
              (idleP.strokeColor ? 1 : 0) |
                (idleP.layers ? 2 : 0) |
                (idleP.align ? 4 : 0),
            );
            const selP = getShapeActionPredicates(
              panelState26b,
              panelTarget500,
              panelMap26b,
              panelApp26b,
            );
            h = hashNum26(
              h,
              (selP.strokeColor ? 1 : 0) |
                (selP.backgroundColor ? 2 : 0) |
                (selP.fill ? 4 : 0) |
                (selP.strokeWidth ? 8 : 0) |
                (selP.layers ? 16 : 0) |
                (selP.align ? 32 : 0) |
                (selP.distribute ? 64 : 0),
            );
          }
          predHash26c = h;
        },
      );

      // -----------------------------------------------------------------------
      // 26d. actionDeleteSelected.perform + actionDuplicateSelection.perform (10k scene)
      // -----------------------------------------------------------------------
      const smallSelIds26d: Record<string, true> = {};
      for (let i = 0; i < 10; i++) {
        smallSelIds26d[syncedPanels26b[i].id] = true;
      }
      const smallSelState26d: AppState = {
        ...baseState26,
        selectedElementIds: smallSelIds26d,
      };
      const dupApp26d = {
        scene: panelScene26b,
        state: smallSelState26d,
        props: {} as AppClassProperties["props"],
        duplicate: {
          advanceListMarkers: () => {},
          runOnDuplicate: (
            _d: unknown,
            elements: ExcalidrawElement[],
            duplicated: ExcalidrawElement[],
          ) => ({ elements, duplicatedElements: duplicated }),
        },
      } as unknown as AppClassProperties;

      bench26d = measureBenchmark(
        "26d. actionDeleteSelected.perform (8x) + actionDuplicateSelection.perform (4x) on 10k scene",
        1,
        3,
        () => {
          let h = 2166136261;
          const els = panelScene26b.getElementsIncludingDeleted();
          for (let r = 0; r < 8; r++) {
            const delRes = actionDeleteSelected.perform(
              els,
              smallSelState26d,
              null,
              dupApp26d,
            );
            if (delRes && !("then" in delRes) && delRes.elements) {
              h = hashNum26(h, delRes.elements[0].isDeleted ? 1 : 0);
              h = hashNum26(h, delRes.elements.length);
            }
          }
          for (let r = 0; r < 4; r++) {
            const dupRes = actionDuplicateSelection.perform(
              els,
              smallSelState26d,
              null,
              dupApp26d,
            );
            if (dupRes && !("then" in dupRes) && dupRes.elements) {
              h = hashNum26(h, dupRes.elements.length);
            }
          }
          actionsHash26d = h;
        },
      );
    } finally {
      cleanup();
      useAppSpy.mockRestore();
      useSetAppStateSpy.mockRestore();
      useStylesPanelSpy.mockRestore();
    }

    expect(bench26a.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench26b.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench26c.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench26d.medianMs).toBeGreaterThanOrEqual(0);
    expect(statsHash26a).not.toBe(0);
    expect(panelsHash26b).not.toBe(0);
    expect(predHash26c).not.toBe(0);
    expect(actionsHash26d).not.toBe(0);

    console.info(
      `[BENCH-DETAIL] Perf Shot #18 Baseline: 26a(statsHash=${statsHash26a}), 26b(panelsHash=${panelsHash26b}), 26c(predHash=${predHash26c}), 26d(actionsHash=${actionsHash26d})`,
    );
  }, 60_000);

  it("27. Phase-3 Shot #19 Baseline (ColorPicker + wrapTextsInContainers + actionProperties/stickyNote + ConvertElementTypePopup)", () => {
    const hashStr27 = (h: number, s: string): number => {
      for (let i = 0; i < s.length; i++) {
        h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
      }
      return h;
    };
    const hashNum27 = (h: number, v: number): number => {
      const q = Number.isFinite(v) ? Math.round(v * 1e4) : -999999;
      return Math.imul(h ^ (q & 0xffffffff), 16777619) >>> 0;
    };

    const baseState27: AppState = {
      ...getDefaultAppState(),
      width: 1440,
      height: 900,
      offsetTop: 0,
      offsetLeft: 0,
      zoom: { value: 1 as NormalizedZoomValue },
    };

    // -------------------------------------------------------------------------
    // 27a. ColorPicker colorPickerUtils.ts: getMostUsedCustomColors (10k scene, 5x stroke + 5x bg)
    // -------------------------------------------------------------------------
    const customStrokes27 = [
      "#112233",
      "#445566",
      "#778899",
      "#aa11cc",
      "#123456",
      "#1e1e1e", // palette color
      "#e03131", // palette color
    ];
    const customBgs27 = [
      "#fedcba",
      "#abcdef",
      "#13579b",
      "#2468ac",
      "transparent",
      "#a5d8ff", // palette color
    ];
    const cpEls27a: Mutable<NonDeletedExcalidrawElement>[] = [];
    for (let i = 0; i < 10_000; i++) {
      const r = newElement({
        type: "rectangle",
        x: (i % 100) * 100,
        y: Math.floor(i / 100) * 70,
        width: 60,
        height: 40,
        strokeColor: customStrokes27[i % customStrokes27.length],
        backgroundColor: customBgs27[i % customBgs27.length],
        seed: 710_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      r.id = `s19-cp-${i}`;
      cpEls27a.push(r);
    }

    let cpHash27a = 0;
    const bench27a = measureBenchmark(
      "27a. ColorPicker getMostUsedCustomColors (10k scene: 5x stroke + 5x bg)",
      1,
      5,
      () => {
        let h = 2166136261;
        for (let r = 0; r < 5; r++) {
          const sColors = getMostUsedCustomColors(
            cpEls27a,
            "elementStroke",
            DEFAULT_ELEMENT_STROKE_COLOR_PALETTE,
          );
          const bColors = getMostUsedCustomColors(
            cpEls27a,
            "elementBackground",
            DEFAULT_ELEMENT_BACKGROUND_COLOR_PALETTE,
          );
          h = hashNum27(h, sColors.length);
          for (let i = 0; i < sColors.length; i++) {
            h = hashStr27(h, sColors[i]);
          }
          h = hashNum27(h, bColors.length);
          for (let i = 0; i < bColors.length; i++) {
            h = hashStr27(h, bColors[i]);
          }
        }
        cpHash27a = h;
      },
    );

    // -------------------------------------------------------------------------
    // 27b. actionBoundText.tsx: wrapTextsInContainers (200 unbound texts in 5k scene)
    // -------------------------------------------------------------------------
    let wrapHash27b = 0;
    const bench27b = measureBenchmark(
      "27b. actionBoundText.tsx wrapTextsInContainers (200 texts in 5k scene)",
      1,
      3,
      () => {
        const els: Mutable<NonDeletedExcalidrawElement>[] = [];
        const textsToWrap: Mutable<NonDeleted<ExcalidrawTextElement>>[] = [];
        for (let i = 0; i < 5_000; i++) {
          if (i < 200) {
            const t = newTextElement({
              x: (i % 20) * 140,
              y: Math.floor(i / 20) * 80,
              text: `Node ${i}`,
              originalText: `Node ${i}`,
              seed: 720_000 + i,
            }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
            t.id = `s19-wt-${i}`;
            els.push(t);
            textsToWrap.push(t);
          } else {
            const r = newElement({
              type: "rectangle",
              x: (i % 100) * 100,
              y: 1_000 + Math.floor(i / 100) * 70,
              width: 60,
              height: 40,
              seed: 720_000 + i,
            }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
            r.id = `s19-wr-${i}`;
            els.push(r);
          }
        }
        const synced = syncInvalidIndices(els);
        const scene = new Scene(synced, { skipValidation: true });
        const app = {
          scene,
          state: baseState27,
        } as unknown as AppClassProperties;
        const res = wrapTextsInContainers(
          scene.getElementsIncludingDeleted(),
          baseState27,
          textsToWrap,
          app,
        );
        let h = 2166136261;
        if (res && !("then" in res) && res.elements) {
          h = hashNum27(h, res.elements.length);
          // Verify container immediately precedes its text for sampled items
          for (let i = 0; i < 200; i += 25) {
            const tIdx = res.elements.findIndex((e) => e.id === `s19-wt-${i}`);
            const prev = tIdx > 0 ? res.elements[tIdx - 1] : null;
            h = hashNum27(h, tIdx);
            h = hashNum27(h, prev?.type === "rectangle" ? 1 : 0);
            h = hashNum27(
              h,
              prev?.boundElements?.some((b) => b.id === `s19-wt-${i}`) ? 1 : 0,
            );
          }
        }
        wrapHash27b = h;
      },
    );

    // -------------------------------------------------------------------------
    // 27c. actionProperties.tsx + stickyNote.ts: 10k non-sticky scene
    //      6x strokeColor + 6x backgroundColor + 10x opacity + 4x textAlign
    // -------------------------------------------------------------------------
    const propEls27c: Mutable<NonDeletedExcalidrawElement>[] = [];
    const propSelIds27c: Record<string, true> = {};
    for (let i = 0; i < 10_000; i++) {
      if (i < 50) {
        const t = newTextElement({
          x: i * 100,
          y: 0,
          text: `Label ${i}`,
          originalText: `Label ${i}`,
          seed: 730_000 + i,
        }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
        t.id = `s19-pt-${i}`;
        propEls27c.push(t);
        propSelIds27c[t.id] = true;
      } else {
        const r = newElement({
          type: "rectangle",
          x: (i % 100) * 100,
          y: 200 + Math.floor(i / 100) * 70,
          width: 60,
          height: 40,
          seed: 730_000 + i,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        r.id = `s19-pr-${i}`;
        propEls27c.push(r);
        if (i < 150) {
          propSelIds27c[r.id] = true;
        }
      }
    }
    const syncedProps27c = syncInvalidIndices(propEls27c);
    const propScene27c = new Scene(syncedProps27c, { skipValidation: true });
    const propState27c: AppState = {
      ...baseState27,
      selectedElementIds: propSelIds27c,
    };
    const propApp27c = {
      scene: propScene27c,
      state: propState27c,
    } as unknown as AppClassProperties;

    let propHash27c = 0;
    const bench27c = measureBenchmark(
      "27c. actionProperties + stickyNote (10k scene: 6x stroke + 6x bg + 10x opacity + 4x textAlign)",
      1,
      3,
      () => {
        let h = 2166136261;
        const els = propScene27c.getElementsIncludingDeleted();
        for (let r = 0; r < 6; r++) {
          const sRes = actionChangeStrokeColor.perform(
            els,
            propState27c,
            { color: r % 2 === 0 ? "#1971c2" : "#e03131" },
            propApp27c,
          );
          if (sRes && !("then" in sRes) && sRes.elements) {
            h = hashStr27(h, sRes.elements[60].strokeColor);
          }
          const bRes = actionChangeBackgroundColor.perform(
            els,
            propState27c,
            { color: r % 2 === 0 ? "#a5d8ff" : "#ffc9c9" },
            propApp27c,
          );
          if (bRes && !("then" in bRes) && bRes.elements) {
            h = hashStr27(h, bRes.elements[60].backgroundColor);
          }
        }
        for (let r = 0; r < 10; r++) {
          const oRes = actionChangeOpacity.perform(
            els,
            propState27c,
            50 + r * 5,
            propApp27c,
          );
          if (oRes && !("then" in oRes) && oRes.elements) {
            h = hashNum27(h, oRes.elements[60].opacity);
          }
        }
        for (let r = 0; r < 4; r++) {
          const aRes = actionChangeTextAlign.perform(
            els,
            propState27c,
            r % 2 === 0 ? "center" : "right",
            propApp27c,
          );
          if (aRes && !("then" in aRes) && aRes.elements) {
            h = hashStr27(
              h,
              (aRes.elements[0] as ExcalidrawTextElement).textAlign,
            );
          }
        }
        propHash27c = h;
      },
    );

    // -------------------------------------------------------------------------
    // 27d. ConvertElementTypePopup.tsx: convertElementTypes
    //      400 labeled rectangles -> diamonds in 5k scene (wall time + observer count)
    // -------------------------------------------------------------------------
    let convHash27d = 0;
    let convTriggerCount27d = 0;
    const bench27d = measureBenchmark(
      "27d. ConvertElementTypePopup convertElementTypes (400 labeled rects -> diamonds in 5k scene)",
      1,
      3,
      () => {
        const els: Mutable<NonDeletedExcalidrawElement>[] = [];
        const selIds: Record<string, true> = {};
        for (let i = 0; i < 400; i++) {
          const rect = newElement({
            type: "rectangle",
            x: (i % 20) * 140,
            y: Math.floor(i / 20) * 90,
            width: 110,
            height: 60,
            seed: 740_000 + i,
          }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
          rect.id = `s19-cr-${i}`;
          const txt = newTextElement({
            x: rect.x + 10,
            y: rect.y + 15,
            text: `Box ${i}`,
            originalText: `Box ${i}`,
            containerId: rect.id,
            seed: 745_000 + i,
          }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
          txt.id = `s19-ct-${i}`;
          rect.boundElements = [{ id: txt.id, type: "text" }];
          els.push(rect, txt);
          selIds[rect.id] = true;
        }
        for (let i = 0; i < 4_200; i++) {
          const r = newElement({
            type: "rectangle",
            x: (i % 100) * 100,
            y: 2_500 + Math.floor(i / 100) * 70,
            width: 60,
            height: 40,
            seed: 750_000 + i,
          }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
          r.id = `s19-cb-${i}`;
          els.push(r);
        }
        const synced = syncInvalidIndices(els);
        const scene = new Scene(synced, { skipValidation: true });
        let updates = 0;
        const origTriggerUpdate = scene.triggerUpdate.bind(scene);
        scene.triggerUpdate = () => {
          updates++;
          origTriggerUpdate();
        };
        const convState: AppState = {
          ...baseState27,
          selectedElementIds: selIds,
        };
        const convApp = {
          scene,
          state: convState,
          setState: () => {},
        } as unknown as App;
        const ok = convertElementTypes(convApp, {
          conversionType: "generic",
          nextType: "diamond",
        });
        convTriggerCount27d = updates;
        let h = 2166136261;
        h = hashNum27(h, ok ? 1 : 0);
        const afterMap = scene.getNonDeletedElementsMap();
        for (let i = 0; i < 400; i += 20) {
          const cEl = afterMap.get(`s19-cr-${i}`)!;
          const cTxt = afterMap.get(`s19-ct-${i}`) as ExcalidrawTextElement;
          h = hashStr27(h, cEl.type);
          h = hashNum27(h, cTxt.fontSize);
          h = hashNum27(h, cEl.width);
          h = hashNum27(h, cEl.height);
        }
        convHash27d = h;
      },
    );

    expect(bench27a.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench27b.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench27c.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench27d.medianMs).toBeGreaterThanOrEqual(0);
    expect(cpHash27a).not.toBe(0);
    expect(wrapHash27b).not.toBe(0);
    expect(propHash27c).not.toBe(0);
    expect(convHash27d).not.toBe(0);

    console.info(
      `[BENCH-DETAIL] Perf Shot #19 Baseline: 27a(cpHash=${cpHash27a}), 27b(wrapHash=${wrapHash27b}), 27c(propHash=${propHash27c}), 27d(convHash=${convHash27d}, triggerUpdates=${convTriggerCount27d})`,
    );
  }, 60_000);

  it("28. Phase-3 Shot #20 Baseline (actionFinalize + moveArrowAboveBindable + actionCanvas/arrowProperties + actionLink/actionElementLink)", () => {
    const hashNum28 = (h: number, v: number) =>
      Math.imul(h ^ (Math.round(v * 100) | 0), 16777619) >>> 0;
    const hashStr28 = (h: number, s: string) => {
      let acc = h;
      for (let i = 0; i < s.length; i++) {
        acc = Math.imul(acc ^ s.charCodeAt(i), 16777619) >>> 0;
      }
      return acc;
    };

    const baseState28: AppState = {
      ...getDefaultAppState(),
      width: 1400,
      height: 900,
      offsetTop: 0,
      offsetLeft: 0,
      viewModeEnabled: false,
    };

    // -------------------------------------------------------------------------
    // 28a. actionFinalize.tsx: 10k scene, 30x linear finalize + 30x non-linear w/ selectedLinearElement
    // -------------------------------------------------------------------------
    const finEls28: Mutable<NonDeletedExcalidrawElement>[] = [];
    const finArrow28 = newArrowElement({
      type: "arrow",
      x: 20,
      y: 20,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(140, 60)],
      seed: 800_001,
    }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
    finArrow28.id = "s20-fin-arrow";
    finEls28.push(finArrow28);
    const finSel500: Record<string, true> = {};
    for (let i = 1; i < 10_000; i++) {
      const r = newElement({
        type: "rectangle",
        x: (i % 100) * 100,
        y: 120 + Math.floor(i / 100) * 70,
        width: 60,
        height: 40,
        seed: 800_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      r.id = `s20-fin-r-${i}`;
      finEls28.push(r);
      if (i <= 500) {
        finSel500[r.id] = true;
      }
    }
    const finScene28 = new Scene(syncInvalidIndices(finEls28), {
      skipValidation: true,
    });
    const finLiveEditor28 = new LinearElementEditor(
      finArrow28,
      finScene28.getNonDeletedElementsMap(),
    );
    const finApp28 = {
      scene: finScene28,
      state: baseState28,
      focusContainer: () => {},
      drawShape: { hasPendingGesture: () => false, finalize: () => {} },
      isToolLocked: () => false,
      cursor: { applyForTool: () => {} },
    } as unknown as AppClassProperties;

    const finLinearState28: AppState = {
      ...baseState28,
      newElement: finArrow28,
      selectedElementIds: { [finArrow28.id]: true },
    };
    const finFallbackState28: AppState = {
      ...baseState28,
      selectedElementIds: finSel500,
      selectedLinearElement: finLiveEditor28,
    };

    let finHash28a = 0;
    const bench28a = measureBenchmark(
      "28a. actionFinalize.tsx (10k scene: 30x linear finalize + 30x fallback finalize)",
      1,
      5,
      () => {
        let h = 2166136261;
        const els = finScene28.getElementsIncludingDeleted();
        for (let r = 0; r < 30; r++) {
          const res1 = actionFinalize.perform(
            els,
            finLinearState28,
            undefined,
            finApp28,
          );
          if (res1 && !("then" in res1) && res1.appState) {
            h = hashStr28(
              h,
              res1.appState.selectedLinearElement?.elementId ?? "none",
            );
            h = hashNum28(
              h,
              res1.appState.selectedLinearElement?.isEditing ? 1 : 0,
            );
            h = hashNum28(h, res1.elements?.length ?? 0);
          }
          const res2 = actionFinalize.perform(
            els,
            finFallbackState28,
            undefined,
            finApp28,
          );
          if (res2 && !("then" in res2) && res2.appState) {
            h = hashStr28(
              h,
              res2.appState.selectedLinearElement?.elementId ?? "none",
            );
            h = hashNum28(h, res2.elements?.length ?? 0);
          }
        }
        finHash28a = h;
      },
    );

    // -------------------------------------------------------------------------
    // 28b. zindex.ts moveArrowAboveBindable (10k scene: 40x no-op hover + 15x framed reorder)
    // -------------------------------------------------------------------------
    const zBaseEls28: Mutable<NonDeletedExcalidrawElement>[] = [];
    const zArrow28 = newArrowElement({
      type: "arrow",
      x: 10,
      y: 10,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 0)],
      seed: 810_001,
    }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
    zArrow28.id = "s20-z-arrow";
    const zArrowText28 = newTextElement({
      x: 50,
      y: 0,
      text: "Edge",
      originalText: "Edge",
      containerId: zArrow28.id,
      seed: 810_002,
    }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
    zArrowText28.id = "s20-z-arrow-txt";
    zArrow28.boundElements = [{ id: zArrowText28.id, type: "text" }];
    const zLowerRect28 = newElement({
      type: "rectangle",
      x: 0,
      y: 0,
      width: 60,
      height: 40,
      seed: 810_003,
    }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
    zLowerRect28.id = "s20-z-lower";
    zBaseEls28.push(zLowerRect28, zArrow28, zArrowText28);

    const zTargetRects28: NonDeletedExcalidrawElement[] = [];
    let zNextTargetSlot = 2_000;
    for (let i = 3; i < 10_000; i++) {
      if (zTargetRects28.length < 15 && i === zNextTargetSlot) {
        const idx = zTargetRects28.length;
        const fr = newFrameElement({
          x: idx * 300,
          y: 0,
          width: 240,
          height: 160,
          seed: 815_000 + idx,
        }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
        fr.id = `s20-z-fr-${idx}`;
        const child = newElement({
          type: "rectangle",
          x: idx * 300 + 20,
          y: 20,
          width: 80,
          height: 50,
          frameId: fr.id,
          seed: 816_000 + idx,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        child.id = `s20-z-ch-${idx}`;
        const childTxt = newTextElement({
          x: idx * 300 + 30,
          y: 35,
          text: `F${idx}`,
          originalText: `F${idx}`,
          containerId: child.id,
          frameId: fr.id,
          seed: 817_000 + idx,
        }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
        childTxt.id = `s20-z-ct-${idx}`;
        child.boundElements = [{ id: childTxt.id, type: "text" }];
        zBaseEls28.push(fr, child, childTxt);
        zTargetRects28.push(child);
        zNextTargetSlot += 500;
        i += 2;
      } else {
        const r = newElement({
          type: "rectangle",
          x: (i % 100) * 100,
          y: 300 + Math.floor(i / 100) * 70,
          width: 60,
          height: 40,
          seed: 810_000 + i,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        r.id = `s20-z-bg-${i}`;
        zBaseEls28.push(r);
      }
    }
    const zSynced28 = syncInvalidIndices(zBaseEls28);

    let zMoveHash28b = 0;
    const bench28b = measureBenchmark(
      "28b. zindex.ts moveArrowAboveBindable (10k scene: 40x no-op hover + 15x framed reorder)",
      1,
      5,
      () => {
        const scene = new Scene(zSynced28.slice(), { skipValidation: true });
        let h = 2166136261;
        const pt = pointFrom<GlobalPoint>(10, 10);
        // 40x no-op hover (arrow already above zLowerRect28)
        for (let r = 0; r < 40; r++) {
          const cur = scene.getElementsIncludingDeleted();
          const res = moveArrowAboveBindable(
            pt,
            zArrow28,
            cur,
            scene.getNonDeletedElementsMap(),
            scene,
            zLowerRect28,
          );
          h = hashNum28(h, res === cur ? 1 : 0);
        }
        // 15x real framed target reorders monotonically up the 10k scene
        for (let k = 0; k < zTargetRects28.length; k++) {
          const res = moveArrowAboveBindable(
            pt,
            zArrow28,
            scene.getElementsIncludingDeleted(),
            scene.getNonDeletedElementsMap(),
            scene,
            zTargetRects28[k],
          );
          h = hashNum28(h, res.length);
        }
        const finalEls = scene.getElementsIncludingDeleted();
        const finalArrowIdx = finalEls.findIndex((e) => e.id === zArrow28.id);
        const finalTxtIdx = finalEls.findIndex((e) => e.id === zArrowText28.id);
        h = hashNum28(h, finalArrowIdx);
        h = hashNum28(h, finalTxtIdx);
        zMoveHash28b = h;
      },
    );

    // -------------------------------------------------------------------------
    // 28c. actionCanvas.tsx Zoom-to-Fit (Shift+1/2/3) + actionProperties arrowheads/arrowType (10k)
    // -------------------------------------------------------------------------
    const caEls28: Mutable<NonDeletedExcalidrawElement>[] = [];
    const caArrowSel28: Record<string, true> = {};
    let caPrimaryArrow28!: Mutable<NonDeleted<ExcalidrawArrowElement>>;
    for (let i = 0; i < 10_000; i++) {
      if (i < 10) {
        const a = newArrowElement({
          type: "arrow",
          x: i * 160,
          y: 0,
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(110, 30)],
          seed: 820_000 + i,
        }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
        a.id = `s20-ca-a-${i}`;
        caEls28.push(a);
        caArrowSel28[a.id] = true;
        if (i === 0) {
          caPrimaryArrow28 = a;
        }
      } else {
        const r = newElement({
          type: "rectangle",
          x: (i % 100) * 100,
          y: 150 + Math.floor(i / 100) * 70,
          width: 60,
          height: 40,
          seed: 820_000 + i,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        r.id = `s20-ca-r-${i}`;
        caEls28.push(r);
      }
    }
    const caScene28 = new Scene(syncInvalidIndices(caEls28), {
      skipValidation: true,
    });
    const caApp28 = {
      scene: caScene28,
      state: baseState28,
      requestUnfollow: () => {},
      isNavigationEnabled: () => true,
      viewport: {
        getOffsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
      },
    } as unknown as AppClassProperties;
    const caArrowState28: AppState = {
      ...baseState28,
      selectedElementIds: caArrowSel28,
      selectedLinearElement: new LinearElementEditor(
        caPrimaryArrow28,
        caScene28.getNonDeletedElementsMap(),
      ),
    };

    let canvasArrowHash28c = 0;
    const bench28c = measureBenchmark(
      "28c. actionCanvas ZoomToFit (18x) + actionChangeArrowhead (10x) + actionChangeArrowType (6x) on 10k",
      1,
      5,
      () => {
        let h = 2166136261;
        const els = caScene28.getElementsIncludingDeleted();
        for (let r = 0; r < 6; r++) {
          for (const zAct of [
            actionZoomToFit,
            actionZoomToFitSelection,
            actionZoomToFitSelectionInViewport,
          ]) {
            const zRes = zAct.perform(els, baseState28, undefined, caApp28);
            if (zRes && !("then" in zRes) && zRes.appState) {
              h = hashNum28(h, zRes.appState.zoom?.value ?? 0);
              h = hashNum28(h, zRes.appState.scrollX ?? 0);
              h = hashNum28(h, zRes.appState.scrollY ?? 0);
            }
          }
        }
        for (let r = 0; r < 10; r++) {
          const hRes = actionChangeArrowhead.perform(
            els,
            caArrowState28,
            { position: "end", type: r % 2 === 0 ? "triangle" : "circle" },
            caApp28,
          );
          if (hRes && !("then" in hRes) && hRes.elements) {
            h = hashStr28(
              h,
              (hRes.elements[0] as ExcalidrawArrowElement).endArrowhead ?? "",
            );
          }
        }
        for (let r = 0; r < 6; r++) {
          const tRes = actionChangeArrowType.perform(
            els,
            caArrowState28,
            r % 2 === 0 ? "sharp" : "round",
            caApp28,
          );
          if (tRes && !("then" in tRes) && tRes.appState) {
            h = hashStr28(
              h,
              tRes.appState.selectedLinearElement?.elementId ?? "none",
            );
            h = hashStr28(
              h,
              String(
                (tRes.elements?.[0] as ExcalidrawArrowElement)?.roundness
                  ?.type ?? 0,
              ),
            );
          }
        }
        canvasArrowHash28c = h;
      },
    );

    // -------------------------------------------------------------------------
    // 28d. actionLink + actionElementLink (10k scene: 100x label + PanelComponent + predicate)
    // -------------------------------------------------------------------------
    const linkEls28: Mutable<NonDeletedExcalidrawElement>[] = [];
    const linkedRect28 = newElement({
      type: "rectangle",
      x: 0,
      y: 0,
      width: 100,
      height: 60,
      link: "https://excalidraw.com",
      seed: 830_000,
    }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
    linkedRect28.id = "s20-link-0";
    linkEls28.push(linkedRect28);
    for (let i = 1; i < 10_000; i++) {
      const r = newElement({
        type: "rectangle",
        x: (i % 100) * 100,
        y: 120 + Math.floor(i / 100) * 70,
        width: 60,
        height: 40,
        seed: 830_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      r.id = `s20-link-${i}`;
      linkEls28.push(r);
    }
    const linkScene28 = new Scene(syncInvalidIndices(linkEls28), {
      skipValidation: true,
    });
    const linkState28: AppState = {
      ...baseState28,
      selectedElementIds: { [linkedRect28.id]: true },
    };
    const linkApp28 = {
      scene: linkScene28,
      state: linkState28,
      props: {} as AppClassProperties["props"],
    } as unknown as AppClassProperties;

    let linkHash28d = 0;
    const bench28d = measureBenchmark(
      "28d. actionLink + actionElementLink (10k scene: 100x label + PanelComponent + predicate)",
      1,
      5,
      () => {
        let h = 2166136261;
        const els = linkScene28.getElementsIncludingDeleted();
        for (let r = 0; r < 100; r++) {
          const lbl =
            typeof actionLink.label === "function"
              ? actionLink.label(els, linkState28, linkApp28)
              : actionLink.label;
          h = hashStr28(h, lbl);
          const panel = actionLink.PanelComponent!({
            elements: els,
            appState: linkState28,
            appProps: {} as AppClassProperties["props"],
            updateData: () => {},
            app: linkApp28,
            renderAction: () => null,
          }) as { props?: { "aria-label"?: string; checked?: boolean } } | null;
          h = hashStr28(h, panel?.props?.["aria-label"] ?? "");
          h = hashNum28(h, panel?.props?.checked ? 1 : 0);
          const canCopyLink = actionCopyElementLink.predicate!(
            els,
            linkState28,
            {} as AppClassProperties["props"],
            linkApp28,
          );
          h = hashNum28(h, canCopyLink ? 1 : 0);
        }
        linkHash28d = h;
      },
    );

    expect(bench28a.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench28b.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench28c.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench28d.medianMs).toBeGreaterThanOrEqual(0);
    expect(finHash28a).not.toBe(0);
    expect(zMoveHash28b).not.toBe(0);
    expect(canvasArrowHash28c).not.toBe(0);
    expect(linkHash28d).not.toBe(0);

    console.info(
      `[BENCH-DETAIL] Perf Shot #20 Baseline: 28a(finHash=${finHash28a}), 28b(zMoveHash=${zMoveHash28b}), 28c(canvasArrowHash=${canvasArrowHash28c}), 28d(linkHash=${linkHash28d})`,
    );
  }, 60_000);

  it("29. Phase-3 Shot #21 Baseline (MinimapRenderer 10k draw calls + actionTextAutoResize + AppSelectionTool box-select + AppFlowchart/actionDeselect)", () => {
    const hashNum29 = (h: number, v: number) =>
      Math.imul(h ^ (Math.round(v * 100) | 0), 16777619) >>> 0;
    const hashStr29 = (h: number, s: string) => {
      let acc = h;
      for (let i = 0; i < s.length; i++) {
        acc = Math.imul(acc ^ s.charCodeAt(i), 16777619) >>> 0;
      }
      return acc;
    };

    const baseState29: AppState = {
      ...getDefaultAppState(),
      width: 1400,
      height: 900,
      offsetTop: 0,
      offsetLeft: 0,
      viewModeEnabled: false,
    };

    // -------------------------------------------------------------------------
    // 29a. MinimapRenderer (minimap-shared.chunk.ts): 10k records (7k boxes + 500 frames + 2.5k paths)
    //      5x setElements + renderLayer (measures wall time + Canvas2D draw-call count)
    // -------------------------------------------------------------------------
    // Build flat Float32Array records (7,000 BOX + 500 FRAME + 2,500 4-pt PATH)
    const mmBuf: number[] = [];
    for (let i = 0; i < 7_000; i++) {
      mmBuf.push(
        MinimapRecord.BOX,
        (i % 100) * 120,
        Math.floor(i / 100) * 80,
        70,
        45,
        i % 25 === 0 ? 0.35 : 0,
      );
    }
    for (let i = 0; i < 500; i++) {
      mmBuf.push(
        MinimapRecord.FRAME,
        (i % 25) * 480,
        Math.floor(i / 25) * 320,
        440,
        280,
        0,
      );
    }
    for (let i = 0; i < 2_500; i++) {
      mmBuf.push(
        MinimapRecord.PATH,
        (i % 50) * 240,
        Math.floor(i / 50) * 160,
        i % 20 === 0 ? 0.25 : 0,
        4,
        0,
        0,
        40,
        15,
        80,
        -10,
        120,
        25,
      );
    }
    const mmRecords29 = new Float32Array(mmBuf);

    let minimapDrawCalls29a = 0;
    let minimapHash29a = 0;
    const bench29a = measureBenchmark(
      "29a. MinimapRenderer (10k records: 7k boxes + 500 frames + 2.5k paths x 5 redraws)",
      1,
      5,
      () => {
        let drawCalls = 0;
        const makeMockCtx = () => ({
          setTransform: () => {},
          clearRect: () => {},
          translate: () => {},
          rotate: () => {},
          beginPath: () => {},
          moveTo: () => {},
          lineTo: () => {},
          rect: () => {},
          roundRect: () => {},
          drawImage: () => {},
          fillRect: () => {
            drawCalls++;
          },
          strokeRect: () => {
            drawCalls++;
          },
          fill: () => {
            drawCalls++;
          },
          stroke: () => {
            drawCalls++;
          },
          fillStyle: "",
          strokeStyle: "",
          lineWidth: 1,
          lineJoin: "round",
          lineCap: "round",
          globalAlpha: 1,
        });
        const mockCanvas = {
          width: 400,
          height: 280,
          ownerDocument: {
            createElement: () => ({
              width: 1,
              height: 1,
              getContext: () => makeMockCtx(),
            }),
          },
          getContext: () => makeMockCtx(),
        } as unknown as HTMLCanvasElement;

        let h = 2166136261;
        let pendingFrame: (() => void) | null = null;
        const flushFrame = () => {
          const cb = pendingFrame;
          pendingFrame = null;
          cb?.();
        };
        const endpoint = createMinimapEndpoint(
          (msg) => {
            h = hashNum29(h, msg.transform.scale);
            h = hashNum29(h, msg.transform.translateX);
            h = hashNum29(h, msg.transform.translateY);
            if (msg.contentBounds) {
              h = hashNum29(h, msg.contentBounds[0]);
              h = hashNum29(h, msg.contentBounds[1]);
              h = hashNum29(h, msg.contentBounds[2]);
              h = hashNum29(h, msg.contentBounds[3]);
            }
          },
          {
            requestFrame: (cb) => {
              pendingFrame = cb;
              return 1;
            },
            cancelFrame: () => {
              pendingFrame = null;
            },
          },
        );
        endpoint.handle({
          type: "init",
          canvas: mockCanvas,
          config: {
            width: 200,
            height: 140,
            devicePixelRatio: 2,
            colors: { element: "#ced4da", viewport: "#6965db" },
          },
        });
        flushFrame();
        endpoint.handle({
          type: "viewport",
          viewport: { x: 0, y: 0, width: 1400, height: 900 },
        });
        flushFrame();
        for (let r = 1; r <= 5; r++) {
          endpoint.handle({
            type: "elements",
            seq: r,
            records: mmRecords29,
          });
          flushFrame();
        }
        endpoint.destroy();
        minimapDrawCalls29a = drawCalls;
        minimapHash29a = h;
      },
    );

    // -------------------------------------------------------------------------
    // 29b. actionTextAutoResize.ts (10k scene: 100x predicate + 100x keyTest + 15x Alt+W perform)
    // -------------------------------------------------------------------------
    const arEls29: Mutable<NonDeletedExcalidrawElement>[] = [];
    const arSelTexts29: Record<string, true> = {};
    let arFirstTextId29 = "";
    for (let i = 0; i < 10_000; i++) {
      if (i < 5) {
        const t = newTextElement({
          x: i * 180,
          y: 0,
          width: 120,
          height: 25,
          text: `Wrapped text sample number ${i}`,
          originalText: `Wrapped text sample number ${i}`,
          autoResize: false,
          seed: 840_000 + i,
        }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
        t.id = `s21-ar-t-${i}`;
        arEls29.push(t);
        arSelTexts29[t.id] = true;
        if (i === 0) {
          arFirstTextId29 = t.id;
        }
      } else {
        const r = newElement({
          type: "rectangle",
          x: (i % 100) * 100,
          y: 120 + Math.floor(i / 100) * 70,
          width: 60,
          height: 40,
          seed: 840_000 + i,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        r.id = `s21-ar-r-${i}`;
        arEls29.push(r);
      }
    }
    const arScene29 = new Scene(syncInvalidIndices(arEls29), {
      skipValidation: true,
    });
    const arSingleState29: AppState = {
      ...baseState29,
      selectedElementIds: { [arFirstTextId29]: true },
    };
    const arMultiState29: AppState = {
      ...baseState29,
      selectedElementIds: arSelTexts29,
    };
    const arApp29 = {
      scene: arScene29,
      state: arMultiState29,
      text: {
        getTextViewportOffsets: () => ({
          left: 0,
          right: 0,
          top: 0,
          bottom: 0,
        }),
        getMaxTextWidth: () => 800,
      },
    } as unknown as AppClassProperties;
    const altWEvent29 = {
      altKey: true,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      key: "w",
      code: "KeyW",
    } as unknown as KeyboardEvent;

    let autoResizeHash29b = 0;
    const bench29b = measureBenchmark(
      "29b. actionTextAutoResize.ts (10k scene: 100x predicate + 100x keyTest + 15x perform)",
      1,
      5,
      () => {
        let h = 2166136261;
        const els = arScene29.getElementsIncludingDeleted();
        for (let r = 0; r < 100; r++) {
          const canShow = actionTextAutoResize.predicate!(
            els,
            arSingleState29,
            {} as AppClassProperties["props"],
            arApp29,
          );
          const keyOk = actionTextAutoResize.keyTest!(
            altWEvent29,
            arSingleState29,
            els,
            arApp29,
          );
          h = hashNum29(h, canShow ? 1 : 0);
          h = hashNum29(h, keyOk ? 1 : 0);
        }
        for (let r = 0; r < 15; r++) {
          const res = actionTextAutoResize.perform(
            els,
            arMultiState29,
            undefined,
            arApp29,
          );
          if (res && !("then" in res) && res.elements) {
            const t0 = res.elements[0] as ExcalidrawTextElement;
            h = hashNum29(h, t0.autoResize ? 1 : 0);
            h = hashNum29(h, t0.width);
            h = hashNum29(h, t0.height);
          }
        }
        autoResizeHash29b = h;
      },
    );

    // -------------------------------------------------------------------------
    // 29c. AppSelectionTool.handleBoxSelectionOnPointerMove (30x 60Hz box-select moves on 10k)
    // -------------------------------------------------------------------------
    const boxSelEl29 = newElement({
      type: "selection",
      x: 0,
      y: 0,
      width: 350,
      height: 220,
      seed: 850_000,
    });
    const boxState29: AppState = {
      ...baseState29,
      activeTool: {
        type: "selection",
        customType: null,
        locked: false,
        fromSelection: false,
        lastActiveTool: null,
      },
      selectionElement: boxSelEl29,
    };
    let lastBoxNextSelCount29 = 0;
    let lastBoxHyperlink29: AppState["showHyperlinkPopup"] = false;
    const boxApp29 = {
      scene: arScene29,
      state: boxState29,
      setState: (
        updater:
          | Partial<AppState>
          | ((prev: AppState) => Partial<AppState> | null),
      ) => {
        const patch =
          typeof updater === "function" ? updater(boxState29) : updater;
        if (patch && patch.selectedElementIds) {
          lastBoxNextSelCount29 = Object.keys(patch.selectedElementIds).length;
        }
        if (patch && "showHyperlinkPopup" in patch) {
          lastBoxHyperlink29 = patch.showHyperlinkPopup ?? false;
        }
      },
    } as unknown as App;
    const selTool29 = new AppSelectionTool(boxApp29);
    const boxPointerEvent29 = { shiftKey: false } as unknown as PointerEvent;
    const boxPointerDown29 = {
      boxSelection: { hasOccurred: false },
      withCmdOrCtrl: false,
      hit: { element: null },
    } as unknown as PointerDownState;

    let boxSelHash29c = 0;
    const bench29c = measureBenchmark(
      "29c. AppSelectionTool.handleBoxSelectionOnPointerMove (30x 60Hz box-select moves on 10k)",
      1,
      5,
      () => {
        let h = 2166136261;
        for (let r = 0; r < 30; r++) {
          selTool29.handleBoxSelectionOnPointerMove(
            boxPointerEvent29,
            boxPointerDown29,
          );
          h = hashNum29(h, lastBoxNextSelCount29);
          h = hashStr29(h, String(lastBoxHyperlink29));
        }
        boxSelHash29c = h;
      },
    );

    // -------------------------------------------------------------------------
    // 29d. AppFlowchart keydown (100x Alt/Ctrl+Arrow) + actionDeselect (100x Escape keyTest + 10x editingGroup)
    // -------------------------------------------------------------------------
    const fcState29: AppState = {
      ...baseState29,
      selectedElementIds: { [arEls29[10].id]: true },
    };
    const fcApp29 = {
      scene: arScene29,
      state: fcState29,
      setState: () => {},
      cursor: { applyForTool: () => {} },
    } as unknown as App;
    const flowchart29 = new AppFlowchart(fcApp29);
    const altArrowEv29 = {
      type: "keydown",
      key: "ArrowRight",
      altKey: true,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      preventDefault: () => {},
      stopPropagation: () => {},
    } as unknown as KeyboardEvent;
    const escEv29 = {
      key: "Escape",
      target: null,
    } as unknown as KeyboardEvent;

    let fcDeselectHash29d = 0;
    const bench29d = measureBenchmark(
      "29d. AppFlowchart (100x Alt+Arrow) + actionDeselect.keyTest (100x Escape) on 10k",
      1,
      5,
      () => {
        let h = 2166136261;
        const els = arScene29.getElementsIncludingDeleted();
        for (let r = 0; r < 100; r++) {
          const nav = flowchart29.handleKeyEvent(altArrowEv29);
          const esc = actionDeselect.keyTest!(
            escEv29,
            fcState29,
            els,
            fcApp29 as unknown as AppClassProperties,
          );
          h = hashNum29(h, nav ? 1 : 0);
          h = hashNum29(h, esc ? 1 : 0);
        }
        fcDeselectHash29d = h;
      },
    );

    expect(bench29a.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench29b.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench29c.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench29d.medianMs).toBeGreaterThanOrEqual(0);
    expect(minimapHash29a).not.toBe(0);
    expect(autoResizeHash29b).not.toBe(0);
    expect(boxSelHash29c).not.toBe(0);
    expect(fcDeselectHash29d).not.toBe(0);

    console.info(
      `[BENCH-DETAIL] Perf Shot #21 Baseline: 29a(minimapHash=${minimapHash29a}, drawCalls=${minimapDrawCalls29a}), 29b(autoResizeHash=${autoResizeHash29b}), 29c(boxSelHash=${boxSelHash29c}), 29d(fcDeselectHash=${fcDeselectHash29d})`,
    );
  }, 60_000);

  it("30. Phase-3 Shot #22 Baseline (getTransformHandleAt/resizeTest + AppSelection 10k + interactiveScene multi-select + bucketFill/duplicateDraggedSelection)", () => {
    const hashNum30 = (h: number, v: number) =>
      Math.imul(h ^ (Math.round(v * 100) | 0), 16777619) >>> 0;
    const hashStr30 = (h: number, s: string) => {
      let acc = h >>> 0;
      for (let i = 0; i < s.length; i++) {
        acc = Math.imul(acc ^ s.charCodeAt(i), 16777619) >>> 0;
      }
      return acc;
    };

    const desktopEditorInterface30: EditorInterface = {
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

    // Build shared 10k scene with frames, bound texts, groups, arrows, and plain shapes
    const rawEls30: Mutable<NonDeletedExcalidrawElement>[] = [];
    const frameIds30: ExcalidrawFrameLikeElement["id"][] = [];
    const arrowIds30: ExcalidrawElement["id"][] = [];
    const containerIds30: ExcalidrawElement["id"][] = [];

    // 20 frames x 5 children each = 120 elements
    for (let f = 0; f < 20; f++) {
      const fId = `s22-frame-${f}` as ExcalidrawFrameLikeElement["id"];
      frameIds30.push(fId);
      for (let c = 0; c < 5; c++) {
        const child = newElement({
          type: "rectangle",
          x: f * 300 + c * 40,
          y: 20,
          width: 30,
          height: 25,
          frameId: fId,
          seed: 900_000 + f * 10 + c,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        child.id = `s22-f${f}-c${c}`;
        rawEls30.push(child);
      }
      const frame = newFrameElement({
        x: f * 300 - 10,
        y: 10,
        width: 240,
        height: 120,
        name: `Frame ${f}`,
        seed: 900_500 + f,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      frame.id = fId;
      rawEls30.push(frame);
    }

    // 50 labeled containers (adjacent [container, boundText]) = 100 elements
    for (let i = 0; i < 50; i++) {
      const box = newElement({
        type: "rectangle",
        x: i * 140,
        y: 200,
        width: 100,
        height: 60,
        seed: 901_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      box.id = `s22-box-${i}`;
      const lbl = newTextElement({
        x: i * 140 + 10,
        y: 218,
        width: 80,
        height: 24,
        text: `Box ${i}`,
        originalText: `Box ${i}`,
        containerId: box.id,
        seed: 901_500 + i,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      lbl.id = `s22-box-txt-${i}`;
      box.boundElements = [{ id: lbl.id, type: "text" }];
      containerIds30.push(box.id);
      rawEls30.push(box, lbl);
    }

    // 20 bound arrows connecting boxes
    for (let i = 0; i < 20; i++) {
      const srcBox = rawEls30[120 + i * 2] as Mutable<
        NonDeleted<ExcalidrawRectangleElement>
      >;
      const dstBox = rawEls30[120 + (i + 1) * 2] as Mutable<
        NonDeleted<ExcalidrawRectangleElement>
      >;
      const arr = newArrowElement({
        type: "arrow",
        x: srcBox.x + 100,
        y: srcBox.y + 30,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(40, 0)],
        seed: 902_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arr.id = `s22-arr-${i}`;
      arr.startBinding = {
        elementId: srcBox.id,
        fixedPoint: [1, 0.5],
        mode: "orbit",
      };
      arr.endBinding = {
        elementId: dstBox.id,
        fixedPoint: [0, 0.5],
        mode: "orbit",
      };
      srcBox.boundElements = [
        ...(srcBox.boundElements ?? []),
        { id: arr.id, type: "arrow" },
      ];
      dstBox.boundElements = [
        ...(dstBox.boundElements ?? []),
        { id: arr.id, type: "arrow" },
      ];
      arrowIds30.push(arr.id);
      rawEls30.push(arr);
    }

    // Remaining up to 10,000 elements (mix of ungrouped + grouped + locked)
    for (let i = rawEls30.length; i < 10_000; i++) {
      const r = newElement({
        type: "rectangle",
        x: (i % 100) * 110,
        y: 350 + Math.floor(i / 100) * 80,
        width: 80,
        height: 50,
        locked: i % 50 === 0,
        groupIds: i >= 500 && i < 600 ? [`s22-grp-${Math.floor(i / 5)}`] : [],
        seed: 910_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      r.id = `s22-rect-${i}`;
      rawEls30.push(r);
    }

    const scene30 = new Scene(syncInvalidIndices(rawEls30), {
      skipValidation: true,
    });
    const baseState30: AppState = {
      ...getDefaultAppState(),
      width: 1400,
      height: 900,
      offsetTop: 0,
      offsetLeft: 0,
      scrollX: 0,
      scrollY: 0,
      zoom: { value: 1 as NormalizedZoomValue },
    };

    // -------------------------------------------------------------------------
    // 30a. AppSelectionTool.getTransformHandleAt (60x single-sel 60Hz hover) +
    //      direct getElementWithTransformHandleType (20x on 10k)
    // -------------------------------------------------------------------------
    const hoverTarget30 = scene30.getNonDeletedElement(
      "s22-rect-9500",
    )! as NonDeleted<ExcalidrawRectangleElement>;
    const hoverState30: AppState = {
      ...baseState30,
      selectedElementIds: { [hoverTarget30.id]: true },
    };
    const hoverApp30 = {
      scene: scene30,
      state: hoverState30,
      editorInterface: desktopEditorInterface30,
    } as unknown as App;
    const hoverTool30 = new AppSelectionTool(hoverApp30);
    const hoverSel30 = [hoverTarget30];
    const hoverCoords30: Array<[number, number]> = [
      [hoverTarget30.x - 4, hoverTarget30.y - 4], // nw corner hit
      [hoverTarget30.x + hoverTarget30.width + 4, hoverTarget30.y - 4], // ne hit
      [hoverTarget30.x + hoverTarget30.width / 2, hoverTarget30.y - 20], // rotation hit
      [hoverTarget30.x + hoverTarget30.width / 2, hoverTarget30.y - 4], // n side hit
      [hoverTarget30.x + hoverTarget30.width / 2, hoverTarget30.y + 25], // center miss
      [0, 0], // far away miss
    ];

    let handleHash30a = 0;
    const bench30a = measureBenchmark(
      "30a. AppSelectionTool.getTransformHandleAt (60x single-sel hover) + resizeTest (20x on 10k)",
      1,
      5,
      () => {
        let h = 2166136261;
        const nonDel = scene30.getNonDeletedElements();
        const nonDelMap = scene30.getNonDeletedElementsMap();
        for (let i = 0; i < 60; i++) {
          const [px, py] = hoverCoords30[i % hoverCoords30.length];
          const hit = hoverTool30.getTransformHandleAt(
            hoverSel30,
            px,
            py,
            "mouse",
          );
          h = hashStr30(h, hit ? hit.transformHandleType : "none");
        }
        for (let i = 0; i < 20; i++) {
          const [px, py] = hoverCoords30[i % hoverCoords30.length];
          const hit = getElementWithTransformHandleType(
            nonDel,
            hoverState30,
            px,
            py,
            hoverState30.zoom,
            "mouse",
            nonDelMap,
            desktopEditorInterface30,
          );
          h = hashStr30(
            h,
            hit && hit.transformHandleType ? hit.transformHandleType : "none",
          );
        }
        handleHash30a = h;
      },
    );

    // -------------------------------------------------------------------------
    // 30b. App.selection.ts (10k: 30x AppSelection.select + 20x add + 20x remove +
    //      30x getSelectionStateForElements box-select style)
    // -------------------------------------------------------------------------
    let curSelState30: AppState = { ...baseState30 };
    const selApp30 = {
      scene: scene30,
      get state() {
        return curSelState30;
      },
      setState: (
        updater:
          | Partial<AppState>
          | ((prev: AppState) => Partial<AppState> | null),
      ) => {
        const patch =
          typeof updater === "function" ? updater(curSelState30) : updater;
        if (patch) {
          curSelState30 = { ...curSelState30, ...patch };
        }
      },
      finishImageCropping: () => {},
      store: { scheduleAction: () => {} },
      text: {
        isEditing: () => false,
        finishEditing: () => {},
      },
    } as unknown as App;
    const appSelection30 = new AppSelection(selApp30);
    const nonDel30 = scene30.getNonDeletedElements();
    const pickTargets30 = [
      scene30.getNonDeletedElement("s22-rect-1000")!,
      scene30.getNonDeletedElement("s22-rect-2000")!,
      scene30.getNonDeletedElement("s22-arr-0")!,
      scene30.getNonDeletedElement("s22-rect-510")!, // grouped
      scene30.getNonDeletedElement("s22-rect-3000")!,
    ];
    const boxTargets30 = nonDel30.slice(1000, 1025);

    let selStateHash30b = 0;
    const bench30b = measureBenchmark(
      "30b. App.selection.ts (10k: 30x select + 20x add + 20x remove + 30x box getSelectionStateForElements)",
      1,
      5,
      () => {
        let h = 2166136261;
        curSelState30 = { ...baseState30 };
        for (let i = 0; i < 30; i++) {
          appSelection30.select(pickTargets30[i % pickTargets30.length]);
          h = hashNum30(
            h,
            Object.keys(curSelState30.selectedElementIds).length,
          );
          h = hashNum30(h, curSelState30.selectedLinearElement ? 1 : 0);
        }
        for (let i = 0; i < 20; i++) {
          appSelection30.add(pickTargets30[(i + 1) % pickTargets30.length]);
          h = hashNum30(
            h,
            Object.keys(curSelState30.selectedElementIds).length,
          );
          appSelection30.remove(pickTargets30[(i + 1) % pickTargets30.length]);
          h = hashNum30(
            h,
            Object.keys(curSelState30.selectedElementIds).length,
          );
        }
        for (let i = 0; i < 30; i++) {
          const st = getSelectionStateForElements(
            boxTargets30,
            nonDel30,
            baseState30,
          );
          h = hashNum30(h, Object.keys(st.selectedElementIds).length);
          h = hashNum30(h, st.selectedLinearElement ? 1 : 0);
        }
        selStateHash30b = h;
      },
    );

    // -------------------------------------------------------------------------
    // 30c. interactiveScene.ts multi-selection 60Hz render (40 frames, 25 ungrouped sel on 10k)
    // -------------------------------------------------------------------------
    const multiSelIds30c: Record<string, true> = {};
    for (let i = 0; i < 25; i++) {
      multiSelIds30c[`s22-rect-${1000 + i * 50}`] = true; // mix of locked & unlocked
    }
    const multiState30c: AppState = {
      ...baseState30,
      selectedElementIds: multiSelIds30c,
      selectedGroupIds: {},
      editingGroupId: null,
      selectedLinearElement: null,
    };
    const multiSelEls30c = scene30.getSelectedElements(multiState30c);
    const allMap30c = scene30.getNonDeletedElementsMap();
    const renderMap30c = toBrandedType<RenderableElementsMap>(allMap30c);
    const multiApp30c = createSnappingApp(multiState30c, scene30);
    const multiCanvas30c = document.createElement("canvas");
    multiCanvas30c.width = 1400;
    multiCanvas30c.height = 900;
    const multiRenderConfig30c: InteractiveCanvasRenderConfig = {
      remoteSelectedElementIds: new Map(),
      remotePointerViewportCoords: new Map(),
      remotePointerUserStates: new Map(),
      remotePointerUsernames: new Map(),
      remotePointerButton: new Map(),
      selectionColor: "#6965db",
      lastViewportPosition: { x: 0, y: 0 },
      renderScrollbars: false,
    };

    let multiBorderCount30c = 0;
    let multiBorderHash30c = 0;
    const bench30c = measureBenchmark(
      "30c. interactiveScene.ts multi-select 60Hz render (40 frames, 25 ungrouped sel on 10k)",
      1,
      5,
      () => {
        for (let f = 0; f < 40; f++) {
          renderInteractiveScene({
            app: multiApp30c,
            canvas: multiCanvas30c,
            elementsMap: renderMap30c,
            visibleElements: multiSelEls30c,
            selectedElements: multiSelEls30c,
            allElementsMap: allMap30c,
            scale: 1,
            appState: multiState30c,
            renderConfig: multiRenderConfig30c,
            editorInterface: desktopEditorInterface30,
            callback: () => {},
            deltaTime: 16,
          });
        }
      },
    );
    {
      const origStrokeRect = RendererHelpers.strokeRectWithRotation_simple;
      let count = 0;
      let h = 2166136261;
      const spy = vi
        .spyOn(RendererHelpers, "strokeRectWithRotation_simple")
        .mockImplementation(
          (ctx, x, y, w, ht, cx, cy, angle, fill = false, radius = 0) => {
            if (!fill) {
              count++;
              h = hashNum30(h, x);
              h = hashNum30(h, y);
              h = hashNum30(h, w);
              h = hashNum30(h, ht);
            }
            origStrokeRect(ctx, x, y, w, ht, cx, cy, angle, fill, radius);
          },
        );
      try {
        renderInteractiveScene({
          app: multiApp30c,
          canvas: multiCanvas30c,
          elementsMap: renderMap30c,
          visibleElements: multiSelEls30c,
          selectedElements: multiSelEls30c,
          allElementsMap: allMap30c,
          scale: 1,
          appState: multiState30c,
          renderConfig: multiRenderConfig30c,
          editorInterface: desktopEditorInterface30,
          callback: () => {},
          deltaTime: 16,
        });
        multiBorderCount30c = count;
        multiBorderHash30c = h;
      } finally {
        spy.mockRestore();
      }
    }

    // -------------------------------------------------------------------------
    // 30d. App.bucketFill.ts resolveBucketFillInsertionIndex (20x on 10k) +
    //      App.duplicate.ts duplicateDraggedSelection (6x Alt-drag on 10k)
    // -------------------------------------------------------------------------
    const allEls30 = scene30.getElementsIncludingDeleted();
    const fillCases30: Array<{
      elementId: ExcalidrawElement["id"];
      placement: "above" | "below";
      frameId: ExcalidrawFrameLikeElement["id"] | null;
    }> = [
      { elementId: "s22-f5-c2", placement: "above", frameId: frameIds30[5] },
      { elementId: "s22-f5-c2", placement: "below", frameId: frameIds30[5] },
      { elementId: "s22-box-10", placement: "above", frameId: null },
      { elementId: "s22-box-txt-10", placement: "below", frameId: null },
      { elementId: "s22-rect-5000", placement: "above", frameId: null },
    ];

    let fillDupHash30d = 0;
    const bench30d = measureBenchmark(
      "30d. resolveBucketFillInsertionIndex (20x on 10k) + duplicateDraggedSelection (6x on 10k)",
      1,
      5,
      () => {
        let h = 2166136261;
        for (let i = 0; i < 20; i++) {
          const tc = fillCases30[i % fillCases30.length];
          const idx = resolveBucketFillInsertionIndex(
            allEls30,
            { elementId: tc.elementId, placement: tc.placement },
            tc.frameId,
          );
          h = hashNum30(h, idx ?? -1);
        }

        // 6x Alt-drag duplicateDraggedSelection of a bound box + arrow on 10k
        const origBox = scene30.getNonDeletedElement(containerIds30[0])!;
        const origArr = scene30.getNonDeletedElement(arrowIds30[0])!;
        for (let r = 0; r < 6; r++) {
          const dupScene = new Scene(allEls30, { skipValidation: true });
          const dupState: AppState = {
            ...baseState30,
            selectedElementIds: { [origBox.id]: true, [origArr.id]: true },
          };
          let dupAppState = dupState;
          let replacedLen = 0;
          const dupApp = {
            scene: dupScene,
            props: {},
            renderEnvironment: undefined,
            get state() {
              return dupAppState;
            },
            setState: (
              updater:
                | Partial<AppState>
                | ((prev: AppState) => Partial<AppState> | null),
            ) => {
              const patch =
                typeof updater === "function" ? updater(dupAppState) : updater;
              if (patch) {
                dupAppState = { ...dupAppState, ...patch };
              }
            },
            maybeCacheSnapData: () => {},
          } as unknown as App;
          const dupController = new AppDuplicate(dupApp, {
            getPointerCount: () => 1,
          });
          const pds = {
            originalElements: new Map<string, NonDeletedExcalidrawElement>([
              [origBox.id, { ...origBox, x: origBox.x - 10 }],
              [origArr.id, { ...origArr, x: origArr.x - 10 }],
            ]),
            hit: {
              element: origBox,
              hasBeenDuplicated: false,
              wasAddedToSelection: false,
              editedTextId: null,
              allHitElements: [origBox],
              advancedListMarkers: [],
            },
            drag: { origin: { x: 0, y: 0 } },
          } as unknown as PointerDownState;
          dupController.duplicateDraggedSelection(pds, {
            clientX: 100,
            clientY: 100,
          } as unknown as PointerEvent);
          replacedLen = dupScene.getElementsIncludingDeleted().length;
          h = hashNum30(h, replacedLen);
          h = hashNum30(h, Object.keys(dupAppState.selectedElementIds).length);
        }
        fillDupHash30d = h;
      },
    );

    expect(bench30a.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench30b.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench30c.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench30d.medianMs).toBeGreaterThanOrEqual(0);
    expect(handleHash30a).not.toBe(0);
    expect(selStateHash30b).not.toBe(0);
    expect(multiBorderCount30c).toBe(25);
    expect(multiBorderHash30c).not.toBe(0);
    expect(fillDupHash30d).not.toBe(0);

    console.info(
      `[BENCH-DETAIL] Perf Shot #22 Baseline: 30a(handleHash=${handleHash30a}), 30b(selStateHash=${selStateHash30b}), 30c(borders=${multiBorderCount30c}, multiBorderHash=${multiBorderHash30c}), 30d(fillDupHash=${fillDupHash30d})`,
    );
  }, 60_000);

  it("31. Phase-3 Shot #23 Baseline (60Hz text-tool hover + Scene.getElementIndex + frame.ts 10k + lasso AABB + ActionManager.handleKeyDown)", () => {
    const hashNum31 = (h: number, v: number) =>
      Math.imul(h ^ (Math.round(v * 100) | 0), 16777619) >>> 0;
    const hashStr31 = (h: number, s: string) => {
      let acc = h >>> 0;
      for (let i = 0; i < s.length; i++) {
        acc = Math.imul(acc ^ s.charCodeAt(i), 16777619) >>> 0;
      }
      return acc;
    };

    const baseState31: AppState = {
      ...getDefaultAppState(),
      width: 1400,
      height: 900,
      offsetTop: 0,
      offsetLeft: 0,
      scrollX: 0,
      scrollY: 0,
      zoom: { value: 1 as NormalizedZoomValue },
    };

    // Build shared 10k scene: 30 frames (5 children each = 180), 1,500 arrows, 8,320 shapes (incl. 200 groups)
    const rawEls31: Mutable<NonDeletedExcalidrawElement>[] = [];
    const frames31: NonDeleted<ExcalidrawFrameElement>[] = [];
    for (let f = 0; f < 30; f++) {
      const fId = `s23-frame-${f}` as ExcalidrawFrameLikeElement["id"];
      const fx = f * 350;
      const fy = 0;
      for (let c = 0; c < 5; c++) {
        const child = newElement({
          type: "rectangle",
          x: fx + 15 + c * 50,
          y: fy + 20,
          width: 40,
          height: 35,
          frameId: fId,
          seed: 950_000 + f * 10 + c,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        child.id = `s23-f${f}-c${c}`;
        rawEls31.push(child);
      }
      const frame = newFrameElement({
        x: fx,
        y: fy,
        width: 300,
        height: 150,
        name: `Frame ${f}`,
        seed: 951_000 + f,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      frame.id = fId;
      frames31.push(frame);
      rawEls31.push(frame);
    }

    // 1,500 arrows (mostly unrotated, 10% rotated)
    const arrows31: NonDeleted<ExcalidrawArrowElement>[] = [];
    for (let i = 0; i < 1_500; i++) {
      const ax = (i % 50) * 200;
      const ay = 250 + Math.floor(i / 50) * 120;
      const arr = newArrowElement({
        type: "arrow",
        x: ax,
        y: ay,
        angle: (i % 10 === 0 ? 0.35 : 0) as Radians,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(90, 20)],
        seed: 952_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arr.id = `s23-arr-${i}`;
      arrows31.push(arr);
      rawEls31.push(arr);
    }

    // Remaining shapes up to 10,000 (first 1,000 in 200 groups of 5, rest ungrouped)
    for (let i = rawEls31.length; i < 10_000; i++) {
      const idx = i - 1_680;
      const gIds: GroupId[] =
        idx < 1_000
          ? [
              `s23-grp-inner-${Math.floor(idx / 5)}` as GroupId,
              `s23-grp-outer-${Math.floor(idx / 25)}` as GroupId,
            ]
          : [];
      const r = newElement({
        type: "rectangle",
        x: (idx % 100) * 120,
        y: 4_000 + Math.floor(idx / 100) * 90,
        width: 80,
        height: 55,
        backgroundColor: idx % 3 === 0 ? "#a5d8ff" : "transparent",
        groupIds: gIds,
        seed: 960_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      r.id = `s23-rect-${idx}`;
      rawEls31.push(r);
    }

    const scene31 = new Scene(syncInvalidIndices(rawEls31), {
      skipValidation: true,
    });
    const nonDel31 = scene31.getNonDeletedElements();
    const nonDelMap31 = scene31.getNonDeletedElementsMap();

    // -------------------------------------------------------------------------
    // 31a. 60Hz Text-Tool Hover (40x getUnboundArrowEndpointAtPoint +
    //      AppText.getTextBindableContainerAtPosition + 2x Scene.getElementIndex on 10k)
    // -------------------------------------------------------------------------
    const textApp31 = {
      scene: scene31,
      state: baseState31,
      isClippedByFrameAt: () => false,
      getElementHitThreshold: () => 10,
    } as unknown as App;
    const appText31 = new AppText(textApp31, {
      getContainer: () => null,
      getStylesPanelMode: () => "full",
    });
    const hoverProbes31: Array<[number, number]> = [
      [arrows31[750].x + 90, arrows31[750].y + 20], // arrow end hit
      [arrows31[1200].x, arrows31[1200].y], // arrow start hit
      [40, 4_025], // rect container hit
      [15_000, 15_000], // empty canvas miss
    ];

    let textHoverHash31a = 0;
    const bench31a = measureBenchmark(
      "31a. 60Hz Text-Tool Hover (40x arrowEndpointText + AppText container + Scene.getElementIndex on 10k)",
      1,
      5,
      () => {
        let h = 2166136261;
        for (let i = 0; i < 40; i++) {
          const [px, py] = hoverProbes31[i % hoverProbes31.length];
          const ep = getUnboundArrowEndpointAtPoint(
            pointFrom<GlobalPoint>(px, py),
            nonDel31,
            nonDelMap31,
            baseState31.zoom,
          );
          const cont = appText31.getTextBindableContainerAtPosition(px, py);
          const idx1 = scene31.getElementIndex(
            ep ? ep.arrow.id : "s23-rect-8000",
          );
          const idx2 = scene31.getElementIndex(cont ? cont.id : "s23-arr-1499");
          h = hashStr31(h, ep ? `${ep.arrow.id}:${ep.startOrEnd}` : "none");
          h = hashStr31(h, cont ? cont.id : "none");
          h = hashNum31(h, idx1);
          h = hashNum31(h, idx2);
        }
        textHoverHash31a = h;
      },
    );

    // -------------------------------------------------------------------------
    // 31b. frame.ts 10k hotspots (30x isElementInFrame nested-group drag +
    //      30x omitGroupsContainingFrameLikes + 10x getElementsInResizingFrame +
    //      15x bindElementsToFramesAfterDuplication on non-framed dup)
    // -------------------------------------------------------------------------
    const groupedDragEl31 = scene31.getNonDeletedElement("s23-rect-10")!;
    const editingDragState31: AppState = {
      ...baseState31,
      selectedElementIds: { [groupedDragEl31.id]: true },
      selectedElementsAreBeingDragged: true,
      editingGroupId: groupedDragEl31.groupIds[0],
      frameToHighlight: frames31[0],
    };
    const groupedDragNoHighlightState31: AppState = {
      ...baseState31,
      selectedElementIds: { [groupedDragEl31.id]: true },
      selectedElementsAreBeingDragged: true,
      editingGroupId: null,
      frameToHighlight: frames31[0],
    };
    const ungroupedSel31 = nonDel31.slice(3_000, 3_050);
    const nonFramedOrig31 = nonDel31.slice(4_000, 4_005);
    const dummyDupMap31 = new Map<string, string>(
      nonFramedOrig31.map((el) => [el.id, `${el.id}-dup`]),
    );
    const allEls31 = scene31.getElementsIncludingDeleted();

    let frameHotHash31b = 0;
    const bench31b = measureBenchmark(
      "31b. frame.ts 10k (30x isElementInFrame + 30x omitGroups + 10x resizingFrame + 15x bindDup)",
      1,
      5,
      () => {
        let h = 2166136261;
        for (let i = 0; i < 30; i++) {
          const inF1 = isElementInFrame(
            groupedDragEl31,
            nonDelMap31,
            editingDragState31,
            { targetFrame: frames31[0] },
          );
          const inF2 = isElementInFrame(
            groupedDragEl31,
            nonDelMap31,
            groupedDragNoHighlightState31,
            { targetFrame: frames31[0] },
          );
          const kept = omitGroupsContainingFrameLikes(nonDel31, ungroupedSel31);
          h = hashNum31(h, inF1 ? 1 : 0);
          h = hashNum31(h, inF2 ? 1 : 0);
          h = hashNum31(h, kept.length);
        }
        for (let i = 0; i < 10; i++) {
          const res = getElementsInResizingFrame(
            allEls31,
            frames31[i % frames31.length],
            baseState31,
            nonDelMap31,
          );
          h = hashNum31(h, res.length);
        }
        for (let i = 0; i < 15; i++) {
          bindElementsToFramesAfterDuplication(
            allEls31,
            nonFramedOrig31,
            dummyDupMap31,
          );
          h = hashNum31(h, i + 1);
        }
        frameHotHash31b = h;
      },
    );

    // -------------------------------------------------------------------------
    // 31c. lasso/utils.ts getLassoSelectedElementIds (20x on 10k: overlap + contain)
    // -------------------------------------------------------------------------
    const lassoPath31: GlobalPoint[] = [
      pointFrom<GlobalPoint>(10, 3_980),
      pointFrom<GlobalPoint>(420, 3_980),
      pointFrom<GlobalPoint>(420, 4_250),
      pointFrom<GlobalPoint>(10, 4_250),
    ];

    let lassoHotHash31c = 0;
    const bench31c = measureBenchmark(
      "31c. lasso/utils.ts getLassoSelectedElementIds (20x overlap+contain on 10k)",
      1,
      5,
      () => {
        let h = 2166136261;
        for (let i = 0; i < 20; i++) {
          const mode = i % 2 === 0 ? "overlap" : "contain";
          const res = getLassoSelectedElementIds({
            lassoPath: lassoPath31,
            elements: nonDel31,
            elementsMap: nonDelMap31,
            elementsSegments: new Map(),
            intersectedElements: new Set(),
            enclosedElements: new Set(),
            mode,
            lazySegments: true,
          });
          h = hashNum31(h, res.selectedElementIds.length);
          if (res.selectedElementIds.length > 0) {
            h = hashStr31(h, res.selectedElementIds[0]);
          }
        }
        lassoHotHash31c = h;
      },
    );

    // -------------------------------------------------------------------------
    // 31d. ActionManager.handleKeyDown (1,000x keydowns across 60 actions)
    // -------------------------------------------------------------------------
    const mockKeyApp31 = {
      props: { UIOptions: { canvasActions: {} } },
      isInteractionEnabled: () => true,
      isNavigationEnabled: () => true,
      viewport: { isLockedTransitionPending: false },
      editorInterface: { formFactor: "desktop" },
    } as unknown as AppClassProperties;
    const am31 = new ActionManager(
      () => {},
      () => baseState31,
      () => allEls31,
      mockKeyApp31,
    );
    for (let i = 0; i < 60; i++) {
      const targetKey = `F${i}`;
      am31.registerAction({
        name: `benchAction${i}` as ActionName,
        label: "",
        trackEvent: false,
        keyPriority: i % 5,
        perform: () => false,
        keyTest: (ev) => ev.key === targetKey,
      } as Action);
    }
    const missKeyEv31 = {
      key: "a",
      preventDefault: () => {},
      stopPropagation: () => {},
    } as unknown as KeyboardEvent;
    const hitKeyEv31 = {
      key: "F42",
      preventDefault: () => {},
      stopPropagation: () => {},
    } as unknown as KeyboardEvent;

    let keyDownHash31d = 0;
    const bench31d = measureBenchmark(
      "31d. ActionManager.handleKeyDown (1,000x keydowns across 60 actions)",
      1,
      5,
      () => {
        let h = 2166136261;
        for (let i = 0; i < 1_000; i++) {
          const handled = am31.handleKeyDown(
            i % 10 === 0 ? hitKeyEv31 : missKeyEv31,
          );
          h = hashNum31(h, handled ? 1 : 0);
        }
        keyDownHash31d = h;
      },
    );

    expect(bench31a.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench31b.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench31c.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench31d.medianMs).toBeGreaterThanOrEqual(0);
    expect(textHoverHash31a).not.toBe(0);
    expect(frameHotHash31b).not.toBe(0);
    expect(lassoHotHash31c).not.toBe(0);
    expect(keyDownHash31d).not.toBe(0);

    console.info(
      `[BENCH-DETAIL] Perf Shot #23 Baseline: 31a(textHoverHash=${textHoverHash31a}), 31b(frameHotHash=${frameHotHash31b}), 31c(lassoHotHash=${lassoHotHash31c}), 31d(keyDownHash=${keyDownHash31d})`,
    );
  }, 60_000);

  it("32. Phase-3 Shot #24 Baseline (duplicateElements in-place 10k + zindex step/end + actionDeleteSelected/Eraser + changeProperty/SearchMenu)", () => {
    const hashNum32 = (h: number, v: number) =>
      Math.imul(h ^ (Math.round(v * 100) | 0), 16777619) >>> 0;
    const hashStr32 = (h: number, s: string) => {
      let acc = h >>> 0;
      for (let i = 0; i < s.length; i++) {
        acc = Math.imul(acc ^ s.charCodeAt(i), 16777619) >>> 0;
      }
      return acc;
    };

    const baseState32: AppState = {
      ...getDefaultAppState(),
      width: 1400,
      height: 900,
      offsetTop: 0,
      offsetLeft: 0,
      scrollX: 0,
      scrollY: 0,
      zoom: { value: 1 as NormalizedZoomValue },
    };

    // Build shared 10k scene:
    // - 2,000 labeled containers (rect + bound text = 4,000 elements)
    // - 1,000 standalone texts
    // - 5,000 shapes (first 40 in editing groups of 4, 200 arrows, rest unrotated/rotated shapes)
    const rawEls32: Mutable<NonDeletedExcalidrawElement>[] = [];
    const labeledRects32: NonDeleted<ExcalidrawRectangleElement>[] = [];
    const plainRects32: NonDeleted<ExcalidrawRectangleElement>[] = [];
    const groupRects32: NonDeleted<ExcalidrawRectangleElement>[] = [];

    for (let i = 0; i < 2_000; i++) {
      const rx = (i % 50) * 140;
      const ry = Math.floor(i / 50) * 100;
      const rectId = `s24-lrect-${i}`;
      const textId = `s24-ltext-${i}`;
      const rect = newElement({
        type: "rectangle",
        x: rx,
        y: ry,
        width: 110,
        height: 60,
        boundElements: [{ id: textId, type: "text" }],
        seed: 970_000 + i * 2,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rect.id = rectId;
      const label = i % 250 === 7 ? `AlphaTarget Node ${i}` : `Label Box ${i}`;
      const txt = newTextElement({
        x: rx + 10,
        y: ry + 20,
        text: label,
        originalText: label,
        containerId: rectId,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 16,
        seed: 970_001 + i * 2,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      txt.id = textId;
      txt.width = 90;
      txt.height = 20;
      labeledRects32.push(rect);
      rawEls32.push(rect, txt);
    }

    for (let i = 0; i < 1_000; i++) {
      const label = `Standalone Note ${i} ${WORDS[i % WORDS.length]}`;
      const txt = newTextElement({
        x: (i % 40) * 180,
        y: 5_000 + Math.floor(i / 40) * 60,
        text: label,
        originalText: label,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 18,
        seed: 975_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      txt.id = `s24-stext-${i}`;
      txt.width = 140;
      txt.height = 24;
      rawEls32.push(txt);
    }

    for (let i = 0; i < 200; i++) {
      const arr = newArrowElement({
        type: "arrow",
        x: (i % 20) * 160,
        y: 7_000 + Math.floor(i / 20) * 90,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(80, 30)],
        seed: 977_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arr.id = `s24-arr-${i}`;
      rawEls32.push(arr);
    }

    for (let i = rawEls32.length; i < 10_000; i++) {
      const idx = i - 5_200;
      const gIds: GroupId[] =
        idx < 40 ? [`s24-grp-${Math.floor(idx / 4)}` as GroupId] : [];
      const r = newElement({
        type: "rectangle",
        x: (idx % 80) * 110,
        y: 8_200 + Math.floor(idx / 80) * 80,
        width: 75,
        height: 48,
        angle: (idx % 12 === 0 ? 0.25 : 0) as Radians,
        groupIds: gIds,
        seed: 980_000 + idx,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      r.id = `s24-rect-${idx}`;
      if (idx < 40) {
        groupRects32.push(r);
      } else {
        plainRects32.push(r);
      }
      rawEls32.push(r);
    }

    const scene32 = new Scene(syncInvalidIndices(rawEls32), {
      skipValidation: true,
    });
    const allEls32 = scene32.getElementsIncludingDeleted();
    const nonDel32 = scene32.getNonDeletedElements();
    expect(allEls32).toHaveLength(10_000);

    // -------------------------------------------------------------------------
    // 32a. duplicateElements in-place (10x on 10k: plain + labeled) +
    //      AppDuplicate.duplicateDraggedSelection (4x on 10k)
    // -------------------------------------------------------------------------
    let dup10kHash32a = 0;
    const bench32a = measureBenchmark(
      "32a. duplicateElements in-place (10x on 10k) + AppDuplicate.duplicateDraggedSelection (4x)",
      1,
      5,
      () => {
        let h = 2166136261;
        for (let i = 0; i < 10; i++) {
          const idsMap = new Map<string, ExcalidrawElement>();
          if (i % 2 === 0) {
            const p1 = plainRects32[100 + i * 5];
            const p2 = plainRects32[2_000 + i * 5];
            idsMap.set(p1.id, p1);
            idsMap.set(p2.id, p2);
          } else {
            const lr = labeledRects32[50 + i * 7];
            idsMap.set(lr.id, lr);
          }
          const res = duplicateElements({
            type: "in-place",
            elements: allEls32,
            appState: {
              editingGroupId: null,
              selectedGroupIds: {},
            },
            idsOfElementsToDuplicate: idsMap,
            randomizeSeed: false,
          });
          h = hashNum32(h, res.duplicatedElements.length);
          h = hashNum32(h, res.elementsWithDuplicates.length);
          h = hashNum32(h, res.origIdToDuplicateId.size);
          for (let j = 0; j < res.elementsWithDuplicates.length; j++) {
            const el = res.elementsWithDuplicates[j];
            if (res.duplicateElementsMap.has(el.id)) {
              const origId = res.duplicateIdToOrigId.get(el.id) ?? "";
              h = hashNum32(h, j);
              h = hashStr32(h, origId);
              h = hashNum32(h, el.x);
              h = hashNum32(h, el.y);
            }
          }
        }

        const dragTarget = plainRects32[500];
        for (let i = 0; i < 4; i++) {
          const dupScene = new Scene(allEls32, { skipValidation: true });
          let dupAppState: AppState = {
            ...baseState32,
            selectedElementIds: { [dragTarget.id]: true },
          };
          const dupApp = {
            scene: dupScene,
            props: {},
            renderEnvironment: undefined,
            get state() {
              return dupAppState;
            },
            setState: (
              updater:
                | Partial<AppState>
                | ((prev: AppState) => Partial<AppState> | null),
            ) => {
              const patch =
                typeof updater === "function" ? updater(dupAppState) : updater;
              if (patch) {
                dupAppState = { ...dupAppState, ...patch };
              }
            },
            maybeCacheSnapData: () => {},
          } as unknown as App;
          const ctrl = new AppDuplicate(dupApp, { getPointerCount: () => 1 });
          const pds = {
            originalElements: new Map<string, NonDeletedExcalidrawElement>([
              [dragTarget.id, { ...dragTarget, x: dragTarget.x - 12 }],
            ]),
            hit: {
              element: dragTarget,
              hasBeenDuplicated: false,
              wasAddedToSelection: false,
              editedTextId: null,
              allHitElements: [dragTarget],
              advancedListMarkers: [],
            },
            drag: { origin: { x: 0, y: 0 } },
          } as unknown as PointerDownState;
          ctrl.duplicateDraggedSelection(pds, {
            clientX: 120,
            clientY: 120,
          } as unknown as PointerEvent);
          h = hashNum32(h, dupScene.getElementsIncludingDeleted().length);
          h = hashNum32(h, Object.keys(dupAppState.selectedElementIds).length);
        }
        dup10kHash32a = h;
      },
    );

    // -------------------------------------------------------------------------
    // 32b. zindex.ts (10x moveOneRight + 10x moveOneLeft + 3x moveAllRight +
    //      3x moveAllLeft on 10k)
    // -------------------------------------------------------------------------
    const zTargetPlain = plainRects32[1_000];
    const zTargetNearLabeled = labeledRects32[500];
    let zStepHash32b = 0;
    const bench32b = measureBenchmark(
      "32b. zindex.ts (20x moveOneLeft/Right + 6x moveAllLeft/Right on 10k)",
      1,
      5,
      () => {
        let h = 2166136261;
        let cur: readonly ExcalidrawElement[] = allEls32;
        const zStatePlain: AppState = {
          ...baseState32,
          selectedElementIds: { [zTargetPlain.id]: true },
        };
        for (let i = 0; i < 10; i++) {
          cur = moveOneRight(cur, zStatePlain, scene32);
          const idx = cur.findIndex((el) => el.id === zTargetPlain.id);
          h = hashNum32(h, idx);
        }
        for (let i = 0; i < 10; i++) {
          cur = moveOneLeft(cur, zStatePlain, scene32);
          const idx = cur.findIndex((el) => el.id === zTargetPlain.id);
          h = hashNum32(h, idx);
        }
        const zStateLabeled: AppState = {
          ...baseState32,
          selectedElementIds: { [zTargetNearLabeled.id]: true },
        };
        for (let i = 0; i < 3; i++) {
          cur = moveAllRight(cur, zStateLabeled);
          h = hashStr32(h, cur[cur.length - 1].id);
          cur = moveAllLeft(cur, zStateLabeled);
          h = hashStr32(h, cur[0].id);
        }
        zStepHash32b = h;
      },
    );

    // -------------------------------------------------------------------------
    // 32c. actionDeleteSelected.perform (10x ungrouped + 10x editingGroupId on 10k)
    //      + EraserTrail (30x 60Hz moves across 3,000 visible elements)
    // -------------------------------------------------------------------------
    const delApp32 = {
      scene: scene32,
      state: baseState32,
    } as unknown as AppClassProperties;
    const eraserVisible32 = nonDel32.slice(5_000, 8_000);
    const eraserApp32 = {
      scene: scene32,
      state: baseState32,
      visibleElements: eraserVisible32,
      canvas: document.createElement("canvas"),
      ownerWindow: window,
    } as unknown as App;

    let delEraseHash32c = 0;
    const bench32c = measureBenchmark(
      "32c. actionDeleteSelected (20x on 10k) + EraserTrail (30x moves over 3k visible)",
      1,
      5,
      () => {
        let h = 2166136261;
        for (let i = 0; i < 10; i++) {
          const target = plainRects32[200 + i];
          const res = actionDeleteSelected.perform(
            allEls32,
            {
              ...baseState32,
              selectedElementIds: { [target.id]: true },
            },
            null,
            delApp32,
          );
          if (res && "elements" in res && res.elements) {
            h = hashNum32(h, res.elements.length);
            const delEl = res.elements.find((e) => e.id === target.id);
            h = hashNum32(h, delEl?.isDeleted ? 1 : 0);
          }
        }
        for (let i = 0; i < 10; i++) {
          const target = groupRects32[i * 4];
          const res = actionDeleteSelected.perform(
            allEls32,
            {
              ...baseState32,
              editingGroupId: target.groupIds[0],
              selectedElementIds: { [target.id]: true },
            },
            null,
            delApp32,
          );
          if (res && "elements" in res && res.elements && res.appState) {
            h = hashStr32(h, res.appState.editingGroupId ?? "none");
            h = hashNum32(
              h,
              Object.keys(res.appState.selectedElementIds ?? {}).length,
            );
          }
        }

        const trail = new EraserTrail(eraserApp32);
        trail.startPath(50, 8_210);
        for (let m = 1; m <= 30; m++) {
          const erased = trail.addPointToPath(50 + m * 25, 8_210 + (m % 5) * 8);
          h = hashNum32(h, erased.length);
          if (erased.length > 0) {
            h = hashStr32(h, erased[erased.length - 1]);
          }
        }
        trail.endPath();
        delEraseHash32c = h;
      },
    );

    // -------------------------------------------------------------------------
    // 32d. actionProperties.changeProperty (40x on 10k: 1-sel, 3-sel, 0-sel,
    //      includeBoundText=false/true) + SearchMenu.executeSearch (20x on 10k)
    // -------------------------------------------------------------------------
    const allElsMap32 = scene32.getElementsMapIncludingDeleted();
    const propState1: AppState = {
      ...baseState32,
      selectedElementIds: { [labeledRects32[100].id]: true },
    };
    const propState3: AppState = {
      ...baseState32,
      selectedElementIds: {
        [plainRects32[10].id]: true,
        [plainRects32[500].id]: true,
        [plainRects32[900].id]: true,
      },
    };
    const propState0: AppState = {
      ...baseState32,
      selectedElementIds: {},
    };
    const searchApp32 = {
      scene: scene32,
      state: baseState32,
      visibleElements: nonDel32,
      renderEnvironment: undefined,
    } as unknown as AppClassProperties;

    let propSearchHash32d = 0;
    const bench32d = measureBenchmark(
      "32d. changeProperty (40x on 10k) + SearchMenu.executeSearch (20x on 10k w/ 3k texts)",
      1,
      5,
      () => {
        let h = 2166136261;
        for (let i = 0; i < 15; i++) {
          const next = changeProperty(
            allEls32,
            i % 2 === 0 ? propState1 : propState3,
            (el) => newElementWith(el, { strokeWidth: 2 }),
            false,
            allElsMap32,
          );
          h = hashNum32(h, next.length);
          h = hashNum32(h, next[200].strokeWidth);
        }
        for (let i = 0; i < 15; i++) {
          const next = changeProperty(
            allEls32,
            i % 2 === 0 ? propState1 : propState3,
            (el) => newElementWith(el, { opacity: 80 }),
            true,
            allElsMap32,
          );
          h = hashNum32(h, next.length);
          h = hashNum32(h, next[201].opacity);
        }
        for (let i = 0; i < 10; i++) {
          const next = changeProperty(
            allEls32,
            propState0,
            (el) => newElementWith(el, { opacity: 50 }),
            true,
            allElsMap32,
          );
          h = hashNum32(h, next.length);
        }
        const onHitSearch32 = (
          items: readonly { element: { id: string } }[],
          focusIdx: number | null,
        ) => {
          h = hashNum32(h, items.length);
          h = hashNum32(h, focusIdx ?? -1);
          if (items.length > 0) {
            h = hashStr32(h, items[0].element.id);
          }
        };
        const onMissSearch32 = (
          items: readonly { element: { id: string } }[],
          focusIdx: number | null,
        ) => {
          h = hashNum32(h, items.length);
          h = hashNum32(h, focusIdx ?? -1);
        };
        for (let i = 0; i < 10; i++) {
          executeSearch(
            "alphatarget" as SearchQuery,
            searchApp32,
            onHitSearch32,
          );
          executeSearch(
            "zzzz_nomatch_token" as SearchQuery,
            searchApp32,
            onMissSearch32,
          );
        }
        propSearchHash32d = h;
      },
    );

    expect(bench32a.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench32b.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench32c.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench32d.medianMs).toBeGreaterThanOrEqual(0);
    expect(dup10kHash32a).not.toBe(0);
    expect(zStepHash32b).not.toBe(0);
    expect(delEraseHash32c).not.toBe(0);
    expect(propSearchHash32d).not.toBe(0);

    console.info(
      `[BENCH-DETAIL] Perf Shot #24 Baseline: 32a(dup10kHash=${dup10kHash32a}), 32b(zStepHash=${zStepHash32b}), 32c(delEraseHash=${delEraseHash32c}), 32d(propSearchHash=${propSearchHash32d})`,
    );
  }, 60_000);

  it("33. Phase-3 Shot #25 Baseline (actionGroup/Ungroup + actionDuplicateSelection/moveAll + actionAlign/Distribute + actionFrame/actionBoundText on 10k)", () => {
    const hashNum33 = (h: number, v: number) =>
      Math.imul(h ^ (Math.round(v * 100) | 0), 16777619) >>> 0;
    const hashStr33 = (h: number, s: string) => {
      let acc = h >>> 0;
      for (let i = 0; i < s.length; i++) {
        acc = Math.imul(acc ^ s.charCodeAt(i), 16777619) >>> 0;
      }
      return acc;
    };

    const baseState33: AppState = {
      ...getDefaultAppState(),
      width: 1400,
      height: 900,
      offsetTop: 0,
      offsetLeft: 0,
      scrollX: 0,
      scrollY: 0,
      zoom: { value: 1 as NormalizedZoomValue },
    };

    // Build shared 10k scene:
    // - 20 frames (5 children each = 120)
    // - 100 unframed groups of 3 elements (300)
    // - 200 standalone texts (200)
    // - 9,380 plain shapes (first 500 with bound text pairs = 1,000, rest 8,380 plain rects)
    const rawEls33: Mutable<NonDeletedExcalidrawElement>[] = [];
    const frames33: NonDeleted<ExcalidrawFrameElement>[] = [];
    for (let f = 0; f < 20; f++) {
      const fId = `s25-frame-${f}` as ExcalidrawFrameLikeElement["id"];
      const fx = f * 350;
      const fy = 0;
      for (let c = 0; c < 5; c++) {
        const child = newElement({
          type: "rectangle",
          x: fx + 15 + c * 50,
          y: fy + 25,
          width: 40,
          height: 35,
          frameId: fId,
          seed: 985_000 + f * 10 + c,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        child.id = `s25-f${f}-c${c}`;
        rawEls33.push(child);
      }
      const frame = newFrameElement({
        x: fx,
        y: fy,
        width: 300,
        height: 140,
        name: `F25-${f}`,
        seed: 985_500 + f,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      frame.id = fId;
      frames33.push(frame);
      rawEls33.push(frame);
    }

    const groupedSets33: NonDeleted<ExcalidrawRectangleElement>[][] = [];
    for (let g = 0; g < 100; g++) {
      const gid = `s25-grp-${g}` as GroupId;
      const members: NonDeleted<ExcalidrawRectangleElement>[] = [];
      for (let m = 0; m < 3; m++) {
        const r = newElement({
          type: "rectangle",
          x: (g % 25) * 180 + m * 45,
          y: 300 + Math.floor(g / 25) * 90,
          width: 36,
          height: 30,
          groupIds: [gid],
          seed: 986_000 + g * 3 + m,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        r.id = `s25-g${g}-m${m}`;
        members.push(r);
        rawEls33.push(r);
      }
      groupedSets33.push(members);
    }

    const standaloneTexts33: NonDeleted<ExcalidrawTextElement>[] = [];
    for (let i = 0; i < 200; i++) {
      const txt = newTextElement({
        x: (i % 25) * 160,
        y: 900 + Math.floor(i / 25) * 70,
        text: `WrapText ${i}`,
        originalText: `WrapText ${i}`,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 16,
        seed: 987_000 + i,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      txt.id = `s25-stxt-${i}`;
      txt.width = 90;
      txt.height = 22;
      standaloneTexts33.push(txt);
      rawEls33.push(txt);
    }

    const labeledPairs33: Array<{
      rect: NonDeleted<ExcalidrawRectangleElement>;
      text: NonDeleted<ExcalidrawTextElementWithContainer>;
    }> = [];
    for (let i = 0; i < 500; i++) {
      const rx = (i % 50) * 130;
      const ry = 1_800 + Math.floor(i / 50) * 90;
      const rId = `s25-lrect-${i}`;
      const tId = `s25-ltxt-${i}`;
      const rect = newElement({
        type: "rectangle",
        x: rx,
        y: ry,
        width: 90,
        height: 50,
        boundElements: [{ id: tId, type: "text" }],
        seed: 988_000 + i * 2,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rect.id = rId;
      const txt = newTextElement({
        x: rx + 10,
        y: ry + 15,
        text: `Lbl ${i}`,
        originalText: `Lbl ${i}`,
        containerId: rId,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 16,
        seed: 988_001 + i * 2,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      txt.id = tId;
      txt.width = 60;
      txt.height = 20;
      labeledPairs33.push({ rect, text: txt });
      rawEls33.push(rect, txt);
    }

    const plainRects33: NonDeleted<ExcalidrawRectangleElement>[] = [];
    for (let i = rawEls33.length; i < 10_000; i++) {
      const idx = i - 1_620;
      const r = newElement({
        type: "rectangle",
        x: (idx % 100) * 110,
        y: 3_000 + Math.floor(idx / 100) * 80,
        width: 70,
        height: 44,
        seed: 990_000 + idx,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      r.id = `s25-rect-${idx}`;
      plainRects33.push(r);
      rawEls33.push(r);
    }

    const scene33 = new Scene(syncInvalidIndices(rawEls33), {
      skipValidation: true,
    });
    const allEls33 = scene33.getElementsIncludingDeleted();
    expect(allEls33).toHaveLength(10_000);

    const app33 = {
      scene: scene33,
      state: baseState33,
      props: {},
      renderEnvironment: undefined,
      duplicate: {
        advanceListMarkers: () => {},
      },
    } as unknown as AppClassProperties;

    // -------------------------------------------------------------------------
    // 33a. actionGroup (10x on 10k) + actionUngroup (10x unframed on 10k)
    // -------------------------------------------------------------------------
    let groupUngroupHash33a = 0;
    let last33aGroupMs = 0;
    let last33aUngroupMs = 0;
    const bench33a = measureBenchmark(
      "33a. actionGroup (10x on 10k) + actionUngroup (10x unframed on 10k)",
      1,
      5,
      () => {
        let h = 2166136261;
        const t0 = performance.now();
        for (let i = 0; i < 10; i++) {
          const a = plainRects33[100 + i * 20];
          const b = plainRects33[2_500 + i * 20];
          const c = plainRects33[6_000 + i * 20];
          const gState: AppState = {
            ...baseState33,
            selectedElementIds: { [a.id]: true, [b.id]: true, [c.id]: true },
          };
          const res = actionGroup.perform(allEls33, gState, null, app33);
          if (res && "elements" in res && res.elements && res.appState) {
            h = hashNum33(h, res.elements.length);
            const idxA = res.elements.findIndex((el) => el.id === a.id);
            const idxB = res.elements.findIndex((el) => el.id === b.id);
            const idxC = res.elements.findIndex((el) => el.id === c.id);
            h = hashNum33(h, idxA);
            h = hashNum33(h, idxB);
            h = hashNum33(h, idxC);
            h = hashNum33(h, res.elements[idxC].groupIds.length);
            h = hashNum33(
              h,
              Object.keys(res.appState.selectedGroupIds ?? {}).length,
            );
            h = hashNum33(
              h,
              Object.keys(res.appState.selectedElementIds ?? {}).length,
            );
          }
        }
        const t1 = performance.now();
        for (let i = 0; i < 10; i++) {
          const members = groupedSets33[i];
          const gid = members[0].groupIds[0];
          const ugState: AppState = {
            ...baseState33,
            selectedGroupIds: { [gid]: true },
            selectedElementIds: {
              [members[0].id]: true,
              [members[1].id]: true,
              [members[2].id]: true,
            },
          };
          const res = actionUngroup.perform(allEls33, ugState, null, app33);
          if (res && "elements" in res && res.elements && res.appState) {
            h = hashNum33(h, res.elements.length);
            const m0 = res.elements.find((el) => el.id === members[0].id)!;
            h = hashNum33(h, m0.groupIds.length);
            h = hashNum33(
              h,
              Object.keys(res.appState.selectedGroupIds ?? {}).length,
            );
            h = hashNum33(
              h,
              Object.keys(res.appState.selectedElementIds ?? {}).length,
            );
          }
        }
        last33aGroupMs = t1 - t0;
        last33aUngroupMs = performance.now() - t1;
        groupUngroupHash33a = h;
      },
    );

    // -------------------------------------------------------------------------
    // 33b. actionDuplicateSelection (10x Ctrl+D on 10k) +
    //      actionSendToBack / actionBringToFront (16x on 10k)
    // -------------------------------------------------------------------------
    let dupZEndHash33b = 0;
    let last33bDupMs = 0;
    let last33bZEndMs = 0;
    const bench33b = measureBenchmark(
      "33b. actionDuplicateSelection (10x on 10k) + actionSendToBack/BringToFront (16x on 10k)",
      1,
      5,
      () => {
        let h = 2166136261;
        const t0 = performance.now();
        for (let i = 0; i < 10; i++) {
          const p1 = plainRects33[400 + i * 11];
          const p2 = plainRects33[4_000 + i * 11];
          const dState: AppState = {
            ...baseState33,
            selectedElementIds: { [p1.id]: true, [p2.id]: true },
          };
          const res = actionDuplicateSelection.perform(
            allEls33,
            dState,
            null,
            app33,
          );
          if (res && "elements" in res && res.elements && res.appState) {
            h = hashNum33(h, res.elements.length);
            h = hashNum33(
              h,
              Object.keys(res.appState.selectedElementIds ?? {}).length,
            );
          }
        }
        const t1 = performance.now();
        for (let i = 0; i < 8; i++) {
          const pair = i % 2 === 0 ? null : labeledPairs33[100 + i];
          const target = pair ? pair.rect : plainRects33[3_000 + i];
          const origTargetIdx = target.index;
          const origTextIdx = pair ? pair.text.index : null;
          const zState: AppState = {
            ...baseState33,
            selectedElementIds: { [target.id]: true },
          };
          const back = actionSendToBack.perform(allEls33, zState, null, app33);
          if (back && "elements" in back && back.elements) {
            h = hashStr33(h, back.elements[0].id);
          }
          // Restore mutated fractional indices so `allEls33` stays valid across iterations
          (target as Mutable<ExcalidrawElement>).index = origTargetIdx;
          if (pair) {
            (pair.text as Mutable<ExcalidrawElement>).index = origTextIdx;
          }
          const front = actionBringToFront.perform(
            allEls33,
            zState,
            null,
            app33,
          );
          if (front && "elements" in front && front.elements) {
            h = hashStr33(h, front.elements[front.elements.length - 1].id);
          }
          (target as Mutable<ExcalidrawElement>).index = origTargetIdx;
          if (pair) {
            (pair.text as Mutable<ExcalidrawElement>).index = origTextIdx;
          }
        }
        last33bDupMs = t1 - t0;
        last33bZEndMs = performance.now() - t1;
        dupZEndHash33b = h;
      },
    );

    // -------------------------------------------------------------------------
    // 33c. actionAlignTop (10x on 10k) + distributeHorizontally (10x on 10k)
    // -------------------------------------------------------------------------
    const adTargets = [
      plainRects33[10],
      plainRects33[11],
      plainRects33[12],
      plainRects33[13],
    ];
    const adOrigCoords = adTargets.map((el) => ({ x: el.x, y: el.y }));
    const adState: AppState = {
      ...baseState33,
      selectedElementIds: {
        [adTargets[0].id]: true,
        [adTargets[1].id]: true,
        [adTargets[2].id]: true,
        [adTargets[3].id]: true,
      },
    };

    let alignDistHash33c = 0;
    const bench33c = measureBenchmark(
      "33c. actionAlignTop (10x on 10k) + distributeHorizontally (10x on 10k)",
      1,
      5,
      () => {
        let h = 2166136261;
        for (let i = 0; i < 10; i++) {
          // Reset x/y with small spread so align & distribute perform real work
          for (let k = 0; k < adTargets.length; k++) {
            const m = adTargets[k] as Mutable<
              NonDeleted<ExcalidrawRectangleElement>
            >;
            m.x = adOrigCoords[k].x + k * 37;
            m.y = adOrigCoords[k].y + k * 23;
          }
          const aRes = actionAlignTop.perform(allEls33, adState, null, app33);
          if (aRes && "elements" in aRes && aRes.elements) {
            h = hashNum33(h, aRes.elements.length);
            h = hashNum33(h, adTargets[3].y);
          }
          const dRes = distributeHorizontally.perform(
            allEls33,
            adState,
            null,
            app33,
          );
          if (dRes && "elements" in dRes && dRes.elements) {
            h = hashNum33(h, dRes.elements.length);
            h = hashNum33(h, adTargets[1].x);
            h = hashNum33(h, adTargets[2].x);
          }
        }
        // Restore original coordinates cleanly
        for (let k = 0; k < adTargets.length; k++) {
          const m = adTargets[k] as Mutable<
            NonDeleted<ExcalidrawRectangleElement>
          >;
          m.x = adOrigCoords[k].x;
          m.y = adOrigCoords[k].y;
        }
        alignDistHash33c = h;
      },
    );

    // -------------------------------------------------------------------------
    // 33d. actionFrame (10x selectAllInFrame + 6x removeAllFromFrame +
    //      6x wrapInFrame on 10k) + actionBoundText (10x pushTextAbove +
    //      10x pushContainerBelow + 8x wrapTextsInContainers on 10k)
    // -------------------------------------------------------------------------
    let frameBoundHash33d = 0;
    const bench33d = measureBenchmark(
      "33d. actionFrame (selectAll/removeAll/wrapInFrame) + actionBoundText (push/wrapTexts) on 10k",
      1,
      5,
      () => {
        let h = 2166136261;
        for (let i = 0; i < 10; i++) {
          const fr = frames33[i % frames33.length];
          const fRes = actionSelectAllElementsInFrame.perform(
            allEls33,
            { ...baseState33, selectedElementIds: { [fr.id]: true } },
            null,
            app33,
          );
          if (fRes && "appState" in fRes && fRes.appState) {
            h = hashNum33(
              h,
              Object.keys(fRes.appState.selectedElementIds ?? {}).length,
            );
          }
        }
        for (let i = 0; i < 6; i++) {
          const fr = frames33[i];
          const children = allEls33.filter((el) => el.frameId === fr.id);
          const rmRes = actionRemoveAllElementsFromFrame.perform(
            allEls33,
            { ...baseState33, selectedElementIds: { [fr.id]: true } },
            null,
            app33,
          );
          if (rmRes && "elements" in rmRes && rmRes.elements) {
            h = hashNum33(h, rmRes.elements.length);
            h = hashNum33(h, children.filter((c) => c.frameId === null).length);
          }
          // Restore frameId in place for next iteration
          for (let c = 0; c < children.length; c++) {
            (children[c] as Mutable<ExcalidrawElement>).frameId = fr.id;
          }
        }
        for (let i = 0; i < 6; i++) {
          const wTargets = [
            plainRects33[2_000 + i * 5],
            plainRects33[2_001 + i * 5],
          ];
          const origIdxs = wTargets.map((el) => el.index);
          const wRes = wrapInFrame(allEls33, baseState33, wTargets, app33);
          if (wRes && "elements" in wRes && wRes.elements) {
            h = hashNum33(h, wRes.elements.length);
          }
          for (let k = 0; k < wTargets.length; k++) {
            const m = wTargets[k] as Mutable<ExcalidrawElement>;
            m.frameId = null;
            m.index = origIdxs[k];
          }
        }
        for (let i = 0; i < 10; i++) {
          const pair = labeledPairs33[50 + i];
          const origRectIdx = pair.rect.index;
          const origTextIdx = pair.text.index;
          const pAbove = pushTextAboveContainer(allEls33, pair.rect, pair.text);
          (pair.rect as Mutable<ExcalidrawElement>).index = origRectIdx;
          (pair.text as Mutable<ExcalidrawElement>).index = origTextIdx;
          const pBelow = pushContainerBelowText(allEls33, pair.rect, pair.text);
          (pair.rect as Mutable<ExcalidrawElement>).index = origRectIdx;
          (pair.text as Mutable<ExcalidrawElement>).index = origTextIdx;
          h = hashNum33(h, pAbove.length);
          h = hashNum33(h, pBelow.length);
        }
        for (let i = 0; i < 8; i++) {
          const tBatch = [
            standaloneTexts33[i * 3],
            standaloneTexts33[i * 3 + 1],
            standaloneTexts33[i * 3 + 2],
          ];
          const snap = tBatch.map((t) => ({
            x: t.x,
            y: t.y,
            width: t.width,
            height: t.height,
            text: t.text,
            originalText: t.originalText,
            index: t.index,
          }));
          const wRes = wrapTextsInContainers(
            allEls33,
            baseState33,
            tBatch,
            app33,
          );
          if (wRes && "elements" in wRes && wRes.elements && wRes.appState) {
            h = hashNum33(h, wRes.elements.length);
            h = hashNum33(
              h,
              Object.keys(wRes.appState.selectedElementIds ?? {}).length,
            );
          }
          // Restore standalone texts cleanly for repeatability
          for (let k = 0; k < tBatch.length; k++) {
            const m = tBatch[k] as Mutable<NonDeleted<ExcalidrawTextElement>>;
            m.containerId = null;
            m.x = snap[k].x;
            m.y = snap[k].y;
            m.width = snap[k].width;
            m.height = snap[k].height;
            m.text = snap[k].text;
            m.originalText = snap[k].originalText;
            m.index = snap[k].index;
          }
        }
        frameBoundHash33d = h;
      },
    );

    expect(bench33a.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench33b.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench33c.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench33d.medianMs).toBeGreaterThanOrEqual(0);
    expect(groupUngroupHash33a).not.toBe(0);
    expect(dupZEndHash33b).not.toBe(0);
    expect(alignDistHash33c).not.toBe(0);
    expect(frameBoundHash33d).not.toBe(0);

    console.info(
      `[BENCH-DETAIL] Perf Shot #25 Baseline: 33a(group=${last33aGroupMs.toFixed(
        2,
      )}ms, ungroup=${last33aUngroupMs.toFixed(
        2,
      )}ms, groupUngroupHash=${groupUngroupHash33a}), 33b(dup=${last33bDupMs.toFixed(
        2,
      )}ms, zEnd=${last33bZEndMs.toFixed(
        2,
      )}ms, dupZEndHash=${dupZEndHash33b}), 33c(alignDistHash=${alignDistHash33c}), 33d(frameBoundHash=${frameBoundHash33d})`,
    );
  }, 60_000);

  it("34. Phase-3 Shot #26 Baseline (Scene cacheIdx 1/3 + getCommonBounds + actionProperties/stickyNote + actionStyles/ElementLock + App.selection on 10k)", () => {
    const hashNum34 = (h: number, n: number) =>
      Math.imul(h ^ (Math.round(n * 100) | 0), 16777619) >>> 0;
    const hashStr34 = (h: number, s: string) => {
      let out = h >>> 0;
      for (let i = 0; i < s.length; i++) {
        out = Math.imul(out ^ s.charCodeAt(i), 16777619) >>> 0;
      }
      return out;
    };

    const baseState34: AppState = {
      ...getDefaultAppState(),
      width: 1400,
      height: 900,
      offsetTop: 0,
      offsetLeft: 0,
      scrollX: 0,
      scrollY: 0,
      zoom: { value: 1 as NormalizedZoomValue },
    };

    // Build shared 10k scene:
    // - 10 unlocked sticky notes with bound text labels (20)
    // - 20 frames with 5 children each (120)
    // - 100 unframed groups of 3 elements (300)
    // - 500 labeled rectangles (1,000)
    // - 100 locked plain rectangles (100)
    // - 8,460 unlocked plain rectangles
    const rawEls34: Mutable<NonDeletedExcalidrawElement>[] = [];
    for (let s = 0; s < 10; s++) {
      const note = newStickyNoteElement({
        type: "stickynote",
        x: s * 160,
        y: -300,
        width: 120,
        height: 120,
        strokeColor: "#1e1e1e",
        seed: 995_000 + s * 2,
      }) as Mutable<NonDeleted<ExcalidrawStickyNoteElement>>;
      note.id = `s26-note-${s}`;
      const lbl = newTextElement({
        x: s * 160 + 12,
        y: -288,
        text: `Note ${s}`,
        originalText: `Note ${s}`,
        containerId: note.id,
        strokeColor: "#1e1e1e",
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 16,
        seed: 995_001 + s * 2,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      lbl.id = `s26-nlbl-${s}`;
      note.boundElements = [{ id: lbl.id, type: "text" }];
      rawEls34.push(note, lbl);
    }

    const frames34: NonDeleted<ExcalidrawFrameElement>[] = [];
    const frameChildren34: NonDeleted<ExcalidrawRectangleElement>[][] = [];
    for (let f = 0; f < 20; f++) {
      const fId = `s26-frame-${f}` as ExcalidrawFrameLikeElement["id"];
      const children: NonDeleted<ExcalidrawRectangleElement>[] = [];
      for (let c = 0; c < 5; c++) {
        const ch = newElement({
          type: "rectangle",
          x: f * 340 + 15 + c * 48,
          y: 20,
          width: 38,
          height: 34,
          frameId: fId,
          seed: 995_100 + f * 10 + c,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        ch.id = `s26-f${f}-c${c}`;
        children.push(ch);
        rawEls34.push(ch);
      }
      const frame = newFrameElement({
        x: f * 340,
        y: 0,
        width: 280,
        height: 120,
        name: `F26-${f}`,
        seed: 995_500 + f,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      frame.id = fId;
      frames34.push(frame);
      frameChildren34.push(children);
      rawEls34.push(frame);
    }

    const groupedSets34: NonDeleted<ExcalidrawRectangleElement>[][] = [];
    for (let g = 0; g < 100; g++) {
      const gid = `s26-grp-${g}` as GroupId;
      const members: NonDeleted<ExcalidrawRectangleElement>[] = [];
      for (let m = 0; m < 3; m++) {
        const r = newElement({
          type: "rectangle",
          x: (g % 25) * 180 + m * 44,
          y: 260 + Math.floor(g / 25) * 85,
          width: 34,
          height: 28,
          groupIds: [gid],
          seed: 996_000 + g * 3 + m,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        r.id = `s26-g${g}-m${m}`;
        members.push(r);
        rawEls34.push(r);
      }
      groupedSets34.push(members);
    }

    const labeledPairs34: Array<{
      rect: NonDeleted<ExcalidrawRectangleElement>;
      text: NonDeleted<ExcalidrawTextElementWithContainer>;
    }> = [];
    for (let i = 0; i < 500; i++) {
      const rx = (i % 50) * 130;
      const ry = 800 + Math.floor(i / 50) * 90;
      const rId = `s26-lrect-${i}`;
      const tId = `s26-ltxt-${i}`;
      const rect = newElement({
        type: "rectangle",
        x: rx,
        y: ry,
        width: 90,
        height: 50,
        boundElements: [{ id: tId, type: "text" }],
        seed: 997_000 + i * 2,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rect.id = rId;
      const txt = newTextElement({
        x: rx + 10,
        y: ry + 15,
        text: `Label ${i}`,
        originalText: `Label ${i}`,
        containerId: rId,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 16,
        seed: 997_001 + i * 2,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      txt.id = tId;
      txt.width = 60;
      txt.height = 20;
      labeledPairs34.push({ rect, text: txt });
      rawEls34.push(rect, txt);
    }

    const lockedRects34: NonDeleted<ExcalidrawRectangleElement>[] = [];
    for (let i = 0; i < 100; i++) {
      const r = newElement({
        type: "rectangle",
        x: (i % 25) * 90,
        y: 2_000 + Math.floor(i / 25) * 60,
        width: 60,
        height: 36,
        locked: true,
        seed: 998_500 + i,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      r.id = `s26-locked-${i}`;
      lockedRects34.push(r);
      rawEls34.push(r);
    }

    const plainRects34: NonDeleted<ExcalidrawRectangleElement>[] = [];
    for (let i = rawEls34.length; i < 10_000; i++) {
      const idx = i - 1_540;
      const r = newElement({
        type: "rectangle",
        x: (idx % 100) * 110,
        y: 2_600 + Math.floor(idx / 100) * 80,
        width: 70,
        height: 44,
        seed: 999_000 + idx,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      r.id = `s26-rect-${idx}`;
      plainRects34.push(r);
      rawEls34.push(r);
    }

    const scene34 = new Scene(syncInvalidIndices(rawEls34), {
      skipValidation: true,
    });
    const allEls34 = scene34.getElementsIncludingDeleted();
    const nonDelEls34 = scene34.getNonDeletedElements();
    const nonDelMap34 = scene34.getNonDeletedElementsMap();
    expect(allEls34).toHaveLength(10_000);

    const app34 = {
      scene: scene34,
      state: baseState34,
      props: {},
      renderEnvironment: undefined,
      ownerDocument: {
        fonts: {
          check: () => true,
        },
      },
      isNavigationEnabled: () => true,
      requestUnfollow: () => {},
      viewport: {
        getOffsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
      },
    } as unknown as AppClassProperties;

    // -------------------------------------------------------------------------
    // 34a. Scene.getSelectedElements (cacheIdx 1 & 3, 40x each on 10k) +
    //      getCommonBounds (20x unmapped + 20x mapped on 10k) +
    //      actionZoomToFitSelectionInViewport (20x subset on 10k)
    // -------------------------------------------------------------------------
    let selBoundsHash34a = 0;
    let last34aSelMs = 0;
    let last34aBoundsMs = 0;
    const bench34a = measureBenchmark(
      "34a. Scene.getSelectedElements (cacheIdx 1/3, 80x) + getCommonBounds (40x on 10k) + ZoomToFitSelection (20x)",
      1,
      5,
      () => {
        let h = 2166136261;
        const t0 = performance.now();
        for (let i = 0; i < 40; i++) {
          const pair = labeledPairs34[i * 5];
          const plain = plainRects34[100 + i * 50];
          const selIds = { [pair.rect.id]: true, [plain.id]: true } as const;
          const r1 = scene34.getSelectedElements({
            selectedElementIds: selIds,
            includeBoundTextElement: true,
          });
          const r3 = scene34.getSelectedElements({
            selectedElementIds: selIds,
            includeBoundTextElement: true,
            includeElementsInFrames: true,
          });
          h = hashNum34(h, r1.length);
          h = hashStr34(h, r1[1]?.id ?? "");
          h = hashNum34(h, r3.length);
          h = hashStr34(h, r3[2]?.id ?? "");
        }
        const t1 = performance.now();
        for (let i = 0; i < 20; i++) {
          const b1 = getCommonBounds(nonDelEls34);
          const b2 = getCommonBounds(nonDelEls34, nonDelMap34);
          h = hashNum34(h, b1[0] + b1[1] + b1[2] + b1[3]);
          h = hashNum34(h, b2[0] + b2[1] + b2[2] + b2[3]);
          const zState: AppState = {
            ...baseState34,
            selectedElementIds: {
              [plainRects34[i * 10].id]: true,
              [plainRects34[i * 10 + 1].id]: true,
              [labeledPairs34[i].rect.id]: true,
            },
          };
          const zRes = actionZoomToFitSelectionInViewport.perform(
            allEls34,
            zState,
            null,
            app34,
          );
          if (zRes && "appState" in zRes && zRes.appState) {
            h = hashNum34(h, zRes.appState.scrollX ?? 0);
            h = hashNum34(h, zRes.appState.scrollY ?? 0);
          }
        }
        last34aSelMs = t1 - t0;
        last34aBoundsMs = performance.now() - t1;
        selBoundsHash34a = h;
      },
    );

    // -------------------------------------------------------------------------
    // 34b. actionChangeFontSize (10x on labeled rects) +
    //      actionChangeFontFamily (10x on labeled rects) +
    //      actionChangeStrokeColor w/ 10 sticky notes (syncStickyNoteInk, 20x)
    // -------------------------------------------------------------------------
    let propsStickyHash34b = 0;
    let last34bFontMs = 0;
    let last34bStickyMs = 0;
    const bench34b = measureBenchmark(
      "34b. actionChangeFontSize (10x) + actionChangeFontFamily (10x) + actionChangeStrokeColor/syncStickyNoteInk (20x on 10k)",
      1,
      5,
      () => {
        let h = 2166136261;
        const t0 = performance.now();
        for (let i = 0; i < 10; i++) {
          const p1 = labeledPairs34[10 + i * 2];
          const p2 = labeledPairs34[200 + i * 2];
          const fState: AppState = {
            ...baseState34,
            selectedElementIds: { [p1.rect.id]: true, [p2.rect.id]: true },
          };
          const fsRes = actionChangeFontSize.perform(
            allEls34,
            fState,
            24,
            app34,
          );
          if (fsRes && "elements" in fsRes && fsRes.elements) {
            h = hashNum34(h, fsRes.elements.length);
            const t1El = fsRes.elements.find((e) => e.id === p1.text.id);
            h = hashNum34(h, t1El && isTextElement(t1El) ? t1El.fontSize : 0);
          }
          const ffRes = actionChangeFontFamily.perform(
            allEls34,
            fState,
            { currentItemFontFamily: 2 as FontFamilyValues },
            app34,
          );
          if (ffRes && "elements" in ffRes && ffRes.elements) {
            h = hashNum34(h, ffRes.elements.length);
            const t2El = ffRes.elements.find((e) => e.id === p2.text.id);
            h = hashNum34(h, t2El && isTextElement(t2El) ? t2El.fontFamily : 0);
          }
        }
        const t1 = performance.now();
        for (let i = 0; i < 20; i++) {
          const r1 = plainRects34[500 + i * 15];
          const r2 = plainRects34[3_500 + i * 15];
          const sState: AppState = {
            ...baseState34,
            selectedElementIds: { [r1.id]: true, [r2.id]: true },
          };
          const scRes = actionChangeStrokeColor.perform(
            allEls34,
            sState,
            { color: "#e03131" },
            app34,
          );
          if (scRes && "elements" in scRes && scRes.elements) {
            h = hashNum34(h, scRes.elements.length);
            const idx1 = scene34.getElementIndex(r1.id);
            h = hashStr34(h, scRes.elements[idx1].strokeColor);
          }
        }
        last34bFontMs = t1 - t0;
        last34bStickyMs = performance.now() - t1;
        propsStickyHash34b = h;
      },
    );

    // -------------------------------------------------------------------------
    // 34c. actionCopyStyles (20x) + actionPasteStyles on labeled rects (10x) +
    //      actionToggleElementLock (15x lock + 15x unlock) +
    //      actionUnlockAllElements (6x) on 10k
    // -------------------------------------------------------------------------
    // Prime copiedStyles once from a styled labeled rect
    const styleSourcePair = labeledPairs34[0];
    actionCopyStyles.perform(
      allEls34,
      {
        ...baseState34,
        selectedElementIds: { [styleSourcePair.rect.id]: true },
      },
      null,
      app34,
    );

    let stylesLockHash34c = 0;
    let last34cStylesMs = 0;
    let last34cLockMs = 0;
    const bench34c = measureBenchmark(
      "34c. actionCopyStyles (20x) + actionPasteStyles (10x labeled) + actionToggleElementLock (30x) + unlockAll (6x) on 10k",
      1,
      5,
      () => {
        let h = 2166136261;
        const t0 = performance.now();
        for (let i = 0; i < 20; i++) {
          const src = labeledPairs34[5 + i];
          const cRes = actionCopyStyles.perform(
            allEls34,
            { ...baseState34, selectedElementIds: { [src.rect.id]: true } },
            null,
            app34,
          );
          if (cRes && "appState" in cRes && cRes.appState) {
            h = hashNum34(h, cRes.appState.toast ? 1 : 0);
          }
        }
        for (let i = 0; i < 10; i++) {
          const p1 = labeledPairs34[60 + i * 2];
          const p2 = labeledPairs34[260 + i * 2];
          const pRes = actionPasteStyles.perform(
            allEls34,
            {
              ...baseState34,
              selectedElementIds: { [p1.rect.id]: true, [p2.rect.id]: true },
            },
            null,
            app34,
          );
          if (pRes && "elements" in pRes && pRes.elements) {
            h = hashNum34(h, pRes.elements.length);
            const idx1 = scene34.getElementIndex(p1.rect.id);
            h = hashStr34(h, pRes.elements[idx1].strokeColor);
          }
        }
        const t1 = performance.now();
        for (let i = 0; i < 15; i++) {
          const u1 = plainRects34[1_000 + i * 7];
          const u2 = plainRects34[4_000 + i * 7];
          const lRes = actionToggleElementLock.perform(
            allEls34,
            {
              ...baseState34,
              selectedElementIds: { [u1.id]: true, [u2.id]: true },
            },
            null,
            app34,
          );
          if (lRes && "elements" in lRes && lRes.elements) {
            const idx1 = scene34.getElementIndex(u1.id);
            h = hashNum34(h, lRes.elements[idx1].locked ? 1 : 0);
          }
          const lk1 = lockedRects34[i * 2];
          const lk2 = lockedRects34[i * 2 + 1];
          const ulRes = actionToggleElementLock.perform(
            allEls34,
            {
              ...baseState34,
              selectedElementIds: { [lk1.id]: true, [lk2.id]: true },
            },
            null,
            app34,
          );
          if (
            ulRes &&
            "elements" in ulRes &&
            ulRes.elements &&
            ulRes.appState
          ) {
            const idx1 = scene34.getElementIndex(lk1.id);
            h = hashNum34(h, ulRes.elements[idx1].locked ? 1 : 0);
            h = hashNum34(
              h,
              Object.keys(ulRes.appState.selectedElementIds ?? {}).length,
            );
          }
        }
        for (let i = 0; i < 6; i++) {
          const allRes = actionUnlockAllElements.perform(
            allEls34,
            baseState34,
            null,
            app34,
          );
          if (allRes && "appState" in allRes && allRes.appState) {
            h = hashNum34(
              h,
              Object.keys(allRes.appState.selectedElementIds ?? {}).length,
            );
          }
        }
        last34cStylesMs = t1 - t0;
        last34cLockMs = performance.now() - t1;
        stylesLockHash34c = h;
      },
    );

    // -------------------------------------------------------------------------
    // 34d. App.selection.ts: getSelectionStateAddingElements (40x adding frame
    //      over selected children) + getSelectionStateRemovingElements (40x
    //      Shift-deselecting grouped elements) on 10k
    // -------------------------------------------------------------------------
    let appSelHash34d = 0;
    const bench34d = measureBenchmark(
      "34d. App.selection (40x addFrame over selected children + 40x Shift-remove grouped elements on 10k)",
      1,
      5,
      () => {
        let h = 2166136261;
        for (let i = 0; i < 40; i++) {
          const fIdx = i % frames34.length;
          const fr = frames34[fIdx];
          const ch0 = frameChildren34[fIdx][0];
          const ch1 = frameChildren34[fIdx][1];
          const outside = plainRects34[200 + i];
          const addRes = getSelectionStateAddingElements(
            [fr],
            nonDelEls34,
            {
              ...baseState34,
              selectedElementIds: {
                [ch0.id]: true,
                [ch1.id]: true,
                [outside.id]: true,
              },
            },
            nonDelMap34,
          );
          h = hashNum34(h, Object.keys(addRes.selectedElementIds ?? {}).length);
          h = hashNum34(h, addRes.selectedElementIds[fr.id] ? 1 : 0);
          h = hashNum34(h, addRes.selectedElementIds[ch0.id] ? 1 : 0);

          const grp = groupedSets34[i];
          const gid = grp[0].groupIds[0];
          const remRes = getSelectionStateRemovingElements(
            [grp[0]],
            nonDelEls34,
            {
              ...baseState34,
              selectedGroupIds: { [gid]: true },
              selectedElementIds: {
                [grp[0].id]: true,
                [grp[1].id]: true,
                [grp[2].id]: true,
                [outside.id]: true,
              },
            },
            nonDelMap34,
          );
          h = hashNum34(h, Object.keys(remRes.selectedElementIds ?? {}).length);
          h = hashNum34(h, remRes.selectedElementIds[outside.id] ? 1 : 0);
          h = hashNum34(h, remRes.selectedElementIds[grp[1].id] ? 1 : 0);
        }
        appSelHash34d = h;
      },
    );

    expect(bench34a.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench34b.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench34c.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench34d.medianMs).toBeGreaterThanOrEqual(0);
    expect(selBoundsHash34a).not.toBe(0);
    expect(propsStickyHash34b).not.toBe(0);
    expect(stylesLockHash34c).not.toBe(0);
    expect(appSelHash34d).not.toBe(0);

    console.info(
      `[BENCH-DETAIL] Perf Shot #26 Baseline: 34a(sel=${last34aSelMs.toFixed(
        2,
      )}ms, bounds=${last34aBoundsMs.toFixed(
        2,
      )}ms, selBoundsHash=${selBoundsHash34a}), 34b(font=${last34bFontMs.toFixed(
        2,
      )}ms, sticky=${last34bStickyMs.toFixed(
        2,
      )}ms, propsStickyHash=${propsStickyHash34b}), 34c(styles=${last34cStylesMs.toFixed(
        2,
      )}ms, lock=${last34cLockMs.toFixed(
        2,
      )}ms, stylesLockHash=${stylesLockHash34c}), 34d(appSelHash=${appSelHash34d})`,
    );
  }, 60_000);

  it("35. Phase-3 Shot #27 Baseline (Scene group/frame indexes + App.selection + sparse Delete + frame resize/unwrap + autoResize/flip + AppStateDelta on 10k)", () => {
    const hashNum35 = (h: number, n: number) =>
      Math.imul(h ^ (Math.round(n * 100) | 0), 16777619) >>> 0;
    const hashStr35 = (h: number, s: string) => {
      let out = h >>> 0;
      for (let i = 0; i < s.length; i++) {
        out = Math.imul(out ^ s.charCodeAt(i), 16777619) >>> 0;
      }
      return out;
    };

    const baseState35: AppState = {
      ...getDefaultAppState(),
      width: 1400,
      height: 900,
      offsetTop: 0,
      offsetLeft: 0,
      scrollX: 0,
      scrollY: 0,
      zoom: { value: 1 as NormalizedZoomValue },
    };

    // Pre-build shared 10k scene OUTSIDE all timed loops:
    // - 20 frames with 5 children each (120)
    // - 100 unframed groups of 3 rectangles (300)
    // - 200 labeled rectangles (400)
    // - 40 free auto-resizable text elements (40)
    // - 20 bound labeled elbow arrows (40) + 40 anchor rects (40)
    // - 9,060 plain rectangles
    const rawEls35: Mutable<NonDeletedExcalidrawElement>[] = [];
    const frames35: Mutable<NonDeleted<ExcalidrawFrameElement>>[] = [];
    const frameChildren35: Mutable<NonDeletedExcalidrawElement>[][] = [];
    const groupedSets35: Mutable<NonDeletedExcalidrawElement>[][] = [];
    const labeledRects35: Mutable<NonDeleted<ExcalidrawRectangleElement>>[] =
      [];
    const freeTexts35: Mutable<NonDeleted<ExcalidrawTextElement>>[] = [];
    const boundElbowArrows35: Mutable<
      NonDeleted<ExcalidrawElbowArrowElement>
    >[] = [];

    for (let f = 0; f < 20; f++) {
      const fx = (f % 5) * 700;
      const fy = Math.floor(f / 5) * 500;
      const frame = newFrameElement({
        x: fx,
        y: fy,
        width: 500,
        height: 360,
        seed: 996_000 + f,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      frame.id = `s27-frame-${f}`;
      const children: Mutable<NonDeletedExcalidrawElement>[] = [];
      for (let c = 0; c < 5; c++) {
        const ch = newElement({
          type: "rectangle",
          x: fx + 20 + c * 85,
          y: fy + 40,
          width: 65,
          height: 55,
          frameId: frame.id,
          seed: 996_100 + f * 10 + c,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        ch.id = `s27-fch-${f}-${c}`;
        children.push(ch);
        rawEls35.push(ch);
      }
      rawEls35.push(frame);
      frames35.push(frame);
      frameChildren35.push(children);
    }

    for (let g = 0; g < 100; g++) {
      const gid = `s27-grp-${g}` as GroupId;
      const members: Mutable<NonDeletedExcalidrawElement>[] = [];
      for (let m = 0; m < 3; m++) {
        const r = newElement({
          type: "rectangle",
          x: 4000 + (g % 20) * 180 + m * 45,
          y: Math.floor(g / 20) * 140,
          width: 36,
          height: 36,
          groupIds: [gid],
          seed: 996_500 + g * 3 + m,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        r.id = `s27-g-${g}-${m}`;
        members.push(r);
        rawEls35.push(r);
      }
      groupedSets35.push(members);
    }

    for (let i = 0; i < 200; i++) {
      const rect = newElement({
        type: "rectangle",
        x: 8000 + (i % 20) * 160,
        y: Math.floor(i / 20) * 110,
        width: 120,
        height: 70,
        seed: 997_000 + i * 2,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rect.id = `s27-lr-${i}`;
      const bt = newTextElement({
        x: rect.x + 12,
        y: rect.y + 18,
        text: `Lbl ${i}`,
        originalText: `Lbl ${i}`,
        containerId: rect.id,
        seed: 997_001 + i * 2,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      bt.id = `s27-lbt-${i}`;
      rect.boundElements = [{ id: bt.id, type: "text" }];
      rawEls35.push(rect, bt);
      labeledRects35.push(rect);
    }

    for (let t = 0; t < 40; t++) {
      const ft = newTextElement({
        x: 12000 + (t % 10) * 180,
        y: Math.floor(t / 10) * 80,
        text: `AutoResize Text Sample ${t}`,
        originalText: `AutoResize Text Sample ${t}`,
        autoResize: true,
        seed: 997_500 + t,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      ft.id = `s27-ft-${t}`;
      freeTexts35.push(ft);
      rawEls35.push(ft);
    }

    for (let e = 0; e < 20; e++) {
      const ax = 15000 + (e % 5) * 400;
      const ay = Math.floor(e / 5) * 200;
      const startBox = newElement({
        type: "rectangle",
        x: ax,
        y: ay,
        width: 80,
        height: 60,
        seed: 997_600 + e * 4,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      startBox.id = `s27-es-${e}`;
      const endBox = newElement({
        type: "rectangle",
        x: ax + 240,
        y: ay + 40,
        width: 80,
        height: 60,
        seed: 997_601 + e * 4,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      endBox.id = `s27-ee-${e}`;
      const elbow = newArrowElement({
        type: "arrow",
        elbowed: true,
        x: ax + 80,
        y: ay + 30,
        width: 160,
        height: 40,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(80, 0),
          pointFrom<LocalPoint>(80, 40),
          pointFrom<LocalPoint>(160, 40),
        ],
        startArrowhead: null,
        endArrowhead: "arrow",
        seed: 997_602 + e * 4,
      }) as Mutable<NonDeleted<ExcalidrawElbowArrowElement>>;
      elbow.id = `s27-ea-${e}`;
      elbow.startBinding = {
        elementId: startBox.id,
        mode: "orbit",
        fixedPoint: [1, 0.5],
      };
      elbow.endBinding = {
        elementId: endBox.id,
        mode: "orbit",
        fixedPoint: [0, 0.5],
      };
      const ebt = newTextElement({
        x: ax + 140,
        y: ay + 30,
        text: `Edge ${e}`,
        originalText: `Edge ${e}`,
        containerId: elbow.id,
        seed: 997_603 + e * 4,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      ebt.id = `s27-ebt-${e}`;
      elbow.boundElements = [{ id: ebt.id, type: "text" }];
      startBox.boundElements = [{ id: elbow.id, type: "arrow" }];
      endBox.boundElements = [{ id: elbow.id, type: "arrow" }];
      rawEls35.push(startBox, endBox, elbow, ebt);
      boundElbowArrows35.push(elbow);
    }

    const plainStart35 = rawEls35.length;
    while (rawEls35.length < 9_997) {
      const idx = rawEls35.length;
      const r = newElement({
        type: "rectangle",
        x: 20000 + (idx % 100) * 110,
        y: Math.floor(idx / 100) * 90,
        width: 80,
        height: 50,
        seed: 998_000 + idx,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      r.id = `s27-p-${idx}`;
      rawEls35.push(r);
    }
    // Tail-placed group at indices 9,997..9,999 (eliminates front-of-array bias in 35e)
    const grpIdTail = "s27-grp-tail" as GroupId;
    const tailGroupMembers35: ExcalidrawRectangleElement[] = [];
    for (let t = 0; t < 3; t++) {
      const r = newElement({
        type: "rectangle",
        x: 35000 + t * 100,
        y: 9000,
        width: 80,
        height: 50,
        groupIds: [grpIdTail],
        seed: 999_900 + t,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      r.id = `s27-tail-${t}`;
      tailGroupMembers35.push(r);
      rawEls35.push(r);
    }

    const ordered35 = syncInvalidIndices(rawEls35);
    const scene35 = new Scene(ordered35, { skipValidation: true });
    let mockState35: AppState = { ...baseState35 };
    const app35 = {
      scene: scene35,
      get state() {
        return mockState35;
      },
      setState: (
        updater:
          | Partial<AppState>
          | ((prev: AppState) => Partial<AppState> | null),
      ) => {
        const next =
          typeof updater === "function" ? updater(mockState35) : updater;
        if (next) {
          mockState35 = { ...mockState35, ...next };
        }
      },
      finishImageCropping: () => {},
      store: { scheduleAction: () => {} },
      text: {
        textWysiwygSubmitHandler: null,
        getTextViewportOffsets: () => ({
          left: 0,
          right: 0,
          top: 0,
          bottom: 0,
        }),
        getMaxTextWidth: () => 1200,
      },
      props: {},
      renderEnvironment: undefined,
    } as unknown as AppClassProperties;
    const appSelection35 = new AppSelection(app35 as unknown as App);

    // 35a: Scene lazy group/frame indexes + AppSelection.select (grouped) + Scene.getSelectedElements (frame cacheIdx 2/3)
    let selGroupFrameHash35a = 0;
    let last35aGroupSelMs = 0;
    let last35aFrameSelMs = 0;
    const bench35a = measureBenchmark(
      "35a. AppSelection.select (40x grouped) + Scene.getSelectedElements (40x frame cacheIdx 2/3) on 10k",
      1,
      5,
      () => {
        let h = 2166136261;
        const t0 = performance.now();
        for (let i = 0; i < 40; i++) {
          mockState35 = { ...baseState35 };
          appSelection35.select(groupedSets35[i][0]);
          const selCount = Object.keys(mockState35.selectedElementIds).length;
          const grpCount = Object.keys(mockState35.selectedGroupIds).length;
          h = hashNum35(h, selCount);
          h = hashNum35(h, grpCount);
        }
        const t1 = performance.now();
        for (let i = 0; i < 40; i++) {
          const frame = frames35[i % frames35.length];
          const sel2 = scene35.getSelectedElements({
            selectedElementIds: { [frame.id]: true },
            includeBoundTextElement: false,
            includeElementsInFrames: true,
          });
          const sel3 = scene35.getSelectedElements({
            selectedElementIds: { [frame.id]: true },
            includeBoundTextElement: true,
            includeElementsInFrames: true,
          });
          h = hashNum35(h, sel2.length);
          h = hashNum35(h, sel3.length);
          h = hashStr35(h, sel3[0].id);
        }
        const t2 = performance.now();
        last35aGroupSelMs = t1 - t0;
        last35aFrameSelMs = t2 - t1;
        selGroupFrameHash35a = h;
      },
    );

    // 35b: actionDeleteSelected O(K) sparse delete on unique live 10k scene (30x 1-4 elements)
    let sparseDelHash35b = 0;
    const bench35b = measureBenchmark(
      "35b. actionDeleteSelected.perform (30x 1-4 plain/labeled elements on 10k live scene)",
      1,
      5,
      () => {
        let h = 2166136261;
        const liveEls = scene35.getElementsIncludingDeleted();
        for (let i = 0; i < 30; i++) {
          const selectedElementIds: Record<string, true> = {};
          if (i % 3 === 0) {
            selectedElementIds[labeledRects35[i].id] = true;
          } else if (i % 3 === 1) {
            selectedElementIds[ordered35[plainStart35 + i * 2].id] = true;
            selectedElementIds[ordered35[plainStart35 + i * 2 + 1].id] = true;
          } else {
            selectedElementIds[labeledRects35[i].id] = true;
            selectedElementIds[ordered35[plainStart35 + i * 3].id] = true;
            selectedElementIds[ordered35[plainStart35 + i * 3 + 1].id] = true;
          }
          const res = actionDeleteSelected.perform(
            liveEls,
            { ...baseState35, selectedElementIds },
            null,
            app35,
          );
          if (res && "elements" in res && res.elements) {
            const targetId = Object.keys(selectedElementIds)[0];
            const idx = scene35.getElementIndex(targetId);
            h = hashNum35(h, res.elements[idx].isDeleted ? 1 : 0);
            h = hashNum35(
              h,
              Object.keys(res.appState?.selectedElementIds ?? {}).length,
            );
          }
        }
        sparseDelHash35b = h;
      },
    );

    // 35c: frame.ts + actionFrame.ts on 10k (20x getElementsOverlappingFrame + 10x replaceAllElementsInFrame + clean-scene unwrapFrame + 30x omitGroupsContainingFrameLikes)
    // Pre-build 6 clean per-iteration Scene instances (1 warmup + 5 measured)
    // outside the timed loop so `unwrapFrame`'s in-place `isDeleted: true`
    // never poisons `scene35` across iterations or into `35d`.
    const unwrapFrameTemplateIdx = ordered35.findIndex(
      (e) => e.id === frames35[10].id,
    );
    const unwrapChildTemplateIndices = frameChildren35[10].map((c) =>
      ordered35.findIndex((e) => e.id === c.id),
    );
    const unwrapRuns35: {
      scene: Scene;
      app: AppClassProperties;
      frame: ExcalidrawFrameElement;
    }[] = [];
    for (let r = 0; r < 6; r++) {
      const elsCopy: ExcalidrawElement[] = ordered35.slice();
      const frCopy = { ...frames35[10] };
      elsCopy[unwrapFrameTemplateIdx] = frCopy;
      for (let c = 0; c < unwrapChildTemplateIndices.length; c++) {
        elsCopy[unwrapChildTemplateIndices[c]] = { ...frameChildren35[10][c] };
      }
      const uScene = new Scene(elsCopy, { skipValidation: true });
      // Pre-warm lazy frame-children index outside timing (steady-state frame selection)
      if (
        typeof (
          uScene as unknown as {
            getNonDeletedChildrenByFrameId?: () => unknown;
          }
        ).getNonDeletedChildrenByFrameId === "function"
      ) {
        (
          uScene as unknown as { getNonDeletedChildrenByFrameId: () => unknown }
        ).getNonDeletedChildrenByFrameId();
      }
      const uApp = {
        ...app35,
        scene: uScene,
      } as unknown as AppClassProperties;
      unwrapRuns35.push({ scene: uScene, app: uApp, frame: frCopy });
    }

    let unwrapRunCursor35 = 0;
    let frameOpsHash35c = 0;
    let last35cOverlapMs = 0;
    let last35cReplaceMs = 0;
    let last35cUnwrapMs = 0;
    const bench35c = measureBenchmark(
      "35c. frame.ts/actionFrame.ts (20x overlap + 10x replaceAllElementsInFrame + clean unwrapFrame + 30x omitGroups on 10k)",
      1,
      5,
      () => {
        let h = 2166136261;
        const liveEls = scene35.getElementsIncludingDeleted();
        const nonDelEls = scene35.getNonDeletedElements();
        const nonDelMap = scene35.getNonDeletedElementsMap();

        const t0 = performance.now();
        for (let i = 0; i < 20; i++) {
          const fr = frames35[i % frames35.length];
          const ov = getElementsOverlappingFrame(nonDelEls, fr, nonDelMap);
          h = hashNum35(h, ov.length);
        }
        for (let i = 0; i < 30; i++) {
          const omitted = omitGroupsContainingFrameLikes(
            nonDelEls,
            groupedSets35[i % groupedSets35.length],
          );
          h = hashNum35(h, omitted.length);
        }
        const t1 = performance.now();
        for (let i = 0; i < 10; i++) {
          const fr = frames35[i];
          const chs = frameChildren35[i];
          const nextIn = chs.slice(0, 4);
          const replaced = replaceAllElementsInFrame(liveEls, nextIn, fr);
          h = hashNum35(h, replaced.length);
          h = hashNum35(h, chs[4].frameId === null ? 1 : 0);
          // Restore mutated frameId in O(1) for next iteration
          chs[4].frameId = fr.id;
        }
        const t2 = performance.now();
        const curUnwrap = unwrapRuns35[unwrapRunCursor35++];
        if (
          typeof (
            curUnwrap.scene as unknown as {
              getNonDeletedChildrenByFrameId?: () => unknown;
            }
          ).getNonDeletedChildrenByFrameId === "function"
        ) {
          expect(
            (
              curUnwrap.scene as unknown as {
                getNonDeletedChildrenByFrameId: () => unknown;
              }
            ).getNonDeletedChildrenByFrameId(),
          ).not.toBeNull();
        }
        const unRes = unwrapFrame(
          curUnwrap.scene.getElementsIncludingDeleted(),
          {
            ...baseState35,
            selectedElementIds: { [curUnwrap.frame.id]: true },
          },
          curUnwrap.frame,
          curUnwrap.app,
        );
        if (unRes && "appState" in unRes && unRes.appState) {
          h = hashNum35(
            h,
            Object.keys(unRes.appState.selectedElementIds ?? {}).length,
          );
        }
        const t3 = performance.now();
        last35cOverlapMs = t1 - t0;
        last35cReplaceMs = t2 - t1;
        last35cUnwrapMs = t3 - t2;
        frameOpsHash35c = h;
      },
    );

    // 35d: actionTextAutoResize (25x) + actionFlipHorizontal bound labeled elbow arrows (25x) on 10k (clean unpoisoned scene35)
    let autoResizeFlipHash35d = 0;
    let last35dAutoResizeMs = 0;
    let last35dFlipMs = 0;
    const bench35d = measureBenchmark(
      "35d. actionTextAutoResize (25x) + actionFlipHorizontal bound labeled elbow arrow (25x) on 10k",
      1,
      5,
      () => {
        let h = 2166136261;
        const liveEls = scene35.getElementsIncludingDeleted();
        const t0 = performance.now();
        for (let i = 0; i < 25; i++) {
          const ft = freeTexts35[i];
          const res = actionTextAutoResize.perform(
            liveEls,
            { ...baseState35, selectedElementIds: { [ft.id]: true } },
            null,
            app35,
          );
          if (res && "elements" in res && res.elements) {
            const idx = scene35.getElementIndex(ft.id);
            h = hashNum35(
              h,
              (res.elements[idx] as ExcalidrawTextElement).autoResize ? 1 : 0,
            );
          }
        }
        const t1 = performance.now();
        for (let i = 0; i < 25; i++) {
          const ea = boundElbowArrows35[i % boundElbowArrows35.length];
          const res = actionFlipHorizontal.perform(
            liveEls,
            { ...baseState35, selectedElementIds: { [ea.id]: true } },
            null,
            app35,
          );
          if (res && "elements" in res && res.elements) {
            const idx = scene35.getElementIndex(ea.id);
            const flipped = res.elements[idx] as ExcalidrawElbowArrowElement;
            h = hashNum35(h, flipped.startArrowhead === "arrow" ? 1 : 0);
            h = hashNum35(h, flipped.points.length);
          }
        }
        const t2 = performance.now();
        last35dAutoResizeMs = t1 - t0;
        last35dFlipMs = t2 - t1;
        autoResizeFlipHash35d = h;
      },
    );

    // 35e: delta.ts AppStateDelta.filterInvisibleChanges (20x group exit + 20x tail-group with selectedElementIds + 10x tail-group fallback on 10k)
    let deltaHash35e = 0;
    const elementsMap35 = scene35.getElementsMapIncludingDeleted();
    const grpIdFirst = groupedSets35[0][0].groupIds[0];
    const exitGroupDelta = AppStateDelta.calculate(
      {
        ...baseState35,
        editingGroupId: grpIdFirst,
        selectedGroupIds: { [grpIdFirst]: true },
      },
      {
        ...baseState35,
        editingGroupId: null,
        selectedGroupIds: {},
      },
    );
    const enterTailSelectedDelta = AppStateDelta.calculate(
      {
        ...baseState35,
        selectedElementIds: {},
        editingGroupId: null,
        selectedGroupIds: {},
      },
      {
        ...baseState35,
        selectedElementIds: { [tailGroupMembers35[0].id]: true },
        editingGroupId: grpIdTail,
        selectedGroupIds: { [grpIdTail]: true },
      },
    );
    const enterTailNoSelDelta = AppStateDelta.calculate(
      {
        ...baseState35,
        selectedElementIds: {},
        editingGroupId: null,
        selectedGroupIds: {},
      },
      {
        ...baseState35,
        selectedElementIds: {},
        editingGroupId: grpIdTail,
        selectedGroupIds: { [grpIdTail]: true },
      },
    );
    const prevStateWithGroup: AppState = {
      ...baseState35,
      editingGroupId: grpIdFirst,
      selectedGroupIds: { [grpIdFirst]: true },
    };
    const bench35e = measureBenchmark(
      "35e. AppStateDelta.applyTo group Undo/Redo (20x exit + 20x tail selectedElementIds + 10x tail scan on 10k)",
      1,
      5,
      () => {
        let h = 2166136261;
        for (let i = 0; i < 20; i++) {
          const [sExit, visExit] = exitGroupDelta.applyTo(
            prevStateWithGroup,
            elementsMap35,
          );
          h = hashNum35(h, visExit ? 1 : 0);
          h = hashNum35(h, sExit.editingGroupId === null ? 1 : 0);
          const [sSel, visSel] = enterTailSelectedDelta.applyTo(
            baseState35,
            elementsMap35,
          );
          h = hashNum35(h, visSel ? 1 : 0);
          h = hashNum35(h, sSel.selectedGroupIds[grpIdTail] ? 1 : 0);
        }
        for (let i = 0; i < 10; i++) {
          const [sTail, visTail] = enterTailNoSelDelta.applyTo(
            baseState35,
            elementsMap35,
          );
          h = hashNum35(h, visTail ? 1 : 0);
          h = hashNum35(h, sTail.selectedGroupIds[grpIdTail] ? 1 : 0);
        }
        deltaHash35e = h;
      },
    );

    expect(bench35a.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench35b.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench35c.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench35d.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench35e.medianMs).toBeGreaterThanOrEqual(0);
    expect(selGroupFrameHash35a).not.toBe(0);
    expect(sparseDelHash35b).not.toBe(0);
    expect(frameOpsHash35c).not.toBe(0);
    expect(autoResizeFlipHash35d).not.toBe(0);
    expect(deltaHash35e).not.toBe(0);

    console.info(
      `[BENCH-DETAIL] Perf Shot #27 Baseline: 35a(groupSel=${last35aGroupSelMs.toFixed(
        2,
      )}ms, frameSel=${last35aFrameSelMs.toFixed(
        2,
      )}ms, selGroupFrameHash=${selGroupFrameHash35a}), 35b(sparseDelHash=${sparseDelHash35b}), 35c(overlap=${last35cOverlapMs.toFixed(
        2,
      )}ms, replace=${last35cReplaceMs.toFixed(
        2,
      )}ms, unwrap=${last35cUnwrapMs.toFixed(
        2,
      )}ms, frameOpsHash=${frameOpsHash35c}), 35d(autoResize=${last35dAutoResizeMs.toFixed(
        2,
      )}ms, flip=${last35dFlipMs.toFixed(
        2,
      )}ms, autoResizeFlipHash=${autoResizeFlipHash35d}), 35e(deltaHash=${deltaHash35e})`,
    );
  }, 60_000);

  it("36. Phase-3 Shot #28 Baseline (60fps grouped interactiveScene + O(children) frame drag/handles/actions + frame.ts group membership + marquee/lasso group scoping + O(T+F) SearchMenu on 10k)", () => {
    const hashNum36 = (h: number, n: number) =>
      Math.imul(h ^ (Math.round(n * 100) | 0), 16777619) >>> 0;
    const hashStr36 = (h: number, s: string) => {
      let out = h >>> 0;
      for (let i = 0; i < s.length; i++) {
        out = Math.imul(out ^ s.charCodeAt(i), 16777619) >>> 0;
      }
      return out;
    };

    const baseState36: AppState = {
      ...getDefaultAppState(),
      width: 1400,
      height: 900,
      offsetTop: 0,
      offsetLeft: 0,
      scrollX: 0,
      scrollY: 0,
      zoom: { value: 1 as NormalizedZoomValue },
      activeTool: {
        type: "selection",
        customType: null,
        locked: false,
        fromSelection: false,
        lastActiveTool: null,
      },
      viewModeEnabled: false,
      boxSelectionMode: "contain",
    };

    // Build ONE outer-pre-built 10,000-element Scene outside all timed loops:
    // 20 frames (160 children) + 600 grouped rects (100 groups x 6) + 280 texts + 8,940 rects = 10,000.
    const rawElements36: ExcalidrawElement[] = [];
    const frames36: NonDeleted<ExcalidrawFrameElement>[] = [];
    const frame0Children36: NonDeleted<ExcalidrawRectangleElement>[] = [];
    const frame1Children36: NonDeleted<ExcalidrawRectangleElement>[] = [];

    for (let f = 0; f < 20; f++) {
      const fx = 100 + (f % 5) * 600;
      const fy = 100 + Math.floor(f / 5) * 450;
      const frame = newFrameElement({
        x: fx,
        y: fy,
        width: 480,
        height: 360,
        name: f === 0 ? "Target Frame Alpha" : `Frame ${f}`,
      });
      (frame as Mutable<ExcalidrawFrameElement>).id = `s36-frame-${f}`;
      frames36.push(frame);
      rawElements36.push(frame);

      for (let c = 0; c < 8; c++) {
        const child = newElement({
          type: "rectangle",
          x: fx + 20 + (c % 4) * 105,
          y: fy + 25 + Math.floor(c / 4) * 120,
          width: 80,
          height: 70,
          frameId: frame.id,
          groupIds:
            f === 0 && c < 4
              ? ["s36-grp-frame0"]
              : f === 0 && c >= 4
              ? ["s36-grp-frame0-b"]
              : [],
        }) as NonDeleted<ExcalidrawRectangleElement>;
        (
          child as Mutable<ExcalidrawRectangleElement>
        ).id = `s36-fchild-${f}-${c}`;
        if (f === 0) {
          frame0Children36.push(child);
        } else if (f === 1) {
          frame1Children36.push(child);
        }
        rawElements36.push(child);
      }
    }

    const groupMembers36: NonDeleted<ExcalidrawRectangleElement>[][] = [];
    for (let g = 0; g < 100; g++) {
      const members: NonDeleted<ExcalidrawRectangleElement>[] = [];
      const gx = g < 4 ? 100 + g * 160 : 4000 + (g % 20) * 200;
      const gy = g < 4 ? 2000 : 2500 + Math.floor(g / 20) * 200;
      for (let m = 0; m < 6; m++) {
        const groupIds =
          g === 10 && m < 3
            ? ["s36-subgrp-10", "s36-grp-10"]
            : [`s36-grp-${g}`];
        const rect = newElement({
          type: "rectangle",
          x: gx + (m % 3) * 45,
          y: gy + Math.floor(m / 3) * 45,
          width: 35,
          height: 35,
          groupIds,
        }) as NonDeleted<ExcalidrawRectangleElement>;
        (
          rect as Mutable<ExcalidrawRectangleElement>
        ).id = `s36-grect-${g}-${m}`;
        members.push(rect);
        rawElements36.push(rect);
      }
      groupMembers36.push(members);
    }

    for (let t = 0; t < 280; t++) {
      const textContent =
        t % 14 === 0
          ? `Header needleAlpha row ${t}\nSecond line needleAlpha`
          : t % 28 === 5
          ? `架构图 目标节点 编号 ${t}`
          : `Plain label element ${t}`;
      const txt = newTextElement({
        x: 3500 + (t % 20) * 140,
        y: 100 + Math.floor(t / 20) * 80,
        text: textContent,
      });
      (txt as Mutable<ExcalidrawTextElement>).id = `s36-text-${t}`;
      rawElements36.push(txt);
    }

    const fillerCount = 10_000 - rawElements36.length;
    for (let i = 0; i < fillerCount; i++) {
      const rect = newElement({
        type: "rectangle",
        x: 9000 + (i % 100) * 120,
        y: 5000 + Math.floor(i / 100) * 90,
        width: 80,
        height: 50,
      });
      (rect as Mutable<ExcalidrawRectangleElement>).id = `s36-rect-${i}`;
      rawElements36.push(rect);
    }

    const ordered36 = syncInvalidIndices(rawElements36);
    const scene36 = new Scene(ordered36, { skipValidation: true });
    const elements36 = scene36.getElementsIncludingDeleted();
    const nonDel36 = scene36.getNonDeletedElements();
    const elementsMap36 = scene36.getNonDeletedElementsMap();
    const elementsMapIncDel36 = scene36.getElementsMapIncludingDeleted();

    expect(elements36.length).toBe(10_000);
    expect(nonDel36.length).toBe(10_000);

    const desktopEditorInterface36: EditorInterface = {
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

    // -------------------------------------------------------------------------
    // 36a. interactiveScene.ts 60fps grouped selection rendering (60 frames on 10k)
    // -------------------------------------------------------------------------
    const grp01SelIds: Record<string, true> = {};
    for (const el of groupMembers36[0]) {
      grp01SelIds[el.id] = true;
    }
    for (const el of groupMembers36[1]) {
      grp01SelIds[el.id] = true;
    }
    const groupedRenderState36a: AppState = {
      ...baseState36,
      selectedElementIds: grp01SelIds,
      selectedGroupIds: { "s36-grp-0": true, "s36-grp-1": true },
      editingGroupId: null,
      selectedLinearElement: null,
    };

    const editSubGrpSelIds: Record<string, true> = {};
    for (let m = 0; m < 3; m++) {
      editSubGrpSelIds[groupMembers36[10][m].id] = true;
    }
    const editingGroupRenderState36a: AppState = {
      ...baseState36,
      selectedElementIds: editSubGrpSelIds,
      selectedGroupIds: { "s36-subgrp-10": true },
      editingGroupId: "s36-grp-10",
      selectedLinearElement: null,
    };

    const renderMap36a = toBrandedType<RenderableElementsMap>(elementsMap36);
    const renderApp36a = createSnappingApp(groupedRenderState36a, scene36);
    const renderCanvas36a = document.createElement("canvas");
    renderCanvas36a.width = 1400;
    renderCanvas36a.height = 900;
    const renderConfig36a: InteractiveCanvasRenderConfig = {
      remoteSelectedElementIds: new Map(),
      remotePointerViewportCoords: new Map(),
      remotePointerUserStates: new Map(),
      remotePointerUsernames: new Map(),
      remotePointerButton: new Map(),
      selectionColor: "#6965db",
      lastViewportPosition: { x: 0, y: 0 },
      renderScrollbars: false,
    };

    const bench36a = measureBenchmark(
      "36a. interactiveScene.ts 60fps grouped selection render (30x multi-group + 30x editingGroup on 10k)",
      1,
      5,
      () => {
        const curGrouped = scene36.getSelectedElements(groupedRenderState36a);
        for (let f = 0; f < 30; f++) {
          renderInteractiveScene({
            app: renderApp36a,
            canvas: renderCanvas36a,
            elementsMap: renderMap36a,
            visibleElements: curGrouped,
            selectedElements: curGrouped,
            allElementsMap: elementsMap36,
            scale: 1,
            appState: groupedRenderState36a,
            renderConfig: renderConfig36a,
            editorInterface: desktopEditorInterface36,
            callback: () => {},
            deltaTime: 16,
          });
        }
        const curEditing = scene36.getSelectedElements(
          editingGroupRenderState36a,
        );
        for (let f = 0; f < 30; f++) {
          renderInteractiveScene({
            app: renderApp36a,
            canvas: renderCanvas36a,
            elementsMap: renderMap36a,
            visibleElements: curEditing,
            selectedElements: curEditing,
            allElementsMap: elementsMap36,
            scale: 1,
            appState: editingGroupRenderState36a,
            renderConfig: renderConfig36a,
            editorInterface: desktopEditorInterface36,
            callback: () => {},
            deltaTime: 16,
          });
        }
      },
    );

    let groupedRenderHash36a = 0;
    {
      const origStrokeRect = RendererHelpers.strokeRectWithRotation_simple;
      let count = 0;
      let h = 2166136261;
      const spy = vi
        .spyOn(RendererHelpers, "strokeRectWithRotation_simple")
        .mockImplementation(
          (ctx, x, y, w, ht, cx, cy, angle, fill = false, radius = 0) => {
            if (!fill) {
              count++;
              h = hashNum36(h, x);
              h = hashNum36(h, y);
              h = hashNum36(h, w);
              h = hashNum36(h, ht);
            }
            origStrokeRect(ctx, x, y, w, ht, cx, cy, angle, fill, radius);
          },
        );
      try {
        const curGrouped = scene36.getSelectedElements(groupedRenderState36a);
        renderInteractiveScene({
          app: renderApp36a,
          canvas: renderCanvas36a,
          elementsMap: renderMap36a,
          visibleElements: curGrouped,
          selectedElements: curGrouped,
          allElementsMap: elementsMap36,
          scale: 1,
          appState: groupedRenderState36a,
          renderConfig: renderConfig36a,
          editorInterface: desktopEditorInterface36,
          callback: () => {},
          deltaTime: 16,
        });
        const curEditing = scene36.getSelectedElements(
          editingGroupRenderState36a,
        );
        renderInteractiveScene({
          app: renderApp36a,
          canvas: renderCanvas36a,
          elementsMap: renderMap36a,
          visibleElements: curEditing,
          selectedElements: curEditing,
          allElementsMap: elementsMap36,
          scale: 1,
          appState: editingGroupRenderState36a,
          renderConfig: renderConfig36a,
          editorInterface: desktopEditorInterface36,
          callback: () => {},
          deltaTime: 16,
        });
        groupedRenderHash36a = hashNum36(h, count);
      } finally {
        spy.mockRestore();
      }
    }

    // -------------------------------------------------------------------------
    // 36b. O(children) frame drag setup + getTransformHandleAt + actionFrame ops on 10k
    // -------------------------------------------------------------------------
    const frame1 = frames36[1];
    const singleFrame1State: AppState = {
      ...baseState36,
      selectedElementIds: { [frame1.id]: true },
    };
    const allFrame1ChildIds: Record<string, true> = {};
    for (const child of frame1Children36) {
      allFrame1ChildIds[child.id] = true;
    }
    const allFrame1ChildrenState: AppState = {
      ...baseState36,
      selectedElementIds: allFrame1ChildIds,
    };
    const origFrame1Map = new Map<string, NonDeletedExcalidrawElement>();
    origFrame1Map.set(frame1.id, { ...frame1 });
    for (const child of frame1Children36) {
      origFrame1Map.set(child.id, { ...child });
    }
    const frameToolApp36 = {
      scene: scene36,
      state: singleFrame1State,
      editorInterface: desktopEditorInterface36,
      setState: () => {},
    } as unknown as App;
    const frameSelTool36 = new AppSelectionTool(frameToolApp36);
    const frameActionApp36 = {
      scene: scene36,
      state: singleFrame1State,
    } as unknown as AppClassProperties;

    let frameActionsHash36b = 0;
    let last36bDragMs = 0;
    let last36bHandleMs = 0;
    let last36bActionMs = 0;
    const bench36b = measureBenchmark(
      "36b. O(children) frame drag setup (15x) + getTransformHandleAt (40x) + actionFrame ops (80x) on 10k",
      1,
      5,
      () => {
        let h = 2166136261;
        const t0 = performance.now();
        for (let i = 0; i < 15; i++) {
          const pds = {
            originalElements: origFrame1Map,
          } as unknown as PointerDownState;
          const dx = (i % 3) + 1;
          dragSelectedElements(
            pds,
            [frame1],
            { x: dx, y: 2 },
            scene36,
            { x: 0, y: 0 },
            null,
          );
          h = hashNum36(h, frame1.x);
          h = hashNum36(h, frame1Children36[0].x);
        }
        const t1 = performance.now();
        for (let i = 0; i < 40; i++) {
          const handle = frameSelTool36.getTransformHandleAt(
            [frame1],
            frame1.x,
            frame1.y,
            "mouse",
          );
          h = hashStr36(
            h,
            handle?.transformHandleType
              ? String(handle.transformHandleType)
              : "none",
          );
        }
        const t2 = performance.now();
        for (let i = 0; i < 20; i++) {
          const res = actionSelectAllElementsInFrame.perform(
            elements36,
            singleFrame1State,
            null,
            frameActionApp36,
          );
          if (res && res.appState?.selectedElementIds) {
            h = hashNum36(
              h,
              Object.keys(res.appState.selectedElementIds).length,
            );
          }
        }
        for (let i = 0; i < 30; i++) {
          const lbl =
            typeof actionWrapSelectionInFrame.label === "function"
              ? actionWrapSelectionInFrame.label(
                  elements36,
                  allFrame1ChildrenState,
                  frameActionApp36,
                )
              : actionWrapSelectionInFrame.label;
          h = hashStr36(h, lbl);
          const canRem = actionRemoveAllElementsFromFrame.predicate
            ? actionRemoveAllElementsFromFrame.predicate(
                elements36,
                singleFrame1State,
                {},
                frameActionApp36,
              )
            : false;
          h = hashNum36(h, canRem ? 1 : 0);
        }
        const t3 = performance.now();
        last36bDragMs = t1 - t0;
        last36bHandleMs = t2 - t1;
        last36bActionMs = t3 - t2;
        frameActionsHash36b = h;
      },
    );
    // Restore frame1 & children coords outside timed loop.
    const origF1 = origFrame1Map.get(frame1.id)!;
    scene36.mutateElement(
      frame1,
      { x: origF1.x, y: origF1.y },
      { informMutation: false, isDragging: false },
    );
    for (const child of frame1Children36) {
      const origC = origFrame1Map.get(child.id)!;
      scene36.mutateElement(
        child,
        { x: origC.x, y: origC.y },
        { informMutation: false, isDragging: false },
      );
    }

    // -------------------------------------------------------------------------
    // 36c. frame.ts updateFrameMembershipOfSelectedElements + isElementInFrame (50x on 10k)
    // -------------------------------------------------------------------------
    const frame0GroupedIds: Record<string, true> = {};
    for (let c = 0; c < 4; c++) {
      frame0GroupedIds[frame0Children36[c].id] = true;
    }
    const draggingEditGrpFrameState: AppState = {
      ...baseState36,
      selectedElementIds: { [frame0Children36[0].id]: true },
      selectedGroupIds: {},
      editingGroupId: "s36-grp-frame0",
      selectedElementsAreBeingDragged: false,
      frameToHighlight: null,
    };
    const draggingGroupedFrameState: AppState = {
      ...baseState36,
      selectedElementIds: frame0GroupedIds,
      selectedGroupIds: { "s36-grp-frame0": true },
      editingGroupId: null,
      selectedElementsAreBeingDragged: true,
      frameToHighlight: frames36[0],
    };
    let frameMembershipHash36c = 0;
    const bench36c = measureBenchmark(
      "36c. frame.ts updateFrameMembershipOfSelectedElements + isElementInFrame (50x grouped drag on 10k)",
      1,
      5,
      () => {
        let h = 2166136261;
        for (let i = 0; i < 25; i++) {
          const resMap = updateFrameMembershipOfSelectedElements(
            elementsMapIncDel36,
            draggingEditGrpFrameState,
            frameActionApp36,
          );
          h = hashNum36(h, resMap.size);
          h = hashStr36(h, frame0Children36[0].frameId ?? "none");
          const resArr = updateFrameMembershipOfSelectedElements(
            elements36,
            draggingGroupedFrameState,
            frameActionApp36,
          );
          h = hashNum36(h, resArr.length);
          h = hashStr36(h, frame0Children36[3].frameId ?? "none");
        }
        frameMembershipHash36c = h;
      },
    );

    // -------------------------------------------------------------------------
    // 36d. Marquee box-selection (contain/overlap/editingGroup) + LassoTrail contain on 10k
    // -------------------------------------------------------------------------
    // Marquee contain box covers groups 0 & 1 completely (x=100..385, y=2000..2080)
    // and only the first 2 cols of group 2 (x=420..500), excluding incomplete group 2.
    const containBoxEl36 = newElement({
      type: "selection",
      x: 90,
      y: 1990,
      width: 410,
      height: 110,
    });
    // Marquee overlap box grazes 1 element of group 0 and 1 element of group 1.
    const overlapBoxEl36 = newElement({
      type: "selection",
      x: 110,
      y: 2010,
      width: 170,
      height: 15,
    });
    // Marquee editingGroup box covers 2 elements of group 10 (at x=6000, y=2500).
    const editGrpBoxEl36 = newElement({
      type: "selection",
      x: 5990,
      y: 2490,
      width: 90,
      height: 95,
    });
    let boxState36: AppState = { ...baseState36 };
    let lastBoxIds36: string[] = [];
    const boxApp36 = {
      scene: scene36,
      get state() {
        return boxState36;
      },
      setState(
        updater:
          | Partial<AppState>
          | ((prev: AppState) => Partial<AppState> | null),
      ) {
        const patch =
          typeof updater === "function" ? updater(boxState36) : updater;
        if (patch?.selectedElementIds) {
          lastBoxIds36 = Object.keys(patch.selectedElementIds)
            .filter((id) => patch.selectedElementIds![id])
            .sort();
        }
      },
    } as unknown as App;
    const boxTool36 = new AppSelectionTool(boxApp36);
    const plainPtrEv36 = { shiftKey: false } as unknown as PointerEvent;
    const shiftPtrEv36 = { shiftKey: true } as unknown as PointerEvent;
    const boxPds36 = {
      boxSelection: { hasOccurred: false },
      withCmdOrCtrl: false,
      hit: { element: null },
    } as unknown as PointerDownState;

    const visibleLasso36 = nonDel36.slice(0, 800);
    let lassoState36: AppState = {
      ...baseState36,
      boxSelectionMode: "contain",
    };
    const lassoApp36 = {
      scene: scene36,
      get state() {
        return lassoState36;
      },
      setState(
        updater:
          | Partial<AppState>
          | ((prev: AppState) => Partial<AppState> | null),
      ) {
        const patch =
          typeof updater === "function" ? updater(lassoState36) : updater;
        if (patch) {
          lassoState36 = { ...lassoState36, ...patch };
        }
      },
      visibleElements: visibleLasso36,
      interactiveCanvas: null,
    } as unknown as App;

    let marqueeLassoHash36d = 0;
    let last36dMarqueeMs = 0;
    let last36dLassoMs = 0;
    const bench36d = measureBenchmark(
      "36d. Marquee (15x contain + 15x overlap + 30x editingGroup) + LassoTrail (10x contain) on 10k",
      1,
      5,
      () => {
        let h = 2166136261;
        const t0 = performance.now();
        boxState36 = {
          ...baseState36,
          boxSelectionMode: "contain",
          selectionElement: containBoxEl36,
        };
        for (let i = 0; i < 15; i++) {
          boxTool36.handleBoxSelectionOnPointerMove(plainPtrEv36, boxPds36);
          h = hashNum36(h, lastBoxIds36.length);
          if (i === 0) {
            for (const id of lastBoxIds36) {
              h = hashStr36(h, id);
            }
          }
        }
        boxState36 = {
          ...baseState36,
          boxSelectionMode: "overlap",
          selectionElement: overlapBoxEl36,
        };
        for (let i = 0; i < 15; i++) {
          boxTool36.handleBoxSelectionOnPointerMove(plainPtrEv36, boxPds36);
          h = hashNum36(h, lastBoxIds36.length);
          if (i === 0) {
            for (const id of lastBoxIds36) {
              h = hashStr36(h, id);
            }
          }
        }
        boxState36 = {
          ...baseState36,
          boxSelectionMode: "contain",
          editingGroupId: "s36-grp-10",
          selectionElement: editGrpBoxEl36,
        };
        for (let i = 0; i < 30; i++) {
          boxTool36.handleBoxSelectionOnPointerMove(shiftPtrEv36, boxPds36);
          h = hashNum36(h, lastBoxIds36.length);
          if (i === 0) {
            for (const id of lastBoxIds36) {
              h = hashStr36(h, id);
            }
          }
        }
        const t1 = performance.now();
        for (let i = 0; i < 10; i++) {
          const trail = new LassoTrail(lassoApp36);
          try {
            lassoState36 = { ...baseState36, boxSelectionMode: "contain" };
            trail.startPath(90, 1990);
            trail.addPointToPath(500, 1990);
            trail.addPointToPath(500, 2100);
            trail.addPointToPath(90, 2100);
            const curSelIds = lassoState36.selectedElementIds;
            const ids = Object.keys(curSelIds)
              .filter((id) => curSelIds[id])
              .sort();
            h = hashNum36(h, ids.length);
            if (i === 0) {
              for (const id of ids) {
                h = hashStr36(h, id);
              }
            }
          } finally {
            trail.endPath();
          }
        }
        const t2 = performance.now();
        last36dMarqueeMs = t1 - t0;
        last36dLassoMs = t2 - t1;
        marqueeLassoHash36d = h;
      },
    );

    // -------------------------------------------------------------------------
    // 36e. SearchMenu.tsx executeSearch O(T+F) on 10k shape-heavy scene (50 queries)
    // -------------------------------------------------------------------------
    const searchApp36 = {
      scene: scene36,
      state: baseState36,
      visibleElements: nonDel36,
    } as unknown as AppClassProperties;
    let searchHash36e = 0;
    const bench36e = measureBenchmark(
      "36e. SearchMenu.tsx executeSearch O(T+F) (20x ASCII hit + 20x miss + 10x CJK on 10k)",
      1,
      5,
      () => {
        let h = 2166136261;
        const onSearch = (
          items: readonly { element: { id: string } }[],
          focusIdx: number | null,
        ) => {
          h = hashNum36(h, items.length);
          h = hashNum36(h, focusIdx ?? -1);
          for (let k = 0; k < Math.min(items.length, 5); k++) {
            h = hashStr36(h, items[k].element.id);
          }
        };
        for (let i = 0; i < 20; i++) {
          executeSearch("needleAlpha" as SearchQuery, searchApp36, onSearch);
          executeSearch("zzzzNoMatch36" as SearchQuery, searchApp36, onSearch);
        }
        for (let i = 0; i < 10; i++) {
          executeSearch("目标节点" as SearchQuery, searchApp36, onSearch);
        }
        searchHash36e = h;
      },
    );

    expect(bench36a.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench36b.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench36c.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench36d.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench36e.medianMs).toBeGreaterThanOrEqual(0);
    expect(groupedRenderHash36a).not.toBe(0);
    expect(frameActionsHash36b).not.toBe(0);
    expect(frameMembershipHash36c).not.toBe(0);
    expect(marqueeLassoHash36d).not.toBe(0);
    expect(searchHash36e).not.toBe(0);

    console.info(
      `[BENCH-DETAIL] Perf Shot #28 Baseline: 36a(groupedRenderHash=${groupedRenderHash36a}), 36b(drag=${last36bDragMs.toFixed(
        2,
      )}ms, handle=${last36bHandleMs.toFixed(
        2,
      )}ms, action=${last36bActionMs.toFixed(
        2,
      )}ms, frameActionsHash=${frameActionsHash36b}), 36c(frameMembershipHash=${frameMembershipHash36c}), 36d(marquee=${last36dMarqueeMs.toFixed(
        2,
      )}ms, lasso=${last36dLassoMs.toFixed(
        2,
      )}ms, marqueeLassoHash=${marqueeLassoHash36d}), 36e(searchHash=${searchHash36e})`,
    );
  }, 60_000);

  it("37. Phase-3 Shot #29 Baseline (actionGroup O(group/children) + Stats/utils O(children) + actionDeleteSelected frame/editingGroup + actionFrame/App.selectionTool + zindex.ts on 10k)", () => {
    const hashNum37 = (h: number, n: number) =>
      Math.imul(h ^ (Math.round(n * 100) | 0), 16777619) >>> 0;
    const hashStr37 = (h: number, s: string) => {
      let out = h >>> 0;
      for (let i = 0; i < s.length; i++) {
        out = Math.imul(out ^ s.charCodeAt(i), 16777619) >>> 0;
      }
      return out;
    };

    const baseState37: AppState = {
      ...getDefaultAppState(),
      width: 1400,
      height: 900,
      offsetTop: 0,
      offsetLeft: 0,
      scrollX: 0,
      scrollY: 0,
      zoom: { value: 1 as NormalizedZoomValue },
    };

    // Build shared 10,000-element scene outside measureBenchmark
    const els37: ExcalidrawElement[] = [];

    // 40 frames x 5 children = 240 elements
    const frames37: ExcalidrawFrameElement[] = [];
    const frameChildren37: ExcalidrawRectangleElement[][] = [];
    for (let f = 0; f < 40; f++) {
      const fx = (f % 10) * 320;
      const fy = Math.floor(f / 10) * 260;
      const gFrm = f === 5 ? (["g37-grouped-frame"] as GroupId[]) : [];
      const frm = newFrameElement({
        x: fx,
        y: fy,
        width: 280,
        height: 220,
        groupIds: gFrm,
      });
      frames37.push(frm);
      els37.push(frm);
      const kids: ExcalidrawRectangleElement[] = [];
      for (let c = 0; c < 5; c++) {
        const kid = newElement({
          type: "rectangle",
          x: fx + 15 + c * 48,
          y: fy + 25,
          width: 40,
          height: 40,
          frameId: frm.id,
        }) as ExcalidrawRectangleElement;
        kids.push(kid);
        els37.push(kid);
      }
      frameChildren37.push(kids);
    }

    // Companion element in grouped frame's group (for Shift-click test in 37d)
    const groupedFrmPartner = newElement({
      type: "rectangle",
      x: 5000,
      y: 0,
      width: 60,
      height: 60,
      groupIds: ["g37-grouped-frame" as GroupId],
    });
    els37.push(groupedFrmPartner);

    // Framed nested group for 37a ungroup: 1 frame + 1 inside rect + 1 protruding rect + 1 nested subgroup pair + 1 bound arrow
    const ungroupFrm = newFrameElement({
      x: 4000,
      y: 0,
      width: 240,
      height: 200,
    });
    const gUngroupOuter = "g37-ungroup-outer" as GroupId;
    const gUngroupInner = "g37-ungroup-inner" as GroupId;
    const ugInside = newElement({
      type: "rectangle",
      x: 4020,
      y: 20,
      width: 60,
      height: 50,
      frameId: ungroupFrm.id,
      groupIds: [gUngroupInner, gUngroupOuter],
    });
    const ugInner2 = newElement({
      type: "rectangle",
      x: 4100,
      y: 20,
      width: 60,
      height: 50,
      frameId: ungroupFrm.id,
      groupIds: [gUngroupInner, gUngroupOuter],
    });
    const ugProtrude = newElement({
      type: "rectangle",
      x: 4320,
      y: 20,
      width: 60,
      height: 50,
      frameId: ungroupFrm.id,
      groupIds: [gUngroupOuter],
    });
    const ugArrow = newArrowElement({
      type: "arrow",
      x: 4340,
      y: 70,
      width: 80,
      height: 40,
      points: [pointFrom(0, 0), pointFrom(80, 40)],
      frameId: ungroupFrm.id,
      groupIds: [gUngroupOuter],
    }) as Mutable<ExcalidrawArrowElement>;
    ugArrow.startBinding = {
      elementId: ugProtrude.id,
      mode: "orbit",
      fixedPoint: [0.5, 1],
    };
    (ugProtrude as Mutable<ExcalidrawRectangleElement>).boundElements = [
      { id: ugArrow.id, type: "arrow" },
    ];
    els37.push(ungroupFrm, ugInside, ugInner2, ugProtrude, ugArrow);

    // Nested editingGroupId group for 37c delete & 37e zindex (placed near tail later, wait: create refs now)
    const gEditSuper = "g37-edit-super" as GroupId;
    const gEditInner = "g37-edit-inner" as GroupId;
    const edM1 = newElement({
      type: "rectangle",
      x: 6000,
      y: 0,
      width: 50,
      height: 50,
      groupIds: [gEditInner, gEditSuper],
    });
    const edM2 = newElement({
      type: "rectangle",
      x: 6080,
      y: 0,
      width: 50,
      height: 50,
      groupIds: [gEditInner, gEditSuper],
    });
    const edM3 = newElement({
      type: "rectangle",
      x: 6160,
      y: 0,
      width: 50,
      height: 50,
      groupIds: [gEditInner, gEditSuper],
    });
    const edSuperSib = newElement({
      type: "rectangle",
      x: 6240,
      y: 0,
      width: 50,
      height: 50,
      groupIds: [gEditSuper],
    });

    // Elements for 37d wrapInFrame (2 selected unframed rects + 1 nearby grouped pair inside padded selection)
    const gWrapNeighbor = "g37-wrap-neighbor" as GroupId;
    const wrapSel1 = newElement({
      type: "rectangle",
      x: 7000,
      y: 100,
      width: 60,
      height: 60,
    });
    const wrapSel2 = newElement({
      type: "rectangle",
      x: 7180,
      y: 100,
      width: 60,
      height: 60,
    });
    const wrapNbr1 = newElement({
      type: "rectangle",
      x: 7080,
      y: 110,
      width: 30,
      height: 30,
      groupIds: [gWrapNeighbor],
    });
    const wrapNbr2 = newElement({
      type: "rectangle",
      x: 7120,
      y: 110,
      width: 30,
      height: 30,
      groupIds: [gWrapNeighbor],
    });
    els37.push(wrapSel1, wrapSel2, wrapNbr1, wrapNbr2);

    // 150 background groups x 4 members = 600 elements
    for (let g = 0; g < 150; g++) {
      const gid = `g37-bg-${g}` as GroupId;
      for (let m = 0; m < 4; m++) {
        els37.push(
          newElement({
            type: "rectangle",
            x: 8000 + (g % 25) * 100 + m * 20,
            y: Math.floor(g / 25) * 120,
            width: 16,
            height: 16,
            groupIds: [gid],
          }),
        );
      }
    }

    // Pad to 9,990 with plain background shapes, then place zindex/edit targets near the tail
    while (els37.length < 9990) {
      const idx = els37.length;
      els37.push(
        newElement({
          type: "rectangle",
          x: (idx % 100) * 80,
          y: 2000 + Math.floor(idx / 100) * 60,
          width: 40,
          height: 30,
        }),
      );
    }

    // Tail framed target & already-above arrow for 37e moveArrowAboveBindable no-op
    const zTargetRect = newElement({
      type: "rectangle",
      x: 9000,
      y: 0,
      width: 60,
      height: 60,
      frameId: frames37[39].id,
    });
    const zAboveArrow = newArrowElement({
      type: "arrow",
      x: 9060,
      y: 30,
      width: 80,
      height: 0,
      points: [pointFrom(0, 0), pointFrom(80, 0)],
    }) as Mutable<ExcalidrawArrowElement>;
    zAboveArrow.startBinding = {
      elementId: zTargetRect.id,
      mode: "orbit",
      fixedPoint: [1, 0.5],
    };
    (zTargetRect as Mutable<ExcalidrawRectangleElement>).boundElements = [
      { id: zAboveArrow.id, type: "arrow" },
    ];
    els37.push(edM1, edM2, edM3, edSuperSib, zTargetRect, zAboveArrow);
    while (els37.length < 10_000) {
      els37.push(
        newElement({
          type: "rectangle",
          x: 9500 + els37.length,
          y: 9500,
          width: 20,
          height: 20,
        }),
      );
    }

    const scene37 = new Scene(syncInvalidIndices(els37), {
      skipValidation: true,
    });
    const elsAll37 = scene37.getElementsIncludingDeleted();
    const elsNonDel37 = scene37.getNonDeletedElements();
    const elsMap37 = scene37.getNonDeletedElementsMap();
    const app37 = {
      scene: scene37,
      state: baseState37,
    } as unknown as AppClassProperties;

    // -------------------------------------------------------------------------
    // 37a. actionGroup.tsx: enableActionGroup (40x) + canUngroup (40x) + framed actionUngroup (15x)
    // -------------------------------------------------------------------------
    const groupPredState37a: AppState = {
      ...baseState37,
      selectedElementIds: {
        [frames37[10].id]: true,
        [wrapSel1.id]: true,
      },
    };
    const ungroupState37a: AppState = {
      ...baseState37,
      selectedElementIds: {
        [ugInside.id]: true,
        [ugInner2.id]: true,
        [ugProtrude.id]: true,
        [ugArrow.id]: true,
      },
      selectedGroupIds: { [gUngroupOuter]: true },
    };
    const ugInsideIdx37 = scene37.getElementIndex(ugInside.id);
    const ugProtrudeIdx37 = scene37.getElementIndex(ugProtrude.id);
    const ugArrowIdx37 = scene37.getElementIndex(ugArrow.id);
    // Reset scene37 via replaceAllElements? No, scene37 will stay warm for 37e;
    // keep 37a-37d clean (note actionGroup/Stats/Delete/wrap don't depend on elementIndexById in BEFORE).
    let groupActionsHash37a = 0;
    let last37aPredMs = 0;
    let last37aUngroupMs = 0;
    const bench37a = measureBenchmark(
      "37a. actionGroup.tsx enableActionGroup (40x) + canUngroup (40x) + framed actionUngroup (8x) on 10k",
      1,
      5,
      () => {
        let h = 2166136261;
        const t0 = performance.now();
        for (let i = 0; i < 40; i++) {
          const canGrp = actionGroup.predicate!(
            elsAll37,
            groupPredState37a,
            {},
            app37,
          );
          const canUngrp = actionUngroup.predicate!(
            elsAll37,
            ungroupState37a,
            {},
            app37,
          );
          h = hashNum37(h, (canGrp ? 1 : 0) | (canUngrp ? 2 : 0));
        }
        const t1 = performance.now();
        for (let i = 0; i < 8; i++) {
          const res = actionUngroup.perform(
            elsAll37,
            ungroupState37a,
            null,
            app37,
          );
          if (res && res.elements && res.appState) {
            const rInside = res.elements[ugInsideIdx37];
            const rProt = res.elements[ugProtrudeIdx37];
            const rArr = res.elements[ugArrowIdx37];
            h = hashNum37(h, rInside.groupIds.length);
            h = hashStr37(h, rInside.frameId ?? "null");
            h = hashStr37(h, rProt.frameId ?? "null");
            h = hashStr37(h, rArr.frameId ?? "null");
            h = hashNum37(
              h,
              Object.keys(res.appState.selectedElementIds ?? {}).length,
            );
          }
        }
        const t2 = performance.now();
        last37aPredMs = t1 - t0;
        last37aUngroupMs = t2 - t1;
        groupActionsHash37a = h;
      },
    );

    // -------------------------------------------------------------------------
    // 37b. Stats/utils.ts: buildStatsOriginalElementsMap (40x) + moveElementsWithBindings frame (40x)
    // -------------------------------------------------------------------------
    const statsTargetFrame = frames37[12];
    let statsFrameHash37b = 0;
    let last37bSnapMs = 0;
    let last37bMoveMs = 0;
    const bench37b = measureBenchmark(
      "37b. Stats/utils.ts buildStatsOriginalElementsMap (40x) + moveElementsWithBindings frame (40x) on 10k",
      1,
      5,
      () => {
        let h = 2166136261;
        const t0 = performance.now();
        let lastOrigMap: ElementsMap | null = null;
        for (let i = 0; i < 40; i++) {
          lastOrigMap = buildStatsOriginalElementsMap(
            [statsTargetFrame],
            scene37,
          );
          h = hashNum37(h, lastOrigMap.size);
        }
        const t1 = performance.now();
        const origFrm = lastOrigMap!.get(
          statsTargetFrame.id,
        )! as NonDeletedExcalidrawElement;
        for (let i = 0; i < 40; i++) {
          const dx = i % 2 === 0 ? 4 : 0;
          moveElementsWithBindings(
            [
              {
                originalElement: origFrm,
                newTopLeftX: origFrm.x + dx,
                newTopLeftY: origFrm.y,
              },
            ],
            scene37,
            baseState37,
            lastOrigMap!,
            false,
          );
          h = hashNum37(h, statsTargetFrame.x);
          h = hashNum37(h, frameChildren37[12][0].x);
        }
        const t2 = performance.now();
        last37bSnapMs = t1 - t0;
        last37bMoveMs = t2 - t1;
        statsFrameHash37b = h;
      },
    );

    // -------------------------------------------------------------------------
    // 37c. actionDeleteSelected.tsx: delete frame keeping children (20x) + editingGroupId delete (25x)
    // -------------------------------------------------------------------------
    const delFrameState37c: AppState = {
      ...baseState37,
      selectedElementIds: { [frames37[15].id]: true },
    };
    const delEditGrpState37c: AppState = {
      ...baseState37,
      editingGroupId: gEditInner,
      selectedElementIds: { [edM1.id]: true },
    };
    let deleteFrameGroupHash37c = 0;
    let last37cFrameDelMs = 0;
    let last37cEditGrpDelMs = 0;
    const bench37c = measureBenchmark(
      "37c. actionDeleteSelected.tsx delete frame !withFrameChildren (10x) + editingGroupId delete (12x) on 10k",
      1,
      5,
      () => {
        let h = 2166136261;
        const t0 = performance.now();
        for (let i = 0; i < 10; i++) {
          const res = actionDeleteSelected.perform(
            elsAll37,
            delFrameState37c,
            null,
            app37,
          );
          if (res && "appState" in res && res.appState) {
            const selKeys = Object.keys(
              res.appState.selectedElementIds ?? {},
            ).sort();
            h = hashNum37(h, selKeys.length);
            for (let k = 0; k < selKeys.length; k++) {
              h = hashStr37(h, selKeys[k]);
            }
          }
        }
        const t1 = performance.now();
        for (let i = 0; i < 12; i++) {
          const res = actionDeleteSelected.perform(
            elsAll37,
            delEditGrpState37c,
            null,
            app37,
          );
          if (res && "appState" in res && res.appState) {
            const selKeys = Object.keys(
              res.appState.selectedElementIds ?? {},
            ).sort();
            h = hashNum37(h, selKeys.length);
            h = hashStr37(h, res.appState.editingGroupId ?? "null");
            for (let k = 0; k < selKeys.length; k++) {
              h = hashStr37(h, selKeys[k]);
            }
          }
        }
        const t2 = performance.now();
        last37cFrameDelMs = t1 - t0;
        last37cEditGrpDelMs = t2 - t1;
        deleteFrameGroupHash37c = h;
      },
    );

    // -------------------------------------------------------------------------
    // 37d. actionFrame.ts wrapInFrame (15x) + App.selectionTool updateGroupIdsAfterEditingGroup (10x clean) + Shift-click framed child (30x)
    // -------------------------------------------------------------------------
    const wrapState37d: AppState = {
      ...baseState37,
      selectedElementIds: { [wrapSel1.id]: true, [wrapSel2.id]: true },
    };
    // Pre-build 6 isolated 10k Scenes for updateGroupIdsAfterEditingGroup (1 warmup + 5 measured, 10 distinct framed groups per run -> zero warmup poisoning!)
    const makeEditDragRun37d = () => {
      const runEls: ExcalidrawElement[] = els37.map((e) => ({ ...e }));
      const runPairs: Array<{
        frm: ExcalidrawFrameElement;
        moved: ExcalidrawRectangleElement;
        gid: GroupId;
      }> = [];
      for (let p = 0; p < 10; p++) {
        const gid = `g37d-ed-${p}` as GroupId;
        const frm = newFrameElement({
          x: 10_000 + p * 300,
          y: 0,
          width: 200,
          height: 200,
        });
        const moved = newElement({
          type: "rectangle",
          x: 10_000 + p * 300 + 250,
          y: 250,
          width: 40,
          height: 40,
          frameId: frm.id,
          groupIds: [gid],
        }) as ExcalidrawRectangleElement;
        const stay = newElement({
          type: "rectangle",
          x: 10_000 + p * 300 + 20,
          y: 20,
          width: 40,
          height: 40,
          frameId: frm.id,
          groupIds: [gid],
        });
        runEls.push(frm, moved, stay);
        runPairs.push({ frm, moved, gid });
      }
      const runScene = new Scene(syncInvalidIndices(runEls), {
        skipValidation: true,
      });
      return { runScene, runPairs };
    };
    const editDragRuns37d = Array.from({ length: 6 }, makeEditDragRun37d);
    let editDragRunIdx37d = 0;

    // Shift-click framed child while its grouped frame is selected
    const groupedFrm37 = frames37[5];
    const groupedFrmChild37 = frameChildren37[5][0];
    const shiftClickStateRef: AppState = {
      ...baseState37,
      selectedElementIds: {
        [groupedFrm37.id]: true,
        [groupedFrmPartner.id]: true,
      },
      selectedGroupIds: { ["g37-grouped-frame" as GroupId]: true },
    };
    let lastShiftSelectedKeys37: string[] = [];
    const shiftClickApp37 = {
      scene: scene37,
      get state() {
        return shiftClickStateRef;
      },
      setState: (
        updater:
          | Partial<AppState>
          | ((prev: AppState) => Partial<AppState> | null),
      ) => {
        const patch =
          typeof updater === "function" ? updater(shiftClickStateRef) : updater;
        if (patch?.selectedElementIds) {
          lastShiftSelectedKeys37 = Object.keys(
            patch.selectedElementIds,
          ).sort();
        }
      },
      selection: { select: () => {}, remove: () => {}, clear: () => {} },
      cursor: { set: () => {} },
      getElementHitThreshold: () => 5,
    } as unknown as App;
    const shiftClickTool37 = new AppSelectionTool(shiftClickApp37);
    const shiftClickEvent37 = { shiftKey: true } as unknown as PointerEvent;
    const shiftClickPtrDown37 = {
      origin: {
        x: groupedFrmChild37.x,
        y: groupedFrmChild37.y,
      },
      hit: {
        element: groupedFrmChild37,
        cycleTarget: null,
        wasAddedToSelection: false,
      },
      drag: { hasOccurred: false },
      boxSelection: { hasOccurred: false },
    } as unknown as PointerDownState;

    const origWrapState37d = [wrapSel1, wrapSel2, wrapNbr1, wrapNbr2].map(
      (el) => ({
        el: el as Mutable<ExcalidrawElement>,
        index: el.index,
        frameId: el.frameId,
      }),
    );
    let frameSelToolHash37d = 0;
    let last37dWrapMs = 0;
    let last37dEditDragMs = 0;
    let last37dShiftMs = 0;
    const bench37d = measureBenchmark(
      "37d. actionFrame wrapInFrame (10x) + App.selectionTool updateGroupIdsAfterEditingGroup (10x) + Shift-click framed child (30x) on 10k",
      1,
      5,
      () => {
        const runData =
          editDragRuns37d[
            Math.min(editDragRunIdx37d++, editDragRuns37d.length - 1)
          ];
        let h = 2166136261;
        const t0 = performance.now();
        for (let i = 0; i < 10; i++) {
          const res = wrapInFrame(
            elsAll37,
            wrapState37d,
            [wrapSel1, wrapSel2],
            app37,
          );
          if (res && res.elements) {
            h = hashNum37(h, res.elements.length);
            const newFrmId = Object.keys(
              res.appState?.selectedElementIds ?? {},
            )[0];
            let framedCount = 0;
            for (let k = 0; k < origWrapState37d.length; k++) {
              if (origWrapState37d[k].el.frameId === newFrmId) {
                framedCount++;
              }
            }
            h = hashNum37(h, framedCount);
          }
          // Restore mutated frameId/index so every iteration wraps clean unframed elements
          for (let k = 0; k < origWrapState37d.length; k++) {
            origWrapState37d[k].el.frameId = origWrapState37d[k].frameId;
            origWrapState37d[k].el.index = origWrapState37d[k].index;
          }
        }
        const t1 = performance.now();
        for (let p = 0; p < runData.runPairs.length; p++) {
          const { moved, gid } = runData.runPairs[p];
          const dragSt: AppState = {
            ...baseState37,
            editingGroupId: gid,
            selectedElementIds: { [moved.id]: true },
            selectedElementsAreBeingDragged: true,
            frameToHighlight: null,
          };
          const dragApp = {
            scene: runData.runScene,
            state: dragSt,
            getEffectiveFrameToHighlight: () => null,
            getTopLayerFrameAtSceneCoords: () => null,
            setState: () => {},
          } as unknown as App;
          new AppSelectionTool(dragApp).handleSelectionDragOnPointerUp(
            { clientX: 0, clientY: 0 } as unknown as PointerEvent,
            null,
          );
          h = hashNum37(h, moved.groupIds.length);
          h = hashStr37(h, moved.frameId ?? "null");
        }
        const t2 = performance.now();
        for (let i = 0; i < 30; i++) {
          shiftClickTool37.handleSelectionOnPointerUp(
            shiftClickEvent37,
            shiftClickPtrDown37,
            elsMap37,
          );
          h = hashNum37(h, lastShiftSelectedKeys37.length);
          for (let k = 0; k < lastShiftSelectedKeys37.length; k++) {
            h = hashStr37(h, lastShiftSelectedKeys37[k]);
          }
        }
        const t3 = performance.now();
        last37dWrapMs = t1 - t0;
        last37dEditDragMs = t2 - t1;
        last37dShiftMs = t3 - t2;
        frameSelToolHash37d = h;
      },
    );

    // -------------------------------------------------------------------------
    // 37e. zindex.ts: moveArrowAboveBindable (40x no-op) + moveOne in frame (30x) + moveOne in editingGroupId (30x) on warm 10k Scene
    // -------------------------------------------------------------------------
    // Warm elementIndexById once outside timing (realistic interactive session)
    expect(scene37.getElementIndex(zTargetRect.id)).toBeGreaterThan(9000);
    const zFrameChildState37e: AppState = {
      ...baseState37,
      selectedElementIds: { [frameChildren37[20][2].id]: true },
    };
    const zEditGrpState37e: AppState = {
      ...baseState37,
      editingGroupId: gEditInner,
      selectedElementIds: { [edM2.id]: true },
    };
    let zindexHotHash37e = 0;
    let last37eArrowMs = 0;
    let last37eFrameZMs = 0;
    let last37eGroupZMs = 0;
    const bench37e = measureBenchmark(
      "37e. zindex.ts moveArrowAboveBindable (40x) + moveOne in frame (30x) + moveOne in editingGroup (30x) on warm 10k",
      1,
      5,
      () => {
        let h = 2166136261;
        const t0 = performance.now();
        for (let i = 0; i < 40; i++) {
          const out = moveArrowAboveBindable(
            pointFrom(9060, 30),
            zAboveArrow,
            elsAll37,
            elsMap37,
            scene37,
            zTargetRect,
          );
          h = hashNum37(h, out.length);
        }
        const t1 = performance.now();
        for (let i = 0; i < 30; i++) {
          const out =
            i % 2 === 0
              ? moveOneRight(elsAll37, zFrameChildState37e, scene37)
              : moveOneLeft(elsAll37, zFrameChildState37e, scene37);
          h = hashStr37(h, out[120]?.id ?? "");
          h = hashStr37(h, out[123]?.id ?? "");
        }
        const t2 = performance.now();
        for (let i = 0; i < 30; i++) {
          const out =
            i % 2 === 0
              ? moveOneRight(elsAll37, zEditGrpState37e, scene37)
              : moveOneLeft(elsAll37, zEditGrpState37e, scene37);
          h = hashStr37(h, out[out.length - 10]?.id ?? "");
          h = hashStr37(h, out[out.length - 8]?.id ?? "");
        }
        const t3 = performance.now();
        last37eArrowMs = t1 - t0;
        last37eFrameZMs = t2 - t1;
        last37eGroupZMs = t3 - t2;
        zindexHotHash37e = h;
      },
    );

    expect(elsNonDel37.length).toBe(10_000);
    expect(bench37a.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench37b.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench37c.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench37d.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench37e.medianMs).toBeGreaterThanOrEqual(0);
    expect(groupActionsHash37a).not.toBe(0);
    expect(statsFrameHash37b).not.toBe(0);
    expect(deleteFrameGroupHash37c).not.toBe(0);
    expect(frameSelToolHash37d).not.toBe(0);
    expect(zindexHotHash37e).not.toBe(0);

    console.info(
      `[BENCH-DETAIL] Perf Shot #29 Baseline: 37a(pred=${last37aPredMs.toFixed(
        2,
      )}ms, ungroup=${last37aUngroupMs.toFixed(
        2,
      )}ms, groupActionsHash=${groupActionsHash37a}), 37b(snap=${last37bSnapMs.toFixed(
        2,
      )}ms, move=${last37bMoveMs.toFixed(
        2,
      )}ms, statsFrameHash=${statsFrameHash37b}), 37c(frameDel=${last37cFrameDelMs.toFixed(
        2,
      )}ms, editGrpDel=${last37cEditGrpDelMs.toFixed(
        2,
      )}ms, deleteFrameGroupHash=${deleteFrameGroupHash37c}), 37d(wrap=${last37dWrapMs.toFixed(
        2,
      )}ms, editDrag=${last37dEditDragMs.toFixed(
        2,
      )}ms, shift=${last37dShiftMs.toFixed(
        2,
      )}ms, frameSelToolHash=${frameSelToolHash37d}), 37e(arrow=${last37eArrowMs.toFixed(
        2,
      )}ms, frameZ=${last37eFrameZMs.toFixed(
        2,
      )}ms, groupZ=${last37eGroupZMs.toFixed(
        2,
      )}ms, zindexHotHash=${zindexHotHash37e})`,
    );
  }, 60_000);

  it("38. Phase-3 Shot #30 Baseline (O(T) getLockedBoundContainerIdsForScene + actionZindex PanelComponent/cold-frame perform + warm moveAllLeft/Right on 10k)", () => {
    const hashNum38 = (h: number, v: number) =>
      Math.imul(h ^ (Math.round(v * 100) | 0), 16777619) >>> 0;
    const hashStr38 = (h: number, s: string) => {
      let acc = h;
      for (let i = 0; i < s.length; i++) {
        acc = Math.imul(acc ^ s.charCodeAt(i), 16777619) >>> 0;
      }
      return acc;
    };

    const baseState38 = createFullAppState();
    const els38: ExcalidrawElement[] = [];

    // 1. 40 frames x 10 children (frame 5 is locked; frame 10 has 20 children for 38b/38c)
    const frames38: ExcalidrawFrameElement[] = [];
    const frameChildren38: ExcalidrawElement[][] = [];
    for (let f = 0; f < 40; f++) {
      const fx = (f % 10) * 320;
      const fy = Math.floor(f / 10) * 260;
      const frm = newFrameElement({
        x: fx,
        y: fy,
        width: 280,
        height: 220,
        locked: f === 5,
      });
      frames38.push(frm);
      els38.push(frm);
      const childCount = f === 10 ? 20 : 8;
      const kids: ExcalidrawElement[] = [];
      for (let c = 0; c < childCount; c++) {
        const kid = newElement({
          type: "rectangle",
          x: fx + 10 + (c % 5) * 45,
          y: fy + 20 + Math.floor(c / 5) * 45,
          width: 36,
          height: 36,
          frameId: frm.id,
        });
        kids.push(kid);
        els38.push(kid);
      }
      frameChildren38.push(kids);
    }

    // 2. 150-element selected group for 38b PanelComponent renders
    const gBig38 = "g38-big-sel" as GroupId;
    const bigGroupEls38: ExcalidrawElement[] = [];
    for (let i = 0; i < 150; i++) {
      const r = newElement({
        type: "rectangle",
        x: 3500 + (i % 15) * 50,
        y: Math.floor(i / 15) * 50,
        width: 40,
        height: 36,
        groupIds: [gBig38],
      });
      bigGroupEls38.push(r);
      els38.push(r);
    }

    // 3. 160 text elements (20 locked bound texts, 10 bound texts inside locked frame 5, 130 normal texts)
    for (let t = 0; t < 160; t++) {
      if (t < 30) {
        const box = newElement({
          type: "rectangle",
          x: 5000 + (t % 10) * 90,
          y: Math.floor(t / 10) * 80,
          width: 70,
          height: 50,
        }) as Mutable<ExcalidrawRectangleElement>;
        const txt = newTextElement({
          x: 5010 + (t % 10) * 90,
          y: Math.floor(t / 10) * 80 + 10,
          text: `lbl-${t}`,
          containerId: box.id,
          locked: t < 20,
          frameId: t >= 20 ? frames38[5].id : null,
        });
        box.boundElements = [{ id: txt.id, type: "text" }];
        els38.push(box, txt);
      } else {
        els38.push(
          newTextElement({
            x: 5000 + (t % 20) * 80,
            y: 400 + Math.floor(t / 20) * 50,
            text: `free-${t}`,
          }),
        );
      }
    }

    // 4. Editing group near tail for 38c moveAllLeft/moveAllRight
    const gEdit38 = "g38-edit-tail" as GroupId;
    const editGroupEls38: ExcalidrawElement[] = [];
    for (let i = 0; i < 8; i++) {
      editGroupEls38.push(
        newElement({
          type: "rectangle",
          x: 7000 + i * 50,
          y: 100,
          width: 40,
          height: 40,
          groupIds: [gEdit38],
        }),
      );
    }

    // Pad to 10,000 elements
    while (els38.length + editGroupEls38.length < 10_000) {
      const idx = els38.length;
      els38.push(
        newElement({
          type: "rectangle",
          x: (idx % 100) * 70,
          y: 2000 + Math.floor(idx / 100) * 55,
          width: 40,
          height: 30,
        }),
      );
    }
    els38.push(...editGroupEls38);

    const syncedEls38 = syncInvalidIndices(els38);
    const scene38 = new Scene(syncedEls38, { skipValidation: true });
    const elsAll38 = scene38.getElementsIncludingDeleted();
    const app38 = {
      scene: scene38,
      state: baseState38,
    } as unknown as AppClassProperties;

    // -------------------------------------------------------------------------
    // 38a. O(T) getLockedBoundContainerIdsForScene (60x cold/nonce-bumped 10k)
    // -------------------------------------------------------------------------
    let lockedIdsHash38a = 0;
    const bench38a = measureBenchmark(
      "38a. getLockedBoundContainerIdsForScene (60x nonce-bumped 10k shape-heavy Scene)",
      1,
      5,
      () => {
        let h = 2166136261;
        for (let i = 0; i < 60; i++) {
          scene38.triggerUpdate();
          const ids = getLockedBoundContainerIdsForScene(scene38);
          h = hashNum38(h, ids.size);
        }
        lockedIdsHash38a = h;
      },
    );

    // -------------------------------------------------------------------------
    // 38b. actionZindex 4x PanelComponent (40x frame + 40x 150-el group) + 10x cold-frame perform
    // -------------------------------------------------------------------------
    const zFrameSelState38b: AppState = {
      ...baseState38,
      selectedElementIds: { [frames38[10].id]: true },
    };
    const bigGroupSelIds38b: Record<string, true> = {};
    for (let i = 0; i < bigGroupEls38.length; i++) {
      bigGroupSelIds38b[bigGroupEls38[i].id] = true;
    }
    const zBigGrpSelState38b: AppState = {
      ...baseState38,
      selectedElementIds: bigGroupSelIds38b,
      selectedGroupIds: { [gBig38]: true },
    };
    // Pre-build 60 cold 10k Scenes (6 runs x 10 cold frame performs -> zero warmup poisoning)
    const coldZScenes38b = Array.from(
      { length: 60 },
      () =>
        new Scene(
          syncedEls38.map((e) => ({ ...e })),
          { skipValidation: true },
        ),
    );
    let coldZCursor38b = 0;
    const zPanelActions = [
      actionSendBackward,
      actionBringForward,
      actionSendToBack,
      actionBringToFront,
    ];
    const noopUpdate = () => {};
    const noopRender = () => null;
    const noopAppProps = {} as Parameters<
      NonNullable<typeof actionSendBackward.PanelComponent>
    >[0]["appProps"];
    let zPanelHash38b = 0;
    let last38bPanelMs = 0;
    let last38bColdPerformMs = 0;
    const bench38b = measureBenchmark(
      "38b. actionZindex 4x PanelComponent (40x frame + 40x 150-el group) + 10x cold-frame perform on 10k",
      1,
      5,
      () => {
        let h = 2166136261;
        const t0 = performance.now();
        for (let i = 0; i < 40; i++) {
          for (let a = 0; a < zPanelActions.length; a++) {
            const btnFrm = zPanelActions[a].PanelComponent!({
              elements: elsAll38,
              appState: zFrameSelState38b,
              updateData: noopUpdate,
              app: app38,
              renderAction: noopRender,
              appProps: noopAppProps,
            }) as React.ReactElement<{ disabled?: boolean }>;
            const btnGrp = zPanelActions[a].PanelComponent!({
              elements: elsAll38,
              appState: zBigGrpSelState38b,
              updateData: noopUpdate,
              app: app38,
              renderAction: noopRender,
              appProps: noopAppProps,
            }) as React.ReactElement<{ disabled?: boolean }>;
            h = hashNum38(
              h,
              (btnFrm.props.disabled ? 1 : 0) | (btnGrp.props.disabled ? 2 : 0),
            );
          }
        }
        const t1 = performance.now();
        for (let i = 0; i < 10; i++) {
          const coldSc =
            coldZScenes38b[coldZCursor38b++ % coldZScenes38b.length];
          const coldEls = coldSc.getElementsIncludingDeleted();
          const coldApp = {
            scene: coldSc,
            state: zFrameSelState38b,
          } as unknown as AppClassProperties;
          const res = actionSendBackward.perform(
            coldEls,
            zFrameSelState38b,
            null,
            coldApp,
          );
          if (res && "elements" in res && res.elements) {
            h = hashNum38(h, res.elements.length);
            h = hashStr38(h, res.elements[0].id);
          }
        }
        const t2 = performance.now();
        last38bPanelMs = t1 - t0;
        last38bColdPerformMs = t2 - t1;
        zPanelHash38b = h;
      },
    );

    // -------------------------------------------------------------------------
    // 38c. zindex.ts warm moveAllLeft/moveAllRight: 30x frame child + 30x editingGroup on 10k
    // -------------------------------------------------------------------------
    // Warm all 3 Scene caches outside timing (realistic interactive session)
    expect(scene38.getElementIndex(frames38[10].id)).toBeGreaterThan(-1);
    expect(scene38.getNonDeletedChildrenByFrameId()).not.toBeNull();
    expect(scene38.getNonDeletedElementsByGroupId()).not.toBeNull();

    const frameMidChild38 =
      frameChildren38[10][10] as Mutable<ExcalidrawElement>;
    const frameMidOrigIndex = frameMidChild38.index;
    const zMoveAllFrmState38c: AppState = {
      ...baseState38,
      selectedElementIds: { [frameMidChild38.id]: true },
    };
    const editMidEl38 = editGroupEls38[4] as Mutable<ExcalidrawElement>;
    const editMidOrigIndex = editMidEl38.index;
    const zMoveAllGrpState38c: AppState = {
      ...baseState38,
      editingGroupId: gEdit38,
      selectedElementIds: { [editMidEl38.id]: true },
    };

    let moveAllHash38c = 0;
    let last38cFrameMs = 0;
    let last38cGroupMs = 0;
    const bench38c = measureBenchmark(
      "38c. zindex.ts warm moveAllLeft/Right: 30x frame child + 30x editingGroup on 10k",
      1,
      5,
      () => {
        let h = 2166136261;
        const t0 = performance.now();
        for (let i = 0; i < 30; i++) {
          const out =
            i % 2 === 0
              ? moveAllLeft(elsAll38, zMoveAllFrmState38c, scene38)
              : moveAllRight(elsAll38, zMoveAllFrmState38c, scene38);
          h = hashStr38(h, out[90]?.id ?? "");
          h = hashStr38(h, out[110]?.id ?? "");
          // Restore mutated fractional index so every iteration starts with valid indices
          frameMidChild38.index = frameMidOrigIndex;
        }
        const t1 = performance.now();
        for (let i = 0; i < 30; i++) {
          const out =
            i % 2 === 0
              ? moveAllLeft(elsAll38, zMoveAllGrpState38c, scene38)
              : moveAllRight(elsAll38, zMoveAllGrpState38c, scene38);
          h = hashStr38(h, out[out.length - 8]?.id ?? "");
          h = hashStr38(h, out[out.length - 1]?.id ?? "");
          editMidEl38.index = editMidOrigIndex;
        }
        const t2 = performance.now();
        last38cFrameMs = t1 - t0;
        last38cGroupMs = t2 - t1;
        moveAllHash38c = h;
      },
    );

    expect(scene38.getNonDeletedElements()).toHaveLength(10_000);
    expect(bench38a.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench38b.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench38c.medianMs).toBeGreaterThanOrEqual(0);
    expect(lockedIdsHash38a).not.toBe(0);
    expect(zPanelHash38b).not.toBe(0);
    expect(moveAllHash38c).not.toBe(0);

    console.info(
      `[BENCH-DETAIL] Perf Shot #30 Baseline: 38a(lockedIdsHash=${lockedIdsHash38a}), 38b(panel=${last38bPanelMs.toFixed(
        2,
      )}ms, coldPerform=${last38bColdPerformMs.toFixed(
        2,
      )}ms, zPanelHash=${zPanelHash38b}), 38c(frameAll=${last38cFrameMs.toFixed(
        2,
      )}ms, groupAll=${last38cGroupMs.toFixed(
        2,
      )}ms, moveAllHash=${moveAllHash38c})`,
    );
  }, 60_000);

  it("39. Phase-3 Shot #31 Baseline (isSomeElementSelected + align/distribute 8x predicates + 60fps resizeSingle/rotateSingle + actionClipboard cold + groups/selection + actionCanvas ZoomToFit on 10k)", () => {
    const hashNum39 = (h: number, v: number) =>
      Math.imul((h ^ Math.round(v * 100)) >>> 0, 16777619) >>> 0;
    const hashStr39 = (h: number, s: string) => {
      let acc = h >>> 0;
      for (let i = 0; i < s.length; i++) {
        acc = Math.imul((acc ^ s.charCodeAt(i)) >>> 0, 16777619) >>> 0;
      }
      return acc;
    };

    const baseState39: AppState = {
      ...getDefaultAppState(),
      width: 1280,
      height: 800,
      offsetTop: 0,
      offsetLeft: 0,
    };

    // Build a 10,000-element Scene covering all 5 Shot #31 workloads:
    // - 1 locked frame + 10 children (for 39c cold actionCut)
    // - 1 image element ("scale" in el) bound to 12 arrows (for 39b resizeSingleElement)
    // - 1 labeled rectangle bound to 12 arrows (for 39b rotateSingleElement)
    // - 300 elements across 30 groups (for 39a align/distribute 8x predicates)
    // - 20 standalone text elements + 40 tail elements (for 39a tail isSomeElementSelected & 39c copyText)
    // - Remainder plain rectangles to hit exact 10,000 non-deleted elements
    const els39: ExcalidrawElement[] = [];

    const lockedFrm39 = newFrameElement({
      x: 0,
      y: 0,
      width: 300,
      height: 240,
      locked: true,
    });
    els39.push(lockedFrm39);
    for (let i = 0; i < 10; i++) {
      els39.push(
        newElement({
          type: "rectangle",
          x: 20 + (i % 5) * 45,
          y: 20 + Math.floor(i / 5) * 45,
          width: 30,
          height: 30,
          frameId: lockedFrm39.id,
        }),
      );
    }

    const resizeImg39 = newImageElement({
      type: "image",
      x: 400,
      y: 40,
      width: 160,
      height: 120,
      fileId: "file-39" as FileId,
      status: "saved",
    }) as Mutable<ExcalidrawImageElement>;
    const imgBoundEntries: { id: string; type: "arrow" }[] = [];
    const imgArrows39: ExcalidrawArrowElement[] = [];
    for (let i = 0; i < 12; i++) {
      const arr = newArrowElement({
        type: "arrow",
        x: 560,
        y: 60 + i * 8,
        width: 140,
        height: 20,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(140, 20)],
      }) as Mutable<ExcalidrawArrowElement>;
      arr.startBinding = {
        elementId: resizeImg39.id,
        fixedPoint: [1, 0.5],
        mode: "orbit",
      };
      imgArrows39.push(arr);
      imgBoundEntries.push({ id: arr.id, type: "arrow" });
    }
    resizeImg39.boundElements = imgBoundEntries;
    els39.push(resizeImg39, ...imgArrows39);

    const rotRect39 = newElement({
      type: "rectangle",
      x: 800,
      y: 40,
      width: 140,
      height: 90,
    }) as Mutable<ExcalidrawRectangleElement>;
    const rotTxt39 = newTextElement({
      x: 820,
      y: 70,
      text: "Rotate Label 39",
      containerId: rotRect39.id,
    });
    rotRect39.boundElements = [{ id: rotTxt39.id, type: "text" }];
    els39.push(rotRect39, rotTxt39);

    // 300 elements across 30 groups (10 elements per group) for align/distribute + groups
    const groupedEls39: NonDeletedExcalidrawElement[] = [];
    const alignGroupIds39: GroupId[] = [];
    for (let g = 0; g < 30; g++) {
      const gid = `g39-align-${g}` as GroupId;
      alignGroupIds39.push(gid);
      for (let m = 0; m < 10; m++) {
        const el = newElement({
          type: "rectangle",
          x: 100 + g * 80 + (m % 5) * 14,
          y: 350 + Math.floor(m / 5) * 40,
          width: 35,
          height: 28,
          groupIds: [gid],
        });
        groupedEls39.push(el);
        els39.push(el);
      }
    }

    // 20 standalone texts near the front/middle
    const standaloneTexts39: ExcalidrawTextElement[] = [];
    for (let i = 0; i < 20; i++) {
      const txt = newTextElement({
        x: 100 + i * 70,
        y: 520,
        text: `note-${i}`,
      });
      standaloneTexts39.push(txt);
      els39.push(txt);
    }

    // Pad with plain rectangles so total === 10,000 (tail elements at index 9,940..9,999)
    const padNeeded = 10_000 - els39.length;
    const padRects39: NonDeletedExcalidrawElement[] = [];
    for (let i = 0; i < padNeeded; i++) {
      const r = newElement({
        type: "rectangle",
        x: (i % 120) * 65,
        y: 700 + Math.floor(i / 120) * 50,
        width: 40,
        height: 30,
      });
      padRects39.push(r);
      els39.push(r);
    }

    const syncedEls39 = syncInvalidIndices(els39);
    const scene39 = new Scene(syncedEls39, { skipValidation: true });
    const elsAll39 = scene39.getElementsIncludingDeleted();
    const app39 = {
      scene: scene39,
      state: baseState39,
      props: {},
      renderEnvironment: undefined,
      isNavigationEnabled: () => true,
      requestUnfollow: () => {},
      viewport: {
        getOffsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
      },
    } as unknown as AppClassProperties;

    // -------------------------------------------------------------------------
    // 39a. isSomeElementSelected (tail IDs) + 6x align & 2x distribute
    //      PanelComponent/predicates (warm 300-el + cold 10k Scenes)
    // -------------------------------------------------------------------------
    const alignPanelActions = [
      actionAlignTop,
      actionAlignBottom,
      actionAlignLeft,
      actionAlignRight,
      actionAlignVerticallyCentered,
      actionAlignHorizontallyCentered,
      distributeHorizontally,
      distributeVertically,
    ];
    const align300SelIds: Record<string, true> = {};
    const align300GroupFlags: Record<string, boolean> = {};
    for (let i = 0; i < groupedEls39.length; i++) {
      align300SelIds[groupedEls39[i].id] = true;
    }
    for (let g = 0; g < alignGroupIds39.length; g++) {
      align300GroupFlags[alignGroupIds39[g]] = true;
    }
    const align300State39a: AppState = {
      ...baseState39,
      selectedElementIds: align300SelIds,
      selectedGroupIds: align300GroupFlags,
    };
    // 30 distinct tail-selected ID objects (elements at index 9,940..9,998 -> forces full scan BEFORE!)
    const tailStates39a: AppState[] = Array.from({ length: 30 }, (_, k) => ({
      ...baseState39,
      selectedElementIds: {
        [padRects39[padRects39.length - 60 + k * 2].id]: true,
        [padRects39[padRects39.length - 59 + k * 2].id]: true,
      },
    }));
    // 60 pre-built cold 10k Scenes for cold predicate eval (6 runs x 10 -> zero warmup poisoning)
    const coldAlignScenes39a = Array.from(
      { length: 60 },
      () =>
        new Scene(
          syncedEls39.map((e) => ({ ...e })),
          { skipValidation: true },
        ),
    );
    let coldAlignCursor39a = 0;
    const noopUpdate39 = () => {};
    const noopRender39 = () => null;
    const noopAppProps39 = {} as Parameters<
      NonNullable<typeof actionAlignTop.PanelComponent>
    >[0]["appProps"];

    let alignDistHash39a = 0;
    let last39aWarmPanelMs = 0;
    let last39aColdPredMs = 0;
    const bench39a = measureBenchmark(
      "39a. 8x align/distribute PanelComponent (10x tail-sel + 10x 300-el) + 10x cold-Scene predicates on 10k",
      1,
      5,
      () => {
        let h = 2166136261;
        const t0 = performance.now();
        for (let i = 0; i < 10; i++) {
          const tailSt = tailStates39a[i];
          for (let a = 0; a < alignPanelActions.length; a++) {
            const btnTail = alignPanelActions[a].PanelComponent!({
              elements: elsAll39,
              appState: tailSt,
              updateData: noopUpdate39,
              app: app39,
              renderAction: noopRender39,
              appProps: noopAppProps39,
            }) as React.ReactElement<{ disabled?: boolean; hidden?: boolean }>;
            const btn300 = alignPanelActions[a].PanelComponent!({
              elements: elsAll39,
              appState: align300State39a,
              updateData: noopUpdate39,
              app: app39,
              renderAction: noopRender39,
              appProps: noopAppProps39,
            }) as React.ReactElement<{ disabled?: boolean; hidden?: boolean }>;
            h = hashNum39(
              h,
              (btnTail?.props?.disabled ? 1 : 0) |
                (btnTail?.props?.hidden ? 2 : 0) |
                (btn300?.props?.disabled ? 4 : 0) |
                (btn300?.props?.hidden ? 8 : 0),
            );
          }
        }
        const t1 = performance.now();
        for (let i = 0; i < 10; i++) {
          const coldSc =
            coldAlignScenes39a[
              coldAlignCursor39a++ % coldAlignScenes39a.length
            ];
          const coldApp = {
            scene: coldSc,
            state: align300State39a,
          } as unknown as AppClassProperties;
          const cAlign = alignActionsPredicate(align300State39a, coldApp);
          const cDist = distributeActionsPredicate(align300State39a, coldApp);
          h = hashNum39(h, (cAlign ? 1 : 0) | (cDist ? 2 : 0));
        }
        last39aWarmPanelMs = t1 - t0;
        last39aColdPredMs = performance.now() - t1;
        alignDistHash39a = h;
      },
    );

    // -------------------------------------------------------------------------
    // 39b. 60fps resizeSingleElement (12-arrow image) + rotateSingleElement
    //      (labeled rect) on 10k Scene — measuring wall time + triggerUpdate churn
    // -------------------------------------------------------------------------
    const scene39b = new Scene(
      syncedEls39.map((e) => ({
        ...e,
        boundElements: e.boundElements
          ? e.boundElements.map((b) => ({ ...b }))
          : null,
      })),
      { skipValidation: true },
    );
    const liveImg39b = scene39b.getElement(
      resizeImg39.id,
    ) as NonDeleted<ExcalidrawImageElement>;
    const liveRotRect39b = scene39b.getElement(
      rotRect39.id,
    ) as NonDeleted<ExcalidrawRectangleElement>;
    const liveRotTxt39b = scene39b.getElement(
      rotTxt39.id,
    ) as NonDeleted<ExcalidrawTextElement>;
    const origImg39b = { ...liveImg39b };
    const origRotRect39b = { ...liveRotRect39b };
    const origRotTxt39b = { ...liveRotTxt39b };
    const origMapImg39b = new Map<string, NonDeletedExcalidrawElement>([
      [origImg39b.id, origImg39b],
    ]);
    const origMapRot39b = new Map<string, NonDeletedExcalidrawElement>([
      [origRotRect39b.id, origRotRect39b],
      [origRotTxt39b.id, origRotTxt39b],
    ]);
    let triggerUpdates39b = 0;
    const unsub39b = scene39b.onUpdate(() => {
      triggerUpdates39b++;
    });

    let transformHash39b = 0;
    let last39bUpdates = 0;
    const bench39b = measureBenchmark(
      "39b. 60fps resizeSingleElement (60 ticks, 12-arrow image) + rotateSingleElement (60 ticks, labeled rect) on 10k",
      1,
      5,
      () => {
        triggerUpdates39b = 0;
        let h = 2166136261;
        for (let tick = 1; tick <= 60; tick++) {
          resizeSingleElement(
            origImg39b.width + tick * 2,
            origImg39b.height + tick,
            liveImg39b,
            origImg39b,
            origMapImg39b,
            scene39b,
            "se",
          );
          h = hashNum39(h, liveImg39b.x + liveImg39b.width + liveImg39b.height);
        }
        for (let tick = 1; tick <= 60; tick++) {
          const theta = tick * 0.08;
          transformElements(
            origMapRot39b,
            "rotation",
            [liveRotRect39b],
            scene39b,
            false,
            false,
            false,
            origRotRect39b.x + origRotRect39b.width / 2 + Math.cos(theta) * 120,
            origRotRect39b.y +
              origRotRect39b.height / 2 +
              Math.sin(theta) * 120,
            origRotRect39b.x + origRotRect39b.width / 2,
            origRotRect39b.y + origRotRect39b.height / 2,
          );
          h = hashNum39(
            h,
            liveRotRect39b.angle * 1000 + liveRotTxt39b.x + liveRotTxt39b.y,
          );
        }
        last39bUpdates = triggerUpdates39b;
        transformHash39b = h;
      },
    );
    unsub39b();

    // -------------------------------------------------------------------------
    // 39c. actionClipboard: cold-Scene actionCut (locked frame) + copyText.predicate
    //      (40-el non-text & text-ending multi-select) on pre-built cold 10k Scenes
    // -------------------------------------------------------------------------
    const coldClipScenes39c = Array.from(
      { length: 60 },
      () =>
        new Scene(
          syncedEls39.map((e) => ({ ...e })),
          { skipValidation: true },
        ),
    );
    let coldClipCursor39c = 0;
    const cutLockedFrmState39c: AppState = {
      ...baseState39,
      selectedElementIds: { [lockedFrm39.id]: true },
    };
    const copyNoTextIds39c: Record<string, true> = {};
    const copyWithTextIds39c: Record<string, true> = {};
    for (let i = 0; i < 40; i++) {
      copyNoTextIds39c[padRects39[i * 20].id] = true;
      copyWithTextIds39c[padRects39[i * 20].id] = true;
    }
    copyWithTextIds39c[standaloneTexts39[10].id] = true;
    const copyNoTextState39c: AppState = {
      ...baseState39,
      selectedElementIds: copyNoTextIds39c,
    };
    const copyWithTextState39c: AppState = {
      ...baseState39,
      selectedElementIds: copyWithTextIds39c,
    };

    let clipHash39c = 0;
    const bench39c = measureBenchmark(
      "39c. actionClipboard cold 10k Scenes: 10x actionCut (locked frame) + 20x copyText.predicate (40-el multi-select)",
      1,
      5,
      () => {
        let h = 2166136261;
        for (let i = 0; i < 10; i++) {
          const coldSc =
            coldClipScenes39c[coldClipCursor39c++ % coldClipScenes39c.length];
          const coldEls = coldSc.getElementsIncludingDeleted();
          const coldApp = {
            scene: coldSc,
            state: cutLockedFrmState39c,
          } as unknown as AppClassProperties;
          const cutRes = actionCut.perform(
            coldEls,
            cutLockedFrmState39c,
            null,
            coldApp,
          );
          const pNoText = copyText.predicate!(
            coldEls,
            copyNoTextState39c,
            {} as Parameters<NonNullable<typeof copyText.predicate>>[2],
            coldApp,
          );
          const pWithText = copyText.predicate!(
            coldEls,
            copyWithTextState39c,
            {} as Parameters<NonNullable<typeof copyText.predicate>>[2],
            coldApp,
          );
          h = hashNum39(
            h,
            (cutRes === false ? 1 : 0) |
              (pNoText ? 2 : 0) |
              (pWithText ? 4 : 0),
          );
        }
        clipHash39c = h;
      },
    );

    // -------------------------------------------------------------------------
    // 39d. groups.ts (elementsAreInSameGroup 3,000x + selectGroup 30x) &
    //      App.selection.ts (getSelectionStateForElements 400x deep + 400x normal)
    // -------------------------------------------------------------------------
    const gSameSingle = "g39-same-1" as GroupId;
    const gSameOuter = "g39-same-outer" as GroupId;
    const gSameMid = "g39-same-mid" as GroupId;
    const ungroupedBatch39d = padRects39.slice(0, 40);
    const singleGroupBatch39d = Array.from({ length: 40 }, (_, i) =>
      newElement({
        type: "rectangle",
        x: i * 20,
        y: 0,
        width: 15,
        height: 15,
        groupIds: [gSameSingle],
      }),
    );
    const nestedGroupBatch39d = Array.from({ length: 40 }, (_, i) =>
      newElement({
        type: "rectangle",
        x: i * 20,
        y: 30,
        width: 15,
        height: 15,
        groupIds: [`g39-inner-${i % 4}` as GroupId, gSameMid, gSameOuter],
      }),
    );
    const mixedBatch39d = [
      ...singleGroupBatch39d.slice(0, 39),
      padRects39[100],
    ];
    const nonDelEls39 = scene39.getNonDeletedElements();
    const nonDelMap39 = scene39.getNonDeletedElementsMap();

    let groupsSelHash39d = 0;
    let last39dSameGrpMs = 0;
    let last39dSelectGrpMs = 0;
    let last39dSelStateMs = 0;
    const bench39d = measureBenchmark(
      "39d. elementsAreInSameGroup (3,000x4) + selectGroup (30x on 10k) + getSelectionStateForElements (800x on 10k)",
      1,
      5,
      () => {
        let h = 2166136261;
        const t0 = performance.now();
        for (let i = 0; i < 3000; i++) {
          const b0 = elementsAreInSameGroup(ungroupedBatch39d);
          const b1 = elementsAreInSameGroup(singleGroupBatch39d);
          const b2 = elementsAreInSameGroup(nestedGroupBatch39d);
          const b3 = elementsAreInSameGroup(mixedBatch39d);
          h = hashNum39(
            h,
            (b0 ? 1 : 0) | (b1 ? 2 : 0) | (b2 ? 4 : 0) | (b3 ? 8 : 0),
          );
        }
        const t1 = performance.now();
        for (let g = 0; g < 30; g++) {
          const res = selectGroup(alignGroupIds39[g], baseState39, nonDelEls39);
          h = hashNum39(h, Object.keys(res.selectedElementIds).length);
        }
        const t2 = performance.now();
        for (let i = 0; i < 400; i++) {
          const target = padRects39[i * 20];
          const groupedTarget = groupedEls39[i % groupedEls39.length];
          const sDeep = getSelectionStateForElements(
            [groupedTarget],
            nonDelEls39,
            baseState39,
            true,
            nonDelMap39,
            scene39,
          );
          const sNorm = getSelectionStateForElements(
            [target],
            nonDelEls39,
            baseState39,
            false,
            nonDelMap39,
            scene39,
          );
          h = hashStr39(h, sDeep.editingGroupId ?? "");
          h = hashNum39(
            h,
            (sDeep.selectedElementIds[groupedTarget.id] ? 1 : 0) |
              (sNorm.selectedElementIds[target.id] ? 2 : 0),
          );
        }
        last39dSameGrpMs = t1 - t0;
        last39dSelectGrpMs = t2 - t1;
        last39dSelStateMs = performance.now() - t2;
        groupsSelHash39d = h;
      },
    );

    // -------------------------------------------------------------------------
    // 39e. actionCanvas: 20x actionZoomToFit (repeat on unchanged 10k Scene) +
    //      10x cold-Scene actionZoomToFitSelection (40-el multi-select)
    // -------------------------------------------------------------------------
    const coldZoomScenes39e = Array.from(
      { length: 60 },
      () =>
        new Scene(
          syncedEls39.map((e) => ({ ...e })),
          { skipValidation: true },
        ),
    );
    let coldZoomCursor39e = 0;

    let zoomHash39e = 0;
    let last39eFitAllMs = 0;
    let last39eColdSelMs = 0;
    const bench39e = measureBenchmark(
      "39e. actionCanvas: 20x actionZoomToFit (10k) + 10x cold-Scene actionZoomToFitSelection (40-el multi-select)",
      1,
      5,
      () => {
        let h = 2166136261;
        const t0 = performance.now();
        for (let i = 0; i < 20; i++) {
          const res = actionZoomToFit.perform(
            elsAll39,
            baseState39,
            null,
            app39,
          );
          if (res && "appState" in res && res.appState) {
            h = hashNum39(
              h,
              (res.appState.scrollX ?? 0) +
                (res.appState.scrollY ?? 0) +
                (res.appState.zoom?.value ?? 0) * 1000,
            );
          }
        }
        const t1 = performance.now();
        for (let i = 0; i < 10; i++) {
          const coldSc =
            coldZoomScenes39e[coldZoomCursor39e++ % coldZoomScenes39e.length];
          const coldEls = coldSc.getElementsIncludingDeleted();
          const coldApp = {
            scene: coldSc,
            state: copyNoTextState39c,
            isNavigationEnabled: () => true,
            requestUnfollow: () => {},
            viewport: {
              getOffsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
            },
          } as unknown as AppClassProperties;
          const res = actionZoomToFitSelection.perform(
            coldEls,
            copyNoTextState39c,
            null,
            coldApp,
          );
          if (res && "appState" in res && res.appState) {
            h = hashNum39(
              h,
              (res.appState.scrollX ?? 0) +
                (res.appState.scrollY ?? 0) +
                (res.appState.zoom?.value ?? 0) * 1000,
            );
          }
        }
        last39eFitAllMs = t1 - t0;
        last39eColdSelMs = performance.now() - t1;
        zoomHash39e = h;
      },
    );

    // -------------------------------------------------------------------------
    // 39f. End-to-End 10k Marquee Box-Selection (20 frames) & 300-el Grouped
    //      Drag (30 frames): frame time (ms/frame) + JS heap memory (MB)
    // -------------------------------------------------------------------------
    const dragScene39f = new Scene(
      syncedEls39.map((e) => ({ ...e })),
      { skipValidation: true },
    );
    const dragEls39f = groupedEls39.map(
      (g) => dragScene39f.getElement(g.id) as NonDeletedExcalidrawElement,
    );
    const dragOrigMap39f = new Map<string, NonDeletedExcalidrawElement>(
      dragEls39f.map((el) => [el.id, { ...el }]),
    );
    const dragPds39f = {
      originalElements: dragOrigMap39f,
    } as unknown as PointerDownState;
    const marqueeSelEls39f = Array.from({ length: 20 }, (_, f) =>
      newElement({
        type: "selection",
        x: 80,
        y: 320,
        width: 180 + f * 120,
        height: 140 + f * 35,
      }),
    );

    let marqueeDragHash39f = 0;
    let last39fMarqueeMsPerFrame = 0;
    let last39fDragMsPerFrame = 0;
    let last39fMarqueeHeapDeltaMB = 0;
    let last39fDragHeapDeltaMB = 0;
    let last39fHeapUsedMB = 0;
    const bench39f = measureBenchmark(
      "39f. 10k Real Marquee Box-Selection (20 frames w/ PanelComponent) + 300-el Grouped Drag (30 frames) + Heap MB",
      1,
      5,
      () => {
        let h = 2166136261;
        const heapBeforeMarquee = process.memoryUsage().heapUsed;
        const t0 = performance.now();
        for (let f = 0; f < 20; f++) {
          const hits = getElementsWithinSelection(
            nonDelEls39,
            marqueeSelEls39f[f],
            nonDelMap39,
            true,
            "overlap",
            null,
            scene39,
          );
          const selState = getSelectionStateForElements(
            hits,
            nonDelEls39,
            baseState39,
            false,
            nonDelMap39,
            scene39,
          );
          const frameAppState: AppState = {
            ...baseState39,
            selectedElementIds: selState.selectedElementIds,
            selectedGroupIds: selState.selectedGroupIds,
            editingGroupId: selState.editingGroupId,
          };
          for (let a = 0; a < alignPanelActions.length; a++) {
            const btn = alignPanelActions[a].PanelComponent!({
              elements: elsAll39,
              appState: frameAppState,
              updateData: noopUpdate39,
              app: app39,
              renderAction: noopRender39,
              appProps: noopAppProps39,
            }) as React.ReactElement<{ disabled?: boolean; hidden?: boolean }>;
            h = hashNum39(
              h,
              (btn?.props?.disabled ? 1 : 0) | (btn?.props?.hidden ? 2 : 0),
            );
          }
          h = hashNum39(h, hits.length);
        }
        const t1 = performance.now();
        const heapAfterMarquee = process.memoryUsage().heapUsed;

        for (let f = 1; f <= 30; f++) {
          dragSelectedElements(
            dragPds39f,
            dragEls39f,
            { x: f * 3, y: f * 2 },
            dragScene39f,
            { x: 0, y: 0 },
            null,
          );
          const sameGrp = elementsAreInSameGroup(dragEls39f);
          h = hashNum39(h, dragEls39f[0].x + (sameGrp ? 1 : 0));
        }
        const t2 = performance.now();
        const heapAfterDrag = process.memoryUsage().heapUsed;

        last39fMarqueeMsPerFrame = (t1 - t0) / 20;
        last39fDragMsPerFrame = (t2 - t1) / 30;
        last39fMarqueeHeapDeltaMB =
          (heapAfterMarquee - heapBeforeMarquee) / (1024 * 1024);
        last39fDragHeapDeltaMB =
          (heapAfterDrag - heapAfterMarquee) / (1024 * 1024);
        last39fHeapUsedMB = heapAfterDrag / (1024 * 1024);
        marqueeDragHash39f = h;
      },
    );

    expect(scene39.getNonDeletedElements()).toHaveLength(10_000);
    expect(bench39a.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench39b.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench39c.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench39d.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench39e.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench39f.medianMs).toBeGreaterThanOrEqual(0);
    expect(alignDistHash39a).not.toBe(0);
    expect(transformHash39b).not.toBe(0);
    expect(clipHash39c).not.toBe(0);
    expect(groupsSelHash39d).not.toBe(0);
    expect(zoomHash39e).not.toBe(0);
    expect(marqueeDragHash39f).not.toBe(0);

    console.info(
      `[BENCH-DETAIL] Perf Shot #31 Baseline: 39a(warmPanel=${last39aWarmPanelMs.toFixed(
        2,
      )}ms, coldPred=${last39aColdPredMs.toFixed(
        2,
      )}ms, alignDistHash=${alignDistHash39a}), 39b(triggerUpdates=${last39bUpdates}, transformHash=${transformHash39b}), 39c(clipHash=${clipHash39c}), 39d(sameGrp=${last39dSameGrpMs.toFixed(
        2,
      )}ms, selectGrp=${last39dSelectGrpMs.toFixed(
        2,
      )}ms, selState=${last39dSelStateMs.toFixed(
        2,
      )}ms, groupsSelHash=${groupsSelHash39d}), 39e(fitAll=${last39eFitAllMs.toFixed(
        2,
      )}ms, coldSel=${last39eColdSelMs.toFixed(
        2,
      )}ms, zoomHash=${zoomHash39e}), 39f(marquee=${last39fMarqueeMsPerFrame.toFixed(
        2,
      )}ms/f, marqueeHeapDelta=${last39fMarqueeHeapDeltaMB.toFixed(
        2,
      )}MB, drag=${last39fDragMsPerFrame.toFixed(
        2,
      )}ms/f, dragHeapDelta=${last39fDragHeapDeltaMB.toFixed(
        2,
      )}MB, heapUsed=${last39fHeapUsedMB.toFixed(
        1,
      )}MB, marqueeDragHash=${marqueeDragHash39f})`,
    );
  }, 60_000);

  it("40. Phase-3 Shot #32 Baseline: 10k 5,000-Selected UI Per-Frame (showSelectedShapeActions + Actions/Predicates + interactiveScene), 5k Align/Distribute Grouping & Single-Element Rotation/StickyNote Batching", () => {
    const hashNum40 = (h: number, v: number): number => {
      const q = Math.round(v * 1000);
      return Math.imul(h ^ (q | 0), 16777619) >>> 0 || 1;
    };
    const hashStr40 = (h: number, s: string): number => {
      let acc = h;
      for (let i = 0; i < s.length; i++) {
        acc = Math.imul(acc ^ s.charCodeAt(i), 16777619) >>> 0 || 1;
      }
      return acc;
    };

    // Build deterministic 10,000-element canvas:
    // - indices 0..999: 1,000 children belonging to `lockedFrame40` (placed at index 9,990!)
    // - indices 1,000..4,999: 4,000 unlocked shapes (default backgroundColor: "transparent",
    //   250 groups of 10 + 1,500 ungrouped, spread over 10,000x10,000 grid)
    // - indices 5,000..9,989: 4,990 unselected shapes (including 50 children of `unlockedFrame40`)
    // - index 9,990: `lockedFrame40` (locked: true)
    // - index 9,991: `unlockedFrame40` (locked: false, with 50 children at 5,000..5,049)
    // - indices 9,992..9,999: 8 unlocked padding shapes
    const lockedFrame40 = newFrameElement({
      x: -200,
      y: -200,
      width: 3000,
      height: 1500,
      name: "Locked Frame 40",
      locked: true,
    });
    const unlockedFrame40 = newFrameElement({
      x: 4000,
      y: 4000,
      width: 1200,
      height: 800,
      name: "Unlocked Frame 40",
      locked: false,
    });

    const rawEls40: NonDeletedExcalidrawElement[] = [];
    const sel5kIds40: Record<string, true> = {};
    const sel5kWithFrameIds40: Record<string, true> = {};
    const sel5kUnlockedIds40: Record<string, true> = {};

    for (let i = 0; i < 10_000; i++) {
      if (i === 9_990) {
        rawEls40.push(lockedFrame40);
        continue;
      }
      if (i === 9_991) {
        rawEls40.push(unlockedFrame40);
        sel5kWithFrameIds40[unlockedFrame40.id] = true;
        continue;
      }
      const col = i % 100;
      const row = Math.floor(i / 100);
      const isLockedChild = i < 1_000;
      const isInSelected4k = i >= 1_000 && i < 5_000;
      const isInUnlockedFrame = i >= 5_000 && i < 5_050;
      const groupIds: GroupId[] =
        i >= 1_000 && i < 3_500
          ? [`shot32-grp-${Math.floor((i - 1_000) / 10)}` as GroupId]
          : [];
      const el = newElement({
        type: i % 3 === 0 ? "rectangle" : i % 3 === 1 ? "diamond" : "ellipse",
        x: col * 100,
        y: row * 100,
        width: 72,
        height: 44,
        backgroundColor: "transparent",
        frameId: isLockedChild
          ? lockedFrame40.id
          : isInUnlockedFrame
          ? unlockedFrame40.id
          : null,
        groupIds,
      });
      rawEls40.push(el);
      if (isLockedChild || isInSelected4k) {
        sel5kIds40[el.id] = true;
        sel5kWithFrameIds40[el.id] = true;
      }
      if (isInSelected4k || (i >= 5_050 && i < 6_050)) {
        sel5kUnlockedIds40[el.id] = true;
      }
    }

    const syncedEls40 = syncInvalidIndices(rawEls40);
    const scene40 = new Scene(syncedEls40, { skipValidation: true });
    const nonDelEls40 = scene40.getNonDeletedElements();
    const nonDelMap40 = scene40.getNonDeletedElementsMap();
    expect(nonDelEls40).toHaveLength(10_000);

    const baseState40: AppState = {
      ...getDefaultAppState(),
      width: 1400,
      height: 900,
      offsetTop: 0,
      offsetLeft: 0,
      scrollX: 0,
      scrollY: 0,
      zoom: { value: 1 as NormalizedZoomValue },
      selectedElementIds: sel5kIds40,
      selectedGroupIds: {},
      editingGroupId: null,
    };
    const app40 = {
      scene: scene40,
      state: baseState40,
    } as unknown as AppClassProperties;

    // Lightweight deterministic 2D canvas context folding coordinates into checksum
    let canvasHashAcc = 2166136261;
    let canvasStrokeCalls = 0;
    const mockCtx40 = {
      save: () => {},
      restore: () => {},
      scale: () => {},
      translate: () => {},
      rotate: () => {},
      setTransform: () => {},
      clearRect: () => {},
      beginPath: () => {},
      closePath: () => {},
      moveTo: (x: number, y: number) => {
        canvasHashAcc = hashNum40(hashNum40(canvasHashAcc, x), y);
      },
      lineTo: (x: number, y: number) => {
        canvasHashAcc = hashNum40(hashNum40(canvasHashAcc, x), y);
      },
      rect: (x: number, y: number, w: number, h: number) => {
        canvasHashAcc = hashNum40(
          hashNum40(hashNum40(hashNum40(canvasHashAcc, x), y), w),
          h,
        );
      },
      strokeRect: (x: number, y: number, w: number, h: number) => {
        canvasStrokeCalls++;
        canvasHashAcc = hashNum40(
          hashNum40(hashNum40(hashNum40(canvasHashAcc, x), y), w),
          h,
        );
      },
      fillRect: (x: number, y: number, w: number, h: number) => {
        canvasHashAcc = hashNum40(
          hashNum40(hashNum40(hashNum40(canvasHashAcc, x), y), w),
          h,
        );
      },
      arc: (x: number, y: number, r: number) => {
        canvasHashAcc = hashNum40(hashNum40(hashNum40(canvasHashAcc, x), y), r);
      },
      quadraticCurveTo: () => {},
      bezierCurveTo: () => {},
      stroke: () => {
        canvasStrokeCalls++;
      },
      fill: () => {},
      clip: () => {},
      getLineDash: () => [] as number[],
      setLineDash: () => {},
      lineWidth: 1,
      lineDashOffset: 0,
      strokeStyle: "#000",
      fillStyle: "#fff",
      globalAlpha: 1,
      lineCap: "butt",
      lineJoin: "miter",
    } as unknown as CanvasRenderingContext2D;

    const mockCanvas40 = {
      width: 1400,
      height: 900,
      getContext: () => mockCtx40,
      ownerDocument: document,
    } as unknown as HTMLCanvasElement;

    const editorInterface40: EditorInterface = {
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
    const renderConfig40: InteractiveCanvasRenderConfig = {
      remoteSelectedElementIds: new Map(),
      remotePointerViewportCoords: new Map(),
      remotePointerUserStates: new Map(),
      remotePointerUsernames: new Map(),
      remotePointerButton: new Map(),
      selectionColor: "#6965db",
      lastViewportPosition: { x: 0, y: 0 },
      renderScrollbars: false,
    };

    // Pre-build 20 pan viewport slices (viewport-culled RenderableElementsMap of ~120-200 els)
    const renderer40 = new Renderer(scene40);
    const sel5kElements40 = scene40.getSelectedElements({
      selectedElementIds: sel5kIds40,
    });
    const sel5kUnlockedEls40 = scene40.getSelectedElements({
      selectedElementIds: sel5kUnlockedIds40,
    });
    expect(sel5kElements40).toHaveLength(5_000);
    expect(sel5kUnlockedEls40).toHaveLength(5_000);

    const panFrames40a = Array.from({ length: 5 }, (_, f) => {
      const frameState: AppState = {
        ...baseState40,
        scrollX: -(f * 180),
        scrollY: -(f * 120),
        selectedElementIds: sel5kIds40,
      };
      const renderable = renderer40.getRenderableElements({
        zoom: frameState.zoom,
        offsetLeft: 0,
        offsetTop: 0,
        scrollX: frameState.scrollX,
        scrollY: frameState.scrollY,
        width: frameState.width,
        height: frameState.height,
        editingTextElement: null,
        newElement: null,
        selectedElements: sel5kElements40,
        selectedElementsAreBeingDragged: false,
        frameToHighlight: null,
      });
      return { frameState, renderable };
    });

    const panFrames40c = Array.from({ length: 20 }, (_, f) => {
      const frameState: AppState = {
        ...baseState40,
        scrollX: -(1000 + f * 160),
        scrollY: -(1000 + f * 90),
        selectedElementIds: sel5kUnlockedIds40,
      };
      const renderable = renderer40.getRenderableElements({
        zoom: frameState.zoom,
        offsetLeft: 0,
        offsetTop: 0,
        scrollX: frameState.scrollX,
        scrollY: frameState.scrollY,
        width: frameState.width,
        height: frameState.height,
        editingTextElement: null,
        newElement: null,
        selectedElements: sel5kUnlockedEls40,
        selectedElementsAreBeingDragged: false,
        frameToHighlight: null,
      });
      return { frameState, renderable };
    });

    // -------------------------------------------------------------------------
    // 40a. 10k Canvas Selecting 5,000 Elements — Full Per-Frame UI Timing
    //      (showSelectedShapeActions + SelectedShapeActions + renderInteractiveScene)
    // -------------------------------------------------------------------------
    let ui5kHash40a = 0;
    let last40aUiMsPerFrame = 0;
    let last40aShowActionsMsPerFrame = 0;
    let last40aPanelMsPerFrame = 0;
    let last40aInteractiveMsPerFrame = 0;
    let last40aHeapDeltaMB = 0;
    let last40aHeapUsedMB = 0;
    const bench40a = measureBenchmark(
      "40a. 10k Canvas Selecting 5,000 Elements: 5 UI Frames (showSelectedShapeActions + SelectedShapeActions + interactiveScene) + Heap MB",
      1,
      4,
      () => {
        let h = 2166136261;
        let renderedCount = 0;
        const renderAction = (name: ActionName) => {
          renderedCount++;
          h = hashStr40(h, name);
          return null;
        };
        let showMs = 0;
        let panelMs = 0;
        let interactiveMs = 0;
        const heapBefore = process.memoryUsage().heapUsed;
        const tStart = performance.now();

        for (let f = 0; f < panFrames40a.length; f++) {
          const { frameState, renderable } = panFrames40a[f];

          const t0 = performance.now();
          const show = showSelectedShapeActions(frameState, nonDelEls40);
          const t1 = performance.now();
          showMs += t1 - t0;
          h = hashNum40(h, show ? 1 : 0);

          if (show) {
            renderedCount = 0;
            SelectedShapeActions({
              appState: frameState,
              elementsMap: nonDelMap40,
              renderAction,
              app: app40,
            });
            h = hashNum40(h, renderedCount);
          }
          const t2 = performance.now();
          panelMs += t2 - t1;

          canvasHashAcc = 2166136261;
          canvasStrokeCalls = 0;
          renderInteractiveScene({
            app: app40,
            canvas: mockCanvas40,
            elementsMap: renderable.elementsMap,
            visibleElements: renderable.visibleElements,
            selectedElements: sel5kElements40,
            allElementsMap: nonDelMap40,
            scale: 1,
            appState: frameState,
            renderConfig: renderConfig40,
            editorInterface: editorInterface40,
            callback: () => {},
            deltaTime: 16,
          });
          const t3 = performance.now();
          interactiveMs += t3 - t2;
          h = hashNum40(hashNum40(h, canvasHashAcc), canvasStrokeCalls);
        }

        const totalMs = performance.now() - tStart;
        const heapAfter = process.memoryUsage().heapUsed;
        last40aUiMsPerFrame = totalMs / panFrames40a.length;
        last40aShowActionsMsPerFrame = showMs / panFrames40a.length;
        last40aPanelMsPerFrame = panelMs / panFrames40a.length;
        last40aInteractiveMsPerFrame = interactiveMs / panFrames40a.length;
        last40aHeapDeltaMB = (heapAfter - heapBefore) / (1024 * 1024);
        last40aHeapUsedMB = heapAfter / (1024 * 1024);
        ui5kHash40a = h;
      },
    );

    // -------------------------------------------------------------------------
    // 40b. getShapeActionPredicates: 5x Cold 10k Scenes (5,000 transparent shapes
    //      + 1 selected frame) + 20x Warm Re-Renders
    // -------------------------------------------------------------------------
    const coldScenes40b = Array.from(
      { length: 25 },
      () => new Scene(syncedEls40, { skipValidation: true }),
    );
    let coldCursor40b = 0;
    const stateWithFrame40b: AppState = {
      ...baseState40,
      selectedElementIds: sel5kWithFrameIds40,
    };
    const target5kWithFrame40b = scene40
      .getSelectedElements({
        selectedElementIds: sel5kWithFrameIds40,
        includeBoundTextElement: true,
      })
      .filter((el) => el.frameId !== lockedFrame40.id);

    const hashPredicates40 = (
      h: number,
      p: ReturnType<typeof getShapeActionPredicates>,
    ): number => {
      const bits =
        (p.hasSelection ? 1 : 0) |
        (p.showExtraActions ? 2 : 0) |
        (p.strokeColor ? 4 : 0) |
        (p.backgroundColor ? 8 : 0) |
        (p.fill ? 16 : 0) |
        (p.strokeWidth ? 32 : 0) |
        (p.freedrawMode ? 64 : 0) |
        (p.strokeStyle ? 128 : 0) |
        (p.sloppiness ? 256 : 0) |
        (p.roundness ? 512 : 0) |
        (p.arrowType ? 1024 : 0) |
        (p.arrowheads ? 2048 : 0) |
        (p.text ? 4096 : 0) |
        (p.textAlign ? 8192 : 0) |
        (p.verticalAlign ? 16384 : 0) |
        (p.opacity ? 32768 : 0) |
        (p.layers ? 65536 : 0) |
        (p.align ? 131072 : 0) |
        (p.distribute ? 262144 : 0) |
        (p.link ? 524288 : 0) |
        (p.linkSingleOnly ? 1048576 : 0) |
        (p.cropEditor ? 2097152 : 0) |
        (p.lineEditor ? 4194304 : 0);
      return hashNum40(h, bits);
    };

    let predHash40b = 0;
    let last40bColdMs = 0;
    let last40bWarmMs = 0;
    const bench40b = measureBenchmark(
      "40b. getShapeActionPredicates: 5x Cold 10k Scenes (5k transparent + frame) + 20x Warm Re-renders",
      1,
      4,
      () => {
        let h = 2166136261;
        const t0 = performance.now();
        for (let i = 0; i < 5; i++) {
          const coldSc = coldScenes40b[coldCursor40b++ % coldScenes40b.length];
          const coldMap = coldSc.getNonDeletedElementsMap();
          const coldApp = {
            scene: coldSc,
            state: stateWithFrame40b,
          } as unknown as AppClassProperties;
          const p = getShapeActionPredicates(
            stateWithFrame40b,
            target5kWithFrame40b,
            coldMap,
            coldApp,
          );
          h = hashPredicates40(h, p);
        }
        const t1 = performance.now();
        for (let i = 0; i < 20; i++) {
          const p = getShapeActionPredicates(
            stateWithFrame40b,
            target5kWithFrame40b,
            nonDelMap40,
            app40,
          );
          h = hashPredicates40(h, p);
        }
        const t2 = performance.now();
        last40bColdMs = t1 - t0;
        last40bWarmMs = t2 - t1;
        predHash40b = h;
      },
    );

    // -------------------------------------------------------------------------
    // 40c. renderInteractiveScene: 20 Pan Frames on 10k w/ 5,000 Unlocked Selected
    // -------------------------------------------------------------------------
    let interactiveHash40c = 0;
    let last40cPanMsPerFrame = 0;
    let last40cHeapDeltaMB = 0;
    const bench40c = measureBenchmark(
      "40c. renderInteractiveScene: 20 Pan Frames on 10k Canvas w/ 5,000 Unlocked Selected (multi-select bounds + viewport-culled borders)",
      1,
      5,
      () => {
        let h = 2166136261;
        const heapBefore = process.memoryUsage().heapUsed;
        const t0 = performance.now();
        for (let f = 0; f < panFrames40c.length; f++) {
          const { frameState, renderable } = panFrames40c[f];
          canvasHashAcc = 2166136261;
          canvasStrokeCalls = 0;
          renderInteractiveScene({
            app: app40,
            canvas: mockCanvas40,
            elementsMap: renderable.elementsMap,
            visibleElements: renderable.visibleElements,
            selectedElements: sel5kUnlockedEls40,
            allElementsMap: nonDelMap40,
            scale: 1,
            appState: frameState,
            renderConfig: renderConfig40,
            editorInterface: editorInterface40,
            callback: () => {},
            deltaTime: 16,
          });
          h = hashNum40(hashNum40(h, canvasHashAcc), canvasStrokeCalls);
        }
        const elapsed = performance.now() - t0;
        const heapAfter = process.memoryUsage().heapUsed;
        last40cPanMsPerFrame = elapsed / panFrames40c.length;
        last40cHeapDeltaMB = (heapAfter - heapBefore) / (1024 * 1024);
        interactiveHash40c = h;
      },
    );

    // -------------------------------------------------------------------------
    // 40d. 5,000-Element Bulk Align + Distribute (getSelectedElementsByGroup)
    // -------------------------------------------------------------------------
    const selectedGroupIds40d: Record<GroupId, boolean> = {};
    for (let g = 0; g < 250; g++) {
      selectedGroupIds40d[`shot32-grp-${g}` as GroupId] = true;
    }
    const groupAppState40d: AppState = {
      ...baseState40,
      selectedElementIds: sel5kUnlockedIds40,
      selectedGroupIds: selectedGroupIds40d,
      editingGroupId: null,
    };

    const alignScenes40d = Array.from({ length: 4 }, () => {
      const sc = new Scene(
        syncedEls40.map((e) => ({ ...e })),
        { skipValidation: true },
      );
      const map = sc.getNonDeletedElementsMap();
      const sel = sc.getSelectedElements({
        selectedElementIds: sel5kUnlockedIds40,
      });
      return { sc, map, sel };
    });
    let alignCursor40d = 0;

    let alignDist5kHash40d = 0;
    let last40dByGroupMs = 0;
    let last40dAlignDistMs = 0;
    const bench40d = measureBenchmark(
      "40d. 5,000-Element Bulk Grouping (getSelectedElementsByGroup 10x + alignElements 2x + distributeElements 2x)",
      1,
      3,
      () => {
        let h = 2166136261;
        const {
          sc: alignScene,
          map: alignMap,
          sel: alignSel,
        } = alignScenes40d[alignCursor40d++ % alignScenes40d.length];

        const t0 = performance.now();
        for (let r = 0; r < 10; r++) {
          const groups = getSelectedElementsByGroup(
            alignSel,
            alignMap,
            groupAppState40d,
          );
          h = hashNum40(h, groups.length);
          h = hashNum40(h, groups[0]?.length ?? 0);
          h = hashNum40(h, groups[groups.length - 1]?.length ?? 0);
        }
        const t1 = performance.now();
        const alignedLeft = alignElements(
          alignSel,
          { position: "start", axis: "x" },
          alignScene,
          groupAppState40d,
        );
        const alignedCenter = alignElements(
          alignSel,
          { position: "center", axis: "y" },
          alignScene,
          groupAppState40d,
        );
        const distX = distributeElements(
          alignSel,
          alignMap,
          { space: "between", axis: "x" },
          groupAppState40d,
          alignScene,
        );
        const distY = distributeElements(
          alignSel,
          alignMap,
          { space: "between", axis: "y" },
          groupAppState40d,
          alignScene,
        );
        const t2 = performance.now();
        for (let i = 0; i < alignedLeft.length; i += 50) {
          h = hashNum40(h, alignedLeft[i].x + alignedCenter[i].y);
          h = hashNum40(h, distX[i].x + distY[i].y);
        }
        last40dByGroupMs = t1 - t0;
        last40dAlignDistMs = t2 - t1;
        alignDist5kHash40d = h;
      },
    );

    // -------------------------------------------------------------------------
    // 40e. 60fps Single-Element Rotation (12 bound arrows + bound text) &
    //      Sticky-Note Resize (bound text + 6 bound arrows) triggerUpdate Batching
    // -------------------------------------------------------------------------
    const rotHost40e = newElement({
      type: "rectangle",
      x: 400,
      y: 300,
      width: 180,
      height: 100,
    });
    const rotText40e = newTextElement({
      x: 430,
      y: 335,
      text: "Rotate Host",
      containerId: rotHost40e.id,
    });
    const rotArrows40e: ExcalidrawArrowElement[] = [];
    const rotTargets40e: NonDeletedExcalidrawElement[] = [];
    for (let a = 0; a < 12; a++) {
      const target = newElement({
        type: "rectangle",
        x: 400 + Math.cos((a * Math.PI) / 6) * 350,
        y: 300 + Math.sin((a * Math.PI) / 6) * 350,
        width: 80,
        height: 50,
      });
      const arrow = newArrowElement({
        type: "arrow",
        x: 490,
        y: 350,
        width: target.x - 490,
        height: target.y - 350,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(target.x - 490, target.y - 350),
        ],
      }) as Mutable<ExcalidrawArrowElement>;
      arrow.startBinding = {
        elementId: rotHost40e.id,
        mode: "orbit",
        fixedPoint: [0.5, 0.5],
      };
      arrow.endBinding = {
        elementId: target.id,
        mode: "orbit",
        fixedPoint: [0.5, 0.5],
      };
      rotArrows40e.push(arrow);
      rotTargets40e.push(target);
      (rotHost40e as Mutable<ExcalidrawElement>).boundElements = [
        ...(rotHost40e.boundElements ?? []),
        { id: arrow.id, type: "arrow" },
      ];
      (target as Mutable<ExcalidrawElement>).boundElements = [
        { id: arrow.id, type: "arrow" },
      ];
    }
    (rotHost40e as Mutable<ExcalidrawElement>).boundElements = [
      ...(rotHost40e.boundElements ?? []),
      { id: rotText40e.id, type: "text" },
    ];

    const stickyHost40e = newStickyNoteElement({
      type: "stickynote",
      x: 1000,
      y: 300,
      width: 220,
      height: 220,
    });
    const stickyText40e = newTextElement({
      x: 1020,
      y: 320,
      text: "Sticky Note Layout Resize Perf Test",
      containerId: stickyHost40e.id,
    });
    const stickyArrows40e: ExcalidrawArrowElement[] = [];
    const stickyTargets40e: NonDeletedExcalidrawElement[] = [];
    for (let a = 0; a < 6; a++) {
      const target = newElement({
        type: "rectangle",
        x: 1000 + Math.cos((a * Math.PI) / 3) * 380,
        y: 300 + Math.sin((a * Math.PI) / 3) * 380,
        width: 80,
        height: 50,
      });
      const arrow = newArrowElement({
        type: "arrow",
        x: 1110,
        y: 410,
        width: target.x - 1110,
        height: target.y - 410,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(target.x - 1110, target.y - 410),
        ],
      }) as Mutable<ExcalidrawArrowElement>;
      arrow.startBinding = {
        elementId: stickyHost40e.id,
        mode: "orbit",
        fixedPoint: [0.5, 0.5],
      };
      arrow.endBinding = {
        elementId: target.id,
        mode: "orbit",
        fixedPoint: [0.5, 0.5],
      };
      stickyArrows40e.push(arrow);
      stickyTargets40e.push(target);
      (stickyHost40e as Mutable<ExcalidrawElement>).boundElements = [
        ...(stickyHost40e.boundElements ?? []),
        { id: arrow.id, type: "arrow" },
      ];
      (target as Mutable<ExcalidrawElement>).boundElements = [
        { id: arrow.id, type: "arrow" },
      ];
    }
    (stickyHost40e as Mutable<ExcalidrawElement>).boundElements = [
      ...(stickyHost40e.boundElements ?? []),
      { id: stickyText40e.id, type: "text" },
    ];

    const baseEls40e = syncInvalidIndices([
      rotHost40e,
      rotText40e,
      ...rotArrows40e,
      ...rotTargets40e,
      stickyHost40e,
      stickyText40e,
      ...stickyArrows40e,
      ...stickyTargets40e,
    ]);

    let singleTransformHash40e = 0;
    let last40eRotUpdates = 0;
    let last40eStickyUpdates = 0;
    const bench40e = measureBenchmark(
      "40e. 60fps Single-Element Rotation (12 bound arrows + text) & StickyNote Resize (text + 6 arrows) triggerUpdate Batching",
      1,
      4,
      () => {
        const sc = new Scene(
          baseEls40e.map((el) => ({ ...el })),
          { skipValidation: true },
        );
        let updateCount = 0;
        const unsub = sc.onUpdate(() => {
          updateCount++;
        });
        const liveRotHost = sc.getElement(
          rotHost40e.id,
        ) as NonDeletedExcalidrawElement;
        const liveRotText = sc.getElement(
          rotText40e.id,
        ) as NonDeletedExcalidrawElement;
        const liveSticky = sc.getElement(
          stickyHost40e.id,
        ) as NonDeleted<ExcalidrawStickyNoteElement>;
        const liveStickyText = sc.getElement(
          stickyText40e.id,
        ) as ExcalidrawTextElement;

        const origMap = new Map<string, NonDeletedExcalidrawElement>(
          sc.getNonDeletedElements().map((el) => [el.id, { ...el }]),
        );

        let h = 2166136261;
        for (let tick = 1; tick <= 60; tick++) {
          const theta = (tick * Math.PI) / 30;
          transformElements(
            origMap,
            "rotation",
            [liveRotHost],
            sc,
            false,
            false,
            false,
            490 + Math.cos(theta) * 200,
            350 + Math.sin(theta) * 200,
            490,
            350,
          );
          h = hashNum40(h, liveRotHost.angle + liveRotText.x + liveRotText.y);
        }
        const rotUpdates = updateCount;
        for (let a = 0; a < rotArrows40e.length; a++) {
          const arr = sc.getElement(
            rotArrows40e[a].id,
          ) as ExcalidrawArrowElement;
          h = hashNum40(h, arr.x + arr.y + arr.width + arr.height);
        }

        const stickyStartUpdates = updateCount;
        const origSticky = origMap.get(stickyHost40e.id)!;
        for (let tick = 1; tick <= 60; tick++) {
          resizeSingleElement(
            220 + tick * 2,
            220 + tick * 1.5,
            liveSticky,
            origSticky,
            origMap,
            sc,
            "se",
            {
              shouldMaintainAspectRatio: false,
              shouldResizeFromCenter: false,
            },
          );
          h = hashNum40(
            h,
            liveSticky.width +
              liveSticky.height +
              liveStickyText.fontSize +
              liveStickyText.x +
              liveStickyText.y,
          );
        }
        const stickyUpdates = updateCount - stickyStartUpdates;
        for (let a = 0; a < stickyArrows40e.length; a++) {
          const arr = sc.getElement(
            stickyArrows40e[a].id,
          ) as ExcalidrawArrowElement;
          h = hashNum40(h, arr.x + arr.y + arr.width + arr.height);
        }
        unsub();

        last40eRotUpdates = rotUpdates;
        last40eStickyUpdates = stickyUpdates;
        singleTransformHash40e = h;
      },
    );

    expect(bench40a.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench40b.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench40c.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench40d.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench40e.medianMs).toBeGreaterThanOrEqual(0);
    expect(ui5kHash40a).not.toBe(0);
    expect(predHash40b).not.toBe(0);
    expect(interactiveHash40c).not.toBe(0);
    expect(alignDist5kHash40d).not.toBe(0);
    expect(singleTransformHash40e).not.toBe(0);

    console.info(
      `[BENCH-DETAIL] Perf Shot #32 Baseline: 40a(ui5k=${last40aUiMsPerFrame.toFixed(
        2,
      )}ms/f, showActions=${last40aShowActionsMsPerFrame.toFixed(
        2,
      )}ms/f, panel=${last40aPanelMsPerFrame.toFixed(
        2,
      )}ms/f, interactive=${last40aInteractiveMsPerFrame.toFixed(
        2,
      )}ms/f, heapDelta=${last40aHeapDeltaMB.toFixed(
        2,
      )}MB, heapUsed=${last40aHeapUsedMB.toFixed(
        1,
      )}MB, ui5kHash=${ui5kHash40a}), 40b(cold5=${last40bColdMs.toFixed(
        2,
      )}ms, warm20=${last40bWarmMs.toFixed(
        2,
      )}ms, predHash=${predHash40b}), 40c(pan5k=${last40cPanMsPerFrame.toFixed(
        2,
      )}ms/f, heapDelta=${last40cHeapDeltaMB.toFixed(
        2,
      )}MB, interactiveHash=${interactiveHash40c}), 40d(byGroup10=${last40dByGroupMs.toFixed(
        2,
      )}ms, alignDist=${last40dAlignDistMs.toFixed(
        2,
      )}ms, alignDist5kHash=${alignDist5kHash40d}), 40e(rotUpdates=${last40eRotUpdates}, stickyUpdates=${last40eStickyUpdates}, singleTransformHash=${singleTransformHash40e})`,
    );
  }, 60_000);

  it("41. Phase-3 Shot #33 Baseline: Select-All (5k-10k) Off-Screen Selection Border Culling, Drag/Snap, Frame Membership & Bulk Color-Change Hotspots", () => {
    const hashNum41 = (h: number, v: number): number => {
      const q = Math.round(v * 1000);
      return Math.imul(h ^ (q | 0), 16777619) >>> 0 || 1;
    };
    const hashStr41 = (h: number, s: string): number => {
      let acc = h;
      for (let i = 0; i < s.length; i++) {
        acc = Math.imul(acc ^ s.charCodeAt(i), 16777619) >>> 0 || 1;
      }
      return acc;
    };

    // Build deterministic 10,000-element canvas spread across 10,000x10,000 scene:
    // - 5,000 selected unlocked shapes (incl. rotated rectangles every 10th item)
    // - 5,000 unselected shapes (incl. custom hex colors for ColorPicker bench)
    const rawEls41: NonDeletedExcalidrawElement[] = [];
    const sel5kIds41: Record<string, true> = {};
    const sel10kIds41: Record<string, true> = {};
    const customPaletteColors = [
      "#123456",
      "#abcdef",
      "#fedcba",
      "#42a5f5",
      "#ab47bc",
      "transparent",
      "#ffffff",
      "#1e1e1e",
    ];
    for (let i = 0; i < 10_000; i++) {
      const col = i % 100;
      const row = Math.floor(i / 100);
      const el = newElement({
        type: i % 3 === 0 ? "rectangle" : i % 3 === 1 ? "diamond" : "ellipse",
        x: col * 100,
        y: row * 100,
        width: 72,
        height: 44,
        angle: (i % 10 === 0 ? 0.35 : 0) as Radians,
        backgroundColor: customPaletteColors[i % customPaletteColors.length],
        strokeColor:
          customPaletteColors[(i + 3) % customPaletteColors.length] ===
          "transparent"
            ? "#1e1e1e"
            : customPaletteColors[(i + 3) % customPaletteColors.length],
      });
      rawEls41.push(el);
      sel10kIds41[el.id] = true;
      if (i < 5_000) {
        sel5kIds41[el.id] = true;
      }
    }
    const syncedEls41 = syncInvalidIndices(rawEls41);
    const scene41 = new Scene(syncedEls41, { skipValidation: true });
    const nonDelEls41 = scene41.getNonDeletedElements();
    const nonDelMap41 = scene41.getNonDeletedElementsMap();
    expect(nonDelEls41).toHaveLength(10_000);

    const VIEW_W = 1400;
    const VIEW_H = 900;
    const baseState41: AppState = {
      ...getDefaultAppState(),
      width: VIEW_W,
      height: VIEW_H,
      offsetTop: 0,
      offsetLeft: 0,
      scrollX: 0,
      scrollY: 0,
      zoom: { value: 1 as NormalizedZoomValue },
      objectsSnapModeEnabled: true,
      selectedElementIds: sel5kIds41,
      selectedGroupIds: {},
      editingGroupId: null,
    };
    const app41 = {
      scene: scene41,
      state: baseState41,
    } as unknown as AppClassProperties;

    // 2D canvas context tracking exact translation/rotation stack so we hash
    // every strokeRect whose bounding box actually intersects the visible [0, VIEW_W]x[0, VIEW_H] canvas.
    let visStrokeHash = 2166136261;
    let totalStrokeCalls = 0;
    let visibleStrokeCalls = 0;
    let tx = 0;
    let ty = 0;
    let curAngle = 0;
    const txStack: number[] = [];
    const tyStack: number[] = [];
    const angStack: number[] = [];
    const mockCtx41 = {
      save: () => {
        txStack.push(tx);
        tyStack.push(ty);
        angStack.push(curAngle);
      },
      restore: () => {
        tx = txStack.pop() ?? 0;
        ty = tyStack.pop() ?? 0;
        curAngle = angStack.pop() ?? 0;
      },
      scale: () => {},
      translate: (dx: number, dy: number) => {
        if (curAngle === 0) {
          tx += dx;
          ty += dy;
        } else {
          const c = Math.cos(curAngle);
          const s = Math.sin(curAngle);
          tx += dx * c - dy * s;
          ty += dx * s + dy * c;
        }
      },
      rotate: (a: number) => {
        curAngle += a;
      },
      setTransform: () => {
        tx = 0;
        ty = 0;
        curAngle = 0;
      },
      clearRect: () => {},
      beginPath: () => {},
      closePath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      rect: () => {},
      strokeRect: (x: number, y: number, w: number, h: number) => {
        totalStrokeCalls++;
        let minX: number;
        let maxX: number;
        let minY: number;
        let maxY: number;
        if (curAngle === 0) {
          minX = tx + Math.min(x, x + w);
          maxX = tx + Math.max(x, x + w);
          minY = ty + Math.min(y, y + h);
          maxY = ty + Math.max(y, y + h);
        } else {
          const c = Math.cos(curAngle);
          const s = Math.sin(curAngle);
          const corners: [number, number][] = [
            [x, y],
            [x + w, y],
            [x, y + h],
            [x + w, y + h],
          ];
          minX = Infinity;
          minY = Infinity;
          maxX = -Infinity;
          maxY = -Infinity;
          for (let k = 0; k < 4; k++) {
            const gx = tx + corners[k][0] * c - corners[k][1] * s;
            const gy = ty + corners[k][0] * s + corners[k][1] * c;
            if (gx < minX) {
              minX = gx;
            }
            if (gx > maxX) {
              maxX = gx;
            }
            if (gy < minY) {
              minY = gy;
            }
            if (gy > maxY) {
              maxY = gy;
            }
          }
        }
        // Only hash strokes that actually touch the visible canvas (with 1px stroke tolerance)
        if (
          maxX >= -1 &&
          minX <= VIEW_W + 1 &&
          maxY >= -1 &&
          minY <= VIEW_H + 1
        ) {
          visibleStrokeCalls++;
          visStrokeHash = hashNum41(
            hashNum41(hashNum41(hashNum41(visStrokeHash, minX), minY), maxX),
            maxY,
          );
        }
      },
      fillRect: () => {},
      arc: () => {},
      quadraticCurveTo: () => {},
      bezierCurveTo: () => {},
      stroke: () => {},
      fill: () => {},
      clip: () => {},
      getLineDash: () => [] as number[],
      setLineDash: () => {},
      lineWidth: 1,
      lineDashOffset: 0,
      strokeStyle: "#000",
      fillStyle: "#fff",
      globalAlpha: 1,
      lineCap: "butt",
      lineJoin: "miter",
    } as unknown as CanvasRenderingContext2D;
    const mockCanvas41 = {
      width: VIEW_W,
      height: VIEW_H,
      getContext: () => mockCtx41,
      ownerDocument: document,
    } as unknown as HTMLCanvasElement;
    const editorInterface41: EditorInterface = {
      formFactor: "desktop",
      desktopUIMode: "full",
      userAgent: { isMobileDevice: false, platform: "other" },
      isTouchScreen: false,
      canFitSidebar: true,
      isLandscape: true,
    };
    const renderConfig41: InteractiveCanvasRenderConfig = {
      remoteSelectedElementIds: new Map(),
      remotePointerViewportCoords: new Map(),
      remotePointerUserStates: new Map(),
      remotePointerUsernames: new Map(),
      remotePointerButton: new Map(),
      selectionColor: "#6965db",
      lastViewportPosition: { x: 0, y: 0 },
      renderScrollbars: false,
    };

    const renderer41 = new Renderer(scene41);
    const sel5kEls41 = scene41.getSelectedElements({
      selectedElementIds: sel5kIds41,
    });
    const panFrames41a = Array.from({ length: 20 }, (_, f) => {
      const frameState: AppState = {
        ...baseState41,
        scrollX: -(1000 + f * 180),
        scrollY: -(800 + f * 110),
        selectedElementIds: sel5kIds41,
      };
      const renderable = renderer41.getRenderableElements({
        zoom: frameState.zoom,
        offsetLeft: 0,
        offsetTop: 0,
        scrollX: frameState.scrollX,
        scrollY: frameState.scrollY,
        width: VIEW_W,
        height: VIEW_H,
        editingTextElement: null,
        newElement: null,
        selectedElements: sel5kEls41,
        selectedElementsAreBeingDragged: false,
        frameToHighlight: null,
      });
      return { frameState, renderable };
    });

    // -------------------------------------------------------------------------
    // 41a. renderInteractiveScene: 20 Pan Frames w/ 5,000 Selected on 10k
    //      (visible-canvas bit-exact checksum + totalStrokeCalls + ms/f + heap)
    // -------------------------------------------------------------------------
    let visibleStrokeHash41a = 0;
    let last41aTotalStrokes = 0;
    let last41aVisibleStrokes = 0;
    let last41aPanMsPerFrame = 0;
    let last41aHeapUsedMB = 0;
    const bench41a = measureBenchmark(
      "41a. interactiveScene: 20 Zoomed-In Pan Frames w/ 5,000 Selected on 10k (off-screen selection border culling)",
      1,
      5,
      () => {
        visStrokeHash = 2166136261;
        totalStrokeCalls = 0;
        visibleStrokeCalls = 0;
        const t0 = performance.now();
        for (let f = 0; f < panFrames41a.length; f++) {
          const { frameState, renderable } = panFrames41a[f];
          renderInteractiveScene({
            app: app41,
            canvas: mockCanvas41,
            elementsMap: renderable.elementsMap,
            visibleElements: renderable.visibleElements,
            selectedElements: sel5kEls41,
            allElementsMap: nonDelMap41,
            scale: 1,
            appState: frameState,
            renderConfig: renderConfig41,
            editorInterface: editorInterface41,
            callback: () => {},
            deltaTime: 16,
          });
        }
        last41aPanMsPerFrame = (performance.now() - t0) / panFrames41a.length;
        last41aTotalStrokes = totalStrokeCalls;
        last41aVisibleStrokes = visibleStrokeCalls;
        last41aHeapUsedMB = process.memoryUsage().heapUsed / (1024 * 1024);
        visibleStrokeHash41a = visStrokeHash;
      },
    );

    // -------------------------------------------------------------------------
    // 41b. Select-All 10k Drag Setup & 60fps Snap:
    //      getVisibleAndNonSelectedElements (20x) + snapDraggedElements
    //      (60x empty SnapCache on 10k Select-All + 20x non-empty on 5k sel)
    // -------------------------------------------------------------------------
    const snapSceneAll41b = new Scene(syncedEls41, { skipValidation: true });
    const snapAllNonDel = snapSceneAll41b.getNonDeletedElements();
    const snapAllMap = snapSceneAll41b.getNonDeletedElementsMap();
    const snapAllState: AppState = {
      ...baseState41,
      selectedElementIds: sel10kIds41,
    };
    const snapAllEls = snapSceneAll41b.getSelectedElements(snapAllState);
    const snapAllApp = {
      scene: snapSceneAll41b,
      state: snapAllState,
    } as unknown as AppClassProperties;

    const snapScene5k41b = new Scene(syncedEls41, { skipValidation: true });
    const snap5kNonDel = snapScene5k41b.getNonDeletedElements();
    const snap5kMap = snapScene5k41b.getNonDeletedElementsMap();
    const snap5kState: AppState = {
      ...baseState41,
      scrollX: -4800,
      scrollY: -4800,
      selectedElementIds: sel5kIds41,
    };
    const snap5kApp = {
      scene: snapScene5k41b,
      state: snap5kState,
    } as unknown as AppClassProperties;
    const noopKeyEvent: KeyboardModifiersObject = {
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
    };

    const snap5kSel = snapScene5k41b.getSelectedElements(snap5kState);
    const refPts5k = getReferenceSnapPoints(
      snap5kNonDel,
      snap5kSel,
      snap5kState,
      snap5kMap,
    );
    const refGaps5k = getVisibleGaps(
      snap5kNonDel,
      snap5kSel,
      snap5kState,
      snap5kMap,
    );

    let dragSnapHash41b = 0;
    let last41bVisNonSelMs = 0;
    let last41bEmptySnapMs = 0;
    let last41bPartialSnapMs = 0;
    const bench41b = measureBenchmark(
      "41b. Select-All 10k Drag/Snap: 20x getVisibleAndNonSelectedElements + 60x empty-SnapCache snapDraggedElements + 20x 5k-sel snapDraggedElements",
      1,
      5,
      () => {
        let h = 2166136261;
        const t0 = performance.now();
        for (let i = 0; i < 20; i++) {
          const vis = getVisibleAndNonSelectedElements(
            snapAllNonDel,
            snapAllEls,
            snapAllState,
            snapAllMap,
          );
          h = hashNum41(h, vis.length);
        }
        const t1 = performance.now();
        SnapCache.destroy();
        SnapCache.setVisibleGaps({ verticalGaps: [], horizontalGaps: [] });
        SnapCache.setReferenceSnapPoints([]);
        for (let tick = 0; tick < 60; tick++) {
          const offset = { x: tick * 1.4 + 0.3, y: tick * 0.7 - 0.2 };
          const res = snapDraggedElements(
            snapAllNonDel,
            offset,
            snapAllApp,
            noopKeyEvent,
            snapAllMap,
          );
          h = hashNum41(
            hashNum41(
              hashNum41(hashNum41(h, offset.x), offset.y),
              res.snapOffset.x + res.snapOffset.y,
            ),
            res.snapLines.length,
          );
        }
        const t2 = performance.now();
        SnapCache.setReferenceSnapPoints(refPts5k);
        SnapCache.setVisibleGaps(refGaps5k);
        for (let tick = 0; tick < 20; tick++) {
          const offset = { x: tick * 2.2, y: tick * 1.1 };
          const res = snapDraggedElements(
            snap5kNonDel,
            offset,
            snap5kApp,
            noopKeyEvent,
            snap5kMap,
          );
          h = hashNum41(
            hashNum41(h, res.snapOffset.x * 100 + res.snapOffset.y),
            res.snapLines.length,
          );
        }
        SnapCache.destroy();
        const t3 = performance.now();
        last41bVisNonSelMs = t1 - t0;
        last41bEmptySnapMs = t2 - t1;
        last41bPartialSnapMs = t3 - t2;
        dragSnapHash41b = h;
      },
    );

    // -------------------------------------------------------------------------
    // 41c. Select-All Frame Drop & frameAndChildrenSelectedTogether (10k scene)
    // -------------------------------------------------------------------------
    const frames41c: NonDeleted<ExcalidrawFrameElement>[] = [];
    for (let f = 0; f < 20; f++) {
      frames41c.push(
        newFrameElement({
          x: (f % 5) * 600,
          y: Math.floor(f / 5) * 600,
          width: 520,
          height: 520,
          name: `F41-${f}`,
        }),
      );
    }
    const framedEls41c: NonDeletedExcalidrawElement[] = [...frames41c];
    const framedSelAllIds41c: Record<string, true> = {};
    for (const fr of frames41c) {
      framedSelAllIds41c[fr.id] = true;
    }
    for (let i = 0; i < 5_000; i++) {
      const fIdx = i % 20;
      const fr = frames41c[fIdx];
      const child = newElement({
        type: "rectangle",
        x: fr.x + 20 + (i % 10) * 40,
        y: fr.y + 20 + (Math.floor(i / 200) % 10) * 40,
        width: 30,
        height: 24,
        frameId: fr.id,
        groupIds: i % 4 < 2 ? [`f41-grp-${Math.floor(i / 4)}` as GroupId] : [],
      });
      framedEls41c.push(child);
      framedSelAllIds41c[child.id] = true;
    }
    for (let i = framedEls41c.length; i < 10_000; i++) {
      const el = newElement({
        type: "rectangle",
        x: 4000 + (i % 50) * 50,
        y: Math.floor((i - 5020) / 50) * 50,
        width: 30,
        height: 24,
      });
      framedEls41c.push(el);
      framedSelAllIds41c[el.id] = true;
    }
    const framedScene41c = new Scene(syncInvalidIndices(framedEls41c), {
      skipValidation: true,
    });
    const framedNonDel41c = framedScene41c.getNonDeletedElements();
    const framedState41c: AppState = {
      ...baseState41,
      selectedElementIds: framedSelAllIds41c,
      selectedElementsAreBeingDragged: true,
    };
    const framedApp41c = {
      scene: framedScene41c,
      state: framedState41c,
    } as unknown as AppClassProperties;
    const framedSelEls41c = framedScene41c.getSelectedElements(framedState41c);

    let frameDropHash41c = 0;
    let last41cTogetherMs = 0;
    let last41cMembershipMs = 0;
    const bench41c = measureBenchmark(
      "41c. Select-All 10k Frame Membership: 40x unframed + 40x framed frameAndChildrenSelectedTogether + 10x updateFrameMembershipOfSelectedElements",
      1,
      4,
      () => {
        let h = 2166136261;
        const t0 = performance.now();
        for (let i = 0; i < 40; i++) {
          h = hashNum41(
            h,
            frameAndChildrenSelectedTogether(nonDelEls41) ? 1 : 0,
          );
          h = hashNum41(
            h,
            frameAndChildrenSelectedTogether(framedSelEls41c) ? 2 : 0,
          );
        }
        const t1 = performance.now();
        for (let i = 0; i < 10; i++) {
          const updated = updateFrameMembershipOfSelectedElements(
            framedNonDel41c,
            framedState41c,
            framedApp41c,
          );
          h = hashNum41(h, updated.length);
        }
        const t2 = performance.now();
        last41cTogetherMs = t1 - t0;
        last41cMembershipMs = t2 - t1;
        frameDropHash41c = h;
      },
    );

    // -------------------------------------------------------------------------
    // 41d. Select-All Bulk Color Change — stickyNote.ts
    // -------------------------------------------------------------------------
    const affected5kSet41d = new Set<string>(Object.keys(sel5kIds41));
    const stickyColors41d = [
      "#1e1e1e",
      "#ffec99",
      "transparent",
      "#fff",
      "#a5d8ff",
      "#e03131",
    ];
    const stickyPairs41d: NonDeletedExcalidrawElement[] = [];
    const stickyPrevPairs41d: NonDeletedExcalidrawElement[] = [];
    const stickyAffected41d = new Set<string>();
    for (let i = 0; i < 400; i++) {
      const note = newStickyNoteElement({
        type: "stickynote",
        x: (i % 20) * 240,
        y: Math.floor(i / 20) * 240,
        width: 200,
        height: 200,
        strokeColor: "#e03131",
        backgroundColor: "#ffec99",
      });
      const label = newTextElement({
        x: note.x + 20,
        y: note.y + 20,
        text: `Note ${i}`,
        containerId: note.id,
        strokeColor: "#1e1e1e",
      });
      (note as Mutable<ExcalidrawElement>).boundElements = [
        { id: label.id, type: "text" },
      ];
      stickyPairs41d.push(note, label);
      stickyPrevPairs41d.push(
        { ...note, strokeColor: "#1e1e1e" },
        { ...label },
      );
      stickyAffected41d.add(note.id);
    }
    const stickyPrevMap41d = arrayToMap(stickyPrevPairs41d);

    let stickyColorHash41d = 0;
    let last41dNormMs = 0;
    let last41dRelayoutZeroMs = 0;
    let last41dRelayoutUnchangedMs = 0;
    let last41dInkMs = 0;
    const bench41d = measureBenchmark(
      "41d. Bulk Color Change (stickyNote.ts): 20k normalize*Color + 20x 0-sticky relayoutStickyNotes(10k) + 15x unchanged relayout + 10x syncStickyNoteInk",
      1,
      5,
      () => {
        let h = 2166136261;
        const t0 = performance.now();
        for (let i = 0; i < 10_000; i++) {
          const c = stickyColors41d[i % stickyColors41d.length];
          h = hashNum41(
            h,
            normalizeStickyNoteStrokeColor(c).charCodeAt(1) +
              normalizeStickyNoteBackgroundColor(c).charCodeAt(1),
          );
        }
        const t1 = performance.now();
        for (let i = 0; i < 20; i++) {
          const res = relayoutStickyNotes(nonDelEls41, affected5kSet41d);
          h = hashNum41(h, res === nonDelEls41 ? 1 : 2);
        }
        const t2 = performance.now();
        for (let i = 0; i < 15; i++) {
          const res = relayoutStickyNotes(stickyPairs41d, stickyAffected41d, {
            prevElementsMap: stickyPrevMap41d,
          });
          h = hashNum41(h, res === stickyPairs41d ? 3 : 4);
        }
        const t3 = performance.now();
        for (let i = 0; i < 10; i++) {
          const synced = syncStickyNoteInk(stickyPairs41d, stickyPrevMap41d);
          h = hashNum41(h, synced[1].strokeColor.charCodeAt(1));
        }
        const t4 = performance.now();
        last41dNormMs = t1 - t0;
        last41dRelayoutZeroMs = t2 - t1;
        last41dRelayoutUnchangedMs = t3 - t2;
        last41dInkMs = t4 - t3;
        stickyColorHash41d = h;
      },
    );

    // -------------------------------------------------------------------------
    // 41e. ColorPicker: 2,000x isCustomColor + 15x getMostUsedCustomColors(10k)
    // -------------------------------------------------------------------------
    let pickerColorHash41e = 0;
    let last41eIsCustomMs = 0;
    let last41eMostUsedMs = 0;
    const bench41e = measureBenchmark(
      "41e. ColorPicker (colorPickerUtils.ts): 2,000x isCustomColor + 15x getMostUsedCustomColors on 10k",
      1,
      5,
      () => {
        let h = 2166136261;
        const t0 = performance.now();
        for (let i = 0; i < 2_000; i++) {
          const c = customPaletteColors[i % customPaletteColors.length];
          h = hashNum41(
            h,
            isCustomColor({
              color: c,
              palette: DEFAULT_ELEMENT_BACKGROUND_COLOR_PALETTE,
            })
              ? 1
              : 0,
          );
        }
        const t1 = performance.now();
        for (let i = 0; i < 15; i++) {
          const topBg = getMostUsedCustomColors(
            nonDelEls41,
            "elementBackground",
            DEFAULT_ELEMENT_BACKGROUND_COLOR_PALETTE,
          );
          const topStroke = getMostUsedCustomColors(
            nonDelEls41,
            "elementStroke",
            DEFAULT_ELEMENT_STROKE_COLOR_PALETTE,
          );
          for (const c of topBg) {
            h = hashStr41(h, c);
          }
          for (const c of topStroke) {
            h = hashStr41(h, c);
          }
        }
        const t2 = performance.now();
        last41eIsCustomMs = t1 - t0;
        last41eMostUsedMs = t2 - t1;
        pickerColorHash41e = h;
      },
    );

    expect(bench41a.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench41b.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench41c.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench41d.medianMs).toBeGreaterThanOrEqual(0);
    expect(bench41e.medianMs).toBeGreaterThanOrEqual(0);
    expect(visibleStrokeHash41a).not.toBe(0);
    expect(dragSnapHash41b).not.toBe(0);
    expect(frameDropHash41c).not.toBe(0);
    expect(stickyColorHash41d).not.toBe(0);
    expect(pickerColorHash41e).not.toBe(0);

    console.info(
      `[BENCH-DETAIL] Perf Shot #33 Baseline: 41a(pan5k=${last41aPanMsPerFrame.toFixed(
        2,
      )}ms/f, totalStrokes=${last41aTotalStrokes}, visibleStrokes=${last41aVisibleStrokes}, heapUsed=${last41aHeapUsedMB.toFixed(
        1,
      )}MB, visibleStrokeHash=${visibleStrokeHash41a}), 41b(visNonSel=${last41bVisNonSelMs.toFixed(
        2,
      )}ms, emptySnap60=${last41bEmptySnapMs.toFixed(
        2,
      )}ms, partialSnap20=${last41bPartialSnapMs.toFixed(
        2,
      )}ms, dragSnapHash=${dragSnapHash41b}), 41c(together80=${last41cTogetherMs.toFixed(
        2,
      )}ms, membership10=${last41cMembershipMs.toFixed(
        2,
      )}ms, frameDropHash=${frameDropHash41c}), 41d(norm20k=${last41dNormMs.toFixed(
        2,
      )}ms, relayoutZero20=${last41dRelayoutZeroMs.toFixed(
        2,
      )}ms, relayoutUnchanged15=${last41dRelayoutUnchangedMs.toFixed(
        2,
      )}ms, ink10=${last41dInkMs.toFixed(
        2,
      )}ms, stickyColorHash=${stickyColorHash41d}), 41e(isCustom2k=${last41eIsCustomMs.toFixed(
        2,
      )}ms, mostUsed15=${last41eMostUsedMs.toFixed(
        2,
      )}ms, pickerColorHash=${pickerColorHash41e})`,
    );
  }, 60_000);
});
