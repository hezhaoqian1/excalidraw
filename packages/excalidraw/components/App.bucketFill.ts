import {
  applyDarkModeFilter,
  BUCKET_FILL_BACKGROUND_PICKS,
  COLOR_PALETTE,
  DEFAULT_ELEMENT_BACKGROUND_COLOR_INDEX,
  getSizeFromPoints,
  isTransparent,
  THEME,
} from "@excalidraw/common";
import { pointFrom, type GlobalPoint, type LocalPoint } from "@excalidraw/math";

import {
  computeBucketFillPolygon,
  isBoundToContainer,
  isBucketFillCompatible,
  isFrameLikeElement,
  isPointInElement,
  isRestylableFill,
  newLinearElement,
  rendersOpaqueFill,
  ShapeCache,
} from "@excalidraw/element";

import type {
  ExcalidrawElement,
  ExcalidrawFrameLikeElement,
  NonDeletedExcalidrawElement,
  Theme,
} from "@excalidraw/element/types";

import { actionChangeBucketFillBackgroundColor } from "../actions";
import { isElementEffectivelyLocked } from "../actions/actionDeleteSelected";
import { editorJotaiStore } from "../editor-jotai";
import { t } from "../i18n";

import { activeEyeDropperAtom, type EyeDropperProperties } from "./EyeDropper";

import type App from "./App";

type ScenePoint = {
  x: number;
  y: number;
};

const BUCKET_FILL_KEYBOARD_COLOR_PICKS = BUCKET_FILL_BACKGROUND_PICKS.filter(
  (color) => color !== COLOR_PALETTE.white,
);

/**
 * Resolves the bucket-fill z-order insertion index against the deleted-inclusive
 * scene array while preserving:
 * 1. Owning-frame contiguity (a framed fill stays inside its frame's span).
 * 2. Live `[container, boundText]` adjacency (never wedges between them).
 * 3. Unrelated frame contiguity (never wedges inside another frame's span).
 */
const resolveBucketFillInsertionIndex = (
  allElements: readonly ExcalidrawElement[],
  insertion: {
    elementId: ExcalidrawElement["id"];
    placement: "above" | "below";
  },
  frameId: ExcalidrawFrameLikeElement["id"] | null,
): number | null => {
  const anchorIndex = allElements.findIndex(
    (el) => el.id === insertion.elementId,
  );
  let ownMin = 0;
  let ownMax = allElements.length;
  let ownFrameIndex = -1;

  if (frameId !== null) {
    let firstOwnIndex = -1;
    let lastOwnChildIndex = -1;
    for (let i = 0; i < allElements.length; i++) {
      const el = allElements[i];
      if (el.isDeleted) {
        continue;
      }
      if (el.id === frameId) {
        ownFrameIndex = i;
        if (firstOwnIndex === -1) {
          firstOwnIndex = i;
        }
      } else if (el.frameId === frameId) {
        if (firstOwnIndex === -1) {
          firstOwnIndex = i;
        }
        lastOwnChildIndex = i;
      }
    }
    if (ownFrameIndex !== -1) {
      ownMin = firstOwnIndex;
      ownMax = Math.max(ownFrameIndex, lastOwnChildIndex + 1);
    }
  }

  if (anchorIndex < 0) {
    return ownFrameIndex !== -1 ? ownMax : null;
  }

  const rawIndex =
    insertion.placement === "above" ? anchorIndex + 1 : anchorIndex;
  const clampedBase = Math.max(ownMin, Math.min(ownMax, rawIndex));

  const liveIndexById = new Map<ExcalidrawElement["id"], number>();
  const liveOrderById = new Map<ExcalidrawElement["id"], number>();
  const otherFrameSpans = new Map<
    ExcalidrawFrameLikeElement["id"],
    { min: number; max: number }
  >();
  let liveOrder = 0;
  for (let i = 0; i < allElements.length; i++) {
    const el = allElements[i];
    if (el.isDeleted) {
      continue;
    }
    liveIndexById.set(el.id, i);
    liveOrderById.set(el.id, liveOrder++);
    if (isFrameLikeElement(el) && el.id !== frameId) {
      const existing = otherFrameSpans.get(el.id);
      if (existing) {
        existing.min = Math.min(existing.min, i);
        existing.max = Math.max(existing.max, i);
      } else {
        otherFrameSpans.set(el.id, { min: i, max: i });
      }
    } else if (el.frameId && el.frameId !== frameId) {
      const existing = otherFrameSpans.get(el.frameId);
      if (existing) {
        existing.min = Math.min(existing.min, i);
        existing.max = Math.max(existing.max, i);
      } else {
        otherFrameSpans.set(el.frameId, { min: i, max: i });
      }
    }
  }

  const forbiddenSpans: Array<{ start: number; end: number }> = [];
  for (const [otherFrameId, span] of otherFrameSpans) {
    if (liveIndexById.has(otherFrameId) && span.min < span.max) {
      forbiddenSpans.push({ start: span.min, end: span.max });
    }
  }
  for (let i = 0; i < allElements.length; i++) {
    const el = allElements[i];
    if (el.isDeleted || !isBoundToContainer(el)) {
      continue;
    }
    const containerIdx = liveIndexById.get(el.containerId);
    const containerLiveOrder = liveOrderById.get(el.containerId);
    const textLiveOrder = liveOrderById.get(el.id);
    if (
      containerIdx !== undefined &&
      containerLiveOrder !== undefined &&
      textLiveOrder !== undefined &&
      Math.abs(containerLiveOrder - textLiveOrder) === 1
    ) {
      forbiddenSpans.push({
        start: Math.min(containerIdx, i),
        end: Math.max(containerIdx, i),
      });
    }
  }

  if (!forbiddenSpans.length) {
    return clampedBase;
  }

  const resolveDirection = (
    startIdx: number,
    direction: "above" | "below",
  ): number | null => {
    let idx = startIdx;
    let changed = true;
    while (changed) {
      changed = false;
      for (const span of forbiddenSpans) {
        if (span.start < idx && idx <= span.end) {
          idx = direction === "above" ? span.end + 1 : span.start;
          changed = true;
          break;
        }
      }
      if (idx < ownMin || idx > ownMax) {
        return null;
      }
    }
    return idx;
  };

  const primaryDir = insertion.placement;
  const fallbackDir = primaryDir === "above" ? "below" : "above";
  return (
    resolveDirection(clampedBase, primaryDir) ??
    resolveDirection(clampedBase, fallbackDir) ??
    clampedBase
  );
};

