import { pointFrom, rangeInclusive, type GlobalPoint } from "@excalidraw/math";

import { TOOL_TYPE, KEYS } from "@excalidraw/common";
import {
  getBoundTextElement,
  getCommonBounds,
  getElementAbsoluteCoords,
  getElementBounds,
} from "@excalidraw/element";
import { isBoundToContainer } from "@excalidraw/element";

import { getMaximumGroups } from "@excalidraw/element";

import {
  getSelectedElements,
  getVisibleAndNonSelectedElements,
} from "@excalidraw/element";

import type { InclusiveRange } from "@excalidraw/math";

import type { Bounds } from "@excalidraw/common";
import type { MaybeTransformHandleType } from "@excalidraw/element";
import type {
  ElementsMap,
  ExcalidrawElement,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";

import type {
  AppClassProperties,
  AppState,
  KeyboardModifiersObject,
} from "./types";

const SNAP_DISTANCE = 8;

// do not comput more gaps per axis than this limit
// TODO increase or remove once we optimize
const VISIBLE_GAPS_LIMIT_PER_AXIS = 99999;

// snap distance with zoom value taken into consideration
export const getSnapDistance = (zoomValue: number) => {
  return SNAP_DISTANCE / zoomValue;
};

type Vector2D = {
  x: number;
  y: number;
};

type PointPair = [GlobalPoint, GlobalPoint];

export type PointSnap = {
  type: "point";
  points: PointPair;
  offset: number;
};

export type Gap = {
  //  start side ↓     length
  // ┌───────────┐◄───────────────►
  // │           │-----------------┌───────────┐
  // │  start    │       ↑         │           │
  // │  element  │    overlap      │  end      │
  // │           │       ↓         │  element  │
  // └───────────┘-----------------│           │
  //                               └───────────┘
  //                               ↑ end side
  startBounds: Bounds;
  endBounds: Bounds;
  startSide: [GlobalPoint, GlobalPoint];
  endSide: [GlobalPoint, GlobalPoint];
  overlap: InclusiveRange;
  length: number;
};

export type GapSnap = {
  type: "gap";
  direction:
    | "center_horizontal"
    | "center_vertical"
    | "side_left"
    | "side_right"
    | "side_top"
    | "side_bottom";
  gap: Gap;
  offset: number;
};

export type GapSnaps = GapSnap[];

export type Snap = GapSnap | PointSnap;
export type Snaps = Snap[];

export type PointSnapLine = {
  type: "points";
  points: GlobalPoint[];
};

export type PointerSnapLine = {
  type: "pointer";
  points: PointPair;
  direction: "horizontal" | "vertical";
};

export type GapSnapLine = {
  type: "gap";
  direction: "horizontal" | "vertical";
  points: PointPair;
};

export type SnapLine = PointSnapLine | GapSnapLine | PointerSnapLine;

const ROUND_FACTOR = 1e6;
const POINT_SEARCH_EPS = 1 / ROUND_FACTOR;

const round = (x: number) => {
  const rounded = Math.round(x * ROUND_FACTOR) / ROUND_FACTOR;
  return rounded === 0 ? 0 : rounded;
};

export const areSnapLinesEqual = (
  a: readonly SnapLine[],
  b: readonly SnapLine[],
): boolean => {
  if (a === b) {
    return true;
  }
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i++) {
    const lineA = a[i];
    const lineB = b[i];
    if (lineA.type !== lineB.type) {
      return false;
    }
    if (
      "direction" in lineA &&
      "direction" in lineB &&
      lineA.direction !== lineB.direction
    ) {
      return false;
    }
    const pointsA = lineA.points;
    const pointsB = lineB.points;
    if (pointsA.length !== pointsB.length) {
      return false;
    }
    for (let j = 0; j < pointsA.length; j++) {
      if (pointsA[j][0] !== pointsB[j][0] || pointsA[j][1] !== pointsB[j][1]) {
        return false;
      }
    }
  }
  return true;
};

type SortedAxisPoints = {
  coords: Float64Array;
  points: GlobalPoint[] | null;
  otherCoords: Float64Array | null;
  origIndices: Int32Array;
};

const GAP_BLOCK_SHIFT = 5;
const GAP_BLOCK_SIZE = 1 << GAP_BLOCK_SHIFT;

type GroupIndexArray = Uint16Array | Int32Array;

type GapIntervalIndex = {
  readonly count: number;
  readonly gaps: Gap[] | null;
  readonly origIndices: Int32Array;
  readonly overlapStarts: Float64Array;
  /** `startBounds[0]` (horizontal) or `startBounds[1]` (vertical) */
  readonly startMins: Float64Array;
  /** `startSide[0][0]` (horizontal) or `startSide[0][1]` (vertical) */
  readonly startSideCoords: Float64Array;
  /** `endBounds[2]` (horizontal) or `endBounds[3]` (vertical) */
  readonly endMaxs: Float64Array;
  readonly lengths: Float64Array;
  /** Power-of-two leaf base offset for 1-indexed binary max-segment tree over 32-gap blocks */
  readonly leafOffset: number;
  /** Implicit binary max-segment tree over per-block max `overlap[1]` (size = `2 * leafOffset`) */
  readonly maxOverlapEndTree: Float64Array;
  /** Direct SoA fields used for zero-copy queries & lazy `Gap` materialization when `gaps === null` */
  readonly startGroupIndices: GroupIndexArray | null;
  readonly endGroupIndices: GroupIndexArray | null;
  readonly groupMinX: Float64Array | null;
  readonly groupMinY: Float64Array | null;
  readonly groupMaxX: Float64Array | null;
  readonly groupMaxY: Float64Array | null;
  /** Dense-rank lookup tables for direct SoA `hi` bound queries (never aliased to scratch) */
  readonly rankValues: Float64Array | null;
  readonly rankEndOffsets: Int32Array | null;
};

type VisibleGaps = {
  verticalGaps: Gap[];
  horizontalGaps: Gap[];
};

const IS_LITTLE_ENDIAN = (() => {
  const buf = new ArrayBuffer(4);
  new Uint32Array(buf)[0] = 0x01020304;
  return new Uint8Array(buf)[0] === 0x04;
})();

const EMPTY_INT32_ARRAY = new Int32Array(0);
const SINGLE_ZERO_INT32_ARRAY = new Int32Array([0]);
const EMPTY_FLOAT64_ARRAY = new Float64Array(0);

class DirectSoAGapIntervalIndex implements GapIntervalIndex {
  readonly count: number;
  readonly gaps: null = null;
  readonly origIndices: Int32Array;
  readonly leafOffset: number;
  readonly maxOverlapEndTree: Float64Array;
  readonly startGroupIndices: GroupIndexArray;
  readonly endGroupIndices: GroupIndexArray;
  readonly groupMinX: Float64Array;
  readonly groupMinY: Float64Array;
  readonly groupMaxX: Float64Array;
  readonly groupMaxY: Float64Array;
  readonly rankValues: Float64Array;
  readonly rankEndOffsets: Int32Array;

  private readonly axis: 0 | 1;
  private _overlapStarts: Float64Array | null = null;
  private _startMins: Float64Array | null = null;
  private _startSideCoords: Float64Array | null = null;
  private _endMaxs: Float64Array | null = null;
  private _lengths: Float64Array | null = null;

  constructor(
    count: number,
    axis: 0 | 1,
    origIndices: Int32Array,
    leafOffset: number,
    maxOverlapEndTree: Float64Array,
    startGroupIndices: GroupIndexArray,
    endGroupIndices: GroupIndexArray,
    groupMinX: Float64Array,
    groupMinY: Float64Array,
    groupMaxX: Float64Array,
    groupMaxY: Float64Array,
    rankValues: Float64Array,
    rankEndOffsets: Int32Array,
  ) {
    this.count = count;
    this.axis = axis;
    this.origIndices = origIndices;
    this.leafOffset = leafOffset;
    this.maxOverlapEndTree = maxOverlapEndTree;
    this.startGroupIndices = startGroupIndices;
    this.endGroupIndices = endGroupIndices;
    this.groupMinX = groupMinX;
    this.groupMinY = groupMinY;
    this.groupMaxX = groupMaxX;
    this.groupMaxY = groupMaxY;
    this.rankValues = rankValues;
    this.rankEndOffsets = rankEndOffsets;
  }

  get overlapStarts(): Float64Array {
    let arr = this._overlapStarts;
    if (arr !== null) {
      return arr;
    }
    const count = this.count;
    if (count === 0) {
      arr = EMPTY_FLOAT64_ARRAY;
      this._overlapStarts = arr;
      return arr;
    }
    arr = new Float64Array(count);
    const rankValues = this.rankValues;
    const rankEndOffsets = this.rankEndOffsets;
    let start = 0;
    for (let r = 0, rLen = rankValues.length; r < rLen; r++) {
      const end = rankEndOffsets[r];
      if (end > start) {
        const val = rankValues[r];
        for (let k = start; k < end; k++) {
          arr[k] = val;
        }
        start = end;
      }
    }
    this._overlapStarts = arr;
    return arr;
  }

  get startMins(): Float64Array {
    let arr = this._startMins;
    if (arr !== null) {
      return arr;
    }
    const count = this.count;
    if (count === 0) {
      arr = EMPTY_FLOAT64_ARRAY;
      this._startMins = arr;
      return arr;
    }
    arr = new Float64Array(count);
    const startGroupIndices = this.startGroupIndices;
    const gMin = this.axis === 0 ? this.groupMinX : this.groupMinY;
    for (let k = 0; k < count; k++) {
      arr[k] = gMin[startGroupIndices[k]];
    }
    this._startMins = arr;
    return arr;
  }

  get startSideCoords(): Float64Array {
    let arr = this._startSideCoords;
    if (arr !== null) {
      return arr;
    }
    const count = this.count;
    if (count === 0) {
      arr = EMPTY_FLOAT64_ARRAY;
      this._startSideCoords = arr;
      return arr;
    }
    arr = new Float64Array(count);
    const startGroupIndices = this.startGroupIndices;
    const gMax = this.axis === 0 ? this.groupMaxX : this.groupMaxY;
    for (let k = 0; k < count; k++) {
      arr[k] = gMax[startGroupIndices[k]];
    }
    this._startSideCoords = arr;
    return arr;
  }

  get endMaxs(): Float64Array {
    let arr = this._endMaxs;
    if (arr !== null) {
      return arr;
    }
    const count = this.count;
    if (count === 0) {
      arr = EMPTY_FLOAT64_ARRAY;
      this._endMaxs = arr;
      return arr;
    }
    arr = new Float64Array(count);
    const endGroupIndices = this.endGroupIndices;
    const gMax = this.axis === 0 ? this.groupMaxX : this.groupMaxY;
    for (let k = 0; k < count; k++) {
      arr[k] = gMax[endGroupIndices[k]];
    }
    this._endMaxs = arr;
    return arr;
  }

  get lengths(): Float64Array {
    let arr = this._lengths;
    if (arr !== null) {
      return arr;
    }
    const count = this.count;
    if (count === 0) {
      arr = EMPTY_FLOAT64_ARRAY;
      this._lengths = arr;
      return arr;
    }
    arr = new Float64Array(count);
    const startGroupIndices = this.startGroupIndices;
    const endGroupIndices = this.endGroupIndices;
    const gMin = this.axis === 0 ? this.groupMinX : this.groupMinY;
    const gMax = this.axis === 0 ? this.groupMaxX : this.groupMaxY;
    for (let k = 0; k < count; k++) {
      arr[k] = gMin[endGroupIndices[k]] - gMax[startGroupIndices[k]];
    }
    this._lengths = arr;
    return arr;
  }
}

// Reusable scratch buffers for synchronous Float64 LSD radix sort & SoA gap
// collection (capped at 65536 to prevent permanent high-water memory retention).
const RADIX_SCRATCH_MAX = 65536;
const RADIX_COUNTS = new Uint32Array(8 * 256);
let radixEncodedScratch = new Uint32Array(0);
let radixIdxScratchA = new Int32Array(0);
let radixIdxScratchB = new Int32Array(0);

const GAP_SCRATCH_MAX = 65536;
let gapTmpStartScratch: Int32Array = new Int32Array(0);
let gapTmpEndScratch: Int32Array = new Int32Array(0);
let gapTmpOvRankScratch: Int32Array = new Int32Array(0);
let gapOrderScratch: Int32Array = new Int32Array(0);
let gapRankCountsScratch: Uint32Array = new Uint32Array(0);
let gapHMinXRankScratch: Int32Array = new Int32Array(0);
let gapHMinYRankScratch: Int32Array = new Int32Array(0);
let gapVMinXRankScratch: Int32Array = new Int32Array(0);
let gapXRankValuesScratch: Float64Array = new Float64Array(0);
let gapYRankValuesScratch: Float64Array = new Float64Array(0);
let gapRawMinXScratch: Float64Array = new Float64Array(0);
let gapRawMinYScratch: Float64Array = new Float64Array(0);
let gapRawMaxXScratch: Float64Array = new Float64Array(0);
let gapRawMaxYScratch: Float64Array = new Float64Array(0);

const nextScratchCap = (
  currentLen: number,
  needed: number,
  maxCap: number,
): number => {
  let nextCap = currentLen || 256;
  while (nextCap < needed) {
    nextCap <<= 1;
  }
  return nextCap > maxCap ? maxCap : nextCap;
};

// Reusable stacks for synchronous iterative segment-tree queries (peak sp is
// log2(leafOffset) + 1 <= 31 up to 2^30 leaves, well within 64).
const GAP_QUERY_STACK_NODE = new Int32Array(64);
const GAP_QUERY_STACK_START = new Int32Array(64);
const GAP_QUERY_STACK_END = new Int32Array(64);

const sortIndicesFallback = (keys: Float64Array, count: number): Int32Array => {
  const order = new Array<number>(count);
  for (let i = 0; i < count; i++) {
    order[i] = i;
  }
  order.sort((a, b) => keys[a] - keys[b]);
  const out = new Int32Array(count);
  for (let i = 0; i < count; i++) {
    out[i] = order[i];
  }
  return out;
};

/**
 * Strictly stable sort of indices `0..count-1` by `keys[i]`.
 *
 * Uses IEEE-754 Herf bit-flip + 8-pass LSD radix sort (skipping constant bytes)
 * on little-endian hosts for `count > 64` when all keys are finite, normalizing
 * `-0` to `+0` to preserve exact `keys[a] - keys[b] || a - b` stability.
 *
 * NOTE: The returned `Int32Array` may alias module scratch storage and must be
 * consumed synchronously without retaining references across calls.
 */
const radixSortFloat64Indices = (
  keys: Float64Array,
  count: number,
): Int32Array => {
  if (count <= 0) {
    return EMPTY_INT32_ARRAY;
  }
  if (count === 1) {
    return SINGLE_ZERO_INT32_ARRAY;
  }

  if (count <= 64) {
    const out = new Int32Array(count);
    for (let i = 0; i < count; i++) {
      if (!Number.isFinite(keys[i])) {
        return sortIndicesFallback(keys, count);
      }
      out[i] = i;
    }
    for (let i = 1; i < count; i++) {
      const cur = out[i];
      const curKey = keys[cur];
      let j = i - 1;
      while (j >= 0 && keys[out[j]] > curKey) {
        out[j + 1] = out[j];
        j--;
      }
      out[j + 1] = cur;
    }
    return out;
  }

  if (!IS_LITTLE_ENDIAN) {
    return sortIndicesFallback(keys, count);
  }

  let encodedU32: Uint32Array;
  let idxBufA: Int32Array;
  let idxBufB: Int32Array;
  if (count <= RADIX_SCRATCH_MAX) {
    if (radixIdxScratchA.length < count) {
      let nextCap = radixIdxScratchA.length || 256;
      while (nextCap < count) {
        nextCap <<= 1;
      }
      if (nextCap > RADIX_SCRATCH_MAX) {
        nextCap = RADIX_SCRATCH_MAX;
      }
      radixEncodedScratch = new Uint32Array(nextCap * 2);
      radixIdxScratchA = new Int32Array(nextCap);
      radixIdxScratchB = new Int32Array(nextCap);
    }
    encodedU32 = radixEncodedScratch;
    idxBufA = radixIdxScratchA;
    idxBufB = radixIdxScratchB;
  } else {
    encodedU32 = new Uint32Array(count * 2);
    idxBufA = new Int32Array(count);
    idxBufB = new Int32Array(count);
  }

  const rawU32 = new Uint32Array(keys.buffer, keys.byteOffset, count * 2);
  const counts = RADIX_COUNTS;
  counts.fill(0);

  for (let i = 0; i < count; i++) {
    const w = i * 2;
    const lo = rawU32[w];
    let hi = rawU32[w + 1];
    if ((hi & 0x7ff00000) === 0x7ff00000) {
      return sortIndicesFallback(keys, count);
    }
    // Normalize -0.0 -> +0.0 so -0 and +0 preserve original index stability
    if (hi === 0x80000000 && lo === 0) {
      hi = 0;
    }
    let encLo: number;
    let encHi: number;
    if ((hi & 0x80000000) !== 0) {
      encLo = ~lo >>> 0;
      encHi = ~hi >>> 0;
    } else {
      encLo = lo;
      encHi = (hi ^ 0x80000000) >>> 0;
    }
    encodedU32[w] = encLo;
    encodedU32[w + 1] = encHi;

    counts[encLo & 0xff]++;
    counts[256 + ((encLo >>> 8) & 0xff)]++;
    counts[512 + ((encLo >>> 16) & 0xff)]++;
    counts[768 + (encLo >>> 24)]++;
    counts[1024 + (encHi & 0xff)]++;
    counts[1280 + ((encHi >>> 8) & 0xff)]++;
    counts[1536 + ((encHi >>> 16) & 0xff)]++;
    counts[1792 + (encHi >>> 24)]++;
  }

  let src = idxBufA;
  let dst = idxBufB;
  let hasSorted = false;

  for (let pass = 0; pass < 8; pass++) {
    const base = pass << 8;
    const wordOffset = pass < 4 ? 0 : 1;
    const shift = (pass & 3) << 3;
    const firstByte = (encodedU32[wordOffset] >>> shift) & 0xff;
    if (counts[base + firstByte] === count) {
      continue;
    }

    let sum = 0;
    for (let b = 0; b < 256; b++) {
      const c = counts[base + b];
      counts[base + b] = sum;
      sum += c;
    }

    if (!hasSorted) {
      for (let i = 0; i < count; i++) {
        const byte = (encodedU32[i * 2 + wordOffset] >>> shift) & 0xff;
        dst[counts[base + byte]++] = i;
      }
      hasSorted = true;
    } else {
      for (let i = 0; i < count; i++) {
        const idx = src[i];
        const byte = (encodedU32[idx * 2 + wordOffset] >>> shift) & 0xff;
        dst[counts[base + byte]++] = idx;
      }
    }

    const tmp = src;
    src = dst;
    dst = tmp;
  }

  if (!hasSorted) {
    for (let i = 0; i < count; i++) {
      src[i] = i;
    }
  }

  return src;
};

