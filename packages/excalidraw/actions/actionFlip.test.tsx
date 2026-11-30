import {
  CaptureUpdateAction,
  LinearElementEditor,
  updateElbowArrowPoints,
} from "@excalidraw/element";
import { pointFrom } from "@excalidraw/math";

import type { LocalPoint } from "@excalidraw/math";
import type {
  ExcalidrawArrowElement,
  ExcalidrawElbowArrowElement,
  ExcalidrawTextElement,
  NonDeleted,
} from "@excalidraw/element/types";

import { Excalidraw } from "../index";
import { API } from "../tests/helpers/api";
import { act, render } from "../tests/test-utils";

import { actionFlipHorizontal, actionFlipVertical } from "./actionFlip";

const { h } = window;

describe("flipping re-centers selection", () => {
  it("elbow arrow touches group selection side yet it remains in place after multiple moves", async () => {
    const elements = [
      API.createElement({
        type: "rectangle",
        id: "rec1",
        x: 100,
        y: 100,
        width: 100,
        height: 100,
        boundElements: [{ id: "arr", type: "arrow" }],
      }),
      API.createElement({
        type: "rectangle",
        id: "rec2",
        x: 220,
        y: 250,
        width: 100,
        height: 100,
        boundElements: [{ id: "arr", type: "arrow" }],
      }),
      API.createElement({
        type: "arrow",
        id: "arr",
        x: 149.9,
        y: 95,
        width: 156,
        height: 239.9,
        startBinding: {
          elementId: "rec1",
          fixedPoint: [0.49, -0.05],
          mode: "orbit",
        },
        endBinding: {
          elementId: "rec2",
          fixedPoint: [-0.05, 0.49],
          mode: "orbit",
        },
        startArrowhead: null,
        endArrowhead: "arrow",
        fixedSegments: null,
        points: [
          pointFrom(0, 0),
          pointFrom(0, -35),
          pointFrom(-90, -35),
          pointFrom(-90, 204),
          pointFrom(66, 204),
        ],
        elbowed: true,
      }),
    ];
    await render(<Excalidraw initialData={{ elements }} />);

    API.setSelectedElements(elements);

    expect(Object.keys(h.state.selectedElementIds).length).toBe(3);

    API.executeAction(actionFlipHorizontal);
    API.executeAction(actionFlipHorizontal);
    API.executeAction(actionFlipHorizontal);
    API.executeAction(actionFlipHorizontal);

    const rec1 = h.elements.find((el) => el.id === "rec1")!;
    expect(rec1.x).toBeCloseTo(100, 0);
    expect(rec1.y).toBeCloseTo(101, 0);

    const rec2 = h.elements.find((el) => el.id === "rec2")!;
    expect(rec2.x).toBeCloseTo(220, 0);
    expect(rec2.y).toBeCloseTo(251, 0);
  });

  it("re-routes unselected bound arrows after post-flip re-centering so they never detach by (-diffX, -diffY)", async () => {
    const rec1 = API.createElement({
      type: "rectangle",
      id: "flip-rec1",
      x: 100,
      y: 100,
      width: 100,
      height: 100,
      boundElements: [
        { id: "flip-selected-elbow", type: "arrow" },
        { id: "flip-unselected-ext", type: "arrow" },
        { id: "flip-unselected-between", type: "arrow" },
      ],
    });
    const rec2 = API.createElement({
      type: "rectangle",
      id: "flip-rec2",
      x: 220,
      y: 250,
      width: 100,
      height: 100,
      boundElements: [
        { id: "flip-selected-elbow", type: "arrow" },
        { id: "flip-unselected-between", type: "arrow" },
      ],
    });
    // Selected elbow arrow protruding far past selection bbox forces a large non-zero [diffX, diffY] on flip re-center
    const selectedElbow = API.createElement({
      type: "arrow",
      id: "flip-selected-elbow",
      x: 149.9,
      y: 95,
      width: 156,
      height: 239.9,
      startBinding: {
        elementId: "flip-rec1",
        fixedPoint: [0.49, -0.05],
        mode: "orbit",
      },
      endBinding: {
        elementId: "flip-rec2",
        fixedPoint: [-0.05, 0.49],
        mode: "orbit",
      },
      startArrowhead: null,
      endArrowhead: "arrow",
      fixedSegments: null,
      points: [
        pointFrom(0, 0),
        pointFrom(0, -35),
        pointFrom(-240, -35),
        pointFrom(-240, 204),
        pointFrom(66, 204),
      ],
      elbowed: true,
    });
    const anchor = API.createElement({
      type: "rectangle",
      id: "flip-anchor",
      x: 520,
      y: 100,
      width: 100,
      height: 100,
      boundElements: [{ id: "flip-unselected-ext", type: "arrow" }],
    });
    const unselectedExtArrow = API.createElement({
      type: "arrow",
      id: "flip-unselected-ext",
      x: 205,
      y: 150,
      width: 310,
      height: 0,
      startBinding: {
        elementId: "flip-rec1",
        fixedPoint: [1.05, 0.5],
        mode: "orbit",
      },
      endBinding: {
        elementId: "flip-anchor",
        fixedPoint: [-0.05, 0.5],
        mode: "orbit",
      },
      points: [pointFrom(0, 0), pointFrom(310, 0)],
    });
    const unselectedBetweenElbow = API.createElement({
      type: "arrow",
      id: "flip-unselected-between",
      x: 200,
      y: 150,
      width: 70,
      height: 100,
      startBinding: {
        elementId: "flip-rec1",
        fixedPoint: [1.05, 0.5],
        mode: "orbit",
      },
      endBinding: {
        elementId: "flip-rec2",
        fixedPoint: [0.5, -0.05],
        mode: "orbit",
      },
      elbowed: true,
      points: [pointFrom(0, 0), pointFrom(70, 0), pointFrom(70, 100)],
    });

    await render(
      <Excalidraw
        initialData={{
          elements: [
            rec1,
            rec2,
            selectedElbow,
            anchor,
            unselectedExtArrow,
            unselectedBetweenElbow,
          ],
        }}
      />,
    );

    // Select only [rec1, rec2, selectedElbow]; extArrow & betweenElbow are UNSELECTED
    API.setSelectedElements([rec1, rec2, selectedElbow]);
    API.executeAction(actionFlipHorizontal);

    const elementsMap = h.scene.getNonDeletedElementsMap();
    const rec1After = elementsMap.get("flip-rec1")!;
    const rec2After = elementsMap.get("flip-rec2")!;
    const anchorAfter = elementsMap.get("flip-anchor")!;
    const extAfter = elementsMap.get(
      "flip-unselected-ext",
    ) as NonDeleted<ExcalidrawArrowElement>;
    const betweenAfter = elementsMap.get(
      "flip-unselected-between",
    ) as NonDeleted<ExcalidrawArrowElement>;

    const distToRect = (
      pt: readonly [number, number],
      rect: { x: number; y: number; width: number; height: number },
    ) => {
      const dx = Math.max(rect.x - pt[0], 0, pt[0] - (rect.x + rect.width));
      const dy = Math.max(rect.y - pt[1], 0, pt[1] - (rect.y + rect.height));
      return Math.hypot(dx, dy);
    };

    const extStart = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      extAfter,
      0,
      elementsMap,
    );
    const extEnd = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      extAfter,
      -1,
      elementsMap,
    );
    expect(distToRect(extStart, rec1After)).toBeLessThanOrEqual(8);
    expect(distToRect(extEnd, anchorAfter)).toBeLessThanOrEqual(8);

    const betweenStart = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      betweenAfter,
      0,
      elementsMap,
    );
    const betweenEnd = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      betweenAfter,
      -1,
      elementsMap,
    );
    expect(distToRect(betweenStart, rec1After)).toBeLessThanOrEqual(8);
    expect(distToRect(betweenEnd, rec2After)).toBeLessThanOrEqual(8);
  });
});