/** Owns bucket-fill interaction and App-bound scene mutations. */
export class AppBucketFill {
  constructor(private app: App) {}

  private temporaryEyeDropper: EyeDropperProperties | null = null;

  /**
   * The click armed on pointer down, committed on pointer up. Deferring the
   * scene mutation to pointer up is what lets a pinch/pan second finger, a
   * long-press context menu, or a pointercancel abort the fill — on pointer
   * down the editor cannot yet know the gesture will stay a single-pointer
   * click.
   */
  private pending: ScenePoint | null = null;

  private isEditingDisabled = () =>
    this.app.state.viewModeEnabled || !this.app.isInteractionEnabled();

  /** Arm a fill at the pointer-down position; nothing mutates yet. */
  handlePointerDown = (scenePointer: ScenePoint) => {
    if (this.isEditingDisabled()) {
      this.pending = null;
      return;
    }
    this.pending = scenePointer;
  };

  /**
   * Commit the armed fill, at the pointer-DOWN position (what the user
   * aimed at). No-op when the gesture was aborted in the meantime.
   */
  handlePointerUp = () => {
    const scenePointer = this.pending;
    this.pending = null;
    if (this.isEditingDisabled()) {
      return;
    }
    if (scenePointer) {
      this.fill(scenePointer);
    }
  };

  /** Abort the armed fill (second finger, context menu, pointercancel). */
  cancel = () => {
    this.pending = null;
  };

  cycleBackgroundColor = () => {
    if (this.isEditingDisabled()) {
      return;
    }
    const currentColor = this.getBucketFillBackgroundColor(
      this.app.state.currentItemBackgroundColor,
    );
    const currentIndex = BUCKET_FILL_KEYBOARD_COLOR_PICKS.indexOf(currentColor);
    const nextColor =
      BUCKET_FILL_KEYBOARD_COLOR_PICKS[
        (currentIndex + 1) % BUCKET_FILL_KEYBOARD_COLOR_PICKS.length
      ];

    this.app.actionManager.executeAction(
      actionChangeBucketFillBackgroundColor,
      "keyboard",
      { currentItemBackgroundColor: nextColor },
    );
  };

