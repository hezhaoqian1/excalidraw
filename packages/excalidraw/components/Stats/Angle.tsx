import { degreesToRadians, radiansToDegrees } from "@excalidraw/math";

import {
  computeBoundTextPosition,
  getBoundTextElement,
} from "@excalidraw/element";
import {
  isArrowElement,
  isElbowArrow,
  isFrameLikeElement,
} from "@excalidraw/element";

import { updateBindings } from "@excalidraw/element";

import type { Degrees } from "@excalidraw/math";

import type { NonDeletedExcalidrawElement } from "@excalidraw/element/types";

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

interface AngleProps {
  element: NonDeletedExcalidrawElement;
  scene: Scene;
  appState: AppState;
  property: "angle";
  isElementLocked?: boolean;
}

const STEP_SIZE = 15;

const handleDegreeChange: DragInputCallbackType<AngleProps["property"]> = ({
  accumulatedChange,
  originalElements,
  shouldChangeByStepSize,
  nextValue,
  scene,
  app,
}) => {
  const elementsMap = scene.getNonDeletedElementsMap();
  const origElement = originalElements[0];
  if (origElement && !isElbowArrow(origElement)) {
    const latestElement = elementsMap.get(origElement.id);
    if (
      !latestElement ||
      !isPropertyEditable(latestElement, "angle", elementsMap, () =>
        getSceneChildrenByFrameId(scene, elementsMap),
      )
    ) {
      return;
    }

    if (nextValue !== undefined) {
      const nextAngle = degreesToRadians(nextValue as Degrees);
      scene.mutateElement(latestElement, {
        angle: nextAngle,
      });
      updateBindings(latestElement, scene, app.state, {
        renderEnvironment: app.renderEnvironment,
      });

      const boundTextElement = getBoundTextElement(latestElement, elementsMap);
      if (boundTextElement && !isArrowElement(latestElement)) {
        const { x, y } = computeBoundTextPosition(
          latestElement,
          boundTextElement,
          elementsMap,
        );
        scene.mutateElement(boundTextElement, { angle: nextAngle, x, y });
      }

      return;
    }

    const originalAngleInDegrees =
      Math.round(radiansToDegrees(origElement.angle) * 100) / 100;
    const changeInDegrees = Math.round(accumulatedChange);
    let nextAngleInDegrees = (originalAngleInDegrees + changeInDegrees) % 360;
    if (shouldChangeByStepSize) {
      nextAngleInDegrees = getStepSizedValue(nextAngleInDegrees, STEP_SIZE);
    }

    nextAngleInDegrees =
      nextAngleInDegrees < 0 ? nextAngleInDegrees + 360 : nextAngleInDegrees;

    const nextAngle = degreesToRadians(nextAngleInDegrees as Degrees);

    scene.mutateElement(latestElement, {
      angle: nextAngle,
    });
    updateBindings(latestElement, scene, app.state, {
      renderEnvironment: app.renderEnvironment,
    });

    const boundTextElement = getBoundTextElement(latestElement, elementsMap);
    if (boundTextElement && !isArrowElement(latestElement)) {
      const { x, y } = computeBoundTextPosition(
        latestElement,
        boundTextElement,
        elementsMap,
      );
      scene.mutateElement(boundTextElement, { angle: nextAngle, x, y });
    }
  }
};

const Angle = ({
  element,
  scene,
  appState,
  property,
  isElementLocked,
}: AngleProps) => {
  const editable = isFrameLikeElement(element)
    ? false
    : isElementLocked !== undefined
    ? !isElementLocked
    : (() => {
        const elementsMap = scene.getNonDeletedElementsMap();
        return isPropertyEditable(element, "angle", elementsMap, () =>
          getSceneChildrenByFrameId(scene, elementsMap),
        );
      })();

  return (
    <DragInput
      label="A"
      icon={angleIcon}
      value={Math.round((radiansToDegrees(element.angle) % 360) * 100) / 100}
      elements={[element]}
      dragInputCallback={handleDegreeChange}
      editable={editable}
      scene={scene}
      appState={appState}
      property={property}
    />
  );
};

export default Angle;
