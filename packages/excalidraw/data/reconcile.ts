import throttle from "lodash.throttle";

import { isDevEnv, isTestEnv } from "@excalidraw/common";

import {
  isArrowElement,
  isBindableElement,
  isFrameLikeElement,
  isLinearElement,
  isStickyNoteElement,
  isTextBindableContainer,
  isTextElement,
  orderByFractionalIndex,
  syncInvalidIndicesDeterministic,
  validateFractionalIndices,
} from "@excalidraw/element";

import type {
  ExcalidrawElement,
  ExcalidrawLinearElement,
  ExcalidrawTextElement,
  OrderedExcalidrawElement,
} from "@excalidraw/element/types";
import type { Radians } from "@excalidraw/math";

import type { MakeBrand, Mutable } from "@excalidraw/common/utility-types";

import type { AppState } from "../types";

export type ReconciledExcalidrawElement = OrderedExcalidrawElement &
  MakeBrand<"ReconciledElement">;

export type RemoteExcalidrawElement = OrderedExcalidrawElement &
  MakeBrand<"RemoteExcalidrawElement">;

type BoundElementEntry = NonNullable<
  OrderedExcalidrawElement["boundElements"]
>[number];

type ReconcileRepairPatch = Mutable<
  Partial<
    Pick<ExcalidrawElement, "frameId" | "boundElements" | "angle" | "index"> &
      Pick<ExcalidrawTextElement, "containerId" | "baseFontSize"> &
      Pick<ExcalidrawLinearElement, "startBinding" | "endBinding">
  >
>;

const hasAnyLocalEditGesture = (localAppState: AppState): boolean => {
  if (
    localAppState.resizingElement ||
    localAppState.newElement ||
    localAppState.multiElement ||
    localAppState.editingFrame ||
    (localAppState.isCropping && localAppState.croppingElementId)
  ) {
    return true;
  }
  const linearEditor = localAppState.selectedLinearElement;
  if (
    linearEditor &&
    (linearEditor.isDragging || linearEditor.draggedFocusPointBinding)
  ) {
    return true;
  }
  if (
    localAppState.selectedElementIds &&
    (localAppState.selectedElementsAreBeingDragged ||
      localAppState.isResizing ||
      localAppState.isRotating)
  ) {
    return true;
  }
  return false;
};

const isElementLocallyEdited = (
  localAppState: AppState,
  local: OrderedExcalidrawElement,
): boolean => {
  // Not a text in its editor: the editor holds the draft and writes it on top
  // of whatever the scene has by then, so the newest write wins on every
  // client. Discarded, a remote copy isn't sent again and clients diverge.
  if (
    local.id === localAppState.resizingElement?.id ||
    local.id === localAppState.newElement?.id ||
    local.id === localAppState.multiElement?.id ||
    local.id === localAppState.editingFrame
  ) {
    return true;
  }

  const containerId = "containerId" in local ? local.containerId : null;

  if (
    localAppState.resizingElement &&
    containerId &&
    containerId === localAppState.resizingElement.id
  ) {
    return true;
  }

  if (
    localAppState.isCropping &&
    local.id === localAppState.croppingElementId
  ) {
    return true;
  }

  const linearEditor = localAppState.selectedLinearElement;
  if (
    linearEditor &&
    (linearEditor.isDragging || linearEditor.draggedFocusPointBinding) &&
    (local.id === linearEditor.elementId ||
      (containerId && containerId === linearEditor.elementId))
  ) {
    return true;
  }

  const selectedElementIds = localAppState.selectedElementIds;
  if (
    selectedElementIds &&
    (localAppState.selectedElementsAreBeingDragged ||
      localAppState.isResizing ||
      localAppState.isRotating)
  ) {
    if (
      selectedElementIds[local.id] ||
      (containerId && selectedElementIds[containerId]) ||
      (localAppState.selectedElementsAreBeingDragged &&
        local.frameId &&
        selectedElementIds[local.frameId])
    ) {
      return true;
    }
  }

  return false;
};

const hasOwn = Object.prototype.hasOwnProperty;

/**
 * Zero-allocation structural equality matching `canonicalSerialize` semantics
 * (key-order invariant, ignores `undefined` own properties, equates `-0`/`+0`
 * and `NaN`/`NaN`). Bails past depth 16 so cyclic or deeply nested payloads
 * fall through to `canonicalSerialize`.
 */
