import React from "react";
import rough from "roughjs/bin/rough";
import { vi } from "vitest";

import {
  DEFAULT_FONT_FAMILY,
  FRAME_STYLE,
  ROUNDNESS,
  THEME,
  arrayToMap,
  toBrandedType,
} from "@excalidraw/common";
import {
  LinearElementEditor,
  Scene,
  bindBindingElement,
  distributeElements,
  elementOverlapsWithFrame,
  getCommonBounds,
  getLockedLinearCursorAlignSize,
  getPerfectElementSize,
  getSelectedElements,
  hasBoundingBox,
  hitElementBoundText,
  hitElementBoundingBox,
  hitElementItself,
  isCursorInFrame,
  isElementInViewport,
  isElementIntersectingFrame,
  isFrameLikeElement,
  isIframeLikeElement,
  isTextElement,
  newArrowElement,
  newElement,
  newEmbeddableElement,
  newFrameElement,
  newFreeDrawElement,
  newIframeElement,
  newLinearElement,
  newTextElement,
  renderElement,
  syncInvalidIndices,
  updateBoundArrow,
} from "@excalidraw/element";
import { pointFrom, rangeInclusive, rangesOverlap } from "@excalidraw/math";

import type { RenderEnvironment } from "@excalidraw/element/renderEnvironment";

import type { Mutable } from "@excalidraw/common/utility-types";

import type {
  ElementsMap,
  ExcalidrawArrowElement,
  ExcalidrawElement,
  ExcalidrawEllipseElement,
  ExcalidrawFrameElement,
  ExcalidrawFreeDrawElement,
  ExcalidrawLineElement,
  ExcalidrawRectangleElement,
  ExcalidrawTextElementWithContainer,
  FontFamilyValues,
  NonDeleted,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";

import type {
  GlobalPoint,
  LineSegment,
  LocalPoint,
  Radians,
} from "@excalidraw/math";

import {
  SAVE_TO_LOCAL_STORAGE_TIMEOUT,
  STORAGE_KEYS,
} from "../../../../excalidraw-app/app_constants";
import { LocalData } from "../../../../excalidraw-app/data/LocalData";
import { Excalidraw } from "../../index";
import { actionDeselect } from "../../actions/actionDeselect";
import {
  distributeHorizontally,
  distributeVertically,
} from "../../actions/actionDistribute";
import { getDefaultAppState } from "../../appState";
import * as ReactUtils from "../../reactUtils";
import * as RendererHelpers from "../../renderer/helpers";
import * as InteractiveScene from "../../renderer/interactiveScene";
import * as StaticScene from "../../renderer/staticScene";
import { Renderer } from "../../scene/Renderer";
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

import type {
  RenderableElementsMap,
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
import type {
  AppClassProperties,
  AppState,
  ElementRenderOffsets,
  ExcalidrawProps,
  KeyboardModifiersObject,
  NormalizedZoomValue,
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
      const inViewportSpy = vi.spyOn(ElementModule, "isElementInViewport");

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
        expect(inViewportSpy).toHaveBeenCalledTimes(60);
        expect(initial.visibleElements.map((el) => el.id)).toEqual(
          rects.slice(0, 30).map((el) => el.id),
        );

        // Mutating 1 visible element while staying in view: checks ONLY that 1
        // element and reuses the exact visibleElements array reference.
        inViewportSpy.mockClear();
        scene.mutateElement(rects[5], { x: rects[5].x + 15 });
        const afterInViewMove = renderer.getRenderableElements(baseOpts);
        expect(inViewportSpy).toHaveBeenCalledTimes(1);
        expect(inViewportSpy.mock.calls[0][0]).toBe(rects[5]);
        expect(afterInViewMove.visibleElements).toBe(initial.visibleElements);

        // Moving element #5 out of the viewport: checks ONLY that 1 element
        // and removes it while preserving exact scene z-order.
        inViewportSpy.mockClear();
        scene.mutateElement(rects[5], { x: 5000 });
        const afterExit = renderer.getRenderableElements(baseOpts);
        expect(inViewportSpy).toHaveBeenCalledTimes(1);
        expect(afterExit.visibleElements).not.toBe(initial.visibleElements);
        expect(afterExit.visibleElements.map((el) => el.id)).toEqual(
          rects
            .slice(0, 30)
            .filter((el) => el.id !== rects[5].id)
            .map((el) => el.id),
        );

        // Moving element #5 back in and element #45 into view: preserves exact z-order.
        inViewportSpy.mockClear();
        scene.mutateElement(
          rects[5],
          { x: 100 },
          { informMutation: false, isDragging: true },
        );
        scene.mutateElement(rects[45], { x: 200, y: 120 });
        const afterReenter = renderer.getRenderableElements(baseOpts);
        expect(inViewportSpy).toHaveBeenCalledTimes(2);
        expect(afterReenter.visibleElements.map((el) => el.id)).toEqual([
          ...rects.slice(0, 30).map((el) => el.id),
          rects[45].id,
        ]);

        // Viewport change invalidates cache and re-evaluates all 60 elements.
        inViewportSpy.mockClear();
        renderer.getRenderableElements({
          ...baseOpts,
          scrollX: -50,
        });
        expect(inViewportSpy).toHaveBeenCalledTimes(60);

        // destroy() clears viewport visibility cache cleanly.
        renderer.destroy({} as HTMLCanvasElement);
        inViewportSpy.mockClear();
        renderer.getRenderableElements({
          ...baseOpts,
          scrollX: -50,
        });
        expect(inViewportSpy).toHaveBeenCalledTimes(60);
      } finally {
        inViewportSpy.mockRestore();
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
});