const upperBoundFloat64Range = (
  coords: Float64Array,
  lo: number,
  hi: number,
  target: number,
): number => {
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (coords[mid] <= target) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
};

const materializeGap = (
  gapIndex: GapIntervalIndex,
  k: number,
  axis: 0 | 1,
): Gap => {
  if (gapIndex.gaps !== null) {
    return gapIndex.gaps[k];
  }
  const sIdx = gapIndex.startGroupIndices![k];
  const eIdx = gapIndex.endGroupIndices![k];
  const gMinX = gapIndex.groupMinX!;
  const gMinY = gapIndex.groupMinY!;
  const gMaxX = gapIndex.groupMaxX!;
  const gMaxY = gapIndex.groupMaxY!;

  const sMinX = gMinX[sIdx];
  const sMinY = gMinY[sIdx];
  const sMaxX = gMaxX[sIdx];
  const sMaxY = gMaxY[sIdx];

  const eMinX = gMinX[eIdx];
  const eMinY = gMinY[eIdx];
  const eMaxX = gMaxX[eIdx];
  const eMaxY = gMaxY[eIdx];

  const startBounds: Bounds = [sMinX, sMinY, sMaxX, sMaxY];
  const endBounds: Bounds = [eMinX, eMinY, eMaxX, eMaxY];

  if (axis === 0) {
    const ovStart = sMinY >= eMinY ? sMinY : eMinY;
    const ovEnd = sMaxY <= eMaxY ? sMaxY : eMaxY;
    return {
      startBounds,
      endBounds,
      startSide: [pointFrom(sMaxX, sMinY), pointFrom(sMaxX, sMaxY)],
      endSide: [pointFrom(eMinX, eMinY), pointFrom(eMinX, eMaxY)],
      overlap: rangeInclusive(ovStart === 0 ? 0 : ovStart, ovEnd),
      length: eMinX - sMaxX,
    };
  }

  const ovStart = sMinX >= eMinX ? sMinX : eMinX;
  const ovEnd = sMaxX <= eMaxX ? sMaxX : eMaxX;
  return {
    startBounds,
    endBounds,
    startSide: [pointFrom(sMinX, sMaxY), pointFrom(sMaxX, sMaxY)],
    endSide: [pointFrom(eMinX, eMinY), pointFrom(eMaxX, eMinY)],
    overlap: rangeInclusive(ovStart === 0 ? 0 : ovStart, ovEnd),
    length: eMinY - sMaxY,
  };
};

const materializeVisibleGapsFromIndex = (
  gapIndex: GapIntervalIndex,
  axis: 0 | 1,
): Gap[] => {
  const count = gapIndex.count;
  if (count === 0) {
    return [];
  }
  const result = new Array<Gap>(count);
  const origIndices = gapIndex.origIndices;
  for (let k = 0; k < count; k++) {
    result[origIndices[k]] = materializeGap(gapIndex, k, axis);
  }
  return result;
};

const buildGapIntervalIndex = (
  gaps: readonly Gap[],
  axis: 0 | 1,
): GapIntervalIndex => {
  const len = gaps.length;
  const validOrigIdx = new Int32Array(len);
  const validOverlapStarts = new Float64Array(len);
  let validLen = 0;
  for (let i = 0; i < len; i++) {
    const gap = gaps[i];
    const ovStart = gap.overlap[0];
    if (Number.isFinite(ovStart) && Number.isFinite(gap.overlap[1])) {
      validOrigIdx[validLen] = i;
      validOverlapStarts[validLen] = ovStart;
      validLen++;
    }
  }
  const order = radixSortFloat64Indices(validOverlapStarts, validLen);

  const sortedGaps = new Array<Gap>(validLen);
  const origIndices = new Int32Array(validLen);
  const overlapStarts = new Float64Array(validLen);
  const startMins = new Float64Array(validLen);
  const startSideCoords = new Float64Array(validLen);
  const endMaxs = new Float64Array(validLen);
  const lengths = new Float64Array(validLen);

  const blockCount = (validLen + GAP_BLOCK_SIZE - 1) >>> GAP_BLOCK_SHIFT;
  let leafOffset = 1;
  while (leafOffset < blockCount && leafOffset < 0x40000000) {
    leafOffset <<= 1;
  }
  const maxOverlapEndTree = new Float64Array(leafOffset * 2);
  maxOverlapEndTree.fill(-Infinity);

  for (let b = 0; b < blockCount; b++) {
    const kStart = b << GAP_BLOCK_SHIFT;
    const kEnd =
      kStart + GAP_BLOCK_SIZE <= validLen ? kStart + GAP_BLOCK_SIZE : validLen;
    let blockMax = -Infinity;
    for (let i = kStart; i < kEnd; i++) {
      const validPos = order[i];
      const origIdx = validOrigIdx[validPos];
      const gap = gaps[origIdx];
      const end = gap.overlap[1];
      sortedGaps[i] = gap;
      origIndices[i] = origIdx;
      overlapStarts[i] = gap.overlap[0];
      startMins[i] = axis === 0 ? gap.startBounds[0] : gap.startBounds[1];
      startSideCoords[i] = gap.startSide[0][axis];
      endMaxs[i] = axis === 0 ? gap.endBounds[2] : gap.endBounds[3];
      lengths[i] = gap.length;
      if (end > blockMax) {
        blockMax = end;
      }
    }
    maxOverlapEndTree[leafOffset + b] = blockMax;
  }

  for (let i = leafOffset - 1; i >= 1; i--) {
    const left = maxOverlapEndTree[i << 1];
    const right = maxOverlapEndTree[(i << 1) | 1];
    maxOverlapEndTree[i] = left >= right ? left : right;
  }

  return {
    count: validLen,
    gaps: sortedGaps,
    origIndices,
    overlapStarts,
    startMins,
    startSideCoords,
    endMaxs,
    lengths,
    leafOffset,
    maxOverlapEndTree,
    startGroupIndices: null,
    endGroupIndices: null,
    groupMinX: null,
    groupMinY: null,
    groupMaxX: null,
    groupMaxY: null,
    rankValues: null,
    rankEndOffsets: null,
  };
};

const lowerBoundFloat64 = (coords: Float64Array, target: number): number => {
  let lo = 0;
  let hi = coords.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (coords[mid] < target) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
};

const upperBoundFloat64 = (coords: Float64Array, target: number): number => {
  let lo = 0;
  let hi = coords.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (coords[mid] <= target) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
};

const buildSortedAxisPoints = (
  snapPoints: readonly GlobalPoint[],
  axis: 0 | 1,
): SortedAxisPoints => {
  const len = snapPoints.length;
  const validOrigIdx = new Int32Array(len);
  const validCoords = new Float64Array(len);
  let validLen = 0;
  for (let i = 0; i < len; i++) {
    const coord = snapPoints[i][axis];
    if (Number.isFinite(coord)) {
      validOrigIdx[validLen] = i;
      validCoords[validLen] = coord;
      validLen++;
    }
  }
  const order = radixSortFloat64Indices(validCoords, validLen);

  const coords = new Float64Array(validLen);
  const points = new Array<GlobalPoint>(validLen);
  const origIndices = new Int32Array(validLen);
  for (let i = 0; i < validLen; i++) {
    const validPos = order[i];
    const origIdx = validOrigIdx[validPos];
    const pt = snapPoints[origIdx];
    coords[i] = pt[axis];
    points[i] = pt;
    origIndices[i] = origIdx;
  }

  return { coords, points, otherCoords: null, origIndices };
};

const buildSortedAxisPointsFromSoA = (
  rawX: Float64Array,
  rawY: Float64Array,
  pointCount: number,
  axis: 0 | 1,
): SortedAxisPoints => {
  if (pointCount === 0) {
    return {
      coords: EMPTY_FLOAT64_ARRAY,
      points: null,
      otherCoords: EMPTY_FLOAT64_ARRAY,
      origIndices: EMPTY_INT32_ARRAY,
    };
  }

  const primary = axis === 0 ? rawX : rawY;
  const secondary = axis === 0 ? rawY : rawX;

  let allFinite = true;
  for (let i = 0; i < pointCount; i++) {
    if (!Number.isFinite(primary[i])) {
      allFinite = false;
      break;
    }
  }

  if (allFinite) {
    const order = radixSortFloat64Indices(primary, pointCount);
    const coords = new Float64Array(pointCount);
    const otherCoords = new Float64Array(pointCount);
    const origIndices = new Int32Array(pointCount);
    for (let i = 0; i < pointCount; i++) {
      const origIdx = order[i];
      coords[i] = primary[origIdx];
      otherCoords[i] = secondary[origIdx];
      origIndices[i] = origIdx;
    }
    return { coords, points: null, otherCoords, origIndices };
  }

  const validOrigIdx = new Int32Array(pointCount);
  const validPrimary = new Float64Array(pointCount);
  let validLen = 0;
  for (let i = 0; i < pointCount; i++) {
    const c = primary[i];
    if (Number.isFinite(c)) {
      validOrigIdx[validLen] = i;
      validPrimary[validLen] = c;
      validLen++;
    }
  }
  const order = radixSortFloat64Indices(validPrimary, validLen);
  const coords = new Float64Array(validLen);
  const otherCoords = new Float64Array(validLen);
  const origIndices = new Int32Array(validLen);
  for (let i = 0; i < validLen; i++) {
    const origIdx = validOrigIdx[order[i]];
    coords[i] = primary[origIdx];
    otherCoords[i] = secondary[origIdx];
    origIndices[i] = origIdx;
  }
  return { coords, points: null, otherCoords, origIndices };
};

const buildDirectSoAGapIndexForAxis = (
  gMinX: Float64Array,
  gMinY: Float64Array,
  gMaxX: Float64Array,
  gMaxY: Float64Array,
  groupCount: number,
  axis: 0 | 1,
  overlapStartRanks: Int32Array,
  rankValues: Float64Array,
  numUniqueRanks: number,
): GapIntervalIndex => {
  if (groupCount <= 1) {
    const maxOverlapEndTree = new Float64Array(2);
    maxOverlapEndTree.fill(-Infinity);
    return new DirectSoAGapIntervalIndex(
      0,
      axis,
      EMPTY_INT32_ARRAY,
      1,
      maxOverlapEndTree,
      EMPTY_INT32_ARRAY,
      EMPTY_INT32_ARRAY,
      gMinX,
      gMinY,
      gMaxX,
      gMaxY,
      EMPTY_FLOAT64_ARRAY,
      EMPTY_INT32_ARRAY,
    );
  }

  let cap = Math.min(
    Math.max(groupCount * 4, 256),
    VISIBLE_GAPS_LIMIT_PER_AXIS,
  );
  let tmpStart: Int32Array;
  let tmpEnd: Int32Array;
  let tmpOvRank: Int32Array;

  if (cap <= GAP_SCRATCH_MAX) {
    if (gapTmpStartScratch.length < cap) {
      const nextCap = nextScratchCap(
        gapTmpStartScratch.length,
        cap,
        GAP_SCRATCH_MAX,
      );
      gapTmpStartScratch = new Int32Array(nextCap);
      gapTmpEndScratch = new Int32Array(nextCap);
      gapTmpOvRankScratch = new Int32Array(nextCap);
    }
    tmpStart = gapTmpStartScratch;
    tmpEnd = gapTmpEndScratch;
    tmpOvRank = gapTmpOvRankScratch;
    cap = tmpStart.length;
  } else {
    tmpStart = new Int32Array(cap);
    tmpEnd = new Int32Array(cap);
    tmpOvRank = new Int32Array(cap);
  }

  let rankCounts: Uint32Array;
  if (numUniqueRanks <= GAP_SCRATCH_MAX) {
    if (gapRankCountsScratch.length < numUniqueRanks) {
      gapRankCountsScratch = new Uint32Array(
        nextScratchCap(
          gapRankCountsScratch.length,
          numUniqueRanks,
          GAP_SCRATCH_MAX,
        ),
      );
    }
    rankCounts = gapRankCountsScratch;
    rankCounts.fill(0, 0, numUniqueRanks);
  } else {
    rankCounts = new Uint32Array(numUniqueRanks);
  }

  let gapCount = 0;
  let c = 0;

  if (axis === 0) {
    for (let i = 0; i < groupCount; i++) {
      const remaining = VISIBLE_GAPS_LIMIT_PER_AXIS - c;
      if (remaining <= 0) {
        break;
      }
      const nextI = i + 1;
      const jEnd =
        nextI + remaining < groupCount ? nextI + remaining : groupCount;
      c += jEnd - nextI;

      const startMaxX = gMaxX[i];
      const jStart = upperBoundFloat64Range(gMinX, nextI, jEnd, startMaxX);
      if (jStart >= jEnd) {
        continue;
      }

      const startMinY = gMinY[i];
      const startMaxY = gMaxY[i];
      const startRank = overlapStartRanks[i];

      for (let j = jStart; j < jEnd; j++) {
        const endMinY = gMinY[j];
        const endMaxY = gMaxY[j];
        if (startMinY <= endMaxY && endMinY <= startMaxY) {
          if (gapCount === cap) {
            const nextCap = Math.min(cap * 2, VISIBLE_GAPS_LIMIT_PER_AXIS);
            const nextStart = new Int32Array(nextCap);
            const nextEnd = new Int32Array(nextCap);
            const nextOvRank = new Int32Array(nextCap);
            nextStart.set(tmpStart);
            nextEnd.set(tmpEnd);
            nextOvRank.set(tmpOvRank);
            tmpStart = nextStart;
            tmpEnd = nextEnd;
            tmpOvRank = nextOvRank;
            cap = nextCap;
            if (nextCap <= GAP_SCRATCH_MAX) {
              gapTmpStartScratch = tmpStart;
              gapTmpEndScratch = tmpEnd;
              gapTmpOvRankScratch = tmpOvRank;
            }
          }
          const endRank = overlapStartRanks[j];
          const ovRank = startRank >= endRank ? startRank : endRank;
          tmpStart[gapCount] = i;
          tmpEnd[gapCount] = j;
          tmpOvRank[gapCount] = ovRank;
          rankCounts[ovRank]++;
          gapCount++;
        }
      }
    }
  } else {
    for (let i = 0; i < groupCount; i++) {
      const remaining = VISIBLE_GAPS_LIMIT_PER_AXIS - c;
      if (remaining <= 0) {
        break;
      }
      const nextI = i + 1;
      const jEnd =
        nextI + remaining < groupCount ? nextI + remaining : groupCount;
      c += jEnd - nextI;

      const startMaxY = gMaxY[i];
      const jStart = upperBoundFloat64Range(gMinY, nextI, jEnd, startMaxY);
      if (jStart >= jEnd) {
        continue;
      }

      const startMinX = gMinX[i];
      const startMaxX = gMaxX[i];
      const startRank = overlapStartRanks[i];

      for (let j = jStart; j < jEnd; j++) {
        const endMinX = gMinX[j];
        const endMaxX = gMaxX[j];
        if (startMinX <= endMaxX && endMinX <= startMaxX) {
          if (gapCount === cap) {
            const nextCap = Math.min(cap * 2, VISIBLE_GAPS_LIMIT_PER_AXIS);
            const nextStart = new Int32Array(nextCap);
            const nextEnd = new Int32Array(nextCap);
            const nextOvRank = new Int32Array(nextCap);
            nextStart.set(tmpStart);
            nextEnd.set(tmpEnd);
            nextOvRank.set(tmpOvRank);
            tmpStart = nextStart;
            tmpEnd = nextEnd;
            tmpOvRank = nextOvRank;
            cap = nextCap;
            if (nextCap <= GAP_SCRATCH_MAX) {
              gapTmpStartScratch = tmpStart;
              gapTmpEndScratch = tmpEnd;
              gapTmpOvRankScratch = tmpOvRank;
            }
          }
          const endRank = overlapStartRanks[j];
          const ovRank = startRank >= endRank ? startRank : endRank;
          tmpStart[gapCount] = i;
          tmpEnd[gapCount] = j;
          tmpOvRank[gapCount] = ovRank;
          rankCounts[ovRank]++;
          gapCount++;
        }
      }
    }
  }

  const blockCount = (gapCount + GAP_BLOCK_SIZE - 1) >>> GAP_BLOCK_SHIFT;
  let leafOffset = 1;
  while (leafOffset < blockCount && leafOffset < 0x40000000) {
    leafOffset <<= 1;
  }
  const maxOverlapEndTree = new Float64Array(leafOffset * 2);
  maxOverlapEndTree.fill(-Infinity);

  if (gapCount === 0) {
    return new DirectSoAGapIntervalIndex(
      0,
      axis,
      EMPTY_INT32_ARRAY,
      leafOffset,
      maxOverlapEndTree,
      EMPTY_INT32_ARRAY,
      EMPTY_INT32_ARRAY,
      gMinX,
      gMinY,
      gMaxX,
      gMaxY,
      EMPTY_FLOAT64_ARRAY,
      EMPTY_INT32_ARRAY,
    );
  }

  // 1-pass stable dense-rank counting sort into a single Int32Array permutation
  // (`order`) preserving exact `origIdx` order on ties. After scatter,
  // `rankCounts[0..numUniqueRanks-1]` equals the exact exclusive end offset
  // for every rank (including empty rank buckets).
  let sum = 0;
  for (let r = 0; r < numUniqueRanks; r++) {
    const cnt = rankCounts[r];
    rankCounts[r] = sum;
    sum += cnt;
  }

  let order: Int32Array;
  if (gapCount <= GAP_SCRATCH_MAX) {
    if (gapOrderScratch.length < gapCount) {
      gapOrderScratch = new Int32Array(
        nextScratchCap(gapOrderScratch.length, gapCount, GAP_SCRATCH_MAX),
      );
    }
    order = gapOrderScratch;
  } else {
    order = new Int32Array(gapCount);
  }

  for (let origIdx = 0; origIdx < gapCount; origIdx++) {
    order[rankCounts[tmpOvRank[origIdx]]++] = origIdx;
  }

  // Copy rank tables out of module scratch so the returned index owns its data.
  const indexRankValues = new Float64Array(numUniqueRanks);
  const rankEndOffsets = new Int32Array(numUniqueRanks);
  for (let r = 0; r < numUniqueRanks; r++) {
    indexRankValues[r] = rankValues[r];
    rankEndOffsets[r] = rankCounts[r];
  }

  const origIndices = new Int32Array(gapCount);
  const startGroupIndices: GroupIndexArray =
    groupCount <= 65535 ? new Uint16Array(gapCount) : new Int32Array(gapCount);
  const endGroupIndices: GroupIndexArray =
    groupCount <= 65535 ? new Uint16Array(gapCount) : new Int32Array(gapCount);

  const ovMax = axis === 0 ? gMaxY : gMaxX;
  for (let b = 0; b < blockCount; b++) {
    const kStart = b << GAP_BLOCK_SHIFT;
    const kEnd =
      kStart + GAP_BLOCK_SIZE <= gapCount ? kStart + GAP_BLOCK_SIZE : gapCount;
    let blockMax = -Infinity;
    for (let k = kStart; k < kEnd; k++) {
      const origIdx = order[k];
      const sIdx = tmpStart[origIdx];
      const eIdx = tmpEnd[origIdx];
      origIndices[k] = origIdx;
      startGroupIndices[k] = sIdx;
      endGroupIndices[k] = eIdx;
      const sEnd = ovMax[sIdx];
      const eEnd = ovMax[eIdx];
      const ovEnd = sEnd <= eEnd ? sEnd : eEnd;
      if (ovEnd > blockMax) {
        blockMax = ovEnd;
      }
    }
    maxOverlapEndTree[leafOffset + b] = blockMax;
  }

  for (let i = leafOffset - 1; i >= 1; i--) {
    const left = maxOverlapEndTree[i << 1];
    const right = maxOverlapEndTree[(i << 1) | 1];
    maxOverlapEndTree[i] = left >= right ? left : right;
  }

  return new DirectSoAGapIntervalIndex(
    gapCount,
    axis,
    origIndices,
    leafOffset,
    maxOverlapEndTree,
    startGroupIndices,
    endGroupIndices,
    gMinX,
    gMinY,
    gMaxX,
    gMaxY,
    indexRankValues,
    rankEndOffsets,
  );
};

