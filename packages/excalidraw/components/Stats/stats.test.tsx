import { degreesToRadians, pointFrom, pointRotateRads } from "@excalidraw/math";
import { act, fireEvent, queryByTestId } from "@testing-library/react";
import React from "react";
import { vi } from "vitest";

import {
  DEFAULT_ZOOM,
  ROUNDNESS,
  STICKY_NOTE_MIN_SIZE,
  setDateTimeForTests,
  reseed,
} from "@excalidraw/common";

import {
  CaptureUpdateAction,
  LinearElementEditor,
  bindBindingElement,
  bindBindingElementToFixedPoint,
  computeBoundTextPosition,
  distanceToElement,
  getBindingGap,
  getGlobalFixedPointForBindableElement,
  isImageElement,
  isInGroup,
  isLinearElement,
  isTextElement,
  newElementWith,
  redrawTextBoundingBox,
  updateBoundArrow,
} from "@excalidraw/element";

import type { Degrees, LocalPoint, Radians } from "@excalidraw/math";

import type {
  ExcalidrawArrowElement,
  ExcalidrawBindableElement,
  ExcalidrawElbowArrowElement,
  ExcalidrawElement,
  ExcalidrawImageElement,
  ExcalidrawLinearElement,
  ExcalidrawTextElement,
  ExcalidrawTextElementWithContainer,
  FileId,
  ImageCrop,
  NonDeleted,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";

import { Excalidraw, getCommonBounds } from "../..";
import { actionGroup } from "../../actions";
import { t } from "../../i18n";
import * as StaticScene from "../../renderer/staticScene";
import { API } from "../../tests/helpers/api";
import { Keyboard, Pointer, UI } from "../../tests/helpers/ui";
import { getTextEditor, updateTextEditor } from "../../tests/queries/dom";
import {
  GlobalTestState,
  mockBoundingClientRect,
  render,
  restoreOriginalGetBoundingClientRect,
} from "../../tests/test-utils";

import { useApp, useExcalidrawAppState } from "../App";

import { handleDimensionChange } from "./Dimension";
import { getStepSizedValue, moveElement } from "./utils";

import { StatsInner } from "./index";

const { h } = window;
const mouse = new Pointer("mouse");
const renderStaticScene = vi.spyOn(StaticScene, "renderStaticScene");
let stats: HTMLElement | null = null;
let elementStats: HTMLElement | null | undefined = null;

const testInputProperty = (
  element: ExcalidrawElement,
  property: "x" | "y" | "width" | "height" | "angle" | "fontSize",
  label: string,
  initialValue: number,
  nextValue: number,
) => {
  const input = UI.queryStatsProperty(label)?.querySelector(
    ".drag-input",
  ) as HTMLInputElement;
  expect(input).toBeDefined();
  expect(input.value).toBe(initialValue.toString());
  UI.updateInput(input, String(nextValue));
  if (property === "angle") {
    expect(element[property]).toBe(
      degreesToRadians(Number(nextValue) as Degrees),
    );
  } else if (property === "fontSize" && isTextElement(element)) {
    expect(element[property]).toBe(Number(nextValue));
  } else if (property !== "fontSize") {
    expect(element[property]).toBe(Number(nextValue));
  }
};

describe("step sized value", () => {
  it("should return edge values correctly", () => {
    const steps = [10, 15, 20, 25, 30];
    const values = [10, 15, 20, 25, 30];

    steps.forEach((step, idx) => {
      expect(getStepSizedValue(values[idx], step)).toEqual(values[idx]);
    });
  });

  it("step sized value lies in the middle", () => {
    let stepSize = 15;
    let values = [7.5, 9, 12, 14.99, 15, 22.49];

    values.forEach((value) => {
      expect(getStepSizedValue(value, stepSize)).toEqual(15);
    });

    stepSize = 10;
    values = [-5, 4.99, 0, 1.23];
    values.forEach((value) => {
      expect(getStepSizedValue(value, stepSize)).toEqual(0);
    });
  });
});

describe("binding with linear elements", () => {
  beforeEach(async () => {
    localStorage.clear();
    renderStaticScene.mockClear();
    reseed(19);
    setDateTimeForTests("201933152653");

    await render(<Excalidraw handleKeyboardGlobally={true} />);

    API.setElements([]);

    fireEvent.contextMenu(GlobalTestState.interactiveCanvas, {
      button: 2,
      clientX: 1,
      clientY: 1,
    });
    const contextMenu = UI.queryContextMenu();
    fireEvent.click(queryByTestId(contextMenu!, "stats")!);
    stats = UI.queryStats();

    UI.clickTool("rectangle");
    mouse.down();
    mouse.up(200, 100);

    UI.clickTool("arrow");
    mouse.down(-5, 0);
    mouse.up(300, 50);

    elementStats = stats?.querySelector("#elementStats");
  });

  beforeAll(() => {
    mockBoundingClientRect();
  });

  afterAll(() => {
    restoreOriginalGetBoundingClientRect();
  });

  it("should remain bound to linear element on small position change", async () => {
    const linear = h.elements[1] as ExcalidrawLinearElement;
    const inputX = UI.queryStatsProperty("X")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(linear.startBinding).not.toBe(null);
    expect(inputX).not.toBeNull();
    UI.updateInput(inputX, String("184"));
    expect(linear.startBinding).not.toBe(null);
  });

  it("should unbind linear element on large position change", async () => {
    const linear = h.elements[1] as ExcalidrawLinearElement;
    const inputX = UI.queryStatsProperty("X")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;

    expect(linear.startBinding).not.toBe(null);
    expect(inputX).not.toBeNull();
    UI.updateInput(inputX, String("254"));
    expect(linear.startBinding).toBe(null);
  });
});

// single element
describe("stats for a generic element", () => {
  beforeEach(async () => {
    localStorage.clear();
    renderStaticScene.mockClear();
    reseed(7);
    setDateTimeForTests("201933152653");

    await render(<Excalidraw handleKeyboardGlobally={true} />);

    API.setElements([]);

    fireEvent.contextMenu(GlobalTestState.interactiveCanvas, {
      button: 2,
      clientX: 1,
      clientY: 1,
    });
    const contextMenu = UI.queryContextMenu();
    fireEvent.click(queryByTestId(contextMenu!, "stats")!);
    stats = UI.queryStats();

    UI.clickTool("rectangle");
    mouse.down();
    mouse.up(200, 100);
    elementStats = stats?.querySelector("#elementStats");
  });

  beforeAll(() => {
    mockBoundingClientRect();
  });

  afterAll(() => {
    restoreOriginalGetBoundingClientRect();
  });

  it("should open stats", () => {
    expect(stats).toBeDefined();
    expect(elementStats).toBeDefined();

    // title
    const title = elementStats?.querySelector("h3");
    expect(title?.lastChild?.nodeValue)?.toBe(t("stats.elementProperties"));

    // element type
    const elementType = queryByTestId(elementStats!, "stats-element-type");
    expect(elementType).toBeDefined();
    expect(elementType?.lastChild?.nodeValue).toBe(t("element.rectangle"));

    // properties
    ["X", "Y", "W", "H", "A"].forEach((label) => () => {
      expect(
        stats!.querySelector?.(`.drag-input-container[data-testid="${label}"]`),
      ).toBeDefined();
    });
  });

  it("should be able to edit all properties for a general element", () => {
    const rectangle = h.elements[0];
    const initialX = rectangle.x;
    const initialY = rectangle.y;

    testInputProperty(rectangle, "width", "W", 200, 100);
    testInputProperty(rectangle, "height", "H", 100, 200);
    testInputProperty(rectangle, "x", "X", initialX, 230);
    testInputProperty(rectangle, "y", "Y", initialY, 220);
    testInputProperty(rectangle, "angle", "A", 0, 45);
  });

  it("should keep only two decimal places", () => {
    const rectangle = h.elements[0];
    const rectangleId = rectangle.id;

    const input = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(input).toBeDefined();
    expect(input.value).toBe(rectangle.width.toString());
    UI.updateInput(input, "123.123");
    expect(h.elements.length).toBe(1);
    expect(rectangle.id).toBe(rectangleId);
    expect(input.value).toBe("123.12");
    expect(rectangle.width).toBe(123.12);

    UI.updateInput(input, "88.98766");
    expect(input.value).toBe("88.99");
    expect(rectangle.width).toBe(88.99);
  });

  it("should reject non-finite values", () => {
    const rectangle = h.elements[0];

    const input = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(input).toBeDefined();

    UI.updateInput(input, "100");
    expect(rectangle.width).toBe(100);

    for (const garbage of ["Infinity", "-Infinity", "1e999"]) {
      UI.updateInput(input, garbage);
      expect(rectangle.width).toBe(100);
      expect(input.value).toBe("100");
    }
  });

  it("should update input x and y when angle is changed", () => {
    const rectangle = h.elements[0];
    const [cx, cy] = [
      rectangle.x + rectangle.width / 2,
      rectangle.y + rectangle.height / 2,
    ];
    const [topLeftX, topLeftY] = pointRotateRads(
      pointFrom(rectangle.x, rectangle.y),
      pointFrom(cx, cy),
      rectangle.angle,
    );

    const xInput = UI.queryStatsProperty("X")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;

    const yInput = UI.queryStatsProperty("Y")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;

    expect(xInput.value).toBe(topLeftX.toString());
    expect(yInput.value).toBe(topLeftY.toString());

    testInputProperty(rectangle, "angle", "A", 0, 45);

    let [newTopLeftX, newTopLeftY] = pointRotateRads(
      pointFrom(rectangle.x, rectangle.y),
      pointFrom(cx, cy),
      rectangle.angle,
    );

    expect(newTopLeftX.toString()).not.toEqual(xInput.value);
    expect(newTopLeftY.toString()).not.toEqual(yInput.value);

    testInputProperty(rectangle, "angle", "A", 45, 66);

    [newTopLeftX, newTopLeftY] = pointRotateRads(
      pointFrom(rectangle.x, rectangle.y),
      pointFrom(cx, cy),
      rectangle.angle,
    );
    expect(newTopLeftX.toString()).not.toEqual(xInput.value);
    expect(newTopLeftY.toString()).not.toEqual(yInput.value);
  });

  it("should fix top left corner when width or height is changed", () => {
    const rectangle = h.elements[0];

    testInputProperty(rectangle, "angle", "A", 0, 45);
    let [cx, cy] = [
      rectangle.x + rectangle.width / 2,
      rectangle.y + rectangle.height / 2,
    ];
    const [topLeftX, topLeftY] = pointRotateRads(
      pointFrom(rectangle.x, rectangle.y),
      pointFrom(cx, cy),
      rectangle.angle,
    );
    testInputProperty(rectangle, "width", "W", rectangle.width, 400);
    [cx, cy] = [
      rectangle.x + rectangle.width / 2,
      rectangle.y + rectangle.height / 2,
    ];
    let [currentTopLeftX, currentTopLeftY] = pointRotateRads(
      pointFrom(rectangle.x, rectangle.y),
      pointFrom(cx, cy),
      rectangle.angle,
    );
    expect(currentTopLeftX).toBeCloseTo(topLeftX, 4);
    expect(currentTopLeftY).toBeCloseTo(topLeftY, 4);

    testInputProperty(rectangle, "height", "H", rectangle.height, 400);
    [cx, cy] = [
      rectangle.x + rectangle.width / 2,
      rectangle.y + rectangle.height / 2,
    ];
    [currentTopLeftX, currentTopLeftY] = pointRotateRads(
      pointFrom(rectangle.x, rectangle.y),
      pointFrom(cx, cy),
      rectangle.angle,
    );

    expect(currentTopLeftX).toBeCloseTo(topLeftX, 4);
    expect(currentTopLeftY).toBeCloseTo(topLeftY, 4);
  });
});

describe("stats for a non-generic element", () => {
  beforeEach(async () => {
    localStorage.clear();
    renderStaticScene.mockClear();
    reseed(7);
    setDateTimeForTests("201933152653");

    await render(<Excalidraw handleKeyboardGlobally={true} />);

    API.setElements([]);

    fireEvent.contextMenu(GlobalTestState.interactiveCanvas, {
      button: 2,
      clientX: 1,
      clientY: 1,
    });
    const contextMenu = UI.queryContextMenu();
    fireEvent.click(queryByTestId(contextMenu!, "stats")!);
    stats = UI.queryStats();
  });

  beforeAll(() => {
    mockBoundingClientRect();
  });

  afterAll(() => {
    restoreOriginalGetBoundingClientRect();
  });

  it("text element", async () => {
    UI.clickTool("text");
    mouse.clickAt(20, 30);
    const editor = await getTextEditor();
    updateTextEditor(editor, "Hello!");
    Keyboard.exitTextEditor(editor);

    const text = h.elements[0] as ExcalidrawTextElement;
    API.setSelectedElements([text] as NonDeletedExcalidrawElement[]);

    elementStats = stats?.querySelector("#elementStats");

    // can change font size
    const input = UI.queryStatsProperty("F")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(input).toBeDefined();
    expect(input.value).toBe(text.fontSize.toString());
    UI.updateInput(input, "36");
    expect(text.fontSize).toBe(36);

    // can change width or height
    const width = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(width).toBeDefined();
    const height = UI.queryStatsProperty("H")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(height).toBeDefined();

    const textHeightBeforeWrapping = text.height;
    const textBeforeWrapping = text.text;
    const originalTextBeforeWrapping = textBeforeWrapping;
    UI.updateInput(width, "30");
    expect(text.height).toBeGreaterThan(textHeightBeforeWrapping);
    expect(text.text).not.toBe(textBeforeWrapping);
    expect(text.originalText).toBe(originalTextBeforeWrapping);

    // min font size is 4
    UI.updateInput(input, "0");
    expect(text.fontSize).not.toBe(0);
    expect(text.fontSize).toBe(4);
  });

  it("frame element", () => {
    const frame = API.createElement({
      id: "id0",
      type: "frame",
      x: 150,
      width: 150,
    });
    API.setElements([frame]);
    API.setAppState({
      selectedElementIds: {
        [frame.id]: true,
      },
    });

    elementStats = stats?.querySelector("#elementStats");

    expect(elementStats).toBeDefined();

    // cannot change angle
    const angle = UI.queryStatsProperty("A")?.querySelector(".drag-input");
    expect(angle).toBeUndefined();

    // can change width or height
    testInputProperty(frame, "width", "W", frame.width, 250);
    testInputProperty(frame, "height", "H", frame.height, 500);
  });

  it("image element", () => {
    const image = API.createElement({ type: "image", width: 200, height: 100 });
    API.setElements([image]);
    mouse.clickOn(image);
    API.setAppState({
      selectedElementIds: {
        [image.id]: true,
      },
    });
    elementStats = stats?.querySelector("#elementStats");
    expect(elementStats).toBeDefined();
    const widthToHeight = image.width / image.height;

    // when width or height is changed, the aspect ratio is preserved
    testInputProperty(image, "width", "W", image.width, 400);
    expect(image.width).toBe(400);
    expect(image.width / image.height).toBe(widthToHeight);

    testInputProperty(image, "height", "H", image.height, 80);
    expect(image.height).toBe(80);
    expect(image.width / image.height).toBe(widthToHeight);
  });

  it("should display fontSize for bound text", () => {
    const container = API.createElement({
      type: "rectangle",
      width: 200,
      height: 100,
    });
    const text = API.createElement({
      type: "text",
      width: 200,
      height: 100,
      containerId: container.id,
      fontSize: 20,
    });
    h.app.scene.mutateElement(container, {
      boundElements: [{ type: "text", id: text.id }],
    });
    API.setElements([container, text]);

    API.setSelectedElements([container]);
    const fontSize = UI.queryStatsProperty("F")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(fontSize).toBeDefined();

    UI.updateInput(fontSize, "40");

    expect(text.fontSize).toBe(40);
  });
});

// multiple elements
describe("stats for multiple elements", () => {
  beforeEach(async () => {
    mouse.reset();
    localStorage.clear();
    renderStaticScene.mockClear();
    reseed(7);
    setDateTimeForTests("201933152653");

    await render(<Excalidraw handleKeyboardGlobally={true} />);

    API.setElements([]);

    fireEvent.contextMenu(GlobalTestState.interactiveCanvas, {
      button: 2,
      clientX: 1,
      clientY: 1,
    });
    const contextMenu = UI.queryContextMenu();
    fireEvent.click(queryByTestId(contextMenu!, "stats")!);
    stats = UI.queryStats();
  });

  beforeAll(() => {
    mockBoundingClientRect();
  });

  afterAll(() => {
    restoreOriginalGetBoundingClientRect();
  });

  it("should display MIXED for elements with different values", () => {
    UI.clickTool("rectangle");
    mouse.down();
    mouse.up(200, 100);

    UI.clickTool("ellipse");
    mouse.down(50, 50);
    mouse.up(100, 100);

    UI.clickTool("diamond");
    mouse.down(-100, -100);
    mouse.up(125, 145);

    API.setAppState({
      selectedElementIds: h.elements.reduce((acc, el) => {
        acc[el.id] = true;
        return acc;
      }, {} as Record<string, true>),
    });

    elementStats = stats?.querySelector("#elementStats");

    const width = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(width?.value).toBe("Mixed");
    const height = UI.queryStatsProperty("H")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(height?.value).toBe("Mixed");
    const angle = UI.queryStatsProperty("A")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(angle.value).toBe("0");

    UI.updateInput(width, "250");
    h.elements.forEach((el) => {
      expect(el.width).toBe(250);
    });

    UI.updateInput(height, "450");
    h.elements.forEach((el) => {
      expect(el.height).toBe(450);
    });
  });

  it("should display a property when one of the elements is editable for that property", async () => {
    // text, rectangle, frame
    UI.clickTool("text");
    mouse.clickAt(20, 30);
    const editor = await getTextEditor();
    updateTextEditor(editor, "Hello!");
    act(() => {
      editor.blur();
    });

    UI.clickTool("rectangle");
    mouse.down();
    mouse.up(200, 100);

    const frame = API.createElement({
      type: "frame",
      x: 150,
      width: 150,
    });

    API.setElements([...h.elements, frame]);

    const text = h.elements.find((el) => el.type === "text");
    const rectangle = h.elements.find((el) => el.type === "rectangle");

    API.setAppState({
      selectedElementIds: h.elements.reduce((acc, el) => {
        acc[el.id] = true;
        return acc;
      }, {} as Record<string, true>),
    });

    elementStats = stats?.querySelector("#elementStats");

    const width = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(width).toBeDefined();
    expect(width.value).toBe("Mixed");

    const height = UI.queryStatsProperty("H")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(height).toBeDefined();
    expect(height.value).toBe("Mixed");

    const angle = UI.queryStatsProperty("A")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(angle).toBeDefined();
    expect(angle.value).toBe("0");

    const fontSize = UI.queryStatsProperty("F")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(fontSize).toBeDefined();

    UI.updateInput(width, "200");

    expect(rectangle?.width).toBe(200);
    expect(frame.width).toBe(200);
    expect(text?.width).toBe(200);

    UI.updateInput(angle, "40");

    const angleInRadian = degreesToRadians(40 as Degrees);
    expect(rectangle?.angle).toBeCloseTo(angleInRadian, 4);
    expect(text?.angle).toBeCloseTo(angleInRadian, 4);
    expect(frame.angle).toBe(0);
  });

  it("should treat groups as single units", () => {
    const createAndSelectGroup = () => {
      UI.clickTool("rectangle");
      mouse.down();
      mouse.up(100, 100);

      UI.clickTool("rectangle");
      mouse.down(0, 0);
      mouse.up(100, 100);

      mouse.reset();
      Keyboard.withModifierKeys({ shift: true }, () => {
        mouse.moveTo(10, 0);
        mouse.click();
      });

      API.executeAction(actionGroup);
    };

    createAndSelectGroup();

    const elementsInGroup = h.elements.filter((el) => isInGroup(el));
    let [x1, y1, x2, y2] = getCommonBounds(elementsInGroup);

    elementStats = stats?.querySelector("#elementStats");

    const x = UI.queryStatsProperty("X")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;

    expect(x).toBeDefined();
    expect(Number(x.value)).toBe(x1);

    UI.updateInput(x, "300");

    expect(h.elements[0].x).toBe(300);
    expect(h.elements[1].x).toBe(400);
    expect(x.value).toBe("300");

    const y = UI.queryStatsProperty("Y")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;

    expect(y).toBeDefined();
    expect(Number(y.value)).toBe(y1);

    UI.updateInput(y, "200");

    expect(h.elements[0].y).toBe(200);
    expect(h.elements[1].y).toBe(300);
    expect(y.value).toBe("200");

    const width = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(width).toBeDefined();
    expect(Number(width.value)).toBe(200);

    const height = UI.queryStatsProperty("H")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(height).toBeDefined();
    expect(Number(height.value)).toBe(200);

    UI.updateInput(width, "400");

    [x1, y1, x2, y2] = getCommonBounds(elementsInGroup);
    let newGroupWidth = x2 - x1;

    expect(newGroupWidth).toBeCloseTo(400, 4);

    UI.updateInput(width, "300");

    [x1, y1, x2, y2] = getCommonBounds(elementsInGroup);
    newGroupWidth = x2 - x1;
    expect(newGroupWidth).toBeCloseTo(300, 4);

    UI.updateInput(height, "500");

    [x1, y1, x2, y2] = getCommonBounds(elementsInGroup);
    const newGroupHeight = y2 - y1;
    expect(newGroupHeight).toBeCloseTo(500, 4);
  });
});

describe("frame resizing behavior", () => {
  beforeEach(async () => {
    localStorage.clear();
    renderStaticScene.mockClear();
    reseed(7);
    setDateTimeForTests("201933152653");

    await render(<Excalidraw handleKeyboardGlobally={true} />);

    API.setElements([]);

    fireEvent.contextMenu(GlobalTestState.interactiveCanvas, {
      button: 2,
      clientX: 1,
      clientY: 1,
    });
    const contextMenu = UI.queryContextMenu();
    fireEvent.click(queryByTestId(contextMenu!, "stats")!);
    stats = UI.queryStats();
  });

  beforeAll(() => {
    mockBoundingClientRect();
  });

  afterAll(() => {
    restoreOriginalGetBoundingClientRect();
  });

  it("should add shapes to frame when resizing frame to encompass them", () => {
    // Create a frame
    const frame = API.createElement({
      type: "frame",
      x: 0,
      y: 0,
      width: 100,
      height: 103,
    });

    // Create a rectangle outside the frame
    const rectangle = API.createElement({
      type: "rectangle",
      x: 150,
      y: 50,
      width: 50,
      height: 50,
    });

    API.setElements([frame, rectangle]);

    // Initially, rectangle should not be in the frame
    expect(rectangle.frameId).toBe(null);

    // Select the frame
    API.setAppState({
      selectedElementIds: {
        [frame.id]: true,
      },
    });

    elementStats = stats?.querySelector("#elementStats");

    // Find the width input and update it to encompass the rectangle
    const widthInput = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;

    expect(widthInput).toBeDefined();
    expect(widthInput.value).toBe("100");

    // Resize frame to width 250, which should encompass the rectangle
    UI.updateInput(widthInput, "250");

    // After resizing, the rectangle should now be part of the frame
    expect(h.elements.find((el) => el.id === rectangle.id)?.frameId).toBe(
      frame.id,
    );
  });

  it("should add multiple shapes when frame encompasses them through height resize", () => {
    const frame = API.createElement({
      type: "frame",
      x: 0,
      y: 0,
      width: 200,
      height: 100,
    });

    const rectangle1 = API.createElement({
      type: "rectangle",
      x: 50,
      y: 150,
      width: 50,
      height: 50,
    });

    const rectangle2 = API.createElement({
      type: "rectangle",
      x: 100,
      y: 180,
      width: 40,
      height: 40,
    });

    API.setElements([frame, rectangle1, rectangle2]);

    // Initially, rectangles should not be in the frame
    expect(rectangle1.frameId).toBe(null);
    expect(rectangle2.frameId).toBe(null);

    // Select the frame
    API.setAppState({
      selectedElementIds: {
        [frame.id]: true,
      },
    });

    elementStats = stats?.querySelector("#elementStats");

    // Resize frame height to encompass both rectangles
    const heightInput = UI.queryStatsProperty("H")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;

    // Resize frame to height 250, which should encompass both rectangles
    UI.updateInput(heightInput, "250");

    // After resizing, both rectangles should now be part of the frame
    expect(h.elements.find((el) => el.id === rectangle1.id)?.frameId).toBe(
      frame.id,
    );
    expect(h.elements.find((el) => el.id === rectangle2.id)?.frameId).toBe(
      frame.id,
    );
  });

  it("should not affect shapes that remain outside frame after resize", () => {
    const frame = API.createElement({
      type: "frame",
      x: 0,
      y: 0,
      width: 100,
      height: 100,
    });

    const insideRect = API.createElement({
      type: "rectangle",
      x: 120,
      y: 50,
      width: 30,
      height: 30,
    });

    const outsideRect = API.createElement({
      type: "rectangle",
      x: 300,
      y: 50,
      width: 30,
      height: 30,
    });

    API.setElements([frame, insideRect, outsideRect]);

    // Initially, both rectangles should not be in the frame
    expect(insideRect.frameId).toBe(null);
    expect(outsideRect.frameId).toBe(null);

    // Select the frame
    API.setAppState({
      selectedElementIds: {
        [frame.id]: true,
      },
    });

    elementStats = stats?.querySelector("#elementStats");

    // Resize frame width to 200, which should only encompass insideRect
    const widthInput = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;

    UI.updateInput(widthInput, "200");

    // After resizing, only insideRect should be in the frame
    expect(h.elements.find((el) => el.id === insideRect.id)?.frameId).toBe(
      frame.id,
    );
    expect(h.elements.find((el) => el.id === outsideRect.id)?.frameId).toBe(
      null,
    );
  });
});

describe("bound arrows during Stats Inspector edits", () => {
  const openStatsPanel = () => {
    fireEvent.contextMenu(GlobalTestState.interactiveCanvas, {
      button: 2,
      clientX: 1,
      clientY: 1,
    });
    const contextMenu = UI.queryContextMenu();
    fireEvent.click(queryByTestId(contextMenu!, "stats")!);
  };

  const distToRotatedRect = (
    pt: readonly [number, number],
    rect: {
      x: number;
      y: number;
      width: number;
      height: number;
      angle: number;
    },
  ) => {
    const cx = rect.x + rect.width / 2;
    const cy = rect.y + rect.height / 2;
    const [lx, ly] = pointRotateRads(
      pointFrom(pt[0], pt[1]),
      pointFrom(cx, cy),
      -rect.angle as Radians,
    );
    const dx = Math.max(rect.x - lx, 0, lx - (rect.x + rect.width));
    const dy = Math.max(rect.y - ly, 0, ly - (rect.y + rect.height));
    return Math.hypot(dx, dy);
  };

  beforeEach(async () => {
    localStorage.clear();
    reseed(19);
    await render(<Excalidraw handleKeyboardGlobally={true} />);
    API.setElements([]);
    openStatsPanel();
  });

  it("updates bound arrows when rotating multiple elements via MultiAngle (input & scrub) and skips elbow arrow rotation", () => {
    const r1 = API.createElement({
      type: "rectangle",
      id: "ma-r1",
      x: 0,
      y: 100,
      width: 200,
      height: 60,
    });
    const r2 = API.createElement({
      type: "rectangle",
      id: "ma-r2",
      x: 340,
      y: 100,
      width: 200,
      height: 60,
    });
    const stationary = API.createElement({
      type: "rectangle",
      id: "ma-stationary",
      x: 0,
      y: 340,
      width: 100,
      height: 60,
    });
    const betweenArrow = API.createElement({
      type: "arrow",
      id: "ma-between",
      x: 205,
      y: 130,
      width: 130,
      height: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(130, 0)],
    }) as NonDeleted<ExcalidrawArrowElement>;
    const extArrow = API.createElement({
      type: "arrow",
      id: "ma-ext",
      x: 100,
      y: 165,
      width: 0,
      height: 170,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 170)],
    }) as NonDeleted<ExcalidrawArrowElement>;
    const elbow = API.createElement({
      type: "arrow",
      id: "ma-elbow",
      elbowed: true,
      x: 205,
      y: 130,
      width: 130,
      height: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(130, 0)],
    }) as NonDeleted<ExcalidrawElbowArrowElement>;

    API.setElements([r1, r2, stationary, betweenArrow, extArrow, elbow]);
    act(() => {
      bindBindingElement(
        h.scene.getNonDeletedElement(
          betweenArrow.id,
        ) as NonDeleted<ExcalidrawArrowElement>,
        h.scene.getNonDeletedElement(
          r1.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "start",
        h.scene,
        DEFAULT_ZOOM,
      );
      bindBindingElement(
        h.scene.getNonDeletedElement(
          betweenArrow.id,
        ) as NonDeleted<ExcalidrawArrowElement>,
        h.scene.getNonDeletedElement(
          r2.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "end",
        h.scene,
        DEFAULT_ZOOM,
      );
      updateBoundArrow(
        h.scene.getNonDeletedElement(
          betweenArrow.id,
        ) as NonDeleted<ExcalidrawArrowElement>,
        h.scene,
        h.scene.getNonDeletedElementsMap(),
      );
      bindBindingElement(
        h.scene.getNonDeletedElement(
          extArrow.id,
        ) as NonDeleted<ExcalidrawArrowElement>,
        h.scene.getNonDeletedElement(
          r1.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "start",
        h.scene,
        DEFAULT_ZOOM,
      );
      bindBindingElement(
        h.scene.getNonDeletedElement(
          extArrow.id,
        ) as NonDeleted<ExcalidrawArrowElement>,
        h.scene.getNonDeletedElement(
          stationary.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "end",
        h.scene,
        DEFAULT_ZOOM,
      );
      updateBoundArrow(
        h.scene.getNonDeletedElement(
          extArrow.id,
        ) as NonDeleted<ExcalidrawArrowElement>,
        h.scene,
        h.scene.getNonDeletedElementsMap(),
      );
      bindBindingElement(
        h.scene.getNonDeletedElement(
          elbow.id,
        ) as NonDeleted<ExcalidrawElbowArrowElement>,
        h.scene.getNonDeletedElement(
          r1.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "start",
        h.scene,
        DEFAULT_ZOOM,
      );
      bindBindingElement(
        h.scene.getNonDeletedElement(
          elbow.id,
        ) as NonDeleted<ExcalidrawElbowArrowElement>,
        h.scene.getNonDeletedElement(
          r2.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "end",
        h.scene,
        DEFAULT_ZOOM,
      );
      updateBoundArrow(
        h.scene.getNonDeletedElement(
          elbow.id,
        ) as NonDeleted<ExcalidrawElbowArrowElement>,
        h.scene,
        h.scene.getNonDeletedElementsMap(),
      );
    });

    // Select r1, r2, and elbow -> rotating to 90 deg must update all bound arrows and keep elbow.angle === 0
    API.setSelectedElements([
      h.scene.getNonDeletedElement(r1.id)!,
      h.scene.getNonDeletedElement(r2.id)!,
      h.scene.getNonDeletedElement(elbow.id)!,
    ]);

    const angleProperty = UI.queryStatsProperty("A");
    const angleInput = angleProperty?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(angleInput).toBeDefined();
    const betweenBeforeVersion = h.scene.getNonDeletedElement(
      betweenArrow.id,
    )!.version;
    const elbowBeforeVersion = h.scene.getNonDeletedElement(elbow.id)!.version;
    UI.updateInput(angleInput, "90");

    const map = h.scene.getNonDeletedElementsMap();
    const r1After = map.get(r1.id)!;
    const r2After = map.get(r2.id)!;
    const elbowAfter = map.get(
      elbow.id,
    ) as NonDeleted<ExcalidrawElbowArrowElement>;
    const betweenAfter = map.get(
      betweenArrow.id,
    ) as NonDeleted<ExcalidrawArrowElement>;
    const extAfter = map.get(extArrow.id) as NonDeleted<ExcalidrawArrowElement>;

    expect(r1After.angle).toBeCloseTo(degreesToRadians(90 as Degrees), 5);
    expect(r2After.angle).toBeCloseTo(degreesToRadians(90 as Degrees), 5);
    expect(elbowAfter.angle).toBe(0);
    // Shared bound arrows were routed strictly ONCE in Pass 2 (not twice against half-rotated shapes)
    expect(betweenAfter.version).toBe(betweenBeforeVersion + 1);
    expect(elbowAfter.version).toBe(elbowBeforeVersion + 1);

    const bStart = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      betweenAfter,
      0,
      map,
    );
    const bEnd = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      betweenAfter,
      -1,
      map,
    );
    expect(distToRotatedRect(bStart, r1After)).toBeLessThanOrEqual(15);
    expect(distToRotatedRect(bEnd, r2After)).toBeLessThanOrEqual(15);

    const extStart = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      extAfter,
      0,
      map,
    );
    expect(distToRotatedRect(extStart, r1After)).toBeLessThanOrEqual(15);

    const elbowStart = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      elbowAfter,
      0,
      map,
    );
    const elbowEnd = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      elbowAfter,
      -1,
      map,
    );
    expect(distToRotatedRect(elbowStart, r1After)).toBeLessThanOrEqual(15);
    expect(distToRotatedRect(elbowEnd, r2After)).toBeLessThanOrEqual(15);

    // Also verify label-scrub branch updates bound arrows with 1 triggerUpdate per move
    const angleLabel = angleProperty?.querySelector(
      ".drag-input-label",
    ) as HTMLElement;
    expect(angleLabel).toBeDefined();
    const ownerWindow =
      GlobalTestState.interactiveCanvas.ownerDocument.defaultView!;
    act(() => {
      fireEvent.pointerDown(angleLabel, { clientX: 100, clientY: 100 });
      // First pointermove initializes lastPointer in DragInput
      ownerWindow.dispatchEvent(
        new ownerWindow.PointerEvent("pointermove", {
          bubbles: true,
          clientX: 100,
          clientY: 100,
        }),
      );
    });
    const scrubTriggerSpy = vi.spyOn(h.scene, "triggerUpdate");
    act(() => {
      ownerWindow.dispatchEvent(
        new ownerWindow.PointerEvent("pointermove", {
          bubbles: true,
          clientX: 145,
          clientY: 100,
        }),
      );
    });
    expect(scrubTriggerSpy).toHaveBeenCalledTimes(1);
    scrubTriggerSpy.mockRestore();
    act(() => {
      ownerWindow.dispatchEvent(
        new ownerWindow.PointerEvent("pointerup", {
          bubbles: true,
          clientX: 145,
          clientY: 100,
        }),
      );
    });
    const mapScrub = h.scene.getNonDeletedElementsMap();
    const r1Scrub = mapScrub.get(r1.id)!;
    const r2Scrub = mapScrub.get(r2.id)!;
    const betweenScrub = mapScrub.get(
      betweenArrow.id,
    ) as NonDeleted<ExcalidrawArrowElement>;
    expect(r1Scrub.angle).toBeCloseTo(degreesToRadians(135 as Degrees), 5);
    expect(
      distToRotatedRect(
        LinearElementEditor.getPointAtIndexGlobalCoordinates(
          betweenScrub,
          0,
          mapScrub,
        ),
        r1Scrub,
      ),
    ).toBeLessThanOrEqual(15);
    expect(
      distToRotatedRect(
        LinearElementEditor.getPointAtIndexGlobalCoordinates(
          betweenScrub,
          -1,
          mapScrub,
        ),
        r2Scrub,
      ),
    ).toBeLessThanOrEqual(15);
  });

  it("updates bound arrows on grouped shapes without bound text when scaling a group via MultiDimension", () => {
    const grp = "md-group";
    // Place grouped bound elbow arrow BEFORE its targets in z-order ([gElbow, r1, r2])
    const gElbow = API.createElement({
      type: "arrow",
      id: "md-group-elbow",
      elbowed: true,
      x: 105,
      y: 40,
      width: 90,
      height: 0,
      groupIds: [grp],
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(90, 0)],
    }) as NonDeleted<ExcalidrawElbowArrowElement>;
    const r1 = API.createElement({
      type: "rectangle",
      id: "md-r1",
      x: 0,
      y: 0,
      width: 100,
      height: 80,
      groupIds: [grp],
    });
    const r2 = API.createElement({
      type: "rectangle",
      id: "md-r2",
      x: 200,
      y: 0,
      width: 100,
      height: 80,
      groupIds: [grp],
    });
    const stationary = API.createElement({
      type: "rectangle",
      id: "md-stationary",
      x: 0,
      y: 360,
      width: 100,
      height: 80,
    });
    const betweenArrow = API.createElement({
      type: "arrow",
      id: "md-between",
      x: 105,
      y: 40,
      width: 90,
      height: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(90, 0)],
    }) as NonDeleted<ExcalidrawArrowElement>;
    const extArrow = API.createElement({
      type: "arrow",
      id: "md-ext",
      x: 250,
      y: 85,
      width: -200,
      height: 270,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(-200, 270)],
    }) as NonDeleted<ExcalidrawArrowElement>;

    API.setElements([gElbow, r1, r2, stationary, betweenArrow, extArrow]);
    act(() => {
      bindBindingElement(
        h.scene.getNonDeletedElement(
          gElbow.id,
        ) as NonDeleted<ExcalidrawElbowArrowElement>,
        h.scene.getNonDeletedElement(
          r1.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "start",
        h.scene,
        DEFAULT_ZOOM,
      );
      bindBindingElement(
        h.scene.getNonDeletedElement(
          gElbow.id,
        ) as NonDeleted<ExcalidrawElbowArrowElement>,
        h.scene.getNonDeletedElement(
          r2.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "end",
        h.scene,
        DEFAULT_ZOOM,
      );
      updateBoundArrow(
        h.scene.getNonDeletedElement(
          gElbow.id,
        ) as NonDeleted<ExcalidrawElbowArrowElement>,
        h.scene,
        h.scene.getNonDeletedElementsMap(),
      );
      bindBindingElement(
        h.scene.getNonDeletedElement(
          betweenArrow.id,
        ) as NonDeleted<ExcalidrawArrowElement>,
        h.scene.getNonDeletedElement(
          r1.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "start",
        h.scene,
        DEFAULT_ZOOM,
      );
      bindBindingElement(
        h.scene.getNonDeletedElement(
          betweenArrow.id,
        ) as NonDeleted<ExcalidrawArrowElement>,
        h.scene.getNonDeletedElement(
          r2.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "end",
        h.scene,
        DEFAULT_ZOOM,
      );
      updateBoundArrow(
        h.scene.getNonDeletedElement(
          betweenArrow.id,
        ) as NonDeleted<ExcalidrawArrowElement>,
        h.scene,
        h.scene.getNonDeletedElementsMap(),
      );
      bindBindingElement(
        h.scene.getNonDeletedElement(
          extArrow.id,
        ) as NonDeleted<ExcalidrawArrowElement>,
        h.scene.getNonDeletedElement(
          r2.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "start",
        h.scene,
        DEFAULT_ZOOM,
      );
      bindBindingElement(
        h.scene.getNonDeletedElement(
          extArrow.id,
        ) as NonDeleted<ExcalidrawArrowElement>,
        h.scene.getNonDeletedElement(
          stationary.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "end",
        h.scene,
        DEFAULT_ZOOM,
      );
      updateBoundArrow(
        h.scene.getNonDeletedElement(
          extArrow.id,
        ) as NonDeleted<ExcalidrawArrowElement>,
        h.scene,
        h.scene.getNonDeletedElementsMap(),
      );
    });

    API.setSelectedElements([
      h.scene.getNonDeletedElement(gElbow.id)!,
      h.scene.getNonDeletedElement(r1.id)!,
      h.scene.getNonDeletedElement(r2.id)!,
    ]);
    API.setAppState({ selectedGroupIds: { [grp]: true } });

    const widthInput = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(widthInput).toBeDefined();
    // Double group width from 300 -> 600
    UI.updateInput(widthInput, "600");

    const map = h.scene.getNonDeletedElementsMap();
    const gElbowAfter = map.get(
      gElbow.id,
    ) as NonDeleted<ExcalidrawElbowArrowElement>;
    const r1After = map.get(r1.id)!;
    const r2After = map.get(r2.id)!;
    const statAfter = map.get(stationary.id)!;
    const betweenAfter = map.get(
      betweenArrow.id,
    ) as NonDeleted<ExcalidrawArrowElement>;
    const extAfter = map.get(extArrow.id) as NonDeleted<ExcalidrawArrowElement>;

    expect(r1After.width).toBeCloseTo(200, 1);
    expect(r2After.x).toBeCloseTo(400, 1);

    const gElbowStart = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      gElbowAfter,
      0,
      map,
    );
    const gElbowEnd = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      gElbowAfter,
      -1,
      map,
    );
    expect(distToRotatedRect(gElbowStart, r1After)).toBeLessThanOrEqual(15);
    expect(distToRotatedRect(gElbowEnd, r2After)).toBeLessThanOrEqual(15);

    const bStart = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      betweenAfter,
      0,
      map,
    );
    const bEnd = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      betweenAfter,
      -1,
      map,
    );
    expect(distToRotatedRect(bStart, r1After)).toBeLessThanOrEqual(15);
    expect(distToRotatedRect(bEnd, r2After)).toBeLessThanOrEqual(15);

    const extStart = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      extAfter,
      0,
      map,
    );
    const extEnd = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      extAfter,
      -1,
      map,
    );
    expect(distToRotatedRect(extStart, r2After)).toBeLessThanOrEqual(15);
    expect(distToRotatedRect(extEnd, statAfter)).toBeLessThanOrEqual(15);
  });

  it("updates bound arrows when editing cropped image dimensions via Stats Dimension", () => {
    const image = newElementWith(
      API.createElement({
        type: "image",
        id: "crop-dim-img",
        fileId: "crop-file" as FileId,
        status: "saved",
        x: 0,
        y: 0,
        width: 200,
        height: 100,
      }),
      {
        crop: {
          x: 0,
          y: 0,
          width: 200,
          height: 100,
          naturalWidth: 400,
          naturalHeight: 200,
        },
      },
    );
    const target = API.createElement({
      type: "rectangle",
      id: "crop-dim-target",
      x: 340,
      y: 0,
      width: 100,
      height: 100,
    });
    const arrow = API.createElement({
      type: "arrow",
      id: "crop-dim-arrow",
      x: 205,
      y: 50,
      width: 130,
      height: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(130, 0)],
    }) as NonDeleted<ExcalidrawArrowElement>;

    API.setElements([image, target, arrow]);
    act(() => {
      bindBindingElement(
        h.scene.getNonDeletedElement(
          arrow.id,
        ) as NonDeleted<ExcalidrawArrowElement>,
        h.scene.getNonDeletedElement(
          image.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "start",
        h.scene,
        DEFAULT_ZOOM,
      );
      bindBindingElement(
        h.scene.getNonDeletedElement(
          arrow.id,
        ) as NonDeleted<ExcalidrawArrowElement>,
        h.scene.getNonDeletedElement(
          target.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "end",
        h.scene,
        DEFAULT_ZOOM,
      );
      updateBoundArrow(
        h.scene.getNonDeletedElement(
          arrow.id,
        ) as NonDeleted<ExcalidrawArrowElement>,
        h.scene,
        h.scene.getNonDeletedElementsMap(),
      );
    });

    API.setSelectedElements([h.scene.getNonDeletedElement(image.id)!]);
    API.setAppState({ croppingElementId: image.id });

    const widthInput = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(widthInput).toBeDefined();
    // Shrink cropped width from 200 -> 100
    UI.updateInput(widthInput, "100");

    const map = h.scene.getNonDeletedElementsMap();
    const imgAfter = map.get(image.id)!;
    const targetAfter = map.get(target.id)!;
    const arrowAfter = map.get(arrow.id) as NonDeleted<ExcalidrawArrowElement>;

    expect(imgAfter.width).toBeCloseTo(100, 1);
    const aStart = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      arrowAfter,
      0,
      map,
    );
    const aEnd = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      arrowAfter,
      -1,
      map,
    );
    expect(distToRotatedRect(aStart, imgAfter)).toBeLessThanOrEqual(15);
    expect(distToRotatedRect(aEnd, targetAfter)).toBeLessThanOrEqual(15);
  });

  it("scrubs bound elbow arrow X without crashing, and keeps co-selected bound arrows attached in MultiPosition (#84)", () => {
    const r1 = API.createElement({
      type: "rectangle",
      id: "s84-r1",
      x: 0,
      y: 100,
      width: 100,
      height: 60,
    });
    const r2 = API.createElement({
      type: "rectangle",
      id: "s84-r2",
      x: 240,
      y: 100,
      width: 100,
      height: 60,
    });
    const stationary = API.createElement({
      type: "rectangle",
      id: "s84-stat",
      x: 0,
      y: 300,
      width: 100,
      height: 60,
    });
    const elbow = API.createElement({
      type: "arrow",
      id: "s84-elbow",
      elbowed: true,
      x: 105,
      y: 130,
      width: 130,
      height: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(130, 0)],
    }) as NonDeleted<ExcalidrawElbowArrowElement>;
    const extArrow = API.createElement({
      type: "arrow",
      id: "s84-ext",
      x: 50,
      y: 165,
      width: 0,
      height: 130,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 130)],
    }) as NonDeleted<ExcalidrawArrowElement>;

    API.setElements([r1, r2, stationary, elbow, extArrow]);
    act(() => {
      const bindPair = (arrId: string, startId: string, endId: string) => {
        const arr = h.scene.getNonDeletedElement(
          arrId,
        ) as NonDeleted<ExcalidrawArrowElement>;
        bindBindingElement(
          arr,
          h.scene.getNonDeletedElement(
            startId,
          ) as NonDeleted<ExcalidrawBindableElement>,
          "orbit",
          "start",
          h.scene,
          DEFAULT_ZOOM,
        );
        bindBindingElement(
          arr,
          h.scene.getNonDeletedElement(
            endId,
          ) as NonDeleted<ExcalidrawBindableElement>,
          "orbit",
          "end",
          h.scene,
          DEFAULT_ZOOM,
        );
        updateBoundArrow(arr, h.scene, h.scene.getNonDeletedElementsMap());
      };
      bindPair(elbow.id, r1.id, r2.id);
      bindPair(extArrow.id, r1.id, stationary.id);
    });

    // 1. Multi-select [r1, r2, elbow] and scrub X by +60px:
    //    must NOT crash or unbind elbow, and must keep extArrow attached to r1
    API.setSelectedElements([
      h.scene.getNonDeletedElement(r1.id)!,
      h.scene.getNonDeletedElement(r2.id)!,
      h.scene.getNonDeletedElement(elbow.id)!,
    ]);
    const xLabelMulti = UI.queryStatsProperty("X")?.querySelector(
      ".drag-input-label",
    ) as HTMLElement;
    expect(xLabelMulti).toBeDefined();
    act(() => {
      fireEvent.pointerDown(xLabelMulti, { clientX: 0, clientY: 0, button: 0 });
      fireEvent.pointerMove(window, { clientX: 0, clientY: 0 });
      fireEvent.pointerMove(window, { clientX: 60, clientY: 0 });
      fireEvent.pointerUp(window);
    });

    const mapAfterMulti = h.scene.getNonDeletedElementsMap();
    const r1AfterMulti = mapAfterMulti.get(r1.id)!;
    const r2AfterMulti = mapAfterMulti.get(r2.id)!;
    const elbowAfterMulti = mapAfterMulti.get(
      elbow.id,
    ) as NonDeleted<ExcalidrawElbowArrowElement>;
    const extAfterMulti = mapAfterMulti.get(
      extArrow.id,
    ) as NonDeleted<ExcalidrawArrowElement>;
    expect(r1AfterMulti.x).toBeCloseTo(60, 1);
    expect(r2AfterMulti.x).toBeCloseTo(300, 1);
    expect(elbowAfterMulti.startBinding?.elementId).toBe(r1.id);
    expect(elbowAfterMulti.endBinding?.elementId).toBe(r2.id);
    expect(
      distToRotatedRect(
        LinearElementEditor.getPointAtIndexGlobalCoordinates(
          extAfterMulti,
          0,
          mapAfterMulti,
        ),
        r1AfterMulti,
      ),
    ).toBeLessThanOrEqual(15);

    // 2. Single bound elbow arrow scrubbed > DRAGGING_THRESHOLD on X:
    //    must cleanly unbind live elbow (no invariant crash) and clear target boundElements
    API.setSelectedElements([elbowAfterMulti]);
    const xLabelSingle = UI.queryStatsProperty("X")?.querySelector(
      ".drag-input-label",
    ) as HTMLElement;
    expect(xLabelSingle).toBeDefined();
    const elbowXBefore = elbowAfterMulti.x;
    act(() => {
      fireEvent.pointerDown(xLabelSingle, {
        clientX: 0,
        clientY: 0,
        button: 0,
      });
      fireEvent.pointerMove(window, { clientX: 0, clientY: 0 });
      fireEvent.pointerMove(window, { clientX: 40, clientY: 0 });
      fireEvent.pointerUp(window);
    });

    const mapAfterSingle = h.scene.getNonDeletedElementsMap();
    const elbowAfterSingle = mapAfterSingle.get(
      elbow.id,
    ) as NonDeleted<ExcalidrawElbowArrowElement>;
    const r1AfterSingle = mapAfterSingle.get(r1.id)!;
    const r2AfterSingle = mapAfterSingle.get(r2.id)!;
    expect(elbowAfterSingle.startBinding).toBeNull();
    expect(elbowAfterSingle.endBinding).toBeNull();
    expect(elbowAfterSingle.x).toBeCloseTo(elbowXBefore + 40, 1);
    expect(
      (r1AfterSingle.boundElements ?? []).some((b) => b.id === elbow.id),
    ).toBe(false);
    expect(
      (r2AfterSingle.boundElements ?? []).some((b) => b.id === elbow.id),
    ).toBe(false);
  });

  it("supports MultiPosition, MultiDimension, MultiAngle, and MultiFontSize while editing a group (#84)", () => {
    const t1 = API.createElement({
      type: "text",
      id: "s84-eg-t1",
      x: 100,
      y: 100,
      width: 60,
      height: 25,
      text: "one",
      fontSize: 20,
      groupIds: ["s84-g"],
    });
    const t2 = API.createElement({
      type: "text",
      id: "s84-eg-t2",
      x: 100,
      y: 200,
      width: 60,
      height: 25,
      text: "two",
      fontSize: 20,
      groupIds: ["s84-g"],
    });
    const t3 = API.createElement({
      type: "text",
      id: "s84-eg-t3",
      x: 300,
      y: 100,
      width: 60,
      height: 25,
      text: "three",
      fontSize: 20,
      groupIds: ["s84-g"],
    });

    API.setElements([t1, t2, t3]);
    API.setSelectedElements([t1, t2], "s84-g");
    expect(h.state.editingGroupId).toBe("s84-g");

    const xInput = UI.queryStatsProperty("X")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    const angleInput = UI.queryStatsProperty("A")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    const fontInput = UI.queryStatsProperty("F")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(xInput?.value).toBe("100");
    expect(angleInput?.value).toBe("0");
    expect(fontInput?.value).toBe("20");

    UI.updateInput(xInput, "180");
    UI.updateInput(angleInput, "30");
    UI.updateInput(fontInput, "32");

    const map = h.scene.getNonDeletedElementsMap();
    const t1After = map.get(t1.id) as ExcalidrawTextElement;
    const t2After = map.get(t2.id) as ExcalidrawTextElement;
    const t3After = map.get(t3.id) as ExcalidrawTextElement;
    expect(t1After.x).toBeCloseTo(180, 1);
    expect(t2After.x).toBeCloseTo(180, 1);
    expect(t3After.x).toBeCloseTo(300, 1);
    expect(t1After.angle).toBeCloseTo(degreesToRadians(30 as Degrees), 4);
    expect(t2After.angle).toBeCloseTo(degreesToRadians(30 as Degrees), 4);
    expect(t3After.angle).toBe(0);
    expect(t1After.fontSize).toBe(32);
    expect(t2After.fontSize).toBe(32);
    expect(t3After.fontSize).toBe(20);
  });

  it("blocks editing locked elements in Stats for both single and mixed multi-selections (#84)", () => {
    const lockedRect = API.createElement({
      type: "rectangle",
      id: "s84-locked",
      x: 50,
      y: 50,
      width: 100,
      height: 80,
      locked: true,
    });
    const unlockedRect = API.createElement({
      type: "rectangle",
      id: "s84-unlocked",
      x: 200,
      y: 50,
      width: 100,
      height: 80,
      locked: false,
    });

    API.setElements([lockedRect, unlockedRect]);
    // Single locked selection (e.g. via right-click): all editable property inputs are hidden
    API.setAppState({ selectedElementIds: { [lockedRect.id]: true } });
    expect(UI.queryStatsProperty("X")).toBeNull();
    expect(UI.queryStatsProperty("Y")).toBeNull();
    expect(UI.queryStatsProperty("W")).toBeNull();
    expect(UI.queryStatsProperty("H")).toBeNull();
    expect(UI.queryStatsProperty("A")).toBeNull();

    // Mixed selection [lockedRect, unlockedRect]: editing X/W/A affects ONLY unlockedRect
    API.setAppState({
      selectedElementIds: { [lockedRect.id]: true, [unlockedRect.id]: true },
    });
    const xInput = UI.queryStatsProperty("X")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    const wInput = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    const aInput = UI.queryStatsProperty("A")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(xInput).toBeDefined();
    UI.updateInput(xInput, "320");
    UI.updateInput(wInput, "150");
    UI.updateInput(aInput, "45");

    const map = h.scene.getNonDeletedElementsMap();
    expect(map.get(lockedRect.id)?.x).toBe(50);
    expect(map.get(lockedRect.id)?.width).toBe(100);
    expect(map.get(lockedRect.id)?.angle).toBe(0);
    expect(map.get(unlockedRect.id)?.x).toBeCloseTo(320, 1);
    expect(map.get(unlockedRect.id)?.width).toBeCloseTo(150, 1);
    expect(map.get(unlockedRect.id)?.angle).toBeCloseTo(
      degreesToRadians(45 as Degrees),
      4,
    );
  });

  it("scales crop height scrub by naturalToUncroppedHeightRatio/MIN_HEIGHT, updates arrows on FontSize, and clamps MultiFontSize=0 (#84)", () => {
    // 1. Crop height scrub: natural 1000x200 displayed at 200x100 (ratioW=5, ratioH=2)
    const image = newElementWith(
      API.createElement({
        type: "image",
        id: "s84-crop-img",
        x: 0,
        y: 0,
        width: 200,
        height: 100,
        fileId: "s84-file" as FileId,
        status: "saved",
      }),
      {
        crop: {
          x: 0,
          y: 0,
          width: 1000,
          height: 200,
          naturalWidth: 1000,
          naturalHeight: 200,
        },
      },
    );
    API.setElements([image]);
    API.setSelectedElements([image]);
    API.setAppState({ croppingElementId: image.id });

    const hLabel = UI.queryStatsProperty("H")?.querySelector(
      ".drag-input-label",
    ) as HTMLElement;
    expect(hLabel).toBeDefined();
    act(() => {
      fireEvent.pointerDown(hLabel, { clientX: 0, clientY: 0, button: 0 });
      fireEvent.pointerMove(window, { clientX: 0, clientY: 0 });
      fireEvent.pointerMove(window, { clientX: -10, clientY: 0 });
      fireEvent.pointerUp(window);
    });
    const imgAfterCrop = h.scene.getNonDeletedElement(image.id)!;
    // -10 scene px on height: 100 -> 90 (NOT 95 from unscaled natural px!)
    expect(imgAfterCrop.height).toBeCloseTo(90, 1);
    // Further shrink below MIN_WIDTH (50) down to MINIMAL_CROP_SIZE (10) works via MIN_HEIGHT
    act(() => {
      fireEvent.pointerDown(hLabel, { clientX: 0, clientY: 0, button: 0 });
      fireEvent.pointerMove(window, { clientX: 0, clientY: 0 });
      fireEvent.pointerMove(window, { clientX: -75, clientY: 0 });
      fireEvent.pointerUp(window);
    });
    expect(h.scene.getNonDeletedElement(image.id)!.height).toBeCloseTo(15, 1);

    // 2. FontSize updates bound arrows & MultiFontSize typing 0 clamps to MIN_FONT_SIZE (4)
    API.setAppState({ croppingElementId: null });
    const txt1 = API.createElement({
      type: "text",
      id: "s84-txt1",
      x: 0,
      y: 0,
      width: 40,
      height: 25,
      text: "Hello",
      fontSize: 20,
    });
    const txt2 = API.createElement({
      type: "text",
      id: "s84-txt2",
      x: 0,
      y: 120,
      width: 40,
      height: 25,
      text: "World",
      fontSize: 20,
    });
    const tgt = API.createElement({
      type: "rectangle",
      id: "s84-tgt",
      x: 320,
      y: 0,
      width: 80,
      height: 60,
    });
    const txtArrow = API.createElement({
      type: "arrow",
      id: "s84-txt-arrow",
      x: 45,
      y: 12,
      width: 270,
      height: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(270, 0)],
    }) as NonDeleted<ExcalidrawArrowElement>;

    API.setElements([txt1, txt2, tgt, txtArrow]);
    act(() => {
      const liveArr = h.scene.getNonDeletedElement(
        txtArrow.id,
      ) as NonDeleted<ExcalidrawArrowElement>;
      bindBindingElement(
        liveArr,
        h.scene.getNonDeletedElement(
          txt1.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "start",
        h.scene,
        DEFAULT_ZOOM,
      );
      bindBindingElement(
        liveArr,
        h.scene.getNonDeletedElement(
          tgt.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "end",
        h.scene,
        DEFAULT_ZOOM,
      );
      updateBoundArrow(liveArr, h.scene, h.scene.getNonDeletedElementsMap());
    });

    API.setSelectedElements([h.scene.getNonDeletedElement(txt1.id)!]);
    const singleFontInput = UI.queryStatsProperty("F")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    const arrowVersionBefore = h.scene.getNonDeletedElement(
      txtArrow.id,
    )!.version;
    UI.updateInput(singleFontInput, "60");
    const mapAfterSingleFont = h.scene.getNonDeletedElementsMap();
    const txt1AfterBig = mapAfterSingleFont.get(txt1.id)!;
    const arrowAfterBig = mapAfterSingleFont.get(
      txtArrow.id,
    ) as NonDeleted<ExcalidrawArrowElement>;
    expect(arrowAfterBig.version).toBeGreaterThan(arrowVersionBefore);
    expect(
      distToRotatedRect(
        LinearElementEditor.getPointAtIndexGlobalCoordinates(
          arrowAfterBig,
          0,
          mapAfterSingleFont,
        ),
        txt1AfterBig,
      ),
    ).toBeLessThanOrEqual(15);

    // MultiFontSize: typing "0" clamps both texts to MIN_FONT_SIZE = 4 and updates arrow
    API.setSelectedElements([
      h.scene.getNonDeletedElement(txt1.id)!,
      h.scene.getNonDeletedElement(txt2.id)!,
    ]);
    const multiFontInput = UI.queryStatsProperty("F")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    UI.updateInput(multiFontInput, "0");
    const mapAfterZero = h.scene.getNonDeletedElementsMap();
    expect((mapAfterZero.get(txt1.id) as ExcalidrawTextElement).fontSize).toBe(
      4,
    );
    expect((mapAfterZero.get(txt2.id) as ExcalidrawTextElement).fontSize).toBe(
      4,
    );
  });

  it("translates co-selected arrows rigidly with rotated shapes, skips locked-group frames in handleDragFinished, and moves multi-frame arrows once (red-team #84)", () => {
    // Blocker 1: rotated rect (fractional topLeftX) + start-bound / end-unbound arrow scrubbed together
    const rotRect = API.createElement({
      type: "rectangle",
      id: "rt84-rot",
      x: 0,
      y: 0,
      width: 100,
      height: 60,
      angle: (Math.PI / 6) as Radians,
    });
    const partArrow = API.createElement({
      type: "arrow",
      id: "rt84-arrow",
      x: 100,
      y: 30,
      width: 120,
      height: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 0)],
    }) as NonDeleted<ExcalidrawArrowElement>;

    API.setElements([rotRect, partArrow]);
    act(() => {
      const liveArr = h.scene.getNonDeletedElement(
        partArrow.id,
      ) as NonDeleted<ExcalidrawArrowElement>;
      bindBindingElement(
        liveArr,
        h.scene.getNonDeletedElement(
          rotRect.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "start",
        h.scene,
        DEFAULT_ZOOM,
      );
      updateBoundArrow(liveArr, h.scene, h.scene.getNonDeletedElementsMap());
    });

    const endBefore = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      h.scene.getNonDeletedElement(
        partArrow.id,
      ) as NonDeleted<ExcalidrawArrowElement>,
      -1,
      h.scene.getNonDeletedElementsMap(),
    );
    API.setSelectedElements([
      h.scene.getNonDeletedElement(rotRect.id)!,
      h.scene.getNonDeletedElement(partArrow.id)!,
    ]);
    const xLabel = UI.queryStatsProperty("X")?.querySelector(
      ".drag-input-label",
    ) as HTMLElement;
    expect(xLabel).toBeDefined();
    act(() => {
      fireEvent.pointerDown(xLabel, { clientX: 0, clientY: 0, button: 0 });
      fireEvent.pointerMove(window, { clientX: 0, clientY: 0 });
      fireEvent.pointerMove(window, { clientX: 60, clientY: 0 });
      fireEvent.pointerUp(window);
    });
    const mapAfterRot = h.scene.getNonDeletedElementsMap();
    const endAfter = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      mapAfterRot.get(partArrow.id) as NonDeleted<ExcalidrawArrowElement>,
      -1,
      mapAfterRot,
    );
    // Unbound arrow tip MUST move rigidly by +60px (not stranded behind!)
    expect(endAfter[0] - endBefore[0]).toBeCloseTo(60, 1);

    // Blocker 2: unlocked frame inside a group containing a locked sibling must NOT
    // mutate frame membership in MultiDimension handleDragFinished on pointerUp
    const frameInLockedGroup = API.createElement({
      type: "frame",
      id: "rt84-f1",
      x: 0,
      y: 0,
      width: 200,
      height: 200,
      groupIds: ["rt84-lg"],
    });
    const lockedSibling = API.createElement({
      type: "rectangle",
      id: "rt84-rlocked",
      x: 240,
      y: 0,
      width: 60,
      height: 60,
      locked: true,
      groupIds: ["rt84-lg"],
    });
    const externalUnframed = API.createElement({
      type: "rectangle",
      id: "rt84-ext",
      x: 40,
      y: 40,
      width: 50,
      height: 50,
      frameId: null,
    });
    const editableRect = API.createElement({
      type: "rectangle",
      id: "rt84-r2",
      x: 400,
      y: 0,
      width: 100,
      height: 80,
    });

    API.setElements([
      frameInLockedGroup,
      lockedSibling,
      externalUnframed,
      editableRect,
    ]);
    API.setSelectedElements([frameInLockedGroup, lockedSibling, editableRect]);
    API.setAppState({ selectedGroupIds: { "rt84-lg": true } });
    const wLabel = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input-label",
    ) as HTMLElement;
    expect(wLabel).toBeDefined();
    act(() => {
      fireEvent.pointerDown(wLabel, { clientX: 0, clientY: 0, button: 0 });
      fireEvent.pointerMove(window, { clientX: 0, clientY: 0 });
      fireEvent.pointerMove(window, { clientX: 40, clientY: 0 });
      fireEvent.pointerUp(window);
    });
    const mapAfterDim = h.scene.getNonDeletedElementsMap();
    expect(mapAfterDim.get(editableRect.id)?.width).toBeCloseTo(140, 1);
    expect(mapAfterDim.get(frameInLockedGroup.id)?.width).toBe(200);
    expect(mapAfterDim.get(externalUnframed.id)?.frameId).toBeNull();

    // P2 Polish: moving two frames together runs moveFrameArrows strictly once per arrow
    const fA = API.createElement({
      type: "frame",
      id: "rt84-fa",
      x: 0,
      y: 0,
      width: 150,
      height: 150,
    });
    const fB = API.createElement({
      type: "frame",
      id: "rt84-fb",
      x: 200,
      y: 0,
      width: 150,
      height: 150,
    });
    const outsideTarget = API.createElement({
      type: "rectangle",
      id: "rt84-outside",
      x: 0,
      y: 260,
      width: 80,
      height: 60,
    });
    const frameArrow = API.createElement({
      type: "arrow",
      id: "rt84-farrow",
      x: 50,
      y: 80,
      width: 0,
      height: 175,
      frameId: fA.id,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 175)],
    }) as NonDeleted<ExcalidrawArrowElement>;
    API.setElements([fA, fB, outsideTarget, frameArrow]);
    act(() => {
      const liveFA = h.scene.getNonDeletedElement(
        frameArrow.id,
      ) as NonDeleted<ExcalidrawArrowElement>;
      bindBindingElement(
        liveFA,
        h.scene.getNonDeletedElement(
          outsideTarget.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "end",
        h.scene,
        DEFAULT_ZOOM,
      );
      updateBoundArrow(liveFA, h.scene, h.scene.getNonDeletedElementsMap());
    });
    const versionBeforeTwoFrames = h.scene.getNonDeletedElement(
      frameArrow.id,
    )!.version;
    API.setSelectedElements([
      h.scene.getNonDeletedElement(fA.id)!,
      h.scene.getNonDeletedElement(fB.id)!,
    ]);
    const xLabelTwoFrames = UI.queryStatsProperty("X")?.querySelector(
      ".drag-input-label",
    ) as HTMLElement;
    act(() => {
      fireEvent.pointerDown(xLabelTwoFrames, {
        clientX: 0,
        clientY: 0,
        button: 0,
      });
      fireEvent.pointerMove(window, { clientX: 0, clientY: 0 });
      fireEvent.pointerMove(window, { clientX: 40, clientY: 0 });
      fireEvent.pointerUp(window);
    });
    // Single moveFrameArrows call on a simple arrow bumps version by 2
    // (mutateElement + updateBoundArrow); double-running across [fA, fB] would bump by 4.
    expect(h.scene.getNonDeletedElement(frameArrow.id)!.version).toBe(
      versionBeforeTwoFrames + 2,
    );
  });

  it("unbinds external arrow ends when resizing a group via MultiDimension, preserves internal bindings, and restores cleanly on Undo (#133)", () => {
    const grp = "md133-grp-a";
    const r1 = API.createElement({
      type: "rectangle",
      id: "md133-a-r1",
      x: 0,
      y: 0,
      width: 100,
      height: 80,
      groupIds: [grp],
    });
    const r2 = API.createElement({
      type: "rectangle",
      id: "md133-a-r2",
      x: 300,
      y: 0,
      width: 100,
      height: 80,
    });
    const arrow = API.createElement({
      type: "arrow",
      id: "md133-a-arrow",
      x: 105,
      y: 40,
      width: 190,
      height: 0,
      groupIds: [grp],
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(190, 0)],
    }) as NonDeleted<ExcalidrawArrowElement>;
    const other = API.createElement({
      type: "rectangle",
      id: "md133-a-other",
      x: 0,
      y: 300,
      width: 80,
      height: 60,
    });

    API.setElements([r1, r2, arrow, other]);
    act(() => {
      const liveArrow = h.scene.getNonDeletedElement(
        arrow.id,
      ) as NonDeleted<ExcalidrawArrowElement>;
      bindBindingElement(
        liveArrow,
        h.scene.getNonDeletedElement(
          r1.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "start",
        h.scene,
        DEFAULT_ZOOM,
      );
      bindBindingElement(
        liveArrow,
        h.scene.getNonDeletedElement(
          r2.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "end",
        h.scene,
        DEFAULT_ZOOM,
      );
      updateBoundArrow(liveArrow, h.scene, h.scene.getNonDeletedElementsMap());
    });
    // Commit bound baseline to store snapshot so Undo restores the bound state
    const boundSnapshot = h.scene
      .getNonDeletedElements()
      .map((el) => ({ ...el }));
    API.setElements([]);
    API.updateScene({
      elements: boundSnapshot,
      captureUpdate: CaptureUpdateAction.NEVER,
    });

    const liveR1Before = h.scene.getNonDeletedElement(r1.id)!;
    const liveArrowBefore = h.scene.getNonDeletedElement(
      arrow.id,
    ) as NonDeleted<ExcalidrawArrowElement>;
    const liveOtherBefore = h.scene.getNonDeletedElement(other.id)!;
    const [gx1, , gx2] = getCommonBounds([liveR1Before, liveArrowBefore]);
    const initialGroupWidth = gx2 - gx1;
    const targetWidth = Math.round(initialGroupWidth * 2);

    API.setSelectedElements([liveR1Before, liveArrowBefore, liveOtherBefore]);
    API.setAppState({ selectedGroupIds: { [grp]: true } });

    const widthInput = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(widthInput).toBeDefined();
    UI.updateInput(widthInput, String(targetWidth));

    const mapAfter = h.scene.getNonDeletedElementsMap();
    const r1After = mapAfter.get(r1.id)!;
    const r2After = mapAfter.get(r2.id)!;
    const arrowAfter = mapAfter.get(
      arrow.id,
    ) as NonDeleted<ExcalidrawArrowElement>;

    // External end (r2) must be cleanly unbound while internal end (r1) remains bound
    expect(arrowAfter.startBinding?.elementId).toBe(r1.id);
    expect(arrowAfter.endBinding).toBeNull();
    expect((r2After.boundElements ?? []).some((b) => b.id === arrow.id)).toBe(
      false,
    );
    expect((r1After.boundElements ?? []).some((b) => b.id === arrow.id)).toBe(
      true,
    );
    expect(r1After.width).toBeCloseTo(200, 0);

    // Undo restores both the arrow's endBinding and r2.boundElements atomically
    Keyboard.undo();
    const mapAfterUndo = h.scene.getNonDeletedElementsMap();
    const r2Undo = mapAfterUndo.get(r2.id)!;
    const arrowUndo = mapAfterUndo.get(
      arrow.id,
    ) as NonDeleted<ExcalidrawArrowElement>;
    expect(arrowUndo.startBinding?.elementId).toBe(r1.id);
    expect(arrowUndo.endBinding?.elementId).toBe(r2.id);
    expect((r2Undo.boundElements ?? []).some((b) => b.id === arrow.id)).toBe(
      true,
    );
  });

  it("produces order-invariant unbinding and geometry when resizing Group(R1, A) + R2 as separate atomic units via MultiDimension (#133)", () => {
    const runScenario = (r2First: boolean, groupR2 = false) => {
      // Unmount MultiDimension between runs so DragInput starts fresh
      API.setSelectedElements([]);
      const grp1 = "md133-grp-b1";
      const grp2 = "md133-grp-b2";
      const r1 = API.createElement({
        type: "rectangle",
        id: "md133-b-r1",
        x: 0,
        y: 0,
        width: 100,
        height: 80,
        groupIds: [grp1],
      });
      const r2 = API.createElement({
        type: "rectangle",
        id: "md133-b-r2",
        x: 300,
        y: 0,
        width: 100,
        height: 80,
        groupIds: groupR2 ? [grp2] : [],
      });
      const r3 = API.createElement({
        type: "rectangle",
        id: "md133-b-r3",
        x: 300,
        y: 120,
        width: 100,
        height: 80,
        groupIds: groupR2 ? [grp2] : [],
      });
      const arrow = API.createElement({
        type: "arrow",
        id: "md133-b-arrow",
        x: 105,
        y: 40,
        width: 190,
        height: 0,
        groupIds: [grp1],
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(190, 0)],
      }) as NonDeleted<ExcalidrawArrowElement>;

      const baseElements = groupR2
        ? r2First
          ? [r2, r3, r1, arrow]
          : [r1, arrow, r2, r3]
        : r2First
        ? [r2, r1, arrow]
        : [r1, arrow, r2];

      API.setElements(baseElements);
      act(() => {
        const liveArrow = h.scene.getNonDeletedElement(
          arrow.id,
        ) as NonDeleted<ExcalidrawArrowElement>;
        bindBindingElement(
          liveArrow,
          h.scene.getNonDeletedElement(
            r1.id,
          ) as NonDeleted<ExcalidrawBindableElement>,
          "orbit",
          "start",
          h.scene,
          DEFAULT_ZOOM,
        );
        bindBindingElement(
          liveArrow,
          h.scene.getNonDeletedElement(
            r2.id,
          ) as NonDeleted<ExcalidrawBindableElement>,
          "orbit",
          "end",
          h.scene,
          DEFAULT_ZOOM,
        );
        updateBoundArrow(
          liveArrow,
          h.scene,
          h.scene.getNonDeletedElementsMap(),
        );
      });

      const liveR1 = h.scene.getNonDeletedElement(r1.id)!;
      const liveR2 = h.scene.getNonDeletedElement(r2.id)!;
      const liveArrow = h.scene.getNonDeletedElement(
        arrow.id,
      ) as NonDeleted<ExcalidrawArrowElement>;
      const liveSelected = groupR2
        ? r2First
          ? [liveR2, h.scene.getNonDeletedElement(r3.id)!, liveR1, liveArrow]
          : [liveR1, liveArrow, liveR2, h.scene.getNonDeletedElement(r3.id)!]
        : r2First
        ? [liveR2, liveR1, liveArrow]
        : [liveR1, liveArrow, liveR2];

      API.setSelectedElements(liveSelected);
      API.setAppState({
        selectedGroupIds: groupR2
          ? r2First
            ? { [grp2]: true, [grp1]: true }
            : { [grp1]: true, [grp2]: true }
          : { [grp1]: true },
      });

      const widthInput = UI.queryStatsProperty("W")?.querySelector(
        ".drag-input",
      ) as HTMLInputElement;
      expect(widthInput).toBeDefined();
      expect(widthInput.value).toBe("Mixed");
      UI.updateInput(widthInput, "400");

      const map = h.scene.getNonDeletedElementsMap();
      const arrowAfter = map.get(
        arrow.id,
      ) as NonDeleted<ExcalidrawArrowElement>;
      const r1After = map.get(r1.id)!;
      const r2After = map.get(r2.id)!;

      expect(arrowAfter.startBinding?.elementId).toBe(r1.id);
      expect(arrowAfter.endBinding).toBeNull();
      expect((r2After.boundElements ?? []).some((b) => b.id === arrow.id)).toBe(
        false,
      );
      expect(r2After.width).toBeCloseTo(400, 1);

      return {
        arrowX: arrowAfter.x,
        arrowY: arrowAfter.y,
        arrowWidth: arrowAfter.width,
        arrowPoints: arrowAfter.points,
        r1Width: r1After.width,
      };
    };

    const assertEqualGeometry = (
      a: ReturnType<typeof runScenario>,
      b: ReturnType<typeof runScenario>,
    ) => {
      expect(b.arrowX).toBeCloseTo(a.arrowX, 4);
      expect(b.arrowY).toBeCloseTo(a.arrowY, 4);
      expect(b.arrowWidth).toBeCloseTo(a.arrowWidth, 4);
      expect(b.r1Width).toBeCloseTo(a.r1Width, 4);
      expect(b.arrowPoints.length).toBe(a.arrowPoints.length);
      for (let i = 0; i < a.arrowPoints.length; i++) {
        expect(b.arrowPoints[i][0]).toBeCloseTo(a.arrowPoints[i][0], 4);
        expect(b.arrowPoints[i][1]).toBeCloseTo(a.arrowPoints[i][1], 4);
      }
    };

    // 1. Group(R1, A) + standalone R2 in both element orders
    assertEqualGeometry(runScenario(false, false), runScenario(true, false));

    // 2. Group1(R1, A) + Group2(R2, R3) with reversed atomicUnit execution order
    assertEqualGeometry(runScenario(false, true), runScenario(true, true));
  });

  it("scales fixedSegments for grouped bound elbow arrows in MultiDimension while keeping both internal bindings and re-routing external ungrouped arrows (#133)", () => {
    const grp = "md133-grp-elbow";
    const r1 = API.createElement({
      type: "rectangle",
      id: "md133-c-r1",
      x: 0,
      y: 0,
      width: 100,
      height: 80,
      groupIds: [grp],
    });
    const r2 = API.createElement({
      type: "rectangle",
      id: "md133-c-r2",
      x: 220,
      y: 160,
      width: 100,
      height: 80,
      groupIds: [grp],
    });
    const outsideTarget = API.createElement({
      type: "rectangle",
      id: "md133-c-outside",
      x: 0,
      y: 420,
      width: 100,
      height: 80,
    });
    const elbowArrow = API.createElement({
      type: "arrow",
      id: "md133-c-elbow",
      elbowed: true,
      x: 105,
      y: 40,
      width: 110,
      height: 160,
      groupIds: [grp],
      points: [
        pointFrom<LocalPoint>(0, 0),
        pointFrom<LocalPoint>(55, 0),
        pointFrom<LocalPoint>(55, 160),
        pointFrom<LocalPoint>(110, 160),
      ],
    }) as NonDeleted<ExcalidrawElbowArrowElement>;
    const extArrow = API.createElement({
      type: "arrow",
      id: "md133-c-ext",
      x: 50,
      y: 85,
      width: 0,
      height: 330,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 330)],
    }) as NonDeleted<ExcalidrawArrowElement>;

    API.setElements([r1, r2, outsideTarget, elbowArrow, extArrow]);
    act(() => {
      const liveElbow = h.scene.getNonDeletedElement(
        elbowArrow.id,
      ) as NonDeleted<ExcalidrawElbowArrowElement>;
      bindBindingElement(
        liveElbow,
        h.scene.getNonDeletedElement(
          r1.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "start",
        h.scene,
        DEFAULT_ZOOM,
      );
      bindBindingElement(
        liveElbow,
        h.scene.getNonDeletedElement(
          r2.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "end",
        h.scene,
        DEFAULT_ZOOM,
      );
      updateBoundArrow(liveElbow, h.scene, h.scene.getNonDeletedElementsMap());

      const routedElbow = h.scene.getNonDeletedElement(
        elbowArrow.id,
      ) as NonDeleted<ExcalidrawElbowArrowElement>;
      expect(routedElbow.points.length).toBeGreaterThanOrEqual(4);
      // Pin the middle vertical segment (index 2) as a fixedSegment
      const segStart = routedElbow.points[1];
      const segEnd = routedElbow.points[2];
      h.scene.mutateElement(routedElbow, {
        fixedSegments: [
          {
            index: 2,
            start: pointFrom<LocalPoint>(segStart[0], segStart[1]),
            end: pointFrom<LocalPoint>(segEnd[0], segEnd[1]),
          },
        ],
      });

      const liveExt = h.scene.getNonDeletedElement(
        extArrow.id,
      ) as NonDeleted<ExcalidrawArrowElement>;
      bindBindingElement(
        liveExt,
        h.scene.getNonDeletedElement(
          r1.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "start",
        h.scene,
        DEFAULT_ZOOM,
      );
      bindBindingElement(
        liveExt,
        h.scene.getNonDeletedElement(
          outsideTarget.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "end",
        h.scene,
        DEFAULT_ZOOM,
      );
      updateBoundArrow(liveExt, h.scene, h.scene.getNonDeletedElementsMap());
    });

    const liveElbowBefore = h.scene.getNonDeletedElement(
      elbowArrow.id,
    ) as NonDeleted<ExcalidrawElbowArrowElement>;
    const origSeg = liveElbowBefore.fixedSegments![0];
    expect(origSeg).toBeDefined();
    const origGlobalSegStartX = liveElbowBefore.x + origSeg.start[0];
    const origGlobalSegEndY = liveElbowBefore.y + origSeg.end[1];

    const groupMembers = [
      h.scene.getNonDeletedElement(r1.id)!,
      h.scene.getNonDeletedElement(r2.id)!,
      liveElbowBefore,
    ];
    const [gx1, gy1, gx2] = getCommonBounds(groupMembers);
    const scale = 2;
    const targetGroupWidth = Math.round((gx2 - gx1) * scale);

    API.setSelectedElements(groupMembers);
    API.setAppState({ selectedGroupIds: { [grp]: true } });

    const widthInput = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(widthInput).toBeDefined();
    UI.updateInput(widthInput, String(targetGroupWidth));

    const mapAfter = h.scene.getNonDeletedElementsMap();
    const r1After = mapAfter.get(r1.id)!;
    const r2After = mapAfter.get(r2.id)!;
    const elbowAfter = mapAfter.get(
      elbowArrow.id,
    ) as NonDeleted<ExcalidrawElbowArrowElement>;
    const extAfter = mapAfter.get(
      extArrow.id,
    ) as NonDeleted<ExcalidrawArrowElement>;

    // Grouped elbow keeps both internal bindings, stays snapped to its
    // targets' bound fixedPoints, and scales fixedSegment global coordinates
    expect(elbowAfter.startBinding?.elementId).toBe(r1.id);
    expect(elbowAfter.endBinding?.elementId).toBe(r2.id);
    const expectedStartGlobal = getGlobalFixedPointForBindableElement(
      elbowAfter.startBinding!.fixedPoint,
      r1After as NonDeleted<ExcalidrawBindableElement>,
      mapAfter,
    );
    const expectedEndGlobal = getGlobalFixedPointForBindableElement(
      elbowAfter.endBinding!.fixedPoint,
      r2After as NonDeleted<ExcalidrawBindableElement>,
      mapAfter,
    );
    expect(elbowAfter.x).toBeCloseTo(expectedStartGlobal[0], 1);
    const elbowEndGlobal = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      elbowAfter,
      -1,
      mapAfter,
    );
    expect(elbowEndGlobal[0]).toBeCloseTo(expectedEndGlobal[0], 1);
    expect(elbowAfter.fixedSegments).toHaveLength(1);
    const scaledSeg = elbowAfter.fixedSegments![0];
    expect(elbowAfter.x + scaledSeg.start[0]).toBeCloseTo(
      gx1 + (origGlobalSegStartX - gx1) * scale,
      1,
    );
    expect(elbowAfter.y + scaledSeg.end[1]).toBeCloseTo(
      gy1 + (origGlobalSegEndY - gy1) * scale,
      1,
    );
    expect(scaledSeg.start[0]).toBeCloseTo(
      elbowAfter.points[scaledSeg.index - 1][0],
      1,
    );
    expect(scaledSeg.end[0]).toBeCloseTo(
      elbowAfter.points[scaledSeg.index][0],
      1,
    );

    // External ungrouped arrow B bound r1 -> outsideTarget stays bound and re-routes to scaled r1
    expect(extAfter.startBinding?.elementId).toBe(r1.id);
    expect(extAfter.endBinding?.elementId).toBe(outsideTarget.id);
    const extStartGlobal = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      extAfter,
      0,
      mapAfter,
    );
    // r1 grew from width 100 -> 200 and height 80 -> 160; extStartGlobal should track r1's bottom edge (~y=160)
    expect(extStartGlobal[1]).toBeGreaterThanOrEqual(
      r1After.y + r1After.height - 5,
    );
  });

  it("snaps grouped bound elbow arrows with fixedSegments onto text-expanded container outlines in MultiDimension (#133)", () => {
    const grp = "md133-grp-text-elbow";
    const r1 = API.createElement({
      type: "rectangle",
      id: "md133-t-r1",
      x: 0,
      y: 0,
      width: 100,
      height: 80,
      groupIds: [grp],
    });
    const r1Text = API.createElement({
      type: "text",
      id: "md133-t-r1-text",
      x: 10,
      y: 10,
      width: 80,
      height: 60,
      text: "One\nTwo\nThree\nFour\nFive\nSix",
      fontSize: 20,
      containerId: r1.id,
      groupIds: [grp],
    });
    const r2 = API.createElement({
      type: "rectangle",
      id: "md133-t-r2",
      x: 220,
      y: 520,
      width: 100,
      height: 80,
      groupIds: [grp],
    });
    const elbowArrow = API.createElement({
      type: "arrow",
      id: "md133-t-elbow",
      elbowed: true,
      x: 50,
      y: 86,
      width: 220,
      height: 428,
      groupIds: [grp],
      points: [
        pointFrom<LocalPoint>(0, 0),
        pointFrom<LocalPoint>(0, 214),
        pointFrom<LocalPoint>(220, 214),
        pointFrom<LocalPoint>(220, 428),
      ],
    }) as NonDeleted<ExcalidrawElbowArrowElement>;

    API.setElements([r1, r1Text, r2, elbowArrow]);
    act(() => {
      h.scene.mutateElement(h.scene.getNonDeletedElement(r1.id)!, {
        boundElements: [{ type: "text", id: r1Text.id }],
      });
      const liveElbow = h.scene.getNonDeletedElement(
        elbowArrow.id,
      ) as NonDeleted<ExcalidrawElbowArrowElement>;
      bindBindingElement(
        liveElbow,
        h.scene.getNonDeletedElement(
          r1.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "start",
        h.scene,
        DEFAULT_ZOOM,
      );
      bindBindingElement(
        liveElbow,
        h.scene.getNonDeletedElement(
          r2.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "end",
        h.scene,
        DEFAULT_ZOOM,
      );
      updateBoundArrow(liveElbow, h.scene, h.scene.getNonDeletedElementsMap());

      const routedElbow = h.scene.getNonDeletedElement(
        elbowArrow.id,
      ) as NonDeleted<ExcalidrawElbowArrowElement>;
      expect(routedElbow.points.length).toBeGreaterThanOrEqual(4);
      // Pin the middle horizontal segment (index 2) as a fixedSegment
      const segStart = routedElbow.points[1];
      const segEnd = routedElbow.points[2];
      h.scene.mutateElement(routedElbow, {
        fixedSegments: [
          {
            index: 2,
            start: pointFrom<LocalPoint>(segStart[0], segStart[1]),
            end: pointFrom<LocalPoint>(segEnd[0], segEnd[1]),
          },
        ],
      });
    });

    const liveElbowBefore = h.scene.getNonDeletedElement(
      elbowArrow.id,
    ) as NonDeleted<ExcalidrawElbowArrowElement>;
    const origSeg = liveElbowBefore.fixedSegments![0];
    expect(origSeg).toBeDefined();
    const origGlobalSegY = liveElbowBefore.y + origSeg.start[1];

    const groupMembers = [
      h.scene.getNonDeletedElement(r1.id)!,
      h.scene.getNonDeletedElement(r1Text.id)!,
      h.scene.getNonDeletedElement(r2.id)!,
      liveElbowBefore,
    ];
    const [gx1, gy1, gx2] = getCommonBounds(groupMembers);
    const scale = 2;
    const targetGroupWidth = Math.round((gx2 - gx1) * scale);

    API.setSelectedElements(groupMembers);
    API.setAppState({ selectedGroupIds: { [grp]: true } });

    const widthInput = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(widthInput).toBeDefined();
    UI.updateInput(widthInput, String(targetGroupWidth));

    const mapAfter = h.scene.getNonDeletedElementsMap();
    const r1After = mapAfter.get(
      r1.id,
    )! as NonDeleted<ExcalidrawBindableElement>;
    const r2After = mapAfter.get(
      r2.id,
    )! as NonDeleted<ExcalidrawBindableElement>;
    const elbowAfter = mapAfter.get(
      elbowArrow.id,
    ) as NonDeleted<ExcalidrawElbowArrowElement>;

    // Pass 1a handleBindTextResize expanded r1 well past raw 80 * 2 = 160
    expect(r1After.height).toBeGreaterThan(250);
    expect(elbowAfter.startBinding?.elementId).toBe(r1.id);
    expect(elbowAfter.endBinding?.elementId).toBe(r2.id);

    // Post-snap updateBoundArrow must snap elbow's start onto r1's text-expanded
    // outline rather than leaving it embedded inside r1 at raw origY * scale (~172)
    const expectedStart = getGlobalFixedPointForBindableElement(
      elbowAfter.startBinding!.fixedPoint,
      r1After,
      mapAfter,
    );
    const expectedEnd = getGlobalFixedPointForBindableElement(
      elbowAfter.endBinding!.fixedPoint,
      r2After,
      mapAfter,
    );
    const elbowStartGlobal =
      LinearElementEditor.getPointAtIndexGlobalCoordinates(
        elbowAfter,
        0,
        mapAfter,
      );
    const elbowEndGlobal = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      elbowAfter,
      -1,
      mapAfter,
    );
    expect(elbowStartGlobal[1]).toBeGreaterThan(r1After.y + r1After.height);
    expect(elbowStartGlobal[1]).toBeCloseTo(expectedStart[1], 1);
    expect(elbowEndGlobal[1]).toBeCloseTo(expectedEnd[1], 1);

    // Fixed middle horizontal segment stays pinned at its scaled global Y
    expect(elbowAfter.fixedSegments).toHaveLength(1);
    const scaledSeg = elbowAfter.fixedSegments![0];
    expect(elbowAfter.y + scaledSeg.start[1]).toBeCloseTo(
      gy1 + (origGlobalSegY - gy1) * scale,
      1,
    );
  });

  it("preserves external arrow routing when a group stays at scale === 1 while an external target group resizes in MultiDimension (#133)", () => {
    const runOrder = (group2First: boolean) => {
      // Unmount MultiDimension between runs so DragInput starts fresh
      API.setSelectedElements([]);
      const grp1 = "md133-grp-s1";
      const grp2 = "md133-grp-s2";
      const r1 = API.createElement({
        type: "rectangle",
        id: "md133-s-r1",
        x: 0,
        y: 0,
        width: 200,
        height: 80,
        groupIds: [grp1],
      });
      const r2 = API.createElement({
        type: "rectangle",
        id: "md133-s-r2",
        x: 50,
        y: 200,
        width: 100,
        height: 80,
        groupIds: [grp2],
      });
      const r3 = API.createElement({
        type: "rectangle",
        id: "md133-s-r3",
        x: 50,
        y: 320,
        width: 100,
        height: 80,
        groupIds: [grp2],
      });
      const arrow = API.createElement({
        type: "arrow",
        id: "md133-s-arrow",
        x: 100,
        y: 85,
        width: 0,
        height: 110,
        groupIds: [grp1],
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 110)],
      }) as NonDeleted<ExcalidrawArrowElement>;

      API.setElements(group2First ? [r2, r3, r1, arrow] : [r1, arrow, r2, r3]);
      act(() => {
        const liveArrow = h.scene.getNonDeletedElement(
          arrow.id,
        ) as NonDeleted<ExcalidrawArrowElement>;
        bindBindingElement(
          liveArrow,
          h.scene.getNonDeletedElement(
            r1.id,
          ) as NonDeleted<ExcalidrawBindableElement>,
          "orbit",
          "start",
          h.scene,
          DEFAULT_ZOOM,
        );
        bindBindingElement(
          liveArrow,
          h.scene.getNonDeletedElement(
            r2.id,
          ) as NonDeleted<ExcalidrawBindableElement>,
          "orbit",
          "end",
          h.scene,
          DEFAULT_ZOOM,
        );
        updateBoundArrow(
          liveArrow,
          h.scene,
          h.scene.getNonDeletedElementsMap(),
        );
      });

      const liveR1 = h.scene.getNonDeletedElement(r1.id)!;
      const liveR2 = h.scene.getNonDeletedElement(r2.id)!;
      const liveR3 = h.scene.getNonDeletedElement(r3.id)!;
      const liveArrow = h.scene.getNonDeletedElement(
        arrow.id,
      ) as NonDeleted<ExcalidrawArrowElement>;

      const [g1x1, , g1x2] = getCommonBounds([liveR1, liveArrow]);
      const group1Width = g1x2 - g1x1;
      expect(group1Width).toBe(200);

      API.setSelectedElements(
        group2First
          ? [liveR2, liveR3, liveR1, liveArrow]
          : [liveR1, liveArrow, liveR2, liveR3],
      );
      API.setAppState({
        selectedGroupIds: group2First
          ? { [grp2]: true, [grp1]: true }
          : { [grp1]: true, [grp2]: true },
      });

      const widthInput = UI.queryStatsProperty("W")?.querySelector(
        ".drag-input",
      ) as HTMLInputElement;
      expect(widthInput).toBeDefined();
      expect(widthInput.value).toBe("Mixed");
      // Edit W to Group1's exact width (scale === 1 for Group1, scale === 2 for Group2)
      UI.updateInput(widthInput, String(group1Width));

      const map = h.scene.getNonDeletedElementsMap();
      const arrowAfter = map.get(
        arrow.id,
      ) as NonDeleted<ExcalidrawArrowElement>;
      const r2After = map.get(r2.id)!;

      // Group1 did not scale, so A must stay bound to R2 and track R2's resized midpoint
      expect(arrowAfter.startBinding?.elementId).toBe(r1.id);
      expect(arrowAfter.endBinding?.elementId).toBe(r2.id);
      expect((r2After.boundElements ?? []).some((b) => b.id === arrow.id)).toBe(
        true,
      );
      expect(r2After.width).toBeCloseTo(200, 1);

      const endGlobal = LinearElementEditor.getPointAtIndexGlobalCoordinates(
        arrowAfter,
        -1,
        map,
      );
      expect(endGlobal[0]).toBeCloseTo(r2After.x + r2After.width / 2, 1);

      return {
        arrowX: arrowAfter.x,
        arrowY: arrowAfter.y,
        arrowWidth: arrowAfter.width,
        arrowHeight: arrowAfter.height,
        arrowPoints: arrowAfter.points,
        endGlobal,
      };
    };

    const group1FirstResult = runOrder(false);
    const group2FirstResult = runOrder(true);

    expect(group2FirstResult.arrowX).toBeCloseTo(group1FirstResult.arrowX, 4);
    expect(group2FirstResult.arrowY).toBeCloseTo(group1FirstResult.arrowY, 4);
    expect(group2FirstResult.arrowWidth).toBeCloseTo(
      group1FirstResult.arrowWidth,
      4,
    );
    expect(group2FirstResult.arrowHeight).toBeCloseTo(
      group1FirstResult.arrowHeight,
      4,
    );
    expect(group2FirstResult.arrowPoints.length).toBe(
      group1FirstResult.arrowPoints.length,
    );
    for (let i = 0; i < group1FirstResult.arrowPoints.length; i++) {
      expect(group2FirstResult.arrowPoints[i][0]).toBeCloseTo(
        group1FirstResult.arrowPoints[i][0],
        4,
      );
      expect(group2FirstResult.arrowPoints[i][1]).toBeCloseTo(
        group1FirstResult.arrowPoints[i][1],
        4,
      );
    }
  });

  it("keeps grouped simple and curved bound arrows snapped at exact binding gap when scaling 3x via MultiDimension and restores atomically on Undo (#133b)", () => {
    const grp = "md133b-grp-f";
    const r1 = API.createElement({
      type: "rectangle",
      id: "md133b-f-r1",
      x: 0,
      y: 0,
      width: 100,
      height: 80,
      strokeWidth: 2,
      roundness: null,
      groupIds: [grp],
    });
    const r2 = API.createElement({
      type: "rectangle",
      id: "md133b-f-r2",
      x: 300,
      y: 0,
      width: 100,
      height: 80,
      strokeWidth: 2,
      roundness: null,
      groupIds: [grp],
    });
    const simpleArrow = API.createElement({
      type: "arrow",
      id: "md133b-f-simple",
      x: 106,
      y: 40,
      width: 188,
      height: 0,
      roundness: null,
      groupIds: [grp],
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(188, 0)],
    }) as NonDeleted<ExcalidrawArrowElement>;
    const curvedArrow = API.createElement({
      type: "arrow",
      id: "md133b-f-curved",
      x: 106,
      y: 40,
      width: 188,
      height: 60,
      roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
      groupIds: [grp],
      points: [
        pointFrom<LocalPoint>(0, 0),
        pointFrom<LocalPoint>(94, 60),
        pointFrom<LocalPoint>(188, 0),
      ],
    }) as NonDeleted<ExcalidrawArrowElement>;

    API.setElements([r1, r2, simpleArrow, curvedArrow]);
    act(() => {
      const liveR1 = h.scene.getNonDeletedElement(
        r1.id,
      ) as NonDeleted<ExcalidrawBindableElement>;
      const liveR2 = h.scene.getNonDeletedElement(
        r2.id,
      ) as NonDeleted<ExcalidrawBindableElement>;
      const liveSimple = h.scene.getNonDeletedElement(
        simpleArrow.id,
      ) as NonDeleted<ExcalidrawArrowElement>;
      const liveCurved = h.scene.getNonDeletedElement(
        curvedArrow.id,
      ) as NonDeleted<ExcalidrawArrowElement>;

      bindBindingElementToFixedPoint(
        liveSimple,
        liveR1,
        "start",
        [0.5, 0.5],
        h.scene,
      );
      bindBindingElementToFixedPoint(
        liveSimple,
        liveR2,
        "end",
        [0.5, 0.5],
        h.scene,
      );
      updateBoundArrow(liveSimple, h.scene, h.scene.getNonDeletedElementsMap());

      bindBindingElementToFixedPoint(
        liveCurved,
        liveR1,
        "start",
        [0.5, 0.5],
        h.scene,
      );
      bindBindingElementToFixedPoint(
        liveCurved,
        liveR2,
        "end",
        [0.5, 0.5],
        h.scene,
      );
      updateBoundArrow(liveCurved, h.scene, h.scene.getNonDeletedElementsMap());
    });

    // Commit bound baseline to store snapshot so Undo restores the bound state atomically
    const boundSnapshot = h.scene
      .getNonDeletedElements()
      .map((el) => ({ ...el }));
    API.setElements([]);
    API.updateScene({
      elements: boundSnapshot,
      captureUpdate: CaptureUpdateAction.NEVER,
    });

    const mapBefore = h.scene.getNonDeletedElementsMap();
    const liveR1Before = mapBefore.get(
      r1.id,
    )! as NonDeleted<ExcalidrawBindableElement>;
    const liveR2Before = mapBefore.get(
      r2.id,
    )! as NonDeleted<ExcalidrawBindableElement>;
    const liveSimpleBefore = mapBefore.get(
      simpleArrow.id,
    )! as NonDeleted<ExcalidrawArrowElement>;
    const liveCurvedBefore = mapBefore.get(
      curvedArrow.id,
    )! as NonDeleted<ExcalidrawArrowElement>;

    const origSimpleStart =
      LinearElementEditor.getPointAtIndexGlobalCoordinates(
        liveSimpleBefore,
        0,
        mapBefore,
      );
    const origSimpleEnd = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      liveSimpleBefore,
      -1,
      mapBefore,
    );
    const origCurvedStart =
      LinearElementEditor.getPointAtIndexGlobalCoordinates(
        liveCurvedBefore,
        0,
        mapBefore,
      );
    const origCurvedMid = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      liveCurvedBefore,
      1,
      mapBefore,
    );
    const origCurvedEnd = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      liveCurvedBefore,
      -1,
      mapBefore,
    );

    const groupMembers = [
      liveR1Before,
      liveR2Before,
      liveSimpleBefore,
      liveCurvedBefore,
    ];
    const [gx1, gy1, gx2] = getCommonBounds(groupMembers);
    const scale = 3;
    const targetGroupWidth = Math.round((gx2 - gx1) * scale);

    API.setSelectedElements(groupMembers);
    API.setAppState({ selectedGroupIds: { [grp]: true } });

    const widthInput = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(widthInput).toBeDefined();
    UI.updateInput(widthInput, String(targetGroupWidth));

    const mapAfter = h.scene.getNonDeletedElementsMap();
    const r1After = mapAfter.get(
      r1.id,
    )! as NonDeleted<ExcalidrawBindableElement>;
    const r2After = mapAfter.get(
      r2.id,
    )! as NonDeleted<ExcalidrawBindableElement>;
    const simpleAfter = mapAfter.get(
      simpleArrow.id,
    )! as NonDeleted<ExcalidrawArrowElement>;
    const curvedAfter = mapAfter.get(
      curvedArrow.id,
    )! as NonDeleted<ExcalidrawArrowElement>;

    expect(r1After.width).toBeCloseTo(300, 1);
    expect(r2After.x).toBeCloseTo(900, 1);

    // Simple 2-point bound arrow stays snapped at exact getBindingGap (6px, not 18px)
    const gapR1 = getBindingGap(r1After);
    const gapR2 = getBindingGap(r2After);
    expect(simpleAfter.startBinding?.elementId).toBe(r1.id);
    expect(simpleAfter.endBinding?.elementId).toBe(r2.id);
    const simpleStartAfter =
      LinearElementEditor.getPointAtIndexGlobalCoordinates(
        simpleAfter,
        0,
        mapAfter,
      );
    const simpleEndAfter = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      simpleAfter,
      -1,
      mapAfter,
    );
    expect(simpleStartAfter[0]).toBeCloseTo(
      r1After.x + r1After.width + gapR1,
      1,
    );
    expect(simpleEndAfter[0]).toBeCloseTo(r2After.x - gapR2, 1);
    expect(distanceToElement(r1After, mapAfter, simpleStartAfter)).toBeCloseTo(
      gapR1,
      1,
    );
    expect(distanceToElement(r2After, mapAfter, simpleEndAfter)).toBeCloseTo(
      gapR2,
      1,
    );

    // 3-point curved bound arrow preserves its 3x scaled midpoint while snapping both ends
    expect(curvedAfter.startBinding?.elementId).toBe(r1.id);
    expect(curvedAfter.endBinding?.elementId).toBe(r2.id);
    expect(curvedAfter.points).toHaveLength(3);
    const curvedStartAfter =
      LinearElementEditor.getPointAtIndexGlobalCoordinates(
        curvedAfter,
        0,
        mapAfter,
      );
    const curvedMidAfter = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      curvedAfter,
      1,
      mapAfter,
    );
    const curvedEndAfter = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      curvedAfter,
      -1,
      mapAfter,
    );
    expect(curvedMidAfter[0]).toBeCloseTo(
      gx1 + (origCurvedMid[0] - gx1) * scale,
      1,
    );
    expect(curvedMidAfter[1]).toBeCloseTo(
      gy1 + (origCurvedMid[1] - gy1) * scale,
      1,
    );
    expect(distanceToElement(r1After, mapAfter, curvedStartAfter)).toBeCloseTo(
      gapR1,
      1,
    );
    expect(distanceToElement(r2After, mapAfter, curvedEndAfter)).toBeCloseTo(
      gapR2,
      1,
    );

    // Single atomic Undo restores shapes and both arrows' exact pre-scale geometry & bindings
    Keyboard.undo();
    const mapUndo = h.scene.getNonDeletedElementsMap();
    const r1Undo = mapUndo.get(r1.id)!;
    const r2Undo = mapUndo.get(r2.id)!;
    const simpleUndo = mapUndo.get(
      simpleArrow.id,
    )! as NonDeleted<ExcalidrawArrowElement>;
    const curvedUndo = mapUndo.get(
      curvedArrow.id,
    )! as NonDeleted<ExcalidrawArrowElement>;

    expect(r1Undo.width).toBeCloseTo(100, 1);
    expect(r2Undo.x).toBeCloseTo(300, 1);
    expect(simpleUndo.startBinding?.elementId).toBe(r1.id);
    expect(simpleUndo.endBinding?.elementId).toBe(r2.id);
    expect(curvedUndo.startBinding?.elementId).toBe(r1.id);
    expect(curvedUndo.endBinding?.elementId).toBe(r2.id);

    const simpleStartUndo =
      LinearElementEditor.getPointAtIndexGlobalCoordinates(
        simpleUndo,
        0,
        mapUndo,
      );
    const simpleEndUndo = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      simpleUndo,
      -1,
      mapUndo,
    );
    expect(simpleStartUndo[0]).toBeCloseTo(origSimpleStart[0], 1);
    expect(simpleStartUndo[1]).toBeCloseTo(origSimpleStart[1], 1);
    expect(simpleEndUndo[0]).toBeCloseTo(origSimpleEnd[0], 1);
    expect(simpleEndUndo[1]).toBeCloseTo(origSimpleEnd[1], 1);

    const curvedStartUndo =
      LinearElementEditor.getPointAtIndexGlobalCoordinates(
        curvedUndo,
        0,
        mapUndo,
      );
    const curvedMidUndo = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      curvedUndo,
      1,
      mapUndo,
    );
    const curvedEndUndo = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      curvedUndo,
      -1,
      mapUndo,
    );
    expect(curvedStartUndo[0]).toBeCloseTo(origCurvedStart[0], 1);
    expect(curvedStartUndo[1]).toBeCloseTo(origCurvedStart[1], 1);
    expect(curvedMidUndo[0]).toBeCloseTo(origCurvedMid[0], 1);
    expect(curvedMidUndo[1]).toBeCloseTo(origCurvedMid[1], 1);
    expect(curvedEndUndo[0]).toBeCloseTo(origCurvedEnd[0], 1);
    expect(curvedEndUndo[1]).toBeCloseTo(origCurvedEnd[1], 1);
  });

  it("snaps grouped simple bound arrows onto text-expanded containers and min-size-clamped sticky notes after Pass 1a layout in MultiDimension (#133b)", () => {
    // Sub-case G1: 6-line bound-text container expands non-proportionally in Pass 1a
    const grp1 = "md133b-grp-g1";
    const r1 = API.createElement({
      type: "rectangle",
      id: "md133b-g1-r1",
      x: 0,
      y: 0,
      width: 100,
      height: 80,
      strokeWidth: 2,
      roundness: null,
      groupIds: [grp1],
    });
    const r1Text = API.createElement({
      type: "text",
      id: "md133b-g1-r1-text",
      x: 10,
      y: 10,
      width: 80,
      height: 60,
      text: "One\nTwo\nThree\nFour\nFive\nSix",
      fontSize: 20,
      containerId: r1.id,
      groupIds: [grp1],
    });
    const r2 = API.createElement({
      type: "rectangle",
      id: "md133b-g1-r2",
      x: 0,
      y: 520,
      width: 100,
      height: 80,
      strokeWidth: 2,
      roundness: null,
      groupIds: [grp1],
    });
    const textArrow = API.createElement({
      type: "arrow",
      id: "md133b-g1-arrow",
      x: 50,
      y: 86,
      width: 0,
      height: 428,
      roundness: null,
      groupIds: [grp1],
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 428)],
    }) as NonDeleted<ExcalidrawArrowElement>;

    API.setElements([r1, r1Text, r2, textArrow]);
    act(() => {
      h.scene.mutateElement(h.scene.getNonDeletedElement(r1.id)!, {
        boundElements: [{ type: "text", id: r1Text.id }],
      });
      const liveArrow = h.scene.getNonDeletedElement(
        textArrow.id,
      ) as NonDeleted<ExcalidrawArrowElement>;
      bindBindingElementToFixedPoint(
        liveArrow,
        h.scene.getNonDeletedElement(
          r1.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "start",
        [0.5, 0.5],
        h.scene,
      );
      bindBindingElementToFixedPoint(
        liveArrow,
        h.scene.getNonDeletedElement(
          r2.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "end",
        [0.5, 0.5],
        h.scene,
      );
      updateBoundArrow(liveArrow, h.scene, h.scene.getNonDeletedElementsMap());
    });

    const g1Members = [
      h.scene.getNonDeletedElement(r1.id)!,
      h.scene.getNonDeletedElement(r1Text.id)!,
      h.scene.getNonDeletedElement(r2.id)!,
      h.scene.getNonDeletedElement(textArrow.id)!,
    ];
    const [g1x1, , g1x2] = getCommonBounds(g1Members);
    const targetG1Width = Math.round((g1x2 - g1x1) * 2);

    API.setSelectedElements(g1Members);
    API.setAppState({ selectedGroupIds: { [grp1]: true } });

    const widthInputG1 = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(widthInputG1).toBeDefined();
    UI.updateInput(widthInputG1, String(targetG1Width));

    const mapAfterG1 = h.scene.getNonDeletedElementsMap();
    const r1After = mapAfterG1.get(
      r1.id,
    )! as NonDeleted<ExcalidrawBindableElement>;
    const r2After = mapAfterG1.get(
      r2.id,
    )! as NonDeleted<ExcalidrawBindableElement>;
    const textArrowAfter = mapAfterG1.get(
      textArrow.id,
    )! as NonDeleted<ExcalidrawArrowElement>;

    // Pass 1a handleBindTextResize expanded r1 well past raw 80 * 2 = 160
    expect(r1After.height).toBeGreaterThan(250);
    expect(textArrowAfter.startBinding?.elementId).toBe(r1.id);
    expect(textArrowAfter.endBinding?.elementId).toBe(r2.id);

    const textArrowStart = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      textArrowAfter,
      0,
      mapAfterG1,
    );
    const textArrowEnd = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      textArrowAfter,
      -1,
      mapAfterG1,
    );
    // Arrow start must snap outside r1's text-expanded bottom outline (not pierce inside at y=172)
    expect(textArrowStart[1]).toBeGreaterThan(r1After.y + r1After.height);
    expect(textArrowStart[1]).toBeCloseTo(
      r1After.y + r1After.height + getBindingGap(r1After),
      1,
    );
    expect(distanceToElement(r1After, mapAfterG1, textArrowStart)).toBeCloseTo(
      getBindingGap(r1After),
      1,
    );
    expect(distanceToElement(r2After, mapAfterG1, textArrowEnd)).toBeCloseTo(
      getBindingGap(r2After),
      1,
    );

    // Sub-case G2: Sticky note clamps to STICKY_NOTE_MIN_SIZE when scaling group down
    API.setSelectedElements([]);
    const grp2 = "md133b-grp-g2";
    const note = API.createElement({
      type: "stickynote",
      id: "md133b-g2-note",
      x: 0,
      y: 0,
      width: 200,
      height: 200,
      baseHeight: 200,
      groupIds: [grp2],
    });
    const target = API.createElement({
      type: "rectangle",
      id: "md133b-g2-target",
      x: 0,
      y: 600,
      width: 200,
      height: 100,
      strokeWidth: 2,
      roundness: null,
      groupIds: [grp2],
    });
    const noteArrow = API.createElement({
      type: "arrow",
      id: "md133b-g2-arrow",
      x: 100,
      y: 206,
      width: 0,
      height: 388,
      roundness: null,
      groupIds: [grp2],
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 388)],
    }) as NonDeleted<ExcalidrawArrowElement>;

    API.setElements([note, target, noteArrow]);
    act(() => {
      const liveNoteArrow = h.scene.getNonDeletedElement(
        noteArrow.id,
      ) as NonDeleted<ExcalidrawArrowElement>;
      bindBindingElementToFixedPoint(
        liveNoteArrow,
        h.scene.getNonDeletedElement(
          note.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "start",
        [0.5, 0.5],
        h.scene,
      );
      bindBindingElementToFixedPoint(
        liveNoteArrow,
        h.scene.getNonDeletedElement(
          target.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "end",
        [0.5, 0.5],
        h.scene,
      );
      updateBoundArrow(
        liveNoteArrow,
        h.scene,
        h.scene.getNonDeletedElementsMap(),
      );
    });

    const g2Members = [
      h.scene.getNonDeletedElement(note.id)!,
      h.scene.getNonDeletedElement(target.id)!,
      h.scene.getNonDeletedElement(noteArrow.id)!,
    ];
    API.setSelectedElements(g2Members);
    API.setAppState({ selectedGroupIds: { [grp2]: true } });

    const widthInputG2 = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(widthInputG2).toBeDefined();
    // Scale 0.25x (200 -> 50): raw note would be 50x50, clamped to STICKY_NOTE_MIN_SIZE (75x75)
    UI.updateInput(widthInputG2, "50");

    const mapAfterG2 = h.scene.getNonDeletedElementsMap();
    const noteAfter = mapAfterG2.get(
      note.id,
    )! as NonDeleted<ExcalidrawBindableElement>;
    const targetAfter = mapAfterG2.get(
      target.id,
    )! as NonDeleted<ExcalidrawBindableElement>;
    const noteArrowAfter = mapAfterG2.get(
      noteArrow.id,
    )! as NonDeleted<ExcalidrawArrowElement>;

    expect(noteAfter.height).toBeGreaterThanOrEqual(STICKY_NOTE_MIN_SIZE);
    expect(noteArrowAfter.startBinding?.elementId).toBe(note.id);
    expect(noteArrowAfter.endBinding?.elementId).toBe(target.id);

    const noteArrowStart = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      noteArrowAfter,
      0,
      mapAfterG2,
    );
    const noteArrowEnd = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      noteArrowAfter,
      -1,
      mapAfterG2,
    );
    // Arrow start must snap outside the min-size-clamped sticky note (not pierce inside at y ~51.5)
    expect(noteArrowStart[1]).toBeGreaterThan(noteAfter.y + noteAfter.height);
    expect(
      distanceToElement(noteAfter, mapAfterG2, noteArrowStart),
    ).toBeCloseTo(getBindingGap(noteAfter), 1);
    expect(
      distanceToElement(targetAfter, mapAfterG2, noteArrowEnd),
    ).toBeCloseTo(getBindingGap(targetAfter), 1);
  });

  it("preserves grouped arrow bound-text position and dimensions when scale === 1 while a co-selected external target resizes in MultiDimension (#133c)", () => {
    const runOrder = (extFirst: boolean) => {
      API.setSelectedElements([]);
      const grp = "md133c-grp-a";
      const extRect = API.createElement({
        type: "rectangle",
        id: "md133c-a-ext",
        x: 0,
        y: 0,
        width: 100,
        height: 80,
        strokeWidth: 2,
        roundness: null,
      });
      const rect1 = API.createElement({
        type: "rectangle",
        id: "md133c-a-r1",
        x: 350,
        y: 0,
        width: 100,
        height: 80,
        strokeWidth: 2,
        roundness: null,
        groupIds: [grp],
      });
      const arrow1 = API.createElement({
        type: "arrow",
        id: "md133c-a-arrow",
        x: 106,
        y: 40,
        width: 238,
        height: 0,
        roundness: null,
        groupIds: [grp],
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(238, 0)],
        boundElements: [{ id: "md133c-a-lbl", type: "text" }],
      }) as NonDeleted<ExcalidrawArrowElement>;
      const lbl1 = API.createElement({
        type: "text",
        id: "md133c-a-lbl",
        x: 195,
        y: 28,
        width: 60,
        height: 24,
        fontSize: 16,
        text: "Connector Label Text",
        containerId: arrow1.id,
        groupIds: [grp],
      });

      const baseElements = extFirst
        ? [extRect, rect1, arrow1, lbl1]
        : [rect1, arrow1, lbl1, extRect];
      API.setElements(baseElements);

      act(() => {
        const liveExt = h.scene.getNonDeletedElement(
          extRect.id,
        ) as NonDeleted<ExcalidrawBindableElement>;
        const liveR1 = h.scene.getNonDeletedElement(
          rect1.id,
        ) as NonDeleted<ExcalidrawBindableElement>;
        const liveArrow = h.scene.getNonDeletedElement(
          arrow1.id,
        ) as NonDeleted<ExcalidrawArrowElement>;
        const liveLbl = h.scene.getNonDeletedElement(
          lbl1.id,
        ) as NonDeleted<ExcalidrawTextElementWithContainer>;

        bindBindingElementToFixedPoint(
          liveArrow,
          liveExt,
          "start",
          [0.5, 0.5],
          h.scene,
        );
        bindBindingElementToFixedPoint(
          liveArrow,
          liveR1,
          "end",
          [0.5, 0.5],
          h.scene,
        );
        updateBoundArrow(
          liveArrow,
          h.scene,
          h.scene.getNonDeletedElementsMap(),
        );
        const mapInit = h.scene.getNonDeletedElementsMap();
        h.scene.mutateElement(
          liveLbl,
          LinearElementEditor.getBoundTextElementPosition(
            liveArrow,
            liveLbl,
            mapInit,
          ),
        );
      });

      const liveExtBefore = h.scene.getNonDeletedElement(extRect.id)!;
      const liveR1Before = h.scene.getNonDeletedElement(rect1.id)!;
      const liveArrowBefore = h.scene.getNonDeletedElement(
        arrow1.id,
      ) as NonDeleted<ExcalidrawArrowElement>;
      const liveLblBefore = h.scene.getNonDeletedElement(
        lbl1.id,
      ) as NonDeleted<ExcalidrawTextElementWithContainer>;

      const [gx1, , gx2] = getCommonBounds([
        liveR1Before,
        liveArrowBefore,
        liveLblBefore,
      ]);
      const groupWidth = Math.round((gx2 - gx1) * 100) / 100;
      const lblXBefore = liveLblBefore.x;

      API.setSelectedElements(
        extFirst
          ? [liveExtBefore, liveR1Before, liveArrowBefore, liveLblBefore]
          : [liveR1Before, liveArrowBefore, liveLblBefore, liveExtBefore],
      );
      API.setAppState({ selectedGroupIds: { [grp]: true } });

      const widthInput = UI.queryStatsProperty("W")?.querySelector(
        ".drag-input",
      ) as HTMLInputElement;
      expect(widthInput).toBeDefined();
      expect(widthInput.value).toBe("Mixed");
      // Resize W to exact groupWidth -> extRect widens (100 -> ~344), moving arrow1's midpoint right,
      // while group has scale === 1
      UI.updateInput(widthInput, String(groupWidth));

      const mapAfter = h.scene.getNonDeletedElementsMap();
      const extAfter = mapAfter.get(extRect.id)!;
      const arrowAfter = mapAfter.get(
        arrow1.id,
      ) as NonDeleted<ExcalidrawArrowElement>;
      const lblAfter = mapAfter.get(
        lbl1.id,
      ) as NonDeleted<ExcalidrawTextElementWithContainer>;

      expect(extAfter.width).toBeCloseTo(groupWidth, 0);
      expect(arrowAfter.startBinding?.elementId).toBe(extRect.id);
      expect(arrowAfter.endBinding?.elementId).toBe(rect1.id);

      const expectedLblPos = LinearElementEditor.getBoundTextElementPosition(
        arrowAfter,
        lblAfter,
        mapAfter,
      );
      // Arrow midpoint shifted significantly right; lbl1 must match derived position (not stay at stale pre-resize x)
      expect(expectedLblPos.x - lblXBefore).toBeGreaterThan(40);
      expect(lblAfter.x).toBeCloseTo(expectedLblPos.x, 1);
      expect(lblAfter.y).toBeCloseTo(expectedLblPos.y, 1);

      return {
        arrowX: arrowAfter.x,
        lblX: lblAfter.x,
        lblY: lblAfter.y,
        lblWidth: lblAfter.width,
        lblHeight: lblAfter.height,
      };
    };

    const extFirstRes = runOrder(true);
    const groupFirstRes = runOrder(false);
    expect(groupFirstRes.arrowX).toBeCloseTo(extFirstRes.arrowX, 3);
    expect(groupFirstRes.lblX).toBeCloseTo(extFirstRes.lblX, 3);
    expect(groupFirstRes.lblY).toBeCloseTo(extFirstRes.lblY, 3);
    expect(groupFirstRes.lblWidth).toBeCloseTo(extFirstRes.lblWidth, 3);
    expect(groupFirstRes.lblHeight).toBeCloseTo(extFirstRes.lblHeight, 3);
  });

  it("scales and repositions grouped unbound arrow labels, bound arrow labels, and rectangle bound text via MultiDimension with scrub-back and atomic Undo (#133c)", () => {
    const grp = "md133c-grp-b";
    const rect1 = API.createElement({
      type: "rectangle",
      id: "md133c-b-r1",
      x: 0,
      y: 0,
      width: 100,
      height: 80,
      strokeWidth: 2,
      roundness: null,
      groupIds: [grp],
      boundElements: [{ id: "md133c-b-r1-lbl", type: "text" }],
    });
    const rect1Lbl = API.createElement({
      type: "text",
      id: "md133c-b-r1-lbl",
      x: 10,
      y: 10,
      width: 80,
      height: 60,
      fontSize: 16,
      text: "One\nTwo\nThree\nFour",
      containerId: rect1.id,
      groupIds: [grp],
    });
    const rect2 = API.createElement({
      type: "rectangle",
      id: "md133c-b-r2",
      x: 300,
      y: 0,
      width: 100,
      height: 80,
      strokeWidth: 2,
      roundness: null,
      groupIds: [grp],
    });
    const boundArrow = API.createElement({
      type: "arrow",
      id: "md133c-b-bound-arrow",
      x: 106,
      y: 40,
      width: 188,
      height: 0,
      roundness: null,
      groupIds: [grp],
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(188, 0)],
      boundElements: [{ id: "md133c-b-bound-lbl", type: "text" }],
    }) as NonDeleted<ExcalidrawArrowElement>;
    const boundArrowLbl = API.createElement({
      type: "text",
      id: "md133c-b-bound-lbl",
      x: 180,
      y: 30,
      width: 40,
      height: 20,
      fontSize: 14,
      text: "Bound",
      containerId: boundArrow.id,
      groupIds: [grp],
    });
    const unboundArrow = API.createElement({
      type: "arrow",
      id: "md133c-b-unbound-arrow",
      x: 40,
      y: 200,
      width: 240,
      height: 0,
      roundness: null,
      groupIds: [grp],
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(240, 0)],
      boundElements: [{ id: "md133c-b-unbound-lbl", type: "text" }],
    }) as NonDeleted<ExcalidrawArrowElement>;
    const unboundArrowLbl = API.createElement({
      type: "text",
      id: "md133c-b-unbound-lbl",
      x: 130,
      y: 190,
      width: 60,
      height: 20,
      fontSize: 12,
      text: "Unbound",
      containerId: unboundArrow.id,
      groupIds: [grp],
    });

    // Place every bound text element AFTER its container/arrow in z-order (real scene order)
    API.setElements([
      rect1,
      rect1Lbl,
      rect2,
      boundArrow,
      boundArrowLbl,
      unboundArrow,
      unboundArrowLbl,
    ]);
    act(() => {
      const liveR1 = h.scene.getNonDeletedElement(
        rect1.id,
      ) as NonDeleted<ExcalidrawBindableElement>;
      const liveR2 = h.scene.getNonDeletedElement(
        rect2.id,
      ) as NonDeleted<ExcalidrawBindableElement>;
      const liveBound = h.scene.getNonDeletedElement(
        boundArrow.id,
      ) as NonDeleted<ExcalidrawArrowElement>;
      const liveUnbound = h.scene.getNonDeletedElement(
        unboundArrow.id,
      ) as NonDeleted<ExcalidrawArrowElement>;
      bindBindingElementToFixedPoint(
        liveBound,
        liveR1,
        "start",
        [0.5, 0.5],
        h.scene,
      );
      bindBindingElementToFixedPoint(
        liveBound,
        liveR2,
        "end",
        [0.5, 0.5],
        h.scene,
      );
      updateBoundArrow(liveBound, h.scene, h.scene.getNonDeletedElementsMap());
      redrawTextBoundingBox(
        h.scene.getNonDeletedElement(
          rect1Lbl.id,
        ) as NonDeleted<ExcalidrawTextElementWithContainer>,
        liveR1,
        h.scene,
      );
      redrawTextBoundingBox(
        h.scene.getNonDeletedElement(
          boundArrowLbl.id,
        ) as NonDeleted<ExcalidrawTextElementWithContainer>,
        liveBound,
        h.scene,
      );
      redrawTextBoundingBox(
        h.scene.getNonDeletedElement(
          unboundArrowLbl.id,
        ) as NonDeleted<ExcalidrawTextElementWithContainer>,
        liveUnbound,
        h.scene,
      );
      const mapInit = h.scene.getNonDeletedElementsMap();
      h.scene.mutateElement(
        h.scene.getNonDeletedElement(rect1Lbl.id)!,
        computeBoundTextPosition(
          liveR1,
          h.scene.getNonDeletedElement(
            rect1Lbl.id,
          ) as NonDeleted<ExcalidrawTextElementWithContainer>,
          mapInit,
        ),
      );
      h.scene.mutateElement(
        h.scene.getNonDeletedElement(boundArrowLbl.id)!,
        LinearElementEditor.getBoundTextElementPosition(
          liveBound,
          h.scene.getNonDeletedElement(
            boundArrowLbl.id,
          ) as NonDeleted<ExcalidrawTextElementWithContainer>,
          mapInit,
        ),
      );
      h.scene.mutateElement(
        h.scene.getNonDeletedElement(unboundArrowLbl.id)!,
        LinearElementEditor.getBoundTextElementPosition(
          liveUnbound,
          h.scene.getNonDeletedElement(
            unboundArrowLbl.id,
          ) as NonDeleted<ExcalidrawTextElementWithContainer>,
          mapInit,
        ),
      );
    });

    // Commit bound baseline to store snapshot so Undo restores cleanly
    const boundSnapshot = h.scene
      .getNonDeletedElements()
      .map((el) => ({ ...el }));
    API.setElements([]);
    API.updateScene({
      elements: boundSnapshot,
      captureUpdate: CaptureUpdateAction.NEVER,
    });

    const mapBefore = h.scene.getNonDeletedElementsMap();
    const origRectLbl = mapBefore.get(
      rect1Lbl.id,
    ) as NonDeleted<ExcalidrawTextElementWithContainer>;
    const origBoundLbl = mapBefore.get(
      boundArrowLbl.id,
    ) as NonDeleted<ExcalidrawTextElementWithContainer>;
    const origUnboundLbl = mapBefore.get(
      unboundArrowLbl.id,
    ) as NonDeleted<ExcalidrawTextElementWithContainer>;

    const snapshotOrig = {
      rectLbl: {
        x: origRectLbl.x,
        y: origRectLbl.y,
        fontSize: origRectLbl.fontSize,
      },
      boundLbl: {
        x: origBoundLbl.x,
        y: origBoundLbl.y,
        fontSize: origBoundLbl.fontSize,
      },
      unboundLbl: {
        x: origUnboundLbl.x,
        y: origUnboundLbl.y,
        fontSize: origUnboundLbl.fontSize,
      },
    };

    const groupMembers = [
      mapBefore.get(rect1.id)!,
      origRectLbl,
      mapBefore.get(rect2.id)!,
      mapBefore.get(boundArrow.id)!,
      origBoundLbl,
      mapBefore.get(unboundArrow.id)!,
      origUnboundLbl,
    ];
    const [gx1, , gx2] = getCommonBounds(groupMembers);
    const scale = 2;
    const targetWidth = Math.round((gx2 - gx1) * scale);

    API.setSelectedElements(groupMembers);
    API.setAppState({ selectedGroupIds: { [grp]: true } });

    const widthInput = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(widthInput).toBeDefined();
    UI.updateInput(widthInput, String(targetWidth));

    const mapAfter = h.scene.getNonDeletedElementsMap();
    const r1After = mapAfter.get(rect1.id)!;
    const rectLblAfter = mapAfter.get(
      rect1Lbl.id,
    ) as NonDeleted<ExcalidrawTextElementWithContainer>;
    const boundArrowAfter = mapAfter.get(
      boundArrow.id,
    ) as NonDeleted<ExcalidrawArrowElement>;
    const boundLblAfter = mapAfter.get(
      boundArrowLbl.id,
    ) as NonDeleted<ExcalidrawTextElementWithContainer>;
    const unboundArrowAfter = mapAfter.get(
      unboundArrow.id,
    ) as NonDeleted<ExcalidrawArrowElement>;
    const unboundLblAfter = mapAfter.get(
      unboundArrowLbl.id,
    ) as NonDeleted<ExcalidrawTextElementWithContainer>;

    // All 3 labels scaled fontSize 2x
    expect(rectLblAfter.fontSize).toBeCloseTo(
      snapshotOrig.rectLbl.fontSize * scale,
      1,
    );
    expect(boundLblAfter.fontSize).toBeCloseTo(
      snapshotOrig.boundLbl.fontSize * scale,
      1,
    );
    expect(unboundLblAfter.fontSize).toBeCloseTo(
      snapshotOrig.unboundLbl.fontSize * scale,
      1,
    );

    // Rectangle bound text matches computeBoundTextPosition (not overwritten by Pass 1a raw scale)
    const expectedRectLblPos = computeBoundTextPosition(
      r1After,
      rectLblAfter,
      mapAfter,
    );
    expect(rectLblAfter.x).toBeCloseTo(expectedRectLblPos.x, 1);
    expect(rectLblAfter.y).toBeCloseTo(expectedRectLblPos.y, 1);

    // Bound arrow label matches LinearElementEditor.getBoundTextElementPosition on post-snap arrow
    const expectedBoundLblPos = LinearElementEditor.getBoundTextElementPosition(
      boundArrowAfter,
      boundLblAfter,
      mapAfter,
    );
    expect(boundLblAfter.x).toBeCloseTo(expectedBoundLblPos.x, 1);
    expect(boundLblAfter.y).toBeCloseTo(expectedBoundLblPos.y, 1);

    // Unbound arrow label matches LinearElementEditor.getBoundTextElementPosition on scaled arrow
    const expectedUnboundLblPos =
      LinearElementEditor.getBoundTextElementPosition(
        unboundArrowAfter,
        unboundLblAfter,
        mapAfter,
      );
    expect(unboundLblAfter.x).toBeCloseTo(expectedUnboundLblPos.x, 1);
    expect(unboundLblAfter.y).toBeCloseTo(expectedUnboundLblPos.y, 1);

    // Single atomic Undo restores all 3 labels' fontSize and positions cleanly
    Keyboard.undo();
    const mapUndo = h.scene.getNonDeletedElementsMap();
    const rectLblUndo = mapUndo.get(
      rect1Lbl.id,
    ) as NonDeleted<ExcalidrawTextElementWithContainer>;
    const boundLblUndo = mapUndo.get(
      boundArrowLbl.id,
    ) as NonDeleted<ExcalidrawTextElementWithContainer>;
    const unboundLblUndo = mapUndo.get(
      unboundArrowLbl.id,
    ) as NonDeleted<ExcalidrawTextElementWithContainer>;

    expect(rectLblUndo.fontSize).toBeCloseTo(snapshotOrig.rectLbl.fontSize, 1);
    expect(rectLblUndo.x).toBeCloseTo(snapshotOrig.rectLbl.x, 1);
    expect(rectLblUndo.y).toBeCloseTo(snapshotOrig.rectLbl.y, 1);
    expect(boundLblUndo.fontSize).toBeCloseTo(
      snapshotOrig.boundLbl.fontSize,
      1,
    );
    expect(boundLblUndo.x).toBeCloseTo(snapshotOrig.boundLbl.x, 1);
    expect(boundLblUndo.y).toBeCloseTo(snapshotOrig.boundLbl.y, 1);
    expect(unboundLblUndo.fontSize).toBeCloseTo(
      snapshotOrig.unboundLbl.fontSize,
      1,
    );
    expect(unboundLblUndo.x).toBeCloseTo(snapshotOrig.unboundLbl.x, 1);
    expect(unboundLblUndo.y).toBeCloseTo(snapshotOrig.unboundLbl.y, 1);

    // Drag-scrub W out (+120) and back to 0 -> all 3 labels scale out then return cleanly
    API.setSelectedElements([
      mapUndo.get(rect1.id)!,
      rectLblUndo,
      mapUndo.get(rect2.id)!,
      mapUndo.get(boundArrow.id)!,
      boundLblUndo,
      mapUndo.get(unboundArrow.id)!,
      unboundLblUndo,
    ]);
    API.setAppState({ selectedGroupIds: { [grp]: true } });

    const wLabel = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input-label",
    ) as HTMLElement;
    expect(wLabel).not.toBeNull();
    let midScrubUnboundFontSize = 0;
    act(() => {
      fireEvent.pointerDown(wLabel, { clientX: 0, clientY: 0, button: 0 });
      fireEvent.pointerMove(window, { clientX: 0, clientY: 0 });
      fireEvent.pointerMove(window, { clientX: 120, clientY: 0 });
      const midLbl = h.scene.getNonDeletedElement(
        unboundArrowLbl.id,
      ) as NonDeleted<ExcalidrawTextElementWithContainer>;
      midScrubUnboundFontSize = midLbl.fontSize;
      fireEvent.pointerMove(window, { clientX: 0, clientY: 0 });
      fireEvent.pointerUp(window);
    });
    expect(midScrubUnboundFontSize).toBeGreaterThan(
      snapshotOrig.unboundLbl.fontSize + 2,
    );

    const mapScrub = h.scene.getNonDeletedElementsMap();
    const r1Scrub = mapScrub.get(rect1.id)!;
    const rectLblScrub = mapScrub.get(
      rect1Lbl.id,
    ) as NonDeleted<ExcalidrawTextElementWithContainer>;
    const boundArrowScrub = mapScrub.get(
      boundArrow.id,
    ) as NonDeleted<ExcalidrawArrowElement>;
    const boundLblScrub = mapScrub.get(
      boundArrowLbl.id,
    ) as NonDeleted<ExcalidrawTextElementWithContainer>;
    const unboundArrowScrub = mapScrub.get(
      unboundArrow.id,
    ) as NonDeleted<ExcalidrawArrowElement>;
    const unboundLblScrub = mapScrub.get(
      unboundArrowLbl.id,
    ) as NonDeleted<ExcalidrawTextElementWithContainer>;

    expect(rectLblScrub.fontSize).toBeCloseTo(snapshotOrig.rectLbl.fontSize, 1);
    expect(boundLblScrub.fontSize).toBeCloseTo(
      snapshotOrig.boundLbl.fontSize,
      1,
    );
    expect(unboundLblScrub.fontSize).toBeCloseTo(
      snapshotOrig.unboundLbl.fontSize,
      1,
    );
    const expRectScrub = computeBoundTextPosition(
      r1Scrub,
      rectLblScrub,
      mapScrub,
    );
    expect(rectLblScrub.x).toBeCloseTo(expRectScrub.x, 1);
    expect(rectLblScrub.y).toBeCloseTo(expRectScrub.y, 1);
    const expBoundScrub = LinearElementEditor.getBoundTextElementPosition(
      boundArrowScrub,
      boundLblScrub,
      mapScrub,
    );
    expect(boundLblScrub.x).toBeCloseTo(expBoundScrub.x, 1);
    expect(boundLblScrub.y).toBeCloseTo(expBoundScrub.y, 1);
    const expUnboundScrub = LinearElementEditor.getBoundTextElementPosition(
      unboundArrowScrub,
      unboundLblScrub,
      mapScrub,
    );
    expect(unboundLblScrub.x).toBeCloseTo(expUnboundScrub.x, 1);
    expect(unboundLblScrub.y).toBeCloseTo(expUnboundScrub.y, 1);
  });
});

