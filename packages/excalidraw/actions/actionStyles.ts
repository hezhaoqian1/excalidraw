import {
  DEFAULT_FONT_SIZE,
  DEFAULT_FONT_FAMILY,
  DEFAULT_TEXT_ALIGN,
  CODES,
  KEYS,
  getLineHeight,
  arrayToMap,
  toBrandedType,
} from "@excalidraw/common";

import { newElementWith, syncStickyNoteInk } from "@excalidraw/element";

import {
  normalizeStickyNote,
  hasBoundTextElement,
  canApplyRoundnessTypeToElement,
  getDefaultRoundnessTypeForElement,
  isBindableElement,
  isFrameLikeElement,
  isArrowElement,
  isElbowArrow,
  isExcalidrawElement,
  getColorUpdate,
  isNonDeletedElement,
  isStickyNoteBoundText,
  isStickyNoteElement,
  isTextElement,
  getBaseFontSize,
  getBaseFontSizeUpdate,
  relayoutStickyNotes,
  updateElbowArrowRoute,
  updateBoundElements,
} from "@excalidraw/element";

import {
  getBoundTextElement,
  getBoundTextElementId,
  redrawTextBoundingBox,
} from "@excalidraw/element";

import { CaptureUpdateAction } from "@excalidraw/element";

import type {
  ExcalidrawElement,
  ExcalidrawTextContainer,
  ExcalidrawTextElement,
  NonDeletedSceneElementsMap,
  OrderedExcalidrawElement,
} from "@excalidraw/element/types";

import { paintIcon } from "../components/icons";

import { t } from "../i18n";
import { getSelectedElements } from "../scene";

import {
  isElementEffectivelyLocked,
  isElementOrBoundTextLocked,
} from "./actionDeleteSelected";
import { register } from "./register";

// `copiedStyles` is exported only for tests.
export let copiedStyles: string = "{}";

export const actionCopyStyles = register({
  name: "copyStyles",
  label: "labels.copyStyles",
  icon: paintIcon,
  trackEvent: { category: "element" },
  perform: (elements, appState, formData, app) => {
    const elementsCopied = [];
    const element = elements.find((el) => appState.selectedElementIds[el.id]);
    elementsCopied.push(element);
    if (element && hasBoundTextElement(element)) {
      const boundTextElement = getBoundTextElement(
        element,
        app.scene.getNonDeletedElementsMap(),
      );
      elementsCopied.push(boundTextElement);
    }
    if (element) {
      copiedStyles = JSON.stringify(elementsCopied);
    }
    return {
      appState: {
        ...appState,
        toast: { message: t("toast.copyStyles") },
      },
      captureUpdate: CaptureUpdateAction.EVENTUALLY,
    };
  },
  keyTest: (event) =>
    event[KEYS.CTRL_OR_CMD] && event.altKey && event.code === CODES.C,
});