describe("flipping arrowheads", () => {
  beforeEach(async () => {
    await render(<Excalidraw />);
  });

  it("flipping bound arrow should flip arrowheads only", () => {
    const rect = API.createElement({
      type: "rectangle",
      boundElements: [{ type: "arrow", id: "arrow1" }],
    });
    const arrow = API.createElement({
      type: "arrow",
      id: "arrow1",
      startArrowhead: "arrow",
      endArrowhead: null,
      endBinding: {
        elementId: rect.id,
        fixedPoint: [0.5, 0.5],
        mode: "orbit",
      },
    });

    API.setElements([rect, arrow]);
    API.setSelectedElements([arrow]);

    expect(API.getElement(arrow).startArrowhead).toBe("arrow");
    expect(API.getElement(arrow).endArrowhead).toBe(null);

    API.executeAction(actionFlipHorizontal);
    expect(API.getElement(arrow).startArrowhead).toBe(null);
    expect(API.getElement(arrow).endArrowhead).toBe("arrow");

    API.executeAction(actionFlipHorizontal);
    expect(API.getElement(arrow).startArrowhead).toBe("arrow");
    expect(API.getElement(arrow).endArrowhead).toBe(null);

    API.executeAction(actionFlipVertical);
    expect(API.getElement(arrow).startArrowhead).toBe(null);
    expect(API.getElement(arrow).endArrowhead).toBe("arrow");
  });

  it("flipping bound arrow should flip arrowheads only 2", () => {
    const rect = API.createElement({
      type: "rectangle",
      boundElements: [{ type: "arrow", id: "arrow1" }],
    });
    const rect2 = API.createElement({
      type: "rectangle",
      boundElements: [{ type: "arrow", id: "arrow1" }],
    });
    const arrow = API.createElement({
      type: "arrow",
      id: "arrow1",
      startArrowhead: "arrow",
      endArrowhead: "circle",
      startBinding: {
        elementId: rect.id,
        fixedPoint: [0.5, 0.5],
        mode: "orbit",
      },
      endBinding: {
        elementId: rect2.id,
        fixedPoint: [0.5, 0.5],
        mode: "orbit",
      },
    });

    API.setElements([rect, rect2, arrow]);
    API.setSelectedElements([arrow]);

    expect(API.getElement(arrow).startArrowhead).toBe("arrow");
    expect(API.getElement(arrow).endArrowhead).toBe("circle");

    API.executeAction(actionFlipHorizontal);
    expect(API.getElement(arrow).startArrowhead).toBe("circle");
    expect(API.getElement(arrow).endArrowhead).toBe("arrow");

    API.executeAction(actionFlipVertical);
    expect(API.getElement(arrow).startArrowhead).toBe("arrow");
    expect(API.getElement(arrow).endArrowhead).toBe("circle");
  });

  it("flipping unbound arrow shouldn't flip arrowheads", () => {
    const arrow = API.createElement({
      type: "arrow",
      id: "arrow1",
      startArrowhead: "arrow",
      endArrowhead: "circle",
    });

    API.setElements([arrow]);
    API.setSelectedElements([arrow]);

    expect(API.getElement(arrow).startArrowhead).toBe("arrow");
    expect(API.getElement(arrow).endArrowhead).toBe("circle");

    API.executeAction(actionFlipHorizontal);
    expect(API.getElement(arrow).startArrowhead).toBe("arrow");
    expect(API.getElement(arrow).endArrowhead).toBe("circle");
  });

  it("flipping bound arrow shouldn't flip arrowheads if selected alongside non-arrow eleemnt", () => {
    const rect = API.createElement({
      type: "rectangle",
      boundElements: [{ type: "arrow", id: "arrow1" }],
    });
    const arrow = API.createElement({
      type: "arrow",
      id: "arrow1",
      startArrowhead: "arrow",
      endArrowhead: null,
      endBinding: {
        elementId: rect.id,
        fixedPoint: [0.5, 0.5],
        mode: "orbit",
      },
    });

    API.setElements([rect, arrow]);
    API.setSelectedElements([rect, arrow]);

    expect(API.getElement(arrow).startArrowhead).toBe("arrow");
    expect(API.getElement(arrow).endArrowhead).toBe(null);

    API.executeAction(actionFlipHorizontal);
    expect(API.getElement(arrow).startArrowhead).toBe("arrow");
    expect(API.getElement(arrow).endArrowhead).toBe(null);
  });

  it("flipping a labeled bound simple or elbow arrow reverses arrowheads without unbinding and supports clean Undo (#68)", () => {
    // Part A: labeled bound simple arrow
    const r1 = API.createElement({
      type: "rectangle",
      id: "fl-r1",
      x: 0,
      y: 0,
      width: 100,
      height: 80,
      boundElements: [{ type: "arrow", id: "fl-simple" }],
    });
    const r2 = API.createElement({
      type: "rectangle",
      id: "fl-r2",
      x: 300,
      y: 0,
      width: 100,
      height: 80,
      boundElements: [{ type: "arrow", id: "fl-simple" }],
    });
    const simpleArrow = API.createElement({
      type: "arrow",
      id: "fl-simple",
      x: 106,
      y: 40,
      width: 188,
      height: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(188, 0)],
      startArrowhead: "arrow",
      endArrowhead: null,
      startBinding: {
        elementId: "fl-r1",
        fixedPoint: [1, 0.5],
        mode: "orbit",
      },
      endBinding: {
        elementId: "fl-r2",
        fixedPoint: [0, 0.5],
        mode: "orbit",
      },
      boundElements: [{ type: "text", id: "fl-simple-label" }],
    });
    const simpleLabel = API.createElement({
      type: "text",
      id: "fl-simple-label",
      containerId: "fl-simple",
      x: 180,
      y: 28,
      width: 40,
      height: 25,
      text: "HTTP",
    });

    API.updateScene({
      elements: [r1, r2, simpleArrow, simpleLabel],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    API.setSelectedElements([h.scene.getNonDeletedElement("fl-simple")!]);

    API.executeAction(actionFlipHorizontal);

    const afterSimple = h.scene.getNonDeletedElement(
      "fl-simple",
    ) as ExcalidrawArrowElement;
    const afterR1 = h.scene.getNonDeletedElement("fl-r1")!;
    const afterR2 = h.scene.getNonDeletedElement("fl-r2")!;
    const afterLabel = h.scene.getNonDeletedElement(
      "fl-simple-label",
    ) as ExcalidrawTextElement;

    expect(afterSimple.startArrowhead).toBeNull();
    expect(afterSimple.endArrowhead).toBe("arrow");
    expect(afterSimple.startBinding?.elementId).toBe("fl-r1");
    expect(afterSimple.endBinding?.elementId).toBe("fl-r2");
    expect(afterR1.boundElements).toEqual([{ type: "arrow", id: "fl-simple" }]);
    expect(afterR2.boundElements).toEqual([{ type: "arrow", id: "fl-simple" }]);
    expect(afterSimple.points).toEqual([
      pointFrom<LocalPoint>(0, 0),
      pointFrom<LocalPoint>(188, 0),
    ]);
    expect(afterLabel.containerId).toBe("fl-simple");

    // Flip vertical also swaps arrowheads back cleanly
    API.executeAction(actionFlipVertical);
    const afterVertical = h.scene.getNonDeletedElement(
      "fl-simple",
    ) as ExcalidrawArrowElement;
    expect(afterVertical.startArrowhead).toBe("arrow");
    expect(afterVertical.endArrowhead).toBeNull();
    expect(afterVertical.startBinding?.elementId).toBe("fl-r1");
    expect(afterVertical.endBinding?.elementId).toBe("fl-r2");

    // Part B: labeled bound elbow arrow + single-step Undo
    const e1 = API.createElement({
      type: "rectangle",
      id: "fl-e1",
      x: 0,
      y: 200,
      width: 100,
      height: 80,
      boundElements: [{ type: "arrow", id: "fl-elbow" }],
    });
    const e2 = API.createElement({
      type: "rectangle",
      id: "fl-e2",
      x: 320,
      y: 340,
      width: 100,
      height: 80,
      boundElements: [{ type: "arrow", id: "fl-elbow" }],
    });
    const elbowArrow = API.createElement({
      type: "arrow",
      id: "fl-elbow",
      elbowed: true,
      x: 106,
      y: 240,
      width: 208,
      height: 140,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(208, 140)],
      startArrowhead: null,
      endArrowhead: "arrow",
      startBinding: {
        elementId: "fl-e1",
        fixedPoint: [1.06, 0.5001],
        mode: "orbit",
      },
      endBinding: {
        elementId: "fl-e2",
        fixedPoint: [-0.06, 0.5001],
        mode: "orbit",
      },
      boundElements: [{ type: "text", id: "fl-elbow-label" }],
    });
    const elbowLabel = API.createElement({
      type: "text",
      id: "fl-elbow-label",
      containerId: "fl-elbow",
      x: 180,
      y: 295,
      width: 120,
      height: 25,
      text: "route label",
    });

    API.updateScene({
      elements: [e1, e2, elbowArrow, elbowLabel],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    act(() => {
      const liveElbow = h.scene.getNonDeletedElement(
        "fl-elbow",
      ) as ExcalidrawElbowArrowElement;
      h.scene.mutateElement(
        liveElbow,
        updateElbowArrowPoints(liveElbow, h.scene.getNonDeletedElementsMap(), {
          points: liveElbow.points,
        }),
      );
    });
    API.updateScene({
      elements: h.scene.getElementsIncludingDeleted(),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });

    API.setSelectedElements([h.scene.getNonDeletedElement("fl-elbow")!]);
    API.executeAction(actionFlipHorizontal);

    const afterElbow = h.scene.getNonDeletedElement(
      "fl-elbow",
    ) as ExcalidrawElbowArrowElement;
    expect(afterElbow.startArrowhead).toBe("arrow");
    expect(afterElbow.endArrowhead).toBeNull();
    expect(afterElbow.startBinding?.elementId).toBe("fl-e1");
    expect(afterElbow.endBinding?.elementId).toBe("fl-e2");

    // Undo restores original elbow arrowheads cleanly
    API.executeAction(h.app.actionManager.actions.undo);
    const undoneElbow = h.scene.getNonDeletedElement(
      "fl-elbow",
    ) as ExcalidrawElbowArrowElement;
    expect(undoneElbow.startArrowhead).toBeNull();
    expect(undoneElbow.endArrowhead).toBe("arrow");
    expect(undoneElbow.startBinding?.elementId).toBe("fl-e1");
    expect(undoneElbow.endBinding?.elementId).toBe("fl-e2");
  });

  it("handles multiple labeled bound arrows, mixed shape+labeled-arrow selection, and empty selection cleanly (#68)", () => {
    const r1 = API.createElement({
      type: "rectangle",
      id: "mf-r1",
      x: 0,
      y: 0,
      width: 100,
      height: 80,
      boundElements: [
        { type: "arrow", id: "mf-a1" },
        { type: "arrow", id: "mf-a2" },
      ],
    });
    const r2 = API.createElement({
      type: "rectangle",
      id: "mf-r2",
      x: 300,
      y: 0,
      width: 100,
      height: 80,
      boundElements: [
        { type: "arrow", id: "mf-a1" },
        { type: "arrow", id: "mf-a2" },
      ],
    });
    const a1 = API.createElement({
      type: "arrow",
      id: "mf-a1",
      x: 106,
      y: 25,
      width: 188,
      height: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(188, 0)],
      startArrowhead: "arrow",
      endArrowhead: null,
      startBinding: { elementId: "mf-r1", fixedPoint: [1, 0.3], mode: "orbit" },
      endBinding: { elementId: "mf-r2", fixedPoint: [0, 0.3], mode: "orbit" },
      boundElements: [{ type: "text", id: "mf-l1" }],
    });
    const l1 = API.createElement({
      type: "text",
      id: "mf-l1",
      containerId: "mf-a1",
      x: 180,
      y: 12,
      width: 40,
      height: 25,
      text: "req",
    });
    const a2 = API.createElement({
      type: "arrow",
      id: "mf-a2",
      x: 106,
      y: 60,
      width: 188,
      height: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(188, 0)],
      startArrowhead: null,
      endArrowhead: "circle",
      startBinding: { elementId: "mf-r1", fixedPoint: [1, 0.7], mode: "orbit" },
      endBinding: { elementId: "mf-r2", fixedPoint: [0, 0.7], mode: "orbit" },
      boundElements: [{ type: "text", id: "mf-l2" }],
    });
    const l2 = API.createElement({
      type: "text",
      id: "mf-l2",
      containerId: "mf-a2",
      x: 180,
      y: 48,
      width: 40,
      height: 25,
      text: "res",
    });

    API.setElements([r1, r2, a1, l1, a2, l2]);

    // 1. Empty selection is a safe no-op
    API.setSelectedElements([]);
    expect(() => API.executeAction(actionFlipHorizontal)).not.toThrow();

    // 2. Multi-selected labeled bound arrows reverse arrowheads on BOTH without unbinding
    API.setSelectedElements([
      h.scene.getNonDeletedElement("mf-a1")!,
      h.scene.getNonDeletedElement("mf-a2")!,
    ]);
    API.executeAction(actionFlipHorizontal);

    const afterA1 = h.scene.getNonDeletedElement(
      "mf-a1",
    ) as ExcalidrawArrowElement;
    const afterA2 = h.scene.getNonDeletedElement(
      "mf-a2",
    ) as ExcalidrawArrowElement;
    expect(afterA1.startArrowhead).toBeNull();
    expect(afterA1.endArrowhead).toBe("arrow");
    expect(afterA1.startBinding?.elementId).toBe("mf-r1");
    expect(afterA1.endBinding?.elementId).toBe("mf-r2");
    expect(afterA2.startArrowhead).toBe("circle");
    expect(afterA2.endArrowhead).toBeNull();
    expect(afterA2.startBinding?.elementId).toBe("mf-r1");
    expect(afterA2.endBinding?.elementId).toBe("mf-r2");

    // 3. Selecting a shape alongside a labeled bound arrow must NOT swap arrowheads
    API.setSelectedElements([
      h.scene.getNonDeletedElement("mf-r1")!,
      h.scene.getNonDeletedElement("mf-a1")!,
    ]);
    API.executeAction(actionFlipHorizontal);
    const mixedA1 = h.scene.getNonDeletedElement(
      "mf-a1",
    ) as ExcalidrawArrowElement;
    expect(mixedA1.startArrowhead).toBeNull();
    expect(mixedA1.endArrowhead).toBe("arrow");
  });
});