describe("zero-dimension NaN/Infinity guards and degenerate crop clamping (#99)", () => {
  const expectAllFiniteGeometry = (el: ExcalidrawElement) => {
    expect(Number.isFinite(el.x)).toBe(true);
    expect(Number.isFinite(el.y)).toBe(true);
    expect(Number.isFinite(el.width)).toBe(true);
    expect(Number.isFinite(el.height)).toBe(true);
    expect(el.width).toBeGreaterThanOrEqual(0);
    expect(el.height).toBeGreaterThanOrEqual(0);
    if (isLinearElement(el)) {
      for (const pt of el.points) {
        expect(Number.isFinite(pt[0])).toBe(true);
        expect(Number.isFinite(pt[1])).toBe(true);
      }
    }
    if (isImageElement(el) && el.crop) {
      expect(Number.isFinite(el.crop.x)).toBe(true);
      expect(Number.isFinite(el.crop.y)).toBe(true);
      expect(Number.isFinite(el.crop.width)).toBe(true);
      expect(Number.isFinite(el.crop.height)).toBe(true);
    }
  };

  const scrubStatsProperty = (label: string, deltaX: number) => {
    const labelEl = UI.queryStatsProperty(label)?.querySelector(
      ".drag-input-label",
    ) as HTMLElement | null;
    expect(labelEl).not.toBeNull();
    act(() => {
      fireEvent.pointerDown(labelEl!, { clientX: 0, clientY: 0, button: 0 });
      fireEvent.pointerMove(window, { clientX: 0, clientY: 0 });
      fireEvent.pointerMove(window, { clientX: deltaX, clientY: 0 });
      fireEvent.pointerUp(window);
    });
  };

  beforeEach(async () => {
    localStorage.clear();
    renderStaticScene.mockClear();
    reseed(7);
    setDateTimeForTests("201933152653");

    await render(<Excalidraw handleKeyboardGlobally={true} />);
    API.setElements([]);

    fireEvent.contextMenu(GlobalTestState.interactiveCanvas, {
      button: 2,
      clientX: 1,
      clientY: 1,
    });
    const contextMenu = UI.queryContextMenu();
    fireEvent.click(queryByTestId(contextMenu!, "stats")!);
    stats = UI.queryStats();
  });

  beforeAll(() => {
    mockBoundingClientRect();
  });

  afterAll(() => {
    restoreOriginalGetBoundingClientRect();
  });

  it("MultiDimension scales grouped horizontal/vertical lines cleanly without NaN/Infinity corruption", () => {
    // 1. Grouped horizontal lines (roughness: 0 -> exact initialWidth = 200, initialHeight = 0)
    const hLine1 = API.createElement({
      type: "line",
      id: "md99-h1",
      x: 0,
      y: 100,
      width: 80,
      height: 0,
      roughness: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(80, 0)],
      groupIds: ["md99-hgroup"],
    });
    const hLine2 = API.createElement({
      type: "line",
      id: "md99-h2",
      x: 120,
      y: 100,
      width: 80,
      height: 0,
      roughness: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(80, 0)],
      groupIds: ["md99-hgroup"],
    });

    API.setElements([hLine1, hLine2]);
    API.setSelectedElements([hLine1, hLine2]);
    API.setAppState({ selectedGroupIds: { "md99-hgroup": true } });

    const wInput = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    const hInput = UI.queryStatsProperty("H")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(wInput).not.toBeNull();
    expect(hInput).not.toBeNull();

    // Editing W on grouped horizontal lines must scale cleanly by 300/200 = 1.5 (NOT 0/0 = NaN!)
    UI.updateInput(wInput, "300");
    const liveH1 = h.scene.getNonDeletedElement(hLine1.id)!;
    const liveH2 = h.scene.getNonDeletedElement(hLine2.id)!;
    expectAllFiniteGeometry(liveH1);
    expectAllFiniteGeometry(liveH2);
    expect(liveH1.width).toBeCloseTo(120, 2);
    expect(liveH1.height).toBe(0);
    expect(liveH2.x).toBeCloseTo(180, 2);
    expect(liveH2.width).toBeCloseTo(120, 2);
    expect(liveH2.height).toBe(0);

    // Scrubbing W on grouped horizontal lines scales cleanly too
    scrubStatsProperty("W", 100);
    const liveH1Scrub = h.scene.getNonDeletedElement(hLine1.id)!;
    const liveH2Scrub = h.scene.getNonDeletedElement(hLine2.id)!;
    expectAllFiniteGeometry(liveH1Scrub);
    expectAllFiniteGeometry(liveH2Scrub);
    const [hx1, , hx2] = getCommonBounds([liveH1Scrub, liveH2Scrub]);
    expect(hx2 - hx1).toBeCloseTo(400, 1);

    // Editing & scrubbing H on 0-height group must be a safe no-op (zero NaN/Infinity)
    const h1BeforeH = { ...liveH1Scrub };
    const h2BeforeH = { ...liveH2Scrub };
    UI.updateInput(hInput, "50");
    scrubStatsProperty("H", 40);
    const liveH1AfterH = h.scene.getNonDeletedElement(hLine1.id)!;
    const liveH2AfterH = h.scene.getNonDeletedElement(hLine2.id)!;
    expectAllFiniteGeometry(liveH1AfterH);
    expectAllFiniteGeometry(liveH2AfterH);
    expect(liveH1AfterH.width).toBe(h1BeforeH.width);
    expect(liveH1AfterH.height).toBe(0);
    expect(liveH2AfterH.width).toBe(h2BeforeH.width);
    expect(liveH2AfterH.height).toBe(0);

    // 2. Grouped vertical lines (roughness: 0 -> exact initialWidth = 0, initialHeight = 100)
    const vLine1 = API.createElement({
      type: "line",
      id: "md99-v1",
      x: 100,
      y: 0,
      width: 0,
      height: 40,
      roughness: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 40)],
      groupIds: ["md99-vgroup"],
    });
    const vLine2 = API.createElement({
      type: "line",
      id: "md99-v2",
      x: 100,
      y: 60,
      width: 0,
      height: 40,
      roughness: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 40)],
      groupIds: ["md99-vgroup"],
    });
    API.setElements([vLine1, vLine2]);
    API.setSelectedElements([vLine1, vLine2]);
    API.setAppState({ selectedGroupIds: { "md99-vgroup": true } });

    const vwInput = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    const vhInput = UI.queryStatsProperty("H")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;

    // Editing & scrubbing W on 0-width vertical group must NOT produce Infinity/NaN!
    UI.updateInput(vwInput, "50");
    scrubStatsProperty("W", 40);
    const liveV1 = h.scene.getNonDeletedElement(vLine1.id)!;
    const liveV2 = h.scene.getNonDeletedElement(vLine2.id)!;
    expectAllFiniteGeometry(liveV1);
    expectAllFiniteGeometry(liveV2);
    expect(liveV1.width).toBe(0);
    expect(liveV1.height).toBe(40);
    expect(liveV2.width).toBe(0);
    expect(liveV2.height).toBe(40);

    // Editing H on vertical group scales cleanly by 200/100 = 2
    UI.updateInput(vhInput, "200");
    const liveV1AfterH = h.scene.getNonDeletedElement(vLine1.id)!;
    const liveV2AfterH = h.scene.getNonDeletedElement(vLine2.id)!;
    expectAllFiniteGeometry(liveV1AfterH);
    expectAllFiniteGeometry(liveV2AfterH);
    expect(liveV1AfterH.height).toBeCloseTo(80, 2);
    expect(liveV2AfterH.y).toBeCloseTo(120, 2);
    expect(liveV2AfterH.height).toBeCloseTo(80, 2);

    // 3. Positive control: normal 2D group still preserves aspect ratio on W edit
    const r1 = API.createElement({
      type: "rectangle",
      id: "md99-r1",
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      groupIds: ["md99-rgroup"],
    });
    const r2 = API.createElement({
      type: "rectangle",
      id: "md99-r2",
      x: 100,
      y: 0,
      width: 100,
      height: 100,
      groupIds: ["md99-rgroup"],
    });
    API.setElements([r1, r2]);
    API.setSelectedElements([r1, r2]);
    API.setAppState({ selectedGroupIds: { "md99-rgroup": true } });
    const rwInput = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    UI.updateInput(rwInput, "300");
    const [rx1, ry1, rx2, ry2] = getCommonBounds([
      h.scene.getNonDeletedElement(r1.id)!,
      h.scene.getNonDeletedElement(r2.id)!,
    ]);
    expect(rx2 - rx1).toBeCloseTo(300, 1);
    expect(ry2 - ry1).toBeCloseTo(150, 1);
  });

  it("Dimension guards zero-dimension aspect ratios on single images and horizontal/vertical lines", () => {
    // 1. Degenerate zero-height image (keepAspectRatio is automatically true for images!)
    const zeroHeightImg = API.createElement({
      type: "image",
      id: "dim99-zh-img",
      x: 20,
      y: 20,
      width: 100,
      height: 0,
      fileId: "dim99-f1" as FileId,
      status: "saved",
    });
    API.setElements([zeroHeightImg]);
    API.setSelectedElements([zeroHeightImg]);

    const hInput = UI.queryStatsProperty("H")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    UI.updateInput(hInput, "50");
    let liveImg = h.scene.getNonDeletedElement(zeroHeightImg.id)!;
    expectAllFiniteGeometry(liveImg);
    expect(liveImg.width).toBeGreaterThan(0);
    expect(liveImg.height).toBeGreaterThan(0);

    // Reset to height: 0 and test scrub on H as well
    API.updateElement(liveImg, { width: 100, height: 0 });
    scrubStatsProperty("H", 30);
    liveImg = h.scene.getNonDeletedElement(zeroHeightImg.id)!;
    expectAllFiniteGeometry(liveImg);

    // 2. Degenerate zero-width image (aspectRatio = 0 -> nextValue / 0 = Infinity!)
    const zeroWidthImg = API.createElement({
      type: "image",
      id: "dim99-zw-img",
      x: 20,
      y: 20,
      width: 0,
      height: 100,
      fileId: "dim99-f2" as FileId,
      status: "saved",
    });
    API.setElements([zeroWidthImg]);
    API.setSelectedElements([zeroWidthImg]);

    const wInput = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    UI.updateInput(wInput, "50");
    let liveZwImg = h.scene.getNonDeletedElement(zeroWidthImg.id)!;
    expectAllFiniteGeometry(liveZwImg);
    expect(liveZwImg.width).toBeGreaterThan(0);
    expect(liveZwImg.height).toBeGreaterThan(0);

    API.updateElement(liveZwImg, { width: 0, height: 100 });
    scrubStatsProperty("W", 30);
    liveZwImg = h.scene.getNonDeletedElement(zeroWidthImg.id)!;
    expectAllFiniteGeometry(liveZwImg);

    // 3. Single horizontal line (height = 0) & vertical line (width = 0)
    //    with both shouldKeepAspectRatio = false (UI) and shouldKeepAspectRatio = true (callback)
    const hLine = API.createElement({
      type: "line",
      id: "dim99-hline",
      x: 10,
      y: 50,
      width: 100,
      height: 0,
      roughness: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(100, 0)],
    });
    API.setElements([hLine]);
    API.setSelectedElements([hLine]);
    const hlW = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    UI.updateInput(hlW, "200");
    let liveHLine = h.scene.getNonDeletedElement(hLine.id)!;
    expectAllFiniteGeometry(liveHLine);
    expect(liveHLine.width).toBeCloseTo(200, 2);
    expect(liveHLine.height).toBe(0);

    // Direct handleDimensionChange with shouldKeepAspectRatio = true on horizontal line (height = 0)
    for (const callOpts of [
      { nextValue: 50, accumulatedChange: 0 },
      { nextValue: 0, accumulatedChange: 0 },
      { nextValue: undefined, accumulatedChange: 30 },
    ]) {
      API.updateElement(liveHLine, { width: 100, height: 0 });
      const origHLine = { ...h.scene.getNonDeletedElement(hLine.id)! };
      act(() => {
        handleDimensionChange({
          accumulatedChange: callOpts.accumulatedChange,
          instantChange: callOpts.accumulatedChange,
          originalElements: [origHLine],
          originalElementsMap: new Map([[origHLine.id, origHLine]]),
          shouldKeepAspectRatio: true,
          shouldChangeByStepSize: false,
          nextValue: callOpts.nextValue,
          property: "height",
          originalAppState: h.state,
          scene: h.scene,
          setInputValue: vi.fn(),
          app: h.app,
          setAppState: h.app.setAppState,
        });
      });
      liveHLine = h.scene.getNonDeletedElement(hLine.id)!;
      expectAllFiniteGeometry(liveHLine);
    }

    // Direct handleDimensionChange with shouldKeepAspectRatio = true on vertical line (width = 0)
    const vLine = API.createElement({
      type: "line",
      id: "dim99-vline",
      x: 50,
      y: 10,
      width: 0,
      height: 100,
      roughness: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 100)],
    });
    API.setElements([vLine]);
    API.setSelectedElements([vLine]);
    for (const callOpts of [
      { nextValue: 50, accumulatedChange: 0 },
      { nextValue: 0, accumulatedChange: 0 },
      { nextValue: undefined, accumulatedChange: 30 },
    ]) {
      const currVLine = h.scene.getNonDeletedElement(vLine.id)!;
      API.updateElement(currVLine, { width: 0, height: 100 });
      const origVLine = { ...h.scene.getNonDeletedElement(vLine.id)! };
      act(() => {
        handleDimensionChange({
          accumulatedChange: callOpts.accumulatedChange,
          instantChange: callOpts.accumulatedChange,
          originalElements: [origVLine],
          originalElementsMap: new Map([[origVLine.id, origVLine]]),
          shouldKeepAspectRatio: true,
          shouldChangeByStepSize: false,
          nextValue: callOpts.nextValue,
          property: "width",
          originalAppState: h.state,
          scene: h.scene,
          setInputValue: vi.fn(),
          app: h.app,
          setAppState: h.app.setAppState,
        });
      });
      expectAllFiniteGeometry(h.scene.getNonDeletedElement(vLine.id)!);
    }

    // 4. Positive control: normal 2D image still preserves aspect ratio
    const normalImg = API.createElement({
      type: "image",
      id: "dim99-norm-img",
      x: 20,
      y: 20,
      width: 200,
      height: 100,
      fileId: "dim99-f3" as FileId,
      status: "saved",
    });
    API.setElements([normalImg]);
    API.setSelectedElements([normalImg]);
    const normW = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    UI.updateInput(normW, "400");
    const liveNorm = h.scene.getNonDeletedElement(normalImg.id)!;
    expect(liveNorm.width).toBe(400);
    expect(liveNorm.height).toBe(200);
  });

  it("Dimension and Position guard degenerate crops and inverted crop clamps without NaN/Infinity or negative sizes", () => {
    // 1. Degenerate zero-dimension & zero-crop images in crop mode
    const degenerateCases: readonly {
      id: string;
      width: number;
      height: number;
      crop: ImageCrop;
    }[] = [
      {
        id: "crop99-zw",
        width: 0,
        height: 80,
        crop: {
          x: 10,
          y: 10,
          width: 100,
          height: 80,
          naturalWidth: 200,
          naturalHeight: 160,
        },
      },
      {
        id: "crop99-zh",
        width: 100,
        height: 0,
        crop: {
          x: 10,
          y: 10,
          width: 100,
          height: 80,
          naturalWidth: 200,
          naturalHeight: 160,
        },
      },
      {
        id: "crop99-zcw",
        width: 100,
        height: 80,
        crop: {
          x: 10,
          y: 10,
          width: 0,
          height: 80,
          naturalWidth: 200,
          naturalHeight: 160,
        },
      },
      {
        id: "crop99-znw",
        width: 100,
        height: 80,
        crop: {
          x: 10,
          y: 10,
          width: 100,
          height: 80,
          naturalWidth: 0,
          naturalHeight: 160,
        },
      },
    ];

    for (const testCase of degenerateCases) {
      const img: NonDeleted<ExcalidrawImageElement> = {
        ...API.createElement({
          type: "image",
          id: testCase.id,
          x: 20,
          y: 20,
          width: testCase.width,
          height: testCase.height,
          fileId: `${testCase.id}-file` as FileId,
          status: "saved",
        }),
        crop: testCase.crop,
      };
      API.setElements([img]);
      API.setSelectedElements([img]);
      API.setAppState({ croppingElementId: img.id });

      for (const label of ["W", "H", "X", "Y"]) {
        const input = UI.queryStatsProperty(label)?.querySelector(
          ".drag-input",
        ) as HTMLInputElement;
        expect(input).not.toBeNull();
        expect(Number.isFinite(Number(input.value))).toBe(true);
        UI.updateInput(input, "42");
        scrubStatsProperty(label, 15);
        const live = h.scene.getNonDeletedElement(img.id)!;
        expectAllFiniteGeometry(live);
      }
    }

    // 2. Inverted clamp: out-of-bounds crop.x = 250 > naturalWidth = 200 must NEVER synthesize negative crop.width or element.width
    const oobCropImg: NonDeleted<ExcalidrawImageElement> = {
      ...API.createElement({
        type: "image",
        id: "crop99-oob",
        x: 20,
        y: 20,
        width: 100,
        height: 80,
        fileId: "crop99-oob-file" as FileId,
        status: "saved",
      }),
      crop: {
        x: 250,
        y: 0,
        width: 100,
        height: 80,
        naturalWidth: 200,
        naturalHeight: 160,
      },
    };
    API.setElements([oobCropImg]);
    API.setSelectedElements([oobCropImg]);
    API.setAppState({ croppingElementId: oobCropImg.id });

    const oobW = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    UI.updateInput(oobW, "60");
    let liveOob = h.scene.getNonDeletedElement(oobCropImg.id);
    if (!liveOob || !isImageElement(liveOob) || !liveOob.crop) {
      throw new Error("Expected cropped image");
    }
    expectAllFiniteGeometry(liveOob);
    expect(liveOob.width).toBeGreaterThan(0);
    expect(liveOob.crop.width).toBeGreaterThan(0);

    scrubStatsProperty("W", 20);
    liveOob = h.scene.getNonDeletedElement(oobCropImg.id);
    if (!liveOob || !isImageElement(liveOob) || !liveOob.crop) {
      throw new Error("Expected cropped image");
    }
    expectAllFiniteGeometry(liveOob);
    expect(liveOob.width).toBeGreaterThan(0);
    expect(liveOob.crop.width).toBeGreaterThan(0);

    // 3. Inverted clamp in Position: crop.width = 250 > naturalWidth = 200 must NEVER clamp crop.x to -50
    const oversizeCropImg: NonDeleted<ExcalidrawImageElement> = {
      ...API.createElement({
        type: "image",
        id: "crop99-oversize",
        x: 20,
        y: 20,
        width: 100,
        height: 80,
        fileId: "crop99-oversize-file" as FileId,
        status: "saved",
      }),
      crop: {
        x: 0,
        y: 0,
        width: 250,
        height: 80,
        naturalWidth: 200,
        naturalHeight: 160,
      },
    };
    API.setElements([oversizeCropImg]);
    API.setSelectedElements([oversizeCropImg]);
    API.setAppState({ croppingElementId: oversizeCropImg.id });

    const overX = UI.queryStatsProperty("X")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    UI.updateInput(overX, "25");
    scrubStatsProperty("X", 20);
    const liveOver = h.scene.getNonDeletedElement(oversizeCropImg.id);
    if (!liveOver || !isImageElement(liveOver) || !liveOver.crop) {
      throw new Error("Expected cropped image");
    }
    expectAllFiniteGeometry(liveOver);
    expect(liveOver.crop.x).toBeGreaterThanOrEqual(0);

    // 4. Already-cropped image smaller than MINIMAL_CROP_SIZE (width = 5 < 10)
    const tinyCroppedImg: NonDeleted<ExcalidrawImageElement> = {
      ...API.createElement({
        type: "image",
        id: "crop99-tiny",
        x: 20,
        y: 20,
        width: 5,
        height: 5,
        fileId: "crop99-tiny-file" as FileId,
        status: "saved",
      }),
      crop: {
        x: 45,
        y: 45,
        width: 5,
        height: 5,
        naturalWidth: 50,
        naturalHeight: 50,
      },
    };
    API.setElements([tinyCroppedImg]);
    API.setSelectedElements([tinyCroppedImg]);
    API.setAppState({ croppingElementId: tinyCroppedImg.id });

    const tinyW = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    UI.updateInput(tinyW, "20");
    scrubStatsProperty("W", -10);
    const liveTiny = h.scene.getNonDeletedElement(tinyCroppedImg.id);
    if (!liveTiny || !isImageElement(liveTiny) || !liveTiny.crop) {
      throw new Error("Expected tiny cropped image");
    }
    expectAllFiniteGeometry(liveTiny);
    expect(liveTiny.width).toBeGreaterThan(0);
    expect(liveTiny.crop.width).toBeGreaterThan(0);
    expect(liveTiny.crop.width).toBeLessThanOrEqual(5);

    // 5. Positive control: normal valid cropped image resizes & repositions accurately
    const validCropImg: NonDeleted<ExcalidrawImageElement> = {
      ...API.createElement({
        type: "image",
        id: "crop99-valid",
        x: 20,
        y: 20,
        width: 100,
        height: 80,
        fileId: "crop99-valid-file" as FileId,
        status: "saved",
      }),
      crop: {
        x: 20,
        y: 20,
        width: 100,
        height: 80,
        naturalWidth: 200,
        naturalHeight: 160,
      },
    };
    API.setElements([validCropImg]);
    API.setSelectedElements([validCropImg]);
    API.setAppState({ croppingElementId: validCropImg.id });

    const validW = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    const validX = UI.queryStatsProperty("X")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    UI.updateInput(validW, "120");
    UI.updateInput(validX, "40");
    const liveValid = h.scene.getNonDeletedElement(validCropImg.id);
    if (!liveValid || !isImageElement(liveValid) || !liveValid.crop) {
      throw new Error("Expected valid cropped image");
    }
    expect(liveValid.width).toBeCloseTo(120, 2);
    expect(liveValid.crop.width).toBeCloseTo(120, 2);
    expect(liveValid.crop.x).toBeCloseTo(40, 2);
  });
});

