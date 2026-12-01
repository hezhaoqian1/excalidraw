import {
  KEYS,
  ROUNDNESS,
  VERTICAL_ALIGN,
  arrayToMap,
  DEFAULT_ZOOM,
} from "@excalidraw/common";

import { pointDistance, pointFrom } from "@excalidraw/math";

import {
  actionBindText,
  actionUnbindText,
  actionWrapTextInContainer,
} from "@excalidraw/excalidraw/actions/actionBoundText";
import { actionFinalize } from "@excalidraw/excalidraw/actions/actionFinalize";
import {
  actionChangeTextAlign,
  actionChangeVerticalAlign,
} from "@excalidraw/excalidraw/actions/actionProperties";

import { Excalidraw, isLinearElement } from "@excalidraw/excalidraw";

import { API } from "@excalidraw/excalidraw/tests/helpers/api";
import { UI, Pointer, Keyboard } from "@excalidraw/excalidraw/tests/helpers/ui";
import {
  act,
  fireEvent,
  render,
} from "@excalidraw/excalidraw/tests/test-utils";

import { defaultLang, setLanguage } from "@excalidraw/excalidraw/i18n";

import type { GlobalPoint, LocalPoint, Radians } from "@excalidraw/math";

import {
  bindBindingElement,
  getBindingGap,
  updateBoundElements,
  updateBoundPoint,
} from "../src/binding";
import { CaptureUpdateAction } from "../src/store";
import { ElementsDelta } from "../src/delta";
import { distanceToElement } from "../src/distance";
import { updateElbowArrowPoints } from "../src/elbowArrow";
import { LinearElementEditor } from "../src/linearElementEditor";
import { newElementWith } from "../src/mutateElement";
import {
  advanceDuplicatedListMarkers,
  applyListMarkerAdvances,
} from "../src/listMarker";
import { Scene } from "../src/Scene";
import { convertToExcalidrawElements } from "../src/transform";
import {
  isArrowElement,
  isBindableElement,
  isElbowArrow,
  isTextElement,
} from "../src/typeChecks";
import { getAllMidpoints } from "../src/utils";
import { getTransformHandles } from "../src/transformHandles";
import {
  getTextEditor,
  TEXT_EDITOR_SELECTOR,
  updateTextEditor,
} from "../../excalidraw/tests/queries/dom";

import type { RenderEnvironment } from "../src/renderEnvironment";
import type {
  ExcalidrawArrowElement,
  ExcalidrawBindableElement,
  ExcalidrawElbowArrowElement,
  ExcalidrawLinearElement,
  ExcalidrawTextElement,
  FixedPointBinding,
  FractionalIndex,
  NonDeleted,
  NonDeletedSceneElementsMap,
  SceneElementsMap,
} from "../src/types";

const { h } = window;

const mouse = new Pointer("mouse");

