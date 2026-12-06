import { pointFrom } from "@excalidraw/math";

import { useEffect, useMemo, useRef, useState } from "react";

import {
  BUCKET_FILL_BACKGROUND_PICKS,
  COLOR_PALETTE,
  DEFAULT_ELEMENT_BACKGROUND_COLOR_PALETTE,
  ARROW_TYPE,
  DEFAULT_FONT_FAMILY,
  DEFAULT_FONT_SIZE,
  FONT_FAMILY,
  ROUNDNESS,
  STROKE_WIDTH_KEYS,
  VERTICAL_ALIGN,
  KEYS,
  randomInteger,
  arrayToMap,
  getFontFamilyString,
  getLineHeight,
  getSizeFromPoints,
  isTransparent,
  getStrokeWidthByKey,
  invariant,
  toBrandedType,
  FONT_SIZES,
  type StrokeWidthKey,
} from "@excalidraw/common";

import {
  canBecomePolygon,
  normalizeStickyNote,
  getNonDeletedElements,
  isNonDeletedElement,
  syncStickyNoteInk,
  updateStickyNoteLayout,
} from "@excalidraw/element";

import {
  calculateFixedPointForElbowArrowBinding,
  calculateFixedPointForNonElbowArrowBinding,
  updateBoundElements,
  updateBoundPoint,
} from "@excalidraw/element";

import { LinearElementEditor } from "@excalidraw/element";

import { newElementWith } from "@excalidraw/element";
import { getArrowheadForPicker } from "@excalidraw/element";

import {
  getBoundTextElement,
  getBoundTextElementId,
  getBaseFontSize,
  getBaseFontSizeUpdate,
  handleBindTextResize,
  redrawTextBoundingBox,
} from "@excalidraw/element";

import {
  isArrowElement,
  isBindableElement,
  isBoundToContainer,
  isElbowArrow,
  isLinearElement,
  isLineElement,
  isStickyNoteElement,
  isTextElement,
  isUsingAdaptiveRadius,
} from "@excalidraw/element";

import {
  getColorTargetElement,
  getColorUpdate,
  hasFillStyle,
  hasStrokeColor,
} from "@excalidraw/element";

import {
  updateElbowArrowPoints,
  updateElbowArrowRoute,
  CaptureUpdateAction,
  toggleLinePolygonState,
} from "@excalidraw/element";

import { deriveStylesPanelMode } from "@excalidraw/common";

import type { LocalPoint, Radians } from "@excalidraw/math";

import type {
  Arrowhead,
  ElementsMap,
  ExcalidrawArrowElement,
  ExcalidrawElbowArrowElement,
  ExcalidrawElement,
  ExcalidrawFreeDrawElement,
  ExcalidrawTextElement,
  FixedPointBinding,
  FontFamilyValues,
  StrokeVariability,
  NonDeleted,
  NonDeletedExcalidrawElement,
  NonDeletedSceneElementsMap,
  TextAlign,
  VerticalAlign,
} from "@excalidraw/element/types";

import type { ElementUpdate, Scene } from "@excalidraw/element";

import type { CaptureUpdateActionType } from "@excalidraw/element";

import { trackEvent } from "../analytics";
import { RadioSelection } from "../components/RadioSelection";
import { IconButton } from "../components/IconButton";
import { ColorPicker } from "../components/ColorPicker/ColorPicker";
import { FontPicker } from "../components/FontPicker/FontPicker";
import { IconPicker } from "../components/IconPicker";
import { Range } from "../components/Range";
import {
  ArrowheadArrowIcon,
  ArrowheadBarIcon,
  ArrowheadCircleIcon,
  ArrowheadTriangleIcon,
  ArrowheadNoneIcon,
  StrokeStyleDashedIcon,
  StrokeStyleDottedIcon,
  TextAlignTopIcon,
  TextAlignBottomIcon,
  TextAlignMiddleIcon,
  FillHachureIcon,
  FillCrossHatchIcon,
  FillSolidIcon,
  SloppinessArchitectIcon,
  SloppinessArtistIcon,
  SloppinessCartoonistIcon,
  StrokeWidthBaseIcon,
  StrokeWidthBoldIcon,
  StrokeWidthExtraBoldIcon,
  FontSizeSmallIcon,
  FontSizeMediumIcon,
  FontSizeLargeIcon,
  FontSizeExtraLargeIcon,
  EdgeSharpIcon,
  EdgeRoundIcon,
  TextAlignLeftIcon,
  TextAlignCenterIcon,
  TextAlignRightIcon,
  FillZigZagIcon,
  ArrowheadTriangleOutlineIcon,
  ArrowheadCircleOutlineIcon,
  ArrowheadDiamondIcon,
  ArrowheadDiamondOutlineIcon,
  fontSizeIcon,
  sharpArrowIcon,
  roundArrowIcon,
  elbowArrowIcon,
  ArrowheadCardinalityExactlyOneIcon,
  ArrowheadCardinalityManyIcon,
  ArrowheadCardinalityOneIcon,
  ArrowheadCardinalityOneOrManyIcon,
  ArrowheadCardinalityZeroOrManyIcon,
  ArrowheadCardinalityZeroOrOneIcon,
  strokeVariabilityConstantIcon,
  strokeVariabilityVariableIcon,
} from "../components/icons";

import { Fonts } from "../fonts";
import { getLanguage, t } from "../i18n";
import {
  canHaveArrowheads,
  getSelectedElements,
  getTargetElements,
  isSomeElementSelected,
} from "../scene";

import {
  withCaretPositionPreservation,
  restoreCaretPosition,
} from "../hooks/useTextEditorFocus";

import { getShortcutKey } from "../shortcut";

import {
  isElementEffectivelyLocked,
  isElementOrBoundTextLocked,
} from "./actionDeleteSelected";
import {
  getColorTargetAppStateUpdates,
  resolveColorTarget,
} from "./colorTargets";
import { register } from "./register";

import type { AppClassProperties, AppState, Primitive } from "../types";

const FONT_SIZE_RELATIVE_INCREASE_STEP = 0.1;

const getStylesPanelInfo = (app: AppClassProperties) => {
  const stylesPanelMode = deriveStylesPanelMode(app.editorInterface);
  return {
    stylesPanelMode,
    isCompact: stylesPanelMode !== "full",
    isMobile: stylesPanelMode === "mobile",
  } as const;
};

const getSceneElementsMap = (
  elements: readonly ExcalidrawElement[],
  app?: AppClassProperties,
): ElementsMap =>
  app && elements === app.scene.getElementsIncludingDeleted()
    ? app.scene.getElementsMapIncludingDeleted()
    : arrayToMap(elements);

const getSceneSelectedElements = (
  elements: readonly ExcalidrawElement[],
  appState: Pick<AppState, "selectedElementIds">,
  app: AppClassProperties | undefined,
  includeBoundTextElement = false,
) =>
  app && elements === app.scene.getElementsIncludingDeleted()
    ? app.scene.getSelectedElements({
        selectedElementIds: appState.selectedElementIds,
        includeBoundTextElement,
      })
    : getSelectedElements(elements, appState, {
        includeBoundTextElement,
      });

const hasOnlyLockedSelection = (
  elements: readonly ExcalidrawElement[],
  appState: Pick<AppState, "selectedElementIds" | "editingTextElement">,
  elementsMap: ReadonlyMap<ExcalidrawElement["id"], ExcalidrawElement>,
  includeBoundText = false,
  app?: AppClassProperties,
): boolean => {
  if (appState.editingTextElement) {
    const editingElement = elementsMap.get(appState.editingTextElement.id);
    if (!editingElement || editingElement.isDeleted) {
      return true;
    }
    return isElementEffectivelyLocked(editingElement, elementsMap);
  }

  const selectedElements = getSceneSelectedElements(
    elements,
    appState,
    app,
    includeBoundText,
  );
  if (selectedElements.length === 0) {
    return false;
  }

  return !selectedElements.some(
    (element) => !isElementEffectivelyLocked(element, elementsMap),
  );
};

const hasOnlyLockedTextSelection = (
  elements: readonly ExcalidrawElement[],
  appState: Pick<AppState, "selectedElementIds" | "editingTextElement">,
  elementsMap: ReadonlyMap<ExcalidrawElement["id"], ExcalidrawElement>,
  app?: AppClassProperties,
): boolean => {
  if (appState.editingTextElement) {
    const editingElement = elementsMap.get(appState.editingTextElement.id);
    if (!editingElement || editingElement.isDeleted) {
      return true;
    }
    return isElementEffectivelyLocked(editingElement, elementsMap);
  }

  const selectedElements = getSceneSelectedElements(
    elements,
    appState,
    app,
    true,
  );
  if (selectedElements.length === 0) {
    return false;
  }

  let hasUnlockedAny = false;
  let hasText = false;
  let hasUnlockedText = false;
  for (let i = 0; i < selectedElements.length; i++) {
    const el = selectedElements[i];
    const locked = isElementEffectivelyLocked(el, elementsMap);
    if (!locked) {
      hasUnlockedAny = true;
    }
    if (isTextElement(el)) {
      hasText = true;
      if (!locked) {
        hasUnlockedText = true;
      }
    }
    if (hasUnlockedAny && hasUnlockedText) {
      return false;
    }
  }
  if (!hasUnlockedAny) {
    return true;
  }
  return hasText && !hasUnlockedText;
};

const isStrokeColorMutationBlocked = (
  element: ExcalidrawElement,
  elementsMap: ReadonlyMap<ExcalidrawElement["id"], ExcalidrawElement>,
): boolean =>
  isElementEffectivelyLocked(element, elementsMap) ||
  (isStickyNoteElement(element) &&
    isElementOrBoundTextLocked(element, elementsMap));

export const changeProperty = (
  elements: readonly ExcalidrawElement[],
  appState: AppState,
  callback: (element: NonDeletedExcalidrawElement) => ExcalidrawElement,
  includeBoundText = false,
  precomputedElementsMap?: ReadonlyMap<
    ExcalidrawElement["id"],
    ExcalidrawElement
  >,
  scene?: Scene,
): ExcalidrawElement[] => {
  if (appState.viewModeEnabled) {
    return elements.slice();
  }

  const selectedIds = appState.selectedElementIds;
  const editingTextId = appState.editingTextElement?.id;

  let selectedCount = 0;
  let id0 = "";
  let id1 = "";
  let id2 = "";
  let selectedIdSet: Set<ExcalidrawElement["id"]> | null = null;
  for (const id in selectedIds) {
    if (
      Object.prototype.hasOwnProperty.call(selectedIds, id) &&
      selectedIds[id] === true
    ) {
      selectedCount++;
      if (selectedCount === 1) {
        id0 = id;
        id1 = id;
        id2 = id;
      } else if (selectedCount === 2) {
        id1 = id;
      } else if (selectedCount === 3) {
        id2 = id;
      } else {
        if (selectedIdSet === null) {
          selectedIdSet = new Set<ExcalidrawElement["id"]>([id0, id1, id2]);
        }
        selectedIdSet.add(id);
      }
    }
  }

  if (selectedCount === 0 && editingTextId === undefined) {
    return elements.slice();
  }

  let elementsMap: ReadonlyMap<
    ExcalidrawElement["id"],
    ExcalidrawElement
  > | null = precomputedElementsMap ?? null;
  const nextElements = elements.slice();

  const applyUpdate = (element: ExcalidrawElement, i: number) => {
    // selected & editing elements are non-deleted
    if (!isNonDeletedElement(element)) {
      // SAFETY: This should never happen, but log it just in case
      console.error(
        "[NONDELETED][INVARIANT] changeProperty(): skipping deleted selected/editing element",
      );
      return;
    }
    if (element.locked) {
      return;
    }
    if (element.frameId || isBoundToContainer(element)) {
      if (elementsMap === null) {
        elementsMap = arrayToMap(elements);
      }
      if (isElementEffectivelyLocked(element, elementsMap)) {
        return;
      }
    }
    const nextElement = callback(element);
    // sticky notes keep their data invariants (never-transparent colors,
    // solid fill, minimum size) whatever property was written; a no-op
    // normalization returns the same object
    const normalized = isStickyNoteElement(nextElement)
      ? normalizeStickyNote(nextElement)
      : nextElement;
    if (normalized !== element) {
      nextElements[i] = normalized;
    }
  };

  // O(K) sparse update on unique live scenes without orphan bound texts:
  // resolves only the <= 2K targeted indices via `scene.getElementIndex(id)`
  // and applies updates in exact ascending z-order without scanning 10k elements.
  if (
    scene &&
    elements === scene.getElementsIncludingDeleted() &&
    elements.length > 64 &&
    selectedCount <= 64 &&
    scene.hasUniqueIdsWithoutOrphanBoundText()
  ) {
    const targetIndices: number[] = [];
    const seenIndices =
      selectedCount > 1 || includeBoundText || editingTextId !== undefined
        ? new Set<number>()
        : null;
    const addIndex = (idx: number) => {
      if (idx === -1) {
        return;
      }
      if (seenIndices !== null) {
        if (seenIndices.has(idx)) {
          return;
        }
        seenIndices.add(idx);
      }
      targetIndices.push(idx);
    };
    const addSelectedWithOptionalBoundText = (id: ExcalidrawElement["id"]) => {
      const idx = scene.getElementIndex(id);
      if (idx === -1) {
        return;
      }
      addIndex(idx);
      if (includeBoundText) {
        const el = elements[idx];
        const btId = getBoundTextElementId(el);
        if (btId) {
          const btIdx = scene.getElementIndex(btId);
          if (btIdx !== -1) {
            const bt = elements[btIdx];
            if (
              bt.type === "text" &&
              bt.containerId === el.id &&
              !bt.isDeleted
            ) {
              addIndex(btIdx);
            }
          }
        }
      }
    };

    if (selectedIdSet !== null) {
      for (const id of selectedIdSet) {
        addSelectedWithOptionalBoundText(id);
      }
    } else if (selectedCount > 0) {
      addSelectedWithOptionalBoundText(id0);
      if (selectedCount >= 2) {
        addSelectedWithOptionalBoundText(id1);
      }
      if (selectedCount >= 3) {
        addSelectedWithOptionalBoundText(id2);
      }
    }
    if (editingTextId !== undefined) {
      addIndex(scene.getElementIndex(editingTextId));
    }

    if (targetIndices.length === 2) {
      if (targetIndices[0] > targetIndices[1]) {
        const tmp = targetIndices[0];
        targetIndices[0] = targetIndices[1];
        targetIndices[1] = tmp;
      }
    } else if (targetIndices.length > 2) {
      targetIndices.sort((a, b) => a - b);
    }

    for (let t = 0; t < targetIndices.length; t++) {
      const idx = targetIndices[t];
      applyUpdate(elements[idx], idx);
    }
    return nextElements;
  }

  if (!includeBoundText || selectedCount === 0) {
    if (
      selectedCount === 0 ||
      (selectedCount === 1 &&
        (editingTextId === undefined || editingTextId === id0))
    ) {
      const soleTargetId = selectedCount === 1 ? id0 : editingTextId!;
      for (let i = 0; i < elements.length; i++) {
        const element = elements[i];
        if (element.id === soleTargetId) {
          applyUpdate(element, i);
        }
      }
    } else {
      for (let i = 0; i < elements.length; i++) {
        const element = elements[i];
        const elId = element.id;
        if (
          (selectedIdSet !== null
            ? selectedIdSet.has(elId)
            : elId === id0 || elId === id1 || elId === id2) ||
          elId === editingTextId
        ) {
          applyUpdate(element, i);
        }
      }
    }
  } else if (selectedCount === 1) {
    for (let i = 0; i < elements.length; i++) {
      const element = elements[i];
      if (
        element.id === id0 ||
        element.id === editingTextId ||
        (element.type === "text" &&
          element.containerId === id0 &&
          !element.isDeleted)
      ) {
        applyUpdate(element, i);
      }
    }
  } else {
    for (let i = 0; i < elements.length; i++) {
      const element = elements[i];
      const elId = element.id;
      if (
        (selectedIdSet !== null
          ? selectedIdSet.has(elId)
          : elId === id0 || elId === id1 || elId === id2) ||
        elId === editingTextId ||
        (element.type === "text" &&
          element.containerId != null &&
          !element.isDeleted &&
          (selectedIdSet !== null
            ? selectedIdSet.has(element.containerId)
            : element.containerId === id0 ||
              element.containerId === id1 ||
              element.containerId === id2))
      ) {
        applyUpdate(element, i);
      }
    }
  }

  return nextElements;
};