const areCanonicalEqual = (a: unknown, b: unknown, depth = 0): boolean => {
  if (Object.is(a, b) || (a === 0 && b === 0)) {
    return true;
  }
  if (
    depth > 16 ||
    a === null ||
    b === null ||
    typeof a !== "object" ||
    typeof b !== "object"
  ) {
    return false;
  }

  const aIsArray = Array.isArray(a);
  if (aIsArray !== Array.isArray(b)) {
    return false;
  }

  if (aIsArray) {
    const arrA = a as readonly unknown[];
    const arrB = b as readonly unknown[];
    if (arrA.length !== arrB.length) {
      return false;
    }
    for (let i = 0; i < arrA.length; i++) {
      const valA = arrA[i];
      const valB = arrB[i];
      if (valA !== valB && !areCanonicalEqual(valA, valB, depth + 1)) {
        return false;
      }
    }
    return true;
  }

  const recA = a as Record<string, unknown>;
  const recB = b as Record<string, unknown>;
  let aCount = 0;
  for (const key in recA) {
    if (!hasOwn.call(recA, key)) {
      continue;
    }
    const valA = recA[key];
    if (valA === undefined) {
      continue;
    }
    aCount++;
    if (!hasOwn.call(recB, key)) {
      return false;
    }
    const valB = recB[key];
    if (valA !== valB && !areCanonicalEqual(valA, valB, depth + 1)) {
      return false;
    }
  }

  let bCount = 0;
  for (const key in recB) {
    if (hasOwn.call(recB, key) && recB[key] !== undefined) {
      bCount++;
    }
  }
  return aCount === bCount;
};

const canonicalSerialize = (
  value: unknown,
  seen: Set<object> = new Set(),
): string => {
  if (value === null) {
    return "null";
  }
  const valueType = typeof value;
  if (valueType === "undefined") {
    return "undefined";
  }
  if (valueType === "boolean") {
    return value ? "true" : "false";
  }
  if (valueType === "string") {
    return JSON.stringify(value);
  }
  if (valueType === "number") {
    if (Number.isNaN(value)) {
      return "NaN";
    }
    if (!Number.isFinite(value)) {
      return (value as number) > 0 ? "Infinity" : "-Infinity";
    }
    return Object.is(value, -0) ? "0" : String(value);
  }
  if (valueType === "bigint") {
    return `${String(value)}n`;
  }
  if (valueType !== "object") {
    return `${valueType}:${JSON.stringify(String(value))}`;
  }

  const obj = value as object;
  if (seen.has(obj)) {
    return "[Circular]";
  }
  seen.add(obj);
  try {
    if (Array.isArray(obj)) {
      const parts: string[] = [];
      for (let i = 0; i < obj.length; i++) {
        parts.push(canonicalSerialize(obj[i], seen));
      }
      return `[${parts.join(",")}]`;
    }
    const record = obj as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    const parts: string[] = [];
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      const prop = record[key];
      if (prop !== undefined) {
        parts.push(`${JSON.stringify(key)}:${canonicalSerialize(prop, seen)}`);
      }
    }
    return `{${parts.join(",")}}`;
  } finally {
    seen.delete(obj);
  }
};

/**
 * Pure, commutative, associative total preorder for resolving identical
 * `(version, versionNonce)` (or both-non-finite) ties across peers:
 *  - negative => `a` wins, positive => `b` wins, `0` => content-equivalent
 */
const compareElementTieBreak = (
  a: OrderedExcalidrawElement,
  b: OrderedExcalidrawElement,
): -1 | 0 | 1 => {
  if (a === b) {
    return 0;
  }

  const aUpdatedValid = Number.isFinite(a.updated);
  const bUpdatedValid = Number.isFinite(b.updated);
  if (aUpdatedValid !== bUpdatedValid) {
    return aUpdatedValid ? -1 : 1;
  }
  if (aUpdatedValid && bUpdatedValid && a.updated !== b.updated) {
    return a.updated > b.updated ? -1 : 1;
  }

  const aDeleted = Boolean(a.isDeleted);
  const bDeleted = Boolean(b.isDeleted);
  if (aDeleted !== bDeleted) {
    return aDeleted ? -1 : 1;
  }

  // Zero-allocation fast path for unchanged elements on full-scene collab syncs
  if (areCanonicalEqual(a, b)) {
    return 0;
  }

  const serializedA = canonicalSerialize(a);
  const serializedB = canonicalSerialize(b);
  if (serializedA < serializedB) {
    return -1;
  }
  if (serializedA > serializedB) {
    return 1;
  }
  return 0;
};

