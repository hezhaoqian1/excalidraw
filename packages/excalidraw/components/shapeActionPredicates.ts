import { isTransparent } from "@excalidraw/common";

import {
  getBoundTextElementId,
  getColorTargetElement,
  getContainerElement,
  hasBoundTextElement,
  isArrowElement,
  isBoundToContainer,
  isElbowArrow,
  isFrameLikeElement,
  isImageElement,
  isLinearElement,
  isTextElement,
  hasStrokeColor,
  toolIsArrow,
} from "@excalidraw/element";

import type {
  ElementsMap,
  ExcalidrawElement,
  ExcalidrawElementType,
  NonDeletedElementsMap,
  NonDeletedSceneElementsMap,
} from "@excalidraw/element/types";

import { alignActionsPredicate } from "../actions/actionAlign";
import {
  getLockedBoundContainerIdsForScene,
  isElementEffectivelyLocked,
} from "../actions/actionDeleteSelected";
import { distributeActionsPredicate } from "../actions/actionDistribute";
import {
  canChangeRoundness,
  canHaveArrowheads,
  getSelectedElements,
  hasBackground,
  hasFillStyle,
  hasFreedrawMode,
  hasRoughness,
  hasStrokeStyle,
  hasStrokeWidth,
} from "../scene";

import type { AppClassProperties, UIAppState } from "../types";

export const canChangeStrokeColor = (
  appState: UIAppState,
  targetElements: ExcalidrawElement[],
) => {
  let commonSelectedType: ExcalidrawElementType | null =
    targetElements[0]?.type || null;

  for (const element of targetElements) {
    if (element.type !== commonSelectedType) {
      commonSelectedType = null;
      break;
    }
  }

  return (
    (hasStrokeColor(appState.activeTool.type) &&
      commonSelectedType !== "image" &&
      commonSelectedType !== "frame" &&
      commonSelectedType !== "magicframe") ||
    targetElements.some((element) => hasStrokeColor(element.type))
  );
};

export const canChangeBackgroundColor = (
  appState: UIAppState,
  targetElements: ExcalidrawElement[],
  elementsMap: ElementsMap,
) => {
  return (
    hasBackground(appState.activeTool.type) ||
    // a note's label (the target while editing it) has no fill, but a
    // background pick on it colors the note — so the picker stays available
    targetElements.some((element) =>
      hasBackground(
        getColorTargetElement(element, "backgroundColor", elementsMap).type,
      ),
    )
  );
};

const hasOwn = Object.prototype.hasOwnProperty;

const isHexChar = (code: number): boolean =>
  (code >= 48 && code <= 57) ||
  (code >= 65 && code <= 70) ||
  (code >= 97 && code <= 102);

/**
 * Fast path matching `isTransparent` (`tinycolor(color).getAlpha() === 0`)
 * without invoking `tinycolor`'s parser on every element for common colors.
 * NOTE: `""` is intentionally delegated to `isTransparent` (`tinycolor("")`
 * yields alpha `1` -> `false`).
 */
export const isTransparentFast = (color: string): boolean => {
  if (color === "transparent") {
    return true;
  }
  const len = color.length;
  if (len === 7 && color.charCodeAt(0) === 35) {
    if (
      isHexChar(color.charCodeAt(1)) &&
      isHexChar(color.charCodeAt(2)) &&
      isHexChar(color.charCodeAt(3)) &&
      isHexChar(color.charCodeAt(4)) &&
      isHexChar(color.charCodeAt(5)) &&
      isHexChar(color.charCodeAt(6))
    ) {
      return false;
    }
  } else if (len === 4 && color.charCodeAt(0) === 35) {
    if (
      isHexChar(color.charCodeAt(1)) &&
      isHexChar(color.charCodeAt(2)) &&
      isHexChar(color.charCodeAt(3))
    ) {
      return false;
    }
  }
  return isTransparent(color);
};

