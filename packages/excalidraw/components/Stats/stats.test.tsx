import { degreesToRadians, pointFrom, pointRotateRads } from "@excalidraw/math";
import { act, fireEvent, queryByTestId } from "@testing-library/react";
import React from "react";
import { vi } from "vitest";

import { DEFAULT_ZOOM, setDateTimeForTests, reseed } from "@excalidraw/common";

import {
  LinearElementEditor,
  bindBindingElement,
  isInGroup,
  isTextElement,
  newElementWith,
  updateBoundArrow,
} from "@excalidraw/element";

import type { Degrees, LocalPoint, Radians } from "@excalidraw/math";

import type {
  ExcalidrawArrowElement,
  ExcalidrawBindableElement,
  ExcalidrawElbowArrowElement,
  ExcalidrawElement,
  ExcalidrawLinearElement,
  ExcalidrawTextElement,
  FileId,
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

import { getStepSizedValue } from "./utils";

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
});