const shouldDiscardRemoteElementWithGestureFlag = (
  localAppState: AppState,
  local: OrderedExcalidrawElement | undefined,
  remote: RemoteExcalidrawElement,
  checkLocalEdit: boolean,
): boolean => {
  if (!local) {
    return false;
  }

  if (checkLocalEdit && isElementLocallyEdited(localAppState, local)) {
    return true;
  }

  const localVersionValid = Number.isFinite(local.version);
  const remoteVersionValid = Number.isFinite(remote.version);
  const localNonceValid = Number.isFinite(local.versionNonce);
  const remoteNonceValid = Number.isFinite(remote.versionNonce);

  const localValid = localVersionValid && localNonceValid;
  const remoteValid = remoteVersionValid && remoteNonceValid;

  if (localValid && !remoteValid) {
    return true;
  }
  if (!localValid && remoteValid) {
    return false;
  }

  if (localVersionValid !== remoteVersionValid) {
    return localVersionValid;
  }
  if (localVersionValid && remoteVersionValid) {
    if (local.version > remote.version) {
      return true;
    }
    if (local.version < remote.version) {
      return false;
    }
  }

  // resolve conflicting edits deterministically by taking the one with
  // the lowest finite versionNonce, falling back to a pure commutative tie-break
  if (localNonceValid !== remoteNonceValid) {
    return localNonceValid;
  }
  if (!localNonceValid && !remoteNonceValid) {
    return compareElementTieBreak(local, remote) <= 0;
  }

  if (local.versionNonce < remote.versionNonce) {
    return true;
  }
  if (local.versionNonce > remote.versionNonce) {
    return false;
  }

  return compareElementTieBreak(local, remote) <= 0;
};

export const shouldDiscardRemoteElement = (
  localAppState: AppState,
  local: OrderedExcalidrawElement | undefined,
  remote: RemoteExcalidrawElement,
): boolean =>
  shouldDiscardRemoteElementWithGestureFlag(localAppState, local, remote, true);

const isBetterBoundTextCandidate = (
  candidate: OrderedExcalidrawElement,
  current: OrderedExcalidrawElement,
): boolean => {
  const candidateVersionValid = Number.isFinite(candidate.version);
  const currentVersionValid = Number.isFinite(current.version);
  const candidateNonceValid = Number.isFinite(candidate.versionNonce);
  const currentNonceValid = Number.isFinite(current.versionNonce);

  const candidateValid = candidateVersionValid && candidateNonceValid;
  const currentValid = currentVersionValid && currentNonceValid;

  if (candidateValid !== currentValid) {
    return candidateValid;
  }

  if (candidateVersionValid !== currentVersionValid) {
    return candidateVersionValid;
  }
  if (candidateVersionValid && currentVersionValid) {
    if (candidate.version !== current.version) {
      return candidate.version > current.version;
    }
  }

  if (candidateNonceValid !== currentNonceValid) {
    return candidateNonceValid;
  }
  if (candidateNonceValid && currentNonceValid) {
    if (candidate.versionNonce !== current.versionNonce) {
      return candidate.versionNonce < current.versionNonce;
    }
  }

  return candidate.id < current.id;
};

const pickWinningBoundText = (
  claimed: readonly OrderedExcalidrawElement[],
): OrderedExcalidrawElement => {
  // Always use the pure associative/commutative total order on the claimed text
  // candidates (valid > finite version > lower finite versionNonce > id).
  // Do NOT depend on `container.boundElements`, which is a derived repaired
  // field and could otherwise diverge across 3-peer / staggered merge orders.
  let winner = claimed[0];
  for (let i = 1; i < claimed.length; i++) {
    if (isBetterBoundTextCandidate(claimed[i], winner)) {
      winner = claimed[i];
    }
  }
  return winner;
};

