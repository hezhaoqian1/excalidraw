import React from "react";
import { vi } from "vitest";
import { KEYS, reseed, DEFAULT_ZOOM } from "@excalidraw/common";
import {
  LinearElementEditor,
  bindBindingElement,
  updateBoundArrow,
} from "@excalidraw/element";
import { pointFrom } from "@excalidraw/math";
import "@excalidraw/utils/test-utils";

import type { LocalPoint } from "@excalidraw/math";
import type {
  ExcalidrawArrowElement,
  ExcalidrawBindableElement,
  ExcalidrawElbowArrowElement,
  NonDeleted,
} from "@excalidraw/element/types";

import { Excalidraw } from "../index";
import * as InteractiveCanvas from "../renderer/interactiveScene";
import * as StaticScene from "../renderer/staticScene";

import { API } from "./helpers/api";
import { UI, Pointer, Keyboard } from "./helpers/ui";
import { render, fireEvent, act, unmountComponent } from "./test-utils";

unmountComponent();

const renderInteractiveScene = vi.spyOn(
  InteractiveCanvas,
  "renderInteractiveScene",
);
const renderStaticScene = vi.spyOn(StaticScene, "renderStaticScene");

beforeEach(() => {
  localStorage.clear();
  renderInteractiveScene.mockClear();
  renderStaticScene.mockClear();
  reseed(7);
});

const { h } = window;

describe("move element", () => {
  it("rectangle", async () => {
    const { getByToolName, container } = await render(<Excalidraw />);
    const canvas = container.querySelector("canvas.interactive")!;

    {
      // create element
      const tool = getByToolName("rectangle");
      fireEvent.click(tool);
      fireEvent.pointerDown(canvas, { clientX: 30, clientY: 20 });
      fireEvent.pointerMove(canvas, { clientX: 60, clientY: 70 });
      fireEvent.pointerUp(canvas);

      expect(renderInteractiveScene.mock.calls.length).toMatchInlineSnapshot(
        `5`,
      );
      expect(renderStaticScene.mock.calls.length).toMatchInlineSnapshot(`5`);
      expect(h.state.selectionElement).toBeNull();
      expect(h.elements.length).toEqual(1);
      expect(h.state.selectedElementIds[h.elements[0].id]).toBeTruthy();
      expect([h.elements[0].x, h.elements[0].y]).toEqual([30, 20]);

      renderInteractiveScene.mockClear();
      renderStaticScene.mockClear();
    }

    fireEvent.pointerDown(canvas, { clientX: 50, clientY: 20 });
    fireEvent.pointerMove(canvas, { clientX: 20, clientY: 40 });
    fireEvent.pointerUp(canvas);

    expect(renderInteractiveScene.mock.calls.length).toMatchInlineSnapshot(`3`);
    expect(renderStaticScene.mock.calls.length).toMatchInlineSnapshot(`2`);
    expect(h.state.selectionElement).toBeNull();
    expect(h.elements.length).toEqual(1);
    expect([h.elements[0].x, h.elements[0].y]).toEqual([0, 40]);

    h.elements.forEach((element) => expect(element).toMatchSnapshot());
  });

  it("shift-drag moves along one axis only", async () => {
    await render(<Excalidraw />);
    const rectangle = API.createElement({
      type: "rectangle",
      width: 100,
      height: 100,
      backgroundColor: "red",
      fillStyle: "solid",
    });
    API.setElements([rectangle]);
    API.setSelectedElements([rectangle]);

    const mouse = new Pointer("mouse");
    Keyboard.withModifierKeys({ shift: true }, () => {
      mouse.downAt(50, 50);
      mouse.moveTo(90, 60);
      mouse.upAt();
    });

    expect(API.getElement(rectangle)).toMatchObject({ x: 40, y: 0 });
  });

  it("rectangles with binding arrow", async () => {
    await render(<Excalidraw handleKeyboardGlobally={true} />);

    // create elements
    const rectA = UI.createElement("rectangle", { size: 100 });
    const rectB = UI.createElement("rectangle", { x: 200, y: 0, size: 300 });
    const arrow = UI.createElement("arrow", { x: 105, y: 50, size: 88 });

    act(() => {
      // bind line to two rectangles
      bindBindingElement(
        arrow.get() as NonDeleted<ExcalidrawArrowElement>,
        rectA.get() as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "start",
        h.app.scene,
        DEFAULT_ZOOM,
      );
      bindBindingElement(
        arrow.get() as NonDeleted<ExcalidrawArrowElement>,
        rectB.get() as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "end",
        h.app.scene,
        DEFAULT_ZOOM,
      );
    });

    // select the second rectangle
    new Pointer("mouse").clickOn(rectB);

    expect(renderInteractiveScene.mock.calls.length).toMatchInlineSnapshot(
      `16`,
    );
    expect(renderStaticScene.mock.calls.length).toMatchInlineSnapshot(`15`);
    expect(h.state.selectionElement).toBeNull();
    expect(h.elements.length).toEqual(3);
    expect(h.state.selectedElementIds[rectB.id]).toBeTruthy();
    expect([rectA.x, rectA.y]).toEqual([0, 0]);
    expect([rectB.x, rectB.y]).toEqual([200, 0]);
    expect([[arrow.x, arrow.y]]).toCloselyEqualPoints(
      [[106.00000000000001, 55.6867741935484]],
      0,
    );
    expect([[arrow.width, arrow.height]]).toCloselyEqualPoints([[88, 88]], 0);

    renderInteractiveScene.mockClear();
    renderStaticScene.mockClear();

    // Move selected rectangle
    Keyboard.keyDown(KEYS.ARROW_RIGHT);
    Keyboard.keyDown(KEYS.ARROW_DOWN);
    Keyboard.keyDown(KEYS.ARROW_DOWN);

    // Check that the arrow size has been changed according to moving the rectangle
    expect(renderInteractiveScene.mock.calls.length).toMatchInlineSnapshot(`3`);
    expect(renderStaticScene.mock.calls.length).toMatchInlineSnapshot(`3`);
    expect(h.state.selectionElement).toBeNull();
    expect(h.elements.length).toEqual(3);
    expect(h.state.selectedElementIds[rectB.id]).toBeTruthy();
    expect([rectA.x, rectA.y]).toEqual([0, 0]);
    expect([rectB.x, rectB.y]).toEqual([201, 2]);
    expect([[arrow.x, arrow.y]]).toCloselyEqualPoints(
      [[106, 55.6867741935484]],
      0,
    );
    expect([[arrow.width, arrow.height]]).toCloselyEqualPoints([[89, 90]], 0);

    h.elements.forEach((element) => expect(element).toMatchSnapshot());
  });
});

