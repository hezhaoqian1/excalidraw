import {
  DEFAULT_FONT_FAMILY,
  EXPORT_DATA_TYPES,
  MIME_TYPES,
  ROUNDNESS,
  VERSIONS,
} from "@excalidraw/common";
import {
  ElementsDelta,
  Scene,
  isArrowElement,
  isFreeDrawElement,
  isLinearElement,
  isTextElement,
  newArrowElement,
  newElement,
  newElementWith,
  newFrameElement,
  newFreeDrawElement,
  newImageElement,
  newLinearElement,
  newTextElement,
  normalizeFixedPoint,
  redrawTextBoundingBox,
  syncInvalidIndices,
  validateFractionalIndices,
} from "@excalidraw/element";
import { pointFrom } from "@excalidraw/math";

import type { Mutable } from "@excalidraw/common/utility-types";

import type { ApplyToOptions } from "@excalidraw/element";

import type {
  ExcalidrawArrowElement,
  ExcalidrawDiamondElement,
  ExcalidrawElbowArrowElement,
  ExcalidrawElement,
  ExcalidrawEllipseElement,
  ExcalidrawFrameElement,
  ExcalidrawFreeDrawElement,
  ExcalidrawImageElement,
  ExcalidrawLineElement,
  ExcalidrawRectangleElement,
  ExcalidrawTextElementWithContainer,
  FileId,
  FontFamilyValues,
  NonDeleted,
  OrderedExcalidrawElement,
  SceneElementsMap,
} from "@excalidraw/element/types";

import type { LocalPoint, Radians } from "@excalidraw/math";

import { getDefaultAppState } from "../../appState";
import { serializeAsJSON } from "../../data/json";
import { restoreAppState, restoreElements } from "../../data/restore";
import { exportScene } from "../../scene/export";

import type { ImportedDataState } from "../../data/types";
import type { ExportSceneOptions } from "../../scene/export";
import type { AppState, BinaryFiles, DataURL } from "../../types";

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

const assertElementGeometryEquivalent = (
  actual: ExcalidrawElement,
  expected: ExcalidrawElement,
  context: string,
): void => {
  assertWithContext(
    actual.id === expected.id && actual.type === expected.type,
    `${context}: id/type mismatch (${actual.id}/${actual.type} vs ${expected.id}/${expected.type})`,
  );
  assertWithContext(
    Math.abs(actual.x - expected.x) < 1e-6,
    `${context} (${actual.id}): x drift ${actual.x} vs ${expected.x}`,
  );
  assertWithContext(
    Math.abs(actual.y - expected.y) < 1e-6,
    `${context} (${actual.id}): y drift ${actual.y} vs ${expected.y}`,
  );
  assertWithContext(
    Math.abs(actual.width - expected.width) < 1e-6,
    `${context} (${actual.id}): width drift ${actual.width} vs ${expected.width}`,
  );
  assertWithContext(
    Math.abs(actual.height - expected.height) < 1e-6,
    `${context} (${actual.id}): height drift ${actual.height} vs ${expected.height}`,
  );
  assertWithContext(
    Math.abs(actual.angle - expected.angle) < 1e-6,
    `${context} (${actual.id}): angle drift ${actual.angle} vs ${expected.angle}`,
  );
  expect(actual.groupIds).toEqual(expected.groupIds);
  expect(actual.frameId).toBe(expected.frameId);
  expect(actual.isDeleted).toBe(expected.isDeleted);

  if (
    (isLinearElement(actual) && isLinearElement(expected)) ||
    (isFreeDrawElement(actual) && isFreeDrawElement(expected))
  ) {
    expect(actual.points).toHaveLength(expected.points.length);
    for (let i = 0; i < expected.points.length; i++) {
      assertWithContext(
        Math.abs(actual.points[i][0] - expected.points[i][0]) < 1e-6 &&
          Math.abs(actual.points[i][1] - expected.points[i][1]) < 1e-6,
        `${context} (${actual.id}): point[${i}] drift`,
      );
    }
  }

  if (isArrowElement(actual) && isArrowElement(expected)) {
    expect(actual.startBinding).toEqual(expected.startBinding);
    expect(actual.endBinding).toEqual(expected.endBinding);
  }

  if (isTextElement(actual) && isTextElement(expected)) {
    expect(actual.text).toBe(expected.text);
    expect(actual.containerId).toBe(expected.containerId);
  }
};

type ComplexSceneFixture = {
  elements: readonly OrderedExcalidrawElement[];
  nestedGroupIds: readonly string[];
  rotatableId: string;
  resizableId: string;
  boundContainerId: string;
  boundTextId: string;
  boundArrowId: string;
  boundShapeAId: string;
  boundShapeBId: string;
};

