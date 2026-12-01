import {
  getBoundTextElement,
  getBaseFontSize,
  getBaseFontSizeUpdate,
  isStickyNoteElement,
  redrawTextBoundingBox,
  updateBoundElements,
} from "@excalidraw/element";
import { hasBoundTextElement, isTextElement } from "@excalidraw/element";

import type {
  ExcalidrawElement,
  ExcalidrawTextElement,
} from "@excalidraw/element/types";

import type { Scene } from "@excalidraw/element";

import { isElementOrBoundTextLocked } from "../../actions/actionDeleteSelected";
import { fontSizeIcon } from "../icons";

import StatsDragInput from "./DragInput";
import { getStepSizedValue } from "./utils";

import type { DragInputCallbackType } from "./DragInput";
import type { AppState } from "../../types";

interface FontSizeProps {
  element: ExcalidrawElement;
  scene: Scene;
  appState: AppState;
  property: "fontSize";
}

const MIN_FONT_SIZE = 4;
const STEP_SIZE = 4;

const handleFontSizeChange: DragInputCallbackType<
  FontSizeProps["property"],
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

  const origElement = originalElements[0];
  if (origElement) {
    const latestElement = elementsMap.get(origElement.id);
    if (
      !latestElement ||
      !isTextElement(latestElement) ||
      isElementOrBoundTextLocked(latestElement, elementsMap)
    ) {
      return;
    }
    const container = latestElement.containerId
      ? elementsMap.get(latestElement.containerId) ?? null
      : null;
    if (container && isElementOrBoundTextLocked(container, elementsMap)) {
      return;
    }

    let nextFontSize;

    if (nextValue !== undefined) {
      nextFontSize = Math.max(Math.round(nextValue), MIN_FONT_SIZE);
    } else if (origElement.type === "text") {
      const originalFontSize = Math.round(
        getBaseFontSize(origElement, elementsMap),
      );
      const changeInFontSize = Math.round(accumulatedChange);
      nextFontSize = Math.max(
        originalFontSize + changeInFontSize,
        MIN_FONT_SIZE,
      );
      if (shouldChangeByStepSize) {
        nextFontSize = getStepSizedValue(nextFontSize, STEP_SIZE);
      }
    }

    if (nextFontSize) {
      scene.mutateElement(
        latestElement,
        getBaseFontSizeUpdate(latestElement, nextFontSize, elementsMap),
        { informMutation: false, isDragging: false },
      );
      redrawTextBoundingBox(
        latestElement,
        container,
        scene,
        app.renderEnvironment,
        { informMutation: false },
      );
      if (!container || !isStickyNoteElement(container)) {
        updateBoundElements(container ?? latestElement, scene, {
          renderEnvironment: app.renderEnvironment,
          informMutation: false,
        });
      }
      scene.triggerUpdate();
    }
  }
};

const FontSize = ({ element, scene, appState, property }: FontSizeProps) => {
  const elementsMap = scene.getNonDeletedElementsMap();
  const _element = isTextElement(element)
    ? element
    : hasBoundTextElement(element)
    ? getBoundTextElement(element, elementsMap)
    : null;

  if (!_element) {
    return null;
  }

  return (
    <StatsDragInput
      label="F"
      value={Math.round(getBaseFontSize(_element, elementsMap) * 10) / 10}
      elements={[_element]}
      dragInputCallback={handleFontSizeChange}
      editable={
        !isElementOrBoundTextLocked(element, elementsMap) &&
        !isElementOrBoundTextLocked(_element, elementsMap)
      }
      icon={fontSizeIcon}
      appState={appState}
      scene={scene}
      property={property}
    />
  );
};

export default FontSize;
