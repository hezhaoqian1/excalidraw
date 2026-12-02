import {
  clamp,
  pointDistance,
  pointFrom,
  pointsEqual,
  pointTranslate,
  vector,
  vectorCross,
  vectorFromPoint,
  type GlobalPoint,
  type LocalPoint,
} from "@excalidraw/math";

import {
  type Bounds,
  BinaryHeap,
  invariant,
  getSizeFromPoints,
  isDevEnv,
  arrayToMap,
  DEFAULT_ZOOM,
} from "@excalidraw/common";

import type { AppState } from "@excalidraw/excalidraw/types";

import {
  bindPointToSnapToElementOutline,
  getHeadingForElbowArrowSnap,
  getGlobalFixedPointForBindableElement,
  getBindingGap,
  BASE_BINDING_GAP,
} from "./binding";
import { distanceToElement } from "./distance";
import {
  compareHeading,
  flipHeading,
  HEADING_DOWN,
  HEADING_LEFT,
  HEADING_RIGHT,
  HEADING_UP,
  headingForPointIsHorizontal,
  headingIsHorizontal,
  vectorToHeading,
  headingForPoint,
} from "./heading";
import { type ElementUpdate } from "./mutateElement";
import { isBindableElement } from "./typeChecks";
import {
  type ExcalidrawElbowArrowElement,
  type NonDeletedSceneElementsMap,
} from "./types";
import { aabbForElement, getArrowheadSize, pointInsideBounds } from "./bounds";
import { getHoveredElementForBinding } from "./collision";
import { ELBOW_ARROW_CORNER_RADIUS } from "./shape";

import type { Heading } from "./heading";
import type {
  Arrowhead,
  ElementsMap,
  ExcalidrawBindableElement,
  FixedPointBinding,
  FixedSegment,
  NonDeletedExcalidrawElement,
  Ordered,
} from "./types";

type GridAddress = [number, number] & { _brand: "gridaddress" };

type Node = {
  f: number;
  g: number;
  h: number;
  closed: boolean;
  visited: boolean;
  parent: Node | null;
  pos: GlobalPoint;
  addr: GridAddress;
};

type Grid = {
  row: number;
  col: number;
  xs: readonly number[];
  ys: readonly number[];
  data: (Node | null)[];
};

type ElbowArrowState = {
  x: number;
  y: number;
  startBinding: FixedPointBinding | null;
  endBinding: FixedPointBinding | null;
  startArrowhead: Arrowhead | null;
  endArrowhead: Arrowhead | null;
};

type ElbowArrowData = {
  dynamicAABBs: Bounds[];
  startDonglePosition: GlobalPoint | null;
  startGlobalPoint: GlobalPoint;
  startHeading: Heading;
  endDonglePosition: GlobalPoint | null;
  endGlobalPoint: GlobalPoint;
  endHeading: Heading;
  commonBounds: Bounds;
  hoveredStartElement: ExcalidrawBindableElement | null;
  hoveredEndElement: ExcalidrawBindableElement | null;
  startBaseAABB: Bounds | null;
  endBaseAABB: Bounds | null;
};

const expandAABB = (
  base: Bounds,
  offset: [number, number, number, number],
): Bounds => [
  base[0] - offset[3],
  base[1] - offset[0],
  base[2] + offset[1],
  base[3] + offset[2],
];

const expandAABBUniform = (base: Bounds, pad: number): Bounds => [
  base[0] - pad,
  base[1] - pad,
  base[2] + pad,
  base[3] + pad,
];

const DEDUP_TRESHOLD = 1;
export const BASE_PADDING = 40;

const cloneFixedSegments = (
  segments: readonly FixedSegment[],
): FixedSegment[] =>
  segments.map((segment) => ({
    ...segment,
    start: pointFrom<LocalPoint>(segment.start[0], segment.start[1]),
    end: pointFrom<LocalPoint>(segment.end[0], segment.end[1]),
  }));

const handleSegmentRenormalization = (
  arrow: ExcalidrawElbowArrowElement,
  elementsMap: NonDeletedSceneElementsMap,
) => {
  const nextFixedSegments: FixedSegment[] | null = arrow.fixedSegments
    ? cloneFixedSegments(arrow.fixedSegments)
    : null;

  if (nextFixedSegments) {
    const _nextPoints: GlobalPoint[] = [];

    arrow.points
      .map((p) => pointFrom<GlobalPoint>(arrow.x + p[0], arrow.y + p[1]))
      .forEach((p) => {
        const currIdx = _nextPoints.length;
        if (currIdx < 2) {
          return _nextPoints.push(p);
        }

        const prevPoint = _nextPoints[currIdx - 1];
        const prevPrevPoint = _nextPoints[currIdx - 2];
        const currentSegmentIsHorizontal = headingForPoint(p, prevPoint);
        const prevSegmentIsHorizontal = headingForPoint(
          prevPoint,
          prevPrevPoint,
        );

        if (
          // Check if previous two points are on the same line
          compareHeading(currentSegmentIsHorizontal, prevSegmentIsHorizontal)
        ) {
          const prevSegmentIdx = nextFixedSegments.findIndex(
            (segment) => segment.index === currIdx - 1,
          );
          const segmentIdx = nextFixedSegments.findIndex(
            (segment) => segment.index === currIdx,
          );

          // If the current segment is a fixed segment, update its start point
          if (segmentIdx !== -1) {
            nextFixedSegments[segmentIdx].start = pointFrom<LocalPoint>(
              prevPrevPoint[0] - arrow.x,
              prevPrevPoint[1] - arrow.y,
            );
          }

          // Remove the fixed segment status from the previous segment if it is
          // a fixed segment, because we are going to unify that segment with
          // the current one
          if (prevSegmentIdx !== -1) {
            nextFixedSegments.splice(prevSegmentIdx, 1);
          }

          // Remove the duplicate point
          _nextPoints.splice(-1, 1);

          // Update fixed point indices
          nextFixedSegments.forEach((segment) => {
            if (segment.index > currIdx - 1) {
              segment.index -= 1;
            }
          });
        }

        return _nextPoints.push(p);
      });

    const nextPoints: GlobalPoint[] = [];

    _nextPoints.forEach((p) => {
      const currIdx = nextPoints.length;
      if (currIdx < 3) {
        return nextPoints.push(p);
      }

      const prevPrevPoint = nextPoints[currIdx - 2];
      const prevPoint = nextPoints[currIdx - 1];

      if (
        // Remove segments that are too short
        pointDistance(prevPrevPoint, prevPoint) < DEDUP_TRESHOLD
      ) {
        // Remove fixed segment statuses for both removed/unified segments
        // iterating backwards so splicing never shifts earlier indices
        for (let idx = nextFixedSegments.length - 1; idx >= 0; idx--) {
          if (
            nextFixedSegments[idx].index === currIdx - 1 ||
            nextFixedSegments[idx].index === currIdx - 2
          ) {
            nextFixedSegments.splice(idx, 1);
          }
        }

        nextPoints.splice(-2, 2);

        // Since we have to remove two segments, update any fixed segment
        nextFixedSegments.forEach((segment) => {
          if (segment.index > currIdx - 2) {
            segment.index -= 2;
          }
        });

        // Remove aligned segment points
        const isHorizontal = headingForPointIsHorizontal(p, prevPoint);

        return nextPoints.push(
          pointFrom<GlobalPoint>(
            !isHorizontal ? prevPrevPoint[0] : p[0],
            isHorizontal ? prevPrevPoint[1] : p[1],
          ),
        );
      }

      nextPoints.push(p);
    });

    const filteredNextFixedSegments = nextFixedSegments.filter(
      (segment) => segment.index > 1 && segment.index < nextPoints.length - 1,
    );
    if (filteredNextFixedSegments.length === 0) {
      return normalizeArrowElementUpdate(
        getElbowArrowRoute(
          arrow,
          getElbowArrowData(
            arrow,
            elementsMap,
            nextPoints.map((p) =>
              pointFrom<LocalPoint>(p[0] - arrow.x, p[1] - arrow.y),
            ),
          ),
          elementsMap,
        ),
        filteredNextFixedSegments,
        null,
        null,
      );
    }

    isDevEnv() &&
      invariant(
        validateElbowPoints(nextPoints),
        "Invalid elbow points with fixed segments",
      );

    return normalizeArrowElementUpdate(
      nextPoints,
      filteredNextFixedSegments,
      arrow.startIsSpecial,
      arrow.endIsSpecial,
    );
  }

  return {
    x: arrow.x,
    y: arrow.y,
    points: arrow.points,
    fixedSegments: arrow.fixedSegments,
    startIsSpecial: arrow.startIsSpecial,
    endIsSpecial: arrow.endIsSpecial,
  };
};