describe("binding for simple arrows", () => {
  describe("when both endpoints are bound inside the same element", () => {
    beforeEach(async () => {
      mouse.reset();

      await act(() => {
        return setLanguage(defaultLang);
      });
      await render(<Excalidraw handleKeyboardGlobally={true} />);
    });

    it("should create an `inside` binding", () => {
      // Create a rectangle
      UI.clickTool("rectangle");
      mouse.reset();
      mouse.downAt(100, 100);
      mouse.moveTo(200, 200);
      mouse.up();

      const rect = API.getSelectedElement();

      // Draw arrow with endpoint inside the filled rectangle
      UI.clickTool("arrow");
      mouse.downAt(110, 110);
      mouse.moveTo(160, 160);
      mouse.up();

      const arrow = API.getSelectedElement() as ExcalidrawLinearElement;
      expect(arrow.x).toBe(110);
      expect(arrow.y).toBe(110);

      // Should bind to the rectangle since endpoint is inside
      expect(arrow.startBinding?.elementId).toBe(rect.id);
      expect(arrow.endBinding?.elementId).toBe(rect.id);

      const startBinding = arrow.startBinding as FixedPointBinding;
      expect(startBinding.fixedPoint[0]).toBeGreaterThanOrEqual(0);
      expect(startBinding.fixedPoint[0]).toBeLessThanOrEqual(1);
      expect(startBinding.fixedPoint[1]).toBeGreaterThanOrEqual(0);
      expect(startBinding.fixedPoint[1]).toBeLessThanOrEqual(1);
      expect(startBinding.mode).toBe("inside");

      const endBinding = arrow.endBinding as FixedPointBinding;
      expect(endBinding.fixedPoint[0]).toBeGreaterThanOrEqual(0);
      expect(endBinding.fixedPoint[0]).toBeLessThanOrEqual(1);
      expect(endBinding.fixedPoint[1]).toBeGreaterThanOrEqual(0);
      expect(endBinding.fixedPoint[1]).toBeLessThanOrEqual(1);
      expect(endBinding.mode).toBe("inside");

      // Move the bindable
      mouse.downAt(100, 150);
      mouse.moveTo(280, 110);
      mouse.up();

      // Check if the arrow moved
      expect(arrow.x).toBe(290);
      expect(arrow.y).toBe(70);

      // Restore bindable
      mouse.reset();
      mouse.downAt(280, 110);
      mouse.moveTo(130, 110);
      mouse.up();

      // Move the start point of the arrow to check if
      // the behavior remains the same for old arrows
      mouse.reset();
      mouse.downAt(110, 110);
      mouse.moveTo(120, 120);
      mouse.up();

      // Move the bindable again
      mouse.reset();
      mouse.downAt(130, 110);
      mouse.moveTo(280, 110);
      mouse.up();

      // Check if the arrow moved
      expect(arrow.x).toBe(290);
      expect(arrow.y).toBe(70);
    });

    it("3+ point arrow should be dragged along with the bindable", () => {
      // Create two rectangles as binding targets
      const rectLeft = API.createElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 100,
        height: 100,
      });

      const rectRight = API.createElement({
        type: "rectangle",
        x: 300,
        y: 0,
        width: 100,
        height: 100,
      });

      // Create a non-elbowed arrow with inner points bound to different elements
      const arrow = API.createElement({
        type: "arrow",
        x: 100,
        y: 50,
        width: 200,
        height: 0,
        points: [
          pointFrom(0, 0), // start point
          pointFrom(50, -20), // first inner point
          pointFrom(150, 20), // second inner point
          pointFrom(200, 0), // end point
        ],
        startBinding: {
          elementId: rectLeft.id,
          fixedPoint: [0.5, 0.5],
          mode: "orbit",
        },
        endBinding: {
          elementId: rectRight.id,
          fixedPoint: [0.5, 0.5],
          mode: "orbit",
        },
      });

      API.setElements([rectLeft, rectRight, arrow]);

      // Store original inner point positions
      const originalInnerPoint1 = [...arrow.points[1]];
      const originalInnerPoint2 = [...arrow.points[2]];

      // Move the right rectangle down by 50 pixels
      mouse.reset();
      mouse.downAt(350, 50); // Click on the right rectangle
      mouse.moveTo(350, 100); // Move it down
      mouse.up();

      // Verify that inner points did NOT move when bound to different elements
      // The arrow should NOT translate inner points proportionally when only one end moves
      expect(arrow.points[1][0]).toBe(originalInnerPoint1[0]);
      expect(arrow.points[1][1]).toBe(originalInnerPoint1[1]);
      expect(arrow.points[2][0]).toBe(originalInnerPoint2[0]);
      expect(arrow.points[2][1]).toBe(originalInnerPoint2[1]);
    });
  });

  describe("self-binding (both ends to the same element) single-click finalize", () => {
    // rect spans x:200..400, y:200..400; orbit ring is ~15px outside the outline
    const INSIDE: [number, number] = [250, 250];
    const ORBIT_LEFT: [number, number] = [187, 300];
    const ORBIT_RIGHT: [number, number] = [413, 300];
    const MIDDLE: [number, number] = [550, 100];

    beforeEach(async () => {
      mouse.reset();
      await act(() => setLanguage(defaultLang));
      await render(<Excalidraw handleKeyboardGlobally={true} />);
      UI.createElement("rectangle", {
        x: 200,
        y: 200,
        width: 200,
        height: 200,
      });
    });

    const drawSelfArrow = (start: [number, number], end: [number, number]) => {
      UI.clickTool("arrow");
      mouse.reset();
      mouse.clickAt(...start);
      mouse.moveTo(...MIDDLE);
      mouse.clickAt(...MIDDLE); // commit a middle point so it's a multi-point arrow
      mouse.moveTo(...end);
      mouse.clickAt(...end); // single click at the end
    };

    it("orbit -> orbit finalizes on a single click", () => {
      drawSelfArrow(ORBIT_LEFT, ORBIT_RIGHT);

      const arrow = h.elements[h.elements.length - 1] as ExcalidrawArrowElement;
      expect(h.state.multiElement).toBe(null);
      expect(h.state.activeTool.type).toBe("selection");
      expect(arrow.startBinding?.elementId).toBe(arrow.endBinding?.elementId);
      expect(arrow.endBinding?.elementId).not.toBe(undefined);
    });

    it("inside -> orbit finalizes on a single click", () => {
      drawSelfArrow(INSIDE, ORBIT_RIGHT);

      const arrow = h.elements[h.elements.length - 1] as ExcalidrawArrowElement;
      expect(h.state.multiElement).toBe(null);
      expect(h.state.activeTool.type).toBe("selection");
      expect(arrow.startBinding?.elementId).toBe(arrow.endBinding?.elementId);
      expect(arrow.endBinding?.elementId).not.toBe(undefined);
    });

    it("inside -> inside keep in multi-point mode (no single-click finalize)", () => {
      drawSelfArrow(INSIDE, [INSIDE[0] + 50, INSIDE[1] + 50]); // end dropped inside the rect

      // ambiguous → must be confirmed with a second click, so still in progress
      expect(h.state.multiElement).not.toBe(null);
      expect(h.state.activeTool.type).toBe("arrow");
    });

    it("inside -> inside stays in multi-point mode when the pointer moves on", () => {
      const end: [number, number] = [INSIDE[0] + 50, INSIDE[1] + 50];
      drawSelfArrow(INSIDE, end);
      // nudge within the commit zone of the point just placed
      mouse.moveTo(end[0] + 2, end[1] + 1);

      expect(h.state.multiElement).not.toBe(null);
      expect(h.state.activeTool.type).toBe("arrow");
      expect(h.state.multiElement!.points.length).toBe(3);
    });

    it("bend point inside a shape the arrow doesn't start on stays in multi-point mode when the pointer moves on", () => {
      UI.clickTool("arrow");
      mouse.reset();
      mouse.clickAt(...MIDDLE);
      mouse.moveTo(...INSIDE);
      mouse.clickAt(...INSIDE);
      mouse.moveTo(INSIDE[0] + 2, INSIDE[1] + 1);

      expect(h.state.multiElement).not.toBe(null);
      expect(h.state.activeTool.type).toBe("arrow");
      expect(h.state.multiElement!.points.length).toBe(2);
    });
  });

  describe("binding to frames", () => {
    // frame spans x:200..600, y:200..600, child rect x:300..400, y:300..400
    beforeEach(async () => {
      mouse.reset();
      await act(() => setLanguage(defaultLang));
      await render(<Excalidraw handleKeyboardGlobally={true} />);

      const frame = API.createElement({
        id: "frame",
        type: "frame",
        x: 200,
        y: 200,
        width: 400,
        height: 400,
      });
      const child = API.createElement({
        id: "child",
        type: "rectangle",
        x: 300,
        y: 300,
        width: 100,
        height: 100,
        frameId: frame.id,
      });
      API.setElements([frame, child]);
    });

    const drawArrow = (end: [number, number]) => {
      UI.clickTool("arrow");
      mouse.reset();
      mouse.downAt(50, 50);
      mouse.moveTo(end[0] - 10, end[1] - 10);
      mouse.moveTo(...end);
      mouse.up();

      return h.elements[h.elements.length - 1] as ExcalidrawArrowElement;
    };

    it("doesn't bind an arrow ending in the frame's empty interior", () => {
      const arrow = drawArrow([500, 500]);

      expect(arrow.endBinding).toBe(null);
    });

    it("binds an arrow ending on a frame child to the child", () => {
      const arrow = drawArrow([350, 350]);

      expect(arrow.endBinding?.elementId).toBe("child");
    });

    it("binds an arrow ending just outside the frame to the frame", () => {
      const arrow = drawArrow([500, 610]);

      expect(arrow.endBinding?.elementId).toBe("frame");
      expect(arrow.endBinding?.mode).toBe("orbit");
    });

    it("keeps an elbow arrow drawn inside the frame where it was drawn", () => {
      UI.clickTool("arrow");
      UI.clickOnTestId("elbow-arrow");
      mouse.reset();
      mouse.downAt(250, 250);
      mouse.moveTo(400, 450);
      mouse.moveTo(550, 550);
      mouse.up();

      const arrow = h.elements[h.elements.length - 1] as ExcalidrawArrowElement;
      expect(arrow.elbowed).toBe(true);
      // no self-orbit binding to the frame, which would route the arrow
      // around the frame's outside
      expect(arrow.startBinding).toBe(null);
      expect(arrow.endBinding).toBe(null);
      expect(arrow.frameId).toBe("frame");
      expect([arrow.x, arrow.y]).toEqual([250, 250]);
      expect(arrow.points[arrow.points.length - 1]).toEqual([300, 300]);
    });
  });

  describe("binding at an ellipse's center", () => {
    beforeEach(async () => {
      mouse.reset();
      await act(() => setLanguage(defaultLang));
      await render(<Excalidraw handleKeyboardGlobally={true} />);
    });

    it("binds an arrow dropped at a circle's exact center", () => {
      const circle = API.createElement({
        type: "ellipse",
        x: 100,
        y: -100,
        width: 200,
        height: 200,
      });
      API.setElements([circle]);

      UI.clickTool("arrow");
      mouse.reset();
      mouse.downAt(-100, 0);
      mouse.moveTo(100, 0);
      mouse.moveTo(200, 0);
      mouse.up();

      const arrow = h.elements[h.elements.length - 1] as ExcalidrawArrowElement;
      expect(arrow.endBinding?.elementId).toBe(circle.id);
    });
  });

  describe("midpoint snapping on diamonds", () => {
    beforeEach(async () => {
      mouse.reset();
      await act(() => setLanguage(defaultLang));
      await render(<Excalidraw handleKeyboardGlobally={true} />);
    });

    for (const rounded of [false, true]) {
      for (const elbowed of [false, true]) {
        it(`${
          elbowed ? "elbow" : "simple"
        } arrow ends a binding gap outside the ${
          rounded ? "rounded" : "sharp"
        } left vertex`, () => {
          const diamond = API.createElement({
            type: "diamond",
            x: 100,
            y: -100,
            width: 200,
            height: 200,
            roundness: rounded ? { type: ROUNDNESS.PROPORTIONAL_RADIUS } : null,
          }) as ExcalidrawBindableElement;
          API.setElements([diamond]);
          const [, , left] = getAllMidpoints(diamond, arrayToMap([diamond]));

          UI.clickTool("arrow");
          if (elbowed) {
            UI.clickOnTestId("elbow-arrow");
          }
          mouse.reset();
          mouse.downAt(-200, left[1]);
          mouse.moveTo(left[0] - 50, left[1]);
          // near (not on) the vertex, so the end snaps to it
          mouse.moveTo(left[0] - 4, left[1] + 2);
          mouse.up();

          const arrow = h.elements[
            h.elements.length - 1
          ] as ExcalidrawArrowElement;
          const [endX, endY] = arrow.points[arrow.points.length - 1];

          expect(arrow.endBinding?.elementId).toBe(diamond.id);
          expect(arrow.x + endX).toBeCloseTo(
            left[0] - getBindingGap(diamond),
            0,
          );
          expect(arrow.y + endY).toBeCloseTo(left[1], 0);
        });
      }

      it(`elbow arrow binds above the ${
        rounded ? "rounded" : "sharp"
      } top vertex when the pointer is slightly inside`, () => {
        const diamond = API.createElement({
          type: "diamond",
          x: 100,
          y: -100,
          width: 300,
          height: 300,
          roundness: rounded ? { type: ROUNDNESS.PROPORTIONAL_RADIUS } : null,
        }) as ExcalidrawBindableElement;
        API.setElements([diamond]);
        const [, , , top] = getAllMidpoints(diamond, arrayToMap([diamond]));

        UI.clickTool("arrow");
        UI.clickOnTestId("elbow-arrow");
        mouse.reset();
        mouse.downAt(top[0] - 300, top[1] - 100);
        mouse.moveTo(top[0] - 50, top[1] - 50);
        // inside the diamond, a bit right of the vertex
        mouse.moveTo(top[0] + 3, top[1] + 10);
        mouse.up();

        const arrow = h.elements[
          h.elements.length - 1
        ] as ExcalidrawArrowElement;
        const points = arrow.points;
        const [endX, endY] = points[points.length - 1];

        expect(arrow.endBinding?.elementId).toBe(diamond.id);
        expect(arrow.x + endX).toBeCloseTo(top[0], 0);
        expect(arrow.y + endY).toBeCloseTo(top[1] - getBindingGap(diamond), 0);
        // the last segment comes straight down into the vertex
        expect(points[points.length - 2][0]).toBeCloseTo(endX);
      });
    }

    it("elbow arrow binds next to the tip of a thin rotated diamond", () => {
      const diamond = API.createElement({
        type: "diamond",
        x: 0,
        y: 0,
        width: 600,
        height: 100,
        angle: ((15 * Math.PI) / 180) as Radians,
        roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
      }) as ExcalidrawBindableElement;
      API.setElements([diamond]);
      const [right] = getAllMidpoints(diamond, arrayToMap([diamond]));

      UI.clickTool("arrow");
      UI.clickOnTestId("elbow-arrow");
      mouse.reset();
      mouse.downAt(right[0] + 300, right[1] + 300);
      mouse.moveTo(right[0] + 50, right[1] + 50);
      // just outside the right tip
      mouse.moveTo(right[0] + 4, right[1] + 1);
      mouse.up();

      const arrow = h.elements[h.elements.length - 1] as ExcalidrawArrowElement;
      const [endX, endY] = arrow.points[arrow.points.length - 1];

      expect(arrow.endBinding?.elementId).toBe(diamond.id);
      // a binding gap away, not on another edge of the diamond
      expect(
        Math.hypot(arrow.x + endX - right[0], arrow.y + endY - right[1]),
      ).toBeLessThan(getBindingGap(diamond) + 2);
    });

    it("elbow arrow snaps to a diamond's edge midpoint", () => {
      const diamond = API.createElement({
        type: "diamond",
        x: 100,
        y: -100,
        width: 200,
        height: 200,
      }) as ExcalidrawBindableElement;
      API.setElements([diamond]);
      // midpoint of the top-left edge
      const edgeMidpoint = [150, -50] as const;

      UI.clickTool("arrow");
      UI.clickOnTestId("elbow-arrow");
      mouse.reset();
      mouse.downAt(-200, -50);
      mouse.moveTo(100, -60);
      // near (not on) the edge midpoint
      mouse.moveTo(edgeMidpoint[0] - 9, edgeMidpoint[1] - 3);
      mouse.up();

      const arrow = h.elements[h.elements.length - 1] as ExcalidrawArrowElement;
      const [, endY] = arrow.points[arrow.points.length - 1];

      expect(arrow.endBinding?.elementId).toBe(diamond.id);
      expect(arrow.y + endY).toBeCloseTo(edgeMidpoint[1], 0);
    });
  });

  describe("when arrow is outside of shape", () => {
    beforeEach(async () => {
      mouse.reset();

      await act(() => {
        return setLanguage(defaultLang);
      });
      await render(<Excalidraw handleKeyboardGlobally={true} />);
    });

    it("should handle new arrow start point binding", () => {
      // Create a rectangle
      UI.clickTool("rectangle");
      mouse.downAt(100, 100);
      mouse.moveTo(200, 200);
      mouse.up();

      const rectangle = API.getSelectedElement();

      // Create arrow with arrow tool
      UI.clickTool("arrow");
      mouse.downAt(205, 150); // Start close to rectangle
      mouse.moveTo(250, 150); // End outside
      mouse.up();

      const arrow = API.getSelectedElement() as ExcalidrawLinearElement;

      // Arrow should have start binding to rectangle
      expect(arrow.startBinding?.elementId).toBe(rectangle.id);
      expect(arrow.startBinding?.mode).toBe("orbit"); // Default is orbit, not inside
      expect(arrow.endBinding).toBeNull();
    });

    it("should handle new arrow end point binding", () => {
      // Create a rectangle
      UI.clickTool("rectangle");
      mouse.downAt(100, 100);
      mouse.moveTo(200, 200);
      mouse.up();

      const rectangle = API.getSelectedElement();

      // Create arrow with end point in binding zone
      UI.clickTool("arrow");
      mouse.downAt(50, 150); // Start outside
      mouse.moveTo(95, 95); // End near rectangle edge (should bind as orbit)
      mouse.up();

      const arrow = API.getSelectedElement() as ExcalidrawLinearElement;

      // Arrow should have end binding to rectangle
      expect(arrow.endBinding?.elementId).toBe(rectangle.id);
      expect(arrow.endBinding?.mode).toBe("orbit");
      expect(arrow.startBinding).toBeNull();
    });

    it.skip("should create orbit binding when one of the cursor is inside rectangle", () => {
      // Create a filled solid rectangle
      UI.clickTool("rectangle");
      mouse.downAt(100, 100);
      mouse.moveTo(200, 200);
      mouse.up();

      const rect = API.getSelectedElement();
      API.updateElement(rect, {
        fillStyle: "solid",
        backgroundColor: "#a5d8ff",
      });

      // Draw arrow with endpoint inside the filled rectangle, since only
      // filled bindables bind inside the shape
      UI.clickTool("arrow");
      mouse.downAt(10, 10);
      mouse.moveTo(160, 160);
      mouse.up();

      const arrow = API.getSelectedElement() as ExcalidrawLinearElement;
      expect(arrow.x).toBe(10);
      expect(arrow.y).toBe(10);
      expect(arrow.width).toBeCloseTo(85.75985931287957);
      expect(arrow.height).toBeCloseTo(85.75985931288186);

      // Should bind to the rectangle since endpoint is inside
      expect(arrow.startBinding).toBe(null);
      expect(arrow.endBinding?.elementId).toBe(rect.id);

      const endBinding = arrow.endBinding as FixedPointBinding;
      expect(endBinding.fixedPoint[0]).toBeGreaterThanOrEqual(0);
      expect(endBinding.fixedPoint[0]).toBeLessThanOrEqual(1);
      expect(endBinding.fixedPoint[1]).toBeGreaterThanOrEqual(0);
      expect(endBinding.fixedPoint[1]).toBeLessThanOrEqual(1);

      mouse.reset();

      // Move the bindable
      mouse.downAt(130, 110);
      mouse.moveTo(280, 110);
      mouse.up();

      // Check if the arrow moved
      expect(arrow.x).toBe(10);
      expect(arrow.y).toBe(10);
      expect(arrow.width).toBeCloseTo(234);
      expect(arrow.height).toBeCloseTo(117);

      // Restore bindable
      mouse.reset();
      mouse.downAt(280, 110);
      mouse.moveTo(130, 110);
      mouse.up();

      // Move the arrow out
      mouse.reset();
      mouse.click(10, 10);
      mouse.downAt(96.466, 96.466);
      mouse.moveTo(50, 50);
      mouse.up();

      expect(arrow.startBinding).toBe(null);
      expect(arrow.endBinding).toBe(null);

      // Re-bind the arrow by moving the cursor inside the rectangle
      mouse.reset();
      mouse.downAt(50, 50);
      mouse.moveTo(150, 150);
      mouse.up();

      // Check if the arrow is still on the outside
      expect(arrow.width).toBeCloseTo(86, 0);
      expect(arrow.height).toBeCloseTo(86, 0);
    });
  });

  describe("additional binding behavior", () => {
    beforeEach(async () => {
      mouse.reset();

      await act(() => {
        return setLanguage(defaultLang);
      });
      await render(<Excalidraw handleKeyboardGlobally={true} />);
    });

    it(
      "editing arrow and moving its head to bind it to element A, finalizing the" +
        "editing by clicking on element A should end up selecting A",
      async () => {
        UI.createElement("rectangle", {
          y: 0,
          size: 100,
        });
        // Create arrow bound to rectangle
        UI.clickTool("arrow");
        mouse.down(50, -100);
        mouse.up(0, 80);

        // Edit arrow
        Keyboard.withModifierKeys({ ctrl: true }, () => {
          Keyboard.keyPress(KEYS.ENTER);
        });

        // move arrow head
        mouse.down();
        mouse.up(0, 10);
        expect(API.getSelectedElement().type).toBe("arrow");

        expect(h.state.selectedLinearElement?.isEditing).toBe(true);
        mouse.reset();
        mouse.clickAt(-50, -50);
        expect(h.state.selectedLinearElement?.isEditing).toBe(false);
        expect(API.getSelectedElement().type).toBe("arrow");

        // Edit arrow
        Keyboard.withModifierKeys({ ctrl: true }, () => {
          Keyboard.keyPress(KEYS.ENTER);
        });
        expect(h.state.selectedLinearElement?.isEditing).toBe(true);
        mouse.reset();
        mouse.clickAt(0, 0);
        expect(h.state.selectedLinearElement).toBeNull();
        expect(API.getSelectedElement().type).toBe("rectangle");
      },
    );

    it("should unbind on bound element deletion", () => {
      const rectangle = UI.createElement("rectangle", {
        x: 60,
        y: 0,
        size: 100,
      });

      const arrow = UI.createElement("arrow", {
        x: 0,
        y: 5,
        size: 70,
      });

      expect(arrow.endBinding?.elementId).toBe(rectangle.id);

      mouse.select(rectangle);
      expect(API.getSelectedElement().type).toBe("rectangle");
      Keyboard.keyDown(KEYS.DELETE);
      expect(arrow.endBinding).toBe(null);
    });

    it("should unbind arrow when arrow is resized", () => {
      const rectLeft = UI.createElement("rectangle", {
        x: 0,
        width: 200,
        height: 500,
      });
      const rectRight = UI.createElement("rectangle", {
        x: 400,
        width: 200,
        height: 500,
      });
      UI.clickTool("arrow");
      mouse.reset();
      mouse.clickAt(190, 250);
      mouse.moveTo(220, 200);
      mouse.moveTo(300, 200);
      mouse.clickAt(300, 200);
      mouse.moveTo(340, 251);
      mouse.moveTo(410, 251);
      mouse.clickAt(410, 251);
      mouse.clickAt(410, 251);
      const arrow = h.elements[h.elements.length - 1] as any;

      expect(arrow.startBinding?.elementId).toBe(rectLeft.id);
      expect(arrow.endBinding?.elementId).toBe(rectRight.id);

      // Drag arrow off of bound rectangle range
      const handles = getTransformHandles(
        arrow,
        h.state.zoom,
        arrayToMap(h.elements),
        "mouse",
      ).se!;

      const elX = handles[0] + handles[2] / 2;
      const elY = handles[1] + handles[3] / 2;
      // move first, as a real pointer would — the hover state from the spot
      // where arrow creation finished must clear before the pointerdown
      mouse.moveTo(elX, elY);
      mouse.downAt(elX, elY);
      mouse.moveTo(300, 400);
      mouse.up();

      expect(arrow.startBinding).toBe(null);
      expect(arrow.endBinding).toBe(null);
    });

    it("should unbind arrow when arrow is rotated", () => {
      const rectLeft = UI.createElement("rectangle", {
        x: 0,
        width: 200,
        height: 500,
      });
      const rectRight = UI.createElement("rectangle", {
        x: 400,
        width: 200,
        height: 500,
      });

      UI.clickTool("arrow");
      mouse.reset();
      mouse.clickAt(190, 250);
      mouse.moveTo(220, 200);
      mouse.moveTo(300, 200);
      mouse.clickAt(300, 200);
      mouse.moveTo(350, 251);
      mouse.moveTo(410, 251);
      mouse.clickAt(410, 251);
      mouse.clickAt(410, 251);

      const arrow = API.getSelectedElement() as ExcalidrawArrowElement;

      expect(arrow.startBinding?.elementId).toBe(rectLeft.id);
      expect(arrow.endBinding?.elementId).toBe(rectRight.id);

      const rotation = getTransformHandles(
        arrow,
        h.state.zoom,
        arrayToMap(h.elements),
        "mouse",
      ).rotation!;
      const rotationHandleX = rotation[0] + rotation[2] / 2;
      const rotationHandleY = rotation[1] + rotation[3] / 2;
      mouse.reset();
      mouse.down(rotationHandleX, rotationHandleY);
      mouse.move(300, 400);
      mouse.up();
      expect(arrow.angle).toBeGreaterThan(0.7 * Math.PI);
      expect(arrow.angle).toBeLessThan(1.3 * Math.PI);
      expect(arrow.startBinding).toBeNull();
      expect(arrow.endBinding).toBeNull();
    });

    it("should not unbind when duplicating via selection group", () => {
      const rectLeft = UI.createElement("rectangle", {
        x: 0,
        width: 200,
        height: 500,
      });
      const rectRight = UI.createElement("rectangle", {
        x: 400,
        y: 200,
        width: 200,
        height: 500,
      });
      const arrow = UI.createElement("arrow", {
        x: 190,
        y: 250,
        width: 217,
        height: 1,
      });
      expect(arrow.startBinding?.elementId).toBe(rectLeft.id);
      expect(arrow.endBinding?.elementId).toBe(rectRight.id);

      mouse.downAt(-100, -100);
      mouse.moveTo(0, 0);
      mouse.moveTo(650, 750);
      mouse.up(0, 0);

      expect(API.getSelectedElements().length).toBe(3);

      mouse.moveTo(5, 5);
      Keyboard.withModifierKeys({ alt: true }, () => {
        mouse.downAt(5, 5);
        mouse.moveTo(1000, 1000);
        mouse.up(0, 0);

        expect(window.h.elements.length).toBe(6);
        window.h.elements.forEach((element) => {
          if (isLinearElement(element)) {
            expect(element.startBinding).not.toBe(null);
            expect(element.endBinding).not.toBe(null);
          } else {
            expect(element.boundElements).not.toBe(null);
          }
        });
      });
    });
  });

  describe("to text elements", () => {
    beforeEach(async () => {
      mouse.reset();

      await act(() => {
        return setLanguage(defaultLang);
      });
      await render(<Excalidraw handleKeyboardGlobally={true} />);
    });

    it("should update binding when text containerized", async () => {
      const rectangle1 = API.createElement({
        type: "rectangle",
        id: "rectangle1",
        width: 100,
        height: 100,
        boundElements: [
          { id: "arrow1", type: "arrow" },
          { id: "arrow2", type: "arrow" },
        ],
      });

      const arrow1 = API.createElement({
        type: "arrow",
        id: "arrow1",
        points: [pointFrom(0, 0), pointFrom(0, -87.45777932247563)],
        startBinding: {
          elementId: "rectangle1",
          fixedPoint: [0.5, 1],
          mode: "orbit",
        },
        endBinding: {
          elementId: "text1",
          fixedPoint: [1, 0.5],
          mode: "orbit",
        },
      });

      const arrow2 = API.createElement({
        type: "arrow",
        id: "arrow2",
        points: [pointFrom(0, 0), pointFrom(0, -87.45777932247563)],
        startBinding: {
          elementId: "text1",
          fixedPoint: [0.5, 1],
          mode: "orbit",
        },
        endBinding: {
          elementId: "rectangle1",
          fixedPoint: [1, 0.5],
          mode: "orbit",
        },
      });

      const text1 = API.createElement({
        type: "text",
        id: "text1",
        text: "ola",
        boundElements: [
          { id: "arrow1", type: "arrow" },
          { id: "arrow2", type: "arrow" },
        ],
      });

      API.setElements([rectangle1, arrow1, arrow2, text1]);

      API.setSelectedElements([text1]);

      expect(h.state.selectedElementIds[text1.id]).toBe(true);

      API.executeAction(actionWrapTextInContainer);

      // new text container will be placed before the text element
      const container = h.elements.at(-2)!;

      expect(container.type).toBe("rectangle");
      expect(container.id).not.toBe(rectangle1.id);

      expect(container).toEqual(
        expect.objectContaining({
          boundElements: expect.arrayContaining([
            {
              type: "text",
              id: text1.id,
            },
            {
              type: "arrow",
              id: arrow1.id,
            },
            {
              type: "arrow",
              id: arrow2.id,
            },
          ]),
        }),
      );

      expect(arrow1.startBinding?.elementId).toBe(rectangle1.id);
      expect(arrow1.endBinding?.elementId).toBe(container.id);
      expect(arrow2.startBinding?.elementId).toBe(container.id);
      expect(arrow2.endBinding?.elementId).toBe(rectangle1.id);
    });

    it("actionBindText syncs frameId/groupIds, transfers freestanding arrows without duplicates, and routes arrows onto grown container (#65)", () => {
      const getArrowEndGlobal = (
        arrow: ExcalidrawArrowElement,
        end: "start" | "end",
      ): GlobalPoint => {
        const pt =
          end === "start"
            ? arrow.points[0]
            : arrow.points[arrow.points.length - 1];
        return pointFrom<GlobalPoint>(arrow.x + pt[0], arrow.y + pt[1]);
      };

      const frame = API.createElement({
        type: "frame",
        id: "bt-frame",
        x: -20,
        y: -20,
        width: 300,
        height: 300,
      });
      const rect = API.createElement({
        type: "rectangle",
        id: "bt-rect",
        x: 0,
        y: 0,
        width: 80,
        height: 40,
        frameId: "bt-frame",
        groupIds: ["bt-group"],
        boundElements: [
          { id: "bt-rect-arrow", type: "arrow" },
          { id: "bt-cross-arrow", type: "arrow" },
        ],
      });
      const rectArrow = API.createElement({
        type: "arrow",
        id: "bt-rect-arrow",
        x: 40,
        y: 46,
        width: 0,
        height: 150,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 150)],
        startBinding: {
          elementId: "bt-rect",
          fixedPoint: [0.5, 1],
          mode: "orbit",
        } as FixedPointBinding,
        endBinding: null,
      });
      const text = API.createElement({
        type: "text",
        id: "bt-free-text",
        x: 400,
        y: 0,
        width: 240,
        height: 25,
        text: "One Two Three Four Five Six Seven Eight",
        fontSize: 20,
        frameId: null,
        groupIds: [],
        boundElements: [
          { id: "bt-text-simple", type: "arrow" },
          { id: "bt-text-elbow", type: "arrow" },
          { id: "bt-cross-arrow", type: "arrow" },
        ],
      });
      const textSimple = API.createElement({
        type: "arrow",
        id: "bt-text-simple",
        x: 520,
        y: 31,
        width: 0,
        height: 150,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 150)],
        startBinding: {
          elementId: "bt-free-text",
          fixedPoint: [0.5, 1],
          mode: "orbit",
        } as FixedPointBinding,
        endBinding: null,
      });
      const textElbow = API.createElement({
        type: "arrow",
        id: "bt-text-elbow",
        elbowed: true,
        x: 646,
        y: 12,
        width: 150,
        height: 80,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(150, 80)],
        startBinding: {
          elementId: "bt-free-text",
          fixedPoint: [1, 0.5],
          mode: "orbit",
        } as FixedPointBinding,
        endBinding: null,
      });
      const crossArrow = API.createElement({
        type: "arrow",
        id: "bt-cross-arrow",
        x: 86,
        y: 20,
        width: 308,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(308, 0)],
        startBinding: {
          elementId: "bt-rect",
          fixedPoint: [1, 0.5],
          mode: "orbit",
        } as FixedPointBinding,
        endBinding: {
          elementId: "bt-free-text",
          fixedPoint: [0, 0.5],
          mode: "orbit",
        } as FixedPointBinding,
      });

      API.setElements([
        rect,
        frame,
        rectArrow,
        text,
        textSimple,
        textElbow,
        crossArrow,
      ]);
      act(() => {
        const liveElbow = h.app.scene.getNonDeletedElement(
          "bt-text-elbow",
        ) as ExcalidrawElbowArrowElement;
        h.app.scene.mutateElement(
          liveElbow,
          updateElbowArrowPoints(
            liveElbow,
            h.app.scene.getNonDeletedElementsMap(),
            { points: liveElbow.points },
          ),
        );
      });

      API.setSelectedElements([
        h.app.scene.getNonDeletedElement("bt-rect")!,
        h.app.scene.getNonDeletedElement("bt-free-text")!,
      ]);
      API.executeAction(actionBindText);

      const elementsMap = h.app.scene.getNonDeletedElementsMap();
      const afterRect = h.app.scene.getNonDeletedElement(
        "bt-rect",
      ) as ExcalidrawBindableElement;
      const afterText = h.app.scene.getNonDeletedElement(
        "bt-free-text",
      ) as ExcalidrawTextElement;
      const afterRectArrow = h.app.scene.getNonDeletedElement(
        "bt-rect-arrow",
      ) as ExcalidrawArrowElement;
      const afterTextSimple = h.app.scene.getNonDeletedElement(
        "bt-text-simple",
      ) as ExcalidrawArrowElement;
      const afterTextElbow = h.app.scene.getNonDeletedElement(
        "bt-text-elbow",
      ) as ExcalidrawElbowArrowElement;
      const afterCross = h.app.scene.getNonDeletedElement(
        "bt-cross-arrow",
      ) as ExcalidrawArrowElement;

      // frameId & groupIds synced to container; text.boundElements cleared
      expect(afterText.containerId).toBe("bt-rect");
      expect(afterText.frameId).toBe("bt-frame");
      expect(afterText.groupIds).toEqual(["bt-group"]);
      expect(afterText.boundElements).toBeNull();

      // Transferred arrows rebound cleanly with zero duplicate entries on container.boundElements
      expect(afterTextSimple.startBinding?.elementId).toBe("bt-rect");
      expect(afterTextElbow.startBinding?.elementId).toBe("bt-rect");
      expect(afterCross.startBinding?.elementId).toBe("bt-rect");
      expect(afterCross.endBinding?.elementId).toBe("bt-rect");
      const boundIds = (afterRect.boundElements ?? []).map((b) => b.id);
      expect(new Set(boundIds).size).toBe(boundIds.length);
      expect(boundIds).toEqual(
        expect.arrayContaining([
          "bt-free-text",
          "bt-rect-arrow",
          "bt-text-simple",
          "bt-text-elbow",
          "bt-cross-arrow",
        ]),
      );

      // Grown container + all bound arrows sit on the settled outline
      expect(afterRect.height).toBeGreaterThan(100);
      expect(
        distanceToElement(
          afterRect,
          elementsMap,
          getArrowEndGlobal(afterRectArrow, "start"),
        ),
      ).toBeLessThanOrEqual(getBindingGap(afterRect) + 2);
      expect(
        distanceToElement(
          afterRect,
          elementsMap,
          getArrowEndGlobal(afterTextSimple, "start"),
        ),
      ).toBeLessThanOrEqual(getBindingGap(afterRect) + 2);
      expect(
        distanceToElement(
          afterRect,
          elementsMap,
          getArrowEndGlobal(afterTextElbow, "start"),
        ),
      ).toBeLessThanOrEqual(getBindingGap(afterRect) + 2);
    });

    it("actionBindText onto an arrow unbinds all freestanding arrows (including self-loop) instead of transferring onto the arrow (#65)", () => {
      const hostArrow = API.createElement({
        type: "arrow",
        id: "bt-host-arrow",
        x: 0,
        y: 0,
        width: 200,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(200, 0)],
        startBinding: null,
        endBinding: {
          elementId: "bt-arrow-text",
          fixedPoint: [0, 0.5],
          mode: "orbit",
        } as FixedPointBinding,
      });
      const otherArrow = API.createElement({
        type: "arrow",
        id: "bt-other-arrow",
        x: 260,
        y: 40,
        width: 0,
        height: 120,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 120)],
        startBinding: {
          elementId: "bt-arrow-text",
          fixedPoint: [0.5, 1],
          mode: "orbit",
        } as FixedPointBinding,
        endBinding: null,
      });
      const text = API.createElement({
        type: "text",
        id: "bt-arrow-text",
        x: 210,
        y: -10,
        width: 100,
        height: 25,
        text: "Arrow Label",
        boundElements: [
          { id: "bt-host-arrow", type: "arrow" },
          { id: "bt-other-arrow", type: "arrow" },
        ],
      });

      API.setElements([hostArrow, otherArrow, text]);
      API.setSelectedElements([hostArrow, text]);
      API.executeAction(actionBindText);

      const afterHost = h.app.scene.getNonDeletedElement(
        "bt-host-arrow",
      ) as ExcalidrawArrowElement;
      const afterOther = h.app.scene.getNonDeletedElement(
        "bt-other-arrow",
      ) as ExcalidrawArrowElement;
      const afterText = h.app.scene.getNonDeletedElement(
        "bt-arrow-text",
      ) as ExcalidrawTextElement;

      expect(afterText.containerId).toBe("bt-host-arrow");
      expect(afterText.boundElements).toBeNull();
      expect(afterHost.endBinding).toBeNull();
      expect(afterOther.startBinding).toBeNull();
      expect(afterHost.boundElements).toEqual([
        { id: "bt-arrow-text", type: "text" },
      ]);
    });

    it("actionUnbindText re-routes simple & elbow arrows when non-sticky container restores originalContainerHeight (#65)", () => {
      const getArrowEndGlobal = (
        arrow: ExcalidrawArrowElement,
        end: "start" | "end",
      ): GlobalPoint => {
        const pt =
          end === "start"
            ? arrow.points[0]
            : arrow.points[arrow.points.length - 1];
        return pointFrom<GlobalPoint>(arrow.x + pt[0], arrow.y + pt[1]);
      };

      const rect = API.createElement({
        type: "rectangle",
        id: "ub-rect",
        x: 0,
        y: 0,
        width: 80,
        height: 40,
        boundElements: [
          { id: "ub-simple", type: "arrow" },
          { id: "ub-elbow", type: "arrow" },
        ],
      });
      const text = API.createElement({
        type: "text",
        id: "ub-text",
        x: 200,
        y: 0,
        width: 240,
        height: 25,
        text: "One Two Three Four Five Six Seven Eight",
        fontSize: 20,
      });
      const simpleArrow = API.createElement({
        type: "arrow",
        id: "ub-simple",
        x: 40,
        y: 46,
        width: 0,
        height: 200,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 200)],
        startBinding: {
          elementId: "ub-rect",
          fixedPoint: [0.5, 1],
          mode: "orbit",
        } as FixedPointBinding,
        endBinding: null,
      });
      const elbowArrow = API.createElement({
        type: "arrow",
        id: "ub-elbow",
        elbowed: true,
        x: 40,
        y: 46,
        width: 150,
        height: 200,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(150, 200)],
        startBinding: {
          elementId: "ub-rect",
          fixedPoint: [0.5, 1],
          mode: "orbit",
        } as FixedPointBinding,
        endBinding: null,
      });

      API.setElements([rect, text, simpleArrow, elbowArrow]);
      act(() => {
        const liveElbow = h.app.scene.getNonDeletedElement(
          "ub-elbow",
        ) as ExcalidrawElbowArrowElement;
        h.app.scene.mutateElement(
          liveElbow,
          updateElbowArrowPoints(
            liveElbow,
            h.app.scene.getNonDeletedElementsMap(),
            { points: liveElbow.points },
          ),
        );
      });

      // Bind text -> rect grows from 40 to >100 (caching original height 40)
      API.setSelectedElements([
        h.app.scene.getNonDeletedElement("ub-rect")!,
        h.app.scene.getNonDeletedElement("ub-text")!,
      ]);
      API.executeAction(actionBindText);
      expect(
        h.app.scene.getNonDeletedElement("ub-rect")!.height,
      ).toBeGreaterThan(100);
      // Ensure arrows are seated on the grown rect before testing unbind independently
      act(() => {
        updateBoundElements(
          h.app.scene.getNonDeletedElement("ub-rect")!,
          h.app.scene,
        );
      });
      expect(
        getArrowEndGlobal(
          h.app.scene.getNonDeletedElement(
            "ub-simple",
          ) as ExcalidrawArrowElement,
          "start",
        )[1],
      ).toBeGreaterThan(100);

      // Unbind text -> rect shrinks back to 40, BOTH simple & elbow arrows must snap back!
      API.setSelectedElements([h.app.scene.getNonDeletedElement("ub-rect")!]);
      API.executeAction(actionUnbindText);

      const elementsMap = h.app.scene.getNonDeletedElementsMap();
      const restoredRect = h.app.scene.getNonDeletedElement(
        "ub-rect",
      ) as ExcalidrawBindableElement;
      const afterSimple = h.app.scene.getNonDeletedElement(
        "ub-simple",
      ) as ExcalidrawArrowElement;
      const afterElbow = h.app.scene.getNonDeletedElement(
        "ub-elbow",
      ) as ExcalidrawElbowArrowElement;

      expect(restoredRect.height).toBe(40);
      expect(
        distanceToElement(
          restoredRect,
          elementsMap,
          getArrowEndGlobal(afterSimple, "start"),
        ),
      ).toBeLessThanOrEqual(getBindingGap(restoredRect) + 2);
      expect(
        distanceToElement(
          restoredRect,
          elementsMap,
          getArrowEndGlobal(afterElbow, "start"),
        ),
      ).toBeLessThanOrEqual(getBindingGap(restoredRect) + 2);
    });

    it("actionWrapTextInContainer re-routes shared simple & elbow arrows onto outer padded container outlines (#65)", () => {
      const getArrowEndGlobal = (
        arrow: ExcalidrawArrowElement,
        end: "start" | "end",
      ): GlobalPoint => {
        const pt =
          end === "start"
            ? arrow.points[0]
            : arrow.points[arrow.points.length - 1];
        return pointFrom<GlobalPoint>(arrow.x + pt[0], arrow.y + pt[1]);
      };

      const text1 = API.createElement({
        type: "text",
        id: "wr-text-1",
        x: 0,
        y: 0,
        width: 60,
        height: 25,
        text: "Start",
        boundElements: [
          { id: "wr-simple", type: "arrow" },
          { id: "wr-elbow", type: "arrow" },
        ],
      });
      const text2 = API.createElement({
        type: "text",
        id: "wr-text-2",
        x: 300,
        y: 120,
        width: 60,
        height: 25,
        text: "End",
        boundElements: [
          { id: "wr-simple", type: "arrow" },
          { id: "wr-elbow", type: "arrow" },
        ],
      });
      const simpleArrow = API.createElement({
        type: "arrow",
        id: "wr-simple",
        x: 66,
        y: 12,
        width: 228,
        height: 120,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(228, 120)],
        startBinding: {
          elementId: "wr-text-1",
          fixedPoint: [1, 0.5],
          mode: "orbit",
        } as FixedPointBinding,
        endBinding: {
          elementId: "wr-text-2",
          fixedPoint: [0, 0.5],
          mode: "orbit",
        } as FixedPointBinding,
      });
      const elbowArrow = API.createElement({
        type: "arrow",
        id: "wr-elbow",
        elbowed: true,
        x: 66,
        y: 12,
        width: 228,
        height: 120,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(228, 120)],
        startBinding: {
          elementId: "wr-text-1",
          fixedPoint: [1, 0.5],
          mode: "orbit",
        } as FixedPointBinding,
        endBinding: {
          elementId: "wr-text-2",
          fixedPoint: [0, 0.5],
          mode: "orbit",
        } as FixedPointBinding,
      });

      API.setElements([text1, text2, simpleArrow, elbowArrow]);
      act(() => {
        updateBoundElements(
          h.app.scene.getNonDeletedElement("wr-text-1")!,
          h.app.scene,
        );
        const liveElbow = h.app.scene.getNonDeletedElement(
          "wr-elbow",
        ) as ExcalidrawElbowArrowElement;
        h.app.scene.mutateElement(
          liveElbow,
          updateElbowArrowPoints(
            liveElbow,
            h.app.scene.getNonDeletedElementsMap(),
            { points: liveElbow.points },
          ),
        );
      });

      API.setSelectedElements([
        h.app.scene.getNonDeletedElement("wr-text-1")!,
        h.app.scene.getNonDeletedElement("wr-text-2")!,
      ]);
      API.executeAction(actionWrapTextInContainer);

      const elementsMap = h.app.scene.getNonDeletedElementsMap();
      const afterText1 = h.app.scene.getNonDeletedElement(
        "wr-text-1",
      ) as ExcalidrawTextElement;
      const afterText2 = h.app.scene.getNonDeletedElement(
        "wr-text-2",
      ) as ExcalidrawTextElement;
      const c1 = elementsMap.get(
        afterText1.containerId!,
      ) as ExcalidrawBindableElement;
      const c2 = elementsMap.get(
        afterText2.containerId!,
      ) as ExcalidrawBindableElement;
      const afterSimple = h.app.scene.getNonDeletedElement(
        "wr-simple",
      ) as ExcalidrawArrowElement;
      const afterElbow = h.app.scene.getNonDeletedElement(
        "wr-elbow",
      ) as ExcalidrawElbowArrowElement;

      expect(c1).toBeDefined();
      expect(c2).toBeDefined();
      expect(afterSimple.startBinding?.elementId).toBe(c1.id);
      expect(afterSimple.endBinding?.elementId).toBe(c2.id);
      expect(afterElbow.startBinding?.elementId).toBe(c1.id);
      expect(afterElbow.endBinding?.elementId).toBe(c2.id);

      // Endpoints must sit on the outer padded container outlines (not poked inside by BOUND_TEXT_PADDING)
      const simpleStart = getArrowEndGlobal(afterSimple, "start");
      const simpleEnd = getArrowEndGlobal(afterSimple, "end");
      const elbowStart = getArrowEndGlobal(afterElbow, "start");
      const elbowEnd = getArrowEndGlobal(afterElbow, "end");

      // Simple arrows sit a binding gap outside; elbow arrows sit directly on the
      // outer padded container outline (not poked inside at the old text bounds!)
      expect(simpleStart[0]).toBeGreaterThanOrEqual(
        c1.x + c1.width + getBindingGap(c1) - 2,
      );
      expect(simpleEnd[0]).toBeLessThanOrEqual(c2.x - getBindingGap(c2) + 2);
      expect(elbowStart[0]).toBeGreaterThanOrEqual(c1.x + c1.width - 1);
      expect(elbowEnd[0]).toBeLessThanOrEqual(c2.x + 1);
      expect(
        distanceToElement(c1, elementsMap, simpleStart),
      ).toBeLessThanOrEqual(getBindingGap(c1) + 2);
      expect(distanceToElement(c2, elementsMap, simpleEnd)).toBeLessThanOrEqual(
        getBindingGap(c2) + 2,
      );
      expect(
        distanceToElement(c1, elementsMap, elbowStart),
      ).toBeLessThanOrEqual(getBindingGap(c1) + 2);
      expect(distanceToElement(c2, elementsMap, elbowEnd)).toBeLessThanOrEqual(
        getBindingGap(c2) + 2,
      );
    });

    it("actionBindText re-anchors transferred elbow and simple arrows onto diamond outline and drops stale text.boundElements (#65)", () => {
      const getArrowEndGlobal = (
        arrow: ExcalidrawArrowElement,
        end: "start" | "end",
      ): GlobalPoint => {
        const pt =
          end === "start"
            ? arrow.points[0]
            : arrow.points[arrow.points.length - 1];
        return pointFrom<GlobalPoint>(arrow.x + pt[0], arrow.y + pt[1]);
      };

      const diamond = API.createElement({
        type: "diamond",
        id: "bt-diamond",
        x: 0,
        y: 0,
        width: 200,
        height: 200,
      });
      const text = API.createElement({
        type: "text",
        id: "bt-diamond-text",
        x: 400,
        y: 0,
        width: 100,
        height: 25,
        text: "Node",
        boundElements: [
          { id: "bt-dia-elbow", type: "arrow" },
          { id: "bt-dia-inside", type: "arrow" },
          { id: "bt-dia-orbit", type: "arrow" },
          { id: "bt-dia-stale", type: "arrow" },
        ],
      });
      const diaElbow = API.createElement({
        type: "arrow",
        id: "bt-dia-elbow",
        elbowed: true,
        x: 420,
        y: -6,
        width: 0,
        height: 120,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, -120)],
        startBinding: {
          elementId: "bt-diamond-text",
          fixedPoint: [0.2, 0],
          mode: "orbit",
        } as FixedPointBinding,
        endBinding: null,
      });
      const diaInside = API.createElement({
        type: "arrow",
        id: "bt-dia-inside",
        x: 410,
        y: 2,
        width: 120,
        height: 120,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(-120, -120),
        ],
        startBinding: {
          elementId: "bt-diamond-text",
          fixedPoint: [0.1, 0.1],
          mode: "inside",
        } as FixedPointBinding,
        endBinding: null,
      });
      const diaOrbit = API.createElement({
        type: "arrow",
        id: "bt-dia-orbit",
        x: 405,
        y: 1,
        width: 120,
        height: 120,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(-120, -120),
        ],
        startBinding: {
          elementId: "bt-diamond-text",
          fixedPoint: [0.05, 0.05],
          mode: "orbit",
        } as FixedPointBinding,
        endBinding: null,
      });
      const staleArrow = API.createElement({
        type: "arrow",
        id: "bt-dia-stale",
        x: 600,
        y: 0,
        width: 80,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(80, 0)],
        startBinding: null,
        endBinding: null,
      });

      API.setElements([
        diamond,
        text,
        diaElbow,
        diaInside,
        diaOrbit,
        staleArrow,
      ]);
      act(() => {
        const liveElbow = h.app.scene.getNonDeletedElement(
          "bt-dia-elbow",
        ) as ExcalidrawElbowArrowElement;
        h.app.scene.mutateElement(
          liveElbow,
          updateElbowArrowPoints(
            liveElbow,
            h.app.scene.getNonDeletedElementsMap(),
            { points: liveElbow.points },
          ),
        );
      });

      API.setSelectedElements([
        h.app.scene.getNonDeletedElement("bt-diamond")!,
        h.app.scene.getNonDeletedElement("bt-diamond-text")!,
      ]);
      API.executeAction(actionBindText);

      const elementsMap = h.app.scene.getNonDeletedElementsMap();
      const afterDiamond = h.app.scene.getNonDeletedElement(
        "bt-diamond",
      ) as ExcalidrawBindableElement;
      const afterElbow = h.app.scene.getNonDeletedElement(
        "bt-dia-elbow",
      ) as ExcalidrawElbowArrowElement;
      const afterInside = h.app.scene.getNonDeletedElement(
        "bt-dia-inside",
      ) as ExcalidrawArrowElement;
      const afterOrbit = h.app.scene.getNonDeletedElement(
        "bt-dia-orbit",
      ) as ExcalidrawArrowElement;

      const boundIds = (afterDiamond.boundElements ?? []).map((b) => b.id);
      expect(boundIds).not.toContain("bt-dia-stale");
      expect(boundIds).toEqual(
        expect.arrayContaining([
          "bt-diamond-text",
          "bt-dia-elbow",
          "bt-dia-inside",
          "bt-dia-orbit",
        ]),
      );

      expect(
        distanceToElement(
          afterDiamond,
          elementsMap,
          getArrowEndGlobal(afterElbow, "start"),
        ),
      ).toBeLessThanOrEqual(getBindingGap(afterDiamond) + 2);
      expect(
        distanceToElement(
          afterDiamond,
          elementsMap,
          getArrowEndGlobal(afterInside, "start"),
        ),
      ).toBeLessThanOrEqual(2);
      expect(
        distanceToElement(
          afterDiamond,
          elementsMap,
          getArrowEndGlobal(afterOrbit, "start"),
        ),
      ).toBeLessThanOrEqual(getBindingGap(afterDiamond) + 2);
    });

    it("actionBindText and actionWrapTextInContainer re-anchor gap-encoded elbow fixedPoints from narrow text onto wider containers (#65)", () => {
      const getArrowEndGlobal = (
        arrow: ExcalidrawArrowElement,
        end: "start" | "end",
      ): GlobalPoint => {
        const pt =
          end === "start"
            ? arrow.points[0]
            : arrow.points[arrow.points.length - 1];
        return pointFrom<GlobalPoint>(arrow.x + pt[0], arrow.y + pt[1]);
      };

      // Part A: actionBindText transferring gap-encoded elbow fixedPoint from narrow "Hi" (w=24, gap=6 -> 1.25) onto 200x120 rect
      const rect = API.createElement({
        type: "rectangle",
        id: "gap-rect",
        x: 0,
        y: 0,
        width: 200,
        height: 120,
      });
      const narrowText = API.createElement({
        type: "text",
        id: "gap-text",
        x: 300,
        y: 0,
        width: 24,
        height: 25,
        text: "Hi",
        boundElements: [{ id: "gap-elbow", type: "arrow" }],
      });
      const gapElbow = API.createElement({
        type: "arrow",
        id: "gap-elbow",
        elbowed: true,
        x: 330,
        y: 12,
        width: 120,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 0)],
        startBinding: {
          elementId: "gap-text",
          fixedPoint: [1.25, 0.5001],
          mode: "orbit",
        } as FixedPointBinding,
        endBinding: null,
      });

      API.setElements([rect, narrowText, gapElbow]);
      act(() => {
        const liveElbow = h.app.scene.getNonDeletedElement(
          "gap-elbow",
        ) as ExcalidrawElbowArrowElement;
        h.app.scene.mutateElement(
          liveElbow,
          updateElbowArrowPoints(
            liveElbow,
            h.app.scene.getNonDeletedElementsMap(),
            { points: liveElbow.points },
          ),
        );
      });

      API.setSelectedElements([
        h.app.scene.getNonDeletedElement("gap-rect")!,
        h.app.scene.getNonDeletedElement("gap-text")!,
      ]);
      API.executeAction(actionBindText);

      const bindMap = h.app.scene.getNonDeletedElementsMap();
      const afterRect = h.app.scene.getNonDeletedElement(
        "gap-rect",
      ) as ExcalidrawBindableElement;
      const afterGapElbow = h.app.scene.getNonDeletedElement(
        "gap-elbow",
      ) as ExcalidrawElbowArrowElement;
      const bindElbowStart = getArrowEndGlobal(afterGapElbow, "start");

      expect(
        distanceToElement(afterRect, bindMap, bindElbowStart),
      ).toBeLessThanOrEqual(getBindingGap(afterRect) + 2);
      expect(bindElbowStart[0]).toBeLessThanOrEqual(
        afterRect.x + afterRect.width + getBindingGap(afterRect) + 2,
      );

      // Part B: actionWrapTextInContainer transferring gap-encoded elbow fixedPoint from ultra-narrow "I" (w=6, gap=6 -> 2.0)
      const tinyText = API.createElement({
        type: "text",
        id: "wrap-gap-text",
        x: 0,
        y: 300,
        width: 6,
        height: 25,
        text: "I",
        boundElements: [{ id: "wrap-gap-elbow", type: "arrow" }],
      });
      const wrapGapElbow = API.createElement({
        type: "arrow",
        id: "wrap-gap-elbow",
        elbowed: true,
        x: 12,
        y: 312,
        width: 120,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 0)],
        startBinding: {
          elementId: "wrap-gap-text",
          fixedPoint: [2.0, 0.5001],
          mode: "orbit",
        } as FixedPointBinding,
        endBinding: null,
      });

      API.setElements([tinyText, wrapGapElbow]);
      act(() => {
        const liveElbow = h.app.scene.getNonDeletedElement(
          "wrap-gap-elbow",
        ) as ExcalidrawElbowArrowElement;
        h.app.scene.mutateElement(
          liveElbow,
          updateElbowArrowPoints(
            liveElbow,
            h.app.scene.getNonDeletedElementsMap(),
            { points: liveElbow.points },
          ),
        );
      });

      API.setSelectedElements([
        h.app.scene.getNonDeletedElement("wrap-gap-text")!,
      ]);
      API.executeAction(actionWrapTextInContainer);

      const wrapMap = h.app.scene.getNonDeletedElementsMap();
      const afterTinyText = h.app.scene.getNonDeletedElement(
        "wrap-gap-text",
      ) as ExcalidrawTextElement;
      const wrappedRect = wrapMap.get(
        afterTinyText.containerId!,
      ) as ExcalidrawBindableElement;
      const afterWrapElbow = h.app.scene.getNonDeletedElement(
        "wrap-gap-elbow",
      ) as ExcalidrawElbowArrowElement;
      const wrapElbowStart = getArrowEndGlobal(afterWrapElbow, "start");

      expect(wrappedRect).toBeDefined();
      expect(
        distanceToElement(wrappedRect, wrapMap, wrapElbowStart),
      ).toBeLessThanOrEqual(getBindingGap(wrappedRect) + 2);
      expect(wrapElbowStart[0]).toBeLessThanOrEqual(
        wrappedRect.x + wrappedRect.width + getBindingGap(wrappedRect) + 2,
      );
    });

    it("should keep binding on text update", async () => {
      const text = API.createElement({
        type: "text",
        text: "ola",
        x: 60,
        y: 0,
        width: 100,
        height: 100,
      });

      API.setElements([text]);

      const arrow = UI.createElement("arrow", {
        x: 0,
        y: 0,
        size: 65,
      });

      expect(arrow.endBinding?.elementId).toBe(text.id);

      // delete text element by submitting empty text
      // -------------------------------------------------------------------------

      UI.clickTool("text");

      mouse.clickAt(text.x + 50, text.y + 50);
      const editor = await getTextEditor();

      expect(editor).not.toBe(null);

      fireEvent.change(editor, { target: { value: "asdasdasdasdas" } });
      fireEvent.keyDown(editor, { key: KEYS.ESCAPE });

      expect(document.querySelector(TEXT_EDITOR_SELECTOR)).toBe(null);
      expect(arrow.endBinding?.elementId).toBe(text.id);
    });

    it("should unbind on text element deletion by submitting empty text", async () => {
      const text = API.createElement({
        type: "text",
        text: "¡olá!",
        x: 60,
        y: 0,
        width: 100,
        height: 100,
      });

      API.setElements([text]);

      const arrow = UI.createElement("arrow", {
        x: 0,
        y: 0,
        size: 65,
      });

      expect(arrow.endBinding?.elementId).toBe(text.id);

      // edit text element and submit
      // -------------------------------------------------------------------------

      UI.clickTool("text");

      mouse.clickAt(text.x + 50, text.y + 50);

      const editor = await getTextEditor();

      fireEvent.change(editor, { target: { value: "" } });
      fireEvent.keyDown(editor, { key: KEYS.ESCAPE });

      expect(document.querySelector(TEXT_EDITOR_SELECTOR)).toBe(null);
      expect(arrow.endBinding).toBe(null);
    });
  });
});