describe("Stats panel viewModeEnabled & unmount-commit hardening (#103a)", () => {
  beforeAll(() => {
    mockBoundingClientRect();
  });

  afterAll(() => {
    restoreOriginalGetBoundingClientRect();
  });

  beforeEach(() => {
    localStorage.clear();
    renderStaticScene.mockClear();
    reseed(7);
    setDateTimeForTests("201933152653");
  });

  it("does not commit uncommitted draft edits on unmount when viewModeEnabled or interaction={false} activates", async () => {
    const { rerender } = await render(
      <Excalidraw handleKeyboardGlobally={true} gridModeEnabled={true} />,
    );

    const rect = API.createElement({
      type: "rectangle",
      id: "vm103a-rect",
      x: 20,
      y: 30,
      width: 100,
      height: 80,
      angle: 0 as Radians,
    });
    const text = API.createElement({
      type: "text",
      id: "vm103a-text",
      x: 200,
      y: 40,
      width: 120,
      height: 30,
      fontSize: 20,
      text: "hello",
    });
    API.setElements([rect, text]);
    API.setSelectedElements([rect]);
    API.setAppState({
      stats: { ...h.state.stats, open: true },
      gridModeEnabled: true,
      gridStep: 5,
    });

    // 1. Mid-edit draft in W -> toggle viewModeEnabled: true unmounts Stats without committing
    const rectBeforeW = h.scene.getNonDeletedElement(rect.id)!;
    const rectVersionBeforeW = rectBeforeW.version;
    const undoBeforeW = API.getUndoStack().length;

    const wInput = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(wInput).not.toBeNull();
    act(() => {
      fireEvent.focus(wInput);
      fireEvent.change(wInput, { target: { value: "555" } });
    });
    expect(wInput.value).toBe("555");

    API.setAppState({ viewModeEnabled: true });
    expect(UI.queryStats()).toBeNull();

    const rectAfterW = h.scene.getNonDeletedElement(rect.id)!;
    expect(rectAfterW.width).toBe(100);
    expect(rectAfterW.version).toBe(rectVersionBeforeW);
    expect(API.getUndoStack().length).toBe(undoBeforeW);

    // 2. Mid-edit draft in F (text fontSize) -> toggle viewModeEnabled: true does not commit
    API.setAppState({
      viewModeEnabled: false,
      stats: { ...h.state.stats, open: true },
    });
    API.setSelectedElements([text]);
    const textBeforeF = h.scene.getNonDeletedElement(
      text.id,
    ) as ExcalidrawTextElement;
    const textVersionBeforeF = textBeforeF.version;
    const undoBeforeF = API.getUndoStack().length;

    const fInput = UI.queryStatsProperty("F")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(fInput).not.toBeNull();
    act(() => {
      fireEvent.focus(fInput);
      fireEvent.change(fInput, { target: { value: "48" } });
    });

    API.setAppState({ viewModeEnabled: true });
    expect(UI.queryStats()).toBeNull();

    const textAfterF = h.scene.getNonDeletedElement(
      text.id,
    ) as ExcalidrawTextElement;
    expect(textAfterF.fontSize).toBe(20);
    expect(textAfterF.version).toBe(textVersionBeforeF);
    expect(API.getUndoStack().length).toBe(undoBeforeF);

    // 3. Mid-edit draft in Grid step -> toggle viewModeEnabled: true does not commit gridStep
    API.setAppState({
      viewModeEnabled: false,
      stats: { ...h.state.stats, open: true },
      gridModeEnabled: true,
      gridStep: 5,
    });
    const undoBeforeGrid = API.getUndoStack().length;
    const gridInput = UI.queryStats()?.querySelector(
      '.drag-input-container[data-testid="Grid step"] .drag-input',
    ) as HTMLInputElement;
    expect(gridInput).not.toBeNull();
    act(() => {
      fireEvent.focus(gridInput);
      fireEvent.change(gridInput, { target: { value: "9" } });
    });

    API.setAppState({ viewModeEnabled: true });
    expect(UI.queryStats()).toBeNull();
    expect(h.state.gridStep).toBe(5);
    expect(API.getUndoStack().length).toBe(undoBeforeGrid);

    // 4. Mid-edit draft in X -> switching interaction={false} does not commit
    API.setAppState({
      viewModeEnabled: false,
      stats: { ...h.state.stats, open: true },
    });
    API.setSelectedElements([rect]);
    const rectBeforeX = h.scene.getNonDeletedElement(rect.id)!;
    const rectVersionBeforeX = rectBeforeX.version;
    const undoBeforeX = API.getUndoStack().length;

    const xInput = UI.queryStatsProperty("X")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(xInput).not.toBeNull();
    act(() => {
      fireEvent.focus(xInput);
      fireEvent.change(xInput, { target: { value: "777" } });
    });

    rerender(
      <Excalidraw
        handleKeyboardGlobally={true}
        gridModeEnabled={true}
        interaction={false}
      />,
    );

    const rectAfterX = h.scene.getNonDeletedElement(rect.id)!;
    expect(rectAfterX.x).toBe(20);
    expect(rectAfterX.version).toBe(rectVersionBeforeX);
    expect(API.getUndoStack().length).toBe(undoBeforeX);
  });

  it("re-renders StatsInner on viewModeEnabled toggle and blocks all typing/Enter/blur/scrubbing across X/Y/W/H/A/F and Grid step", async () => {
    const text = API.createElement({
      type: "text",
      id: "vm103a-direct-text",
      x: 10,
      y: 20,
      width: 120,
      height: 40,
      angle: 0 as Radians,
      fontSize: 20,
      text: "readonly",
    });
    // Keep a stable selectedElements array reference so StatsInner's memo
    // comparator MUST depend on appState.viewModeEnabled to re-render.
    const stableSelectedElements: readonly NonDeletedExcalidrawElement[] = [
      text,
    ];
    let setOverrideViewMode: React.Dispatch<
      React.SetStateAction<boolean>
    > | null = null;

    const DirectStatsHost = () => {
      const app = useApp();
      const liveAppState = useExcalidrawAppState();
      const [overrideViewMode, _setOverrideViewMode] = React.useState(false);
      setOverrideViewMode = _setOverrideViewMode;

      return (
        <div data-testid="direct-stats-host">
          <StatsInner
            app={app}
            onClose={() => {}}
            renderCustomStats={undefined}
            selectedElements={stableSelectedElements}
            appState={{
              ...liveAppState,
              viewModeEnabled: overrideViewMode || liveAppState.viewModeEnabled,
            }}
            sceneNonce={1}
            gridModeEnabled={true}
          />
        </div>
      );
    };

    const { container } = await render(
      <Excalidraw handleKeyboardGlobally={true} gridModeEnabled={true}>
        <DirectStatsHost />
      </Excalidraw>,
    );

    API.setElements([text]);
    API.setAppState({ gridModeEnabled: true, gridStep: 5 });

    const ownerDocument = h.app.ownerDocument;
    const ownerWindow = h.app.ownerWindow;
    const hostRoot = queryByTestId(container, "direct-stats-host")!;
    expect(hostRoot).not.toBeNull();

    const getDirectProperty = (label: string) =>
      hostRoot.querySelector(
        `.drag-input-container[data-testid="${label}"]`,
      ) as HTMLElement;

    // 1. Start typing a draft & hover label in Edit Mode, then flip ONLY
    //    appState.viewModeEnabled on StatsInner (identical selectedElements & sceneNonce)
    const xContainer = getDirectProperty("X");
    const xLabel = xContainer.querySelector(".drag-input-label") as HTMLElement;
    const xInput = xContainer.querySelector(".drag-input") as HTMLInputElement;
    expect(xInput.disabled).toBe(false);

    act(() => {
      fireEvent.pointerEnter(xLabel);
      fireEvent.focus(xInput);
      fireEvent.change(xInput, { target: { value: "999" } });
    });
    expect(xLabel.style.cursor).toBe("ew-resize");
    expect(xInput.value).toBe("999");

    const textBefore = h.scene.getNonDeletedElement(
      text.id,
    ) as ExcalidrawTextElement;
    const initialVersion = textBefore.version;
    const undoBefore = API.getUndoStack().length;

    act(() => {
      setOverrideViewMode?.(true);
    });

    // StatsInner MUST have re-rendered: inputs disabled, container marked disabled,
    // uncommitted draft discarded, cursor cleared, zero mutations/Undo entries.
    const allLabels = ["X", "Y", "W", "H", "A", "F", "Grid step"] as const;
    for (const label of allLabels) {
      const propEl = getDirectProperty(label);
      expect(propEl).not.toBeNull();
      expect(propEl.classList.contains("disabled")).toBe(true);
      const inputEl = propEl.querySelector(".drag-input") as HTMLInputElement;
      expect(inputEl.disabled).toBe(true);
    }
    expect(xInput.value).toBe("10");
    expect(xLabel.style.cursor).toBe("");
    expect(h.scene.getNonDeletedElement(text.id)!.x).toBe(10);
    expect(h.scene.getNonDeletedElement(text.id)!.version).toBe(initialVersion);
    expect(API.getUndoStack().length).toBe(undoBefore);

    // 2. While viewModeEnabled is true, typing + Enter, blur, pointerEnter, and
    //    label pointer-scrubbing on EVERY property MUST NOT mutate or push Undo.
    for (const label of allLabels) {
      const propEl = getDirectProperty(label);
      const propLabel = propEl.querySelector(
        ".drag-input-label",
      ) as HTMLElement;
      const propInput = propEl.querySelector(".drag-input") as HTMLInputElement;

      act(() => {
        fireEvent.focus(propInput);
        fireEvent.change(propInput, { target: { value: "420" } });
        fireEvent.keyDown(propInput, { key: "Enter" });
        fireEvent.blur(propInput);
        fireEvent.pointerEnter(propLabel);
      });
      expect(propLabel.style.cursor).not.toBe("ew-resize");

      act(() => {
        fireEvent.pointerDown(propLabel, {
          button: 0,
          clientX: 100,
          clientY: 100,
        });
        ownerWindow.dispatchEvent(
          new ownerWindow.PointerEvent("pointermove", {
            bubbles: true,
            clientX: 100,
            clientY: 100,
          }),
        );
        ownerWindow.dispatchEvent(
          new ownerWindow.PointerEvent("pointermove", {
            bubbles: true,
            clientX: 180,
            clientY: 100,
          }),
        );
        ownerWindow.dispatchEvent(
          new ownerWindow.PointerEvent("pointerup", {
            bubbles: true,
            clientX: 180,
            clientY: 100,
          }),
        );
      });

      expect(
        ownerDocument.body.classList.contains("excalidraw-cursor-resize"),
      ).toBe(false);
      expect(h.app.isScrubbingStatsInput()).toBe(false);
    }

    const textAfter = h.scene.getNonDeletedElement(
      text.id,
    ) as ExcalidrawTextElement;
    expect(textAfter.x).toBe(10);
    expect(textAfter.y).toBe(20);
    expect(textAfter.width).toBe(120);
    expect(textAfter.height).toBe(40);
    expect(textAfter.angle).toBe(0);
    expect(textAfter.fontSize).toBe(20);
    expect(textAfter.version).toBe(initialVersion);
    expect(h.state.gridStep).toBe(5);
    expect(API.getUndoStack().length).toBe(undoBefore);

    // 3. Re-enabling Edit Mode restores full Stats editing cleanly
    act(() => {
      setOverrideViewMode?.(false);
    });
    expect(xInput.disabled).toBe(false);
    act(() => {
      fireEvent.focus(xInput);
      fireEvent.change(xInput, { target: { value: "55" } });
      fireEvent.keyDown(xInput, { key: "Enter" });
    });
    expect(h.scene.getNonDeletedElement(text.id)!.x).toBe(55);
  });

  it("aborts an active label scrub cleanly when viewModeEnabled flips to true mid-scrub", async () => {
    const rect = API.createElement({
      type: "rectangle",
      id: "vm103a-scrub-rect",
      x: 10,
      y: 10,
      width: 100,
      height: 80,
    });
    const frame = API.createElement({
      type: "frame",
      id: "vm103a-scrub-frame",
      x: 200,
      y: 10,
      width: 150,
      height: 150,
    });
    const childOutside = API.createElement({
      type: "rectangle",
      id: "vm103a-scrub-child",
      x: 220,
      y: 20,
      width: 40,
      height: 40,
      frameId: null,
    });

    let setTargetElement: React.Dispatch<
      React.SetStateAction<NonDeletedExcalidrawElement>
    > | null = null;
    let setOverrideViewMode: React.Dispatch<
      React.SetStateAction<boolean>
    > | null = null;

    const ScrubStatsHost = () => {
      const app = useApp();
      const liveAppState = useExcalidrawAppState();
      const [targetEl, _setTargetEl] =
        React.useState<NonDeletedExcalidrawElement>(rect);
      const [overrideViewMode, _setOverrideViewMode] = React.useState(false);
      setTargetElement = _setTargetEl;
      setOverrideViewMode = _setOverrideViewMode;

      return (
        <div data-testid="scrub-stats-host">
          <StatsInner
            app={app}
            onClose={() => {}}
            renderCustomStats={undefined}
            selectedElements={[targetEl]}
            appState={{
              ...liveAppState,
              viewModeEnabled: overrideViewMode || liveAppState.viewModeEnabled,
            }}
            sceneNonce={1}
            gridModeEnabled={false}
          />
        </div>
      );
    };

    const { container } = await render(
      <Excalidraw handleKeyboardGlobally={true}>
        <ScrubStatsHost />
      </Excalidraw>,
    );

    API.setElements([rect, frame, childOutside]);
    const ownerDocument = h.app.ownerDocument;
    const ownerWindow = h.app.ownerWindow;
    const hostRoot = queryByTestId(container, "scrub-stats-host")!;

    const getWLabel = () =>
      hostRoot.querySelector(
        '.drag-input-container[data-testid="W"] .drag-input-label',
      ) as HTMLElement;

    // 1. Mid-scrub (didScrub === false) when appState.viewModeEnabled toggles via re-render:
    //    must tear down cursor/listeners with zero mutation and zero Undo push.
    const rectVersionBefore = h.scene.getNonDeletedElement(rect.id)!.version;
    const undoBefore = API.getUndoStack().length;

    act(() => {
      fireEvent.pointerDown(getWLabel(), {
        button: 0,
        clientX: 100,
        clientY: 100,
      });
    });
    expect(
      ownerDocument.body.classList.contains("excalidraw-cursor-resize"),
    ).toBe(true);
    expect(h.app.isScrubbingStatsInput()).toBe(true);

    act(() => {
      setOverrideViewMode?.(true);
    });
    expect(
      ownerDocument.body.classList.contains("excalidraw-cursor-resize"),
    ).toBe(false);
    expect(h.app.isScrubbingStatsInput()).toBe(false);

    // Subsequent pointermove & pointerup in view mode must be completely ignored
    act(() => {
      ownerWindow.dispatchEvent(
        new ownerWindow.PointerEvent("pointermove", {
          bubbles: true,
          clientX: 100,
          clientY: 100,
        }),
      );
      ownerWindow.dispatchEvent(
        new ownerWindow.PointerEvent("pointermove", {
          bubbles: true,
          clientX: 200,
          clientY: 100,
        }),
      );
      ownerWindow.dispatchEvent(
        new ownerWindow.PointerEvent("pointerup", {
          bubbles: true,
          clientX: 200,
          clientY: 100,
        }),
      );
    });
    expect(h.scene.getNonDeletedElement(rect.id)!.width).toBe(100);
    expect(h.scene.getNonDeletedElement(rect.id)!.version).toBe(
      rectVersionBefore,
    );
    expect(API.getUndoStack().length).toBe(undoBefore);

    // 2. Synchronous mid-scrub abort BEFORE React effect flush (didScrub === false) on a Frame:
    //    even if pointermove / pointerup arrives right as viewModeEnabled turns true,
    //    neither dragInputCallback nor dragFinishedCallback (frame membership sync) may run.
    act(() => {
      setOverrideViewMode?.(false);
      setTargetElement?.(frame);
    });
    const childVersionBefore = h.scene.getNonDeletedElement(
      childOutside.id,
    )!.version;
    const frameVersionBefore = h.scene.getNonDeletedElement(frame.id)!.version;
    const undoBeforeFrame = API.getUndoStack().length;

    act(() => {
      fireEvent.pointerDown(getWLabel(), {
        button: 0,
        clientX: 100,
        clientY: 100,
      });
      // Establish lastPointer without mutating (instantChange = 0)
      ownerWindow.dispatchEvent(
        new ownerWindow.PointerEvent("pointermove", {
          bubbles: true,
          clientX: 100,
          clientY: 100,
        }),
      );
    });
    expect(h.app.isScrubbingStatsInput()).toBe(true);

    // Flip live app.isInteractionEnabled() before dispatching pointermove/pointerup
    // (simulates synchronous race before terminateActiveInteraction / passive effect runs)
    const interactionSpy = vi
      .spyOn(h.app, "isInteractionEnabled")
      .mockReturnValue(false);
    try {
      act(() => {
        ownerWindow.dispatchEvent(
          new ownerWindow.PointerEvent("pointermove", {
            bubbles: true,
            clientX: 180,
            clientY: 100,
          }),
        );
        ownerWindow.dispatchEvent(
          new ownerWindow.PointerEvent("pointerup", {
            bubbles: true,
            clientX: 180,
            clientY: 100,
          }),
        );
      });
    } finally {
      interactionSpy.mockRestore();
    }

    expect(
      ownerDocument.body.classList.contains("excalidraw-cursor-resize"),
    ).toBe(false);
    expect(h.app.isScrubbingStatsInput()).toBe(false);
    expect(h.scene.getNonDeletedElement(frame.id)!.width).toBe(150);
    expect(h.scene.getNonDeletedElement(frame.id)!.version).toBe(
      frameVersionBefore,
    );
    expect(h.scene.getNonDeletedElement(childOutside.id)!.frameId).toBeNull();
    expect(h.scene.getNonDeletedElement(childOutside.id)!.version).toBe(
      childVersionBefore,
    );
    expect(API.getUndoStack().length).toBe(undoBeforeFrame);

    // 3. Direct pointerup (no intervening pointermove) when editing becomes blocked
    //    must NOT invoke forceCommit / dragFinishedCallback (frame membership sync).
    act(() => {
      fireEvent.pointerDown(getWLabel(), {
        button: 0,
        clientX: 100,
        clientY: 100,
      });
    });
    expect(h.app.isScrubbingStatsInput()).toBe(true);

    const interactionSpyUp = vi
      .spyOn(h.app, "isInteractionEnabled")
      .mockReturnValue(false);
    try {
      act(() => {
        ownerWindow.dispatchEvent(
          new ownerWindow.PointerEvent("pointerup", {
            bubbles: true,
            clientX: 100,
            clientY: 100,
          }),
        );
      });
    } finally {
      interactionSpyUp.mockRestore();
    }

    expect(
      ownerDocument.body.classList.contains("excalidraw-cursor-resize"),
    ).toBe(false);
    expect(h.app.isScrubbingStatsInput()).toBe(false);
    expect(h.scene.getNonDeletedElement(frame.id)!.width).toBe(150);
    expect(h.scene.getNonDeletedElement(childOutside.id)!.frameId).toBeNull();
    expect(h.scene.getNonDeletedElement(childOutside.id)!.version).toBe(
      childVersionBefore,
    );
    expect(API.getUndoStack().length).toBe(undoBeforeFrame);
  });

  it("preserves Edit Mode typing + Enter, blur-commit, unmount-commit, label scrubbing, and CanvasGrid edits", async () => {
    await render(
      <Excalidraw handleKeyboardGlobally={true} gridModeEnabled={true} />,
    );

    const rect = API.createElement({
      type: "rectangle",
      id: "vm103a-edit-rect",
      x: 10,
      y: 20,
      width: 100,
      height: 80,
    });
    API.setElements([rect]);
    API.setSelectedElements([rect]);
    API.setAppState({
      stats: { ...h.state.stats, open: true },
      gridModeEnabled: true,
      gridStep: 5,
    });

    const ownerDocument = h.app.ownerDocument;
    const ownerWindow = h.app.ownerWindow;

    // 1. Typing + Enter on X
    const xInput = UI.queryStatsProperty("X")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    act(() => {
      fireEvent.focus(xInput);
      fireEvent.change(xInput, { target: { value: "45" } });
      fireEvent.keyDown(xInput, { key: "Enter" });
    });
    expect(h.scene.getNonDeletedElement(rect.id)!.x).toBe(45);

    // 2. Typing + blur on W
    const wInput = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    UI.updateInput(wInput, "140");
    expect(h.scene.getNonDeletedElement(rect.id)!.width).toBe(140);

    // 3. Unmount auto-commit in Edit Mode (typing Y without blur/Enter, then deselecting)
    const yInput = UI.queryStatsProperty("Y")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    act(() => {
      fireEvent.focus(yInput);
      fireEvent.change(yInput, { target: { value: "75" } });
    });
    API.setSelectedElements([]);
    expect(h.scene.getNonDeletedElement(rect.id)!.y).toBe(75);

    // 4. Label pointer-scrubbing on W in Edit Mode + Undo
    API.setSelectedElements([h.scene.getNonDeletedElement(rect.id)!]);
    const wLabel = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input-label",
    ) as HTMLElement;
    act(() => {
      fireEvent.pointerDown(wLabel, { button: 0, clientX: 100, clientY: 100 });
      ownerWindow.dispatchEvent(
        new ownerWindow.PointerEvent("pointermove", {
          bubbles: true,
          clientX: 100,
          clientY: 100,
        }),
      );
      ownerWindow.dispatchEvent(
        new ownerWindow.PointerEvent("pointermove", {
          bubbles: true,
          clientX: 130,
          clientY: 100,
        }),
      );
      ownerWindow.dispatchEvent(
        new ownerWindow.PointerEvent("pointerup", {
          bubbles: true,
          clientX: 130,
          clientY: 100,
        }),
      );
    });
    expect(
      ownerDocument.body.classList.contains("excalidraw-cursor-resize"),
    ).toBe(false);
    expect(h.app.isScrubbingStatsInput()).toBe(false);
    expect(h.scene.getNonDeletedElement(rect.id)!.width).toBe(170);

    Keyboard.undo();
    expect(h.scene.getNonDeletedElement(rect.id)!.width).toBe(140);

    // 5. CanvasGrid (Grid step) typing + Enter and label scrubbing in Edit Mode
    const gridContainer = UI.queryStats()?.querySelector(
      '.drag-input-container[data-testid="Grid step"]',
    ) as HTMLElement;
    expect(gridContainer).not.toBeNull();
    const gridInput = gridContainer.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    act(() => {
      fireEvent.focus(gridInput);
      fireEvent.change(gridInput, { target: { value: "8" } });
      fireEvent.keyDown(gridInput, { key: "Enter" });
    });
    expect(h.state.gridStep).toBe(8);

    const gridLabel = gridContainer.querySelector(
      ".drag-input-label",
    ) as HTMLElement;
    act(() => {
      fireEvent.pointerDown(gridLabel, {
        button: 0,
        clientX: 100,
        clientY: 100,
      });
      ownerWindow.dispatchEvent(
        new ownerWindow.PointerEvent("pointermove", {
          bubbles: true,
          clientX: 100,
          clientY: 100,
        }),
      );
      ownerWindow.dispatchEvent(
        new ownerWindow.PointerEvent("pointermove", {
          bubbles: true,
          clientX: 116,
          clientY: 100,
        }),
      );
      ownerWindow.dispatchEvent(
        new ownerWindow.PointerEvent("pointerup", {
          bubbles: true,
          clientX: 116,
          clientY: 100,
        }),
      );
    });
    expect(h.state.gridStep).toBe(10);
  });
});