const handleSegmentRelease = (
  arrow: ExcalidrawElbowArrowElement,
  fixedSegments: readonly FixedSegment[],
  elementsMap: NonDeletedSceneElementsMap,
) => {
  const newFixedSegmentIndices = fixedSegments.map((segment) => segment.index);
  const oldFixedSegmentIndices =
    arrow.fixedSegments?.map((segment) => segment.index) ?? [];
  const deletedSegmentIdx = oldFixedSegmentIndices.findIndex(
    (idx) => !newFixedSegmentIndices.includes(idx),
  );

  if (deletedSegmentIdx === -1 || !arrow.fixedSegments?.[deletedSegmentIdx]) {
    return {
      points: arrow.points,
    };
  }

  const deletedIdx = arrow.fixedSegments[deletedSegmentIdx].index;

  // Find prev and next fixed segments
  const prevSegment = arrow.fixedSegments[deletedSegmentIdx - 1];
  const nextSegment = arrow.fixedSegments[deletedSegmentIdx + 1];

  // We need to render a sub-arrow path to restore deleted segments
  const x = arrow.x + (prevSegment ? prevSegment.end[0] : 0);
  const y = arrow.y + (prevSegment ? prevSegment.end[1] : 0);
  const startBinding = prevSegment ? null : arrow.startBinding;
  const endBinding = nextSegment ? null : arrow.endBinding;
  const elbowArrowData = getElbowArrowData(
    {
      x,
      y,
      startBinding,
      endBinding,
      startArrowhead: null,
      endArrowhead: null,
      points: arrow.points,
    },
    elementsMap,
    [
      pointFrom<LocalPoint>(0, 0),
      pointFrom<LocalPoint>(
        arrow.x +
          (nextSegment?.start[0] ?? arrow.points[arrow.points.length - 1][0]) -
          x,
        arrow.y +
          (nextSegment?.start[1] ?? arrow.points[arrow.points.length - 1][1]) -
          y,
      ),
    ],
    { isDragging: false },
  );

  const { points: restoredPoints } = normalizeArrowElementUpdate(
    getElbowArrowRoute(arrow, elbowArrowData, elementsMap),
    fixedSegments,
    null,
    null,
  );

  if (!restoredPoints || restoredPoints.length < 2) {
    throw new Error(
      "Property 'points' is required in the update returned by normalizeArrowElementUpdate()",
    );
  }

  const nextPoints: GlobalPoint[] = [];

  // First part of the arrow are the old points
  if (prevSegment) {
    for (let i = 0; i < prevSegment.index; i++) {
      nextPoints.push(
        pointFrom<GlobalPoint>(
          arrow.x + arrow.points[i][0],
          arrow.y + arrow.points[i][1],
        ),
      );
    }
  }

  restoredPoints.forEach((p) => {
    nextPoints.push(
      pointFrom<GlobalPoint>(
        arrow.x + (prevSegment ? prevSegment.end[0] : 0) + p[0],
        arrow.y + (prevSegment ? prevSegment.end[1] : 0) + p[1],
      ),
    );
  });

  // Last part of the arrow are the old points too
  if (nextSegment) {
    for (let i = nextSegment.index; i < arrow.points.length; i++) {
      nextPoints.push(
        pointFrom<GlobalPoint>(
          arrow.x + arrow.points[i][0],
          arrow.y + arrow.points[i][1],
        ),
      );
    }
  }

  // Update nextFixedSegments
  const originalSegmentCountDiff =
    (nextSegment?.index ?? arrow.points.length) - (prevSegment?.index ?? 0) - 1;

  const nextFixedSegments = cloneFixedSegments(fixedSegments).map((segment) => {
    if (segment.index > deletedIdx) {
      return {
        ...segment,
        index:
          segment.index -
          originalSegmentCountDiff +
          (restoredPoints.length - 1),
      };
    }

    return segment;
  });

  const simplifiedPoints: GlobalPoint[] = [];
  let indexDelta = 0;

  for (let i = 0; i < nextPoints.length; i++) {
    const p = nextPoints[i];
    const prev = nextPoints[i - 1];
    const next = nextPoints[i + 1];

    if (prev && next) {
      const prevHeading = headingForPoint(p, prev);
      const nextHeading = headingForPoint(next, p);
      const currentIdx = i + indexDelta;

      if (compareHeading(prevHeading, nextHeading)) {
        // Update subsequent fixed segment indices
        nextFixedSegments.forEach((segment) => {
          if (segment.index > currentIdx) {
            segment.index -= 1;
          }
        });
        indexDelta -= 1;
        continue;
      } else if (compareHeading(prevHeading, flipHeading(nextHeading))) {
        // Update subsequent fixed segment indices
        nextFixedSegments.forEach((segment) => {
          if (segment.index > currentIdx) {
            segment.index += 1;
          }
        });
        indexDelta += 1;
        simplifiedPoints.push(p, pointFrom<GlobalPoint>(p[0], p[1]));
        continue;
      }
    }

    simplifiedPoints.push(p);
  }

  return normalizeArrowElementUpdate(
    simplifiedPoints,
    nextFixedSegments,
    false,
    false,
  );
};

/**
 *
 */
const handleSegmentMove = (
  arrow: ExcalidrawElbowArrowElement,
  fixedSegments: readonly FixedSegment[],
  startHeading: Heading,
  endHeading: Heading,
  hoveredStartElement: ExcalidrawBindableElement | null,
  hoveredEndElement: ExcalidrawBindableElement | null,
): ElementUpdate<ExcalidrawElbowArrowElement> => {
  const workingFixedSegments = cloneFixedSegments(fixedSegments);
  const activelyModifiedSegmentIdx = workingFixedSegments
    .map((segment, i) => {
      if (
        arrow.fixedSegments == null ||
        arrow.fixedSegments[i] === undefined ||
        arrow.fixedSegments[i].index !== segment.index
      ) {
        return i;
      }

      return (segment.start[0] !== arrow.fixedSegments![i].start[0] &&
        segment.end[0] !== arrow.fixedSegments![i].end[0]) !==
        (segment.start[1] !== arrow.fixedSegments![i].start[1] &&
          segment.end[1] !== arrow.fixedSegments![i].end[1])
        ? i
        : null;
    })
    .filter((idx) => idx !== null)
    .shift();

  if (activelyModifiedSegmentIdx == null) {
    return { points: arrow.points };
  }

  const firstSegmentIdx =
    arrow.fixedSegments?.findIndex((segment) => segment.index === 1) ?? -1;
  const lastSegmentIdx =
    arrow.fixedSegments?.findIndex(
      (segment) => segment.index === arrow.points.length - 1,
    ) ?? -1;

  // Handle special case for first segment move
  const segmentLength = pointDistance(
    workingFixedSegments[activelyModifiedSegmentIdx].start,
    workingFixedSegments[activelyModifiedSegmentIdx].end,
  );
  const segmentIsTooShort = segmentLength < BASE_PADDING + 5;
  if (
    firstSegmentIdx === -1 &&
    workingFixedSegments[activelyModifiedSegmentIdx].index === 1 &&
    hoveredStartElement
  ) {
    const startIsHorizontal = headingIsHorizontal(startHeading);
    const startIsPositive = startIsHorizontal
      ? compareHeading(startHeading, HEADING_RIGHT)
      : compareHeading(startHeading, HEADING_DOWN);
    const padding = startIsPositive
      ? segmentIsTooShort
        ? segmentLength / 2
        : BASE_PADDING
      : segmentIsTooShort
      ? -segmentLength / 2
      : -BASE_PADDING;
    workingFixedSegments[activelyModifiedSegmentIdx].start =
      pointFrom<LocalPoint>(
        workingFixedSegments[activelyModifiedSegmentIdx].start[0] +
          (startIsHorizontal ? padding : 0),
        workingFixedSegments[activelyModifiedSegmentIdx].start[1] +
          (!startIsHorizontal ? padding : 0),
      );
  }

  // Handle special case for last segment move
  if (
    lastSegmentIdx === -1 &&
    workingFixedSegments[activelyModifiedSegmentIdx].index ===
      arrow.points.length - 1 &&
    hoveredEndElement
  ) {
    const endIsHorizontal = headingIsHorizontal(endHeading);
    const endIsPositive = endIsHorizontal
      ? compareHeading(endHeading, HEADING_RIGHT)
      : compareHeading(endHeading, HEADING_DOWN);
    const padding = endIsPositive
      ? segmentIsTooShort
        ? segmentLength / 2
        : BASE_PADDING
      : segmentIsTooShort
      ? -segmentLength / 2
      : -BASE_PADDING;
    workingFixedSegments[activelyModifiedSegmentIdx].end =
      pointFrom<LocalPoint>(
        workingFixedSegments[activelyModifiedSegmentIdx].end[0] +
          (endIsHorizontal ? padding : 0),
        workingFixedSegments[activelyModifiedSegmentIdx].end[1] +
          (!endIsHorizontal ? padding : 0),
      );
  }

  // Translate all fixed segments to global coordinates
  const nextFixedSegments = workingFixedSegments.map((segment) => ({
    ...segment,
    start: pointFrom<GlobalPoint>(
      arrow.x + segment.start[0],
      arrow.y + segment.start[1],
    ),
    end: pointFrom<GlobalPoint>(
      arrow.x + segment.end[0],
      arrow.y + segment.end[1],
    ),
  }));

  // For start, clone old arrow points
  const newPoints: GlobalPoint[] = arrow.points.map((p) =>
    pointFrom<GlobalPoint>(arrow.x + p[0], arrow.y + p[1]),
  );

  const startIdx = nextFixedSegments[activelyModifiedSegmentIdx].index - 1;
  const endIdx = nextFixedSegments[activelyModifiedSegmentIdx].index;
  if (startIdx < 0 || endIdx >= newPoints.length) {
    return { points: arrow.points };
  }

  const start = nextFixedSegments[activelyModifiedSegmentIdx].start;
  const end = nextFixedSegments[activelyModifiedSegmentIdx].end;
  const prevPoint = startIdx > 0 ? newPoints[startIdx - 1] : undefined;
  const nextPoint =
    endIdx + 1 < newPoints.length ? newPoints[endIdx + 1] : undefined;
  const prevSegmentIsHorizontal =
    prevPoint && !pointsEqual(newPoints[startIdx], prevPoint)
      ? headingForPointIsHorizontal(prevPoint, newPoints[startIdx])
      : undefined;
  const nextSegmentIsHorizontal =
    nextPoint && !pointsEqual(newPoints[endIdx], nextPoint)
      ? headingForPointIsHorizontal(nextPoint, newPoints[endIdx])
      : undefined;

  // Override the segment points with the actively moved fixed segment
  if (prevSegmentIsHorizontal !== undefined && prevPoint) {
    const dir = prevSegmentIsHorizontal ? 1 : 0;
    prevPoint[dir] = start[dir];
  }
  newPoints[startIdx] = start;
  newPoints[endIdx] = end;
  if (nextSegmentIsHorizontal !== undefined && nextPoint) {
    const dir = nextSegmentIsHorizontal ? 1 : 0;
    nextPoint[dir] = end[dir];
  }

  // Override neighboring fixedSegment start/end points, if any
  const prevSegmentIdx = nextFixedSegments.findIndex(
    (segment) => segment.index === startIdx,
  );
  if (prevSegmentIdx !== -1) {
    // Align the next segment points with the moved segment
    const dir = headingForPointIsHorizontal(
      nextFixedSegments[prevSegmentIdx].end,
      nextFixedSegments[prevSegmentIdx].start,
    )
      ? 1
      : 0;
    nextFixedSegments[prevSegmentIdx].start[dir] = start[dir];
    nextFixedSegments[prevSegmentIdx].end = pointFrom<GlobalPoint>(
      start[0],
      start[1],
    );
  }

  const nextSegmentIdx = nextFixedSegments.findIndex(
    (segment) => segment.index === endIdx + 1,
  );
  if (nextSegmentIdx !== -1) {
    // Align the next segment points with the moved segment
    const dir = headingForPointIsHorizontal(
      nextFixedSegments[nextSegmentIdx].end,
      nextFixedSegments[nextSegmentIdx].start,
    )
      ? 1
      : 0;
    nextFixedSegments[nextSegmentIdx].end[dir] = end[dir];
    nextFixedSegments[nextSegmentIdx].start = pointFrom<GlobalPoint>(
      end[0],
      end[1],
    );
  }

  // First segment move needs an additional segment
  if (firstSegmentIdx === -1 && startIdx === 0) {
    const startIsHorizontal = hoveredStartElement
      ? headingIsHorizontal(startHeading)
      : headingForPointIsHorizontal(newPoints[1], newPoints[0]);
    newPoints.unshift(
      pointFrom<GlobalPoint>(
        startIsHorizontal ? start[0] : arrow.x + arrow.points[0][0],
        !startIsHorizontal ? start[1] : arrow.y + arrow.points[0][1],
      ),
    );

    if (hoveredStartElement) {
      newPoints.unshift(
        pointFrom<GlobalPoint>(
          arrow.x + arrow.points[0][0],
          arrow.y + arrow.points[0][1],
        ),
      );
    }

    for (const segment of nextFixedSegments) {
      segment.index += hoveredStartElement ? 2 : 1;
    }
  }

  // Last segment move needs an additional segment
  if (lastSegmentIdx === -1 && endIdx === arrow.points.length - 1) {
    const endIsHorizontal = headingIsHorizontal(endHeading);
    newPoints.push(
      pointFrom<GlobalPoint>(
        endIsHorizontal
          ? end[0]
          : arrow.x + arrow.points[arrow.points.length - 1][0],
        !endIsHorizontal
          ? end[1]
          : arrow.y + arrow.points[arrow.points.length - 1][1],
      ),
    );
    if (hoveredEndElement) {
      newPoints.push(
        pointFrom<GlobalPoint>(
          arrow.x + arrow.points[arrow.points.length - 1][0],
          arrow.y + arrow.points[arrow.points.length - 1][1],
        ),
      );
    }
  }

  return normalizeArrowElementUpdate(
    newPoints,
    nextFixedSegments.map((segment) => ({
      ...segment,
      start: pointFrom<LocalPoint>(
        segment.start[0] - arrow.x,
        segment.start[1] - arrow.y,
      ),
      end: pointFrom<LocalPoint>(
        segment.end[0] - arrow.x,
        segment.end[1] - arrow.y,
      ),
    })),
    false, // If you move a segment, there is no special point anymore
    false, // If you move a segment, there is no special point anymore
  );
};