describe("duplicate element on move when ALT is clicked", () => {
  it("rectangle", async () => {
    const { getByToolName, container } = await render(<Excalidraw />);
    const canvas = container.querySelector("canvas.interactive")!;

    {
      // create element
      const tool = getByToolName("rectangle");
      fireEvent.click(tool);
      fireEvent.pointerDown(canvas, { clientX: 30, clientY: 20 });
      fireEvent.pointerMove(canvas, { clientX: 60, clientY: 70 });
      fireEvent.pointerUp(canvas);

      expect(renderInteractiveScene.mock.calls.length).toMatchInlineSnapshot(
        `5`,
      );
      expect(renderStaticScene.mock.calls.length).toMatchInlineSnapshot(`5`);
      expect(h.state.selectionElement).toBeNull();
      expect(h.elements.length).toEqual(1);
      expect(h.state.selectedElementIds[h.elements[0].id]).toBeTruthy();
      expect([h.elements[0].x, h.elements[0].y]).toEqual([30, 20]);

      renderInteractiveScene.mockClear();
      renderStaticScene.mockClear();
    }

    fireEvent.pointerDown(canvas, { clientX: 50, clientY: 20 });
    fireEvent.pointerMove(canvas, { clientX: 20, clientY: 40, altKey: true });

    // firing another pointerMove event with alt key pressed should NOT trigger
    // another duplication
    fireEvent.pointerMove(canvas, { clientX: 20, clientY: 40, altKey: true });
    fireEvent.pointerMove(canvas, { clientX: 10, clientY: 60 });
    fireEvent.pointerUp(canvas);

    expect(renderInteractiveScene.mock.calls.length).toMatchInlineSnapshot(`4`);
    expect(renderStaticScene.mock.calls.length).toMatchInlineSnapshot(`3`);
    expect(h.state.selectionElement).toBeNull();
    expect(h.elements.length).toEqual(2);

    // previous element should stay intact
    expect([h.elements[0].x, h.elements[0].y]).toEqual([30, 20]);
    expect([h.elements[1].x, h.elements[1].y]).toEqual([-10, 60]);

    h.elements.forEach((element) => expect(element).toMatchSnapshot());
  });
});