describe("binding to a point-like (sub-pixel) element", () => {
  beforeEach(async () => {
    mouse.reset();
    await act(() => setLanguage(defaultLang));
    await render(<Excalidraw handleKeyboardGlobally={true} />);
  });

  // Regression: binding to a zero/near-zero-size element used to yield an
  // enormous fixedPoint ratio (offset / ~0), which exploded into an arrow
  // hundreds of thousands of px wide once the element was resized to a normal
  // size
  it.each([
    ["simple", false],
    ["elbow", true],
  ])(
    "%s arrow binds to the center and stays put when the element grows",
    (_label, elbowed) => {
      const rect = API.createElement({
        type: "rectangle",
        x: 200,
        y: 50,
        width: 0.00005,
        height: 0.00005,
      }) as NonDeleted<ExcalidrawBindableElement>;
      const arrow = API.createElement({
        type: "arrow",
        elbowed,
        x: 0,
        y: 50,
        width: 195,
        height: 0,
        points: [pointFrom(0, 0), pointFrom(195, 0)],
      }) as NonDeleted<ExcalidrawArrowElement>;
      API.setElements([rect, arrow]);

      bindBindingElement(arrow, rect, "orbit", "end", h.scene, DEFAULT_ZOOM);

      const endBinding = arrow.endBinding as FixedPointBinding;
      expect(endBinding.elementId).toBe(rect.id);
      // Point-like element => bind to center (0.5 is normalized to 0.5001)
      expect(endBinding.fixedPoint[0]).toBeCloseTo(0.5001);
      expect(endBinding.fixedPoint[1]).toBeCloseTo(0.5001);

      // Grow the element to a normal size and let bound arrows follow
      h.scene.mutateElement(rect, { width: 300, height: 200 });
      updateBoundElements(rect, h.scene);

      // The arrow endpoint must track the element (its center), not fly off
      expect(Math.abs(arrow.width)).toBeLessThan(1000);
      expect(Math.abs(arrow.height)).toBeLessThan(1000);
    },
  );
});