/**
 * Repairs structural relational invariants and bound-text z-order after LWW
 * reconciliation, without mutating input elements or tombstones (`isDeleted`).
 *
 * - Untouched elements preserve object identity (`===`).
 * - Active-gesture draft references held in `localAppState` (`newElement`,
 *   `multiElement`) are never shallow-cloned so in-progress draft mutations
 *   stay attached to `Scene`. (`resizingElement` is looked up live from `Scene`
 *   so concurrent remote bound arrows/texts can sync onto `boundElements`
 *   immediately while preserving local resize geometry.)
 * - Repaired elements are shallow-cloned with identical `version`/`versionNonce`
 *   so every peer deterministically converges to the exact same state.
 * - Relocated live bound texts are placed immediately after their live
 *   container with `index: null` so `syncInvalidIndicesDeterministic` assigns
 *   a key strictly between the container and its successor without cascading
 *   unrelated indices or drifting `version`/`versionNonce`/`updated`.
 */
const repairReconciledElements = (
  orderedElements: OrderedExcalidrawElement[],
  localAppState: AppState,
  precomputedElementsMap?: Map<string, OrderedExcalidrawElement>,
): {
  elements: ExcalidrawElement[];
  inPlaceIds: Set<string>;
} => {
  const protectedRefIds = new Set<string>();
  if (localAppState.newElement?.id) {
    protectedRefIds.add(localAppState.newElement.id);
  }
  if (localAppState.multiElement?.id) {
    protectedRefIds.add(localAppState.multiElement.id);
  }

  if (orderedElements.length === 0) {
    return { elements: orderedElements, inPlaceIds: protectedRefIds };
  }

  let result = orderedElements;
  let clonedArray = false;
  const clonedIds = new Set<string>();
  const elementsMap =
    precomputedElementsMap ?? new Map<string, OrderedExcalidrawElement>();
  const populateMap = precomputedElementsMap === undefined;
  let indexById: Map<string, number> | null = null;

  // Pass 0: partition live elements into compact index lists so Passes 1a–4
  // skip irrelevant elements without full 10k rescans. Reuse the caller's
  // `elementsMap` when provided, and build `indexById` lazily on first patch.
  const liveFramedIndices: number[] = [];
  const liveTextIndices: number[] = [];
  const liveLinearIndices: number[] = [];
  const liveBoundIndices: number[] = [];

  for (let i = 0; i < result.length; i++) {
    const el = result[i];
    if (populateMap) {
      elementsMap.set(el.id, el);
    }
    if (!el.isDeleted) {
      if (el.frameId) {
        liveFramedIndices.push(i);
      }
      if (isTextElement(el)) {
        liveTextIndices.push(i);
      } else if (isLinearElement(el)) {
        liveLinearIndices.push(i);
      }
      if (el.boundElements && el.boundElements.length > 0) {
        liveBoundIndices.push(i);
      }
    }
  }

  const patchElement = (
    id: string,
    patch: ReconcileRepairPatch,
  ): OrderedExcalidrawElement => {
    if (!indexById) {
      indexById = new Map<string, number>();
      for (let i = 0; i < result.length; i++) {
        indexById.set(result[i].id, i);
      }
    }
    const idx = indexById.get(id)!;
    const current = result[idx];
    if (protectedRefIds.has(id)) {
      return current;
    }
    if (!clonedArray) {
      result = result.slice();
      clonedArray = true;
    }
    let next: OrderedExcalidrawElement;
    if (clonedIds.has(id)) {
      next = Object.assign(current, patch);
    } else {
      next = { ...current, ...patch } as OrderedExcalidrawElement;
      clonedIds.add(id);
      result[idx] = next;
    }
    elementsMap.set(id, next);
    return next;
  };

  // Pass 1a: clear orphaned or invalid `frameId` on live elements
  for (let k = 0; k < liveFramedIndices.length; k++) {
    const el = result[liveFramedIndices[k]];
    const frameId = el.frameId;
    if (!frameId) {
      continue;
    }
    const frame = elementsMap.get(frameId);
    if (
      !frame ||
      frame.isDeleted ||
      !isFrameLikeElement(frame) ||
      frame.id === el.id ||
      isFrameLikeElement(el)
    ) {
      patchElement(el.id, { frameId: null });
    }
  }

  // Pass 1b: validate live bound-text claims, detach orphaned/invalid texts,
  // and clear stale `baseFontSize` on unbound texts
  const claimedTextsByContainer = new Map<string, OrderedExcalidrawElement[]>();
  for (let k = 0; k < liveTextIndices.length; k++) {
    const el = result[liveTextIndices[k]];
    if (!isTextElement(el)) {
      continue;
    }
    if (el.containerId == null) {
      if (el.baseFontSize != null) {
        patchElement(el.id, { baseFontSize: null });
      }
      continue;
    }
    const container = elementsMap.get(el.containerId);
    if (
      !container ||
      container.isDeleted ||
      !isTextBindableContainer(container) ||
      container.id === el.id
    ) {
      const patch: ReconcileRepairPatch = { containerId: null };
      if (el.baseFontSize != null) {
        patch.baseFontSize = null;
      }
      patchElement(el.id, patch);
      continue;
    }
    let claimed = claimedTextsByContainer.get(container.id);
    if (!claimed) {
      claimed = [];
      claimedTextsByContainer.set(container.id, claimed);
    }
    claimed.push(el);
  }

  // Pass 1c: enforce 1:1 live container <-> bound text and sync angle / frameId / baseFontSize
  const winningBoundTextIdByContainer = new Map<string, string>();
  for (const [containerId, claimed] of claimedTextsByContainer) {
    const container = elementsMap.get(containerId)!;
    // If an active draft (`newElement`) claims this container, keep it as the
    // sole live claimant while the draft gesture is active so we neither clone
    // the pinned draft reference nor leave two texts sharing `containerId`.
    const winner =
      claimed.find((el) => protectedRefIds.has(el.id)) ??
      pickWinningBoundText(claimed);

    for (const candidate of claimed) {
      if (candidate.id !== winner.id) {
        const patch: ReconcileRepairPatch = { containerId: null };
        if (isTextElement(candidate) && candidate.baseFontSize != null) {
          patch.baseFontSize = null;
        }
        patchElement(candidate.id, patch);
      }
    }

    winningBoundTextIdByContainer.set(containerId, winner.id);

    const expectedAngle = (
      isArrowElement(container)
        ? 0
        : typeof container.angle === "number" &&
          Number.isFinite(container.angle)
        ? container.angle
        : 0
    ) as Radians;
    const expectedFrameId = container.frameId ?? null;
    const currentFrameId = winner.frameId ?? null;
    const winnerPatch: ReconcileRepairPatch = {};
    let needsWinnerPatch = false;

    if (typeof winner.angle === "number" && winner.angle !== expectedAngle) {
      winnerPatch.angle = expectedAngle;
      needsWinnerPatch = true;
    }
    if (currentFrameId !== expectedFrameId) {
      winnerPatch.frameId = expectedFrameId;
      needsWinnerPatch = true;
    }
    if (
      !isStickyNoteElement(container) &&
      isTextElement(winner) &&
      winner.baseFontSize != null
    ) {
      winnerPatch.baseFontSize = null;
      needsWinnerPatch = true;
    }
    if (needsWinnerPatch) {
      patchElement(winner.id, winnerPatch);
    }
  }

  // Pass 2: validate live linear-element bindings (after Pass 1 finalizes containerIds)
  const boundArrowIdsByTarget = new Map<string, Set<string>>();
  for (let k = 0; k < liveLinearIndices.length; k++) {
    const el = result[liveLinearIndices[k]];
    if (!isLinearElement(el)) {
      continue;
    }

    let clearStartBinding = false;
    let clearEndBinding = false;

    if (el.startBinding) {
      const startTarget = elementsMap.get(el.startBinding.elementId);
      if (
        isArrowElement(el) &&
        startTarget &&
        !startTarget.isDeleted &&
        startTarget.id !== el.id &&
        isBindableElement(startTarget)
      ) {
        let arrowIds = boundArrowIdsByTarget.get(startTarget.id);
        if (!arrowIds) {
          arrowIds = new Set();
          boundArrowIdsByTarget.set(startTarget.id, arrowIds);
        }
        arrowIds.add(el.id);
      } else {
        clearStartBinding = true;
      }
    }

    if (el.endBinding) {
      const endTarget = elementsMap.get(el.endBinding.elementId);
      if (
        isArrowElement(el) &&
        endTarget &&
        !endTarget.isDeleted &&
        endTarget.id !== el.id &&
        isBindableElement(endTarget)
      ) {
        let arrowIds = boundArrowIdsByTarget.get(endTarget.id);
        if (!arrowIds) {
          arrowIds = new Set();
          boundArrowIdsByTarget.set(endTarget.id, arrowIds);
        }
        arrowIds.add(el.id);
      } else {
        clearEndBinding = true;
      }
    }

    if (clearStartBinding || clearEndBinding) {
      const patch: ReconcileRepairPatch = {};
      if (clearStartBinding) {
        patch.startBinding = null;
      }
      if (clearEndBinding) {
        patch.endBinding = null;
      }
      patchElement(el.id, patch);
    }
  }

  // Pass 3: synchronize `boundElements` on all live elements that either hold
  // existing `boundElements` or expect repaired text/arrow backlinks.
  const syncBoundElementsForElement = (el: OrderedExcalidrawElement) => {
    const winningTextId = winningBoundTextIdByContainer.get(el.id);
    const validArrowIds = boundArrowIdsByTarget.get(el.id);
    const existing = el.boundElements;
    const existingLen = existing ? existing.length : 0;
    const expectedCount =
      (winningTextId ? 1 : 0) + (validArrowIds ? validArrowIds.size : 0);

    if (existingLen === 0 && expectedCount === 0) {
      return;
    }

    // Zero-allocation fast verify for clean elements with 1–2 bound entries
    if (existing && existingLen === expectedCount) {
      if (expectedCount === 1) {
        const e0 = existing[0];
        if (
          e0 &&
          typeof e0.id === "string" &&
          ((e0.type === "text" && winningTextId === e0.id) ||
            (e0.type === "arrow" && Boolean(validArrowIds?.has(e0.id))))
        ) {
          return;
        }
      } else if (expectedCount === 2) {
        const e0 = existing[0];
        const e1 = existing[1];
        if (
          e0 &&
          e1 &&
          typeof e0.id === "string" &&
          typeof e1.id === "string" &&
          e0.id !== e1.id &&
          ((e0.type === "text" && winningTextId === e0.id) ||
            (e0.type === "arrow" && Boolean(validArrowIds?.has(e0.id)))) &&
          ((e1.type === "text" && winningTextId === e1.id) ||
            (e1.type === "arrow" && Boolean(validArrowIds?.has(e1.id))))
        ) {
          return;
        }
      }
    }

    const nextBoundElements: BoundElementEntry[] = [];
    const seenIds = new Set<string>();
    let changed = false;

    if (existing) {
      for (let i = 0; i < existing.length; i++) {
        const entry = existing[i];
        if (!entry || typeof entry.id !== "string" || seenIds.has(entry.id)) {
          changed = true;
          continue;
        }
        if (entry.type === "text") {
          if (winningTextId && entry.id === winningTextId) {
            seenIds.add(entry.id);
            nextBoundElements.push(entry);
          } else {
            changed = true;
          }
        } else if (entry.type === "arrow") {
          if (validArrowIds?.has(entry.id)) {
            seenIds.add(entry.id);
            nextBoundElements.push(entry);
          } else {
            changed = true;
          }
        } else {
          changed = true;
        }
      }
    }

    if (winningTextId && !seenIds.has(winningTextId)) {
      nextBoundElements.push({ id: winningTextId, type: "text" });
      seenIds.add(winningTextId);
      changed = true;
    }

    if (validArrowIds) {
      for (const arrowId of validArrowIds) {
        if (!seenIds.has(arrowId)) {
          nextBoundElements.push({ id: arrowId, type: "arrow" });
          changed = true;
        }
      }
    }

    if (changed) {
      nextBoundElements.sort((a, b) =>
        a.type !== b.type
          ? a.type < b.type
            ? -1
            : 1
          : a.id < b.id
          ? -1
          : a.id > b.id
          ? 1
          : 0,
      );
      patchElement(el.id, { boundElements: nextBoundElements });
    }
  };

  for (let k = 0; k < liveBoundIndices.length; k++) {
    syncBoundElementsForElement(result[liveBoundIndices[k]]);
  }
  for (const containerId of winningBoundTextIdByContainer.keys()) {
    const el = elementsMap.get(containerId);
    if (
      el &&
      !el.isDeleted &&
      (!el.boundElements || !el.boundElements.length)
    ) {
      syncBoundElementsForElement(el);
    }
  }
  for (const targetId of boundArrowIdsByTarget.keys()) {
    const el = elementsMap.get(targetId);
    if (
      el &&
      !el.isDeleted &&
      (!el.boundElements || !el.boundElements.length)
    ) {
      syncBoundElementsForElement(el);
    }
  }

  const buildInPlaceIds = () => {
    if (clonedIds.size === 0) {
      return protectedRefIds;
    }
    const ids = new Set<string>(protectedRefIds);
    for (const id of clonedIds) {
      ids.add(id);
    }
    return ids;
  };

  // Pass 4: ensure every live bound text immediately follows its live container
  if (winningBoundTextIdByContainer.size === 0) {
    return { elements: result, inPlaceIds: buildInPlaceIds() };
  }

  // Zero-Set fast check over `liveTextIndices`: if all winning bound texts are
  // already immediately after their containers, skip building Sets & reordering.
  let adjacentCount = 0;
  for (let k = 0; k < liveTextIndices.length; k++) {
    const idx = liveTextIndices[k];
    if (idx > 0) {
      const el = result[idx];
      if (
        isTextElement(el) &&
        el.containerId !== null &&
        el.containerId === result[idx - 1].id &&
        winningBoundTextIdByContainer.get(el.containerId) === el.id
      ) {
        adjacentCount++;
      }
    }
  }

  if (adjacentCount === winningBoundTextIdByContainer.size) {
    return { elements: result, inPlaceIds: buildInPlaceIds() };
  }

  const liveBoundTextIds = new Set<string>(
    winningBoundTextIdByContainer.values(),
  );
  const alreadyAdjacentIds = new Set<string>();

  for (let k = 0; k < liveTextIndices.length; k++) {
    const idx = liveTextIndices[k];
    if (idx > 0) {
      const el = result[idx];
      if (
        liveBoundTextIds.has(el.id) &&
        isTextElement(el) &&
        el.containerId === result[idx - 1].id
      ) {
        alreadyAdjacentIds.add(el.id);
      }
    }
  }

  const reordered: ExcalidrawElement[] = [];
  for (let i = 0; i < result.length; i++) {
    const el = result[i];
    if (liveBoundTextIds.has(el.id)) {
      continue;
    }
    reordered.push(el);
    const boundTextId = winningBoundTextIdByContainer.get(el.id);
    if (boundTextId) {
      const boundText = elementsMap.get(boundTextId)!;
      if (
        alreadyAdjacentIds.has(boundTextId) ||
        protectedRefIds.has(boundTextId)
      ) {
        reordered.push(boundText);
      } else if (clonedIds.has(boundTextId)) {
        reordered.push(Object.assign(boundText, { index: null }));
      } else {
        clonedIds.add(boundTextId);
        reordered.push({
          ...boundText,
          index: null,
        });
      }
    }
  }

  return { elements: reordered, inPlaceIds: buildInPlaceIds() };
};