const handleEndpointDrag = (
  arrow: ExcalidrawElbowArrowElement,
  updatedPoints: readonly LocalPoint[],
  fixedSegments: readonly FixedSegment[],
  startHeading: Heading,
  endHeading: Heading,
  startGlobalPoint: GlobalPoint,
  endGlobalPoint: GlobalPoint,
  hoveredStartElement: ExcalidrawBindableElement | null,
  hoveredEndElement: ExcalidrawBindableElement | null,
): ElementUpdate<ExcalidrawElbowArrowElement> => {
  let startIsSpecial = arrow.startIsSpecial ?? null;
  let endIsSpecial = arrow.endIsSpecial ?? null;
  const globalUpdatedPoints = updatedPoints.map((p, i) =>
    i === 0
      ? pointFrom<GlobalPoint>(arrow.x + p[0], arrow.y + p[1])
      : i === updatedPoints.length - 1
      ? pointFrom<GlobalPoint>(arrow.x + p[0], arrow.y + p[1])
      : pointFrom<GlobalPoint>(
          arrow.x + arrow.points[i][0],
          arrow.y + arrow.points[i][1],
        ),
  );
  const nextFixedSegments = fixedSegments.map((segment) => ({
    ...segment,
    start: pointFrom<GlobalPoint>(
      arrow.x + (segment.start[0] - updatedPoints[0][0]),
      arrow.y + (segment.start[1] - updatedPoints[0][1]),
    ),
    end: pointFrom<GlobalPoint>(
      arrow.x + (segment.end[0] - updatedPoints[0][0]),
      arrow.y + (segment.end[1] - updatedPoints[0][1]),
    ),
  }));
  const newPoints: GlobalPoint[] = [];

  // Add the inside points
  const offset = 2 + (startIsSpecial ? 1 : 0);
  const endOffset = 2 + (endIsSpecial ? 1 : 0);
  while (newPoints.length + offset < globalUpdatedPoints.length - endOffset) {
    newPoints.push(globalUpdatedPoints[newPoints.length + offset]);
  }

  // Calculate the moving second point connection and add the start point
  {
    const secondPoint = globalUpdatedPoints.at(startIsSpecial ? 2 : 1);
    const thirdPoint = globalUpdatedPoints.at(startIsSpecial ? 3 : 2);

    if (!secondPoint || !thirdPoint) {
      throw new Error(
        `Second and third points must exist when handling endpoint drag (${startIsSpecial})`,
      );
    }

    const startIsHorizontal = headingIsHorizontal(startHeading);
    const secondIsHorizontal = headingIsHorizontal(
      vectorToHeading(vectorFromPoint(secondPoint, thirdPoint)),
    );

    if (hoveredStartElement && startIsHorizontal === secondIsHorizontal) {
      const positive = startIsHorizontal
        ? compareHeading(startHeading, HEADING_RIGHT)
        : compareHeading(startHeading, HEADING_DOWN);
      newPoints.unshift(
        pointFrom<GlobalPoint>(
          !secondIsHorizontal
            ? thirdPoint[0]
            : startGlobalPoint[0] + (positive ? BASE_PADDING : -BASE_PADDING),
          secondIsHorizontal
            ? thirdPoint[1]
            : startGlobalPoint[1] + (positive ? BASE_PADDING : -BASE_PADDING),
        ),
      );
      newPoints.unshift(
        pointFrom<GlobalPoint>(
          startIsHorizontal
            ? startGlobalPoint[0] + (positive ? BASE_PADDING : -BASE_PADDING)
            : startGlobalPoint[0],
          !startIsHorizontal
            ? startGlobalPoint[1] + (positive ? BASE_PADDING : -BASE_PADDING)
            : startGlobalPoint[1],
        ),
      );
      if (!startIsSpecial) {
        startIsSpecial = true;
        for (const segment of nextFixedSegments) {
          if (segment.index > 1) {
            segment.index += 1;
          }
        }
      }
    } else {
      newPoints.unshift(
        pointFrom<GlobalPoint>(
          !secondIsHorizontal ? secondPoint[0] : startGlobalPoint[0],
          secondIsHorizontal ? secondPoint[1] : startGlobalPoint[1],
        ),
      );
      if (startIsSpecial) {
        startIsSpecial = false;
        for (const segment of nextFixedSegments) {
          if (segment.index > 1) {
            segment.index -= 1;
          }
        }
      }
    }
    newPoints.unshift(startGlobalPoint);
  }

  // Calculate the moving second to last point connection
  {
    const secondToLastPoint = globalUpdatedPoints.at(
      globalUpdatedPoints.length - (endIsSpecial ? 3 : 2),
    );
    const thirdToLastPoint = globalUpdatedPoints.at(
      globalUpdatedPoints.length - (endIsSpecial ? 4 : 3),
    );

    if (!secondToLastPoint || !thirdToLastPoint) {
      throw new Error(
        `Second and third to last points must exist when handling endpoint drag (${endIsSpecial})`,
      );
    }

    const endIsHorizontal = headingIsHorizontal(endHeading);
    const secondIsHorizontal = headingForPointIsHorizontal(
      thirdToLastPoint,
      secondToLastPoint,
    );
    if (hoveredEndElement && endIsHorizontal === secondIsHorizontal) {
      const positive = endIsHorizontal
        ? compareHeading(endHeading, HEADING_RIGHT)
        : compareHeading(endHeading, HEADING_DOWN);
      newPoints.push(
        pointFrom<GlobalPoint>(
          !secondIsHorizontal
            ? thirdToLastPoint[0]
            : endGlobalPoint[0] + (positive ? BASE_PADDING : -BASE_PADDING),
          secondIsHorizontal
            ? thirdToLastPoint[1]
            : endGlobalPoint[1] + (positive ? BASE_PADDING : -BASE_PADDING),
        ),
      );
      newPoints.push(
        pointFrom<GlobalPoint>(
          endIsHorizontal
            ? endGlobalPoint[0] + (positive ? BASE_PADDING : -BASE_PADDING)
            : endGlobalPoint[0],
          !endIsHorizontal
            ? endGlobalPoint[1] + (positive ? BASE_PADDING : -BASE_PADDING)
            : endGlobalPoint[1],
        ),
      );
      if (!endIsSpecial) {
        endIsSpecial = true;
      }
    } else {
      newPoints.push(
        pointFrom<GlobalPoint>(
          !secondIsHorizontal ? secondToLastPoint[0] : endGlobalPoint[0],
          secondIsHorizontal ? secondToLastPoint[1] : endGlobalPoint[1],
        ),
      );
      if (endIsSpecial) {
        endIsSpecial = false;
      }
    }
  }

  newPoints.push(endGlobalPoint);

  return normalizeArrowElementUpdate(
    newPoints,
    nextFixedSegments
      .map(({ index }) => ({
        index,
        start: newPoints[index - 1],
        end: newPoints[index],
      }))
      .map((segment) => ({
        ...segment,
        start: pointFrom<LocalPoint>(
          segment.start[0] - startGlobalPoint[0],
          segment.start[1] - startGlobalPoint[1],
        ),
        end: pointFrom<LocalPoint>(
          segment.end[0] - startGlobalPoint[0],
          segment.end[1] - startGlobalPoint[1],
        ),
      })),
    startIsSpecial,
    endIsSpecial,
  );
};

const MAX_POS = 1e6;

/**
 *
 */