describe("updateBoundElements with a render environment", () => {
  it("re-measures bound arrow labels with the given environment", () => {
    const renderEnvironment: RenderEnvironment = {
      createCanvas: () => document.createElement("canvas"),
      createImage: () => ({} as HTMLImageElement),
      textMetrics: { getLineWidth: (text) => text.length * 5 },
    };
    const scene = new Scene(
      convertToExcalidrawElements(
        [
          { type: "rectangle", id: "A", x: 0, y: 0, width: 100, height: 100 },
          { type: "rectangle", id: "B", x: 400, y: 0, width: 100, height: 100 },
          {
            type: "arrow",
            x: 100,
            y: 50,
            points: [pointFrom(0, 0), pointFrom(300, 0)],
            start: { id: "A" },
            end: { id: "B" },
            label: { text: "aaaa bbbb cccc dddd eeee ffff" },
          },
        ],
        { regenerateIds: false, renderEnvironment },
      ),
      { skipValidation: true },
    );
    const label = scene
      .getNonDeletedElements()
      .find((element) => element.type === "text") as ExcalidrawTextElement;
    const rectB = scene.getElement(
      "B",
    ) as NonDeleted<ExcalidrawBindableElement>;

    expect(label.text).toBe("aaaa bbbb cccc dddd eeee ffff");
    expect(label.width).toBe(145);

    // as the drag does: move a bound shape, then its arrows (whose label the
    // default metrics would wrap after "dddd", 190px wide)
    scene.mutateElement(rectB, { x: rectB.x + 1 });
    updateBoundElements(rectB, scene, { renderEnvironment });

    expect(label.text).toBe("aaaa bbbb cccc dddd eeee ffff");
    expect(label.width).toBe(145);
  });
});

