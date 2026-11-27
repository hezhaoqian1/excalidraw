import { DEFAULT_FONT_FAMILY, ROUNDNESS, arrayToMap } from "@excalidraw/common";
import {
  ElementsDelta,
  LinearElementEditor,
  Scene,
  ShapeCache,
  boundsContainBounds,
  doBoundsIntersect,
  dragSelectedElements,
  elementOverlapsWithFrame,
  elementsOverlappingBBox,
  getElementBounds,
  getElementLineSegments,
  getElementsOverlappingFrame,
  getMaximumGroups,
  isArrowElement,
  isBindableElement,
  isElementInFrame,
  isElementIntersectingFrame,
  isFrameClippable,
  isFrameLikeElement,
  isTextElement,
  newArrowElement,
  newElement,
  newFrameElement,
  newFreeDrawElement,
  newLinearElement,
  newTextElement,
  omitGroupsContainingFrameLikes,
  selectGroupsFromGivenElements,
  syncInvalidIndices,
} from "@excalidraw/element";
import { PRECISION, pointFrom, segmentsIntersectAt } from "@excalidraw/math";

import type { Bounds } from "@excalidraw/common";
import type { Mutable } from "@excalidraw/common/utility-types";
import type {
  ElementsMap,
  ExcalidrawArrowElement,
  ExcalidrawBindableElement,
  ExcalidrawDiamondElement,
  ExcalidrawElbowArrowElement,
  ExcalidrawElement,
  ExcalidrawEllipseElement,
  ExcalidrawFrameElement,
  ExcalidrawFrameLikeElement,
  ExcalidrawLineElement,
  ExcalidrawRectangleElement,
  FillStyle,
  FontFamilyValues,
  NonDeleted,
  NonDeletedExcalidrawElement,
  OrderedExcalidrawElement,
  SceneElementsMap,
} from "@excalidraw/element/types";
import type { LocalPoint, Radians } from "@excalidraw/math";

import {
  SnapCache,
  getReferenceSnapPoints,
  getVisibleGaps,
  snapDraggedElements,
} from "../../snapping";
import { Renderer } from "../../scene/Renderer";
import { getDefaultAppState } from "../../appState";

import type {
  AppClassProperties,
  AppState,
  KeyboardModifiersObject,
  NormalizedZoomValue,
  PointerDownState,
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

const createSnappingApp = (state: AppState): AppClassProperties => {
  const partial: Pick<AppClassProperties, "props" | "state"> = {
    props: { gridModeEnabled: false } as AppClassProperties["props"],
    state,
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
});
