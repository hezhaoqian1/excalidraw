import React from "react";
import { vi } from "vitest";

import {
  ARROW_TYPE,
  DEFAULT_FONT_FAMILY,
  DEFAULT_ZOOM,
  KEYS,
  LINE_CONFIRM_THRESHOLD,
  MINIMUM_ARROW_SIZE,
  ROUNDNESS,
  arrayToMap,
  getSizeFromPoints,
} from "@excalidraw/common";
import {
  CaptureUpdateAction,
  ElementsDelta,
  LinearElementEditor,
  Scene,
  ShapeCache,
  Store,
  bindBindingElement,
  computeContainerDimensionForBoundText,
  dragSelectedElements,
  getBoundTextElement,
  getCommonBounds,
  getNextSingleWidthAndHeightFromPointer,
  getTextElementWithAccuratePosition,
  getTransformHandlesFromCoords,
  isArrowElement,
  isBindableElement,
  isBoundToContainer,
  isElbowArrow,
  isLinearElement,
  isTextElement,
  mutateElement,
  newArrowElement,
  newElement,
  newElementWith,
  newLinearElement,
  newTextElement,
  redrawTextBoundingBox,
  resizeMultipleElements,
  resizeSingleElement,
  syncInvalidIndices,
  unbindBindingElement,
  updateBoundArrow,
  updateBoundElements,
  updateElbowArrowPoints,
  validateFractionalIndices,
} from "@excalidraw/element";
import { pointFrom } from "@excalidraw/math";

import type { Mutable } from "@excalidraw/common/utility-types";
import type { ApplyToOptions, StoreDelta } from "@excalidraw/element";
import type {
  BindMode,
  BoundElement,
  ElementsMap,
  ExcalidrawArrowElement,
  ExcalidrawBindableElement,
  ExcalidrawElbowArrowElement,
  ExcalidrawElement,
  ExcalidrawLineElement,
  ExcalidrawRectangleElement,
  ExcalidrawTextElement,
  ExcalidrawTextElementWithContainer,
  FixedPointBinding,
  FixedSegment,
  FontFamilyValues,
  FractionalIndex,
  NonDeleted,
  NonDeletedExcalidrawElement,
  Ordered,
  SceneElementsMap,
} from "@excalidraw/element/types";
import type { LocalPoint, Radians } from "@excalidraw/math";

import { Excalidraw } from "../../index";
import { actionDeleteSelected } from "../../actions/actionDeleteSelected";
import {
  createRedoAction,
  createUndoAction,
} from "../../actions/actionHistory";
import {
  actionChangeArrowType,
  actionChangeStrokeColor,
  actionIncreaseFontSize,
} from "../../actions/actionProperties";
import { getDefaultAppState } from "../../appState";
import { serializeAsJSON } from "../../data/json";
import {
  reconcileElements,
  type RemoteExcalidrawElement,
} from "../../data/reconcile";
import { restoreAppState, restoreElements } from "../../data/restore";
import { History, HistoryDelta } from "../../history";
import { API } from "../helpers/api";
import { Keyboard, Pointer, UI } from "../helpers/ui";
import { getTextEditor, updateTextEditor } from "../queries/dom";
import {
  GlobalTestState,
  act,
  fireEvent,
  mockBoundingClientRect,
  render,
  restoreOriginalGetBoundingClientRect,
  waitFor,
} from "../test-utils";

import type { ActionResult } from "../../actions/types";
import type App from "../../components/App";
import type { ImportedDataState } from "../../data/types";
import type {
  AppClassProperties,
  AppState,
  NormalizedZoomValue,
  PointerDownState,
} from "../../types";

// -----------------------------------------------------------------------------
// Deterministic PRNG & Utility Helpers
// -----------------------------------------------------------------------------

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

const randInt = (
  rand: () => number,
  min: number,
  maxInclusive: number,
): number => min + Math.floor(rand() * (maxInclusive - min + 1));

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

const isSyncActionResult = (
  res: ActionResult | Promise<ActionResult>,
): res is Exclude<ActionResult, false> =>
  res !== false && !(res instanceof Promise);

const createAppState = (overrides: Partial<AppState> = {}): AppState => ({
  ...getDefaultAppState(),
  offsetLeft: 0,
  offsetTop: 0,
  width: 1200,
  height: 800,
  zoom: { value: 1 as NormalizedZoomValue },
  isBindingEnabled: true,
  bindMode: "orbit",
  ...overrides,
});

interface MockHarnessApp {
  scene: Scene;
  state: AppState;
  dismissLinearEditor: () => void;
}

const createMockAppPair = (
  scene: Scene,
  getState: () => AppState,
  setState: (next: AppState) => void,
): { appForStore: App; appForActions: AppClassProperties } => {
  const harness: MockHarnessApp = {
    scene,
    get state() {
      return getState();
    },
    set state(next: AppState) {
      setState(next);
    },
    dismissLinearEditor: () => {
      setState({
        ...getState(),
        selectedLinearElement: null,
      });
    },
  };
  return {
    appForStore: harness as unknown as App,
    appForActions: harness as unknown as AppClassProperties,
  };
};

// -----------------------------------------------------------------------------
// Normalized Frozen Scene Snapshot & Oracle Comparison
// -----------------------------------------------------------------------------

interface NormalizedBinding {
  readonly elementId: string;
  readonly fixedPoint: readonly [number, number] | null;
  readonly mode: BindMode;
}

interface NormalizedFixedSegment {
  readonly index: number;
  readonly start: readonly [number, number];
  readonly end: readonly [number, number];
}

interface NormalizedElementSnapshot {
  readonly id: string;
  readonly type: ExcalidrawElement["type"];
  readonly isDeleted: boolean;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly angle: number;
  readonly roundnessType: number | null;
  readonly roundnessValue: number | null;
  readonly strokeColor: string;
  readonly backgroundColor: string;
  readonly opacity: number;
  readonly strokeWidth: number;
  readonly roughness: number;
  readonly groupIds: readonly string[];
  readonly frameId: string | null;
  readonly boundElements: readonly BoundElement[];
  readonly containerId: string | null;
  readonly text: string | null;
  readonly originalText: string | null;
  readonly points: readonly (readonly [number, number])[] | null;
  readonly elbowed: boolean | null;
  readonly startBinding: NormalizedBinding | null;
  readonly endBinding: NormalizedBinding | null;
  readonly startArrowhead: string | null;
  readonly endArrowhead: string | null;
  readonly fixedSegments: readonly NormalizedFixedSegment[] | null;
  readonly startIsSpecial: boolean;
  readonly endIsSpecial: boolean;
}

type NormalizedSceneSnapshot = ReadonlyMap<string, NormalizedElementSnapshot>;

const normalizeBinding = (
  binding: FixedPointBinding | null,
): NormalizedBinding | null =>
  binding
    ? {
        elementId: binding.elementId,
        fixedPoint: binding.fixedPoint
          ? [binding.fixedPoint[0], binding.fixedPoint[1]]
          : null,
        mode: binding.mode,
      }
    : null;

const normalizeFixedSegments = (
  raw: unknown,
): readonly NormalizedFixedSegment[] | null => {
  if (!Array.isArray(raw) || raw.length === 0) {
    return null;
  }
  return raw.map((seg: FixedSegment) => ({
    index: seg.index,
    start: [seg.start[0], seg.start[1]],
    end: [seg.end[0], seg.end[1]],
  }));
};

const captureFrozenSnapshot = (
  elementsMap: SceneElementsMap,
): NormalizedSceneSnapshot => {
  const result = new Map<string, NormalizedElementSnapshot>();
  let liveElementsLookup: ElementsMap | null = null;
  for (const [id, el] of elementsMap.entries()) {
    if (el.isDeleted) {
      continue;
    }
    const sortedBound: BoundElement[] = el.boundElements
      ? [...el.boundElements]
          .map((b) => ({ id: b.id, type: b.type }))
          .sort((a, b) => a.id.localeCompare(b.id))
      : [];
    const linear = isLinearElement(el) ? el : null;
    const arrow = isArrowElement(el) ? el : null;
    const textEl = isTextElement(el) ? el : null;

    // Arrow-bound labels derive their rendered coordinates from the arrow path
    // rather than eagerly persisting x/y on every resize/move (`textElement.ts:255-260, 461-488`).
    // All non-arrow-bound text (rect/ellipse/diamond/standalone) and all other elements
    // retain raw stored x/y so shape-container label drift is caught strictly.
    let posX = el.x;
    let posY = el.y;
    if (textEl && isBoundToContainer(textEl)) {
      const container = elementsMap.get(textEl.containerId);
      if (container && !container.isDeleted && isArrowElement(container)) {
        if (!liveElementsLookup) {
          liveElementsLookup = new Map<string, ExcalidrawElement>();
          for (const [liveId, liveEl] of elementsMap.entries()) {
            if (!liveEl.isDeleted) {
              liveElementsLookup.set(liveId, liveEl);
            }
          }
        }
        const accurate = getTextElementWithAccuratePosition(
          textEl,
          liveElementsLookup,
        );
        posX = accurate.x;
        posY = accurate.y;
      }
    }

    const snap: NormalizedElementSnapshot = {
      id: el.id,
      type: el.type,
      isDeleted: el.isDeleted,
      x: posX,
      y: posY,
      width: el.width,
      height: el.height,
      angle: el.angle,
      roundnessType: el.roundness ? el.roundness.type : null,
      roundnessValue: el.roundness?.value ?? null,
      strokeColor: el.strokeColor,
      backgroundColor: el.backgroundColor,
      opacity: el.opacity,
      strokeWidth: el.strokeWidth,
      roughness: el.roughness,
      groupIds: [...el.groupIds],
      frameId: el.frameId,
      boundElements: sortedBound,
      containerId: textEl ? textEl.containerId : null,
      text: textEl ? textEl.text : null,
      originalText: textEl ? textEl.originalText : null,
      points: linear ? linear.points.map((p) => [p[0], p[1]] as const) : null,
      elbowed: arrow ? arrow.elbowed : null,
      startBinding: arrow ? normalizeBinding(arrow.startBinding) : null,
      endBinding: arrow ? normalizeBinding(arrow.endBinding) : null,
      startArrowhead: linear ? linear.startArrowhead : null,
      endArrowhead: linear ? linear.endArrowhead : null,
      fixedSegments: arrow
        ? normalizeFixedSegments(Reflect.get(arrow, "fixedSegments"))
        : null,
      startIsSpecial: arrow
        ? Boolean(Reflect.get(arrow, "startIsSpecial"))
        : false,
      endIsSpecial: arrow ? Boolean(Reflect.get(arrow, "endIsSpecial")) : false,
    };
    result.set(id, deepFreeze(snap));
  }
  return result;
};

const GEOM_EPS = 1e-3;
const FIXED_POINT_EPS = 1e-3;

const approxEqual = (a: number, b: number, eps = GEOM_EPS): boolean =>
  Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= eps;

const compareBindings = (
  a: NormalizedBinding | null,
  b: NormalizedBinding | null,
  field: string,
): string | null => {
  if (a === null && b === null) {
    return null;
  }
  if (a === null || b === null) {
    return `${field} mismatch: actual=${JSON.stringify(
      a,
    )} expected=${JSON.stringify(b)}`;
  }
  if (a.elementId !== b.elementId || a.mode !== b.mode) {
    return `${field} target/mode mismatch: actual=${JSON.stringify(
      a,
    )} expected=${JSON.stringify(b)}`;
  }
  if ((a.fixedPoint === null) !== (b.fixedPoint === null)) {
    return `${field}.fixedPoint nullability mismatch`;
  }
  if (
    a.fixedPoint &&
    b.fixedPoint &&
    (!approxEqual(a.fixedPoint[0], b.fixedPoint[0], FIXED_POINT_EPS) ||
      !approxEqual(a.fixedPoint[1], b.fixedPoint[1], FIXED_POINT_EPS))
  ) {
    return `${field}.fixedPoint drift: actual=[${a.fixedPoint[0].toFixed(
      4,
    )},${a.fixedPoint[1].toFixed(4)}] expected=[${b.fixedPoint[0].toFixed(
      4,
    )},${b.fixedPoint[1].toFixed(4)}]`;
  }
  return null;
};

const diffSnapshots = (
  actual: NormalizedSceneSnapshot,
  expected: NormalizedSceneSnapshot,
): string | null => {
  if (actual.size !== expected.size) {
    const actualIds = Array.from(actual.keys()).sort();
    const expectedIds = Array.from(expected.keys()).sort();
    return `non-deleted element count mismatch: actual=${
      actual.size
    } (${actualIds.join(",")}) expected=${expected.size} (${expectedIds.join(
      ",",
    )})`;
  }

  for (const [id, exp] of expected.entries()) {
    const act = actual.get(id);
    if (!act) {
      return `missing non-deleted element ${id}`;
    }
    if (act.type !== exp.type) {
      return `${id}.type mismatch: actual=${act.type} expected=${exp.type}`;
    }
    if (
      !approxEqual(act.x, exp.x) ||
      !approxEqual(act.y, exp.y) ||
      !approxEqual(act.width, exp.width) ||
      !approxEqual(act.height, exp.height) ||
      !approxEqual(act.angle, exp.angle)
    ) {
      return `${id} geometry drift: actual=(x=${act.x.toFixed(
        3,
      )},y=${act.y.toFixed(3)},w=${act.width.toFixed(3)},h=${act.height.toFixed(
        3,
      )},a=${act.angle.toFixed(4)}) expected=(x=${exp.x.toFixed(
        3,
      )},y=${exp.y.toFixed(3)},w=${exp.width.toFixed(3)},h=${exp.height.toFixed(
        3,
      )},a=${exp.angle.toFixed(4)})`;
    }
    if (
      act.roundnessType !== exp.roundnessType ||
      act.roundnessValue !== exp.roundnessValue
    ) {
      return `${id}.roundness mismatch: actual=(${act.roundnessType},${act.roundnessValue}) expected=(${exp.roundnessType},${exp.roundnessValue})`;
    }
    if (
      act.strokeColor !== exp.strokeColor ||
      act.backgroundColor !== exp.backgroundColor ||
      !approxEqual(act.opacity, exp.opacity) ||
      !approxEqual(act.strokeWidth, exp.strokeWidth) ||
      !approxEqual(act.roughness, exp.roughness)
    ) {
      return `${id} style mismatch: actual=(stroke=${act.strokeColor},bg=${act.backgroundColor},opacity=${act.opacity}) expected=(stroke=${exp.strokeColor},bg=${exp.backgroundColor},opacity=${exp.opacity})`;
    }
    if (
      act.groupIds.length !== exp.groupIds.length ||
      act.groupIds.some((g, idx) => g !== exp.groupIds[idx])
    ) {
      return `${id}.groupIds mismatch: actual=${JSON.stringify(
        act.groupIds,
      )} expected=${JSON.stringify(exp.groupIds)}`;
    }
    if (act.frameId !== exp.frameId) {
      return `${id}.frameId mismatch: actual=${act.frameId} expected=${exp.frameId}`;
    }
    if (act.containerId !== exp.containerId) {
      return `${id}.containerId mismatch: actual=${act.containerId} expected=${exp.containerId}`;
    }
    if (act.text !== exp.text || act.originalText !== exp.originalText) {
      return `${id}.text mismatch: actual=${JSON.stringify(
        act.text,
      )} expected=${JSON.stringify(exp.text)}`;
    }
    if (act.boundElements.length !== exp.boundElements.length) {
      return `${id}.boundElements mismatch: actual=${JSON.stringify(
        act.boundElements,
      )} expected=${JSON.stringify(exp.boundElements)}`;
    }
    for (let i = 0; i < exp.boundElements.length; i++) {
      if (
        act.boundElements[i].id !== exp.boundElements[i].id ||
        act.boundElements[i].type !== exp.boundElements[i].type
      ) {
        return `${id}.boundElements[${i}] mismatch: actual=${JSON.stringify(
          act.boundElements,
        )} expected=${JSON.stringify(exp.boundElements)}`;
      }
    }
    if (act.elbowed !== exp.elbowed) {
      return `${id}.elbowed mismatch: actual=${act.elbowed} expected=${exp.elbowed}`;
    }
    if (
      act.startArrowhead !== exp.startArrowhead ||
      act.endArrowhead !== exp.endArrowhead
    ) {
      return `${id} arrowheads mismatch`;
    }
    const startBindDiff = compareBindings(
      act.startBinding,
      exp.startBinding,
      `${id}.startBinding`,
    );
    if (startBindDiff) {
      return startBindDiff;
    }
    const endBindDiff = compareBindings(
      act.endBinding,
      exp.endBinding,
      `${id}.endBinding`,
    );
    if (endBindDiff) {
      return endBindDiff;
    }
    if ((act.points === null) !== (exp.points === null)) {
      return `${id}.points nullability mismatch`;
    }
    if (act.points && exp.points) {
      if (act.points.length !== exp.points.length) {
        return `${id}.points.length mismatch: actual=${act.points.length} expected=${exp.points.length}`;
      }
      for (let i = 0; i < exp.points.length; i++) {
        if (
          !approxEqual(act.points[i][0], exp.points[i][0]) ||
          !approxEqual(act.points[i][1], exp.points[i][1])
        ) {
          return `${id}.points[${i}] drift: actual=[${act.points[i][0].toFixed(
            3,
          )},${act.points[i][1].toFixed(3)}] expected=[${exp.points[
            i
          ][0].toFixed(3)},${exp.points[i][1].toFixed(3)}]`;
        }
      }
    }
    if ((act.fixedSegments === null) !== (exp.fixedSegments === null)) {
      return `${id}.fixedSegments nullability mismatch: actual=${JSON.stringify(
        act.fixedSegments,
      )} expected=${JSON.stringify(exp.fixedSegments)}`;
    }
    if (act.fixedSegments && exp.fixedSegments) {
      if (act.fixedSegments.length !== exp.fixedSegments.length) {
        return `${id}.fixedSegments.length mismatch: actual=${act.fixedSegments.length} expected=${exp.fixedSegments.length}`;
      }
      for (let i = 0; i < exp.fixedSegments.length; i++) {
        const aSeg = act.fixedSegments[i];
        const eSeg = exp.fixedSegments[i];
        if (
          aSeg.index !== eSeg.index ||
          !approxEqual(aSeg.start[0], eSeg.start[0]) ||
          !approxEqual(aSeg.start[1], eSeg.start[1]) ||
          !approxEqual(aSeg.end[0], eSeg.end[0]) ||
          !approxEqual(aSeg.end[1], eSeg.end[1])
        ) {
          return `${id}.fixedSegments[${i}] mismatch: actual=${JSON.stringify(
            aSeg,
          )} expected=${JSON.stringify(eSeg)}`;
        }
      }
    }
  }

  return null;
};

// -----------------------------------------------------------------------------
// Universal Scene, Binding, Elbow & Stack Invariant Checks
// -----------------------------------------------------------------------------

type FailureCategory =
  | "non-finite-coord"
  | "negative-version"
  | "binding-asymmetry"
  | "elbow-invariant"
  | "stack-alias-leak"
  | "caller-immutability"
  | "undo-state-mismatch"
  | "redo-state-mismatch"
  | "redo-truncation-leak"
  | "json-roundtrip-mismatch"
  | "store-clear-leak"
  | "thrown-exception";

interface OracleViolation {
  readonly category: FailureCategory;
  readonly detail: string;
}

const checkUniversalInvariants = (
  elementsMap: SceneElementsMap,
  phase: string,
): OracleViolation[] => {
  const violations: OracleViolation[] = [];

  for (const el of elementsMap.values()) {
    // 1. Finite numeric coordinates & dimensions (both deleted & live)
    if (
      !Number.isFinite(el.x) ||
      !Number.isFinite(el.y) ||
      !Number.isFinite(el.width) ||
      !Number.isFinite(el.height) ||
      !Number.isFinite(el.angle) ||
      !Number.isFinite(el.opacity)
    ) {
      violations.push({
        category: "non-finite-coord",
        detail: `${phase}: ${el.id} has non-finite base fields (x=${el.x},y=${el.y},w=${el.width},h=${el.height},a=${el.angle})`,
      });
    }

    // 2. Non-negative version
    if (!Number.isFinite(el.version) || el.version < 0) {
      violations.push({
        category: "negative-version",
        detail: `${phase}: ${el.id} has invalid version=${el.version}`,
      });
    }

    if (isArrowElement(el)) {
      for (let i = 0; i < el.points.length; i++) {
        const pt = el.points[i];
        if (!Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) {
          violations.push({
            category: "non-finite-coord",
            detail: `${phase}: ${el.id}.points[${i}] is non-finite (${pt[0]}, ${pt[1]})`,
          });
        }
      }
      if (
        el.startBinding?.fixedPoint &&
        (!Number.isFinite(el.startBinding.fixedPoint[0]) ||
          !Number.isFinite(el.startBinding.fixedPoint[1]))
      ) {
        violations.push({
          category: "non-finite-coord",
          detail: `${phase}: ${el.id}.startBinding.fixedPoint is non-finite`,
        });
      }
      if (
        el.endBinding?.fixedPoint &&
        (!Number.isFinite(el.endBinding.fixedPoint[0]) ||
          !Number.isFinite(el.endBinding.fixedPoint[1]))
      ) {
        violations.push({
          category: "non-finite-coord",
          detail: `${phase}: ${el.id}.endBinding.fixedPoint is non-finite`,
        });
      }

      if (!el.isDeleted) {
        // 3. Elbow arrow invariants
        if (el.elbowed) {
          if (el.angle !== 0) {
            violations.push({
              category: "elbow-invariant",
              detail: `${phase}: elbow ${el.id} has non-zero angle=${el.angle}`,
            });
          }
          if (el.roundness !== null) {
            violations.push({
              category: "elbow-invariant",
              detail: `${phase}: elbow ${el.id} has non-null roundness`,
            });
          }
          if (el.startBinding?.mode === "inside") {
            violations.push({
              category: "elbow-invariant",
              detail: `${phase}: elbow ${el.id}.startBinding.mode === "inside" (must be "orbit")`,
            });
          }
          if (el.endBinding?.mode === "inside") {
            violations.push({
              category: "elbow-invariant",
              detail: `${phase}: elbow ${el.id}.endBinding.mode === "inside" (must be "orbit")`,
            });
          }
        } else {
          const rawFixed = Reflect.get(el, "fixedSegments");
          const rawStartSpecial = Reflect.get(el, "startIsSpecial");
          const rawEndSpecial = Reflect.get(el, "endIsSpecial");
          if (
            (Array.isArray(rawFixed) && rawFixed.length > 0) ||
            Boolean(rawStartSpecial) ||
            Boolean(rawEndSpecial)
          ) {
            violations.push({
              category: "elbow-invariant",
              detail: `${phase}: non-elbow arrow ${
                el.id
              } retained stale elbow fields (fixedSegments=${JSON.stringify(
                rawFixed,
              )}, startIsSpecial=${String(
                rawStartSpecial,
              )}, endIsSpecial=${String(rawEndSpecial)})`,
            });
          }
        }

        // 4a. Arrow -> Shape binding symmetry
        for (const endName of ["startBinding", "endBinding"] as const) {
          const binding = el[endName];
          if (binding) {
            const target = elementsMap.get(binding.elementId);
            if (!target || target.isDeleted) {
              violations.push({
                category: "binding-asymmetry",
                detail: `${phase}: live arrow ${el.id}.${endName} points to missing/deleted target ${binding.elementId}`,
              });
            } else if (
              !(target.boundElements ?? []).some(
                (b) => b.id === el.id && b.type === "arrow",
              )
            ) {
              violations.push({
                category: "binding-asymmetry",
                detail: `${phase}: live arrow ${el.id}.${endName} -> ${target.id} missing from ${target.id}.boundElements`,
              });
            }
          }
        }
      }
    }

    if (!el.isDeleted) {
      // 4b. Container -> BoundElement symmetry
      for (const bound of el.boundElements ?? []) {
        const ref = elementsMap.get(bound.id);
        if (!ref || ref.isDeleted) {
          violations.push({
            category: "binding-asymmetry",
            detail: `${phase}: live ${el.id}.boundElements contains missing/deleted ${bound.type} ${bound.id}`,
          });
        } else if (bound.type === "arrow") {
          if (
            !isArrowElement(ref) ||
            (ref.startBinding?.elementId !== el.id &&
              ref.endBinding?.elementId !== el.id)
          ) {
            violations.push({
              category: "binding-asymmetry",
              detail: `${phase}: live ${el.id}.boundElements lists arrow ${ref.id} which is not bound back to ${el.id}`,
            });
          }
        } else if (bound.type === "text") {
          if (!isTextElement(ref) || ref.containerId !== el.id) {
            violations.push({
              category: "binding-asymmetry",
              detail: `${phase}: live ${el.id}.boundElements lists text ${
                ref.id
              } whose containerId=${
                isTextElement(ref) ? ref.containerId : "non-text"
              }`,
            });
          }
        }
      }

      // 4c. Text -> Container symmetry
      if (isTextElement(el) && el.containerId) {
        const container = elementsMap.get(el.containerId);
        if (!container || container.isDeleted) {
          violations.push({
            category: "binding-asymmetry",
            detail: `${phase}: live bound text ${el.id} references missing/deleted container ${el.containerId}`,
          });
        } else if (
          !(container.boundElements ?? []).some(
            (b) => b.id === el.id && b.type === "text",
          )
        ) {
          violations.push({
            category: "binding-asymmetry",
            detail: `${phase}: live bound text ${el.id} -> ${container.id} missing from container.boundElements`,
          });
        }
      }
    }
  }

  return violations;
};

const checkDeltaNotAliasingLiveElements = (
  delta: StoreDelta | undefined,
  liveMap: SceneElementsMap,
  phase: string,
): OracleViolation | null => {
  if (!delta) {
    return null;
  }
  const buckets = [
    delta.elements.added,
    delta.elements.removed,
    delta.elements.updated,
  ];
  for (const bucket of buckets) {
    for (const [id, entry] of Object.entries(bucket)) {
      const liveEl = liveMap.get(id);
      if (!liveEl) {
        continue;
      }
      for (const sideName of ["deleted", "inserted"] as const) {
        const partial = entry[sideName];
        for (const prop of [
          "points",
          "fixedSegments",
          "boundElements",
        ] as const) {
          const liveVal = Reflect.get(liveEl, prop);
          const storedVal = Reflect.get(partial, prop);
          if (
            liveVal !== null &&
            liveVal !== undefined &&
            typeof liveVal === "object" &&
            liveVal === storedVal
          ) {
            return {
              category: "stack-alias-leak",
              detail: `${phase}: history stack entry for ${id}.${sideName}.${prop} shares direct mutable reference with live scene element`,
            };
          }
        }
      }
    }
  }
  return null;
};

const checkJsonRoundTrip = (
  elements: readonly Ordered<ExcalidrawElement>[],
  appState: AppState,
  phase: string,
): OracleViolation | null => {
  const json = serializeAsJSON(elements, appState, {}, "local");
  const parsed = JSON.parse(json) as ImportedDataState;
  const restoredElements = restoreElements(parsed.elements, null, {
    repairBindings: true,
  });
  const restoredAppState = restoreAppState(parsed.appState, null);

  if (restoredAppState.viewBackgroundColor !== appState.viewBackgroundColor) {
    return {
      category: "json-roundtrip-mismatch",
      detail: `${phase}: appState.viewBackgroundColor drifted after .excalidraw round-trip (${restoredAppState.viewBackgroundColor} !== ${appState.viewBackgroundColor})`,
    };
  }

  for (const el of restoredElements) {
    if (el.isDeleted) {
      continue;
    }
    if (
      !Number.isFinite(el.x) ||
      !Number.isFinite(el.y) ||
      !Number.isFinite(el.width) ||
      !Number.isFinite(el.height) ||
      !Number.isFinite(el.angle) ||
      !Number.isFinite(el.opacity) ||
      !Number.isFinite(el.strokeWidth) ||
      !Number.isFinite(el.roughness)
    ) {
      return {
        category: "json-roundtrip-mismatch",
        detail: `${phase}: restored element ${el.id} has non-finite numeric fields after .excalidraw round-trip`,
      };
    }
    if (isLinearElement(el)) {
      for (const pt of el.points) {
        if (!Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) {
          return {
            category: "json-roundtrip-mismatch",
            detail: `${phase}: restored linear element ${el.id} has non-finite point after .excalidraw round-trip`,
          };
        }
      }
    }
  }

  const preSnap = captureFrozenSnapshot(
    arrayToMap(elements) as SceneElementsMap,
  );
  const postSnap = captureFrozenSnapshot(
    arrayToMap(restoredElements) as SceneElementsMap,
  );
  const diff = diffSnapshots(postSnap, preSnap);
  if (diff) {
    return {
      category: "json-roundtrip-mismatch",
      detail: `${phase}: .excalidraw JSON save/reopen drift: ${diff}`,
    };
  }

  return null;
};

const syncBoundLabels = (
  scene: Scene,
  containerIds: readonly string[],
): void => {
  const visited = new Set<string>();
  for (const cid of containerIds) {
    if (visited.has(cid)) {
      continue;
    }
    visited.add(cid);
    const liveMap = scene.getNonDeletedElementsMap();
    const container = liveMap.get(cid);
    if (!container) {
      continue;
    }
    const label = getBoundTextElement(container, liveMap);
    if (label) {
      redrawTextBoundingBox(label, container, scene);
    }
    for (const bound of container.boundElements ?? []) {
      if (bound.type === "arrow" && !visited.has(bound.id)) {
        visited.add(bound.id);
        const arrow = scene.getNonDeletedElementsMap().get(bound.id);
        if (arrow) {
          const arrowLabel = getBoundTextElement(
            arrow,
            scene.getNonDeletedElementsMap(),
          );
          if (arrowLabel) {
            redrawTextBoundingBox(arrowLabel, arrow, scene);
          }
        }
      }
    }
  }
};

// -----------------------------------------------------------------------------
// Symbolic Operation Algebra (100% Shrinkable via ddmin)
// -----------------------------------------------------------------------------

type ResizeHandle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
type ResizeOpMode = "singleDirect" | "singleFromPointer" | "multiSelect";

type StateMachineOp =
  | {
      readonly kind: "createShape";
      readonly shapeType: "rectangle" | "ellipse" | "diamond" | "text" | "line";
      readonly x: number;
      readonly y: number;
      readonly width: number;
      readonly height: number;
      readonly angle: Radians;
      readonly rounded: boolean;
      readonly withBoundLabel: boolean;
    }
  | {
      readonly kind: "createBoundArrow";
      readonly elbowed: boolean;
      readonly bindEnd: boolean;
      readonly bindMode: BindMode;
      readonly startSlot: number;
      readonly endSlot: number;
      readonly withBoundLabel: boolean;
      readonly dx: number;
      readonly dy: number;
    }
  | {
      readonly kind: "moveElements";
      readonly startSlot: number;
      readonly count: number;
      readonly dx: number;
      readonly dy: number;
    }
  | {
      readonly kind: "resizeElement";
      readonly targetSlot: number;
      readonly secondSlot: number;
      readonly resizeMode: ResizeOpMode;
      readonly maintainAspectRatio: boolean;
      readonly nextWidth: number;
      readonly nextHeight: number;
      readonly handle: ResizeHandle;
    }
  | {
      readonly kind: "rotateElements";
      readonly targetSlot: number;
      readonly includeGroup: boolean;
      readonly deltaAngle: number;
    }
  | {
      readonly kind: "groupOrUngroup";
      readonly slotA: number;
      readonly slotB: number;
      readonly mode: "group" | "nestedGroup" | "ungroup";
    }
  | {
      readonly kind: "editText";
      readonly targetSlot: number;
      readonly nextText: string;
    }
  | {
      readonly kind: "elbowFixedSegment";
      readonly targetSlot: number;
      readonly action: "fixMiddle" | "releaseOne" | "clearNull";
      readonly shift: number;
    }
  | {
      readonly kind: "deleteElement";
      readonly targetSlot: number;
      readonly deleteMode: "softDelete" | "deleteAllLinearPoints";
    }
  | {
      readonly kind: "changeArrowType";
      readonly targetSlot: number;
      readonly arrowType: keyof typeof ARROW_TYPE;
    }
  | {
      readonly kind: "partialUndoAndBranch";
      readonly steps: number;
      readonly redoBeforeBranch: boolean;
    }
  | {
      readonly kind: "storeClearCheck";
    };