const validateIndicesThrottled = throttle(
  (
    syncedElements: readonly OrderedExcalidrawElement[],
    localElements: readonly OrderedExcalidrawElement[],
    remoteElements: readonly RemoteExcalidrawElement[],
  ) => {
    if (isDevEnv() || isTestEnv() || window?.DEBUG_FRACTIONAL_INDICES) {
      validateFractionalIndices(syncedElements, {
        // throw in dev & test only, to remain functional on `DEBUG_FRACTIONAL_INDICES`
        shouldThrow: isTestEnv() || isDevEnv(),
        includeBoundTextValidation: true,
        reconciliationContext: {
          localElements,
          remoteElements,
        },
      });
    }
  },
  1000 * 60,
  { leading: true, trailing: false },
);

const emptyAppStateForDedupe = {} as AppState;

const isPinnedLocalElement = (
  localAppState: AppState,
  element: OrderedExcalidrawElement,
): boolean =>
  element === localAppState.newElement ||
  element === localAppState.multiElement ||
  element === localAppState.resizingElement;

const pickPreferredDuplicate = <T extends OrderedExcalidrawElement>(
  existing: T,
  candidate: T,
  localAppState?: AppState,
): T => {
  if (localAppState) {
    const existingPinned = isPinnedLocalElement(localAppState, existing);
    const candidatePinned = isPinnedLocalElement(localAppState, candidate);
    if (existingPinned !== candidatePinned) {
      return candidatePinned ? candidate : existing;
    }
  }

  return shouldDiscardRemoteElement(
    emptyAppStateForDedupe,
    existing,
    candidate as unknown as RemoteExcalidrawElement,
  )
    ? existing
    : candidate;
};

