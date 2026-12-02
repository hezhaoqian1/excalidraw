import { isTransparent } from "@excalidraw/common";

import {
  shouldAllowVerticalAlign,
  suppportsHorizontalAlign,
  getColorTargetElement,
  hasBoundTextElement,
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
) => {
  const activeToolType = appState.activeTool.type;
  const isLiveSceneMap = elementsMap === app.scene.getNonDeletedElementsMap();

  const rawSelectedElements = isLiveSceneMap
    ? app.scene.getSelectedElements(appState)
    : getSelectedElements(elementsMap, appState);

  let hasLockedInSelection = false;
  if (rawSelectedElements.length > 0) {
    let hasSelectedFrame = false;
    for (let i = 0; i < rawSelectedElements.length; i++) {
      if (isFrameLikeElement(rawSelectedElements[i])) {
        hasSelectedFrame = true;
        break;
      }
    }
    if (!hasSelectedFrame && isLiveSceneMap) {
      const lockedBoundContainerIds = getLockedBoundContainerIdsForScene(
        app.scene,
      );
      for (let i = 0; i < rawSelectedElements.length; i++) {
        const el = rawSelectedElements[i];
        if (
          isElementEffectivelyLocked(el, elementsMap) ||
          lockedBoundContainerIds.has(el.id)
        ) {
          hasLockedInSelection = true;
          break;
        }
      }
    } else {
      const expandedSelectedElements = isLiveSceneMap
        ? app.scene.getSelectedElements({
            selectedElementIds: appState.selectedElementIds,
            includeBoundTextElement: true,
            includeElementsInFrames: true,
          })
        : getSelectedElements(elementsMap, appState, {
            includeBoundTextElement: true,
            includeElementsInFrames: true,
          });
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

  const singleSelected =
    rawSelectedElements.length === 1 &&
    !isElementEffectivelyLocked(rawSelectedElements[0], elementsMap) &&
    targetElements.length === 1;

  // a container + its bound text read as a single logical element (2 selected)
  const isSingleElementBoundContainer =
    rawSelectedElements.length === 1 &&
    !isElementEffectivelyLocked(rawSelectedElements[0], elementsMap) &&
    targetElements.length === 2 &&
    (hasBoundTextElement(targetElements[0]) ||
      hasBoundTextElement(targetElements[1]));

  const isEditingTextOrNewElement = Boolean(
    appState.editingTextElement || appState.newElement,
  );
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
      !isTransparent(appState.currentItemBackgroundColor));
  let strokeWidth = hasStrokeWidth(activeToolType);
  let freedrawMode = hasFreedrawMode(activeToolType);
  let strokeStyle = hasStrokeStyle(activeToolType);
  let sloppiness = hasRoughness(activeToolType);
  let roundness = canChangeRoundness(activeToolType);
  let arrowType = toolIsArrow(activeToolType);
  let arrowheads = canHaveArrowheads(activeToolType);
  let text = activeToolType === "text";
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
      !isTransparent(element.backgroundColor)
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
      for (let i = 0; i < rawSelectedElements.length; i++) {
        if (rawSelectedElements[i].type === "freedraw") {
          layers = true;
          break;
        }
      }
    }
  }

  return {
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
    textAlign:
      activeToolType === "text" ||
      suppportsHorizontalAlign(targetElements, elementsMap),
    verticalAlign: shouldAllowVerticalAlign(targetElements, elementsMap),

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
      !appState.croppingElementId &&
      singleSelected &&
      isImageElement(targetElements[0]),
    lineEditor:
      !appState.selectedLinearElement?.isEditing &&
      singleSelected &&
      isLinearElement(targetElements[0]) &&
      !isElbowArrow(targetElements[0]),
  };
};

export type ShapeActionPredicates = ReturnType<typeof getShapeActionPredicates>;
