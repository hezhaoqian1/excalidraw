import { DEFAULT_FONT_FAMILY, ROUNDNESS, arrayToMap } from "@excalidraw/common";
import { pointDistance, pointFrom, pointRotateRads } from "@excalidraw/math";
import { getCurvePathOps } from "@excalidraw/utils/shape";

import type { Bounds } from "@excalidraw/common";

import type { Mutable } from "@excalidraw/common/utility-types";

import type { GlobalPoint, LocalPoint, Radians } from "@excalidraw/math";

import { Scene } from "../../src/Scene";
import { updateBoundArrow } from "../../src/binding";
import {
  elementCenterPoint,
  elementsOverlappingBBox,
  getArrowheadPoints,
  getBoundsFromPoints,
  getCommonBounds,
  getElementBounds,
  getMinMaxXYFromCurvePathOps,
} from "../../src/bounds";
import { syncInvalidIndices } from "../../src/fractionalIndex";
import { getMaximumGroups } from "../../src/groups";
import { LinearElementEditor } from "../../src/linearElementEditor";
import { mutateElement, newElementWith } from "../../src/mutateElement";
import {
  newArrowElement,
  newElement,
  newFrameElement,
  newFreeDrawElement,
  newImageElement,
  newLinearElement,
  newStickyNoteElement,
  newTextElement,
} from "../../src/newElement";
import { getRenderEnvironment } from "../../src/renderEnvironment";
import { transformElements } from "../../src/resizeElements";
import { ShapeCache } from "../../src/shape";
import { isArrowElement } from "../../src/typeChecks";
import { deconstructRectanguloidElement } from "../../src/utils";

import type { Drawable, Op } from "roughjs/bin/core";

import type {
  Arrowhead,
  ElementsMap,
  ExcalidrawArrowElement,
  ExcalidrawDiamondElement,
  ExcalidrawElbowArrowElement,
  ExcalidrawElement,
  ExcalidrawEllipseElement,
  ExcalidrawFrameElement,
  ExcalidrawFreeDrawElement,
  ExcalidrawLineElement,
  ExcalidrawLinearElement,
  ExcalidrawRectangleElement,
  ExcalidrawTextElement,
  ExcalidrawTextElementWithContainer,
  FileId,
  FontFamilyValues,
  NonDeleted,
  NonDeletedExcalidrawElement,
} from "../../src/types";

const TWO_PI = 2 * Math.PI;

const ALL_ARROWHEADS: readonly Arrowhead[] = [
  "arrow",
  "bar",
  "circle",
  "circle_outline",
  "triangle",
  "triangle_outline",
  "diamond",
  "diamond_outline",
  "cardinality_one",
  "cardinality_many",
  "cardinality_one_or_many",
  "cardinality_exactly_one",
  "cardinality_zero_or_one",
  "cardinality_zero_or_many",
];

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

const assertFiniteBounds = (bounds: Bounds, context: string): void => {
  for (let i = 0; i < 4; i++) {
    assertWithContext(
      Number.isFinite(bounds[i]),
      `${context}: bounds[${i}]=${bounds[i]} is not finite`,
    );
  }
  assertWithContext(
    bounds[0] <= bounds[2] + 1e-9 && bounds[1] <= bounds[3] + 1e-9,
    `${context}: inverted bounds [${bounds.join(", ")}]`,
  );
};

const assertDrawableFinite = (
  drawables: readonly Drawable[],
  context: string,
): void => {
  for (let dIdx = 0; dIdx < drawables.length; dIdx++) {
    const ops = getCurvePathOps(drawables[dIdx]);
    for (let oIdx = 0; oIdx < ops.length; oIdx++) {
      for (const value of ops[oIdx].data) {
        assertWithContext(
          Number.isFinite(value),
          `${context}: drawable[${dIdx}].op[${oIdx}] contains non-finite value ${value}`,
        );
      }
    }
  }
};

const isPointStrictlyOutsideRotatedShape = (
  shape:
    | ExcalidrawRectangleElement
    | ExcalidrawDiamondElement
    | ExcalidrawEllipseElement,
  point: GlobalPoint,
  margin: number,
): boolean => {
  const cx = shape.x + shape.width / 2;
  const cy = shape.y + shape.height / 2;
  const center = pointFrom<GlobalPoint>(cx, cy);
  const local = pointRotateRads(point, center, -shape.angle as Radians);
  const dx = Math.abs(local[0] - cx);
  const dy = Math.abs(local[1] - cy);
  const halfW = shape.width / 2;
  const halfH = shape.height / 2;

  if (shape.type === "rectangle") {
    return dx > halfW + margin || dy > halfH + margin;
  }
  if (shape.type === "ellipse") {
    const a = halfW + margin;
    const b = halfH + margin;
    return (dx * dx) / (a * a) + (dy * dy) / (b * b) > 1;
  }
  // Diamond: exact perpendicular distance from |dx|/halfW + |dy|/halfH = 1
  return (
    (dx / halfW + dy / halfH - 1) / Math.hypot(1 / halfW, 1 / halfH) > margin
  );
};