export const actionPasteStyles = register({
  name: "pasteStyles",
  label: "labels.pasteStyles",
  icon: paintIcon,
  trackEvent: { category: "element" },
  perform: (elements, appState, formData, app) => {
    if (appState.viewModeEnabled) {
      return false;
    }

    const elementsCopied = JSON.parse(copiedStyles);
    const pastedElement = elementsCopied[0];
    const boundTextElement = elementsCopied[1];
    if (!isExcalidrawElement(pastedElement)) {
      return { elements, captureUpdate: CaptureUpdateAction.EVENTUALLY };
    }

    const isSceneElements =
      elements === app.scene.getElementsIncludingDeleted();
    const elementsMap = isSceneElements
      ? app.scene.getElementsMapIncludingDeleted()
      : arrayToMap(elements);
    const selectedElements = isSceneElements
      ? app.scene.getSelectedElements({
          selectedElementIds: appState.selectedElementIds,
          includeBoundTextElement: true,
        })
      : getSelectedElements(elements, appState, {
          includeBoundTextElement: true,
        });

    const selectedElementIdSet = new Set<ExcalidrawElement["id"]>();
    for (let i = 0; i < selectedElements.length; i++) {
      const element = selectedElements[i];
      if (!isElementEffectivelyLocked(element, elementsMap)) {
        selectedElementIdSet.add(element.id);
      }
    }
    if (selectedElementIdSet.size === 0) {
      return false;
    }
    // whether the copied text was a sticky label is decided by the copied
    // snapshot — its container may be gone from the live scene by now
    const copiedElementsMap = arrayToMap(
      (elementsCopied as unknown[]).filter(isExcalidrawElement),
    );

    const restyledNonStickyTextIds = new Set<ExcalidrawElement["id"]>();
    const arrowheadsRestyledIds = new Set<ExcalidrawElement["id"]>();
    let hasAnyStickyInScene = false;
    let hasSelectedStickyTarget = false;
    let hasRestyledContainerBoundText = false;

    // Pass 1: apply style properties onto cloned selected elements (without
    // redrawing bound text or routing elbow arrows against stale scene bounds).
    const pass1Elements = new Array<OrderedExcalidrawElement>(elements.length);
    for (let i = 0; i < elements.length; i++) {
      const element = elements[i];
      if (
        !hasAnyStickyInScene &&
        !element.isDeleted &&
        isStickyNoteElement(element)
      ) {
        hasAnyStickyInScene = true;
      }
      if (!selectedElementIdSet.has(element.id)) {
        pass1Elements[i] = element;
        continue;
      }
      let elementStylesToCopyFrom = pastedElement;
      if (isTextElement(element) && element.containerId) {
        elementStylesToCopyFrom = boundTextElement;
      }
      if (!elementStylesToCopyFrom) {
        if (
          isStickyNoteElement(element) ||
          (isTextElement(element) &&
            isStickyNoteBoundText(element, elementsMap))
        ) {
          hasSelectedStickyTarget = true;
        }
        pass1Elements[i] = element;
        continue;
      }
      const isSticky = isStickyNoteElement(element);
      if (isSticky) {
        hasSelectedStickyTarget = true;
      }
      const preserveLockedStickyInk =
        isSticky && isElementOrBoundTextLocked(element, elementsMap);
      let newElement = newElementWith(element, {
        backgroundColor: elementStylesToCopyFrom?.backgroundColor,
        strokeWidth: elementStylesToCopyFrom?.strokeWidth,
        strokeColor: preserveLockedStickyInk
          ? element.strokeColor
          : elementStylesToCopyFrom?.strokeColor,
        strokeStyle: elementStylesToCopyFrom?.strokeStyle,
        fillStyle: elementStylesToCopyFrom?.fillStyle,
        opacity: elementStylesToCopyFrom?.opacity,
        roughness: elementStylesToCopyFrom?.roughness,
        roundness: elementStylesToCopyFrom.roundness
          ? canApplyRoundnessTypeToElement(
              elementStylesToCopyFrom.roundness.type,
              element,
            )
            ? elementStylesToCopyFrom.roundness
            : getDefaultRoundnessTypeForElement(element)
          : null,
      });

      if (isTextElement(newElement)) {
        const sourceText = elementStylesToCopyFrom as ExcalidrawTextElement;
        const fontSize =
          (isTextElement(elementStylesToCopyFrom)
            ? getBaseFontSize(elementStylesToCopyFrom, copiedElementsMap)
            : sourceText.fontSize) || DEFAULT_FONT_SIZE;
        const fontFamily = sourceText.fontFamily || DEFAULT_FONT_FAMILY;
        const newTextElement = newElementWith(newElement, {
          ...getBaseFontSizeUpdate(newElement, fontSize, elementsMap),
          fontFamily,
          textAlign: sourceText.textAlign || DEFAULT_TEXT_ALIGN,
          lineHeight: sourceText.lineHeight || getLineHeight(fontFamily),
        });
        newElement = newTextElement;

        if (isStickyNoteBoundText(newTextElement, elementsMap)) {
          hasSelectedStickyTarget = true;
          // the copied stroke may be transparent; a note's label never is
          newElement = newElementWith(
            newTextElement,
            getColorUpdate(
              newTextElement,
              "strokeColor",
              newTextElement.strokeColor,
              elementsMap,
            ),
          );
        } else {
          restyledNonStickyTextIds.add(newTextElement.id);
          if (newTextElement.containerId) {
            hasRestyledContainerBoundText = true;
          }
        }
      }

      if (
        newElement.type === "arrow" &&
        isArrowElement(elementStylesToCopyFrom)
      ) {
        newElement = newElementWith(newElement, {
          startArrowhead: elementStylesToCopyFrom.startArrowhead,
          endArrowhead: elementStylesToCopyFrom.endArrowhead,
        });
        if (isElbowArrow(newElement)) {
          arrowheadsRestyledIds.add(newElement.id);
        }
      }

      if (isFrameLikeElement(element)) {
        newElement = newElementWith(newElement, {
          roundness: null,
          backgroundColor: "transparent",
        });
      }

      if (isStickyNoteElement(newElement)) {
        newElement = normalizeStickyNote(newElement);
      }

      pass1Elements[i] = newElement;
    }

    const styledElements = hasAnyStickyInScene
      ? syncStickyNoteInk(pass1Elements, elementsMap)
      : pass1Elements;

    // Pass 2: redraw non-sticky restyled text elements against cloned containers
    // in `pass2Elements` so container growth is preserved (not discarded onto
    // stale pre-clone scene objects).
    let pass2Elements: OrderedExcalidrawElement[];
    if (restyledNonStickyTextIds.size > 0) {
      pass2Elements =
        styledElements === pass1Elements ? pass1Elements : [...styledElements];
      const pass2IndexById = new Map<ExcalidrawElement["id"], number>();
      const pass2NonDeletedElementsMap =
        toBrandedType<NonDeletedSceneElementsMap>(new Map());
      if (hasRestyledContainerBoundText) {
        for (let i = 0; i < pass2Elements.length; i++) {
          const el = pass2Elements[i];
          pass2IndexById.set(el.id, i);
          if (isNonDeletedElement(el)) {
            pass2NonDeletedElementsMap.set(el.id, el);
          }
        }
      } else {
        for (let i = 0; i < pass2Elements.length; i++) {
          const el = pass2Elements[i];
          if (restyledNonStickyTextIds.has(el.id)) {
            pass2IndexById.set(el.id, i);
            if (isNonDeletedElement(el)) {
              pass2NonDeletedElementsMap.set(el.id, el);
            }
          }
        }
      }

      for (const textId of restyledNonStickyTextIds) {
        const textIdx = pass2IndexById.get(textId);
        if (textIdx === undefined) {
          continue;
        }
        const existingText = pass2Elements[textIdx];
        if (
          !isTextElement(existingText) ||
          !isNonDeletedElement(existingText)
        ) {
          continue;
        }
        let textElement = existingText;
        if (existingText === elementsMap.get(existingText.id)) {
          const clonedText = { ...existingText };
          pass2Elements[textIdx] = clonedText;
          pass2NonDeletedElementsMap.set(clonedText.id, clonedText);
          textElement = clonedText;
        }

        let container: ExcalidrawTextContainer | null = null;
        if (textElement.containerId) {
          const containerIdx = pass2IndexById.get(textElement.containerId);
          if (containerIdx !== undefined) {
            const existingContainer = pass2Elements[containerIdx];
            if (isElementEffectivelyLocked(existingContainer, elementsMap)) {
              continue;
            }
            let resolvedContainer = existingContainer;
            if (
              existingContainer === elementsMap.get(existingContainer.id) &&
              isNonDeletedElement(existingContainer)
            ) {
              const clonedContainer = { ...existingContainer };
              pass2Elements[containerIdx] = clonedContainer;
              pass2NonDeletedElementsMap.set(
                clonedContainer.id,
                clonedContainer,
              );
              resolvedContainer = clonedContainer;
            }
            container = resolvedContainer as ExcalidrawTextContainer;
          }
        }

        redrawTextBoundingBox(
          textElement,
          container,
          app.scene,
          app.renderEnvironment,
          {
            informMutation: false,
            elementsMap: pass2NonDeletedElementsMap,
          },
        );
      }
    } else {
      pass2Elements = styledElements as OrderedExcalidrawElement[];
    }

    // Pass 3: relayout sticky notes and their labels together (only when at
    // least one sticky note or sticky label was selected).
    const relaidOutElements = hasSelectedStickyTarget
      ? relayoutStickyNotes(pass2Elements, selectedElementIdSet, {
          prevElementsMap: elementsMap,
          renderEnvironment: app.renderEnvironment,
        })
      : pass2Elements;

    // Pass 4: route all affected bound arrows (both unselected and co-selected,
    // simple and elbow) against the settled post-paste geometry.
    // First scan cheaply without cloning or building 3x 10k Maps when no
    // resized bindable has bound arrows and no elbow arrowheads changed.
    const resizedBindableIndices: number[] = [];
    for (let i = 0; i < relaidOutElements.length; i++) {
      const element = relaidOutElements[i];
      const prev = elementsMap.get(element.id);
      if (
        element === prev ||
        !prev ||
        !isNonDeletedElement(element) ||
        !isBindableElement(element) ||
        (prev.width === element.width &&
          prev.height === element.height &&
          prev.x === element.x &&
          prev.y === element.y)
      ) {
        continue;
      }
      const boundElements = element.boundElements;
      if (boundElements) {
        for (let j = 0; j < boundElements.length; j++) {
          if (boundElements[j].type === "arrow") {
            resizedBindableIndices.push(i);
            break;
          }
        }
      }
    }

    if (
      resizedBindableIndices.length === 0 &&
      arrowheadsRestyledIds.size === 0
    ) {
      return {
        elements: relaidOutElements,
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      };
    }

    const finalElements =
      relaidOutElements === pass1Elements
        ? pass1Elements
        : [...relaidOutElements];
    const finalElementsById = new Map<
      ExcalidrawElement["id"],
      ExcalidrawElement
    >();
    const finalIndexById = new Map<ExcalidrawElement["id"], number>();
    const nonDeletedFinalElementsMap =
      toBrandedType<NonDeletedSceneElementsMap>(new Map());

    for (let i = 0; i < finalElements.length; i++) {
      const el = finalElements[i];
      finalElementsById.set(el.id, el);
      finalIndexById.set(el.id, i);
      if (isNonDeletedElement(el)) {
        nonDeletedFinalElementsMap.set(el.id, el);
      }
    }

    const updatedArrowIds = new Set<ExcalidrawElement["id"]>();
    const arrowheadReroutedIds = new Set<ExcalidrawElement["id"]>();

    for (let r = 0; r < resizedBindableIndices.length; r++) {
      const element = finalElements[resizedBindableIndices[r]];
      if (!isNonDeletedElement(element)) {
        continue;
      }

      // Shallow-clone any untouched bound arrows AND their bound text labels
      // before routing so live pre-action scene objects are never mutated in place.
      for (const binding of element.boundElements ?? []) {
        if (binding.type !== "arrow" || updatedArrowIds.has(binding.id)) {
          continue;
        }
        const arrowIdx = finalIndexById.get(binding.id);
        if (arrowIdx === undefined) {
          continue;
        }
        const existingArrow = finalElements[arrowIdx];
        if (!isNonDeletedElement(existingArrow)) {
          continue;
        }
        let arrow = existingArrow;
        if (existingArrow === elementsMap.get(existingArrow.id)) {
          const clonedArrow = { ...existingArrow };
          finalElements[arrowIdx] = clonedArrow;
          finalElementsById.set(clonedArrow.id, clonedArrow);
          nonDeletedFinalElementsMap.set(clonedArrow.id, clonedArrow);
          arrow = clonedArrow;
        }
        const boundTextId = getBoundTextElementId(arrow);
        if (boundTextId) {
          const labelIdx = finalIndexById.get(boundTextId);
          if (labelIdx !== undefined) {
            const existingLabel = finalElements[labelIdx];
            if (
              existingLabel === elementsMap.get(existingLabel.id) &&
              isNonDeletedElement(existingLabel)
            ) {
              const clonedLabel = { ...existingLabel };
              finalElements[labelIdx] = clonedLabel;
              finalElementsById.set(clonedLabel.id, clonedLabel);
              nonDeletedFinalElementsMap.set(clonedLabel.id, clonedLabel);
            }
          }
        }
      }

      updateBoundElements(element, app.scene, {
        changedElements: finalElementsById,
        updatedArrowIds,
        renderEnvironment: app.renderEnvironment,
        informMutation: false,
      });
    }

    // Re-route any co-selected elbow arrows whose arrowheads changed (and that
    // were not already routed in the bound-target pass above) against settled bounds.
    for (const arrowId of arrowheadsRestyledIds) {
      if (updatedArrowIds.has(arrowId)) {
        continue;
      }
      const arrowIdx = finalIndexById.get(arrowId);
      if (arrowIdx === undefined) {
        continue;
      }
      const arrow = finalElements[arrowIdx];
      if (!isNonDeletedElement(arrow) || !isElbowArrow(arrow)) {
        continue;
      }
      const routed = newElementWith(
        arrow,
        updateElbowArrowRoute(arrow, nonDeletedFinalElementsMap),
      );
      finalElements[arrowIdx] = routed;
      finalElementsById.set(routed.id, routed);
      nonDeletedFinalElementsMap.set(routed.id, routed);
      updatedArrowIds.add(routed.id);
      arrowheadReroutedIds.add(routed.id);
    }

    // Sync co-selected bound text labels (and labels on arrowhead-rerouted
    // elbow arrows) so their wrapped dimensions and positions match settled routes.
    for (const arrowId of updatedArrowIds) {
      const arrowIdx = finalIndexById.get(arrowId);
      if (arrowIdx === undefined) {
        continue;
      }
      const arrow = finalElements[arrowIdx];
      if (!isNonDeletedElement(arrow) || !isArrowElement(arrow)) {
        continue;
      }
      const boundTextId = getBoundTextElementId(arrow);
      if (
        !boundTextId ||
        (!selectedElementIdSet.has(boundTextId) &&
          !arrowheadReroutedIds.has(arrowId))
      ) {
        continue;
      }
      const labelIdx = finalIndexById.get(boundTextId);
      if (labelIdx === undefined) {
        continue;
      }
      const existingLabel = finalElements[labelIdx];
      if (
        !isTextElement(existingLabel) ||
        !isNonDeletedElement(existingLabel) ||
        isElementEffectivelyLocked(existingLabel, elementsMap)
      ) {
        continue;
      }
      let label = existingLabel;
      if (existingLabel === elementsMap.get(existingLabel.id)) {
        const clonedLabel = { ...existingLabel };
        finalElements[labelIdx] = clonedLabel;
        finalElementsById.set(clonedLabel.id, clonedLabel);
        nonDeletedFinalElementsMap.set(clonedLabel.id, clonedLabel);
        label = clonedLabel;
      }
      redrawTextBoundingBox(label, arrow, app.scene, app.renderEnvironment, {
        informMutation: false,
        elementsMap: nonDeletedFinalElementsMap,
      });
    }

    return {
      elements: finalElements,
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  keyTest: (event) =>
    event[KEYS.CTRL_OR_CMD] && event.altKey && event.code === CODES.V,
});