export const updateElbowArrowPoints = (
  arrow: Readonly<ExcalidrawElbowArrowElement>,
  elementsMap: NonDeletedSceneElementsMap,
  updates: {
    points?: readonly LocalPoint[];
    fixedSegments?: readonly FixedSegment[] | null;
    startBinding?: FixedPointBinding | null;
    endBinding?: FixedPointBinding | null;
  },
  options?: {
    isDragging?: boolean;
    isBindingEnabled?: boolean;
    isMidpointSnappingEnabled?: boolean;
  },
): ElementUpdate<ExcalidrawElbowArrowElement> => {
  if (arrow.points.length < 2) {
    return { points: updates.points ?? arrow.points };
  }

  if (!import.meta.env.PROD) {
    invariant(
      !updates.points || updates.points.length >= 2,
      "Updated point array length must match the arrow point length, contain " +
        "exactly the new start and end points or not be specified at all (i.e. " +
        "you can't add new points between start and end manually to elbow arrows)",
    );

    if (arrow.fixedSegments) {
      let validFixed = true;
      for (let i = 0; i < arrow.fixedSegments.length; i++) {
        const s = arrow.fixedSegments[i];
        if (s.start[0] !== s.end[0] && s.start[1] !== s.end[1]) {
          validFixed = false;
          break;
        }
      }
      invariant(
        validFixed,
        "Fixed segments must be either horizontal or vertical",
      );
    }

    if (updates.fixedSegments) {
      let validUpdatesFixed = true;
      for (let i = 0; i < updates.fixedSegments.length; i++) {
        const s = updates.fixedSegments[i];
        if (s.start[0] !== s.end[0] && s.start[1] !== s.end[1]) {
          validUpdatesFixed = false;
          break;
        }
      }
      invariant(
        validUpdatesFixed,
        "Updates to fixed segments must be either horizontal or vertical",
      );

      const checkPts = updates.points ?? arrow.points;
      const lastSegIdx = checkPts.length - 1;
      const firstPt = checkPts[0];
      const lastPt = checkPts[lastSegIdx];
      let hasInvalidEndpointSeg = false;
      for (let i = 0; i < updates.fixedSegments.length; i++) {
        const segment = updates.fixedSegments[i];
        if (
          (segment.index === 1 && pointsEqual(segment.start, firstPt)) ||
          (segment.index === lastSegIdx && pointsEqual(segment.end, lastPt))
        ) {
          hasInvalidEndpointSeg = true;
          break;
        }
      }
      invariant(
        !hasInvalidEndpointSeg,
        "The first and last segments cannot be fixed",
      );
    }
  }

  const fixedSegments =
    updates.fixedSegments === undefined
      ? arrow.fixedSegments ?? []
      : updates.fixedSegments ?? [];

  const updatedPoints: readonly LocalPoint[] = updates.points
    ? updates.points.length === 2
      ? arrow.points.map((p, idx) =>
          idx === 0
            ? updates.points![0]
            : idx === arrow.points.length - 1
            ? updates.points![1]
            : p,
        )
      : updates.points.slice()
    : arrow.points.slice();

  // During all element replacement in the scene, we just need to renormalize
  // the arrow
  // TODO (dwelle,mtolmacs): Remove this once Scene.getScene() is removed
  const {
    startBinding: updatedStartBinding,
    endBinding: updatedEndBinding,
    ...restOfTheUpdates
  } = updates;
  const startBinding =
    typeof updatedStartBinding !== "undefined"
      ? updatedStartBinding
      : arrow.startBinding;
  const endBinding =
    typeof updatedEndBinding !== "undefined"
      ? updatedEndBinding
      : arrow.endBinding;
  const startElement =
    startBinding &&
    getBindableElementForId(startBinding.elementId, elementsMap);
  const endElement =
    endBinding && getBindableElementForId(endBinding.elementId, elementsMap);
  const areUpdatedPointsValid = validateElbowPoints(updatedPoints);

  if (
    (startBinding && !startElement && areUpdatedPointsValid) ||
    (endBinding && !endElement && areUpdatedPointsValid) ||
    (elementsMap.size === 0 && areUpdatedPointsValid) ||
    (Object.keys(restOfTheUpdates).length === 0 &&
      (startElement?.id !== startBinding?.elementId ||
        endElement?.id !== endBinding?.elementId))
  ) {
    return normalizeArrowElementUpdate(
      updatedPoints.map((p) =>
        pointFrom<GlobalPoint>(arrow.x + p[0], arrow.y + p[1]),
      ),
      fixedSegments.length > 0 ? cloneFixedSegments(fixedSegments) : null,
      fixedSegments.length > 0 ? arrow.startIsSpecial : null,
      fixedSegments.length > 0 ? arrow.endIsSpecial : null,
    );
  }

  ////
  // 1. Renormalize the arrow (pure short-circuit before `getElbowArrowData`)
  ////
  if (
    updates.points === undefined &&
    updates.fixedSegments === undefined &&
    updates.startBinding === undefined &&
    updates.endBinding === undefined
  ) {
    return handleSegmentRenormalization(arrow, elementsMap);
  }

  // Short circuit on no-op BEFORE `getElbowArrowData` to avoid huge performance hit
  if (
    updates.startBinding === arrow.startBinding &&
    updates.endBinding === arrow.endBinding &&
    updates.fixedSegments === undefined &&
    updates.points !== undefined &&
    updates.points.length === arrow.points.length &&
    areUpdatedPointsValid
  ) {
    let allEqual = true;
    for (let i = 0; i < updates.points.length; i++) {
      if (!pointsEqual(updates.points[i], arrow.points[i])) {
        allEqual = false;
        break;
      }
    }
    if (allEqual) {
      return {};
    }
  }

  ////
  // 3 & 5. Pure fixed-segment short-circuits that do not consume `elbowArrowData`
  //        (only reachable when `fixedSegments.length > 0`, matching Step 2 precedence)
  ////
  if (fixedSegments.length > 0) {
    // 3. Handle releasing a fixed segment
    if ((arrow.fixedSegments?.length ?? 0) > fixedSegments.length) {
      return handleSegmentRelease(arrow, fixedSegments, elementsMap);
    }

    // 5. Handle resize (only reached when `updates.points` is defined; Step 4 handles `!updates.points`)
    if (updates.points && updates.fixedSegments) {
      return updates;
    }
  }

  const elbowArrowData = getElbowArrowData(
    {
      x: arrow.x,
      y: arrow.y,
      startBinding,
      endBinding,
      startArrowhead: arrow.startArrowhead,
      endArrowhead: arrow.endArrowhead,
      points: arrow.points,
    },
    elementsMap,
    updatedPoints,
    options,
  );
  const {
    startHeading,
    endHeading,
    startGlobalPoint,
    endGlobalPoint,
    hoveredStartElement,
    hoveredEndElement,
  } = elbowArrowData;

  ////
  // 2. Just normal elbow arrow things
  ////
  if (fixedSegments.length === 0) {
    return normalizeArrowElementUpdate(
      getElbowArrowRoute(arrow, elbowArrowData, elementsMap),
      fixedSegments,
      null,
      null,
    );
  }

  ////
  // 4. Handle manual segment move
  ////
  if (!updates.points) {
    return handleSegmentMove(
      arrow,
      fixedSegments,
      startHeading,
      endHeading,
      hoveredStartElement,
      hoveredEndElement,
    );
  }

  ////
  // 6. One or more segments are fixed and endpoints are moved
  //
  // The key insights are:
  // - When segments are fixed, the arrow will keep the exact amount of segments
  // - Fixed segments are "replacements" for exactly one segment in the old arrow
  ////
  return handleEndpointDrag(
    arrow,
    updatedPoints,
    fixedSegments,
    startHeading,
    endHeading,
    startGlobalPoint,
    endGlobalPoint,
    hoveredStartElement,
    hoveredEndElement,
  );
};

/**
 * The update routing an elbow arrow again where it is, e.g. once its
 * arrowheads change, as its route makes room for them
 */
export const updateElbowArrowRoute = <T extends ExcalidrawElbowArrowElement>(
  arrow: Readonly<T>,
  elementsMap: NonDeletedSceneElementsMap,
) =>
  updateElbowArrowPoints(arrow, elementsMap, {
    points: [arrow.points[0], arrow.points[arrow.points.length - 1]],
  }) as ElementUpdate<T>;

/**
 * Retrieves data necessary for calculating the elbow arrow path.
 *
 * @param arrow - The arrow object containing its properties.
 * @param elementsMap - A map of elements in the scene.
 * @param nextPoints - The next set of points for the arrow.
 * @param options - Optional parameters for the calculation.
 * @param options.isDragging - Indicates if the arrow is being dragged.
 * @param options.startIsMidPoint - Indicates if the start point is a midpoint.
 * @param options.endIsMidPoint - Indicates if the end point is a midpoint.
 *
 * @returns An object containing various properties needed for elbow arrow calculations:
 * - dynamicAABBs: Dynamically generated axis-aligned bounding boxes.
 * - startDonglePosition: The position of the start dongle.
 * - startGlobalPoint: The global coordinates of the start point.
 * - startHeading: The heading direction from the start point.
 * - endDonglePosition: The position of the end dongle.
 * - endGlobalPoint: The global coordinates of the end point.
 * - endHeading: The heading direction from the end point.
 * - commonBounds: The common bounding box that encompasses both start and end points.
 * - hoveredStartElement: The element being hovered over at the start point.
 * - hoveredEndElement: The element being hovered over at the end point.
 */