// -----------------------------------------------------------------------------

export class SnapCache {
  private static referenceSnapPoints: GlobalPoint[] | null = null;
  private static rawReferencePointsX: Float64Array | null = null;
  private static rawReferencePointsY: Float64Array | null = null;
  private static rawReferencePointsCount = 0;
  private static sortedPointsByX: SortedAxisPoints | null = null;
  private static sortedPointsByY: SortedAxisPoints | null = null;

  private static visibleGaps: VisibleGaps | null = null;
  private static horizontalGapIndex: GapIntervalIndex | null = null;
  private static verticalGapIndex: GapIntervalIndex | null = null;

  public static setReferenceSnapPoints = (snapPoints: GlobalPoint[] | null) => {
    SnapCache.referenceSnapPoints = snapPoints;
    SnapCache.rawReferencePointsX = null;
    SnapCache.rawReferencePointsY = null;
    SnapCache.rawReferencePointsCount = 0;
    if (snapPoints) {
      SnapCache.sortedPointsByX = buildSortedAxisPoints(snapPoints, 0);
      SnapCache.sortedPointsByY = buildSortedAxisPoints(snapPoints, 1);
    } else {
      SnapCache.sortedPointsByX = null;
      SnapCache.sortedPointsByY = null;
    }
  };

  public static hasReferenceSnapPoints = () => {
    return (
      SnapCache.referenceSnapPoints !== null ||
      SnapCache.sortedPointsByX !== null
    );
  };

  public static getReferenceSnapPoints = () => {
    if (SnapCache.referenceSnapPoints !== null) {
      return SnapCache.referenceSnapPoints;
    }
    const rx = SnapCache.rawReferencePointsX;
    const ry = SnapCache.rawReferencePointsY;
    if (rx !== null && ry !== null) {
      const count = SnapCache.rawReferencePointsCount;
      const pts = new Array<GlobalPoint>(count);
      for (let i = 0; i < count; i++) {
        pts[i] = pointFrom<GlobalPoint>(rx[i], ry[i]);
      }
      SnapCache.referenceSnapPoints = pts;
      return pts;
    }
    return null;
  };

  public static getSortedPointsByX = () => {
    return SnapCache.sortedPointsByX;
  };

  public static getSortedPointsByY = () => {
    return SnapCache.sortedPointsByY;
  };

  public static setVisibleGaps = (gaps: VisibleGaps | null) => {
    SnapCache.visibleGaps = gaps;
    if (gaps) {
      SnapCache.horizontalGapIndex = buildGapIntervalIndex(
        gaps.horizontalGaps,
        0,
      );
      SnapCache.verticalGapIndex = buildGapIntervalIndex(gaps.verticalGaps, 1);
    } else {
      SnapCache.horizontalGapIndex = null;
      SnapCache.verticalGapIndex = null;
    }
  };

  public static hasVisibleGaps = () => {
    return (
      SnapCache.visibleGaps !== null ||
      (SnapCache.horizontalGapIndex !== null &&
        SnapCache.verticalGapIndex !== null)
    );
  };

  public static getVisibleGaps = () => {
    if (SnapCache.visibleGaps !== null) {
      return SnapCache.visibleGaps;
    }
    if (
      SnapCache.horizontalGapIndex !== null &&
      SnapCache.verticalGapIndex !== null
    ) {
      const visibleGaps: VisibleGaps = {
        horizontalGaps: materializeVisibleGapsFromIndex(
          SnapCache.horizontalGapIndex,
          0,
        ),
        verticalGaps: materializeVisibleGapsFromIndex(
          SnapCache.verticalGapIndex,
          1,
        ),
      };
      SnapCache.visibleGaps = visibleGaps;
      return visibleGaps;
    }
    return null;
  };

  public static getHorizontalGapIndex = () => {
    return SnapCache.horizontalGapIndex;
  };

  public static getVerticalGapIndex = () => {
    return SnapCache.verticalGapIndex;
  };