const formatOp = (op: StateMachineOp): string => {
  switch (op.kind) {
    case "createShape":
      return `createShape(${op.shapeType}${
        op.withBoundLabel ? "+label" : ""
      }, w=${op.width.toFixed(0)}, h=${op.height.toFixed(
        0,
      )}, a=${op.angle.toFixed(2)})`;
    case "createBoundArrow":
      return `createBoundArrow(${op.elbowed ? "elbow" : "simple"}, ends=${
        op.bindEnd ? 2 : 1
      }, mode=${op.bindMode}${op.withBoundLabel ? "+label" : ""})`;
    case "moveElements":
      return `moveElements(slot=${op.startSlot}, n=${
        op.count
      }, dx=${op.dx.toFixed(0)}, dy=${op.dy.toFixed(0)})`;
    case "resizeElement":
      return `resizeElement(${op.resizeMode}, slot=${
        op.targetSlot
      }, ar=${String(op.maintainAspectRatio)}, w=${op.nextWidth.toFixed(
        1,
      )}, h=${op.nextHeight.toFixed(1)}, ${op.handle})`;
    case "rotateElements":
      return `rotateElements(slot=${op.targetSlot}, group=${
        op.includeGroup
      }, dAngle=${op.deltaAngle.toFixed(2)})`;
    case "groupOrUngroup":
      return `groupOrUngroup(${op.mode}, slots=${op.slotA},${op.slotB})`;
    case "editText":
      return `editText(slot=${op.targetSlot}, "${op.nextText}")`;
    case "elbowFixedSegment":
      return `elbowFixedSegment(slot=${op.targetSlot}, ${
        op.action
      }, shift=${op.shift.toFixed(0)})`;
    case "deleteElement":
      return `deleteElement(slot=${op.targetSlot}, ${op.deleteMode})`;
    case "changeArrowType":
      return `changeArrowType(slot=${op.targetSlot}, ->${op.arrowType})`;
    case "partialUndoAndBranch":
      return `partialUndoAndBranch(steps=${op.steps}, redo=${String(
        op.redoBeforeBranch,
      )})`;
    case "storeClearCheck":
      return "storeClearCheck()";
  }
};

const generateRandomSequence = (
  seed: number,
  length: number,
): readonly StateMachineOp[] => {
  const rand = createMulberry32(seed);
  const ops: StateMachineOp[] = [];
  const shapeTypes = [
    "rectangle",
    "ellipse",
    "diamond",
    "text",
    "line",
  ] as const;
  const handles: readonly ResizeHandle[] = [
    "n",
    "s",
    "e",
    "w",
    "ne",
    "nw",
    "se",
    "sw",
  ];
  const resizeModes: readonly ResizeOpMode[] = [
    "singleDirect",
    "singleFromPointer",
    "multiSelect",
  ];
  const arrowTypes: readonly (keyof typeof ARROW_TYPE)[] = [
    "sharp",
    "round",
    "elbow",
  ];
  const groupModes = ["group", "nestedGroup", "ungroup"] as const;
  const elbowActions = ["fixMiddle", "releaseOne", "clearNull"] as const;

  for (let i = 0; i < length; i++) {
    // Bias the first 2 ops toward creating shapes & bound arrows so later ops have rich targets
    const r = rand();
    if (i === 0 || (i === 1 && r < 0.45)) {
      ops.push({
        kind: "createShape",
        shapeType: shapeTypes[randInt(rand, 0, 2)],
        x: Math.round(randRange(rand, -200, 350)),
        y: Math.round(randRange(rand, -200, 350)),
        width: Math.round(randRange(rand, 60, 180)),
        height: Math.round(randRange(rand, 50, 140)),
        angle: (rand() < 0.4 ? randRange(rand, 0, Math.PI * 2) : 0) as Radians,
        rounded: rand() < 0.5,
        withBoundLabel: rand() < 0.25,
      });
      continue;
    }

    if (r < 0.14) {
      const shapeType = shapeTypes[randInt(rand, 0, shapeTypes.length - 1)];
      const zeroAxisLine = shapeType === "line" && rand() < 0.5;
      const horizontalLine = zeroAxisLine && rand() < 0.5;
      ops.push({
        kind: "createShape",
        shapeType,
        x: Math.round(randRange(rand, -250, 450)),
        y: Math.round(randRange(rand, -250, 450)),
        width:
          zeroAxisLine && !horizontalLine
            ? 0
            : Math.round(randRange(rand, 50, 180)),
        height:
          zeroAxisLine && horizontalLine
            ? 0
            : Math.round(randRange(rand, 40, 140)),
        angle: (rand() < 0.4 ? randRange(rand, 0, Math.PI * 2) : 0) as Radians,
        rounded: rand() < 0.5,
        withBoundLabel:
          shapeType !== "text" && shapeType !== "line" && rand() < 0.25,
      });
    } else if (r < 0.31) {
      const elbowed = rand() < 0.45;
      ops.push({
        kind: "createBoundArrow",
        elbowed,
        bindEnd: rand() < 0.75,
        bindMode: elbowed ? "orbit" : rand() < 0.4 ? "inside" : "orbit",
        startSlot: randInt(rand, 0, 7),
        endSlot: randInt(rand, 0, 7),
        withBoundLabel: rand() < 0.25,
        dx: Math.round(randRange(rand, 80, 260)),
        dy: Math.round(randRange(rand, -120, 120)),
      });
    } else if (r < 0.45) {
      ops.push({
        kind: "moveElements",
        startSlot: randInt(rand, 0, 7),
        count: randInt(rand, 1, 3),
        dx: Math.round(randRange(rand, -120, 120)),
        dy: Math.round(randRange(rand, -120, 120)),
      });
    } else if (r < 0.57) {
      const extremeZero = rand() < 0.08;
      ops.push({
        kind: "resizeElement",
        targetSlot: randInt(rand, 0, 7),
        secondSlot: randInt(rand, 0, 7),
        resizeMode: resizeModes[randInt(rand, 0, resizeModes.length - 1)],
        maintainAspectRatio: rand() < 0.4,
        nextWidth: extremeZero ? 0 : Math.round(randRange(rand, 24, 220)),
        nextHeight:
          extremeZero && rand() < 0.5
            ? 0
            : Math.round(randRange(rand, 24, 180)),
        handle: handles[randInt(rand, 0, handles.length - 1)],
      });
    } else if (r < 0.65) {
      ops.push({
        kind: "rotateElements",
        targetSlot: randInt(rand, 0, 7),
        includeGroup: rand() < 0.35,
        deltaAngle: randRange(rand, 0.2, Math.PI * 1.4),
      });
    } else if (r < 0.71) {
      ops.push({
        kind: "groupOrUngroup",
        slotA: randInt(rand, 0, 7),
        slotB: randInt(rand, 0, 7),
        mode: groupModes[randInt(rand, 0, groupModes.length - 1)],
      });
    } else if (r < 0.76) {
      ops.push({
        kind: "editText",
        targetSlot: randInt(rand, 0, 7),
        nextText: `Label-${seed}-${i}`,
      });
    } else if (r < 0.85) {
      ops.push({
        kind: "elbowFixedSegment",
        targetSlot: randInt(rand, 0, 7),
        action: elbowActions[randInt(rand, 0, elbowActions.length - 1)],
        shift: Math.round(randRange(rand, -45, 45)),
      });
    } else if (r < 0.91) {
      ops.push({
        kind: "deleteElement",
        targetSlot: randInt(rand, 0, 7),
        deleteMode: rand() < 0.7 ? "softDelete" : "deleteAllLinearPoints",
      });
    } else if (r < 0.95) {
      ops.push({
        kind: "changeArrowType",
        targetSlot: randInt(rand, 0, 7),
        arrowType: arrowTypes[randInt(rand, 0, arrowTypes.length - 1)],
      });
    } else if (r < 0.995) {
      ops.push({
        kind: "partialUndoAndBranch",
        steps: randInt(rand, 1, 3),
        redoBeforeBranch: rand() < 0.45,
      });
    } else {
      ops.push({ kind: "storeClearCheck" });
    }
  }

  return ops;
};

// -----------------------------------------------------------------------------
// State-Machine Execution Engine + Oracle
// -----------------------------------------------------------------------------

interface SequenceRunReport {
  readonly violations: readonly OracleViolation[];
  readonly appliedOps: number;
  readonly undoSteps: number;
  readonly redoSteps: number;
  readonly jsonRoundTrips: number;
}

const cloneSceneMapForCallerProbe = (
  source: SceneElementsMap,
): SceneElementsMap =>
  new Map(
    Array.from(source.entries(), ([id, el]) => [
      id,
      isArrowElement(el)
        ? {
            ...el,
            points: el.points.map((p) => pointFrom<LocalPoint>(p[0], p[1])),
            ...(isElbowArrow(el) && el.fixedSegments
              ? {
                  fixedSegments: el.fixedSegments.map((seg) => ({
                    ...seg,
                    start: pointFrom<LocalPoint>(seg.start[0], seg.start[1]),
                    end: pointFrom<LocalPoint>(seg.end[0], seg.end[1]),
                  })),
                }
              : {}),
          }
        : {
            ...el,
            boundElements: el.boundElements
              ? el.boundElements.map((b) => ({ ...b }))
              : el.boundElements,
          },
    ]),
  ) as SceneElementsMap;