  openTemporaryEyeDropper = () => {
    if (this.isEditingDisabled()) {
      return;
    }
    if (editorJotaiStore.get(activeEyeDropperAtom)) {
      return;
    }

    const eyeDropper: EyeDropperProperties = {
      colorPickerType: "elementBackground",
      keepOpenOnAlt: true,
      onSelect: (color) => {
        if (this.isEditingDisabled()) {
          return;
        }
        this.app.actionManager.executeAction(
          actionChangeBucketFillBackgroundColor,
          "ui",
          { currentItemBackgroundColor: color },
        );
      },
    };
    this.temporaryEyeDropper = eyeDropper;
    this.app.host.setActiveEyeDropper(eyeDropper);
  };

  closeTemporaryEyeDropper = () => {
    const eyeDropper = this.temporaryEyeDropper;
    this.temporaryEyeDropper = null;
    if (
      eyeDropper &&
      editorJotaiStore.get(activeEyeDropperAtom) === eyeDropper
    ) {
      this.app.host.setActiveEyeDropper(null);
    }
  };

  /**
   * Apply the current bucket fill settings to an existing fill-compatible
   * element (no-op when nothing would change). One undoable step.
   */
  private restyle = (element: NonDeletedExcalidrawElement) => {
    if (
      this.isEditingDisabled() ||
      isElementEffectivelyLocked(
        element,
        this.app.scene.getNonDeletedElementsMap(),
      )
    ) {
      return;
    }
    const backgroundColor = this.getBucketFillBackgroundColor(
      this.app.state.currentItemBackgroundColor,
    );
    if (
      element.backgroundColor === backgroundColor &&
      element.fillStyle === this.app.state.currentItemFillStyle &&
      element.opacity === this.app.state.currentItemOpacity
    ) {
      return;
    }
    this.app.scene.mutateElement(element, {
      backgroundColor,
      fillStyle: this.app.state.currentItemFillStyle,
      opacity: this.app.state.currentItemOpacity,
    });
    // the roughjs drawable is cached by element reference; in-place
    // mutation keeps the reference, so evict it or the canvas won't
    // reflect the new style
    ShapeCache.delete(element);
    this.app.scheduleCapture();
  };