  public static cacheSnapData = (
    elements: readonly NonDeletedExcalidrawElement[],
    selectedElements: readonly NonDeletedExcalidrawElement[],
    appState: AppState,
    elementsMap: ElementsMap,
    {
      points = true,
      gaps = true,
    }: {
      points?: boolean;
      gaps?: boolean;
    } = {},
  ) => {
    if (!points && !gaps) {
      return;
    }

    const referenceElements = getReferenceElements(
      elements,
      selectedElements,
      appState,
      elementsMap,
    );
    const refLen = referenceElements.length;

    let groupedMap: Map<string, NonDeletedExcalidrawElement[]> | null = null;
    if (refLen > 1) {
      const seenGroupKeys = new Set<string>();
      for (let i = 0; i < refLen; i++) {
        const el = referenceElements[i];
        const gids = el.groupIds;
        const key = gids.length === 0 ? el.id : gids[gids.length - 1];
        if (seenGroupKeys.has(key)) {
          if (groupedMap === null) {
            groupedMap = new Map();
          }
          if (!groupedMap.has(key)) {
            groupedMap.set(key, []);
          }
        } else {
          seenGroupKeys.add(key);
        }
      }
    }

    let slots:
      | (NonDeletedExcalidrawElement | NonDeletedExcalidrawElement[])[]
      | null = null;
    if (groupedMap !== null) {
      slots = [];
      for (let i = 0; i < refLen; i++) {
        const element = referenceElements[i];
        const gids = element.groupIds;
        const boundTextElement =
          element.boundElements && element.boundElements.length > 0
            ? getBoundTextElement(element, elementsMap)
            : null;
        const groupKey = gids.length === 0 ? element.id : gids[gids.length - 1];
        const bucket = groupedMap.get(groupKey);
        if (bucket !== undefined) {
          if (bucket.length === 0) {
            slots.push(bucket);
          }
          if (boundTextElement) {
            bucket.push(boundTextElement);
          }
          bucket.push(element);
        } else if (boundTextElement) {
          slots.push([boundTextElement, element]);
        } else if (!isBoundToContainer(element)) {
          slots.push(element);
        }
      }
    }

    const maxSlots = slots !== null ? slots.length : refLen;

    let rawMinX: Float64Array | null = null;
    let rawMinY: Float64Array | null = null;
    let rawMaxX: Float64Array | null = null;
    let rawMaxY: Float64Array | null = null;
    if (gaps) {
      if (maxSlots === 0) {
        rawMinX = EMPTY_FLOAT64_ARRAY;
        rawMinY = EMPTY_FLOAT64_ARRAY;
        rawMaxX = EMPTY_FLOAT64_ARRAY;
        rawMaxY = EMPTY_FLOAT64_ARRAY;
      } else if (maxSlots <= GAP_SCRATCH_MAX) {
        if (gapRawMinXScratch.length < maxSlots) {
          const nextCap = nextScratchCap(
            gapRawMinXScratch.length,
            maxSlots,
            GAP_SCRATCH_MAX,
          );
          gapRawMinXScratch = new Float64Array(nextCap);
          gapRawMinYScratch = new Float64Array(nextCap);
          gapRawMaxXScratch = new Float64Array(nextCap);
          gapRawMaxYScratch = new Float64Array(nextCap);
        }
        rawMinX = gapRawMinXScratch;
        rawMinY = gapRawMinYScratch;
        rawMaxX = gapRawMaxXScratch;
        rawMaxY = gapRawMaxYScratch;
      } else {
        rawMinX = new Float64Array(maxSlots);
        rawMinY = new Float64Array(maxSlots);
        rawMaxX = new Float64Array(maxSlots);
        rawMaxY = new Float64Array(maxSlots);
      }
    }
    let allBoundsFinite = true;

    const rawPtsX = points
      ? maxSlots === 0
        ? EMPTY_FLOAT64_ARRAY
        : new Float64Array(maxSlots * 5)
      : null;
    const rawPtsY = points
      ? maxSlots === 0
        ? EMPTY_FLOAT64_ARRAY
        : new Float64Array(maxSlots * 5)
      : null;
    let groupCount = 0;
    let ptCount = 0;

    for (let i = 0; i < maxSlots; i++) {
      let singleton: NonDeletedExcalidrawElement | null = null;
      let multiGroup: readonly NonDeletedExcalidrawElement[] | null = null;

      if (slots !== null) {
        const slot = slots[i];
        if (Array.isArray(slot)) {
          if (slot.length === 1) {
            if (isBoundToContainer(slot[0])) {
              continue;
            }
            singleton = slot[0];
          } else if (slot.length > 1) {
            multiGroup = slot;
          } else {
            allBoundsFinite = false;
            continue;
          }
        } else {
          singleton = slot;
        }
      } else {
        const el = referenceElements[i];
        const boundTextElement =
          el.boundElements && el.boundElements.length > 0
            ? getBoundTextElement(el, elementsMap)
            : null;
        if (boundTextElement) {
          multiGroup = [boundTextElement, el];
        } else if (isBoundToContainer(el)) {
          continue;
        } else {
          singleton = el;
        }
      }

      if (singleton !== null) {
        let r0 = 0;
        let r1 = 0;
        let r2 = 0;
        let r3 = 0;
        let boundsFinite = false;

        if (gaps) {
          const b = getElementBounds(singleton, elementsMap);
          r0 = round(b[0]);
          r1 = round(b[1]);
          r2 = round(b[2]);
          r3 = round(b[3]);
          rawMinX![groupCount] = r0;
          rawMinY![groupCount] = r1;
          rawMaxX![groupCount] = r2;
          rawMaxY![groupCount] = r3;
          boundsFinite =
            Number.isFinite(r0) &&
            Number.isFinite(r1) &&
            Number.isFinite(r2) &&
            Number.isFinite(r3);
          if (!boundsFinite) {
            allBoundsFinite = false;
          }
        }

        if (points) {
          const type = singleton.type;
          const angle = singleton.angle;

          if (
            gaps &&
            boundsFinite &&
            angle === 0 &&
            singleton.width >= 0 &&
            singleton.height >= 0 &&
            type !== "diamond" &&
            type !== "ellipse" &&
            type !== "freedraw" &&
            type !== "line" &&
            type !== "arrow" &&
            !(type === "text" && singleton.containerId !== null)
          ) {
            rawPtsX![ptCount] = r0;
            rawPtsY![ptCount] = r1;
            rawPtsX![ptCount + 1] = r2;
            rawPtsY![ptCount + 1] = r1;
            rawPtsX![ptCount + 2] = r0;
            rawPtsY![ptCount + 2] = r3;
            rawPtsX![ptCount + 3] = r2;
            rawPtsY![ptCount + 3] = r3;
            rawPtsX![ptCount + 4] = round(singleton.x + singleton.width / 2);
            rawPtsY![ptCount + 4] = round(singleton.y + singleton.height / 2);
            ptCount += 5;
          } else {
            let x1: number;
            let y1: number;
            let x2: number;
            let y2: number;
            let cx: number;
            let cy: number;

            if (type === "freedraw") {
              const pts = singleton.points;
              const ptsLen = pts.length;
              if (ptsLen === 0) {
                x1 = singleton.x;
                y1 = singleton.y;
                x2 = singleton.x;
                y2 = singleton.y;
              } else {
                let minX = Infinity;
                let minY = Infinity;
                let maxX = -Infinity;
                let maxY = -Infinity;
                for (let k = 0; k < ptsLen; k++) {
                  const pt = pts[k];
                  const px = pt[0];
                  const py = pt[1];
                  minX = Math.min(minX, px);
                  minY = Math.min(minY, py);
                  maxX = Math.max(maxX, px);
                  maxY = Math.max(maxY, py);
                }
                x1 = minX + singleton.x;
                y1 = minY + singleton.y;
                x2 = maxX + singleton.x;
                y2 = maxY + singleton.y;
              }
              cx = (x1 + x2) / 2;
              cy = (y1 + y2) / 2;
            } else if (
              type === "line" ||
              type === "arrow" ||
              (type === "text" && singleton.containerId !== null)
            ) {
              const abs = getElementAbsoluteCoords(singleton, elementsMap);
              x1 = abs[0];
              y1 = abs[1];
              x2 = abs[2];
              y2 = abs[3];
              cx = abs[4];
              cy = abs[5];
            } else {
              x1 = singleton.x;
              y1 = singleton.y;
              x2 = singleton.x + singleton.width;
              y2 = singleton.y + singleton.height;
              cx = singleton.x + singleton.width / 2;
              cy = singleton.y + singleton.height / 2;
            }

            if (angle) {
              let p0x: number;
              let p0y: number;
              let p1x: number;
              let p1y: number;
              let p2x: number;
              let p2y: number;
              let p3x: number;
              let p3y: number;

              if (type === "diamond" || type === "ellipse") {
                const halfWidth = (x2 - x1) / 2;
                const halfHeight = (y2 - y1) / 2;
                p0x = x1;
                p0y = y1 + halfHeight;
                p1x = x1 + halfWidth;
                p1y = y1;
                p2x = x2;
                p2y = y1 + halfHeight;
                p3x = x1 + halfWidth;
                p3y = y2;
              } else {
                p0x = x1;
                p0y = y1;
                p1x = x2;
                p1y = y1;
                p2x = x1;
                p2y = y2;
                p3x = x2;
                p3y = y2;
              }

              const cos = Math.cos(angle);
              const sin = Math.sin(angle);
              const d0x = p0x - cx;
              const d0y = p0y - cy;
              const d1x = p1x - cx;
              const d1y = p1y - cy;
              const d2x = p2x - cx;
              const d2y = p2y - cy;
              const d3x = p3x - cx;
              const d3y = p3y - cy;

              rawPtsX![ptCount] = round(d0x * cos - d0y * sin + cx);
              rawPtsY![ptCount] = round(d0x * sin + d0y * cos + cy);
              rawPtsX![ptCount + 1] = round(d1x * cos - d1y * sin + cx);
              rawPtsY![ptCount + 1] = round(d1x * sin + d1y * cos + cy);
              rawPtsX![ptCount + 2] = round(d2x * cos - d2y * sin + cx);
              rawPtsY![ptCount + 2] = round(d2x * sin + d2y * cos + cy);
              rawPtsX![ptCount + 3] = round(d3x * cos - d3y * sin + cx);
              rawPtsY![ptCount + 3] = round(d3x * sin + d3y * cos + cy);
            } else if (type === "diamond" || type === "ellipse") {
              const halfWidth = (x2 - x1) / 2;
              const halfHeight = (y2 - y1) / 2;
              const rMidX = round(x1 + halfWidth);
              const rMidY = round(y1 + halfHeight);
              const reuseBounds =
                gaps &&
                boundsFinite &&
                singleton.width >= 0 &&
                singleton.height >= 0;
              const rx1 = reuseBounds ? r0 : round(x1);
              const ry1 = reuseBounds ? r1 : round(y1);
              const rx2 = reuseBounds ? r2 : round(x2);
              const ry2 = reuseBounds ? r3 : round(y2);
              rawPtsX![ptCount] = rx1;
              rawPtsY![ptCount] = rMidY;
              rawPtsX![ptCount + 1] = rMidX;
              rawPtsY![ptCount + 1] = ry1;
              rawPtsX![ptCount + 2] = rx2;
              rawPtsY![ptCount + 2] = rMidY;
              rawPtsX![ptCount + 3] = rMidX;
              rawPtsY![ptCount + 3] = ry2;
            } else {
              const rx1 = round(x1);
              const ry1 = round(y1);
              const rx2 = round(x2);
              const ry2 = round(y2);
              rawPtsX![ptCount] = rx1;
              rawPtsY![ptCount] = ry1;
              rawPtsX![ptCount + 1] = rx2;
              rawPtsY![ptCount + 1] = ry1;
              rawPtsX![ptCount + 2] = rx1;
              rawPtsY![ptCount + 2] = ry2;
              rawPtsX![ptCount + 3] = rx2;
              rawPtsY![ptCount + 3] = ry2;
            }
            rawPtsX![ptCount + 4] = round(cx);
            rawPtsY![ptCount + 4] = round(cy);
            ptCount += 5;
          }
        }
        groupCount++;
      } else if (multiGroup !== null) {
        const b = getCommonBounds(multiGroup, elementsMap);
        const minX = b[0];
        const minY = b[1];
        const maxX = b[2];
        const maxY = b[3];
        const rMinX = round(minX);
        const rMinY = round(minY);
        const rMaxX = round(maxX);
        const rMaxY = round(maxY);

        if (gaps) {
          rawMinX![groupCount] = rMinX;
          rawMinY![groupCount] = rMinY;
          rawMaxX![groupCount] = rMaxX;
          rawMaxY![groupCount] = rMaxY;
          if (
            !(
              Number.isFinite(rMinX) &&
              Number.isFinite(rMinY) &&
              Number.isFinite(rMaxX) &&
              Number.isFinite(rMaxY)
            )
          ) {
            allBoundsFinite = false;
          }
        }

        if (points) {
          rawPtsX![ptCount] = rMinX;
          rawPtsY![ptCount] = rMinY;
          rawPtsX![ptCount + 1] = rMaxX;
          rawPtsY![ptCount + 1] = rMinY;
          rawPtsX![ptCount + 2] = rMinX;
          rawPtsY![ptCount + 2] = rMaxY;
          rawPtsX![ptCount + 3] = rMaxX;
          rawPtsY![ptCount + 3] = rMaxY;
          rawPtsX![ptCount + 4] = round(minX + (maxX - minX) / 2);
          rawPtsY![ptCount + 4] = round(minY + (maxY - minY) / 2);
          ptCount += 5;
        }
        groupCount++;
      }
    }

    if (points) {
      SnapCache.referenceSnapPoints = null;
      SnapCache.rawReferencePointsX = rawPtsX;
      SnapCache.rawReferencePointsY = rawPtsY;
      SnapCache.rawReferencePointsCount = ptCount;
      SnapCache.sortedPointsByX = buildSortedAxisPointsFromSoA(
        rawPtsX!,
        rawPtsY!,
        ptCount,
        0,
      );
      SnapCache.sortedPointsByY = buildSortedAxisPointsFromSoA(
        rawPtsX!,
        rawPtsY!,
        ptCount,
        1,
      );
    }

    if (gaps) {
      if (!allBoundsFinite) {
        const maxGroups = getMaximumGroups(referenceElements, elementsMap);
        const fallbackGroups: NonDeletedExcalidrawElement[][] = [];
        for (let i = 0; i < maxGroups.length; i++) {
          const elementsGroup = maxGroups[i];
          if (
            !(
              elementsGroup.length === 1 && isBoundToContainer(elementsGroup[0])
            )
          ) {
            fallbackGroups.push(elementsGroup);
          }
        }
        SnapCache.setVisibleGaps(
          computeVisibleGapsFromGroups(fallbackGroups, elementsMap),
        );
      } else {
        SnapCache.visibleGaps = null;

        // Sort horizontally by minX (preserving original group order on ties)
        const hOrder = radixSortFloat64Indices(rawMinX!, groupCount);
        const hMinX = new Float64Array(groupCount);
        const hMinY = new Float64Array(groupCount);
        const hMaxX = new Float64Array(groupCount);
        const hMaxY = new Float64Array(groupCount);
        for (let i = 0; i < groupCount; i++) {
          const srcIdx = hOrder[i];
          hMinX[i] = rawMinX![srcIdx];
          hMinY[i] = rawMinY![srcIdx];
          hMaxX[i] = rawMaxX![srcIdx];
          hMaxY[i] = rawMaxY![srcIdx];
        }

        // Build dense-rank maps for both axes from the already-sorted orders
        // BEFORE calling buildDirectSoAGapIndexForAxis (`vOrder` aliases
        // radix scratch storage and is consumed in full right below).
        let hMinXRank: Int32Array;
        let hMinYRank: Int32Array;
        let vMinXRank: Int32Array;
        let xRankValues: Float64Array;
        let yRankValues: Float64Array;
        if (groupCount === 0) {
          hMinXRank = EMPTY_INT32_ARRAY;
          hMinYRank = EMPTY_INT32_ARRAY;
          vMinXRank = EMPTY_INT32_ARRAY;
          xRankValues = EMPTY_FLOAT64_ARRAY;
          yRankValues = EMPTY_FLOAT64_ARRAY;
        } else if (groupCount <= GAP_SCRATCH_MAX) {
          if (gapHMinXRankScratch.length < groupCount) {
            const nextCap = nextScratchCap(
              gapHMinXRankScratch.length,
              groupCount,
              GAP_SCRATCH_MAX,
            );
            gapHMinXRankScratch = new Int32Array(nextCap);
            gapHMinYRankScratch = new Int32Array(nextCap);
            gapVMinXRankScratch = new Int32Array(nextCap);
            gapXRankValuesScratch = new Float64Array(nextCap);
            gapYRankValuesScratch = new Float64Array(nextCap);
          }
          hMinXRank = gapHMinXRankScratch;
          hMinYRank = gapHMinYRankScratch;
          vMinXRank = gapVMinXRankScratch;
          xRankValues = gapXRankValuesScratch;
          yRankValues = gapYRankValuesScratch;
        } else {
          hMinXRank = new Int32Array(groupCount);
          hMinYRank = new Int32Array(groupCount);
          vMinXRank = new Int32Array(groupCount);
          xRankValues = new Float64Array(groupCount);
          yRankValues = new Float64Array(groupCount);
        }

        let numUniqueX = 0;
        if (groupCount > 0) {
          let xRank = 0;
          let prevX = hMinX[0] === 0 ? 0 : hMinX[0];
          hMinXRank[0] = 0;
          xRankValues[0] = prevX;
          for (let i = 1; i < groupCount; i++) {
            const curX = hMinX[i] === 0 ? 0 : hMinX[i];
            if (curX !== prevX) {
              xRank++;
              prevX = curX;
              xRankValues[xRank] = curX;
            }
            hMinXRank[i] = xRank;
          }
          numUniqueX = xRank + 1;
        }

        // Sort vertically by minY starting from horizontallySorted order
        // (matches in-place `referenceBounds.sort(x)` -> `.sort(y)` tie-breaks)
        const vOrder = radixSortFloat64Indices(hMinY, groupCount);
        const vMinX = new Float64Array(groupCount);
        const vMinY = new Float64Array(groupCount);
        const vMaxX = new Float64Array(groupCount);
        const vMaxY = new Float64Array(groupCount);
        let numUniqueY = 0;
        if (groupCount > 0) {
          const firstSrc = vOrder[0];
          vMinX[0] = hMinX[firstSrc];
          const firstY = hMinY[firstSrc];
          const firstNormY = firstY === 0 ? 0 : firstY;
          vMinY[0] = firstY;
          vMaxX[0] = hMaxX[firstSrc];
          vMaxY[0] = hMaxY[firstSrc];
          vMinXRank[0] = hMinXRank[firstSrc];
          hMinYRank[firstSrc] = 0;
          yRankValues[0] = firstNormY;

          let yRank = 0;
          let prevY = firstNormY;
          for (let i = 1; i < groupCount; i++) {
            const srcIdx = vOrder[i];
            vMinX[i] = hMinX[srcIdx];
            const curY = hMinY[srcIdx];
            vMinY[i] = curY;
            vMaxX[i] = hMaxX[srcIdx];
            vMaxY[i] = hMaxY[srcIdx];
            vMinXRank[i] = hMinXRank[srcIdx];
            const normY = curY === 0 ? 0 : curY;
            if (normY !== prevY) {
              yRank++;
              prevY = normY;
              yRankValues[yRank] = normY;
            }
            hMinYRank[srcIdx] = yRank;
          }
          numUniqueY = yRank + 1;
        }

        SnapCache.horizontalGapIndex = buildDirectSoAGapIndexForAxis(
          hMinX,
          hMinY,
          hMaxX,
          hMaxY,
          groupCount,
          0,
          hMinYRank,
          yRankValues,
          numUniqueY,
        );
        SnapCache.verticalGapIndex = buildDirectSoAGapIndexForAxis(
          vMinX,
          vMinY,
          vMaxX,
          vMaxY,
          groupCount,
          1,
          vMinXRank,
          xRankValues,
          numUniqueX,
        );
      }
    }
  };

  public static destroy = () => {
    SnapCache.referenceSnapPoints = null;
    SnapCache.rawReferencePointsX = null;
    SnapCache.rawReferencePointsY = null;
    SnapCache.rawReferencePointsCount = 0;
    SnapCache.sortedPointsByX = null;
    SnapCache.sortedPointsByY = null;
    SnapCache.visibleGaps = null;
    SnapCache.horizontalGapIndex = null;
    SnapCache.verticalGapIndex = null;
  };
}

// -----------------------------------------------------------------------------

export const isGridModeEnabled = (app: AppClassProperties): boolean =>
  app.props.gridModeEnabled ?? app.state.gridModeEnabled;

export const isSnappingEnabled = ({
  event,
  app,
  selectedElements,
}: {
  app: AppClassProperties;
  event: KeyboardModifiersObject;
  selectedElements: readonly NonDeletedExcalidrawElement[];
}) => {
  if (event) {
    // Allow snapping for lasso tool when dragging selected elements
    // but not during lasso selection phase
    const isLassoDragging =
      app.state.activeTool.type === "lasso" &&
      app.state.selectedElementsAreBeingDragged;

    return (
      (app.state.activeTool.type !== "lasso" || isLassoDragging) &&
      ((app.state.objectsSnapModeEnabled && !event[KEYS.CTRL_OR_CMD]) ||
        (!app.state.objectsSnapModeEnabled &&
          event[KEYS.CTRL_OR_CMD] &&
          !isGridModeEnabled(app)))
    );
  }

  // do not suggest snaps for an arrow to give way to binding
  if (selectedElements.length === 1 && selectedElements[0].type === "arrow") {
    return false;
  }
  return app.state.objectsSnapModeEnabled;
};

export const areRoughlyEqual = (a: number, b: number, precision = 0.01) => {
  return Math.abs(a - b) <= precision;
};

const appendElementsCorners = (
  target: GlobalPoint[],
  elements: readonly NonDeletedExcalidrawElement[],
  elementsMap: ElementsMap,
  omitCenter = false,
  boundingBoxCorners = false,
  dragOffset?: Vector2D,
  baseBounds?: Bounds,
) => {
  if (elements.length === 1) {
    const element = elements[0];

    let [x1, y1, x2, y2, cx, cy] = getElementAbsoluteCoords(
      element,
      elementsMap,
    );

    if (dragOffset) {
      x1 += dragOffset.x;
      x2 += dragOffset.x;
      cx += dragOffset.x;

      y1 += dragOffset.y;
      y2 += dragOffset.y;
      cy += dragOffset.y;
    }

    const angle = element.angle;
    const isMidpointShape =
      (element.type === "diamond" || element.type === "ellipse") &&
      !boundingBoxCorners;

    let p0x: number;
    let p0y: number;
    let p1x: number;
    let p1y: number;
    let p2x: number;
    let p2y: number;
    let p3x: number;
    let p3y: number;

    if (isMidpointShape) {
      const halfWidth = (x2 - x1) / 2;
      const halfHeight = (y2 - y1) / 2;
      p0x = x1;
      p0y = y1 + halfHeight;
      p1x = x1 + halfWidth;
      p1y = y1;
      p2x = x2;
      p2y = y1 + halfHeight;
      p3x = x1 + halfWidth;
      p3y = y2;
    } else {
      p0x = x1;
      p0y = y1;
      p1x = x2;
      p1y = y1;
      p2x = x1;
      p2y = y2;
      p3x = x2;
      p3y = y2;
    }

    if (angle) {
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const d0x = p0x - cx;
      const d0y = p0y - cy;
      const d1x = p1x - cx;
      const d1y = p1y - cy;
      const d2x = p2x - cx;
      const d2y = p2y - cy;
      const d3x = p3x - cx;
      const d3y = p3y - cy;
      target.push(
        pointFrom<GlobalPoint>(
          round(d0x * cos - d0y * sin + cx),
          round(d0x * sin + d0y * cos + cy),
        ),
        pointFrom<GlobalPoint>(
          round(d1x * cos - d1y * sin + cx),
          round(d1x * sin + d1y * cos + cy),
        ),
        pointFrom<GlobalPoint>(
          round(d2x * cos - d2y * sin + cx),
          round(d2x * sin + d2y * cos + cy),
        ),
        pointFrom<GlobalPoint>(
          round(d3x * cos - d3y * sin + cx),
          round(d3x * sin + d3y * cos + cy),
        ),
      );
    } else {
      target.push(
        pointFrom<GlobalPoint>(round(p0x), round(p0y)),
        pointFrom<GlobalPoint>(round(p1x), round(p1y)),
        pointFrom<GlobalPoint>(round(p2x), round(p2y)),
        pointFrom<GlobalPoint>(round(p3x), round(p3y)),
      );
    }

    if (!omitCenter) {
      target.push(pointFrom<GlobalPoint>(round(cx), round(cy)));
    }
  } else if (elements.length > 1) {
    const [baseMinX, baseMinY, baseMaxX, baseMaxY] =
      baseBounds ?? getCommonBounds(elements, elementsMap);
    const offsetX = dragOffset?.x ?? 0;
    const offsetY = dragOffset?.y ?? 0;
    const minX = baseMinX + offsetX;
    const minY = baseMinY + offsetY;
    const maxX = baseMaxX + offsetX;
    const maxY = baseMaxY + offsetY;
    const rMinX = round(minX);
    const rMinY = round(minY);
    const rMaxX = round(maxX);
    const rMaxY = round(maxY);

    target.push(
      pointFrom<GlobalPoint>(rMinX, rMinY),
      pointFrom<GlobalPoint>(rMaxX, rMinY),
      pointFrom<GlobalPoint>(rMinX, rMaxY),
      pointFrom<GlobalPoint>(rMaxX, rMaxY),
    );
    if (!omitCenter) {
      const width = maxX - minX;
      const height = maxY - minY;
      target.push(
        pointFrom<GlobalPoint>(
          round(minX + width / 2),
          round(minY + height / 2),
        ),
      );
    }
  }
};

export const getElementsCorners = (
  elements: readonly NonDeletedExcalidrawElement[],
  elementsMap: ElementsMap,
  {
    omitCenter,
    boundingBoxCorners,
    dragOffset,
    baseBounds,
  }: {
    omitCenter?: boolean;
    boundingBoxCorners?: boolean;
    dragOffset?: Vector2D;
    baseBounds?: Bounds;
  } = {
    omitCenter: false,
    boundingBoxCorners: false,
  },
): GlobalPoint[] => {
  const result: GlobalPoint[] = [];
  appendElementsCorners(
    result,
    elements,
    elementsMap,
    omitCenter,
    boundingBoxCorners,
    dragOffset,
    baseBounds,
  );
  return result;
};

const getReferenceElements = (
  elements: readonly NonDeletedExcalidrawElement[],
  selectedElements: readonly ExcalidrawElement[],
  appState: AppState,
  elementsMap: ElementsMap,
) =>
  getVisibleAndNonSelectedElements(
    elements,
    selectedElements,
    appState,
    elementsMap,
  );

