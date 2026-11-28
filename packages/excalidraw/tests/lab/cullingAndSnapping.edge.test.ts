import { DEFAULT_FONT_FAMILY, arrayToMap } from "@excalidraw/common";
import {
  LinearElementEditor,
  Scene,
  bindBindingElement,
  distributeElements,
  elementOverlapsWithFrame,
  getLockedLinearCursorAlignSize,
  getPerfectElementSize,
  isElementInViewport,
  isElementIntersectingFrame,
  newArrowElement,
  newElement,
  newFrameElement,
  newFreeDrawElement,
  newLinearElement,
  newTextElement,
  syncInvalidIndices,
  updateBoundArrow,
} from "@excalidraw/element";
import { pointFrom } from "@excalidraw/math";

import type { Mutable } from "@excalidraw/common/utility-types";

import type {
  ElementsMap,
  ExcalidrawArrowElement,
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

import type { LocalPoint, Radians } from "@excalidraw/math";

import {
  distributeHorizontally,
  distributeVertically,
} from "../../actions/actionDistribute";
import { getDefaultAppState } from "../../appState";
import { Renderer } from "../../scene/Renderer";
import {
  SnapCache,
  getReferenceSnapPoints,
  getVisibleGaps,
  snapDraggedElements,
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
  });
});