  private fill = (scenePointer: ScenePoint) => {
    if (this.isEditingDisabled()) {
      return;
    }
    // shared with the generic shape background, but a transparent fill would
    // be invisible, so fall back to a real color (appState is not mutated)
    const backgroundColor = this.getBucketFillBackgroundColor(
      this.app.state.currentItemBackgroundColor,
    );

    const elements = this.app.scene.getNonDeletedElements();
    const elementsMap = this.app.scene.getNonDeletedElementsMap();
    const point = pointFrom<GlobalPoint>(scenePointer.x, scenePointer.y);

    const hitElements = this.app.getElementsAtPosition(point[0], point[1], {
      includeLockedElements: true,
    });
    const findTopVisibleFill = (
      matcher: (element: NonDeletedExcalidrawElement) => boolean,
    ): NonDeletedExcalidrawElement | null => {
      for (let i = hitElements.length - 1; i >= 0; i--) {
        const el = hitElements[i];
        if (matcher(el)) {
          return el;
        }
        // Never reach through opaque paint that visually covers the click point
        // to restyle a buried fill underneath it.
        if (rendersOpaqueFill(el) && isPointInElement(point, el, elementsMap)) {
          break;
        }
      }
      return null;
    };

    // gap bridging is covered by the default gapTolerance (a bucket-specific
    // constant): connector edges close visual gaps without distorting the
    // shape, so no zoom-dependent tuning is needed
    const result = computeBucketFillPolygon({ point, elements, elementsMap });

    if (!result.ok) {
      // no region could be derived, but the click still landed on existing
      // paint (e.g. an orphaned fill whose boundaries were deleted, or a
      // hand-drawn strokeless bg polygon on empty canvas) — restyling it is
      // the sensible outcome, and beats a toast
      const restylable = findTopVisibleFill(isBucketFillCompatible);
      if (restylable) {
        this.restyle(restylable);
        return;
      }
      if (result.reason === "too_complex") {
        this.app.setToast({
          message: t("bucketfill.tooComplex"),
          duration: 3000,
        });
      } else if (
        result.reason === "open_region" ||
        result.reason === "too_small" ||
        result.reason === "invalid_polygon"
      ) {
        this.app.setToast({
          message: t("bucketfill.noRegion"),
          duration: 3000,
        });
      }
      // "no_owner" stays silent — clicking empty canvas shouldn't nag
      return;
    }

    // re-clicking an already-filled region shouldn't stack a duplicate:
    // restyle the existing fill with the current settings, or no-op when
    // nothing would change
    const restylable = findTopVisibleFill((el) =>
      isRestylableFill({
        hitElement: el,
        scenePoints: result.scenePoints,
        elementsMap,
      }),
    );
    if (restylable) {
      this.restyle(restylable);
      return;
    }

    const { width, height } = getSizeFromPoints(result.scenePoints);
    // linear elements are normalized so points[0] must be [0, 0]; use the
    // first scene point as the element origin
    const [originX, originY] = result.scenePoints[0];
    const points = result.scenePoints.map((p) =>
      pointFrom<LocalPoint>(p[0] - originX, p[1] - originY),
    );

    const owner = result.ownerId ? elementsMap.get(result.ownerId) : null;
    // owner-less fills (regions formed by open lines) take their frame from
    // the click position and only inherit a group shared by every boundary
    const rawFrameId = owner
      ? isFrameLikeElement(owner)
        ? owner.id
        : owner.frameId
      : this.app.getTopLayerFrameAtSceneCoords(scenePointer)?.id ?? null;
    const candidateFrame = rawFrameId ? elementsMap.get(rawFrameId) : null;
    const frameId =
      candidateFrame &&
      !candidateFrame.isDeleted &&
      isFrameLikeElement(candidateFrame) &&
      !candidateFrame.locked
        ? candidateFrame.id
        : null;
    const { lockedMultiSelections } = this.app.state;
    const groupIds = owner
      ? isFrameLikeElement(owner) ||
        isElementEffectivelyLocked(owner, elementsMap)
        ? []
        : owner.groupIds.filter((groupId) => !lockedMultiSelections[groupId])
      : result.boundaryElementIds
          .map((id) => {
            const el = elementsMap.get(id);
            return el &&
              !isElementEffectivelyLocked(el, elementsMap) &&
              !isFrameLikeElement(el) &&
              el.frameId === frameId
              ? el.groupIds.filter((groupId) => !lockedMultiSelections[groupId])
              : [];
          })
          .reduce(
            (common, nextGroupIds) =>
              common === null
                ? nextGroupIds
                : common.filter((groupId) => nextGroupIds.includes(groupId)),
            null as string[] | null,
          ) ?? [];

    const fill = newLinearElement({
      type: "line",
      x: originX,
      y: originY,
      width,
      height,
      points,
      polygon: true,
      strokeColor: "transparent",
      backgroundColor,
      fillStyle: this.app.state.currentItemFillStyle,
      strokeWidth: 1,
      strokeStyle: "solid",
      roughness: 0,
      roundness: null,
      opacity: this.app.state.currentItemOpacity,
      frameId,
      groupIds,
      // no marker: fills are recognized by shape (`isBucketFillCompatible`),
      // since metadata would go stale the moment the user restyles the fill
    });

    // resolve the geometry's relative placement against the
    // deleted-inclusive array that `insertElementsAtIndex` operates on
    const insertionIndex = resolveBucketFillInsertionIndex(
      this.app.scene.getElementsIncludingDeleted(),
      result.insertion,
      frameId,
    );
    this.app.scene.insertElementsAtIndex([fill], insertionIndex);

    // Keep the bucket fill tool active and do NOT select the new fill, so the
    // user can keep filling regions back-to-back without re-selecting the tool
    // (even when the tool isn't locked).
    this.app.scheduleCapture();
  };

  /**
   * The color the bucket fill tool actually fills with: the shared
   * `currentItemBackgroundColor`, falling back to green when that is
   * transparent (the tool's picker doesn't offer transparent, but the shared
   * state can hold it from the generic shape picker).
   */
  public getBucketFillBackgroundColor = (
    backgroundColor: string,
    /** supply only for display purposes such as when applying to the cursor */
    theme?: Theme,
  ) =>
    isTransparent(backgroundColor)
      ? COLOR_PALETTE.green[DEFAULT_ELEMENT_BACKGROUND_COLOR_INDEX]
      : applyDarkModeFilter(backgroundColor, theme === THEME.DARK);
}
