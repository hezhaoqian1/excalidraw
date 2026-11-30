import { vi } from "vitest";

import { DEFAULT_FONT_FAMILY, arrayToMap } from "@excalidraw/common";
import { pointFrom } from "@excalidraw/math";

import type { Bounds } from "@excalidraw/common";
import type { Mutable } from "@excalidraw/common/utility-types";
import type {
  NormalizedZoomValue,
  PointerDownState,
} from "@excalidraw/excalidraw/types";
import type { GlobalPoint, LocalPoint, Radians } from "@excalidraw/math";

import { Scene } from "../../src/Scene";
import {
  bindPointToSnapToElementOutline,
  getBindingGap,
  getHeadingForElbowArrowSnap,
  unbindBindingElement,
  updateBoundElements,
  updateBoundPoint,
} from "../../src/binding";
import { distanceToElement } from "../../src/distance";
import { ElementsDelta } from "../../src/delta";
import { dragSelectedElements } from "../../src/dragElements";
import { BASE_PADDING, updateElbowArrowPoints } from "../../src/elbowArrow";
import { syncInvalidIndices } from "../../src/fractionalIndex";
import {
  HEADING_DOWN,
  HEADING_LEFT,
  HEADING_RIGHT,
  HEADING_UP,
  headingForPointFromElement,
} from "../../src/heading";
import {
  newArrowElement,
  newElement,
  newLinearElement,
  newTextElement,
} from "../../src/newElement";
import {
  getNextSingleWidthAndHeightFromPointer,
  measureFontSizeFromWidth,
  resizeMultipleElements,
  resizeSingleElement,
  resizeSingleTextElement,
  transformElements,
} from "../../src/resizeElements";
import {
  isArrowElement,
  isBindableElement,
  isElbowArrow,
} from "../../src/typeChecks";

import type { ApplyToOptions } from "../../src/delta";
import type { Heading } from "../../src/heading";
import type { TransformHandleDirection } from "../../src/transformHandles";
import type {
  ElementsMap,
  ExcalidrawArrowElement,
  ExcalidrawDiamondElement,
  ExcalidrawElbowArrowElement,
  ExcalidrawElement,
  ExcalidrawEllipseElement,
  ExcalidrawLineElement,
  ExcalidrawRectangleElement,
  ExcalidrawTextElement,
  ExcalidrawTextElementWithContainer,
  FixedSegment,
  FontFamilyValues,
  NonDeleted,
  NonDeletedExcalidrawElement,
  NonDeletedSceneElementsMap,
  SceneElementsMap,
} from "../../src/types";

const ALL_EIGHT_HANDLES: readonly TransformHandleDirection[] = [
  "n",
  "s",
  "e",
  "w",
  "ne",
  "nw",
  "se",
  "sw",
];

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

const assertLinearElementFinite = (
  el: ExcalidrawLineElement | ExcalidrawArrowElement,
  context: string,
): void => {
  assertWithContext(Number.isFinite(el.x), `${context}: x=${el.x}`);
  assertWithContext(Number.isFinite(el.y), `${context}: y=${el.y}`);
  assertWithContext(Number.isFinite(el.width), `${context}: width=${el.width}`);
  assertWithContext(
    Number.isFinite(el.height),
    `${context}: height=${el.height}`,
  );
  for (let i = 0; i < el.points.length; i++) {
    const [px, py] = el.points[i];
    assertWithContext(
      Number.isFinite(px) && Number.isFinite(py),
      `${context}: points[${i}]=(${px}, ${py})`,
    );
  }
};

const assertOrthogonalFiniteElbowPoints = (
  points: readonly LocalPoint[] | undefined,
  context: string,
): void => {
  assertWithContext(
    Array.isArray(points) && points.length >= 2,
    `${context}: expected >= 2 points, got ${points?.length ?? "undefined"}`,
  );
  if (!points) {
    return;
  }
  for (let i = 0; i < points.length; i++) {
    const [x, y] = points[i];
    assertWithContext(
      Number.isFinite(x) && Number.isFinite(y),
      `${context}: point[${i}]=(${x}, ${y}) is not finite`,
    );
    if (i > 0) {
      const [prevX, prevY] = points[i - 1];
      const isHoriz = Math.abs(y - prevY) < 1e-4;
      const isVert = Math.abs(x - prevX) < 1e-4;
      assertWithContext(
        isHoriz || isVert,
        `${context}: segment ${
          i - 1
        }->${i} (${prevX},${prevY})->(${x},${y}) is not orthogonal`,
      );
    }
  }
};