const getReferenceGroups = (
  elements: readonly NonDeletedExcalidrawElement[],
  selectedElements: readonly NonDeletedExcalidrawElement[],
  appState: AppState,
  elementsMap: ElementsMap,
): NonDeletedExcalidrawElement[][] => {
  const referenceElements = getReferenceElements(
    elements,
    selectedElements,
    appState,
    elementsMap,
  );
  const maxGroups = getMaximumGroups(referenceElements, elementsMap);
  const filtered: NonDeletedExcalidrawElement[][] = [];
  for (let i = 0; i < maxGroups.length; i++) {
    const elementsGroup = maxGroups[i];
    if (!(elementsGroup.length === 1 && isBoundToContainer(elementsGroup[0]))) {
      filtered.push(elementsGroup);
    }
  }
  return filtered;
};

const computeVisibleGapsFromGroups = (
  referenceGroups: readonly (readonly NonDeletedExcalidrawElement[])[],
  elementsMap: ElementsMap,
): VisibleGaps => {
  const groupCount = referenceGroups.length;
  const referenceBounds: Bounds[] = new Array(groupCount);
  let allMinXFinite = true;
  let allMinYFinite = true;
  for (let i = 0; i < groupCount; i++) {
    const group = referenceGroups[i];
    const b =
      group.length === 1
        ? getElementBounds(group[0], elementsMap)
        : getCommonBounds(group, elementsMap);
    const r0 = round(b[0]);
    const r1 = round(b[1]);
    const r2 = round(b[2]);
    const r3 = round(b[3]);
    if (!Number.isFinite(r0)) {
      allMinXFinite = false;
    }
    if (!Number.isFinite(r1)) {
      allMinYFinite = false;
    }
    referenceBounds[i] = [r0, r1, r2, r3];
  }

  const horizontallySorted = referenceBounds.sort((a, b) => a[0] - b[0]);

  const horizontalGaps: Gap[] = [];
  const hEndSides = new Array<[GlobalPoint, GlobalPoint] | undefined>(
    groupCount,
  );

  let c = 0;

  for (let i = 0; i < groupCount; i++) {
    const remaining = VISIBLE_GAPS_LIMIT_PER_AXIS - c;
    if (remaining <= 0) {
      break;
    }
    const nextI = i + 1;
    const jEnd =
      nextI + remaining < groupCount ? nextI + remaining : groupCount;
    c += jEnd - nextI;

    const startBounds = horizontallySorted[i];
    const startMinY = startBounds[1];
    const startMaxX = startBounds[2];
    const startMaxY = startBounds[3];
    let startSide: [GlobalPoint, GlobalPoint] | null = null;

    if (allMinXFinite) {
      if (Number.isNaN(startMaxX)) {
        continue;
      }
      let lo = nextI;
      let hi = jEnd;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (horizontallySorted[mid][0] <= startMaxX) {
          lo = mid + 1;
        } else {
          hi = mid;
        }
      }

      for (let j = lo; j < jEnd; j++) {
        const endBounds = horizontallySorted[j];
        const endMinY = endBounds[1];
        const endMaxY = endBounds[3];

        if (startMinY <= endMaxY && endMinY <= startMaxY) {
          const endMinX = endBounds[0];
          if (!startSide) {
            startSide = [
              pointFrom(startMaxX, startMinY),
              pointFrom(startMaxX, startMaxY),
            ];
          }
          let endSide = hEndSides[j];
          if (!endSide) {
            endSide = [
              pointFrom(endMinX, endMinY),
              pointFrom(endMinX, endMaxY),
            ];
            hEndSides[j] = endSide;
          }
          horizontalGaps.push({
            startBounds,
            endBounds,
            startSide,
            endSide,
            length: endMinX - startMaxX,
            overlap: rangeInclusive(
              startMinY >= endMinY ? startMinY : endMinY,
              startMaxY <= endMaxY ? startMaxY : endMaxY,
            ),
          });
        }
      }
    } else {
      for (let j = nextI; j < jEnd; j++) {
        const endBounds = horizontallySorted[j];
        const endMinX = endBounds[0];
        const endMinY = endBounds[1];
        const endMaxY = endBounds[3];

        if (
          startMaxX < endMinX &&
          startMinY <= endMaxY &&
          endMinY <= startMaxY
        ) {
          if (!startSide) {
            startSide = [
              pointFrom(startMaxX, startMinY),
              pointFrom(startMaxX, startMaxY),
            ];
          }
          let endSide = hEndSides[j];
          if (!endSide) {
            endSide = [
              pointFrom(endMinX, endMinY),
              pointFrom(endMinX, endMaxY),
            ];
            hEndSides[j] = endSide;
          }
          horizontalGaps.push({
            startBounds,
            endBounds,
            startSide,
            endSide,
            length: endMinX - startMaxX,
            overlap: rangeInclusive(
              startMinY >= endMinY ? startMinY : endMinY,
              startMaxY <= endMaxY ? startMaxY : endMaxY,
            ),
          });
        }
      }
    }
  }

  const verticallySorted = referenceBounds.sort((a, b) => a[1] - b[1]);

  const verticalGaps: Gap[] = [];
  const vEndSides = new Array<[GlobalPoint, GlobalPoint] | undefined>(
    groupCount,
  );

  c = 0;

  for (let i = 0; i < groupCount; i++) {
    const remaining = VISIBLE_GAPS_LIMIT_PER_AXIS - c;
    if (remaining <= 0) {
      break;
    }
    const nextI = i + 1;
    const jEnd =
      nextI + remaining < groupCount ? nextI + remaining : groupCount;
    c += jEnd - nextI;

    const startBounds = verticallySorted[i];
    const startMinX = startBounds[0];
    const startMaxX = startBounds[2];
    const startMaxY = startBounds[3];
    let startSide: [GlobalPoint, GlobalPoint] | null = null;

    if (allMinYFinite) {
      if (Number.isNaN(startMaxY)) {
        continue;
      }
      let lo = nextI;
      let hi = jEnd;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (verticallySorted[mid][1] <= startMaxY) {
          lo = mid + 1;
        } else {
          hi = mid;
        }
      }

      for (let j = lo; j < jEnd; j++) {
        const endBounds = verticallySorted[j];
        const endMinX = endBounds[0];
        const endMaxX = endBounds[2];

        if (startMinX <= endMaxX && endMinX <= startMaxX) {
          const endMinY = endBounds[1];
          if (!startSide) {
            startSide = [
              pointFrom(startMinX, startMaxY),
              pointFrom(startMaxX, startMaxY),
            ];
          }
          let endSide = vEndSides[j];
          if (!endSide) {
            endSide = [
              pointFrom(endMinX, endMinY),
              pointFrom(endMaxX, endMinY),
            ];
            vEndSides[j] = endSide;
          }
          verticalGaps.push({
            startBounds,
            endBounds,
            startSide,
            endSide,
            length: endMinY - startMaxY,
            overlap: rangeInclusive(
              startMinX >= endMinX ? startMinX : endMinX,
              startMaxX <= endMaxX ? startMaxX : endMaxX,
            ),
          });
        }
      }
    } else {
      for (let j = nextI; j < jEnd; j++) {
        const endBounds = verticallySorted[j];
        const endMinX = endBounds[0];
        const endMinY = endBounds[1];
        const endMaxX = endBounds[2];

        if (
          startMaxY < endMinY &&
          startMinX <= endMaxX &&
          endMinX <= startMaxX
        ) {
          if (!startSide) {
            startSide = [
              pointFrom(startMinX, startMaxY),
              pointFrom(startMaxX, startMaxY),
            ];
          }
          let endSide = vEndSides[j];
          if (!endSide) {
            endSide = [
              pointFrom(endMinX, endMinY),
              pointFrom(endMaxX, endMinY),
            ];
            vEndSides[j] = endSide;
          }
          verticalGaps.push({
            startBounds,
            endBounds,
            startSide,
            endSide,
            length: endMinY - startMaxY,
            overlap: rangeInclusive(
              startMinX >= endMinX ? startMinX : endMinX,
              startMaxX <= endMaxX ? startMaxX : endMaxX,
            ),
          });
        }
      }
    }
  }

  return {
    horizontalGaps,
    verticalGaps,
  };
};

const computeReferenceSnapPointsFromGroups = (
  referenceGroups: readonly (readonly NonDeletedExcalidrawElement[])[],
  elementsMap: ElementsMap,
): GlobalPoint[] => {
  const result: GlobalPoint[] = [];
  for (let i = 0; i < referenceGroups.length; i++) {
    appendElementsCorners(result, referenceGroups[i], elementsMap);
  }
  return result;
};

export const getVisibleGaps = (
  elements: readonly NonDeletedExcalidrawElement[],
  selectedElements: readonly NonDeletedExcalidrawElement[],
  appState: AppState,
  elementsMap: ElementsMap,
) => {
  const referenceGroups = getReferenceGroups(
    elements,
    selectedElements,
    appState,
    elementsMap,
  );
  return computeVisibleGapsFromGroups(referenceGroups, elementsMap);
};

export const getReferenceSnapPointsAndVisibleGaps = (
  elements: readonly NonDeletedExcalidrawElement[],
  selectedElements: readonly NonDeletedExcalidrawElement[],
  appState: AppState,
  elementsMap: ElementsMap,
): {
  referenceSnapPoints: GlobalPoint[];
  visibleGaps: VisibleGaps;
} => {
  const referenceGroups = getReferenceGroups(
    elements,
    selectedElements,
    appState,
    elementsMap,
  );
  return {
    referenceSnapPoints: computeReferenceSnapPointsFromGroups(
      referenceGroups,
      elementsMap,
    ),
    visibleGaps: computeVisibleGapsFromGroups(referenceGroups, elementsMap),
  };
};

const evaluateHorizontalGapLinear = (
  gap: Gap,
  minX: number,
  maxX: number,
  centerX: number,
  nearestSnapsX: Snaps,
  minOffset: Vector2D,
) => {
  // center gap
  const gapMidX = gap.startSide[0][0] + gap.length / 2;
  const centerOffset = round(gapMidX - centerX);
  const gapIsLargerThanSelection = gap.length > maxX - minX;

  if (gapIsLargerThanSelection && Math.abs(centerOffset) <= minOffset.x) {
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
    return;
  }

  // side gap, from the right
  const endMaxX = gap.endBounds[2];
  const distanceToEndElementX = minX - endMaxX;
  const sideOffsetRight = round(gap.length - distanceToEndElementX);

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
    return;
  }

  // side gap, from the left
  const startMinX = gap.startBounds[0];
  const distanceToStartElementX = startMinX - maxX;
  const sideOffsetLeft = round(distanceToStartElementX - gap.length);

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
};

const evaluateVerticalGapLinear = (
  gap: Gap,
  minY: number,
  maxY: number,
  centerY: number,
  nearestSnapsY: Snaps,
  minOffset: Vector2D,
) => {
  // center gap
  const gapMidY = gap.startSide[0][1] + gap.length / 2;
  const centerOffset = round(gapMidY - centerY);
  const gapIsLargerThanSelection = gap.length > maxY - minY;

  if (gapIsLargerThanSelection && Math.abs(centerOffset) <= minOffset.y) {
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
    return;
  }

  // side gap, from the top
  const startMinY = gap.startBounds[1];
  const distanceToStartElementY = startMinY - maxY;
  const sideOffsetTop = round(distanceToStartElementY - gap.length);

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
    return;
  }

  // side gap, from the bottom
  const endMaxY = gap.endBounds[3];
  const distanceToEndElementY = minY - endMaxY;
  const sideOffsetBottom = round(gap.length - distanceToEndElementY);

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
};

const collectOverlappingGapPositions = (
  gapIndex: GapIntervalIndex,
  hi: number,
  minOverlap: number,
  axis: 0 | 1,
): number[] => {
  const { leafOffset, maxOverlapEndTree } = gapIndex;
  const positions: number[] = [];
  if (hi < 0 || !(maxOverlapEndTree[1] >= minOverlap)) {
    return positions;
  }

  const hiBlock = hi >>> GAP_BLOCK_SHIFT;
  const hiEnd = hi + 1;
  const startGroupIndices = gapIndex.startGroupIndices;

  GAP_QUERY_STACK_NODE[0] = 1;
  GAP_QUERY_STACK_START[0] = 0;
  GAP_QUERY_STACK_END[0] = leafOffset - 1;
  let sp = 1;

  if (startGroupIndices !== null) {
    const endGroupIndices = gapIndex.endGroupIndices!;
    const ovMax = axis === 0 ? gapIndex.groupMaxY! : gapIndex.groupMaxX!;

    while (sp > 0) {
      sp--;
      const node = GAP_QUERY_STACK_NODE[sp];
      const segStart = GAP_QUERY_STACK_START[sp];
      const segEnd = GAP_QUERY_STACK_END[sp];

      if (segStart === segEnd) {
        const kStart = segStart << GAP_BLOCK_SHIFT;
        const kEnd =
          kStart + GAP_BLOCK_SIZE <= hiEnd ? kStart + GAP_BLOCK_SIZE : hiEnd;
        for (let k = kStart; k < kEnd; k++) {
          if (
            ovMax[startGroupIndices[k]] >= minOverlap &&
            ovMax[endGroupIndices[k]] >= minOverlap
          ) {
            positions.push(k);
          }
        }
        continue;
      }

      const mid = (segStart + segEnd) >>> 1;
      const leftNode = node << 1;
      const rightNode = leftNode | 1;

      if (mid + 1 <= hiBlock && maxOverlapEndTree[rightNode] >= minOverlap) {
        GAP_QUERY_STACK_NODE[sp] = rightNode;
        GAP_QUERY_STACK_START[sp] = mid + 1;
        GAP_QUERY_STACK_END[sp] = segEnd;
        sp++;
      }
      if (maxOverlapEndTree[leftNode] >= minOverlap) {
        GAP_QUERY_STACK_NODE[sp] = leftNode;
        GAP_QUERY_STACK_START[sp] = segStart;
        GAP_QUERY_STACK_END[sp] = mid;
        sp++;
      }
    }
  } else {
    const gaps = gapIndex.gaps!;

    while (sp > 0) {
      sp--;
      const node = GAP_QUERY_STACK_NODE[sp];
      const segStart = GAP_QUERY_STACK_START[sp];
      const segEnd = GAP_QUERY_STACK_END[sp];

      if (segStart === segEnd) {
        const kStart = segStart << GAP_BLOCK_SHIFT;
        const kEnd =
          kStart + GAP_BLOCK_SIZE <= hiEnd ? kStart + GAP_BLOCK_SIZE : hiEnd;
        for (let k = kStart; k < kEnd; k++) {
          if (gaps[k].overlap[1] >= minOverlap) {
            positions.push(k);
          }
        }
        continue;
      }

      const mid = (segStart + segEnd) >>> 1;
      const leftNode = node << 1;
      const rightNode = leftNode | 1;

      if (mid + 1 <= hiBlock && maxOverlapEndTree[rightNode] >= minOverlap) {
        GAP_QUERY_STACK_NODE[sp] = rightNode;
        GAP_QUERY_STACK_START[sp] = mid + 1;
        GAP_QUERY_STACK_END[sp] = segEnd;
        sp++;
      }
      if (maxOverlapEndTree[leftNode] >= minOverlap) {
        GAP_QUERY_STACK_NODE[sp] = leftNode;
        GAP_QUERY_STACK_START[sp] = segStart;
        GAP_QUERY_STACK_END[sp] = mid;
        sp++;
      }
    }
  }

  return positions;
};