describe("actionFinalize discarding invisibly small / 1-point bound arrows (#74)", () => {
  beforeEach(async () => {
    mouse.reset();
    await render(<Excalidraw handleKeyboardGlobally={true} />);
  });

  it("cleans target boundElements, selectedElementIds, and selectedLinearElement on single-click arrow + Escape (#74)", () => {
    const r1 = API.createElement({
      type: "rectangle",
      id: "fin-r1",
      x: 100,
      y: 100,
      width: 120,
      height: 80,
    });
    API.setElements([r1]);

    UI.clickTool("arrow");
    mouse.clickAt(160, 140);
    Keyboard.keyPress(KEYS.ESCAPE);

    const arrow = h.elements.find((el) => el.type === "arrow")!;
    const liveR1 = h.elements.find((el) => el.id === r1.id)!;
    expect(arrow).toBeDefined();
    expect(arrow.isDeleted).toBe(true);
    expect(liveR1.boundElements ?? []).toEqual([]);
    expect(h.state.selectedElementIds[arrow.id]).toBeUndefined();
    expect(h.state.selectedLinearElement).toBeNull();
  });

  it("does not select deleted arrow or leave dangling target bindings when drag-creating an invisibly small arrow (#74)", () => {
    const r1 = API.createElement({
      type: "rectangle",
      id: "fin-drag-r1",
      x: 120,
      y: 120,
      width: 120,
      height: 120,
    });
    API.setElements([r1]);
    act(() => {
      h.setState({ gridModeEnabled: true, gridSize: 60 });
    });

    // Drag >= MINIMUM_ARROW_SIZE (25px) while grid-snapping collapses both
    // endpoints to (180, 180), so actionFinalize discards the 0x0 arrow
    UI.clickTool("arrow");
    mouse.downAt(180, 180);
    mouse.moveTo(205, 180);
    mouse.upAt(205, 180);

    const arrow = h.elements.find((el) => el.type === "arrow")!;
    const liveR1 = h.elements.find((el) => el.id === r1.id)!;
    expect(arrow).toBeDefined();
    expect(arrow.isDeleted).toBe(true);
    expect(liveR1.boundElements ?? []).toEqual([]);
    expect(h.state.selectedElementIds[arrow.id]).toBeUndefined();
    expect(h.state.selectedLinearElement).toBeNull();
  });

  it("deletes bound text, cleans both targets' boundElements, and clears selection when shrinking a bound labeled arrow to invisibly small (#74)", async () => {
    const r1 = API.createElement({
      type: "rectangle",
      id: "fin-shrink-r1",
      x: 100,
      y: 100,
      width: 100,
      height: 80,
    });
    const r2 = API.createElement({
      type: "rectangle",
      id: "fin-shrink-r2",
      x: 320,
      y: 100,
      width: 100,
      height: 80,
    });
    const arrow = API.createElement({
      type: "arrow",
      id: "fin-shrink-arrow",
      x: 205,
      y: 140,
      width: 110,
      height: 0,
      points: [pointFrom(0, 0), pointFrom(110, 0)],
      startBinding: {
        elementId: r1.id,
        mode: "orbit",
        fixedPoint: [1, 0.5],
      },
      endBinding: {
        elementId: r2.id,
        mode: "orbit",
        fixedPoint: [0, 0.5],
      },
    });
    const label = API.createElement({
      type: "text",
      id: "fin-shrink-label",
      x: 240,
      y: 130,
      width: 40,
      height: 20,
      containerId: arrow.id,
      text: "lbl",
    });
    const r1Bound = {
      ...r1,
      boundElements: [{ id: arrow.id, type: "arrow" as const }],
    };
    const r2Bound = {
      ...r2,
      boundElements: [{ id: arrow.id, type: "arrow" as const }],
    };
    const arrowBound = {
      ...arrow,
      boundElements: [{ id: label.id, type: "text" as const }],
    };

    API.setElements([r1Bound, r2Bound, arrowBound, label]);
    API.setSelectedElements([arrowBound]);

    // Collapse the arrow to invisibly small in-place (simulating dragging endpoint onto start)
    // and finalize via pointerup Branch 1
    const liveArrow = h.elements.find(
      (el) => el.id === arrow.id,
    ) as ExcalidrawArrowElement;
    act(() => {
      h.app.scene.mutateElement(liveArrow, {
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 0)],
        width: 0,
        height: 0,
      });
      h.setState({
        selectedLinearElement: {
          ...h.state.selectedLinearElement!,
          isDragging: true,
          selectedPointsIndices: [1],
        },
      });
    });

    const pointerUpEvent = new h.app.ownerWindow.MouseEvent("pointerup", {
      clientX: 205,
      clientY: 140,
    }) as unknown as PointerEvent;

    act(() => {
      h.app.actionManager.executeAction(actionFinalize, "ui", {
        event: pointerUpEvent,
        sceneCoords: { x: 205, y: 140 },
      });
    });

    const finalArrow = h.elements.find((el) => el.id === arrow.id)!;
    const finalLabel = h.elements.find((el) => el.id === label.id)!;
    const finalR1 = h.elements.find((el) => el.id === r1.id)!;
    const finalR2 = h.elements.find((el) => el.id === r2.id)!;
    expect(finalArrow.isDeleted).toBe(true);
    expect(finalLabel.isDeleted).toBe(true);
    expect(finalR1.boundElements ?? []).toEqual([]);
    expect(finalR2.boundElements ?? []).toEqual([]);
    expect(h.state.selectedElementIds[arrow.id]).toBeUndefined();
    expect(h.state.selectedElementIds[label.id]).toBeUndefined();
    expect(h.state.selectedLinearElement).toBeNull();

    // Verify no deferred componentDidUpdate actionFinalize timer resurrects editing state
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(h.state.selectedLinearElement).toBeNull();
  });

  it("clears selectedLinearElement without resurrecting isEditing when collapsing a bound labeled arrow in point-editing mode (#74)", async () => {
    const r1 = API.createElement({
      type: "rectangle",
      id: "fin-edit-r1",
      x: 50,
      y: 100,
      width: 100,
      height: 80,
    });
    const r2 = API.createElement({
      type: "rectangle",
      id: "fin-edit-r2",
      x: 320,
      y: 100,
      width: 100,
      height: 80,
    });
    const gap = getBindingGap(r1);
    const startX = r1.x + r1.width + gap;
    const endX = r2.x - gap;
    const arrow = API.createElement({
      type: "arrow",
      id: "fin-edit-arrow",
      x: startX,
      y: 140,
      width: endX - startX,
      height: 0,
      points: [
        pointFrom<LocalPoint>(0, 0),
        pointFrom<LocalPoint>(endX - startX, 0),
      ],
      startBinding: {
        elementId: r1.id,
        mode: "orbit",
        fixedPoint: [1, 0.5],
      },
      endBinding: {
        elementId: r2.id,
        mode: "orbit",
        fixedPoint: [0, 0.5],
      },
    });
    const label = API.createElement({
      type: "text",
      id: "fin-edit-label",
      x: 215,
      y: 130,
      width: 40,
      height: 20,
      containerId: arrow.id,
      text: "lbl",
    });
    const r1Bound = {
      ...r1,
      boundElements: [{ id: arrow.id, type: "arrow" as const }],
    };
    const r2Bound = {
      ...r2,
      boundElements: [{ id: arrow.id, type: "arrow" as const }],
    };
    const arrowBound = {
      ...arrow,
      boundElements: [{ id: label.id, type: "text" as const }],
    };

    API.setElements([r1Bound, r2Bound, arrowBound, label]);
    act(() => {
      h.app.selection.select(arrowBound);
    });

    // Enter point-editing mode (isEditing: true) and drag endpoint 1 onto endpoint 0
    expect(h.state.selectedLinearElement?.elementId).toBe(arrow.id);
    act(() => {
      h.setState({
        selectedLinearElement: {
          ...h.state.selectedLinearElement!,
          isEditing: true,
        },
      });
    });

    mouse.downAt(endX, 140);
    mouse.moveTo(startX, 140);
    mouse.upAt(startX, 140);

    const finalArrow = h.elements.find((el) => el.id === arrow.id)!;
    const finalLabel = h.elements.find((el) => el.id === label.id)!;
    const finalR1 = h.elements.find((el) => el.id === r1.id)!;
    const finalR2 = h.elements.find((el) => el.id === r2.id)!;
    expect(finalArrow.isDeleted).toBe(true);
    expect(finalLabel.isDeleted).toBe(true);
    expect(finalR1.boundElements ?? []).toEqual([]);
    expect(finalR2.boundElements ?? []).toEqual([]);
    expect(h.state.selectedElementIds[arrow.id]).toBeUndefined();
    expect(h.state.selectedElementIds[label.id]).toBeUndefined();
    expect(h.state.selectedLinearElement).toBeNull();

    // Verify no deferred componentDidUpdate actionFinalize timer resurrects editing state
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(h.state.selectedLinearElement).toBeNull();
  });
});