const getElbowArrowData = (
  arrow: {
    x: number;
    y: number;
    startBinding: FixedPointBinding | null;
    endBinding: FixedPointBinding | null;
    startArrowhead: Arrowhead | null;
    endArrowhead: Arrowhead | null;
    points: readonly LocalPoint[];
  },
  elementsMap: NonDeletedSceneElementsMap,
  nextPoints: readonly LocalPoint[],
  options?: {
    isDragging?: boolean;
    zoom?: AppState["zoom"];
    isBindingEnabled?: boolean;
    isMidpointSnappingEnabled?: boolean;
  },
) => {
  const origStartGlobalPoint: GlobalPoint = pointTranslate<
    LocalPoint,
    GlobalPoint
  >(nextPoints[0], vector(arrow.x, arrow.y));
  const origEndGlobalPoint: GlobalPoint = pointTranslate<
    LocalPoint,
    GlobalPoint
  >(nextPoints[nextPoints.length - 1], vector(arrow.x, arrow.y));

  // NOTE: updates coming through `mutateElement` don't carry the zoom, so
  // those fall back to the zoom=1 binding distance
  const zoom = options?.zoom ?? DEFAULT_ZOOM;

  let hoveredStartElement = null;
  let hoveredEndElement = null;
  if (options?.isDragging && options?.isBindingEnabled !== false) {
    const elements = Array.from(elementsMap.values());
    hoveredStartElement =
      getHoveredElement(origStartGlobalPoint, elementsMap, elements, zoom) ||
      null;
    hoveredEndElement =
      getHoveredElement(origEndGlobalPoint, elementsMap, elements, zoom) ||
      null;
  } else {
    hoveredStartElement = arrow.startBinding
      ? getBindableElementForId(arrow.startBinding.elementId, elementsMap) ||
        null
      : null;
    hoveredEndElement = arrow.endBinding
      ? getBindableElementForId(arrow.endBinding.elementId, elementsMap) || null
      : null;
  }

  const isDragging = options?.isDragging;
  const arrowForSnap = isDragging
    ? ({
        ...arrow,
        angle: 0,
        type: "arrow",
        elbowed: true,
        points: nextPoints,
      } as ExcalidrawElbowArrowElement)
    : undefined;

  const startGlobalPoint = getGlobalPoint(
    arrowForSnap,
    "start",
    arrow.startBinding?.fixedPoint,
    origStartGlobalPoint,
    zoom,
    hoveredStartElement,
    elementsMap,
    isDragging,
    options?.isBindingEnabled,
    options?.isMidpointSnappingEnabled,
  );
  const endGlobalPoint = getGlobalPoint(
    arrowForSnap,
    "end",
    arrow.endBinding?.fixedPoint,
    origEndGlobalPoint,
    zoom,
    hoveredEndElement,
    elementsMap,
    isDragging,
    options?.isBindingEnabled,
    options?.isMidpointSnappingEnabled,
  );
  const startBaseAABB = hoveredStartElement
    ? aabbForElement(hoveredStartElement, elementsMap)
    : null;
  const endBaseAABB = hoveredEndElement
    ? hoveredEndElement === hoveredStartElement
      ? startBaseAABB
      : aabbForElement(hoveredEndElement, elementsMap)
    : null;

  const startHeading = getBindPointHeading(
    startGlobalPoint,
    endGlobalPoint,
    hoveredStartElement,
    options?.isDragging ? origStartGlobalPoint : startGlobalPoint,
    elementsMap,
    zoom,
    startBaseAABB,
  );
  const endHeading = getBindPointHeading(
    endGlobalPoint,
    startGlobalPoint,
    hoveredEndElement,
    options?.isDragging ? origEndGlobalPoint : endGlobalPoint,
    elementsMap,
    zoom,
    endBaseAABB,
  );
  const startPointBounds = [
    startGlobalPoint[0] - 2,
    startGlobalPoint[1] - 2,
    startGlobalPoint[0] + 2,
    startGlobalPoint[1] + 2,
  ] as Bounds;
  const endPointBounds = [
    endGlobalPoint[0] - 2,
    endGlobalPoint[1] - 2,
    endGlobalPoint[0] + 2,
    endGlobalPoint[1] + 2,
  ] as Bounds;
  const startElementBounds =
    hoveredStartElement && startBaseAABB
      ? expandAABB(
          startBaseAABB,
          offsetFromHeading(
            startHeading,
            arrow.startArrowhead
              ? getBindingGap(hoveredStartElement) * 6
              : getBindingGap(hoveredStartElement) * 2,
            1,
          ),
        )
      : startPointBounds;
  const endElementBounds =
    hoveredEndElement && endBaseAABB
      ? expandAABB(
          endBaseAABB,
          offsetFromHeading(
            endHeading,
            arrow.endArrowhead
              ? getBindingGap(hoveredEndElement) * 6
              : getBindingGap(hoveredEndElement) * 2,
            1,
          ),
        )
      : endPointBounds;
  const boundsOverlap =
    pointInsideBounds(
      startGlobalPoint,
      hoveredEndElement && endBaseAABB
        ? expandAABB(
            endBaseAABB,
            offsetFromHeading(endHeading, BASE_PADDING, BASE_PADDING),
          )
        : endPointBounds,
    ) ||
    pointInsideBounds(
      endGlobalPoint,
      hoveredStartElement && startBaseAABB
        ? expandAABB(
            startBaseAABB,
            offsetFromHeading(startHeading, BASE_PADDING, BASE_PADDING),
          )
        : startPointBounds,
    );
  const commonBounds = commonAABB(
    boundsOverlap
      ? [startPointBounds, endPointBounds]
      : [startElementBounds, endElementBounds],
  );
  const dynamicAABBs = generateDynamicAABBs(
    boundsOverlap ? startPointBounds : startElementBounds,
    boundsOverlap ? endPointBounds : endElementBounds,
    commonBounds,
    boundsOverlap
      ? offsetFromHeading(
          startHeading,
          !hoveredStartElement && !hoveredEndElement ? 0 : BASE_PADDING,
          0,
        )
      : offsetFromHeading(
          startHeading,
          !hoveredStartElement && !hoveredEndElement
            ? 0
            : BASE_PADDING -
                (arrow.startArrowhead
                  ? BASE_BINDING_GAP * 6
                  : BASE_BINDING_GAP * 2),
          BASE_PADDING,
        ),
    boundsOverlap
      ? offsetFromHeading(
          endHeading,
          !hoveredStartElement && !hoveredEndElement ? 0 : BASE_PADDING,
          0,
        )
      : offsetFromHeading(
          endHeading,
          !hoveredStartElement && !hoveredEndElement
            ? 0
            : BASE_PADDING -
                (arrow.endArrowhead
                  ? BASE_BINDING_GAP * 6
                  : BASE_BINDING_GAP * 2),
          BASE_PADDING,
        ),
    boundsOverlap,
    startBaseAABB,
    endBaseAABB,
  );
  const startDonglePosition = getDonglePosition(
    dynamicAABBs[0],
    startHeading,
    startGlobalPoint,
  );
  const endDonglePosition = getDonglePosition(
    dynamicAABBs[1],
    endHeading,
    endGlobalPoint,
  );

  return {
    dynamicAABBs,
    startDonglePosition,
    startGlobalPoint,
    startHeading,
    endDonglePosition,
    endGlobalPoint,
    endHeading,
    commonBounds,
    hoveredStartElement,
    hoveredEndElement,
    startBaseAABB,
    endBaseAABB,
    boundsOverlap,
    startElementBounds,
    endElementBounds,
  };
};

/** Whether an axis-aligned segment passes through `bounds` */
const segmentCrossesBounds = (a: GlobalPoint, b: GlobalPoint, bounds: Bounds) =>
  Math.min(a[0], b[0]) < bounds[2] &&
  Math.max(a[0], b[0]) > bounds[0] &&
  Math.min(a[1], b[1]) < bounds[3] &&
  Math.max(a[1], b[1]) > bounds[1];

/**
 * The route between two bound elements with one corner (when the arrow
 * leaves one and enters the other at a right angle) or two (when it leaves
 * and enters them heading the same way), if it fits: leaving the start
 * element and entering the end one the way their headings tell, clear of
 * both. Routed on the grid, the arrow keeps a fixed padding to the elements
 * instead, and steps aside to reach it when they're closer than that (e.g.
 * when the end element is just below the start's side, or just below the
 * start).
 */
const getSimpleRoute = (
  arrow: ElbowArrowState,
  {
    startHeading,
    endHeading,
    startGlobalPoint,
    endGlobalPoint,
    hoveredStartElement,
    hoveredEndElement,
    startBaseAABB,
    endBaseAABB,
  }: ElbowArrowData,
  elementsMap: ElementsMap,
): GlobalPoint[] | null => {
  const oneCorner =
    headingIsHorizontal(startHeading) !== headingIsHorizontal(endHeading);
  if (
    !hoveredStartElement ||
    !hoveredEndElement ||
    hoveredStartElement.id === hoveredEndElement.id ||
    (!oneCorner && !compareHeading(startHeading, flipHeading(endHeading)))
  ) {
    return null;
  }

  // with one corner, the legs are as long as the end is ahead of the start
  // along the start's heading, and the start ahead of the end along the
  // end's (headings point away from their element), and with two, they
  // share the former
  const ahead =
    (endGlobalPoint[0] - startGlobalPoint[0]) * startHeading[0] +
    (endGlobalPoint[1] - startGlobalPoint[1]) * startHeading[1];
  let firstLeg: number;
  let lastLeg: number;
  if (oneCorner) {
    firstLeg = ahead;
    lastLeg =
      (startGlobalPoint[0] - endGlobalPoint[0]) * endHeading[0] +
      (startGlobalPoint[1] - endGlobalPoint[1]) * endHeading[1];
  } else {
    // halfway, as the grid routing turns when there's room, unless that
    // leaves an arrowhead a shorter leg than the padding, and the other end,
    // without one, can spare some of its own (keeping enough to round its
    // corner)
    firstLeg = ahead / 2;
    if (!arrow.startArrowhead !== !arrow.endArrowhead) {
      const arrowheadLeg = Math.max(
        ahead / 2,
        Math.min(BASE_PADDING, ahead - ELBOW_ARROW_CORNER_RADIUS * 2),
      );
      firstLeg = arrow.startArrowhead ? arrowheadLeg : ahead - arrowheadLeg;
    }
    lastLeg = ahead - firstLeg;
  }

  // a leg is to keep its corner rounded (at least a quarter of the radius,
  // rather than a stub hugging the element), and one with an arrowhead to
  // fit it too (not to have it reach around the corner)
  if (
    firstLeg <=
      Math.max(
        ELBOW_ARROW_CORNER_RADIUS / 2,
        arrow.startArrowhead ? getArrowheadSize(arrow.startArrowhead) : 0,
      ) ||
    lastLeg <=
      Math.max(
        ELBOW_ARROW_CORNER_RADIUS / 2,
        arrow.endArrowhead ? getArrowheadSize(arrow.endArrowhead) : 0,
      )
  ) {
    return null;
  }

  const firstTurn = pointFrom<GlobalPoint>(
    startGlobalPoint[0] + startHeading[0] * firstLeg,
    startGlobalPoint[1] + startHeading[1] * firstLeg,
  );
  const lastTurn = pointFrom<GlobalPoint>(
    endGlobalPoint[0] + endHeading[0] * lastLeg,
    endGlobalPoint[1] + endHeading[1] * lastLeg,
  );

  const startGap = getBindingGap(hoveredStartElement);
  const endGap = getBindingGap(hoveredEndElement);
  const startBounds = startBaseAABB
    ? expandAABBUniform(startBaseAABB, startGap)
    : aabbForElement(hoveredStartElement, elementsMap, [
        startGap,
        startGap,
        startGap,
        startGap,
      ]);
  const endBounds = endBaseAABB
    ? expandAABBUniform(endBaseAABB, endGap)
    : aabbForElement(hoveredEndElement, elementsMap, [
        endGap,
        endGap,
        endGap,
        endGap,
      ]);
  // (the first leg leaves the start, and the last enters the end)
  if (
    segmentCrossesBounds(startGlobalPoint, firstTurn, endBounds) ||
    segmentCrossesBounds(firstTurn, lastTurn, startBounds) ||
    segmentCrossesBounds(firstTurn, lastTurn, endBounds) ||
    segmentCrossesBounds(lastTurn, endGlobalPoint, startBounds)
  ) {
    return null;
  }

  // (with one corner, both turns are at it, and merged later)
  return [startGlobalPoint, firstTurn, lastTurn, endGlobalPoint];
};

