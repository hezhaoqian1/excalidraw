import { arrayToMap } from "@excalidraw/common";

import {
  newArrowElement,
  newElement,
  newFrameElement,
  newTextElement,
} from "../src/newElement";
import {
  getSelectedElements,
  makeNextSelectedElementIds,
} from "../src/selection";

describe("makeNextSelectedElementIds", () => {
  const _makeNextSelectedElementIds = (
    selectedElementIds: { [id: string]: true },
    prevSelectedElementIds: { [id: string]: true },
    expectUpdated: boolean,
  ) => {
    const ret = makeNextSelectedElementIds(selectedElementIds, {
      selectedElementIds: prevSelectedElementIds,
    });
    expect(ret === selectedElementIds).toBe(expectUpdated);
  };
  it("should return prevState selectedElementIds if no change", () => {
    _makeNextSelectedElementIds({}, {}, false);
    _makeNextSelectedElementIds({ 1: true }, { 1: true }, false);
    _makeNextSelectedElementIds(
      { 1: true, 2: true },
      { 1: true, 2: true },
      false,
    );
  });
  it("should return new selectedElementIds if changed", () => {
    // _makeNextSelectedElementIds({ 1: true }, { 1: false }, true);
    _makeNextSelectedElementIds({ 1: true }, {}, true);
    _makeNextSelectedElementIds({}, { 1: true }, true);
    _makeNextSelectedElementIds({ 1: true }, { 2: true }, true);
    _makeNextSelectedElementIds({ 1: true }, { 1: true, 2: true }, true);
    _makeNextSelectedElementIds(
      { 1: true, 2: true },
      { 1: true, 3: true },
      true,
    );
  });
});

describe("getSelectedElements frame & bound text invariants (#82)", () => {
  it("includes frameId: null bound labels of framed arrows, avoids duplicates, and skips deleted tombstones", () => {
    const frame = {
      ...newFrameElement({ x: 0, y: 0, width: 300, height: 200 }),
      id: "sel-frame",
    };
    const rect = {
      ...newElement({
        type: "rectangle",
        x: 20,
        y: 20,
        width: 80,
        height: 40,
        frameId: frame.id,
        boundElements: [{ id: "sel-rect-label", type: "text" as const }],
      }),
      id: "sel-rect",
    };
    const rectLabel = {
      ...newTextElement({
        x: 30,
        y: 30,
        text: "box",
        containerId: rect.id,
        frameId: frame.id,
      }),
      id: "sel-rect-label",
    };
    const arrow = {
      ...newArrowElement({
        type: "arrow",
        x: 120,
        y: 40,
        width: 100,
        height: 0,
        frameId: frame.id,
        boundElements: [{ id: "sel-arrow-label", type: "text" as const }],
      }),
      id: "sel-arrow",
    };
    const arrowLabel = {
      ...newTextElement({
        x: 150,
        y: 30,
        text: "edge",
        containerId: arrow.id,
        frameId: null,
      }),
      id: "sel-arrow-label",
    };
    const deletedChild = {
      ...newElement({
        type: "rectangle",
        x: 20,
        y: 120,
        width: 40,
        height: 40,
        frameId: frame.id,
      }),
      id: "sel-deleted-child",
      isDeleted: true,
    };
    const arrowWithDeletedLabel = {
      ...newArrowElement({
        type: "arrow",
        x: 120,
        y: 140,
        width: 80,
        height: 0,
        frameId: frame.id,
        boundElements: [
          { id: "sel-deleted-arrow-label", type: "text" as const },
        ],
      }),
      id: "sel-arrow-2",
    };
    const deletedArrowLabel = {
      ...newTextElement({
        x: 150,
        y: 130,
        text: "gone",
        containerId: arrowWithDeletedLabel.id,
        frameId: null,
      }),
      id: "sel-deleted-arrow-label",
      isDeleted: true,
    };

    const allElements = [
      rect,
      rectLabel,
      arrow,
      deletedChild,
      arrowWithDeletedLabel,
      frame,
      arrowLabel,
      deletedArrowLabel,
    ];

    for (const source of [allElements, arrayToMap(allElements)]) {
      const selected = getSelectedElements(
        source,
        { selectedElementIds: { [frame.id]: true } },
        { includeBoundTextElement: true, includeElementsInFrames: true },
      );
      expect(selected.map((el) => el.id)).toEqual([
        rect.id,
        rectLabel.id,
        arrow.id,
        arrowLabel.id,
        arrowWithDeletedLabel.id,
        frame.id,
      ]);
      expect(selected.every((el) => !el.isDeleted)).toBe(true);
    }
  });
});
