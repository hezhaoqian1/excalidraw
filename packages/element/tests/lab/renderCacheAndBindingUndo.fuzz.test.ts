import rough from "roughjs/bin/rough";

import {
  BOUND_TEXT_PADDING,
  ROUNDNESS,
  THEME,
  arrayToMap,
  toBrandedType,
} from "@excalidraw/common";
import { pointFrom, pointRotateRads } from "@excalidraw/math";

import type { Mutable } from "@excalidraw/common/utility-types";

import type {
  RenderableElementsMap,
  StaticCanvasRenderConfig,
} from "@excalidraw/excalidraw/scene/types";

import type {
  ElementRenderOverrides,
  NormalizedZoomValue,
  PointerDownState,
  StaticCanvasAppState,
} from "@excalidraw/excalidraw/types";

import type { GlobalPoint, LocalPoint, Radians } from "@excalidraw/math";

import { Scene } from "../../src/Scene";
import {
  BindableElement,
  moveFrameArrows,
  unbindBindingElement,
  updateBoundArrow,
  updateBoundElements,
} from "../../src/binding";
import { getElementAbsoluteCoords } from "../../src/bounds";
import { isPointInElement } from "../../src/collision";
import { ElementsDelta } from "../../src/delta";
import { dragSelectedElements } from "../../src/dragElements";
import { updateElbowArrowPoints } from "../../src/elbowArrow";
import { syncInvalidIndices } from "../../src/fractionalIndex";
import { LinearElementEditor } from "../../src/linearElementEditor";
import { mutateElement, newElementWith } from "../../src/mutateElement";
import {
  newArrowElement,
  newElement,
  newFrameElement,
  newTextElement,
} from "../../src/newElement";
import { elementWithCanvasCache, renderElement } from "../../src/renderElement";
import { getRenderEnvironment } from "../../src/renderEnvironment";
import { resizeSingleElement } from "../../src/resizeElements";
import { ShapeCache } from "../../src/shape";
import { isArrowElement, isElbowArrow } from "../../src/typeChecks";
import { getCornerRadius } from "../../src/utils";

import type { ApplyToOptions } from "../../src/delta";
import type {
  ElementsMap,
  ExcalidrawArrowElement,
  ExcalidrawDiamondElement,
  ExcalidrawElbowArrowElement,
  ExcalidrawElement,
  ExcalidrawEllipseElement,
  ExcalidrawFrameElement,
  ExcalidrawRectangleElement,
  ExcalidrawTextElement,
  FixedSegment,
  NonDeleted,
  Ordered,
  OrderedExcalidrawElement,
  SceneElementsMap,
} from "../../src/types";

const TWO_PI = 2 * Math.PI;

