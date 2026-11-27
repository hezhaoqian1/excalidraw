import rough from "roughjs/bin/rough";

import {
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
  NormalizedZoomValue,
  StaticCanvasAppState,
} from "@excalidraw/excalidraw/types";

import type { GlobalPoint, LocalPoint, Radians } from "@excalidraw/math";

import { Scene } from "../../src/Scene";
import { BindableElement, updateBoundElements } from "../../src/binding";
import { isPointInElement } from "../../src/collision";
import { ElementsDelta } from "../../src/delta";
import { updateElbowArrowPoints } from "../../src/elbowArrow";
import { syncInvalidIndices } from "../../src/fractionalIndex";
import { LinearElementEditor } from "../../src/linearElementEditor";
import { mutateElement, newElementWith } from "../../src/mutateElement";
import {
  newArrowElement,
  newElement,
  newFrameElement,
} from "../../src/newElement";
import { elementWithCanvasCache, renderElement } from "../../src/renderElement";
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
});
