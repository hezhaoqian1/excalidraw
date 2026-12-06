import { pointFrom, pointRotateRads } from "@excalidraw/math";

import { isTextElement } from "@excalidraw/element";

import { getCommonBounds } from "@excalidraw/element";

import type {
  ElementsMap,
  ExcalidrawElement,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";

import type { Scene } from "@excalidraw/element";

import StatsDragInput from "./DragInput";
import {
  getAtomicUnits,
  getElementsInAtomicUnit,
  getSceneChildrenByFrameId,
  getStepSizedValue,
  isPropertyEditable,
  isStatsElementLocked,
  moveElementsWithBindings,
  STEP_SIZE,
} from "./utils";

import type { DragInputCallbackType } from "./DragInput";
import type { AtomicUnit, MoveTarget } from "./utils";
import type { AppState } from "../../types";

interface MultiPositionProps {
  property: "x" | "y";
  elements: readonly NonDeletedExcalidrawElement[];
  elementsMap: ElementsMap;
  atomicUnits: AtomicUnit[];
  scene: Scene;
  appState: AppState;
}

const getElementTopLeft = (element: NonDeletedExcalidrawElement) => {
  const cx = element.x + element.width / 2;
  const cy = element.y + element.height / 2;
  return pointRotateRads(
    pointFrom(element.x, element.y),
    pointFrom(cx, cy),
    element.angle,
  );
};

const collectGroupTargets = (
  nextX: number,
  nextY: number,
  originalElements: readonly NonDeletedExcalidrawElement[],
  elementsMap: ElementsMap,
  getChildrenByFrameId?: () => ReturnType<typeof getSceneChildrenByFrameId>,
): MoveTarget[] => {
  const [x1, y1] = getCommonBounds(originalElements);
  const offsetX = nextX - x1;
  const offsetY = nextY - y1;
  const targets: MoveTarget[] = [];

  for (let i = 0; i < originalElements.length; i++) {
    const origElement = originalElements[i];
    const latestElement = elementsMap.get(origElement.id);
    if (
      !latestElement ||
      isStatsElementLocked(latestElement, elementsMap, getChildrenByFrameId)
    ) {
      continue;
    }

    // bound texts are moved with their containers
    if (!isTextElement(latestElement) || !latestElement.containerId) {
      const [topLeftX, topLeftY] = getElementTopLeft(origElement);
      targets.push({
        originalElement: origElement,
        newTopLeftX: topLeftX + offsetX,
        newTopLeftY: topLeftY + offsetY,
      });
    }
  }

  return targets;
};

const handlePositionChange: DragInputCallbackType<
  MultiPositionProps["property"]
> = ({
  accumulatedChange,
  originalElements,
  originalElementsMap,
  shouldChangeByStepSize,
  nextValue,
  property,
  scene,
  originalAppState,
  app,
}) => {
  const elementsMap = scene.getNonDeletedElementsMap();
  const getChildrenByFrameId = () =>
    getSceneChildrenByFrameId(scene, elementsMap);

  if (nextValue !== undefined) {
    const moveTargets: MoveTarget[] = [];
    for (const atomicUnit of getAtomicUnits(
      originalElements,
      originalAppState,
    )) {
      const elementsInUnit = getElementsInAtomicUnit(
        atomicUnit,
        elementsMap,
        originalElementsMap,
      );

      if (elementsInUnit.length > 1) {
        if (
          elementsInUnit.some(
            (el) =>
              !isPropertyEditable(
                el.latest,
                property,
                elementsMap,
                getChildrenByFrameId,
              ),
          )
        ) {
          continue;
        }
        const unitOriginals = elementsInUnit.map((el) => el.original);
        const [x1, y1] = getCommonBounds(unitOriginals);
        const newTopLeftX = property === "x" ? nextValue : x1;
        const newTopLeftY = property === "y" ? nextValue : y1;

        moveTargets.push(
          ...collectGroupTargets(
            newTopLeftX,
            newTopLeftY,
            unitOriginals,
            elementsMap,
            getChildrenByFrameId,
          ),
        );
      } else {
        const origElement = elementsInUnit[0]?.original;
        const latestElement = elementsInUnit[0]?.latest;
        if (
          origElement &&
          latestElement &&
          isPropertyEditable(
            latestElement,
            property,
            elementsMap,
            getChildrenByFrameId,
          )
        ) {
          const [topLeftX, topLeftY] = getElementTopLeft(origElement);
          const newTopLeftX = property === "x" ? nextValue : topLeftX;
          const newTopLeftY = property === "y" ? nextValue : topLeftY;
          moveTargets.push({
            originalElement: origElement,
            newTopLeftX,
            newTopLeftY,
          });
        }
      }
    }

    moveElementsWithBindings(
      moveTargets,
      scene,
      app.state,
      originalElementsMap,
      true,
      app.renderEnvironment,
    );
    return;
  }

  const change = shouldChangeByStepSize
    ? getStepSizedValue(accumulatedChange, STEP_SIZE)
    : accumulatedChange;
  const roundedChange = Math.round(change);

  const changeInTopX = property === "x" ? roundedChange : 0;
  const changeInTopY = property === "y" ? roundedChange : 0;

  const moveTargets: MoveTarget[] = [];
  for (const atomicUnit of getAtomicUnits(originalElements, originalAppState)) {
    const elementsInUnit = getElementsInAtomicUnit(
      atomicUnit,
      elementsMap,
      originalElementsMap,
    );
    if (
      elementsInUnit.length === 0 ||
      elementsInUnit.some(
        (el) =>
          !isPropertyEditable(
            el.latest,
            property,
            elementsMap,
            getChildrenByFrameId,
          ),
      )
    ) {
      continue;
    }
    for (const {
      original: origElement,
      latest: latestElement,
    } of elementsInUnit) {
      if (isTextElement(latestElement) && latestElement.containerId) {
        continue;
      }
      const [topLeftX, topLeftY] = getElementTopLeft(origElement);
      moveTargets.push({
        originalElement: origElement,
        newTopLeftX: topLeftX + changeInTopX,
        newTopLeftY: topLeftY + changeInTopY,
      });
    }
  }

  moveElementsWithBindings(
    moveTargets,
    scene,
    app.state,
    originalElementsMap,
    true,
    app.renderEnvironment,
  );
};

const MultiPosition = ({
  property,
  elements,
  elementsMap,
  atomicUnits,
  scene,
  appState,
}: MultiPositionProps) => {
  // Do not memoize on `elementsMap` alone: Scene.mutateElement updates elements
  // in place without replacing the Map or `atomicUnits` references.
  const positions = atomicUnits
    .map((atomicUnit) => {
      const elementsInUnit = Object.keys(atomicUnit)
        .map((id) => elementsMap.get(id))
        .filter((el) => el !== undefined) as ExcalidrawElement[];
      if (elementsInUnit.length === 0) {
        return null;
      }

      // we're dealing with a group
      if (elementsInUnit.length > 1) {
        const [x1, y1] = getCommonBounds(elementsInUnit);
        return Math.round((property === "x" ? x1 : y1) * 100) / 100;
      }

      const [el] = elementsInUnit;
      const [cx, cy] = [el.x + el.width / 2, el.y + el.height / 2];

      const [topLeftX, topLeftY] = pointRotateRads(
        pointFrom(el.x, el.y),
        pointFrom(cx, cy),
        el.angle,
      );

      return Math.round((property === "x" ? topLeftX : topLeftY) * 100) / 100;
    })
    .filter((pos): pos is number => pos !== null);

  const value = new Set(positions).size === 1 ? positions[0] : "Mixed";
  // Do not memoize on `elementsMap` alone: Scene.mutateElement updates elements
  // in place without replacing the Map reference (e.g. toggling a frame's lock).
  const getChildrenByFrameId = () =>
    getSceneChildrenByFrameId(scene, elementsMap);
  const editable = atomicUnits.some((atomicUnit) => {
    const elementsInUnit = Object.keys(atomicUnit)
      .map((id) => elementsMap.get(id))
      .filter((el) => el !== undefined) as ExcalidrawElement[];
    return (
      elementsInUnit.length > 0 &&
      elementsInUnit.every((el) =>
        isPropertyEditable(el, property, elementsMap, getChildrenByFrameId),
      )
    );
  });

  return (
    <StatsDragInput
      label={property === "x" ? "X" : "Y"}
      elements={elements}
      dragInputCallback={handlePositionChange}
      value={value}
      editable={editable}
      property={property}
      scene={scene}
      appState={appState}
    />
  );
};

export default MultiPosition;