export const getFormValue = function <T extends Primitive>(
  elements: readonly ExcalidrawElement[],
  app: AppClassProperties,
  /**
   * input value (usually the element attribute value,
   * but depends on what the action's PanelComponent input expects)
   */
  getValue: (element: ExcalidrawElement) => T,
  elementPredicate: true | ((element: ExcalidrawElement) => boolean),
  defaultValue: T | ((isSomeElementSelected: boolean) => T),
): T {
  const editingTextElement = app.state.editingTextElement;
  const isSceneElements = elements === app.scene.getElementsIncludingDeleted();
  const nonDeletedElements = isSceneElements
    ? app.scene.getNonDeletedElements()
    : getNonDeletedElements(elements);

  let ret: T | null = null;

  if (editingTextElement) {
    const resolvedEditingElement = isSceneElements
      ? editingTextElement
      : nonDeletedElements.find((el) => el.id === editingTextElement.id) ??
        editingTextElement;
    ret = getValue(resolvedEditingElement);
  }

  if (!ret) {
    const rawSelectedElements = isSceneElements
      ? app.scene.getSelectedElements(app.state)
      : isSomeElementSelected(nonDeletedElements, app.state)
      ? getSelectedElements(nonDeletedElements, app.state)
      : null;

    if (rawSelectedElements && rawSelectedElements.length > 0) {
      const elementsMap = isSceneElements
        ? app.scene.getNonDeletedElementsMap()
        : arrayToMap(nonDeletedElements);

      // Single zero-allocation fused pass: computes the common value across
      // unlocked predicate-matching elements (exiting early on first mismatch),
      // falling back to locked elements only when every selected element is locked.
      let hasUnlocked = false;
      let unlockedCommon: T | null = null;
      let unlockedFailed = false;
      let lockedCommon: T | null = null;
      let lockedFailed = false;

      for (let i = 0; i < rawSelectedElements.length; i++) {
        const el = rawSelectedElements[i];
        const locked = isElementEffectivelyLocked(el, elementsMap);
        if (!locked) {
          hasUnlocked = true;
          if (
            !unlockedFailed &&
            (elementPredicate === true || elementPredicate(el))
          ) {
            const val = getValue(el);
            if (
              (unlockedCommon === null || unlockedCommon === val) &&
              val != null
            ) {
              unlockedCommon = val;
            } else {
              unlockedFailed = true;
              break;
            }
          }
        } else if (!hasUnlocked && !lockedFailed) {
          if (elementPredicate === true || elementPredicate(el)) {
            const val = getValue(el);
            if (
              (lockedCommon === null || lockedCommon === val) &&
              val != null
            ) {
              lockedCommon = val;
            } else {
              lockedFailed = true;
            }
          }
        }
      }

      const commonValue = hasUnlocked
        ? unlockedFailed
          ? null
          : unlockedCommon
        : lockedFailed
        ? null
        : lockedCommon;

      ret =
        commonValue ??
        (typeof defaultValue === "function"
          ? defaultValue(true)
          : defaultValue);
    } else {
      ret =
        typeof defaultValue === "function" ? defaultValue(false) : defaultValue;
    }
  }

  return ret;
};

const isSameRoundness = (
  a: ExcalidrawElement["roundness"] | undefined,
  b: ExcalidrawElement["roundness"] | undefined,
): boolean =>
  a === b ||
  (a == null
    ? b == null
    : b != null && a.type === b.type && a.value === b.value);

const routeBoundArrowsForChangedBindables = (
  prevElementsMap: ElementsMap,
  nextElements: ExcalidrawElement[],
  candidateBindableIds: ReadonlySet<ExcalidrawElement["id"]> | null,
  app: AppClassProperties,
  restyledTextIds?: ReadonlySet<ExcalidrawElement["id"]>,
) => {
  if (!candidateBindableIds || !candidateBindableIds.size) {
    return;
  }

  // First locate outline-changed bindables that actually have bound arrows
  // without allocating a 10k `nextIndexById` Map when no arrows need re-routing.
  const resizedBindables: NonDeletedExcalidrawElement[] = [];
  for (let i = 0; i < nextElements.length; i++) {
    const el = nextElements[i];
    if (!candidateBindableIds.has(el.id)) {
      continue;
    }
    const prev = prevElementsMap.get(el.id);
    if (
      !isNonDeletedElement(el) ||
      !isBindableElement(el) ||
      !el.boundElements?.some((b) => b.type === "arrow") ||
      (prev &&
        prev.x === el.x &&
        prev.y === el.y &&
        prev.width === el.width &&
        prev.height === el.height &&
        prev.strokeWidth === el.strokeWidth &&
        isSameRoundness(prev.roundness, el.roundness))
    ) {
      continue;
    }
    resizedBindables.push(el);
  }

  if (!resizedBindables.length) {
    return;
  }

  const nextIndexById = new Map<ExcalidrawElement["id"], number>();
  const nextElementsById = new Map<
    ExcalidrawElement["id"],
    ExcalidrawElement
  >();
  const nonDeletedNextElementsMap = new Map<
    ExcalidrawElement["id"],
    NonDeletedExcalidrawElement
  >();
  for (let i = 0; i < nextElements.length; i++) {
    const el = nextElements[i];
    nextIndexById.set(el.id, i);
    nextElementsById.set(el.id, el);
    if (isNonDeletedElement(el)) {
      nonDeletedNextElementsMap.set(el.id, el);
    }
  }

  const updatedArrowIds = new Set<ExcalidrawElement["id"]>();

  for (const bindable of resizedBindables) {
    // Shallow-clone any untouched bound arrows AND their bound text labels
    // before routing so live pre-action scene objects are never mutated in place.
    for (const binding of bindable.boundElements ?? []) {
      if (binding.type !== "arrow" || updatedArrowIds.has(binding.id)) {
        continue;
      }
      const arrowIdx = nextIndexById.get(binding.id);
      if (arrowIdx === undefined) {
        continue;
      }
      const existingArrow = nextElements[arrowIdx];
      if (!isNonDeletedElement(existingArrow)) {
        continue;
      }
      let arrow = existingArrow;
      if (existingArrow === prevElementsMap.get(existingArrow.id)) {
        const clonedArrow = { ...existingArrow };
        nextElements[arrowIdx] = clonedArrow;
        nextElementsById.set(clonedArrow.id, clonedArrow);
        nonDeletedNextElementsMap.set(clonedArrow.id, clonedArrow);
        arrow = clonedArrow;
      }
      const boundTextId = getBoundTextElementId(arrow);
      if (boundTextId) {
        const labelIdx = nextIndexById.get(boundTextId);
        if (labelIdx !== undefined) {
          const existingLabel = nextElements[labelIdx];
          if (
            existingLabel === prevElementsMap.get(existingLabel.id) &&
            isNonDeletedElement(existingLabel)
          ) {
            const clonedLabel = { ...existingLabel };
            nextElements[labelIdx] = clonedLabel;
            nextElementsById.set(clonedLabel.id, clonedLabel);
            nonDeletedNextElementsMap.set(clonedLabel.id, clonedLabel);
          }
        }
      }
    }

    updateBoundElements(bindable, app.scene, {
      changedElements: nextElementsById,
      updatedArrowIds,
      renderEnvironment: app.renderEnvironment,
      informMutation: false,
    });
  }

  if (restyledTextIds?.size) {
    for (const arrowId of updatedArrowIds) {
      const arrowIdx = nextIndexById.get(arrowId);
      if (arrowIdx === undefined) {
        continue;
      }
      const arrow = nextElements[arrowIdx];
      if (!isNonDeletedElement(arrow) || !isArrowElement(arrow)) {
        continue;
      }
      const boundTextId = getBoundTextElementId(arrow);
      if (!boundTextId || !restyledTextIds.has(boundTextId)) {
        continue;
      }
      const labelIdx = nextIndexById.get(boundTextId);
      if (labelIdx === undefined) {
        continue;
      }
      const existingLabel = nextElements[labelIdx];
      if (
        !isTextElement(existingLabel) ||
        !isNonDeletedElement(existingLabel)
      ) {
        continue;
      }
      let label = existingLabel;
      if (existingLabel === prevElementsMap.get(existingLabel.id)) {
        const clonedLabel = { ...existingLabel };
        nextElements[labelIdx] = clonedLabel;
        nextElementsById.set(clonedLabel.id, clonedLabel);
        nonDeletedNextElementsMap.set(clonedLabel.id, clonedLabel);
        label = clonedLabel;
      }
      redrawTextBoundingBox(label, arrow, app.scene, app.renderEnvironment, {
        informMutation: false,
        elementsMap: nonDeletedNextElementsMap,
      });
    }
  }
};

const offsetElementAfterFontResize = (
  prevElement: ExcalidrawTextElement,
  nextElement: ExcalidrawTextElement,
  scene: Scene,
  elementsMap?: ElementsMap,
) => {
  if (isBoundToContainer(nextElement) || !nextElement.autoResize) {
    return nextElement;
  }
  return scene.mutateElement(
    nextElement,
    {
      x:
        prevElement.textAlign === "left"
          ? prevElement.x
          : prevElement.x +
            (prevElement.width - nextElement.width) /
              (prevElement.textAlign === "center" ? 2 : 1),
      // centering vertically is non-standard, but for Excalidraw I think
      // it makes sense
      y: prevElement.y + (prevElement.height - nextElement.height) / 2,
    },
    { informMutation: false, isDragging: false, elementsMap },
  );
};

