import {
  convertToExcalidrawElements,
  Excalidraw,
} from "@excalidraw/excalidraw";
import { actionGroup, actionUngroup } from "@excalidraw/excalidraw/actions";
import {
  createRedoAction,
  createUndoAction,
} from "@excalidraw/excalidraw/actions/actionHistory";
import {
  actionRemoveAllElementsFromFrame,
  actionWrapSelectionInFrame,
} from "@excalidraw/excalidraw/actions/actionFrame";
import { arrayToMap, ELEMENT_TRANSLATE_AMOUNT, KEYS } from "@excalidraw/common";
import { pointFrom } from "@excalidraw/math";

import { API } from "@excalidraw/excalidraw/tests/helpers/api";
import { Keyboard, Pointer, UI } from "@excalidraw/excalidraw/tests/helpers/ui";
import { getTextEditor } from "@excalidraw/excalidraw/tests/queries/dom";
import {
  act,
  getCloneByOrigId,
  render,
} from "@excalidraw/excalidraw/tests/test-utils";

import { getSelectedElements } from "@excalidraw/excalidraw/scene";
import { exportScene } from "@excalidraw/excalidraw/scene/export";

import type { GlobalPoint, LocalPoint } from "@excalidraw/math";

import { CaptureUpdateAction } from "../src";
import { validateFractionalIndices } from "../src/fractionalIndex";
import {
  elementOverlapsWithFrame,
  getElementsOverlappingFrame,
  replaceAllElementsInFrame,
  shouldApplyFrameClip,
} from "../src/frame";
import { LinearElementEditor } from "../src/linearElementEditor";

import type {
  ExcalidrawArrowElement,
  ExcalidrawElbowArrowElement,
  ExcalidrawElement,
  ExcalidrawFrameLikeElement,
  NonDeleted,
  NonDeletedExcalidrawElement,
} from "../src/types";

const { h } = window;
const mouse = new Pointer("mouse");