const isFrameChildOrBoundTextLocked = (
  child: ExcalidrawElement,
  elementsMap: ReadonlyMap<ExcalidrawElement["id"], ExcalidrawElement>,
): boolean => {
  if (isElementEffectivelyLocked(child, elementsMap)) {
    return true;
  }
  if (!child.boundElements?.length) {
    return false;
  }
  const boundTextId = getBoundTextElementId(child);
  if (!boundTextId) {
    return false;
  }
  const boundText = elementsMap.get(boundTextId);
  return Boolean(
    boundText &&
      !boundText.isDeleted &&
      isBoundToContainer(boundText) &&
      boundText.containerId === child.id &&
      isElementEffectivelyLocked(boundText, elementsMap),
  );
};

type ShapeActionPredicatesCacheEntry = {
  sceneNonce: number;
  activeToolType: UIAppState["activeTool"]["type"];
  currentItemBackgroundColor: string;
  selectedElementIds: UIAppState["selectedElementIds"];
  selectedGroupIds: UIAppState["selectedGroupIds"];
  editingGroupId: UIAppState["editingGroupId"];
  viewModeEnabled: boolean;
  targetElements: ExcalidrawElement[];
  targetElementsLength: number;
  firstTarget: ExcalidrawElement | undefined;
  isEditingTextOrNewElement: boolean;
  hasCroppingElementId: boolean;
  isLinearEditing: boolean;
  result: ShapeActionPredicatesResult;
};

type ShapeActionPredicatesResult = {
  hasSelection: boolean;
  showExtraActions: boolean;
  strokeColor: boolean;
  backgroundColor: boolean;
  fill: boolean;
  strokeWidth: boolean;
  freedrawMode: boolean;
  strokeStyle: boolean;
  sloppiness: boolean;
  roundness: boolean;
  arrowType: boolean;
  arrowheads: boolean;
  text: boolean;
  textAlign: boolean;
  verticalAlign: boolean;
  opacity: boolean;
  layers: boolean;
  align: boolean;
  distribute: boolean;
  link: boolean;
  linkSingleOnly: boolean;
  cropEditor: boolean;
  lineEditor: boolean;
};

const shapeActionPredicatesCache = new WeakMap<
  NonDeletedElementsMap | NonDeletedSceneElementsMap,
  ShapeActionPredicatesCacheEntry
>();

/**
 * Single source of truth for "which shape-action controls are relevant right
 * now". Each flag answers whether a given control should be shown, given the
 * active tool and the current selection. All three styles-panel layouts
 * (full / compact / mobile) and the compact popovers consume these flags so
 * that visibility logic lives in one place and layout stays pure.
 */