describe("PR-1B: Rotated Bounds, Selection, Arrowheads & mutateElement Fuzz Suite", () => {
  afterEach(() => {
    ShapeCache.destroy();
  });

  describe("rotated elementsOverlappingBBox (type: overlap)", () => {
    it("does not falsely select a 200x100 rect rotated pi/4 at its 2*angle double-rotated ghost midpoint", () => {
      const rect = newElement({
        type: "rectangle",
        x: 100,
        y: 100,
        width: 200,
        height: 100,
        angle: (Math.PI / 4) as Radians,
        strokeWidth: 2,
        roundness: null,
        seed: 101,
        version: 1,
        versionNonce: 101,
        created: 1,
      }) as NonDeleted<ExcalidrawRectangleElement>;

      const elements = [rect];
      const elementsMap = arrayToMap(elements) as ElementsMap;
      const center = pointFrom<GlobalPoint>(200, 150);

      // Right-edge unrotated midpoint (300, 150):
      // - Rotated once by pi/4: (270.71, 220.71) -> on true rotated edge
      // - Rotated twice by 2*pi/4 = pi/2: (200, 250) -> inside AABB [93.93, 43.93, 306.07, 256.07],
      //   but ~20.71px strictly outside the true rotated rectangle!
      const trueEdgeMid = pointRotateRads(
        pointFrom<GlobalPoint>(300, 150),
        center,
        rect.angle,
      );
      const ghostDoubleRotatedMid = pointRotateRads(
        trueEdgeMid,
        center,
        rect.angle,
      );

      expect(
        isPointStrictlyOutsideRotatedShape(rect, ghostDoubleRotatedMid, 15),
      ).toBe(true);

      const ghostBox: Bounds = [
        ghostDoubleRotatedMid[0] - 2,
        ghostDoubleRotatedMid[1] - 2,
        ghostDoubleRotatedMid[0] + 2,
        ghostDoubleRotatedMid[1] + 2,
      ];
      const ghostResult = elementsOverlappingBBox({
        elements,
        elementsMap,
        bounds: ghostBox,
        type: "overlap",
        includeStroke: true,
      });
      expect(ghostResult).toEqual([]);

      const trueEdgeBox: Bounds = [
        trueEdgeMid[0] - 2,
        trueEdgeMid[1] - 2,
        trueEdgeMid[0] + 2,
        trueEdgeMid[1] + 2,
      ];
      const edgeResult = elementsOverlappingBBox({
        elements,
        elementsMap,
        bounds: trueEdgeBox,
        type: "overlap",
        includeStroke: true,
      });
      expect(edgeResult).toHaveLength(1);
      expect(edgeResult[0].id).toBe(rect.id);
    });

    it("fuzz: 200 seeded rotated rects, diamonds, and ellipses enforce true-edge hit, empty-AABB exclusion, and strict-interior contract", () => {
      const seed = 7101;
      const rand = createMulberry32(seed);
      const shapeTypes = ["rectangle", "diamond", "ellipse"] as const;
      const strokeWidths = [1, 2, 4] as const;

      let checkedGhostOrEmptyPoints = 0;

      for (let i = 0; i < 200; i++) {
        const type = shapeTypes[i % shapeTypes.length];
        const x = randRange(rand, -300, 300);
        const y = randRange(rand, -300, 300);
        const width = randRange(rand, 80, 260);
        const height = randRange(rand, 60, 220);
        const angle = randRange(rand, 0.08, TWO_PI - 0.08) as Radians;
        const strokeWidth = strokeWidths[i % strokeWidths.length];
        const roundness =
          type === "rectangle" && i % 2 === 0
            ? { type: ROUNDNESS.ADAPTIVE_RADIUS }
            : null;

        const shape = newElement({
          type,
          x,
          y,
          width,
          height,
          angle,
          strokeWidth,
          roundness,
          seed: i + 1,
          version: 1,
          versionNonce: i + 1,
          created: 1,
        }) as NonDeleted<
          | ExcalidrawRectangleElement
          | ExcalidrawDiamondElement
          | ExcalidrawEllipseElement
        >;

        const elements = [shape];
        const elementsMap = arrayToMap(elements) as ElementsMap;
        const aabb = getElementBounds(shape, elementsMap);
        const ctx = `seed=${seed} i=${i} type=${type} w=${width.toFixed(
          1,
        )} h=${height.toFixed(1)} angle=${angle.toFixed(3)}`;
        assertFiniteBounds(aabb, ctx);

        const cx = x + width / 2;
        const cy = y + height / 2;
        const center = pointFrom<GlobalPoint>(cx, cy);

        // 1. Box centered on an actual rotated outline midpoint MUST select the shape
        const trueOutlinePoint = pointRotateRads(
          pointFrom<GlobalPoint>(cx, y),
          center,
          angle,
        );
        const hitBox: Bounds = [
          trueOutlinePoint[0] - 3,
          trueOutlinePoint[1] - 3,
          trueOutlinePoint[0] + 3,
          trueOutlinePoint[1] + 3,
        ];
        const hitResult = elementsOverlappingBBox({
          elements,
          elementsMap,
          bounds: hitBox,
          type: "overlap",
          includeStroke: true,
        });
        assertWithContext(
          hitResult.length === 1 && hitResult[0].id === shape.id,
          `${ctx}: expected box on rotated outline midpoint to select shape`,
        );

        // 2. Small box strictly outside the true rotated shape (even inside its AABB,
        //    including 2*angle ghost midpoints) MUST NOT select the shape
        const margin = strokeWidth / 2 + 8;
        const candidateOutsidePoints: GlobalPoint[] = [
          // 2*angle double-rotated midpoints
          pointRotateRads(
            pointFrom<GlobalPoint>(x + width, cy),
            center,
            (2 * angle) as Radians,
          ),
          pointRotateRads(
            pointFrom<GlobalPoint>(cx, y),
            center,
            (2 * angle) as Radians,
          ),
          // AABB corners inset slightly so the 4x4 box overlaps the AABB
          pointFrom<GlobalPoint>(aabb[0] + 3, aabb[1] + 3),
          pointFrom<GlobalPoint>(aabb[2] - 3, aabb[1] + 3),
          pointFrom<GlobalPoint>(aabb[2] - 3, aabb[3] - 3),
          pointFrom<GlobalPoint>(aabb[0] + 3, aabb[3] - 3),
        ];

        for (const candidate of candidateOutsidePoints) {
          if (isPointStrictlyOutsideRotatedShape(shape, candidate, margin)) {
            checkedGhostOrEmptyPoints++;
            const missBox: Bounds = [
              candidate[0] - 2,
              candidate[1] - 2,
              candidate[0] + 2,
              candidate[1] + 2,
            ];
            const missResult = elementsOverlappingBBox({
              elements,
              elementsMap,
              bounds: missBox,
              type: "overlap",
              includeStroke: true,
            });
            assertWithContext(
              missResult.length === 0,
              `${ctx}: expected strictly-outside box at (${candidate[0].toFixed(
                1,
              )}, ${candidate[1].toFixed(1)}) not to select shape`,
            );
          }
        }

        // 3. Native contract: tiny box strictly inside interior does NOT match overlap
        const innerBox: Bounds = [cx - 2, cy - 2, cx + 2, cy + 2];
        const innerResult = elementsOverlappingBBox({
          elements,
          elementsMap,
          bounds: innerBox,
          type: "overlap",
          includeStroke: true,
        });
        assertWithContext(
          innerResult.length === 0,
          `${ctx}: expected box strictly inside shape interior to preserve native overlap contract ([])`,
        );
      }

      expect(checkedGhostOrEmptyPoints).toBeGreaterThan(200);
    });

    it("maintains bounds, rigid-body distances, and overlap selection consistency under nested group rotation", () => {
      const rectA = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 120,
        height: 60,
        groupIds: ["inner", "outer"],
        strokeWidth: 2,
        seed: 201,
        version: 1,
        versionNonce: 201,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rectA.id = "nested-rect-a";

      const ellipseB = newElement({
        type: "ellipse",
        x: 160,
        y: 20,
        width: 100,
        height: 80,
        groupIds: ["inner", "outer"],
        strokeWidth: 2,
        seed: 202,
        version: 1,
        versionNonce: 202,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawEllipseElement>>;
      ellipseB.id = "nested-ellipse-b";

      const rectC = newElement({
        type: "rectangle",
        x: 60,
        y: 140,
        width: 140,
        height: 50,
        groupIds: ["outer"],
        strokeWidth: 2,
        seed: 203,
        version: 1,
        versionNonce: 203,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rectC.id = "outer-rect-c";

      const rectOutside = newElement({
        type: "rectangle",
        x: 900,
        y: 900,
        width: 80,
        height: 80,
        groupIds: [],
        strokeWidth: 2,
        seed: 204,
        version: 1,
        versionNonce: 204,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rectOutside.id = "outside-rect";

      const scene = new Scene(
        syncInvalidIndices([rectA, ellipseB, rectC, rectOutside]),
      );
      const initialMap = scene.getNonDeletedElementsMap();
      const origCenterA = elementCenterPoint(rectA, initialMap);
      const origCenterB = elementCenterPoint(ellipseB, initialMap);
      const origCenterC = elementCenterPoint(rectC, initialMap);
      const origDistAB = pointDistance(origCenterA, origCenterB);
      const origDistAC = pointDistance(origCenterA, origCenterC);
      const origDistBC = pointDistance(origCenterB, origCenterC);

      const originalElements = new Map<string, NonDeletedExcalidrawElement>(
        scene
          .getNonDeletedElements()
          .map((element) => [element.id, { ...element }]),
      );
      const [gMinX, gMinY, gMaxX, gMaxY] = getCommonBounds(
        [rectA, ellipseB, rectC],
        initialMap,
      );
      const groupCenterX = (gMinX + gMaxX) / 2;
      const groupCenterY = (gMinY + gMaxY) / 2;

      const rotationTargets: readonly number[] = [
        Math.PI / 6,
        Math.PI / 3,
        Math.PI / 2,
        (5 * Math.PI) / 4,
      ];

      for (const targetAngle of rotationTargets) {
        const pointerX = groupCenterX + Math.sin(targetAngle) * 200;
        const pointerY = groupCenterY - Math.cos(targetAngle) * 200;
        const outerMembers = [rectA, ellipseB, rectC];

        transformElements(
          originalElements,
          "rotation",
          outerMembers,
          scene,
          false,
          false,
          false,
          pointerX,
          pointerY,
          groupCenterX,
          groupCenterY,
        );

        const currentMap = scene.getNonDeletedElementsMap();
        const allElements = scene.getNonDeletedElements();

        for (const member of outerMembers) {
          expect(Number.isFinite(member.x)).toBe(true);
          expect(Number.isFinite(member.y)).toBe(true);
          expect(Number.isFinite(member.angle)).toBe(true);
          assertFiniteBounds(
            getElementBounds(member, currentMap),
            `nested rotation angle=${targetAngle} id=${member.id}`,
          );
        }

        // Rigid-body relative center distances must be preserved
        const curA = elementCenterPoint(rectA, currentMap);
        const curB = elementCenterPoint(ellipseB, currentMap);
        const curC = elementCenterPoint(rectC, currentMap);
        expect(Math.abs(pointDistance(curA, curB) - origDistAB)).toBeLessThan(
          1e-3,
        );
        expect(Math.abs(pointDistance(curA, curC) - origDistAC)).toBeLessThan(
          1e-3,
        );
        expect(Math.abs(pointDistance(curB, curC) - origDistBC)).toBeLessThan(
          1e-3,
        );

        // Common bounds of outer group must enclose every member's rotated bounds
        const common = getCommonBounds(outerMembers, currentMap);
        for (const member of outerMembers) {
          const mb = getElementBounds(member, currentMap);
          expect(common[0]).toBeLessThanOrEqual(mb[0] + 1e-6);
          expect(common[1]).toBeLessThanOrEqual(mb[1] + 1e-6);
          expect(common[2]).toBeGreaterThanOrEqual(mb[2] - 1e-6);
          expect(common[3]).toBeGreaterThanOrEqual(mb[3] - 1e-6);
        }

        // Touching rotated edge of inner-group member rectA selects the entire outer group
        const edgeA = pointRotateRads(
          pointFrom<GlobalPoint>(rectA.x + rectA.width / 2, rectA.y),
          curA,
          rectA.angle,
        );
        const hitSelection = elementsOverlappingBBox({
          elements: allElements,
          elementsMap: currentMap,
          bounds: [edgeA[0] - 3, edgeA[1] - 3, edgeA[0] + 3, edgeA[1] + 3],
          type: "overlap",
          includeStroke: true,
        });
        const selectedIds = new Set(hitSelection.map((el) => el.id));
        expect(selectedIds.has(rectA.id)).toBe(true);
        expect(selectedIds.has(ellipseB.id)).toBe(true);
        expect(selectedIds.has(rectC.id)).toBe(true);
        expect(selectedIds.has(rectOutside.id)).toBe(false);

        // Box strictly outside outer group's common bounds selects nothing
        const emptySelection = elementsOverlappingBBox({
          elements: allElements,
          elementsMap: currentMap,
          bounds: [
            common[0] - 100,
            common[1] - 100,
            common[0] - 80,
            common[1] - 80,
          ],
          type: "overlap",
          includeStroke: true,
        });
        expect(emptySelection).toEqual([]);

        // getMaximumGroups groups all 3 outer members together and keeps outside separate
        const maxGroups = getMaximumGroups([...allElements], currentMap);
        expect(maxGroups).toHaveLength(2);
        const sizes = maxGroups.map((g) => g.length).sort((a, b) => a - b);
        expect(sizes).toEqual([1, 3]);
      }
    });
  });

  describe("rotated arrow + wide bound text bounds", () => {
    it("encloses both rotated arrow points and all 4 world-space corners of wide bound text across 8 angles and horizontal/vertical/diagonal orientations", () => {
      const arrowGeometries: readonly {
        name: string;
        points: readonly LocalPoint[];
        width: number;
        height: number;
      }[] = [
        {
          name: "horizontal",
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(100, 0)],
          width: 100,
          height: 0,
        },
        {
          name: "vertical (x1 === x2)",
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 100)],
          width: 0,
          height: 100,
        },
        {
          name: "diagonal",
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(100, 80)],
          width: 100,
          height: 80,
        },
      ];

      const angles: readonly number[] = [
        0,
        Math.PI / 6,
        Math.PI / 4,
        Math.PI / 2,
        (3 * Math.PI) / 4,
        Math.PI,
        (5 * Math.PI) / 4,
        (3 * Math.PI) / 2,
      ];

      for (const geom of arrowGeometries) {
        for (const angle of angles) {
          const arrow = newArrowElement({
            type: "arrow",
            x: 200,
            y: 200,
            width: geom.width,
            height: geom.height,
            angle: angle as Radians,
            points: geom.points,
            endArrowhead: "arrow",
            elbowed: false,
            seed: 301,
            version: 1,
            versionNonce: 301,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
          arrow.id = `rot-arrow-${geom.name}-${angle}`;

          const boundText = newTextElement({
            x: 200,
            y: 200,
            text: "Very wide bound label text",
            fontSize: 20,
            fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
            containerId: arrow.id,
            seed: 302,
            version: 1,
            versionNonce: 302,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
          boundText.id = `rot-label-${geom.name}-${angle}`;
          boundText.width = 200;
          boundText.height = 20;
          arrow.boundElements = [{ id: boundText.id, type: "text" }];

          const elementsMap = arrayToMap([arrow, boundText]) as ElementsMap;
          const ctx = `${geom.name} angle=${angle.toFixed(3)}`;

          // 1. World-space bounds from getElementBounds
          const bounds = getElementBounds(arrow, elementsMap);
          assertFiniteBounds(bounds, `${ctx} getElementBounds`);

          // Original arrow center without bound text
          const [, , , , origCx, origCy] =
            LinearElementEditor.getElementAbsoluteCoords(
              arrow,
              elementsMap,
              false,
            );
          const origCenter = pointFrom<GlobalPoint>(origCx, origCy);

          // Must enclose arrow endpoints rotated around original center
          for (const localPt of arrow.points) {
            const worldPt = pointRotateRads(
              pointFrom<GlobalPoint>(
                arrow.x + localPt[0],
                arrow.y + localPt[1],
              ),
              origCenter,
              arrow.angle,
            );
            assertWithContext(
              bounds[0] <= worldPt[0] + 1 &&
                bounds[2] >= worldPt[0] - 1 &&
                bounds[1] <= worldPt[1] + 1 &&
                bounds[3] >= worldPt[1] - 1,
              `${ctx}: getElementBounds [${bounds.join(
                ", ",
              )}] does not enclose arrow point (${worldPt[0]}, ${worldPt[1]})`,
            );
          }

          // Must enclose all 4 world-space corners of the 200x20 bound text (no truncation!)
          const { x: tx, y: ty } =
            LinearElementEditor.getBoundTextElementPosition(
              arrow,
              boundText,
              elementsMap,
            );
          const textCorners: readonly GlobalPoint[] = [
            pointFrom<GlobalPoint>(tx, ty),
            pointFrom<GlobalPoint>(tx + boundText.width, ty),
            pointFrom<GlobalPoint>(tx + boundText.width, ty + boundText.height),
            pointFrom<GlobalPoint>(tx, ty + boundText.height),
          ];

          for (const corner of textCorners) {
            assertWithContext(
              bounds[0] <= corner[0] + 1e-4 &&
                bounds[2] >= corner[0] - 1e-4 &&
                bounds[1] <= corner[1] + 1e-4 &&
                bounds[3] >= corner[1] - 1e-4,
              `${ctx}: getElementBounds [${bounds
                .map((n) => n.toFixed(2))
                .join(", ")}] truncates bound text corner (${corner[0].toFixed(
                2,
              )}, ${corner[1].toFixed(2)})`,
            );
          }

          // 2. LinearElementEditor.getElementAbsoluteCoords(..., true) rotated around (cx, cy)
          //    must enclose all 4 world-space corners of the bound text
          const [ax1, ay1, ax2, ay2, acx, acy] =
            LinearElementEditor.getElementAbsoluteCoords(
              arrow,
              elementsMap,
              true,
            );
          const absCenter = pointFrom<GlobalPoint>(acx, acy);
          for (const corner of textCorners) {
            const unrotatedCorner = pointRotateRads(
              corner,
              absCenter,
              -arrow.angle as Radians,
            );
            assertWithContext(
              unrotatedCorner[0] >= ax1 - 1e-4 &&
                unrotatedCorner[0] <= ax2 + 1e-4 &&
                unrotatedCorner[1] >= ay1 - 1e-4 &&
                unrotatedCorner[1] <= ay2 + 1e-4,
              `${ctx}: getElementAbsoluteCoords(..., true) [${ax1.toFixed(
                2,
              )}, ${ay1.toFixed(2)}, ${ax2.toFixed(2)}, ${ay2.toFixed(
                2,
              )}] fails to enclose counter-rotated text corner (${unrotatedCorner[0].toFixed(
                2,
              )}, ${unrotatedCorner[1].toFixed(2)})`,
            );
          }
        }
      }
    });

    it("encloses wide bound text on 1-point rotated arrows (bounds.ts:1201-1225) and curved rotated arrows across angles", () => {
      const angles: readonly number[] = [
        0,
        Math.PI / 4,
        Math.PI / 2,
        (5 * Math.PI) / 4,
      ];

      for (const mode of ["one-point", "curved"] as const) {
        for (const angle of angles) {
          const arrow = newArrowElement({
            type: "arrow",
            x: 200,
            y: 200,
            width: mode === "one-point" ? 0 : 120,
            height: mode === "one-point" ? 0 : 60,
            angle: angle as Radians,
            roundness:
              mode === "curved"
                ? { type: ROUNDNESS.PROPORTIONAL_RADIUS }
                : null,
            points:
              mode === "one-point"
                ? [pointFrom<LocalPoint>(0, 0)]
                : [
                    pointFrom<LocalPoint>(0, 0),
                    pointFrom<LocalPoint>(60, 40),
                    pointFrom<LocalPoint>(120, 60),
                  ],
            endArrowhead: "arrow",
            elbowed: false,
            seed: 315,
            version: 1,
            versionNonce: 315,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
          arrow.id = `rot-${mode}-arrow-${angle}`;

          const boundText = newTextElement({
            x: 200,
            y: 200,
            text: "Wide Label For Edge Arrow",
            fontSize: 20,
            fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
            containerId: arrow.id,
            seed: 316,
            version: 1,
            versionNonce: 316,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
          boundText.id = `rot-${mode}-label-${angle}`;
          boundText.width = 200;
          boundText.height = 24;
          arrow.boundElements = [{ id: boundText.id, type: "text" }];

          const elementsMap = arrayToMap([arrow, boundText]) as ElementsMap;
          const bounds = getElementBounds(arrow, elementsMap);
          const ctx = `${mode} arrow angle=${angle.toFixed(3)}`;
          assertFiniteBounds(bounds, ctx);

          const { x: tx, y: ty } =
            LinearElementEditor.getBoundTextElementPosition(
              arrow,
              boundText,
              elementsMap,
            );
          const textCorners: readonly GlobalPoint[] = [
            pointFrom<GlobalPoint>(tx, ty),
            pointFrom<GlobalPoint>(tx + boundText.width, ty),
            pointFrom<GlobalPoint>(tx + boundText.width, ty + boundText.height),
            pointFrom<GlobalPoint>(tx, ty + boundText.height),
          ];
          for (const corner of textCorners) {
            assertWithContext(
              bounds[0] <= corner[0] + 1e-4 &&
                bounds[2] >= corner[0] - 1e-4 &&
                bounds[1] <= corner[1] + 1e-4 &&
                bounds[3] >= corner[1] - 1e-4,
              `${ctx}: bounds [${bounds.join(
                ", ",
              )}] failed to enclose bound text corner (${corner[0]}, ${
                corner[1]
              })`,
            );
          }
        }
      }
    });
  });

  describe("degenerate getArrowheadPoints & getBoundsFromPoints", () => {
    it("never throws or emits NaN/Infinity for 1-pt, coincident, and zero-length start/end segment arrows across all Arrowhead types", () => {
      const degenerateGeometries: readonly {
        name: string;
        points: readonly LocalPoint[];
      }[] = [
        {
          name: "1-point",
          points: [pointFrom<LocalPoint>(0, 0)],
        },
        {
          name: "2-point coincident",
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 0)],
        },
        {
          name: "3-point zero-length start segment",
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(100, 0),
          ],
        },
        {
          name: "3-point zero-length end segment",
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(100, 0),
            pointFrom<LocalPoint>(100, 0),
          ],
        },
      ];

      const roundnessModes = [
        null,
        { type: ROUNDNESS.PROPORTIONAL_RADIUS },
      ] as const;

      for (const geom of degenerateGeometries) {
        for (const roundness of roundnessModes) {
          for (const arrowhead of ALL_ARROWHEADS) {
            const arrow = newArrowElement({
              type: "arrow",
              x: 50,
              y: 50,
              width: 100,
              height: 0,
              points: geom.points,
              roundness,
              startArrowhead: arrowhead,
              endArrowhead: arrowhead,
              elbowed: false,
              seed: 401,
              version: 1,
              versionNonce: 401,
              created: 1,
            }) as NonDeleted<ExcalidrawArrowElement>;

            const ctx = `${geom.name} roundness=${
              roundness ? "proportional" : "sharp"
            } arrowhead=${arrowhead}`;
            const shape = ShapeCache.generateElementShape(arrow, null);
            assertDrawableFinite(shape, `${ctx} ShapeCache`);

            for (const position of ["start", "end"] as const) {
              const pts = getArrowheadPoints(arrow, shape, position, arrowhead);
              if (pts !== null) {
                for (let idx = 0; idx < pts.length; idx++) {
                  assertWithContext(
                    Number.isFinite(pts[idx]),
                    `${ctx} pos=${position}: pts[${idx}]=${pts[idx]} is not finite`,
                  );
                }
              }
            }
          }
        }
      }
    });

    it("returns finite non-inverted bounds for empty and single-point getBoundsFromPoints inputs", () => {
      const emptyBounds = getBoundsFromPoints<LocalPoint>([]);
      assertFiniteBounds(emptyBounds, "getBoundsFromPoints([])");

      const singleBounds = getBoundsFromPoints<LocalPoint>(
        [pointFrom<LocalPoint>(12, -7)],
        5,
      );
      expect(singleBounds).toEqual([7, -12, 17, -2]);
    });

    it("getMinMaxXYFromCurvePathOps computes exact bounds for lineTo, qcurveTo, mixed ops (with transformXY), and returns finite bounds for empty/move-only ops (bounds.ts:637-688)", () => {
      // 1. Empty & move-only ops MUST return finite non-inverted bounds (never +-Infinity)
      const emptyOpsBounds = getMinMaxXYFromCurvePathOps([]);
      assertFiniteBounds(emptyOpsBounds, "getMinMaxXYFromCurvePathOps([])");

      const moveOnlyBounds = getMinMaxXYFromCurvePathOps([
        { op: "move", data: [10, 20] },
      ]);
      assertFiniteBounds(
        moveOnlyBounds,
        "getMinMaxXYFromCurvePathOps([move(10, 20)])",
      );

      // 2. move + lineTo (unrotated & 90-degree rotated via transformXY)
      const lineOps: Op[] = [
        { op: "move", data: [0, 0] },
        { op: "lineTo", data: [100, 0] },
        { op: "lineTo", data: [100, 50] },
      ];
      const lineBounds = getMinMaxXYFromCurvePathOps(lineOps);
      assertFiniteBounds(lineBounds, "lineTo unrotated");
      expect(lineBounds[0]).toBeCloseTo(0, 6);
      expect(lineBounds[1]).toBeCloseTo(0, 6);
      expect(lineBounds[2]).toBeCloseTo(100, 6);
      expect(lineBounds[3]).toBeCloseTo(50, 6);

      const rotate90 = (p: GlobalPoint): GlobalPoint =>
        pointRotateRads(
          p,
          pointFrom<GlobalPoint>(0, 0),
          (Math.PI / 2) as Radians,
        );
      const rotLineBounds = getMinMaxXYFromCurvePathOps(lineOps, rotate90);
      assertFiniteBounds(rotLineBounds, "lineTo rotated 90deg");
      expect(rotLineBounds[0]).toBeCloseTo(-50, 5);
      expect(rotLineBounds[1]).toBeCloseTo(0, 5);
      expect(rotLineBounds[2]).toBeCloseTo(0, 5);
      expect(rotLineBounds[3]).toBeCloseTo(100, 5);

      // 3. move + qcurveTo: (0, 0) -> ctrl (50, 100) -> (100, 0) has exact peak y = 50 at t = 0.5
      const qcurveOps: Op[] = [
        { op: "move", data: [0, 0] },
        { op: "qcurveTo", data: [50, 100, 100, 0] } as unknown as Op,
      ];
      const qBounds = getMinMaxXYFromCurvePathOps(qcurveOps);
      assertFiniteBounds(qBounds, "qcurveTo unrotated");
      expect(qBounds[0]).toBeCloseTo(0, 5);
      expect(qBounds[1]).toBeCloseTo(0, 5);
      expect(qBounds[2]).toBeCloseTo(100, 5);
      expect(qBounds[3]).toBeCloseTo(50, 5);

      const rotQBounds = getMinMaxXYFromCurvePathOps(qcurveOps, rotate90);
      assertFiniteBounds(rotQBounds, "qcurveTo rotated 90deg");
      expect(rotQBounds[0]).toBeCloseTo(-50, 4);
      expect(rotQBounds[1]).toBeCloseTo(0, 4);
      expect(rotQBounds[2]).toBeCloseTo(0, 4);
      expect(rotQBounds[3]).toBeCloseTo(100, 4);

      // 4. Mixed move + lineTo + qcurveTo + bcurveTo sequence
      const mixedOps: Op[] = [
        { op: "move", data: [-20, 0] },
        { op: "lineTo", data: [0, 0] },
        { op: "qcurveTo", data: [50, 100, 100, 0] } as unknown as Op,
        { op: "bcurveTo", data: [120, -40, 160, -40, 180, 0] },
      ];
      const mixedBounds = getMinMaxXYFromCurvePathOps(mixedOps);
      assertFiniteBounds(mixedBounds, "mixed ops");
      expect(mixedBounds[0]).toBeCloseTo(-20, 5);
      expect(mixedBounds[1]).toBeLessThan(-20);
      expect(mixedBounds[2]).toBeCloseTo(180, 5);
      expect(mixedBounds[3]).toBeCloseTo(50, 5);
    });

    it("getArrowheadPoints guards synthetic ops.length < 2 and zero-distance cubic (p0=p1=p2=p3) directly without throwing or NaN (bounds.ts:1012, 1058)", () => {
      const arrow = newArrowElement({
        type: "arrow",
        x: 0,
        y: 0,
        width: 100,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(100, 0)],
        startArrowhead: "arrow",
        endArrowhead: "arrow",
        elbowed: false,
        seed: 410,
        version: 1,
        versionNonce: 410,
        created: 1,
      }) as NonDeleted<ExcalidrawArrowElement>;

      const baseShape = ShapeCache.generateElementShape(arrow, null);
      const singleOpShape: Drawable[] = [
        {
          ...baseShape[0],
          sets: [
            {
              type: "path",
              ops: [{ op: "move", data: [0, 0] }],
            },
          ],
        },
      ];

      for (const position of ["start", "end"] as const) {
        expect(
          getArrowheadPoints(arrow, singleOpShape, position, "arrow"),
        ).toBeNull();
      }

      // Zero-distance degenerate cubic: p0 === p1 === p2 === p3 === (10, 20) -> distance === 0
      const zeroDistShape: Drawable[] = [
        {
          ...baseShape[0],
          sets: [
            {
              type: "path",
              ops: [
                { op: "move", data: [10, 20] },
                { op: "bcurveTo", data: [10, 20, 10, 20, 10, 20] },
              ],
            },
          ],
        },
      ];

      for (const head of [
        "arrow",
        "triangle",
        "circle",
        "diamond",
        "cardinality_many",
      ] as const) {
        for (const position of ["start", "end"] as const) {
          const pts = getArrowheadPoints(arrow, zeroDistShape, position, head);
          if (pts !== null) {
            for (let i = 0; i < pts.length; i++) {
              assertWithContext(
                Number.isFinite(pts[i]),
                `zero-distance cubic head=${head} pos=${position}: pts[${i}]=${pts[i]}`,
              );
            }
          }
        }
      }
    });
  });

  describe("mutateElement integrity & ShapeCache invalidation contract", () => {
    it("applies mutations that change ONLY points[0] on 1-pt and 2-pt linear elements and bumps version", () => {
      const onePtLine = newLinearElement({
        type: "line",
        x: 10,
        y: 20,
        width: 0,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0)],
        seed: 501,
        version: 1,
        versionNonce: 501,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawLinearElement>>;

      const twoPtLine = newLinearElement({
        type: "line",
        x: 10,
        y: 20,
        width: 100,
        height: 50,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(100, 50)],
        seed: 502,
        version: 1,
        versionNonce: 502,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawLinearElement>>;

      const twoPtArrow = newArrowElement({
        type: "arrow",
        x: 30,
        y: 40,
        width: 100,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(100, 0)],
        endArrowhead: "arrow",
        elbowed: false,
        seed: 503,
        version: 1,
        versionNonce: 503,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;

      const elementsMap = arrayToMap([
        onePtLine,
        twoPtLine,
        twoPtArrow,
      ]) as ElementsMap;

      const v1 = onePtLine.version;
      mutateElement(onePtLine, elementsMap, {
        points: [pointFrom<LocalPoint>(15, 25)],
      });
      expect(onePtLine.version).toBe(v1 + 1);
      expect(onePtLine.points[0]).toEqual([15, 25]);

      const v2 = twoPtLine.version;
      mutateElement(twoPtLine, elementsMap, {
        points: [pointFrom<LocalPoint>(12, -8), pointFrom<LocalPoint>(100, 50)],
      });
      expect(twoPtLine.version).toBe(v2 + 1);
      expect(twoPtLine.points[0]).toEqual([12, -8]);

      const v3 = twoPtArrow.version;
      mutateElement(twoPtArrow, elementsMap, {
        points: [pointFrom<LocalPoint>(-15, 5), pointFrom<LocalPoint>(100, 0)],
      });
      expect(twoPtArrow.version).toBe(v3 + 1);
      expect(twoPtArrow.points[0]).toEqual([-15, 5]);
    });

    it("invalidates ShapeCache on visual property mutations and preserves ShapeCache on transform-only mutations", () => {
      const rect = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 120,
        height: 80,
        strokeColor: "#1e1e1e",
        backgroundColor: "transparent",
        fillStyle: "hachure",
        roundness: null,
        opacity: 100,
        angle: 0 as Radians,
        seed: 601,
        version: 1,
        versionNonce: 601,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;

      const arrow = newArrowElement({
        type: "arrow",
        x: 0,
        y: 100,
        width: 150,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(150, 0)],
        endArrowhead: "arrow",
        elbowed: false,
        seed: 602,
        version: 1,
        versionNonce: 602,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;

      const elementsMap = arrayToMap([rect, arrow]) as ElementsMap;

      // Visual mutations MUST invalidate ShapeCache
      ShapeCache.generateElementShape(rect, null);
      expect(ShapeCache.get(rect, null)).toBeDefined();
      mutateElement(rect, elementsMap, { strokeColor: "#e03131" });
      expect(ShapeCache.get(rect, null)).toBeUndefined();

      ShapeCache.generateElementShape(rect, null);
      expect(ShapeCache.get(rect, null)).toBeDefined();
      mutateElement(rect, elementsMap, { backgroundColor: "#a5d8ff" });
      expect(ShapeCache.get(rect, null)).toBeUndefined();

      ShapeCache.generateElementShape(rect, null);
      expect(ShapeCache.get(rect, null)).toBeDefined();
      mutateElement(rect, elementsMap, {
        roundness: { type: ROUNDNESS.ADAPTIVE_RADIUS },
      });
      expect(ShapeCache.get(rect, null)).toBeUndefined();

      ShapeCache.generateElementShape(arrow, null);
      expect(ShapeCache.get(arrow, null)).toBeDefined();
      mutateElement(arrow, elementsMap, { endArrowhead: "triangle" });
      expect(ShapeCache.get(arrow, null)).toBeUndefined();

      // Remaining visual & geometry properties MUST invalidate ShapeCache
      ShapeCache.generateElementShape(rect, null);
      mutateElement(rect, elementsMap, { strokeWidth: 4 });
      expect(ShapeCache.get(rect, null)).toBeUndefined();

      ShapeCache.generateElementShape(rect, null);
      mutateElement(rect, elementsMap, { strokeStyle: "dashed" });
      expect(ShapeCache.get(rect, null)).toBeUndefined();

      ShapeCache.generateElementShape(rect, null);
      mutateElement(rect, elementsMap, { fillStyle: "solid" });
      expect(ShapeCache.get(rect, null)).toBeUndefined();

      ShapeCache.generateElementShape(rect, null);
      mutateElement(rect, elementsMap, { roughness: 2 });
      expect(ShapeCache.get(rect, null)).toBeUndefined();

      ShapeCache.generateElementShape(rect, null);
      mutateElement(rect, elementsMap, { width: 150 });
      expect(ShapeCache.get(rect, null)).toBeUndefined();

      ShapeCache.generateElementShape(rect, null);
      mutateElement(rect, elementsMap, { height: 110 });
      expect(ShapeCache.get(rect, null)).toBeUndefined();

      ShapeCache.generateElementShape(arrow, null);
      mutateElement(arrow, elementsMap, { startArrowhead: "bar" });
      expect(ShapeCache.get(arrow, null)).toBeUndefined();

      ShapeCache.generateElementShape(arrow, null);
      mutateElement(arrow, elementsMap, {
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(180, 20)],
      });
      expect(ShapeCache.get(arrow, null)).toBeUndefined();

      // Pure transform / opacity / non-visual metadata mutations MUST preserve cached shape identity
      const cachedRectShape = ShapeCache.generateElementShape(rect, null);
      mutateElement(rect, elementsMap, { x: 45 });
      expect(ShapeCache.get(rect, null)).toBe(cachedRectShape);

      mutateElement(rect, elementsMap, { y: 80 });
      expect(ShapeCache.get(rect, null)).toBe(cachedRectShape);

      mutateElement(rect, elementsMap, { angle: 0.75 as Radians });
      expect(ShapeCache.get(rect, null)).toBe(cachedRectShape);

      mutateElement(rect, elementsMap, { opacity: 50 });
      expect(ShapeCache.get(rect, null)).toBe(cachedRectShape);

      mutateElement(rect, elementsMap, { locked: true });
      expect(ShapeCache.get(rect, null)).toBe(cachedRectShape);

      mutateElement(rect, elementsMap, { groupIds: ["meta-grp-1"] });
      expect(ShapeCache.get(rect, null)).toBe(cachedRectShape);

      mutateElement(rect, elementsMap, { link: "https://excalidraw.com" });
      expect(ShapeCache.get(rect, null)).toBe(cachedRectShape);

      mutateElement(rect, elementsMap, { frameId: "frame-meta-1" });
      expect(ShapeCache.get(rect, null)).toBe(cachedRectShape);
    });
  });

  describe("rotateMultipleElements 2-pass bound-arrow routing & batched triggerUpdate contract", () => {
    const createOriginalElementsMap = (scene: Scene) =>
      new Map(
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
          },
        ]),
      );

    it("keeps selected elbow arrows attached identically across all z-orderings and unbinds unselected targets before routing", () => {
      const env = getRenderEnvironment();

      const runWithOrder = (order: readonly ("elbow" | "boxA" | "boxB")[]) => {
        const boxA = newElement({
          type: "rectangle",
          x: 0,
          y: 100,
          width: 100,
          height: 80,
          boundElements: [{ id: "rot-sel-elbow", type: "arrow" }],
          seed: 5101,
          version: 1,
          versionNonce: 5101,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        boxA.id = "rot-sel-box-a";

        const boxB = newElement({
          type: "rectangle",
          x: 320,
          y: 100,
          width: 100,
          height: 80,
          boundElements: [{ id: "rot-sel-elbow", type: "arrow" }],
          seed: 5102,
          version: 1,
          versionNonce: 5102,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        boxB.id = "rot-sel-box-b";

        const elbow = newArrowElement({
          type: "arrow",
          x: 100,
          y: 140,
          width: 220,
          height: 0,
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(220, 0)],
          boundElements: [{ id: "rot-sel-elbow-label", type: "text" }],
          elbowed: true,
          seed: 5103,
          version: 1,
          versionNonce: 5103,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawElbowArrowElement>>;
        elbow.id = "rot-sel-elbow";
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

        const elbowLabel = newTextElement({
          x: 180,
          y: 130,
          text: "SelectedElbowLabel",
          originalText: "SelectedElbowLabel",
          containerId: elbow.id,
          seed: 5104,
          version: 1,
          versionNonce: 5104,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
        elbowLabel.id = "rot-sel-elbow-label";

        const byKey = { elbow, boxA, boxB };
        const selected = order.map((k) => byKey[k]);
        const scene = new Scene(syncInvalidIndices([...selected, elbowLabel]));
        const origMap = createOriginalElementsMap(scene);
        const [minX, minY, maxX, maxY] = getCommonBounds(selected, origMap);
        const cx = (minX + maxX) / 2;
        const cy = (minY + maxY) / 2;
        const targetAngle = Math.PI / 2;
        const pointerX = cx + Math.sin(targetAngle) * 200;
        const pointerY = cy - Math.cos(targetAngle) * 200;

        const triggerSpy = vi.spyOn(scene, "triggerUpdate");
        transformElements(
          origMap,
          "rotation",
          selected,
          scene,
          false,
          false,
          false,
          pointerX,
          pointerY,
          cx,
          cy,
          env,
        );

        expect(triggerSpy).toHaveBeenCalledTimes(1);

        const map = scene.getNonDeletedElementsMap();
        const startGlobal =
          LinearElementEditor.getPointAtIndexGlobalCoordinates(elbow, 0, map);
        const endGlobal = LinearElementEditor.getPointAtIndexGlobalCoordinates(
          elbow,
          -1,
          map,
        );
        const [ax1, ay1, ax2, ay2] = getElementBounds(boxA, map);
        const [bx1, by1, bx2, by2] = getElementBounds(boxB, map);

        // Both endpoints must stay attached near rotated boxA & boxB (not left at old y=140!)
        expect(elbow.angle).toBe(0);
        expect(startGlobal[0]).toBeGreaterThanOrEqual(ax1 - 20);
        expect(startGlobal[0]).toBeLessThanOrEqual(ax2 + 20);
        expect(startGlobal[1]).toBeGreaterThanOrEqual(ay1 - 20);
        expect(startGlobal[1]).toBeLessThanOrEqual(ay2 + 20);
        expect(endGlobal[0]).toBeGreaterThanOrEqual(bx1 - 20);
        expect(endGlobal[0]).toBeLessThanOrEqual(bx2 + 20);
        expect(endGlobal[1]).toBeGreaterThanOrEqual(by1 - 20);
        expect(endGlobal[1]).toBeLessThanOrEqual(by2 + 20);

        return {
          x: elbow.x,
          y: elbow.y,
          points: elbow.points.map((p) => [p[0], p[1]]),
          boxA: [boxA.x, boxA.y, boxA.angle],
          boxB: [boxB.x, boxB.y, boxB.angle],
        };
      };

      const orderElbowFirst = runWithOrder(["elbow", "boxA", "boxB"]);
      const orderElbowMiddle = runWithOrder(["boxA", "elbow", "boxB"]);
      const orderElbowLast = runWithOrder(["boxA", "boxB", "elbow"]);

      expect(orderElbowFirst).toEqual(orderElbowLast);
      expect(orderElbowMiddle).toEqual(orderElbowLast);

      // Selected elbow arrow bound to boxA (selected) & boxC (UNSELECTED):
      // Pass 1 must unbind boxC & rotate boxA before Pass 2 routes the elbow arrow.
      const boxA = newElement({
        type: "rectangle",
        x: 0,
        y: 100,
        width: 100,
        height: 80,
        boundElements: [{ id: "rot-half-elbow", type: "arrow" }],
        seed: 5111,
        version: 1,
        versionNonce: 5111,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      boxA.id = "rot-half-box-a";

      const boxC = newElement({
        type: "rectangle",
        x: 320,
        y: 100,
        width: 100,
        height: 80,
        boundElements: [{ id: "rot-half-elbow", type: "arrow" }],
        seed: 5112,
        version: 1,
        versionNonce: 5112,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      boxC.id = "rot-half-box-c";

      const halfElbow = newArrowElement({
        type: "arrow",
        x: 100,
        y: 140,
        width: 220,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(220, 0)],
        elbowed: true,
        seed: 5113,
        version: 1,
        versionNonce: 5113,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawElbowArrowElement>>;
      halfElbow.id = "rot-half-elbow";
      halfElbow.startBinding = {
        elementId: boxA.id,
        fixedPoint: [1, 0.5],
        mode: "orbit",
      };
      halfElbow.endBinding = {
        elementId: boxC.id,
        fixedPoint: [0, 0.5],
        mode: "orbit",
      };

      const halfScene = new Scene(syncInvalidIndices([halfElbow, boxA, boxC]));
      const halfOrig = createOriginalElementsMap(halfScene);
      const halfTriggerSpy = vi.spyOn(halfScene, "triggerUpdate");
      transformElements(
        halfOrig,
        "rotation",
        [halfElbow, boxA],
        halfScene,
        false,
        false,
        false,
        360,
        140,
        160,
        140,
        env,
      );

      expect(halfTriggerSpy).toHaveBeenCalledTimes(1);
      expect(halfElbow.startBinding?.elementId).toBe(boxA.id);
      expect(halfElbow.endBinding).toBeNull();
      expect(boxC.boundElements).toEqual([]);
      const halfMap = halfScene.getNonDeletedElementsMap();
      const halfStart = LinearElementEditor.getPointAtIndexGlobalCoordinates(
        halfElbow,
        0,
        halfMap,
      );
      const [hax1, hay1, hax2, hay2] = getElementBounds(boxA, halfMap);
      expect(halfStart[0]).toBeGreaterThanOrEqual(hax1 - 20);
      expect(halfStart[0]).toBeLessThanOrEqual(hax2 + 20);
      expect(halfStart[1]).toBeGreaterThanOrEqual(hay1 - 20);
      expect(halfStart[1]).toBeLessThanOrEqual(hay2 + 20);
    });

    it("batches multi-select rotation into a single scene.triggerUpdate(), deduplicates unselected shared bound arrows, exposes zero torn observer state, and matches 2-pass oracle", () => {
      const env = getRenderEnvironment();

      const buildFixture = () => {
        const boxA = newElement({
          type: "rectangle",
          x: 0,
          y: 100,
          width: 100,
          height: 80,
          boundElements: [
            { id: "rot-box-a-label", type: "text" },
            { id: "rot-shared-simple", type: "arrow" },
            { id: "rot-shared-elbow", type: "arrow" },
          ],
          seed: 5201,
          version: 1,
          versionNonce: 5201,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        boxA.id = "rot-box-a";

        const boxALabel = newTextElement({
          x: 20,
          y: 128,
          text: "Node A",
          originalText: "Node A",
          containerId: boxA.id,
          seed: 5202,
          version: 1,
          versionNonce: 5202,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
        boxALabel.id = "rot-box-a-label";

        const boxB = newElement({
          type: "rectangle",
          x: 300,
          y: 260,
          width: 100,
          height: 80,
          boundElements: [
            { id: "rot-shared-simple", type: "arrow" },
            { id: "rot-shared-elbow", type: "arrow" },
          ],
          seed: 5203,
          version: 1,
          versionNonce: 5203,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        boxB.id = "rot-box-b";

        const outsideAnchor = newElement({
          type: "rectangle",
          x: 640,
          y: 120,
          width: 100,
          height: 80,
          boundElements: [{ id: "rot-unbound-arrow", type: "arrow" }],
          seed: 5204,
          version: 1,
          versionNonce: 5204,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        outsideAnchor.id = "rot-outside-anchor";

        const sharedSimple = newArrowElement({
          type: "arrow",
          x: 100,
          y: 140,
          width: 200,
          height: 160,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(200, 160),
          ],
          boundElements: [{ id: "rot-shared-simple-label", type: "text" }],
          elbowed: false,
          seed: 5205,
          version: 1,
          versionNonce: 5205,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
        sharedSimple.id = "rot-shared-simple";
        sharedSimple.startBinding = {
          elementId: boxA.id,
          fixedPoint: [1, 0.5],
          mode: "orbit",
        };
        sharedSimple.endBinding = {
          elementId: boxB.id,
          fixedPoint: [0, 0.5],
          mode: "orbit",
        };

        const sharedSimpleLabel = newTextElement({
          x: 180,
          y: 210,
          text: "SharedLink",
          originalText: "SharedLink",
          containerId: sharedSimple.id,
          seed: 5206,
          version: 1,
          versionNonce: 5206,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
        sharedSimpleLabel.id = "rot-shared-simple-label";

        const sharedElbow = newArrowElement({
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
          seed: 5207,
          version: 1,
          versionNonce: 5207,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawElbowArrowElement>>;
        sharedElbow.id = "rot-shared-elbow";
        sharedElbow.startBinding = {
          elementId: boxA.id,
          fixedPoint: [1, 0.5],
          mode: "orbit",
        };
        sharedElbow.endBinding = {
          elementId: boxB.id,
          fixedPoint: [0, 0.5],
          mode: "orbit",
        };

        const unboundArrow = newArrowElement({
          type: "arrow",
          x: 420,
          y: 160,
          width: 220,
          height: 0,
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(220, 0)],
          elbowed: false,
          seed: 5208,
          version: 1,
          versionNonce: 5208,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
        unboundArrow.id = "rot-unbound-arrow";
        unboundArrow.endBinding = {
          elementId: outsideAnchor.id,
          fixedPoint: [0, 0.5],
          mode: "orbit",
        };

        const scene = new Scene(
          syncInvalidIndices([
            boxA,
            boxALabel,
            boxB,
            outsideAnchor,
            sharedSimple,
            sharedSimpleLabel,
            sharedElbow,
            unboundArrow,
          ]),
        );
        return {
          scene,
          boxA,
          boxALabel,
          boxB,
          outsideAnchor,
          sharedSimple,
          sharedSimpleLabel,
          sharedElbow,
          unboundArrow,
        };
      };

      const snapshot = (scene: Scene) =>
        scene.getNonDeletedElements().map((el) => ({
          id: el.id,
          x: el.x,
          y: el.y,
          angle: el.angle,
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

      const batched = buildFixture();
      const oracle = buildFixture();
      const origBatched = createOriginalElementsMap(batched.scene);
      const selectedBatched = [
        batched.boxA,
        batched.boxB,
        batched.unboundArrow,
      ];
      const [minX, minY, maxX, maxY] = getCommonBounds(
        selectedBatched,
        origBatched,
      );
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      const targetAngle = Math.PI / 2;
      const pointerX = cx + Math.sin(targetAngle) * 200;
      const pointerY = cy - Math.cos(targetAngle) * 200;

      const prevNonce = batched.scene.getSceneNonce();
      const simplePrevVersion = batched.sharedSimple.version;
      const elbowPrevVersion = batched.sharedElbow.version;

      const triggerSpy = vi.spyOn(batched.scene, "triggerUpdate");
      const observerSnapshots: ReturnType<typeof snapshot>[] = [];
      const unsubscribe = batched.scene.onUpdate(() => {
        observerSnapshots.push(snapshot(batched.scene));
      });

      try {
        transformElements(
          origBatched,
          "rotation",
          selectedBatched,
          batched.scene,
          false,
          false,
          false,
          pointerX,
          pointerY,
          cx,
          cy,
          env,
        );
      } finally {
        unsubscribe();
      }

      // Single batched triggerUpdate + atomic observer snapshot
      expect(triggerSpy).toHaveBeenCalledTimes(1);
      expect(observerSnapshots).toHaveLength(1);
      expect(batched.scene.getSceneNonce()).not.toBe(prevNonce);
      const finalSnapshot = snapshot(batched.scene);
      expect(observerSnapshots[0]).toEqual(finalSnapshot);

      // Unselected shared arrows updated ONCE (deduplicated across boxA & boxB)
      expect(batched.sharedSimple.version).toBe(simplePrevVersion + 1);
      expect(batched.sharedElbow.version).toBe(elbowPrevVersion + 1);
      expect(batched.unboundArrow.endBinding).toBeNull();
      expect(batched.outsideAnchor.boundElements).toEqual([]);

      // Oracle: rotate boxA, boxB, boxALabel, unboundArrow to exact same angles/coords,
      // then update sharedSimple & sharedElbow ONCE against FINAL rotated boxA & boxB.
      oracle.scene.mutateElement(oracle.boxA, {
        x: batched.boxA.x,
        y: batched.boxA.y,
        angle: batched.boxA.angle,
      });
      oracle.scene.mutateElement(oracle.boxALabel, {
        x: batched.boxALabel.x,
        y: batched.boxALabel.y,
        angle: batched.boxALabel.angle,
      });
      oracle.scene.mutateElement(oracle.boxB, {
        x: batched.boxB.x,
        y: batched.boxB.y,
        angle: batched.boxB.angle,
      });
      oracle.scene.mutateElement(oracle.unboundArrow, {
        x: batched.unboundArrow.x,
        y: batched.unboundArrow.y,
        angle: batched.unboundArrow.angle,
        endBinding: null,
      });
      oracle.scene.mutateElement(oracle.outsideAnchor, { boundElements: [] });

      const oracleMap = oracle.scene.getNonDeletedElementsMap();
      updateBoundArrow(oracle.sharedSimple, oracle.scene, oracleMap, env);
      updateBoundArrow(oracle.sharedElbow, oracle.scene, oracleMap, env);

      expect(finalSnapshot).toEqual(snapshot(oracle.scene));
    });

    it("suppresses scene.triggerUpdate() when rotating a frame-only multi-selection", () => {
      const frame1 = newFrameElement({
        x: 0,
        y: 0,
        width: 200,
        height: 150,
        name: "F1",
        seed: 5301,
        version: 1,
        versionNonce: 5301,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      frame1.id = "rot-noop-f1";
      const frame2 = newFrameElement({
        x: 260,
        y: 0,
        width: 200,
        height: 150,
        name: "F2",
        seed: 5302,
        version: 1,
        versionNonce: 5302,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFrameElement>>;
      frame2.id = "rot-noop-f2";

      const scene = new Scene(syncInvalidIndices([frame1, frame2]));
      const orig = createOriginalElementsMap(scene);
      const prevNonce = scene.getSceneNonce();
      const triggerSpy = vi.spyOn(scene, "triggerUpdate");

      transformElements(
        orig,
        "rotation",
        [frame1, frame2],
        scene,
        false,
        false,
        false,
        400,
        300,
        230,
        75,
      );

      expect(triggerSpy).toHaveBeenCalledTimes(0);
      expect(scene.getSceneNonce()).toBe(prevNonce);
    });
  });

  describe("ElementBounds, BoundTextPositionCache, LinearElementPathMetricsCache & ElementShapesCache invalidation contract", () => {
    it("caches version === 0 elements and invalidates ElementBounds & ElementShapesCache on same-version/new-versionNonce mutations", () => {
      const rect = newElement({
        type: "rectangle",
        x: 20,
        y: 30,
        width: 100,
        height: 60,
        angle: (Math.PI / 4) as Radians,
        seed: 6101,
        version: 0,
        versionNonce: 1001,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rect.id = "cache-v0-rect";

      const map = arrayToMap([rect]) as ElementsMap;

      // 1. version === 0 must actually hit cache (returning exact cached array reference)
      const rotBefore1 = getElementBounds(rect, map, false);
      const rotBefore2 = getElementBounds(rect, map, false);
      const nonRotBefore1 = getElementBounds(rect, map, true);
      const nonRotBefore2 = getElementBounds(rect, map, true);
      expect(rotBefore2).toBe(rotBefore1);
      expect(nonRotBefore2).toBe(nonRotBefore1);

      const [sidesBefore] = deconstructRectanguloidElement(rect);
      expect(sidesBefore[0][0][0]).toBeGreaterThanOrEqual(20);
      expect(sidesBefore[0][0][0]).toBeLessThan(21);

      // 2. Same version (0), new versionNonce + geometry -> MUST invalidate all caches!
      mutateElement(rect, map, {
        x: 250,
        y: 180,
        width: 140,
        version: 0,
      });
      expect(rect.version).toBe(0);
      expect(rect.versionNonce).not.toBe(1001);

      const rotAfter = getElementBounds(rect, map, false);
      const nonRotAfter = getElementBounds(rect, map, true);
      const rotOracle = getElementBounds({ ...rect }, map, false);
      const nonRotOracle = getElementBounds({ ...rect }, map, true);

      expect(rotAfter).toEqual(rotOracle);
      expect(nonRotAfter).toEqual(nonRotOracle);
      expect(rotAfter).not.toEqual(rotBefore1);
      expect(nonRotAfter).not.toEqual(nonRotBefore1);

      const [sidesAfter] = deconstructRectanguloidElement(rect);
      const [sidesOracle] = deconstructRectanguloidElement({ ...rect });
      expect(sidesAfter).toEqual(sidesOracle);
      expect(sidesAfter[0][0][0]).toBeGreaterThanOrEqual(250);
      expect(sidesAfter[0][0][0]).toBeLessThan(251);
    });

    it("invalidates arrow ElementBounds when bound text mutates, drags labelPosition, toggles presence in elementsMap, or is replaced during live edit/undo while arrow stays untouched", () => {
      const arrow = newArrowElement({
        type: "arrow",
        x: 100,
        y: 100,
        width: 220,
        height: 40,
        angle: (Math.PI / 6) as Radians,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(220, 40)],
        boundElements: [{ id: "cache-arrow-label", type: "text" }],
        elbowed: false,
        seed: 6201,
        version: 3,
        versionNonce: 6201,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arrow.id = "cache-arrow-container";

      const label = newTextElement({
        x: 190,
        y: 110,
        text: "Hi",
        originalText: "Hi",
        width: 40,
        height: 20,
        containerId: arrow.id,
        seed: 6202,
        version: 2,
        versionNonce: 6202,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      label.id = "cache-arrow-label";
      label.labelPosition = 0.5;

      const origArrowVersion = arrow.version;
      const origArrowNonce = arrow.versionNonce;
      const fullMap = arrayToMap([arrow, label]) as ElementsMap;

      // (a) Warm arrow cache via getCommonBounds([arrow]) (which omits label from its map),
      //     then query with fullMap -> MUST include label and match fresh clone oracle!
      const noLabelBounds = getCommonBounds([arrow]);
      const withLabelBounds = getElementBounds(arrow, fullMap, false);
      const withLabelOracle = getElementBounds({ ...arrow }, fullMap, false);
      expect(withLabelBounds).toEqual(withLabelOracle);
      expect(getCommonBounds([arrow])).toEqual(noLabelBounds);

      // (b) Mutate label dimensions while arrow stays untouched
      mutateElement(label, fullMap, { width: 260, height: 90 });
      expect(arrow.version).toBe(origArrowVersion);
      expect(arrow.versionNonce).toBe(origArrowNonce);

      const resizedRot = getElementBounds(arrow, fullMap, false);
      const resizedNonRot = getElementBounds(arrow, fullMap, true);
      expect(resizedRot).toEqual(
        getElementBounds({ ...arrow }, fullMap, false),
      );
      expect(resizedNonRot).toEqual(
        getElementBounds({ ...arrow }, fullMap, true),
      );
      expect(resizedRot[2] - resizedRot[0]).toBeGreaterThan(
        withLabelBounds[2] - withLabelBounds[0],
      );

      // (c) Drag labelPosition along the arrow (arrow still untouched)
      const preDragLabel = { ...label };
      mutateElement(label, fullMap, { labelPosition: 0.95 });
      const draggedRot = getElementBounds(arrow, fullMap, false);
      expect(draggedRot).toEqual(
        getElementBounds({ ...arrow }, fullMap, false),
      );
      expect(draggedRot[2]).toBeGreaterThan(resizedRot[2]);

      // (d) Live editingTextElement replacement via newElementWith (new object in map2),
      //     followed by undo restoring preDragLabel in map3 while arrow object is identical!
      const liveEditedLabel = newElementWith(label, {
        width: 340,
        height: 120,
      });
      const map2 = arrayToMap([arrow, liveEditedLabel]) as ElementsMap;
      const editedBounds = getElementBounds(arrow, map2, false);
      expect(editedBounds).toEqual(getElementBounds({ ...arrow }, map2, false));
      expect(editedBounds[3] - editedBounds[1]).toBeGreaterThan(
        draggedRot[3] - draggedRot[1],
      );

      const map3 = arrayToMap([arrow, preDragLabel]) as ElementsMap;
      const undoneBounds = getElementBounds(arrow, map3, false);
      expect(undoneBounds).toEqual(getElementBounds({ ...arrow }, map3, false));
      expect(undoneBounds).toEqual(resizedRot);
    });

    it("prevents label drift in BoundTextPositionCache, LinearElementPathMetricsCache & ElementShapesCache across same-version mutations, synthetic clones, and nonRotated interleaving", () => {
      // (a) 3-point curved arrow with labelPosition=0.5: move middle point keeping x/y/width/height/angle/version identical!
      const curvedArrow = newArrowElement({
        type: "arrow",
        x: 50,
        y: 50,
        width: 200,
        height: 100,
        angle: (Math.PI / 8) as Radians,
        roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(100, 10),
          pointFrom<LocalPoint>(200, 100),
        ],
        boundElements: [{ id: "cache-curved-label", type: "text" }],
        elbowed: false,
        seed: 6301,
        version: 4,
        versionNonce: 6301,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      curvedArrow.id = "cache-curved-arrow";

      const curvedLabel = newTextElement({
        x: 120,
        y: 80,
        text: "Curve",
        originalText: "Curve",
        width: 80,
        height: 25,
        containerId: curvedArrow.id,
        seed: 6302,
        version: 2,
        versionNonce: 6302,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      curvedLabel.id = "cache-curved-label";
      curvedLabel.labelPosition = 0.5;

      const map = arrayToMap([curvedArrow, curvedLabel]) as ElementsMap;

      const posBefore = LinearElementEditor.getBoundTextElementPosition(
        curvedArrow,
        curvedLabel,
        map,
      );
      expect(posBefore).toEqual(
        LinearElementEditor.getBoundTextElementPosition(
          { ...curvedArrow },
          { ...curvedLabel },
          map,
        ),
      );

      mutateElement(curvedArrow, map, {
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(100, 90),
          pointFrom<LocalPoint>(200, 100),
        ],
        version: curvedArrow.version,
      });
      expect(curvedArrow.version).toBe(4);
      expect(curvedArrow.versionNonce).not.toBe(6301);

      const posAfterMidpoint = LinearElementEditor.getBoundTextElementPosition(
        curvedArrow,
        curvedLabel,
        map,
      );
      const posAfterMidpointOracle =
        LinearElementEditor.getBoundTextElementPosition(
          { ...curvedArrow },
          { ...curvedLabel },
          map,
        );
      expect(posAfterMidpoint).toEqual(posAfterMidpointOracle);
      expect(posAfterMidpoint.y).not.toBeCloseTo(posBefore.y, 1);

      // (b) 2-point straight arrow without labelPosition (exercises getSegmentMidPoint -> ElementShapesCache)
      const straightArrow = newArrowElement({
        type: "arrow",
        x: 10,
        y: 20,
        width: 120,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 0)],
        boundElements: [{ id: "cache-straight-label", type: "text" }],
        elbowed: false,
        seed: 6303,
        version: 5,
        versionNonce: 6303,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      straightArrow.id = "cache-straight-arrow";

      const straightLabel = newTextElement({
        x: 50,
        y: 10,
        text: "Mid",
        originalText: "Mid",
        width: 40,
        height: 20,
        containerId: straightArrow.id,
        seed: 6304,
        version: 1,
        versionNonce: 6304,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      straightLabel.id = "cache-straight-label";

      const straightMap = arrayToMap([
        straightArrow,
        straightLabel,
      ]) as ElementsMap;
      const straightBefore = LinearElementEditor.getBoundTextElementPosition(
        straightArrow,
        straightLabel,
        straightMap,
      );
      mutateElement(straightArrow, straightMap, {
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(300, 80)],
        version: straightArrow.version,
      });
      expect(straightArrow.version).toBe(5);
      const straightAfter = LinearElementEditor.getBoundTextElementPosition(
        straightArrow,
        straightLabel,
        straightMap,
      );
      expect(straightAfter).toEqual(
        LinearElementEditor.getBoundTextElementPosition(
          { ...straightArrow },
          { ...straightLabel },
          straightMap,
        ),
      );
      expect(straightAfter.x).toBeGreaterThan(straightBefore.x + 50);

      // (c) Mutate curvedLabel width/height/labelPosition with same text version
      mutateElement(curvedLabel, map, {
        width: 180,
        height: 60,
        labelPosition: 0.25,
        version: curvedLabel.version,
      });
      expect(curvedLabel.version).toBe(2);
      const posAfterLabel = LinearElementEditor.getBoundTextElementPosition(
        curvedArrow,
        curvedLabel,
        map,
      );
      expect(posAfterLabel).toEqual(
        LinearElementEditor.getBoundTextElementPosition(
          { ...curvedArrow },
          { ...curvedLabel },
          map,
        ),
      );

      // (d) Synthetic clone with identical version/versionNonce/x/y/angle must NOT collide or pollute real arrow cache
      const altArrow: ExcalidrawArrowElement = {
        ...curvedArrow,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(100, -80),
          pointFrom<LocalPoint>(200, 100),
        ],
      };
      const altPos = LinearElementEditor.getBoundTextElementPosition(
        altArrow,
        curvedLabel,
        map,
      );
      expect(altPos).not.toEqual(posAfterLabel);
      expect(
        LinearElementEditor.getBoundTextElementPosition(
          curvedArrow,
          curvedLabel,
          map,
        ),
      ).toBe(posAfterLabel);

      // (e) Interleave rotated & nonRotated getElementBounds with getBoundTextElementPosition -> zero thrash or drift
      const bRot = getElementBounds(curvedArrow, map, false);
      const bNonRot = getElementBounds(curvedArrow, map, true);
      const posInterleaved = LinearElementEditor.getBoundTextElementPosition(
        curvedArrow,
        curvedLabel,
        map,
      );
      expect(bRot).toEqual(getElementBounds({ ...curvedArrow }, map, false));
      expect(bNonRot).toEqual(getElementBounds({ ...curvedArrow }, map, true));
      expect(posInterleaved).toBe(posAfterLabel);
    });
  });

  describe("Perf-1: ElementBounds translation-invariant localBounds cache", () => {
    const make20PtFreedrawPoints = (): LocalPoint[] => {
      const pts: LocalPoint[] = [];
      for (let i = 0; i < 20; i++) {
        pts.push(
          pointFrom<LocalPoint>(
            i * 9.25 + Math.sin(i * 0.7) * 14,
            Math.cos(i * 0.5) * 28 + i * 2.5,
          ),
        );
      }
      return pts;
    };

    it("maintains bit-exact cold-vs-warm parity and 0 cumulative drift across 100 drag ticks for all element types, rotations, and degenerate dimensions", () => {
      const boundLabel1 = newTextElement({
        x: 60,
        y: 30,
        text: "Arrow Label",
        originalText: "Arrow Label",
        width: 110,
        height: 24,
        containerId: "perf1-labeled-curved-arrow",
        labelPosition: 0.35,
        seed: 8101,
        version: 1,
        versionNonce: 8101,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      boundLabel1.id = "perf1-arrow-label-1";

      const boundLabel2 = newTextElement({
        x: 60,
        y: 30,
        text: "Elbow Label",
        originalText: "Elbow Label",
        width: 95,
        height: 22,
        containerId: "perf1-labeled-elbow-arrow",
        seed: 8102,
        version: 1,
        versionNonce: 8102,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      boundLabel2.id = "perf1-arrow-label-2";

      const labeledCurvedArrow = newArrowElement({
        type: "arrow",
        x: 42.5,
        y: -18.25,
        width: 180,
        height: 95,
        angle: 0.53 as Radians,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(85, -45),
          pointFrom<LocalPoint>(180, 50),
        ],
        roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
        boundElements: [{ id: boundLabel1.id, type: "text" }],
        elbowed: false,
        seed: 8103,
        version: 1,
        versionNonce: 8103,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      labeledCurvedArrow.id = "perf1-labeled-curved-arrow";

      const labeledElbowArrow = newArrowElement({
        type: "arrow",
        x: -110.75,
        y: 84.5,
        width: 160,
        height: 120,
        angle: 0 as Radians,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(80, 0),
          pointFrom<LocalPoint>(80, 120),
          pointFrom<LocalPoint>(160, 120),
        ],
        roundness: null,
        boundElements: [{ id: boundLabel2.id, type: "text" }],
        elbowed: true,
        seed: 8104,
        version: 1,
        versionNonce: 8104,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawElbowArrowElement>>;
      labeledElbowArrow.id = "perf1-labeled-elbow-arrow";

      const testElements: Mutable<NonDeletedExcalidrawElement>[] = [
        newElement({
          type: "rectangle",
          x: 15.25,
          y: -22.5,
          width: 130,
          height: 74,
          angle: 0 as Radians,
          seed: 8001,
          version: 1,
          versionNonce: 8001,
          created: 1,
        }),
        newElement({
          type: "rectangle",
          x: -55.1,
          y: 120.3,
          width: 130,
          height: 74,
          angle: 0.73 as Radians,
          seed: 8002,
          version: 1,
          versionNonce: 8002,
          created: 1,
        }),
        newElement({
          type: "rectangle",
          x: 40,
          y: 30,
          width: -85,
          height: -42,
          angle: 0.41 as Radians,
          seed: 8003,
          version: 1,
          versionNonce: 8003,
          created: 1,
        }),
        newElement({
          type: "rectangle",
          x: 12,
          y: -8,
          width: 0,
          height: 0,
          angle: 1.1 as Radians,
          seed: 8004,
          version: 1,
          versionNonce: 8004,
          created: 1,
        }),
        newElement({
          type: "diamond",
          x: 75.5,
          y: 28.25,
          width: 140,
          height: 92,
          angle: 0.61 as Radians,
          seed: 8005,
          version: 1,
          versionNonce: 8005,
          created: 1,
        }),
        newElement({
          type: "diamond",
          x: -20,
          y: 10,
          width: -90,
          height: 55,
          angle: 0 as Radians,
          seed: 8006,
          version: 1,
          versionNonce: 8006,
          created: 1,
        }),
        newElement({
          type: "ellipse",
          x: 205.75,
          y: -90.5,
          width: 164,
          height: 88,
          angle: 1.24 as Radians,
          seed: 8007,
          version: 1,
          versionNonce: 8007,
          created: 1,
        }),
        newElement({
          type: "ellipse",
          x: 0,
          y: 0,
          width: 0,
          height: 70,
          angle: 0.35 as Radians,
          seed: 8008,
          version: 1,
          versionNonce: 8008,
          created: 1,
        }),
        newFreeDrawElement({
          type: "freedraw",
          x: 33.4,
          y: 44.6,
          points: make20PtFreedrawPoints(),
          simulatePressure: true,
          angle: 0 as Radians,
          seed: 8009,
          version: 1,
          versionNonce: 8009,
          created: 1,
        }),
        newFreeDrawElement({
          type: "freedraw",
          x: -88.2,
          y: 67.8,
          points: make20PtFreedrawPoints(),
          simulatePressure: true,
          angle: 0.89 as Radians,
          seed: 8010,
          version: 1,
          versionNonce: 8010,
          created: 1,
        }),
        newFreeDrawElement({
          type: "freedraw",
          x: 10,
          y: 20,
          points: [],
          simulatePressure: true,
          angle: 0.5 as Radians,
          seed: 8011,
          version: 1,
          versionNonce: 8011,
          created: 1,
        }),
        newFreeDrawElement({
          type: "freedraw",
          x: 10,
          y: 20,
          points: [pointFrom<LocalPoint>(5, -7)],
          simulatePressure: true,
          angle: 0.5 as Radians,
          seed: 8012,
          version: 1,
          versionNonce: 8012,
          created: 1,
        }),
        newLinearElement({
          type: "line",
          x: 120.5,
          y: 45.25,
          width: 140,
          height: 90,
          angle: 0.64 as Radians,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(67.25, 90),
            pointFrom<LocalPoint>(-72.75, 42.5),
          ],
          roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
          seed: 8013,
          version: 1,
          versionNonce: 8013,
          created: 1,
        }),
        newLinearElement({
          type: "line",
          x: 15,
          y: 25,
          width: 100,
          height: 80,
          angle: 0.3 as Radians,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(100, 0),
            pointFrom<LocalPoint>(50, 80),
            pointFrom<LocalPoint>(0, 0),
          ],
          backgroundColor: "#a5d8ff",
          fillStyle: "solid",
          polygon: true,
          roundness: null,
          seed: 8014,
          version: 1,
          versionNonce: 8014,
          created: 1,
        }),
        newLinearElement({
          type: "line",
          x: 14,
          y: -19,
          width: 0,
          height: 0,
          angle: 0.4 as Radians,
          points: [pointFrom<LocalPoint>(0, 0)],
          roundness: null,
          seed: 8015,
          version: 1,
          versionNonce: 8015,
          created: 1,
        }),
        newArrowElement({
          type: "arrow",
          x: -35,
          y: 95,
          width: 150,
          height: 60,
          angle: 1.05 as Radians,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(75, 60),
            pointFrom<LocalPoint>(150, 10),
          ],
          roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
          elbowed: false,
          seed: 8016,
          version: 1,
          versionNonce: 8016,
          created: 1,
        }),
        labeledCurvedArrow,
        labeledElbowArrow,
        newTextElement({
          x: 50,
          y: -40,
          text: "Unbound Text",
          originalText: "Unbound Text",
          width: 120,
          height: 28,
          angle: 0.25 as Radians,
          seed: 8017,
          version: 1,
          versionNonce: 8017,
          created: 1,
        }),
        newFrameElement({
          x: -100,
          y: -60,
          width: 300,
          height: 200,
          seed: 8018,
          version: 1,
          versionNonce: 8018,
          created: 1,
        }),
        newImageElement({
          type: "image",
          x: 80,
          y: 120,
          width: 140,
          height: 95,
          angle: 0.45 as Radians,
          fileId: "perf1-img-file" as FileId,
          seed: 8019,
          version: 1,
          versionNonce: 8019,
          created: 1,
        }),
        newStickyNoteElement({
          type: "stickynote",
          x: 190,
          y: 15,
          width: 180,
          height: 180,
          angle: 0.15 as Radians,
          seed: 8020,
          version: 1,
          versionNonce: 8020,
          created: 1,
        }),
      ];

      const allElements: NonDeletedExcalidrawElement[] = [
        ...testElements,
        boundLabel1,
        boundLabel2,
      ];
      const map = arrayToMap(allElements) as ElementsMap;

      const initialPos = new Map(
        testElements.map((el) => [el.id, { x: el.x, y: el.y }]),
      );
      const initialBoundsRot = new Map<string, Bounds>();
      const initialBoundsNonRot = new Map<string, Bounds>();

      // Warm cache at initial position
      for (const el of testElements) {
        initialBoundsRot.set(el.id, getElementBounds(el, map, false));
        initialBoundsNonRot.set(el.id, getElementBounds(el, map, true));
      }

      // Drag 100 steps with non-dyadic step sizes
      const dx = 13.7;
      const dy = -9.3;
      const checkTicks = new Set([1, 10, 50, 100]);
      for (let tick = 1; tick <= 100; tick++) {
        for (const el of testElements) {
          const orig = initialPos.get(el.id)!;
          mutateElement(el, map, {
            x: orig.x + dx * tick,
            y: orig.y + dy * tick,
          });
          const warmRot = getElementBounds(el, map, false);
          const warmNonRot = getElementBounds(el, map, true);
          if (checkTicks.has(tick)) {
            const coldRot = getElementBounds({ ...el }, map, false);
            const coldNonRot = getElementBounds({ ...el }, map, true);
            expect(warmRot).toEqual(coldRot);
            expect(warmNonRot).toEqual(coldNonRot);
          }
        }
      }

      // Return to exact initial (x0, y0): 0 cumulative drift (bit-exact!)
      for (const el of testElements) {
        const orig = initialPos.get(el.id)!;
        mutateElement(el, map, { x: orig.x, y: orig.y });
        expect(getElementBounds(el, map, false)).toEqual(
          initialBoundsRot.get(el.id),
        );
        expect(getElementBounds(el, map, true)).toEqual(
          initialBoundsNonRot.get(el.id),
        );
      }
    });

    it("invalidates linear translation cache on all shape-option, ShapeCache, in-place points/roundness, and bound-text mutations", () => {
      const label = newTextElement({
        x: 40,
        y: 20,
        text: "Lbl",
        originalText: "Lbl",
        width: 40,
        height: 20,
        containerId: "perf1-inval-line",
        labelPosition: 0.5,
        seed: 8201,
        version: 1,
        versionNonce: 8201,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      label.id = "perf1-inval-label";

      const line = newLinearElement({
        type: "line",
        x: 20,
        y: 30,
        width: 120,
        height: 90,
        angle: 0.35 as Radians,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(120, 0),
          pointFrom<LocalPoint>(60, 90),
          pointFrom<LocalPoint>(0, 0),
        ],
        roundness: null,
        roughness: 0,
        seed: 11,
        strokeWidth: 1,
        strokeStyle: "solid",
        backgroundColor: "transparent",
        fillStyle: "hachure",
        polygon: false,
        version: 1,
        versionNonce: 11,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
      line.id = "perf1-inval-line";

      const map = arrayToMap([line, label]) as ElementsMap;
      const assertMatchesCold = (context: string) => {
        const warm = getElementBounds(line, map);
        const cold = getElementBounds({ ...line }, map);
        assertWithContext(
          warm[0] === cold[0] &&
            warm[1] === cold[1] &&
            warm[2] === cold[2] &&
            warm[3] === cold[3],
          `${context}: warm=${JSON.stringify(warm)} !== cold=${JSON.stringify(
            cold,
          )}`,
        );
        return warm;
      };

      // Warm cache & exercise translation hit
      const b0 = assertMatchesCold("initial");
      mutateElement(line, map, { x: 40, y: 50 });
      assertMatchesCold("after drag");

      // 1. roughness
      mutateElement(line, map, { roughness: 2 });
      const bRough = assertMatchesCold("roughness 0->2");
      expect(bRough).not.toEqual([
        b0[0] + 20,
        b0[1] + 20,
        b0[2] + 20,
        b0[3] + 20,
      ]);

      // 2. seed
      mutateElement(line, map, { seed: 999 });
      assertMatchesCold("seed 11->999");

      // 3. strokeWidth
      mutateElement(line, map, { strokeWidth: 4 });
      assertMatchesCold("strokeWidth 1->4");

      // 4. strokeStyle
      mutateElement(line, map, { strokeStyle: "dashed" });
      assertMatchesCold("strokeStyle solid->dashed");
      mutateElement(line, map, { strokeStyle: "dotted" });
      assertMatchesCold("strokeStyle dashed->dotted");

      // 5. backgroundColor transparent -> filled (switches linearPath -> polygon) & fillStyle
      mutateElement(line, map, { backgroundColor: "#ff8787" });
      assertMatchesCold("backgroundColor transparent->filled");
      mutateElement(line, map, { fillStyle: "solid" });
      assertMatchesCold("fillStyle hachure->solid");

      // 6. polygon flag
      mutateElement(line, map, { polygon: true });
      assertMatchesCold("polygon false->true");

      // 7. roundness + in-place roundness.value mutation (without version bump!)
      mutateElement(line, map, {
        roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS, value: 10 },
      });
      assertMatchesCold("roundness enabled");
      (
        line.roundness as Mutable<NonNullable<typeof line.roundness>>
      ).value = 42;
      assertMatchesCold("in-place roundness.value mutation");

      // 8. in-place points.push (same array ref, no version bump!)
      const beforePush = getElementBounds(line, map);
      (line.points as Mutable<LocalPoint[]>).push(
        pointFrom<LocalPoint>(280, -140),
      );
      const afterPush = assertMatchesCold("in-place points.push");
      expect(afterPush[2]).toBeGreaterThan(beforePush[2] + 50);

      // 9. ShapeCache.delete invalidation
      ShapeCache.delete(line);
      assertMatchesCold("after ShapeCache.delete");

      // 10. elbowed flag on arrow + bound text mutations
      const arrow = newArrowElement({
        type: "arrow",
        x: 10,
        y: 20,
        width: 140,
        height: 80,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(140, 0),
          pointFrom<LocalPoint>(140, 80),
        ],
        roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
        boundElements: [{ id: label.id, type: "text" }],
        elbowed: false,
        seed: 8202,
        version: 1,
        versionNonce: 8202,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arrow.id = "perf1-inval-arrow";
      label.containerId = arrow.id;
      const arrowMap = arrayToMap([arrow, label]) as ElementsMap;

      const warmArrow0 = getElementBounds(arrow, arrowMap);
      expect(warmArrow0).toEqual(getElementBounds({ ...arrow }, arrowMap));

      // Mutate arrow elbowed flag
      mutateElement(arrow, arrowMap, {
        elbowed: true,
        roundness: null,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(140, 0),
          pointFrom<LocalPoint>(140, 80),
        ],
      });
      expect(getElementBounds(arrow, arrowMap)).toEqual(
        getElementBounds({ ...arrow }, arrowMap),
      );

      // Mutate bound text dimensions & labelPosition without bumping arrow version
      mutateElement(label, arrowMap, {
        width: 240,
        height: 80,
        labelPosition: 0.15,
      });
      const afterLabelChange = getElementBounds(arrow, arrowMap);
      expect(afterLabelChange).toEqual(
        getElementBounds({ ...arrow }, arrowMap),
      );
      expect(afterLabelChange[2] - afterLabelChange[0]).toBeGreaterThanOrEqual(
        240,
      );
    });

    it("does not reuse stale translation bounds for 1-point linear elements with bound text (points.length < 2)", () => {
      const label = newTextElement({
        x: 500,
        y: 400,
        text: "DetachedPos",
        originalText: "DetachedPos",
        width: 90,
        height: 24,
        containerId: "perf1-one-pt-arrow",
        seed: 8301,
        version: 1,
        versionNonce: 8301,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      label.id = "perf1-one-pt-label";

      const arrow = newArrowElement({
        type: "arrow",
        x: 10,
        y: 20,
        width: 0,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0)],
        boundElements: [{ id: label.id, type: "text" }],
        elbowed: false,
        seed: 8302,
        version: 1,
        versionNonce: 8302,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arrow.id = "perf1-one-pt-arrow";

      const map = arrayToMap([arrow, label]) as ElementsMap;
      const bInitial = getElementBounds(arrow, map);
      expect(bInitial).toEqual([10, 20, 500 + label.width, 400 + label.height]);

      // Move arrow without moving label: for points.length < 2, label stays at (500, 400)!
      mutateElement(arrow, map, { x: 100, y: 120 });
      const bAfterArrowMove = getElementBounds(arrow, map);
      expect(bAfterArrowMove).toEqual(getElementBounds({ ...arrow }, map));
      expect(bAfterArrowMove).toEqual([
        100,
        120,
        500 + label.width,
        400 + label.height,
      ]);

      // Move label independently (even without bumping version)
      label.x = 700;
      label.y = 600;
      const bAfterLabelMove = getElementBounds(arrow, map);
      expect(bAfterLabelMove).toEqual(getElementBounds({ ...arrow }, map));
      expect(bAfterLabelMove).toEqual([
        100,
        120,
        700 + label.width,
        600 + label.height,
      ]);
    });

    it("guards NaN and ±Infinity coordinates without poisoning cached localBounds", () => {
      const rect = newElement({
        type: "rectangle",
        x: 50,
        y: 60,
        width: 120,
        height: 70,
        angle: 0.45 as Radians,
        seed: 8401,
        version: 1,
        versionNonce: 8401,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;

      const freedraw = newFreeDrawElement({
        type: "freedraw",
        x: 50,
        y: 60,
        points: make20PtFreedrawPoints(),
        simulatePressure: true,
        angle: 0.3 as Radians,
        seed: 8402,
        version: 1,
        versionNonce: 8402,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawFreeDrawElement>>;

      const arrow = newArrowElement({
        type: "arrow",
        x: 50,
        y: 60,
        width: 140,
        height: 60,
        angle: 0.4 as Radians,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(70, -30),
          pointFrom<LocalPoint>(140, 30),
        ],
        roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
        elbowed: false,
        seed: 8403,
        version: 1,
        versionNonce: 8403,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;

      const map = arrayToMap([rect, freedraw, arrow]) as ElementsMap;
      const elements: Mutable<ExcalidrawElement>[] = [rect, freedraw, arrow];

      for (const el of elements) {
        // Warm valid cache first
        assertFiniteBounds(getElementBounds(el, map), `warm ${el.type}`);

        // Feed Infinity, -Infinity, NaN
        for (const badVal of [Infinity, -Infinity, Number.NaN]) {
          el.x = badVal;
          el.version += 1;
          el.versionNonce += 1;
          getElementBounds(el, map);
        }

        // Restore finite coordinates -> must NOT stay poisoned with NaN
        el.x = 220;
        el.y = -140;
        el.version += 1;
        el.versionNonce += 1;
        const recovered = getElementBounds(el, map);
        assertFiniteBounds(recovered, `recovered ${el.type}`);
        expect(recovered).toEqual(getElementBounds({ ...el }, map));
      }

      // Cold start directly at Infinity -> then move to finite
      const coldInfRect = newElement({
        type: "rectangle",
        x: Infinity,
        y: 10,
        width: 100,
        height: 50,
        angle: 0.5 as Radians,
        seed: 8404,
        version: 1,
        versionNonce: 8404,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      const coldInfMap = arrayToMap([coldInfRect]) as ElementsMap;
      getElementBounds(coldInfRect, coldInfMap);
      coldInfRect.x = 80;
      coldInfRect.version += 1;
      coldInfRect.versionNonce += 1;
      const coldRecovered = getElementBounds(coldInfRect, coldInfMap);
      assertFiniteBounds(coldRecovered, "cold Infinity recovery");
      expect(coldRecovered).toEqual(
        getElementBounds({ ...coldInfRect }, coldInfMap),
      );
    });

    it("bypasses LinearElementEditor & ShapeCache recomputation on pure (x, y) drag ticks", () => {
      const label = newTextElement({
        x: 60,
        y: 30,
        text: "DragSpy",
        originalText: "DragSpy",
        width: 80,
        height: 22,
        containerId: "perf1-spy-arrow",
        labelPosition: 0.4,
        seed: 8501,
        version: 1,
        versionNonce: 8501,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      label.id = "perf1-spy-label";

      const curvedArrow = newArrowElement({
        type: "arrow",
        x: 10,
        y: 20,
        width: 160,
        height: 80,
        angle: 0.42 as Radians,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(80, -40),
          pointFrom<LocalPoint>(160, 40),
        ],
        roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
        boundElements: [{ id: label.id, type: "text" }],
        elbowed: false,
        seed: 8502,
        version: 1,
        versionNonce: 8502,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      curvedArrow.id = "perf1-spy-arrow";

      const elbowArrow = newArrowElement({
        type: "arrow",
        x: 200,
        y: 50,
        width: 120,
        height: 90,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(60, 0),
          pointFrom<LocalPoint>(60, 90),
          pointFrom<LocalPoint>(120, 90),
        ],
        roundness: null,
        elbowed: true,
        seed: 8503,
        version: 1,
        versionNonce: 8503,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawElbowArrowElement>>;

      const map = arrayToMap([curvedArrow, elbowArrow, label]) as ElementsMap;

      // Cold warm-up
      getElementBounds(curvedArrow, map);
      getElementBounds(elbowArrow, map);

      const absCoordsSpy = vi.spyOn(
        LinearElementEditor,
        "getElementAbsoluteCoords",
      );
      const boundTextPosSpy = vi.spyOn(
        LinearElementEditor,
        "getBoundTextElementPosition",
      );
      const genShapeSpy = vi.spyOn(ShapeCache, "generateElementShape");

      try {
        for (let tick = 1; tick <= 25; tick++) {
          mutateElement(curvedArrow, map, {
            x: 10 + tick * 8.5,
            y: 20 - tick * 3.25,
          });
          mutateElement(elbowArrow, map, {
            x: 200 + tick * 8.5,
            y: 50 - tick * 3.25,
          });
          getElementBounds(curvedArrow, map);
          getElementBounds(elbowArrow, map);
        }

        expect(absCoordsSpy).toHaveBeenCalledTimes(0);
        expect(boundTextPosSpy).toHaveBeenCalledTimes(0);
        expect(genShapeSpy).toHaveBeenCalledTimes(0);
      } finally {
        absCoordsSpy.mockRestore();
        boundTextPosSpy.mockRestore();
        genShapeSpy.mockRestore();
      }
    });
  });
});