const runSequenceOracle = (
  seed: number,
  ops: readonly StateMachineOp[],
): SequenceRunReport => {
  const violations: OracleViolation[] = [];
  const seenCategories = new Set<FailureCategory>();

  const recordViolation = (v: OracleViolation) => {
    if (!seenCategories.has(v.category)) {
      seenCategories.add(v.category);
      violations.push(v);
    }
  };

  let idCounter = 0;
  const nextId = (prefix: string): string =>
    `s${seed}-${prefix}-${idCounter++}`;
  const nextElementSeed = (): number => seed * 97 + idCounter * 13 + 7;

  // Initialize deterministic base scene S0 with 1 anchor rectangle so early ops immediately interact
  const baseRect = newElement({
    type: "rectangle",
    x: 0,
    y: 0,
    width: 100,
    height: 80,
    seed: nextElementSeed(),
    version: 1,
    versionNonce: nextElementSeed(),
    created: 1,
  }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
  baseRect.id = nextId("base");

  const scene = new Scene(syncInvalidIndices([baseRect]));
  let appState = createAppState();
  const { appForStore, appForActions } = createMockAppPair(
    scene,
    () => appState,
    (next) => {
      appState = next;
    },
  );
  const store = new Store(appForStore);
  const history = new History(store);
  let lastCommitRecordedElementDelta = false;
  store.onDurableIncrementEmitter.on((increment) => {
    if (
      !(increment.delta instanceof HistoryDelta) &&
      !increment.delta.elements.isEmpty()
    ) {
      lastCommitRecordedElementDelta = true;
    }
    history.record(increment.delta);
  });

  // Establish initial committed S0 snapshot with cloned Map & deep-copied elements (no undo entry)
  store.scheduleAction(CaptureUpdateAction.NEVER);
  store.commit(scene.getElementsMapIncludingDeleted(), appState);
  history.clear();
  const s0Snapshot = captureFrozenSnapshot(
    scene.getElementsMapIncludingDeleted(),
  );

  let expectRedoTruncatedOnNextElementCommit = false;

  const commitCurrent = (phase: string) => {
    lastCommitRecordedElementDelta = false;
    store.scheduleCapture();
    store.commit(scene.getElementsMapIncludingDeleted(), appState);
    if (
      expectRedoTruncatedOnNextElementCommit &&
      lastCommitRecordedElementDelta
    ) {
      if (!history.isRedoStackEmpty) {
        recordViolation({
          category: "redo-truncation-leak",
          detail: `${phase}: branching element commit failed to clear redoStack (redoStack.length=${history.redoStack.length})`,
        });
      }
      expectRedoTruncatedOnNextElementCommit = false;
    }
  };

  const applyHistoryStep = (
    direction: "undo" | "redo",
    phase: string,
  ): boolean => {
    const res =
      direction === "undo"
        ? history.undo(scene.getElementsMapIncludingDeleted(), appState)
        : history.redo(scene.getElementsMapIncludingDeleted(), appState);
    if (!res) {
      return false;
    }
    const [nextElements, nextAppState] = res;
    scene.replaceAllElements(nextElements);
    appState = nextAppState;
    store.commit(scene.getElementsMapIncludingDeleted(), appState);

    // Check stack entry isolation against live elements (catches history.ts:220!)
    const oppositeStack =
      direction === "undo" ? history.redoStack : history.undoStack;
    const topEntry = oppositeStack[oppositeStack.length - 1];
    const aliasLeak = checkDeltaNotAliasingLiveElements(
      topEntry,
      scene.getElementsMapIncludingDeleted(),
      phase,
    );
    if (aliasLeak) {
      recordViolation(aliasLeak);
    }

    for (const v of checkUniversalInvariants(
      scene.getElementsMapIncludingDeleted(),
      phase,
    )) {
      recordViolation(v);
    }
    return true;
  };

  let appliedOps = 0;
  let undoSteps = 0;
  let redoSteps = 0;
  let jsonRoundTrips = 0;
  let probedCallerImmutability = false;
  let groupCounter = 0;

  try {
    for (let opIdx = 0; opIdx < ops.length; opIdx++) {
      const op = ops[opIdx];
      const phase = `op[${opIdx}]:${op.kind}`;
      const liveElements = scene.getNonDeletedElements();
      const bindables = liveElements.filter(
        (el): el is Ordered<NonDeleted<ExcalidrawBindableElement>> =>
          isBindableElement(el),
      );
      const arrows = liveElements.filter(
        (el): el is Ordered<NonDeleted<ExcalidrawArrowElement>> =>
          isArrowElement(el),
      );
      const elbowArrows = arrows.filter(
        (el): el is Ordered<NonDeleted<ExcalidrawElbowArrowElement>> =>
          isElbowArrow(el),
      );
      const texts = liveElements.filter(
        (el): el is Ordered<NonDeleted<ExcalidrawTextElement>> =>
          isTextElement(el),
      );

      let didMutate = false;

      if (op.kind === "createShape") {
        if (liveElements.length >= 10) {
          continue;
        }
        const newElems: Mutable<NonDeleted<ExcalidrawElement>>[] = [];
        const elSeed = nextElementSeed();

        let createdContainerWithLabelId: string | null = null;

        if (op.shapeType === "text") {
          const t = newTextElement({
            x: op.x,
            y: op.y,
            text: `Text ${opIdx}`,
            fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
            fontSize: 20,
            seed: elSeed,
            version: 1,
            versionNonce: elSeed,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawTextElement>>;
          t.id = nextId("txt");
          newElems.push(t);
        } else if (op.shapeType === "line") {
          const line = newLinearElement({
            type: "line",
            x: op.x,
            y: op.y,
            width: op.width,
            height: op.height,
            angle: op.angle,
            points: [
              pointFrom<LocalPoint>(0, 0),
              pointFrom<LocalPoint>(op.width, op.height),
            ],
            roundness: op.rounded
              ? { type: ROUNDNESS.PROPORTIONAL_RADIUS }
              : null,
            seed: elSeed,
            version: 1,
            versionNonce: elSeed,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
          line.id = nextId("lin");
          newElems.push(line);
        } else {
          const shapeId = nextId(op.shapeType.slice(0, 4));
          const labelId = op.withBoundLabel ? nextId("lbl") : null;
          const shape = newElement({
            type: op.shapeType,
            x: op.x,
            y: op.y,
            width: op.width,
            height: op.height,
            angle: op.angle,
            roundness: op.rounded ? { type: ROUNDNESS.ADAPTIVE_RADIUS } : null,
            boundElements: labelId
              ? [{ id: labelId, type: "text" as const }]
              : null,
            seed: elSeed,
            version: 1,
            versionNonce: elSeed,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawElement>>;
          shape.id = shapeId;
          newElems.push(shape);

          if (labelId) {
            createdContainerWithLabelId = shapeId;
            const label = newTextElement({
              x: op.x + 10,
              y: op.y + 10,
              text: `L${opIdx}`,
              containerId: shapeId,
              fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
              fontSize: 16,
              seed: elSeed + 1,
              version: 1,
              versionNonce: elSeed + 1,
              created: 1,
            }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
            label.id = labelId;
            newElems.push(label);
          }
        }

        scene.replaceAllElements([
          ...scene.getElementsIncludingDeleted(),
          ...newElems,
        ]);
        if (createdContainerWithLabelId) {
          syncBoundLabels(scene, [createdContainerWithLabelId]);
        }
        didMutate = true;
      } else if (op.kind === "createBoundArrow") {
        if (bindables.length === 0 || liveElements.length >= 11) {
          continue;
        }
        const startTarget = bindables[op.startSlot % bindables.length];
        const otherBindables = bindables.filter((b) => b.id !== startTarget.id);
        const endTarget =
          op.bindEnd && otherBindables.length > 0
            ? otherBindables[op.endSlot % otherBindables.length]
            : null;

        const sx = startTarget.x + startTarget.width;
        const sy = startTarget.y + startTarget.height / 2;
        const ex = endTarget ? endTarget.x : sx + op.dx;
        const ey = endTarget ? endTarget.y + endTarget.height / 2 : sy + op.dy;
        const relX = Math.abs(ex - sx) < 20 ? 120 : ex - sx;
        const relY = ey - sy;

        const arrowId = nextId(op.elbowed ? "elb" : "arr");
        const labelId = op.withBoundLabel ? nextId("albl") : null;
        const elSeed = nextElementSeed();
        const arrowPoints: LocalPoint[] = op.elbowed
          ? [
              pointFrom<LocalPoint>(0, 0),
              pointFrom<LocalPoint>(relX / 2, 0),
              pointFrom<LocalPoint>(relX / 2, relY),
              pointFrom<LocalPoint>(relX, relY),
            ]
          : [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(relX, relY)];

        const arrow = newArrowElement({
          type: "arrow",
          x: sx,
          y: sy,
          width: Math.abs(relX),
          height: Math.abs(relY),
          points: arrowPoints,
          endArrowhead: "arrow",
          elbowed: op.elbowed,
          roundness: null,
          boundElements: labelId
            ? [{ id: labelId, type: "text" as const }]
            : null,
          seed: elSeed,
          version: 1,
          versionNonce: elSeed,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
        arrow.id = arrowId;

        const toAdd: ExcalidrawElement[] = [arrow];
        if (labelId) {
          const label = newTextElement({
            x: sx + relX / 2,
            y: sy + relY / 2,
            text: `A${opIdx}`,
            containerId: arrowId,
            fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
            fontSize: 16,
            seed: elSeed + 1,
            version: 1,
            versionNonce: elSeed + 1,
            created: 1,
          }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
          label.id = labelId;
          toAdd.push(label);
        }

        scene.replaceAllElements([
          ...scene.getElementsIncludingDeleted(),
          ...toAdd,
        ]);

        const liveArrow = scene.getNonDeletedElement(arrowId);
        const liveStart = scene.getNonDeletedElement(startTarget.id);
        if (
          liveArrow &&
          isArrowElement(liveArrow) &&
          liveStart &&
          isBindableElement(liveStart)
        ) {
          bindBindingElement(
            liveArrow,
            liveStart,
            op.elbowed ? "orbit" : op.bindMode,
            "start",
            scene,
            appState.zoom,
          );
          if (endTarget) {
            const liveEnd = scene.getNonDeletedElement(endTarget.id);
            if (liveEnd && isBindableElement(liveEnd)) {
              bindBindingElement(
                liveArrow,
                liveEnd,
                op.elbowed ? "orbit" : op.bindMode,
                "end",
                scene,
                appState.zoom,
              );
            }
          }
          updateBoundArrow(liveArrow, scene, scene.getNonDeletedElementsMap());
          if (labelId) {
            syncBoundLabels(scene, [arrowId]);
          }
          didMutate = true;
        }
      } else if (op.kind === "moveElements") {
        // Route drag/translate through REAL dragSelectedElements so bound elbow/simple arrow rules match production 100%
        const movables = liveElements.filter(
          (el) => !(isTextElement(el) && el.containerId !== null),
        );
        if (movables.length === 0) {
          continue;
        }
        const count = Math.min(op.count, movables.length);
        const movedIds = new Set<string>();
        const selectedToDrag: NonDeletedExcalidrawElement[] = [];
        for (let k = 0; k < count; k++) {
          const target = movables[(op.startSlot + k) % movables.length];
          if (!movedIds.has(target.id)) {
            movedIds.add(target.id);
            selectedToDrag.push(target);
          }
        }
        const beforeMoveMap = cloneSceneMapForCallerProbe(
          scene.getElementsMapIncludingDeleted(),
        );
        const pointerDownState = {
          originalElements: new Map<string, NonDeletedExcalidrawElement>(
            scene.getNonDeletedElements().map((el) => [el.id, { ...el }]),
          ),
        } as PointerDownState;
        const nonceBefore = scene.getSceneNonce();

        dragSelectedElements(
          pointerDownState,
          selectedToDrag,
          { x: op.dx, y: op.dy },
          scene,
          { x: 0, y: 0 },
          null,
        );
        syncBoundLabels(scene, Array.from(movedIds));
        const dragChangedScene = scene.getSceneNonce() !== nonceBefore;

        // Probe transactional immutability on a shape-only move delta if a bound arrow was NOT in movedIds
        if (!probedCallerImmutability && movedIds.size === 1) {
          const [singleId] = Array.from(movedIds);
          const movedEl = scene.getNonDeletedElement(singleId);
          const boundArrowRef = (movedEl?.boundElements ?? []).find(
            (b) => b.type === "arrow" && !movedIds.has(b.id),
          );
          if (movedEl && boundArrowRef) {
            probedCallerImmutability = true;
            const singleMoveAfter = cloneSceneMapForCallerProbe(beforeMoveMap);
            const origSingle = singleMoveAfter.get(singleId);
            if (origSingle) {
              singleMoveAfter.set(
                singleId,
                newElementWith(origSingle, {
                  x: origSingle.x + op.dx,
                  y: origSingle.y + op.dy,
                }),
              );
              const singleDelta = ElementsDelta.calculate(
                beforeMoveMap,
                singleMoveAfter,
              );
              const frozenCallerMap =
                cloneSceneMapForCallerProbe(beforeMoveMap);
              const frozenArrow = frozenCallerMap.get(boundArrowRef.id);
              if (frozenArrow) {
                const origX = frozenArrow.x;
                const origY = frozenArrow.y;
                deepFreeze(frozenArrow);
                const opts: ApplyToOptions = {
                  excludedProperties: new Set(["version", "versionNonce"]),
                };
                try {
                  const [nextAfterApply] = singleDelta.applyTo(
                    frozenCallerMap,
                    beforeMoveMap,
                    opts,
                  );
                  if (
                    frozenArrow.x !== origX ||
                    frozenArrow.y !== origY ||
                    nextAfterApply.get(boundArrowRef.id) === frozenArrow
                  ) {
                    recordViolation({
                      category: "caller-immutability",
                      detail: `${phase}: ElementsDelta.applyTo mutated or aliased caller's unchanged bound arrow ${boundArrowRef.id}`,
                    });
                  }
                } catch (err) {
                  recordViolation({
                    category: "caller-immutability",
                    detail: `${phase}: ElementsDelta.applyTo threw when mutating deep-frozen caller bound arrow ${
                      boundArrowRef.id
                    }: ${err instanceof Error ? err.message : String(err)}`,
                  });
                }
              }
            }
          }
        }

        didMutate = dragChangedScene;
      } else if (op.kind === "resizeElement") {
        // Resize shapes, 2-point lines, or non-elbow arrows (excluding bound text)
        const resizables = liveElements.filter(
          (el) =>
            (isBindableElement(el) ||
              (isLinearElement(el) && !isElbowArrow(el))) &&
            !(isTextElement(el) && el.containerId !== null),
        );
        if (resizables.length === 0) {
          continue;
        }
        const origMap = new Map(
          scene.getNonDeletedElements().map((el) => [el.id, { ...el }]),
        ) as ElementsMap;

        if (op.resizeMode === "multiSelect" && resizables.length >= 2) {
          const firstIdx = op.targetSlot % resizables.length;
          const rawSecondIdx = op.secondSlot % resizables.length;
          const secondIdx =
            rawSecondIdx === firstIdx
              ? (firstIdx + 1) % resizables.length
              : rawSecondIdx;
          const selected = [resizables[firstIdx], resizables[secondIdx]];
          resizeMultipleElements(
            selected,
            scene.getNonDeletedElementsMap(),
            op.handle,
            scene,
            origMap,
            {
              nextWidth: op.nextWidth,
              nextHeight: op.nextHeight,
              shouldMaintainAspectRatio: op.maintainAspectRatio,
            },
          );
          didMutate = true;
        } else {
          const target = resizables[op.targetSlot % resizables.length];
          const origTarget = { ...target };
          let resolvedW = op.nextWidth;
          let resolvedH = op.nextHeight;

          if (op.resizeMode === "singleFromPointer") {
            const computed = getNextSingleWidthAndHeightFromPointer(
              target,
              origTarget,
              op.handle,
              origTarget.x + op.nextWidth,
              origTarget.y + op.nextHeight,
              {
                shouldMaintainAspectRatio: op.maintainAspectRatio,
              },
            );
            if (
              !Number.isFinite(computed.nextWidth) ||
              !Number.isFinite(computed.nextHeight)
            ) {
              recordViolation({
                category: "non-finite-coord",
                detail: `${phase}: getNextSingleWidthAndHeightFromPointer returned non-finite (${computed.nextWidth}, ${computed.nextHeight}) for ${target.id} (w=${target.width}, h=${target.height})`,
              });
              continue;
            }
            resolvedW = computed.nextWidth;
            resolvedH = computed.nextHeight;
          }

          resizeSingleElement(
            resolvedW,
            resolvedH,
            target,
            origTarget,
            origMap,
            scene,
            op.handle,
            {
              shouldMaintainAspectRatio: op.maintainAspectRatio,
            },
          );
          didMutate = true;
        }
      } else if (op.kind === "rotateElements") {
        const rotatables = liveElements.filter(
          (el) =>
            !isElbowArrow(el) &&
            !(isTextElement(el) && el.containerId !== null),
        );
        if (rotatables.length === 0) {
          continue;
        }
        const primary = rotatables[op.targetSlot % rotatables.length];
        const targets: NonDeletedExcalidrawElement[] =
          op.includeGroup && primary.groupIds.length > 0
            ? rotatables.filter((el) =>
                el.groupIds.includes(primary.groupIds[0]),
              )
            : [primary];

        for (const t of targets) {
          // Match production rotateSingleElement (`resizeElements.ts:247-258`):
          // rotating a bound arrow always unbinds both ends first.
          if (isArrowElement(t)) {
            if (t.startBinding) {
              unbindBindingElement(t, "start", scene);
            }
            if (t.endBinding) {
              unbindBindingElement(t, "end", scene);
            }
          }
          scene.mutateElement(t, {
            angle: ((t.angle + op.deltaAngle) % (Math.PI * 2)) as Radians,
          });
          updateBoundElements(t, scene, { simultaneouslyUpdated: targets });
        }
        syncBoundLabels(
          scene,
          targets.map((t) => t.id),
        );
        didMutate = targets.length > 0;
      } else if (op.kind === "groupOrUngroup") {
        const groupables = liveElements.filter(
          (el) => !(isTextElement(el) && el.containerId !== null),
        );
        if (groupables.length < 2) {
          continue;
        }
        const a = groupables[op.slotA % groupables.length];
        const b =
          groupables[
            op.slotB % (groupables.length - 1) === op.slotA % groupables.length
              ? (op.slotA + 1) % groupables.length
              : op.slotB % groupables.length
          ];
        if (a.id === b.id) {
          continue;
        }

        if (op.mode === "ungroup") {
          if (a.groupIds.length === 0) {
            continue;
          }
          const outerGroup = a.groupIds[a.groupIds.length - 1];
          for (const el of groupables) {
            if (el.groupIds.includes(outerGroup)) {
              scene.mutateElement(el, {
                groupIds: el.groupIds.filter((g) => g !== outerGroup),
              });
            }
          }
          didMutate = true;
        } else {
          const gid = `g-${seed}-${groupCounter++}`;
          scene.mutateElement(a, { groupIds: [...a.groupIds, gid] });
          scene.mutateElement(b, { groupIds: [...b.groupIds, gid] });
          if (op.mode === "nestedGroup") {
            const outerGid = `g-${seed}-${groupCounter++}`;
            scene.mutateElement(a, { groupIds: [...a.groupIds, outerGid] });
            scene.mutateElement(b, { groupIds: [...b.groupIds, outerGid] });
          }
          didMutate = true;
        }
      } else if (op.kind === "editText") {
        if (texts.length === 0) {
          continue;
        }
        const t = texts[op.targetSlot % texts.length];
        scene.mutateElement(t, {
          text: op.nextText,
          originalText: op.nextText,
        });
        const container = t.containerId
          ? scene.getNonDeletedElement(t.containerId) ?? null
          : null;
        const bindableTarget = container ?? t;
        const prevWidth = bindableTarget.width;
        const prevHeight = bindableTarget.height;
        redrawTextBoundingBox(t, container, scene);
        if (
          isBindableElement(bindableTarget) &&
          (bindableTarget.width !== prevWidth ||
            bindableTarget.height !== prevHeight)
        ) {
          updateBoundElements(bindableTarget, scene);
        }
        didMutate = true;
      } else if (op.kind === "elbowFixedSegment") {
        if (elbowArrows.length === 0) {
          continue;
        }
        const elbow = elbowArrows[op.targetSlot % elbowArrows.length];
        const liveMap = scene.getNonDeletedElementsMap();

        if (op.action === "clearNull") {
          if (elbow.fixedSegments && elbow.fixedSegments.length > 0) {
            mutateElement(elbow, liveMap, { fixedSegments: null });
            syncBoundLabels(scene, [elbow.id]);
            didMutate = true;
          }
        } else if (op.action === "releaseOne") {
          if (elbow.fixedSegments && elbow.fixedSegments.length >= 2) {
            const remaining = deepFreeze(
              elbow.fixedSegments.slice(1).map((seg) => ({
                index: seg.index,
                start: pointFrom<LocalPoint>(seg.start[0], seg.start[1]),
                end: pointFrom<LocalPoint>(seg.end[0], seg.end[1]),
              })),
            );
            const routed = updateElbowArrowPoints(elbow, liveMap, {
              fixedSegments: remaining,
            });
            scene.mutateElement<ExcalidrawElbowArrowElement>(elbow, routed);
            syncBoundLabels(scene, [elbow.id]);
            didMutate = true;
          }
        } else if (elbow.points.length >= 4) {
          const buildShiftedSegment = (
            segIndex: number,
            shiftAmt: number,
          ): FixedSegment => {
            const pA = elbow.points[segIndex - 1];
            const pB = elbow.points[segIndex];
            const isVertical =
              Math.abs(pA[0] - pB[0]) < Math.abs(pA[1] - pB[1]);
            if (isVertical) {
              // Match linearElementEditor.ts:2328-2338: assign one shared orthogonal X to both endpoints
              const sharedX = pA[0] + shiftAmt;
              return {
                index: segIndex,
                start: pointFrom<LocalPoint>(sharedX, pA[1]),
                end: pointFrom<LocalPoint>(sharedX, pB[1]),
              };
            }
            const sharedY = pA[1] + shiftAmt;
            return {
              index: segIndex,
              start: pointFrom<LocalPoint>(pA[0], sharedY),
              end: pointFrom<LocalPoint>(pB[0], sharedY),
            };
          };

          const existing = elbow.fixedSegments ?? [];
          let nextFixed: FixedSegment[];

          if (elbow.points.length >= 5 && existing.length === 1) {
            // Append a 2nd distinct interior segment so handleSegmentRelease ("releaseOne") fires frequently
            const usedIndex = existing[0].index;
            let secondIndex = -1;
            for (let idx = 2; idx <= elbow.points.length - 2; idx++) {
              if (idx !== usedIndex) {
                secondIndex = idx;
                break;
              }
            }
            if (secondIndex !== -1) {
              const firstCloned: FixedSegment = {
                index: existing[0].index,
                start: pointFrom<LocalPoint>(
                  existing[0].start[0],
                  existing[0].start[1],
                ),
                end: pointFrom<LocalPoint>(
                  existing[0].end[0],
                  existing[0].end[1],
                ),
              };
              nextFixed = [
                firstCloned,
                buildShiftedSegment(secondIndex, op.shift),
              ].sort((a, b) => a.index - b.index);
            } else {
              nextFixed = [buildShiftedSegment(2, op.shift)];
            }
          } else if (
            elbow.points.length >= 5 &&
            existing.length === 0 &&
            Math.abs(op.shift) % 2 === 1
          ) {
            nextFixed = [
              buildShiftedSegment(2, op.shift),
              buildShiftedSegment(3, -op.shift),
            ];
          } else {
            nextFixed = [buildShiftedSegment(2, op.shift)];
          }

          const frozenNext = deepFreeze(nextFixed);
          scene.mutateElement(elbow, { fixedSegments: frozenNext });
          syncBoundLabels(scene, [elbow.id]);
          didMutate = true;
        }
      } else if (op.kind === "deleteElement") {
        if (op.deleteMode === "deleteAllLinearPoints") {
          if (arrows.length === 0) {
            continue;
          }
          const targetArrow = arrows[op.targetSlot % arrows.length];
          const editor = new LinearElementEditor(
            targetArrow,
            scene.getNonDeletedElementsMap(),
            true,
          );
          (editor as Mutable<LinearElementEditor>).selectedPointsIndices =
            targetArrow.points.map((_, idx) => idx);
          appState = {
            ...appState,
            selectedElementIds: { [targetArrow.id]: true },
            selectedLinearElement: editor,
          };

          const rawRes = actionDeleteSelected.perform(
            scene.getElementsIncludingDeleted(),
            appState,
            null,
            appForActions,
          );
          if (isSyncActionResult(rawRes) && rawRes.elements) {
            scene.replaceAllElements(rawRes.elements);
            if (rawRes.appState) {
              appState = { ...appState, ...rawRes.appState };
            }
            didMutate = true;
          }
        } else {
          // Route standard soft-delete through REAL actionDeleteSelected.perform(...)
          const deletables = liveElements.filter(
            (el) => !(isTextElement(el) && el.containerId !== null),
          );
          if (deletables.length === 0) {
            continue;
          }
          const target = deletables[op.targetSlot % deletables.length];
          appState = {
            ...appState,
            selectedElementIds: { [target.id]: true },
            selectedLinearElement: null,
          };
          const rawRes = actionDeleteSelected.perform(
            scene.getElementsIncludingDeleted(),
            appState,
            null,
            appForActions,
          );
          if (isSyncActionResult(rawRes) && rawRes.elements) {
            scene.replaceAllElements(rawRes.elements);
            if (rawRes.appState) {
              appState = { ...appState, ...rawRes.appState };
            }
            didMutate = true;
          }
        }
      } else if (op.kind === "changeArrowType") {
        if (arrows.length === 0) {
          continue;
        }
        const targetArrow = arrows[op.targetSlot % arrows.length];
        appState = {
          ...appState,
          selectedElementIds: { [targetArrow.id]: true },
          selectedLinearElement: null,
        };
        const rawRes = actionChangeArrowType.perform(
          scene.getElementsIncludingDeleted(),
          appState,
          op.arrowType,
          appForActions,
        );
        if (isSyncActionResult(rawRes) && rawRes.elements) {
          scene.replaceAllElements(rawRes.elements);
          if (rawRes.appState) {
            appState = { ...appState, ...rawRes.appState };
          }
          syncBoundLabels(scene, [targetArrow.id]);
          didMutate = true;
        }
      } else if (op.kind === "partialUndoAndBranch") {
        for (let u = 0; u < op.steps && !history.isUndoStackEmpty; u++) {
          if (applyHistoryStep("undo", `${phase}.undo[${u}]`)) {
            undoSteps++;
          }
        }
        if (op.redoBeforeBranch && !history.isRedoStackEmpty) {
          if (applyHistoryStep("redo", `${phase}.redoBeforeBranch`)) {
            redoSteps++;
          }
        }
        if (!history.isRedoStackEmpty) {
          expectRedoTruncatedOnNextElementCommit = true;
        }
        continue;
      } else if (op.kind === "storeClearCheck") {
        const scratchScene = new Scene(scene.getElementsIncludingDeleted());
        const scratchState = createAppState();
        const { appForStore: scratchApp } = createMockAppPair(
          scratchScene,
          () => scratchState,
          () => {},
        );
        const scratchStore = new Store(scratchApp);
        scratchStore.scheduleAction(CaptureUpdateAction.NEVER);
        scratchStore.commit(
          scratchScene.getElementsMapIncludingDeleted(),
          scratchState,
        );
        let leaked = 0;
        scratchStore.onDurableIncrementEmitter.on(() => {
          leaked++;
        });
        const firstEl = scratchScene.getElementsIncludingDeleted()[0];
        if (firstEl) {
          scratchStore.scheduleMicroAction({
            action: CaptureUpdateAction.IMMEDIATELY,
            elements: [newElementWith(firstEl, { x: firstEl.x + 123 })],
            appState: scratchState,
          });
          scratchStore.clear();
          scratchStore.commit(undefined, undefined);
          if (leaked > 0 || scratchStore.snapshot.elements.size > 0) {
            recordViolation({
              category: "store-clear-leak",
              detail: `${phase}: Store.clear() leaked ${leaked} micro-action increment(s) and snapshot.size=${scratchStore.snapshot.elements.size}`,
            });
          }
        }
        continue;
      }

      if (didMutate) {
        appliedOps++;
        commitCurrent(phase);
        for (const v of checkUniversalInvariants(
          scene.getElementsMapIncludingDeleted(),
          phase,
        )) {
          recordViolation(v);
        }
        jsonRoundTrips++;
        const stepJsonViolation = checkJsonRoundTrip(
          scene.getElementsIncludingDeleted(),
          appState,
          phase,
        );
        if (stepJsonViolation) {
          recordViolation(stepJsonViolation);
        }
      }
    }

    // Capture frozen ground-truth final state Sk and any pre-existing abandoned
    // redoStack entries (e.g., when partialUndoAndBranch was the last op) so
    // Phase 2 stops cleanly at Sk instead of redoing past Sk into abandoned futures.
    const skSnapshot = captureFrozenSnapshot(
      scene.getElementsMapIncludingDeleted(),
    );
    const preFullUndoRedoStackLen = history.redoStack.length;

    // Phase 1: Full Undo (K -> 0)
    let safetyUndo = 0;
    let fullUndoCount = 0;
    while (!history.isUndoStackEmpty && safetyUndo < 64) {
      safetyUndo++;
      if (applyHistoryStep("undo", `fullUndo[${safetyUndo}]`)) {
        undoSteps++;
        fullUndoCount++;
      }
    }

    const afterFullUndo = captureFrozenSnapshot(
      scene.getElementsMapIncludingDeleted(),
    );
    const undoDiff = diffSnapshots(afterFullUndo, s0Snapshot);
    if (undoDiff) {
      recordViolation({
        category: "undo-state-mismatch",
        detail: `Full Undo != S0: ${undoDiff}`,
      });
    }
    jsonRoundTrips++;
    const postUndoJsonViolation = checkJsonRoundTrip(
      scene.getElementsIncludingDeleted(),
      appState,
      "postFullUndo(S0)",
    );
    if (postUndoJsonViolation) {
      recordViolation(postUndoJsonViolation);
    }

    // Phase 2: Full Redo (0 -> K) — replay only the entries undone in Phase 1
    for (
      let r = 0;
      r < fullUndoCount && history.redoStack.length > preFullUndoRedoStackLen;
      r++
    ) {
      if (applyHistoryStep("redo", `fullRedo[${r + 1}]`)) {
        redoSteps++;
      }
    }

    const afterFullRedo = captureFrozenSnapshot(
      scene.getElementsMapIncludingDeleted(),
    );
    const redoDiff = diffSnapshots(afterFullRedo, skSnapshot);
    if (redoDiff) {
      recordViolation({
        category: "redo-state-mismatch",
        detail: `Full Redo != Sk: ${redoDiff}`,
      });
    }
    jsonRoundTrips++;
    const postRedoJsonViolation = checkJsonRoundTrip(
      scene.getElementsIncludingDeleted(),
      appState,
      "postFullRedo(Sk)",
    );
    if (postRedoJsonViolation) {
      recordViolation(postRedoJsonViolation);
    }
  } catch (err) {
    recordViolation({
      category: "thrown-exception",
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  return { violations, appliedOps, undoSteps, redoSteps, jsonRoundTrips };
};

// -----------------------------------------------------------------------------
// Automatic Delta-Debugging Minimal-Counterexample Shrinker (ddmin)
// -----------------------------------------------------------------------------

const shrinkFailingSequence = <T>(
  items: readonly T[],
  failsPredicate: (candidate: readonly T[]) => boolean,
): readonly T[] => {
  if (items.length <= 1 || !failsPredicate(items)) {
    return items;
  }

  let current = [...items];
  let granularity = 2;

  while (current.length >= 2) {
    const chunkSize = Math.ceil(current.length / granularity);
    let reduced = false;

    // 1. Try keeping only a single chunk (fast binary reduction)
    for (let i = 0; i < current.length; i += chunkSize) {
      const subset = current.slice(i, i + chunkSize);
      if (subset.length < current.length && failsPredicate(subset)) {
        current = subset;
        granularity = 2;
        reduced = true;
        break;
      }
    }
    if (reduced) {
      continue;
    }

    // 2. Try removing one chunk (complement reduction)
    for (let i = 0; i < current.length; i += chunkSize) {
      const complement = [
        ...current.slice(0, i),
        ...current.slice(i + chunkSize),
      ];
      if (
        complement.length > 0 &&
        complement.length < current.length &&
        failsPredicate(complement)
      ) {
        current = complement;
        granularity = Math.max(granularity - 1, 2);
        reduced = true;
        break;
      }
    }
    if (reduced) {
      continue;
    }

    if (granularity < current.length) {
      granularity = Math.min(current.length, granularity * 2);
    } else {
      break;
    }
  }

  // Final single-element greedy pass guarantees 1-minimality
  let changed = true;
  while (changed && current.length > 1) {
    changed = false;
    for (let i = 0; i < current.length; i++) {
      const withoutI = [...current.slice(0, i), ...current.slice(i + 1)];
      if (failsPredicate(withoutI)) {
        current = withoutI;
        changed = true;
        break;
      }
    }
  }

  return current;
};

// -----------------------------------------------------------------------------
// Test Suites
// -----------------------------------------------------------------------------

describe("Undo/Redo State-Machine Fuzzer (2,000+ Sequences + ddmin Shrinker) & P0/P1 Integrity Suite", () => {
  afterEach(() => {
    ShapeCache.destroy();
  });

  describe("1. Focused P0/P1 History, Store & Action Data-Integrity Repro Tests", () => {
    it("History.perform isolates redoStack from subsequent live in-place mutations on undone elbow arrows (history.ts:220)", () => {
      const initialFixed: FixedSegment[] = [
        {
          index: 2,
          start: pointFrom<LocalPoint>(110, 0),
          end: pointFrom<LocalPoint>(110, 140),
        },
      ];
      const movedFixed: FixedSegment[] = [
        {
          index: 2,
          start: pointFrom<LocalPoint>(145, 0),
          end: pointFrom<LocalPoint>(145, 140),
        },
      ];

      const elbow0 = newArrowElement({
        type: "arrow",
        x: 0,
        y: 0,
        width: 220,
        height: 140,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(110, 0),
          pointFrom<LocalPoint>(110, 140),
          pointFrom<LocalPoint>(220, 140),
        ],
        fixedSegments: initialFixed,
        endArrowhead: "arrow",
        elbowed: true,
        seed: 1001,
        version: 1,
        versionNonce: 1001,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawElbowArrowElement>>;
      elbow0.id = "hist-iso-elbow";

      const scene = new Scene(syncInvalidIndices([elbow0]));
      let appState = createAppState();
      const { appForStore } = createMockAppPair(
        scene,
        () => appState,
        (next) => {
          appState = next;
        },
      );
      const store = new Store(appForStore);
      const history = new History(store);
      store.onDurableIncrementEmitter.on((inc) => history.record(inc.delta));
      store.scheduleAction(CaptureUpdateAction.NEVER);
      store.commit(scene.getElementsMapIncludingDeleted(), appState);
      history.clear();

      // Step 1: Move fixed segment from x=110 to x=145 and record
      const live0 = scene
        .getElementsMapIncludingDeleted()
        .get(elbow0.id) as Ordered<ExcalidrawElbowArrowElement>;
      const elbow1 = newElementWith(live0, {
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(145, 0),
          pointFrom<LocalPoint>(145, 140),
          pointFrom<LocalPoint>(220, 140),
        ],
        fixedSegments: movedFixed,
      });
      scene.replaceAllElements([elbow1]);
      store.scheduleCapture();
      store.commit(scene.getElementsMapIncludingDeleted(), appState);
      expect(history.undoStack).toHaveLength(1);

      // Step 2: Undo back to x=110
      const undoRes = history.undo(
        scene.getElementsMapIncludingDeleted(),
        appState,
      );
      expect(undoRes).toBeDefined();
      const [undoneMap, undoneState] = undoRes!;
      scene.replaceAllElements(undoneMap);
      appState = undoneState;
      store.commit(scene.getElementsMapIncludingDeleted(), appState);
      expect(history.redoStack).toHaveLength(1);

      // Stack entry MUST NOT alias live element's fixedSegments or points
      const liveUndone = scene
        .getElementsMapIncludingDeleted()
        .get(elbow0.id) as Mutable<Ordered<ExcalidrawElbowArrowElement>>;
      const aliasLeak = checkDeltaNotAliasingLiveElements(
        history.redoStack[0],
        scene.getElementsMapIncludingDeleted(),
        "after-undo",
      );
      expect(aliasLeak).toBeNull();

      // Mutate the live element's fixedSegments & points in place (simulating elbowArrow.ts live drag)
      const mutableSegs = liveUndone.fixedSegments ?? [];
      expect(mutableSegs.length).toBeGreaterThan(0);
      Reflect.set(mutableSegs[0].start, 0, 9999);
      Reflect.set(liveUndone.points[1], 0, 9999);

      // Redo -> Undo again MUST restore original x=110 (NEVER 9999!)
      const redoRes = history.redo(
        scene.getElementsMapIncludingDeleted(),
        appState,
      );
      expect(redoRes).toBeDefined();
      const [redoneMap, redoneState] = redoRes!;
      scene.replaceAllElements(redoneMap);
      appState = redoneState;
      store.commit(scene.getElementsMapIncludingDeleted(), appState);

      const undo2Res = history.undo(
        scene.getElementsMapIncludingDeleted(),
        appState,
      );
      expect(undo2Res).toBeDefined();
      const [undone2Map] = undo2Res!;
      const finalElbow = undone2Map.get(
        elbow0.id,
      ) as ExcalidrawElbowArrowElement;
      expect(finalElbow.fixedSegments?.[0].start[0]).toBeCloseTo(110, 4);
      expect(finalElbow.points[1][0]).toBeCloseTo(110, 4);
    });

    it("Store.clear() discards pending scheduledMicroActions so commit() emits zero stale increments (store.ts:206-209)", () => {
      const rect = newElement({
        type: "rectangle",
        x: 10,
        y: 20,
        width: 100,
        height: 80,
        seed: 1101,
        version: 1,
        versionNonce: 1101,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rect.id = "store-clear-rect";

      const scene = new Scene(syncInvalidIndices([rect]));
      let appState = createAppState();
      const { appForStore } = createMockAppPair(
        scene,
        () => appState,
        (next) => {
          appState = next;
        },
      );
      const store = new Store(appForStore);
      store.scheduleAction(CaptureUpdateAction.NEVER);
      store.commit(scene.getElementsMapIncludingDeleted(), appState);

      let durableCount = 0;
      let totalCount = 0;
      store.onDurableIncrementEmitter.on(() => {
        durableCount++;
      });
      store.onStoreIncrementEmitter.on(() => {
        totalCount++;
      });

      const orderedRect = scene.getElementsIncludingDeleted()[0];
      store.scheduleMicroAction({
        action: CaptureUpdateAction.IMMEDIATELY,
        elements: [newElementWith(orderedRect, { x: 400 })],
        appState,
      });

      // Clear store before next commit (e.g. loading a brand-new empty scene)
      store.clear();
      store.commit(undefined, undefined);

      expect(durableCount).toBe(0);
      expect(totalCount).toBe(0);
      expect(store.snapshot.elements.size).toBe(0);
    });

    it("actionDeleteSelected all-points linear delete cleans bound text label AND both bound target shapes' boundElements (actionDeleteSelected.tsx:243-260)", () => {
      const rectA = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 100,
        height: 80,
        boundElements: [{ id: "del-lin-arrow", type: "arrow" }],
        seed: 1201,
        version: 1,
        versionNonce: 1201,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rectA.id = "del-lin-rect-a";

      const rectB = newElement({
        type: "rectangle",
        x: 320,
        y: 0,
        width: 100,
        height: 80,
        boundElements: [{ id: "del-lin-arrow", type: "arrow" }],
        seed: 1202,
        version: 1,
        versionNonce: 1202,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rectB.id = "del-lin-rect-b";

      const arrow = newArrowElement({
        type: "arrow",
        x: 106,
        y: 40,
        width: 208,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(208, 0)],
        endArrowhead: "arrow",
        boundElements: [{ id: "del-lin-label", type: "text" }],
        seed: 1203,
        version: 1,
        versionNonce: 1203,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arrow.id = "del-lin-arrow";
      arrow.startBinding = {
        elementId: rectA.id,
        fixedPoint: [1, 0.5],
        mode: "orbit",
      };
      arrow.endBinding = {
        elementId: rectB.id,
        fixedPoint: [0, 0.5],
        mode: "orbit",
      };

      const label = newTextElement({
        x: 180,
        y: 25,
        text: "Connector Label",
        containerId: arrow.id,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 16,
        seed: 1204,
        version: 1,
        versionNonce: 1204,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      label.id = "del-lin-label";

      const scene = new Scene(syncInvalidIndices([rectA, rectB, arrow, label]));
      const editor = new LinearElementEditor(
        scene.getNonDeletedElement(
          arrow.id,
        ) as NonDeleted<ExcalidrawArrowElement>,
        scene.getNonDeletedElementsMap(),
        true,
      );
      (editor as Mutable<LinearElementEditor>).selectedPointsIndices = [0, 1];

      let appState = createAppState({
        selectedElementIds: { [arrow.id]: true },
        selectedLinearElement: editor,
      });
      const { appForActions } = createMockAppPair(
        scene,
        () => appState,
        (next) => {
          appState = next;
        },
      );

      const rawRes = actionDeleteSelected.perform(
        scene.getElementsIncludingDeleted(),
        appState,
        null,
        appForActions,
      );
      expect(isSyncActionResult(rawRes)).toBe(true);
      if (isSyncActionResult(rawRes)) {
        expect(rawRes.elements).toBeDefined();
        const nextMap = arrayToMap(rawRes.elements ?? []);
        const nextArrow = nextMap.get(arrow.id);
        const nextLabel = nextMap.get(label.id);
        const nextRectA = nextMap.get(rectA.id);
        const nextRectB = nextMap.get(rectB.id);

        expect(nextArrow?.isDeleted).toBe(true);
        expect(nextLabel?.isDeleted).toBe(true);
        expect(
          (nextRectA?.boundElements ?? []).some((b) => b.id === arrow.id),
        ).toBe(false);
        expect(
          (nextRectB?.boundElements ?? []).some((b) => b.id === arrow.id),
        ).toBe(false);
        expect(rawRes.appState?.selectedLinearElement).toBeNull();
      }
    });

    it("actionDeleteSelected deletes whole linear element when remaining points < 2 (or elbow endpoint deleted) and clamps selectedPointsIndices on multi-point delete", () => {
      const makeBoundArrowScene = (points: LocalPoint[], elbowed = false) => {
        const rectA = newElement({
          type: "rectangle",
          x: 0,
          y: 0,
          width: 100,
          height: 80,
          boundElements: [{ id: "del-rem-arrow", type: "arrow" }],
          seed: 1211,
          version: 1,
          versionNonce: 1211,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        rectA.id = "del-rem-rect-a";

        const rectB = newElement({
          type: "rectangle",
          x: 320,
          y: 0,
          width: 100,
          height: 80,
          boundElements: [{ id: "del-rem-arrow", type: "arrow" }],
          seed: 1212,
          version: 1,
          versionNonce: 1212,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        rectB.id = "del-rem-rect-b";

        const arrow = newArrowElement({
          type: "arrow",
          x: 106,
          y: 40,
          width: 208,
          height: 0,
          points,
          elbowed,
          endArrowhead: "arrow",
          boundElements: [{ id: "del-rem-label", type: "text" }],
          seed: 1213,
          version: 1,
          versionNonce: 1213,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
        arrow.id = "del-rem-arrow";
        arrow.startBinding = {
          elementId: rectA.id,
          fixedPoint: [1, 0.5],
          mode: "orbit",
        };
        arrow.endBinding = {
          elementId: rectB.id,
          fixedPoint: [0, 0.5],
          mode: "orbit",
        };

        const label = newTextElement({
          x: 180,
          y: 25,
          text: "Edge",
          containerId: arrow.id,
          fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
          fontSize: 16,
          seed: 1214,
          version: 1,
          versionNonce: 1214,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
        label.id = "del-rem-label";

        const scene = new Scene(
          syncInvalidIndices([rectA, rectB, arrow, label]),
        );
        return { scene, rectA, rectB, arrow, label };
      };

      // Case 1: 2-point arrow, deleting 1 point ([1]) -> remaining < 2 -> delete whole arrow + label + clean bindings
      {
        const { scene, rectA, rectB, arrow, label } = makeBoundArrowScene([
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(208, 0),
        ]);
        const editor = new LinearElementEditor(
          scene.getNonDeletedElement(
            arrow.id,
          ) as NonDeleted<ExcalidrawArrowElement>,
          scene.getNonDeletedElementsMap(),
          true,
        );
        (editor as Mutable<LinearElementEditor>).selectedPointsIndices = [1];

        let appState = createAppState({
          selectedElementIds: { [arrow.id]: true },
          selectedLinearElement: editor,
        });
        const { appForActions } = createMockAppPair(
          scene,
          () => appState,
          (next) => {
            appState = next;
          },
        );

        const res = actionDeleteSelected.perform(
          scene.getElementsIncludingDeleted(),
          appState,
          null,
          appForActions,
        );
        expect(isSyncActionResult(res)).toBe(true);
        if (isSyncActionResult(res)) {
          const nextMap = arrayToMap(res.elements ?? []);
          expect(nextMap.get(arrow.id)?.isDeleted).toBe(true);
          expect(nextMap.get(label.id)?.isDeleted).toBe(true);
          expect(
            (nextMap.get(rectA.id)?.boundElements ?? []).some(
              (b) => b.id === arrow.id,
            ),
          ).toBe(false);
          expect(
            (nextMap.get(rectB.id)?.boundElements ?? []).some(
              (b) => b.id === arrow.id,
            ),
          ).toBe(false);
          expect(res.appState?.selectedLinearElement).toBeNull();
          expect(res.appState?.selectedElementIds?.[arrow.id]).toBeUndefined();
        }
      }

      // Case 2: 3-point arrow, deleting 2 points ([0, 1]) -> remaining = 1 < 2 -> delete whole arrow
      {
        const { scene, rectA, rectB, arrow, label } = makeBoundArrowScene([
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(104, 60),
          pointFrom<LocalPoint>(208, 0),
        ]);
        const editor = new LinearElementEditor(
          scene.getNonDeletedElement(
            arrow.id,
          ) as NonDeleted<ExcalidrawArrowElement>,
          scene.getNonDeletedElementsMap(),
          true,
        );
        (editor as Mutable<LinearElementEditor>).selectedPointsIndices = [0, 1];

        let appState = createAppState({
          selectedElementIds: { [arrow.id]: true },
          selectedLinearElement: editor,
        });
        const { appForActions } = createMockAppPair(
          scene,
          () => appState,
          (next) => {
            appState = next;
          },
        );

        const res = actionDeleteSelected.perform(
          scene.getElementsIncludingDeleted(),
          appState,
          null,
          appForActions,
        );
        expect(isSyncActionResult(res)).toBe(true);
        if (isSyncActionResult(res)) {
          const nextMap = arrayToMap(res.elements ?? []);
          expect(nextMap.get(arrow.id)?.isDeleted).toBe(true);
          expect(nextMap.get(label.id)?.isDeleted).toBe(true);
          expect(nextMap.get(rectA.id)?.boundElements ?? []).toEqual([]);
          expect(nextMap.get(rectB.id)?.boundElements ?? []).toEqual([]);
          expect(res.appState?.selectedLinearElement).toBeNull();
        }
      }

      // Case 3: 4-point elbow arrow, deleting endpoint [0] -> delete whole elbow arrow + bindings
      {
        const { scene, rectA, rectB, arrow, label } = makeBoundArrowScene(
          [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(104, 0),
            pointFrom<LocalPoint>(104, 50),
            pointFrom<LocalPoint>(208, 50),
          ],
          true,
        );
        const editor = new LinearElementEditor(
          scene.getNonDeletedElement(
            arrow.id,
          ) as NonDeleted<ExcalidrawArrowElement>,
          scene.getNonDeletedElementsMap(),
          true,
        );
        (editor as Mutable<LinearElementEditor>).selectedPointsIndices = [0];

        let appState = createAppState({
          selectedElementIds: { [arrow.id]: true },
          selectedLinearElement: editor,
        });
        const { appForActions } = createMockAppPair(
          scene,
          () => appState,
          (next) => {
            appState = next;
          },
        );

        const res = actionDeleteSelected.perform(
          scene.getElementsIncludingDeleted(),
          appState,
          null,
          appForActions,
        );
        expect(isSyncActionResult(res)).toBe(true);
        if (isSyncActionResult(res)) {
          const nextMap = arrayToMap(res.elements ?? []);
          expect(nextMap.get(arrow.id)?.isDeleted).toBe(true);
          expect(nextMap.get(label.id)?.isDeleted).toBe(true);
          expect(nextMap.get(rectA.id)?.boundElements ?? []).toEqual([]);
          expect(nextMap.get(rectB.id)?.boundElements ?? []).toEqual([]);
          expect(res.appState?.selectedLinearElement).toBeNull();
        }
      }

      // Case 4: 4-point line, deleting unsorted [3, 2] -> remaining = 2 -> selectedPointsIndices clamped to [1]
      {
        const line = newLinearElement({
          type: "line",
          x: 0,
          y: 0,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(50, 0),
            pointFrom<LocalPoint>(100, 50),
            pointFrom<LocalPoint>(150, 50),
          ],
          seed: 1215,
          version: 1,
          versionNonce: 1215,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
        line.id = "del-clamp-line";
        const scene = new Scene(syncInvalidIndices([line]));
        const editor = new LinearElementEditor(
          scene.getNonDeletedElement(
            line.id,
          ) as NonDeleted<ExcalidrawLineElement>,
          scene.getNonDeletedElementsMap(),
          true,
        );
        (editor as Mutable<LinearElementEditor>).selectedPointsIndices = [3, 2];

        let appState = createAppState({
          selectedElementIds: { [line.id]: true },
          selectedLinearElement: editor,
        });
        const { appForActions } = createMockAppPair(
          scene,
          () => appState,
          (next) => {
            appState = next;
          },
        );

        const res = actionDeleteSelected.perform(
          scene.getElementsIncludingDeleted(),
          appState,
          null,
          appForActions,
        );
        expect(isSyncActionResult(res)).toBe(true);
        if (isSyncActionResult(res)) {
          expect(line.points).toHaveLength(2);
          expect(
            res.appState?.selectedLinearElement?.selectedPointsIndices,
          ).toEqual([1]);
        }
      }

      // Case 5 (Blocker #1): 6-point elbow arrow deleting middle point [4] re-routes down to 2 points ->
      // selectedPointsIndices must clamp to post-delete linearElement.points.length - 1 (<= 1, never out-of-bounds [3])
      {
        const elbow = newArrowElement({
          type: "arrow",
          x: 0,
          y: 0,
          width: 200,
          height: 0,
          elbowed: true,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(50, 0),
            pointFrom<LocalPoint>(50, 50),
            pointFrom<LocalPoint>(150, 50),
            pointFrom<LocalPoint>(150, 0),
            pointFrom<LocalPoint>(200, 0),
          ],
          seed: 1216,
          version: 1,
          versionNonce: 1216,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
        elbow.id = "del-clamp-elbow";
        const scene = new Scene(syncInvalidIndices([elbow]));
        const editor = new LinearElementEditor(
          scene.getNonDeletedElement(
            elbow.id,
          ) as NonDeleted<ExcalidrawArrowElement>,
          scene.getNonDeletedElementsMap(),
          true,
        );
        (editor as Mutable<LinearElementEditor>).selectedPointsIndices = [4];

        let appState = createAppState({
          selectedElementIds: { [elbow.id]: true },
          selectedLinearElement: editor,
        });
        const { appForActions } = createMockAppPair(
          scene,
          () => appState,
          (next) => {
            appState = next;
          },
        );

        const res = actionDeleteSelected.perform(
          scene.getElementsIncludingDeleted(),
          appState,
          null,
          appForActions,
        );
        expect(isSyncActionResult(res)).toBe(true);
        if (isSyncActionResult(res)) {
          const nextSelected =
            res.appState?.selectedLinearElement?.selectedPointsIndices ?? [];
          expect(nextSelected).toHaveLength(1);
          expect(nextSelected[0]).toBeLessThan(elbow.points.length);
          expect(nextSelected[0]).toBeGreaterThanOrEqual(0);
        }
      }

      // Case 6 (Blocker #2): Closed triangle polygon [P0, P1, P2, P0], box-selecting closed corner [0, 3]
      // leaves only 2 points (< 3 min for polygon) -> delete whole polygon instead of 0x0 [[0,0],[0,0]] ghost dot
      {
        const poly = newLinearElement({
          type: "line",
          x: 0,
          y: 0,
          polygon: true,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(100, 0),
            pointFrom<LocalPoint>(50, 100),
            pointFrom<LocalPoint>(0, 0),
          ],
          seed: 1217,
          version: 1,
          versionNonce: 1217,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
        poly.id = "del-poly-corner";
        const scene = new Scene(syncInvalidIndices([poly]));
        const editor = new LinearElementEditor(
          scene.getNonDeletedElement(
            poly.id,
          ) as NonDeleted<ExcalidrawLineElement>,
          scene.getNonDeletedElementsMap(),
          true,
        );
        (editor as Mutable<LinearElementEditor>).selectedPointsIndices = [0, 3];

        let appState = createAppState({
          selectedElementIds: { [poly.id]: true },
          selectedLinearElement: editor,
        });
        const { appForActions } = createMockAppPair(
          scene,
          () => appState,
          (next) => {
            appState = next;
          },
        );

        const res = actionDeleteSelected.perform(
          scene.getElementsIncludingDeleted(),
          appState,
          null,
          appForActions,
        );
        expect(isSyncActionResult(res)).toBe(true);
        if (isSyncActionResult(res)) {
          const nextMap = arrayToMap(res.elements ?? []);
          expect(nextMap.get(poly.id)?.isDeleted).toBe(true);
          expect(res.appState?.selectedLinearElement).toBeNull();
          expect(res.appState?.selectedElementIds?.[poly.id]).toBeUndefined();
        }
      }

      // Case 7 (R-4): Deleting an interior point of a fixed-segment elbow arrow must clear
      // fixedSegments and re-route (not silently no-op while committing a bogus Undo step)
      {
        const elbow = newArrowElement({
          type: "arrow",
          x: 0,
          y: 0,
          width: 100,
          height: 100,
          elbowed: true,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(50, 0),
            pointFrom<LocalPoint>(50, 100),
            pointFrom<LocalPoint>(100, 100),
          ],
          fixedSegments: [
            {
              index: 2,
              start: pointFrom<LocalPoint>(50, 0),
              end: pointFrom<LocalPoint>(50, 100),
            },
          ],
          seed: 1218,
          version: 1,
          versionNonce: 1218,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
        elbow.id = "del-fixed-elbow";
        const scene = new Scene(syncInvalidIndices([elbow]));
        const prevVersion = elbow.version;
        const editor = new LinearElementEditor(
          scene.getNonDeletedElement(
            elbow.id,
          ) as NonDeleted<ExcalidrawArrowElement>,
          scene.getNonDeletedElementsMap(),
          true,
        );
        (editor as Mutable<LinearElementEditor>).selectedPointsIndices = [1];

        let appState = createAppState({
          selectedElementIds: { [elbow.id]: true },
          selectedLinearElement: editor,
        });
        const { appForActions } = createMockAppPair(
          scene,
          () => appState,
          (next) => {
            appState = next;
          },
        );

        const res = actionDeleteSelected.perform(
          scene.getElementsIncludingDeleted(),
          appState,
          null,
          appForActions,
        );
        expect(isSyncActionResult(res)).toBe(true);
        expect(elbow.version).toBeGreaterThan(prevVersion);
        expect(
          (elbow as ExcalidrawElbowArrowElement).fixedSegments ?? [],
        ).toEqual([]);
      }

      // Case 8 (R-5a): 4-point closed triangle polygon deleting single interior point [1]
      // cannot remain a valid closed polygon -> delete whole polygon (never degenerate [A, C, A])
      {
        const tri = newLinearElement({
          type: "line",
          x: 0,
          y: 0,
          polygon: true,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(100, 0),
            pointFrom<LocalPoint>(50, 80),
            pointFrom<LocalPoint>(0, 0),
          ],
          seed: 1219,
          version: 1,
          versionNonce: 1219,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
        tri.id = "del-tri-interior";
        const scene = new Scene(syncInvalidIndices([tri]));
        const editor = new LinearElementEditor(
          scene.getNonDeletedElement(
            tri.id,
          ) as NonDeleted<ExcalidrawLineElement>,
          scene.getNonDeletedElementsMap(),
          true,
        );
        (editor as Mutable<LinearElementEditor>).selectedPointsIndices = [1];

        let appState = createAppState({
          selectedElementIds: { [tri.id]: true },
          selectedLinearElement: editor,
        });
        const { appForActions } = createMockAppPair(
          scene,
          () => appState,
          (next) => {
            appState = next;
          },
        );

        const res = actionDeleteSelected.perform(
          scene.getElementsIncludingDeleted(),
          appState,
          null,
          appForActions,
        );
        expect(isSyncActionResult(res)).toBe(true);
        if (isSyncActionResult(res)) {
          const nextMap = arrayToMap(res.elements ?? []);
          expect(nextMap.get(tri.id)?.isDeleted).toBe(true);
          expect(res.appState?.selectedLinearElement).toBeNull();
        }
      }

      // Case 9 (R-5b): 5-point closed quad [A, B, C, D, A] deleting closing vertex [0]
      // removes A and re-closes onto [B, C, D, B] (not [A, C, D, A])
      {
        const quad = newLinearElement({
          type: "line",
          x: 0,
          y: 0,
          polygon: true,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(100, 0),
            pointFrom<LocalPoint>(100, 80),
            pointFrom<LocalPoint>(0, 80),
            pointFrom<LocalPoint>(0, 0),
          ],
          seed: 1220,
          version: 1,
          versionNonce: 1220,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
        quad.id = "del-quad-closing";
        const scene = new Scene(syncInvalidIndices([quad]));
        const editor = new LinearElementEditor(
          scene.getNonDeletedElement(
            quad.id,
          ) as NonDeleted<ExcalidrawLineElement>,
          scene.getNonDeletedElementsMap(),
          true,
        );
        (editor as Mutable<LinearElementEditor>).selectedPointsIndices = [0];

        let appState = createAppState({
          selectedElementIds: { [quad.id]: true },
          selectedLinearElement: editor,
        });
        const { appForActions } = createMockAppPair(
          scene,
          () => appState,
          (next) => {
            appState = next;
          },
        );

        const res = actionDeleteSelected.perform(
          scene.getElementsIncludingDeleted(),
          appState,
          null,
          appForActions,
        );
        expect(isSyncActionResult(res)).toBe(true);
        expect(quad.isDeleted).toBe(false);
        expect(quad.points).toHaveLength(4);
        const globalPts = quad.points.map((p) => [
          Math.round(quad.x + p[0]),
          Math.round(quad.y + p[1]),
        ]);
        expect(globalPts).toEqual([
          [100, 0],
          [100, 80],
          [0, 80],
          [100, 0],
        ]);
      }
    });

    it("LinearElementEditor.deletePoints unbinds deleted start/end endpoints, repositions bound text in a single triggerUpdate, and guards uncommitted/polygon/<2-point deletions", () => {
      const makeThreePointBoundArrow = () => {
        const rectA = newElement({
          type: "rectangle",
          x: 0,
          y: 0,
          width: 100,
          height: 80,
          boundElements: [{ id: "dp-arrow", type: "arrow" }],
          seed: 1221,
          version: 1,
          versionNonce: 1221,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        rectA.id = "dp-rect-a";

        const rectB = newElement({
          type: "rectangle",
          x: 400,
          y: 0,
          width: 100,
          height: 80,
          boundElements: [{ id: "dp-arrow", type: "arrow" }],
          seed: 1222,
          version: 1,
          versionNonce: 1222,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        rectB.id = "dp-rect-b";

        const arrow = newArrowElement({
          type: "arrow",
          x: 106,
          y: 40,
          width: 288,
          height: 160,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(144, 160),
            pointFrom<LocalPoint>(288, 0),
          ],
          endArrowhead: "arrow",
          boundElements: [{ id: "dp-label", type: "text" }],
          seed: 1223,
          version: 1,
          versionNonce: 1223,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
        arrow.id = "dp-arrow";
        arrow.startBinding = {
          elementId: rectA.id,
          fixedPoint: [1, 0.5],
          mode: "orbit",
        };
        arrow.endBinding = {
          elementId: rectB.id,
          fixedPoint: [0, 0.5],
          mode: "orbit",
        };

        const label = newTextElement({
          x: 220,
          y: 185,
          text: "Long Connector Label Text",
          containerId: arrow.id,
          fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
          fontSize: 16,
          seed: 1224,
          version: 1,
          versionNonce: 1224,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
        label.id = "dp-label";

        const scene = new Scene(
          syncInvalidIndices([rectA, rectB, arrow, label]),
        );
        const editor = new LinearElementEditor(
          scene.getNonDeletedElement(
            arrow.id,
          ) as NonDeleted<ExcalidrawArrowElement>,
          scene.getNonDeletedElementsMap(),
          true,
        );
        let appState = createAppState({
          selectedElementIds: { [arrow.id]: true },
          selectedLinearElement: editor,
        });
        const { appForActions } = createMockAppPair(
          scene,
          () => appState,
          (next) => {
            appState = next;
          },
        );
        return {
          scene,
          rectA,
          rectB,
          arrow,
          label,
          editor,
          appForActions,
          setAppState: (next: AppState) => {
            appState = next;
          },
          getAppState: () => appState,
        };
      };

      // 1. Delete start point (index 0): unbinds startBinding only, re-wraps label for narrower arrow, 1 triggerUpdate
      {
        const { scene, rectA, rectB, arrow, label, appForActions } =
          makeThreePointBoundArrow();
        const labelHeightBefore = label.height;
        const triggerSpy = vi.spyOn(scene, "triggerUpdate");

        LinearElementEditor.deletePoints(arrow, appForActions, [0]);

        expect(triggerSpy).toHaveBeenCalledTimes(1);
        expect(arrow.points).toHaveLength(2);
        expect(arrow.startBinding).toBeNull();
        expect(rectA.boundElements ?? []).toEqual([]);
        expect(arrow.endBinding?.elementId).toBe(rectB.id);
        expect((rectB.boundElements ?? []).some((b) => b.id === arrow.id)).toBe(
          true,
        );
        // Arrow width shrank from 288 -> 144: handleBindTextResize must re-wrap the label
        expect(label.text.includes("\n")).toBe(true);
        expect(label.height).toBeGreaterThan(labelHeightBefore);
      }

      // 2. Delete end point (index 2): unbinds endBinding only, preserves startBinding, re-wraps label, 1 triggerUpdate
      {
        const { scene, rectA, rectB, arrow, label, appForActions } =
          makeThreePointBoundArrow();
        const labelHeightBefore = label.height;
        const triggerSpy = vi.spyOn(scene, "triggerUpdate");

        LinearElementEditor.deletePoints(arrow, appForActions, [2]);

        expect(triggerSpy).toHaveBeenCalledTimes(1);
        expect(arrow.points).toHaveLength(2);
        expect(arrow.endBinding).toBeNull();
        expect(rectB.boundElements ?? []).toEqual([]);
        expect(arrow.startBinding?.elementId).toBe(rectA.id);
        expect((rectA.boundElements ?? []).some((b) => b.id === arrow.id)).toBe(
          true,
        );
        expect(label.text.includes("\n")).toBe(true);
        expect(label.height).toBeGreaterThan(labelHeightBefore);
      }

      // 3. Delete middle point (index 1): preserves BOTH bindings, straightens arrow path, 1 triggerUpdate
      {
        const { scene, rectA, rectB, arrow, label, appForActions } =
          makeThreePointBoundArrow();
        const triggerSpy = vi.spyOn(scene, "triggerUpdate");

        LinearElementEditor.deletePoints(arrow, appForActions, [1]);

        expect(triggerSpy).toHaveBeenCalledTimes(1);
        expect(arrow.points).toHaveLength(2);
        expect(arrow.startBinding?.elementId).toBe(rectA.id);
        expect(arrow.endBinding?.elementId).toBe(rectB.id);
        const computedPos = LinearElementEditor.getBoundTextElementPosition(
          arrow,
          label,
          scene.getNonDeletedElementsMap(),
        );
        expect(computedPos.y).toBeLessThan(80);
      }

      // 4. Deleting temporary Alt-previewed lastUncommittedPoint preserves endBinding
      {
        const {
          rectB,
          arrow,
          editor,
          appForActions,
          getAppState,
          setAppState,
        } = makeThreePointBoundArrow();
        setAppState({
          ...getAppState(),
          selectedLinearElement: {
            ...editor,
            lastUncommittedPoint: arrow.points[arrow.points.length - 1],
          },
        });
        LinearElementEditor.deletePoints(arrow, appForActions, [2]);
        expect(arrow.points).toHaveLength(2);
        expect(arrow.endBinding?.elementId).toBe(rectB.id);
      }

      // 5. Direct deletePoints leaving < 2 points (including polygon) is a safe no-op
      {
        const poly = newLinearElement({
          type: "line",
          x: 0,
          y: 0,
          polygon: true,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(100, 0),
            pointFrom<LocalPoint>(0, 0),
          ],
          seed: 1225,
          version: 1,
          versionNonce: 1225,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
        poly.id = "dp-poly";
        const scene = new Scene(syncInvalidIndices([poly]));
        let appState = createAppState({});
        const { appForActions } = createMockAppPair(
          scene,
          () => appState,
          (next) => {
            appState = next;
          },
        );
        expect(() =>
          LinearElementEditor.deletePoints(poly, appForActions, [0, 1, 2]),
        ).not.toThrow();
        expect(poly.points).toHaveLength(3);
        // Deleting 1 vertex from a 3-point polygon leaves < 3 points -> safe no-op (never 0x0 [[0,0],[0,0]])
        LinearElementEditor.deletePoints(poly, appForActions, [0]);
        expect(poly.points).toHaveLength(3);
      }

      // 6. Blocker #1: Cancelling Alt-preview lastUncommittedPoint on a closed polygon
      // ([P_unc, B, C, A, P_unc]) restores exact closed [A, B, C, A] (never baking P_unc into points[0])
      {
        const poly = newLinearElement({
          type: "line",
          x: 0,
          y: 0,
          polygon: true,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(100, 0),
            pointFrom<LocalPoint>(50, 80),
            pointFrom<LocalPoint>(0, 0),
          ],
          seed: 1226,
          version: 1,
          versionNonce: 1226,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
        poly.id = "dp-poly-alt-cancel";
        const scene = new Scene(syncInvalidIndices([poly]));
        const editor = new LinearElementEditor(
          scene.getNonDeletedElement(
            poly.id,
          ) as NonDeleted<ExcalidrawLineElement>,
          scene.getNonDeletedElementsMap(),
          true,
        );
        let appState = createAppState({
          selectedElementIds: { [poly.id]: true },
          selectedLinearElement: editor,
        });
        const { appForActions } = createMockAppPair(
          scene,
          () => appState,
          (next) => {
            appState = next;
          },
        );

        LinearElementEditor.addPoints(poly, scene, [
          pointFrom<LocalPoint>(200, 150),
        ]);
        expect(poly.points).toHaveLength(5);
        appState = {
          ...appState,
          selectedLinearElement: {
            ...editor,
            lastUncommittedPoint: poly.points[poly.points.length - 1],
          },
        };

        LinearElementEditor.deletePoints(poly, appForActions, [
          poly.points.length - 1,
        ]);

        expect(poly.points).toHaveLength(4);
        const restoredGlobalPts = poly.points.map((p) => [
          Math.round(poly.x + p[0]),
          Math.round(poly.y + p[1]),
        ]);
        expect(restoredGlobalPts).toEqual([
          [0, 0],
          [100, 0],
          [50, 80],
          [0, 0],
        ]);
      }
    });

    it("actionChangeArrowType strips elbow fields on elbow->sharp/round and enforces mode='orbit' + angle=0 on inside-bound->elbow (actionProperties.tsx:2077-2263)", () => {
      const rectA = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 100,
        height: 80,
        boundElements: [{ id: "cvt-elbow", type: "arrow" }],
        seed: 1301,
        version: 1,
        versionNonce: 1301,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rectA.id = "cvt-rect-a";

      const rectB = newElement({
        type: "rectangle",
        x: 340,
        y: 120,
        width: 100,
        height: 80,
        boundElements: [{ id: "cvt-elbow", type: "arrow" }],
        seed: 1302,
        version: 1,
        versionNonce: 1302,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rectB.id = "cvt-rect-b";

      // (a) Bound elbow arrow with a vertical U-detour (bbox height=210 > 2-pt span height=120),
      //     fixedSegments + startIsSpecial/endIsSpecial -> sharp & round
      const elbow = newArrowElement({
        type: "arrow",
        x: 106,
        y: 40,
        width: 228,
        height: 210,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(0, -90),
          pointFrom<LocalPoint>(228, -90),
          pointFrom<LocalPoint>(228, 120),
        ],
        fixedSegments: [
          {
            index: 2,
            start: pointFrom<LocalPoint>(0, -90),
            end: pointFrom<LocalPoint>(228, -90),
          },
        ],
        endArrowhead: "arrow",
        elbowed: true,
        seed: 1303,
        version: 1,
        versionNonce: 1303,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawElbowArrowElement>>;
      elbow.id = "cvt-elbow";
      elbow.startIsSpecial = true;
      elbow.endIsSpecial = true;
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

      for (const targetType of [ARROW_TYPE.sharp, ARROW_TYPE.round] as const) {
        const scene = new Scene(syncInvalidIndices([rectA, rectB, elbow]));
        let appState = createAppState({
          selectedElementIds: { [elbow.id]: true },
        });
        const { appForActions } = createMockAppPair(
          scene,
          () => appState,
          (next) => {
            appState = next;
          },
        );

        const rawRes = actionChangeArrowType.perform(
          scene.getElementsIncludingDeleted(),
          appState,
          targetType,
          appForActions,
        );
        expect(isSyncActionResult(rawRes)).toBe(true);
        if (isSyncActionResult(rawRes)) {
          const converted = arrayToMap(rawRes.elements ?? []).get(
            elbow.id,
          ) as ExcalidrawArrowElement;
          expect(converted).toBeDefined();
          expect(converted.elbowed).toBe(false);
          expect(
            targetType === ARROW_TYPE.round
              ? converted.roundness?.type
              : converted.roundness,
          ).toBe(
            targetType === ARROW_TYPE.round
              ? ROUNDNESS.PROPORTIONAL_RADIUS
              : null,
          );
          const expectedSize = getSizeFromPoints(converted.points);
          expect(converted.points).toHaveLength(2);
          expect(converted.width).toBeCloseTo(expectedSize.width, 4);
          expect(converted.height).toBeCloseTo(expectedSize.height, 4);
          expect(converted.height).toBeCloseTo(120, 4);

          const staleFixed = Reflect.get(converted, "fixedSegments");
          expect(
            staleFixed == null ||
              (Array.isArray(staleFixed) && staleFixed.length === 0),
          ).toBe(true);
          expect(Boolean(Reflect.get(converted, "startIsSpecial"))).toBe(false);
          expect(Boolean(Reflect.get(converted, "endIsSpecial"))).toBe(false);
        }
      }

      // (b) Bound rotated regular arrow with mode: "inside" -> round preserves mode: "inside"
      //     even when appState.bindMode === "orbit"
      const rectC = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 100,
        height: 80,
        boundElements: [{ id: "cvt-inside-arrow", type: "arrow" }],
        seed: 1304,
        version: 1,
        versionNonce: 1304,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rectC.id = "cvt-rect-c";

      const rectD = newElement({
        type: "rectangle",
        x: 340,
        y: 120,
        width: 100,
        height: 80,
        boundElements: [{ id: "cvt-inside-arrow", type: "arrow" }],
        seed: 1305,
        version: 1,
        versionNonce: 1305,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rectD.id = "cvt-rect-d";

      const insideArrow = newArrowElement({
        type: "arrow",
        x: 50,
        y: 40,
        width: 340,
        height: 120,
        angle: 0.35 as Radians,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(340, 120)],
        endArrowhead: "arrow",
        elbowed: false,
        seed: 1306,
        version: 1,
        versionNonce: 1306,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      insideArrow.id = "cvt-inside-arrow";
      insideArrow.startBinding = {
        elementId: rectC.id,
        fixedPoint: [0.5, 0.5],
        mode: "inside",
      };
      insideArrow.endBinding = {
        elementId: rectD.id,
        fixedPoint: [0.5, 0.5],
        mode: "inside",
      };

      const sceneRound = new Scene(
        syncInvalidIndices([{ ...rectC }, { ...rectD }, { ...insideArrow }]),
      );
      let appStateRound = createAppState({
        bindMode: "orbit",
        selectedElementIds: { [insideArrow.id]: true },
      });
      const { appForActions: appForRound } = createMockAppPair(
        sceneRound,
        () => appStateRound,
        (next) => {
          appStateRound = next;
        },
      );
      const rawResRound = actionChangeArrowType.perform(
        sceneRound.getElementsIncludingDeleted(),
        appStateRound,
        ARROW_TYPE.round,
        appForRound,
      );
      expect(isSyncActionResult(rawResRound)).toBe(true);
      if (isSyncActionResult(rawResRound)) {
        const convertedRound = arrayToMap(rawResRound.elements ?? []).get(
          insideArrow.id,
        ) as ExcalidrawArrowElement;
        expect(convertedRound.elbowed).toBe(false);
        expect(convertedRound.roundness?.type).toBe(
          ROUNDNESS.PROPORTIONAL_RADIUS,
        );
        expect(convertedRound.startBinding?.mode).toBe("inside");
        expect(convertedRound.endBinding?.mode).toBe("inside");
      }

      // (c) Bound rotated regular arrow with mode: "inside" -> elbow enforces mode: "orbit" + angle: 0
      //     AND survives Store + History Undo -> Redo cleanly
      const scene2 = new Scene(syncInvalidIndices([rectC, rectD, insideArrow]));
      let appState2 = createAppState({
        selectedElementIds: { [insideArrow.id]: true },
      });
      const { appForStore: appForStore2, appForActions: appForActions2 } =
        createMockAppPair(
          scene2,
          () => appState2,
          (next) => {
            appState2 = next;
          },
        );
      const store2 = new Store(appForStore2);
      const history2 = new History(store2);
      store2.onDurableIncrementEmitter.on((inc) => history2.record(inc.delta));
      store2.scheduleAction(CaptureUpdateAction.NEVER);
      store2.commit(scene2.getElementsMapIncludingDeleted(), appState2);
      history2.clear();

      const rawRes2 = actionChangeArrowType.perform(
        scene2.getElementsIncludingDeleted(),
        appState2,
        ARROW_TYPE.elbow,
        appForActions2,
      );
      expect(isSyncActionResult(rawRes2)).toBe(true);
      if (isSyncActionResult(rawRes2)) {
        const convertedElbow = arrayToMap(rawRes2.elements ?? []).get(
          insideArrow.id,
        ) as ExcalidrawArrowElement;
        expect(isElbowArrow(convertedElbow)).toBe(true);
        expect(convertedElbow.angle).toBe(0);
        expect(convertedElbow.roundness).toBeNull();
        expect(convertedElbow.startBinding?.mode).toBe("orbit");
        expect(convertedElbow.endBinding?.mode).toBe("orbit");
        expect(convertedElbow.points.length).toBeGreaterThanOrEqual(2);
        for (let i = 0; i < convertedElbow.points.length; i++) {
          expect(Number.isFinite(convertedElbow.points[i][0])).toBe(true);
          expect(Number.isFinite(convertedElbow.points[i][1])).toBe(true);
          if (i > 0) {
            const dx = Math.abs(
              convertedElbow.points[i][0] - convertedElbow.points[i - 1][0],
            );
            const dy = Math.abs(
              convertedElbow.points[i][1] - convertedElbow.points[i - 1][1],
            );
            expect(Math.min(dx, dy)).toBeLessThan(1e-3);
          }
        }

        // Commit to Store + verify Undo -> Redo symmetry
        scene2.replaceAllElements(rawRes2.elements ?? []);
        if (rawRes2.appState) {
          appState2 = { ...appState2, ...rawRes2.appState };
        }
        store2.scheduleCapture();
        store2.commit(scene2.getElementsMapIncludingDeleted(), appState2);
        expect(history2.undoStack).toHaveLength(1);

        const undoRes = history2.undo(
          scene2.getElementsMapIncludingDeleted(),
          appState2,
        );
        expect(undoRes).toBeDefined();
        const [undoneMap, undoneState] = undoRes!;
        scene2.replaceAllElements(undoneMap);
        appState2 = undoneState;
        store2.commit(scene2.getElementsMapIncludingDeleted(), appState2);

        const undoneArrow = scene2
          .getElementsMapIncludingDeleted()
          .get(insideArrow.id) as ExcalidrawArrowElement;
        expect(undoneArrow.elbowed).toBe(false);
        expect(undoneArrow.angle).toBeCloseTo(0.35, 4);
        expect(undoneArrow.startBinding?.mode).toBe("inside");
        expect(undoneArrow.endBinding?.mode).toBe("inside");

        const redoRes = history2.redo(
          scene2.getElementsMapIncludingDeleted(),
          appState2,
        );
        expect(redoRes).toBeDefined();
        const [redoneMap, redoneState] = redoRes!;
        scene2.replaceAllElements(redoneMap);
        appState2 = redoneState;
        store2.commit(scene2.getElementsMapIncludingDeleted(), appState2);

        const redoneArrow = scene2
          .getElementsMapIncludingDeleted()
          .get(insideArrow.id) as ExcalidrawArrowElement;
        expect(isElbowArrow(redoneArrow)).toBe(true);
        expect(redoneArrow.angle).toBe(0);
        expect(redoneArrow.roundness).toBeNull();
        expect(redoneArrow.startBinding?.mode).toBe("orbit");
        expect(redoneArrow.endBinding?.mode).toBe("orbit");
      }
    });

    it("ElementsDelta.applyDelta keeps linear width/height synced with points on points-only patches and redrawTextBoundingBox does not corrupt arrow.width (seed=70386 / delta.ts:1816 + textElement.ts:138)", () => {
      // (a) Direct seed=70386 repro: vertical-only resize records `points` + `height` without `width`;
      //     applying that delta onto an arrow whose live `width` diverged (164.347 vs 312.076) must
      //     re-sync `width`/`height` with `getSizeFromPoints(points)` immediately and round-trip JSON cleanly.
      const rawArrow = newArrowElement({
        type: "arrow",
        x: 40,
        y: 60,
        width: 312.076,
        height: 120,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(312.076, 120),
        ],
        roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
        endArrowhead: "arrow",
        elbowed: false,
        seed: 1401,
        version: 1,
        versionNonce: 1401,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      rawArrow.id = "s70386-direct-arr";

      const [beforeArrow] = syncInvalidIndices([rawArrow]);
      const beforeMap = arrayToMap([beforeArrow]) as SceneElementsMap;

      // Vertical-only resize: `points` and `height` change while `width` (312.076) is unchanged
      const afterVerticalArrow = newElementWith(beforeArrow, {
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(312.076, 80),
        ],
        height: 80,
      });
      const afterVerticalMap = arrayToMap([
        afterVerticalArrow,
      ]) as SceneElementsMap;

      const verticalDelta = ElementsDelta.calculate(
        beforeMap,
        afterVerticalMap,
      );
      expect(verticalDelta.updated[beforeArrow.id]).toBeDefined();
      expect("points" in verticalDelta.updated[beforeArrow.id].inserted).toBe(
        true,
      );
      expect("width" in verticalDelta.updated[beforeArrow.id].inserted).toBe(
        false,
      );

      // Diverged live arrow (matching postRedo3 state in seed=70386 before applying D3_redo)
      const divergedArrow = newElementWith(beforeArrow, {
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(164.347, 120),
        ],
        width: 164.347,
        height: 120,
      });
      const divergedMap = arrayToMap([divergedArrow]) as SceneElementsMap;

      const [appliedVerticalMap] = verticalDelta.applyTo(
        divergedMap,
        beforeMap,
      );
      const appliedVertical = appliedVerticalMap.get(beforeArrow.id);
      expect(Boolean(appliedVertical && isArrowElement(appliedVertical))).toBe(
        true,
      );
      if (appliedVertical && isArrowElement(appliedVertical)) {
        const expectedSize = getSizeFromPoints(appliedVertical.points);
        expect(expectedSize.width).toBeCloseTo(312.076, 3);
        expect(expectedSize.height).toBeCloseTo(80, 3);
        expect(appliedVertical.width).toBeCloseTo(expectedSize.width, 3);
        expect(appliedVertical.height).toBeCloseTo(expectedSize.height, 3);
      }
      expect(
        checkJsonRoundTrip(
          Array.from(appliedVerticalMap.values()),
          createAppState(),
          "seed70386-applyDelta-width",
        ),
      ).toBeNull();

      // (b) Both-axes `points`-only delta (mirroring point preserves both width & height in delta):
      //     applying onto an element whose live width AND height both diverged must re-sync both.
      const mirroredArrow = newElementWith(beforeArrow, {
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(-312.076, -120),
        ],
      });
      const mirroredDelta = ElementsDelta.calculate(
        beforeMap,
        arrayToMap([mirroredArrow]) as SceneElementsMap,
      );
      expect("points" in mirroredDelta.updated[beforeArrow.id].inserted).toBe(
        true,
      );
      expect("width" in mirroredDelta.updated[beforeArrow.id].inserted).toBe(
        false,
      );
      expect("height" in mirroredDelta.updated[beforeArrow.id].inserted).toBe(
        false,
      );

      const divergedBoth = newElementWith(beforeArrow, {
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(164.347, 55),
        ],
        width: 164.347,
        height: 55,
      });
      const [appliedBothMap] = mirroredDelta.applyTo(
        arrayToMap([divergedBoth]) as SceneElementsMap,
        beforeMap,
      );
      const appliedBoth = appliedBothMap.get(beforeArrow.id);
      expect(Boolean(appliedBoth && isArrowElement(appliedBoth))).toBe(true);
      if (appliedBoth && isArrowElement(appliedBoth)) {
        const expectedBoth = getSizeFromPoints(appliedBoth.points);
        expect(expectedBoth.width).toBeCloseTo(312.076, 3);
        expect(expectedBoth.height).toBeCloseTo(120, 3);
        expect(appliedBoth.width).toBeCloseTo(expectedBoth.width, 3);
        expect(appliedBoth.height).toBeCloseTo(expectedBoth.height, 3);
      }
      expect(
        checkJsonRoundTrip(
          Array.from(appliedBothMap.values()),
          createAppState(),
          "seed70386-applyDelta-both-axes",
        ),
      ).toBeNull();

      // (c) Long unbreakable bound text on an arrow: redrawTextBoundingBox (textElement.ts:138)
      //     must NEVER mutate arrow.width independently of arrow.points.
      const labeledArrow = newArrowElement({
        type: "arrow",
        x: 0,
        y: 0,
        width: 120,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 0)],
        endArrowhead: "arrow",
        elbowed: false,
        boundElements: [{ id: "long-arrow-lbl", type: "text" }],
        seed: 1402,
        version: 1,
        versionNonce: 1402,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      labeledArrow.id = "long-arrow-container";

      const longLabel = newTextElement({
        x: 20,
        y: -10,
        text: "SUPERLONGUNBREAKABLEARROWLABELTOKENWITHOUTSPACES",
        containerId: labeledArrow.id,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 16,
        seed: 1403,
        version: 1,
        versionNonce: 1403,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      longLabel.id = "long-arrow-lbl";

      const labelScene = new Scene(
        syncInvalidIndices([labeledArrow, longLabel]),
      );
      const liveLabeledArrow = labelScene.getNonDeletedElement(labeledArrow.id);
      const liveLongLabel = labelScene.getNonDeletedElement(longLabel.id);
      expect(
        Boolean(
          liveLabeledArrow &&
            isArrowElement(liveLabeledArrow) &&
            liveLongLabel &&
            isTextElement(liveLongLabel),
        ),
      ).toBe(true);
      if (
        liveLabeledArrow &&
        isArrowElement(liveLabeledArrow) &&
        liveLongLabel &&
        isTextElement(liveLongLabel)
      ) {
        redrawTextBoundingBox(liveLongLabel, liveLabeledArrow, labelScene);
        const arrowPointsSize = getSizeFromPoints(liveLabeledArrow.points);
        expect(liveLabeledArrow.width).toBeCloseTo(arrowPointsSize.width, 3);
        expect(liveLabeledArrow.width).toBeCloseTo(120, 3);
        expect(
          checkJsonRoundTrip(
            labelScene.getElementsIncludingDeleted(),
            createAppState(),
            "arrow-long-label-redraw",
          ),
        ).toBeNull();
      }

      // (d) End-to-end replay of exact fuzz seeds 70386 and 70023 through full Undo -> Redo -> JSON
      for (const targetSeed of [70_386, 70_023] as const) {
        const lenRand = createMulberry32(targetSeed ^ 0x9e3779b9);
        const seqLength = randInt(lenRand, 5, 11);
        const report = runSequenceOracle(
          targetSeed,
          generateRandomSequence(targetSeed, seqLength),
        );
        expect(report.violations).toEqual([]);
      }
    });

    it("resizeSingleElement & resizeMultipleElements keep flat horizontal (58x0) and flat vertical (0x58) lines synced with getSizeFromPoints(points) and zero JSON round-trip drift (seed=71565 / resizeElements.ts:982-987, 1527-1534)", () => {
      // (a) Flat horizontal rotated line (58x0, angle=3.12) resized directly with non-zero perpendicular nextHeight=84
      const flatHorizRot = newLinearElement({
        type: "line",
        x: 20,
        y: 30,
        width: 58,
        height: 0,
        angle: 3.12 as Radians,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(58, 0)],
        roundness: null,
        seed: 1501,
        version: 1,
        versionNonce: 1501,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
      flatHorizRot.id = "flat-h-rot";

      const horizRotScene = new Scene(syncInvalidIndices([flatHorizRot]));
      const liveHorizRot = horizRotScene.getNonDeletedElement(flatHorizRot.id);
      expect(Boolean(liveHorizRot && isLinearElement(liveHorizRot))).toBe(true);
      if (liveHorizRot && isLinearElement(liveHorizRot)) {
        const origHorizRot = { ...liveHorizRot };
        const origMap = new Map<string, ExcalidrawElement>([
          [liveHorizRot.id, origHorizRot],
        ]);
        resizeSingleElement(
          206,
          84,
          liveHorizRot,
          origHorizRot,
          origMap,
          horizRotScene,
          "w",
          { shouldMaintainAspectRatio: false },
        );
        const size = getSizeFromPoints(liveHorizRot.points);
        expect(size.width).toBeCloseTo(206, 3);
        expect(size.height).toBeCloseTo(0, 3);
        expect(liveHorizRot.width).toBeCloseTo(size.width, 3);
        expect(liveHorizRot.height).toBeCloseTo(size.height, 3);
        expect(liveHorizRot.height).toBeCloseTo(0, 3);
        expect(
          checkJsonRoundTrip(
            horizRotScene.getElementsIncludingDeleted(),
            createAppState(),
            "flat-h-rot-direct",
          ),
        ).toBeNull();
      }

      // (b) Live pointer-drag repro: unrotated flat horizontal (58x0) & vertical (0x58) lines
      //     (both roughness=1 default on "se" and roughness=0 clean where boundsCurrentHeight/Width === 0 on "s"/"e"/"se")
      const flatHoriz = newLinearElement({
        type: "line",
        x: 20,
        y: 30,
        width: 58,
        height: 0,
        angle: 0 as Radians,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(58, 0)],
        roundness: null,
        seed: 1502,
        version: 1,
        versionNonce: 1502,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
      flatHoriz.id = "flat-h-ptr";

      const horizPtrScene = new Scene(syncInvalidIndices([flatHoriz]));
      const liveHorizPtr = horizPtrScene.getNonDeletedElement(flatHoriz.id);
      expect(Boolean(liveHorizPtr && isLinearElement(liveHorizPtr))).toBe(true);
      if (liveHorizPtr && isLinearElement(liveHorizPtr)) {
        const origHorizPtr = { ...liveHorizPtr };
        const computedSe = getNextSingleWidthAndHeightFromPointer(
          liveHorizPtr,
          origHorizPtr,
          "se",
          origHorizPtr.x + 206,
          origHorizPtr.y + 84,
        );
        expect(Number.isFinite(computedSe.nextWidth)).toBe(true);
        expect(Number.isFinite(computedSe.nextHeight)).toBe(true);
        resizeSingleElement(
          computedSe.nextWidth,
          computedSe.nextHeight,
          liveHorizPtr,
          origHorizPtr,
          new Map<string, ExcalidrawElement>([[liveHorizPtr.id, origHorizPtr]]),
          horizPtrScene,
          "se",
        );
        const sizeSe = getSizeFromPoints(liveHorizPtr.points);
        expect(liveHorizPtr.width).toBeCloseTo(sizeSe.width, 3);
        expect(liveHorizPtr.height).toBeCloseTo(sizeSe.height, 3);
        expect(liveHorizPtr.height).toBeCloseTo(0, 3);
        expect(
          checkJsonRoundTrip(
            horizPtrScene.getElementsIncludingDeleted(),
            createAppState(),
            "flat-h-ptr-se",
          ),
        ).toBeNull();
      }

      const flatHorizClean = newLinearElement({
        type: "line",
        x: 20,
        y: 30,
        width: 58,
        height: 0,
        angle: 0 as Radians,
        roughness: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(58, 0)],
        roundness: null,
        seed: 1506,
        version: 1,
        versionNonce: 1506,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
      flatHorizClean.id = "flat-h-clean-s";

      const horizCleanScene = new Scene(syncInvalidIndices([flatHorizClean]));
      const liveHorizClean = horizCleanScene.getNonDeletedElement(
        flatHorizClean.id,
      );
      expect(Boolean(liveHorizClean && isLinearElement(liveHorizClean))).toBe(
        true,
      );
      if (liveHorizClean && isLinearElement(liveHorizClean)) {
        const origHorizClean = { ...liveHorizClean };
        const computedS = getNextSingleWidthAndHeightFromPointer(
          liveHorizClean,
          origHorizClean,
          "s",
          origHorizClean.x + 206,
          origHorizClean.y + 84,
        );
        expect(computedS.nextWidth).toBeCloseTo(58, 3);
        expect(computedS.nextHeight).toBeCloseTo(84, 3);
        resizeSingleElement(
          computedS.nextWidth,
          computedS.nextHeight,
          liveHorizClean,
          origHorizClean,
          new Map<string, ExcalidrawElement>([
            [liveHorizClean.id, origHorizClean],
          ]),
          horizCleanScene,
          "s",
        );
        const sizeS = getSizeFromPoints(liveHorizClean.points);
        expect(liveHorizClean.width).toBeCloseTo(sizeS.width, 3);
        expect(liveHorizClean.height).toBeCloseTo(sizeS.height, 3);
        expect(liveHorizClean.height).toBeCloseTo(0, 3);
        expect(
          checkJsonRoundTrip(
            horizCleanScene.getElementsIncludingDeleted(),
            createAppState(),
            "flat-h-clean-s",
          ),
        ).toBeNull();
      }

      const flatVert = newLinearElement({
        type: "line",
        x: 20,
        y: 30,
        width: 0,
        height: 58,
        angle: 0 as Radians,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 58)],
        roundness: null,
        seed: 1503,
        version: 1,
        versionNonce: 1503,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
      flatVert.id = "flat-v-ptr";

      const vertPtrScene = new Scene(syncInvalidIndices([flatVert]));
      const liveVertPtr = vertPtrScene.getNonDeletedElement(flatVert.id);
      expect(Boolean(liveVertPtr && isLinearElement(liveVertPtr))).toBe(true);
      if (liveVertPtr && isLinearElement(liveVertPtr)) {
        const origVertPtr = { ...liveVertPtr };
        const computedSe = getNextSingleWidthAndHeightFromPointer(
          liveVertPtr,
          origVertPtr,
          "se",
          origVertPtr.x + 84,
          origVertPtr.y + 206,
        );
        expect(Number.isFinite(computedSe.nextWidth)).toBe(true);
        expect(Number.isFinite(computedSe.nextHeight)).toBe(true);
        resizeSingleElement(
          computedSe.nextWidth,
          computedSe.nextHeight,
          liveVertPtr,
          origVertPtr,
          new Map<string, ExcalidrawElement>([[liveVertPtr.id, origVertPtr]]),
          vertPtrScene,
          "se",
        );
        const sizeSe = getSizeFromPoints(liveVertPtr.points);
        expect(liveVertPtr.width).toBeCloseTo(sizeSe.width, 3);
        expect(liveVertPtr.width).toBeCloseTo(0, 3);
        expect(liveVertPtr.height).toBeCloseTo(sizeSe.height, 3);
        expect(
          checkJsonRoundTrip(
            vertPtrScene.getElementsIncludingDeleted(),
            createAppState(),
            "flat-v-ptr-se",
          ),
        ).toBeNull();
      }

      const flatVertClean = newLinearElement({
        type: "line",
        x: 20,
        y: 30,
        width: 0,
        height: 58,
        angle: 0 as Radians,
        roughness: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 58)],
        roundness: null,
        seed: 1507,
        version: 1,
        versionNonce: 1507,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
      flatVertClean.id = "flat-v-clean-e";

      const vertCleanScene = new Scene(syncInvalidIndices([flatVertClean]));
      const liveVertClean = vertCleanScene.getNonDeletedElement(
        flatVertClean.id,
      );
      expect(Boolean(liveVertClean && isLinearElement(liveVertClean))).toBe(
        true,
      );
      if (liveVertClean && isLinearElement(liveVertClean)) {
        const origVertClean = { ...liveVertClean };
        const computedE = getNextSingleWidthAndHeightFromPointer(
          liveVertClean,
          origVertClean,
          "e",
          origVertClean.x + 84,
          origVertClean.y + 206,
        );
        expect(computedE.nextWidth).toBeCloseTo(84, 3);
        expect(computedE.nextHeight).toBeCloseTo(58, 3);
        resizeSingleElement(
          computedE.nextWidth,
          computedE.nextHeight,
          liveVertClean,
          origVertClean,
          new Map<string, ExcalidrawElement>([
            [liveVertClean.id, origVertClean],
          ]),
          vertCleanScene,
          "e",
        );
        const sizeE = getSizeFromPoints(liveVertClean.points);
        expect(liveVertClean.width).toBeCloseTo(sizeE.width, 3);
        expect(liveVertClean.width).toBeCloseTo(0, 3);
        expect(liveVertClean.height).toBeCloseTo(sizeE.height, 3);
        expect(liveVertClean.height).toBeCloseTo(58, 3);
        expect(
          checkJsonRoundTrip(
            vertCleanScene.getElementsIncludingDeleted(),
            createAppState(),
            "flat-v-clean-e",
          ),
        ).toBeNull();
      }

      // (c) Multi-select resize with a flat horizontal line + rectangle
      const multiLine = newLinearElement({
        type: "line",
        x: 0,
        y: 0,
        width: 58,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(58, 0)],
        roundness: null,
        seed: 1504,
        version: 1,
        versionNonce: 1504,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawLineElement>>;
      multiLine.id = "flat-h-multi";

      const multiRect = newElement({
        type: "rectangle",
        x: 100,
        y: 20,
        width: 100,
        height: 80,
        seed: 1505,
        version: 1,
        versionNonce: 1505,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      multiRect.id = "flat-h-multi-rect";

      const multiScene = new Scene(syncInvalidIndices([multiLine, multiRect]));
      const multiTargets = multiScene.getNonDeletedElements();
      const multiOrigMap = new Map<string, ExcalidrawElement>(
        multiTargets.map((el) => [el.id, { ...el }]),
      );
      resizeMultipleElements(
        multiTargets,
        multiScene.getNonDeletedElementsMap(),
        "se",
        multiScene,
        multiOrigMap,
        {
          nextWidth: 260,
          nextHeight: 160,
          shouldMaintainAspectRatio: false,
        },
      );
      const liveMultiLine = multiScene.getNonDeletedElement(multiLine.id);
      expect(Boolean(liveMultiLine && isLinearElement(liveMultiLine))).toBe(
        true,
      );
      if (liveMultiLine && isLinearElement(liveMultiLine)) {
        const size = getSizeFromPoints(liveMultiLine.points);
        expect(liveMultiLine.width).toBeCloseTo(size.width, 3);
        expect(liveMultiLine.height).toBeCloseTo(size.height, 3);
        expect(liveMultiLine.height).toBeCloseTo(0, 3);
      }
      expect(
        checkJsonRoundTrip(
          multiScene.getElementsIncludingDeleted(),
          createAppState(),
          "flat-h-multi-se",
        ),
      ).toBeNull();

      // (d) End-to-end replay of exact fuzz seeds 71565 and 70037
      for (const targetSeed of [71_565, 70_037] as const) {
        const lenRand = createMulberry32(targetSeed ^ 0x9e3779b9);
        const seqLength = randInt(lenRand, 5, 11);
        const report = runSequenceOracle(
          targetSeed,
          generateRandomSequence(targetSeed, seqLength),
        );
        expect(report.violations).toEqual([]);
      }
    });

    it("handleBindTextResize enforces container min-width on multi-select shrink of labeled diamond & rectangle so Undo/Redo matches Sk with zero drift (seed=70106 / textElement.ts:223-247)", () => {
      // (a) Multi-select shrinking a labeled diamond ("L0") and labeled rectangle ("L0WIDE")
      //     below their bound text's minimum container width must expand container.width
      //     immediately in handleBindTextResize so Undo -> Redo matches Sk with zero drift.
      const cases = [
        { shapeType: "diamond" as const, labelText: "L0", seedOffset: 0 },
        {
          shapeType: "rectangle" as const,
          labelText: "L0WIDE",
          seedOffset: 10,
        },
      ];

      for (const { shapeType, labelText, seedOffset } of cases) {
        const shapeId = `s70106-${shapeType}`;
        const labelId = `s70106-${shapeType}-lbl`;
        const companionId = `s70106-${shapeType}-peer`;

        const container = newElement({
          type: shapeType,
          x: 20,
          y: 20,
          width: 124,
          height: 121,
          boundElements: [{ id: labelId, type: "text" }],
          seed: 1601 + seedOffset,
          version: 1,
          versionNonce: 1601 + seedOffset,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawElement>>;
        container.id = shapeId;

        const label = newTextElement({
          x: 40,
          y: 60,
          text: labelText,
          containerId: shapeId,
          fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
          fontSize: 16,
          seed: 1602 + seedOffset,
          version: 1,
          versionNonce: 1602 + seedOffset,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
        label.id = labelId;

        const companion = newElement({
          type: "rectangle",
          x: 220,
          y: 20,
          width: 100,
          height: 80,
          seed: 1603 + seedOffset,
          version: 1,
          versionNonce: 1603 + seedOffset,
          created: 1,
        }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
        companion.id = companionId;

        const scene = new Scene(
          syncInvalidIndices([container, label, companion]),
        );
        const initContainer = scene.getNonDeletedElement(shapeId);
        const initLabel = scene.getNonDeletedElement(labelId);
        if (initContainer && initLabel && isTextElement(initLabel)) {
          redrawTextBoundingBox(initLabel, initContainer, scene);
        }

        let appState = createAppState();
        const { appForStore } = createMockAppPair(
          scene,
          () => appState,
          (next) => {
            appState = next;
          },
        );
        const store = new Store(appForStore);
        const history = new History(store);
        store.onDurableIncrementEmitter.on((inc) => history.record(inc.delta));
        store.scheduleAction(CaptureUpdateAction.NEVER);
        store.commit(scene.getElementsMapIncludingDeleted(), appState);
        history.clear();

        const s0Snap = captureFrozenSnapshot(
          scene.getElementsMapIncludingDeleted(),
        );

        const liveContainer = scene.getNonDeletedElement(shapeId)!;
        const liveCompanion = scene.getNonDeletedElement(companionId)!;
        const origMap = new Map<string, ExcalidrawElement>(
          scene.getNonDeletedElements().map((el) => [el.id, { ...el }]),
        );

        // Shrink total group width 300 -> 90 (scaleX = 0.3 => raw shape width ~37.2 < minWidth)
        resizeMultipleElements(
          [liveContainer, liveCompanion],
          scene.getNonDeletedElementsMap(),
          "e",
          scene,
          origMap,
          {
            nextWidth: 90,
            nextHeight: 121,
            shouldMaintainAspectRatio: false,
          },
        );

        store.scheduleCapture();
        store.commit(scene.getElementsMapIncludingDeleted(), appState);
        expect(history.undoStack).toHaveLength(1);

        const afterShrinkContainer = scene.getNonDeletedElement(shapeId);
        const afterShrinkLabel = scene.getNonDeletedElement(labelId);
        expect(
          Boolean(
            afterShrinkContainer &&
              afterShrinkLabel &&
              isTextElement(afterShrinkLabel),
          ),
        ).toBe(true);
        if (
          afterShrinkContainer &&
          afterShrinkLabel &&
          isTextElement(afterShrinkLabel)
        ) {
          const requiredMinWidth = computeContainerDimensionForBoundText(
            afterShrinkLabel.width,
            shapeType,
          );
          expect(afterShrinkContainer.width).toBeGreaterThanOrEqual(
            requiredMinWidth - 1e-3,
          );
        }

        const skSnap = captureFrozenSnapshot(
          scene.getElementsMapIncludingDeleted(),
        );
        expect(
          checkJsonRoundTrip(
            scene.getElementsIncludingDeleted(),
            appState,
            `s70106-${shapeType}-Sk`,
          ),
        ).toBeNull();

        // Full Undo -> S0
        const undoRes = history.undo(
          scene.getElementsMapIncludingDeleted(),
          appState,
        );
        expect(undoRes).toBeDefined();
        const [undoneMap, undoneState] = undoRes!;
        scene.replaceAllElements(undoneMap);
        appState = undoneState;
        store.commit(scene.getElementsMapIncludingDeleted(), appState);
        expect(
          diffSnapshots(
            captureFrozenSnapshot(scene.getElementsMapIncludingDeleted()),
            s0Snap,
          ),
        ).toBeNull();

        // Full Redo -> Sk (must match Sk with zero width expansion drift!)
        const redoRes = history.redo(
          scene.getElementsMapIncludingDeleted(),
          appState,
        );
        expect(redoRes).toBeDefined();
        const [redoneMap, redoneState] = redoRes!;
        scene.replaceAllElements(redoneMap);
        appState = redoneState;
        store.commit(scene.getElementsMapIncludingDeleted(), appState);
        expect(
          diffSnapshots(
            captureFrozenSnapshot(scene.getElementsMapIncludingDeleted()),
            skSnap,
          ),
        ).toBeNull();
        expect(
          checkJsonRoundTrip(
            scene.getElementsIncludingDeleted(),
            appState,
            `s70106-${shapeType}-redo`,
          ),
        ).toBeNull();
      }

      // (b) End-to-end replay of exact fuzz seed 70106
      const lenRand = createMulberry32(70_106 ^ 0x9e3779b9);
      const seqLength = randInt(lenRand, 5, 11);
      const report = runSequenceOracle(
        70_106,
        generateRandomSequence(70_106, seqLength),
      );
      expect(report.violations).toEqual([]);
    });

    it("resizeMultipleElements routes bound elbow arrows against final text-expanded container bounds so Undo/Redo matches Sk with zero drift (seed=70130 / resizeElements.ts:1675-1713)", () => {
      // (a) Multi-select shrink of a labeled ellipse bound to an elbow arrow:
      //     handleBindTextResize expands the ellipse to fit its bound text, and
      //     updateBoundElements must route the elbow arrow against those FINAL
      //     expanded bounds immediately so Full Undo -> Full Redo matches Sk with zero drift.
      const ellipseId = "s70130-ell";
      const labelId = "s70130-ell-lbl";
      const peerId = "s70130-peer";
      const elbowId = "s70130-elb";

      const ellipse = newElement({
        type: "ellipse",
        x: 20,
        y: 20,
        width: 120,
        height: 100,
        boundElements: [{ id: labelId, type: "text" }],
        seed: 1701,
        version: 1,
        versionNonce: 1701,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawElement>>;
      ellipse.id = ellipseId;

      const label = newTextElement({
        x: 45,
        y: 55,
        text: "ELL0",
        containerId: ellipseId,
        fontFamily: DEFAULT_FONT_FAMILY as FontFamilyValues,
        fontSize: 16,
        seed: 1702,
        version: 1,
        versionNonce: 1702,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawTextElementWithContainer>>;
      label.id = labelId;

      const peer = newElement({
        type: "rectangle",
        x: 340,
        y: 40,
        width: 100,
        height: 80,
        seed: 1703,
        version: 1,
        versionNonce: 1703,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      peer.id = peerId;

      const elbow = newArrowElement({
        type: "arrow",
        x: 140,
        y: 70,
        width: 200,
        height: 10,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(100, 0),
          pointFrom<LocalPoint>(100, 10),
          pointFrom<LocalPoint>(200, 10),
        ],
        endArrowhead: "arrow",
        elbowed: true,
        roundness: null,
        seed: 1704,
        version: 1,
        versionNonce: 1704,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawElbowArrowElement>>;
      elbow.id = elbowId;

      const scene = new Scene(
        syncInvalidIndices([ellipse, label, peer, elbow]),
      );
      let appState = createAppState();
      const liveEll0 = scene.getNonDeletedElement(ellipseId);
      const liveLbl0 = scene.getNonDeletedElement(labelId);
      const livePeer0 = scene.getNonDeletedElement(peerId);
      const liveElb0 = scene.getNonDeletedElement(elbowId);
      expect(
        Boolean(
          liveEll0 &&
            isBindableElement(liveEll0) &&
            liveLbl0 &&
            isTextElement(liveLbl0) &&
            livePeer0 &&
            isBindableElement(livePeer0) &&
            liveElb0 &&
            isElbowArrow(liveElb0),
        ),
      ).toBe(true);
      if (
        liveEll0 &&
        isBindableElement(liveEll0) &&
        liveLbl0 &&
        isTextElement(liveLbl0) &&
        livePeer0 &&
        isBindableElement(livePeer0) &&
        liveElb0 &&
        isElbowArrow(liveElb0)
      ) {
        redrawTextBoundingBox(liveLbl0, liveEll0, scene);
        bindBindingElement(
          liveElb0,
          liveEll0,
          "orbit",
          "start",
          scene,
          appState.zoom,
        );
        bindBindingElement(
          liveElb0,
          livePeer0,
          "orbit",
          "end",
          scene,
          appState.zoom,
        );
        const initialRouted = updateElbowArrowPoints(
          liveElb0,
          scene.getNonDeletedElementsMap(),
          { points: liveElb0.points },
        );
        scene.mutateElement<ExcalidrawElbowArrowElement>(
          liveElb0,
          initialRouted,
        );
      }

      const { appForStore } = createMockAppPair(
        scene,
        () => appState,
        (next) => {
          appState = next;
        },
      );
      const store = new Store(appForStore);
      const history = new History(store);
      store.onDurableIncrementEmitter.on((inc) => history.record(inc.delta));
      store.scheduleAction(CaptureUpdateAction.NEVER);
      store.commit(scene.getElementsMapIncludingDeleted(), appState);
      history.clear();

      const s0Snap = captureFrozenSnapshot(
        scene.getElementsMapIncludingDeleted(),
      );

      const resizeEll = scene.getNonDeletedElement(ellipseId)!;
      const resizePeer = scene.getNonDeletedElement(peerId)!;
      const origMap = new Map<string, ExcalidrawElement>(
        scene.getNonDeletedElements().map((el) => [el.id, { ...el }]),
      );

      // Multi-select shrink below the labeled ellipse's minimum text bounds
      resizeMultipleElements(
        [resizeEll, resizePeer],
        scene.getNonDeletedElementsMap(),
        "se",
        scene,
        origMap,
        {
          nextWidth: 120,
          nextHeight: 40,
          shouldMaintainAspectRatio: false,
        },
      );

      store.scheduleCapture();
      store.commit(scene.getElementsMapIncludingDeleted(), appState);
      expect(history.undoStack).toHaveLength(1);

      const skSnap = captureFrozenSnapshot(
        scene.getElementsMapIncludingDeleted(),
      );
      expect(
        checkJsonRoundTrip(
          scene.getElementsIncludingDeleted(),
          appState,
          "s70130-Sk",
        ),
      ).toBeNull();

      // Full Undo -> S0
      const undoRes = history.undo(
        scene.getElementsMapIncludingDeleted(),
        appState,
      );
      expect(undoRes).toBeDefined();
      const [undoneMap, undoneState] = undoRes!;
      scene.replaceAllElements(undoneMap);
      appState = undoneState;
      store.commit(scene.getElementsMapIncludingDeleted(), appState);
      expect(
        diffSnapshots(
          captureFrozenSnapshot(scene.getElementsMapIncludingDeleted()),
          s0Snap,
        ),
      ).toBeNull();

      // Full Redo -> Sk: bound elbow arrow must match Sk identically (zero stale-route drift!)
      const redoRes = history.redo(
        scene.getElementsMapIncludingDeleted(),
        appState,
      );
      expect(redoRes).toBeDefined();
      const [redoneMap, redoneState] = redoRes!;
      scene.replaceAllElements(redoneMap);
      appState = redoneState;
      store.commit(scene.getElementsMapIncludingDeleted(), appState);
      expect(
        diffSnapshots(
          captureFrozenSnapshot(scene.getElementsMapIncludingDeleted()),
          skSnap,
        ),
      ).toBeNull();
      expect(
        checkJsonRoundTrip(
          scene.getElementsIncludingDeleted(),
          appState,
          "s70130-redo",
        ),
      ).toBeNull();

      // (b) End-to-end replay of exact fuzz seed 70130
      const lenRand = createMulberry32(70_130 ^ 0x9e3779b9);
      const seqLength = randInt(lenRand, 5, 11);
      const report = runSequenceOracle(
        70_130,
        generateRandomSequence(70_130, seqLength),
      );
      expect(report.violations).toEqual([]);
    });

    it("ElementsDelta.redrawBoundArrows does not spuriously re-route untouched sibling/surviving bound elbow arrows on Undo/Redo (seed=70245 & seed=70061 / delta.ts:2152-2166)", () => {
      // (a) 2-end bound 4-point elbow arrow (base-0 -> diam-1):
      //     soft-deleting diam-1 leaves base-0 stationary and elb-2 at 4 points in Sk;
      //     Full Undo -> Full Redo must not fire redrawBoundArrows on stationary base-0
      //     to spuriously collapse elb-2 from 4 points down to 3 points.
      const baseId = "s70245-direct-base";
      const diamId = "s70245-direct-diam";
      const elbowId = "s70245-direct-elb";

      const base = newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 100,
        height: 80,
        seed: 1801,
        version: 1,
        versionNonce: 1801,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      base.id = baseId;

      const diam = newElement({
        type: "diamond",
        x: 240,
        y: 120,
        width: 63,
        height: 117,
        seed: 1802,
        version: 1,
        versionNonce: 1802,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawElement>>;
      diam.id = diamId;

      const elbow = newArrowElement({
        type: "arrow",
        x: 100,
        y: 40,
        width: 140,
        height: 138.5,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(70, 0),
          pointFrom<LocalPoint>(70, 138.5),
          pointFrom<LocalPoint>(140, 138.5),
        ],
        endArrowhead: "arrow",
        elbowed: true,
        roundness: null,
        seed: 1803,
        version: 1,
        versionNonce: 1803,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawElbowArrowElement>>;
      elbow.id = elbowId;

      const scene = new Scene(syncInvalidIndices([base, diam, elbow]));
      let appState = createAppState();

      const liveBase0 = scene.getNonDeletedElement(baseId);
      const liveDiam0 = scene.getNonDeletedElement(diamId);
      const liveElb0 = scene.getNonDeletedElement(elbowId);
      expect(
        Boolean(
          liveBase0 &&
            isBindableElement(liveBase0) &&
            liveDiam0 &&
            isBindableElement(liveDiam0) &&
            liveElb0 &&
            isElbowArrow(liveElb0),
        ),
      ).toBe(true);
      if (
        liveBase0 &&
        isBindableElement(liveBase0) &&
        liveDiam0 &&
        isBindableElement(liveDiam0) &&
        liveElb0 &&
        isElbowArrow(liveElb0)
      ) {
        bindBindingElement(
          liveElb0,
          liveBase0,
          "orbit",
          "start",
          scene,
          appState.zoom,
        );
        bindBindingElement(
          liveElb0,
          liveDiam0,
          "orbit",
          "end",
          scene,
          appState.zoom,
        );
        updateBoundArrow(liveElb0, scene, scene.getNonDeletedElementsMap());
        expect(liveElb0.points.length).toBe(4);
      }

      const { appForStore, appForActions } = createMockAppPair(
        scene,
        () => appState,
        (next) => {
          appState = next;
        },
      );
      const store = new Store(appForStore);
      const history = new History(store);
      store.onDurableIncrementEmitter.on((inc) => history.record(inc.delta));
      store.scheduleAction(CaptureUpdateAction.NEVER);
      store.commit(scene.getElementsMapIncludingDeleted(), appState);
      history.clear();

      const s0Snap = captureFrozenSnapshot(
        scene.getElementsMapIncludingDeleted(),
      );

      // Soft-delete diam-1 via real actionDeleteSelected
      appState = {
        ...appState,
        selectedElementIds: { [diamId]: true },
        selectedLinearElement: null,
      };
      const delRes = actionDeleteSelected.perform(
        scene.getElementsIncludingDeleted(),
        appState,
        null,
        appForActions,
      );
      expect(isSyncActionResult(delRes)).toBe(true);
      if (isSyncActionResult(delRes) && delRes.elements) {
        scene.replaceAllElements(delRes.elements);
        if (delRes.appState) {
          appState = { ...appState, ...delRes.appState };
        }
      }
      store.scheduleCapture();
      store.commit(scene.getElementsMapIncludingDeleted(), appState);
      expect(history.undoStack).toHaveLength(1);

      const afterDelElb = scene.getNonDeletedElement(elbowId);
      expect(Boolean(afterDelElb && isElbowArrow(afterDelElb))).toBe(true);
      if (afterDelElb && isElbowArrow(afterDelElb)) {
        expect(afterDelElb.startBinding?.elementId).toBe(baseId);
        expect(afterDelElb.endBinding).toBeNull();
        expect(afterDelElb.points.length).toBe(4);
      }

      const skSnap = captureFrozenSnapshot(
        scene.getElementsMapIncludingDeleted(),
      );

      // Full Undo -> S0
      const undoRes = history.undo(
        scene.getElementsMapIncludingDeleted(),
        appState,
      );
      expect(undoRes).toBeDefined();
      const [undoneMap, undoneState] = undoRes!;
      scene.replaceAllElements(undoneMap);
      appState = undoneState;
      store.commit(scene.getElementsMapIncludingDeleted(), appState);
      expect(
        diffSnapshots(
          captureFrozenSnapshot(scene.getElementsMapIncludingDeleted()),
          s0Snap,
        ),
      ).toBeNull();

      // Full Redo -> Sk: elb-2 must keep its exact 4-point route with zero drift!
      const redoRes = history.redo(
        scene.getElementsMapIncludingDeleted(),
        appState,
      );
      expect(redoRes).toBeDefined();
      const [redoneMap, redoneState] = redoRes!;
      scene.replaceAllElements(redoneMap);
      appState = redoneState;
      store.commit(scene.getElementsMapIncludingDeleted(), appState);

      const redoneElb = scene.getNonDeletedElement(elbowId);
      expect(Boolean(redoneElb && isElbowArrow(redoneElb))).toBe(true);
      if (redoneElb && isElbowArrow(redoneElb)) {
        expect(redoneElb.points.length).toBe(4);
      }
      expect(
        diffSnapshots(
          captureFrozenSnapshot(scene.getElementsMapIncludingDeleted()),
          skSnap,
        ),
      ).toBeNull();
      expect(
        checkJsonRoundTrip(
          scene.getElementsIncludingDeleted(),
          appState,
          "s70245-redo",
        ),
      ).toBeNull();

      // (b) End-to-end replay of exact fuzz seeds 70245 and 70061
      for (const targetSeed of [70_245, 70_061] as const) {
        const lenRand = createMulberry32(targetSeed ^ 0x9e3779b9);
        const seqLength = randInt(lenRand, 5, 11);
        const report = runSequenceOracle(
          targetSeed,
          generateRandomSequence(targetSeed, seqLength),
        );
        expect(report.violations).toEqual([]);
      }
    });

    it("ddmin shrinker reduces a 12-op failing sequence down to its exact 2-op minimal counterexample", () => {
      const syntheticOps = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
      // Failure requires op 3 followed later by op 8
      const fails = (seq: readonly number[]): boolean => {
        const idx3 = seq.indexOf(3);
        const idx8 = seq.indexOf(8);
        return idx3 !== -1 && idx8 !== -1 && idx3 < idx8;
      };
      const shrunk = shrinkFailingSequence(syntheticOps, fails);
      expect(shrunk).toEqual([3, 8]);
    });
  });

  describe("2. 2,000-Sequence Randomized Undo/Redo State-Machine Fuzzer with Automatic ddmin Shrinking", () => {
    it("verifies 2,000 randomized multi-op sequences (~16,000+ Undo/Redo transitions) with zero corruption and shrinks every distinct failure category to minimal counterexamples", () => {
      const parsedCount = Number.parseInt(process.env.LAB_FUZZ_COUNT ?? "", 10);
      const parsedBase = Number.parseInt(
        process.env.LAB_FUZZ_SEED_BASE ?? "",
        10,
      );
      const NUM_SEQUENCES =
        Number.isInteger(parsedCount) && parsedCount > 0 ? parsedCount : 2_000;
      const BASE_SEED = Number.isInteger(parsedBase) ? parsedBase : 70_000;

      const categoryCounts = new Map<FailureCategory, number>();
      const categoryFirstSample = new Map<
        FailureCategory,
        {
          readonly seed: number;
          readonly ops: readonly StateMachineOp[];
          readonly detail: string;
        }
      >();

      let totalAppliedOps = 0;
      let totalUndoSteps = 0;
      let totalRedoSteps = 0;
      let totalJsonRoundTrips = 0;
      let failedSequences = 0;

      for (let seqIdx = 0; seqIdx < NUM_SEQUENCES; seqIdx++) {
        const seed = BASE_SEED + seqIdx;
        const lenRand = createMulberry32(seed ^ 0x9e3779b9);
        const seqLength = randInt(lenRand, 5, 11);
        const ops = generateRandomSequence(seed, seqLength);

        const report = runSequenceOracle(seed, ops);
        totalAppliedOps += report.appliedOps;
        totalUndoSteps += report.undoSteps;
        totalRedoSteps += report.redoSteps;
        totalJsonRoundTrips += report.jsonRoundTrips;

        if (report.violations.length > 0) {
          failedSequences++;
          for (const v of report.violations) {
            categoryCounts.set(
              v.category,
              (categoryCounts.get(v.category) ?? 0) + 1,
            );
            if (!categoryFirstSample.has(v.category)) {
              categoryFirstSample.set(v.category, {
                seed,
                ops,
                detail: v.detail,
              });
            }
          }
        }
      }

      if (failedSequences > 0) {
        const lines: string[] = [
          `Undo/Redo State-Machine Fuzzer Summary: ${
            NUM_SEQUENCES - failedSequences
          }/${NUM_SEQUENCES} passed, ${failedSequences} failed (ops=${totalAppliedOps}, undos=${totalUndoSteps}, redos=${totalRedoSteps}, jsonRoundTrips=${totalJsonRoundTrips})`,
        ];

        for (const [category, sample] of categoryFirstSample.entries()) {
          const count = categoryCounts.get(category) ?? 0;
          const shrunk = shrinkFailingSequence(sample.ops, (candidate) =>
            runSequenceOracle(sample.seed, candidate).violations.some(
              (v) => v.category === category,
            ),
          );
          const shrunkDetail =
            runSequenceOracle(sample.seed, shrunk).violations.find(
              (v) => v.category === category,
            )?.detail ?? sample.detail;
          lines.push(
            `  - [${category}] occurrences=${count}/${NUM_SEQUENCES} | seed=${
              sample.seed
            } | shrunk ${sample.ops.length} -> ${shrunk.length} ops: [${shrunk
              .map(formatOp)
              .join(" -> ")}] | detail: ${shrunkDetail}`,
          );
        }

        throw new Error(lines.join("\n"));
      }

      expect(totalAppliedOps).toBeGreaterThan(Math.floor(NUM_SEQUENCES * 4));
      expect(totalUndoSteps).toBeGreaterThan(Math.floor(NUM_SEQUENCES * 4));
      expect(totalRedoSteps).toBeGreaterThan(Math.floor(NUM_SEQUENCES * 4));
      expect(totalJsonRoundTrips).toBeGreaterThan(
        Math.floor(NUM_SEQUENCES * 5),
      );
      expect(failedSequences).toBe(0);
    }, 180_000);
  });

  describe("Mid-gesture Undo/Redo guards (actionHistory.tsx)", () => {
    it("blocks both undo and redo during isResizing, isRotating, isCropping, linear drag/focus drag, lasso trail, and eraser trail while permitting idle crop/linear/lasso/eraser history", () => {
      const rect1 = newElement({
        type: "rectangle",
        x: 40,
        y: 40,
        width: 100,
        height: 60,
        seed: 7101,
        version: 1,
        versionNonce: 7101,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawRectangleElement>>;
      rect1.id = "guard-rect-1";

      const arrow1 = newArrowElement({
        type: "arrow",
        x: 160,
        y: 70,
        width: 120,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 0)],
        elbowed: false,
        seed: 7102,
        version: 1,
        versionNonce: 7102,
        created: 1,
      }) as Mutable<NonDeleted<ExcalidrawArrowElement>>;
      arrow1.id = "guard-arrow-1";

      const rectMoved = newElementWith(rect1, { x: 240, y: 180 });
      const prevElements = syncInvalidIndices([rect1, arrow1]);
      const nextElements = syncInvalidIndices([rectMoved, arrow1]);
      const nextMap = arrayToMap(nextElements) as SceneElementsMap;
      const baseState = createAppState();

      const makeHistoryWithUndoAndRedo = () => {
        const scene = new Scene(prevElements);
        let state = baseState;
        const { appForStore } = createMockAppPair(
          scene,
          () => state,
          (next) => {
            state = next;
          },
        );
        const store = new Store(appForStore);
        const history = new History(store);
        store.onDurableIncrementEmitter.on((inc) => history.record(inc.delta));
        store.scheduleAction(CaptureUpdateAction.NEVER);
        store.commit(scene.getElementsMapIncludingDeleted(), state);
        history.clear();
        scene.replaceAllElements(nextElements);
        store.scheduleAction(CaptureUpdateAction.IMMEDIATELY);
        store.commit(scene.getElementsMapIncludingDeleted(), state);
        return history;
      };

      const makeMockApp = (opts?: {
        lassoActive?: boolean;
        eraserActive?: boolean;
      }): AppClassProperties =>
        ({
          flowchart: { isCreatingChart: false },
          drawShape: { hasPendingGesture: () => false },
          lassoTrail: { hasCurrentTrail: Boolean(opts?.lassoActive) },
          eraserTrail: { hasCurrentTrail: Boolean(opts?.eraserActive) },
          renderEnvironment: undefined,
        } as unknown as AppClassProperties);

      const idleLinearEditor = new LinearElementEditor(arrow1, nextMap, true);
      const draggingLinearEditor: LinearElementEditor = {
        ...idleLinearEditor,
        isDragging: true,
      };
      const focusStartLinearEditor: LinearElementEditor = {
        ...idleLinearEditor,
        isDragging: false,
        draggedFocusPointBinding: "start",
      };
      const focusEndLinearEditor: LinearElementEditor = {
        ...idleLinearEditor,
        isDragging: false,
        draggedFocusPointBinding: "end",
      };

      const blockedCases: readonly {
        name: string;
        statePatch: Partial<AppState>;
        appOpts?: { lassoActive?: boolean; eraserActive?: boolean };
      }[] = [
        {
          name: "multi-select resize (isResizing: true, resizingElement: null)",
          statePatch: { isResizing: true, resizingElement: null },
        },
        {
          name: "multi-select rotate (isRotating: true, resizingElement: null)",
          statePatch: { isRotating: true, resizingElement: null },
        },
        {
          name: "active crop drag (isCropping: true, resizingElement: null)",
          statePatch: {
            croppingElementId: rect1.id,
            isCropping: true,
            resizingElement: null,
          },
        },
        {
          name: "linear element drag (selectedLinearElement.isDragging: true)",
          statePatch: { selectedLinearElement: draggingLinearEditor },
        },
        {
          name: "arrow start focus-point drag",
          statePatch: { selectedLinearElement: focusStartLinearEditor },
        },
        {
          name: "arrow end focus-point drag",
          statePatch: { selectedLinearElement: focusEndLinearEditor },
        },
        {
          name: "active lasso trail (selectionElement: null)",
          statePatch: {
            activeTool: {
              type: "lasso",
              customType: null,
              lastActiveTool: null,
              locked: false,
              fromSelection: false,
            },
            selectionElement: null,
          },
          appOpts: { lassoActive: true },
        },
        {
          name: "active eraser trail",
          statePatch: {
            activeTool: {
              type: "eraser",
              customType: null,
              lastActiveTool: null,
              locked: false,
              fromSelection: false,
            },
          },
          appOpts: { eraserActive: true },
        },
      ];

      for (const tc of blockedCases) {
        const history = makeHistoryWithUndoAndRedo();
        const undoSpy = vi.spyOn(history, "undo");
        const redoSpy = vi.spyOn(history, "redo");
        const undoAction = createUndoAction(history);
        const redoAction = createRedoAction(history);
        const app = makeMockApp(tc.appOpts);
        const state: AppState = { ...baseState, ...tc.statePatch };

        const undoRes = undoAction.perform(nextElements, state, null, app);
        expect(undoSpy).not.toHaveBeenCalled();
        expect(undoRes).toEqual({
          captureUpdate: CaptureUpdateAction.EVENTUALLY,
        });

        const redoRes = redoAction.perform(prevElements, state, null, app);
        expect(redoSpy).not.toHaveBeenCalled();
        expect(redoRes).toEqual({
          captureUpdate: CaptureUpdateAction.EVENTUALLY,
        });
      }

      // Positive controls: idle crop editor, idle linear edit mode, idle lasso/eraser tool
      // MUST still execute undo & redo cleanly.
      const allowedCases: readonly Partial<AppState>[] = [
        { croppingElementId: rect1.id, isCropping: false },
        { selectedLinearElement: idleLinearEditor },
        {
          activeTool: {
            type: "lasso",
            customType: null,
            lastActiveTool: null,
            locked: false,
            fromSelection: false,
          },
        },
        {
          activeTool: {
            type: "eraser",
            customType: null,
            lastActiveTool: null,
            locked: false,
            fromSelection: false,
          },
        },
      ];

      for (const statePatch of allowedCases) {
        const history = makeHistoryWithUndoAndRedo();
        const undoAction = createUndoAction(history);
        const redoAction = createRedoAction(history);
        const app = makeMockApp();
        const state: AppState = { ...baseState, ...statePatch };

        const undoRes = undoAction.perform(nextElements, state, null, app);
        expect(
          undoRes && "elements" in undoRes && undoRes.elements,
        ).toBeTruthy();
        expect(
          undoRes && "captureUpdate" in undoRes && undoRes.captureUpdate,
        ).toBe(CaptureUpdateAction.NEVER);
        const undoneElements = (
          undoRes && "elements" in undoRes && undoRes.elements
            ? undoRes.elements
            : []
        ) as readonly Ordered<ExcalidrawElement>[];
        expect(undoneElements.find((el) => el.id === rect1.id)?.x).toBe(40);

        const redoRes = redoAction.perform(undoneElements, state, null, app);
        expect(
          redoRes && "elements" in redoRes && redoRes.elements,
        ).toBeTruthy();
        expect(
          redoRes && "captureUpdate" in redoRes && redoRes.captureUpdate,
        ).toBe(CaptureUpdateAction.NEVER);
        const redoneElements =
          redoRes && "elements" in redoRes && redoRes.elements
            ? redoRes.elements
            : [];
        expect(redoneElements.find((el) => el.id === rect1.id)?.x).toBe(240);
      }
    });

    it("blocks Ctrl+Z/Ctrl+Shift+Z mid-gesture during real Lasso drag, multi-select resize/rotate, and Eraser drag in <Excalidraw />, then allows undo/redo after pointerup", async () => {
      mockBoundingClientRect({
        width: 1000,
        height: 800,
        x: 0,
        left: 0,
        y: 0,
        top: 0,
        right: 1000,
        bottom: 800,
      });

      try {
        await render(
          React.createElement(Excalidraw, {
            handleKeyboardGlobally: true,
          }),
        );

        const ownerWindow =
          GlobalTestState.interactiveCanvas.ownerDocument.defaultView!;
        const { h } = ownerWindow;

        await waitFor(() => {
          expect(h.state.width).toBe(1000);
          expect(h.state.height).toBe(800);
        });

        const rectA = UI.createElement("rectangle", {
          x: 100,
          y: 120,
          width: 100,
          height: 80,
        });
        const rectB = UI.createElement("rectangle", {
          x: 280,
          y: 120,
          width: 100,
          height: 80,
        });

        const nonDeletedCount = () =>
          h.elements.filter((el) => !el.isDeleted).length;
        expect(nonDeletedCount()).toBe(2);

        const mouse = new Pointer("mouse");

        // 1. Active Lasso drag (selectionElement is null, lassoTrail.hasCurrentTrail is true)
        expect(h.state.selectedElementIds[rectB.id]).toBe(true);
        act(() => {
          h.app.setActiveTool({ type: "lasso" });
        });
        expect(h.state.activeTool.type).toBe("lasso");
        mouse.downAt(40, 40);
        mouse.moveTo(220, 220);
        expect(h.state.selectionElement).toBeNull();
        expect(h.app.lassoTrail.hasCurrentTrail).toBe(true);
        expect(h.state.selectedElementIds[rectB.id]).toBeUndefined();

        Keyboard.undo();
        expect(nonDeletedCount()).toBe(2);
        expect(h.state.selectedElementIds[rectB.id]).toBeUndefined();

        mouse.upAt(220, 220);
        expect(h.app.lassoTrail.hasCurrentTrail).toBe(false);

        // After lasso pointerup, undo/redo works cleanly again (reverts lasso deselection,
        // then reverts rectB creation, then redoes rectB creation)
        Keyboard.undo();
        if (nonDeletedCount() === 2) {
          expect(h.state.selectedElementIds[rectB.id]).toBe(true);
          Keyboard.undo();
        }
        expect(nonDeletedCount()).toBe(1);
        Keyboard.redo();
        expect(nonDeletedCount()).toBe(2);

        // 2. Multi-select resize (isResizing === true, resizingElement === null)
        act(() => {
          h.app.setActiveTool({ type: "selection" });
        });
        const liveA = h.scene
          .getNonDeletedElements()
          .find((el) => el.id === rectA.id)!;
        const liveB = h.scene
          .getNonDeletedElements()
          .find((el) => el.id === rectB.id)!;
        API.setSelectedElements([liveA, liveB]);

        const [bx1, by1, bx2, by2] = getCommonBounds([liveA, liveB]);
        const multiHandles = getTransformHandlesFromCoords(
          [bx1, by1, bx2, by2, (bx1 + bx2) / 2, (by1 + by2) / 2],
          0 as Radians,
          h.state.zoom,
          "mouse",
        );
        const se = multiHandles.se!;
        const seX = se[0] + se[2] / 2;
        const seY = se[1] + se[3] / 2;

        mouse.downAt(seX, seY);
        mouse.moveTo(seX + 60, seY + 40);
        expect(h.state.isResizing).toBe(true);
        expect(h.state.resizingElement).toBeNull();

        const widthMidResize = h.elements.find(
          (el) => el.id === rectA.id,
        )!.width;
        expect(widthMidResize).toBeGreaterThan(100);

        Keyboard.undo();
        expect(h.state.isResizing).toBe(true);
        expect(h.elements.find((el) => el.id === rectA.id)!.width).toBe(
          widthMidResize,
        );

        mouse.upAt(seX + 60, seY + 40);
        expect(h.state.isResizing).toBe(false);

        Keyboard.undo();
        expect(h.elements.find((el) => el.id === rectA.id)!.width).toBeCloseTo(
          100,
          4,
        );

        // 3. Multi-select rotation (isRotating === true, resizingElement === null)
        const liveA2 = h.scene
          .getNonDeletedElements()
          .find((el) => el.id === rectA.id)!;
        const liveB2 = h.scene
          .getNonDeletedElements()
          .find((el) => el.id === rectB.id)!;
        API.setSelectedElements([liveA2, liveB2]);
        const [rx1, ry1, rx2, ry2] = getCommonBounds([liveA2, liveB2]);
        const rotHandles = getTransformHandlesFromCoords(
          [rx1, ry1, rx2, ry2, (rx1 + rx2) / 2, (ry1 + ry2) / 2],
          0 as Radians,
          h.state.zoom,
          "mouse",
        );
        const rot = rotHandles.rotation!;
        const rotX = rot[0] + rot[2] / 2;
        const rotY = rot[1] + rot[3] / 2;

        mouse.downAt(rotX, rotY);
        mouse.moveTo(rotX + 120, rotY + 120);
        expect(h.state.isRotating).toBe(true);
        expect(h.state.resizingElement).toBeNull();

        const angleMidRotate = h.elements.find(
          (el) => el.id === rectA.id,
        )!.angle;
        expect(angleMidRotate).not.toBe(0);

        Keyboard.undo();
        expect(h.state.isRotating).toBe(true);
        expect(h.elements.find((el) => el.id === rectA.id)!.angle).toBe(
          angleMidRotate,
        );

        mouse.upAt(rotX + 120, rotY + 120);
        expect(h.state.isRotating).toBe(false);

        Keyboard.undo();
        expect(h.elements.find((el) => el.id === rectA.id)!.angle).toBeCloseTo(
          0,
          4,
        );

        // 4. Active Eraser drag (eraserTrail.hasCurrentTrail === true)
        act(() => {
          h.app.setActiveTool({ type: "eraser" });
        });
        expect(h.state.activeTool.type).toBe("eraser");
        mouse.downAt(50, 50);
        mouse.moveTo(60, 60);
        expect(h.app.eraserTrail.hasCurrentTrail).toBe(true);

        Keyboard.undo();
        expect(nonDeletedCount()).toBe(2);

        mouse.upAt(60, 60);
        expect(h.app.eraserTrail.hasCurrentTrail).toBe(false);

        // 5. Blocker #2 regression: dragging a selected arrow handle over a locked
        //    background shape with Shift must clear selectedLinearElement.isDragging on pointerup
        act(() => {
          h.app.setActiveTool({ type: "selection" });
        });
        const lockedBg = UI.createElement("rectangle", {
          x: 450,
          y: 350,
          width: 300,
          height: 200,
        });
        const liveLocked = h.scene
          .getNonDeletedElements()
          .find((el) => el.id === lockedBg.id)!;
        act(() => {
          h.scene.mutateElement(liveLocked, {
            locked: true,
            backgroundColor: "#cccccc",
          });
        });
        const arrowOverLocked = UI.createElement("arrow", {
          x: 420,
          y: 440,
          width: 120,
          height: 0,
        });
        const liveArrow = h.scene
          .getNonDeletedElements()
          .find(
            (el) => el.id === arrowOverLocked.id,
          ) as NonDeleted<ExcalidrawArrowElement>;
        API.setSelectedElements([liveArrow]);
        // Enter linear edit mode on the selected arrow so handle click hits its endpoint over lockedBg
        act(() => {
          h.app.setState({
            selectedLinearElement: new LinearElementEditor(
              liveArrow,
              h.scene.getNonDeletedElementsMap(),
              true,
            ),
          });
        });

        const endHandleX = liveArrow.x + liveArrow.points[1][0];
        const endHandleY = liveArrow.y + liveArrow.points[1][1];
        // 9.5px past the endpoint: outside the arrow stroke hit threshold (8.5px),
        // inside the endpoint handle radius (11px), directly over filled lockedBg.
        const clickX = endHandleX + 9.5;
        const clickY = endHandleY;
        const origEndX = liveArrow.points[1][0];

        expect(
          h.app
            .getElementsAtPosition(clickX, clickY, {
              includeLockedElements: true,
            })
            .map((el) => el.id),
        ).toEqual([lockedBg.id]);

        Keyboard.withModifierKeys({ shift: true }, () => {
          mouse.downAt(clickX, clickY);
          mouse.moveTo(clickX + 60, clickY);
          expect(h.state.selectedLinearElement?.isDragging).toBe(true);
          const midDragEndX = (
            h.scene
              .getNonDeletedElements()
              .find(
                (el) => el.id === arrowOverLocked.id,
              ) as ExcalidrawArrowElement
          ).points[1][0];
          expect(midDragEndX).toBeGreaterThan(origEndX + 20);

          // Mid-drag Undo MUST be blocked
          Keyboard.undo();
          expect(
            (
              h.scene
                .getNonDeletedElements()
                .find(
                  (el) => el.id === arrowOverLocked.id,
                ) as ExcalidrawArrowElement
            ).points[1][0],
          ).toBe(midDragEndX);

          mouse.upAt(clickX + 60, clickY);
        });

        // After pointerup over locked element, isDragging MUST be cleared (never permanently stuck!)
        expect(h.state.selectedLinearElement?.isDragging ?? false).toBe(false);
        Keyboard.undo();
        expect(
          (
            h.scene
              .getNonDeletedElements()
              .find(
                (el) => el.id === arrowOverLocked.id,
              ) as ExcalidrawArrowElement
          ).points[1][0],
        ).toBeCloseTo(origEndX, 4);
      } finally {
        restoreOriginalGetBoundingClientRect();
      }
    });

    it("clears eraserTrail.hasCurrentTrail on pointercancel before any pointermove/pointerup so Undo/Redo never locks up", async () => {
      mockBoundingClientRect({
        width: 800,
        height: 600,
        x: 0,
        left: 0,
        y: 0,
        top: 0,
        right: 800,
        bottom: 600,
      });

      try {
        await render(
          React.createElement(Excalidraw, {
            handleKeyboardGlobally: true,
          }),
        );

        const canvas = GlobalTestState.interactiveCanvas;
        const ownerWindow = canvas.ownerDocument.defaultView!;
        const { h } = ownerWindow;

        await waitFor(() => {
          expect(h.state.width).toBe(800);
          expect(h.state.height).toBe(600);
        });

        // Create a rect via API + history commit without moving/releasing pointer on canvas
        const rect = UI.createElement("rectangle", {
          x: 100,
          y: 100,
          width: 80,
          height: 60,
        });
        expect(h.elements.filter((el) => !el.isDeleted)).toHaveLength(1);

        // Simulate fresh session where lastPointerUpEvent & lastPointerMoveEvent are null
        const appInternal = h.app as unknown as {
          lastPointerUpEvent: PointerEvent | null;
          lastPointerMoveEvent: PointerEvent | null;
        };
        appInternal.lastPointerUpEvent = null;
        appInternal.lastPointerMoveEvent = null;

        act(() => {
          h.app.setActiveTool({ type: "eraser" });
        });

        // pointerdown starts eraserTrail; immediate pointercancel (no pointermove/pointerup)
        act(() => {
          canvas.dispatchEvent(
            new ownerWindow.PointerEvent("pointerdown", {
              bubbles: true,
              cancelable: true,
              clientX: 40,
              clientY: 40,
              pointerId: 1,
              pointerType: "mouse",
              buttons: 1,
            }),
          );
        });
        expect(h.app.eraserTrail.hasCurrentTrail).toBe(true);

        // Mid-eraser Undo MUST be blocked
        Keyboard.undo();
        expect(h.elements.filter((el) => !el.isDeleted)).toHaveLength(1);

        act(() => {
          canvas.dispatchEvent(
            new ownerWindow.PointerEvent("pointercancel", {
              bubbles: true,
              cancelable: true,
              clientX: 40,
              clientY: 40,
              pointerId: 1,
              pointerType: "mouse",
            }),
          );
        });

        // eraserTrail MUST be cleared even though pointerEnd was null -> Undo works!
        // (First undo reverts the eraser tool's deselection of rect; second undo reverts rect creation.)
        expect(h.app.eraserTrail.hasCurrentTrail).toBe(false);
        Keyboard.undo();
        if (
          h.elements.filter((el) => !el.isDeleted && el.id === rect.id)
            .length === 1
        ) {
          expect(h.state.selectedElementIds[rect.id]).toBe(true);
          Keyboard.undo();
        }
        expect(
          h.elements.filter((el) => !el.isDeleted && el.id === rect.id),
        ).toHaveLength(0);
        Keyboard.redo();
        expect(
          h.elements.filter((el) => !el.isDeleted && el.id === rect.id),
        ).toHaveLength(1);
      } finally {
        restoreOriginalGetBoundingClientRect();
      }
    });

    it("guards Undo/Redo while editingFrame is active and captures frame renames as discrete undo entries", async () => {
      mockBoundingClientRect({
        width: 800,
        height: 600,
        x: 0,
        left: 0,
        y: 0,
        top: 0,
        right: 800,
        bottom: 600,
      });

      try {
        await render(
          React.createElement(Excalidraw, {
            handleKeyboardGlobally: true,
          }),
        );

        const canvas = GlobalTestState.interactiveCanvas;
        const ownerDocument = canvas.ownerDocument;
        const ownerWindow = ownerDocument.defaultView!;
        const { h } = ownerWindow;

        await waitFor(() => {
          expect(h.state.width).toBe(800);
          expect(h.state.height).toBe(600);
        });

        const mouse = new Pointer("mouse");
        act(() => {
          h.app.setActiveTool({ type: "frame" });
        });
        act(() => {
          mouse.downAt(60, 60);
          mouse.moveTo(300, 220);
          mouse.upAt(300, 220);
        });
        const frame = h.elements.find(
          (el) => !el.isDeleted && el.type === "frame",
        );
        expect(frame).toBeDefined();
        const frameId = frame!.id;
        const getLiveFrame = () =>
          h.elements.find((el) => !el.isDeleted && el.id === frameId) as
            | (ExcalidrawElement & { name?: string | null })
            | undefined;

        expect(getLiveFrame()?.name).toBeNull();
        const undoDepthAfterCreate = API.getUndoStack().length;

        // Enter frame-name editing
        act(() => {
          h.setState({ editingFrame: frameId });
        });
        const input = await waitFor(() => {
          const el = ownerDocument.querySelector(".frame-name input");
          expect(el).not.toBeNull();
          return el as HTMLInputElement;
        });

        fireEvent.change(input, { target: { value: "  Architecture  " } });
        expect(getLiveFrame()?.name).toBe("  Architecture  ");

        // Mid-edit programmatic Undo MUST be blocked while editingFrame is active
        const undoAction = createUndoAction(h.history);
        const redoAction = createRedoAction(h.history);
        act(() => {
          h.app.actionManager.executeAction(undoAction);
        });
        expect(getLiveFrame()?.name).toBe("  Architecture  ");
        expect(h.state.editingFrame).toBe(frameId);

        // Commit rename via Enter
        fireEvent.keyDown(input, { key: "Enter" });
        await waitFor(() => {
          expect(h.state.editingFrame).toBeNull();
        });
        expect(getLiveFrame()?.name).toBe("Architecture");
        const undoDepthAfterRename = API.getUndoStack().length;
        expect(undoDepthAfterRename).toBe(undoDepthAfterCreate + 1);

        // No-op open + blur must NOT emit a spurious undo entry
        act(() => {
          h.setState({ editingFrame: frameId });
        });
        const noopInput = await waitFor(() => {
          const el = ownerDocument.querySelector(".frame-name input");
          expect(el).not.toBeNull();
          return el as HTMLInputElement;
        });
        fireEvent.blur(noopInput);
        await waitFor(() => {
          expect(h.state.editingFrame).toBeNull();
        });
        expect(API.getUndoStack().length).toBe(undoDepthAfterRename);

        // Draw an unrelated rectangle after renaming; undoing it MUST NOT revert the frame name
        const rect = UI.createElement("rectangle", {
          x: 420,
          y: 120,
          width: 80,
          height: 60,
        });
        expect(
          h.elements.filter((el) => !el.isDeleted && el.id === rect.id),
        ).toHaveLength(1);

        Keyboard.undo();
        expect(
          h.elements.filter((el) => !el.isDeleted && el.id === rect.id),
        ).toHaveLength(0);
        expect(getLiveFrame()?.name).toBe("Architecture");

        // While redo stack is non-empty, editingFrame MUST also block programmatic Redo
        act(() => {
          h.setState({ editingFrame: frameId });
        });
        const redoGuardInput = await waitFor(() => {
          const el = ownerDocument.querySelector(".frame-name input");
          expect(el).not.toBeNull();
          return el as HTMLInputElement;
        });
        act(() => {
          h.app.actionManager.executeAction(redoAction);
        });
        expect(
          h.elements.filter((el) => !el.isDeleted && el.id === rect.id),
        ).toHaveLength(0);
        fireEvent.blur(redoGuardInput);
        await waitFor(() => {
          expect(h.state.editingFrame).toBeNull();
        });

        // Next Undo reverts ONLY the frame rename (does NOT delete the frame!)
        Keyboard.undo();
        expect(getLiveFrame()).toBeDefined();
        expect(getLiveFrame()?.name).toBeNull();

        // Redo restores the rename, then the rectangle
        Keyboard.redo();
        expect(getLiveFrame()?.name).toBe("Architecture");
        Keyboard.redo();
        expect(
          h.elements.filter((el) => !el.isDeleted && el.id === rect.id),
        ).toHaveLength(1);

        // Hiding frame names mid-edit also trims & captures a discrete undo entry
        act(() => {
          h.setState({ editingFrame: frameId });
        });
        const hiddenInput = await waitFor(() => {
          const el = ownerDocument.querySelector(".frame-name input");
          expect(el).not.toBeNull();
          return el as HTMLInputElement;
        });
        fireEvent.change(hiddenInput, { target: { value: "  Hidden Trim  " } });
        act(() => {
          h.setState({
            frameRendering: { ...h.state.frameRendering, name: false },
          });
        });
        await waitFor(() => {
          expect(h.state.editingFrame).toBeNull();
        });
        expect(getLiveFrame()?.name).toBe("Hidden Trim");

        Keyboard.undo();
        expect(getLiveFrame()?.name).toBe("Architecture");

        // Re-enable frame names, test non-whitespace rename (no trim mutation) and whitespace-only no-op
        act(() => {
          h.setState({
            frameRendering: { ...h.state.frameRendering, name: true },
          });
        });
        act(() => {
          h.setState({ editingFrame: frameId });
        });
        const cleanInput = await waitFor(() => {
          const el = ownerDocument.querySelector(".frame-name input");
          expect(el).not.toBeNull();
          return el as HTMLInputElement;
        });
        const undoBeforeClean = API.getUndoStack().length;
        fireEvent.change(cleanInput, { target: { value: "Sprint 1" } });
        fireEvent.keyDown(cleanInput, { key: "Enter" });
        await waitFor(() => {
          expect(h.state.editingFrame).toBeNull();
        });
        expect(getLiveFrame()?.name).toBe("Sprint 1");
        expect(API.getUndoStack().length).toBe(undoBeforeClean + 1);
        Keyboard.undo();
        expect(getLiveFrame()?.name).toBe("Architecture");

        // Deleting the edited frame via updateScene (e.g. remote collaborator deletion)
        // MUST clear editingFrame so Undo/Redo never permanently locks up
        act(() => {
          h.setState({ editingFrame: frameId });
        });
        await waitFor(() => {
          expect(
            ownerDocument.querySelector(".frame-name input"),
          ).not.toBeNull();
        });

        const nextElements = h.elements.map((el) =>
          el.id === frameId ? newElementWith(el, { isDeleted: true }) : el,
        );
        act(() => {
          API.updateScene({
            elements: nextElements,
            captureUpdate: CaptureUpdateAction.NEVER,
          });
        });

        await waitFor(() => {
          expect(h.state.editingFrame).toBeNull();
        });

        // Subsequent edits & Undo/Redo work normally after remote frame deletion
        const afterDeleteRect = UI.createElement("rectangle", {
          x: 200,
          y: 260,
          width: 70,
          height: 50,
        });
        expect(
          h.elements.filter(
            (el) => !el.isDeleted && el.id === afterDeleteRect.id,
          ),
        ).toHaveLength(1);
        Keyboard.undo();
        expect(
          h.elements.filter(
            (el) => !el.isDeleted && el.id === afterDeleteRect.id,
          ),
        ).toHaveLength(0);
        Keyboard.redo();
        expect(
          h.elements.filter(
            (el) => !el.isDeleted && el.id === afterDeleteRect.id,
          ),
        ).toHaveLength(1);
      } finally {
        restoreOriginalGetBoundingClientRect();
      }
    });

    it("clears selectedLinearElement on disableInteraction (viewMode), remote deletion while non-editing, and focus-point pointerup so Undo/Redo never locks up", async () => {
      mockBoundingClientRect({
        width: 800,
        height: 600,
        x: 0,
        left: 0,
        y: 0,
        top: 0,
        right: 800,
        bottom: 600,
      });

      try {
        await render(
          React.createElement(Excalidraw, {
            handleKeyboardGlobally: true,
          }),
        );

        const canvas = GlobalTestState.interactiveCanvas;
        const ownerWindow = canvas.ownerDocument.defaultView!;
        const { h } = ownerWindow;

        await waitFor(() => {
          expect(h.state.width).toBe(800);
          expect(h.state.height).toBe(600);
        });

        const arrow = UI.createElement("arrow", {
          x: 100,
          y: 120,
          width: 140,
          height: 0,
        });
        const rect = UI.createElement("rectangle", {
          x: 340,
          y: 120,
          width: 80,
          height: 60,
        });
        const getLiveArrow = () =>
          h.scene.getNonDeletedElements().find((el) => el.id === arrow.id) as
            | NonDeleted<ExcalidrawArrowElement>
            | undefined;

        const liveArrow = getLiveArrow()!;
        expect(liveArrow).toBeDefined();

        // 1. ViewMode toggle (disableInteraction) while non-editing selectedLinearElement.isDragging === true
        API.setSelectedElements([liveArrow]);
        act(() => {
          h.app.setState({
            selectedLinearElement: {
              ...new LinearElementEditor(
                liveArrow,
                h.scene.getNonDeletedElementsMap(),
                false,
              ),
              isDragging: true,
            },
          });
        });
        expect(h.state.selectedLinearElement?.isDragging).toBe(true);

        // Enter & exit view mode
        API.setAppState({ viewModeEnabled: true });
        await waitFor(() => {
          expect(h.state.viewModeEnabled).toBe(true);
        });
        API.setAppState({ viewModeEnabled: false });
        await waitFor(() => {
          expect(h.state.viewModeEnabled).toBe(false);
        });

        expect(h.state.selectedLinearElement).toBeNull();
        Keyboard.undo();
        expect(
          h.elements.filter((el) => !el.isDeleted && el.id === rect.id),
        ).toHaveLength(0);
        Keyboard.redo();
        expect(
          h.elements.filter((el) => !el.isDeleted && el.id === rect.id),
        ).toHaveLength(1);

        // 2. ViewMode toggle while non-editing draggedFocusPointBinding === "start"
        API.setSelectedElements([getLiveArrow()!]);
        act(() => {
          h.app.setState({
            selectedLinearElement: {
              ...new LinearElementEditor(
                getLiveArrow()!,
                h.scene.getNonDeletedElementsMap(),
                false,
              ),
              draggedFocusPointBinding: "start",
            },
          });
        });
        API.setAppState({ viewModeEnabled: true });
        await waitFor(() => {
          expect(h.state.viewModeEnabled).toBe(true);
        });
        API.setAppState({ viewModeEnabled: false });
        await waitFor(() => {
          expect(h.state.viewModeEnabled).toBe(false);
        });
        expect(h.state.selectedLinearElement).toBeNull();

        // 3. Pointerup on focus-point drag clears BOTH draggedFocusPointBinding AND isDragging
        const mouse = new Pointer("mouse");
        API.setSelectedElements([getLiveArrow()!]);
        act(() => {
          mouse.downAt(100, 120);
        });
        act(() => {
          h.app.setState({
            selectedLinearElement: {
              ...new LinearElementEditor(
                getLiveArrow()!,
                h.scene.getNonDeletedElementsMap(),
                false,
              ),
              isDragging: true,
              draggedFocusPointBinding: "start",
            },
          });
        });
        act(() => {
          mouse.upAt(100, 120);
        });
        expect(
          h.state.selectedLinearElement?.draggedFocusPointBinding ?? null,
        ).toBeNull();
        expect(h.state.selectedLinearElement?.isDragging ?? false).toBe(false);

        // 4. Remote/API deletion of arrow while selectedLinearElement is non-editing & dragging
        const liveArrowBeforeDelete = getLiveArrow()!;
        API.setSelectedElements([liveArrowBeforeDelete]);
        act(() => {
          h.app.setState({
            selectedLinearElement: {
              ...new LinearElementEditor(
                liveArrowBeforeDelete,
                h.scene.getNonDeletedElementsMap(),
                false,
              ),
              isDragging: true,
              draggedFocusPointBinding: "end",
            },
          });
        });

        const nextElements = h.elements.map((el) =>
          el.id === arrow.id ? newElementWith(el, { isDeleted: true }) : el,
        );
        act(() => {
          API.updateScene({
            elements: nextElements,
            captureUpdate: CaptureUpdateAction.NEVER,
          });
        });

        await waitFor(() => {
          expect(h.state.selectedLinearElement).toBeNull();
        });

        // Subsequent Undo/Redo MUST work without lockout
        const afterDeleteRect = UI.createElement("rectangle", {
          x: 500,
          y: 240,
          width: 70,
          height: 50,
        });
        expect(
          h.elements.filter(
            (el) => !el.isDeleted && el.id === afterDeleteRect.id,
          ),
        ).toHaveLength(1);
        Keyboard.undo();
        expect(
          h.elements.filter(
            (el) => !el.isDeleted && el.id === afterDeleteRect.id,
          ),
        ).toHaveLength(0);
        Keyboard.redo();
        expect(
          h.elements.filter(
            (el) => !el.isDeleted && el.id === afterDeleteRect.id,
          ),
        ).toHaveLength(1);

        // 5. Multi-point line + viewModeEnabled toggle must clear multiElement, newElement, and selectedLinearElement
        // so exiting viewMode and clicking with the line tool never hits the invariant crash or Undo lockout
        act(() => {
          h.app.setActiveTool({ type: "line" });
        });
        act(() => {
          mouse.downAt(80, 320);
          mouse.upAt(80, 320);
        });
        expect(h.state.multiElement).not.toBeNull();
        expect(h.state.selectedLinearElement).not.toBeNull();

        API.setAppState({ viewModeEnabled: true });
        await waitFor(() => {
          expect(h.state.viewModeEnabled).toBe(true);
        });
        API.setAppState({ viewModeEnabled: false });
        await waitFor(() => {
          expect(h.state.viewModeEnabled).toBe(false);
        });

        expect(h.state.selectedLinearElement).toBeNull();
        expect(h.state.multiElement).toBeNull();
        expect(h.state.newElement).toBeNull();

        // Clicking canvas with line tool still active MUST NOT throw invariant crash
        act(() => {
          h.app.setActiveTool({ type: "line" });
        });
        expect(() => {
          act(() => {
            mouse.downAt(140, 320);
            mouse.upAt(140, 320);
          });
        }).not.toThrow();

        // 6. Multi-point line soft-deleted via API.updateScene must clear multiElement, newElement, and selectedLinearElement
        const activeMultiId = h.state.multiElement?.id;
        expect(activeMultiId).toBeDefined();
        expect(h.state.selectedLinearElement?.elementId).toBe(activeMultiId);

        act(() => {
          API.updateScene({
            elements: h.elements.map((el) =>
              el.id === activeMultiId
                ? newElementWith(el, { isDeleted: true })
                : el,
            ),
            captureUpdate: CaptureUpdateAction.NEVER,
          });
        });

        await waitFor(() => {
          expect(h.state.selectedLinearElement).toBeNull();
          expect(h.state.multiElement).toBeNull();
          expect(h.state.newElement).toBeNull();
        });

        // Subsequent canvas click does not crash and Undo/Redo works cleanly
        act(() => {
          h.app.setActiveTool({ type: "selection" });
        });
        const finalRect = UI.createElement("rectangle", {
          x: 520,
          y: 360,
          width: 60,
          height: 40,
        });
        expect(
          h.elements.filter((el) => !el.isDeleted && el.id === finalRect.id),
        ).toHaveLength(1);
        Keyboard.undo();
        expect(
          h.elements.filter((el) => !el.isDeleted && el.id === finalRect.id),
        ).toHaveLength(0);
        Keyboard.redo();
        expect(
          h.elements.filter((el) => !el.isDeleted && el.id === finalRect.id),
        ).toHaveLength(1);
      } finally {
        restoreOriginalGetBoundingClientRect();
      }
    });

    it("blocks Undo/Redo mid-gesture during Stats DragInput label scrubbing and tears down cleanly on pointerup, pointercancel, viewMode, and panel unmount", async () => {
      mockBoundingClientRect({
        width: 800,
        height: 600,
        x: 0,
        left: 0,
        y: 0,
        top: 0,
        right: 800,
        bottom: 600,
      });

      try {
        await render(
          React.createElement(Excalidraw, {
            handleKeyboardGlobally: true,
          }),
        );

        const canvas = GlobalTestState.interactiveCanvas;
        const ownerDocument = canvas.ownerDocument;
        const ownerWindow = ownerDocument.defaultView!;
        const { h } = ownerWindow;

        await waitFor(() => {
          expect(h.state.width).toBe(800);
          expect(h.state.height).toBe(600);
        });

        const rect = UI.createElement("rectangle", {
          x: 100,
          y: 100,
          width: 120,
          height: 80,
        });
        const extraRect = UI.createElement("rectangle", {
          x: 320,
          y: 100,
          width: 60,
          height: 60,
        });
        // Undo extraRect so both undoStack AND redoStack are non-empty
        Keyboard.undo();
        expect(
          h.elements.filter((el) => !el.isDeleted && el.id === extraRect.id),
        ).toHaveLength(0);

        const getLiveRect = () => h.scene.getNonDeletedElement(rect.id)!;

        API.setSelectedElements([getLiveRect()]);
        API.setAppState({
          stats: { ...h.state.stats, open: true },
        });

        const getWidthLabel = async () =>
          waitFor(() => {
            const label = ownerDocument.querySelector(
              '[data-testid="W"] .drag-input-label',
            ) as HTMLElement | null;
            expect(label).not.toBeNull();
            return label!;
          });

        // 1. Mid-scrub Undo & Redo MUST be blocked, then work cleanly after pointerup
        const widthLabel1 = await getWidthLabel();
        act(() => {
          fireEvent.pointerDown(widthLabel1, { clientX: 100, clientY: 100 });
          ownerWindow.dispatchEvent(
            new ownerWindow.PointerEvent("pointermove", {
              bubbles: true,
              clientX: 100,
              clientY: 100,
            }),
          );
          ownerWindow.dispatchEvent(
            new ownerWindow.PointerEvent("pointermove", {
              bubbles: true,
              clientX: 150,
              clientY: 100,
            }),
          );
        });
        expect(getLiveRect().width).toBe(170);

        // Mid-scrub Undo & Redo MUST be no-ops (must NOT delete rect or restore extraRect!)
        Keyboard.undo();
        expect(getLiveRect()).toBeDefined();
        expect(getLiveRect().width).toBe(170);
        Keyboard.redo();
        expect(
          h.elements.filter((el) => !el.isDeleted && el.id === extraRect.id),
        ).toHaveLength(0);

        act(() => {
          ownerWindow.dispatchEvent(
            new ownerWindow.PointerEvent("pointerup", {
              bubbles: true,
              clientX: 150,
              clientY: 100,
            }),
          );
        });
        expect(
          ownerDocument.body.classList.contains("excalidraw-cursor-resize"),
        ).toBe(false);

        // After pointerup, Undo reverts the scrub cleanly in 1 step, Redo restores it
        Keyboard.undo();
        expect(getLiveRect().width).toBe(120);
        Keyboard.redo();
        expect(getLiveRect().width).toBe(170);

        // 2. pointercancel mid-scrub tears down listeners, cursor class, and Undo guard
        const widthLabel2 = await getWidthLabel();
        act(() => {
          fireEvent.pointerDown(widthLabel2, { clientX: 100, clientY: 100 });
          ownerWindow.dispatchEvent(
            new ownerWindow.PointerEvent("pointermove", {
              bubbles: true,
              clientX: 100,
              clientY: 100,
            }),
          );
          ownerWindow.dispatchEvent(
            new ownerWindow.PointerEvent("pointermove", {
              bubbles: true,
              clientX: 130,
              clientY: 100,
            }),
          );
        });
        expect(getLiveRect().width).toBe(200);

        act(() => {
          ownerWindow.dispatchEvent(
            new ownerWindow.PointerEvent("pointercancel", {
              bubbles: true,
              clientX: 130,
              clientY: 100,
            }),
          );
        });
        expect(
          ownerDocument.body.classList.contains("excalidraw-cursor-resize"),
        ).toBe(false);
        // Stray pointermove after pointercancel MUST NOT mutate width
        act(() => {
          ownerWindow.dispatchEvent(
            new ownerWindow.PointerEvent("pointermove", {
              bubbles: true,
              clientX: 220,
              clientY: 100,
            }),
          );
        });
        expect(getLiveRect().width).toBe(200);
        // Undo works immediately (no permanent lockout)
        Keyboard.undo();
        expect(getLiveRect().width).toBe(170);

        // 3. viewModeEnabled toggle mid-scrub tears down cleanly so Undo works after exiting viewMode
        const widthLabel3 = await getWidthLabel();
        act(() => {
          fireEvent.pointerDown(widthLabel3, { clientX: 100, clientY: 100 });
          ownerWindow.dispatchEvent(
            new ownerWindow.PointerEvent("pointermove", {
              bubbles: true,
              clientX: 100,
              clientY: 100,
            }),
          );
          ownerWindow.dispatchEvent(
            new ownerWindow.PointerEvent("pointermove", {
              bubbles: true,
              clientX: 140,
              clientY: 100,
            }),
          );
        });
        expect(getLiveRect().width).toBe(210);

        API.setAppState({ viewModeEnabled: true });
        await waitFor(() => {
          expect(h.state.viewModeEnabled).toBe(true);
        });
        expect(
          ownerDocument.body.classList.contains("excalidraw-cursor-resize"),
        ).toBe(false);
        // Stray pointermove in viewMode MUST NOT mutate width
        act(() => {
          ownerWindow.dispatchEvent(
            new ownerWindow.PointerEvent("pointermove", {
              bubbles: true,
              clientX: 260,
              clientY: 100,
            }),
          );
        });
        expect(getLiveRect().width).toBe(210);

        API.setAppState({ viewModeEnabled: false });
        await waitFor(() => {
          expect(h.state.viewModeEnabled).toBe(false);
        });
        Keyboard.undo();
        expect(getLiveRect().width).toBe(170);

        // Re-select rect after viewMode cleared selection
        API.setSelectedElements([getLiveRect()]);

        // 4. Right-click (non-primary button) on label must NOT start scrub or lock Undo/Redo
        const widthLabelRightClick = await getWidthLabel();
        act(() => {
          fireEvent.pointerDown(widthLabelRightClick, {
            button: 2,
            clientX: 100,
            clientY: 100,
          });
          ownerWindow.dispatchEvent(
            new ownerWindow.PointerEvent("pointermove", {
              bubbles: true,
              clientX: 100,
              clientY: 100,
            }),
          );
          ownerWindow.dispatchEvent(
            new ownerWindow.PointerEvent("pointermove", {
              bubbles: true,
              clientX: 200,
              clientY: 100,
            }),
          );
        });
        expect(
          ownerDocument.body.classList.contains("excalidraw-cursor-resize"),
        ).toBe(false);
        expect(getLiveRect().width).toBe(170);
        expect(h.app.isScrubbingStatsInput()).toBe(false);

        // 5. window blur mid-scrub commits partial scrub, removes cursor class, ignores stray moves, and unblocks Undo/Redo
        const widthLabelBlur = await getWidthLabel();
        act(() => {
          fireEvent.pointerDown(widthLabelBlur, { clientX: 100, clientY: 100 });
          ownerWindow.dispatchEvent(
            new ownerWindow.PointerEvent("pointermove", {
              bubbles: true,
              clientX: 100,
              clientY: 100,
            }),
          );
          ownerWindow.dispatchEvent(
            new ownerWindow.PointerEvent("pointermove", {
              bubbles: true,
              clientX: 135,
              clientY: 100,
            }),
          );
        });
        expect(getLiveRect().width).toBe(205);
        expect(h.app.isScrubbingStatsInput()).toBe(true);

        act(() => {
          ownerWindow.dispatchEvent(new ownerWindow.Event("blur"));
        });
        expect(h.app.isScrubbingStatsInput()).toBe(false);
        expect(
          ownerDocument.body.classList.contains("excalidraw-cursor-resize"),
        ).toBe(false);
        // Stray pointermove after blur must NOT mutate width
        act(() => {
          ownerWindow.dispatchEvent(
            new ownerWindow.PointerEvent("pointermove", {
              bubbles: true,
              clientX: 280,
              clientY: 100,
            }),
          );
        });
        expect(getLiveRect().width).toBe(205);
        Keyboard.undo();
        expect(getLiveRect().width).toBe(170);

        // 6. Double pointerdown preserves active resize cursor for scrub #2 and commits scrub #1 cleanly
        API.setSelectedElements([getLiveRect()]);
        const widthLabelDouble = await getWidthLabel();
        act(() => {
          fireEvent.pointerDown(widthLabelDouble, {
            clientX: 100,
            clientY: 100,
          });
          ownerWindow.dispatchEvent(
            new ownerWindow.PointerEvent("pointermove", {
              bubbles: true,
              clientX: 100,
              clientY: 100,
            }),
          );
          ownerWindow.dispatchEvent(
            new ownerWindow.PointerEvent("pointermove", {
              bubbles: true,
              clientX: 115,
              clientY: 100,
            }),
          );
        });
        expect(getLiveRect().width).toBe(185);
        // Start scrub #2 without pointerup on scrub #1
        act(() => {
          fireEvent.pointerDown(widthLabelDouble, {
            clientX: 100,
            clientY: 100,
          });
        });
        expect(
          ownerDocument.body.classList.contains("excalidraw-cursor-resize"),
        ).toBe(true);
        act(() => {
          ownerWindow.dispatchEvent(
            new ownerWindow.PointerEvent("pointermove", {
              bubbles: true,
              clientX: 100,
              clientY: 100,
            }),
          );
          ownerWindow.dispatchEvent(
            new ownerWindow.PointerEvent("pointermove", {
              bubbles: true,
              clientX: 110,
              clientY: 100,
            }),
          );
          ownerWindow.dispatchEvent(
            new ownerWindow.PointerEvent("pointerup", {
              bubbles: true,
              clientX: 110,
              clientY: 100,
            }),
          );
        });
        expect(getLiveRect().width).toBe(195);
        Keyboard.undo();
        expect(getLiveRect().width).toBe(185);
        Keyboard.undo();
        expect(getLiveRect().width).toBe(170);

        // 7. Unmounting Stats panel mid-scrub cleans up listeners, cursor class, and Undo guard
        API.setSelectedElements([getLiveRect()]);
        const widthLabel4 = await getWidthLabel();
        act(() => {
          fireEvent.pointerDown(widthLabel4, { clientX: 100, clientY: 100 });
          ownerWindow.dispatchEvent(
            new ownerWindow.PointerEvent("pointermove", {
              bubbles: true,
              clientX: 100,
              clientY: 100,
            }),
          );
          ownerWindow.dispatchEvent(
            new ownerWindow.PointerEvent("pointermove", {
              bubbles: true,
              clientX: 120,
              clientY: 100,
            }),
          );
        });
        expect(getLiveRect().width).toBe(190);

        API.setAppState({
          stats: { ...h.state.stats, open: false },
        });
        await waitFor(() => {
          expect(
            ownerDocument.querySelector('[data-testid="W"] .drag-input-label'),
          ).toBeNull();
        });
        expect(
          ownerDocument.body.classList.contains("excalidraw-cursor-resize"),
        ).toBe(false);
        // Partial scrub committed cleanly on panel unmount -> Undo immediately reverts 190 -> 170
        Keyboard.undo();
        expect(getLiveRect().width).toBe(170);
        // Subsequent edits & Undo work normally after closing Stats mid-scrub
        const afterCloseRect = UI.createElement("rectangle", {
          x: 500,
          y: 300,
          width: 50,
          height: 50,
        });
        expect(
          h.elements.filter(
            (el) => !el.isDeleted && el.id === afterCloseRect.id,
          ),
        ).toHaveLength(1);
        Keyboard.undo();
        expect(
          h.elements.filter(
            (el) => !el.isDeleted && el.id === afterCloseRect.id,
          ),
        ).toHaveLength(0);
      } finally {
        restoreOriginalGetBoundingClientRect();
      }
    });

    it("keeps StoreSnapshot synced across deterministic post-merge re-indexing, same-version LWW tie-break, and structural repair so undo stays valid", async () => {
      await render(
        React.createElement(Excalidraw, {
          handleKeyboardGlobally: true,
        }),
      );
      const { h } =
        GlobalTestState.interactiveCanvas.ownerDocument.defaultView!;

      // 1. Deterministic post-merge re-indexing under CaptureUpdateAction.NEVER
      const localB = {
        ...API.createElement({
          id: "B",
          type: "rectangle",
          x: 10,
          y: 10,
          index: "a0" as FractionalIndex,
        }),
        version: 1,
        versionNonce: 20,
      };

      API.updateScene({
        elements: [localB],
        captureUpdate: CaptureUpdateAction.NEVER,
      });

      const remoteA = {
        ...API.createElement({
          id: "A",
          type: "rectangle",
          x: 200,
          y: 10,
          index: "a0" as FractionalIndex,
        }),
        version: 1,
        versionNonce: 10,
      } as unknown as RemoteExcalidrawElement;

      const reconciledCollision = reconcileElements(
        h.app.scene.getElementsIncludingDeleted(),
        [remoteA],
        h.state,
      );

      // reconcileElements must NOT mutate live Scene element B in place before updateScene
      expect(h.app.scene.getElement("B")?.index).toBe("a0");

      API.updateScene({
        elements: reconciledCollision,
        captureUpdate: CaptureUpdateAction.NEVER,
      });

      const liveA = h.app.scene.getElement("A")!;
      const liveB = h.app.scene.getElement("B")!;
      expect(liveA.index).toBe("a0");
      expect(liveB.index! > liveA.index!).toBe(true);
      expect(liveB.version).toBe(1);
      expect(liveB.versionNonce).toBe(20);
      expect(h.store.snapshot.elements.get("B")?.index).toBe(liveB.index);
      expect(API.getUndoStack().length).toBe(0);

      // Local edit on B + Ctrl+Z must preserve B's valid deduplicated index (never reverting to duplicate "a0")
      API.updateScene({
        elements: [liveA, newElementWith(liveB, { x: 250 })],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      expect(API.getUndoStack().length).toBe(1);
      expect(h.app.scene.getElement("B")?.x).toBe(250);

      Keyboard.undo();

      const afterUndoA = h.app.scene.getElement("A")!;
      const afterUndoB = h.app.scene.getElement("B")!;
      expect(afterUndoB.x).toBe(10);
      expect(afterUndoB.index).toBe(liveB.index);
      expect(afterUndoB.index! > afterUndoA.index!).toBe(true);
      expect(() =>
        validateFractionalIndices(h.app.scene.getElementsIncludingDeleted(), {
          shouldThrow: true,
          includeBoundTextValidation: true,
        }),
      ).not.toThrow();

      // 2. Same-version lower-versionNonce remote LWW tie-break under CaptureUpdateAction.NEVER
      const localT = {
        ...API.createElement({
          id: "T",
          type: "rectangle",
          x: 10,
          y: 10,
          index: "a0" as FractionalIndex,
        }),
        version: 1,
        versionNonce: 500,
      };
      API.updateScene({
        elements: [localT],
        captureUpdate: CaptureUpdateAction.NEVER,
      });

      const remoteWinnerT = {
        ...API.createElement({
          id: "T",
          type: "rectangle",
          x: 333,
          y: 10,
          index: "a0" as FractionalIndex,
        }),
        version: 1,
        versionNonce: 100,
      } as unknown as RemoteExcalidrawElement;

      const reconciledTie = reconcileElements(
        h.app.scene.getElementsIncludingDeleted(),
        [remoteWinnerT],
        h.state,
      );
      API.updateScene({
        elements: reconciledTie,
        captureUpdate: CaptureUpdateAction.NEVER,
      });

      expect(h.app.scene.getElement("T")?.x).toBe(333);
      expect(h.store.snapshot.elements.get("T")?.x).toBe(333);
      expect(h.store.snapshot.elements.get("T")?.versionNonce).toBe(100);

      API.updateScene({
        elements: [newElementWith(h.app.scene.getElement("T")!, { x: 777 })],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      Keyboard.undo();
      expect(h.app.scene.getElement("T")?.x).toBe(333);

      // 3. Post-merge same-version structural repair (remote deletes frame -> child frameId cleared to null)
      const frameF = {
        ...API.createElement({
          id: "F",
          type: "frame",
          x: 0,
          y: 0,
          width: 400,
          height: 300,
          index: "a0" as FractionalIndex,
        }),
        version: 1,
        versionNonce: 30,
      };
      const childC = {
        ...API.createElement({
          id: "C",
          type: "rectangle",
          x: 20,
          y: 20,
          frameId: "F",
          index: "a1" as FractionalIndex,
        }),
        version: 1,
        versionNonce: 42,
      };
      API.updateScene({
        elements: [frameF, childC],
        captureUpdate: CaptureUpdateAction.NEVER,
      });

      const remoteDeletedF = newElementWith(h.app.scene.getElement("F")!, {
        isDeleted: true,
      }) as unknown as RemoteExcalidrawElement;

      const reconciledRepair = reconcileElements(
        h.app.scene.getElementsIncludingDeleted(),
        [remoteDeletedF],
        h.state,
      );
      API.updateScene({
        elements: reconciledRepair,
        captureUpdate: CaptureUpdateAction.NEVER,
      });

      expect(h.app.scene.getElement("C")?.frameId).toBeNull();
      expect(h.store.snapshot.elements.get("C")?.frameId).toBeNull();

      API.updateScene({
        elements: [
          h.app.scene.getElement("F")!,
          newElementWith(h.app.scene.getElement("C")!, { x: 120 }),
        ],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      Keyboard.undo();
      expect(h.app.scene.getElement("C")?.x).toBe(20);
      expect(h.app.scene.getElement("C")?.frameId).toBeNull();

      // 4. Blocker #1 regression: active multiElement already captured in StoreSnapshot
      //    colliding on "a0" with a remote element gets in-place index update via inPlaceIds;
      //    Store.scheduleMicroAction must still sync StoreSnapshot.index so finalizing + Undo
      //    never reverts multiElement back to duplicate "a0".
      const activeMultiLine = {
        ...API.createElement({
          id: "Z_MULTI",
          type: "line",
          x: 50,
          y: 50,
          width: 40,
          height: 0,
          points: [pointFrom(0, 0), pointFrom(40, 0)],
          index: "a0" as FractionalIndex,
        }),
        version: 2,
        versionNonce: 70,
      };
      // Capture initial multiElement state into StoreSnapshot (mirrors App.tsx:8353 past LINE_CONFIRM_THRESHOLD)
      API.updateScene({
        elements: [activeMultiLine],
        captureUpdate: CaptureUpdateAction.NEVER,
      });
      const liveMulti = h.app.scene.getNonDeletedElement(
        "Z_MULTI",
      )! as NonDeleted<ExcalidrawLineElement>;
      API.setAppState({ multiElement: liveMulti });

      // Simulate an uncommitted local point added to multiElement mid-gesture (version 3 in Scene, snapshot still at version 2)
      act(() => {
        h.scene.mutateElement(liveMulti, {
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(40, 0),
            pointFrom<LocalPoint>(80, 20),
          ],
          width: 80,
          height: 20,
        });
      });
      expect(h.store.snapshot.elements.get("Z_MULTI")?.index).toBe("a0");
      expect(
        (h.store.snapshot.elements.get("Z_MULTI") as ExcalidrawLineElement)
          ?.points.length,
      ).toBe(2);

      // Remote peer sends "A_REMOTE" with colliding index "a0" while multiElement is active
      const remoteBeforeMulti = {
        ...API.createElement({
          id: "A_REMOTE",
          type: "rectangle",
          x: 300,
          y: 50,
          index: "a0" as FractionalIndex,
        }),
        version: 1,
        versionNonce: 15,
      } as unknown as RemoteExcalidrawElement;

      const reconciledMulti = reconcileElements(
        h.app.scene.getElementsIncludingDeleted(),
        [remoteBeforeMulti],
        h.state,
      );
      // Active multiElement preserved exact === ref identity and got deduplicated index
      expect(reconciledMulti.find((el) => el.id === "Z_MULTI")).toBe(liveMulti);
      expect(liveMulti.index! > "a0").toBe(true);

      API.updateScene({
        elements: reconciledMulti,
        captureUpdate: CaptureUpdateAction.NEVER,
      });

      // StoreSnapshot MUST have synced Z_MULTI's new index WITHOUT swallowing uncommitted 3rd point
      expect(h.store.snapshot.elements.get("Z_MULTI")?.index).toBe(
        liveMulti.index,
      );
      expect(
        (h.store.snapshot.elements.get("Z_MULTI") as ExcalidrawLineElement)
          ?.points.length,
      ).toBe(2);

      // Finalize multiElement (clears multiElement and commits durable increment)
      API.setAppState({ multiElement: null });
      API.updateScene({
        elements: [
          h.app.scene.getElement("A_REMOTE")!,
          newElementWith(liveMulti, {
            points: [
              pointFrom<LocalPoint>(0, 0),
              pointFrom<LocalPoint>(40, 0),
              pointFrom<LocalPoint>(80, 20),
            ],
            width: 80,
            height: 20,
          }),
        ],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      // Undo must revert the uncommitted 3rd point back to 2 points while keeping Z_MULTI's valid deduplicated index
      Keyboard.undo();
      const undoneMulti = h.app.scene.getElement(
        "Z_MULTI",
      )! as ExcalidrawLineElement;
      const undoneRemote = h.app.scene.getElement("A_REMOTE")!;
      expect(undoneMulti.points.length).toBe(2);
      expect(undoneMulti.index).toBe(liveMulti.index);
      expect(undoneMulti.index! > undoneRemote.index!).toBe(true);
      expect(() =>
        validateFractionalIndices(h.app.scene.getElementsIncludingDeleted(), {
          shouldThrow: true,
          includeBoundTextValidation: true,
        }),
      ).not.toThrow();
    });

    it("preserves redoStack and avoids dead Undo entries when canceling brand-new free text or arrow-endpoint text, while still capturing non-empty creation and existing-text deletion (#134)", async () => {
      await render(
        React.createElement(Excalidraw, {
          handleKeyboardGlobally: true,
        }),
      );
      const { h } =
        GlobalTestState.interactiveCanvas.ownerDocument.defaultView!;
      const mouse = new Pointer("mouse");

      // 1. Create two rectangles and Undo the second so redoStack has 1 entry
      const rect1 = UI.createElement("rectangle", {
        x: 20,
        y: 20,
        width: 100,
        height: 80,
      });
      const rect2 = UI.createElement("rectangle", {
        x: 200,
        y: 20,
        width: 100,
        height: 80,
      });
      Keyboard.undo();

      expect(API.getUndoStack().length).toBe(1);
      expect(API.getRedoStack().length).toBe(1);
      expect(h.scene.getNonDeletedElements().map((el) => el.id)).toEqual([
        rect1.id,
      ]);

      // 2a. Text tool click on blank canvas -> Esc without typing must preserve redoStack & avoid dead Undo
      UI.clickTool("text");
      mouse.clickAt(350, 250);
      const escEditor = await getTextEditor();
      Keyboard.exitTextEditor(escEditor);

      expect(h.state.editingTextElement).toBeNull();
      expect(API.getUndoStack().length).toBe(1);
      expect(API.getRedoStack().length).toBe(1);
      expect(h.scene.getNonDeletedElements().map((el) => el.id)).toEqual([
        rect1.id,
      ]);

      // 2b. Text tool click on blank canvas -> click away (blur) without typing must also preserve redoStack
      UI.clickTool("text");
      mouse.clickAt(400, 300);
      const blurEditor = await getTextEditor();
      act(() => {
        blurEditor.blur();
      });

      expect(h.state.editingTextElement).toBeNull();
      expect(API.getUndoStack().length).toBe(1);
      expect(API.getRedoStack().length).toBe(1);
      // Subsequent appState-only durable actions (select / Ctrl+A) must NOT leak
      // ghost text tombstones into ElementsDelta or wipe redoStack
      mouse.select(rect1);
      Keyboard.withModifierKeys({ ctrl: true }, () => {
        Keyboard.keyPress(KEYS.A);
      });
      for (const entry of API.getUndoStack().slice(1)) {
        expect(entry.elements.isEmpty()).toBe(true);
      }
      expect(API.getRedoStack().length).toBe(1);
      expect(h.scene.getNonDeletedElements().map((el) => el.id)).toEqual([
        rect1.id,
      ]);

      // Redo must restore rect2 cleanly and Undo must revert rect2 in a single step
      const undoBeforeRedo = API.getUndoStack().length;
      Keyboard.redo();
      expect(API.getUndoStack().length).toBe(undoBeforeRedo + 1);
      expect(API.getRedoStack().length).toBe(0);
      expect(h.scene.getNonDeletedElements().map((el) => el.id)).toEqual([
        rect1.id,
        rect2.id,
      ]);
      Keyboard.undo();
      expect(API.getUndoStack().length).toBe(undoBeforeRedo);
      expect(API.getRedoStack().length).toBe(1);
      expect(h.scene.getNonDeletedElements().map((el) => el.id)).toEqual([
        rect1.id,
      ]);

      // 3. Arrow-endpoint text: typing transient text (which re-routes arrow) then clearing & canceling
      //    must remove temporary binding, restore arrow's exact pre-edit geometry, and preserve redoStack
      //    across subsequent selection / Ctrl+A
      const arrow1 = UI.createElement("arrow", {
        x: 100,
        y: 350,
        width: 0,
        height: -150,
      });
      const rect3 = UI.createElement("rectangle", {
        x: 450,
        y: 20,
        width: 80,
        height: 60,
      });
      Keyboard.undo();
      const undoBeforeArrowText = API.getUndoStack().length;
      expect(API.getRedoStack().length).toBe(1);

      const liveArrowBefore = h.scene.getNonDeletedElement(
        arrow1.id,
      )! as NonDeleted<ExcalidrawArrowElement>;
      const preArrowGeom = {
        x: liveArrowBefore.x,
        y: liveArrowBefore.y,
        width: liveArrowBefore.width,
        height: liveArrowBefore.height,
        points: liveArrowBefore.points.map((p) => [p[0], p[1]] as const),
      };
      const endPt = liveArrowBefore.points[liveArrowBefore.points.length - 1];
      const endpointX = liveArrowBefore.x + endPt[0];
      const endpointY = liveArrowBefore.y + endPt[1];

      UI.clickTool("text");
      mouse.moveTo(endpointX, endpointY);
      expect(h.state.textToolHover).toEqual({
        type: "arrow",
        elementId: arrow1.id,
        anchor: "end",
      });
      mouse.clickAt(endpointX, endpointY);
      const endpointEditor = await getTextEditor();
      // Temporary binding was created during pointerDown before submit
      expect(
        (
          h.scene.getNonDeletedElement(
            arrow1.id,
          )! as NonDeleted<ExcalidrawArrowElement>
        ).endBinding,
      ).not.toBeNull();

      // Type transient text (mutates arrow geometry via updateBoundElements) then clear to "" and cancel
      updateTextEditor(endpointEditor, "transient label");
      updateTextEditor(endpointEditor, "");
      Keyboard.exitTextEditor(endpointEditor);

      expect(h.state.editingTextElement).toBeNull();
      expect(API.getUndoStack().length).toBe(undoBeforeArrowText);
      expect(API.getRedoStack().length).toBe(1);
      // Subsequent selection / Ctrl+A must still preserve redoStack & record zero element deltas
      mouse.select(rect1);
      Keyboard.withModifierKeys({ ctrl: true }, () => {
        Keyboard.keyPress(KEYS.A);
      });

      const liveArrowAfter = h.scene.getNonDeletedElement(
        arrow1.id,
      )! as NonDeleted<ExcalidrawArrowElement>;
      expect(liveArrowAfter.startBinding).toBeNull();
      expect(liveArrowAfter.endBinding).toBeNull();
      expect(liveArrowAfter.x).toBe(preArrowGeom.x);
      expect(liveArrowAfter.y).toBe(preArrowGeom.y);
      expect(liveArrowAfter.width).toBe(preArrowGeom.width);
      expect(liveArrowAfter.height).toBe(preArrowGeom.height);
      expect(liveArrowAfter.points).toEqual(preArrowGeom.points);
      for (const entry of API.getUndoStack().slice(undoBeforeArrowText)) {
        expect(entry.elements.isEmpty()).toBe(true);
      }
      expect(API.getRedoStack().length).toBe(1);

      // Redo still restores rect3 cleanly
      Keyboard.redo();
      expect(h.scene.getNonDeletedElement(rect3.id)).not.toBeNull();

      // 3b. Small (10x10) container with a bound arrow: double-click opens & expands container;
      //     typing multi-line whitespace then canceling must restore exact 10x10 container,
      //     restore bound arrow geometry, and preserve redoStack across selection / Ctrl+A
      const smallRect = UI.createElement("rectangle", {
        x: 20,
        y: 420,
        width: 10,
        height: 10,
      });
      const containerArrow = UI.createElement("arrow", {
        x: 200,
        y: 425,
        width: -160,
        height: 0,
      });
      act(() => {
        const liveSmall = h.scene.getNonDeletedElement(
          smallRect.id,
        )! as NonDeleted<ExcalidrawBindableElement>;
        const liveBoundArrow = h.scene.getNonDeletedElement(
          containerArrow.id,
        )! as NonDeleted<ExcalidrawArrowElement>;
        bindBindingElement(
          liveBoundArrow,
          liveSmall,
          "orbit",
          "end",
          h.scene,
          DEFAULT_ZOOM,
        );
        updateBoundArrow(
          liveBoundArrow,
          h.scene,
          h.scene.getNonDeletedElementsMap(),
        );
      });
      API.updateScene({
        elements: h.scene.getElementsIncludingDeleted(),
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      const rect4 = UI.createElement("rectangle", {
        x: 450,
        y: 120,
        width: 60,
        height: 40,
      });
      Keyboard.undo();
      const undoBeforeContainerCancel = API.getUndoStack().length;
      expect(API.getRedoStack().length).toBe(1);

      const smallBefore = h.scene.getNonDeletedElement(smallRect.id)!;
      const smallBeforeGeom = {
        x: smallBefore.x,
        y: smallBefore.y,
        width: smallBefore.width,
        height: smallBefore.height,
      };
      const boundArrowBefore = h.scene.getNonDeletedElement(
        containerArrow.id,
      )! as NonDeleted<ExcalidrawArrowElement>;
      const boundArrowBeforeEndGlobal = [
        boundArrowBefore.x +
          boundArrowBefore.points[boundArrowBefore.points.length - 1][0],
        boundArrowBefore.y +
          boundArrowBefore.points[boundArrowBefore.points.length - 1][1],
      ];

      API.setSelectedElements([smallBefore]);
      Keyboard.keyPress(KEYS.ENTER);
      const containerEditor = await getTextEditor();
      expect(h.state.editingTextElement?.containerId).toBe(smallRect.id);
      // Opening editor on 10x10 container expanded it beyond 10x10
      const expandedSmall = h.scene.getNonDeletedElement(smallRect.id)!;
      expect(
        expandedSmall.width > smallBeforeGeom.width ||
          expandedSmall.height > smallBeforeGeom.height,
      ).toBe(true);

      // Type multi-line whitespace then cancel
      updateTextEditor(containerEditor, "   \n   \n   ");
      Keyboard.exitTextEditor(containerEditor);

      expect(h.state.editingTextElement).toBeNull();
      expect(API.getUndoStack().length).toBe(undoBeforeContainerCancel);
      expect(API.getRedoStack().length).toBe(1);
      mouse.select(rect1);
      Keyboard.withModifierKeys({ ctrl: true }, () => {
        Keyboard.keyPress(KEYS.A);
      });

      const smallAfter = h.scene.getNonDeletedElement(smallRect.id)!;
      expect(smallAfter.x).toBe(smallBeforeGeom.x);
      expect(smallAfter.y).toBe(smallBeforeGeom.y);
      expect(smallAfter.width).toBe(smallBeforeGeom.width);
      expect(smallAfter.height).toBe(smallBeforeGeom.height);
      expect(
        (smallAfter.boundElements ?? []).some((b) => b.type === "text"),
      ).toBe(false);

      const boundArrowAfter = h.scene.getNonDeletedElement(
        containerArrow.id,
      )! as NonDeleted<ExcalidrawArrowElement>;
      const boundArrowAfterEndGlobal = [
        boundArrowAfter.x +
          boundArrowAfter.points[boundArrowAfter.points.length - 1][0],
        boundArrowAfter.y +
          boundArrowAfter.points[boundArrowAfter.points.length - 1][1],
      ];
      expect(boundArrowAfterEndGlobal[0]).toBeCloseTo(
        boundArrowBeforeEndGlobal[0],
        1,
      );
      expect(boundArrowAfterEndGlobal[1]).toBeCloseTo(
        boundArrowBeforeEndGlobal[1],
        1,
      );
      for (const entry of API.getUndoStack().slice(undoBeforeContainerCancel)) {
        expect(entry.elements.isEmpty()).toBe(true);
      }
      expect(API.getRedoStack().length).toBe(1);

      Keyboard.redo();
      expect(h.scene.getNonDeletedElement(rect4.id)).not.toBeNull();

      // 4. Typing non-empty free text still captures creation cleanly, clearing existing text captures deletion,
      //    and a mid-edit style change on brand-new text followed by clearing to "" still captures deletion
      const undoBeforeMidEditStyle = API.getUndoStack().length;
      UI.clickTool("text");
      mouse.clickAt(350, 220);
      const midStyleEditor = await getTextEditor();
      const midStyleTextId = h.state.editingTextElement!.id;
      updateTextEditor(midStyleEditor, "styled");
      act(() => {
        h.app.actionManager.executeAction(actionChangeStrokeColor, "ui", {
          color: "#e03131",
        });
      });
      // Mid-edit style action committed the brand-new text into store.snapshot
      expect(h.store.snapshot.elements.get(midStyleTextId)?.isDeleted).toBe(
        false,
      );
      updateTextEditor(midStyleEditor, "");
      act(() => {
        midStyleEditor.blur();
      });
      expect(h.state.editingTextElement).toBeNull();
      expect(h.scene.getNonDeletedElement(midStyleTextId)).toBeNull();
      expect(API.getUndoStack().length).toBeGreaterThan(undoBeforeMidEditStyle);
      Keyboard.undo();
      const restoredStyledText = h.scene.getNonDeletedElement(
        midStyleTextId,
      )! as NonDeleted<ExcalidrawTextElement>;
      expect(restoredStyledText.text).toBe("styled");
      expect(restoredStyledText.strokeColor).toBe("#e03131");

      const undoBeforeNonEmpty = API.getUndoStack().length;
      UI.clickTool("text");
      mouse.clickAt(350, 260);
      const createEditor = await getTextEditor();
      updateTextEditor(createEditor, "hello");
      act(() => {
        createEditor.blur();
      });

      expect(h.state.editingTextElement).toBeNull();
      expect(API.getUndoStack().length).toBe(undoBeforeNonEmpty + 1);
      const createdText = h.scene
        .getNonDeletedElements()
        .find(
          (el): el is Ordered<NonDeleted<ExcalidrawTextElement>> =>
            isTextElement(el) && el.text === "hello",
        );
      expect(createdText).toBeDefined();

      Keyboard.undo();
      expect(h.scene.getNonDeletedElement(createdText!.id)).toBeNull();
      Keyboard.redo();
      expect(h.scene.getNonDeletedElement(createdText!.id)).not.toBeNull();

      // Edit existing text and clear it -> deletion MUST be captured in Undo history
      const undoBeforeClear = API.getUndoStack().length;
      const liveText = h.scene.getNonDeletedElement(
        createdText!.id,
      )! as NonDeleted<ExcalidrawTextElement>;
      mouse.doubleClickAt(
        liveText.x + liveText.width / 2,
        liveText.y + liveText.height / 2,
      );
      const editEditor = await getTextEditor();
      updateTextEditor(editEditor, "");
      act(() => {
        editEditor.blur();
      });

      expect(h.scene.getNonDeletedElement(createdText!.id)).toBeNull();
      expect(API.getUndoStack().length).toBe(undoBeforeClear + 1);
      Keyboard.undo();
      const restoredText = h.scene.getNonDeletedElement(
        createdText!.id,
      )! as NonDeleted<ExcalidrawTextElement>;
      expect(restoredText.text).toBe("hello");
    });

    it("preserves redoStack and never resurrects ghost 0x0 arrows or lines when canceling 0-length multi-point gestures, while valid multi-point creation still commits cleanly (#134)", async () => {
      await render(
        React.createElement(Excalidraw, {
          handleKeyboardGlobally: true,
        }),
      );
      const { h } =
        GlobalTestState.interactiveCanvas.ownerDocument.defaultView!;
      const mouse = new Pointer("mouse");

      for (const tool of ["arrow", "line"] as const) {
        API.setElements([]);
        API.updateScene({
          elements: [],
          captureUpdate: CaptureUpdateAction.NEVER,
        });
        act(() => {
          h.history.clear();
        });

        const rectA = UI.createElement("rectangle", {
          x: 20,
          y: 20,
          width: 80,
          height: 60,
        });
        const rectB = UI.createElement("rectangle", {
          x: 150,
          y: 20,
          width: 80,
          height: 60,
        });
        Keyboard.undo();

        const undoBefore = API.getUndoStack().length;
        expect(undoBefore).toBe(1);
        expect(API.getRedoStack().length).toBe(1);
        expect(h.scene.getNonDeletedElements().map((el) => el.id)).toEqual([
          rectA.id,
        ]);

        if (tool === "arrow") {
          // B1. 0-length multi-point arrow -> move >= LINE_CONFIRM_THRESHOLD -> Esc
          //     (triggers App.tsx:8713 premature capture of degenerate 0x0 arrow before fix)
          UI.clickTool(tool);
          mouse.clickAt(300, 300);
          mouse.clickAt(300, 300);
          mouse.moveTo(300 + LINE_CONFIRM_THRESHOLD + 40, 300);
          Keyboard.keyPress(KEYS.ESCAPE);

          expect(API.getUndoStack().length).toBe(undoBefore);
          expect(API.getRedoStack().length).toBe(1);
          expect(
            h.scene.getNonDeletedElements().filter((el) => el.type === tool),
          ).toHaveLength(0);

          // Redo + Undo must restore/revert rectB cleanly without resurrecting any ghost 0x0 arrow
          Keyboard.redo();
          expect(h.scene.getNonDeletedElements().map((el) => el.id)).toEqual([
            rectA.id,
            rectB.id,
          ]);
          Keyboard.undo();
          expect(h.scene.getNonDeletedElements().map((el) => el.id)).toEqual([
            rectA.id,
          ]);
          expect(API.getUndoStack().length).toBe(undoBefore);
          expect(API.getRedoStack().length).toBe(1);

          // B2. 0-length multi-point arrow -> Esc WITHOUT moving >= LINE_CONFIRM_THRESHOLD
          //     (triggers actionFinalize.tsx:368-377 with shouldCommit=true before fix)
          UI.clickTool(tool);
          mouse.clickAt(320, 320);
          mouse.clickAt(320, 320);
          Keyboard.keyPress(KEYS.ESCAPE);

          expect(API.getUndoStack().length).toBe(undoBefore);
          expect(API.getRedoStack().length).toBe(1);
          expect(
            h.scene.getNonDeletedElements().filter((el) => el.type === tool),
          ).toHaveLength(0);

          // B3. 0-length multi-point arrow -> commit-zone click finalize
          //     (triggers actionFinalize.tsx:214-263 before fix)
          UI.clickTool(tool);
          mouse.clickAt(340, 340);
          mouse.clickAt(340, 340);
          mouse.clickAt(340, 340);

          expect(API.getUndoStack().length).toBe(undoBefore);
          expect(API.getRedoStack().length).toBe(1);
          expect(
            h.scene.getNonDeletedElements().filter((el) => el.type === tool),
          ).toHaveLength(0);

          // B3b. 0-length elbow arrow -> 2nd click at origin (App.tsx:10217 -> actionFinalize data path)
          API.setAppState({ currentItemArrowType: ARROW_TYPE.elbow });
          UI.clickTool(tool);
          mouse.clickAt(350, 350);
          mouse.clickAt(350, 350);
          API.setAppState({ currentItemArrowType: ARROW_TYPE.round });

          expect(API.getUndoStack().length).toBe(undoBefore);
          expect(API.getRedoStack().length).toBe(1);
          expect(
            h.scene.getNonDeletedElements().filter((el) => el.type === tool),
          ).toHaveLength(0);

          // B3c. Grid-mode arrow drag >= MINIMUM_ARROW_SIZE that snaps back to 0x0 on pointerUp
          //      (triggers App.tsx:11626 premature scheduleCapture overriding actionFinalize NEVER before fix)
          API.setAppState({ gridModeEnabled: true, gridSize: 50 });
          UI.clickTool(tool);
          mouse.downAt(300, 300);
          mouse.moveTo(300 + MINIMUM_ARROW_SIZE + 2, 300);
          mouse.upAt(300 + MINIMUM_ARROW_SIZE + 2, 300);
          API.setAppState({ gridModeEnabled: false });

          expect(API.getUndoStack().length).toBe(undoBefore);
          expect(API.getRedoStack().length).toBe(1);
          expect(
            h.scene.getNonDeletedElements().filter((el) => el.type === tool),
          ).toHaveLength(0);
        }

        // B4. Single click -> Esc without moving, and Single click -> move -> Esc (both arrow & line)
        UI.clickTool(tool);
        mouse.clickAt(360, 360);
        Keyboard.keyPress(KEYS.ESCAPE);
        expect(API.getUndoStack().length).toBe(undoBefore);
        expect(API.getRedoStack().length).toBe(1);
        expect(
          h.scene.getNonDeletedElements().filter((el) => el.type === tool),
        ).toHaveLength(0);

        UI.clickTool(tool);
        mouse.clickAt(360, 360);
        mouse.moveTo(360 + LINE_CONFIRM_THRESHOLD + 40, 360);
        Keyboard.keyPress(KEYS.ESCAPE);
        expect(API.getUndoStack().length).toBe(undoBefore);
        expect(API.getRedoStack().length).toBe(1);
        expect(
          h.scene.getNonDeletedElements().filter((el) => el.type === tool),
        ).toHaveLength(0);

        // Redo + Undo after 1-click cancel must restore/revert rectB cleanly without ghost elements
        Keyboard.redo();
        expect(h.scene.getNonDeletedElements().map((el) => el.id)).toEqual([
          rectA.id,
          rectB.id,
        ]);
        Keyboard.undo();
        expect(h.scene.getNonDeletedElements().map((el) => el.id)).toEqual([
          rectA.id,
        ]);

        // B5. Valid multi-point creation: Click 1 -> move -> Click 2 -> move -> Esc commits 2-point element
        UI.clickTool(tool);
        mouse.clickAt(100, 400);
        mouse.moveTo(220, 400);
        mouse.clickAt(220, 400);
        mouse.moveTo(280, 460);
        Keyboard.keyPress(KEYS.ESCAPE);

        const committed1 = h.scene
          .getNonDeletedElements()
          .filter(
            (
              el,
            ): el is Ordered<
              NonDeleted<ExcalidrawLineElement | ExcalidrawArrowElement>
            > => isLinearElement(el) && el.type === tool,
          );
        expect(committed1).toHaveLength(1);
        expect(committed1[0].points.length).toBe(2);
        expect(committed1[0].width).toBeGreaterThan(50);

        Keyboard.undo();
        expect(h.scene.getNonDeletedElement(committed1[0].id)).toBeNull();
        Keyboard.redo();
        expect(h.scene.getNonDeletedElement(committed1[0].id)).not.toBeNull();

        // B6. Valid 2-point creation: Click 1 -> move -> Click 2 -> Esc (no second move) commits cleanly
        UI.clickTool(tool);
        mouse.clickAt(100, 500);
        mouse.moveTo(220, 500);
        mouse.clickAt(220, 500);
        Keyboard.keyPress(KEYS.ESCAPE);

        const committed2 = h.scene
          .getNonDeletedElements()
          .filter(
            (
              el,
            ): el is Ordered<
              NonDeleted<ExcalidrawLineElement | ExcalidrawArrowElement>
            > =>
              isLinearElement(el) &&
              el.type === tool &&
              el.id !== committed1[0].id,
          );
        expect(committed2).toHaveLength(1);
        expect(committed2[0].points.length).toBe(2);
        expect(committed2[0].width).toBeGreaterThan(50);

        Keyboard.undo();
        expect(h.scene.getNonDeletedElement(committed2[0].id)).toBeNull();
        Keyboard.redo();
        expect(h.scene.getNonDeletedElement(committed2[0].id)).not.toBeNull();

        if (tool === "arrow") {
          // B7. Collapsing an EXISTING committed arrow to 0x0 and finalizing
          //     must still record deletion in Undo history so Undo restores it
          const existingId = committed2[0].id;
          const undoBeforeCollapse = API.getUndoStack().length;
          Keyboard.withModifierKeys({ ctrl: true }, () => {
            Keyboard.keyPress(KEYS.ENTER);
          });
          expect(h.state.selectedLinearElement?.isEditing).toBe(true);
          mouse.downAt(220, 500);
          mouse.moveTo(100, 500);
          mouse.up();
          expect(h.scene.getNonDeletedElement(existingId)).toBeNull();
          expect(API.getUndoStack().length).toBeGreaterThan(undoBeforeCollapse);
          Keyboard.undo();
          expect(h.scene.getNonDeletedElement(existingId)).not.toBeNull();
        }
      }
    });

    it("preserves concurrent updateScene container and arrow geometry when an open empty new text editor closes (#134b)", async () => {
      await render(
        React.createElement(Excalidraw, {
          handleKeyboardGlobally: true,
        }),
      );
      const { h } =
        GlobalTestState.interactiveCanvas.ownerDocument.defaultView!;
      const mouse = new Pointer("mouse");

      // A. Container pre-edit snapshot invalidated by concurrent updateScene (EVENTUALLY and NEVER)
      for (const captureUpdate of [
        CaptureUpdateAction.EVENTUALLY,
        CaptureUpdateAction.NEVER,
      ] as const) {
        const smallRect = UI.createElement("rectangle", {
          x: 20,
          y: 40,
          width: 10,
          height: 10,
        });
        const liveSmall = h.scene.getNonDeletedElement(smallRect.id)!;
        API.setSelectedElements([liveSmall]);
        Keyboard.keyPress(KEYS.ENTER);
        const containerEditor = await getTextEditor();
        expect(h.state.editingTextElement?.containerId).toBe(smallRect.id);

        // Concurrent remote/host updateScene moves & resizes the container while empty editor is open
        const concurrentElements = h.scene
          .getElementsIncludingDeleted()
          .map((el) =>
            el.id === smallRect.id
              ? newElementWith(el, {
                  x: 400,
                  y: 300,
                  width: 200,
                  height: 150,
                })
              : el,
          );
        API.updateScene({
          elements: concurrentElements,
          captureUpdate,
        });

        // Closing the empty editor must NOT revert the container to stale (20, 40, 10, 10)
        Keyboard.exitTextEditor(containerEditor);
        expect(h.state.editingTextElement).toBeNull();

        const containerAfter = h.scene.getNonDeletedElement(smallRect.id)!;
        expect(containerAfter.x).toBe(400);
        expect(containerAfter.y).toBe(300);
        expect(containerAfter.width).toBe(200);
        expect(containerAfter.height).toBe(150);
      }

      // B. Arrow-endpoint pre-edit snapshot invalidated by concurrent updateScene (EVENTUALLY and NEVER)
      for (const captureUpdate of [
        CaptureUpdateAction.EVENTUALLY,
        CaptureUpdateAction.NEVER,
      ] as const) {
        const arrow = UI.createElement("arrow", {
          x: 100,
          y: 350,
          width: 0,
          height: -150,
        });
        const liveArrow = h.scene.getNonDeletedElement(
          arrow.id,
        )! as NonDeleted<ExcalidrawArrowElement>;
        const endPt = liveArrow.points[liveArrow.points.length - 1];
        const endpointX = liveArrow.x + endPt[0];
        const endpointY = liveArrow.y + endPt[1];

        UI.clickTool("text");
        mouse.moveTo(endpointX, endpointY);
        expect(h.state.textToolHover).toEqual({
          type: "arrow",
          elementId: arrow.id,
          anchor: "end",
        });
        mouse.clickAt(endpointX, endpointY);
        const arrowEditor = await getTextEditor();
        expect(h.state.editingTextElement).not.toBeNull();

        const movedPoints = [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(140, 60),
        ];
        const concurrentElements = h.scene
          .getElementsIncludingDeleted()
          .map((el) =>
            el.id === arrow.id && isArrowElement(el)
              ? newElementWith(el, {
                  x: 500,
                  y: 250,
                  width: 140,
                  height: 60,
                  points: movedPoints,
                })
              : el,
          );
        API.updateScene({
          elements: concurrentElements,
          captureUpdate,
        });

        Keyboard.exitTextEditor(arrowEditor);
        expect(h.state.editingTextElement).toBeNull();

        const arrowAfter = h.scene.getNonDeletedElement(
          arrow.id,
        )! as NonDeleted<ExcalidrawArrowElement>;
        expect(arrowAfter.x).toBe(500);
        expect(arrowAfter.y).toBe(250);
        expect(arrowAfter.width).toBe(140);
        expect(arrowAfter.height).toBe(60);
        expect(arrowAfter.points).toEqual(movedPoints);
      }

      // C. Unrelated concurrent updateScene (moving only a sibling) must NOT wipe
      //    pendingNewTextPreEdit: closing empty editor must still restore smallRect & arrow
      const siblingRect = UI.createElement("rectangle", {
        x: 600,
        y: 20,
        width: 80,
        height: 60,
      });
      const smallForUnrelated = UI.createElement("rectangle", {
        x: 20,
        y: 40,
        width: 10,
        height: 10,
      });
      API.setSelectedElements([
        h.scene.getNonDeletedElement(smallForUnrelated.id)!,
      ]);
      Keyboard.keyPress(KEYS.ENTER);
      const unrelatedContainerEditor = await getTextEditor();
      expect(
        h.scene.getNonDeletedElement(smallForUnrelated.id)!.height,
      ).toBeGreaterThan(10);

      API.updateScene({
        elements: h.scene
          .getElementsIncludingDeleted()
          .map((el) =>
            el.id === siblingRect.id
              ? newElementWith(el, { x: 700, y: 80 })
              : el,
          ),
        captureUpdate: CaptureUpdateAction.EVENTUALLY,
      });

      Keyboard.exitTextEditor(unrelatedContainerEditor);
      expect(h.state.editingTextElement).toBeNull();
      expect(h.scene.getNonDeletedElement(siblingRect.id)!.x).toBe(700);
      const smallRestored = h.scene.getNonDeletedElement(smallForUnrelated.id)!;
      expect(smallRestored.x).toBe(20);
      expect(smallRestored.y).toBe(40);
      expect(smallRestored.width).toBe(10);
      expect(smallRestored.height).toBe(10);

      // Same for arrow-endpoint text + unrelated sibling updateScene
      const arrowForUnrelated = UI.createElement("arrow", {
        x: 100,
        y: 420,
        width: 0,
        height: -150,
      });
      const liveArrowUnrelated = h.scene.getNonDeletedElement(
        arrowForUnrelated.id,
      )! as NonDeleted<ExcalidrawArrowElement>;
      const preUnrelatedArrow = {
        x: liveArrowUnrelated.x,
        y: liveArrowUnrelated.y,
        width: liveArrowUnrelated.width,
        height: liveArrowUnrelated.height,
        points: liveArrowUnrelated.points.map((p) => [p[0], p[1]] as const),
      };
      const endPtUnrel =
        liveArrowUnrelated.points[liveArrowUnrelated.points.length - 1];
      const endXUnrel = liveArrowUnrelated.x + endPtUnrel[0];
      const endYUnrel = liveArrowUnrelated.y + endPtUnrel[1];

      UI.clickTool("text");
      mouse.moveTo(endXUnrel, endYUnrel);
      mouse.clickAt(endXUnrel, endYUnrel);
      const unrelatedArrowEditor = await getTextEditor();
      updateTextEditor(unrelatedArrowEditor, "transient");
      updateTextEditor(unrelatedArrowEditor, "");

      API.updateScene({
        elements: h.scene
          .getElementsIncludingDeleted()
          .map((el) =>
            el.id === siblingRect.id
              ? newElementWith(el, { x: 740, y: 120 })
              : el,
          ),
        captureUpdate: CaptureUpdateAction.EVENTUALLY,
      });

      Keyboard.exitTextEditor(unrelatedArrowEditor);
      expect(h.state.editingTextElement).toBeNull();
      expect(h.scene.getNonDeletedElement(siblingRect.id)!.x).toBe(740);
      const arrowRestored = h.scene.getNonDeletedElement(
        arrowForUnrelated.id,
      )! as NonDeleted<ExcalidrawArrowElement>;
      expect(arrowRestored.x).toBe(preUnrelatedArrow.x);
      expect(arrowRestored.y).toBe(preUnrelatedArrow.y);
      expect(arrowRestored.width).toBe(preUnrelatedArrow.width);
      expect(arrowRestored.height).toBe(preUnrelatedArrow.height);
      expect(arrowRestored.points).toEqual(preUnrelatedArrow.points);

      // D. External angle change on container & external fixedSegments change on elbow arrow
      //    must invalidate pre-edit snapshot and not be clobbered on Escape
      const rectForAngle = UI.createElement("rectangle", {
        x: 30,
        y: 500,
        width: 10,
        height: 10,
      });
      API.setSelectedElements([h.scene.getNonDeletedElement(rectForAngle.id)!]);
      Keyboard.keyPress(KEYS.ENTER);
      const angleEditor = await getTextEditor();
      const expandedHeightBeforeRotate = h.scene.getNonDeletedElement(
        rectForAngle.id,
      )!.height;
      expect(expandedHeightBeforeRotate).toBeGreaterThan(10);

      API.updateScene({
        elements: h.scene
          .getElementsIncludingDeleted()
          .map((el) =>
            el.id === rectForAngle.id
              ? newElementWith(el, { angle: 0.5 as Radians })
              : el,
          ),
        captureUpdate: CaptureUpdateAction.EVENTUALLY,
      });
      Keyboard.exitTextEditor(angleEditor);
      const rectAfterAngle = h.scene.getNonDeletedElement(rectForAngle.id)!;
      expect(rectAfterAngle.angle).toBeCloseTo(0.5, 4);
      expect(rectAfterAngle.height).toBe(expandedHeightBeforeRotate);

      // External fixedSegments change on elbow arrow while endpoint text editor is open
      const elbowForFixSeg = API.createElement({
        type: "arrow",
        id: "e134b-elbow-fixseg",
        elbowed: true,
        roundness: null,
        x: 200,
        y: 500,
        width: 120,
        height: 80,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(60, 0),
          pointFrom<LocalPoint>(60, 80),
          pointFrom<LocalPoint>(120, 80),
        ],
      }) as NonDeleted<ExcalidrawElbowArrowElement>;
      API.updateScene({
        elements: [...h.scene.getElementsIncludingDeleted(), elbowForFixSeg],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      const liveElbow = h.scene.getNonDeletedElement(
        elbowForFixSeg.id,
      )! as NonDeleted<ExcalidrawElbowArrowElement>;
      const elbowEndPt = liveElbow.points[liveElbow.points.length - 1];
      const elbowEndX = liveElbow.x + elbowEndPt[0];
      const elbowEndY = liveElbow.y + elbowEndPt[1];

      UI.clickTool("text");
      mouse.moveTo(elbowEndX, elbowEndY);
      mouse.clickAt(elbowEndX, elbowEndY);
      const elbowEditor = await getTextEditor();
      updateTextEditor(elbowEditor, "temp");
      updateTextEditor(elbowEditor, "");

      const liveElbowNow = h.scene.getNonDeletedElement(
        elbowForFixSeg.id,
      )! as NonDeleted<ExcalidrawElbowArrowElement>;
      const pinnedSegment: FixedSegment = {
        index: 2,
        start: pointFrom<LocalPoint>(
          liveElbowNow.points[1][0],
          liveElbowNow.points[1][1],
        ),
        end: pointFrom<LocalPoint>(
          liveElbowNow.points[2][0],
          liveElbowNow.points[2][1],
        ),
      };
      API.updateScene({
        elements: h.scene.getElementsIncludingDeleted().map((el) =>
          el.id === elbowForFixSeg.id && isElbowArrow(el)
            ? newElementWith(el, {
                fixedSegments: [pinnedSegment],
              })
            : el,
        ),
        captureUpdate: CaptureUpdateAction.EVENTUALLY,
      });

      Keyboard.exitTextEditor(elbowEditor);
      const elbowAfterFixSeg = h.scene.getNonDeletedElement(
        elbowForFixSeg.id,
      )! as NonDeleted<ExcalidrawElbowArrowElement>;
      expect(elbowAfterFixSeg.fixedSegments).toHaveLength(1);
      expect(elbowAfterFixSeg.fixedSegments![0].index).toBe(2);
    });

    it("invalidates Scene.nonDeletedChildrenByFrameId when nudging an arrow or dragging a linear endpoint out of a frame (#134b)", async () => {
      await render(
        React.createElement(Excalidraw, {
          handleKeyboardGlobally: true,
        }),
      );
      const { h } =
        GlobalTestState.interactiveCanvas.ownerDocument.defaultView!;
      const mouse = new Pointer("mouse");

      // A. App.tsx:6864 keyboard nudge removes arrow without an end in frame
      const frame1 = API.createElement({
        type: "frame",
        id: "f134b-frame-1",
        x: 0,
        y: 0,
        width: 100,
        height: 100,
      });
      const frameArrow = API.createElement({
        type: "arrow",
        id: "f134b-arrow-1",
        x: 95,
        y: 50,
        width: 55,
        height: 0,
        frameId: frame1.id,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(55, 0)],
      });
      // B. App.tsx:11878 linear editor point drag removes non-overlapping line from frame
      const frame2 = API.createElement({
        type: "frame",
        id: "f134b-frame-2",
        x: 0,
        y: 200,
        width: 100,
        height: 100,
      });
      const frameLine = API.createElement({
        type: "line",
        id: "f134b-line-2",
        x: 95,
        y: 250,
        width: 55,
        height: 0,
        frameId: frame2.id,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(55, 0)],
      });

      API.setElements([frame1, frameArrow, frame2, frameLine]);

      // Warm Scene.nonDeletedChildrenByFrameId index
      const warmedBefore = h.scene.getNonDeletedChildrenByFrameId();
      expect(warmedBefore).not.toBeNull();
      expect(warmedBefore!.get(frame1.id)?.map((el) => el.id)).toContain(
        frameArrow.id,
      );
      expect(warmedBefore!.get(frame2.id)?.map((el) => el.id)).toContain(
        frameLine.id,
      );

      // A. Shift+ArrowRight nudges frameArrow strictly outside frame1 (x > 100)
      API.setSelectedElements([h.scene.getNonDeletedElement(frameArrow.id)!]);
      Keyboard.withModifierKeys({ shift: true }, () => {
        Keyboard.keyPress(KEYS.ARROW_RIGHT);
        Keyboard.keyPress(KEYS.ARROW_RIGHT);
      });

      expect(h.scene.getNonDeletedElement(frameArrow.id)!.frameId).toBeNull();
      const childrenAfterNudge = h.scene.getNonDeletedChildrenByFrameId();
      expect(childrenAfterNudge).not.toBeNull();
      expect(
        (childrenAfterNudge!.get(frame1.id) ?? []).some(
          (el) => el.id === frameArrow.id,
        ),
      ).toBe(false);

      // B. Enter linear editor on frameLine, re-warm index, drag start endpoint outside frame2
      API.setSelectedElements([h.scene.getNonDeletedElement(frameLine.id)!]);
      Keyboard.keyPress(KEYS.ENTER);
      expect(h.state.selectedLinearElement?.isEditing).toBe(true);
      expect(
        h.scene
          .getNonDeletedChildrenByFrameId()!
          .get(frame2.id)
          ?.map((el) => el.id),
      ).toContain(frameLine.id);

      mouse.downAt(95, 250);
      mouse.moveTo(125, 250);
      mouse.upAt(125, 250);

      expect(h.scene.getNonDeletedElement(frameLine.id)!.frameId).toBeNull();
      const childrenAfterDrag = h.scene.getNonDeletedChildrenByFrameId();
      expect(childrenAfterDrag).not.toBeNull();
      expect(
        (childrenAfterDrag!.get(frame2.id) ?? []).some(
          (el) => el.id === frameLine.id,
        ),
      ).toBe(false);
    });

    it("does not leave ghost empty text in StoreSnapshot or resurrect it on unrelated Undo after mid-edit actionIncreaseFontSize on empty non-sticky text (#134b)", async () => {
      await render(
        React.createElement(Excalidraw, {
          handleKeyboardGlobally: true,
        }),
      );
      const { h } =
        GlobalTestState.interactiveCanvas.ownerDocument.defaultView!;
      const mouse = new Pointer("mouse");

      // A. Brand-new standalone canvas text: actionIncreaseFontSize while empty -> Escape
      UI.clickTool("text");
      mouse.clickAt(200, 150);
      const freeEditor = await getTextEditor();
      const freeTextId = h.state.editingTextElement!.id;

      act(() => {
        h.app.actionManager.executeAction(actionIncreaseFontSize, "keyboard");
      });
      expect(h.store.snapshot.elements.get(freeTextId)?.isDeleted).toBe(false);

      Keyboard.exitTextEditor(freeEditor);
      expect(h.state.editingTextElement).toBeNull();
      expect(h.scene.getNonDeletedElement(freeTextId)).toBeNull();
      expect(h.store.snapshot.elements.get(freeTextId)?.isDeleted).toBe(true);

      // Draw unrelated rectangle R2 and Undo -> must delete R2 WITHOUT resurrecting empty freeTextId
      const r2AfterFree = UI.createElement("rectangle", {
        x: 320,
        y: 120,
        width: 80,
        height: 60,
      });
      Keyboard.undo();
      expect(h.scene.getNonDeletedElement(r2AfterFree.id)).toBeNull();
      expect(h.scene.getNonDeletedElement(freeTextId)).toBeNull();

      // B. Brand-new rectangle-bound text: actionIncreaseFontSize while empty -> Escape
      const r1 = UI.createElement("rectangle", {
        x: 40,
        y: 260,
        width: 120,
        height: 80,
      });
      API.setSelectedElements([h.scene.getNonDeletedElement(r1.id)!]);
      Keyboard.keyPress(KEYS.ENTER);
      const boundEditor = await getTextEditor();
      const boundTextId = h.state.editingTextElement!.id;
      expect(h.state.editingTextElement!.containerId).toBe(r1.id);

      act(() => {
        h.app.actionManager.executeAction(actionIncreaseFontSize, "keyboard");
      });
      expect(h.store.snapshot.elements.get(boundTextId)?.isDeleted).toBe(false);

      Keyboard.exitTextEditor(boundEditor);
      expect(h.state.editingTextElement).toBeNull();
      expect(h.scene.getNonDeletedElement(boundTextId)).toBeNull();
      expect(h.store.snapshot.elements.get(boundTextId)?.isDeleted).toBe(true);

      // Draw unrelated rectangle R3 and Undo -> R3 deleted, boundTextId stays deleted, R1 has no ghost binding
      const r3AfterBound = UI.createElement("rectangle", {
        x: 320,
        y: 260,
        width: 80,
        height: 60,
      });
      Keyboard.undo();
      expect(h.scene.getNonDeletedElement(r3AfterBound.id)).toBeNull();
      expect(h.scene.getNonDeletedElement(boundTextId)).toBeNull();
      const r1AfterUndo = h.scene.getNonDeletedElement(r1.id)!;
      expect(
        (r1AfterUndo.boundElements ?? []).some((b) => b.id === boundTextId),
      ).toBe(false);
    });
  });
});