const getOrthogonalFallbackRoute = (
  startGlobalPoint: GlobalPoint,
  endGlobalPoint: GlobalPoint,
  startHeading: Heading,
): GlobalPoint[] => {
  if (
    startGlobalPoint[0] === endGlobalPoint[0] ||
    startGlobalPoint[1] === endGlobalPoint[1]
  ) {
    return [startGlobalPoint, endGlobalPoint];
  }

  const corner = headingIsHorizontal(startHeading)
    ? pointFrom<GlobalPoint>(endGlobalPoint[0], startGlobalPoint[1])
    : pointFrom<GlobalPoint>(startGlobalPoint[0], endGlobalPoint[1]);

  return [startGlobalPoint, corner, endGlobalPoint];
};

/**
 * The elbow arrow's route: with one or two corners if that fits, or on the
 * grid otherwise, without short segments and the points between collinear
 * ones
 */
const getElbowArrowRoute = (
  arrow: ElbowArrowState,
  elbowArrowData: ElbowArrowData,
  elementsMap: ElementsMap,
): GlobalPoint[] => {
  const rawRoute =
    getSimpleRoute(arrow, elbowArrowData, elementsMap) ??
    getElbowArrowGridRoute(arrow, elbowArrowData);
  const simplified = rawRoute
    ? getElbowArrowCornerPoints(removeElbowArrowShortSegments(rawRoute))
    : [];
  if (simplified.length >= 2) {
    return simplified;
  }
  return getOrthogonalFallbackRoute(
    elbowArrowData.startGlobalPoint,
    elbowArrowData.endGlobalPoint,
    elbowArrowData.startHeading,
  );
};

/**
 * The elbow arrow's route on the grid, keeping a padding around the elements
 * it connects, or null if there's none
 */
const getElbowArrowGridRoute = (
  arrow: ElbowArrowState,
  elbowArrowData: ElbowArrowData,
): GlobalPoint[] | null => {
  const {
    dynamicAABBs,
    startDonglePosition,
    startGlobalPoint,
    startHeading,
    endDonglePosition,
    endGlobalPoint,
    endHeading,
    commonBounds,
    hoveredEndElement,
  } = elbowArrowData;

  // Canculate Grid positions
  const grid = calculateGrid(
    dynamicAABBs,
    startDonglePosition ? startDonglePosition : startGlobalPoint,
    startHeading,
    endDonglePosition ? endDonglePosition : endGlobalPoint,
    endHeading,
    commonBounds,
  );

  const startDongle =
    startDonglePosition && pointToGridNode(startDonglePosition, grid);
  const endDongle =
    endDonglePosition && pointToGridNode(endDonglePosition, grid);

  const endNode = pointToGridNode(endGlobalPoint, grid);
  const startNode = pointToGridNode(startGlobalPoint, grid);

  const start = startDongle ? startDongle : startNode;
  const end = endDongle ? endDongle : endNode;

  if (!start || !end) {
    return null;
  }

  // Do not allow stepping on the true end or true start points unless they are
  // themselves the A* start or goal node.
  if (endNode && hoveredEndElement && endNode !== start && endNode !== end) {
    endNode.closed = true;
  }
  if (
    startNode &&
    arrow.startBinding &&
    startNode !== start &&
    startNode !== end
  ) {
    startNode.closed = true;
  }
  start.closed = false;
  end.closed = false;

  const dongleOverlap =
    startDongle &&
    endDongle &&
    (pointInsideBounds(startDongle.pos, dynamicAABBs[1]) ||
      pointInsideBounds(endDongle.pos, dynamicAABBs[0]));

  // Create path to end dongle from start dongle
  const path = astar(
    start,
    end,
    grid,
    startHeading ? startHeading : HEADING_RIGHT,
    endHeading ? endHeading : HEADING_RIGHT,
    dongleOverlap ? [] : dynamicAABBs,
  );

  if (path) {
    const points = path.map((node) => [
      node.pos[0],
      node.pos[1],
    ]) as GlobalPoint[];
    startDongle && points.unshift(startGlobalPoint);
    endDongle && points.push(endGlobalPoint);

    return points;
  }

  return null;
};

const offsetFromHeading = (
  heading: Heading,
  head: number,
  side: number,
): [number, number, number, number] => {
  switch (heading) {
    case HEADING_UP:
      return [head, side, side, side];
    case HEADING_RIGHT:
      return [side, head, side, side];
    case HEADING_DOWN:
      return [side, side, head, side];
  }

  return [side, side, side, head];
};

/**
 * Routing algorithm based on the A* path search algorithm.
 * @see https://www.geeksforgeeks.org/a-search-algorithm/
 *
 * Binary heap is used to optimize node lookup.
 * See {@link calculateGrid} for the grid calculation details.
 *
 * Additional modifications added due to aesthetic route reasons:
 * 1) Arrow segment direction change is penalized by specific linear constant (bendMultiplier)
 * 2) Arrow segments are not allowed to go "backwards", overlapping with the previous segment
 */
const astar = (
  start: Node,
  end: Node,
  grid: Grid,
  startHeading: Heading,
  endHeading: Heading,
  aabbs: Bounds[],
) => {
  const bendMultiplier = m_dist(start.pos, end.pos);
  const effectiveBendMultiplier = Math.min(bendMultiplier, 1e4);
  const bendPenalty = Math.pow(effectiveBendMultiplier, 3);
  const bendHeuristic = Math.pow(effectiveBendMultiplier, 2);
  const gridCol = grid.col;
  const gridRow = grid.row;
  const gridData = grid.data;
  const aabbCount = aabbs.length;
  const open = new BinaryHeap<Node>((node) => node.f);

  open.push(start);

  while (open.size() > 0) {
    // Grab the lowest f(x) to process next.  Heap keeps this sorted for us.
    const current = open.pop();

    if (!current || current.closed) {
      // Current is not passable, continue with next element
      continue;
    }

    // End case -- result has been found, return the traced path.
    if (current === end) {
      return pathTo(start, current);
    }

    // Normal case -- move current from open to closed, process each of its neighbors.
    current.closed = true;

    const curCol = current.addr[0];
    const curRow = current.addr[1];
    const curX = current.pos[0];
    const curY = current.pos[1];

    let previousDirection: Heading;
    if (current.parent) {
      const dx = curX - current.parent.pos[0];
      const dy = curY - current.parent.pos[1];
      const absX = Math.abs(dx);
      const absY = Math.abs(dy);
      previousDirection =
        dx > absY
          ? HEADING_RIGHT
          : dx <= -absY
          ? HEADING_LEFT
          : dy > absX
          ? HEADING_DOWN
          : HEADING_UP;
    } else {
      previousDirection = startHeading;
    }
    const reverseHeading = flipHeading(previousDirection);

    for (let i = 0; i < 4; i++) {
      let neighbor: Node | null;
      let neighborHeading: Heading;
      if (i === 0) {
        neighbor =
          curRow > 0 ? gridData[(curRow - 1) * gridCol + curCol] : null;
        neighborHeading = HEADING_UP;
      } else if (i === 1) {
        neighbor =
          curCol + 1 < gridCol
            ? gridData[curRow * gridCol + (curCol + 1)]
            : null;
        neighborHeading = HEADING_RIGHT;
      } else if (i === 2) {
        neighbor =
          curRow + 1 < gridRow
            ? gridData[(curRow + 1) * gridCol + curCol]
            : null;
        neighborHeading = HEADING_DOWN;
      } else {
        neighbor =
          curCol > 0 ? gridData[curRow * gridCol + (curCol - 1)] : null;
        neighborHeading = HEADING_LEFT;
      }

      if (!neighbor || neighbor.closed) {
        // Not a valid node to process, skip to next neighbor.
        continue;
      }

      // Intersect
      const halfX = curX + (neighbor.pos[0] - curX) * 0.5;
      const halfY = curY + (neighbor.pos[1] - curY) * 0.5;
      let blocked = false;
      for (let b = 0; b < aabbCount; b++) {
        const aabb = aabbs[b];
        if (
          halfX > aabb[0] &&
          halfX < aabb[2] &&
          halfY > aabb[1] &&
          halfY < aabb[3]
        ) {
          blocked = true;
          break;
        }
      }
      if (blocked) {
        continue;
      }

      // Do not allow going in reverse
      if (
        compareHeading(reverseHeading, neighborHeading) ||
        (neighbor === start && compareHeading(neighborHeading, startHeading)) ||
        (neighbor === end && compareHeading(neighborHeading, endHeading))
      ) {
        continue;
      }

      const directionChange = previousDirection !== neighborHeading;
      const gScore =
        current.g +
        Math.abs(neighbor.pos[0] - curX) +
        Math.abs(neighbor.pos[1] - curY) +
        (directionChange ? bendPenalty : 0);

      const beenVisited = neighbor.visited;

      if (!beenVisited || gScore < neighbor.g) {
        const estBendCount = estimateSegmentCount(
          neighbor,
          end,
          neighborHeading,
          endHeading,
        );
        // Found an optimal (so far) path to this node.  Take score for node to see how good it is.
        neighbor.visited = true;
        neighbor.parent = current;
        neighbor.h =
          Math.abs(end.pos[0] - neighbor.pos[0]) +
          Math.abs(end.pos[1] - neighbor.pos[1]) +
          estBendCount * bendHeuristic;
        neighbor.g = gScore;
        neighbor.f = neighbor.g + neighbor.h;
        if (!beenVisited) {
          // Pushing to heap will put it in proper place based on the 'f' value.
          open.push(neighbor);
        } else {
          // Already seen the node, but since it has been rescored we need to reorder it in the heap
          open.rescoreElement(neighbor);
        }
      }
    }
  }

  return null;
};