describe("PR-1C: Zero-Dim Resize, Binding/Heading, Elbow Arrow & Undo/Redo Hardening Suite", () => {
  describe("zero-dim resize & single bound-arrow unbinding (resizeElements.ts)", () => {
    it("multi-select resizes two collinear horizontal lines (height = 0) across all 8 handles x aspect ratio without NaN/Infinity and preserves 0-height", () => {
      for (const handle of ALL_EIGHT_HANDLES) {
        for (const shouldMaintainAspectRatio of [false, true]) {
          const line1 = newLinearElement({
            type: "line",
            x: 0,
            y: 100,
            width: 80,
            height: 0,
            points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(80, 0)],
            seed: 101,
            version: 1,
            versionNonce: 101,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
          line1.id = "collinear-h-1";

          const line2 = newLinearElement({
            type: "line",
            x: 120,
            y: 100,
            width: 80,
            height: 0,
            points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(80, 0)],
            seed: 102,
            version: 1,
            versionNonce: 102,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
          line2.id = "collinear-h-2";

          const scene = new Scene(syncInvalidIndices([line1, line2]));
          const elementsMap = scene.getNonDeletedElementsMap();
          const originalElementsMap = new Map(
            scene.getNonDeletedElements().map((el) => [el.id, { ...el }]),
          ) as ElementsMap;

          resizeMultipleElements(
            [line1, line2],
            elementsMap,
            handle,
            scene,
            originalElementsMap,
            {
              nextWidth: 260,
              nextHeight: 60,
              shouldMaintainAspectRatio,
            },
          );

          const ctx = `horizontal multi-resize handle=${handle} maintainAR=${shouldMaintainAspectRatio}`;
          assertLinearElementFinite(line1, `${ctx} line1`);
          assertLinearElementFinite(line2, `${ctx} line2`);
          assertWithContext(
            line1.height === 0 && line2.height === 0,
            `${ctx}: expected 0 height preserved, got (${line1.height}, ${line2.height})`,
          );
          for (const pt of [...line1.points, ...line2.points]) {
            assertWithContext(
              pt[1] === 0,
              `${ctx}: expected y-axis preserved at 0, got ${pt[1]}`,
            );
          }
        }
      }
    });

    it("multi-select resizes two collinear vertical lines (width = 0) across all 8 handles x aspect ratio without NaN/Infinity and preserves 0-width", () => {
      for (const handle of ALL_EIGHT_HANDLES) {
        for (const shouldMaintainAspectRatio of [false, true]) {
          const line1 = newLinearElement({
            type: "line",
            x: 100,
            y: 0,
            width: 0,
            height: 80,
            points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 80)],
            seed: 111,
            version: 1,
            versionNonce: 111,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
          line1.id = "collinear-v-1";

          const line2 = newLinearElement({
            type: "line",
            x: 100,
            y: 120,
            width: 0,
            height: 80,
            points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 80)],
            seed: 112,
            version: 1,
            versionNonce: 112,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
          line2.id = "collinear-v-2";

          const scene = new Scene(syncInvalidIndices([line1, line2]));
          const elementsMap = scene.getNonDeletedElementsMap();
          const originalElementsMap = new Map(
            scene.getNonDeletedElements().map((el) => [el.id, { ...el }]),
          ) as ElementsMap;

          resizeMultipleElements(
            [line1, line2],
            elementsMap,
            handle,
            scene,
            originalElementsMap,
            {
              nextWidth: 60,
              nextHeight: 260,
              shouldMaintainAspectRatio,
            },
          );

          const ctx = `vertical multi-resize handle=${handle} maintainAR=${shouldMaintainAspectRatio}`;
          assertLinearElementFinite(line1, `${ctx} line1`);
          assertLinearElementFinite(line2, `${ctx} line2`);
          assertWithContext(
            line1.width === 0 && line2.width === 0,
            `${ctx}: expected 0 width preserved, got (${line1.width}, ${line2.width})`,
          );
          for (const pt of [...line1.points, ...line2.points]) {
            assertWithContext(
              pt[0] === 0,
              `${ctx}: expected x-axis preserved at 0, got ${pt[0]}`,
            );
          }
        }
      }
    });

    it("single-resizes a 3-point collinear horizontal line via e, w, and se without NaN/Infinity", () => {
      for (const handle of ["e", "w", "se"] as const) {
        for (const shouldMaintainAspectRatio of [false, true]) {
          const line = newLinearElement({
            type: "line",
            x: 50,
            y: 100,
            width: 100,
            height: 0,
            points: [
              pointFrom<LocalPoint>(0, 0),
              pointFrom<LocalPoint>(50, 0),
              pointFrom<LocalPoint>(100, 0),
            ],
            seed: 121,
            version: 1,
            versionNonce: 121,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
          line.id = "collinear-3pt";

          const scene = new Scene(syncInvalidIndices([line]));
          const origLine = { ...line };
          const originalElementsMap = new Map([
            [line.id, origLine],
          ]) as ElementsMap;

          resizeSingleElement(
            180,
            40,
            line,
            origLine,
            originalElementsMap,
            scene,
            handle,
            { shouldMaintainAspectRatio },
          );

          const ctx = `3pt-horizontal direct resize handle=${handle} maintainAR=${shouldMaintainAspectRatio}`;
          assertLinearElementFinite(line, ctx);

          // Also exercise full transformElements pointer path
          const line2 = newLinearElement({
            type: "line",
            x: 50,
            y: 100,
            width: 100,
            height: 0,
            points: [
              pointFrom<LocalPoint>(0, 0),
              pointFrom<LocalPoint>(50, 0),
              pointFrom<LocalPoint>(100, 0),
            ],
            seed: 122,
            version: 1,
            versionNonce: 122,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
          line2.id = "collinear-3pt-ptr";

          const scene2 = new Scene(syncInvalidIndices([line2]));
          const origMap2 = new Map<string, NonDeletedExcalidrawElement>([
            [line2.id, { ...line2 }],
          ]);
          transformElements(
            origMap2,
            handle,
            [line2],
            scene2,
            false,
            false,
            shouldMaintainAspectRatio,
            handle === "w" ? 10 : 230,
            130,
            100,
            100,
          );
          assertLinearElementFinite(line2, `${ctx} transformElements`);
        }
      }
    });

    it("guards bound text fontSize against NaN/Infinity when resizing a vertical arrow (width = 0) with shouldMaintainAspectRatio: true", () => {
      for (const resizeCase of [
        { handle: "s" as const, nextWidth: 0, nextHeight: 180 },
        { handle: "se" as const, nextWidth: 40, nextHeight: 180 },
      ]) {
        const arrow = newArrowElement({
          type: "arrow",
          x: 100,
          y: 50,
          width: 0,
          height: 100,
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 100)],
          endArrowhead: "arrow",
          elbowed: false,
          seed: 151,
          version: 1,
          versionNonce: 151,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
        arrow.id = `vert-labeled-arrow-${resizeCase.handle}`;

        const label = newTextElement({
          x: 70,
          y: 88,
          text: "Vertical",
          originalText: "Vertical",
          fontSize: 20,
          fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
          containerId: arrow.id,
          seed: 152,
          version: 1,
          versionNonce: 152,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
        label.id = `vert-arrow-label-${resizeCase.handle}`;
        label.width = 60;
        label.height = 25;
        arrow.boundElements = [{ id: label.id, type: "text" }];

        const scene = new Scene(syncInvalidIndices([arrow, label]));
        const origArrow = { ...arrow };
        const origMap = new Map(
          scene.getNonDeletedElements().map((el) => [el.id, { ...el }]),
        ) as ElementsMap;

        resizeSingleElement(
          resizeCase.nextWidth,
          resizeCase.nextHeight,
          arrow,
          origArrow,
          origMap,
          scene,
          resizeCase.handle,
          { shouldMaintainAspectRatio: true },
        );

        assertLinearElementFinite(
          arrow,
          `vertical labeled arrow handle=${resizeCase.handle}`,
        );
        expect(Number.isFinite(label.fontSize)).toBe(true);
        expect(label.fontSize).toBeGreaterThan(0);
        expect(Number.isFinite(label.x)).toBe(true);
        expect(Number.isFinite(label.y)).toBe(true);
      }
    });

    it("cleans both start and end target boundElements when resizing a both-ends-bound arrow and stays symmetric across Undo/Redo", () => {
      const startRect = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        boundElements: [{ id: "bound-arrow-1", type: "arrow" }],
        seed: 201,
        version: 1,
        versionNonce: 201,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      startRect.id = "start-rect";

      const endRect = newElement({
        type: "rectangle",
        x: 300,
        y: 0,
        width: 100,
        height: 100,
        boundElements: [{ id: "bound-arrow-1", type: "arrow" }],
        seed: 202,
        version: 1,
        versionNonce: 202,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      endRect.id = "end-rect";

      const arrow = newArrowElement({
        type: "arrow",
        x: 106,
        y: 40,
        width: 188,
        height: 20,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(188, 20)],
        endArrowhead: "arrow",
        elbowed: false,
        seed: 203,
        version: 1,
        versionNonce: 203,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arrow.id = "bound-arrow-1";
      arrow.startBinding = {
        elementId: startRect.id,
        fixedPoint: [1, 0.4],
        mode: "orbit",
      };
      arrow.endBinding = {
        elementId: endRect.id,
        fixedPoint: [0, 0.6],
        mode: "orbit",
      };

      const scene = new Scene(syncInvalidIndices([startRect, endRect, arrow]));
      const beforeMap = new Map(
        scene.getElementsIncludingDeleted().map((el) => [el.id, { ...el }]),
      ) as SceneElementsMap;

      const origArrow = { ...arrow };
      const originalElementsMap = new Map(
        scene.getNonDeletedElements().map((el) => [el.id, { ...el }]),
      ) as ElementsMap;

      resizeSingleElement(
        260,
        50,
        arrow,
        origArrow,
        originalElementsMap,
        scene,
        "se",
      );

      expect(arrow.startBinding).toBeNull();
      expect(arrow.endBinding).toBeNull();
      expect(
        (startRect.boundElements ?? []).some((b) => b.id === arrow.id),
      ).toBe(false);
      // Regression check: endRect must NOT retain a dangling arrow reference!
      expect((endRect.boundElements ?? []).some((b) => b.id === arrow.id)).toBe(
        false,
      );

      // Verify Undo/Redo symmetry via ElementsDelta
      const afterMap = new Map(
        scene.getElementsMapIncludingDeleted(),
      ) as SceneElementsMap;
      const redoDelta = ElementsDelta.calculate(beforeMap, afterMap);
      const undoDelta = redoDelta.inverse();

      const [undoneMap, undoVisible] = undoDelta.applyTo(afterMap, beforeMap);
      expect(undoVisible).toBe(true);
      const undoneArrow = undoneMap.get(arrow.id) as ExcalidrawArrowElement;
      const undoneStart = undoneMap.get(
        startRect.id,
      ) as ExcalidrawRectangleElement;
      const undoneEnd = undoneMap.get(endRect.id) as ExcalidrawRectangleElement;

      expect(undoneArrow.startBinding?.elementId).toBe(startRect.id);
      expect(undoneArrow.endBinding?.elementId).toBe(endRect.id);
      expect(
        (undoneStart.boundElements ?? []).some((b) => b.id === arrow.id),
      ).toBe(true);
      expect(
        (undoneEnd.boundElements ?? []).some((b) => b.id === arrow.id),
      ).toBe(true);
      assertLinearElementFinite(undoneArrow, "undone bound arrow");

      const [redoneMap, redoVisible] = redoDelta.applyTo(undoneMap, beforeMap);
      expect(redoVisible).toBe(true);
      const redoneArrow = redoneMap.get(arrow.id) as ExcalidrawArrowElement;
      const redoneStart = redoneMap.get(
        startRect.id,
      ) as ExcalidrawRectangleElement;
      const redoneEnd = redoneMap.get(endRect.id) as ExcalidrawRectangleElement;

      expect(redoneArrow.startBinding).toBeNull();
      expect(redoneArrow.endBinding).toBeNull();
      expect(
        (redoneStart.boundElements ?? []).some((b) => b.id === arrow.id),
      ).toBe(false);
      expect(
        (redoneEnd.boundElements ?? []).some((b) => b.id === arrow.id),
      ).toBe(false);
      assertLinearElementFinite(redoneArrow, "redone bound arrow");
    });

    it("guards all remaining zero-dim resizeElements.ts sites (measureFontSizeFromWidth, resizeSingleTextElement, minSize+AR, getNextSingleWidthAndHeightFromPointer, resizeMultipleElements shapes)", () => {
      // 1. measureFontSizeFromWidth with width === 0 (standalone text & 0-width container)
      const zeroWidthText = newTextElement({
        x: 10,
        y: 10,
        text: "Zero",
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 20,
        seed: 251,
        version: 1,
        versionNonce: 251,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      zeroWidthText.id = "zero-w-text";
      zeroWidthText.width = 0;

      const textMap = arrayToMap([zeroWidthText]) as ElementsMap;
      const measuredStandalone = measureFontSizeFromWidth(
        zeroWidthText,
        textMap,
        120,
      );
      if (measuredStandalone !== null) {
        expect(Number.isFinite(measuredStandalone.size)).toBe(true);
        expect(measuredStandalone.size).toBeGreaterThan(0);
      }

      const zeroContainer = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 0,
        height: 80,
        boundElements: [{ id: "zero-c-text", type: "text" }],
        seed: 252,
        version: 1,
        versionNonce: 252,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      zeroContainer.id = "zero-c-rect";

      const boundZeroText = newTextElement({
        x: 0,
        y: 20,
        text: "BoundZero",
        containerId: zeroContainer.id,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 20,
        seed: 253,
        version: 1,
        versionNonce: 253,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      boundZeroText.id = "zero-c-text";
      boundZeroText.width = 0;

      const boundTextMap = arrayToMap([
        zeroContainer,
        boundZeroText,
      ]) as ElementsMap;
      const measuredBound = measureFontSizeFromWidth(
        boundZeroText,
        boundTextMap,
        120,
      );
      if (measuredBound !== null) {
        expect(Number.isFinite(measuredBound.size)).toBe(true);
        expect(measuredBound.size).toBeGreaterThan(0);
      }

      // 2. resizeSingleTextElement with width === 0 / height === 0 / 0x0
      for (const dims of [
        [0, 25],
        [80, 0],
        [0, 0],
      ] as const) {
        for (const handle of ["se", "nw", "e", "s"] as const) {
          const t = newTextElement({
            x: 50,
            y: 50,
            text: "T",
            fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
            fontSize: 20,
            seed: 254,
            version: 1,
            versionNonce: 254,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
          t.id = `rst-${dims[0]}x${dims[1]}-${handle}`;
          t.width = dims[0];
          t.height = dims[1];

          const scene = new Scene(syncInvalidIndices([t]));
          const origT = { ...t };
          resizeSingleTextElement(origT, t, scene, handle, false, 120, 40);
          expect(Number.isFinite(t.x)).toBe(true);
          expect(Number.isFinite(t.y)).toBe(true);
          expect(Number.isFinite(t.width)).toBe(true);
          expect(Number.isFinite(t.height)).toBe(true);
          expect(Number.isFinite(t.fontSize)).toBe(true);
          expect(t.fontSize).toBeGreaterThan(0);
        }
      }

      // 3. minSize + shouldMaintainAspectRatio: true on 0x100 rect & 100x0 ellipse
      for (const spec of [
        { type: "rectangle" as const, w: 0, h: 100 },
        { type: "ellipse" as const, w: 100, h: 0 },
      ]) {
        for (const handle of ["e", "s", "se", "nw"] as const) {
          const shape = newElement({
            type: spec.type,
            x: 40,
            y: 40,
            width: spec.w,
            height: spec.h,
            seed: 255,
            version: 1,
            versionNonce: 255,
            created: 1,
          }) as Mutable<
            NonDeleted<ExcalidrawRectangleElement | ExcalidrawEllipseElement>
          >;
          shape.id = `minsize-${spec.type}-${handle}`;
          const scene = new Scene(syncInvalidIndices([shape]));
          const orig = { ...shape };
          const origMap = new Map([[shape.id, orig]]) as ElementsMap;

          resizeSingleElement(2, 2, shape, orig, origMap, scene, handle, {
            shouldMaintainAspectRatio: true,
          });
          expect(Number.isFinite(shape.x)).toBe(true);
          expect(Number.isFinite(shape.y)).toBe(true);
          expect(Number.isFinite(shape.width)).toBe(true);
          expect(Number.isFinite(shape.height)).toBe(true);
        }
      }

      // 4. getNextSingleWidthAndHeightFromPointer on 0x128 vertical & 128x0 horizontal 2-point lines
      const pointerHandles: readonly TransformHandleDirection[] = [
        "n",
        "s",
        "e",
        "w",
        "sw",
        "ne",
      ];
      for (const lineSpec of [
        { name: "vertical-0x128", w: 0, h: 128 },
        { name: "horizontal-128x0", w: 128, h: 0 },
      ]) {
        const line = newLinearElement({
          type: "line",
          x: 100,
          y: 100,
          width: lineSpec.w,
          height: lineSpec.h,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(lineSpec.w, lineSpec.h),
          ],
          seed: 256,
          version: 1,
          versionNonce: 256,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
        line.id = `ptr-${lineSpec.name}`;
        const origLine = { ...line };

        for (const handle of pointerHandles) {
          for (const shouldMaintainAspectRatio of [false, true]) {
            const { nextWidth, nextHeight } =
              getNextSingleWidthAndHeightFromPointer(
                line,
                origLine,
                handle,
                160,
                180,
                { shouldMaintainAspectRatio },
              );
            assertWithContext(
              Number.isFinite(nextWidth) && Number.isFinite(nextHeight),
              `getNextSingleWidthAndHeightFromPointer ${lineSpec.name} handle=${handle} ar=${shouldMaintainAspectRatio} returned (${nextWidth}, ${nextHeight})`,
            );
          }
        }
      }

      // 5. resizeMultipleElements on zero-width & zero-height shapes (0x100, 100x0) with AR true/false
      for (const handle of ALL_EIGHT_HANDLES) {
        for (const shouldMaintainAspectRatio of [false, true]) {
          const s1 = newElement({
            type: "rectangle",
            x: 0,
            y: 0,
            width: 0,
            height: 100,
            seed: 260,
            version: 1,
            versionNonce: 260,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
          s1.id = "multi-zero-rect-1";

          const s2 = newElement({
            type: "ellipse",
            x: 0,
            y: 120,
            width: 0,
            height: 80,
            seed: 261,
            version: 1,
            versionNonce: 261,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawEllipseElement>>;
          s2.id = "multi-zero-ellipse-2";

          const s3 = newElement({
            type: "rectangle",
            x: 20,
            y: 50,
            width: 100,
            height: 0,
            seed: 262,
            version: 1,
            versionNonce: 262,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
          s3.id = "multi-zero-h-rect-3";

          const s4 = newElement({
            type: "ellipse",
            x: 140,
            y: 50,
            width: 80,
            height: 0,
            seed: 263,
            version: 1,
            versionNonce: 263,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawEllipseElement>>;
          s4.id = "multi-zero-h-ellipse-4";

          for (const pair of [
            [s1, s2],
            [s3, s4],
          ]) {
            const scene = new Scene(syncInvalidIndices(pair));
            const origMap = new Map(
              scene.getNonDeletedElements().map((el) => [el.id, { ...el }]),
            ) as ElementsMap;
            resizeMultipleElements(
              pair,
              scene.getNonDeletedElementsMap(),
              handle,
              scene,
              origMap,
              {
                nextWidth: 180,
                nextHeight: 160,
                shouldMaintainAspectRatio,
              },
            );
            for (const el of pair) {
              assertWithContext(
                Number.isFinite(el.x) &&
                  Number.isFinite(el.y) &&
                  Number.isFinite(el.width) &&
                  Number.isFinite(el.height),
                `resizeMultipleElements zero-dim shape ${el.id} handle=${handle} ar=${shouldMaintainAspectRatio} produced non-finite (${el.x}, ${el.y}, ${el.width}, ${el.height})`,
              );
            }
          }
        }
      }
    });
  });

  describe("binding & heading edge cases (binding.ts, heading.ts)", () => {
    it("updateBoundPoint keeps arrow endpoint on outer outline when outline coordinate sits exactly on x === 0 or y === 0", () => {
      // Case 1: outlinePoint[0] === 0
      const rectX = newElement({
        type: "rectangle",
        x: -106,
        y: 100,
        width: 100,
        height: 100,
        strokeWidth: 2,
        roundness: null,
        seed: 301,
        version: 1,
        versionNonce: 301,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rectX.id = "rect-outline-x0";
      expect(rectX.x + rectX.width + getBindingGap(rectX)).toBe(0);

      const otherRectX = newElement({
        type: "rectangle",
        x: 200,
        y: 100,
        width: 100,
        height: 100,
        strokeWidth: 2,
        roundness: null,
        seed: 302,
        version: 1,
        versionNonce: 302,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      otherRectX.id = "other-rect-x0";

      const arrowX = newArrowElement({
        type: "arrow",
        x: 0,
        y: 125,
        width: 194,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(194, 0)],
        endArrowhead: "arrow",
        elbowed: false,
        seed: 303,
        version: 1,
        versionNonce: 303,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arrowX.id = "arrow-x0";
      // Use 0.25 (avoiding normalizeFixedPoint's intentional 0.5 -> 0.5001 shift)
      arrowX.startBinding = {
        elementId: rectX.id,
        fixedPoint: [0.25, 0.25],
        mode: "orbit",
      };
      arrowX.endBinding = {
        elementId: otherRectX.id,
        fixedPoint: [0.25, 0.25],
        mode: "orbit",
      };

      const mapX = arrayToMap([rectX, otherRectX, arrowX]) as ElementsMap;
      const updatedStartX = updateBoundPoint(
        arrowX,
        "startBinding",
        arrowX.startBinding,
        rectX,
        mapX,
      );
      expect(updatedStartX).not.toBeNull();
      if (updatedStartX) {
        const globalX = arrowX.x + updatedStartX[0];
        const globalY = arrowX.y + updatedStartX[1];
        // Must stay on outline x === 0 (NOT jump to interior focusPoint x = -81!)
        expect(Math.abs(globalX)).toBeLessThan(1e-3);
        expect(Math.abs(globalY - 125)).toBeLessThan(1e-3);
      }

      // Case 2: outlinePoint[1] === 0
      const rectY = newElement({
        type: "rectangle",
        x: 100,
        y: -106,
        width: 100,
        height: 100,
        strokeWidth: 2,
        roundness: null,
        seed: 311,
        version: 1,
        versionNonce: 311,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rectY.id = "rect-outline-y0";
      expect(rectY.y + rectY.height + getBindingGap(rectY)).toBe(0);

      const otherRectY = newElement({
        type: "rectangle",
        x: 100,
        y: 200,
        width: 100,
        height: 100,
        strokeWidth: 2,
        roundness: null,
        seed: 312,
        version: 1,
        versionNonce: 312,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      otherRectY.id = "other-rect-y0";

      const arrowY = newArrowElement({
        type: "arrow",
        x: 125,
        y: 0,
        width: 0,
        height: 194,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 194)],
        endArrowhead: "arrow",
        elbowed: false,
        seed: 313,
        version: 1,
        versionNonce: 313,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arrowY.id = "arrow-y0";
      arrowY.startBinding = {
        elementId: rectY.id,
        fixedPoint: [0.25, 0.25],
        mode: "orbit",
      };
      arrowY.endBinding = {
        elementId: otherRectY.id,
        fixedPoint: [0.25, 0.25],
        mode: "orbit",
      };

      const mapY = arrayToMap([rectY, otherRectY, arrowY]) as ElementsMap;
      const updatedStartY = updateBoundPoint(
        arrowY,
        "startBinding",
        arrowY.startBinding,
        rectY,
        mapY,
      );
      expect(updatedStartY).not.toBeNull();
      if (updatedStartY) {
        const globalX = arrowY.x + updatedStartY[0];
        const globalY = arrowY.y + updatedStartY[1];
        // Must stay on outline y === 0 (NOT jump to interior focusPoint y = -81!)
        expect(Math.abs(globalX - 125)).toBeLessThan(1e-3);
        expect(Math.abs(globalY)).toBeLessThan(1e-3);
      }
    });

    it("getHeadingForElbowArrowSnap returns HEADING_UP/HEADING_LEFT on wide/tall rect edges with distance === 0 and never throws on exact diamond vertices", () => {
      // Wide 400x40 rect: top edge point (300, 0) has distance === 0 to outline
      const wideRect = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 400,
        height: 40,
        roundness: null,
        seed: 321,
        version: 1,
        versionNonce: 321,
        created: 1,
      }) as NonDeleted<ExcalidrawRectangleElement>;
      const wideMap = arrayToMap([wideRect]) as ElementsMap;
      const wideAabb: Bounds = [0, 0, 400, 40];
      const topEdgePt = pointFrom<GlobalPoint>(300, 0);

      const wideHeading = getHeadingForElbowArrowSnap(
        topEdgePt,
        pointFrom<GlobalPoint>(300, -100),
        wideRect,
        wideAabb,
        topEdgePt,
        wideMap,
      );
      expect(wideHeading).toEqual(HEADING_UP);

      // Tall 40x400 rect: left edge point (0, 300) has distance === 0 to outline
      const tallRect = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 40,
        height: 400,
        roundness: null,
        seed: 322,
        version: 1,
        versionNonce: 322,
        created: 1,
      }) as NonDeleted<ExcalidrawRectangleElement>;
      const tallMap = arrayToMap([tallRect]) as ElementsMap;
      const tallAabb: Bounds = [0, 0, 40, 400];
      const leftEdgePt = pointFrom<GlobalPoint>(0, 300);

      const tallHeading = getHeadingForElbowArrowSnap(
        leftEdgePt,
        pointFrom<GlobalPoint>(-100, 300),
        tallRect,
        tallAabb,
        leftEdgePt,
        tallMap,
      );
      expect(tallHeading).toEqual(HEADING_LEFT);

      // Diamond exact vertices (distance === 0) must never throw invariant
      const diamond = newElement({
        type: "diamond",
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        roundness: null,
        seed: 323,
        version: 1,
        versionNonce: 323,
        created: 1,
      }) as NonDeleted<ExcalidrawDiamondElement>;
      const diamondMap = arrayToMap([diamond]) as ElementsMap;
      const diamondAabb: Bounds = [0, 0, 100, 100];

      const vertexExpectations: readonly {
        pt: GlobalPoint;
        other: GlobalPoint;
        expected: Heading;
      }[] = [
        {
          pt: pointFrom<GlobalPoint>(50, 0),
          other: pointFrom<GlobalPoint>(50, -80),
          expected: HEADING_UP,
        },
        {
          pt: pointFrom<GlobalPoint>(100, 50),
          other: pointFrom<GlobalPoint>(180, 50),
          expected: HEADING_RIGHT,
        },
        {
          pt: pointFrom<GlobalPoint>(50, 100),
          other: pointFrom<GlobalPoint>(50, 180),
          expected: HEADING_DOWN,
        },
        {
          pt: pointFrom<GlobalPoint>(0, 50),
          other: pointFrom<GlobalPoint>(-80, 50),
          expected: HEADING_LEFT,
        },
      ];

      for (const { pt, other, expected } of vertexExpectations) {
        const heading = getHeadingForElbowArrowSnap(
          pt,
          other,
          diamond,
          diamondAabb,
          pt,
          diamondMap,
        );
        expect(heading).toEqual(expected);
      }

      // Diamond exact center (50, 50) & zero-dim diamonds (0x100, 100x0, 0x0) must NOT throw invariant
      const isValidHeading = (h: Heading): boolean =>
        (h[0] === 1 && h[1] === 0) ||
        (h[0] === -1 && h[1] === 0) ||
        (h[0] === 0 && h[1] === 1) ||
        (h[0] === 0 && h[1] === -1);

      const centerPt = pointFrom<GlobalPoint>(50, 50);
      const centerHeading = getHeadingForElbowArrowSnap(
        centerPt,
        pointFrom<GlobalPoint>(50, -50),
        diamond,
        diamondAabb,
        pointFrom<GlobalPoint>(50, 5),
        diamondMap,
      );
      expect(isValidHeading(centerHeading)).toBe(true);

      const degenerateDiamonds: readonly {
        name: string;
        width: number;
        height: number;
        pt: GlobalPoint;
      }[] = [
        {
          name: "0x100",
          width: 0,
          height: 100,
          pt: pointFrom<GlobalPoint>(0, 50),
        },
        {
          name: "100x0",
          width: 100,
          height: 0,
          pt: pointFrom<GlobalPoint>(50, 0),
        },
        {
          name: "0x0",
          width: 0,
          height: 0,
          pt: pointFrom<GlobalPoint>(0, 0),
        },
      ];

      for (const spec of degenerateDiamonds) {
        const degenDiamond = newElement({
          type: "diamond",
          x: 0,
          y: 0,
          width: spec.width,
          height: spec.height,
          roundness: null,
          seed: 325,
          version: 1,
          versionNonce: 325,
          created: 1,
        }) as NonDeleted<ExcalidrawDiamondElement>;
        const degenMap = arrayToMap([degenDiamond]) as ElementsMap;
        const degenAabb: Bounds = [0, 0, spec.width, spec.height];
        const heading = getHeadingForElbowArrowSnap(
          spec.pt,
          pointFrom<GlobalPoint>(100, 100),
          degenDiamond,
          degenAabb,
          pointFrom<GlobalPoint>(spec.pt[0] + 1, spec.pt[1] + 1),
          degenMap,
        );
        expect(isValidHeading(heading)).toBe(true);
      }
    });

    it("unbindBindingElement and updateBoundPoint (extractBinding) do not throw when a referenced elementId is missing from elementsMap", () => {
      const validRect = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        seed: 331,
        version: 1,
        versionNonce: 331,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      validRect.id = "valid-rect";

      const arrow = newArrowElement({
        type: "arrow",
        x: 106,
        y: 50,
        width: 200,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(200, 0)],
        endArrowhead: "arrow",
        elbowed: false,
        seed: 332,
        version: 1,
        versionNonce: 332,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arrow.id = "dangling-arrow";
      arrow.startBinding = {
        elementId: validRect.id,
        fixedPoint: [1, 0.5],
        mode: "orbit",
      };
      // Points to a non-existent elementId
      arrow.endBinding = {
        elementId: "missing-target-id",
        fixedPoint: [0, 0.5],
        mode: "orbit",
      };

      const scene = new Scene(syncInvalidIndices([validRect, arrow]));
      const elementsMap = scene.getNonDeletedElementsMap();

      // 1. updateBoundPoint calls internal extractBinding on the opposite (missing) end
      const updatedPoint = updateBoundPoint(
        arrow,
        "startBinding",
        arrow.startBinding,
        validRect,
        elementsMap,
      );
      if (updatedPoint !== null) {
        const [ux, uy] = updatedPoint;
        expect(Number.isFinite(ux)).toBe(true);
        expect(Number.isFinite(uy)).toBe(true);
      }

      // 2. unbindBindingElement on missing end target must not throw TypeError
      expect(() => {
        unbindBindingElement(arrow, "end", scene);
      }).not.toThrow();
      expect(arrow.endBinding).toBeNull();

      // 3. unbindBindingElement on missing start target must also not throw
      arrow.startBinding = {
        elementId: "another-missing-id",
        fixedPoint: [1, 0.5],
        mode: "orbit",
      };
      expect(() => {
        unbindBindingElement(arrow, "start", scene);
      }).not.toThrow();
      expect(arrow.startBinding).toBeNull();
    });

    it("updateBoundElements skips isDeleted arrows in options.changedElements without logging [NONDELETED][INVARIANT] or mutating them (binding.ts:1649-1654)", () => {
      const rect = newElement({
        type: "rectangle",
        x: 50,
        y: 50,
        width: 100,
        height: 80,
        boundElements: [{ id: "deleted-changed-arrow", type: "arrow" }],
        seed: 341,
        version: 2,
        versionNonce: 341,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rect.id = "rect-with-deleted-arrow";

      const deletedArrow = newArrowElement({
        type: "arrow",
        x: 156,
        y: 90,
        width: 140,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(140, 0)],
        endArrowhead: "arrow",
        elbowed: false,
        seed: 342,
        version: 3,
        versionNonce: 342,
        created: 1,
      }) as Mutable<ExcalidrawArrowElement>;
      deletedArrow.id = "deleted-changed-arrow";
      deletedArrow.isDeleted = true;
      deletedArrow.startBinding = {
        elementId: rect.id,
        fixedPoint: [1, 0.5],
        mode: "orbit",
      };

      const scene = new Scene(syncInvalidIndices([rect, deletedArrow]));
      const versionBefore = deletedArrow.version;
      const changedElements = new Map<string, ExcalidrawElement>([
        [deletedArrow.id, deletedArrow],
      ]);

      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        updateBoundElements(rect, scene, { changedElements });
        expect(errorSpy).not.toHaveBeenCalled();
      } finally {
        errorSpy.mockRestore();
      }

      expect(deletedArrow.version).toBe(versionBefore);
      expect(deletedArrow.x).toBe(156);
      expect(deletedArrow.y).toBe(90);
    });

    it("bindPointToSnapToElementOutline and headingForPointFromElement stay finite and never throw on tiny 1x1, rotated diamond, zero-vector, and zero-dim inputs (binding.ts:1932-1992, heading.ts:76-85)", () => {
      const zoom = { value: 1 as NormalizedZoomValue };
      const isValidHeading = (h: Heading): boolean =>
        (h[0] === 1 && h[1] === 0) ||
        (h[0] === -1 && h[1] === 0) ||
        (h[0] === 0 && h[1] === 1) ||
        (h[0] === 0 && h[1] === -1);

      // 1. Direct headingForPointFromElement (headingForPointFromDiamondElement at heading.ts:76-85)
      const directDiamondCases: readonly {
        name: string;
        w: number;
        h: number;
        angle: Radians;
        pt: GlobalPoint;
      }[] = [
        {
          name: "normal diamond exact midPoint",
          w: 100,
          h: 100,
          angle: 0 as Radians,
          pt: pointFrom<GlobalPoint>(50, 50),
        },
        {
          name: "rotated diamond exact midPoint",
          w: 120,
          h: 80,
          angle: (Math.PI / 5) as Radians,
          pt: pointFrom<GlobalPoint>(60, 40),
        },
        {
          name: "width=0 diamond",
          w: 0,
          h: 100,
          angle: 0 as Radians,
          pt: pointFrom<GlobalPoint>(10, 50),
        },
        {
          name: "height=0 diamond",
          w: 100,
          h: 0,
          angle: 0 as Radians,
          pt: pointFrom<GlobalPoint>(50, 10),
        },
        {
          name: "0x0 diamond",
          w: 0,
          h: 0,
          angle: 0 as Radians,
          pt: pointFrom<GlobalPoint>(0, 0),
        },
      ];

      for (const spec of directDiamondCases) {
        const d = newElement({
          type: "diamond",
          x: 0,
          y: 0,
          width: spec.w,
          height: spec.h,
          angle: spec.angle,
          roundness: null,
          seed: 350,
          version: 1,
          versionNonce: 350,
          created: 1,
        }) as NonDeleted<ExcalidrawDiamondElement>;
        const aabb: Bounds = [0, 0, spec.w, spec.h];
        const heading = headingForPointFromElement(d, aabb, spec.pt);
        assertWithContext(
          isValidHeading(heading),
          `headingForPointFromElement [${spec.name}] returned invalid heading`,
        );
      }

      // 2. bindPointToSnapToElementOutline on tiny 1x1 rect, rotated diamond, zero-vector endpoint at exact center
      const snapTargets: readonly {
        name: string;
        target: NonDeleted<
          ExcalidrawRectangleElement | ExcalidrawDiamondElement
        >;
        probeCenter: GlobalPoint;
      }[] = [
        {
          name: "tiny 1x1 rectangle",
          target: newElement({
            type: "rectangle",
            x: 100,
            y: 100,
            width: 1,
            height: 1,
            roundness: null,
            seed: 351,
            version: 1,
            versionNonce: 351,
            created: 1,
          }) as NonDeleted<ExcalidrawRectangleElement>,
          probeCenter: pointFrom<GlobalPoint>(100.5, 100.5),
        },
        {
          name: "rotated diamond",
          target: newElement({
            type: "diamond",
            x: 100,
            y: 100,
            width: 120,
            height: 80,
            angle: (Math.PI / 5) as Radians,
            roundness: null,
            seed: 352,
            version: 1,
            versionNonce: 352,
            created: 1,
          }) as NonDeleted<ExcalidrawDiamondElement>,
          probeCenter: pointFrom<GlobalPoint>(160, 140),
        },
        {
          name: "tiny 1x1 rotated diamond",
          target: newElement({
            type: "diamond",
            x: 100,
            y: 100,
            width: 1,
            height: 1,
            angle: (Math.PI / 4) as Radians,
            roundness: null,
            seed: 353,
            version: 1,
            versionNonce: 353,
            created: 1,
          }) as NonDeleted<ExcalidrawDiamondElement>,
          probeCenter: pointFrom<GlobalPoint>(100.5, 100.5),
        },
      ];

      for (const { name, target, probeCenter } of snapTargets) {
        for (const elbowed of [false, true]) {
          // Arrow whose start point sits at exact center (zero vector to center!) and end extends outward
          const arrow = newArrowElement({
            type: "arrow",
            x: probeCenter[0],
            y: probeCenter[1],
            width: 100,
            height: 0,
            points: [
              pointFrom<LocalPoint>(0, 0),
              pointFrom<LocalPoint>(100, 0),
            ],
            endArrowhead: "arrow",
            elbowed,
            seed: 354,
            version: 1,
            versionNonce: 354,
            created: 1,
          }) as NonDeleted<ExcalidrawArrowElement>;

          const map = arrayToMap([target, arrow]) as ElementsMap;
          for (const end of ["start", "end"] as const) {
            const snapped = bindPointToSnapToElementOutline(
              arrow,
              target,
              end,
              map,
              zoom,
            );
            assertWithContext(
              Number.isFinite(snapped[0]) && Number.isFinite(snapped[1]),
              `bindPointToSnapToElementOutline [${name} elbow=${elbowed} end=${end}] returned non-finite (${snapped[0]}, ${snapped[1]})`,
            );
          }
        }
      }
    });
  });

  describe("elbow arrow hardening (elbowArrow.ts)", () => {
    it("does not mutate deep-frozen arrow.fixedSegments during collinear renormalization and preserves non-removed fixed segment indices across double-splice collapse", () => {
      const dummyRect = newElement({
        type: "rectangle",
        x: 500,
        y: 500,
        width: 80,
        height: 80,
        seed: 401,
        version: 1,
        versionNonce: 401,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      dummyRect.id = "elbow-dummy-rect";

      // Case A: Collinear consecutive segments + deep-frozen fixedSegments (proves Undo snapshot immutability)
      const collinearFixed: FixedSegment[] = deepFreeze([
        {
          index: 2,
          start: pointFrom<LocalPoint>(100, 0),
          end: pointFrom<LocalPoint>(200, 0),
        },
        {
          index: 3,
          start: pointFrom<LocalPoint>(200, 0),
          end: pointFrom<LocalPoint>(200, 100),
        },
      ]);
      const collinearArrow = newArrowElement({
        type: "arrow",
        x: 0,
        y: 0,
        width: 300,
        height: 100,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(100, 0),
          pointFrom<LocalPoint>(200, 0),
          pointFrom<LocalPoint>(200, 100),
          pointFrom<LocalPoint>(300, 100),
        ],
        fixedSegments: collinearFixed,
        endArrowhead: "arrow",
        elbowed: true,
        seed: 402,
        version: 1,
        versionNonce: 402,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawElbowArrowElement>>;
      collinearArrow.id = "elbow-collinear-frozen";

      const sceneA = new Scene(syncInvalidIndices([dummyRect, collinearArrow]));
      const mapA = sceneA.getNonDeletedElementsMap();

      const updateA = updateElbowArrowPoints(collinearArrow, mapA, {});
      assertOrthogonalFiniteElbowPoints(updateA.points, "collinear renorm");
      // Original frozen snapshot must remain intact
      expect(collinearArrow.fixedSegments?.[0].index).toBe(2);
      expect(collinearArrow.fixedSegments?.[1].index).toBe(3);

      // Case B: Double-splice order bug on short segment collapse (< DEDUP_TRESHOLD=1)
      // Segment 3 ([100,50]->[100.4,50]) is short; fixedSegments lists index 3 BEFORE index 2,
      // followed by survivor index 4. Both 2 & 3 must be removed and survivor 4 re-indexed to 2!
      const doubleSpliceFixed: FixedSegment[] = deepFreeze([
        {
          index: 3,
          start: pointFrom<LocalPoint>(100, 50),
          end: pointFrom<LocalPoint>(100.4, 50),
        },
        {
          index: 2,
          start: pointFrom<LocalPoint>(100, 0),
          end: pointFrom<LocalPoint>(100, 50),
        },
        {
          index: 4,
          start: pointFrom<LocalPoint>(100.4, 50),
          end: pointFrom<LocalPoint>(100.4, 150),
        },
      ]);
      const doubleSpliceArrow = newArrowElement({
        type: "arrow",
        x: 0,
        y: 0,
        width: 250,
        height: 150,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(100, 0),
          pointFrom<LocalPoint>(100, 50),
          pointFrom<LocalPoint>(100.4, 50),
          pointFrom<LocalPoint>(100.4, 150),
          pointFrom<LocalPoint>(250, 150),
        ],
        fixedSegments: doubleSpliceFixed,
        endArrowhead: "arrow",
        elbowed: true,
        seed: 403,
        version: 1,
        versionNonce: 403,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawElbowArrowElement>>;
      doubleSpliceArrow.id = "elbow-double-splice";

      const sceneB = new Scene(
        syncInvalidIndices([dummyRect, doubleSpliceArrow]),
      );
      const mapB = sceneB.getNonDeletedElementsMap();

      const updateB = updateElbowArrowPoints(doubleSpliceArrow, mapB, {});
      assertOrthogonalFiniteElbowPoints(updateB.points, "double-splice renorm");
      expect(updateB.fixedSegments).toBeDefined();
      expect(updateB.fixedSegments).toHaveLength(1);
      expect(updateB.fixedSegments?.[0].index).toBe(2);

      // Case C: Manual segment move with deep-frozen fixedSegments & adjacent fixed segment
      const moveBaseFixed: FixedSegment[] = deepFreeze([
        {
          index: 2,
          start: pointFrom<LocalPoint>(100, 0),
          end: pointFrom<LocalPoint>(100, 100),
        },
        {
          index: 3,
          start: pointFrom<LocalPoint>(100, 100),
          end: pointFrom<LocalPoint>(180, 100),
        },
      ]);
      const moveArrow = newArrowElement({
        type: "arrow",
        x: 0,
        y: 0,
        width: 180,
        height: 200,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(100, 0),
          pointFrom<LocalPoint>(100, 100),
          pointFrom<LocalPoint>(180, 100),
          pointFrom<LocalPoint>(180, 200),
        ],
        fixedSegments: moveBaseFixed,
        endArrowhead: "arrow",
        elbowed: true,
        seed: 404,
        version: 1,
        versionNonce: 404,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawElbowArrowElement>>;
      moveArrow.id = "elbow-move-frozen";

      const movedFixedUpdate: FixedSegment[] = deepFreeze([
        {
          index: 2,
          start: pointFrom<LocalPoint>(120, 0),
          end: pointFrom<LocalPoint>(120, 100),
        },
        {
          index: 3,
          start: pointFrom<LocalPoint>(100, 100),
          end: pointFrom<LocalPoint>(180, 100),
        },
      ]);

      const sceneC = new Scene(syncInvalidIndices([dummyRect, moveArrow]));
      const mapC = sceneC.getNonDeletedElementsMap();

      const updateC = updateElbowArrowPoints(moveArrow, mapC, {
        fixedSegments: movedFixedUpdate,
      });
      assertOrthogonalFiniteElbowPoints(updateC.points, "frozen segment move");
      // Input fixedSegments arrays and tuples must be untouched
      expect(movedFixedUpdate[1].start).toEqual([100, 100]);
      expect(moveArrow.fixedSegments?.[1].start).toEqual([100, 100]);
    });

    it("routes closely spaced, overlapping (including startDongle === endNode), and extreme large-canvas (dx = 300_000) bound elbow arrows without crashing", () => {
      const gap = getBindingGap({ strokeWidth: 2 });
      // When rect1 is at [0, 0, 100, 100] with right-edge binding (100+gap, 50),
      // its startDongle extends by BASE_PADDING (40) to x ≈ 100 + gap + BASE_PADDING.
      // Placing rect2's left edge right at that dongle position exercises startDongle === endNode!
      const rect2Positions: readonly { name: string; x: number; y: number }[] =
        [
          { name: "fully overlapping", x: 0, y: 0 },
          { name: "partially overlapping", x: 40, y: 20 },
          { name: "touching edge-to-edge", x: 100, y: 0 },
          { name: "gap-apart", x: 100 + gap * 2, y: 0 },
          {
            name: "startDongle === endNode exact collision",
            x: 100 + BASE_PADDING + gap * 2,
            y: 0,
          },
          {
            name: "startDongle === endNode close offset",
            x: 100 + BASE_PADDING,
            y: 0,
          },
          { name: "extreme large-canvas positive (+300k)", x: 300_000, y: 500 },
          {
            name: "extreme large-canvas negative (-300k)",
            x: -300_000,
            y: -100_000,
          },
        ];

      for (const pos of rect2Positions) {
        const rect1 = newElement({
          type: "rectangle",
          x: 0,
          y: 0,
          width: 100,
          height: 100,
          strokeWidth: 2,
          roundness: null,
          boundElements: [{ id: "elbow-route-arrow", type: "arrow" }],
          seed: 451,
          version: 1,
          versionNonce: 451,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        rect1.id = "elbow-rect-1";

        const rect2 = newElement({
          type: "rectangle",
          x: pos.x,
          y: pos.y,
          width: 100,
          height: 100,
          strokeWidth: 2,
          roundness: null,
          boundElements: [{ id: "elbow-route-arrow", type: "arrow" }],
          seed: 452,
          version: 1,
          versionNonce: 452,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        rect2.id = "elbow-rect-2";

        const dx = pos.x - 106;
        const dy = pos.y;
        const initialPoints: readonly LocalPoint[] =
          dx === 0 || dy === 0
            ? [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(dx, dy)]
            : [
                pointFrom<LocalPoint>(0, 0),
                pointFrom<LocalPoint>(dx, 0),
                pointFrom<LocalPoint>(dx, dy),
              ];

        const arrow = newArrowElement({
          type: "arrow",
          x: 106,
          y: 50,
          width: Math.abs(dx),
          height: Math.abs(dy),
          points: initialPoints,
          endArrowhead: "arrow",
          elbowed: true,
          seed: 453,
          version: 1,
          versionNonce: 453,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawElbowArrowElement>>;
        arrow.id = "elbow-route-arrow";
        arrow.startBinding = {
          elementId: rect1.id,
          fixedPoint: [1, 0.5],
          mode: "orbit",
        };
        arrow.endBinding = {
          elementId: rect2.id,
          fixedPoint: [0, 0.5],
          mode: "orbit",
        };

        const scene = new Scene(syncInvalidIndices([rect1, rect2, arrow]));
        const elementsMap =
          scene.getNonDeletedElementsMap() as NonDeletedSceneElementsMap;

        const update = updateElbowArrowPoints(arrow, elementsMap, {
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(pos.x - 106, pos.y),
          ],
        });

        const ctx = `elbow routing [${pos.name}]`;
        assertOrthogonalFiniteElbowPoints(update.points, ctx);
        if (update.x !== undefined) {
          assertWithContext(Number.isFinite(update.x), `${ctx}: x=${update.x}`);
        }
        if (update.y !== undefined) {
          assertWithContext(Number.isFinite(update.y), `${ctx}: y=${update.y}`);
        }
        if (update.width !== undefined) {
          assertWithContext(
            Number.isFinite(update.width),
            `${ctx}: width=${update.width}`,
          );
        }
        if (update.height !== undefined) {
          assertWithContext(
            Number.isFinite(update.height),
            `${ctx}: height=${update.height}`,
          );
        }
      }
    });
  });

  describe("Priority-1: Undo/Redo + bound-arrow / elbow-arrow / fixedSegments state-machine invariants", () => {
    const createMulberry32 = (initialSeed: number) => {
      let state = initialSeed | 0;
      return () => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    };

    const cloneSceneMap = (map: SceneElementsMap): SceneElementsMap =>
      new Map(
        Array.from(map.entries(), ([id, el]) => [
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

    const assertSceneBindingAndGeometryInvariants = (
      map: SceneElementsMap,
      context: string,
    ): void => {
      for (const el of map.values()) {
        assertWithContext(
          Number.isFinite(el.x) &&
            Number.isFinite(el.y) &&
            Number.isFinite(el.width) &&
            Number.isFinite(el.height) &&
            Number.isFinite(el.angle),
          `${context} (${el.id}): non-finite base geometry`,
        );

        if (el.isDeleted) {
          continue;
        }

        if (isArrowElement(el)) {
          assertLinearElementFinite(el, `${context} (${el.id})`);
          if (isElbowArrow(el)) {
            assertOrthogonalFiniteElbowPoints(
              el.points,
              `${context} (${el.id})`,
            );
          }

          for (const binding of [el.startBinding, el.endBinding]) {
            if (!binding) {
              continue;
            }
            const target = map.get(binding.elementId);
            assertWithContext(
              !!target && !target.isDeleted,
              `${context} (${el.id}): binding references missing/deleted target ${binding.elementId}`,
            );
            if (target) {
              const reciprocal = (target.boundElements ?? []).some(
                (b) => b.id === el.id && b.type === "arrow",
              );
              assertWithContext(
                reciprocal,
                `${context} (${el.id}): target ${target.id} missing reciprocal boundElements entry`,
              );
            }
          }
        } else if (isBindableElement(el)) {
          for (const bound of el.boundElements ?? []) {
            if (bound.type !== "arrow") {
              continue;
            }
            const arrow = map.get(bound.id);
            if (arrow && !arrow.isDeleted && isArrowElement(arrow)) {
              const pointsBack =
                arrow.startBinding?.elementId === el.id ||
                arrow.endBinding?.elementId === el.id;
              assertWithContext(
                pointsBack,
                `${context} (${el.id}): dangling boundElements arrow ref ${bound.id}`,
              );
            }
          }
        }
      }
    };

    const createPointerDownFor = (scene: Scene): PointerDownState => {
      const partial: Pick<PointerDownState, "originalElements"> = {
        originalElements: new Map<string, NonDeletedExcalidrawElement>(
          scene.getNonDeletedElements().map((el) => [el.id, { ...el }]),
        ),
      };
      return partial as PointerDownState;
    };

    it("fuzz: 15 seeded multi-step bound-arrow, elbow fixedSegments, resize & branch Undo/Redo chains maintain zero corruption and bidirectional binding integrity", () => {
      const seed = 9101;
      const rand = createMulberry32(seed);
      const historyApplyOpts: ApplyToOptions = {
        excludedProperties: new Set(["version", "versionNonce"]),
      };

      for (let trial = 0; trial < 15; trial++) {
        const rectA = newElement({
          type: "rectangle",
          x: 0,
          y: 0,
          width: 110,
          height: 80,
          boundElements: [
            { id: "sm-std-arrow", type: "arrow" },
            { id: "sm-elbow-arrow", type: "arrow" },
          ],
          seed: 900 + trial * 10 + 1,
          version: 1,
          versionNonce: 900 + trial * 10 + 1,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        rectA.id = "sm-rect-a";

        const rectB = newElement({
          type: "rectangle",
          x: 320,
          y: 160,
          width: 110,
          height: 80,
          boundElements: [
            { id: "sm-std-arrow", type: "arrow" },
            { id: "sm-elbow-arrow", type: "arrow" },
          ],
          seed: 900 + trial * 10 + 2,
          version: 1,
          versionNonce: 900 + trial * 10 + 2,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        rectB.id = "sm-rect-b";

        const stdArrow = newArrowElement({
          type: "arrow",
          x: 116,
          y: 40,
          width: 198,
          height: 160,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(198, 160),
          ],
          endArrowhead: "arrow",
          elbowed: false,
          seed: 900 + trial * 10 + 3,
          version: 1,
          versionNonce: 900 + trial * 10 + 3,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
        stdArrow.id = "sm-std-arrow";
        stdArrow.startBinding = {
          elementId: rectA.id,
          fixedPoint: [1, 0.5],
          mode: "orbit",
        };
        stdArrow.endBinding = {
          elementId: rectB.id,
          fixedPoint: [0, 0.5],
          mode: "orbit",
        };

        const initialElbowFixed: FixedSegment[] = deepFreeze([
          {
            index: 2,
            start: pointFrom<LocalPoint>(100, 0),
            end: pointFrom<LocalPoint>(100, 160),
          },
        ]);
        const elbowArrow = newArrowElement({
          type: "arrow",
          x: 116,
          y: 40,
          width: 198,
          height: 160,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(100, 0),
            pointFrom<LocalPoint>(100, 160),
            pointFrom<LocalPoint>(198, 160),
          ],
          fixedSegments: initialElbowFixed,
          endArrowhead: "arrow",
          elbowed: true,
          seed: 900 + trial * 10 + 4,
          version: 1,
          versionNonce: 900 + trial * 10 + 4,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawElbowArrowElement>>;
        elbowArrow.id = "sm-elbow-arrow";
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

        const scene = new Scene(
          syncInvalidIndices([rectA, rectB, stdArrow, elbowArrow]),
        );
        const initialSnapshot = cloneSceneMap(
          scene.getElementsMapIncludingDeleted(),
        );
        assertSceneBindingAndGeometryInvariants(
          initialSnapshot,
          `trial=${trial} initial`,
        );

        const deltas: ElementsDelta[] = [];
        const snapshots: SceneElementsMap[] = [initialSnapshot];

        for (let step = 0; step < 5; step++) {
          const prevMap = cloneSceneMap(scene.getElementsMapIncludingDeleted());
          const op = Math.floor(rand() * 5);
          const dx = Math.round((rand() - 0.5) * 140) || 25;
          const dy = Math.round((rand() - 0.5) * 120) || 20;

          if (op === 0) {
            // Move single bound shape rectA -> updates bound arrows
            const a = scene.getNonDeletedElement(rectA.id);
            if (a) {
              scene.mutateElement(a, { x: a.x + dx, y: a.y + dy });
              updateBoundElements(a, scene);
            }
          } else if (op === 1) {
            // Bulk drag both bound shapes + arrows together
            const allNonDeleted = [...scene.getNonDeletedElements()];
            const pds = createPointerDownFor(scene);
            dragSelectedElements(
              pds,
              allNonDeleted,
              { x: dx, y: dy },
              scene,
              { x: 0, y: 0 },
              null,
            );
          } else if (op === 2) {
            // Resize bound shape rectB -> updates bound arrows
            const b = scene.getNonDeletedElement(rectB.id);
            if (b) {
              const origB = { ...b };
              const origMap = new Map(
                scene.getNonDeletedElements().map((el) => [el.id, { ...el }]),
              ) as ElementsMap;
              resizeSingleElement(
                Math.max(40, b.width + Math.round((rand() - 0.3) * 60)),
                Math.max(40, b.height + Math.round((rand() - 0.3) * 50)),
                b,
                origB,
                origMap,
                scene,
                "se",
              );
            }
          } else if (op === 3) {
            // Move elbow fixed segment with deep-frozen prior fixedSegments
            const elbow = scene.getNonDeletedElement(
              elbowArrow.id,
            ) as ExcalidrawElbowArrowElement | null;
            if (elbow && elbow.points.length >= 4) {
              if (elbow.fixedSegments) {
                deepFreeze(elbow.fixedSegments);
              }
              const segStart = elbow.points[1];
              const segEnd = elbow.points[2];
              const isVert = Math.abs(segStart[0] - segEnd[0]) < 1e-4;
              const shiftedFixed: FixedSegment[] = deepFreeze([
                {
                  index: 2,
                  start: pointFrom<LocalPoint>(
                    isVert ? segStart[0] + 15 : segStart[0],
                    isVert ? segStart[1] : segStart[1] + 15,
                  ),
                  end: pointFrom<LocalPoint>(
                    isVert ? segEnd[0] + 15 : segEnd[0],
                    isVert ? segEnd[1] : segEnd[1] + 15,
                  ),
                },
              ]);
              scene.mutateElement(elbow, { fixedSegments: shiftedFixed });
            }
          } else {
            // Resize the standard bound arrow (must cleanly unbind BOTH ends)
            const a = scene.getNonDeletedElement(stdArrow.id);
            if (a && isArrowElement(a)) {
              const origA = { ...a };
              const origMap = new Map(
                scene.getNonDeletedElements().map((el) => [el.id, { ...el }]),
              ) as ElementsMap;
              resizeSingleElement(
                Math.max(50, a.width + 30),
                Math.max(40, a.height + 25),
                a,
                origA,
                origMap,
                scene,
                "se",
              );
            }
          }

          const nextMap = cloneSceneMap(scene.getElementsMapIncludingDeleted());
          assertSceneBindingAndGeometryInvariants(
            nextMap,
            `trial=${trial} step=${step} op=${op}`,
          );
          const delta = ElementsDelta.calculate(prevMap, nextMap);
          if (!delta.isEmpty()) {
            deltas.push(delta);
            snapshots.push(nextMap);
          }
        }

        // Undo every recorded step back to initialSnapshot
        let cur = cloneSceneMap(snapshots[snapshots.length - 1]);
        for (let i = deltas.length - 1; i >= 0; i--) {
          const [undone] = deltas[i]
            .inverse()
            .applyTo(cur, initialSnapshot, historyApplyOpts);
          assertSceneBindingAndGeometryInvariants(
            undone,
            `trial=${trial} undo[${i}]`,
          );
          cur = undone;
        }

        // Verify fully undone state restores rectA/rectB coordinates and both arrow bindings
        const undoneRectA = cur.get(rectA.id);
        const undoneStd = cur.get(stdArrow.id) as ExcalidrawArrowElement;
        expect(undoneRectA?.x).toBeCloseTo(0, 4);
        expect(undoneRectA?.y).toBeCloseTo(0, 4);
        expect(undoneStd.startBinding?.elementId).toBe(rectA.id);
        expect(undoneStd.endBinding?.elementId).toBe(rectB.id);

        // Redo every step forward
        for (let i = 0; i < deltas.length; i++) {
          const [redone] = deltas[i].applyTo(
            cur,
            initialSnapshot,
            historyApplyOpts,
          );
          assertSceneBindingAndGeometryInvariants(
            redone,
            `trial=${trial} redo[${i}]`,
          );
          cur = redone;
        }

        // Partial undo (1 step) -> branch edit -> undo branch -> redo branch
        if (deltas.length >= 2) {
          const [midMap] = deltas[deltas.length - 1]
            .inverse()
            .applyTo(cur, initialSnapshot, historyApplyOpts);
          const branchScene = new Scene(
            Array.from(midMap.values()).map((el) => ({ ...el })),
          );
          const branchA = branchScene.getNonDeletedElement(rectA.id);
          if (branchA) {
            branchScene.mutateElement(branchA, {
              x: branchA.x + 75,
              y: branchA.y - 40,
            });
            updateBoundElements(branchA, branchScene);
          }
          const branchAfter = cloneSceneMap(
            branchScene.getElementsMapIncludingDeleted(),
          );
          const branchDelta = ElementsDelta.calculate(midMap, branchAfter);

          const [branchUndone] = branchDelta
            .inverse()
            .applyTo(branchAfter, initialSnapshot, historyApplyOpts);
          assertSceneBindingAndGeometryInvariants(
            branchUndone,
            `trial=${trial} branch-undo`,
          );

          const [branchRedone] = branchDelta.applyTo(
            branchUndone,
            initialSnapshot,
            historyApplyOpts,
          );
          assertSceneBindingAndGeometryInvariants(
            branchRedone,
            `trial=${trial} branch-redo`,
          );
        }
      }
    });
  });

  describe("resizeMultipleElements 2-pass bound-arrow routing & batched triggerUpdate contract", () => {
    const buildSelectedElbowFixture = (
      order: "elbow-first" | "elbow-middle" | "elbow-last",
    ) => {
      const boxA = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        strokeWidth: 2,
        roundness: null,
        seed: 6001,
        version: 1,
        versionNonce: 6001,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      boxA.id = "rm-boxA";

      const boxB = newElement({
        type: "rectangle",
        x: 300,
        y: 0,
        width: 100,
        height: 100,
        strokeWidth: 2,
        roundness: null,
        seed: 6002,
        version: 1,
        versionNonce: 6002,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      boxB.id = "rm-boxB";

      const elbow = newArrowElement({
        type: "arrow",
        x: 105,
        y: 50,
        width: 190,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(190, 0)],
        endArrowhead: "arrow",
        elbowed: true,
        seed: 6003,
        version: 1,
        versionNonce: 6003,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawElbowArrowElement>>;
      elbow.id = "rm-elbow";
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

      const label = newTextElement({
        x: 180,
        y: 40,
        text: "edge",
        fontSize: 20,
        fontFamily: DEFAULT_FONT_FAMILY,
        containerId: elbow.id,
        seed: 6004,
        version: 1,
        versionNonce: 6004,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawElement>>;
      label.id = "rm-elbow-label";

      boxA.boundElements = [{ id: elbow.id, type: "arrow" }];
      boxB.boundElements = [{ id: elbow.id, type: "arrow" }];
      elbow.boundElements = [{ id: label.id, type: "text" }];

      const ordered =
        order === "elbow-first"
          ? [elbow, label, boxA, boxB]
          : order === "elbow-middle"
          ? [boxA, elbow, label, boxB]
          : [boxA, boxB, elbow, label];

      const scene = new Scene(syncInvalidIndices(ordered));
      // Normalize initial elbow route
      scene.mutateElement(
        elbow,
        updateElbowArrowPoints(elbow, scene.getNonDeletedElementsMap(), {
          points: elbow.points,
        }),
      );

      const originalElementsMap = new Map(
        scene.getNonDeletedElements().map((el) => [
          el.id,
          {
            ...el,
            ...("points" in el
              ? {
                  points: el.points.map((pt) =>
                    pointFrom<LocalPoint>(pt[0], pt[1]),
                  ),
                }
              : {}),
          } as NonDeleted<ExcalidrawElement>,
        ]),
      );

      return { scene, boxA, boxB, elbow, label, originalElementsMap };
    };

    it("routes selected bound elbow arrows identically regardless of z-order ([elbow, A, B] vs [A, elbow, B] vs [A, B, elbow]) in a single triggerUpdate", () => {
      const results = (
        ["elbow-first", "elbow-middle", "elbow-last"] as const
      ).map((order) => {
        const { scene, boxA, boxB, elbow, label, originalElementsMap } =
          buildSelectedElbowFixture(order);
        const selected = [elbow, boxA, boxB];
        const triggerSpy = vi.spyOn(scene, "triggerUpdate");

        resizeMultipleElements(
          selected,
          scene.getNonDeletedElementsMap(),
          "se",
          scene,
          originalElementsMap,
          {
            nextWidth: 600,
            nextHeight: 200,
            shouldMaintainAspectRatio: false,
          },
        );

        expect(triggerSpy).toHaveBeenCalledTimes(1);

        const elementsMap = scene.getNonDeletedElementsMap();
        const startGlobal = pointFrom<GlobalPoint>(
          elbow.x + elbow.points[0][0],
          elbow.y + elbow.points[0][1],
        );
        const endPt = elbow.points[elbow.points.length - 1];
        const endGlobal = pointFrom<GlobalPoint>(
          elbow.x + endPt[0],
          elbow.y + endPt[1],
        );

        expect(
          distanceToElement(boxA, elementsMap, startGlobal),
        ).toBeLessThanOrEqual(getBindingGap(boxA) + 2);
        expect(
          distanceToElement(boxB, elementsMap, endGlobal),
        ).toBeLessThanOrEqual(getBindingGap(boxB) + 2);

        return {
          x: elbow.x,
          y: elbow.y,
          points: elbow.points.map((p) => [p[0], p[1]]),
          labelX: label.x,
          labelY: label.y,
        };
      });

      expect(results[0]).toEqual(results[2]);
      expect(results[1]).toEqual(results[2]);

      // Also verify horizontal flip (flipByX: true) is z-order invariant and stays attached
      const flipResults = (
        ["elbow-first", "elbow-middle", "elbow-last"] as const
      ).map((order) => {
        const { scene, boxA, boxB, elbow, label, originalElementsMap } =
          buildSelectedElbowFixture(order);
        const selected = [elbow, boxA, boxB];
        const triggerSpy = vi.spyOn(scene, "triggerUpdate");

        resizeMultipleElements(
          selected,
          scene.getNonDeletedElementsMap(),
          "nw",
          scene,
          originalElementsMap,
          {
            flipByX: true,
            shouldResizeFromCenter: true,
            shouldMaintainAspectRatio: true,
          },
        );

        expect(triggerSpy).toHaveBeenCalledTimes(1);

        const elementsMap = scene.getNonDeletedElementsMap();
        const startGlobal = pointFrom<GlobalPoint>(
          elbow.x + elbow.points[0][0],
          elbow.y + elbow.points[0][1],
        );
        const endPt = elbow.points[elbow.points.length - 1];
        const endGlobal = pointFrom<GlobalPoint>(
          elbow.x + endPt[0],
          elbow.y + endPt[1],
        );

        expect(
          distanceToElement(boxA, elementsMap, startGlobal),
        ).toBeLessThanOrEqual(getBindingGap(boxA) + 2);
        expect(
          distanceToElement(boxB, elementsMap, endGlobal),
        ).toBeLessThanOrEqual(getBindingGap(boxB) + 2);

        return {
          x: elbow.x,
          y: elbow.y,
          points: elbow.points.map((p) => [p[0], p[1]]),
          labelX: label.x,
          labelY: label.y,
        };
      });

      expect(flipResults[0]).toEqual(flipResults[2]);
      expect(flipResults[1]).toEqual(flipResults[2]);
    });

    it("unbinds unselected targets BEFORE routing selected elbow arrows and keeps them unbound across multi-frame drags", () => {
      const {
        scene,
        boxA,
        boxB: boxC,
        elbow,
        originalElementsMap,
      } = buildSelectedElbowFixture("elbow-first");
      const selected = [elbow, boxA]; // boxC is UNSELECTED

      const triggerSpy = vi.spyOn(scene, "triggerUpdate");

      // Frame 1: resize [elbow, boxA] wider; end bound to unselected boxC must unbind BEFORE routing
      resizeMultipleElements(
        selected,
        scene.getNonDeletedElementsMap(),
        "se",
        scene,
        originalElementsMap,
        {
          nextWidth: 500,
          nextHeight: 200,
          shouldMaintainAspectRatio: false,
        },
      );

      expect(triggerSpy).toHaveBeenCalledTimes(1);
      expect(elbow.startBinding?.elementId).toBe(boxA.id);
      expect(elbow.endBinding).toBeNull();
      expect(boxC.boundElements ?? []).toEqual([]);

      const frame1EndGlobalX =
        elbow.x + elbow.points[elbow.points.length - 1][0];
      // Unbound end must have scaled right past boxC's original x=300 border (not stayed pinned to boxC!)
      expect(frame1EndGlobalX).toBeGreaterThan(380);

      // Frame 2: same pointerDown originalElementsMap (which still has orig.endBinding = boxC)
      triggerSpy.mockClear();
      resizeMultipleElements(
        selected,
        scene.getNonDeletedElementsMap(),
        "se",
        scene,
        originalElementsMap,
        {
          nextWidth: 600,
          nextHeight: 220,
          shouldMaintainAspectRatio: false,
        },
      );

      expect(triggerSpy).toHaveBeenCalledTimes(1);
      expect(elbow.startBinding?.elementId).toBe(boxA.id);
      expect(elbow.endBinding).toBeNull();
      expect(boxC.boundElements ?? []).toEqual([]);
    });

    it("deduplicates unselected shared bound arrows, exposes zero torn observer state, and suppresses triggerUpdate on empty selection", () => {
      const {
        scene,
        boxA,
        boxB,
        elbow: sharedArrow,
        originalElementsMap,
      } = buildSelectedElbowFixture("elbow-last");
      // Select ONLY boxA and boxB; sharedArrow is UNSELECTED and connects both.
      const selected = [boxA, boxB];
      const arrowVersionBefore = sharedArrow.version;

      const observedSnapshots: {
        boxAX: number;
        boxBX: number;
        startDist: number;
        endDist: number;
      }[] = [];

      const unsub = scene.onUpdate(() => {
        const elementsMap = scene.getNonDeletedElementsMap();
        const startGlobal = pointFrom<GlobalPoint>(
          sharedArrow.x + sharedArrow.points[0][0],
          sharedArrow.y + sharedArrow.points[0][1],
        );
        const endPt = sharedArrow.points[sharedArrow.points.length - 1];
        const endGlobal = pointFrom<GlobalPoint>(
          sharedArrow.x + endPt[0],
          sharedArrow.y + endPt[1],
        );
        observedSnapshots.push({
          boxAX: boxA.x,
          boxBX: boxB.x,
          startDist: distanceToElement(boxA, elementsMap, startGlobal),
          endDist: distanceToElement(boxB, elementsMap, endGlobal),
        });
      });

      const triggerSpy = vi.spyOn(scene, "triggerUpdate");
      try {
        resizeMultipleElements(
          selected,
          scene.getNonDeletedElementsMap(),
          "se",
          scene,
          originalElementsMap,
          {
            nextWidth: 600,
            nextHeight: 200,
            shouldMaintainAspectRatio: false,
          },
        );
      } finally {
        unsub();
      }

      // Single atomic triggerUpdate with zero torn intermediate states
      expect(triggerSpy).toHaveBeenCalledTimes(1);
      expect(observedSnapshots).toHaveLength(1);
      expect(observedSnapshots[0].startDist).toBeLessThanOrEqual(
        getBindingGap(boxA) + 2,
      );
      expect(observedSnapshots[0].endDist).toBeLessThanOrEqual(
        getBindingGap(boxB) + 2,
      );
      // Shared unselected arrow routed ONCE (version bumped by exactly 1)
      expect(sharedArrow.version).toBe(arrowVersionBefore + 1);

      // Empty selection must not emit spurious triggerUpdate
      triggerSpy.mockClear();
      resizeMultipleElements(
        [],
        scene.getNonDeletedElementsMap(),
        "se",
        scene,
        originalElementsMap,
        {
          nextWidth: 600,
          nextHeight: 200,
        },
      );
      expect(triggerSpy).not.toHaveBeenCalled();
    });

    it("routes selected fixed-segment elbow arrows onto Pass-1 text-expanded/clamped target outlines (R-3)", () => {
      const boxA = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 100,
        height: 120,
        strokeWidth: 2,
        roundness: null,
        seed: 701,
        version: 1,
        versionNonce: 701,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      boxA.id = "r3-box-a";

      const boxAText = newTextElement({
        x: 10,
        y: 10,
        width: 80,
        height: 100,
        text: "One\nTwo\nThree\nFour\nFive\nSix",
        fontSize: 16,
        containerId: boxA.id,
        seed: 702,
        version: 1,
        versionNonce: 702,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
      boxAText.id = "r3-box-a-text";

      const boxB = newElement({
        type: "rectangle",
        x: 260,
        y: 260,
        width: 100,
        height: 100,
        strokeWidth: 2,
        roundness: null,
        seed: 703,
        version: 1,
        versionNonce: 703,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      boxB.id = "r3-box-b";

      const elbow = newArrowElement({
        type: "arrow",
        elbowed: true,
        x: 50,
        y: 126,
        width: 260,
        height: 128,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(0, 64),
          pointFrom<LocalPoint>(260, 64),
          pointFrom<LocalPoint>(260, 128),
        ],
        fixedSegments: [
          {
            index: 2,
            start: pointFrom<LocalPoint>(0, 64),
            end: pointFrom<LocalPoint>(260, 64),
          },
        ],
        seed: 704,
        version: 1,
        versionNonce: 704,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawElbowArrowElement>>;
      elbow.id = "r3-elbow";
      elbow.startBinding = {
        elementId: boxA.id,
        fixedPoint: [0.5, 1],
        mode: "orbit",
      };
      elbow.endBinding = {
        elementId: boxB.id,
        fixedPoint: [0.5, 0],
        mode: "orbit",
      };

      boxA.boundElements = [
        { id: boxAText.id, type: "text" },
        { id: elbow.id, type: "arrow" },
      ];
      boxB.boundElements = [{ id: elbow.id, type: "arrow" }];

      const scene = new Scene(
        syncInvalidIndices([elbow, boxA, boxAText, boxB]),
      );
      scene.mutateElement(
        elbow,
        updateElbowArrowPoints(elbow, scene.getNonDeletedElementsMap(), {
          points: elbow.points,
          fixedSegments: elbow.fixedSegments,
        }),
      );

      const originalElementsMap = new Map(
        scene.getNonDeletedElements().map((el) => [el.id, { ...el }]),
      ) as ElementsMap;

      const triggerSpy = vi.spyOn(scene, "triggerUpdate");

      // Shrink vertically so boxA's bound text forces boxA.height taller than the scaled height
      resizeMultipleElements(
        [elbow, boxA, boxB],
        scene.getNonDeletedElementsMap(),
        "s",
        scene,
        originalElementsMap,
        {
          nextWidth: 360,
          nextHeight: 140,
          shouldMaintainAspectRatio: false,
        },
      );

      expect(triggerSpy).toHaveBeenCalledTimes(1);
      // boxA must have been expanded/clamped by its bound text past raw scaled height (~46px)
      expect(boxA.height).toBeGreaterThan(100);

      const elementsMap = scene.getNonDeletedElementsMap();
      const startGlobal = pointFrom<GlobalPoint>(
        elbow.x + elbow.points[0][0],
        elbow.y + elbow.points[0][1],
      );
      const endPt = elbow.points[elbow.points.length - 1];
      const endGlobal = pointFrom<GlobalPoint>(
        elbow.x + endPt[0],
        elbow.y + endPt[1],
      );

      expect(
        distanceToElement(boxA, elementsMap, startGlobal),
      ).toBeLessThanOrEqual(getBindingGap(boxA) + 2);
      expect(
        distanceToElement(boxB, elementsMap, endGlobal),
      ).toBeLessThanOrEqual(getBindingGap(boxB) + 2);
      expect(elbow.fixedSegments?.length).toBeGreaterThan(0);
    });
  });
});