describe("adding elements to frames", () => {
  type ElementType = string;
  const assertOrder = (
    els: readonly { type: ElementType }[],
    order: ElementType[],
  ) => {
    expect(els.map((el) => el.type)).toEqual(order);
  };

  const reorderElements = <T extends { type: ElementType }>(
    els: readonly T[],
    order: ElementType[],
  ) => {
    return order.reduce((acc: T[], el) => {
      acc.push(els.find((e) => e.type === el)!);
      return acc;
    }, []);
  };

  function resizeFrameOverElement(
    frame: ExcalidrawElement,
    element: ExcalidrawElement,
  ) {
    mouse.clickAt(0, 0);
    mouse.downAt(frame.x + frame.width, frame.y + frame.height);
    mouse.moveTo(
      element.x + element.width + 50,
      element.y + element.height + 50,
    );
    mouse.up();
  }

  function dragElementIntoFrame(
    frame: ExcalidrawElement,
    element: ExcalidrawElement,
  ) {
    mouse.clickAt(element.x, element.y);
    mouse.downAt(element.x + element.width / 2, element.y + element.height / 2);
    mouse.moveTo(frame.x + frame.width / 2, frame.y + frame.height / 2);
    mouse.up();
  }

  function selectElementAndDuplicate(
    element: ExcalidrawElement,
    moveTo: [number, number] = [element.x + 25, element.y + 25],
  ) {
    const [x, y] = [
      element.x + element.width / 2,
      element.y + element.height / 2,
    ];

    Keyboard.withModifierKeys({ alt: true }, () => {
      mouse.downAt(x, y);
      mouse.moveTo(moveTo[0], moveTo[1]);
      mouse.up();
    });
  }

  function expectEqualIds(expected: ExcalidrawElement[]) {
    expect(h.elements.map((x) => x.id)).toEqual(expected.map((x) => x.id));
  }

  let frame: ExcalidrawElement;
  let rect1: ExcalidrawElement;
  let rect2: ExcalidrawElement;
  let rect3: ExcalidrawElement;
  let rect4: ExcalidrawElement;
  let text: ExcalidrawElement;
  let arrow: ExcalidrawElement;

  beforeEach(async () => {
    await render(<Excalidraw />);

    frame = API.createElement({ id: "id0", type: "frame", x: 0, width: 150 });
    rect1 = API.createElement({
      id: "id1",
      type: "rectangle",
      x: -1000,
    });
    rect2 = API.createElement({
      id: "id2",
      type: "rectangle",
      x: 200,
      width: 50,
    });
    rect3 = API.createElement({
      id: "id3",
      type: "rectangle",
      x: 400,
      width: 50,
    });
    rect4 = API.createElement({
      id: "id4",
      type: "rectangle",
      x: 1000,
      width: 50,
    });
    text = API.createElement({
      id: "id5",
      type: "text",
      x: 100,
    });
    arrow = API.createElement({
      id: "id6",
      type: "arrow",
      x: 100,
      boundElements: [{ id: text.id, type: "text" }],
    });
  });

  it("should treat an element fully containing a frame as overlapping the frame", () => {
    const containingRect = API.createElement({
      type: "rectangle",
      x: -50,
      y: -50,
      width: 250,
      height: 250,
    });

    API.setElements([containingRect, frame]);

    expect(
      elementOverlapsWithFrame(
        containingRect,
        frame as ExcalidrawFrameLikeElement,
        arrayToMap(h.elements),
      ),
    ).toBe(true);
  });

  it("should add a group a new frame matches edge to edge", () => {
    // a hair outside, as snapping the frame to it leaves it
    const rects = [
      [100 - 1e-8, 100],
      [200, 100 + 1e-8],
    ].map(([x, width]) =>
      API.createElement({
        type: "rectangle",
        x,
        y: 100,
        width,
        height: 100,
        strokeWidth: 4,
        groupIds: ["group"],
      }),
    );
    API.setElements(rects);

    act(() => h.app.setActiveTool({ type: "frame" }));
    mouse.downAt(100, 100);
    mouse.moveTo(300, 200);
    mouse.up();

    const newFrame = h.elements.find((el) => el.type === "frame");
    expect(newFrame).toMatchObject({ x: 100, y: 100, width: 200 });
    expect(
      rects.map((rect) => h.elements.find((el) => el.id === rect.id)?.frameId),
    ).toEqual([newFrame!.id, newFrame!.id]);
  });

  it("should add a group a resized frame matches edge to edge", () => {
    // a hair outside, as snapping the frame to it leaves it
    const rects = [
      [160, 40],
      [200, 50 + 1e-8],
    ].map(([x, width]) =>
      API.createElement({
        type: "rectangle",
        x,
        y: 0,
        width,
        height: 100,
        groupIds: ["group"],
      }),
    );
    API.setElements([frame, ...rects]);

    mouse.clickAt(0, 0);
    mouse.downAt(frame.x + frame.width, frame.y + frame.height);
    mouse.moveTo(250, 100);
    mouse.up();

    expect(
      rects.map((rect) => h.elements.find((el) => el.id === rect.id)?.frameId),
    ).toEqual([frame.id, frame.id]);
  });

  it("should clip a frame's child to it, even if inside it (but for its stroke)", () => {
    const child = API.createElement({
      type: "rectangle",
      x: 1e-7,
      y: 1e-7,
      width: 150 - 2e-7,
      height: 100 - 2e-7,
      frameId: frame.id,
    });
    API.setElements([child, frame]);

    expect(
      shouldApplyFrameClip(
        child,
        frame as ExcalidrawFrameLikeElement,
        h.state,
        arrayToMap(h.elements),
      ),
    ).toBe(true);
  });

  it("should not clip a child dragged out of its frame", () => {
    const child = API.createElement({
      type: "rectangle",
      x: 300,
      width: 50,
      height: 50,
      frameId: frame.id,
    });
    API.setElements([child, frame]);

    expect(
      shouldApplyFrameClip(
        child,
        frame as ExcalidrawFrameLikeElement,
        {
          ...h.state,
          selectedElementIds: { [child.id]: true },
          selectedElementsAreBeingDragged: true,
        },
        arrayToMap(h.elements),
      ),
    ).toBe(false);
  });

  it("should not add a newly created element to a frame behind a non-frame element", () => {
    const cover = API.createElement({
      id: "cover",
      type: "rectangle",
      x: 10,
      y: 10,
      width: 80,
      height: 80,
      backgroundColor: "#ffc9c9",
    });

    API.setElements([frame, cover]);

    UI.clickTool("rectangle");
    mouse.downAt(20, 20);
    mouse.moveTo(40, 40);
    mouse.upAt(40, 40);

    const createdElement = h.elements.find(
      (element) => element.id !== frame.id && element.id !== cover.id,
    );

    expect(createdElement?.frameId).toBe(null);
    expect(h.elements.map((element) => element.id)).toEqual([
      frame.id,
      cover.id,
      createdElement?.id,
    ]);
  });

  it("should add a newly created element to a frame over a non-frame element", () => {
    const cover = API.createElement({
      id: "cover",
      type: "rectangle",
      x: 10,
      y: 10,
      width: 80,
      height: 80,
      backgroundColor: "#ffc9c9",
    });

    API.setElements([cover, frame]);

    UI.clickTool("rectangle");
    mouse.downAt(20, 20);
    mouse.moveTo(40, 40);
    mouse.upAt(40, 40);

    const createdElement = h.elements.find(
      (element) => element.id !== frame.id && element.id !== cover.id,
    );

    expect(createdElement?.frameId).toBe(frame.id);
  });

  it("should highlight the target frame while creating a new element", () => {
    API.setElements([frame]);

    UI.clickTool("rectangle");
    mouse.downAt(20, 20);
    mouse.moveTo(40, 40);

    expect(h.state.frameToHighlight?.id).toBe(frame.id);

    mouse.upAt(40, 40);

    expect(h.state.frameToHighlight).toBe(null);
  });

  it("should highlight the target frame while hovering with a creation tool", () => {
    API.setElements([frame]);

    UI.clickTool("rectangle");
    mouse.moveTo(20, 20);

    expect(h.state.frameToHighlight?.id).toBe(frame.id);

    mouse.moveTo(200, 200);

    expect(h.state.frameToHighlight).toBe(null);
  });

  it("should not add grid-snapped text outside the frame to the clicked frame", async () => {
    const offsetFrame = API.createElement({
      id: "offsetFrame",
      type: "frame",
      x: 10,
      y: 0,
      width: 150,
      height: 150,
    });

    API.setElements([offsetFrame]);
    API.setAppState({
      gridModeEnabled: true,
    });

    UI.clickTool("text");
    mouse.clickAt(12, 0);

    await getTextEditor();

    const createdText = h.elements.find(
      (element) => element.id !== offsetFrame.id,
    );

    expect(createdText?.x).toBe(0);
    expect(createdText?.y).toBe(0);
    expect(createdText?.frameId).toBe(null);
  });

  it("should add a newly created element to a frame behind another frame", () => {
    const lockedFrame = API.createElement({
      id: "lockedFrame",
      type: "frame",
      x: 10,
      y: 10,
      width: 80,
      height: 80,
      locked: true,
    });

    API.setElements([frame, lockedFrame]);

    UI.clickTool("rectangle");
    mouse.downAt(20, 20);
    mouse.moveTo(40, 40);
    mouse.upAt(40, 40);

    const createdElement = h.elements.find(
      (element) => element.id !== frame.id && element.id !== lockedFrame.id,
    );

    expect(createdElement?.frameId).toBe(frame.id);
  });

  it("should insert a newly created frame child just below its frame", () => {
    const frameChildUnderCursor = API.createElement({
      id: "frameChildUnderCursor",
      type: "rectangle",
      x: 10,
      y: 10,
      width: 80,
      height: 80,
      backgroundColor: "#ffc9c9",
      frameId: frame.id,
    });
    const otherFrameChild = API.createElement({
      id: "otherFrameChild",
      type: "rectangle",
      x: 100,
      y: 20,
      width: 20,
      height: 20,
      frameId: frame.id,
    });

    API.setElements([frameChildUnderCursor, otherFrameChild, frame]);

    UI.clickTool("rectangle");
    mouse.downAt(20, 20);
    mouse.moveTo(40, 40);
    mouse.upAt(40, 40);

    const createdElement = h.elements.find(
      (element) =>
        element.id !== frame.id &&
        element.id !== frameChildUnderCursor.id &&
        element.id !== otherFrameChild.id,
    );

    expect(createdElement?.frameId).toBe(frame.id);
    expect(h.elements.map((element) => element.id)).toEqual([
      frameChildUnderCursor.id,
      otherFrameChild.id,
      createdElement?.id,
      frame.id,
    ]);
  });

  it("should insert a newly created frame child below its frame despite deleted frame children above it", () => {
    const frameChild = API.createElement({
      id: "frameChild",
      type: "rectangle",
      x: 100,
      y: 20,
      width: 20,
      height: 20,
      frameId: frame.id,
    });
    const deletedFrameChild = API.createElement({
      id: "deletedFrameChild",
      type: "rectangle",
      x: 100,
      y: 60,
      width: 20,
      height: 20,
      frameId: frame.id,
      isDeleted: true,
    });

    API.setElements([frameChild, frame, deletedFrameChild]);

    UI.clickTool("rectangle");
    mouse.downAt(20, 20);
    mouse.moveTo(40, 40);
    mouse.upAt(40, 40);

    const createdElement = h.elements.find(
      (element) =>
        element.id !== frame.id &&
        element.id !== frameChild.id &&
        element.id !== deletedFrameChild.id,
    );

    expect(createdElement?.frameId).toBe(frame.id);
    expect(h.elements.map((element) => element.id)).toEqual([
      frameChild.id,
      createdElement?.id,
      frame.id,
      deletedFrameChild.id,
    ]);
  });

  it("should insert a newly created frame child above the highest frame child", () => {
    const frameChildUnderCursor = API.createElement({
      id: "frameChildUnderCursor",
      type: "rectangle",
      x: 10,
      y: 10,
      width: 80,
      height: 80,
      backgroundColor: "#ffc9c9",
      frameId: frame.id,
    });
    const otherFrameChild = API.createElement({
      id: "otherFrameChild",
      type: "rectangle",
      x: 100,
      y: 20,
      width: 20,
      height: 20,
      frameId: frame.id,
    });

    API.setElements([frame, frameChildUnderCursor, otherFrameChild]);

    UI.clickTool("rectangle");
    mouse.downAt(20, 20);
    mouse.moveTo(40, 40);
    mouse.upAt(40, 40);

    const createdElement = h.elements.find(
      (element) =>
        element.id !== frame.id &&
        element.id !== frameChildUnderCursor.id &&
        element.id !== otherFrameChild.id,
    );

    expect(createdElement?.frameId).toBe(frame.id);
    expect(h.elements.map((element) => element.id)).toEqual([
      frame.id,
      frameChildUnderCursor.id,
      otherFrameChild.id,
      createdElement?.id,
    ]);
  });

  const commonTestCases = async (
    func: typeof resizeFrameOverElement | typeof dragElementIntoFrame,
  ) => {
    describe.skip("when frame is in a layer below", async () => {
      it("should add an element", async () => {
        API.setElements([frame, rect2]);

        func(frame, rect2);

        expect(h.elements[0].frameId).toBe(frame.id);
        expectEqualIds([rect2, frame]);
      });

      it("should add elements", async () => {
        API.setElements([frame, rect2, rect3]);

        func(frame, rect2);
        func(frame, rect3);

        expect(rect2.frameId).toBe(frame.id);
        expect(rect3.frameId).toBe(frame.id);
        expectEqualIds([rect2, rect3, frame]);
      });

      it("should add elements when there are other other elements in between", async () => {
        API.setElements([frame, rect1, rect2, rect4, rect3]);

        func(frame, rect2);
        func(frame, rect3);

        expect(rect2.frameId).toBe(frame.id);
        expect(rect3.frameId).toBe(frame.id);
        expectEqualIds([rect2, rect3, frame, rect1, rect4]);
      });

      it("should add elements when there are other elements in between and the order is reversed", async () => {
        API.setElements([frame, rect3, rect4, rect2, rect1]);

        func(frame, rect2);
        func(frame, rect3);

        expect(rect2.frameId).toBe(frame.id);
        expect(rect3.frameId).toBe(frame.id);
        expectEqualIds([rect2, rect3, frame, rect4, rect1]);
      });
    });

    describe.skip("when frame is in a layer above", async () => {
      it("should add an element", async () => {
        API.setElements([rect2, frame]);

        func(frame, rect2);

        expect(h.elements[0].frameId).toBe(frame.id);
        expectEqualIds([rect2, frame]);
      });

      it("should add elements", async () => {
        API.setElements([rect2, rect3, frame]);

        func(frame, rect2);
        func(frame, rect3);

        expect(rect2.frameId).toBe(frame.id);
        expect(rect3.frameId).toBe(frame.id);
        expectEqualIds([rect3, rect2, frame]);
      });

      it("should add elements when there are other other elements in between", async () => {
        API.setElements([rect1, rect2, rect4, rect3, frame]);

        func(frame, rect2);
        func(frame, rect3);

        expect(rect2.frameId).toBe(frame.id);
        expect(rect3.frameId).toBe(frame.id);
        expectEqualIds([rect1, rect4, rect3, rect2, frame]);
      });

      it("should add elements when there are other elements in between and the order is reversed", async () => {
        API.setElements([rect3, rect4, rect2, rect1, frame]);

        func(frame, rect2);
        func(frame, rect3);

        expect(rect2.frameId).toBe(frame.id);
        expect(rect3.frameId).toBe(frame.id);
        expectEqualIds([rect4, rect1, rect3, rect2, frame]);
      });
    });

    describe("when frame is in an inner layer", async () => {
      it.skip("should add elements", async () => {
        API.setElements([rect2, frame, rect3]);

        func(frame, rect2);
        func(frame, rect3);

        expect(rect2.frameId).toBe(frame.id);
        expect(rect3.frameId).toBe(frame.id);
        expectEqualIds([rect2, rect3, frame]);
      });

      it.skip("should add elements when there are other other elements in between", async () => {
        API.setElements([rect2, rect1, frame, rect4, rect3]);

        func(frame, rect2);
        func(frame, rect3);

        expect(rect2.frameId).toBe(frame.id);
        expect(rect3.frameId).toBe(frame.id);
        expectEqualIds([rect1, rect2, rect3, frame, rect4]);
      });

      it.skip("should add elements when there are other elements in between and the order is reversed", async () => {
        API.setElements([rect3, rect4, frame, rect2, rect1]);

        func(frame, rect2);
        func(frame, rect3);

        expect(rect2.frameId).toBe(frame.id);
        expect(rect3.frameId).toBe(frame.id);
        expectEqualIds([rect4, rect3, rect2, frame, rect1]);
      });
    });
  };

  const resizingTest = async (
    containerType: "arrow" | "rectangle",
    initialOrder: ElementType[],
    expectedOrder: ElementType[],
  ) => {
    await render(<Excalidraw />);

    const frame = API.createElement({ type: "frame", x: 0, y: 0 });

    API.setElements(
      reorderElements(
        [
          frame,
          ...convertToExcalidrawElements([
            {
              type: containerType,
              x: 100,
              y: 100,
              height: 10,
              label: { text: "xx" },
            },
          ]),
        ],
        initialOrder,
      ),
    );

    assertOrder(h.elements, initialOrder);

    expect(h.elements[1].frameId).toBe(null);
    expect(h.elements[2].frameId).toBe(null);

    const container = h.elements[1];

    resizeFrameOverElement(frame, container);
    assertOrder(h.elements, expectedOrder);

    expect(h.elements[0].frameId).toBe(frame.id);
    expect(h.elements[1].frameId).toBe(frame.id);
  };

  describe("resizing frame over elements", async () => {
    await commonTestCases(resizeFrameOverElement);

    it.skip("resizing over text containers and labelled arrows", async () => {
      await resizingTest(
        "rectangle",
        ["frame", "rectangle", "text"],
        ["rectangle", "text", "frame"],
      );
      await resizingTest(
        "rectangle",
        ["frame", "text", "rectangle"],
        ["rectangle", "text", "frame"],
      );
      await resizingTest(
        "rectangle",
        ["rectangle", "text", "frame"],
        ["rectangle", "text", "frame"],
      );
      await resizingTest(
        "rectangle",
        ["text", "rectangle", "frame"],
        ["rectangle", "text", "frame"],
      );
      await resizingTest(
        "arrow",
        ["frame", "arrow", "text"],
        ["arrow", "text", "frame"],
      );
      await resizingTest(
        "arrow",
        ["text", "arrow", "frame"],
        ["arrow", "text", "frame"],
      );
      await resizingTest(
        "arrow",
        ["frame", "arrow", "text"],
        ["arrow", "text", "frame"],
      );

      // FIXME failing in tests (it fails to add elements to frame for some
      // reason) but works in browser. (╯°□°)╯︵ ┻━┻
      //
      // Looks like the `getElementsCompletelyInFrame()` doesn't work
      // in these cases.
      //
      // await testElements(
      //   "arrow",
      //   ["arrow", "text", "frame"],
      //   ["arrow", "text", "frame"],
      // );
    });

    it.skip("should add arrow bound with text when frame is in a layer below", async () => {
      API.setElements([frame, arrow, text]);

      resizeFrameOverElement(frame, arrow);

      expect(arrow.frameId).toBe(frame.id);
      expect(text.frameId).toBe(frame.id);
      expectEqualIds([arrow, text, frame]);
    });

    it("should add arrow bound with text when frame is in a layer above", async () => {
      API.setElements([arrow, text, frame]);

      resizeFrameOverElement(frame, arrow);

      expect(arrow.frameId).toBe(frame.id);
      expect(text.frameId).toBe(frame.id);
      expectEqualIds([arrow, text, frame]);
    });

    it.skip("should add arrow bound with text when frame is in an inner layer", async () => {
      API.setElements([arrow, frame, text]);

      resizeFrameOverElement(frame, arrow);

      expect(arrow.frameId).toBe(frame.id);
      expect(text.frameId).toBe(frame.id);
      expectEqualIds([arrow, text, frame]);
    });
  });

  describe("resizing frame over elements but downwards", async () => {
    it.skip("should add elements when frame is in a layer below", async () => {
      API.setElements([frame, rect1, rect2, rect3, rect4]);

      resizeFrameOverElement(frame, rect4);
      resizeFrameOverElement(frame, rect3);

      expect(rect2.frameId).toBe(frame.id);
      expect(rect3.frameId).toBe(frame.id);
      expectEqualIds([rect2, rect3, frame, rect4, rect1]);
    });

    it.skip("should add elements when frame is in a layer above", async () => {
      API.setElements([rect1, rect2, rect3, rect4, frame]);

      resizeFrameOverElement(frame, rect4);
      resizeFrameOverElement(frame, rect3);

      expect(rect2.frameId).toBe(frame.id);
      expect(rect3.frameId).toBe(frame.id);
      expectEqualIds([rect1, rect2, rect3, frame, rect4]);
    });

    it.skip("should add elements when frame is in an inner layer", async () => {
      API.setElements([rect1, rect2, frame, rect3, rect4]);

      resizeFrameOverElement(frame, rect4);
      resizeFrameOverElement(frame, rect3);

      expect(rect2.frameId).toBe(frame.id);
      expect(rect3.frameId).toBe(frame.id);
      expectEqualIds([rect1, rect2, rect3, frame, rect4]);
    });
  });

  describe("dragging elements into the frame", async () => {
    await commonTestCases(dragElementIntoFrame);

    it("should add a dragged element fully containing the frame", () => {
      const containingRect = API.createElement({
        type: "rectangle",
        x: 220,
        y: 20,
        width: 300,
        height: 300,
      });

      API.setElements([frame, containingRect]);

      dragElementIntoFrame(frame, containingRect);

      expect(API.getElement(containingRect).frameId).toBe(frame.id);
    });

    it("should drag an element into a frame", () => {
      API.setElements([rect2, frame]);

      dragElementIntoFrame(frame, rect2);

      expect(rect2.frameId).toBe(frame.id);
    });

    it("should move an element dragged from one frame into another", () => {
      const otherFrame = API.createElement({
        id: "otherFrame",
        type: "frame",
        x: 300,
        y: 0,
        width: 150,
        height: 150,
      });
      const frameChild = API.createElement({
        id: "frameChild",
        type: "rectangle",
        x: 50,
        y: 50,
        width: 20,
        height: 20,
        frameId: frame.id,
      });

      API.setElements([frame, frameChild, otherFrame]);

      expect(frameChild.frameId).toBe(frame.id);

      dragElementIntoFrame(otherFrame, frameChild);

      expect(frameChild.frameId).toBe(otherFrame.id);
    });

    it("should layer a dragged element above the highest frame child", () => {
      const frameChild = API.createElement({
        id: "frameChild",
        type: "rectangle",
        x: 10,
        y: 10,
        width: 20,
        height: 20,
        frameId: frame.id,
      });

      API.setElements([frame, frameChild, rect2]);

      dragElementIntoFrame(frame, rect2);

      expect(rect2.frameId).toBe(frame.id);
      expect(h.elements.map((element) => element.id)).toEqual([
        frame.id,
        frameChild.id,
        rect2.id,
      ]);
      expect(rect2.index! > frameChild.index!).toBe(true);
      expect(rect2.index! > frame.index!).toBe(true);
    });

    it("should preview a dragged element above the highest frame child before pointerup", () => {
      const frameChild = API.createElement({
        id: "frameChild",
        type: "rectangle",
        x: 10,
        y: 10,
        width: 20,
        height: 20,
        frameId: frame.id,
      });

      API.setElements([rect2, frame, frameChild]);
      API.setSelectedElements([rect2] as NonDeletedExcalidrawElement[]);
      API.updateElement(rect2, {
        x: 10,
        y: 10,
      });

      const getRenderableElementIds = (
        selectedElementsAreBeingDragged: boolean,
      ) => {
        return h.app.renderer
          .getRenderableElements({
            zoom: h.state.zoom,
            offsetLeft: 0,
            offsetTop: 0,
            scrollX: 0,
            scrollY: 0,
            height: 1000,
            width: 1000,
            editingTextElement: h.state.editingTextElement,
            newElement: h.state.newElement,
            selectedElements: getSelectedElements(h.elements, h.state),
            selectedElementsAreBeingDragged,
            frameToHighlight: frame as NonDeleted<ExcalidrawFrameLikeElement>,
          })
          .visibleElements.map((element) => element.id);
      };

      expect(h.elements.map((element) => element.id)).toEqual([
        rect2.id,
        frame.id,
        frameChild.id,
      ]);
      expect(getRenderableElementIds(false)).toEqual([
        rect2.id,
        frame.id,
        frameChild.id,
      ]);
      expect(getRenderableElementIds(true)).toEqual([
        frame.id,
        frameChild.id,
        rect2.id,
      ]);
      expect(h.elements.map((element) => element.id)).toEqual([
        rect2.id,
        frame.id,
        frameChild.id,
      ]);
      expect(rect2.frameId).toBe(null);
    });

    it("should not preview reorder dragged elements already in the highlighted frame", () => {
      const frameChild = API.createElement({
        id: "frameChild",
        type: "rectangle",
        x: 10,
        y: 10,
        width: 20,
        height: 20,
        frameId: frame.id,
      });
      const otherFrameChild = API.createElement({
        id: "otherFrameChild",
        type: "rectangle",
        x: 40,
        y: 10,
        width: 20,
        height: 20,
        frameId: frame.id,
      });

      API.setElements([frameChild, frame, otherFrameChild]);
      API.setSelectedElements([frameChild]);

      const renderableElementIds = h.app.renderer
        .getRenderableElements({
          zoom: h.state.zoom,
          offsetLeft: 0,
          offsetTop: 0,
          scrollX: 0,
          scrollY: 0,
          height: 1000,
          width: 1000,
          editingTextElement: h.state.editingTextElement,
          newElement: h.state.newElement,
          selectedElements: getSelectedElements(h.elements, h.state),
          selectedElementsAreBeingDragged: true,
          frameToHighlight: frame as NonDeleted<ExcalidrawFrameLikeElement>,
        })
        .visibleElements.map((element) => element.id);

      expect(renderableElementIds).toEqual([
        frameChild.id,
        frame.id,
        otherFrameChild.id,
      ]);
    });

    it("should put a dragged mixed selection above the highest frame child", () => {
      const frameChild = API.createElement({
        id: "frameChild",
        type: "rectangle",
        x: 50,
        y: 10,
        width: 20,
        height: 20,
        frameId: frame.id,
        boundElements: [{ id: "boundText", type: "text" }],
      });
      const boundText = API.createElement({
        id: "boundText",
        type: "text",
        x: 50,
        y: 10,
        width: 20,
        height: 20,
        containerId: frameChild.id,
        frameId: frame.id,
      });
      const otherFrameChild = API.createElement({
        id: "otherFrameChild",
        type: "rectangle",
        x: 80,
        y: 10,
        width: 20,
        height: 20,
        frameId: frame.id,
      });
      const nonFrameElement = API.createElement({
        id: "nonFrameElement",
        type: "rectangle",
        x: 155,
        y: 10,
        width: 20,
        height: 20,
      });

      API.setElements([
        frame,
        frameChild,
        boundText,
        otherFrameChild,
        nonFrameElement,
      ]);
      API.setSelectedElements([frameChild, nonFrameElement]);

      mouse.downAt(
        nonFrameElement.x + nonFrameElement.width / 2,
        nonFrameElement.y + nonFrameElement.height / 2,
      );
      mouse.moveTo(frame.x + frame.width - 5, nonFrameElement.y + 10);
      mouse.up();

      expect(frameChild.frameId).toBe(frame.id);
      expect(boundText.frameId).toBe(frame.id);
      expect(nonFrameElement.frameId).toBe(frame.id);
      expect(h.elements.map((element) => element.id)).toEqual([
        frame.id,
        otherFrameChild.id,
        frameChild.id,
        boundText.id,
        nonFrameElement.id,
      ]);
    });

    it("should not reorder dragged elements already in the highlighted frame", () => {
      const frameChild = API.createElement({
        id: "frameChild",
        type: "rectangle",
        x: 50,
        y: 10,
        width: 20,
        height: 20,
        frameId: frame.id,
      });
      const otherFrameChild = API.createElement({
        id: "otherFrameChild",
        type: "rectangle",
        x: 80,
        y: 10,
        width: 20,
        height: 20,
        frameId: frame.id,
      });

      API.setElements([frame, frameChild, otherFrameChild]);
      API.setSelectedElements([frameChild]);

      mouse.downAt(
        frameChild.x + frameChild.width / 2,
        frameChild.y + frameChild.height / 2,
      );
      mouse.moveTo(frameChild.x + frameChild.width / 2 + 5, frameChild.y + 10);
      mouse.up();

      expect(frameChild.frameId).toBe(frame.id);
      expect(h.elements.map((element) => element.id)).toEqual([
        frame.id,
        frameChild.id,
        otherFrameChild.id,
      ]);
    });

    it("should not drag an element into a frame behind a non-frame element", () => {
      const cover = API.createElement({
        id: "cover",
        type: "rectangle",
        x: 10,
        y: 10,
        width: 80,
        height: 80,
        backgroundColor: "#ffc9c9",
      });
      API.setElements([frame, cover, rect2]);

      mouse.clickAt(rect2.x, rect2.y);
      mouse.downAt(rect2.x + rect2.width / 2, rect2.y + rect2.height / 2);
      mouse.moveTo(20, 20);
      mouse.upAt(20, 20);

      expect(rect2.frameId).toBe(null);
    });

    it("should drag an element into a frame over a non-frame element", () => {
      const cover = API.createElement({
        id: "cover",
        type: "rectangle",
        x: 10,
        y: 10,
        width: 80,
        height: 80,
        backgroundColor: "#ffc9c9",
      });
      API.setElements([cover, rect2, frame]);

      mouse.clickAt(rect2.x, rect2.y);
      mouse.downAt(rect2.x + rect2.width / 2, rect2.y + rect2.height / 2);
      mouse.moveTo(20, 20);
      mouse.upAt(20, 20);

      expect(rect2.frameId).toBe(frame.id);
    });

    it("should keep dragging a frame child over a non-frame element above its frame", () => {
      const cover = API.createElement({
        id: "cover",
        type: "rectangle",
        x: 10,
        y: 10,
        width: 80,
        height: 80,
        backgroundColor: "#ffc9c9",
      });
      const frameChild = API.createElement({
        id: "frameChild",
        type: "rectangle",
        x: 100,
        y: 20,
        width: 20,
        height: 20,
        frameId: frame.id,
      });

      API.setElements([frameChild, frame, cover]);
      API.setSelectedElements([frameChild]);

      mouse.downAt(
        frameChild.x + frameChild.width / 2,
        frameChild.y + frameChild.height / 2,
      );
      mouse.moveTo(20, 20);

      expect(h.state.frameToHighlight?.id).toBe(frame.id);

      mouse.upAt(20, 20);

      expect(frameChild.frameId).toBe(frame.id);
    });

    it("should keep group intact when dragging a member within the same frame while editing group", () => {
      const containerFrame = API.createElement({
        type: "frame",
        x: 0,
        y: 0,
        width: 300,
        height: 300,
      });
      const rectA = API.createElement({
        type: "rectangle",
        x: 20,
        y: 20,
        width: 50,
        height: 50,
        groupIds: ["g1"],
        frameId: containerFrame.id,
      });
      const rectB = API.createElement({
        type: "rectangle",
        x: 100,
        y: 100,
        width: 50,
        height: 50,
        groupIds: ["g1"],
        frameId: containerFrame.id,
      });

      API.setElements([rectA, rectB, containerFrame]);
      API.setSelectedElements([rectB], "g1");

      mouse.downAt(rectB.x + rectB.width / 2, rectB.y + rectB.height / 2);
      mouse.moveTo(150, 150);
      mouse.upAt(150, 150);

      expect(rectA.frameId).toBe(containerFrame.id);
      expect(rectB.frameId).toBe(containerFrame.id);
      expect(rectA.groupIds).toEqual(["g1"]);
      expect(rectB.groupIds).toEqual(["g1"]);
      expect(h.state.editingGroupId).toBe("g1");
    });

    it("should remove a group member from its group when dragging it into a different frame while editing group", () => {
      const frame1 = API.createElement({
        type: "frame",
        x: 0,
        y: 0,
        width: 200,
        height: 200,
      });
      const frame2 = API.createElement({
        type: "frame",
        x: 300,
        y: 0,
        width: 200,
        height: 200,
      });
      const rectA = API.createElement({
        type: "rectangle",
        x: 20,
        y: 20,
        width: 50,
        height: 50,
        groupIds: ["g1"],
        frameId: frame1.id,
      });
      const rectB = API.createElement({
        type: "rectangle",
        x: 100,
        y: 100,
        width: 50,
        height: 50,
        groupIds: ["g1"],
        frameId: frame1.id,
      });

      API.setElements([rectA, rectB, frame1, frame2]);
      API.setSelectedElements([rectB], "g1");

      mouse.downAt(rectB.x + rectB.width / 2, rectB.y + rectB.height / 2);
      mouse.moveTo(350, 50);
      mouse.upAt(350, 50);

      expect(rectA.frameId).toBe(frame1.id);
      expect(rectB.frameId).toBe(frame2.id);
      expect(rectA.groupIds).toEqual([]);
      expect(rectB.groupIds).toEqual([]);
      expect(h.state.editingGroupId).toBeNull();
    });

    it("should remove a group member from its group when dragging it from outside into a frame while editing group", () => {
      const containerFrame = API.createElement({
        type: "frame",
        x: 300,
        y: 0,
        width: 200,
        height: 200,
      });
      const rectA = API.createElement({
        type: "rectangle",
        x: 20,
        y: 20,
        width: 50,
        height: 50,
        groupIds: ["g1"],
      });
      const rectB = API.createElement({
        type: "rectangle",
        x: 100,
        y: 100,
        width: 50,
        height: 50,
        groupIds: ["g1"],
      });

      API.setElements([rectA, rectB, containerFrame]);
      API.setSelectedElements([rectB], "g1");

      mouse.downAt(rectB.x + rectB.width / 2, rectB.y + rectB.height / 2);
      mouse.moveTo(350, 50);
      mouse.upAt(350, 50);

      expect(rectA.frameId).toBeNull();
      expect(rectB.frameId).toBe(containerFrame.id);
      expect(rectA.groupIds).toEqual([]);
      expect(rectB.groupIds).toEqual([]);
      expect(h.state.editingGroupId).toBeNull();
    });

    it("hardens updateGroupIdsAfterEditingGroup for bound text, tombstones, nested groups, and non-member elements (#81)", () => {
      // 1. Bound text sync & singleton collapse when remaining sibling has bound text
      const frame1 = API.createElement({
        type: "frame",
        id: "eg-f1",
        x: 0,
        y: 0,
        width: 240,
        height: 220,
      });
      const frame2 = API.createElement({
        type: "frame",
        id: "eg-f2",
        x: 340,
        y: 0,
        width: 240,
        height: 220,
      });
      const rectA = API.createElement({
        type: "rectangle",
        id: "eg-ra",
        x: 20,
        y: 20,
        width: 60,
        height: 60,
        groupIds: ["eg-g1"],
        frameId: frame1.id,
        boundElements: [{ id: "eg-ta", type: "text" }],
      });
      const textA = API.createElement({
        type: "text",
        id: "eg-ta",
        x: 35,
        y: 40,
        width: 30,
        height: 20,
        text: "A",
        containerId: rectA.id,
        groupIds: ["eg-g1"],
        frameId: frame1.id,
      });
      const rectB = API.createElement({
        type: "rectangle",
        id: "eg-rb",
        x: 110,
        y: 100,
        width: 60,
        height: 60,
        groupIds: ["eg-g1"],
        frameId: frame1.id,
        boundElements: [{ id: "eg-tb", type: "text" }],
      });
      const textB = API.createElement({
        type: "text",
        id: "eg-tb",
        x: 125,
        y: 120,
        width: 30,
        height: 20,
        text: "B",
        containerId: rectB.id,
        groupIds: ["eg-g1"],
        frameId: frame1.id,
      });
      const tombstone = API.createElement({
        type: "rectangle",
        id: "eg-tombstone",
        x: 20,
        y: 120,
        width: 40,
        height: 40,
        groupIds: ["eg-g1"],
        frameId: frame1.id,
        isDeleted: true,
      });

      API.setElements([rectA, textA, rectB, textB, tombstone, frame1, frame2]);
      const tombstoneVersionBefore = h.elements.find(
        (el) => el.id === tombstone.id,
      )!.version;
      API.setSelectedElements([rectB], "eg-g1");

      mouse.downAt(rectB.x + rectB.width / 2, rectB.y + rectB.height / 2);
      mouse.moveTo(420, 80);
      mouse.upAt(420, 80);

      expect(h.elements.find((el) => el.id === rectB.id)!.groupIds).toEqual([]);
      expect(h.elements.find((el) => el.id === textB.id)!.groupIds).toEqual([]);
      expect(h.elements.find((el) => el.id === rectA.id)!.groupIds).toEqual([]);
      expect(h.elements.find((el) => el.id === textA.id)!.groupIds).toEqual([]);
      expect(h.elements.find((el) => el.id === tombstone.id)!.version).toBe(
        tombstoneVersionBefore,
      );
      expect(h.state.editingGroupId).toBeNull();

      // 2. Nested inner group is preserved when outer singleton collapses, and a
      //    co-selected element outside editingGroupId keeps its unrelated group
      const f3 = API.createElement({
        type: "frame",
        id: "eg-f3",
        x: 0,
        y: 0,
        width: 240,
        height: 220,
      });
      const f4 = API.createElement({
        type: "frame",
        id: "eg-f4",
        x: 340,
        y: 0,
        width: 240,
        height: 220,
      });
      const nestedA = API.createElement({
        type: "rectangle",
        id: "eg-nested-a",
        x: 20,
        y: 20,
        width: 50,
        height: 50,
        groupIds: ["eg-inner", "eg-outer"],
        frameId: f3.id,
      });
      const nestedPartner = API.createElement({
        type: "rectangle",
        id: "eg-nested-partner",
        x: 20,
        y: 100,
        width: 50,
        height: 50,
        groupIds: ["eg-inner"],
        frameId: f3.id,
      });
      const nestedB = API.createElement({
        type: "rectangle",
        id: "eg-nested-b",
        x: 110,
        y: 80,
        width: 50,
        height: 50,
        groupIds: ["eg-outer"],
        frameId: f3.id,
      });
      const unrelated = API.createElement({
        type: "rectangle",
        id: "eg-unrelated",
        x: 110,
        y: 150,
        width: 40,
        height: 40,
        groupIds: ["eg-other"],
        frameId: f3.id,
      });
      const unrelatedSibling = API.createElement({
        type: "rectangle",
        id: "eg-unrelated-sib",
        x: 20,
        y: 160,
        width: 40,
        height: 40,
        groupIds: ["eg-other"],
        frameId: f3.id,
      });

      API.setElements([
        nestedA,
        nestedPartner,
        nestedB,
        unrelated,
        unrelatedSibling,
        f3,
        f4,
      ]);
      API.setSelectedElements([nestedB, unrelated], "eg-outer");

      mouse.downAt(
        nestedB.x + nestedB.width / 2,
        nestedB.y + nestedB.height / 2,
      );
      mouse.moveTo(420, 80);
      mouse.upAt(420, 80);

      // nestedB left eg-outer; nestedA is alone in eg-outer so ONLY eg-outer pops,
      // keeping eg-inner intact alongside nestedPartner!
      expect(h.elements.find((el) => el.id === nestedB.id)!.groupIds).toEqual(
        [],
      );
      expect(h.elements.find((el) => el.id === nestedA.id)!.groupIds).toEqual([
        "eg-inner",
      ]);
      // unrelated was NOT in eg-outer (index === -1) so eg-other must NOT be stripped!
      expect(h.elements.find((el) => el.id === unrelated.id)!.groupIds).toEqual(
        ["eg-other"],
      );
    });

    it.skip("should drag element inside, duplicate it and keep it in frame", () => {
      API.setElements([frame, rect2]);

      dragElementIntoFrame(frame, rect2);

      selectElementAndDuplicate(rect2);

      const rect2_copy = getCloneByOrigId(rect2.id);

      expect(rect2_copy.frameId).toBe(frame.id);
      expect(rect2.frameId).toBe(frame.id);
      expectEqualIds([rect2_copy, rect2, frame]);
    });

    it.skip("should drag element inside, duplicate it and remove it from frame", () => {
      API.setElements([frame, rect2]);

      dragElementIntoFrame(frame, rect2);

      // move the rect2 outside the frame
      selectElementAndDuplicate(rect2, [-1000, -1000]);

      const rect2_copy = getCloneByOrigId(rect2.id);

      expect(rect2_copy.frameId).toBe(frame.id);
      expect(rect2.frameId).toBe(null);
      expectEqualIds([rect2_copy, frame, rect2]);
    });

    it("random order 01", () => {
      const frame1 = API.createElement({
        type: "frame",
        x: 0,
        y: 0,
        width: 100,
        height: 100,
      });
      const frame2 = API.createElement({
        type: "frame",
        x: 200,
        y: 0,
        width: 100,
        height: 100,
      });
      const frame3 = API.createElement({
        type: "frame",
        x: 300,
        y: 0,
        width: 100,
        height: 100,
      });

      const rectangle1 = API.createElement({
        type: "rectangle",
        x: 25,
        y: 25,
        width: 50,
        height: 50,
        frameId: frame1.id,
      });
      const rectangle2 = API.createElement({
        type: "rectangle",
        x: 225,
        y: 25,
        width: 50,
        height: 50,
        frameId: frame2.id,
      });
      const rectangle3 = API.createElement({
        type: "rectangle",
        x: 325,
        y: 25,
        width: 50,
        height: 50,
        frameId: frame3.id,
      });
      const rectangle4 = API.createElement({
        type: "rectangle",
        x: 350,
        y: 25,
        width: 50,
        height: 50,
        frameId: frame3.id,
      });

      API.setElements([
        frame1,
        rectangle4,
        rectangle1,
        rectangle3,
        frame3,
        rectangle2,
        frame2,
      ]);

      API.setSelectedElements([rectangle2]);

      const origSize = h.elements.length;

      expect(h.elements.length).toBe(origSize);
      dragElementIntoFrame(frame3, rectangle2);
      expect(h.elements.length).toBe(origSize);
    });

    it("random order 02", () => {
      const frame1 = API.createElement({
        type: "frame",
        x: 0,
        y: 0,
        width: 100,
        height: 100,
      });
      const frame2 = API.createElement({
        type: "frame",
        x: 200,
        y: 0,
        width: 100,
        height: 100,
      });
      const rectangle1 = API.createElement({
        type: "rectangle",
        x: 25,
        y: 25,
        width: 50,
        height: 50,
        frameId: frame1.id,
      });
      const rectangle2 = API.createElement({
        type: "rectangle",
        x: 225,
        y: 25,
        width: 50,
        height: 50,
        frameId: frame2.id,
      });

      API.setElements([rectangle1, rectangle2, frame1, frame2]);

      API.setSelectedElements([rectangle2]);

      expect(h.elements.length).toBe(4);
      dragElementIntoFrame(frame2, rectangle1);
      expect(h.elements.length).toBe(4);
    });
  });
});