const createSeededComplexScene = (seed: number): ComplexSceneFixture => {
  const rand = createMulberry32(seed);
  const raw: Mutable<NonDeleted<ExcalidrawElement>>[] = [];

  // 1. Frame + child rectangle
  const frame = newFrameElement({
    x: 20,
    y: 20,
    width: 340,
    height: 240,
    name: "Architecture Frame",
    seed: 1001,
    version: 1,
    versionNonce: 1001,
    created: 1,
  }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
  frame.id = "rt-frame";

  const frameChild = newElement({
    type: "rectangle",
    x: 60,
    y: 60,
    width: 120,
    height: 80,
    angle: randRange(rand, 0.2, 1.2) as Radians,
    frameId: frame.id,
    roundness: { type: ROUNDNESS.ADAPTIVE_RADIUS },
    seed: 1002,
    version: 1,
    versionNonce: 1002,
    created: 1,
  }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
  frameChild.id = "rt-frame-child";
  raw.push(frame, frameChild);

  // 2. Rotated diamond & ellipse in nested groups ["g-inner", "g-outer"] + sibling in ["g-outer"]
  const nestedDiamond = newElement({
    type: "diamond",
    x: 420,
    y: 40,
    width: 130,
    height: 90,
    angle: randRange(rand, 0.3, 2.0) as Radians,
    groupIds: ["g-inner", "g-outer"],
    roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
    seed: 1003,
    version: 1,
    versionNonce: 1003,
    created: 1,
  }) as Mutable<NonDeleted<ExcalidrawDiamondElement>>;
  nestedDiamond.id = "rt-nested-diamond";

  const nestedEllipse = newElement({
    type: "ellipse",
    x: 590,
    y: 50,
    width: 110,
    height: 75,
    angle: randRange(rand, 0.4, 2.5) as Radians,
    groupIds: ["g-inner", "g-outer"],
    seed: 1004,
    version: 1,
    versionNonce: 1004,
    created: 1,
  }) as Mutable<NonDeleted<ExcalidrawEllipseElement>>;
  nestedEllipse.id = "rt-nested-ellipse";

  const outerSibling = newElement({
    type: "rectangle",
    x: 480,
    y: 170,
    width: 150,
    height: 60,
    angle: randRange(rand, 0.1, 1.0) as Radians,
    groupIds: ["g-outer"],
    seed: 1005,
    version: 1,
    versionNonce: 1005,
    created: 1,
  }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
  outerSibling.id = "rt-outer-sibling";
  raw.push(nestedDiamond, nestedEllipse, outerSibling);

  // 3. Container rectangle with bound text
  const containerRect = newElement({
    type: "rectangle",
    x: 50,
    y: 340,
    width: 180,
    height: 90,
    strokeColor: "#1971c2",
    backgroundColor: "#a5d8ff",
    roundness: { type: ROUNDNESS.ADAPTIVE_RADIUS },
    seed: 1006,
    version: 1,
    versionNonce: 1006,
    created: 1,
  }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
  containerRect.id = "rt-text-container";

  const boundText = newTextElement({
    x: 80,
    y: 372,
    text: "Initial Label",
    originalText: "Initial Label",
    fontSize: 20,
    fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
    containerId: containerRect.id,
    seed: 1007,
    version: 1,
    versionNonce: 1007,
    created: 1,
  }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
  boundText.id = "rt-bound-text";
  containerRect.boundElements = [{ id: boundText.id, type: "text" }];
  // Lay out bound text consistently with Excalidraw's redrawTextBoundingBox
  // invariant so undo/redo layout recomputation matches the initial scene.
  const initialLayoutScene = new Scene(
    syncInvalidIndices([containerRect, boundText]),
    { skipValidation: true },
  );
  redrawTextBoundingBox(boundText, containerRect, initialLayoutScene);
  boundText.version = 1;
  boundText.versionNonce = 1007;
  raw.push(containerRect, boundText);

  // 4. Two shapes connected by a bound curved arrow
  const shapeA = newElement({
    type: "rectangle",
    x: 320,
    y: 340,
    width: 110,
    height: 70,
    seed: 1008,
    version: 1,
    versionNonce: 1008,
    created: 1,
  }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
  shapeA.id = "rt-shape-a";

  const shapeB = newElement({
    type: "ellipse",
    x: 600,
    y: 360,
    width: 120,
    height: 80,
    seed: 1009,
    version: 1,
    versionNonce: 1009,
    created: 1,
  }) as Mutable<NonDeleted<ExcalidrawEllipseElement>>;
  shapeB.id = "rt-shape-b";

  const boundArrow = newArrowElement({
    type: "arrow",
    x: 436,
    y: 375,
    width: 158,
    height: 45,
    points: [
      pointFrom<LocalPoint>(0, 0),
      pointFrom<LocalPoint>(80, -20),
      pointFrom<LocalPoint>(158, 25),
    ],
    endArrowhead: "arrow",
    elbowed: false,
    seed: 1010,
    version: 1,
    versionNonce: 1010,
    created: 1,
  }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
  boundArrow.id = "rt-bound-arrow";
  boundArrow.startBinding = {
    elementId: shapeA.id,
    fixedPoint: normalizeFixedPoint([1, 0.5]),
    mode: "orbit",
  };
  boundArrow.endBinding = {
    elementId: shapeB.id,
    fixedPoint: normalizeFixedPoint([0, 0.5]),
    mode: "orbit",
  };
  shapeA.boundElements = [{ id: boundArrow.id, type: "arrow" }];
  shapeB.boundElements = [{ id: boundArrow.id, type: "arrow" }];
  raw.push(shapeA, shapeB, boundArrow);

  // 5. Two shapes connected by a bound elbow arrow
  const elbowStart = newElement({
    type: "rectangle",
    x: 50,
    y: 500,
    width: 100,
    height: 70,
    seed: 1011,
    version: 1,
    versionNonce: 1011,
    created: 1,
  }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
  elbowStart.id = "rt-elbow-start";

  const elbowEnd = newElement({
    type: "rectangle",
    x: 340,
    y: 620,
    width: 100,
    height: 70,
    seed: 1012,
    version: 1,
    versionNonce: 1012,
    created: 1,
  }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
  elbowEnd.id = "rt-elbow-end";

  const elbowArrow = newArrowElement({
    type: "arrow",
    x: 156,
    y: 535,
    width: 178,
    height: 120,
    points: [
      pointFrom<LocalPoint>(0, 0),
      pointFrom<LocalPoint>(90, 0),
      pointFrom<LocalPoint>(90, 120),
      pointFrom<LocalPoint>(178, 120),
    ],
    endArrowhead: "arrow",
    elbowed: true,
    seed: 1013,
    version: 1,
    versionNonce: 1013,
    created: 1,
  }) as Mutable<NonDeleted<ExcalidrawElbowArrowElement>>;
  elbowArrow.id = "rt-elbow-arrow";
  elbowArrow.startBinding = {
    elementId: elbowStart.id,
    fixedPoint: normalizeFixedPoint([1, 0.5]),
    mode: "orbit",
  };
  elbowArrow.endBinding = {
    elementId: elbowEnd.id,
    fixedPoint: normalizeFixedPoint([0, 0.5]),
    mode: "orbit",
  };
  elbowStart.boundElements = [{ id: elbowArrow.id, type: "arrow" }];
  elbowEnd.boundElements = [{ id: elbowArrow.id, type: "arrow" }];
  raw.push(elbowStart, elbowEnd, elbowArrow);

  // 6. Seeded freedraw stroke (20 points)
  const freedrawPoints: LocalPoint[] = Array.from({ length: 20 }, (_, idx) =>
    pointFrom<LocalPoint>(
      idx * 8,
      Math.sin(idx / 3) * 25 + randRange(rand, -3, 3),
    ),
  );
  const freedraw = newFreeDrawElement({
    type: "freedraw",
    x: 520,
    y: 540,
    width: 152,
    height: 50,
    strokeWidth: 4,
    simulatePressure: true,
    points: freedrawPoints,
    seed: 1014,
    version: 1,
    versionNonce: 1014,
    created: 1,
  }) as Mutable<NonDeleted<ExcalidrawFreeDrawElement>>;
  freedraw.id = "rt-freedraw";
  raw.push(freedraw);

  // 7. Additional seeded rotated shapes for fuzz diversity
  for (let i = 0; i < 6; i++) {
    const type =
      i % 3 === 0 ? "rectangle" : i % 3 === 1 ? "diamond" : "ellipse";
    const extra = newElement({
      type,
      x: Math.round(randRange(rand, -200, 900) * 100) / 100,
      y: Math.round(randRange(rand, 720, 1100) * 100) / 100,
      width: Math.round(randRange(rand, 60, 180) * 100) / 100,
      height: Math.round(randRange(rand, 40, 140) * 100) / 100,
      angle: (Math.round(randRange(rand, 0, Math.PI * 2) * 1000) /
        1000) as Radians,
      seed: 1100 + i,
      version: 1,
      versionNonce: 1100 + i,
      created: 1,
    }) as Mutable<NonDeleted<ExcalidrawElement>>;
    extra.id = `rt-fuzz-${i}`;
    raw.push(extra);
  }

  const ordered = syncInvalidIndices(raw);
  return {
    elements: ordered,
    nestedGroupIds: [nestedDiamond.id, nestedEllipse.id, outerSibling.id],
    rotatableId: frameChild.id,
    resizableId: outerSibling.id,
    boundContainerId: containerRect.id,
    boundTextId: boundText.id,
    boundArrowId: boundArrow.id,
    boundShapeAId: shapeA.id,
    boundShapeBId: shapeB.id,
  };
};

const cloneElementsMap = (source: SceneElementsMap): SceneElementsMap =>
  new Map(
    Array.from(source.entries(), ([id, el]) => [id, { ...el }]),
  ) as SceneElementsMap;

describe("Wave 3: Undo/Redo, JSON Serialization, Restore Sanitization & SVG Export Round-Trip Suite", () => {
  describe("randomized complex scene -> Undo/Redo -> JSON export/import round-trip", () => {
    it("preserves exact geometry, bindings, groups, and frames across multi-step Undo/Redo and JSON round-trip", () => {
      const fixture = createSeededComplexScene(8101);
      const baseScene = new Scene(fixture.elements, { skipValidation: true });
      const s0 = cloneElementsMap(baseScene.getElementsMapIncludingDeleted());

      const historyApplyOpts: ApplyToOptions = {
        excludedProperties: new Set(["version", "versionNonce"]),
      };

      // Edit 1: Move nested group + bound shape pair & arrow together
      const s1 = cloneElementsMap(s0);
      const moveIds = new Set([
        ...fixture.nestedGroupIds,
        fixture.boundShapeAId,
        fixture.boundShapeBId,
        fixture.boundArrowId,
      ]);
      for (const id of moveIds) {
        const el = s1.get(id);
        if (el) {
          s1.set(id, newElementWith(el, { x: el.x + 45, y: el.y - 30 }));
        }
      }
      const d1 = ElementsDelta.calculate(s0, s1);

      // Edit 2: Rotate a framed child shape
      const s2 = cloneElementsMap(s1);
      const rotEl = s2.get(fixture.rotatableId);
      expect(rotEl).toBeDefined();
      if (rotEl) {
        s2.set(
          rotEl.id,
          newElementWith(rotEl, {
            angle: (rotEl.angle + 0.45) as Radians,
          }),
        );
      }
      const d2 = ElementsDelta.calculate(s1, s2);

      // Edit 3: Resize an outer-group sibling shape
      const s3 = cloneElementsMap(s2);
      const resizeEl = s3.get(fixture.resizableId);
      expect(resizeEl).toBeDefined();
      if (resizeEl) {
        s3.set(
          resizeEl.id,
          newElementWith(resizeEl, {
            width: resizeEl.width + 40,
            height: resizeEl.height + 25,
          }),
        );
      }
      const d3 = ElementsDelta.calculate(s2, s3);

      // Edit 4: Update bound text content
      const s4 = cloneElementsMap(s3);
      const textEl = s4.get(fixture.boundTextId);
      const containerEl = s4.get(fixture.boundContainerId);
      expect(textEl && isTextElement(textEl)).toBe(true);
      expect(containerEl).toBeDefined();
      if (textEl && isTextElement(textEl) && containerEl) {
        const updatedText = newElementWith(textEl, {
          text: "Updated Round-Trip Label",
          originalText: "Updated Round-Trip Label",
        });
        s4.set(textEl.id, updatedText);
        const s4Scene = new Scene(s4, { skipValidation: true });
        redrawTextBoundingBox(updatedText, containerEl, s4Scene);
      }
      const d4 = ElementsDelta.calculate(s3, s4);

      const deltas = [d1, d2, d3, d4];

      // Undo all 4 edits in reverse order
      let current = cloneElementsMap(s4);
      for (let i = deltas.length - 1; i >= 0; i--) {
        const [nextMap, visible] = deltas[i]
          .inverse()
          .applyTo(current, s0, historyApplyOpts);
        expect(visible).toBe(true);
        current = nextMap;
      }

      // Final undone state must match S0 identically on every geometry/structural field
      expect(current.size).toBe(s0.size);
      for (const [id, expected] of s0.entries()) {
        const actual = current.get(id);
        expect(actual).toBeDefined();
        if (actual) {
          assertElementGeometryEquivalent(actual, expected, "after undo all");
        }
      }

      // Redo all 4 edits forward
      for (let i = 0; i < deltas.length; i++) {
        const [nextMap, visible] = deltas[i].applyTo(
          current,
          s0,
          historyApplyOpts,
        );
        expect(visible).toBe(true);
        current = nextMap;
      }

      // Final redone state must match S4 identically
      expect(current.size).toBe(s4.size);
      for (const [id, expected] of s4.entries()) {
        const actual = current.get(id);
        expect(actual).toBeDefined();
        if (actual) {
          assertElementGeometryEquivalent(actual, expected, "after redo all");
        }
      }

      // JSON Export -> JSON.parse -> restoreElements + restoreAppState round-trip
      const exportedElements = Array.from(current.values());
      const exportAppState: Partial<AppState> = {
        ...getDefaultAppState(),
        viewBackgroundColor: "#f8f9fa",
        gridSize: 20,
        gridStep: 5,
        gridModeEnabled: true,
      };
      const serialized = serializeAsJSON(
        exportedElements,
        exportAppState,
        {},
        "local",
      );
      const parsed = JSON.parse(serialized) as ImportedDataState;

      expect(parsed.type).toBe(EXPORT_DATA_TYPES.excalidraw);
      expect(parsed.version).toBe(VERSIONS.excalidraw);
      expect(Array.isArray(parsed.elements)).toBe(true);

      const restoredElements = restoreElements(parsed.elements, null, {
        repairBindings: true,
      });
      const restoredAppState = restoreAppState(parsed.appState, null);

      expect(restoredAppState.viewBackgroundColor).toBe("#f8f9fa");
      expect(restoredAppState.gridSize).toBe(20);
      expect(restoredAppState.gridModeEnabled).toBe(true);
      expect(restoredElements).toHaveLength(exportedElements.length);

      const restoredById = new Map(restoredElements.map((el) => [el.id, el]));
      for (const expected of exportedElements) {
        const restored = restoredById.get(expected.id);
        expect(restored).toBeDefined();
        if (restored) {
          assertElementGeometryEquivalent(
            restored,
            expected,
            "after JSON round-trip",
          );
        }
      }
    });
  });

  describe("corrupted input sanitization (restore.ts)", () => {
    it("sanitizes NaN/Infinity/-Infinity geometry and style fields while preserving created: 0 and created: null verbatim", () => {
      const baseZeroCreated = newElement({
        type: "rectangle",
        x: 10,
        y: 20,
        width: 100,
        height: 50,
        seed: 2001,
        version: 1,
        versionNonce: 2001,
        created: 0,
      }) as Mutable<ExcalidrawRectangleElement>;
      baseZeroCreated.id = "corrupt-nan-zero-created";
      baseZeroCreated.x = Number.NaN;
      baseZeroCreated.y = Number.POSITIVE_INFINITY;
      baseZeroCreated.width = Number.NEGATIVE_INFINITY;
      baseZeroCreated.height = Number.NaN;
      baseZeroCreated.angle = Number.NaN as Radians;
      baseZeroCreated.strokeWidth = Number.NaN;
      baseZeroCreated.opacity = Number.POSITIVE_INFINITY;
      baseZeroCreated.roughness = Number.NEGATIVE_INFINITY;

      const baseNullCreated = newElement({
        type: "ellipse",
        x: 30,
        y: 40,
        width: 80,
        height: 60,
        seed: 2002,
        version: 1,
        versionNonce: 2002,
        created: null,
      }) as Mutable<ExcalidrawEllipseElement>;
      baseNullCreated.id = "corrupt-inf-null-created";
      baseNullCreated.x = Number.NEGATIVE_INFINITY;
      baseNullCreated.y = Number.NaN;
      baseNullCreated.width = Number.POSITIVE_INFINITY;
      baseNullCreated.height = Number.NEGATIVE_INFINITY;
      baseNullCreated.angle = Number.POSITIVE_INFINITY as Radians;
      baseNullCreated.strokeWidth = Number.POSITIVE_INFINITY;
      baseNullCreated.opacity = Number.NaN;
      baseNullCreated.roughness = Number.NaN;

      const restored = restoreElements(
        [baseZeroCreated, baseNullCreated],
        null,
      );
      expect(restored).toHaveLength(2);

      for (const el of restored) {
        expect(Number.isFinite(el.x)).toBe(true);
        expect(Number.isFinite(el.y)).toBe(true);
        expect(Number.isFinite(el.width)).toBe(true);
        expect(Number.isFinite(el.height)).toBe(true);
        expect(Number.isFinite(el.angle)).toBe(true);
        expect(Number.isFinite(el.strokeWidth)).toBe(true);
        expect(Number.isFinite(el.opacity)).toBe(true);
        expect(Number.isFinite(el.roughness)).toBe(true);
      }

      const restoredZero = restored.find(
        (el) => el.id === "corrupt-nan-zero-created",
      );
      const restoredNull = restored.find(
        (el) => el.id === "corrupt-inf-null-created",
      );
      expect(restoredZero?.created).toBe(0);
      expect(restoredNull?.created).toBeNull();
    });

    it("clears dead binding on a live arrow pointing to a soft-deleted shape when repairBindings is true", () => {
      const deletedShape = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 100,
        height: 80,
        seed: 2101,
        version: 1,
        versionNonce: 2101,
        created: 1,
      }) as Mutable<ExcalidrawRectangleElement>;
      deletedShape.id = "soft-deleted-target";
      deletedShape.isDeleted = true;

      const liveShape = newElement({
        type: "rectangle",
        x: 300,
        y: 0,
        width: 100,
        height: 80,
        seed: 2102,
        version: 1,
        versionNonce: 2102,
        created: 1,
      }) as Mutable<ExcalidrawRectangleElement>;
      liveShape.id = "live-target";

      const arrow = newArrowElement({
        type: "arrow",
        x: 106,
        y: 40,
        width: 188,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(188, 0)],
        endArrowhead: "arrow",
        elbowed: false,
        seed: 2103,
        version: 1,
        versionNonce: 2103,
        created: 1,
      }) as Mutable<ExcalidrawArrowElement>;
      arrow.id = "arrow-with-soft-deleted-start";
      arrow.startBinding = {
        elementId: deletedShape.id,
        fixedPoint: [1, 0.5],
        mode: "orbit",
      };
      arrow.endBinding = {
        elementId: liveShape.id,
        fixedPoint: [0, 0.5],
        mode: "orbit",
      };
      deletedShape.boundElements = [{ id: arrow.id, type: "arrow" }];
      liveShape.boundElements = [{ id: arrow.id, type: "arrow" }];

      const restored = restoreElements([deletedShape, liveShape, arrow], null, {
        repairBindings: true,
      });
      const restoredArrow = restored.find(
        (el) => el.id === arrow.id,
      ) as ExcalidrawArrowElement;
      const restoredDeletedShape = restored.find(
        (el) => el.id === deletedShape.id,
      );

      expect(restoredArrow).toBeDefined();
      expect(restoredArrow.startBinding).toBeNull();
      expect(restoredArrow.endBinding?.elementId).toBe(liveShape.id);
      expect(restoredDeletedShape?.boundElements).toEqual([]);
      expect(() =>
        validateFractionalIndices(restored, {
          shouldThrow: true,
          includeBoundTextValidation: true,
        }),
      ).not.toThrow();
    });

    it("sanitizes non-finite metadata & corrupted points, and clears live text containerId & live child frameId when container/frame is soft-deleted under repairBindings: true", () => {
      // (a) Non-finite metadata (version, versionNonce, seed, updated) & corrupted arrow points
      const corruptMeta = newElement({
        type: "rectangle",
        x: 20,
        y: 30,
        width: 100,
        height: 60,
        seed: 2201,
        version: 1,
        versionNonce: 2201,
        created: 1,
      }) as Mutable<ExcalidrawRectangleElement>;
      corruptMeta.id = "corrupt-meta-rect";
      corruptMeta.version = Number.POSITIVE_INFINITY;
      corruptMeta.versionNonce = Number.NaN;
      corruptMeta.seed = Number.NaN;
      corruptMeta.updated = Number.NaN;

      const corruptArrow = newArrowElement({
        type: "arrow",
        x: 10,
        y: 10,
        width: 100,
        height: 50,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(Number.NaN, 50),
          pointFrom<LocalPoint>(100, Number.POSITIVE_INFINITY),
        ],
        endArrowhead: "arrow",
        elbowed: false,
        seed: 2202,
        version: 1,
        versionNonce: 2202,
        created: 1,
      }) as Mutable<ExcalidrawArrowElement>;
      corruptArrow.id = "corrupt-points-arrow";

      const restoredMeta = restoreElements([corruptMeta, corruptArrow], null, {
        repairBindings: true,
      });
      const rRect = restoredMeta.find((el) => el.id === corruptMeta.id)!;
      const rArrow = restoredMeta.find(
        (el) => el.id === corruptArrow.id,
      ) as ExcalidrawArrowElement;

      expect(Number.isFinite(rRect.version)).toBe(true);
      expect(rRect.version).toBeGreaterThanOrEqual(1);
      expect(Number.isFinite(rRect.versionNonce)).toBe(true);
      expect(Number.isFinite(rRect.seed)).toBe(true);
      expect(Number.isFinite(rRect.updated)).toBe(true);

      expect(rArrow.points.length).toBeGreaterThanOrEqual(2);
      for (const pt of rArrow.points) {
        expect(Number.isFinite(pt[0])).toBe(true);
        expect(Number.isFinite(pt[1])).toBe(true);
      }

      // (b) Soft-deleted container + mid element + LIVE bound text under repairBindings: true
      const deletedContainer = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 120,
        height: 80,
        angle: 1.1 as Radians,
        boundElements: [{ id: "live-orphan-label", type: "text" }],
        seed: 2210,
        version: 1,
        versionNonce: 2210,
        created: 1,
      }) as Mutable<ExcalidrawRectangleElement>;
      deletedContainer.id = "soft-deleted-container";
      deletedContainer.isDeleted = true;

      const midRect = newElement({
        type: "rectangle",
        x: 160,
        y: 0,
        width: 80,
        height: 60,
        seed: 2214,
        version: 1,
        versionNonce: 2214,
        created: 1,
      }) as Mutable<ExcalidrawRectangleElement>;
      midRect.id = "mid-separator-rect";

      const liveOrphanLabel = newTextElement({
        x: 20,
        y: 25,
        text: "Orphan Text",
        angle: 0.2 as Radians,
        containerId: deletedContainer.id,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 16,
        seed: 2211,
        version: 1,
        versionNonce: 2211,
        created: 1,
      }) as Mutable<ExcalidrawTextElementWithContainer>;
      liveOrphanLabel.id = "live-orphan-label";

      // (c) Soft-deleted frame + LIVE child under repairBindings: true (restore.ts:890-901)
      const deletedFrame = newFrameElement({
        x: 300,
        y: 0,
        width: 240,
        height: 180,
        name: "Deleted Frame",
        seed: 2212,
        version: 1,
        versionNonce: 2212,
        created: 1,
      }) as Mutable<ExcalidrawFrameElement>;
      deletedFrame.id = "soft-deleted-frame";
      deletedFrame.isDeleted = true;

      const liveFrameChild = newElement({
        type: "rectangle",
        x: 340,
        y: 40,
        width: 80,
        height: 60,
        frameId: deletedFrame.id,
        seed: 2213,
        version: 1,
        versionNonce: 2213,
        created: 1,
      }) as Mutable<ExcalidrawRectangleElement>;
      liveFrameChild.id = "live-trapped-child";

      const repaired = restoreElements(
        [
          deletedContainer,
          midRect,
          liveOrphanLabel,
          deletedFrame,
          liveFrameChild,
        ],
        null,
        { repairBindings: true },
      );
      const rDeletedContainer = repaired.find(
        (el) => el.id === deletedContainer.id,
      )!;
      const rLabel = repaired.find((el) => el.id === liveOrphanLabel.id)!;
      const rChild = repaired.find((el) => el.id === liveFrameChild.id)!;

      expect(rDeletedContainer.boundElements).toEqual([]);
      expect(
        isTextElement(rLabel) ? rLabel.containerId : "not-text",
      ).toBeNull();
      expect(rLabel.angle).toBe(0.2);
      expect(rChild.frameId).toBeNull();
      expect(() =>
        validateFractionalIndices(repaired, {
          shouldThrow: true,
          includeBoundTextValidation: true,
        }),
      ).not.toThrow();

      // (d) Stale live container + mid element + live text pointing to soft-deleted container
      const staleLiveContainer = newElement({
        type: "rectangle",
        x: 0,
        y: 200,
        width: 120,
        height: 80,
        boundElements: [{ id: "stale-cross-label", type: "text" }],
        seed: 2215,
        version: 1,
        versionNonce: 2215,
        created: 1,
      }) as Mutable<ExcalidrawRectangleElement>;
      staleLiveContainer.id = "stale-live-container";

      const staleMidRect = newElement({
        type: "rectangle",
        x: 160,
        y: 200,
        width: 80,
        height: 60,
        seed: 2216,
        version: 1,
        versionNonce: 2216,
        created: 1,
      }) as Mutable<ExcalidrawRectangleElement>;
      staleMidRect.id = "stale-mid-rect";

      const deletedActualContainer = newElement({
        type: "rectangle",
        x: 320,
        y: 200,
        width: 120,
        height: 80,
        boundElements: [{ id: "stale-cross-label", type: "text" }],
        seed: 2217,
        version: 1,
        versionNonce: 2217,
        created: 1,
      }) as Mutable<ExcalidrawRectangleElement>;
      deletedActualContainer.id = "deleted-actual-container";
      deletedActualContainer.isDeleted = true;

      const staleCrossLabel = newTextElement({
        x: 340,
        y: 225,
        text: "Cross Orphan",
        containerId: deletedActualContainer.id,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 16,
        seed: 2218,
        version: 1,
        versionNonce: 2218,
        created: 1,
      }) as Mutable<ExcalidrawTextElementWithContainer>;
      staleCrossLabel.id = "stale-cross-label";

      const repairedStaleCross = restoreElements(
        [
          staleLiveContainer,
          staleMidRect,
          staleCrossLabel,
          deletedActualContainer,
        ],
        null,
        { repairBindings: true },
      );
      const rStaleLive = repairedStaleCross.find(
        (el) => el.id === staleLiveContainer.id,
      )!;
      const rCrossLabel = repairedStaleCross.find(
        (el) => el.id === staleCrossLabel.id,
      )!;
      const rDeletedActual = repairedStaleCross.find(
        (el) => el.id === deletedActualContainer.id,
      )!;

      expect(rStaleLive.boundElements).toEqual([]);
      expect(rDeletedActual.boundElements).toEqual([]);
      expect(
        isTextElement(rCrossLabel) ? rCrossLabel.containerId : "not-text",
      ).toBeNull();
      expect(() =>
        validateFractionalIndices(repairedStaleCross, {
          shouldThrow: true,
          includeBoundTextValidation: true,
        }),
      ).not.toThrow();

      // (e) Reverse-order parity for Path A and Path B (order-independence)
      const revDeletedContainer = {
        ...deletedContainer,
        boundElements: [{ id: liveOrphanLabel.id, type: "text" as const }],
      };
      const revLiveOrphanLabel = {
        ...liveOrphanLabel,
        containerId: revDeletedContainer.id,
        angle: 0.2 as Radians,
      };
      const repairedPathARev = restoreElements(
        [revLiveOrphanLabel, { ...midRect }, revDeletedContainer],
        null,
        { repairBindings: true },
      );
      expect(
        repairedPathARev.find((el) => el.id === revDeletedContainer.id)
          ?.boundElements,
      ).toEqual([]);
      const rRevPathALabel = repairedPathARev.find(
        (el) => el.id === revLiveOrphanLabel.id,
      )!;
      expect(
        isTextElement(rRevPathALabel) ? rRevPathALabel.containerId : "not-text",
      ).toBeNull();
      expect(rRevPathALabel.angle).toBe(0.2);
      expect(() =>
        validateFractionalIndices(repairedPathARev, {
          shouldThrow: true,
          includeBoundTextValidation: true,
        }),
      ).not.toThrow();

      const revStaleLive = {
        ...staleLiveContainer,
        boundElements: [{ id: staleCrossLabel.id, type: "text" as const }],
      };
      const revDeletedActual = {
        ...deletedActualContainer,
        boundElements: [{ id: staleCrossLabel.id, type: "text" as const }],
      };
      const revCrossLabel = {
        ...staleCrossLabel,
        containerId: revDeletedActual.id,
      };
      const repairedPathBRev = restoreElements(
        [revDeletedActual, revCrossLabel, { ...staleMidRect }, revStaleLive],
        null,
        { repairBindings: true },
      );
      expect(
        repairedPathBRev.find((el) => el.id === revStaleLive.id)?.boundElements,
      ).toEqual([]);
      expect(
        repairedPathBRev.find((el) => el.id === revDeletedActual.id)
          ?.boundElements,
      ).toEqual([]);
      const rRevCrossLabel = repairedPathBRev.find(
        (el) => el.id === revCrossLabel.id,
      )!;
      expect(
        isTextElement(rRevCrossLabel) ? rRevCrossLabel.containerId : "not-text",
      ).toBeNull();
      expect(() =>
        validateFractionalIndices(repairedPathBRev, {
          shouldThrow: true,
          includeBoundTextValidation: true,
        }),
      ).not.toThrow();
    });
  });

  describe("SVG export stability (export.ts, staticSvgScene.ts)", () => {
    it("exports zero-size and single-point elements with widthOrHeight: 100 without NaN/Infinity in dimensions, viewBox, or markup", async () => {
      const zeroRect = newElement({
        type: "rectangle",
        x: 50,
        y: 50,
        width: 0,
        height: 0,
        seed: 3001,
        version: 1,
        versionNonce: 3001,
        created: 1,
      }) as NonDeleted<ExcalidrawRectangleElement>;

      const singlePtLine = newLinearElement({
        type: "line",
        x: 120,
        y: 80,
        width: 0,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0)],
        seed: 3002,
        version: 1,
        versionNonce: 3002,
        created: 1,
      }) as NonDeleted<ExcalidrawLineElement>;

      const appState = getDefaultAppState();

      for (const el of [zeroRect, singlePtLine]) {
        const svg = await exportScene({
          type: "svg",
          data: {
            elements: [el],
            appState,
            files: {},
          },
          config: {
            widthOrHeight: 100,
            skipInliningFonts: true,
          },
        });

        const widthAttr = Number(svg.getAttribute("width"));
        const heightAttr = Number(svg.getAttribute("height"));
        expect(Number.isFinite(widthAttr)).toBe(true);
        expect(Number.isFinite(heightAttr)).toBe(true);
        expect(widthAttr).toBeGreaterThan(0);
        expect(heightAttr).toBeGreaterThan(0);

        const viewBox = svg.getAttribute("viewBox") ?? "";
        const viewBoxNums = viewBox.trim().split(/\s+/).map(Number);
        expect(viewBoxNums).toHaveLength(4);
        for (const n of viewBoxNums) {
          expect(Number.isFinite(n)).toBe(true);
        }
        expect(viewBoxNums[2]).toBeGreaterThan(0);
        expect(viewBoxNums[3]).toBeGreaterThan(0);

        expect(svg.outerHTML.includes("NaN")).toBe(false);
        expect(svg.outerHTML.includes("Infinity")).toBe(false);
      }
    });

    it("emits ZERO <mask> tags for unlabeled arrows and valid non-negative <mask> covering labeled arrows (including negative local coords and cropped export)", async () => {
      const appState = getDefaultAppState();

      // 1. Unlabeled arrow -> MUST NOT emit any empty <mask> tags
      const unlabeledArrow = newArrowElement({
        type: "arrow",
        x: 40,
        y: 60,
        width: 180,
        height: 40,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(180, 40)],
        endArrowhead: "arrow",
        elbowed: false,
        seed: 3101,
        version: 1,
        versionNonce: 3101,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      unlabeledArrow.id = "svg-unlabeled-arrow";

      const unlabeledSvg = await exportScene({
        type: "svg",
        data: {
          elements: [unlabeledArrow],
          appState,
          files: {},
        },
        config: {
          skipInliningFonts: true,
        },
      });
      expect(unlabeledSvg.querySelectorAll("mask")).toHaveLength(0);
      expect(unlabeledSvg.outerHTML.includes("NaN")).toBe(false);

      // 2. Labeled arrow with negative local coordinates: points [[0, 0], [-180, -90]]
      const labeledArrow = newArrowElement({
        type: "arrow",
        x: 300,
        y: 250,
        width: 180,
        height: 90,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(-180, -90)],
        endArrowhead: "arrow",
        elbowed: false,
        seed: 3102,
        version: 1,
        versionNonce: 3102,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      labeledArrow.id = "svg-neg-labeled-arrow";

      const label = newTextElement({
        x: 180,
        y: 195,
        text: "Reverse Flow",
        originalText: "Reverse Flow",
        fontSize: 20,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        containerId: labeledArrow.id,
        seed: 3103,
        version: 1,
        versionNonce: 3103,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      label.id = "svg-neg-arrow-label";
      label.width = 110;
      label.height = 25;
      labeledArrow.boundElements = [{ id: label.id, type: "text" }];

      type SvgExportConfig = Extract<
        ExportSceneOptions,
        { type: "svg" }
      >["config"];
      const labeledConfigs: readonly {
        name: string;
        config: SvgExportConfig;
        expectedVisibleMinX: number | null;
        expectedVisibleMinY: number | null;
        expectedVisibleMaxX: number | null;
        expectedVisibleMaxY: number | null;
      }[] = [
        {
          name: "auto-bounds",
          config: { skipInliningFonts: true },
          expectedVisibleMinX: 10,
          expectedVisibleMinY: 10,
          expectedVisibleMaxX: 190,
          expectedVisibleMaxY: 100,
        },
        {
          name: "cropped export (negative offsetX causing width underflow)",
          config: {
            x: 620,
            y: 450,
            width: 240,
            height: 160,
            padding: 0,
            skipInliningFonts: true,
          },
          expectedVisibleMinX: null,
          expectedVisibleMinY: null,
          expectedVisibleMaxX: null,
          expectedVisibleMaxY: null,
        },
        {
          name: "cropped export overlapping negative-coord arrow",
          config: {
            x: 220,
            y: 200,
            width: 200,
            height: 120,
            padding: 0,
            skipInliningFonts: true,
          },
          // Arrow spans world [120..300] x [160..250]; inside crop [220..420] x [200..320],
          // visible portion in SVG user space is [0..80] x [0..50].
          expectedVisibleMinX: 0,
          expectedVisibleMinY: 0,
          expectedVisibleMaxX: 80,
          expectedVisibleMaxY: 50,
        },
      ];

      for (const {
        name,
        config,
        expectedVisibleMinX,
        expectedVisibleMinY,
        expectedVisibleMaxX,
        expectedVisibleMaxY,
      } of labeledConfigs) {
        const svg = await exportScene({
          type: "svg",
          data: {
            elements: [labeledArrow, label],
            appState,
            files: {},
          },
          config,
        });

        const masks = svg.querySelectorAll("mask");
        expect(masks).toHaveLength(1);
        const mask = masks[0];
        expect(mask.getAttribute("id")).toBe(`mask-${labeledArrow.id}`);
        expect(mask.getAttribute("maskUnits")).toBe("userSpaceOnUse");

        const maskWidth = Number(mask.getAttribute("width"));
        const maskHeight = Number(mask.getAttribute("height"));
        const maskX = Number(mask.getAttribute("x") ?? "0");
        const maskY = Number(mask.getAttribute("y") ?? "0");

        assertWithContext(
          Number.isFinite(maskX) &&
            Number.isFinite(maskY) &&
            Number.isFinite(maskWidth) &&
            Number.isFinite(maskHeight),
          `${name}: mask dimensions must be finite`,
        );
        assertWithContext(
          maskWidth > 0 && maskHeight > 0,
          `${name}: mask width/height must be positive, got (${maskWidth}, ${maskHeight})`,
        );

        const rects = Array.from(mask.querySelectorAll("rect"));
        expect(rects.length).toBeGreaterThanOrEqual(2);
        const coverRect = rects[0];
        const coverX = Number(coverRect.getAttribute("x") ?? "0");
        const coverY = Number(coverRect.getAttribute("y") ?? "0");
        const coverW = Number(coverRect.getAttribute("width"));
        const coverH = Number(coverRect.getAttribute("height"));

        assertWithContext(
          coverW > 0 && coverH > 0,
          `${name}: cover rect dimensions must be positive (${coverW}, ${coverH})`,
        );

        if (
          expectedVisibleMinX !== null &&
          expectedVisibleMinY !== null &&
          expectedVisibleMaxX !== null &&
          expectedVisibleMaxY !== null
        ) {
          assertWithContext(
            maskX <= expectedVisibleMinX &&
              maskY <= expectedVisibleMinY &&
              maskX + maskWidth >= expectedVisibleMaxX &&
              maskY + maskHeight >= expectedVisibleMaxY,
            `${name}: mask [${maskX}, ${maskY}, ${maskX + maskWidth}, ${
              maskY + maskHeight
            }] must cover visible arrow region [${expectedVisibleMinX}, ${expectedVisibleMinY}, ${expectedVisibleMaxX}, ${expectedVisibleMaxY}]`,
          );
          assertWithContext(
            coverX <= expectedVisibleMinX &&
              coverY <= expectedVisibleMinY &&
              coverX + coverW >= expectedVisibleMaxX &&
              coverY + coverH >= expectedVisibleMaxY,
            `${name}: cover rect [${coverX}, ${coverY}, ${coverX + coverW}, ${
              coverY + coverH
            }] must cover visible arrow region`,
          );
        }

        expect(svg.outerHTML.includes("NaN")).toBe(false);
        expect(svg.outerHTML.includes("Infinity")).toBe(false);
      }
    });

    it("handles zero & flat-dimension SVG exports across widthOrHeight, maxWidthOrHeight, and fit:'contain'+center, plus cropped image masks, framed arrows, and far-negative rotated labeled arrows", async () => {
      const appState = getDefaultAppState();

      // (a) Zero & flat-dimension matrix (0x0, 200x0, 0x200) across widthOrHeight, maxWidthOrHeight, fit: "contain"
      const degenerateShapes: readonly NonDeleted<
        ExcalidrawRectangleElement | ExcalidrawLineElement
      >[] = [
        newElement({
          type: "rectangle",
          x: 20,
          y: 20,
          width: 0,
          height: 0,
          seed: 3201,
          version: 1,
          versionNonce: 3201,
          created: 1,
        }) as NonDeleted<ExcalidrawRectangleElement>,
        newLinearElement({
          type: "line",
          x: 20,
          y: 20,
          width: 200,
          height: 0,
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(200, 0)],
          seed: 3202,
          version: 1,
          versionNonce: 3202,
          created: 1,
        }) as NonDeleted<ExcalidrawLineElement>,
        newLinearElement({
          type: "line",
          x: 20,
          y: 20,
          width: 0,
          height: 200,
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 200)],
          seed: 3203,
          version: 1,
          versionNonce: 3203,
          created: 1,
        }) as NonDeleted<ExcalidrawLineElement>,
      ];

      type SvgConfig = Extract<ExportSceneOptions, { type: "svg" }>["config"];
      const sizeConfigs: readonly SvgConfig[] = [
        { widthOrHeight: 100, skipInliningFonts: true },
        { maxWidthOrHeight: 100, skipInliningFonts: true },
        {
          width: 200,
          height: 150,
          fit: "contain",
          position: "center",
          skipInliningFonts: true,
        },
      ];

      for (const el of degenerateShapes) {
        for (const cfg of sizeConfigs) {
          const svg = await exportScene({
            type: "svg",
            data: { elements: [el], appState, files: {} },
            config: cfg,
          });
          const w = Number(svg.getAttribute("width"));
          const h = Number(svg.getAttribute("height"));
          expect(Number.isFinite(w) && w > 0).toBe(true);
          expect(Number.isFinite(h) && h > 0).toBe(true);
          const vb = (svg.getAttribute("viewBox") ?? "")
            .trim()
            .split(/\s+/)
            .map(Number);
          expect(vb).toHaveLength(4);
          for (const v of vb) {
            expect(Number.isFinite(v)).toBe(true);
          }
          expect(svg.outerHTML.includes("NaN")).toBe(false);
          expect(svg.outerHTML.includes("Infinity")).toBe(false);
        }
      }

      // (b) Cropped image SVG <mask> with maskUnits="userSpaceOnUse" + degenerate naturalWidth: 0 guard
      const fileId = "svg-crop-file-1" as FileId;
      const tinyPngDataUrl =
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=" as DataURL;
      const files: BinaryFiles = {
        [fileId]: {
          id: fileId,
          mimeType: MIME_TYPES.png,
          dataURL: tinyPngDataUrl,
          created: 1,
        },
      };

      const croppedImg = newImageElement({
        type: "image",
        x: 40,
        y: 40,
        width: 100,
        height: 80,
        status: "saved",
        fileId,
        crop: {
          x: 250,
          y: 150,
          width: 100,
          height: 80,
          naturalWidth: 400,
          naturalHeight: 300,
        },
        roundness: { type: ROUNDNESS.ADAPTIVE_RADIUS },
        seed: 3210,
        version: 1,
        versionNonce: 3210,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawImageElement>>;
      croppedImg.id = "svg-cropped-img";

      const croppedSvg = await exportScene({
        type: "svg",
        data: { elements: [croppedImg], appState, files },
        config: { skipInliningFonts: true },
      });
      const cropMask = croppedSvg.querySelector(
        `#mask-image-crop-${croppedImg.id}`,
      );
      expect(cropMask).not.toBeNull();
      expect(cropMask?.getAttribute("maskUnits")).toBe("userSpaceOnUse");
      expect(croppedSvg.outerHTML.includes("NaN")).toBe(false);
      expect(croppedSvg.outerHTML.includes("Infinity")).toBe(false);

      const zeroNaturalCropImg = newImageElement({
        type: "image",
        x: 40,
        y: 40,
        width: 100,
        height: 80,
        status: "saved",
        fileId,
        crop: {
          x: 10,
          y: 10,
          width: 50,
          height: 50,
          naturalWidth: 0,
          naturalHeight: 0,
        },
        seed: 3211,
        version: 1,
        versionNonce: 3211,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawImageElement>>;
      zeroNaturalCropImg.id = "svg-zero-nat-crop-img";

      const zeroCropSvg = await exportScene({
        type: "svg",
        data: { elements: [zeroNaturalCropImg], appState, files },
        config: { skipInliningFonts: true },
      });
      expect(zeroCropSvg.outerHTML.includes("NaN")).toBe(false);
      expect(zeroCropSvg.outerHTML.includes("Infinity")).toBe(false);

      // (c) Framed unlabeled arrow -> 0 <mask>, framed labeled arrow -> 1 valid <mask>
      const frame = newFrameElement({
        x: 0,
        y: 0,
        width: 400,
        height: 300,
        name: "Arrow Frame",
        seed: 3220,
        version: 1,
        versionNonce: 3220,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      frame.id = "svg-arrow-frame";

      const framedUnlabeled = newArrowElement({
        type: "arrow",
        x: 40,
        y: 100,
        width: 180,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(180, 0)],
        frameId: frame.id,
        endArrowhead: "arrow",
        elbowed: false,
        seed: 3221,
        version: 1,
        versionNonce: 3221,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      framedUnlabeled.id = "svg-framed-unlabeled-arrow";

      const framedUnlabeledSvg = await exportScene({
        type: "svg",
        data: { elements: [frame, framedUnlabeled], appState, files: {} },
        config: { skipInliningFonts: true },
      });
      expect(framedUnlabeledSvg.querySelectorAll("mask")).toHaveLength(0);

      const framedLabeled = newArrowElement({
        type: "arrow",
        x: 40,
        y: 180,
        width: 220,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(220, 0)],
        frameId: frame.id,
        boundElements: [{ id: "svg-framed-label", type: "text" }],
        endArrowhead: "arrow",
        elbowed: false,
        seed: 3222,
        version: 1,
        versionNonce: 3222,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      framedLabeled.id = "svg-framed-labeled-arrow";

      const framedLabel = newTextElement({
        x: 120,
        y: 168,
        text: "Framed",
        containerId: framedLabeled.id,
        frameId: frame.id,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 16,
        seed: 3223,
        version: 1,
        versionNonce: 3223,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      framedLabel.id = "svg-framed-label";

      const framedLabeledSvg = await exportScene({
        type: "svg",
        data: {
          elements: [frame, framedLabeled, framedLabel],
          appState,
          files: {},
        },
        config: { skipInliningFonts: true },
      });
      expect(framedLabeledSvg.querySelectorAll("mask")).toHaveLength(1);
      expect(framedLabeledSvg.outerHTML.includes("NaN")).toBe(false);

      // (d) Rotated labeled arrow at far-negative world coordinates (-5000, -3000)
      const farNegArrow = newArrowElement({
        type: "arrow",
        x: -5_000,
        y: -3_000,
        width: 240,
        height: 120,
        angle: (Math.PI / 3) as Radians,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(240, 120)],
        boundElements: [{ id: "svg-far-neg-label", type: "text" }],
        endArrowhead: "arrow",
        elbowed: false,
        seed: 3230,
        version: 1,
        versionNonce: 3230,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      farNegArrow.id = "svg-far-neg-arrow";

      const farNegLabel = newTextElement({
        x: -4_920,
        y: -2_950,
        text: "Far Negative",
        containerId: farNegArrow.id,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 18,
        seed: 3231,
        version: 1,
        versionNonce: 3231,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      farNegLabel.id = "svg-far-neg-label";

      const farNegSvg = await exportScene({
        type: "svg",
        data: { elements: [farNegArrow, farNegLabel], appState, files: {} },
        config: { skipInliningFonts: true },
      });
      const farMasks = farNegSvg.querySelectorAll("mask");
      expect(farMasks).toHaveLength(1);
      expect(farMasks[0].getAttribute("maskUnits")).toBe("userSpaceOnUse");
      expect(Number(farMasks[0].getAttribute("width"))).toBeGreaterThan(0);
      expect(Number(farMasks[0].getAttribute("height"))).toBeGreaterThan(0);
      expect(farNegSvg.outerHTML.includes("NaN")).toBe(false);
      expect(farNegSvg.outerHTML.includes("Infinity")).toBe(false);

      // (e) 600x0 labeled arrow rotated Math.PI / 2 (vertical span must not be clipped by mask)
      const rotatedTallArrow = newArrowElement({
        type: "arrow",
        x: 0,
        y: 0,
        width: 600,
        height: 0,
        angle: (Math.PI / 2) as Radians,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(600, 0)],
        boundElements: [{ id: "svg-rot90-label", type: "text" }],
        endArrowhead: "arrow",
        elbowed: false,
        seed: 3240,
        version: 1,
        versionNonce: 3240,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      rotatedTallArrow.id = "svg-rot90-arrow";

      const rotatedTallLabel = newTextElement({
        x: 270,
        y: -10,
        text: "Vertical",
        containerId: rotatedTallArrow.id,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 18,
        seed: 3241,
        version: 1,
        versionNonce: 3241,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      rotatedTallLabel.id = "svg-rot90-label";

      const rot90Svg = await exportScene({
        type: "svg",
        data: {
          elements: [rotatedTallArrow, rotatedTallLabel],
          appState,
          files: {},
        },
        config: { skipInliningFonts: true },
      });
      const rot90Masks = rot90Svg.querySelectorAll("mask");
      expect(rot90Masks).toHaveLength(1);
      const rot90MaskRect = rot90Masks[0].querySelector("rect");
      expect(rot90Masks[0].getAttribute("maskUnits")).toBe("userSpaceOnUse");
      expect(Number(rot90Masks[0].getAttribute("height"))).toBeGreaterThan(600);
      expect(Number(rot90MaskRect?.getAttribute("height"))).toBeGreaterThan(
        600,
      );
      expect(rot90Svg.outerHTML.includes("NaN")).toBe(false);
      expect(rot90Svg.outerHTML.includes("Infinity")).toBe(false);
    });
  });
});
