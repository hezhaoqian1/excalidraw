import {
  getBoundTextElement,
  getBaseFontSize,
  getBaseFontSizeUpdate,
  isSelectedViaGroup,
  isStickyNoteElement,
  redrawTextBoundingBox,
  updateBoundElements,
} from "@excalidraw/element";
import { hasBoundTextElement, isTextElement } from "@excalidraw/element";

import type {
  ExcalidrawElement,
  ExcalidrawTextElement,
  NonDeleted,
  NonDeletedExcalidrawElement,
  NonDeletedSceneElementsMap,
} from "@excalidraw/element/types";

import type { Scene } from "@excalidraw/element";

import { isElementOrBoundTextLocked } from "../../actions/actionDeleteSelected";
import { fontSizeIcon } from "../icons";

import StatsDragInput from "./DragInput";
import { getStepSizedValue } from "./utils";

import type { DragInputCallbackType } from "./DragInput";
import type { AppState } from "../../types";

interface MultiFontSizeProps {
  elements: readonly ExcalidrawElement[];
  scene: Scene;
  elementsMap: NonDeletedSceneElementsMap;
  appState: AppState;
  property: "fontSize";
}

const MIN_FONT_SIZE = 4;
const STEP_SIZE = 4;

const getApplicableTextElements = (
  elements: readonly (ExcalidrawElement | undefined)[],
  elementsMap: NonDeletedSceneElementsMap,
  appState: AppState,
) => {
  const seenIds = new Set<ExcalidrawElement["id"]>();
  return elements.reduce((acc: ExcalidrawTextElement[], el) => {
    if (
      !el ||
      isElementOrBoundTextLocked(el, elementsMap) ||
      isSelectedViaGroup(appState, el)
    ) {
      return acc;
    }
    if (isTextElement(el)) {
      const container = el.containerId
        ? elementsMap.get(el.containerId)
        : undefined;
      if (
        (!container || !isElementOrBoundTextLocked(container, elementsMap)) &&
        !seenIds.has(el.id)
      ) {
        seenIds.add(el.id);
        acc.push(el);
      }
      return acc;
    }
    if (hasBoundTextElement(el)) {
      const boundTextElement = getBoundTextElement(el, elementsMap);
      if (
        boundTextElement &&
        !isElementOrBoundTextLocked(boundTextElement, elementsMap) &&
        !seenIds.has(boundTextElement.id)
      ) {
        seenIds.add(boundTextElement.id);
        acc.push(boundTextElement);
        return acc;
      }
    }

    return acc;
  }, []);
};

const handleFontSizeChange: DragInputCallbackType<
  MultiFontSizeProps["property"],
  ExcalidrawTextElement
> = ({
  accumulatedChange,
  originalElements,
  shouldChangeByStepSize,
  nextValue,
  scene,
  app,
}) => {
  const elementsMap = scene.getNonDeletedElementsMap();
  const editablePairs: {
    original: ExcalidrawTextElement;
    latest: NonDeleted<ExcalidrawTextElement>;
    container: NonDeletedExcalidrawElement | null;
  }[] = [];

  for (const original of originalElements) {
    const latest = elementsMap.get(original.id);
    if (
      !latest ||
      !isTextElement(latest) ||
      isElementOrBoundTextLocked(latest, elementsMap)
    ) {
      continue;
    }
    const container = latest.containerId
      ? elementsMap.get(latest.containerId) ?? null
      : null;
    if (container && isElementOrBoundTextLocked(container, elementsMap)) {
      continue;
    }
    editablePairs.push({ original, latest, container });
  }

  if (editablePairs.length === 0) {
    return;
  }

  if (nextValue !== undefined) {
    const nextFontSize = Math.max(Math.round(nextValue), MIN_FONT_SIZE);

    for (const { latest, container } of editablePairs) {
      scene.mutateElement(
        latest,
        getBaseFontSizeUpdate(latest, nextFontSize, elementsMap),
        { informMutation: false, isDragging: false },
      );

      redrawTextBoundingBox(latest, container, scene, app.renderEnvironment, {
        informMutation: false,
      });
    }
  } else {
    for (const { original, latest, container } of editablePairs) {
      const originalFontSize = Math.round(
        getBaseFontSize(original, elementsMap),
      );
      const changeInFontSize = Math.round(accumulatedChange);
      let nextFontSize = Math.max(
        originalFontSize + changeInFontSize,
        MIN_FONT_SIZE,
      );
      if (shouldChangeByStepSize) {
        nextFontSize = getStepSizedValue(nextFontSize, STEP_SIZE);
      }
      scene.mutateElement(
        latest,
        getBaseFontSizeUpdate(latest, nextFontSize, elementsMap),
        { informMutation: false, isDragging: false },
      );

      redrawTextBoundingBox(latest, container, scene, app.renderEnvironment, {
        informMutation: false,
      });
    }
  }

  const updatedArrowIds = new Set<ExcalidrawElement["id"]>();
  for (const { latest, container } of editablePairs) {
    if (!container || !isStickyNoteElement(container)) {
      updateBoundElements(container ?? latest, scene, {
        renderEnvironment: app.renderEnvironment,
        informMutation: false,
        updatedArrowIds,
      });
    }
  }

  scene.triggerUpdate();
};

const MultiFontSize = ({
  elements,
  scene,
  appState,
  property,
  elementsMap,
}: MultiFontSizeProps) => {
  const latestTextElements = getApplicableTextElements(
    elements,
    elementsMap,
    appState,
  );

  if (!latestTextElements.length) {
    return null;
  }

  const fontSizes = latestTextElements.map(
    (textEl) => Math.round(getBaseFontSize(textEl, elementsMap) * 10) / 10,
  );
  const value = new Set(fontSizes).size === 1 ? fontSizes[0] : "Mixed";
  const editable = fontSizes.length > 0;

  return (
    <StatsDragInput
      label="F"
      icon={fontSizeIcon}
      elements={latestTextElements}
      dragInputCallback={handleFontSizeChange}
      value={value}
      editable={editable}
      scene={scene}
      property={property}
      appState={appState}
    />
  );
};

export default MultiFontSize;