const pathTo = (start: Node, node: Node) => {
  let curr = node;
  const path: Node[] = [];
  while (curr.parent) {
    path.push(curr);
    curr = curr.parent;
  }
  path.push(start);
  path.reverse();

  return path;
};

const m_dist = (a: GlobalPoint | LocalPoint, b: GlobalPoint | LocalPoint) =>
  Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);

/**
 * Create dynamically resizing, always touching
 * bounding boxes having a minimum extent represented
 * by the given static bounds.
 */
const generateDynamicAABBs = (
  a: Bounds,
  b: Bounds,
  common: Bounds,
  startDifference?: [number, number, number, number],
  endDifference?: [number, number, number, number],
  disableSideHack?: boolean,
  startElementBounds?: Bounds | null,
  endElementBounds?: Bounds | null,
): Bounds[] => {
  const startEl = startElementBounds ?? a;
  const endEl = endElementBounds ?? b;
  const [startUp, startRight, startDown, startLeft] = startDifference ?? [
    0, 0, 0, 0,
  ];
  const [endUp, endRight, endDown, endLeft] = endDifference ?? [0, 0, 0, 0];

  const first = [
    a[0] > b[2]
      ? a[1] > b[3] || a[3] < b[1]
        ? Math.min((startEl[0] + endEl[2]) / 2, a[0] - startLeft)
        : (startEl[0] + endEl[2]) / 2
      : a[0] > b[0]
      ? a[0] - startLeft
      : common[0] - startLeft,
    a[1] > b[3]
      ? a[0] > b[2] || a[2] < b[0]
        ? Math.min((startEl[1] + endEl[3]) / 2, a[1] - startUp)
        : (startEl[1] + endEl[3]) / 2
      : a[1] > b[1]
      ? a[1] - startUp
      : common[1] - startUp,
    a[2] < b[0]
      ? a[1] > b[3] || a[3] < b[1]
        ? Math.max((startEl[2] + endEl[0]) / 2, a[2] + startRight)
        : (startEl[2] + endEl[0]) / 2
      : a[2] < b[2]
      ? a[2] + startRight
      : common[2] + startRight,
    a[3] < b[1]
      ? a[0] > b[2] || a[2] < b[0]
        ? Math.max((startEl[3] + endEl[1]) / 2, a[3] + startDown)
        : (startEl[3] + endEl[1]) / 2
      : a[3] < b[3]
      ? a[3] + startDown
      : common[3] + startDown,
  ] as Bounds;
  const second = [
    b[0] > a[2]
      ? b[1] > a[3] || b[3] < a[1]
        ? Math.min((endEl[0] + startEl[2]) / 2, b[0] - endLeft)
        : (endEl[0] + startEl[2]) / 2
      : b[0] > a[0]
      ? b[0] - endLeft
      : common[0] - endLeft,
    b[1] > a[3]
      ? b[0] > a[2] || b[2] < a[0]
        ? Math.min((endEl[1] + startEl[3]) / 2, b[1] - endUp)
        : (endEl[1] + startEl[3]) / 2
      : b[1] > a[1]
      ? b[1] - endUp
      : common[1] - endUp,
    b[2] < a[0]
      ? b[1] > a[3] || b[3] < a[1]
        ? Math.max((endEl[2] + startEl[0]) / 2, b[2] + endRight)
        : (endEl[2] + startEl[0]) / 2
      : b[2] < a[2]
      ? b[2] + endRight
      : common[2] + endRight,
    b[3] < a[1]
      ? b[0] > a[2] || b[2] < a[0]
        ? Math.max((endEl[3] + startEl[1]) / 2, b[3] + endDown)
        : (endEl[3] + startEl[1]) / 2
      : b[3] < a[3]
      ? b[3] + endDown
      : common[3] + endDown,
  ] as Bounds;

  const c = commonAABB([first, second]);
  if (
    !disableSideHack &&
    first[2] - first[0] + second[2] - second[0] > c[2] - c[0] + 0.00000000001 &&
    first[3] - first[1] + second[3] - second[1] > c[3] - c[1] + 0.00000000001
  ) {
    const [endCenterX, endCenterY] = [
      (second[0] + second[2]) / 2,
      (second[1] + second[3]) / 2,
    ];
    if (b[0] > a[2] && a[1] > b[3]) {
      // BOTTOM LEFT
      const cX = first[2] + (second[0] - first[2]) / 2;
      const cY = second[3] + (first[1] - second[3]) / 2;

      if (
        vectorCross(
          vector(a[2] - endCenterX, a[1] - endCenterY),
          vector(a[0] - endCenterX, a[3] - endCenterY),
        ) > 0
      ) {
        return [
          [first[0], first[1], cX, first[3]],
          [cX, second[1], second[2], second[3]],
        ];
      }

      return [
        [first[0], cY, first[2], first[3]],
        [second[0], second[1], second[2], cY],
      ];
    } else if (a[2] < b[0] && a[3] < b[1]) {
      // TOP LEFT
      const cX = first[2] + (second[0] - first[2]) / 2;
      const cY = first[3] + (second[1] - first[3]) / 2;

      if (
        vectorCross(
          vector(a[0] - endCenterX, a[1] - endCenterY),
          vector(a[2] - endCenterX, a[3] - endCenterY),
        ) > 0
      ) {
        return [
          [first[0], first[1], first[2], cY],
          [second[0], cY, second[2], second[3]],
        ];
      }

      return [
        [first[0], first[1], cX, first[3]],
        [cX, second[1], second[2], second[3]],
      ];
    } else if (a[0] > b[2] && a[3] < b[1]) {
      // TOP RIGHT
      const cX = second[2] + (first[0] - second[2]) / 2;
      const cY = first[3] + (second[1] - first[3]) / 2;

      if (
        vectorCross(
          vector(a[2] - endCenterX, a[1] - endCenterY),
          vector(a[0] - endCenterX, a[3] - endCenterY),
        ) > 0
      ) {
        return [
          [cX, first[1], first[2], first[3]],
          [second[0], second[1], cX, second[3]],
        ];
      }

      return [
        [first[0], first[1], first[2], cY],
        [second[0], cY, second[2], second[3]],
      ];
    } else if (a[0] > b[2] && a[1] > b[3]) {
      // BOTTOM RIGHT
      const cX = second[2] + (first[0] - second[2]) / 2;
      const cY = second[3] + (first[1] - second[3]) / 2;

      if (
        vectorCross(
          vector(a[0] - endCenterX, a[1] - endCenterY),
          vector(a[2] - endCenterX, a[3] - endCenterY),
        ) > 0
      ) {
        return [
          [cX, first[1], first[2], first[3]],
          [second[0], second[1], cX, second[3]],
        ];
      }

      return [
        [first[0], cY, first[2], first[3]],
        [second[0], second[1], second[2], cY],
      ];
    }
  }

  return [first, second];
};

/**
 * Calculates the grid which is used as nodes at
 * the grid line intersections by the A* algorithm.
 *
 * NOTE: This is not a uniform grid. It is built at
 * various intersections of bounding boxes.
 */
const calculateGrid = (
  aabbs: Bounds[],
  start: GlobalPoint,
  startHeading: Heading,
  end: GlobalPoint,
  endHeading: Heading,
  common: Bounds,
): Grid => {
  const horizontal = new Set<number>();
  const vertical = new Set<number>();

  if (startHeading === HEADING_LEFT || startHeading === HEADING_RIGHT) {
    vertical.add(start[1]);
  } else {
    horizontal.add(start[0]);
  }
  if (endHeading === HEADING_LEFT || endHeading === HEADING_RIGHT) {
    vertical.add(end[1]);
  } else {
    horizontal.add(end[0]);
  }

  for (let i = 0; i < aabbs.length; i++) {
    const aabb = aabbs[i];
    horizontal.add(aabb[0]);
    horizontal.add(aabb[2]);
    vertical.add(aabb[1]);
    vertical.add(aabb[3]);
  }

  horizontal.add(common[0]);
  horizontal.add(common[2]);
  vertical.add(common[1]);
  vertical.add(common[3]);

  const _vertical = Array.from(vertical).sort((a, b) => a - b);
  const _horizontal = Array.from(horizontal).sort((a, b) => a - b);
  const rows = _vertical.length;
  const cols = _horizontal.length;
  const data = new Array<Node>(rows * cols);
  let idx = 0;
  for (let row = 0; row < rows; row++) {
    const y = _vertical[row];
    for (let col = 0; col < cols; col++) {
      data[idx++] = {
        f: 0,
        g: 0,
        h: 0,
        closed: false,
        visited: false,
        parent: null,
        addr: [col, row] as GridAddress,
        pos: [_horizontal[col], y] as GlobalPoint,
      };
    }
  }

  return {
    row: rows,
    col: cols,
    xs: _horizontal,
    ys: _vertical,
    data,
  };
};

const getDonglePosition = (
  bounds: Bounds,
  heading: Heading,
  p: GlobalPoint,
): GlobalPoint => {
  switch (heading) {
    case HEADING_UP:
      return pointFrom(p[0], bounds[1]);
    case HEADING_RIGHT:
      return pointFrom(bounds[2], p[1]);
    case HEADING_DOWN:
      return pointFrom(p[0], bounds[3]);
  }
  return pointFrom(bounds[0], p[1]);
};