describe("Stats panel effective-lock hardening (#103b)", () => {
  beforeAll(() => {
    mockBoundingClientRect();
  });

  afterAll(() => {
    restoreOriginalGetBoundingClientRect();
  });

  beforeEach(async () => {
    localStorage.clear();
    renderStaticScene.mockClear();
    reseed(7);
    setDateTimeForTests("201933152653");

    await render(<Excalidraw handleKeyboardGlobally={true} />);
    API.setElements([]);
    API.setAppState({
      stats: { ...h.state.stats, open: true },
    });
  });

  it("hides X/Y/W/H/A/F for unlocked elements inside a locked frame (incl. bound text & cropped image) and blocks mid-scrub frame lock", () => {
    const lockedFrame = API.createElement({
      type: "frame",
      id: "el103b-locked-frame",
      x: 0,
      y: 0,
      width: 400,
      height: 300,
      locked: true,
    });
    const childBoundText = API.createElement({
      type: "text",
      id: "el103b-child-bound-text",
      x: 30,
      y: 30,
      width: 60,
      height: 20,
      fontSize: 20,
      text: "inside",
      containerId: "el103b-child-rect",
      frameId: lockedFrame.id,
      locked: false,
    });
    const childRect = API.createElement({
      type: "rectangle",
      id: "el103b-child-rect",
      x: 20,
      y: 20,
      width: 100,
      height: 80,
      frameId: lockedFrame.id,
      boundElements: [{ id: childBoundText.id, type: "text" }],
      locked: false,
    });
    const childText = API.createElement({
      type: "text",
      id: "el103b-child-text",
      x: 150,
      y: 30,
      width: 80,
      height: 25,
      fontSize: 20,
      text: "standalone",
      frameId: lockedFrame.id,
      locked: false,
    });
    const childCroppedImg: NonDeleted<ExcalidrawImageElement> = {
      ...API.createElement({
        type: "image",
        id: "el103b-child-crop-img",
        x: 20,
        y: 130,
        width: 100,
        height: 80,
        fileId: "el103b-file" as FileId,
        status: "saved",
        frameId: lockedFrame.id,
        locked: false,
      }),
      crop: {
        x: 10,
        y: 10,
        width: 100,
        height: 80,
        naturalWidth: 200,
        naturalHeight: 160,
      },
    };

    API.setElements([
      lockedFrame,
      childRect,
      childBoundText,
      childText,
      childCroppedImg,
    ]);

    // 1. Unlocked labeled rectangle inside locked frame
    API.setSelectedElements([childRect]);
    for (const label of ["X", "Y", "W", "H", "A", "F"]) {
      expect(UI.queryStatsProperty(label)).toBeNull();
    }

    // 2. Unlocked standalone text inside locked frame
    API.setSelectedElements([childText]);
    for (const label of ["X", "Y", "W", "H", "A", "F"]) {
      expect(UI.queryStatsProperty(label)).toBeNull();
    }

    // 3. Unlocked cropped image inside locked frame (crop mode active)
    API.setSelectedElements([childCroppedImg]);
    API.setAppState({ croppingElementId: childCroppedImg.id });
    for (const label of ["X", "Y", "W", "H", "A"]) {
      expect(UI.queryStatsProperty(label)).toBeNull();
    }
    API.setAppState({ croppingElementId: null });

    // 4. Mid-scrub frame lock via in-place scene.mutateElement blocks further
    //    mutations AND immediately hides X/Y/W/H/A/F
    const lateFrame = API.createElement({
      type: "frame",
      id: "el103b-late-frame",
      x: 500,
      y: 0,
      width: 300,
      height: 200,
      locked: false,
    });
    const lateBoundText = API.createElement({
      type: "text",
      id: "el103b-late-bound-text",
      x: 530,
      y: 40,
      width: 60,
      height: 20,
      fontSize: 20,
      text: "late",
      containerId: "el103b-late-child",
      frameId: lateFrame.id,
      locked: false,
    });
    const lateChild = API.createElement({
      type: "rectangle",
      id: "el103b-late-child",
      x: 520,
      y: 20,
      width: 100,
      height: 80,
      frameId: lateFrame.id,
      boundElements: [{ id: lateBoundText.id, type: "text" }],
      locked: false,
    });
    API.setElements([lateFrame, lateChild, lateBoundText]);
    API.setSelectedElements([lateChild]);

    const ownerWindow = h.app.ownerWindow;
    const wLabel = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input-label",
    ) as HTMLElement;
    expect(wLabel).not.toBeNull();

    const childVersionBefore = h.scene.getNonDeletedElement(
      lateChild.id,
    )!.version;
    const textVersionBefore = h.scene.getNonDeletedElement(
      lateBoundText.id,
    )!.version;

    act(() => {
      fireEvent.pointerDown(wLabel, { button: 0, clientX: 100, clientY: 100 });
      ownerWindow.dispatchEvent(
        new ownerWindow.PointerEvent("pointermove", {
          bubbles: true,
          clientX: 100,
          clientY: 100,
        }),
      );
      // Lock the parent frame mid-scrub before any delta is applied
      const liveLateFrame = h.scene.getNonDeletedElement(lateFrame.id)!;
      h.scene.mutateElement(liveLateFrame, { locked: true });
      ownerWindow.dispatchEvent(
        new ownerWindow.PointerEvent("pointermove", {
          bubbles: true,
          clientX: 180,
          clientY: 100,
        }),
      );
      ownerWindow.dispatchEvent(
        new ownerWindow.PointerEvent("pointerup", {
          bubbles: true,
          clientX: 180,
          clientY: 100,
        }),
      );
    });

    const liveLateChild = h.scene.getNonDeletedElement(lateChild.id)!;
    const liveLateText = h.scene.getNonDeletedElement(lateBoundText.id)!;
    expect(liveLateChild.width).toBe(100);
    expect(liveLateChild.version).toBe(childVersionBefore);
    expect(liveLateText.version).toBe(textVersionBefore);
    for (const label of ["X", "Y", "W", "H", "A", "F"]) {
      expect(UI.queryStatsProperty(label)).toBeNull();
    }
  });

  it("blocks Stats X/Y/W/H/A/F for unlocked container with locked bound text and unlocked bound text in locked container or locked-frame container", () => {
    const lockedBoundText = API.createElement({
      type: "text",
      id: "el103b-locked-bt",
      x: 30,
      y: 30,
      width: 60,
      height: 20,
      fontSize: 20,
      text: "locked-label",
      containerId: "el103b-unlocked-cont",
      locked: true,
    });
    const unlockedContainer = API.createElement({
      type: "rectangle",
      id: "el103b-unlocked-cont",
      x: 20,
      y: 20,
      width: 120,
      height: 80,
      boundElements: [{ id: lockedBoundText.id, type: "text" }],
      locked: false,
    });

    const unlockedBoundTextInLocked = API.createElement({
      type: "text",
      id: "el103b-unlocked-bt-in-locked",
      x: 230,
      y: 30,
      width: 60,
      height: 20,
      fontSize: 20,
      text: "in-locked-cont",
      containerId: "el103b-locked-cont",
      locked: false,
    });
    const lockedContainer = API.createElement({
      type: "rectangle",
      id: "el103b-locked-cont",
      x: 220,
      y: 20,
      width: 120,
      height: 80,
      boundElements: [{ id: unlockedBoundTextInLocked.id, type: "text" }],
      locked: true,
    });

    const lockedFrame = API.createElement({
      type: "frame",
      id: "el103b-bt-locked-frame",
      x: 400,
      y: 0,
      width: 240,
      height: 200,
      locked: true,
    });
    // Bound text has frameId: null, but its container lives in lockedFrame
    const unlockedBtInLockedFrameCont = API.createElement({
      type: "text",
      id: "el103b-bt-in-lf-cont",
      x: 430,
      y: 40,
      width: 60,
      height: 20,
      fontSize: 20,
      text: "in-lf-cont",
      containerId: "el103b-cont-in-lf",
      frameId: null,
      locked: false,
    });
    const containerInLockedFrame = API.createElement({
      type: "rectangle",
      id: "el103b-cont-in-lf",
      x: 420,
      y: 20,
      width: 120,
      height: 80,
      frameId: lockedFrame.id,
      boundElements: [{ id: unlockedBtInLockedFrameCont.id, type: "text" }],
      locked: false,
    });

    API.setElements([
      unlockedContainer,
      lockedBoundText,
      lockedContainer,
      unlockedBoundTextInLocked,
      lockedFrame,
      containerInLockedFrame,
      unlockedBtInLockedFrameCont,
    ]);

    // 1. Unlocked container with locked bound text
    API.setSelectedElements([unlockedContainer]);
    for (const label of ["X", "Y", "W", "H", "A", "F"]) {
      expect(UI.queryStatsProperty(label)).toBeNull();
    }

    // Direct helper invocation (moveElement / handleDimensionChange) must also no-op
    const contBefore = h.scene.getNonDeletedElement(unlockedContainer.id)!;
    const btBefore = h.scene.getNonDeletedElement(lockedBoundText.id)!;
    const contVersionBefore = contBefore.version;
    const btVersionBefore = btBefore.version;

    act(() => {
      moveElement(
        300,
        300,
        contBefore,
        h.scene,
        h.state,
        h.scene.getNonDeletedElementsMap(),
      );
      handleDimensionChange({
        accumulatedChange: 0,
        instantChange: 0,
        originalElements: [contBefore],
        originalElementsMap: h.scene.getNonDeletedElementsMap(),
        shouldKeepAspectRatio: false,
        shouldChangeByStepSize: false,
        scene: h.scene,
        nextValue: 260,
        property: "width",
        originalAppState: h.state,
        setInputValue: () => {},
        app: h.app,
        setAppState: h.app.setAppState,
      });
    });
    expect(h.scene.getNonDeletedElement(unlockedContainer.id)!.x).toBe(20);
    expect(h.scene.getNonDeletedElement(unlockedContainer.id)!.width).toBe(120);
    expect(h.scene.getNonDeletedElement(unlockedContainer.id)!.version).toBe(
      contVersionBefore,
    );
    expect(h.scene.getNonDeletedElement(lockedBoundText.id)!.x).toBe(30);
    expect(h.scene.getNonDeletedElement(lockedBoundText.id)!.version).toBe(
      btVersionBefore,
    );

    // 2. Unlocked bound text inside locked container
    API.setSelectedElements([unlockedBoundTextInLocked]);
    for (const label of ["X", "Y", "W", "H", "A", "F"]) {
      expect(UI.queryStatsProperty(label)).toBeNull();
    }

    // 3. Unlocked bound text (frameId: null) inside unlocked container inside locked frame
    API.setSelectedElements([unlockedBtInLockedFrameCont]);
    for (const label of ["X", "Y", "W", "H", "A", "F"]) {
      expect(UI.queryStatsProperty(label)).toBeNull();
    }
  });

  it("blocks Stats X/Y/W/H for unlocked frames with locked children and stops mid-scrub handleDragFinished from detaching lockedChild.frameId", () => {
    const ufWithLockedChild = API.createElement({
      type: "frame",
      id: "el103b-uf-locked-child",
      x: 0,
      y: 0,
      width: 240,
      height: 200,
      locked: false,
    });
    const lockedChild = API.createElement({
      type: "rectangle",
      id: "el103b-locked-child",
      x: 20,
      y: 20,
      width: 80,
      height: 60,
      frameId: ufWithLockedChild.id,
      locked: true,
    });

    const ufWithLockedLabelChild = API.createElement({
      type: "frame",
      id: "el103b-uf-locked-bt-child",
      x: 300,
      y: 0,
      width: 240,
      height: 200,
      locked: false,
    });
    const lockedLabelInChild = API.createElement({
      type: "text",
      id: "el103b-locked-label-in-child",
      x: 330,
      y: 30,
      width: 50,
      height: 20,
      fontSize: 20,
      text: "lock",
      containerId: "el103b-child-with-locked-label",
      frameId: ufWithLockedLabelChild.id,
      locked: true,
    });
    const childWithLockedLabel = API.createElement({
      type: "rectangle",
      id: "el103b-child-with-locked-label",
      x: 320,
      y: 20,
      width: 100,
      height: 60,
      frameId: ufWithLockedLabelChild.id,
      boundElements: [{ id: lockedLabelInChild.id, type: "text" }],
      locked: false,
    });

    API.setElements([
      ufWithLockedChild,
      lockedChild,
      ufWithLockedLabelChild,
      childWithLockedLabel,
      lockedLabelInChild,
    ]);

    // 1. Unlocked frame containing directly locked child
    API.setSelectedElements([ufWithLockedChild]);
    for (const label of ["X", "Y", "W", "H", "A"]) {
      expect(UI.queryStatsProperty(label)).toBeNull();
    }

    // Direct moveElement / handleDimensionChange must not move or detach lockedChild
    const ufBefore = h.scene.getNonDeletedElement(ufWithLockedChild.id)!;
    const lcBefore = h.scene.getNonDeletedElement(lockedChild.id)!;
    const ufVer = ufBefore.version;
    const lcVer = lcBefore.version;
    act(() => {
      moveElement(
        100,
        100,
        ufBefore,
        h.scene,
        h.state,
        h.scene.getNonDeletedElementsMap(),
      );
      handleDimensionChange({
        accumulatedChange: 0,
        instantChange: 0,
        originalElements: [ufBefore],
        originalElementsMap: h.scene.getNonDeletedElementsMap(),
        shouldKeepAspectRatio: false,
        shouldChangeByStepSize: false,
        scene: h.scene,
        nextValue: 40,
        property: "width",
        originalAppState: h.state,
        setInputValue: () => {},
        app: h.app,
        setAppState: h.app.setAppState,
      });
    });
    expect(h.scene.getNonDeletedElement(ufWithLockedChild.id)!.x).toBe(0);
    expect(h.scene.getNonDeletedElement(ufWithLockedChild.id)!.width).toBe(240);
    expect(h.scene.getNonDeletedElement(ufWithLockedChild.id)!.version).toBe(
      ufVer,
    );
    expect(h.scene.getNonDeletedElement(lockedChild.id)!.x).toBe(20);
    expect(h.scene.getNonDeletedElement(lockedChild.id)!.frameId).toBe(
      ufWithLockedChild.id,
    );
    expect(h.scene.getNonDeletedElement(lockedChild.id)!.version).toBe(lcVer);

    // 2. Unlocked frame containing unlocked child whose bound text is locked
    API.setSelectedElements([ufWithLockedLabelChild]);
    for (const label of ["X", "Y", "W", "H", "A"]) {
      expect(UI.queryStatsProperty(label)).toBeNull();
    }

    // 3. Mid-scrub child lock on single unlocked frame: handleDragFinished MUST NOT
    //    run replaceAllElementsInFrame (preserving child.frameId) and MUST clear elementsToHighlight
    const ufMid = API.createElement({
      type: "frame",
      id: "el103b-uf-mid",
      x: 0,
      y: 0,
      width: 220,
      height: 200,
      locked: false,
    });
    const childMid = API.createElement({
      type: "rectangle",
      id: "el103b-child-mid",
      x: 130,
      y: 20,
      width: 60,
      height: 60,
      frameId: ufMid.id,
      locked: false,
    });
    API.setElements([ufMid, childMid]);
    API.setSelectedElements([ufMid]);

    const ownerWindow = h.app.ownerWindow;
    const wLabelSingle = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input-label",
    ) as HTMLElement;
    expect(wLabelSingle).not.toBeNull();

    act(() => {
      fireEvent.pointerDown(wLabelSingle, {
        button: 0,
        clientX: 200,
        clientY: 100,
      });
      ownerWindow.dispatchEvent(
        new ownerWindow.PointerEvent("pointermove", {
          bubbles: true,
          clientX: 200,
          clientY: 100,
        }),
      );
      // Shrink frame width from 220 -> 100 so childMid (x: 130..190) falls completely outside
      ownerWindow.dispatchEvent(
        new ownerWindow.PointerEvent("pointermove", {
          bubbles: true,
          clientX: 80,
          clientY: 100,
        }),
      );
    });
    expect(h.scene.getNonDeletedElement(ufMid.id)!.width).toBe(100);

    // Lock childMid mid-scrub before pointerup!
    act(() => {
      const liveChildMid = h.scene.getNonDeletedElement(childMid.id)!;
      h.scene.mutateElement(liveChildMid, { locked: true });
      ownerWindow.dispatchEvent(
        new ownerWindow.PointerEvent("pointermove", {
          bubbles: true,
          clientX: 60,
          clientY: 100,
        }),
      );
      ownerWindow.dispatchEvent(
        new ownerWindow.PointerEvent("pointerup", {
          bubbles: true,
          clientX: 60,
          clientY: 100,
        }),
      );
    });
    // Width did not shrink past 100, childMid stayed attached to ufMid, and highlight cleared
    expect(h.scene.getNonDeletedElement(ufMid.id)!.width).toBe(100);
    expect(h.scene.getNonDeletedElement(childMid.id)!.frameId).toBe(ufMid.id);
    expect(h.state.elementsToHighlight).toBeNull();

    // 4. Same mid-scrub child lock in MultiDimension ([ufMid2, freeRect])
    const ufMid2 = API.createElement({
      type: "frame",
      id: "el103b-uf-mid2",
      x: 0,
      y: 300,
      width: 220,
      height: 200,
      locked: false,
    });
    const childMid2 = API.createElement({
      type: "rectangle",
      id: "el103b-child-mid2",
      x: 130,
      y: 320,
      width: 60,
      height: 60,
      frameId: ufMid2.id,
      locked: false,
    });
    const companionRect = API.createElement({
      type: "rectangle",
      id: "el103b-companion-rect",
      x: 350,
      y: 300,
      width: 100,
      height: 80,
      locked: false,
    });
    API.setElements([ufMid2, childMid2, companionRect]);
    API.setSelectedElements([ufMid2, companionRect]);

    const wLabelMulti = UI.queryStatsProperty("W")?.querySelector(
      ".drag-input-label",
    ) as HTMLElement;
    expect(wLabelMulti).not.toBeNull();

    act(() => {
      fireEvent.pointerDown(wLabelMulti, {
        button: 0,
        clientX: 200,
        clientY: 100,
      });
      ownerWindow.dispatchEvent(
        new ownerWindow.PointerEvent("pointermove", {
          bubbles: true,
          clientX: 200,
          clientY: 100,
        }),
      );
      ownerWindow.dispatchEvent(
        new ownerWindow.PointerEvent("pointermove", {
          bubbles: true,
          clientX: 80,
          clientY: 100,
        }),
      );
    });
    expect(h.scene.getNonDeletedElement(ufMid2.id)!.width).toBe(100);

    act(() => {
      const liveChildMid2 = h.scene.getNonDeletedElement(childMid2.id)!;
      h.scene.mutateElement(liveChildMid2, { locked: true });
      ownerWindow.dispatchEvent(
        new ownerWindow.PointerEvent("pointermove", {
          bubbles: true,
          clientX: 70,
          clientY: 100,
        }),
      );
      ownerWindow.dispatchEvent(
        new ownerWindow.PointerEvent("pointerup", {
          bubbles: true,
          clientX: 70,
          clientY: 100,
        }),
      );
    });
    expect(h.scene.getNonDeletedElement(ufMid2.id)!.width).toBe(100);
    expect(h.scene.getNonDeletedElement(childMid2.id)!.frameId).toBe(ufMid2.id);
    expect(h.state.elementsToHighlight).toBeNull();
  });

  it("enforces effective-lock parity across multi-selection, mixed groups, in-place lock refresh, and MultiFontSize", () => {
    const lockedFrame = API.createElement({
      type: "frame",
      id: "el103b-m-lf",
      x: 0,
      y: 0,
      width: 400,
      height: 300,
      locked: true,
    });
    const lfChildA = API.createElement({
      type: "rectangle",
      id: "el103b-m-lfa",
      x: 20,
      y: 20,
      width: 80,
      height: 60,
      frameId: lockedFrame.id,
      boundElements: [{ id: "el103b-m-lfa-text", type: "text" }],
      locked: false,
    });
    const lfChildAText = API.createElement({
      type: "text",
      id: "el103b-m-lfa-text",
      x: 30,
      y: 35,
      width: 50,
      height: 20,
      fontSize: 36,
      text: "in-lf",
      containerId: lfChildA.id,
      frameId: lockedFrame.id,
      locked: false,
    });
    const lfChildB = API.createElement({
      type: "rectangle",
      id: "el103b-m-lfb",
      x: 140,
      y: 20,
      width: 80,
      height: 60,
      frameId: lockedFrame.id,
      locked: false,
    });

    const lockedLabel = API.createElement({
      type: "text",
      id: "el103b-m-locked-label",
      x: 510,
      y: 35,
      width: 60,
      height: 20,
      fontSize: 44,
      text: "locked-bt",
      containerId: "el103b-m-cont-locked-bt",
      locked: true,
    });
    const contWithLockedLabel = API.createElement({
      type: "rectangle",
      id: "el103b-m-cont-locked-bt",
      x: 500,
      y: 20,
      width: 100,
      height: 70,
      boundElements: [{ id: lockedLabel.id, type: "text" }],
      locked: false,
    });

    const ufWithLockedChild = API.createElement({
      type: "frame",
      id: "el103b-m-uf",
      x: 700,
      y: 0,
      width: 200,
      height: 150,
      locked: false,
    });
    const ufLockedChild = API.createElement({
      type: "rectangle",
      id: "el103b-m-uf-lc",
      x: 720,
      y: 20,
      width: 60,
      height: 50,
      frameId: ufWithLockedChild.id,
      locked: true,
    });

    const freeRect = API.createElement({
      type: "rectangle",
      id: "el103b-m-free-rect",
      x: 100,
      y: 400,
      width: 100,
      height: 80,
      angle: 0 as Radians,
      locked: false,
    });
    const freeText = API.createElement({
      type: "text",
      id: "el103b-m-free-text",
      x: 260,
      y: 400,
      width: 90,
      height: 25,
      fontSize: 20,
      text: "free",
      locked: false,
    });

    API.setElements([
      lockedFrame,
      lfChildA,
      lfChildAText,
      lfChildB,
      contWithLockedLabel,
      lockedLabel,
      ufWithLockedChild,
      ufLockedChild,
      freeRect,
      freeText,
    ]);

    // 1. All effectively locked multi-selection -> X/Y/W/H/A/F all hidden
    API.setSelectedElements([lfChildA, lfChildB]);
    for (const label of ["X", "Y", "W", "H", "A", "F"]) {
      expect(UI.queryStatsProperty(label)).toBeNull();
    }

    // 2. Mixed selection: unlocked standalone + effectively locked items ->
    //    edits mutate ONLY freeRect, leaving all effectively locked items untouched
    API.setSelectedElements([
      freeRect,
      lfChildA,
      contWithLockedLabel,
      ufWithLockedChild,
    ]);
    const lfChildAVer = h.scene.getNonDeletedElement(lfChildA.id)!.version;
    const lfChildATextVer = h.scene.getNonDeletedElement(
      lfChildAText.id,
    )!.version;
    const contVer = h.scene.getNonDeletedElement(
      contWithLockedLabel.id,
    )!.version;
    const lockedLabelVer = h.scene.getNonDeletedElement(
      lockedLabel.id,
    )!.version;
    const ufVer = h.scene.getNonDeletedElement(ufWithLockedChild.id)!.version;
    const ufLcVer = h.scene.getNonDeletedElement(ufLockedChild.id)!.version;

    UI.updateInput(
      UI.queryStatsProperty("X")?.querySelector(
        ".drag-input",
      ) as HTMLInputElement,
      "250",
    );
    UI.updateInput(
      UI.queryStatsProperty("Y")?.querySelector(
        ".drag-input",
      ) as HTMLInputElement,
      "460",
    );
    UI.updateInput(
      UI.queryStatsProperty("W")?.querySelector(
        ".drag-input",
      ) as HTMLInputElement,
      "160",
    );
    UI.updateInput(
      UI.queryStatsProperty("H")?.querySelector(
        ".drag-input",
      ) as HTMLInputElement,
      "120",
    );
    UI.updateInput(
      UI.queryStatsProperty("A")?.querySelector(
        ".drag-input",
      ) as HTMLInputElement,
      "45",
    );

    const mapAfterMixed = h.scene.getNonDeletedElementsMap();
    expect(mapAfterMixed.get(freeRect.id)!.x).toBeCloseTo(250, 1);
    expect(mapAfterMixed.get(freeRect.id)!.y).toBeCloseTo(460, 1);
    expect(mapAfterMixed.get(freeRect.id)!.width).toBeCloseTo(160, 1);
    expect(mapAfterMixed.get(freeRect.id)!.height).toBeCloseTo(120, 1);
    expect(mapAfterMixed.get(freeRect.id)!.angle).toBeCloseTo(
      degreesToRadians(45 as Degrees),
      4,
    );

    expect(mapAfterMixed.get(lfChildA.id)!.x).toBe(20);
    expect(mapAfterMixed.get(lfChildA.id)!.width).toBe(80);
    expect(mapAfterMixed.get(lfChildA.id)!.angle).toBe(0);
    expect(mapAfterMixed.get(lfChildA.id)!.version).toBe(lfChildAVer);
    expect(mapAfterMixed.get(lfChildAText.id)!.version).toBe(lfChildATextVer);
    expect(mapAfterMixed.get(contWithLockedLabel.id)!.x).toBe(500);
    expect(mapAfterMixed.get(contWithLockedLabel.id)!.width).toBe(100);
    expect(mapAfterMixed.get(contWithLockedLabel.id)!.version).toBe(contVer);
    expect(mapAfterMixed.get(lockedLabel.id)!.version).toBe(lockedLabelVer);
    expect(mapAfterMixed.get(ufWithLockedChild.id)!.x).toBe(700);
    expect(mapAfterMixed.get(ufWithLockedChild.id)!.width).toBe(200);
    expect(mapAfterMixed.get(ufWithLockedChild.id)!.version).toBe(ufVer);
    expect(mapAfterMixed.get(ufLockedChild.id)!.frameId).toBe(
      ufWithLockedChild.id,
    );
    expect(mapAfterMixed.get(ufLockedChild.id)!.version).toBe(ufLcVer);

    // 3. Mixed MultiFontSize: [freeText (20), lfChildA (boundText 36), contWithLockedLabel (lockedLabel 44)]
    API.setSelectedElements([freeText, lfChildA, contWithLockedLabel]);
    const fInput = UI.queryStatsProperty("F")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement;
    expect(fInput).not.toBeNull();
    // Only freeText is editable, so value is 20 (not "Mixed")
    expect(fInput.value).toBe("20");
    UI.updateInput(fInput, "30");

    const mapAfterFont = h.scene.getNonDeletedElementsMap();
    expect(
      (mapAfterFont.get(freeText.id) as ExcalidrawTextElement).fontSize,
    ).toBe(30);
    expect(
      (mapAfterFont.get(lfChildAText.id) as ExcalidrawTextElement).fontSize,
    ).toBe(36);
    expect(
      (mapAfterFont.get(lockedLabel.id) as ExcalidrawTextElement).fontSize,
    ).toBe(44);

    // 4. Groups: unlocked group G1 + group G2 containing a child in lockedFrame ->
    //    edits mutate ONLY G1, skipping all members of G2 (even G2's unlocked outside sibling)
    const g1a = API.createElement({
      type: "rectangle",
      id: "el103b-g1a",
      x: 0,
      y: 600,
      width: 60,
      height: 60,
      groupIds: ["el103b-g1"],
      locked: false,
    });
    const g1b = API.createElement({
      type: "rectangle",
      id: "el103b-g1b",
      x: 80,
      y: 600,
      width: 60,
      height: 60,
      groupIds: ["el103b-g1"],
      locked: false,
    });
    const g2a = API.createElement({
      type: "rectangle",
      id: "el103b-g2a",
      x: 500,
      y: 600,
      width: 60,
      height: 60,
      groupIds: ["el103b-g2"],
      locked: false,
    });
    const g2bInLockedFrame = API.createElement({
      type: "rectangle",
      id: "el103b-g2b",
      x: 20,
      y: 120,
      width: 60,
      height: 60,
      groupIds: ["el103b-g2"],
      frameId: lockedFrame.id,
      locked: false,
    });
    API.setElements([lockedFrame, g1a, g1b, g2a, g2bInLockedFrame]);
    API.setSelectedElements([g1a, g1b, g2a, g2bInLockedFrame]);
    API.setAppState({
      selectedGroupIds: { "el103b-g1": true, "el103b-g2": true },
    });

    const g2aVer = h.scene.getNonDeletedElement(g2a.id)!.version;
    const g2bVer = h.scene.getNonDeletedElement(g2bInLockedFrame.id)!.version;

    UI.updateInput(
      UI.queryStatsProperty("X")?.querySelector(
        ".drag-input",
      ) as HTMLInputElement,
      "100",
    );
    UI.updateInput(
      UI.queryStatsProperty("W")?.querySelector(
        ".drag-input",
      ) as HTMLInputElement,
      "280",
    );

    const mapAfterGroups = h.scene.getNonDeletedElementsMap();
    expect(mapAfterGroups.get(g1a.id)!.x).toBeCloseTo(100, 1);
    expect(mapAfterGroups.get(g1a.id)!.width).toBeCloseTo(120, 1);
    expect(mapAfterGroups.get(g1b.id)!.width).toBeCloseTo(120, 1);
    expect(mapAfterGroups.get(g2a.id)!.x).toBe(500);
    expect(mapAfterGroups.get(g2a.id)!.width).toBe(60);
    expect(mapAfterGroups.get(g2a.id)!.version).toBe(g2aVer);
    expect(mapAfterGroups.get(g2bInLockedFrame.id)!.x).toBe(20);
    expect(mapAfterGroups.get(g2bInLockedFrame.id)!.width).toBe(60);
    expect(mapAfterGroups.get(g2bInLockedFrame.id)!.version).toBe(g2bVer);

    // 5. In-place scene.mutateElement lock refresh on multi-selection:
    //    locking the parent frame of selected children must immediately hide MultiPosition/MultiDimension inputs
    const dynFrame = API.createElement({
      type: "frame",
      id: "el103b-dyn-frame",
      x: 0,
      y: 0,
      width: 300,
      height: 200,
      locked: false,
    });
    const dynA = API.createElement({
      type: "rectangle",
      id: "el103b-dyn-a",
      x: 20,
      y: 20,
      width: 60,
      height: 50,
      frameId: dynFrame.id,
      locked: false,
    });
    const dynB = API.createElement({
      type: "rectangle",
      id: "el103b-dyn-b",
      x: 120,
      y: 20,
      width: 60,
      height: 50,
      frameId: dynFrame.id,
      locked: false,
    });
    API.setElements([dynFrame, dynA, dynB]);
    API.setSelectedElements([dynA, dynB]);
    expect(UI.queryStatsProperty("X")).not.toBeNull();
    expect(UI.queryStatsProperty("W")).not.toBeNull();

    act(() => {
      const liveDynFrame = h.scene.getNonDeletedElement(dynFrame.id)!;
      h.scene.mutateElement(liveDynFrame, { locked: true });
    });
    for (const label of ["X", "Y", "W", "H", "A"]) {
      expect(UI.queryStatsProperty(label)).toBeNull();
    }
  });

  it("preserves full Edit Mode Stats editing for unlocked elements, unlocked frame children, unlocked frames with unlocked children, and unlocked labeled containers", () => {
    const unlockedFrame = API.createElement({
      type: "frame",
      id: "el103b-pos-uf",
      x: 0,
      y: 0,
      width: 300,
      height: 240,
      locked: false,
    });
    const unlockedChildBt = API.createElement({
      type: "text",
      id: "el103b-pos-child-bt",
      x: 30,
      y: 40,
      width: 60,
      height: 20,
      fontSize: 20,
      text: "ok",
      containerId: "el103b-pos-child",
      frameId: unlockedFrame.id,
      locked: false,
    });
    const unlockedChild = API.createElement({
      type: "rectangle",
      id: "el103b-pos-child",
      x: 20,
      y: 20,
      width: 100,
      height: 80,
      angle: 0 as Radians,
      frameId: unlockedFrame.id,
      boundElements: [{ id: unlockedChildBt.id, type: "text" }],
      locked: false,
    });

    API.setElements([unlockedFrame, unlockedChild, unlockedChildBt]);

    // 1. Unlocked labeled child inside unlocked frame: X, Y, W, H, A, F all editable
    API.setSelectedElements([unlockedChild]);
    UI.updateInput(
      UI.queryStatsProperty("X")?.querySelector(
        ".drag-input",
      ) as HTMLInputElement,
      "40",
    );
    UI.updateInput(
      UI.queryStatsProperty("Y")?.querySelector(
        ".drag-input",
      ) as HTMLInputElement,
      "50",
    );
    UI.updateInput(
      UI.queryStatsProperty("W")?.querySelector(
        ".drag-input",
      ) as HTMLInputElement,
      "130",
    );
    UI.updateInput(
      UI.queryStatsProperty("H")?.querySelector(
        ".drag-input",
      ) as HTMLInputElement,
      "90",
    );
    UI.updateInput(
      UI.queryStatsProperty("A")?.querySelector(
        ".drag-input",
      ) as HTMLInputElement,
      "30",
    );
    UI.updateInput(
      UI.queryStatsProperty("F")?.querySelector(
        ".drag-input",
      ) as HTMLInputElement,
      "28",
    );

    const mapAfterChild = h.scene.getNonDeletedElementsMap();
    const liveChild = mapAfterChild.get(unlockedChild.id)!;
    const liveChildBt = mapAfterChild.get(
      unlockedChildBt.id,
    ) as ExcalidrawTextElement;
    expect(liveChild.width).toBeCloseTo(130, 1);
    expect(liveChild.height).toBeCloseTo(90, 1);
    expect(liveChild.angle).toBeCloseTo(degreesToRadians(30 as Degrees), 4);
    expect(liveChildBt.angle).toBeCloseTo(degreesToRadians(30 as Degrees), 4);
    expect(liveChildBt.fontSize).toBe(28);

    // 2. Unlocked frame with all-unlocked children: X, Y move frame+child; W, H resize frame
    const childXBeforeFrameMove = liveChild.x;
    API.setSelectedElements([unlockedFrame]);
    UI.updateInput(
      UI.queryStatsProperty("X")?.querySelector(
        ".drag-input",
      ) as HTMLInputElement,
      "50",
    );
    UI.updateInput(
      UI.queryStatsProperty("W")?.querySelector(
        ".drag-input",
      ) as HTMLInputElement,
      "360",
    );

    const mapAfterFrame = h.scene.getNonDeletedElementsMap();
    expect(mapAfterFrame.get(unlockedFrame.id)!.x).toBe(50);
    expect(mapAfterFrame.get(unlockedFrame.id)!.width).toBe(360);
    expect(mapAfterFrame.get(unlockedChild.id)!.x).toBeCloseTo(
      childXBeforeFrameMove + 50,
      0,
    );
  });

  it("routes grouped default elbow arrows (fixedSegments: null) onto text-expanded targets and refreshes elementsMap after frame replaceAllElements in MultiDimension (#146a)", () => {
    const grp = "md146a-grp";
    const r1 = API.createElement({
      type: "rectangle",
      id: "md146a-r1",
      x: 0,
      y: 0,
      width: 100,
      height: 80,
      groupIds: [grp],
    });
    const r1Text = API.createElement({
      type: "text",
      id: "md146a-r1-text",
      x: 10,
      y: 10,
      width: 80,
      height: 60,
      text: "One\nTwo\nThree\nFour\nFive\nSix",
      fontSize: 20,
      containerId: r1.id,
      groupIds: [grp],
    });
    const r2 = API.createElement({
      type: "rectangle",
      id: "md146a-r2",
      x: 220,
      y: 520,
      width: 100,
      height: 80,
      groupIds: [grp],
    });
    const elbow = API.createElement({
      type: "arrow",
      id: "md146a-elbow",
      elbowed: true,
      x: 50,
      y: 86,
      width: 220,
      height: 428,
      points: [
        pointFrom<LocalPoint>(0, 0),
        pointFrom<LocalPoint>(0, 214),
        pointFrom<LocalPoint>(220, 214),
        pointFrom<LocalPoint>(220, 428),
      ],
      groupIds: [grp],
    }) as NonDeleted<ExcalidrawArrowElement>;

    API.setElements([r1, r1Text, r2, elbow]);
    act(() => {
      h.scene.mutateElement(h.scene.getNonDeletedElement(r1.id)!, {
        boundElements: [{ type: "text", id: r1Text.id }],
      });
      const liveElbow = h.scene.getNonDeletedElement(
        elbow.id,
      ) as NonDeleted<ExcalidrawArrowElement>;
      bindBindingElement(
        liveElbow,
        h.scene.getNonDeletedElement(
          r1.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "start",
        h.scene,
        DEFAULT_ZOOM,
      );
      bindBindingElement(
        liveElbow,
        h.scene.getNonDeletedElement(
          r2.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "end",
        h.scene,
        DEFAULT_ZOOM,
      );
      updateBoundArrow(liveElbow, h.scene, h.scene.getNonDeletedElementsMap());
    });

    const elbowBefore = h.scene.getNonDeletedElement(
      elbow.id,
    ) as NonDeleted<ExcalidrawElbowArrowElement>;
    expect(elbowBefore.fixedSegments).toBeNull();

    const groupMembers = [
      h.scene.getNonDeletedElement(r1.id)!,
      h.scene.getNonDeletedElement(r1Text.id)!,
      h.scene.getNonDeletedElement(r2.id)!,
      elbowBefore,
    ];
    const [gx1, , gx2] = getCommonBounds(groupMembers);
    const targetGroupWidth = Math.round((gx2 - gx1) * 2);

    API.setSelectedElements(groupMembers);
    API.setAppState({ selectedGroupIds: { [grp]: true } });

    UI.updateInput(
      UI.queryStatsProperty("W")?.querySelector(
        ".drag-input",
      ) as HTMLInputElement,
      String(targetGroupWidth),
    );

    const mapAfter = h.scene.getNonDeletedElementsMap();
    const r1After = mapAfter.get(
      r1.id,
    )! as NonDeleted<ExcalidrawBindableElement>;
    const r2After = mapAfter.get(
      r2.id,
    )! as NonDeleted<ExcalidrawBindableElement>;
    const elbowAfter = mapAfter.get(elbow.id) as ExcalidrawElbowArrowElement;
    expect(r1After.height).toBeGreaterThan(250);
    expect(elbowAfter.fixedSegments).toBeNull();

    const expectedStart = getGlobalFixedPointForBindableElement(
      elbowAfter.startBinding!.fixedPoint,
      r1After,
      mapAfter,
    );
    const expectedEnd = getGlobalFixedPointForBindableElement(
      elbowAfter.endBinding!.fixedPoint,
      r2After,
      mapAfter,
    );
    const elbowStartGlobal =
      LinearElementEditor.getPointAtIndexGlobalCoordinates(
        elbowAfter,
        0,
        mapAfter,
      );
    const elbowEndGlobal = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      elbowAfter,
      -1,
      mapAfter,
    );
    expect(elbowStartGlobal[1]).toBeGreaterThan(r1After.y + r1After.height);
    expect(elbowStartGlobal[1]).toBeCloseTo(expectedStart[1], 1);
    expect(elbowEndGlobal[1]).toBeCloseTo(expectedEnd[1], 1);

    // Part 2: MultiDimension Enter with [frame, rect] refreshes elementsMap after
    // frame's scene.replaceAllElements so subsequent units see the live map
    const frameA = API.createElement({
      type: "frame",
      id: "md146a-frame",
      x: 0,
      y: 300,
      width: 120,
      height: 120,
    });
    const standalone = API.createElement({
      type: "rectangle",
      id: "md146a-rect",
      x: 300,
      y: 300,
      width: 100,
      height: 80,
    });
    API.setElements([frameA, standalone]);
    API.setSelectedElements([
      h.scene.getNonDeletedElement(frameA.id)!,
      h.scene.getNonDeletedElement(standalone.id)!,
    ]);
    const getMapSpy = vi.spyOn(h.scene, "getNonDeletedElementsMap");
    const replaceSpy = vi.spyOn(h.scene, "replaceAllElements");
    try {
      UI.updateInput(
        UI.queryStatsProperty("W")?.querySelector(
          ".drag-input",
        ) as HTMLInputElement,
        "240",
      );
      expect(replaceSpy).toHaveBeenCalledTimes(1);
      // After replaceAllElements inside the loop, getNonDeletedElementsMap must
      // be refreshed for subsequent atomic units (instead of reusing the pre-replace map).
      const replaceOrder = replaceSpy.mock.invocationCallOrder[0];
      const mapRefreshAfterReplace = getMapSpy.mock.invocationCallOrder.some(
        (order) => order > replaceOrder,
      );
      expect(mapRefreshAfterReplace).toBe(true);
      expect(h.scene.getNonDeletedElement(frameA.id)!.width).toBe(240);
      expect(h.scene.getNonDeletedElement(standalone.id)!.width).toBe(240);
    } finally {
      getMapSpy.mockRestore();
      replaceSpy.mockRestore();
    }
  });
});