describe("arrows in frames", () => {
  // frame A and frame B side by side, a rectangle in each
  let frameA: NonDeleted<ExcalidrawFrameLikeElement>;
  let frameB: NonDeleted<ExcalidrawFrameLikeElement>;
  let rectA: NonDeletedExcalidrawElement;
  let rectB: NonDeletedExcalidrawElement;

  beforeEach(async () => {
    await render(<Excalidraw handleKeyboardGlobally={true} />);
    frameA = API.createElement({ type: "frame", width: 300, height: 300 });
    frameB = API.createElement({
      type: "frame",
      x: 500,
      y: 0,
      width: 300,
      height: 300,
    });
    rectA = API.createElement({
      type: "rectangle",
      x: 50,
      y: 100,
      width: 100,
      height: 100,
      backgroundColor: "red",
      fillStyle: "solid",
      frameId: frameA.id,
    });
    rectB = API.createElement({
      type: "rectangle",
      x: 600,
      y: 100,
      width: 100,
      height: 100,
      backgroundColor: "red",
      fillStyle: "solid",
      frameId: frameB.id,
    });
    API.setElements([rectA, frameA, rectB, frameB]);
  });

  /**
   * draws an arrow from `start` in frame A (rectA by default) to `end` in rectB,
   * which is added to frame A
   */
  const drawArrowBetweenFrames = (
    start = pointFrom<GlobalPoint>(100, 150),
    end = pointFrom<GlobalPoint>(650, 150),
  ) => {
    UI.clickTool("arrow");
    mouse.downAt(...start);
    mouse.moveTo(400, end[1]);
    mouse.moveTo(...end);
    mouse.up();
    UI.clickTool("selection");

    const arrow = h.elements.find(
      (element): element is ExcalidrawArrowElement => element.type === "arrow",
    )!;
    expect(arrow.frameId).toBe(frameA.id);
    expect(arrow.endBinding?.elementId).toBe(rectB.id);
    return arrow;
  };

  const getPoints = (arrow: ExcalidrawArrowElement) =>
    arrow.points.map((_, index) =>
      LinearElementEditor.getPointAtIndexGlobalCoordinates(
        arrow,
        index,
        arrayToMap(h.elements),
      ),
    );

  /** an arrow (with a label) in frame A, reaching out into frame B */
  const createLabeledArrowOutOfFrame = () => {
    const arrow = API.createElement({
      type: "arrow",
      x: 100,
      y: 150,
      width: 550,
      height: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(550, 0)],
      frameId: frameA.id,
    });
    const label = API.createElement({
      type: "text",
      x: 400,
      y: 140,
      width: 50,
      height: 20,
      containerId: arrow.id,
      frameId: frameA.id,
    });
    h.app.scene.mutateElement(arrow, {
      boundElements: [{ type: "text", id: label.id }],
    });
    API.setElements([rectA, arrow, label, frameA, rectB, frameB]);
    return { arrow, label };
  };

  it("should not clip an arrow, nor its label, to its frame", async () => {
    const { arrow, label } = createLabeledArrowOutOfFrame();

    expect(
      shouldApplyFrameClip(arrow, frameA, h.state, arrayToMap(h.elements)),
    ).toBe(false);

    const data = { elements: h.app.scene.getNonDeletedElements() };
    // the rectangles to their frames, and the arrow's line around its label
    // (drawn with it)
    const canvas = await exportScene({ type: "canvas", data });
    expect(
      (canvas.getContext("2d") as any)
        .__getEvents()
        .filter((event: any) => event.type === "clip"),
    ).toHaveLength(3);

    const svg = await exportScene({ type: "svg", data });
    const getClipPath = (element: ExcalidrawElement) =>
      svg.querySelector(`[data-id="${element.id}"]`)?.getAttribute("clip-path");
    expect(getClipPath(rectA)).toBe(`url(#${frameA.id})`);
    expect(getClipPath(arrow)).toBe(null);
    expect(getClipPath(label)).toBe(null);
  });

  it("should select an arrow by its part outside its frame", () => {
    const arrow = drawArrowBetweenFrames();
    mouse.clickAt(0, 0);

    mouse.clickAt(400, 150);
    expect(h.state.selectedElementIds).toEqual({ [arrow.id]: true });
  });

  it("should export an arrow reaching into a frame from another one", () => {
    const { arrow, label } = createLabeledArrowOutOfFrame();

    expect(
      getElementsOverlappingFrame(h.elements, frameB, arrayToMap(h.elements)),
    ).toEqual([arrow, label, rectB, frameB]);
  });

  it("should keep an arrow bound to an element in another frame when dragging its frame", () => {
    const arrow = drawArrowBetweenFrames();
    expect(arrow.startBinding?.elementId).toBe(rectA.id);
    const { y } = arrow;
    const endPoint = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      arrow,
      -1,
      arrayToMap(h.elements),
    );

    API.setSelectedElements([frameA]);
    mouse.downAt(250, 250);
    mouse.moveTo(250, 300);
    mouse.moveTo(250, 350);
    mouse.up();

    expect(h.app.scene.getElement(frameA.id)?.y).toBe(100);
    expect(arrow.startBinding?.elementId).toBe(rectA.id);
    expect(arrow.endBinding?.elementId).toBe(rectB.id);
    expect(arrow.y).toBe(y + 100);
    expect(
      LinearElementEditor.getPointAtIndexGlobalCoordinates(
        arrow,
        -1,
        arrayToMap(h.elements),
      ),
    ).toEqual(endPoint);
  });

  it("should take an arrow out of its frame when neither of its ends is in it", () => {
    const rectC = API.createElement({
      type: "rectangle",
      x: -300,
      y: 100,
      width: 100,
      height: 100,
      backgroundColor: "red",
      fillStyle: "solid",
    });
    API.setElements([rectC, ...h.elements]);
    // from inside frame A
    const arrow = drawArrowBetweenFrames(pointFrom<GlobalPoint>(250, 250));

    // onto rectC, crossing frame A
    mouse.downAt(250, 250);
    mouse.moveTo(-250, 150);
    mouse.up();

    expect(arrow.startBinding?.elementId).toBe(rectC.id);
    expect(arrow.frameId).toBe(null);
  });

  it("should take an arrow out of its frame when what it's bound to in it leaves it", () => {
    const arrow = drawArrowBetweenFrames();

    mouse.downAt(60, 110);
    mouse.moveTo(-240, 110);
    mouse.up();

    expect(rectA.frameId).toBe(null);
    expect(arrow.startBinding?.elementId).toBe(rectA.id);
    expect(arrow.frameId).toBe(null);
  });

  /** an arrow in frame A, just inside its right edge */
  const createArrowAtFrameEdge = () => {
    const arrow = API.createElement({
      type: "arrow",
      x: 291,
      y: 50,
      width: 5,
      height: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(5, 0)],
      frameId: frameA.id,
    });
    API.setElements([...h.elements, arrow]);
    API.setSelectedElements([arrow]);
    return arrow;
  };

  it("should take an arrow out of its frame when nudging its ends out of it", () => {
    const arrow = createArrowAtFrameEdge();

    Keyboard.withModifierKeys({ shift: true }, () => {
      Keyboard.keyPress(KEYS.ARROW_RIGHT);
    });
    expect(arrow.frameId).toBe(frameA.id);
    Keyboard.withModifierKeys({ shift: true }, () => {
      Keyboard.keyPress(KEYS.ARROW_RIGHT);
    });
    expect(arrow.frameId).toBe(null);
  });

  it("should take an arrow out of its frame when moving its ends out of it from the stats panel", () => {
    const arrow = createArrowAtFrameEdge();

    API.setAppState({ stats: { ...h.state.stats, open: true } });
    UI.updateInput(
      UI.queryStatsProperty("X")!.querySelector(".drag-input")!,
      "350",
    );

    expect(arrow.x).toBe(350);
    expect(arrow.frameId).toBe(null);
  });

  it("should take an arrow out of its frame when resizing the frame leaves its ends out", () => {
    const arrow = drawArrowBetweenFrames();

    UI.resize(frameA, "w", [200, 0]);

    expect(rectA.frameId).toBe(null);
    expect(arrow.frameId).toBe(null);
  });

  it("should keep an elbow arrow's fixed segment when dragging its frame", () => {
    API.setAppState({ currentItemArrowType: "elbow" });
    // routed around rectB, with its middle segment fixed
    const arrow = drawArrowBetweenFrames(
      undefined,
      pointFrom<GlobalPoint>(650, 180),
    ) as ExcalidrawElbowArrowElement;
    expect(arrow.elbowed).toBe(true);
    const index = Math.floor(arrow.points.length / 2);
    API.updateElement(arrow, {
      fixedSegments: [
        { index, start: arrow.points[index - 1], end: arrow.points[index] },
      ],
    });
    const { points, fixedSegments } = arrow;

    API.setSelectedElements([frameA]);
    mouse.downAt(250, 250);
    mouse.moveTo(285, 350);
    mouse.up();

    expect(arrow.startBinding?.elementId).toBe(rectA.id);
    expect(arrow.endBinding?.elementId).toBe(rectB.id);
    // moved with its start (and frame), the rest of the route following
    expect(arrow.points).toHaveLength(points.length);
    expect(arrow.fixedSegments).toHaveLength(1);
    expect(arrow.fixedSegments![0].index).toBe(index);
    expect(arrow.fixedSegments![0].start).toEqual(fixedSegments![0].start);
  });

  it("should put an elbow arrow's fixed segment back when dragging its frame away and back", () => {
    API.setAppState({ currentItemArrowType: "elbow" });
    // from rectB (in frame B) to rectA, in frame A
    UI.clickTool("arrow");
    mouse.downAt(650, 180);
    mouse.moveTo(400, 150);
    mouse.moveTo(100, 150);
    mouse.up();
    UI.clickTool("selection");
    const arrow = h.elements.find(
      (element): element is ExcalidrawElbowArrowElement =>
        element.type === "arrow",
    )!;
    expect(arrow.startBinding?.elementId).toBe(rectB.id);
    expect(arrow.endBinding?.elementId).toBe(rectA.id);
    const index = Math.floor(arrow.points.length / 2);
    API.updateElement(arrow, {
      frameId: frameA.id,
      fixedSegments: [
        { index, start: arrow.points[index - 1], end: arrow.points[index] },
      ],
    });
    const points = getPoints(arrow);

    API.setSelectedElements([frameA]);
    mouse.downAt(250, 270);
    mouse.moveTo(250, 320);
    mouse.moveTo(250, 370);
    mouse.moveTo(250, 320);
    mouse.moveTo(250, 270);
    mouse.up();

    expect(h.app.scene.getElement(frameA.id)?.y).toBe(0);
    const nextPoints = getPoints(arrow);
    expect(nextPoints).toHaveLength(points.length);
    points.forEach(([x, y], index) => {
      expect(nextPoints[index][0]).toBeCloseTo(x);
      expect(nextPoints[index][1]).toBeCloseTo(y);
    });
  });

  it("should move the midpoints of an arrow bound at both ends to an element in another frame with its frame", () => {
    const arrow = drawArrowBetweenFrames(pointFrom<GlobalPoint>(250, 250));
    // a loop on rectB, bending in frame A
    API.updateElement(arrow, {
      points: [
        arrow.points[arrow.points.length - 1],
        pointFrom<LocalPoint>(arrow.points[1][0] - 300, 100),
        arrow.points[arrow.points.length - 1],
      ],
      startBinding: arrow.endBinding,
    });
    const [startPoint, midPoint, endPoint] = getPoints(arrow);

    API.setSelectedElements([frameA]);
    mouse.downAt(150, 250);
    mouse.moveTo(150, 300);
    mouse.moveTo(150, 350);
    mouse.up();

    expect(arrow.startBinding?.elementId).toBe(rectB.id);
    expect(arrow.endBinding?.elementId).toBe(rectB.id);
    const [nextStartPoint, nextMidPoint, nextEndPoint] = getPoints(arrow);
    expect(nextStartPoint[0]).toBeCloseTo(startPoint[0]);
    expect(nextStartPoint[1]).toBeCloseTo(startPoint[1]);
    expect(nextMidPoint[0]).toBeCloseTo(midPoint[0]);
    expect(nextMidPoint[1]).toBeCloseTo(midPoint[1] + 100);
    expect(nextEndPoint[0]).toBeCloseTo(endPoint[0]);
    expect(nextEndPoint[1]).toBeCloseTo(endPoint[1]);
  });

  it("should keep an arrow bound to an element in another frame when moving its frame from the stats panel", () => {
    const arrow = drawArrowBetweenFrames();
    const [startPoint, endPoint] = getPoints(arrow);

    API.setSelectedElements([frameA]);
    API.setAppState({ stats: { ...h.state.stats, open: true } });
    UI.updateInput(
      UI.queryStatsProperty("Y")!.querySelector(".drag-input")!,
      "100",
    );

    expect(h.app.scene.getElement(frameA.id)?.y).toBe(100);
    expect(arrow.startBinding?.elementId).toBe(rectA.id);
    expect(arrow.endBinding?.elementId).toBe(rectB.id);
    const [nextStartPoint, nextEndPoint] = getPoints(arrow);
    expect(nextStartPoint[0]).toBeCloseTo(startPoint[0]);
    expect(nextStartPoint[1]).toBeCloseTo(startPoint[1] + 100);
    expect(nextEndPoint).toEqual(endPoint);
  });

  it("should move an arrow bound to an element in another frame when nudging its frame", () => {
    // from empty space in frame A, bending in it
    const arrow = drawArrowBetweenFrames(pointFrom<GlobalPoint>(100, 250));
    expect(arrow.startBinding).toBe(null);
    API.updateElement(arrow, {
      points: [
        arrow.points[0],
        pointFrom<LocalPoint>(100, 0),
        arrow.points[arrow.points.length - 1],
      ],
    });
    const [startPoint, midPoint, endPoint] = getPoints(arrow);

    API.setSelectedElements([frameA]);
    Keyboard.keyPress(KEYS.ARROW_RIGHT);

    expect(h.app.scene.getElement(frameA.id)?.x).toBe(ELEMENT_TRANSLATE_AMOUNT);
    expect(arrow.endBinding?.elementId).toBe(rectB.id);
    const [nextStartPoint, nextMidPoint, nextEndPoint] = getPoints(arrow);
    expect(nextStartPoint).toEqual(
      pointFrom(startPoint[0] + ELEMENT_TRANSLATE_AMOUNT, startPoint[1]),
    );
    expect(nextMidPoint).toEqual(
      pointFrom(midPoint[0] + ELEMENT_TRANSLATE_AMOUNT, midPoint[1]),
    );
    expect(nextEndPoint).toEqual(endPoint);
  });
});