const estimateSegmentCount = (
  start: Node,
  end: Node,
  startHeading: Heading,
  endHeading: Heading,
) => {
  if (endHeading === HEADING_RIGHT) {
    switch (startHeading) {
      case HEADING_RIGHT: {
        if (start.pos[0] >= end.pos[0]) {
          return 4;
        }
        if (start.pos[1] === end.pos[1]) {
          return 0;
        }
        return 2;
      }
      case HEADING_UP:
        if (start.pos[1] > end.pos[1] && start.pos[0] < end.pos[0]) {
          return 1;
        }
        return 3;
      case HEADING_DOWN:
        if (start.pos[1] < end.pos[1] && start.pos[0] < end.pos[0]) {
          return 1;
        }
        return 3;
      case HEADING_LEFT:
        if (start.pos[1] === end.pos[1]) {
          return 4;
        }
        return 2;
    }
  } else if (endHeading === HEADING_LEFT) {
    switch (startHeading) {
      case HEADING_RIGHT:
        if (start.pos[1] === end.pos[1]) {
          return 4;
        }
        return 2;
      case HEADING_UP:
        if (start.pos[1] > end.pos[1] && start.pos[0] > end.pos[0]) {
          return 1;
        }
        return 3;
      case HEADING_DOWN:
        if (start.pos[1] < end.pos[1] && start.pos[0] > end.pos[0]) {
          return 1;
        }
        return 3;
      case HEADING_LEFT:
        if (start.pos[0] <= end.pos[0]) {
          return 4;
        }
        if (start.pos[1] === end.pos[1]) {
          return 0;
        }
        return 2;
    }
  } else if (endHeading === HEADING_UP) {
    switch (startHeading) {
      case HEADING_RIGHT:
        if (start.pos[1] > end.pos[1] && start.pos[0] < end.pos[0]) {
          return 1;
        }
        return 3;
      case HEADING_UP:
        if (start.pos[1] >= end.pos[1]) {
          return 4;
        }
        if (start.pos[0] === end.pos[0]) {
          return 0;
        }
        return 2;
      case HEADING_DOWN:
        if (start.pos[0] === end.pos[0]) {
          return 4;
        }
        return 2;
      case HEADING_LEFT:
        if (start.pos[1] > end.pos[1] && start.pos[0] > end.pos[0]) {
          return 1;
        }
        return 3;
    }
  } else if (endHeading === HEADING_DOWN) {
    switch (startHeading) {
      case HEADING_RIGHT:
        if (start.pos[1] < end.pos[1] && start.pos[0] < end.pos[0]) {
          return 1;
        }
        return 3;
      case HEADING_UP:
        if (start.pos[0] === end.pos[0]) {
          return 4;
        }
        return 2;
      case HEADING_DOWN:
        if (start.pos[1] <= end.pos[1]) {
          return 4;
        }
        if (start.pos[0] === end.pos[0]) {
          return 0;
        }
        return 2;
      case HEADING_LEFT:
        if (start.pos[1] < end.pos[1] && start.pos[0] > end.pos[0]) {
          return 1;
        }
        return 3;
    }
  }
  return 0;
};

/**
 * Get node for global point on canvas (if exists)
 */
const pointToGridNode = (point: GlobalPoint, grid: Grid): Node | null => {
  const px = point[0];
  const py = point[1];
  const xs = grid.xs;
  let col = -1;
  for (let c = 0; c < xs.length; c++) {
    if (xs[c] === px) {
      col = c;
      break;
    }
  }
  if (col === -1) {
    return null;
  }
  const ys = grid.ys;
  let row = -1;
  for (let r = 0; r < ys.length; r++) {
    if (ys[r] === py) {
      row = r;
      break;
    }
  }
  if (row === -1) {
    return null;
  }
  return grid.data[row * grid.col + col] ?? null;
};

const commonAABB = (aabbs: Bounds[]): Bounds => {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < aabbs.length; i++) {
    const aabb = aabbs[i];
    minX = Math.min(minX, aabb[0]);
    minY = Math.min(minY, aabb[1]);
    maxX = Math.max(maxX, aabb[2]);
    maxY = Math.max(maxY, aabb[3]);
  }
  return [minX, minY, maxX, maxY];
};

/// #region Utils

const getBindableElementForId = (
  id: string,
  elementsMap: ElementsMap,
): ExcalidrawBindableElement | null => {
  const element = elementsMap.get(id);
  if (element && isBindableElement(element)) {
    return element;
  }

  return null;
};

const normalizeArrowElementUpdate = (
  global: GlobalPoint[],
  nextFixedSegments: readonly FixedSegment[] | null,
  startIsSpecial?: ExcalidrawElbowArrowElement["startIsSpecial"],
  endIsSpecial?: ExcalidrawElbowArrowElement["startIsSpecial"],
): ElementUpdate<ExcalidrawElbowArrowElement> => {
  if (global.length < 2) {
    const anchorX = global[0]?.[0] ?? 0;
    const anchorY = global[0]?.[1] ?? 0;
    const fallbackPoints = [
      pointFrom<LocalPoint>(0, 0),
      pointFrom<LocalPoint>(0, 0),
    ];
    return {
      points: fallbackPoints,
      x: clamp(anchorX, -1e6, 1e6),
      y: clamp(anchorY, -1e6, 1e6),
      fixedSegments: null,
      ...getSizeFromPoints(fallbackPoints),
      startIsSpecial,
      endIsSpecial,
    };
  }

  const offsetX = global[0][0];
  const offsetY = global[0][1];
  const len = global.length;
  const lastX = global[len - 1][0] - offsetX;
  const lastY = global[len - 1][1] - offsetY;

  // NOTE (mtolmacs): This is a temporary check to see if the normalization
  // creates an overly large arrow. This should be removed once we have an answer.
  if (
    offsetX < -MAX_POS ||
    offsetX > MAX_POS ||
    offsetY < -MAX_POS ||
    offsetY > MAX_POS ||
    offsetX + lastX < -MAX_POS ||
    offsetX + lastX > MAX_POS ||
    offsetY + lastY < -MAX_POS ||
    offsetY + lastY > MAX_POS
  ) {
    const rawPoints = new Array<LocalPoint>(len);
    for (let i = 0; i < len; i++) {
      rawPoints[i] = pointFrom<LocalPoint>(
        global[i][0] - offsetX,
        global[i][1] - offsetY,
      );
    }
    console.error(
      "Elbow arrow normalization is outside reasonable bounds (> 1e6)",
      {
        x: offsetX,
        y: offsetY,
        points: rawPoints,
        ...getSizeFromPoints(rawPoints),
      },
    );
  }

  const points = new Array<LocalPoint>(len);
  for (let i = 0; i < len; i++) {
    points[i] = pointFrom<LocalPoint>(
      clamp(global[i][0] - offsetX, -1e6, 1e6),
      clamp(global[i][1] - offsetY, -1e6, 1e6),
    );
  }

  return {
    points,
    x: clamp(offsetX, -1e6, 1e6),
    y: clamp(offsetY, -1e6, 1e6),
    fixedSegments:
      (nextFixedSegments?.length ?? 0) > 0 ? nextFixedSegments : null,
    ...getSizeFromPoints(points),
    startIsSpecial,
    endIsSpecial,
  };
};

const getElbowArrowCornerPoints = (points: GlobalPoint[]): GlobalPoint[] => {
  if (points.length > 1) {
    let previousHorizontal =
      Math.abs(points[0][1] - points[1][1]) <
      Math.abs(points[0][0] - points[1][0]);

    return points.filter((p, idx) => {
      // The very first and last points are always kept
      if (idx === 0 || idx === points.length - 1) {
        return true;
      }

      const next = points[idx + 1];
      const nextHorizontal =
        Math.abs(p[1] - next[1]) < Math.abs(p[0] - next[0]);
      if (previousHorizontal === nextHorizontal) {
        previousHorizontal = nextHorizontal;
        return false;
      }

      previousHorizontal = nextHorizontal;
      return true;
    });
  }

  return points;
};

const removeElbowArrowShortSegments = (
  points: GlobalPoint[],
): GlobalPoint[] => {
  if (points.length >= 4) {
    return points.filter((p, idx) => {
      if (idx === 0 || idx === points.length - 1) {
        return true;
      }

      const prev = points[idx - 1];
      const prevDist = pointDistance(prev, p);
      return prevDist > DEDUP_TRESHOLD;
    });
  }

  return points;
};

const getGlobalPoint = (
  arrow: ExcalidrawElbowArrowElement | undefined,
  startOrEnd: "start" | "end",
  fixedPointRatio: [number, number] | undefined | null,
  initialPoint: GlobalPoint,
  zoom: AppState["zoom"],
  element?: ExcalidrawBindableElement | null,
  elementsMap?: ElementsMap,
  isDragging?: boolean,
  isBindingEnabled = true,
  isMidpointSnappingEnabled = true,
): GlobalPoint => {
  if (isDragging) {
    if (isBindingEnabled && element && elementsMap && arrow) {
      return bindPointToSnapToElementOutline(
        arrow,
        element,
        startOrEnd,
        elementsMap,
        zoom,
        undefined,
        isMidpointSnappingEnabled,
      );
    }

    return initialPoint;
  }

  if (element) {
    return getGlobalFixedPointForBindableElement(
      fixedPointRatio || [0, 0],
      element,
      elementsMap ?? arrayToMap([element]),
    );
  }

  return initialPoint;
};

const getBindPointHeading = (
  p: GlobalPoint,
  otherPoint: GlobalPoint,
  hoveredElement: ExcalidrawBindableElement | null | undefined,
  origPoint: GlobalPoint,
  elementsMap: ElementsMap,
  zoom?: AppState["zoom"],
  baseAABB?: Bounds | null,
): Heading => {
  let expandedBounds: Bounds | null | undefined;
  if (hoveredElement) {
    const dist = distanceToElement(hoveredElement, elementsMap, p);
    expandedBounds = baseAABB
      ? expandAABBUniform(baseAABB, dist)
      : aabbForElement(hoveredElement, elementsMap, [dist, dist, dist, dist]);
  }
  return getHeadingForElbowArrowSnap(
    p,
    otherPoint,
    hoveredElement,
    expandedBounds,
    origPoint,
    elementsMap,
    zoom,
  );
};

const getHoveredElement = (
  origPoint: GlobalPoint,
  elementsMap: NonDeletedSceneElementsMap,
  elements: readonly Ordered<NonDeletedExcalidrawElement>[],
  zoom: AppState["zoom"],
) => {
  return getHoveredElementForBinding(origPoint, elements, elementsMap, zoom);
};

export const validateElbowPoints = <P extends GlobalPoint | LocalPoint>(
  points: readonly P[],
  tolerance: number = DEDUP_TRESHOLD,
) => {
  for (let i = 1, len = points.length; i < len; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    if (
      !(
        Math.abs(curr[0] - prev[0]) < tolerance ||
        Math.abs(curr[1] - prev[1]) < tolerance
      )
    ) {
      return false;
    }
  }
  return true;
};