const collectHorizontalGapSnaps = (
  gapIndex: GapIntervalIndex,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  centerX: number,
  nearestSnapsX: Snaps,
  minOffset: Vector2D,
) => {
  const count = gapIndex.count;
  if (count === 0) {
    return;
  }

  const maxOverlapEndTree = gapIndex.maxOverlapEndTree;
  if (!(maxOverlapEndTree[1] >= minY)) {
    return;
  }

  const rankValues = gapIndex.rankValues;
  const rankEndOffsets = gapIndex.rankEndOffsets;
  let hi: number;
  if (rankValues !== null && rankEndOffsets !== null) {
    const r =
      upperBoundFloat64Range(rankValues, 0, rankValues.length, maxY) - 1;
    hi = r < 0 ? -1 : rankEndOffsets[r] - 1;
  } else {
    hi = upperBoundFloat64(gapIndex.overlapStarts, maxY) - 1;
  }
  if (hi < 0) {
    return;
  }

  const origIndices = gapIndex.origIndices;
  const leafOffset = gapIndex.leafOffset;
  const hiBlock = hi >>> GAP_BLOCK_SHIFT;
  const hiEnd = hi + 1;

  const prevMin = minOffset.x;
  const prevMinBound = prevMin + POINT_SEARCH_EPS;
  let bestAbs = prevMin;
  let bestBound = prevMinBound;
  const bestSnaps: {
    k: number;
    direction: "center_horizontal" | "side_right" | "side_left";
    offset: number;
    index: number;
  }[] = [];
  const selectionWidth = maxX - minX;
  let needsExactOrder = false;

  GAP_QUERY_STACK_NODE[0] = 1;
  GAP_QUERY_STACK_START[0] = 0;
  GAP_QUERY_STACK_END[0] = leafOffset - 1;
  let sp = 1;

  const startGroupIndices = gapIndex.startGroupIndices;
  if (startGroupIndices !== null) {
    const endGroupIndices = gapIndex.endGroupIndices!;
    const gMinX = gapIndex.groupMinX!;
    const gMaxX = gapIndex.groupMaxX!;
    const gMaxY = gapIndex.groupMaxY!;

    while (sp > 0) {
      sp--;
      const node = GAP_QUERY_STACK_NODE[sp];
      const segStart = GAP_QUERY_STACK_START[sp];
      const segEnd = GAP_QUERY_STACK_END[sp];

      if (segStart !== segEnd) {
        const mid = (segStart + segEnd) >>> 1;
        const leftNode = node << 1;
        const rightNode = leftNode | 1;

        if (mid + 1 <= hiBlock && maxOverlapEndTree[rightNode] >= minY) {
          GAP_QUERY_STACK_NODE[sp] = rightNode;
          GAP_QUERY_STACK_START[sp] = mid + 1;
          GAP_QUERY_STACK_END[sp] = segEnd;
          sp++;
        }
        if (maxOverlapEndTree[leftNode] >= minY) {
          GAP_QUERY_STACK_NODE[sp] = leftNode;
          GAP_QUERY_STACK_START[sp] = segStart;
          GAP_QUERY_STACK_END[sp] = mid;
          sp++;
        }
        continue;
      }

      const kStart = segStart << GAP_BLOCK_SHIFT;
      const kEnd =
        kStart + GAP_BLOCK_SIZE <= hiEnd ? kStart + GAP_BLOCK_SIZE : hiEnd;

      for (let k = kStart; k < kEnd; k++) {
        const sIdx = startGroupIndices[k];
        if (!(gMaxY[sIdx] >= minY)) {
          continue;
        }
        const eIdx = endGroupIndices[k];
        if (!(gMaxY[eIdx] >= minY)) {
          continue;
        }

        const sMaxX = gMaxX[sIdx];
        const gapLength = gMinX[eIdx] - sMaxX;
        const gapIsLargerThanSelection = gapLength > selectionWidth;
        const rawCenter = gapIsLargerThanSelection
          ? sMaxX + gapLength / 2 - centerX
          : Infinity;
        const rawRight = gapLength - (minX - gMaxX[eIdx]);
        const rawLeft = gMinX[sIdx] - maxX - gapLength;

        if (
          Math.abs(rawCenter) > bestBound &&
          Math.abs(rawRight) > bestBound &&
          Math.abs(rawLeft) > bestBound
        ) {
          continue;
        }

        let centerOffset = 0;
        let absCenter = Infinity;
        if (gapIsLargerThanSelection && Math.abs(rawCenter) <= prevMinBound) {
          centerOffset = round(rawCenter);
          absCenter = Math.abs(centerOffset);
        }

        let sideOffsetRight = 0;
        let absRight = Infinity;
        if (Math.abs(rawRight) <= prevMinBound) {
          sideOffsetRight = round(rawRight);
          absRight = Math.abs(sideOffsetRight);
        }

        let sideOffsetLeft = 0;
        let absLeft = Infinity;
        if (Math.abs(rawLeft) <= prevMinBound) {
          sideOffsetLeft = round(rawLeft);
          absLeft = Math.abs(sideOffsetLeft);
        }

        if (gapIsLargerThanSelection && absCenter <= bestAbs) {
          if (absRight < absCenter || absLeft < absCenter) {
            needsExactOrder = true;
            break;
          }
          if (absCenter < bestAbs) {
            bestSnaps.length = 0;
            bestAbs = absCenter;
            bestBound = bestAbs + POINT_SEARCH_EPS;
          }
          bestSnaps.push({
            k,
            direction: "center_horizontal",
            offset: centerOffset,
            index: origIndices[k],
          });
          continue;
        }

        if (absRight <= bestAbs) {
          if (absCenter <= prevMin || absLeft < absRight) {
            needsExactOrder = true;
            break;
          }
          if (absRight < bestAbs) {
            bestSnaps.length = 0;
            bestAbs = absRight;
            bestBound = bestAbs + POINT_SEARCH_EPS;
          }
          bestSnaps.push({
            k,
            direction: "side_right",
            offset: sideOffsetRight,
            index: origIndices[k],
          });
          continue;
        }

        if (absLeft <= bestAbs) {
          if (absCenter <= prevMin || absRight <= prevMin) {
            needsExactOrder = true;
            break;
          }
          if (absLeft < bestAbs) {
            bestSnaps.length = 0;
            bestAbs = absLeft;
            bestBound = bestAbs + POINT_SEARCH_EPS;
          }
          bestSnaps.push({
            k,
            direction: "side_left",
            offset: sideOffsetLeft,
            index: origIndices[k],
          });
        }
      }

      if (needsExactOrder) {
        break;
      }
    }
  } else {
    const gaps = gapIndex.gaps!;
    const startMins = gapIndex.startMins;
    const startSideCoords = gapIndex.startSideCoords;
    const endMaxs = gapIndex.endMaxs;
    const lengths = gapIndex.lengths;

    while (sp > 0) {
      sp--;
      const node = GAP_QUERY_STACK_NODE[sp];
      const segStart = GAP_QUERY_STACK_START[sp];
      const segEnd = GAP_QUERY_STACK_END[sp];

      if (segStart !== segEnd) {
        const mid = (segStart + segEnd) >>> 1;
        const leftNode = node << 1;
        const rightNode = leftNode | 1;

        if (mid + 1 <= hiBlock && maxOverlapEndTree[rightNode] >= minY) {
          GAP_QUERY_STACK_NODE[sp] = rightNode;
          GAP_QUERY_STACK_START[sp] = mid + 1;
          GAP_QUERY_STACK_END[sp] = segEnd;
          sp++;
        }
        if (maxOverlapEndTree[leftNode] >= minY) {
          GAP_QUERY_STACK_NODE[sp] = leftNode;
          GAP_QUERY_STACK_START[sp] = segStart;
          GAP_QUERY_STACK_END[sp] = mid;
          sp++;
        }
        continue;
      }

      const kStart = segStart << GAP_BLOCK_SHIFT;
      const kEnd =
        kStart + GAP_BLOCK_SIZE <= hiEnd ? kStart + GAP_BLOCK_SIZE : hiEnd;

      for (let k = kStart; k < kEnd; k++) {
        if (!(gaps[k].overlap[1] >= minY)) {
          continue;
        }

        const gapLength = lengths[k];
        const gapIsLargerThanSelection = gapLength > selectionWidth;
        const rawCenter = gapIsLargerThanSelection
          ? startSideCoords[k] + gapLength / 2 - centerX
          : Infinity;
        const rawRight = gapLength - (minX - endMaxs[k]);
        const rawLeft = startMins[k] - maxX - gapLength;

        if (
          Math.abs(rawCenter) > bestBound &&
          Math.abs(rawRight) > bestBound &&
          Math.abs(rawLeft) > bestBound
        ) {
          continue;
        }

        let centerOffset = 0;
        let absCenter = Infinity;
        if (gapIsLargerThanSelection && Math.abs(rawCenter) <= prevMinBound) {
          centerOffset = round(rawCenter);
          absCenter = Math.abs(centerOffset);
        }

        let sideOffsetRight = 0;
        let absRight = Infinity;
        if (Math.abs(rawRight) <= prevMinBound) {
          sideOffsetRight = round(rawRight);
          absRight = Math.abs(sideOffsetRight);
        }

        let sideOffsetLeft = 0;
        let absLeft = Infinity;
        if (Math.abs(rawLeft) <= prevMinBound) {
          sideOffsetLeft = round(rawLeft);
          absLeft = Math.abs(sideOffsetLeft);
        }

        if (gapIsLargerThanSelection && absCenter <= bestAbs) {
          if (absRight < absCenter || absLeft < absCenter) {
            needsExactOrder = true;
            break;
          }
          if (absCenter < bestAbs) {
            bestSnaps.length = 0;
            bestAbs = absCenter;
            bestBound = bestAbs + POINT_SEARCH_EPS;
          }
          bestSnaps.push({
            k,
            direction: "center_horizontal",
            offset: centerOffset,
            index: origIndices[k],
          });
          continue;
        }

        if (absRight <= bestAbs) {
          if (absCenter <= prevMin || absLeft < absRight) {
            needsExactOrder = true;
            break;
          }
          if (absRight < bestAbs) {
            bestSnaps.length = 0;
            bestAbs = absRight;
            bestBound = bestAbs + POINT_SEARCH_EPS;
          }
          bestSnaps.push({
            k,
            direction: "side_right",
            offset: sideOffsetRight,
            index: origIndices[k],
          });
          continue;
        }

        if (absLeft <= bestAbs) {
          if (absCenter <= prevMin || absRight <= prevMin) {
            needsExactOrder = true;
            break;
          }
          if (absLeft < bestAbs) {
            bestSnaps.length = 0;
            bestAbs = absLeft;
            bestBound = bestAbs + POINT_SEARCH_EPS;
          }
          bestSnaps.push({
            k,
            direction: "side_left",
            offset: sideOffsetLeft,
            index: origIndices[k],
          });
        }
      }

      if (needsExactOrder) {
        break;
      }
    }
  }

  if (needsExactOrder) {
    const overlapping = collectOverlappingGapPositions(gapIndex, hi, minY, 0);
    overlapping.sort((a, b) => origIndices[a] - origIndices[b]);
    for (let i = 0; i < overlapping.length; i++) {
      evaluateHorizontalGapLinear(
        materializeGap(gapIndex, overlapping[i], 0),
        minX,
        maxX,
        centerX,
        nearestSnapsX,
        minOffset,
      );
    }
    return;
  }

  if (bestSnaps.length === 0) {
    return;
  }

  if (bestAbs < prevMin) {
    nearestSnapsX.length = 0;
    minOffset.x = bestAbs;
  }

  if (bestSnaps.length > 1) {
    bestSnaps.sort((a, b) => a.index - b.index);
  }

  for (let i = 0; i < bestSnaps.length; i++) {
    const entry = bestSnaps[i];
    nearestSnapsX.push({
      type: "gap",
      direction: entry.direction,
      gap: materializeGap(gapIndex, entry.k, 0),
      offset: entry.offset,
    });
  }
};

const collectVerticalGapSnaps = (
  gapIndex: GapIntervalIndex,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  centerY: number,
  nearestSnapsY: Snaps,
  minOffset: Vector2D,
) => {
  const count = gapIndex.count;
  if (count === 0) {
    return;
  }

  const maxOverlapEndTree = gapIndex.maxOverlapEndTree;
  if (!(maxOverlapEndTree[1] >= minX)) {
    return;
  }

  const rankValues = gapIndex.rankValues;
  const rankEndOffsets = gapIndex.rankEndOffsets;
  let hi: number;
  if (rankValues !== null && rankEndOffsets !== null) {
    const r =
      upperBoundFloat64Range(rankValues, 0, rankValues.length, maxX) - 1;
    hi = r < 0 ? -1 : rankEndOffsets[r] - 1;
  } else {
    hi = upperBoundFloat64(gapIndex.overlapStarts, maxX) - 1;
  }
  if (hi < 0) {
    return;
  }

  const origIndices = gapIndex.origIndices;
  const leafOffset = gapIndex.leafOffset;
  const hiBlock = hi >>> GAP_BLOCK_SHIFT;
  const hiEnd = hi + 1;

  const prevMin = minOffset.y;
  const prevMinBound = prevMin + POINT_SEARCH_EPS;
  let bestAbs = prevMin;
  let bestBound = prevMinBound;
  const bestSnaps: {
    k: number;
    direction: "center_vertical" | "side_top" | "side_bottom";
    offset: number;
    index: number;
  }[] = [];
  const selectionHeight = maxY - minY;
  let needsExactOrder = false;

  GAP_QUERY_STACK_NODE[0] = 1;
  GAP_QUERY_STACK_START[0] = 0;
  GAP_QUERY_STACK_END[0] = leafOffset - 1;
  let sp = 1;

  const startGroupIndices = gapIndex.startGroupIndices;
  if (startGroupIndices !== null) {
    const endGroupIndices = gapIndex.endGroupIndices!;
    const gMinY = gapIndex.groupMinY!;
    const gMaxX = gapIndex.groupMaxX!;
    const gMaxY = gapIndex.groupMaxY!;

    while (sp > 0) {
      sp--;
      const node = GAP_QUERY_STACK_NODE[sp];
      const segStart = GAP_QUERY_STACK_START[sp];
      const segEnd = GAP_QUERY_STACK_END[sp];

      if (segStart !== segEnd) {
        const mid = (segStart + segEnd) >>> 1;
        const leftNode = node << 1;
        const rightNode = leftNode | 1;

        if (mid + 1 <= hiBlock && maxOverlapEndTree[rightNode] >= minX) {
          GAP_QUERY_STACK_NODE[sp] = rightNode;
          GAP_QUERY_STACK_START[sp] = mid + 1;
          GAP_QUERY_STACK_END[sp] = segEnd;
          sp++;
        }
        if (maxOverlapEndTree[leftNode] >= minX) {
          GAP_QUERY_STACK_NODE[sp] = leftNode;
          GAP_QUERY_STACK_START[sp] = segStart;
          GAP_QUERY_STACK_END[sp] = mid;
          sp++;
        }
        continue;
      }

      const kStart = segStart << GAP_BLOCK_SHIFT;
      const kEnd =
        kStart + GAP_BLOCK_SIZE <= hiEnd ? kStart + GAP_BLOCK_SIZE : hiEnd;

      for (let k = kStart; k < kEnd; k++) {
        const sIdx = startGroupIndices[k];
        if (!(gMaxX[sIdx] >= minX)) {
          continue;
        }
        const eIdx = endGroupIndices[k];
        if (!(gMaxX[eIdx] >= minX)) {
          continue;
        }

        const sMaxY = gMaxY[sIdx];
        const gapLength = gMinY[eIdx] - sMaxY;
        const gapIsLargerThanSelection = gapLength > selectionHeight;
        const rawCenter = gapIsLargerThanSelection
          ? sMaxY + gapLength / 2 - centerY
          : Infinity;
        const rawTop = gMinY[sIdx] - maxY - gapLength;
        const rawBottom = gapLength - (minY - gMaxY[eIdx]);

        if (
          Math.abs(rawCenter) > bestBound &&
          Math.abs(rawTop) > bestBound &&
          Math.abs(rawBottom) > bestBound
        ) {
          continue;
        }

        let centerOffset = 0;
        let absCenter = Infinity;
        if (gapIsLargerThanSelection && Math.abs(rawCenter) <= prevMinBound) {
          centerOffset = round(rawCenter);
          absCenter = Math.abs(centerOffset);
        }

        let sideOffsetTop = 0;
        let absTop = Infinity;
        if (Math.abs(rawTop) <= prevMinBound) {
          sideOffsetTop = round(rawTop);
          absTop = Math.abs(sideOffsetTop);
        }

        let sideOffsetBottom = 0;
        let absBottom = Infinity;
        if (Math.abs(rawBottom) <= prevMinBound) {
          sideOffsetBottom = round(rawBottom);
          absBottom = Math.abs(sideOffsetBottom);
        }

        if (gapIsLargerThanSelection && absCenter <= bestAbs) {
          if (absTop < absCenter || absBottom < absCenter) {
            needsExactOrder = true;
            break;
          }
          if (absCenter < bestAbs) {
            bestSnaps.length = 0;
            bestAbs = absCenter;
            bestBound = bestAbs + POINT_SEARCH_EPS;
          }
          bestSnaps.push({
            k,
            direction: "center_vertical",
            offset: centerOffset,
            index: origIndices[k],
          });
          continue;
        }

        if (absTop <= bestAbs) {
          if (absCenter <= prevMin || absBottom < absTop) {
            needsExactOrder = true;
            break;
          }
          if (absTop < bestAbs) {
            bestSnaps.length = 0;
            bestAbs = absTop;
            bestBound = bestAbs + POINT_SEARCH_EPS;
          }
          bestSnaps.push({
            k,
            direction: "side_top",
            offset: sideOffsetTop,
            index: origIndices[k],
          });
          continue;
        }

        if (absBottom <= bestAbs) {
          if (absCenter <= prevMin || absTop <= prevMin) {
            needsExactOrder = true;
            break;
          }
          if (absBottom < bestAbs) {
            bestSnaps.length = 0;
            bestAbs = absBottom;
            bestBound = bestAbs + POINT_SEARCH_EPS;
          }
          bestSnaps.push({
            k,
            direction: "side_bottom",
            offset: sideOffsetBottom,
            index: origIndices[k],
          });
        }
      }

      if (needsExactOrder) {
        break;
      }
    }
  } else {
    const gaps = gapIndex.gaps!;
    const startMins = gapIndex.startMins;
    const startSideCoords = gapIndex.startSideCoords;
    const endMaxs = gapIndex.endMaxs;
    const lengths = gapIndex.lengths;

    while (sp > 0) {
      sp--;
      const node = GAP_QUERY_STACK_NODE[sp];
      const segStart = GAP_QUERY_STACK_START[sp];
      const segEnd = GAP_QUERY_STACK_END[sp];

      if (segStart !== segEnd) {
        const mid = (segStart + segEnd) >>> 1;
        const leftNode = node << 1;
        const rightNode = leftNode | 1;

        if (mid + 1 <= hiBlock && maxOverlapEndTree[rightNode] >= minX) {
          GAP_QUERY_STACK_NODE[sp] = rightNode;
          GAP_QUERY_STACK_START[sp] = mid + 1;
          GAP_QUERY_STACK_END[sp] = segEnd;
          sp++;
        }
        if (maxOverlapEndTree[leftNode] >= minX) {
          GAP_QUERY_STACK_NODE[sp] = leftNode;
          GAP_QUERY_STACK_START[sp] = segStart;
          GAP_QUERY_STACK_END[sp] = mid;
          sp++;
        }
        continue;
      }

      const kStart = segStart << GAP_BLOCK_SHIFT;
      const kEnd =
        kStart + GAP_BLOCK_SIZE <= hiEnd ? kStart + GAP_BLOCK_SIZE : hiEnd;

      for (let k = kStart; k < kEnd; k++) {
        if (!(gaps[k].overlap[1] >= minX)) {
          continue;
        }

        const gapLength = lengths[k];
        const gapIsLargerThanSelection = gapLength > selectionHeight;
        const rawCenter = gapIsLargerThanSelection
          ? startSideCoords[k] + gapLength / 2 - centerY
          : Infinity;
        const rawTop = startMins[k] - maxY - gapLength;
        const rawBottom = gapLength - (minY - endMaxs[k]);

        if (
          Math.abs(rawCenter) > bestBound &&
          Math.abs(rawTop) > bestBound &&
          Math.abs(rawBottom) > bestBound
        ) {
          continue;
        }

        let centerOffset = 0;
        let absCenter = Infinity;
        if (gapIsLargerThanSelection && Math.abs(rawCenter) <= prevMinBound) {
          centerOffset = round(rawCenter);
          absCenter = Math.abs(centerOffset);
        }

        let sideOffsetTop = 0;
        let absTop = Infinity;
        if (Math.abs(rawTop) <= prevMinBound) {
          sideOffsetTop = round(rawTop);
          absTop = Math.abs(sideOffsetTop);
        }

        let sideOffsetBottom = 0;
        let absBottom = Infinity;
        if (Math.abs(rawBottom) <= prevMinBound) {
          sideOffsetBottom = round(rawBottom);
          absBottom = Math.abs(sideOffsetBottom);
        }

        if (gapIsLargerThanSelection && absCenter <= bestAbs) {
          if (absTop < absCenter || absBottom < absCenter) {
            needsExactOrder = true;
            break;
          }
          if (absCenter < bestAbs) {
            bestSnaps.length = 0;
            bestAbs = absCenter;
            bestBound = bestAbs + POINT_SEARCH_EPS;
          }
          bestSnaps.push({
            k,
            direction: "center_vertical",
            offset: centerOffset,
            index: origIndices[k],
          });
          continue;
        }

        if (absTop <= bestAbs) {
          if (absCenter <= prevMin || absBottom < absTop) {
            needsExactOrder = true;
            break;
          }
          if (absTop < bestAbs) {
            bestSnaps.length = 0;
            bestAbs = absTop;
            bestBound = bestAbs + POINT_SEARCH_EPS;
          }
          bestSnaps.push({
            k,
            direction: "side_top",
            offset: sideOffsetTop,
            index: origIndices[k],
          });
          continue;
        }

        if (absBottom <= bestAbs) {
          if (absCenter <= prevMin || absTop <= prevMin) {
            needsExactOrder = true;
            break;
          }
          if (absBottom < bestAbs) {
            bestSnaps.length = 0;
            bestAbs = absBottom;
            bestBound = bestAbs + POINT_SEARCH_EPS;
          }
          bestSnaps.push({
            k,
            direction: "side_bottom",
            offset: sideOffsetBottom,
            index: origIndices[k],
          });
        }
      }

      if (needsExactOrder) {
        break;
      }
    }
  }

  if (needsExactOrder) {
    const overlapping = collectOverlappingGapPositions(gapIndex, hi, minX, 1);
    overlapping.sort((a, b) => origIndices[a] - origIndices[b]);
    for (let i = 0; i < overlapping.length; i++) {
      evaluateVerticalGapLinear(
        materializeGap(gapIndex, overlapping[i], 1),
        minY,
        maxY,
        centerY,
        nearestSnapsY,
        minOffset,
      );
    }
    return;
  }

  if (bestSnaps.length === 0) {
    return;
  }

  if (bestAbs < prevMin) {
    nearestSnapsY.length = 0;
    minOffset.y = bestAbs;
  }

  if (bestSnaps.length > 1) {
    bestSnaps.sort((a, b) => a.index - b.index);
  }

  for (let i = 0; i < bestSnaps.length; i++) {
    const entry = bestSnaps[i];
    nearestSnapsY.push({
      type: "gap",
      direction: entry.direction,
      gap: materializeGap(gapIndex, entry.k, 1),
      offset: entry.offset,
    });
  }
};