const changeFontSize = (
  elements: readonly ExcalidrawElement[],
  appState: AppState,
  app: AppClassProperties,
  getNewFontSize: (element: ExcalidrawTextElement) => number,
  fallbackValue?: ExcalidrawTextElement["fontSize"],
) => {
  if (appState.viewModeEnabled) {
    return false as const;
  }
  const elementsMap = app.scene.getNonDeletedElementsMap();
  const prevElementsMap: ElementsMap =
    elements === app.scene.getNonDeletedElements()
      ? elementsMap
      : elements === app.scene.getElementsIncludingDeleted()
      ? app.scene.getElementsMapIncludingDeleted()
      : arrayToMap(elements);
  if (hasOnlyLockedTextSelection(elements, appState, prevElementsMap, app)) {
    return false as const;
  }

  const newFontSizes = new Set<number>();
  const changedTextIds = new Set<ExcalidrawElement["id"]>();

  // Pass 1: apply fontSize updates onto cloned target text elements (selected,
  // bound text of selected containers, and active `editingTextElement`).
  const nextElements = changeProperty(
    elements,
    appState,
    (oldElement) => {
      if (isTextElement(oldElement)) {
        const newFontSize = getNewFontSize(oldElement);
        newFontSizes.add(newFontSize);
        changedTextIds.add(oldElement.id);
        return newElementWith(
          oldElement,
          getBaseFontSizeUpdate(oldElement, newFontSize, elementsMap),
        );
      }
      return oldElement;
    },
    true,
    prevElementsMap,
    app.scene,
  );

  if (changedTextIds.size > 0) {
    // Pass 2: redraw text & cloned containers without mutating live scene objects
    // or firing premature mid-action scene.triggerUpdate() notifications.
    // Only build full 10k maps when a changed text is bound to an arrow container
    // (whose label position depends on the arrow's bound targets); non-arrow
    // containers & standalone texts only need a compact `<= 2K` lookup map.
    let needsFullSceneMaps = false;
    const targetIds = new Set<ExcalidrawElement["id"]>();
    for (const textId of changedTextIds) {
      targetIds.add(textId);
      const oldEl = prevElementsMap.get(textId);
      if (oldEl && isTextElement(oldEl) && oldEl.containerId !== null) {
        targetIds.add(oldEl.containerId);
        const oldContainer = prevElementsMap.get(oldEl.containerId);
        if (oldContainer && isArrowElement(oldContainer)) {
          needsFullSceneMaps = true;
        }
      }
    }

    const nextIndexById = new Map<ExcalidrawElement["id"], number>();
    const nextNonDeletedElementsMap = new Map<
      ExcalidrawElement["id"],
      NonDeletedExcalidrawElement
    >();
    const isLiveUniqueScene =
      elements === app.scene.getElementsIncludingDeleted() &&
      elements.length === app.scene.getElementsMapIncludingDeleted().size;
    if (needsFullSceneMaps) {
      for (let i = 0; i < nextElements.length; i++) {
        const el = nextElements[i];
        nextIndexById.set(el.id, i);
        if (isNonDeletedElement(el)) {
          nextNonDeletedElementsMap.set(el.id, el);
        }
      }
    } else if (isLiveUniqueScene) {
      for (const id of targetIds) {
        const idx = app.scene.getElementIndex(id);
        if (idx !== -1) {
          const el = nextElements[idx];
          nextIndexById.set(id, idx);
          if (isNonDeletedElement(el)) {
            nextNonDeletedElementsMap.set(id, el);
          }
        }
      }
    } else {
      for (let i = 0; i < nextElements.length; i++) {
        const el = nextElements[i];
        if (targetIds.has(el.id)) {
          nextIndexById.set(el.id, i);
          if (isNonDeletedElement(el)) {
            nextNonDeletedElementsMap.set(el.id, el);
          }
        }
      }
    }

    const candidateBindableIds = new Set<ExcalidrawElement["id"]>();

    for (const textId of changedTextIds) {
      const textIdx = nextIndexById.get(textId);
      const oldElement = prevElementsMap.get(textId);
      if (textIdx === undefined || !oldElement || !isTextElement(oldElement)) {
        continue;
      }
      const existingText = nextElements[textIdx];
      if (!isTextElement(existingText) || !isNonDeletedElement(existingText)) {
        continue;
      }
      let textElement = existingText;
      if (existingText === prevElementsMap.get(existingText.id)) {
        const clonedText = { ...existingText };
        nextElements[textIdx] = clonedText;
        nextNonDeletedElementsMap.set(clonedText.id, clonedText);
        textElement = clonedText;
      }

      let container: NonDeletedExcalidrawElement | null = null;
      if (textElement.containerId) {
        const containerIdx = nextIndexById.get(textElement.containerId);
        if (containerIdx !== undefined) {
          const existingContainer = nextElements[containerIdx];
          if (
            isNonDeletedElement(existingContainer) &&
            !isElementEffectivelyLocked(existingContainer, prevElementsMap)
          ) {
            let resolvedContainer = existingContainer;
            if (
              existingContainer === prevElementsMap.get(existingContainer.id)
            ) {
              const clonedContainer = { ...existingContainer };
              nextElements[containerIdx] = clonedContainer;
              nextNonDeletedElementsMap.set(
                clonedContainer.id,
                clonedContainer,
              );
              resolvedContainer = clonedContainer;
            }
            container = resolvedContainer;
          }
        }
      }

      if (container && isStickyNoteElement(container)) {
        updateStickyNoteLayout(container, app.scene, {
          text: textElement,
          bindings: false,
          renderEnvironment: app.renderEnvironment,
          informMutation: false,
        });
      } else {
        redrawTextBoundingBox(
          textElement,
          container,
          app.scene,
          app.renderEnvironment,
          {
            informMutation: false,
            elementsMap: nextNonDeletedElementsMap,
          },
        );
        offsetElementAfterFontResize(
          oldElement,
          textElement,
          app.scene,
          nextNonDeletedElementsMap,
        );
      }

      const bindableTarget = container ?? textElement;
      if (
        bindableTarget.boundElements &&
        bindableTarget.boundElements.length > 0 &&
        bindableTarget.boundElements.some((b) => b.type === "arrow")
      ) {
        candidateBindableIds.add(bindableTarget.id);
      }
    }

    // Pass 3: re-route all bound simple & elbow arrows against settled bounds.
    if (candidateBindableIds.size > 0) {
      routeBoundArrowsForChangedBindables(
        prevElementsMap,
        nextElements,
        candidateBindableIds,
        app,
        changedTextIds,
      );
    }
  }

  return {
    elements: nextElements,
    appState: {
      ...appState,
      // update state only if we've set all select text elements to
      // the same font size
      currentItemFontSize:
        newFontSizes.size === 1
          ? [...newFontSizes][0]
          : fallbackValue ?? appState.currentItemFontSize,
    },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  };
};

// -----------------------------------------------------------------------------

export const actionChangeStrokeColor = register<
  Partial<AppState> & { color?: string }