describe("grouping elements with frames (actionGroup z-order & contiguity)", () => {
  beforeEach(async () => {
    await render(<Excalidraw />);
  });

  const makeRect = (
    id: string,
    opts?: { frameId?: string | null; isDeleted?: boolean },
  ) =>
    API.createElement({
      type: "rectangle",
      id,
      x: 10,
      y: 10,
      width: 50,
      height: 50,
      frameId: opts?.frameId ?? null,
      isDeleted: opts?.isDeleted ?? false,
    });

  const makeFrame = (id: string) =>
    API.createElement({
      type: "frame",
      id,
      x: 0,
      y: 0,
      width: 200,
      height: 200,
    });

  it("keeps populated frames contiguous with their children when grouped with shapes or other frames", () => {
    // 1A. Populated frame below higher unframed shape: [F1_1, F1_2, F1, M1, R2], group {F1, R2}
    {
      const f1_1 = makeRect("F1_1", { frameId: "F1" });
      const f1_2 = makeRect("F1_2", { frameId: "F1" });
      const f1 = makeFrame("F1");
      const m1 = makeRect("M1");
      const r2 = makeRect("R2");
      API.setElements([f1_1, f1_2, f1, m1, r2]);
      API.setSelectedElements([f1, r2]);

      API.executeAction(actionGroup);

      const ordered = h.app.scene.getElementsIncludingDeleted();
      expect(ordered.map((el) => el.id)).toEqual([
        "M1",
        "F1_1",
        "F1_2",
        "F1",
        "R2",
      ]);
      expect(h.app.scene.getElement("F1_1")?.frameId).toBe("F1");
      expect(h.app.scene.getElement("F1_2")?.frameId).toBe("F1");
      expect(h.app.scene.getElement("F1_1")?.groupIds).toEqual([]);
      expect(h.app.scene.getElement("F1")?.groupIds).toHaveLength(1);
      expect(h.app.scene.getElement("R2")?.groupIds).toEqual(
        h.app.scene.getElement("F1")?.groupIds,
      );
      expect(() =>
        validateFractionalIndices(ordered, {
          shouldThrow: true,
          includeBoundTextValidation: true,
        }),
      ).not.toThrow();
    }

    // 1B. Unframed shape below populated frame: [R1, M1, F1_1, F1_2, F1], group {R1, F1}
    {
      const r1 = makeRect("R1");
      const m1 = makeRect("M1");
      const f1_1 = makeRect("F1_1", { frameId: "F1" });
      const f1_2 = makeRect("F1_2", { frameId: "F1" });
      const f1 = makeFrame("F1");
      API.setElements([r1, m1, f1_1, f1_2, f1]);
      API.setSelectedElements([r1, f1]);

      API.executeAction(actionGroup);

      const ordered = h.app.scene.getElementsIncludingDeleted();
      expect(ordered.map((el) => el.id)).toEqual([
        "M1",
        "R1",
        "F1_1",
        "F1_2",
        "F1",
      ]);
      expect(() =>
        validateFractionalIndices(ordered, {
          shouldThrow: true,
          includeBoundTextValidation: true,
        }),
      ).not.toThrow();
    }

    // 1C. Two populated frames: [F1_1, F1, M1, F2_1, F2], group {F1, F2}
    {
      const f1_1 = makeRect("F1_1", { frameId: "F1" });
      const f1 = makeFrame("F1");
      const m1 = makeRect("M1");
      const f2_1 = makeRect("F2_1", { frameId: "F2" });
      const f2 = makeFrame("F2");
      API.setElements([f1_1, f1, m1, f2_1, f2]);
      API.setSelectedElements([f1, f2]);

      API.executeAction(actionGroup);

      const ordered = h.app.scene.getElementsIncludingDeleted();
      expect(ordered.map((el) => el.id)).toEqual([
        "M1",
        "F1_1",
        "F1",
        "F2_1",
        "F2",
      ]);
      expect(() =>
        validateFractionalIndices(ordered, {
          shouldThrow: true,
          includeBoundTextValidation: true,
        }),
      ).not.toThrow();
    }
  });

  it("avoids wedging newly unframed groups inside frames while keeping same-frame groups inside their frame", () => {
    // 2A. Outside R1 + middle child F1_1 of F1 -> must NOT wedge inside F1
    {
      const r1 = makeRect("R1");
      const f1_0 = makeRect("F1_0", { frameId: "F1" });
      const f1_1 = makeRect("F1_1", { frameId: "F1" });
      const f1_2 = makeRect("F1_2", { frameId: "F1" });
      const f1 = makeFrame("F1");
      const tail = makeRect("tail");
      API.setElements([r1, f1_0, f1_1, f1_2, f1, tail]);
      API.setSelectedElements([r1, f1_1]);

      API.executeAction(actionGroup);

      const ordered = h.app.scene.getElementsIncludingDeleted();
      expect(ordered.map((el) => el.id)).toEqual([
        "F1_0",
        "F1_2",
        "F1",
        "R1",
        "F1_1",
        "tail",
      ]);
      expect(h.app.scene.getElement("R1")?.frameId).toBeNull();
      expect(h.app.scene.getElement("F1_1")?.frameId).toBeNull();
      expect(() =>
        validateFractionalIndices(ordered, {
          shouldThrow: true,
          includeBoundTextValidation: true,
        }),
      ).not.toThrow();
    }

    // 2B. Outside R1 + first child F1_1 of F1 -> sits cleanly above F1, not behind F1
    {
      const r1 = makeRect("R1");
      const f1_1 = makeRect("F1_1", { frameId: "F1" });
      const f1_2 = makeRect("F1_2", { frameId: "F1" });
      const f1 = makeFrame("F1");
      const tail = makeRect("tail");
      API.setElements([r1, f1_1, f1_2, f1, tail]);
      API.setSelectedElements([r1, f1_1]);

      API.executeAction(actionGroup);

      const ordered = h.app.scene.getElementsIncludingDeleted();
      expect(ordered.map((el) => el.id)).toEqual([
        "F1_2",
        "F1",
        "R1",
        "F1_1",
        "tail",
      ]);
    }

    // 2C. Child F1_1 from F1 + child F2_1 from F2 -> both frames stay contiguous
    {
      const f1_0 = makeRect("F1_0", { frameId: "F1" });
      const f1_1 = makeRect("F1_1", { frameId: "F1" });
      const f1 = makeFrame("F1");
      const f2_0 = makeRect("F2_0", { frameId: "F2" });
      const f2_1 = makeRect("F2_1", { frameId: "F2" });
      const f2_2 = makeRect("F2_2", { frameId: "F2" });
      const f2 = makeFrame("F2");
      API.setElements([f1_0, f1_1, f1, f2_0, f2_1, f2_2, f2]);
      API.setSelectedElements([f1_1, f2_1]);

      API.executeAction(actionGroup);

      const ordered = h.app.scene.getElementsIncludingDeleted();
      expect(ordered.map((el) => el.id)).toEqual([
        "F1_0",
        "F1",
        "F2_0",
        "F2_2",
        "F2",
        "F1_1",
        "F2_1",
      ]);
      expect(h.app.scene.getElement("F1_1")?.frameId).toBeNull();
      expect(h.app.scene.getElement("F2_1")?.frameId).toBeNull();
    }

    // 2D. Siblings inside the SAME frame F1 stay inside F1 before F1
    {
      const f1_0 = makeRect("F1_0", { frameId: "F1" });
      const f1_1 = makeRect("F1_1", { frameId: "F1" });
      const f1_2 = makeRect("F1_2", { frameId: "F1" });
      const f1 = makeFrame("F1");
      API.setElements([f1_0, f1_1, f1_2, f1]);
      API.setSelectedElements([f1_0, f1_2]);

      API.executeAction(actionGroup);

      const ordered = h.app.scene.getElementsIncludingDeleted();
      expect(ordered.map((el) => el.id)).toEqual([
        "F1_1",
        "F1_0",
        "F1_2",
        "F1",
      ]);
      expect(h.app.scene.getElement("F1_0")?.frameId).toBe("F1");
      expect(h.app.scene.getElement("F1_2")?.frameId).toBe("F1");
    }
  });

  it("ignores deleted frame tombstones when computing live frame ranges", () => {
    const f2Del = makeRect("F2_del", { frameId: "F2", isDeleted: true });
    const r1 = makeRect("R1");
    const m1 = makeRect("M1");
    const r2 = makeRect("R2");
    const f2_1 = makeRect("F2_1", { frameId: "F2" });
    const f2 = makeFrame("F2");
    API.setElements([f2Del, r1, m1, r2, f2_1, f2]);
    API.setSelectedElements([r1, r2]);

    API.executeAction(actionGroup);

    const ordered = h.app.scene.getElementsIncludingDeleted();
    expect(ordered.map((el) => el.id)).toEqual([
      "F2_del",
      "M1",
      "R1",
      "R2",
      "F2_1",
      "F2",
    ]);
  });

  it("wrapInFrame on a subset of an outer frame's children does not wedge the new frame inside the outer frame's contiguous block (#67)", () => {
    // 1. Subset with middle child (and bound text!) inside outer frame F1, with topRect above F1
    const c1 = API.createElement({
      type: "rectangle",
      id: "C1",
      x: 20,
      y: 20,
      width: 60,
      height: 40,
      frameId: "F1",
    });
    const c2 = API.createElement({
      type: "rectangle",
      id: "C2",
      x: 120,
      y: 20,
      width: 80,
      height: 40,
      frameId: "F1",
      boundElements: [{ id: "T2", type: "text" }],
    });
    const t2 = API.createElement({
      type: "text",
      id: "T2",
      x: 130,
      y: 28,
      width: 60,
      height: 25,
      text: "mid",
      containerId: "C2",
      frameId: "F1",
    });
    const c3 = API.createElement({
      type: "rectangle",
      id: "C3",
      x: 240,
      y: 20,
      width: 60,
      height: 40,
      frameId: "F1",
    });
    const f1 = API.createElement({
      type: "frame",
      id: "F1",
      x: 0,
      y: 0,
      width: 340,
      height: 120,
    });
    const topRect = API.createElement({
      type: "rectangle",
      id: "TOP",
      x: 420,
      y: 20,
      width: 60,
      height: 40,
    });

    API.setElements([c1, c2, t2, c3, f1, topRect]);
    API.setSelectedElements([c2]);

    API.executeAction(actionWrapSelectionInFrame);

    const ordered = h.app.scene.getElementsIncludingDeleted();
    const newFrame = ordered.find(
      (el) => el.type === "frame" && el.id !== "F1",
    )!;
    expect(newFrame).toBeDefined();
    expect(ordered.map((el) => el.id)).toEqual([
      "C1",
      "C3",
      "F1",
      "C2",
      "T2",
      newFrame.id,
      "TOP",
    ]);
    expect(h.app.scene.getElement("C2")?.frameId).toBe(newFrame.id);
    expect(h.app.scene.getElement("T2")?.frameId).toBe(newFrame.id);
    expect(h.app.scene.getElement("C1")?.frameId).toBe("F1");
    expect(h.app.scene.getElement("C3")?.frameId).toBe("F1");
    expect(() =>
      validateFractionalIndices(ordered, {
        shouldThrow: true,
        includeBoundTextValidation: true,
      }),
    ).not.toThrow();

    // 2. Deleted frame tombstone with orphaned frameId does NOT push the new frame past ABOVE
    const orphan = API.createElement({
      type: "rectangle",
      id: "ORPHAN",
      x: 0,
      y: 200,
      width: 50,
      height: 40,
      frameId: "DEL_F",
    });
    const sel = API.createElement({
      type: "rectangle",
      id: "SEL",
      x: 120,
      y: 200,
      width: 50,
      height: 40,
    });
    const above = API.createElement({
      type: "rectangle",
      id: "ABOVE",
      x: 240,
      y: 200,
      width: 50,
      height: 40,
    });
    const delFrame = API.createElement({
      type: "frame",
      id: "DEL_F",
      x: -20,
      y: 180,
      width: 300,
      height: 100,
      isDeleted: true,
    });
    API.setElements([orphan, sel, above, delFrame]);
    API.setSelectedElements([sel]);

    API.executeAction(actionWrapSelectionInFrame);

    const ordered2 = h.app.scene.getElementsIncludingDeleted();
    const newFrame2 = ordered2.find(
      (el) => el.type === "frame" && el.id !== "DEL_F",
    )!;
    expect(newFrame2).toBeDefined();
    expect(ordered2.map((el) => el.id)).toEqual([
      "ORPHAN",
      "SEL",
      newFrame2.id,
      "ABOVE",
      "DEL_F",
    ]);
    expect(() =>
      validateFractionalIndices(ordered2, {
        shouldThrow: true,
        includeBoundTextValidation: true,
      }),
    ).not.toThrow();
  });

  it("ungroups framed groups without hijacking unframed overlays, mutating siblings/tombstones, or breaking Undo/Redo (#86)", () => {
    const f1 = API.createElement({
      type: "frame",
      id: "s86-f1",
      x: 0,
      y: 0,
      width: 200,
      height: 200,
    });
    const inRect = API.createElement({
      type: "rectangle",
      id: "s86-in",
      x: 20,
      y: 20,
      width: 50,
      height: 50,
      frameId: f1.id,
      groupIds: ["s86-g1"],
    });
    const outRect = API.createElement({
      type: "rectangle",
      id: "s86-out",
      x: 320,
      y: 20,
      width: 50,
      height: 50,
      frameId: f1.id,
      groupIds: ["s86-g1"],
      boundElements: [{ type: "text", id: "s86-out-text" }],
    });
    const outText = API.createElement({
      type: "text",
      id: "s86-out-text",
      x: 330,
      y: 35,
      width: 30,
      height: 20,
      text: "Out",
      containerId: outRect.id,
      frameId: f1.id,
      groupIds: ["s86-g1"],
    });
    const sibRect = API.createElement({
      type: "rectangle",
      id: "s86-sib",
      x: 100,
      y: 20,
      width: 50,
      height: 50,
      frameId: f1.id,
    });
    const tombRect = API.createElement({
      type: "rectangle",
      id: "s86-tomb",
      x: 320,
      y: 120,
      width: 40,
      height: 40,
      frameId: f1.id,
      groupIds: ["s86-g1"],
      isDeleted: true,
    });
    // Floating unframed overlay visually inside f1 — MUST NOT be hijacked into f1
    const unframedOverlay = API.createElement({
      type: "rectangle",
      id: "s86-overlay",
      x: 20,
      y: 110,
      width: 40,
      height: 40,
      frameId: null,
    });

    API.updateScene({
      elements: [
        inRect,
        outRect,
        outText,
        sibRect,
        tombRect,
        f1,
        unframedOverlay,
      ],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    const sibVersionBefore = h.app.scene.getElement(sibRect.id)!.version;
    const tombVersionBefore = h.app.scene.getElement(tombRect.id)!.version;

    API.setSelectedElements([inRect, outRect]);
    expect(h.state.selectedGroupIds).toEqual({ "s86-g1": true });

    API.executeAction(actionUngroup);

    expect(h.app.scene.getElement(inRect.id)?.frameId).toBe(f1.id);
    expect(h.app.scene.getElement(inRect.id)?.groupIds).toEqual([]);
    expect(h.app.scene.getElement(outRect.id)?.frameId).toBeNull();
    expect(h.app.scene.getElement(outRect.id)?.groupIds).toEqual([]);
    expect(h.app.scene.getElement(outText.id)?.frameId).toBeNull();
    expect(h.app.scene.getElement(outText.id)?.groupIds).toEqual([]);
    expect(h.app.scene.getElement(unframedOverlay.id)?.frameId).toBeNull();
    expect(h.app.scene.getElement(sibRect.id)?.frameId).toBe(f1.id);
    expect(h.app.scene.getElement(sibRect.id)?.version).toBe(sibVersionBefore);
    expect(h.app.scene.getElement(tombRect.id)?.frameId).toBe(f1.id);
    expect(h.app.scene.getElement(tombRect.id)?.groupIds).toEqual(["s86-g1"]);
    expect(h.app.scene.getElement(tombRect.id)?.version).toBe(
      tombVersionBefore,
    );

    // Undo / Redo round-trip restores frameId and groupIds cleanly
    API.executeAction(createUndoAction(h.history));
    expect(h.app.scene.getElement(outRect.id)?.frameId).toBe(f1.id);
    expect(h.app.scene.getElement(outRect.id)?.groupIds).toEqual(["s86-g1"]);
    expect(h.app.scene.getElement(outText.id)?.frameId).toBe(f1.id);
    API.executeAction(createRedoAction(h.history));
    expect(h.app.scene.getElement(outRect.id)?.frameId).toBeNull();
    expect(h.app.scene.getElement(outRect.id)?.groupIds).toEqual([]);
    expect(h.app.scene.getElement(outText.id)?.frameId).toBeNull();
  });

  it("blocks actionUngroup on locked groups and handles nested subgroups + bound arrows leaving frame (#86)", () => {
    const lockedA = API.createElement({
      type: "rectangle",
      id: "s86-la",
      x: 10,
      y: 10,
      width: 40,
      height: 40,
      locked: true,
      groupIds: ["s86-lg"],
    });
    const lockedB = API.createElement({
      type: "rectangle",
      id: "s86-lb",
      x: 70,
      y: 10,
      width: 40,
      height: 40,
      locked: true,
      groupIds: ["s86-lg"],
    });
    API.setElements([lockedA, lockedB]);
    API.setSelectedElements([lockedA, lockedB]);
    expect(actionUngroup.predicate!(h.elements, h.state)).toBe(false);
    API.executeAction(actionUngroup);
    expect(h.app.scene.getElement(lockedA.id)?.groupIds).toEqual(["s86-lg"]);
    expect(h.app.scene.getElement(lockedB.id)?.groupIds).toEqual(["s86-lg"]);

    // Nested subgroup outside frame + arrow bound to it leave frame when outer group ungroups
    const f1 = API.createElement({
      type: "frame",
      id: "s86-f2",
      x: 0,
      y: 0,
      width: 200,
      height: 200,
    });
    const anchorIn = API.createElement({
      type: "rectangle",
      id: "s86-anchor",
      x: 20,
      y: 20,
      width: 50,
      height: 50,
      frameId: f1.id,
      groupIds: ["s86-outer"],
    });
    const innerA = API.createElement({
      type: "rectangle",
      id: "s86-ia",
      x: 320,
      y: 20,
      width: 50,
      height: 50,
      frameId: f1.id,
      groupIds: ["s86-inner", "s86-outer"],
      boundElements: [{ type: "arrow", id: "s86-arr" }],
    });
    const innerB = API.createElement({
      type: "rectangle",
      id: "s86-ib",
      x: 390,
      y: 20,
      width: 50,
      height: 50,
      frameId: f1.id,
      groupIds: ["s86-inner", "s86-outer"],
    });
    const outArrow = API.createElement({
      type: "arrow",
      id: "s86-arr",
      x: 345,
      y: 75,
      width: 0,
      height: 60,
      frameId: f1.id,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 60)],
      startBinding: {
        elementId: innerA.id,
        mode: "orbit",
        fixedPoint: [0.5, 1],
      },
    }) as NonDeleted<ExcalidrawArrowElement>;

    API.setElements([anchorIn, innerA, innerB, outArrow, f1]);
    API.setSelectedElements([anchorIn, innerA, innerB]);
    API.executeAction(actionUngroup);

    expect(h.app.scene.getElement(anchorIn.id)?.frameId).toBe(f1.id);
    expect(h.app.scene.getElement(anchorIn.id)?.groupIds).toEqual([]);
    expect(h.app.scene.getElement(innerA.id)?.groupIds).toEqual(["s86-inner"]);
    expect(h.app.scene.getElement(innerB.id)?.groupIds).toEqual(["s86-inner"]);
    expect(h.app.scene.getElement(innerA.id)?.frameId).toBeNull();
    expect(h.app.scene.getElement(innerB.id)?.frameId).toBeNull();
    expect(h.app.scene.getElement(outArrow.id)?.frameId).toBeNull();
  });

  it("skips deleted tombstones in removeAllElementsFromFrame / replaceAllElementsInFrame, avoids double-bumping retained children, and blocks locked frames (#86)", () => {
    const f1 = API.createElement({
      type: "frame",
      id: "s86-rm-f1",
      x: 0,
      y: 0,
      width: 200,
      height: 200,
    });
    const liveChild = API.createElement({
      type: "rectangle",
      id: "s86-rm-c1",
      x: 20,
      y: 20,
      width: 40,
      height: 40,
      frameId: f1.id,
    });
    const leavingChild = API.createElement({
      type: "rectangle",
      id: "s86-rm-c2",
      x: 90,
      y: 20,
      width: 40,
      height: 40,
      frameId: f1.id,
    });
    const deletedChild = API.createElement({
      type: "rectangle",
      id: "s86-rm-del",
      x: 20,
      y: 90,
      width: 40,
      height: 40,
      frameId: f1.id,
      isDeleted: true,
    });
    API.setElements([liveChild, leavingChild, deletedChild, f1]);

    const c1VerBefore = h.app.scene.getElement(liveChild.id)!.version;
    const delVerBefore = h.app.scene.getElement(deletedChild.id)!.version;

    // 1. replaceAllElementsInFrame retaining liveChild while dropping leavingChild
    const replaced = replaceAllElementsInFrame(
      h.app.scene.getElementsIncludingDeleted(),
      [h.app.scene.getElement(liveChild.id)!],
      h.app.scene.getElement(f1.id) as ExcalidrawFrameLikeElement,
    );
    expect(replaced.find((el) => el.id === liveChild.id)?.frameId).toBe(f1.id);
    expect(replaced.find((el) => el.id === liveChild.id)?.version).toBe(
      c1VerBefore,
    );
    expect(
      replaced.find((el) => el.id === leavingChild.id)?.frameId,
    ).toBeNull();
    expect(replaced.find((el) => el.id === deletedChild.id)?.frameId).toBe(
      f1.id,
    );
    expect(replaced.find((el) => el.id === deletedChild.id)?.version).toBe(
      delVerBefore,
    );

    // 2. actionRemoveAllElementsFromFrame skips deletedChild tombstone
    API.setSelectedElements([f1]);
    API.executeAction(actionRemoveAllElementsFromFrame);
    expect(h.app.scene.getElement(liveChild.id)?.frameId).toBeNull();
    expect(h.app.scene.getElement(deletedChild.id)?.frameId).toBe(f1.id);
    expect(h.app.scene.getElement(deletedChild.id)?.version).toBe(delVerBefore);

    // 3. Locked frame blocks actionRemoveAllElementsFromFrame
    const fLocked = API.createElement({
      type: "frame",
      id: "s86-locked-frame",
      x: 300,
      y: 0,
      width: 200,
      height: 200,
      locked: true,
    });
    const cLocked = API.createElement({
      type: "rectangle",
      id: "s86-locked-child",
      x: 320,
      y: 20,
      width: 40,
      height: 40,
      frameId: fLocked.id,
      locked: true,
    });
    API.setElements([cLocked, fLocked]);
    API.setAppState({ selectedElementIds: { [fLocked.id]: true } });
    expect(
      actionRemoveAllElementsFromFrame.predicate!(
        h.elements,
        h.state,
        h.app.props,
        h.app,
      ),
    ).toBe(false);
    API.executeAction(actionRemoveAllElementsFromFrame);
    expect(h.app.scene.getElement(cLocked.id)?.frameId).toBe(fLocked.id);
  });

  it("blocks actionWrapSelectionInFrame and AppWrap.toggle on locked frames, locked-frame children, and viewMode (red-team #86)", () => {
    const fLocked = API.createElement({
      type: "frame",
      id: "rt86-flocked",
      x: 0,
      y: 0,
      width: 200,
      height: 200,
      locked: true,
    });
    const cLocked = API.createElement({
      type: "rectangle",
      id: "rt86-clocked",
      x: 20,
      y: 20,
      width: 50,
      height: 50,
      frameId: fLocked.id,
      locked: true,
    });
    const cUnlockedInLockedFrame = API.createElement({
      type: "rectangle",
      id: "rt86-cunlocked",
      x: 90,
      y: 20,
      width: 50,
      height: 50,
      frameId: fLocked.id,
      locked: false,
    });
    const unlockedFree = API.createElement({
      type: "rectangle",
      id: "rt86-free",
      x: 300,
      y: 20,
      width: 50,
      height: 50,
    });

    API.setElements([cLocked, cUnlockedInLockedFrame, fLocked, unlockedFree]);
    const initialCount = h.elements.length;

    // 1. Selected locked frame must NOT fall through into wrapInFrame
    API.setAppState({ selectedElementIds: { [fLocked.id]: true } });
    expect(
      actionWrapSelectionInFrame.predicate!(
        h.elements,
        h.state,
        h.app.props,
        h.app,
      ),
    ).toBe(false);
    API.executeAction(actionWrapSelectionInFrame);
    expect(h.elements.length).toBe(initialCount);
    expect(h.app.scene.getElement(fLocked.id)?.isDeleted).toBe(false);

    // 2. Selected child of locked frame (locked or unlocked) must NOT be stolen into a new frame
    API.setAppState({
      selectedElementIds: { [cUnlockedInLockedFrame.id]: true },
    });
    expect(
      actionWrapSelectionInFrame.predicate!(
        h.elements,
        h.state,
        h.app.props,
        h.app,
      ),
    ).toBe(false);
    API.executeAction(actionWrapSelectionInFrame);
    expect(h.elements.length).toBe(initialCount);
    expect(h.app.scene.getElement(cUnlockedInLockedFrame.id)?.frameId).toBe(
      fLocked.id,
    );
    expect(h.app.wrap.toggle(h.elements, h.state)).toBe(false);

    // 3. viewModeEnabled blocks actionWrapSelectionInFrame even on unlocked free element
    API.setAppState({
      viewModeEnabled: true,
      selectedElementIds: { [unlockedFree.id]: true },
    });
    expect(
      actionWrapSelectionInFrame.predicate!(
        h.elements,
        h.state,
        h.app.props,
        h.app,
      ),
    ).toBe(false);
    API.executeAction(actionWrapSelectionInFrame);
    expect(h.elements.length).toBe(initialCount);
  });
});