describe("post-redrawTextBoundingBox bound-arrow synchronization (#93)", () => {
  const getArrowEndGlobal = (
    arrow: ExcalidrawArrowElement,
    end: "start" | "end",
  ): GlobalPoint => {
    const pt =
      end === "start" ? arrow.points[0] : arrow.points[arrow.points.length - 1];
    return pointFrom<GlobalPoint>(arrow.x + pt[0], arrow.y + pt[1]);
  };

  beforeEach(async () => {
    mouse.reset();
    await render(<Excalidraw handleKeyboardGlobally={true} />);
  });

  it("addElementsFromPasteOrLibrary re-routes simple & elbow arrows after both pasted containers grow via redrawTextBoundingBox", () => {
    const r1 = API.createElement({
      type: "rectangle",
      id: "paste-r1",
      x: 0,
      y: 0,
      width: 60,
      height: 30,
      boundElements: [
        { id: "paste-t1", type: "text" },
        { id: "paste-simple", type: "arrow" },
        { id: "paste-elbow", type: "arrow" },
      ],
    });
    const t1 = API.createElement({
      type: "text",
      id: "paste-t1",
      x: 5,
      y: 5,
      text: "VeryLongUnbreakableWordA",
      containerId: r1.id,
    });
    const r2 = API.createElement({
      type: "rectangle",
      id: "paste-r2",
      x: 240,
      y: 240,
      width: 60,
      height: 30,
      boundElements: [
        { id: "paste-t2", type: "text" },
        { id: "paste-simple", type: "arrow" },
        { id: "paste-elbow", type: "arrow" },
      ],
    });
    const t2 = API.createElement({
      type: "text",
      id: "paste-t2",
      x: 245,
      y: 245,
      text: "VeryLongUnbreakableWordB",
      containerId: r2.id,
    });
    const gap = getBindingGap(r1);
    const startX = r1.x + r1.width / 2;
    const startY = r1.y + r1.height + gap;
    const endX = r2.x - gap;
    const endY = r2.y + r2.height / 2;
    const simple = API.createElement({
      type: "arrow",
      id: "paste-simple",
      x: startX,
      y: startY,
      width: endX - startX,
      height: endY - startY,
      points: [
        pointFrom<LocalPoint>(0, 0),
        pointFrom<LocalPoint>(endX - startX, endY - startY),
      ],
      startBinding: {
        elementId: r1.id,
        fixedPoint: [0.5, 1],
        mode: "orbit",
      },
      endBinding: {
        elementId: r2.id,
        fixedPoint: [0, 0.5],
        mode: "orbit",
      },
    });
    const elbow = API.createElement({
      type: "arrow",
      id: "paste-elbow",
      elbowed: true,
      roundness: null,
      x: startX,
      y: startY,
      width: endX - startX,
      height: endY - startY,
      points: [
        pointFrom<LocalPoint>(0, 0),
        pointFrom<LocalPoint>(0, endY - startY),
        pointFrom<LocalPoint>(endX - startX, endY - startY),
      ],
      startBinding: {
        elementId: r1.id,
        fixedPoint: [0.5, 1],
        mode: "orbit",
      },
      endBinding: {
        elementId: r2.id,
        fixedPoint: [0, 0.5],
        mode: "orbit",
      },
    });

    act(() => {
      h.app.addElementsFromPasteOrLibrary({
        elements: [r1, t1, r2, t2, simple, elbow],
        files: null,
        position: "center",
      });
    });

    const elementsMap = h.app.scene.getNonDeletedElementsMap();
    const pastedRects = h.elements.filter(
      (el) => !el.isDeleted && el.type === "rectangle",
    );
    const pastedArrows = h.elements.filter(
      (el): el is NonDeleted<ExcalidrawArrowElement> =>
        !el.isDeleted && isArrowElement(el),
    );
    expect(pastedRects).toHaveLength(2);
    expect(pastedArrows).toHaveLength(2);

    const pastedSimple = pastedArrows.find((a) => !isElbowArrow(a))!;
    const pastedElbow = pastedArrows.find((a) => isElbowArrow(a))!;
    const c1 = elementsMap.get(pastedSimple.startBinding!.elementId)!;
    const c2 = elementsMap.get(pastedSimple.endBinding!.elementId)!;
    if (!isBindableElement(c1) || !isBindableElement(c2)) {
      throw new Error("Expected bindable pasted containers");
    }

    // Both containers grew in height from 30
    expect(c1.height).toBeGreaterThan(80);
    expect(c2.height).toBeGreaterThan(80);

    const simpleStart = getArrowEndGlobal(pastedSimple, "start");
    const simpleEnd = getArrowEndGlobal(pastedSimple, "end");
    const elbowStart = getArrowEndGlobal(pastedElbow, "start");
    const elbowEnd = getArrowEndGlobal(pastedElbow, "end");

    // Start endpoint must sit outside c1's post-growth bottom edge (not buried inside!)
    expect(simpleStart[1]).toBeGreaterThanOrEqual(
      c1.y + c1.height + getBindingGap(c1) - 2,
    );
    expect(elbowStart[1]).toBeGreaterThanOrEqual(c1.y + c1.height - 1);
    // End endpoint must track c2's shifted vertical midpoint (fixedPoint [0, 0.5]):
    // simple orbit arrows intersect c2's left gap edge diagonally along the ray from c1,
    // so verify it moved well past c2's pre-growth height and matches updateBoundPoint exactly.
    expect(simpleEnd[1]).toBeGreaterThan(c2.y + 30);
    const expectedSimpleEndLocal = updateBoundPoint(
      pastedSimple,
      "endBinding",
      pastedSimple.endBinding,
      c2,
      elementsMap,
    );
    expect(expectedSimpleEndLocal).not.toBeNull();
    expect(
      pointDistance(
        simpleEnd,
        LinearElementEditor.getPointGlobalCoordinates(
          pastedSimple,
          expectedSimpleEndLocal!,
          elementsMap,
        ),
      ),
    ).toBeLessThanOrEqual(0.5);
    expect(Math.abs(elbowEnd[1] - (c2.y + c2.height / 2))).toBeLessThanOrEqual(
      4,
    );
    expect(distanceToElement(c1, elementsMap, simpleStart)).toBeLessThanOrEqual(
      getBindingGap(c1) + 2,
    );
    expect(distanceToElement(c2, elementsMap, simpleEnd)).toBeLessThanOrEqual(
      getBindingGap(c2) + 2,
    );
    expect(distanceToElement(c1, elementsMap, elbowStart)).toBeLessThanOrEqual(
      getBindingGap(c1) + 2,
    );
    expect(distanceToElement(c2, elementsMap, elbowEnd)).toBeLessThanOrEqual(
      getBindingGap(c2) + 2,
    );
  });

  it("advanceDuplicatedListMarkers and applyListMarkerAdvances keep bound arrows attached on container growth/shrink and freestanding text resize", () => {
    // Part A: tight container "9." -> "10." wraps onto 2 lines (grows height) and back to "9." (shrinks height)
    const rect = API.createElement({
      type: "rectangle",
      id: "lm-rect",
      x: 0,
      y: 0,
      width: 32,
      height: 36,
      boundElements: [
        { id: "lm-rect-txt", type: "text" },
        { id: "lm-simple", type: "arrow" },
        { id: "lm-elbow", type: "arrow" },
      ],
    });
    const rectText = API.createElement({
      type: "text",
      id: "lm-rect-txt",
      x: 6,
      y: 6,
      text: "9.",
      containerId: rect.id,
    });
    const gap = getBindingGap(rect);
    const simpleArrow = API.createElement({
      type: "arrow",
      id: "lm-simple",
      x: 16,
      y: rect.y + rect.height + gap,
      width: 0,
      height: 160,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 160)],
      startBinding: {
        elementId: rect.id,
        fixedPoint: [0.5, 1],
        mode: "orbit",
      },
      endBinding: null,
    });
    const elbowArrow = API.createElement({
      type: "arrow",
      id: "lm-elbow",
      elbowed: true,
      roundness: null,
      x: 16,
      y: rect.y + rect.height + gap,
      width: 0,
      height: 160,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 160)],
      startBinding: {
        elementId: rect.id,
        fixedPoint: [0.5, 1],
        mode: "orbit",
      },
      endBinding: null,
    });

    // Part B: freestanding text "9." -> "10." -> "9."
    const freeText = API.createElement({
      type: "text",
      id: "lm-free-txt",
      x: 200,
      y: 20,
      width: 20,
      height: 25,
      text: "9.",
      textAlign: "left",
      boundElements: [{ id: "lm-free-arrow", type: "arrow" }],
    });
    const freeGap = getBindingGap(freeText);
    const freeArrow = API.createElement({
      type: "arrow",
      id: "lm-free-arrow",
      x: freeText.x + freeText.width + freeGap,
      y: freeText.y + freeText.height / 2,
      width: 140,
      height: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(140, 0)],
      startBinding: {
        elementId: freeText.id,
        fixedPoint: [1, 0.5],
        mode: "orbit",
      },
      endBinding: null,
    });

    API.setElements([
      rect,
      rectText,
      simpleArrow,
      elbowArrow,
      freeText,
      freeArrow,
    ]);
    act(() => {
      const liveElbow = h.app.scene.getNonDeletedElement("lm-elbow");
      if (liveElbow && isElbowArrow(liveElbow)) {
        h.app.scene.mutateElement(
          liveElbow,
          updateElbowArrowPoints(
            liveElbow,
            h.app.scene.getNonDeletedElementsMap(),
            { points: liveElbow.points },
          ),
        );
      }
    });

    const initialFreeWidth = h.app.scene.getNonDeletedElement(
      freeText.id,
    )!.width;

    // 1. Advance container "9." -> "10."
    let advances: ReturnType<typeof advanceDuplicatedListMarkers> = [];
    act(() => {
      advances = advanceDuplicatedListMarkers(
        [
          h.app.scene.getNonDeletedElement(rect.id)!,
          h.app.scene.getNonDeletedElement(rectText.id)!,
        ],
        h.app.scene,
        h.app.renderEnvironment,
      );
    });
    expect(advances).toHaveLength(1);

    const elementsMap1 = h.app.scene.getNonDeletedElementsMap();
    const grownRect = h.app.scene.getNonDeletedElement(rect.id)!;
    const simpleAfterGrow = h.app.scene.getNonDeletedElement(simpleArrow.id)!;
    const elbowAfterGrow = h.app.scene.getNonDeletedElement(elbowArrow.id)!;
    if (
      !isBindableElement(grownRect) ||
      !isArrowElement(simpleAfterGrow) ||
      !isArrowElement(elbowAfterGrow)
    ) {
      throw new Error("Expected bindable rect and arrows");
    }
    expect(grownRect.height).toBeGreaterThan(36);
    expect(
      getArrowEndGlobal(simpleAfterGrow, "start")[1],
    ).toBeGreaterThanOrEqual(
      grownRect.y + grownRect.height + getBindingGap(grownRect) - 2,
    );
    expect(
      getArrowEndGlobal(elbowAfterGrow, "start")[1],
    ).toBeGreaterThanOrEqual(grownRect.y + grownRect.height - 1);
    expect(
      distanceToElement(
        grownRect,
        elementsMap1,
        getArrowEndGlobal(simpleAfterGrow, "start"),
      ),
    ).toBeLessThanOrEqual(getBindingGap(grownRect) + 2);
    expect(
      distanceToElement(
        grownRect,
        elementsMap1,
        getArrowEndGlobal(elbowAfterGrow, "start"),
      ),
    ).toBeLessThanOrEqual(getBindingGap(grownRect) + 2);

    // 2. Revert "prev" ("10." -> "9."): container shrinks back to 36 and arrows follow back
    act(() => {
      applyListMarkerAdvances(
        advances,
        "prev",
        h.app.scene,
        h.app.renderEnvironment,
      );
    });
    const elementsMap2 = h.app.scene.getNonDeletedElementsMap();
    const shrunkRect = h.app.scene.getNonDeletedElement(rect.id)!;
    const simpleAfterShrink = h.app.scene.getNonDeletedElement(simpleArrow.id)!;
    const elbowAfterShrink = h.app.scene.getNonDeletedElement(elbowArrow.id)!;
    if (
      !isBindableElement(shrunkRect) ||
      !isArrowElement(simpleAfterShrink) ||
      !isArrowElement(elbowAfterShrink)
    ) {
      throw new Error("Expected bindable rect and arrows");
    }
    expect(shrunkRect.height).toBe(36);
    expect(
      getArrowEndGlobal(simpleAfterShrink, "start")[1],
    ).toBeLessThanOrEqual(
      shrunkRect.y + shrunkRect.height + getBindingGap(shrunkRect) + 2,
    );
    expect(
      distanceToElement(
        shrunkRect,
        elementsMap2,
        getArrowEndGlobal(simpleAfterShrink, "start"),
      ),
    ).toBeLessThanOrEqual(getBindingGap(shrunkRect) + 2);
    expect(
      distanceToElement(
        shrunkRect,
        elementsMap2,
        getArrowEndGlobal(elbowAfterShrink, "start"),
      ),
    ).toBeLessThanOrEqual(getBindingGap(shrunkRect) + 2);

    // 3. Re-advance "next" ("9." -> "10."): grows again and arrows follow outward
    act(() => {
      applyListMarkerAdvances(
        advances,
        "next",
        h.app.scene,
        h.app.renderEnvironment,
      );
    });
    const grownAgain = h.app.scene.getNonDeletedElement(rect.id)!;
    const simpleAfterNext = h.app.scene.getNonDeletedElement(simpleArrow.id)!;
    if (!isBindableElement(grownAgain) || !isArrowElement(simpleAfterNext)) {
      throw new Error("Expected bindable rect and arrow");
    }
    expect(grownAgain.height).toBeGreaterThan(36);
    expect(
      getArrowEndGlobal(simpleAfterNext, "start")[1],
    ).toBeGreaterThanOrEqual(
      grownAgain.y + grownAgain.height + getBindingGap(grownAgain) - 2,
    );

    // 4. Freestanding text "9." -> "10." -> "9."
    let freeAdvances: ReturnType<typeof advanceDuplicatedListMarkers> = [];
    act(() => {
      freeAdvances = advanceDuplicatedListMarkers(
        [h.app.scene.getNonDeletedElement(freeText.id)!],
        h.app.scene,
        h.app.renderEnvironment,
      );
    });
    expect(freeAdvances).toHaveLength(1);
    const grownFree = h.app.scene.getNonDeletedElement(freeText.id)!;
    const freeArrowGrown = h.app.scene.getNonDeletedElement(freeArrow.id)!;
    if (!isBindableElement(grownFree) || !isArrowElement(freeArrowGrown)) {
      throw new Error("Expected freestanding text and arrow");
    }
    expect(grownFree.width).toBeGreaterThan(initialFreeWidth);
    expect(
      getArrowEndGlobal(freeArrowGrown, "start")[0],
    ).toBeGreaterThanOrEqual(
      grownFree.x + grownFree.width + getBindingGap(grownFree) - 2,
    );

    act(() => {
      applyListMarkerAdvances(
        freeAdvances,
        "prev",
        h.app.scene,
        h.app.renderEnvironment,
      );
    });
    const shrunkFree = h.app.scene.getNonDeletedElement(freeText.id)!;
    const freeArrowShrunk = h.app.scene.getNonDeletedElement(freeArrow.id)!;
    if (!isBindableElement(shrunkFree) || !isArrowElement(freeArrowShrunk)) {
      throw new Error("Expected freestanding text and arrow");
    }
    expect(shrunkFree.width).toBe(initialFreeWidth);
    expect(getArrowEndGlobal(freeArrowShrunk, "start")[0]).toBeLessThanOrEqual(
      shrunkFree.x + shrunkFree.width + getBindingGap(shrunkFree) + 2,
    );
  });

  it("textWysiwyg handleSubmit re-routes simple & elbow arrows when redrawTextBoundingBox widens a narrow container on submit", async () => {
    // Narrow diamond (width=24 => maxTextWidth = 24*0.5 - 10 = 2 < 10px char width):
    // onInput does not widen width, while handleSubmit's redrawTextBoundingBox grows width to 40.
    const diamond = API.createElement({
      type: "diamond",
      id: "wys-diamond",
      x: 20,
      y: 20,
      width: 24,
      height: 80,
      boundElements: [
        { id: "wys-simple", type: "arrow" },
        { id: "wys-elbow", type: "arrow" },
      ],
    });
    const gap = getBindingGap(diamond);
    const simpleArrow = API.createElement({
      type: "arrow",
      id: "wys-simple",
      x: diamond.x + diamond.width + gap,
      y: diamond.y + diamond.height / 2,
      width: 200,
      height: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(200, 0)],
      startBinding: {
        elementId: diamond.id,
        fixedPoint: [1, 0.5],
        mode: "orbit",
      },
      endBinding: null,
    });
    const elbowArrow = API.createElement({
      type: "arrow",
      id: "wys-elbow",
      elbowed: true,
      roundness: null,
      x: diamond.x + diamond.width + gap,
      y: diamond.y + diamond.height / 2,
      width: 200,
      height: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(200, 0)],
      startBinding: {
        elementId: diamond.id,
        fixedPoint: [1, 0.5],
        mode: "orbit",
      },
      endBinding: null,
    });

    API.setElements([diamond, simpleArrow, elbowArrow]);
    act(() => {
      const liveElbow = h.app.scene.getNonDeletedElement("wys-elbow");
      if (liveElbow && isElbowArrow(liveElbow)) {
        h.app.scene.mutateElement(
          liveElbow,
          updateElbowArrowPoints(
            liveElbow,
            h.app.scene.getNonDeletedElementsMap(),
            { points: liveElbow.points },
          ),
        );
      }
    });

    UI.clickTool("selection");
    mouse.doubleClickAt(
      diamond.x + diamond.width / 2,
      diamond.y + diamond.height / 2,
    );
    const editor = await getTextEditor();
    expect(editor).not.toBeNull();

    updateTextEditor(editor, "W");
    fireEvent.keyDown(editor, { key: KEYS.ESCAPE });

    const elementsMap = h.app.scene.getNonDeletedElementsMap();
    const afterDiamond = h.app.scene.getNonDeletedElement(diamond.id)!;
    const afterSimple = h.app.scene.getNonDeletedElement(simpleArrow.id)!;
    const afterElbow = h.app.scene.getNonDeletedElement(elbowArrow.id)!;
    if (
      !isBindableElement(afterDiamond) ||
      !isArrowElement(afterSimple) ||
      !isArrowElement(afterElbow)
    ) {
      throw new Error("Expected diamond and arrows");
    }

    expect(afterDiamond.width).toBeGreaterThan(24);
    const simpleStart = getArrowEndGlobal(afterSimple, "start");
    const elbowStart = getArrowEndGlobal(afterElbow, "start");
    expect(simpleStart[0]).toBeGreaterThanOrEqual(
      afterDiamond.x + afterDiamond.width + getBindingGap(afterDiamond) - 2,
    );
    expect(elbowStart[0]).toBeGreaterThanOrEqual(
      afterDiamond.x + afterDiamond.width - 1,
    );
    expect(
      distanceToElement(afterDiamond, elementsMap, simpleStart),
    ).toBeLessThanOrEqual(getBindingGap(afterDiamond) + 2);
    expect(
      distanceToElement(afterDiamond, elementsMap, elbowStart),
    ).toBeLessThanOrEqual(getBindingGap(afterDiamond) + 2);
  });

  it("actionChangeTextAlign and actionChangeVerticalAlign re-route bound arrows when redrawTextBoundingBox grows an undersized container and preserve clean Undo", () => {
    // Part A: actionChangeTextAlign grows undersized container height
    const rect1 = API.createElement({
      type: "rectangle",
      id: "align-r1",
      x: 0,
      y: 0,
      width: 60,
      height: 30,
      boundElements: [
        { id: "align-t1", type: "text" },
        { id: "align-simple", type: "arrow" },
        { id: "align-elbow", type: "arrow" },
      ],
    });
    const text1 = API.createElement({
      type: "text",
      id: "align-t1",
      x: 5,
      y: 5,
      text: "line1\nline2\nline3\nline4",
      textAlign: "center",
      containerId: rect1.id,
    });
    const gap1 = getBindingGap(rect1);
    const simple1 = API.createElement({
      type: "arrow",
      id: "align-simple",
      x: 30,
      y: rect1.y + rect1.height + gap1,
      width: 0,
      height: 200,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 200)],
      startBinding: {
        elementId: rect1.id,
        fixedPoint: [0.5, 1],
        mode: "orbit",
      },
      endBinding: null,
    });
    const elbow1 = API.createElement({
      type: "arrow",
      id: "align-elbow",
      elbowed: true,
      roundness: null,
      x: 30,
      y: rect1.y + rect1.height + gap1,
      width: 0,
      height: 200,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 200)],
      startBinding: {
        elementId: rect1.id,
        fixedPoint: [0.5, 1],
        mode: "orbit",
      },
      endBinding: null,
    });

    // Part B: actionChangeVerticalAlign grows undersized container height
    const rect2 = API.createElement({
      type: "rectangle",
      id: "valign-r2",
      x: 200,
      y: 0,
      width: 120,
      height: 30,
      boundElements: [
        { id: "valign-t2", type: "text" },
        { id: "valign-arrow", type: "arrow" },
      ],
    });
    const text2 = API.createElement({
      type: "text",
      id: "valign-t2",
      x: 210,
      y: 5,
      text: "line1\nline2\nline3\nline4",
      verticalAlign: VERTICAL_ALIGN.MIDDLE,
      containerId: rect2.id,
    });
    const gap2 = getBindingGap(rect2);
    const arrow2 = API.createElement({
      type: "arrow",
      id: "valign-arrow",
      x: 260,
      y: rect2.y + rect2.height + gap2,
      width: 0,
      height: 200,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 200)],
      startBinding: {
        elementId: rect2.id,
        fixedPoint: [0.5, 1],
        mode: "orbit",
      },
      endBinding: null,
    });

    API.updateScene({
      elements: [rect1, text1, simple1, elbow1, rect2, text2, arrow2],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    act(() => {
      const liveElbow = h.app.scene.getNonDeletedElement("align-elbow");
      if (liveElbow && isElbowArrow(liveElbow)) {
        h.app.scene.mutateElement(
          liveElbow,
          updateElbowArrowPoints(
            liveElbow,
            h.app.scene.getNonDeletedElementsMap(),
            { points: liveElbow.points },
          ),
        );
      }
    });

    // 1. actionChangeTextAlign on rect1
    const preActionRect1 = h.app.scene.getNonDeletedElement(rect1.id)!;
    const preActionSimple1 = h.app.scene.getNonDeletedElement(simple1.id)!;
    API.setSelectedElements([preActionRect1]);
    act(() => {
      h.app.actionManager.executeAction(actionChangeTextAlign, "ui", "left");
    });

    // Pre-action live scene references must not be mutated in place
    expect(preActionRect1.height).toBe(30);
    expect(preActionSimple1.y).toBe(rect1.y + 30 + gap1);

    const mapAfterTextAlign = h.app.scene.getNonDeletedElementsMap();
    const r1After = h.app.scene.getNonDeletedElement(rect1.id)!;
    const s1After = h.app.scene.getNonDeletedElement(simple1.id)!;
    const e1After = h.app.scene.getNonDeletedElement(elbow1.id)!;
    const t1After = h.app.scene.getNonDeletedElement(text1.id)!;
    if (
      !isBindableElement(r1After) ||
      !isArrowElement(s1After) ||
      !isArrowElement(e1After) ||
      !isTextElement(t1After)
    ) {
      throw new Error("Expected rect, arrows, and text");
    }
    expect(t1After.textAlign).toBe("left");
    expect(r1After.height).toBeGreaterThan(30);
    expect(getArrowEndGlobal(s1After, "start")[1]).toBeGreaterThanOrEqual(
      r1After.y + r1After.height + getBindingGap(r1After) - 2,
    );
    expect(getArrowEndGlobal(e1After, "start")[1]).toBeGreaterThanOrEqual(
      r1After.y + r1After.height - 1,
    );
    expect(
      distanceToElement(
        r1After,
        mapAfterTextAlign,
        getArrowEndGlobal(s1After, "start"),
      ),
    ).toBeLessThanOrEqual(getBindingGap(r1After) + 2);
    expect(
      distanceToElement(
        r1After,
        mapAfterTextAlign,
        getArrowEndGlobal(e1After, "start"),
      ),
    ).toBeLessThanOrEqual(getBindingGap(r1After) + 2);

    // Undo delta captures both the alignment change and container/arrow updates
    const latestUndoDelta = API.getUndoStack().at(-1);
    expect(latestUndoDelta?.elements.updated[rect1.id]?.inserted.height).toBe(
      30,
    );
    expect(latestUndoDelta?.elements.updated[text1.id]?.inserted).toMatchObject(
      {
        textAlign: "center",
      },
    );

    // Undo reverts textAlign cleanly and keeps bound arrows synced with container
    // (ElementsDelta.redrawTextBoundingBoxes enforces container-fits-text on delta apply)
    act(() => {
      Keyboard.undo();
    });
    const mapAfterUndo = h.app.scene.getNonDeletedElementsMap();
    const r1Undone = h.app.scene.getNonDeletedElement(rect1.id)!;
    const s1Undone = h.app.scene.getNonDeletedElement(simple1.id)!;
    const e1Undone = h.app.scene.getNonDeletedElement(elbow1.id)!;
    const t1Undone = h.app.scene.getNonDeletedElement(text1.id)!;
    if (
      !isBindableElement(r1Undone) ||
      !isArrowElement(s1Undone) ||
      !isArrowElement(e1Undone) ||
      !isTextElement(t1Undone)
    ) {
      throw new Error("Expected undone rect, arrows, and text");
    }
    expect(t1Undone.textAlign).toBe("center");
    expect(getArrowEndGlobal(s1Undone, "start")[1]).toBeGreaterThanOrEqual(
      r1Undone.y + r1Undone.height + getBindingGap(r1Undone) - 2,
    );
    expect(
      distanceToElement(
        r1Undone,
        mapAfterUndo,
        getArrowEndGlobal(s1Undone, "start"),
      ),
    ).toBeLessThanOrEqual(getBindingGap(r1Undone) + 2);
    expect(
      distanceToElement(
        r1Undone,
        mapAfterUndo,
        getArrowEndGlobal(e1Undone, "start"),
      ),
    ).toBeLessThanOrEqual(getBindingGap(r1Undone) + 2);

    // Redo restores textAlign cleanly with bound arrows still attached
    act(() => {
      Keyboard.redo();
    });
    const mapAfterRedo = h.app.scene.getNonDeletedElementsMap();
    const r1Redone = h.app.scene.getNonDeletedElement(rect1.id)!;
    const s1Redone = h.app.scene.getNonDeletedElement(simple1.id)!;
    const t1Redone = h.app.scene.getNonDeletedElement(text1.id)!;
    if (
      !isBindableElement(r1Redone) ||
      !isArrowElement(s1Redone) ||
      !isTextElement(t1Redone)
    ) {
      throw new Error("Expected redone rect, arrow, and text");
    }
    expect(t1Redone.textAlign).toBe("left");
    expect(
      distanceToElement(
        r1Redone,
        mapAfterRedo,
        getArrowEndGlobal(s1Redone, "start"),
      ),
    ).toBeLessThanOrEqual(getBindingGap(r1Redone) + 2);

    // 2. actionChangeVerticalAlign on rect2
    API.setSelectedElements([h.app.scene.getNonDeletedElement(rect2.id)!]);
    act(() => {
      h.app.actionManager.executeAction(
        actionChangeVerticalAlign,
        "ui",
        VERTICAL_ALIGN.TOP,
      );
    });

    const mapAfterVAlign = h.app.scene.getNonDeletedElementsMap();
    const r2After = h.app.scene.getNonDeletedElement(rect2.id)!;
    const a2After = h.app.scene.getNonDeletedElement(arrow2.id)!;
    const t2After = h.app.scene.getNonDeletedElement(text2.id)!;
    if (
      !isBindableElement(r2After) ||
      !isArrowElement(a2After) ||
      !isTextElement(t2After)
    ) {
      throw new Error("Expected rect, arrow, and text");
    }
    expect(t2After.verticalAlign).toBe(VERTICAL_ALIGN.TOP);
    expect(r2After.height).toBeGreaterThan(30);
    expect(getArrowEndGlobal(a2After, "start")[1]).toBeGreaterThanOrEqual(
      r2After.y + r2After.height + getBindingGap(r2After) - 2,
    );
    expect(
      distanceToElement(
        r2After,
        mapAfterVAlign,
        getArrowEndGlobal(a2After, "start"),
      ),
    ).toBeLessThanOrEqual(getBindingGap(r2After) + 2);
  });

  it("ElementsDelta.applyTo re-routes simple & elbow bound arrows when a text-only delta grows an untouched container via redrawTextBoundingBoxes", () => {
    const rect = API.createElement({
      type: "rectangle",
      id: "delta-r1",
      index: "a0" as FractionalIndex,
      x: 0,
      y: 0,
      width: 60,
      height: 35,
      boundElements: [
        { id: "delta-t1", type: "text" },
        { id: "delta-simple", type: "arrow" },
        { id: "delta-elbow", type: "arrow" },
      ],
    });
    const text = API.createElement({
      type: "text",
      id: "delta-t1",
      index: "a1" as FractionalIndex,
      x: 5,
      y: 5,
      text: "hi",
      containerId: rect.id,
    });
    const gap = getBindingGap(rect);
    const simple = API.createElement({
      type: "arrow",
      id: "delta-simple",
      index: "a2" as FractionalIndex,
      x: 30,
      y: rect.y + rect.height + gap,
      width: 0,
      height: 200,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 200)],
      startBinding: {
        elementId: rect.id,
        fixedPoint: [0.5, 1],
        mode: "orbit",
      },
      endBinding: null,
    });
    const rawElbow = API.createElement({
      type: "arrow",
      id: "delta-elbow",
      index: "a3" as FractionalIndex,
      elbowed: true,
      roundness: null,
      x: 30,
      y: rect.y + rect.height + gap,
      width: 0,
      height: 200,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 200)],
      startBinding: {
        elementId: rect.id,
        fixedPoint: [0.5, 1],
        mode: "orbit",
      },
      endBinding: null,
    });
    const initialMap = arrayToMap([
      rect,
      text,
      simple,
      rawElbow,
    ]) as NonDeletedSceneElementsMap;
    if (!isElbowArrow(rawElbow)) {
      throw new Error("Expected elbow arrow");
    }
    const elbow = newElementWith(
      rawElbow,
      updateElbowArrowPoints(rawElbow, initialMap, { points: rawElbow.points }),
    );
    const beforeElements = arrayToMap([
      rect,
      text,
      simple,
      elbow,
    ]) as SceneElementsMap;
    const updatedText = newElementWith(text, {
      originalText: "line1\nline2\nline3\nline4",
      text: "line1\nline2\nline3\nline4",
    });
    const afterElements = arrayToMap([
      rect,
      updatedText,
      simple,
      elbow,
    ]) as SceneElementsMap;

    const delta = ElementsDelta.calculate(beforeElements, afterElements);
    expect(Object.keys(delta.updated)).toEqual([text.id]);

    const prevSimpleY = simple.y;
    const prevElbowStartY = getArrowEndGlobal(elbow, "start")[1];

    const [appliedElements, containsVisibleChange] = delta.applyTo(
      beforeElements,
      beforeElements,
      {
        excludedProperties: new Set(["version", "versionNonce"]),
      },
    );
    expect(containsVisibleChange).toBe(true);

    // Caller-owned pre-apply elements must never be mutated in place
    expect(rect.height).toBe(35);
    expect(simple.y).toBe(prevSimpleY);
    expect(getArrowEndGlobal(elbow, "start")[1]).toBe(prevElbowStartY);

    const appliedRect = appliedElements.get(rect.id);
    const appliedSimple = appliedElements.get(simple.id);
    const appliedElbow = appliedElements.get(elbow.id);
    if (
      !appliedRect ||
      !appliedSimple ||
      !appliedElbow ||
      !isBindableElement(appliedRect) ||
      !isArrowElement(appliedSimple) ||
      !isArrowElement(appliedElbow)
    ) {
      throw new Error("Expected applied rect and arrows");
    }

    expect(appliedRect.height).toBeGreaterThan(35);
    expect(getArrowEndGlobal(appliedSimple, "start")[1]).toBeGreaterThanOrEqual(
      appliedRect.y + appliedRect.height + getBindingGap(appliedRect) - 2,
    );
    expect(getArrowEndGlobal(appliedElbow, "start")[1]).toBeGreaterThanOrEqual(
      appliedRect.y + appliedRect.height - 1,
    );
    expect(
      distanceToElement(
        appliedRect,
        appliedElements,
        getArrowEndGlobal(appliedSimple, "start"),
      ),
    ).toBeLessThanOrEqual(getBindingGap(appliedRect) + 2);
    expect(
      distanceToElement(
        appliedRect,
        appliedElements,
        getArrowEndGlobal(appliedElbow, "start"),
      ),
    ).toBeLessThanOrEqual(getBindingGap(appliedRect) + 2);
  });
});