const getGapSnaps = (
  selectedElements: readonly NonDeletedExcalidrawElement[],
  dragOffset: Vector2D,
  app: AppClassProperties,
  event: KeyboardModifiersObject,
  nearestSnapsX: Snaps,
  nearestSnapsY: Snaps,
  minOffset: Vector2D,
  baseBounds: Bounds,
) => {
  if (!isSnappingEnabled({ app, event, selectedElements })) {
    return [];
  }

  if (selectedElements.length === 0) {
    return [];
  }

  const horizontalGapIndex = SnapCache.getHorizontalGapIndex();
  const verticalGapIndex = SnapCache.getVerticalGapIndex();

  if (horizontalGapIndex && verticalGapIndex) {
    const minX = round(baseBounds[0] + dragOffset.x);
    const minY = round(baseBounds[1] + dragOffset.y);
    const maxX = round(baseBounds[2] + dragOffset.x);
    const maxY = round(baseBounds[3] + dragOffset.y);
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;

    collectHorizontalGapSnaps(
      horizontalGapIndex,
      minX,
      minY,
      maxX,
      maxY,
      centerX,
      nearestSnapsX,
      minOffset,
    );

    collectVerticalGapSnaps(
      verticalGapIndex,
      minX,
      minY,
      maxX,
      maxY,
      centerY,
      nearestSnapsY,
      minOffset,
    );
  }
};

export const getReferenceSnapPoints = (
  elements: readonly NonDeletedExcalidrawElement[],
  selectedElements: readonly NonDeletedExcalidrawElement[],
  appState: AppState,
  elementsMap: ElementsMap,
) => {
  const referenceGroups = getReferenceGroups(
    elements,
    selectedElements,
    appState,
    elementsMap,
  );
  return computeReferenceSnapPointsFromGroups(referenceGroups, elementsMap);
};

const collectAxisPointSnaps = (
  selectionSnapPoints: readonly GlobalPoint[],
  sortedReferencePoints: SortedAxisPoints,
  axis: 0 | 1,
  nearestSnaps: Snaps,
  minOffset: Vector2D,
) => {
  const { coords, points, otherCoords, origIndices } = sortedReferencePoints;
  const refLen = coords.length;
  if (refLen === 0) {
    return;
  }

  const matchPositions: number[] = [];
  const matchOffsets: number[] = [];

  for (let pIdx = 0; pIdx < selectionSnapPoints.length; pIdx++) {
    const thisSnapPoint = selectionSnapPoints[pIdx];
    const thisCoord = thisSnapPoint[axis];
    if (!Number.isFinite(thisCoord)) {
      continue;
    }

    const prevMin = axis === 0 ? minOffset.x : minOffset.y;
    let bestAbs = prevMin;
    matchPositions.length = 0;
    matchOffsets.length = 0;

    const mid = lowerBoundFloat64(coords, thisCoord);

    // Scan right: coords[i] >= thisCoord
    for (let i = mid; i < refLen; i++) {
      const rawDiff = coords[i] - thisCoord;
      if (!(rawDiff <= bestAbs + POINT_SEARCH_EPS)) {
        break;
      }
      const offset = round(rawDiff);
      const absOffset = Math.abs(offset);
      if (absOffset <= bestAbs) {
        if (absOffset < bestAbs) {
          matchPositions.length = 0;
          matchOffsets.length = 0;
          bestAbs = absOffset;
        }
        matchPositions.push(i);
        matchOffsets.push(offset);
      }
    }

    // Scan left: coords[i] < thisCoord
    for (let i = mid - 1; i >= 0; i--) {
      const rawDiff = coords[i] - thisCoord;
      if (!(-rawDiff <= bestAbs + POINT_SEARCH_EPS)) {
        break;
      }
      const offset = round(rawDiff);
      const absOffset = Math.abs(offset);
      if (absOffset <= bestAbs) {
        if (absOffset < bestAbs) {
          matchPositions.length = 0;
          matchOffsets.length = 0;
          bestAbs = absOffset;
        }
        matchPositions.push(i);
        matchOffsets.push(offset);
      }
    }

    if (matchPositions.length === 0) {
      continue;
    }

    if (bestAbs < prevMin) {
      nearestSnaps.length = 0;
      if (axis === 0) {
        minOffset.x = bestAbs;
      } else {
        minOffset.y = bestAbs;
      }
    }

    if (matchPositions.length === 1) {
      const pos = matchPositions[0];
      const refPoint =
        points !== null
          ? points[pos]
          : axis === 0
          ? pointFrom<GlobalPoint>(coords[pos], otherCoords![pos])
          : pointFrom<GlobalPoint>(otherCoords![pos], coords[pos]);
      nearestSnaps.push({
        type: "point",
        points: [thisSnapPoint, refPoint],
        offset: matchOffsets[0],
      });
    } else {
      const order = new Array<number>(matchPositions.length);
      for (let i = 0; i < matchPositions.length; i++) {
        order[i] = i;
      }
      order.sort(
        (a, b) =>
          origIndices[matchPositions[a]] - origIndices[matchPositions[b]],
      );
      for (let i = 0; i < order.length; i++) {
        const idx = order[i];
        const pos = matchPositions[idx];
        const refPoint =
          points !== null
            ? points[pos]
            : axis === 0
            ? pointFrom<GlobalPoint>(coords[pos], otherCoords![pos])
            : pointFrom<GlobalPoint>(otherCoords![pos], coords[pos]);
        nearestSnaps.push({
          type: "point",
          points: [thisSnapPoint, refPoint],
          offset: matchOffsets[idx],
        });
      }
    }
  }
};

const getPointSnaps = (
  selectedElements: readonly NonDeletedExcalidrawElement[],
  selectionSnapPoints: GlobalPoint[],
  app: AppClassProperties,
  event: KeyboardModifiersObject,
  nearestSnapsX: Snaps,
  nearestSnapsY: Snaps,
  minOffset: Vector2D,
) => {
  if (
    !isSnappingEnabled({ app, event, selectedElements }) ||
    (selectedElements.length === 0 && selectionSnapPoints.length === 0)
  ) {
    return [];
  }

  const sortedPointsByX = SnapCache.getSortedPointsByX();
  const sortedPointsByY = SnapCache.getSortedPointsByY();

  if (sortedPointsByX && sortedPointsByY) {
    collectAxisPointSnaps(
      selectionSnapPoints,
      sortedPointsByX,
      0,
      nearestSnapsX,
      minOffset,
    );
    collectAxisPointSnaps(
      selectionSnapPoints,
      sortedPointsByY,
      1,
      nearestSnapsY,
      minOffset,
    );
  }
};

type SnapDragBaseBoundsCacheEntry = {
  sceneNonce: number;
  selectedElements: readonly NonDeletedExcalidrawElement[];
  baseBounds: Bounds;
};

const snapDragBaseBoundsCache = new WeakMap<
  ElementsMap,
  SnapDragBaseBoundsCacheEntry
>();

export const snapDraggedElements = (
  elements: readonly ExcalidrawElement[],
  dragOffset: Vector2D,
  app: AppClassProperties,
  event: KeyboardModifiersObject,
  elementsMap: ElementsMap,
) => {
  const appState = app.state;
  const hasNoInPlaceDeleted =
    !app.scene ||
    typeof app.scene.hasInPlaceIsDeleted !== "function" ||
    !app.scene.hasInPlaceIsDeleted();
  const selectedElements =
    app.scene &&
    hasNoInPlaceDeleted &&
    elements === app.scene.getNonDeletedElements()
      ? app.scene.getSelectedElements(appState)
      : getSelectedElements(elements, appState);
  if (
    !isSnappingEnabled({ app, event, selectedElements }) ||
    selectedElements.length === 0
  ) {
    return {
      snapOffset: {
        x: 0,
        y: 0,
      },
      snapLines: [],
    };
  }
  dragOffset.x = round(dragOffset.x);
  dragOffset.y = round(dragOffset.y);

  const sortedPointsByX = SnapCache.getSortedPointsByX();
  const sortedPointsByY = SnapCache.getSortedPointsByY();
  const horizontalGapIndex = SnapCache.getHorizontalGapIndex();
  const verticalGapIndex = SnapCache.getVerticalGapIndex();
  const hasPointRefs = Boolean(
    sortedPointsByX &&
      sortedPointsByY &&
      (sortedPointsByX.coords.length > 0 || sortedPointsByY.coords.length > 0),
  );
  const hasGapRefs = Boolean(
    horizontalGapIndex &&
      verticalGapIndex &&
      (horizontalGapIndex.count > 0 || verticalGapIndex.count > 0),
  );
  if (!hasPointRefs && !hasGapRefs) {
    return {
      snapOffset: {
        x: 0,
        y: 0,
      },
      snapLines: [],
    };
  }

  const nearestSnapsX: Snaps = [];
  const nearestSnapsY: Snaps = [];
  const snapDistance = getSnapDistance(appState.zoom.value);
  const minOffset = {
    x: snapDistance,
    y: snapDistance,
  };

  let baseBounds: Bounds;
  const canCacheBaseBounds =
    selectedElements.length > 1 &&
    Boolean(app.scene) &&
    hasNoInPlaceDeleted &&
    elementsMap === app.scene.getNonDeletedElementsMap() &&
    typeof app.scene.isCachedSelectedElements === "function" &&
    app.scene.isCachedSelectedElements(selectedElements);
  const sceneNonce =
    canCacheBaseBounds && typeof app.scene.getSceneNonce === "function"
      ? app.scene.getSceneNonce()
      : undefined;
  if (sceneNonce !== undefined) {
    const cached = snapDragBaseBoundsCache.get(elementsMap);
    if (
      cached !== undefined &&
      cached.sceneNonce === sceneNonce &&
      cached.selectedElements === selectedElements
    ) {
      baseBounds = cached.baseBounds;
    } else {
      baseBounds = getCommonBounds(selectedElements, elementsMap);
      snapDragBaseBoundsCache.set(elementsMap, {
        sceneNonce,
        selectedElements,
        baseBounds,
      });
    }
  } else {
    baseBounds = getCommonBounds(selectedElements, elementsMap);
  }

  // get the nearest horizontal and vertical point and gap snaps
  if (hasPointRefs) {
    const selectionPoints = getElementsCorners(selectedElements, elementsMap, {
      dragOffset,
      baseBounds,
    });
    getPointSnaps(
      selectedElements,
      selectionPoints,
      app,
      event,
      nearestSnapsX,
      nearestSnapsY,
      minOffset,
    );
  }

  if (hasGapRefs) {
    getGapSnaps(
      selectedElements,
      dragOffset,
      app,
      event,
      nearestSnapsX,
      nearestSnapsY,
      minOffset,
      baseBounds,
    );
  }

  if (nearestSnapsX.length === 0 && nearestSnapsY.length === 0) {
    return {
      snapOffset: {
        x: 0,
        y: 0,
      },
      snapLines: [],
    };
  }

  // using the nearest snaps to figure out how
  // much the elements need to be offset to be snapped
  // to some reference elements
  const snapOffset = {
    x: nearestSnapsX[0]?.offset ?? 0,
    y: nearestSnapsY[0]?.offset ?? 0,
  };

  // once the elements are snapped
  // and moved to the snapped position
  // we want to use the element's snapped position
  // to update nearest snaps so that we can create
  // point and gap snap lines correctly without any shifting

  minOffset.x = 0;
  minOffset.y = 0;
  const newDragOffset = {
    x: round(dragOffset.x + snapOffset.x),
    y: round(dragOffset.y + snapOffset.y),
  };

  const sameDragX =
    snapDistance >= 0 && snapOffset.x === 0 && newDragOffset.x === dragOffset.x;
  const sameDragY =
    snapDistance >= 0 && snapOffset.y === 0 && newDragOffset.y === dragOffset.y;
  const hasPass1ZeroPointX =
    sameDragX && nearestSnapsX.length > 0 && nearestSnapsX[0].type === "point";
  const hasPass1ZeroPointY =
    sameDragY && nearestSnapsY.length > 0 && nearestSnapsY[0].type === "point";
  const knownEmptyPointX = sameDragX && !hasPass1ZeroPointX;
  const knownEmptyPointY = sameDragY && !hasPass1ZeroPointY;

  if (sameDragX && sameDragY) {
    if (hasPass1ZeroPointX) {
      let pointLenX = 0;
      while (
        pointLenX < nearestSnapsX.length &&
        nearestSnapsX[pointLenX].type === "point"
      ) {
        pointLenX++;
      }
      nearestSnapsX.length = pointLenX;
    } else {
      nearestSnapsX.length = 0;
    }

    if (hasPass1ZeroPointY) {
      let pointLenY = 0;
      while (
        pointLenY < nearestSnapsY.length &&
        nearestSnapsY[pointLenY].type === "point"
      ) {
        pointLenY++;
      }
      nearestSnapsY.length = pointLenY;
    } else {
      nearestSnapsY.length = 0;
    }
  } else {
    nearestSnapsX.length = 0;
    nearestSnapsY.length = 0;

    const isRotatedSingle =
      selectedElements.length === 1 && selectedElements[0].angle !== 0;
    const skipPointX = !isRotatedSingle && knownEmptyPointX;
    const skipPointY = !isRotatedSingle && knownEmptyPointY;

    if (
      hasPointRefs &&
      sortedPointsByX &&
      sortedPointsByY &&
      (!skipPointX || !skipPointY)
    ) {
      const newSelectionPoints = getElementsCorners(
        selectedElements,
        elementsMap,
        {
          dragOffset: newDragOffset,
          baseBounds,
        },
      );
      if (!skipPointX) {
        collectAxisPointSnaps(
          newSelectionPoints,
          sortedPointsByX,
          0,
          nearestSnapsX,
          minOffset,
        );
      }
      if (!skipPointY) {
        collectAxisPointSnaps(
          newSelectionPoints,
          sortedPointsByY,
          1,
          nearestSnapsY,
          minOffset,
        );
      }
    }
  }

  if (hasGapRefs) {
    getGapSnaps(
      selectedElements,
      newDragOffset,
      app,
      event,
      nearestSnapsX,
      nearestSnapsY,
      minOffset,
      baseBounds,
    );
  }

  const pointSnapLines = createPointSnapLines(nearestSnapsX, nearestSnapsY);

  const gapSnaps: GapSnap[] = [];
  for (let i = 0; i < nearestSnapsX.length; i++) {
    const snap = nearestSnapsX[i];
    if (snap.type === "gap") {
      gapSnaps.push(snap);
    }
  }
  for (let i = 0; i < nearestSnapsY.length; i++) {
    const snap = nearestSnapsY[i];
    if (snap.type === "gap") {
      gapSnaps.push(snap);
    }
  }

  const gapSnapLines = createGapSnapLines(newDragOffset, gapSnaps, baseBounds);

  return {
    snapOffset,
    snapLines: [...pointSnapLines, ...gapSnapLines],
  };
};

