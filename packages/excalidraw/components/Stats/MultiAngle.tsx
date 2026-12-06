import { degreesToRadians, radiansToDegrees } from "@excalidraw/math";

import {
  computeBoundTextPosition,
  getBoundTextElement,
  isArrowElement,
  isElbowArrow,
  isSelectedViaGroup,
  updateBindings,
  updateBoundElements,
} from "@excalidraw/element";

import type { Degrees } from "@excalidraw/math";

import type {
  ExcalidrawElement,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";

import type { Scene } from "@excalidraw/element";

import { angleIcon } from "../icons";

import DragInput from "./DragInput";
import {
  getSceneChildrenByFrameId,
  getStepSizedValue,
  isPropertyEditable,
} from "./utils";

import type { DragInputCallbackType } from "./DragInput";
import type { AppState } from "../../types";

interface MultiAngleProps {
  elements: readonly NonDeletedExcalidrawElement[];
  scene: Scene;
  appState: AppState;
  property: "angle";
}

const STEP_SIZE = 15;

const handleDegreeChange: DragInputCallbackType<
  MultiAngleProps["property"]
> = ({
  accumulatedChange,
  originalElements,
  originalElementsMap,
  originalAppState,
  shouldChangeByStepSize,
  nextValue,
  property,
  scene,
  app,
}) => {
  const elementsMap = scene.getNonDeletedElementsMap();
  const getChildrenByFrameId = () =>
    getSceneChildrenByFrameId(scene, elementsMap);
  const editablePairs: {
    original: NonDeletedExcalidrawElement;
    latest: NonDeletedExcalidrawElement;
  }[] = [];

  for (const original of originalElements) {
    if (
      isSelectedViaGroup(originalAppState, original) ||
      isElbowArrow(original) ||
      !isPropertyEditable(original, property, originalElementsMap, () =>
        getSceneChildrenByFrameId(scene, originalElementsMap),
      )
    ) {
      continue;
    }
    const latest = elementsMap.get(original.id);
    if (
      latest &&
      !isSelectedViaGroup(originalAppState, latest) &&
      !isElbowArrow(latest) &&
      isPropertyEditable(latest, property, elementsMap, getChildrenByFrameId)
    ) {
      editablePairs.push({ original, latest });
    }
  }

  if (editablePairs.length === 0) {
    return;
  }

  // Pass 1: rotate all editable elements and their non-arrow bound labels
  // without triggering intermediate bound-arrow re-routes or observer updates.
  for (const { original, latest } of editablePairs) {
    let nextAngle;
    if (nextValue !== undefined) {
      nextAngle = degreesToRadians(nextValue as Degrees);
    } else {
      const originalAngleInDegrees =
        Math.round(radiansToDegrees(original.angle) * 100) / 100;
      const changeInDegrees = Math.round(accumulatedChange);
      let nextAngleInDegrees = (originalAngleInDegrees + changeInDegrees) % 360;
      if (shouldChangeByStepSize) {
        nextAngleInDegrees = getStepSizedValue(nextAngleInDegrees, STEP_SIZE);
      }

      nextAngleInDegrees =
        nextAngleInDegrees < 0 ? nextAngleInDegrees + 360 : nextAngleInDegrees;

      nextAngle = degreesToRadians(nextAngleInDegrees as Degrees);
    }

    scene.mutateElement(
      latest,
      { angle: nextAngle },
      { informMutation: false, isDragging: false },
    );

    const boundTextElement = getBoundTextElement(latest, elementsMap);
    if (boundTextElement && !isArrowElement(latest)) {
      const { x, y } = computeBoundTextPosition(
        latest,
        boundTextElement,
        elementsMap,
      );
      scene.mutateElement(
        boundTextElement,
        { angle: nextAngle, x, y },
        { informMutation: false, isDragging: false },
      );
    }
  }

  // Pass 2: update rotated arrows' own bindings, then re-route bound arrows
  // attached to rotated bindable shapes once against final rotated angles.
  const rotatedElements = editablePairs.map((pair) => pair.latest);
  const updatedArrowIds = new Set<ExcalidrawElement["id"]>();

  for (const latest of rotatedElements) {
    if (isArrowElement(latest)) {
      updateBindings(latest, scene, app.state, {
        renderEnvironment: app.renderEnvironment,
      });
    }
  }

  for (const latest of rotatedElements) {
    if (!isArrowElement(latest)) {
      updateBoundElements(latest, scene, {
        simultaneouslyUpdated: rotatedElements,
        renderEnvironment: app.renderEnvironment,
        informMutation: false,
        updatedArrowIds,
      });
    }
  }

  scene.triggerUpdate();
};

const MultiAngle = ({
  elements,
  scene,
  appState,
  property,
}: MultiAngleProps) => {
  const elementsMap = scene.getNonDeletedElementsMap();
  const getChildrenByFrameId = () =>
    getSceneChildrenByFrameId(scene, elementsMap);
  const editableLatestIndividualElements = elements.filter(
    (el) =>
      !isSelectedViaGroup(appState, el) &&
      !isElbowArrow(el) &&
      isPropertyEditable(el, "angle", elementsMap, getChildrenByFrameId),
  );
  const angles = editableLatestIndividualElements.map(
    (el) => Math.round((radiansToDegrees(el.angle) % 360) * 100) / 100,
  );
  const value = new Set(angles).size === 1 ? angles[0] : "Mixed";

  const editable = editableLatestIndividualElements.length > 0;

  return (
    <DragInput
      label="A"
      icon={angleIcon}
      value={value}
      elements={elements}
      dragInputCallback={handleDegreeChange}
      editable={editable}
      appState={appState}
      scene={scene}
      property={property}
    />
  );
};

export default MultiAngle;
