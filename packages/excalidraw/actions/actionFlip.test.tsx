import { LinearElementEditor } from "@excalidraw/element";
import { pointFrom } from "@excalidraw/math";

import type {
  ExcalidrawArrowElement,
  NonDeleted,
} from "@excalidraw/element/types";

import { Excalidraw } from "../index";
import { API } from "../tests/helpers/api";
import { render } from "../tests/test-utils";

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
});