const dedupeElementsById = <T extends OrderedExcalidrawElement>(
  elements: readonly T[],
  localAppState?: AppState,
): Map<string, T> => {
  const map = new Map<string, T>();
  for (let i = 0; i < elements.length; i++) {
    const element = elements[i];
    const existing = map.get(element.id);
    if (!existing) {
      map.set(element.id, element);
    } else {
      const winner = pickPreferredDuplicate(existing, element, localAppState);
      if (winner !== existing) {
        map.set(element.id, winner);
      }
    }
  }
  return map;
};

export const reconcileElements = (
  localElements: readonly OrderedExcalidrawElement[],
  remoteElements: readonly RemoteExcalidrawElement[],
  localAppState: AppState,
): ReconciledExcalidrawElement[] => {
  const reconciledMap = dedupeElementsById(localElements, localAppState);
  const checkLocalEdit = hasAnyLocalEditGesture(localAppState);
  const reconciledElements: OrderedExcalidrawElement[] = [];

  if (!checkLocalEdit) {
    // When no local edit gesture is active, LWW reconciliation is a pure
    // associative/commutative total preorder (with first-wins on canonical-equal
    // ties), so merging `remoteElements` directly into `reconciledMap` avoids
    // allocating a second 10k Map AND preserves `localElements`'s sorted order.
    for (let i = 0; i < remoteElements.length; i++) {
      const remoteElement = remoteElements[i];
      const existing = reconciledMap.get(remoteElement.id);
      if (
        !existing ||
        !shouldDiscardRemoteElementWithGestureFlag(
          localAppState,
          existing,
          remoteElement,
          false,
        )
      ) {
        reconciledMap.set(remoteElement.id, remoteElement);
      }
    }
    for (const element of reconciledMap.values()) {
      reconciledElements.push(element);
    }
  } else {
    const remoteElementsMap = dedupeElementsById(remoteElements);
    const initialLocalSize = reconciledMap.size;
    let matchedLocalCount = 0;

    // process deduplicated remote elements
    for (const remoteElement of remoteElementsMap.values()) {
      const localElement = reconciledMap.get(remoteElement.id);
      if (localElement) {
        matchedLocalCount++;
      }
      const discardRemoteElement = shouldDiscardRemoteElementWithGestureFlag(
        localAppState,
        localElement,
        remoteElement,
        true,
      );

      if (localElement && discardRemoteElement) {
        reconciledElements.push(localElement);
      } else {
        reconciledMap.set(remoteElement.id, remoteElement);
        reconciledElements.push(remoteElement);
      }
    }

    // process remaining local-only elements (skip when all locals matched)
    if (matchedLocalCount < initialLocalSize) {
      for (const localElement of reconciledMap.values()) {
        if (!remoteElementsMap.has(localElement.id)) {
          reconciledElements.push(localElement);
        }
      }
    }
  }

  const orderedElements = orderByFractionalIndex(reconciledElements);
  const { elements: repairedElements, inPlaceIds } = repairReconciledElements(
    orderedElements,
    localAppState,
    reconciledMap,
  );

  // de-duplicate indices immutably and deterministically without bumping version/versionNonce/updated
  const syncedElements = syncInvalidIndicesDeterministic(repairedElements, {
    inPlaceIds,
  });

  validateIndicesThrottled(syncedElements, localElements, remoteElements);

  return syncedElements as ReconciledExcalidrawElement[];
};