const buildDedupedAxisPoints = (
  fixedCoord: number,
  coords: number[],
  fixedIsX: boolean,
): GlobalPoint[] => {
  coords.sort((a, b) => a - b);
  const len = coords.length;
  let hasNaN = false;
  for (let i = 0; i < len; i++) {
    if (Number.isNaN(coords[i])) {
      hasNaN = true;
      break;
    }
  }

  const result: GlobalPoint[] = [];
  if (!hasNaN) {
    let prev = NaN;
    for (let i = 0; i < len; i++) {
      const c = coords[i];
      if (i > 0 && c === prev) {
        continue;
      }
      prev = c;
      result.push(
        fixedIsX
          ? pointFrom<GlobalPoint>(fixedCoord, c)
          : pointFrom<GlobalPoint>(c, fixedCoord),
      );
    }
    return result;
  }

  const seen = new Set<number>();
  for (let i = 0; i < len; i++) {
    const c = coords[i];
    if (!seen.has(c)) {
      seen.add(c);
      result.push(
        fixedIsX
          ? pointFrom<GlobalPoint>(fixedCoord, c)
          : pointFrom<GlobalPoint>(c, fixedCoord),
      );
    }
  }
  return result;
};

const createPointSnapLines = (
  nearestSnapsX: Snaps,
  nearestSnapsY: Snaps,
): PointSnapLine[] => {
  const snapsX: { [key: string]: number[] } = {};
  const snapsY: { [key: string]: number[] } = {};

  for (let i = 0; i < nearestSnapsX.length; i++) {
    const snap = nearestSnapsX[i];
    if (snap.type === "point") {
      // key = thisPoint.x
      const key = round(snap.points[0][0]);
      let ys = snapsX[key];
      if (!ys) {
        ys = [];
        snapsX[key] = ys;
      }
      const pts = snap.points;
      for (let j = 0; j < pts.length; j++) {
        ys.push(round(pts[j][1]));
      }
    }
  }

  for (let i = 0; i < nearestSnapsY.length; i++) {
    const snap = nearestSnapsY[i];
    if (snap.type === "point") {
      // key = thisPoint.y
      const key = round(snap.points[0][1]);
      let xs = snapsY[key];
      if (!xs) {
        xs = [];
        snapsY[key] = xs;
      }
      const pts = snap.points;
      for (let j = 0; j < pts.length; j++) {
        xs.push(round(pts[j][0]));
      }
    }
  }

  const lines: PointSnapLine[] = [];
  const entriesX = Object.entries(snapsX);
  for (let i = 0; i < entriesX.length; i++) {
    const [key, ys] = entriesX[i];
    lines.push({
      type: "points",
      points: buildDedupedAxisPoints(Number(key), ys, true),
    });
  }
  const entriesY = Object.entries(snapsY);
  for (let i = 0; i < entriesY.length; i++) {
    const [key, xs] = entriesY[i];
    lines.push({
      type: "points",
      points: buildDedupedAxisPoints(Number(key), xs, false),
    });
  }

  return lines;
};

const createGapSnapLines = (
  dragOffset: Vector2D,
  gapSnaps: GapSnap[],
  baseBounds: Bounds,
): GapSnapLine[] => {
  if (gapSnaps.length === 0) {
    return [];
  }

  const minX = baseBounds[0] + dragOffset.x;
  const minY = baseBounds[1] + dragOffset.y;
  const maxX = baseBounds[2] + dragOffset.x;
  const maxY = baseBounds[3] + dragOffset.y;

  const rMinX = round(minX);
  const rMinY = round(minY);
  const rMaxX = round(maxX);
  const rMaxY = round(maxY);

  const seen = new Set<string>();
  const result: GapSnapLine[] = [];

  const pushUniqueGapLine = (
    direction: "horizontal" | "vertical",
    rx0: number,
    ry0: number,
    rx1: number,
    ry1: number,
  ) => {
    const key = `${rx0},${ry0},${rx1},${ry1}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.push({
        type: "gap",
        direction,
        points: [pointFrom(rx0, ry0), pointFrom(rx1, ry1)],
      });
    }
  };

  for (let i = 0; i < gapSnaps.length; i++) {
    const gapSnap = gapSnaps[i];
    const gap = gapSnap.gap;
    const overlap = gap.overlap;
    const startBounds = gap.startBounds;
    const endBounds = gap.endBounds;

    switch (gapSnap.direction) {
      case "center_horizontal": {
        const rangeStart = Math.max(minY, overlap[0]);
        const rangeEnd = Math.min(maxY, overlap[1]);
        if (rangeStart <= rangeEnd) {
          const rGapLineY = round((rangeStart + rangeEnd) / 2);
          pushUniqueGapLine(
            "horizontal",
            round(gap.startSide[0][0]),
            rGapLineY,
            rMinX,
            rGapLineY,
          );
          pushUniqueGapLine(
            "horizontal",
            rMaxX,
            rGapLineY,
            round(gap.endSide[0][0]),
            rGapLineY,
          );
        }
        break;
      }
      case "center_vertical": {
        const rangeStart = Math.max(minX, overlap[0]);
        const rangeEnd = Math.min(maxX, overlap[1]);
        if (rangeStart <= rangeEnd) {
          const rGapLineX = round((rangeStart + rangeEnd) / 2);
          pushUniqueGapLine(
            "vertical",
            rGapLineX,
            round(gap.startSide[0][1]),
            rGapLineX,
            rMinY,
          );
          pushUniqueGapLine(
            "vertical",
            rGapLineX,
            rMaxY,
            rGapLineX,
            round(gap.endSide[0][1]),
          );
        }
        break;
      }
      case "side_right": {
        const rangeStart = Math.max(minY, overlap[0]);
        const rangeEnd = Math.min(maxY, overlap[1]);
        if (rangeStart <= rangeEnd) {
          const rGapLineY = round((rangeStart + rangeEnd) / 2);
          pushUniqueGapLine(
            "horizontal",
            round(startBounds[2]),
            rGapLineY,
            round(endBounds[0]),
            rGapLineY,
          );
          pushUniqueGapLine(
            "horizontal",
            round(endBounds[2]),
            rGapLineY,
            rMinX,
            rGapLineY,
          );
        }
        break;
      }
      case "side_left": {
        const rangeStart = Math.max(minY, overlap[0]);
        const rangeEnd = Math.min(maxY, overlap[1]);
        if (rangeStart <= rangeEnd) {
          const rGapLineY = round((rangeStart + rangeEnd) / 2);
          pushUniqueGapLine(
            "horizontal",
            rMaxX,
            rGapLineY,
            round(startBounds[0]),
            rGapLineY,
          );
          pushUniqueGapLine(
            "horizontal",
            round(startBounds[2]),
            rGapLineY,
            round(endBounds[0]),
            rGapLineY,
          );
        }
        break;
      }
      case "side_top": {
        const rangeStart = Math.max(minX, overlap[0]);
        const rangeEnd = Math.min(maxX, overlap[1]);
        if (rangeStart <= rangeEnd) {
          const rGapLineX = round((rangeStart + rangeEnd) / 2);
          pushUniqueGapLine(
            "vertical",
            rGapLineX,
            rMaxY,
            rGapLineX,
            round(startBounds[1]),
          );
          pushUniqueGapLine(
            "vertical",
            rGapLineX,
            round(startBounds[3]),
            rGapLineX,
            round(endBounds[1]),
          );
        }
        break;
      }
      case "side_bottom": {
        const rangeStart = Math.max(minX, overlap[0]);
        const rangeEnd = Math.min(maxX, overlap[1]);
        if (rangeStart <= rangeEnd) {
          const rGapLineX = round((rangeStart + rangeEnd) / 2);
          pushUniqueGapLine(
            "vertical",
            rGapLineX,
            round(startBounds[3]),
            rGapLineX,
            round(endBounds[1]),
          );
          pushUniqueGapLine(
            "vertical",
            rGapLineX,
            round(endBounds[3]),
            rGapLineX,
            rMinY,
          );
        }
        break;
      }
    }
  }

  return result;
};

export const snapResizingElements = (
  // use the latest elements to create snap lines
  selectedElements: readonly NonDeletedExcalidrawElement[],
  // while using the original elements to appy dragOffset to calculate snaps
  selectedOriginalElements: readonly NonDeletedExcalidrawElement[],
  app: AppClassProperties,
  event: KeyboardModifiersObject,
  dragOffset: Vector2D,
  transformHandle: MaybeTransformHandleType,
) => {
  if (
    !isSnappingEnabled({ event, selectedElements, app }) ||
    selectedElements.length === 0 ||
    (selectedElements.length === 1 &&
      !areRoughlyEqual(selectedElements[0].angle, 0))
  ) {
    return {
      snapOffset: { x: 0, y: 0 },
      snapLines: [],
    };
  }

  let [minX, minY, maxX, maxY] = getCommonBounds(selectedOriginalElements);

  if (transformHandle) {
    if (transformHandle.includes("e")) {
      maxX += dragOffset.x;
    } else if (transformHandle.includes("w")) {
      minX += dragOffset.x;
    }

    if (transformHandle.includes("n")) {
      minY += dragOffset.y;
    } else if (transformHandle.includes("s")) {
      maxY += dragOffset.y;
    }
  }

  const selectionSnapPoints: GlobalPoint[] = [];

  if (transformHandle) {
    switch (transformHandle) {
      case "e": {
        selectionSnapPoints.push(pointFrom(maxX, minY), pointFrom(maxX, maxY));
        break;
      }
      case "w": {
        selectionSnapPoints.push(pointFrom(minX, minY), pointFrom(minX, maxY));
        break;
      }
      case "n": {
        selectionSnapPoints.push(pointFrom(minX, minY), pointFrom(maxX, minY));
        break;
      }
      case "s": {
        selectionSnapPoints.push(pointFrom(minX, maxY), pointFrom(maxX, maxY));
        break;
      }
      case "ne": {
        selectionSnapPoints.push(pointFrom(maxX, minY));
        break;
      }
      case "nw": {
        selectionSnapPoints.push(pointFrom(minX, minY));
        break;
      }
      case "se": {
        selectionSnapPoints.push(pointFrom(maxX, maxY));
        break;
      }
      case "sw": {
        selectionSnapPoints.push(pointFrom(minX, maxY));
        break;
      }
    }
  }

  const snapDistance = getSnapDistance(app.state.zoom.value);

  const minOffset = {
    x: snapDistance,
    y: snapDistance,
  };

  const nearestSnapsX: Snaps = [];
  const nearestSnapsY: Snaps = [];

  getPointSnaps(
    selectedOriginalElements,
    selectionSnapPoints,
    app,
    event,
    nearestSnapsX,
    nearestSnapsY,
    minOffset,
  );

  const snapOffset = {
    x: nearestSnapsX[0]?.offset ?? 0,
    y: nearestSnapsY[0]?.offset ?? 0,
  };

  // again, once snap offset is calculated
  // reset to recompute for creating snap lines to be rendered
  minOffset.x = 0;
  minOffset.y = 0;
  nearestSnapsX.length = 0;
  nearestSnapsY.length = 0;

  const [x1, y1, x2, y2] = getCommonBounds(selectedElements).map((bound) =>
    round(bound),
  );

  const corners: GlobalPoint[] = [
    pointFrom(x1, y1),
    pointFrom(x1, y2),
    pointFrom(x2, y1),
    pointFrom(x2, y2),
  ];

  getPointSnaps(
    selectedElements,
    corners,
    app,
    event,
    nearestSnapsX,
    nearestSnapsY,
    minOffset,
  );

  const pointSnapLines = createPointSnapLines(nearestSnapsX, nearestSnapsY);

  return {
    snapOffset,
    snapLines: pointSnapLines,
  };
};

export const snapNewElement = (
  newElement: NonDeletedExcalidrawElement,
  app: AppClassProperties,
  event: KeyboardModifiersObject,
  origin: Vector2D,
  dragOffset: Vector2D,
  elementsMap: ElementsMap,
) => {
  if (!isSnappingEnabled({ event, selectedElements: [newElement], app })) {
    return {
      snapOffset: { x: 0, y: 0 },
      snapLines: [],
    };
  }

  const selectionSnapPoints: GlobalPoint[] = [
    pointFrom(origin.x + dragOffset.x, origin.y + dragOffset.y),
  ];

  const snapDistance = getSnapDistance(app.state.zoom.value);

  const minOffset = {
    x: snapDistance,
    y: snapDistance,
  };

  const nearestSnapsX: Snaps = [];
  const nearestSnapsY: Snaps = [];

  getPointSnaps(
    [newElement],
    selectionSnapPoints,
    app,
    event,
    nearestSnapsX,
    nearestSnapsY,
    minOffset,
  );

  const snapOffset = {
    x: nearestSnapsX[0]?.offset ?? 0,
    y: nearestSnapsY[0]?.offset ?? 0,
  };

  minOffset.x = 0;
  minOffset.y = 0;
  nearestSnapsX.length = 0;
  nearestSnapsY.length = 0;

  const corners = getElementsCorners([newElement], elementsMap, {
    boundingBoxCorners: true,
    omitCenter: true,
  });

  getPointSnaps(
    [newElement],
    corners,
    app,
    event,
    nearestSnapsX,
    nearestSnapsY,
    minOffset,
  );

  const pointSnapLines = createPointSnapLines(nearestSnapsX, nearestSnapsY);

  return {
    snapOffset,
    snapLines: pointSnapLines,
  };
};

export const getSnapLinesAtPointer = (
  elements: readonly NonDeletedExcalidrawElement[],
  app: AppClassProperties,
  pointer: Vector2D,
  event: KeyboardModifiersObject,
  elementsMap: ElementsMap,
) => {
  if (!isSnappingEnabled({ event, selectedElements: [], app })) {
    return {
      originOffset: { x: 0, y: 0 },
      snapLines: [],
    };
  }

  const referenceElements = getVisibleAndNonSelectedElements(
    elements,
    [],
    app.state,
    elementsMap,
  );

  const snapDistance = getSnapDistance(app.state.zoom.value);

  const minOffset = {
    x: snapDistance,
    y: snapDistance,
  };

  const horizontalSnapLines: PointerSnapLine[] = [];
  const verticalSnapLines: PointerSnapLine[] = [];

  for (const referenceElement of referenceElements) {
    const corners = getElementsCorners([referenceElement], elementsMap);

    for (const corner of corners) {
      const offsetX = corner[0] - pointer.x;

      if (Math.abs(offsetX) <= Math.abs(minOffset.x)) {
        if (Math.abs(offsetX) < Math.abs(minOffset.x)) {
          verticalSnapLines.length = 0;
        }

        verticalSnapLines.push({
          type: "pointer",
          points: [corner, pointFrom(corner[0], pointer.y)],
          direction: "vertical",
        });

        minOffset.x = offsetX;
      }

      const offsetY = corner[1] - pointer.y;

      if (Math.abs(offsetY) <= Math.abs(minOffset.y)) {
        if (Math.abs(offsetY) < Math.abs(minOffset.y)) {
          horizontalSnapLines.length = 0;
        }

        horizontalSnapLines.push({
          type: "pointer",
          points: [corner, pointFrom(pointer.x, corner[1])],
          direction: "horizontal",
        });

        minOffset.y = offsetY;
      }
    }
  }

  return {
    originOffset: {
      x:
        verticalSnapLines.length > 0
          ? verticalSnapLines[0].points[0][0] - pointer.x
          : 0,
      y:
        horizontalSnapLines.length > 0
          ? horizontalSnapLines[0].points[0][1] - pointer.y
          : 0,
    },
    snapLines: [...verticalSnapLines, ...horizontalSnapLines],
  };
};

export const isActiveToolNonLinearSnappable = (
  activeToolType: AppState["activeTool"]["type"],
) => {
  return (
    activeToolType === TOOL_TYPE.rectangle ||
    activeToolType === TOOL_TYPE.ellipse ||
    activeToolType === TOOL_TYPE.diamond ||
    activeToolType === TOOL_TYPE.frame ||
    activeToolType === TOOL_TYPE.magicframe ||
    activeToolType === TOOL_TYPE.image ||
    activeToolType === TOOL_TYPE.text
  );
};
