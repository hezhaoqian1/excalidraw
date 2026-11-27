import { DEFAULT_FONT_FAMILY, ROUNDNESS, arrayToMap } from "@excalidraw/common";
import {
  ElementsDelta,
  Scene,
  dragSelectedElements,
  elementOverlapsWithFrame,
  elementsOverlappingBBox,
  getMaximumGroups,
  isBindableElement,
  newArrowElement,
  newElement,
  newFrameElement,
  newFreeDrawElement,
  newLinearElement,
  newTextElement,
  selectGroupsFromGivenElements,
  syncInvalidIndices,
} from "@excalidraw/element";
import { pointFrom } from "@excalidraw/math";

import type { Bounds } from "@excalidraw/common";
import type { Mutable } from "@excalidraw/common/utility-types";
import type {
  ExcalidrawArrowElement,
  ExcalidrawBindableElement,
  ExcalidrawDiamondElement,
  ExcalidrawElement,
  ExcalidrawEllipseElement,
  ExcalidrawFrameElement,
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

  it("4. Frame Overlap Check: elementOverlapsWithFrame across all 2,000 elements vs corner frame", () => {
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
    console.info(
      `[BENCH-DETAIL] Frame Overlap Check: overlapping=${overlapCount} / ${candidates.length} candidates`,
    );
  });

  it("5. Bulk Drag & Group Resolution: getMaximumGroups + selectGroupsFromGivenElements (20x100) + dragSelectedElements (300 els)", () => {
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
    const dragScene = new Scene(
      labScene.elements.map((el) => ({ ...el })),
      { skipValidation: true },
    );
    const pointerDownState = createPointerDownState(dragScene);
    const dragged300 = dragScene
      .getNonDeletedElements()
      .filter((el) => el.type !== "frame")
      .slice(0, 300);

    expect(dragged300).toHaveLength(300);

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

    const benchDrag = measureBenchmark(
      "5b. Bulk Drag (dragSelectedElements moving 300 els in 2000-el scene)",
      1,
      5,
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
    assertFiniteCoordinates(dragScene.getNonDeletedElements());
    console.info(
      `[BENCH-DETAIL] Bulk Drag & Groups: maxGroups=${maxGroupCount}, selectedGroups=${selectedGroupCount}, dragged=${dragged300.length}`,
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