const createMulberry32 = (initialSeed: number) => {
  let state = initialSeed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const randRange = (rand: () => number, min: number, max: number): number =>
  min + rand() * (max - min);

const assertWithContext = (condition: boolean, message: string): void => {
  if (!condition) {
    throw new Error(message);
  }
};

const deepFreeze = <T>(value: T): T => {
  if (value && typeof value === "object") {
    Object.freeze(value);
    for (const prop of Object.values(value as Record<string, unknown>)) {
      if (prop && typeof prop === "object" && !Object.isFrozen(prop)) {
        deepFreeze(prop);
      }
    }
  }
  return value;
};

const cloneSceneMap = (source: SceneElementsMap): SceneElementsMap =>
  new Map(
    Array.from(source.entries(), ([id, el]) => [
      id,
      isElbowArrow(el) && el.fixedSegments
        ? {
            ...el,
            fixedSegments: el.fixedSegments.map((seg) => ({
              ...seg,
              start: pointFrom<LocalPoint>(seg.start[0], seg.start[1]),
              end: pointFrom<LocalPoint>(seg.end[0], seg.end[1]),
            })),
          }
        : { ...el },
    ]),
  ) as SceneElementsMap;

const createStaticRenderAppState = (): StaticCanvasAppState =>
  ({
    zoom: { value: 1 as NormalizedZoomValue },
    scrollX: 0,
    scrollY: 0,
    width: 1000,
    height: 800,
    viewModeEnabled: false,
    openDialog: null,
    editingGroupId: null,
    selectedElementIds: {},
    frameToHighlight: null,
    offsetLeft: 0,
    offsetTop: 0,
    theme: THEME.LIGHT,
    shouldCacheIgnoreZoom: false,
    viewBackgroundColor: "#ffffff",
    exportScale: 1,
    selectedElementsAreBeingDragged: false,
    gridSize: 20,
    gridStep: 5,
    frameRendering: { enabled: true, clip: true, name: true, outline: true },
    currentHoveredFontFamily: null,
    hoveredElementIds: {},
    suggestedBinding: null,
    croppingElementId: null,
  } as StaticCanvasAppState);

const createStaticRenderConfig = (): StaticCanvasRenderConfig => ({
  canvasBackgroundColor: "#ffffff",
  scale: 1,
  imageCache: new Map(),
  renderGrid: false,
  renderLinks: false,
  isExporting: false,
  embedsValidationStatus: new Map(),
  elementsPendingErasure: new Set(),
  pendingFlowchartNodes: null,
  theme: THEME.LIGHT,
});

describe("Round 4: Render Cache, Binding Undo/Redo Symmetry & Analytical Collision Fuzz Suite", () => {
  afterEach(() => {
    ShapeCache.destroy();
  });

  describe("1. Complex Binding + Undo/Redo Symmetry, Squash & Transactional Immutability", () => {
    const historyApplyOpts: ApplyToOptions = {
      excludedProperties: new Set(["version", "versionNonce"]),
    };

    it("restores symmetric bindings across delete -> Undo -> Redo -> Undo for a shape bound to BOTH a simple arrow and an elbow arrow", () => {
      const rectA = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 100,
        height: 80,
        boundElements: [
          { id: "sym-simple-arrow", type: "arrow" },
          { id: "sym-elbow-arrow", type: "arrow" },
        ],
        seed: 101,
        version: 1,
        versionNonce: 101,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rectA.id = "sym-rect-a";

      const rectB = newElement({
        type: "rectangle",
        x: 320,
        y: 120,
        width: 100,
        height: 80,
        boundElements: [
          { id: "sym-simple-arrow", type: "arrow" },
          { id: "sym-elbow-arrow", type: "arrow" },
        ],
        seed: 102,
        version: 1,
        versionNonce: 102,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rectB.id = "sym-rect-b";

      const simpleArrow = newArrowElement({
        type: "arrow",
        x: 106,
        y: 40,
        width: 208,
        height: 120,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(208, 120)],
        endArrowhead: "arrow",
        elbowed: false,
        seed: 103,
        version: 1,
        versionNonce: 103,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      simpleArrow.id = "sym-simple-arrow";
      simpleArrow.startBinding = {
        elementId: rectA.id,
        fixedPoint: [1, 0.5],
        mode: "orbit",
      };
      simpleArrow.endBinding = {
        elementId: rectB.id,
        fixedPoint: [0, 0.5],
        mode: "orbit",
      };

      const elbowArrow = newArrowElement({
        type: "arrow",
        x: 106,
        y: 40,
        width: 208,
        height: 120,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(104, 0),
          pointFrom<LocalPoint>(104, 120),
          pointFrom<LocalPoint>(208, 120),
        ],
        endArrowhead: "arrow",
        elbowed: true,
        seed: 104,
        version: 1,
        versionNonce: 104,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawElbowArrowElement>>;
      elbowArrow.id = "sym-elbow-arrow";
      elbowArrow.startBinding = {
        elementId: rectA.id,
        fixedPoint: [1, 0.5],
        mode: "orbit",
      };
      elbowArrow.endBinding = {
        elementId: rectB.id,
        fixedPoint: [0, 0.5],
        mode: "orbit",
      };

      const initialScene = new Scene(
        syncInvalidIndices([rectA, rectB, simpleArrow, elbowArrow]),
      );
      const beforeMap = cloneSceneMap(
        initialScene.getElementsMapIncludingDeleted(),
      );

      // Soft-delete rectA and clear startBinding on both arrows
      const afterMap = cloneSceneMap(beforeMap);
      afterMap.set(
        rectA.id,
        newElementWith(afterMap.get(rectA.id)!, { isDeleted: true }),
      );
      afterMap.set(
        simpleArrow.id,
        newElementWith(
          afterMap.get(simpleArrow.id) as Ordered<ExcalidrawArrowElement>,
          {
            startBinding: null,
          },
        ),
      );
      afterMap.set(
        elbowArrow.id,
        newElementWith(
          afterMap.get(elbowArrow.id) as Ordered<ExcalidrawElbowArrowElement>,
          { startBinding: null },
        ),
      );

      const deleteDelta = ElementsDelta.calculate(beforeMap, afterMap);
      const undoDelta = deleteDelta.inverse();

      // Undo #1
      const [undone1, undoVisible1] = undoDelta.applyTo(
        afterMap,
        beforeMap,
        historyApplyOpts,
      );
      expect(undoVisible1).toBe(true);
      const u1RectA = undone1.get(rectA.id)!;
      const u1Simple = undone1.get(simpleArrow.id) as ExcalidrawArrowElement;
      const u1Elbow = undone1.get(elbowArrow.id) as ExcalidrawElbowArrowElement;
      expect(u1RectA.isDeleted).toBe(false);
      expect((u1RectA.boundElements ?? []).map((b) => b.id).sort()).toEqual([
        elbowArrow.id,
        simpleArrow.id,
      ]);
      expect(u1Simple.startBinding?.elementId).toBe(rectA.id);
      expect(u1Elbow.startBinding?.elementId).toBe(rectA.id);

      // Redo
      const [redone, redoVisible] = deleteDelta.applyTo(
        undone1,
        beforeMap,
        historyApplyOpts,
      );
      expect(redoVisible).toBe(true);
      expect(redone.get(rectA.id)?.isDeleted).toBe(true);
      expect(
        (redone.get(simpleArrow.id) as ExcalidrawArrowElement).startBinding,
      ).toBeNull();
      expect(
        (redone.get(elbowArrow.id) as ExcalidrawElbowArrowElement).startBinding,
      ).toBeNull();

      // Undo #2 -> bit-for-bit geometric & binding parity with Undo #1
      const [undone2, undoVisible2] = undoDelta.applyTo(
        redone,
        beforeMap,
        historyApplyOpts,
      );
      expect(undoVisible2).toBe(true);
      const u2RectA = undone2.get(rectA.id)!;
      const u2Simple = undone2.get(simpleArrow.id) as ExcalidrawArrowElement;
      const u2Elbow = undone2.get(elbowArrow.id) as ExcalidrawElbowArrowElement;

      expect(u2RectA.x).toBe(u1RectA.x);
      expect(u2RectA.y).toBe(u1RectA.y);
      expect(u2RectA.boundElements).toEqual(u1RectA.boundElements);
      expect(u2Simple.startBinding).toEqual(u1Simple.startBinding);
      expect(u2Simple.endBinding).toEqual(u1Simple.endBinding);
      expect(u2Simple.points).toEqual(u1Simple.points);
      expect(u2Elbow.startBinding).toEqual(u1Elbow.startBinding);
      expect(u2Elbow.endBinding).toEqual(u1Elbow.endBinding);
      expect(u2Elbow.points).toEqual(u1Elbow.points);
    });

    it("handles interleaved elbow fixedSegment drag -> resize Rect A -> rotate Rect B -> delete Rect B -> 4x Undo -> 4x Redo with immutable snapshots", () => {
      const rectA = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 100,
        height: 80,
        boundElements: [{ id: "inter-elbow", type: "arrow" }],
        seed: 201,
        version: 1,
        versionNonce: 201,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rectA.id = "inter-rect-a";

      const rectB = newElement({
        type: "rectangle",
        x: 340,
        y: 140,
        width: 100,
        height: 80,
        boundElements: [{ id: "inter-elbow", type: "arrow" }],
        seed: 202,
        version: 1,
        versionNonce: 202,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rectB.id = "inter-rect-b";

      const initialFixed: FixedSegment[] = deepFreeze([
        {
          index: 2,
          start: pointFrom<LocalPoint>(110, 0),
          end: pointFrom<LocalPoint>(110, 140),
        },
      ]);
      const elbow = newArrowElement({
        type: "arrow",
        x: 106,
        y: 40,
        width: 228,
        height: 140,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(110, 0),
          pointFrom<LocalPoint>(110, 140),
          pointFrom<LocalPoint>(228, 140),
        ],
        fixedSegments: initialFixed,
        endArrowhead: "arrow",
        elbowed: true,
        seed: 203,
        version: 1,
        versionNonce: 203,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawElbowArrowElement>>;
      elbow.id = "inter-elbow";
      elbow.startBinding = {
        elementId: rectA.id,
        fixedPoint: [1, 0.5],
        mode: "orbit",
      };
      elbow.endBinding = {
        elementId: rectB.id,
        fixedPoint: [0, 0.5],
        mode: "orbit",
      };

      const scene = new Scene(syncInvalidIndices([rectA, rectB, elbow]));
      const s0 = cloneSceneMap(scene.getElementsMapIncludingDeleted());

      // Step 1: Drag fixed segment 2 right by +30px
      const movedFixed: FixedSegment[] = deepFreeze([
        {
          index: 2,
          start: pointFrom<LocalPoint>(140, 0),
          end: pointFrom<LocalPoint>(140, 140),
        },
      ]);
      scene.mutateElement(elbow, { fixedSegments: movedFixed });
      const s1 = cloneSceneMap(scene.getElementsMapIncludingDeleted());
      const d1 = ElementsDelta.calculate(s0, s1);

      // Step 2: Resize Rect A
      const origA = { ...rectA };
      const origMapA = new Map(
        scene.getNonDeletedElements().map((el) => [el.id, { ...el }]),
      ) as ElementsMap;
      resizeSingleElement(150, 110, rectA, origA, origMapA, scene, "se");
      const s2 = cloneSceneMap(scene.getElementsMapIncludingDeleted());
      const d2 = ElementsDelta.calculate(s1, s2);

      // Step 3: Rotate Rect B
      scene.mutateElement(rectB, { angle: (Math.PI / 6) as Radians });
      updateBoundElements(rectB, scene);
      const s3 = cloneSceneMap(scene.getElementsMapIncludingDeleted());
      const d3 = ElementsDelta.calculate(s2, s3);

      // Step 4: Delete Rect B and unbind elbow end
      const s4 = cloneSceneMap(s3);
      s4.set(rectB.id, newElementWith(s4.get(rectB.id)!, { isDeleted: true }));
      s4.set(
        elbow.id,
        newElementWith(
          s4.get(elbow.id) as Ordered<ExcalidrawElbowArrowElement>,
          {
            endBinding: null,
          },
        ),
      );
      const d4 = ElementsDelta.calculate(s3, s4);

      // Deep-freeze all recorded delta payloads (including nested fixedSegments) to guard immutability
      const deltas = [d1, d2, d3, d4];
      for (const delta of deltas) {
        for (const entry of Object.values(delta.updated)) {
          deepFreeze(entry.deleted);
          deepFreeze(entry.inserted);
        }
      }

      const assertAllFinite = (map: SceneElementsMap, label: string) => {
        for (const el of map.values()) {
          assertWithContext(
            Number.isFinite(el.x) &&
              Number.isFinite(el.y) &&
              Number.isFinite(el.width) &&
              Number.isFinite(el.height) &&
              Number.isFinite(el.angle),
            `${label} (${el.id}): non-finite base coords`,
          );
          if (isArrowElement(el)) {
            for (const pt of el.points) {
              assertWithContext(
                Number.isFinite(pt[0]) && Number.isFinite(pt[1]),
                `${label} (${el.id}): non-finite point`,
              );
            }
          }
        }
      };

      // Undo 4x back to S0
      let cur = cloneSceneMap(s4);
      for (let i = deltas.length - 1; i >= 0; i--) {
        const [nextMap] = deltas[i]
          .inverse()
          .applyTo(cur, s0, historyApplyOpts);
        assertAllFinite(nextMap, `undo[${i}]`);
        cur = nextMap;
      }

      const finalUndoneA = cur.get(rectA.id)!;
      const finalUndoneB = cur.get(rectB.id)!;
      const finalUndoneElbow = cur.get(elbow.id) as ExcalidrawElbowArrowElement;
      expect(finalUndoneA.width).toBeCloseTo(100, 4);
      expect(finalUndoneB.isDeleted).toBe(false);
      expect(finalUndoneB.angle).toBeCloseTo(0, 5);
      expect(finalUndoneElbow.startBinding?.elementId).toBe(rectA.id);
      expect(finalUndoneElbow.endBinding?.elementId).toBe(rectB.id);
      expect(
        (finalUndoneB.boundElements ?? []).some((b) => b.id === elbow.id),
      ).toBe(true);

      // Redo 4x forward to S4
      for (let i = 0; i < deltas.length; i++) {
        const [nextMap] = deltas[i].applyTo(cur, s0, historyApplyOpts);
        assertAllFinite(nextMap, `redo[${i}]`);
        cur = nextMap;
      }

      expect(cur.get(rectB.id)?.isDeleted).toBe(true);
      expect(
        (cur.get(elbow.id) as ExcalidrawElbowArrowElement).endBinding,
      ).toBeNull();
      expect(cur.get(rectA.id)?.width).toBeCloseTo(150, 4);
    });

    it("bulk-moves 50 bound shapes + 50 bound arrows -> Undo -> Redo and reattaches every arrow endpoint without desync", () => {
      const elements: Mutable<NonDeleted<ExcalidrawElement>>[] = [];
      const shapeIds: string[] = [];
      const arrowIds: string[] = [];

      for (let i = 0; i < 50; i++) {
        const col = i % 10;
        const row = Math.floor(i / 10);
        const sx = col * 240;
        const sy = row * 160;
        const shapeId = `bulk-shape-${i}`;
        const arrowId = `bulk-arrow-${i}`;

        const shape = newElement({
          type: "rectangle",
          x: sx,
          y: sy,
          width: 80,
          height: 60,
          boundElements: [{ id: arrowId, type: "arrow" }],
          seed: 300 + i,
          version: 1,
          versionNonce: 300 + i,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        shape.id = shapeId;

        const arrow = newArrowElement({
          type: "arrow",
          x: sx + 86,
          y: sy + 30,
          width: 110,
          height: 0,
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(110, 0)],
          endArrowhead: "arrow",
          elbowed: false,
          seed: 400 + i,
          version: 1,
          versionNonce: 400 + i,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
        arrow.id = arrowId;
        arrow.startBinding = {
          elementId: shapeId,
          fixedPoint: [1, 0.5],
          mode: "orbit",
        };

        elements.push(shape, arrow);
        shapeIds.push(shapeId);
        arrowIds.push(arrowId);
      }

      const scene = new Scene(syncInvalidIndices(elements));
      const beforeMap = cloneSceneMap(scene.getElementsMapIncludingDeleted());

      // Move all 50 bound shapes (leaving arrow endpoints to be updated by updateBoundElements)
      for (const shapeId of shapeIds) {
        const s = scene.getNonDeletedElement(shapeId)!;
        scene.mutateElement(s, { x: s.x + 50, y: s.y + 35 });
        updateBoundElements(s, scene);
      }
      const afterMap = cloneSceneMap(scene.getElementsMapIncludingDeleted());

      const redoDelta = ElementsDelta.calculate(beforeMap, afterMap);
      const undoDelta = redoDelta.inverse();

      const [undoneMap, undoVisible] = undoDelta.applyTo(
        afterMap,
        beforeMap,
        historyApplyOpts,
      );
      expect(undoVisible).toBe(true);

      const [redoneMap, redoVisible] = redoDelta.applyTo(
        undoneMap,
        beforeMap,
        historyApplyOpts,
      );
      expect(redoVisible).toBe(true);

      for (let i = 0; i < 50; i++) {
        const sBefore = beforeMap.get(shapeIds[i])!;
        const sUndone = undoneMap.get(shapeIds[i])!;
        const aUndone = undoneMap.get(arrowIds[i]) as ExcalidrawArrowElement;
        const sRedone = redoneMap.get(shapeIds[i])!;
        const aRedone = redoneMap.get(arrowIds[i]) as ExcalidrawArrowElement;

        expect(sUndone.x).toBeCloseTo(sBefore.x, 4);
        expect(sUndone.y).toBeCloseTo(sBefore.y, 4);

        // Start point of every arrow must remain attached near shape right edge (within gap + 2px)
        const undoneStart =
          LinearElementEditor.getPointAtIndexGlobalCoordinates(
            aUndone,
            0,
            undoneMap,
          );
        expect(
          Math.abs(undoneStart[0] - (sUndone.x + sUndone.width)),
        ).toBeLessThan(10);
        expect(
          Math.abs(undoneStart[1] - (sUndone.y + sUndone.height / 2)),
        ).toBeLessThan(10);

        const redoneStart =
          LinearElementEditor.getPointAtIndexGlobalCoordinates(
            aRedone,
            0,
            redoneMap,
          );
        expect(sRedone.x).toBeCloseTo(sBefore.x + 50, 4);
        expect(
          Math.abs(redoneStart[0] - (sRedone.x + sRedone.width)),
        ).toBeLessThan(10);
        expect(
          Math.abs(redoneStart[1] - (sRedone.y + sRedone.height / 2)),
        ).toBeLessThan(10);
      }
    });

    it("ElementsDelta.applyTo is transactionally immutable and never mutates caller's unchanged bound arrow in place", () => {
      const rect = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 100,
        height: 80,
        boundElements: [{ id: "tx-arrow", type: "arrow" }],
        seed: 501,
        version: 1,
        versionNonce: 501,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rect.id = "tx-rect";

      const arrow = newArrowElement({
        type: "arrow",
        x: 106,
        y: 40,
        width: 150,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(150, 0)],
        endArrowhead: "arrow",
        elbowed: false,
        seed: 502,
        version: 1,
        versionNonce: 502,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arrow.id = "tx-arrow";
      arrow.startBinding = {
        elementId: rect.id,
        fixedPoint: [1, 0.5],
        mode: "orbit",
      };

      const ordered = syncInvalidIndices([rect, arrow]);
      const beforeMap = arrayToMap(ordered) as SceneElementsMap;

      // Delta moves ONLY the rectangle (arrow is NOT in delta.updated, so redrawBoundArrows will update it!)
      const movedRect = newElementWith(beforeMap.get(rect.id)!, {
        x: 80,
        y: 60,
      });
      const afterRectOnlyMap = new Map(beforeMap) as SceneElementsMap;
      afterRectOnlyMap.set(rect.id, movedRect);
      const delta = ElementsDelta.calculate(beforeMap, afterRectOnlyMap);

      // Deep-freeze caller's unchanged arrow inside callerElements!
      const callerElements = cloneSceneMap(beforeMap);
      const callerArrow = callerElements.get(
        arrow.id,
      ) as ExcalidrawArrowElement;
      const origCallerArrowX = callerArrow.x;
      const origCallerArrowY = callerArrow.y;
      deepFreeze(callerArrow);

      // applyTo MUST clone the arrow before redrawBoundArrows mutates it — never throw or mutate callerArrow!
      const [nextElements, visible] = delta.applyTo(
        callerElements,
        beforeMap,
        historyApplyOpts,
      );
      expect(visible).toBe(true);
      expect(callerArrow.x).toBe(origCallerArrowX);
      expect(callerArrow.y).toBe(origCallerArrowY);
      expect(nextElements.get(arrow.id)).not.toBe(callerArrow);
    });

    it("ElementsDelta.calculate and backward resolveConflicts handle version === 0 elements without producing negative versions", () => {
      // (a) ElementsDelta.calculate for newly added element with version === 0 (delta.ts:1216)
      const zeroVerRect = syncInvalidIndices([
        {
          ...newElement({
            type: "rectangle",
            x: 10,
            y: 20,
            width: 80,
            height: 60,
            seed: 651,
            version: 1,
            versionNonce: 651,
            created: 1,
          }),
          version: 0,
        },
      ])[0] as OrderedExcalidrawElement;

      const emptyMap = new Map() as SceneElementsMap;
      const nextMap = arrayToMap([zeroVerRect]) as SceneElementsMap;

      const delta = ElementsDelta.calculate(emptyMap, nextMap);
      const addedDelta = delta.added[zeroVerRect.id];
      expect(addedDelta).toBeDefined();
      if (addedDelta.deleted.version !== undefined) {
        expect(addedDelta.deleted.version).toBeGreaterThanOrEqual(0);
      }
      if (addedDelta.inserted.version !== undefined) {
        expect(addedDelta.inserted.version).toBeGreaterThanOrEqual(0);
      }

      const [undoneAddMap] = delta.inverse().applyTo(nextMap, emptyMap);
      const undoneZeroRect = undoneAddMap.get(zeroVerRect.id);
      expect(undoneZeroRect).toBeDefined();
      expect(undoneZeroRect!.version).toBeGreaterThanOrEqual(0);

      // (b) Backward resolveConflicts on a version === 0 container rect when its bound arrow is undone (delta.ts:1914)
      const boundRect = {
        ...newElement({
          type: "rectangle",
          x: 0,
          y: 0,
          width: 100,
          height: 80,
          boundElements: [{ id: "ver0-arrow", type: "arrow" }],
          seed: 652,
          version: 1,
          versionNonce: 652,
          created: 1,
        }),
        id: "ver0-rect",
        version: 0,
      } as Mutable<NonDeleted<ExcalidrawRectangleElement>>;

      const boundArrow = newArrowElement({
        type: "arrow",
        x: 106,
        y: 40,
        width: 120,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 0)],
        endArrowhead: "arrow",
        elbowed: false,
        seed: 653,
        version: 1,
        versionNonce: 653,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      boundArrow.id = "ver0-arrow";
      boundArrow.startBinding = {
        elementId: boundRect.id,
        fixedPoint: [1, 0.5],
        mode: "orbit",
      };

      const orderedPair = syncInvalidIndices([boundRect, boundArrow]);
      const rectOnlyBefore = arrayToMap([orderedPair[0]]) as SceneElementsMap;
      const bothAfter = arrayToMap(orderedPair) as SceneElementsMap;
      const addArrowDelta = ElementsDelta.calculate(rectOnlyBefore, bothAfter);

      // Apply inverse without excluding `version` so applyDirection === "backward" triggers resolveConflicts on ver0-rect
      const [afterUndoArrow] = addArrowDelta
        .inverse()
        .applyTo(bothAfter, rectOnlyBefore);
      const updatedRect = afterUndoArrow.get(boundRect.id);
      expect(updatedRect).toBeDefined();
      expect(updatedRect!.version).toBeGreaterThanOrEqual(0);
    });

    it("BindableElement.rebindAffected strips stale ghost arrow entries when the live arrow is no longer bound to the rect", () => {
      const rect = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 100,
        height: 80,
        boundElements: [{ id: "detached-arrow", type: "arrow" }],
        seed: 661,
        version: 1,
        versionNonce: 661,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rect.id = "rebind-rect";

      // Live arrow is NOT bound to rect anymore (startBinding = null, endBinding = null)
      const detachedArrow = newArrowElement({
        type: "arrow",
        x: 300,
        y: 300,
        width: 120,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 0)],
        endArrowhead: "arrow",
        elbowed: false,
        seed: 662,
        version: 1,
        versionNonce: 662,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      detachedArrow.id = "detached-arrow";

      const elementsMap = arrayToMap([rect, detachedArrow]) as ElementsMap;
      BindableElement.rebindAffected(elementsMap, rect, (affected, updates) => {
        Object.assign(affected, updates);
      });

      expect(
        (rect.boundElements ?? []).some((b) => b.id === detachedArrow.id),
      ).toBe(false);
    });

    it("elbowArrow.ts clears fixedSegments on { fixedSegments: null } and handles deep-frozen fixedSegments in handleSegmentRelease without mutating input", () => {
      const dummyRect = newElement({
        type: "rectangle",
        x: 600,
        y: 600,
        width: 80,
        height: 80,
        seed: 671,
        version: 1,
        versionNonce: 671,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      dummyRect.id = "release-dummy";

      // 1. mutateElement(elbowArrow, map, { fixedSegments: null }) MUST clear fixedSegments and re-route
      const twoFixed: FixedSegment[] = deepFreeze([
        {
          index: 2,
          start: pointFrom<LocalPoint>(100, 0),
          end: pointFrom<LocalPoint>(100, 120),
        },
        {
          index: 3,
          start: pointFrom<LocalPoint>(100, 120),
          end: pointFrom<LocalPoint>(200, 120),
        },
      ]);
      const clearArrow = newArrowElement({
        type: "arrow",
        x: 0,
        y: 0,
        width: 200,
        height: 220,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(100, 0),
          pointFrom<LocalPoint>(100, 120),
          pointFrom<LocalPoint>(200, 120),
          pointFrom<LocalPoint>(200, 220),
        ],
        fixedSegments: twoFixed,
        endArrowhead: "arrow",
        elbowed: true,
        seed: 672,
        version: 1,
        versionNonce: 672,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawElbowArrowElement>>;
      clearArrow.id = "elbow-clear-null";

      const scene1 = new Scene(syncInvalidIndices([dummyRect, clearArrow]));
      const map1 = scene1.getNonDeletedElementsMap();
      mutateElement(clearArrow, map1, { fixedSegments: null });
      expect(clearArrow.fixedSegments?.length ?? 0).toBe(0);

      // 1b. Also test { fixedSegments: null } with an EMPTY map and a dangling binding
      const danglingArrow = newArrowElement({
        type: "arrow",
        x: 0,
        y: 0,
        width: 200,
        height: 220,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(100, 0),
          pointFrom<LocalPoint>(100, 120),
          pointFrom<LocalPoint>(200, 120),
          pointFrom<LocalPoint>(200, 220),
        ],
        fixedSegments: twoFixed,
        endArrowhead: "arrow",
        elbowed: true,
        seed: 674,
        version: 1,
        versionNonce: 674,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawElbowArrowElement>>;
      danglingArrow.id = "elbow-clear-dangling";
      danglingArrow.startBinding = {
        elementId: "missing-deleted-target",
        fixedPoint: [1, 0.5],
        mode: "orbit",
      };

      const emptyMap: ElementsMap = new Map();
      mutateElement(danglingArrow, emptyMap, { fixedSegments: null });
      expect(danglingArrow.fixedSegments?.length ?? 0).toBe(0);
      for (const pt of danglingArrow.points) {
        expect(Number.isFinite(pt[0])).toBe(true);
        expect(Number.isFinite(pt[1])).toBe(true);
      }

      // 2. handleSegmentRelease (releasing 1 of 2 fixed segments) with deep-frozen input MUST NOT throw
      const releaseArrow = newArrowElement({
        type: "arrow",
        x: 0,
        y: 0,
        width: 200,
        height: 220,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(100, 0),
          pointFrom<LocalPoint>(100, 120),
          pointFrom<LocalPoint>(200, 120),
          pointFrom<LocalPoint>(200, 220),
        ],
        fixedSegments: twoFixed,
        endArrowhead: "arrow",
        elbowed: true,
        seed: 673,
        version: 1,
        versionNonce: 673,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawElbowArrowElement>>;
      releaseArrow.id = "elbow-release-frozen";

      const remainingFixed: FixedSegment[] = deepFreeze([
        {
          index: 3,
          start: pointFrom<LocalPoint>(100, 120),
          end: pointFrom<LocalPoint>(200, 120),
        },
      ]);
      const scene2 = new Scene(syncInvalidIndices([dummyRect, releaseArrow]));
      const map2 = scene2.getNonDeletedElementsMap();

      const releaseUpdate = updateElbowArrowPoints(releaseArrow, map2, {
        fixedSegments: remainingFixed,
      });
      expect(releaseUpdate.points?.length).toBeGreaterThanOrEqual(2);
      // Original deep-frozen input must remain untouched
      expect(remainingFixed[0].index).toBe(3);
    });
  });

  describe("2. Offscreen Canvas Cache & startArrowhead Padding Invariants (renderElement.ts)", () => {
    it("allocates identical 40px canvas padding for startArrowhead-only arrows as for endArrowhead-only arrows", () => {
      const baseOpts = {
        type: "arrow" as const,
        x: 100,
        y: 100,
        width: 120,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 0)],
        roughness: 0,
        elbowed: false,
        version: 1,
        created: 1,
      };

      const startOnly = newArrowElement({
        ...baseOpts,
        startArrowhead: "arrow",
        endArrowhead: null,
        seed: 701,
        versionNonce: 701,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      startOnly.id = "pad-start-only";

      const endOnly = newArrowElement({
        ...baseOpts,
        startArrowhead: null,
        endArrowhead: "arrow",
        seed: 702,
        versionNonce: 702,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      endOnly.id = "pad-end-only";

      const noHead = newArrowElement({
        ...baseOpts,
        startArrowhead: null,
        endArrowhead: null,
        seed: 703,
        versionNonce: 703,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      noHead.id = "pad-no-head";

      const scene = new Scene(syncInvalidIndices([startOnly, endOnly, noHead]));
      const allMap = scene.getNonDeletedElementsMap();
      const renderableMap = toBrandedType<RenderableElementsMap>(
        new Map(allMap),
      );
      const appState = createStaticRenderAppState();
      const renderConfig = createStaticRenderConfig();

      const canvas = document.createElement("canvas");
      canvas.width = 1000;
      canvas.height = 800;
      const ctx = canvas.getContext("2d")!;
      const rc = rough.canvas(canvas);

      renderElement(
        startOnly,
        renderableMap,
        allMap,
        rc,
        ctx,
        renderConfig,
        appState,
      );
      renderElement(
        endOnly,
        renderableMap,
        allMap,
        rc,
        ctx,
        renderConfig,
        appState,
      );
      renderElement(
        noHead,
        renderableMap,
        allMap,
        rc,
        ctx,
        renderConfig,
        appState,
      );

      const cachedStart = elementWithCanvasCache.get(startOnly);
      const cachedEnd = elementWithCanvasCache.get(endOnly);
      const cachedNone = elementWithCanvasCache.get(noHead);

      expect(cachedStart).toBeDefined();
      expect(cachedEnd).toBeDefined();
      expect(cachedNone).toBeDefined();

      // Repro for renderElement.ts:113 (`endArrowhead || endArrowhead` typo!):
      // startArrowhead-only MUST get the same 40px padding (canvas +40px wider/taller than 20px no-head)
      expect(cachedStart!.canvas.width).toBe(cachedEnd!.canvas.width);
      expect(cachedStart!.canvas.height).toBe(cachedEnd!.canvas.height);
      expect(cachedStart!.canvas.width).toBeGreaterThan(
        cachedNone!.canvas.width,
      );
      expect(cachedStart!.canvas.height).toBeGreaterThan(
        cachedNone!.canvas.height,
      );
    });

    it("reuses the exact cached ExcalidrawElementWithCanvas when only containingFrame.opacity changes (100 -> 50 -> 20)", () => {
      const frame = newFrameElement({
        x: 50,
        y: 50,
        width: 400,
        height: 300,
        name: "Opacity Frame",
        opacity: 100,
        seed: 711,
        version: 1,
        versionNonce: 711,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      frame.id = "opacity-frame";

      const child = newElement({
        type: "rectangle",
        x: 100,
        y: 100,
        width: 120,
        height: 80,
        frameId: frame.id,
        seed: 712,
        version: 1,
        versionNonce: 712,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      child.id = "opacity-child";

      const scene = new Scene(syncInvalidIndices([child, frame]));
      const appState = createStaticRenderAppState();
      const renderConfig = createStaticRenderConfig();

      const canvas = document.createElement("canvas");
      canvas.width = 1000;
      canvas.height = 800;
      const ctx = canvas.getContext("2d")!;
      const rc = rough.canvas(canvas);

      const renderChild = () => {
        const allMap = scene.getNonDeletedElementsMap();
        const renderableMap = toBrandedType<RenderableElementsMap>(
          new Map(allMap),
        );
        renderElement(
          child,
          renderableMap,
          allMap,
          rc,
          ctx,
          renderConfig,
          appState,
        );
        return elementWithCanvasCache.get(child);
      };

      const cachedAt100 = renderChild();
      expect(cachedAt100).toBeDefined();

      scene.mutateElement(frame, { opacity: 50 });
      const cachedAt50 = renderChild();
      expect(cachedAt50).toBe(cachedAt100);
      expect(cachedAt50?.canvas).toBe(cachedAt100?.canvas);

      scene.mutateElement(frame, { opacity: 20 });
      const cachedAt20 = renderChild();
      expect(cachedAt20).toBe(cachedAt100);
      expect(cachedAt20?.canvas).toBe(cachedAt100?.canvas);
    });

    it("exports curved bound arrows with identical translation & CTM as unbound arrows and axis-aligned label hole (unrotated, rotated, scaled, and offset)", () => {
      type Matrix2D = {
        a: number;
        b: number;
        c: number;
        d: number;
        e: number;
        f: number;
      };

      type RectRecord = {
        x: number;
        y: number;
        width: number;
        height: number;
        transform: Matrix2D;
      };

      type ClipRecord = {
        fillRule: CanvasFillRule | undefined;
        transform: Matrix2D;
      };

      type BezierRecord = {
        cp1x: number;
        cp1y: number;
        cp2x: number;
        cp2y: number;
        x: number;
        y: number;
      };

      type ExportCase = {
        points: readonly LocalPoint[];
        width: number;
        height: number;
        angle: Radians;
        scrollX: number;
        scrollY: number;
        labelPosition: number | null;
        exportScale: number;
        renderOffset: Readonly<{ x: number; y: number }> | null;
      };

      const applyMatrix = (
        m: Matrix2D,
        x: number,
        y: number,
      ): [number, number] => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];

      const captureExportRender = (
        arrow: NonDeleted<ExcalidrawArrowElement>,
        boundText: NonDeleted<ExcalidrawTextElement> | null,
        appState: StaticCanvasAppState,
        exportScale: number,
        renderOffset: Readonly<{ x: number; y: number }> | null,
      ) => {
        const elements: NonDeleted<ExcalidrawElement>[] = boundText
          ? [arrow, boundText]
          : [arrow];
        const scene = new Scene(syncInvalidIndices(elements));
        const allMap = scene.getNonDeletedElementsMap();
        const renderableMap = toBrandedType<RenderableElementsMap>(
          new Map(allMap),
        );
        const elementRenderOverrides: ElementRenderOverrides | undefined =
          renderOffset
            ? new Map([[arrow.id, { offset: renderOffset }]])
            : undefined;
        const renderConfig: StaticCanvasRenderConfig = {
          ...createStaticRenderConfig(),
          scale: exportScale,
          isExporting: true,
          elementRenderOverrides,
        };

        const canvas = getRenderEnvironment().createCanvas();
        canvas.width = 1000 * exportScale;
        canvas.height = 800 * exportScale;
        const ctx = canvas.getContext("2d")!;
        const rc = rough.canvas(canvas);

        if (exportScale !== 1) {
          ctx.scale(exportScale, exportScale);
        }

        const translateCalls: [number, number][] = [];
        const strokeMatrices: Matrix2D[] = [];
        const rectCalls: RectRecord[] = [];
        const clipCalls: ClipRecord[] = [];
        const moveCalls: [number, number][] = [];
        const bezierCalls: BezierRecord[] = [];
        const labelFillMatrices: Matrix2D[] = [];

        const snapshotMatrix = (): Matrix2D => {
          const m = ctx.getTransform();
          return { a: m.a, b: m.b, c: m.c, d: m.d, e: m.e, f: m.f };
        };

        let recordingArrow = true;

        const originalTranslate = ctx.translate.bind(ctx);
        ctx.translate = (x: number, y: number): void => {
          if (recordingArrow) {
            translateCalls.push([x, y]);
          }
          originalTranslate(x, y);
        };

        const originalRect = ctx.rect.bind(ctx);
        ctx.rect = (x: number, y: number, w: number, h: number): void => {
          if (recordingArrow) {
            rectCalls.push({
              x,
              y,
              width: w,
              height: h,
              transform: snapshotMatrix(),
            });
          }
          originalRect(x, y, w, h);
        };

        const originalClip = ctx.clip.bind(ctx);
        ctx.clip = (
          pathOrRule?: Path2D | CanvasFillRule,
          fillRule?: CanvasFillRule,
        ): void => {
          const transform = snapshotMatrix();
          if (pathOrRule === undefined) {
            if (recordingArrow) {
              clipCalls.push({ fillRule: undefined, transform });
            }
            originalClip();
          } else if (typeof pathOrRule === "string") {
            if (recordingArrow) {
              clipCalls.push({ fillRule: pathOrRule, transform });
            }
            originalClip(pathOrRule);
          } else {
            if (recordingArrow) {
              clipCalls.push({ fillRule, transform });
            }
            if (fillRule !== undefined) {
              originalClip(pathOrRule, fillRule);
            } else {
              originalClip(pathOrRule);
            }
          }
        };

        const originalMoveTo = ctx.moveTo.bind(ctx);
        ctx.moveTo = (x: number, y: number): void => {
          if (recordingArrow) {
            moveCalls.push([x, y]);
          }
          originalMoveTo(x, y);
        };

        const originalBezierCurveTo = ctx.bezierCurveTo.bind(ctx);
        ctx.bezierCurveTo = (
          cp1x: number,
          cp1y: number,
          cp2x: number,
          cp2y: number,
          x: number,
          y: number,
        ): void => {
          if (recordingArrow) {
            bezierCalls.push({ cp1x, cp1y, cp2x, cp2y, x, y });
          }
          originalBezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y);
        };

        const originalStroke = ctx.stroke.bind(ctx);
        ctx.stroke = (path?: Path2D): void => {
          if (recordingArrow) {
            strokeMatrices.push(snapshotMatrix());
          }
          if (path !== undefined) {
            originalStroke(path);
          } else {
            originalStroke();
          }
        };

        const originalFillText = ctx.fillText.bind(ctx);
        ctx.fillText = (
          text: string,
          x: number,
          y: number,
          maxWidth?: number,
        ): void => {
          if (!recordingArrow) {
            labelFillMatrices.push(snapshotMatrix());
          }
          if (maxWidth !== undefined) {
            originalFillText(text, x, y, maxWidth);
          } else {
            originalFillText(text, x, y);
          }
        };

        renderElement(
          arrow,
          renderableMap,
          allMap,
          rc,
          ctx,
          renderConfig,
          appState,
        );

        recordingArrow = false;
        if (boundText) {
          renderElement(
            boundText,
            renderableMap,
            allMap,
            rc,
            ctx,
            renderConfig,
            appState,
          );
        }

        return {
          allMap,
          translateCalls,
          strokeMatrices,
          rectCalls,
          clipCalls,
          moveCalls,
          bezierCalls,
          labelFillMatrices,
        };
      };

      const cases: readonly ExportCase[] = [
        // Unrotated U-curve (spline overshoots both width & height)
        {
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(200, 0),
            pointFrom<LocalPoint>(200, 100),
            pointFrom<LocalPoint>(0, 100),
          ],
          width: 200,
          height: 100,
          angle: 0 as Radians,
          scrollX: 37,
          scrollY: -23,
          labelPosition: null,
          exportScale: 1,
          renderOffset: null,
        },
        // Rotated U-curve (non-zero angle + spline overshoot)
        {
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(200, 0),
            pointFrom<LocalPoint>(200, 100),
            pointFrom<LocalPoint>(0, 100),
          ],
          width: 200,
          height: 100,
          angle: (Math.PI / 5) as Radians,
          scrollX: 37,
          scrollY: -23,
          labelPosition: null,
          exportScale: 1,
          renderOffset: null,
        },
        // Rotated left-opening U-curve (x1 < element.x and y1 < element.y)
        {
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(-200, 0),
            pointFrom<LocalPoint>(-200, 100),
            pointFrom<LocalPoint>(0, 100),
          ],
          width: 200,
          height: 100,
          angle: (-Math.PI / 6) as Radians,
          scrollX: -15,
          scrollY: 42,
          labelPosition: null,
          exportScale: 1,
          renderOffset: null,
        },
        // Rotated U-curve with dragged labelPosition, 2x exportScale, & offset
        {
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(200, 0),
            pointFrom<LocalPoint>(200, 100),
            pointFrom<LocalPoint>(0, 100),
          ],
          width: 200,
          height: 100,
          angle: (Math.PI / 4) as Radians,
          scrollX: 19,
          scrollY: -11,
          labelPosition: 0.25,
          exportScale: 2,
          renderOffset: { x: 13, y: -9 },
        },
      ];

      for (let i = 0; i < cases.length; i++) {
        const testCase = cases[i];
        const boundArrowId = `export-bound-arrow-${i}`;
        const plainArrowId = `export-unbound-arrow-${i}`;
        const labelId = `export-bound-label-${i}`;
        const scale = testCase.exportScale;
        const offsetX = testCase.renderOffset?.x ?? 0;
        const offsetY = testCase.renderOffset?.y ?? 0;

        const sharedOpts = {
          type: "arrow" as const,
          x: 120,
          y: 80,
          width: testCase.width,
          height: testCase.height,
          angle: testCase.angle,
          points: testCase.points,
          roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
          roughness: 0,
          startArrowhead: null,
          endArrowhead: "arrow" as const,
          elbowed: false as const,
          seed: 750 + i,
          version: 1,
          versionNonce: 750 + i,
          created: 1,
        };

        const boundArrow = newArrowElement({
          ...sharedOpts,
          boundElements: [{ id: labelId, type: "text" }],
        }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
        boundArrow.id = boundArrowId;

        const plainArrow = newArrowElement({
          ...sharedOpts,
          boundElements: null,
        }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
        plainArrow.id = plainArrowId;

        const label = newTextElement({
          x: 220,
          y: 130,
          text: "curve label",
          containerId: boundArrowId,
          labelPosition: testCase.labelPosition,
          seed: 780 + i,
          version: 1,
          versionNonce: 780 + i,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
        label.id = labelId;

        const appState: StaticCanvasAppState = {
          ...createStaticRenderAppState(),
          scrollX: testCase.scrollX,
          scrollY: testCase.scrollY,
          exportScale: scale,
        };

        const boundRender = captureExportRender(
          boundArrow,
          label,
          appState,
          scale,
          testCase.renderOffset,
        );
        const unboundRender = captureExportRender(
          plainArrow,
          null,
          appState,
          scale,
          testCase.renderOffset,
        );

        // Precondition: prove spline bounds strictly exceed element.width and
        // element.height (the exact condition where overwriting shiftX/shiftY
        // with element.width/height shifted strokes by +12.5px / +7.41px).
        const [x1, y1, x2, y2] = getElementAbsoluteCoords(
          boundArrow,
          boundRender.allMap,
        );
        expect(x2 - x1).toBeGreaterThan(boundArrow.width + 10);
        expect(y2 - y1).toBeGreaterThan(boundArrow.height + 5);

        const expectedCenterX = (x1 + x2) / 2;
        const expectedCenterY = (y1 + y2) / 2;
        const expectedCx = expectedCenterX + appState.scrollX;
        const expectedCy = expectedCenterY + appState.scrollY;
        const expectedShiftX = (x2 - x1) / 2 - (boundArrow.x - x1);
        const expectedShiftY = (y2 - y1) / 2 - (boundArrow.y - y1);

        // 1. Bound and unbound paths must apply the exact same translations:
        //    optional [offsetX, offsetY], [cx, cy], then [-shiftX, -shiftY].
        const expectedTranslates: [number, number][] = testCase.renderOffset
          ? [
              [offsetX, offsetY],
              [expectedCx, expectedCy],
              [-expectedShiftX, -expectedShiftY],
            ]
          : [
              [expectedCx, expectedCy],
              [-expectedShiftX, -expectedShiftY],
            ];
        expect(boundRender.translateCalls).toHaveLength(
          expectedTranslates.length,
        );
        expect(unboundRender.translateCalls).toHaveLength(
          expectedTranslates.length,
        );
        for (let t = 0; t < expectedTranslates.length; t++) {
          expect(boundRender.translateCalls[t][0]).toBeCloseTo(
            expectedTranslates[t][0],
            10,
          );
          expect(boundRender.translateCalls[t][1]).toBeCloseTo(
            expectedTranslates[t][1],
            10,
          );
          expect(boundRender.translateCalls[t][0]).toBeCloseTo(
            unboundRender.translateCalls[t][0],
            10,
          );
          expect(boundRender.translateCalls[t][1]).toBeCloseTo(
            unboundRender.translateCalls[t][1],
            10,
          );
        }

        // 2. Final CTM before every stroke() must match between bound and
        //    unbound arrows and map local (0, 0) onto the exact rotated start.
        expect(boundRender.strokeMatrices.length).toBeGreaterThan(0);
        expect(boundRender.strokeMatrices).toHaveLength(
          unboundRender.strokeMatrices.length,
        );

        const expectedStart = pointRotateRads(
          pointFrom<GlobalPoint>(boundArrow.x, boundArrow.y),
          pointFrom<GlobalPoint>(expectedCenterX, expectedCenterY),
          testCase.angle,
        );
        const expectedCos = Math.cos(testCase.angle) * scale;
        const expectedSin = Math.sin(testCase.angle) * scale;
        const expectedE =
          (expectedStart[0] + appState.scrollX + offsetX) * scale;
        const expectedF =
          (expectedStart[1] + appState.scrollY + offsetY) * scale;

        for (let s = 0; s < boundRender.strokeMatrices.length; s++) {
          const boundM = boundRender.strokeMatrices[s];
          const unboundM = unboundRender.strokeMatrices[s];

          expect(boundM.a).toBeCloseTo(unboundM.a, 10);
          expect(boundM.b).toBeCloseTo(unboundM.b, 10);
          expect(boundM.c).toBeCloseTo(unboundM.c, 10);
          expect(boundM.d).toBeCloseTo(unboundM.d, 10);
          expect(boundM.e).toBeCloseTo(unboundM.e, 10);
          expect(boundM.f).toBeCloseTo(unboundM.f, 10);

          expect(boundM.a).toBeCloseTo(expectedCos, 10);
          expect(boundM.b).toBeCloseTo(expectedSin, 10);
          expect(boundM.c).toBeCloseTo(-expectedSin, 10);
          expect(boundM.d).toBeCloseTo(expectedCos, 10);
          expect(boundM.e).toBeCloseTo(expectedE, 10);
          expect(boundM.f).toBeCloseTo(expectedF, 10);
        }

        // 3. Actual drawn start/end curve vertices must land on exact global
        //    binding endpoints with 0 drift.
        expect(boundRender.moveCalls.length).toBeGreaterThan(0);
        expect(boundRender.bezierCalls.length).toBeGreaterThanOrEqual(3);
        const firstM = boundRender.strokeMatrices[0];
        const [drawnStartX, drawnStartY] = applyMatrix(
          firstM,
          boundRender.moveCalls[0][0],
          boundRender.moveCalls[0][1],
        );
        const [drawnEndX, drawnEndY] = applyMatrix(
          firstM,
          boundRender.bezierCalls[2].x,
          boundRender.bezierCalls[2].y,
        );
        const globalStart = LinearElementEditor.getPointGlobalCoordinates(
          boundArrow,
          boundArrow.points[0],
          boundRender.allMap,
        );
        const globalEnd = LinearElementEditor.getPointGlobalCoordinates(
          boundArrow,
          boundArrow.points[3],
          boundRender.allMap,
        );
        expect(drawnStartX).toBeCloseTo(
          (globalStart[0] + appState.scrollX + offsetX) * scale,
          10,
        );
        expect(drawnStartY).toBeCloseTo(
          (globalStart[1] + appState.scrollY + offsetY) * scale,
          10,
        );
        expect(drawnEndX).toBeCloseTo(
          (globalEnd[0] + appState.scrollX + offsetX) * scale,
          10,
        );
        expect(drawnEndY).toBeCloseTo(
          (globalEnd[1] + appState.scrollY + offsetY) * scale,
          10,
        );

        // 4. Even-odd clip hole must stay axis-aligned in scene space
        //    (before rotate(element.angle)), outer clip must enclose both the
        //    rotated arrow bounds and the hole, and the hole must align with
        //    both the rendered curve and the exported bound label.
        expect(boundRender.clipCalls).toHaveLength(1);
        expect(boundRender.clipCalls[0].fillRule).toBe("evenodd");
        const clipTransform = boundRender.clipCalls[0].transform;
        expect(clipTransform.a).toBeCloseTo(scale, 10);
        expect(clipTransform.b).toBeCloseTo(0, 10);
        expect(clipTransform.c).toBeCloseTo(0, 10);
        expect(clipTransform.d).toBeCloseTo(scale, 10);
        expect(clipTransform.e).toBeCloseTo((expectedCx + offsetX) * scale, 10);
        expect(clipTransform.f).toBeCloseTo((expectedCy + offsetY) * scale, 10);

        expect(boundRender.rectCalls).toHaveLength(2);
        const [outerRect, holeRect] = boundRender.rectCalls;
        const [, , , , boundTextCx, boundTextCy] = getElementAbsoluteCoords(
          label,
          boundRender.allMap,
        );
        const pad = BOUND_TEXT_PADDING;
        const holeCanvasX =
          holeRect.transform.a * holeRect.x + holeRect.transform.e;
        const holeCanvasY =
          holeRect.transform.d * holeRect.y + holeRect.transform.f;
        const holeCanvasW = holeRect.transform.a * holeRect.width;
        const holeCanvasH = holeRect.transform.d * holeRect.height;
        const holeOriginX = boundTextCx - label.width / 2 - pad;
        const holeOriginY = boundTextCy - label.height / 2 - pad;
        const expectedHoleX =
          (holeOriginX + appState.scrollX + offsetX) * scale;
        const expectedHoleY =
          (holeOriginY + appState.scrollY + offsetY) * scale;
        expect(holeCanvasX).toBeCloseTo(expectedHoleX, 10);
        expect(holeCanvasY).toBeCloseTo(expectedHoleY, 10);
        expect(holeCanvasW).toBeCloseTo((label.width + pad * 2) * scale, 10);
        expect(holeCanvasH).toBeCloseTo((label.height + pad * 2) * scale, 10);

        // Outer even-odd rect must be centered at (0, 0) in clip space and
        // strictly enclose all 4 rotated arrow bbox corners and the hole rect.
        expect(outerRect.width).toBeCloseTo(outerRect.height, 10);
        expect(outerRect.x).toBeCloseTo(-outerRect.width / 2, 10);
        expect(outerRect.y).toBeCloseTo(-outerRect.height / 2, 10);
        const outerMinX =
          outerRect.transform.a * outerRect.x + outerRect.transform.e;
        const outerMinY =
          outerRect.transform.d * outerRect.y + outerRect.transform.f;
        const outerMaxX = outerMinX + outerRect.transform.a * outerRect.width;
        const outerMaxY = outerMinY + outerRect.transform.d * outerRect.height;
        const corners: readonly [number, number][] = [
          [x1, y1],
          [x2, y1],
          [x2, y2],
          [x1, y2],
        ];
        for (const [cornerX, cornerY] of corners) {
          const rotated = pointRotateRads(
            pointFrom<GlobalPoint>(cornerX, cornerY),
            pointFrom<GlobalPoint>(expectedCenterX, expectedCenterY),
            testCase.angle,
          );
          const rx = (rotated[0] + appState.scrollX + offsetX) * scale;
          const ry = (rotated[1] + appState.scrollY + offsetY) * scale;
          expect(rx).toBeGreaterThan(outerMinX);
          expect(rx).toBeLessThan(outerMaxX);
          expect(ry).toBeGreaterThan(outerMinY);
          expect(ry).toBeLessThan(outerMaxY);
        }
        expect(holeCanvasX).toBeGreaterThan(outerMinX);
        expect(holeCanvasX + holeCanvasW).toBeLessThan(outerMaxX);
        expect(holeCanvasY).toBeGreaterThan(outerMinY);
        expect(holeCanvasY + holeCanvasH).toBeLessThan(outerMaxY);

        const holeCenterX = holeCanvasX + holeCanvasW / 2;
        const holeCenterY = holeCanvasY + holeCanvasH / 2;
        if (testCase.labelPosition === null) {
          // Derive curve midpoint directly from the rendered middle Bezier op
          // (no hardcoded control-point assumptions).
          const seg0 = boundRender.bezierCalls[0];
          const seg1 = boundRender.bezierCalls[1];
          const midLocalX =
            (seg0.x + 3 * seg1.cp1x + 3 * seg1.cp2x + seg1.x) / 8;
          const midLocalY =
            (seg0.y + 3 * seg1.cp1y + 3 * seg1.cp2y + seg1.y) / 8;
          const [strokeMidX, strokeMidY] = applyMatrix(
            firstM,
            midLocalX,
            midLocalY,
          );
          expect(Math.abs(strokeMidX - holeCenterX)).toBeLessThan(0.05 * scale);
          expect(Math.abs(strokeMidY - holeCenterY)).toBeLessThan(0.05 * scale);
        } else {
          const pathPoint = LinearElementEditor.getPointAtPathParameter(
            boundArrow,
            testCase.labelPosition,
            boundRender.allMap,
          );
          expect(pathPoint).not.toBeNull();
          const defaultMid = LinearElementEditor.getBoundTextElementCenter(
            boundArrow,
            boundRender.allMap,
          );
          expect(
            Math.hypot(
              pathPoint![0] - defaultMid[0],
              pathPoint![1] - defaultMid[1],
            ),
          ).toBeGreaterThan(10);
          expect(holeCenterX).toBeCloseTo(
            (pathPoint![0] + appState.scrollX + offsetX) * scale,
            10,
          );
          expect(holeCenterY).toBeCloseTo(
            (pathPoint![1] + appState.scrollY + offsetY) * scale,
            10,
          );
        }

        // 5. Exported bound text element itself must render centered inside the
        //    arrow's clip hole with exact BOUND_TEXT_PADDING inset.
        expect(boundRender.labelFillMatrices).toHaveLength(1);
        const labelM = boundRender.labelFillMatrices[0];
        expect(labelM.a).toBeCloseTo(scale, 10);
        expect(labelM.b).toBeCloseTo(0, 10);
        expect(labelM.c).toBeCloseTo(0, 10);
        expect(labelM.d).toBeCloseTo(scale, 10);
        expect(labelM.e).toBeCloseTo(holeCanvasX + pad * scale, 10);
        expect(labelM.f).toBeCloseTo(holeCanvasY + pad * scale, 10);

        // Unbound arrow must NOT cut any clip hole
        expect(unboundRender.clipCalls).toHaveLength(0);
        expect(unboundRender.rectCalls).toHaveLength(0);
      }
    });

    it("invalidates ShapeCache and elementWithCanvasCache on canvasBackgroundColor changes/undo only for outline & cardinality-zero arrowheads (matching export)", () => {
      ShapeCache.destroy();
      const env = getRenderEnvironment();
      const sceneCanvas = env.createCanvas();
      sceneCanvas.width = 1000;
      sceneCanvas.height = 800;
      const ctx = sceneCanvas.getContext("2d")!;
      const rc = rough.canvas(sceneCanvas);

      const outlineArrowheads = [
        "circle_outline",
        "triangle_outline",
        "diamond_outline",
        "cardinality_zero_or_one",
        "cardinality_zero_or_many",
      ] as const;

      const makeArrow = (
        id: string,
        startArrowhead: ExcalidrawArrowElement["startArrowhead"],
        endArrowhead: ExcalidrawArrowElement["endArrowhead"],
        y: number,
      ) => {
        const arrow = newArrowElement({
          type: "arrow",
          x: 50,
          y,
          width: 140,
          height: 0,
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(140, 0)],
          startArrowhead,
          endArrowhead,
          elbowed: false,
          seed: 950 + y,
          version: 1,
          versionNonce: 950 + y,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
        arrow.id = id;
        return arrow;
      };

      const endOutlineArrows = outlineArrowheads.map((head, idx) =>
        makeArrow(`end-${head}`, null, head, 60 + idx * 40),
      );
      const startOutlineArrow = makeArrow(
        "start-circle-outline",
        "circle_outline",
        null,
        300,
      );
      const solidArrow = makeArrow("solid-arrow", "circle", "arrow", 360);
      const plainRect = newElement({
        type: "rectangle",
        x: 50,
        y: 420,
        width: 120,
        height: 60,
        seed: 999,
        version: 1,
        versionNonce: 999,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      plainRect.id = "plain-rect-bg-invariant";

      const allElements = [
        ...endOutlineArrows,
        startOutlineArrow,
        solidArrow,
        plainRect,
      ];
      const scene = new Scene(syncInvalidIndices(allElements));
      const allMap = scene.getNonDeletedElementsMap();
      const renderableMap = toBrandedType<RenderableElementsMap>(
        new Map(allMap),
      );

      const getArrowheadFills = (
        shapes: readonly { options?: { fill?: string } }[],
      ) =>
        shapes
          .slice(1)
          .map((s) => s.options?.fill)
          .filter((f): f is string => Boolean(f));

      const renderAll = (
        canvasBackgroundColor: string,
        theme: StaticCanvasAppState["theme"] = THEME.LIGHT,
      ) => {
        const appState: StaticCanvasAppState = {
          ...createStaticRenderAppState(),
          theme,
          viewBackgroundColor: canvasBackgroundColor,
        };
        const renderConfig: StaticCanvasRenderConfig = {
          ...createStaticRenderConfig(),
          theme,
          canvasBackgroundColor,
          renderEnvironment: env,
        };
        for (const el of allElements) {
          renderElement(
            el,
            renderableMap,
            allMap,
            rc,
            ctx,
            renderConfig,
            appState,
          );
        }
        return renderConfig;
      };

      // 1. Pre-warming geometry with renderConfig=null (defaults to #ffffff) MUST NOT
      //    poison subsequent live canvas rendering on a #123456 background.
      for (const arrow of [...endOutlineArrows, startOutlineArrow]) {
        ShapeCache.generateElementShape(arrow, null);
      }

      const cfgA = renderAll("#123456");

      for (const arrow of [...endOutlineArrows, startOutlineArrow]) {
        const liveShapes = ShapeCache.get(arrow, THEME.LIGHT, "#123456");
        const liveCanvas = elementWithCanvasCache.get(arrow);
        expect(liveShapes).toBeDefined();
        expect(liveCanvas).toBeDefined();
        const exportShapes = ShapeCache.generateElementShape(arrow, {
          ...cfgA,
          isExporting: true,
        });
        expect(getArrowheadFills(liveShapes!)).toEqual(
          getArrowheadFills(exportShapes),
        );
        expect(getArrowheadFills(liveShapes!)).toContain("#123456");

        // Exporting (isExporting: true) & geometry lookup (renderConfig: null)
        // MUST preserve both ShapeCache and elementWithCanvasCache for live canvas!
        expect(ShapeCache.get(arrow, null)).toBe(liveShapes);
        expect(ShapeCache.generateElementShape(arrow, null)).toBe(liveShapes);
        expect(elementWithCanvasCache.get(arrow)).toBe(liveCanvas);
        expect(elementWithCanvasCache.get(arrow)?.canvasBackgroundColor).toBe(
          "#123456",
        );
      }

      const solidCanvasBefore = elementWithCanvasCache.get(solidArrow);
      const solidShapeBefore = ShapeCache.get(
        solidArrow,
        THEME.LIGHT,
        "#123456",
      );
      const rectCanvasBefore = elementWithCanvasCache.get(plainRect);
      const rectShapeBefore = ShapeCache.get(plainRect, THEME.LIGHT, "#123456");
      const outlineCanvasesA = new Map(
        [...endOutlineArrows, startOutlineArrow].map((el) => [
          el.id,
          elementWithCanvasCache.get(el),
        ]),
      );

      // 2. Change canvasBackgroundColor to #ffe8cc -> outline arrowheads MUST regenerate
      //    both ShapeCache & elementWithCanvasCache; solid arrow & rect MUST reuse caches!
      const cfgB = renderAll("#ffe8cc");

      for (const arrow of [...endOutlineArrows, startOutlineArrow]) {
        const cachedCanvasB = elementWithCanvasCache.get(arrow);
        expect(cachedCanvasB).toBeDefined();
        expect(cachedCanvasB).not.toBe(outlineCanvasesA.get(arrow.id));
        expect(cachedCanvasB!.canvasBackgroundColor).toBe("#ffe8cc");

        const liveShapesB = ShapeCache.get(arrow, THEME.LIGHT, "#ffe8cc");
        expect(liveShapesB).toBeDefined();
        const exportShapesB = ShapeCache.generateElementShape(arrow, {
          ...cfgB,
          isExporting: true,
        });
        expect(getArrowheadFills(liveShapesB!)).toEqual(
          getArrowheadFills(exportShapesB),
        );
        expect(getArrowheadFills(liveShapesB!)).toContain("#ffe8cc");
      }

      expect(elementWithCanvasCache.get(solidArrow)).toBe(solidCanvasBefore);
      expect(ShapeCache.get(solidArrow, THEME.LIGHT, "#ffe8cc")).toBe(
        solidShapeBefore,
      );
      expect(elementWithCanvasCache.get(plainRect)).toBe(rectCanvasBefore);
      expect(ShapeCache.get(plainRect, THEME.LIGHT, "#ffe8cc")).toBe(
        rectShapeBefore,
      );

      // 3. Undo viewBackgroundColor back to #123456 -> live canvas & export MUST re-align
      renderAll("#123456");
      for (const arrow of [...endOutlineArrows, startOutlineArrow]) {
        const liveShapesUndo = ShapeCache.get(arrow, THEME.LIGHT, "#123456");
        expect(liveShapesUndo).toBeDefined();
        expect(getArrowheadFills(liveShapesUndo!)).toContain("#123456");
        expect(elementWithCanvasCache.get(arrow)?.canvasBackgroundColor).toBe(
          "#123456",
        );
      }

      // 4. Dark mode background color change also invalidates outline arrowheads cleanly
      const cfgDark1 = renderAll("#ffffff", THEME.DARK);
      const darkShape1 = ShapeCache.get(
        endOutlineArrows[0],
        THEME.DARK,
        "#ffffff",
      );
      const darkCanvas1 = elementWithCanvasCache.get(endOutlineArrows[0]);
      const cfgDark2 = renderAll("#ffe8cc", THEME.DARK);
      const darkShape2 = ShapeCache.get(
        endOutlineArrows[0],
        THEME.DARK,
        "#ffe8cc",
      );
      const darkCanvas2 = elementWithCanvasCache.get(endOutlineArrows[0]);

      expect(darkShape2).not.toBe(darkShape1);
      expect(darkCanvas2).not.toBe(darkCanvas1);
      expect(getArrowheadFills(darkShape1!)).toEqual(
        getArrowheadFills(
          ShapeCache.generateElementShape(endOutlineArrows[0], {
            ...cfgDark1,
            isExporting: true,
          }),
        ),
      );
      expect(getArrowheadFills(darkShape2!)).toEqual(
        getArrowheadFills(
          ShapeCache.generateElementShape(endOutlineArrows[0], {
            ...cfgDark2,
            isExporting: true,
          }),
        ),
      );

      ShapeCache.destroy();
    });
  });

  describe("3. isPointInElement Analytical Fast-Path Fuzz Oracle (collision.ts)", () => {
    it("fuzz: 200 rotated sharp rects, rounded rects, ellipses, sharp/rounded diamonds, and frames match exact interior, border-false, and quadratic corner invariants", () => {
      const seed = 9401;
      const rand = createMulberry32(seed);
      const kinds = [
        "sharp-rect",
        "rounded-rect",
        "ellipse",
        "sharp-diamond",
        "rounded-diamond",
        "frame",
      ] as const;

      let checkedQuadraticCorners = 0;
      let checkedExactBorders = 0;

      for (let i = 0; i < 200; i++) {
        const kind = kinds[i % kinds.length];
        const x = randRange(rand, -300, 300);
        const y = randRange(rand, -300, 300);
        const width = randRange(rand, 80, 260);
        const height = randRange(rand, 60, 220);
        const angle =
          kind === "frame" ||
          (kind === "sharp-rect" && Math.floor(i / kinds.length) % 2 === 0)
            ? (0 as Radians)
            : (randRange(rand, 0, TWO_PI) as Radians);

        let shape: NonDeleted<
          | ExcalidrawRectangleElement
          | ExcalidrawEllipseElement
          | ExcalidrawDiamondElement
          | ExcalidrawFrameElement
        >;

        if (kind === "frame") {
          shape = newFrameElement({
            x,
            y,
            width,
            height,
            name: `F${i}`,
            seed: 800 + i,
            version: 1,
            versionNonce: 800 + i,
            created: 1,
          }) as NonDeleted<ExcalidrawFrameElement>;
        } else if (kind === "ellipse") {
          shape = newElement({
            type: "ellipse",
            x,
            y,
            width,
            height,
            angle,
            seed: 800 + i,
            version: 1,
            versionNonce: 800 + i,
            created: 1,
          }) as NonDeleted<ExcalidrawEllipseElement>;
        } else if (kind === "sharp-diamond" || kind === "rounded-diamond") {
          shape = newElement({
            type: "diamond",
            x,
            y,
            width,
            height,
            angle,
            roundness:
              kind === "rounded-diamond"
                ? { type: ROUNDNESS.PROPORTIONAL_RADIUS }
                : null,
            seed: 800 + i,
            version: 1,
            versionNonce: 800 + i,
            created: 1,
          }) as NonDeleted<ExcalidrawDiamondElement>;
        } else {
          shape = newElement({
            type: "rectangle",
            x,
            y,
            width,
            height,
            angle,
            roundness:
              kind === "rounded-rect"
                ? {
                    type:
                      i % 4 === 0
                        ? ROUNDNESS.PROPORTIONAL_RADIUS
                        : ROUNDNESS.ADAPTIVE_RADIUS,
                  }
                : null,
            seed: 800 + i,
            version: 1,
            versionNonce: 800 + i,
            created: 1,
          }) as NonDeleted<ExcalidrawRectangleElement>;
        }

        const elementsMap = arrayToMap([shape]) as ElementsMap;
        const cx = x + width / 2;
        const cy = y + height / 2;
        const center = pointFrom<GlobalPoint>(cx, cy);
        const toWorld = (lx: number, ly: number): GlobalPoint =>
          pointRotateRads(pointFrom<GlobalPoint>(lx, ly), center, angle);
        const ctx = `seed=${seed} i=${i} kind=${kind} w=${width.toFixed(
          1,
        )} h=${height.toFixed(1)} angle=${angle.toFixed(3)}`;

        // 1. Strict interior center & off-center interior point -> MUST be true
        assertWithContext(
          isPointInElement(center, shape, elementsMap),
          `${ctx}: center must be inside`,
        );
        const innerPt = toWorld(cx + width * 0.15, cy - height * 0.12);
        assertWithContext(
          isPointInElement(innerPt, shape, elementsMap),
          `${ctx}: interior point must be inside`,
        );

        // 2. Far outside point -> MUST be false
        const farPt = toWorld(cx + width + 20, cy + height + 20);
        assertWithContext(
          !isPointInElement(farPt, shape, elementsMap),
          `${ctx}: far outside point must be false`,
        );

        // 3. Border contract on sharp rectangles & frames:
        //    - Unrotated frames & sharp rects (angle === 0): exact 0-margin border MUST be false
        //      (locks frame-border bindability contract at collision.ts:323-336!)
        //    - Arbitrarily rotated sharp rects (angle !== 0): verify 1e-3 outside === false and
        //      1e-3 inside === true (avoids +-1e-14 double-rotation trig roundoff on the exact boundary)
        if (kind === "sharp-rect" || kind === "frame") {
          if (angle === 0) {
            checkedExactBorders++;
            const borderPoints: readonly GlobalPoint[] = [
              pointFrom<GlobalPoint>(cx, y),
              pointFrom<GlobalPoint>(x + width, cy),
              pointFrom<GlobalPoint>(cx, y + height),
              pointFrom<GlobalPoint>(x, cy),
            ];
            for (const bp of borderPoints) {
              assertWithContext(
                !isPointInElement(bp, shape, elementsMap),
                `${ctx}: exact border point (${bp[0].toFixed(
                  2,
                )}, ${bp[1].toFixed(2)}) must return false`,
              );
            }
          } else {
            const margin = 1e-3;
            const outsidePoints: readonly GlobalPoint[] = [
              toWorld(cx, y - margin),
              toWorld(x + width + margin, cy),
              toWorld(cx, y + height + margin),
              toWorld(x - margin, cy),
            ];
            const insidePoints: readonly GlobalPoint[] = [
              toWorld(cx, y + margin),
              toWorld(x + width - margin, cy),
              toWorld(cx, y + height - margin),
              toWorld(x + margin, cy),
            ];
            for (const op of outsidePoints) {
              assertWithContext(
                !isPointInElement(op, shape, elementsMap),
                `${ctx}: 1e-3 outside rotated border point must return false`,
              );
            }
            for (const ip of insidePoints) {
              assertWithContext(
                isPointInElement(ip, shape, elementsMap),
                `${ctx}: 1e-3 inside rotated border point must return true`,
              );
            }
          }
        }

        // 4. Quadratic rounded-rect corner curve: sqrt(u) + sqrt(v) = sqrt(r)
        //    u = v = 0.275*r is strictly INSIDE quadratic (yet outside circular arc 0.2929*r!),
        //    u = v = 0.20*r is strictly OUTSIDE quadratic (yet inside sharp rect!)
        if (kind === "rounded-rect") {
          const r = getCornerRadius(Math.min(width, height), shape);
          if (r >= 6) {
            checkedQuadraticCorners++;
            const insideQuadCorner = toWorld(x + 0.275 * r, y + 0.275 * r);
            const outsideQuadCorner = toWorld(x + 0.2 * r, y + 0.2 * r);

            assertWithContext(
              isPointInElement(insideQuadCorner, shape, elementsMap),
              `${ctx}: point inside quadratic corner (0.275*r, r=${r.toFixed(
                2,
              )}) must return true`,
            );
            assertWithContext(
              !isPointInElement(outsideQuadCorner, shape, elementsMap),
              `${ctx}: point outside quadratic corner (0.20*r, r=${r.toFixed(
                2,
              )}) must return false`,
            );
          }
        }
      }

      expect(checkedExactBorders).toBeGreaterThanOrEqual(50);
      expect(checkedQuadraticCorners).toBeGreaterThan(25);
    });

    it("returns false without NaN/Infinity for zero-width and zero-height shapes (0x100, 100x0, 0x0)", () => {
      const dims: readonly [number, number][] = [
        [0, 100],
        [100, 0],
        [0, 0],
      ];

      for (const [width, height] of dims) {
        const shapes = [
          newElement({
            type: "rectangle",
            x: 10,
            y: 20,
            width,
            height,
            roundness: null,
            seed: 901,
            version: 1,
            versionNonce: 901,
            created: 1,
          }),
          newElement({
            type: "rectangle",
            x: 10,
            y: 20,
            width,
            height,
            roundness: { type: ROUNDNESS.ADAPTIVE_RADIUS },
            seed: 902,
            version: 1,
            versionNonce: 902,
            created: 1,
          }),
          newElement({
            type: "ellipse",
            x: 10,
            y: 20,
            width,
            height,
            seed: 903,
            version: 1,
            versionNonce: 903,
            created: 1,
          }),
          newElement({
            type: "diamond",
            x: 10,
            y: 20,
            width,
            height,
            seed: 904,
            version: 1,
            versionNonce: 904,
            created: 1,
          }),
          newFrameElement({
            x: 10,
            y: 20,
            width,
            height,
            name: "ZeroFrame",
            seed: 905,
            version: 1,
            versionNonce: 905,
            created: 1,
          }),
        ];

        for (const shape of shapes) {
          const map = arrayToMap([shape]) as ElementsMap;
          const probes: readonly GlobalPoint[] = [
            pointFrom<GlobalPoint>(10, 20),
            pointFrom<GlobalPoint>(10 + width / 2, 20 + height / 2),
            pointFrom<GlobalPoint>(10 + width, 20 + height),
            pointFrom<GlobalPoint>(15, 25),
          ];
          for (const p of probes) {
            expect(isPointInElement(p, shape, map)).toBe(false);
          }
        }
      }
    });
  });

  describe("4. 2-Pass dragSelectedElements & Single scene.triggerUpdate() Batching (dragElements.ts)", () => {
    const createPointerDownState = (scene: Scene): PointerDownState =>
      ({
        originalElements: new Map(
          scene.getNonDeletedElements().map((el) => [
            el.id,
            {
              ...el,
              ...(isArrowElement(el)
                ? {
                    points: el.points.map((pt) =>
                      pointFrom<LocalPoint>(pt[0], pt[1]),
                    ),
                  }
                : {}),
              ...(isElbowArrow(el) && el.fixedSegments
                ? {
                    fixedSegments: el.fixedSegments.map((seg) => ({
                      ...seg,
                      start: pointFrom<LocalPoint>(seg.start[0], seg.start[1]),
                      end: pointFrom<LocalPoint>(seg.end[0], seg.end[1]),
                    })),
                  }
                : {}),
            },
          ]),
        ),
      } as PointerDownState);

    const buildMultiDragFixture = () => {
      const frame = newFrameElement({
        x: 0,
        y: 0,
        width: 240,
        height: 200,
        name: "DragFrame",
        seed: 4101,
        version: 1,
        versionNonce: 4101,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      frame.id = "drag-frame";

      const childRect = newElement({
        type: "rectangle",
        x: 20,
        y: 30,
        width: 100,
        height: 60,
        frameId: frame.id,
        boundElements: [{ id: "drag-child-label", type: "text" }],
        seed: 4102,
        version: 1,
        versionNonce: 4102,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      childRect.id = "drag-child-rect";

      const childLabel = newTextElement({
        x: 35,
        y: 50,
        text: "Child",
        originalText: "Child",
        containerId: childRect.id,
        frameId: frame.id,
        seed: 4103,
        version: 1,
        versionNonce: 4103,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      childLabel.id = "drag-child-label";

      const outsideAnchor = newElement({
        type: "rectangle",
        x: 700,
        y: 40,
        width: 120,
        height: 80,
        boundElements: [
          { id: "drag-frame-arrow", type: "arrow" },
          { id: "drag-unbound-arrow", type: "arrow" },
        ],
        seed: 4104,
        version: 1,
        versionNonce: 4104,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      outsideAnchor.id = "drag-outside-anchor";

      const frameArrow = newArrowElement({
        type: "arrow",
        x: 140,
        y: 80,
        width: 560,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(560, 0)],
        frameId: frame.id,
        boundElements: [{ id: "drag-frame-arrow-label", type: "text" }],
        elbowed: false,
        seed: 4105,
        version: 1,
        versionNonce: 4105,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      frameArrow.id = "drag-frame-arrow";
      frameArrow.endBinding = {
        elementId: outsideAnchor.id,
        fixedPoint: [0, 0.5],
        mode: "orbit",
      };

      const frameArrowLabel = newTextElement({
        x: 400,
        y: 70,
        text: "FrameLinkLongLabelText",
        originalText: "FrameLinkLongLabelText",
        containerId: frameArrow.id,
        frameId: frame.id,
        seed: 4106,
        version: 1,
        versionNonce: 4106,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      frameArrowLabel.id = "drag-frame-arrow-label";

      const boxA = newElement({
        type: "rectangle",
        x: 0,
        y: 300,
        width: 100,
        height: 80,
        boundElements: [
          { id: "drag-simple-arrow", type: "arrow" },
          { id: "drag-elbow-arrow", type: "arrow" },
        ],
        seed: 4107,
        version: 1,
        versionNonce: 4107,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      boxA.id = "drag-box-a";

      const boxB = newElement({
        type: "rectangle",
        x: 320,
        y: 300,
        width: 100,
        height: 80,
        boundElements: [
          { id: "drag-simple-arrow", type: "arrow" },
          { id: "drag-elbow-arrow", type: "arrow" },
        ],
        seed: 4108,
        version: 1,
        versionNonce: 4108,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      boxB.id = "drag-box-b";

      const simpleArrow = newArrowElement({
        type: "arrow",
        x: 100,
        y: 340,
        width: 220,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(220, 0)],
        boundElements: [{ id: "drag-simple-arrow-label", type: "text" }],
        elbowed: false,
        seed: 4109,
        version: 1,
        versionNonce: 4109,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      simpleArrow.id = "drag-simple-arrow";
      simpleArrow.startBinding = {
        elementId: boxA.id,
        fixedPoint: [1, 0.5],
        mode: "orbit",
      };
      simpleArrow.endBinding = {
        elementId: boxB.id,
        fixedPoint: [0, 0.5],
        mode: "orbit",
      };

      const simpleArrowLabel = newTextElement({
        x: 190,
        y: 330,
        text: "Connector",
        originalText: "Connector",
        containerId: simpleArrow.id,
        seed: 4110,
        version: 1,
        versionNonce: 4110,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      simpleArrowLabel.id = "drag-simple-arrow-label";

      const elbowArrow = newArrowElement({
        type: "arrow",
        x: 100,
        y: 340,
        width: 220,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(220, 0)],
        elbowed: true,
        seed: 4111,
        version: 1,
        versionNonce: 4111,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawElbowArrowElement>>;
      elbowArrow.id = "drag-elbow-arrow";
      elbowArrow.startBinding = {
        elementId: boxA.id,
        fixedPoint: [1, 0.5],
        mode: "orbit",
      };
      elbowArrow.endBinding = {
        elementId: boxB.id,
        fixedPoint: [0, 0.5],
        mode: "orbit",
      };

      const draggedBoundArrow = newArrowElement({
        type: "arrow",
        x: 700,
        y: 80,
        width: 120,
        height: 40,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 40)],
        elbowed: false,
        seed: 4112,
        version: 1,
        versionNonce: 4112,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      draggedBoundArrow.id = "drag-unbound-arrow";
      draggedBoundArrow.startBinding = {
        elementId: outsideAnchor.id,
        fixedPoint: [0, 0.5],
        mode: "orbit",
      };

      const allElements = [
        frame,
        childRect,
        childLabel,
        outsideAnchor,
        frameArrow,
        frameArrowLabel,
        boxA,
        boxB,
        simpleArrow,
        simpleArrowLabel,
        elbowArrow,
        draggedBoundArrow,
      ];
      const scene = new Scene(syncInvalidIndices(allElements));
      return {
        scene,
        frame,
        childRect,
        childLabel,
        outsideAnchor,
        frameArrow,
        frameArrowLabel,
        boxA,
        boxB,
        simpleArrow,
        simpleArrowLabel,
        elbowArrow,
        draggedBoundArrow,
      };
    };

    const snapshotScene = (scene: Scene) =>
      scene.getNonDeletedElements().map((el) => ({
        id: el.id,
        x: el.x,
        y: el.y,
        width: el.width,
        height: el.height,
        points: isArrowElement(el)
          ? el.points.map((pt) => [pt[0], pt[1]])
          : null,
        startBinding: isArrowElement(el) ? el.startBinding : null,
        endBinding: isArrowElement(el) ? el.endBinding : null,
        boundElements: el.boundElements
          ? el.boundElements.map((b) => ({ id: b.id, type: b.type }))
          : null,
      }));

    it("batches all multi-select drag mutations into a single scene.triggerUpdate(), exposes zero torn observer state, deduplicates shared bound arrows, and matches oracle byte-for-byte", () => {
      const batched = buildMultiDragFixture();
      const oracle = buildMultiDragFixture();
      const env = getRenderEnvironment();
      const offset = { x: 60, y: 40 };

      const pointerDown = createPointerDownState(batched.scene);
      const oraclePointerDown = createPointerDownState(oracle.scene);

      const prevNonce = batched.scene.getSceneNonce();
      const simplePrevVersion = batched.simpleArrow.version;
      const elbowPrevVersion = batched.elbowArrow.version;

      const triggerSpy = vi.spyOn(batched.scene, "triggerUpdate");
      const observerSnapshots: ReturnType<typeof snapshotScene>[] = [];
      const unsubscribe = batched.scene.onUpdate(() => {
        observerSnapshots.push(snapshotScene(batched.scene));
      });

      try {
        dragSelectedElements(
          pointerDown,
          [
            batched.frame,
            batched.boxA,
            batched.boxB,
            batched.draggedBoundArrow,
          ],
          offset,
          batched.scene,
          { x: 0, y: 0 },
          null,
          env,
        );
      } finally {
        unsubscribe();
      }

      // 1. Single batched triggerUpdate + single atomic observer notification
      expect(triggerSpy).toHaveBeenCalledTimes(1);
      expect(observerSnapshots).toHaveLength(1);
      expect(batched.scene.getSceneNonce()).not.toBe(prevNonce);

      const finalSnapshot = snapshotScene(batched.scene);
      expect(observerSnapshots[0]).toEqual(finalSnapshot);

      // 2. Shared unselected bound arrows between boxA & boxB are updated ONCE (deduplicated)
      expect(batched.simpleArrow.version).toBe(simplePrevVersion + 1);
      expect(batched.elbowArrow.version).toBe(elbowPrevVersion + 1);

      // 3. Direct coordinate & unbind invariants
      expect(batched.frame.x).toBe(60);
      expect(batched.frame.y).toBe(40);
      expect(batched.childRect.x).toBe(80);
      expect(batched.childRect.y).toBe(70);
      expect(batched.childLabel.x).toBe(95);
      expect(batched.childLabel.y).toBe(90);
      expect(batched.boxA.x).toBe(60);
      expect(batched.boxA.y).toBe(340);
      expect(batched.boxB.x).toBe(380);
      expect(batched.boxB.y).toBe(340);
      expect(batched.outsideAnchor.x).toBe(700);
      expect(batched.outsideAnchor.y).toBe(40);
      expect(batched.draggedBoundArrow.startBinding).toBeNull();
      expect(batched.outsideAnchor.boundElements).toEqual([
        { id: batched.frameArrow.id, type: "arrow" },
      ]);

      // 4. Independent unbatched 2-pass oracle parity (byte-for-byte on every element)
      for (const el of [
        oracle.frame,
        oracle.childRect,
        oracle.childLabel,
        oracle.frameArrowLabel,
        oracle.boxA,
        oracle.boxB,
        oracle.draggedBoundArrow,
      ]) {
        const orig = oraclePointerDown.originalElements.get(el.id)!;
        oracle.scene.mutateElement(el, {
          x: orig.x + offset.x,
          y: orig.y + offset.y,
        });
      }
      unbindBindingElement(oracle.draggedBoundArrow, "start", oracle.scene);
      const oracleMap = oracle.scene.getNonDeletedElementsMap();
      updateBoundArrow(oracle.simpleArrow, oracle.scene, oracleMap, env);
      updateBoundArrow(oracle.elbowArrow, oracle.scene, oracleMap, env);
      moveFrameArrows(new Set([oracle.frameArrow.id]), offset, oracle.scene, {
        originalElements: oraclePointerDown.originalElements,
        renderEnvironment: env,
      });

      expect(finalSnapshot).toEqual(snapshotScene(oracle.scene));
    });

    it("prevents transient crossover corruption and double routing on an unselected elbow arrow with fixedSegments when dragging both connected shapes past each other", () => {
      const makeCrossoverFixture = () => {
        const boxA = newElement({
          type: "rectangle",
          x: 0,
          y: 100,
          width: 100,
          height: 80,
          boundElements: [{ id: "cross-elbow", type: "arrow" }],
          seed: 4201,
          version: 1,
          versionNonce: 4201,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        boxA.id = "cross-box-a";

        const boxB = newElement({
          type: "rectangle",
          x: 300,
          y: 260,
          width: 100,
          height: 80,
          boundElements: [{ id: "cross-elbow", type: "arrow" }],
          seed: 4202,
          version: 1,
          versionNonce: 4202,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        boxB.id = "cross-box-b";

        const elbow = newArrowElement({
          type: "arrow",
          x: 100,
          y: 140,
          width: 200,
          height: 160,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(90, 0),
            pointFrom<LocalPoint>(90, 160),
            pointFrom<LocalPoint>(200, 160),
          ],
          fixedSegments: [
            {
              index: 2,
              start: pointFrom<LocalPoint>(90, 0),
              end: pointFrom<LocalPoint>(90, 160),
            },
          ],
          elbowed: true,
          seed: 4203,
          version: 1,
          versionNonce: 4203,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawElbowArrowElement>>;
        elbow.id = "cross-elbow";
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

        const scene = new Scene(syncInvalidIndices([boxA, boxB, elbow]));
        return { scene, boxA, boxB, elbow };
      };

      const dragged = makeCrossoverFixture();
      const oracle = makeCrossoverFixture();
      const env = getRenderEnvironment();
      // Large horizontal drag (+450): boxA moves to x=450, strictly past boxB's OLD x=300!
      const offset = { x: 450, y: 30 };

      const pointerDown = createPointerDownState(dragged.scene);
      const prevElbowVersion = dragged.elbow.version;
      const triggerSpy = vi.spyOn(dragged.scene, "triggerUpdate");

      dragSelectedElements(
        pointerDown,
        [dragged.boxA, dragged.boxB],
        offset,
        dragged.scene,
        { x: 0, y: 0 },
        null,
        env,
      );

      // Single triggerUpdate + single elbow mutation (no transient (450, 300) routing pass!)
      expect(triggerSpy).toHaveBeenCalledTimes(1);
      expect(dragged.elbow.version).toBe(prevElbowVersion + 1);

      // Oracle: both boxes moved BEFORE routing elbow arrow ONCE
      oracle.scene.mutateElement(oracle.boxA, {
        x: oracle.boxA.x + offset.x,
        y: oracle.boxA.y + offset.y,
      });
      oracle.scene.mutateElement(oracle.boxB, {
        x: oracle.boxB.x + offset.x,
        y: oracle.boxB.y + offset.y,
      });
      updateBoundArrow(
        oracle.elbow,
        oracle.scene,
        oracle.scene.getNonDeletedElementsMap(),
        env,
      );

      expect(dragged.elbow.x).toBe(oracle.elbow.x);
      expect(dragged.elbow.y).toBe(oracle.elbow.y);
      expect(dragged.elbow.points).toEqual(oracle.elbow.points);
      expect(dragged.elbow.fixedSegments).toEqual(oracle.elbow.fixedSegments);
      expect(dragged.elbow.startIsSpecial).toBe(oracle.elbow.startIsSpecial);
      expect(dragged.elbow.endIsSpecial).toBe(oracle.elbow.endIsSpecial);
    });

    it("suppresses scene.triggerUpdate() on empty, single-bound-elbow, and zero-offset no-op drags, yet still fires once when zero-offset drag unbinds a bound arrow", () => {
      const fixture = buildMultiDragFixture();
      const pointerDown = createPointerDownState(fixture.scene);
      const triggerSpy = vi.spyOn(fixture.scene, "triggerUpdate");

      // 1. Empty selection -> 0 triggers
      const nonce0 = fixture.scene.getSceneNonce();
      dragSelectedElements(
        pointerDown,
        [],
        { x: 50, y: 50 },
        fixture.scene,
        { x: 0, y: 0 },
        null,
      );
      expect(triggerSpy).toHaveBeenCalledTimes(0);
      expect(fixture.scene.getSceneNonce()).toBe(nonce0);

      // 2. Single bound elbow arrow -> 0 triggers
      dragSelectedElements(
        pointerDown,
        [fixture.elbowArrow],
        { x: 50, y: 50 },
        fixture.scene,
        { x: 0, y: 0 },
        null,
      );
      expect(triggerSpy).toHaveBeenCalledTimes(0);
      expect(fixture.scene.getSceneNonce()).toBe(nonce0);

      // 3. Zero-offset drag of [boxA, boxB] after arrows are already settled on
      //    their orbit-gap endpoints -> 0 triggers, versions & nonce unchanged
      updateBoundElements(fixture.boxA, fixture.scene);
      triggerSpy.mockClear();
      const settledPointerDown = createPointerDownState(fixture.scene);
      const settledNonce = fixture.scene.getSceneNonce();
      const boxAVer = fixture.boxA.version;
      const boxBVer = fixture.boxB.version;
      const simpleVer = fixture.simpleArrow.version;
      const elbowVer = fixture.elbowArrow.version;
      dragSelectedElements(
        settledPointerDown,
        [fixture.boxA, fixture.boxB],
        { x: 0, y: 0 },
        fixture.scene,
        { x: 0, y: 0 },
        null,
      );
      expect(triggerSpy).toHaveBeenCalledTimes(0);
      expect(fixture.scene.getSceneNonce()).toBe(settledNonce);
      expect(fixture.boxA.version).toBe(boxAVer);
      expect(fixture.boxB.version).toBe(boxBVer);
      expect(fixture.simpleArrow.version).toBe(simpleVer);
      expect(fixture.elbowArrow.version).toBe(elbowVer);

      // 4. Zero-offset drag of [boxA, draggedBoundArrow] -> coords unchanged,
      //    yet unbindBindingElement mutates draggedBoundArrow & outsideAnchor -> 1 trigger!
      dragSelectedElements(
        settledPointerDown,
        [fixture.boxA, fixture.draggedBoundArrow],
        { x: 0, y: 0 },
        fixture.scene,
        { x: 0, y: 0 },
        null,
      );
      expect(triggerSpy).toHaveBeenCalledTimes(1);
      expect(fixture.scene.getSceneNonce()).not.toBe(settledNonce);
      expect(fixture.draggedBoundArrow.startBinding).toBeNull();
    });
  });
});