describe("2-pass keyboard nudge bound arrows", () => {
  it("routes unselected shared bound arrows once against final coordinates with a single triggerUpdate on multi-select nudge and frame nudge", async () => {
    await render(<Excalidraw handleKeyboardGlobally={true} />);

    const r1 = API.createElement({
      type: "rectangle",
      id: "nudge-r1",
      x: 40,
      y: 100,
      width: 100,
      height: 80,
    });
    const r2 = API.createElement({
      type: "rectangle",
      id: "nudge-r2",
      x: 260,
      y: 100,
      width: 100,
      height: 80,
    });
    const elbow = API.createElement({
      type: "arrow",
      id: "nudge-elbow",
      elbowed: true,
      x: 140,
      y: 140,
      width: 120,
      height: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 0)],
    }) as NonDeleted<ExcalidrawElbowArrowElement>;

    const frame = API.createElement({
      type: "frame",
      id: "nudge-frame",
      x: 20,
      y: 260,
      width: 240,
      height: 160,
    });
    const fRect = API.createElement({
      type: "rectangle",
      id: "nudge-f-rect",
      frameId: frame.id,
      x: 60,
      y: 300,
      width: 80,
      height: 60,
    });
    const outsideRect = API.createElement({
      type: "rectangle",
      id: "nudge-outside-rect",
      x: 340,
      y: 300,
      width: 80,
      height: 60,
    });
    const fArrow = API.createElement({
      type: "arrow",
      id: "nudge-f-arrow",
      frameId: frame.id,
      x: 145,
      y: 330,
      width: 190,
      height: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(190, 0)],
    }) as NonDeleted<ExcalidrawArrowElement>;

    API.setElements([r1, r2, elbow, frame, fRect, outsideRect, fArrow]);
    act(() => {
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
      bindBindingElement(
        h.scene.getNonDeletedElement(
          fArrow.id,
        ) as NonDeleted<ExcalidrawArrowElement>,
        h.scene.getNonDeletedElement(
          fRect.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "start",
        h.scene,
        DEFAULT_ZOOM,
      );
      bindBindingElement(
        h.scene.getNonDeletedElement(
          fArrow.id,
        ) as NonDeleted<ExcalidrawArrowElement>,
        h.scene.getNonDeletedElement(
          outsideRect.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "end",
        h.scene,
        DEFAULT_ZOOM,
      );
      updateBoundArrow(
        h.scene.getNonDeletedElement(
          fArrow.id,
        ) as NonDeleted<ExcalidrawArrowElement>,
        h.scene,
        h.scene.getNonDeletedElementsMap(),
      );
    });

    // 1. Multi-select [r1, r2] nudge -> unselected elbow arrow routes ONCE with 1 triggerUpdate
    API.setSelectedElements([
      h.scene.getNonDeletedElement(r1.id)!,
      h.scene.getNonDeletedElement(r2.id)!,
    ]);
    const elbowBeforeVersion = h.scene.getNonDeletedElement(elbow.id)!.version;
    const triggerSpy = vi.spyOn(h.scene, "triggerUpdate");
    Keyboard.withModifierKeys({ shift: true }, () => {
      Keyboard.keyDown(KEYS.ARROW_RIGHT);
    });
    expect(triggerSpy).toHaveBeenCalledTimes(1);
    // Elbow arrow was updated exactly ONCE (version bumped by 1, not 2!)
    expect(h.scene.getNonDeletedElement(elbow.id)!.version).toBe(
      elbowBeforeVersion + 1,
    );

    const elementsMap1 = h.scene.getNonDeletedElementsMap();
    const r1After = elementsMap1.get(r1.id)!;
    const r2After = elementsMap1.get(r2.id)!;
    const elbowAfter = elementsMap1.get(
      elbow.id,
    ) as NonDeleted<ExcalidrawElbowArrowElement>;
    expect(r1After.x).toBe(45);
    expect(r2After.x).toBe(265);
    const eStart = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      elbowAfter,
      0,
      elementsMap1,
    );
    const eEnd = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      elbowAfter,
      -1,
      elementsMap1,
    );
    expect(Math.abs(eStart[0] - (r1After.x + r1After.width))).toBeLessThan(15);
    expect(Math.abs(eEnd[0] - r2After.x)).toBeLessThan(15);

    // 2. Frame nudge with frame arrow bound to outside target -> single triggerUpdate
    triggerSpy.mockClear();
    API.setSelectedElements([h.scene.getNonDeletedElement(frame.id)!]);
    Keyboard.withModifierKeys({ shift: true }, () => {
      Keyboard.keyDown(KEYS.ARROW_DOWN);
    });
    expect(triggerSpy).toHaveBeenCalledTimes(1);
    triggerSpy.mockRestore();

    const elementsMap2 = h.scene.getNonDeletedElementsMap();
    const fRectAfter = elementsMap2.get(fRect.id)!;
    const outAfter = elementsMap2.get(outsideRect.id)!;
    const fArrowAfter = elementsMap2.get(
      fArrow.id,
    ) as NonDeleted<ExcalidrawArrowElement>;
    expect(fRectAfter.y).toBe(305);
    const fStart = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      fArrowAfter,
      0,
      elementsMap2,
    );
    const fEnd = LinearElementEditor.getPointAtIndexGlobalCoordinates(
      fArrowAfter,
      -1,
      elementsMap2,
    );
    expect(
      Math.abs(fStart[1] - (fRectAfter.y + fRectAfter.height / 2)),
    ).toBeLessThan(20);
    expect(Math.abs(fEnd[1] - (outAfter.y + outAfter.height / 2))).toBeLessThan(
      20,
    );
  });
});