>({
  name: "changeStrokeColor",
  label: "labels.stroke",
  trackEvent: false,
  perform: (elements, appState, value, app) => {
    if (appState.viewModeEnabled) {
      return false;
    }

    const { color, ...appStateUpdates } = value ?? {};
    if (color === undefined) {
      return {
        appState: { ...appState, ...appStateUpdates },
        captureUpdate: CaptureUpdateAction.EVENTUALLY,
      };
    }
    const elementsMap = getSceneElementsMap(elements, app);
    let selectedElementsForTarget:
      | readonly NonDeletedExcalidrawElement[]
      | undefined;
    if (appState.editingTextElement) {
      const editingElement = elementsMap.get(appState.editingTextElement.id);
      if (
        !editingElement ||
        editingElement.isDeleted ||
        isStrokeColorMutationBlocked(editingElement, elementsMap)
      ) {
        return false;
      }
    } else {
      selectedElementsForTarget = getSceneSelectedElements(
        elements,
        appState,
        app,
        true,
      );
      if (
        selectedElementsForTarget.length > 0 &&
        !selectedElementsForTarget.some(
          (el) => !isStrokeColorMutationBlocked(el, elementsMap),
        )
      ) {
        return false;
      }
    }
    // resolved from the state the action runs against — never from the
    // render-time closure of the memoized picker (see `resolveColorTarget`)
    const target = resolveColorTarget(appState, elements, "strokeColor", {
      elementsMap,
      selectedElements:
        selectedElementsForTarget ??
        getSceneSelectedElements(elements, appState, app, true),
    });

    const isLiveScene = elements === app.scene.getElementsIncludingDeleted();
    return {
      // a note and its label share one ink: coloring the label while editing
      // it (no selection) colors the note too — the footer paints with it
      elements: syncStickyNoteInk(
        changeProperty(
          elements,
          appState,
          (el) =>
            hasStrokeColor(el.type) &&
            !isStrokeColorMutationBlocked(el, elementsMap)
              ? newElementWith(
                  el,
                  getColorUpdate(el, "strokeColor", color, elementsMap),
                )
              : el,
          true,
          elementsMap,
          app.scene,
        ),
        elementsMap,
        isLiveScene ? app.scene : undefined,
      ),
      appState: {
        ...appState,
        ...appStateUpdates,
        ...getColorTargetAppStateUpdates(target, color),
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  PanelComponent: ({ elements, appState, updateData, app }) => {
    const { stylesPanelMode } = getStylesPanelInfo(app);
    const isSceneElements =
      elements === app.scene.getElementsIncludingDeleted();
    const target = resolveColorTarget(
      appState,
      elements,
      "strokeColor",
      isSceneElements
        ? {
            elementsMap: app.scene.getElementsMapIncludingDeleted(),
            selectedElements: app.scene.getSelectedElements({
              selectedElementIds: appState.selectedElementIds,
              includeBoundTextElement: true,
            }),
          }
        : undefined,
    );
    // a note has no stroke: its "stroke" is the ink of its text and footer
    const label =
      target.kind === "sticky" ? t("labels.textColor") : t("labels.stroke");

    return (
      <>
        {stylesPanelMode === "full" && <h3 aria-hidden="true">{label}</h3>}
        <ColorPicker
          topPicks={target.topPicks}
          palette={target.palette}
          customizableTopPicks={target.customizableTopPicks}
          excludedColors={target.excludedColors}
          type="elementStroke"
          label={label}
          color={getFormValue(
            elements,
            app,
            (element) => element.strokeColor,
            true,
            (hasSelection) => (!hasSelection ? target.currentValue : null),
          )}
          onChange={(color) => updateData({ color })}
          elements={elements}
          appState={appState}
          updateData={updateData}
        />
      </>
    );
  },
});

export const actionChangeBackgroundColor = register<
  Partial<AppState> & { color?: string }
>({
  name: "changeBackgroundColor",
  label: "labels.changeBackground",
  trackEvent: false,
  perform: (elements, appState, value, app) => {
    if (appState.viewModeEnabled) {
      return false;
    }

    const { color, ...appStateUpdates } = value ?? {};
    if (color === undefined) {
      return {
        appState: { ...appState, ...appStateUpdates },
        captureUpdate: CaptureUpdateAction.EVENTUALLY,
      };
    }
    const elementsMap = getSceneElementsMap(elements, app);
    if (hasOnlyLockedSelection(elements, appState, elementsMap, false, app)) {
      return false;
    }
    const rawSelectedElements = getSceneSelectedElements(
      elements,
      appState,
      app,
      false,
    );
    const target = resolveColorTarget(appState, elements, "backgroundColor", {
      elementsMap,
      selectedElements: rawSelectedElements,
    });

    let nextElements;

    const selectedElements = rawSelectedElements.filter(
      (el) => !isElementEffectivelyLocked(el, elementsMap),
    );
    const shouldEnablePolygon =
      !isTransparent(color) &&
      // `every` is vacuously true with nothing selected (editing text)
      selectedElements.length > 0 &&
      selectedElements.every(
        (el) => isLineElement(el) && canBecomePolygon(el.points),
      );

    if (shouldEnablePolygon) {
      const selectedElementsMap = arrayToMap(selectedElements);
      nextElements = elements.map((el) => {
        if (selectedElementsMap.has(el.id) && isLineElement(el)) {
          return newElementWith(el, {
            backgroundColor: color,
            ...toggleLinePolygonState(el, true),
          });
        }
        return el;
      });
    } else {
      nextElements = changeProperty(
        elements,
        appState,
        (el) =>
          // a note's label passes the pick on to the note (below)
          getColorTargetElement(el, "backgroundColor", elementsMap) === el
            ? newElementWith(
                el,
                getColorUpdate(el, "backgroundColor", color, elementsMap),
              )
            : el,
        false,
        elementsMap,
        app.scene,
      );
      // editing a note's label (no selection): the label has no fill, the
      // pick colors the note — text and background in one editing pass
      const editingText =
        appState.editingTextElement &&
        elementsMap.get(appState.editingTextElement.id);
      const editingTarget =
        editingText &&
        getColorTargetElement(editingText, "backgroundColor", elementsMap);
      if (
        editingTarget &&
        editingText &&
        editingTarget !== editingText &&
        !isElementEffectivelyLocked(editingTarget, elementsMap) &&
        !isElementEffectivelyLocked(editingText, elementsMap)
      ) {
        // `changeProperty` already returned a freshly allocated `nextElements`
        // array, so update `editingTarget` sparsely without cloning 10k entries again.
        const isLiveUniqueScene =
          elements === app.scene.getElementsIncludingDeleted() &&
          elements.length === app.scene.getElementsMapIncludingDeleted().size;
        if (isLiveUniqueScene) {
          const targetIdx = app.scene.getElementIndex(editingTarget.id);
          if (
            targetIdx !== -1 &&
            nextElements[targetIdx]?.id === editingTarget.id
          ) {
            const el = nextElements[targetIdx];
            nextElements[targetIdx] = newElementWith(
              el,
              getColorUpdate(el, "backgroundColor", color, elementsMap),
            );
          }
        } else {
          for (let i = 0; i < nextElements.length; i++) {
            const el = nextElements[i];
            if (el.id === editingTarget.id) {
              nextElements[i] = newElementWith(
                el,
                getColorUpdate(el, "backgroundColor", color, elementsMap),
              );
            }
          }
        }
      }
    }

    return {
      elements: nextElements,
      appState: {
        ...appState,
        ...appStateUpdates,
        ...getColorTargetAppStateUpdates(target, color),
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  PanelComponent: ({ elements, appState, updateData, app }) => {
    const { stylesPanelMode } = getStylesPanelInfo(app);
    const isSceneElements =
      elements === app.scene.getElementsIncludingDeleted();
    const target = resolveColorTarget(
      appState,
      elements,
      "backgroundColor",
      isSceneElements
        ? {
            elementsMap: app.scene.getElementsMapIncludingDeleted(),
            selectedElements: app.scene.getSelectedElements({
              selectedElementIds: appState.selectedElementIds,
              includeBoundTextElement: false,
            }),
          }
        : undefined,
    );
    // while editing a note's label the picker shows and sets the note's fill
    const elementsMap = app.scene.getNonDeletedElementsMap();

    return (
      <>
        {stylesPanelMode === "full" && (
          <h3 aria-hidden="true">{t("labels.background")}</h3>
        )}
        <ColorPicker
          topPicks={target.topPicks}
          palette={target.palette}
          customizableTopPicks={target.customizableTopPicks}
          excludedColors={target.excludedColors}
          type="elementBackground"
          label={t("labels.background")}
          color={getFormValue(
            elements,
            app,
            (element) =>
              getColorTargetElement(element, "backgroundColor", elementsMap)
                .backgroundColor,
            true,
            (hasSelection) => (!hasSelection ? target.currentValue : null),
          )}
          onChange={(color) => updateData({ color })}
          elements={elements}
          appState={appState}
          updateData={updateData}
        />
      </>
    );
  },
});

export const actionChangeBucketFillBackgroundColor = register<
  Pick<AppState, "currentItemBackgroundColor">
>({
  name: "changeBucketFillBackgroundColor",
  label: "labels.changeBackground",
  trackEvent: false,
  // the bucket fill tool has no element to mutate; it shares
  // `currentItemBackgroundColor` but hides `transparent` (an invisible fill
  // would be a no-op) and shows the effective fallback color instead
  perform: (elements, appState, value) => {
    if (appState.viewModeEnabled) {
      return false;
    }

    return {
      appState: {
        ...appState,
        ...value,
      },
      captureUpdate: CaptureUpdateAction.EVENTUALLY,
    };
  },
  PanelComponent: ({ elements, appState, updateData, app }) => {
    const { stylesPanelMode } = getStylesPanelInfo(app);

    return (
      <>
        {stylesPanelMode === "full" && (
          <h3 aria-hidden="true">{t("labels.background")}</h3>
        )}
        <ColorPicker
          topPicks={BUCKET_FILL_BACKGROUND_PICKS}
          palette={DEFAULT_ELEMENT_BACKGROUND_COLOR_PALETTE}
          // hidden rather than removed from the palette so the remaining
          // colors keep their usual hotkeys (w for white etc.)
          excludedColors={[COLOR_PALETTE.transparent]}
          // customized independently of the background picker's picks even
          // though both drive `currentItemBackgroundColor` — the bucket
          // strip's defaults and use case differ (no transparent)
          customizableTopPicks="bucketFill"
          type="elementBackground"
          label={t("labels.background")}
          color={app.bucketFill.getBucketFillBackgroundColor(
            appState.currentItemBackgroundColor,
          )}
          onChange={(color) =>
            updateData({ currentItemBackgroundColor: color })
          }
          elements={elements}
          appState={appState}
          updateData={updateData}
        />
      </>
    );
  },
});

export const actionChangeFillStyle = register<ExcalidrawElement["fillStyle"]>({
  name: "changeFillStyle",
  label: "labels.fill",
  trackEvent: false,
  perform: (elements, appState, value, app) => {
    if (appState.viewModeEnabled) {
      return false;
    }
    const elementsMap = getSceneElementsMap(elements, app);
    if (hasOnlyLockedSelection(elements, appState, elementsMap, false, app)) {
      return false;
    }

    trackEvent(
      "element",
      "changeFillStyle",
      `${value} (${
        app.editorInterface.formFactor === "phone" ? "mobile" : "desktop"
      })`,
    );
    return {
      elements: changeProperty(
        elements,
        appState,
        (el) =>
          hasFillStyle(el.type) ? newElementWith(el, { fillStyle: value }) : el,
        false,
        elementsMap,
      ),
      appState: { ...appState, currentItemFillStyle: value },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  PanelComponent: ({ elements, appState, updateData, app }) => {
    const elementsMap = app.scene.getNonDeletedElementsMap();
    const rawSelectedElements =
      elements === app.scene.getElementsIncludingDeleted()
        ? app.scene.getSelectedElements(appState)
        : getSelectedElements(elements, appState);
    const unlockedSelectedElements = rawSelectedElements.filter(
      (element) => !isElementEffectivelyLocked(element, elementsMap),
    );
    const selectedElements = unlockedSelectedElements.length
      ? unlockedSelectedElements
      : rawSelectedElements;
    const selectedFillStyleElements = selectedElements.filter((element) =>
      hasFillStyle(element.type),
    );
    const allElementsZigZag =
      selectedFillStyleElements.length > 0 &&
      selectedFillStyleElements.every((el) => el.fillStyle === "zigzag");

    return (
      <fieldset>
        <legend>{t("labels.fill")}</legend>
        <div className="buttonList">
          <RadioSelection
            type="button"
            options={[
              {
                value: "hachure",
                text: `${
                  allElementsZigZag ? t("labels.zigzag") : t("labels.hachure")
                } (${getShortcutKey("Alt-Click")})`,
                icon: allElementsZigZag ? FillZigZagIcon : FillHachureIcon,
                active: allElementsZigZag ? true : undefined,
                testId: `fill-hachure`,
              },
              {
                value: "cross-hatch",
                text: t("labels.crossHatch"),
                icon: FillCrossHatchIcon,
                testId: `fill-cross-hatch`,
              },
              {
                value: "solid",
                text: t("labels.solid"),
                icon: FillSolidIcon,
                testId: `fill-solid`,
              },
            ]}
            value={getFormValue(
              elements,
              app,
              (element) => element.fillStyle,
              (element) => hasFillStyle(element.type),
              (hasSelection) =>
                hasSelection ? null : appState.currentItemFillStyle,
            )}
            onClick={(value, event) => {
              const nextValue =
                event.altKey &&
                value === "hachure" &&
                selectedFillStyleElements.every(
                  (el) => el.fillStyle === "hachure",
                )
                  ? "zigzag"
                  : value;

              updateData(nextValue);
            }}
          />
        </div>
      </fieldset>
    );
  },
});

const getStrokeWidthKeyForElement = (
  element: ExcalidrawElement,
): StrokeWidthKey | null => {
  return (
    STROKE_WIDTH_KEYS.find(
      (key) => getStrokeWidthByKey(element.type, key) === element.strokeWidth,
    ) ?? null
  );
};

const getStrokeWidthForElement = (
  element: ExcalidrawElement,
  strokeWidthKey: StrokeWidthKey,
): ExcalidrawElement["strokeWidth"] => {
  return getStrokeWidthByKey(element.type, strokeWidthKey);
};

export const actionChangeStrokeWidth = register<StrokeWidthKey>({
  name: "changeStrokeWidth",
  label: "labels.strokeWidth",
  trackEvent: false,
  perform: (elements, appState, value, app) => {
    if (appState.viewModeEnabled) {
      return false;
    }
    const elementsMap = getSceneElementsMap(elements, app);
    if (hasOnlyLockedSelection(elements, appState, elementsMap, false, app)) {
      return false;
    }

    invariant(value, "actionChangeStrokeWidth: value must be defined");

    const scene =
      elements === app.scene.getElementsIncludingDeleted()
        ? app.scene
        : undefined;
    let candidateBindableIds: Set<ExcalidrawElement["id"]> | null = null;
    const nextElements = changeProperty(
      elements,
      appState,
      (el) => {
        const nextElement = newElementWith(el, {
          strokeWidth: getStrokeWidthForElement(el, value),
        });
        if (
          nextElement !== el &&
          isBindableElement(nextElement) &&
          nextElement.boundElements?.some((b) => b.type === "arrow")
        ) {
          (candidateBindableIds ??= new Set()).add(nextElement.id);
        }
        return nextElement;
      },
      false,
      elementsMap,
      scene,
    );
    routeBoundArrowsForChangedBindables(
      elementsMap,
      nextElements,
      candidateBindableIds,
      app,
    );

    return {
      elements: nextElements,
      appState: { ...appState, currentItemStrokeWidthKey: value },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  PanelComponent: ({ elements, appState, updateData, app, data }) => (
    <fieldset>
      <legend>{t("labels.strokeWidth")}</legend>
      <div className="buttonList">
        <RadioSelection<StrokeWidthKey>
          group="stroke-width"
          options={[
            {
              value: "thin",
              text: t("labels.thin"),
              icon: StrokeWidthBaseIcon,
              testId: "strokeWidth-thin",
            },
            {
              value: "medium",
              text: t("labels.medium"),
              icon: StrokeWidthBoldIcon,
              testId: "strokeWidth-medium",
            },
            {
              value: "bold",
              text: t("labels.bold"),
              icon: StrokeWidthExtraBoldIcon,
              testId: "strokeWidth-bold",
            },
          ]}
          value={getFormValue(
            elements,
            app,
            getStrokeWidthKeyForElement,
            (element) => element.hasOwnProperty("strokeWidth"),
            (hasSelection) =>
              hasSelection ? null : appState.currentItemStrokeWidthKey,
          )}
          onChange={(value) => updateData(value)}
        />
      </div>
    </fieldset>
  ),
});

export const actionChangeSloppiness = register<ExcalidrawElement["roughness"]>({
  name: "changeSloppiness",
  label: "labels.sloppiness",
  trackEvent: false,
  perform: (elements, appState, value, app) => {
    if (appState.viewModeEnabled) {
      return false;
    }
    const elementsMap = getSceneElementsMap(elements, app);
    if (hasOnlyLockedSelection(elements, appState, elementsMap, false, app)) {
      return false;
    }

    return {
      elements: changeProperty(
        elements,
        appState,
        (el) =>
          newElementWith(el, {
            seed: randomInteger(),
            roughness: value,
          }),
        false,
        elementsMap,
      ),
      appState: { ...appState, currentItemRoughness: value },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  PanelComponent: ({ elements, appState, updateData, app, data }) => (
    <fieldset>
      <legend>{t("labels.sloppiness")}</legend>
      <div className="buttonList">
        <RadioSelection
          group="sloppiness"
          options={[
            {
              value: 0,
              text: t("labels.architect"),
              icon: SloppinessArchitectIcon,
            },
            {
              value: 1,
              text: t("labels.artist"),
              icon: SloppinessArtistIcon,
            },
            {
              value: 2,
              text: t("labels.cartoonist"),
              icon: SloppinessCartoonistIcon,
            },
          ]}
          value={getFormValue(
            elements,
            app,
            (element) => element.roughness,
            (element) => element.hasOwnProperty("roughness"),
            (hasSelection) =>
              hasSelection ? null : appState.currentItemRoughness,
          )}
          onChange={(value) => updateData(value)}
        />
      </div>
    </fieldset>
  ),
});

export const actionChangeFreedrawMode = register<StrokeVariability>({
  name: "changeFreedrawMode",
  label: "labels.pressure",
  trackEvent: false,
  perform: (elements, appState, value, app) => {
    if (appState.viewModeEnabled) {
      return false;
    }
    const elementsMap = getSceneElementsMap(elements, app);
    if (hasOnlyLockedSelection(elements, appState, elementsMap, false, app)) {
      return false;
    }

    const variability = value || "constant";

    return {
      elements: changeProperty(
        elements,
        appState,
        (el) => {
          if (el.type !== "freedraw") {
            return el;
          }
          return newElementWith(el, {
            strokeOptions: {
              ...el.strokeOptions,
              variability,
            },
          }) as ExcalidrawElement;
        },
        false,
        elementsMap,
      ),
      appState: { ...appState, currentItemStrokeVariability: variability },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  PanelComponent: ({ elements, appState, updateData, app, data }) => {
    const strokeVariability =
      getFormValue(
        elements,
        app,
        (element) =>
          (element as ExcalidrawFreeDrawElement).strokeOptions?.variability,
        (element) => element.type === "freedraw",
        (hasSelection) =>
          hasSelection ? null : appState.currentItemStrokeVariability,
      ) ?? appState.currentItemStrokeVariability;

    // in the compact UI the pressure setting is rendered as a single button
    // that cycles between the two variability modes on click
    if (data?.cycle) {
      const isVariable = strokeVariability === "variable";
      return (
        <IconButton
          type="button"
          icon={
            isVariable
              ? strokeVariabilityVariableIcon
              : strokeVariabilityConstantIcon
          }
          title={t("labels.pressure")}
          aria-label={t("labels.pressure")}
          onClick={() => updateData(isVariable ? "constant" : "variable")}
        />
      );
    }

    return (
      <fieldset>
        <legend>{t("labels.pressure")}</legend>
        <div className="buttonList">
          <RadioSelection<StrokeVariability>
            group="strokeOptions.variability"
            options={[
              {
                value: "constant",
                text: t("labels.pressure_constant"),
                icon: strokeVariabilityConstantIcon,
              },
              {
                value: "variable",
                text: t("labels.pressure_variable"),
                icon: strokeVariabilityVariableIcon,
              },
            ]}
            value={strokeVariability}
            onChange={(value) => updateData(value)}
          />
        </div>
      </fieldset>
    );
  },
});

export const actionChangeStrokeStyle = register<
  ExcalidrawElement["strokeStyle"]
>({
  name: "changeStrokeStyle",
  label: "labels.strokeStyle",
  trackEvent: false,
  perform: (elements, appState, value, app) => {
    if (appState.viewModeEnabled) {
      return false;
    }
    const elementsMap = getSceneElementsMap(elements, app);
    if (hasOnlyLockedSelection(elements, appState, elementsMap, false, app)) {
      return false;
    }

    return {
      elements: changeProperty(
        elements,
        appState,
        (el) =>
          newElementWith(el, {
            strokeStyle: value,
          }),
        false,
        elementsMap,
      ),
      appState: { ...appState, currentItemStrokeStyle: value },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  PanelComponent: ({ elements, appState, updateData, app, data }) => (
    <fieldset>
      <legend>{t("labels.strokeStyle")}</legend>
      <div className="buttonList">
        <RadioSelection
          group="strokeStyle"
          options={[
            {
              value: "solid",
              text: t("labels.strokeStyle_solid"),
              icon: StrokeWidthBaseIcon,
            },
            {
              value: "dashed",
              text: t("labels.strokeStyle_dashed"),
              icon: StrokeStyleDashedIcon,
            },
            {
              value: "dotted",
              text: t("labels.strokeStyle_dotted"),
              icon: StrokeStyleDottedIcon,
            },
          ]}
          value={getFormValue(
            elements,
            app,
            (element) => element.strokeStyle,
            (element) => element.hasOwnProperty("strokeStyle"),
            (hasSelection) =>
              hasSelection ? null : appState.currentItemStrokeStyle,
          )}
          onChange={(value) => updateData(value)}
        />
      </div>
    </fieldset>
  ),
});

export const actionChangeOpacity = register<ExcalidrawElement["opacity"]>({
  name: "changeOpacity",
  label: "labels.opacity",
  trackEvent: false,
  perform: (elements, appState, value, app) => {
    if (appState.viewModeEnabled) {
      return false;
    }
    const elementsMap = getSceneElementsMap(elements, app);
    if (hasOnlyLockedSelection(elements, appState, elementsMap, true, app)) {
      return false;
    }

    return {
      elements: changeProperty(
        elements,
        appState,
        (el) =>
          newElementWith(el, {
            opacity: value,
          }),
        true,
        elementsMap,
      ),
      appState: { ...appState, currentItemOpacity: value },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  PanelComponent: ({ elements, appState, app, updateData }) => {
    const opacity = getFormValue(
      elements,
      app,
      (element) => element.opacity,
      true,
      (hasSelection) => (hasSelection ? null : appState.currentItemOpacity),
    );

    return (
      <Range
        label={t("labels.opacity")}
        value={opacity ?? appState.currentItemOpacity}
        hasCommonValue={opacity !== null}
        onChange={updateData}
        min={0}
        max={100}
        step={10}
        testId="opacity"
      />
    );
  },
});

export const actionChangeFontSize = register<ExcalidrawTextElement["fontSize"]>(
  {
    name: "changeFontSize",
    label: "labels.fontSize",
    trackEvent: false,
    perform: (elements, appState, value, app) => {
      return changeFontSize(
        elements,
        appState,
        app,
        () => {
          invariant(value, "actionChangeFontSize: Expected a font size value");
          return value;
        },
        value,
      );
    },
    PanelComponent: ({ elements, appState, updateData, app, data }) => {
      const { isCompact } = getStylesPanelInfo(app);

      return (
        <fieldset>
          <legend>{t("labels.fontSize")}</legend>
          <div className="buttonList">
            <RadioSelection
              group="font-size"
              options={[
                {
                  value: FONT_SIZES.sm,
                  text: t("labels.small"),
                  icon: FontSizeSmallIcon,
                  testId: "fontSize-small",
                },
                {
                  value: FONT_SIZES.md,
                  text: t("labels.medium"),
                  icon: FontSizeMediumIcon,
                  testId: "fontSize-medium",
                },
                {
                  value: FONT_SIZES.lg,
                  text: t("labels.large"),
                  icon: FontSizeLargeIcon,
                  testId: "fontSize-large",
                },
                {
                  value: FONT_SIZES.xl,
                  text: t("labels.veryLarge"),
                  icon: FontSizeExtraLargeIcon,
                  testId: "fontSize-veryLarge",
                },
              ]}
              value={getFormValue(
                elements,
                app,
                (element) => {
                  const elementsMap = app.scene.getNonDeletedElementsMap();
                  if (isTextElement(element)) {
                    return getBaseFontSize(element, elementsMap);
                  }
                  const boundTextElement = getBoundTextElement(
                    element,
                    elementsMap,
                  );
                  if (boundTextElement) {
                    return getBaseFontSize(boundTextElement, elementsMap);
                  }
                  return null;
                },
                (element) =>
                  isTextElement(element) ||
                  getBoundTextElement(
                    element,
                    app.scene.getNonDeletedElementsMap(),
                  ) !== null,
                (hasSelection) =>
                  hasSelection
                    ? null
                    : appState.currentItemFontSize || DEFAULT_FONT_SIZE,
              )}
              onChange={(value) => {
                withCaretPositionPreservation(
                  () => updateData(value),
                  isCompact,
                  !!appState.editingTextElement,
                  data?.onPreventClose,
                );
              }}
            />
          </div>
        </fieldset>
      );
    },
  },
);

export const actionDecreaseFontSize = register({
  name: "decreaseFontSize",
  label: "labels.decreaseFontSize",
  icon: fontSizeIcon,
  trackEvent: false,
  perform: (elements, appState, value, app) => {
    return changeFontSize(elements, appState, app, (element) =>
      Math.round(
        // get previous value before relative increase (doesn't work fully
        // due to rounding and float precision issues)
        (1 / (1 + FONT_SIZE_RELATIVE_INCREASE_STEP)) *
          getBaseFontSize(element, app.scene.getNonDeletedElementsMap()),
      ),
    );
  },
  keyTest: (event) => {
    return (
      event[KEYS.CTRL_OR_CMD] &&
      event.shiftKey &&
      // KEYS.COMMA needed for MacOS
      (event.key === KEYS.CHEVRON_LEFT || event.key === KEYS.COMMA)
    );
  },
});

export const actionIncreaseFontSize = register({
  name: "increaseFontSize",
  label: "labels.increaseFontSize",
  icon: fontSizeIcon,
  trackEvent: false,
  perform: (elements, appState, value, app) => {
    return changeFontSize(elements, appState, app, (element) =>
      Math.round(
        getBaseFontSize(element, app.scene.getNonDeletedElementsMap()) *
          (1 + FONT_SIZE_RELATIVE_INCREASE_STEP),
      ),
    );
  },
  keyTest: (event) => {
    return (
      event[KEYS.CTRL_OR_CMD] &&
      event.shiftKey &&
      // KEYS.PERIOD needed for MacOS
      (event.key === KEYS.CHEVRON_RIGHT || event.key === KEYS.PERIOD)
    );
  },
});

type ChangeFontFamilyData = Partial<
  Pick<
    AppState,
    | "openPopup"
    | "currentItemFontFamily"
    | "currentHoveredFontFamily"
    | "fontTopPicks"
  >
> & {
  /** cache of selected & editing elements populated on opened popup */
  cachedElements?: ElementsMap;
  /** flag to reset all elements to their cached versions  */
  resetAll?: true;
  /** flag to reset all containers to their cached versions */
  resetContainers?: true;
};

const restoreCachedElementProps = (
  element: NonDeletedExcalidrawElement,
  cachedElement: ExcalidrawElement,
): NonDeletedExcalidrawElement => {
  const {
    id: _id,
    version: _version,
    versionNonce: _versionNonce,
    updated: _updated,
    created: _created,
    index: _index,
    boundElements: _boundElements,
    isDeleted: _isDeleted,
    frameId: _frameId,
    groupIds: _groupIds,
    locked: _locked,
    link: _link,
    customData: _customData,
    ...restorableProps
  } = cachedElement;
  const restored = newElementWith(
    element,
    restorableProps as ElementUpdate<NonDeletedExcalidrawElement>,
  );
  return isStickyNoteElement(restored)
    ? normalizeStickyNote(restored)
    : restored;
};

export const actionChangeFontFamily = register<ChangeFontFamilyData>({
  name: "changeFontFamily",
  label: "labels.fontFamily",
  trackEvent: false,
  perform: (elements, appState, value, app) => {
    if (appState.viewModeEnabled) {
      return false;
    }

    const { cachedElements, resetAll, resetContainers, ...nextAppState } =
      value ?? {};
    const prevElementsMap = getSceneElementsMap(elements, app);

    if (resetAll) {
      const candidateBindableIds = new Set<ExcalidrawElement["id"]>();
      const nextElements = elements.map((element) => {
        const cachedElement = cachedElements?.get(element.id);
        if (
          cachedElement &&
          isNonDeletedElement(element) &&
          !isElementOrBoundTextLocked(element, prevElementsMap)
        ) {
          const normalized = restoreCachedElementProps(element, cachedElement);
          candidateBindableIds.add(normalized.id);
          return normalized;
        }

        return element;
      });

      if (candidateBindableIds.size > 0) {
        routeBoundArrowsForChangedBindables(
          prevElementsMap,
          nextElements,
          candidateBindableIds,
          app,
        );
      } else if (
        nextAppState.openPopup === undefined &&
        appState.openPopup !== "fontFamily" &&
        appState.currentHoveredFontFamily == null
      ) {
        return false;
      }

      return {
        elements: nextElements,
        appState: {
          ...appState,
          ...nextAppState,
        },
        captureUpdate: CaptureUpdateAction.NEVER,
      };
    }

    invariant(value, "actionChangeFontFamily: value must be defined");

    const { currentItemFontFamily, currentHoveredFontFamily } = value;

    if (
      (currentItemFontFamily || currentHoveredFontFamily) &&
      hasOnlyLockedTextSelection(elements, appState, prevElementsMap, app)
    ) {
      return false;
    }

    let nextCaptureUpdateAction: CaptureUpdateActionType =
      CaptureUpdateAction.EVENTUALLY;
    let nextFontFamily: FontFamilyValues | undefined;
    let skipOnHoverRender = false;

    if (currentItemFontFamily) {
      nextFontFamily = currentItemFontFamily;
      nextCaptureUpdateAction = CaptureUpdateAction.IMMEDIATELY;
    } else if (currentHoveredFontFamily) {
      nextFontFamily = currentHoveredFontFamily;
      nextCaptureUpdateAction = CaptureUpdateAction.EVENTUALLY;

      const selectedTextElements = getSceneSelectedElements(
        elements,
        appState,
        app,
        true,
      ).filter((element) => isTextElement(element));

      // skip on hover re-render for more than 200 text elements or for text element with more than 5000 chars combined
      if (selectedTextElements.length > 200) {
        skipOnHoverRender = true;
      } else {
        let i = 0;
        let textLengthAccumulator = 0;

        while (
          i < selectedTextElements.length &&
          textLengthAccumulator < 5000
        ) {
          const textElement = selectedTextElements[i] as ExcalidrawTextElement;
          textLengthAccumulator += textElement?.originalText.length || 0;
          i++;
        }

        if (textLengthAccumulator > 5000) {
          skipOnHoverRender = true;
        }
      }
    }

    const result = {
      appState: {
        ...appState,
        ...nextAppState,
      },
      captureUpdate: nextCaptureUpdateAction,
    };

    if (nextFontFamily && !skipOnHoverRender) {
      const changedTextIds = new Set<ExcalidrawElement["id"]>();
      const elementContainerMapping = new Map<
        ExcalidrawTextElement,
        NonDeletedExcalidrawElement | null
      >();
      const uniqueChars = new Set<string>();
      let skipFontFaceCheck = false;

      const fontsCache = Array.from(Fonts.loadedFontsCache.values());
      const fontFamily = Object.entries(FONT_FAMILY).find(
        ([_, value]) => value === nextFontFamily,
      )?.[0];

      // skip `document.font.check` check on hover, if at least one font family has loaded as it's super slow (could result in slightly different bbox, which is fine)
      if (
        currentHoveredFontFamily &&
        fontFamily &&
        fontsCache.some((sig) => sig.startsWith(fontFamily))
      ) {
        skipFontFaceCheck = true;
      }

      // following causes re-render so make sure we changed the family
      // otherwise it could cause unexpected issues, such as preventing opening the popover when in wysiwyg
      const nextElements = changeProperty(
        elements,
        appState,
        (oldElement) => {
          if (
            isTextElement(oldElement) &&
            (oldElement.fontFamily !== nextFontFamily || currentItemFontFamily) // force update on selection
          ) {
            const newElement: ExcalidrawTextElement = newElementWith(
              oldElement,
              {
                fontFamily: nextFontFamily,
                lineHeight: getLineHeight(nextFontFamily!),
              },
            );

            if (!skipFontFaceCheck) {
              for (const char of Array.from(newElement.originalText)) {
                uniqueChars.add(char);
              }
            }

            changedTextIds.add(newElement.id);

            return newElement;
          }

          return oldElement;
        },
        true,
        prevElementsMap,
        app.scene,
      );

      const nextNonDeletedElementsMap = new Map<
        ExcalidrawElement["id"],
        NonDeletedExcalidrawElement
      >();
      const candidateBindableIds = new Set<ExcalidrawElement["id"]>();

      if (changedTextIds.size > 0) {
        let needsFullSceneMaps = false;
        const targetIds = new Set<ExcalidrawElement["id"]>();
        for (const textId of changedTextIds) {
          targetIds.add(textId);
          const oldEl = prevElementsMap.get(textId);
          if (oldEl && isTextElement(oldEl) && oldEl.containerId !== null) {
            targetIds.add(oldEl.containerId);
            const oldContainer = prevElementsMap.get(oldEl.containerId);
            if (oldContainer && isArrowElement(oldContainer)) {
              needsFullSceneMaps = true;
            }
          }
        }

        const nextIndexById = new Map<ExcalidrawElement["id"], number>();
        const isLiveUniqueScene =
          elements === app.scene.getElementsIncludingDeleted() &&
          elements.length === app.scene.getElementsMapIncludingDeleted().size;
        if (needsFullSceneMaps) {
          for (let i = 0; i < nextElements.length; i++) {
            const el = nextElements[i];
            nextIndexById.set(el.id, i);
            if (isNonDeletedElement(el)) {
              nextNonDeletedElementsMap.set(el.id, el);
            }
          }
        } else if (isLiveUniqueScene) {
          for (const id of targetIds) {
            const idx = app.scene.getElementIndex(id);
            if (idx !== -1) {
              const el = nextElements[idx];
              nextIndexById.set(id, idx);
              if (isNonDeletedElement(el)) {
                nextNonDeletedElementsMap.set(id, el);
              }
            }
          }
        } else {
          for (let i = 0; i < nextElements.length; i++) {
            const el = nextElements[i];
            if (targetIds.has(el.id)) {
              nextIndexById.set(el.id, i);
              if (isNonDeletedElement(el)) {
                nextNonDeletedElementsMap.set(el.id, el);
              }
            }
          }
        }

        for (const textId of changedTextIds) {
          const textIdx = nextIndexById.get(textId);
          if (textIdx === undefined) {
            continue;
          }
          const existingText = nextElements[textIdx];
          if (
            !isTextElement(existingText) ||
            !isNonDeletedElement(existingText)
          ) {
            continue;
          }
          let textElement = existingText;
          if (existingText === prevElementsMap.get(existingText.id)) {
            const clonedText = { ...existingText };
            nextElements[textIdx] = clonedText;
            nextNonDeletedElementsMap.set(clonedText.id, clonedText);
            textElement = clonedText;
          }

          let container: NonDeletedExcalidrawElement | null = null;
          if (textElement.containerId) {
            const containerIdx = nextIndexById.get(textElement.containerId);
            if (containerIdx !== undefined) {
              const existingContainer = nextElements[containerIdx];
              if (
                isNonDeletedElement(existingContainer) &&
                !isElementEffectivelyLocked(existingContainer, prevElementsMap)
              ) {
                const cachedContainer = resetContainers
                  ? cachedElements?.get(existingContainer.id)
                  : undefined;
                let resolvedContainer: NonDeletedExcalidrawElement =
                  existingContainer;
                if (cachedContainer) {
                  let resetContainer = restoreCachedElementProps(
                    existingContainer,
                    cachedContainer,
                  );
                  if (
                    resetContainer === prevElementsMap.get(resetContainer.id)
                  ) {
                    resetContainer = { ...resetContainer };
                  }
                  nextElements[containerIdx] = resetContainer;
                  nextNonDeletedElementsMap.set(
                    resetContainer.id,
                    resetContainer,
                  );
                  resolvedContainer = resetContainer;
                } else if (
                  existingContainer ===
                  prevElementsMap.get(existingContainer.id)
                ) {
                  const clonedContainer = { ...existingContainer };
                  nextElements[containerIdx] = clonedContainer;
                  nextNonDeletedElementsMap.set(
                    clonedContainer.id,
                    clonedContainer,
                  );
                  resolvedContainer = clonedContainer;
                }
                container = resolvedContainer;
              }
            }
          }

          elementContainerMapping.set(textElement, container);
          const bindableTarget = container ?? textElement;
          if (
            bindableTarget.boundElements &&
            bindableTarget.boundElements.length > 0 &&
            bindableTarget.boundElements.some((b) => b.type === "arrow")
          ) {
            candidateBindableIds.add(bindableTarget.id);
          }
        }
      }

      // size is irrelevant, but necessary
      const fontString = `10px ${getFontFamilyString({
        fontFamily: nextFontFamily,
      })}`;
      const chars = Array.from(uniqueChars.values()).join();
      const ownerDocument = app.ownerDocument;

      if (skipFontFaceCheck || ownerDocument.fonts.check(fontString, chars)) {
        // we either skip the check (have at least one font face loaded) or do the check and find out all the font faces have loaded
        for (const [element, container] of elementContainerMapping) {
          // trigger synchronous redraw
          if (container && isStickyNoteElement(container)) {
            updateStickyNoteLayout(container, app.scene, {
              text: element,
              bindings: false,
              renderEnvironment: app.renderEnvironment,
              informMutation: false,
            });
          } else {
            redrawTextBoundingBox(
              element,
              container,
              app.scene,
              app.renderEnvironment,
              {
                informMutation: false,
                elementsMap: nextNonDeletedElementsMap,
              },
            );
          }
        }

        routeBoundArrowsForChangedBindables(
          prevElementsMap,
          nextElements,
          candidateBindableIds,
          app,
          changedTextIds,
        );
      } else {
        // If `resetContainers` restored any container size before fonts finish
        // loading, keep bound arrows synced immediately too.
        if (resetContainers) {
          routeBoundArrowsForChangedBindables(
            prevElementsMap,
            nextElements,
            candidateBindableIds,
            app,
          );
        }

        // otherwise try to load all font faces for the given chars and redraw elements once our font faces loaded
        ownerDocument.fonts.load(fontString, chars).then((fontFaces) => {
          if (app.state.viewModeEnabled) {
            return;
          }
          const latestElementsMap = app.scene.getNonDeletedElementsMap();
          const updatedArrowIds = new Set<ExcalidrawElement["id"]>();
          const resizedBindables: NonDeletedExcalidrawElement[] = [];
          let didMutate = false;

          for (const [element] of elementContainerMapping) {
            // use latest element state to ensure we don't have closure over an old instance in order to avoid possible race conditions (i.e. font faces load out-of-order while rapidly switching fonts)
            const latestElement = app.scene.getElement(element.id);
            if (
              !latestElement ||
              !isTextElement(latestElement) ||
              !isNonDeletedElement(latestElement) ||
              latestElement.fontFamily !== nextFontFamily ||
              isElementEffectivelyLocked(latestElement, latestElementsMap)
            ) {
              continue;
            }
            const latestContainer = latestElement.containerId
              ? app.scene.getElement(latestElement.containerId)
              : null;
            if (
              latestContainer &&
              (!isNonDeletedElement(latestContainer) ||
                isElementEffectivelyLocked(latestContainer, latestElementsMap))
            ) {
              continue;
            }

            const prevTarget = latestContainer ?? latestElement;
            const prevX = prevTarget.x;
            const prevY = prevTarget.y;
            const prevWidth = prevTarget.width;
            const prevHeight = prevTarget.height;
            const prevTextVersion = latestElement.version;
            const prevContainerVersion = latestContainer?.version;

            // trigger async redraw
            if (latestContainer && isStickyNoteElement(latestContainer)) {
              updateStickyNoteLayout(latestContainer, app.scene, {
                text: latestElement,
                bindings: false,
                renderEnvironment: app.renderEnvironment,
                informMutation: false,
              });
            } else {
              redrawTextBoundingBox(
                latestElement,
                latestContainer,
                app.scene,
                app.renderEnvironment,
                { informMutation: false },
              );
            }

            if (
              latestElement.version !== prevTextVersion ||
              (latestContainer &&
                latestContainer.version !== prevContainerVersion)
            ) {
              didMutate = true;
            }

            if (
              isBindableElement(prevTarget) &&
              (prevTarget.x !== prevX ||
                prevTarget.y !== prevY ||
                prevTarget.width !== prevWidth ||
                prevTarget.height !== prevHeight)
            ) {
              resizedBindables.push(prevTarget);
            }
          }

          for (const bindable of resizedBindables) {
            if (
              updateBoundElements(bindable, app.scene, {
                updatedArrowIds,
                renderEnvironment: app.renderEnvironment,
                informMutation: false,
              })
            ) {
              didMutate = true;
            }
          }

          // trigger update once we've mutated all the elements, which also updates our cache
          const prevSceneNonce = app.scene.getSceneNonce();
          app.fonts.onLoaded(fontFaces);
          if (didMutate && app.scene.getSceneNonce() === prevSceneNonce) {
            app.scene.triggerUpdate();
          }
        });
      }

      Object.assign(result, {
        elements: nextElements,
      });
    }

    return result;
  },
  PanelComponent: ({ elements, appState, app, updateData }) => {
    const cachedElementsRef = useRef<ElementsMap>(new Map());
    const prevSelectedFontFamilyRef = useRef<number | null>(null);
    // relying on state batching as multiple `FontPicker` handlers could be called in rapid succession and we want to combine them
    const [batchedData, setBatchedData] = useState<ChangeFontFamilyData>({});
    const isUnmounted = useRef(true);
    const { stylesPanelMode, isCompact } = getStylesPanelInfo(app);

    const selectedFontFamily = useMemo(() => {
      const getFontFamily = (
        elementsArray: readonly ExcalidrawElement[],
        elementsMap: ElementsMap,
      ) =>
        getFormValue(
          elementsArray,
          app,
          (element) => {
            if (isTextElement(element)) {
              return element.fontFamily;
            }
            const boundTextElement = getBoundTextElement(element, elementsMap);
            if (boundTextElement) {
              return boundTextElement.fontFamily;
            }
            return null;
          },
          (element) =>
            isTextElement(element) ||
            getBoundTextElement(element, elementsMap) !== null,
          (hasSelection) =>
            hasSelection
              ? null
              : appState.currentItemFontFamily || DEFAULT_FONT_FAMILY,
        );

      // popup opened, use cached elements
      if (
        batchedData.openPopup === "fontFamily" &&
        appState.openPopup === "fontFamily"
      ) {
        return getFontFamily(
          Array.from(cachedElementsRef.current?.values() ?? []),
          cachedElementsRef.current,
        );
      }

      // popup closed, use all elements
      if (!batchedData.openPopup && appState.openPopup !== "fontFamily") {
        return getFontFamily(elements, app.scene.getNonDeletedElementsMap());
      }

      // popup props are not in sync, hence we are in the middle of an update, so keeping the previous value we've had
      return prevSelectedFontFamilyRef.current;
    }, [batchedData.openPopup, appState, elements, app]);

    useEffect(() => {
      prevSelectedFontFamilyRef.current = selectedFontFamily;
    }, [selectedFontFamily]);

    useEffect(() => {
      if (Object.keys(batchedData).length) {
        updateData(batchedData);
        // reset the data after we've used the data
        setBatchedData({});
      }
      // call update only on internal state changes
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [batchedData]);

    useEffect(() => {
      isUnmounted.current = false;

      return () => {
        isUnmounted.current = true;
      };
    }, []);

    return (
      <>
        {stylesPanelMode === "full" && (
          <legend>{t("labels.fontFamily")}</legend>
        )}
        <FontPicker
          isOpened={appState.openPopup === "fontFamily"}
          selectedFontFamily={selectedFontFamily}
          hoveredFontFamily={appState.currentHoveredFontFamily}
          topPicks={appState.fontTopPicks}
          compactMode={stylesPanelMode !== "full"}
          onTopPicksChange={(fontTopPicks) => updateData({ fontTopPicks })}
          onSelect={(fontFamily) => {
            withCaretPositionPreservation(
              () => {
                setBatchedData({
                  openPopup: null,
                  currentHoveredFontFamily: null,
                  currentItemFontFamily: fontFamily,
                });
                // defensive clear so immediate close won't abuse the cached elements
                cachedElementsRef.current.clear();
              },
              isCompact,
              !!appState.editingTextElement,
            );
          }}
          onHover={(fontFamily) => {
            setBatchedData({
              currentHoveredFontFamily: fontFamily,
              cachedElements: new Map(cachedElementsRef.current),
              resetContainers: true,
            });
          }}
          onLeave={() => {
            setBatchedData({
              currentHoveredFontFamily: null,
              cachedElements: new Map(cachedElementsRef.current),
              resetAll: true,
            });
          }}
          onPopupChange={(open) => {
            if (open) {
              // open, populate the cache from scratch
              cachedElementsRef.current.clear();

              const elementsMap = app.scene.getNonDeletedElementsMap();
              const { editingTextElement } = appState;

              // still check type to be safe
              if (editingTextElement?.type === "text") {
                // retrieve the latest version from the scene, as `editingTextElement` isn't mutated
                const latestEditingTextElement =
                  app.scene.getElement(editingTextElement.id) ||
                  editingTextElement;

                if (
                  !isElementEffectivelyLocked(
                    latestEditingTextElement,
                    elementsMap,
                  )
                ) {
                  // inside the wysiwyg editor
                  cachedElementsRef.current.set(
                    editingTextElement.id,
                    newElementWith(latestEditingTextElement, {}, true),
                  );

                  if (
                    isTextElement(latestEditingTextElement) &&
                    latestEditingTextElement.containerId
                  ) {
                    const container = app.scene.getContainerElement(
                      latestEditingTextElement,
                    );
                    if (
                      container &&
                      !isElementEffectivelyLocked(container, elementsMap)
                    ) {
                      cachedElementsRef.current.set(
                        container.id,
                        newElementWith(container, {}, true),
                      );
                    }
                  }
                }
              } else {
                const selectedElements = getSceneSelectedElements(
                  elements,
                  appState,
                  app,
                  true,
                );

                for (const element of selectedElements) {
                  if (isElementEffectivelyLocked(element, elementsMap)) {
                    continue;
                  }
                  cachedElementsRef.current.set(
                    element.id,
                    newElementWith(element, {}, true),
                  );
                  if (isTextElement(element) && element.containerId) {
                    const container = app.scene.getContainerElement(element);
                    if (
                      container &&
                      !isElementEffectivelyLocked(container, elementsMap) &&
                      !cachedElementsRef.current.has(container.id)
                    ) {
                      cachedElementsRef.current.set(
                        container.id,
                        newElementWith(container, {}, true),
                      );
                    }
                  }
                }
              }

              setBatchedData({
                ...batchedData,
                openPopup: "fontFamily",
              });
            } else {
              const fontFamilyData = {
                currentHoveredFontFamily: null,
                cachedElements: new Map(cachedElementsRef.current),
                resetAll: true,
              } as ChangeFontFamilyData;

              setBatchedData({
                ...fontFamilyData,
              });
              cachedElementsRef.current.clear();

              // Refocus text editor when font picker closes if we were editing text
              if (isCompact && appState.editingTextElement) {
                restoreCaretPosition(null, app.ownerDocument); // Just refocus without saved position
              }
            }
          }}
        />
      </>
    );
  },
});

const applyTextAlignmentProperty = (
  elements: readonly ExcalidrawElement[],
  appState: Readonly<AppState>,
  app: AppClassProperties,
  updateText: (oldElement: ExcalidrawTextElement) => ExcalidrawTextElement,
  precomputedElementsMap?: ElementsMap,
): ExcalidrawElement[] => {
  const prevElementsMap =
    precomputedElementsMap ?? getSceneElementsMap(elements, app);
  const changedTextIds = new Set<ExcalidrawElement["id"]>();
  const changedTexts: ExcalidrawTextElement[] = [];
  let hasContainerizedText = false;

  const nextElements = changeProperty(
    elements,
    appState,
    (oldElement) => {
      if (isTextElement(oldElement)) {
        changedTextIds.add(oldElement.id);
        const updated = updateText(oldElement);
        if (updated.containerId) {
          hasContainerizedText = true;
        }
        changedTexts.push(updated);
        return updated;
      }
      return oldElement;
    },
    true,
    prevElementsMap,
    app.scene,
  );

  if (!changedTextIds.size) {
    return nextElements;
  }

  const candidateBindableIds = new Set<ExcalidrawElement["id"]>();

  if (!hasContainerizedText) {
    const compactMap: ElementsMap = new Map();
    for (let i = 0; i < changedTexts.length; i++) {
      const t = changedTexts[i];
      if (isNonDeletedElement(t)) {
        compactMap.set(t.id, t);
      }
    }
    let needsCloneFixup = false;
    for (let i = 0; i < changedTexts.length; i++) {
      if (changedTexts[i] === prevElementsMap.get(changedTexts[i].id)) {
        needsCloneFixup = true;
        break;
      }
    }
    if (!needsCloneFixup) {
      for (let i = 0; i < changedTexts.length; i++) {
        const textElement = changedTexts[i];
        if (!isNonDeletedElement(textElement)) {
          continue;
        }
        redrawTextBoundingBox(
          textElement,
          null,
          app.scene,
          app.renderEnvironment,
          {
            informMutation: false,
            elementsMap: compactMap,
          },
        );
        candidateBindableIds.add(textElement.id);
      }

      routeBoundArrowsForChangedBindables(
        prevElementsMap,
        nextElements,
        candidateBindableIds,
        app,
        changedTextIds,
      );

      return nextElements;
    }
  }

  const nextIndexById = new Map<ExcalidrawElement["id"], number>();
  const nextNonDeletedElementsMap: ElementsMap = new Map();
  for (let i = 0; i < nextElements.length; i++) {
    const el = nextElements[i];
    nextIndexById.set(el.id, i);
    if (isNonDeletedElement(el)) {
      nextNonDeletedElementsMap.set(el.id, el);
    }
  }

  for (const textId of changedTextIds) {
    const textIdx = nextIndexById.get(textId);
    if (textIdx === undefined) {
      continue;
    }
    const existingText = nextElements[textIdx];
    if (!isTextElement(existingText) || !isNonDeletedElement(existingText)) {
      continue;
    }
    let textElement = existingText;
    if (existingText === prevElementsMap.get(existingText.id)) {
      const clonedText = { ...existingText };
      nextElements[textIdx] = clonedText;
      nextNonDeletedElementsMap.set(clonedText.id, clonedText);
      textElement = clonedText;
    }

    let container: NonDeletedExcalidrawElement | null = null;
    if (textElement.containerId) {
      const containerIdx = nextIndexById.get(textElement.containerId);
      if (containerIdx !== undefined) {
        const existingContainer = nextElements[containerIdx];
        if (
          isNonDeletedElement(existingContainer) &&
          !isElementEffectivelyLocked(existingContainer, prevElementsMap)
        ) {
          let resolvedContainer = existingContainer;
          if (existingContainer === prevElementsMap.get(existingContainer.id)) {
            const clonedContainer = { ...existingContainer };
            nextElements[containerIdx] = clonedContainer;
            nextNonDeletedElementsMap.set(clonedContainer.id, clonedContainer);
            resolvedContainer = clonedContainer;
          }
          container = resolvedContainer;
        }
      }
    }

    if (container && isStickyNoteElement(container)) {
      updateStickyNoteLayout(container, app.scene, {
        text: textElement,
        bindings: false,
        renderEnvironment: app.renderEnvironment,
        informMutation: false,
      });
    } else {
      redrawTextBoundingBox(
        textElement,
        container,
        app.scene,
        app.renderEnvironment,
        {
          informMutation: false,
          elementsMap: nextNonDeletedElementsMap,
        },
      );
    }

    candidateBindableIds.add(container ? container.id : textElement.id);
  }

  routeBoundArrowsForChangedBindables(
    prevElementsMap,
    nextElements,
    candidateBindableIds,
    app,
    changedTextIds,
  );

  return nextElements;
};

export const actionChangeTextAlign = register<TextAlign>({
  name: "changeTextAlign",
  label: "Change text alignment",
  trackEvent: false,
  perform: (elements, appState, value, app) => {
    if (appState.viewModeEnabled) {
      return false;
    }
    const elementsMap = getSceneElementsMap(elements, app);
    if (hasOnlyLockedTextSelection(elements, appState, elementsMap, app)) {
      return false;
    }

    return {
      elements: applyTextAlignmentProperty(
        elements,
        appState,
        app,
        (oldElement) => newElementWith(oldElement, { textAlign: value }),
        elementsMap,
      ),
      appState: {
        ...appState,
        currentItemTextAlign: value,
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  PanelComponent: ({ elements, appState, updateData, app, data }) => {
    const elementsMap = app.scene.getNonDeletedElementsMap();
    const { isCompact } = getStylesPanelInfo(app);

    return (
      <fieldset>
        <legend>{t("labels.textAlign")}</legend>
        <div className="buttonList">
          <RadioSelection<TextAlign | false>
            group="text-align"
            options={[
              {
                value: "left",
                text: t("labels.left"),
                icon: TextAlignLeftIcon,
                testId: "align-left",
              },
              {
                value: "center",
                text: t("labels.center"),
                icon: TextAlignCenterIcon,
                testId: "align-horizontal-center",
              },
              {
                value: "right",
                text: t("labels.right"),
                icon: TextAlignRightIcon,
                testId: "align-right",
              },
            ]}
            value={getFormValue(
              elements,
              app,
              (element) => {
                if (isTextElement(element)) {
                  return element.textAlign;
                }
                const boundTextElement = getBoundTextElement(
                  element,
                  elementsMap,
                );
                if (boundTextElement) {
                  return boundTextElement.textAlign;
                }
                return null;
              },
              (element) =>
                isTextElement(element) ||
                getBoundTextElement(element, elementsMap) !== null,
              (hasSelection) =>
                hasSelection ? null : appState.currentItemTextAlign,
            )}
            onChange={(value) => {
              withCaretPositionPreservation(
                () => updateData(value),
                isCompact,
                !!appState.editingTextElement,
                data?.onPreventClose,
              );
            }}
          />
        </div>
      </fieldset>
    );
  },
});

export const actionChangeVerticalAlign = register<VerticalAlign>({
  name: "changeVerticalAlign",
  label: "Change vertical alignment",
  trackEvent: { category: "element" },
  perform: (elements, appState, value, app) => {
    if (appState.viewModeEnabled) {
      return false;
    }
    const elementsMap = getSceneElementsMap(elements, app);
    if (hasOnlyLockedTextSelection(elements, appState, elementsMap, app)) {
      return false;
    }

    return {
      elements: applyTextAlignmentProperty(
        elements,
        appState,
        app,
        (oldElement) => newElementWith(oldElement, { verticalAlign: value }),
        elementsMap,
      ),
      appState: {
        ...appState,
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  PanelComponent: ({ elements, appState, updateData, app, data }) => {
    const { isCompact } = getStylesPanelInfo(app);
    return (
      <fieldset>
        <div className="buttonList">
          <RadioSelection<VerticalAlign | false>
            group="text-align"
            options={[
              {
                value: VERTICAL_ALIGN.TOP,
                text: t("labels.alignTop"),
                icon: <TextAlignTopIcon theme={appState.theme} />,
                testId: "align-top",
              },
              {
                value: VERTICAL_ALIGN.MIDDLE,
                text: t("labels.centerVertically"),
                icon: <TextAlignMiddleIcon theme={appState.theme} />,
                testId: "align-middle",
              },
              {
                value: VERTICAL_ALIGN.BOTTOM,
                text: t("labels.alignBottom"),
                icon: <TextAlignBottomIcon theme={appState.theme} />,
                testId: "align-bottom",
              },
            ]}
            value={getFormValue(
              elements,
              app,
              (element) => {
                if (isTextElement(element) && element.containerId) {
                  return element.verticalAlign;
                }
                const boundTextElement = getBoundTextElement(
                  element,
                  app.scene.getNonDeletedElementsMap(),
                );
                if (boundTextElement) {
                  return boundTextElement.verticalAlign;
                }
                return null;
              },
              (element) =>
                isTextElement(element) ||
                getBoundTextElement(
                  element,
                  app.scene.getNonDeletedElementsMap(),
                ) !== null,
              (hasSelection) => (hasSelection ? null : VERTICAL_ALIGN.MIDDLE),
            )}
            onChange={(value) => {
              withCaretPositionPreservation(
                () => updateData(value),
                isCompact,
                !!appState.editingTextElement,
                data?.onPreventClose,
              );
            }}
          />
        </div>
      </fieldset>
    );
  },
});

export const actionChangeRoundness = register<"sharp" | "round">({
  name: "changeRoundness",
  label: "Change edge roundness",
  trackEvent: false,
  perform: (elements, appState, value, app) => {
    if (appState.viewModeEnabled) {
      return false;
    }
    const elementsMap = getSceneElementsMap(elements, app);
    if (hasOnlyLockedSelection(elements, appState, elementsMap, false, app)) {
      return false;
    }

    const scene =
      elements === app.scene.getElementsIncludingDeleted()
        ? app.scene
        : undefined;
    let candidateBindableIds: Set<ExcalidrawElement["id"]> | null = null;
    const nextElements = changeProperty(
      elements,
      appState,
      (el) => {
        if (isElbowArrow(el)) {
          return el;
        }

        const nextElement = newElementWith(el, {
          roundness:
            value === "round"
              ? {
                  type: isUsingAdaptiveRadius(el.type)
                    ? ROUNDNESS.ADAPTIVE_RADIUS
                    : ROUNDNESS.PROPORTIONAL_RADIUS,
                }
              : null,
        });
        if (
          nextElement !== el &&
          !isSameRoundness(el.roundness, nextElement.roundness) &&
          isBindableElement(nextElement) &&
          nextElement.boundElements?.some((b) => b.type === "arrow")
        ) {
          (candidateBindableIds ??= new Set()).add(nextElement.id);
        }

        return nextElement;
      },
      false,
      elementsMap,
      scene,
    );
    routeBoundArrowsForChangedBindables(
      elementsMap,
      nextElements,
      candidateBindableIds,
      app,
    );

    return {
      elements: nextElements,
      appState: {
        ...appState,
        currentItemRoundness: value,
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  PanelComponent: ({ elements, appState, updateData, app, renderAction }) => {
    const elementsMap = app.scene.getNonDeletedElementsMap();
    const rawTargetElements =
      !appState.editingTextElement &&
      !(appState.newElement && appState.activeTool.type !== "autoshape") &&
      elements === app.scene.getElementsIncludingDeleted()
        ? app.scene.getSelectedElements({
            selectedElementIds: appState.selectedElementIds,
            includeBoundTextElement: true,
          })
        : getTargetElements(getNonDeletedElements(elements), appState);
    const unlockedTargetElements = rawTargetElements.filter(
      (el) => !isElementEffectivelyLocked(el, elementsMap),
    );
    const targetElements = unlockedTargetElements.length
      ? unlockedTargetElements
      : rawTargetElements;

    const hasLegacyRoundness = targetElements.some(
      (el) => el.roundness?.type === ROUNDNESS.LEGACY,
    );

    return (
      <fieldset>
        <legend>{t("labels.edges")}</legend>
        <div className="buttonList">
          <RadioSelection
            group="edges"
            options={[
              {
                value: "sharp",
                text: t("labels.sharp"),
                icon: EdgeSharpIcon,
              },
              {
                value: "round",
                text: t("labels.round"),
                icon: EdgeRoundIcon,
              },
            ]}
            value={getFormValue(
              elements,
              app,
              (element) =>
                hasLegacyRoundness
                  ? null
                  : element.roundness
                  ? "round"
                  : "sharp",
              (element) =>
                !isArrowElement(element) && element.hasOwnProperty("roundness"),
              (hasSelection) =>
                hasSelection ? null : appState.currentItemRoundness,
            )}
            onChange={(value) => updateData(value)}
          />
          {renderAction("togglePolygon")}
        </div>
      </fieldset>
    );
  },
});

const getArrowheadOptions = (flip: boolean) => {
  return {
    visibleSections: [
      {
        name: "default",
        options: [
          {
            value: null,
            text: t("labels.arrowhead_none"),
            keyBinding: "q",
            icon: <ArrowheadNoneIcon flip={flip} />,
          },
          {
            value: "arrow",
            text: t("labels.arrowhead_arrow"),
            keyBinding: "w",
            icon: <ArrowheadArrowIcon flip={flip} />,
          },
          {
            value: "triangle",
            text: t("labels.arrowhead_triangle"),
            icon: <ArrowheadTriangleIcon flip={flip} />,
            keyBinding: "e",
          },
          {
            value: "triangle_outline",
            text: t("labels.arrowhead_triangle_outline"),
            icon: <ArrowheadTriangleOutlineIcon flip={flip} />,
            keyBinding: "r",
          },
        ],
      },
    ],
    hiddenSections: [
      {
        name: "default",
        options: [
          {
            value: "circle",
            text: t("labels.arrowhead_circle"),
            keyBinding: "a",
            icon: <ArrowheadCircleIcon flip={flip} />,
          },
          {
            value: "circle_outline",
            text: t("labels.arrowhead_circle_outline"),
            keyBinding: "s",
            icon: <ArrowheadCircleOutlineIcon flip={flip} />,
          },
          {
            value: "diamond",
            text: t("labels.arrowhead_diamond"),
            icon: <ArrowheadDiamondIcon flip={flip} />,
            keyBinding: "d",
          },
          {
            value: "diamond_outline",
            text: t("labels.arrowhead_diamond_outline"),
            icon: <ArrowheadDiamondOutlineIcon flip={flip} />,
            keyBinding: "f",
          },
          {
            value: "bar",
            text: t("labels.arrowhead_bar"),
            keyBinding: "z",
            icon: <ArrowheadBarIcon flip={flip} />,
          },
        ],
      },
      {
        name: t("labels.cardinality"),
        options: [
          {
            value: "cardinality_one",
            text: t("labels.arrowhead_cardinality_one"),
            icon: <ArrowheadCardinalityOneIcon flip={flip} />,
            keyBinding: "x",
          },
          {
            value: "cardinality_many",
            text: t("labels.arrowhead_cardinality_many"),
            icon: <ArrowheadCardinalityManyIcon flip={flip} />,
            keyBinding: "c",
          },
          {
            value: "cardinality_one_or_many",
            text: t("labels.arrowhead_cardinality_one_or_many"),
            icon: <ArrowheadCardinalityOneOrManyIcon flip={flip} />,
            keyBinding: "v",
          },
          {
            value: "cardinality_exactly_one",
            text: t("labels.arrowhead_cardinality_exactly_one"),
            icon: <ArrowheadCardinalityExactlyOneIcon flip={flip} />,
            keyBinding: null,
          },
          {
            value: "cardinality_zero_or_one",
            text: t("labels.arrowhead_cardinality_zero_or_one"),
            icon: <ArrowheadCardinalityZeroOrOneIcon flip={flip} />,
            keyBinding: null,
          },
          {
            value: "cardinality_zero_or_many",
            text: t("labels.arrowhead_cardinality_zero_or_many"),
            icon: <ArrowheadCardinalityZeroOrManyIcon flip={flip} />,
            keyBinding: null,
          },
        ],
      },
    ],
  } as const;
};

const getArrowType = (
  element: ExcalidrawArrowElement,
): keyof typeof ARROW_TYPE =>
  element.elbowed
    ? ARROW_TYPE.elbow
    : element.roundness
    ? ARROW_TYPE.round
    : ARROW_TYPE.sharp;

const rewrapBoundTextForArrows = (
  nextElements: readonly ExcalidrawElement[],
  changedArrows: readonly NonDeleted<ExcalidrawArrowElement>[],
  app: AppClassProperties,
): readonly ExcalidrawElement[] => {
  if (!changedArrows.length) {
    return nextElements;
  }

  let updatedElements: ExcalidrawElement[] | null = null;
  let nextElementsMap: Map<
    ExcalidrawElement["id"],
    NonDeletedExcalidrawElement
  > | null = null;
  let nextIndexById: Map<ExcalidrawElement["id"], number> | null = null;

  for (const arrow of changedArrows) {
    if (!getBoundTextElementId(arrow)) {
      continue;
    }

    if (!nextElementsMap || !nextIndexById) {
      nextElementsMap = new Map();
      nextIndexById = new Map();
      for (let i = 0; i < nextElements.length; i++) {
        const el = nextElements[i];
        nextIndexById.set(el.id, i);
        if (isNonDeletedElement(el)) {
          nextElementsMap.set(el.id, el);
        }
      }
    }

    const boundText = getBoundTextElement(arrow, nextElementsMap);
    if (
      !boundText ||
      boundText.isDeleted ||
      isElementEffectivelyLocked(boundText, nextElementsMap)
    ) {
      continue;
    }
    const labelIdx = nextIndexById.get(boundText.id);
    if (labelIdx === undefined) {
      continue;
    }

    const clonedBoundText = { ...boundText };
    nextElementsMap.set(clonedBoundText.id, clonedBoundText);
    handleBindTextResize(
      arrow,
      app.scene,
      false,
      false,
      false,
      false,
      app.renderEnvironment,
      false,
      nextElementsMap,
    );
    const updatedBoundText = nextElementsMap.get(clonedBoundText.id);
    if (updatedBoundText && updatedBoundText.version !== boundText.version) {
      if (!updatedElements) {
        updatedElements = nextElements.slice();
      }
      updatedElements[labelIdx] = updatedBoundText;
    } else {
      nextElementsMap.set(boundText.id, boundText);
    }
  }

  return updatedElements ?? nextElements;
};

export const actionChangeArrowhead = register<{
  position: "start" | "end";
  type: Arrowhead;
}>({
  name: "changeArrowhead",
  label: "Change arrowheads",
  trackEvent: false,
  perform: (elements, appState, value, app) => {
    invariant(value, "actionChangeArrowhead: value must be defined");

    const isLiveScene = elements === app.scene.getElementsIncludingDeleted();
    const elementsMap: NonDeletedSceneElementsMap = isLiveScene
      ? app.scene.getNonDeletedElementsMap()
      : toBrandedType<NonDeletedSceneElementsMap>(
          arrayToMap(getNonDeletedElements(elements)),
        );
    if (
      appState.viewModeEnabled ||
      hasOnlyLockedSelection(elements, appState, elementsMap, false, app)
    ) {
      return false;
    }

    const changedElbowArrows: NonDeleted<ExcalidrawElbowArrowElement>[] = [];
    const nextElements = changeProperty(
      elements,
      appState,
      (el) => {
        if (isArrowElement(el)) {
          const { position, type } = value;
          const currentArrowhead =
            position === "start" ? el.startArrowhead : el.endArrowhead;
          if (currentArrowhead === type) {
            return el;
          }

          const element = newElementWith(
            el,
            position === "start"
              ? { startArrowhead: type }
              : { endArrowhead: type },
          );
          if (isElbowArrow(element)) {
            const routed = newElementWith(
              element,
              updateElbowArrowRoute(element, elementsMap),
            );
            changedElbowArrows.push(routed);
            return routed;
          }
          return element;
        }

        return el;
      },
      false,
      elementsMap,
    );

    return {
      elements: rewrapBoundTextForArrows(nextElements, changedElbowArrows, app),
      appState: {
        ...appState,
        [value.position === "start"
          ? "currentItemStartArrowhead"
          : "currentItemEndArrowhead"]: value.type,
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  PanelComponent: ({ elements, appState, updateData, app }) => {
    const isRTL = getLanguage().rtl;
    const startArrowheadOptions = useMemo(
      () => getArrowheadOptions(!isRTL),
      [isRTL],
    );
    const endArrowheadOptions = useMemo(
      () => getArrowheadOptions(!!isRTL),
      [isRTL],
    );

    return (
      <fieldset>
        <legend>{t("labels.arrowheads")}</legend>
        <div className="iconSelectList buttonList">
          <IconPicker
            visibleSections={startArrowheadOptions.visibleSections}
            hiddenSections={startArrowheadOptions.hiddenSections}
            label="arrowhead_start"
            value={getFormValue<Arrowhead | null>(
              elements,
              app,
              (element) =>
                isLinearElement(element) && canHaveArrowheads(element.type)
                  ? getArrowheadForPicker(element.startArrowhead)
                  : appState.currentItemStartArrowhead,
              true,
              (hasSelection) =>
                hasSelection ? null : appState.currentItemStartArrowhead,
            )}
            onChange={(value) => updateData({ position: "start", type: value })}
          />
          <IconPicker
            visibleSections={endArrowheadOptions.visibleSections}
            hiddenSections={endArrowheadOptions.hiddenSections}
            label="arrowhead_end"
            value={getFormValue<Arrowhead | null>(
              elements,
              app,
              (element) =>
                isLinearElement(element) && canHaveArrowheads(element.type)
                  ? getArrowheadForPicker(element.endArrowhead)
                  : appState.currentItemEndArrowhead,
              true,
              (hasSelection) =>
                hasSelection ? null : appState.currentItemEndArrowhead,
            )}
            onChange={(value) => updateData({ position: "end", type: value })}
          />
        </div>
      </fieldset>
    );
  },
});

export const actionChangeArrowProperties = register({
  name: "changeArrowProperties",
  label: "Change arrow properties",
  trackEvent: false,
  perform: (elements, appState, value, app) => {
    // This action doesn't perform any changes directly
    // It's just a container for the arrow type and arrowhead actions
    return false;
  },
  PanelComponent: ({ elements, appState, updateData, app, renderAction }) => {
    return (
      <div className="selected-shape-actions">
        {renderAction("changeArrowhead")}
        {renderAction("changeArrowType")}
      </div>
    );
  },
});

export const actionChangeArrowType = register<keyof typeof ARROW_TYPE>({
  name: "changeArrowType",
  label: "Change arrow types",
  trackEvent: false,
  perform: (elements, appState, value, app) => {
    if (!value) {
      return false;
    }

    const isLiveScene = elements === app.scene.getElementsIncludingDeleted();
    const elementsMap: NonDeletedSceneElementsMap = isLiveScene
      ? app.scene.getNonDeletedElementsMap()
      : toBrandedType<NonDeletedSceneElementsMap>(
          arrayToMap(getNonDeletedElements(elements)),
        );
    if (
      appState.viewModeEnabled ||
      hasOnlyLockedSelection(elements, appState, elementsMap, false, app)
    ) {
      return false;
    }

    const changedArrows: NonDeleted<ExcalidrawArrowElement>[] = [];
    const newElements = changeProperty(
      elements,
      appState,
      (el) => {
        if (!isArrowElement(el) || getArrowType(el) === value) {
          return el;
        }
        const startPoint = LinearElementEditor.getPointAtIndexGlobalCoordinates(
          el,
          0,
          elementsMap,
        );
        const endPoint = LinearElementEditor.getPointAtIndexGlobalCoordinates(
          el,
          -1,
          elementsMap,
        );
        const nextPoints =
          value === ARROW_TYPE.elbow || el.elbowed
            ? [
                LinearElementEditor.pointFromAbsoluteCoords(
                  {
                    ...el,
                    x: startPoint[0],
                    y: startPoint[1],
                    angle: 0 as Radians,
                  },
                  startPoint,
                  elementsMap,
                ),
                LinearElementEditor.pointFromAbsoluteCoords(
                  {
                    ...el,
                    x: startPoint[0],
                    y: startPoint[1],
                    angle: 0 as Radians,
                  },
                  endPoint,
                  elementsMap,
                ),
              ]
            : el.points;

        const clearedElbow: NonDeleted<ExcalidrawElbowArrowElement> | null =
          isElbowArrow(el)
            ? {
                ...el,
                fixedSegments: null,
                startIsSpecial: null,
                endIsSpecial: null,
              }
            : null;
        const baseElement: NonDeleted<ExcalidrawArrowElement> =
          clearedElbow ?? el;

        let newElement = newElementWith(baseElement, {
          x: value === ARROW_TYPE.elbow || el.elbowed ? startPoint[0] : el.x,
          y: value === ARROW_TYPE.elbow || el.elbowed ? startPoint[1] : el.y,
          ...(el.elbowed && value !== ARROW_TYPE.elbow
            ? getSizeFromPoints(nextPoints)
            : {}),
          roundness:
            value === ARROW_TYPE.round
              ? {
                  type: ROUNDNESS.PROPORTIONAL_RADIUS,
                }
              : null,
          elbowed: value === ARROW_TYPE.elbow,
          angle: value === ARROW_TYPE.elbow ? (0 as Radians) : el.angle,
          points: nextPoints,
        });

        if (isElbowArrow(newElement)) {
          newElement.fixedSegments = null;

          const startGlobalPoint =
            LinearElementEditor.getPointAtIndexGlobalCoordinates(
              newElement,
              0,
              elementsMap,
            );
          const endGlobalPoint =
            LinearElementEditor.getPointAtIndexGlobalCoordinates(
              newElement,
              -1,
              elementsMap,
            );
          const rawStartElement = newElement.startBinding
            ? elementsMap.get(newElement.startBinding.elementId)
            : undefined;
          const startElement =
            rawStartElement && isBindableElement(rawStartElement)
              ? rawStartElement
              : null;
          const rawEndElement = newElement.endBinding
            ? elementsMap.get(newElement.endBinding.elementId)
            : undefined;
          const endElement =
            rawEndElement && isBindableElement(rawEndElement)
              ? rawEndElement
              : null;

          const startBinding: FixedPointBinding | null =
            startElement && newElement.startBinding
              ? {
                  elementId: newElement.startBinding.elementId,
                  mode: "orbit",
                  ...calculateFixedPointForElbowArrowBinding(
                    newElement,
                    startElement,
                    "start",
                    elementsMap,
                    appState.zoom,
                    appState.isBindingEnabled,
                  ),
                }
              : null;
          const endBinding: FixedPointBinding | null =
            endElement && newElement.endBinding
              ? {
                  elementId: newElement.endBinding.elementId,
                  mode: "orbit",
                  ...calculateFixedPointForElbowArrowBinding(
                    newElement,
                    endElement,
                    "end",
                    elementsMap,
                    appState.zoom,
                    appState.isBindingEnabled,
                  ),
                }
              : null;

          newElement = {
            ...newElement,
            startBinding,
            endBinding,
            ...updateElbowArrowPoints(newElement, elementsMap, {
              points: [startGlobalPoint, endGlobalPoint].map(
                (p): LocalPoint =>
                  pointFrom(p[0] - newElement.x, p[1] - newElement.y),
              ),
              startBinding,
              endBinding,
              fixedSegments: null,
            }),
          } as typeof newElement;
        } else if (
          el.elbowed &&
          (newElement.startBinding || newElement.endBinding)
        ) {
          const rawStartElement = newElement.startBinding
            ? elementsMap.get(newElement.startBinding.elementId)
            : undefined;
          const startElement =
            rawStartElement && isBindableElement(rawStartElement)
              ? rawStartElement
              : null;
          const rawEndElement = newElement.endBinding
            ? elementsMap.get(newElement.endBinding.elementId)
            : undefined;
          const endElement =
            rawEndElement && isBindableElement(rawEndElement)
              ? rawEndElement
              : null;

          const startBinding: FixedPointBinding | null =
            startElement && newElement.startBinding
              ? {
                  elementId: startElement.id,
                  mode:
                    newElement.startBinding.mode === "inside"
                      ? "inside"
                      : "orbit",
                  ...calculateFixedPointForNonElbowArrowBinding(
                    newElement,
                    startElement,
                    "start",
                    elementsMap,
                  ),
                }
              : null;
          const endBinding: FixedPointBinding | null =
            endElement && newElement.endBinding
              ? {
                  elementId: endElement.id,
                  mode:
                    newElement.endBinding.mode === "inside"
                      ? "inside"
                      : "orbit",
                  ...calculateFixedPointForNonElbowArrowBinding(
                    newElement,
                    endElement,
                    "end",
                    elementsMap,
                  ),
                }
              : null;

          if (startBinding || endBinding) {
            const candidate: NonDeleted<ExcalidrawArrowElement> = {
              ...newElement,
              startBinding,
              endBinding,
            };
            const nextStart =
              startBinding && startElement
                ? updateBoundPoint(
                    candidate,
                    "startBinding",
                    startBinding,
                    startElement,
                    elementsMap,
                  )
                : null;
            const nextEnd =
              endBinding && endElement
                ? updateBoundPoint(
                    candidate,
                    "endBinding",
                    endBinding,
                    endElement,
                    elementsMap,
                  )
                : null;
            if (nextStart || nextEnd) {
              const rawPoints: readonly LocalPoint[] = [
                nextStart ?? candidate.points[0],
                nextEnd ?? candidate.points[candidate.points.length - 1],
              ];
              const [ox, oy] = rawPoints[0];
              const normalizedPoints = rawPoints.map((p) =>
                pointFrom<LocalPoint>(p[0] - ox, p[1] - oy),
              );
              newElement = {
                ...candidate,
                x: candidate.x + ox,
                y: candidate.y + oy,
                points: normalizedPoints,
                ...getSizeFromPoints(normalizedPoints),
              };
            } else {
              newElement = candidate;
            }
          } else {
            newElement =
              newElement === el
                ? newElementWith(newElement, { startBinding, endBinding })
                : {
                    ...newElement,
                    startBinding,
                    endBinding,
                  };
          }
        }

        changedArrows.push(newElement);
        return newElement;
      },
      false,
      elementsMap,
    );

    const finalElements = rewrapBoundTextForArrows(
      newElements,
      changedArrows,
      app,
    );

    const newState: AppState = {
      ...appState,
      currentItemArrowType: value,
    };

    // Change the arrow type and update any other state settings for
    // the arrow.
    const selectedLinearElement = appState.selectedLinearElement;
    if (selectedLinearElement) {
      let selected: ExcalidrawElement | undefined;
      for (let i = 0; i < changedArrows.length; i++) {
        if (changedArrows[i].id === selectedLinearElement.elementId) {
          selected = changedArrows[i];
          break;
        }
      }
      if (!selected) {
        selected = isLiveScene
          ? elementsMap.get(selectedLinearElement.elementId)
          : finalElements.find(
              (el) => el.id === selectedLinearElement.elementId,
            );
      }
      if (
        selected &&
        isNonDeletedElement(selected) &&
        isLinearElement(selected)
      ) {
        const prevSelected = elementsMap.get(selectedLinearElement.elementId);
        if (selected !== prevSelected) {
          const editorElementsMap =
            selected.points.length > 0 &&
            selected.points[0][0] === 0 &&
            selected.points[0][1] === 0
              ? elementsMap
              : arrayToMap(getNonDeletedElements(finalElements));
          newState.selectedLinearElement = new LinearElementEditor(
            selected,
            editorElementsMap,
          );
        } else if (isElbowArrow(selected) && selectedLinearElement.isEditing) {
          newState.selectedLinearElement = {
            ...selectedLinearElement,
            isEditing: false,
          };
        }
      }
    }

    return {
      elements: finalElements,
      appState: newState,
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  PanelComponent: ({ elements, appState, updateData, app }) => {
    return (
      <fieldset>
        <legend>{t("labels.arrowtypes")}</legend>
        <div className="buttonList">
          <RadioSelection
            group="arrowtypes"
            options={[
              {
                value: ARROW_TYPE.sharp,
                text: t("labels.arrowtype_sharp"),
                icon: sharpArrowIcon,
                testId: "sharp-arrow",
              },
              {
                value: ARROW_TYPE.round,
                text: t("labels.arrowtype_round"),
                icon: roundArrowIcon,
                testId: "round-arrow",
              },
              {
                value: ARROW_TYPE.elbow,
                text: t("labels.arrowtype_elbowed"),
                icon: elbowArrowIcon,
                testId: "elbow-arrow",
              },
            ]}
            value={getFormValue(
              elements,
              app,
              (element) => {
                if (isArrowElement(element)) {
                  return getArrowType(element);
                }

                return null;
              },
              (element) => isArrowElement(element),
              (hasSelection) =>
                hasSelection ? null : appState.currentItemArrowType,
            )}
            onChange={(value) => updateData(value)}
          />
        </div>
      </fieldset>
    );
  },
});