export const getShapeActionPredicates = (
  appState: UIAppState,
  targetElements: ExcalidrawElement[],
  elementsMap: NonDeletedElementsMap | NonDeletedSceneElementsMap,
  app: AppClassProperties,
): ShapeActionPredicatesResult => {
  const activeToolType = appState.activeTool.type;
  const isEditingTextOrNewElement = Boolean(
    appState.editingTextElement || appState.newElement,
  );
  const hasCroppingElementId = Boolean(appState.croppingElementId);
  const isLinearEditing = Boolean(appState.selectedLinearElement?.isEditing);
  const isLiveSceneMap = elementsMap === app.scene.getNonDeletedElementsMap();
  const hasNoInPlaceDeleted =
    isLiveSceneMap &&
    (typeof app.scene.hasInPlaceIsDeleted !== "function" ||
      !app.scene.hasInPlaceIsDeleted());
  const sceneNonce = hasNoInPlaceDeleted
    ? app.scene.getSceneNonce()
    : undefined;

  if (sceneNonce !== undefined) {
    const cached = shapeActionPredicatesCache.get(elementsMap);
    if (
      cached !== undefined &&
      cached.sceneNonce === sceneNonce &&
      cached.activeToolType === activeToolType &&
      cached.currentItemBackgroundColor ===
        appState.currentItemBackgroundColor &&
      cached.selectedElementIds === appState.selectedElementIds &&
      cached.selectedGroupIds === appState.selectedGroupIds &&
      cached.editingGroupId === appState.editingGroupId &&
      cached.viewModeEnabled === appState.viewModeEnabled &&
      cached.targetElements === targetElements &&
      cached.targetElementsLength === targetElements.length &&
      cached.firstTarget === targetElements[0] &&
      cached.isEditingTextOrNewElement === isEditingTextOrNewElement &&
      cached.hasCroppingElementId === hasCroppingElementId &&
      cached.isLinearEditing === isLinearEditing
    ) {
      return { ...cached.result };
    }
  }

  let rawCount = 0;
  let firstRaw: ExcalidrawElement | undefined;
  let hasRawFreedraw = false;
  let hasLockedInSelection = false;

  const nonDeletedElements = isLiveSceneMap
    ? app.scene.getNonDeletedElements()
    : null;
  if (
    hasNoInPlaceDeleted &&
    nonDeletedElements !== null &&
    nonDeletedElements.length === elementsMap.size
  ) {
    const selectedIds = appState.selectedElementIds;
    let hasMissingSelectedId = false;
    let selectedFrameIds: Set<ExcalidrawElement["id"]> | null = null;
    let lockedBoundContainerIds: ReadonlySet<ExcalidrawElement["id"]> | null =
      null;

    for (const id in selectedIds) {
      if (!hasOwn.call(selectedIds, id) || !selectedIds[id]) {
        continue;
      }
      const el = elementsMap.get(id);
      if (!el || el.isDeleted) {
        hasMissingSelectedId = true;
        continue;
      }
      rawCount++;
      if (rawCount === 1) {
        firstRaw = el;
      }
      if (!hasRawFreedraw && el.type === "freedraw") {
        hasRawFreedraw = true;
      }
      if (!hasLockedInSelection) {
        if (isElementEffectivelyLocked(el, elementsMap)) {
          hasLockedInSelection = true;
        } else {
          if (lockedBoundContainerIds === null) {
            lockedBoundContainerIds = getLockedBoundContainerIdsForScene(
              app.scene,
            );
          }
          if (
            lockedBoundContainerIds.size > 0 &&
            lockedBoundContainerIds.has(el.id)
          ) {
            hasLockedInSelection = true;
          } else if (isFrameLikeElement(el)) {
            if (selectedFrameIds === null) {
              selectedFrameIds = new Set();
            }
            selectedFrameIds.add(el.id);
          }
        }
      }
    }

    // [P1-2] Check pre-deleted selected containers with still-live locked bound
    // text even when no frame is selected (matches `selection.ts` & `actionZindex`).
    if (rawCount > 0 && !hasLockedInSelection && hasMissingSelectedId) {
      const textElements =
        typeof app.scene.getNonDeletedTextElements === "function"
          ? app.scene.getNonDeletedTextElements()
          : nonDeletedElements;
      for (let i = 0; i < textElements.length; i++) {
        const textEl = textElements[i];
        if (
          !textEl.isDeleted &&
          elementsMap.get(textEl.id) === textEl &&
          isBoundToContainer(textEl) &&
          hasOwn.call(selectedIds, textEl.containerId) &&
          selectedIds[textEl.containerId] &&
          isElementEffectivelyLocked(textEl, elementsMap)
        ) {
          hasLockedInSelection = true;
          break;
        }
      }
    }

    if (rawCount > 0 && !hasLockedInSelection && selectedFrameIds !== null) {
      const childrenByFrameId =
        typeof app.scene.hasNonDeletedChildrenByFrameIdCache === "function" &&
        app.scene.hasNonDeletedChildrenByFrameIdCache() &&
        typeof app.scene.getNonDeletedChildrenByFrameId === "function"
          ? app.scene.getNonDeletedChildrenByFrameId()
          : null;
      if (childrenByFrameId !== null) {
        for (const frameId of selectedFrameIds) {
          const children = childrenByFrameId.get(frameId);
          if (!children) {
            continue;
          }
          for (let i = 0; i < children.length; i++) {
            const child = children[i];
            if (
              !child.isDeleted &&
              child.frameId === frameId &&
              elementsMap.get(child.id) === child &&
              isFrameChildOrBoundTextLocked(child, elementsMap)
            ) {
              hasLockedInSelection = true;
              break;
            }
          }
          if (hasLockedInSelection) {
            break;
          }
        }
      } else {
        for (let i = 0; i < nonDeletedElements.length; i++) {
          const child = nonDeletedElements[i];
          if (
            child.frameId !== null &&
            selectedFrameIds.has(child.frameId) &&
            !child.isDeleted &&
            isFrameChildOrBoundTextLocked(child, elementsMap)
          ) {
            hasLockedInSelection = true;
            break;
          }
        }
      }
    }
  } else {
    const rawSelectedElements = hasNoInPlaceDeleted
      ? app.scene.getSelectedElements(appState)
      : getSelectedElements(elementsMap, appState);
    rawCount = rawSelectedElements.length;
    firstRaw = rawSelectedElements[0];

    if (rawCount > 0) {
      for (let i = 0; i < rawCount; i++) {
        if (rawSelectedElements[i].type === "freedraw") {
          hasRawFreedraw = true;
          break;
        }
      }
      const expandedSelectedElements = hasNoInPlaceDeleted
        ? app.scene.getSelectedElements({
            selectedElementIds: appState.selectedElementIds,
            includeBoundTextElement: true,
            includeElementsInFrames: true,
          })
        : getSelectedElements(
            isLiveSceneMap && nonDeletedElements !== null
              ? nonDeletedElements
              : elementsMap,
            appState,
            {
              includeBoundTextElement: true,
              includeElementsInFrames: true,
            },
          );
      for (let i = 0; i < expandedSelectedElements.length; i++) {
        if (
          isElementEffectivelyLocked(expandedSelectedElements[i], elementsMap)
        ) {
          hasLockedInSelection = true;
          break;
        }
      }
    }
  }

  const isSingleRawUnlocked =
    rawCount === 1 &&
    firstRaw !== undefined &&
    !isElementEffectivelyLocked(firstRaw, elementsMap);

  const singleSelected = isSingleRawUnlocked && targetElements.length === 1;

  // a container + its bound text read as a single logical element (2 selected)
  const isSingleElementBoundContainer =
    isSingleRawUnlocked &&
    targetElements.length === 2 &&
    (hasBoundTextElement(targetElements[0]) ||
      hasBoundTextElement(targetElements[1]));

  const hasSelection = targetElements.length > 0;

  // Fused single-pass capability scan over `targetElements` with early exit.
  const activeToolHasStrokeColor = hasStrokeColor(activeToolType);
  let commonSelectedType: ExcalidrawElementType | null =
    targetElements[0]?.type || null;
  let someHasStrokeColor = false;
  let backgroundColor = hasBackground(activeToolType);
  let fill =
    // bucket fill never renders transparent (it falls back to a real
    // color), so its fill style stays relevant either way
    activeToolType === "bucketfill" ||
    (hasFillStyle(activeToolType) &&
      !isTransparentFast(appState.currentItemBackgroundColor));
  let strokeWidth = hasStrokeWidth(activeToolType);
  let freedrawMode = hasFreedrawMode(activeToolType);
  let strokeStyle = hasStrokeStyle(activeToolType);
  let sloppiness = hasRoughness(activeToolType);
  let roundness = canChangeRoundness(activeToolType);
  let arrowType = toolIsArrow(activeToolType);
  let arrowheads = canHaveArrowheads(activeToolType);
  let text = activeToolType === "text";
  let textAlign = activeToolType === "text";
  let verticalAlign = false;
  let someTargetIsFreedraw = false;

  for (let i = 0; i < targetElements.length; i++) {
    const element = targetElements[i];
    const type = element.type;
    if (commonSelectedType !== null && type !== commonSelectedType) {
      commonSelectedType = null;
    }
    if (!someHasStrokeColor && hasStrokeColor(type)) {
      someHasStrokeColor = true;
    }
    if (
      !backgroundColor &&
      hasBackground(
        getColorTargetElement(element, "backgroundColor", elementsMap).type,
      )
    ) {
      backgroundColor = true;
    }
    if (
      !fill &&
      hasFillStyle(type) &&
      !isTransparentFast(element.backgroundColor)
    ) {
      fill = true;
    }
    if (!strokeWidth && hasStrokeWidth(type)) {
      strokeWidth = true;
    }
    if (!freedrawMode && hasFreedrawMode(type)) {
      freedrawMode = true;
    }
    if (!strokeStyle && hasStrokeStyle(type)) {
      strokeStyle = true;
    }
    if (!sloppiness && hasRoughness(type)) {
      sloppiness = true;
    }
    if (!roundness && canChangeRoundness(type)) {
      roundness = true;
    }
    if (!arrowType && toolIsArrow(type)) {
      arrowType = true;
    }
    if (!arrowheads && canHaveArrowheads(type)) {
      arrowheads = true;
    }
    if (!text && isTextElement(element)) {
      text = true;
    }
    if (!textAlign || !verticalAlign) {
      if (isBoundToContainer(element)) {
        const container = getContainerElement(element, elementsMap);
        if (!isArrowElement(container)) {
          textAlign = true;
          verticalAlign = true;
        }
      } else if (!textAlign && isTextElement(element)) {
        textAlign = true;
      }
    }
    if (!someTargetIsFreedraw && type === "freedraw") {
      someTargetIsFreedraw = true;
    }
    if (
      commonSelectedType === null &&
      someHasStrokeColor &&
      backgroundColor &&
      fill &&
      strokeWidth &&
      freedrawMode &&
      strokeStyle &&
      sloppiness &&
      roundness &&
      arrowType &&
      arrowheads &&
      text &&
      textAlign &&
      verticalAlign &&
      someTargetIsFreedraw
    ) {
      break;
    }
  }

  const strokeColor =
    (activeToolHasStrokeColor &&
      commonSelectedType !== "image" &&
      commonSelectedType !== "frame" &&
      commonSelectedType !== "magicframe") ||
    someHasStrokeColor;

  let layers = false;
  if (!hasLockedInSelection) {
    if (
      activeToolType !== "freedraw" &&
      activeToolType !== "autoshape" &&
      !someTargetIsFreedraw
    ) {
      layers = true;
    } else {
      layers = hasRawFreedraw;
    }
  }

  const result: ShapeActionPredicatesResult = {
    /** some element(s) selected */
    hasSelection,
    /** actions on selected elements (delete/duplicate/...) */
    showExtraActions: hasSelection && !isEditingTextOrNewElement,

    // color
    strokeColor,
    backgroundColor,
    fill,

    // stroke / shape properties
    strokeWidth,
    freedrawMode,
    strokeStyle,
    sloppiness,
    roundness,
    arrowType,
    arrowheads,

    // text
    text,
    textAlign,
    verticalAlign,

    opacity: activeToolType !== "autoshape" || hasSelection,

    // arrangement
    // z-order controls are hidden while the freedraw or drawShape tool is
    // active without an actual selection, or when any selected element is locked
    layers,
    align:
      !isSingleElementBoundContainer && alignActionsPredicate(appState, app),
    distribute: distributeActionsPredicate(appState, app),

    // per-element actions
    // NOTE: the full panel treats a bound container as linkable; the compact /
    // mobile layouts only link a truly single selection. Both are preserved via
    // the two flags below.
    link: singleSelected || isSingleElementBoundContainer,
    linkSingleOnly: singleSelected,
    cropEditor:
      !hasCroppingElementId &&
      singleSelected &&
      isImageElement(targetElements[0]),
    lineEditor:
      !isLinearEditing &&
      singleSelected &&
      isLinearElement(targetElements[0]) &&
      !isElbowArrow(targetElements[0]),
  };

  if (sceneNonce !== undefined) {
    shapeActionPredicatesCache.set(elementsMap, {
      sceneNonce,
      activeToolType,
      currentItemBackgroundColor: appState.currentItemBackgroundColor,
      selectedElementIds: appState.selectedElementIds,
      selectedGroupIds: appState.selectedGroupIds,
      editingGroupId: appState.editingGroupId,
      viewModeEnabled: appState.viewModeEnabled,
      targetElements,
      targetElementsLength: targetElements.length,
      firstTarget: targetElements[0],
      isEditingTextOrNewElement,
      hasCroppingElementId,
      isLinearEditing,
      result,
    });
    return { ...result };
  }

  return result;
};

export type ShapeActionPredicates = ReturnType<typeof getShapeActionPredicates>;
